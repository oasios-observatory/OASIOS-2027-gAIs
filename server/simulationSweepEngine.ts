import {
  extractFullSpaceProfile,
  gowerMixedDistance,
  type FullSpaceParameterProfile,
} from "./diagnosticGate.ts";
import { generateSpeculativeParameters } from "./parameterEngine.ts";
import { repairCrossFieldRules } from "./parameterRules.ts";
import {
  compareIndependentModels,
  type IndependentModelComparisonResult,
} from "./independentModels.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "./trajectoryEngine.ts";
import type {
  GenerationMethod,
  ParameterConfig,
  ScenarioRecord,
  ScenarioTrajectory,
  SignalRecord,
} from "./types.ts";

export type SweepSourceMode = "hybrid" | "synthetic" | "corpus";
export type SweepTargetMetric =
  | "max_alignment_lag"
  | "peak_flashpoint_risk"
  | "horizon_years"
  | "deception_risk";
export type SweepConditionTarget =
  | "transition_regime"
  | "emergence_mode"
  | "takeoff_speed"
  | "high_flashpoint_risk";

export interface NumericParamDescriptor {
  key: string;
  section: keyof ParameterConfig;
  field: string;
  label: string;
  min: number;
  max: number;
  integer?: boolean;
  unit: string;
}

export const SWEEP_NUMERIC_PARAMS: readonly NumericParamDescriptor[] = [
  { key: "ai_capability_progression.recursive_self_improvement_rate", section: "ai_capability_progression", field: "recursive_self_improvement_rate", label: "RSI Rate", min: 0, max: 1, unit: "0–1" },
  { key: "ai_capability_progression.horizon_years", section: "ai_capability_progression", field: "horizon_years", label: "Target Horizon", min: 1, max: 50, integer: true, unit: "yrs" },
  { key: "technological_development.algorithmic_efficiency_gain", section: "technological_development", field: "algorithmic_efficiency_gain", label: "Algorithmic Efficiency", min: 0, max: 1, unit: "0–1" },
  { key: "ai_architecture.agentic_autonomy", section: "ai_architecture", field: "agentic_autonomy", label: "Agentic Autonomy", min: 0, max: 1, unit: "0–1" },
  { key: "ai_architecture.interpretability_level", section: "ai_architecture", field: "interpretability_level", label: "Interpretability", min: 0, max: 1, unit: "0–1" },
  { key: "economic_transformation.automation_displacement", section: "economic_transformation", field: "automation_displacement", label: "Automation Displacement", min: 0, max: 1, unit: "0–1" },
  { key: "economic_transformation.productivity_multiplier", section: "economic_transformation", field: "productivity_multiplier", label: "Productivity Multiplier", min: 1, max: 20, unit: "×" },
  { key: "governance_regime.enforcement_capacity", section: "governance_regime", field: "enforcement_capacity", label: "Governance Enforcement", min: 0, max: 1, unit: "0–1" },
  { key: "alignment_and_control.alignment_maturity", section: "alignment_and_control", field: "alignment_maturity", label: "Alignment Maturity", min: 0, max: 1, unit: "0–1" },
  { key: "alignment_and_control.deception_risk", section: "alignment_and_control", field: "deception_risk", label: "Deception Risk", min: 0, max: 1, unit: "0–1" },
  { key: "geopolitical_competition.race_intensity", section: "geopolitical_competition", field: "race_intensity", label: "Race Intensity", min: 0, max: 1, unit: "0–1" },
  { key: "human_ai_relationship.human_agency_preservation", section: "human_ai_relationship", field: "human_agency_preservation", label: "Human Agency", min: 0, max: 1, unit: "0–1" },
  { key: "human_ai_relationship.societal_trust", section: "human_ai_relationship", field: "societal_trust", label: "Societal Trust", min: 0, max: 1, unit: "0–1" },
  { key: "technological_concentration.open_source_viability", section: "technological_concentration", field: "open_source_viability", label: "Open-Source Viability", min: 0, max: 1, unit: "0–1" },
  { key: "technological_concentration.frontier_actor_count", section: "technological_concentration", field: "frontier_actor_count", label: "Frontier Actor Count", min: 1, max: 60, integer: true, unit: "actors" },
  { key: "asi_emergence.strategic_decisiveness", section: "asi_emergence", field: "strategic_decisiveness", label: "Strategic Decisiveness", min: 0, max: 1, unit: "0–1" },
];

export interface CategoricalParamDescriptor {
  key: string;
  section: keyof ParameterConfig;
  field: string;
  label: string;
  options: readonly string[];
}

export const SWEEP_CATEGORICAL_PARAMS: readonly CategoricalParamDescriptor[] = [
  { key: "ai_capability_progression.pace", section: "ai_capability_progression", field: "pace", label: "Capability Pace", options: ["gradual", "steady", "rapid", "discontinuous"] },
  { key: "technological_development.compute_scaling", section: "technological_development", field: "compute_scaling", label: "Compute Scaling", options: ["plateauing", "linear", "exponential", "paradigm_shift"] },
  { key: "technological_development.hardware_bottleneck", section: "technological_development", field: "hardware_bottleneck", label: "Hardware Bottleneck", options: ["none", "energy", "semiconductor_supply", "memory_bandwidth"] },
  { key: "ai_architecture.paradigm", section: "ai_architecture", field: "paradigm", label: "Architecture Paradigm", options: ["scaled_transformers", "neuro_symbolic", "world_model_agents", "hybrid_collective", "novel_non_transformer"] },
  { key: "economic_transformation.distribution_model", section: "economic_transformation", field: "distribution_model", label: "Distribution Model", options: ["market_concentrated", "universal_basic_income", "public_compute_dividends", "post_scarcity_commons"] },
  { key: "governance_regime.regulatory_model", section: "governance_regime", field: "regulatory_model", label: "Regulatory Model", options: ["laissez_faire", "industry_self_regulation", "national_licensing", "international_treaty", "compute_cap_regime"] },
  { key: "governance_regime.international_coordination", section: "governance_regime", field: "international_coordination", label: "Intl. Coordination", options: ["fragmented", "bilateral", "multilateral_partial", "global_consensus"] },
  { key: "alignment_and_control.corrigibility", section: "alignment_and_control", field: "corrigibility", label: "Corrigibility", options: ["verified_corrigible", "conditionally_stable", "fragile", "unaligned"] },
  { key: "geopolitical_competition.polarity", section: "geopolitical_competition", field: "polarity", label: "Geopolitical Polarity", options: ["unipolar", "bipolar", "multipolar", "non_state_dominated"] },
  { key: "geopolitical_competition.espionage_and_proliferation", section: "geopolitical_competition", field: "espionage_and_proliferation", label: "Proliferation Risk", options: ["contained", "moderate_leakage", "open_weights_diffusion", "uncontrolled"] },
  { key: "human_ai_relationship.integration_mode", section: "human_ai_relationship", field: "integration_mode", label: "Integration Mode", options: ["tool_assistance", "cognitive_augmentation", "delegated_governance", "marginalization", "symbiotic_coevolution"] },
  { key: "technological_concentration.market_structure", section: "technological_concentration", field: "market_structure", label: "Market Structure", options: ["monopoly", "oligopoly", "competitive_ecosystem", "decentralized_mesh"] },
  { key: "asi_emergence.emergence_mode", section: "asi_emergence", field: "emergence_mode", label: "Emergence Mode", options: ["single_system_breakout", "distributed_collective_intelligence", "institutional_cyborg_network", "constrained_oracle_architecture"] },
  { key: "asi_emergence.takeoff_speed", section: "asi_emergence", field: "takeoff_speed", label: "Takeoff Speed", options: ["soft_multi_decade", "moderate_years", "hard_months", "acute_days"] },
];

export interface AttractorBasin {
  cluster_id: number;
  label: string;
  size: number;
  share_pct: number;
  medoid_id: string;
  medoid_title: string;
  medoid_source: "corpus" | "synthetic";
  medoid_method: GenerationMethod;
  dominant_emergence_mode: string;
  dominant_takeoff_speed: string;
  dominant_transition_regime: string;
  dominant_corrigibility: string;
  mean_horizon_years: number;
  mean_alignment_lag: number;
  mean_peak_flashpoint: number;
  mean_intra_distance: number;
}

export interface MorrisSensitivityEntry {
  key: string;
  label: string;
  section: string;
  param_type: "numeric" | "categorical";
  mu: number;
  mu_star: number;
  sigma: number;
  nonlinearity_ratio: number;
  normalized_importance: number;
}

export interface NoiseRobustnessRow {
  jitter_level: number;
  jitter_pct: number;
  repair_trigger_rate_pct: number;
  regime_flip_rate_pct: number;
  mean_gower_drift: number;
  mean_target_abs_delta: number;
  p95_target_abs_delta: number;
}

export interface DomainAblationRow {
  section: string;
  label: string;
  param_count: number;
  baseline_std: number;
  ablated_std: number;
  variance_reduction_pct: number;
  mean_abs_shift: number;
}

export interface RuleThresholdSensitivityRow {
  setting: "strict (-0.10)" | "baseline" | "relaxed (+0.10)";
  alignment_threshold: number;
  deception_cap: number;
  corrigibility_cap: number;
  triggered_count: number;
  triggered_pct: number;
}

export interface SignalRobustnessSummary {
  total_signals: number;
  top_source_name: string | null;
  top_source_share_pct: number;
  top_class_shift_without_top_source_pct: number;
  label_noise_flip_rate_pct: number;
  simulated_class_distribution_shift_pct: number;
}

export interface NonlinearScanPoint {
  x_value: number;
  y_value: number;
  transition_regime: string;
  repair_count: number;
}

export interface NonlinearTransitionScan {
  key: string;
  label: string;
  min: number;
  max: number;
  unit: string;
  max_abs_jump: number;
  jump_at_value: number;
  jump_from_y: number;
  jump_to_y: number;
  regime_flip_count: number;
  repair_crossing_count: number;
  regime_flips: Array<{ at_value: number; from_regime: string; to_regime: string }>;
  repair_crossings: Array<{ at_value: number; repair_count: number }>;
  points: NonlinearScanPoint[];
}

export interface ConditionRule {
  rule_id: number;
  conditions: string[];
  predicted_class: string;
  support: number;
  support_pct: number;
  purity_pct: number;
  baseline_share_pct: number;
  lift: number;
}

export interface SweepAnalysisResult {
  generated_at: string;
  disclosure: string;
  config: {
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    condition_target: SweepConditionTarget;
    seed: number;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    morris_trajectories: number;
    scan_parameter: string;
  };
  attractors: {
    selected_k: number;
    silhouette_score: number;
    evaluated_k_scores: Array<{ k: number; silhouette: number }>;
    mean_pairwise_gower: number;
    basins: AttractorBasin[];
  };
  sensitivity: {
    target_metric: SweepTargetMetric;
    trajectories: number;
    delta_normalized: number;
    rankings: MorrisSensitivityEntry[];
  };
  robustness: {
    noise_levels: NoiseRobustnessRow[];
    domain_ablation: DomainAblationRow[];
    rule_threshold_sensitivity: RuleThresholdSensitivityRow[];
    signal_robustness: SignalRobustnessSummary;
  };
  transitions: {
    target_metric: SweepTargetMetric;
    scans: NonlinearTransitionScan[];
  };
  conditions: {
    target_label: SweepConditionTarget;
    in_sample_accuracy_pct: number;
    classes: string[];
    rules: ConditionRule[];
  };
  independent_models: IndependentModelComparisonResult;
}

interface EnsembleItem {
  id: string;
  title: string;
  source: "corpus" | "synthetic";
  method: GenerationMethod;
  parameters: ParameterConfig;
  profile: FullSpaceParameterProfile;
  trajectory: ScenarioTrajectory;
  targetValues: Record<SweepTargetMetric, number>;
  repairCount: number;
}

const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const ROUND4 = (n: number) => Math.round(n * 10000) / 10000;
const ROUND1 = (n: number) => Math.round(n * 10) / 10;
const CLAMP = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

const SECTION_LABELS: Record<string, string> = {
  ai_capability_progression: "AI Capability",
  technological_development: "Compute & Tech",
  ai_architecture: "Architecture",
  economic_transformation: "Economics",
  governance_regime: "Governance",
  alignment_and_control: "Alignment",
  geopolitical_competition: "Geopolitics",
  human_ai_relationship: "Human–AI",
  technological_concentration: "Market Conc.",
  asi_emergence: "ASI Emergence",
};

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getNumericParam(params: ParameterConfig, desc: NumericParamDescriptor): number {
  const sec = params[desc.section] as Record<string, unknown>;
  const raw = Number(sec[desc.field]);
  return Number.isFinite(raw) ? raw : (desc.min + desc.max) / 2;
}

function setNumericParam(
  params: ParameterConfig,
  desc: NumericParamDescriptor,
  rawVal: number
): void {
  const clamped = CLAMP(rawVal, desc.min, desc.max);
  const finalVal = desc.integer ? Math.round(clamped) : ROUND3(clamped);
  (params[desc.section] as Record<string, unknown>)[desc.field] = finalVal;
}

function evaluateParameters(
  params: ParameterConfig,
  method: GenerationMethod = "speculative"
): {
  repaired: ParameterConfig;
  repairCount: number;
  trajectory: ScenarioTrajectory;
  targetValues: Record<SweepTargetMetric, number>;
} {
  const repaired = structuredClone(params);
  const repairs = repairCrossFieldRules(repaired);
  const uq = buildUncertaintyQuantification({
    parameters: repaired,
    method,
    evidenceSummary: null,
  });
  const trajectory = buildScenarioTrajectory({
    parameters: repaired,
    uncertainty: uq,
    createdAtIso: "2026-01-01T00:00:00.000Z",
  });
  const targetValues: Record<SweepTargetMetric, number> = {
    max_alignment_lag: trajectory.max_alignment_lag,
    peak_flashpoint_risk: trajectory.peak_flashpoint_risk,
    horizon_years: repaired.ai_capability_progression.horizon_years,
    deception_risk: repaired.alignment_and_control.deception_risk,
  };
  return {
    repaired,
    repairCount: repairs.length,
    trajectory,
    targetValues,
  };
}

function profileFromParams(params: ParameterConfig, method: GenerationMethod): FullSpaceParameterProfile {
  const dummy = {
    structured_data: params,
    generation_method: method,
  } as ScenarioRecord;
  return extractFullSpaceProfile(dummy);
}

function mostFrequent(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = values[0] ?? "unknown";
  let bestCount = -1;
  for (const [k, c] of counts.entries()) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const variance = arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

function computeDistanceMatrix(items: EnsembleItem[]): number[][] {
  const n = items.length;
  const mat: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const d = gowerMixedDistance(items[i].profile, items[j].profile);
      mat[i][j] = d;
      mat[j][i] = d;
    }
  }
  return mat;
}

function computeSilhouette(distMat: number[][], assignments: number[], k: number): number {
  const n = assignments.length;
  if (n <= k || k < 2) return 0;
  const clusterSizes = new Array<number>(k).fill(0);
  for (const c of assignments) clusterSizes[c] += 1;

  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const ci = assignments[i];
    if (clusterSizes[ci] <= 1) continue;
    let aSum = 0;
    const bSums = new Array<number>(k).fill(0);
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const cj = assignments[j];
      if (cj === ci) aSum += distMat[i][j];
      else bSums[cj] += distMat[i][j];
    }
    const a = aSum / (clusterSizes[ci] - 1);
    let b = Number.POSITIVE_INFINITY;
    for (let c = 0; c < k; c += 1) {
      if (c === ci || clusterSizes[c] === 0) continue;
      const avg = bSums[c] / clusterSizes[c];
      if (avg < b) b = avg;
    }
    const denom = Math.max(a, b);
    if (denom > 0 && Number.isFinite(b)) {
      total += (b - a) / denom;
    }
  }
  return ROUND4(total / n);
}

function runKMedoids(
  distMat: number[][],
  k: number
): { medoids: number[]; assignments: number[]; silhouette: number } {
  const n = distMat.length;
  // Deterministic farthest-first medoid initialization starting from highest mean-distance point
  let first = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 0; i < n; i += 1) {
    const sumD = distMat[i].reduce((a, b) => a + b, 0);
    if (sumD < bestScore) {
      bestScore = sumD;
      first = i;
    }
  }
  const medoids: number[] = [first];
  while (medoids.length < k) {
    let bestIdx = 0;
    let bestMinDist = -1;
    for (let i = 0; i < n; i += 1) {
      if (medoids.includes(i)) continue;
      let minD = Number.POSITIVE_INFINITY;
      for (const m of medoids) minD = Math.min(minD, distMat[i][m]);
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestIdx = i;
      }
    }
    medoids.push(bestIdx);
  }

  let assignments = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 8; iter += 1) {
    for (let i = 0; i < n; i += 1) {
      let bestC = 0;
      let bestD = Number.POSITIVE_INFINITY;
      for (let c = 0; c < k; c += 1) {
        const d = distMat[i][medoids[c]];
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      assignments[i] = bestC;
    }

    let changed = false;
    for (let c = 0; c < k; c += 1) {
      const members = [];
      for (let i = 0; i < n; i += 1) {
        if (assignments[i] === c) members.push(i);
      }
      if (members.length === 0) continue;
      let bestMed = medoids[c];
      let bestCost = Number.POSITIVE_INFINITY;
      for (const cand of members) {
        let cost = 0;
        for (const mem of members) cost += distMat[cand][mem];
        if (cost < bestCost) {
          bestCost = cost;
          bestMed = cand;
        }
      }
      if (bestMed !== medoids[c]) {
        medoids[c] = bestMed;
        changed = true;
      }
    }
    if (!changed) break;
  }

  return {
    medoids,
    assignments,
    silhouette: computeSilhouette(distMat, assignments, k),
  };
}

function discoverAttractors(items: EnsembleItem[]): SweepAnalysisResult["attractors"] {
  const n = items.length;
  const distMat = computeDistanceMatrix(items);
  let pairSum = 0;
  let pairCount = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      pairSum += distMat[i][j];
      pairCount += 1;
    }
  }
  const meanPairwiseGower = pairCount > 0 ? ROUND4(pairSum / pairCount) : 0;

  if (n < 6) {
    const basin: AttractorBasin = {
      cluster_id: 1,
      label: "Basin 1 (Single Cohort)",
      size: n,
      share_pct: 100,
      medoid_id: items[0]?.id ?? "none",
      medoid_title: items[0]?.title ?? "N/A",
      medoid_source: items[0]?.source ?? "synthetic",
      medoid_method: items[0]?.method ?? "speculative",
      dominant_emergence_mode: mostFrequent(items.map((x) => x.parameters.asi_emergence.emergence_mode)),
      dominant_takeoff_speed: mostFrequent(items.map((x) => x.parameters.asi_emergence.takeoff_speed)),
      dominant_transition_regime: mostFrequent(items.map((x) => x.trajectory.transition_regime)),
      dominant_corrigibility: mostFrequent(items.map((x) => x.parameters.alignment_and_control.corrigibility)),
      mean_horizon_years: ROUND1(mean(items.map((x) => x.targetValues.horizon_years))),
      mean_alignment_lag: ROUND3(mean(items.map((x) => x.targetValues.max_alignment_lag))),
      mean_peak_flashpoint: ROUND3(mean(items.map((x) => x.targetValues.peak_flashpoint_risk))),
      mean_intra_distance: meanPairwiseGower,
    };
    return {
      selected_k: 1,
      silhouette_score: 0,
      evaluated_k_scores: [],
      mean_pairwise_gower: meanPairwiseGower,
      basins: [basin],
    };
  }

  const maxK = Math.min(6, Math.floor(n / 3));
  const evaluated: Array<{ k: number; silhouette: number }> = [];
  let best = runKMedoids(distMat, 2);
  let bestK = 2;
  evaluated.push({ k: 2, silhouette: best.silhouette });

  for (let k = 3; k <= maxK; k += 1) {
    const res = runKMedoids(distMat, k);
    evaluated.push({ k, silhouette: res.silhouette });
    if (res.silhouette > best.silhouette) {
      best = res;
      bestK = k;
    }
  }

  const basins: AttractorBasin[] = best.medoids.map((medIdx, clusterIdx) => {
    const memberIndices: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (best.assignments[i] === clusterIdx) memberIndices.push(i);
    }
    const members = memberIndices.map((idx) => items[idx]);
    const medoid = items[medIdx];
    const intra =
      memberIndices.length > 0
        ? mean(memberIndices.map((idx) => distMat[medIdx][idx]))
        : 0;
    const domRegime = mostFrequent(members.map((m) => m.trajectory.transition_regime));
    return {
      cluster_id: clusterIdx + 1,
      label: `Basin ${clusterIdx + 1}: ${domRegime.replace(/_/g, " ")}`,
      size: members.length,
      share_pct: ROUND1((members.length / Math.max(1, n)) * 100),
      medoid_id: medoid.id,
      medoid_title: medoid.title,
      medoid_source: medoid.source,
      medoid_method: medoid.method,
      dominant_emergence_mode: mostFrequent(members.map((m) => m.parameters.asi_emergence.emergence_mode)),
      dominant_takeoff_speed: mostFrequent(members.map((m) => m.parameters.asi_emergence.takeoff_speed)),
      dominant_transition_regime: domRegime,
      dominant_corrigibility: mostFrequent(members.map((m) => m.parameters.alignment_and_control.corrigibility)),
      mean_horizon_years: ROUND1(mean(members.map((m) => m.targetValues.horizon_years))),
      mean_alignment_lag: ROUND3(mean(members.map((m) => m.targetValues.max_alignment_lag))),
      mean_peak_flashpoint: ROUND3(mean(members.map((m) => m.targetValues.peak_flashpoint_risk))),
      mean_intra_distance: ROUND4(intra),
    };
  });

  basins.sort((a, b) => b.size - a.size);
  basins.forEach((b, i) => {
    b.cluster_id = i + 1;
    b.label = `Basin ${i + 1}: ${b.dominant_transition_regime.replace(/_/g, " ")}`;
  });

  return {
    selected_k: bestK,
    silhouette_score: best.silhouette,
    evaluated_k_scores: evaluated,
    mean_pairwise_gower: meanPairwiseGower,
    basins,
  };
}

function runMorrisSensitivity(
  seed: number,
  trajectories: number,
  targetMetric: SweepTargetMetric
): SweepAnalysisResult["sensitivity"] {
  const rng = createMulberry32(seed + 1013);
  const deltaNorm = 0.2;
  const effectsByKey = new Map<string, number[]>();
  for (const desc of SWEEP_NUMERIC_PARAMS) effectsByKey.set(desc.key, []);

  for (let t = 0; t < trajectories; t += 1) {
    const baseParams = generateSpeculativeParameters(seed + 5000 + t * 17, true);
    const initial = evaluateParameters(baseParams);
    let currentParams = initial.repaired;
    let currentY = initial.targetValues[targetMetric];

    // Fisher-Yates shuffle parameter traversal order for Morris elementary effects
    const order = [...SWEEP_NUMERIC_PARAMS];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    for (const desc of order) {
      const span = desc.max - desc.min;
      const curVal = getNumericParam(currentParams, desc);
      const curNorm = (curVal - desc.min) / span;
      const sign = curNorm + deltaNorm <= 1 ? 1 : -1;
      const nextNorm = CLAMP(curNorm + sign * deltaNorm, 0, 1);
      const nextVal = desc.min + nextNorm * span;

      const steppedParams = structuredClone(currentParams);
      setNumericParam(steppedParams, desc, nextVal);
      const nextEval = evaluateParameters(steppedParams);
      const actualDeltaNorm =
        (getNumericParam(nextEval.repaired, desc) - curVal) / Math.max(1e-6, span);
      const stepDenom = Math.abs(actualDeltaNorm) >= 0.01 ? actualDeltaNorm : sign * deltaNorm;
      const ee = (nextEval.targetValues[targetMetric] - currentY) / stepDenom;

      effectsByKey.get(desc.key)?.push(ee);
      currentParams = nextEval.repaired;
      currentY = nextEval.targetValues[targetMetric];
    }
  }

  const catEffectsByKey = new Map<string, number[]>();
  for (const cat of SWEEP_CATEGORICAL_PARAMS) catEffectsByKey.set(cat.key, []);

  for (let t = 0; t < trajectories; t += 1) {
    const baseParams = generateSpeculativeParameters(seed + 8000 + t * 23, true);
    const baseEval = evaluateParameters(baseParams);
    const baseY = baseEval.targetValues[targetMetric];
    for (const cat of SWEEP_CATEGORICAL_PARAMS) {
      const secObj = baseEval.repaired[cat.section] as Record<string, unknown>;
      const curOpt = String(secObj[cat.field] ?? cat.options[0]);
      const alts = cat.options.filter((o) => o !== curOpt);
      if (alts.length === 0) continue;
      const altOpt = alts[Math.floor(rng() * alts.length)];
      const flipped = structuredClone(baseEval.repaired);
      (flipped[cat.section] as Record<string, unknown>)[cat.field] = altOpt;
      const nextEval = evaluateParameters(flipped);
      catEffectsByKey.get(cat.key)?.push(nextEval.targetValues[targetMetric] - baseY);
    }
  }

  const numericRankings: MorrisSensitivityEntry[] = SWEEP_NUMERIC_PARAMS.map((desc) => {
    const ees = effectsByKey.get(desc.key) ?? [];
    const mu = mean(ees);
    const muStar = mean(ees.map((v) => Math.abs(v)));
    const sigma = stdDev(ees);
    return {
      key: desc.key,
      label: desc.label,
      section: desc.section,
      param_type: "numeric" as const,
      mu: ROUND4(mu),
      mu_star: ROUND4(muStar),
      sigma: ROUND4(sigma),
      nonlinearity_ratio: muStar > 0.0005 ? ROUND3(sigma / muStar) : 0,
      normalized_importance: 0,
    };
  });

  const categoricalRankings: MorrisSensitivityEntry[] = SWEEP_CATEGORICAL_PARAMS.map((cat) => {
    const ees = catEffectsByKey.get(cat.key) ?? [];
    const mu = mean(ees);
    const muStar = mean(ees.map((v) => Math.abs(v)));
    const sigma = stdDev(ees);
    return {
      key: cat.key,
      label: cat.label,
      section: cat.section,
      param_type: "categorical" as const,
      mu: ROUND4(mu),
      mu_star: ROUND4(muStar),
      sigma: ROUND4(sigma),
      nonlinearity_ratio: muStar > 0.0005 ? ROUND3(sigma / muStar) : 0,
      normalized_importance: 0,
    };
  });

  const rawRankings = [...numericRankings, ...categoricalRankings];
  const maxMuStar = Math.max(0.0001, ...rawRankings.map((r) => r.mu_star));
  for (const r of rawRankings) {
    r.normalized_importance = ROUND1((r.mu_star / maxMuStar) * 100);
  }
  rawRankings.sort((a, b) => b.mu_star - a.mu_star);

  return {
    target_metric: targetMetric,
    trajectories,
    delta_normalized: deltaNorm,
    rankings: rawRankings,
  };
}

function runRobustnessAndAblation(
  items: EnsembleItem[],
  seed: number,
  targetMetric: SweepTargetMetric,
  signalCorpus?: SignalRecord[]
): SweepAnalysisResult["robustness"] {
  const rng = createMulberry32(seed + 2027);
  const subset = items.slice(0, Math.min(60, items.length));
  const noiseLevels = [0.05, 0.1, 0.2].map((jitter) => {
    let repairTriggered = 0;
    let regimeFlipped = 0;
    const gowerDrifts: number[] = [];
    const absDeltas: number[] = [];

    for (const item of subset) {
      const perturbed = structuredClone(item.parameters);
      for (const desc of SWEEP_NUMERIC_PARAMS) {
        const cur = getNumericParam(perturbed, desc);
        const span = desc.max - desc.min;
        const delta = (rng() * 2 - 1) * jitter * span;
        setNumericParam(perturbed, desc, cur + delta);
      }
      const ev = evaluateParameters(perturbed, item.method);
      if (ev.repairCount > 0) repairTriggered += 1;
      if (ev.trajectory.transition_regime !== item.trajectory.transition_regime) {
        regimeFlipped += 1;
      }
      const drift = gowerMixedDistance(
        item.profile,
        profileFromParams(ev.repaired, item.method)
      );
      gowerDrifts.push(drift);
      absDeltas.push(Math.abs(ev.targetValues[targetMetric] - item.targetValues[targetMetric]));
    }

    absDeltas.sort((a, b) => a - b);
    const p95Idx = Math.min(absDeltas.length - 1, Math.floor(absDeltas.length * 0.95));
    const denom = Math.max(1, subset.length);
    return {
      jitter_level: jitter,
      jitter_pct: Math.round(jitter * 100),
      repair_trigger_rate_pct: ROUND1((repairTriggered / denom) * 100),
      regime_flip_rate_pct: ROUND1((regimeFlipped / denom) * 100),
      mean_gower_drift: ROUND4(mean(gowerDrifts)),
      mean_target_abs_delta: ROUND4(mean(absDeltas)),
      p95_target_abs_delta: ROUND4(absDeltas[p95Idx] ?? 0),
    };
  });

  const baseVals = subset.map((x) => x.targetValues[targetMetric]);
  const baseStd = stdDev(baseVals);
  const baseMean = mean(baseVals);
  const sections = [...new Set(SWEEP_NUMERIC_PARAMS.map((p) => p.section))];

  const domainAblation: DomainAblationRow[] = sections.map((sec) => {
    const secParams = SWEEP_NUMERIC_PARAMS.filter((p) => p.section === sec);
    const ablatedVals: number[] = [];
    for (const item of subset) {
      const clamped = structuredClone(item.parameters);
      for (const desc of secParams) {
        setNumericParam(clamped, desc, (desc.min + desc.max) / 2);
      }
      const ev = evaluateParameters(clamped, item.method);
      ablatedVals.push(ev.targetValues[targetMetric]);
    }
    const abStd = stdDev(ablatedVals);
    const varRed =
      baseStd > 0.0001
        ? ROUND1(((baseStd ** 2 - abStd ** 2) / baseStd ** 2) * 100)
        : 0;
    return {
      section: sec,
      label: SECTION_LABELS[sec] ?? sec,
      param_count: secParams.length,
      baseline_std: ROUND4(baseStd),
      ablated_std: ROUND4(abStd),
      variance_reduction_pct: varRed,
      mean_abs_shift: ROUND4(Math.abs(mean(ablatedVals) - baseMean)),
    };
  });
  domainAblation.sort((a, b) => b.variance_reduction_pct - a.variance_reduction_pct);

  // Rule-threshold sensitivity across the ensemble
  const thresholdVariants: Array<{
    setting: RuleThresholdSensitivityRow["setting"];
    alignT: number;
    decCap: number;
    corrCap: number;
  }> = [
    { setting: "strict (-0.10)", alignT: 0.6, decCap: 0.5, corrCap: 0.4 },
    { setting: "baseline", alignT: 0.7, decCap: 0.6, corrCap: 0.5 },
    { setting: "relaxed (+0.10)", alignT: 0.8, decCap: 0.7, corrCap: 0.6 },
  ];
  const ruleThresholdSensitivity: RuleThresholdSensitivityRow[] = thresholdVariants.map((v) => {
    const triggered = subset.filter((it) => {
      const a = it.parameters.alignment_and_control;
      const highAlignHit = a.alignment_maturity >= v.alignT && a.deception_risk > v.decCap;
      const corrHit = a.corrigibility === "verified_corrigible" && a.deception_risk > v.corrCap;
      return highAlignHit || corrHit;
    }).length;
    return {
      setting: v.setting,
      alignment_threshold: v.alignT,
      deception_cap: v.decCap,
      corrigibility_cap: v.corrCap,
      triggered_count: triggered,
      triggered_pct: ROUND1((triggered / Math.max(1, subset.length)) * 100),
    };
  });

  // Signal-corpus source-drop & label-flip robustness summary
  const signals = signalCorpus ?? [];
  let topSourceName: string | null = null;
  let topSourceSharePct = 0;
  let topClassShiftWithoutTopSourcePct = 0;
  let simulatedClassDistShiftPct = 0;
  const labelNoiseFlipRatePct = 15;

  if (signals.length > 0) {
    const srcCounts = new Map<string, number>();
    const classCounts = new Map<string, number>();
    for (const sig of signals) {
      const src = sig.source_name || "unknown";
      srcCounts.set(src, (srcCounts.get(src) ?? 0) + 1);
      classCounts.set(sig.classification, (classCounts.get(sig.classification) ?? 0) + 1);
    }
    const sortedSources = [...srcCounts.entries()].sort((a, b) => b[1] - a[1]);
    topSourceName = sortedSources[0]?.[0] ?? null;
    topSourceSharePct = ROUND1(((sortedSources[0]?.[1] ?? 0) / signals.length) * 100);

    const remaining = signals.filter((s) => (s.source_name || "unknown") !== topSourceName);
    if (remaining.length > 0) {
      const remCounts = new Map<string, number>();
      for (const sig of remaining) {
        remCounts.set(sig.classification, (remCounts.get(sig.classification) ?? 0) + 1);
      }
      const allClasses = new Set([...classCounts.keys(), ...remCounts.keys()]);
      let tvd = 0;
      for (const cls of allClasses) {
        const p1 = (classCounts.get(cls) ?? 0) / signals.length;
        const p2 = (remCounts.get(cls) ?? 0) / remaining.length;
        tvd += Math.abs(p1 - p2);
      }
      topClassShiftWithoutTopSourcePct = ROUND1((tvd / 2) * 100);
    }

    const classes = [...classCounts.keys()];
    if (classes.length >= 2) {
      const noisyCounts = new Map<string, number>();
      for (const sig of signals) {
        let lbl = sig.classification;
        if (rng() < labelNoiseFlipRatePct / 100) {
          const alts = classes.filter((c) => c !== lbl);
          lbl = alts[Math.floor(rng() * alts.length)] ?? lbl;
        }
        noisyCounts.set(lbl, (noisyCounts.get(lbl) ?? 0) + 1);
      }
      let tvd = 0;
      for (const cls of classes) {
        const p1 = (classCounts.get(cls) ?? 0) / signals.length;
        const p2 = (noisyCounts.get(cls) ?? 0) / signals.length;
        tvd += Math.abs(p1 - p2);
      }
      simulatedClassDistShiftPct = ROUND1((tvd / 2) * 100);
    }
  }

  return {
    noise_levels: noiseLevels,
    domain_ablation: domainAblation,
    rule_threshold_sensitivity: ruleThresholdSensitivity,
    signal_robustness: {
      total_signals: signals.length,
      top_source_name: topSourceName,
      top_source_share_pct: topSourceSharePct,
      top_class_shift_without_top_source_pct: topClassShiftWithoutTopSourcePct,
      label_noise_flip_rate_pct: labelNoiseFlipRatePct,
      simulated_class_distribution_shift_pct: simulatedClassDistShiftPct,
    },
  };
}

function scanNonlinearTransitions(
  anchor: ParameterConfig,
  scanKeys: string[],
  targetMetric: SweepTargetMetric
): NonlinearTransitionScan[] {
  const steps = 21;
  return scanKeys
    .map((k) => SWEEP_NUMERIC_PARAMS.find((p) => p.key === k))
    .filter((d): d is NumericParamDescriptor => Boolean(d))
    .map((desc) => {
      const points: NonlinearScanPoint[] = [];
      const regimeFlips: NonlinearTransitionScan["regime_flips"] = [];
      const repairCrossings: NonlinearTransitionScan["repair_crossings"] = [];
      let maxAbsJump = 0;
      let jumpAt = desc.min;
      let jumpFromY = 0;
      let jumpToY = 0;

      for (let i = 0; i < steps; i += 1) {
        const rawX = desc.min + ((desc.max - desc.min) * i) / (steps - 1);
        const xVal = desc.integer ? Math.round(rawX) : ROUND3(rawX);
        const cand = structuredClone(anchor);
        setNumericParam(cand, desc, xVal);
        const ev = evaluateParameters(cand);
        const yVal = ROUND4(ev.targetValues[targetMetric]);
        points.push({
          x_value: xVal,
          y_value: yVal,
          transition_regime: ev.trajectory.transition_regime,
          repair_count: ev.repairCount,
        });
        if (i > 0) {
          const prev = points[i - 1];
          const absJump = Math.abs(yVal - prev.y_value);
          if (absJump > maxAbsJump) {
            maxAbsJump = absJump;
            jumpAt = xVal;
            jumpFromY = prev.y_value;
            jumpToY = yVal;
          }
          if (ev.trajectory.transition_regime !== prev.transition_regime) {
            regimeFlips.push({
              at_value: xVal,
              from_regime: prev.transition_regime,
              to_regime: ev.trajectory.transition_regime,
            });
          }
          if (ev.repairCount > 0 && prev.repair_count === 0) {
            repairCrossings.push({
              at_value: xVal,
              repair_count: ev.repairCount,
            });
          }
        }
      }

      return {
        key: desc.key,
        label: desc.label,
        min: desc.min,
        max: desc.max,
        unit: desc.unit,
        max_abs_jump: ROUND4(maxAbsJump),
        jump_at_value: jumpAt,
        jump_from_y: jumpFromY,
        jump_to_y: jumpToY,
        regime_flip_count: regimeFlips.length,
        repair_crossing_count: repairCrossings.length,
        regime_flips: regimeFlips,
        repair_crossings: repairCrossings,
        points,
      };
    });
}

function getConditionLabel(item: EnsembleItem, target: SweepConditionTarget): string {
  if (target === "transition_regime") return item.trajectory.transition_regime;
  if (target === "emergence_mode") return item.parameters.asi_emergence.emergence_mode;
  if (target === "takeoff_speed") return item.parameters.asi_emergence.takeoff_speed;
  return item.targetValues.peak_flashpoint_risk >= 0.65
    ? "high_flashpoint (>=0.65)"
    : "contained_flashpoint (<0.65)";
}

function giniImpurity(labels: string[]): number {
  const n = labels.length;
  if (n === 0) return 0;
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  let sumSq = 0;
  for (const c of counts.values()) sumSq += (c / n) ** 2;
  return 1 - sumSq;
}

interface TreeCandidateSplit {
  labelLeft: string;
  labelRight: string;
  predicate: (item: EnsembleItem) => boolean;
}

function buildSplitCandidates(
  items: EnsembleItem[],
  excludeKeyPrefix?: string
): TreeCandidateSplit[] {
  const splits: TreeCandidateSplit[] = [];
  for (const desc of SWEEP_NUMERIC_PARAMS) {
    if (excludeKeyPrefix && desc.key === excludeKeyPrefix) continue;
    const vals = items.map((it) => getNumericParam(it.parameters, desc)).sort((a, b) => a - b);
    if (vals.length < 4) continue;
    const qIndices = [0.25, 0.5, 0.75];
    const seen = new Set<number>();
    for (const q of qIndices) {
      const thresh = vals[Math.floor(q * (vals.length - 1))];
      const rounded = desc.integer ? Math.round(thresh) : ROUND2(thresh);
      if (seen.has(rounded)) continue;
      seen.add(rounded);
      splits.push({
        labelLeft: `${desc.label} <= ${rounded}`,
        labelRight: `${desc.label} > ${rounded}`,
        predicate: (it) => getNumericParam(it.parameters, desc) <= rounded,
      });
    }
  }

  const catExtractors: Array<{ label: string; get: (p: ParameterConfig) => string }> = [
    { label: "pace", get: (p) => p.ai_capability_progression.pace },
    { label: "corrigibility", get: (p) => p.alignment_and_control.corrigibility },
    { label: "polarity", get: (p) => p.geopolitical_competition.polarity },
    { label: "regulatory_model", get: (p) => p.governance_regime.regulatory_model },
    { label: "market_structure", get: (p) => p.technological_concentration.market_structure },
  ];
  for (const cat of catExtractors) {
    const distinct = [...new Set(items.map((it) => cat.get(it.parameters)))];
    if (distinct.length < 2) continue;
    for (const val of distinct) {
      splits.push({
        labelLeft: `${cat.label} = ${val}`,
        labelRight: `${cat.label} != ${val}`,
        predicate: (it) => cat.get(it.parameters) === val,
      });
    }
  }
  return splits;
}

const ROUND2 = (n: number) => Math.round(n * 100) / 100;

function extractConditionRules(
  items: EnsembleItem[],
  target: SweepConditionTarget
): SweepAnalysisResult["conditions"] {
  const n = items.length;
  const allLabels = items.map((it) => getConditionLabel(it, target));
  const classCounts = new Map<string, number>();
  for (const l of allLabels) classCounts.set(l, (classCounts.get(l) ?? 0) + 1);
  const classes = [...classCounts.keys()].sort();
  const minLeaf = Math.max(3, Math.floor(n * 0.08));

  const leaves: Array<{ conditions: string[]; subset: EnsembleItem[] }> = [];

  const splitNode = (subset: EnsembleItem[], path: string[], depth: number): void => {
    const labels = subset.map((it) => getConditionLabel(it, target));
    const parentGini = giniImpurity(labels);
    if (depth >= 2 || parentGini <= 0.02 || subset.length < minLeaf * 2) {
      leaves.push({ conditions: path.length > 0 ? path : ["All sampled scenarios"], subset });
      return;
    }

    // Avoid trivially splitting directly on the target enum itself
    const excludeKey =
      target === "emergence_mode"
        ? "asi_emergence.emergence_mode"
        : target === "takeoff_speed"
        ? "asi_emergence.takeoff_speed"
        : undefined;
    const candidates = buildSplitCandidates(subset, excludeKey);
    let bestGain = 0.005;
    let bestSplit: TreeCandidateSplit | null = null;
    let bestLeft: EnsembleItem[] = [];
    let bestRight: EnsembleItem[] = [];

    for (const cand of candidates) {
      const left: EnsembleItem[] = [];
      const right: EnsembleItem[] = [];
      for (const it of subset) {
        if (cand.predicate(it)) left.push(it);
        else right.push(it);
      }
      if (left.length < minLeaf || right.length < minLeaf) continue;
      const weightedGini =
        (left.length / subset.length) *
          giniImpurity(left.map((it) => getConditionLabel(it, target))) +
        (right.length / subset.length) *
          giniImpurity(right.map((it) => getConditionLabel(it, target)));
      const gain = parentGini - weightedGini;
      if (gain > bestGain) {
        bestGain = gain;
        bestSplit = cand;
        bestLeft = left;
        bestRight = right;
      }
    }

    if (!bestSplit) {
      leaves.push({ conditions: path.length > 0 ? path : ["All sampled scenarios"], subset });
      return;
    }

    splitNode(bestLeft, [...path, bestSplit.labelLeft], depth + 1);
    splitNode(bestRight, [...path, bestSplit.labelRight], depth + 1);
  };

  splitNode(items, [], 0);

  let correctCount = 0;
  const rules: ConditionRule[] = leaves.map((leaf, idx) => {
    const labels = leaf.subset.map((it) => getConditionLabel(it, target));
    const pred = mostFrequent(labels);
    const hits = labels.filter((l) => l === pred).length;
    correctCount += hits;
    const purity = (hits / Math.max(1, leaf.subset.length)) * 100;
    const baselineShare = ((classCounts.get(pred) ?? 0) / Math.max(1, n)) * 100;
    return {
      rule_id: idx + 1,
      conditions: leaf.conditions,
      predicted_class: pred,
      support: leaf.subset.length,
      support_pct: ROUND1((leaf.subset.length / Math.max(1, n)) * 100),
      purity_pct: ROUND1(purity),
      baseline_share_pct: ROUND1(baselineShare),
      lift: baselineShare > 0.1 ? ROUND2(purity / baselineShare) : 1,
    };
  });
  rules.sort((a, b) => b.purity_pct - a.purity_pct || b.support - a.support);
  rules.forEach((r, i) => {
    r.rule_id = i + 1;
  });

  return {
    target_label: target,
    in_sample_accuracy_pct: ROUND1((correctCount / Math.max(1, n)) * 100),
    classes,
    rules,
  };
}

export function runSimulationSweep(input: {
  corpusScenarios?: ScenarioRecord[];
  corpusSignals?: SignalRecord[];
  source_mode?: SweepSourceMode;
  target_metric?: SweepTargetMetric;
  condition_target?: SweepConditionTarget;
  sample_size?: number;
  morris_trajectories?: number;
  seed?: number;
  scan_parameter?: string;
}): SweepAnalysisResult {
  const sourceMode: SweepSourceMode =
    input.source_mode === "corpus" || input.source_mode === "synthetic"
      ? input.source_mode
      : "hybrid";
  const targetMetric: SweepTargetMetric =
    input.target_metric === "peak_flashpoint_risk" ||
    input.target_metric === "horizon_years" ||
    input.target_metric === "deception_risk"
      ? input.target_metric
      : "max_alignment_lag";
  const conditionTarget: SweepConditionTarget =
    input.condition_target === "emergence_mode" ||
    input.condition_target === "takeoff_speed" ||
    input.condition_target === "high_flashpoint_risk"
      ? input.condition_target
      : "transition_regime";

  const seed = Number.isFinite(input.seed) ? Math.trunc(input.seed!) : 2026;
  const sampleSize = CLAMP(Math.trunc(input.sample_size ?? 80), 20, 200);
  const morrisTrajectories = CLAMP(Math.trunc(input.morris_trajectories ?? 12), 6, 24);
  const corpus = input.corpusScenarios ?? [];

  const ensemble: EnsembleItem[] = [];
  let corpusUsed = 0;
  let synthUsed = 0;

  if (sourceMode === "corpus" || sourceMode === "hybrid") {
    for (const sc of corpus.slice(0, sampleSize)) {
      const ev = evaluateParameters(sc.structured_data, sc.generation_method);
      ensemble.push({
        id: sc.id,
        title: sc.title,
        source: "corpus",
        method: sc.generation_method,
        parameters: ev.repaired,
        profile: profileFromParams(ev.repaired, sc.generation_method),
        trajectory: ev.trajectory,
        targetValues: ev.targetValues,
        repairCount: ev.repairCount,
      });
      corpusUsed += 1;
    }
  }

  const neededSynth =
    sourceMode === "corpus" && corpusUsed > 0
      ? 0
      : Math.max(0, sourceMode === "synthetic" ? sampleSize : sampleSize - corpusUsed);
  for (let i = 0; i < neededSynth; i += 1) {
    const s = seed + i * 31;
    const rawParams = generateSpeculativeParameters(s, true);
    const ev = evaluateParameters(rawParams, "speculative");
    ensemble.push({
      id: `synth_${s}`,
      title: `Sweep #${i + 1} (seed ${s})`,
      source: "synthetic",
      method: "speculative",
      parameters: ev.repaired,
      profile: profileFromParams(ev.repaired, "speculative"),
      trajectory: ev.trajectory,
      targetValues: ev.targetValues,
      repairCount: ev.repairCount,
    });
    synthUsed += 1;
  }

  // Run all 6 coupled analyses from the single deterministic ensemble
  const attractors = discoverAttractors(ensemble);
  const sensitivity = runMorrisSensitivity(seed, morrisTrajectories, targetMetric);
  const robustness = runRobustnessAndAblation(
    ensemble,
    seed,
    targetMetric,
    input.corpusSignals
  );

  const numericRankings = sensitivity.rankings.filter((r) => r.param_type === "numeric");
  const requestedScan =
    input.scan_parameter && SWEEP_NUMERIC_PARAMS.some((p) => p.key === input.scan_parameter)
      ? input.scan_parameter
      : numericRankings[0]?.key ?? SWEEP_NUMERIC_PARAMS[0].key;
  const topKeys = [
    requestedScan,
    ...numericRankings.map((r) => r.key).filter((k) => k !== requestedScan),
  ].slice(0, 4);
  const anchor = ensemble[0]?.parameters ?? generateSpeculativeParameters(seed, true);
  const scans = scanNonlinearTransitions(anchor, topKeys, targetMetric);

  const conditions = extractConditionRules(ensemble, conditionTarget);
  const independentModels = compareIndependentModels(ensemble);

  return {
    generated_at: new Date().toISOString(),
    disclosure:
      "All sweep, sensitivity, attractor, transition, decision-rule, and independent baseline outputs characterize properties of the OASIOS parameter schema, cross-field rules, and stylized analytical models — not confirmed real-world frequencies.",
    config: {
      source_mode: sourceMode,
      target_metric: targetMetric,
      condition_target: conditionTarget,
      seed,
      sample_size: ensemble.length,
      corpus_count_used: corpusUsed,
      synthetic_count_used: synthUsed,
      morris_trajectories: morrisTrajectories,
      scan_parameter: requestedScan,
    },
    attractors,
    sensitivity,
    robustness,
    transitions: {
      target_metric: targetMetric,
      scans,
    },
    conditions,
    independent_models: independentModels,
  };
}
