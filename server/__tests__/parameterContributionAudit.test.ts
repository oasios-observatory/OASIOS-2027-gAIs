import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { auditParameterContribution, evaluateContributionTrial } from "../parameterContributionAudit.ts";

const audit = auditParameterContribution();

test("parameter contribution audit is repeatable and covers every canonical preset and input", () => {
  assert.deepEqual(auditParameterContribution(), audit);
  assert.deepEqual(audit.presets.map(({ id }) => id), CONTROLLED_PRESETS.map(({ id }) => id));
  assert.equal(audit.presets.length, 11);
  assert.equal(new Set(audit.parameters.map(({ path }) => path)).size, 30);
  for (const parameter of audit.parameters) {
    assert.deepEqual(new Set(parameter.trials.map(({ preset_id }) => preset_id)),
      new Set(audit.presets.map(({ id }) => id)));
    assert.ok(parameter.trials.every(({ from, to }) => from !== to));
    assert.equal(parameter.evaluated_count + parameter.rejected_count, parameter.trials.length);
  }
});

test("audit distinguishes trajectory, regime annotation and uncertainty-only effects", () => {
  const byPath = new Map(audit.parameters.map((entry) => [entry.path, entry]));
  const agency = byPath.get("human_ai_relationship.human_agency_preservation");
  assert.equal(agency?.observed_impact, "trajectory");
  assert.ok(agency.trials.some((trial) =>
    trial.status === "evaluated" && trial.trajectory_changes.includes("phases")));

  const architecture = byPath.get("ai_architecture.paradigm");
  assert.equal(architecture?.observed_impact, "regime_narrative");
  assert.equal(architecture.trajectory_change_count, 0);

  const interpretability = byPath.get("ai_architecture.interpretability_level");
  assert.equal(interpretability?.observed_impact, "inert");
  assert.ok(interpretability.uncertainty_change_count > 0);
});

test("the published summary matches the offline audit", () => {
  const summaryUrl = new URL("../../src/constants/parameterAudit.json", import.meta.url);
  const summary: unknown = JSON.parse(readFileSync(summaryUrl, "utf8"));
  const expected = audit.parameters.map(({
    path,
    declared_impact,
    observed_impact,
    matches_declaration,
    evaluated_count,
    rejected_count,
    trajectory_change_count,
    regime_narrative_change_count,
    uncertainty_change_count,
  }) => ({
    path,
    declared_impact,
    observed_impact,
    matches_declaration,
    evaluated_count,
    rejected_count,
    trajectory_change_count,
    regime_narrative_change_count,
    uncertainty_change_count,
  }));
  assert.deepEqual(summary, expected);
});

test("an invalid contrast is recorded without changing the canonical preset", () => {
  const preset = CONTROLLED_PRESETS[0];
  const original = structuredClone(preset.parameters);
  const trial = evaluateContributionTrial(
    preset.parameters, preset.id, "ai_capability_progression", "horizon_years", 0,
  );

  assert.equal(trial.status, "rejected");
  assert.ok(trial.errors.some((error) => error.includes("horizon_years")));
  assert.deepEqual(preset.parameters, original);
});
