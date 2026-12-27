import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOasiosApp, loadDotEnvFile, resolveHost, resolvePort } from "../../server.ts";
import { renderNarrativePrompt } from "../scenarioEngine.ts";
import {
  isStartupFeedSyncEnabled,
  OasiosStore,
  SEED_STORE_FILE_PATH,
} from "../store.ts";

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
      const healthJson = (await healthRes.json()) as {
        status: string;
        runtime?: { ephemeral?: boolean };
      };
      assert.equal(healthJson.status, "ok");
      assert.equal(healthJson.runtime?.ephemeral, Boolean(process.env.K_SERVICE));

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

test("resolveHost defaults to 127.0.0.1 and keeps 0.0.0.0 opt-in via HOST or --host", () => {
  assert.equal(resolveHost([], {}), "127.0.0.1");
  assert.equal(resolveHost([], { HOST: "0.0.0.0" }), "0.0.0.0");
  assert.equal(resolveHost([], { HOST: "192.0.2.10" }), "192.0.2.10");
  assert.equal(resolveHost(["--host", "0.0.0.0"], { HOST: "127.0.0.1" }), "0.0.0.0");
});

test("resolvePort logs a warning when overriding port 8080 to 3000", () => {
  const warnings: string[] = [];
  assert.equal(resolvePort(["--port", "8080"], {}, (m) => warnings.push(m)), 3000);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /8080/);

  warnings.length = 0;
  assert.equal(resolvePort([], { PORT: "8080" }, (m) => warnings.push(m)), 3000);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /8080/);

  warnings.length = 0;
  assert.equal(resolvePort([], { PORT: "3005" }, (m) => warnings.push(m)), 3005);
  assert.equal(warnings.length, 0);
});

test("JSON body parser enforces 2mb default while permitting >2mb on database transfer endpoints", async () => {
  const app = createOasiosApp({ isProd: true, distDir: os.tmpdir() });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;
    const oversized = JSON.stringify({ pad: "a".repeat(2.2 * 1024 * 1024) });

    const normalRes = await fetch(`${base}/api/experiments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    });
    assert.equal(normalRes.status, 413);
    assert.match(((await normalRes.json()) as { error: string }).error, /2MB/);

    const transferRes = await fetch(`${base}/api/database/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    });
    // Reaches route handler and fails bundle schema validation (400), not 413
    assert.equal(transferRes.status, 400);

    const reportRes = await fetch(`${base}/api/pipeline/report-data`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    });
    assert.notEqual(reportRes.status, 413);

    const suiteRes = await fetch(`${base}/api/pipeline/analysis-suite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    });
    assert.notEqual(suiteRes.status, 413);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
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
  assert.ok(rendered.includes("Required sections"));
  assert.ok(rendered.includes("TITLE:"));
  assert.equal(rendered.includes("{prompt_context}"), false);
});

test("state-changing requests enforce same-origin checks while allowing absent Origin and gating x-forwarded-host behind TRUST_PROXY", async () => {
  const prevTrustProxy = process.env.TRUST_PROXY;
  const prevKService = process.env.K_SERVICE;
  const prevAppUrl = process.env.APP_URL;
  delete process.env.TRUST_PROXY;
  delete process.env.K_SERVICE;
  delete process.env.APP_URL;
  const app = createOasiosApp({ isProd: true, distDir: os.tmpdir() });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. Cross-origin POST -> 403 JSON
    const crossOrigin = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example.com",
      },
      body: JSON.stringify({}),
    });
    assert.equal(crossOrigin.status, 403);
    const crossJson = (await crossOrigin.json()) as { error: string };
    assert.match(crossJson.error, /Cross-origin/i);

    // 2. Opaque "null" Origin POST -> 403 JSON
    const nullOrigin = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "DELETE",
      headers: { Origin: "null" },
    });
    assert.equal(nullOrigin.status, 403);

    // 3. No Origin header (curl / server tests) -> passes middleware (404 from router)
    const noOrigin = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(noOrigin.status, 404);

    // 4. Matching Origin header -> passes middleware (404 from router)
    const sameOrigin = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: base,
      },
      body: JSON.stringify({}),
    });
    assert.equal(sameOrigin.status, 404);

    // 5a. Proxied request where Origin matches x-forwarded-host -> 403 when TRUST_PROXY is unset
    const spoofedProxy = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://preview.example.run.app",
        "x-forwarded-host": "preview.example.run.app",
      },
      body: JSON.stringify({}),
    });
    assert.equal(spoofedProxy.status, 403);

    // 5b. Proxied request where Origin matches x-forwarded-host -> passes middleware (404) when TRUST_PROXY=true
    process.env.TRUST_PROXY = "true";
    const trustedProxy = await fetch(`${base}/api/nonexistent-mutation`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://preview.example.run.app",
        "x-forwarded-host": "preview.example.run.app",
      },
      body: JSON.stringify({}),
    });
    assert.equal(trustedProxy.status, 404);

    // 6. GET with cross-origin header is unaffected
    const crossGet = await fetch(`${base}/api/health`, {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(crossGet.status, 200);
  } finally {
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
    if (prevKService === undefined) delete process.env.K_SERVICE;
    else process.env.K_SERVICE = prevKService;
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("fresh OasiosStore initializes from data/seed/oasios_store.json when target file is missing", () => {
  assert.ok(fs.existsSync(SEED_STORE_FILE_PATH), "Expected seed store file to exist");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-seed-load-"));
  const targetStore = path.join(tmpDir, "processed", "oasios_store.json");
  try {
    assert.equal(fs.existsSync(targetStore), false);
    const store = new OasiosStore(targetStore, SEED_STORE_FILE_PATH);
    store.ensureSeeded();
    assert.ok(fs.existsSync(targetStore), "Expected seed file to be copied to target path");
    assert.ok(store.experiments.size > 0);
    assert.ok(store.scenarios.size > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
