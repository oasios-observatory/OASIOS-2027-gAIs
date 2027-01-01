import { createSourceAttempt } from "../sourceAttempts.ts";
import { computeSourcePanelSha256 } from "../sourcePanel.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createDvlRouter } from "../routes/dvlRoutes.ts";
import type { FeedSourceRecord } from "../feedConnectors.ts";
import type { SourcePanelV1 } from "../sourcePanel.ts";
import type { SignalRecord } from "../types.ts";

function makeTestPanel(): { panel: SourcePanelV1; panel_sha256: string } {
  const panel: SourcePanelV1 = {
      schema_version: "dvl-source-panel-v1",
      panel_version: "test-panel-v1",
      description: "Isolated test panel",
      sources: [
        {
          feed_id: "core_a",
          tier: "core",
          root_domain: "example.org",
          is_digest_or_aggregator: false,
        },
      ],
  };
  return { panel, panel_sha256: computeSourcePanelSha256(panel) };
}

function makeTestFeed(): FeedSourceRecord {
  return {
    id: "core_a",
    name: "Core A",
    category: "labs",
    url: "https://example.org/feed.xml",
    enabled: true,
    feed_type: "rss",
    last_synced_at: "2026-01-05T12:00:00.000Z",
    last_status: "ok",
    last_error: null,
    created_at: "2026-01-01T00:00:00.000Z",
  } as unknown as FeedSourceRecord;
}

function makeTestSignal(id: string, pubDate: string, colDate: string): SignalRecord {
  return {
    id,
    title: `Signal ${id}`,
    description: `Verified observation for ${id}`,
    source_name: "example.org",
    source_feed_id: "core_a",
    source_url: `https://example.org/${id}`,
    canonical_url: `https://example.org/${id}`,
    publication_date: pubDate,
    collection_date: colDate,
    created_at: colDate,
    classification: "agents",
    content_hash: `hash-${id}`,
    data_origin: "verified_external",
    relevance_score: 0.8,
    confidence_score: 0.8,
    metadata: {},
  } as unknown as SignalRecord;
}

async function startServer(router: express.Router): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json());
  app.use("/api/dvl", router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api/dvl`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

async function jsonReq<T = Record<string, unknown>>(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; body: T }> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

test("DVL API routes enforce validation, freeze D0 snapshots, register/resolve/score D1, run D3/D4, and gate D5", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-dvl-routes-"));
  const router = createDvlRouter({
    dvlDir: tmpDir,
    v1RegistryPath: path.join(tmpDir, "missing_v1.jsonl"),
    getSignals: () => [
      {
        ...makeTestSignal("sig-1", "2026-01-05T08:00:00.000Z", "2026-01-05T10:00:00.000Z"),
        title: "Autonomous agent sandboxing evaluation published",
        description: "Auditors released benchmark results for multi-step container isolation.",
      },
      {
        ...makeTestSignal("sig-2", "2026-01-06T09:00:00.000Z", "2026-01-06T10:00:00.000Z"),
        title: "Grid operators approve geothermal compute campus",
        description: "Regional utility signed a long-term clean power purchase agreement.",
      },
    ],
    getFeeds: () => [makeTestFeed()],
    getSourceAttempts: () => [createSourceAttempt({
      run_id: "route-test", feed_id: "core_a", status: "ok", fetched: 2,
      panel_sha256: makeTestPanel().panel_sha256, started_at: "2026-01-06T10:00:00Z",
      completed_at: "2026-01-06T10:01:00Z", recorded_at: "2026-01-06T10:02:00Z",
    })],
    getPanel: () => makeTestPanel(),
  });
  const srv = await startServer(router);

  try {
    // 1. Status works on empty isolated directory
    const st = await jsonReq<{ d0: { snapshots_total: number }; open_gates: unknown[] }>(
      `${srv.baseUrl}/status`,
    );
    assert.equal(st.status, 200);
    assert.equal(st.body.d0.snapshots_total, 0);
    assert.ok(st.body.open_gates.length >= 4);

    // 2. Path / week validation rejects traversal or bad ISO week format
    const bad = await jsonReq(`${srv.baseUrl}/d0/freeze-week`, {
      method: "POST",
      body: JSON.stringify({ iso_week: "../../etc/passwd" }),
    });
    assert.equal(bad.status, 400);

    // 3. D0 freeze week writes complete snapshot inside tmpDir
    const fr = await jsonReq<{
      snapshot: { iso_week: string; completeness: string; eligible_event_count: number; hash_valid: boolean };
    }>(`${srv.baseUrl}/d0/freeze-week`, {
      method: "POST",
      body: JSON.stringify({ iso_week: "2026-W02" }),
    });
    assert.equal(fr.status, 200);
    assert.equal(fr.body.snapshot.iso_week, "2026-W02");
    assert.equal(fr.body.snapshot.completeness, "complete");
    assert.equal(fr.body.snapshot.eligible_event_count, 2);
    assert.equal(fr.body.snapshot.hash_valid, true);

    // 4. D1 rejects past target weeks and registers future week 2099-W04 from 2026-W02 snapshot
    const regPast = await jsonReq(`${srv.baseUrl}/d1/register`, {
      method: "POST",
      body: JSON.stringify({
        target_week: "2026-W04",
        cutoff_at: "2026-01-18T23:00:00.000Z",
        categories: ["agents"],
      }),
    });
    assert.equal(regPast.status, 400);

    const reg = await jsonReq<{ registered_count: number }>(`${srv.baseUrl}/d1/register`, {
      method: "POST",
      body: JSON.stringify({
        target_week: "2099-W04",
        categories: ["agents"],
      }),
    });
    assert.equal(reg.status, 200);
    assert.ok(reg.body.registered_count >= 1);

    const forecastLedger = path.join(tmpDir, "dvl_forecast_registry.jsonl");
    const forecastBytes = fs.readFileSync(forecastLedger);
    const backdated = await jsonReq<{ error: string }>(`${srv.baseUrl}/d1/register`, {
      method: "POST",
      body: JSON.stringify({
        target_week: "2026-W04",
        cutoff_at: "2026-01-18T23:00:00.000Z",
        recorded_at: "2026-01-18T23:00:00.000Z",
        categories: ["agents"],
      }),
    });
    assert.equal(backdated.status, 400);
    assert.match(backdated.body.error, /write clock|recorded_at/i);
    assert.deepEqual(fs.readFileSync(forecastLedger), forecastBytes);

    // A snapshot stored under another week's filename cannot supply its outcome.
    const snapshotsDir = path.join(tmpDir, "snapshots");
    const mislabeled = path.join(snapshotsDir, "2026-W03.json");
    fs.copyFileSync(path.join(snapshotsDir, "2026-W02.json"), mislabeled);
    const wrongD1Snapshot = await jsonReq<{ error: string }>(`${srv.baseUrl}/d1/resolve`, {
      method: "POST",
      body: JSON.stringify({ target_week: "2026-W03" }),
    });
    assert.equal(wrongD1Snapshot.status, 400);
    assert.match(wrongD1Snapshot.body.error, /different ISO week/i);
    assert.deepEqual(fs.readFileSync(forecastLedger), forecastBytes);
    fs.unlinkSync(mislabeled);

    // Future weeks cannot be frozen or resolved.
    const premature = await jsonReq(`${srv.baseUrl}/d0/freeze-week`, {
      method: "POST",
      body: JSON.stringify({ iso_week: "2099-W04" }),
    });
    assert.equal(premature.status, 400);
    const resEarly = await jsonReq<{ error: string }>(`${srv.baseUrl}/d1/resolve`, {
      method: "POST",
      body: JSON.stringify({ target_week: "2099-W04" }),
    });
    assert.equal(resEarly.status, 400);
    assert.match(resEarly.body.error, /target date/i);

    const listD1 = await jsonReq<{ forecasts: Array<{ id: string; resolution: unknown }> }>(
      `${srv.baseUrl}/d1/forecasts`,
    );
    assert.equal(listD1.status, 200);
    assert.equal(listD1.body.forecasts.length, reg.body.registered_count);
    assert.ok(listD1.body.forecasts.every((f) => f.resolution === null));

    const scoreD1 = await jsonReq<{ calibration_status: string }>(`${srv.baseUrl}/d1/score`, {
      method: "POST",
    });
    assert.equal(scoreD1.status, 200);
    assert.equal(scoreD1.body.calibration_status, "insufficient_resolved_forecasts");

    // 5. D3 generate + immutable edit + expire check
    const genD3 = await jsonReq<{ candidates: Array<{ hypothesis_id: string }> }>(
      `${srv.baseUrl}/d3/generate`,
      {
        method: "POST",
        body: JSON.stringify({ trigger_week: "2026-W02", target_week: "2099-W01" }),
      },
    );
    assert.equal(genD3.status, 200);
    assert.ok(genD3.body.candidates.length >= 1);
    const firstId = genD3.body.candidates[0].hypothesis_id;

    const editD3 = await jsonReq<{ hypothesis_id: string; parent_hypothesis_id: string }>(
      `${srv.baseUrl}/d3/edit`,
      {
        method: "POST",
        body: JSON.stringify({
          parent_hypothesis_id: firstId,
          edited_by: "test-reviewer",
          edit_reason: "Clarify phrasing",
          patch: { statement: "In 2099-W01, eligible_event_count will be >= 2 across complete core sources." },
        }),
      },
    );
    assert.equal(editD3.status, 200);
    assert.equal(editD3.body.parent_hypothesis_id, firstId);

    const appD3 = await jsonReq<{ status: string }>(`${srv.baseUrl}/d3/approve`, {
      method: "POST",
      body: JSON.stringify({ hypothesis_id: editD3.body.hypothesis_id, approved_by: "test-reviewer" }),
    });
    assert.equal(appD3.status, 200);
    assert.equal(appD3.body.status, "approved");

    const hypothesisLedger = path.join(tmpDir, "hypotheses.jsonl");
    const hypothesisBytes = fs.readFileSync(hypothesisLedger);
    const wrongD3Week = await jsonReq<{ error: string }>(`${srv.baseUrl}/d3/resolve`, {
      method: "POST",
      body: JSON.stringify({ hypothesis_id: editD3.body.hypothesis_id, target_week: "2026-W02" }),
    });
    assert.equal(wrongD3Week.status, 400);
    assert.match(wrongD3Week.body.error, /target|week/i);
    assert.deepEqual(fs.readFileSync(hypothesisLedger), hypothesisBytes);

    const callerClock = await jsonReq<{ error: string }>(`${srv.baseUrl}/d3/resolve`, {
      method: "POST",
      body: JSON.stringify({
        hypothesis_id: editD3.body.hypothesis_id,
        target_week: "2026-W02",
        resolved_at: "2100-01-01T00:00:00.000Z",
      }),
    });
    assert.equal(callerClock.status, 400);
    assert.match(callerClock.body.error, /write clock|resolved_at/i);
    assert.deepEqual(fs.readFileSync(hypothesisLedger), hypothesisBytes);

    // 6. D4 analyze returns insufficient_data honestly with only the past week & verifies SHA
    const d4 = await jsonReq<{ report: { status: string; comparable_weeks: number } }>(
      `${srv.baseUrl}/d4/analyze`,
      { method: "POST", body: JSON.stringify({ metric: "eligible_event_count" }) },
    );
    assert.equal(d4.status, 200);
    assert.equal(d4.body.report.status, "insufficient_data");
    assert.equal(d4.body.report.comparable_weeks, 1);

    const d4v = await jsonReq<{ valid: boolean }>(`${srv.baseUrl}/d4/verify`, { method: "POST" });
    assert.equal(d4v.status, 200);
    assert.equal(d4v.body.valid, true);

    // 7. D5 gate blocks cleanly when benchmark missing & D4 insufficient
    const gate = await jsonReq<{ allowed: boolean; blockers: string[] }>(
      `${srv.baseUrl}/d5/evaluate-gate`,
      { method: "POST", body: JSON.stringify({ allow_unvalidated_what_if: false }) },
    );
    assert.equal(gate.status, 200);
    assert.equal(gate.body.allowed, false);
    assert.ok(gate.body.blockers.includes("TREND_REPORT_INSUFFICIENT_DATA"));
    assert.ok(gate.body.blockers.includes("DIRECTION_BENCHMARK_UNVALIDATED"));

    const badOntologyD5 = await jsonReq<{ error: string }>(`${srv.baseUrl}/d5/generate`, {
      method: "POST",
      body: JSON.stringify({ ontology_version: "3.0", allow_unvalidated_what_if: true }),
    });
    assert.equal(badOntologyD5.status, 400);
    assert.match(badOntologyD5.body.error, /Invalid ontology_version/i);

    // 8. Direction benchmark gate rejects self-declared numbers, scores uploaded dataset server-side,
    // detects on-disk tampering, and clears both files cleanly
    const forgedBm = await jsonReq<{ error: string }>(
      `${srv.baseUrl}/gates/direction-benchmark`,
      {
        method: "POST",
        body: JSON.stringify({
          paired_reviewers: 2,
          inter_annotator_kappa: 0.91,
          overall_accuracy: 0.92,
          split_leakage: false,
          recorded_by: "test-reviewer",
        }),
      },
    );
    assert.equal(forgedBm.status, 400);
    assert.match(forgedBm.body.error, /dataset artifact|self-declared/i);

    const protocolDataset = JSON.parse(
      fs.readFileSync(path.resolve("config/benchmarks/direction_eval_protocol_v1.json"), "utf8"),
    );
    const bm = await jsonReq<{
      summary: { dataset_sha256: string; report_sha256: string; paired_reviewers: number };
      validation: { valid: boolean; code: string | null };
    }>(`${srv.baseUrl}/gates/direction-benchmark`, {
      method: "POST",
      body: JSON.stringify({
        dataset: protocolDataset,
        recorded_by: "test-reviewer",
        notes: "Protocol template upload check",
      }),
    });
    assert.equal(bm.status, 200);
    assert.equal(bm.body.validation.valid, false);
    assert.equal(bm.body.validation.code, "DIRECTION_BENCHMARK_UNVALIDATED");
    assert.equal(bm.body.summary.paired_reviewers, 0);
    assert.match(bm.body.summary.dataset_sha256, /^[a-f0-9]{64}$/);
    assert.match(bm.body.summary.report_sha256, /^[a-f0-9]{64}$/);

    // Tampering with stored summary triggers hash mismatch on subsequent gate evaluation
    const bmSummaryFile = path.join(tmpDir, "direction_benchmark_summary.json");
    const bmDatasetFile = path.join(tmpDir, "direction_benchmark_dataset.json");
    const savedSummary = JSON.parse(fs.readFileSync(bmSummaryFile, "utf8")) as Record<string, unknown>;
    fs.writeFileSync(
      bmSummaryFile,
      JSON.stringify({ ...savedSummary, overall_accuracy: 0.99, paired_reviewers: 2 }),
    );
    const tamperedGate = await jsonReq<{ allowed: boolean; blockers: string[] }>(
      `${srv.baseUrl}/d5/evaluate-gate`,
      { method: "POST", body: JSON.stringify({ allow_unvalidated_what_if: false }) },
    );
    assert.equal(tamperedGate.status, 200);
    assert.equal(tamperedGate.body.allowed, false);
    assert.ok(tamperedGate.body.blockers.includes("DIRECTION_BENCHMARK_HASH_MISMATCH"));

    const delBm = await jsonReq<{ cleared: boolean }>(`${srv.baseUrl}/gates/direction-benchmark`, {
      method: "DELETE",
    });
    assert.equal(delBm.status, 200);
    assert.equal(delBm.body.cleared, true);
    assert.equal(fs.existsSync(bmSummaryFile), false);
    assert.equal(fs.existsSync(bmDatasetFile), false);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("weekly API and CLI identify the same committed SQLite research input", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { OasiosStore } = await import("../store.ts");
  const { migrateJsonFileToSqlite, OasiosSqliteDb } = await import("../sqliteStore.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-dvl-parity-"));
  const file = path.join(dir, "research.sqlite");
  migrateJsonFileToSqlite(path.resolve("data/seed/oasios_store.json"), file);
  const { loadSourcePanel } = await import("../sourcePanel.ts");
  const loaded = loadSourcePanel();
  const db = new OasiosSqliteDb(file);
  try {
    const snapshot = db.readSnapshot();
    for (const feed of snapshot.feeds) {
      feed.last_status = "error";
      feed.last_synced_at = null;
    }
    db.persistSnapshot(snapshot, {
      sourceAttempts: loaded.panel.sources.filter(s => s.tier === "core").map(s => createSourceAttempt({
        feed_id: s.feed_id, run_id: "historical", panel_sha256: loaded.panel_sha256, status: "ok",
        started_at: "2026-01-01T00:00:00Z", completed_at: "2026-01-01T00:00:01Z",
        recorded_at: "2026-01-01T00:00:02Z", fetched: 0,
      })),
    });
  } finally {
    db.close();
  }
  const researchStore = new OasiosStore(file, null);
  const server = await startServer(createDvlRouter({ dvlDir: dir, researchStore }));
  t.after(async () => {
    await server.close();
    researchStore.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = await jsonReq(server.baseUrl + "/d0/freeze-week", {
    method: "POST", body: JSON.stringify({ iso_week: "2026-W01" }),
  });
  assert.equal(api.status, 200);
  const cli = JSON.parse(execFileSync(process.execPath, [
    "--import", "tsx", "scripts/freeze-weekly-snapshot.ts", "--week", "2026-W01",
    "--store", file, "--out", dir, "--frozen-at", (api.body.snapshot as { frozen_at: string }).frozen_at,
  ], { encoding: "utf8" }));
  assert.ok(cli.research_input.revision);
  assert.equal(cli.completeness, "complete");
  assert.equal(cli.snapshot_sha256, (api.body.snapshot as Record<string, unknown>).snapshot_sha256);
  assert.deepEqual(api.body.research_input, cli.research_input);
  assert.deepEqual((api.body.snapshot as Record<string, unknown>).eligibility, cli.eligibility);
  const frozen = path.join(dir, "snapshots", "2026-W01.json");
  const original = fs.readFileSync(frozen);
  const repeat = await jsonReq(server.baseUrl + "/d0/freeze-week", {
    method: "POST", body: JSON.stringify({ iso_week: "2026-W01" }),
  });
  assert.notEqual(repeat.status, 200);
  assert.deepEqual(fs.readFileSync(frozen), original);
  assert.equal((api.body.snapshot as Record<string, unknown>).eligible_event_count, cli.eligible_event_count);
});
