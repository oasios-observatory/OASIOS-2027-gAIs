import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import express from "express";
import { registerResearchToolsRoutes } from "../routes/researchToolsRoutes.ts";
import { store } from "../store.ts";

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "8mb" }));
  const router = express.Router();
  registerResearchToolsRoutes(router);
  app.use("/api", router);

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });

  const address = server.address();
  assert(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("GET /api/research-tools/registry returns status and detects due workspace scorecards", async () => {
  const tempId = `sc_due_test_${Date.now()}`;
  store.foresightScorecards.set(tempId, {
    id: tempId,
    question: "Will test due scorecard appear in registry summary?",
    domain: "alignment_and_control",
    issued_date: "2019-06-01",
    target_date: "2020-01-01",
    forecast_prob: 0.5,
    status: "open",
    resolution_note: null,
    brier_score: null,
    created_at: "2019-06-01T00:00:00.000Z",
    updated_at: "2019-06-01T00:00:00.000Z",
    forecast_origin: "prospective",
  });

  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/research-tools/registry`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        today_utc: string;
        due_scorecards: Array<{ id: string }>;
        due_total: number;
        defaults: { snapshot_sha256: string };
      };
      assert.match(body.today_utc, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(body.due_scorecards.some((c) => c.id === tempId));
      assert.ok(body.due_total >= 1);
      assert.match(body.defaults.snapshot_sha256, /^[0-9a-f]{64}$/);
    });
  } finally {
    store.foresightScorecards.delete(tempId);
  }
});

test("POST /api/research-tools/verify-manifest validates workspace experiment and rejects bad payload", async () => {
  await withServer(async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/research-tools/verify-manifest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manifest: { schema_version: "invalid" } }),
    });
    assert.equal(badRes.status, 400);

    const missingRes = await fetch(`${baseUrl}/api/research-tools/verify-manifest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ experiment_id: "exp_does_not_exist" }),
    });
    assert.equal(missingRes.status, 404);

    const firstExp = [...store.experiments.values()][0];
    if (firstExp) {
      const res = await fetch(`${baseUrl}/api/research-tools/verify-manifest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ experiment_id: firstExp.id }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { experiment_id: string; total_scenarios: number };
      assert.equal(body.experiment_id, firstExp.id);
      assert.ok(body.total_scenarios >= 0);
    }
  });
});

test("POST /api/research-tools/audit-snapshot audits the active store export and rejects missing input", async (t) => {
  await withServer(async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/research-tools/audit-snapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(badRes.status, 400);

    // Each export stamps saved_at, so verify the exact bytes used by the route.
    const exported = t.mock.method(store, "exportSnapshotBytes");
    const res = await fetch(`${baseUrl}/api/research-tools/audit-snapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "active_store" }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; issues: unknown[]; sha256: string };
    assert.equal(exported.mock.callCount(), 1);
    const bytes = exported.mock.calls[0].result;
    assert.ok(bytes);
    assert.equal(body.sha256, createHash("sha256").update(bytes).digest("hex"));
    assert.ok(Array.isArray(body.issues));
    assert.equal(body.ok, body.issues.length === 0);
  });
});

test("POST /api/research-tools/audit-parameters and discovery-benchmark run in-process", async () => {
  await withServer(async (baseUrl) => {
    const paramRes = await fetch(`${baseUrl}/api/research-tools/audit-parameters`, {
      method: "POST",
    });
    assert.equal(paramRes.status, 200);
    const paramBody = await paramRes.json();
    assert.ok(paramBody && typeof paramBody === "object");

    const discRes = await fetch(`${baseUrl}/api/research-tools/discovery-benchmark`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ split: "development" }),
    });
    assert.equal(discRes.status, 200);
    const discBody = (await discRes.json()) as {
      schema_version: string;
      split: string;
      dataset_sha256: string;
      result: unknown;
    };
    assert.equal(discBody.schema_version, "discovery-benchmark-v1");
    assert.equal(discBody.split, "development");
    assert.match(discBody.dataset_sha256, /^[0-9a-f]{64}$/);
    assert.ok(discBody.result && typeof discBody.result === "object");
  });
});

test("POST /api/research-tools/verify-robustness and verify-package reject invalid JSON objects", async () => {
  await withServer(async (baseUrl) => {
    const robRes = await fetch(`${baseUrl}/api/research-tools/verify-robustness`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report: {} }),
    });
    assert.equal(robRes.status, 400);

    const pkgRes = await fetch(`${baseUrl}/api/research-tools/verify-package`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ package: { schema_version: "bad" } }),
    });
    assert.equal(pkgRes.status, 400);
  });
});
