import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import express from "express";
import { discovery, resolveDiscoveryOllamaBaseUrl } from "../discovery.ts";

function makeTestApp() {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  discovery(router);
  app.use("/api", router);
  return app;
}

async function postJson(
  app: express.Express,
  body: Record<string, unknown>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/discovery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("/api/discovery hardening", () => {
  it("validates and normalizes OLLAMA_HOST safely", () => {
    assert.equal(resolveDiscoveryOllamaBaseUrl(undefined), "http://127.0.0.1:11434");
    assert.equal(
      resolveDiscoveryOllamaBaseUrl("http://localhost:11434/"),
      "http://localhost:11434",
    );
    assert.throws(() => resolveDiscoveryOllamaBaseUrl("file:///etc/passwd"));
    assert.throws(() => resolveDiscoveryOllamaBaseUrl("not-a-url"));
  });

  it("rejects unsupported source, unsupported task, and missing translate target with HTTP 400", async () => {
    const app = makeTestApp();

    const badSource = await postJson(app, {
      source: "UnknownFeed",
      query: "alignment",
    });
    assert.equal(badSource.status, 400);

    const badTask = await postJson(app, {
      task: "delete_all",
      query: "alignment",
    });
    assert.equal(badTask.status, 400);

    const missingTarget = await postJson(app, {
      task: "translate",
      model: "Gemma3:4b",
      texts: ["hello world"],
    });
    assert.equal(missingTarget.status, 400);
  });
});
