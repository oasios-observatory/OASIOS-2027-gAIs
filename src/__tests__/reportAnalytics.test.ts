import test from "node:test";
import assert from "node:assert/strict";
import {
  FIGURE_3A_X_AXIS,
  FIGURE_3A_Y_AXIS,
  buildCrossMethodInsight,
  buildLimitationsGuide,
  buildObservatoryHealth,
  buildPhasedScenarioBriefings,
  buildReportExplanations,
  computeTrajectoryUncertaintySummary,
  formatOptimizerFormula,
  selectExemplarScenarios,
  type EnrichedScenarioItem,
  type ReportDataPayload,
} from "../utils/reportAnalytics.ts";
import type { DistributionStat, MethodSummaryCohort } from "../types.ts";

function makeStat(mean: number, min = 0, max = 1, nEff = 12): DistributionStat {
  return {
    min,
    mean,
    median: mean,
    std_dev: 0.12,
    max,
    ci95_halfwidth: 0.06,
    ci95_lower: Math.max(min, mean - 0.06),
    ci95_upper: Math.min(max, mean + 0.06),
    n: nEff,
    n_eff: nEff,
  };
}

function makeCohort(count: number, nEff: number, disp = 0.18): MethodSummaryCohort {
  return {
    count,
    n_eff: nEff,
    diversity_ratio: Math.round((nEff / Math.max(1, count)) * 100) / 100,
    validated_count: count,
    distinct_regimes: 3,
    within_group_dispersion: disp,
    avg_horizon: 14,
    avg_decisiveness: 0.65,
    avg_alignment_maturity: 0.58,
    avg_deception_risk: 0.34,
    avg_productivity: 5.5,
  };
}

function makeScenario(
  id: string,
  method: "speculative" | "evidence_based" | "genetic" | "multi_asi",
  overrides: {
    horizon?: number;
    align?: number;
    deception?: number;
    race?: number;
    prod?: number;
    enforce?: number;
    confidence?: number;
    flashpoint?: number;
    regime?: "logistic_takeoff" | "discontinuous_jump" | "s_curve_diffusion" | "oscillatory_deterrence";
    hasWildcardBranch?: boolean;
  } = {}
): EnrichedScenarioItem {
  const horizon = overrides.horizon ?? 12;
  const align = overrides.align ?? 0.6;
  const deception = overrides.deception ?? 0.32;
  const race = overrides.race ?? 0.58;
  const prod = overrides.prod ?? 4.8;
  const enforce = overrides.enforce ?? 0.55;
  const conf = overrides.confidence ?? 0.72;
  const flash = overrides.flashpoint ?? 0.44;
  const regime = overrides.regime ?? "logistic_takeoff";

  return {
    id,
    experiment_id: "exp-1",
    parameter_set_id: `ps-${id}`,
    title: `Scenario ${id}`,
    summary: "Executive summary of transition dynamics.",
    narrative: "Narrative text.",
    generation_method: method,
    model_name: "oasios-deterministic-template-v2",
    prompt_version: "v2",
    random_seed: 101,
    status: "validated",
    created_at: "2026-04-01T00:00:00.000Z",
    experiment_name: "Baseline Suite",
    linked_signals:
      method === "evidence_based"
        ? [
            {
              signal_id: "sig-1",
              title: "Frontier Compute Expansion",
              classification: "compute_infrastructure",
              relevance_score: 0.88,
              relationship_description: "Anchored catalyst",
              influence_weight: 0.65,
            },
          ]
        : [],
    validation_checks_count: 2,
    validation_warnings_count: 0,
    structured_data: {
      ai_capability_progression: {
        pace: "rapid",
        recursive_self_improvement_rate: 0.54,
        horizon_years: horizon,
      },
      technological_development: {
        compute_scaling: "exponential",
        algorithmic_efficiency_gain: 0.6,
        hardware_bottleneck: "energy",
      },
      ai_architecture: {
        paradigm: "world_model_agents",
        agentic_autonomy: 0.68,
        interpretability_level: 0.5,
      },
      economic_transformation: {
        automation_displacement: 0.52,
        productivity_multiplier: prod,
        distribution_model: "universal_basic_income",
      },
      governance_regime: {
        regulatory_model: "international_treaty",
        enforcement_capacity: enforce,
        international_coordination: "multilateral_partial",
      },
      alignment_and_control: {
        alignment_maturity: align,
        corrigibility: "conditionally_stable",
        deception_risk: deception,
      },
      geopolitical_competition: {
        race_intensity: race,
        polarity: "bipolar",
        espionage_and_proliferation: "moderate_leakage",
      },
      human_ai_relationship: {
        integration_mode: "cognitive_augmentation",
        human_agency_preservation: 0.71,
        societal_trust: 0.56,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: 0.44,
        frontier_actor_count: 6,
      },
      asi_emergence: {
        emergence_mode: "distributed_collective_intelligence",
        takeoff_speed: "moderate_years",
        strategic_decisiveness: 0.64,
      },
    },
    assembled_data: {
      scenario: {
        title: `Scenario ${id}`,
        executive_summary: "Structured future scenario narrative.",
        target_horizon_years: horizon,
        emergence_profile: {
          mode: "distributed_collective_intelligence",
          takeoff_speed: "moderate_years",
          capability_pace: "rapid",
          strategic_decisiveness: 0.64,
        },
        narrative_arcs: {
          catalyst: "Catalyst prose.",
          acceleration: "Acceleration prose.",
          inflection_point: "Inflection prose.",
          stabilization: "Stabilization prose.",
        },
        implications: {
          economic: "Economic prose.",
          geopolitical: "Geopolitical prose.",
          societal: "Societal prose.",
          alignment: "Alignment prose.",
        },
        wildcards: ["Wildcard Alpha", "Wildcard Beta"],
        regime_tags: ["governed_transition"],
      },
      validation: {
        passed: true,
        termination_reason: "converged",
        iterations: 1,
        repairs_applied: 0,
      },
      provenance: overrides.hasWildcardBranch
        ? {
            counterfactual_branch: {
              parent_scenario_id: "sc-spec",
              parent_title: "Parent",
              wildcard_id: "wc-1",
              shock_title: "Compute Embargo",
              shock_category: "compute_shock",
              shock_plausibility: 0.42,
              trigger_condition: "Supply cap",
              timeline_window: "2028-2031",
              mutations_applied: [],
              parameter_repairs: [],
            },
          }
        : undefined,
      uncertainty_quantification: {
        schema_version: "1.0",
        epistemic_regime: method === "evidence_based" ? "evidence_anchored" : "speculative_prior",
        overall_confidence: conf,
        mean_interval_width: 0.24,
        empirical_coverage_ratio: method === "evidence_based" ? 0.55 : 0.1,
        epistemic_breakdown: {
          empirical_signal: method === "evidence_based" ? 8 : 2,
          structural_prior: 4,
          speculative: method === "speculative" ? 10 : 4,
          evolved_hybrid: method === "genetic" ? 6 : 0,
          ecosystem_derived: method === "multi_asi" ? 5 : 0,
        },
        entries: [],
      },
      trajectory: {
        schema_version: "1.0",
        start_year: 2026,
        horizon_years: horizon,
        end_year: 2026 + horizon,
        transition_regime: regime,
        peak_flashpoint_risk: flash,
        peak_flashpoint_year: 2026 + Math.floor(horizon * 0.6),
        max_alignment_lag: 0.21,
        phases: [],
        inflection_events: [],
        causal_links: [],
      },
    },
  };
}

function makeReportPayload(scenarios: EnrichedScenarioItem[]): ReportDataPayload {
  return {
    generated_at: "2026-04-01T00:00:00.000Z",
    summary: {
      experiments: 4,
      parameter_sets: scenarios.length,
      scenarios: scenarios.length,
      n_eff_total: 24,
      validated_scenarios: scenarios.length,
      well_formed_scenarios: scenarios.length,
      rejected_scenarios: 0,
      validation_pass_rate: 100,
      well_formed_rate: 100,
      rejection_rate: 0,
      signals: 18,
      active_sources: 5,
      independence_groups: 5,
      high_impact_signals: 8,
      provenance_links: 6,
      distinct_regimes: 3,
      validated_trends: 3,
      total_repairs_applied: 1,
      calibration_runs: 1,
      non_mock_calibration_runs: 1,
    },
    signal_analysis: {
      summary: {
        total_signals: 18,
        high_impact_count: 8,
        active_sources: 5,
        mean_relevance: 0.66,
        mean_confidence: 0.72,
        evidence_linked_count: 6,
      },
      classifications: [
        {
          classification: "compute_infrastructure",
          count: 8,
          share: 44.4,
          mean_relevance: 0.74,
          mean_confidence: 0.78,
          mean_keyword_score: 0.6,
        },
      ],
      scatter_points: [],
      timeline: [],
      source_breakdown: [
        {
          source_name: "arXiv",
          count: 10,
          share: 55.6,
          mean_relevance: 0.75,
          mean_confidence: 0.8,
          top_classification: "compute_infrastructure",
          review_status: "preprint",
        },
      ],
      trends: [
        {
          topic: "Compute Scaling",
          signal_count: 8,
          share: 0.44,
          mean_relevance: 0.74,
          classifications: ["compute_infrastructure"],
        },
      ],
      trend_validation: {
        validator_name: "OntologyTrendValidator",
        total_signals_analyzed: 18,
        ontology_concepts_checked: 14,
        validated_count: 3,
        rejected_candidate_count: 1,
        filtered_noise_terms_count: 2,
        rejected_noise_sample: [],
        rejected_concepts: [],
      },
      exemplar_signals: [],
    },
    scenario_analysis: {
      speculative_count: 8,
      evidence_count: 12,
      genetic_count: 10,
      multi_asi_count: 4,
      method_summary: {
        speculative: makeCohort(8, 7.5),
        evidence_based: makeCohort(12, 11.2),
        genetic: makeCohort(10, 9.4),
        multi_asi: makeCohort(4, 3.8),
      },
      parameter_comparison: [
        {
          key: "horizon_years",
          label: "Target Horizon",
          unit: "y",
          normalized: false,
          all: makeStat(13, 4, 35, 24),
          speculative: makeStat(15, 5, 35, 7.5),
          evidence_based: makeStat(11, 4, 24, 11.2),
          genetic: makeStat(14, 6, 30, 9.4),
        },
        {
          key: "alignment_maturity",
          label: "Alignment Maturity",
          unit: "",
          normalized: true,
          all: makeStat(0.62, 0.2, 0.9, 24),
          speculative: makeStat(0.55, 0.2, 0.85, 7.5),
          evidence_based: makeStat(0.68, 0.4, 0.9, 11.2),
          genetic: makeStat(0.71, 0.45, 0.9, 9.4),
        },
        {
          key: "agentic_autonomy",
          label: "Agentic Autonomy",
          unit: "",
          normalized: true,
          all: makeStat(0.66, 0.2, 0.95, 24),
          speculative: makeStat(0.6, 0.2, 0.9, 7.5),
          evidence_based: makeStat(0.65, 0.3, 0.9, 11.2),
          genetic: makeStat(0.74, 0.4, 0.95, 9.4),
        },
        {
          key: "human_agency_preservation",
          label: "Human Agency",
          unit: "",
          normalized: true,
          all: makeStat(0.68, 0.2, 0.92, 24),
          speculative: makeStat(0.66, 0.25, 0.9, 7.5),
          evidence_based: makeStat(0.7, 0.35, 0.92, 11.2),
          genetic: makeStat(0.67, 0.3, 0.88, 9.4),
        },
        {
          key: "deception_risk",
          label: "Deception Risk",
          unit: "",
          normalized: true,
          all: makeStat(0.32, 0.1, 0.8, 24),
          speculative: makeStat(0.34, 0.1, 0.75, 7.5),
          evidence_based: makeStat(0.28, 0.1, 0.65, 11.2),
          genetic: makeStat(0.38, 0.15, 0.8, 9.4),
        },
        {
          key: "productivity_multiplier",
          label: "Productivity Multiplier",
          unit: "x",
          normalized: false,
          all: makeStat(5.4, 1.5, 16, 24),
          speculative: makeStat(5.0, 1.5, 14, 7.5),
          evidence_based: makeStat(5.5, 2.0, 15, 11.2),
          genetic: makeStat(6.2, 2.5, 16, 9.4),
        },
      ],
      correlation_matrix: {
        dimensions: [],
        values: [],
        top_pairs: [],
      },
      phase_space_points: [],
      emergence_modes: [],
      takeoff_speeds: [],
      regime_tags: [],
      provenance_impact: [],
      validation_stages: [
        {
          stage: "schema",
          checks: 10,
          passed: 10,
          errors: 0,
          warnings: 0,
          pass_rate: 100,
        },
      ],
      calibration_reports: [],
      calibration_series: [],
    },
    exemplar_scenarios: [],
    scenarios,
  };
}

test("selectExemplarScenarios selects distinct role exemplars up to targetCount", () => {
  const scenarios = [
    makeScenario("sc-gov", "evidence_based", { align: 0.92, enforce: 0.9, deception: 0.1 }),
    makeScenario("sc-fast", "speculative", { horizon: 3 }),
    makeScenario("sc-risk", "genetic", { deception: 0.88, race: 0.94, align: 0.18 }),
    makeScenario("sc-long", "speculative", { horizon: 44 }),
    makeScenario("sc-prod", "genetic", { prod: 17.5 }),
    makeScenario("sc-multi", "multi_asi", { align: 0.55 }),
  ];

  const picked = selectExemplarScenarios(scenarios, 5);
  assert.equal(picked.length, 5);
  const uniqueIds = new Set(picked.map((p) => p.id));
  assert.equal(uniqueIds.size, 5);
  assert.equal(picked[0].exemplar_role, "Strongest Governance");
  assert.ok(picked.some((p) => p.exemplar_role === "Extreme: Earliest Horizon"));
});

test("computeTrajectoryUncertaintySummary aggregates epistemic counts, regimes, and by_method metrics", () => {
  const scenarios = [
    makeScenario("s1", "speculative", {
      confidence: 0.55,
      flashpoint: 0.35,
      regime: "s_curve_diffusion",
    }),
    makeScenario("s2", "evidence_based", {
      confidence: 0.85,
      flashpoint: 0.5,
      regime: "logistic_takeoff",
    }),
    makeScenario("s3", "evidence_based", {
      confidence: 0.75,
      flashpoint: 0.7,
      regime: "discontinuous_jump",
    }),
  ];

  const summary = computeTrajectoryUncertaintySummary(scenarios, null);
  assert.ok(summary !== null);
  assert.equal(summary.scenarios_covered, 3);
  assert.equal(summary.by_method.length, 2);
  assert.ok(summary.mean_overall_confidence > 0.65);
  assert.ok(summary.epistemic_source_counts.empirical_signal > 0);
  const evRow = summary.by_method.find((m) => m.method === "evidence_based");
  assert.ok(evRow && evRow.count === 2);
  assert.equal(evRow?.mean_confidence, 0.8);
});

test("buildCrossMethodInsight, buildObservatoryHealth, buildPhasedScenarioBriefings, and buildLimitationsGuide stay consistent", () => {
  const scenarios = [
    makeScenario("s1", "speculative"),
    makeScenario("s2", "evidence_based"),
    makeScenario("s3", "genetic"),
  ];
  const payload = makeReportPayload(scenarios);

  const cross = buildCrossMethodInsight(payload);
  assert.equal(cross.comparisonPair, "genetic_vs_evidence");
  assert.equal(cross.metrics.length, 4);

  const health = buildObservatoryHealth(payload);
  assert.ok(health.toolDiagnostics.length >= 4);
  assert.equal(health.worldSignalCoverage.length, 3);
  assert.match(health.summaryText, /Observatory health is/);

  const exemplars = selectExemplarScenarios(scenarios, 3);
  const briefings = buildPhasedScenarioBriefings(exemplars);
  assert.equal(briefings.length, 3);
  assert.equal(briefings[0].phases.length, 5);
  assert.equal(briefings[0].implicationsSummary.length, 3);

  const guide = buildLimitationsGuide(payload);
  assert.equal(guide.items.length, 4);
  assert.match(guide.scopeNote, /3 scenarios/);
});

test("Table 0A aligns row statuses with blocked diagnostic gate, moves repairs/scen into Observed, and adds calibration dates", () => {
  const scenarios = [
    makeScenario("s1", "speculative"),
    makeScenario("s2", "evidence_based"),
    makeScenario("s3", "genetic"),
  ];
  const payload = makeReportPayload(scenarios);
  payload.summary.total_repairs_applied = 9; // 3.00 repairs/scen
  payload.scenario_analysis.method_summary.evidence_based.n_eff = 2.4;
  payload.scenario_analysis.provenance_concentration = {
    total_links: 10,
    unique_signals_linked: 3,
    top1_signal_id: "sig-1",
    top1_signal_title: "Compute Signal",
    top1_links: 5,
    top1_link_share_pct: 50,
    top1_evidence_capture_pct: 52,
    top3_link_share_pct: 100,
    herfindahl_hhi: 0.34,
    differential_shift_detected: true,
    align_spread: 0.12,
    dec_spread: 0.08,
    diagnostic_note: "Concentrated on sig-1",
  };
  payload.scenario_analysis.calibration_summary = {
    non_mock_runs: 2,
    mock_runs_excluded: 1,
    non_mock_scenarios: 22,
    mock_scenarios_excluded: 3,
    weighted_first_pass_pct: 95.4,
    weighted_latency_sec: 107.71,
    earliest_date: "2026-11-18",
    latest_date: "2026-11-24",
    date_range: "2026-11-18..2026-11-24",
    by_model: [
      {
        model: "qwen3:8b",
        mode: "structured_json",
        runs: 2,
        total_scenarios: 22,
        weighted_first_pass_pct: 95.4,
        weighted_latency_sec: 107.71,
      },
    ],
  };
  payload.diagnostic_gate = {
    scope: "report",
    publication_state: "blocked",
    evaluated_at: "2026-11-24T00:00:00Z",
    can_resample: true,
    resample_recommended: true,
    persisted_for_audit: true,
    blocking_reasons: [
      {
        code: "TOP1_CAPTURE_EXCEEDED",
        metric: "top1_provenance_capture_pct",
        severity: "blocking",
        operator: ">",
        observed: 52,
        threshold: 40,
        message: "Top-1 provenance capture (52%) exceeds 40% cap.",
      },
      {
        code: "EVIDENCE_NEFF_LOW",
        metric: "evidence_n_eff",
        severity: "blocking",
        operator: "<",
        observed: 2.4,
        threshold: 3.0,
        message: "Evidence n_eff (2.4) below 3.0.",
      },
    ],
    flag_reasons: [],
    thresholds: {
      evidence_min_n_eff: 3.0,
      advisory_min_n_eff: 10,
      top1_provenance_capture_max_pct: 40,
      max_semantic_warnings_validated: 0,
      max_boilerplate_rate_pct: 25,
    },
    metrics: {
      total_scenarios: 3,
      validated_scenarios: 3,
      rejected_scenarios: 0,
      evidence_scenarios: 1,
      evidence_n_eff: 2.4,
      batch_n_eff: 2.4,
      top1_provenance_capture_pct: 52,
      top1_signal_id: "sig-1",
      top1_signal_title: "Compute Signal",
      semantic_warnings_on_validated: 0,
      boilerplate_scenarios: 0,
      boilerplate_rate_pct: 0,
    },
  };

  const health = buildObservatoryHealth(payload);
  const provRow = health.toolDiagnostics.find((r) => r.label === "Evidence Provenance Concentration");
  const nEffRow = health.toolDiagnostics.find((r) => r.label === "Cohort Effective Sample Size (n_eff)");
  const calRow = health.toolDiagnostics.find((r) => r.label === "Non-Mock Calibration & Repair Load");

  assert.equal(provRow?.status, "Critical");
  assert.equal(nEffRow?.status, "Critical");
  assert.ok(calRow);
  assert.match(calRow.value, /3\.00 repairs\/scen/);
  assert.equal(calRow.benchmark, ">=90% valid | <1.0 rep/scen");
  assert.doesNotMatch(calRow.benchmark, /repairs\/scen/);
  assert.match(calRow.note, /As of 2026-11-24 \(2026-11-18\.\.2026-11-24\)/);
});

test("Executive Synthesis separates horizon from deception risk, uses ASCII rho, and gates (>100%) on mention share", () => {
  const scenarios = [
    makeScenario("s1", "speculative"),
    makeScenario("s2", "evidence_based"),
    makeScenario("s3", "genetic"),
  ];
  const payload = makeReportPayload(scenarios);
  payload.scenario_analysis.correlation_matrix.top_pairs = [
    { dim_a: "alignment_maturity", dim_b: "deception_risk", r: -0.62, rho: -0.58 },
  ];
  payload.scenario_analysis.calibration_summary = {
    non_mock_runs: 2,
    mock_runs_excluded: 0,
    non_mock_scenarios: 22,
    mock_scenarios_excluded: 0,
    weighted_first_pass_pct: 95.4,
    weighted_latency_sec: 107.71,
    earliest_date: "2026-11-18",
    latest_date: "2026-11-24",
    date_range: "2026-11-18..2026-11-24",
    by_model: [],
  };

  // Case 1: mention share <= 100% -> omit (>100%)
  payload.signal_analysis.trend_validation.is_overlapping = true;
  payload.signal_analysis.trend_validation.total_mention_share_pct = 91.8;

  const crossGen = buildCrossMethodInsight(payload);
  assert.doesNotMatch(crossGen.insightNarrative, /\(\d+\.\dy vs\. \d+\.\dy horizon\)/);
  assert.match(crossGen.insightNarrative, /on deception risk \(\d+\.\d{3} vs\. \d+\.\d{3}\)/);
  assert.match(crossGen.insightNarrative, /on target horizon \(\d+\.\dy vs\. \d+\.\dy\)/);

  const explSub100 = buildReportExplanations(payload, scenarios, [], "all");
  assert.match(explSub100.signalTable, /sum to 91\.8%/);
  assert.doesNotMatch(explSub100.signalTable, /\(>100%\)/);
  assert.doesNotMatch(explSub100.correlationAndProvenanceGraph, /\u03C1/);
  assert.match(explSub100.correlationAndProvenanceGraph, /rho = -0\.580/);
  assert.match(explSub100.calibrationGraph, /as of 2026-11-24, window 2026-11-18\.\.2026-11-24/);
  assert.match(explSub100.calibrationTable, /Repair Calls counts post-generation validation retry re-prompts/);

  // Case 2: mention share > 100% -> include (>100%)
  payload.signal_analysis.trend_validation.total_mention_share_pct = 118.4;
  const explOver100 = buildReportExplanations(payload, scenarios, [], "all");
  assert.match(explOver100.signalTable, /sum to 118\.4% \(>100%\)/);
});

test("Phase 2 regressions: Figure 3A commentary matches actual axes, executiveSynthesis splits into 3 paragraphs, and optimizer formulas stay distinct", () => {
  const scenarios = [
    makeScenario("s1", "speculative"),
    makeScenario("s2", "evidence_based"),
    makeScenario("s3", "genetic"),
  ];
  const payload = makeReportPayload(scenarios);
  const expl = buildReportExplanations(payload, scenarios, [], "all");

  // Figure 3A axis labels & commentary stay coupled
  assert.ok(
    expl.phaseSpaceAndRegimeGraph.includes(`${FIGURE_3A_X_AXIS} vs. ${FIGURE_3A_Y_AXIS}`),
    `Expected Figure 3A explanation to include "${FIGURE_3A_X_AXIS} vs. ${FIGURE_3A_Y_AXIS}"`,
  );
  assert.doesNotMatch(expl.phaseSpaceAndRegimeGraph, /Target Horizon vs\. Alignment Maturity/);

  // Executive synthesis broken into 2-3 concise paragraphs
  const paragraphs = expl.executiveSynthesis.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  assert.ok(paragraphs.length >= 2 && paragraphs.length <= 3, `Expected 2-3 paragraphs, got ${paragraphs.length}`);

  // Table 5C optimizer formula distinguishes balanced vs max_novelty even when significance_formula matches
  const sharedSig = "0.5*|horizon-mean| + 0.5*risk";
  const balancedFormula = formatOptimizerFormula({
    weights: { novelty: 0.3, diversity: 0.25, consistency: 0.25, significance: 0.2 },
    significance_formula: sharedSig,
    selection_bias_note: "Balanced frontier weighting.",
  });
  const maxNoveltyFormula = formatOptimizerFormula({
    weights: { novelty: 0.48, diversity: 0.27, consistency: 0.15, significance: 0.1 },
    significance_formula: sharedSig,
    selection_bias_note: "Novelty-heavy exploration.",
  });
  assert.notEqual(balancedFormula, maxNoveltyFormula);
  assert.match(balancedFormula, /0\.30\*Nov \+ 0\.25\*Div \+ 0\.25\*Con \+ 0\.20\*Sig/);
  assert.match(maxNoveltyFormula, /0\.48\*Nov \+ 0\.27\*Div \+ 0\.15\*Con \+ 0\.10\*Sig/);
  assert.match(balancedFormula, /Balanced frontier weighting\./);
  assert.match(maxNoveltyFormula, /Novelty-heavy exploration\./);
});



import {resolveEffectiveSections,resolveReportPreset,titles,extras,type ReportMode} from "../utils/reportPresets.ts";
import {PARAMETER_LABELS,getParameterLabel,getParameterShortLabel,formatParameterValue} from "../utils/parameterLabels.ts";
import {createBaseParameters} from "../../server/parameterEngine.ts";
test("each audience preset selects only its intended analytical sections",()=>{
 const modes:Record<ReportMode,string[]>={
 executive_brief:[],
 weekly_brief:["includeTimeSeriesResearch"],
 monthly_brief:["includeSignalPhaseSpace","includeTimeSeriesResearch","includeCollisionDiagnostics"],
 counterfactual_stress_test:["includeControlledStressTests"],
 signal_intelligence_digest:["includeSignalPhaseSpace","includeTimeSeriesResearch"],
 validation_sensitivity_report:["includeSimulationLab","includeCollisionDiagnostics"],
 deep_dive:Object.keys(extras)
 };
 for(const mode of Object.keys(modes) as ReportMode[]){
 const config=resolveReportPreset(mode);
 assert.ok(!titles[mode].includes("_"));
 assert.equal(config.includeRecentScenarios,mode==="deep_dive");
 for(const key of Object.keys(extras) as (keyof typeof extras)[]){
 assert.equal(config[key],modes[mode].includes(key));
 assert.equal(resolveEffectiveSections(mode,{[key]:!config[key]})[key],!config[key]);
 }
 }
});
test("all parameter fields have consistent human labels and units",()=>{
 const paths=Object.entries(createBaseParameters()).flatMap(([section,fields])=>Object.keys(fields).map(k=>section+"."+k));
 assert.deepEqual(Object.keys(PARAMETER_LABELS).sort(),paths.sort());
 for(const path of paths){
 assert.ok(PARAMETER_LABELS[path].description);
 assert.ok(getParameterShortLabel(path));
 assert.ok(!getParameterLabel(path).includes("_"));
 }
 assert.equal(getParameterLabel("ai_capability_progression.horizon_years"),"AI Emergence Horizon (years)");
 assert.equal(formatParameterValue("horizon_years",15),"15 years");
});
