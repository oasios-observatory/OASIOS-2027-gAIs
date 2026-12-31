import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import express from "express";
import {
  createResearchBackup,
  verifyResearchBackup,
} from "../backupRecovery.ts";
import {
  appendExecutionEvent,
  readExecutionEvents,
  summarizeResearchExecution,
  verifyExecutionLedger,
} from "../executionMetrics.ts";
import { appendForecastEvent } from "../forecastRegistry.ts";
import { generateWeeklyHypotheses } from "../hypothesisGenerator.ts";
import { createDvlRouter } from "../routes/dvlRoutes.ts";
import { createSourceAttempt } from "../sourceAttempts.ts";
import { loadSourcePanel } from "../sourcePanel.ts";
import { migrateJsonFileToSqlite } from "../sqliteStore.ts";
import { appendTopicPoolEvent } from "../topicPoolStore.ts";
import { getIsoUtcWeekBounds, recomputeWeeklySnapshotSha256, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function makeTempDir(prefix = "oasios-p010-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSnapshot(isoWeek: string): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(isoWeek);
  const sigIds = ["sig-1", "sig-2", "sig-3", "sig-4"];
  const snap: WeeklySnapshotV1 = {
    schema_version: "dvl-weekly-snapshot-v1",
    iso_week: bounds.iso_week,
    week_start: bounds.week_start,
    week_end: bounds.week_end,
    cutoff_at: bounds.cutoff_at,
    frozen_at: bounds.cutoff_at,
    panel_version: "dvl-panel-v1",
    panel_sha256: sha256("panel-v1"),
    classifier_version: "rule-multilabel-v2.1",
    dedup_version: "dvl-dedup-v1",
    rules_version: "dvl-week-rules-v1",
    completeness: "complete",
    core_sources_total: 12,
    core_sources_succeeded: 12,
    core_success_ratio: 1,
    missing_sources: [],
    raw_eligible_signal_count: 4,
    eligible_event_count: 4,
    dedup_ratio: 1,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { agents: 2, safety: 2 },
    by_source_status: { ok: 12, error: 0, skipped: 0 },
    included_signal_ids: sigIds,
    clusters: sigIds.map((id, i) => ({
      event_cluster_id: `evt-${i}`,
      representative_signal_id: id,
      canonical_url: `https://example.org/${id}`,
      member_signal_ids: [id],
      independent_root_domains: ["example.org"],
      independent_source_count: 1,
      excluded_digest_member_ids: [],
      earliest_publication_date: bounds.week_start,
    })),
    snapshot_sha256: "",
  };
  snap.snapshot_sha256 = recomputeWeeklySnapshotSha256(snap);
  return snap;
}

describe("P0-10 — Research execution and human-intervention measurement", () => {
  it("appends hash-chained events, computes honest null/exact rates, and detects tampering or clock rollback", () => {
    const dir = makeTempDir();
    try {
      const ledgerPath = path.join(dir, "execution_events.jsonl");

      // Empty/missing ledger reports null rates instead of fabricated zeros.
      const empty = summarizeResearchExecution({ executionLedgerPath: ledgerPath });
      assert.equal(empty.recorded_events.total, 0);
      assert.equal(empty.recorded_events.unattended_completion_rate, null);
      assert.equal(empty.recorded_events.human_intervention_rate, null);
      assert.equal(empty.recorded_events.median_duration_ms, null);
      assert.equal(empty.measurement_ready_for_baseline, false);

      const e1 = appendExecutionEvent(
        ledgerPath,
        {
          stage: "collection",
          operation: "scheduled_sync",
          actor_kind: "automated",
          outcome: "completed",
          intervention_kind: "none_routine",
          duration_ms: 1200,
          source_run_id: "run-1",
        },
        new Date("2026-12-15T01:00:00.000Z")
      );
      assert.equal(e1.previous_sha256, null);

      appendExecutionEvent(
        ledgerPath,
        {
          stage: "d0",
          operation: "freeze_week",
          actor_kind: "automated",
          outcome: "failed",
          intervention_kind: "none_routine",
          duration_ms: 400,
          reason_code: "SOURCE_INCOMPLETE",
        },
        new Date("2026-12-15T02:00:00.000Z")
      );
      appendExecutionEvent(
        ledgerPath,
        {
          stage: "d3",
          operation: "approve_hypothesis",
          actor_kind: "human_reviewer",
          outcome: "completed",
          intervention_kind: "human_approval",
          duration_ms: 100,
          target_id: "hyp-1",
        },
        new Date("2026-12-15T03:00:00.000Z")
      );
      const last = appendExecutionEvent(
        ledgerPath,
        {
          stage: "d5",
          operation: "evaluate_gate",
          actor_kind: "system_gate",
          outcome: "blocked",
          intervention_kind: "gate_blocked",
          duration_ms: 50,
          reason_code: "DIRECTION_BENCHMARK_UNVALIDATED",
        },
        new Date("2026-12-15T04:00:00.000Z")
      );

      // Clock rollback is rejected without altering existing ledger bytes.
      const beforeRollback = fs.readFileSync(ledgerPath, "utf8");
      assert.throws(
        () =>
          appendExecutionEvent(
            ledgerPath,
            {
              stage: "d0",
              operation: "freeze_week",
              actor_kind: "automated",
              outcome: "completed",
              intervention_kind: "none_routine",
            },
            new Date("2026-12-15T03:30:00.000Z")
          ),
        /moved backwards/
      );
      assert.equal(fs.readFileSync(ledgerPath, "utf8"), beforeRollback);

      const verified = verifyExecutionLedger(ledgerPath, last.sha256);
      assert.equal(verified.valid, true);
      assert.equal(verified.entries, 4);

      const summary = summarizeResearchExecution({ executionLedgerPath: ledgerPath });
      assert.equal(summary.measurement_ready_for_baseline, true);
      assert.equal(summary.recorded_events.total, 4);
      assert.equal(summary.recorded_events.automated_attempt_count, 2);
      assert.equal(summary.recorded_events.unattended_completed_count, 1);
      assert.equal(summary.recorded_events.unattended_completion_rate, 0.5);
      assert.equal(summary.recorded_events.human_intervention_count, 1);
      assert.equal(summary.recorded_events.human_intervention_rate, 0.25);
      assert.equal(summary.recorded_events.gate_block_count, 1);
      assert.equal(summary.recorded_events.failure_count, 1);
      assert.equal(summary.recorded_events.median_duration_ms, 250);

      // 1-byte tamper breaks hash verification.
      const tampered = beforeRollback.replace("1200", "1201");
      fs.writeFileSync(ledgerPath, tampered);
      assert.throws(() => verifyExecutionLedger(ledgerPath), /sha256 mismatch/);
      assert.throws(() => readExecutionEvents(ledgerPath), /sha256 mismatch/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses symlinks for execution_events.jsonl", () => {
    const dir = makeTempDir();
    try {
      const outside = path.join(dir, "outside.jsonl");
      const link = path.join(dir, "execution_events.jsonl");
      fs.writeFileSync(outside, "");
      fs.symlinkSync(outside, link);
      assert.throws(() => readExecutionEvents(link), /regular file/);
      assert.throws(() => verifyExecutionLedger(link), /regular file/);
      assert.throws(
        () =>
          appendExecutionEvent(link, {
            stage: "d0",
            operation: "freeze_week",
            actor_kind: "automated",
            outcome: "completed",
            intervention_kind: "none_routine",
          }),
        /regular file/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("derives activity from existing D0-D3 ledgers and SQLite source attempts, and is verified by P0-09 backup", () => {
    const dir = makeTempDir();
    try {
      const storePath = path.join(dir, "oasios_store.sqlite");
      const dvlDir = path.join(dir, "dvl");
      fs.mkdirSync(path.join(dvlDir, "snapshots"), { recursive: true });
      migrateJsonFileToSqlite(path.resolve("data/seed/oasios_store.json"), storePath);

      const snapshot = makeSnapshot("2026-W50");
      fs.writeFileSync(path.join(dvlDir, "snapshots", "2026-W50.json"), JSON.stringify(snapshot));

      appendForecastEvent(
        path.join(dvlDir, "dvl_forecast_registry.jsonl"),
        "register",
        {
          id: "fc-1",
          question: "Test forecast?",
          domain: "governance",
          target_date: "2026-12-28",
          resolution_criteria: "Check snapshot count >= 4.",
          forecast_prob: 0.6,
          evidence: {
            cutoff_at: "2026-12-14T00:00:00.000Z",
            snapshot_sha256: snapshot.snapshot_sha256,
            source_coverage: "Complete core panel",
          },
          model: {
            name: "Ref",
            version: "1",
            configuration_sha256: "b".repeat(64),
            ontology_version: "2025.1",
          },
        },
        new Date("2026-12-15T01:00:00.000Z")
      );

      appendTopicPoolEvent(
        path.join(dvlDir, "topic_pool.jsonl"),
        "propose",
        {
          topic_id: "topic-1",
          iso_week: "2026-W50",
          name: "Topic 1",
          description: "Cluster description.",
          rationale: "Passed diversity check.",
          naming_method: "deterministic_keyword_fallback",
          cited_event_ids: ["evt-0"],
          citation_guard_rejected: false,
          rejected_cited_ids: [],
          member_event_ids: ["evt-0", "evt-1", "evt-2"],
          distinct_independent_root_domains: 3,
          independent_root_domains: ["a.example", "b.example", "c.example"],
          unclassified_member_share: 0.1,
          embedding_model_id: "mock-embed",
          vector_dim: 3,
          centroid_vector: [0.5, 0.5, 0.7071],
          source_snapshot_sha256: snapshot.snapshot_sha256,
          near_rejected_topic_id: null,
          near_rejected_similarity: null,
        },
        new Date("2026-12-15T02:00:00.000Z")
      );

      generateWeeklyHypotheses({
        ledgerPath: path.join(dvlDir, "hypotheses.jsonl"),
        snapshot,
        priorSnapshots: [],
        targetWeek: "2026-W52",
        approvedTopics: [],
        recordedAt: new Date("2026-12-15T03:00:00.000Z"),
      });

      const execLedger = path.join(dvlDir, "execution_events.jsonl");
      appendExecutionEvent(
        execLedger,
        {
          stage: "collection",
          operation: "scheduled_sync",
          actor_kind: "automated",
          outcome: "completed",
          intervention_kind: "none_routine",
          duration_ms: 850,
        },
        new Date("2026-12-15T04:00:00.000Z")
      );

      const panel = loadSourcePanel();
      const attempt = createSourceAttempt({
        run_id: "run-1",
        feed_id: panel.panel.sources[0].feed_id,
        panel_sha256: panel.panel_sha256,
        started_at: "2026-12-15T03:59:00.000Z",
        completed_at: "2026-12-15T03:59:05.000Z",
        recorded_at: "2026-12-15T03:59:06.000Z",
        status: "ok",
        fetched: 2,
      });

      const summary = summarizeResearchExecution({
        executionLedgerPath: execLedger,
        snapshots: [snapshot],
        forecastRegistryPath: path.join(dvlDir, "dvl_forecast_registry.jsonl"),
        topicPoolPath: path.join(dvlDir, "topic_pool.jsonl"),
        hypothesisLedgerPath: path.join(dvlDir, "hypotheses.jsonl"),
        sourceAttempts: [attempt],
      });
      assert.equal(summary.derived_ledger_activity.snapshots.complete, 1);
      assert.equal(summary.derived_ledger_activity.source_attempts?.ok, 1);
      assert.equal(summary.derived_ledger_activity.topics.proposed, 1);
      assert.ok(summary.derived_ledger_activity.hypotheses.candidate >= 3);

      // P0-09 backup & verify covers execution_events.jsonl hash chain.
      const backupDir = path.join(dir, "backup");
      const created = createResearchBackup({ storePath, dvlDir, backupDir });
      assert.equal(created.dvl_summary.execution_events.present, true);
      assert.equal(created.dvl_summary.execution_events.entries, 1);

      fs.writeFileSync(
        path.join(backupDir, "dvl", "execution_events.jsonl"),
        fs.readFileSync(path.join(backupDir, "dvl", "execution_events.jsonl"), "utf8").replace("850", "851")
      );
      assert.throws(() => verifyResearchBackup(backupDir), /hash mismatch/);

      // CLI summary & verify.
      const cli = path.resolve("scripts/dvl-execution-metrics.ts");
      const out = execFileSync(
        process.execPath,
        ["--import", "tsx", cli, "summary", "--dvl", dvlDir],
        { encoding: "utf8" }
      );
      assert.equal(JSON.parse(out).recorded_events.total, 1);
      const vOut = execFileSync(
        process.execPath,
        ["--import", "tsx", cli, "verify", "--ledger", execLedger],
        { encoding: "utf8" }
      );
      assert.equal(JSON.parse(vOut).valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("records gate blocks and exposes GET /api/dvl/execution-metrics without relaxing controls", async () => {
    const dir = makeTempDir();
    const dvlDir = path.join(dir, "dvl");
    const app = express();
    app.use(express.json());
    app.use(
      "/api/dvl",
      createDvlRouter({
        dvlDir,
        v1RegistryPath: path.join(dir, "v1.jsonl"),
        getSignals: () => [],
        getFeeds: () => [],
        getSourceAttempts: () => [],
      })
    );
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const addr = server.address() as { port: number };
      const base = `http://127.0.0.1:${addr.port}/api/dvl`;

      // Gate block on missing trend report.
      const gateRes = await fetch(`${base}/d5/evaluate-gate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const gateJson = (await gateRes.json()) as { allowed: boolean };
      assert.equal(gateJson.allowed, false);

      // Bare self-declared benchmark upload still rejected (400) and recorded as gate_blocked.
      const benchRes = await fetch(`${base}/gates/direction-benchmark`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overall_accuracy: 0.99, recorded_by: "tester" }),
      });
      assert.equal(benchRes.status, 400);

      const metricsRes = await fetch(`${base}/execution-metrics`);
      assert.equal(metricsRes.status, 200);
      const metrics = (await metricsRes.json()) as {
        recorded_events: {
          total: number;
          gate_block_count: number;
          by_stage: { d5: number; gate: number };
        };
      };
      assert.equal(metrics.recorded_events.total, 2);
      assert.equal(metrics.recorded_events.gate_block_count, 2);
      assert.equal(metrics.recorded_events.by_stage.d5, 1);
      assert.equal(metrics.recorded_events.by_stage.gate, 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
