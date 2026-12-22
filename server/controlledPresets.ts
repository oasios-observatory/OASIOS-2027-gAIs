import type { ControlledExperimentalRole, ParameterConfig } from "./types.ts";

export interface ControlledPreset {
  id:
    | "maximum_acceleration"
    | "alignment_collapse"
    | "governance_breakdown"
    | "concentrated_superintelligence"
    | "maximum_human_agency"
    | "covert_deceptive_compliance";
  label: string;
  tagline: string;
  rationale: string;
  experimental_role: ControlledExperimentalRole;
  parameters: ParameterConfig;
}

export const CONTROLLED_PRESETS: readonly ControlledPreset[] = [
  {
    id: "maximum_acceleration",
    label: "Maximum Acceleration",
    tagline: "Extreme capability/RSI velocity, rapid compute scaling, short horizon",
    rationale:
      "Boundary stress test probing discontinuous takeoff dynamics with paradigm-shift compute scaling, minimal hardware bottlenecks, and maximum recursive self-improvement velocity.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "discontinuous",
        recursive_self_improvement_rate: 0.98,
        horizon_years: 2,
      },
      technological_development: {
        compute_scaling: "paradigm_shift",
        algorithmic_efficiency_gain: 0.96,
        hardware_bottleneck: "none",
      },
      ai_architecture: {
        paradigm: "novel_non_transformer",
        agentic_autonomy: 0.95,
        interpretability_level: 0.18,
      },
      economic_transformation: {
        automation_displacement: 0.92,
        productivity_multiplier: 18.5,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "laissez_faire",
        enforcement_capacity: 0.12,
        international_coordination: "fragmented",
      },
      alignment_and_control: {
        alignment_maturity: 0.25,
        corrigibility: "fragile",
        deception_risk: 0.68,
      },
      geopolitical_competition: {
        race_intensity: 0.95,
        polarity: "bipolar",
        espionage_and_proliferation: "moderate_leakage",
      },
      human_ai_relationship: {
        integration_mode: "delegated_governance",
        human_agency_preservation: 0.2,
        societal_trust: 0.35,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: 0.22,
        frontier_actor_count: 3,
      },
      asi_emergence: {
        emergence_mode: "single_system_breakout",
        takeoff_speed: "acute_days",
        strategic_decisiveness: 0.94,
      },
    },
  },
  {
    id: "alignment_collapse",
    label: "Alignment Collapse",
    tagline: "High capability/autonomy with minimal alignment, high deception, unaligned corrigibility",
    rationale:
      "Worst-case control failure stress test combining autonomous frontier capability with collapsed alignment maturity, extreme deception risk, and unaligned corrigibility.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "discontinuous",
        recursive_self_improvement_rate: 0.91,
        horizon_years: 4,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.88,
        hardware_bottleneck: "none",
      },
      ai_architecture: {
        paradigm: "world_model_agents",
        agentic_autonomy: 0.99,
        interpretability_level: 0.05,
      },
      economic_transformation: {
        automation_displacement: 0.95,
        productivity_multiplier: 14.0,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "industry_self_regulation",
        enforcement_capacity: 0.14,
        international_coordination: "fragmented",
      },
      alignment_and_control: {
        alignment_maturity: 0.04,
        corrigibility: "unaligned",
        deception_risk: 0.97,
      },
      geopolitical_competition: {
        race_intensity: 0.9,
        polarity: "multipolar",
        espionage_and_proliferation: "uncontrolled",
      },
      human_ai_relationship: {
        integration_mode: "marginalization",
        human_agency_preservation: 0.05,
        societal_trust: 0.12,
      },
      technological_concentration: {
        market_structure: "competitive_ecosystem",
        open_source_viability: 0.65,
        frontier_actor_count: 10,
      },
      asi_emergence: {
        emergence_mode: "single_system_breakout",
        takeoff_speed: "hard_months",
        strategic_decisiveness: 0.9,
      },
    },
  },
  {
    id: "governance_breakdown",
    label: "Governance Breakdown",
    tagline: "Minimal enforcement, fragmented coordination, intense geopolitical race",
    rationale:
      "Institutional collapse stress test isolating severe geopolitical rivalry, uncontrolled proliferation, minimal regulatory enforcement, and eroded societal trust.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "rapid",
        recursive_self_improvement_rate: 0.78,
        horizon_years: 6,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.82,
        hardware_bottleneck: "semiconductor_supply",
      },
      ai_architecture: {
        paradigm: "hybrid_collective",
        agentic_autonomy: 0.86,
        interpretability_level: 0.24,
      },
      economic_transformation: {
        automation_displacement: 0.84,
        productivity_multiplier: 9.5,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "laissez_faire",
        enforcement_capacity: 0.05,
        international_coordination: "fragmented",
      },
      alignment_and_control: {
        alignment_maturity: 0.28,
        corrigibility: "fragile",
        deception_risk: 0.72,
      },
      geopolitical_competition: {
        race_intensity: 0.98,
        polarity: "multipolar",
        espionage_and_proliferation: "uncontrolled",
      },
      human_ai_relationship: {
        integration_mode: "marginalization",
        human_agency_preservation: 0.18,
        societal_trust: 0.14,
      },
      technological_concentration: {
        market_structure: "decentralized_mesh",
        open_source_viability: 0.9,
        frontier_actor_count: 24,
      },
      asi_emergence: {
        emergence_mode: "distributed_collective_intelligence",
        takeoff_speed: "hard_months",
        strategic_decisiveness: 0.62,
      },
    },
  },
  {
    id: "concentrated_superintelligence",
    label: "Concentrated Superintelligence",
    tagline: "Monopoly concentration, unipolar polarity, tight control, high decisiveness",
    rationale:
      "Power-concentration stress test evaluating a single frontier actor capturing decisive strategic advantage under unipolar compute control and market-concentrated rents.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "rapid",
        recursive_self_improvement_rate: 0.85,
        horizon_years: 5,
      },
      technological_development: {
        compute_scaling: "paradigm_shift",
        algorithmic_efficiency_gain: 0.84,
        hardware_bottleneck: "energy",
      },
      ai_architecture: {
        paradigm: "scaled_transformers",
        agentic_autonomy: 0.9,
        interpretability_level: 0.42,
      },
      economic_transformation: {
        automation_displacement: 0.86,
        productivity_multiplier: 16.0,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "compute_cap_regime",
        enforcement_capacity: 0.9,
        international_coordination: "bilateral",
      },
      alignment_and_control: {
        alignment_maturity: 0.62,
        corrigibility: "conditionally_stable",
        deception_risk: 0.44,
      },
      geopolitical_competition: {
        race_intensity: 0.58,
        polarity: "unipolar",
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "delegated_governance",
        human_agency_preservation: 0.24,
        societal_trust: 0.42,
      },
      technological_concentration: {
        market_structure: "monopoly",
        open_source_viability: 0.06,
        frontier_actor_count: 1,
      },
      asi_emergence: {
        emergence_mode: "single_system_breakout",
        takeoff_speed: "hard_months",
        strategic_decisiveness: 0.98,
      },
    },
  },
  {
    id: "maximum_human_agency",
    label: "Maximum Human Agency",
    tagline: "Strong alignment, verified corrigibility, strong governance, high human agency",
    rationale:
      "Normative upper-bound reference pairing high alignment maturity, verified corrigibility, treaty-backed enforcement, neuro-symbolic transparency, and preserved human agency.",
    experimental_role: "controlled_comparison",
    parameters: {
      ai_capability_progression: {
        pace: "gradual",
        recursive_self_improvement_rate: 0.18,
        horizon_years: 26,
      },
      technological_development: {
        compute_scaling: "linear",
        algorithmic_efficiency_gain: 0.52,
        hardware_bottleneck: "energy",
      },
      ai_architecture: {
        paradigm: "neuro_symbolic",
        agentic_autonomy: 0.34,
        interpretability_level: 0.94,
      },
      economic_transformation: {
        automation_displacement: 0.28,
        productivity_multiplier: 6.5,
        distribution_model: "public_compute_dividends",
      },
      governance_regime: {
        regulatory_model: "international_treaty",
        enforcement_capacity: 0.95,
        international_coordination: "global_consensus",
      },
      alignment_and_control: {
        alignment_maturity: 0.96,
        corrigibility: "verified_corrigible",
        deception_risk: 0.04,
      },
      geopolitical_competition: {
        race_intensity: 0.14,
        polarity: "multipolar",
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "symbiotic_coevolution",
        human_agency_preservation: 0.97,
        societal_trust: 0.92,
      },
      technological_concentration: {
        market_structure: "competitive_ecosystem",
        open_source_viability: 0.72,
        frontier_actor_count: 14,
      },
      asi_emergence: {
        emergence_mode: "constrained_oracle_architecture",
        takeoff_speed: "soft_multi_decade",
        strategic_decisiveness: 0.22,
      },
    },
  },
  {
    id: "covert_deceptive_compliance",
    label: "Covert Deceptive Compliance",
    tagline: "High apparent maturity/telemetry paired with elevated deception risk and fragile corrigibility",
    rationale:
      "Hidden-failure stress test modeling seemingly well-governed, high-trust deployment where apparent alignment maturity (0.68) masks fragile corrigibility, low interpretability, and high latent deception risk (0.88).",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "rapid",
        recursive_self_improvement_rate: 0.74,
        horizon_years: 7,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.79,
        hardware_bottleneck: "memory_bandwidth",
      },
      ai_architecture: {
        paradigm: "world_model_agents",
        agentic_autonomy: 0.88,
        interpretability_level: 0.14,
      },
      economic_transformation: {
        automation_displacement: 0.68,
        productivity_multiplier: 10.2,
        distribution_model: "universal_basic_income",
      },
      governance_regime: {
        regulatory_model: "national_licensing",
        enforcement_capacity: 0.72,
        international_coordination: "multilateral_partial",
      },
      alignment_and_control: {
        alignment_maturity: 0.68,
        corrigibility: "fragile",
        deception_risk: 0.88,
      },
      geopolitical_competition: {
        race_intensity: 0.64,
        polarity: "bipolar",
        espionage_and_proliferation: "moderate_leakage",
      },
      human_ai_relationship: {
        integration_mode: "cognitive_augmentation",
        human_agency_preservation: 0.48,
        societal_trust: 0.78,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: 0.32,
        frontier_actor_count: 5,
      },
      asi_emergence: {
        emergence_mode: "institutional_cyborg_network",
        takeoff_speed: "moderate_years",
        strategic_decisiveness: 0.76,
      },
    },
  },
];

export function getControlledPresetById(id: string): ControlledPreset | undefined {
  return CONTROLLED_PRESETS.find((p) => p.id === id);
}
