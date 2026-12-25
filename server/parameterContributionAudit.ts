import { readFileSync } from "node:fs";
import { CONTROLLED_PRESETS } from "./controlledPresets.ts";
import { deriveRegimeTags } from "./parameterEngine.ts";
import { PARAMETER_IMPACT_LIST } from "./parameterImpactMap.ts";
import { validateParametersDetailed } from "./parameterRules.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "./trajectoryEngine.ts";
import type { ParameterConfig, ParameterImpactClass } from "./types.ts";

type Value = string | number;
type Domain =
  | { type: "string"; enum: string[] }
  | { type: "number" | "integer"; minimum: number; maximum: number };

const schemaUrl = new URL("../config/schemas/parameter_schema.json", import.meta.url);
const packageUrl = new URL("../package.json", import.meta.url);
const referenceDate = "2026-01-01T00:00:00.000Z";
const metrics = [
  "ai_capability_index",
  "alignment_maturity",
  "governance_enforcement",
  "flashpoint_risk",
  "human_agency",
] as const;

function alternatives(domain: Domain): Value[] {
  if (domain.type === "string") return domain.enum;
  const { minimum, maximum } = domain;
  return [...new Set([0, 0.25, 0.5, 0.75, 1].map((fraction) => {
    const value = minimum + (maximum - minimum) * fraction;
    return domain.type === "integer" ? Math.round(value) : value;
  }))];
}

function evaluate(parameters: ParameterConfig) {
  const uncertainty = buildUncertaintyQuantification({ parameters, method: "controlled" });
  const trajectory = buildScenarioTrajectory({
    parameters,
    uncertainty,
    createdAtIso: referenceDate,
  });
  return {
    trajectory: {
      horizon: trajectory.horizon_years,
      regime: trajectory.transition_regime,
      peak_year: trajectory.peak_flashpoint_year,
      peak_risk: trajectory.peak_flashpoint_risk,
      max_lag: trajectory.max_alignment_lag,
      phases: trajectory.phases.map((phase) => [
        phase.year,
        ...metrics.map((metric) => phase[metric].value),
      ]),
    },
    regime_narrative: {
      regime_tags: deriveRegimeTags(parameters),
      drivers: trajectory.phases.map((phase) => phase.dominant_driver),
      events: trajectory.inflection_events,
      causal_links: trajectory.causal_links,
    },
    uncertainty: {
      bands: trajectory.phases.map((phase) =>
        metrics.map((metric) => [phase[metric].low, phase[metric].high])),
      quantification: uncertainty,
    },
  };
}

function changedKeys<T extends object>(baseline: T, modified: T): (keyof T)[] {
  return (Object.keys(baseline) as (keyof T)[]).filter(
    (key) => JSON.stringify(baseline[key]) !== JSON.stringify(modified[key]),
  );
}

function fieldValues(parameters: ParameterConfig, section: string) {
  return parameters[section as keyof ParameterConfig] as Record<string, Value>;
}

export function evaluateContributionTrial(
  preset: ParameterConfig,
  presetId: string,
  section: string,
  field: string,
  value: Value,
  outputs = evaluate(preset),
) {
  const original = fieldValues(preset, section)[field];
  const modified = structuredClone(preset);
  fieldValues(modified, section)[field] = value;
  const validation = validateParametersDetailed(modified);
  const trial = {
    preset_id: presetId,
    from: original,
    to: value,
    rule_flags: validation.crossFieldIssues.map(({ code, severity }) => ({ code, severity })),
  };
  if (!validation.valid) return { ...trial, status: "rejected" as const, errors: validation.errors };

  const observed = evaluate(modified);
  return {
    ...trial,
    status: "evaluated" as const,
    trajectory_changes: changedKeys(outputs.trajectory, observed.trajectory),
    regime_narrative_changes: changedKeys(outputs.regime_narrative, observed.regime_narrative),
    uncertainty_changes: changedKeys(outputs.uncertainty, observed.uncertainty),
    peak_flashpoint_risk_delta: observed.trajectory.peak_risk - outputs.trajectory.peak_risk,
    max_alignment_lag_delta: observed.trajectory.max_lag - outputs.trajectory.max_lag,
  };
}

export function auditParameterContribution() {
  const schema = JSON.parse(readFileSync(schemaUrl, "utf8")) as {
    properties: Record<string, { properties: Record<string, Domain> }>;
  };
  const engineVersion = (JSON.parse(readFileSync(packageUrl, "utf8")) as { version: string }).version;
  const schemaPaths = Object.entries(schema.properties).flatMap(([section, { properties }]) =>
    Object.keys(properties).map((field) => `${section}.${field}`));
  const impactPaths = new Set(PARAMETER_IMPACT_LIST.map(({ path }) => path));
  if (impactPaths.size !== PARAMETER_IMPACT_LIST.length ||
      schemaPaths.length !== impactPaths.size ||
      schemaPaths.some((path) => !impactPaths.has(path))) {
    throw new Error("Parameter schema and declared impact map cover different fields");
  }

  const baselines = CONTROLLED_PRESETS.map((preset) => {
    const validation = validateParametersDetailed(preset.parameters);
    if (!validation.valid) {
      throw new Error(`Invalid canonical preset ${preset.id}: ${validation.errors.join("; ")}`);
    }
    return { preset, outputs: evaluate(preset.parameters) };
  });

  const parameters = PARAMETER_IMPACT_LIST.map(({ path, section, field, impact, note }) => {
    const values = alternatives(schema.properties[section].properties[field]);
    const trials = baselines.flatMap(({ preset, outputs }) => {
      const original = fieldValues(preset.parameters, section)[field];
      return values.filter((value) => value !== original).map((value) => {
        return evaluateContributionTrial(preset.parameters, preset.id, section, field, value, outputs);
      });
    });
    const evaluated = trials.filter((trial) => trial.status === "evaluated");
    const trajectoryCount = evaluated.filter((trial) => trial.trajectory_changes.length > 0).length;
    const narrativeCount = evaluated.filter((trial) => trial.regime_narrative_changes.length > 0).length;
    const observedImpact: ParameterImpactClass | null = evaluated.length === 0
      ? null
      : trajectoryCount > 0
        ? "trajectory"
        : narrativeCount > 0 ? "regime_narrative" : "inert";
    return {
      path,
      declared_impact: impact,
      declaration_note: note,
      observed_impact: observedImpact,
      matches_declaration: observedImpact === null ? null : observedImpact === impact,
      evaluated_count: evaluated.length,
      rejected_count: trials.length - evaluated.length,
      trajectory_change_count: trajectoryCount,
      regime_narrative_change_count: narrativeCount,
      uncertainty_change_count: evaluated.filter((trial) => trial.uncertainty_changes.length > 0).length,
      trials,
    };
  });

  return {
    schema_version: "parameter-contribution-audit-v1",
    engine_version: engineVersion,
    node_version: process.version,
    reference_date: referenceDate,
    excluded_from_pooled_stats: true,
    methodology: {
      design: "Each nominal contrast changes one input from a canonical preset. All other inputs are fixed.",
      sampling: "All alternative enum values and numeric endpoints and quartiles are tested. Integer alternatives are rounded and deduplicated.",
      constraints: "Trials with schema errors or hard rule violations are recorded as rejected. No auto-repair is applied.",
      classification: "The strongest observed effect takes precedence: reported trajectory point values, timing or regime; then regime tags or trajectory annotations; then inert. An input with zero evaluated trials is unclassified.",
      scope: "The audit tests deterministic trajectories without evidence or model-generated prose. Uncertainty changes are counted separately. Results are conditional on the tested presets, grid, and output precision. They do not establish real-world effects, interaction effects, or absence of effects elsewhere.",
    },
    presets: CONTROLLED_PRESETS.map(({ id, version, content_hash }) => ({ id, version, content_hash })),
    parameters,
  };
}
