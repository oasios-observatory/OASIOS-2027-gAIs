import { experimentManifest } from "../../src/utils/researchIntegrity.ts";
import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../../src/constants/version.ts";
import type express from "express";
import {
  ControlledValidationError,
  generateControlledScenarioStateless,
  interpolateControlledScenariosStateless,
  runOneFactorLadderStateless,
  validateControlledParameters,
} from "../controlledEngine.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { PARAMETER_IMPACT_MAP } from "../parameterImpactMap.ts";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import {
  resolveExperimentDefaults,
  type BreedingMode,
  type CrossoverStrategy,
  type EvolutionObjective,
} from "../evolutionEngine.ts";
import { discoverInstalledOllamaModels } from "../ollamaClient.ts";
import { store } from "../store.ts";
import { ensureScenarioTemporalAndUncertainty } from "../trajectoryEngine.ts";
import type {
  ControlledConfigurationMode,
  ControlledExperimentalRole,
  GenerationMethod,
  ParameterConfig,
  ScenarioPayload,
} from "../types.ts";
import { validateScenarioWithRepair } from "../validationEngine.ts";
import type { OntologyVersion } from "../emergenceOntologyV2Engine.ts";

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

export function registerExperimentsAndScenariosRoutes(
  router: express.Router
): void {
  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "oasios-observatory",
      revision: APP_REVISION,
      engine_version: ENGINE_COMPAT_VERSION,
      counts: {
        experiments: store.experiments.size,
        parameter_sets: store.parameterSets.size,
        scenarios: store.scenarios.size,
        signals: store.signals.size,
      },
      runtime: {
        ephemeral: Boolean(process.env.K_SERVICE),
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
      controlled: 0,
    };
    const tagCounts = new Map<string, number>();

    for (const s of scenarios) {
      methodCounts[s.generation_method] =
        (methodCounts[s.generation_method] ?? 0) + 1;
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
            scenarios_validated: expScenarios.filter(
              (s) => s.status === "validated"
            ).length,
            scenarios_rejected: expScenarios.filter(
              (s) => s.status === "rejected"
            ).length,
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

    const method = body?.generation_method ?? "speculative";
    if (!["speculative", "evidence_based", "genetic", "multi_asi", "controlled"].includes(method)) {
      return res.status(400).json({ error: "Invalid generation_method." });
    }

    const expDefaults = resolveExperimentDefaults();
    const resolvedSeed =
      typeof body?.random_seed === "number"
        ? Math.trunc(body.random_seed)
        : method === "multi_asi"
          ? expDefaults.default_multi_asi_seed
          : expDefaults.random_seed ?? expDefaults.default_random_seed;

    const methodLabels: Record<GenerationMethod, string> = {
      speculative: "Speculative",
      evidence_based: "Evidence-Based",
      genetic: "Genetic",
      multi_asi: "Multi-ASI",
      controlled: "Controlled",
    };
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const shortStamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate()
    )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const experimentName =
      body?.name?.trim() || `${methodLabels[method]} Batch · Seed ${resolvedSeed} · ${shortStamp}`;

    const created = store.createExperiment({
      name: experimentName,
      description: body?.description ?? null,
      generation_method: method,
      random_seed: resolvedSeed,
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
      allow_template_fallback?: boolean;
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
      ontology_version?: OntologyVersion;
    };

    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    const expDefaults = resolveExperimentDefaults();
    const count = Math.max(
      1,
      Math.min(20, Math.trunc(body?.count ?? expDefaults.default_count))
    );
    try {
      const result = await store.runExperiment(exp.id, {
        count,
        useOllama: Boolean(body?.use_ollama),
        allowTemplateFallback:
          typeof body?.allow_template_fallback === "boolean"
            ? body.allow_template_fallback
            : undefined,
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
        ontologyVersion: parsedOnto.value,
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
      ontology_version?: OntologyVersion;
    };
    const parsedOnto = parseOntologyVersion(body?.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }
    try {
      const result = await store.resampleBlockedEvidenceBatch(exp.id, {
        count: body?.count,
        useOllama: body?.use_ollama,
        model: body?.model,
        temperature: body?.temperature,
        evidence_weight: body?.evidence_weight ?? null,
        classification: body?.classification ?? null,
        min_relevance: body?.min_relevance ?? null,
        exclude_unverified_sources: body?.exclude_unverified_sources ?? true,
        ontologyVersion:
          body?.ontology_version !== undefined ? parsedOnto.value : undefined,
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

  router.get("/experiments/:id/manifest", (req, res) => {
    const exp = store.experiments.get(req.params.id);
    if (!exp) return res.status(404).json({ error: "Experiment not found." });
    const rows = [...store.scenarios.values()].filter(s => s.experiment_id === exp.id);
    const ids = new Set(rows.map(s => s.id));
    const manifest = experimentManifest(
      exp, rows, [...store.parameterSets.values()], store.validationResults
    );
    manifest.inventory.expected_scenarios = rows.length;
    return res.attachment("oasios-manifest-" + encodeURIComponent(exp.id) + ".json").json({
      ...manifest,
      scenario_signal_links: store.scenarioSignals.filter(link => ids.has(link.scenario_id)),
    });
  });

  router.delete("/experiments/:id", (req, res) => {
    const deleted = store.deleteExperiment(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Experiment not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  router.get("/storage/info", (_req, res) => {
    res.json(store.getStorageInfo());
  });

  // Scenarios & Validation
  router.get("/scenarios", (req, res) => {
    const experimentId = req.query.experiment_id as string | undefined;
    const method = (req.query.method ??
      req.query.generation_method) as string | undefined;
    const status = req.query.status as string | undefined;
    const summaryOnly = req.query.summary === "true" || req.query.summary === "1";

    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(1000, Math.trunc(rawLimit)) : null;
    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const offset =
      Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.trunc(rawOffset) : 0;

    let items = [...store.scenarios.values()];
    if (experimentId) items = items.filter((s) => s.experiment_id === experimentId);
    if (method) items = items.filter((s) => s.generation_method === method);
    if (status) items = items.filter((s) => s.status === status);

    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const total = items.length;
    const paged =
      limit !== null ? items.slice(offset, offset + limit) : offset > 0 ? items.slice(offset) : items;

    if (summaryOnly) {
      res.json({
        scenarios: paged.map((s) => ({
          id: s.id,
          experiment_id: s.experiment_id,
          parameter_set_id: s.parameter_set_id,
          title: s.title,
          generation_method: s.generation_method,
          status: s.status,
          random_seed: s.random_seed,
          created_at: s.created_at,
          updated_at: s.updated_at,
          regime_tags: s.assembled_data?.scenario?.regime_tags ?? [],
        })),
        pagination: {
          total,
          returned: paged.length,
          limit,
          offset,
          has_more: offset + paged.length < total,
        },
      });
      return;
    }

    res.json({
      scenarios: paged,
      pagination: {
        total,
        returned: paged.length,
        limit,
        offset,
        has_more: offset + paged.length < total,
      },
    });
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

  router.post("/scenarios/:id/branch-wildcard", async (req, res) => {
    const body = (req.body ?? {}) as {
      wildcard_id?: string;
      wildcard_index?: number;
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
    };
    try {
      const result = await store.branchScenarioFromWildcard(req.params.id, {
        wildcard_id: body.wildcard_id,
        wildcard_index: body.wildcard_index,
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
      const code = /not found/i.test(msg) ? 404 : 400;
      return res.status(code).json({ error: msg });
    }
  });

  router.post("/scenarios/:id/repair-entity-names", async (req, res) => {
    const body = (req.body ?? {}) as {
      role_overrides?: Record<string, string>;
      target_names?: string[];
    };
    try {
      const result = await store.repairScenarioEntityNames(req.params.id, {
        roleOverrides:
          body.role_overrides && typeof body.role_overrides === "object"
            ? body.role_overrides
            : undefined,
        targetNames: Array.isArray(body.target_names)
          ? body.target_names.filter((n): n is string => typeof n === "string")
          : undefined,
      });
      return res.status(result.repaired ? 201 : 200).json(result);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to repair invented entity names.";
      const code = /not found/i.test(msg) ? 404 : 400;
      return res.status(code).json({ error: msg });
    }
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

  // Researcher-Controlled Scenarios API
  router.get("/controlled/presets", (_req, res) => {
    return res.json({
      presets: CONTROLLED_PRESETS,
      parameter_impact_map: PARAMETER_IMPACT_MAP,
    });
  });

  router.post("/controlled/validate", (req, res) => {
    const body = (req.body ?? {}) as { parameters?: unknown };
    if (!body || body.parameters === undefined) {
      return res.status(400).json({ error: "parameters object is required." });
    }
    const result = validateControlledParameters(body.parameters);
    return res.json(result);
  });

  router.post("/controlled/generate", async (req, res) => {
    const body = (req.body ?? {}) as {
      experiment_name?: string;
      title_hint?: string | null;
      configuration_mode?: ControlledConfigurationMode;
      preset_id?: string | null;
      cloned_from_scenario_id?: string | null;
      experimental_role?: ControlledExperimentalRole;
      parameters?: ParameterConfig;
      parameters_locked?: boolean;
      apply_auto_repair?: boolean;
      use_ollama?: boolean;
      ollama_model?: string | null;
      temperature?: number | null;
      random_seed?: number | null;
      persist?: boolean;
      ontology_version?: OntologyVersion;
    };

    if (!body || !body.parameters || typeof body.parameters !== "object") {
      return res.status(400).json({ error: "parameters object is required." });
    }

    const parsedOnto = parseOntologyVersion(body.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    try {
      const output = await generateControlledScenarioStateless({
        experiment_name: body.experiment_name,
        title_hint: body.title_hint,
        configuration_mode: body.configuration_mode ?? "manual",
        preset_id: body.preset_id ?? null,
        cloned_from_scenario_id: body.cloned_from_scenario_id ?? null,
        experimental_role: body.experimental_role,
        parameters: body.parameters,
        parameters_locked: body.parameters_locked ?? true,
        apply_auto_repair: Boolean(body.apply_auto_repair),
        use_ollama: Boolean(body.use_ollama),
        ollama_model: body.ollama_model ?? null,
        temperature: body.temperature ?? null,
        random_seed: body.random_seed ?? null,
        signals: [...store.signals.values()],
        ontology_version: parsedOnto.value,
      });

      if (body.persist !== false) {
        store.persistControlledBundle({
          experiment: output.experiment,
          parameterSets: [output.parameterSet],
          scenarios: [output.scenario],
          validationRecords: output.validationRecords,
        });
      }

      return res.status(201).json(output);
    } catch (err) {
      if (err instanceof ControlledValidationError) {
        return res.status(400).json({
          error: err.message,
          conflicts: err.conflicts,
          schema_issues: err.schema_issues,
          cross_field_issues: err.cross_field_issues,
          repaired_parameters: err.repaired_parameters,
          diff: err.diff,
        });
      }
      const msg = err instanceof Error ? err.message : "Failed to generate controlled scenario.";
      return res.status(500).json({ error: msg });
    }
  });

  router.post("/controlled/interpolate", async (req, res) => {
    const body = (req.body ?? {}) as {
      anchor_a_parameters?: ParameterConfig;
      anchor_b_parameters?: ParameterConfig;
      anchor_a_id?: string | null;
      anchor_b_id?: string | null;
      anchor_a_label?: string | null;
      anchor_b_label?: string | null;
      steps?: number;
      categorical_switch_at?: number;
      apply_auto_repair?: boolean;
      experiment_name?: string;
      random_seed?: number | null;
      persist?: boolean;
      ontology_version?: OntologyVersion;
    };

    if (!body?.anchor_a_parameters || !body?.anchor_b_parameters) {
      return res.status(400).json({
        error: "anchor_a_parameters and anchor_b_parameters are required.",
      });
    }

    const parsedOnto = parseOntologyVersion(body.ontology_version);
    if (!parsedOnto.ok) {
      return res.status(400).json({ error: parsedOnto.error });
    }

    try {
      const output = await interpolateControlledScenariosStateless({
        anchor_a_parameters: body.anchor_a_parameters,
        anchor_b_parameters: body.anchor_b_parameters,
        anchor_a_id: body.anchor_a_id ?? null,
        anchor_b_id: body.anchor_b_id ?? null,
        anchor_a_label: body.anchor_a_label ?? null,
        anchor_b_label: body.anchor_b_label ?? null,
        steps: body.steps,
        categorical_switch_at: body.categorical_switch_at,
        apply_auto_repair: Boolean(body.apply_auto_repair),
        experiment_name: body.experiment_name,
        random_seed: body.random_seed ?? null,
        signals: [...store.signals.values()],
        ontology_version: parsedOnto.value,
      });

      if (body.persist !== false) {
        store.persistControlledBundle({
          experiment: output.experiment,
          parameterSets: output.parameterSets,
          scenarios: output.scenarios,
          validationRecords: output.validationRecords,
        });
      }

      return res.status(201).json(output);
    } catch (err) {
      if (err instanceof ControlledValidationError) {
        return res.status(400).json({
          error: err.message,
          conflicts: err.conflicts,
          schema_issues: err.schema_issues,
          cross_field_issues: err.cross_field_issues,
          repaired_parameters: err.repaired_parameters,
          diff: err.diff,
        });
      }
      const msg = err instanceof Error ? err.message : "Failed to interpolate controlled scenarios.";
      return res.status(500).json({ error: msg });
    }
  });

  router.post("/controlled/ladder", (req, res) => {
    const body = (req.body ?? {}) as {
      base_parameters?: ParameterConfig;
      parameter_path?: string;
      steps?: number;
      apply_auto_repair?: boolean;
    };

    if (!body?.base_parameters || !body?.parameter_path) {
      return res.status(400).json({
        error: "base_parameters and parameter_path are required.",
      });
    }

    try {
      const output = runOneFactorLadderStateless({
        base_parameters: body.base_parameters,
        parameter_path: body.parameter_path,
        steps: body.steps,
        apply_auto_repair: Boolean(body.apply_auto_repair),
      });
      return res.json(output);
    } catch (err) {
      if (err instanceof ControlledValidationError) {
        return res.status(400).json({
          error: err.message,
          conflicts: err.conflicts,
          schema_issues: err.schema_issues,
          cross_field_issues: err.cross_field_issues,
          repaired_parameters: err.repaired_parameters,
          diff: err.diff,
        });
      }
      const msg = err instanceof Error ? err.message : "Failed to run one-factor ladder.";
      return res.status(500).json({ error: msg });
    }
  });
}
