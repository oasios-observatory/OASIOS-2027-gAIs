export type DvlMilestoneTab =
  | "wizard"
  | "D0"
  | "D1"
  | "D2"
  | "D3"
  | "D4"
  | "D5"
  | "reports"
  | "gates";

export interface DvlOpenGate {
  id: string;
  milestone: string;
  title: string;
  status: "ready" | "pending" | "gated";
  detail: string;
}

export interface DvlStatusResponse {
  current_iso_week: string;
  panel: {
    panel_version: string;
    total_sources: number;
    core_sources: number;
    primary_sources: number;
    digest_sources: number;
    grace_hours: number;
  };
  d0: {
    snapshots_total: number;
    complete_snapshots: number;
    latest_week: string | null;
    latest_completeness: "complete" | "incomplete" | null;
  };
  d1: {
    v1_manual_total: number;
    v1_manual_open: number;
    v1_manual_due: number;
    v2_total: number;
    v2_open: number;
    v2_resolved: number;
    calibration_min_resolved: number;
    ledger_head: string | null;
  };
  d2: {
    total_topics: number;
    approved_topics: number;
    pending_topics: number;
    rejected_topics: number;
    smoke_latest: {
      model: string;
      pass: boolean;
      margin: number;
      min_margin: number;
      checked_at: string;
      vector_dim: number | null;
    } | null;
    ollama: {
      reachable: boolean;
      host: string | null;
      models: string[];
      error: string | null;
    } | null;
  };
  d3: {
    total_hypotheses: number;
    pending_review: number;
    approved: number;
    resolved: number;
    expired: number;
    ledger_head: string | null;
  };
  d4: {
    min_comparable_weeks: number;
    min_advanced_weeks: number;
    latest_status: "ok" | "insufficient_data" | null;
    latest_metric: string | null;
    comparable_weeks: number;
    latest_sha256: string | null;
  };
  d5: {
    benchmark_valid: boolean;
    benchmark_reason: string | null;
    benchmark_summary: {
      paired_reviewers: number;
      inter_annotator_kappa: number | null;
      overall_accuracy: number | null;
      split_leakage?: boolean;
      dataset_status?: string;
      benchmark_name?: string;
      dataset_sha256?: string;
      report_sha256?: string;
      predictor_version?: string;
      total_items?: number;
      paired_items?: number;
      by_challenge_tag?: Record<string, { total: number; correct: number; accuracy: number | null }>;
      recorded_by?: string;
      recorded_at?: string;
      notes?: string | null;
    } | null;
    benchmark_verification?: {
      valid: boolean;
      code: string | null;
      reason: string | null;
      dataset_sha256: string | null;
      report_sha256: string | null;
      predictor_version: string;
    };
    latest_family_generated_at: string | null;
    latest_family_gate_status: "validated" | "unvalidated_what_if" | null;
    latest_family_count: number;
    baseline_presets: Array<{ id: string; label: string; coverage_group: string }>;
  };
  open_gates: DvlOpenGate[];
}

export interface SnapshotSummary {
  iso_week: string;
  week_start?: string;
  week_end?: string;
  cutoff_at?: string;
  completeness: "complete" | "incomplete";
  core_sources_succeeded: number;
  core_sources_total: number;
  core_success_ratio?: number;
  raw_eligible_signal_count: number;
  eligible_event_count: number;
  dedup_ratio?: number;
  excluded_seed_or_generated_count?: number;
  late_arrivals_count: number;
  missing_sources: string[];
  by_category?: Record<string, number>;
  frozen_at: string;
  hash_valid: boolean;
  snapshot_sha256: string;
}

export interface D1ForecastItem {
  id: string;
  domain: string;
  question: string;
  target_date: string;
  metric_type: string;
  model_name: string;
  model_version?: string;
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  confidence_level?: number | null;
  registered_at?: string;
  resolution: {
    at?: string;
    status: string;
    observed_value: number | null;
    evidence_ref: string;
    resolution_note?: string | null;
  } | null;
}

export interface D1Response {
  ledger_head: string | null;
  v2_entries: number;
  v1_manual_count: number;
  forecasts: D1ForecastItem[];
  score: {
    calibration_status: string;
    calibration_min_resolved: number;
    total_scored: number;
    excluded_counts?: Record<string, number>;
    models: Array<{
      model_id: string;
      summary: {
        total_scored: number;
        mean_mae: number | null;
        mean_coverage: number | null;
        mean_pinball_loss?: number | null;
        mean_interval_width?: number | null;
      };
      skill_vs_last_value?: Record<string, number | null>;
      skill_vs_historical_mean?: Record<string, number | null>;
    }>;
  } | null;
}

export interface D2TopicItem {
  topic_id: string;
  iso_week: string;
  status: string;
  name: string;
  description: string;
  rationale?: string;
  distinct_independent_root_domains: number;
  independent_root_domains?: string[];
  member_event_ids: string[];
  unclassified_member_share?: number | null;
  embedding_model_id?: string | null;
  vector_dim?: number | null;
  decision_reason: string | null;
  reviewed_by: string | null;
  reviewed_at?: string | null;
  match_count: number;
}

export interface D2ReviewReport {
  ledger_head: string | null;
  total_proposed: number;
  approved_count: number;
  merged_count: number;
  rejected_count: number;
  pending_count: number;
  mean_weeks_survived: number | null;
  total_matched_events: number;
  unclassified_match_share: number | null;
  topics: Array<{
    topic_id: string;
    name: string;
    status: string;
    active_weeks_survived: number;
    total_matched_events: number;
    unclassified_matched_events: number;
    unclassified_match_share: number | null;
  }>;
}

export interface D2Response {
  ledger_head: string | null;
  entries?: number;
  ollama: { reachable: boolean; host: string | null; models: string[]; error: string | null };
  smoke_latest: {
    model: string;
    pass: boolean;
    margin: number;
    min_margin: number;
    positive_mean: number;
    negative_mean: number;
    checked_at: string;
    vector_dim: number | null;
    pair_count?: number;
  } | null;
  report?: D2ReviewReport;
  topics: D2TopicItem[];
}

export interface D3HypothesisItem {
  hypothesis_id: string;
  parent_hypothesis_id: string | null;
  status: string;
  statement: string;
  source_kind: string;
  metric: string;
  comparator: string;
  threshold: number | [number, number];
  evidence_source: "internal_snapshot" | "external_primary_source";
  target_window: { iso_week: string; window_start: string };
  auto_reject_reasons: string[];
  disputed: boolean;
  resolution: {
    outcome: string;
    observed_value: number | null;
    evidence_ref: string;
  } | null;
}

export interface D3TrialReport {
  ledger_head?: string | null;
  candidates_generated: number;
  auto_rejected_count?: number;
  auto_rejected_by_reason?: Record<string, number>;
  reviewed_eligible_count?: number;
  approved_count: number;
  rejected_count: number;
  expired_unreviewed_count: number;
  approval_rate: number | null;
  edited_count?: number;
  approved_with_prior_edit_count?: number;
  edit_rate?: number | null;
  mean_changed_fields_per_edit?: number | null;
  resolution_breakdown?: Record<string, number>;
  disputed_count?: number;
  disputed_rate?: number | null;
  accuracy_vs_baselines: {
    evaluated_count: number;
    hit_rate: number | null;
    brier_score: number | null;
    calibration_status: string;
    last_value_hit_rate?: number | null;
    historical_mean_hit_rate?: number | null;
  };
}

export interface D3Response {
  ledger_head: string | null;
  integrity: { valid: boolean; entries: number; hypotheses: number };
  hypotheses: D3HypothesisItem[];
  trial_report: D3TrialReport;
}

export interface D4SeriesPoint {
  iso_week: string;
  completeness: "complete" | "incomplete";
  eligible_event_count: number;
  raw_eligible_signal_count: number;
  core_sources_succeeded: number;
  core_sources_total: number;
  by_category: Record<string, number>;
  panel_version: string;
  classifier_version: string;
  dedup_version: string;
}

export interface D4Response {
  report: {
    status: "ok" | "insufficient_data";
    reason: string | null;
    metric: string;
    comparable_weeks: number;
    required_weeks: number;
    interpretation_warning: string;
    trend_sha256: string;
    comparable_iso_weeks?: string[];
    excluded_incomplete_weeks?: string[];
    excluded_incomparable_weeks?: Array<{ iso_week: string; reason: string }>;
    level?: {
      mean: number;
      median: number;
      min: number;
      max: number;
      latest_week: string;
      latest_value: number;
    } | null;
    change?: {
      recent_4w_mean: number;
      prior_4w_mean: number;
      absolute_change: number;
      relative_change_pct: number | null;
    } | null;
    velocity: { slope_per_bucket: number; direction: string; r_squared?: number | null } | null;
    acceleration?: {
      status: string;
      reason?: string;
      early_half_slope: number | null;
      late_half_slope: number | null;
      acceleration_delta: number | null;
    };
    changepoints?: {
      status: string;
      reason?: string;
      changepoints: Array<{ bucket: string; score?: number }>;
    };
    sensitivity: { single_source_sensitive: boolean; sensitive_sources: string[] } | null;
    bias_flags: string[];
  } | null;
  hash_valid: boolean | null;
  available_snapshots: number;
  complete_snapshots: number;
  min_comparable_weeks: number;
  min_advanced_weeks: number;
  series?: D4SeriesPoint[];
}

export interface D5RuleItem {
  rule_id: string;
  metric: string;
  target_parameter: string;
  min: number;
  max: number;
  slope_scale: number;
  max_abs_delta: number;
  rationale: string;
}

export interface D5Response {
  family: {
    generated_at: string;
    baseline_preset_id: string;
    random_seed: number;
    ontology_version: "1.0" | "2.0";
    validation_gate_status: "validated" | "unvalidated_what_if";
    source_trend_sha256: string;
    scenarios: Array<{
      variant: string;
      effective_multiplier: number;
      validation_gate_status: string;
      empirical_coverage_ratio: number;
      parameter_change_trace: Array<{
        parameter: string;
        baseline_value: number;
        applied_value: number;
        delta: number;
      }>;
      parameter_validation: { valid: boolean; error_count: number; warning_count: number };
      narrative_sections: { observed_foundations: string; extrapolations: string; consequences: string };
    }>;
  } | null;
  rules_version: string;
  rules_sha256: string;
  protected_parameters: string[];
  rule_count: number;
  variant_multipliers?: Record<string, number>;
  rules?: D5RuleItem[];
  gate: {
    allowed: boolean;
    validation_gate_status: "validated" | "unvalidated_what_if" | "blocked";
    blockers: string[];
    reasons: string[];
  };
  benchmark_summary: {
    paired_reviewers: number;
    inter_annotator_kappa: number | null;
    overall_accuracy: number | null;
    split_leakage?: boolean;
    dataset_status?: string;
    benchmark_name?: string;
    dataset_sha256?: string;
    report_sha256?: string;
    predictor_version?: string;
    total_items?: number;
    paired_items?: number;
    by_challenge_tag?: Record<string, { total: number; correct: number; accuracy: number | null }>;
    recorded_by?: string;
    recorded_at?: string;
    notes?: string | null;
  } | null;
  benchmark_verification?: {
    valid: boolean;
    code: string | null;
    reason: string | null;
    dataset_sha256: string | null;
    report_sha256: string | null;
    predictor_version: string;
  };
  baseline_presets: Array<{ id: string; label: string; tagline: string; coverage_group: string }>;
}

export interface ExecutionMetricsResponse {
  schema_version: string;
  generated_at: string;
  interpretation_note: string;
  measurement_ready_for_baseline: boolean;
  recorded_events: {
    total: number;
    ledger_head: string | null;
    by_stage: Record<string, number>;
    by_outcome: Record<string, number>;
    by_actor_kind: Record<string, number>;
    by_intervention_kind: Record<string, number>;
    automated_attempt_count: number;
    unattended_completed_count: number;
    unattended_completion_rate: number | null;
    human_intervention_count: number;
    human_intervention_rate: number | null;
    gate_block_count: number;
    failure_count: number;
    skipped_count: number;
    median_duration_ms: number | null;
  };
  derived_ledger_activity: {
    snapshots: { total: number; complete: number; incomplete: number };
    source_attempts: { total: number; ok: number; error: number; skipped: number } | null;
    forecasts_v2: { total: number; open: number; resolved: number };
    topics: {
      total: number;
      proposed: number;
      approved: number;
      merged: number;
      rejected: number;
      review_decisions: number;
    };
    hypotheses: {
      total: number;
      candidate: number;
      edited: number;
      approved: number;
      rejected: number;
      expired: number;
      resolved: number;
      review_interventions: number;
    };
  };
}

export interface ResearchDecisionItem {
  schema_version: string;
  decision_id: string;
  recorded_at: string;
  mandate_id: string | null;
  mandate_version: number | null;
  mandate_sha256: string | null;
  action: string;
  outcome: "auto_approved" | "blocked" | "escalated" | "halted";
  exception_category: string | null;
  reason: string;
  sha256: string;
}

export interface MandateStatusResponse {
  valid: boolean;
  source_path: string;
  checked_at: string;
  exception_category: string | null;
  errors: string[];
  mandate_sha256: string | null;
  mandate: {
    mandate_id: string;
    mandate_version: number;
    status: string;
    effective_from: string;
    expires_at: string | null;
    owner: string;
    scope: {
      ontology_versions: string[];
      panel_version: string;
      panel_sha256: string;
      allowed_milestones: string[];
      allowed_store_paths: string[];
    };
    authority: {
      routine_actions: string[];
      governance_required_actions: string[];
      prohibited_actions: string[];
    };
    resource_budgets: {
      max_http_requests_per_cycle: number;
      max_wall_clock_seconds_per_cycle: number;
      max_llm_calls_per_cycle: number;
      max_embedding_calls_per_cycle: number;
      max_disk_delta_mb_per_week: number;
    };
    exception_policy: {
      max_consecutive_failed_cycles: number;
    };
  } | null;
  panel_match: {
    checked: boolean;
    ok: boolean;
    expected_version: string | null;
    expected_sha256: string | null;
    actual_version: string | null;
    actual_sha256: string | null;
  };
  decisions_summary: {
    total: number;
    head: string | null;
    by_outcome: Record<"auto_approved" | "blocked" | "escalated" | "halted", number>;
    by_exception_category: Record<string, number>;
    open_governance_exceptions: ResearchDecisionItem[];
    latest_entry: ResearchDecisionItem | null;
  };
}

export interface ResearchOpportunityItem {
  opportunity_id: string;
  trigger_key: string;
  family: "forecast_error_audit" | "evidence_coverage_gap" | "custom";
  detected_at: string;
  gap_summary: string;
  status: "open" | "queued" | "initiated" | "deferred" | "closed" | "rejected";
  linked_study_id?: string | null;
  priority: {
    score: number;
    severity: number;
    persistence_weeks: number;
    evidence_completeness: number;
  };
}

export interface ResearchAgendaItemView {
  opportunity_id: string;
  trigger_key: string;
  family: string;
  rank: number | null;
  score: number;
  disposition: "initiate" | "queued" | "deferred";
  disposition_reason: string;
  recommended_method: string | null;
}

export interface OpportunitiesResponse {
  valid: boolean;
  head: string | null;
  entries: number;
  active_count: number;
  total_opportunities: number;
  opportunities: ResearchOpportunityItem[];
  agenda: {
    max_active_studies: number;
    max_cycles_per_study: number;
    active_study_count: number;
    remaining_slots: number;
    selected_to_initiate: ResearchAgendaItemView[];
    queued: ResearchAgendaItemView[];
    deferred: ResearchAgendaItemView[];
  } | null;
}

export interface ResearchStudyItem {
  study_id: string;
  opportunity_id: string;
  family: string;
  protocol_id: string;
  selected_method: string;
  ontology_version: "1.0" | "2.0";
  status: "planned" | "running" | "continuing" | "closed_conclusive" | "closed_inconclusive" | "halted";
  started_at: string;
  closed_at: string | null;
  cycle_budget: number;
  cycles_used: number;
  closure_reason: string | null;
}

export interface StudiesResponse {
  valid: boolean;
  head: string | null;
  entries: number;
  active_count: number;
  total_studies: number;
  studies: ResearchStudyItem[];
}

export interface EpistemicInvestigationItem {
  investigation_id: string;
  disagreement_kind: "directional_conflict" | "model_disagreement" | "evidence_insufficiency";
  subject_key: string;
  consequentiality: "ordinary" | "consequential";
  status: "open" | "resolved_autonomous" | "deferred" | "escalated_exception";
  opened_at: string;
  updated_at: string;
  robustness_rating: "robust" | "sensitive" | "insufficient_data" | "not_applicable";
  sufficiency_status: "sufficient" | "marginal" | "insufficient";
  disposition_reason: string | null;
  linked_exception_id: string | null;
}

export interface InvestigationsResponse {
  valid: boolean;
  head: string | null;
  entries: number;
  total_investigations: number;
  counts: {
    open: number;
    resolved_autonomous: number;
    deferred: number;
    escalated_exception: number;
  };
  investigations: EpistemicInvestigationItem[];
}

export interface ExceptionRequestItem {
  exception_id: string;
  investigation_id: string;
  category:
    | "unresolved_contradiction"
    | "material_model_divergence"
    | "insufficient_high_stakes_evidence"
    | "mandate_boundary";
  severity: "low" | "medium" | "high" | "critical";
  summary: string;
  status: "open" | "approved_override" | "confirmed_defer" | "rejected" | "resolved";
  created_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
}

export interface ExceptionsResponse {
  valid: boolean;
  head: string | null;
  entries: number;
  open_count: number;
  total_exceptions: number;
  exceptions: ExceptionRequestItem[];
}

export function fmtNum(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return Number.isInteger(val) ? String(val) : val.toFixed(digits);
}

export function fmtPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `${(val * 100).toFixed(digits)}%`;
}

export function isOllamaModelInstalled(models: string[], requested: string): boolean {
  const norm = requested.trim().toLowerCase();
  if (!norm) return false;
  return models.some((raw) => {
    const candidate = raw.trim().toLowerCase();
    return (
      candidate === norm ||
      candidate === `${norm}:latest` ||
      (!norm.includes(":") && candidate.split(":")[0] === norm)
    );
  });
}
