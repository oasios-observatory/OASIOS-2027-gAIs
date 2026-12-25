import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { verifySchemaTypeParity } from "../../scripts/check-schemas.ts";
import {
  repairEvolvedParameters,
  runEvolutionPipeline,
} from "../evolutionEngine.ts";
import {
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
  synthesizeMultiAsiParameters,
  synthesizeMultiAsiPayload,
} from "../multiAsiEngine.ts";
import {
  generateEvidenceParameters,
  generateSpeculativeParameters,
} from "../parameterEngine.ts";
import {
  CROSS_FIELD_RULES,
  validateParameterSchema,
  validateParameters,
  validateParametersDetailed,
  validateScenarioSchema,
} from "../parameterRules.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { store } from "../store.ts";
import type { ParameterConfig, ScenarioPayload, ScenarioRecord, SignalRecord } from "../types.ts";
import {
  runConsistencyValidation,
  runStructuralValidation,
  validateScenarioWithRepair,
} from "../validationEngine.ts";

function buildValidScenarioRecord(seed = 200): ScenarioRecord {
  const params = generateSpeculativeParameters(seed, true);
  const paramSetId = crypto.randomUUID();
  const payload = synthesizeScenarioPayload(params, paramSetId, "speculative", seed);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  return {
    id,
    experiment_id: crypto.randomUUID(),
    parameter_set_id: paramSetId,
    title: payload.title,
    summary: payload.executive_summary,
    narrative: Object.values(payload.narrative_arcs).join("\n\n"),
    structured_data: params,
    assembled_data: {
      scenario: payload,
      provenance: { generator_class: "TestFixture", random_seed: seed },
      correction_attempts: 0,
      validation: { passed: true },
    },
    generation_method: "speculative",
    model_name: "oasios-deterministic-template-v2",
    model_version: "latest",
    prompt_version: "v1.1",
    schema_version: "0.1.0",
    random_seed: seed,
    parent_scenario_ids: [],
    status: "validated",
    created_at: now,
    updated_at: now,
    validated_at: now,
  };
}

test("Schema <-> TypeScript parity check passes for all 14 ParameterConfig enums and 3 ScenarioPayload enums", () => {
  const res = verifySchemaTypeParity();
  assert.equal(res.ok, true, `Parity errors: ${res.errors.join("; ")}`);
  assert.equal(res.parameterEnums, 14);
  assert.equal(res.scenarioEnums, 3);
});

test("parameter_schema.json enumerates all 14 categorical enum fields with additionalProperties: false", () => {
  const schema = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "config", "schemas", "parameter_schema.json"),
      "utf-8"
    )
  ) as {
    additionalProperties: boolean;
    properties: Record<
      string,
      { additionalProperties: boolean; properties: Record<string, { enum?: unknown[] }> }
    >;
  };
  assert.equal(schema.additionalProperties, false);
  let enumCount = 0;
  for (const domain of Object.values(schema.properties)) {
    assert.equal(domain.additionalProperties, false);
    for (const field of Object.values(domain.properties)) {
      if (Array.isArray(field.enum) && field.enum.length > 0) {
        enumCount += 1;
      }
    }
  }
  assert.equal(enumCount, 14);
});

test("store.ingestScenario rejects out-of-enum categorical values on ParameterConfig and ScenarioPayload", () => {
  const baseCount = store.scenarios.size;

  const badParamScenario = buildValidScenarioRecord(201);
  (badParamScenario.structured_data.geopolitical_competition as unknown as Record<string, unknown>).polarity =
    "tripolar_invalid";

  assert.throws(
    () => store.ingestScenario(badParamScenario),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Scenario ingestion rejected/);
      assert.match(err.message, /Invalid enum value 'tripolar_invalid'/);
      assert.match(err.message, /geopolitical_competition\.polarity/);
      return true;
    }
  );
  assert.equal(store.scenarios.has(badParamScenario.id), false);

  const badPayloadScenario = buildValidScenarioRecord(202);
  (badPayloadScenario.assembled_data.scenario.emergence_profile as unknown as Record<string, unknown>).mode =
    "galactic_mind_invalid";

  assert.throws(
    () => store.ingestScenario(badPayloadScenario),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Scenario ingestion rejected/);
      assert.match(err.message, /Invalid enum value 'galactic_mind_invalid'/);
      assert.match(err.message, /emergence_profile\.mode/);
      return true;
    }
  );
  assert.equal(store.scenarios.has(badPayloadScenario.id), false);
  assert.equal(store.scenarios.size, baseCount);
});

test("store.ingestScenario rejects extra properties (additionalProperties: false) on ParameterConfig and ScenarioPayload", () => {
  const extraParamScenario = buildValidScenarioRecord(203);
  (extraParamScenario.structured_data as unknown as Record<string, unknown>).unexpected_root_field = true;
  (extraParamScenario.structured_data.governance_regime as unknown as Record<string, unknown>).rogue_field = 42;

  assert.throws(
    () => store.ingestScenario(extraParamScenario),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Scenario ingestion rejected/);
      assert.match(err.message, /Unexpected extra property/);
      return true;
    }
  );
  assert.equal(store.scenarios.has(extraParamScenario.id), false);

  const extraPayloadScenario = buildValidScenarioRecord(204);
  (extraPayloadScenario.assembled_data.scenario as unknown as Record<string, unknown>).llm_scratchpad = "leak";

  assert.throws(
    () => store.ingestScenario(extraPayloadScenario),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Scenario ingestion rejected/);
      assert.match(err.message, /Unexpected extra property 'llm_scratchpad'/);
      return true;
    }
  );
  assert.equal(store.scenarios.has(extraPayloadScenario.id), false);
});

test("store.ingestScenario accepts soft cross-field warnings while still reporting them via validateParametersDetailed", () => {
  // Built-in cross-field rules are now "soft" plausibility heuristics, so ingestion
  // preserves them instead of rejecting; Draft-07 schema errors remain hard rejections.
  const unipolarConflict = buildValidScenarioRecord(205);
  unipolarConflict.structured_data.geopolitical_competition.polarity = "unipolar";
  unipolarConflict.structured_data.technological_concentration.market_structure = "oligopoly";
  unipolarConflict.structured_data.technological_concentration.frontier_actor_count = 9;
  assert.doesNotThrow(() => store.ingestScenario(unipolarConflict));
  assert.ok(
    validateParametersDetailed(unipolarConflict.structured_data).softIssues.some(
      (w) => w.code === "UNIPOLAR_ACTOR_CAP",
    ),
  );

  const alignDecepConflict = buildValidScenarioRecord(206);
  alignDecepConflict.structured_data.alignment_and_control.alignment_maturity = 0.82;
  alignDecepConflict.structured_data.alignment_and_control.corrigibility = "conditionally_stable";
  alignDecepConflict.structured_data.alignment_and_control.deception_risk = 0.74;
  assert.doesNotThrow(() => store.ingestScenario(alignDecepConflict));
  assert.ok(
    validateParametersDetailed(alignDecepConflict.structured_data).softIssues.some(
      (w) => w.code === "HIGH_ALIGNMENT_HIGH_DECEPTION",
    ),
  );

  const monopolyConflict = buildValidScenarioRecord(207);
  monopolyConflict.structured_data.technological_concentration.market_structure = "monopoly";
  monopolyConflict.structured_data.technological_concentration.frontier_actor_count = 5;
  assert.doesNotThrow(() => store.ingestScenario(monopolyConflict));
  assert.ok(
    validateParametersDetailed(monopolyConflict.structured_data).softIssues.some(
      (w) => w.code === "MONOPOLY_ACTOR_CAP",
    ),
  );
});

test("runStructuralValidation and runConsistencyValidation enforce Draft-07 schemas and shared rules on structured_data", () => {
  const fixture = buildValidScenarioRecord(208);
  const badPayload = JSON.parse(JSON.stringify(fixture.assembled_data.scenario)) as Record<string, unknown>;
  badPayload.extra_injected = "bad";
  (badPayload.emergence_profile as Record<string, unknown>).takeoff_speed = "warp_invalid";

  const structRes = runStructuralValidation(badPayload);
  assert.equal(structRes.passed, false);
  assert.ok(structRes.errors.some((e) => e.message.includes("extra_injected")));
  assert.ok(structRes.errors.some((e) => e.message.includes("warp_invalid")));

  const badParams = JSON.parse(JSON.stringify(fixture.structured_data)) as ParameterConfig;
  badParams.geopolitical_competition.polarity = "unipolar";
  badParams.technological_concentration.market_structure = "oligopoly";
  badParams.technological_concentration.frontier_actor_count = 8;
  badParams.alignment_and_control.alignment_maturity = 0.75;
  badParams.alignment_and_control.deception_risk = 0.72;
  (badParams.asi_emergence as unknown as Record<string, unknown>).emergence_mode = "invalid_mode";

  const syncedPayload = synthesizeScenarioPayload(
    { ...fixture.structured_data },
    fixture.parameter_set_id,
    "speculative",
    208
  );
  const consRes = runConsistencyValidation(
    syncedPayload as unknown as Record<string, unknown>,
    badParams
  );
  assert.equal(consRes.passed, false);
  assert.ok(
    consRes.errors.some((e) => e.code === "PARAMETER_SCHEMA_VIOLATION"),
    "Expected PARAMETER_SCHEMA_VIOLATION from Ajv re-check on structured_data"
  );
  // Schema violations remain errors; soft cross-field rules emit warnings.
  assert.ok(
    consRes.warnings.some((w) => w.code === "PARAMETER_CONTRADICTION:UNIPOLAR_ACTOR_CAP"),
    "Expected UNIPOLAR_ACTOR_CAP warning from soft shared rules on structured_data"
  );
  assert.ok(
    consRes.warnings.some((w) => w.code === "PARAMETER_CONTRADICTION:HIGH_ALIGNMENT_HIGH_DECEPTION"),
    "Expected HIGH_ALIGNMENT_HIGH_DECEPTION warning from soft shared rules on structured_data"
  );
});

test("repairEvolvedParameters repairs all shared cross-field rules including unipolar+>6 and high-alignment+high-deception", () => {
  const params = generateSpeculativeParameters(301, true);
  params.technological_concentration.market_structure = "oligopoly";
  params.geopolitical_competition.polarity = "unipolar";
  params.technological_concentration.frontier_actor_count = 14;
  params.alignment_and_control.alignment_maturity = 0.85;
  params.alignment_and_control.corrigibility = "conditionally_stable";
  params.alignment_and_control.deception_risk = 0.78;
  params.asi_emergence.takeoff_speed = "soft_multi_decade";
  params.ai_capability_progression.horizon_years = 4;
  params.governance_regime.regulatory_model = "laissez_faire";
  params.governance_regime.enforcement_capacity = 0.9;

  const repairs = repairEvolvedParameters(params);
  assert.ok(repairs.some((r) => r.includes("unipolar")));
  assert.ok(repairs.some((r) => r.includes("alignment_maturity >= 0.7")));
  assert.ok(repairs.some((r) => r.includes("soft_multi_decade")));
  assert.ok(repairs.some((r) => r.includes("laissez_faire")));

  params.alignment_and_control.corrigibility = "verified_corrigible";
  params.alignment_and_control.deception_risk = 0.56;
  const corrigibleRepairs = repairEvolvedParameters(params);
  assert.ok(corrigibleRepairs.some((r) => r.includes("verified_corrigible")));

  const check = validateParameters(params);
  assert.equal(check.valid, true, `Repaired params still invalid: ${check.errors.join("; ")}`);
  assert.ok(params.technological_concentration.frontier_actor_count <= 6);
  assert.ok(params.alignment_and_control.deception_risk <= 0.5);
  assert.ok(params.ai_capability_progression.horizon_years >= 10);
  assert.ok(params.governance_regime.enforcement_capacity <= 0.55);
  assert.equal(CROSS_FIELD_RULES.length, 8);
});

test("All four generator paths (speculative, evidence_based, genetic, multi_asi) produce Draft-07 and cross-field compliant records", async () => {
  for (let seed = 200; seed < 225; seed += 1) {
    const spec = generateSpeculativeParameters(seed, true);
    assert.equal(validateParameterSchema(spec).valid, true);
    assert.equal(validateParameters(spec).valid, true);
  }

  const signals: SignalRecord[] = [
    {
      id: "sig_1",
      title: "Alignment verification test",
      description: null,
      source_name: "arxiv",
      source_url: "https://arxiv.org/abs/2611.04120",
      publication_date: "2026-11-24",
      collection_date: "2026-11-24",
      signal_type: "research_paper",
      classification: "alignment",
      relevance_score: 0.8,
      confidence_score: 0.8,
      content: "Alignment verification and interpretability benchmarks.",
      metadata: {},
      content_hash: "h1",
      created_at: "2026-11-24T00:00:00Z",
    },
  ];
  for (let seed = 300; seed < 312; seed += 1) {
    const ev = generateEvidenceParameters(signals, seed);
    assert.equal(validateParameters(ev.parameters).valid, true);
  }

  // Multi-ASI edge case: dominant monopoly share (0.85) with 3 instances
  const preset = MULTI_ASI_PRESETS[0];
  const dominantInstances = preset.asi_instances.map((inst, idx) => ({
    ...inst,
    capability_share: idx === 0 ? 0.85 : 0.075,
  }));
  const synthesized = synthesizeMultiAsiParameters(
    dominantInstances,
    [],
    "asymmetric_hegemony",
    {
      asi_count: 3,
      distinct_sponsors: 3,
      distinct_substrates: 3,
      distinct_architectures: 3,
      engineered_count: 2,
      emergent_count: 1,
      forked_instance_count: 0,
      power_asymmetry_hhi: 0.73,
      coordination_stability: 0.5,
      escalatory_flashpoint_risk: 0.4,
      shared_governance_protocol: "hegemonic_containment",
    },
    455
  );
  assert.equal(validateParameters(synthesized).valid, true);

  const multiOut = await runMultiAsiPipeline({
    preset_id: preset.id,
    random_seed: 452,
    use_ollama: false,
  });
  for (const sc of multiOut.scenarios) {
    assert.equal(validateParameterSchema(sc.structured_data).valid, true);
    assert.equal(validateScenarioSchema(sc.assembled_data.scenario).valid, true);
    assert.equal(validateParameters(sc.structured_data).valid, true);
  }

  const p1 = buildValidScenarioRecord(501);
  const p2 = buildValidScenarioRecord(502);
  const evoOut = await runEvolutionPipeline({
    parent_scenarios: [p1, p2],
    generations: 2,
    population_size: 4,
    offspring_count: 2,
    random_seed: 707,
    use_ollama: false,
  });
  assert.ok(evoOut.scenarios.length >= 1);
  for (const sc of evoOut.scenarios) {
    assert.equal(validateParameterSchema(sc.structured_data).valid, true);
    assert.equal(validateScenarioSchema(sc.assembled_data.scenario).valid, true);
    assert.equal(validateParameters(sc.structured_data).valid, true);
    const audit = validateScenarioWithRepair(sc.assembled_data.scenario, sc.structured_data);
    assert.equal(audit.passed, true);
  }
});

test("ScenarioPayload Ajv validator rejects malformed fields even when type-casted", () => {
  const valid = buildValidScenarioRecord(600).assembled_data.scenario as ScenarioPayload;
  assert.equal(validateScenarioSchema(valid).valid, true);
  const missingReq = { ...valid } as Record<string, unknown>;
  delete missingReq.executive_summary;
  assert.equal(validateScenarioSchema(missingReq).valid, false);
});

test("Deterministic narrative templates prevent bottleneck=none leaks, duplicate nouns, a/an errors, and singular/plural mismatches", () => {
  const assertCleanGrammar = (payload: ScenarioPayload, label: string) => {
    const blocks = [
      payload.title,
      payload.executive_summary,
      payload.narrative_arcs.catalyst,
      payload.narrative_arcs.acceleration,
      payload.narrative_arcs.inflection_point,
      payload.narrative_arcs.stabilization,
      payload.implications.economic,
      payload.implications.geopolitical,
      payload.implications.societal,
      payload.implications.alignment,
      ...payload.wildcards,
    ];
    for (const block of blocks) {
      assert.doesNotMatch(block, /\bnone\b/i, `[${label}] Leaked raw 'none' in: ${block}`);
      assert.doesNotMatch(
        block,
        /\b([a-z]{3,})\s+\1\b/i,
        `[${label}] Doubled word in: ${block}`
      );
      assert.doesNotMatch(
        block,
        /\b1\s+(actors|hubs|labs|providers|sites|coalitions|substrates|instances|stacks|networks|clusters|collectives|architectures|systems|entrants|organizations|contenders|teams|groups|operators|participants|players|nodes|facilities|complexes|campuses|laboratories|centers|satellites|regions|nations|allies|conglomerates|supercomputers|forks|shards|agents|couplings|channels|pathways|paths|designs|families|counterparts|entities|clouds|pools)\b/i,
        `[${label}] Plural noun with count 1 in: ${block}`
      );
      assert.doesNotMatch(
        block,
        /\ba\s+(oligopoly|unaligned|acute|asymmetric|8-|11-|18-|8x|11x|18x)/i,
        `[${label}] Wrong indefinite article 'a' before vowel sound in: ${block}`
      );
    }
  };

  const base = generateSpeculativeParameters(901, true);
  base.technological_development.hardware_bottleneck = "none";
  base.technological_concentration.market_structure = "oligopoly";
  base.technological_concentration.frontier_actor_count = 1;
  base.alignment_and_control.corrigibility = "unaligned";
  base.alignment_and_control.alignment_maturity = 0.5;
  base.alignment_and_control.deception_risk = 0.5;
  base.asi_emergence.emergence_mode = "constrained_oracle_architecture";
  base.asi_emergence.takeoff_speed = "acute_days";
  base.ai_architecture.paradigm = "world_model_agents";
  base.ai_capability_progression.horizon_years = 8;
  base.economic_transformation.productivity_multiplier = 8;

  for (const bottleneck of ["none", "semiconductor_supply", "energy", "memory_bandwidth"] as const) {
    for (const polarity of ["unipolar", "bipolar", "multipolar", "non_state_dominated"] as const) {
      for (let seed = 1; seed <= 12; seed += 1) {
        const params: ParameterConfig = JSON.parse(JSON.stringify(base));
        params.technological_development.hardware_bottleneck = bottleneck;
        params.geopolitical_competition.polarity = polarity;
        params.alignment_and_control.corrigibility =
          seed % 3 === 0 ? "verified_corrigible" : seed % 2 === 0 ? "conditionally_stable" : "unaligned";
        params.alignment_and_control.alignment_maturity = seed % 3 === 0 ? 0.8 : 0.5;
        params.alignment_and_control.deception_risk = seed % 3 === 0 ? 0.25 : 0.45;
        const payload = synthesizeScenarioPayload(params, "ps-grammar", "speculative", seed);
        assertCleanGrammar(payload, `${bottleneck}/${polarity}/${seed}`);
        const audit = validateScenarioWithRepair(payload, params);
        assert.equal(audit.passed, true, `Validation failed for ${bottleneck}/${polarity}/${seed}`);
      }
    }
  }

  // Multi-ASI grammar sweep with bottleneck=none & semiconductor_supply + oligopoly + asymmetric_hegemony + acute_days
  const preset = MULTI_ASI_PRESETS[0];
  const singleEmergentInstances = preset.asi_instances.map((inst, idx) => ({
    ...inst,
    origin_type: idx === 0 ? ("emergent" as const) : ("engineered" as const),
    lineage: idx === 1 ? ("forked_instance" as const) : ("distinct_origin" as const),
  }));
  const multiParams = synthesizeMultiAsiParameters(
    singleEmergentInstances,
    [],
    "asymmetric_hegemony",
    {
      asi_count: 3,
      distinct_sponsors: 3,
      distinct_substrates: 1,
      distinct_architectures: 1,
      engineered_count: 2,
      emergent_count: 1,
      forked_instance_count: 1,
      power_asymmetry_hhi: 0.45,
      coordination_stability: 0.6,
      escalatory_flashpoint_risk: 0.35,
      shared_governance_protocol: "hegemonic_containment",
    },
    99
  );
  multiParams.technological_development.hardware_bottleneck = "none";
  multiParams.technological_concentration.market_structure = "oligopoly";
  multiParams.asi_emergence.takeoff_speed = "acute_days";
  multiParams.ai_capability_progression.horizon_years = 8;

  for (const bottleneck of ["none", "semiconductor_supply"] as const) {
    multiParams.technological_development.hardware_bottleneck = bottleneck;
    for (let seed = 1; seed <= 8; seed += 1) {
      const payload = synthesizeMultiAsiPayload(
        multiParams,
        {
          ecosystem_regime: "asymmetric_hegemony",
          asi_instances: singleEmergentInstances,
          interaction_edges: [],
          source_scenario_ids: [],
          ecosystem_metrics: {
            asi_count: 3,
            distinct_sponsors: 3,
            distinct_substrates: 1,
            distinct_architectures: 1,
            engineered_count: 2,
            emergent_count: 1,
            forked_instance_count: 1,
            power_asymmetry_hhi: 0.45,
            coordination_stability: 0.6,
            escalatory_flashpoint_risk: 0.35,
            shared_governance_protocol: "hegemonic_containment",
          },
        },
        seed
      );
      assertCleanGrammar(payload, `multi/${bottleneck}/${seed}`);
      const audit = validateScenarioWithRepair(payload, multiParams);
      assert.equal(audit.passed, true, `Multi-ASI validation failed for ${bottleneck}/${seed}`);
    }
  }
});

