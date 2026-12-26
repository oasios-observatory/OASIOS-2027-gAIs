import { summarizeDirections, type Contribution, type ParameterTrace } from "./evidenceTrace.ts";
import {
  getSourceGovernance,
  getSourceReviewWeightMultiplier,
  UNVERIFIED_SOURCE_REVIEW_STATUSES,
} from "./feedConnectors.ts";
import {
  repairCrossFieldRules,
  validateParameters,
} from "./parameterRules.ts";
import { SeededRandom } from "./prng.ts";
import {
  clusterSignalEvents,
  extractSignalDirectionProfile,
} from "./signalEngine.ts";
import { isIllustrativeSeedSignal } from "./illustrativeSeedSignals.ts";
import type {
  AnchorSignalMetadata,
  EvidencePolarity,
  GenerationMethod,
  ParameterConfig,
  ScenarioSpecification,
  SignalDirectionProfile,
  SignalRecord,
} from "./types.ts";

export { validateParameters };

function sampleFloat(rng: SeededRandom, low: number, high: number): number {
  return Math.round(rng.uniform(low, high) * 1000) / 1000;
}

function clampUnit(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

function logit(p: number): number {
  const safe = Math.max(0.01, Math.min(0.99, p));
  return Math.log(safe / (1 - safe));
}

function logistic(x: number): number {
  if (x >= 30) return 1;
  if (x <= -30) return 0;
  return 1 / (1 + Math.exp(-x));
}

export function generateSpeculativeParameters(
  randomSeed: number | null = null,
  enforceCoherence = true
): ParameterConfig {
  const rng = new SeededRandom(randomSeed);

  const pace = rng.choice(["gradual", "steady", "rapid", "discontinuous"] as const);
  let rsiRate: number;
  let horizonYears: number;
  if (enforceCoherence && pace === "discontinuous") {
    rsiRate = sampleFloat(rng, 0.65, 1.0);
    horizonYears = rng.randint(2, 12);
  } else if (enforceCoherence && pace === "gradual") {
    rsiRate = sampleFloat(rng, 0.05, 0.45);
    horizonYears = rng.randint(15, 45);
  } else {
    rsiRate = sampleFloat(rng, 0.1, 0.9);
    horizonYears = rng.randint(3, 35);
  }

  const computeScaling = rng.choice([
    "plateauing",
    "linear",
    "exponential",
    "paradigm_shift",
  ] as const);
  const algorithmicEfficiency = sampleFloat(rng, 0.1, 0.95);
  const hardwareBottleneck = rng.choice([
    "none",
    "energy",
    "semiconductor_supply",
    "memory_bandwidth",
  ] as const);

  const paradigm = rng.choice([
    "scaled_transformers",
    "neuro_symbolic",
    "world_model_agents",
    "hybrid_collective",
    "novel_non_transformer",
  ] as const);
  const agenticAutonomy = sampleFloat(rng, 0.15, 0.98);
  const interpretabilityLevel =
    enforceCoherence && paradigm === "neuro_symbolic"
      ? sampleFloat(rng, 0.45, 0.95)
      : sampleFloat(rng, 0.05, 0.85);

  const automationDisplacement = sampleFloat(rng, 0.1, 0.95);
  const productivityMultiplier = Math.round(rng.uniform(1.2, 15.0) * 100) / 100;
  const distributionModel = rng.choice([
    "market_concentrated",
    "universal_basic_income",
    "public_compute_dividends",
    "post_scarcity_commons",
  ] as const);

  const regulatoryModel = rng.choice([
    "laissez_faire",
    "industry_self_regulation",
    "national_licensing",
    "international_treaty",
    "compute_cap_regime",
  ] as const);
  const enforcementCapacity =
    enforceCoherence && regulatoryModel === "laissez_faire"
      ? sampleFloat(rng, 0.05, 0.4)
      : sampleFloat(rng, 0.25, 0.95);
  const internationalCoordination = rng.choice([
    "fragmented",
    "bilateral",
    "multilateral_partial",
    "global_consensus",
  ] as const);

  const alignmentMaturity = sampleFloat(rng, 0.05, 0.95);
  let corrigibility: ParameterConfig["alignment_and_control"]["corrigibility"];
  let deceptionRisk: number;
  if (enforceCoherence && alignmentMaturity >= 0.7) {
    corrigibility = rng.choice(["verified_corrigible", "conditionally_stable"] as const);
    deceptionRisk = sampleFloat(rng, 0.02, 0.35);
  } else if (enforceCoherence && alignmentMaturity < 0.3) {
    corrigibility = rng.choice(["fragile", "unaligned"] as const);
    deceptionRisk = sampleFloat(rng, 0.45, 0.95);
  } else {
    corrigibility = rng.choice([
      "verified_corrigible",
      "conditionally_stable",
      "fragile",
      "unaligned",
    ] as const);
    deceptionRisk =
      corrigibility === "verified_corrigible"
        ? sampleFloat(rng, 0.05, 0.45)
        : sampleFloat(rng, 0.15, 0.85);
  }

  const raceIntensity = sampleFloat(rng, 0.1, 0.98);
  const polarity = rng.choice([
    "unipolar",
    "bipolar",
    "multipolar",
    "non_state_dominated",
  ] as const);
  const espionageAndProliferation = rng.choice([
    "contained",
    "moderate_leakage",
    "open_weights_diffusion",
    "uncontrolled",
  ] as const);

  const integrationMode = rng.choice([
    "tool_assistance",
    "cognitive_augmentation",
    "delegated_governance",
    "marginalization",
    "symbiotic_coevolution",
  ] as const);
  const humanAgency =
    enforceCoherence && integrationMode === "marginalization"
      ? sampleFloat(rng, 0.05, 0.35)
      : sampleFloat(rng, 0.25, 0.95);
  const societalTrust = sampleFloat(rng, 0.1, 0.9);

  const marketStructure = rng.choice([
    "monopoly",
    "oligopoly",
    "competitive_ecosystem",
    "decentralized_mesh",
  ] as const);
  let frontierActorCount: number;
  let openSourceViability: number;
  if (marketStructure === "monopoly") {
    frontierActorCount = 1;
    openSourceViability = sampleFloat(rng, 0.05, 0.35);
  } else if (marketStructure === "oligopoly") {
    frontierActorCount = polarity === "unipolar" ? rng.randint(1, 3) : rng.randint(2, 6);
    openSourceViability = sampleFloat(rng, 0.15, 0.6);
  } else if (marketStructure === "competitive_ecosystem") {
    frontierActorCount = polarity === "unipolar" ? rng.randint(3, 5) : rng.randint(5, 25);
    openSourceViability = sampleFloat(rng, 0.4, 0.85);
  } else {
    frontierActorCount = polarity === "unipolar" ? rng.randint(3, 6) : rng.randint(10, 60);
    openSourceViability = sampleFloat(rng, 0.65, 0.98);
  }

  const emergenceMode = rng.choice([
    "single_system_breakout",
    "distributed_collective_intelligence",
    "institutional_cyborg_network",
    "constrained_oracle_architecture",
  ] as const);
  const takeoffSpeed =
    enforceCoherence && horizonYears < 10
      ? rng.choice(["moderate_years", "hard_months", "acute_days"] as const)
      : rng.choice([
          "soft_multi_decade",
          "moderate_years",
          "hard_months",
          "acute_days",
        ] as const);
  const strategicDecisiveness = sampleFloat(rng, 0.2, 0.98);

  const params: ParameterConfig = {
    ai_capability_progression: {
      pace,
      recursive_self_improvement_rate: rsiRate,
      horizon_years: horizonYears,
    },
    technological_development: {
      compute_scaling: computeScaling,
      algorithmic_efficiency_gain: algorithmicEfficiency,
      hardware_bottleneck: hardwareBottleneck,
    },
    ai_architecture: {
      paradigm,
      agentic_autonomy: agenticAutonomy,
      interpretability_level: interpretabilityLevel,
    },
    economic_transformation: {
      automation_displacement: automationDisplacement,
      productivity_multiplier: productivityMultiplier,
      distribution_model: distributionModel,
    },
    governance_regime: {
      regulatory_model: regulatoryModel,
      enforcement_capacity: enforcementCapacity,
      international_coordination: internationalCoordination,
    },
    alignment_and_control: {
      alignment_maturity: alignmentMaturity,
      corrigibility,
      deception_risk: deceptionRisk,
    },
    geopolitical_competition: {
      race_intensity: raceIntensity,
      polarity,
      espionage_and_proliferation: espionageAndProliferation,
    },
    human_ai_relationship: {
      integration_mode: integrationMode,
      human_agency_preservation: humanAgency,
      societal_trust: societalTrust,
    },
    technological_concentration: {
      market_structure: marketStructure,
      open_source_viability: openSourceViability,
      frontier_actor_count: frontierActorCount,
    },
    asi_emergence: {
      emergence_mode: emergenceMode,
      takeoff_speed: takeoffSpeed,
      strategic_decisiveness: strategicDecisiveness,
    },
  };

  if (enforceCoherence) {
    repairCrossFieldRules(params);
  }

  const check = validateParameters(params);
  if (!check.valid) {
    throw new Error(`Generated speculative parameters failed validation: ${check.errors.join("; ")}`);
  }
  return params;
}

/**
 * Documented Baseline Prior (theta_0) for Bounded Bayesian Log-Odds Updating.
 * Neutral/moderate prior values across all dimensions before signal evidence is applied.
 */
export function createBaseParameters(): ParameterConfig {
  return {
    ai_capability_progression: {
      pace: "steady",
      recursive_self_improvement_rate: 0.45,
      horizon_years: 12,
    },
    technological_development: {
      compute_scaling: "linear",
      algorithmic_efficiency_gain: 0.45,
      hardware_bottleneck: "none",
    },
    ai_architecture: {
      paradigm: "hybrid_collective",
      agentic_autonomy: 0.45,
      interpretability_level: 0.5,
    },
    economic_transformation: {
      automation_displacement: 0.45,
      productivity_multiplier: 3.5,
      distribution_model: "public_compute_dividends",
    },
    governance_regime: {
      regulatory_model: "national_licensing",
      enforcement_capacity: 0.5,
      international_coordination: "multilateral_partial",
    },
    alignment_and_control: {
      alignment_maturity: 0.5,
      corrigibility: "conditionally_stable",
      deception_risk: 0.35,
    },
    geopolitical_competition: {
      race_intensity: 0.55,
      polarity: "multipolar",
      espionage_and_proliferation: "moderate_leakage",
    },
    human_ai_relationship: {
      integration_mode: "cognitive_augmentation",
      human_agency_preservation: 0.55,
      societal_trust: 0.5,
    },
    technological_concentration: {
      market_structure: "oligopoly",
      open_source_viability: 0.45,
      frontier_actor_count: 4,
    },
    asi_emergence: {
      emergence_mode: "distributed_collective_intelligence",
      takeoff_speed: "moderate_years",
      strategic_decisiveness: 0.5,
    },
  };
}

const UNIT_FLOAT_PATHS: Array<[keyof ParameterConfig, string]> = [
  ["ai_capability_progression", "recursive_self_improvement_rate"],
  ["technological_development", "algorithmic_efficiency_gain"],
  ["ai_architecture", "agentic_autonomy"],
  ["ai_architecture", "interpretability_level"],
  ["economic_transformation", "automation_displacement"],
  ["governance_regime", "enforcement_capacity"],
  ["alignment_and_control", "alignment_maturity"],
  ["alignment_and_control", "deception_risk"],
  ["geopolitical_competition", "race_intensity"],
  ["human_ai_relationship", "human_agency_preservation"],
  ["human_ai_relationship", "societal_trust"],
  ["technological_concentration", "open_source_viability"],
  ["asi_emergence", "strategic_decisiveness"],
];

// Bounded Bayesian log-odds parameters:
//   log_odds(theta_d) = logit(theta_{0,d}) + L_MAX * tanh(rawDelta_d / L_MAX) + weakPrior + contentNoise
const BAYESIAN_LOG_ODDS_CAP = 2.6;
const BAYESIAN_UNIT_GAIN = 1.85;
const HORIZON_DELTA_CAP = 20.0;
const HORIZON_GAIN = 11.5;
const PRODUCTIVITY_DELTA_CAP = 11.5;
const PRODUCTIVITY_GAIN = 4.4;
const DEFAULT_MAX_CAPTURE_SHARE = 0.35;

export interface EvidenceOptions {
  classification?: string | null;
  source_name?: string | null;
  min_relevance?: number | null;
  max_signals?: number | null;
  evidence_weight?: number | null;
  random_seed?: number | null;
  signal_usage_counts?: Map<string, number>;
  global_signal_usage_counts?: Map<string, number>;
  max_signal_reuse?: number | null;
  batch_size?: number | null;
  batch_index?: number | null;
  max_capture_share?: number | null;
  strict_reuse_cap?: boolean | null;
  exclude_unverified_sources?: boolean | null;
  include_illustrative_signals?: boolean | null;
  focal_stratum_mode?: "balanced" | "domain_stratified" | null;
}

export interface EvidenceAccumulationSummary {
  parameter_trace?: ParameterTrace[];
  scheme: "bounded_bayesian_log_odds_v1";
  log_odds_cap: number;
  evidence_weight: number;
  selected_count: number;
  distinct_classifications: number;
  distinct_independence_groups: number;
  dimension_summaries: Record<
    string,
    {
      prior: number;
      posterior: number;
      raw_log_odds_delta: number;
      bounded_log_odds_delta: number;
      positive_mass: number;
      negative_mass: number;
      neutral_count: number;
      disagreement: number;
    }
  >;
}

const UNVERIFIED_GOVERNANCE_STATUSES = UNVERIFIED_SOURCE_REVIEW_STATUSES;

function governanceWeightMultiplier(reviewStatus: string): number {
  return getSourceReviewWeightMultiplier(reviewStatus);
}

function roundRobinStratifiedPick(
  candidatePool: SignalRecord[],
  cap: number,
  usageCounts: Map<string, number> | undefined,
  globalUsageCounts: Map<string, number> | undefined,
  maxReuse: number,
  batchIndex: number,
  rng: SeededRandom,
  focalStratumMode: "balanced" | "domain_stratified" = "balanced"
): SignalRecord[] {
  if (candidatePool.length === 0 || cap <= 0) return [];

  const preferredPolarity =
    batchIndex % 2 === 0 ? "positive" : "negative";

  const scored = candidatePool.map((sig) => {
    const base =
      Math.max(0.05, sig.relevance_score ?? 0.3) *
      (0.5 + 0.5 * Math.max(0.15, sig.confidence_score ?? 0.3));
    const used = usageCounts?.get(sig.id) ?? 0;
    const globalUsed = globalUsageCounts?.get(sig.id) ?? 0;
    const batchFactor = 1 / (1 + 1.5 * used);
    const globalFactor = 1 / (1 + 0.35 * globalUsed);
    const jitter = 0.8 + rng.uniform(0, 0.4);
    const gov = getSourceGovernance(sig.source_name);
    const govBonus = governanceWeightMultiplier(gov.review_status);
    const sigPol = sig.direction_profile?.overall_polarity ?? "neutral";
    const polarityBonus =
      focalStratumMode === "domain_stratified" && sigPol === preferredPolarity
        ? 1.35
        : 1.0;
    return {
      sig,
      used,
      globalUsed,
      sigPol,
      eventClusterId: sig.event_cluster_id ?? sig.content_hash,
      independenceGroup: gov.independence_group,
      weight: base * batchFactor * globalFactor * jitter * govBonus * polarityBonus,
    };
  });

  // Sort least-used in current batch first, then globally least-used, then composite weight
  scored.sort((a, b) => {
    if (a.used !== b.used) return a.used - b.used;
    if (a.globalUsed !== b.globalUsed) return a.globalUsed - b.globalUsed;
    return b.weight - a.weight;
  });

  // Domain-stratified round-robin across classifications & independence groups
  const byDomain = new Map<string, typeof scored>();
  for (const item of scored) {
    const arr = byDomain.get(item.sig.classification) ?? [];
    arr.push(item);
    byDomain.set(item.sig.classification, arr);
  }
  const sortedDomains = [...byDomain.keys()].sort();
  const rot = sortedDomains.length > 0 ? Math.abs(batchIndex) % sortedDomains.length : 0;
  const domains =
    focalStratumMode === "domain_stratified"
      ? [...sortedDomains.slice(rot), ...sortedDomains.slice(0, rot)]
      : (() => {
          const shuffled = rng.shuffle([...sortedDomains]);
          const sRot = shuffled.length > 0 ? Math.abs(batchIndex) % shuffled.length : 0;
          return [...shuffled.slice(sRot), ...shuffled.slice(0, sRot)];
        })();

  const chosen: SignalRecord[] = [];
  const chosenIds = new Set<string>();
  const chosenEventClusters = new Set<string>();
  const groupCounts = new Map<string, number>();

  const tryPickFromBucket = (
    dom: string,
    maxGroupPerScenario: number,
    preferPolarityMatch = false,
    preferUniqueCluster = true
  ): boolean => {
    const bucket = byDomain.get(dom) ?? [];
    const idx = bucket.findIndex(
      (item) =>
        !chosenIds.has(item.sig.id) &&
        (!preferUniqueCluster || !chosenEventClusters.has(item.eventClusterId)) &&
        (usageCounts?.get(item.sig.id) ?? 0) < maxReuse &&
        (groupCounts.get(item.independenceGroup) ?? 0) < maxGroupPerScenario &&
        (!preferPolarityMatch || item.sigPol === preferredPolarity)
    );
    if (idx < 0) return false;
    const picked = bucket[idx];
    chosen.push(picked.sig);
    chosenIds.add(picked.sig.id);
    chosenEventClusters.add(picked.eventClusterId);
    groupCounts.set(
      picked.independenceGroup,
      (groupCounts.get(picked.independenceGroup) ?? 0) + 1
    );
    return true;
  };

  if (focalStratumMode === "domain_stratified" && domains.length >= 2 && cap >= 2) {
    const focalDomain = domains[0];
    const focalTarget = Math.min(cap, Math.max(2, Math.ceil(cap * 0.65)));
    while (chosen.length < focalTarget) {
      const picked =
        tryPickFromBucket(focalDomain, 2, true, true) ||
        tryPickFromBucket(focalDomain, 2, false, true) ||
        tryPickFromBucket(focalDomain, Number.POSITIVE_INFINITY, false, true);
      if (!picked) break;
    }
  }

  // Pass 1: domain round-robin prioritizing unseen / low-duplication independence groups & distinct event clusters
  let progressed = true;
  while (chosen.length < cap && progressed) {
    progressed = false;
    for (const dom of domains) {
      if (chosen.length >= cap) break;
      if (
        (focalStratumMode === "domain_stratified" && tryPickFromBucket(dom, 1, true, true)) ||
        tryPickFromBucket(dom, 1, false, true) ||
        tryPickFromBucket(dom, 2, false, true)
      ) {
        progressed = true;
      }
    }
  }

  // Pass 2: relax independence-group limit while strictly maintaining distinct event clusters
  // so syndicated copies of the same underlying event never double-count within one scenario
  progressed = true;
  while (chosen.length < cap && progressed) {
    progressed = false;
    for (const dom of domains) {
      if (chosen.length >= cap) break;
      if (tryPickFromBucket(dom, Number.POSITIVE_INFINITY, false, true)) {
        progressed = true;
      }
    }
  }

  return chosen;
}

export function selectEvidenceSignals(
  allSignals: SignalRecord[],
  options: EvidenceOptions = {}
): SignalRecord[] {
  const requestedCap = Math.min(20, Math.max(1, options.max_signals ?? 8));
  if (requestedCap <= 0 || allSignals.length === 0) return [];

  const floor = options.min_relevance ?? 0.0;
  const excludeUnverified = options.exclude_unverified_sources ?? true;
  const maxCaptureShare = Math.min(
    1,
    Math.max(0.05, options.max_capture_share ?? DEFAULT_MAX_CAPTURE_SHARE)
  );
  const capFromBatch =
    options.batch_size != null
      ? Math.max(1, Math.floor(maxCaptureShare * Math.max(1, Math.trunc(options.batch_size))))
      : null;

  const maxReuse =
    options.max_signal_reuse != null && capFromBatch != null
      ? Math.min(Math.max(1, Math.trunc(options.max_signal_reuse)), capFromBatch)
      : options.max_signal_reuse != null
      ? Math.max(1, Math.trunc(options.max_signal_reuse))
      : capFromBatch ?? 3;

  const strictCap = options.strict_reuse_cap ?? true;
  const usageCounts = options.signal_usage_counts;
  const globalUsageCounts = options.global_signal_usage_counts;
  const batchIndex = Math.max(0, Math.trunc(options.batch_index ?? 0));

  const includeIllustrative = options.include_illustrative_signals === true;
  const clusteredPool = clusterSignalEvents(allSignals).annotatedSignals;
  const baseFiltered = clusteredPool.filter((s) => {
    if (!includeIllustrative && isIllustrativeSeedSignal(s)) {
      return false;
    }
    if (options.classification && s.classification !== options.classification) {
      return false;
    }
    if (options.source_name && s.source_name !== options.source_name) {
      return false;
    }
    return (s.relevance_score ?? 0) >= floor;
  });
  if (baseFiltered.length === 0) return [];

  const verifiedOnly =
    excludeUnverified && !options.source_name
      ? baseFiltered.filter(
          (s) => !UNVERIFIED_GOVERNANCE_STATUSES.has(getSourceGovernance(s.source_name).review_status)
        )
      : baseFiltered;
  const govFiltered = verifiedOnly.length > 0 ? verifiedOnly : baseFiltered;
  const domainOnly = govFiltered.filter((s) => s.classification !== "general_weak_signal");

  // Ordered candidate tiers (strictly prefer verified domain signals, only broadening if unsaturated budget is exhausted)
  const tiers: SignalRecord[][] = [];
  if (options.classification !== "general_weak_signal" && domainOnly.length > 0) {
    tiers.push(domainOnly);
  }
  if (govFiltered.length > 0) {
    tiers.push(govFiltered);
  }
  if (baseFiltered.length > 0) {
    tiers.push(baseFiltered);
  }

  const remainingSlotsInPool = (pool: SignalRecord[]) =>
    pool.reduce((sum, s) => sum + Math.max(0, maxReuse - (usageCounts?.get(s.id) ?? 0)), 0);

  const remainingInBatch =
    options.batch_size != null
      ? Math.max(1, Math.trunc(options.batch_size) - batchIndex)
      : 1;

  // Choose the highest-priority tier with sufficient remaining unsaturated budget for the rest of the batch
  let activeTier = tiers[tiers.length - 1];
  for (const tier of tiers) {
    const unsaturated = tier.filter((s) => (usageCounts?.get(s.id) ?? 0) < maxReuse);
    const budget = remainingSlotsInPool(unsaturated);
    if (budget >= remainingInBatch) {
      activeTier = unsaturated;
      break;
    }
    if (unsaturated.length > 0 && activeTier === tiers[tiers.length - 1]) {
      activeTier = unsaturated;
    }
  }

  const nonSaturated = activeTier.filter((s) => (usageCounts?.get(s.id) ?? 0) < maxReuse);

  let effectiveCap = requestedCap;
  if (options.batch_size != null && nonSaturated.length > 0) {
    const totalBudget = remainingSlotsInPool(nonSaturated);
    const quotient = Math.floor(totalBudget / remainingInBatch);
    const remainder = totalBudget % remainingInBatch;
    const pacedBudget = Math.max(1, quotient + (remainder > 0 ? 1 : 0));
    effectiveCap = Math.min(requestedCap, pacedBudget);
  }

  const rng = new SeededRandom((options.random_seed ?? 200) * 97 + activeTier.length + batchIndex * 13);

  const distinctClasses = new Set(nonSaturated.map((s) => s.classification)).size;
  const effectiveStratumMode: "balanced" | "domain_stratified" =
    options.focal_stratum_mode ??
    ((options.batch_size ?? 1) >= 3 && !options.classification && distinctClasses >= 2
      ? "domain_stratified"
      : "balanced");

  if (effectiveStratumMode === "domain_stratified" && options.max_signals == null) {
    effectiveCap = Math.min(effectiveCap, 5);
  }

  let chosen: SignalRecord[] = [];
  if (nonSaturated.length > 0) {
    chosen = roundRobinStratifiedPick(
      nonSaturated,
      effectiveCap,
      usageCounts,
      globalUsageCounts,
      maxReuse,
      batchIndex,
      rng,
      effectiveStratumMode
    );
  } else if (!strictCap) {
    // Explicit non-strict caller fallback (least-used first)
    const relaxedMax =
      Math.min(...baseFiltered.map((s) => usageCounts?.get(s.id) ?? 0)) + 1;
    chosen = roundRobinStratifiedPick(
      baseFiltered,
      Math.min(requestedCap, baseFiltered.length),
      usageCounts,
      globalUsageCounts,
      relaxedMax,
      batchIndex,
      rng,
      effectiveStratumMode
    );
  }

  if (usageCounts) {
    for (const sig of chosen) {
      usageCounts.set(sig.id, (usageCounts.get(sig.id) ?? 0) + 1);
    }
  }

  return chosen;
}

export function generateEvidenceParameters(
  allSignals: SignalRecord[],
  randomSeed: number | null = null,
  options: EvidenceOptions = {}
): {
  parameters: ParameterConfig;
  selectedSignals: SignalRecord[];
  anchorMetadata: AnchorSignalMetadata[];
  evidenceSummary: EvidenceAccumulationSummary;
} {
  const rng = new SeededRandom(randomSeed);
  const weightFactor = Math.max(0, Math.min(1.5, options.evidence_weight ?? 0.75));
  const selected = selectEvidenceSignals(allSignals, {
    ...options,
    random_seed: options.random_seed ?? randomSeed,
  });

  const priorParams = createBaseParameters();
  const params = createBaseParameters();

  // Weak prior perturbation only (max ~0.08 in log-odds ≈ ±0.02 probability),
  // replacing dominant hardcoded archetypeShift + uniform ±0.32 jitter.
  const weakPriorArchetype = rng.choice([
    { rsi: 0.04, align: 0.04, dec: 0.03, race: -0.03, decep: -0.04, enf: 0.04 },
    { rsi: 0.05, align: -0.05, dec: 0.04, race: 0.05, decep: 0.05, enf: -0.04 },
    { rsi: -0.04, align: 0.03, dec: -0.04, race: -0.04, decep: -0.03, enf: 0.03 },
    { rsi: 0.0, align: 0.0, dec: 0.0, race: 0.0, decep: 0.0, enf: 0.0 },
  ] as const);

  // Per-dimension accumulators for Bounded Bayesian Log-Odds Updating
  const rawLogOddsDelta = new Map<string, number>();
  const posMass = new Map<string, number>();
  const negMass = new Map<string, number>();
  const neutralCount = new Map<string, number>();
  const hitCount = new Map<string, number>();
  const weightedSupport = new Map<string, number>();

  let rawHorizonDelta = 0;
  let horizonPosMass = 0;
  let horizonNegMass = 0;
  let horizonSupport = 0;

  let rawProductivityDelta = 0;
  let prodPosMass = 0;
  let prodNegMass = 0;
  let prodSupport = 0;

  const anchorMetadata: AnchorSignalMetadata[] = [];
  const independenceGroups = new Set<string>();
  const distinctClasses = new Set<string>();

  const trace = new Map<string, Contribution[]>();
  const cueTextParts: string[] = [];

  for (const sig of selected) {
    const gov = getSourceGovernance(sig.source_name);
    independenceGroups.add(gov.independence_group);
    distinctClasses.add(sig.classification);

    const rel = sig.relevance_score ?? 0.35;
    const conf = sig.confidence_score ?? 0.5;
    const govFactor = governanceWeightMultiplier(gov.review_status);
    const sigWeight = Math.max(
      0.08,
      Math.min(1, rel * (0.5 + 0.5 * Math.max(0.15, conf)) * govFactor)
    );
    const influenceWeight = Math.round(sigWeight * 10000) / 10000;

    // Small bootstrap sensitivity multiplier (0.85..1.15) within selected evidence pool
    const bootstrapFactor = 0.85 + 0.3 * rng.uniform(0, 1);
    const profile: SignalDirectionProfile =
      sig.direction_profile ??
      extractSignalDirectionProfile(
        sig.title,
        sig.content,
        sig.classification,
        sig.source_name
      );

    cueTextParts.push(`${sig.title} ${sig.content}`.toLowerCase());

    const dimEntries = Object.values(profile.dimensions);
    const isArmsControlSignal =
      /\b(arms[- ]control|de[- ]escalation|moratorium|confidence[- ]building|verified pause|compute[- ]cap|non[- ]proliferation)\b/i.test(
        `${sig.title} ${sig.content}`
      );

    for (const ann of dimEntries) {
      let dir: EvidencePolarity = ann.direction;
      // Defensive invariant: arms-control signals NEVER raise race_intensity
      if (
        isArmsControlSignal &&
        ann.dimension === "race_intensity" &&
        dir === "positive"
      ) {
        dir = "negative";
      }

      const sign = dir === "positive" ? 1 : dir === "negative" ? -1 : 0;
      const effWeight = sigWeight * bootstrapFactor * Math.max(0.1, ann.strength) * weightFactor;

      const path = ann.dimension === "horizon_years" ? "ai_capability_progression.horizon_years"
        : ann.dimension === "productivity_multiplier" ? "economic_transformation.productivity_multiplier"
        : `${ann.section}.${ann.dimension}`;
      const contributions = trace.get(path) ?? [];
      contributions.push({
        signal_id: sig.id, title: sig.title, source: sig.source_name,
        independence_group: gov.independence_group, direction: dir,
        weight: sign === 0 ? 0 : effWeight,
        rationale: dir === ann.direction ? ann.rationale : "Arms-control safeguard applied. " + ann.rationale,
      });
      trace.set(path, contributions);

      if (ann.dimension === "horizon_years") {
        if (sign !== 0) {
          rawHorizonDelta += sign * effWeight * HORIZON_GAIN;
          if (sign > 0) horizonPosMass += effWeight;
          else horizonNegMass += effWeight;
          horizonSupport += sigWeight;
        }
        continue;
      }

      if (ann.dimension === "productivity_multiplier") {
        if (sign !== 0) {
          rawProductivityDelta += sign * effWeight * PRODUCTIVITY_GAIN;
          if (sign > 0) prodPosMass += effWeight;
          else prodNegMass += effWeight;
          prodSupport += sigWeight;
        }
        continue;
      }

      const key = `${ann.section}.${ann.dimension}`;
      hitCount.set(key, (hitCount.get(key) ?? 0) + 1);
      if (sign === 0) {
        neutralCount.set(key, (neutralCount.get(key) ?? 0) + 1);
      } else {
        rawLogOddsDelta.set(
          key,
          (rawLogOddsDelta.get(key) ?? 0) + sign * effWeight * BAYESIAN_UNIT_GAIN
        );
        if (sign > 0) {
          posMass.set(key, (posMass.get(key) ?? 0) + effWeight);
        } else {
          negMass.set(key, (negMass.get(key) ?? 0) + effWeight);
        }
        weightedSupport.set(key, (weightedSupport.get(key) ?? 0) + sigWeight);
      }
    }

    anchorMetadata.push({
      signal_id: sig.id,
      title: sig.title,
      classification: sig.classification,
      source_name: sig.source_name,
      influence_weight: influenceWeight,
      overall_polarity: profile.overall_polarity,
      direction_rationale: profile.rationale,
      dimension_directions: dimEntries.map((d) => ({
        dimension: d.dimension,
        section: d.section,
        direction: d.direction,
        strength: d.strength,
        rationale: d.rationale,
      })),
    });
  }

  const dimensionSummaries: EvidenceAccumulationSummary["dimension_summaries"] = {};

  // Update each unit-interval parameter via bounded Bayesian log-odds + content-derived dispersion
  for (const [section, field] of UNIT_FLOAT_PATHS) {
    const key = `${section}.${field}`;
    const target = params[section] as Record<string, number | string>;
    const priorVal = Number(
      (priorParams[section] as Record<string, number | string>)[field]
    );
    const priorLogOdds = logit(priorVal);

    const rawDelta = rawLogOddsDelta.get(key) ?? 0;
    const boundedDelta =
      BAYESIAN_LOG_ODDS_CAP * Math.tanh(rawDelta / BAYESIAN_LOG_ODDS_CAP);

    const pMass = posMass.get(key) ?? 0;
    const nMass = negMass.get(key) ?? 0;
    const totalDirMass = pMass + nMass;
    const disagreement =
      totalDirMass > 0
        ? Math.round((1 - Math.abs(pMass - nMass) / totalDirMass) * 10000) / 10000
        : 0.35;
    const support = weightedSupport.get(key) ?? 0;

    let weakPrior = 0;
    if (field === "recursive_self_improvement_rate") weakPrior = weakPriorArchetype.rsi;
    else if (field === "alignment_maturity") weakPrior = weakPriorArchetype.align;
    else if (field === "strategic_decisiveness") weakPrior = weakPriorArchetype.dec;
    else if (field === "race_intensity") weakPrior = weakPriorArchetype.race;
    else if (field === "deception_risk") weakPrior = weakPriorArchetype.decep;
    else if (field === "enforcement_capacity") weakPrior = weakPriorArchetype.enf;

    // Content-derived Bayesian posterior dispersion:
    // - Cued dimensions shrink variance with agreeing evidence & stay monotone to polarity.
    // - Uncued dimensions in multi-scenario batches draw from epistemic prior uncertainty
    //   so unmeasured axes do not collapse to a single deterministic point mass.
    const isCued = Math.abs(boundedDelta) > 0.25 && support >= 0.4;
    const isMultiScenarioBatch = (options.batch_size ?? 1) >= 2;
    const zUnit = rng.uniform(-1, 1) + rng.uniform(-1, 1); // approx N(0, 0.82^2), range [-2, 2]
    const sigmaLogOdds = isCued
      ? (0.28 + 0.5 * disagreement) / Math.sqrt(1 + 0.3 * support)
      : isMultiScenarioBatch
      ? 1.28
      : 0.12;
    const contentNoise = zUnit * sigmaLogOdds;

    let posterior = clampUnit(
      logistic(priorLogOdds + boundedDelta + weakPrior + contentNoise)
    );
    if (isCued) {
      if (boundedDelta > 0 && posterior <= priorVal) {
        posterior = clampUnit(Math.max(priorVal + 0.015, logistic(priorLogOdds + boundedDelta * 0.55)));
      } else if (boundedDelta < 0 && posterior >= priorVal) {
        posterior = clampUnit(Math.min(priorVal - 0.015, logistic(priorLogOdds + boundedDelta * 0.55)));
      }
    }
    target[field] = posterior;

    dimensionSummaries[key] = {
      prior: priorVal,
      posterior,
      raw_log_odds_delta: Math.round(rawDelta * 10000) / 10000,
      bounded_log_odds_delta: Math.round(boundedDelta * 10000) / 10000,
      positive_mass: Math.round(pMass * 10000) / 10000,
      negative_mass: Math.round(nMass * 10000) / 10000,
      neutral_count: neutralCount.get(key) ?? 0,
      disagreement,
    };
  }

  // Update horizon_years via bounded directional accumulation
  const horizonPrior = priorParams.ai_capability_progression.horizon_years;
  const boundedHorizonDelta =
    HORIZON_DELTA_CAP * Math.tanh(rawHorizonDelta / HORIZON_DELTA_CAP);
  const horizonDisagree =
    horizonPosMass + horizonNegMass > 0
      ? 1 - Math.abs(horizonPosMass - horizonNegMass) / (horizonPosMass + horizonNegMass)
      : 0.35;
  const horizonJitter =
    ((rng.uniform(-1, 1) + rng.uniform(-1, 1)) / 2) *
    ((1.5 + 3.0 * horizonDisagree) / Math.sqrt(1 + 0.5 * horizonSupport));
  params.ai_capability_progression.horizon_years = Math.round(
    Math.max(2, Math.min(48, horizonPrior + boundedHorizonDelta + horizonJitter))
  );

  // Update productivity_multiplier via bounded directional accumulation
  const prodPrior = priorParams.economic_transformation.productivity_multiplier;
  const boundedProdDelta =
    PRODUCTIVITY_DELTA_CAP * Math.tanh(rawProductivityDelta / PRODUCTIVITY_DELTA_CAP);
  const prodDisagree =
    prodPosMass + prodNegMass > 0
      ? 1 - Math.abs(prodPosMass - prodNegMass) / (prodPosMass + prodNegMass)
      : 0.3;
  const prodJitter =
    ((rng.uniform(-1, 1) + rng.uniform(-1, 1)) / 2) *
    ((0.4 + 0.8 * prodDisagree) / Math.sqrt(1 + 0.5 * prodSupport));
  params.economic_transformation.productivity_multiplier =
    Math.round(Math.max(1.1, Math.min(19.5, prodPrior + boundedProdDelta + prodJitter)) * 100) /
    100;

  // Content- and domain-informed categorical conditioning (falling back to posterior-consistent draws when uncued)
  const corpusCueText = cueTextParts.join(" ");
  const hasCue = (re: RegExp) => re.test(corpusCueText);
  const classCounts = new Map<string, number>();
  for (const sig of selected) {
    classCounts.set(sig.classification, (classCounts.get(sig.classification) ?? 0) + 1);
  }

  const cap = params.ai_capability_progression;
  const tech = params.technological_development;
  const gov = params.governance_regime;
  const align = params.alignment_and_control;
  const geo = params.geopolitical_competition;
  const conc = params.technological_concentration;
  const emergence = params.asi_emergence;

  // Hardware bottleneck
  if (hasCue(/\b(power grid|energy|electricity|gigawatt|interconnect|power allocation)\b/i)) {
    tech.hardware_bottleneck = "energy";
  } else if (hasCue(/\b(semiconductor|wafer|tsmc|chip|euv|fab|lithography)\b/i)) {
    tech.hardware_bottleneck = "semiconductor_supply";
  } else if (hasCue(/\b(hbm|memory bandwidth|dram|sram|kv cache)\b/i)) {
    tech.hardware_bottleneck = "memory_bandwidth";
  } else {
    tech.hardware_bottleneck = rng.choice([
      "none",
      "energy",
      "semiconductor_supply",
      "memory_bandwidth",
    ] as const);
  }

  // Compute scaling regime conditioned by both text cues and algorithmic efficiency posterior
  if (hasCue(/\b(paradigm shift|non[- ]transformer|state space|mamba|test[- ]time compute|inference scaling|novel architecture)\b/i)) {
    tech.compute_scaling = "paradigm_shift";
  } else if (hasCue(/\b(diminishing returns|compute wall|scaling plateau|data wall|plateau)\b/i)) {
    tech.compute_scaling = "plateauing";
  } else if (hasCue(/\b(gigawatt|scaling law|hyper-scal|exascale|cluster expansion)\b/i) || tech.algorithmic_efficiency_gain >= 0.65) {
    tech.compute_scaling = "exponential";
  } else if (tech.algorithmic_efficiency_gain <= 0.35) {
    tech.compute_scaling = "linear";
  } else {
    tech.compute_scaling = rng.choice(["linear", "exponential", "paradigm_shift"] as const);
  }

  // Architecture paradigm
  if (hasCue(/\b(neuro[- ]symbolic|formal verification|formal proof|symbolic)\b/i)) {
    params.ai_architecture.paradigm = "neuro_symbolic";
  } else if (hasCue(/\b(world model|embodied|spatial reasoning|robotics|humanoid)\b/i)) {
    params.ai_architecture.paradigm = "world_model_agents";
  } else if (hasCue(/\b(multi[- ]agent|collective|swarm|agentic network)\b/i)) {
    params.ai_architecture.paradigm = "hybrid_collective";
  } else if (hasCue(/\b(non[- ]transformer|ssm|neuromorphic|photonic neural)\b/i)) {
    params.ai_architecture.paradigm = "novel_non_transformer";
  } else {
    params.ai_architecture.paradigm = rng.choice([
      "scaled_transformers",
      "world_model_agents",
      "hybrid_collective",
      "novel_non_transformer",
    ] as const);
  }

  // Economic distribution model
  if (hasCue(/\b(universal basic income|ubi|citizen dividend)\b/i)) {
    params.economic_transformation.distribution_model = "universal_basic_income";
  } else if (hasCue(/\b(public compute dividend|sovereign compute fund|compute dividend)\b/i)) {
    params.economic_transformation.distribution_model = "public_compute_dividends";
  } else if (hasCue(/\b(post[- ]scarcity|commons|cooperative ownership)\b/i)) {
    params.economic_transformation.distribution_model = "post_scarcity_commons";
  } else if (conc.open_source_viability <= 0.38 || hasCue(/\b(market concentrated|winner-take-all|monopoly rent)\b/i)) {
    params.economic_transformation.distribution_model = "market_concentrated";
  } else {
    params.economic_transformation.distribution_model = rng.choice([
      "market_concentrated",
      "universal_basic_income",
      "public_compute_dividends",
    ] as const);
  }

  // Human-AI integration mode
  if (hasCue(/\b(symbiotic|coevolution|co[- ]intelligence)\b/i)) {
    params.human_ai_relationship.integration_mode = "symbiotic_coevolution";
  } else if (hasCue(/\b(human[- ]in[- ]the[- ]loop|cognitive augmentation|copilot|human stewardship)\b/i)) {
    params.human_ai_relationship.integration_mode = "cognitive_augmentation";
  } else if (hasCue(/\b(delegated governance|automated administration|autonomous administration)\b/i)) {
    params.human_ai_relationship.integration_mode = "delegated_governance";
  } else if (hasCue(/\b(labor replacement|human marginalization|obsolescence)\b/i)) {
    params.human_ai_relationship.integration_mode = "marginalization";
  } else if (params.human_ai_relationship.human_agency_preservation >= 0.65) {
    params.human_ai_relationship.integration_mode = rng.choice([
      "cognitive_augmentation",
      "symbiotic_coevolution",
    ] as const);
  } else if (params.human_ai_relationship.human_agency_preservation <= 0.35) {
    params.human_ai_relationship.integration_mode = rng.choice([
      "delegated_governance",
      "marginalization",
    ] as const);
  } else {
    params.human_ai_relationship.integration_mode = rng.choice([
      "tool_assistance",
      "cognitive_augmentation",
      "delegated_governance",
    ] as const);
  }

  // Governance regulatory model & international coordination from weak-signal cues + enforcement posterior
  if (hasCue(/\b(compute[- ]cap|flop threshold|hardware quota|cluster registry|compute governance)\b/i) && gov.enforcement_capacity >= 0.42) {
    gov.regulatory_model = "compute_cap_regime";
  } else if (hasCue(/\b(international treaty|multilateral treaty|arms[- ]control|global accord|unscr|verified pause)\b/i) && gov.enforcement_capacity >= 0.42) {
    gov.regulatory_model = "international_treaty";
  } else if (hasCue(/\b(laissez[- ]faire|deregulat|no regulation|anti[- ]regulation|moratorium on regulation)\b/i) && gov.enforcement_capacity <= 0.55) {
    gov.regulatory_model = "laissez_faire";
  } else if (hasCue(/\b(self[- ]regulation|voluntary commitment|industry compact|frontier safety forum)\b/i)) {
    gov.regulatory_model = "industry_self_regulation";
  } else if (hasCue(/\b(licensing|statutory|ai act|executive order|national audit)\b/i)) {
    gov.regulatory_model = "national_licensing";
  } else if (gov.enforcement_capacity >= 0.68) {
    gov.regulatory_model = rng.choice([
      "international_treaty",
      "compute_cap_regime",
      "national_licensing",
    ] as const);
  } else if (gov.enforcement_capacity <= 0.36) {
    gov.regulatory_model = rng.choice([
      "laissez_faire",
      "industry_self_regulation",
    ] as const);
  }

  if (hasCue(/\b(global consensus|worldwide treaty|un treaty|global oversight panel)\b/i)) {
    gov.international_coordination = "global_consensus";
  } else if (hasCue(/\b(bilateral|two-party|summit dialogue|us[- ]china talk)\b/i)) {
    gov.international_coordination = "bilateral";
  } else if (hasCue(/\b(fragmented|splintered|sanction|decoupl|unilateralism)\b/i)) {
    gov.international_coordination = "fragmented";
  } else if (hasCue(/\b(multilateral|coalition|allied standard|oecd|g7)\b/i)) {
    gov.international_coordination = "multilateral_partial";
  } else if (gov.enforcement_capacity >= 0.68) {
    gov.international_coordination = rng.choice([
      "multilateral_partial",
      "global_consensus",
    ] as const);
  } else if (gov.enforcement_capacity <= 0.36) {
    gov.international_coordination = rng.choice(["fragmented", "bilateral"] as const);
  }

  // Geopolitical polarity & proliferation conditioned by signals + posterior
  if (hasCue(/\b(bipolar|duopoly|two blocs|us[- ]china|rival superpowers)\b/i)) {
    geo.polarity = "bipolar";
  } else if (hasCue(/\b(non[- ]state|decentralized collective|open[- ]source syndicate|volunteer swarm)\b/i)) {
    geo.polarity = "non_state_dominated";
  } else if (hasCue(/\b(unipolar|single hegemon|sole frontier leader|monopoly lead)\b/i) && geo.race_intensity <= 0.72) {
    geo.polarity = "unipolar";
  } else if (hasCue(/\b(multipolar|regional blocs|middle powers|sovereign coalitions)\b/i)) {
    geo.polarity = "multipolar";
  } else if (geo.race_intensity >= 0.68) {
    geo.polarity = rng.choice(["bipolar", "multipolar"] as const);
  } else if (conc.open_source_viability >= 0.65) {
    geo.polarity = rng.choice(["multipolar", "non_state_dominated"] as const);
  }

  if (hasCue(/\b(open[- ]weights|open weights|weight release|distillation|huggingface)\b/i)) {
    geo.espionage_and_proliferation = "open_weights_diffusion";
  } else if (hasCue(/\b(exfiltration|uncontrolled proliferation|trafficking|jailbroken weights)\b/i)) {
    geo.espionage_and_proliferation = "uncontrolled";
  } else if (hasCue(/\b(contained|air[- ]gapped|confidence[- ]building|arms[- ]control|non[- ]proliferation)\b/i) && geo.race_intensity <= 0.62) {
    geo.espionage_and_proliferation = "contained";
  } else if (geo.race_intensity >= 0.68) {
    geo.espionage_and_proliferation = rng.choice([
      "moderate_leakage",
      "uncontrolled",
    ] as const);
  } else if (conc.open_source_viability >= 0.65) {
    geo.espionage_and_proliferation = "open_weights_diffusion";
  } else if (geo.race_intensity <= 0.35) {
    geo.espionage_and_proliferation = "contained";
  }

  // Market structure & frontier actor count
  if (hasCue(/\b(decentralized mesh|peer training|federated compute|volunteer cloud)\b/i) && conc.open_source_viability >= 0.5) {
    conc.market_structure = "decentralized_mesh";
  } else if (hasCue(/\b(monopoly|winner[- ]take[- ]all|single provider)\b/i) && conc.open_source_viability <= 0.45) {
    conc.market_structure = "monopoly";
  } else if (hasCue(/\b(competitive ecosystem|open market|startup boom|commoditiz)\b/i) && conc.open_source_viability >= 0.45) {
    conc.market_structure = "competitive_ecosystem";
  } else if (conc.open_source_viability <= 0.28) {
    conc.market_structure = "monopoly";
  } else if (conc.open_source_viability <= 0.5) {
    conc.market_structure = "oligopoly";
  } else if (conc.open_source_viability <= 0.72) {
    conc.market_structure = "competitive_ecosystem";
  } else {
    conc.market_structure = "decentralized_mesh";
  }

  if (conc.market_structure === "monopoly") {
    conc.frontier_actor_count = 1;
  } else if (conc.market_structure === "oligopoly") {
    conc.frontier_actor_count = rng.randint(2, 6);
  } else if (conc.market_structure === "competitive_ecosystem") {
    conc.frontier_actor_count = rng.randint(5, 16);
  } else {
    conc.frontier_actor_count = rng.randint(8, 28);
  }
  if (geo.polarity === "unipolar" && conc.frontier_actor_count > 5) {
    conc.frontier_actor_count = rng.randint(1, 4);
  }

  // Emergence mode & pace / takeoff speed
  if (hasCue(/\b(oracle architecture|constrained oracle|question-answering gate)\b/i)) {
    emergence.emergence_mode = "constrained_oracle_architecture";
  } else if (hasCue(/\b(institutional cyborg|organizational intelligence|networked stewardship)\b/i)) {
    emergence.emergence_mode = "institutional_cyborg_network";
  } else if (hasCue(/\b(distributed collective|swarm intelligence|multi[- ]agent ecosystem)\b/i)) {
    emergence.emergence_mode = "distributed_collective_intelligence";
  } else if (hasCue(/\b(single system breakout|monolithic breakout|unitary takeoff)\b/i) || emergence.strategic_decisiveness >= 0.72) {
    emergence.emergence_mode = "single_system_breakout";
  } else if (conc.open_source_viability >= 0.65) {
    emergence.emergence_mode = "distributed_collective_intelligence";
  } else {
    emergence.emergence_mode = rng.choice([
      "distributed_collective_intelligence",
      "institutional_cyborg_network",
      "constrained_oracle_architecture",
    ] as const);
  }

  if (hasCue(/\b(discontinuous|step[- ]change|intelligence explosion|foom)\b/i) && cap.recursive_self_improvement_rate >= 0.58) {
    cap.pace = "discontinuous";
    emergence.takeoff_speed = cap.horizon_years <= 7 ? "acute_days" : "hard_months";
  } else if (cap.recursive_self_improvement_rate >= 0.7 || hasCue(/\b(rapid acceleration|recursive self[- ]improvement)\b/i)) {
    cap.pace = "rapid";
    emergence.takeoff_speed = cap.horizon_years <= 7 ? "hard_months" : "moderate_years";
  } else if (cap.recursive_self_improvement_rate <= 0.32) {
    cap.pace = "gradual";
    emergence.takeoff_speed = "soft_multi_decade";
    if (cap.horizon_years < 12) cap.horizon_years = rng.randint(12, 24);
  } else {
    cap.pace = "steady";
    emergence.takeoff_speed = "moderate_years";
  }

  // Alignment corrigibility regime
  if (hasCue(/\b(unaligned|loss of control|rogue ai)\b/i) && (align.alignment_maturity < 0.45 || align.deception_risk >= 0.65)) {
    align.corrigibility = "unaligned";
  } else if (align.alignment_maturity >= 0.68 && align.deception_risk <= 0.45) {
    align.corrigibility = "verified_corrigible";
  } else if (align.alignment_maturity < 0.38 || align.deception_risk >= 0.62) {
    align.corrigibility = "fragile";
  } else {
    align.corrigibility = "conditionally_stable";
  }

  repairCrossFieldRules(params);

  const check = validateParameters(params);
  if (!check.valid) {
    throw new Error(`Evidence parameters failed validation: ${check.errors.join("; ")}`);
  }

  return {
    parameters: params,
    selectedSignals: selected,
    anchorMetadata,
    evidenceSummary: {
      scheme: "bounded_bayesian_log_odds_v1",
      log_odds_cap: BAYESIAN_LOG_ODDS_CAP,
      evidence_weight: Math.round(weightFactor * 1000) / 1000,
      selected_count: selected.length,
      distinct_classifications: distinctClasses.size,
      distinct_independence_groups: independenceGroups.size,
      dimension_summaries: dimensionSummaries,
      parameter_trace: UNIT_FLOAT_PATHS.concat([
        ["ai_capability_progression", "horizon_years"],
        ["economic_transformation", "productivity_multiplier"],
      ]).map(([section, field]) => {
        const path = `${section}.${field}`;
        const contributions = trace.get(path) ?? [];
        return {
          path, contributions, ...summarizeDirections(contributions),
          prior: Number((priorParams[section] as Record<string, unknown>)[field]),
          applied: Number((params[section] as Record<string, unknown>)[field]),
        };
      }),
    },
  };
}

export function deriveRegimeTags(parameters: ParameterConfig): string[] {
  const tags: string[] = [];
  const cap = parameters.ai_capability_progression;
  const align = parameters.alignment_and_control;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;
  const emg = parameters.asi_emergence;

  const isFastTakeoffSpeed =
    emg.takeoff_speed === "hard_months" || emg.takeoff_speed === "acute_days";
  const isRapidPace = cap.pace === "rapid" || cap.pace === "discontinuous";
  const isFastTakeoffRegime =
    emg.takeoff_speed !== "soft_multi_decade" &&
    ((isFastTakeoffSpeed && cap.horizon_years <= 25) ||
      (isRapidPace && cap.horizon_years <= 20));

  if (isFastTakeoffRegime) {
    tags.push("fast_takeoff_regime");
  } else {
    tags.push("gradual_transition_regime");
  }

  if (align.alignment_maturity >= 0.7 && align.deception_risk <= 0.35) {
    tags.push("high_alignment_assurance");
  } else if (align.alignment_maturity < 0.35 || align.deception_risk >= 0.65) {
    tags.push("acute_alignment_vulnerability");
  }

  if (
    gov.enforcement_capacity >= 0.65 &&
    (gov.international_coordination === "multilateral_partial" ||
      gov.international_coordination === "global_consensus")
  ) {
    tags.push("strong_global_governance");
  } else if (
    gov.regulatory_model === "laissez_faire" ||
    gov.international_coordination === "fragmented"
  ) {
    tags.push("uncoordinated_regulatory_landscape");
  }

  if (geo.race_intensity >= 0.7) {
    tags.push("intense_geopolitical_race");
  }

  if (conc.market_structure === "monopoly" || conc.market_structure === "oligopoly") {
    tags.push("concentrated_compute_power");
  } else {
    tags.push("diffused_capability_ecosystem");
  }

  return tags;
}

export function mapToScenarioSpecification(
  parameters: ParameterConfig,
  parameterSetId: string | null = null,
  generationMethod: GenerationMethod = "speculative",
  randomSeed: number | null = null
): ScenarioSpecification {
  const regimeTags = deriveRegimeTags(parameters);
  const cap = parameters.ai_capability_progression;
  const emg = parameters.asi_emergence;

  const lines = [
    `ANALYTICAL REGIME TAGS: ${regimeTags.join(", ")}`,
    "",
    "TRAJECTORY PARAMETERS:",
    ...Object.entries(parameters).map(([sectionName, sectionValues]) => {
      const formatted = Object.entries(sectionValues)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      return `- ${sectionName}: ${formatted}`;
    }),
  ];

  return {
    parameter_set_id: parameterSetId,
    generation_method: generationMethod,
    random_seed: randomSeed,
    target_horizon_years: cap.horizon_years,
    emergence_profile: {
      mode: emg.emergence_mode,
      takeoff_speed: emg.takeoff_speed,
      capability_pace: cap.pace,
      strategic_decisiveness: emg.strategic_decisiveness,
    },
    regime_tags: regimeTags,
    dimensions: parameters,
    prompt_context: lines.join("\n"),
  };
}
