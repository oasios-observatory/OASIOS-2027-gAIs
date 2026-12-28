import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBaseParameters } from "../parameterEngine.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioPayload, ScenarioRecord } from "../types.ts";
import { runSemanticValidation } from "../validationEngine.ts";
import {
  countEntityNameRepairedScenarios,
  explainScenarioPair,
} from "../../src/utils/comparisonExplainer.ts";

function makePayloadWithName(name: string): {
  params: ReturnType<typeof createBaseParameters>;
  payload: ScenarioPayload;
} {
  const params = createBaseParameters();
  params.alignment_and_control.alignment_maturity = 0.55;
  params.alignment_and_control.deception_risk = 0.35;
  params.geopolitical_competition.polarity = "multipolar";
  const base = synthesizeScenarioPayload(params, "ps-s3-1", "speculative", 333);
  const payload: ScenarioPayload = {
    ...structuredClone(base),
    title: `${name} Grid Coordination Transition`,
    executive_summary:
      `In this scenario, ${name} coordinates regional electricity balancing across interconnected autonomous substations while oversight boards publish quarterly safety audits and energy resilience benchmarks across participating municipalities.`,
    narrative_arcs: {
      ...base.narrative_arcs,
      catalyst: `Early outages prompt ${name} to adopt automated load balancing across transmission hubs while maintaining manual override drills and independent engineering reviews every quarter.`,
    },
    wildcards: [
      `${name} suffers a multi-hour telemetry blackout during peak winter demand`,
      ...base.wildcards.slice(1),
    ],
  };
  return { params, payload };
}

async function loadRepairModule() {
  const mod = await import("../entityNameRepair.ts");
  return mod as typeof import("../entityNameRepair.ts");
}

test("Stage 3: replaces invented name with the same descriptive role across title, prose, and wildcards without changing anything else", async () => {
  const { repairInventedEntityNames } = await loadRepairModule();
  const { params, payload } = makePayloadWithName("Verity");
  // Inject a second occurrence inside catalyst so the detector flags "Verity"
  // even though it also appears in the title (mimicking a mid-sentence invented name
  // that leaked into title and wildcards).
  const payloadNoTitle = {
    ...structuredClone(payload),
    title: "Regional Grid Coordination Transition",
  };
  const preWarnings = runSemanticValidation(
    payloadNoTitle as unknown as Record<string, unknown>,
    25,
    40,
    0.8,
    { parameters: params },
  ).warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME");
  assert.ok(preWarnings.length > 0, "Expected Verity to be flagged before repair");

  // Use roleOverrides so we test exact role consistency across all fields including title & wildcards
  const result = await repairInventedEntityNames({
    payload,
    parameters: params,
    targetNames: ["Verity"],
    roleOverrides: { Verity: "the grid operator" },
  });

  assert.equal(result.accepted, true);
  assert.equal(result.changed, true);
  assert.equal(result.payload.title, "the grid operator Grid Coordination Transition");
  assert.ok(result.payload.executive_summary.includes("In this scenario, the grid operator coordinates"));
  assert.ok(result.payload.narrative_arcs.catalyst.includes("prompt the grid operator to adopt"));
  assert.equal(
    result.payload.wildcards[0],
    "the grid operator suffers a multi-hour telemetry blackout during peak winter demand",
  );
  // Untouched sections must remain byte-for-byte identical
  assert.equal(result.payload.narrative_arcs.acceleration, payload.narrative_arcs.acceleration);
  assert.equal(result.payload.implications.economic, payload.implications.economic);
  // No occurrence of old name remains anywhere
  assert.ok(!JSON.stringify(result.payload).includes("Verity"));
  // Repair log records old name, new role, and changed fields
  assert.equal(result.log.replacements.length, 1);
  assert.equal(result.log.replacements[0].old_name, "Verity");
  assert.equal(result.log.replacements[0].new_role, "the grid operator");
  assert.ok(result.log.replacements[0].fields_changed.includes("title"));
  assert.ok(result.log.replacements[0].fields_changed.includes("executive_summary"));
  assert.ok(result.log.replacements[0].fields_changed.includes("narrative_arcs.catalyst"));
  assert.ok(result.log.replacements[0].fields_changed.includes("wildcards[0]"));
});

test("Stage 3: reprompt rejection keeps original and warning if new name, short text, or parameter conflict is introduced", async () => {
  const { repairInventedEntityNames } = await loadRepairModule();
  const { params, payload } = makePayloadWithName("GlobalSynapse");
  payload.title = "Regional Grid Coordination Transition";
  params.alignment_and_control.alignment_maturity = 0.2;
  params.geopolitical_competition.polarity = "unipolar";

  // Reprompt tries to introduce a new invented name, shorten a field, and cause a polarity conflict
  const result = await repairInventedEntityNames({
    payload,
    parameters: params,
    targetNames: ["GlobalSynapse"],
    roleOverrides: { GlobalSynapse: "the grid operator" },
    allowDeterministicFallback: false,
    repromptField: async ({ fieldPath }) => {
      if (fieldPath === "executive_summary") {
        return "Too short summary.";
      }
      if (fieldPath === "narrative_arcs.catalyst") {
        return "Early outages prompt NeuroGrid to take control across regional substations with unipolar tension replaced by a multipolar order across every continent and hub for years to come while regulators observe carefully.";
      }
      return null;
    },
  });

  assert.equal(result.accepted, false);
  assert.equal(result.changed, false);
  // Original text kept intact
  assert.equal(result.payload.title, payload.title);
  assert.equal(result.payload.executive_summary, payload.executive_summary);
  assert.equal(result.payload.narrative_arcs.catalyst, payload.narrative_arcs.catalyst);
  assert.ok(result.log.rejected_reasons.length > 0);
  assert.ok(result.remainingWarnings.some((w) => w.code === "INVENTED_ENTITY_NAME"));
});

test("Stage 3: OasiosStore.repairScenarioEntityNames saves a new version, never overwrites original, and comparison counts repaired apart", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-stage3-repair-"));
  const storePath = path.join(tmpDir, "oasios_store.json");
  try {
    const store = new OasiosStore(storePath);
    const exp = store.createExperiment({
      name: "stage3_exp",
      generation_method: "speculative",
      random_seed: 333,
    });
    const { params, payload } = makePayloadWithName("GlobalSynapse");
    payload.title = "Regional Grid Coordination Transition";
    const now = new Date().toISOString();
    const orig: ScenarioRecord = {
      id: "sc-orig-s3",
      experiment_id: exp.id,
      parameter_set_id: "ps-s3-1",
      title: payload.title,
      summary: payload.executive_summary,
      narrative: `CATALYST: ${payload.narrative_arcs.catalyst}`,
      structured_data: params,
      assembled_data: {
        scenario: payload,
        provenance: { generator_class: "ScenarioGenerator", random_seed: 333 },
        correction_attempts: 0,
        validation: { passed: true },
      },
      generation_method: "speculative",
      model_name: "oasios-deterministic-template-v2",
      model_version: "deterministic-v2",
      prompt_version: "v1.1",
      schema_version: "0.1.0",
      random_seed: 333,
      parent_scenario_ids: [],
      status: "validated",
      created_at: now,
      updated_at: now,
      validated_at: now,
    };
    store.scenarios.set(orig.id, orig);

    const repairFn = (store as unknown as {
      repairScenarioEntityNames?: (
        scenarioId: string,
        opts?: { roleOverrides?: Record<string, string> },
      ) => Promise<{
        repaired: boolean;
        original: ScenarioRecord;
        scenario: ScenarioRecord | null;
      }>;
    }).repairScenarioEntityNames;
    assert.equal(typeof repairFn, "function", "Expected OasiosStore.repairScenarioEntityNames to exist");

    const res = await repairFn!.call(store, orig.id, {
      roleOverrides: { GlobalSynapse: "the grid operator" },
    });
    assert.equal(res.repaired, true);
    assert.ok(res.scenario);
    assert.notEqual(res.scenario.id, orig.id);
    assert.deepEqual(res.scenario.parent_scenario_ids, [orig.id]);
    // Original scenario must remain completely untouched
    const origAfter = store.scenarios.get(orig.id);
    assert.equal(origAfter?.title, orig.title);
    assert.ok(origAfter?.assembled_data.scenario.executive_summary.includes("GlobalSynapse"));
    // Repaired version is marked
    const repairedSc = res.scenario;
    assert.ok(!repairedSc.assembled_data.scenario.executive_summary.includes("GlobalSynapse"));
    assert.ok(repairedSc.assembled_data.scenario.executive_summary.includes("the grid operator"));

    // Comparisons count repaired scenarios apart
    const expPair = explainScenarioPair(origAfter as never, repairedSc as never);
    assert.equal(expPair.entityNameRepairedA, false);
    assert.equal(expPair.entityNameRepairedB, true);
    assert.equal(expPair.entityNameRepairedCount, 1);

    const counts = countEntityNameRepairedScenarios([origAfter as never, repairedSc as never]);
    assert.deepEqual(counts, { total: 2, repaired: 1, unrepaired: 1 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
