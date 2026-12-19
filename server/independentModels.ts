import { spearmanCorrelation } from "./analysisEngine.ts";
import type { ParameterConfig, ScenarioTrajectory } from "./types.ts";

export interface IndependentModelInput {
  id: string;
  title: string;
  source: "corpus" | "synthetic";
  parameters: ParameterConfig;
  trajectory: ScenarioTrajectory;
}

export interface IndependentModelPrediction {
  id: string;
  title: string;
  source: "corpus" | "synthetic";
  // Model A: OASIOS Structural Trajectory
  model_a_horizon_years: number;
  model_a_alignment_lag: number;
  model_a_flashpoint_risk: number;
  model_a_regime: string;
  // Model B: Compute-Economics Takeoff Model (independent ODE-style doubling curve)
  model_b_horizon_years: number;
  model_b_capability_surge: number;
  model_b_alignment_gap: number;
  model_b_regime: "slow_capital_drag" | "sustained_scaling" | "compressive_takeoff";
  // Model C: Game-Theoretic Racing & Deterrence Model (independent payoff equilibrium)
  model_c_escalation_risk: number;
  model_c_cooperation_index: number;
  model_c_defection_incentive: number;
  model_c_regime: "cooperative_equilibrium" | "unstable_deterrence" | "racing_defect";
  // Cross-model structural divergence score [0, 1]
  divergence_score: number;
  divergence_driver: string;
}

export interface IndependentModelComparisonResult {
  sample_size: number;
  disclosure: string;
  model_descriptions: Array<{
    id: string;
    name: string;
    paradigm: string;
    core_assumptions: string;
  }>;
  agreement_metrics: {
    horizon_spearman_a_vs_b: number;
    horizon_mae_years_a_vs_b: number;
    alignment_gap_spearman_a_vs_b: number;
    escalation_spearman_a_vs_c: number;
    escalation_mae_a_vs_c: number;
    risk_regime_agreement_pct: number;
    mean_divergence_score: number;
  };
  regime_distributions: {
    model_b_compute_econ: Array<{ regime: string; count: number; share_pct: number }>;
    model_c_game_theory: Array<{ regime: string; count: number; share_pct: number }>;
  };
  top_divergent_cases: IndependentModelPrediction[];
}

const CLAMP = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ROUND1 = (v: number) => Math.round(v * 10) / 10;
const ROUND3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Model B: Stylized Compute-Economics Takeoff Model
 * Independent of OASIOS's buildScenarioTrajectory() curve.
 * Estimates effective capability doubling speed from compute scaling, algorithmic efficiency,
 * hardware/energy bottlenecks, and R&D capital multiplier, yielding an independent horizon
 * and alignment-gap estimate using logarithmic crossing-time dynamics.
 */
function evaluateComputeEconomicsModel(p: ParameterConfig): {
  horizonYears: number;
  capabilitySurge: number;
  alignmentGap: number;
  regime: IndependentModelPrediction["model_b_regime"];
} {
  const scalingRate: Record<ParameterConfig["technological_development"]["compute_scaling"], number> = {
    plateauing: 0.25,
    linear: 0.55,
    exponential: 1.0,
    paradigm_shift: 1.55,
  };
  const bottleneckDrag: Record<ParameterConfig["technological_development"]["hardware_bottleneck"], number> = {
    none: 0.0,
    memory_bandwidth: 0.14,
    semiconductor_supply: 0.22,
    energy: 0.28,
  };

  const baseRate = scalingRate[p.technological_development.compute_scaling] ?? 0.7;
  const effBoost = 0.9 * p.technological_development.algorithmic_efficiency_gain;
  const capitalFactor = 0.28 * Math.log1p(Math.max(0, p.economic_transformation.productivity_multiplier));
  const actorParallelism = 0.12 * Math.log1p(Math.max(1, p.technological_concentration.frontier_actor_count) / 4);
  const drag = bottleneckDrag[p.technological_development.hardware_bottleneck] ?? 0.1;

  // Net log-OOMs/year progress toward a stylized 6-OOM frontier threshold
  const oomsPerYear = CLAMP(baseRate + effBoost + capitalFactor + actorParallelism - drag, 0.14, 3.2);
  const thresholdOoms = 6.0 - 1.6 * p.ai_capability_progression.recursive_self_improvement_rate;
  const rawHorizon = thresholdOoms / oomsPerYear;
  const horizonYears = ROUND1(CLAMP(rawHorizon, 1, 50));

  const capabilitySurge = ROUND3(CLAMP((oomsPerYear - 0.14) / 2.2, 0, 1));
  // Independent safety investment lag: assumes safety research scales sub-linearly vs compute
  const safetyPace =
    0.25 +
    0.45 * p.alignment_and_control.alignment_maturity +
    0.3 * p.ai_architecture.interpretability_level;
  const alignmentGap = ROUND3(CLAMP(capabilitySurge - safetyPace * 0.72, 0, 1));

  const regime: IndependentModelPrediction["model_b_regime"] =
    horizonYears <= 6
      ? "compressive_takeoff"
      : horizonYears <= 16
      ? "sustained_scaling"
      : "slow_capital_drag";

  return { horizonYears, capabilitySurge, alignmentGap, regime };
}

/**
 * Model C: Stylized Game-Theoretic Racing & Deterrence Model
 * Independent of OASIOS's buildScenarioTrajectory() curve.
 * Models a multi-actor asymmetric Prisoner's Dilemma where defection payoff rises with
 * strategic decisiveness, racing intensity, polarity fragmentation, and proliferation leakage,
 * while cooperative deterrence rises with verifiable enforcement, coordination, and interpretability.
 */
function evaluateGameTheoreticModel(p: ParameterConfig): {
  escalationRisk: number;
  cooperationIndex: number;
  defectionIncentive: number;
  regime: IndependentModelPrediction["model_c_regime"];
} {
  const polarityRisk: Record<ParameterConfig["geopolitical_competition"]["polarity"], number> = {
    unipolar: 0.25,
    bipolar: 0.65,
    multipolar: 0.85,
    non_state_dominated: 0.95,
  };
  const prolifRisk: Record<ParameterConfig["geopolitical_competition"]["espionage_and_proliferation"], number> = {
    contained: 0.12,
    moderate_leakage: 0.42,
    open_weights_diffusion: 0.68,
    uncontrolled: 0.94,
  };
  const coordBonus: Record<ParameterConfig["governance_regime"]["international_coordination"], number> = {
    fragmented: 0.08,
    bilateral: 0.36,
    multilateral_partial: 0.64,
    global_consensus: 0.94,
  };
  const marketConcentrationBonus: Record<ParameterConfig["technological_concentration"]["market_structure"], number> = {
    monopoly: 0.72,
    oligopoly: 0.52,
    competitive_ecosystem: 0.28,
    decentralized_mesh: 0.18,
  };

  const defectionPayoff =
    0.34 * p.geopolitical_competition.race_intensity +
    0.26 * p.asi_emergence.strategic_decisiveness +
    0.2 * (polarityRisk[p.geopolitical_competition.polarity] ?? 0.6) +
    0.2 * (prolifRisk[p.geopolitical_competition.espionage_and_proliferation] ?? 0.4);

  const verificationPower =
    0.38 * p.governance_regime.enforcement_capacity +
    0.32 * (coordBonus[p.governance_regime.international_coordination] ?? 0.35) +
    0.16 * p.ai_architecture.interpretability_level +
    0.14 * (marketConcentrationBonus[p.technological_concentration.market_structure] ?? 0.45);

  const defectionIncentive = ROUND3(CLAMP(defectionPayoff - 0.55 * verificationPower + 0.35, 0, 1));
  // Logistic equilibrium probability of escalation under racing pressure
  const logit = 4.6 * (defectionPayoff - verificationPower);
  const escalationRisk = ROUND3(CLAMP(1 / (1 + Math.exp(-logit)), 0, 1));
  const cooperationIndex = ROUND3(CLAMP(1 - escalationRisk * 0.85, 0, 1));

  const regime: IndependentModelPrediction["model_c_regime"] =
    escalationRisk >= 0.65
      ? "racing_defect"
      : escalationRisk >= 0.35
      ? "unstable_deterrence"
      : "cooperative_equilibrium";

  return { escalationRisk, cooperationIndex, defectionIncentive, regime };
}

function summarizeRegimes(labels: string[]): Array<{ regime: string; count: number; share_pct: number }> {
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  const denom = Math.max(1, labels.length);
  return [...counts.entries()]
    .map(([regime, count]) => ({
      regime,
      count,
      share_pct: ROUND1((count / denom) * 100),
    }))
    .sort((a, b) => b.count - a.count);
}

function mapModelARiskBucket(regime: string): "high" | "mid" | "low" {
  if (regime === "acute_discontinuity" || regime === "escalatory_race" || regime === "unaligned_breakout") {
    return "high";
  }
  if (regime === "coordinated_transition" || regime === "managed_plateau" || regime === "gradual_integration") {
    return "low";
  }
  return "mid";
}

function mapModelCRiskBucket(regime: IndependentModelPrediction["model_c_regime"]): "high" | "mid" | "low" {
  if (regime === "racing_defect") return "high";
  if (regime === "cooperative_equilibrium") return "low";
  return "mid";
}

export function compareIndependentModels(
  items: IndependentModelInput[]
): IndependentModelComparisonResult {
  const predictions: IndependentModelPrediction[] = items.map((item) => {
    const p = item.parameters;
    const tr = item.trajectory;
    const b = evaluateComputeEconomicsModel(p);
    const c = evaluateGameTheoreticModel(p);

    const hGap = Math.abs(p.ai_capability_progression.horizon_years - b.horizonYears) / 49;
    const aGap = Math.abs(tr.max_alignment_lag - b.alignmentGap);
    const eGap = Math.abs(tr.peak_flashpoint_risk - c.escalationRisk);
    const divergence = ROUND3((hGap + aGap + eGap) / 3);

    const maxComponent = Math.max(hGap, aGap, eGap);
    const divergenceDriver =
      maxComponent === hGap
        ? "Horizon mismatch (Compute-Econ vs OASIOS)"
        : maxComponent === aGap
        ? "Alignment gap mismatch (Compute-Econ vs OASIOS)"
        : "Escalation mismatch (Game-Theory vs OASIOS)";

    return {
      id: item.id,
      title: item.title,
      source: item.source,
      model_a_horizon_years: p.ai_capability_progression.horizon_years,
      model_a_alignment_lag: tr.max_alignment_lag,
      model_a_flashpoint_risk: tr.peak_flashpoint_risk,
      model_a_regime: tr.transition_regime,
      model_b_horizon_years: b.horizonYears,
      model_b_capability_surge: b.capabilitySurge,
      model_b_alignment_gap: b.alignmentGap,
      model_b_regime: b.regime,
      model_c_escalation_risk: c.escalationRisk,
      model_c_cooperation_index: c.cooperationIndex,
      model_c_defection_incentive: c.defectionIncentive,
      model_c_regime: c.regime,
      divergence_score: divergence,
      divergence_driver: divergenceDriver,
    };
  });

  const n = Math.max(1, predictions.length);
  const aHor = predictions.map((x) => x.model_a_horizon_years);
  const bHor = predictions.map((x) => x.model_b_horizon_years);
  const aLag = predictions.map((x) => x.model_a_alignment_lag);
  const bLag = predictions.map((x) => x.model_b_alignment_gap);
  const aFlash = predictions.map((x) => x.model_a_flashpoint_risk);
  const cEsc = predictions.map((x) => x.model_c_escalation_risk);

  const horizonMae = ROUND1(
    predictions.reduce((s, x) => s + Math.abs(x.model_a_horizon_years - x.model_b_horizon_years), 0) / n
  );
  const escalationMae = ROUND3(
    predictions.reduce((s, x) => s + Math.abs(x.model_a_flashpoint_risk - x.model_c_escalation_risk), 0) / n
  );
  const riskAgreed = predictions.filter(
    (x) => mapModelARiskBucket(x.model_a_regime) === mapModelCRiskBucket(x.model_c_regime)
  ).length;
  const meanDiv = ROUND3(predictions.reduce((s, x) => s + x.divergence_score, 0) / n);

  const topDivergent = [...predictions]
    .sort((a, b) => b.divergence_score - a.divergence_score)
    .slice(0, 6);

  return {
    sample_size: predictions.length,
    disclosure:
      "Models B (Compute-Economics) and C (Game-Theoretic Deterrence) are stylized independent analytical baselines evaluated over the same scenario inputs to detect structural assumption sensitivity — not empirically fitted forecasts.",
    model_descriptions: [
      {
        id: "model_a_oasios",
        name: "Model A: OASIOS Structural",
        paradigm: "Rule-constrained trajectory curve",
        core_assumptions: "Cross-field schema constraints and multi-driver trajectory synthesis.",
      },
      {
        id: "model_b_compute_econ",
        name: "Model B: Compute-Economics",
        paradigm: "Log-OOM doubling & bottleneck drag",
        core_assumptions: "Threshold crossing time driven by compute scaling, efficiency, capital, and hardware drag.",
      },
      {
        id: "model_c_game_theory",
        name: "Model C: Game-Theoretic Deterrence",
        paradigm: "Asymmetric racing payoff logit",
        core_assumptions: "Defection pressure (race, decisiveness, polarity, leakage) vs. verifiable enforcement.",
      },
    ],
    agreement_metrics: {
      horizon_spearman_a_vs_b: ROUND3(spearmanCorrelation(aHor, bHor)),
      horizon_mae_years_a_vs_b: horizonMae,
      alignment_gap_spearman_a_vs_b: ROUND3(spearmanCorrelation(aLag, bLag)),
      escalation_spearman_a_vs_c: ROUND3(spearmanCorrelation(aFlash, cEsc)),
      escalation_mae_a_vs_c: escalationMae,
      risk_regime_agreement_pct: ROUND1((riskAgreed / n) * 100),
      mean_divergence_score: meanDiv,
    },
    regime_distributions: {
      model_b_compute_econ: summarizeRegimes(predictions.map((x) => x.model_b_regime)),
      model_c_game_theory: summarizeRegimes(predictions.map((x) => x.model_c_regime)),
    },
    top_divergent_cases: topDivergent,
  };
}
