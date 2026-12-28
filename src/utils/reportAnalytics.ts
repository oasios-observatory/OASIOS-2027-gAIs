import negativeControlsSummary from "../../config/benchmarks/negative_controls_summary.json";
import type {
  AnalysisSuiteData,
  CalibrationReport,
  CentralVsFrontierSummary,
  ClassifierBenchmarkSummary,
  ControlledReferenceSummary,
  CustomPhaseSpaceConfig,
  DiagnosticGateAssessment,
  DistributionStat,
  EmpiricalLayerData,
  ExternalValiditySummary,
  PublicationState,
  QuantitativeObservation,
  ReportProvenanceManifest,
  ResearchQuestionBalanceSummary,
  ScenarioItem,
  SignalItem,
  SignalTrend,
  TrajectoryUncertaintyReportSummary,
  TrendValidationSummary,
} from "../types";

export const FIGURE_3A_X_AXIS = "Alignment Maturity";
export const FIGURE_3A_Y_AXIS = "Deception Risk";

export function formatOptimizerFormula(opt: {
  weights: {
    novelty: number;
    diversity: number;
    consistency: number;
    significance: number;
  };
  significance_formula: string;
  selection_bias_note?: string;
}): string {
  const w = opt.weights;
  const composite = `Composite = ${w.novelty.toFixed(2)}*Nov + ${w.diversity.toFixed(2)}*Div + ${w.consistency.toFixed(2)}*Con + ${w.significance.toFixed(2)}*Sig`;
  const bias = opt.selection_bias_note ? ` | Bias: ${opt.selection_bias_note}` : "";
  return `${composite} | Sig = ${opt.significance_formula}${bias}`;
}

export interface SignalClassificationStat {
  classification: string;
  is_residual?: boolean;
  count: number;
  share: number;
  mean_relevance: number;
  mean_confidence: number;
  mean_keyword_score: number;
  linked_scenarios?: number;
  mean_influence_weight?: number;
}

export interface ExemplarSignalItem extends SignalItem {
  linked_scenarios: number;
  mean_influence_weight: number;
  exemplar_role: string;
  exemplar_rationale: string;
}

export interface ParameterComparisonRow {
  key: string;
  label: string;
  short_label?: string;
  unit: string;
  normalized: boolean;
  all: DistributionStat;
  speculative: DistributionStat;
  evidence_based: DistributionStat;
  genetic?: DistributionStat;
  multi_asi?: DistributionStat;
}

export interface RegimeTagStat {
  tag: string;
  count: number;
  share: number;
  speculative_count: number;
  evidence_count: number;
  genetic_count?: number;
  multi_asi_count?: number;
}

export interface ValidationStageStat {
  stage: string;
  checks: number;
  passed: number;
  errors: number;
  warnings: number;
  pass_rate: number;
}

export interface EnrichedScenarioItem extends ScenarioItem {
  experiment_name: string;
  linked_signals: Array<{
    signal_id: string;
    title: string;
    classification: string;
    relevance_score: number;
    relationship_description: string;
    influence_weight?: number;
  }>;
  validation_checks_count: number;
  validation_warnings_count: number;
}

export interface ExemplarScenarioItem extends EnrichedScenarioItem {
  exemplar_role: string;
  exemplar_rationale: string;
}

export interface ReportDataPayload {
  generated_at: string;
  provenance?: ReportProvenanceManifest;
  diagnostic_gate?: DiagnosticGateAssessment;
  summary: {
    experiments: number;
    parameter_sets: number;
    scenarios: number;
    n_eff_total?: number;
    validated_scenarios: number;
    well_formed_scenarios?: number;
    raw_first_pass_scenarios?: number;
    repaired_to_pass_scenarios?: number;
    rejected_scenarios: number;
    validation_pass_rate: number;
    raw_first_pass_rate?: number;
    post_repair_pass_rate?: number;
    well_formed_rate?: number;
    rejection_rate?: number;
    signals: number;
    unique_events?: number;
    mean_source_multiplicity?: number;
    active_sources: number;
    independence_groups?: number;
    high_impact_signals: number;
    provenance_links: number;
    distinct_regimes: number;
    validated_trends: number;
    total_repairs_applied: number;
    metadata_repairs_applied?: number;
    substantive_repairs_applied?: number;
    rejected_colliding_repairs?: number;
    calibration_runs: number;
    non_mock_calibration_runs?: number;
  };
  signal_analysis: {
    summary: {
      total_signals: number;
      unique_event_count?: number;
      syndicated_event_count?: number;
      mean_source_multiplicity?: number;
      max_source_multiplicity?: number;
      high_impact_count: number;
      active_sources: number;
      independence_groups?: number;
      mean_relevance: number;
      mean_confidence: number;
      evidence_linked_count: number;
      residual_unclassified_count?: number;
      residual_unclassified_share_pct?: number;
    };
    event_clustering?: AnalysisSuiteData["signal_analysis"]["event_clustering"];
    classifications: SignalClassificationStat[];
    scatter_points: AnalysisSuiteData["signal_analysis"]["scatter_points"];
    source_breakdown: AnalysisSuiteData["signal_analysis"]["source_breakdown"];
    source_governance?: AnalysisSuiteData["signal_analysis"]["source_governance"];
    classifier_benchmark?: ClassifierBenchmarkSummary;
    timeline: AnalysisSuiteData["signal_analysis"]["timeline"];
    trends: SignalTrend[];
    trend_validation: TrendValidationSummary;
    exemplar_signals: ExemplarSignalItem[];
  };
  scenario_analysis: {
    speculative_count: number;
    evidence_count: number;
    genetic_count: number;
    multi_asi_count?: number;
    method_summary: AnalysisSuiteData["scenario_analysis"]["method_summary"];
    parameter_comparison: ParameterComparisonRow[];
    correlation_matrix: AnalysisSuiteData["scenario_analysis"]["correlation_matrix"];
    correlation_matrices?: AnalysisSuiteData["scenario_analysis"]["correlation_matrices"];
    phase_space_points: AnalysisSuiteData["scenario_analysis"]["phase_space_points"];
    emergence_modes: AnalysisSuiteData["scenario_analysis"]["emergence_modes"];
    takeoff_speeds: AnalysisSuiteData["scenario_analysis"]["takeoff_speeds"];
    regime_tags: RegimeTagStat[];
    provenance_impact: AnalysisSuiteData["scenario_analysis"]["provenance_impact"];
    provenance_concentration?: AnalysisSuiteData["scenario_analysis"]["provenance_concentration"];
    validation_stages: ValidationStageStat[];
    validation_disclosure?: AnalysisSuiteData["scenario_analysis"]["validation_disclosure"];
    calibration_reports: CalibrationReport[];
    calibration_series: AnalysisSuiteData["scenario_analysis"]["calibration_series"];
    calibration_summary?: AnalysisSuiteData["scenario_analysis"]["calibration_summary"];
    optimizer_specs?: AnalysisSuiteData["scenario_analysis"]["optimizer_specs"];
    observed_bounds?: AnalysisSuiteData["scenario_analysis"]["observed_bounds"];
    cohort_tiers?: CentralVsFrontierSummary;
    controlled_count?: number;
    controlled_reference?: ControlledReferenceSummary;
  };
  empirical_layer?: EmpiricalLayerData;
  quantitative_observations?: QuantitativeObservation[];
  external_validity?: ExternalValiditySummary;
  research_question_balance?: ResearchQuestionBalanceSummary;
  trajectory_uncertainty_summary?: TrajectoryUncertaintyReportSummary;
  simulation_lab_summary?: ReportSimulationLabSummary | null;
  time_series_dynamics?: ReportTimeSeriesDynamics | null;
  exemplar_scenarios: ExemplarScenarioItem[];
  scenarios: EnrichedScenarioItem[];
}

export interface ReportSimulationLabSummary {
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
    source_mode: string;
    target_metric: string;
    condition_target: string;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    heatmap_x_param: string;
    heatmap_y_param: string;
    heatmap_resolution: number;
    heatmap_metric: string;
  };
  replication_headline: {
    replicates: number;
    target_metric: string;
    target_mean: { mean: number; median: number; iqr_low: number; iqr_high: number; ci95_low: number; ci95_high: number };
    max_alignment_lag: { mean: number; median: number; ci95_low: number; ci95_high: number };
    peak_flashpoint_risk: { mean: number; median: number; ci95_low: number; ci95_high: number };
    horizon_years: { mean: number; median: number; ci95_low: number; ci95_high: number };
    deception_risk: { mean: number; median: number; ci95_low: number; ci95_high: number };
    repair_rate_pct: { mean: number; median: number; ci95_low: number; ci95_high: number };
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
    param_type: string;
    mu_star: number;
    sigma: number;
    normalized_importance: number;
  }>;
  heatmap_summary: {
    x_label: string;
    y_label: string;
    resolution: number;
    metric: string;
    min_value: number;
    max_value: number;
    repair_cell_count: number;
    ridge_summary: string;
    top_tipping_edges: Array<{
      from_x: number;
      from_y: number;
      to_x: number;
      to_y: number;
      delta: number;
      regime_changed: boolean;
      from_regime?: string;
      to_regime?: string;
    }>;
    basin_counts: Array<{ label: string; count: number; share_pct: number }>;
  };
  method_comparison?: Array<{
    method: string;
    n: number;
    mean_horizon_years: number;
    mean_alignment_maturity: number;
    mean_deception_risk: number;
    mean_peak_flashpoint_risk: number;
    repair_rate_pct: number;
  }>;
  disclosure: string;
}

export interface ReportTimeSeriesDynamics {
  parameters: {
    bucket: string;
    window_days: number;
    rolling_window_bins: number;
    include_residual: boolean;
    exclude_unverified: boolean;
    z_threshold: number;
    cusum_threshold: number;
    max_lag_days: number;
    lag_step_days: number;
    min_overlap: number;
    data_origin_scope: "verified_external";
  };
  date_range: { start: string | null; end: string | null };
  summary: {
    total_raw_signals: number;
    total_deduplicated_signals: number;
    total_duplicates_excluded: number;
    total_buckets: number;
    non_empty_buckets: number;
    mean_count_per_bucket: number;
    mean_diversity_adjusted_per_bucket: number;
    distinct_sources: number;
    distinct_independence_groups: number;
    unverified_share_pct: number;
    velocity_count: { slope_per_bucket: number; slope_per_day: number; r_squared: number; direction: string };
    velocity_diversity_adjusted: { slope_per_bucket: number; slope_per_day: number; r_squared: number; direction: string };
  };
  series: Array<{
    bucket: string;
    count: number;
    raw_count: number;
    diversity_adjusted_count: number;
    rolling_count: number;
    bias_flags: string[];
  }>;
  feed_coverage_bias: Array<{
    bucket: string;
    flags: string[];
    count: number;
    top_source: string | null;
    top_source_share_pct: number;
    note: string;
  }>;
  changepoints: Array<{
    bucket: string;
    direction: "up" | "down";
    kind: string;
    count: number;
    diversity_adjusted_count: number;
    z_score: number;
    cusum_score: number;
    top_domains: Array<{ domain: string; count: number; share_pct: number }>;
    top_signals: Array<{ title: string; source_name: string; classification?: string }>;
  }>;
  cross_correlations: Array<{
    status: "ok" | "insufficient_data";
    reason: string | null;
    indicator_id: string | null;
    data_origin: string;
    max_overlap_n: number;
    min_overlap: number;
    best_lag_days: number | null;
    best_spearman_rho: number | null;
    best_pearson_r: number | null;
    post_selection_warning?: boolean;
  }>;
  illustrative_seed_excluded_count: number;
  methodology_note: string;
}

export function computeTrajectoryUncertaintySummary(
  scenarios: EnrichedScenarioItem[],
  fallback?: TrajectoryUncertaintyReportSummary | null
): TrajectoryUncertaintyReportSummary | null {
  const withData = scenarios.filter(
    (s) =>
      s.assembled_data.uncertainty_quantification &&
      s.assembled_data.trajectory
  );
  if (withData.length === 0) {
    return fallback ?? null;
  }

  const n = withData.length;
  const epistemicCounts = {
    empirical_signal: 0,
    structural_prior: 0,
    speculative: 0,
    evolved_hybrid: 0,
    ecosystem_derived: 0,
  };
  const regimeCounts = new Map<
    NonNullable<EnrichedScenarioItem["assembled_data"]["trajectory"]>["transition_regime"],
    number
  >();
  let confSum = 0;
  let widthSum = 0;
  let empCovSum = 0;
  let flashSum = 0;
  let lagSum = 0;

  for (const sc of withData) {
    const uq = sc.assembled_data.uncertainty_quantification!;
    const tr = sc.assembled_data.trajectory!;
    confSum += uq.overall_confidence;
    widthSum += uq.mean_interval_width;
    empCovSum += uq.empirical_coverage_ratio;
    flashSum += tr.peak_flashpoint_risk;
    lagSum += tr.max_alignment_lag;
    for (const [k, v] of Object.entries(uq.epistemic_breakdown)) {
      if (k in epistemicCounts) {
        epistemicCounts[k as keyof typeof epistemicCounts] += Number(v) || 0;
      }
    }
    regimeCounts.set(
      tr.transition_regime,
      (regimeCounts.get(tr.transition_regime) ?? 0) + 1
    );
  }

  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const methods = ["speculative", "evidence_based", "genetic", "multi_asi"] as const;
  const byMethod = methods
    .map((method) => {
      const sub = withData.filter((s) => s.generation_method === method);
      if (sub.length === 0) return null;
      const mRegimes = new Map<
        NonNullable<EnrichedScenarioItem["assembled_data"]["trajectory"]>["transition_regime"],
        number
      >();
      let mConf = 0;
      let mEmp = 0;
      let mFlash = 0;
      let mLag = 0;
      for (const sc of sub) {
        const uq = sc.assembled_data.uncertainty_quantification!;
        const tr = sc.assembled_data.trajectory!;
        mConf += uq.overall_confidence;
        mEmp += uq.empirical_coverage_ratio;
        mFlash += tr.peak_flashpoint_risk;
        mLag += tr.max_alignment_lag;
        mRegimes.set(
          tr.transition_regime,
          (mRegimes.get(tr.transition_regime) ?? 0) + 1
        );
      }
      const dom =
        [...mRegimes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
        "logistic_takeoff";
      return {
        method,
        count: sub.length,
        mean_confidence: round3(mConf / sub.length),
        empirical_coverage_ratio: round3(mEmp / sub.length),
        mean_peak_flashpoint_risk: round3(mFlash / sub.length),
        mean_alignment_lag: round3(mLag / sub.length),
        dominant_regime: dom,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    scenarios_covered: n,
    mean_overall_confidence: round3(confSum / n),
    mean_interval_width: round3(widthSum / n),
    empirical_coverage_ratio: round3(empCovSum / n),
    mean_peak_flashpoint_risk: round3(flashSum / n),
    mean_max_alignment_lag: round3(lagSum / n),
    epistemic_source_counts: epistemicCounts,
    transition_regimes: [...regimeCounts.entries()]
      .map(([regime, count]) => ({
        regime,
        count,
        share: round3(count / n),
      }))
      .sort((a, b) => b.count - a.count),
    by_method: byMethod,
  };
}

export interface ReportConfig {
  reportMode: import("./reportPresets").ReportMode;
  periodEndDate?: string;
  includeSignalPhaseSpace?:boolean; includeSimulationLab?:boolean; includeTimeSeriesResearch?:boolean;
  includeControlledStressTests?:boolean; includeMultiAsiTopology?:boolean; includeCollisionDiagnostics?:boolean;
  includePossibilityMap?:boolean;
  title: string;
  subtitle: string;
  author: string;
  methodFilter: "all" | "speculative" | "evidence_based" | "genetic" | "multi_asi";
  exemplarCount: number;
  includeExecutiveSummary: boolean;
  includeObservatoryHealth: boolean;
  includeSignalAnalysis: boolean;
  includeComparativeAnalysis: boolean;
  includeRegimeAndMatrix: boolean;
  includeCorrelationsAndProvenance: boolean;
  includeValidationAndCalibration: boolean;
  includeTrajectoryAndUncertainty: boolean;
  includeRecentScenarios: boolean;
  includeScenarioParameters: boolean;
  includeLimitationsGuide: boolean;
  useFictionalReportNames?: boolean;
  customPhaseSpace?: CustomPhaseSpaceConfig;
}

export interface ReportExplanations {
  executiveSynthesis: string;
  signalGraph: string;
  signalSourcesAndTimeline: string;
  signalTable: string;
  comparativeGraph: string;
  comparativeTable: string;
  phaseSpaceAndRegimeGraph: string;
  scenarioMatrixTable: string;
  correlationAndProvenanceGraph: string;
  calibrationGraph: string;
  calibrationTable: string;
}

export interface CrossMethodMetricDelta {
  label: string;
  primaryValue: string;
  baselineValue: string;
  deltaText: string;
  ciText: string;
  directionNote: string;
}

export interface MethodConfounderEntry {
  method: "speculative" | "evidence_based" | "genetic" | "multi_asi";
  n: number;
  models: string[];
  temperatures: number[];
  seeds: number[];
}

export interface CrossMethodConfounders {
  per_method: MethodConfounderEntry[];
  model_confounded: boolean;
  note: string;
}

export interface CrossMethodInsight {
  headline: string;
  comparisonPair: "genetic_vs_evidence" | "evidence_vs_speculative" | "single_cohort";
  primaryLabel: string;
  baselineLabel: string;
  insightNarrative: string;
  optimizerEffectNote: string;
  sampleCaveat: string;
  metrics: CrossMethodMetricDelta[];
  confounders: CrossMethodConfounders;
}

export interface HealthMetricItem {
  label: string;
  value: string;
  benchmark: string;
  status: "Nominal" | "Attention" | "Critical";
  note: string;
}

export interface PrioritizedActionItem {
  priority: "P1" | "P2" | "P3";
  area: string;
  action: string;
  rationale: string;
  tradeOff: string;
}

export interface ObservatoryHealthAssessment {
  overallStatus: "Nominal" | "Attention" | "Action Needed";
  gateState: PublicationState;
  gateAssessment?: DiagnosticGateAssessment;
  summaryText: string;
  toolDiagnostics: HealthMetricItem[];
  worldSignalCoverage: HealthMetricItem[];
  metrics: HealthMetricItem[];
  actions: PrioritizedActionItem[];
}

export interface TrajectoryPhaseEntry {
  phase: "Foundations" | "Scaling" | "Pivot" | "Emergence" | "Equilibrium";
  anchors: string;
  narrative: string;
}

export interface PhasedScenarioBriefing {
  scenario: ExemplarScenarioItem;
  phases: TrajectoryPhaseEntry[];
  implicationsSummary: Array<{ label: string; text: string }>;
  wildcards: string[];
}

export interface LimitationEntry {
  category: string;
  limitation: string;
  interpretationRule: string;
}

export interface LimitationsGuide {
  scopeNote: string;
  items: LimitationEntry[];
}

export interface ScenarioGeneratorSummary {
  shortLabel: string;
  detailText: string;
  llmCount: number;
  deterministicCount: number;
  observedBreakdown: string;
  configuredTarget: string;
  calibrationModels: string;
}

export function summarizeScenarioGeneratorModels(
  data: ReportDataPayload,
  scopedScenarios?: EnrichedScenarioItem[]
): ScenarioGeneratorSummary {
  const isDet = (m: string) => /deterministic|template|mock|synthesizer/i.test(m);
  const counts = new Map<string, number>();
  const sourceList =
    scopedScenarios && scopedScenarios.length > 0 ? scopedScenarios : data.scenarios;
  for (const s of sourceList) {
    const name = s.model_name || "oasios-deterministic-template-v2";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const llmEntries = sorted.filter(([m]) => !isDet(m));
  const detEntries = sorted.filter(([m]) => isDet(m));
  const llmCount = llmEntries.reduce((acc, [, n]) => acc + n, 0);
  const deterministicCount = detEntries.reduce((acc, [, n]) => acc + n, 0);

  const observedBreakdown =
    sorted.length > 0
      ? sorted
          .map(
            ([m, n]) =>
              `${m} (${n}, ${isDet(m) ? "deterministic template" : "Ollama LLM"})`
          )
          .join(", ")
      : "none";

  const cfgModel = data.provenance?.config_model;
  const cfgSource =
    cfgModel?.config_source ??
    data.provenance?.llm_runtime?.config_source ??
    "config/ollama.json";
  const pipelineOllama =
    data.provenance?.llm_runtime?.pipeline_ollama_model ??
    cfgModel?.default_model ??
    "Gemma3:4b";
  const configuredTarget = cfgModel
    ? `Ollama ${pipelineOllama} (${cfgSource}: ${cfgModel.provider}:${cfgModel.default_model}, T=${cfgModel.temperature ?? 0.7}, top_p=${cfgModel.top_p ?? 0.9})`
    : `Ollama ${pipelineOllama} (${cfgSource}: ollama:Gemma3:4b)`;

  const byModel = data.scenario_analysis.calibration_summary?.by_model ?? [];
  const calibrationModels =
    byModel.length > 0
      ? byModel.map((m) => `${m.model} (${m.total_scenarios} runs)`).join(", ")
      : "Gemma3:4b, qwen2.5:3b";

  const shortLabel =
    llmCount > 0
      ? llmEntries.map(([m, n]) => `${m} (${n})`).join(" + ")
      : `${sorted[0]?.[0] ?? "oasios-deterministic-template-v2"} (offline fallback; no LLM invoked)`;

  const detailText =
    llmCount > 0
      ? `Observed scenario engines: ${observedBreakdown}. Configured local LLM fallback target: ${configuredTarget}. Historical calibration benchmarks: ${calibrationModels}.`
      : `No external LLM was invoked for these ${deterministicCount} scenarios — they were synthesized via ${observedBreakdown}. When local Ollama inference is enabled and reachable, generation targets ${configuredTarget}; historical calibration runs benchmarked ${calibrationModels}.`;

  return {
    shortLabel,
    detailText,
    llmCount,
    deterministicCount,
    observedBreakdown,
    configuredTarget,
    calibrationModels,
  };
}

function formatNum(value: number, decimals = 2): string {
  return Number.isFinite(value) ? value.toFixed(decimals) : "0.00";
}

function numParam(
  sc: EnrichedScenarioItem,
  domain: string,
  key: string,
  fallback = 0
): number {
  const val = sc.structured_data?.[domain]?.[key];
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function effectiveSampleLabel(
  rawN: number,
  nEff: number | undefined
): string {
  if (typeof nEff === "number" && nEff > 0) {
    return `n=${rawN}, n_eff=${nEff.toFixed(1)}`;
  }
  return `n=${rawN}`;
}

function computeDeltaCi95(
  statA: DistributionStat | undefined,
  statB: DistributionStat | undefined,
  fallbackNEffA: number,
  fallbackNEffB: number
): number {
  const sdA = statA?.std_dev ?? 0;
  const sdB = statB?.std_dev ?? 0;
  const neA = Math.max(1, statA?.n_eff ?? fallbackNEffA);
  const neB = Math.max(1, statB?.n_eff ?? fallbackNEffB);
  const seDiff = Math.sqrt((sdA * sdA) / neA + (sdB * sdB) / neB);
  return 1.96 * seDiff;
}

export function selectExemplarScenarios(
  scenarios: EnrichedScenarioItem[],
  targetCount = 6
): ExemplarScenarioItem[] {
  if (scenarios.length === 0) return [];
  const cap = Math.max(1, Math.min(targetCount, scenarios.length));
  const chosen: ExemplarScenarioItem[] = [];
  const usedIds = new Set<string>();

  const maxHorizon = Math.max(
    1,
    ...scenarios.map((s) => numParam(s, "ai_capability_progression", "horizon_years"))
  );
  const maxProd = Math.max(
    1,
    ...scenarios.map((s) =>
      numParam(s, "economic_transformation", "productivity_multiplier")
    )
  );

  const vec = (s: EnrichedScenarioItem) => [
    numParam(s, "asi_emergence", "strategic_decisiveness"),
    numParam(s, "ai_capability_progression", "recursive_self_improvement_rate"),
    numParam(s, "ai_architecture", "agentic_autonomy"),
    numParam(s, "alignment_and_control", "alignment_maturity"),
    numParam(s, "alignment_and_control", "deception_risk"),
    numParam(s, "geopolitical_competition", "race_intensity"),
    numParam(s, "governance_regime", "enforcement_capacity"),
    numParam(s, "human_ai_relationship", "human_agency_preservation"),
    Math.min(1, numParam(s, "ai_capability_progression", "horizon_years") / maxHorizon),
    Math.min(
      1,
      numParam(s, "economic_transformation", "productivity_multiplier") / maxProd
    ),
  ];

  const centroid = new Array(10).fill(0);
  for (const sc of scenarios) {
    const v = vec(sc);
    for (let i = 0; i < 10; i += 1) centroid[i] += v[i];
  }
  for (let i = 0; i < 10; i += 1) centroid[i] /= scenarios.length;

  const distToCentroid = (sc: EnrichedScenarioItem) => {
    const v = vec(sc);
    let sq = 0;
    for (let i = 0; i < 10; i += 1) sq += (v[i] - centroid[i]) ** 2;
    return Math.sqrt(sq / 10);
  };

  const pick = (
    sc: EnrichedScenarioItem | undefined,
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

  const strongest = [...scenarios].sort((a, b) => {
    const sa =
      numParam(a, "alignment_and_control", "alignment_maturity") +
      numParam(a, "governance_regime", "enforcement_capacity") +
      numParam(a, "human_ai_relationship", "human_agency_preservation") -
      numParam(a, "alignment_and_control", "deception_risk") +
      (a.status === "validated" ? 0.25 : 0) +
      Math.min(0.2, a.linked_signals.length * 0.04);
    const sb =
      numParam(b, "alignment_and_control", "alignment_maturity") +
      numParam(b, "governance_regime", "enforcement_capacity") +
      numParam(b, "human_ai_relationship", "human_agency_preservation") -
      numParam(b, "alignment_and_control", "deception_risk") +
      (b.status === "validated" ? 0.25 : 0) +
      Math.min(0.2, b.linked_signals.length * 0.04);
    return sb - sa;
  })[0];
  if (strongest) {
    pick(
      strongest,
      "Strongest Governance",
      `Peak alignment (${numParam(strongest, "alignment_and_control", "alignment_maturity").toFixed(2)}) & enforcement (${numParam(strongest, "governance_regime", "enforcement_capacity").toFixed(2)}) balance.`
    );
  }

  const fastest = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        numParam(a, "ai_capability_progression", "horizon_years") -
          numParam(b, "ai_capability_progression", "horizon_years") ||
        numParam(b, "asi_emergence", "strategic_decisiveness") -
          numParam(a, "asi_emergence", "strategic_decisiveness")
    )[0];
  if (fastest) {
    pick(
      fastest,
      "Extreme: Earliest Horizon",
      `Shortest target horizon (${fastest.assembled_data.scenario.target_horizon_years}y, takeoff=${fastest.assembled_data.scenario.emergence_profile.takeoff_speed}, decisiveness=${numParam(fastest, "asi_emergence", "strategic_decisiveness").toFixed(2)}).`
    );
  }

  const highestRisk = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort((a, b) => {
      const ra =
        numParam(a, "alignment_and_control", "deception_risk") +
        numParam(a, "geopolitical_competition", "race_intensity") -
        numParam(a, "alignment_and_control", "alignment_maturity");
      const rb =
        numParam(b, "alignment_and_control", "deception_risk") +
        numParam(b, "geopolitical_competition", "race_intensity") -
        numParam(b, "alignment_and_control", "alignment_maturity");
      return rb - ra;
    })[0];
  if (highestRisk) {
    pick(
      highestRisk,
      "Extreme: Peak Risk",
      `Highest risk differential (deception=${numParam(highestRisk, "alignment_and_control", "deception_risk").toFixed(2)}, race=${numParam(highestRisk, "geopolitical_competition", "race_intensity").toFixed(2)}, align=${numParam(highestRisk, "alignment_and_control", "alignment_maturity").toFixed(2)}).`
    );
  }

  const centroidScenario = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort((a, b) => distToCentroid(a) - distToCentroid(b))[0];
  if (centroidScenario) {
    pick(
      centroidScenario,
      "Corpus Average (Centroid)",
      `Closest to 10-dimension corpus mean (dist=${distToCentroid(centroidScenario).toFixed(3)}, horizon=${centroidScenario.assembled_data.scenario.target_horizon_years}y, align=${numParam(centroidScenario, "alignment_and_control", "alignment_maturity").toFixed(2)}).`
    );
  }

  const longest = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        numParam(b, "ai_capability_progression", "horizon_years") -
          numParam(a, "ai_capability_progression", "horizon_years") ||
        numParam(a, "ai_capability_progression", "recursive_self_improvement_rate") -
          numParam(b, "ai_capability_progression", "recursive_self_improvement_rate")
    )[0];
  if (longest) {
    pick(
      longest,
      "Extreme: Longest Horizon",
      `Slowest emergence extreme (${longest.assembled_data.scenario.target_horizon_years}y horizon, RSI=${numParam(longest, "ai_capability_progression", "recursive_self_improvement_rate").toFixed(2)}).`
    );
  }

  const peakProd = [...scenarios]
    .filter((s) => !usedIds.has(s.id))
    .sort(
      (a, b) =>
        numParam(b, "economic_transformation", "productivity_multiplier") -
        numParam(a, "economic_transformation", "productivity_multiplier")
    )[0];
  if (peakProd) {
    pick(
      peakProd,
      "Extreme: Peak Productivity",
      `Maximum productivity extreme (${numParam(peakProd, "economic_transformation", "productivity_multiplier").toFixed(2)}x multiplier).`
    );
  }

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
          `Representative ${method} trajectory (horizon=${rep.assembled_data.scenario.target_horizon_years}y, align=${numParam(rep, "alignment_and_control", "alignment_maturity").toFixed(2)}).`
        );
      }
    }
  }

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

export function buildReportExplanations(
  data: ReportDataPayload,
  filteredScenarios: EnrichedScenarioItem[],
  exemplarScenarios: ExemplarScenarioItem[],
  methodFilter: ReportConfig["methodFilter"]
): ReportExplanations {
  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;
  const domainClasses = sig.classifications.filter(
    (c) => !c.is_residual && c.classification !== "general_weak_signal"
  );
  const leadingDomainClass = domainClasses[0] ?? sig.classifications[0];
  const residualClass = sig.classifications.find(
    (c) => c.is_residual || c.classification === "general_weak_signal"
  );
  const strongestSig = sig.exemplar_signals[0];
  const topTrend = sig.trends[0];
  const topSource = sig.source_breakdown[0];

  const avgSigRelevance = sig.summary.mean_relevance;
  const avgSigConfidence = sig.summary.mean_confidence;
  const highImpactCount = sig.summary.high_impact_count;
  const specWatchCount = sig.scatter_points.filter(
    (p) => p.relevance_score >= 0.5 && p.confidence_score < 0.55
  ).length;

  const horizonRow = sc.parameter_comparison.find((r) => r.key === "horizon_years");
  const alignRow = sc.parameter_comparison.find((r) => r.key === "alignment_maturity");
  const decisivenessRow = sc.parameter_comparison.find(
    (r) => r.key === "strategic_decisiveness"
  );
  const prodRow = sc.parameter_comparison.find(
    (r) => r.key === "productivity_multiplier"
  );

  const specAlign = alignRow?.speculative.mean ?? 0;
  const evAlign = alignRow?.evidence_based.mean ?? 0;
  const genAlign = alignRow?.genetic?.mean ?? 0;
  const alignDelta = evAlign - specAlign;
  const geneticCount = sc.genetic_count ?? 0;

  const crossMethod = buildCrossMethodInsight(data);

  const topRegime = sc.regime_tags[0];
  const secondRegime = sc.regime_tags[1];
  const topEmergence = sc.emergence_modes[0];
  const topTakeoff = sc.takeoff_speeds[0];
  const topCorr = sc.correlation_matrix.top_pairs[0];
  const secondCorr = sc.correlation_matrix.top_pairs[1];
  const genTopCorr = sc.correlation_matrices?.genetic?.top_pairs?.[0];
  const evTopCorr = sc.correlation_matrices?.evidence_based?.top_pairs?.[0];
  const provConc = sc.provenance_concentration;
  const topProv = sc.provenance_impact[0];

  const calSummary = sc.calibration_summary;
  const nonMockRuns = sc.calibration_reports.filter((r) => !r.mock);
  const weightedFirstPassPct =
    calSummary?.weighted_first_pass_pct ??
    (nonMockRuns.length > 0
      ? (nonMockRuns.reduce(
          (acc, r) => acc + (r.summary?.rates?.first_pass_valid ?? 0),
          0
        ) /
          nonMockRuns.length) *
        100
      : 0);
  const weightedLatencySec =
    calSummary?.weighted_latency_sec ??
    (nonMockRuns.length > 0
      ? nonMockRuns.reduce(
          (acc, r) => acc + (r.summary?.latency_seconds?.all?.mean ?? 0),
          0
        ) / nonMockRuns.length
      : 0);

  const wellFormedCount = summary.well_formed_scenarios ?? summary.validated_scenarios;
  const wellFormedRate = summary.well_formed_rate ?? summary.validation_pass_rate;
  const rawFirstPassCount =
    summary.raw_first_pass_scenarios ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_scenarios ??
    wellFormedCount;
  const rawFirstPassRate =
    summary.raw_first_pass_rate ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_rate_pct ??
    (summary.scenarios > 0
      ? Math.round((rawFirstPassCount / summary.scenarios) * 1000) / 10
      : 0);
  const metadataRepairs =
    summary.metadata_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.metadata_repairs_applied ??
    0;
  const substantiveRepairs =
    summary.substantive_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.substantive_repairs_applied ??
    0;
  const rejectedCollidingRepairs =
    summary.rejected_colliding_repairs ??
    data.scenario_analysis.validation_disclosure?.rejected_colliding_repairs ??
    0;
  const repairBreakdownText =
    metadataRepairs > 0 || substantiveRepairs > 0 || rejectedCollidingRepairs > 0
      ? ` (${metadataRepairs} metadata sync, ${substantiveRepairs} substantive rewrite${rejectedCollidingRepairs > 0 ? `, ${rejectedCollidingRepairs} colliding rejected` : ""})`
      : "";
  const rejectionRate =
    summary.rejection_rate ??
    (summary.scenarios > 0
      ? Math.round((summary.rejected_scenarios / summary.scenarios) * 1000) / 10
      : 0);

  const methodLabel =
    methodFilter === "all"
      ? "speculative, evidence-based, genetic evolutionary, and multi-ASI interaction workflows"
      : methodFilter === "speculative"
      ? "the speculative sampling workflow"
      : methodFilter === "genetic"
      ? "the genetic evolutionary pipeline"
      : methodFilter === "multi_asi"
      ? "the multi-ASI interacting ecosystem pipeline"
      : "the evidence-based workflow";

  const genModelSummary = summarizeScenarioGeneratorModels(data, filteredScenarios);

  const reconciliationNote = buildHistoricalReconciliationNote(data);
  const executiveSynthesis = [
    `This dossier synthesizes ${summary.scenarios} structured scenario runs (similarity-adjusted n_eff=${formatNum(summary.n_eff_total ?? summary.scenarios, 1)}) across ${summary.experiments} experiments (raw first-pass: ${rawFirstPassCount}/${summary.scenarios} [${rawFirstPassRate}%], post-repair pass: ${wellFormedCount}/${summary.scenarios} [${wellFormedRate}%], unresolved failures: ${summary.rejected_scenarios} [${rejectionRate}%]; ${summary.total_repairs_applied} repairs${repairBreakdownText}) alongside ${summary.signals} external weak signals from ${summary.active_sources} sources (${summary.independence_groups ?? "?"} independence groups) and ${summary.provenance_links} provenance links.`,
    [genModelSummary.detailText, crossMethod.insightNarrative].filter(Boolean).join(" "),
    [
      leadingDomainClass
        ? `Among substantive domain classes, ${leadingDomainClass.classification} leads (${leadingDomainClass.count} signals, ${leadingDomainClass.share}% share, mean relevance ${formatNum(leadingDomainClass.mean_relevance, 3)}), while ${residualClass?.count ?? 0} non-domain or unclassified residual items fall into general_weak_signal (${residualClass?.share ?? 0}%) and are excluded from substantive anchoring in ${methodFilter === "all" ? "prior generation" : methodLabel}.`
        : "",
      reconciliationNote,
    ]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const benchmark = sig.classifier_benchmark;
  const gateFnrText =
    benchmark?.ai_context_gate !== undefined
      ? `; AI-context gate false-negative rate is ${benchmark.ai_context_gate.false_negative_rate_pct}% (${benchmark.ai_context_gate.false_negatives}/${benchmark.ai_context_gate.ai_positive_count} positive items missed)`
      : "";
  const substF1Text =
    benchmark?.macro_f1_substantive_pct !== undefined
      ? `, substantive-class Macro F1 (excl. general_weak_signal) ${benchmark.macro_f1_substantive_pct}%`
      : "";
  const bootCiText = benchmark?.bootstrap_ci95
    ? ` (95% bootstrap CI [${benchmark.bootstrap_ci95.macro_f1_pct[0]}%, ${benchmark.bootstrap_ci95.macro_f1_pct[1]}%], B=${benchmark.bootstrap_ci95.iterations})`
    : "";
  const clfVerText = benchmark?.classifier_version
    ? ` [${benchmark.classifier_version}, sha256:${benchmark.classifier_sha256?.slice(0, 10) ?? "n/a"}, leakage=${benchmark.leakage_audit?.status ?? "n/a"}]`
    : "";
  const uniqueEvents = sig.summary.unique_event_count ?? sig.summary.total_signals;
  const syndicatedEvents = sig.summary.syndicated_event_count ?? 0;
  const meanMult = sig.summary.mean_source_multiplicity ?? 1;
  const signalGraph = [
    `Figures 1A and 1B inspect all ${sig.summary.total_signals} signals clustered into ${uniqueEvents} unique underlying events (${syndicatedEvents} syndicated multi-source clusters, mean source multiplicity ${formatNum(meanMult, 2)}x) across ${sig.classifications.length} classes (corpus mean relevance ${formatNum(avgSigRelevance, 3)}, mean confidence ${formatNum(avgSigConfidence, 3)}).`,
    benchmark
      ? `On the ${benchmark.total_cases}-item external multi-label benchmark (${benchmark.benchmark_name}, across all 6 connectors; legacy 24-item self-authored gold set excluded)${clfVerText}, the rule classifier achieves Macro F1 ${benchmark.macro_f1_pct}%${bootCiText}${substF1Text}, Micro F1 ${benchmark.micro_f1_pct ?? benchmark.macro_f1_pct}%, and primary-class accuracy ${benchmark.primary_accuracy_pct ?? benchmark.overall_accuracy_pct}%${gateFnrText}.`
      : "",
    `${highImpactCount} signals fall inside the High-Impact Anchor quadrant (Relevance >= 0.50 and Confidence >= 0.55), while ${specWatchCount} sit in Speculative Watch.`,
    residualClass
      ? `Note that general_weak_signal (${residualClass.count} items, ${residualClass.share}% share, mean rel=${formatNum(residualClass.mean_relevance, 3)}) is an unclassified/noise-gated residual bucket—not an empirical prior anchor.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const govSummary = sig.source_governance;
  const signalSourcesAndTimeline = [
    `Figure 1C and Table 1C capture ingestion across ${sig.source_breakdown.length} sources spanning ${govSummary?.independence_group_count ?? "?"} independence groups over ${sig.timeline.length} active dates.`,
    topSource
      ? `The highest-volume source is ${topSource.source_name} (${topSource.count} signals, ${topSource.share}% share, mean relevance ${formatNum(topSource.mean_relevance, 3)}, review status=${topSource.review_status ?? "unverified"}).`
      : "No active feed source statistics available.",
    govSummary
      ? `Source provenance comprises ${govSummary.reviewed_or_editorial_signals} editorial/moderated items, ${govSummary.preprint_or_community_signals} preprints/community artifacts, ${govSummary.vendor_disclosure_signals} vendor blogs, and ${govSummary.unverified_or_crowd_signals} unverified crowd/code items.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const mentionSumPct = sig.trend_validation.total_mention_share_pct;
  const themeOverlapNote =
    sig.trend_validation.is_overlapping &&
    typeof mentionSumPct === "number" &&
    mentionSumPct > 0
      ? ` Thematic shares are multi-label overlapping and sum to ${mentionSumPct}%${
          mentionSumPct > 100 ? " (>100%)" : ""
        } because individual signals can match multiple (or zero) ontology themes.`
      : "";

  const signalTable = [
    `Table 1A curates ${sig.exemplar_signals.length} boundary and centroid signals from ${sig.summary.total_signals} collected.`,
    strongestSig
      ? `Top composite signal: "${strongestSig.title}" (${strongestSig.classification}, rel=${formatNum(strongestSig.relevance_score, 3)}, conf=${formatNum(strongestSig.confidence_score, 2)}).`
      : "",
    `Table 1B lists ${sig.trends.length} recurring themes across ${sig.trend_validation.ontology_concepts_checked} ontology concepts (${sig.trend_validation.rejected_candidate_count} ${sig.trend_validation.rejected_candidate_count === 1 ? "candidate" : "candidates"} rejected, ${sig.trend_validation.filtered_noise_terms_count} non-domain tokens filtered)${topTrend ? `, led by "${topTrend.topic}" (${topTrend.signal_count} signals, ${Math.round(topTrend.share * 100)}%)` : ""}.${themeOverlapNote}`,
  ]
    .filter(Boolean)
    .join(" ");

  const specDisp = sc.method_summary.speculative.within_group_dispersion;
  const evDisp = sc.method_summary.evidence_based.within_group_dispersion;
  const genDisp = sc.method_summary.genetic.within_group_dispersion;
  const multiAsiCount = sc.multi_asi_count ?? sc.method_summary.multi_asi?.count ?? 0;
  const multiAsiDisp = sc.method_summary.multi_asi?.within_group_dispersion ?? 0;
  const specNEff = sc.method_summary.speculative.n_eff ?? sc.speculative_count;
  const evNEff = sc.method_summary.evidence_based.n_eff ?? sc.evidence_count;
  const genNEff = sc.method_summary.genetic.n_eff ?? geneticCount;
  const multiAsiNEff = sc.method_summary.multi_asi?.n_eff ?? multiAsiCount;

  const comparativeGraph = [
    `Figures 2A and 2B compare Speculative (${effectiveSampleLabel(sc.speculative_count, specNEff)}, 8D dispersion ${formatNum(specDisp, 3)}), Evidence-Based (${effectiveSampleLabel(sc.evidence_count, evNEff)}, dispersion ${formatNum(evDisp, 3)}), Genetic (${effectiveSampleLabel(geneticCount, genNEff)}, dispersion ${formatNum(genDisp, 3)})${multiAsiCount > 0 ? `, and Multi-ASI (${effectiveSampleLabel(multiAsiCount, multiAsiNEff)}, dispersion ${formatNum(multiAsiDisp, 3)})` : ""} cohorts.`,
    evDisp < 0.08 && sc.evidence_count >= 5
      ? `Low within-group dispersion (${formatNum(evDisp, 3)}) compresses Evidence-Based effective sample size to n_eff=${evNEff.toFixed(1)}, meaning the ${sc.evidence_count} runs behave statistically like ~${Math.round(evNEff)} independent draws rather than ${sc.evidence_count}.`
      : "",
    sc.speculative_count > 0 && sc.evidence_count > 0
      ? `Alignment maturity moves by ${alignDelta >= 0 ? "+" : ""}${formatNum(alignDelta, 3)} between Evidence-Based (${formatNum(evAlign, 3)}) and Speculative (${formatNum(specAlign, 3)}); Genetic (mean ${formatNum(genAlign, 3)}) reflects evolutionary optimizer selection objectives rather than neutral world-state frequency.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const comparativeTable = [
    `Tables 2A and 2B pair raw counts and full-30D Gower similarity-adjusted effective sample sizes (n_eff) with seeded bootstrap 95% percentile intervals bounded strictly within observed Min–Max ranges.`,
    horizonRow && prodRow
      ? `Across the observed corpus, target horizon spans ${horizonRow.all.min}–${horizonRow.all.max} years (mean ${formatNum(horizonRow.all.mean, 1)}y, 95% CI [${formatNum(horizonRow.all.ci95_lower ?? horizonRow.all.min, 1)}, ${formatNum(horizonRow.all.ci95_upper ?? horizonRow.all.max, 1)}]), and productivity spans ${formatNum(prodRow.all.min, 2)}x–${formatNum(prodRow.all.max, 2)}x (mean ${formatNum(prodRow.all.mean, 2)}x, 95% CI [${formatNum(prodRow.all.ci95_lower ?? prodRow.all.min, 2)}, ${formatNum(prodRow.all.ci95_upper ?? prodRow.all.max, 2)}]).`
      : "",
    decisivenessRow
      ? `Strategic decisiveness spans ${formatNum(decisivenessRow.all.min, 2)}–${formatNum(decisivenessRow.all.max, 2)} (mean ${formatNum(decisivenessRow.all.mean, 2)}, SD ${formatNum(decisivenessRow.all.std_dev, 2)}).`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const phaseSpaceAndRegimeGraph = [
    `Figure 3A projects ${sc.phase_space_points.length} generated trajectories onto ${FIGURE_3A_X_AXIS} vs. ${FIGURE_3A_Y_AXIS}; Figures 3B and 3C break down emergence modes, takeoff speeds, and deterministically mapped regime tags.`,
    topEmergence && topTakeoff
      ? `Modal emergence mode is ${topEmergence.category} (${topEmergence.total} scenarios, ${topEmergence.share}%); modal takeoff speed is ${topTakeoff.category} (${topTakeoff.total}, ${topTakeoff.share}%).`
      : "",
    topRegime
      ? `Top regime tag is "${topRegime.tag}" (${topRegime.count} scenarios, ${topRegime.share}%${secondRegime ? `; runner-up "${secondRegime.tag}" at ${secondRegime.count} / ${secondRegime.share}%` : ""}).`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const filteredWellFormed = filteredScenarios.filter((s) => s.status === "validated").length;
  const filteredAvgHorizon =
    filteredScenarios.length > 0
      ? filteredScenarios.reduce(
          (acc, s) => acc + s.assembled_data.scenario.target_horizon_years,
          0
        ) / filteredScenarios.length
      : 0;

  const scenarioMatrixTable = [
    `Table 3 distills ${exemplarScenarios.length} boundary and centroid exemplars across ${filteredScenarios.length} scoped runs (${filteredWellFormed}/${filteredScenarios.length} schema-conformant / well-formed, mean horizon ${formatNum(filteredAvgHorizon, 1)}y).`,
    `Section 08 expands these exemplars into structured 5-phase briefings labeled with deterministic template status so generator mechanics are separated from empirical evidence.`,
  ].join(" ");

  const topSpearman = sc.correlation_matrix.top_spearman_pairs?.[0];
  const correlationAndProvenanceGraph = [
    `Figure 4A maps both pairwise Pearson linear (r) and Spearman rank (rho) correlations across generated parameters (pooled n=${summary.scenarios}; inspectable within Speculative, Evidence-Based, Genetic, and Multi-ASI sub-cohorts).`,
    topCorr
      ? `Pooled generator correlation is strongest for ${topCorr.dim_a} <-> ${topCorr.dim_b} (r = ${topCorr.r >= 0 ? "+" : ""}${topCorr.r.toFixed(3)}${typeof topCorr.rho === "number" ? `, rho = ${topCorr.rho >= 0 ? "+" : ""}${topCorr.rho.toFixed(3)}` : ""})${topSpearman && (topSpearman.dim_a !== topCorr.dim_a || topSpearman.dim_b !== topCorr.dim_b) ? `; peak rank association is ${topSpearman.dim_a} <-> ${topSpearman.dim_b} (rho = ${topSpearman.rho >= 0 ? "+" : ""}${topSpearman.rho.toFixed(3)})` : ""}${secondCorr ? `, followed by ${secondCorr.dim_a} <-> ${secondCorr.dim_b} (r = ${secondCorr.r >= 0 ? "+" : ""}${secondCorr.r.toFixed(3)})` : ""}. Within methods, top correlations shift (${evTopCorr ? `Evidence top |r|=${Math.abs(evTopCorr.r).toFixed(2)} [${evTopCorr.dim_a} × ${evTopCorr.dim_b}]` : ""}${genTopCorr ? `; Genetic top |r|=${Math.abs(genTopCorr.r).toFixed(2)} [${genTopCorr.dim_a} × ${genTopCorr.dim_b}]` : ""}), confirming these reflect generator constraints and selection pressures rather than universal causal laws.`
      : "Insufficient scenarios for pairwise correlation calculation.",
    provConc
      ? `Figure 4B audits provenance linkage and concentration (${provConc.total_links} links across ${provConc.unique_signals_linked} unique signals; Top-1 signal capture=${provConc.top1_evidence_capture_pct}% of evidence runs, HHI=${provConc.herfindahl_hhi.toFixed(4)}): ${provConc.diagnostic_note}`
      : topProv
      ? `Figure 4B audits downstream provenance across ${sc.provenance_impact.length} linked classes.`
      : "No explicit signal-to-scenario provenance links have been recorded yet.",
  ].join(" ");

  const totalChecks = sc.validation_stages.reduce((acc, st) => acc + st.checks, 0);
  const totalStageErrors = sc.validation_stages.reduce((acc, st) => acc + st.errors, 0);
  const totalStageWarnings = sc.validation_stages.reduce((acc, st) => acc + st.warnings, 0);

  const nonMockDateList = nonMockRuns
    .map((r) => r.generated_at?.slice(0, 10) ?? null)
    .filter((d): d is string => Boolean(d))
    .sort();
  const calEarliestDate = calSummary?.earliest_date ?? nonMockDateList[0] ?? null;
  const calLatestDate =
    calSummary?.latest_date ?? nonMockDateList[nonMockDateList.length - 1] ?? null;
  const calDateRangeLabel =
    calSummary?.date_range ??
    (calEarliestDate && calLatestDate
      ? calEarliestDate === calLatestDate
        ? calEarliestDate
        : `${calEarliestDate}..${calLatestDate}`
      : null);

  const byModelText =
    calSummary && calSummary.by_model.length > 0
      ? calSummary.by_model
          .map(
            (m) =>
              `${m.model}: ${m.weighted_first_pass_pct}% valid / ${m.weighted_latency_sec}s latency (${m.runs} runs, ${m.total_scenarios} scenarios)`
          )
          .join("; ")
      : "";

  const calibrationGraph = [
    `Figure 5 audits ${calSummary?.non_mock_runs ?? nonMockRuns.length} historical real-model calibration runs${calDateRangeLabel ? ` (as of ${calLatestDate}, window ${calDateRangeLabel})` : ""} spanning ${calSummary?.non_mock_scenarios ?? 0} scenarios, explicitly excluding ${calSummary?.mock_runs_excluded ?? 0} synthetic mock fixture run(s) (${calSummary?.mock_scenarios_excluded ?? 0} scenarios) from aggregate scoring.`,
    (calSummary?.non_mock_scenarios ?? 0) > 0
      ? `Scenario-weighted non-mock first-pass schema validity is ${formatNum(weightedFirstPassPct, 1)}% at ${formatNum(weightedLatencySec, 1)}s weighted mean latency (${byModelText}).`
      : "No non-mock calibration benchmark runs were detected.",
  ]
    .filter(Boolean)
    .join(" ");

  const calibrationTable = [
    `Tables 5A and 5B separate live schema/consistency checks (${totalChecks} checks, ${totalStageErrors} errors, ${totalStageWarnings} warnings; raw first-pass ${rawFirstPassCount}/${summary.scenarios} [${rawFirstPassRate}%], post-repair pass ${wellFormedCount}/${summary.scenarios} [${wellFormedRate}%], unresolved failures ${summary.rejected_scenarios} [${rejectionRate}%]; ${summary.total_repairs_applied} repairs${repairBreakdownText}) from historical calibration benchmarks${calDateRangeLabel ? ` (${calDateRangeLabel})` : ""}.`,
    `In Table 5B, Repair Calls counts post-generation validation retry re-prompts (0 indicates every scenario passed schema validation on its initial synthesis LLM call despite 91s–278s generation latency). Validators verify Draft-07 schema compliance, numeric bounds, and intra-scenario text-parameter alignment; they cannot validate real-world forecasting accuracy, external base rates, or post-generation signal truth.`,
  ].join(" ");

  return {
    executiveSynthesis,
    signalGraph,
    signalSourcesAndTimeline,
    signalTable,
    comparativeGraph,
    comparativeTable,
    phaseSpaceAndRegimeGraph,
    scenarioMatrixTable,
    correlationAndProvenanceGraph,
    calibrationGraph,
    calibrationTable,
  };
}

export const COMPARATIVE_MIN_N = 10;
export const COMPARATIVE_MIN_NEFF = 5;

export function buildHistoricalReconciliationNote(data: ReportDataPayload): string {
  const clfVer = data.signal_analysis.classifier_benchmark?.classifier_version ?? "current";
  const genModels = (data.provenance?.observed_models ?? [])
    .map((m) => m.model)
    .slice(0, 2)
    .join(", ") || "recorded runtime";
  return `Historical Reconciliation Note: Before comparing this corpus (n=${data.summary.scenarios}, ${data.summary.signals} signals, classifier=${clfVer}, models=${genModels}) numerically against earlier 139- or 84-scenario reports, reconcile cohort size, generator mode (deterministic vs. live LLM), classifier revision (earlier reports used legacy ~39.7% Macro F1 taxonomy), and feed governance coverage.`;
}

export function buildCrossMethodInsight(data: ReportDataPayload): CrossMethodInsight {
  const sc = data.scenario_analysis;
  const rows = sc.parameter_comparison;
  const findRow = (k: string) => rows.find((r) => r.key === k);

  const autonomyRow = findRow("agentic_autonomy");
  const alignRow = findRow("alignment_maturity");
  const humanRow = findRow("human_agency_preservation");
  const deceptionRow = findRow("deception_risk");
  const horizonRow = findRow("horizon_years");

  const hasGen = (sc.genetic_count ?? 0) > 0;
  const hasEv = (sc.evidence_count ?? 0) > 0;
  const hasSpec = (sc.speculative_count ?? 0) > 0;

  const evNEff = sc.method_summary.evidence_based.n_eff ?? sc.evidence_count;
  const specNEff = sc.method_summary.speculative.n_eff ?? sc.speculative_count;
  const genNEff = sc.method_summary.genetic.n_eff ?? sc.genetic_count;

  const fmtDelta = (d: number, decimals = 3) =>
    `${d >= 0 ? "+" : ""}${d.toFixed(decimals)}`;

  const usedSpec =
    sc.optimizer_specs?.find((o) => o.observed_scenarios > 0) ?? sc.optimizer_specs?.[0];
  const optimizerEffectNote = usedSpec
    ? `Optimizer selection note (${usedSpec.objective}, w=${usedSpec.weights.novelty}/${usedSpec.weights.diversity}/${usedSpec.weights.consistency}/${usedSpec.weights.significance}): ${usedSpec.selection_bias_note} Observed genetic extremes reflect this fitness objective rather than unbiased properties of possible futures.`
    : "Optimizer selection note: Genetic trajectories are selected by multi-objective fitness pressure (novelty, diversity, consistency, significance) rather than neutral probability sampling.";

  const methodsOrder = ["speculative", "evidence_based", "genetic", "multi_asi"] as const;
  const scenariosList = data.scenarios ?? [];
  const perMethod: MethodConfounderEntry[] = methodsOrder.map((method) => {
    const subset = scenariosList.filter((s) => s.generation_method === method);
    const models = [...new Set(subset.map((s) => String(s.model_name ?? "").trim()).filter(Boolean))].sort();
    const temperatures = [
      ...new Set(
        subset
          .map((s) => s.assembled_data?.provenance?.llm_temperature)
          .filter((t): t is number => typeof t === "number" && Number.isFinite(t))
      ),
    ].sort((a, b) => a - b);
    const seeds = [
      ...new Set(
        subset
          .map((s) => s.random_seed)
          .filter((seed): seed is number => typeof seed === "number" && Number.isFinite(seed))
      ),
    ].sort((a, b) => a - b);
    return {
      method,
      n: subset.length,
      models,
      temperatures,
      seeds,
    };
  });
  const activeMethods = perMethod.filter((m) => m.n > 0);
  const distinctModelSets = new Set(
    activeMethods.map((m) => (m.models.length > 0 ? m.models.join("|") : "unspecified"))
  );
  const modelConfounded = activeMethods.length >= 2 && distinctModelSets.size > 1;
  const confounders: CrossMethodConfounders = {
    per_method: perMethod,
    model_confounded: modelConfounded,
    note: modelConfounded
      ? "Methods use different generator models; method and model effects are confounded. Run scripts/run-method-comparison.ts with a fixed model and temperature."
      : activeMethods.length >= 2
      ? "Active methods share the same recorded generator model set."
      : "Single active method; cross-method model confounding cannot be evaluated.",
  };

  if (hasGen && hasEv) {
    const genAuto = autonomyRow?.genetic?.mean ?? 0;
    const evAuto = autonomyRow?.evidence_based.mean ?? 0;
    const genAlign = alignRow?.genetic?.mean ?? 0;
    const evAlign = alignRow?.evidence_based.mean ?? 0;
    const genHuman = humanRow?.genetic?.mean ?? 0;
    const evHuman = humanRow?.evidence_based.mean ?? 0;
    const genDecep = deceptionRow?.genetic?.mean ?? 0;
    const evDecep = deceptionRow?.evidence_based.mean ?? 0;
    const genHor = horizonRow?.genetic?.mean ?? 0;
    const evHor = horizonRow?.evidence_based.mean ?? 0;

    const ciAuto = computeDeltaCi95(
      autonomyRow?.genetic,
      autonomyRow?.evidence_based,
      genNEff,
      evNEff
    );
    const ciAlign = computeDeltaCi95(
      alignRow?.genetic,
      alignRow?.evidence_based,
      genNEff,
      evNEff
    );
    const ciHuman = computeDeltaCi95(
      humanRow?.genetic,
      humanRow?.evidence_based,
      genNEff,
      evNEff
    );
    const ciDecep = computeDeltaCi95(
      deceptionRow?.genetic,
      deceptionRow?.evidence_based,
      genNEff,
      evNEff
    );
    const ciHor = computeDeltaCi95(
      horizonRow?.genetic,
      horizonRow?.evidence_based,
      genNEff,
      evNEff
    );

    const dAuto = genAuto - evAuto;
    const dAlign = genAlign - evAlign;
    const dHuman = genHuman - evHuman;
    const dDecep = genDecep - evDecep;
    const dHor = genHor - evHor;

    const genIsPilot = sc.genetic_count < COMPARATIVE_MIN_N || genNEff < COMPARATIVE_MIN_NEFF;
    const evIsPilot = sc.evidence_count < COMPARATIVE_MIN_N || evNEff < COMPARATIVE_MIN_NEFF;
    const pilotGateActive = genIsPilot || evIsPilot;
    const genTag = genIsPilot ? " [PILOT]" : "";
    const evTag = evIsPilot ? " [PILOT]" : "";

    const sampleCaveat = `Effective sample sizes: Genetic n_eff=${genNEff.toFixed(1)} (raw n=${sc.genetic_count}${genTag}) vs. Evidence-Based n_eff=${evNEff.toFixed(1)} (raw n=${sc.evidence_count}${evTag}).${pilotGateActive ? ` Minimum-n guard triggered (requires n>=${COMPARATIVE_MIN_N} and n_eff>=${COMPARATIVE_MIN_NEFF} per arm); smaller cohort labeled PILOT—do not treat deltas as definitive comparative optimizer claims.` : evNEff < 10 ? " Evidence-Based cohort has n_eff < 10 due to near-replicate clustering; treat deltas and ±95% CI bounds directionally." : ""}`;

    return {
      headline: `${pilotGateActive ? "Pilot " : ""}Optimizer vs. Prior Baseline: Genetic (n=${sc.genetic_count}, n_eff=${genNEff.toFixed(1)}${genTag}) vs. Evidence-Based (n=${sc.evidence_count}, n_eff=${evNEff.toFixed(1)}${evTag})`,
      comparisonPair: "genetic_vs_evidence",
      primaryLabel: `Genetic (n_eff=${genNEff.toFixed(1)}${genTag})`,
      baselineLabel: `Evidence (n_eff=${evNEff.toFixed(1)}${evTag})`,
      insightNarrative: `${pilotGateActive ? "Pilot Optimizer Comparison (under n>=10 / n_eff>=5 guard; exploratory only): " : "Key Optimizer Comparison: "}Relative to Evidence-Based baselines (${effectiveSampleLabel(sc.evidence_count, evNEff)}${evTag}), Genetic optimization (${effectiveSampleLabel(sc.genetic_count, genNEff)}${genTag}) shifts generator outputs by ${fmtDelta(dAuto)} ± ${ciAuto.toFixed(3)} on agentic autonomy (${formatNum(genAuto, 3)} vs. ${formatNum(evAuto, 3)}), ${fmtDelta(dAlign)} ± ${ciAlign.toFixed(3)} on alignment maturity (${formatNum(genAlign, 3)} vs. ${formatNum(evAlign, 3)}), ${fmtDelta(dHuman)} ± ${ciHuman.toFixed(3)} on human agency (${formatNum(genHuman, 3)} vs. ${formatNum(evHuman, 3)}), ${fmtDelta(dDecep)} ± ${ciDecep.toFixed(3)} on deception risk (${formatNum(genDecep, 3)} vs. ${formatNum(evDecep, 3)}), and ${fmtDelta(dHor, 1)}y ± ${ciHor.toFixed(1)}y on target horizon (${formatNum(genHor, 1)}y vs. ${formatNum(evHor, 1)}y). Because Genetic runs optimize fitness score, these shifts measure optimizer search behavior rather than empirical likelihoods.`,
      optimizerEffectNote,
      sampleCaveat,
      metrics: [
        {
          label: "Agentic Autonomy",
          primaryValue: formatNum(genAuto, 3),
          baselineValue: formatNum(evAuto, 3),
          deltaText: fmtDelta(dAuto),
          ciText: `±${ciAuto.toFixed(3)} (95% CI)`,
          directionNote: dAuto >= 0 ? "Optimizer selects higher autonomy" : "Lower autonomous agency",
        },
        {
          label: "Alignment Maturity",
          primaryValue: formatNum(genAlign, 3),
          baselineValue: formatNum(evAlign, 3),
          deltaText: fmtDelta(dAlign),
          ciText: `±${ciAlign.toFixed(3)} (95% CI)`,
          directionNote: dAlign >= 0 ? "Higher alignment score selected" : "Lower alignment score",
        },
        {
          label: "Human Agency Preservation",
          primaryValue: formatNum(genHuman, 3),
          baselineValue: formatNum(evHuman, 3),
          deltaText: fmtDelta(dHuman),
          ciText: `±${ciHuman.toFixed(3)} (95% CI)`,
          directionNote: dHuman >= 0 ? "Higher human retention" : "Optimizer-compressed agency",
        },
        {
          label: "Deception Risk",
          primaryValue: formatNum(genDecep, 3),
          baselineValue: formatNum(evDecep, 3),
          deltaText: fmtDelta(dDecep),
          ciText: `±${ciDecep.toFixed(3)} (95% CI)`,
          directionNote: dDecep > 0 ? "Wider upper deception tail" : "Lower deceptive mean",
        },
      ],
      confounders,
    };
  }

  if (hasEv && hasSpec) {
    const evAuto = autonomyRow?.evidence_based.mean ?? 0;
    const specAuto = autonomyRow?.speculative.mean ?? 0;
    const evAlign = alignRow?.evidence_based.mean ?? 0;
    const specAlign = alignRow?.speculative.mean ?? 0;
    const evHuman = humanRow?.evidence_based.mean ?? 0;
    const specHuman = humanRow?.speculative.mean ?? 0;
    const evDecep = deceptionRow?.evidence_based.mean ?? 0;
    const specDecep = deceptionRow?.speculative.mean ?? 0;
    const evHor = horizonRow?.evidence_based.mean ?? 0;
    const specHor = horizonRow?.speculative.mean ?? 0;

    const ciAuto = computeDeltaCi95(
      autonomyRow?.evidence_based,
      autonomyRow?.speculative,
      evNEff,
      specNEff
    );
    const ciAlign = computeDeltaCi95(
      alignRow?.evidence_based,
      alignRow?.speculative,
      evNEff,
      specNEff
    );
    const ciHuman = computeDeltaCi95(
      humanRow?.evidence_based,
      humanRow?.speculative,
      evNEff,
      specNEff
    );
    const ciDecep = computeDeltaCi95(
      deceptionRow?.evidence_based,
      deceptionRow?.speculative,
      evNEff,
      specNEff
    );
    const ciHor = computeDeltaCi95(
      horizonRow?.evidence_based,
      horizonRow?.speculative,
      evNEff,
      specNEff
    );

    const dAuto = evAuto - specAuto;
    const dAlign = evAlign - specAlign;
    const dHuman = evHuman - specHuman;
    const dDecep = evDecep - specDecep;
    const dHor = evHor - specHor;

    const sampleCaveat = `Effective sample sizes: Evidence n_eff=${evNEff.toFixed(1)} (raw n=${sc.evidence_count}) vs. Speculative n_eff=${specNEff.toFixed(1)} (raw n=${sc.speculative_count}).`;

    return {
      headline: `Prior Grounding Shift: Evidence-Based (n_eff=${evNEff.toFixed(1)}) vs. Speculative (n_eff=${specNEff.toFixed(1)})`,
      comparisonPair: "evidence_vs_speculative",
      primaryLabel: `Evidence (n_eff=${evNEff.toFixed(1)})`,
      baselineLabel: `Speculative (n_eff=${specNEff.toFixed(1)})`,
      insightNarrative: `Key Method Comparison: Evidence-Based priors (${effectiveSampleLabel(sc.evidence_count, evNEff)}) versus Speculative sampling (${effectiveSampleLabel(sc.speculative_count, specNEff)}) shift autonomy by ${fmtDelta(dAuto)} ± ${ciAuto.toFixed(3)} (${formatNum(evAuto, 3)} vs. ${formatNum(specAuto, 3)}), alignment maturity by ${fmtDelta(dAlign)} ± ${ciAlign.toFixed(3)} (${formatNum(evAlign, 3)} vs. ${formatNum(specAlign, 3)}), human agency by ${fmtDelta(dHuman)} ± ${ciHuman.toFixed(3)} (${formatNum(evHuman, 3)} vs. ${formatNum(specHuman, 3)}), deception risk by ${fmtDelta(dDecep)} ± ${ciDecep.toFixed(3)} (${formatNum(evDecep, 3)} vs. ${formatNum(specDecep, 3)}), and target horizon by ${fmtDelta(dHor, 1)}y ± ${ciHor.toFixed(1)}y (${formatNum(evHor, 1)}y vs. ${formatNum(specHor, 1)}y).`,
      optimizerEffectNote,
      sampleCaveat,
      metrics: [
        {
          label: "Agentic Autonomy",
          primaryValue: formatNum(evAuto, 3),
          baselineValue: formatNum(specAuto, 3),
          deltaText: fmtDelta(dAuto),
          ciText: `±${ciAuto.toFixed(3)} (95% CI)`,
          directionNote: dAuto >= 0 ? "Signal priors raise autonomy" : "Lower autonomy baseline",
        },
        {
          label: "Alignment Maturity",
          primaryValue: formatNum(evAlign, 3),
          baselineValue: formatNum(specAlign, 3),
          deltaText: fmtDelta(dAlign),
          ciText: `±${ciAlign.toFixed(3)} (95% CI)`,
          directionNote: dAlign >= 0 ? "Evidence raises alignment" : "Lower alignment baseline",
        },
        {
          label: "Human Agency Preservation",
          primaryValue: formatNum(evHuman, 3),
          baselineValue: formatNum(specHuman, 3),
          deltaText: fmtDelta(dHuman),
          ciText: `±${ciHuman.toFixed(3)} (95% CI)`,
          directionNote: dHuman >= 0 ? "Stronger human oversight" : "Tighter agency trade-off",
        },
        {
          label: "Deception Risk",
          primaryValue: formatNum(evDecep, 3),
          baselineValue: formatNum(specDecep, 3),
          deltaText: fmtDelta(dDecep),
          ciText: `±${ciDecep.toFixed(3)} (95% CI)`,
          directionNote: dDecep > 0 ? "Higher empirical risk signal" : "Reduced deception drift",
        },
      ],
      confounders,
    };
  }

  return {
    headline: "Single-Cohort Baseline Summary",
    comparisonPair: "single_cohort",
    primaryLabel: "Current Cohort",
    baselineLabel: "Reference",
    insightNarrative: `Current corpus holds S=${sc.speculative_count}, E=${sc.evidence_count}, G=${sc.genetic_count}, M=${sc.multi_asi_count ?? 0} trajectories (n_eff=${formatNum(data.summary.n_eff_total ?? data.summary.scenarios, 1)}). Run multiple methods to evaluate cross-method 95% confidence deltas.`,
    optimizerEffectNote,
    sampleCaveat: "Multi-cohort comparisons require at least two non-empty methods.",
    metrics: [
      {
        label: "Agentic Autonomy",
        primaryValue: formatNum(autonomyRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        ciText: `±${formatNum(autonomyRow?.all.ci95_halfwidth ?? 0, 3)}`,
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Alignment Maturity",
        primaryValue: formatNum(alignRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        ciText: `±${formatNum(alignRow?.all.ci95_halfwidth ?? 0, 3)}`,
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Human Agency Preservation",
        primaryValue: formatNum(humanRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        ciText: `±${formatNum(humanRow?.all.ci95_halfwidth ?? 0, 3)}`,
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Deception Risk",
        primaryValue: formatNum(deceptionRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        ciText: `±${formatNum(deceptionRow?.all.ci95_halfwidth ?? 0, 3)}`,
        directionNote: "Single-cohort baseline",
      },
      ],
      confounders,
    };
  }

export function buildObservatoryHealth(
  data: ReportDataPayload
): ObservatoryHealthAssessment {
  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;

  const totalChecks = sc.validation_stages.reduce((a, b) => a + b.checks, 0);
  const totalErrors = sc.validation_stages.reduce((a, b) => a + b.errors, 0);
  const totalWarnings = sc.validation_stages.reduce((a, b) => a + b.warnings, 0);

  const wellFormedCount = summary.well_formed_scenarios ?? summary.validated_scenarios;
  const wellFormedRate = summary.well_formed_rate ?? summary.validation_pass_rate;
  const rawFirstPassCount =
    summary.raw_first_pass_scenarios ??
    sc.validation_disclosure?.raw_first_pass_scenarios ??
    wellFormedCount;
  const rawFirstPassRate =
    summary.raw_first_pass_rate ??
    sc.validation_disclosure?.raw_first_pass_rate_pct ??
    (summary.scenarios > 0
      ? Math.round((rawFirstPassCount / summary.scenarios) * 1000) / 10
      : 0);
  const metadataRepairs =
    summary.metadata_repairs_applied ??
    sc.validation_disclosure?.metadata_repairs_applied ??
    0;
  const substantiveRepairs =
    summary.substantive_repairs_applied ??
    sc.validation_disclosure?.substantive_repairs_applied ??
    0;
  const rejectedCollidingRepairs =
    summary.rejected_colliding_repairs ??
    sc.validation_disclosure?.rejected_colliding_repairs ??
    0;
  const rejectionRate =
    summary.rejection_rate ??
    (summary.scenarios > 0
      ? Math.round((summary.rejected_scenarios / summary.scenarios) * 1000) / 10
      : 0);

  const linkCoverage =
    sig.summary.total_signals > 0
      ? Math.round((sig.summary.evidence_linked_count / sig.summary.total_signals) * 100)
      : 0;
  const highImpactShare =
    sig.summary.total_signals > 0
      ? Math.round((sig.summary.high_impact_count / sig.summary.total_signals) * 100)
      : 0;
  const repairsPerScenario =
    summary.scenarios > 0 ? summary.total_repairs_applied / summary.scenarios : 0;

  const specC = sc.speculative_count ?? 0;
  const evC = sc.evidence_count ?? 0;
  const genC = sc.genetic_count ?? 0;
  const multiAsiC = sc.multi_asi_count ?? sc.method_summary.multi_asi?.count ?? 0;
  const specNEff = sc.method_summary.speculative.n_eff ?? specC;
  const evNEff = sc.method_summary.evidence_based.n_eff ?? evC;
  const genNEff = sc.method_summary.genetic.n_eff ?? genC;
  const multiAsiNEff = sc.method_summary.multi_asi?.n_eff ?? multiAsiC;
  const minNEff = Math.min(specNEff, evNEff, genNEff);
  const populatedMethods = [specC, evC, genC].filter((c) => c > 0).length;

  const provConc = sc.provenance_concentration;
  const top1Capture = provConc?.top1_evidence_capture_pct ?? 0;
  const hhi = provConc?.herfindahl_hhi ?? 0;

  const calSummary = sc.calibration_summary;
  const nonMockCalReports = sc.calibration_reports.filter((r) => !r.mock);
  const calDates = nonMockCalReports
    .map((r) => r.generated_at?.slice(0, 10) ?? null)
    .filter((d): d is string => Boolean(d))
    .sort();
  const calEarliestDate = calSummary?.earliest_date ?? calDates[0] ?? null;
  const calLatestDate =
    calSummary?.latest_date ?? calDates[calDates.length - 1] ?? null;
  const calDateRange =
    calSummary?.date_range ??
    (calEarliestDate && calLatestDate
      ? calEarliestDate === calLatestDate
        ? calEarliestDate
        : `${calEarliestDate}..${calLatestDate}`
      : null);

  const benchmark = sig.classifier_benchmark;
  const gov = sig.source_governance;

  const gate = data.diagnostic_gate;
  const gateState: PublicationState = gate?.publication_state ?? "cleared";
  const top1MaxPct = gate?.thresholds.top1_provenance_capture_max_pct ?? 35;
  const evMinNEff = gate?.thresholds.evidence_min_n_eff ?? 3.0;
  const advisoryMinNEff = gate?.thresholds.advisory_min_n_eff ?? 10;
  const top1BlockedByGate = Boolean(
    gate?.blocking_reasons.some((r) => r.metric === "top1_provenance_capture_pct")
  );
  const nEffBlockedByGate = Boolean(
    gate?.blocking_reasons.some(
      (r) => r.metric === "evidence_n_eff" || r.metric === "cohort_n_eff"
    )
  );

  // Group A: Pipeline & Generator Diagnostics (Tool Integrity)
  const wellFormedStatus: HealthMetricItem["status"] =
    wellFormedRate >= 90 ? "Nominal" : wellFormedRate >= 70 ? "Attention" : "Critical";
  const provConcentrationStatus: HealthMetricItem["status"] =
    summary.provenance_links === 0 || top1BlockedByGate || top1Capture > top1MaxPct
      ? "Critical"
      : !provConc?.differential_shift_detected
      ? "Attention"
      : "Nominal";
  const effectiveBalanceStatus: HealthMetricItem["status"] =
    populatedMethods < 3 || nEffBlockedByGate || (evC > 0 && evNEff < evMinNEff)
      ? "Critical"
      : minNEff < advisoryMinNEff
      ? "Attention"
      : "Nominal";
  const calibrationStatus: HealthMetricItem["status"] =
    (calSummary?.non_mock_runs ?? 0) === 0
      ? "Attention"
      : (calSummary?.weighted_first_pass_pct ?? 0) >= 90
      ? "Nominal"
      : "Attention";

  const gateStatusLabel: HealthMetricItem["status"] =
    gateState === "blocked"
      ? "Critical"
      : gateState === "flagged"
      ? "Attention"
      : "Nominal";

  const isSampleSizeOnlyReason = (r: { code: string; reason_class?: string }) =>
    r.reason_class === "sample_size_only" || r.code === "EVIDENCE_LOW_SAMPLE_COUNT";
  const qualityFlagReasons = gate
    ? gate.flag_reasons.filter((r) => !isSampleSizeOnlyReason(r))
    : [];
  const sampleSizeOnlyFlags = gate
    ? gate.flag_reasons.filter((r) => isSampleSizeOnlyReason(r))
    : [];
  const onlySampleSizeFlagged =
    Boolean(gate) &&
    gateState === "flagged" &&
    (gate?.blocking_reasons.length ?? 0) === 0 &&
    qualityFlagReasons.length === 0 &&
    sampleSizeOnlyFlags.length > 0;

  const gateMetricRow: HealthMetricItem[] = gate
    ? [
        {
          label: "Automated Publication Gate",
          value: onlySampleSizeFlagged
            ? `TOO SMALL TO ASSESS (${gate.blocking_reasons.length} blk / 0 quality flg)`
            : `${gate.publication_state.toUpperCase()} (${gate.blocking_reasons.length} blk / ${qualityFlagReasons.length} flg${sampleSizeOnlyFlags.length > 0 ? ` · ${sampleSizeOnlyFlags.length} sample-size` : ""})`,
          benchmark: `n_eff>=${gate.thresholds.evidence_min_n_eff.toFixed(1)} · Top1<=${gate.thresholds.top1_provenance_capture_max_pct}%`,
          status: onlySampleSizeFlagged ? "Attention" : gateStatusLabel,
          note:
            gate.blocking_reasons.length > 0
              ? gate.blocking_reasons.map((r) => r.message).join(" | ")
              : onlySampleSizeFlagged
              ? `Too small to assess (sample size only, not counted as a quality flag): ${sampleSizeOnlyFlags.map((r) => r.message).join(" | ")}`
              : gate.flag_reasons.length > 0
              ? gate.flag_reasons.map((r) => r.message).join(" | ")
              : `Cleared applicable publication rules (ev_n_eff=${gate.metrics.evidence_n_eff ?? "n/a"}, top1=${gate.metrics.top1_provenance_capture_pct}%, sem_warn=${gate.metrics.semantic_warnings_on_validated}, overall boilerplate=${gate.metrics.boilerplate_rate_pct}%, unrelated=${gate.metrics.unrelated_boilerplate_rate_pct??"unavailable"}).`,
        },
      ]
    : [];

  const toolDiagnostics: HealthMetricItem[] = [
    ...gateMetricRow,
    {
      label: "Raw vs. Post-Repair Validation",
      value: `Raw ${rawFirstPassRate}% · Post ${wellFormedRate}% · Fail ${rejectionRate}%`,
      benchmark: `Raw ${rawFirstPassCount}/${summary.scenarios} | Post ${wellFormedCount}/${summary.scenarios}`,
      status:
        rejectionRate > 10 || rawFirstPassRate < 60
          ? "Critical"
          : rawFirstPassRate < 85 || substantiveRepairs > 0
          ? "Attention"
          : wellFormedStatus,
      note: `${totalChecks} internal checks (${totalErrors} errors, ${totalWarnings} warnings); ${summary.total_repairs_applied} repairs (${metadataRepairs} metadata sync, ${substantiveRepairs} substantive rewrite${rejectedCollidingRepairs > 0 ? `, ${rejectedCollidingRepairs} colliding rejected` : ""}). Does not test external predictive truth.`,
    },
    {
      label: "Evidence Provenance Concentration",
      value:
        provConc && provConc.total_links > 0
          ? `Top-1 ${top1Capture}% · HHI ${hhi.toFixed(3)}`
          : `${summary.provenance_links} links`,
      benchmark: `Top-1 <= ${top1MaxPct}% · ${linkCoverage}% linked`,
      status: provConcentrationStatus,
      note: provConc
        ? `${provConc.unique_signals_linked}/${sig.summary.total_signals} signals linked (cap=${top1MaxPct}%); align spread=${provConc.align_spread.toFixed(3)}, dec spread=${provConc.dec_spread.toFixed(3)}`
        : `${sig.summary.evidence_linked_count}/${sig.summary.total_signals} linked`,
    },
    {
      label: "Cohort Effective Sample Size (n_eff)",
      value: `n_eff: S=${specNEff.toFixed(1)} E=${evNEff.toFixed(1)} G=${genNEff.toFixed(1)}${multiAsiC > 0 ? ` M=${multiAsiNEff.toFixed(1)}` : ""}`,
      benchmark: `Raw S=${specC} E=${evC} G=${genC}${multiAsiC > 0 ? ` M=${multiAsiC}` : ""}`,
      status: effectiveBalanceStatus,
      note:
        evC > 0 && evNEff < evMinNEff
          ? `Evidence n_eff (${evNEff.toFixed(1)}) is below blocking gate floor (${evMinNEff.toFixed(1)}) due to replicate clustering`
          : minNEff < advisoryMinNEff
          ? `At least one cohort has n_eff < ${advisoryMinNEff} due to replicate clustering (treat deltas directionally)`
          : `All primary methods achieve n_eff >= ${advisoryMinNEff}`,
    },
    {
      label: "Non-Mock Calibration & Repair Load",
      value: calSummary
        ? `${calSummary.weighted_first_pass_pct}% valid (${calSummary.weighted_latency_sec}s) · ${repairsPerScenario.toFixed(2)} repairs/scen`
        : `${sc.calibration_reports.length} runs · ${repairsPerScenario.toFixed(2)} repairs/scen`,
      benchmark: ">=90% valid | <1.0 rep/scen",
      status: calibrationStatus,
      note: calSummary
        ? `${calLatestDate ? `As of ${calLatestDate} (${calDateRange}); ` : ""}${calSummary.non_mock_runs} real run(s), ${calSummary.non_mock_scenarios} scen (${calSummary.mock_runs_excluded} mock excl.); ${summary.total_repairs_applied} live repairs (${metadataRepairs} meta / ${substantiveRepairs} subst${rejectedCollidingRepairs > 0 ? ` / ${rejectedCollidingRepairs} rej` : ""}).`
        : `${summary.total_repairs_applied} live repairs (${metadataRepairs} meta / ${substantiveRepairs} subst)`,
    },
    {
      label: "Validator Detection Rate (Negative Controls)",
      value: `${negativeControlsSummary.controls_rejected}/${negativeControlsSummary.controls_total} (${negativeControlsSummary.detection_rate_pct.toFixed(1)}%)`,
      benchmark: "Validator property (not scenarios)",
      status:
        negativeControlsSummary.controls_rejected ===
        negativeControlsSummary.controls_total
          ? "Nominal"
          : negativeControlsSummary.detection_rate_pct >= 75
          ? "Attention"
          : "Critical",
      note: `Property of the validators, not of the generated scenarios. Rejected ${negativeControlsSummary.controls_rejected}/${negativeControlsSummary.controls_total} deliberately defective control payloads. Detection gaps (${negativeControlsSummary.detection_gaps.length}): ${negativeControlsSummary.detection_gaps.length > 0 ? negativeControlsSummary.detection_gaps.join(", ") : "none"}.`,
    },
  ];

  // Group B: External Corpus & World-Signal Coverage
  const residualShare = sig.summary.residual_unclassified_share_pct ?? 0;
  const gateFnr = benchmark?.ai_context_gate?.false_negative_rate_pct ?? 0;
  const signalClassifierStatus: HealthMetricItem["status"] =
    (benchmark?.macro_f1_pct ?? 0) >= 60 &&
    gateFnr <= 10 &&
    residualShare <= 65
      ? "Nominal"
      : sig.summary.total_signals > 0
      ? "Attention"
      : "Critical";
  const sourceGovStatus: HealthMetricItem["status"] =
    (gov?.independence_group_count ?? sig.summary.active_sources) >= 6 &&
    (gov?.unverified_or_crowd_signals ?? 0) / Math.max(1, sig.summary.total_signals) < 0.35
      ? "Nominal"
      : "Attention";
  const obsVerifiedCount =
    data.empirical_layer?.verified_observations_count ??
    (data.quantitative_observations ?? []).filter(
      (o) => o.data_origin === "verified_external"
    ).length;
  const obsSeedCount = data.empirical_layer?.illustrative_seed_count ?? 0;
  const evProspective =
    data.external_validity?.prospective_resolved_count ??
    data.external_validity?.resolved_count ??
    0;
  const evRetroImported =
    data.external_validity?.retrospective_imported_resolved_count ??
    data.external_validity?.backfill_resolved_count ??
    0;
  const evRetroImportedBrier =
    data.external_validity?.retrospective_imported_brier_score ??
    data.external_validity?.backfill_brier_score ??
    null;
  const evTotal = data.external_validity?.total_questions ?? 0;
  const bssText =
    data.external_validity?.brier_skill_score !== null &&
    data.external_validity?.brier_skill_score !== undefined
      ? `, BSS=${data.external_validity.brier_skill_score >= 0 ? "+" : ""}${data.external_validity.brier_skill_score.toFixed(3)}`
      : "";
  const calClaimNote =
    evProspective < 10
      ? data.external_validity?.calibration_claim_note || "No calibration claim can be made."
      : "";
  const empiricalStatus: HealthMetricItem["status"] =
    data.empirical_layer?.summary_status === "adequate" ? "Nominal" : "Attention";

  const worldSignalCoverage: HealthMetricItem[] = [
    {
      label: "External Signal Classification & Noise Gate",
      value: `${sig.summary.total_signals} signals (${highImpactShare}% high)`,
      benchmark: benchmark
        ? `Macro F1 ${benchmark.macro_f1_pct}% · Gate FNR ${gateFnr}%`
        : `${residualShare}% residual`,
      status: signalClassifierStatus,
      note: `${sig.summary.high_impact_count} high-impact anchors; ${sig.summary.residual_unclassified_count ?? 0} (${residualShare}%) in general_weak_signal residual${benchmark ? ` · ${benchmark.benchmark_name} (n=${benchmark.total_cases})` : ""}`,
    },
    {
      label: "Source Governance & Independence",
      value: `${sig.summary.active_sources} feeds (${gov?.independence_group_count ?? "?"} groups)`,
      benchmark: `${gov?.reviewed_or_editorial_signals ?? 0} editorial / ${gov?.preprint_or_community_signals ?? 0} preprint`,
      status: sourceGovStatus,
      note: `${gov?.unverified_or_crowd_signals ?? 0} crowd/unreviewed repo items; feed licenses & editorial status tracked in Table 1C`,
    },
    {
      label: "Empirical Time-Series & External Validity",
      value: `${data.empirical_layer?.summary_status ?? "insufficient_data"} (${obsVerifiedCount} verified${obsSeedCount > 0 ? `, ${obsSeedCount} seed` : ""})`,
      benchmark: `${evProspective} prosp / ${evRetroImported} retro+imp (${evTotal} total)`,
      status: empiricalStatus,
      note:
        obsVerifiedCount > 0 || evProspective > 0 || evRetroImported > 0
          ? `${obsVerifiedCount} verified external obs${obsSeedCount > 0 ? ` (${obsSeedCount} illustrative seed excluded)` : ""}; Prospective resolved n=${evProspective}${data.external_validity?.mean_brier_score !== null && data.external_validity?.mean_brier_score !== undefined ? ` (Brier=${data.external_validity.mean_brier_score.toFixed(4)}${bssText})` : " (Brier=n/a)"}; Retrospective/imported resolved n=${evRetroImported}${evRetroImportedBrier !== null ? ` (Brier=${evRetroImportedBrier.toFixed(4)})` : ""}.${calClaimNote ? ` ${calClaimNote}` : ""}`
          : `Text/abstract trend co-occurrence only; quantitative longitudinal panel series and resolved scorecards remain insufficient_data.${calClaimNote ? ` ${calClaimNote}` : ""}`,
    },
  ];

  const metrics = [...toolDiagnostics, ...worldSignalCoverage];

  // Diagnostic-Driven Actions with Explicit Trade-Offs
  const actions: PrioritizedActionItem[] = [];

  if (genC === 0 || evC === 0 || specC === 0) {
    const missing = [
      specC === 0 ? "Speculative" : null,
      evC === 0 ? "Evidence-Based" : null,
      genC === 0 ? "Genetic Evolution" : null,
    ]
      .filter(Boolean)
      .join(", ");
    actions.push({
      priority: "P1",
      area: "Cohort Completeness",
      action: `Generate missing ${missing} trajectory batch (target >= 10 effective samples)`,
      rationale: `Missing cohort coverage prevents 3-way structural comparison.`,
      tradeOff: "Increases compute/generation count; keep random seeds distinct to avoid inflating raw n without raising n_eff.",
    });
  }

  if (provConc && (top1Capture > top1MaxPct || evNEff < advisoryMinNEff)) {
    actions.push({
      priority: "P1",
      area: "Evidence Diversification & Reuse Cap",
      action: `Enforce per-signal reuse cap (<= 35% of batch) and domain-stratified sampling before running new Evidence batches`,
      rationale: `Currently Evidence n_eff is ${evNEff.toFixed(1)} (vs. raw n=${evC}) and top signal capture is ${top1Capture}% (HHI=${hhi.toFixed(3)}). Uncapped naive batches simply duplicate near-identical replicates.`,
      tradeOff: "Tighter reuse caps require a larger high-impact signal pool and increase variance across evidence scenarios, making batch parameter priors less tightly clustered.",
    });
  }

  if (summary.rejected_scenarios > 0 || wellFormedRate < 95) {
    actions.push({
      priority: "P2",
      area: "Rejection & Repair Audit",
      action: `Inspect ${summary.rejected_scenarios} rejected run(s) and check blind spots listed in Table 0C`,
      rationale: `Automated checks catch schema and intra-scenario logic conflicts (${wellFormedRate}% well-formed), not external real-world plausibility.`,
      tradeOff: "Stricter rejection gates lower pass rate and require manual rule tuning when novel architectures appear.",
    });
  }

  actions.push({
    priority: "P2",
    area: "Source Governance & Quantitative Panel",
    action: `Audit feed ToS/licensing (Table 1C) prior to syncing new commercial feeds, and connect >= 1 quantitative baseline time series`,
    rationale: `RSS/news sources (e.g., Ars Technica, MIT Tech Review) vary in commercial redistribution terms, and all 4 empirical indicators currently read 'insufficient_data'.`,
    tradeOff: "Filtering out restrictive commercial feeds narrows headline breadth in exchange for clean MIT-license-compatible attribution and reproducibility.",
  });

  if (actions.length < 4 && (benchmark?.macro_f1_pct ?? 100) < 70) {
    actions.push({
      priority: "P2",
      area: "Classifier Recall & Context-Gate Calibration",
      action: `Raise domain recall and reduce AI-context gate FNR (currently Macro F1=${benchmark?.macro_f1_pct ?? "n/a"}%, Gate FNR=${benchmark?.ai_context_gate?.false_negative_rate_pct ?? "n/a"}% on ${benchmark?.benchmark_name ?? "external eval"})`,
      rationale: `Honest external multi-label evaluation across all 6 connectors shows high precision but substantial residual spill into general_weak_signal.`,
      tradeOff: "Broadening domain dictionaries or context rules improves recall at the risk of higher false-positive domain attribution on borderline tech news.",
    });
  }

  if (gate && gate.publication_state === "blocked") {
    for (const reason of gate.blocking_reasons.slice(0, 2)) {
      const isEvidenceReason =
        reason.metric === "evidence_n_eff" || reason.metric === "top1_provenance_capture_pct";
      const isDuplicateReason = reason.code === "DUPLICATE_NARRATIVE";
      const isBoilerplateReason = reason.code === "BOILERPLATE_RATE_EXCEEDED";
      actions.unshift({
        priority: "P1",
        area: `Publication Gate (${reason.code})`,
        action:
          gate.resample_recommended && isEvidenceReason
            ? "Run programmatic Evidence Re-Sampling (domain-stratified with strict reuse cap) before clearing report"
            : isDuplicateReason
              ? "Review and remove or archive exact/near-duplicate scenario pairs listed in Gate & Collisions"
              : isBoilerplateReason
                ? "Evaluate collisions per experiment, deduplicate repeated structural inputs, or optionally regenerate prose with Ollama for finalist scenarios"
                : `Resolve blocking gate violation on ${reason.metric} (observed ${reason.observed}, threshold ${reason.operator === "<" ? ">=" : "<="} ${reason.threshold})`,
        rationale: reason.message,
        tradeOff: isEvidenceReason
          ? "Blocking prevents under-diversified evidence batches from entering cleared reports; re-sampling preserves the blocked batch for audit while generating a fresh stratified cohort."
          : "Cleaning duplicate pairs or regenerating finalist prose preserves healthy evidence metrics without unnecessarily re-sampling diverse batches.",
      });
    }
  }

  const hasCritical = metrics.some((m) => m.status === "Critical") || gateState === "blocked";
  const hasAttention = metrics.some((m) => m.status === "Attention") || gateState === "flagged";
  const overallStatus: ObservatoryHealthAssessment["overallStatus"] = hasCritical
    ? "Action Needed"
    : hasAttention
    ? "Attention"
    : "Nominal";

  const gatePrefix = gate
    ? `Publication Gate: ${gate.publication_state.toUpperCase()}${
        gate.blocking_reasons.length > 0
          ? ` (${gate.blocking_reasons.length} blocking violation(s))`
          : gate.flag_reasons.length > 0
          ? ` (${gate.flag_reasons.length} advisory flag(s))`
          : ""
      }. `
    : "";

  const summaryText = `${gatePrefix}Observatory health is ${overallStatus}: Section 02 separates Pipeline & Generator Diagnostics (raw first-pass ${rawFirstPassCount}/${summary.scenarios} [${rawFirstPassRate}%], post-repair ${wellFormedCount}/${summary.scenarios} [${wellFormedRate}%], unresolved ${summary.rejected_scenarios} [${rejectionRate}%], Evidence n_eff=${evNEff.toFixed(1)}, non-mock weighted calibration=${calSummary?.weighted_first_pass_pct ?? "n/a"}%) from External World-Signal Coverage (${sig.summary.total_signals} signals across ${gov?.independence_group_count ?? sig.summary.active_sources} independence groups; empirical indicators remain insufficient_data).`;

  return {
    overallStatus,
    gateState,
    gateAssessment: gate,
    summaryText,
    toolDiagnostics,
    worldSignalCoverage,
    metrics,
    actions: actions.slice(0, 4),
  };
}

export function buildPhasedScenarioBriefings(
  exemplarScenarios: ExemplarScenarioItem[]
): PhasedScenarioBriefing[] {
  const strParam = (
    scItem: EnrichedScenarioItem,
    domain: string,
    key: string,
    fallback = "standard"
  ) => {
    const val = scItem.structured_data?.[domain]?.[key];
    return val === undefined || val === null ? fallback : String(val);
  };

  return exemplarScenarios.map((sc) => {
    const s = sc.assembled_data.scenario;
    const prov = sc.assembled_data.provenance;

    const computeScaling = strParam(sc, "technological_development", "compute_scaling");
    const hwBottleneck = strParam(sc, "technological_development", "hardware_bottleneck");
    const paradigm = strParam(sc, "ai_architecture", "paradigm");
    const regModel = strParam(sc, "governance_regime", "regulatory_model");
    const pace = strParam(sc, "ai_capability_progression", "pace");
    const polarity = strParam(sc, "geopolitical_competition", "polarity");
    const distModel = strParam(sc, "economic_transformation", "distribution_model");
    const marketStruct = strParam(sc, "technological_concentration", "market_structure");
    const corrigibility = strParam(sc, "alignment_and_control", "corrigibility");

    const effGain = numParam(sc, "technological_development", "algorithmic_efficiency_gain");
    const rsi = numParam(sc, "ai_capability_progression", "recursive_self_improvement_rate");
    const race = numParam(sc, "geopolitical_competition", "race_intensity");
    const align = numParam(sc, "alignment_and_control", "alignment_maturity");
    const deception = numParam(sc, "alignment_and_control", "deception_risk");
    const enforce = numParam(sc, "governance_regime", "enforcement_capacity");
    const autonomy = numParam(sc, "ai_architecture", "agentic_autonomy");
    const prod = numParam(sc, "economic_transformation", "productivity_multiplier");
    const humanAgency = numParam(sc, "human_ai_relationship", "human_agency_preservation");

    const provSlice = sc.linked_signals.slice(0, 5);
    const topSignalNote =
      provSlice.length > 0
        ? ` Grounded by ${sc.linked_signals.length} external signal anchor(s): ${provSlice
            .map(
              (ls) =>
                `"${ls.title}" (${ls.classification}, rel=${ls.relevance_score.toFixed(2)}${
                  typeof ls.influence_weight === "number"
                    ? `, w=${ls.influence_weight.toFixed(2)}`
                    : ""
                })`
            )
            .join("; ")}.`
        : " Synthesized without direct signal provenance links (prior-driven trajectory).";

    const parentList = (prov?.parent_titles ?? []).filter(Boolean).slice(0, 2);
    const lineageNote =
      sc.generation_method === "genetic" && prov
        ? ` Evolved via ${prov.operator ?? "crossover"} (gen=${prov.generation ?? 1}${
            parentList.length > 0 ? `, parents: ${parentList.join(" x ")}` : ""
          }, objective=${prov.objective ?? "balanced"}, ${prov.mutations_applied?.length ?? 0} mutation(s)).`
        : sc.generation_method === "multi_asi" && prov?.multi_asi
          ? ` Multi-ASI topology (${prov.multi_asi.asi_instances.length} ASIs, regime=${prov.multi_asi.ecosystem_regime}, HHI=${prov.multi_asi.ecosystem_metrics.power_asymmetry_hhi.toFixed(2)}, flashpoint=${prov.multi_asi.ecosystem_metrics.escalatory_flashpoint_risk.toFixed(2)}).`
          : "";

    const phases: TrajectoryPhaseEntry[] = [
      {
        phase: "Foundations",
        anchors: `compute=${computeScaling} · paradigm=${paradigm} · reg=${regModel} · bottleneck=${hwBottleneck}`,
        narrative: `${s.narrative_arcs.catalyst}${topSignalNote}`,
      },
      {
        phase: "Scaling",
        anchors: `pace=${pace} · RSI=${rsi.toFixed(2)} · eff=${effGain.toFixed(2)} · race=${race.toFixed(2)} (${polarity})`,
        narrative: s.narrative_arcs.acceleration,
      },
      {
        phase: "Pivot",
        anchors: `align=${align.toFixed(2)} · deception=${deception.toFixed(2)} · corrigibility=${corrigibility} · enforce=${enforce.toFixed(2)}`,
        narrative: s.narrative_arcs.inflection_point,
      },
      {
        phase: "Emergence",
        anchors: `horizon=${s.target_horizon_years}y · mode=${s.emergence_profile.mode} · takeoff=${s.emergence_profile.takeoff_speed} · decisiveness=${s.emergence_profile.strategic_decisiveness.toFixed(2)} · autonomy=${autonomy.toFixed(2)}`,
        narrative: `${s.executive_summary}${lineageNote}`,
      },
      {
        phase: "Equilibrium",
        anchors: `productivity=${prod.toFixed(2)}x · human_agency=${humanAgency.toFixed(2)} · dist=${distModel} · market=${marketStruct}`,
        narrative: `${s.narrative_arcs.stabilization} Economic outcome: ${s.implications.economic}`,
      },
    ];

    const implicationsSummary = [
      { label: "Geopolitical", text: s.implications.geopolitical },
      { label: "Societal", text: s.implications.societal },
      { label: "Alignment", text: s.implications.alignment },
    ];

    return {
      scenario: sc,
      phases,
      implicationsSummary,
      wildcards: s.wildcards,
    };
  });
}

export function buildLimitationsGuide(data: ReportDataPayload): LimitationsGuide {
  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;
  const specC = sc.speculative_count ?? 0;
  const evC = sc.evidence_count ?? 0;
  const genC = sc.genetic_count ?? 0;
  const multiAsiC = sc.multi_asi_count ?? sc.method_summary.multi_asi?.count ?? 0;

  const specNEff = sc.method_summary.speculative.n_eff ?? specC;
  const evNEff = sc.method_summary.evidence_based.n_eff ?? evC;
  const genNEff = sc.method_summary.genetic.n_eff ?? genC;
  const multiAsiNEff = sc.method_summary.multi_asi?.n_eff ?? multiAsiC;
  const lowEffCohorts = [
    specNEff < 10 ? `Speculative (n=${specC}, n_eff=${specNEff.toFixed(1)})` : null,
    evNEff < 10 ? `Evidence-Based (n=${evC}, n_eff=${evNEff.toFixed(1)})` : null,
    genNEff < 10 ? `Genetic (n=${genC}, n_eff=${genNEff.toFixed(1)})` : null,
    multiAsiC > 0 && multiAsiNEff < 10
      ? `Multi-ASI (n=${multiAsiC}, n_eff=${multiAsiNEff.toFixed(1)})`
      : null,
  ].filter(Boolean);

  const horRow = sc.parameter_comparison.find((r) => r.key === "horizon_years");
  const prodRow = sc.parameter_comparison.find((r) => r.key === "productivity_multiplier");
  const horMin = sc.observed_bounds?.horizon_years.observed_min ?? horRow?.all.min ?? 1;
  const horMax = sc.observed_bounds?.horizon_years.observed_max ?? horRow?.all.max ?? 50;
  const horGenMin = sc.observed_bounds?.horizon_years.generator_min ?? 1;
  const horGenMax = sc.observed_bounds?.horizon_years.generator_max ?? 50;
  const prodMin = sc.observed_bounds?.productivity_multiplier.observed_min ?? prodRow?.all.min ?? 1.1;
  const prodMax = sc.observed_bounds?.productivity_multiplier.observed_max ?? prodRow?.all.max ?? 20.0;
  const prodGenMin = sc.observed_bounds?.productivity_multiplier.generator_min ?? 1.1;
  const prodGenMax = sc.observed_bounds?.productivity_multiplier.generator_max ?? 20.0;

  const controlledC = sc.controlled_count ?? sc.controlled_reference?.count ?? 0;

  return {
    scopeNote: `Interpretive guardrails derived dynamically from the active snapshot (${summary.scenarios} scenarios, n_eff=${formatNum(summary.n_eff_total ?? summary.scenarios, 1)}: S=${specC} [n_eff=${specNEff.toFixed(1)}], E=${evC} [n_eff=${evNEff.toFixed(1)}], G=${genC} [n_eff=${genNEff.toFixed(1)}]${multiAsiC > 0 ? `, M=${multiAsiC} [n_eff=${multiAsiNEff.toFixed(1)}]` : ""}${controlledC > 0 ? `; plus ${controlledC} controlled reference landmark${controlledC === 1 ? "" : "s"} excluded from pooled stats` : ""}; ${sig.summary.total_signals} signals across ${sig.summary.active_sources} feeds; ${sc.calibration_summary?.non_mock_runs ?? sc.calibration_reports.length} non-mock calibration runs).`,
    items: [
      {
        category: "Replicates & Effective Sample Size (n_eff < 10)",
        limitation: `${lowEffCohorts.length > 0 ? `Subgroups with n_eff < 10 (${lowEffCohorts.join(", ")}) reflect replicate clustering and tight parameter dispersion rather than large independent samples.` : `All cohorts currently achieve n_eff >= 10 (S=${specNEff.toFixed(1)}, E=${evNEff.toFixed(1)}, G=${genNEff.toFixed(1)}).`} Statistical intervals use similarity-adjusted n_eff rather than raw scenario counts.`,
        interpretationRule:
          "Read cross-method differences alongside ±95% CI intervals and effective sample size n_eff; never interpret 20 near-duplicate prior draws as 20 independent observations.",
      },
      {
        category: "Optimizer Selection Effects vs. Domain Findings",
        limitation: `Genetic scenarios (n=${genC}) are actively filtered toward evolutionary fitness weights (novelty, diversity, consistency, significance). Observed differences from Evidence-Based or Speculative cohorts reflect what the optimizer rewards rather than base-rate likelihoods of future outcomes.`,
        interpretationRule:
          "Interpret Genetic extremes as boundary stress-test solutions conditioned on active fitness weights (Section 01 / Table 5C), never as predictions of likely trajectories.",
      },
      ...(controlledC > 0
        ? [
            {
              category: "Researcher-Controlled Reference Scenarios (0% Empirical Coverage)",
              limitation: `Controlled scenarios (n=${controlledC}: extreme presets, manual probes, and A -> B interpolation sweeps) are researcher-defined boundary stress tests with locked parameters and zero empirical coverage ('researcher-controlled / non-empirical'). They are excluded from pooled means, n_eff, correlation matrices, regime distributions, and empirical diagnostic gates.`,
              interpretationRule:
                "Read controlled diamond landmarks in Figures 3A/3D and Table 1S/2A strictly as sensitivity reference probes, never as evidence-grounded forecasts or empirical samples.",
            },
          ]
        : []),
      {
        category: "Dynamic Scale Bounds & Generator Constraints",
        limitation: `Eight core axes lie in [0.00, 1.00]; Target Horizon observes ${formatNum(horMin, 0)}–${formatNum(horMax, 0)} years (generator range ${horGenMin}–${horGenMax}y) and Productivity Multiplier observes ${formatNum(prodMin, 2)}x–${formatNum(prodMax, 2)}x (generator range ${prodGenMin}–${prodGenMax}x). Figure 4A reports generated parameter correlations (pooled and within-method).`,
        interpretationRule:
          "Verify correlations inside individual cohorts before attributing linkages to theory—pooled |r| values largely capture cross-method generator offsets and repair rules.",
      },
      {
        category: "Validators, Templated Narratives & Missing Empirical Panel",
        limitation: `Automated validation tests Draft-07 schema compliance and intra-scenario coherence (${summary.well_formed_rate ?? summary.validation_pass_rate}% well-formed; deterministic offline templates use model_name='oasios-deterministic-template-v2'). Quantitative baseline indicators, claims, and signposts carry explicit 'insufficient_data' status.`,
        interpretationRule:
          "Well-formedness proves structural consistency, not empirical accuracy; treat briefings as consistent synthetic artifacts until longitudinal external datasets are attached.",
      },
    ],
  };
}
