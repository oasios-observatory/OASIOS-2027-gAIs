import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOasiosApp, loadDotEnvFile, resolveHost } from "../../server.ts";
import { renderNarrativePrompt } from "../scenarioEngine.ts";
import { isStartupFeedSyncEnabled } from "../store.ts";

test("Express 5 production mode boots without wildcard crash and serves /api/health + SPA routes", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-prod-dist-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "index.html"),
      "<!doctype html><html><body><div id=\"root\">OASIOS PROD</div></body></html>",
      "utf-8"
    );

    const app = createOasiosApp({ isProd: true, distDir: tmpDir });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const base = `http://127.0.0.1:${addr.port}`;

      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as { status: string };
      assert.equal(healthJson.status, "ok");

      const rootRes = await fetch(`${base}/`);
      assert.equal(rootRes.status, 200);
      const rootHtml = await rootRes.text();
      assert.ok(rootHtml.includes("OASIOS PROD"));

      const spaRes = await fetch(`${base}/deep/client/route`);
      assert.equal(spaRes.status, 200);
      const spaHtml = await spaRes.text();
      assert.ok(spaHtml.includes("OASIOS PROD"));

      const missingApiRes = await fetch(`${base}/api/nonexistent-endpoint`);
      assert.equal(missingApiRes.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Express 5 production mode serves helpful 503 build instructions when dist/index.html is missing", async () => {
  const tmpEmpty = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-empty-dist-"));
  try {
    const app = createOasiosApp({ isProd: true, distDir: tmpEmpty });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const base = `http://127.0.0.1:${addr.port}`;

      const rootRes = await fetch(`${base}/`);
      assert.equal(rootRes.status, 503);
      const html = await rootRes.text();
      assert.ok(html.includes("npm run build"));

      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpEmpty, { recursive: true, force: true });
  }
});

test("loadDotEnvFile loads .env keys without overwriting explicit process.env overrides", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-env-"));
  const envFile = path.join(tmpDir, ".env");
  const prevCustom = process.env.OASIOS_TEST_ENV_VAR;
  const prevOverride = process.env.OASIOS_TEST_ENV_OVERRIDE;
  try {
    process.env.OASIOS_TEST_ENV_OVERRIDE = "from-process";
    delete process.env.OASIOS_TEST_ENV_VAR;

    fs.writeFileSync(
      envFile,
      [
        "# comment line",
        'OASIOS_TEST_ENV_VAR="from-dotenv"',
        "OASIOS_TEST_ENV_OVERRIDE=should-not-overwrite",
      ].join("\n"),
      "utf-8"
    );

    loadDotEnvFile(envFile);
    assert.equal(process.env.OASIOS_TEST_ENV_VAR, "from-dotenv");
    assert.equal(process.env.OASIOS_TEST_ENV_OVERRIDE, "from-process");
  } finally {
    if (prevCustom === undefined) delete process.env.OASIOS_TEST_ENV_VAR;
    else process.env.OASIOS_TEST_ENV_VAR = prevCustom;

    if (prevOverride === undefined) delete process.env.OASIOS_TEST_ENV_OVERRIDE;
    else process.env.OASIOS_TEST_ENV_OVERRIDE = prevOverride;

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveHost respects HOST env var while keeping 0.0.0.0 container default", () => {
  const prevHost = process.env.HOST;
  try {
    delete process.env.HOST;
    assert.equal(resolveHost(), "0.0.0.0");

    process.env.HOST = "127.0.0.1";
    assert.equal(resolveHost(), "127.0.0.1");
  } finally {
    if (prevHost === undefined) delete process.env.HOST;
    else process.env.HOST = prevHost;
  }
});

test("isStartupFeedSyncEnabled defaults to false and respects OASIOS_AUTO_SYNC_ON_START", () => {
  const prevFlag = process.env.OASIOS_AUTO_SYNC_ON_START;
  try {
    delete process.env.OASIOS_AUTO_SYNC_ON_START;
    assert.equal(isStartupFeedSyncEnabled(), false);

    process.env.OASIOS_AUTO_SYNC_ON_START = "true";
    assert.equal(isStartupFeedSyncEnabled(), true);

    process.env.OASIOS_AUTO_SYNC_ON_START = "false";
    assert.equal(isStartupFeedSyncEnabled(), false);
  } finally {
    if (prevFlag === undefined) delete process.env.OASIOS_AUTO_SYNC_ON_START;
    else process.env.OASIOS_AUTO_SYNC_ON_START = prevFlag;
  }
});

test("renderNarrativePrompt loads prompts/speculative_narrative.txt and substitutes context", () => {
  const rendered = renderNarrativePrompt("HORIZON=12y\nMODE=single_system_breakout");
  assert.ok(rendered.includes("HORIZON=12y"));
  assert.ok(rendered.includes("How to write each remaining field:"));
  assert.equal(rendered.includes("{prompt_context}"), false);
});
