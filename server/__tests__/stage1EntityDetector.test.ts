import assert from "node:assert/strict";
import test from "node:test";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { runSemanticValidation } from "../validationEngine.ts";

function inventedNamesFrom(
  modify: (payload: ReturnType<typeof synthesizeScenarioPayload>) => void,
  allowedProperNouns?: string[],
): string[] {
  const params = generateSpeculativeParameters(701, true);
  // Ensure "universal_basic_income" is NOT the active distribution_model so the test catches missing policy-term allowlisting.
  params.economic_transformation.distribution_model = "market_concentrated";
  const payload = synthesizeScenarioPayload(params, "ps-stage1-entity", "speculative", 701);
  modify(payload);
  const sem = runSemanticValidation(
    payload as unknown as Record<string, unknown>,
    undefined,
    undefined,
    undefined,
    { parameters: params, allowedProperNouns },
  );
  return sem.warnings
    .filter((w) => w.code === "INVENTED_ENTITY_NAME")
    .map((w) => w.message);
}

test("Stage 1: INVENTED_ENTITY_NAME does not flag countries or regions", () => {
  const warnings = inventedNamesFrom((p) => {
    p.implications.geopolitical =
      "Semiconductor oversight coordinated between Germany, France, Brazil, Switzerland, Netherlands, South Korea, Saudi Arabia, United Kingdom, United States, Ukraine, Israel, Nigeria, Indonesia, and Australia across frontier compute clusters.";
  });
  assert.deepEqual(warnings, []);
});

test("Stage 1: INVENTED_ENTITY_NAME does not flag known organizations", () => {
  const warnings = inventedNamesFrom((p) => {
    p.narrative_arcs.acceleration =
      "Benchmark audits involved OpenAI, Anthropic, DeepMind, Microsoft, Google, Nvidia, ByteDance, CoreWeave, Brookings, and the World Bank alongside the Federal Reserve and European Commission for frontier AI models.";
  });
  assert.deepEqual(warnings, []);
});

test("Stage 1: INVENTED_ENTITY_NAME does not flag capitalized policy or parameter terms", () => {
  const warnings = inventedNamesFrom((p) => {
    p.implications.economic =
      "Lawmakers debated Universal Basic Income, Public Compute Dividends, Post Scarcity Commons, a Compute Cap Regime, National Licensing, an International Treaty, World Model Agents, Open Weights Diffusion, and Human Agency Preservation for frontier AI deployments.";
  });
  assert.deepEqual(warnings, []);
});

test("Stage 1: INVENTED_ENTITY_NAME catches CamelCase names mid-sentence and at sentence start", () => {
  const midWarnings = inventedNamesFrom((p) => {
    p.narrative_arcs.catalyst =
      "Rapid scaling accelerated when GlobalSynapse deployed autonomous compute scheduling across regional data centers and model training clusters.";
  });
  assert.ok(
    midWarnings.some((m) => m.includes("GlobalSynapse")),
    `Expected GlobalSynapse to be flagged mid-sentence, got: ${JSON.stringify(midWarnings)}`,
  );

  const startWarnings = inventedNamesFrom((p) => {
    p.narrative_arcs.inflection_point =
      "NeuroGrid triggered a sudden reallocation of frontier GPU clusters across autonomous research labs before regulators responded.";
  });
  assert.ok(
    startWarnings.some((m) => m.includes("NeuroGrid")),
    `Expected NeuroGrid to be flagged at sentence start, got: ${JSON.stringify(startWarnings)}`,
  );
});

test("Stage 1: INVENTED_ENTITY_NAME still flags invented proper nouns such as Verity", () => {
  const warnings = inventedNamesFrom((p) => {
    p.implications.alignment =
      "Independent auditors struggled to verify alignment guarantees after Verity expanded autonomous deployment across frontier AI systems.";
  });
  assert.ok(
    warnings.some((m) => m.includes("Verity")),
    `Expected Verity to be flagged, got: ${JSON.stringify(warnings)}`,
  );
});

test("Stage 1: declared Multi-ASI codenames and sponsors (including CamelCase) stay allowed", () => {
  const warnings = inventedNamesFrom(
    (p) => {
      p.narrative_arcs.acceleration =
        "Multi-actor coordination paired GlobalSynapse and Aegis-Frontier with Meridian Frontier Labs and Helios Cognitive Systems during cross-cluster safety evaluations.";
    },
    ["GlobalSynapse", "Aegis-Frontier", "Meridian Frontier Labs", "Helios Cognitive Systems"],
  );
  assert.deepEqual(warnings, []);
});
