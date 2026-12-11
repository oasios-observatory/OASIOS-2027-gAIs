import type {
  AnalysisSuiteData,
  CalibrationReport,
  DistributionStat,
  ScenarioItem,
  SignalItem,
  SignalTrend,
  TrendValidationSummary,
} from "../types";

export interface SignalClassificationStat {
  classification: string;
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
}

export interface RegimeTagStat {
  tag: string;
  count: number;
  share: number;
  speculative_count: number;
  evidence_count: number;
  genetic_count?: number;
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
  summary: {
    experiments: number;
    parameter_sets: number;
    scenarios: number;
    validated_scenarios: number;
    rejected_scenarios: number;
    validation_pass_rate: number;
    signals: number;
    active_sources: number;
    high_impact_signals: number;
    provenance_links: number;
    distinct_regimes: number;
    validated_trends: number;
    total_repairs_applied: number;
    calibration_runs: number;
  };
  signal_analysis: {
    summary: {
      total_signals: number;
      high_impact_count: number;
      active_sources: number;
      mean_relevance: number;
      mean_confidence: number;
      evidence_linked_count: number;
    };
    classifications: SignalClassificationStat[];
    scatter_points: AnalysisSuiteData["signal_analysis"]["scatter_points"];
    source_breakdown: AnalysisSuiteData["signal_analysis"]["source_breakdown"];
    timeline: AnalysisSuiteData["signal_analysis"]["timeline"];
    trends: SignalTrend[];
    trend_validation: TrendValidationSummary;
    exemplar_signals: ExemplarSignalItem[];
  };
  scenario_analysis: {
    speculative_count: number;
    evidence_count: number;
    genetic_count: number;
    method_summary: AnalysisSuiteData["scenario_analysis"]["method_summary"];
    parameter_comparison: ParameterComparisonRow[];
    correlation_matrix: AnalysisSuiteData["scenario_analysis"]["correlation_matrix"];
    phase_space_points: AnalysisSuiteData["scenario_analysis"]["phase_space_points"];
    emergence_modes: AnalysisSuiteData["scenario_analysis"]["emergence_modes"];
    takeoff_speeds: AnalysisSuiteData["scenario_analysis"]["takeoff_speeds"];
    regime_tags: RegimeTagStat[];
    provenance_impact: AnalysisSuiteData["scenario_analysis"]["provenance_impact"];
    validation_stages: ValidationStageStat[];
    calibration_reports: CalibrationReport[];
    calibration_series: AnalysisSuiteData["scenario_analysis"]["calibration_series"];
  };
  exemplar_scenarios: ExemplarScenarioItem[];
  scenarios: EnrichedScenarioItem[];
}

export interface ReportConfig {
  title: string;
  subtitle: string;
  author: string;
  methodFilter: "all" | "speculative" | "evidence_based" | "genetic";
  exemplarCount: number;
  includeExecutiveSummary: boolean;
  includeObservatoryHealth: boolean;
  includeSignalAnalysis: boolean;
  includeComparativeAnalysis: boolean;
  includeRegimeAndMatrix: boolean;
  includeCorrelationsAndProvenance: boolean;
  includeValidationAndCalibration: boolean;
  includeRecentScenarios: boolean;
  includeScenarioParameters: boolean;
  includeLimitationsGuide: boolean;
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
  directionNote: string;
}

export interface CrossMethodInsight {
  headline: string;
  comparisonPair: "genetic_vs_evidence" | "evidence_vs_speculative" | "single_cohort";
  primaryLabel: string;
  baselineLabel: string;
  insightNarrative: string;
  metrics: CrossMethodMetricDelta[];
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
}

export interface ObservatoryHealthAssessment {
  overallStatus: "Nominal" | "Attention" | "Action Needed";
  summaryText: string;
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

export function selectExemplarScenarios(
  scenarios: EnrichedScenarioItem[],
  targetCount = 6
): ExemplarScenarioItem[] {
  if (scenarios.length === 0) return [];
  const cap = Math.max(1, Math.min(targetCount, scenarios.length));
  const chosen: ExemplarScenarioItem[] = [];
  const usedIds = new Set<string>();

  const vec = (s: EnrichedScenarioItem) => [
    numParam(s, "asi_emergence", "strategic_decisiveness"),
    numParam(s, "ai_capability_progression", "recursive_self_improvement_rate"),
    numParam(s, "ai_architecture", "agentic_autonomy"),
    numParam(s, "alignment_and_control", "alignment_maturity"),
    numParam(s, "alignment_and_control", "deception_risk"),
    numParam(s, "geopolitical_competition", "race_intensity"),
    numParam(s, "governance_regime", "enforcement_capacity"),
    numParam(s, "human_ai_relationship", "human_agency_preservation"),
    Math.min(1, numParam(s, "ai_capability_progression", "horizon_years") / 35),
    Math.min(1, numParam(s, "economic_transformation", "productivity_multiplier") / 12),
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

  for (const method of ["genetic", "evidence_based", "speculative"] as const) {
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
  const strParam = (
    scItem: EnrichedScenarioItem,
    domain: string,
    key: string,
    fallback = "n/a"
  ) => {
    const val = scItem.structured_data?.[domain]?.[key];
    return val === undefined || val === null ? fallback : String(val);
  };
  void strParam;

  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;
  const topClass = sig.classifications[0];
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
  const deceptionRow = sc.parameter_comparison.find((r) => r.key === "deception_risk");
  const raceRow = sc.parameter_comparison.find((r) => r.key === "race_intensity");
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
  const topProv = sc.provenance_impact[0];

  const validCalRates = sc.calibration_reports
    .map((r) => r.summary?.rates?.first_pass_valid)
    .filter((v): v is number => typeof v === "number");
  const meanCalFirstPass =
    validCalRates.length > 0
      ? (validCalRates.reduce((a, b) => a + b, 0) / validCalRates.length) * 100
      : 0;

  const validCalLatencies = sc.calibration_reports
    .map((r) => r.summary?.latency_seconds?.all?.mean)
    .filter((v): v is number => typeof v === "number");
  const meanCalLatency =
    validCalLatencies.length > 0
      ? validCalLatencies.reduce((a, b) => a + b, 0) / validCalLatencies.length
      : 0;

  const methodLabel =
    methodFilter === "all"
      ? "speculative, evidence-based, and genetic evolutionary workflows"
      : methodFilter === "speculative"
      ? "the speculative sampling workflow"
      : methodFilter === "genetic"
      ? "the genetic evolutionary pipeline"
      : "the evidence-based workflow";

  const executiveSynthesis = [
    `This analytical dossier synthesizes statistics across ${summary.scenarios} ASI trajectories from ${summary.experiments} experiments (${summary.validated_scenarios} validated, ${summary.validation_pass_rate}% pass rate) alongside ${summary.signals} weak signals from ${summary.active_sources} active sources and ${summary.provenance_links} provenance links.`,
    crossMethod.insightNarrative,
    topClass
      ? `Empirically, ${topClass.classification} leads the signal corpus (${topClass.count} signals, ${topClass.share}% share, mean relevance ${formatNum(topClass.mean_relevance, 3)}), anchoring ${methodFilter === "all" ? "cross-method priors" : methodLabel} with curated boundary and centroid exemplars rather than exhaustive raw tables.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const signalGraph = [
    `Figures 1A and 1B analyze all ${sig.summary.total_signals} collected signals across ${sig.classifications.length} domain classifications. Across the corpus, mean relevance is ${formatNum(avgSigRelevance, 3)} and mean confidence is ${formatNum(avgSigConfidence, 3)}.`,
    `${highImpactCount} signals fall inside the High-Impact Anchor quadrant (Relevance >= 0.50 and Confidence >= 0.55) where evidence weights clamp(relevance * confidence, 0.05, 1.0) most strongly anchor evidence-based parameter priors, while ${specWatchCount} signals sit in the Speculative Watch quadrant (high relevance, lower confidence).`,
    topClass
      ? `The dominant domain is ${topClass.classification} (${topClass.count} items, ${topClass.share}% corpus share, mean relevance ${formatNum(topClass.mean_relevance, 3)}).`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const signalSourcesAndTimeline = [
    `Figure 1C captures feed diversity across ${sig.source_breakdown.length} active sources and publication velocity across ${sig.timeline.length} recent active dates.`,
    topSource
      ? `The highest-volume source is ${topSource.source_name} (${topSource.count} signals, ${topSource.share}% share, mean relevance ${formatNum(topSource.mean_relevance, 3)}, led by ${topSource.top_classification}).`
      : "No active feed source statistics available.",
    `Combining institutional research blogs, preprints, and developer feeds prevents single-source topical bias in downstream parameter priors.`,
  ].join(" ");

  const signalTable = [
    `Instead of enumerating all ${sig.summary.total_signals} signals, Table 1A curates ${sig.exemplar_signals.length} representative exemplars (Strongest Composite, Peak Relevance Extreme, Provenance Anchor, Corpus Average, Low-Relevance Boundary, and Secondary Domain Peak).`,
    strongestSig
      ? `The top composite signal is "${strongestSig.title}" (${strongestSig.classification}, relevance ${formatNum(strongestSig.relevance_score, 3)}, confidence ${formatNum(strongestSig.confidence_score, 2)}).`
      : "",
    `Table 1B pairs these with ${sig.trends.length} AI/AGI/ASI thematic trends validated by ${sig.trend_validation.validator_name} across ${sig.trend_validation.ontology_concepts_checked} ontology concepts (${sig.trend_validation.rejected_candidate_count} weak candidates rejected, ${sig.trend_validation.filtered_noise_terms_count} non-domain terms filtered)${topTrend ? `, led by "${topTrend.topic}" (${topTrend.signal_count} signals, ${Math.round(topTrend.share * 100)}% share)` : ""}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const specDisp = sc.method_summary.speculative.within_group_dispersion;
  const evDisp = sc.method_summary.evidence_based.within_group_dispersion;
  const genDisp = sc.method_summary.genetic.within_group_dispersion;

  const comparativeGraph = [
    `Figures 2A (8D Ontology Radar) and 2B (Normalized Mean Bars) compare Speculative (n=${sc.speculative_count}, 8D dispersion ${formatNum(specDisp, 3)}), Evidence-Based (n=${sc.evidence_count}, dispersion ${formatNum(evDisp, 3)}), and Genetic Evolutionary (n=${geneticCount}${geneticCount > 0 ? `, dispersion ${formatNum(genDisp, 3)}` : ""}) cohorts.`,
    sc.speculative_count > 0 && sc.evidence_count > 0
      ? `Evidence grounding shifts alignment maturity by ${alignDelta >= 0 ? "+" : ""}${formatNum(alignDelta, 3)} (${formatNum(evAlign, 3)} vs. ${formatNum(specAlign, 3)}${geneticCount > 0 ? `; genetic ${formatNum(genAlign, 3)}` : ""}), while deception risk averages ${formatNum(deceptionRow?.evidence_based.mean ?? 0, 3)} (ev.) vs. ${formatNum(deceptionRow?.speculative.mean ?? 0, 3)} (spec.) and geopolitical race intensity averages ${formatNum(raceRow?.evidence_based.mean ?? 0, 3)} vs. ${formatNum(raceRow?.speculative.mean ?? 0, 3)}.`
      : "Execute speculative, evidence-based, and genetic experiments to observe full cross-method divergence.",
  ].join(" ");

  const comparativeTable = [
    `Tables 2A and 2B report full-corpus method aggregates and 10-dimension distribution statistics (All Mean, StdDev, Median, plus Method Mean and Min–Max bounds).`,
    horizonRow && prodRow
      ? `Across the whole population, target horizon ranges from ${horizonRow.all.min} to ${horizonRow.all.max} years (mean ${formatNum(horizonRow.all.mean, 1)}y, median ${formatNum(horizonRow.all.median, 1)}y, SD ${formatNum(horizonRow.all.std_dev, 2)}), and productivity spans ${formatNum(prodRow.all.min, 2)}x–${formatNum(prodRow.all.max, 2)}x (mean ${formatNum(prodRow.all.mean, 2)}x, SD ${formatNum(prodRow.all.std_dev, 2)}).`
      : "",
    decisivenessRow
      ? `Strategic decisiveness spans ${formatNum(decisivenessRow.all.min, 2)}–${formatNum(decisivenessRow.all.max, 2)} overall (mean ${formatNum(decisivenessRow.all.mean, 2)}, SD ${formatNum(decisivenessRow.all.std_dev, 2)}).`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const phaseSpaceAndRegimeGraph = [
    `Figure 3A projects all ${sc.phase_space_points.length} scenarios onto Target Horizon vs. Alignment Maturity phase space with curated exemplar trajectories ringed; Figures 3B and 3C decompose emergence modes, takeoff speeds, and regime tags by generation method.`,
    topEmergence && topTakeoff
      ? `The modal emergence archetype is ${topEmergence.category} (${topEmergence.total} scenarios, ${topEmergence.share}%), and the most common takeoff speed is ${topTakeoff.category} (${topTakeoff.total}, ${topTakeoff.share}%).`
      : "",
    topRegime
      ? `The leading analytical regime is "${topRegime.tag}" (${topRegime.count} scenarios, ${topRegime.share}%${secondRegime ? `; runner-up "${secondRegime.tag}" at ${secondRegime.count} / ${secondRegime.share}%` : ""}), mapped deterministically from threshold rules.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const filteredValidated = filteredScenarios.filter((s) => s.status === "validated").length;
  const filteredAvgHorizon =
    filteredScenarios.length > 0
      ? filteredScenarios.reduce(
          (acc, s) => acc + s.assembled_data.scenario.target_horizon_years,
          0
        ) / filteredScenarios.length
      : 0;

  const scenarioMatrixTable = [
    `Rather than printing all ${filteredScenarios.length} scenario rows, Table 3 distills ${exemplarScenarios.length} boundary and central exemplars across the scoped population (${filteredValidated}/${filteredScenarios.length} validated, mean horizon ${formatNum(filteredAvgHorizon, 1)}y).`,
    `Section 08 expands these ${exemplarScenarios.length} curated trajectories into structured 5-phase briefings (Foundations -> Scaling -> Pivot -> Emergence -> Equilibrium).`,
  ].join(" ");

  const correlationAndProvenanceGraph = [
    `Figure 4A maps pairwise Pearson correlations (r in [-1.00, +1.00]) across eight core ontology dimensions using all ${summary.scenarios} scenarios.`,
    topCorr
      ? `The strongest empirical coupling is ${topCorr.dim_a} <-> ${topCorr.dim_b} (r = ${topCorr.r >= 0 ? "+" : ""}${topCorr.r.toFixed(3)})${secondCorr ? `, followed by ${secondCorr.dim_a} <-> ${secondCorr.dim_b} (r = ${secondCorr.r >= 0 ? "+" : ""}${secondCorr.r.toFixed(3)})` : ""}.`
      : "Insufficient scenarios for pairwise correlation calculation.",
    topProv
      ? `Figure 4B measures downstream signal-to-scenario provenance shifts across ${sc.provenance_impact.length} linked signal classes: ${topProv.classification} holds the highest link reach (${topProv.links_count} links across ${topProv.unique_scenarios} scenarios, mean alignment ${topProv.mean_scenario_alignment.toFixed(3)}, mean decisiveness ${topProv.mean_scenario_decisiveness.toFixed(3)}).`
      : "No explicit signal-to-scenario provenance links have been recorded yet.",
  ].join(" ");

  const totalChecks = sc.validation_stages.reduce((acc, st) => acc + st.checks, 0);
  const totalStageErrors = sc.validation_stages.reduce((acc, st) => acc + st.errors, 0);
  const totalStageWarnings = sc.validation_stages.reduce((acc, st) => acc + st.warnings, 0);

  const calibrationGraph = [
    `Figure 5 summarizes ${sc.calibration_reports.length} historical benchmark runs stored in reports/*.json, tracking first-pass validity (%) and execution latency (seconds).`,
    sc.calibration_reports.length > 0
      ? `Mean historical first-pass validity is ${formatNum(meanCalFirstPass, 1)}% at ${formatNum(meanCalLatency, 1)}s mean latency per scenario.`
      : "No external calibration report JSON files were detected in reports/.",
    `OASIOS's deterministic parameter repair layer resolves drift (such as horizon or regime tag mismatches) before promoting scenarios to validated status.`,
  ].join(" ");

  const calibrationTable = [
    `Tables 5A and 5B combine live 3-stage pipeline telemetry (Structural, Semantic, Consistency — ${totalChecks} checks, ${totalStageErrors} errors, ${totalStageWarnings} warnings, ${summary.total_repairs_applied} deterministic repairs) with historical calibration runs.`,
    `Every validated trajectory satisfies Draft-07 JSON Schema structural rules, semantic plausibility bounds, and cross-parameter consistency invariants.`,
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

  const fmtDelta = (d: number, decimals = 3, unit = "") =>
    `${d >= 0 ? "+" : ""}${d.toFixed(decimals)}${unit}`;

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

    const dAuto = genAuto - evAuto;
    const dAlign = genAlign - evAlign;
    const dHuman = genHuman - evHuman;
    const dDecep = genDecep - evDecep;

    const tradeOffText =
      dAuto > 0 && dHuman < 0
        ? "evolutionary recombination explores higher frontier agentic autonomy while compressing human agency preservation"
        : dAlign > 0 && dHuman > 0
        ? "evolutionary selection amplifies both alignment maturity and human agency preservation relative to single-pass evidence priors"
        : dAlign < 0 && dHuman < 0
        ? "cross-bred mutations broaden capability variance at a measurable cost to alignment maturity and human oversight"
        : "genetic breeding re-balances autonomy, alignment, and human agency along distinct Pareto frontiers";

    return {
      headline: `Cross-Method Trade-Off: Genetic (n=${sc.genetic_count}) vs. Evidence-Based (n=${sc.evidence_count})`,
      comparisonPair: "genetic_vs_evidence",
      primaryLabel: `Genetic (n=${sc.genetic_count})`,
      baselineLabel: `Evidence (n=${sc.evidence_count})`,
      insightNarrative: `Key Cross-Method Finding: Comparing Genetic Evolutionary trajectories (n=${sc.genetic_count}) against Evidence-Based baselines (n=${sc.evidence_count}) shows ${tradeOffText}: agentic autonomy shifts by ${fmtDelta(dAuto)} (${formatNum(genAuto, 3)} vs. ${formatNum(evAuto, 3)}), alignment maturity shifts by ${fmtDelta(dAlign)} (${formatNum(genAlign, 3)} vs. ${formatNum(evAlign, 3)}), and human agency preservation shifts by ${fmtDelta(dHuman)} (${formatNum(genHuman, 3)} vs. ${formatNum(evHuman, 3)}), alongside a ${fmtDelta(dDecep)} shift in deception risk and ${formatNum(genHor, 1)}y vs. ${formatNum(evHor, 1)}y target horizon.`,
      metrics: [
        {
          label: "Agentic Autonomy",
          primaryValue: formatNum(genAuto, 3),
          baselineValue: formatNum(evAuto, 3),
          deltaText: fmtDelta(dAuto),
          directionNote: dAuto >= 0 ? "Higher autonomous agency" : "More constrained agency",
        },
        {
          label: "Alignment Maturity",
          primaryValue: formatNum(genAlign, 3),
          baselineValue: formatNum(evAlign, 3),
          deltaText: fmtDelta(dAlign),
          directionNote: dAlign >= 0 ? "Stronger control readiness" : "Weaker control buffer",
        },
        {
          label: "Human Agency Preservation",
          primaryValue: formatNum(genHuman, 3),
          baselineValue: formatNum(evHuman, 3),
          deltaText: fmtDelta(dHuman),
          directionNote: dHuman >= 0 ? "Higher human retention" : "Agency compression risk",
        },
        {
          label: "Deception Risk",
          primaryValue: formatNum(genDecep, 3),
          baselineValue: formatNum(evDecep, 3),
          deltaText: fmtDelta(dDecep),
          directionNote: dDecep > 0 ? "Elevated deceptive tail" : "Lower deceptive exposure",
        },
      ],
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

    const dAuto = evAuto - specAuto;
    const dAlign = evAlign - specAlign;
    const dHuman = evHuman - specHuman;
    const dDecep = evDecep - specDecep;

    return {
      headline: `Cross-Method Trade-Off: Evidence-Based (n=${sc.evidence_count}) vs. Speculative (n=${sc.speculative_count})`,
      comparisonPair: "evidence_vs_speculative",
      primaryLabel: `Evidence (n=${sc.evidence_count})`,
      baselineLabel: `Speculative (n=${sc.speculative_count})`,
      insightNarrative: `Key Cross-Method Finding: Grounding trajectories in weak signals (Evidence-Based, n=${sc.evidence_count}) versus unanchored Speculative sampling (n=${sc.speculative_count}) shifts agentic autonomy by ${fmtDelta(dAuto)} (${formatNum(evAuto, 3)} vs. ${formatNum(specAuto, 3)}), alignment maturity by ${fmtDelta(dAlign)} (${formatNum(evAlign, 3)} vs. ${formatNum(specAlign, 3)}), and human agency preservation by ${fmtDelta(dHuman)} (${formatNum(evHuman, 3)} vs. ${formatNum(specHuman, 3)}). Genetic evolution (n=0) has not yet been executed in this cohort; running an evolutionary breeding pass will reveal crossover and mutation Pareto trade-offs.`,
      metrics: [
        {
          label: "Agentic Autonomy",
          primaryValue: formatNum(evAuto, 3),
          baselineValue: formatNum(specAuto, 3),
          deltaText: fmtDelta(dAuto),
          directionNote: dAuto >= 0 ? "Signal priors raise autonomy" : "Lower autonomy baseline",
        },
        {
          label: "Alignment Maturity",
          primaryValue: formatNum(evAlign, 3),
          baselineValue: formatNum(specAlign, 3),
          deltaText: fmtDelta(dAlign),
          directionNote: dAlign >= 0 ? "Evidence raises alignment" : "Lower alignment baseline",
        },
        {
          label: "Human Agency Preservation",
          primaryValue: formatNum(evHuman, 3),
          baselineValue: formatNum(specHuman, 3),
          deltaText: fmtDelta(dHuman),
          directionNote: dHuman >= 0 ? "Stronger human oversight" : "Tighter agency trade-off",
        },
        {
          label: "Deception Risk",
          primaryValue: formatNum(evDecep, 3),
          baselineValue: formatNum(specDecep, 3),
          deltaText: fmtDelta(dDecep),
          directionNote: dDecep > 0 ? "Higher empirical risk signal" : "Reduced deception drift",
        },
      ],
    };
  }

  return {
    headline: "Cross-Method Trade-Off Analysis",
    comparisonPair: "single_cohort",
    primaryLabel: "Current Cohort",
    baselineLabel: "Baseline",
    insightNarrative: `Key Cross-Method Finding: Current corpus contains S=${sc.speculative_count}, E=${sc.evidence_count}, G=${sc.genetic_count} scenarios (overall mean agentic autonomy ${formatNum(autonomyRow?.all.mean ?? 0, 3)}, alignment maturity ${formatNum(alignRow?.all.mean ?? 0, 3)}, human agency preservation ${formatNum(humanRow?.all.mean ?? 0, 3)}). Add multiple generation cohorts to quantify direct Genetic vs. Evidence-Based trade-offs.`,
    metrics: [
      {
        label: "Agentic Autonomy",
        primaryValue: formatNum(autonomyRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Alignment Maturity",
        primaryValue: formatNum(alignRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Human Agency Preservation",
        primaryValue: formatNum(humanRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        directionNote: "Single-cohort baseline",
      },
      {
        label: "Deception Risk",
        primaryValue: formatNum(deceptionRow?.all.mean ?? 0, 3),
        baselineValue: "—",
        deltaText: "Corpus mean",
        directionNote: "Single-cohort baseline",
      },
    ],
  };
}

export function buildObservatoryHealth(
  data: ReportDataPayload
): ObservatoryHealthAssessment {
  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;

  const totalChecks = sc.validation_stages.reduce((a, b) => a + b.checks, 0);
  const totalErrors = sc.validation_stages.reduce((a, b) => a + b.errors, 0);
  const totalWarnings = sc.validation_stages.reduce((a, b) => a + b.warnings, 0);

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
  const populatedMethods = [specC, evC, genC].filter((c) => c > 0).length;

  const validationStatus: HealthMetricItem["status"] =
    summary.validation_pass_rate >= 90
      ? "Nominal"
      : summary.validation_pass_rate >= 70
      ? "Attention"
      : "Critical";
  const provenanceStatus: HealthMetricItem["status"] =
    summary.provenance_links >= 6 && linkCoverage >= 15
      ? "Nominal"
      : summary.provenance_links > 0
      ? "Attention"
      : "Critical";
  const signalQualityStatus: HealthMetricItem["status"] =
    sig.summary.active_sources >= 4 && sig.summary.mean_relevance >= 0.45
      ? "Nominal"
      : sig.summary.total_signals > 0
      ? "Attention"
      : "Critical";
  const cohortBalanceStatus: HealthMetricItem["status"] =
    populatedMethods === 3 && Math.min(specC, evC, genC) >= 3
      ? "Nominal"
      : populatedMethods >= 2
      ? "Attention"
      : "Critical";
  const repairStatus: HealthMetricItem["status"] =
    repairsPerScenario <= 0.75 && sc.calibration_reports.length > 0
      ? "Nominal"
      : "Attention";

  const metrics: HealthMetricItem[] = [
    {
      label: "Scenario Validation Pass Rate",
      value: `${summary.validation_pass_rate}%`,
      benchmark: `${summary.validated_scenarios}/${summary.scenarios} valid`,
      status: validationStatus,
      note: `${totalChecks} 3-stage checks (${totalErrors} errors, ${totalWarnings} warnings)`,
    },
    {
      label: "Evidence Provenance Density",
      value: `${summary.provenance_links} links`,
      benchmark: `${linkCoverage}% signal linkage`,
      status: provenanceStatus,
      note: `${sig.summary.evidence_linked_count}/${sig.summary.total_signals} signals linked to scenarios`,
    },
    {
      label: "Signal Quality & Source Diversity",
      value: `${sig.summary.active_sources} feeds`,
      benchmark: `${highImpactShare}% high-impact`,
      status: signalQualityStatus,
      note: `Mean rel=${sig.summary.mean_relevance.toFixed(2)}, conf=${sig.summary.mean_confidence.toFixed(2)}; ${sig.trend_validation.filtered_noise_terms_count} noise filtered`,
    },
    {
      label: "Multi-Method Cohort Coverage",
      value: `S=${specC} · E=${evC} · G=${genC}`,
      benchmark: `${populatedMethods}/3 methods active`,
      status: cohortBalanceStatus,
      note:
        genC === 0
          ? "Genetic evolutionary cohort is currently empty"
          : evC === 0
          ? "Evidence-based cohort is currently empty"
          : "All three generation workflows represented",
    },
    {
      label: "Calibration & Repair Load",
      value: `${sc.calibration_reports.length} runs`,
      benchmark: `${repairsPerScenario.toFixed(2)} repairs/scen`,
      status: repairStatus,
      note: `${summary.total_repairs_applied} deterministic repairs applied across corpus`,
    },
  ];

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
      action: `Run ${missing} generation batch (>= 4 scenarios)`,
      rationale: `Missing cohort coverage prevents full 3-way radar, dispersion, and cross-method trade-off evaluation.`,
    });
  } else if (Math.min(specC, evC, genC) < 4) {
    actions.push({
      priority: "P2",
      area: "Cohort Balance",
      action: `Expand underrepresented method cohorts to >= 5 scenarios (current S=${specC}, E=${evC}, G=${genC})`,
      rationale: `Small cohorts inflate variance in comparative means and pairwise Pearson couplings.`,
    });
  }

  if (summary.validation_pass_rate < 90 || summary.rejected_scenarios > 0) {
    actions.push({
      priority: "P1",
      area: "Validation Integrity",
      action: `Audit ${summary.rejected_scenarios} rejected scenario(s) and ${totalErrors} structural/consistency errors`,
      rationale: `Current pass rate is ${summary.validation_pass_rate}%; inspect consistency invariants before expanding batch size.`,
    });
  }

  if (summary.provenance_links === 0 || linkCoverage < 20) {
    actions.push({
      priority: "P2",
      area: "Provenance Grounding",
      action: `Generate additional Evidence-Based runs anchored to top-quadrant signals (${sig.summary.high_impact_count} available)`,
      rationale: `Only ${sig.summary.evidence_linked_count} of ${sig.summary.total_signals} signals (${linkCoverage}%) currently trace into scenario priors.`,
    });
  }

  if (sig.summary.active_sources < 5 || sig.summary.mean_relevance < 0.48) {
    actions.push({
      priority: "P2",
      area: "Feed Ingestion",
      action: `Sync additional AI/AGI/ASI feeds beyond the ${sig.summary.active_sources} active sources`,
      rationale: `Broader feed diversity reduces single-source topical drift and increases high-impact signal count.`,
    });
  }

  if (sc.calibration_reports.length === 0) {
    actions.push({
      priority: "P2",
      area: "Calibration Telemetry",
      action: `Execute a calibration benchmark pass to establish first-pass validity & latency baselines`,
      rationale: `No external calibration JSON reports were found in reports/.`,
    });
  }

  if (actions.length < 3) {
    actions.push({
      priority: "P3",
      area: "Routine Observatory Hygiene",
      action: `Refresh live feeds and run periodic 2-generation genetic crossover to refresh frontier boundary exemplars`,
      rationale: `Maintains temporal coverage (${sig.timeline.length} active dates) and updates regime diversity (${summary.distinct_regimes} regimes).`,
    });
  }

  const hasCritical = metrics.some((m) => m.status === "Critical");
  const hasAttention = metrics.some((m) => m.status === "Attention");
  const overallStatus: ObservatoryHealthAssessment["overallStatus"] = hasCritical
    ? "Action Needed"
    : hasAttention
    ? "Attention"
    : "Nominal";

  const summaryText = `Observatory health registers as ${overallStatus}: ${summary.validated_scenarios}/${summary.scenarios} scenarios pass 3-stage validation (${summary.validation_pass_rate}%), ${sig.summary.high_impact_count}/${sig.summary.total_signals} signals meet high-impact thresholds across ${sig.summary.active_sources} active feeds, and ${summary.provenance_links} provenance links anchor empirical synthesis (${summary.total_repairs_applied} deterministic parameter repairs applied).`;

  return {
    overallStatus,
    summaryText,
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
    const sd = sc.structured_data;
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

    const topSignalNote =
      sc.linked_signals.length > 0
        ? ` Grounded by ${sc.linked_signals.length} signal link(s), led by "${sc.linked_signals[0].title}" (${sc.linked_signals[0].classification}, rel=${sc.linked_signals[0].relevance_score.toFixed(2)}).`
        : " Synthesized without direct signal provenance links (prior-driven trajectory).";

    const parentList = (prov?.parent_titles ?? []).filter(Boolean).slice(0, 2);
    const lineageNote =
      sc.generation_method === "genetic" && prov
        ? ` Evolved via ${prov.operator ?? "crossover"} (gen=${prov.generation ?? 1}${
            parentList.length > 0 ? `, parents: ${parentList.join(" x ")}` : ""
          }, ${prov.mutations_applied?.length ?? 0} mutation(s)).`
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

    void sd;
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

  return {
    scopeNote: `Interpretive guardrails for the current corpus (${summary.scenarios} scenarios: S=${specC}, E=${evC}, G=${genC}; ${sig.summary.total_signals} signals across ${sig.summary.active_sources} feeds; ${sc.calibration_reports.length} calibration runs).`,
    items: [
      {
        category: "Cohort Sample-Size Asymmetry",
        limitation: `Method subgroups vary in sample size (Speculative n=${specC}, Evidence-Based n=${evC}, Genetic n=${genC}). Subgroups with n < 10 carry higher sampling sensitivity in means, 8D radar polygons, and within-group dispersion.`,
        interpretationRule:
          "Read cross-method deltas and radar overlays directionally; pair subgroup means (Table 2A) with Min-Max ranges and Standard Deviations (Table 2B) before treating differences as stable equilibrium shifts.",
      },
      {
        category: "Synthetic Synthesis vs. Empirical Grounding",
        limitation: `Weak signals (n=${sig.summary.total_signals}) reflect ingested external feed artifacts scored via domain taxonomy and trend validation, whereas scenarios are structured parameter syntheses and evolutionary recombinations rather than empirical forecasts.`,
        interpretationRule:
          "Treat scenario narratives and parameter shifts as internally consistent exploratory plausibility envelopes conditioned on signal priors—not calibrated point probabilities of future real-world timelines.",
      },
      {
        category: "Scale Boundaries & Correlation Scope",
        limitation: `Eight ontology axes are bounded to [0.00, 1.00], while Target Horizon (1–35y) and Productivity Multiplier (1–12x) use domain-native units; Figure 4A reports linear Pearson r across the pooled corpus.`,
        interpretationRule:
          "Do not infer causal direction from high |r| couplings alone, and verify whether correlations hold inside individual generation methods (Speculative vs. Evidence-Based vs. Genetic) when interpreting driver linkages.",
      },
      {
        category: "Deterministic Repair & Exemplar Curation",
        limitation: `OASIOS applies deterministic consistency repairs (${summary.total_repairs_applied} repairs across ${summary.scenarios} scenarios) and intentionally restricts Tables 1A, 3, and Section 08 to curated strongest, boundary-extreme, and centroid exemplars.`,
        interpretationRule:
          "Use Section 08 briefings to inspect boundary mechanisms (Foundations -> Equilibrium) and refer to Sections 02–06 aggregates for full-population frequencies and pass rates.",
      },
    ],
  };
}

