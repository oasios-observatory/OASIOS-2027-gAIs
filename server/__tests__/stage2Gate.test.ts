import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as diagnosticGate from "../diagnosticGate.ts";
import { createBaseParameters } from "../parameterEngine.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { OasiosStore } from "../store.ts";
import type { DiagnosticGateAssessment, ScenarioRecord, ValidationRecord } from "../types.ts";
import { buildScenarioDiagnostics } from "../../src/utils/gateDiagnostics.ts";

function makeDistinctScenario(id: string, seedOffset: number, status: ScenarioRecord["status"] = "validated"): ScenarioRecord {
  const params = createBaseParameters();
  params.asi_emergence.strategic_decisiveness = 0.1 + ((seedOffset * 17) % 80) / 100;
  params.ai_capability_progression.recursive_self_improvement_rate = 0.1 + ((seedOffset * 23) % 80) / 100;
  params.alignment_and_control.alignment_maturity = 0.1 + ((seedOffset * 31) % 80) / 100;
  params.governance_regime.enforcement_capacity = 0.1 + ((seedOffset * 13) % 80) / 100;
  params.ai_capability_progression.horizon_years = 4 + seedOffset * 2;
  const payload = synthesizeScenarioPayload(params, `ps-s2-${id}`, "speculative", 500 + seedOffset);
  const now = new Date().toISOString();
  return {
    id,
    experiment_id: "exp-stage2",
    parameter_set_id: `ps-s2-${id}`,
    title: `Stage 2 Scenario ${id}`,
    summary: `Unique summary ${seedOffset} ${payload.executive_summary}`,
    narrative: `Unique narrative ${seedOffset}`,
    structured_data: params,
    assembled_data: {
      scenario: {
        ...payload,
        title: `Stage 2 Scenario ${id}`,
        executive_summary: `Distinct executive overview for case ${seedOffset} examining institutional transition dynamics with unique variance token alpha${seedOffset}beta.`,
      },
      provenance: { generator_class: "ScenarioGenerator", random_seed: 500 + seedOffset },
      correction_attempts: 0,
      validation: { passed: status === "validated" },
    },
    generation_method: "speculative",
    model_name: "oasios-deterministic-template-v2",
    model_version: "deterministic-v2",
    prompt_version: "v1.1",
    schema_version: "0.1.0",
    random_seed: 500 + seedOffset,
    parent_scenario_ids: [],
    status,
    created_at: now,
    updated_at: now,
    validated_at: status === "validated" ? now : null,
  };
}

function makeSemanticVr(id: string, scenarioId: string, warnings: ValidationRecord["warnings"]): ValidationRecord {
  return {
    id,
    scenario_id: scenarioId,
    validation_stage: "semantic",
    validator_name: "SemanticValidator",
    passed: true,
    errors: [],
    warnings,
    correction_iteration: 0,
    execution_metadata: {},
    created_at: new Date().toISOString(),
  };
}

test("Stage 2: INVENTED_ENTITY_NAME warnings stay visible but never block or flag", () => {
  const sc = makeDistinctScenario("sc-ent-1", 1);
  const entityWarnings = Array.from({ length: 15 }, (_, idx) => ({
    code: "INVENTED_ENTITY_NAME",
    message: `Possible invented proper noun: "Verity${idx}"`,
    path: "narrative_arcs.catalyst",
    severity: "warning" as const,
  }));
  const gate = diagnosticGate.evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [sc],
    validationResults: [makeSemanticVr("vr-ent-1", sc.id, entityWarnings)],
    persistedForAudit: false,
  });

  // Entity warnings stay visible
  assert.equal(gate.semantic_warning_details?.length, 15);
  assert.equal(gate.metrics.entity_warnings_on_validated, 15);
  // Entity warnings never count toward blocking or advisory rate
  assert.equal(gate.metrics.semantic_warnings_on_validated, 0);
  assert.equal(gate.metrics.semantic_warnings_per_scenario, 0);
  assert.ok(!gate.blocking_reasons.some((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED"));
  assert.ok(!gate.flag_reasons.some((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_ADVISORY"));
  assert.equal(gate.publication_state, "cleared");
});

test("Stage 2: non-entity semantic warnings use per-scenario rate for batch and report", () => {
  // Same 2 non-entity warnings:
  // - across 2 validated scenarios => 1.00/scenario => BLOCKED (at threshold 0.25)
  // - across 10 validated scenarios => 0.20/scenario => FLAGGED (advisory, NOT blocked)
  const smallBatch = [makeDistinctScenario("sm-1", 1), makeDistinctScenario("sm-2", 2)];
  const smallVrs = [
    makeSemanticVr("vr-sm-1", "sm-1", [
      { code: "DOUBLED_WORD", message: "Repeated word 'the the'.", path: "executive_summary", severity: "warning" },
      { code: "ARTICLE_MISMATCH", message: "Expected 'an'.", path: "narrative_arcs.catalyst", severity: "warning" },
    ]),
  ];

  const smallGate = diagnosticGate.evaluateDiagnosticGate({
    scope: "batch",
    scenarios: smallBatch,
    validationResults: smallVrs,
    thresholdsOverride: {
      semantic_warnings_per_scenario_advisory_threshold: 0,
      semantic_warnings_per_scenario_block_threshold: 0.25,
      max_boilerplate_rate_pct: 100,
    } as Partial<diagnosticGate.DiagnosticGateConfig>,
  });
  assert.equal(smallGate.metrics.semantic_warnings_on_validated, 2);
  assert.equal(smallGate.metrics.semantic_warnings_per_scenario, 1);
  const smBlock = smallGate.blocking_reasons.find((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED");
  assert.ok(smBlock, "Expected rate-based blocking reason on 2/2 = 1.00/sc");
  assert.equal(smBlock?.metric, "semantic_warnings_per_scenario");

  const largeCorpus = Array.from({ length: 10 }, (_, idx) => makeDistinctScenario(`lg-${idx}`, idx + 1));
  const largeVrs = [
    makeSemanticVr("vr-lg-0", "lg-0", [
      { code: "DOUBLED_WORD", message: "Repeated word 'the the'.", path: "executive_summary", severity: "warning" },
      { code: "ARTICLE_MISMATCH", message: "Expected 'an'.", path: "narrative_arcs.catalyst", severity: "warning" },
    ]),
  ];

  const reportGate = diagnosticGate.evaluateDiagnosticGate({
    scope: "report",
    scenarios: largeCorpus,
    validationResults: largeVrs,
    thresholdsOverride: {
      semantic_warnings_per_scenario_advisory_threshold: 0,
      semantic_warnings_per_scenario_block_threshold: 0.25,
      max_boilerplate_rate_pct: 100,
    } as Partial<diagnosticGate.DiagnosticGateConfig>,
  });
  assert.equal(reportGate.metrics.semantic_warnings_on_validated, 2);
  assert.equal(reportGate.metrics.semantic_warnings_per_scenario, 0.2);
  assert.ok(!reportGate.blocking_reasons.some((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED"));
  const lgAdv = reportGate.flag_reasons.find((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_ADVISORY");
  assert.ok(lgAdv, "Expected rate-based advisory flag on 2/10 = 0.20/sc");
  assert.equal(lgAdv?.metric, "semantic_warnings_per_scenario");
});

test("Stage 2: saving a reassessed verdict keeps the previous verdict with date and rule version", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-stage2-hist-"));
  const storePath = path.join(tmpDir, "oasios_store.json");
  try {
    const store = new OasiosStore(storePath);
    const exp = store.createExperiment({
      name: "stage2_reassess_exp",
      generation_method: "speculative",
      random_seed: 202,
    });
    const oldGate: DiagnosticGateAssessment = {
      scope: "batch",
      publication_state: "blocked",
      evaluated_at: "2026-12-01T10:00:00.000Z",
      rule_version: "gate-rules-v1",
      similarity_algorithm_version: "quantity-jaccard-v2",
      thresholds: {
        evidence_min_n_eff: 3,
        top1_provenance_capture_max_pct: 35,
        max_semantic_warnings_validated: 0,
        semantic_warnings_block_threshold: 12,
        max_boilerplate_rate_pct: 10,
        advisory_min_n_eff: 10,
      },
      metrics: {
        total_scenarios: 1,
        validated_scenarios: 1,
        rejected_scenarios: 0,
        evidence_scenarios: 0,
        evidence_n_eff: null,
        batch_n_eff: 1,
        top1_provenance_capture_pct: 0,
        top1_signal_id: null,
        top1_signal_title: null,
        semantic_warnings_on_validated: 13,
        boilerplate_scenarios: 0,
        boilerplate_rate_pct: 0,
      },
      blocking_reasons: [
        {
          code: "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED",
          metric: "semantic_warnings_validated",
          severity: "blocking",
          observed: 13,
          threshold: 12,
          operator: ">",
          message: "Old raw-count block.",
        },
      ],
      flag_reasons: [],
      can_resample: false,
      resample_recommended: false,
      persisted_for_audit: true,
    };
    exp.diagnostic_gate = oldGate;
    store.experiments.set(exp.id, exp);

    const nextGate = diagnosticGate.evaluateDiagnosticGate({
      scope: "batch",
      scenarios: [makeDistinctScenario("sc-re-1", 1)],
      validationResults: [],
      persistedForAudit: true,
    });

    const saveFn = (store as unknown as {
      saveReassessedGate?: (experimentId: string, gate: DiagnosticGateAssessment) => unknown;
    }).saveReassessedGate;
    assert.equal(typeof saveFn, "function", "Expected OasiosStore.saveReassessedGate to exist");
    saveFn!.call(store, exp.id, nextGate);

    const saved = store.experiments.get(exp.id)?.diagnostic_gate;
    assert.ok(saved);
    assert.equal(saved.publication_state, "cleared");
    assert.equal(saved.rule_version, "gate-rules-v2");
    assert.equal(saved.verdict_history?.length, 1);
    assert.equal(saved.verdict_history?.[0].publication_state, "blocked");
    assert.equal(saved.verdict_history?.[0].evaluated_at, "2026-12-01T10:00:00.000Z");
    assert.equal(saved.verdict_history?.[0].rule_version, "gate-rules-v1");
    assert.deepEqual(saved.verdict_history?.[0].blocking_codes, ["SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Stage 2: buildScenarioDiagnostics keeps entity warnings visible with non-blocking info role", () => {
  const sc = makeDistinctScenario("sc-diag-ent", 1);
  const vr = makeSemanticVr("vr-diag-ent", sc.id, [
    {
      code: "INVENTED_ENTITY_NAME",
      message: 'Possible invented proper noun: "Verity"',
      path: "narrative_arcs.catalyst",
      severity: "warning",
    },
  ]);
  const gate = diagnosticGate.evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [sc],
    validationResults: [vr],
  });

  const rows = buildScenarioDiagnostics({
    scenarios: [sc as never],
    validationRecords: [vr as never],
    gate: gate as never,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].semanticWarnings.length, 1);
  assert.equal(rows[0].semanticWarnings[0].code, "INVENTED_ENTITY_NAME");
  assert.equal(rows[0].role, "info");
});
