import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import {
  DIRECTION_BENCHMARK_THRESHOLDS,
  type DirectionBenchmarkDataset,
  type DirectionBenchmarkItem,
  type DirectionChallengeTag,
  type DirectionLabel,
} from "../directionBenchmark.ts";
import {
  verifyDirectionBenchmarkArtifact,
} from "../directionBenchmarkArtifact.ts";
import { D5GateError, evaluateD5Gate } from "../dvlD5Gate.ts";
import { SIGNAL_ACTIVITY_WARNING, type DvlTrendReportV1 } from "../dvlTrends.ts";
import { generateTrendBasedScenario } from "../trendScenarioEngine.ts";
import { loadTrendMappingRules } from "../trendScenarioRules.ts";
import type { ParameterConfig } from "../types.ts";

function makeValidTrendReport(): DvlTrendReportV1 {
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
    comparable_iso_weeks: [],
    excluded_incomplete_weeks: [],
    excluded_incomparable_weeks: [],
    level: { mean: 10, median: 10, min: 4, max: 18, latest_week: "2026-W13", latest_value: 18 },
    change: { recent_4w_mean: 15, prior_4w_mean: 9, absolute_change: 6, relative_change_pct: 66.67 },
    velocity: {
      slope_per_bucket: 1.5,
      slope_per_day: Number((1.5 / 7).toFixed(6)),
      intercept: 2,
      r_squared: 0.9,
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
  const sha = crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
  return { ...body, trend_sha256: sha };
}

function makeItem(
  id: string,
  split: "dev" | "heldout",
  tag: DirectionChallengeTag,
  gold: DirectionLabel,
  textSuffix: string,
  reviews: Array<{ reviewer_id: string; direction: DirectionLabel }> = [
    { reviewer_id: "rev_a", direction: gold },
    { reviewer_id: "rev_b", direction: gold },
  ],
): DirectionBenchmarkItem {
  return {
    id,
    title: `Fixture ${id} ${textSuffix}`,
    content: `Synthetic dual-annotated direction benchmark fixture ${id} (${tag}) ${textSuffix}.`,
    source_name: "synthetic_fixture",
    parameter_dimension: "alignment_maturity",
    split,
    challenge_tag: tag,
    gold_direction: gold,
    reviews,
  };
}

function makeFrozenPassingDataset(): DirectionBenchmarkDataset {
  return {
    schema_version: "oasios-direction-benchmark-v1",
    benchmark_name: "synthetic-frozen-heldout-fixture",
    status: "frozen_heldout",
    description: "Synthetic unit-test fixture for P0-07 artifact verification.",
    thresholds: { ...DIRECTION_BENCHMARK_THRESHOLDS },
    items: [
      makeItem("d1", "dev", "affirmation", "positive", "dev-alpha"),
      makeItem("h1", "heldout", "affirmation", "positive", "heldout-one"),
      makeItem("h2", "heldout", "negation", "neutral", "heldout-two"),
      makeItem("h3", "heldout", "hedging", "neutral", "heldout-three"),
      makeItem("h4", "heldout", "failed_policy_proposal", "negative", "heldout-four"),
      makeItem("h5", "heldout", "mixed", "positive", "heldout-five"),
    ],
  };
}

describe("P0-07 — Direction benchmark artifact verification", () => {
  it("keeps config/benchmarks/direction_eval_protocol_v1.json honestly unvalidated", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.resolve("config/benchmarks/direction_eval_protocol_v1.json"), "utf8"),
    );
    const res = verifyDirectionBenchmarkArtifact({ dataset: raw });
    assert.equal(res.valid, false);
    assert.equal(res.code, "DIRECTION_BENCHMARK_UNVALIDATED");
    assert.ok(res.dataset_sha256 && /^[a-f0-9]{64}$/.test(res.dataset_sha256));
    assert.equal(res.report?.gates.human_annotation_ready, false);
  });

  it("rejects forged self-declared summaries without a backing dataset artifact", () => {
    const trendReport = makeValidTrendReport();
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const baseline = JSON.parse(JSON.stringify(CONTROLLED_PRESETS[0].parameters)) as ParameterConfig;

    const gate = evaluateD5Gate({
      trendReport,
      benchmarkSummary: {
        paired_reviewers: 3,
        inter_annotator_kappa: 0.95,
        overall_accuracy: 0.96,
        split_leakage: false,
      },
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.validation_gate_status, "blocked");
    assert.ok(gate.blockers.includes("DIRECTION_BENCHMARK_UNVALIDATED"));
    assert.match(gate.reasons.join(" "), /self-declared|dataset artifact/i);

    assert.throws(
      () =>
        generateTrendBasedScenario({
          baselineParameters: baseline,
          randomSeed: 42,
          trendReport,
          rules,
          rulesSha256: rules_sha256,
          variant: "continuation",
          benchmarkSummary: {
            paired_reviewers: 2,
            inter_annotator_kappa: 0.9,
            overall_accuracy: 0.92,
            split_leakage: false,
          },
        }),
      (err: unknown) => err instanceof D5GateError && err.code === "DIRECTION_BENCHMARK_UNVALIDATED",
    );
  });

  it("passes only a frozen, dual-annotated, leakage-free dataset meeting all thresholds and binds SHA-256", () => {
    const dataset = makeFrozenPassingDataset();
    const perfectPredict = (item: DirectionBenchmarkItem) => item.gold_direction;
    const verified = verifyDirectionBenchmarkArtifact({ dataset, predict: perfectPredict });
    assert.equal(verified.valid, true);
    assert.equal(verified.code, null);
    assert.ok(verified.summary && verified.dataset_sha256 && verified.report_sha256);

    const trendReport = makeValidTrendReport();
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const baseline = JSON.parse(JSON.stringify(CONTROLLED_PRESETS[0].parameters)) as ParameterConfig;

    const scenario = generateTrendBasedScenario({
      baselineParameters: baseline,
      randomSeed: 42,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      variant: "continuation",
      benchmarkDataset: dataset,
      benchmarkSummary: verified.summary,
      benchmarkPredictor: perfectPredict,
    });
    assert.equal(scenario.validation_gate_status, "validated");
    assert.equal(scenario.source_benchmark_sha256, verified.dataset_sha256);
    assert.equal(scenario.source_benchmark_report_sha256, verified.report_sha256);
    assert.equal(scenario.empirical_coverage_ratio, 0);
  });

  it("fails closed on invalid schema, development status, missing/failing tag gate, leakage, lowered thresholds, or tampered digest", () => {
    const perfectPredict = (item: DirectionBenchmarkItem) => item.gold_direction;

    // Malformed dataset
    const bad = verifyDirectionBenchmarkArtifact({ dataset: { schema_version: "wrong" } });
    assert.equal(bad.valid, false);
    assert.equal(bad.code, "DIRECTION_BENCHMARK_ARTIFACT_INVALID");

    // Non-frozen status
    const devStatus = { ...makeFrozenPassingDataset(), status: "development" as const };
    const devRes = verifyDirectionBenchmarkArtifact({ dataset: devStatus, predict: perfectPredict });
    assert.equal(devRes.valid, false);
    assert.equal(devRes.code, "DIRECTION_BENCHMARK_UNVALIDATED");

    // Single challenge tag failing (even if overall accuracy is high)
    const missingHedging: DirectionBenchmarkDataset = {
      ...makeFrozenPassingDataset(),
      items: makeFrozenPassingDataset().items.filter((i) => i.challenge_tag !== "hedging"),
    };
    assert.equal(
      verifyDirectionBenchmarkArtifact({ dataset: missingHedging, predict: perfectPredict }).valid,
      false,
    );

    const failNegation = makeFrozenPassingDataset();
    const negationMissPredict = (item: DirectionBenchmarkItem): DirectionLabel =>
      item.challenge_tag === "negation" ? "negative" : item.gold_direction;
    const negRes = verifyDirectionBenchmarkArtifact({
      dataset: failNegation,
      predict: negationMissPredict,
    });
    assert.equal(negRes.valid, false);
    assert.equal(negRes.code, "DIRECTION_BENCHMARK_UNVALIDATED");
    assert.match(negRes.reason ?? "", /negation/i);

    // Lowered thresholds inside dataset cannot bypass frozen bar
    const lowered = makeFrozenPassingDataset();
    lowered.thresholds = {
      min_overall_accuracy: 0.1,
      min_negation_accuracy: 0.1,
      min_hedging_accuracy: 0.1,
      min_failed_policy_accuracy: 0.1,
      min_inter_annotator_kappa: -1,
      min_paired_reviewers: 1,
    };
    const loweredRes = verifyDirectionBenchmarkArtifact({
      dataset: lowered,
      predict: negationMissPredict,
    });
    assert.equal(loweredRes.valid, false);
    assert.equal(loweredRes.code, "DIRECTION_BENCHMARK_UNVALIDATED");

    // Split leakage (duplicate text across dev and heldout)
    const leaky = makeFrozenPassingDataset();
    leaky.items[1] = { ...leaky.items[1], title: leaky.items[0].title, content: leaky.items[0].content };
    const leakyRes = verifyDirectionBenchmarkArtifact({ dataset: leaky, predict: perfectPredict });
    assert.equal(leakyRes.valid, false);
    assert.match(leakyRes.reason ?? "", /leakage/i);

    // Incomplete dual annotation
    const unpaired = makeFrozenPassingDataset();
    unpaired.items[1] = { ...unpaired.items[1], reviews: [{ reviewer_id: "rev_a", direction: "positive" }] };
    const unpairedRes = verifyDirectionBenchmarkArtifact({ dataset: unpaired, predict: perfectPredict });
    assert.equal(unpairedRes.valid, false);
    assert.match(unpairedRes.reason ?? "", /dual-annotated/i);

    // Tampered summary metric or digest
    const base = makeFrozenPassingDataset();
    const ok = verifyDirectionBenchmarkArtifact({ dataset: base, predict: perfectPredict });
    assert.ok(ok.summary);
    const tamperedSummary = { ...ok.summary, overall_accuracy: 0.9999 };
    const tamperRes = verifyDirectionBenchmarkArtifact({
      dataset: base,
      storedSummary: tamperedSummary,
      predict: perfectPredict,
    });
    assert.equal(tamperRes.valid, false);
    assert.equal(tamperRes.code, "DIRECTION_BENCHMARK_HASH_MISMATCH");

    // Missing report_sha256 in stored summary
    const { report_sha256: _drop, ...noReportSha } = ok.summary;
    const noShaRes = verifyDirectionBenchmarkArtifact({
      dataset: base,
      storedSummary: noReportSha,
      predict: perfectPredict,
    });
    assert.equal(noShaRes.valid, false);
    assert.equal(noShaRes.code, "DIRECTION_BENCHMARK_HASH_MISMATCH");

    // Tampered dataset vs valid summary
    const tamperedDataset = makeFrozenPassingDataset();
    tamperedDataset.items[1].content += " modified";
    const dsTamperRes = verifyDirectionBenchmarkArtifact({
      dataset: tamperedDataset,
      storedSummary: ok.summary,
      predict: perfectPredict,
    });
    assert.equal(dsTamperRes.valid, false);
    assert.equal(dsTamperRes.code, "DIRECTION_BENCHMARK_HASH_MISMATCH");
  });

  it("CLI rejects bare --benchmark summary and mismatched summary/dataset without writing output", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-p007-cli-"));
    try {
      const trendPath = path.join(tmpDir, "trend.json");
      const baselinePath = path.join(tmpDir, "baseline.json");
      const forgedSummaryPath = path.join(tmpDir, "forged_summary.json");
      const datasetPath = path.join(tmpDir, "dataset.json");
      const outPath = path.join(tmpDir, "family.json");

      fs.writeFileSync(trendPath, JSON.stringify(makeValidTrendReport()));
      fs.writeFileSync(baselinePath, JSON.stringify(CONTROLLED_PRESETS[0].parameters));
      fs.writeFileSync(
        forgedSummaryPath,
        JSON.stringify({
          paired_reviewers: 2,
          inter_annotator_kappa: 0.9,
          overall_accuracy: 0.9,
          split_leakage: false,
          dataset_sha256: "0".repeat(64),
          report_sha256: "0".repeat(64),
        }),
      );
      fs.writeFileSync(datasetPath, JSON.stringify(makeFrozenPassingDataset()));

      assert.throws(() =>
        execFileSync(
          process.execPath,
          [
            "--import",
            "tsx",
            "scripts/dvl-trend-scenarios.ts",
            "--trend-report",
            trendPath,
            "--baseline",
            baselinePath,
            "--benchmark",
            forgedSummaryPath,
            "--out",
            outPath,
          ],
          { encoding: "utf8", stdio: "pipe" },
        ),
      );
      assert.equal(fs.existsSync(outPath), false);

      assert.throws(() =>
        execFileSync(
          process.execPath,
          [
            "--import",
            "tsx",
            "scripts/dvl-trend-scenarios.ts",
            "--trend-report",
            trendPath,
            "--baseline",
            baselinePath,
            "--benchmark-dataset",
            datasetPath,
            "--benchmark",
            forgedSummaryPath,
            "--out",
            outPath,
          ],
          { encoding: "utf8", stdio: "pipe" },
        ),
      );
      assert.equal(fs.existsSync(outPath), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
