import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import {
  extractFullSpaceProfile,
  gowerMixedDistance,
  type FullSpaceParameterProfile,
} from "./diagnosticGate.ts";
import {
  crossoverChromosomes,
  mutateChromosome,
} from "./evolutionEngine.ts";
import {
  buildInteractionEdges,
  computeEcosystemMetrics,
  scenarioToAsiInstance,
  synthesizeMultiAsiParameters,
} from "./multiAsiEngine.ts";
import {
  generateEvidenceParameters,
  generateSpeculativeParameters,
} from "./parameterEngine.ts";
import { repairCrossFieldRules } from "./parameterRules.ts";
import { SeededRandom } from "./prng.ts";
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
  MultiAsiEcosystemRegime,
  ParameterConfig,
  ScenarioRecord,
  ScenarioTrajectory,
  SignalRecord,
} from "./types.ts";

export const SIMULATION_ENGINE_VERSION = "oasios-sweep-v2.0.0";
export const MAX_SAVED_SWEEP_SUMMARIES = 20;
export const MAX_HEATMAP_RESOLUTION = 12;
export const MIN_HEATMAP_RESOLUTION = 3;
export const DEFAULT_HEATMAP_RESOLUTION = 7;
export const DEFAULT_REPLICATES = 5;
export const MAX_REPLICATES = 15;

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

export type HeatmapOutcomeMetric =
  | "alignment_maturity"
  | "deception_risk"
  | "target_horizon_years"
  | "max_alignment_lag"
  | "peak_flashpoint_risk"
  | "basin_classification";

export interface DistributionStats {
  n: number;
  mean: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  ci95_low: number;
  ci95_high: number;
}

export interface ReplicateSnapshot {
  replicate_index: number;
  seed: number;
  target_mean: number;
  horizon_years: number;
  max_alignment_lag: number;
  peak_flashpoint_risk: number;
  deception_risk: number;
  repair_rate_pct: number;
  high_flashpoint_share_pct: number;
  mean_pairwise_gower: number;
  selected_k: number;
  silhouette_score: number;
  dominant_regime: string;
}

export interface ReplicationEnvelope {
  replicates: number;
  seeds: number[];
  bootstrap_resamples: number;
  metrics: {
    target_mean: DistributionStats;
    max_alignment_lag: DistributionStats;
    peak_flashpoint_risk: DistributionStats;
    horizon_years: DistributionStats;
    deception_risk: DistributionStats;
    repair_rate_pct: DistributionStats;
    high_flashpoint_share_pct: DistributionStats;
    mean_pairwise_gower: DistributionStats;
    silhouette_score: DistributionStats;
  };
  per_replicate: ReplicateSnapshot[];
}

export interface SweepManifest {
  manifest_id: string;
  seed: number;
  replicates: number;
  replicate_seeds: number[];
  engine_version: string;
  corpus_sha256: string;
  param_ranges: Record<string, { min: number; max: number; unit: string }>;
  timestamp: string;
  method: string;
  source_mode: SweepSourceMode;
  target_metric: SweepTargetMetric;
  condition_target: SweepConditionTarget;
  sample_size: number;
  corpus_count_used: number;
  synthetic_count_used: number;
  morris_trajectories: number;
  scan_parameter: string;
  heatmap_x_param: string;
  heatmap_y_param: string;
  heatmap_resolution: number;
  heatmap_metric: HeatmapOutcomeMetric;
  git_commit: string | null;
  config_hash: string;
}

export interface HeatmapCell {
  xi: number;
  yi: number;
  x_value: number;
  y_value: number;
  numeric_value: number;
  label: string;
  transition_regime: string;
  basin_id: number | null;
  basin_label: string | null;
  repair_count: number;
}

export interface HeatmapTippingEdge {
  from_x: number;
  from_y: number;
  to_x: number;
  to_y: number;
  delta: number;
  regime_changed: boolean;
  from_regime: string;
  to_regime: string;
}

export interface ParameterInteractionHeatmap {
  x_param: string;
  x_label: string;
  x_unit: string;
  y_param: string;
  y_label: string;
  y_unit: string;
  resolution: number;
  metric: HeatmapOutcomeMetric;
  is_categorical: boolean;
  x_values: number[];
  y_values: number[];
  min_value: number;
  max_value: number;
  repair_cell_count: number;
  unique_regimes: string[];
  basin_counts: Array<{ label: string; count: number; share_pct: number }>;
  tipping_edges: HeatmapTippingEdge[];
  ridge_summary: string;
  cells: HeatmapCell[][];
}

export interface MethodNormalizedRow {
  method: GenerationMethod;
  available: boolean;
  reason: string | null;
  engine: "deterministic_local";
  n: number;
  mean_horizon_years: number;
  mean_alignment_lag: number;
  mean_peak_flashpoint_risk: number;
  mean_deception_risk: number;
  mean_alignment_maturity: number;
  repair_rate_pct: number;
  high_flashpoint_share_pct: number;
  mean_pairwise_gower: number;
  regime_diversity: number;
  dominant_regime: string;
  dominant_emergence_mode: string;
}

export interface MethodNormalizedComparison {
  seed: number;
  sample_size_per_method: number;
  engine: "deterministic_local";
  disclosure: string;
  methods: MethodNormalizedRow[];
  pairwise_gower: Array<{
    method_a: GenerationMethod;
    method_b: GenerationMethod;
    mean_gower_distance: number;
  }>;
}

export interface SavedSimulationSweepSummary {
  id: string;
  label: string;
  saved_at: string;
  manifest: {
    manifest_id: string;
    seed: number;
    replicates: number;
    engine_version: string;
    corpus_sha256: string;
    config_hash: string;
    git_commit: string | null;
    timestamp: string;
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    condition_target: SweepConditionTarget;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    heatmap_x_param: string;
    heatmap_y_param: string;
    heatmap_resolution: number;
    heatmap_metric: HeatmapOutcomeMetric;
  };
  replication_headline: {
    replicates: number;
    target_metric: SweepTargetMetric;
    target_mean: DistributionStats;
    max_alignment_lag: DistributionStats;
    peak_flashpoint_risk: DistributionStats;
    horizon_years: DistributionStats;
    deception_risk: DistributionStats;
    repair_rate_pct: DistributionStats;
  };
  attractors_summary: {
    selected_k: number;
    silhouette_score: number;
    mean_pairwise_gower: number;
    basins: Array<{
      cluster_id: number;
      label: string;
      share_pct: number;
      mean_horizon_years: number;
      mean_peak_flashpoint: number;
      dominant_transition_regime: string;
    }>;
  };
  top_sensitivity: Array<{
    key: string;
    label: string;
    param_type: "numeric" | "categorical";
    mu_star: number;
    sigma: number;
    normalized_importance: number;
  }>;
  heatmap_summary: {
    x_label: string;
    y_label: string;
    resolution: number;
    metric: HeatmapOutcomeMetric;
    min_value: number;
    max_value: number;
    repair_cell_count: number;
    ridge_summary: string;
    top_tipping_edges: HeatmapTippingEdge[];
    basin_counts: Array<{ label: string; count: number; share_pct: number }>;
  };
  method_comparison: MethodNormalizedRow[];
  disclosure: string;
}

export interface SweepAnalysisResult {
  generated_at: string;
  disclosure: string;
  manifest: SweepManifest;
  config: {
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    condition_target: SweepConditionTarget;
    seed: number;
    replicates: number;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    morris_trajectories: number;
    scan_parameter: string;
  };
  replication: ReplicationEnvelope;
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
  heatmap: ParameterInteractionHeatmap;
  conditions: {
    target_label: SweepConditionTarget;
    in_sample_accuracy_pct: number;
    classes: string[];
    rules: ConditionRule[];
  };
  independent_models: IndependentModelComparisonResult;
  method_comparison: MethodNormalizedComparison | null;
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

let cachedGitCommit: string | null | undefined;
function detectGitCommit(): string | null {
  if (cachedGitCommit !== undefined) return cachedGitCommit;
  try {
    const out = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    cachedGitCommit = out || null;
  } catch {
    cachedGitCommit = null;
  }
  return cachedGitCommit;
}

export function computeCorpusSha256(
  scenarios: ScenarioRecord[] = [],
  signals: SignalRecord[] = []
): string {
  const canonicalScenarios = [...scenarios]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      updated_at: s.updated_at,
      structured_data: s.structured_data,
    }));
  const canonicalSignals = [...signals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      title: s.title,
      classification: s.classification,
      source_name: s.source_name,
    }));
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ scenarios: canonicalScenarios, signals: canonicalSignals }))
    .digest("hex");
}

function buildParamRanges(): Record<string, { min: number; max: number; unit: string }> {
  const ranges: Record<string, { min: number; max: number; unit: string }> = {};
  for (const desc of SWEEP_NUMERIC_PARAMS) {
    ranges[desc.key] = { min: desc.min, max: desc.max, unit: desc.unit };
  }
  return ranges;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = CLAMP(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeDistributionStats(
  values: number[],
  seed: number,
  bootstrapResamples = 400
): DistributionStats {
  if (values.length === 0) {
    return {
      n: 0,
      mean: 0,
      median: 0,
      q1: 0,
      q3: 0,
      iqr: 0,
      min: 0,
      max: 0,
      ci95_low: 0,
      ci95_high: 0,
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const m = mean(values);
  const q1 = quantile(sorted, 0.25);
  const med = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const minVal = sorted[0];
  const maxVal = sorted[sorted.length - 1];

  if (values.length === 1 || bootstrapResamples <= 0) {
    return {
      n: values.length,
      mean: ROUND4(m),
      median: ROUND4(med),
      q1: ROUND4(q1),
      q3: ROUND4(q3),
      iqr: ROUND4(iqr),
      min: ROUND4(minVal),
      max: ROUND4(maxVal),
      ci95_low: ROUND4(m),
      ci95_high: ROUND4(m),
    };
  }

  const rng = createMulberry32(seed);
  const bootMeans: number[] = [];
  const n = values.length;
  for (let b = 0; b < bootstrapResamples; b += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      sum += values[Math.floor(rng() * n)];
    }
    bootMeans.push(sum / n);
  }
  bootMeans.sort((a, b) => a - b);
  const ciLow = Math.min(m, quantile(bootMeans, 0.025));
  const ciHigh = Math.max(m, quantile(bootMeans, 0.975));

  return {
    n,
    mean: ROUND4(m),
    median: ROUND4(med),
    q1: ROUND4(q1),
    q3: ROUND4(q3),
    iqr: ROUND4(Math.max(0, iqr)),
    min: ROUND4(minVal),
    max: ROUND4(maxVal),
    ci95_low: ROUND4(CLAMP(ciLow, minVal, maxVal)),
    ci95_high: ROUND4(CLAMP(ciHigh, minVal, maxVal)),
  };
}

function buildEnsembleForSeed(input: {
  corpus: ScenarioRecord[];
  sourceMode: SweepSourceMode;
  sampleSize: number;
  seed: number;
  replicateIndex?: number;
}): { ensemble: EnsembleItem[]; corpusUsed: number; synthUsed: number } {
  const { corpus, sourceMode, sampleSize, seed, replicateIndex = 0 } = input;
  const ensemble: EnsembleItem[] = [];
  let corpusUsed = 0;
  let synthUsed = 0;

  if (sourceMode === "corpus" || sourceMode === "hybrid") {
    const corpusSlice = corpus.slice(0, sampleSize);
    for (let idx = 0; idx < corpusSlice.length; idx += 1) {
      const sc = corpusSlice[idx];
      // Replicate 0 uses exact corpus records; replicates >= 1 apply deterministic bootstrap resampling for corpus/hybrid modes
      const chosen =
        replicateIndex > 0 &&
        (sourceMode === "corpus" || sourceMode === "hybrid") &&
        corpusSlice.length > 1
          ? corpusSlice[
              Math.floor(
                createMulberry32(seed + replicateIndex * 97 + idx * 13)() *
                  corpusSlice.length
              )
            ]
          : sc;
      const ev = evaluateParameters(chosen.structured_data, chosen.generation_method);
      ensemble.push({
        id: chosen.id,
        title: chosen.title,
        source: "corpus",
        method: chosen.generation_method,
        parameters: ev.repaired,
        profile: profileFromParams(ev.repaired, chosen.generation_method),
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

  return { ensemble, corpusUsed, synthUsed };
}

function summarizeReplicate(
  ensemble: EnsembleItem[],
  replicateIndex: number,
  seed: number,
  targetMetric: SweepTargetMetric,
  attractorsOverride?: SweepAnalysisResult["attractors"]
): ReplicateSnapshot {
  const n = Math.max(1, ensemble.length);
  const att = attractorsOverride ?? discoverAttractors(ensemble);
  const repairedCount = ensemble.filter((it) => it.repairCount > 0).length;
  const highFlashCount = ensemble.filter(
    (it) => it.targetValues.peak_flashpoint_risk >= 0.65
  ).length;
  return {
    replicate_index: replicateIndex,
    seed,
    target_mean: ROUND4(mean(ensemble.map((it) => it.targetValues[targetMetric]))),
    horizon_years: ROUND2(mean(ensemble.map((it) => it.targetValues.horizon_years))),
    max_alignment_lag: ROUND4(
      mean(ensemble.map((it) => it.targetValues.max_alignment_lag))
    ),
    peak_flashpoint_risk: ROUND4(
      mean(ensemble.map((it) => it.targetValues.peak_flashpoint_risk))
    ),
    deception_risk: ROUND4(
      mean(ensemble.map((it) => it.targetValues.deception_risk))
    ),
    repair_rate_pct: ROUND1((repairedCount / n) * 100),
    high_flashpoint_share_pct: ROUND1((highFlashCount / n) * 100),
    mean_pairwise_gower: att.mean_pairwise_gower,
    selected_k: att.selected_k,
    silhouette_score: att.silhouette_score,
    dominant_regime: mostFrequent(ensemble.map((it) => it.trajectory.transition_regime)),
  };
}

function readHeatmapMetricValue(
  ev: ReturnType<typeof evaluateParameters>,
  metric: HeatmapOutcomeMetric
): number {
  switch (metric) {
    case "alignment_maturity":
      return ROUND4(ev.repaired.alignment_and_control.alignment_maturity);
    case "deception_risk":
      return ROUND4(ev.repaired.alignment_and_control.deception_risk);
    case "target_horizon_years":
      return ROUND2(ev.repaired.ai_capability_progression.horizon_years);
    case "max_alignment_lag":
      return ROUND4(ev.trajectory.max_alignment_lag);
    case "peak_flashpoint_risk":
    case "basin_classification":
    default:
      return ROUND4(ev.trajectory.peak_flashpoint_risk);
  }
}

export function scanParameterInteractionHeatmap(input: {
  anchor: ParameterConfig;
  x_param?: string;
  y_param?: string;
  resolution?: number;
  metric?: HeatmapOutcomeMetric;
  basins?: Array<{ cluster_id: number; label: string; medoid_params?: ParameterConfig }>;
}): ParameterInteractionHeatmap {
  const defaultX = "alignment_and_control.alignment_maturity";
  const defaultY = "geopolitical_competition.race_intensity";

  const xDesc =
    SWEEP_NUMERIC_PARAMS.find((p) => p.key === input.x_param) ??
    SWEEP_NUMERIC_PARAMS.find((p) => p.key === defaultX) ??
    SWEEP_NUMERIC_PARAMS[0];
  let yDesc =
    SWEEP_NUMERIC_PARAMS.find((p) => p.key === input.y_param) ??
    SWEEP_NUMERIC_PARAMS.find((p) => p.key === defaultY) ??
    SWEEP_NUMERIC_PARAMS[1];
  if (yDesc.key === xDesc.key) {
    yDesc =
      SWEEP_NUMERIC_PARAMS.find((p) => p.key !== xDesc.key) ?? SWEEP_NUMERIC_PARAMS[1];
  }

  const resolution = CLAMP(
    Math.trunc(input.resolution ?? DEFAULT_HEATMAP_RESOLUTION),
    MIN_HEATMAP_RESOLUTION,
    MAX_HEATMAP_RESOLUTION
  );
  const validMetrics: HeatmapOutcomeMetric[] = [
    "alignment_maturity",
    "deception_risk",
    "target_horizon_years",
    "max_alignment_lag",
    "peak_flashpoint_risk",
    "basin_classification",
  ];
  const metric: HeatmapOutcomeMetric =
    input.metric && validMetrics.includes(input.metric)
      ? input.metric
      : "peak_flashpoint_risk";
  const isCategorical = metric === "basin_classification";

  const xValues: number[] = [];
  const yValues: number[] = [];
  for (let i = 0; i < resolution; i += 1) {
    const rx = xDesc.min + ((xDesc.max - xDesc.min) * i) / (resolution - 1);
    const ry = yDesc.min + ((yDesc.max - yDesc.min) * i) / (resolution - 1);
    xValues.push(xDesc.integer ? Math.round(rx) : ROUND3(rx));
    yValues.push(yDesc.integer ? Math.round(ry) : ROUND3(ry));
  }

  const medoidProfiles = (input.basins ?? [])
    .filter((b): b is { cluster_id: number; label: string; medoid_params: ParameterConfig } =>
      Boolean(b.medoid_params)
    )
    .map((b) => ({
      cluster_id: b.cluster_id,
      label: b.label,
      profile: profileFromParams(b.medoid_params, "speculative"),
    }));

  const cells: HeatmapCell[][] = [];
  let minValue = Number.POSITIVE_INFINITY;
  let maxValue = Number.NEGATIVE_INFINITY;
  let repairCellCount = 0;
  const regimeSet = new Set<string>();
  const basinCountMap = new Map<string, number>();

  for (let yi = 0; yi < resolution; yi += 1) {
    const row: HeatmapCell[] = [];
    for (let xi = 0; xi < resolution; xi += 1) {
      const cand = structuredClone(input.anchor);
      setNumericParam(cand, xDesc, xValues[xi]);
      setNumericParam(cand, yDesc, yValues[yi]);
      const ev = evaluateParameters(cand);
      const regime = ev.trajectory.transition_regime;
      regimeSet.add(regime);
      if (ev.repairCount > 0) repairCellCount += 1;

      let basinId: number | null = null;
      let basinLabel: string | null = null;
      if (medoidProfiles.length > 0) {
        const prof = profileFromParams(ev.repaired, "speculative");
        let bestDist = Number.POSITIVE_INFINITY;
        for (const m of medoidProfiles) {
          const d = gowerMixedDistance(prof, m.profile);
          if (d < bestDist) {
            bestDist = d;
            basinId = m.cluster_id;
            basinLabel = m.label;
          }
        }
      } else {
        basinLabel = regime.replace(/_/g, " ");
      }

      const categoryKey = basinLabel ?? regime.replace(/_/g, " ");
      basinCountMap.set(categoryKey, (basinCountMap.get(categoryKey) ?? 0) + 1);

      const val = readHeatmapMetricValue(ev, metric);
      minValue = Math.min(minValue, val);
      maxValue = Math.max(maxValue, val);

      row.push({
        xi,
        yi,
        x_value: xValues[xi],
        y_value: yValues[yi],
        numeric_value: val,
        label: isCategorical ? categoryKey : String(val),
        transition_regime: regime,
        basin_id: basinId,
        basin_label: basinLabel,
        repair_count: ev.repairCount,
      });
    }
    cells.push(row);
  }

  const edges: HeatmapTippingEdge[] = [];
  for (let yi = 0; yi < resolution; yi += 1) {
    for (let xi = 0; xi < resolution; xi += 1) {
      const cur = cells[yi][xi];
      const neighbors: HeatmapCell[] = [];
      if (xi + 1 < resolution) neighbors.push(cells[yi][xi + 1]);
      if (yi + 1 < resolution) neighbors.push(cells[yi + 1][xi]);
      for (const nxt of neighbors) {
        const delta = Math.abs(nxt.numeric_value - cur.numeric_value);
        const regimeChanged = nxt.transition_regime !== cur.transition_regime;
        if (regimeChanged || delta >= 0.08 * Math.max(0.5, maxValue - minValue)) {
          edges.push({
            from_x: cur.x_value,
            from_y: cur.y_value,
            to_x: nxt.x_value,
            to_y: nxt.y_value,
            delta: ROUND4(delta),
            regime_changed: regimeChanged,
            from_regime: cur.transition_regime,
            to_regime: nxt.transition_regime,
          });
        }
      }
    }
  }
  edges.sort((a, b) => Number(b.regime_changed) - Number(a.regime_changed) || b.delta - a.delta);
  const topEdges = edges.slice(0, 8);

  const totalCells = resolution * resolution;
  const basinCounts = [...basinCountMap.entries()]
    .map(([label, count]) => ({
      label,
      count,
      share_pct: ROUND1((count / totalCells) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  const steepest = topEdges[0];
  const ridgeSummary = steepest
    ? steepest.regime_changed
      ? `Regime flip between (${steepest.from_x}, ${steepest.from_y}) and (${steepest.to_x}, ${steepest.to_y}): ${steepest.from_regime.replace(/_/g, " ")} -> ${steepest.to_regime.replace(/_/g, " ")} (delta=${steepest.delta.toFixed(3)}).`
      : `Steepest interaction gradient (delta=${steepest.delta.toFixed(3)}) between (${steepest.from_x}, ${steepest.from_y}) and (${steepest.to_x}, ${steepest.to_y}).`
    : `Smooth surface across ${resolution}x${resolution} slice (no abrupt regime flip detected).`;

  return {
    x_param: xDesc.key,
    x_label: xDesc.label,
    x_unit: xDesc.unit,
    y_param: yDesc.key,
    y_label: yDesc.label,
    y_unit: yDesc.unit,
    resolution,
    metric,
    is_categorical: isCategorical,
    x_values: xValues,
    y_values: yValues,
    min_value: Number.isFinite(minValue) ? ROUND4(minValue) : 0,
    max_value: Number.isFinite(maxValue) ? ROUND4(maxValue) : 0,
    repair_cell_count: repairCellCount,
    unique_regimes: [...regimeSet].sort(),
    basin_counts: basinCounts,
    tipping_edges: topEdges,
    ridge_summary: ridgeSummary,
    cells,
  };
}

function summarizeMethodCohort(
  method: GenerationMethod,
  items: EnsembleItem[]
): MethodNormalizedRow {
  const n = items.length;
  if (n === 0) {
    return {
      method,
      available: false,
      reason: "No samples generated for this method.",
      engine: "deterministic_local",
      n: 0,
      mean_horizon_years: 0,
      mean_alignment_lag: 0,
      mean_peak_flashpoint_risk: 0,
      mean_deception_risk: 0,
      mean_alignment_maturity: 0,
      repair_rate_pct: 0,
      high_flashpoint_share_pct: 0,
      mean_pairwise_gower: 0,
      regime_diversity: 0,
      dominant_regime: "none",
      dominant_emergence_mode: "none",
    };
  }
  const distMat = computeDistanceMatrix(items);
  let pairSum = 0;
  let pairCount = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      pairSum += distMat[i][j];
      pairCount += 1;
    }
  }
  const regimes = items.map((it) => it.trajectory.transition_regime);
  const repairCount = items.filter((it) => it.repairCount > 0).length;
  const highFlashCount = items.filter(
    (it) => it.targetValues.peak_flashpoint_risk >= 0.65
  ).length;
  return {
    method,
    available: true,
    reason: null,
    engine: "deterministic_local",
    n,
    mean_horizon_years: ROUND2(mean(items.map((it) => it.targetValues.horizon_years))),
    mean_alignment_lag: ROUND4(
      mean(items.map((it) => it.targetValues.max_alignment_lag))
    ),
    mean_peak_flashpoint_risk: ROUND4(
      mean(items.map((it) => it.targetValues.peak_flashpoint_risk))
    ),
    mean_deception_risk: ROUND4(
      mean(items.map((it) => it.targetValues.deception_risk))
    ),
    mean_alignment_maturity: ROUND4(
      mean(items.map((it) => it.parameters.alignment_and_control.alignment_maturity))
    ),
    repair_rate_pct: ROUND1((repairCount / n) * 100),
    high_flashpoint_share_pct: ROUND1((highFlashCount / n) * 100),
    mean_pairwise_gower: pairCount > 0 ? ROUND4(pairSum / pairCount) : 0,
    regime_diversity: new Set(regimes).size,
    dominant_regime: mostFrequent(regimes),
    dominant_emergence_mode: mostFrequent(
      items.map((it) => it.parameters.asi_emergence.emergence_mode)
    ),
  };
}

function runMethodNormalizedComparison(input: {
  seed: number;
  sampleSize: number;
  corpusSignals: SignalRecord[];
}): MethodNormalizedComparison {
  const n = CLAMP(Math.min(input.sampleSize, 24), 8, 24);
  const seed = input.seed;

  const toItem = (
    id: string,
    title: string,
    method: GenerationMethod,
    params: ParameterConfig
  ): EnsembleItem => {
    const ev = evaluateParameters(params, method);
    return {
      id,
      title,
      source: "synthetic",
      method,
      parameters: ev.repaired,
      profile: profileFromParams(ev.repaired, method),
      trajectory: ev.trajectory,
      targetValues: ev.targetValues,
      repairCount: ev.repairCount,
    };
  };

  // 1. Speculative cohort (fixed deterministic local generator)
  const specItems: EnsembleItem[] = [];
  for (let i = 0; i < n; i += 1) {
    const s = seed + i * 31;
    specItems.push(
      toItem(`norm_spec_${s}`, `Spec #${i + 1}`, "speculative", generateSpeculativeParameters(s, true))
    );
  }

  // 2. Evidence-based cohort (requires corpus signals — never fabricates signals)
  const evidenceItems: EnsembleItem[] = [];
  if (input.corpusSignals.length > 0) {
    for (let i = 0; i < n; i += 1) {
      const s = seed + 1000 + i * 37;
      const evOut = generateEvidenceParameters(input.corpusSignals, s, {
        random_seed: s,
        max_signals: Math.min(8, Math.max(3, input.corpusSignals.length)),
        evidence_weight: 0.75,
        exclude_unverified_sources: false,
      });
      evidenceItems.push(
        toItem(`norm_ev_${s}`, `Evidence #${i + 1}`, "evidence_based", evOut.parameters)
      );
    }
  }

  // 3. Genetic cohort (deterministic crossover + mutation from speculative parents)
  const geneticItems: EnsembleItem[] = [];
  const genRng = new SeededRandom(seed + 2000);
  for (let i = 0; i < n; i += 1) {
    const parentA = specItems[i % specItems.length].parameters;
    const parentB = specItems[(i * 3 + 1) % specItems.length].parameters;
    const strategy = i % 2 === 0 ? "two_point_domain" : "arithmetic_blend";
    const crossed = crossoverChromosomes(parentA, parentB, strategy, genRng);
    const mutated = mutateChromosome(crossed.child, 0.35, 0.14, genRng, true);
    geneticItems.push(
      toItem(`norm_gen_${seed + i}`, `Genetic #${i + 1}`, "genetic", mutated.mutated)
    );
  }

  // 4. Multi-ASI cohort (deterministic interaction synthesis from speculative base actors)
  const multiRegimes: MultiAsiEcosystemRegime[] = [
    "cooperative_federation",
    "competitive_deterrence",
    "asymmetric_hegemony",
    "cognitive_ecology",
    "recursive_conflict",
  ];
  const multiItems: EnsembleItem[] = [];
  for (let i = 0; i < n; i += 1) {
    const s = seed + 3000 + i * 41;
    const actorCount = 2 + (i % 3); // 2, 3, or 4 actors
    const instances = Array.from({ length: actorCount }, (_, aIdx) => {
      const base = specItems[(i + aIdx * 2) % specItems.length];
      return scenarioToAsiInstance(
        {
          id: `${base.id}_a${aIdx}`,
          title: `${base.title} Actor ${aIdx + 1}`,
          structured_data: base.parameters,
          generation_method: "speculative",
        } as ScenarioRecord,
        aIdx
      );
    });
    const shareNorm = instances.reduce((acc, inst) => acc + Math.max(0.1, inst.capability_share), 0);
    for (const inst of instances) {
      inst.capability_share = ROUND3(Math.max(0.1, inst.capability_share) / shareNorm);
    }
    const regime = multiRegimes[i % multiRegimes.length];
    const edges = buildInteractionEdges(instances, regime, new SeededRandom(s));
    const metrics = computeEcosystemMetrics(instances, edges, regime);
    const multiParams = synthesizeMultiAsiParameters(instances, edges, regime, metrics, s);
    multiItems.push(
      toItem(`norm_multi_${s}`, `Multi-ASI #${i + 1}`, "multi_asi", multiParams)
    );
  }

  const cohorts: Array<{ method: GenerationMethod; items: EnsembleItem[] }> = [
    { method: "speculative", items: specItems },
    { method: "evidence_based", items: evidenceItems },
    { method: "genetic", items: geneticItems },
    { method: "multi_asi", items: multiItems },
  ];

  const methods: MethodNormalizedRow[] = cohorts.map(({ method, items }) => {
    const row = summarizeMethodCohort(method, items);
    if (method === "evidence_based" && input.corpusSignals.length === 0) {
      row.reason = "No corpus signals loaded; evidence_based skipped to avoid fabricated inputs.";
    }
    return row;
  });

  const pairwiseGower: MethodNormalizedComparison["pairwise_gower"] = [];
  for (let i = 0; i < cohorts.length; i += 1) {
    for (let j = i + 1; j < cohorts.length; j += 1) {
      const a = cohorts[i];
      const b = cohorts[j];
      if (a.items.length === 0 || b.items.length === 0) continue;
      let sum = 0;
      const pairs = Math.min(a.items.length, b.items.length, 16);
      for (let idx = 0; idx < pairs; idx += 1) {
        sum += gowerMixedDistance(a.items[idx].profile, b.items[idx].profile);
      }
      pairwiseGower.push({
        method_a: a.method,
        method_b: b.method,
        mean_gower_distance: ROUND4(sum / Math.max(1, pairs)),
      });
    }
  }

  return {
    seed,
    sample_size_per_method: n,
    engine: "deterministic_local",
    disclosure:
      "All four generation methods are executed with the fixed deterministic local engine (no LLM calls) under shared seeds and cross-field repair rules so differences reflect pipeline mechanics rather than model confounding.",
    methods,
    pairwise_gower: pairwiseGower,
  };
}

export function summarizeSweepForStorage(
  result: SweepAnalysisResult,
  label?: string
): SavedSimulationSweepSummary {
  const cleanLabel =
    label?.trim().slice(0, 80) ||
    `${result.config.source_mode} sweep (seed ${result.config.seed}, r=${result.config.replicates})`;
  return {
    id: `sweep_${result.manifest.config_hash.slice(0, 10)}_${Date.now().toString(36)}`,
    label: cleanLabel,
    saved_at: new Date().toISOString(),
    manifest: {
      manifest_id: result.manifest.manifest_id,
      seed: result.manifest.seed,
      replicates: result.manifest.replicates,
      engine_version: result.manifest.engine_version,
      corpus_sha256: result.manifest.corpus_sha256,
      config_hash: result.manifest.config_hash,
      git_commit: result.manifest.git_commit,
      timestamp: result.manifest.timestamp,
      source_mode: result.manifest.source_mode,
      target_metric: result.manifest.target_metric,
      condition_target: result.manifest.condition_target,
      sample_size: result.manifest.sample_size,
      corpus_count_used: result.manifest.corpus_count_used,
      synthetic_count_used: result.manifest.synthetic_count_used,
      heatmap_x_param: result.manifest.heatmap_x_param,
      heatmap_y_param: result.manifest.heatmap_y_param,
      heatmap_resolution: result.manifest.heatmap_resolution,
      heatmap_metric: result.manifest.heatmap_metric,
    },
    replication_headline: {
      replicates: result.replication.replicates,
      target_metric: result.config.target_metric,
      target_mean: result.replication.metrics.target_mean,
      max_alignment_lag: result.replication.metrics.max_alignment_lag,
      peak_flashpoint_risk: result.replication.metrics.peak_flashpoint_risk,
      horizon_years: result.replication.metrics.horizon_years,
      deception_risk: result.replication.metrics.deception_risk,
      repair_rate_pct: result.replication.metrics.repair_rate_pct,
    },
    attractors_summary: {
      selected_k: result.attractors.selected_k,
      silhouette_score: result.attractors.silhouette_score,
      mean_pairwise_gower: result.attractors.mean_pairwise_gower,
      basins: result.attractors.basins.slice(0, 4).map((b) => ({
        cluster_id: b.cluster_id,
        label: b.label,
        share_pct: b.share_pct,
        mean_horizon_years: b.mean_horizon_years,
        mean_peak_flashpoint: b.mean_peak_flashpoint,
        dominant_transition_regime: b.dominant_transition_regime,
      })),
    },
    top_sensitivity: result.sensitivity.rankings.slice(0, 8).map((r) => ({
      key: r.key,
      label: r.label,
      param_type: r.param_type,
      mu_star: r.mu_star,
      sigma: r.sigma,
      normalized_importance: r.normalized_importance,
    })),
    heatmap_summary: {
      x_label: result.heatmap.x_label,
      y_label: result.heatmap.y_label,
      resolution: result.heatmap.resolution,
      metric: result.heatmap.metric,
      min_value: result.heatmap.min_value,
      max_value: result.heatmap.max_value,
      repair_cell_count: result.heatmap.repair_cell_count,
      ridge_summary: result.heatmap.ridge_summary,
      top_tipping_edges: result.heatmap.tipping_edges.slice(0, 3),
      basin_counts: result.heatmap.basin_counts.slice(0, 5),
    },
    method_comparison: result.method_comparison?.methods ?? [],
    disclosure: result.disclosure,
  };
}

let simulationSweepReader: (() => SavedSimulationSweepSummary[]) | null = null;

export function registerSimulationSweepReader(
  reader: () => SavedSimulationSweepSummary[]
): void {
  simulationSweepReader = reader;
}

/**
 * Returns the latest persisted Simulation Lab sweep summary (newest by saved_at).
 * Intended for report builders (Phase 7) and summary endpoints without circular imports.
 */
export function getLatestSimulationLabSummary(
  savedSweeps?: SavedSimulationSweepSummary[]
): SavedSimulationSweepSummary | null {
  const list = savedSweeps ?? simulationSweepReader?.() ?? [];
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => b.saved_at.localeCompare(a.saved_at));
  return sorted[0] ?? null;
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
  replicates?: number;
  scan_parameter?: string;
  heatmap_x_param?: string;
  heatmap_y_param?: string;
  heatmap_resolution?: number;
  heatmap_metric?: HeatmapOutcomeMetric;
  include_method_comparison?: boolean;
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
  const replicates = CLAMP(
    Math.trunc(input.replicates ?? DEFAULT_REPLICATES),
    1,
    MAX_REPLICATES
  );
  const sampleSize = CLAMP(Math.trunc(input.sample_size ?? 80), 20, 200);
  const morrisTrajectories = CLAMP(Math.trunc(input.morris_trajectories ?? 12), 6, 24);
  const corpus = input.corpusScenarios ?? [];
  const signals = input.corpusSignals ?? [];

  const replicateSeeds = Array.from({ length: replicates }, (_, r) => seed + r * 7919);

  // Primary ensemble (replicate 0) preserves exact single-seed backwards compatibility
  const primary = buildEnsembleForSeed({
    corpus,
    sourceMode,
    sampleSize,
    seed: replicateSeeds[0],
    replicateIndex: 0,
  });
  const ensemble = primary.ensemble;
  const corpusUsed = primary.corpusUsed;
  const synthUsed = primary.synthUsed;

  // Run all coupled analyses from the primary deterministic ensemble
  const attractors = discoverAttractors(ensemble);
  const sensitivity = runMorrisSensitivity(seed, morrisTrajectories, targetMetric);
  const robustness = runRobustnessAndAblation(ensemble, seed, targetMetric, signals);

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

  // Multi-seed replication envelope
  const perReplicate: ReplicateSnapshot[] = [
    summarizeReplicate(ensemble, 0, replicateSeeds[0], targetMetric, attractors),
  ];
  for (let r = 1; r < replicates; r += 1) {
    const repCohort = buildEnsembleForSeed({
      corpus,
      sourceMode,
      sampleSize,
      seed: replicateSeeds[r],
      replicateIndex: r,
    });
    perReplicate.push(summarizeReplicate(repCohort.ensemble, r, replicateSeeds[r], targetMetric));
  }
  const bootstrapResamples = 400;
  const replication: ReplicationEnvelope = {
    replicates,
    seeds: replicateSeeds,
    bootstrap_resamples: bootstrapResamples,
    metrics: {
      target_mean: computeDistributionStats(
        perReplicate.map((r) => r.target_mean),
        seed + 9101,
        bootstrapResamples
      ),
      max_alignment_lag: computeDistributionStats(
        perReplicate.map((r) => r.max_alignment_lag),
        seed + 9102,
        bootstrapResamples
      ),
      peak_flashpoint_risk: computeDistributionStats(
        perReplicate.map((r) => r.peak_flashpoint_risk),
        seed + 9103,
        bootstrapResamples
      ),
      horizon_years: computeDistributionStats(
        perReplicate.map((r) => r.horizon_years),
        seed + 9104,
        bootstrapResamples
      ),
      deception_risk: computeDistributionStats(
        perReplicate.map((r) => r.deception_risk),
        seed + 9105,
        bootstrapResamples
      ),
      repair_rate_pct: computeDistributionStats(
        perReplicate.map((r) => r.repair_rate_pct),
        seed + 9106,
        bootstrapResamples
      ),
      high_flashpoint_share_pct: computeDistributionStats(
        perReplicate.map((r) => r.high_flashpoint_share_pct),
        seed + 9107,
        bootstrapResamples
      ),
      mean_pairwise_gower: computeDistributionStats(
        perReplicate.map((r) => r.mean_pairwise_gower),
        seed + 9108,
        bootstrapResamples
      ),
      silhouette_score: computeDistributionStats(
        perReplicate.map((r) => r.silhouette_score),
        seed + 9109,
        bootstrapResamples
      ),
    },
    per_replicate: perReplicate,
  };

  // 2D Parameter Interaction Heatmap / Phase-Slice Scanner
  const basinMedoids = attractors.basins.map((b) => ({
    cluster_id: b.cluster_id,
    label: b.label,
    medoid_params: ensemble.find((it) => it.id === b.medoid_id)?.parameters,
  }));
  const heatmap = scanParameterInteractionHeatmap({
    anchor,
    x_param: input.heatmap_x_param,
    y_param: input.heatmap_y_param,
    resolution: input.heatmap_resolution,
    metric: input.heatmap_metric,
    basins: basinMedoids,
  });

  const conditions = extractConditionRules(ensemble, conditionTarget);
  const independentModels = compareIndependentModels(ensemble);

  const includeMethodComparison = input.include_method_comparison !== false;
  const methodComparison = includeMethodComparison
    ? runMethodNormalizedComparison({
        seed,
        sampleSize: Math.min(20, sampleSize),
        corpusSignals: signals,
      })
    : null;

  const generatedAt = new Date().toISOString();
  const corpusSha256 = computeCorpusSha256(corpus, signals);
  const paramRanges = buildParamRanges();
  const configHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        engine_version: SIMULATION_ENGINE_VERSION,
        source_mode: sourceMode,
        target_metric: targetMetric,
        condition_target: conditionTarget,
        seed,
        replicates,
        sample_size: sampleSize,
        morris_trajectories: morrisTrajectories,
        scan_parameter: requestedScan,
        heatmap_x_param: heatmap.x_param,
        heatmap_y_param: heatmap.y_param,
        heatmap_resolution: heatmap.resolution,
        heatmap_metric: heatmap.metric,
        include_method_comparison: includeMethodComparison,
        corpus_sha256: corpusSha256,
      })
    )
    .digest("hex");

  const manifest: SweepManifest = {
    manifest_id: `mf_${configHash.slice(0, 12)}`,
    seed,
    replicates,
    replicate_seeds: replicateSeeds,
    engine_version: SIMULATION_ENGINE_VERSION,
    corpus_sha256: corpusSha256,
    param_ranges: paramRanges,
    timestamp: generatedAt,
    method: sourceMode === "corpus" ? "corpus_replay" : "deterministic_sweep",
    source_mode: sourceMode,
    target_metric: targetMetric,
    condition_target: conditionTarget,
    sample_size: ensemble.length,
    corpus_count_used: corpusUsed,
    synthetic_count_used: synthUsed,
    morris_trajectories: morrisTrajectories,
    scan_parameter: requestedScan,
    heatmap_x_param: heatmap.x_param,
    heatmap_y_param: heatmap.y_param,
    heatmap_resolution: heatmap.resolution,
    heatmap_metric: heatmap.metric,
    git_commit: detectGitCommit(),
    config_hash: configHash,
  };

  return {
    generated_at: generatedAt,
    disclosure:
      "All sweep, sensitivity, attractor, transition, heatmap, decision-rule, and independent baseline outputs characterize properties of the OASIOS parameter schema, cross-field rules, and stylized analytical models — not confirmed real-world frequencies.",
    manifest,
    config: {
      source_mode: sourceMode,
      target_metric: targetMetric,
      condition_target: conditionTarget,
      seed,
      replicates,
      sample_size: ensemble.length,
      corpus_count_used: corpusUsed,
      synthetic_count_used: synthUsed,
      morris_trajectories: morrisTrajectories,
      scan_parameter: requestedScan,
    },
    replication,
    attractors,
    sensitivity,
    robustness,
    transitions: {
      target_metric: targetMetric,
      scans,
    },
    heatmap,
    conditions,
    independent_models: independentModels,
    method_comparison: methodComparison,
  };
}
