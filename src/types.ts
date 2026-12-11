export type GenerationMethod = "speculative" | "evidence_based" | "genetic";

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
  generator_class?: string;
  generation?: number;
  operator?: "cross_bred_and_mutated" | "cross_bred" | "mutated";
  breeding_mode?: BreedingMode;
  crossover_strategy?: CrossoverStrategy;
  objective?: EvolutionObjective;
  parent_scenario_ids?: string[];
  parent_titles?: string[];
  inherited_from_parent_a?: string[];
  inherited_from_parent_b?: string[];
  blended_domains?: string[];
  mutations_applied?: GeneMutation[];
  parameter_repairs?: string[];
  fitness?: FitnessBreakdown;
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
  counts?: {
    parameter_sets: number;
    scenarios_total: number;
    scenarios_validated: number;
    scenarios_rejected: number;
  };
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
      termination_reason: string;
      iterations: number;
      repairs_applied: number;
    };
    provenance?: EvolutionProvenance;
  };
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
  created_at?: string;
}

export interface SignalItem {
  id: string;
  title: string;
  description: string | null;
  source_name: string;
  source_url: string | null;
  publication_date: string | null;
  signal_type: string;
  classification: string;
  relevance_score: number;
  confidence_score: number;
  content: string;
  content_hash?: string;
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

export interface SignalTrend {
  concept_id?: string;
  topic: string;
  domain_dimension?: string;
  signal_count: number;
  source_count?: number;
  share: number;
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
}

export interface AnalysisSuiteData {
  generated_at: string;
  totals: {
    experiments: number;
    scenarios: number;
    validated_scenarios: number;
    signals: number;
    provenance_links: number;
    validated_trends: number;
    calibration_runs: number;
  };
  signal_analysis: {
    summary?: {
      total_signals: number;
      high_impact_count: number;
      active_sources: number;
      mean_relevance: number;
      mean_confidence: number;
      evidence_linked_count: number;
    };
    classifications: Array<{
      classification: string;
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
    }>;
    source_breakdown: Array<{
      source_name: string;
      count: number;
      share: number;
      mean_relevance: number;
      mean_confidence: number;
      top_classification: string;
    }>;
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
      speculative: {
        count: number;
        validated_count: number;
        distinct_regimes: number;
        within_group_dispersion: number;
        avg_horizon: number;
        avg_decisiveness: number;
        avg_alignment_maturity: number;
        avg_deception_risk: number;
        avg_productivity: number;
      };
      evidence_based: {
        count: number;
        validated_count: number;
        distinct_regimes: number;
        within_group_dispersion: number;
        avg_horizon: number;
        avg_decisiveness: number;
        avg_alignment_maturity: number;
        avg_deception_risk: number;
        avg_productivity: number;
      };
      genetic: {
        count: number;
        validated_count: number;
        distinct_regimes: number;
        within_group_dispersion: number;
        avg_horizon: number;
        avg_decisiveness: number;
        avg_alignment_maturity: number;
        avg_deception_risk: number;
        avg_productivity: number;
      };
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
    }>;
    correlation_matrix: {
      dimensions: Array<{ key: string; label: string; short_label: string }>;
      values: number[][];
      top_pairs: Array<{ dim_a: string; dim_b: string; r: number }>;
    };
    phase_space_points: Array<{
      id: string;
      title: string;
      experiment_name: string;
      generation_method: GenerationMethod;
      status: string;
      seed: number | null;
      horizon_years: number;
      strategic_decisiveness: number;
      recursive_self_improvement_rate: number;
      agentic_autonomy: number;
      alignment_maturity: number;
      deception_risk: number;
      race_intensity: number;
      enforcement_capacity: number;
      human_agency_preservation: number;
      productivity_multiplier: number;
      takeoff_speed: string;
      emergence_mode: string;
      regime_tags: string[];
    }>;
    emergence_modes: Array<{
      category: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
    }>;
    takeoff_speeds: Array<{
      category: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
    }>;
    regime_tags: Array<{
      tag: string;
      total: number;
      share: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
    }>;
    provenance_impact: Array<{
      classification: string;
      links_count: number;
      unique_scenarios: number;
      mean_scenario_alignment: number;
      mean_scenario_decisiveness: number;
      mean_scenario_deception: number;
    }>;
    validation_stages: Array<{
      stage: string;
      checks: number;
      passed: number;
      errors: number;
      warnings: number;
      pass_rate: number;
    }>;
    calibration_series: Array<{
      filename: string;
      label: string;
      model: string;
      mode: string;
      total: number;
      first_pass_valid_pct: number;
      mean_latency_sec: number;
      llm_attempts: number;
    }>;
  };
}
