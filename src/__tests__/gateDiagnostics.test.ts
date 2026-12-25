import assert from "node:assert/strict";
import test from "node:test";
import type { CollisionPair, DiagnosticGateAssessment, ScenarioItem, ValidationRecord } from "../types";
import {
  buildScenarioDiagnostics,
  formatPairPolicy,
  getGateReasonGuide,
  getValidationIssueGuidance,
} from "../utils/gateDiagnostics";

function makeScenario(id: string, title: string, overrides: Partial<ScenarioItem> = {}): ScenarioItem {
  return {
    id,
    experiment_id: "exp-1",
    parameter_set_id: `ps-${id}`,
    title,
    generation_method: "speculative",
    model_name: "oasios-deterministic-template-v2",
    status: "validated",
    created_at: "2026-12-24T00:00:00.000Z",
    structured_data: {
      ai_capability_progression: { pace: "moderate", recursive_self_improvement_rate: 0.4, horizon_years: 10 },
      technological_development: { compute_scaling: "sustained", algorithmic_efficiency_gain: 0.5, hardware_bottleneck: "moderate" },
      ai_architecture: { paradigm: "hybrid", agentic_autonomy: 0.5, interpretability_level: 0.5 },
      economic_transformation: { automation_displacement: 0.4, distribution_model: "mixed", productivity_multiplier: 2.5 },
      governance_regime: { regulatory_model: "adaptive", international_coordination: "partial", enforcement_capacity: 0.5 },
      alignment_and_control: { alignment_maturity: 0.5, corrigibility: "partial", deception_risk: 0.3 },
      geopolitical_competition: { polarity: "multipolar", race_intensity: 0.5, espionage_and_proliferation: "moderate" },
      human_ai_relationship: { integration_mode: "augmented", human_agency_preservation: 0.6, societal_trust: 0.5 },
      technological_concentration: { market_structure: "oligopoly", open_source_viability: 0.5, frontier_actor_count: 5 },
      asi_emergence: { emergence_mode: "distributed", takeoff_speed: "moderate", strategic_decisiveness: 0.5 },
    },
    assembled_data: {
      scenario: {
        title,
        summary: "Summary text",
        executive_overview: "Overview text",
        technical_trajectory: "Trajectory text",
        economic_impact: "Economic text",
        governance_dynamics: "Governance text",
        alignment_status: "Alignment text",
        geopolitical_implications: "Geo text",
        societal_transformation: "Society text",
        wildcards: [],
        key_drivers: [],
        regime_tags: [],
        target_horizon_years: 10,
      },
      validation: {
        passed: true,
        attempts: 1,
      },
    },
    ...overrides,
  } as ScenarioItem;
}

function makeGate(overrides: Partial<DiagnosticGateAssessment> = {}): DiagnosticGateAssessment {
  return {
    scope: "batch",
    publication_state: "blocked",
    evaluated_at: "2026-12-24T00:00:00.000Z",
    thresholds: {
      evidence_min_n_eff: 3,
      top1_provenance_capture_max_pct: 35,
      max_semantic_warnings_validated: 0,
      max_boilerplate_rate_pct: 10,
      advisory_min_n_eff: 10,
    },
    metrics: {
      total_scenarios: 3,
      validated_scenarios: 2,
      rejected_scenarios: 1,
      evidence_scenarios: 0,
      evidence_n_eff: null,
      batch_n_eff: 3,
      top1_provenance_capture_pct: 0,
      top1_signal_id: null,
      top1_signal_title: null,
      semantic_warnings_on_validated: 1,
      boilerplate_scenarios: 0,
      boilerplate_rate_pct: 0,
    },
    blocking_reasons: [
      {
        code: "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED",
        metric: "semantic_warnings_validated",
        severity: "blocking",
        observed: 1,
        threshold: 0,
        operator: ">",
        message: "Validated scenarios carry 1 semantic warning(s), exceeding the maximum of 0.",
      },
    ],
    flag_reasons: [],
    can_resample: false,
    resample_recommended: false,
    persisted_for_audit: true,
    ...overrides,
  };
}

test("buildScenarioDiagnostics sorts blocking culprits first and exposes semantic warnings", () => {
  const scClear = makeScenario("sc-1", "Clean Scenario");
  const scSem = makeScenario("sc-2", "Warning Culprit");
  const scRej = makeScenario("sc-3", "Rejected Run", { status: "rejected" });

  const validationRecords: ValidationRecord[] = [
    {
      id: "vr-1",
      scenario_id: "sc-2",
      validation_stage: "semantic",
      validator_name: "semantic_v2",
      passed: true,
      correction_iteration: 1,
      errors: [],
      warnings: [
        {
          code: "DOUBLED_WORD",
          message: "Repeated word 'the the' detected.",
          path: "executive_overview",
          severity: "warning",
        },
      ],
    },
    {
      id: "vr-2",
      scenario_id: "sc-3",
      validation_stage: "structural",
      validator_name: "schema_v1",
      passed: false,
      correction_iteration: 1,
      errors: [
        {
          code: "LOW_WORD_COUNT",
          message: "Summary too short.",
          path: "summary",
          severity: "error",
        },
      ],
      warnings: [],
    },
  ];

  const rows = buildScenarioDiagnostics({
    scenarios: [scClear, scSem, scRej],
    validationRecords,
    gate: makeGate(),
  });

  assert.equal(rows[0].scenarioId, "sc-2");
  assert.equal(rows[0].role, "blocking");
  assert.equal(rows[0].semanticWarnings.length, 1);
  assert.equal(rows[0].semanticWarnings[0].code, "DOUBLED_WORD");
  assert.equal(rows[0].semanticWarnings[0].path, "executive_overview");
  assert.match(rows[0].href, /experiment=exp-1.*scenario=sc-2/);

  assert.equal(rows[1].scenarioId, "sc-3");
  assert.equal(rows[1].role, "flagged");
  assert.equal(rows[1].errors.length, 1);

  assert.equal(rows[2].scenarioId, "sc-1");
  assert.equal(rows[2].role, "clear");
});

test("buildScenarioDiagnostics classifies duplicate vs informational template overlap pairs", () => {
  const a = makeScenario("a", "Alpha");
  const b = makeScenario("b", "Beta");
  const c = makeScenario("c", "Gamma");

  const pairs: CollisionPair[] = [
    {
      scenario_a_id: "a",
      scenario_b_id: "b",
      scenario_a_title: "Alpha",
      scenario_b_title: "Beta",
      experiment_a_id: "exp-1",
      experiment_b_id: "exp-1",
      same_experiment: true,
      relationship: "unrelated",
      prose_collided: true,
      wildcard_collided: false,
      wildcard_similarity: 0,
      matched_sections: [{ path: "summary", similarity: 1 }],
      max_similarity: 1,
      exact_duplicate: true,
      near_duplicate: false,
      contributes_to_hard_gate: true,
    },
    {
      scenario_a_id: "b",
      scenario_b_id: "c",
      scenario_a_title: "Beta",
      scenario_b_title: "Gamma",
      experiment_a_id: "exp-1",
      experiment_b_id: "exp-2",
      same_experiment: false,
      relationship: "unrelated",
      prose_collided: true,
      wildcard_collided: false,
      wildcard_similarity: 0,
      matched_sections: [{ path: "summary", similarity: 0.72 }],
      max_similarity: 0.72,
      exact_duplicate: false,
      near_duplicate: false,
      contributes_to_hard_gate: false,
      template_overlap: true,
    },
  ];

  assert.equal(formatPairPolicy(pairs[0]).tone, "blocking");
  assert.equal(formatPairPolicy(pairs[1]).tone, "info");

  const rows = buildScenarioDiagnostics({
    scenarios: [a, b, c],
    validationRecords: [],
    gate: makeGate({
      colliding_pairs: pairs,
      blocking_reasons: [
        {
          code: "DUPLICATE_NARRATIVE",
          metric: "duplicate_pairs",
          severity: "blocking",
          observed: 1,
          threshold: 0,
          operator: ">",
          message: "1 duplicate pair",
        },
      ],
      metrics: {
        ...makeGate().metrics,
        semantic_warnings_on_validated: 0,
      },
    }),
  });

  const byId = new Map(rows.map((r) => [r.scenarioId, r]));
  assert.equal(byId.get("a")?.role, "blocking");
  assert.equal(byId.get("b")?.role, "blocking");
  assert.equal(byId.get("c")?.role, "info");
});

test("guidance helpers return plain-English fallbacks for unknown codes", () => {
  const issue = getValidationIssueGuidance("MY_NEW_CUSTOM_CODE");
  assert.match(issue.label, /my new custom code/i);
  assert.ok(issue.howToFix.length > 10);

  const guide = getGateReasonGuide({
    code: "CUSTOM_GATE_RULE" as never,
    metric: "boilerplate_rate_pct",
    severity: "blocking",
    observed: 12,
    threshold: 10,
    operator: ">",
    message: "Custom failure message",
  });
  assert.equal(guide.whyItMatters, "Custom failure message");
  assert.ok(guide.steps.length > 0);
});
