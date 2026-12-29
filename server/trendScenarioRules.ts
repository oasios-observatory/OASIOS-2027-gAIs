import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import type { ParameterConfig } from "./types.ts";

export type TrendVariant = "continuation" | "acceleration" | "saturation" | "reversal";

export interface TrendMappingRuleEntry {
  rule_id: string;
  metric: string;
  target_parameter: string;
  min: number;
  max: number;
  slope_scale: number;
  max_abs_delta: number;
  change_kind: "trend_rule";
  rationale: string;
}

export interface TrendMappingRulesV1 {
  schema_version: "dvl-trend-mapping-rules-v1";
  mapping_rules_version: string;
  description: string;
  variant_multipliers: Record<TrendVariant, number>;
  default_horizon_steps: number;
  rules: TrendMappingRuleEntry[];
  protected_capability_parameters: string[];
}

export interface WhatIfAssumptionOverride {
  target_parameter: string;
  delta: number;
  rationale: string;
  min?: number;
  max?: number;
}

export interface ParameterChangeTrace {
  parameter: string;
  baseline_value: number;
  applied_value: number;
  delta: number;
  rule_id: string;
  rule_version: string;
  source_trend_sha256: string;
  change_kind: "trend_rule" | "what_if_assumption";
  basis?: "stated_what_if_assumption";
  signal_support?: "publication_frequency_cannot_establish_capability";
  rationale: string;
}

export function loadTrendMappingRules(
  rulesPath = path.resolve(process.cwd(), "config", "dvl", "trend_mapping_rules_v1.json")
): { rules: TrendMappingRulesV1; rules_sha256: string } {
  const parsed = JSON.parse(fs.readFileSync(path.resolve(rulesPath), "utf8")) as TrendMappingRulesV1;
  if (parsed.schema_version !== "dvl-trend-mapping-rules-v1") {
    throw new Error(`Unsupported mapping rules schema_version: "${String(parsed.schema_version)}"`);
  }
  const rulesSha256 = crypto
    .createHash("sha256")
    .update(canonicalJson(parsed))
    .digest("hex");
  return { rules: parsed, rules_sha256: rulesSha256 };
}

export function readNestedNumericParam(params: ParameterConfig, dottedPath: string): number {
  const [section, field] = dottedPath.split(".");
  if (!section || !field) {
    throw new Error(`Invalid dotted parameter path: "${dottedPath}"`);
  }
  const sec = (params as unknown as Record<string, Record<string, unknown>>)[section];
  if (!sec || typeof sec[field] !== "number" || !Number.isFinite(sec[field])) {
    throw new Error(`Numeric parameter "${dottedPath}" not found in ParameterConfig.`);
  }
  return sec[field] as number;
}

export function writeNestedNumericParam(
  params: ParameterConfig,
  dottedPath: string,
  value: number
): void {
  const [section, field] = dottedPath.split(".");
  if (!section || !field) {
    throw new Error(`Invalid dotted parameter path: "${dottedPath}"`);
  }
  const sec = (params as unknown as Record<string, Record<string, unknown>>)[section];
  if (!sec) {
    throw new Error(`Parameter section "${section}" not found in ParameterConfig.`);
  }
  sec[field] = value;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeVariantMultiplier(
  rules: TrendMappingRulesV1,
  variant: TrendVariant
): number {
  const mult = rules.variant_multipliers[variant];
  if (typeof mult !== "number" || !Number.isFinite(mult)) {
    throw new Error(`Missing variant multiplier for "${variant}".`);
  }
  return mult;
}

export function isProtectedCapabilityParameter(
  rules: TrendMappingRulesV1,
  dottedPath: string
): boolean {
  return rules.protected_capability_parameters.includes(dottedPath);
}

/**
 * Applies versioned D5 mapping rules (and optional explicit what-if assumptions) to a
 * deep clone of baselineParameters. Refuses to let trend rules mutate protected capability
 * parameters directly from publication frequency.
 */
export function applyTrendMappingRules(input: {
  baselineParameters: ParameterConfig;
  metric: string;
  slopePerWeek: number;
  variant: TrendVariant;
  rules: TrendMappingRulesV1;
  sourceTrendSha256: string;
  horizonSteps?: number;
  whatIfAssumptions?: WhatIfAssumptionOverride[];
}): {
  appliedParameters: ParameterConfig;
  changeTrace: ParameterChangeTrace[];
  effectiveMultiplier: number;
} {
  const appliedParameters = JSON.parse(JSON.stringify(input.baselineParameters)) as ParameterConfig;
  const changeTrace: ParameterChangeTrace[] = [];
  const effectiveMultiplier = computeVariantMultiplier(input.rules, input.variant);
  const horizonSteps = Math.max(
    1,
    Math.trunc(input.horizonSteps ?? input.rules.default_horizon_steps ?? 1)
  );

  for (const rule of input.rules.rules) {
    if (rule.metric !== input.metric) continue;
    if (isProtectedCapabilityParameter(input.rules, rule.target_parameter)) {
      throw new Error(
        `Rule "${rule.rule_id}" attempts to mutate protected capability parameter "${rule.target_parameter}" from signal activity.`
      );
    }
    const baseVal = readNestedNumericParam(appliedParameters, rule.target_parameter);
    const rawDelta = input.slopePerWeek * rule.slope_scale * effectiveMultiplier * horizonSteps;
    const boundedDelta = clamp(rawDelta, -rule.max_abs_delta, rule.max_abs_delta);
    const nextVal = Number(clamp(baseVal + boundedDelta, rule.min, rule.max).toFixed(6));
    const actualDelta = Number((nextVal - baseVal).toFixed(6));
    writeNestedNumericParam(appliedParameters, rule.target_parameter, nextVal);

    if (actualDelta !== 0) {
      changeTrace.push({
        parameter: rule.target_parameter,
        baseline_value: baseVal,
        applied_value: nextVal,
        delta: actualDelta,
        rule_id: rule.rule_id,
        rule_version: input.rules.mapping_rules_version,
        source_trend_sha256: input.sourceTrendSha256,
        change_kind: "trend_rule",
        rationale: rule.rationale,
      });
    }
  }

  for (const assumption of input.whatIfAssumptions ?? []) {
    const baseVal = readNestedNumericParam(appliedParameters, assumption.target_parameter);
    const min = assumption.min ?? 0;
    const max = assumption.max ?? 1;
    const nextVal = Number(clamp(baseVal + assumption.delta, min, max).toFixed(6));
    const actualDelta = Number((nextVal - baseVal).toFixed(6));
    writeNestedNumericParam(appliedParameters, assumption.target_parameter, nextVal);

    if (actualDelta !== 0) {
      const isProtected = isProtectedCapabilityParameter(input.rules, assumption.target_parameter);
      changeTrace.push({
        parameter: assumption.target_parameter,
        baseline_value: baseVal,
        applied_value: nextVal,
        delta: actualDelta,
        rule_id: `what-if:${assumption.target_parameter}`,
        rule_version: input.rules.mapping_rules_version,
        source_trend_sha256: input.sourceTrendSha256,
        change_kind: "what_if_assumption",
        basis: "stated_what_if_assumption",
        ...(isProtected
          ? { signal_support: "publication_frequency_cannot_establish_capability" as const }
          : {}),
        rationale: assumption.rationale,
      });
    }
  }

  return {
    appliedParameters,
    changeTrace,
    effectiveMultiplier,
  };
}
