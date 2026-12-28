import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type express from "express";
import { enforceSameOriginForMutations } from "../../server.ts";

function runCheck(headers: Record<string, string>, method = "POST"): number {
  let statusCode = 200;
  let calledNext = false;
  const req = {
    method,
    get(name: string) {
      return headers[name.toLowerCase()];
    },
  } as express.Request;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as express.Response;
  enforceSameOriginForMutations(req, res, () => {
    calledNext = true;
  });
  return calledNext ? 200 : statusCode;
}

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void,
) {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

describe("enforceSameOriginForMutations TRUST_PROXY gating", () => {
  it("ignores spoofed x-forwarded-host by default on direct local servers", () => {
    withEnv(
      { TRUST_PROXY: undefined, K_SERVICE: undefined, APP_URL: undefined },
      () => {
        const status = runCheck({
          origin: "https://evil.example",
          host: "127.0.0.1:3000",
          "x-forwarded-host": "evil.example",
        });
        assert.equal(status, 403);
      },
    );
  });

  it("trusts x-forwarded-host when TRUST_PROXY=true", () => {
    withEnv(
      { TRUST_PROXY: "true", K_SERVICE: undefined, APP_URL: undefined },
      () => {
        const status = runCheck({
          origin: "https://app.example.org",
          host: "127.0.0.1:3000",
          "x-forwarded-host": "app.example.org",
        });
        assert.equal(status, 200);
      },
    );
  });

  it("trusts x-forwarded-host on Cloud Run (K_SERVICE) unless TRUST_PROXY=false", () => {
    withEnv(
      { TRUST_PROXY: undefined, K_SERVICE: "oasios-svc", APP_URL: undefined },
      () => {
        assert.equal(
          runCheck({
            origin: "https://preview.run.app",
            host: "127.0.0.1:3000",
            "x-forwarded-host": "preview.run.app",
          }),
          200,
        );
      },
    );
    withEnv(
      { TRUST_PROXY: "false", K_SERVICE: "oasios-svc", APP_URL: undefined },
      () => {
        assert.equal(
          runCheck({
            origin: "https://preview.run.app",
            host: "127.0.0.1:3000",
            "x-forwarded-host": "preview.run.app",
          }),
          403,
        );
      },
    );
  });

  it("allows Origin matching configured APP_URL even without x-forwarded-host", () => {
    withEnv(
      {
        TRUST_PROXY: "false",
        K_SERVICE: undefined,
        APP_URL: "https://ais-dev.example.run.app",
      },
      () => {
        assert.equal(
          runCheck({
            origin: "https://ais-dev.example.run.app",
            host: "127.0.0.1:3000",
          }),
          200,
        );
      },
    );
  });

  it("rejects spoofed loopback Host header when socket is non-loopback", async () => {
    const { enforceAllowedHost, isLoopbackAddress } = await import("../../server.ts");
    assert.equal(isLoopbackAddress("127.0.0.1"), true);
    assert.equal(isLoopbackAddress("::1"), true);
    assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
    assert.equal(isLoopbackAddress("127.0.0.999"), false);
    assert.equal(isLoopbackAddress("203.0.113.10"), false);
    assert.equal(isLoopbackAddress(undefined), false);

    const runHostGuard = (host: string, remoteAddress: string | undefined) => {
      let statusCode = 200;
      let nextCalled = false;
      const req = {
        get: (name: string) => (name.toLowerCase() === "host" ? host : undefined),
        socket: { remoteAddress },
      } as unknown as express.Request;
      const res = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      } as unknown as express.Response;
      enforceAllowedHost(req, res, () => {
        nextCalled = true;
      });
      return nextCalled ? 200 : statusCode;
    };

    assert.equal(runHostGuard("localhost:3000", "203.0.113.10"), 403);
    assert.equal(runHostGuard("127.0.0.1:3000", "10.0.0.5"), 403);
    assert.equal(runHostGuard("localhost:3000", "127.0.0.1"), 200);
    assert.equal(runHostGuard("[::1]:3000", "::1"), 200);

    // Same-origin mutation check also rejects spoofed loopback Host from non-loopback socket
    let mutStatus = 200;
    let mutNext = false;
    enforceSameOriginForMutations(
      {
        method: "POST",
        get: (name: string) => {
          if (name.toLowerCase() === "origin") return "http://127.0.0.1:3000";
          if (name.toLowerCase() === "host") return "127.0.0.1:3000";
          return undefined;
        },
        socket: { remoteAddress: "203.0.113.10" },
      } as unknown as express.Request,
      {
        status(code: number) {
          mutStatus = code;
          return this;
        },
        json() {
          return this;
        },
      } as unknown as express.Response,
      () => {
        mutNext = true;
      },
    );
    assert.equal(mutNext ? 200 : mutStatus, 403);
  });

  it("requires bearer token when externally bound or OASIOS_API_TOKEN is configured", async () => {
    const { createExternalApiTokenGuard } = await import("../../server.ts");
    const runGuard = (
      opts: { bindHost: string; env: NodeJS.ProcessEnv },
      reqInit: { path: string; auth?: string; remoteAddress?: string },
    ) => {
      let statusCode = 200;
      let nextCalled = false;
      const guard = createExternalApiTokenGuard(opts);
      guard(
        {
          path: reqInit.path,
          get: (name: string) =>
            name.toLowerCase() === "authorization" ? reqInit.auth : undefined,
          socket: { remoteAddress: reqInit.remoteAddress ?? "203.0.113.10" },
        } as unknown as express.Request,
        {
          status(code: number) {
            statusCode = code;
            return this;
          },
          json() {
            return this;
          },
        } as unknown as express.Response,
        () => {
          nextCalled = true;
        },
      );
      return nextCalled ? 200 : statusCode;
    };

    // Externally bound without token rejects non-loopback sockets, permits /api/health
    assert.equal(
      runGuard({ bindHost: "0.0.0.0", env: {} }, { path: "/signals" }),
      401,
    );
    assert.equal(
      runGuard({ bindHost: "0.0.0.0", env: {} }, { path: "/health" }),
      200,
    );
    // Token configured enforces exact Bearer match even on loopback
    assert.equal(
      runGuard(
        { bindHost: "0.0.0.0", env: { OASIOS_API_TOKEN: "secret-test-token" } },
        { path: "/signals", remoteAddress: "127.0.0.1" },
      ),
      401,
    );
    assert.equal(
      runGuard(
        { bindHost: "0.0.0.0", env: { OASIOS_API_TOKEN: "secret-test-token" } },
        { path: "/signals", auth: "Bearer wrong-token" },
      ),
      401,
    );
    assert.equal(
      runGuard(
        { bindHost: "0.0.0.0", env: { OASIOS_API_TOKEN: "secret-test-token" } },
        { path: "/signals", auth: "Bearer secret-test-token" },
      ),
      200,
    );
    // Default loopback bind with no token remains open for local use
    assert.equal(
      runGuard(
        { bindHost: "127.0.0.1", env: {} },
        { path: "/signals", remoteAddress: "127.0.0.1" },
      ),
      200,
    );
  });
});
