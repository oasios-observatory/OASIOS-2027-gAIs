import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { buildAnalysisSuite, spearmanCorrelation } from "../analysisEngine.ts";
import {
  computeEffectiveSampleSize,
  computeEffectiveSampleSizeDetails,
} from "../diagnosticGate.ts";
import {
  chromosomeDistance,
  evaluateChromosomeFitness,
  fractionalRankNormalize,
  runEvolutionPipeline,
} from "../evolutionEngine.ts";
import {
  buildInteractionEdges,
  computeEcosystemMetrics,
  MAX_MULTI_ASI_ACTORS,
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
  synthesizeMultiAsiParameters,
} from "../multiAsiEngine.ts";
import {
  createBaseParameters,
  generateSpeculativeParameters,
  selectEvidenceSignals,
} from "../parameterEngine.ts";
import { resolveExperimentDefaults } from "../pipelineShared.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import { SeededRandom } from "../prng.ts";
import { createApiRouter } from "../routes.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import {
  clusterSignalEvents,
  detectValidatedTrendsReport,
  extractCanonicalIdentifiers,
  processRawSignal,
} from "../signalEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioRecord, SignalRecord } from "../types.ts";

function makeScenario(
  id: string,
  seed: number,
  override?: (params: ScenarioRecord["structured_data"]) => void
): ScenarioRecord {
  const params =
    override != null
      ? (() => {
          const p = createBaseParameters();
          override(p);
          return p;
        })()
      : generateSpeculativeParameters(seed);
  const payload = synthesizeScenarioPayload(params, `ps-${id}`, "speculative", seed);
  return {
    id,
    experiment_id: "exp-test",
    parameter_set_id: `ps-${id}`,
    title: `${payload.title} (${id})`,
    summary: payload.executive_summary,
    narrative: Object.values(payload.narrative_arcs).join("\n\n"),
    structured_data: params,
    assembled_data: {
      scenario: payload,
      provenance: {
        generated_at: "2026-01-01T00:00:00.000Z",
        generator_class: "SpeculativeGenerator",
        generator_version: "1.0.0",
        prompt_version: "1.0.0",
        model_used: "deterministic_template",
        model_version: "1.0.0",
        ollama_requested: false,
        ollama_target_model: null,
        ollama_fallback_triggered: false,
        ollama_error: null,
        random_seed: seed,
        parameter_set_id: `ps-${id}`,
        generation_method: "speculative",
        evidence_signal_ids: [],
        parent_scenario_ids: [],
      },
      correction_attempts: 0,
      validation: {
        structural: true,
        consistency: true,
        semantic: true,
      },
    },
    status: "validated",
    generation_method: "speculative",
    model_name: "deterministic_template",
    model_version: "1.0.0",
    prompt_version: "1.0.0",
    schema_version: "1.0.0",
    random_seed: seed,
    parent_scenario_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    validated_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeSignal(input: {
  title: string;
  content: string;
  source_name: string;
  source_url?: string | null;
  signal_type?: string;
}): SignalRecord {
  const sig = processRawSignal({
    title: input.title,
    content: input.content,
    source_name: input.source_name,
    source_url: input.source_url ?? null,
    signal_type: input.signal_type ?? "research_paper",
  });
  return {
    ...sig,
    relevance_score: Math.max(0.8, sig.relevance_score),
    confidence_score: Math.max(0.84, sig.confidence_score),
  };
}

// ── 1. Evolution Fitness Normalization & Epsilon Clone Distance ────────────────

test("evolution fitness applies rank-based normalization and epsilon clone filtering", async () => {
  assert.deepEqual(fractionalRankNormalize([0.1, 0.4, 0.4, 0.9]), [0, 0.5, 0.5, 1]);

  const parents = [
    makeScenario("p1", 101),
    makeScenario("p2", 202),
    makeScenario("p3", 303),
  ];
  const regimeCounts = new Map<string, number>();
  const fitness = evaluateChromosomeFitness(
    parents[0].structured_data,
    parents.slice(1).map((p) => p.structured_data),
    regimeCounts,
    "balanced",
    parents.map((p) => p.structured_data)
  );
  assert.equal(fitness.normalization, "rank_based");
  assert.ok(fitness.rank_normalized);
  assert.ok(fitness.rank_normalized.novelty >= 0 && fitness.rank_normalized.novelty <= 1);
  assert.ok(fitness.rank_normalized.diversity >= 0 && fitness.rank_normalized.diversity <= 1);
  assert.ok(
    fitness.rank_normalized.consistency >= 0 && fitness.rank_normalized.consistency <= 1
  );
  assert.ok(
    fitness.rank_normalized.significance >= 0 && fitness.rank_normalized.significance <= 1
  );

  // Near-duplicate parents + tight mutation strength triggers epsilon clone filtering
  const nearParents = [
    makeScenario("cloneA", 111),
    makeScenario("cloneB", 111, (p) => {
      const base = generateSpeculativeParameters(111);
      Object.assign(p, structuredClone(base));
      p.alignment_and_control.alignment_maturity = Math.min(
        1,
        Math.max(0, base.alignment_and_control.alignment_maturity + 0.005)
      );
    }),
  ];
  const cloneEpsilon = 0.09;
  const evo = await runEvolutionPipeline({
    parent_scenarios: nearParents,
    generations: 3,
    population_size: 8,
    offspring_count: 4,
    breeding_mode: "crossover_only",
    clone_distance_epsilon: cloneEpsilon,
    random_seed: 777,
  });
  assert.equal(evo.cohort_quality.rank_normalization_applied, true);
  assert.equal(evo.cohort_quality.nsga2_applied, true);
  assert.equal(evo.cohort_quality.clone_distance_epsilon, cloneEpsilon);
  assert.ok(evo.cohort_quality.clones_filtered_count >= 1);
  assert.ok(typeof evo.cohort_quality.nsga2_warranted === "boolean");
  assert.ok(evo.cohort_quality.nsga2_assessment.length > 20);
  assert.ok(evo.cohort_quality.pareto_non_dominated_count >= 1);
  assert.ok(Array.isArray(evo.cohort_quality.pareto_front_ranks));
  // Selected offspring carry finite crowding distances and valid Pareto ranks
  for (const sc of evo.scenarios) {
    const prov = sc.assembled_data.provenance as unknown as {
      fitness?: { pareto_rank?: number; crowding_distance?: number };
    };
    assert.ok((prov.fitness?.pareto_rank ?? 0) >= 1);
    assert.ok(Number.isFinite(prov.fitness?.crowding_distance));
  }
  // Selected offspring pairwise distance respects at least the relaxed half-epsilon floor
  for (let i = 0; i < evo.scenarios.length; i += 1) {
    for (let j = i + 1; j < evo.scenarios.length; j += 1) {
      const dist = chromosomeDistance(
        evo.scenarios[i].structured_data,
        evo.scenarios[j].structured_data
      );
      assert.ok(dist >= cloneEpsilon * 0.5 - 1e-6);
    }
  }
});

// ── 2. Continuous Multi-ASI Synthesis (>3% Productivity Spread) ──────────────

test("continuous Multi-ASI synthesis produces >3% productivity_multiplier spread across 12-run batch", () => {
  const preset = MULTI_ASI_PRESETS[0];
  const baseInstances = structuredClone(preset.asi_instances);
  const productivities: number[] = [];
  const raceIntensities: number[] = [];

  for (let runIdx = 0; runIdx < 12; runIdx += 1) {
    const seed = 450 + runIdx * 17;
    const rng = new SeededRandom(seed);
    // Vary shares smoothly across runs while keeping the same ecosystem preset/regime
    const mutatedInstances = baseInstances.map((inst, idx) => ({
      ...inst,
      capability_share: Math.max(
        0.1,
        inst.capability_share + (idx === 0 ? (runIdx - 5.5) * 0.015 : (5.5 - runIdx) * 0.0075)
      ),
    }));
    const edges = buildInteractionEdges(mutatedInstances, preset.ecosystem_regime, rng);
    // Vary edge coupling and trust continuously across the 12-run batch
    for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
      edges[eIdx] = {
        ...edges[eIdx],
        coupling_strength: Math.max(0.15, Math.min(0.95, 0.25 + (runIdx / 11) * 0.65)),
        trust_level: Math.max(-0.9, Math.min(0.9, -0.75 + (runIdx / 11) * 1.5)),
        relation_type:
          runIdx < 4
            ? "adversarial_probe"
            : runIdx < 8
            ? "cognitive_trade"
            : "treaty_verification",
      };
    }
    const metrics = computeEcosystemMetrics(mutatedInstances, edges, preset.ecosystem_regime);
    const params = synthesizeMultiAsiParameters(
      mutatedInstances,
      edges,
      preset.ecosystem_regime,
      metrics,
      seed
    );
    productivities.push(params.economic_transformation.productivity_multiplier);
    raceIntensities.push(params.geopolitical_competition.race_intensity);
  }

  const minProd = Math.min(...productivities);
  const maxProd = Math.max(...productivities);
  const relativeSpread = (maxProd - minProd) / Math.max(1e-6, minProd);
  assert.ok(
    relativeSpread > 0.03,
    `Expected >3% relative spread across 12 runs, got ${(relativeSpread * 100).toFixed(2)}% (min=${minProd}, max=${maxProd})`
  );
  assert.ok(new Set(productivities).size >= 6);
  assert.ok(Math.max(...raceIntensities) - Math.min(...raceIntensities) > 0.15);
});

// ── 3. Cross-Feed Event Clustering & Deduplication ───────────────────────────

test("cross-feed event clustering collapses syndicated items and prevents trend/selection inflation", () => {
  const sharedArxivAbstract =
    "Empirical evaluation of scalable constitutional oversight, sparse autoencoders, and mechanistic interpretability probes across frontier autonomous reasoning agents.";

  const syndicatedCopies: SignalRecord[] = [
    makeSignal({
      title: "Scalable Constitutional Oversight via Sparse Autoencoders",
      content: `${sharedArxivAbstract} Published at https://arxiv.org/abs/2504.12345v2`,
      source_name: "arxiv",
      source_url: "https://arxiv.org/abs/2504.12345v1?utm_source=feed",
    }),
    makeSignal({
      title: "Paper Summary: Scalable Constitutional Oversight via Sparse Autoencoders",
      content: `${sharedArxivAbstract} Tracked via arXiv:2504.12345 on Hugging Face Papers.`,
      source_name: "huggingface",
      source_url: "https://huggingface.co/papers/2504.12345",
    }),
    makeSignal({
      title: "Import AI Highlight: Scalable Constitutional Oversight via Sparse Autoencoders",
      content: `${sharedArxivAbstract} Original preprint at https://arxiv.org/pdf/2504.12345.pdf`,
      source_name: "import_ai",
      source_url: "https://importai.substack.com/p/issue-410?utm_campaign=weekly",
    }),
    makeSignal({
      title: "Scalable Constitutional Oversight via Sparse Autoencoders (Discussion)",
      content: `${sharedArxivAbstract} Discussed extensively with reference to interpretability probes.`,
      source_name: "hackernews",
      source_url: "https://news.ycombinator.com/item?id=44112233",
    }),
  ];

  const distinctSignal = makeSignal({
    title: "Multilateral Compute Licensing Treaty Verification Protocols",
    content:
      "International treaty compliance inspection regimes verify gigawatt datacenter compute caps across sovereign AI labs.",
    source_name: "mit_tech_review",
    source_url: "https://technologyreview.com/ai-compute-treaty-2026",
  });

  const ids = extractCanonicalIdentifiers(
    syndicatedCopies[0].title,
    syndicatedCopies[0].content,
    syndicatedCopies[0].source_url
  );
  assert.ok(ids.includes("arxiv:2504.12345"));

  const clustered = clusterSignalEvents([...syndicatedCopies, distinctSignal]);
  assert.equal(clustered.summary.raw_signal_count, 5);
  assert.equal(clustered.summary.unique_event_count, 2);
  assert.equal(clustered.summary.syndicated_event_count, 1);
  assert.equal(clustered.summary.max_source_multiplicity, 4);

  const paperCluster = clustered.summary.clusters.find(
    (c) => c.source_multiplicity === 4
  );
  assert.ok(paperCluster);
  assert.equal(paperCluster.signal_count, 4);
  assert.ok(paperCluster.independent_source_multiplicity >= 3);

  // Singleton syndicated event (1 unique underlying event seen 4 times) must NOT clear minOccurrences=2
  const singletonTrends = detectValidatedTrendsReport(syndicatedCopies, 2, 12);
  const oversightTrend = singletonTrends.trends.find(
    (t) => t.concept_id === "scalable_oversight" || t.concept_id === "mechanistic_interpretability"
  );
  assert.equal(oversightTrend, undefined);

  // Evidence selector picks at most 1 representative per event cluster in a single scenario
  const selected = selectEvidenceSignals([...syndicatedCopies, distinctSignal], {
    max_signals: 4,
    exclude_unverified_sources: false,
    random_seed: 99,
  });
  const selectedClusterIds = selected.map((s) => s.event_cluster_id);
  assert.equal(
    new Set(selectedClusterIds).size,
    selected.length,
    "Scenario should deduplicate syndicated event clusters before repeating a story"
  );
});

// ── 4. Full-Space 30D Gower n_eff, Bootstrap Percentile CIs & Spearman ρ ──────

test("30D Gower n_eff separates categorical variants while bootstrap percentile CIs & Spearman rank correlations are valid", () => {
  // Identical clones keep n_eff == 1
  const clones = [0, 1, 2, 3].map((i) => makeScenario(`clone-${i}`, 555));
  const cloneDetails = computeEffectiveSampleSizeDetails(clones);
  assert.equal(cloneDetails.dimensions, 30);
  assert.equal(cloneDetails.n_eff, 1);

  // Scenarios differing across categorical/off-core parameters register distinctly in 30D Gower space
  const categoricalVariants = [
    makeScenario("cat-0", 555, (p) => {
      p.ai_architecture.paradigm = "scaled_transformers";
      p.governance_regime.regulatory_model = "laissez_faire";
      p.technological_concentration.market_structure = "monopoly";
      p.economic_transformation.distribution_model = "market_concentrated";
      p.ai_capability_progression.pace = "gradual";
    }),
    makeScenario("cat-1", 555, (p) => {
      p.ai_architecture.paradigm = "neuro_symbolic";
      p.governance_regime.regulatory_model = "international_treaty";
      p.technological_concentration.market_structure = "decentralized_mesh";
      p.economic_transformation.distribution_model = "public_compute_dividends";
      p.ai_capability_progression.pace = "rapid";
    }),
    makeScenario("cat-2", 555, (p) => {
      p.ai_architecture.paradigm = "world_model_agents";
      p.governance_regime.regulatory_model = "compute_cap_regime";
      p.technological_concentration.market_structure = "competitive_ecosystem";
      p.economic_transformation.distribution_model = "post_scarcity_commons";
      p.ai_capability_progression.pace = "discontinuous";
    }),
    makeScenario("cat-3", 555, (p) => {
      p.ai_architecture.paradigm = "novel_non_transformer";
      p.governance_regime.regulatory_model = "national_licensing";
      p.technological_concentration.market_structure = "oligopoly";
      p.economic_transformation.distribution_model = "universal_basic_income";
      p.ai_capability_progression.pace = "steady";
    }),
  ];
  const catNEff = computeEffectiveSampleSize(categoricalVariants);
  assert.ok(catNEff > 3.0, `Expected 30D Gower n_eff > 3.0 for 4 categorical variants, got ${catNEff}`);

  // Spearman rho captures monotone nonlinear relationship more strongly than Pearson r
  const xs = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const ysExp = xs.map((x) => Math.exp(6 * x));
  const rho = spearmanCorrelation(xs, ysExp);
  assert.ok(Math.abs(rho - 1) < 1e-6, `Expected Spearman rho === 1 on monotone exponential, got ${rho}`);

  // Analysis suite bootstrap percentile CI bounds strictly inside [min, max] & deterministic
  const monotoneScenarios = xs.map((x, idx) =>
    makeScenario(`mono-${idx}`, 800 + idx, (p) => {
      p.ai_capability_progression.recursive_self_improvement_rate = x;
      p.economic_transformation.productivity_multiplier = Number(
        Math.min(20, 1.2 + Math.exp(3.4 * x) * 0.55).toFixed(2)
      );
      p.ai_capability_progression.horizon_years = Math.round(5 + x * 30);
    })
  );
  const suiteA = buildAnalysisSuite({
    experiments: [
      {
        id: "exp-test",
        name: "Monotone Test",
        description: null,
        generation_method: "speculative",
        status: "completed",
        configuration: {},
        random_seed: 800,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
        started_at: "2026-01-01T00:00:00.000Z",
        completed_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    scenarios: monotoneScenarios,
    signals: [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
  });
  const suiteB = buildAnalysisSuite({
    experiments: [],
    scenarios: monotoneScenarios,
    signals: [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
  });

  for (const profile of suiteA.scenario_analysis.parameter_profiles) {
    const stat = profile.all;
    assert.equal(stat.ci_method, "bootstrap_percentile");
    assert.ok(stat.min <= stat.ci95_lower);
    assert.ok(stat.ci95_lower <= stat.ci95_upper);
    assert.ok(stat.ci95_upper <= stat.max);
  }
  assert.deepEqual(
    suiteA.scenario_analysis.parameter_profiles.map((p) => p.all),
    suiteB.scenario_analysis.parameter_profiles.map((p) => p.all)
  );
  assert.ok(
    Array.isArray(suiteA.scenario_analysis.correlation_matrix.spearman_values)
  );
  assert.ok(
    suiteA.scenario_analysis.correlation_matrix.top_spearman_pairs.length > 0
  );
  const topSpearman = suiteA.scenario_analysis.correlation_matrix.top_spearman_pairs[0];
  assert.ok(Math.abs(topSpearman.rho) >= 0.99);
  assert.equal(typeof topSpearman.r, "number");
  assert.ok(Number.isFinite(topSpearman.r));
});

// ── 5. Pipeline Unification & Shared Experiment Defaults ─────────────────────

test("stateful, stateless, and HTTP genetic pipelines run cleanly with unified config/experiments.json defaults", async () => {
  const defaults = resolveExperimentDefaults();
  assert.equal(defaults.default_count, 3);
  assert.equal(defaults.default_random_seed, 200);
  assert.equal(defaults.default_multi_asi_seed, 450);

  const parents = [makeScenario("u1", 101), makeScenario("u2", 202)];

  // 1. Stateless execution supports genetic generation_method natively
  const stateless = await executeExperimentStateless({
    name: "Stateless Genetic Parity",
    generation_method: "genetic",
    parent_scenarios: parents,
    signals: [],
    generations: 2,
    population_size: 6,
    offspring_count: 2,
    random_seed: 314,
  });
  assert.equal(stateless.experiment.generation_method, "genetic");
  assert.equal(stateless.scenarios.length, 2);
  assert.ok(Array.isArray(stateless.generation_history));
  assert.ok(Array.isArray(stateless.lineage));
  assert.ok(stateless.cohort_quality?.rank_normalization_applied);
  assert.ok(stateless.diagnostic_gate);

  // 2. Stateful OasiosStore supports genetic in store.runExperiment() without throwing
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-step08-"));
  const storePath = path.join(tmpDir, "store.json");
  try {
    const tempStore = new OasiosStore(storePath);
    tempStore.ensureSeeded();
    const genExp = tempStore.createExperiment({
      name: "Stateful Genetic Parity",
      generation_method: "genetic",
      random_seed: defaults.default_random_seed,
    });
    const statefulRun = await tempStore.runExperiment(genExp.id, {
      generations: 2,
      population_size: 6,
      offspring_count: 2,
    });
    assert.equal(statefulRun.scenarios.length, 2);
    assert.equal(statefulRun.scenarios[0].generation_method, "genetic");
    assert.ok(statefulRun.generation_history && statefulRun.generation_history.length === 2);
    assert.ok(statefulRun.diagnostic_gate);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. HTTP POST /api/pipeline/execute-experiment with generation_method: "genetic" returns 200 (never 501)
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use("/api", createApiRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Unexpected server address");
    }
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;
    const resp = await fetch(`${baseUrl}/pipeline/execute-experiment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "HTTP Genetic Parity",
        generation_method: "genetic",
        parent_scenarios: parents,
        generations: 2,
        population_size: 6,
        offspring_count: 2,
        random_seed: 424,
      }),
    });
    assert.equal(resp.status, 200);
    const json = (await resp.json()) as {
      experiment: { generation_method: string };
      scenarios: ScenarioRecord[];
      publication_state: string;
    };
    assert.equal(json.experiment.generation_method, "genetic");
    assert.equal(json.scenarios.length, 2);
    assert.ok(["cleared", "flagged", "blocked"].includes(json.publication_state));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Baseline Store Bootstrap: initial corpus clears Diagnostic Publication Gates and seeds Empirical & Scorecard baselines", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-seed-gate-"));
  const storePath = path.join(tmpDir, "store.json");
  try {
    const tempStore = new OasiosStore(storePath);
    tempStore.ensureSeeded();
    await tempStore.ensureMultiAsiBaseline();

    // 1. Seeded signal corpus covers all 6 substantive AI classes with zero general_weak_signal leakage
    assert.ok(tempStore.signals.size >= 14);
    const categories = new Set([...tempStore.signals.values()].map((s) => s.classification));
    for (const expectedCat of [
      "ai_capability",
      "alignment_and_safety",
      "compute_and_hardware",
      "governance_and_policy",
      "geopolitics_and_security",
      "economic_and_labor",
    ]) {
      assert.ok(categories.has(expectedCat), `Expected seeded signals to include ${expectedCat}`);
    }
    assert.equal(categories.has("general_weak_signal"), false);

    // 2. Empirical Layer and External Validity Scorecards initialize populated with non-null Brier calibration
    assert.equal(tempStore.quantitativeObservations.length, 8);
    assert.equal(tempStore.foresightScorecards.size, 4);

    // 3. Report-level Diagnostic Gate clears cleanly with 0% boilerplate
    const suite = buildAnalysisSuite({
      experiments: [...tempStore.experiments.values()],
      signals: [...tempStore.signals.values()],
      scenarios: [...tempStore.scenarios.values()],
      validationResults: tempStore.validationResults,
      parameterSetSignals: tempStore.parameterSetSignals,
      scenarioSignals: tempStore.scenarioSignals,
      quantitativeObservations: tempStore.quantitativeObservations,
      foresightScorecards: [...tempStore.foresightScorecards.values()],
      calibrationReports: tempStore.getCalibrationReports(),
    });
    assert.equal(suite.diagnostic_gate.publication_state, "cleared");
    assert.equal(suite.diagnostic_gate.metrics.boilerplate_rate_pct, 0);
    assert.equal(suite.totals.rejected_scenarios, 0);
    assert.ok(suite.external_validity.resolved_count >= 2);
    assert.equal(suite.external_validity.prospective_resolved_count, 0);
    assert.equal(suite.external_validity.backfill_resolved_count, 2);
    assert.equal(suite.external_validity.mean_brier_score, null);
    assert.equal(typeof suite.external_validity.backfill_brier_score, "number");
    assert.equal(suite.empirical_layer.verified_observations_count, 0);
    assert.equal(suite.empirical_layer.illustrative_seed_count, 8);
    assert.equal(suite.empirical_layer.summary_status, "insufficient_data");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Multi-ASI generator supports up to 12 interacting ASI actors cleanly without schema or saturation issues", async () => {
  assert.equal(MAX_MULTI_ASI_ACTORS, 12);
  const preset = MULTI_ASI_PRESETS[0];
  const twelveActors = Array.from({ length: 12 }, (_, idx) => {
    const base = preset.asi_instances[idx % preset.asi_instances.length];
    return {
      ...base,
      id: `asi_${idx + 1}`,
      codename: `Actor-${idx + 1}`,
      sponsor_name: `Bloc-${idx + 1}`,
      capability_share: 1 / 12,
      emergence_year: 6 + idx,
    };
  });

  const result = await runMultiAsiPipeline({
    asi_instances: twelveActors,
    random_seed: 777,
    use_ollama: false,
  });

  assert.equal(result.composition.asi_instances.length, 12);
  assert.equal(result.composition.ecosystem_metrics.asi_count, 12);
  assert.equal(result.composition.interaction_edges.length, 66);
  assert.equal(result.scenarios[0].status, "validated");
  assert.ok(result.parameterSets[0].parameters.economic_transformation.productivity_multiplier < 18.0);
});

