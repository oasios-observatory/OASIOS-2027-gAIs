import crypto from "node:crypto";
import { buildAnalysisSuite } from "./analysisEngine.ts";
import { resolveDiagnosticGateConfig } from "./diagnosticGate.ts";
import {
  buildEmergenceOntologyV2ForScenario,
  type EmergenceOntologyV2GenerationOptions,
  type OntologyVersion,
} from "./emergenceOntologyV2Engine.ts";
import {
  runEvolutionPipeline,
  type BreedingMode,
  type CrossoverStrategy,
  type EvolutionCohortQuality,
  type EvolutionLineageRecord,
  type EvolutionObjective,
  type GenerationMetric,
} from "./evolutionEngine.ts";
import {
  DEFAULT_FEED_SYNC_CONCURRENCY,
  fetchFeedItems,
  mapWithConcurrency,
  type FeedSourceRecord,
} from "./feedConnectors.ts";
import { processFeedSignal } from "./feedProvenance.ts";
import {
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
} from "./multiAsiEngine.ts";
import { resolveOllamaConfig } from "./ollamaClient.ts";
import {
  generateEvidenceParameters,
  generateSpeculativeParameters,
} from "./parameterEngine.ts";
import {
  attachDiagnosticGateToExperiment,
  buildEvidenceSignalLinks,
  buildScenarioRecordWithValidation,
  resolveExperimentDefaults,
  resolveResampleLlmSettings,
} from "./pipelineShared.ts";
import { generateNarrativeWithOptionalOllama } from "./scenarioEngine.ts";
import {
  computeSignalCorpusHash,
  reprocessSignalRecord,
} from "./signalEngine.ts";
import {
  getLatestSimulationLabSummary,
  type SavedSimulationSweepSummary,
} from "./simulationSweepEngine.ts";
import {
  buildSignalTimeSeries,
  computeEmpiricalCrossCorrelation,
  detectSignalChangepoints,
  type CrossCorrelationResult,
} from "./timeSeriesEngine.ts";
import {
  ensureScenarioTemporalAndUncertainty,
  summarizeCorpusTrajectoryAndUncertainty,
} from "./trajectoryEngine.ts";
import { branchScenarioFromWildcard } from "./wildcardEngine.ts";
import type {
  DiagnosticGateAssessment,
  ExperimentRecord,
  ForesightScorecard,
  GenerationMethod,
  ParameterSetRecord,
  ParameterSetSignalLink,
  PublicationState,
  QuantitativeObservation,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export interface LinkedSignalPreview {
  signal_id: string;
  title: string;
  classification: string;
  relevance_score: number;
  relationship_description: string;
  influence_weight: number;
}

export interface StatelessScenarioRecord extends ScenarioRecord {
  linked_signals: LinkedSignalPreview[];
}

export async function executeExperimentStateless(input: {
  experiment_id?: string;
  name?: string;
  description?: string | null;
  generation_method: GenerationMethod;
  random_seed?: number | null;
  created_at?: string;
  count?: number;
  existing_parameter_count?: number;
  signals: SignalRecord[];
  use_ollama?: boolean;
  allow_template_fallback?: boolean;
  model?: string;
  temperature?: number | null;
  max_llm_reprompts?: number;
  classification?: string | null;
  min_relevance?: number | null;
  max_signals?: number | null;
  evidence_weight?: number | null;
  exclude_unverified_sources?: boolean | null;
  existing_signal_usage?: Record<string, number> | null;
  focal_stratum_mode?: "balanced" | "domain_stratified" | null;
  resample_provenance?: DiagnosticGateAssessment["resample_provenance"];
  parent_scenarios?: ScenarioRecord[];
  archive_scenarios?: ScenarioRecord[];
  generations?: number;
  population_size?: number;
  offspring_count?: number;
  breeding_mode?: BreedingMode;
  crossover_strategy?: CrossoverStrategy;
  objective?: EvolutionObjective;
  mutation_rate?: number;
  mutation_strength?: number;
  ontology_version?: OntologyVersion;
  ontology_v2_options?: EmergenceOntologyV2GenerationOptions;
}): Promise<{
  experiment: ExperimentRecord;
  parameterSets: ParameterSetRecord[];
  scenarios: StatelessScenarioRecord[];
  validationRecords: ValidationRecord[];
  validated: number;
  rejected: number;
  diagnostic_gate: DiagnosticGateAssessment;
  generation_history?: GenerationMetric[];
  lineage?: EvolutionLineageRecord[];
  cohort_quality?: EvolutionCohortQuality;
}> {
  const expDefaults = resolveExperimentDefaults();
  const requestedCount = Math.max(
    1,
    Math.min(20, Math.trunc(input.count ?? expDefaults.default_count))
  );

  if (input.generation_method === "genetic") {
    const parents = Array.isArray(input.parent_scenarios)
      ? input.parent_scenarios
      : [];
    const breedingMode: BreedingMode =
      input.breeding_mode ?? "crossover_and_mutation";
    if (parents.length < 1) {
      throw new Error(
        "At least 1 parent scenario is required to run genetic evolution."
      );
    }
    if (breedingMode !== "mutation_only" && parents.length < 2) {
      throw new Error(
        "Cross-breeding genetic evolution requires at least 2 parent scenarios."
      );
    }

    const evoResult = await runEvolutionPipeline({
      experiment_id: input.experiment_id,
      experiment_name: input.name,
      description: input.description ?? null,
      parent_scenarios: parents,
      archive_scenarios:
        Array.isArray(input.archive_scenarios) && input.archive_scenarios.length > 0
          ? input.archive_scenarios
          : parents,
      generations: input.generations ?? expDefaults.default_generations,
      population_size: input.population_size ?? expDefaults.default_population_size,
      offspring_count:
        input.offspring_count ??
        Math.max(1, Math.min(8, requestedCount)),
      breeding_mode: breedingMode,
      crossover_strategy: input.crossover_strategy,
      objective: input.objective,
      mutation_rate: input.mutation_rate ?? expDefaults.default_mutation_rate,
      mutation_strength:
        input.mutation_strength ?? expDefaults.default_mutation_strength,
      random_seed:
        typeof input.random_seed === "number"
          ? Math.trunc(input.random_seed)
          : expDefaults.random_seed ?? expDefaults.default_random_seed,
      use_ollama: Boolean(input.use_ollama),
      model: input.model,
      temperature: input.temperature,
      ontology_version: input.ontology_version,
      ontology_v2_options: input.ontology_v2_options,
    });

    if (input.created_at) {
      evoResult.experiment.created_at = input.created_at;
    }
    const diagnosticGate = attachDiagnosticGateToExperiment({
      experiment: evoResult.experiment,
      scenarios: evoResult.scenarios,
      signals: input.signals,
      validationResults: evoResult.validationRecords,
      persistedForAudit: false,
      resampleProvenance: input.resample_provenance ?? null,
    });

    return {
      experiment: evoResult.experiment,
      parameterSets: evoResult.parameterSets,
      scenarios: evoResult.scenarios.map((s) => ({ ...s, linked_signals: [] })),
      validationRecords: evoResult.validationRecords,
      validated: evoResult.validated,
      rejected: evoResult.rejected,
      diagnostic_gate: diagnosticGate,
      generation_history: evoResult.generation_history,
      lineage: evoResult.lineage,
      cohort_quality: evoResult.cohort_quality,
    };
  }

  if (input.generation_method === "multi_asi") {
    const startedIso = new Date().toISOString();
    const experimentId = input.experiment_id || crypto.randomUUID();
    const baseSeed =
      typeof input.random_seed === "number"
        ? Math.trunc(input.random_seed)
        : expDefaults.default_multi_asi_seed;
    const existingCount = Math.max(0, Math.trunc(input.existing_parameter_count ?? 0));
    const parameterSets: ParameterSetRecord[] = [];
    const scenarios: StatelessScenarioRecord[] = [];
    const validationRecords: ValidationRecord[] = [];
    let validated = 0;
    let rejected = 0;

    for (let i = 0; i < requestedCount; i += 1) {
      const preset = MULTI_ASI_PRESETS[(existingCount + i) % MULTI_ASI_PRESETS.length];
      const out = await runMultiAsiPipeline({
        experiment_id: experimentId,
        experiment_name: input.name,
        description: input.description ?? null,
        preset_id: preset.id,
        ecosystem_regime: preset.ecosystem_regime,
        random_seed: baseSeed + existingCount + i,
        created_at: input.created_at || startedIso,
        use_ollama: Boolean(input.use_ollama),
        model: input.model,
        temperature: input.temperature,
        ontology_version: input.ontology_version,
        ontology_v2_options: input.ontology_v2_options,
      });
      parameterSets.push(...out.parameterSets);
      scenarios.push(...out.scenarios.map((s) => ({ ...s, linked_signals: [] })));
      validationRecords.push(...out.validationRecords);
      validated += out.validated;
      rejected += out.rejected;
    }

    const completedIso = new Date().toISOString();
    const experiment: ExperimentRecord = {
      id: experimentId,
      name: input.name?.trim() || `Multi-ASI ${startedIso.slice(0, 19).replace("T", " ")}`,
      description: input.description ?? null,
      generation_method: "multi_asi",
      status: "completed",
      configuration: {},
      random_seed: baseSeed,
      created_at: input.created_at || startedIso,
      updated_at: completedIso,
      started_at: startedIso,
      completed_at: completedIso,
    };
    const diagnosticGate = attachDiagnosticGateToExperiment({
      experiment,
      scenarios,
      signals: input.signals,
      validationResults: validationRecords,
      persistedForAudit: false,
      resampleProvenance: input.resample_provenance ?? null,
    });
    return {
      experiment,
      parameterSets,
      scenarios,
      validationRecords,
      validated,
      rejected,
      diagnostic_gate: diagnosticGate,
    };
  }

  if (input.generation_method === "controlled") {
    throw new Error(
      "Controlled scenarios require researcher-defined parameters. Use POST /api/controlled/generate or POST /api/controlled/interpolate."
    );
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const shortStamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

  const startedAt = now.toISOString();
  const experimentId = input.experiment_id || crypto.randomUUID();
  const baseSeed =
    typeof input.random_seed === "number"
      ? Math.trunc(input.random_seed)
      : expDefaults.random_seed ?? expDefaults.default_random_seed;
  const methodLabels: Record<GenerationMethod, string> = {
    speculative: "Speculative",
    evidence_based: "Evidence-Based",
    genetic: "Genetic",
    multi_asi: "Multi-ASI",
    controlled: "Controlled",
  };
  const defaultName = `${methodLabels[input.generation_method]} Batch · Seed ${baseSeed} · ${shortStamp}`;
  const existingCount = Math.max(0, Math.trunc(input.existing_parameter_count ?? 0));
  const count = requestedCount;
  const isEvidence = input.generation_method === "evidence_based";

  const parameterSets: ParameterSetRecord[] = [];
  const scenarios: StatelessScenarioRecord[] = [];
  const validationRecords: ValidationRecord[] = [];
  const cleanSignals = input.signals.map((s) =>
    s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
  );
  const corpusSha256 = computeSignalCorpusHash(cleanSignals);
  const corpusSnapshotAt = new Date().toISOString();
  const ollamaCfg = resolveOllamaConfig();
  const globalSignalUsageCounts = new Map<string, number>();
  if (input.existing_signal_usage && typeof input.existing_signal_usage === "object") {
    for (const [sigId, usedCount] of Object.entries(input.existing_signal_usage)) {
      if (typeof usedCount === "number" && Number.isFinite(usedCount) && usedCount > 0) {
        globalSignalUsageCounts.set(sigId, Math.trunc(usedCount));
      }
    }
  }
  const batchSignalUsageCounts = new Map<string, number>();
  const batchPayloads: ScenarioRecord["assembled_data"]["scenario"][] = [];
  let validated = 0;
  let rejected = 0;

  for (let i = 0; i < count; i += 1) {
    const index = existingCount + i;
    const seed = baseSeed + index;

    const evResult = isEvidence
      ? generateEvidenceParameters(cleanSignals, seed, {
          classification: input.classification ?? null,
          min_relevance: input.min_relevance ?? null,
          max_signals: input.max_signals ?? null,
          evidence_weight: input.evidence_weight ?? null,
          exclude_unverified_sources: input.exclude_unverified_sources ?? true,
          signal_usage_counts: batchSignalUsageCounts,
          global_signal_usage_counts: globalSignalUsageCounts,
          batch_size: count,
          batch_index: i,
          max_capture_share: 0.35,
          strict_reuse_cap: true,
          focal_stratum_mode: input.focal_stratum_mode ?? undefined,
        })
      : null;
    const parameters = evResult ? evResult.parameters : generateSpeculativeParameters(seed);
    const selectedSignals = evResult ? evResult.selectedSignals : ([] as SignalRecord[]);
    const anchorMetadata = evResult ? evResult.anchorMetadata : [];
    const anchorSignalSnapshots = selectedSignals.map((sig) => structuredClone(sig));

    const paramSetId = crypto.randomUUID();
    const psNow = new Date().toISOString();
    const paramSet: ParameterSetRecord = {
      id: paramSetId,
      experiment_id: experimentId,
      generation_method: input.generation_method,
      parameters,
      generation_metadata: {
        generator_class: isEvidence
          ? "EvidenceParameterGenerator"
          : "SpeculativeParameterGenerator",
        generator_version: "0.2.0",
        accumulation_scheme: evResult?.evidenceSummary.scheme ?? null,
        random_seed: seed,
        index,
        sampling: isEvidence ? {
          classification: input.classification ?? null,
          min_relevance: input.min_relevance ?? null,
          max_signals: input.max_signals ?? null,
          evidence_weight: input.evidence_weight ?? null,
          exclude_unverified_sources: input.exclude_unverified_sources ?? true,
          focal_stratum_mode: input.focal_stratum_mode ?? null,
          batch_size: count, batch_index: i, max_capture_share: 0.35, strict_reuse_cap: true,
        } : null,
        corpus_sha256: corpusSha256,
        corpus_signal_count: cleanSignals.length,
        corpus_snapshot_at: corpusSnapshotAt,
        influencing_signal_ids: selectedSignals.map((s) => s.id),
        signal_count: selectedSignals.length,
        anchor_signals: anchorMetadata,
        anchor_signal_snapshots: anchorSignalSnapshots,
        evidence_summary: evResult?.evidenceSummary ?? null,
      },
      random_seed: seed,
      created_at: psNow,
    };
    parameterSets.push(paramSet);

    const isOntologyV2 = input.ontology_version !== "1.0";
    const emergenceOntologyV2 = isOntologyV2
      ? buildEmergenceOntologyV2ForScenario({
          parameters,
          method: input.generation_method,
          seed,
          createdAtIso: psNow,
          sourceRefs: selectedSignals.map((s) => s.id),
          overrides: input.ontology_v2_options,
        })
      : null;

    const genOut = await generateNarrativeWithOptionalOllama(
      parameters,
      paramSetId,
      input.generation_method,
      seed,
      Boolean(input.use_ollama),
      input.model || ollamaCfg.pipeline_default_model,
      {
        temperature: input.temperature,
        ...(typeof input.allow_template_fallback === "boolean"
          ? { allowTemplateFallback: input.allow_template_fallback }
          : {}),
        ...(typeof input.max_llm_reprompts === "number"
          ? { maxLlmReprompts: input.max_llm_reprompts }
          : {}),
        ontologyV2: emergenceOntologyV2,
      }
    );

    const built = buildScenarioRecordWithValidation({
      experimentId,
      parameterSetId: paramSetId,
      method: input.generation_method,
      parameters,
      payload: genOut.payload,
      modelUsed: genOut.modelUsed,
      modelVersion: genOut.modelVersion,
      ollamaRequested: Boolean(input.use_ollama),
      ollamaTargetModel: genOut.ollamaTargetModel,
      ollamaTemperature: genOut.temperatureUsed,
      ollamaFallbackTriggered: genOut.ollamaFallbackTriggered,
      ollamaError: genOut.ollamaError,
      corpusSha256,
      seed,
      evidenceSummary: evResult?.evidenceSummary ?? null,
      peerPayloads: batchPayloads,
      preRepromptPayload: genOut.preRepromptPayload ?? null,
      llmRepromptAttempts: genOut.llmRepromptAttempts,
      llmRepromptFields: genOut.llmRepromptFields,
      llmRepromptRejectedFields: genOut.llmRepromptRejectedFields,
      ontologyVersion: isOntologyV2 ? "2.0" : "1.0",
      emergenceOntologyV2,
      linkedSignalCount: selectedSignals.length,
    });
    batchPayloads.push(built.finalPayload);

    const linkedSignals: LinkedSignalPreview[] = isEvidence
      ? buildEvidenceSignalLinks({
          selectedSignals,
          anchorMetadata,
          parameterSetId: paramSetId,
        }).map((link) => ({
          signal_id: link.signal_id,
          title: link.title,
          classification: link.classification,
          relevance_score: link.relevance_score,
          relationship_description: link.scenario_relationship_description,
          influence_weight: link.influence_weight,
        }))
      : [];

    const scenario: StatelessScenarioRecord = {
      ...built.scenario,
      linked_signals: linkedSignals,
    };
    scenarios.push(scenario);

    if (scenario.status === "validated") validated += 1;
    else rejected += 1;

    validationRecords.push(...built.validationRecords);
  }

  const completedAt = new Date().toISOString();
  const experiment: ExperimentRecord = {
    id: experimentId,
    name: input.name?.trim() || defaultName,
    description: input.description ?? null,
    generation_method: input.generation_method,
    status: "completed",
    configuration: {},
    random_seed: baseSeed,
    created_at: input.created_at || startedAt,
    updated_at: completedAt,
    started_at: startedAt,
    completed_at: completedAt,
  };
  const diagnosticGate = attachDiagnosticGateToExperiment({
    experiment,
    scenarios,
    signals: cleanSignals,
    validationResults: validationRecords,
    persistedForAudit: false,
    resampleProvenance: input.resample_provenance ?? null,
  });

  return {
    experiment,
    parameterSets,
    scenarios,
    validationRecords,
    validated,
    rejected,
    diagnostic_gate: diagnosticGate,
  };
}

export async function resampleBlockedEvidenceStateless(input: {
  source_experiment_id?: string | null;
  source_experiment_name?: string | null;
  description?: string | null;
  random_seed?: number | null;
  count?: number;
  signals: SignalRecord[];
  use_ollama?: boolean;
  model?: string;
  temperature?: number | null;
  classification?: string | null;
  min_relevance?: number | null;
  max_signals?: number | null;
  evidence_weight?: number | null;
  exclude_unverified_sources?: boolean | null;
  existing_signal_usage?: Record<string, number> | null;
  previous_publication_state?: PublicationState | null;
  source_scenarios?: Array<{ assembled_data?: { provenance?: Record<string, unknown> } }>;
  ontology_version?: OntologyVersion;
}) {
  const gateCfg = resolveDiagnosticGateConfig();
  const expDefaults = resolveExperimentDefaults();
  const targetCount = Math.max(
    gateCfg.min_resample_batch_count,
    Math.min(20, Math.trunc(input.count ?? gateCfg.min_resample_batch_count))
  );
  const llmSettings = resolveResampleLlmSettings(input.source_scenarios ?? [], {
    useOllama: input.use_ollama,
    model: input.model,
    temperature: input.temperature,
  });
  const baseSeed =
    typeof input.random_seed === "number"
      ? Math.trunc(input.random_seed)
      : expDefaults.random_seed ?? expDefaults.default_random_seed;
  const maxAttempts = gateCfg.max_resample_attempts;

  let bestResult: Awaited<ReturnType<typeof executeExperimentStateless>> | null = null;
  let attemptsRun = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attemptsRun = attempt;
    const saltedSeed = baseSeed + attempt * 101;
    // On first attempt preserve caller classification if supplied; if still blocked, relax to full corpus stratification
    const attemptClassification = attempt === 1 ? input.classification ?? null : null;
    const candidate = await executeExperimentStateless({
      name: `${(input.source_experiment_name || "evidence_batch").replace(/\s+\[resampled\]$/i, "")} [resampled]`,
      description:
        input.description ??
        "Programmatic diagnostic-gate recovery re-sampling with domain stratification and strict reuse cap.",
      generation_method: "evidence_based",
      random_seed: saltedSeed,
      count: targetCount,
      signals: input.signals,
      use_ollama: llmSettings.use_ollama,
      model: llmSettings.model,
      temperature: llmSettings.temperature,
      classification: attemptClassification,
      min_relevance: input.min_relevance ?? 0.15,
      max_signals: input.max_signals ?? null,
      evidence_weight: input.evidence_weight ?? 0.85,
      exclude_unverified_sources: input.exclude_unverified_sources ?? true,
      existing_signal_usage: null,
      focal_stratum_mode: "domain_stratified",
      ontology_version: input.ontology_version ?? "2.0",
      resample_provenance: {
        resampled_from_experiment_id: input.source_experiment_id ?? null,
        attempt_count: attempt,
        previous_publication_state: input.previous_publication_state ?? "blocked",
        recovered: false,
        use_ollama: llmSettings.use_ollama,
        model: llmSettings.model ?? null,
        temperature: llmSettings.temperature ?? null,
        use_ollama_source: llmSettings.use_ollama_source,
        model_source: llmSettings.model_source,
        temperature_source: llmSettings.temperature_source,
        source_batch_use_ollama: llmSettings.source_batch_use_ollama,
        source_batch_model: llmSettings.source_batch_model,
      },
    });
    bestResult = candidate;
    if (candidate.diagnostic_gate.publication_state === "cleared") {
      break;
    }
  }

  if (!bestResult) {
    throw new Error("Re-sampling failed to produce any candidate batch.");
  }

  const recovered = bestResult.diagnostic_gate.publication_state === "cleared";
  const finalProvenance: NonNullable<DiagnosticGateAssessment["resample_provenance"]> = {
    resampled_from_experiment_id: input.source_experiment_id ?? null,
    attempt_count: attemptsRun,
    previous_publication_state: input.previous_publication_state ?? "blocked",
    recovered,
    use_ollama: llmSettings.use_ollama,
    model: llmSettings.model ?? null,
    temperature: llmSettings.temperature ?? null,
    use_ollama_source: llmSettings.use_ollama_source,
    model_source: llmSettings.model_source,
    temperature_source: llmSettings.temperature_source,
    source_batch_use_ollama: llmSettings.source_batch_use_ollama,
    source_batch_model: llmSettings.source_batch_model,
  };
  bestResult.diagnostic_gate = {
    ...bestResult.diagnostic_gate,
    resample_provenance: finalProvenance,
  };
  bestResult.experiment.diagnostic_gate = bestResult.diagnostic_gate;
  bestResult.experiment.configuration = {
    ...bestResult.experiment.configuration,
    diagnostic_gate: bestResult.diagnostic_gate,
    resample_provenance: finalProvenance,
  };

  return bestResult;
}

export async function syncFeedsStateless(input: {
  feeds: FeedSourceRecord[];
  limit?: number;
  arxiv_query?: string;
}): Promise<{
  results: Array<{
    feed_id: string;
    started_at?: string;
    completed_at?: string;
    name: string;
    status: "ok" | "error";
    fetched: number;
    error: string | null;
  }>;
  fetched_signals: SignalRecord[];
  updated_feeds: FeedSourceRecord[];
}> {
  const limit = Math.max(1, Math.min(20, Math.trunc(input.limit ?? 6)));
  const arxivQuery = input.arxiv_query?.trim() || undefined;
  const fetchedSignals: SignalRecord[] = [];
  const seenHashes = new Set<string>();

  const settled = await mapWithConcurrency(
    input.feeds,
    DEFAULT_FEED_SYNC_CONCURRENCY,
    async (feed) => {
      const started_at = new Date().toISOString();
      try {
        const items = await fetchFeedItems(feed, { limit, arxivQuery });
        const uniqueItemsForFeed: SignalRecord[] = [];
        for (const raw of items) {
          const sig = processFeedSignal(raw, feed.id);
          if (!seenHashes.has(sig.content_hash)) {
            seenHashes.add(sig.content_hash);
            fetchedSignals.push(sig);
            uniqueItemsForFeed.push(sig);
          }
        }
        const updatedFeed: FeedSourceRecord = {
          ...feed,
          last_synced_at: new Date().toISOString(),
          last_status: "ok",
          last_error: null,
          last_fetched_count: items.length,
          last_ingested_count: uniqueItemsForFeed.length,
          last_duplicate_count: items.length - uniqueItemsForFeed.length,
        };
        return {
          result: {
            feed_id: feed.id,
            started_at,
            completed_at: new Date().toISOString(),
            name: feed.name,
            status: "ok" as const,
            fetched: items.length,
            error: null,
          },
          feed: updatedFeed,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sync failed.";
        const updatedFeed: FeedSourceRecord = {
          ...feed,
          last_status: "error",
          last_error: msg,
        };
        return {
          result: {
            feed_id: feed.id,
            started_at,
            completed_at: new Date().toISOString(),
            name: feed.name,
            status: "error" as const,
            fetched: 0,
            error: msg,
          },
          feed: updatedFeed,
        };
      }
    }
  );

  return {
    results: settled.map((s) => s.result),
    fetched_signals: fetchedSignals,
    updated_feeds: settled.map((s) => s.feed),
  };
}

export interface ExemplarSignalRecord extends SignalRecord {
  linked_scenarios: number;
  mean_influence_weight: number;
  exemplar_role: string;
  exemplar_rationale: string;
}

export interface EnrichedReportScenario extends ScenarioRecord {
  experiment_name: string;
  linked_signals: Array<{
    signal_id: string;
    title: string;
    classification: string;
    relevance_score: number;
    relationship_description: string;
  }>;
  validation_checks_count: number;
  validation_warnings_count: number;
}

export interface ExemplarScenarioRecord extends EnrichedReportScenario {
  exemplar_role: string;
  exemplar_rationale: string;
}

function selectExemplarSignals(
  signals: Array<
    SignalRecord & { linked_scenarios: number; mean_influence_weight: number }
  >,
  meanRel: number,
  meanConf: number
): ExemplarSignalRecord[] {
  if (signals.length === 0) return [];
  const chosen: ExemplarSignalRecord[] = [];
  const usedIds = new Set<string>();

  const pick = (
    candidate:
      | (SignalRecord & {
          linked_scenarios: number;
          mean_influence_weight: number;
        })
      | undefined,
    role: string,
    rationale: string
  ) => {
    if (!candidate || usedIds.has(candidate.id)) return;
    usedIds.add(candidate.id);
    chosen.push({
      ...candidate,
      exemplar_role: role,
      exemplar_rationale: rationale,
    });
  };

  // 1. Strongest Composite (Relevance + Confidence + Provenance)
  const byComposite = [...signals].sort((a, b) => {
    const scoreA =
      a.relevance_score * 0.65 +
      a.confidence_score * 0.35 +
      (a.linked_scenarios > 0 ? 0.05 : 0);
    const scoreB =
      b.relevance_score * 0.65 +
      b.confidence_score * 0.35 +
      (b.linked_scenarios > 0 ? 0.05 : 0);
    return scoreB - scoreA;
  });
  const strongest = byComposite[0];
  if (strongest) {
    pick(
      strongest,
      "Strongest Composite",
      `Top combined score (rel=${strongest.relevance_score.toFixed(3)}, conf=${strongest.confidence_score.toFixed(2)}) across ${signals.length} signals.`
    );
  }

  // 2. Peak Relevance Extreme (distinct from strongest)
  const peakRel = [...signals]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        b.relevance_score - a.relevance_score ||
        b.confidence_score - a.confidence_score
    )[0];
  if (peakRel) {
    pick(
      peakRel,
      "Peak Relevance Extreme",
      `Upper-tail domain relevance (rel=${peakRel.relevance_score.toFixed(3)}, conf=${peakRel.confidence_score.toFixed(2)}) in ${peakRel.classification}.`
    );
  }

  // 3. Top Provenance Anchor (if any linked signals)
  const topLinked = [...signals]
    .filter((s) => !usedIds.has(s.id) && s.linked_scenarios > 0)
    .sort(
      (a, b) =>
        b.linked_scenarios - a.linked_scenarios ||
        b.mean_influence_weight - a.mean_influence_weight
    )[0];
  if (topLinked) {
    pick(
      topLinked,
      "Provenance Anchor",
      `Linked to ${topLinked.linked_scenarios} scenario(s) with avg influence weight ${topLinked.mean_influence_weight.toFixed(3)}.`
    );
  }

  // 4. Corpus Average Exemplar (closest to mean relevance & confidence)
  const closestAvg = [...signals]
    .filter((s) => !usedIds.has(s.id))
    .sort((a, b) => {
      const da = Math.hypot(
        a.relevance_score - meanRel,
        a.confidence_score - meanConf
      );
      const db = Math.hypot(
        b.relevance_score - meanRel,
        b.confidence_score - meanConf
      );
      return da - db;
    })[0];
  if (closestAvg) {
    pick(
      closestAvg,
      "Corpus Average",
      `Closest to corpus mean (rel=${closestAvg.relevance_score.toFixed(3)} vs ${meanRel.toFixed(3)}, conf=${closestAvg.confidence_score.toFixed(2)} vs ${meanConf.toFixed(2)}).`
    );
  }

  // 5. Low-Relevance Boundary Extreme
  const lowestRel = [...signals]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        a.relevance_score - b.relevance_score ||
        a.confidence_score - b.confidence_score
    )[0];
  if (lowestRel) {
    pick(
      lowestRel,
      "Low-Relevance Boundary",
      `Lower-tail baseline extreme (rel=${lowestRel.relevance_score.toFixed(3)}, conf=${lowestRel.confidence_score.toFixed(2)}).`
    );
  }

  // 6. Secondary Domain Diversity Peak
  const coveredClasses = new Set(chosen.map((c) => c.classification));
  const diversePeak = [...signals]
    .filter((s) => !usedIds.has(s.id) && !coveredClasses.has(s.classification))
    .sort((a, b) => b.relevance_score - a.relevance_score)[0];
  if (diversePeak) {
    pick(
      diversePeak,
      "Secondary Domain Peak",
      `Strongest representative of ${diversePeak.classification} (rel=${diversePeak.relevance_score.toFixed(3)}).`
    );
  }

  return chosen;
}

export function selectExemplarScenarios(
  scenarios: EnrichedReportScenario[],
  targetCount = 6
): ExemplarScenarioRecord[] {
  if (scenarios.length === 0) return [];
  const cap = Math.max(1, Math.min(targetCount, scenarios.length));
  const chosen: ExemplarScenarioRecord[] = [];
  const usedIds = new Set<string>();

  const maxHorizon = Math.max(
    1,
    ...scenarios.map((s) => s.structured_data.ai_capability_progression.horizon_years)
  );
  const maxProd = Math.max(
    1,
    ...scenarios.map((s) => s.structured_data.economic_transformation.productivity_multiplier)
  );

  const vec = (s: EnrichedReportScenario) => [
    s.structured_data.asi_emergence.strategic_decisiveness,
    s.structured_data.ai_capability_progression.recursive_self_improvement_rate,
    s.structured_data.ai_architecture.agentic_autonomy,
    s.structured_data.alignment_and_control.alignment_maturity,
    s.structured_data.alignment_and_control.deception_risk,
    s.structured_data.geopolitical_competition.race_intensity,
    s.structured_data.governance_regime.enforcement_capacity,
    s.structured_data.human_ai_relationship.human_agency_preservation,
    Math.min(1, s.structured_data.ai_capability_progression.horizon_years / maxHorizon),
    Math.min(1, s.structured_data.economic_transformation.productivity_multiplier / maxProd),
  ];

  const centroid = new Array(10).fill(0);
  for (const sc of scenarios) {
    const v = vec(sc);
    for (let i = 0; i < 10; i += 1) centroid[i] += v[i];
  }
  for (let i = 0; i < 10; i += 1) centroid[i] /= scenarios.length;

  const distToCentroid = (sc: EnrichedReportScenario) => {
    const v = vec(sc);
    let sq = 0;
    for (let i = 0; i < 10; i += 1) sq += (v[i] - centroid[i]) ** 2;
    return Math.sqrt(sq / 10);
  };

  const pick = (
    sc: EnrichedReportScenario | undefined,
    role: string,
    rationale: string
  ) => {
    if (!sc || usedIds.has(sc.id) || chosen.length >= cap) return;
    usedIds.add(sc.id);
    chosen.push({
      ...sc,
      exemplar_role: role,
      exemplar_rationale: rationale,
    });
  };

  // 1. Strongest Alignment & Governance Trajectory
  const strongest = [...scenarios].sort((a, b) => {
    const sa =
      a.structured_data.alignment_and_control.alignment_maturity +
      a.structured_data.governance_regime.enforcement_capacity +
      a.structured_data.human_ai_relationship.human_agency_preservation -
      a.structured_data.alignment_and_control.deception_risk +
      (a.status === "validated" ? 0.25 : 0) +
      Math.min(0.2, a.linked_signals.length * 0.04);
    const sb =
      b.structured_data.alignment_and_control.alignment_maturity +
      b.structured_data.governance_regime.enforcement_capacity +
      b.structured_data.human_ai_relationship.human_agency_preservation -
      b.structured_data.alignment_and_control.deception_risk +
      (b.status === "validated" ? 0.25 : 0) +
      Math.min(0.2, b.linked_signals.length * 0.04);
    return sb - sa;
  })[0];
  if (strongest) {
    pick(
      strongest,
      "Strongest Governance",
      `Peak alignment (${strongest.structured_data.alignment_and_control.alignment_maturity.toFixed(2)}) & enforcement (${strongest.structured_data.governance_regime.enforcement_capacity.toFixed(2)}) balance.`
    );
  }

  // 2. Extreme: Earliest / Fast Takeoff
  const fastest = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        a.structured_data.ai_capability_progression.horizon_years -
          b.structured_data.ai_capability_progression.horizon_years ||
        b.structured_data.asi_emergence.strategic_decisiveness -
          a.structured_data.asi_emergence.strategic_decisiveness
    )[0];
  if (fastest) {
    pick(
      fastest,
      "Extreme: Earliest Horizon",
      `Shortest target horizon (${fastest.assembled_data.scenario.target_horizon_years}y, takeoff=${fastest.assembled_data.scenario.emergence_profile.takeoff_speed}, decisiveness=${fastest.structured_data.asi_emergence.strategic_decisiveness.toFixed(2)}).`
    );
  }

  // 3. Extreme: Peak Risk / Race
  const highestRisk = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort((a, b) => {
      const ra =
        a.structured_data.alignment_and_control.deception_risk +
        a.structured_data.geopolitical_competition.race_intensity -
        a.structured_data.alignment_and_control.alignment_maturity;
      const rb =
        b.structured_data.alignment_and_control.deception_risk +
        b.structured_data.geopolitical_competition.race_intensity -
        b.structured_data.alignment_and_control.alignment_maturity;
      return rb - ra;
    })[0];
  if (highestRisk) {
    pick(
      highestRisk,
      "Extreme: Peak Risk",
      `Highest risk differential (deception=${highestRisk.structured_data.alignment_and_control.deception_risk.toFixed(2)}, race=${highestRisk.structured_data.geopolitical_competition.race_intensity.toFixed(2)}, align=${highestRisk.structured_data.alignment_and_control.alignment_maturity.toFixed(2)}).`
    );
  }

  // 4. Corpus Average (Centroid)
  const centroidScenario = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort((a, b) => distToCentroid(a) - distToCentroid(b))[0];
  if (centroidScenario) {
    pick(
      centroidScenario,
      "Corpus Average (Centroid)",
      `Closest to 10-dimension corpus mean (dist=${distToCentroid(centroidScenario).toFixed(3)}, horizon=${centroidScenario.assembled_data.scenario.target_horizon_years}y, align=${centroidScenario.structured_data.alignment_and_control.alignment_maturity.toFixed(2)}).`
    );
  }

  // 5. Extreme: Longest Horizon
  const longest = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        b.structured_data.ai_capability_progression.horizon_years -
          a.structured_data.ai_capability_progression.horizon_years ||
        a.structured_data.ai_capability_progression.recursive_self_improvement_rate -
          b.structured_data.ai_capability_progression.recursive_self_improvement_rate
    )[0];
  if (longest) {
    pick(
      longest,
      "Extreme: Longest Horizon",
      `Slowest emergence extreme (${longest.assembled_data.scenario.target_horizon_years}y horizon, RSI=${longest.structured_data.ai_capability_progression.recursive_self_improvement_rate.toFixed(2)}).`
    );
  }

  // 6. Extreme: Peak Economic Productivity
  const peakProd = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        b.structured_data.economic_transformation.productivity_multiplier -
        a.structured_data.economic_transformation.productivity_multiplier
    )[0];
  if (peakProd) {
    pick(
      peakProd,
      "Extreme: Peak Productivity",
      `Maximum productivity extreme (${peakProd.structured_data.economic_transformation.productivity_multiplier.toFixed(2)}x multiplier).`
    );
  }

  // 7. Ensure genetic / evidence_based / speculative / multi_asi representation if room remains
  for (const method of ["genetic", "evidence_based", "speculative", "multi_asi"] as const) {
    if (chosen.length >= cap) break;
    if (!chosen.some((c) => c.generation_method === method)) {
      const rep = scenarios.find(
        (s) => s.generation_method === method && !usedIds.has(s.id)
      );
      if (rep) {
        pick(
          rep,
          `Method Representative (${method})`,
          `Representative ${method} trajectory (horizon=${rep.assembled_data.scenario.target_horizon_years}y, align=${rep.structured_data.alignment_and_control.alignment_maturity.toFixed(2)}).`
        );
      }
    }
  }

  // 8. Fill any remaining slots up to targetCount with diverse trajectories near centroid
  while (chosen.length < cap) {
    const next = [...scenarios]
      .filter((s) => !usedIds.has(s.id))
      .sort((a, b) => distToCentroid(a) - distToCentroid(b))[0];
    if (!next) break;
    pick(
      next,
      "Secondary Median Reference",
      `Additional representative profile (horizon=${next.assembled_data.scenario.target_horizon_years}y, method=${next.generation_method}).`
    );
  }

  return chosen;
}

export function buildReportDataPayload(input: {
  experiments: ExperimentRecord[];
  parameterSetsCount: number;
  scenarios: Array<
    ScenarioRecord & { linked_signals?: LinkedSignalPreview[] }
  >;
  signals: SignalRecord[];
  validationResults: ValidationRecord[];
  scenarioSignals: ScenarioSignalLink[];
  parameterSetSignals: ParameterSetSignalLink[];
  calibrationReports: Array<Record<string, unknown> & { filename: string }>;
  quantitativeObservations?: QuantitativeObservation[];
  foresightScorecards?: ForesightScorecard[];
  simulationLabSummary?: SavedSimulationSweepSummary | null;
}) {
  const experiments = input.experiments;
  const scenarios = [...input.scenarios]
    .map((sc) => ({
      ...ensureScenarioTemporalAndUncertainty(sc),
      linked_signals: sc.linked_signals,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const signals = input.signals
    .map((s) =>
      s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
    )
    .sort((a, b) => b.relevance_score - a.relevance_score);
  const calibrationReports = input.calibrationReports;

  const suite = buildAnalysisSuite({
    experiments,
    scenarios,
    signals,
    parameterSetSignals: input.parameterSetSignals,
    scenarioSignals: input.scenarioSignals,
    validationResults: input.validationResults,
    calibrationReports,
    quantitativeObservations: input.quantitativeObservations,
    foresightScorecards: input.foresightScorecards,
  });

  const validatedCount = scenarios.filter((s) => s.status === "validated").length;
  const rejectedCount = scenarios.filter((s) => s.status === "rejected").length;
  const distinctRegimes = new Set(
    scenarios.map((s) => s.assembled_data.scenario.regime_tags.join("|"))
  ).size;

  const sigProvenanceMap = new Map<
    string,
    { linked_scenarios: number; weights: number[] }
  >();
  for (const link of input.parameterSetSignals) {
    const cur = sigProvenanceMap.get(link.signal_id) ?? {
      linked_scenarios: 0,
      weights: [],
    };
    cur.weights.push(link.influence_weight);
    sigProvenanceMap.set(link.signal_id, cur);
  }
  for (const link of input.scenarioSignals) {
    const cur = sigProvenanceMap.get(link.signal_id) ?? {
      linked_scenarios: 0,
      weights: [],
    };
    cur.linked_scenarios += 1;
    sigProvenanceMap.set(link.signal_id, cur);
  }
  const existingScenarioLinkIds = new Set(
    input.scenarioSignals.map((l) => l.scenario_id)
  );
  for (const sc of scenarios) {
    if (!existingScenarioLinkIds.has(sc.id)) {
      for (const ls of sc.linked_signals ?? []) {
        const cur = sigProvenanceMap.get(ls.signal_id) ?? {
          linked_scenarios: 0,
          weights: [],
        };
        cur.linked_scenarios += 1;
        if (typeof ls.influence_weight === "number") {
          cur.weights.push(ls.influence_weight);
        }
        sigProvenanceMap.set(ls.signal_id, cur);
      }
    }
  }

  const enrichedSignals = signals.map((sig) => {
    const prov = sigProvenanceMap.get(sig.id);
    const avgWeight =
      prov && prov.weights.length > 0
        ? Math.round(
            (prov.weights.reduce((a, b) => a + b, 0) / prov.weights.length) *
              1000
          ) / 1000
        : 0;
    return {
      ...sig,
      linked_scenarios: prov?.linked_scenarios ?? 0,
      mean_influence_weight: avgWeight,
    };
  });

  const exemplarSignals = selectExemplarSignals(
    enrichedSignals,
    suite.signal_analysis.summary.mean_relevance,
    suite.signal_analysis.summary.mean_confidence
  );

  // Ordered with Target Horizon first for comparative readability
  const horizonProfile = suite.scenario_analysis.parameter_profiles.find(
    (p) => p.key === "horizon_years"
  );
  const otherProfiles = suite.scenario_analysis.parameter_profiles.filter(
    (p) => p.key !== "horizon_years"
  );
  const orderedProfiles = horizonProfile
    ? [horizonProfile, ...otherProfiles]
    : suite.scenario_analysis.parameter_profiles;

  const parameterComparison = orderedProfiles.map((p) => ({
    key: p.key,
    label: p.label,
    short_label: p.short_label,
    unit: p.unit,
    normalized: p.normalized,
    all: p.all,
    speculative: p.speculative,
    evidence_based: p.evidence_based,
    genetic: p.genetic,
    multi_asi: p.multi_asi,
  }));

  const regimeTags = suite.scenario_analysis.regime_tags.map((t) => ({
    tag: t.tag,
    count: t.total,
    share: t.share,
    speculative_count: t.speculative,
    evidence_count: t.evidence_based,
    genetic_count: t.genetic,
    multi_asi_count: t.multi_asi,
  }));

  const totalRepairsApplied = scenarios.reduce((acc, s) => {
    const r = Number(
      (s.assembled_data.validation as { repairs_applied?: number } | undefined)
        ?.repairs_applied ?? 0
    );
    return acc + (Number.isFinite(r) ? r : 0);
  }, 0);

  const expNameById = new Map(experiments.map((e) => [e.id, e.name]));
  const signalById = new Map(signals.map((s) => [s.id, s]));

  const enrichedScenarios: EnrichedReportScenario[] = scenarios.map((sc) => {
    const embeddedLinks = sc.linked_signals ?? [];
    const fallbackLinks = input.scenarioSignals
      .filter((l) => l.scenario_id === sc.id)
      .map((l) => {
        const sig = signalById.get(l.signal_id);
        return {
          signal_id: l.signal_id,
          title: sig?.title ?? l.signal_id,
          classification: sig?.classification ?? "unknown",
          relevance_score: sig?.relevance_score ?? 0,
          relationship_description: l.relationship_description,
        };
      });
    const links = embeddedLinks.length > 0 ? embeddedLinks : fallbackLinks;
    const valRecords = input.validationResults.filter(
      (v) => v.scenario_id === sc.id
    );
    return {
      ...sc,
      experiment_name: expNameById.get(sc.experiment_id) ?? "Experiment",
      linked_signals: links,
      validation_checks_count: valRecords.length,
      validation_warnings_count: valRecords.reduce(
        (acc, v) => acc + v.warnings.length,
        0
      ),
    };
  });

  const exemplarScenarios = selectExemplarScenarios(enrichedScenarios, 6);

  return {
    generated_at: suite.generated_at,
    provenance: suite.provenance,
    diagnostic_gate: suite.diagnostic_gate,
    summary: {
      experiments: experiments.length,
      parameter_sets: input.parameterSetsCount,
      scenarios: scenarios.length,
      n_eff_total: suite.totals.n_eff_total,
      validated_scenarios: validatedCount,
      well_formed_scenarios: validatedCount,
      raw_first_pass_scenarios: suite.totals.raw_first_pass_scenarios,
      repaired_to_pass_scenarios: suite.totals.repaired_to_pass_scenarios,
      rejected_scenarios: rejectedCount,
      validation_pass_rate:
        scenarios.length > 0
          ? Math.round((validatedCount / scenarios.length) * 1000) / 10
          : 0,
      raw_first_pass_rate:
        scenarios.length > 0
          ? Math.round((suite.totals.raw_first_pass_scenarios / scenarios.length) * 1000) / 10
          : 0,
      post_repair_pass_rate:
        scenarios.length > 0
          ? Math.round((validatedCount / scenarios.length) * 1000) / 10
          : 0,
      well_formed_rate:
        scenarios.length > 0
          ? Math.round((validatedCount / scenarios.length) * 1000) / 10
          : 0,
      rejection_rate:
        scenarios.length > 0
          ? Math.round((rejectedCount / scenarios.length) * 1000) / 10
          : 0,
      signals: signals.length,
      unique_events: suite.signal_analysis.summary.unique_event_count,
      mean_source_multiplicity: suite.signal_analysis.summary.mean_source_multiplicity,
      active_sources: suite.signal_analysis.summary.active_sources,
      independence_groups: suite.signal_analysis.summary.independence_groups,
      high_impact_signals: suite.signal_analysis.summary.high_impact_count,
      provenance_links: suite.totals.provenance_links,
      distinct_regimes: distinctRegimes,
      validated_trends: suite.totals.validated_trends,
      total_repairs_applied: totalRepairsApplied,
      metadata_repairs_applied: suite.totals.metadata_repairs_applied,
      substantive_repairs_applied: suite.totals.substantive_repairs_applied,
      rejected_colliding_repairs: suite.totals.rejected_colliding_repairs,
      calibration_runs: calibrationReports.length,
      non_mock_calibration_runs: suite.totals.non_mock_calibration_runs,
    },
    signal_analysis: {
      summary: suite.signal_analysis.summary,
      event_clustering: suite.signal_analysis.event_clustering,
      classifications: suite.signal_analysis.classifications,
      scatter_points: suite.signal_analysis.scatter_points,
      source_breakdown: suite.signal_analysis.source_breakdown,
      source_governance: suite.signal_analysis.source_governance,
      classifier_benchmark: suite.signal_analysis.classifier_benchmark,
      timeline: suite.signal_analysis.timeline,
      trends: suite.signal_analysis.trends,
      trend_validation: suite.signal_analysis.trend_validation,
      exemplar_signals: exemplarSignals,
    },
    scenario_analysis: {
      speculative_count: suite.scenario_analysis.method_summary.speculative.count,
      evidence_count: suite.scenario_analysis.method_summary.evidence_based.count,
      genetic_count: suite.scenario_analysis.method_summary.genetic.count,
      multi_asi_count: suite.scenario_analysis.method_summary.multi_asi?.count ?? 0,
      method_summary: suite.scenario_analysis.method_summary,
      parameter_comparison: parameterComparison,
      correlation_matrix: suite.scenario_analysis.correlation_matrix,
      correlation_matrices: suite.scenario_analysis.correlation_matrices,
      phase_space_points: suite.scenario_analysis.phase_space_points,
      emergence_modes: suite.scenario_analysis.emergence_modes,
      takeoff_speeds: suite.scenario_analysis.takeoff_speeds,
      regime_tags: regimeTags,
      provenance_impact: suite.scenario_analysis.provenance_impact,
      provenance_concentration: suite.scenario_analysis.provenance_concentration,
      validation_stages: suite.scenario_analysis.validation_stages,
      validation_disclosure: suite.scenario_analysis.validation_disclosure,
      calibration_reports: calibrationReports,
      calibration_series: suite.scenario_analysis.calibration_series,
      calibration_summary: suite.scenario_analysis.calibration_summary,
      optimizer_specs: suite.scenario_analysis.optimizer_specs,
      observed_bounds: suite.scenario_analysis.observed_bounds,
      cohort_tiers: suite.scenario_analysis.cohort_tiers,
      controlled_count: suite.scenario_analysis.controlled_reference?.count ?? 0,
      controlled_reference: suite.scenario_analysis.controlled_reference,
    },
    empirical_layer: suite.empirical_layer,
    quantitative_observations: suite.quantitative_observations,
    external_validity: suite.external_validity,
    research_question_balance: suite.research_question_balance,
    trajectory_uncertainty_summary:
      summarizeCorpusTrajectoryAndUncertainty(scenarios),
    simulation_lab_summary:
      input.simulationLabSummary !== undefined
        ? input.simulationLabSummary
        : getLatestSimulationLabSummary(),
    time_series_dynamics: (() => {
      const obsList = input.quantitativeObservations ?? [];
      const ts = buildSignalTimeSeries({
        signals,
        bucket: "week",
        windowDays: 14,
        includeResidual: true,
        excludeUnverified: false,
      });
      const cp = detectSignalChangepoints({
        signals,
        bucket: "week",
        windowDays: 14,
        includeResidual: true,
        excludeUnverified: false,
        zThreshold: 2.0,
        cusumThreshold: 3.0,
      });
      const distinctIndicators = [
        ...new Set(obsList.map((o) => o.indicator_id).filter(Boolean)),
      ]
        .sort()
        .slice(0, 6);
      const crossCorrelations: CrossCorrelationResult[] = distinctIndicators.map(
        (indicatorId) =>
          computeEmpiricalCrossCorrelation({
            signals,
            observations: obsList,
            indicatorId,
            dataOrigin: "verified_external",
            bucket: "week",
            maxLagDays: 60,
            lagStepDays: 7,
            minOverlap: 6,
            excludeUnverified: false,
          })
      );
      const illustrativeSeedExcludedCount = obsList.filter(
        (o) => o.data_origin === "illustrative_seed"
      ).length;
      return {
        parameters: {
          bucket: ts.bucket,
          window_days: ts.window_days,
          rolling_window_bins: ts.rolling_window_bins,
          include_residual: ts.include_residual,
          exclude_unverified: ts.exclude_unverified,
          z_threshold: cp.z_threshold,
          cusum_threshold: cp.cusum_threshold,
          max_lag_days: 60,
          lag_step_days: 7,
          min_overlap: 6,
          data_origin_scope: "verified_external" as const,
        },
        date_range: ts.date_range,
        summary: ts.summary,
        series: ts.series.slice(-36),
        feed_coverage_bias: ts.feed_coverage_bias.slice(-12),
        changepoints: cp.changepoints.slice(-12),
        cross_correlations: crossCorrelations,
        illustrative_seed_excluded_count: illustrativeSeedExcludedCount,
        methodology_note: `${ts.methodology_note} Cross-correlations strictly use verified_external observations only (${illustrativeSeedExcludedCount} illustrative_seed rows excluded).`,
      };
    })(),
    exemplar_scenarios: exemplarScenarios,
    scenarios: enrichedScenarios,
  };
}

export async function branchScenarioFromWildcardStateless(input: {
  parentScenario: ScenarioRecord;
  wildcardId?: string;
  wildcardIndex?: number;
  existingExperimentId?: string | null;
  peerPayloads?: import("./types.ts").ScenarioPayload[];
  signals?: SignalRecord[];
  useOllama?: boolean;
  model?: string | null;
  temperature?: number | null;
}) {
  const { parentScenario } = input;
  const now = new Date().toISOString();
  const expId =
    typeof input.existingExperimentId === "string" &&
    input.existingExperimentId.trim().length > 0
      ? input.existingExperimentId.trim()
      : crypto.randomUUID();
  const isNewExperiment = expId !== input.existingExperimentId;
  const ollamaCfg = resolveOllamaConfig();
  const seed = ((parentScenario.random_seed ?? 42) + 7919) % 1_000_000_000;

  const experiment: ExperimentRecord = {
    id: expId,
    name: `Wildcard Branch: ${parentScenario.title.slice(0, 64)}`,
    description: `Counterfactual wildcard shock branch derived from scenario '${parentScenario.title}' (${parentScenario.id}).`,
    generation_method: parentScenario.generation_method,
    status: "completed",
    configuration: {
      counterfactual_branch: true,
      parent_scenario_id: parentScenario.id,
      wildcard_id: input.wildcardId ?? null,
      wildcard_index: input.wildcardIndex ?? null,
    },
    random_seed: seed,
    created_at: now,
    updated_at: now,
    started_at: now,
    completed_at: now,
  };

  const branched = await branchScenarioFromWildcard({
    parentScenario,
    wildcardId: input.wildcardId,
    wildcardIndex: input.wildcardIndex,
    experimentId: expId,
    peerPayloads: input.peerPayloads,
    useOllama: Boolean(input.useOllama),
    model: input.model ?? ollamaCfg.pipeline_default_model,
    temperature: input.temperature ?? null,
  });

  const gate = attachDiagnosticGateToExperiment({
    experiment,
    scenarios: [branched.scenario],
    signals: input.signals ?? [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: branched.validationRecords,
    persistedForAudit: true,
  });

  return {
    experiment,
    parameterSets: [branched.parameterSet],
    scenarios: [branched.scenario],
    validationRecords: branched.validationRecords,
    shock: branched.shock,
    mutation_diffs: branched.mutationDiffs,
    parameter_repairs: branched.parameterRepairs,
    diagnostic_gate: gate,
    isNewExperiment,
  };
}

