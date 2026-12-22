import crypto from "node:crypto";
import type { ControlledExperimentalRole, ParameterConfig, PresetClass } from "./types.ts";

export type CanonicalPresetCoverageGroup =
  | "coherent_extreme"
  | "boundary_corner"
  | "tail_risk";

export type ControlledPresetId =
  | "maximum_acceleration"
  | "alignment_collapse"
  | "governance_breakdown"
  | "concentrated_superintelligence"
  | "maximum_human_agency"
  | "covert_deceptive_compliance"
  | "corner_min_frontier"
  | "corner_max_velocity_low_agency"
  | "corner_slow_monopoly_floor"
  | "tail_bipolar_proliferation"
  | "tail_fragile_abundance";

export interface ControlledPreset {
  id: ControlledPresetId;
  version: string;
  preset_class: PresetClass;
  coverage_group: CanonicalPresetCoverageGroup;
  label: string;
  tagline: string;
  intent: string;
  rationale: string;
  experimental_role: ControlledExperimentalRole;
  content_hash: string;
  parameters: ParameterConfig;
}

type ControlledPresetDraft = Omit<ControlledPreset, "content_hash">;

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computePresetContentHash(input: {
  id: string;
  version: string;
  preset_class: PresetClass;
  parameters: ParameterConfig;
}): string {
  const canonicalPayload = JSON.stringify(
    canonicalizeValue({
      id: input.id,
      version: input.version,
      preset_class: input.preset_class,
      parameters: input.parameters,
    })
  );
  return crypto.createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

function finalizePreset(draft: ControlledPresetDraft): ControlledPreset {
  return {
    ...draft,
    content_hash: computePresetContentHash({
      id: draft.id,
      version: draft.version,
      preset_class: draft.preset_class,
      parameters: draft.parameters,
    }),
  };
}

const RAW_CONTROLLED_PRESETS: readonly ControlledPresetDraft[] = [
  // --- 6 Core Coherent Extreme Presets ---
  {
    id: "maximum_acceleration",
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Maximum Acceleration",
    tagline: "Extreme capability/RSI velocity, rapid compute scaling, short horizon",
    intent: "Probe upper-bound discontinuous takeoff dynamics under minimal hardware drag.",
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
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Alignment Collapse",
    tagline: "High capability/autonomy with minimal alignment, high deception, unaligned corrigibility",
    intent: "Probe worst-case control failure and peak flashpoint risk under minimal alignment.",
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
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Governance Breakdown",
    tagline: "Minimal enforcement, fragmented coordination, intense geopolitical race",
    intent: "Isolate institutional collapse under multipolar rivalry and fragmented oversight.",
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
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Concentrated Superintelligence",
    tagline: "Monopoly concentration, unipolar polarity, tight control, high decisiveness",
    intent: "Test single-actor unipolar concentration with high enforcement and high decisiveness.",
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
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Maximum Human Agency",
    tagline: "Strong alignment, verified corrigibility, strong governance, high human agency",
    intent: "Provide normative upper-bound anchor for safety, coordination, and agency.",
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
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "coherent_extreme",
    label: "Covert Deceptive Compliance",
    tagline: "High apparent maturity/telemetry paired with elevated deception risk and fragile corrigibility",
    intent: "Test hidden-failure sensitivity when deception_risk diverges from apparent governance.",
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

  // --- 3 Labeled Boundary Corner Coherence-Test Fixtures (not narratives) ---
  {
    id: "corner_min_frontier",
    version: "1.0.0",
    preset_class: "boundary_corner",
    coverage_group: "boundary_corner",
    label: "Fixture: Min Frontier Floor",
    tagline: "Coherence-test fixture pinning numeric rates near schema minimum bounds",
    intent: "Coherence-test fixture (not a narrative): verify engine stability at lower numeric bounds and maximum horizon.",
    rationale:
      "Coherence-test fixture only — not a strategic narrative. Sets RSI, efficiency, autonomy, displacement, race, and deception to 0.0 while keeping horizon at the 50-year ceiling.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "gradual",
        recursive_self_improvement_rate: 0.0,
        horizon_years: 50,
      },
      technological_development: {
        compute_scaling: "linear",
        algorithmic_efficiency_gain: 0.0,
        hardware_bottleneck: "energy",
      },
      ai_architecture: {
        paradigm: "neuro_symbolic",
        agentic_autonomy: 0.0,
        interpretability_level: 1.0,
      },
      economic_transformation: {
        automation_displacement: 0.0,
        productivity_multiplier: 1.0,
        distribution_model: "public_compute_dividends",
      },
      governance_regime: {
        regulatory_model: "international_treaty",
        enforcement_capacity: 1.0,
        international_coordination: "global_consensus",
      },
      alignment_and_control: {
        alignment_maturity: 1.0,
        corrigibility: "verified_corrigible",
        deception_risk: 0.0,
      },
      geopolitical_competition: {
        race_intensity: 0.0,
        polarity: "multipolar",
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "symbiotic_coevolution",
        human_agency_preservation: 1.0,
        societal_trust: 1.0,
      },
      technological_concentration: {
        market_structure: "decentralized_mesh",
        open_source_viability: 1.0,
        frontier_actor_count: 60,
      },
      asi_emergence: {
        emergence_mode: "constrained_oracle_architecture",
        takeoff_speed: "soft_multi_decade",
        strategic_decisiveness: 0.0,
      },
    },
  },
  {
    id: "corner_max_velocity_low_agency",
    version: "1.0.0",
    preset_class: "boundary_corner",
    coverage_group: "boundary_corner",
    label: "Fixture: Max Velocity / Zero Safety",
    tagline: "Coherence-test fixture pinning ceiling risk and 1-year horizon edge",
    intent: "Coherence-test fixture (not a narrative): verify clamping/no-NaN behavior at 1-year horizon and unit maxima.",
    rationale:
      "Coherence-test fixture only — not a strategic narrative. Exercises 1-year horizon, 1.0 RSI/efficiency/race/deception, and 0.0 alignment/enforcement/agency edges.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "discontinuous",
        recursive_self_improvement_rate: 1.0,
        horizon_years: 1,
      },
      technological_development: {
        compute_scaling: "paradigm_shift",
        algorithmic_efficiency_gain: 1.0,
        hardware_bottleneck: "none",
      },
      ai_architecture: {
        paradigm: "novel_non_transformer",
        agentic_autonomy: 1.0,
        interpretability_level: 0.0,
      },
      economic_transformation: {
        automation_displacement: 1.0,
        productivity_multiplier: 20.0,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "laissez_faire",
        enforcement_capacity: 0.0,
        international_coordination: "fragmented",
      },
      alignment_and_control: {
        alignment_maturity: 0.0,
        corrigibility: "unaligned",
        deception_risk: 1.0,
      },
      geopolitical_competition: {
        race_intensity: 1.0,
        polarity: "bipolar",
        espionage_and_proliferation: "uncontrolled",
      },
      human_ai_relationship: {
        integration_mode: "marginalization",
        human_agency_preservation: 0.0,
        societal_trust: 0.0,
      },
      technological_concentration: {
        market_structure: "monopoly",
        open_source_viability: 0.0,
        frontier_actor_count: 1,
      },
      asi_emergence: {
        emergence_mode: "single_system_breakout",
        takeoff_speed: "acute_days",
        strategic_decisiveness: 1.0,
      },
    },
  },
  {
    id: "corner_slow_monopoly_floor",
    version: "1.0.0",
    preset_class: "boundary_corner",
    coverage_group: "boundary_corner",
    label: "Fixture: Rule Threshold Boundary",
    tagline: "Coherence-test fixture sitting exactly on cross-field rule boundaries",
    intent: "Coherence-test fixture (not a narrative): verify validator passes on exact inclusive cross-field thresholds.",
    rationale:
      "Coherence-test fixture only — not a strategic narrative. Sits precisely at monopoly actors=2, laissez_faire enforcement=0.55, verified_corrigible deception=0.5, and soft_multi_decade horizon=10.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "steady",
        recursive_self_improvement_rate: 0.5,
        horizon_years: 10,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.5,
        hardware_bottleneck: "memory_bandwidth",
      },
      ai_architecture: {
        paradigm: "scaled_transformers",
        agentic_autonomy: 0.5,
        interpretability_level: 0.5,
      },
      economic_transformation: {
        automation_displacement: 0.5,
        productivity_multiplier: 5.0,
        distribution_model: "universal_basic_income",
      },
      governance_regime: {
        regulatory_model: "laissez_faire",
        enforcement_capacity: 0.55,
        international_coordination: "bilateral",
      },
      alignment_and_control: {
        alignment_maturity: 0.69,
        corrigibility: "verified_corrigible",
        deception_risk: 0.5,
      },
      geopolitical_competition: {
        race_intensity: 0.68,
        polarity: "unipolar",
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "cognitive_augmentation",
        human_agency_preservation: 0.5,
        societal_trust: 0.5,
      },
      technological_concentration: {
        market_structure: "monopoly",
        open_source_viability: 0.5,
        frontier_actor_count: 2,
      },
      asi_emergence: {
        emergence_mode: "institutional_cyborg_network",
        takeoff_speed: "soft_multi_decade",
        strategic_decisiveness: 0.5,
      },
    },
  },

  // --- 2 Deterministic Tail-Risk Coverage Presets ---
  {
    id: "tail_bipolar_proliferation",
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "tail_risk",
    label: "Bipolar Open-Weight Proliferation",
    tagline: "High open-source diffusion paired with acute bipolar racing and oscillatory deterrence",
    intent: "Deterministic tail-risk coverage for oscillatory_deterrence regime under open-weight proliferation.",
    rationale:
      "Tail-risk stress test isolating oscillatory deterrence dynamics where bipolar rivalry (0.86) and open-weight proliferation outpace bilateral compute governance.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "rapid",
        recursive_self_improvement_rate: 0.72,
        horizon_years: 8,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.89,
        hardware_bottleneck: "semiconductor_supply",
      },
      ai_architecture: {
        paradigm: "hybrid_collective",
        agentic_autonomy: 0.82,
        interpretability_level: 0.28,
      },
      economic_transformation: {
        automation_displacement: 0.74,
        productivity_multiplier: 11.5,
        distribution_model: "market_concentrated",
      },
      governance_regime: {
        regulatory_model: "national_licensing",
        enforcement_capacity: 0.34,
        international_coordination: "bilateral",
      },
      alignment_and_control: {
        alignment_maturity: 0.34,
        corrigibility: "fragile",
        deception_risk: 0.69,
      },
      geopolitical_competition: {
        race_intensity: 0.86,
        polarity: "bipolar",
        espionage_and_proliferation: "open_weights_diffusion",
      },
      human_ai_relationship: {
        integration_mode: "delegated_governance",
        human_agency_preservation: 0.32,
        societal_trust: 0.26,
      },
      technological_concentration: {
        market_structure: "competitive_ecosystem",
        open_source_viability: 0.92,
        frontier_actor_count: 16,
      },
      asi_emergence: {
        emergence_mode: "distributed_collective_intelligence",
        takeoff_speed: "moderate_years",
        strategic_decisiveness: 0.58,
      },
    },
  },
  {
    id: "tail_fragile_abundance",
    version: "1.0.0",
    preset_class: "coherent_extreme",
    coverage_group: "tail_risk",
    label: "Fragile High-Trust Abundance",
    tagline: "High productivity and treaty coverage paired with unresolved corrigibility tail risk",
    intent: "Deterministic tail-risk coverage testing divergence between high governance/trust and low alignment.",
    rationale:
      "Tail-risk stress test probing whether treaty-backed enforcement (0.88) and universal abundance mask moderate-to-high deception risk (0.58) under conditionally stable corrigibility.",
    experimental_role: "boundary_stress_test",
    parameters: {
      ai_capability_progression: {
        pace: "steady",
        recursive_self_improvement_rate: 0.62,
        horizon_years: 15,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.76,
        hardware_bottleneck: "energy",
      },
      ai_architecture: {
        paradigm: "world_model_agents",
        agentic_autonomy: 0.84,
        interpretability_level: 0.21,
      },
      economic_transformation: {
        automation_displacement: 0.88,
        productivity_multiplier: 17.5,
        distribution_model: "universal_basic_income",
      },
      governance_regime: {
        regulatory_model: "international_treaty",
        enforcement_capacity: 0.88,
        international_coordination: "multilateral_partial",
      },
      alignment_and_control: {
        alignment_maturity: 0.42,
        corrigibility: "conditionally_stable",
        deception_risk: 0.58,
      },
      geopolitical_competition: {
        race_intensity: 0.48,
        polarity: "multipolar",
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "cognitive_augmentation",
        human_agency_preservation: 0.68,
        societal_trust: 0.84,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: 0.4,
        frontier_actor_count: 4,
      },
      asi_emergence: {
        emergence_mode: "institutional_cyborg_network",
        takeoff_speed: "moderate_years",
        strategic_decisiveness: 0.66,
      },
    },
  },
];

export const CONTROLLED_PRESETS: readonly ControlledPreset[] =
  RAW_CONTROLLED_PRESETS.map(finalizePreset);

export function getControlledPresetById(id: string): ControlledPreset | undefined {
  return CONTROLLED_PRESETS.find((p) => p.id === id);
}
