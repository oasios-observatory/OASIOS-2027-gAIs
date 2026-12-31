import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import {
  createResearchBackup,
  restoreResearchBackup,
  verifyResearchBackup,
} from "../backupRecovery.ts";
import { SIGNAL_ACTIVITY_WARNING, type DvlTrendReportV1 } from "../dvlTrends.ts";
import { appendForecastEvent } from "../forecastRegistry.ts";
import { generateWeeklyHypotheses } from "../hypothesisGenerator.ts";
import { readResearchInput } from "../researchDataAccess.ts";
import { createSourceAttempt } from "../sourceAttempts.ts";
import { loadSourcePanel } from "../sourcePanel.ts";
import { migrateJsonFileToSqlite, OasiosSqliteDb } from "../sqliteStore.ts";
import { appendTopicPoolEvent } from "../topicPoolStore.ts";
import { getIsoUtcWeekBounds, recomputeWeeklySnapshotSha256, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function sha256(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function makeTempDir(prefix = "oasios-p009-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSnapshot(isoWeek: string, eligibleEventCount: number): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(isoWeek);
  const sigIds = Array.from({ length: eligibleEventCount }, (_, i) => `sig-${isoWeek}-${i}`);
  const snapshot: WeeklySnapshotV1 = {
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
    raw_eligible_signal_count: eligibleEventCount,
    eligible_event_count: eligibleEventCount,
    dedup_ratio: 1,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { agents: 4, safety: 3 },
    by_source_status: { ok: 12, error: 0, skipped: 0 },
    included_signal_ids: sigIds,
    clusters: sigIds.map((id, i) => ({
      event_cluster_id: `evt-${isoWeek}-${i}`,
      representative_signal_id: id,
      canonical_url: `https://example.org/${id}`,
      member_signal_ids: [id],
      independent_root_domains: ["openai.com"],
      independent_source_count: 1,
      excluded_digest_member_ids: [],
      earliest_publication_date: bounds.week_start,
    })),
    snapshot_sha256: "",
  };
  snapshot.snapshot_sha256 = recomputeWeeklySnapshotSha256(snapshot);
  return snapshot;
}

function makeTrendReport(): DvlTrendReportV1 {
  const body: Omit<DvlTrendReportV1, "trend_sha256"> = {
    schema_version: "dvl-trend-report-v1",
    status: "ok",
    reason: null,
    measurement_kind: "signal_activity",
    interpretation_warning: SIGNAL_ACTIVITY_WARNING,
    metric: "eligible_event_count",
    required_weeks: 12,
    comparable_weeks: 12,
    reference_versions: {
      panel_version: "dvl-panel-v1",
      classifier_version: "rule-multilabel-v2.1",
      dedup_version: "dvl-dedup-v1",
    },
    comparable_iso_weeks: ["2026-W50"],
    excluded_incomplete_weeks: [],
    excluded_incomparable_weeks: [],
    level: { mean: 10, median: 10, min: 7, max: 14, latest_week: "2026-W50", latest_value: 14 },
    change: { recent_4w_mean: 12, prior_4w_mean: 9, absolute_change: 3, relative_change_pct: 33.33 },
    velocity: {
      slope_per_bucket: 0.8,
      slope_per_day: Number((0.8 / 7).toFixed(6)),
      intercept: 6,
      r_squared: 0.72,
      direction: "rising",
    },
    acceleration: {
      status: "insufficient_data",
      reason: "fewer_than_16_comparable_weeks",
      early_half_slope: null,
      late_half_slope: null,
      acceleration_delta: null,
    },
    changepoints: {
      status: "insufficient_data",
      reason: "fewer_than_16_comparable_weeks",
      changepoints: [],
    },
    cross_correlations: {
      status: "disabled_by_default",
      note: "disabled",
    },
    sensitivity: null,
    bias_flags: [],
    source_snapshot_sha256s: [],
    observation_signal_ids: [],
  };
  return {
    ...body,
    trend_sha256: sha256(canonicalJson(body)),
  };
}

function populateIsolatedResearchState(rootDir: string) {
  const storePath = path.join(rootDir, "source", "oasios_store.sqlite");
  const dvlDir = path.join(rootDir, "source", "dvl");
  fs.mkdirSync(path.join(dvlDir, "snapshots"), { recursive: true });

  const seedPath = path.resolve("data/seed/oasios_store.json");
  migrateJsonFileToSqlite(seedPath, storePath);

  const panel = loadSourcePanel();
  const attempt = createSourceAttempt({
    run_id: "drill-run-1",
    feed_id: panel.panel.sources[0].feed_id,
    panel_sha256: panel.panel_sha256,
    started_at: "2026-12-10T01:00:00.000Z",
    completed_at: "2026-12-10T01:00:05.000Z",
    recorded_at: "2026-12-10T01:00:06.000Z",
    status: "ok",
    fetched: 3,
  });

  const db = new OasiosSqliteDb(storePath);
  try {
    const snap = db.readSnapshot();
    db.persistSnapshot(snap, { sourceAttempts: [attempt] });
    db.checkpointAndClose();
  } finally {
    db.close();
  }

  // D0 weekly snapshot
  const snapshot = makeSnapshot("2026-W50", 12);
  fs.writeFileSync(
    path.join(dvlDir, "snapshots", "2026-W50.json"),
    canonicalJson(snapshot) + "\n"
  );

  // D1 forecast registry
  appendForecastEvent(
    path.join(dvlDir, "dvl_forecast_registry.jsonl"),
    "register",
    {
      id: "drill-fc-1",
      question: "Will the drill snapshot count remain at least 10?",
      domain: "governance",
      target_date: "2026-12-28",
      resolution_criteria: "Check the frozen ISO week snapshot count >= 10.",
      forecast_prob: 0.65,
      evidence: {
        cutoff_at: "2026-12-14T00:00:00.000Z",
        snapshot_sha256: snapshot.snapshot_sha256,
        source_coverage: "Complete core panel",
      },
      model: {
        name: "Reference model",
        version: "1",
        configuration_sha256: "b".repeat(64),
        ontology_version: "2025.1",
      },
    },
    new Date("2026-12-15T01:00:00.000Z")
  );

  // D2 topic pool ledger
  appendTopicPoolEvent(
    path.join(dvlDir, "topic_pool.jsonl"),
    "propose",
    {
      topic_id: "topic-drill-1",
      iso_week: "2026-W50",
      name: "Evaluation Integrity Controls",
      description: "Emerging cluster around evaluation integrity.",
      rationale: "Passed provisional diversity gate.",
      naming_method: "deterministic_keyword_fallback",
      cited_event_ids: ["evt-2026-W50-0"],
      citation_guard_rejected: false,
      rejected_cited_ids: [],
      member_event_ids: ["evt-2026-W50-0", "evt-2026-W50-1", "evt-2026-W50-2"],
      distinct_independent_root_domains: 3,
      independent_root_domains: ["a.example", "b.example", "c.example"],
      unclassified_member_share: 0.1,
      embedding_model_id: "mock-embed-v1",
      vector_dim: 3,
      centroid_vector: [0.5, 0.5, 0.7071],
      source_snapshot_sha256: snapshot.snapshot_sha256,
      near_rejected_topic_id: null,
      near_rejected_similarity: null,
    },
    new Date("2026-12-15T02:00:00.000Z")
  );

  // D3 hypotheses ledger
  generateWeeklyHypotheses({
    ledgerPath: path.join(dvlDir, "hypotheses.jsonl"),
    snapshot,
    priorSnapshots: [],
    targetWeek: "2026-W52",
    approvedTopics: [],
    recordedAt: new Date("2026-12-15T03:00:00.000Z"),
  });

  // D4 trend report
  const trendReport = makeTrendReport();
  fs.writeFileSync(path.join(dvlDir, "trends-latest.json"), canonicalJson(trendReport) + "\n");

  // D5 trend scenario family
  const scenarioBody = {
    scenario_id: "sc-drill-1",
    label: "baseline",
    validation_gate_status: "unvalidated_what_if",
    source_trend_sha256: trendReport.trend_sha256,
  };
  const scenarioFamily = {
    schema_version: "dvl-trend-scenario-family-v1",
    generated_at: "2026-12-15T04:00:00.000Z",
    source_trend_sha256: trendReport.trend_sha256,
    scenarios: [{ ...scenarioBody, scenario_sha256: sha256(canonicalJson(scenarioBody)) }],
  };
  fs.writeFileSync(
    path.join(dvlDir, "trend-scenarios-latest.json"),
    canonicalJson(scenarioFamily) + "\n"
  );

  // P0-07 direction benchmark dataset (real protocol template -> honestly gated, valid artifact)
  fs.copyFileSync(
    path.resolve("config/benchmarks/direction_eval_protocol_v1.json"),
    path.join(dvlDir, "direction_benchmark_dataset.json")
  );

  return { storePath, dvlDir, attempt };
}

describe("P0-09 — End-to-end backup & recovery verification drill", () => {
  it("completes backup -> verify -> restore round-trip preserving SQLite attempts and DVL chains", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir, attempt } = populateIsolatedResearchState(root);
      const sourceInput = readResearchInput(storePath);
      const backupDir = path.join(root, "backup-01");
      const restoredStore = path.join(root, "restored", "oasios_store.sqlite");
      const restoredDvl = path.join(root, "restored", "dvl");

      const created = createResearchBackup({
        storePath,
        dvlDir,
        backupDir,
        createdAt: "2026-12-15T05:00:00.000Z",
      });
      assert.equal(created.valid, true);
      assert.equal(created.store.integrity_check, "ok");
      assert.equal(created.store.source_attempts_count, 1);
      assert.equal(created.dvl_present, true);
      assert.equal(created.dvl_file_count, 7);
      assert.equal(created.dvl_summary.snapshots.length, 1);
      assert.equal(created.dvl_summary.forecast_registry.entries, 1);
      assert.equal(created.dvl_summary.topic_pool.entries, 1);
      assert.ok(created.dvl_summary.hypotheses.entries >= 3);
      assert.equal(created.dvl_summary.trend_report.present, true);
      assert.equal(created.dvl_summary.trend_scenarios.scenario_count, 1);
      assert.equal(created.dvl_summary.direction_benchmark.status, "gated");

      const verified = verifyResearchBackup(backupDir);
      assert.equal(verified.manifest_sha256, created.manifest_sha256);

      const restored = restoreResearchBackup({
        backupDir,
        targetStorePath: restoredStore,
        targetDvlDir: restoredDvl,
      });
      assert.equal(restored.store_sha256, created.store.sha256);
      assert.equal(restored.content_sha256, created.store.content_sha256);
      assert.equal(restored.source_research_input_revision, sourceInput.descriptor.revision);
      assert.equal(restored.source_attempts_count, 1);
      assert.equal(restored.dvl_file_count, 7);

      // Verify restored SQLite readResearchInput preserves exact attempts & signals digests.
      const restoredInput = readResearchInput(restoredStore);
      assert.equal(restoredInput.descriptor.signals_sha256, sourceInput.descriptor.signals_sha256);
      assert.equal(restoredInput.descriptor.feeds_sha256, sourceInput.descriptor.feeds_sha256);
      assert.equal(
        restoredInput.descriptor.governance_sha256,
        sourceInput.descriptor.governance_sha256
      );
      assert.equal(
        restoredInput.descriptor.attempts_sha256,
        sourceInput.descriptor.attempts_sha256
      );
      assert.deepEqual(restoredInput.sourceAttempts, [attempt]);
      assert.deepEqual(restored.dvl_summary, created.dvl_summary);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails closed on active .writer.lock and dirty -wal sidecar without deleting them", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);

      const lockPath = storePath + ".writer.lock";
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, token: "active" }));
      assert.throws(
        () => createResearchBackup({ storePath, dvlDir, backupDir: path.join(root, "b-lock") }),
        /writer\.lock/
      );
      assert.equal(fs.existsSync(lockPath), true);
      fs.unlinkSync(lockPath);

      const walPath = storePath + "-wal";
      fs.writeFileSync(walPath, Buffer.from("dirty-wal-bytes"));
      assert.throws(
        () => createResearchBackup({ storePath, dvlDir, backupDir: path.join(root, "b-wal") }),
        /sidecar present/
      );
      assert.equal(fs.existsSync(walPath), true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses symlinks in DVL directory and backup directory", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);
      const outside = path.join(root, "outside.json");
      fs.writeFileSync(outside, "{}");
      fs.symlinkSync(outside, path.join(dvlDir, "escape.json"));

      assert.throws(
        () => createResearchBackup({ storePath, dvlDir, backupDir: path.join(root, "b-sym") }),
        /Symlink/
      );

      fs.unlinkSync(path.join(dvlDir, "escape.json"));
      const backupDir = path.join(root, "b-ok");
      createResearchBackup({ storePath, dvlDir, backupDir });
      fs.symlinkSync(outside, path.join(backupDir, "dvl", "link.json"));

      assert.throws(() => verifyResearchBackup(backupDir), /Symlink/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("detects 1-byte tamper in SQLite, snapshot, ledger, manifest, and unexpected extra files", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);
      const baseBackup = path.join(root, "b-base");
      createResearchBackup({ storePath, dvlDir, backupDir: baseBackup });

      const tamperCases: Array<{ label: string; mutate: (dir: string) => void; expectRe: RegExp }> = [
        {
          label: "SQLite tamper",
          mutate: (dir) => {
            const p = path.join(dir, "store", "oasios_store.sqlite");
            const buf = fs.readFileSync(p);
            buf[buf.length - 1] ^= 0x01;
            fs.writeFileSync(p, buf);
          },
          expectRe: /hash mismatch|integrity_check|differs from manifest/,
        },
        {
          label: "Snapshot tamper",
          mutate: (dir) => {
            const p = path.join(dir, "dvl", "snapshots", "2026-W50.json");
            fs.writeFileSync(p, fs.readFileSync(p, "utf8") + " ");
          },
          expectRe: /size mismatch|hash mismatch/,
        },
        {
          label: "Forecast ledger tamper",
          mutate: (dir) => {
            const p = path.join(dir, "dvl", "dvl_forecast_registry.jsonl");
            fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("0.65", "0.66"));
          },
          expectRe: /hash mismatch/,
        },
        {
          label: "Manifest tamper",
          mutate: (dir) => {
            const p = path.join(dir, "backup-manifest.json");
            const m = JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, unknown>;
            m.created_at = "2026-12-15T06:00:00.000Z";
            fs.writeFileSync(p, canonicalJson(m) + "\n");
          },
          expectRe: /manifest hash mismatch/,
        },
        {
          label: "Unexpected extra file",
          mutate: (dir) => {
            fs.writeFileSync(path.join(dir, "extra.txt"), "intruder");
          },
          expectRe: /Unexpected extra file/,
        },
        {
          label: "Bare benchmark summary without dataset",
          mutate: (dir) => {
            const dvl = path.join(dir, "dvl");
            fs.unlinkSync(path.join(dvl, "direction_benchmark_dataset.json"));
            fs.writeFileSync(path.join(dvl, "direction_benchmark_summary.json"), JSON.stringify({ overall_accuracy: 0.99 }));
          },
          expectRe: /Missing file|Unexpected extra file/,
        },
      ];

      for (const tc of tamperCases) {
        const copyDir = path.join(root, `tamper-${tc.label.replace(/\s+/g, "-")}`);
        fs.cpSync(baseBackup, copyDir, { recursive: true });
        tc.mutate(copyDir);
        const targetStore = path.join(root, `out-${tc.label.replace(/\s+/g, "-")}.sqlite`);
        assert.throws(() => verifyResearchBackup(copyDir), tc.expectRe, tc.label);
        assert.throws(
          () => restoreResearchBackup({ backupDir: copyDir, targetStorePath: targetStore }),
          tc.expectRe,
          tc.label
        );
        assert.equal(fs.existsSync(targetStore), false, `${tc.label} must not write target`);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses overwriting existing restore target store or DVL directory", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);
      const backupDir = path.join(root, "backup");
      createResearchBackup({ storePath, dvlDir, backupDir });

      const existingStore = path.join(root, "existing.sqlite");
      fs.writeFileSync(existingStore, "preserve-me");
      assert.throws(
        () =>
          restoreResearchBackup({
            backupDir,
            targetStorePath: existingStore,
            targetDvlDir: path.join(root, "new-dvl"),
          }),
        /already exists/
      );
      assert.equal(fs.readFileSync(existingStore, "utf8"), "preserve-me");

      const existingDvl = path.join(root, "existing-dvl");
      fs.mkdirSync(existingDvl);
      fs.writeFileSync(path.join(existingDvl, "keep.txt"), "safe");
      assert.throws(
        () =>
          restoreResearchBackup({
            backupDir,
            targetStorePath: path.join(root, "fresh.sqlite"),
            targetDvlDir: existingDvl,
          }),
        /already exists/
      );
      assert.equal(fs.readFileSync(path.join(existingDvl, "keep.txt"), "utf8"), "safe");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects bare self-declared direction benchmark summary inside source DVL directory", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);
      fs.unlinkSync(path.join(dvlDir, "direction_benchmark_dataset.json"));
      fs.writeFileSync(
        path.join(dvlDir, "direction_benchmark_summary.json"),
        JSON.stringify({ schema_version: "dvl-direction-benchmark-summary-v1", overall_accuracy: 0.99 })
      );
      assert.throws(
        () => createResearchBackup({ storePath, dvlDir, backupDir: path.join(root, "b-bad-bench") }),
        /DIRECTION_BENCHMARK_ARTIFACT_INVALID/
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("runs CLI scripts/backup-research.ts round-trip and exits nonzero on tamper", () => {
    const root = makeTempDir();
    try {
      const { storePath, dvlDir } = populateIsolatedResearchState(root);
      const backupDir = path.join(root, "cli-backup");
      const restoredStore = path.join(root, "cli-restored", "oasios_store.sqlite");
      const restoredDvl = path.join(root, "cli-restored", "dvl");
      const cli = path.resolve("scripts/backup-research.ts");

      const backupOut = execFileSync(
        process.execPath,
        ["--import", "tsx", cli, "backup", "--store", storePath, "--dvl", dvlDir, "--out", backupDir],
        { encoding: "utf8" }
      );
      const parsedBackup = JSON.parse(backupOut) as { valid: boolean; manifest_sha256: string };
      assert.equal(parsedBackup.valid, true);

      const verifyOut = execFileSync(
        process.execPath,
        ["--import", "tsx", cli, "verify", "--backup", backupDir],
        { encoding: "utf8" }
      );
      assert.equal(JSON.parse(verifyOut).manifest_sha256, parsedBackup.manifest_sha256);

      const restoreOut = execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          cli,
          "restore",
          "--backup",
          backupDir,
          "--store",
          restoredStore,
          "--dvl",
          restoredDvl,
        ],
        { encoding: "utf8" }
      );
      assert.equal(JSON.parse(restoreOut).source_attempts_count, 1);

      fs.writeFileSync(path.join(backupDir, "unexpected.tmp"), "bad");
      assert.throws(() => {
        execFileSync(process.execPath, ["--import", "tsx", cli, "verify", "--backup", backupDir], {
          stdio: "pipe",
        });
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
