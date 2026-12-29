import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { D5GateError, evaluateD5Gate } from "../dvlD5Gate.ts";
import { SIGNAL_ACTIVITY_WARNING, type DvlTrendReportV1 } from "../dvlTrends.ts";
import {
  generateTrendBasedScenario,
  generateTrendScenarioFamily,
} from "../trendScenarioEngine.ts";
import {
  loadTrendMappingRules,
  readNestedNumericParam,
} from "../trendScenarioRules.ts";
import type { ParameterConfig } from "../types.ts";

function makeValidTrendReport(options?: {
  status?: "ok" | "insufficient_data";
  slope?: number;
  metric?: string;
}): DvlTrendReportV1 {
  const status = options?.status ?? "ok";
  const slope = options?.slope ?? 1.5;
  const body: Omit<DvlTrendReportV1, "trend_sha256"> = {
    schema_version: "dvl-trend-report-v1",
    status,
    reason: status === "ok" ? null : "fewer_than_12_comparable_weeks",
    measurement_kind: "signal_activity",
    interpretation_warning: SIGNAL_ACTIVITY_WARNING,
    metric: options?.metric ?? "eligible_event_count",
    required_weeks: 12,
    comparable_weeks: status === "ok" ? 12 : 8,
    reference_versions: {
      panel_version: "dvl-panel-v1",
      classifier_version: "rule-multilabel-v2.1",
      dedup_version: "dvl-dedup-v1",
    },
    comparable_iso_weeks: [],
    excluded_incomplete_weeks: [],
    excluded_incomparable_weeks: [],
    level: status === "ok" ? { mean: 10, median: 10, min: 4, max: 18, latest_week: "2026-W13", latest_value: 18 } : null,
    change: status === "ok" ? { recent_4w_mean: 15, prior_4w_mean: 9, absolute_change: 6, relative_change_pct: 66.67 } : null,
    velocity:
      status === "ok"
        ? {
            slope_per_bucket: slope,
            slope_per_day: Number((slope / 7).toFixed(6)),
            intercept: 2,
            r_squared: 0.9,
            direction: slope > 0 ? "rising" : slope < 0 ? "falling" : "flat",
          }
        : null,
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

function getBaselineParams(): ParameterConfig {
  return JSON.parse(JSON.stringify(CONTROLLED_PRESETS[0].parameters)) as ParameterConfig;
}

describe("Sprint 7 — DVL Milestone D5 (trend_based Scenarios, Gated)", () => {
  it("D5-05.1: blocks live generation when direction benchmark lacks human validation; allows explicit what-if mode", () => {
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const trendReport = makeValidTrendReport();
    const baseline = getBaselineParams();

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
            paired_reviewers: 0,
            inter_annotator_kappa: null,
            overall_accuracy: null,
          },
        }),
      (err: unknown) => err instanceof D5GateError && err.code === "DIRECTION_BENCHMARK_UNVALIDATED"
    );

    const whatIf = generateTrendBasedScenario({
      baselineParameters: baseline,
      randomSeed: 42,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      variant: "continuation",
      benchmarkSummary: {
        paired_reviewers: 0,
        inter_annotator_kappa: null,
        overall_accuracy: null,
      },
      allowUnvalidatedWhatIf: true,
    });
    assert.equal(whatIf.validation_gate_status, "unvalidated_what_if");
    assert.equal(whatIf.empirical_coverage_ratio, 0);
  });

  it("D5-05.2: blocks even what-if mode when D4 trend report is insufficient_data or hash-tampered", () => {
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const baseline = getBaselineParams();
    const shortReport = makeValidTrendReport({ status: "insufficient_data" });

    assert.throws(
      () =>
        generateTrendBasedScenario({
          baselineParameters: baseline,
          randomSeed: 42,
          trendReport: shortReport,
          rules,
          rulesSha256: rules_sha256,
          variant: "continuation",
          allowUnvalidatedWhatIf: true,
        }),
      (err: unknown) => err instanceof D5GateError && err.code === "TREND_REPORT_INSUFFICIENT_DATA"
    );

    const tampered = { ...makeValidTrendReport(), trend_sha256: "0".repeat(64) };
    const gate = evaluateD5Gate({ trendReport: tampered, allowUnvalidatedWhatIf: true });
    assert.equal(gate.allowed, false);
    assert.ok(gate.blockers.includes("TREND_REPORT_HASH_MISMATCH"));
  });

  it("D5-05.3: never alters protected capability parameters from publication frequency alone", () => {
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const trendReport = makeValidTrendReport({ slope: 5.0 });
    const baseline = getBaselineParams();

    const out = generateTrendBasedScenario({
      baselineParameters: baseline,
      randomSeed: 7,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      variant: "acceleration",
      allowUnvalidatedWhatIf: true,
    });

    for (const protectedPath of rules.protected_capability_parameters) {
      assert.equal(
        readNestedNumericParam(out.applied_parameters, protectedPath),
        readNestedNumericParam(baseline, protectedPath),
        `Protected parameter ${protectedPath} should not shift from publication frequency`
      );
    }

    // Explicit what-if assumption is tagged separately and never disguised as a trend rule.
    const withWhatIf = generateTrendBasedScenario({
      baselineParameters: baseline,
      randomSeed: 7,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      variant: "continuation",
      allowUnvalidatedWhatIf: true,
      whatIfAssumptions: [
        {
          target_parameter: "ai_capability_progression.recursive_self_improvement_rate",
          delta: 0.05,
          rationale: "Hypothetical stress test assumption.",
        },
      ],
    });
    const trace = withWhatIf.parameter_change_trace.find(
      (t) => t.parameter === "ai_capability_progression.recursive_self_improvement_rate"
    );
    assert.ok(trace);
    assert.equal(trace.change_kind, "what_if_assumption");
    assert.equal(trace.basis, "stated_what_if_assumption");
    assert.equal(trace.signal_support, "publication_frequency_cannot_establish_capability");
  });

  it("D5-05.4: traces every modified parameter to a versioned rule and source_trend_sha256", () => {
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const trendReport = makeValidTrendReport({ slope: 1.5 });
    const baseline = getBaselineParams();

    const out = generateTrendBasedScenario({
      baselineParameters: baseline,
      randomSeed: 99,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      variant: "continuation",
      allowUnvalidatedWhatIf: true,
    });
    assert.ok(out.parameter_change_trace.length >= 1);
    for (const row of out.parameter_change_trace) {
      assert.equal(row.rule_version, rules.mapping_rules_version);
      assert.equal(row.source_trend_sha256, trendReport.trend_sha256);
    }
  });

  it("D5-05.5: generates all 4 variants from identical baseline and seed with separated narrative sections", () => {
    const { rules, rules_sha256 } = loadTrendMappingRules();
    const trendReport = makeValidTrendReport({ slope: 1.5 });
    const baseline = getBaselineParams();

    const family = generateTrendScenarioFamily({
      baselineParameters: baseline,
      randomSeed: 123,
      trendReport,
      rules,
      rulesSha256: rules_sha256,
      allowUnvalidatedWhatIf: true,
    });
    assert.equal(family.length, 4);
    assert.deepEqual(
      family.map((f) => f.variant),
      ["continuation", "acceleration", "saturation", "reversal"]
    );
    const baseHashes = new Set(family.map((f) => f.baseline_parameters_sha256));
    const seeds = new Set(family.map((f) => f.random_seed));
    assert.equal(baseHashes.size, 1);
    assert.equal(seeds.size, 1);

    for (const sc of family) {
      assert.ok(sc.narrative_sections.observed_foundations.includes(SIGNAL_ACTIVITY_WARNING));
      assert.ok(sc.narrative_sections.extrapolations.includes(sc.variant));
      assert.ok(sc.narrative_sections.consequences.includes("Speculative consequences"));
      assert.equal(sc.empirical_coverage_ratio, 0);
    }
  });
});
