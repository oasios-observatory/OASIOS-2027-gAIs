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

describe("enforceSameOriginForMutations TRUST_PROXY gating", () => {
  it("ignores spoofed x-forwarded-host by default (TRUST_PROXY unset/false)", () => {
    const prev = process.env.TRUST_PROXY;
    try {
      delete process.env.TRUST_PROXY;
      const status = runCheck({
        origin: "https://evil.example",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "evil.example",
      });
      assert.equal(status, 403);
    } finally {
      if (prev === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = prev;
    }
  });

  it("trusts x-forwarded-host only when TRUST_PROXY=true", () => {
    const prev = process.env.TRUST_PROXY;
    try {
      process.env.TRUST_PROXY = "true";
      const status = runCheck({
        origin: "https://app.example.org",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "app.example.org",
      });
      assert.equal(status, 200);
    } finally {
      if (prev === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = prev;
    }
  });
});
