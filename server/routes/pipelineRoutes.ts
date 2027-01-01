import crypto from "node:crypto";
import type express from "express";
import type { OntologyVersion } from "../emergenceOntologyV2Engine.ts";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { appendGateVerdictHistory, evaluateDiagnosticGate } from "../diagnosticGate.ts";
import {
  resolveExperimentDefaults,
  runEvolutionPipeline,
  type BreedingMode,
  type CrossoverStrategy,
  type EvolutionObjective,
} from "../evolutionEngine.ts";
import {
  assertSafePublicUrl,
  isValidFeedCategory,
  withSourceGovernanceOverrides,
  type FeedCategory,
  type FeedSourceRecord,
  type SourceGovernanceOverride,
} from "../feedConnectors.ts";
import {
  MULTI_ASI_OPTIONS,
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
} from "../multiAsiEngine.ts";
import { selectDefaultEvolutionParents } from "../pipelineShared.ts";
import {
  branchScenarioFromWildcardStateless,
  buildReportDataPayload,
  executeExperimentStateless,
  resampleBlockedEvidenceStateless,
  syncFeedsStateless,
  type LinkedSignalPreview,
} from "../pipelineStateless.ts";
import {
  processRawSignal,
  reprocessSignalRecord,
} from "../signalEngine.ts";
import { store } from "../store.ts";
import { ensureScenarioTemporalAndUncertainty } from "../trajectoryEngine.ts";
import {
  planAndValidateDatabaseMerge,
  type TransferScope,
} from "../transferEngine.ts";
import type {
  AsiInstanceSpec,
  ExperimentRecord,
  ForesightScorecard,
  GenerationMethod,
  MultiAsiEcosystemRegime,
  ParameterSetRecord,
  PublicationState,
  QuantitativeObservation,
  ScenarioPayload,
  ScenarioRecord,
  SignalRecord,
  ValidationRecord,
} from "../types.ts";
import { validateScenarioWithRepair } from "../validationEngine.ts";

function parseOntologyVersion(
  raw: unknown
): { ok: true; value: OntologyVersion } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: "2.0" };
  }
  if (raw === "1.0" || raw === "2.0") {
    return { ok: true, value: raw };
  }
  return { ok: false, error: 'Invalid ontology_version. Expected "1.0" or "2.0".' };
}

export function registerPipelineAndTransferRoutes(
  router: express.Router
): void {
  // Stateless Compute Pipeline Endpoints (for durable Firestore client persistence)
  router.get("/pipeline/bootstrap-defaults", (_req, res) => {
    const experiments = [...store.experiments.values()];
    const parameterSets = [...store.parameterSets.values()];
    const signals = [...store.signals.values()].map((s) =>
      s.direction_profile
        ? s
        : reprocessSignalRecord(s, "direction_profile_enrichment")
    );
    const feeds = [...store.feeds.values()];
    const validationRecords = [...store.validationResults];

    const paramWeights = new Map<string, number>();
    for (const psl of store.parameterSetSignals) {
      paramWeights.set(
        `${psl.parameter_set_id}:${psl.signal_id}`,
        psl.influence_weight
      );
    }

    const scenarios = [...store.scenarios.values()].map((sc) => {
      const linked_signals: LinkedSignalPreview[] = store.scenarioSignals
        .filter((l) => l.scenario_id === sc.id)
        .slice(0, 20)
        .map((l) => {
          const sig = store.signals.get(l.signal_id);
          const weight =
            paramWeights.get(`${sc.parameter_set_id}:${l.signal_id}`) ?? 0.5;
          return {
            signal_id: l.signal_id,
            title: sig?.title ?? l.signal_id,
            classification: sig?.classification ?? "general_weak_signal",
            relevance_score: sig?.relevance_score ?? 0,
            relationship_description: l.relationship_description,
            influence_weight: weight,
          };
        });
      return {
        ...sc,
        linked_signals,
      };
    });

    return res.json({
      experiments,
      parameterSets,
      scenarios,
      validationRecords,
      signals,
      feeds,
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
      calibrationReports: store.getCalibrationReports(),
    });
  });

  router.post("/pipeline/execute-experiment", async (req, res) => {
    const body = req.body as {
      experiment_id?: string;
      name?: string;
      description?: string | null;
      generation_method?: GenerationMethod;
      random_seed?: number | null;
      created_at?: string;
      count?: number;
      existing_parameter_count?: number;
      signals?: SignalRecord[];
      use_ollama?: boolean;
      allow_template_fallback?: boolean;
      model?: string;
      temperature?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      max_signals?: number | null;
      evidence_weight?: number | null;
      exclude_unverified_sources?: boolean | null;
      existing_signal_usage?: Record<string, number> | null;
      auto_resample?: boolean;
      parent_scenarios?: ScenarioRecord[];
      parent_scenario_ids?: string[];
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
      source_governance_overrides?: SourceGovernanceOverride[] | Record<string, SourceGovernanceOverride>;
    };

    const method = body?.generation_method ?? "speculative";
    if (!["speculative", "evidence_based", "genetic", "multi_asi", "controlled"].includes(method)) {
      return res.status(400).json({ error: "Invalid generation_method." });
    }
    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const expDefaults = resolveExperimentDefaults();
    const resolvedCount = Math.max(
      1,
      Math.min(20, Math.trunc(body.count ?? expDefaults.default_count))
    );
    const resolvedSeed =
      typeof body.random_seed === "number"
        ? Math.trunc(body.random_seed)
        : method === "multi_asi"
          ? expDefaults.default_multi_asi_seed
          : expDefaults.random_seed ?? expDefaults.default_random_seed;

    let parentScenarios: ScenarioRecord[] | undefined;
    if (method === "genetic") {
      const breedingMode: BreedingMode =
        body.breeding_mode ?? "crossover_and_mutation";
      if (Array.isArray(body.parent_scenarios) && body.parent_scenarios.length > 0) {
        parentScenarios = body.parent_scenarios;
      } else if (
        Array.isArray(body.parent_scenario_ids) &&
        body.parent_scenario_ids.length > 0
      ) {
        parentScenarios = body.parent_scenario_ids
          .map((id) => store.scenarios.get(id))
          .filter((s): s is ScenarioRecord => Boolean(s));
      } else {
        parentScenarios = selectDefaultEvolutionParents(
          [...store.scenarios.values()],
          breedingMode
        );
      }

      if (parentScenarios.length < 1) {
        return res.status(400).json({
          error: "At least 1 parent scenario is required for genetic evolution.",
        });
      }
      if (breedingMode !== "mutation_only" && parentScenarios.length < 2) {
        return res.status(400).json({
          error: "Cross-breeding genetic evolution requires at least 2 parent scenarios.",
        });
      }
    }

    try {
      const { result, resampledRecovery } = await withSourceGovernanceOverrides(
        body.source_governance_overrides,
        async () => {
          const execResult = await executeExperimentStateless({
            experiment_id: body.experiment_id,
            name: body.name,
            description: body.description ?? null,
            generation_method: method,
            random_seed: resolvedSeed,
            created_at: body.created_at,
            count: resolvedCount,
            existing_parameter_count: body.existing_parameter_count ?? 0,
            signals: Array.isArray(body.signals) ? body.signals : [],
            use_ollama: Boolean(body.use_ollama),
            allow_template_fallback:
              typeof body.allow_template_fallback === "boolean"
                ? body.allow_template_fallback
                : undefined,
            model: body.model,
            temperature: body.temperature,
            classification: body.classification ?? null,
            min_relevance: body.min_relevance ?? null,
            max_signals: body.max_signals ?? null,
            evidence_weight: body.evidence_weight ?? null,
            exclude_unverified_sources: body.exclude_unverified_sources ?? true,
            existing_signal_usage: body.existing_signal_usage ?? null,
            parent_scenarios: parentScenarios,
            archive_scenarios: body.archive_scenarios,
            generations: body.generations,
            population_size: body.population_size,
            offspring_count: body.offspring_count,
            breeding_mode: body.breeding_mode,
            crossover_strategy: body.crossover_strategy,
            objective: body.objective,
            mutation_rate: body.mutation_rate,
            mutation_strength: body.mutation_strength,
            ontology_version: parsedOnto.value,
          });
          let recovery = null;
          if (
            body?.auto_resample &&
            method === "evidence_based" &&
            execResult.diagnostic_gate.publication_state === "blocked"
          ) {
            recovery = await resampleBlockedEvidenceStateless({
              source_experiment_id: execResult.experiment.id,
              source_experiment_name: execResult.experiment.name,
              description: execResult.experiment.description,
              random_seed: execResult.experiment.random_seed,
              count: resolvedCount,
              signals: Array.isArray(body.signals) ? body.signals : [],
              use_ollama: body.use_ollama,
              model: body.model,
              temperature: body.temperature,
              classification: body.classification ?? null,
              min_relevance: body.min_relevance ?? null,
              max_signals: body.max_signals ?? null,
              evidence_weight: body.evidence_weight ?? null,
              exclude_unverified_sources: body.exclude_unverified_sources ?? true,
              previous_publication_state: execResult.diagnostic_gate.publication_state,
              source_scenarios: execResult.scenarios,
              ontology_version: parsedOnto.value,
            });
          }
          return { result: execResult, resampledRecovery: recovery };
        }
      );
      return res.json({
        ...result,
        publication_state: result.diagnostic_gate.publication_state,
        resampled_recovery: resampledRecovery,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Pipeline execution failed.";
      return res.status(500).json({ error: msg });
    }
  });

  // Programmatic Diagnostic Gate Recovery Re-sampling (stateless pipeline)
  router.post("/pipeline/resample-experiment", async (req, res) => {
    const body = req.body as {
      source_experiment_id?: string | null;
      source_experiment_name?: string | null;
      description?: string | null;
      random_seed?: number | null;
      count?: number;
      signals?: SignalRecord[];
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      max_signals?: number | null;
      evidence_weight?: number | null;
      exclude_unverified_sources?: boolean | null;
      previous_publication_state?: PublicationState | null;
      source_scenarios?: Array<{ assembled_data?: { provenance?: Record<string, unknown> } }>;
      ontology_version?: OntologyVersion;
    };
    if (!Array.isArray(body?.signals) || body.signals.length === 0) {
      return res.status(400).json({
        error: "signals array is required to perform evidence re-sampling.",
      });
    }
    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }
    try {
      const result = await resampleBlockedEvidenceStateless({
        source_experiment_id: body.source_experiment_id ?? null,
        source_experiment_name: body.source_experiment_name ?? null,
        description: body.description ?? null,
        random_seed: body.random_seed ?? 200,
        count: body.count,
        signals: body.signals,
        use_ollama: body.use_ollama,
        model: body.model,
        temperature: body.temperature,
        classification: body.classification ?? null,
        min_relevance: body.min_relevance ?? null,
        max_signals: body.max_signals ?? null,
        evidence_weight: body.evidence_weight ?? null,
        exclude_unverified_sources: body.exclude_unverified_sources ?? true,
        previous_publication_state: body.previous_publication_state ?? "blocked",
        source_scenarios: body.source_scenarios,
        ontology_version: parsedOnto.value,
      });
      return res.json({
        ...result,
        publication_state: result.diagnostic_gate.publication_state,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Stateless re-sampling failed.";
      return res.status(500).json({ error: msg });
    }
  });

  router.post("/pipeline/process-signal", (req, res) => {
    const body = req.body as {
      title?: string;
      content?: string;
      source_name?: string;
      source_url?: string | null;
      signal_type?: string;
    };
    if (!body?.title?.trim() || !body?.content?.trim()) {
      return res.status(400).json({ error: "title and content are required." });
    }

    let cleanUrl: string | null = null;
    if (body.source_url && body.source_url.trim()) {
      try {
        const parsed = new URL(body.source_url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return res
            .status(400)
            .json({ error: "source_url must use http:// or https://." });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: "Invalid source_url." });
      }
    }

    const signal = processRawSignal({
      title: body.title,
      content: body.content,
      source_name: body.source_name || "manual_feed",
      source_url: cleanUrl,
      signal_type: body.signal_type || "manual_entry",
      publication_date: new Date().toISOString().slice(0, 10),
    });
    return res.status(201).json({ signal });
  });

  router.post("/pipeline/sync-feeds", async (req, res) => {
    const body = req.body as {
      feeds?: FeedSourceRecord[];
      limit?: number;
      arxiv_query?: string;
    };
    if (!Array.isArray(body?.feeds) || body.feeds.length === 0) {
      return res.status(400).json({ error: "At least one feed must be supplied." });
    }
    try {
      const out = await syncFeedsStateless({
        feeds: body.feeds,
        limit: body.limit,
        arxiv_query: body.arxiv_query,
      });
      return res.json(out);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Feed sync failed.";
      return res.status(502).json({ error: msg });
    }
  });

  router.post("/pipeline/register-feed", async (req, res) => {
    const body = req.body as {
      name?: string;
      url?: string;
      description?: string;
      category?: string;
      sync_now?: boolean;
      limit?: number;
    };
    if (!body?.name?.trim() || !body?.url?.trim()) {
      return res.status(400).json({ error: "Feed name and URL are required." });
    }
    const feedCategory: FeedCategory = isValidFeedCategory(body.category)
      ? body.category
      : "Custom Feeds";
    try {
      const safeUrl = await assertSafePublicUrl(body.url.trim());
      const slug =
        body.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 32) || "feed";
      const hash = crypto
        .createHash("sha256")
        .update(safeUrl.toString())
        .digest("hex")
        .slice(0, 10);

      const newFeed: FeedSourceRecord = {
        id: `custom_${slug}_${hash}`,
        name: body.name.trim(),
        category: feedCategory,
        kind: "rss_atom",
        source_slug: slug,
        url: safeUrl.toString(),
        description:
          body.description?.trim() ||
          `Custom RSS/Atom feed (${safeUrl.hostname})`,
        enabled: true,
        builtin: false,
        last_synced_at: null,
        last_status: "idle",
        last_error: null,
        last_fetched_count: 0,
        last_ingested_count: 0,
        last_duplicate_count: 0,
      };

      if (body.sync_now !== false) {
        const sync = await syncFeedsStateless({
          feeds: [newFeed],
          limit: body.limit ?? 6,
        });
        return res.status(201).json({
          feed: sync.updated_feeds[0] ?? newFeed,
          fetched_signals: sync.fetched_signals,
          sync_result: sync.results[0] ?? null,
        });
      }

      return res.status(201).json({
        feed: newFeed,
        fetched_signals: [],
        sync_result: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to register feed.";
      return res.status(400).json({ error: msg });
    }
  });

  router.post("/pipeline/audit-scenario", (req, res) => {
    const body = req.body as {
      scenario_id?: string;
      payload?: ScenarioPayload;
      structured_data?: ScenarioRecord["structured_data"];
      peer_payloads?: ScenarioPayload[];
    };
    if (!body?.payload || !body?.structured_data) {
      return res
        .status(400)
        .json({ error: "payload and structured_data are required." });
    }
    const audit = validateScenarioWithRepair(body.payload, body.structured_data, {
      peerPayloads: Array.isArray(body.peer_payloads) ? body.peer_payloads : undefined,
    });
    return res.json({
      scenario_id: body.scenario_id ?? "",
      passed: audit.passed,
      attempt_count: audit.attemptCount,
      repairs_applied: audit.repairsApplied,
      fields_changed: audit.fieldsChanged,
      conflict_types: audit.conflictTypes,
      repair_history: audit.repairHistory,
      termination_reason: audit.terminationReason,
      reports: audit.reports,
    });
  });

  router.post("/pipeline/reassess-batch", (req, res) => {
    const {
      experimentId,
      scenarios,
      signals,
      validationRecords,
      sourceGovernanceOverrides,
      save,
      previousGate,
    } = req.body ?? {};
    if (!experimentId || !Array.isArray(scenarios) || !scenarios.length ||
        !scenarios.every(s => s?.experiment_id === experimentId && s.id && s.assembled_data?.scenario) ||
        !Array.isArray(signals) || !Array.isArray(validationRecords)) {
      return res.status(400).json({error:"Expected a single non-empty experiment."});
    }
    try {
      const ids = new Set(scenarios.map(s=>s.id));
      const shouldSave = save === true;
      const gate = withSourceGovernanceOverrides(sourceGovernanceOverrides, () =>
        evaluateDiagnosticGate({
          scope:"batch", scenarios, signals,
          validationResults:validationRecords.filter(v=>ids.has(v.scenario_id)),
          persistedForAudit:shouldSave
        }));
      if (shouldSave) {
        const saved = store.saveReassessedGate(String(experimentId), gate);
        if (saved) {
          return res.json(saved);
        }
        const fallbackPrevious =
          previousGate && typeof previousGate === "object"
            ? (previousGate as Parameters<typeof appendGateVerdictHistory>[0])
            : null;
        return res.json(appendGateVerdictHistory(fallbackPrevious, gate));
      }
      return res.json(gate);
    } catch {
      return res.status(400).json({error:"Could not evaluate this historical batch."});
    }
  });

  router.post("/pipeline/analysis-suite", (req, res) => {
    const body = req.body as {
      experiments?: ExperimentRecord[];
      scenarios?: Array<ScenarioRecord & { linked_signals?: LinkedSignalPreview[] }>;
      signals?: SignalRecord[];
      validationRecords?: ValidationRecord[];
      parameterSets?: ParameterSetRecord[];
      quantitativeObservations?: QuantitativeObservation[];
      foresightScorecards?: ForesightScorecard[];
      sourceGovernanceOverrides?: SourceGovernanceOverride[] | Record<string, SourceGovernanceOverride>;
    };

    const experiments = Array.isArray(body?.experiments) ? body.experiments : [];
    const scenarios = (Array.isArray(body?.scenarios) ? body.scenarios : []).sort(
      (a, b) => b.created_at.localeCompare(a.created_at)
    );
    const signals = (Array.isArray(body?.signals) ? body.signals : []).sort(
      (a, b) => b.relevance_score - a.relevance_score
    );
    const validationRecords = Array.isArray(body?.validationRecords)
      ? body.validationRecords
      : [];
    const quantitativeObservations = Array.isArray(body?.quantitativeObservations)
      ? body.quantitativeObservations
      : [];
    const foresightScorecards = Array.isArray(body?.foresightScorecards)
      ? body.foresightScorecards
      : [];
    const calibrationReports = store.getCalibrationReports();

    const suite = withSourceGovernanceOverrides(body?.sourceGovernanceOverrides, () =>
      buildAnalysisSuite({
        experiments,
        scenarios,
        signals,
        parameterSetSignals: [],
        scenarioSignals: [],
        validationResults: validationRecords,
        calibrationReports,
        quantitativeObservations,
        foresightScorecards,
      })
    );

    const by_method = {
      speculative: {
        count: suite.scenario_analysis.method_summary.speculative.count,
        avg_horizon: suite.scenario_analysis.method_summary.speculative.avg_horizon,
        avg_decisiveness:
          suite.scenario_analysis.method_summary.speculative.avg_decisiveness,
        avg_productivity:
          suite.scenario_analysis.method_summary.speculative.avg_productivity,
        avg_alignment_maturity:
          suite.scenario_analysis.method_summary.speculative.avg_alignment_maturity,
        distinct_regimes:
          suite.scenario_analysis.method_summary.speculative.distinct_regimes,
      },
      evidence_based: {
        count: suite.scenario_analysis.method_summary.evidence_based.count,
        avg_horizon:
          suite.scenario_analysis.method_summary.evidence_based.avg_horizon,
        avg_decisiveness:
          suite.scenario_analysis.method_summary.evidence_based.avg_decisiveness,
        avg_productivity:
          suite.scenario_analysis.method_summary.evidence_based.avg_productivity,
        avg_alignment_maturity:
          suite.scenario_analysis.method_summary.evidence_based
            .avg_alignment_maturity,
        distinct_regimes:
          suite.scenario_analysis.method_summary.evidence_based.distinct_regimes,
      },
      genetic: {
        count: suite.scenario_analysis.method_summary.genetic.count,
        avg_horizon: suite.scenario_analysis.method_summary.genetic.avg_horizon,
        avg_decisiveness:
          suite.scenario_analysis.method_summary.genetic.avg_decisiveness,
        avg_productivity:
          suite.scenario_analysis.method_summary.genetic.avg_productivity,
        avg_alignment_maturity:
          suite.scenario_analysis.method_summary.genetic.avg_alignment_maturity,
        distinct_regimes:
          suite.scenario_analysis.method_summary.genetic.distinct_regimes,
      },
      multi_asi: {
        count: suite.scenario_analysis.method_summary.multi_asi.count,
        avg_horizon: suite.scenario_analysis.method_summary.multi_asi.avg_horizon,
        avg_decisiveness:
          suite.scenario_analysis.method_summary.multi_asi.avg_decisiveness,
        avg_productivity:
          suite.scenario_analysis.method_summary.multi_asi.avg_productivity,
        avg_alignment_maturity:
          suite.scenario_analysis.method_summary.multi_asi.avg_alignment_maturity,
        distinct_regimes:
          suite.scenario_analysis.method_summary.multi_asi.distinct_regimes,
      },
    };

    return res.json({
      suite,
      comparative: { by_method },
      calibration_reports: calibrationReports,
    });
  });

  router.post("/pipeline/report-data", (req, res) => {
    const body = req.body as {
      experiments?: ExperimentRecord[];
      parameterSetsCount?: number;
      scenarios?: Array<ScenarioRecord & { linked_signals?: LinkedSignalPreview[] }>;
      signals?: SignalRecord[];
      validationRecords?: ValidationRecord[];
      quantitativeObservations?: QuantitativeObservation[];
      foresightScorecards?: ForesightScorecard[];
      sourceGovernanceOverrides?: SourceGovernanceOverride[] | Record<string, SourceGovernanceOverride>;
    };

    const payload = withSourceGovernanceOverrides(body?.sourceGovernanceOverrides, () =>
      buildReportDataPayload({
        experiments: Array.isArray(body?.experiments) ? body.experiments : [],
        parameterSetsCount: Number(body?.parameterSetsCount ?? 0),
        scenarios: Array.isArray(body?.scenarios) ? body.scenarios : [],
        signals: Array.isArray(body?.signals) ? body.signals : [],
        validationResults: Array.isArray(body?.validationRecords)
          ? body.validationRecords
          : [],
        scenarioSignals: [],
        parameterSetSignals: [],
        calibrationReports: store.getCalibrationReports(),
        quantitativeObservations: Array.isArray(body?.quantitativeObservations)
          ? body.quantitativeObservations
          : [],
        foresightScorecards: Array.isArray(body?.foresightScorecards)
          ? body.foresightScorecards
          : [],
        simulationLabSummary: store.getLatestSimulationLabSummary(),
      })
    );
    return res.json(payload);
  });

  // Stateless Genetic Evolution Pipeline (for durable Firestore client persistence)
  router.post("/pipeline/evolve", async (req, res) => {
    const body = req.body as {
      experiment_name?: string;
      description?: string | null;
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
      random_seed?: number | null;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      ontology_version?: OntologyVersion;
    };

    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const parents = Array.isArray(body?.parent_scenarios)
      ? body.parent_scenarios
      : [];
    const breedingMode: BreedingMode =
      body?.breeding_mode ?? "crossover_and_mutation";

    if (parents.length < 1) {
      return res.status(400).json({
        error: "Select at least 1 parent scenario to run evolution.",
      });
    }
    if (breedingMode !== "mutation_only" && parents.length < 2) {
      return res.status(400).json({
        error: "Cross-breeding requires at least 2 parent scenarios.",
      });
    }

    try {
      const result = await runEvolutionPipeline({
        experiment_name: body?.experiment_name,
        description: body?.description ?? null,
        parent_scenarios: parents,
        archive_scenarios: Array.isArray(body?.archive_scenarios)
          ? body.archive_scenarios
          : parents,
        generations: body?.generations,
        population_size: body?.population_size,
        offspring_count: body?.offspring_count,
        breeding_mode: breedingMode,
        crossover_strategy: body?.crossover_strategy,
        objective: body?.objective,
        mutation_rate: body?.mutation_rate,
        mutation_strength: body?.mutation_strength,
        random_seed: body?.random_seed ?? null,
        use_ollama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        ontology_version: parsedOnto.value,
      });
      const diagnosticGate = evaluateDiagnosticGate({
        scope: "batch",
        scenarios: result.scenarios,
        validationResults: result.validationRecords,
        persistedForAudit: false,
      });
      result.experiment.diagnostic_gate = diagnosticGate;
      result.experiment.configuration = {
        ...result.experiment.configuration,
        diagnostic_gate: diagnosticGate,
      };
      return res.json({
        ...result,
        diagnostic_gate: diagnosticGate,
        publication_state: diagnosticGate.publication_state,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Evolution pipeline failed.";
      return res.status(500).json({ error: msg });
    }
  });

  // Server-persisted Evolution Run (used in signed-out preview mode)
  router.post("/evolution/run", async (req, res) => {
    const body = req.body as {
      experiment_name?: string;
      description?: string | null;
      parent_scenario_ids?: string[];
      generations?: number;
      population_size?: number;
      offspring_count?: number;
      breeding_mode?: BreedingMode;
      crossover_strategy?: CrossoverStrategy;
      objective?: EvolutionObjective;
      mutation_rate?: number;
      mutation_strength?: number;
      random_seed?: number | null;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      ontology_version?: OntologyVersion;
    };

    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const allScenarios = [...store.scenarios.values()];
    const breedingMode: BreedingMode =
      body?.breeding_mode ?? "crossover_and_mutation";

    let parents: ScenarioRecord[];
    if (
      Array.isArray(body?.parent_scenario_ids) &&
      body.parent_scenario_ids.length > 0
    ) {
      parents = body.parent_scenario_ids
        .map((id) => store.scenarios.get(id))
        .filter((s): s is ScenarioRecord => Boolean(s));
    } else {
      parents = selectDefaultEvolutionParents(allScenarios, breedingMode);
    }

    if (parents.length < 1) {
      return res.status(400).json({
        error: "No parent scenarios available in store for evolution.",
      });
    }
    if (breedingMode !== "mutation_only" && parents.length < 2) {
      return res.status(400).json({
        error: "Cross-breeding requires at least 2 parent scenarios.",
      });
    }

    try {
      const result = await runEvolutionPipeline({
        experiment_name: body?.experiment_name,
        description: body?.description ?? null,
        parent_scenarios: parents,
        archive_scenarios: allScenarios,
        generations: body?.generations,
        population_size: body?.population_size,
        offspring_count: body?.offspring_count,
        breeding_mode: breedingMode,
        crossover_strategy: body?.crossover_strategy,
        objective: body?.objective,
        mutation_rate: body?.mutation_rate,
        mutation_strength: body?.mutation_strength,
        random_seed: body?.random_seed ?? null,
        use_ollama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        ontology_version: parsedOnto.value,
      });

      const diagnosticGate = evaluateDiagnosticGate({
        scope: "batch",
        scenarios: result.scenarios,
        validationResults: result.validationRecords,
        persistedForAudit: true,
      });
      result.experiment.diagnostic_gate = diagnosticGate;
      result.experiment.configuration = {
        ...result.experiment.configuration,
        diagnostic_gate: diagnosticGate,
      };
      store.experiments.set(result.experiment.id, result.experiment);
      for (const ps of result.parameterSets) {
        store.ingestParameterSet(ps);
      }
      for (const sc of result.scenarios) {
        store.ingestScenario(sc);
      }
      for (const vr of result.validationRecords) {
        store.validationResults.push(vr);
      }
      store.saveToDisk();

      return res.json({
        ...result,
        diagnostic_gate: diagnosticGate,
        publication_state: diagnosticGate.publication_state,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Evolution pipeline failed.";
      return res.status(500).json({ error: msg });
    }
  });

  // Multi-ASI Presets & Catalog
  router.get("/multi-asi/presets", (_req, res) => {
    res.json({
      presets: MULTI_ASI_PRESETS,
      options: MULTI_ASI_OPTIONS,
    });
  });

  // Stateless Multi-ASI Pipeline (for durable Firestore client persistence)
  router.post("/pipeline/multi-asi", async (req, res) => {
    const body = req.body as {
      experiment_name?: string;
      description?: string | null;
      ecosystem_regime?: MultiAsiEcosystemRegime | "auto";
      asi_instances?: AsiInstanceSpec[];
      source_scenarios?: ScenarioRecord[];
      preset_id?: string;
      random_seed?: number | null;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      ontology_version?: OntologyVersion;
    };

    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const hasRoster =
      Array.isArray(body?.asi_instances) && body.asi_instances.length >= 2;
    const hasSources =
      Array.isArray(body?.source_scenarios) && body.source_scenarios.length >= 2;
    if (!hasRoster && !hasSources && !body?.preset_id) {
      return res.status(400).json({
        error: "Provide at least 2 ASI instances, 2 source scenarios, or a preset_id.",
      });
    }

    try {
      const result = await runMultiAsiPipeline({
        experiment_name: body?.experiment_name,
        description: body?.description ?? null,
        ecosystem_regime: body?.ecosystem_regime ?? "auto",
        asi_instances: body?.asi_instances,
        source_scenarios: body?.source_scenarios,
        preset_id: body?.preset_id,
        random_seed: body?.random_seed ?? null,
        use_ollama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        ontology_version: parsedOnto.value,
      });

      const diagnosticGate = evaluateDiagnosticGate({
        scope: "batch",
        scenarios: result.scenarios,
        validationResults: result.validationRecords,
        persistedForAudit: false,
      });
      result.experiment.diagnostic_gate = diagnosticGate;
      result.experiment.configuration = {
        ...result.experiment.configuration,
        diagnostic_gate: diagnosticGate,
      };
      return res.json({
        ...result,
        diagnostic_gate: diagnosticGate,
        publication_state: diagnosticGate.publication_state,
        scenarios: result.scenarios.map((sc) => ({ ...sc, linked_signals: [] })),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Multi-ASI pipeline execution failed.";
      return res.status(500).json({ error: msg });
    }
  });

  // Server-persisted Multi-ASI Run (used in signed-out preview mode)
  router.post("/multi-asi/run", async (req, res) => {
    const body = req.body as {
      experiment_name?: string;
      description?: string | null;
      ecosystem_regime?: MultiAsiEcosystemRegime | "auto";
      asi_instances?: AsiInstanceSpec[];
      source_scenario_ids?: string[];
      preset_id?: string;
      random_seed?: number | null;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      ontology_version?: OntologyVersion;
    };

    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const sourceScenarios = Array.isArray(body?.source_scenario_ids)
      ? body.source_scenario_ids
          .map((id) => store.scenarios.get(id))
          .filter((s): s is ScenarioRecord => Boolean(s))
          .sort((a, b) => a.id.localeCompare(b.id))
      : [];

    const hasRoster =
      Array.isArray(body?.asi_instances) && body.asi_instances.length >= 2;
    const hasSources = sourceScenarios.length >= 2;
    if (!hasRoster && !hasSources && !body?.preset_id) {
      return res.status(400).json({
        error:
          "Provide at least 2 ASI instances, 2 valid source_scenario_ids, or a preset_id.",
      });
    }

    try {
      const result = await runMultiAsiPipeline({
        experiment_name: body?.experiment_name,
        description: body?.description ?? null,
        ecosystem_regime: body?.ecosystem_regime ?? "auto",
        asi_instances: body?.asi_instances,
        source_scenarios: sourceScenarios,
        preset_id: body?.preset_id,
        random_seed: body?.random_seed ?? null,
        use_ollama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        ontology_version: parsedOnto.value,
      });

      const diagnosticGate = evaluateDiagnosticGate({
        scope: "batch",
        scenarios: result.scenarios,
        validationResults: result.validationRecords,
        persistedForAudit: true,
      });
      result.experiment.diagnostic_gate = diagnosticGate;
      result.experiment.configuration = {
        ...result.experiment.configuration,
        diagnostic_gate: diagnosticGate,
      };
      store.experiments.set(result.experiment.id, result.experiment);
      for (const ps of result.parameterSets) {
        store.ingestParameterSet(ps);
      }
      for (const sc of result.scenarios) {
        store.ingestScenario(sc);
      }
      for (const vr of result.validationRecords) {
        store.validationResults.push(vr);
      }
      store.saveToDisk();

      return res.json({
        ...result,
        diagnostic_gate: diagnosticGate,
        publication_state: diagnosticGate.publication_state,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Multi-ASI pipeline execution failed.";
      return res.status(500).json({ error: msg });
    }
  });

  // Database Export / Import with Duplicate Checking (local store + stateless Firestore planner)
  router.get("/database/export", (req, res) => {
    const rawScope = typeof req.query.scope === "string" ? req.query.scope : "all";
    const scope: TransferScope =
      rawScope === "scenarios" || rawScope === "signals" || rawScope === "all"
        ? rawScope
        : "all";
    const bundle = store.exportDatabaseBundle({ scope });
    if (req.query.download === "1" || req.query.download === "true") {
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="oasios-db-${scope}-${dateStamp}.json"`
      );
    }
    return res.json(bundle);
  });

  router.post("/database/import", (req, res) => {
    const body = req.body as {
      bundle?: unknown;
      dry_run?: boolean;
      scope?: TransferScope;
    } | null;
    const rawScope =
      body?.scope ??
      (typeof req.query.scope === "string" ? req.query.scope : undefined);
    const scope: TransferScope | undefined =
      rawScope === "scenarios" || rawScope === "signals" || rawScope === "all"
        ? rawScope
        : undefined;
    const dryRun =
      typeof body?.dry_run === "boolean"
        ? body.dry_run
        : req.query.dry_run === "1" || req.query.dry_run === "true";
    const bundlePayload =
      body && typeof body === "object" && "bundle" in body && body.bundle !== undefined
        ? body.bundle
        : body;

    try {
      const plan = store.importDatabaseBundle(bundlePayload, { dryRun, scope });
      return res.json(plan);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Database import validation failed.";
      return res.status(400).json({ error: msg });
    }
  });

  router.post("/pipeline/prepare-database-merge", (req, res) => {
    const body = req.body as {
      existing?: {
        experiments?: unknown[];
        parameterSets?: unknown[];
        scenarios?: unknown[];
        signals?: unknown[];
        validationRecords?: unknown[];
      };
      bundle?: unknown;
      scope?: TransferScope;
      dry_run?: boolean;
    } | null;

    if (!body?.existing || !body?.bundle) {
      return res.status(400).json({
        error: "Both 'existing' workspace arrays and 'bundle' JSON are required.",
      });
    }

    const scope: TransferScope | undefined =
      body.scope === "scenarios" || body.scope === "signals" || body.scope === "all"
        ? body.scope
        : undefined;

    try {
      const plan = planAndValidateDatabaseMerge({
        existing: {
          experiments: (body.existing.experiments ?? []) as ExperimentRecord[],
          parameterSets: (body.existing.parameterSets ?? []) as ParameterSetRecord[],
          scenarios: (body.existing.scenarios ?? []) as ScenarioRecord[],
          signals: (body.existing.signals ?? []) as SignalRecord[],
          validationRecords: (body.existing.validationRecords ??
            []) as ValidationRecord[],
        },
        bundle: body.bundle,
        scope,
        dryRun: body.dry_run ?? true,
      });
      return res.json(plan);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to prepare database merge plan.";
      return res.status(400).json({ error: msg });
    }
  });

  router.post("/pipeline/scenario-trajectory", (req, res) => {
    const body = req.body as { scenario?: ScenarioRecord } | null;
    if (
      !body?.scenario ||
      typeof body.scenario !== "object" ||
      !body.scenario.structured_data
    ) {
      return res.status(400).json({
        error: "Valid scenario payload with structured_data is required.",
      });
    }
    const enriched = ensureScenarioTemporalAndUncertainty(body.scenario);
    return res.json({
      uncertainty_quantification: enriched.assembled_data.uncertainty_quantification,
      trajectory: enriched.assembled_data.trajectory,
      structured_wildcards: enriched.assembled_data.structured_wildcards,
    });
  });

  router.post("/pipeline/branch-wildcard", async (req, res) => {
    const body = (req.body ?? {}) as {
      parent_scenario?: ScenarioRecord;
      wildcard_id?: string;
      wildcard_index?: number;
      existing_experiment_id?: string | null;
      peer_payloads?: ScenarioPayload[];
      signals?: SignalRecord[];
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
    };
    if (!body?.parent_scenario || !body.parent_scenario.structured_data) {
      return res
        .status(400)
        .json({ error: "parent_scenario with structured_data is required." });
    }
    try {
      const result = await branchScenarioFromWildcardStateless({
        parentScenario: body.parent_scenario,
        wildcardId: body.wildcard_id,
        wildcardIndex: body.wildcard_index,
        existingExperimentId: body.existing_experiment_id,
        peerPayloads: body.peer_payloads,
        signals: body.signals,
        useOllama: body.use_ollama,
        model: body.model,
        temperature: body.temperature,
      });
      return res.status(201).json(result);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to branch scenario from wildcard.";
      return res.status(400).json({ error: msg });
    }
  });

  router.post("/analysis/deep", (_req, res) => {
    res.status(501).json({
      error: "Not yet migrated",
      detail: "Deep novelty & evolutionary analysis pipelines are planned in OASIOS.",
    });
  });
}
