import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createBaseParameters } from "../parameterEngine.ts";
import {
  CROSS_FIELD_RULES,
  repairCrossFieldRules,
  validateParametersDetailed,
  type CrossFieldRule,
} from "../parameterRules.ts";
import {
  generateControlledScenarioStateless,
  validateControlledParameters,
} from "../controlledEngine.ts";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import type { ScenarioRecord, ValidationRecord } from "../types.ts";

describe("cross-field rule severity (hard / soft / hypothesis)", () => {
  it("classifies all 8 built-in rules as soft with undocumented rationale", () => {
    assert.equal(CROSS_FIELD_RULES.length, 8);
    for (const rule of CROSS_FIELD_RULES) {
      assert.equal(rule.severity, "soft", `Expected ${rule.code} to be soft`);
      assert.equal(rule.rationale.status, "undocumented");
    }
  });

  it("treats soft violations as valid with warnings and injected hard rules as invalid errors", () => {
    const p = createBaseParameters();
    p.technological_concentration.market_structure = "monopoly";
    p.technological_concentration.frontier_actor_count = 4;

    const softRes = validateParametersDetailed(p);
    assert.equal(softRes.valid, true);
    assert.equal(softRes.errors.length, 0);
    assert.equal(softRes.softIssues.length, 1);
    assert.equal(softRes.softIssues[0].code, "MONOPOLY_ACTOR_CAP");
    assert.equal(softRes.softIssues[0].severity, "soft");
    assert.equal(softRes.warnings.length, 1);
    assert.equal(softRes.crossFieldIssues.length, 1);

    const hardRule: CrossFieldRule = {
      code: "TEST_HARD_INVARIANT",
      path: "technological_concentration.frontier_actor_count",
      severity: "hard",
      rationale: { status: "documented", text: "Synthetic hard test rule." },
      check: (cfg) =>
        cfg.technological_concentration.frontier_actor_count === 4
          ? "Injected hard violation."
          : null,
      repair: () => null,
    };
    const hardRes = validateParametersDetailed(p, [...CROSS_FIELD_RULES, hardRule]);
    assert.equal(hardRes.valid, false);
    assert.equal(hardRes.hardIssues.length, 1);
    assert.equal(hardRes.errors.some((e) => e.includes("Injected hard violation")), true);

    const hypRule: CrossFieldRule = {
      code: "TEST_HYPOTHESIS_FLAG",
      path: "technological_concentration.frontier_actor_count",
      severity: "hypothesis",
      rationale: { status: "documented", text: "Exploratory hypothesis flag." },
      check: () => "Hypothesis note.",
      repair: () => null,
    };
    const hypRes = validateParametersDetailed(p, [hypRule]);
    assert.equal(hypRes.valid, true);
    assert.equal(hypRes.errors.length, 0);
    assert.equal(hypRes.warnings.length, 0);
    assert.equal(hypRes.hypothesisFlags.length, 1);
  });

  it("repairCrossFieldRules(p, ['hard']) leaves soft violations untouched while default repairs all", () => {
    const p1 = createBaseParameters();
    p1.technological_concentration.market_structure = "monopoly";
    p1.technological_concentration.frontier_actor_count = 4;
    const hardOnlyRepairs = repairCrossFieldRules(p1, ["hard"]);
    assert.equal(hardOnlyRepairs.length, 0);
    assert.equal(p1.technological_concentration.frontier_actor_count, 4);

    const p2 = structuredClone(p1);
    const defaultRepairs = repairCrossFieldRules(p2);
    assert.ok(defaultRepairs.length >= 1);
    assert.equal(p2.technological_concentration.frontier_actor_count, 2);
  });

  it("controlled strict mode accepts soft conflict with rule_warnings without mutating input; apply_auto_repair repairs and records diff", async () => {
    const input = createBaseParameters();
    input.technological_concentration.market_structure = "monopoly";
    input.technological_concentration.frontier_actor_count = 4;
    const snapshotBefore = structuredClone(input);

    const preview = validateControlledParameters(input);
    assert.equal(preview.valid, true);
    assert.equal(preview.repaired_rules.length, 0);
    assert.ok(preview.rule_warnings.some((w) => w.code === "MONOPOLY_ACTOR_CAP"));

    const strictOut = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: input,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
      random_seed: 4242,
    });
    assert.deepEqual(input, snapshotBefore);
    assert.equal(strictOut.generation_metadata.auto_repaired, false);
    assert.equal(
      strictOut.scenario.structured_data.technological_concentration.frontier_actor_count,
      4,
    );
    assert.ok(
      (strictOut.generation_metadata.rule_warnings ?? []).some(
        (w) => w.code === "MONOPOLY_ACTOR_CAP",
      ),
    );

    const repairOut = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: input,
      parameters_locked: false,
      apply_auto_repair: true,
      use_ollama: false,
      random_seed: 4242,
    });
    assert.deepEqual(input, snapshotBefore);
    assert.equal(repairOut.generation_metadata.auto_repaired, true);
    assert.ok(repairOut.generation_metadata.repaired_rules.length >= 1);
    assert.ok((repairOut.generation_metadata.repair_diff?.length ?? 0) >= 1);
    assert.equal(
      repairOut.scenario.structured_data.technological_concentration.frontier_actor_count,
      2,
    );
  });

  it("publication gate semantic_warnings_on_validated ignores consistency soft warnings", async () => {
    const p = createBaseParameters();
    p.technological_concentration.market_structure = "monopoly";
    p.technological_concentration.frontier_actor_count = 4;

    const out = await generateControlledScenarioStateless({
      configuration_mode: "manual",
      parameters: p,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
      random_seed: 7777,
    });
    const scenario: ScenarioRecord = {
      ...out.scenario,
      status: "validated",
    };
    const baseValidations: ValidationRecord[] = out.validationRecords.filter(
      (v) => v.validation_stage !== "consistency",
    );
    const withSoftWarning: ValidationRecord[] = [
      ...baseValidations,
      {
        id: "val-consistency-soft",
        scenario_id: scenario.id,
        validation_stage: "consistency",
        validator_name: "ConsistencyValidator",
        passed: true,
        errors: [],
        warnings: [
          {
            code: "PARAMETER_CONTRADICTION:MONOPOLY_ACTOR_CAP",
            message: "Soft monopoly warning",
            path: "technological_concentration.frontier_actor_count",
            severity: "warning",
          },
        ],
        correction_iteration: 99,
        execution_metadata: {},
        created_at: new Date().toISOString(),
      },
    ];

    const gateBefore = evaluateDiagnosticGate({
      scope: "batch",
      scenarios: [scenario],
      signals: [],
      validationResults: baseValidations,
      persistedForAudit: false,
    });
    const gateAfter = evaluateDiagnosticGate({
      scope: "batch",
      scenarios: [scenario],
      signals: [],
      validationResults: withSoftWarning,
      persistedForAudit: false,
    });

    assert.equal(
      gateAfter.metrics.semantic_warnings_on_validated,
      gateBefore.metrics.semantic_warnings_on_validated,
    );
  });
});
