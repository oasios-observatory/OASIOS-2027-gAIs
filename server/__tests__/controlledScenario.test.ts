import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import {
  ControlledValidationError,
  generateControlledScenarioStateless,
  interpolateControlledScenariosStateless,
  runOneFactorLadderStateless,
  validateControlledParameters,
} from "../controlledEngine.ts";
import {
  CONTROLLED_PRESETS,
  computePresetContentHash,
  getControlledPresetById,
} from "../controlledPresets.ts";
import { PARAMETER_IMPACT_LIST, PARAMETER_IMPACT_MAP } from "../parameterImpactMap.ts";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import { validateParametersDetailed } from "../parameterRules.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import { summarizeCorpusTrajectoryAndUncertainty } from "../trajectoryEngine.ts";
import type {
  ExperimentRecord,
  ParameterConfig,
  ScenarioRecord,
  SignalRecord,
  ValidationRecord,
} from "../types.ts";

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe("controlled scenarios (Step 1)", () => {
  it("defines 11 versioned canonical presets (6 core coherent_extreme, 3 boundary_corner fixtures, 2 tail_risk) that all pass validateParametersDetailed()", () => {
    const coreIds = [
      "maximum_acceleration",
      "alignment_collapse",
      "governance_breakdown",
      "concentrated_superintelligence",
      "maximum_human_agency",
      "covert_deceptive_compliance",
    ];
    assert.equal(CONTROLLED_PRESETS.length, 11);
    assert.deepEqual(
      CONTROLLED_PRESETS.filter((p) => p.coverage_group === "coherent_extreme").map((p) => p.id),
      coreIds
    );
    assert.equal(
      CONTROLLED_PRESETS.filter((p) => p.preset_class === "boundary_corner").length,
      3
    );
    assert.equal(
      CONTROLLED_PRESETS.filter((p) => p.coverage_group === "tail_risk").length,
      2
    );
    for (const preset of CONTROLLED_PRESETS) {
      assert.ok(preset.rationale.length > 20, `missing rationale for ${preset.id}`);
      assert.ok(preset.intent.length > 15, `missing intent for ${preset.id}`);
      assert.equal(preset.version, "1.0.0");
      assert.match(preset.content_hash, /^[a-f0-9]{64}$/);
      const check = validateParametersDetailed(preset.parameters);
      assert.equal(
        check.valid,
        true,
        `preset ${preset.id} failed validation: ${check.errors.join("; ")}`
      );
      assert.equal(check.schemaIssues.length, 0);
      assert.equal(check.crossFieldIssues.length, 0);
    }
  });

  it("returns 400-equivalent error when locked parameters conflict, even if apply_auto_repair is true", async () => {
    const preset = getControlledPresetById("concentrated_superintelligence")!;
    const conflicting: ParameterConfig = clone(preset.parameters);
    conflicting.technological_concentration.market_structure = "monopoly";
    conflicting.technological_concentration.frontier_actor_count = 12;

    // Built-in cross-field rules are now "soft": preview stays valid and surfaces warnings
    // rather than blocking locked counterfactual exploration.
    const preview = validateControlledParameters(conflicting);
    assert.equal(preview.valid, true);
    assert.equal(preview.errors.length, 0);
    assert.ok(preview.rule_warnings.some((w) => w.code === "MONOPOLY_ACTOR_CAP"));

    const lockedOut = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: conflicting,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
    });
    assert.equal(lockedOut.generation_metadata.auto_repaired, false);
    assert.equal(
      lockedOut.scenario.structured_data.technological_concentration.frontier_actor_count,
      12,
    );
    assert.ok(
      (lockedOut.generation_metadata.rule_warnings ?? []).some(
        (w) => w.code === "MONOPOLY_ACTOR_CAP",
      ),
    );

    // Schema violations still block locked generation with HTTP 400.
    const schemaBroken = clone(conflicting) as unknown as Record<string, Record<string, unknown>>;
    schemaBroken.technological_concentration.frontier_actor_count = 999;
    await assert.rejects(
      () =>
        generateControlledScenarioStateless({
          configuration_mode: "manual",
          parameters: schemaBroken as unknown as ParameterConfig,
          parameters_locked: true,
          apply_auto_repair: true,
          use_ollama: false,
        }),
      (err: unknown) =>
        err instanceof ControlledValidationError &&
        err.status === 400 &&
        err.schema_issues.length >= 1
    );
  });

  it("records auto_repaired and repaired_rules when unlocked conflicting config opts into apply_auto_repair", async () => {
    const preset = getControlledPresetById("maximum_human_agency")!;
    const conflicting: ParameterConfig = clone(preset.parameters);
    conflicting.alignment_and_control.corrigibility = "verified_corrigible";
    conflicting.alignment_and_control.deception_risk = 0.85;

    const out = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: conflicting,
      parameters_locked: false,
      apply_auto_repair: true,
      use_ollama: false,
      random_seed: 9001,
    });

    assert.equal(out.scenario.generation_method, "controlled");
    assert.equal(out.generation_metadata.auto_repaired, true);
    assert.ok(out.generation_metadata.repaired_rules.length >= 1);
    assert.equal(out.generation_metadata.parameter_source, "researcher_defined");
    assert.equal(out.generation_metadata.parameters_locked, false);
    assert.ok(out.scenario.structured_data.alignment_and_control.deception_risk <= 0.5);
    assert.equal(
      out.scenario.assembled_data.uncertainty_quantification?.empirical_coverage_ratio,
      0
    );
    assert.equal(
      out.scenario.assembled_data.uncertainty_quantification?.epistemic_regime,
      "researcher_controlled"
    );
  });

  it("preserves exact locked preset parameters and controlled provenance with empirical_coverage_ratio = 0", async () => {
    const preset = getControlledPresetById("alignment_collapse")!;
    const out = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      parameters: preset.parameters,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
      random_seed: 7070,
    });

    assert.equal(out.experiment.generation_method, "controlled");
    assert.equal(out.parameterSet.generation_method, "controlled");
    assert.equal(out.scenario.generation_method, "controlled");
    assert.deepEqual(out.scenario.structured_data, preset.parameters);
    assert.equal(out.generation_metadata.configuration_mode, "extreme_preset");
    assert.equal(out.generation_metadata.preset_id, "alignment_collapse");
    assert.equal(out.generation_metadata.parameters_locked, true);
    assert.equal(out.generation_metadata.auto_repaired, false);
    assert.equal(
      out.scenario.assembled_data.uncertainty_quantification?.empirical_coverage_ratio,
      0
    );
  });

  it("interpolates linearly from t=0 to t=1 with monotonic numeric steps and categorical switching", async () => {
    const anchorA = getControlledPresetById("maximum_acceleration")!;
    const anchorB = getControlledPresetById("maximum_human_agency")!;

    const sweep = await interpolateControlledScenariosStateless({
      anchor_a_parameters: anchorA.parameters,
      anchor_b_parameters: anchorB.parameters,
      anchor_a_id: anchorA.id,
      anchor_b_id: anchorB.id,
      anchor_a_label: anchorA.label,
      anchor_b_label: anchorB.label,
      steps: 5,
      categorical_switch_at: 0.5,
      apply_auto_repair: true,
      random_seed: 31415,
    });

    assert.equal(sweep.points.length, 5);
    assert.equal(sweep.points[0].t, 0);
    assert.equal(sweep.points[4].t, 1);

    // Numeric monotonic checks: RSI rate falls from 0.98 to 0.18; alignment maturity rises from 0.25 to 0.96
    for (let i = 1; i < sweep.points.length; i += 1) {
      const prev = sweep.points[i - 1].scenario.structured_data;
      const cur = sweep.points[i].scenario.structured_data;
      assert.ok(
        cur.ai_capability_progression.recursive_self_improvement_rate <=
          prev.ai_capability_progression.recursive_self_improvement_rate,
        `expected monotonic RSI decrease at step ${i}`
      );
      assert.ok(
        cur.alignment_and_control.alignment_maturity >=
          prev.alignment_and_control.alignment_maturity,
        `expected monotonic alignment_maturity increase at step ${i}`
      );
    }

    // Categorical switch at t >= 0.5
    assert.equal(
      sweep.points[1].scenario.structured_data.governance_regime.regulatory_model,
      anchorA.parameters.governance_regime.regulatory_model
    );
    assert.equal(
      sweep.points[2].scenario.structured_data.governance_regime.regulatory_model,
      anchorB.parameters.governance_regime.regulatory_model
    );
    assert.equal(sweep.points[2].generation_metadata.interpolation?.step_index, 2);
    assert.equal(sweep.points[2].generation_metadata.interpolation?.steps_total, 5);
    assert.ok(sweep.regime_transitions.length >= 1);
  });
});

function makeTestSignals(): SignalRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: "sig-step2-1",
      source_name: "arxiv_ai",
      source_url: "https://example.org/sig-1",
      title: "Frontier alignment evaluation progress in autonomous agents",
      description: "Benchmark study evaluating alignment oversight and deception resistance across reasoning models.",
      content: "Benchmark study evaluating alignment oversight and deception resistance across reasoning models.",
      signal_type: "research",
      publication_date: now.slice(0, 10),
      collection_date: now,
      created_at: now,
      classification: "alignment_and_safety",
      relevance_score: 0.85,
      confidence_score: 0.82,
      content_hash: "hash-step2-1",
      metadata: {},
    },
    {
      id: "sig-step2-2",
      source_name: "gov_policy",
      source_url: "https://example.org/sig-2",
      title: "Compute governance reporting thresholds proposed",
      description: "Draft regulatory standard covering datacenter compute monitoring and licensing compliance.",
      content: "Draft regulatory standard covering datacenter compute monitoring and licensing compliance.",
      signal_type: "policy",
      publication_date: now.slice(0, 10),
      collection_date: now,
      created_at: now,
      classification: "ai_governance",
      relevance_score: 0.78,
      confidence_score: 0.8,
      content_hash: "hash-step2-2",
      metadata: {},
    },
    {
      id: "sig-step2-3",
      source_name: "arxiv_ai",
      source_url: "https://example.org/sig-3",
      title: "Scaling laws for algorithmic efficiency in sparse models",
      description: "Empirical analysis of training compute efficiency gains and semiconductor bottlenecks.",
      content: "Empirical analysis of training compute efficiency gains and semiconductor bottlenecks.",
      signal_type: "research",
      publication_date: now.slice(0, 10),
      collection_date: now,
      created_at: now,
      classification: "ai_capability",
      relevance_score: 0.8,
      confidence_score: 0.77,
      content_hash: "hash-step2-3",
      metadata: {},
    },
  ];
}

describe("controlled scenarios statistical isolation (Step 2)", () => {
  it("keeps pooled metrics, n_eff, correlation matrix, and diagnostic gates unchanged when adding alignment_collapse", async () => {
    const signals = makeTestSignals();
    const specRun = await executeExperimentStateless({
      generation_method: "speculative",
      count: 3,
      random_seed: 101,
      use_ollama: false,
      signals,
    });
    const evRun = await executeExperimentStateless({
      generation_method: "evidence_based",
      count: 3,
      random_seed: 202,
      use_ollama: false,
      signals,
    });

    const baseExperiments: ExperimentRecord[] = [
      specRun.experiment,
      evRun.experiment,
    ];
    const baseScenarios: ScenarioRecord[] = [
      ...specRun.scenarios,
      ...evRun.scenarios,
    ];
    const baseValidations: ValidationRecord[] = [
      ...specRun.validationRecords,
      ...evRun.validationRecords,
    ];
    const baseScenarioSignals = evRun.scenarios.flatMap((sc) =>
      (sc.linked_signals ?? []).map((ls) => ({
        scenario_id: sc.id,
        signal_id: ls.signal_id,
        relationship_description: ls.relationship_description ?? "",
      }))
    );
    const baseParamSignals = evRun.scenarios.flatMap((sc) =>
      (sc.linked_signals ?? []).map((ls) => ({
        parameter_set_id: sc.parameter_set_id,
        signal_id: ls.signal_id,
        influence_description: ls.relationship_description ?? "test link",
        influence_weight: ls.influence_weight ?? 0.5,
      }))
    );

    const baseline = buildAnalysisSuite({
      experiments: baseExperiments,
      scenarios: baseScenarios,
      signals,
      parameterSetSignals: baseParamSignals,
      scenarioSignals: baseScenarioSignals,
      validationResults: baseValidations,
      calibrationReports: [],
    });

    // Generate extreme locked alignment_collapse scenario and even link it to a signal
    const collapsePreset = getControlledPresetById("alignment_collapse")!;
    const controlled = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: collapsePreset.id,
      parameters: collapsePreset.parameters,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
      random_seed: 9999,
      signals,
    });

    const withControlled = buildAnalysisSuite({
      experiments: [...baseExperiments, controlled.experiment],
      scenarios: [...baseScenarios, controlled.scenario],
      signals,
      parameterSetSignals: [
        ...baseParamSignals,
        {
          parameter_set_id: controlled.parameterSet.id,
          signal_id: signals[0].id,
          influence_description: "controlled test link",
          influence_weight: 0.99,
        },
      ],
      scenarioSignals: [
        ...baseScenarioSignals,
        {
          scenario_id: controlled.scenario.id,
          signal_id: signals[0].id,
          relationship_description: "controlled test link",
        },
      ],
      validationResults: [...baseValidations, ...controlled.validationRecords],
      calibrationReports: [],
    });

    // Pooled metrics MUST be strictly identical
    assert.equal(withControlled.totals.scenarios, baseline.totals.scenarios);
    assert.equal(withControlled.totals.controlled_scenarios, 1);
    assert.equal(withControlled.totals.n_eff_total, baseline.totals.n_eff_total);
    assert.equal(withControlled.totals.provenance_links, baseline.totals.provenance_links);
    assert.deepEqual(
      withControlled.scenario_analysis.parameter_profiles,
      baseline.scenario_analysis.parameter_profiles
    );
    assert.deepEqual(
      withControlled.scenario_analysis.correlation_matrix,
      baseline.scenario_analysis.correlation_matrix
    );
    assert.deepEqual(
      withControlled.scenario_analysis.correlation_matrices,
      baseline.scenario_analysis.correlation_matrices
    );
    assert.deepEqual(
      withControlled.scenario_analysis.method_summary,
      baseline.scenario_analysis.method_summary
    );
    assert.deepEqual(
      withControlled.scenario_analysis.cohort_tiers.central_tendency,
      baseline.scenario_analysis.cohort_tiers.central_tendency
    );
    assert.deepEqual(
      withControlled.scenario_analysis.cohort_tiers.stress_test_frontier,
      baseline.scenario_analysis.cohort_tiers.stress_test_frontier
    );
    assert.deepEqual(
      withControlled.scenario_analysis.emergence_modes,
      baseline.scenario_analysis.emergence_modes
    );
    assert.deepEqual(
      withControlled.scenario_analysis.takeoff_speeds,
      baseline.scenario_analysis.takeoff_speeds
    );
    assert.deepEqual(
      withControlled.scenario_analysis.regime_tags,
      baseline.scenario_analysis.regime_tags
    );
    assert.deepEqual(
      withControlled.scenario_analysis.provenance_impact,
      baseline.scenario_analysis.provenance_impact
    );
    assert.deepEqual(
      withControlled.scenario_analysis.provenance_concentration,
      baseline.scenario_analysis.provenance_concentration
    );
    assert.deepEqual(
      withControlled.scenario_analysis.validation_stages,
      baseline.scenario_analysis.validation_stages
    );
    assert.deepEqual(
      withControlled.scenario_analysis.validation_disclosure,
      baseline.scenario_analysis.validation_disclosure
    );
    assert.deepEqual(
      withControlled.scenario_analysis.observed_bounds,
      baseline.scenario_analysis.observed_bounds
    );
    assert.deepEqual(
      withControlled.research_question_balance,
      baseline.research_question_balance
    );

    // Diagnostic gate MUST be strictly identical (aside from controlled_scenarios_excluded metadata)
    assert.equal(
      withControlled.diagnostic_gate.publication_state,
      baseline.diagnostic_gate.publication_state
    );
    assert.deepEqual(
      withControlled.diagnostic_gate.blocking_reasons,
      baseline.diagnostic_gate.blocking_reasons
    );
    assert.deepEqual(
      withControlled.diagnostic_gate.flag_reasons,
      baseline.diagnostic_gate.flag_reasons
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.total_scenarios,
      baseline.diagnostic_gate.metrics.total_scenarios
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.evidence_n_eff,
      baseline.diagnostic_gate.metrics.evidence_n_eff
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.batch_n_eff,
      baseline.diagnostic_gate.metrics.batch_n_eff
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.top1_provenance_capture_pct,
      baseline.diagnostic_gate.metrics.top1_provenance_capture_pct
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.boilerplate_rate_pct,
      baseline.diagnostic_gate.metrics.boilerplate_rate_pct
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.controlled_scenarios_excluded,
      1
    );
    assert.equal(
      withControlled.diagnostic_gate.metrics.boilerplate_breakdown?.by_method.controlled
        ?.total_scenarios,
      1
    );

    // Phase Space STILL contains the controlled landmark point with metadata
    const ctrlPoint = withControlled.scenario_analysis.phase_space_points.find(
      (p) => p.id === controlled.scenario.id
    );
    assert.ok(ctrlPoint, "controlled scenario should remain in phase_space_points for overlay");
    assert.equal(ctrlPoint?.generation_method, "controlled");
    assert.equal(
      (ctrlPoint as { controlled_metadata?: { preset_id?: string | null } }).controlled_metadata
        ?.preset_id,
      "alignment_collapse"
    );

    // Dedicated controlled_reference surface records 0% empirical coverage
    const ctrlRef = withControlled.scenario_analysis.controlled_reference;
    assert.equal(ctrlRef.count, 1);
    assert.equal(ctrlRef.empirical_coverage_ratio, 0);
    assert.equal(ctrlRef.empirical_coverage_label, "researcher-controlled / non-empirical");
    assert.equal(ctrlRef.excluded_from_pooled_stats, true);
    assert.equal(ctrlRef.presets.alignment_collapse, 1);
    assert.equal(ctrlRef.locked_count, 1);
    assert.equal(
      withControlled.scenario_analysis.cohort_tiers.controlled_reference?.empirical_coverage_ratio,
      0
    );
    assert.equal(
      withControlled.scenario_analysis.cohort_tiers.controlled_reference?.empirical_coverage_label,
      "researcher-controlled / non-empirical"
    );

    // Trajectory & uncertainty summary also excludes controlled scenarios
    assert.deepEqual(
      summarizeCorpusTrajectoryAndUncertainty([...baseScenarios, controlled.scenario]),
      summarizeCorpusTrajectoryAndUncertainty(baseScenarios)
    );
  });

  it("labels pure controlled batches as researcher-controlled / non-empirical without empirical gate failures", async () => {
    const preset = getControlledPresetById("alignment_collapse")!;
    const a = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      parameters: preset.parameters,
      parameters_locked: true,
      use_ollama: false,
      random_seed: 1001,
    });
    const b = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      parameters: preset.parameters,
      parameters_locked: true,
      use_ollama: false,
      random_seed: 1002,
    });
    const c = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      parameters: preset.parameters,
      parameters_locked: true,
      use_ollama: false,
      random_seed: 1003,
    });

    const gate = evaluateDiagnosticGate({
      scope: "batch",
      scenarios: [a.scenario, b.scenario, c.scenario],
      validationResults: [
        ...a.validationRecords,
        ...b.validationRecords,
        ...c.validationRecords,
      ],
      persistedForAudit: false,
    });

    assert.equal(gate.publication_state, "cleared");
    assert.equal(gate.blocking_reasons.length, 0);
    assert.equal(gate.metrics.total_scenarios, 0);
    assert.equal(gate.metrics.evidence_n_eff, null);
    assert.equal(gate.metrics.controlled_scenarios_excluded, 3);
    assert.equal(gate.metrics.empirical_coverage_label, "researcher-controlled / non-empirical");
  });
});

describe("controlled scenarios hardening & research add-ons (Parts A & B)", () => {
  it("never mutates caller parameters in place during validate/generate/interpolate repair and records requested vs applied diff", async () => {
    const preset = getControlledPresetById("maximum_human_agency")!;
    const callerConflict: ParameterConfig = clone(preset.parameters);
    callerConflict.alignment_and_control.corrigibility = "verified_corrigible";
    callerConflict.alignment_and_control.deception_risk = 0.88;
    const callerSnapshot = clone(callerConflict);

    // Built-in rules are soft: default preview reports rule_warnings without mutating or repairing.
    const preview = validateControlledParameters(callerConflict);
    assert.equal(preview.valid, true);
    assert.ok(preview.rule_warnings.some((w) => w.code === "VERIFIED_CORRIGIBLE_DECEPTION_CAP"));
    assert.deepEqual(callerConflict, callerSnapshot, "validateControlledParameters mutated caller object");

    const gen = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: callerConflict,
      parameters_locked: false,
      apply_auto_repair: true,
      use_ollama: false,
      random_seed: 4242,
    });
    assert.deepEqual(callerConflict, callerSnapshot, "generateControlledScenarioStateless mutated caller object");
    assert.equal(gen.generation_metadata.auto_repaired, true);
    assert.deepEqual(gen.generation_metadata.requested_parameters, callerSnapshot);
    assert.deepEqual(gen.generation_metadata.applied_parameters, gen.scenario.structured_data);
    assert.ok((gen.generation_metadata.repair_diff?.length ?? 0) >= 1);

    const anchorB = getControlledPresetById("concentrated_superintelligence")!;
    const anchorBSnapshot = clone(anchorB.parameters);
    const sweep = await interpolateControlledScenariosStateless({
      anchor_a_parameters: callerConflict,
      anchor_b_parameters: anchorB.parameters,
      steps: 3,
      apply_auto_repair: true,
      random_seed: 1234,
    });
    assert.deepEqual(callerConflict, callerSnapshot, "interpolate mutated anchor A");
    assert.deepEqual(anchorB.parameters, anchorBSnapshot, "interpolate mutated anchor B");
    assert.ok(sweep.points[0].generation_metadata.requested_parameters);
    assert.ok(sweep.points[0].generation_metadata.applied_parameters);
  });

  it("produces deterministic SHA-256 preset content_hash that changes on parameter mutation and propagates into report provenance", async () => {
    const preset = getControlledPresetById("alignment_collapse")!;
    const recomputed = computePresetContentHash({
      id: preset.id,
      version: preset.version,
      preset_class: preset.preset_class,
      parameters: preset.parameters,
    });
    assert.equal(recomputed, preset.content_hash);

    const altered = clone(preset.parameters);
    altered.alignment_and_control.deception_risk = 0.96;
    const alteredHash = computePresetContentHash({
      id: preset.id,
      version: preset.version,
      preset_class: preset.preset_class,
      parameters: altered,
    });
    assert.notEqual(alteredHash, preset.content_hash);

    const out = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      parameters: preset.parameters,
      parameters_locked: true,
      random_seed: 8080,
    });
    assert.equal(out.generation_metadata.preset_version, preset.version);
    assert.equal(out.generation_metadata.preset_class, preset.preset_class);
    assert.equal(out.generation_metadata.preset_content_hash, preset.content_hash);

    const suite = buildAnalysisSuite({
      experiments: [out.experiment],
      scenarios: [out.scenario],
      signals: [],
      parameterSetSignals: [],
      scenarioSignals: [],
      validationResults: out.validationRecords,
      calibrationReports: [],
    });
    assert.equal(suite.provenance.controlled_preset_manifest?.[0]?.preset_id, preset.id);
    assert.equal(suite.provenance.controlled_preset_manifest?.[0]?.preset_version, preset.version);
    assert.equal(suite.provenance.controlled_preset_manifest?.[0]?.preset_content_hash, preset.content_hash);
  });

  it("classifies all 30 ontology parameters accurately in PARAMETER_IMPACT_MAP matching live engine sensitivity", () => {
    assert.equal(PARAMETER_IMPACT_LIST.length, 30);
    const base = getControlledPresetById("maximum_human_agency")!.parameters;

    // Verify every field in ParameterConfig is mapped with a valid class
    for (const [section, fields] of Object.entries(base)) {
      for (const field of Object.keys(fields)) {
        const entry = PARAMETER_IMPACT_MAP[`${section}.${field}`];
        assert.ok(entry, `missing impact entry for ${section}.${field}`);
        assert.ok(["trajectory", "regime_narrative", "inert"].includes(entry.impact));
      }
    }

    // Verify an "inert" parameter truly does NOT move numeric trajectory curves or regime tags
    const inertLadder = runOneFactorLadderStateless({
      base_parameters: base,
      parameter_path: "economic_transformation.productivity_multiplier",
      steps: 5,
    });
    assert.equal(inertLadder.impact_class, "inert");
    const first = inertLadder.points[0];
    for (const pt of inertLadder.points) {
      assert.equal(pt.max_alignment_lag, first.max_alignment_lag);
      assert.equal(pt.peak_flashpoint_risk, first.peak_flashpoint_risk);
      assert.equal(pt.transition_regime, first.transition_regime);
      assert.deepEqual(pt.regime_tags, first.regime_tags);
    }

    // Verify a "trajectory" parameter DOES move numeric trajectory metrics
    const trajLadder = runOneFactorLadderStateless({
      base_parameters: base,
      parameter_path: "geopolitical_competition.race_intensity",
      steps: 5,
    });
    assert.equal(trajLadder.impact_class, "trajectory");
    assert.equal(trajLadder.label, "counterfactual / stress test under chosen inputs");
    assert.ok(
      trajLadder.points[trajLadder.points.length - 1].peak_flashpoint_risk >
        trajLadder.points[0].peak_flashpoint_risk
    );

    // Verify categorical ladder enumerates enum values
    const catLadder = runOneFactorLadderStateless({
      base_parameters: base,
      parameter_path: "asi_emergence.takeoff_speed",
    });
    assert.equal(catLadder.parameter_type, "categorical");
    assert.equal(catLadder.points.length, 4);
  });
});

