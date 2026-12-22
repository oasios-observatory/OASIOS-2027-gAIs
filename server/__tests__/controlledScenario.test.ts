import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ControlledValidationError,
  generateControlledScenarioStateless,
  interpolateControlledScenariosStateless,
  validateControlledParameters,
} from "../controlledEngine.ts";
import {
  CONTROLLED_PRESETS,
  getControlledPresetById,
} from "../controlledPresets.ts";
import { validateParametersDetailed } from "../parameterRules.ts";
import type { ParameterConfig } from "../types.ts";

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe("controlled scenarios (Step 1)", () => {
  it("defines 6 distinct extreme presets that all pass validateParametersDetailed()", () => {
    const expectedIds = [
      "maximum_acceleration",
      "alignment_collapse",
      "governance_breakdown",
      "concentrated_superintelligence",
      "maximum_human_agency",
      "covert_deceptive_compliance",
    ];
    assert.equal(CONTROLLED_PRESETS.length, 6);
    assert.deepEqual(
      CONTROLLED_PRESETS.map((p) => p.id),
      expectedIds
    );
    for (const preset of CONTROLLED_PRESETS) {
      assert.ok(preset.rationale.length > 20, `missing rationale for ${preset.id}`);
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

    const preview = validateControlledParameters(conflicting);
    assert.equal(preview.valid, false);
    assert.ok(preview.errors.length >= 1);
    assert.ok(preview.diff.length >= 1);
    assert.equal(preview.repaired_parameters?.technological_concentration.frontier_actor_count, 2);

    await assert.rejects(
      () =>
        generateControlledScenarioStateless({
          configuration_mode: "manual",
          parameters: conflicting,
          parameters_locked: true,
          apply_auto_repair: false,
          use_ollama: false,
        }),
      (err: unknown) =>
        err instanceof ControlledValidationError &&
        err.status === 400 &&
        err.conflicts.length >= 1
    );

    await assert.rejects(
      () =>
        generateControlledScenarioStateless({
          configuration_mode: "manual",
          parameters: conflicting,
          parameters_locked: true,
          apply_auto_repair: true,
          use_ollama: false,
        }),
      (err: unknown) =>
        err instanceof ControlledValidationError &&
        err.status === 400 &&
        err.conflicts.length >= 1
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
