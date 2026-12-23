import type { ParameterImpactClass, ParameterImpactEntry } from "./types.ts";

/**
 * Parameter impact classification map derived directly from auditing:
 * - server/trajectoryEngine.ts (inferTransitionRegime, capabilityCurve, buildScenarioTrajectory)
 * - server/parameterEngine.ts (deriveRegimeTags)
 * - server/simulationSweepEngine.ts (metric & cohort aggregation)
 *
 * Labels:
 * - "trajectory": Directly changes numeric trajectory curves, transition_regime, target_horizon_years,
 *                 max_alignment_lag, or peak_flashpoint_risk.
 * - "regime_narrative": Changes regime_tags, inflection_events, causal_links, dominant_driver prose,
 *                       or sweep categorical summaries without directly moving numeric risk/trajectory curves.
 * - "inert": Stored in ontology/UQ/narrative/shock context; not read by trajectory curves, risk equations,
 *            or regime tag classifiers.
 */
export const PARAMETER_IMPACT_LIST: readonly ParameterImpactEntry[] = [
  // 01. ai_capability_progression
  {
    path: "ai_capability_progression.pace",
    section: "ai_capability_progression",
    field: "pace",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.inferTransitionRegime", "parameterEngine.deriveRegimeTags"],
    note: "Selects discontinuous/gradual transition regime and fast takeoff regime tag.",
  },
  {
    path: "ai_capability_progression.recursive_self_improvement_rate",
    section: "ai_capability_progression",
    field: "recursive_self_improvement_rate",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.capabilityCurve", "trajectoryEngine.buildScenarioTrajectory"],
    note: "Raises capability ceiling, alignment lag, and flashpoint risk.",
  },
  {
    path: "ai_capability_progression.horizon_years",
    section: "ai_capability_progression",
    field: "horizon_years",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
      "simulationSweepEngine",
    ],
    note: "Sets target_horizon_years, phase years, and fast takeoff threshold.",
  },

  // 02. technological_development
  {
    path: "technological_development.compute_scaling",
    section: "technological_development",
    field: "compute_scaling",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.dominantDriver", "trajectoryEngine.inflectionEvents"],
    note: "Appears in catalyst driver text and compute threshold trigger; no numeric curve effect.",
  },
  {
    path: "technological_development.algorithmic_efficiency_gain",
    section: "technological_development",
    field: "algorithmic_efficiency_gain",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.capabilityCurve", "trajectoryEngine.buildScenarioTrajectory"],
    note: "Raises capability curve ceiling, alignment lag, and flashpoint risk.",
  },
  {
    path: "technological_development.hardware_bottleneck",
    section: "technological_development",
    field: "hardware_bottleneck",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.capabilityCurve"],
    note: "Applies drag term (0 to 0.08) to the capability curve ceiling.",
  },

  // 03. ai_architecture
  {
    path: "ai_architecture.paradigm",
    section: "ai_architecture",
    field: "paradigm",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.dominantDriver"],
    note: "Appears in baseline dominant driver text; no numeric curve effect.",
  },
  {
    path: "ai_architecture.agentic_autonomy",
    section: "ai_architecture",
    field: "agentic_autonomy",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.causalLinks"],
    note: "Scales causal link display strength only; not used in trajectory curve formulas.",
  },
  {
    path: "ai_architecture.interpretability_level",
    section: "ai_architecture",
    field: "interpretability_level",
    impact: "inert",
    reads_in: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },

  // 04. economic_transformation
  {
    path: "economic_transformation.automation_displacement",
    section: "economic_transformation",
    field: "automation_displacement",
    impact: "inert",
    reads_in: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  {
    path: "economic_transformation.productivity_multiplier",
    section: "economic_transformation",
    field: "productivity_multiplier",
    impact: "inert",
    reads_in: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  {
    path: "economic_transformation.distribution_model",
    section: "economic_transformation",
    field: "distribution_model",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.inflectionEvents"],
    note: "Appears in stabilization equilibrium trigger description; no numeric curve effect.",
  },

  // 05. governance_regime
  {
    path: "governance_regime.regulatory_model",
    section: "governance_regime",
    field: "regulatory_model",
    impact: "regime_narrative",
    reads_in: [
      "parameterEngine.deriveRegimeTags",
      "trajectoryEngine.dominantDriver",
      "trajectoryEngine.inflectionEvents",
    ],
    note: "Triggers uncoordinated_regulatory_landscape tag (laissez_faire), uncertainty structuralRules flag, and narrative text; no direct numeric curve term (Morris effects arise indirectly via LAISSEZ_FAIRE_ENFORCEMENT_CAP clamping enforcement_capacity).",
  },
  {
    path: "governance_regime.enforcement_capacity",
    section: "governance_regime",
    field: "enforcement_capacity",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags"],
    note: "Drives governance_enforcement curve, capability-governance gap, and flashpoint_risk.",
  },
  {
    path: "governance_regime.international_coordination",
    section: "governance_regime",
    field: "international_coordination",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.inferTransitionRegime",
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
    ],
    note: "Scales governance multiplier, lag exponent, oscillatory regime, and regime tags.",
  },

  // 06. alignment_and_control
  {
    path: "alignment_and_control.alignment_maturity",
    section: "alignment_and_control",
    field: "alignment_maturity",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
      "simulationSweepEngine",
    ],
    note: "Drives alignment_maturity curve, alignment lag, flashpoint_risk, and regime tags.",
  },
  {
    path: "alignment_and_control.corrigibility",
    section: "alignment_and_control",
    field: "corrigibility",
    impact: "regime_narrative",
    reads_in: [
      "trajectoryEngine.dominantDriver",
      "trajectoryEngine.inflectionEvents",
      "simulationSweepEngine",
    ],
    note: "Sets corrigibility gate severity, uncertainty structuralRules flag, and dominant_corrigibility in sweeps; no direct numeric curve term (Morris effects arise indirectly via VERIFIED_CORRIGIBLE_DECEPTION_CAP clamping deception_risk).",
  },
  {
    path: "alignment_and_control.deception_risk",
    section: "alignment_and_control",
    field: "deception_risk",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
      "simulationSweepEngine",
    ],
    note: "Directly adds +0.18 * deception_risk * t^0.8 to flashpoint_risk and triggers regime tags.",
  },

  // 07. geopolitical_competition
  {
    path: "geopolitical_competition.race_intensity",
    section: "geopolitical_competition",
    field: "race_intensity",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.inferTransitionRegime",
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
    ],
    note: "Directly raises flashpoint_risk, switches oscillatory regime, and triggers race tag.",
  },
  {
    path: "geopolitical_competition.polarity",
    section: "geopolitical_competition",
    field: "polarity",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.inflectionEvents"],
    note: "Appears in governance stress trigger text; no numeric curve effect.",
  },
  {
    path: "geopolitical_competition.espionage_and_proliferation",
    section: "geopolitical_competition",
    field: "espionage_and_proliferation",
    impact: "inert",
    reads_in: ["parameterRules"],
    note: "Validated in cross-field rules/ontology; not read by trajectory curves or regime tags.",
  },

  // 08. human_ai_relationship
  {
    path: "human_ai_relationship.integration_mode",
    section: "human_ai_relationship",
    field: "integration_mode",
    impact: "regime_narrative",
    reads_in: [
      "trajectoryEngine.dominantDriver",
      "trajectoryEngine.inflectionEvents",
      "trajectoryEngine.causalLinks",
    ],
    note: "Sets stabilization driver prose and causal link polarity; no numeric curve effect.",
  },
  {
    path: "human_ai_relationship.human_agency_preservation",
    section: "human_ai_relationship",
    field: "human_agency_preservation",
    impact: "trajectory",
    reads_in: ["trajectoryEngine.buildScenarioTrajectory"],
    note: "Directly sets the human_agency trajectory curve endpoint.",
  },
  {
    path: "human_ai_relationship.societal_trust",
    section: "human_ai_relationship",
    field: "societal_trust",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.inflectionEvents"],
    note: "Quoted in stabilization equilibrium trigger text; no numeric curve effect.",
  },

  // 09. technological_concentration
  {
    path: "technological_concentration.market_structure",
    section: "technological_concentration",
    field: "market_structure",
    impact: "regime_narrative",
    reads_in: ["parameterEngine.deriveRegimeTags"],
    note: "Selects concentrated_compute_power vs diffused_capability_ecosystem regime tag.",
  },
  {
    path: "technological_concentration.open_source_viability",
    section: "technological_concentration",
    field: "open_source_viability",
    impact: "inert",
    reads_in: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  {
    path: "technological_concentration.frontier_actor_count",
    section: "technological_concentration",
    field: "frontier_actor_count",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.dominantDriver"],
    note: "Quoted in baseline dominant driver text; no numeric curve effect.",
  },

  // 10. asi_emergence
  {
    path: "asi_emergence.emergence_mode",
    section: "asi_emergence",
    field: "emergence_mode",
    impact: "regime_narrative",
    reads_in: ["trajectoryEngine.dominantDriver", "simulationSweepEngine"],
    note: "Quoted in inflection driver prose and sweep dominant_emergence_mode; no curve effect.",
  },
  {
    path: "asi_emergence.takeoff_speed",
    section: "asi_emergence",
    field: "takeoff_speed",
    impact: "trajectory",
    reads_in: [
      "trajectoryEngine.inferTransitionRegime",
      "trajectoryEngine.buildScenarioTrajectory",
      "parameterEngine.deriveRegimeTags",
      "simulationSweepEngine",
    ],
    note: "Drives discontinuous/s-curve regime, alignment lag penalty, and fast takeoff tag.",
  },
  {
    path: "asi_emergence.strategic_decisiveness",
    section: "asi_emergence",
    field: "strategic_decisiveness",
    impact: "inert",
    reads_in: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard prose; not read by trajectory curves or regime tags.",
  },
];

export const PARAMETER_IMPACT_MAP: Record<string, ParameterImpactEntry> = Object.fromEntries(
  PARAMETER_IMPACT_LIST.map((entry) => [entry.path, entry])
);

export function getParameterImpact(path: string): ParameterImpactClass {
  return PARAMETER_IMPACT_MAP[path]?.impact ?? "inert";
}
