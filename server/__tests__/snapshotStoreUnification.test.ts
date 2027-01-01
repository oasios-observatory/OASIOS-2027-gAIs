import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import express from "express";
import { runWeeklyCycle } from "../dvlCycleOrchestrator.ts";
import { DEFAULT_RESEARCH_MANDATE_PATH } from "../researchMandate.ts";
import { createDvlRouter } from "../routes/dvlRoutes.ts";
import { createSourceAttempt } from "../sourceAttempts.ts";
import { computeSourcePanelSha256, type SourcePanelV1 } from "../sourcePanel.ts";
import type { SignalRecord } from "../types.ts";
import {
  assertSnapshotBinding,
  freezeWeeklySnapshot,
  getIsoUtcWeekBounds,
  recomputeWeeklySnapshotSha256,
} from "../weeklySnapshot.ts";

const panel: SourcePanelV1 = {
  schema_version: "dvl-source-panel-v1",
  panel_version: "test-panel-v1",
  description: "Snapshot store unification fixture",
  sources: [
    { feed_id: "core_a", tier: "core", root_domain: "example.org", is_digest_or_aggregator: false },
  ],
};
const panelSha256 = computeSourcePanelSha256(panel);

function makeSnapshot(week: string, frozenAt: string) {
  const bounds = getIsoUtcWeekBounds(week);
  const at = new Date(Date.parse(bounds.week_start) + 3_600_000).toISOString();
  const signal = {
    id: "sig-1", title: "Verified signal", description: "Observation",
    source_name: "example.org", source_feed_id: "core_a",
    source_url: "https://example.org/1", canonical_url: "https://example.org/1",
    publication_date: at, collection_date: at, created_at: at,
    classification: "agents", content_hash: "hash-1", data_origin: "verified_external",
    relevance_score: 0.85, confidence_score: 0.8, metadata: {},
  } as unknown as SignalRecord;
  return freezeWeeklySnapshot({
    isoWeek: week,
    signals: [signal],
    sourceAttempts: [createSourceAttempt({
      panel_sha256: panelSha256, feed_id: "core_a", run_id: "run-1",
      started_at: bounds.week_start, completed_at: bounds.week_end, recorded_at: bounds.week_end,
      status: "ok", fetched: 1, digest_sha256: "a".repeat(64),
    })],
    panel, panelSha256, frozenAt, governanceSha256: "b".repeat(64),
  });
}

test("a snapshot frozen before its cutoff is rejected", () => {
  const good = makeSnapshot("2026-W50", "2026-12-15T00:15:00.000Z");
  assert.doesNotThrow(() => assertSnapshotBinding(good));
  const early = { ...good, frozen_at: "2026-12-10T00:00:00.000Z" };
  early.snapshot_sha256 = recomputeWeeklySnapshotSha256(early);
  assert.throws(() => assertSnapshotBinding(early), /before its cutoff/);
});

test("the Workbench reads what the scheduled cycle writes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-unify-"));
  try {
    const base = JSON.parse(fs.readFileSync(DEFAULT_RESEARCH_MANDATE_PATH, "utf8"));
    const mandatePath = path.join(dir, "mandate.json");
    fs.writeFileSync(mandatePath, JSON.stringify({
      ...base,
      effective_from: "2026-01-01T00:00:00.000Z",
      scope: { ...base.scope, panel_version: panel.panel_version, panel_sha256: panelSha256 },
    }));
    const cycle = runWeeklyCycle({
      dvlDir: dir,
      isoWeek: "2026-W50",
      mandatePath,
      now: () => new Date("2026-12-15T00:15:00.000Z"),
      freezeSnapshotFn: makeSnapshot,
    });
    assert.ok((cycle.state.artifacts.registered_count ?? 0) > 0);

    const app = express();
    app.use("/api/dvl", createDvlRouter({ dvlDir: dir, v1RegistryPath: path.join(dir, "none.jsonl") }));
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${port}/api/dvl/status`);
      const body = (await res.json()) as { d0: { snapshots_total: number }; d1: { v2_total: number } };
      assert.equal(body.d0.snapshots_total, 1);
      assert.equal(body.d1.v2_total, cycle.state.artifacts.registered_count);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
