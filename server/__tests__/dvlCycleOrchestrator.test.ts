import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  CycleLockError,
  getCycleStatus,
  getNextProspectiveIsoUtcWeek,
  runWeeklyCycle,
  withCycleLock,
} from "../dvlCycleOrchestrator.ts";
import {
  DVL_ONTOLOGY_VERSION,
  scoreWeeklyForecasts,
} from "../dvlForecastRunner.ts";
import { readExecutionEvents } from "../executionMetrics.ts";
import { readMixedForecastRegistry } from "../forecastRegistry.ts";
import { createSourceAttempt } from "../sourceAttempts.ts";
import { computeSourcePanelSha256, type SourcePanelV1 } from "../sourcePanel.ts";
import type { SignalRecord } from "../types.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  type ResearchMandateV1,
} from "../researchMandate.ts";
import { verifyDecisionLedger } from "../researchDecisionStore.ts";
import {
  freezeWeeklySnapshot,
  getIsoUtcWeekBounds,
  type WeeklySnapshotV1,
} from "../weeklySnapshot.ts";

function writeFixtureMandate(dir: string): string {
  const { panel, panelSha256 } = makePanel();
  const base = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), DEFAULT_RESEARCH_MANDATE_PATH), "utf8")
  ) as ResearchMandateV1;
  const fixture: ResearchMandateV1 = {
    ...base,
    mandate_id: "oasios-test-cycle-v1",
    effective_from: "2026-01-01T00:00:00.000Z",
    expires_at: "2027-07-01T00:00:00.000Z",
    scope: {
      ...base.scope,
      panel_version: panel.panel_version,
      panel_sha256: panelSha256,
    },
  };
  const filePath = path.join(dir, "fixture_mandate.json");
  fs.writeFileSync(filePath, JSON.stringify(fixture, null, 2));
  return filePath;
}

function makePanel(): { panel: SourcePanelV1; panelSha256: string } {
  const panel: SourcePanelV1 = {
    schema_version: "dvl-source-panel-v1",
    panel_version: "test-panel-v1",
    description: "Isolated cycle test panel",
    sources: [
      {
        feed_id: "core_a",
        tier: "core",
        root_domain: "example.org",
        is_digest_or_aggregator: false,
      },
    ],
  };
  return { panel, panelSha256: computeSourcePanelSha256(panel) };
}

function makeWeekSnapshot(
  isoWeek: string,
  frozenAt: string,
  opts?: { count?: number; incomplete?: boolean }
): WeeklySnapshotV1 {
  const { panel, panelSha256 } = makePanel();
  const bounds = getIsoUtcWeekBounds(isoWeek);
  const count = opts?.count ?? 3;
  const pubBase = Date.parse(bounds.week_start) + 3_600_000;
  const signals: SignalRecord[] = Array.from({ length: count }, (_, idx) => ({
    id: `sig-${isoWeek}-${idx}`,
    title: `Verified signal ${idx} for ${isoWeek}`,
    description: `Observation ${idx}`,
    source_name: "example.org",
    source_feed_id: "core_a",
    source_url: `https://example.org/${isoWeek}/${idx}`,
    canonical_url: `https://example.org/${isoWeek}/${idx}`,
    publication_date: new Date(pubBase + idx * 60_000).toISOString(),
    collection_date: new Date(pubBase + idx * 60_000 + 30_000).toISOString(),
    created_at: new Date(pubBase + idx * 60_000 + 30_000).toISOString(),
    classification: "agents",
    content_hash: `hash-${isoWeek}-${idx}`,
    data_origin: "verified_external",
    relevance_score: 0.85,
    confidence_score: 0.8,
    metadata: {},
  })) as unknown as SignalRecord[];

  const sourceAttempts = opts?.incomplete
    ? []
    : [
        createSourceAttempt({
          panel_sha256: panelSha256,
          feed_id: "core_a",
          run_id: `run-${isoWeek}`,
          started_at: bounds.week_start,
          completed_at: bounds.week_end,
          recorded_at: bounds.week_end,
          status: "ok",
          fetched: count,
          digest_sha256: "a".repeat(64),
        }),
      ];

  return freezeWeeklySnapshot({
    isoWeek,
    signals,
    sourceAttempts,
    panel,
    panelSha256,
    frozenAt,
    governanceSha256: "b".repeat(64),
  });
}

describe("Stage 2: Unattended D0->D1 cycle orchestrator", () => {
  it("runs consecutive weeks unattended with zero interventions, v2.0 ontology, briefs, and reproducible scoring", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cycle-3w-"));
    try {
      const mandatePath = writeFixtureMandate(tmpDir);
      // W50 frozen Tue 2026-12-15T00:15Z -> registers prospective target W52 (starts Mon Dec 21)
      const w1 = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W50",
        mandatePath,
        now: () => new Date("2026-12-15T00:15:00.000Z"),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 4 }),
      });

      assert.equal(w1.resumed, false);
      assert.equal(w1.state.target_week, "2026-W52");
      assert.equal(w1.state.interventions_required, 0);
      assert.equal(w1.state.ontology_version, DVL_ONTOLOGY_VERSION);
      assert.equal(w1.state.artifacts.completeness, "complete");
      assert.ok(w1.state.artifacts.registered_count > 0);
      assert.ok(w1.state.artifacts.brief_json_path && fs.existsSync(w1.state.artifacts.brief_json_path));
      assert.ok(w1.state.artifacts.brief_md_path && fs.existsSync(w1.state.artifacts.brief_md_path));

      // W51 frozen Tue 2026-12-22T00:15Z -> registers prospective target W53 (starts Mon Dec 28)
      const w2 = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W51",
        mandatePath,
        now: () => new Date("2026-12-22T00:15:00.000Z"),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 6 }),
      });
      assert.equal(w2.state.target_week, "2026-W53");
      assert.equal(w2.state.interventions_required, 0);
      assert.equal(w2.state.artifacts.resolved_count, 0);
      assert.ok(w2.state.artifacts.registered_count > 0);

      // W52 frozen Tue 2026-12-29T00:15Z -> resolves W52 registered in W50, scores, registers 2027-W01
      const w3 = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W52",
        mandatePath,
        now: () => new Date("2026-12-29T00:15:00.000Z"),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 5 }),
      });

      assert.equal(w3.state.interventions_required, 0);
      assert.equal(w3.state.artifacts.resolved_count, w1.state.artifacts.registered_count);
      assert.ok(w3.state.artifacts.registered_count > 0);

      // Independent scoreWeeklyForecasts matches cycle briefing byte-for-byte
      const ledgerPath = path.join(tmpDir, "dvl_forecast_registry.jsonl");
      const independentScore = scoreWeeklyForecasts({ ledgerPath });
      const brief = JSON.parse(fs.readFileSync(w3.state.artifacts.brief_json_path!, "utf8"));
      assert.equal(brief.ontology_version, "2.0");
      assert.equal(brief.ledger.head, independentScore.registry_head);
      assert.deepEqual(brief.models, independentScore.models);
      assert.equal(brief.calibration.status, "insufficient_resolved_forecasts");

      // All v2 forecasts carry DVL_ONTOLOGY_VERSION ("2.0")
      const mixed = readMixedForecastRegistry(ledgerPath);
      assert.ok(mixed.forecasts.every((f) => f.latest.model.ontology_version === "2.0"));

      // P0-10 execution ledger & Phase 2 decision ledger hash chains intact
      const events = readExecutionEvents(path.join(tmpDir, "execution_events.jsonl"));
      assert.ok(events.entries >= 15);
      assert.ok(events.head);
      const decisionVerify = verifyDecisionLedger(path.join(tmpDir, "decisions.jsonl"));
      assert.equal(decisionVerify.valid, true);
      // 15 core D0/D1 decisions across 3 weeks plus Phase 3 autonomous study lifecycle decisions
      assert.ok(decisionVerify.entries >= 15, `expected >= 15 decisions, got ${decisionVerify.entries}`);

      // Read-only status reports all weeks with zero open exceptions
      const status = getCycleStatus(tmpDir);
      assert.equal(status.lock_active, false);
      assert.equal(status.total_weeks, 3);
      assert.equal(status.open_exceptions.length, 0);
      assert.ok(
        status.decisions_summary.by_outcome.auto_approved >= 15,
        `expected >= 15 auto_approved decisions, got ${status.decisions_summary.by_outcome.auto_approved}`
      );
      assert.equal(w3.phase3?.ran, true);
      assert.equal(w3.phase4?.ran, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("prevents duplicate registrations on sequential re-runs and blocks overlapping locks", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cycle-dup-"));
    try {
      const mandatePath = writeFixtureMandate(tmpDir);
      const nowIso = "2026-12-15T00:15:00.000Z";
      const first = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W50",
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 3 }),
      });
      const ledgerPath = path.join(tmpDir, "dvl_forecast_registry.jsonl");
      const countAfterFirst = readMixedForecastRegistry(ledgerPath).entries;

      // Clear step checkpoints to simulate a fresh duplicate scheduler invocation
      const stateFile = path.join(tmpDir, "cycle_state", "2026-W50.json");
      fs.rmSync(stateFile, { force: true });

      const second = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W50",
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: () => {
          throw new Error("Should verify existing immutable snapshot instead of re-freezing.");
        },
      });
      assert.equal(second.state.artifacts.registered_count, 0);
      assert.equal(second.state.artifacts.already_registered_count, first.state.artifacts.registered_count);
      assert.equal(readMixedForecastRegistry(ledgerPath).entries, countAfterFirst);

      // Same-week retry WITH state file intact checkpoints Phase 3 and Phase 4 without re-running them
      const third = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W50",
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: () => {
          throw new Error("Should verify existing immutable snapshot instead of re-freezing.");
        },
      });
      assert.equal(third.phase3?.ran, false);
      assert.equal(third.phase3?.skipped_reason, "already_checkpointed");
      assert.equal(third.phase4?.ran, false);
      assert.equal(third.phase4?.skipped_reason, "already_checkpointed");

      // Overlapping lock holder throws CycleLockError without deleting the existing lock
      const lockFile = path.join(tmpDir, ".cycle.lock");
      withCycleLock(tmpDir, "holder", () => {
        assert.throws(
          () =>
            runWeeklyCycle({
              dvlDir: tmpDir,
              isoWeek: "2026-W50",
              mandatePath,
              now: () => new Date(nowIso),
            }),
          CycleLockError
        );
        assert.equal(fs.existsSync(lockFile), true);
      });
      assert.equal(fs.existsSync(lockFile), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("resumes cleanly after crash/stop following freeze and resolve without duplicating work", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cycle-resume-"));
    try {
      const mandatePath = writeFixtureMandate(tmpDir);
      const w1 = "2026-W50";
      const nowIso = "2026-12-15T00:15:00.000Z";

      // Stop after freeze
      const afterFreeze = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: w1,
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 2 }),
        stopAfterStep: "freeze",
      });
      assert.equal(afterFreeze.stopped_after_step, "freeze");
      assert.equal(afterFreeze.state.steps.freeze.status, "completed");
      assert.equal(afterFreeze.state.steps.resolve.status, "pending");

      // Resume and stop after resolve
      const afterResolve = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: w1,
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: () => {
          throw new Error("Freeze must not re-run on resume.");
        },
        stopAfterStep: "resolve",
      });
      assert.equal(afterResolve.resumed, true);
      assert.equal(afterResolve.stopped_after_step, "resolve");
      assert.equal(afterResolve.state.steps.register.status, "pending");

      // Resume to completion
      const done = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: w1,
        mandatePath,
        now: () => new Date(nowIso),
        freezeSnapshotFn: () => {
          throw new Error("Freeze must not re-run on resume.");
        },
      });
      assert.equal(done.resumed, true);
      assert.equal(done.stopped_after_step, null);
      assert.equal(done.state.steps.brief.status, "completed");
      assert.equal(done.state.interventions_required, 0);
      assert.ok(done.state.artifacts.registered_count > 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("records incomplete outcomes as insufficient_data with null observed_value and rejects tampered snapshots", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cycle-inc-"));
    try {
      const mandatePath = writeFixtureMandate(tmpDir);
      // Register forecasts for W52 from complete W50
      const w1 = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W50",
        mandatePath,
        now: () => new Date("2026-12-15T00:15:00.000Z"),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 4 }),
      });
      assert.equal(w1.state.target_week, "2026-W52");
      assert.ok(w1.state.artifacts.registered_count > 0);

      // W52 arrives incomplete on Tue Dec 29 -> resolves W52 as insufficient_data with observed_value: null
      const w3 = runWeeklyCycle({
        dvlDir: tmpDir,
        isoWeek: "2026-W52",
        mandatePath,
        now: () => new Date("2026-12-29T00:15:00.000Z"),
        freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 1, incomplete: true }),
      });
      const mixed = readMixedForecastRegistry(path.join(tmpDir, "dvl_forecast_registry.jsonl"));
      const targetDate = getIsoUtcWeekBounds("2026-W52").week_end.slice(0, 10);
      const w52Forecasts = mixed.forecasts.filter((f) => f.identity.target_date === targetDate);
      assert.ok(w52Forecasts.length > 0);
      for (const f of w52Forecasts) {
        assert.equal(f.resolution?.value.status, "insufficient_data");
        assert.equal(f.resolution?.value.observed_value, null);
      }
      const brief = JSON.parse(fs.readFileSync(w3.state.artifacts.brief_json_path!, "utf8"));
      assert.ok(brief.blocked_or_missing.length > 0);

      // Tampering with frozen W50 snapshot causes fail-closed hash error on re-run
      const w50SnapPath = path.join(tmpDir, "snapshots", "2026-W50.json");
      const raw = JSON.parse(fs.readFileSync(w50SnapPath, "utf8")) as WeeklySnapshotV1;
      fs.writeFileSync(w50SnapPath, JSON.stringify({ ...raw, eligible_event_count: 999 }));
      fs.rmSync(path.join(tmpDir, "cycle_state", "2026-W50.json"), { force: true });
      assert.throws(() =>
        runWeeklyCycle({
          dvlDir: tmpDir,
          isoWeek: "2026-W50",
          mandatePath,
          now: () => new Date("2026-12-15T00:15:00.000Z"),
        })
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("refuses missed-deadline backdating and rejects clock-override flags on the CLI", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cycle-clock-"));
    try {
      const mandatePath = writeFixtureMandate(tmpDir);
      const targetWeek = getNextProspectiveIsoUtcWeek("2026-W50");
      assert.equal(targetWeek, "2026-W52");
      // W52 starts Mon 2026-12-21T00:00:00Z; running at 2026-12-21T00:00:00Z or later must refuse look-ahead.
      assert.throws(
        () =>
          runWeeklyCycle({
            dvlDir: tmpDir,
            isoWeek: "2026-W50",
            mandatePath,
            now: () => new Date("2026-12-21T00:01:00.000Z"),
            freezeSnapshotFn: (week, at) => makeWeekSnapshot(week, at, { count: 2 }),
          }),
        /look.?ahead/i
      );

      // CLI rejects --recorded-at, --resolved-at, --frozen-at
      for (const badFlag of ["--recorded-at", "--resolved-at", "--frozen-at"]) {
        assert.throws(() => {
          execFileSync(
            process.execPath,
            ["--import", "tsx", "scripts/dvl-cycle.ts", "weekly", badFlag, "2026-01-01T00:00:00.000Z"],
            { stdio: "pipe" }
          );
        });
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("aborts daily sync fail-closed before fetching when enabled feeds exceed mandate HTTP budget", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-daily-budget-"));
    try {
      const base = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), DEFAULT_RESEARCH_MANDATE_PATH), "utf8")
      ) as ResearchMandateV1;
      const tightMandate: ResearchMandateV1 = {
        ...base,
        mandate_id: "oasios-test-tight-budget",
        resource_budgets: {
          ...base.resource_budgets,
          max_http_requests_per_cycle: 1,
        },
      };
      const tightPath = path.join(tmpDir, "tight_mandate.json");
      fs.writeFileSync(tightPath, JSON.stringify(tightMandate, null, 2));

      assert.throws(() => {
        execFileSync(
          process.execPath,
          [
            "--import",
            "tsx",
            "scripts/dvl-cycle.ts",
            "daily",
            "--dry-run",
            "--dvl-dir",
            tmpDir,
            "--out",
            path.join(tmpDir, "digests"),
            "--mandate",
            tightPath,
          ],
          { stdio: "pipe" }
        );
      });

      const decisionVerify = verifyDecisionLedger(path.join(tmpDir, "decisions.jsonl"));
      assert.equal(decisionVerify.valid, true);
      const status = getCycleStatus(tmpDir);
      assert.equal(status.total_weeks, 1);
      const weekState = status.weeks[0]!;
      assert.equal(weekState.sync?.status, "failed");
      assert.equal(weekState.mandate_id, "oasios-test-tight-budget");
      assert.match(weekState.sync?.error ?? "", /\[budget_exceeded\] Pre-flight budget exceeded/);
      assert.equal(fs.existsSync(path.join(tmpDir, "digests")), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
