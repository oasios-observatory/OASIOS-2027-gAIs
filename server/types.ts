export type GenerationMethod = "speculative" | "evidence_based" | "genetic" | "multi_asi" | "controlled";

export type ControlledConfigurationMode =
  | "manual"
  | "extreme_preset"
  | "interpolation_sweep";

export type ControlledExperimentalRole =
  | "boundary_stress_test"
  | "controlled_comparison"
  | "interpolation_point";

export type PresetClass = "coherent_extreme" | "boundary_corner";

export type ParameterImpactClass = "trajectory" | "regime_narrative" | "inert";

export interface ParameterImpactEntry {
  path: string;
  section: string;
  field: string;
  impact: ParameterImpactClass;
  reads_in: string[];
  note: string;
}

export interface ParameterDiffRecord {
  path: string;
  before: unknown;
  after: unknown;
}

export interface ControlledInterpolationMeta {
  anchor_a_id: string;
  anchor_b_id: string;
  step_index: number;
  steps_total: number;
  t: number;
}

export interface ControlledGenerationMetadata {
  configuration_mode: ControlledConfigurationMode;
  preset_id: string | null;
  preset_version?: string | null;
  preset_class?: PresetClass | null;
  preset_content_hash?: string | null;
  parameter_source: "researcher_defined";
  parameters_locked: boolean;
  experimental_role: ControlledExperimentalRole;
  cloned_from_scenario_id: string | null;
  interpolation?: ControlledInterpolationMeta | null;
  auto_repaired: boolean;
  repaired_rules: string[];
  requested_parameters?: ParameterConfig;
  applied_parameters?: ParameterConfig;
  repair_diff?: ParameterDiffRecord[];
  rule_warnings?: Array<{
    code: string;
    message: string;
    path: string;
    severity: "hard" | "soft" | "hypothesis";
  }>;
}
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
    mode: ParameterConfig["asi_emergence"]["emergence_mode"];
    takeoff_speed: ParameterConfig["asi_emergence"]["takeoff_speed"];
    capability_pace: ParameterConfig["ai_capability_progression"]["pace"];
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
    mode: ParameterConfig["asi_emergence"]["emergence_mode"];
    takeoff_speed: ParameterConfig["asi_emergence"]["takeoff_speed"];
    capability_pace: ParameterConfig["ai_capability_progression"]["pace"];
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

export type RepairSource = "llm_reprompt" | "template_padding";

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

export type EvidencePolarity = "positive" | "negative" | "neutral";

export interface DimensionDirectionAnnotation {
  dimension: string;
  section: keyof ParameterConfig;
  direction: EvidencePolarity;
  strength: number;
  rationale: string;
  matched_cues: string[];
}

export interface SignalDirectionProfile {
  overall_polarity: EvidencePolarity;
  rationale: string;
  dimensions: Record<string, DimensionDirectionAnnotation>;
  extracted_at_version: string;
}

export interface AnchorSignalMetadata {
  signal_id: string;
  title: string;
  classification: string;
  source_name: string;
  influence_weight: number;
  overall_polarity: EvidencePolarity;
  direction_rationale: string;
  dimension_directions: Array<{
    dimension: string;
    section: keyof ParameterConfig;
    direction: EvidencePolarity;
    strength: number;
    rationale: string;
  }>;
}

export interface SignalReprocessRevision {
  revision: number;
  reprocessed_at: string;
  previous_classification: string;
  classification: string;
  classifications: string[];
  relevance_score: number;
  confidence_score: number;
  reason: string;
}

export interface SignalEventCluster {
  event_cluster_id: string;
  canonical_title: string;
  canonical_identifiers: string[];
  signal_ids: string[];
  signal_count: number;
  source_names: string[];
  independence_groups: string[];
  source_multiplicity: number;
  independent_source_multiplicity: number;
  representative_signal_id: string;
  primary_classification: string;
  max_relevance: number;
}

export interface EventClusteringSummary {
  raw_signal_count: number;
  unique_event_count: number;
  syndicated_event_count: number;
  mean_source_multiplicity: number;
  max_source_multiplicity: number;
  dedup_compression_ratio: number;
  clusters: SignalEventCluster[];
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
  original_classification?: string;
  original_relevance_score?: number;
  reprocess_revision?: number;
  classification_revisions?: SignalReprocessRevision[];
  classifications?: string[];
  domain_scores?: Record<string, number>;
  relevance_score: number;
  confidence_score: number;
  content: string;
  data_origin?: "verified_external" | "illustrative_seed";
  direction_status?: "human_confirmed" | "auto_unverified";
  direction_profile?: SignalDirectionProfile;
  canonical_identifiers?: string[];
  research_question_ids?: string[];
  ontology_status?: "mapped" | "quarantined";
  event_cluster_id?: string;
  corroborating_sources?: string[];
  source_multiplicity?: number;
  metadata: Record<string, unknown>;
  content_hash: string;
  created_at: string;
}

export type PublicationState = "cleared" | "flagged" | "blocked";

export interface DiagnosticGateReason {
  code: string;
  metric:
    | "evidence_n_eff"
    | "cohort_n_eff"
    | "top1_provenance_capture_pct"
    | "semantic_warnings_validated"
    | "semantic_warnings_per_scenario"
    | "unrelated_boilerplate_rate_pct" | "duplicate_pairs" | "boilerplate_rate_pct"
    | "unverified_source_share_pct"
    | "batch_sample_size"
    | "rejected_scenarios";
  severity: "blocking" | "advisory";
  reason_class?: "sample_size_only" | "quality" | "governance";
  observed: number;
  threshold: number;
  operator: "<" | ">";
  message: string;
}

export interface BoilerplateMethodBreakdown {
  total_scenarios: number;
  boilerplate_scenarios: number;
  boilerplate_rate_pct: number;
  template_padded_scenarios: number;
  prose_collision_scenarios: number;
  wildcard_collision_scenarios: number;
  validation_flagged_scenarios: number;
}

export interface BoilerplatePairBreakdown {
  total_colliding_pairs: number;
  parent_child_pairs: number;
  sibling_pairs: number;
  unrelated_pairs: number;
  same_experiment_pairs: number;
  cross_experiment_pairs: number;
  prose_only_pairs: number;
  wildcard_only_pairs: number;
  both_prose_and_wildcard_pairs: number;
  template_overlap_pairs?: number;
}

export interface BoilerplateBreakdown {
  by_method: Record<GenerationMethod, BoilerplateMethodBreakdown>;
  pairs: BoilerplatePairBreakdown;
  template_padded_scenarios: number;
  template_padded_in_boilerplate: number;
  unrelated_boilerplate_scenarios: number;
  template_overlap_scenarios?: number;
}

export interface CollisionPair {
  scenario_a_id:string; scenario_b_id:string; scenario_a_title:string; scenario_b_title:string;
  experiment_a_id:string; experiment_b_id:string; same_experiment:boolean;
  relationship:"parent_child"|"sibling"|"unrelated";
  prose_collided:boolean; wildcard_collided:boolean; wildcard_similarity:number;
  matched_sections:{path:string;similarity:number}[];
  max_similarity:number; exact_duplicate:boolean; near_duplicate:boolean; contributes_to_hard_gate:boolean;
  template_overlap?:boolean;
}

export interface SemanticWarningDetail {
  scenario_id: string;
  scenario_title: string;
  code: string;
  field_path: string;
  message: string;
  severity: string;
  correction_iteration: number;
}

export interface DiagnosticGateVerdictHistoryEntry {
  publication_state: PublicationState;
  evaluated_at: string;
  rule_version: string;
  similarity_algorithm_version?: string;
  replaced_at: string;
  replaced_by_rule_version: string;
  semantic_warnings_on_validated?: number;
  entity_warnings_on_validated?: number;
  semantic_warnings_per_scenario?: number;
  blocking_codes?: string[];
  flag_codes?: string[];
}

export interface DiagnosticGateAssessment {
  colliding_pairs?: CollisionPair[];
  colliding_pairs_total?: number;
  colliding_pairs_truncated?: boolean;
  semantic_warning_details?: SemanticWarningDetail[];
  similarity_algorithm_version?: string;
  rule_version?: string;
  verdict_history?: DiagnosticGateVerdictHistoryEntry[];
  lineage_warning?: string;
  recovery_hint?: string;

  scope: "batch" | "report";
  publication_state: PublicationState;
  evaluated_at: string;
  thresholds: {
    evidence_min_n_eff: number;
    top1_provenance_capture_max_pct: number;
    max_semantic_warnings_validated: number;
    semantic_warnings_block_threshold?: number;
    semantic_warnings_per_scenario_advisory_threshold?: number;
    semantic_warnings_per_scenario_block_threshold?: number;
    max_boilerplate_rate_pct: number;
    max_unverified_source_share_pct?: number;
    max_single_source_share_pct?: number;
    advisory_min_n_eff: number;
  };
  metrics: {
    total_scenarios: number;
    validated_scenarios: number;
    rejected_scenarios: number;
    evidence_scenarios: number;
    evidence_n_eff: number | null;
    batch_n_eff: number;
    top1_provenance_capture_pct: number;
    top1_signal_id: string | null;
    top1_signal_title: string | null;
    semantic_warnings_on_validated: number;
    entity_warnings_on_validated?: number;
    semantic_warnings_per_scenario?: number;
    boilerplate_scenarios: number;
    boilerplate_rate_pct: number;
    unrelated_boilerplate_rate_pct?: number;
    lineage_boilerplate_rate_pct?: number;
    template_overlap_rate_pct?: number;
    template_overlap_scenarios?: number;
    boilerplate_breakdown?: BoilerplateBreakdown;
    unverified_source_share_pct?: number;
    top1_unverified_source?: string | null;
    top1_unverified_source_share_pct?: number;
    controlled_scenarios_excluded?: number;
    empirical_coverage_label?: string;
    ontology_v2_gate?: {
      v2_scenarios_count: number;
      v2_valid_count: number;
      v2_pass_rate: number;
      v2_consistency_issues: number;
      v1_scenarios_count: number;
    };
  };
  blocking_reasons: DiagnosticGateReason[];
  flag_reasons: DiagnosticGateReason[];
  can_resample: boolean;
  resample_recommended: boolean;
  persisted_for_audit: boolean;
  resample_provenance?: {
    resampled_from_experiment_id?: string | null;
    attempt_count?: number;
    previous_publication_state?: PublicationState | null;
    recovered?: boolean;
    use_ollama?: boolean;
    model?: string | null;
    temperature?: number | null;
    use_ollama_source?: "inherited" | "explicit" | "default";
    model_source?: "inherited" | "explicit" | "default";
    temperature_source?: "inherited" | "explicit" | "default";
    source_batch_use_ollama?: boolean;
    source_batch_model?: string | null;
  } | null;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  description: string | null;
  generation_method: GenerationMethod;
  status: ExperimentStatus;
  configuration: Record<string, unknown>;
  diagnostic_gate?: DiagnosticGateAssessment | null;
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

export type EpistemicSource =
  | "empirical_signal"
  | "structural_prior"
  | "speculative"
  | "evolved_hybrid"
  | "ecosystem_derived";

export interface DimensionUncertaintyEntry {
  section: keyof ParameterConfig;
  field: string;
  label: string;
  point_estimate: number;
  lower_bound: number;
  upper_bound: number;
  normalized_width: number;
  unit: string;
  epistemic_source: EpistemicSource;
  support_count: number;
  disagreement: number;
  confidence_score: number;
}

export interface ScenarioUncertaintyQuantification {
  schema_version: string;
  epistemic_regime:
    | "evidence_anchored"
    | "evolutionary_hybrid"
    | "multi_asi_composed"
    | "researcher_controlled"
    | "speculative_prior";
  overall_confidence: number;
  mean_interval_width: number;
  empirical_coverage_ratio: number;
  epistemic_breakdown: Record<EpistemicSource, number>;
  entries: DimensionUncertaintyEntry[];
}

export interface TrajectoryBandMetric {
  value: number;
  low: number;
  high: number;
}

export interface TrajectoryPoint {
  phase_id: "baseline" | "catalyst" | "acceleration" | "inflection_point" | "stabilization";
  label: string;
  year: number;
  years_from_start: number;
  ai_capability_index: TrajectoryBandMetric;
  alignment_maturity: TrajectoryBandMetric;
  governance_enforcement: TrajectoryBandMetric;
  flashpoint_risk: TrajectoryBandMetric;
  human_agency: TrajectoryBandMetric;
  dominant_driver: string;
}

export interface TrajectoryInflectionEvent {
  id: string;
  year: number;
  phase_id: TrajectoryPoint["phase_id"];
  title: string;
  trigger_condition: string;
  capability_governance_gap: number;
  severity: "low" | "moderate" | "high" | "critical";
}

export interface TrajectoryCausalEdge {
  source_dimension: string;
  target_dimension: string;
  polarity: "reinforcing" | "dampening";
  strength: number;
  mechanism: string;
}

export interface ScenarioTrajectory {
  schema_version: string;
  start_year: number;
  horizon_years: number;
  end_year: number;
  transition_regime:
    | "logistic_takeoff"
    | "discontinuous_jump"
    | "s_curve_diffusion"
    | "oscillatory_deterrence";
  peak_flashpoint_risk: number;
  peak_flashpoint_year: number;
  max_alignment_lag: number;
  phases: TrajectoryPoint[];
  inflection_events: TrajectoryInflectionEvent[];
  causal_links: TrajectoryCausalEdge[];
}

export interface WildcardParameterDelta {
  section: keyof ParameterConfig;
  field: string;
  label: string;
  mode: "add" | "set";
  value: number | string;
  summary: string;
}

export type WildcardShockCategory =
  | "compute_shock"
  | "alignment_breakthrough"
  | "alignment_failure"
  | "governance_rupture"
  | "geopolitical_escalation"
  | "economic_disruption";

export interface StructuredWildcardShock {
  id: string;
  index: number;
  title: string;
  description: string;
  category: WildcardShockCategory;
  trigger_condition: string;
  timeline_window: string;
  plausibility: number;
  severity: "moderate" | "high" | "critical";
  target_dimensions: string[];
  deltas: WildcardParameterDelta[];
}

export interface GeneMutation {
  path: string;
  kind: "continuous" | "integer" | "categorical";
  from: string | number;
  to: string | number;
}

export interface WildcardBranchProvenance {
  parent_scenario_id: string;
  parent_title: string;
  wildcard_id: string;
  shock_title: string;
  shock_category: WildcardShockCategory;
  shock_plausibility: number;
  trigger_condition: string;
  timeline_window: string;
  mutations_applied: GeneMutation[];
  parameter_repairs: string[];
}

export interface TrajectoryUncertaintyReportSummary {
  scenarios_covered: number;
  mean_overall_confidence: number;
  mean_interval_width: number;
  empirical_coverage_ratio: number;
  mean_peak_flashpoint_risk: number;
  mean_max_alignment_lag: number;
  epistemic_source_counts: Record<EpistemicSource, number>;
  transition_regimes: Array<{
    regime: ScenarioTrajectory["transition_regime"];
    count: number;
    share: number;
  }>;
  by_method: Array<{
    method: GenerationMethod;
    count: number;
    mean_confidence: number;
    empirical_coverage_ratio: number;
    mean_peak_flashpoint_risk: number;
    mean_alignment_lag: number;
    dominant_regime: ScenarioTrajectory["transition_regime"];
  }>;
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
    uncertainty_quantification?: ScenarioUncertaintyQuantification;
    trajectory?: ScenarioTrajectory;
    structured_wildcards?: StructuredWildcardShock[];
    emergence_ontology_v2?: import("../src/utils/emergenceOntologyV2.ts").EmergenceOntologyV2;
    emergence_evidence_assumption?: import("./emergenceOntologyV2Engine.ts").EmergenceEvidenceAssumptionV2;
  };
  generation_method: GenerationMethod;
  model_name: string;
  model_version: string;
  prompt_version: string;
  schema_version: string;
  ontology_version?: "1.0" | "2.0";
  emergence_ontology_v2?: import("../src/utils/emergenceOntologyV2.ts").EmergenceOntologyV2;
  emergence_evidence_assumption?: import("./emergenceOntologyV2Engine.ts").EmergenceEvidenceAssumptionV2;
  random_seed: number | null;
  parent_scenario_ids: string[];
  research_question_ids?: string[];
  ontology_status?: "mapped" | "quarantined";
  status: ScenarioStatus;
  created_at: string;
  updated_at: string;
  validated_at: string | null;
}

export type ObservationDataOrigin = "verified_external" | "illustrative_seed";

export interface QuantitativeObservation {
  id: string;
  indicator_id: string;
  observed_date: string;
  value: number;
  unit: string;
  source_name: string;
  source_url: string | null;
  note: string | null;
  data_origin?: ObservationDataOrigin;
  created_at: string;
}

export type ScorecardStatus = "open" | "resolved_yes" | "resolved_no" | "ambiguous";
export type ForecastOrigin = "prospective" | "retrospective" | "imported";

export interface ForesightScorecard {
  id: string;
  question: string;
  domain: string;
  issued_date: string;
  target_date: string;
  forecast_prob: number;
  status: ScorecardStatus;
  resolution_note: string | null;
  resolution_criteria?: string | null;
  pre_registered?: boolean;
  is_backfill?: boolean;
  entered_at?: string;
  forecast_origin?: ForecastOrigin;
  evidence_ref?: string | null;
  brier_score: number | null;
  created_at: string;
  updated_at: string;
}

export interface CalibrationBin {
  label: string;
  min_prob: number;
  max_prob: number;
  count: number;
  mean_forecast_prob: number | null;
  empirical_yes_rate: number | null;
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
  is_pilot?: boolean;
  comparative_eligible?: boolean;
  empirical_coverage_ratio?: number;
  empirical_coverage_label?: string;
}

export interface CentralVsFrontierSummary {
  central_tendency: CohortTierSummary;
  stress_test_frontier: CohortTierSummary;
  genetic_frontier: CohortTierSummary;
  multi_asi_frontier: CohortTierSummary;
  controlled_reference?: CohortTierSummary;
  selection_disclosure: string;
}

export interface ExternalValiditySummary {
  total_questions: number;
  open_count: number;
  resolved_count: number;
  prospective_total_count?: number;
  prospective_resolved_count?: number;
  backfill_resolved_count?: number;
  retrospective_imported_resolved_count?: number;
  ambiguous_count: number;
  mean_brier_score: number | null;
  brier_skill_score?: number | null;
  backfill_brier_score?: number | null;
  retrospective_imported_brier_score?: number | null;
  calibration_claim_note?: string;
  calibration_bins?: CalibrationBin[];
  calibration_status: "insufficient_data" | "preliminary" | "active";
  note: string;
  scorecards: ForesightScorecard[];
}


