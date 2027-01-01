import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getControlledPresetById } from "./controlledPresets.ts";
import { evaluateDiagnosticGate } from "./diagnosticGate.ts";
import { resolveOllamaConfig } from "./ollamaClient.ts";
import { deriveRegimeTags } from "./parameterEngine.ts";
import { getParameterImpact } from "./parameterImpactMap.ts";
import {
  repairCrossFieldRules,
  validateParametersDetailed,
  type CrossFieldRuleViolation,
  type RuleSeverity,
  type SchemaValidationIssue,
} from "./parameterRules.ts";
import {
  buildScenarioRecordWithValidation,
  resolveExperimentDefaults,
} from "./pipelineShared.ts";
import { generateNarrativeWithOptionalOllama } from "./scenarioEngine.ts";
import {
  buildEmergenceOntologyV2ForScenario,
  type OntologyVersion,
} from "./emergenceOntologyV2Engine.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "./trajectoryEngine.ts";
import type {
  ControlledConfigurationMode,
  ControlledExperimentalRole,
  ControlledGenerationMetadata,
  ExperimentRecord,
  ParameterConfig,
  ParameterImpactClass,
  ParameterSetRecord,
  ScenarioRecord,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export interface ParameterDiffEntry {
  path: string;
  before: unknown;
  after: unknown;
}

export interface ControlledValidationResponse {
  valid: boolean;
  errors: string[];
  warnings: string[];
  schema_issues: SchemaValidationIssue[];
  cross_field_issues: CrossFieldRuleViolation[];
  rule_warnings: CrossFieldRuleViolation[];
  repaired_parameters: ParameterConfig | null;
  repaired_rules: string[];
  diff: ParameterDiffEntry[];
}

export class ControlledValidationError extends Error {
  readonly status = 400;
  readonly conflicts: string[];
  readonly schema_issues: SchemaValidationIssue[];
  readonly cross_field_issues: CrossFieldRuleViolation[];
  readonly repaired_parameters: ParameterConfig | null;
  readonly diff: ParameterDiffEntry[];

  constructor(
    message: string,
    details: {
      conflicts: string[];
      schema_issues?: SchemaValidationIssue[];
      cross_field_issues?: CrossFieldRuleViolation[];
      repaired_parameters?: ParameterConfig | null;
      diff?: ParameterDiffEntry[];
    }
  ) {
    super(message);
    this.name = "ControlledValidationError";
    this.conflicts = details.conflicts;
    this.schema_issues = details.schema_issues ?? [];
    this.cross_field_issues = details.cross_field_issues ?? [];
    this.repaired_parameters = details.repaired_parameters ?? null;
    this.diff = details.diff ?? [];
  }
}

const INTEGER_FIELDS = new Set<string>([
  "ai_capability_progression.horizon_years",
  "technological_concentration.frontier_actor_count",
]);

const TWO_DECIMAL_FIELDS = new Set<string>([
  "economic_transformation.productivity_multiplier",
]);

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function computeParameterDiff(
  before: ParameterConfig,
  after: ParameterConfig
): ParameterDiffEntry[] {
  const diffs: ParameterDiffEntry[] = [];
  for (const section of Object.keys(before) as Array<keyof ParameterConfig>) {
    const bSec = before[section] as Record<string, unknown>;
    const aSec = (after[section] ?? {}) as Record<string, unknown>;
    for (const field of Object.keys(bSec)) {
      if (bSec[field] !== aSec[field]) {
        diffs.push({
          path: `${section}.${field}`,
          before: bSec[field],
          after: aSec[field],
        });
      }
    }
  }
  return diffs;
}

function areParametersEqual(a: ParameterConfig, b: ParameterConfig): boolean {
  return computeParameterDiff(a, b).length === 0;
}

export function validateControlledParameters(
  parameters: unknown,
  options?: { repairSeverities?: readonly RuleSeverity[] }
): ControlledValidationResponse {
  const detailed = validateParametersDetailed(parameters);
  const repairSeverities = options?.repairSeverities ?? ["hard"];
  const ruleWarnings = detailed.softIssues;

  // Only attempt cross-field rule repair when schema structure itself passes
  if (detailed.schemaIssues.length > 0) {
    return {
      valid: false,
      errors: detailed.errors,
      warnings: detailed.warnings,
      schema_issues: detailed.schemaIssues,
      cross_field_issues: detailed.crossFieldIssues,
      rule_warnings: ruleWarnings,
      repaired_parameters: null,
      repaired_rules: [],
      diff: [],
    };
  }

  const original = cloneJson(parameters as ParameterConfig);
  const candidate = cloneJson(parameters as ParameterConfig);
  const repairedRules = repairCrossFieldRules(candidate, repairSeverities);
  const diff = computeParameterDiff(original, candidate);

  if (detailed.valid) {
    return {
      valid: true,
      errors: [],
      warnings: detailed.warnings,
      schema_issues: [],
      cross_field_issues: detailed.crossFieldIssues,
      rule_warnings: ruleWarnings,
      repaired_parameters: candidate,
      repaired_rules: repairedRules,
      diff,
    };
  }

  return {
    valid: false,
    errors: detailed.errors,
    warnings: detailed.warnings,
    schema_issues: [],
    cross_field_issues: detailed.crossFieldIssues,
    rule_warnings: ruleWarnings,
    repaired_parameters: candidate,
    repaired_rules: repairedRules,
    diff,
  };
}

export interface GenerateControlledInput {
  experiment_id?: string;
  experiment_name?: string;
  title_hint?: string | null;
  configuration_mode: ControlledConfigurationMode;
  preset_id?: string | null;
  cloned_from_scenario_id?: string | null;
  experimental_role?: ControlledExperimentalRole;
  parameters: ParameterConfig;
  parameters_locked?: boolean;
  apply_auto_repair?: boolean;
  use_ollama?: boolean;
  ollama_model?: string | null;
  temperature?: number | null;
  random_seed?: number | null;
  interpolation?: ControlledGenerationMetadata["interpolation"];
  signals?: SignalRecord[];
  ontology_version?: OntologyVersion;
}

export interface GenerateControlledOutput {
  experiment: ExperimentRecord;
  parameterSet: ParameterSetRecord;
  scenario: ScenarioRecord;
  validationRecords: ValidationRecord[];
  generation_metadata: ControlledGenerationMetadata;
}

function resolveEffectiveParameters(input: {
  parameters: unknown;
  parametersLocked: boolean;
  applyAutoRepair: boolean;
  contextLabel?: string;
}): {
  requestedParameters: ParameterConfig;
  effectiveParameters: ParameterConfig;
  autoRepaired: boolean;
  repairedRules: string[];
  diff: ParameterDiffEntry[];
  ruleWarnings: CrossFieldRuleViolation[];
} {
  const prefix = input.contextLabel ? `${input.contextLabel}: ` : "";
  const requestedClone = cloneJson(input.parameters as ParameterConfig);
  const repairSeverities: readonly RuleSeverity[] =
    input.applyAutoRepair && !input.parametersLocked
      ? ["hard", "soft", "hypothesis"]
      : ["hard"];
  const validation = validateControlledParameters(requestedClone, {
    repairSeverities,
  });

  if (validation.valid) {
    if (
      input.applyAutoRepair &&
      !input.parametersLocked &&
      validation.repaired_parameters &&
      validation.repaired_rules.length > 0
    ) {
      return {
        requestedParameters: requestedClone,
        effectiveParameters: cloneJson(validation.repaired_parameters),
        autoRepaired: true,
        repairedRules: validation.repaired_rules,
        diff: validation.diff,
        ruleWarnings: validation.rule_warnings,
      };
    }
    return {
      requestedParameters: requestedClone,
      effectiveParameters: cloneJson(requestedClone),
      autoRepaired: false,
      repairedRules: [],
      diff: [],
      ruleWarnings: validation.rule_warnings,
    };
  }

  if (input.parametersLocked) {
    throw new ControlledValidationError(
      `${prefix}Locked parameters violate validation rules and cannot be silently repaired.`,
      {
        conflicts: validation.errors,
        schema_issues: validation.schema_issues,
        cross_field_issues: validation.cross_field_issues,
        repaired_parameters: validation.repaired_parameters,
        diff: validation.diff,
      }
    );
  }

  if (!input.applyAutoRepair) {
    throw new ControlledValidationError(
      `${prefix}Parameters violate validation rules (set apply_auto_repair: true or fix conflicts).`,
      {
        conflicts: validation.errors,
        schema_issues: validation.schema_issues,
        cross_field_issues: validation.cross_field_issues,
        repaired_parameters: validation.repaired_parameters,
        diff: validation.diff,
      }
    );
  }

  if (validation.schema_issues.length > 0 || !validation.repaired_parameters) {
    throw new ControlledValidationError(
      `${prefix}Schema violations cannot be auto-repaired.`,
      {
        conflicts: validation.errors,
        schema_issues: validation.schema_issues,
        cross_field_issues: validation.cross_field_issues,
      }
    );
  }

  const postCheck = validateParametersDetailed(validation.repaired_parameters);
  if (!postCheck.valid) {
    throw new ControlledValidationError(
      `${prefix}Auto-repair could not resolve all parameter conflicts.`,
      {
        conflicts: postCheck.errors,
        schema_issues: postCheck.schemaIssues,
        cross_field_issues: postCheck.crossFieldIssues,
      }
    );
  }

  return {
    requestedParameters: requestedClone,
    effectiveParameters: cloneJson(validation.repaired_parameters),
    autoRepaired: validation.repaired_rules.length > 0,
    repairedRules: validation.repaired_rules,
    diff: validation.diff,
    ruleWarnings: validation.rule_warnings,
  };
}

export async function generateControlledScenarioStateless(
  input: GenerateControlledInput
): Promise<GenerateControlledOutput> {
  const parametersLocked = input.parameters_locked !== false;
  const applyAutoRepair = Boolean(input.apply_auto_repair);
  const configurationMode: ControlledConfigurationMode =
    input.configuration_mode === "extreme_preset" ||
    input.configuration_mode === "interpolation_sweep"
      ? input.configuration_mode
      : "manual";
  const experimentalRole: ControlledExperimentalRole =
    input.experimental_role ??
    (configurationMode === "interpolation_sweep"
      ? "interpolation_point"
      : configurationMode === "extreme_preset"
        ? getControlledPresetById(input.preset_id ?? "")?.experimental_role ??
          "boundary_stress_test"
        : "controlled_comparison");

  const resolved = resolveEffectiveParameters({
    parameters: input.parameters,
    parametersLocked,
    applyAutoRepair,
  });

  const effectiveParams = resolved.effectiveParameters;
  const now = new Date().toISOString();
  const expDefaults = resolveExperimentDefaults();
  const seed =
    typeof input.random_seed === "number" && Number.isFinite(input.random_seed)
      ? Math.trunc(input.random_seed)
      : expDefaults.random_seed ?? expDefaults.default_random_seed;

  const experimentId = input.experiment_id || crypto.randomUUID();
  const parameterSetId = crypto.randomUUID();
  const scenarioId = crypto.randomUUID();

  const presetMeta = input.preset_id
    ? getControlledPresetById(input.preset_id) ?? null
    : null;
  const generationMetadata: ControlledGenerationMetadata = {
    configuration_mode: configurationMode,
    preset_id: input.preset_id ?? null,
    preset_version: presetMeta?.version ?? null,
    preset_class: presetMeta?.preset_class ?? null,
    preset_content_hash: presetMeta?.content_hash ?? null,
    parameter_source: "researcher_defined",
    parameters_locked: parametersLocked,
    experimental_role: experimentalRole,
    cloned_from_scenario_id: input.cloned_from_scenario_id ?? null,
    interpolation: input.interpolation ?? null,
    auto_repaired: resolved.autoRepaired,
    repaired_rules: resolved.repairedRules,
    requested_parameters: cloneJson(resolved.requestedParameters),
    applied_parameters: cloneJson(effectiveParams),
    repair_diff: resolved.diff,
    rule_warnings: resolved.ruleWarnings,
  };

  const presetLabel = presetMeta?.label ?? input.preset_id ?? null;
  const defaultExpName =
    input.experiment_name?.trim() ||
    (presetLabel
      ? `Controlled Preset: ${presetLabel}`
      : configurationMode === "interpolation_sweep"
        ? `Controlled Interpolation Sweep`
        : `Controlled Scenario · Seed ${seed}`);

  const ollamaCfg = resolveOllamaConfig();
  const useOllama = Boolean(input.use_ollama);
  const requestedModel =
    typeof input.ollama_model === "string" && input.ollama_model.trim()
      ? input.ollama_model.trim()
      : ollamaCfg.pipeline_default_model;
  const temperature =
    typeof input.temperature === "number" && Number.isFinite(input.temperature)
      ? input.temperature
      : null;

  const isOntologyV2 = input.ontology_version !== "1.0";
  const emergenceOntologyV2 = isOntologyV2
    ? buildEmergenceOntologyV2ForScenario({
        parameters: effectiveParams,
        method: "controlled",
        seed,
        createdAtIso: now,
      })
    : null;

  const gen = await generateNarrativeWithOptionalOllama(
    effectiveParams,
    parameterSetId,
    "controlled",
    seed,
    useOllama,
    requestedModel,
    { temperature, ontologyV2: emergenceOntologyV2 }
  );

  if (input.title_hint && input.title_hint.trim().length >= 3) {
    gen.payload.title = input.title_hint.trim().slice(0, 140);
  }

  const built = buildScenarioRecordWithValidation({
    scenarioId,
    experimentId,
    parameterSetId,
    method: "controlled",
    parameters: effectiveParams,
    payload: gen.payload,
    modelUsed: gen.modelUsed,
    modelVersion: gen.modelVersion,
    generatorClass: "ControlledScenarioGenerator",
    generatorVersion: "1.0.0",
    ollamaRequested: useOllama,
    ollamaTargetModel: requestedModel,
    ollamaTemperature: temperature,
    ollamaFallbackTriggered: gen.ollamaFallbackTriggered,
    ollamaError: gen.ollamaError,
    seed,
    parentScenarioIds: input.cloned_from_scenario_id
      ? [input.cloned_from_scenario_id]
      : [],
    extraProvenance: {
      controlled: generationMetadata,
    },
    timestamp: now,
    ontologyVersion: isOntologyV2 ? "2.0" : "1.0",
    emergenceOntologyV2,
  });

  // Strict lock invariant: never persist a mutated parameter vector when parameters_locked is true
  if (parametersLocked && !areParametersEqual(built.scenario.structured_data, input.parameters)) {
    throw new ControlledValidationError(
      "Internal lock violation: downstream pipeline attempted to modify locked parameters.",
      {
        conflicts: computeParameterDiff(input.parameters, built.scenario.structured_data).map(
          (d) => `${d.path} changed from ${String(d.before)} to ${String(d.after)}`
        ),
      }
    );
  }

  const parameterSet: ParameterSetRecord = {
    id: parameterSetId,
    experiment_id: experimentId,
    generation_method: "controlled",
    parameters: cloneJson(effectiveParams),
    generation_metadata: generationMetadata as unknown as Record<string, unknown>,
    random_seed: seed,
    created_at: now,
  };

  const completedAt = new Date().toISOString();
  const experiment: ExperimentRecord = {
    id: experimentId,
    name: defaultExpName,
    description: `Researcher-controlled scenario (${configurationMode}, role=${experimentalRole}, locked=${parametersLocked}). Excluded from pooled empirical statistics.`,
    generation_method: "controlled",
    status: "completed",
    configuration: {
      configuration_mode: configurationMode,
      preset_id: input.preset_id ?? null,
      parameters_locked: parametersLocked,
      experimental_role: experimentalRole,
      ...(isOntologyV2 ? { ontology_version: "2.0" as const } : {}),
    },
    diagnostic_gate: evaluateDiagnosticGate({
      scope: "batch",
      scenarios: [built.scenario],
      signals: input.signals ?? [],
      validationResults: built.validationRecords,
      persistedForAudit: false,
    }),
    random_seed: seed,
    created_at: now,
    updated_at: completedAt,
    started_at: now,
    completed_at: completedAt,
  };

  return {
    experiment,
    parameterSet,
    scenario: built.scenario,
    validationRecords: built.validationRecords,
    generation_metadata: generationMetadata,
  };
}

export interface InterpolateControlledInput {
  anchor_a_parameters: ParameterConfig;
  anchor_b_parameters: ParameterConfig;
  anchor_a_id?: string | null;
  anchor_b_id?: string | null;
  anchor_a_label?: string | null;
  anchor_b_label?: string | null;
  steps?: number;
  categorical_switch_at?: number;
  apply_auto_repair?: boolean;
  experiment_name?: string;
  random_seed?: number | null;
  signals?: SignalRecord[];
  ontology_version?: OntologyVersion;
}

export interface InterpolationStepPoint {
  step_index: number;
  steps_total: number;
  t: number;
  scenario: ScenarioRecord;
  parameterSet: ParameterSetRecord;
  generation_metadata: ControlledGenerationMetadata;
  transition_regime: string;
  regime_tags: string[];
  max_alignment_lag: number;
  peak_flashpoint_risk: number;
}

export interface InterpolationRegimeTransition {
  step_index: number;
  t: number;
  from_transition_regime: string;
  to_transition_regime: string;
  added_tags: string[];
  removed_tags: string[];
  max_alignment_lag_delta: number;
  peak_flashpoint_risk_delta: number;
  categorical_switched: boolean;
}

export interface InterpolateControlledOutput {
  experiment: ExperimentRecord;
  parameterSets: ParameterSetRecord[];
  scenarios: ScenarioRecord[];
  validationRecords: ValidationRecord[];
  points: InterpolationStepPoint[];
  regime_transitions: InterpolationRegimeTransition[];
  categorical_switch_at: number;
  steps: number;
}

export function buildInterpolatedParameters(
  anchorA: ParameterConfig,
  anchorB: ParameterConfig,
  t: number,
  categoricalSwitchAt: number
): ParameterConfig {
  const out = cloneJson(anchorA);
  const clampedT = Math.max(0, Math.min(1, t));
  for (const section of Object.keys(anchorA) as Array<keyof ParameterConfig>) {
    const aSec = anchorA[section] as Record<string, unknown>;
    const bSec = anchorB[section] as Record<string, unknown>;
    const oSec = out[section] as Record<string, unknown>;
    for (const field of Object.keys(aSec)) {
      const aVal = aSec[field];
      const bVal = bSec[field];
      const fullPath = `${section}.${field}`;
      if (typeof aVal === "number" && typeof bVal === "number") {
        const raw = aVal + (bVal - aVal) * clampedT;
        if (INTEGER_FIELDS.has(fullPath)) {
          oSec[field] = Math.round(raw);
        } else if (TWO_DECIMAL_FIELDS.has(fullPath)) {
          oSec[field] = Math.round(raw * 100) / 100;
        } else {
          oSec[field] = Math.round(raw * 10000) / 10000;
        }
      } else {
        oSec[field] = clampedT >= categoricalSwitchAt ? bVal : aVal;
      }
    }
  }
  return out;
}

export async function interpolateControlledScenariosStateless(
  input: InterpolateControlledInput
): Promise<InterpolateControlledOutput> {
  const rawSteps = Number(input.steps ?? 5);
  if (!Number.isFinite(rawSteps) || rawSteps < 2 || rawSteps > 21) {
    throw new ControlledValidationError(
      "steps must be an integer between 2 and 21.",
      { conflicts: [`Invalid steps=${String(input.steps)}; expected 2..21.`] }
    );
  }
  const steps = Math.trunc(rawSteps);
  const rawSwitch =
    typeof input.categorical_switch_at === "number" &&
    Number.isFinite(input.categorical_switch_at)
      ? input.categorical_switch_at
      : 0.5;
  const categoricalSwitchAt = Math.max(0.05, Math.min(1, rawSwitch));
  const applyAutoRepair = Boolean(input.apply_auto_repair);

  const anchorA = resolveEffectiveParameters({
    parameters: input.anchor_a_parameters,
    parametersLocked: !applyAutoRepair,
    applyAutoRepair,
    contextLabel: "Anchor A",
  }).effectiveParameters;
  const anchorB = resolveEffectiveParameters({
    parameters: input.anchor_b_parameters,
    parametersLocked: !applyAutoRepair,
    applyAutoRepair,
    contextLabel: "Anchor B",
  }).effectiveParameters;

  const anchorAId = input.anchor_a_id?.trim() || "anchor_a";
  const anchorBId = input.anchor_b_id?.trim() || "anchor_b";
  const anchorALabel = input.anchor_a_label?.trim() || anchorAId;
  const anchorBLabel = input.anchor_b_label?.trim() || anchorBId;

  const expDefaults = resolveExperimentDefaults();
  const baseSeed =
    typeof input.random_seed === "number" && Number.isFinite(input.random_seed)
      ? Math.trunc(input.random_seed)
      : expDefaults.random_seed ?? expDefaults.default_random_seed;
  const experimentId = crypto.randomUUID();
  const startedAt = new Date().toISOString();

  const parameterSets: ParameterSetRecord[] = [];
  const scenarios: ScenarioRecord[] = [];
  const validationRecords: ValidationRecord[] = [];
  const points: InterpolationStepPoint[] = [];

  for (let i = 0; i < steps; i += 1) {
    const t = Math.round((i / (steps - 1)) * 10000) / 10000;
    const rawPointParams = buildInterpolatedParameters(
      anchorA,
      anchorB,
      t,
      categoricalSwitchAt
    );
    const pointResolved = resolveEffectiveParameters({
      parameters: rawPointParams,
      parametersLocked: !applyAutoRepair,
      applyAutoRepair,
      contextLabel: `Interpolation step ${i} (t=${t.toFixed(2)})`,
    });

    const stepSeed = baseSeed + i;
    const parameterSetId = crypto.randomUUID();
    const scenarioId = crypto.randomUUID();
    const now = new Date().toISOString();
    const generationMetadata: ControlledGenerationMetadata = {
      configuration_mode: "interpolation_sweep",
      preset_id: null,
      preset_version: null,
      preset_class: null,
      preset_content_hash: null,
      parameter_source: "researcher_defined",
      parameters_locked: !applyAutoRepair,
      experimental_role: "interpolation_point",
      cloned_from_scenario_id: null,
      interpolation: {
        anchor_a_id: anchorAId,
        anchor_b_id: anchorBId,
        step_index: i,
        steps_total: steps,
        t,
      },
      auto_repaired: pointResolved.autoRepaired,
      repaired_rules: pointResolved.repairedRules,
      requested_parameters: cloneJson(pointResolved.requestedParameters),
      applied_parameters: cloneJson(pointResolved.effectiveParameters),
      repair_diff: pointResolved.diff,
      rule_warnings: pointResolved.ruleWarnings,
    };

    const isOntologyV2 = input.ontology_version !== "1.0";
    const emergenceOntologyV2 = isOntologyV2
      ? buildEmergenceOntologyV2ForScenario({
          parameters: pointResolved.effectiveParameters,
          method: "controlled",
          seed: stepSeed,
          createdAtIso: now,
        })
      : null;

    // Interpolation always runs deterministically by default (no LLM call overhead)
    const gen = await generateNarrativeWithOptionalOllama(
      pointResolved.effectiveParameters,
      parameterSetId,
      "controlled",
      stepSeed,
      false,
      undefined,
      { ontologyV2: emergenceOntologyV2 }
    );
    gen.payload.title = `${anchorALabel} -> ${anchorBLabel} (t=${t.toFixed(2)})`.slice(
      0,
      140
    );

    const built = buildScenarioRecordWithValidation({
      scenarioId,
      experimentId,
      parameterSetId,
      method: "controlled",
      parameters: pointResolved.effectiveParameters,
      payload: gen.payload,
      modelUsed: gen.modelUsed,
      modelVersion: gen.modelVersion,
      generatorClass: "ControlledInterpolationGenerator",
      generatorVersion: "1.0.0",
      ollamaRequested: false,
      ollamaTargetModel: null,
      ollamaFallbackTriggered: false,
      ollamaError: null,
      seed: stepSeed,
      extraProvenance: {
        controlled: generationMetadata,
      },
      timestamp: now,
      ontologyVersion: isOntologyV2 ? "2.0" : "1.0",
      emergenceOntologyV2,
    });

    const parameterSet: ParameterSetRecord = {
      id: parameterSetId,
      experiment_id: experimentId,
      generation_method: "controlled",
      parameters: cloneJson(pointResolved.effectiveParameters),
      generation_metadata: generationMetadata as unknown as Record<string, unknown>,
      random_seed: stepSeed,
      created_at: now,
    };

    parameterSets.push(parameterSet);
    scenarios.push(built.scenario);
    validationRecords.push(...built.validationRecords);

    const tr = built.scenario.assembled_data.trajectory!;
    points.push({
      step_index: i,
      steps_total: steps,
      t,
      scenario: built.scenario,
      parameterSet,
      generation_metadata: generationMetadata,
      transition_regime: tr.transition_regime,
      regime_tags: [...built.scenario.assembled_data.scenario.regime_tags],
      max_alignment_lag: tr.max_alignment_lag,
      peak_flashpoint_risk: tr.peak_flashpoint_risk,
    });
  }

  const regimeTransitions: InterpolationRegimeTransition[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const prevTagSet = new Set(prev.regime_tags);
    const curTagSet = new Set(cur.regime_tags);
    const addedTags = cur.regime_tags.filter((tag) => !prevTagSet.has(tag));
    const removedTags = prev.regime_tags.filter((tag) => !curTagSet.has(tag));
    const lagDelta = Math.round((cur.max_alignment_lag - prev.max_alignment_lag) * 1000) / 1000;
    const flashDelta =
      Math.round((cur.peak_flashpoint_risk - prev.peak_flashpoint_risk) * 1000) / 1000;
    const categoricalSwitched =
      prev.t < categoricalSwitchAt && cur.t >= categoricalSwitchAt;

    if (
      prev.transition_regime !== cur.transition_regime ||
      addedTags.length > 0 ||
      removedTags.length > 0 ||
      Math.abs(lagDelta) >= 0.05 ||
      Math.abs(flashDelta) >= 0.05 ||
      categoricalSwitched
    ) {
      regimeTransitions.push({
        step_index: cur.step_index,
        t: cur.t,
        from_transition_regime: prev.transition_regime,
        to_transition_regime: cur.transition_regime,
        added_tags: addedTags,
        removed_tags: removedTags,
        max_alignment_lag_delta: lagDelta,
        peak_flashpoint_risk_delta: flashDelta,
        categorical_switched: categoricalSwitched,
      });
    }
  }

  const completedAt = new Date().toISOString();
  const experiment: ExperimentRecord = {
    id: experimentId,
    name:
      input.experiment_name?.trim() ||
      `Interpolation: ${anchorALabel} -> ${anchorBLabel} (${steps} steps)`,
    description: `Controlled A -> B linear interpolation sweep from "${anchorALabel}" to "${anchorBLabel}" (${steps} steps, categorical switch at t=${categoricalSwitchAt}).`,
    generation_method: "controlled",
    status: "completed",
    configuration: {
      configuration_mode: "interpolation_sweep",
      anchor_a_id: anchorAId,
      anchor_b_id: anchorBId,
      anchor_a_label: anchorALabel,
      anchor_b_label: anchorBLabel,
      steps,
      categorical_switch_at: categoricalSwitchAt,
      apply_auto_repair: applyAutoRepair,
      ...(input.ontology_version !== "1.0" ? { ontology_version: "2.0" as const } : {}),
    },
    diagnostic_gate: evaluateDiagnosticGate({
      scope: "batch",
      scenarios,
      signals: input.signals ?? [],
      validationResults: validationRecords,
      persistedForAudit: false,
    }),
    random_seed: baseSeed,
    created_at: startedAt,
    updated_at: completedAt,
    started_at: startedAt,
    completed_at: completedAt,
  };

  return {
    experiment,
    parameterSets,
    scenarios,
    validationRecords,
    points,
    regime_transitions: regimeTransitions,
    categorical_switch_at: categoricalSwitchAt,
    steps,
  };
}

interface RawSchemaProperty {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

interface RawParameterSchema {
  properties?: Record<string, { properties?: Record<string, RawSchemaProperty> }>;
}

let cachedParamSchema: RawParameterSchema | null = null;
function loadParameterSchema(): RawParameterSchema {
  if (!cachedParamSchema) {
    const schemaPath = path.resolve(
      process.cwd(),
      "config",
      "schemas",
      "parameter_schema.json"
    );
    cachedParamSchema = JSON.parse(
      fs.readFileSync(schemaPath, "utf8")
    ) as RawParameterSchema;
  }
  return cachedParamSchema;
}

export interface OneFactorLadderInput {
  base_parameters: ParameterConfig;
  parameter_path: string;
  steps?: number;
  apply_auto_repair?: boolean;
}

export interface OneFactorLadderPoint {
  step_index: number;
  value: string | number;
  valid: boolean;
  auto_repaired: boolean;
  repaired_rules: string[];
  target_horizon_years: number;
  max_alignment_lag: number;
  peak_flashpoint_risk: number;
  transition_regime: string;
  regime_tags: string[];
}

export interface OneFactorLadderOutput {
  parameter_path: string;
  parameter_type: "numeric" | "categorical";
  impact_class: ParameterImpactClass;
  steps_count: number;
  excluded_from_pooled_stats: true;
  label: "counterfactual / stress test under chosen inputs";
  points: OneFactorLadderPoint[];
}

export function runOneFactorLadderStateless(
  input: OneFactorLadderInput
): OneFactorLadderOutput {
  const parts = String(input.parameter_path || "").split(".");
  if (parts.length !== 2) {
    throw new ControlledValidationError(
      `Invalid parameter_path "${String(input.parameter_path)}". Expected "section.field".`,
      { conflicts: ["parameter_path must match section.field"] }
    );
  }
  const [section, field] = parts;
  const schema = loadParameterSchema();
  const prop = schema.properties?.[section]?.properties?.[field];
  if (!prop) {
    throw new ControlledValidationError(
      `Unknown parameter_path "${input.parameter_path}".`,
      { conflicts: [`${input.parameter_path} is not defined in parameter_schema.json`] }
    );
  }

  const baseCheck = validateControlledParameters(input.base_parameters);
  if (!baseCheck.valid && !input.apply_auto_repair) {
    throw new ControlledValidationError(
      "Base parameters must pass validation before running a One-Factor Ladder.",
      {
        conflicts: baseCheck.errors,
        schema_issues: baseCheck.schema_issues,
        cross_field_issues: baseCheck.cross_field_issues,
        repaired_parameters: baseCheck.repaired_parameters,
        diff: baseCheck.diff,
      }
    );
  }
  const baseSafe = baseCheck.valid
    ? cloneJson(input.base_parameters)
    : cloneJson(baseCheck.repaired_parameters ?? input.base_parameters);

  let values: Array<string | number>;
  let parameterType: "numeric" | "categorical";

  if (Array.isArray(prop.enum) && prop.enum.length > 0) {
    parameterType = "categorical";
    values = [...prop.enum];
  } else {
    parameterType = "numeric";
    const min = typeof prop.minimum === "number" ? prop.minimum : 0;
    const max = typeof prop.maximum === "number" ? prop.maximum : 1;
    const rawSteps = Number(input.steps ?? 7);
    const stepsCount = Number.isFinite(rawSteps)
      ? Math.max(2, Math.min(21, Math.trunc(rawSteps)))
      : 7;
    const seen = new Set<number>();
    values = [];
    for (let i = 0; i < stepsCount; i += 1) {
      const raw = min + ((max - min) * i) / (stepsCount - 1);
      const val =
        prop.type === "integer"
          ? Math.round(raw)
          : TWO_DECIMAL_FIELDS.has(input.parameter_path)
            ? Math.round(raw * 100) / 100
            : Math.round(raw * 1000) / 1000;
      if (!seen.has(val)) {
        seen.add(val);
        values.push(val);
      }
    }
  }

  const points: OneFactorLadderPoint[] = values.map((val, idx) => {
    const candidate = cloneJson(baseSafe);
    (candidate[section as keyof ParameterConfig] as Record<string, unknown>)[field] = val;
    const preview = validateControlledParameters(candidate, {
      repairSeverities: input.apply_auto_repair ? ["hard", "soft", "hypothesis"] : ["hard"],
    });
    const repairedOnOptIn =
      Boolean(input.apply_auto_repair) &&
      preview.repaired_parameters !== null &&
      preview.repaired_rules.length > 0;
    const effective = repairedOnOptIn ? preview.repaired_parameters! : candidate;

    const uq = buildUncertaintyQuantification({
      parameters: effective,
      method: "controlled",
    });
    const traj = buildScenarioTrajectory({
      parameters: effective,
      uncertainty: uq,
    });
    const regimeTags = deriveRegimeTags(effective);

    return {
      step_index: idx,
      value: val,
      valid: preview.valid,
      auto_repaired: repairedOnOptIn,
      repaired_rules: repairedOnOptIn ? preview.repaired_rules : [],
      target_horizon_years: effective.ai_capability_progression.horizon_years,
      max_alignment_lag: traj.max_alignment_lag,
      peak_flashpoint_risk: traj.peak_flashpoint_risk,
      transition_regime: traj.transition_regime,
      regime_tags: regimeTags,
    };
  });

  return {
    parameter_path: input.parameter_path,
    parameter_type: parameterType,
    impact_class: getParameterImpact(input.parameter_path),
    steps_count: points.length,
    excluded_from_pooled_stats: true,
    label: "counterfactual / stress test under chosen inputs",
    points,
  };
}

