import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendForecastEvent,
  appendForecastEventV2,
  appendForecastEventsV2,
  listDueForecasts,
  readMixedForecastRegistry,
  verifyForecastRegistry,
} from "../forecastRegistry.ts";
import {
  brier,
  intervalScore,
  isCovered,
  mae,
  skillScore,
} from "../dvlScoring.ts";
import {
  runBetaBinomialModel,
  runCountModel,
  runHistoricalMeanModel,
  runLastValueModel,
  filterTrainingSnapshots,
} from "../dvlModels.ts";
import {
  registerWeeklyForecasts,
  resolveWeeklyForecasts,
  scoreWeeklyForecasts,
} from "../dvlForecastRunner.ts";
import { getIsoUtcWeekBounds, recomputeWeeklySnapshotSha256, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function sha256(seed: string): string {
  return crypto.createHash("sha256").update(seed).digest("hex");
}

function makeSnapshot(input: {
  isoWeek: string;
  eligibleEventCount: number;
  byCategory: Record<string, number>;
  completeness?: "complete" | "incomplete";
  frozenAt?: string;
  pairCount?: number;
}): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(input.isoWeek);
  const clusters: WeeklySnapshotV1["clusters"] = [];
  const total = input.eligibleEventCount;
  const pairCount = input.pairCount ?? 0;

  for (let i = 0; i < total; i += 1) {
    const isPair = i < pairCount;
    clusters.push({
      event_cluster_id: `evt-${input.isoWeek}-${i}`,
      representative_signal_id: `sig-${input.isoWeek}-${i}`,
      canonical_url: `https://example.org/${input.isoWeek}/${i}`,
      member_signal_ids: isPair
        ? [`sig-${input.isoWeek}-${i}`, `sig-${input.isoWeek}-${i}-b`]
        : [`sig-${input.isoWeek}-${i}`],
      independent_root_domains: ["openai.com"],
      independent_source_count: 1,
      excluded_digest_member_ids: [],
      earliest_publication_date: bounds.week_start,
    });
  }

  const snapshot: WeeklySnapshotV1 = {
    schema_version: "dvl-weekly-snapshot-v1",
    iso_week: bounds.iso_week,
    week_start: bounds.week_start,
    week_end: bounds.week_end,
    cutoff_at: bounds.cutoff_at,
    frozen_at: input.frozenAt ?? bounds.cutoff_at,
    panel_version: "dvl-panel-v1",
    panel_sha256: sha256("panel-v1"),
    classifier_version: "rule-multilabel-v2.1",
    dedup_version: "dvl-dedup-v1",
    rules_version: "dvl-week-rules-v1",
    completeness: input.completeness ?? "complete",
    core_sources_total: 12,
    core_sources_succeeded: input.completeness === "incomplete" ? 11 : 12,
    core_success_ratio: input.completeness === "incomplete" ? 0.9167 : 1,
    missing_sources: input.completeness === "incomplete" ? ["openai_news"] : [],
    raw_eligible_signal_count: input.eligibleEventCount,
    eligible_event_count: input.eligibleEventCount,
    dedup_ratio: input.eligibleEventCount > 0 ? 1 : null,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { ...input.byCategory },
    by_source_status: { ok: input.completeness === "incomplete" ? 11 : 12, error: input.completeness === "incomplete" ? 1 : 0, skipped: 0 },
    included_signal_ids: clusters.map((c) => c.representative_signal_id),
    clusters,
    snapshot_sha256: "",
  };
  snapshot.snapshot_sha256 = recomputeWeeklySnapshotSha256(snapshot);
  return snapshot;
}

function makeTempLedger(): { dir: string; ledgerPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-d1-"));
  return { dir, ledgerPath: path.join(dir, "forecasts.jsonl") };
}

describe("Sprint 3 — DVL Milestone D1 (Numerical Forecasts)", () => {
  it("keeps one eligible rules era and refuses to score against a different one", () => {
    const old = makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 10, byCategory: {} });
    const latest = makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 11, byCategory: {} });
    const future = makeSnapshot({ isoWeek: "2026-W51", eligibleEventCount: 12, byCategory: {} });
    latest.rules_version = "dvl-week-rules-v2";
    future.rules_version = "dvl-week-rules-v3";
    assert.throws(() => filterTrainingSnapshots({ snapshots: [old], cutoffAt: "2026-02-30T00:00:00Z" }), /Invalid cutoffAt/);
    const backfilled = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 10, byCategory: {},
      frozenAt: "2026-12-15T00:00:00.001Z" });
    const selected = filterTrainingSnapshots({
      snapshots: [future, old, latest, backfilled], cutoffAt: "2026-12-15T00:00:00.000Z",
    });
    assert.deepEqual(selected.map((snapshot) => snapshot.iso_week), ["2026-W49"]);

    const { dir, ledgerPath } = makeTempLedger();
    try {
      const registered = registerWeeklyForecasts({
        ledgerPath, snapshots: [old], targetWeek: "2026-W52",
        cutoffAt: "2026-12-15T00:00:00.000Z", recordedAt: "2026-12-15T01:00:00.000Z",
        models: ["last_value"],
      });
      assert.ok(registered.registered_count > 0);
      const target = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 10, byCategory: {} });
      target.rules_version = "dvl-week-rules-v2";
      target.snapshot_sha256 = recomputeWeeklySnapshotSha256(target);
      assert.throws(() => resolveWeeklyForecasts({ ledgerPath, targetSnapshot: target,
        resolvedAt: "2026-12-28T23:59:59.999Z" }), /available at resolution/);
      const result = resolveWeeklyForecasts({ ledgerPath, targetSnapshot: target, resolvedAt: "2026-12-29T01:00:00.000Z" });
      assert.ok(result.entries.length > 0);
      assert.ok(result.entries.every((entry) => entry.status === "insufficient_data" && entry.observed_value === null));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("binds weekly registration and resolution to exact UTC cutoff boundaries", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const training = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 9, byCategory: {} });
      const lateTraining = makeSnapshot({
        isoWeek: "2026-W49", eligibleEventCount: 99, byCategory: {},
        frozenAt: "2026-12-20T23:59:59.999Z",
      });
      const target = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 10, byCategory: {} });
      const registration = {
        ledgerPath,
        snapshots: [training, lateTraining],
        targetWeek: target.iso_week,
        cutoffAt: "2026-12-20T23:59:59.998Z",
        models: ["last_value" as const],
      };
      for (const recordedAt of [target.week_start, "2026-12-21T00:00:00.001Z"]) {
        assert.throws(() => registerWeeklyForecasts({ ...registration, recordedAt }),
          /must precede target week_start/);
        assert.equal(fs.existsSync(ledgerPath), false);
      }
      const registered = registerWeeklyForecasts({
        ...registration, recordedAt: "2026-12-20T23:59:59.999Z",
      });
      assert.deepEqual(registered.training_weeks, [training.iso_week]);
      const original = fs.readFileSync(ledgerPath);
      const previous = readMixedForecastRegistry(ledgerPath).forecasts[0];
      const replayedPayload = { ...previous.identity, ...previous.latest };
      assert.throws(() => appendForecastEventsV2(ledgerPath, "register",
        [{ ...replayedPayload, id: "new-forecast" }, replayedPayload],
        () => new Date("2026-12-20T23:59:59.999Z")), /already registered/);
      const resolution = { ledgerPath, targetWeek: target.iso_week, targetSnapshot: target };
      assert.throws(() => resolveWeeklyForecasts({ ...resolution, resolvedAt: "2026-12-28T23:59:59.999Z" }),
        /available at resolution/);
      assert.throws(() => resolveWeeklyForecasts({ ...resolution, targetSnapshot: training, resolvedAt: target.cutoff_at }),
        /ISO week and UTC boundaries/);
      const wrongBounds = { ...target, week_end: "2026-12-27T23:59:59.998Z" };
      wrongBounds.snapshot_sha256 = recomputeWeeklySnapshotSha256(wrongBounds);
      assert.throws(() => resolveWeeklyForecasts({ ...resolution, targetSnapshot: wrongBounds, resolvedAt: target.cutoff_at }),
        /ISO week and UTC boundaries/);
      assert.throws(() => resolveWeeklyForecasts({
        ...resolution, targetSnapshot: { ...target, eligible_event_count: 99 }, resolvedAt: target.cutoff_at,
      }), /hash mismatch/);
      const { completeness: _omitted, ...missingCompleteness } = target;
      void _omitted;
      const malformed = missingCompleteness as WeeklySnapshotV1;
      malformed.snapshot_sha256 = recomputeWeeklySnapshotSha256(malformed);
      assert.throws(() => resolveWeeklyForecasts({
        ...resolution, targetSnapshot: malformed, resolvedAt: target.cutoff_at,
      }), /completeness is invalid/);
      assert.deepEqual(fs.readFileSync(ledgerPath), original);
      const resolved = resolveWeeklyForecasts({ ...resolution, resolvedAt: target.cutoff_at });
      assert.equal(resolved.entries[0].observed_value, 10);
      assert.equal(resolveWeeklyForecasts({ ...resolution, resolvedAt: "2026-12-29T00:00:00.001Z" }).resolved_count, 0);
      assert.equal(verifyForecastRegistry(ledgerPath).entries, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects CLI clock overrides and enforces the explicit target week", async (t) => {
    const { dir, ledgerPath } = makeTempLedger();
    const originalArgv = process.argv;
    const originalExitCode = process.exitCode;
    const log = t.mock.method(console, "error", (..._args: unknown[]) => {});
    try {
      for (const [command, flag, at] of [
        ["register", "--recorded-at", "2026-12-20T23:59:59.999Z"],
        ["resolve", "--resolved-at", "2099-12-29T00:00:00.000Z"],
      ]) {
        for (const args of [[flag, at], [`${flag}=${at}`]]) {
          process.exitCode = originalExitCode;
          process.argv = [process.execPath, "dvl-forecast.ts", command, "--ledger", ledgerPath, ...args];
          await import(new URL(`../../scripts/dvl-forecast.ts?case=${command}-${args.length}`, import.meta.url).href);
          assert.equal(process.exitCode, 1);
          assert.match(String(log.mock.calls.at(-1)?.arguments[0]), /uses the write clock/);
          assert.equal(fs.existsSync(ledgerPath), false);
        }
      }
      const snapshotPath = path.join(dir, "outcome.json");
      const target = makeSnapshot({ isoWeek: "2026-W01", eligibleEventCount: 10, byCategory: {} });
      fs.writeFileSync(snapshotPath, JSON.stringify(target));
      for (const [name, args, message] of [
        ["wrong-week", ["--target-week=2026-W02"], /ISO week and UTC boundaries/],
        ["duplicate-week", ["--target-week=2026-W01", "--target-week", "2026-W02"], /Duplicate option --target-week/],
      ] as const) {
        process.exitCode = originalExitCode;
        process.argv = [
          process.execPath, "dvl-forecast.ts", "resolve", "--ledger", ledgerPath, "--snapshot", snapshotPath, ...args,
        ];
        await import(new URL(`../../scripts/dvl-forecast.ts?case=${name}`, import.meta.url).href);
        assert.equal(process.exitCode, 1);
        assert.match(String(log.mock.calls.at(-1)?.arguments[0]), message);
        assert.equal(fs.existsSync(ledgerPath), false);
      }
    } finally {
      process.argv = originalArgv;
      process.exitCode = originalExitCode;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rechecks the live registration deadline after planning and before any append", (t) => {
    const { dir, ledgerPath } = makeTempLedger();
    const training = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 9, byCategory: {} });
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-20T23:59:59.999Z") });
    try {
      assert.throws(() => registerWeeklyForecasts({
        ledgerPath,
        snapshots: [training],
        targetWeek: "2026-W52",
        get categories() {
          t.mock.timers.setTime(Date.parse("2026-12-21T00:00:00.000Z"));
          return [];
        },
        models: ["last_value"],
      }), /must precede target week_start/);
      assert.equal(fs.existsSync(ledgerPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it("D1-05.1: verifies mixed v1+v2 hash chains without altering historical v1 bytes", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const v1Entry = appendForecastEvent(
        ledgerPath,
        "register",
        {
          id: "legacy-v1-1",
          question: "Will the agency publish the benchmark?",
          domain: "governance",
          target_date: "2026-12-20",
          resolution_criteria: "Official PDF posted.",
          forecast_prob: 0.35,
          evidence: {
            cutoff_at: "2026-12-01T00:00:00.000Z",
            snapshot_sha256: sha256("v1-snap"),
            source_coverage: "12/12 core sources",
          },
          model: {
            name: "manual_v1",
            version: "1.0",
            configuration_sha256: sha256("v1-cfg"),
            ontology_version: "0.9.0",
          },
        },
        new Date("2026-12-02T00:00:00.000Z")
      );
      const v1Bytes = fs.readFileSync(ledgerPath, "utf8");

      const v2Entry = appendForecastEventV2(
        ledgerPath,
        "register",
        {
          id: "d1-v2-count-1",
          question: "Eligible event count for 2026-W51?",
          domain: "eligible_event_count",
          target_date: "2026-12-20",
          resolution_criteria: "Frozen weekly snapshot eligible_event_count.",
          metric_type: "count",
          point_estimate: 14,
          lower: 9,
          upper: 19,
          confidence_level: 0.8,
          evidence: {
            cutoff_at: "2026-12-08T00:00:00.000Z",
            snapshot_sha256: sha256("w49-snap"),
            iso_week: "2026-W49",
            panel_version: "dvl-panel-v1",
            rules_version: "dvl-week-rules-v1",
            source_coverage: "12/12 core sources succeeded",
          },
          model: {
            name: "count_model",
            version: "dvl-models-v1",
            configuration_sha256: sha256("d1-cfg"),
            ontology_version: "0.9.0",
          },
        },
        new Date("2026-12-08T01:00:00.000Z")
      );

      assert.equal(v2Entry.previous_sha256, v1Entry.sha256);
      assert.ok(fs.readFileSync(ledgerPath, "utf8").startsWith(v1Bytes));

      const verified = verifyForecastRegistry(ledgerPath, v2Entry.sha256);
      assert.equal(verified.entries, 2);
      assert.equal(verified.forecasts, 2);

      const mixed = readMixedForecastRegistry(ledgerPath);
      const projectedV1 = mixed.forecasts.find((f) => f.identity.id === "legacy-v1-1");
      assert.ok(projectedV1);
      assert.equal(projectedV1.schema_version, "oasios-forecast-registry-v1");
      assert.equal(projectedV1.latest.metric_type, "probability");
      assert.equal(projectedV1.latest.point_estimate, 0.35);
      assert.equal(projectedV1.latest.lower, null);
      assert.equal(projectedV1.latest.upper, null);

      const due = listDueForecasts(ledgerPath, "2026-12-10", 30);
      assert.equal(due.total_open, 2);
      assert.equal(due.upcoming.length, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D1-05.2: rejects v2 amend, non-finite values, invalid bounds, point outside interval, and look-ahead cutoff", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const base = {
        id: "d1-bad-1",
        question: "Count test",
        domain: "eligible_event_count",
        target_date: "2026-12-27",
        resolution_criteria: "Frozen weekly snapshot.",
        metric_type: "count" as const,
        point_estimate: 10,
        lower: 6,
        upper: 14,
        confidence_level: 0.8,
        evidence: {
          cutoff_at: "2026-12-15T00:00:00.000Z",
          snapshot_sha256: sha256("snap"),
          iso_week: "2026-W50",
          panel_version: "dvl-panel-v1",
          rules_version: "dvl-week-rules-v1",
          source_coverage: "12/12 core sources succeeded",
        },
        model: {
          name: "count_model",
          version: "dvl-models-v1",
          configuration_sha256: sha256("cfg"),
          ontology_version: "0.9.0",
        },
      };
      const now = new Date("2026-12-15T01:00:00.000Z");

      // v2 strictly rejects "amend"
      assert.throws(() =>
        appendForecastEventV2(ledgerPath, "amend" as unknown as "register", base, now)
      );
      // Non-finite
      assert.throws(() =>
        appendForecastEventV2(ledgerPath, "register", { ...base, point_estimate: Number.NaN }, now)
      );
      // lower > upper
      assert.throws(() =>
        appendForecastEventV2(ledgerPath, "register", { ...base, lower: 15, upper: 10 }, now)
      );
      // point_estimate outside [lower, upper]
      assert.throws(() =>
        appendForecastEventV2(ledgerPath, "register", { ...base, point_estimate: 20, lower: 6, upper: 14 }, now)
      );
      // confidence_level out of (0, 1)
      assert.throws(() =>
        appendForecastEventV2(ledgerPath, "register", { ...base, confidence_level: 1.0 }, now)
      );
      // evidence.cutoff_at > recorded_at
      assert.throws(() =>
        appendForecastEventV2(
          ledgerPath,
          "register",
          base,
          new Date("2026-12-14T23:59:59.000Z")
        ),
        /cutoff/i
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D1-05.3: enforces zero look-ahead leakage in runner registration", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const snaps = [
        makeSnapshot({ isoWeek: "2026-W47", eligibleEventCount: 10, byCategory: { alignment_and_safety: 4 } }),
        makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 12, byCategory: { alignment_and_safety: 5 } }),
        makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 11, byCategory: { alignment_and_safety: 4 } }),
        makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 13, byCategory: { alignment_and_safety: 6 } }),
        makeSnapshot({ isoWeek: "2026-W51", eligibleEventCount: 14, byCategory: { alignment_and_safety: 7 } }),
      ];

      // Target week W51 with cutoff inside W51 (after week_start) must throw
      assert.throws(() =>
        registerWeeklyForecasts({
          ledgerPath,
          snapshots: snaps,
          targetWeek: "2026-W51",
          cutoffAt: "2026-12-15T00:00:00.000Z",
          recordedAt: "2026-12-15T01:00:00.000Z",
        }),
        /look-ahead|week_start/i
      );

      // Valid cutoff before W51 (W50 cutoff is 2026-12-15T00:00:00.000Z — before W51? Wait: W50 is Dec 7..13, cutoff Dec 15 >= W51 start Dec 14!)
      // Use targetWeek 2026-W52 (starts 2026-12-21T00:00:00.000Z) with W50 cutoff 2026-12-15T00:00:00.000Z
      const res = registerWeeklyForecasts({
        ledgerPath,
        snapshots: snaps,
        targetWeek: "2026-W52",
        cutoffAt: "2026-12-15T00:00:00.000Z",
        recordedAt: "2026-12-15T01:00:00.000Z",
        categories: ["alignment_and_safety"],
      });
      // Must exclude W51 (cutoff 2026-12-22 > 2026-12-15)
      assert.equal(res.training_weeks.includes("2026-W51"), false);
      assert.deepEqual(res.training_weeks, ["2026-W47", "2026-W48", "2026-W49", "2026-W50"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D1-05.4: excludes incomplete weeks from training and resolves incomplete target week as insufficient_data", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const snaps = [
        makeSnapshot({ isoWeek: "2026-W46", eligibleEventCount: 10, byCategory: { alignment_and_safety: 4 } }),
        makeSnapshot({ isoWeek: "2026-W47", eligibleEventCount: 11, byCategory: { alignment_and_safety: 5 } }),
        makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 99, byCategory: { alignment_and_safety: 99 }, completeness: "incomplete" }),
        makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 12, byCategory: { alignment_and_safety: 5 } }),
        makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 13, byCategory: { alignment_and_safety: 6 } }),
      ];

      const reg = registerWeeklyForecasts({
        ledgerPath,
        snapshots: snaps,
        targetWeek: "2026-W52",
        cutoffAt: "2026-12-15T00:00:00.000Z",
        recordedAt: "2026-12-15T01:00:00.000Z",
        categories: ["alignment_and_safety"],
      });
      assert.equal(reg.training_weeks.includes("2026-W48"), false);
      assert.equal(reg.training_weeks.length, 4);

      const incompleteTarget = makeSnapshot({
        isoWeek: "2026-W52",
        eligibleEventCount: 0,
        byCategory: {},
        completeness: "incomplete",
      });
      const resolved = resolveWeeklyForecasts({
        ledgerPath,
        targetSnapshot: incompleteTarget,
        resolvedAt: "2026-12-29T01:00:00.000Z",
      });
      assert.ok(resolved.resolved_count > 0);
      assert.ok(resolved.entries.every((e) => e.status === "insufficient_data" && e.observed_value === null));

      const scoreReport = scoreWeeklyForecasts({ ledgerPath });
      assert.equal(scoreReport.calibration_status, "insufficient_resolved_forecasts");
      assert.ok(scoreReport.excluded_counts.insufficient_data > 0);
      assert.equal(scoreReport.total_scored, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D1-05.5: enforces minimum-history guard (<4 complete weeks -> insufficient_data, never 0)", () => {
    const threeWeeks = [
      makeSnapshot({ isoWeek: "2026-W47", eligibleEventCount: 10, byCategory: { alignment_and_safety: 4 } }),
      makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 12, byCategory: { alignment_and_safety: 5 } }),
      makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 11, byCategory: { alignment_and_safety: 4 } }),
    ];
    const cutoff = "2026-12-10T00:00:00.000Z";

    assert.equal(runLastValueModel({ snapshots: threeWeeks, cutoffAt: cutoff, targetMetric: "eligible_event_count" }).status, "ok");
    const hm = runHistoricalMeanModel({ snapshots: threeWeeks, cutoffAt: cutoff, targetMetric: "eligible_event_count" });
    const bb = runBetaBinomialModel({ snapshots: threeWeeks, cutoffAt: cutoff, category: "alignment_and_safety" });
    const cm = runCountModel({ snapshots: threeWeeks, cutoffAt: cutoff });

    assert.equal(hm.status, "insufficient_data");
    assert.equal(hm.point_estimate, null);
    assert.equal(bb.status, "insufficient_data");
    assert.equal(bb.point_estimate, null);
    assert.equal(cm.status, "insufficient_data");
    assert.equal(cm.point_estimate, null);
  });

  it("D1-05.6: switches count_model from poisson to negative_binomial under overdispersion with wider intervals", () => {
    const cutoff = "2026-12-20T00:00:00.000Z";
    const lowVar = [12, 11, 13, 12, 12, 11].map((n, i) =>
      makeSnapshot({ isoWeek: `2026-W4${i + 3}`, eligibleEventCount: n, byCategory: {} })
    );
    const highVar = [2, 24, 3, 25, 4, 22].map((n, i) =>
      makeSnapshot({ isoWeek: `2026-W4${i + 3}`, eligibleEventCount: n, byCategory: {} })
    );

    const pRes = runCountModel({ snapshots: lowVar, cutoffAt: cutoff });
    const nbRes = runCountModel({ snapshots: highVar, cutoffAt: cutoff });

    assert.equal(pRes.status, "ok");
    assert.equal(pRes.metadata.distribution_selected, "poisson");
    assert.equal(nbRes.status, "ok");
    assert.equal(nbRes.metadata.distribution_selected, "negative_binomial");

    const pWidth = (pRes.upper ?? 0) - (pRes.lower ?? 0);
    const nbWidth = (nbRes.upper ?? 0) - (nbRes.lower ?? 0);
    assert.ok(nbWidth > pWidth, `Expected NB interval width (${nbWidth}) > Poisson (${pWidth})`);
  });

  it("D1-05.7 & D1-05.8: runs automated register -> resolve -> score loop with baseline comparison and calibration gate", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      // 4 training weeks (W46..W49) + W50 buffer (cutoff Dec 15 >= W51 start Dec 14) -> predict W52 -> observe W52
      const training = [
        makeSnapshot({ isoWeek: "2026-W46", eligibleEventCount: 10, byCategory: { alignment_and_safety: 4 } }),
        makeSnapshot({ isoWeek: "2026-W47", eligibleEventCount: 12, byCategory: { alignment_and_safety: 5 } }),
        makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 11, byCategory: { alignment_and_safety: 4 } }),
        makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 13, byCategory: { alignment_and_safety: 6 } }),
        makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 12, byCategory: { alignment_and_safety: 5 } }),
      ];
      const target = makeSnapshot({
        isoWeek: "2026-W52",
        eligibleEventCount: 14,
        byCategory: { alignment_and_safety: 7 },
      });

      const reg = registerWeeklyForecasts({
        ledgerPath,
        snapshots: training,
        targetWeek: "2026-W52",
        cutoffAt: "2026-12-15T00:00:00.000Z",
        recordedAt: "2026-12-15T01:00:00.000Z",
        categories: ["alignment_and_safety"],
      });
      assert.ok(reg.registered_count >= 5);

      const resolved = resolveWeeklyForecasts({
        ledgerPath,
        targetSnapshot: target,
        resolvedAt: "2026-12-29T01:00:00.000Z",
      });
      assert.equal(resolved.resolved_count, reg.registered_count);

      const score1 = scoreWeeklyForecasts({ ledgerPath });
      const score2 = scoreWeeklyForecasts({ ledgerPath });
      assert.deepEqual(score1, score2);
      assert.equal(score1.calibration_status, "insufficient_resolved_forecasts");
      assert.ok(score1.total_scored >= 5);
      assert.ok(score1.models.some((m) => m.model_id === "count_model"));
      assert.ok(score1.models.some((m) => m.model_id === "last_value"));
      assert.ok(score1.models.some((m) => m.model_id === "historical_mean"));
      assert.ok(score1.models.some((m) => m.model_id === "beta_binomial"));
      assert.equal(score1.baselines.includes("last_value"), true);
      assert.equal(score1.baselines.includes("historical_mean"), true);

      // Direct unit checks on scoring primitives
      assert.equal(mae(12, 14), 2);
      assert.equal(brier(0.2, 1), 0.6400000000000001);
      assert.equal(isCovered(10, 16, 14), true);
      assert.equal(isCovered(10, 12, 14), false);
      assert.equal(intervalScore(10, 16, 14, 0.8), 6);
      assert.equal(skillScore(1, 2), 0.5);
      assert.equal(skillScore(1, 0), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
