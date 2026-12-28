import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import {
  evaluateDiagnosticGate,
  resolveDiagnosticGateConfig,
} from "../diagnosticGate.ts";
import { createBaseParameters } from "../parameterEngine.ts";
import {
  buildReportDataPayload,
  executeExperimentStateless,
  resampleBlockedEvidenceStateless,
} from "../pipelineStateless.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioRecord, SignalRecord, ValidationRecord } from "../types.ts";

function makeSignal(input: {
  title: string;
  content: string;
  source_name?: string;
  signal_type?: string;
}): SignalRecord {
  const sig = processRawSignal({
    title: input.title,
    content: input.content,
    source_name: input.source_name ?? "arxiv",
    signal_type: input.signal_type ?? "research_paper",
  });
  return {
    ...sig,
    relevance_score: Math.max(0.78, sig.relevance_score),
    confidence_score: Math.max(0.82, sig.confidence_score),
  };
}

function buildDiverseCorpus(): SignalRecord[] {
  return [
    makeSignal({
      title: "Deceptive Alignment and Reward Hacking Failures in Autonomous Agents",
      content:
        "Evaluations reveal alignment failure, scheming, sandbagging, and oversight evasion when recursive reasoning agents optimize misspecified proxies.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Gigawatt Sovereign Compute Clusters and Chip Supply Chokepoints",
      content:
        "Hardware bottlenecks, lithography export restrictions, and grid power limits constrain hyperscale frontier compute buildouts.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Multilateral Compute Licensing Treaty and Verification Protocols",
      content:
        "International governance treaty proposals establish verifiable compute caps, cryptographic audit trails, and mutual arms control inspections.",
      source_name: "lesswrong",
      signal_type: "policy_brief",
    }),
    makeSignal({
      title: "Frontier Arms Race Escalation and Dual-Use Model Proliferation",
      content:
        "Great-power competition and uncontained open-weights proliferation intensify strategic rivalry across sovereign AI programs.",
      source_name: "techcrunch",
    }),
    makeSignal({
      title: "Algorithmic Productivity Multiplier and Cognitive Labor Displacement",
      content:
        "Enterprise deployment benchmarks document rapid automation displacement paired with software engineering productivity acceleration.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Recursive Self-Improvement Loops in Automated Theorem Provers",
      content:
        "Self-bootstrapped code-generation agents demonstrate exponential benchmark leaps and rapid capability acceleration.",
      source_name: "mit_tech_review",
    }),
  ];
}

test("diagnostic gate thresholds load cleanly from config/settings.json", () => {
  const cfg = resolveDiagnosticGateConfig();
  assert.equal(cfg.evidence_min_n_eff, 3.0);
  assert.equal(cfg.top1_provenance_capture_max_pct, 35);
  assert.equal(cfg.max_semantic_warnings_validated, 0);
  assert.equal(cfg.semantic_warnings_block_threshold, 12);
  assert.equal(cfg.max_boilerplate_rate_pct, 10);
});

test("synthetic near-replicate batch is automatically blocked with machine-readable reasons", () => {
  const baseParams = createBaseParameters();
  const payload = synthesizeScenarioPayload(baseParams, "ps-rep-1", "evidence_based", 900);
  const domSigId = "sig-captured-1";

  const scenarios: Array<
    ScenarioRecord & {
      linked_signals: Array<{ signal_id: string; title: string }>;
    }
  > = [];
  const validationResults: ValidationRecord[] = [];

  for (let i = 0; i < 4; i += 1) {
    const id = `sc-rep-${i}`;
    // Near-identical parameters (step 0.002) and identical narrative prose
    const clonedParams = structuredClone(baseParams);
    clonedParams.alignment_and_control.alignment_maturity = Math.min(
      1,
      baseParams.alignment_and_control.alignment_maturity + i * 0.002
    );
    const clonedPayload = structuredClone(payload);
    clonedPayload.title = `${payload.title} Variant ${i}`;

    scenarios.push({
      id,
      experiment_id: "exp-rep",
      parameter_set_id: `ps-rep-${i}`,
      title: clonedPayload.title,
      summary: clonedPayload.executive_summary,
      narrative: "CATALYST: identical\n\nACCELERATION: identical",
      structured_data: clonedParams,
      assembled_data: {
        scenario: clonedPayload,
        provenance: { generator_class: "ScenarioGenerator", random_seed: 900 + i },
        correction_attempts: 0,
        validation: { passed: true },
      },
      generation_method: "evidence_based",
      model_name: "oasios-deterministic-template-v2",
      model_version: "deterministic-v2",
      prompt_version: "v1.1",
      schema_version: "0.1.0",
      random_seed: 900 + i,
      parent_scenario_ids: [],
      status: "validated",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      validated_at: new Date().toISOString(),
      linked_signals: [{ signal_id: domSigId, title: "Captured Anchor Signal" }],
    });

    validationResults.push({
      id: `vr-${i}`,
      scenario_id: id,
      validation_stage: "semantic",
      validator_name: "SemanticValidator",
      passed: true,
      errors: [],
      warnings:
        i === 0
          ? [
              {
                code: "PARAMETER_RECITAL",
                message: "Synthetic parameter recital warning",
                path: "implications.alignment",
                severity: "warning",
              },
            ]
          : [],
      correction_iteration: 0,
      execution_metadata: {},
      created_at: new Date().toISOString(),
    });
  }

  const gate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios,
    validationResults,
    persistedForAudit: true,
  });

  assert.equal(gate.publication_state, "blocked");
  assert.ok(gate.metrics.evidence_n_eff !== null && gate.metrics.evidence_n_eff < 3.0);
  assert.equal(gate.metrics.top1_provenance_capture_pct, 100);
  assert.equal(gate.metrics.semantic_warnings_on_validated, 1);
  assert.equal(gate.semantic_warning_details?.length, 1);
  assert.equal(gate.semantic_warning_details?.[0].scenario_id, scenarios[0].id);
  assert.ok(gate.semantic_warning_details?.[0].code);
  assert.equal(gate.metrics.boilerplate_rate_pct, 100);

  const codes = new Set(gate.blocking_reasons.map((r) => r.code));
  assert.ok(codes.has("EVIDENCE_COHORT_LOW_N_EFF"));
  assert.ok(codes.has("TOP1_PROVENANCE_CAPTURE_EXCEEDED"));
  assert.ok(codes.has("SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED"));
  assert.ok(codes.has("BOILERPLATE_RATE_EXCEEDED"));
  assert.equal(gate.resample_recommended, true);
  assert.equal(gate.can_resample, true);
});

test("entity warnings never block; non-entity semantic warning rate > threshold blocks the batch", () => {
  const baseParams = createBaseParameters();
  const payload = synthesizeScenarioPayload(baseParams, "ps-sw-block", "speculative", 910);
  const scenario: ScenarioRecord = {
    id: "sc-sw-block-1",
    experiment_id: "exp-sw-block",
    parameter_set_id: "ps-sw-block",
    title: payload.title,
    summary: payload.executive_summary,
    narrative: "CATALYST: distinct\n\nACCELERATION: distinct",
    structured_data: baseParams,
    assembled_data: {
      scenario: payload,
      provenance: { generator_class: "ScenarioGenerator", random_seed: 910 },
      correction_attempts: 0,
      validation: { passed: true },
    },
    generation_method: "speculative",
    model_name: "oasios-deterministic-template-v2",
    model_version: "deterministic-v2",
    prompt_version: "v1.1",
    schema_version: "0.1.0",
    random_seed: 910,
    parent_scenario_ids: [],
    status: "validated",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    validated_at: new Date().toISOString(),
  };

  const entityOnlyWarnings = Array.from({ length: 13 }, (_, idx) => ({
    code: "INVENTED_ENTITY_NAME",
    message: `Entity warning ${idx + 1}`,
    path: "narrative_arcs.catalyst",
    severity: "warning" as const,
  }));
  const entityGate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [scenario],
    validationResults: [
      {
        id: "vr-sw-ent-1",
        scenario_id: scenario.id,
        validation_stage: "semantic",
        validator_name: "SemanticValidator",
        passed: true,
        errors: [],
        warnings: entityOnlyWarnings,
        correction_iteration: 0,
        execution_metadata: {},
        created_at: new Date().toISOString(),
      },
    ],
    persistedForAudit: true,
  });
  assert.equal(entityGate.publication_state, "cleared");
  assert.equal(entityGate.metrics.entity_warnings_on_validated, 13);
  assert.equal(entityGate.metrics.semantic_warnings_on_validated, 0);
  assert.equal(entityGate.semantic_warning_details?.length, 13);

  const nonEntityGate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [scenario],
    validationResults: [
      {
        id: "vr-sw-block-1",
        scenario_id: scenario.id,
        validation_stage: "semantic",
        validator_name: "SemanticValidator",
        passed: true,
        errors: [],
        warnings: [
          {
            code: "TEXT_PARAMETER_CONFLICT",
            message: "Conflict warning",
            path: "narrative_arcs.catalyst",
            severity: "warning" as const,
          },
        ],
        correction_iteration: 0,
        execution_metadata: {},
        created_at: new Date().toISOString(),
      },
    ],
    persistedForAudit: true,
  });

  assert.equal(nonEntityGate.publication_state, "blocked");
  assert.equal(nonEntityGate.metrics.semantic_warnings_on_validated, 1);
  assert.equal(nonEntityGate.metrics.semantic_warnings_per_scenario, 1);
  const blockCodes = new Set(nonEntityGate.blocking_reasons.map((r) => r.code));
  assert.ok(blockCodes.has("SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED"));
});

test("healthy stratified evidence batch clears the diagnostic gate", async () => {
  const corpus = buildDiverseCorpus();
  const result = await executeExperimentStateless({
    name: "healthy_stratified_evidence",
    generation_method: "evidence_based",
    random_seed: 310,
    count: 6,
    signals: corpus,
    evidence_weight: 0.85,
  });

  assert.equal(result.validated, 6);
  assert.equal(result.rejected, 0);
  assert.equal(result.diagnostic_gate.publication_state, "cleared");
  assert.equal(result.diagnostic_gate.blocking_reasons.length, 0);
  assert.ok((result.diagnostic_gate.metrics.evidence_n_eff ?? 0) >= 3.0);
  assert.ok(result.diagnostic_gate.metrics.top1_provenance_capture_pct <= 35);
  assert.equal(result.diagnostic_gate.metrics.semantic_warnings_on_validated, 0);
  assert.ok(result.diagnostic_gate.metrics.boilerplate_rate_pct <= 10);
  assert.equal(result.experiment.diagnostic_gate?.publication_state, "cleared");
});

test("blocked batch is persisted for audit in OasiosStore and programmatic re-sampling recovers to cleared", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gate-test-"));
  const storePath = path.join(tmpDir, "oasios_store.json");
  try {
    const testStore = new OasiosStore(storePath);
    // Seed only a single high-relevance signal -> 100% Top-1 capture across a 5-scenario batch => BLOCKED
    const singleSignal = makeSignal({
      title: "Single Captured Alignment Signal",
      content:
        "Alignment failure and oversight evasion research evaluation on recursive autonomous agents.",
      source_name: "alignment_forum",
    });
    testStore.signals.set(singleSignal.id, singleSignal);

    const exp = testStore.createExperiment({
      name: "captured_evidence_batch",
      generation_method: "evidence_based",
      random_seed: 700,
    });

    const blockedRun = await testStore.runExperiment(exp.id, {
      count: 3,
      evidence_weight: 0.85,
    });

    // Gate must block (2/3 = 66.7% Top-1 capture > 35%, n_eff < 3.0) AND store must persist the blocked experiment + scenarios
    assert.equal(blockedRun.diagnostic_gate.publication_state, "blocked");
    assert.ok(
      blockedRun.diagnostic_gate.blocking_reasons.some(
        (r) =>
          r.code === "TOP1_PROVENANCE_CAPTURE_EXCEEDED" ||
          r.code === "EVIDENCE_COHORT_LOW_N_EFF"
      )
    );
    assert.equal(testStore.experiments.has(exp.id), true);
    assert.equal(
      testStore.experiments.get(exp.id)?.diagnostic_gate?.publication_state,
      "blocked"
    );
    assert.equal(
      [...testStore.scenarios.values()].filter((s) => s.experiment_id === exp.id).length,
      3
    );
    assert.ok(fs.existsSync(storePath));

    // Ingest diverse signals and trigger programmatic re-sampling recovery
    for (const sig of buildDiverseCorpus()) {
      testStore.signals.set(sig.id, sig);
    }

    const recovery = await testStore.resampleBlockedEvidenceBatch(exp.id, {
      count: 6,
      evidence_weight: 0.85,
    });

    // Recovery batch is cleared, and original blocked batch remains intact for audit
    assert.equal(recovery.diagnostic_gate.publication_state, "cleared");
    assert.equal(recovery.diagnostic_gate.resample_provenance?.recovered, true);
    assert.equal(
      recovery.diagnostic_gate.resample_provenance?.resampled_from_experiment_id,
      exp.id
    );
    assert.equal(recovery.diagnostic_gate.resample_provenance?.previous_publication_state, "blocked");
    assert.equal(
      testStore.experiments.get(exp.id)?.diagnostic_gate?.publication_state,
      "blocked"
    );
    assert.equal(
      testStore.experiments.get(recovery.experiment.id)?.diagnostic_gate?.publication_state,
      "cleared"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("stateless programmatic re-sampling recovers blocked evidence batch and report payload embeds diagnostic_gate", async () => {
  const diverseCorpus = buildDiverseCorpus();
  const resampled = await resampleBlockedEvidenceStateless({
    source_experiment_id: "exp-blocked-stateless",
    source_experiment_name: "blocked_batch",
    random_seed: 512,
    count: 6,
    signals: diverseCorpus,
    previous_publication_state: "blocked",
  });

  assert.equal(resampled.diagnostic_gate.publication_state, "cleared");
  assert.equal(resampled.diagnostic_gate.resample_provenance?.recovered, true);
  assert.equal(
    resampled.diagnostic_gate.resample_provenance?.resampled_from_experiment_id,
    "exp-blocked-stateless"
  );

  const suite6 = buildAnalysisSuite({
    experiments: [resampled.experiment],
    scenarios: resampled.scenarios,
    signals: diverseCorpus,
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: resampled.validationRecords,
    calibrationReports: [],
  });
  assert.equal(suite6.diagnostic_gate?.scope, "report");
  assert.equal(suite6.diagnostic_gate?.publication_state, "flagged");
  assert.equal(suite6.diagnostic_gate?.blocking_reasons.length, 0);
  assert.ok(
    suite6.diagnostic_gate?.flag_reasons.some(
      (r) => r.code === "EVIDENCE_COHORT_ADVISORY_N_EFF"
    )
  );

  // Add two additional disjoint 6-signal domain corpora so all 18 scenarios remain boilerplate-free (<=10%) and top-1 <= 35%
  const corpus2 = [
    makeSignal({
      title: "Formal Verification Breakthrough Achieves Provable Safety Guardrails",
      content:
        "Safety breakthrough and verified interpretability probes reduce deception risk and strengthen oversight alignment in autonomous agents.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Abundant Neuromorphic Wafer-Scale Compute Eliminates Chip Shortage",
      content:
        "Optical interconnect abundance and decentralized compute clusters remove hardware bottlenecks and accelerate training scaling.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Regulatory Deregulation Moratorium Collapse Weakens AI Oversight",
      content:
        "Treaty deadlock and fragmented jurisdiction undermine enforcement capacity and stall international licensing verification.",
      source_name: "lesswrong",
      signal_type: "policy_brief",
    }),
    makeSignal({
      title: "US-China Strategic Detente and Cooperative Safety Consortium",
      content:
        "Joint bilateral verification accords de-escalate rivalry and establish shared red-line protocols across frontier labs.",
      source_name: "techcrunch",
    }),
    makeSignal({
      title: "Universal Productivity Dividend Preserves Human Agency in Hybrid Work",
      content:
        "Human-in-the-loop tooling expands labor bargaining power and preserves meaningful human oversight across enterprise workflows.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Diminishing Scaling Returns Slow Pretraining Capability Gains",
      content:
        "Data exhaustion and memory wall bottlenecks plateau autonomous recursive improvement rates across frontier evaluations.",
      source_name: "mit_tech_review",
    }),
  ];
  const corpus3 = [
    makeSignal({
      title: "Verified Oversight Probes Under Gigawatt Compute Bottlenecks",
      content:
        "Formal verification reduces deception risk even as sovereign chip supply bottlenecks constrain hyperscale cluster buildouts.",
      source_name: "alignment_forum",
    }),
    makeSignal({
      title: "Bilateral Compute Verification Treaty Restrains Strategic Arms Race",
      content:
        "International licensing verification and cooperative safety accords curb geopolitical rivalry and strengthen governance enforcement.",
      source_name: "lesswrong",
      signal_type: "policy_brief",
    }),
    makeSignal({
      title: "Recursive Code Synthesis Paired With Human-in-the-Loop Labor Dividend",
      content:
        "Automated theorem provers accelerate scientific discovery while preserving human agency and oversight.",
      source_name: "mit_tech_review",
    }),
    makeSignal({
      title: "Scheming Risk Escalates Amid Regulatory Deregulation and Open Proliferation",
      content:
        "Alignment failure and uncontained dual-use proliferation collide with treaty deadlock to heighten deception risk.",
      source_name: "techcrunch",
    }),
    makeSignal({
      title: "Optical Interconnect Abundance Fuels Recursive Software Engineering",
      content:
        "Photonic compute abundance and autonomous engineering agents multiply productivity and accelerate recursive capabilities.",
      source_name: "arxiv",
    }),
    makeSignal({
      title: "Compute Embargo Rivalry Slows Deployment Despite Labor Automation",
      content:
        "Export controls and chip shortages fragment strategic blocs while enterprise automation reshapes labor.",
      source_name: "techcrunch",
    }),
  ];

  const batch2 = await executeExperimentStateless({
    name: "healthy_batch_2",
    generation_method: "evidence_based",
    random_seed: 201,
    count: 6,
    signals: corpus2,
    evidence_weight: 0.95,
  });
  const batch3 = await executeExperimentStateless({
    name: "healthy_batch_3",
    generation_method: "evidence_based",
    random_seed: 303,
    count: 6,
    signals: corpus3,
    evidence_weight: 0.92,
  });
  const allSignals = [...diverseCorpus, ...corpus2, ...corpus3];
  const reportPayload = buildReportDataPayload({
    experiments: [resampled.experiment, batch2.experiment, batch3.experiment],
    parameterSetsCount:
      resampled.parameterSets.length +
      batch2.parameterSets.length +
      batch3.parameterSets.length,
    scenarios: [...resampled.scenarios, ...batch2.scenarios, ...batch3.scenarios],
    signals: allSignals,
    validationResults: [
      ...resampled.validationRecords,
      ...batch2.validationRecords,
      ...batch3.validationRecords,
    ],
    scenarioSignals: [],
    parameterSetSignals: [],
    calibrationReports: [],
  });
  assert.equal(reportPayload.diagnostic_gate?.scope, "report");
  assert.equal(reportPayload.diagnostic_gate?.blocking_reasons.length, 0);
  assert.equal(reportPayload.diagnostic_gate?.metrics.boilerplate_rate_pct, 0);
  assert.ok((reportPayload.diagnostic_gate?.metrics.top1_provenance_capture_pct ?? 100) <= 35);
  assert.ok(
    (reportPayload.diagnostic_gate?.metrics.evidence_n_eff ?? 0) >
      (suite6.diagnostic_gate?.metrics.evidence_n_eff ?? 0)
  );
  assert.notEqual(reportPayload.diagnostic_gate?.publication_state, "blocked");

  // Also verify report-scope gate transitions to "cleared" when evidence_n_eff reaches >= 10.0
  const clearedReportGate = evaluateDiagnosticGate({
    scope: "report",
    scenarios: Array.from({ length: 12 }, (_, idx) => {
      const bit = (d: number) => ((idx >> d) & 1 ? 0.88 : 0.12);
      const p = createBaseParameters();
      p.asi_emergence.strategic_decisiveness = bit(0);
      p.ai_capability_progression.recursive_self_improvement_rate = bit(1);
      p.ai_architecture.agentic_autonomy = bit(2);
      p.alignment_and_control.alignment_maturity = bit(3);
      p.alignment_and_control.deception_risk = idx % 2 === 0 ? 0.82 : 0.18;
      p.geopolitical_competition.race_intensity = idx % 3 === 0 ? 0.85 : 0.22;
      p.governance_regime.enforcement_capacity = idx % 4 === 0 ? 0.84 : 0.16;
      p.human_ai_relationship.human_agency_preservation = idx % 5 === 0 ? 0.86 : 0.2;
      const synth = synthesizeScenarioPayload(p, `ps-rep-cleared-${idx}`, "evidence_based", 9000 + idx);
      return {
        id: `sc-cleared-rpt-${idx}`,
        experiment_id: `exp-cleared-${idx}`,
        parameter_set_id: `ps-rep-cleared-${idx}`,
        title: `Dispersed Evidence Scenario ${idx}`,
        summary: synth.executive_summary,
        narrative: synth.narrative_arcs.catalyst,
        structured_data: p,
        assembled_data: {
          scenario: {
            ...synth,
            executive_summary: `Unique cohort summary ${idx} analyzing divergence profile ${(idx * 37) % 97}. ${synth.executive_summary}`,
          },
          provenance: { generator_class: "ScenarioGenerator", random_seed: 9000 + idx },
          correction_attempts: 0,
          validation: { passed: true },
        },
        generation_method: "evidence_based" as const,
        model_name: "oasios-deterministic-template-v2",
        model_version: "deterministic-v2",
        prompt_version: "v1.1",
        schema_version: "0.1.0",
        random_seed: 9000 + idx,
        parent_scenario_ids: [],
        status: "validated" as const,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        validated_at: new Date().toISOString(),
        linked_signals: [
          {
            signal_id: `sig-unique-${idx}`,
            title: `Unique Anchor Signal ${idx}`,
          },
        ],
      };
    }),
    validationResults: [],
  });
  assert.equal(clearedReportGate.blocking_reasons.length, 0);
  assert.equal(clearedReportGate.flag_reasons.length, 0);
  assert.ok((clearedReportGate.metrics.evidence_n_eff ?? 0) >= 10.0);
  assert.equal(clearedReportGate.publication_state, "cleared");
});

test("re-sampling inherits LLM settings when omitted and respects explicit use_ollama=false override", async () => {
  const originalFetch = globalThis.fetch;
  const capturedBodies: Array<{ model?: string; options?: { temperature?: number } }> = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen2.5:3b",
              model: "qwen2.5:3b",
              digest: "sha256:resampleinherit001",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        model?: string;
        options?: { temperature?: number };
      };
      capturedBodies.push(body);
      const sample = synthesizeScenarioPayload(
        createBaseParameters(),
        "inherit-mock",
        "evidence_based",
        612
      );
      return new Response(
        JSON.stringify({ response: JSON.stringify(sample) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-inherit-test-"));
  const storePath = path.join(tmpDir, "oasios_store.json");
  try {
    const corpus = buildDiverseCorpus();
    const testStore = new OasiosStore(storePath);
    for (const sig of corpus) {
      testStore.signals.set(sig.id, sig);
    }

    // Source batch generated with qwen2.5:3b at temperature 0.35
    const sourceExp = testStore.createExperiment({
      name: "llm_source_batch",
      generation_method: "evidence_based",
      random_seed: 610,
    });
    const sourceRun = await testStore.runExperiment(sourceExp.id, {
      count: 2,
      useOllama: true,
      model: "qwen2.5:3b",
      temperature: 0.35,
      evidence_weight: 0.85,
    });
    assert.equal(sourceRun.scenarios[0].assembled_data.provenance.ollama_requested, true);
    assert.equal(sourceRun.scenarios[0].assembled_data.provenance.ollama_target_model, "qwen2.5:3b");
    assert.equal(sourceRun.scenarios[0].assembled_data.provenance.llm_temperature, 0.35);

    // 1. Stateful resample with no use_ollama/model/temperature -> inherits all three
    capturedBodies.length = 0;
    const inherited = await testStore.resampleBlockedEvidenceBatch(sourceExp.id, {
      count: 5,
    });
    assert.ok(inherited.scenarios.length > 0);
    for (const sc of inherited.scenarios) {
      assert.equal(sc.assembled_data.provenance.ollama_requested, true);
      assert.equal(sc.assembled_data.provenance.ollama_target_model, "qwen2.5:3b");
      assert.equal(sc.assembled_data.provenance.llm_temperature, 0.35);
    }
    assert.ok(capturedBodies.some((b) => b.model === "qwen2.5:3b" && b.options?.temperature === 0.35));
    const inhProv = inherited.diagnostic_gate.resample_provenance;
    assert.equal(inhProv?.use_ollama, true);
    assert.equal(inhProv?.model, "qwen2.5:3b");
    assert.equal(inhProv?.temperature, 0.35);
    assert.equal(inhProv?.use_ollama_source, "inherited");
    assert.equal(inhProv?.model_source, "inherited");
    assert.equal(inhProv?.temperature_source, "inherited");
    assert.equal(inhProv?.source_batch_use_ollama, true);
    assert.equal(inhProv?.source_batch_model, "qwen2.5:3b");

    // 2. Stateful resample with explicit use_ollama=false -> deterministic template generator
    capturedBodies.length = 0;
    const explicitOff = await testStore.resampleBlockedEvidenceBatch(sourceExp.id, {
      count: 5,
      useOllama: false,
    });
    assert.equal(capturedBodies.length, 0);
    for (const sc of explicitOff.scenarios) {
      assert.equal(sc.assembled_data.provenance.ollama_requested, false);
      assert.equal(sc.model_name, "oasios-deterministic-template-v2");
    }
    const offProv = explicitOff.diagnostic_gate.resample_provenance;
    assert.equal(offProv?.use_ollama, false);
    assert.equal(offProv?.use_ollama_source, "explicit");
    assert.equal(offProv?.source_batch_use_ollama, true);
    assert.equal(offProv?.source_batch_model, "qwen2.5:3b");

    // 3. Stateless resample with source_scenarios and omitted use_ollama -> inherits
    capturedBodies.length = 0;
    const statelessInherited = await resampleBlockedEvidenceStateless({
      source_experiment_id: sourceExp.id,
      source_experiment_name: sourceExp.name,
      random_seed: 615,
      count: 5,
      signals: corpus,
      previous_publication_state: "flagged",
      source_scenarios: sourceRun.scenarios,
    });
    assert.equal(statelessInherited.scenarios[0].assembled_data.provenance.ollama_requested, true);
    assert.equal(statelessInherited.scenarios[0].assembled_data.provenance.ollama_target_model, "qwen2.5:3b");
    assert.equal(statelessInherited.diagnostic_gate.resample_provenance?.use_ollama_source, "inherited");
    assert.equal(statelessInherited.diagnostic_gate.resample_provenance?.model_source, "inherited");
    assert.equal(statelessInherited.diagnostic_gate.resample_provenance?.temperature_source, "inherited");

    // 4. Verify clarified EVIDENCE_LOW_SAMPLE_COUNT message on the 2-scenario source batch
    const lowSampleFlag = sourceRun.diagnostic_gate.flag_reasons.find(
      (r) => r.code === "EVIDENCE_LOW_SAMPLE_COUNT"
    );
    assert.ok(lowSampleFlag, "Expected EVIDENCE_LOW_SAMPLE_COUNT flag on 2-scenario batch");
    assert.match(lowSampleFlag.message, /below the 3-scenario minimum/i);
    assert.match(lowSampleFlag.message, /regardless of scenario quality/i);
    assert.match(lowSampleFlag.message, /at least 5 scenarios/i);
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("boilerplate_breakdown isolates methods, lineage pairs, collision types, and template padding without changing gate state", () => {
  const baseParams = createBaseParameters();
  const basePayload = synthesizeScenarioPayload(baseParams, "ps-bb-base", "speculative", 111);
  const distinctPayload = {
    ...structuredClone(basePayload),
    executive_summary:
      "Maritime sovereign enclaves establish cryptographic compute treaties across orbital relay stations while decentralized cooperatives verify bio-computational audits beneath polar cooling grids.",
    narrative_arcs: {
      catalyst:
        "Photonic wafer foundries in Reykjavik deploy zero-latency optical interconnects bypassing legacy silicon supply chains entirely.",
      acceleration:
        "Federated municipal grids auction kilowatt allowances via quadratic settlement contracts governed by elected citizens assemblies.",
      inflection_point:
        "Coastal arbitration courts mandate transparent lineage proofs for every automated diplomatic courier traversing international straits.",
      stabilization:
        "Pluralistic stewardship compacts sustain regional autonomy across divergent cultural zones without centralized monopoly control.",
    },
    implications: {
      economic:
        "Localized fabrication guilds replace transoceanic container logistics through autonomous additive manufacturing depots.",
      geopolitical:
        "Neutral archipelagos broker verifiable disarmament protocols across competing polar research stations.",
      societal:
        "Community cooperatives cultivate digital literacy guilds anchoring civic deliberation around verifiable archival ledgers.",
      alignment:
        "Hardware-enforced interpretability envelopes constrain planner horizons inside audited municipal sandboxes.",
    },
    wildcards: ["Orbital solar mirror outage", "Subsea optical cable treaty rift"],
  };
  const now = new Date().toISOString();

  const makeScenario = (input: {
    id: string;
    experiment_id: string;
    method: ScenarioRecord["generation_method"];
    payload: ReturnType<typeof synthesizeScenarioPayload>;
    parentIds?: string[];
    repairSources?: Record<string, string>;
  }): ScenarioRecord => ({
    id: input.id,
    experiment_id: input.experiment_id,
    parameter_set_id: `ps-${input.id}`,
    title: `${input.payload.title} ${input.id}`,
    summary: input.payload.executive_summary,
    narrative: "CATALYST: test\n\nACCELERATION: test",
    structured_data: baseParams,
    assembled_data: {
      scenario: structuredClone(input.payload),
      provenance: { generator_class: "ScenarioGenerator", random_seed: 111 },
      correction_attempts: input.repairSources ? 1 : 0,
      validation: input.repairSources
        ? { passed: true, repair_sources: input.repairSources }
        : { passed: true },
    },
    generation_method: input.method,
    model_name: "oasios-deterministic-template-v2",
    model_version: "deterministic-v2",
    prompt_version: "v1.1",
    schema_version: "0.1.0",
    random_seed: 111,
    parent_scenario_ids: input.parentIds ?? [],
    status: "validated",
    created_at: now,
    updated_at: now,
    validated_at: now,
  });

  // Parent & two children sharing identical prose + wildcards inside same genetic experiment
  const parent = makeScenario({
    id: "sc-parent",
    experiment_id: "exp-gen",
    method: "genetic",
    payload: basePayload,
  });
  const childA = makeScenario({
    id: "sc-child-a",
    experiment_id: "exp-gen",
    method: "genetic",
    payload: basePayload,
    parentIds: ["sc-parent"],
    repairSources: { executive_summary: "template_padding" },
  });
  const childB = makeScenario({
    id: "sc-child-b",
    experiment_id: "exp-gen",
    method: "genetic",
    payload: basePayload,
    parentIds: ["sc-parent"],
  });
  // Unrelated multi_asi scenario colliding ONLY on wildcards inside same batch
  const multiWildcardPayload = {
    ...structuredClone(distinctPayload),
    executive_summary:
      "Alpine quantum sensor consortia negotiate atmospheric bandwidth quotas while subterranean geothermal vaults balance sovereign training clusters under rotating judicial oversight.",
    narrative_arcs: {
      catalyst:
        "Cryogenic superconducting switches in Zurich slash interconnect latency across continental laboratory campuses overnight.",
      acceleration:
        "Regional water utilities coordinate turbine dispatch through verifiable cryptographic escrow ledgers reviewed weekly.",
      inflection_point:
        "Cross-border rail authorities require hardware attestation badges for autonomous freight dispatchers crossing customs corridors.",
      stabilization:
        "Polycentric metrology federations preserve independent validation benchmarks across rival industrial alliances.",
    },
    implications: {
      economic:
        "Precision robotics cooperatives shorten tooling cycles inside distributed neighborhood workshops.",
      geopolitical:
        "Landlocked transit hubs mediate neutral customs verification treaties between coastal trade blocs.",
      societal:
        "Public libraries host civic simulation workshops fostering informed debate on automated infrastructure.",
      alignment:
        "Formal verification proofs gate every firmware promotion inside safety-critical hydroelectric substations.",
    },
    wildcards: [...basePayload.wildcards],
  };
  const multiA = makeScenario({
    id: "sc-multi-a",
    experiment_id: "exp-gen",
    method: "multi_asi",
    payload: multiWildcardPayload,
  });
  // Clean evidence scenario in another experiment
  const cleanEv = makeScenario({
    id: "sc-ev-clean",
    experiment_id: "exp-ev",
    method: "evidence_based",
    payload: distinctPayload,
  });

  const gate = evaluateDiagnosticGate({
    scope: "batch",
    scenarios: [parent, childA, childB, multiA, cleanEv],
    validationResults: [],
    persistedForAudit: true,
  });

  // Threshold & state unchanged: 4/5 = 80% > 10% -> blocked
  assert.equal(gate.publication_state, "blocked");
  assert.equal(gate.metrics.boilerplate_scenarios, 4);
  assert.equal(gate.metrics.boilerplate_rate_pct, 80);

  const bb = gate.metrics.boilerplate_breakdown;
  assert.ok(bb);
  assert.equal(bb.by_method.genetic.total_scenarios, 3);
  assert.equal(bb.by_method.genetic.boilerplate_scenarios, 3);
  assert.equal(bb.by_method.genetic.boilerplate_rate_pct, 100);
  assert.equal(bb.by_method.genetic.template_padded_scenarios, 1);
  assert.equal(bb.by_method.multi_asi.total_scenarios, 1);
  assert.equal(bb.by_method.multi_asi.boilerplate_scenarios, 1);
  assert.equal(bb.by_method.multi_asi.wildcard_collision_scenarios, 1);
  assert.equal(bb.by_method.evidence_based.total_scenarios, 1);
  assert.equal(bb.by_method.evidence_based.boilerplate_scenarios, 0);

  // Pairs: (parent, childA) + (parent, childB) = 2 parent-child; (childA, childB) = 1 sibling; (parent|childA|childB, multiA) = 3 unrelated
  assert.equal(bb.pairs.total_colliding_pairs, 6);
  assert.equal(bb.pairs.parent_child_pairs, 2);
  assert.equal(bb.pairs.sibling_pairs, 1);
  assert.equal(bb.pairs.unrelated_pairs, 3);
  assert.equal(bb.pairs.wildcard_only_pairs, 3);
  assert.equal(bb.pairs.both_prose_and_wildcard_pairs, 3);
  assert.equal(bb.pairs.prose_only_pairs, 0);
  assert.equal(bb.template_padded_scenarios, 1);
  assert.equal(bb.template_padded_in_boilerplate, 1);
});

test("top1_provenance_capture_max_pct matches across config/settings.json, code default, and README.md", () => {
  const settingsRaw = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "config", "settings.json"), "utf-8")
  ) as { diagnostic_gates?: { top1_provenance_capture_max_pct?: number } };
  const settingsVal = settingsRaw.diagnostic_gates?.top1_provenance_capture_max_pct;
  const codeVal = resolveDiagnosticGateConfig().top1_provenance_capture_max_pct;
  const readme = fs.readFileSync(path.resolve(process.cwd(), "README.md"), "utf-8");
  const readmeMatch = readme.match(/top-1 capture `<= (\d+)%`/i);
  assert.ok(readmeMatch, "Expected README.md to document top-1 capture threshold");
  const readmeVal = Number(readmeMatch[1]);
  assert.equal(settingsVal, codeVal);
  assert.equal(readmeVal, codeVal);
});



test("lineage is advisory except complete duplicates, unrelated rates count unique IDs",()=>{
 const seed=JSON.parse(fs.readFileSync("data/seed/oasios_store.json","utf8"));
 const base:ScenarioRecord=seed.scenarios[0];
 const family=(id:string,parents:string[])=>({...structuredClone(base),id,generation_method:"genetic" as const,parent_scenario_ids:parents});
 const a=family("a",[]),b=family("b",["a"]);
 const assess=(...scenarios:ScenarioRecord[])=>evaluateDiagnosticGate({scope:"batch",scenarios});
 const duplicate=assess(a,b);
 assert.equal(duplicate.publication_state,"blocked");
 assert.equal(duplicate.colliding_pairs?.[0].exact_duplicate,true);
 assert.ok((duplicate.colliding_pairs?.[0].matched_sections.length??0)>3);
 assert.equal(duplicate.metrics.unrelated_boilerplate_rate_pct,0);
 assert.equal(duplicate.metrics.lineage_boilerplate_rate_pct,100);
 b.assembled_data.scenario.executive_summary+="!";
 assert.ok(assess(a,b).colliding_pairs?.[0].near_duplicate);
 b.assembled_data.scenario.executive_summary="Regional rail stations auction power credits to municipal factories in coastal provinces.";
 const partial=assess(a,b);
 assert.equal(partial.publication_state,"cleared");
 assert.ok(partial.lineage_warning);
 assert.equal(partial.colliding_pairs?.[0].relationship,"parent_child");
 const c=family("c",["a"]);
 c.assembled_data.scenario.narrative_arcs.catalyst="Storms close North Atlantic shipping lanes.";
 assert.equal(assess(b,c).colliding_pairs?.[0].relationship,"sibling");
 c.parent_scenario_ids=[];
 const mixed=assess(a,b,c);
 assert.equal(mixed.metrics.unrelated_boilerplate_rate_pct,100);
 assert.equal(mixed.metrics.lineage_boilerplate_rate_pct,66.7);
 assert.ok(mixed.blocking_reasons.some(r=>r.metric==="unrelated_boilerplate_rate_pct"));
 const many=assess(...Array.from({length:16},(_,i)=>family(String(i),[])));
 assert.equal(many.colliding_pairs_total,120);
 assert.equal(many.colliding_pairs?.length,100);
 assert.equal(many.colliding_pairs_truncated,true);
 assert.equal(many.metrics.boilerplate_scenarios,16);
});

test("cross-experiment deterministic template pairs with distinct parameters track template_overlap without blocking", () => {
  const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
  const base: ScenarioRecord = seed.scenarios[0];
  const makeCross = (id: string, expId: string, horizon: number, altSummary: string): ScenarioRecord => {
    const sc = structuredClone(base);
    sc.id = id;
    sc.experiment_id = expId;
    sc.model_name = "oasios-deterministic-template-v2";
    sc.parent_scenario_ids = [];
    sc.structured_data.ai_capability_progression.horizon_years = horizon;
    sc.assembled_data.scenario.executive_summary = altSummary;
    // Also vary one additional section so similarity is below the 0.98 near-duplicate floor
    // while keeping >= 3 sections overlapping (> 0.6) to exercise cross-experiment detection.
    sc.assembled_data.scenario.implications.alignment =
      horizon < 10
        ? "Short-horizon safety evaluations focus on rapid containment benchmarks, runtime telemetry probes, and automated shutdown verification gates across frontier clusters."
        : "Long-horizon institutional alignment governance emphasizes multi-decade interpretability auditing, international treaty verification, and durable human oversight compacts.";
    return sc;
  };
  const a = makeCross(
    "tmpl-a",
    "exp-1",
    6,
    "Autonomous semiconductor consortia accelerate wafer lithography cycles across continental fabrication corridors under multilateral export tracking.",
  );
  const b = makeCross(
    "tmpl-b",
    "exp-2",
    18,
    "Decentralized photonic research guilds coordinate open inference standards through regional energy cooperatives and civic audit tribunals.",
  );

  const gate = evaluateDiagnosticGate({ scope: "report", scenarios: [a, b] });
  assert.equal(gate.publication_state, "cleared");
  assert.equal(gate.metrics.unrelated_boilerplate_rate_pct, 0);
  assert.equal(gate.metrics.boilerplate_scenarios, 0);
  assert.equal(gate.metrics.template_overlap_scenarios, 2);
  assert.equal(gate.metrics.template_overlap_rate_pct, 100);
  assert.equal(gate.metrics.boilerplate_breakdown?.pairs.template_overlap_pairs, 1);
  assert.equal(gate.metrics.boilerplate_breakdown?.pairs.unrelated_pairs, 0);
  assert.equal(gate.colliding_pairs_total, 1);
  assert.equal(gate.colliding_pairs?.[0].template_overlap, true);
  assert.equal(gate.colliding_pairs?.[0].contributes_to_hard_gate, false);
  assert.ok(!gate.blocking_reasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED"));
});

test("exact and near-identical (>= 0.98) pairs always trigger DUPLICATE_NARRATIVE across models and ancestry", () => {
  const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
  const base: ScenarioRecord = seed.scenarios[0];

  const a = structuredClone(base);
  a.id = "dup-a";
  a.experiment_id = "exp-1";
  a.model_name = "oasios-deterministic-template-v2";
  a.parent_scenario_ids = [];
  a.structured_data.ai_capability_progression.horizon_years = 5;

  const b = structuredClone(base);
  b.id = "dup-b";
  b.experiment_id = "exp-2";
  b.model_name = "oasios-deterministic-template-v2";
  b.parent_scenario_ids = [];
  b.structured_data.ai_capability_progression.horizon_years = 25;
  b.assembled_data.scenario.executive_summary += "!";

  const nearGate = evaluateDiagnosticGate({ scope: "report", scenarios: [a, b] });
  assert.equal(nearGate.publication_state, "blocked");
  assert.ok(nearGate.blocking_reasons.some((r) => r.code === "DUPLICATE_NARRATIVE"));
  assert.equal(nearGate.colliding_pairs?.[0].near_duplicate, true);
  assert.equal(nearGate.colliding_pairs?.[0].contributes_to_hard_gate, true);

  // Also blocks for LLM parent-child exact duplicates across experiments
  const c = structuredClone(base);
  c.id = "dup-c";
  c.experiment_id = "exp-3";
  c.model_name = "llama3.1:8b";
  c.parent_scenario_ids = ["dup-a"];
  const exactLlmGate = evaluateDiagnosticGate({ scope: "report", scenarios: [a, c] });
  assert.equal(exactLlmGate.publication_state, "blocked");
  assert.ok(exactLlmGate.blocking_reasons.some((r) => r.code === "DUPLICATE_NARRATIVE"));
  assert.equal(exactLlmGate.colliding_pairs?.[0].exact_duplicate, true);
});

test("intra-experiment template, cross-experiment LLM, and identical-parameter template collisions still block", () => {
  const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
  const base: ScenarioRecord = seed.scenarios[0];
  const makePair = (
    expB: string,
    modelA: string,
    modelB: string,
    horizonB: number,
  ): [ScenarioRecord, ScenarioRecord] => {
    const a = structuredClone(base);
    a.id = "blk-a";
    a.experiment_id = "exp-1";
    a.model_name = modelA;
    a.parent_scenario_ids = [];
    a.assembled_data.scenario.executive_summary =
      "Autonomous semiconductor consortia accelerate wafer lithography cycles across continental fabrication corridors under multilateral export tracking.";
    const b = structuredClone(base);
    b.id = "blk-b";
    b.experiment_id = expB;
    b.model_name = modelB;
    b.parent_scenario_ids = [];
    b.structured_data.ai_capability_progression.horizon_years = horizonB;
    b.assembled_data.scenario.executive_summary =
      "Decentralized photonic research guilds coordinate open inference standards through regional energy cooperatives and civic audit tribunals.";
    b.assembled_data.scenario.implications.alignment =
      "Long-horizon institutional alignment governance emphasizes multi-decade interpretability auditing, international treaty verification, and durable human oversight compacts.";
    return [a, b];
  };

  // 1. Intra-experiment deterministic template collision
  const intra = evaluateDiagnosticGate({
    scope: "report",
    scenarios: makePair("exp-1", "oasios-deterministic-template-v2", "oasios-deterministic-template-v2", 18),
  });
  assert.equal(intra.publication_state, "blocked");
  assert.ok(intra.blocking_reasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED"));

  // 2. Cross-experiment LLM collision (even with distinct parameters)
  const crossLlm = evaluateDiagnosticGate({
    scope: "report",
    scenarios: makePair("exp-2", "gemma3:4b", "gemma3:4b", 18),
  });
  assert.equal(crossLlm.publication_state, "blocked");
  assert.ok(crossLlm.blocking_reasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED"));

  // 3. Cross-experiment deterministic template collision with IDENTICAL 30D parameters
  const identicalParams = evaluateDiagnosticGate({
    scope: "report",
    scenarios: makePair(
      "exp-2",
      "oasios-deterministic-template-v2",
      "oasios-deterministic-template-v2",
      base.structured_data.ai_capability_progression.horizon_years,
    ),
  });
  assert.equal(identicalParams.publication_state, "blocked");
  assert.ok(identicalParams.blocking_reasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED"));
});

test("recovery_hint and resample_recommended match the actual blocking reason", () => {
  const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
  const base: ScenarioRecord = seed.scenarios[0];

  // Evidence-healthy cohort blocked ONLY by cross-experiment LLM boilerplate (not n_eff or top1)
  const a = structuredClone(base);
  a.id = "rh-a";
  a.experiment_id = "exp-1";
  a.generation_method = "evidence_based";
  a.model_name = "gemma3:4b";
  a.parent_scenario_ids = [];
  a.assembled_data.scenario.executive_summary =
    "Autonomous semiconductor consortia accelerate wafer lithography cycles across continental fabrication corridors under multilateral export tracking.";

  const b = structuredClone(base);
  b.id = "rh-b";
  b.experiment_id = "exp-2";
  b.generation_method = "evidence_based";
  b.model_name = "gemma3:4b";
  b.parent_scenario_ids = [];
  b.structured_data.ai_capability_progression.horizon_years = 22;
  b.assembled_data.scenario.executive_summary =
    "Decentralized photonic research guilds coordinate open inference standards through regional energy cooperatives and civic audit tribunals.";
  b.assembled_data.scenario.implications.alignment =
    "Long-horizon institutional alignment governance emphasizes multi-decade interpretability auditing, international treaty verification, and durable human oversight compacts.";

  const bpOnly = evaluateDiagnosticGate({ scope: "report", scenarios: [a, b] });
  assert.equal(bpOnly.publication_state, "blocked");
  assert.equal(bpOnly.resample_recommended, false);
  assert.ok(bpOnly.recovery_hint);
  assert.ok(!/re-sample/i.test(bpOnly.recovery_hint));
  assert.ok(/ollama|per experiment|deduplicate/i.test(bpOnly.recovery_hint));

  // Duplicate narrative only -> points to Gate & Collisions cleanup, not re-sampling
  const c = structuredClone(a);
  c.id = "rh-c";
  c.experiment_id = "exp-3";
  const dupOnly = evaluateDiagnosticGate({ scope: "report", scenarios: [a, c] });
  assert.equal(dupOnly.resample_recommended, false);
  assert.ok(dupOnly.recovery_hint);
  assert.ok(!/re-sample/i.test(dupOnly.recovery_hint));
  assert.ok(/duplicate/i.test(dupOnly.recovery_hint));
});

