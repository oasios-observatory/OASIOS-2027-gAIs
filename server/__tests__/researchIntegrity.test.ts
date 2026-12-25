import assert from "node:assert/strict";
import test from "node:test";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { generateControlledScenarioStateless } from "../controlledEngine.ts";
import { fingerprint, outputChecks } from "../researchIntegrity.ts";
import { ensureScenarioTemporalAndUncertainty, selectRiskPeak } from "../trajectoryEngine.ts";
import { coverageLabel, experimentManifest } from "../../src/utils/researchIntegrity.ts";

test("select the unrounded peak and choose the last phase for exact ties", () => {
  const first = { risk: 0.53449, year: 2031 };
  const second = { risk: 0.53445, year: 2032 };
  assert.equal(selectRiskPeak([first, second]), first);
  assert.equal(selectRiskPeak([first, {...second, risk: first.risk}]).year, 2032);
  assert.equal(selectRiskPeak([{...first, risk: 0.53455}, {...second, risk: 0.53456}]).year, 2032);
});

test("missing output is distinct from measured zero", () => {
  assert.deepEqual(outputChecks({}), {
    trajectory_complete: false, coverage_available: false, uncertainty_available: false,
  });
  for (const v of [undefined, null, NaN, -1, 1.1]) assert.equal(coverageLabel(v), "Unavailable");
  assert.equal(coverageLabel(0), "0%");
});

test("fingerprints survive key reordering but detect changed values", () => {
  assert.equal(fingerprint([{a:1,b:2}]), fingerprint([{b:2,a:1}]));
  assert.notEqual(fingerprint([1,2]), fingerprint([2,1]));
});

test("controlled provenance is auditable and legacy reconstruction leaves the source intact", async () => {
  const preset = CONTROLLED_PRESETS[0];
  const {scenario, experiment, parameterSet, validationRecords} = await generateControlledScenarioStateless({
    configuration_mode: "extreme_preset", preset_id: preset.id, parameters: preset.parameters,
    experimental_role: preset.experimental_role, parameters_locked: true, random_seed: 42,
    use_ollama: false, apply_auto_repair: false,
  });
  const d = scenario.assembled_data;
  const m = d.provenance.generation_manifest as Record<string, unknown>;
  assert.equal(m.parameter_sha256, fingerprint(scenario.structured_data));
  assert.equal(m.output_sha256, fingerprint([d.scenario,d.trajectory,d.uncertainty_quantification,d.structured_wildcards]));
  assert.equal(d.uncertainty_quantification?.empirical_coverage_ratio, 0);
  assert.ok(Object.values(outputChecks(d)).every(Boolean));
  const legacy = structuredClone(scenario);
  delete legacy.assembled_data.provenance.generation_manifest;
  delete legacy.assembled_data.uncertainty_quantification;
  const enriched = ensureScenarioTemporalAndUncertainty(legacy);
  assert.equal(enriched.assembled_data.provenance.uncertainty_reconstructed, true);
  assert.equal(enriched.assembled_data.provenance.generation_manifest, undefined);
  assert.equal(legacy.assembled_data.uncertainty_quantification, undefined);
  const exported = experimentManifest(experiment,
    [legacy, {...scenario, id: "foreign", experiment_id: "other"}],
    [parameterSet, {...parameterSet, experiment_id: "other"}],
    [...validationRecords, {...validationRecords[0],scenario_id:"foreign"}]);
  assert.deepEqual(exported.inventory.missing_generation_manifest, [legacy.id]);
  assert.deepEqual(exported.scenarios, [legacy]);
  assert.deepEqual(exported.parameter_sets, [parameterSet]);
  assert.deepEqual(exported.validation_records, validationRecords);
});
