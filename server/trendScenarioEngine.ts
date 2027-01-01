import crypto from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import type {
  DirectionBenchmarkPredictor,
  DirectionBenchmarkVerificationResult,
} from "./directionBenchmarkArtifact.ts";
import {
  assertD5GateAllowed,
  type DirectionBenchmarkGateSummary,
} from "./dvlD5Gate.ts";
import { SIGNAL_ACTIVITY_WARNING, type DvlTrendReportV1 } from "./dvlTrends.ts";
import { validateParametersDetailed } from "./parameterRules.ts";
import {
  applyTrendMappingRules,
  type ParameterChangeTrace,
  type TrendMappingRulesV1,
  type TrendVariant,
  type WhatIfAssumptionOverride,
} from "./trendScenarioRules.ts";
import type { ParameterConfig } from "./types.ts";

export interface TrendScenarioNarrativeSections {
  observed_foundations: string;
  extrapolations: string;
  consequences: string;
}

export interface TrendScenarioOutput {
  generation_method: "trend_based";
  variant: TrendVariant;
  random_seed: number;
  ontology_version: "1.0" | "2.0";
  validation_gate_status: "validated" | "unvalidated_what_if";
  empirical_coverage_ratio: 0;
  baseline_parameters_sha256: string;
  mapping_rules_version: string;
  mapping_rules_sha256: string;
  source_trend_sha256: string;
  source_benchmark_sha256?: string;
  source_benchmark_report_sha256?: string;
  effective_multiplier: number;
  applied_parameters: ParameterConfig;
  parameter_change_trace: ParameterChangeTrace[];
  parameter_validation: {
    valid: boolean;
    error_count: number;
    warning_count: number;
  };
  narrative_sections: TrendScenarioNarrativeSections;
  scenario_sha256: string;
}

export const ALL_TREND_VARIANTS: readonly TrendVariant[] = [
  "continuation",
  "acceleration",
  "saturation",
  "reversal",
];

function sha256Canonical(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function buildNarrativeSections(input: {
  trendReport: DvlTrendReportV1;
  variant: TrendVariant;
  effectiveMultiplier: number;
  rules: TrendMappingRulesV1;
  changeTrace: ParameterChangeTrace[];
  gateStatus: "validated" | "unvalidated_what_if";
}): TrendScenarioNarrativeSections {
  const slope = input.trendReport.velocity?.slope_per_bucket ?? 0;
  const sensitiveNote = input.trendReport.sensitivity?.single_source_sensitive
    ? ` Single-source sensitivity triggered (${input.trendReport.sensitivity.sensitive_sources.join(", ")}).`
    : " Leave-one-source-out sensitivity did not flag a single dominant source.";

  const observedFoundations =
    `Observed signal-activity foundation: ${input.trendReport.comparable_weeks} comparable complete UTC weeks ` +
    `for metric "${input.trendReport.metric}" (weekly OLS slope ${slope}, direction ${input.trendReport.velocity?.direction ?? "unknown"}). ` +
    `${SIGNAL_ACTIVITY_WARNING}${sensitiveNote} ` +
    `Source trend digest: ${input.trendReport.trend_sha256}.`;

  const changedSummary =
    input.changeTrace.length > 0
      ? input.changeTrace
          .map(
            (t) =>
              `${t.parameter}: ${t.baseline_value} -> ${t.applied_value} (delta ${t.delta >= 0 ? "+" : ""}${t.delta}, ${t.change_kind} via ${t.rule_id})`
          )
          .join("; ")
      : "no parameters crossed change thresholds";

  const extrapolations =
    `Extrapolation (${input.variant}, multiplier ${input.effectiveMultiplier}x, rules ${input.rules.mapping_rules_version}, ` +
    `gate status ${input.gateStatus}): ${changedSummary}.`;

  const consequences =
    `Speculative consequences (not observed facts): under the "${input.variant}" variant, downstream dynamics are ` +
    `evaluated strictly from the adjusted parameters above while keeping protected capability parameters isolated ` +
    `from publication frequency alone. Generated prose must never re-enter as evidence.`;

  return {
    observed_foundations: observedFoundations,
    extrapolations,
    consequences,
  };
}

export function generateTrendBasedScenario(input: {
  baselineParameters: ParameterConfig;
  randomSeed: number;
  trendReport: DvlTrendReportV1;
  rules: TrendMappingRulesV1;
  rulesSha256: string;
  variant: TrendVariant;
  ontologyVersion?: "1.0" | "2.0";
  benchmarkSummary?: DirectionBenchmarkGateSummary | null;
  benchmarkDataset?: unknown;
  benchmarkVerification?: DirectionBenchmarkVerificationResult | null;
  benchmarkPredictor?: DirectionBenchmarkPredictor;
  benchmarkPredictorVersion?: string;
  allowUnvalidatedWhatIf?: boolean;
  horizonSteps?: number;
  whatIfAssumptions?: WhatIfAssumptionOverride[];
}): TrendScenarioOutput {
  const { validation_gate_status: gateStatus, benchmark_verification: benchVerification } =
    assertD5GateAllowed({
      trendReport: input.trendReport,
      benchmarkSummary: input.benchmarkSummary,
      benchmarkDataset: input.benchmarkDataset,
      benchmarkVerification: input.benchmarkVerification,
      benchmarkPredictor: input.benchmarkPredictor,
      benchmarkPredictorVersion: input.benchmarkPredictorVersion,
      allowUnvalidatedWhatIf: input.allowUnvalidatedWhatIf,
    });

  const baselineSha = sha256Canonical(input.baselineParameters);
  const slopePerWeek = input.trendReport.velocity?.slope_per_bucket ?? 0;

  const { appliedParameters, changeTrace, effectiveMultiplier } = applyTrendMappingRules({
    baselineParameters: input.baselineParameters,
    metric: input.trendReport.metric,
    slopePerWeek,
    variant: input.variant,
    rules: input.rules,
    sourceTrendSha256: input.trendReport.trend_sha256,
    horizonSteps: input.horizonSteps,
    whatIfAssumptions: input.whatIfAssumptions,
  });

  const validation = validateParametersDetailed(appliedParameters);
  const narrativeSections = buildNarrativeSections({
    trendReport: input.trendReport,
    variant: input.variant,
    effectiveMultiplier,
    rules: input.rules,
    changeTrace,
    gateStatus,
  });

  const benchmarkBindings =
    gateStatus === "validated" &&
    benchVerification?.dataset_sha256 &&
    benchVerification.report_sha256
      ? {
          source_benchmark_sha256: benchVerification.dataset_sha256,
          source_benchmark_report_sha256: benchVerification.report_sha256,
        }
      : {};

  const body = {
    generation_method: "trend_based" as const,
    variant: input.variant,
    random_seed: input.randomSeed,
    ontology_version: input.ontologyVersion ?? "2.0",
    validation_gate_status: gateStatus,
    empirical_coverage_ratio: 0 as const,
    baseline_parameters_sha256: baselineSha,
    mapping_rules_version: input.rules.mapping_rules_version,
    mapping_rules_sha256: input.rulesSha256,
    source_trend_sha256: input.trendReport.trend_sha256,
    ...benchmarkBindings,
    effective_multiplier: effectiveMultiplier,
    applied_parameters: appliedParameters,
    parameter_change_trace: changeTrace,
    parameter_validation: {
      valid: validation.valid,
      error_count: validation.errors.length,
      warning_count: validation.warnings.length,
    },
    narrative_sections: narrativeSections,
  };

  return {
    ...body,
    scenario_sha256: sha256Canonical(body),
  };
}

export function generateTrendScenarioFamily(input: {
  baselineParameters: ParameterConfig;
  randomSeed: number;
  trendReport: DvlTrendReportV1;
  rules: TrendMappingRulesV1;
  rulesSha256: string;
  ontologyVersion?: "1.0" | "2.0";
  benchmarkSummary?: DirectionBenchmarkGateSummary | null;
  benchmarkDataset?: unknown;
  benchmarkVerification?: DirectionBenchmarkVerificationResult | null;
  benchmarkPredictor?: DirectionBenchmarkPredictor;
  benchmarkPredictorVersion?: string;
  allowUnvalidatedWhatIf?: boolean;
  horizonSteps?: number;
  whatIfAssumptions?: WhatIfAssumptionOverride[];
}): TrendScenarioOutput[] {
  return ALL_TREND_VARIANTS.map((variant) =>
    generateTrendBasedScenario({
      ...input,
      variant,
    })
  );
}
