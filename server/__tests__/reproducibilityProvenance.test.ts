import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildAnalysisSuite, getGitCommitManifest } from "../analysisEngine.ts";
import {
  resolveExperimentDefaults,
  runEvolutionPipeline,
} from "../evolutionEngine.ts";
import {
  runMultiAsiPipeline,
  scenarioToAsiInstance,
} from "../multiAsiEngine.ts";
import { resolveOllamaConfig, sanitizeLlmTemperature } from "../ollamaClient.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import { executeExperimentStateless } from "../pipelineStateless.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioRecord, SignalRecord } from "../types.ts";

function makeTestSignal(input: {
  title: string;
  content: string;
  source_name: string;
  signal_type?: string;
}): SignalRecord {
  return processRawSignal({
    title: input.title,
    content: input.content,
    source_name: input.source_name,
    signal_type: input.signal_type ?? "research_paper",
    publication_date: "2026-12-01",
  });
}

function makeTestScenario(seed: number, titleOverride?: string): ScenarioRecord {
  const params = generateSpeculativeParameters(seed);
  const payload = synthesizeScenarioPayload(
    params,
    `param-${seed}`,
    "speculative",
    seed
  );
  const title = titleOverride ?? payload.title;
  const now = new Date("2026-12-01T00:00:00.000Z").toISOString();
  return {
    id: `scenario-${seed}`,
    experiment_id: "exp-fixture",
    parameter_set_id: `ps-${seed}`,
    title,
    summary: payload.executive_summary,
    narrative: payload.narrative_arcs.catalyst,
    structured_data: params,
    assembled_data: {
      scenario: { ...payload, title },
      provenance: { random_seed: seed },
      correction_attempts: 0,
      validation: { passed: true },
    },
    generation_method: "speculative",
    model_name: "oasios-deterministic-template-v2",
    model_version: "deterministic-v2",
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

test("Ollama configuration is consolidated into config/ollama.json with no models.json divergence", () => {
  const root = process.cwd();
  assert.equal(
    fs.existsSync(path.join(root, "config", "models.json")),
    false,
    "config/models.json should be merged into config/ollama.json and removed"
  );
  const ollamaCfgPath = path.join(root, "config", "ollama.json");
  assert.equal(fs.existsSync(ollamaCfgPath), true);

  const raw = JSON.parse(fs.readFileSync(ollamaCfgPath, "utf-8")) as Record<
    string,
    unknown
  >;
  const resolved = resolveOllamaConfig();
  assert.equal(resolved.config_source, "config/ollama.json");
  assert.equal(resolved.pipeline_default_model, String(raw.model));
  assert.equal(resolved.config_default_model, String(raw.model));
  assert.equal(resolved.pipeline_default_model, "qwen2.5:3b");
});

test("config/experiments.json defaults (generations=10, population_size=20) wire into evolution pipeline", async () => {
  const defaults = resolveExperimentDefaults();
  assert.equal(defaults.default_generations, 10);
  assert.equal(defaults.default_population_size, 20);

  const p1 = makeTestScenario(101);
  const p2 = makeTestScenario(105);
  const res = await runEvolutionPipeline({
    experiment_name: "step06_defaults_test",
    parent_scenarios: [p1, p2],
    offspring_count: 2,
    random_seed: 707,
    use_ollama: false,
  });

  assert.equal(res.experiment.configuration.generations, 10);
  assert.equal(res.experiment.configuration.population_size, 20);
  assert.equal(res.generation_history.length, 10);
});

test("Forced Ollama failure records ollama_fallback_triggered=true and ollama_error in scenario provenance and validation record", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen2.5:3b",
              model: "qwen2.5:3b",
              digest: "sha256:deadbeef0123456789",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      return new Response("ollama runner crashed (out of memory)", { status: 503 });
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const out = await executeExperimentStateless({
      name: "step06_forced_ollama_failure",
      generation_method: "speculative",
      random_seed: 303,
      count: 1,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
    });

    assert.equal(out.scenarios.length, 1);
    const sc = out.scenarios[0];
    assert.equal(sc.model_name, "oasios-deterministic-template-v2");
    assert.equal(sc.model_version, "deterministic-v2");
    assert.equal(sc.assembled_data.provenance.ollama_requested, true);
    assert.equal(sc.assembled_data.provenance.ollama_fallback_triggered, true);
    const provErr = String(sc.assembled_data.provenance.ollama_error ?? "");
    assert.ok(provErr.includes("503"), `Expected HTTP 503 reason, got: ${provErr}`);

    assert.ok(out.validationRecords.length > 0);
    for (const vr of out.validationRecords) {
      assert.equal(vr.execution_metadata.ollama_fallback_triggered, true);
      assert.ok(
        String(vr.execution_metadata.ollama_error ?? "").includes("503"),
        "ValidationRecord execution_metadata must capture ollama_error"
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Successful Ollama generation records installed /api/tags digest as model_version instead of 'latest'", async () => {
  const expectedDigest =
    "sha256:7a3c9e10b2f4d8a61234567890abcdef11223344556677889900aabbccddeeff";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen2.5:3b",
              model: "qwen2.5:3b",
              digest: expectedDigest,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      const sample = synthesizeScenarioPayload(
        generateSpeculativeParameters(411),
        "digest-check",
        "speculative",
        411
      );
      return new Response(
        JSON.stringify({ response: JSON.stringify(sample) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const out = await executeExperimentStateless({
      name: "step06_digest_version_test",
      generation_method: "speculative",
      random_seed: 411,
      count: 1,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
    });

    const sc = out.scenarios[0];
    assert.equal(sc.model_name, "qwen2.5:3b");
    assert.equal(sc.model_version, expectedDigest);
    assert.equal(sc.assembled_data.provenance.ollama_fallback_triggered, false);
    assert.equal(sc.assembled_data.provenance.ollama_error, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Corpus snapshots freeze anchor signals across corpus changes and loadFromDisk preserves persisted signal revisions", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-step06-"));
  const storePath = path.join(tmpDir, "store.json");

  try {
    const store1 = new OasiosStore(storePath);
    const sigA = makeTestSignal({
      title: "Constitutional Oversight Scaling Benchmark",
      content: "Alignment verification and interpretability oversight improve corrigibility in frontier agents.",
      source_name: "alignment_forum",
    });
    const sigB = makeTestSignal({
      title: "International Compute Treaty and Chip Audit Protocol",
      content: "Multilateral treaty governance and semiconductor export controls stabilize frontier compute competition.",
      source_name: "arxiv",
    });
    const sigC = makeTestSignal({
      title: "Datacenter Power Interconnect Constraint Analysis",
      content: "Energy grid bottlenecks limit multi-gigawatt AI training cluster deployments.",
      source_name: "mit_tech_review",
    });
    const sigD = makeTestSignal({
      title: "Macroeconomic Cognitive Automation Productivity Study",
      content: "Empirical study measures AI productivity multiplier and cognitive labor displacement.",
      source_name: "import_ai",
    });
    for (const sig of [sigA, sigB, sigC, sigD]) {
      store1.signals.set(sig.id, sig);
    }

    const exp1 = store1.createExperiment({
      name: "step06_snapshot_exp1",
      generation_method: "evidence_based",
      random_seed: 501,
    });
    await store1.runExperiment(exp1.id, { count: 2, useOllama: false });
    const exp1ParamSets = [...store1.parameterSets.values()].filter(
      (p) => p.experiment_id === exp1.id
    );
    assert.equal(exp1ParamSets.length, 2);
    const exp1HashBefore = String(exp1ParamSets[0].generation_metadata.corpus_sha256);
    const exp1SnapshotsBefore = structuredClone(
      exp1ParamSets[0].generation_metadata.anchor_signal_snapshots as SignalRecord[]
    );
    assert.ok(exp1HashBefore.length === 64);
    assert.ok(Array.isArray(exp1SnapshotsBefore) && exp1SnapshotsBefore.length >= 1);

    // Mutate corpus: change sigA title/classification and add sigE
    const originalTitle = sigA.title;
    store1.signals.set(sigA.id, {
      ...sigA,
      title: "Mutated Title After Experiment 1",
      classification: "compute_and_hardware",
    });
    const sigE = makeTestSignal({
      title: "Deceptive Sandbagging Evaluation in Frontier Reasoning Models",
      content: "Red-teaming reveals deceptive alignment and specification gaming under evaluation.",
      source_name: "alignment_forum",
    });
    store1.signals.set(sigE.id, sigE);

    const exp2 = store1.createExperiment({
      name: "step06_snapshot_exp2",
      generation_method: "evidence_based",
      random_seed: 502,
    });
    await store1.runExperiment(exp2.id, { count: 2, useOllama: false });
    const exp2ParamSets = [...store1.parameterSets.values()].filter(
      (p) => p.experiment_id === exp2.id
    );
    const exp2Hash = String(exp2ParamSets[0].generation_metadata.corpus_sha256);
    assert.notEqual(exp2Hash, exp1HashBefore);

    // Experiment 1's frozen snapshot and corpus hash remain unaltered
    const exp1ParamAfter = store1.parameterSets.get(exp1ParamSets[0].id)!;
    assert.equal(exp1ParamAfter.generation_metadata.corpus_sha256, exp1HashBefore);
    const exp1SnapshotsAfter =
      exp1ParamAfter.generation_metadata.anchor_signal_snapshots as SignalRecord[];
    assert.deepEqual(exp1SnapshotsAfter, exp1SnapshotsBefore);
    const snappedA = exp1SnapshotsAfter.find((s) => s.id === sigA.id);
    if (snappedA) {
      assert.equal(snappedA.title, originalTitle);
    }

    // Verify loadFromDisk() does NOT overwrite persisted signal classifications in place
    const persistedJson = JSON.parse(fs.readFileSync(storePath, "utf-8")) as {
      signals: SignalRecord[];
    };
    const targetSig = persistedJson.signals.find((s) => s.id === sigA.id)!;
    targetSig.classification = "legacy_manual_classification";
    targetSig.relevance_score = 0.77;
    delete targetSig.original_classification;
    delete targetSig.original_relevance_score;
    delete targetSig.reprocess_revision;
    delete targetSig.classification_revisions;
    fs.writeFileSync(storePath, JSON.stringify(persistedJson, null, 2), "utf-8");

    const store2 = new OasiosStore(storePath);
    assert.equal(store2.loadFromDisk(), true);
    const loadedSig = store2.signals.get(sigA.id)!;
    assert.equal(loadedSig.classification, "legacy_manual_classification");
    assert.equal(loadedSig.relevance_score, 0.77);

    // Explicit versioned reprocessing creates a new revision and preserves original_classification
    const reprocessSummary = store2.reprocessSignalsVersioned("step06_unit_test");
    assert.ok(reprocessSummary.updated >= 1);
    const versionedSig = store2.signals.get(sigA.id)!;
    assert.equal(versionedSig.original_classification, "legacy_manual_classification");
    assert.equal(versionedSig.original_relevance_score, 0.77);
    assert.notEqual(versionedSig.classification, "legacy_manual_classification");
    assert.ok((versionedSig.reprocess_revision ?? 0) >= 1);
    assert.ok(
      Array.isArray(versionedSig.classification_revisions) &&
        versionedSig.classification_revisions.length >= 1
    );
    assert.equal(
      versionedSig.classification_revisions![0].previous_classification,
      "legacy_manual_classification"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Evolutionary lineage at generation >= 2 points to immediate (gen - 1) parents with root ancestors stored separately", async () => {
  const rootA = makeTestScenario(601, "Root Unipolar Trajectory");
  const rootB = makeTestScenario(609, "Root Treaty Commons Trajectory");
  const rootIds = new Set([rootA.id, rootB.id]);

  const evo = await runEvolutionPipeline({
    experiment_name: "step06_lineage_gen3",
    parent_scenarios: [rootA, rootB],
    generations: 3,
    population_size: 8,
    offspring_count: 4,
    breeding_mode: "crossover_and_mutation",
    crossover_strategy: "two_point_domain",
    random_seed: 888,
    use_ollama: false,
  });

  const nodeById = new Map(evo.lineage_nodes.map((n) => [n.candidate_id, n]));
  assert.equal(evo.scenarios.length, 4);

  for (let i = 0; i < evo.scenarios.length; i += 1) {
    const sc = evo.scenarios[i];
    const lin = evo.lineage[i];
    const ps = evo.parameterSets[i];

    assert.equal(lin.generation, 3);
    assert.ok(sc.parent_scenario_ids.length >= 1);
    assert.deepEqual(lin.parent_ids, sc.parent_scenario_ids);
    assert.deepEqual(
      ps.generation_metadata.parent_scenario_ids,
      sc.parent_scenario_ids
    );

    // Immediate parents must be generation 2, NOT Gen-0 roots
    for (const pid of sc.parent_scenario_ids) {
      assert.equal(
        rootIds.has(pid),
        false,
        `Gen-3 scenario parent_scenario_ids leaked Gen-0 root ${pid}`
      );
      const parentNode = nodeById.get(pid);
      assert.ok(parentNode, `Parent node ${pid} missing from lineage_nodes`);
      assert.equal(
        parentNode.generation,
        2,
        `Expected Gen-3 immediate parent to be Gen 2, got Gen ${parentNode.generation}`
      );

      // Walk Gen 2 -> Gen 1 -> Gen 0
      for (const gpId of parentNode.parent_ids) {
        const gpNode = nodeById.get(gpId);
        assert.ok(gpNode);
        assert.equal(gpNode.generation, 1);
        for (const ggpId of gpNode.parent_ids) {
          assert.equal(rootIds.has(ggpId), true);
        }
      }
    }

    // Root ancestors preserved separately
    assert.ok(lin.root_ancestor_ids.length >= 1);
    for (const rId of lin.root_ancestor_ids) {
      assert.equal(rootIds.has(rId), true);
    }
    assert.deepEqual(
      sc.assembled_data.provenance.root_ancestor_ids,
      lin.root_ancestor_ids
    );
    assert.deepEqual(
      ps.generation_metadata.root_ancestor_ids,
      lin.root_ancestor_ids
    );
  }
});

test("Multi-ASI synthesis and scenarioToAsiInstance are strictly invariant to source_scenario_ids order", async () => {
  const scA = makeTestScenario(701, "Alpha Sovereign Compute Hegemony");
  const scB = makeTestScenario(702, "Beta Multilateral Oversight Mesh");
  const scC = makeTestScenario(703, "Gamma Open Collective Breakout");

  // scenarioToAsiInstance must not depend on index parameter
  assert.deepEqual(scenarioToAsiInstance(scA, 0), scenarioToAsiInstance(scA, 5));
  assert.deepEqual(scenarioToAsiInstance(scB, 1), scenarioToAsiInstance(scB, 3));

  const forward = await runMultiAsiPipeline({
    experiment_name: "order_test",
    source_scenarios: [scA, scB, scC],
    random_seed: 450,
    use_ollama: false,
  });

  const reversed = await runMultiAsiPipeline({
    experiment_name: "order_test",
    source_scenarios: [scC, scA, scB],
    random_seed: 450,
    use_ollama: false,
  });

  assert.deepEqual(reversed.composition, forward.composition);
  assert.deepEqual(
    reversed.scenarios[0].structured_data,
    forward.scenarios[0].structured_data
  );
  assert.deepEqual(
    reversed.scenarios[0].assembled_data.scenario,
    forward.scenarios[0].assembled_data.scenario
  );
});

test("Report provenance git manifest explicitly flags untracked working trees", () => {
  const manifest = getGitCommitManifest(true);
  if (!manifest.git_tracked) {
    assert.equal(manifest.git_commit, "snapshot-untracked");
    assert.equal(manifest.git_dirty, true);
    assert.ok(
      typeof manifest.git_warning === "string" &&
        manifest.git_warning.includes("UNTRACKED SNAPSHOT"),
      "Untracked snapshot must emit an explicit warning"
    );
  } else {
    assert.ok(manifest.git_commit.length >= 4);
  }
});

test("Custom LLM temperature propagates to Ollama across pipelines, clamps safely, records null on fallback, and surfaces in report provenance", async () => {
  assert.equal(sanitizeLlmTemperature(-0.4, 0.7), 0);
  assert.equal(sanitizeLlmTemperature(4.2, 0.7), 2);
  assert.equal(sanitizeLlmTemperature(undefined, 0.7), 0.7);
  assert.equal(sanitizeLlmTemperature(0.35, 0.7), 0.35);

  const capturedTemps: number[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen2.5:3b",
              model: "qwen2.5:3b",
              digest: "sha256:temptestdigest0001",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      const parsedBody = JSON.parse(String(init?.body ?? "{}")) as {
        options?: { temperature?: number };
      };
      if (typeof parsedBody.options?.temperature === "number") {
        capturedTemps.push(parsedBody.options.temperature);
      }
      const sample = synthesizeScenarioPayload(
        generateSpeculativeParameters(515),
        "temp-test",
        "speculative",
        515
      );
      return new Response(
        JSON.stringify({ response: JSON.stringify(sample) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const statelessOut = await executeExperimentStateless({
      name: "llm_temp_speculative",
      generation_method: "speculative",
      random_seed: 515,
      count: 1,
      signals: [],
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 0.25,
    });
    assert.equal(statelessOut.scenarios[0].assembled_data.provenance.llm_temperature, 0.25);

    const p1 = makeTestScenario(611);
    const p2 = makeTestScenario(617);
    const evoOut = await runEvolutionPipeline({
      experiment_name: "llm_temp_evo",
      parent_scenarios: [p1, p2],
      generations: 2,
      population_size: 6,
      offspring_count: 1,
      random_seed: 625,
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 1.1,
    });
    assert.equal(evoOut.scenarios[0].assembled_data.provenance.llm_temperature, 1.1);

    const multiOut = await runMultiAsiPipeline({
      experiment_name: "llm_temp_multi",
      source_scenarios: [p1, p2],
      random_seed: 635,
      use_ollama: true,
      model: "qwen2.5:3b",
      temperature: 0.4,
    });
    assert.equal(multiOut.scenarios[0].assembled_data.provenance.llm_temperature, 0.4);

    assert.deepEqual(capturedTemps, [0.25, 1.1, 0.4]);

    // Deterministic run must record null llm_temperature
    const detOut = await executeExperimentStateless({
      name: "llm_temp_deterministic",
      generation_method: "speculative",
      random_seed: 525,
      count: 1,
      signals: [],
      use_ollama: false,
      temperature: 1.2,
    });
    assert.equal(detOut.scenarios[0].assembled_data.provenance.llm_temperature, null);

    // Analysis provenance includes observed temperatures on LLM models
    const suite = buildAnalysisSuite({
      experiments: [statelessOut.experiment, evoOut.experiment, multiOut.experiment, detOut.experiment],
      scenarios: [
        statelessOut.scenarios[0],
        evoOut.scenarios[0],
        multiOut.scenarios[0],
        detOut.scenarios[0],
      ],
      signals: [],
      parameterSetSignals: [],
      scenarioSignals: [],
      validationResults: [
        ...statelessOut.validationRecords,
        ...evoOut.validationRecords,
        ...multiOut.validationRecords,
        ...detOut.validationRecords,
      ],
      calibrationReports: [],
    });
    const qwenObserved = suite.provenance.observed_models.find((m) => m.model === "qwen2.5:3b");
    assert.ok(qwenObserved);
    assert.deepEqual(qwenObserved.temperatures, [0.25, 0.4, 1.1]);
    assert.ok(suite.provenance.llm_runtime.observed_summary.includes("T=0.25/0.4/1.1"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
