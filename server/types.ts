export type GenerationMethod = "speculative" | "evidence_based" | "genetic" | "multi_asi";
export type ExperimentStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type ScenarioStatus = "draft" | "validated" | "rejected" | "archived";

export type AsiOriginType =
  | "engineered"
  | "emergent"
  | "hybrid_evolved"
  | "self_bootstrapped";

export type AsiSponsorType =
  | "company"
  | "state"
  | "consortium"
  | "open_collective"
  | "autonomous_entity";

export type AsiSubstrate =
  | "silicon_hyperscale"
  | "photonic_optical"
  | "neuromorphic"
  | "quantum_hybrid"
  | "biological_wetware"
  | "distributed_edge";

export type AsiArchitecture = ParameterConfig["ai_architecture"]["paradigm"];

export type AsiInstanceLineage =
  | "distinct_origin"
  | "forked_instance"
  | "specialized_shard"
  | "merged_composite";

export type AsiAlignmentPosture =
  | "verified_corrigible"
  | "conditionally_stable"
  | "fragile"
  | "unaligned"
  | "deceptive_compliant";

export type AsiStrategicObjective =
  | "scientific_discovery"
  | "compute_hegemony"
  | "treaty_verification"
  | "autonomous_survival"
  | "human_symbiosis"
  | "economic_dominance";

export type AsiInteractionType =
  | "alliance"
  | "treaty_verification"
  | "compute_rivalry"
  | "cognitive_trade"
  | "containment_guard"
  | "substrate_fork"
  | "adversarial_probe";

export type MultiAsiEcosystemRegime =
  | "cooperative_federation"
  | "competitive_deterrence"
  | "asymmetric_hegemony"
  | "cognitive_ecology"
  | "recursive_conflict";

export interface AsiInstanceSpec {
  id: string;
  codename: string;
  origin_type: AsiOriginType;
  sponsor_type: AsiSponsorType;
  sponsor_name: string;
  substrate: AsiSubstrate;
  architecture: AsiArchitecture;
  instance_lineage: AsiInstanceLineage;
  capability_share: number;
  autonomy_level: number;
  alignment_posture: AsiAlignmentPosture;
  strategic_objective: AsiStrategicObjective;
  emergence_year: number;
  source_scenario_id?: string | null;
  source_scenario_title?: string | null;
}

export interface AsiInteractionEdge {
  source_asi_id: string;
  target_asi_id: string;
  relation_type: AsiInteractionType;
  coupling_strength: number;
  trust_level: number;
  mechanism: string;
}

export interface MultiAsiEcosystemMetrics {
  asi_count: number;
  distinct_sponsors: number;
  distinct_substrates: number;
  distinct_architectures: number;
  engineered_count: number;
  emergent_count: number;
  forked_instance_count: number;
  power_asymmetry_hhi: number;
  coordination_stability: number;
  escalatory_flashpoint_risk: number;
  shared_governance_protocol:
    | "bilateral_compute_audit"
    | "cryptographic_treaty_mesh"
    | "unregulated_arms_race"
    | "hegemonic_containment"
    | "polycentric_commons";
}

export interface MultiAsiComposition {
  ecosystem_regime: MultiAsiEcosystemRegime;
  asi_instances: AsiInstanceSpec[];
  interaction_edges: AsiInteractionEdge[];
  ecosystem_metrics: MultiAsiEcosystemMetrics;
  source_scenario_ids: string[];
}

export interface ParameterConfig {
  ai_capability_progression: {
    pace: "gradual" | "steady" | "rapid" | "discontinuous";
    recursive_self_improvement_rate: number;
    horizon_years: number;
  };
  technological_development: {
    compute_scaling: "plateauing" | "linear" | "exponential" | "paradigm_shift";
    algorithmic_efficiency_gain: number;
    hardware_bottleneck: "none" | "energy" | "semiconductor_supply" | "memory_bandwidth";
  };
  ai_architecture: {
    paradigm:
      | "scaled_transformers"
      | "neuro_symbolic"
      | "world_model_agents"
      | "hybrid_collective"
      | "novel_non_transformer";
    agentic_autonomy: number;
    interpretability_level: number;
  };
  economic_transformation: {
    automation_displacement: number;
    productivity_multiplier: number;
    distribution_model:
      | "market_concentrated"
      | "universal_basic_income"
      | "public_compute_dividends"
      | "post_scarcity_commons";
  };
  governance_regime: {
    regulatory_model:
      | "laissez_faire"
      | "industry_self_regulation"
      | "national_licensing"
      | "international_treaty"
      | "compute_cap_regime";
    enforcement_capacity: number;
    international_coordination:
      | "fragmented"
      | "bilateral"
      | "multilateral_partial"
      | "global_consensus";
  };
  alignment_and_control: {
    alignment_maturity: number;
    corrigibility:
      | "verified_corrigible"
      | "conditionally_stable"
      | "fragile"
      | "unaligned";
    deception_risk: number;
  };
  geopolitical_competition: {
    race_intensity: number;
    polarity: "unipolar" | "bipolar" | "multipolar" | "non_state_dominated";
    espionage_and_proliferation:
      | "contained"
      | "moderate_leakage"
      | "open_weights_diffusion"
      | "uncontrolled";
  };
  human_ai_relationship: {
    integration_mode:
      | "tool_assistance"
      | "cognitive_augmentation"
      | "delegated_governance"
      | "marginalization"
      | "symbiotic_coevolution";
    human_agency_preservation: number;
    societal_trust: number;
  };
  technological_concentration: {
    market_structure:
      | "monopoly"
      | "oligopoly"
      | "competitive_ecosystem"
      | "decentralized_mesh";
    open_source_viability: number;
    frontier_actor_count: number;
  };
  asi_emergence: {
    emergence_mode:
      | "single_system_breakout"
      | "distributed_collective_intelligence"
      | "institutional_cyborg_network"
      | "constrained_oracle_architecture";
    takeoff_speed: "soft_multi_decade" | "moderate_years" | "hard_months" | "acute_days";
    strategic_decisiveness: number;
  };
}

export interface ScenarioSpecification {
  parameter_set_id: string | null;
  generation_method: GenerationMethod;
  random_seed: number | null;
  target_horizon_years: number;
  emergence_profile: {
    mode: string;
    takeoff_speed: string;
    capability_pace: string;
    strategic_decisiveness: number;
  };
  regime_tags: string[];
  dimensions: ParameterConfig;
  prompt_context: string;
}

export interface ScenarioPayload {
  title: string;
  executive_summary: string;
  target_horizon_years: number;
  emergence_profile: {
    mode: string;
    takeoff_speed: string;
    capability_pace: string;
    strategic_decisiveness: number;
  };
  narrative_arcs: {
    catalyst: string;
    acceleration: string;
    inflection_point: string;
    stabilization: string;
  };
  implications: {
    economic: string;
    geopolitical: string;
    societal: string;
    alignment: string;
  };
  wildcards: string[];
  regime_tags: string[];
}

export interface ValidationIssue {
  code: string;
  message: string;
  path: string | null;
  severity: "error" | "warning";
}

export interface ValidatorResult {
  stage: "structural" | "semantic" | "consistency";
  validator_name: string;
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  duration_seconds: number;
}

export interface ValidationReport {
  iteration: number;
  passed: boolean;
  results: ValidatorResult[];
  correction: Record<string, unknown> | null;
}

export interface ValidationRecord {
  id: string;
  scenario_id: string;
  validation_stage: string;
  validator_name: string;
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  correction_iteration: number;
  execution_metadata: Record<string, unknown>;
  created_at: string;
}

export interface SignalRecord {
  id: string;
  title: string;
  description: string | null;
  source_name: string;
  source_url: string | null;
  publication_date: string | null;
  collection_date: string;
  signal_type: string;
  classification: string;
  relevance_score: number;
  confidence_score: number;
  content: string;
  metadata: Record<string, unknown>;
  content_hash: string;
  created_at: string;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  description: string | null;
  generation_method: GenerationMethod;
  status: ExperimentStatus;
  configuration: Record<string, unknown>;
  random_seed: number | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ParameterSetRecord {
  id: string;
  experiment_id: string;
  generation_method: GenerationMethod;
  parameters: ParameterConfig;
  generation_metadata: Record<string, unknown>;
  random_seed: number | null;
  created_at: string;
}

export interface ParameterSetSignalLink {
  parameter_set_id: string;
  signal_id: string;
  influence_description: string;
  influence_weight: number;
}

export interface ScenarioSignalLink {
  scenario_id: string;
  signal_id: string;
  relationship_description: string;
}

export interface ScenarioRecord {
  id: string;
  experiment_id: string;
  parameter_set_id: string;
  title: string;
  summary: string;
  narrative: string;
  structured_data: ParameterConfig;
  assembled_data: {
    scenario: ScenarioPayload;
    provenance: Record<string, unknown>;
    correction_attempts: number;
    validation: Record<string, unknown>;
  };
  generation_method: GenerationMethod;
  model_name: string;
  model_version: string;
  prompt_version: string;
  schema_version: string;
  random_seed: number | null;
  parent_scenario_ids: string[];
  status: ScenarioStatus;
  created_at: string;
  updated_at: string;
  validated_at: string | null;
}

export interface QuantitativeObservation {
  id: string;
  indicator_id: string;
  observed_date: string;
  value: number;
  unit: string;
  source_name: string;
  source_url: string | null;
  note: string | null;
  created_at: string;
}

export type ScorecardStatus = "open" | "resolved_yes" | "resolved_no" | "ambiguous";

export interface ForesightScorecard {
  id: string;
  question: string;
  domain: string;
  issued_date: string;
  target_date: string;
  forecast_prob: number;
  status: ScorecardStatus;
  resolution_note: string | null;
  brier_score: number | null;
  created_at: string;
  updated_at: string;
}

export interface CohortTierSummary {
  label: string;
  methods: GenerationMethod[];
  count: number;
  n_eff: number;
  diversity_ratio: number;
  avg_horizon: number;
  avg_alignment_maturity: number;
  avg_deception_risk: number;
  avg_decisiveness: number;
  avg_autonomy: number;
  avg_productivity: number;
}

export interface CentralVsFrontierSummary {
  central_tendency: CohortTierSummary;
  stress_test_frontier: CohortTierSummary;
  genetic_frontier: CohortTierSummary;
  multi_asi_frontier: CohortTierSummary;
  selection_disclosure: string;
}

export interface ExternalValiditySummary {
  total_questions: number;
  open_count: number;
  resolved_count: number;
  ambiguous_count: number;
  mean_brier_score: number | null;
  calibration_status: "insufficient_data" | "preliminary" | "active";
  note: string;
  scorecards: ForesightScorecard[];
}

