import { generationManifest } from "./researchIntegrity.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { evaluateDiagnosticGate } from "./diagnosticGate.ts";
import { classifyScenarioResearchQuestions } from "./researchQuestionOntology.ts";
import { computeScenarioReproducibilityMetadata } from "./scenarioEngine.ts";
import type {
  DiagnosticGateAssessment,
  ExperimentRecord,
  GenerationMethod,
  ParameterConfig,
  ParameterSetSignalLink,
  RepairSource,
  ScenarioPayload,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
  type EvidenceDimensionSummaryInput,
} from "./trajectoryEngine.ts";
import { buildScenarioTrajectoryV2 } from "./trajectoryEngineV2.ts";
import {
  buildEmergenceEvidenceAssumption,
  type EmergenceOntologyV2,
  type OntologyVersion,
} from "./emergenceOntologyV2Engine.ts";
import { loadValidationSettings, validateScenarioWithRepair } from "./validationEngine.ts";
import { buildStructuredWildcards } from "./wildcardShockBuilder.ts";

export interface ExperimentDefaultsConfig {
  default_population_size: number;
  default_generations: number;
  random_seed: number | null;
  default_count: number;
  default_random_seed: number;
  default_multi_asi_seed: number;
  default_offspring_count: number;
  default_mutation_rate: number;
  default_mutation_strength: number;
  default_clone_distance_epsilon: number;
}

export function resolveExperimentDefaults(): ExperimentDefaultsConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "experiments.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as Record<
        string,
        unknown
      >;
      const intIn = (k: string, fb: number, min: number, max: number) =>
        typeof parsed[k] === "number" && Number.isFinite(parsed[k] as number)
          ? Math.max(min, Math.min(max, Math.trunc(parsed[k] as number)))
          : fb;
      const floatIn = (k: string, fb: number, min: number, max: number) =>
        typeof parsed[k] === "number" && Number.isFinite(parsed[k] as number)
          ? Math.max(min, Math.min(max, Number(parsed[k])))
          : fb;
      const seed =
        typeof parsed.random_seed === "number" && Number.isFinite(parsed.random_seed)
          ? Math.trunc(parsed.random_seed)
          : null;
      return {
        default_population_size: intIn("default_population_size", 20, 4, 50),
        default_generations: intIn("default_generations", 10, 1, 25),
        random_seed: seed,
        default_count: intIn("default_count", 3, 1, 20),
        default_random_seed: intIn("default_random_seed", 200, 0, 1_000_000_000),
        default_multi_asi_seed: intIn("default_multi_asi_seed", 450, 0, 1_000_000_000),
        default_offspring_count: intIn("default_offspring_count", 4, 1, 8),
        default_mutation_rate: floatIn("default_mutation_rate", 0.25, 0.05, 0.85),
        default_mutation_strength: floatIn("default_mutation_strength", 0.18, 0.05, 0.45),
        default_clone_distance_epsilon: floatIn("default_clone_distance_epsilon", 0.08, 0.01, 0.4),
      };
    }
  } catch {
    // Fall back to canonical experiment defaults
  }
  return {
    default_population_size: 20,
    default_generations: 10,
    random_seed: null,
    default_count: 3,
    default_random_seed: 200,
    default_multi_asi_seed: 450,
    default_offspring_count: 4,
    default_mutation_rate: 0.25,
    default_mutation_strength: 0.18,
    default_clone_distance_epsilon: 0.08,
  };
}

export function formatScenarioNarrativeText(payload: ScenarioPayload): string {
  return [
    `CATALYST: ${payload.narrative_arcs.catalyst}`,
    `ACCELERATION: ${payload.narrative_arcs.acceleration}`,
    `INFLECTION_POINT: ${payload.narrative_arcs.inflection_point}`,
    `STABILIZATION: ${payload.narrative_arcs.stabilization}`,
  ].join("\n\n");
}

export function buildEvidenceSignalLinks(input: {
  selectedSignals: SignalRecord[];
  anchorMetadata: Array<{
    signal_id: string;
    influence_weight: number;
    overall_polarity?: string;
  }>;
  parameterSetId: string;
}): Array<{
  signal_id: string;
  title: string;
  classification: string;
  relevance_score: number;
  influence_weight: number;
  parameter_set_description: string;
  scenario_relationship_description: string;
}> {
  const anchorById = new Map(input.anchorMetadata.map((a) => [a.signal_id, a]));
  return input.selectedSignals.slice(0, 20).map((sig) => {
    const anchor = anchorById.get(sig.id);
    const weight =
      anchor?.influence_weight ??
      Math.round(
        Math.max(
          0.08,
          Math.min(1, sig.relevance_score * Math.max(0.15, sig.confidence_score))
        ) * 10000
      ) / 10000;
    const pol = anchor?.overall_polarity ?? "neutral";
    return {
      signal_id: sig.id,
      title: sig.title,
      classification: sig.classification,
      relevance_score: sig.relevance_score,
      influence_weight: weight,
      parameter_set_description: `Evidence signal (${sig.classification}, polarity=${pol}) applied during EvidenceParameterGenerator`,
      scenario_relationship_description: `Evidence signal (${sig.classification}, polarity=${pol}) propagated from parameter set ${input.parameterSetId} (weight=${weight})`,
    };
  });
}

export function buildScenarioRecordWithValidation(input: {
  scenarioId?: string;
  experimentId: string;
  parameterSetId: string;
  method: GenerationMethod;
  parameters: ParameterConfig;
  payload: ScenarioPayload;
  modelUsed: string;
  modelVersion: string;
  promptVersion?: string;
  schemaVersion?: string;
  generatorClass?: string;
  generatorVersion?: string;
  ollamaRequested: boolean;
  ollamaTargetModel: string | null;
  ollamaTemperature?: number | null;
  ollamaFallbackTriggered: boolean;
  ollamaError: string | null;
  corpusSha256?: string | null;
  seed: number | null;
  parentScenarioIds?: string[];
  extraProvenance?: Record<string, unknown>;
  evidenceSummary?: {
    selected_count?: number;
    dimension_summaries?: Record<string, EvidenceDimensionSummaryInput>;
  } | null;
  peerPayloads?: ScenarioPayload[];
  timestamp?: string;
  preRepromptPayload?: ScenarioPayload | null;
  llmRepromptAttempts?: number;
  llmRepromptFields?: string[];
  llmRepromptRejectedFields?: string[];
  ontologyVersion?: OntologyVersion;
  emergenceOntologyV2?: EmergenceOntologyV2 | null;
  linkedSignalCount?: number;
}): {
  scenario: ScenarioRecord;
  validationRecords: ValidationRecord[];
  finalPayload: ScenarioPayload;
} {
  const llmRepromptFields = Array.isArray(input.llmRepromptFields)
    ? input.llmRepromptFields.filter((f): f is string => typeof f === "string" && f.length > 0)
    : [];
  const llmRepromptAttempts =
    typeof input.llmRepromptAttempts === "number" &&
    Number.isFinite(input.llmRepromptAttempts) &&
    input.llmRepromptAttempts >= 0
      ? Math.trunc(input.llmRepromptAttempts)
      : 0;
  const allowedProperNouns: string[] = [];
  const multiAsiComp = (
    input.extraProvenance as
      | { multi_asi?: { asi_instances?: Array<{ codename?: string; sponsor_name?: string }> } }
      | undefined
  )?.multi_asi;
  if (Array.isArray(multiAsiComp?.asi_instances)) {
    for (const inst of multiAsiComp.asi_instances) {
      if (typeof inst.codename === "string") allowedProperNouns.push(inst.codename);
      if (typeof inst.sponsor_name === "string") allowedProperNouns.push(inst.sponsor_name);
    }
  }
  const isOntologyV2 =
    input.ontologyVersion === "2.0" && Boolean(input.emergenceOntologyV2);
  const nowPre = input.timestamp ?? new Date().toISOString();
  const evidenceAssumptionV2 = isOntologyV2
    ? buildEmergenceEvidenceAssumption({
        ontology: input.emergenceOntologyV2!,
        linkedSignalCount: input.linkedSignalCount ?? 0,
        recordedAtIso: nowPre,
      })
    : null;
  const hasPreReprompt = Boolean(input.preRepromptPayload && llmRepromptFields.length > 0);
  const preCheck = hasPreReprompt
    ? validateScenarioWithRepair(input.preRepromptPayload!, input.parameters, {
        maxCorrectionAttempts: 0,
        peerPayloads: input.peerPayloads,
        randomSeed: input.seed,
        allowedProperNouns,
        ...(isOntologyV2
          ? {
              emergenceOntologyV2: input.emergenceOntologyV2,
              emergenceEvidenceAssumption: evidenceAssumptionV2,
              generationMethod: input.method,
            }
          : {}),
      })
    : null;
  const validation = validateScenarioWithRepair(input.payload, input.parameters, {
    peerPayloads: input.peerPayloads,
    randomSeed: input.seed,
    allowedProperNouns,
    ...(isOntologyV2
      ? {
          emergenceOntologyV2: input.emergenceOntologyV2,
          emergenceEvidenceAssumption: evidenceAssumptionV2,
          generationMethod: input.method,
        }
      : {}),
  });
  const combinedReports = preCheck
    ? [
        preCheck.reports[0],
        ...validation.reports.map((report) => ({
          ...report,
          iteration: report.iteration + 1,
          correction:
            report.iteration === 0
              ? {
                  type: "targeted_llm_reprompt",
                  attempt: 1,
                  fields_changed: llmRepromptFields,
                  repair_source: "llm_reprompt",
                }
              : report.correction,
        })),
      ]
    : validation.reports;
  const rawFirstPassPassed = preCheck
    ? preCheck.rawFirstPassPassed
    : validation.rawFirstPassPassed;
  const attemptCount = preCheck ? validation.attemptCount + 1 : validation.attemptCount;
  const fieldsChanged = preCheck
    ? [...new Set([...llmRepromptFields, ...validation.fieldsChanged])]
    : validation.fieldsChanged;
  const repairSources: Record<string, RepairSource> = {};
  for (const f of llmRepromptFields) {
    repairSources[f] = "llm_reprompt";
  }
  for (const [f, src] of Object.entries(validation.repairSources)) {
    repairSources[f] = src;
  }
  const llmRepromptsApplied = Object.values(repairSources).filter(
    (s) => s === "llm_reprompt"
  ).length;
  const templatePaddingApplied = Object.values(repairSources).filter(
    (s) => s === "template_padding"
  ).length;
  const repairsApplied = preCheck
    ? validation.repairsApplied + llmRepromptFields.length
    : validation.repairsApplied;
  const substantiveRepairsApplied = preCheck
    ? validation.substantiveRepairsApplied + llmRepromptFields.length
    : validation.substantiveRepairsApplied;
  const conflictTypes = preCheck
    ? [...new Set([...preCheck.conflictTypes, ...validation.conflictTypes])]
    : validation.conflictTypes;

  const finalScenario = validation.finalPayload;
  const now = input.timestamp ?? new Date().toISOString();
  const scenarioId = input.scenarioId || crypto.randomUUID();
  const passed = validation.passed;

  const repro = computeScenarioReproducibilityMetadata(
    input.parameters,
    input.parameterSetId,
    input.method,
    input.seed
  );

  const ontologyTag = classifyScenarioResearchQuestions({
    generation_method: input.method,
    parameters: input.parameters as unknown as Record<string, any>,
    linked_signal_ids: Array.isArray(input.extraProvenance?.linked_signal_ids)
      ? (input.extraProvenance.linked_signal_ids as string[])
      : undefined,
    evidence_count:
      typeof input.extraProvenance?.evidence_signal_count === "number"
        ? input.extraProvenance.evidence_signal_count
        : undefined,
    research_question_ids: input.extraProvenance?.research_question_ids,
    narrative_text: finalScenario.executive_summary,
  });

  const provenance: Record<string, unknown> = {
    generator_class: input.generatorClass ?? "ScenarioGenerator",
    generator_version: input.generatorVersion ?? "0.1.0",
    random_seed: input.seed,
    prompt_sha256: repro.prompt_sha256,
    variation_persona: repro.variation_persona,
    variation_lens: repro.variation_lens,
    seed_hash: repro.seed_hash,
    ...(input.corpusSha256 !== undefined ? { corpus_sha256: input.corpusSha256 } : {}),
    ...(input.extraProvenance ?? {}),
    research_question_ids: ontologyTag.research_question_ids,
    ontology_status: ontologyTag.ontology_status,
    model_version: input.modelVersion,
    ollama_requested: input.ollamaRequested,
    ollama_target_model: input.ollamaTargetModel,
    llm_temperature: input.ollamaTemperature ?? null,
    ollama_fallback_triggered: input.ollamaFallbackTriggered,
    ollama_error: input.ollamaError,
  };

  const uncertaintyQuantification = buildUncertaintyQuantification({
    parameters: input.parameters,
    method: input.method,
    evidenceSummary: input.evidenceSummary ?? null,
    provenance,
  });

  const trajectory = isOntologyV2
    ? buildScenarioTrajectoryV2({
        parameters: input.parameters,
        ontology: input.emergenceOntologyV2!,
        uncertainty: uncertaintyQuantification,
        createdAtIso: now,
        provenance,
      })
    : buildScenarioTrajectory({
        parameters: input.parameters,
        uncertainty: uncertaintyQuantification,
        createdAtIso: now,
        provenance,
      });

  const structuredWildcards = buildStructuredWildcards(
    input.parameters,
    finalScenario.wildcards,
    input.seed
  );

  const scenario: ScenarioRecord = {
    id: scenarioId,
    experiment_id: input.experimentId,
    parameter_set_id: input.parameterSetId,
    title: finalScenario.title,
    summary: finalScenario.executive_summary,
    narrative: formatScenarioNarrativeText(finalScenario),
    structured_data: input.parameters,
    assembled_data: {
      scenario: finalScenario,
      provenance,
      correction_attempts: attemptCount,
      validation: {
        passed,
        raw_first_pass_passed: rawFirstPassPassed,
        post_repair_passed: passed,
        termination_reason: validation.terminationReason,
        iterations: combinedReports.length,
        attempt_count: attemptCount,
        repairs_applied: repairsApplied,
        metadata_repairs_applied: validation.metadataRepairsApplied,
        substantive_repairs_applied: substantiveRepairsApplied,
        rejected_colliding_repairs: validation.rejectedCollidingRepairs,
        fields_changed: fieldsChanged,
        repair_sources: repairSources,
        llm_reprompts_applied: llmRepromptsApplied,
        template_padding_applied: templatePaddingApplied,
        conflict_types: conflictTypes,
      },
      uncertainty_quantification: uncertaintyQuantification,
      trajectory,
      structured_wildcards: structuredWildcards,
      ...(isOntologyV2
        ? {
            emergence_ontology_v2: input.emergenceOntologyV2!,
            emergence_evidence_assumption: evidenceAssumptionV2!,
          }
        : {}),
    },
    generation_method: input.method,
    model_name: input.modelUsed,
    model_version: input.modelVersion,
    prompt_version: input.promptVersion ?? (isOntologyV2 ? "v2.0" : "v1.1"),
    schema_version: input.schemaVersion ?? "0.1.0",
    ...(isOntologyV2
      ? {
          ontology_version: "2.0" as const,
          emergence_ontology_v2: input.emergenceOntologyV2!,
          emergence_evidence_assumption: evidenceAssumptionV2!,
        }
      : {}),
    random_seed: input.seed,
    parent_scenario_ids: input.parentScenarioIds ?? [],
    research_question_ids: ontologyTag.research_question_ids,
    ontology_status: ontologyTag.ontology_status,
    status: passed ? "validated" : "rejected",
    created_at: now,
    updated_at: now,
    validated_at: passed ? now : null,
  };

  if (input.evidenceSummary && "parameter_trace" in input.evidenceSummary) {
    provenance.parameter_trace = input.evidenceSummary.parameter_trace;
  }
  provenance.generation_manifest = generationManifest(scenario, loadValidationSettings());
  const validationRecords: ValidationRecord[] = [];
  for (const report of combinedReports) {
    for (const vr of report.results) {
      validationRecords.push({
        id: crypto.randomUUID(),
        scenario_id: scenarioId,
        validation_stage: vr.stage,
        validator_name: vr.validator_name,
        passed: vr.passed,
        errors: vr.errors.slice(0, 20),
        warnings: vr.warnings.slice(0, 20),
        correction_iteration: report.iteration,
        execution_metadata: {
          duration_seconds: vr.duration_seconds,
          raw_first_pass_passed: rawFirstPassPassed,
          post_repair_passed: passed,
          attempt_count: attemptCount,
          repairs_applied: repairsApplied,
          metadata_repairs_applied: validation.metadataRepairsApplied,
          substantive_repairs_applied: substantiveRepairsApplied,
          rejected_colliding_repairs: validation.rejectedCollidingRepairs,
          fields_changed: fieldsChanged,
          repair_sources: repairSources,
          llm_reprompt_attempts: llmRepromptAttempts,
          llm_reprompts_applied: llmRepromptsApplied,
          template_padding_applied: templatePaddingApplied,
          conflict_types: conflictTypes,
          termination_reason: validation.terminationReason,
          model_used: input.modelUsed,
          model_version: input.modelVersion,
          llm_temperature: input.ollamaTemperature ?? null,
          ollama_fallback_triggered: input.ollamaFallbackTriggered,
          ollama_error: input.ollamaError,
        },
        created_at: now,
      });
    }
  }

  return { scenario, validationRecords, finalPayload: finalScenario };
}

export function selectDefaultEvolutionParents(
  candidates: ScenarioRecord[],
  breedingMode: "crossover_and_mutation" | "crossover_only" | "mutation_only" = "crossover_and_mutation",
  maxParents = 4
): ScenarioRecord[] {
  if (candidates.length === 0) return [];
  const sorted = [...candidates].sort((a, b) => {
    if (a.status !== b.status) return a.status === "validated" ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });
  const parents: ScenarioRecord[] = [];
  const seenKeys = new Set<string>();
  for (const sc of sorted) {
    const key = `${sc.generation_method}:${sc.assembled_data.scenario.regime_tags[0] ?? "none"}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      parents.push(sc);
      if (parents.length >= maxParents) break;
    }
  }
  const minRequired = breedingMode === "mutation_only" ? 1 : 2;
  if (parents.length < minRequired) {
    for (const sc of sorted) {
      if (!parents.some((p) => p.id === sc.id)) {
        parents.push(sc);
      }
      if (parents.length >= Math.min(maxParents, sorted.length)) break;
    }
  }
  return parents;
}

export function attachDiagnosticGateToExperiment(input: {
  experiment: ExperimentRecord;
  scenarios: ScenarioRecord[];
  signals?: SignalRecord[];
  parameterSetSignals?: ParameterSetSignalLink[];
  scenarioSignals?: ScenarioSignalLink[];
  validationResults?: ValidationRecord[];
  persistedForAudit: boolean;
  resampleProvenance?: DiagnosticGateAssessment["resample_provenance"];
}): DiagnosticGateAssessment {
  const scenarioIds = new Set(input.scenarios.map((s) => s.id));
  const gate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios: input.scenarios,
    signals: input.signals,
    parameterSetSignals: input.parameterSetSignals,
    scenarioSignals: input.scenarioSignals,
    validationResults: (input.validationResults ?? []).filter((vr) =>
      scenarioIds.has(vr.scenario_id)
    ),
    persistedForAudit: input.persistedForAudit,
    resampleProvenance: input.resampleProvenance ?? null,
  });
  input.experiment.diagnostic_gate = gate;
  input.experiment.configuration = {
    ...(input.experiment.configuration ?? {}),
    diagnostic_gate: gate,
  };
  return gate;
}

export interface DerivedLlmSettings {
  use_ollama: boolean;
  model: string | null;
  temperature: number | null;
}

export interface ResolvedResampleLlmSettings {
  use_ollama: boolean;
  model: string | undefined;
  temperature: number | null | undefined;
  use_ollama_source: "inherited" | "explicit" | "default";
  model_source: "inherited" | "explicit" | "default";
  temperature_source: "inherited" | "explicit" | "default";
  source_batch_use_ollama: boolean;
  source_batch_model: string | null;
}

export function deriveLlmSettingsFromScenarios(
  scenarios: Array<{ assembled_data?: { provenance?: Record<string, unknown> } }>
): DerivedLlmSettings {
  let useOllama = false;
  const modelCounts = new Map<string, number>();
  const tempCounts = new Map<number, number>();

  for (const sc of scenarios) {
    const prov = sc.assembled_data?.provenance;
    if (!prov) continue;
    if (prov.ollama_requested === true) {
      useOllama = true;
    }
    if (typeof prov.ollama_target_model === "string" && prov.ollama_target_model.trim()) {
      const m = prov.ollama_target_model.trim();
      modelCounts.set(m, (modelCounts.get(m) ?? 0) + 1);
    }
    if (typeof prov.llm_temperature === "number" && Number.isFinite(prov.llm_temperature)) {
      const t = prov.llm_temperature;
      tempCounts.set(t, (tempCounts.get(t) ?? 0) + 1);
    }
  }

  let topModel: string | null = null;
  let topModelCount = 0;
  for (const [m, count] of modelCounts.entries()) {
    if (count > topModelCount) {
      topModel = m;
      topModelCount = count;
    }
  }

  let topTemp: number | null = null;
  let topTempCount = 0;
  for (const [t, count] of tempCounts.entries()) {
    if (count > topTempCount) {
      topTemp = t;
      topTempCount = count;
    }
  }

  return {
    use_ollama: useOllama,
    model: topModel,
    temperature: topTemp,
  };
}

export function resolveResampleLlmSettings(
  sourceScenarios: Array<{ assembled_data?: { provenance?: Record<string, unknown> } }>,
  requested: {
    useOllama?: boolean;
    model?: string;
    temperature?: number | null;
  }
): ResolvedResampleLlmSettings {
  const hasSource = sourceScenarios.length > 0;
  const derived = deriveLlmSettingsFromScenarios(sourceScenarios);

  const hasExplicitUseOllama = requested.useOllama !== undefined;
  const useOllama = hasExplicitUseOllama
    ? requested.useOllama === true
    : derived.use_ollama;
  const useOllamaSource: ResolvedResampleLlmSettings["use_ollama_source"] =
    hasExplicitUseOllama ? "explicit" : hasSource ? "inherited" : "default";

  const hasExplicitModel =
    requested.model !== undefined && requested.model.trim() !== "";
  const effectiveModel = hasExplicitModel
    ? requested.model!.trim()
    : derived.model ?? undefined;
  const modelSource: ResolvedResampleLlmSettings["model_source"] = hasExplicitModel
    ? "explicit"
    : derived.model !== null
      ? "inherited"
      : "default";

  const hasExplicitTemp = requested.temperature !== undefined;
  const effectiveTemp = hasExplicitTemp
    ? requested.temperature
    : derived.temperature;
  const tempSource: ResolvedResampleLlmSettings["temperature_source"] = hasExplicitTemp
    ? "explicit"
    : derived.temperature !== null
      ? "inherited"
      : "default";

  return {
    use_ollama: useOllama,
    model: effectiveModel,
    temperature: effectiveTemp,
    use_ollama_source: useOllamaSource,
    model_source: modelSource,
    temperature_source: tempSource,
    source_batch_use_ollama: derived.use_ollama,
    source_batch_model: derived.model,
  };
}

