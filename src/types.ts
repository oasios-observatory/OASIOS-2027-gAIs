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
  requested_parameters?: Record<string, Record<string, string | number>>;
  applied_parameters?: Record<string, Record<string, string | number>>;
  repair_diff?: ParameterDiffRecord[];
  rule_warnings?: Array<{
    code: string;
    message: string;
    path: string;
    severity: "hard" | "soft" | "hypothesis";
  }>;
}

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

export type AsiArchitecture =
  | "scaled_transformers"
  | "neuro_symbolic"
  | "world_model_agents"
  | "hybrid_collective"
  | "novel_non_transformer";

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

export type BreedingMode =
  | "crossover_and_mutation"
  | "crossover_only"
  | "mutation_only";
export type CrossoverStrategy =
  | "two_point_domain"
  | "uniform_domain"
  | "arithmetic_blend";
export type EvolutionObjective =
  | "balanced"
  | "max_novelty"
  | "alignment_resilience"
  | "tail_risk";

export interface GeneMutation {
  path: string;
  kind: "continuous" | "integer" | "categorical";
  from: string | number;
  to: string | number;
}

export interface FitnessBreakdown {
  composite: number;
  novelty: number;
  diversity: number;
  consistency: number;
  significance: number;
}

export interface GenerationMetric {
  generation: number;
  best_fitness: number;
  mean_fitness: number;
  mean_novelty: number;
  mean_consistency: number;
  best_regime_tags: string[];
  candidate_count: number;
}

export interface EvolutionLineageRecord {
  child_scenario_id: string;
  child_title: string;
  generation: number;
  operator: "cross_bred_and_mutated" | "cross_bred" | "mutated";
  crossover_strategy: CrossoverStrategy;
  parent_ids: string[];
  parent_titles: string[];
  root_ancestor_ids?: string[];
  root_ancestor_titles?: string[];
  inherited_from_parent_a: string[];
  inherited_from_parent_b: string[];
  blended_domains: string[];
  mutations_applied: GeneMutation[];
  repairs_applied: string[];
  fitness: FitnessBreakdown;
  regime_tags: string[];
  status: "validated" | "rejected";
}

export interface EvolutionProvenance {
  parameter_trace?: import("../server/evidenceTrace").ParameterTrace[];
  uncertainty_reconstructed?: boolean;
  trajectory_reconstructed?: boolean;
  generation_manifest?: Record<string, unknown>;
  generator_class?: string;
  generation?: number;
  operator?: "cross_bred_and_mutated" | "cross_bred" | "mutated";
  breeding_mode?: BreedingMode;
  crossover_strategy?: CrossoverStrategy;
  objective?: EvolutionObjective;
  parent_scenario_ids?: string[];
  parent_titles?: string[];
  root_ancestor_ids?: string[];
  root_ancestor_titles?: string[];
  inherited_from_parent_a?: string[];
  inherited_from_parent_b?: string[];
  blended_domains?: string[];
  mutations_applied?: GeneMutation[];
  parameter_repairs?: string[];
  fitness?: FitnessBreakdown;
  multi_asi?: MultiAsiComposition;
  ollama_requested?: boolean;
  ollama_target_model?: string | null;
  llm_temperature?: number | null;
  ollama_fallback_triggered?: boolean;
  ollama_error?: string | null;
  model_version?: string;
  corpus_sha256?: string;
  counterfactual_branch?: WildcardBranchProvenance;
  entity_name_repair?: EntityNameRepairLog;
}

export interface EntityRepairChangeEntry {
  old_name: string;
  new_role: string;
  fields_changed: string[];
}

export interface EntityNameRepairLog {
  repaired_at: string;
  source_scenario_id?: string | null;
  version_number?: number;
  method: "llm_reprompt" | "deterministic_role_map" | "hybrid";
  replacements: EntityRepairChangeEntry[];
  changed_fields: string[];
  rejected_reasons: string[];
  accepted: boolean;
}

export interface WildcardParameterDelta {
  section: string;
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
    ontology_v2_gate?: {
      v2_scenarios_count: number;
      v2_valid_count: number;
      v2_pass_rate: number;
      v2_consistency_issues: number;
      v1_scenarios_count: number;
    };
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

export interface ExperimentSummary {
  id: string;
  name: string;
  description: string | null;
  generation_method: GenerationMethod;
  status: string;
  random_seed: number | null;
  created_at: string;
  completed_at: string | null;
  diagnostic_gate?: DiagnosticGateAssessment | null;
  configuration?: Record<string, unknown>;
  counts?: {
    parameter_sets: number;
    scenarios_total: number;
    scenarios_validated: number;
    scenarios_rejected: number;
  };
}

export type EpistemicSource =
  | "empirical_signal"
  | "structural_prior"
  | "speculative"
  | "evolved_hybrid"
  | "ecosystem_derived";

export interface DimensionUncertaintyEntry {
  section: string;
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

export interface ScenarioItem {
  id: string;
  experiment_id: string;
  parameter_set_id: string;
  title: string;
  summary: string;
  narrative: string;
  generation_method: GenerationMethod;
  model_name: string;
  prompt_version: string;
  random_seed: number | null;
  status: string;
  created_at: string;
  structured_data: Record<string, Record<string, string | number>>;
  assembled_data: {
    scenario: {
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
    };
    validation: {
      passed: boolean;
      raw_first_pass_passed?: boolean;
      post_repair_passed?: boolean;
      termination_reason: string;
      iterations: number;
      repairs_applied: number;
      metadata_repairs_applied?: number;
      substantive_repairs_applied?: number;
      rejected_colliding_repairs?: number;
      fields_changed?: string[];
      repair_sources?: Record<string, "llm_reprompt" | "template_padding">;
      llm_reprompts_applied?: number;
      template_padding_applied?: number;
      entity_name_repaired?: boolean;
      entity_name_repair_log?: EntityNameRepairLog;
    };
    provenance?: EvolutionProvenance;
    uncertainty_quantification?: ScenarioUncertaintyQuantification;
    trajectory?: ScenarioTrajectory;
    structured_wildcards?: StructuredWildcardShock[];
    emergence_ontology_v2?: import("./utils/emergenceOntologyV2").EmergenceOntologyV2;
    emergence_evidence_assumption?: {
      basis: "stated_assumption";
      signal_support: "cannot_establish_covert_emergence";
      rationale: string;
      assumptions_stated: {
        emergence_status: string;
        visibility: string;
      };
      linked_signal_count: number;
      recorded_at: string;
    };
  };
  ontology_version?: "1.0" | "2.0";
  emergence_ontology_v2?: import("./utils/emergenceOntologyV2").EmergenceOntologyV2;
  emergence_evidence_assumption?: {
    basis: "stated_assumption";
    signal_support: "cannot_establish_covert_emergence";
    rationale: string;
    assumptions_stated: {
      emergence_status: string;
      visibility: string;
    };
    linked_signal_count: number;
    recorded_at: string;
  };
  parent_scenario_ids?: string[];
  research_question_ids?: string[];
  ontology_status?: "mapped" | "quarantined";
  linked_signals?: Array<{
    signal_id: string;
    title: string;
    classification: string;
    relevance_score: number;
    relationship_description: string;
    influence_weight?: number;
  }>;
}

export interface ValidationIssue {
  code: string;
  message: string;
  path: string | null;
  severity: "error" | "warning";
}

export interface ValidationRecord {
  id: string;
  experiment_id?: string;
  scenario_id: string;
  validation_stage: string;
  validator_name: string;
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  correction_iteration: number;
  execution_metadata?: Record<string, unknown>;
  created_at?: string;
}

export interface SignalItem {
  id: string;
  title: string;
  description: string | null;
  source_name: string;
  source_url: string | null;
  publication_date: string | null;
  collection_date?: string;
  created_at?: string;
  signal_type: string;
  classification: string;
  classifications?: string[];
  domain_scores?: Record<string, number>;
  relevance_score: number;
  confidence_score: number;
  content: string;
  content_hash?: string;
  data_origin?: "verified_external" | "illustrative_seed";
  direction_status?: "human_confirmed" | "auto_unverified";
  direction_profile?: {
    overall_polarity: "positive" | "negative" | "neutral";
    rationale: string;
    dimensions: Record<
      string,
      {
        dimension: string;
        section: string;
        direction: "positive" | "negative" | "neutral";
        strength: number;
        rationale: string;
        matched_cues: string[];
      }
    >;
    extracted_at_version: string;
  };
  canonical_identifiers?: string[];
  research_question_ids?: string[];
  ontology_status?: "mapped" | "quarantined";
  event_cluster_id?: string;
  corroborating_sources?: string[];
  source_multiplicity?: number;
  metadata: {
    classification_terms?: string[];
    relevance_breakdown?: {
      keyword_score: number;
      domain_score: number;
      completeness_score: number;
      matched_keywords: string[];
    };
  };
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

export interface SignalTrend {
  concept_id?: string;
  topic: string;
  domain_dimension?: string;
  signal_count: number;
  source_count?: number;
  share: number;
  corpus_share?: number;
  mean_relevance: number;
  validation_score?: number;
  validation_status?: "validated" | "rejected";
  matched_aliases?: string[];
  classifications: string[];
}

export interface TrendValidationSummary {
  validator_name: string;
  total_signals_analyzed: number;
  ontology_concepts_checked: number;
  validated_count: number;
  rejected_candidate_count: number;
  filtered_noise_terms_count: number;
  is_overlapping?: boolean;
  total_mention_share_pct?: number;
  overlap_note?: string;
  rejected_noise_sample: string[];
  rejected_concepts: Array<{
    topic: string;
    domain_dimension: string;
    signal_count: number;
    mean_relevance: number;
    reason: string;
  }>;
}

export interface CalibrationReport {
  filename: string;
  generated_at: string;
  mock: boolean;
  model: string;
  experiment_id: string;
  summary: {
    total: number;
    categories?: Record<string, number>;
    rates?: Record<string, number>;
    llm_attempts_total?: number;
    latency_seconds?: {
      all?: { mean?: number; median?: number; max?: number };
    };
    warning_codes_at_final?: Record<string, number>;
  };
}

export type FeedCategory =
  | "Tech Company Blogs"
  | "Research Labs"
  | "Tech & AI News"
  | "Academic & Preprints"
  | "All Rights Reserved"
  | "Custom Feeds";

export interface FeedSourceItem {
  id: string;
  name: string;
  category: FeedCategory;
  kind: "arxiv" | "huggingface" | "github" | "alignment_forum" | "hackernews" | "rss_atom";
  source_slug?: string;
  url: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
  last_synced_at: string | null;
  last_status: "idle" | "ok" | "error";
  last_error: string | null;
  last_fetched_count: number;
  last_ingested_count: number;
  last_duplicate_count: number;
}

export interface DistributionStat {
  min: number;
  mean: number;
  median: number;
  std_dev: number;
  max: number;
  ci95_halfwidth?: number;
  ci95_lower?: number;
  ci95_upper?: number;
  ci_method?: "bootstrap_percentile" | "gaussian_asymptotic";
  n?: number;
  n_eff?: number;
}

export interface MethodSummaryCohort {
  count: number;
  n_eff?: number;
  diversity_ratio?: number;
  low_sample_warning?: boolean;
  validated_count: number;
  rejected_count?: number;
  distinct_regimes: number;
  within_group_dispersion: number;
  avg_horizon: number;
  avg_decisiveness: number;
  avg_alignment_maturity: number;
  avg_deception_risk: number;
  avg_productivity: number;
  ci95?: {
    decisiveness: number;
    alignment_maturity: number;
    deception_risk: number;
    human_agency: number;
    horizon: number;
    productivity: number;
  };
  ci95_bounds?: Record<
    "decisiveness" | "alignment_maturity" | "deception_risk" | "human_agency" | "horizon" | "productivity",
    { lower: number; upper: number }
  >;
}

export interface CorrelationMatrixBlock {
  scope?: string;
  n?: number;
  dimensions: Array<{ key: string; label: string; short_label: string }>;
  values: number[][];
  spearman_values?: number[][];
  top_pairs: Array<{ dim_a: string; dim_b: string; r: number; rho?: number }>;
  top_spearman_pairs?: Array<{ dim_a: string; dim_b: string; r: number; rho: number }>;
}

export type SourceReviewStatus =
  | "peer_reviewed_journal"
  | "government_regulatory_agency"
  | "standards_body_publication"
  | "independent_think_tank"
  | "benchmark_evaluation_org"
  | "verified_dataset_registry"
  | "editorial_journalism"
  | "expert_moderated_forum"
  | "analyst_curated_newsletter"
  | "academic_lab_blog"
  | "preprint_unreviewed"
  | "community_curated"
  | "open_source_maintainer_release"
  | "technical_documentation"
  | "vendor_primary_disclosure"
  | "vendor_research_blog"
  | "regulatory_filing_or_earnings"
  | "crowd_submitted_unverified"
  | "prediction_market_signal"
  | "unreviewed_code_artifact"
  | "social_media_unverified"
  | "unverified_external";

export interface SourceGovernanceOverride {
  slug: string;
  review_status: SourceReviewStatus;
  display_name?: string;
  license_terms?: string;
  independence_group?: string;
  editorial_note?: string;
  verified_at?: string;
}

export interface SourceGovernanceEntry {
  source_name: string;
  display_name: string;
  count: number;
  share_pct: number;
  mean_relevance: number;
  license_terms: string;
  review_status: string;
  independence_group: string;
  editorial_note?: string;
  is_override?: boolean;
  verified_at?: string;
}

export interface ClassifierBenchmarkSummary {
  benchmark_name: string;
  benchmark_version?: string;
  classifier_version?: string;
  classifier_sha256?: string;
  legacy_fixture_excluded?: boolean;
  total_cases: number;
  multi_label_cases?: number;
  overall_accuracy_pct: number;
  primary_accuracy_pct?: number;
  multi_label_exact_match_pct?: number;
  multi_label_jaccard_pct?: number;
  ai_domain_accuracy_pct: number;
  noise_rejection_rate_pct: number;
  macro_f1_pct: number;
  macro_f1_substantive_pct?: number;
  ai_domain_macro_f1_pct?: number;
  micro_f1_pct?: number;
  bootstrap_ci95?: {
    iterations: number;
    seed: number;
    macro_f1_pct: [number, number];
    macro_f1_substantive_pct: [number, number];
    micro_f1_pct: [number, number];
    primary_accuracy_pct: [number, number];
  };
  leakage_audit?: {
    status: "pass" | "warning";
    self_authored_fixture_excluded: boolean;
    duplicate_titles_count: number;
    exact_content_duplicates_count: number;
    notes: string[];
  };
  ai_context_gate?: {
    ai_positive_count: number;
    non_ai_count: number;
    true_positives: number;
    false_negatives: number;
    false_positives: number;
    true_negatives: number;
    false_negative_rate_pct: number;
    false_positive_rate_pct: number;
    max_allowed_fnr_pct: number | null;
  };
  confusion_matrix?: {
    labels: string[];
    matrix: number[][];
  };
  by_connector?: Array<{
    connector_kind: string;
    support: number;
    primary_accuracy_pct: number;
    micro_f1_pct: number;
    ai_gate_fnr_pct: number;
  }>;
  misclassified_cases: Array<{
    id?: string;
    connector_kind?: string;
    title: string;
    expected: string;
    predicted: string;
    expected_labels?: string[];
    predicted_labels?: string[];
    ai_context_expected?: boolean;
    ai_context_predicted?: boolean;
    relevance: number;
  }>;
  per_class: Array<{
    classification: string;
    support: number;
    predicted_count?: number;
    tp?: number;
    fp?: number;
    fn?: number;
    precision_pct: number;
    recall_pct: number;
    f1_pct: number;
    f1_floor_pct?: number | null;
  }>;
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

export interface ControlledReferenceSummary {
  count: number;
  n_eff: number;
  empirical_coverage_ratio: number;
  empirical_coverage_label: string;
  excluded_from_pooled_stats: boolean;
  note: string;
  summary: MethodSummaryCohort;
  presets: Record<string, number>;
  modes: Record<string, number>;
  experimental_roles: Record<string, number>;
  locked_count: number;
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

export interface EmpiricalLayerData {
  summary_status: "insufficient_data" | "partial" | "adequate";
  observations_count?: number;
  verified_observations_count?: number;
  illustrative_seed_count?: number;
  note: string;
  indicators: Array<{
    id: string;
    name: string;
    unit: string;
    observed_signal_mentions: number;
    observation_count?: number;
    seed_observation_count?: number;
    distinct_dates?: number;
    earliest_date?: string | null;
    date_range?: string | null;
    latest_value?: number | null;
    latest_date?: string | null;
    trend_delta?: number | null;
    missing_for_partial?: number;
    missing_for_adequate_obs?: number;
    missing_for_adequate_dates?: number;
    missing_to_adequacy?: string;
    adequacy: "insufficient_data" | "partial" | "adequate";
    reason: string;
  }>;
  claims: Array<{
    id: string;
    statement: string;
    evidence_mentions: number;
    observation_support?: number;
    adequacy: "insufficient_data" | "partial" | "adequate";
    verdict: string;
  }>;
  signposts: Array<{
    id: string;
    signpost: string;
    observed_signals: number;
    observation_support?: number;
    status: "insufficient_data" | "monitoring" | "triggered";
    threshold: string;
  }>;
  trends: {
    validated_theme_count: number;
    adequacy: string;
    status_label: string;
  };
}

export interface ReportProvenanceManifest {
  git_commit: string;
  git_tracked?: boolean;
  git_dirty?: boolean;
  git_warning?: string | null;
  corpus_sha256: string;
  snapshot_id: string;
  config_model: {
    provider: string;
    default_model: string;
    temperature: number | null;
    top_p: number | null;
    config_source?: string;
  };
  observed_models: Array<{
    model: string;
    scenarios_count: number;
    is_llm?: boolean;
    temperatures?: number[];
  }>;
  llm_runtime?: {
    configured_provider: string;
    configured_default_model: string;
    pipeline_ollama_model: string;
    config_source?: string;
    fallback_synthesizer: string;
    llm_scenarios_count: number;
    deterministic_scenarios_count: number;
    observed_summary: string;
  };
  signal_date_range: { min: string; max: string };
  scenario_date_range: { min: string; max: string };
  seeds_recorded: number[];
  reproduction_steps: string[];
  controlled_preset_manifest?: Array<{
    preset_id: string;
    preset_version: string | null;
    preset_class: PresetClass | null;
    preset_content_hash: string | null;
    count: number;
  }>;
  attribution: { author: string; license: string };
}

export interface AnalysisSuiteData {
  generated_at: string;
  provenance?: ReportProvenanceManifest;
  diagnostic_gate?: DiagnosticGateAssessment;
  totals: {
    experiments: number;
    scenarios: number;
    controlled_scenarios?: number;
    n_eff_total?: number;
    validated_scenarios: number;
    well_formed_scenarios?: number;
    raw_first_pass_scenarios?: number;
    repaired_to_pass_scenarios?: number;
    rejected_scenarios?: number;
    metadata_repairs_applied?: number;
    substantive_repairs_applied?: number;
    rejected_colliding_repairs?: number;
    signals: number;
    provenance_links: number;
    validated_trends: number;
    calibration_runs: number;
    non_mock_calibration_runs?: number;
  };
  signal_analysis: {
    summary?: {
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
    event_clustering?: EventClusteringSummary;
    classifications: Array<{
      classification: string;
      is_residual?: boolean;
      count: number;
      share: number;
      mean_relevance: number;
      mean_confidence: number;
      mean_keyword_score: number;
      linked_scenarios: number;
      mean_influence_weight: number;
    }>;
    scatter_points: Array<{
      id: string;
      title: string;
      source_name: string;
      classification: string;
      relevance_score: number;
      confidence_score: number;
      publication_date: string | null;
      linked_scenarios: number;
      linked_scenario_ids?: string[];
    }>;
    source_breakdown: Array<{
      source_name: string;
      display_name?: string;
      count: number;
      share: number;
      mean_relevance: number;
      mean_confidence: number;
      top_classification: string;
      license_terms?: string;
      review_status?: string;
      independence_group?: string;
    }>;
    source_governance?: {
      total_sources: number;
      independence_group_count: number;
      reviewed_or_editorial_signals: number;
      preprint_or_community_signals: number;
      vendor_disclosure_signals: number;
      unverified_or_crowd_signals: number;
      sources: SourceGovernanceEntry[];
    };
    classifier_benchmark?: ClassifierBenchmarkSummary;
    timeline: Array<{
      date: string;
      count: number;
      mean_relevance: number;
    }>;
    trends: SignalTrend[];
    trend_validation: TrendValidationSummary;
  };
  scenario_analysis: {
    method_summary: {
      speculative: MethodSummaryCohort;
      evidence_based: MethodSummaryCohort;
      genetic: MethodSummaryCohort;
      multi_asi?: MethodSummaryCohort;
    };
    parameter_profiles: Array<{
      key: string;
      label: string;
      short_label: string;
      unit: string;
      normalized: boolean;
      all: DistributionStat;
      speculative: DistributionStat;
      evidence_based: DistributionStat;
      genetic: DistributionStat;
      multi_asi?: DistributionStat;
    }>;
    correlation_matrix: CorrelationMatrixBlock;
    correlation_matrices?: {
      pooled: CorrelationMatrixBlock;
      speculative: CorrelationMatrixBlock;
      evidence_based: CorrelationMatrixBlock;
      genetic: CorrelationMatrixBlock;
      multi_asi?: CorrelationMatrixBlock;
      generator_constraint_note: string;
    };
    phase_space_points: PhaseSpacePoint[];
    emergence_modes: Array<{
      category: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
      multi_asi?: number;
    }>;
    takeoff_speeds: Array<{
      category: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
      multi_asi?: number;
    }>;
    regime_tags: Array<{
      tag: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
      multi_asi?: number;
    }>;
    provenance_impact: Array<{
      classification: string;
      links_count: number;
      unique_scenarios: number;
      mean_scenario_alignment: number;
      mean_scenario_decisiveness: number;
      mean_scenario_deception: number;
    }>;
    provenance_concentration?: {
      total_links: number;
      unique_signals_linked: number;
      top1_signal_id: string | null;
      top1_signal_title: string | null;
      top1_links: number;
      top1_link_share_pct: number;
      top1_evidence_capture_pct: number;
      top3_link_share_pct: number;
      herfindahl_hhi: number;
      align_spread: number;
      dec_spread: number;
      differential_shift_detected: boolean;
      diagnostic_note: string;
    };
    validation_stages: Array<{
      stage: string;
      checks: number;
      passed: number;
      errors: number;
      warnings: number;
      pass_rate: number;
    }>;
    validation_disclosure?: {
      checks_enforced: string[];
      blind_spots: string[];
      raw_first_pass_scenarios?: number;
      raw_first_pass_rate_pct?: number;
      repaired_to_pass_scenarios?: number;
      well_formed_scenarios: number;
      post_repair_pass_scenarios?: number;
      post_repair_pass_rate_pct?: number;
      rejected_scenarios: number;
      unresolved_failures?: number;
      well_formed_rate_pct: number;
      rejection_rate_pct: number;
      metadata_repairs_applied?: number;
      substantive_repairs_applied?: number;
      rejected_colliding_repairs?: number;
    };
    calibration_series: Array<{
      filename: string;
      label: string;
      model: string;
      mode: string;
      generated_at?: string | null;
      is_mock?: boolean;
      total: number;
      first_pass_valid_pct: number;
      mean_latency_sec: number;
      llm_attempts: number;
    }>;
    calibration_summary?: {
      non_mock_runs: number;
      non_mock_scenarios: number;
      mock_runs_excluded: number;
      mock_scenarios_excluded: number;
      weighted_first_pass_pct: number;
      weighted_latency_sec: number;
      earliest_date?: string | null;
      latest_date?: string | null;
      date_range?: string | null;
      by_model: Array<{
        model: string;
        mode: string;
        runs: number;
        total_scenarios: number;
        weighted_first_pass_pct: number;
        weighted_latency_sec: number;
      }>;
    };
    optimizer_specs?: Array<{
      objective: EvolutionObjective;
      label: string;
      weights: {
        novelty: number;
        diversity: number;
        consistency: number;
        significance: number;
      };
      significance_formula: string;
      selection_bias_note: string;
      observed_scenarios: number;
    }>;
    observed_bounds?: {
      horizon_years: {
        observed_min: number;
        observed_max: number;
        generator_min: number;
        generator_max: number;
      };
      productivity_multiplier: {
        observed_min: number;
        observed_max: number;
        generator_min: number;
        generator_max: number;
      };
      frontier_actor_count: {
        observed_min: number;
        observed_max: number;
      };
      unit_axes: { min: number; max: number };
    };
    cohort_tiers?: CentralVsFrontierSummary;
    controlled_reference?: ControlledReferenceSummary;
  };
  empirical_layer?: EmpiricalLayerData;
  quantitative_observations?: QuantitativeObservation[];
  external_validity?: ExternalValiditySummary;
  research_question_balance?: ResearchQuestionBalanceSummary;
}

export interface OllamaInstalledModel {
  name: string;
  model: string;
  size_bytes: number | null;
  size_label: string | null;
  parameter_size: string | null;
  quantization_level: string | null;
  family: string | null;
  modified_at: string | null;
  digest: string | null;
}

export interface OllamaDiscoveryResult {
  available: boolean;
  host: string;
  version: string | null;
  checked_at: string;
  error: string | null;
  configured_defaults: {
    pipeline_default: string;
    config_model: string;
    config_source?: string;
    temperature?: number;
  };
  models: OllamaInstalledModel[];
}

export type NumericScenarioParameterKey =
  | "horizon_years"
  | "recursive_self_improvement_rate"
  | "algorithmic_efficiency_gain"
  | "agentic_autonomy"
  | "interpretability_level"
  | "automation_displacement"
  | "productivity_multiplier"
  | "enforcement_capacity"
  | "alignment_maturity"
  | "deception_risk"
  | "race_intensity"
  | "human_agency_preservation"
  | "societal_trust"
  | "open_source_viability"
  | "frontier_actor_count"
  | "strategic_decisiveness";

export type CategoricalScenarioParameterKey =
  | "pace"
  | "compute_scaling"
  | "hardware_bottleneck"
  | "paradigm"
  | "distribution_model"
  | "regulatory_model"
  | "international_coordination"
  | "corrigibility"
  | "polarity"
  | "espionage_and_proliferation"
  | "integration_mode"
  | "market_structure"
  | "takeoff_speed"
  | "emergence_mode";

export type ScenarioParameterKey =
  | NumericScenarioParameterKey
  | CategoricalScenarioParameterKey;

export interface PhaseSpacePoint {
  id: string;
  title: string;
  experiment_name: string;
  generation_method: GenerationMethod;
  status: string;
  seed: number | null;
  // 16 Numeric parameters
  horizon_years: number;
  recursive_self_improvement_rate: number;
  algorithmic_efficiency_gain: number;
  agentic_autonomy: number;
  interpretability_level: number;
  automation_displacement: number;
  productivity_multiplier: number;
  enforcement_capacity: number;
  alignment_maturity: number;
  deception_risk: number;
  race_intensity: number;
  human_agency_preservation: number;
  societal_trust: number;
  open_source_viability: number;
  frontier_actor_count: number;
  strategic_decisiveness: number;
  // 14 Categorical parameters
  pace: string;
  compute_scaling: string;
  hardware_bottleneck: string;
  paradigm: string;
  distribution_model: string;
  regulatory_model: string;
  international_coordination: string;
  corrigibility: string;
  polarity: string;
  espionage_and_proliferation: string;
  integration_mode: string;
  market_structure: string;
  takeoff_speed: string;
  emergence_mode: string;
  regime_tags: string[];
  controlled_metadata?: ControlledGenerationMetadata | null;
}

export interface CustomPhaseSpaceConfig {
  xKey: ScenarioParameterKey;
  yKey: ScenarioParameterKey;
  sizeKey: NumericScenarioParameterKey | "none";
  includeInReport: boolean;
}

export interface ResearchQuestionCoverageRow {
  id: string;
  code: string;
  label: string;
  question: string;
  signals_count: number;
  signals_share_pct: number;
  scenarios_count: number;
  scenarios_share_pct: number;
  total_count: number;
  coverage_status: "balanced" | "thin" | "empty";
}

export interface ResearchQuestionBalanceSummary {
  total_questions: number;
  total_signals: number;
  mapped_signals: number;
  quarantined_signals: number;
  total_scenarios: number;
  mapped_scenarios: number;
  quarantined_scenarios: number;
  quarantined_signal_ids: string[];
  quarantined_scenario_ids: string[];
  thin_questions: string[];
  empty_questions: string[];
  balance_score_pct: number;
  rows: ResearchQuestionCoverageRow[];
}

