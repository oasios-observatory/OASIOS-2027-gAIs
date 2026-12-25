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
});
