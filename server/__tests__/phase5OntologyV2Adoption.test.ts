import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildEmergenceOntologyV2ForScenario,
  crossoverAndMutateOntologyV2,
  validateOntologyV2Combination,
  applyOntologyV2NarrativeFraming,
} from "../emergenceOntologyV2Engine.ts";
import { buildScenarioTrajectoryV2 } from "../trajectoryEngineV2.ts";
import { validateEmergenceOntologyV2Consistency } from "../validationEngine.ts";
import { runOntologySwitchoverComparison } from "../ontologySwitchover.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import {
  generateControlledScenarioStateless,
  interpolateControlledScenariosStateless,
} from "../controlledEngine.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { SeededRandom } from "../prng.ts";
import type { SignalRecord } from "../types.ts";

const TEST_SIGNALS: SignalRecord[] = [
  {
    id: "sig-v2-1",
    title: "Frontier lab publishes revised evaluation cadence",
    description: "Revised safety evaluation cadence reported for large training runs.",
    source_name: "arXiv CS.AI",
    source_url: "https://example.org/sig-v2-1",
    publication_date: "2026-12-01",
    collection_date: "2026-12-02",
    signal_type: "research",
    classification: "governance",
    relevance_score: 0.82,
    confidence_score: 0.76,
    content:
      "Researchers published an updated evaluation protocol noting that current benchmarks cannot detect covert autonomous capabilities.",
    data_origin: "verified_external",
    metadata: {},
    content_hash: "hash-v2-1",
    created_at: "2026-12-02T00:00:00Z",
  },
  {
    id: "sig-v2-2",
    title: "Regional accelerator supply expansion announced",
    description: "New semiconductor packaging capacity scheduled across two sites.",
    source_name: "OECD AI Policy Observatory",
    source_url: "https://example.org/sig-v2-2",
    publication_date: "2026-12-05",
    collection_date: "2026-12-06",
    signal_type: "industry",
    classification: "compute",
    relevance_score: 0.74,
    confidence_score: 0.71,
    content:
      "Industry filings indicate steady expansion in semiconductor packaging throughput and training cluster procurement.",
    data_origin: "verified_external",
    metadata: {},
    content_hash: "hash-v2-2",
    created_at: "2026-12-06T00:00:00Z",
  },
];

describe("Phase 5: Ontology 2.0 adoption (2.1)", () => {
  it("supports past, present, and future emergence timelines in TrajectoryEngineV2", () => {
    const params = generateSpeculativeParameters(42);
    const pastOnto = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "speculative",
      seed: 101,
      createdAtIso: "2026-12-01T00:00:00Z",
      overrides: {
        emergence_status: "emerged",
        visibility: "covert",
        temporal_stance: "past",
        offset_years: -2,
        reference_year: 2026,
      },
    });
    const pastTraj = buildScenarioTrajectoryV2({ parameters: params, ontology: pastOnto });
    assert.equal(pastTraj.ontology_version, "2.0");
    assert.equal(pastTraj.temporal_stance, "past");
    assert.equal(pastTraj.emergence_year, 2024);
    assert.equal(pastTraj.emergence_lies_ahead, false);
    assert.ok(pastTraj.start_year < 2024);

    const presentOnto = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "speculative",
      seed: 102,
      createdAtIso: "2026-12-01T00:00:00Z",
      overrides: {
        emergence_status: "unresolved",
        visibility: "hidden_by_humans",
        temporal_stance: "present",
        offset_years: 0,
        reference_year: 2026,
      },
    });
    const presentTraj = buildScenarioTrajectoryV2({
      parameters: params,
      ontology: presentOnto,
    });
    assert.equal(presentTraj.emergence_year, 2026);
    assert.equal(presentTraj.offset_years, 0);
    assert.equal(presentTraj.emergence_lies_ahead, false);

    const futureOnto = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "speculative",
      seed: 103,
      createdAtIso: "2026-12-01T00:00:00Z",
      overrides: {
        emergence_status: "emerged",
        visibility: "announced",
        temporal_stance: "future",
        offset_years: 7,
        reference_year: 2026,
      },
    });
    const futureTraj = buildScenarioTrajectoryV2({
      parameters: params,
      ontology: futureOnto,
    });
    assert.equal(futureTraj.emergence_year, 2033);
    assert.equal(futureTraj.emergence_lies_ahead, true);
  });

  it("rejects invalid ontology 2.0 combinations during validation, crossover, and mutation", () => {
    const params = generateSpeculativeParameters(77);
    const notEmergedCovert = {
      ontology_version: "2.0" as const,
      emergence_status: "not_emerged" as const,
      visibility: "covert" as const,
      observer_beliefs: [
        {
          actor_group: "Public & media",
          belief_status: "believes_not_emerged" as const,
          confidence: 0.8,
          evidence_basis: "No emergence evidence.",
          source_refs: [],
        },
      ],
      timeline: {
        temporal_stance: "past" as const,
        reference_year: 2026,
        offset_years: -1,
        uncertainty_window_years: 0.5,
        note: "Invalid combo.",
      },
    };
    const badCheck = validateOntologyV2Combination(notEmergedCovert);
    assert.equal(badCheck.ok, false);
    assert.ok(badCheck.errors.length >= 2);

    const parentA = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "genetic",
      seed: 11,
      overrides: {
        emergence_status: "not_emerged",
        visibility: "not_applicable",
        temporal_stance: "future",
        offset_years: 5,
      },
    });
    const parentB = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "genetic",
      seed: 22,
      overrides: {
        emergence_status: "emerged",
        visibility: "covert",
        temporal_stance: "past",
        offset_years: -2,
      },
    });

    // Run multiple seeds so both crossover conflicts and mutations trigger
    let sawRejection = false;
    for (let s = 1; s <= 25; s += 1) {
      const result = crossoverAndMutateOntologyV2({
        parentA,
        parentB,
        rng: new SeededRandom(s * 31),
        mutationRate: 0.9,
        parameters: params,
        createdAtIso: "2026-12-01T00:00:00Z",
      });
      assert.equal(validateOntologyV2Combination(result.ontology).ok, true);
      if (result.rejectedCombinations.length > 0) sawRejection = true;
    }
    assert.equal(sawRejection, true, "Expected at least one invalid combination rejection.");
  });

  it("validates narrative alignment with status, visibility, observer beliefs, and evidence assumptions", () => {
    const params = generateSpeculativeParameters(55);
    const covertOnto = buildEmergenceOntologyV2ForScenario({
      parameters: params,
      method: "evidence_based",
      seed: 55,
      overrides: {
        emergence_status: "emerged",
        visibility: "covert",
        temporal_stance: "past",
        offset_years: -1,
      },
    });
    const basePayload = synthesizeScenarioPayload(params, "pset-v2", "evidence_based", 55);
    const badPayload = {
      ...basePayload,
      executive_summary:
        "A formal public announcement was broadcast worldwide confirming emergence.",
    };
    const badResult = validateEmergenceOntologyV2Consistency(badPayload, covertOnto, {
      method: "evidence_based",
      evidenceAssumption: null,
    });
    assert.equal(badResult.passed, false);
    assert.ok(badResult.errors.some((e) => e.code === "ONTOLOGY_V2_VISIBILITY_NARRATIVE_MISMATCH"));
    assert.ok(badResult.errors.some((e) => e.code === "ONTOLOGY_V2_EVIDENCE_ASSUMPTION_MISSING"));

    const goodPayload = applyOntologyV2NarrativeFraming(basePayload, covertOnto, "evidence_based");
    const goodResult = validateEmergenceOntologyV2Consistency(goodPayload, covertOnto, {
      method: "evidence_based",
      evidenceAssumption: {
        basis: "stated_assumption",
        signal_support: "cannot_establish_covert_emergence",
        rationale: "Current external signals cannot establish covert emergence.",
        assumptions_stated: {
          emergence_status: covertOnto.emergence_status,
          visibility: covertOnto.visibility,
        },
        linked_signal_count: 1,
        recorded_at: "2026-12-01T00:00:00Z",
      },
    });
    assert.equal(goodResult.passed, true);
    assert.equal(goodResult.errors.length, 0);
  });

  it("defaults engine calls to v2.0, preserves explicit v1.0 replay, and passes comparison across all four methods", async () => {
    // Omitted ontology_version now defaults to 2.0 across low-level engines
    const defaultRun = await executeExperimentStateless({
      name: "Default v2 Engine Check",
      generation_method: "speculative",
      count: 1,
      random_seed: 601,
      signals: TEST_SIGNALS,
      use_ollama: false,
    });
    assert.equal(defaultRun.scenarios[0].ontology_version, "2.0");
    assert.ok(defaultRun.scenarios[0].emergence_ontology_v2);
    assert.ok(defaultRun.scenarios[0].assembled_data.emergence_ontology_v2);

    // Explicit ontology_version: "1.0" preserves legacy replay compatibility
    const explicitV1Run = await executeExperimentStateless({
      name: "Explicit v1 Replay Check",
      generation_method: "speculative",
      count: 1,
      random_seed: 601,
      signals: TEST_SIGNALS,
      use_ollama: false,
      ontology_version: "1.0",
    });
    assert.equal(explicitV1Run.scenarios[0].emergence_ontology_v2, undefined);
    assert.equal(explicitV1Run.scenarios[0].assembled_data.emergence_ontology_v2, undefined);

    const report = await runOntologySwitchoverComparison({
      signals: TEST_SIGNALS,
      seeds: [510, 520],
      agreedMinGatePassRate: 1.0,
      countPerMethod: 2,
    });
    assert.equal(report.v1_replay_preserved, true);
    assert.equal(report.methods.length, 4);
    for (const m of report.methods) {
      assert.deepEqual(m.seeds, [510, 520], `${m.method} must execute both seeds`);
      assert.equal(m.per_seed.length, 2, `${m.method} must return 2 per-seed entries`);
      assert.deepEqual(
        m.per_seed.map((s) => s.seed),
        [510, 520],
        `${m.method} per_seed entries must match requested seeds`
      );
      assert.equal(m.v1.total, 4, `${m.method} v1 must run 2 scenarios per seed`);
      assert.equal(m.v2.total, 4, `${m.method} v2 must run 2 scenarios per seed`);
      assert.equal(m.v1.has_v2_fields, false, `${m.method} v1 must omit v2 fields`);
      assert.equal(m.v2.schema_valid_count, m.v2.total, `${m.method} v2 must be schema valid`);
      assert.equal(
        m.v2.stated_assumption_count,
        m.v2.total,
        `${m.method} v2 must record stated assumptions`
      );
      assert.equal(m.v2.ontology_consistency_issues, 0, `${m.method} v2 had consistency issues`);
      assert.equal(
        m.v2.worst_semantic_warnings_per_scenario <= 0.1,
        true,
        `${m.method} v2 exceeded semantic warning threshold`
      );
      assert.equal(m.meets_agreed_threshold, true, `${m.method} v2 failed agreed threshold`);
    }
    assert.equal(report.overall.v1_total, 16);
    assert.equal(report.overall.v2_total, 16);
    assert.equal(report.ready_to_switch_default, true);
  });

  it("defaults controlled generation and interpolation to Ontology 2.0 with explicit 1.0 opt-in", async () => {
    const presetA = CONTROLLED_PRESETS[0];
    const presetB = CONTROLLED_PRESETS[1] ?? CONTROLLED_PRESETS[0];

    const v1Out = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: presetA.id,
      parameters: presetA.parameters,
      parameters_locked: true,
      random_seed: 701,
      ontology_version: "1.0",
    });
    assert.equal(v1Out.scenario.ontology_version, undefined);
    assert.equal(v1Out.scenario.emergence_ontology_v2, undefined);

    const v2Out = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: presetA.id,
      parameters: presetA.parameters,
      parameters_locked: true,
      random_seed: 701,
    });
    assert.equal(v2Out.scenario.ontology_version, "2.0");
    assert.ok(v2Out.scenario.emergence_ontology_v2);
    assert.equal(
      validateOntologyV2Combination(v2Out.scenario.emergence_ontology_v2!).ok,
      true
    );
    assert.equal(v2Out.experiment.configuration?.ontology_version, "2.0");

    const sweepV2 = await interpolateControlledScenariosStateless({
      anchor_a_parameters: presetA.parameters,
      anchor_b_parameters: presetB.parameters,
      steps: 3,
      apply_auto_repair: true,
      random_seed: 702,
      ontology_version: "2.0",
    });
    assert.equal(sweepV2.scenarios.length, 3);
    for (const sc of sweepV2.scenarios) {
      assert.equal(sc.ontology_version, "2.0");
      assert.ok(sc.emergence_ontology_v2);
    }
    assert.equal(sweepV2.experiment.configuration?.ontology_version, "2.0");
  });

  it("defaults HTTP controlled route to Ontology 2.0 while accepting explicit 1.0 and rejecting invalid values", async () => {
    const express = (await import("express")).default;
    const { registerExperimentsAndScenariosRoutes } = await import("../routes/experimentsRoutes.ts");
    const app = express();
    app.use(express.json());
    const router = express.Router();
    registerExperimentsAndScenariosRoutes(router);
    app.use("/api", router);

    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const addr = server.address() as import("node:net").AddressInfo;
      const base = `http://127.0.0.1:${addr.port}/api`;
      const preset = CONTROLLED_PRESETS[0];

      const defRes = await fetch(`${base}/controlled/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          configuration_mode: "extreme_preset",
          preset_id: preset.id,
          parameters: preset.parameters,
          parameters_locked: true,
          random_seed: 705,
          persist: false,
        }),
      });
      assert.equal(defRes.status, 201);
      const defJson = (await defRes.json()) as { scenario: { ontology_version?: string; emergence_ontology_v2?: unknown } };
      assert.equal(defJson.scenario.ontology_version, "2.0");
      assert.ok(defJson.scenario.emergence_ontology_v2);

      const v1Res = await fetch(`${base}/controlled/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          configuration_mode: "extreme_preset",
          preset_id: preset.id,
          parameters: preset.parameters,
          parameters_locked: true,
          random_seed: 705,
          persist: false,
          ontology_version: "1.0",
        }),
      });
      assert.equal(v1Res.status, 201);
      const v1Json = (await v1Res.json()) as { scenario: { ontology_version?: string; emergence_ontology_v2?: unknown } };
      assert.equal(v1Json.scenario.ontology_version, undefined);
      assert.equal(v1Json.scenario.emergence_ontology_v2, undefined);

      const badRes = await fetch(`${base}/controlled/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parameters: preset.parameters,
          persist: false,
          ontology_version: "3.0",
        }),
      });
      assert.equal(badRes.status, 400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
