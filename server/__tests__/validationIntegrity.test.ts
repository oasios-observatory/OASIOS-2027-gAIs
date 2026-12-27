import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import { getSourceGovernance, normalizeSourceSlug } from "../feedConnectors.ts";
import { deriveRegimeTags, generateSpeculativeParameters } from "../parameterEngine.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import {
  buildNarrativeVariationGuidance,
  computeScenarioReproducibilityMetadata,
  indefiniteArticle,
  readableProliferationPhrase,
  renderNarrativePrompt,
  synthesizeScenarioPayload,
} from "../scenarioEngine.ts";
import { evaluateClassifierBenchmark } from "../signalEngine.ts";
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

  // Unrepairable scenario (hard schema violation on structured_data) respects max_correction_attempts cap and never alters parameters.
  // Soft cross-field rule violations are now warnings rather than blocking errors.
  const brokenParams = structuredClone(params);
  brokenParams.geopolitical_competition.polarity = "unipolar";
  brokenParams.technological_concentration.frontier_actor_count = 999; // violates Draft-07 maximum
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
    unrepairable.conflictTypes.some(
      (c) => c.startsWith("PARAMETER_SCHEMA_VIOLATION") || c.startsWith("PARAMETER_CONTRADICTION:"),
    )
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

test("validateScenarioWithRepair splits raw first-pass vs post-repair and classifies metadata_sync vs substantive_rewrite", () => {
  const params = generateSpeculativeParameters(511, true);
  const base = synthesizeScenarioPayload(params, "ps-p1-split", "speculative", 511);

  const mutated = structuredClone(base);
  mutated.target_horizon_years = mutated.target_horizon_years + 5; // metadata_sync
  mutated.narrative_arcs.catalyst = "Too short."; // substantive_rewrite

  const res = validateScenarioWithRepair(mutated, params, { randomSeed: 511 });
  assert.equal(res.rawFirstPassPassed, false);
  assert.equal(res.passed, true);
  assert.ok(res.metadataRepairsApplied >= 1);
  assert.ok(res.substantiveRepairsApplied >= 1);

  const allChanges = res.repairHistory.flatMap((h) => h.changes);
  assert.ok(
    allChanges.some((c) => c.field === "target_horizon_years" && c.repair_class === "metadata_sync")
  );
  assert.ok(
    allChanges.some(
      (c) => c.field === "narrative_arcs.catalyst" && c.repair_class === "substantive_rewrite"
    )
  );
});

test("prompt variation guidance injects persona, lens, and anti-boilerplate instructions deterministically", () => {
  const params = generateSpeculativeParameters(611, true);
  const v1 = buildNarrativeVariationGuidance(params, "speculative", 611);
  const v1Repeat = buildNarrativeVariationGuidance(params, "speculative", 611);
  assert.equal(v1.personaId, v1Repeat.personaId);
  assert.equal(v1.lensId, v1Repeat.lensId);

  const personas = new Set<string>();
  const lenses = new Set<string>();
  for (let s = 1; s <= 12; s += 1) {
    const v = buildNarrativeVariationGuidance(params, "evidence_based", 700 + s * 37);
    personas.add(v.personaId);
    lenses.add(v.lensId);
  }
  assert.ok(personas.size >= 3, `Expected diverse personas across seeds, got ${personas.size}`);
  assert.ok(lenses.size >= 3, `Expected diverse lenses across seeds, got ${lenses.size}`);

  const rendered = renderNarrativePrompt("Sample scenario spec.", v1.guidanceText);
  assert.ok(rendered.includes(v1.personaLabel));
  assert.ok(rendered.includes(v1.lensLabel));
  assert.ok(!rendered.includes("{variation_guidance}"));
  assert.ok(!rendered.includes("{prompt_context}"));
});

test("all 5 newly registered feed governance sources resolve without unverified_external fallback", () => {
  const cases: Array<[string, string]> = [
    ["lesswrong", "lesswrong"],
    ["LessWrong", "lesswrong"],
    ["simon_willison_s_weblog", "simon_willison_s_weblog"],
    ["Simon Willison's Weblog", "simon_willison_s_weblog"],
    ["electronic_frontier_foundation", "electronic_frontier_foundation"],
    ["Electronic Frontier Foundation", "electronic_frontier_foundation"],
    ["singularity_hub", "singularity_hub"],
    ["Singularity Hub", "singularity_hub"],
    ["ai_impacts", "ai_impacts"],
    ["AI Impacts", "ai_impacts"],
  ];

  const groups = new Set<string>();
  for (const [raw, expectedSlug] of cases) {
    assert.equal(normalizeSourceSlug(raw), expectedSlug);
    const gov = getSourceGovernance(raw);
    assert.notEqual(gov.review_status, "unverified_external", `${raw} should not be unverified_external`);
    assert.ok(!gov.independence_group.startsWith("external_"), `${raw} should have explicit independence_group`);
    groups.add(gov.independence_group);
  }
  assert.equal(groups.size, 5);
});

test("classifier benchmark reports version, SHA-256 hash, substantive-class Macro F1, bootstrap 95% CIs, and leakage audit", () => {
  const res = evaluateClassifierBenchmark(true);
  assert.equal(typeof res.classifier_version, "string");
  assert.match(res.classifier_sha256, /^[a-f0-9]{64}$/);
  assert.equal(typeof res.macro_f1_substantive_pct, "number");
  assert.ok(res.bootstrap_ci95.iterations >= 200);
  const [lo, hi] = res.bootstrap_ci95.macro_f1_pct;
  assert.ok(lo <= res.macro_f1_pct && res.macro_f1_pct <= hi, `Expected ${lo} <= ${res.macro_f1_pct} <= ${hi}`);
  const [slo, shi] = res.bootstrap_ci95.macro_f1_substantive_pct;
  assert.ok(
    slo <= res.macro_f1_substantive_pct && res.macro_f1_substantive_pct <= shi,
    `Expected ${slo} <= ${res.macro_f1_substantive_pct} <= ${shi}`
  );
  assert.equal(res.leakage_audit.self_authored_fixture_excluded, true);
  assert.equal(typeof res.leakage_audit.duplicate_titles_count, "number");
});

test("diagnostic gate flags high-volume unverified source share (>25%) in report scope", () => {
  const params = generateSpeculativeParameters(811, true);
  const payload = synthesizeScenarioPayload(params, "ps-unver", "speculative", 811);
  const now = new Date().toISOString();
  const signals: SignalRecord[] = Array.from({ length: 12 }, (_, i) => ({
    id: `sig-u-${i}`,
    title: `Signal ${i}`,
    description: null,
    source_name: i < 5 ? "github" : "arxiv", // 5/12 = 41.7% unreviewed_code_artifact
    source_url: null,
    publication_date: now,
    collection_date: now,
    signal_type: "code",
    classification: "ai_capability",
    relevance_score: 0.6,
    confidence_score: 0.6,
    content: "Test AI model capability benchmark evaluation.",
    metadata: {},
    content_hash: `hash-${i}`,
    created_at: now,
  }));

  const gate = evaluateDiagnosticGate({
    scope: "report",
    scenarios: [
      {
        id: "sc-u-1",
        experiment_id: "exp-u-1",
        parameter_set_id: "ps-unver",
        title: payload.title,
        summary: payload.executive_summary,
        narrative: "",
        structured_data: params,
        assembled_data: {
          scenario: payload,
          provenance: {},
          correction_attempts: 0,
          validation: {
            passed: true,
            termination_reason: "passed",
            iterations: 1,
            attempt_count: 0,
            repairs_applied: 0,
            fields_changed: [],
            conflict_types: [],
          },
        },
        generation_method: "speculative",
        model_name: "oasios-deterministic-template-v2",
        model_version: "deterministic-v2",
        prompt_version: "v1.1",
        schema_version: "0.1.0",
        random_seed: 811,
        parent_scenario_ids: [],
        status: "validated",
        created_at: now,
        updated_at: now,
        validated_at: now,
      },
    ],
    signals,
  });

  assert.equal(gate.metrics.top1_unverified_source, "github");
  assert.ok((gate.metrics.unverified_source_share_pct ?? 0) > 25);
  assert.ok(
    gate.flag_reasons.some((r) => r.code === "UNVERIFIED_SOURCE_SHARE_EXCEEDED")
  );
});

test("computeScenarioReproducibilityMetadata and stateless pipeline record per-scenario prompt/persona/seed hashes", async () => {
  const params = generateSpeculativeParameters(911, true);
  const m1 = computeScenarioReproducibilityMetadata(params, "ps-r1", "speculative", 911);
  const m2 = computeScenarioReproducibilityMetadata(params, "ps-r1", "speculative", 911);
  assert.equal(m1.prompt_sha256, m2.prompt_sha256);
  assert.equal(m1.seed_hash, m2.seed_hash);
  assert.match(m1.prompt_sha256, /^[a-f0-9]{64}$/);
  assert.match(m1.seed_hash, /^[a-f0-9]{16}$/);

  const run = await executeExperimentStateless({
    name: "Repro Hash Check",
    generation_method: "speculative",
    count: 2,
    random_seed: 912,
    signals: [],
  });
  for (const sc of run.scenarios) {
    const prov = sc.assembled_data.provenance ?? {};
    assert.match(String(prov.prompt_sha256 ?? ""), /^[a-f0-9]{64}$/);
    assert.match(String(prov.seed_hash ?? ""), /^[a-f0-9]{16}$/);
    assert.equal(typeof prov.variation_persona, "string");
    assert.equal(typeof prov.variation_lens, "string");
  }
});

test("renderNarrativePrompt injects configured min_summary_words without hardcoding", () => {
  const settings = loadValidationSettings();
  const renderedDefault = renderNarrativePrompt("Sample scenario spec.");
  assert.match(
    renderedDefault,
    new RegExp(
      `executive_summary must be at least ${settings.semantic.min_summary_words} words of complete sentences\\.`
    )
  );
  assert.ok(!renderedDefault.includes("{min_summary_words}"));

  const renderedCustom = renderNarrativePrompt("Sample scenario spec.", "", {
    minSummaryWords: 55,
  });
  assert.match(
    renderedCustom,
    /executive_summary must be at least 55 words of complete sentences\./
  );
});

test("LLM re-prompt repairs LOW_WORD_COUNT summary with llm_reprompt source, falls back to template_padding when still short, and satisfies audit-trail invariant", async () => {
  const originalFetch = globalThis.fetch;
  const shortSummary =
    "Frontier laboratories accelerate autonomous research across fragmented energy grids while regulators negotiate modest safety checkpoints.";
  const longSummary =
    "Frontier laboratories steadily expand autonomous engineering systems across constrained regional power grids while competing governments negotiate uneven verification regimes. Commercial compute consortia consolidate wafer packaging capacity to sustain research momentum, yet persistent oversight delays force safety teams to rely on staged deployment gates, independent auditing bodies, and conservative incident reporting rules before releasing capable models into critical civic infrastructure.";

  let mode: "recover" | "always_short" | "pass_first" = "recover";
  let generateCallCount = 0;
  const capturedPrompts: string[] = [];

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [{ name: "qwen2.5:3b", digest: "sha256:mock-qwen" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      generateCallCount += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as { prompt?: string };
      capturedPrompts.push(String(body.prompt ?? ""));
      const seedParams = generateSpeculativeParameters(
        mode === "pass_first" ? 953 : mode === "always_short" ? 952 : 951,
        true
      );
      const base = synthesizeScenarioPayload(
        seedParams,
        "ps-mock",
        "speculative",
        mode === "pass_first" ? 953 : mode === "always_short" ? 952 : 951
      );

      if (mode === "pass_first") {
        return new Response(JSON.stringify({ response: JSON.stringify(base) }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (generateCallCount === 1) {
        const shortPayload: ScenarioPayload = {
          ...base,
          executive_summary: shortSummary,
        };
        return new Response(JSON.stringify({ response: JSON.stringify(shortPayload) }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const expanded = mode === "recover" ? longSummary : shortSummary;
      return new Response(
        JSON.stringify({ response: JSON.stringify({ executive_summary: expanded }) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("not mocked", { status: 404 });
  }) as typeof fetch;

  try {
    // (a) Short first, long on re-prompt -> llm_reprompt, zero template padding
    mode = "recover";
    generateCallCount = 0;
    capturedPrompts.length = 0;
    const recoveredRun = await executeExperimentStateless({
      name: "Reprompt Recovery Test",
      generation_method: "speculative",
      count: 1,
      random_seed: 951,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 0.4,
      max_llm_reprompts: 1,
    });
    assert.equal(generateCallCount, 2, "Expected initial call plus 1 targeted re-prompt");
    assert.match(capturedPrompts[1], /executive_summary/);
    assert.match(capturedPrompts[1], /40 words/);
    assert.ok(capturedPrompts[1].includes(shortSummary));

    type ValidationMeta = {
      raw_first_pass_passed?: boolean;
      post_repair_passed?: boolean;
      fields_changed?: string[];
      repair_sources?: Record<string, string>;
      llm_reprompts_applied?: number;
      template_padding_applied?: number;
    };

    const recScenario = recoveredRun.scenarios[0];
    const recVal = recScenario.assembled_data.validation as ValidationMeta;
    assert.equal(recScenario.status, "validated");
    assert.equal(recVal.raw_first_pass_passed, false);
    assert.equal(recVal.post_repair_passed, true);
    assert.equal(recVal.repair_sources?.executive_summary, "llm_reprompt");
    assert.equal(recVal.llm_reprompts_applied, 1);
    assert.equal(recVal.template_padding_applied, 0);
    assert.ok(recVal.fields_changed?.includes("executive_summary"));
    assert.equal(recScenario.summary, longSummary);

    // (b) Always short -> template_padding fallback + persisted post-repair record
    mode = "always_short";
    generateCallCount = 0;
    capturedPrompts.length = 0;
    const fallbackRun = await executeExperimentStateless({
      name: "Reprompt Fallback Test",
      generation_method: "speculative",
      count: 1,
      random_seed: 952,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 0.4,
      max_llm_reprompts: 1,
    });
    assert.equal(generateCallCount, 2, "Expected initial call plus 1 failed re-prompt");
    const fbScenario = fallbackRun.scenarios[0];
    const fbVal = fbScenario.assembled_data.validation as ValidationMeta;
    assert.equal(fbScenario.status, "validated");
    assert.equal(fbVal.raw_first_pass_passed, false);
    assert.equal(fbVal.post_repair_passed, true);
    assert.equal(fbVal.repair_sources?.executive_summary, "template_padding");
    assert.equal(fbVal.llm_reprompts_applied, 0);
    assert.equal(fbVal.template_padding_applied, 1);

    // Control scenario that passes on first try
    mode = "pass_first";
    generateCallCount = 0;
    const cleanRun = await executeExperimentStateless({
      name: "First Pass Clean Test",
      generation_method: "speculative",
      count: 1,
      random_seed: 953,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 0.4,
      max_llm_reprompts: 1,
    });
    assert.equal(generateCallCount, 1);

    // Audit-trail invariant across the mixed batch:
    // Every validated scenario with any failed validation record must have a later passing record
    const allScenarios = [
      ...recoveredRun.scenarios,
      ...fallbackRun.scenarios,
      ...cleanRun.scenarios,
    ];
    const allRecords = [
      ...recoveredRun.validationRecords,
      ...fallbackRun.validationRecords,
      ...cleanRun.validationRecords,
    ];

    for (const sc of allScenarios) {
      if (sc.status !== "validated") continue;
      const scRecs = allRecords.filter((r) => r.scenario_id === sc.id);
      assert.ok(scRecs.length > 0, `Expected validation records for ${sc.id}`);
      const failedSem = scRecs.filter(
        (r) => r.validation_stage === "semantic" && !r.passed
      );
      if (failedSem.length > 0) {
        const lastFailIter = Math.max(...failedSem.map((r) => r.correction_iteration));
        const passingAfter = scRecs.filter(
          (r) =>
            r.validation_stage === "semantic" &&
            r.passed &&
            r.correction_iteration > lastFailIter
        );
        assert.ok(
          passingAfter.length > 0,
          `Scenario ${sc.id} has failed semantic record at iter=${lastFailIter} without a later passing semantic record`
        );
        assert.deepStrictEqual(
          passingAfter[0].execution_metadata?.repair_sources,
          sc.assembled_data.validation.repair_sources
        );
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Phase 3: deterministic templates avoid missing nouns, doubled words, Deep-Horizon Horizon, repeated polarity clauses, and bad articles", () => {
  assert.equal(readableProliferationPhrase("uncontrolled"), "uncontrolled proliferation");
  assert.equal(indefiniteArticle("asymmetric hegemony"), "an");
  assert.equal(indefiniteArticle("oligopoly pattern"), "an");
  assert.equal(indefiniteArticle("unipolar order"), "a");
  assert.equal(indefiniteArticle("hour"), "an");

  for (let seed = 1; seed <= 120; seed += 1) {
    const p = generateSpeculativeParameters(seed, true);
    if (seed % 3 === 0) p.geopolitical_competition.espionage_and_proliferation = "uncontrolled";
    if (seed % 4 === 0) p.economic_transformation.distribution_model = "public_compute_dividends";
    if (seed % 5 === 0) p.technological_concentration.market_structure = "competitive_ecosystem";
    if (seed % 7 === 0) {
      p.ai_capability_progression.horizon_years = 30;
      p.ai_capability_progression.pace = "gradual";
    }
    const payload = synthesizeScenarioPayload(p, `ps-p3-${seed}`, "speculative", seed);
    const allText = [
      payload.title,
      payload.executive_summary,
      ...Object.values(payload.narrative_arcs),
      ...Object.values(payload.implications),
      ...payload.wildcards,
    ].join(" ");

    assert.doesNotMatch(allText, /\bSpillover through uncontrolled (?!proliferation)\b/i);
    assert.doesNotMatch(allText, /\bGray-market uncontrolled (?!proliferation)\b/i);
    assert.doesNotMatch(allText, /\becosystem ecosystem\b/i);
    assert.doesNotMatch(allText, /\bdividends dividends\b/i);
    assert.doesNotMatch(payload.title, /Deep-Horizon Horizon/i);
    assert.doesNotMatch(payload.title, /\bHorizon\b.*\bHorizon\b/i);

    const sem = runSemanticValidation(payload as unknown as Record<string, unknown>, undefined, undefined, undefined, {
      parameters: p,
    });
    assert.equal(
      sem.warnings.filter((w) => w.code === "DOUBLED_WORD").length,
      0,
      `Unexpected DOUBLED_WORD on seed ${seed}: ${JSON.stringify(sem.warnings)}`
    );
    assert.equal(
      sem.warnings.filter((w) => w.code === "ARTICLE_MISMATCH").length,
      0,
      `Unexpected ARTICLE_MISMATCH on seed ${seed}: ${JSON.stringify(sem.warnings)}`
    );
    assert.equal(
      sem.warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME").length,
      0,
      `Unexpected INVENTED_ENTITY_NAME on seed ${seed}: ${JSON.stringify(sem.warnings)}`
    );

    const polarityMentions =
      payload.executive_summary.match(/bipolar|multipolar|unipolar|non-state/gi) ?? [];
    assert.ok(
      polarityMentions.length <= 1,
      `Repeated polarity clause in executive_summary on seed ${seed}: ${payload.executive_summary}`
    );
  }
});

test("Phase 3: deriveRegimeTags only assigns fast_takeoff_regime when takeoff_speed and horizon jointly justify it", () => {
  const base = generateSpeculativeParameters(321, true);

  const softLong = structuredClone(base);
  softLong.ai_capability_progression.pace = "rapid";
  softLong.ai_capability_progression.horizon_years = 41;
  softLong.asi_emergence.takeoff_speed = "soft_multi_decade";
  assert.ok(deriveRegimeTags(softLong).includes("gradual_transition_regime"));
  assert.ok(!deriveRegimeTags(softLong).includes("fast_takeoff_regime"));

  const softMid = structuredClone(base);
  softMid.ai_capability_progression.pace = "rapid";
  softMid.ai_capability_progression.horizon_years = 15;
  softMid.asi_emergence.takeoff_speed = "soft_multi_decade";
  assert.ok(deriveRegimeTags(softMid).includes("gradual_transition_regime"));
  assert.ok(!deriveRegimeTags(softMid).includes("fast_takeoff_regime"));

  const hardLong = structuredClone(base);
  hardLong.ai_capability_progression.pace = "rapid";
  hardLong.ai_capability_progression.horizon_years = 41;
  hardLong.asi_emergence.takeoff_speed = "hard_months";
  assert.ok(deriveRegimeTags(hardLong).includes("gradual_transition_regime"));
  assert.ok(!deriveRegimeTags(hardLong).includes("fast_takeoff_regime"));

  const hardNear = structuredClone(base);
  hardNear.ai_capability_progression.pace = "rapid";
  hardNear.ai_capability_progression.horizon_years = 12;
  hardNear.asi_emergence.takeoff_speed = "hard_months";
  assert.ok(deriveRegimeTags(hardNear).includes("fast_takeoff_regime"));
  assert.ok(!deriveRegimeTags(hardNear).includes("gradual_transition_regime"));
});

test("Phase 3: SemanticValidator catches DOUBLED_WORD, ARTICLE_MISMATCH, and INVENTED_ENTITY_NAME without false positives on legitimate prose", () => {
  const params = generateSpeculativeParameters(411, true);
  const clean = synthesizeScenarioPayload(params, "ps-p3-sem", "speculative", 411);
  const dirty = structuredClone(clean);
  dirty.implications.economic =
    "Treasury stabilizers had had plans for a oligopoly pattern and public compute dividends dividends inside a unipolar market while Chronos and Echo routed autonomous workloads across frontier compute clusters.";
  dirty.implications.alignment =
    "Safety teams audited Echo across regional testing centers to verify containment guarantees before wider deployment.";

  const sem = runSemanticValidation(dirty as unknown as Record<string, unknown>, undefined, undefined, undefined, {
    parameters: params,
    allowedProperNouns: ["Prometheus"],
  });

  const doubled = sem.warnings.filter((w) => w.code === "DOUBLED_WORD");
  assert.equal(doubled.length, 1);
  assert.match(doubled[0].message, /dividends dividends/i);

  const articles = sem.warnings.filter((w) => w.code === "ARTICLE_MISMATCH");
  assert.equal(articles.length, 1);
  assert.match(articles[0].message, /a oligopoly/i);

  const invented = sem.warnings
    .filter((w) => w.code === "INVENTED_ENTITY_NAME")
    .map((w) => w.message);
  assert.equal(invented.filter((m) => m.includes("Chronos")).length, 1);
  assert.equal(invented.filter((m) => m.includes("Echo")).length, 1);

  // Allowed actor name should NOT trigger warning
  const allowedCheck = structuredClone(clean);
  allowedCheck.implications.economic =
    "Frontier operators coordinated with Prometheus to distribute compute throughput efficiently across autonomous market participants.";
  const allowedSem = runSemanticValidation(
    allowedCheck as unknown as Record<string, unknown>,
    undefined,
    undefined,
    undefined,
    { parameters: params, allowedProperNouns: ["Prometheus"] }
  );
  assert.equal(
    allowedSem.warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME").length,
    0
  );

  // Explicitly quoted fictional world-building names and mid-sentence "The" should NOT trigger warnings
  const quotedCheck = structuredClone(clean);
  quotedCheck.narrative_arcs.catalyst =
    'Analysts tracked a new autonomous network dubbed “The Weaver,” alongside “Project Nightingale,” while regulators across the Sino-American Strategic Initiative coordinated safeguards.';
  const quotedSem = runSemanticValidation(
    quotedCheck as unknown as Record<string, unknown>,
    undefined,
    undefined,
    undefined,
    { parameters: params }
  );
  assert.equal(
    quotedSem.warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME").length,
    0
  );

  // Prompt includes entity discipline and tone consistency instructions
  const promptText = renderNarrativePrompt(
    "Sample context.",
    buildNarrativeVariationGuidance(params, "speculative", 411).guidanceText
  );
  assert.match(promptText, /Chronos/);
  assert.match(promptText, /tone/i);
});


test("quantities preserve decimals, percentages, duration units and small counts",async()=>{
 const {computeSectionSimilarity,computeWildcardSimilarity}=await import("../validationEngine.ts");
 for(const [a,b] of [["15%","85%"],["3 years","30 years"],["2 days","2 months"],["4","9"],["0.25","0.35"]]){
 const left="Regional compute output changes by "+a;
 const right="Regional compute output changes by "+b;
 assert.equal(computeSectionSimilarity(left,left),1);
 assert.ok(computeSectionSimilarity(left,right)<1);
 assert.ok(computeWildcardSimilarity([left],[right])<1);
 }
})
