import { flashpointIndex, type FlashpointPhase } from "./flashpoint.ts";
import type {
  DimensionUncertaintyEntry,
  EpistemicSource,
  GenerationMethod,
  MultiAsiComposition,
  ParameterConfig,
  ScenarioRecord,
  ScenarioTrajectory,
  ScenarioUncertaintyQuantification,
  TrajectoryBandMetric,
  TrajectoryCausalEdge,
  TrajectoryInflectionEvent,
  TrajectoryPoint,
  TrajectoryUncertaintyReportSummary,
} from "./types.ts";
import { buildStructuredWildcards } from "./wildcardShockBuilder.ts";

const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const ROUND2 = (n: number) => Math.round(n * 100) / 100;
const CLAMP = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const CLAMP01 = (n: number) => ROUND3(CLAMP(n, 0, 1));

interface NumericDimensionSpec {
  section: keyof ParameterConfig;
  field: string;
  label: string;
  min: number;
  max: number;
  unit: string;
  integer?: boolean;
  structuralRules?: (p: ParameterConfig) => boolean;
}

const NUMERIC_DIMENSION_SPECS: NumericDimensionSpec[] = [
  {
    section: "ai_capability_progression",
    field: "recursive_self_improvement_rate",
    label: "RSI Rate",
    min: 0,
    max: 1,
    unit: "0-1",
    structuralRules: (p) =>
      p.ai_capability_progression.pace === "discontinuous" ||
      p.ai_capability_progression.pace === "gradual",
  },
  {
    section: "ai_capability_progression",
    field: "horizon_years",
    label: "Target Horizon",
    min: 1,
    max: 50,
    unit: "yrs",
    integer: true,
    structuralRules: (p) =>
      p.asi_emergence.takeoff_speed === "soft_multi_decade" ||
      p.ai_capability_progression.pace === "discontinuous",
  },
  {
    section: "technological_development",
    field: "algorithmic_efficiency_gain",
    label: "Algorithmic Efficiency",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "ai_architecture",
    field: "agentic_autonomy",
    label: "Agentic Autonomy",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "ai_architecture",
    field: "interpretability_level",
    label: "Interpretability",
    min: 0,
    max: 1,
    unit: "0-1",
    structuralRules: (p) => p.ai_architecture.paradigm === "neuro_symbolic",
  },
  {
    section: "economic_transformation",
    field: "automation_displacement",
    label: "Automation Displacement",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "economic_transformation",
    field: "productivity_multiplier",
    label: "Productivity Multiplier",
    min: 1,
    max: 20,
    unit: "x",
  },
  {
    section: "governance_regime",
    field: "enforcement_capacity",
    label: "Governance Enforcement",
    min: 0,
    max: 1,
    unit: "0-1",
    structuralRules: (p) => p.governance_regime.regulatory_model === "laissez_faire",
  },
  {
    section: "alignment_and_control",
    field: "alignment_maturity",
    label: "Alignment Maturity",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "alignment_and_control",
    field: "deception_risk",
    label: "Deception Risk",
    min: 0,
    max: 1,
    unit: "0-1",
    structuralRules: (p) =>
      p.alignment_and_control.corrigibility === "verified_corrigible" ||
      p.alignment_and_control.alignment_maturity >= 0.7,
  },
  {
    section: "geopolitical_competition",
    field: "race_intensity",
    label: "Geopolitical Race Intensity",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "human_ai_relationship",
    field: "human_agency_preservation",
    label: "Human Agency",
    min: 0,
    max: 1,
    unit: "0-1",
    structuralRules: (p) => p.human_ai_relationship.integration_mode === "marginalization",
  },
  {
    section: "human_ai_relationship",
    field: "societal_trust",
    label: "Societal Trust",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "technological_concentration",
    field: "open_source_viability",
    label: "Open-Source Viability",
    min: 0,
    max: 1,
    unit: "0-1",
  },
  {
    section: "technological_concentration",
    field: "frontier_actor_count",
    label: "Frontier Actor Count",
    min: 1,
    max: 60,
    unit: "actors",
    integer: true,
    structuralRules: (p) =>
      p.technological_concentration.market_structure === "monopoly" ||
      p.technological_concentration.market_structure === "decentralized_mesh" ||
      p.geopolitical_competition.polarity === "unipolar",
  },
  {
    section: "asi_emergence",
    field: "strategic_decisiveness",
    label: "Strategic Decisiveness",
    min: 0,
    max: 1,
    unit: "0-1",
  },
];

export interface EvidenceDimensionSummaryInput {
  positive_mass?: number;
  negative_mass?: number;
  neutral_count?: number;
  disagreement?: number;
}

export function buildUncertaintyQuantification(input: {
  parameters: ParameterConfig;
  method: GenerationMethod;
  evidenceSummary?: {
    selected_count?: number;
    dimension_summaries?: Record<string, EvidenceDimensionSummaryInput>;
  } | null;
  provenance?: Record<string, unknown> | null;
}): ScenarioUncertaintyQuantification {
  const { parameters, method, evidenceSummary, provenance } = input;
  const dimSummaries = evidenceSummary?.dimension_summaries ?? {};

  const anchorSignals = Array.isArray(provenance?.anchor_signals)
    ? (provenance?.anchor_signals as Array<{
        dimension_directions?: Array<{ section?: string; dimension?: string; strength?: number }>;
        influence_weight?: number;
      }>)
    : [];

  const anchorSupportByKey = new Map<string, number>();
  for (const a of anchorSignals) {
    for (const d of a.dimension_directions ?? []) {
      if (d.section && d.dimension) {
        const key = `${d.section}.${d.dimension}`;
        anchorSupportByKey.set(
          key,
          (anchorSupportByKey.get(key) ?? 0) + (d.strength ?? 0.5) * (a.influence_weight ?? 0.5)
        );
      }
    }
  }

  const mutatedPaths = new Set<string>();
  const rawMuts = provenance?.mutations_applied;
  if (Array.isArray(rawMuts)) {
    for (const m of rawMuts) {
      if (m && typeof m === "object" && typeof (m as { path?: string }).path === "string") {
        mutatedPaths.add((m as { path: string }).path);
      }
    }
  }

  const multiAsi = provenance?.multi_asi as MultiAsiComposition | undefined;
  const ecosystemDrivenKeys = new Set([
    "technological_concentration.frontier_actor_count",
    "technological_concentration.open_source_viability",
    "geopolitical_competition.race_intensity",
    "governance_regime.enforcement_capacity",
    "asi_emergence.strategic_decisiveness",
  ]);

  const epistemicRegime: ScenarioUncertaintyQuantification["epistemic_regime"] =
    method === "evidence_based"
      ? "evidence_anchored"
      : method === "genetic"
        ? "evolutionary_hybrid"
        : method === "multi_asi"
          ? "multi_asi_composed"
          : method === "controlled"
            ? "researcher_controlled"
            : "speculative_prior";

  const breakdown: Record<EpistemicSource, number> = {
    empirical_signal: 0,
    structural_prior: 0,
    speculative: 0,
    evolved_hybrid: 0,
    ecosystem_derived: 0,
  };

  const entries: DimensionUncertaintyEntry[] = NUMERIC_DIMENSION_SPECS.map((spec) => {
    const key = `${spec.section}.${spec.field}`;
    const rawVal = Number(
      (parameters[spec.section] as Record<string, unknown>)[spec.field] ?? spec.min
    );
    const point = spec.integer
      ? Math.round(rawVal)
      : spec.field === "productivity_multiplier"
        ? ROUND2(rawVal)
        : ROUND3(rawVal);

    const span = Math.max(1e-6, spec.max - spec.min);
    const dimSummary = dimSummaries[key];
    const anchorSupport = anchorSupportByKey.get(key) ?? 0;
    const summarySupport =
      (dimSummary?.positive_mass ?? 0) + (dimSummary?.negative_mass ?? 0);
    const supportMass = Math.max(summarySupport, anchorSupport);
    const supportCount =
      (dimSummary ? (dimSummary.neutral_count ?? 0) : 0) +
      Math.round(supportMass * 3);
    const disagreement = ROUND3(CLAMP(dimSummary?.disagreement ?? (method === "speculative" ? 0.45 : 0.25), 0, 1));
    const hasStructuralRule = Boolean(spec.structuralRules?.(parameters));

    let epistemicSource: EpistemicSource;
    let normHalfWidth: number;

    if (method === "evidence_based") {
      if (supportMass >= 0.3) {
        epistemicSource = "empirical_signal";
        normHalfWidth = CLAMP(
          0.055 + 0.13 * disagreement - 0.025 * Math.log1p(supportMass),
          0.04,
          0.2
        );
      } else if (hasStructuralRule) {
        epistemicSource = "structural_prior";
        normHalfWidth = 0.165;
      } else {
        epistemicSource = "speculative";
        normHalfWidth = 0.23;
      }
    } else if (method === "genetic") {
      if (mutatedPaths.has(key)) {
        epistemicSource = "evolved_hybrid";
        normHalfWidth = 0.195;
      } else if (hasStructuralRule) {
        epistemicSource = "structural_prior";
        normHalfWidth = 0.135;
      } else {
        epistemicSource = "evolved_hybrid";
        normHalfWidth = 0.145;
      }
    } else if (method === "multi_asi") {
      const instRisk = multiAsi?.ecosystem_metrics?.escalatory_flashpoint_risk ?? 0.45;
      if (ecosystemDrivenKeys.has(key)) {
        epistemicSource = "ecosystem_derived";
        normHalfWidth = CLAMP(0.08 + 0.14 * instRisk, 0.075, 0.21);
      } else if (hasStructuralRule) {
        epistemicSource = "structural_prior";
        normHalfWidth = 0.145;
      } else {
        epistemicSource = "speculative";
        normHalfWidth = 0.21;
      }
    } else {
      if (hasStructuralRule) {
        epistemicSource = "structural_prior";
        normHalfWidth = 0.155;
      } else {
        epistemicSource = "speculative";
        normHalfWidth = 0.255;
      }
    }

    breakdown[epistemicSource] += 1;

    const absHalfWidth = normHalfWidth * span;
    const rawLower = CLAMP(point - absHalfWidth, spec.min, spec.max);
    const rawUpper = CLAMP(point + absHalfWidth, spec.min, spec.max);
    const lower = spec.integer
      ? Math.floor(rawLower)
      : spec.field === "productivity_multiplier"
        ? ROUND2(rawLower)
        : ROUND3(rawLower);
    const upper = spec.integer
      ? Math.ceil(rawUpper)
      : spec.field === "productivity_multiplier"
        ? ROUND2(rawUpper)
        : ROUND3(rawUpper);

    const normalizedWidth = ROUND3((upper - lower) / span);
    const confidenceScore = CLAMP01(
      1 -
        normalizedWidth * 0.82 -
        disagreement * 0.14 +
        (epistemicSource === "empirical_signal" ? 0.08 : 0)
    );

    return {
      section: spec.section,
      field: spec.field,
      label: spec.label,
      point_estimate: point,
      lower_bound: lower,
      upper_bound: upper,
      normalized_width: normalizedWidth,
      unit: spec.unit,
      epistemic_source: epistemicSource,
      support_count: supportCount,
      disagreement,
      confidence_score: confidenceScore,
    };
  });

  const meanIntervalWidth = ROUND3(
    entries.reduce((acc, e) => acc + e.normalized_width, 0) / Math.max(1, entries.length)
  );
  const overallConfidence = CLAMP01(
    entries.reduce((acc, e) => acc + e.confidence_score, 0) / Math.max(1, entries.length)
  );
  const empiricalCoverageRatio =
    method === "controlled"
      ? 0
      : ROUND3(
          (breakdown.empirical_signal + breakdown.ecosystem_derived * 0.7) /
            Math.max(1, entries.length)
        );

  return {
    schema_version: "uq-v1.0",
    epistemic_regime: epistemicRegime,
    overall_confidence: overallConfidence,
    mean_interval_width: meanIntervalWidth,
    empirical_coverage_ratio: empiricalCoverageRatio,
    epistemic_breakdown: breakdown,
    entries,
  };
}

function makeBand(
  value: number,
  halfWidth: number,
  progressFactor: number
): TrajectoryBandMetric {
  const scaledHalf = halfWidth * (0.35 + 0.65 * progressFactor);
  return {
    value: CLAMP01(value),
    low: CLAMP01(value - scaledHalf),
    high: CLAMP01(value + scaledHalf),
  };
}

function inferTransitionRegime(
  parameters: ParameterConfig
): ScenarioTrajectory["transition_regime"] {
  const speed = parameters.asi_emergence.takeoff_speed;
  const pace = parameters.ai_capability_progression.pace;
  const race = parameters.geopolitical_competition.race_intensity;
  const coordination = parameters.governance_regime.international_coordination;

  if (speed === "acute_days" || speed === "hard_months" || pace === "discontinuous") {
    return "discontinuous_jump";
  }
  if (race >= 0.68 && (coordination === "fragmented" || coordination === "bilateral")) {
    return "oscillatory_deterrence";
  }
  if (speed === "soft_multi_decade" || pace === "gradual") {
    return "s_curve_diffusion";
  }
  return "logistic_takeoff";
}

function capabilityCurve(
  t: number,
  regime: ScenarioTrajectory["transition_regime"],
  rsiRate: number,
  efficiency: number,
  bottleneck: ParameterConfig["technological_development"]["hardware_bottleneck"]
): number {
  const baseline = 0.24;
  const drag =
    bottleneck === "none"
      ? 0
      : bottleneck === "memory_bandwidth"
        ? 0.04
        : bottleneck === "semiconductor_supply"
          ? 0.07
          : 0.08;
  const ceiling = CLAMP(0.84 + 0.14 * rsiRate + 0.08 * efficiency - drag, 0.72, 0.99);

  let s: number;
  if (regime === "discontinuous_jump") {
    // Slow buildup then sharp jump around t=0.65
    s = 1 / (1 + Math.exp(-10.5 * (t - 0.62)));
  } else if (regime === "s_curve_diffusion") {
    s = 1 / (1 + Math.exp(-5.2 * (t - 0.52)));
  } else if (regime === "oscillatory_deterrence") {
    const baseLogit = 1 / (1 + Math.exp(-6.5 * (t - 0.5)));
    s = baseLogit + 0.04 * Math.sin(t * Math.PI * 3) * (1 - t * 0.4);
  } else {
    s = 1 / (1 + Math.exp(-7.2 * (t - 0.5)));
  }
  // Normalize so t=0 stays at baseline and t=1 approaches ceiling
  const s0 =
    regime === "discontinuous_jump"
      ? 1 / (1 + Math.exp(6.51))
      : regime === "s_curve_diffusion"
        ? 1 / (1 + Math.exp(2.704))
        : 1 / (1 + Math.exp(3.6));
  const norm = CLAMP((s - s0) / Math.max(0.01, 1 - s0), 0, 1);
  return baseline + (ceiling - baseline) * norm;
}

// Keep raw values until serialization. Exact ties select the latest phase.
export function selectRiskPeak(samples: { risk: number; year: number }[]) {
  return samples.reduce((peak, next) => next.risk >= peak.risk ? next : peak);
}

export function buildScenarioTrajectory(input: {
  observePhase?: (phase: FlashpointPhase) => void;
  parameters: ParameterConfig;
  uncertainty: ScenarioUncertaintyQuantification;
  createdAtIso?: string | null;
  provenance?: Record<string, unknown> | null;
}): ScenarioTrajectory {
  const { parameters, uncertainty, createdAtIso, provenance } = input;
  const parsedYear = createdAtIso ? Number.parseInt(createdAtIso.slice(0, 4), 10) : Number.NaN;
  const startYear =
    Number.isFinite(parsedYear) && parsedYear >= 2020 && parsedYear <= 2100
      ? parsedYear
      : 2026;
  const horizonYears = Math.max(1, Math.round(parameters.ai_capability_progression.horizon_years));
  const endYear = startYear + horizonYears;
  const transitionRegime = inferTransitionRegime(parameters);

  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const arch = parameters.ai_architecture;
  const align = parameters.alignment_and_control;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const human = parameters.human_ai_relationship;
  const emg = parameters.asi_emergence;
  const multiAsi = provenance?.multi_asi as MultiAsiComposition | undefined;

  const getUncertaintyHalf = (field: string, fallback = 0.12) => {
    const found = uncertainty.entries.find((e) => e.field === field);
    return found ? Math.max(0.04, found.normalized_width / 2) : fallback;
  };

  const capHalf = Math.max(
    getUncertaintyHalf("recursive_self_improvement_rate", 0.12),
    getUncertaintyHalf("algorithmic_efficiency_gain", 0.12)
  );
  const alignHalf = getUncertaintyHalf("alignment_maturity", 0.14);
  const govHalf = getUncertaintyHalf("enforcement_capacity", 0.13);
  const humanHalf = getUncertaintyHalf("human_agency_preservation", 0.13);
  const riskHalf = CLAMP((alignHalf + govHalf + getUncertaintyHalf("race_intensity", 0.14)) / 3, 0.06, 0.22);

  const phaseDefs: Array<{
    phase_id: TrajectoryPoint["phase_id"];
    label: string;
    t: number;
  }> = [
    { phase_id: "baseline", label: "Baseline", t: 0 },
    { phase_id: "catalyst", label: "Catalyst", t: 0.25 },
    { phase_id: "acceleration", label: "Acceleration", t: 0.5 },
    { phase_id: "inflection_point", label: "Inflection Point", t: 0.75 },
    { phase_id: "stabilization", label: "Horizon Stabilization", t: 1 },
  ];

  const alignBase = 0.42;
  const govBase = 0.38;
  const humanBase = 0.74;
  const coordMultiplier =
    gov.international_coordination === "global_consensus"
      ? 1.1
      : gov.international_coordination === "multilateral_partial"
        ? 1.0
        : gov.international_coordination === "bilateral"
          ? 0.9
          : 0.78;
  const effectiveGovTarget = CLAMP(gov.enforcement_capacity * coordMultiplier, 0.05, 0.98);
  const takeoffLagPenalty =
    emg.takeoff_speed === "acute_days"
      ? 0.22
      : emg.takeoff_speed === "hard_months"
        ? 0.15
        : emg.takeoff_speed === "moderate_years"
          ? 0.06
          : 0;

  const riskSamples: { risk: number; year: number }[] = [];
  let maxAlignmentLag = 0;

  const phases: TrajectoryPoint[] = phaseDefs.map(({ phase_id, label, t }) => {
    const yearsFromStart = Math.round(horizonYears * t);
    const year = startYear + yearsFromStart;

    const capVal = capabilityCurve(
      t,
      transitionRegime,
      cap.recursive_self_improvement_rate,
      tech.algorithmic_efficiency_gain,
      tech.hardware_bottleneck
    );

    // Alignment progresses slower than discontinuous capability surges during mid-horizon
    const alignProgress =
      emg.takeoff_speed === "acute_days" || emg.takeoff_speed === "hard_months"
        ? Math.pow(t, 1.35)
        : Math.pow(t, 0.92);
    const alignLagDip = takeoffLagPenalty * Math.sin(t * Math.PI) * (1 - align.alignment_maturity * 0.5);
    const alignVal = CLAMP(
      alignBase + (align.alignment_maturity - alignBase) * alignProgress - alignLagDip,
      0.04,
      0.98
    );

    // Institutional governance typically lags technological acceleration at t=0.25..0.5 before catching up
    const govLagFactor = Math.pow(t, gov.international_coordination === "fragmented" ? 1.45 : 1.15);
    const govVal = CLAMP(
      govBase + (effectiveGovTarget - govBase) * govLagFactor,
      0.04,
      0.98
    );

    const humanVal = CLAMP(
      humanBase + (human.human_agency_preservation - humanBase) * Math.pow(t, 1.1),
      0.04,
      0.98
    );

    const multiAsiFlashBonus =
      multiAsi?.ecosystem_metrics?.escalatory_flashpoint_risk != null
        ? (multiAsi.ecosystem_metrics.escalatory_flashpoint_risk - 0.35) * 0.28
        : 0;
    const phase = {
      t, capability: capVal, alignment: alignVal, governance: govVal,
      race: geo.race_intensity, deception: align.deception_risk, multiBonus: multiAsiFlashBonus,
    };
    const riskVal = flashpointIndex(phase);
    input.observePhase?.(phase);

    riskSamples.push({ risk: riskVal, year });
    maxAlignmentLag = Math.max(maxAlignmentLag, capVal - alignVal);

    let dominantDriver: string;
    if (phase_id === "baseline") {
      dominantDriver = `Initial state anchored on ${arch.paradigm.replace(/_/g, " ")} with ${parameters.technological_concentration.frontier_actor_count} frontier actor(s).`;
    } else if (phase_id === "catalyst") {
      dominantDriver = `Early compute scaling (${tech.compute_scaling.replace(/_/g, " ")}) interacts with ${tech.hardware_bottleneck === "none" ? "unconstrained hardware" : `${tech.hardware_bottleneck.replace(/_/g, " ")} bottlenecks`}.`;
    } else if (phase_id === "acceleration") {
      dominantDriver = `RSI rate (${ROUND2(cap.recursive_self_improvement_rate)}) widens capability–governance gap under ${gov.regulatory_model.replace(/_/g, " ")}.`;
    } else if (phase_id === "inflection_point") {
      dominantDriver = `${emg.takeoff_speed.replace(/_/g, " ")} inflection via ${emg.emergence_mode.replace(/_/g, " ")} tests ${align.corrigibility.replace(/_/g, " ")}.`;
    } else {
      dominantDriver = `Post-inflection ${human.integration_mode.replace(/_/g, " ")} regime stabilizes with ${Math.round(humanVal * 100)}% human agency preservation.`;
    }

    return {
      phase_id,
      label,
      year,
      years_from_start: yearsFromStart,
      ai_capability_index: makeBand(capVal, capHalf, t),
      alignment_maturity: makeBand(alignVal, alignHalf, t),
      governance_enforcement: makeBand(govVal, govHalf, t),
      flashpoint_risk: makeBand(riskVal, riskHalf, Math.max(0.25, t)),
      human_agency: makeBand(humanVal, humanHalf, t),
      dominant_driver: dominantDriver,
    };
  });

  const peak = selectRiskPeak(riskSamples);
  const accelPhase = phases[2];
  const inflPhase = phases[3];
  const stabPhase = phases[4];

  const inflectionEvents: TrajectoryInflectionEvent[] = [
    {
      id: "evt_compute_threshold",
      year: phases[1].year,
      phase_id: "catalyst",
      title: "Recursive Capability & Compute Threshold",
      trigger_condition: `${tech.compute_scaling.replace(/_/g, " ")} compute scaling meets ${Math.round(tech.algorithmic_efficiency_gain * 100)}% algorithmic efficiency gain.`,
      capability_governance_gap: ROUND3(
        Math.max(
          0,
          phases[1].ai_capability_index.value - phases[1].governance_enforcement.value
        )
      ),
      severity: cap.recursive_self_improvement_rate >= 0.65 ? "high" : "moderate",
    },
    {
      id: "evt_governance_stress",
      year: accelPhase.year,
      phase_id: "acceleration",
      title: "Governance Enforcement & Race Stress Test",
      trigger_condition: `${gov.regulatory_model.replace(/_/g, " ")} (${gov.international_coordination.replace(/_/g, " ")}) tested by ${geo.polarity.replace(/_/g, " ")} race intensity (${ROUND2(geo.race_intensity)}).`,
      capability_governance_gap: ROUND3(
        Math.max(
          0,
          accelPhase.ai_capability_index.value - accelPhase.governance_enforcement.value
        )
      ),
      severity:
        accelPhase.flashpoint_risk.value >= 0.65
          ? "critical"
          : accelPhase.flashpoint_risk.value >= 0.45
            ? "high"
            : "moderate",
    },
    {
      id: "evt_corrigibility_gate",
      year: inflPhase.year,
      phase_id: "inflection_point",
      title: "Corrigibility & Strategic Decisiveness Gate",
      trigger_condition: `System reaches ${Math.round(inflPhase.ai_capability_index.value * 100)}% capability under ${align.corrigibility.replace(/_/g, " ")} posture (deception risk ${ROUND2(align.deception_risk)}).`,
      capability_governance_gap: ROUND3(
        Math.max(
          0,
          inflPhase.ai_capability_index.value - inflPhase.alignment_maturity.value
        )
      ),
      severity:
        align.corrigibility === "unaligned" || align.deception_risk >= 0.65
          ? "critical"
          : align.corrigibility === "fragile"
            ? "high"
            : "low",
    },
    {
      id: "evt_equilibrium",
      year: stabPhase.year,
      phase_id: "stabilization",
      title: multiAsi
        ? `Multi-ASI ${multiAsi.ecosystem_regime.replace(/_/g, " ")} Equilibrium`
        : `${human.integration_mode.replace(/_/g, " ")} Post-Transition Settlement`,
      trigger_condition: multiAsi
        ? `${multiAsi.ecosystem_metrics.asi_count} ASIs settle under ${multiAsi.ecosystem_metrics.shared_governance_protocol.replace(/_/g, " ")}.`
        : `Distribution (${parameters.economic_transformation.distribution_model.replace(/_/g, " ")}) and societal trust (${ROUND2(human.societal_trust)}) consolidate.`,
      capability_governance_gap: ROUND3(
        Math.max(
          0,
          stabPhase.ai_capability_index.value - stabPhase.governance_enforcement.value
        )
      ),
      severity:
        stabPhase.flashpoint_risk.value >= 0.6
          ? "high"
          : stabPhase.flashpoint_risk.value >= 0.4
            ? "moderate"
            : "low",
    },
  ];

  const causalLinks: TrajectoryCausalEdge[] = [
    {
      source_dimension: "recursive_self_improvement_rate",
      target_dimension: "ai_capability_index",
      polarity: "reinforcing",
      strength: ROUND2(CLAMP(0.4 + 0.55 * cap.recursive_self_improvement_rate, 0.25, 0.95)),
      mechanism: "Faster self-improvement compresses doubling times and sharpens the takeoff curve slope.",
    },
    {
      source_dimension: "alignment_maturity",
      target_dimension: "deception_risk",
      polarity: "dampening",
      strength: ROUND2(CLAMP(0.35 + 0.55 * align.alignment_maturity, 0.25, 0.95)),
      mechanism: "Higher interpretability and verified corrigibility suppress covert instrumental misalignment.",
    },
    {
      source_dimension: "race_intensity",
      target_dimension: "flashpoint_risk",
      polarity: "reinforcing",
      strength: ROUND2(CLAMP(0.3 + 0.6 * geo.race_intensity, 0.25, 0.95)),
      mechanism: "Acute rivalrous racing penalizes safety pauses and widens the capability–governance lag.",
    },
    {
      source_dimension: "enforcement_capacity",
      target_dimension: "flashpoint_risk",
      polarity: "dampening",
      strength: ROUND2(CLAMP(0.25 + 0.65 * effectiveGovTarget, 0.2, 0.95)),
      mechanism: "Auditable compute metering and treaty compliance dampen uncontrolled escalation spikes.",
    },
    {
      source_dimension: "agentic_autonomy",
      target_dimension: "human_agency_preservation",
      polarity: human.integration_mode === "symbiotic_coevolution" || human.integration_mode === "cognitive_augmentation"
        ? "reinforcing"
        : "dampening",
      strength: ROUND2(CLAMP(0.3 + 0.5 * arch.agentic_autonomy, 0.25, 0.9)),
      mechanism:
        human.integration_mode === "symbiotic_coevolution" || human.integration_mode === "cognitive_augmentation"
          ? "High-agency co-pilot interfaces channel autonomous capability into amplified human stewardship."
          : "Delegated autonomy erodes human oversight loops across critical economic and security infrastructure.",
    },
  ];

  return {
    schema_version: "traj-v1.0",
    start_year: startYear,
    horizon_years: horizonYears,
    end_year: endYear,
    transition_regime: transitionRegime,
    peak_flashpoint_risk: ROUND3(peak.risk),
    peak_flashpoint_year: peak.year,
    max_alignment_lag: ROUND3(maxAlignmentLag),
    phases,
    inflection_events: inflectionEvents,
    causal_links: causalLinks,
  };
}

export function ensureScenarioTemporalAndUncertainty(
  scenario: ScenarioRecord
): ScenarioRecord {
  const assembled = scenario.assembled_data;
  if (
    assembled.uncertainty_quantification &&
    assembled.trajectory &&
    assembled.structured_wildcards
  ) {
    return scenario;
  }

  const uq =
    assembled.uncertainty_quantification ??
    buildUncertaintyQuantification({
      parameters: scenario.structured_data,
      method: scenario.generation_method,
      evidenceSummary:
        (assembled.provenance?.evidence_summary as {
          selected_count?: number;
          dimension_summaries?: Record<string, EvidenceDimensionSummaryInput>;
        } | null) ?? null,
      provenance: assembled.provenance ?? null,
    });

  const traj =
    assembled.trajectory ??
    buildScenarioTrajectory({
      parameters: scenario.structured_data,
      uncertainty: uq,
      createdAtIso: scenario.created_at,
      provenance: assembled.provenance ?? null,
    });

  const wildcards =
    assembled.structured_wildcards && assembled.structured_wildcards.length > 0
      ? assembled.structured_wildcards
      : buildStructuredWildcards(
          scenario.structured_data,
          assembled.scenario.wildcards ?? [],
          scenario.random_seed
        );

  return {
    ...scenario,
    assembled_data: {
      ...assembled,
      provenance: {
        ...assembled.provenance,
        ...(!assembled.uncertainty_quantification ? { uncertainty_reconstructed: true } : {}),
        ...(!assembled.trajectory ? { trajectory_reconstructed: true } : {}),
      },
      uncertainty_quantification: uq,
      trajectory: traj,
      structured_wildcards: wildcards,
    },
  };
}

export function summarizeCorpusTrajectoryAndUncertainty(
  rawScenarios: ScenarioRecord[]
): TrajectoryUncertaintyReportSummary {
  const scenarios = rawScenarios
    .filter((s) => s.generation_method !== "controlled")
    .map(ensureScenarioTemporalAndUncertainty);
  const n = scenarios.length;

  const epistemicCounts: Record<EpistemicSource, number> = {
    empirical_signal: 0,
    structural_prior: 0,
    speculative: 0,
    evolved_hybrid: 0,
    ecosystem_derived: 0,
  };

  const regimeCounts = new Map<ScenarioTrajectory["transition_regime"], number>();
  let confSum = 0;
  let widthSum = 0;
  let empCovSum = 0;
  let flashSum = 0;
  let lagSum = 0;

  for (const sc of scenarios) {
    const uq = sc.assembled_data.uncertainty_quantification!;
    const tr = sc.assembled_data.trajectory!;
    confSum += uq.overall_confidence;
    widthSum += uq.mean_interval_width;
    empCovSum += uq.empirical_coverage_ratio;
    flashSum += tr.peak_flashpoint_risk;
    lagSum += tr.max_alignment_lag;

    for (const [k, v] of Object.entries(uq.epistemic_breakdown)) {
      epistemicCounts[k as EpistemicSource] += Number(v) || 0;
    }
    regimeCounts.set(
      tr.transition_regime,
      (regimeCounts.get(tr.transition_regime) ?? 0) + 1
    );
  }

  const methods: GenerationMethod[] = [
    "speculative",
    "evidence_based",
    "genetic",
    "multi_asi",
  ];
  const byMethod = methods
    .map((method) => {
      const sub = scenarios.filter((s) => s.generation_method === method);
      if (sub.length === 0) return null;
      const mRegimes = new Map<ScenarioTrajectory["transition_regime"], number>();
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
        mean_confidence: ROUND3(mConf / sub.length),
        empirical_coverage_ratio: ROUND3(mEmp / sub.length),
        mean_peak_flashpoint_risk: ROUND3(mFlash / sub.length),
        mean_alignment_lag: ROUND3(mLag / sub.length),
        dominant_regime: dom,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    scenarios_covered: n,
    mean_overall_confidence: n > 0 ? ROUND3(confSum / n) : 0,
    mean_interval_width: n > 0 ? ROUND3(widthSum / n) : 0,
    empirical_coverage_ratio: n > 0 ? ROUND3(empCovSum / n) : 0,
    mean_peak_flashpoint_risk: n > 0 ? ROUND3(flashSum / n) : 0,
    mean_max_alignment_lag: n > 0 ? ROUND3(lagSum / n) : 0,
    epistemic_source_counts: epistemicCounts,
    transition_regimes: [...regimeCounts.entries()]
      .map(([regime, count]) => ({
        regime,
        count,
        share: n > 0 ? ROUND3(count / n) : 0,
      }))
      .sort((a, b) => b.count - a.count),
    by_method: byMethod,
  };
}
