import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  assertSafePublicUrl,
  createBuiltinFeedCatalog,
  fetchFeedItems,
  type FeedSourceRecord,
  type RawFeedItem,
} from "./feedConnectors.ts";
import {
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
} from "./multiAsiEngine.ts";
import {
  generateEvidenceParameters,
  generateSpeculativeParameters,
} from "./parameterEngine.ts";
import {
  generateNarrativeWithOptionalOllama,
  synthesizeScenarioPayload,
} from "./scenarioEngine.ts";
import { processRawSignal, reprocessSignalRecord } from "./signalEngine.ts";
import type {
  ExperimentRecord,
  ForesightScorecard,
  GenerationMethod,
  ParameterSetRecord,
  ParameterSetSignalLink,
  QuantitativeObservation,
  ScenarioRecord,
  ScenarioSignalLink,
  ScorecardStatus,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import { validateScenarioWithRepair } from "./validationEngine.ts";

interface PersistedStoreSnapshot {
  version: number;
  saved_at: string;
  experiments: ExperimentRecord[];
  parameterSets: ParameterSetRecord[];
  signals: SignalRecord[];
  feeds: FeedSourceRecord[];
  parameterSetSignals: ParameterSetSignalLink[];
  scenarios: ScenarioRecord[];
  scenarioSignals: ScenarioSignalLink[];
  validationResults: ValidationRecord[];
  quantitativeObservations?: QuantitativeObservation[];
  foresightScorecards?: ForesightScorecard[];
}

const STORE_FILE_PATH = path.resolve(
  process.cwd(),
  "data",
  "processed",
  "oasios_store.json"
);

class OasiosStore {
  readonly experiments = new Map<string, ExperimentRecord>();
  readonly parameterSets = new Map<string, ParameterSetRecord>();
  readonly signals = new Map<string, SignalRecord>();
  readonly feeds = new Map<string, FeedSourceRecord>();
  readonly parameterSetSignals: ParameterSetSignalLink[] = [];
  readonly scenarios = new Map<string, ScenarioRecord>();
  readonly scenarioSignals: ScenarioSignalLink[] = [];
  readonly validationResults: ValidationRecord[] = [];
  readonly quantitativeObservations: QuantitativeObservation[] = [];
  readonly foresightScorecards = new Map<string, ForesightScorecard>();
  private seeded = false;
  private multiAsiBaselineDone = false;

  ensureSeeded(): void {
    if (this.seeded) return;
    this.seeded = true;
    const loaded = this.loadFromDisk();
    if (!loaded) {
      this.seedInitialData();
      this.saveToDisk();
    } else {
      // Ensure any newly added built-in feeds are registered alongside persisted feeds
      for (const feed of createBuiltinFeedCatalog()) {
        if (!this.feeds.has(feed.id)) {
          this.feeds.set(feed.id, feed);
        }
      }
      setTimeout(() => {
        void this.syncEnabledFeeds({ limit: 2 }).catch(() => undefined);
      }, 300);
    }
    void this.ensureMultiAsiBaseline();
  }

  async ensureMultiAsiBaseline(): Promise<void> {
    if (this.multiAsiBaselineDone) return;
    this.multiAsiBaselineDone = true;
    const hasMultiAsi = [...this.scenarios.values()].some(
      (s) => s.generation_method === "multi_asi"
    );
    if (hasMultiAsi) return;

    try {
      const seeds = [450, 451];
      for (let idx = 0; idx < 2; idx += 1) {
        const preset = MULTI_ASI_PRESETS[idx];
        if (!preset) continue;
        const result = await runMultiAsiPipeline({
          experiment_name: `multi_asi_${preset.id}`,
          description: preset.subtitle,
          preset_id: preset.id,
          ecosystem_regime: preset.ecosystem_regime,
          random_seed: seeds[idx],
          use_ollama: false,
        });
        this.experiments.set(result.experiment.id, result.experiment);
        for (const ps of result.parameterSets) {
          this.parameterSets.set(ps.id, ps);
        }
        for (const sc of result.scenarios) {
          this.scenarios.set(sc.id, sc);
        }
        for (const vr of result.validationRecords) {
          this.validationResults.push(vr);
        }
      }
      this.saveToDisk();
    } catch (err) {
      console.error("Failed to seed baseline Multi-ASI scenarios:", err);
    }
  }

  private loadFromDisk(): boolean {
    try {
      if (!fs.existsSync(STORE_FILE_PATH)) return false;
      const raw = fs.readFileSync(STORE_FILE_PATH, "utf-8");
      const parsed = JSON.parse(raw) as Partial<PersistedStoreSnapshot>;
      if (!Array.isArray(parsed.experiments) || parsed.experiments.length === 0) {
        return false;
      }

      this.experiments.clear();
      for (const exp of parsed.experiments) {
        this.experiments.set(exp.id, exp);
      }

      this.parameterSets.clear();
      for (const ps of parsed.parameterSets ?? []) {
        this.parameterSets.set(ps.id, ps);
      }

      this.signals.clear();
      let signalsUpdated = false;
      for (const sig of parsed.signals ?? []) {
        const refreshed = reprocessSignalRecord(sig);
        if (
          refreshed.classification !== sig.classification ||
          refreshed.relevance_score !== sig.relevance_score ||
          refreshed.content !== sig.content
        ) {
          signalsUpdated = true;
        }
        this.signals.set(refreshed.id, refreshed);
      }

      this.feeds.clear();
      for (const feed of parsed.feeds ?? []) {
        this.feeds.set(feed.id, feed);
      }

      this.parameterSetSignals.length = 0;
      this.parameterSetSignals.push(...(parsed.parameterSetSignals ?? []));

      this.scenarios.clear();
      for (const sc of parsed.scenarios ?? []) {
        this.scenarios.set(sc.id, sc);
      }

      this.scenarioSignals.length = 0;
      this.scenarioSignals.push(...(parsed.scenarioSignals ?? []));

      this.validationResults.length = 0;
      this.validationResults.push(...(parsed.validationResults ?? []));

      this.quantitativeObservations.length = 0;
      this.quantitativeObservations.push(...(parsed.quantitativeObservations ?? []));

      this.foresightScorecards.clear();
      for (const sc of parsed.foresightScorecards ?? []) {
        this.foresightScorecards.set(sc.id, sc);
      }

      if (signalsUpdated) {
        this.saveToDisk();
      }

      return true;
    } catch (err) {
      console.error("Failed to load persisted OASIOS store from disk:", err);
      return false;
    }
  }

  saveToDisk(): void {
    try {
      const dir = path.dirname(STORE_FILE_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const snapshot: PersistedStoreSnapshot = {
        version: 1,
        saved_at: new Date().toISOString(),
        experiments: [...this.experiments.values()],
        parameterSets: [...this.parameterSets.values()],
        signals: [...this.signals.values()],
        feeds: [...this.feeds.values()],
        parameterSetSignals: this.parameterSetSignals,
        scenarios: [...this.scenarios.values()],
        scenarioSignals: this.scenarioSignals,
        validationResults: this.validationResults,
        quantitativeObservations: this.quantitativeObservations,
        foresightScorecards: [...this.foresightScorecards.values()],
      };
      const tmpPath = `${STORE_FILE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), "utf-8");
      fs.renameSync(tmpPath, STORE_FILE_PATH);
    } catch (err) {
      console.error("Failed to persist OASIOS store to disk:", err);
    }
  }

  private seedInitialData(): void {
    const initialSignals = [
      {
        title: "Scalable Constitutional Oversight for Recursive Reasoning Agents",
        content:
          "Recent arXiv evaluations demonstrate measurable gains in alignment verification and corrigibility for tool-using agents under iterative oversight protocols.",
        source_name: "arxiv",
        source_url: "https://arxiv.org/abs/2611.04120",
        signal_type: "research_paper",
        publication_date: "2026-11-24",
      },
      {
        title: "Gigawatt-Scale Sovereign Compute Clusters and Energy Grid Constraints",
        content:
          "Data center expansion for frontier compute training faces grid interconnect bottlenecks and regional power allocation limits across major semiconductor hubs.",
        source_name: "arxiv",
        source_url: "https://arxiv.org/abs/2611.03891",
        signal_type: "research_paper",
        publication_date: "2026-11-22",
      },
      {
        title: "Multilateral Compute Licensing Proposals for Frontier AI Safety",
        content:
          "Policy working groups outline verifiable export controls, audit trails, and international governance treaties covering high-autonomy training thresholds.",
        source_name: "arxiv",
        source_url: "https://arxiv.org/abs/2611.02904",
        signal_type: "policy_brief",
        publication_date: "2026-11-20",
      },
      {
        title: "Empirical Dynamics of Algorithmic Efficiency and Automated Labor",
        content:
          "Longitudinal benchmarks track productivity multipliers and cognitive labor displacement across software and scientific research workflows.",
        source_name: "github",
        source_url: "https://github.com/oasios-observatory/weak-signals",
        signal_type: "empirical_report",
        publication_date: "2026-11-18",
      },
    ];

    for (const raw of initialSignals) {
      const sig = processRawSignal(raw);
      this.signals.set(sig.id, sig);
    }

    // Seed the paired baseline experiments from OASIOS_IMPLEMENTATION_STATUS.md (comp_spec_s200 & comp_ev_s200)
    const specExp = this.createExperiment({
      name: "comp_spec_s200",
      description:
        "Paired speculative baseline experiment across seeds 200..202 exploring broad ASI trajectory regimes.",
      generation_method: "speculative",
      random_seed: 200,
    });
    const evExp = this.createExperiment({
      name: "comp_ev_s200",
      description:
        "Paired evidence-based experiment across seeds 200..202 grounded in ingested weak signals with full provenance propagation.",
      generation_method: "evidence_based",
      random_seed: 200,
    });

    // Run them synchronously with deterministic synthesizer during bootstrap
    void this.runExperimentSync(specExp.id, 3);
    void this.runExperimentSync(evExp.id, 3);

    // Register built-in live feeds and kick off non-blocking initial sync
    for (const feed of createBuiltinFeedCatalog()) {
      this.feeds.set(feed.id, feed);
    }
    setTimeout(() => {
      void this.syncEnabledFeeds({ limit: 2 }).catch(() => undefined);
    }, 300);
  }

  createExperiment(input: {
    name: string;
    description?: string | null;
    generation_method: GenerationMethod;
    random_seed?: number | null;
    configuration?: Record<string, unknown>;
  }): ExperimentRecord {
    const now = new Date().toISOString();
    const record: ExperimentRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      description: input.description ?? null,
      generation_method: input.generation_method,
      status: "pending",
      configuration: input.configuration ?? {},
      random_seed: input.random_seed ?? 200,
      created_at: now,
      updated_at: now,
      started_at: null,
      completed_at: null,
    };
    this.experiments.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  deleteExperiment(experimentId: string): boolean {
    if (!this.experiments.has(experimentId)) return false;
    this.experiments.delete(experimentId);

    const deletedParamIds = new Set<string>();
    for (const [pid, p] of this.parameterSets.entries()) {
      if (p.experiment_id === experimentId) {
        deletedParamIds.add(pid);
        this.parameterSets.delete(pid);
      }
    }

    const deletedScenarioIds = new Set<string>();
    for (const [sid, s] of this.scenarios.entries()) {
      if (s.experiment_id === experimentId) {
        deletedScenarioIds.add(sid);
        this.scenarios.delete(sid);
      }
    }

    if (deletedParamIds.size > 0) {
      for (let i = this.parameterSetSignals.length - 1; i >= 0; i -= 1) {
        if (deletedParamIds.has(this.parameterSetSignals[i].parameter_set_id)) {
          this.parameterSetSignals.splice(i, 1);
        }
      }
    }

    if (deletedScenarioIds.size > 0) {
      for (let i = this.scenarioSignals.length - 1; i >= 0; i -= 1) {
        if (deletedScenarioIds.has(this.scenarioSignals[i].scenario_id)) {
          this.scenarioSignals.splice(i, 1);
        }
      }
      for (let i = this.validationResults.length - 1; i >= 0; i -= 1) {
        if (deletedScenarioIds.has(this.validationResults[i].scenario_id)) {
          this.validationResults.splice(i, 1);
        }
      }
    }

    this.saveToDisk();
    return true;
  }

  private runExperimentSync(experimentId: string, count: number): void {
    const exp = this.experiments.get(experimentId);
    if (!exp) return;
    const now = new Date().toISOString();
    exp.status = "running";
    exp.started_at = now;
    exp.updated_at = now;

    const baseSeed = exp.random_seed ?? 200;
    const allSignals = [...this.signals.values()].map(reprocessSignalRecord);
    const signalUsageCounts = new Map<string, number>();

    for (let i = 0; i < count; i += 1) {
      const seed = baseSeed + i;
      const isEvidence = exp.generation_method === "evidence_based";
      const { parameters, selectedSignals } = isEvidence
        ? generateEvidenceParameters(allSignals, seed, {
            signal_usage_counts: signalUsageCounts,
            max_signal_reuse: 3,
          })
        : {
            parameters: generateSpeculativeParameters(seed),
            selectedSignals: [] as SignalRecord[],
          };

      const paramSetId = crypto.randomUUID();
      const paramSet: ParameterSetRecord = {
        id: paramSetId,
        experiment_id: exp.id,
        generation_method: exp.generation_method,
        parameters,
        generation_metadata: {
          generator_class: isEvidence
            ? "EvidenceParameterGenerator"
            : "SpeculativeParameterGenerator",
          generator_version: "0.1.0",
          random_seed: seed,
          index: i,
          influencing_signal_ids: selectedSignals.map((s) => s.id),
          signal_count: selectedSignals.length,
        },
        random_seed: seed,
        created_at: new Date().toISOString(),
      };
      this.parameterSets.set(paramSetId, paramSet);

      if (isEvidence) {
        for (const sig of selectedSignals) {
          const weight = Math.round(
            Math.max(0.05, Math.min(1, sig.relevance_score * Math.max(0.1, sig.confidence_score))) *
              10000
          ) / 10000;
          this.parameterSetSignals.push({
            parameter_set_id: paramSetId,
            signal_id: sig.id,
            influence_description: `Evidence signal (${sig.classification}) applied during EvidenceParameterGenerator`,
            influence_weight: weight,
          });
        }
      }

      const payload = synthesizeScenarioPayload(
        parameters,
        paramSetId,
        exp.generation_method,
        seed
      );
      this.persistScenarioAndValidate({
        experimentId: exp.id,
        parameterSetId: paramSetId,
        method: exp.generation_method,
        parameters,
        payload,
        modelUsed: "oasios-deterministic-synthesizer",
        seed,
        selectedSignals,
      });
    }

    const done = new Date().toISOString();
    exp.status = "completed";
    exp.completed_at = done;
    exp.updated_at = done;
  }

  async runExperiment(
    experimentId: string,
    options: {
      count: number;
      useOllama?: boolean;
      model?: string;
      classification?: string | null;
      min_relevance?: number | null;
      max_signals?: number | null;
      evidence_weight?: number | null;
      exclude_unverified_sources?: boolean | null;
    }
  ): Promise<{
    experiment: ExperimentRecord;
    scenarios: ScenarioRecord[];
    validated: number;
    rejected: number;
  }> {
    const exp = this.experiments.get(experimentId);
    if (!exp) {
      throw new Error(`Experiment '${experimentId}' not found.`);
    }
    if (exp.generation_method === "genetic") {
      throw new Error("Genetic generation method is not yet migrated.");
    }
    if (exp.generation_method === "multi_asi") {
      const startTime = new Date().toISOString();
      exp.status = "running";
      exp.started_at = startTime;
      exp.updated_at = startTime;
      const existingCount = [...this.parameterSets.values()].filter(
        (p) => p.experiment_id === exp.id
      ).length;
      const baseSeed = exp.random_seed ?? 450;
      const createdScenarios: ScenarioRecord[] = [];
      let validated = 0;
      let rejected = 0;
      try {
        for (let i = 0; i < options.count; i += 1) {
          const preset = MULTI_ASI_PRESETS[(existingCount + i) % MULTI_ASI_PRESETS.length];
          const out = await runMultiAsiPipeline({
            experiment_id: exp.id,
            experiment_name: exp.name,
            description: exp.description,
            preset_id: preset.id,
            ecosystem_regime: preset.ecosystem_regime,
            random_seed: baseSeed + existingCount + i,
            use_ollama: Boolean(options.useOllama),
            model: options.model,
          });
          for (const ps of out.parameterSets) {
            this.parameterSets.set(ps.id, ps);
          }
          for (const sc of out.scenarios) {
            this.scenarios.set(sc.id, sc);
            createdScenarios.push(sc);
          }
          for (const vr of out.validationRecords) {
            this.validationResults.push(vr);
          }
          validated += out.validated;
          rejected += out.rejected;
        }
        const endTime = new Date().toISOString();
        exp.status = "completed";
        exp.completed_at = endTime;
        exp.updated_at = endTime;
        this.saveToDisk();
        return { experiment: exp, scenarios: createdScenarios, validated, rejected };
      } catch (err) {
        exp.status = "failed";
        exp.updated_at = new Date().toISOString();
        this.saveToDisk();
        throw err;
      }
    }

    const startTime = new Date().toISOString();
    exp.status = "running";
    exp.started_at = startTime;
    exp.updated_at = startTime;

    const existingCount = [...this.parameterSets.values()].filter(
      (p) => p.experiment_id === exp.id
    ).length;
    const baseSeed = exp.random_seed ?? 100;
    const allSignals = [...this.signals.values()].map(reprocessSignalRecord);
    const signalUsageCounts = new Map<string, number>();
    for (const link of this.scenarioSignals) {
      signalUsageCounts.set(link.signal_id, (signalUsageCounts.get(link.signal_id) ?? 0) + 1);
    }
    const maxReuseCap = Math.max(2, Math.min(4, Math.ceil((existingCount + options.count) * 0.25)));
    const createdScenarios: ScenarioRecord[] = [];
    let validated = 0;
    let rejected = 0;

    try {
      for (let i = 0; i < options.count; i += 1) {
        const index = existingCount + i;
        const seed = baseSeed + index;
        const isEvidence = exp.generation_method === "evidence_based";

        const { parameters, selectedSignals } = isEvidence
          ? generateEvidenceParameters(allSignals, seed, {
              classification: options.classification ?? null,
              min_relevance: options.min_relevance ?? null,
              max_signals: options.max_signals ?? null,
              evidence_weight: options.evidence_weight ?? null,
              exclude_unverified_sources: options.exclude_unverified_sources ?? true,
              signal_usage_counts: signalUsageCounts,
              max_signal_reuse: maxReuseCap,
            })
          : {
              parameters: generateSpeculativeParameters(seed),
              selectedSignals: [] as SignalRecord[],
            };

        const paramSetId = crypto.randomUUID();
        const paramSet: ParameterSetRecord = {
          id: paramSetId,
          experiment_id: exp.id,
          generation_method: exp.generation_method,
          parameters,
          generation_metadata: {
            generator_class: isEvidence
              ? "EvidenceParameterGenerator"
              : "SpeculativeParameterGenerator",
            generator_version: "0.1.0",
            random_seed: seed,
            index,
            influencing_signal_ids: selectedSignals.map((s) => s.id),
            signal_count: selectedSignals.length,
          },
          random_seed: seed,
          created_at: new Date().toISOString(),
        };
        this.parameterSets.set(paramSetId, paramSet);

        if (isEvidence) {
          for (const sig of selectedSignals) {
            const weight =
              Math.round(
                Math.max(
                  0.05,
                  Math.min(1, sig.relevance_score * Math.max(0.1, sig.confidence_score))
                ) * 10000
              ) / 10000;
            this.parameterSetSignals.push({
              parameter_set_id: paramSetId,
              signal_id: sig.id,
              influence_description: `Evidence signal (${sig.classification}) applied during EvidenceParameterGenerator`,
              influence_weight: weight,
            });
          }
        }

        const { payload, modelUsed } = await generateNarrativeWithOptionalOllama(
          parameters,
          paramSetId,
          exp.generation_method,
          seed,
          Boolean(options.useOllama),
          options.model || "qwen2.5:3b"
        );

        const scenario = this.persistScenarioAndValidate({
          experimentId: exp.id,
          parameterSetId: paramSetId,
          method: exp.generation_method,
          parameters,
          payload,
          modelUsed,
          seed,
          selectedSignals,
        });
        createdScenarios.push(scenario);
        if (scenario.status === "validated") validated += 1;
        else rejected += 1;
      }

      const endTime = new Date().toISOString();
      exp.status = "completed";
      exp.completed_at = endTime;
      exp.updated_at = endTime;
      this.saveToDisk();
    } catch (err) {
      exp.status = "failed";
      exp.updated_at = new Date().toISOString();
      this.saveToDisk();
      throw err;
    }

    return { experiment: exp, scenarios: createdScenarios, validated, rejected };
  }

  private persistScenarioAndValidate(input: {
    experimentId: string;
    parameterSetId: string;
    method: GenerationMethod;
    parameters: ParameterSetRecord["parameters"];
    payload: ScenarioRecord["assembled_data"]["scenario"];
    modelUsed: string;
    seed: number | null;
    selectedSignals: SignalRecord[];
  }): ScenarioRecord {
    const validation = validateScenarioWithRepair(input.payload, input.parameters);
    const finalScenario = validation.finalPayload;
    const now = new Date().toISOString();
    const scenarioId = crypto.randomUUID();

    const narrativeText = [
      `CATALYST: ${finalScenario.narrative_arcs.catalyst}`,
      `ACCELERATION: ${finalScenario.narrative_arcs.acceleration}`,
      `INFLECTION_POINT: ${finalScenario.narrative_arcs.inflection_point}`,
      `STABILIZATION: ${finalScenario.narrative_arcs.stabilization}`,
    ].join("\n\n");

    const record: ScenarioRecord = {
      id: scenarioId,
      experiment_id: input.experimentId,
      parameter_set_id: input.parameterSetId,
      title: finalScenario.title,
      summary: finalScenario.executive_summary,
      narrative: narrativeText,
      structured_data: input.parameters,
      assembled_data: {
        scenario: finalScenario,
        provenance: {
          generator_class: "ScenarioGenerator",
          generator_version: "0.1.0",
          random_seed: input.seed,
        },
        correction_attempts: 0,
        validation: {
          passed: validation.passed,
          termination_reason: validation.terminationReason,
          iterations: validation.reports.length,
          repairs_applied: validation.repairsApplied,
        },
      },
      generation_method: input.method,
      model_name: input.modelUsed,
      model_version: "latest",
      prompt_version: "v1.1",
      schema_version: "0.1.0",
      random_seed: input.seed,
      parent_scenario_ids: [],
      status: validation.passed ? "validated" : "rejected",
      created_at: now,
      updated_at: now,
      validated_at: validation.passed ? now : null,
    };

    this.scenarios.set(scenarioId, record);

    for (const report of validation.reports) {
      for (const vr of report.results) {
        this.validationResults.push({
          id: crypto.randomUUID(),
          scenario_id: scenarioId,
          validation_stage: vr.stage,
          validator_name: vr.validator_name,
          passed: vr.passed,
          errors: vr.errors,
          warnings: vr.warnings,
          correction_iteration: report.iteration,
          execution_metadata: {
            duration_seconds: vr.duration_seconds,
          },
          created_at: now,
        });
      }
    }

    if (input.method === "evidence_based") {
      for (const sig of input.selectedSignals) {
        const weight =
          Math.round(
            Math.max(
              0.05,
              Math.min(1, sig.relevance_score * Math.max(0.1, sig.confidence_score))
            ) * 10000
          ) / 10000;
        this.scenarioSignals.push({
          scenario_id: scenarioId,
          signal_id: sig.id,
          relationship_description: `Evidence signal (${sig.classification}) propagated from parameter set ${input.parameterSetId} (weight=${weight})`,
        });
      }
    }

    return record;
  }

  getCalibrationReports(): Array<Record<string, unknown> & { filename: string }> {
    const reportsDir = path.resolve(process.cwd(), "reports");
    if (!fs.existsSync(reportsDir)) return [];
    const files = fs
      .readdirSync(reportsDir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();

    return files
      .map((filename) => {
        try {
          const raw = fs.readFileSync(path.join(reportsDir, filename), "utf-8");
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          return { filename, ...parsed };
        } catch {
          return null;
        }
      })
      .filter((item): item is Record<string, unknown> & { filename: string } => item !== null);
  }

  ingestSignal(
    raw:
      | RawFeedItem
      | {
          title: string;
          content: string;
          source_name?: string;
          source_url?: string | null;
          signal_type?: string;
          publication_date?: string | null;
        },
    persist = true
  ): { signal: SignalRecord; duplicate: boolean } {
    const processed = processRawSignal(raw);
    const duplicate = [...this.signals.values()].find(
      (s) => s.content_hash === processed.content_hash
    );
    if (duplicate) {
      return { signal: duplicate, duplicate: true };
    }
    this.signals.set(processed.id, processed);
    if (persist) {
      this.saveToDisk();
    }
    return { signal: processed, duplicate: false };
  }

  async addCustomFeed(input: {
    name: string;
    url: string;
    description?: string;
  }): Promise<FeedSourceRecord> {
    const safeUrl = await assertSafePublicUrl(input.url);
    const record: FeedSourceRecord = {
      id: `custom_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      category: "Custom Feeds",
      kind: "rss_atom",
      url: safeUrl.toString(),
      description:
        input.description?.trim() || "Custom public RSS / Atom feed source.",
      enabled: true,
      builtin: false,
      last_synced_at: null,
      last_status: "idle",
      last_error: null,
      last_fetched_count: 0,
      last_ingested_count: 0,
      last_duplicate_count: 0,
    };
    this.feeds.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  setFeedEnabled(feedId: string, enabled: boolean): FeedSourceRecord | null {
    const feed = this.feeds.get(feedId);
    if (!feed) return null;
    feed.enabled = enabled;
    this.saveToDisk();
    return feed;
  }

  deleteCustomFeed(feedId: string): boolean {
    const feed = this.feeds.get(feedId);
    if (!feed || feed.builtin) return false;
    this.feeds.delete(feedId);
    this.saveToDisk();
    return true;
  }

  async syncFeed(
    feedId: string,
    options?: { limit?: number; arxivQuery?: string }
  ): Promise<{
    feed: FeedSourceRecord;
    fetched: number;
    ingested: number;
    duplicates: number;
    signals: SignalRecord[];
  }> {
    const feed = this.feeds.get(feedId);
    if (!feed) {
      throw new Error(`Feed '${feedId}' not found.`);
    }

    try {
      const items = await fetchFeedItems(feed, options);
      let ingested = 0;
      let duplicates = 0;
      const added: SignalRecord[] = [];

      for (const item of items) {
        const res = this.ingestSignal(item, false);
        if (res.duplicate) {
          duplicates += 1;
        } else {
          ingested += 1;
          added.push(res.signal);
        }
      }

      feed.last_synced_at = new Date().toISOString();
      feed.last_status = "ok";
      feed.last_error = null;
      feed.last_fetched_count = items.length;
      feed.last_ingested_count = ingested;
      feed.last_duplicate_count = duplicates;
      this.saveToDisk();

      return {
        feed,
        fetched: items.length,
        ingested,
        duplicates,
        signals: added,
      };
    } catch (err) {
      feed.last_synced_at = new Date().toISOString();
      feed.last_status = "error";
      feed.last_error = err instanceof Error ? err.message : "Sync failed.";
      this.saveToDisk();
      throw err;
    }
  }

  async syncEnabledFeeds(options?: {
    limit?: number;
    arxivQuery?: string;
  }): Promise<{
    results: Array<{
      feed_id: string;
      name: string;
      status: "ok" | "error";
      fetched: number;
      ingested: number;
      duplicates: number;
      error: string | null;
    }>;
    total_ingested: number;
    total_duplicates: number;
  }> {
    const enabled = [...this.feeds.values()].filter((f) => f.enabled);
    const settled = await Promise.all(
      enabled.map(async (feed) => {
        try {
          const out = await this.syncFeed(feed.id, options);
          return {
            feed_id: feed.id,
            name: feed.name,
            status: "ok" as const,
            fetched: out.fetched,
            ingested: out.ingested,
            duplicates: out.duplicates,
            error: null,
          };
        } catch (err) {
          return {
            feed_id: feed.id,
            name: feed.name,
            status: "error" as const,
            fetched: 0,
            ingested: 0,
            duplicates: 0,
            error: err instanceof Error ? err.message : "Sync failed.",
          };
        }
      })
    );

    return {
      results: settled,
      total_ingested: settled.reduce((acc, r) => acc + r.ingested, 0),
      total_duplicates: settled.reduce((acc, r) => acc + r.duplicates, 0),
    };
  }

  addQuantitativeObservation(input: {
    indicator_id: string;
    observed_date: string;
    value: number;
    unit: string;
    source_name: string;
    source_url?: string | null;
    note?: string | null;
  }): QuantitativeObservation {
    const record: QuantitativeObservation = {
      id: crypto.randomUUID(),
      indicator_id: input.indicator_id.trim(),
      observed_date: input.observed_date.trim().slice(0, 10),
      value: Math.round(input.value * 10000) / 10000,
      unit: input.unit.trim(),
      source_name: input.source_name.trim(),
      source_url: input.source_url?.trim() || null,
      note: input.note?.trim() || null,
      created_at: new Date().toISOString(),
    };
    this.quantitativeObservations.push(record);
    this.saveToDisk();
    return record;
  }

  deleteQuantitativeObservation(observationId: string): boolean {
    const idx = this.quantitativeObservations.findIndex((o) => o.id === observationId);
    if (idx < 0) return false;
    this.quantitativeObservations.splice(idx, 1);
    this.saveToDisk();
    return true;
  }

  addForesightScorecard(input: {
    question: string;
    domain: string;
    issued_date?: string;
    target_date: string;
    forecast_prob: number;
  }): ForesightScorecard {
    const now = new Date().toISOString();
    const prob = Math.max(0.01, Math.min(0.99, Math.round(input.forecast_prob * 1000) / 1000));
    const record: ForesightScorecard = {
      id: crypto.randomUUID(),
      question: input.question.trim(),
      domain: input.domain.trim() || "general",
      issued_date: (input.issued_date?.trim() || now.slice(0, 10)).slice(0, 10),
      target_date: input.target_date.trim().slice(0, 10),
      forecast_prob: prob,
      status: "open",
      resolution_note: null,
      brier_score: null,
      created_at: now,
      updated_at: now,
    };
    this.foresightScorecards.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  updateForesightScorecard(
    scorecardId: string,
    patch: { status: ScorecardStatus; resolution_note?: string | null }
  ): ForesightScorecard | null {
    const existing = this.foresightScorecards.get(scorecardId);
    if (!existing) return null;
    let brierScore: number | null = null;
    if (patch.status === "resolved_yes") {
      brierScore = Math.round((existing.forecast_prob - 1) ** 2 * 10000) / 10000;
    } else if (patch.status === "resolved_no") {
      brierScore = Math.round((existing.forecast_prob - 0) ** 2 * 10000) / 10000;
    }
    const updated: ForesightScorecard = {
      ...existing,
      status: patch.status,
      resolution_note:
        patch.resolution_note !== undefined
          ? patch.resolution_note?.trim() || null
          : existing.resolution_note,
      brier_score: brierScore,
      updated_at: new Date().toISOString(),
    };
    this.foresightScorecards.set(scorecardId, updated);
    this.saveToDisk();
    return updated;
  }

  deleteForesightScorecard(scorecardId: string): boolean {
    if (!this.foresightScorecards.has(scorecardId)) return false;
    this.foresightScorecards.delete(scorecardId);
    this.saveToDisk();
    return true;
  }
}

export const store = new OasiosStore();
