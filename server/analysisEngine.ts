import { detectValidatedTrendsReport } from "./signalEngine.ts";
import type {
  ExperimentRecord,
  ParameterSetSignalLink,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export interface DistributionStat {
  min: number;
  mean: number;
  median: number;
  std_dev: number;
  max: number;
}

const ROUND4 = (n: number) => Math.round(n * 10000) / 10000;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;

function computeDistribution(values: number[]): DistributionStat {
  if (values.length === 0) {
    return { min: 0, mean: 0, median: 0, std_dev: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return {
    min: ROUND3(min),
    mean: ROUND3(mean),
    median: ROUND3(median),
    std_dev: ROUND3(Math.sqrt(variance)),
    max: ROUND3(max),
  };
}

function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom <= 1e-12) return 0;
  return ROUND3(Math.max(-1, Math.min(1, num / denom)));
}

function computeNormalizedDispersion(group: ScenarioRecord[]): number {
  if (group.length < 2) return 0;
  const vectors = group.map((s) => [
    s.structured_data.asi_emergence.strategic_decisiveness,
    s.structured_data.ai_capability_progression.recursive_self_improvement_rate,
    s.structured_data.ai_architecture.agentic_autonomy,
    s.structured_data.alignment_and_control.alignment_maturity,
    s.structured_data.alignment_and_control.deception_risk,
    s.structured_data.geopolitical_competition.race_intensity,
    s.structured_data.governance_regime.enforcement_capacity,
    s.structured_data.human_ai_relationship.human_agency_preservation,
  ]);
  let sumDist = 0;
  let pairs = 0;
  for (let i = 0; i < vectors.length; i += 1) {
    for (let j = i + 1; j < vectors.length; j += 1) {
      let sq = 0;
      for (let d = 0; d < vectors[i].length; d += 1) {
        const diff = vectors[i][d] - vectors[j][d];
        sq += diff * diff;
      }
      sumDist += Math.sqrt(sq / vectors[i].length);
      pairs += 1;
    }
  }
  return pairs > 0 ? ROUND4(sumDist / pairs) : 0;
}

export function buildAnalysisSuite(input: {
  experiments: ExperimentRecord[];
  scenarios: Array<
    ScenarioRecord & {
      linked_signals?: Array<{
        signal_id: string;
        relationship_description?: string;
        influence_weight?: number;
      }>;
    }
  >;
  signals: SignalRecord[];
  parameterSetSignals: ParameterSetSignalLink[];
  scenarioSignals: ScenarioSignalLink[];
  validationResults: ValidationRecord[];
  calibrationReports: Array<Record<string, unknown> & { filename: string }>;
}) {
  const {
    experiments,
    scenarios,
    signals,
    parameterSetSignals,
    scenarioSignals,
    validationResults,
    calibrationReports,
  } = input;

  const expNameById = new Map(experiments.map((e) => [e.id, e.name]));

  // Derive effective provenance from explicit link tables or embedded scenario.linked_signals
  const existingScenarioLinkIds = new Set(scenarioSignals.map((l) => l.scenario_id));
  const effectiveScenarioSignals: Array<{
    scenario_id: string;
    signal_id: string;
    relationship_description: string;
  }> = [...scenarioSignals];
  const effectiveParamSignals: Array<{
    signal_id: string;
    influence_weight: number;
  }> = [...parameterSetSignals];

  for (const sc of scenarios) {
    if (!existingScenarioLinkIds.has(sc.id) && Array.isArray(sc.linked_signals)) {
      for (const ls of sc.linked_signals) {
        effectiveScenarioSignals.push({
          scenario_id: sc.id,
          signal_id: ls.signal_id,
          relationship_description: ls.relationship_description ?? "",
        });
        if (typeof ls.influence_weight === "number") {
          effectiveParamSignals.push({
            signal_id: ls.signal_id,
            influence_weight: ls.influence_weight,
          });
        }
      }
    }
  }

  // Signal Provenance Aggregation
  const sigLinkCounts = new Map<string, number>();
  const sigWeights = new Map<string, number[]>();
  for (const link of effectiveScenarioSignals) {
    sigLinkCounts.set(link.signal_id, (sigLinkCounts.get(link.signal_id) ?? 0) + 1);
  }
  for (const link of effectiveParamSignals) {
    const arr = sigWeights.get(link.signal_id) ?? [];
    arr.push(link.influence_weight);
    sigWeights.set(link.signal_id, arr);
  }

  // 1. Signal Classification Breakdown
  const classAgg = new Map<
    string,
    {
      count: number;
      relSum: number;
      confSum: number;
      kwSum: number;
      linkedScenarios: number;
      weights: number[];
    }
  >();

  for (const sig of signals) {
    const entry = classAgg.get(sig.classification) ?? {
      count: 0,
      relSum: 0,
      confSum: 0,
      kwSum: 0,
      linkedScenarios: 0,
      weights: [],
    };
    const kw =
      (
        sig.metadata?.relevance_breakdown as
          | { keyword_score?: number }
          | undefined
      )?.keyword_score ?? 0;
    entry.count += 1;
    entry.relSum += sig.relevance_score;
    entry.confSum += sig.confidence_score;
    entry.kwSum += kw;
    entry.linkedScenarios += sigLinkCounts.get(sig.id) ?? 0;
    const wArr = sigWeights.get(sig.id);
    if (wArr && wArr.length > 0) entry.weights.push(...wArr);
    classAgg.set(sig.classification, entry);
  }

  const totalSignals = Math.max(1, signals.length);
  const signalClassifications = [...classAgg.entries()]
    .map(([classification, v]) => ({
      classification,
      count: v.count,
      share: Math.round((v.count / totalSignals) * 1000) / 10,
      mean_relevance: ROUND3(v.relSum / v.count),
      mean_confidence: ROUND3(v.confSum / v.count),
      mean_keyword_score: ROUND3(v.kwSum / v.count),
      linked_scenarios: v.linkedScenarios,
      mean_influence_weight:
        v.weights.length > 0
          ? ROUND3(v.weights.reduce((a, b) => a + b, 0) / v.weights.length)
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.mean_relevance - a.mean_relevance);

  // 2. Signal Scatter Points (Relevance vs Confidence Quadrant)
  const signalScatter = signals.map((s) => ({
    id: s.id,
    title: s.title,
    source_name: s.source_name,
    classification: s.classification,
    relevance_score: ROUND3(s.relevance_score),
    confidence_score: ROUND3(s.confidence_score),
    publication_date: s.publication_date,
    linked_scenarios: sigLinkCounts.get(s.id) ?? 0,
  }));

  // 3. Signal Source Breakdown
  const sourceAgg = new Map<
    string,
    {
      count: number;
      relSum: number;
      confSum: number;
      classes: Map<string, number>;
    }
  >();
  for (const sig of signals) {
    const cur = sourceAgg.get(sig.source_name) ?? {
      count: 0,
      relSum: 0,
      confSum: 0,
      classes: new Map<string, number>(),
    };
    cur.count += 1;
    cur.relSum += sig.relevance_score;
    cur.confSum += sig.confidence_score;
    cur.classes.set(
      sig.classification,
      (cur.classes.get(sig.classification) ?? 0) + 1
    );
    sourceAgg.set(sig.source_name, cur);
  }

  const sourceBreakdown = [...sourceAgg.entries()]
    .map(([source_name, v]) => {
      const topClass = [...v.classes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "general_weak_signal";
      return {
        source_name,
        count: v.count,
        share: Math.round((v.count / totalSignals) * 1000) / 10,
        mean_relevance: ROUND3(v.relSum / v.count),
        mean_confidence: ROUND3(v.confSum / v.count),
        top_classification: topClass,
      };
    })
    .sort((a, b) => b.count - a.count || b.mean_relevance - a.mean_relevance);

  // 4. Signal Publication Timeline
  const dateAgg = new Map<string, { count: number; relSum: number }>();
  for (const sig of signals) {
    const day = (sig.publication_date || sig.collection_date || "").slice(0, 10);
    if (!day) continue;
    const cur = dateAgg.get(day) ?? { count: 0, relSum: 0 };
    cur.count += 1;
    cur.relSum += sig.relevance_score;
    dateAgg.set(day, cur);
  }
  const signalTimeline = [...dateAgg.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, v]) => ({
      date,
      count: v.count,
      mean_relevance: ROUND3(v.relSum / v.count),
    }));

  // 5. Validated Thematic Trends
  const validatedTrends = detectValidatedTrendsReport(signals, 2, 12);

  const signalHighImpactCount = signals.filter(
    (s) => s.relevance_score >= 0.5 && s.confidence_score >= 0.55
  ).length;
  const signalEvidenceLinkedCount = signals.filter(
    (s) => (sigLinkCounts.get(s.id) ?? 0) > 0
  ).length;
  const signalSummary = {
    total_signals: signals.length,
    high_impact_count: signalHighImpactCount,
    active_sources: sourceBreakdown.length,
    mean_relevance:
      signals.length > 0
        ? ROUND3(signals.reduce((acc, s) => acc + s.relevance_score, 0) / signals.length)
        : 0,
    mean_confidence:
      signals.length > 0
        ? ROUND3(signals.reduce((acc, s) => acc + s.confidence_score, 0) / signals.length)
        : 0,
    evidence_linked_count: signalEvidenceLinkedCount,
  };

  // 6. Scenario Parameter Profiles & Dispersion
  const specGroup = scenarios.filter((s) => s.generation_method === "speculative");
  const evGroup = scenarios.filter((s) => s.generation_method === "evidence_based");
  const genGroup = scenarios.filter((s) => s.generation_method === "genetic");

  const dimensions: Array<{
    key: string;
    label: string;
    shortLabel: string;
    unit: string;
    normalized: boolean;
    extract: (s: ScenarioRecord) => number;
  }> = [
    {
      key: "strategic_decisiveness",
      label: "Strategic Decisiveness",
      shortLabel: "Decisiveness",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.asi_emergence.strategic_decisiveness,
    },
    {
      key: "recursive_self_improvement_rate",
      label: "Recursive Self-Improvement",
      shortLabel: "RSI Rate",
      unit: "0-1",
      normalized: true,
      extract: (s) =>
        s.structured_data.ai_capability_progression.recursive_self_improvement_rate,
    },
    {
      key: "agentic_autonomy",
      label: "Agentic Autonomy",
      shortLabel: "Autonomy",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.ai_architecture.agentic_autonomy,
    },
    {
      key: "alignment_maturity",
      label: "Alignment Maturity",
      shortLabel: "Alignment",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.alignment_and_control.alignment_maturity,
    },
    {
      key: "deception_risk",
      label: "Deception Risk",
      shortLabel: "Deception",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.alignment_and_control.deception_risk,
    },
    {
      key: "race_intensity",
      label: "Geopolitical Race Intensity",
      shortLabel: "Race Intensity",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.geopolitical_competition.race_intensity,
    },
    {
      key: "enforcement_capacity",
      label: "Governance Enforcement",
      shortLabel: "Enforcement",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.governance_regime.enforcement_capacity,
    },
    {
      key: "human_agency_preservation",
      label: "Human Agency Preservation",
      shortLabel: "Human Agency",
      unit: "0-1",
      normalized: true,
      extract: (s) =>
        s.structured_data.human_ai_relationship.human_agency_preservation,
    },
    {
      key: "horizon_years",
      label: "Target Horizon",
      shortLabel: "Horizon (yrs)",
      unit: "yrs",
      normalized: false,
      extract: (s) => s.structured_data.ai_capability_progression.horizon_years,
    },
    {
      key: "productivity_multiplier",
      label: "Productivity Multiplier",
      shortLabel: "Productivity",
      unit: "x",
      normalized: false,
      extract: (s) =>
        s.structured_data.economic_transformation.productivity_multiplier,
    },
  ];

  const parameterProfiles = dimensions.map((d) => ({
    key: d.key,
    label: d.label,
    short_label: d.shortLabel,
    unit: d.unit,
    normalized: d.normalized,
    all: computeDistribution(scenarios.map(d.extract)),
    speculative: computeDistribution(specGroup.map(d.extract)),
    evidence_based: computeDistribution(evGroup.map(d.extract)),
    genetic: computeDistribution(genGroup.map(d.extract)),
  }));

  // 7. Pairwise Pearson Correlation Matrix (8 core dimensions)
  const corrDims = [
    dimensions[8], // horizon_years
    dimensions[0], // strategic_decisiveness
    dimensions[1], // recursive_self_improvement_rate
    dimensions[3], // alignment_maturity
    dimensions[4], // deception_risk
    dimensions[5], // race_intensity
    dimensions[6], // enforcement_capacity
    dimensions[9], // productivity_multiplier
  ];

  const corrLabels = corrDims.map((d) => ({
    key: d.key,
    label: d.label,
    short_label: d.shortLabel,
  }));

  const corrSeries = corrDims.map((d) => scenarios.map(d.extract));
  const corrMatrix: number[][] = corrDims.map((_, i) =>
    corrDims.map((__, j) =>
      i === j ? 1 : pearsonCorrelation(corrSeries[i], corrSeries[j])
    )
  );

  const correlationPairs: Array<{
    dim_a: string;
    dim_b: string;
    r: number;
  }> = [];
  for (let i = 0; i < corrDims.length; i += 1) {
    for (let j = i + 1; j < corrDims.length; j += 1) {
      correlationPairs.push({
        dim_a: corrDims[i].label,
        dim_b: corrDims[j].label,
        r: corrMatrix[i][j],
      });
    }
  }
  const topCorrelations = correlationPairs
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
    .slice(0, 6);

  // 8. 2D Phase Space Points per Scenario
  const phaseSpacePoints = scenarios.map((s) => ({
    id: s.id,
    title: s.title,
    experiment_name: expNameById.get(s.experiment_id) ?? "Experiment",
    generation_method: s.generation_method,
    status: s.status,
    seed: s.random_seed,
    horizon_years: s.structured_data.ai_capability_progression.horizon_years,
    strategic_decisiveness: ROUND3(
      s.structured_data.asi_emergence.strategic_decisiveness
    ),
    recursive_self_improvement_rate: ROUND3(
      s.structured_data.ai_capability_progression.recursive_self_improvement_rate
    ),
    agentic_autonomy: ROUND3(s.structured_data.ai_architecture.agentic_autonomy),
    alignment_maturity: ROUND3(
      s.structured_data.alignment_and_control.alignment_maturity
    ),
    deception_risk: ROUND3(s.structured_data.alignment_and_control.deception_risk),
    race_intensity: ROUND3(
      s.structured_data.geopolitical_competition.race_intensity
    ),
    enforcement_capacity: ROUND3(
      s.structured_data.governance_regime.enforcement_capacity
    ),
    human_agency_preservation: ROUND3(
      s.structured_data.human_ai_relationship.human_agency_preservation
    ),
    productivity_multiplier: ROUND3(
      s.structured_data.economic_transformation.productivity_multiplier
    ),
    takeoff_speed: s.assembled_data.scenario.emergence_profile.takeoff_speed,
    emergence_mode: s.assembled_data.scenario.emergence_profile.mode,
    regime_tags: s.assembled_data.scenario.regime_tags,
  }));

  // 9. Categorical Distributions (Emergence Modes, Takeoff Speeds, Regime Tags)
  const buildCategoricalBreakdown = (
    extractor: (s: ScenarioRecord) => string
  ) => {
    const map = new Map<
      string,
      { total: number; speculative: number; evidence_based: number; genetic: number }
    >();
    for (const s of scenarios) {
      const key = extractor(s);
      const cur = map.get(key) ?? {
        total: 0,
        speculative: 0,
        evidence_based: 0,
        genetic: 0,
      };
      cur.total += 1;
      if (s.generation_method === "speculative") cur.speculative += 1;
      if (s.generation_method === "evidence_based") cur.evidence_based += 1;
      if (s.generation_method === "genetic") cur.genetic += 1;
      map.set(key, cur);
    }
    const denom = Math.max(1, scenarios.length);
    return [...map.entries()]
      .map(([category, v]) => ({
        category,
        total: v.total,
        share: Math.round((v.total / denom) * 1000) / 10,
        speculative: v.speculative,
        evidence_based: v.evidence_based,
        genetic: v.genetic,
      }))
      .sort((a, b) => b.total - a.total);
  };

  const emergenceModes = buildCategoricalBreakdown(
    (s) => s.assembled_data.scenario.emergence_profile.mode
  );
  const takeoffSpeeds = buildCategoricalBreakdown(
    (s) => s.assembled_data.scenario.emergence_profile.takeoff_speed
  );

  const regimeMap = new Map<
    string,
    { total: number; speculative: number; evidence_based: number; genetic: number }
  >();
  for (const s of scenarios) {
    for (const tag of s.assembled_data.scenario.regime_tags) {
      const cur = regimeMap.get(tag) ?? {
        total: 0,
        speculative: 0,
        evidence_based: 0,
        genetic: 0,
      };
      cur.total += 1;
      if (s.generation_method === "speculative") cur.speculative += 1;
      if (s.generation_method === "evidence_based") cur.evidence_based += 1;
      if (s.generation_method === "genetic") cur.genetic += 1;
      regimeMap.set(tag, cur);
    }
  }
  const totalScenariosDenom = Math.max(1, scenarios.length);
  const regimeTags = [...regimeMap.entries()]
    .map(([tag, v]) => ({
      tag,
      total: v.total,
      share: Math.round((v.total / totalScenariosDenom) * 1000) / 10,
      speculative: v.speculative,
      evidence_based: v.evidence_based,
      genetic: v.genetic,
    }))
    .sort((a, b) => b.total - a.total);

  // 10. Signal-to-Scenario Provenance Impact
  const signalMap = new Map(signals.map((s) => [s.id, s]));
  const scenarioMap = new Map(scenarios.map((s) => [s.id, s]));
  const provByClass = new Map<
    string,
    {
      links: number;
      scenarioIds: Set<string>;
      alignSum: number;
      decSum: number;
      decepSum: number;
    }
  >();

  for (const link of effectiveScenarioSignals) {
    const sig = signalMap.get(link.signal_id);
    const sc = scenarioMap.get(link.scenario_id);
    if (!sig || !sc) continue;
    const cur = provByClass.get(sig.classification) ?? {
      links: 0,
      scenarioIds: new Set<string>(),
      alignSum: 0,
      decSum: 0,
      decepSum: 0,
    };
    cur.links += 1;
    if (!cur.scenarioIds.has(sc.id)) {
      cur.scenarioIds.add(sc.id);
      cur.alignSum += sc.structured_data.alignment_and_control.alignment_maturity;
      cur.decSum += sc.structured_data.asi_emergence.strategic_decisiveness;
      cur.decepSum += sc.structured_data.alignment_and_control.deception_risk;
    }
    provByClass.set(sig.classification, cur);
  }

  const provenanceImpact = [...provByClass.entries()]
    .map(([classification, v]) => {
      const scCount = Math.max(1, v.scenarioIds.size);
      return {
        classification,
        links_count: v.links,
        unique_scenarios: v.scenarioIds.size,
        mean_scenario_alignment: ROUND3(v.alignSum / scCount),
        mean_scenario_decisiveness: ROUND3(v.decSum / scCount),
        mean_scenario_deception: ROUND3(v.decepSum / scCount),
      };
    })
    .sort((a, b) => b.links_count - a.links_count);

  // 11. Validation Stage Stats & Historical Calibration Series
  const stageMap = new Map<
    string,
    { checks: number; passed: number; errors: number; warnings: number }
  >();
  for (const vr of validationResults) {
    const cur = stageMap.get(vr.validation_stage) ?? {
      checks: 0,
      passed: 0,
      errors: 0,
      warnings: 0,
    };
    cur.checks += 1;
    if (vr.passed) cur.passed += 1;
    cur.errors += vr.errors.length;
    cur.warnings += vr.warnings.length;
    stageMap.set(vr.validation_stage, cur);
  }
  const validationStages = ["structural", "semantic", "consistency"].map(
    (stage) => {
      const v = stageMap.get(stage) ?? {
        checks: 0,
        passed: 0,
        errors: 0,
        warnings: 0,
      };
      return {
        stage,
        ...v,
        pass_rate:
          v.checks > 0 ? Math.round((v.passed / v.checks) * 1000) / 10 : 100,
      };
    }
  );

  const calibrationSeries = [...calibrationReports]
    .slice()
    .reverse()
    .map((rep) => {
      const summary = rep.summary as
        | {
            total?: number;
            rates?: { first_pass_valid?: number };
            latency_seconds?: { all?: { mean?: number } };
            llm_attempts_total?: number;
          }
        | undefined;
      return {
        filename: String(rep.filename),
        label: String(rep.filename)
          .replace("validation_calibration_", "")
          .replace(".json", "")
          .slice(0, 15),
        model: String(rep.model ?? "unknown"),
        mode: rep.mock ? "mock" : "real-ollama",
        total: Number(summary?.total ?? 0),
        first_pass_valid_pct: Math.round(
          Number(summary?.rates?.first_pass_valid ?? 0) * 1000
        ) / 10,
        mean_latency_sec:
          Math.round(Number(summary?.latency_seconds?.all?.mean ?? 0) * 100) / 100,
        llm_attempts: Number(summary?.llm_attempts_total ?? 0),
      };
    });

  const buildMethodSummary = (group: ScenarioRecord[]) => {
    const count = group.length;
    if (count === 0) {
      return {
        count: 0,
        validated_count: 0,
        distinct_regimes: 0,
        within_group_dispersion: 0,
        avg_horizon: 0,
        avg_decisiveness: 0,
        avg_alignment_maturity: 0,
        avg_deception_risk: 0,
        avg_productivity: 0,
      };
    }
    const regimes = new Set(
      group.map((s) => s.assembled_data.scenario.regime_tags.join("|"))
    );
    return {
      count,
      validated_count: group.filter((s) => s.status === "validated").length,
      distinct_regimes: regimes.size,
      within_group_dispersion: computeNormalizedDispersion(group),
      avg_horizon: ROUND3(
        group.reduce(
          (a, s) => a + s.structured_data.ai_capability_progression.horizon_years,
          0
        ) / count
      ),
      avg_decisiveness: ROUND3(
        group.reduce(
          (a, s) => a + s.structured_data.asi_emergence.strategic_decisiveness,
          0
        ) / count
      ),
      avg_alignment_maturity: ROUND3(
        group.reduce(
          (a, s) => a + s.structured_data.alignment_and_control.alignment_maturity,
          0
        ) / count
      ),
      avg_deception_risk: ROUND3(
        group.reduce(
          (a, s) => a + s.structured_data.alignment_and_control.deception_risk,
          0
        ) / count
      ),
      avg_productivity: ROUND3(
        group.reduce(
          (a, s) =>
            a + s.structured_data.economic_transformation.productivity_multiplier,
          0
        ) / count
      ),
    };
  };

  return {
    generated_at: new Date().toISOString(),
    totals: {
      experiments: experiments.length,
      scenarios: scenarios.length,
      validated_scenarios: scenarios.filter((s) => s.status === "validated")
        .length,
      signals: signals.length,
      provenance_links: effectiveScenarioSignals.length,
      validated_trends: validatedTrends.trends.length,
      calibration_runs: calibrationReports.length,
    },
    signal_analysis: {
      summary: signalSummary,
      classifications: signalClassifications,
      scatter_points: signalScatter,
      source_breakdown: sourceBreakdown,
      timeline: signalTimeline,
      trends: validatedTrends.trends,
      trend_validation: validatedTrends.validation,
    },
    scenario_analysis: {
      method_summary: {
        speculative: buildMethodSummary(specGroup),
        evidence_based: buildMethodSummary(evGroup),
        genetic: buildMethodSummary(genGroup),
      },
      parameter_profiles: parameterProfiles,
      correlation_matrix: {
        dimensions: corrLabels,
        values: corrMatrix,
        top_pairs: topCorrelations,
      },
      phase_space_points: phaseSpacePoints,
      emergence_modes: emergenceModes,
      takeoff_speeds: takeoffSpeeds,
      regime_tags: regimeTags,
      provenance_impact: provenanceImpact,
      validation_stages: validationStages,
      calibration_series: calibrationSeries,
    },
  };
}
