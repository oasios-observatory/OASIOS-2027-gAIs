import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { buildAnalysisSuite } from "./analysisEngine.ts";
import { evaluateDiagnosticGate } from "./diagnosticGate.ts";
import {
  resolveExperimentDefaults,
  runEvolutionPipeline,
  type BreedingMode,
  type CrossoverStrategy,
  type EvolutionObjective,
} from "./evolutionEngine.ts";
import {
  assertSafePublicUrl,
  type FeedSourceRecord,
} from "./feedConnectors.ts";
import {
  MULTI_ASI_OPTIONS,
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
} from "./multiAsiEngine.ts";
import { discoverInstalledOllamaModels } from "./ollamaClient.ts";
import { selectDefaultEvolutionParents } from "./pipelineShared.ts";
import {
  buildReportDataPayload,
  executeExperimentStateless,
  resampleBlockedEvidenceStateless,
  syncFeedsStateless,
  type LinkedSignalPreview,
} from "./pipelineStateless.ts";
import {
  clusterSignalEvents,
  detectValidatedTrendsReport,
  evaluateClassifierBenchmark,
  processRawSignal,
  reprocessSignalRecord,
} from "./signalEngine.ts";
import { store } from "./store.ts";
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
  ScorecardStatus,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import {
  planAndValidateDatabaseMerge,
  type TransferScope,
} from "./transferEngine.ts";
import { ensureScenarioTemporalAndUncertainty } from "./trajectoryEngine.ts";
import { validateScenarioWithRepair } from "./validationEngine.ts";

export function createApiRouter(): express.Router {
  store.ensureSeeded();
  const router = express.Router();

  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "oasios-observatory",
      counts: {
        experiments: store.experiments.size,
        parameter_sets: store.parameterSets.size,
        scenarios: store.scenarios.size,
        signals: store.signals.size,
      },
    });
  });

  router.get("/ollama/models", async (_req, res) => {
    const status = await discoverInstalledOllamaModels(2500);
    res.json(status);
  });

  router.get("/overview", (_req, res) => {
    const experiments = [...store.experiments.values()];
    const scenarios = [...store.scenarios.values()];
    const signals = [...store.signals.values()];

    const validatedCount = scenarios.filter((s) => s.status === "validated").length;
    const rejectedCount = scenarios.filter((s) => s.status === "rejected").length;

    const methodCounts: Record<string, number> = {
      speculative: 0,
      evidence_based: 0,
      genetic: 0,
      multi_asi: 0,
    };
    const tagCounts = new Map<string, number>();

    for (const s of scenarios) {
      methodCounts[s.generation_method] = (methodCounts[s.generation_method] ?? 0) + 1;
      for (const tag of s.assembled_data.scenario.regime_tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }

    const classificationCounts = new Map<string, number>();
    for (const sig of signals) {
      classificationCounts.set(
        sig.classification,
        (classificationCounts.get(sig.classification) ?? 0) + 1
      );
    }

    res.json({
      totals: {
        experiments: experiments.length,
        parameter_sets: store.parameterSets.size,
        scenarios: scenarios.length,
        validated_scenarios: validatedCount,
        rejected_scenarios: rejectedCount,
        signals: signals.length,
        provenance_links: store.scenarioSignals.length,
      },
      method_breakdown: methodCounts,
      regime_tag_frequency: [...tagCounts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count),
      signal_classifications: [...classificationCounts.entries()]
        .map(([classification, count]) => ({ classification, count }))
        .sort((a, b) => b.count - a.count),
      recent_experiments: experiments
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 6),
      recent_scenarios: scenarios
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 6),
    });
  });

  // Experiments
  router.get("/experiments", (_req, res) => {
    const allSignals = [...store.signals.values()];
    const items = [...store.experiments.values()]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((exp) => {
        const expScenarios = [...store.scenarios.values()].filter(
          (s) => s.experiment_id === exp.id
        );
        const expScenarioIds = new Set(expScenarios.map((s) => s.id));
        const gate =
          exp.diagnostic_gate ??
          (expScenarios.length > 0
            ? evaluateDiagnosticGate({
                scope: "batch",
                scenarios: expScenarios,
                signals: allSignals,
                parameterSetSignals: store.parameterSetSignals,
                scenarioSignals: store.scenarioSignals,
                validationResults: store.validationResults.filter((v) =>
                  expScenarioIds.has(v.scenario_id)
                ),
                persistedForAudit: true,
              })
            : null);
        return {
          ...exp,
          diagnostic_gate: gate,
          counts: {
            parameter_sets: [...store.parameterSets.values()].filter(
              (p) => p.experiment_id === exp.id
            ).length,
            scenarios_total: expScenarios.length,
            scenarios_validated: expScenarios.filter((s) => s.status === "validated")
              .length,
            scenarios_rejected: expScenarios.filter((s) => s.status === "rejected")
              .length,
          },
        };
      });
    res.json({ experiments: items });
  });

  router.post("/experiments", (req, res) => {
    const body = req.body as {
      name?: string;
      description?: string;
      generation_method?: GenerationMethod;
      random_seed?: number | null;
    };

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const defaultTimestampName = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate()
    )} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    const experimentName = body?.name?.trim() || defaultTimestampName;
    const method = body?.generation_method ?? "speculative";
    if (!["speculative", "evidence_based", "genetic", "multi_asi"].includes(method)) {
      return res.status(400).json({ error: "Invalid generation_method." });
    }

    const expDefaults = resolveExperimentDefaults();
    const created = store.createExperiment({
      name: experimentName,
      description: body?.description ?? null,
      generation_method: method,
      random_seed:
        typeof body?.random_seed === "number"
          ? Math.trunc(body.random_seed)
          : method === "multi_asi"
          ? expDefaults.default_multi_asi_seed
          : expDefaults.random_seed ?? expDefaults.default_random_seed,
    });
    return res.status(201).json({ experiment: created });
  });

  router.post("/experiments/:id/run", async (req, res) => {
    const exp = store.experiments.get(req.params.id);
    if (!exp) {
      return res.status(404).json({ error: "Experiment not found." });
    }
    const body = req.body as {
      count?: number;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      max_signals?: number | null;
      evidence_weight?: number | null;
      exclude_unverified_sources?: boolean | null;
      parent_scenario_ids?: string[];
      generations?: number;
      population_size?: number;
      offspring_count?: number;
      breeding_mode?: BreedingMode;
      crossover_strategy?: CrossoverStrategy;
      objective?: EvolutionObjective;
      mutation_rate?: number;
      mutation_strength?: number;
      auto_resample?: boolean;
    };

    const expDefaults = resolveExperimentDefaults();
    const count = Math.max(
      1,
      Math.min(20, Math.trunc(body?.count ?? expDefaults.default_count))
    );
    try {
      const result = await store.runExperiment(exp.id, {
        count,
        useOllama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        classification: body?.classification ?? null,
        min_relevance: body?.min_relevance ?? null,
        max_signals: body?.max_signals ?? null,
        evidence_weight: body?.evidence_weight ?? null,
        exclude_unverified_sources: body?.exclude_unverified_sources ?? true,
        auto_resample: Boolean(body?.auto_resample),
        parent_scenario_ids: body?.parent_scenario_ids,
        generations: body?.generations,
        population_size: body?.population_size,
        offspring_count: body?.offspring_count,
        breeding_mode: body?.breeding_mode,
        crossover_strategy: body?.crossover_strategy,
        objective: body?.objective,
        mutation_rate: body?.mutation_rate,
        mutation_strength: body?.mutation_strength,
      });
      return res.json({
        ...result,
        publication_state: result.diagnostic_gate.publication_state,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Execution failed.";
      const status =
        exp.generation_method === "genetic" && /required/i.test(msg) ? 400 : 500;
      return res.status(status).json({ error: msg });
    }
  });

  // Programmatic Diagnostic Gate Recovery Re-sampling (stateful store)
  router.post("/experiments/:id/resample", async (req, res) => {
    const exp = store.experiments.get(req.params.id);
    if (!exp) {
      return res.status(404).json({ error: "Experiment not found." });
    }
    if (exp.generation_method !== "evidence_based") {
      return res.status(400).json({
        error: "Programmatic re-sampling is only supported for evidence_based experiments.",
      });
    }
    const body = req.body as {
      count?: number;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      evidence_weight?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      exclude_unverified_sources?: boolean | null;
    };
    try {
      const result = await store.resampleBlockedEvidenceBatch(exp.id, {
        count: body?.count,
        useOllama: Boolean(body?.use_ollama),
        model: body?.model,
        temperature: body?.temperature,
        evidence_weight: body?.evidence_weight ?? null,
        classification: body?.classification ?? null,
        min_relevance: body?.min_relevance ?? null,
        exclude_unverified_sources: body?.exclude_unverified_sources ?? true,
      });
      return res.json({
        ...result,
        publication_state: result.diagnostic_gate.publication_state,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Re-sampling failed.";
      return res.status(500).json({ error: msg });
    }
  });

  router.delete("/experiments/:id", (req, res) => {
    const deleted = store.deleteExperiment(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Experiment not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  // Scenarios & Validation
  router.get("/scenarios", (req, res) => {
    const experimentId = req.query.experiment_id as string | undefined;
    const method = ((req.query.method ?? req.query.generation_method) as string | undefined);
    const status = req.query.status as string | undefined;

    let items = [...store.scenarios.values()];
    if (experimentId) items = items.filter((s) => s.experiment_id === experimentId);
    if (method) items = items.filter((s) => s.generation_method === method);
    if (status) items = items.filter((s) => s.status === status);

    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ scenarios: items });
  });

  router.get("/scenarios/:id", (req, res) => {
    const rawScenario = store.scenarios.get(req.params.id);
    if (!rawScenario) {
      return res.status(404).json({ error: "Scenario not found." });
    }
    const scenario = ensureScenarioTemporalAndUncertainty(rawScenario);
    const validationHistory = store.validationResults.filter(
      (v) => v.scenario_id === scenario.id
    );
    const linkedSignals = store.scenarioSignals
      .filter((link) => link.scenario_id === scenario.id)
      .map((link) => ({
        ...link,
        signal: store.signals.get(link.signal_id) ?? null,
      }));
    const experiment = store.experiments.get(scenario.experiment_id) ?? null;

    return res.json({
      scenario,
      experiment,
      validation_history: validationHistory,
      linked_signals: linkedSignals,
    });
  });

  router.post("/scenarios/:id/audit", (req, res) => {
    const scenario = store.scenarios.get(req.params.id);
    if (!scenario) {
      return res.status(404).json({ error: "Scenario not found." });
    }
    const peerPayloads = [...store.scenarios.values()]
      .filter((s) => s.id !== scenario.id && s.experiment_id === scenario.experiment_id)
      .map((s) => s.assembled_data.scenario);
    const audit = validateScenarioWithRepair(
      scenario.assembled_data.scenario,
      scenario.structured_data,
      { peerPayloads, randomSeed: scenario.random_seed }
    );
    return res.json({
      scenario_id: scenario.id,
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

  router.post("/scenarios/validate", (req, res) => {
    const body = req.body as {
      payload?: ScenarioPayload;
      scenario_id?: string;
      peer_payloads?: ScenarioPayload[];
    };
    if (!body?.payload) {
      return res.status(400).json({ error: "payload is required." });
    }
    const refScenario = body.scenario_id
      ? store.scenarios.get(body.scenario_id)
      : [...store.scenarios.values()][0];
    if (!refScenario) {
      return res.status(400).json({ error: "Reference parameters not available." });
    }

    const result = validateScenarioWithRepair(
      body.payload,
      refScenario.structured_data,
      {
        peerPayloads: Array.isArray(body.peer_payloads) ? body.peer_payloads : undefined,
        randomSeed: refScenario.random_seed,
      }
    );
    return res.json(result);
  });

  // Signals
  router.get("/signals", (req, res) => {
    const classification = req.query.classification as string | undefined;
    const clusteredAll = clusterSignalEvents(
      [...store.signals.values()].map((s) =>
        s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
      )
    );
    let items = clusteredAll.annotatedSignals;
    if (classification && classification !== "all") {
      items = items.filter((s) => s.classification === classification);
    }
    items.sort((a, b) => b.relevance_score - a.relevance_score);
    const { trends, validation } = detectValidatedTrendsReport(items, 2, 12);
    const totalTrendMentionSharePct =
      Math.round(
        trends.reduce((acc, t) => acc + Number(t.share ?? 0) * 100, 0) * 10
      ) / 10;
    res.json({
      signals: items,
      event_clustering: clusteredAll.summary,
      trends,
      trend_validation: {
        ...validation,
        is_overlapping: true,
        total_mention_share_pct: totalTrendMentionSharePct,
        overlap_note: `Multi-label thematic matching: individual signals frequently match multiple ontology themes, so share column sums to ${totalTrendMentionSharePct}% (>100%).`,
      },
      classifier_benchmark: evaluateClassifierBenchmark(),
    });
  });

  router.post("/signals/ingest", (req, res) => {
    const body = req.body as {
      title?: string;
      content?: string;
      source_name?: string;
      source_url?: string;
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
          return res.status(400).json({ error: "source_url must use http:// or https://." });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: "Invalid source_url." });
      }
    }

    const result = store.ingestSignal({
      title: body.title,
      content: body.content,
      source_name: body.source_name,
      source_url: cleanUrl,
      signal_type: body.signal_type,
    });
    return res.status(result.duplicate ? 200 : 201).json(result);
  });

  // Live Signal Feeds
  router.get("/signals/feeds", (_req, res) => {
    res.json({ feeds: [...store.feeds.values()] });
  });

  router.post("/signals/feeds", async (req, res) => {
    const body = req.body as {
      name?: string;
      url?: string;
      description?: string;
      sync_now?: boolean;
    };
    if (!body?.name?.trim() || !body?.url?.trim()) {
      return res.status(400).json({ error: "Feed name and URL are required." });
    }
    try {
      const feed = await store.addCustomFeed({
        name: body.name,
        url: body.url,
        description: body.description,
      });
      if (body.sync_now !== false) {
        const sync = await store.syncFeed(feed.id, { limit: 6 });
        return res.status(201).json({ feed: sync.feed, sync });
      }
      return res.status(201).json({ feed });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to register feed.";
      return res.status(400).json({ error: msg });
    }
  });

  router.patch("/signals/feeds/:id", (req, res) => {
    const feed = store.feeds.get(req.params.id);
    if (!feed) {
      return res.status(404).json({ error: "Feed not found." });
    }
    const body = req.body as { enabled?: boolean };
    if (typeof body?.enabled === "boolean") {
      store.setFeedEnabled(feed.id, body.enabled);
    }
    return res.json({ feed });
  });

  router.delete("/signals/feeds/:id", (req, res) => {
    const feed = store.feeds.get(req.params.id);
    if (!feed) {
      return res.status(404).json({ error: "Feed not found." });
    }
    if (feed.builtin) {
      return res.status(400).json({ error: "Built-in feeds cannot be deleted; disable instead." });
    }
    store.deleteCustomFeed(feed.id);
    return res.json({ deleted: true, id: feed.id });
  });

  router.post("/signals/feeds/sync", async (req, res) => {
    const body = req.body as {
      feed_id?: string;
      limit?: number;
      arxiv_query?: string;
    };
    const limit = Math.max(1, Math.min(20, Math.trunc(body?.limit ?? 6)));
    const arxivQuery = body?.arxiv_query?.trim() || undefined;

    if (body?.feed_id) {
      const feed = store.feeds.get(body.feed_id);
      if (!feed) {
        return res.status(404).json({ error: "Feed not found." });
      }
      try {
        const out = await store.syncFeed(feed.id, { limit, arxivQuery });
        return res.json({
          mode: "single",
          total_ingested: out.ingested,
          total_duplicates: out.duplicates,
          results: [
            {
              feed_id: out.feed.id,
              name: out.feed.name,
              status: "ok",
              fetched: out.fetched,
              ingested: out.ingested,
              duplicates: out.duplicates,
              error: null,
            },
          ],
          feeds: [...store.feeds.values()],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Feed sync failed.";
        return res.status(502).json({
          error: msg,
          feeds: [...store.feeds.values()],
        });
      }
    }

    const summary = await store.syncEnabledFeeds({ limit, arxivQuery });
    return res.json({
      mode: "all",
      ...summary,
      feeds: [...store.feeds.values()],
    });
  });

  // Reports & Schemas
  router.get("/reports", (_req, res) => {
    res.json({ reports: store.getCalibrationReports() });
  });

  router.get("/schemas", (_req, res) => {
    const readSchema = (name: string) => {
      const p = path.resolve(process.cwd(), "config", "schemas", name);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, unknown>;
    };
    res.json({
      parameter_schema: readSchema("parameter_schema.json"),
      scenario_schema: readSchema("scenario_schema.json"),
    });
  });

  // Comparative summary (real aggregation across experiments)
  router.get("/analysis/comparative", (_req, res) => {
    const scenarios = [...store.scenarios.values()];
    const byMethod: Record<
      string,
      {
        count: number;
        avg_horizon: number;
        avg_decisiveness: number;
        avg_productivity: number;
        avg_alignment_maturity: number;
        distinct_regimes: number;
      }
    > = {};

    for (const method of ["speculative", "evidence_based", "genetic", "multi_asi"] as const) {
      const group = scenarios.filter((s) => s.generation_method === method);
      const count = group.length;
      if (count === 0) {
        byMethod[method] = {
          count: 0,
          avg_horizon: 0,
          avg_decisiveness: 0,
          avg_productivity: 0,
          avg_alignment_maturity: 0,
          distinct_regimes: 0,
        };
        continue;
      }
      const regimes = new Set(
        group.map((s) => s.assembled_data.scenario.regime_tags.join("|"))
      );
      byMethod[method] = {
        count,
        avg_horizon:
          Math.round(
            (group.reduce(
              (acc, s) => acc + s.structured_data.ai_capability_progression.horizon_years,
              0
            ) /
              count) *
              10
          ) / 10,
        avg_decisiveness:
          Math.round(
            (group.reduce(
              (acc, s) => acc + s.structured_data.asi_emergence.strategic_decisiveness,
              0
            ) /
              count) *
              1000
          ) / 1000,
        avg_productivity:
          Math.round(
            (group.reduce(
              (acc, s) =>
                acc + s.structured_data.economic_transformation.productivity_multiplier,
              0
            ) /
              count) *
              100
          ) / 100,
        avg_alignment_maturity:
          Math.round(
            (group.reduce(
              (acc, s) => acc + s.structured_data.alignment_and_control.alignment_maturity,
              0
            ) /
              count) *
              1000
          ) / 1000,
        distinct_regimes: regimes.size,
      };
    }

    res.json({ by_method: byMethod });
  });

  // Quantitative Empirical Panel Observations
  router.get("/empirical/observations", (_req, res) => {
    const items = [...store.quantitativeObservations].sort((a, b) =>
      b.observed_date.localeCompare(a.observed_date)
    );
    res.json({ observations: items });
  });

  router.post("/empirical/observations", (req, res) => {
    const body = req.body as {
      indicator_id?: string;
      observed_date?: string;
      value?: number;
      unit?: string;
      source_name?: string;
      source_url?: string | null;
      note?: string | null;
    };
    const allowedIndicators = new Set([
      "ind_compute_elasticity",
      "ind_alignment_eval_pass",
      "ind_cognitive_labor_displacement",
      "ind_compute_metering_verification",
    ]);
    if (!body?.indicator_id || !allowedIndicators.has(body.indicator_id)) {
      return res.status(400).json({ error: "Invalid or missing indicator_id." });
    }
    if (!body.observed_date || !/^\d{4}-\d{2}-\d{2}/.test(body.observed_date.trim())) {
      return res.status(400).json({ error: "observed_date must be YYYY-MM-DD." });
    }
    if (typeof body.value !== "number" || !Number.isFinite(body.value)) {
      return res.status(400).json({ error: "value must be a finite number." });
    }
    if (!body.source_name?.trim()) {
      return res.status(400).json({ error: "source_name is required." });
    }
    let cleanUrl: string | null = null;
    if (body.source_url && body.source_url.trim()) {
      try {
        const parsed = new URL(body.source_url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return res.status(400).json({ error: "source_url must use http:// or https://." });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: "Invalid source_url." });
      }
    }
    const created = store.addQuantitativeObservation({
      indicator_id: body.indicator_id,
      observed_date: body.observed_date,
      value: body.value,
      unit: body.unit?.trim() || "units",
      source_name: body.source_name,
      source_url: cleanUrl,
      note: body.note ?? null,
    });
    return res.status(201).json({ observation: created });
  });

  router.delete("/empirical/observations/:id", (req, res) => {
    const deleted = store.deleteQuantitativeObservation(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Observation not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  // External Validity Foresight Scorecards
  router.get("/validity/scorecards", (_req, res) => {
    const items = [...store.foresightScorecards.values()].sort((a, b) =>
      b.issued_date.localeCompare(a.issued_date)
    );
    res.json({ scorecards: items });
  });

  router.post("/validity/scorecards", (req, res) => {
    const body = req.body as {
      question?: string;
      domain?: string;
      issued_date?: string;
      target_date?: string;
      forecast_prob?: number;
    };
    if (!body?.question?.trim() || body.question.trim().length < 10) {
      return res.status(400).json({ error: "question must be at least 10 characters." });
    }
    if (!body.target_date || !/^\d{4}-\d{2}-\d{2}/.test(body.target_date.trim())) {
      return res.status(400).json({ error: "target_date must be YYYY-MM-DD." });
    }
    if (
      typeof body.forecast_prob !== "number" ||
      !Number.isFinite(body.forecast_prob) ||
      body.forecast_prob < 0.01 ||
      body.forecast_prob > 0.99
    ) {
      return res.status(400).json({ error: "forecast_prob must be between 0.01 and 0.99." });
    }
    const created = store.addForesightScorecard({
      question: body.question,
      domain: body.domain || "alignment",
      issued_date: body.issued_date,
      target_date: body.target_date,
      forecast_prob: body.forecast_prob,
    });
    return res.status(201).json({ scorecard: created });
  });

  router.patch("/validity/scorecards/:id", (req, res) => {
    const body = req.body as { status?: ScorecardStatus; resolution_note?: string | null };
    const allowed: ScorecardStatus[] = ["open", "resolved_yes", "resolved_no", "ambiguous"];
    if (!body?.status || !allowed.includes(body.status)) {
      return res.status(400).json({ error: "Invalid scorecard status." });
    }
    const updated = store.updateForesightScorecard(req.params.id, {
      status: body.status,
      resolution_note: body.resolution_note,
    });
    if (!updated) {
      return res.status(404).json({ error: "Scorecard not found." });
    }
    return res.json({ scorecard: updated });
  });

  router.delete("/validity/scorecards/:id", (req, res) => {
    const deleted = store.deleteForesightScorecard(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Scorecard not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  // Full multi-type analytics & visualization suite
  router.get("/analysis/suite", (_req, res) => {
    const suite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()].sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      ),
      signals: [...store.signals.values()].sort(
        (a, b) => b.relevance_score - a.relevance_score
      ),
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    res.json(suite);
  });

  // Comprehensive Report Data Aggregation for PDF Report Generator
  router.get("/report-data", (_req, res) => {
    const payload = buildReportDataPayload({
      experiments: [...store.experiments.values()],
      parameterSetsCount: store.parameterSets.size,
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      validationResults: [...store.validationResults],
      scenarioSignals: [...store.scenarioSignals],
      parameterSetSignals: [...store.parameterSetSignals],
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    res.json(payload);
  });

  // Stateless Compute Pipeline Endpoints (for durable Firestore client persistence)
  router.get("/pipeline/bootstrap-defaults", (_req, res) => {
    const experiments = [...store.experiments.values()];
    const parameterSets = [...store.parameterSets.values()];
    const signals = [...store.signals.values()].map((s) =>
      s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
    );
    const feeds = [...store.feeds.values()];
    const validationRecords = [...store.validationResults];

    const paramWeights = new Map<string, number>();
    for (const psl of store.parameterSetSignals) {
      paramWeights.set(`${psl.parameter_set_id}:${psl.signal_id}`, psl.influence_weight);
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
    };

    const method = body?.generation_method ?? "speculative";
    if (!["speculative", "evidence_based", "genetic", "multi_asi"].includes(method)) {
      return res.status(400).json({ error: "Invalid generation_method." });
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
      const result = await executeExperimentStateless({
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
      });
      let resampledRecovery = null;
      if (
        body?.auto_resample &&
        method === "evidence_based" &&
        result.diagnostic_gate.publication_state === "blocked"
      ) {
        resampledRecovery = await resampleBlockedEvidenceStateless({
          source_experiment_id: result.experiment.id,
          source_experiment_name: result.experiment.name,
          description: result.experiment.description,
          random_seed: result.experiment.random_seed,
          count: resolvedCount,
          signals: Array.isArray(body.signals) ? body.signals : [],
          use_ollama: Boolean(body.use_ollama),
          model: body.model,
          temperature: body.temperature,
          classification: body.classification ?? null,
          min_relevance: body.min_relevance ?? null,
          max_signals: body.max_signals ?? null,
          evidence_weight: body.evidence_weight ?? null,
          exclude_unverified_sources: body.exclude_unverified_sources ?? true,
          previous_publication_state: result.diagnostic_gate.publication_state,
        });
      }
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
    };
    if (!Array.isArray(body?.signals) || body.signals.length === 0) {
      return res.status(400).json({
        error: "signals array is required to perform evidence re-sampling.",
      });
    }
    try {
      const result = await resampleBlockedEvidenceStateless({
        source_experiment_id: body.source_experiment_id ?? null,
        source_experiment_name: body.source_experiment_name ?? null,
        description: body.description ?? null,
        random_seed: body.random_seed ?? 200,
        count: body.count,
        signals: body.signals,
        use_ollama: Boolean(body.use_ollama),
        model: body.model,
        temperature: body.temperature,
        classification: body.classification ?? null,
        min_relevance: body.min_relevance ?? null,
        max_signals: body.max_signals ?? null,
        evidence_weight: body.evidence_weight ?? null,
        exclude_unverified_sources: body.exclude_unverified_sources ?? true,
        previous_publication_state: body.previous_publication_state ?? "blocked",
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
          return res.status(400).json({ error: "source_url must use http:// or https://." });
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
      sync_now?: boolean;
      limit?: number;
    };
    if (!body?.name?.trim() || !body?.url?.trim()) {
      return res.status(400).json({ error: "Feed name and URL are required." });
    }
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
        category: "Custom Feeds",
        kind: "rss_atom",
        source_slug: slug,
        url: safeUrl.toString(),
        description: body.description?.trim() || `Custom RSS/Atom feed (${safeUrl.hostname})`,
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
      return res.status(400).json({ error: "payload and structured_data are required." });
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

  router.post("/pipeline/analysis-suite", (req, res) => {
    const body = req.body as {
      experiments?: ExperimentRecord[];
      scenarios?: Array<ScenarioRecord & { linked_signals?: LinkedSignalPreview[] }>;
      signals?: SignalRecord[];
      validationRecords?: ValidationRecord[];
      parameterSets?: ParameterSetRecord[];
      quantitativeObservations?: QuantitativeObservation[];
      foresightScorecards?: ForesightScorecard[];
    };

    const experiments = Array.isArray(body?.experiments) ? body.experiments : [];
    const scenarios = (Array.isArray(body?.scenarios) ? body.scenarios : []).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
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

    const suite = buildAnalysisSuite({
      experiments,
      scenarios,
      signals,
      parameterSetSignals: [],
      scenarioSignals: [],
      validationResults: validationRecords,
      calibrationReports,
      quantitativeObservations,
      foresightScorecards,
    });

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
        avg_horizon: suite.scenario_analysis.method_summary.evidence_based.avg_horizon,
        avg_decisiveness:
          suite.scenario_analysis.method_summary.evidence_based.avg_decisiveness,
        avg_productivity:
          suite.scenario_analysis.method_summary.evidence_based.avg_productivity,
        avg_alignment_maturity:
          suite.scenario_analysis.method_summary.evidence_based.avg_alignment_maturity,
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
    };

    const payload = buildReportDataPayload({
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
    });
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
    };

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
    };

    const allScenarios = [...store.scenarios.values()];
    const breedingMode: BreedingMode =
      body?.breeding_mode ?? "crossover_and_mutation";

    let parents: ScenarioRecord[] = [];
    if (Array.isArray(body?.parent_scenario_ids) && body.parent_scenario_ids.length > 0) {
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
    };

    const hasRoster = Array.isArray(body?.asi_instances) && body.asi_instances.length >= 2;
    const hasSources =
      Array.isArray(body?.source_scenarios) && body.source_scenarios.length >= 2;
    if (!hasRoster && !hasSources && !body?.preset_id) {
      return res.status(400).json({
        error:
          "Provide at least 2 ASI instances, 2 source scenarios, or a preset_id.",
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
        err instanceof Error ? err.message : "Multi-ASI pipeline execution failed.";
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
    };

    const sourceScenarios = Array.isArray(body?.source_scenario_ids)
      ? body.source_scenario_ids
          .map((id) => store.scenarios.get(id))
          .filter((s): s is ScenarioRecord => Boolean(s))
          .sort((a, b) => a.id.localeCompare(b.id))
      : [];

    const hasRoster = Array.isArray(body?.asi_instances) && body.asi_instances.length >= 2;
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
        err instanceof Error ? err.message : "Multi-ASI pipeline execution failed.";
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
    const rawScope = body?.scope ?? (typeof req.query.scope === "string" ? req.query.scope : undefined);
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
          experiments: (body.existing.experiments ?? []) as typeof store.experiments extends Map<string, infer T> ? T[] : never,
          parameterSets: (body.existing.parameterSets ?? []) as typeof store.parameterSets extends Map<string, infer T> ? T[] : never,
          scenarios: (body.existing.scenarios ?? []) as typeof store.scenarios extends Map<string, infer T> ? T[] : never,
          signals: (body.existing.signals ?? []) as typeof store.signals extends Map<string, infer T> ? T[] : never,
          validationRecords: (body.existing.validationRecords ?? []) as typeof store.validationResults,
        },
        bundle: body.bundle,
        scope,
        dryRun: body.dry_run ?? true,
      });
      return res.json(plan);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to prepare database merge plan.";
      return res.status(400).json({ error: msg });
    }
  });

  router.post("/pipeline/scenario-trajectory", (req, res) => {
    const body = req.body as { scenario?: ScenarioRecord } | null;
    if (!body?.scenario || typeof body.scenario !== "object" || !body.scenario.structured_data) {
      return res.status(400).json({ error: "Valid scenario payload with structured_data is required." });
    }
    const enriched = ensureScenarioTemporalAndUncertainty(body.scenario);
    return res.json({
      uncertainty_quantification: enriched.assembled_data.uncertainty_quantification,
      trajectory: enriched.assembled_data.trajectory,
    });
  });

  router.post("/analysis/deep", (_req, res) => {
    res.status(501).json({
      error: "Not yet migrated",
      detail: "Deep novelty & evolutionary analysis pipelines are planned in OASIOS.",
    });
  });

  return router;
}
