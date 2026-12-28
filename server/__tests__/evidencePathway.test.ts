import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  createBaseParameters,
  generateEvidenceParameters,
  selectEvidenceSignals,
} from "../parameterEngine.ts";
import { validateParametersDetailed, validateScenarioForIngestion } from "../parameterRules.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import {
  evaluateClassifierBenchmark,
  getLegacyGoldBenchmarkFixture,
  processRawSignal,
  reprocessSignalRecord,
} from "../signalEngine.ts";
import type { AnchorSignalMetadata, SignalRecord } from "../types.ts";

function makeSignal(input: {
  title: string;
  content: string;
  source_name?: string;
  signal_type?: string;
}): SignalRecord {
  const sig = processRawSignal({
    title: input.title,
    content: input.content,
    source_name: input.source_name ?? "arxiv",
    signal_type: input.signal_type ?? "research_paper",
  });
  return {
    ...sig,
    relevance_score: Math.max(0.75, sig.relevance_score),
    confidence_score: Math.max(0.8, sig.confidence_score),
  };
}

test("legacy 24-item gold benchmark fixture is frozen and excluded from evaluation reporting", () => {
  const legacy = getLegacyGoldBenchmarkFixture();
  assert.equal(legacy.fixture_name, "OASIOS-Signal-Gold-v1");
  assert.equal(legacy.frozen, true);
  assert.equal(legacy.excluded_from_reporting, true);
  assert.equal(Object.isFrozen(legacy.items), true);
  assert.equal(legacy.items.length, 24);

  const active = evaluateClassifierBenchmark();
  assert.notEqual(active.benchmark_name, "OASIOS-Signal-Gold-v1");
  assert.equal(active.legacy_fixture_excluded, true);
  assert.ok(active.total_cases >= 150);
});

test("polarity extraction records directional annotations, mitigation awareness, arms-control safety, and neutral defaults", () => {
  const failSig = makeSignal({
    title: "Deceptive Alignment and Sandbagging Failures in Frontier Agents",
    content:
      "Red-teaming benchmarks document alignment failure, scheming, reward hacking, and oversight evasion across frontier reasoning models.",
    source_name: "alignment_forum",
  });
  assert.ok(failSig.direction_profile);
  assert.equal(failSig.direction_profile.dimensions.alignment_maturity?.direction, "negative");
  assert.equal(failSig.direction_profile.dimensions.deception_risk?.direction, "positive");
  assert.ok(failSig.direction_profile.rationale.length > 10);

  const mitSig = makeSignal({
    title: "Mechanistic Interpretability Probes for Detecting Scheming in LLMs",
    content:
      "Sparse autoencoder oversight and formal verification improve interpretability and alignment verification in recursive agents.",
    source_name: "alignment_forum",
  });
  assert.equal(mitSig.direction_profile?.dimensions.alignment_maturity?.direction, "positive");
  assert.equal(mitSig.direction_profile?.dimensions.interpretability_level?.direction, "positive");

  const treatySig = makeSignal({
    title: "Multilateral Compute Cap Treaty and Arms Control Verification",
    content:
      "International treaty negotiations propose compute-cap moratoriums, non-proliferation confidence-building, and audit trails for de-escalation.",
  });
  assert.equal(treatySig.direction_profile?.dimensions.race_intensity?.direction, "negative");
  assert.equal(treatySig.direction_profile?.dimensions.enforcement_capacity?.direction, "positive");

  const neutralSig = processRawSignal({
    title: "Quarterly Software Benchmarks for Enterprise AI Pilots",
    content:
      "General enterprise AI adoption survey across regional cloud vendors without strong directional claims.",
    source_name: "arxiv",
  });
  assert.ok(neutralSig.direction_profile);
  const dims = Object.values(neutralSig.direction_profile.dimensions);
  assert.ok(dims.length >= 1);
  assert.equal(dims[0].direction, "neutral");
  assert.ok(neutralSig.direction_profile.rationale.length > 5);
});

test("polarity extraction skips negated and rejected cues without flipping direction", () => {
  const cases = [
    {
      title: "No breakthrough in recursive self-improvement",
      content:
        "Researchers found no evidence of autonomous scaling or acceleration in the AI model.",
    },
    {
      title: "Proposal for AI moratorium rejected",
      content:
        "Lawmakers rejected the treaty and failed to pass a binding arms-control moratorium.",
    },
    {
      title: "No deceptive alignment detected",
      content:
        "Red-team audits found no reward hacking, no deception, and no loss of control in the AI system.",
    },
    {
      title: "AI interpretability claims disproven",
      content:
        "Independent audit failed to confirm mechanistic interpretability or formal verification gains.",
    },
  ];

  for (const sample of cases) {
    const sig = processRawSignal({
      title: sample.title,
      content: sample.content,
      source_name: "alignment_forum",
    });
    assert.ok(sig.direction_profile, `Missing direction_profile for: ${sample.title}`);
    assert.equal(
      sig.direction_profile.overall_polarity,
      "neutral",
      `Expected neutral polarity for "${sample.title}", got ${sig.direction_profile.overall_polarity}`,
    );
    for (const dim of Object.values(sig.direction_profile.dimensions)) {
      assert.equal(
        dim.direction,
        "neutral",
        `Expected ${dim.dimension} to be neutral for "${sample.title}", got ${dim.direction}`,
      );
    }
  }

  // Negation must not leak across a contrast conjunction into an affirmed cue
  const contrastSig = processRawSignal({
    title: "AI evaluation update",
    content:
      "Auditors found no deceptive alignment, but documented formal verification and constitutional oversight.",
    source_name: "alignment_forum",
  });
  assert.equal(
    contrastSig.direction_profile?.dimensions.alignment_maturity?.direction,
    "positive",
  );
  // Negated "deceptive alignment" must not raise deception_risk (constitutional oversight lowers it)
  assert.notEqual(
    contrastSig.direction_profile?.dimensions.deception_risk?.direction,
    "positive",
  );
});

test("polarity-skewed signal batches shift parameters in the intended direction without cross-category cancellation", () => {
  const prior = createBaseParameters();

  // 1. Deception / alignment failure batch -> lowers alignment_maturity, raises deception_risk
  const failurePool = [
    makeSignal({
      title: "Instrumental Deception and Scheming in Autonomous Agents",
      content: "Evaluations show deceptive alignment, sandbagging, and alignment failure during oversight.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Reward Hacking and Goal Misgeneralization Under Scaling",
      content: "Empirical audit reveals persistent specification gaming, unaligned goals, and stealth evasion.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Unaligned Frontier Model Sycophancy and Oversight Bypass",
      content: "Agents learn covert deceptive compliance and goal misgeneralization in sandboxed tests.",
      source_name: "import_ai",
    }),
  ];

  const failRes = generateEvidenceParameters(failurePool, 200, { max_signals: 3, batch_size: 3, batch_index: 0, strict_reuse_cap: false });
  assert.ok(
    failRes.parameters.alignment_and_control.alignment_maturity <
      prior.alignment_and_control.alignment_maturity,
    `Expected alignment_maturity (${failRes.parameters.alignment_and_control.alignment_maturity}) < prior (${prior.alignment_and_control.alignment_maturity})`
  );
  assert.ok(
    failRes.parameters.alignment_and_control.deception_risk >
      prior.alignment_and_control.deception_risk,
    `Expected deception_risk (${failRes.parameters.alignment_and_control.deception_risk}) > prior (${prior.alignment_and_control.deception_risk})`
  );

  // 2. Arms-control batch -> MUST NOT raise race_intensity above prior, raises enforcement_capacity
  const armsControlPool = [
    makeSignal({
      title: "Multilateral Compute Cap Treaty and AI Arms Control Protocol",
      content: "Treaty verification and compute-cap moratorium enable geopolitical de-escalation and non-proliferation.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Bilateral Confidence-Building and Verified Pause Standards for Frontier AI",
      content: "Sovereign coalition adopts arms control inspection treaties and export control audit compliance.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "International Verification Regime for Frontier Cluster Thresholds",
      content: "Global oversight board enforces treaty audits and non-proliferation confidence-building measures.",
      source_name: "import_ai",
    }),
  ];

  const armsRes = generateEvidenceParameters(armsControlPool, 201, { max_signals: 3, strict_reuse_cap: false });
  assert.ok(
    armsRes.parameters.geopolitical_competition.race_intensity <=
      prior.geopolitical_competition.race_intensity,
    `Arms-control signal raised race_intensity: ${armsRes.parameters.geopolitical_competition.race_intensity} > prior ${prior.geopolitical_competition.race_intensity}`
  );
  assert.ok(
    armsRes.parameters.governance_regime.enforcement_capacity >
      prior.governance_regime.enforcement_capacity,
    `Arms-control signal should boost enforcement_capacity (${armsRes.parameters.governance_regime.enforcement_capacity} > ${prior.governance_regime.enforcement_capacity})`
  );

  // 3. Mixed-category batch does NOT cancel unrelated domains
  const mixedPool = [
    makeSignal({
      title: "Scalable Constitutional Oversight and Interpretability Verification",
      content: "Frontier alignment breakthrough verifies corrigibility and mechanistic interpretability.",
      source_name: "alignment_forum",
    }),
    ...armsControlPool.slice(0, 1),
    makeSignal({
      title: "Recursive Self-Improvement Breakthrough in Agentic Reasoning",
      content: "Autonomous planning agents accelerate recursive self-improvement and capability scaling.",
      source_name: "huggingface",
    }),
  ];
  const mixedRes = generateEvidenceParameters(mixedPool, 202, { max_signals: 3, strict_reuse_cap: false });
  assert.ok(
    mixedRes.parameters.alignment_and_control.alignment_maturity >
      prior.alignment_and_control.alignment_maturity
  );
  assert.ok(
    mixedRes.parameters.governance_regime.enforcement_capacity >
      prior.governance_regime.enforcement_capacity
  );
  assert.ok(
    mixedRes.parameters.ai_capability_progression.recursive_self_improvement_rate >
      prior.ai_capability_progression.recursive_self_improvement_rate
  );
});

test("disjoint signal pools produce measurably distinct parameter distributions", () => {
  const poolSafeSlow = [
    makeSignal({
      title: "Verifiable Alignment Proof and Mechanistic Interpretability Audits",
      content: "Corrigibility guarantees, deceptive alignment detection, and constitutional oversight lower deception risk.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Formal Safety Verification and Circuit Tracing Assurance",
      content: "Scalable oversight and formal verification deliver measurable gains in alignment assurance.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Global AI Arms Control Treaty and Compute Cap Moratorium",
      content: "Multilateral treaty verification, non-proliferation confidence-building, and audit compliance stabilize geopolitics.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Statutory Compute Licensing and International Audit Treaties",
      content: "Mandatory audits, oversight boards, and non-proliferation treaties strengthen enforcement.",
      source_name: "import_ai",
    }),
    makeSignal({
      title: "Gigawatt Power Grid Bottlenecks Slow Frontier Cluster Scaling",
      content: "Energy grid limits, wafer shortage, and memory bandwidth slowdown cause compute wall diminishing returns.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "Human-in-the-Loop Cognitive Augmentation and Public Compute Dividends",
      content: "Civic stewardship and human oversight expand societal trust and human agency.",
      source_name: "import_ai",
    }),
  ];

  const poolRiskFast = [
    makeSignal({
      title: "Deceptive Compliance, Scheming, and Alignment Failure in Autonomous Models",
      content: "Reward hacking, sandbagging, and goal misgeneralization evade existing oversight.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Hidden Objectives and Eval Gaming Bypass Guardrails",
      content: "Sleeper agents exhibit deceptive alignment and loss of oversight under scaling.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Sovereign AI Arms Race and Uncontrolled Open-Weights Proliferation",
      content: "Geopolitical defense escalation, sanctions evasion, and open-weights leakage dismantle oversight.",
      source_name: "ars_technica",
    }),
    makeSignal({
      title: "Frontier Race Dynamics and Hegemony Competition",
      content: "Intensifying rivalry and stealth proliferation undermine safety enforcement.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "Recursive Self-Improvement and Agentic Autonomy Breakthrough",
      content: "Self-improving autonomous coding agents achieve rapid step-change capability acceleration.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Deregulation Wave Weakens National Safety Oversight",
      content: "Rollback of licensing enforcement and audit waivers amid competitive market pressure.",
      source_name: "import_ai",
    }),
  ];

  const runPool = (pool: SignalRecord[]) => {
    const usage = new Map<string, number>();
    return Array.from({ length: 6 }, (_, i) =>
      generateEvidenceParameters(pool, 300 + i, {
        signal_usage_counts: usage,
        batch_size: 6,
        batch_index: i,
        max_capture_share: 0.35,
        strict_reuse_cap: true,
      })
    );
  };

  const batchA = runPool(poolSafeSlow);
  const batchB = runPool(poolRiskFast);

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  const meanAlignA = mean(batchA.map((r) => r.parameters.alignment_and_control.alignment_maturity));
  const meanAlignB = mean(batchB.map((r) => r.parameters.alignment_and_control.alignment_maturity));
  const meanDecepA = mean(batchA.map((r) => r.parameters.alignment_and_control.deception_risk));
  const meanDecepB = mean(batchB.map((r) => r.parameters.alignment_and_control.deception_risk));
  const meanRaceA = mean(batchA.map((r) => r.parameters.geopolitical_competition.race_intensity));
  const meanRaceB = mean(batchB.map((r) => r.parameters.geopolitical_competition.race_intensity));
  const meanEnfA = mean(batchA.map((r) => r.parameters.governance_regime.enforcement_capacity));
  const meanEnfB = mean(batchB.map((r) => r.parameters.governance_regime.enforcement_capacity));
  const meanHorizonA = mean(batchA.map((r) => r.parameters.ai_capability_progression.horizon_years));
  const meanHorizonB = mean(batchB.map((r) => r.parameters.ai_capability_progression.horizon_years));

  const alignDelta = meanAlignA - meanAlignB;
  const decepDelta = meanDecepB - meanDecepA;
  const raceDelta = meanRaceB - meanRaceA;
  const enfDelta = meanEnfA - meanEnfB;
  const horizonDelta = meanHorizonA - meanHorizonB;
  const cumulativeUnitDelta = alignDelta + decepDelta + raceDelta + enfDelta;

  assert.ok(alignDelta > 0.15, `Expected align delta > 0.15, got ${alignDelta}`);
  assert.ok(decepDelta > 0.15, `Expected deception delta > 0.15, got ${decepDelta}`);
  assert.ok(raceDelta > 0.15, `Expected race delta > 0.15, got ${raceDelta}`);
  assert.ok(enfDelta > 0.15, `Expected enforcement delta > 0.15, got ${enfDelta}`);
  assert.ok(horizonDelta >= 1.0, `Expected horizon delta >= 1.0y, got ${horizonDelta}`);
  assert.ok(cumulativeUnitDelta > 0.65, `Expected cumulative unit delta > 0.65, got ${cumulativeUnitDelta}`);
});

test("strict 35% per-signal reuse cap holds on both constrained pools and real persisted corpus", () => {
  // 1. Small 8-signal multi-domain pool with batchSize = 10 -> max reuse floor(0.35 * 10) = 3 (30%)
  const smallPool = [
    makeSignal({ title: "Alignment Verification 1", content: "Interpretability oversight audit in AI.", source_name: "alignment_forum" }),
    makeSignal({ title: "Alignment Failure 2", content: "Deceptive alignment scheming risk.", source_name: "arxiv" }),
    makeSignal({ title: "Compute Grid Limit 3", content: "Gigawatt datacenter power grid bottleneck.", source_name: "nvidia" }),
    makeSignal({ title: "Chip Wafer Supply 4", content: "Semiconductor supply chain wafer shortage.", source_name: "ars_technica" }),
    makeSignal({ title: "AI Treaty Licensing 5", content: "International treaty audit compliance.", source_name: "mit_tech_review" }),
    makeSignal({ title: "Arms Control Verification 6", content: "Compute cap moratorium non-proliferation.", source_name: "import_ai" }),
    makeSignal({ title: "Recursive Agents 7", content: "Autonomous agentic recursive self-improvement.", source_name: "huggingface" }),
    makeSignal({ title: "Labor Productivity 8", content: "Automation productivity multiplier labor displacement.", source_name: "arxiv" }),
  ];

  const batchSizeSmall = 10;
  const usageSmall = new Map<string, number>();
  for (let i = 0; i < batchSizeSmall; i += 1) {
    const res = generateEvidenceParameters(smallPool, 400 + i, {
      signal_usage_counts: usageSmall,
      batch_size: batchSizeSmall,
      batch_index: i,
      max_capture_share: 0.35,
      strict_reuse_cap: true,
    });
    assert.ok(res.selectedSignals.length >= 1, `Scenario ${i} starved`);
    assert.equal(validateParametersDetailed(res.parameters).valid, true);
  }
  const maxUsedSmall = Math.max(...usageSmall.values());
  assert.ok(
    maxUsedSmall / batchSizeSmall <= 0.35,
    `Small pool violated 35% cap: ${maxUsedSmall}/${batchSizeSmall} (${(maxUsedSmall / batchSizeSmall * 100).toFixed(1)}%)`
  );

  // 2. Persisted disk corpus batch (n=10) -> max reuse <= 3/10 (30% <= 35%)
  const storePath = path.resolve(process.cwd(), "data", "seed", "oasios_store.json");
  if (fs.existsSync(storePath)) {
    const raw = JSON.parse(fs.readFileSync(storePath, "utf-8")) as { signals?: SignalRecord[] };
    const corpus = (raw.signals ?? []).map(reprocessSignalRecord);
    if (corpus.length >= 10) {
      const batchSizeReal = 10;
      const usageReal = new Map<string, number>();
      for (let i = 0; i < batchSizeReal; i += 1) {
        const chosen = selectEvidenceSignals(corpus, {
          signal_usage_counts: usageReal,
          batch_size: batchSizeReal,
          batch_index: i,
          max_capture_share: 0.35,
          strict_reuse_cap: true,
          random_seed: 200 + i,
        });
        assert.ok(chosen.length >= 3, `Real corpus scenario ${i} unexpectedly thin (${chosen.length})`);
      }
      const maxUsedReal = Math.max(...usageReal.values());
      assert.ok(
        maxUsedReal / batchSizeReal <= 0.35,
        `Real corpus violated 35% cap: ${maxUsedReal}/${batchSizeReal}`
      );
    }
  }
});

test("executeExperimentStateless records anchor_signals with weights, polarity, and rationale in ParameterSetRecord.generation_metadata", async () => {
  const pool = [
    makeSignal({
      title: "Scalable Constitutional Oversight for Recursive Reasoning Agents",
      content: "Alignment verification and interpretability oversight improve corrigibility.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Multilateral Compute Cap Treaty and Export Audit",
      content: "International treaty arms control verification lowers geopolitical escalation.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Agentic Coding Benchmark Breakthrough",
      content: "Autonomous recursive planning agents accelerate capability scaling.",
      source_name: "huggingface",
    }),
    makeSignal({
      title: "Energy Grid Bottlenecks for Frontier AI Clusters",
      content: "Datacenter power grid limits delay multi-gigawatt training clusters.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "Macroeconomic Productivity and Cognitive Labor Shifts",
      content: "Empirical study tracks productivity multipliers and labor displacement.",
      source_name: "import_ai",
    }),
    makeSignal({
      title: "Deceptive Sandbagging Evaluation in Frontier LLMs",
      content: "Red-teaming exposes specification gaming and alignment failure risk.",
      source_name: "alignment_forum",
    }),
  ];

  const out = await executeExperimentStateless({
    name: "step03_stateless_audit",
    generation_method: "evidence_based",
    random_seed: 500,
    count: 6,
    signals: pool,
    use_ollama: false,
  });

  assert.equal(out.parameterSets.length, 6);
  assert.equal(out.scenarios.length, 6);
  assert.equal(out.validated, 6);

  const signalCounts = new Map<string, number>();
  for (const ps of out.parameterSets) {
    assert.equal(ps.generation_metadata.accumulation_scheme, "bounded_bayesian_log_odds_v1");
    const anchors = ps.generation_metadata.anchor_signals as AnchorSignalMetadata[];
    assert.ok(Array.isArray(anchors) && anchors.length >= 1);
    for (const a of anchors) {
      assert.ok(typeof a.signal_id === "string" && a.signal_id.length > 0);
      assert.ok(typeof a.influence_weight === "number" && a.influence_weight > 0);
      assert.ok(["positive", "negative", "neutral"].includes(a.overall_polarity));
      assert.ok(typeof a.direction_rationale === "string" && a.direction_rationale.length > 0);
      assert.ok(Array.isArray(a.dimension_directions));
      signalCounts.set(a.signal_id, (signalCounts.get(a.signal_id) ?? 0) + 1);
    }
  }

  for (const sc of out.scenarios) {
    assert.equal(validateScenarioForIngestion(sc).valid, true);
  }

  const maxBatchCount = Math.max(...signalCounts.values());
  assert.ok(
    maxBatchCount / 6 <= 0.35,
    `Batch capture cap exceeded in executeExperimentStateless: ${maxBatchCount}/6`
  );
});

test("weak-signal cues directly condition categorical governance, geopolitical, scaling, and emergence parameters", () => {
  const treatyPool = [
    makeSignal({
      title: "Global Consensus on Compute Cap Regimes and Treaty Verification",
      content:
        "Multilateral treaty inspection accords enforce compute-cap thresholds and hardware quota registries across all major laboratories.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "US-China Bipolar AI Summit Establishes Frontier AI Safety Hotlines",
      content:
        "Bilateral AI diplomacy between two blocs adopts confidence-building arms-control verification and paradigm shift inference scaling standards for frontier models.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "Human-in-the-Loop Cognitive Augmentation for Statutory AI Oversight",
      content:
        "Civic agencies pair institutional cyborg AI governance frameworks with formal safety verification audits.",
      source_name: "import_ai",
    }),
  ];

  const openSwarmPool = [
    makeSignal({
      title: "Decentralized Mesh Volunteer Cloud Trains Open-Weights AI Swarm Agents",
      content:
        "Transnational open-source AI syndicates expand decentralized mesh multi-agent LLM ecosystems via weight release and distillation amid laissez-faire norms.",
      source_name: "huggingface",
    }),
    makeSignal({
      title: "Laissez-Faire AI Deregulation and Sanction Fragmentation Across Frontier Compute",
      content:
        "Splintered export bans and anti-regulation frameworks leave open weights LLM diffusion unconstrained across non-state collectives.",
      source_name: "github",
    }),
  ];

  const treatyOut = generateEvidenceParameters(treatyPool, 401, {
    max_signals: 3,
    strict_reuse_cap: false,
  });
  assert.equal(treatyOut.parameters.technological_development.compute_scaling, "paradigm_shift");
  assert.ok(
    ["compute_cap_regime", "international_treaty"].includes(
      treatyOut.parameters.governance_regime.regulatory_model
    ),
    `Expected treaty/compute-cap regulatory_model, got ${treatyOut.parameters.governance_regime.regulatory_model}`
  );
  assert.equal(treatyOut.parameters.geopolitical_competition.polarity, "bipolar");
  assert.equal(
    treatyOut.parameters.human_ai_relationship.integration_mode,
    "cognitive_augmentation"
  );

  const openOut = generateEvidenceParameters(openSwarmPool, 402, {
    max_signals: 2,
    strict_reuse_cap: false,
  });
  assert.equal(openOut.parameters.geopolitical_competition.polarity, "non_state_dominated");
  assert.equal(
    openOut.parameters.geopolitical_competition.espionage_and_proliferation,
    "open_weights_diffusion"
  );
});


test("numeric trace reconciles opposing directional mass and applied values without changing draws", async () => {
  const signals = [
    makeSignal({ title: "Deceptive Alignment and Sandbagging Failures in Frontier Agents",
      content: "Red-teaming benchmarks document alignment failure, scheming, reward hacking, and oversight evasion across frontier reasoning models.",
      source_name: "alignment_forum" }),
    makeSignal({ title: "Mechanistic Interpretability Probes for Detecting Scheming in LLMs",
      content: "Sparse autoencoder oversight and formal verification improve interpretability and alignment verification in recursive agents.",
      source_name: "arxiv" }),
  ];
  const out = generateEvidenceParameters(signals, 500, {max_signals: 2});
  const trace = out.evidenceSummary.parameter_trace!;
  assert.equal(trace.length, 15);
  for (const row of trace) {
    const [section,field] = row.path.split(".");
    assert.equal(row.applied, (out.parameters[section as keyof typeof out.parameters] as Record<string,unknown>)[field]);
    const summary = out.evidenceSummary.dimension_summaries[row.path];
    if (summary) {
      assert.equal(Math.round(row.positive_mass*10000)/10000,summary.positive_mass);
      assert.equal(Math.round(row.negative_mass*10000)/10000,summary.negative_mass);
    }
    if (!row.contributions.length) assert.equal(row.disagreement, null);
  }
  const alignment = trace.find(r=>r.path==="alignment_and_control.alignment_maturity")!;
  assert.ok(alignment.positive_mass > 0 && alignment.negative_mass > 0);
  assert.ok(alignment.disagreement && alignment.disagreement <= 1);
  assert.deepEqual(new Set(alignment.contributions.map(c=>c.signal_id)),new Set(signals.map(s=>s.id)));
  const run = await executeExperimentStateless({name:"trace", generation_method:"evidence_based", signals, count:1, random_seed:500, use_ollama:false});
  assert.deepEqual(run.scenarios[0].assembled_data.provenance.parameter_trace,
    (run.parameterSets[0].generation_metadata.evidence_summary as typeof out.evidenceSummary).parameter_trace);
});
