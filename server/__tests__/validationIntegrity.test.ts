import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import type { ParameterConfig, ScenarioPayload, SignalRecord } from "../types.ts";
import {
  loadValidationSettings,
  runConsistencyValidation,
  runSemanticValidation,
  validateScenarioBatchIntegrity,
  validateScenarioWithRepair,
} from "../validationEngine.ts";

function buildMultipolarParams(seed = 211): ParameterConfig {
  const params = generateSpeculativeParameters(seed, true);
  params.geopolitical_competition.polarity = "multipolar";
  params.technological_concentration.market_structure = "oligopoly";
  params.technological_concentration.frontier_actor_count = 6;
  params.alignment_and_control.alignment_maturity = 0.25;
  params.alignment_and_control.deception_risk = 0.72;
  params.governance_regime.regulatory_model = "laissez_faire";
  params.governance_regime.enforcement_capacity = 0.28;
  return params;
}

test("TEXT_PARAMETER_CONFLICT is severity 'error' across geopolitical, executive_summary, alignment, and laissez-faire auditing conflicts", () => {
  const params = buildMultipolarParams(211);
  const cleanPayload = synthesizeScenarioPayload(params, "ps-conflict", "speculative", 211);

  // 1. Geopolitical unipolar prose under multipolar parameters
  const geoConflictPayload: ScenarioPayload = structuredClone(cleanPayload);
  geoConflictPayload.implications.geopolitical =
    "One dominant technological pole enforces a unipolar international hierarchy across all rival computing centers and export channels while dictating frontier compliance norms globally without multipolar counterbalance.";
  geoConflictPayload.executive_summary =
    "Across a rapid ten-year horizon, a single dominant superpower establishes unipolar global stewardship over frontier artificial superintelligence clusters despite ongoing hardware scaling limits and rising competitive pressure across advanced industrial supply chains worldwide.";

  const consistency = runConsistencyValidation(
    geoConflictPayload as unknown as Record<string, unknown>,
    params
  );
  assert.equal(consistency.passed, false);
  const textConflicts = consistency.errors.filter(
    (e) => e.code === "TEXT_PARAMETER_CONFLICT"
  );
  assert.ok(
    textConflicts.some((e) => e.path === "implications.geopolitical" && e.severity === "error"),
    "Expected TEXT_PARAMETER_CONFLICT with severity=error on implications.geopolitical"
  );
  assert.ok(
    textConflicts.some((e) => e.path === "executive_summary" && e.severity === "error"),
    "Expected TEXT_PARAMETER_CONFLICT with severity=error on executive_summary"
  );
  assert.equal(
    consistency.warnings.filter((w) => w.code === "TEXT_PARAMETER_CONFLICT").length,
    0,
    "TEXT_PARAMETER_CONFLICT must never be emitted as warning"
  );

  // 2. Optimistic alignment claim under low alignment_maturity (0.25)
  const alignConflictPayload: ScenarioPayload = structuredClone(cleanPayload);
  alignConflictPayload.implications.alignment =
    "Independent verifiers confirm frontier models are provably and guaranteed safe with formal invariants completely eliminating instrumental risk across long-horizon planning deployments globally.";
  const alignCheck = runConsistencyValidation(
    alignConflictPayload as unknown as Record<string, unknown>,
    params
  );
  assert.equal(alignCheck.passed, false);
  assert.ok(
    alignCheck.errors.some(
      (e) => e.code === "TEXT_PARAMETER_CONFLICT" && e.path === "implications.alignment"
    )
  );

  // 3. Laissez-faire stabilization claiming mandatory statutory auditing
  const auditConflictPayload: ScenarioPayload = structuredClone(cleanPayload);
  auditConflictPayload.narrative_arcs.stabilization =
    "Mature public regulators institutionalize continuous auditing mandates and statutory licensing gates across every commercial laboratory to stabilize economic productivity and preserve human oversight over frontier clusters worldwide.";
  const auditCheck = runConsistencyValidation(
    auditConflictPayload as unknown as Record<string, unknown>,
    params
  );
  assert.equal(auditCheck.passed, false);
  assert.ok(
    auditCheck.errors.some(
      (e) => e.code === "TEXT_PARAMETER_CONFLICT" && e.path === "narrative_arcs.stabilization"
    )
  );
});

test("targeted narrative repair fixes unipolar-under-multipolar prose conflict without modifying parameters or non-conflicting sections", () => {
  const params = buildMultipolarParams(215);
  const beforeParams = structuredClone(params);
  const basePayload = synthesizeScenarioPayload(params, "ps-repair", "speculative", 215);

  const fixturePayload: ScenarioPayload = structuredClone(basePayload);
  // Inject explicit unipolar assertion under multipolar parameters
  fixturePayload.implications.geopolitical =
    "Strategic power consolidates under unipolar supremacy as one solitary nation controls all frontier compute fabrication, licensing treaties, and automated intelligence hubs across the globe without competing sovereign blocs.";

  const preCheck = runConsistencyValidation(
    fixturePayload as unknown as Record<string, unknown>,
    params
  );
  assert.equal(preCheck.passed, false);

  const untouchedEconomicBefore = fixturePayload.implications.economic;
  const untouchedSocietalBefore = fixturePayload.implications.societal;

  const audit = validateScenarioWithRepair(fixturePayload, params, {
    randomSeed: 215,
  });

  // Parameters must never be edited to fit faulty prose
  assert.deepStrictEqual(params, beforeParams);

  // Repaired scenario passes validation with corrected multipolar geopolitical prose
  assert.equal(audit.passed, true);
  assert.equal(audit.terminationReason, "passed");
  assert.ok(audit.attemptCount >= 1);
  assert.ok(audit.repairsApplied >= 1);
  assert.ok(audit.fieldsChanged.includes("implications.geopolitical"));
  assert.ok(audit.conflictTypes.includes("TEXT_PARAMETER_CONFLICT"));
  assert.equal(
    /\bunipolar\b/i.test(audit.finalPayload.implications.geopolitical),
    false,
    "Repaired geopolitical section must not claim unipolar order under multipolar parameters"
  );
  assert.ok(
    /\bmultipolar\b|\brival\b|\bcoalitions\b/i.test(audit.finalPayload.implications.geopolitical),
    "Repaired geopolitical section should reflect multipolar parameters"
  );

  // Non-conflicting sections remain untouched by targeted repair
  assert.equal(audit.finalPayload.implications.economic, untouchedEconomicBefore);
  assert.equal(audit.finalPayload.implications.societal, untouchedSocietalBefore);

  // Repair attempt metadata is present in the ValidationReport correction object
  assert.ok(audit.reports.length >= 2);
  const repairCorrection = audit.reports[1].correction as Record<string, unknown>;
  assert.equal(repairCorrection.type, "targeted_narrative_repair");
  assert.deepStrictEqual(repairCorrection.fields_changed, ["implications.geopolitical"]);
});

test("semantic minimums require >=40 words for summary and >=25 words for sections, and max_correction_attempts is wired from config/settings.json", () => {
  const settings = loadValidationSettings();
  const rawSettings = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "config", "settings.json"), "utf8")
  ) as {
    validation: {
      max_correction_attempts: number;
      semantic: { min_section_words: number; min_summary_words: number; batch_duplicate_threshold: number };
    };
  };

  assert.equal(settings.max_correction_attempts, rawSettings.validation.max_correction_attempts);
  assert.equal(settings.max_correction_attempts, 2);
  assert.equal(settings.semantic.min_summary_words, 40);
  assert.equal(settings.semantic.min_section_words, 25);
  assert.equal(settings.semantic.batch_duplicate_threshold, 0.6);

  const params = generateSpeculativeParameters(301, true);
  const shortPayload = synthesizeScenarioPayload(params, "ps-short", "speculative", 301);
  shortPayload.executive_summary =
    "Over a ten-year horizon frontier capabilities advance amid tight energy bottlenecks across multipolar markets and moderate governance enforcement rates worldwide.";
  shortPayload.narrative_arcs.catalyst =
    "Automated tools speed coding experiments across six frontier firms today.";

  const semCheck = runSemanticValidation(
    shortPayload as unknown as Record<string, unknown>
  );
  assert.equal(semCheck.passed, false);
  const lowWordPaths = semCheck.errors
    .filter((e) => e.code === "LOW_WORD_COUNT")
    .map((e) => e.path);
  assert.ok(lowWordPaths.includes("executive_summary"));
  assert.ok(lowWordPaths.includes("narrative_arcs.catalyst"));

  const repaired = validateScenarioWithRepair(shortPayload, params, { randomSeed: 301 });
  assert.equal(repaired.passed, true);
  assert.ok(repaired.fieldsChanged.includes("executive_summary"));
  assert.ok(repaired.fieldsChanged.includes("narrative_arcs.catalyst"));

  // Unrepairable scenario (contradictory structured_data parameters) respects max_correction_attempts cap and never alters parameters
  const brokenParams = structuredClone(params);
  brokenParams.geopolitical_competition.polarity = "unipolar";
  brokenParams.technological_concentration.frontier_actor_count = 10; // contradicts unipolar > 6 rule
  const brokenSnapshot = structuredClone(brokenParams);

  const unrepairable = validateScenarioWithRepair(shortPayload, brokenParams, {
    maxCorrectionAttempts: 1,
    randomSeed: 301,
  });
  assert.equal(unrepairable.passed, false);
  assert.deepStrictEqual(brokenParams, brokenSnapshot);
  assert.ok(
    unrepairable.reports.length <= 2,
    `Expected <= 2 passes when maxCorrectionAttempts=1, got ${unrepairable.reports.length}`
  );
  assert.ok(
    unrepairable.conflictTypes.some((c) => c.startsWith("PARAMETER_CONTRADICTION:"))
  );
});

test("cross-scenario batch check flags identical wildcards and >60% boilerplate across scenarios", () => {
  const paramsA = generateSpeculativeParameters(401, true);
  const paramsB = generateSpeculativeParameters(402, true);
  const payloadA = synthesizeScenarioPayload(paramsA, "ps-a", "speculative", 401);
  const payloadB = synthesizeScenarioPayload(paramsB, "ps-b", "speculative", 402);

  // Two scenarios with identical wildcards sections
  payloadB.wildcards = [...payloadA.wildcards];
  const wildcardSem = runSemanticValidation(
    payloadB as unknown as Record<string, unknown>,
    undefined,
    undefined,
    undefined,
    { peerPayloads: [payloadA] }
  );
  assert.equal(wildcardSem.passed, false);
  assert.ok(
    wildcardSem.errors.some(
      (e) => e.code === "BATCH_DUPLICATE_WILDCARDS" && e.path === "wildcards"
    )
  );

  // Standalone batch integrity checker also flags the batch and both indices
  const batchWildcardCheck = validateScenarioBatchIntegrity([payloadA, payloadB]);
  assert.equal(batchWildcardCheck.passed, false);
  assert.deepStrictEqual(batchWildcardCheck.flaggedIndices, [0, 1]);
  assert.ok(
    batchWildcardCheck.issues.some((i) => i.error.code === "BATCH_DUPLICATE_WILDCARDS")
  );

  // Two scenarios sharing >60% boilerplate in a prose section (varying only a number)
  const payloadC = synthesizeScenarioPayload(paramsB, "ps-c", "speculative", 403);
  payloadC.implications.economic = payloadA.implications.economic.replace(/\b\d+(\.\d+)?x\b/, "9.9x");
  const boilerplateCheck = validateScenarioBatchIntegrity([payloadA, payloadC]);
  assert.equal(boilerplateCheck.passed, false);
  assert.ok(
    boilerplateCheck.issues.some(
      (i) =>
        i.error.code === "BATCH_BOILERPLATE_DUPLICATE" &&
        i.error.path === "implications.economic"
    )
  );
});

test("stateless batch pipeline passes cross-scenario integrity checks and records attempt_count, fields_changed, and conflict_types", async () => {
  const run = await executeExperimentStateless({
    name: "Validation Integrity Batch Check",
    generation_method: "speculative",
    count: 6,
    random_seed: 200,
    signals: [] as SignalRecord[],
  });

  assert.equal(run.validated, 6);
  assert.equal(run.rejected, 0);

  const batchIntegrity = validateScenarioBatchIntegrity(run.scenarios);
  assert.equal(
    batchIntegrity.passed,
    true,
    `Generated batch failed integrity check: ${batchIntegrity.issues.map((i) => i.error.message).join("; ")}`
  );

  for (const sc of run.scenarios) {
    assert.equal(typeof sc.assembled_data.correction_attempts, "number");
    assert.ok(Array.isArray(sc.assembled_data.validation.fields_changed));
    assert.ok(Array.isArray(sc.assembled_data.validation.conflict_types));
    assert.equal(
      sc.assembled_data.validation.attempt_count,
      sc.assembled_data.correction_attempts
    );
  }

  for (const vr of run.validationRecords) {
    assert.equal(typeof vr.execution_metadata.attempt_count, "number");
    assert.ok(Array.isArray(vr.execution_metadata.fields_changed));
    assert.ok(Array.isArray(vr.execution_metadata.conflict_types));
    assert.equal(typeof vr.execution_metadata.termination_reason, "string");
  }
});
