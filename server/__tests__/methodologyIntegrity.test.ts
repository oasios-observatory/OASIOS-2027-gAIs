import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import { createBaseParameters } from "../parameterEngine.ts";
import { buildReportDataPayload, executeExperimentStateless } from "../pipelineStateless.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioRecord, SignalRecord, ValidationRecord } from "../types.ts";
import {
  buildCrossMethodInsight,
  buildObservatoryHealth,
  type ReportDataPayload,
} from "../../src/utils/reportAnalytics.ts";
import {
  COMPARISON_METRICS,
  loadDefaultComparisonSeeds,
  runControlledMethodComparison,
} from "../../scripts/run-method-comparison.ts";

function makeTempStore(): { store: OasiosStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-method-integrity-"));
  const storePath = path.join(dir, "oasios_store.json");
  const store = new OasiosStore(storePath);
  return {
    store,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function makeSignal(title: string, content: string, source_name = "arxiv"): SignalRecord {
  const sig = processRawSignal({
    title,
    content,
    source_name,
    signal_type: "research_paper",
  });
  return {
    ...sig,
    relevance_score: Math.max(0.78, sig.relevance_score),
    confidence_score: Math.max(0.82, sig.confidence_score),
  };
}

function buildEvidenceScenario(id: string, modelName = "oasios-deterministic-template-v2"): ScenarioRecord & {
  linked_signals: Array<{
    signal_id: string;
    title: string;
    classification: string;
    relevance_score: number;
    relationship_description: string;
    influence_weight: number;
  }>;
} {
  const params = createBaseParameters();
  const payload = synthesizeScenarioPayload(params, `ps-${id}`, "evidence_based", 42);
  const now = new Date().toISOString();
  return {
    id,
    experiment_id: "exp-small",
    parameter_set_id: `ps-${id}`,
    title: `${payload.title} ${id}`,
    summary: payload.executive_summary,
    narrative: "CATALYST: test\n\nACCELERATION: test",
    structured_data: params,
    assembled_data: {
      scenario: payload,
      provenance: { generator_class: "ScenarioGenerator", random_seed: 42 },
      correction_attempts: 0,
      validation: { passed: true },
    },
    generation_method: "evidence_based",
    model_name: modelName,
    model_version: "deterministic-v2",
    prompt_version: "v1.1",
    schema_version: "0.1.0",
    random_seed: 42,
    parent_scenario_ids: [],
    status: "validated",
    created_at: now,
    updated_at: now,
    validated_at: now,
    linked_signals: [
      {
        signal_id: `sig-${id}`,
        title: `Signal ${id}`,
        classification: "compute_infrastructure",
        relevance_score: 0.85,
        relationship_description: "Anchored test signal",
        influence_weight: 0.5,
      },
    ],
  };
}

function makePassValidation(scenarioId: string): ValidationRecord {
  return {
    id: `vr-${scenarioId}`,
    scenario_id: scenarioId,
    validation_stage: "semantic",
    validator_name: "SemanticValidator",
    passed: true,
    errors: [],
    warnings: [],
    correction_iteration: 0,
    execution_metadata: {},
    created_at: new Date().toISOString(),
  };
}

// --- Part A: Scorecard Provenance ---

test("Part A: backdated scorecard auto-classifies as retrospective and rejects explicit prospective claim", () => {
  const { store, cleanup } = makeTempStore();
  try {
    // Omitted forecast_origin with past target_date => automatically retrospective, server-assigned entered_at
    const autoRetro = store.addForesightScorecard({
      question: "Did global frontier compute cap exceed 1e27 FLOP before 2025-11-01?",
      domain: "compute",
      issued_date: "2024-06-01",
      target_date: "2025-11-01",
      forecast_prob: 0.72,
      evidence_ref: "https://example.org/dated-note",
    });
    assert.equal(autoRetro.forecast_origin, "retrospective");
    assert.equal(autoRetro.is_backfill, true);
    assert.equal(autoRetro.pre_registered, false);
    assert.ok(autoRetro.entered_at && autoRetro.entered_at.slice(0, 10) >= autoRetro.target_date);
    assert.equal(autoRetro.evidence_ref, "https://example.org/dated-note");

    // Explicit forecast_origin: "prospective" on backdated target_date MUST throw
    assert.throws(() => {
      store.addForesightScorecard({
        question: "Attempted backdated prospective claim on historical target date?",
        domain: "alignment",
        issued_date: "2024-06-01",
        target_date: "2025-11-15",
        forecast_prob: 0.65,
        forecast_origin: "prospective",
      });
    }, /Cannot label forecast as prospective/i);

    // Future target_date with explicit prospective => accepted
    const futureYear = new Date().getUTCFullYear() + 2;
    const prosp = store.addForesightScorecard({
      question: `Will a multilateral compute treaty enter force before ${futureYear}-12-31?`,
      domain: "governance",
      target_date: `${futureYear}-12-31`,
      forecast_prob: 0.28,
      forecast_origin: "prospective",
      evidence_ref: "commit:abc1234",
    });
    assert.equal(prosp.forecast_origin, "prospective");
    assert.equal(prosp.is_backfill, false);
    assert.equal(prosp.pre_registered, true);
    assert.ok(prosp.entered_at);
    assert.equal(prosp.evidence_ref, "commit:abc1234");
  } finally {
    cleanup();
  }
});

test("Part A: analysis suite and report output separate prospective vs retrospective/imported and emit <10 claim note", () => {
  const { store, cleanup } = makeTempStore();
  try {
    // Clear existing baseline scorecards to construct deterministic fixture
    store.foresightScorecards.clear();

    const legacyImportedId = "scard-legacy-1";
    store.foresightScorecards.set(legacyImportedId, {
      id: legacyImportedId,
      question: "Legacy imported resolved question without forecast_origin field?",
      domain: "compute",
      issued_date: "2025-01-01",
      target_date: "2025-06-01",
      forecast_prob: 0.8,
      status: "resolved_yes",
      resolution_note: "Confirmed",
      pre_registered: false,
      is_backfill: false,
      brier_score: 0.04,
      created_at: "2026-12-17T00:00:00.000Z",
      updated_at: "2026-12-17T00:00:00.000Z",
      // Intentionally omit forecast_origin to verify legacy default -> "imported"
    });

    const futureYear = new Date().getUTCFullYear() + 2;
    const prosp = store.addForesightScorecard({
      question: `Prospective question resolved early for testing ${futureYear}?`,
      domain: "alignment",
      target_date: `${futureYear}-06-01`,
      forecast_prob: 0.6,
      forecast_origin: "prospective",
    });
    store.updateForesightScorecard(prosp.id, { status: "resolved_yes", resolution_note: "Test" });

    const suite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [],
      signals: [...store.signals.values()],
      parameterSetSignals: [],
      scenarioSignals: [],
      validationResults: [],
      calibrationReports: [],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    const ev = suite.external_validity;
    assert.ok(ev);
    assert.equal(ev.prospective_resolved_count, 1);
    assert.equal(ev.retrospective_imported_resolved_count, 1);
    assert.equal(ev.mean_brier_score, 0.16); // (0.6 - 1)^2 = 0.16
    assert.equal(ev.retrospective_imported_brier_score, 0.04); // legacy imported only
    assert.ok(ev.calibration_claim_note?.includes("No calibration claim can be made."));

    const reportPayload = buildReportDataPayload({
      signals: [...store.signals.values()],
      experiments: [...store.experiments.values()],
      parameterSetsCount: 0,
      scenarios: [],
      validationResults: [],
      scenarioSignals: [],
      parameterSetSignals: [],
      calibrationReports: [],
      foresightScorecards: [...store.foresightScorecards.values()],
    }) as unknown as ReportDataPayload;
    const health = buildObservatoryHealth(reportPayload);
    const evRow = health.worldSignalCoverage.find((m) =>
      m.label.includes("External Validity")
    );
    assert.ok(evRow);
    assert.ok(evRow.note.includes("Prospective resolved n=1"));
    assert.ok(evRow.note.includes("Retrospective/imported resolved n=1"));
    assert.ok(evRow.note.includes("No calibration claim can be made."));
  } finally {
    cleanup();
  }
});

// --- Part B: Method Comparison Confounders & Controlled Script ---

test("Part B: buildCrossMethodInsight flags model_confounded accurately", () => {
  const { store, cleanup } = makeTempStore();
  try {
    const sEv = buildEvidenceScenario("ev-1", "qwen2.5:3b");
    const sSpec = {
      ...buildEvidenceScenario("spec-1", "Gemma3:4b"),
      generation_method: "speculative" as const,
      linked_signals: [],
    };
    const basePayload = buildReportDataPayload({
      signals: [...store.signals.values()],
      experiments: [],
      parameterSetsCount: 2,
      scenarios: [sEv, sSpec],
      validationResults: [makePassValidation(sEv.id), makePassValidation(sSpec.id)],
      scenarioSignals: [],
      parameterSetSignals: [],
      calibrationReports: [],
    }) as unknown as ReportDataPayload;

    const confoundedInsight = buildCrossMethodInsight(basePayload);
    assert.equal(confoundedInsight.confounders.model_confounded, true);
    const evConf = confoundedInsight.confounders.per_method.find(
      (m) => m.method === "evidence_based"
    );
    const specConf = confoundedInsight.confounders.per_method.find(
      (m) => m.method === "speculative"
    );
    assert.deepEqual(evConf?.models, ["qwen2.5:3b"]);
    assert.deepEqual(specConf?.models, ["Gemma3:4b"]);

    // Matching models => model_confounded must be false
    const matchedPayload: ReportDataPayload = {
      ...basePayload,
      scenarios: basePayload.scenarios.map((s) => ({ ...s, model_name: "Gemma3:4b" })),
    };
    const cleanInsight = buildCrossMethodInsight(matchedPayload);
    assert.equal(cleanInsight.confounders.model_confounded, false);
  } finally {
    cleanup();
  }
});

test("Part B: runControlledMethodComparison produces stable schema with mock runner", async () => {
  assert.equal(loadDefaultComparisonSeeds(), 5);
  const calls: Array<{ method: string; seed: number; model: string; temperature: number }> = [];

  const result = await runControlledMethodComparison(
    {
      model: "Gemma3:4b",
      temperature: 0.7,
      methods: ["speculative", "evidence_based"],
      seeds: [10, 11, 12],
      count_per_run: 2,
      bootstrap_resamples: 200,
    },
    async (input) => {
      calls.push({
        method: input.method,
        seed: input.seed,
        model: input.model,
        temperature: input.temperature,
      });
      const base = createBaseParameters();
      const bump = input.method === "evidence_based" ? 0.2 : 0.0;
      const jitter = (input.seed - 11) * 0.01;
      base.ai_architecture.agentic_autonomy = Math.min(1, 0.5 + bump + jitter);
      base.alignment_and_control.alignment_maturity = Math.min(1, 0.4 + jitter);
      return {
        scenarios: [{ structured_data: base }, { structured_data: base }],
        elapsed_ms: 5,
      };
    }
  );

  assert.equal(result.schema_version, "1.0");
  assert.equal(result.model, "Gemma3:4b");
  assert.equal(result.temperature, 0.7);
  assert.equal(result.runs.length, 6);
  assert.equal(calls.length, 6);
  assert.equal(result.confounders.model_confounded, false);
  assert.equal(result.pairwise_diffs.length, COMPARISON_METRICS.length);

  const autoDiff = result.pairwise_diffs.find((d) => d.metric === "agentic_autonomy");
  assert.ok(autoDiff);
  assert.equal(autoDiff.n_seeds, 3);
  assert.ok(autoDiff.mean_diff < -0.15);
  assert.equal(autoDiff.includes_zero, false);
});

// --- Part C: Small-Batch Gates ---

test("Part C: 1-2 scenario evidence batch tags EVIDENCE_LOW_SAMPLE_COUNT as sample_size_only and excludes it from quality flag counts", () => {
  const s1 = buildEvidenceScenario("one");
  const gate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [s1],
    validationResults: [makePassValidation(s1.id)],
    persistedForAudit: true,
  });

  assert.equal(gate.publication_state, "flagged");
  assert.equal(gate.blocking_reasons.length, 0);
  assert.ok(gate.flag_reasons.length >= 1);
  assert.ok(
    gate.flag_reasons.every(
      (r) =>
        r.code === "EVIDENCE_LOW_SAMPLE_COUNT" && r.reason_class === "sample_size_only"
    )
  );

  const reportPayload = buildReportDataPayload({
    signals: [],
    experiments: [],
    parameterSetsCount: 1,
    scenarios: [s1],
    validationResults: [makePassValidation(s1.id)],
    scenarioSignals: [],
    parameterSetSignals: [],
    calibrationReports: [],
  }) as unknown as ReportDataPayload;
  const health = buildObservatoryHealth(reportPayload);
  const gateRow = health.toolDiagnostics.find(
    (m) => m.label === "Automated Publication Gate"
  );
  assert.ok(gateRow);
  assert.ok(gateRow.value.includes("TOO SMALL TO ASSESS"));
  assert.ok(gateRow.value.includes("0 quality flg"));
  assert.ok(gateRow.note.includes("not counted as a quality flag"));
});

test("Part C regression: 3+ scenario batches keep identical cleared/blocked gate outcomes and non-sample reason classes", async () => {
  const diverseSignals: SignalRecord[] = [
    makeSignal(
      "Deceptive Alignment and Reward Hacking Failures",
      "Alignment failure, scheming, sandbagging, and oversight evasion in autonomous agents.",
      "alignment_forum"
    ),
    makeSignal(
      "Gigawatt Sovereign Compute Clusters and Chip Bottlenecks",
      "Lithography export limits and grid power bottlenecks constrain compute scaling.",
      "arxiv"
    ),
    makeSignal(
      "Multilateral Compute Licensing Treaty and Audits",
      "International treaty proposals establish verifiable compute caps and audit trails.",
      "lesswrong"
    ),
    makeSignal(
      "Frontier Arms Race Escalation and Proliferation",
      "Strategic rivalry and open-weights proliferation intensify dual-use competition.",
      "techcrunch"
    ),
    makeSignal(
      "Algorithmic Productivity Multiplier and Labor Shifts",
      "Enterprise benchmarks show automation displacement and software productivity gains.",
      "arxiv"
    ),
    makeSignal(
      "Recursive Self-Improvement in Automated Provers",
      "Self-bootstrapped code agents achieve rapid capability acceleration.",
      "mit_tech_review"
    ),
  ];

  const clearedBatch = await executeExperimentStateless({
    name: "regression_cleared_6",
    generation_method: "evidence_based",
    random_seed: 310,
    count: 6,
    signals: diverseSignals,
    evidence_weight: 0.85,
  });

  assert.equal(clearedBatch.diagnostic_gate.publication_state, "cleared");
  assert.equal(clearedBatch.diagnostic_gate.blocking_reasons.length, 0);
  assert.equal(clearedBatch.diagnostic_gate.flag_reasons.length, 0);
});
