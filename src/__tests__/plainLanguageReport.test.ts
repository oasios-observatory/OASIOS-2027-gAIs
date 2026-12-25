import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPlainLanguageReport,
  renderPlainLanguageMarkdown,
  renderPlainLanguageText,
} from "../utils/plainLanguageReport.ts";
import type { ReportDataPayload } from "../utils/reportAnalytics.ts";
import type { DistributionStat } from "../types.ts";

function stat(mean: number, min = 0, max = 1, n = 12, nEff = 10): DistributionStat {
  return {
    min,
    mean,
    median: mean,
    std_dev: 0.1,
    max,
    ci95_halfwidth: 0.05,
    ci95_lower: Math.max(min, mean - 0.05),
    ci95_upper: Math.min(max, mean + 0.05),
    n,
    n_eff: nEff,
  };
}

function makeFixturePayload(): ReportDataPayload {
  return {
    generated_at: "2026-12-23T22:00:00.000Z",
    provenance: {
      git_commit: "deadbeef",
      corpus_sha256: "abc123def456",
      snapshot_id: "snap-1",
      config_model: {
        provider: "deterministic",
        default_model: "oasios-deterministic-template-v2",
        temperature: null,
        top_p: null,
      },
      observed_models: [],
      signal_date_range: { min: "2026-01-01", max: "2026-12-23" },
      scenario_date_range: { min: "2026-01-01", max: "2026-12-23" },
      seeds_recorded: [],
      reproduction_steps: [],
      attribution: { author: "OASIOS team", license: "MIT" },
    },
    diagnostic_gate: {
      scope: "report",
      publication_state: "flagged",
      evaluated_at: "2026-12-23T22:00:00.000Z",
      similarity_algorithm_version: "quantity-jaccard-v2",
      thresholds: {
        evidence_min_n_eff: 3.0,
        top1_provenance_capture_max_pct: 35,
        max_semantic_warnings_validated: 0,
        max_boilerplate_rate_pct: 10,
        advisory_min_n_eff: 10,
      },
      metrics: {
        total_scenarios: 20,
        validated_scenarios: 19,
        rejected_scenarios: 1,
        evidence_scenarios: 8,
        evidence_n_eff: 6.4,
        batch_n_eff: 14.2,
        top1_provenance_capture_pct: 25,
        top1_signal_id: "sig-1",
        top1_signal_title: "Compute Expansion",
        semantic_warnings_on_validated: 0,
        boilerplate_scenarios: 0,
        boilerplate_rate_pct: 0,
        template_overlap_scenarios: 4,
      },
      blocking_reasons: [],
      flag_reasons: [],
      can_resample: false,
      resample_recommended: false,
      persisted_for_audit: true,
    },
    summary: {
      experiments: 3,
      parameter_sets: 20,
      scenarios: 20,
      n_eff_total: 14.2,
      validated_scenarios: 19,
      raw_first_pass_scenarios: 16,
      raw_first_pass_rate: 80,
      post_repair_pass_rate: 95,
      well_formed_scenarios: 19,
      well_formed_rate: 95,
      rejected_scenarios: 1,
      validation_pass_rate: 95,
      rejection_rate: 5,
      signals: 40,
      active_sources: 8,
      independence_groups: 6,
      high_impact_signals: 10,
      provenance_links: 24,
      distinct_regimes: 4,
      validated_trends: 3,
      total_repairs_applied: 5,
      calibration_runs: 1,
    },
    signal_analysis: {
      summary: {
        total_signals: 40,
        high_impact_count: 10,
        active_sources: 8,
        independence_groups: 6,
        mean_relevance: 0.61,
        mean_confidence: 0.68,
        evidence_linked_count: 15,
        residual_unclassified_count: 12,
        residual_unclassified_share_pct: 30,
      },
      classifier_benchmark: {
        benchmark_name: "OASIOS-External-Eval-v1",
        benchmark_version: "1.0.0",
        classifier_version: "rules-v3",
        classifier_sha256: "99887766554433221100",
        total_cases: 188,
        overall_accuracy_pct: 62.2,
        primary_accuracy_pct: 62.2,
        ai_domain_accuracy_pct: 71.0,
        noise_rejection_rate_pct: 82.0,
        macro_f1_pct: 70.8,
        macro_f1_substantive_pct: 69.2,
        micro_f1_pct: 69.7,
        bootstrap_ci95: {
          iterations: 400,
          seed: 42,
          macro_f1_pct: [65.3, 75.9],
          macro_f1_substantive_pct: [63.5, 74.8],
          micro_f1_pct: [65.0, 74.1],
          primary_accuracy_pct: [55.2, 69.0],
        },
        leakage_audit: {
          status: "pass",
          self_authored_fixture_excluded: true,
          duplicate_titles_count: 0,
          exact_content_duplicates_count: 0,
          notes: [],
        },
        ai_context_gate: {
          ai_positive_count: 154,
          non_ai_count: 34,
          true_positives: 148,
          false_negatives: 6,
          false_positives: 4,
          true_negatives: 30,
          false_negative_rate_pct: 3.9,
          false_positive_rate_pct: 11.8,
          max_allowed_fnr_pct: 7,
        },
        per_class: [],
        misclassified_cases: [],
      },
      classifications: [],
      scatter_points: [],
      source_breakdown: [],
      timeline: [],
      trends: [],
      trend_validation: {
        validator_name: "OntologyTrendValidator",
        total_signals_analyzed: 40,
        ontology_concepts_checked: 14,
        validated_count: 3,
        rejected_candidate_count: 1,
        filtered_noise_terms_count: 0,
        rejected_noise_sample: [],
        rejected_concepts: [],
      },
      exemplar_signals: [],
    },
    scenario_analysis: {
      speculative_count: 6,
      evidence_count: 8,
      genetic_count: 6,
      controlled_count: 2,
      method_summary: {
        speculative: {
          count: 6,
          n_eff: 5.1,
          diversity_ratio: 0.85,
          validated_count: 6,
          distinct_regimes: 3,
          within_group_dispersion: 0.2,
          avg_horizon: 15,
          avg_decisiveness: 0.55,
          avg_alignment_maturity: 0.52,
          avg_deception_risk: 0.34,
          avg_productivity: 4.5,
        },
        evidence_based: {
          count: 8,
          n_eff: 6.4,
          diversity_ratio: 0.8,
          validated_count: 7,
          distinct_regimes: 3,
          within_group_dispersion: 0.18,
          avg_horizon: 11,
          avg_decisiveness: 0.62,
          avg_alignment_maturity: 0.6,
          avg_deception_risk: 0.3,
          avg_productivity: 5.1,
        },
        genetic: {
          count: 6,
          n_eff: 4.9,
          diversity_ratio: 0.82,
          validated_count: 6,
          distinct_regimes: 3,
          within_group_dispersion: 0.24,
          avg_horizon: 13,
          avg_decisiveness: 0.68,
          avg_alignment_maturity: 0.58,
          avg_deception_risk: 0.4,
          avg_productivity: 6.2,
        },
      },
      parameter_comparison: [
        {
          key: "horizon_years",
          label: "Target Horizon",
          unit: "yrs",
          normalized: false,
          all: stat(12.8, 4, 30, 20, 14.2),
          speculative: stat(15.0, 5, 30, 6, 5.1),
          evidence_based: stat(11.0, 4, 22, 8, 6.4),
        },
        {
          key: "alignment_maturity",
          label: "Alignment Maturity",
          unit: "",
          normalized: true,
          all: stat(0.57, 0.2, 0.9, 20, 14.2),
          speculative: stat(0.52, 0.2, 0.85, 6, 5.1),
          evidence_based: stat(0.6, 0.35, 0.9, 8, 6.4),
        },
      ],
      correlation_matrix: {
        dimensions: [],
        values: [],
        top_pairs: [{ dim_a: "alignment_maturity", dim_b: "deception_risk", r: -0.62, rho: -0.58 }],
      },
      phase_space_points: [],
      emergence_modes: [],
      takeoff_speeds: [],
      regime_tags: [],
      provenance_impact: [],
      validation_stages: [],
      calibration_reports: [],
      calibration_series: [],
    },
    external_validity: {
      total_questions: 5,
      open_count: 4,
      resolved_count: 1,
      prospective_total_count: 3,
      prospective_resolved_count: 1,
      backfill_resolved_count: 0,
      ambiguous_count: 0,
      mean_brier_score: 0.14,
      brier_skill_score: 0.44,
      backfill_brier_score: null,
      calibration_bins: [],
      calibration_status: "preliminary",
      note: "Preliminary only.",
      scorecards: [],
    },
    exemplar_scenarios: [],
    scenarios: [],
  };
}

test("buildPlainLanguageReport preserves exact metrics while explaining them in plain English", () => {
  const report = buildPlainLanguageReport(makeFixturePayload(), { focus: "full" });
  const md = renderPlainLanguageMarkdown(report);
  const txt = renderPlainLanguageText(report);

  // All 6 core sections + technical traceability appendix exist
  assert.match(md, /## 1\. Overview/);
  assert.match(md, /## 2\. Key Findings/);
  assert.match(md, /## 3\. Detailed Analysis/);
  assert.match(md, /## 4\. What the Results Mean/);
  assert.match(md, /## 5\. Limitations and Cautions/);
  assert.match(md, /## 6\. Overall Conclusion/);
  assert.match(md, /## Technical Notes & Traceability/);

  // Exact numeric values preserved
  assert.match(md, /70\.8%/);
  assert.match(md, /65\.3%–75\.9%/);
  assert.match(md, /69\.7%/);
  assert.match(md, /62\.2%/);
  assert.match(md, /3\.9%/);
  assert.match(md, /14\.2/);
  assert.match(md, /95\.0%/);
  assert.match(md, /80\.0%/);

  // Hashes & versions preserved inside Technical Notes (not cluttering main overview/findings)
  assert.ok(report.technicalNotes.some((n) => n.value.includes("99887766554433221100")));
  assert.ok(report.technicalNotes.some((n) => n.value.includes("abc123def456")));
  assert.ok(report.technicalNotes.some((n) => n.value.includes("quantity-jaccard-v2")));
  assert.ok(!report.overview.join(" ").includes("99887766554433221100"));

  // Epistemic guardrails: strong/emerging/speculative/weak guide & non-causal correlation language
  assert.ok(report.evidenceGuide.some((g) => g.tier === "strong"));
  assert.ok(report.evidenceGuide.some((g) => g.tier === "emerging"));
  assert.ok(report.evidenceGuide.some((g) => g.tier === "speculative"));
  assert.ok(report.evidenceGuide.some((g) => g.tier === "weak"));
  assert.match(md, /does not prove real-world cause and effect/i);
  assert.match(md, /controlled scenario\(s\) are deliberately excluded/i);

  // Plain-text rendering strips markdown headings cleanly
  assert.ok(!txt.includes("## 1. Overview"));
  assert.ok(txt.includes("70.8%"));
});

test("buildPlainLanguageReport supports focused views and handles missing optional sections", () => {
  const minimal: ReportDataPayload = {
    generated_at: "2026-12-23T22:00:00.000Z",
    summary: {
      experiments: 1,
      parameter_sets: 3,
      scenarios: 3,
      validated_scenarios: 3,
      rejected_scenarios: 0,
      validation_pass_rate: 100,
      signals: 0,
      active_sources: 0,
      high_impact_signals: 0,
      provenance_links: 0,
      distinct_regimes: 1,
      validated_trends: 0,
      total_repairs_applied: 0,
      calibration_runs: 0,
    },
    signal_analysis: {
      summary: {
        total_signals: 0,
        high_impact_count: 0,
        active_sources: 0,
        mean_relevance: 0,
        mean_confidence: 0,
        evidence_linked_count: 0,
      },
      classifications: [],
      scatter_points: [],
      source_breakdown: [],
      timeline: [],
      trends: [],
      trend_validation: {
        validator_name: "OntologyTrendValidator",
        total_signals_analyzed: 0,
        ontology_concepts_checked: 0,
        validated_count: 0,
        rejected_candidate_count: 0,
        filtered_noise_terms_count: 0,
        rejected_noise_sample: [],
        rejected_concepts: [],
      },
      exemplar_signals: [],
    },
    scenario_analysis: {
      speculative_count: 3,
      evidence_count: 0,
      genetic_count: 0,
      method_summary: {
        speculative: {
          count: 3,
          n_eff: 2.5,
          diversity_ratio: 0.83,
          validated_count: 3,
          distinct_regimes: 1,
          within_group_dispersion: 0.1,
          avg_horizon: 12,
          avg_decisiveness: 0.5,
          avg_alignment_maturity: 0.5,
          avg_deception_risk: 0.3,
          avg_productivity: 3.5,
        },
        evidence_based: {
          count: 0,
          n_eff: 0,
          diversity_ratio: 0,
          validated_count: 0,
          distinct_regimes: 0,
          within_group_dispersion: 0,
          avg_horizon: 0,
          avg_decisiveness: 0,
          avg_alignment_maturity: 0,
          avg_deception_risk: 0,
          avg_productivity: 0,
        },
        genetic: {
          count: 0,
          n_eff: 0,
          diversity_ratio: 0,
          validated_count: 0,
          distinct_regimes: 0,
          within_group_dispersion: 0,
          avg_horizon: 0,
          avg_decisiveness: 0,
          avg_alignment_maturity: 0,
          avg_deception_risk: 0,
          avg_productivity: 0,
        },
      },
      parameter_comparison: [],
      correlation_matrix: { dimensions: [], values: [], top_pairs: [] },
      phase_space_points: [],
      emergence_modes: [],
      takeoff_speeds: [],
      regime_tags: [],
      provenance_impact: [],
      validation_stages: [],
      calibration_reports: [],
      calibration_series: [],
    },
    exemplar_scenarios: [],
    scenarios: [],
  };

  const signalsOnly = buildPlainLanguageReport(minimal, { focus: "signals" });
  assert.ok(signalsOnly.detailedSections.every((s) => s.id === "plain-signals"));
  const md = renderPlainLanguageMarkdown(signalsOnly);
  assert.doesNotMatch(md, /NaN|undefined/);
});

test("plain-language report emits lag post-selection warning when best_lag_days is present", () => {
  const withLag = makeFixturePayload();
  withLag.time_series_dynamics = {
    parameters: {
      bucket: "week",
      window_days: 365,
      rolling_window_bins: 4,
      include_residual: false,
      exclude_unverified: false,
      z_threshold: 2.5,
      cusum_threshold: 4,
      max_lag_days: 60,
      lag_step_days: 7,
      min_overlap: 8,
      data_origin_scope: "verified_external",
    },
    date_range: { start: "2026-01-01", end: "2026-12-23" },
    summary: {
      total_raw_signals: 20,
      total_deduplicated_signals: 20,
      total_duplicates_excluded: 0,
      total_buckets: 12,
      non_empty_buckets: 12,
      mean_count_per_bucket: 1.7,
      mean_diversity_adjusted_per_bucket: 1.5,
      distinct_sources: 5,
      distinct_independence_groups: 4,
      unverified_share_pct: 0,
      velocity_count: { slope_per_bucket: 0.1, slope_per_day: 0.01, r_squared: 0.2, direction: "up" },
      velocity_diversity_adjusted: { slope_per_bucket: 0.1, slope_per_day: 0.01, r_squared: 0.2, direction: "up" },
    },
    series: [],
    feed_coverage_bias: [],
    changepoints: [],
    cross_correlations: [
      {
        status: "ok",
        reason: null,
        indicator_id: "test_indicator",
        data_origin: "verified_external",
        max_overlap_n: 12,
        min_overlap: 8,
        best_lag_days: 14,
        best_spearman_rho: 0.42,
        best_pearson_r: 0.39,
      },
    ],
    illustrative_seed_excluded_count: 0,
    methodology_note: "test note",
  };
  const report = buildPlainLanguageReport(withLag);
  const md = renderPlainLanguageMarkdown(report);
  assert.match(md, /scanning many time lags/i);

  withLag.time_series_dynamics.cross_correlations[0].post_selection_warning = false;
  const suppressed = buildPlainLanguageReport(withLag);
  assert.doesNotMatch(renderPlainLanguageMarkdown(suppressed), /scanning many time lags/i);
});

