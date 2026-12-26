import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOasiosApp } from "../../server.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import { validateParameterSchema, validateScenarioSchema } from "../parameterRules.ts";
import { buildReportDataPayload, executeExperimentStateless } from "../pipelineStateless.ts";
import { OasiosStore } from "../store.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
  ensureScenarioTemporalAndUncertainty,
} from "../trajectoryEngine.ts";
import type { ScenarioRecord } from "../types.ts";
import { buildStructuredWildcards } from "../wildcardEngine.ts";

function makeTempStore(name: string): { store: OasiosStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `oasios-traj-${name}-`));
  const s = new OasiosStore(path.join(dir, "store.json"));
  s.ensureSeeded();
  return {
    store: s,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("Uncertainty Quantification separates empirical evidence from speculative priors across bounds", async () => {
  const tmp = makeTempStore("uq-compare");
  try {
    const specExp = tmp.store.createExperiment({
      name: "Speculative UQ Test",
      generation_method: "speculative",
      random_seed: 1201,
    });
    const evExp = tmp.store.createExperiment({
      name: "Evidence UQ Test",
      generation_method: "evidence_based",
      random_seed: 1201,
    });

    tmp.store.ingestSignal({
      title: "Frontier AI Capability Acceleration Doubles Reasoning Benchmarks",
      content: "Rapid breakthrough in frontier AI scaling and autonomous agent velocity sharply accelerates capability growth and recursive coding deployment.",
      source_name: "openai_news",
      source_url: "https://example.org/uq-test-signal-1",
      signal_type: "article",
      publication_date: "2026-11-20",
    });
    tmp.store.ingestSignal({
      title: "Alignment Oversight Audits Lag Behind Rapid Frontier Deployment",
      content: "Mechanistic interpretability and deceptive alignment testing reveal critical oversight gaps as frontier AI capability races ahead of safety governance.",
      source_name: "alignment_forum",
      source_url: "https://example.org/uq-test-signal-2",
      signal_type: "article",
      publication_date: "2026-11-21",
    });
    tmp.store.ingestSignal({
      title: "International Compute Treaty Expands Chip Export Controls and Licensing",
      content: "Multilateral treaty tightens semiconductor export controls, compute metering enforcement, and sovereign AI licensing across major powers.",
      source_name: "mit_tech_review",
      source_url: "https://example.org/uq-test-signal-3",
      signal_type: "article",
      publication_date: "2026-11-22",
    });
    tmp.store.ingestSignal({
      title: "Gigawatt Data Center Expansion Strains Electrical Grid and Energy Supply",
      content: "Massive GPU cluster buildouts trigger utility power bottlenecks and accelerating enterprise AI productivity adoption.",
      source_name: "nvidia_blog",
      source_url: "https://example.org/uq-test-signal-4",
      signal_type: "article",
      publication_date: "2026-11-23",
    });

    const specOut = await tmp.store.runExperiment(specExp.id, { count: 1, useOllama: false });
    const evOut = await tmp.store.runExperiment(evExp.id, { count: 1, useOllama: false });

    const specUq = specOut.scenarios[0].assembled_data.uncertainty_quantification;
    const evUq = evOut.scenarios[0].assembled_data.uncertainty_quantification;
    assert.ok(specUq);
    assert.ok(evUq);

    assert.equal(specUq.epistemic_regime, "speculative_prior");
    assert.equal(evUq.epistemic_regime, "evidence_anchored");
    assert.equal(specUq.empirical_coverage_ratio, 0);
    assert.ok(
      evUq.empirical_coverage_ratio > specUq.empirical_coverage_ratio,
      `Expected evidence empirical coverage (${evUq.empirical_coverage_ratio}) > speculative (${specUq.empirical_coverage_ratio})`
    );
    assert.ok(evUq.epistemic_breakdown.empirical_signal > 0);

    for (const uq of [specUq, evUq]) {
      assert.equal(uq.entries.length, 16);
      for (const entry of uq.entries) {
        assert.ok(
          entry.lower_bound <= entry.point_estimate &&
            entry.point_estimate <= entry.upper_bound,
          `Invalid interval for ${entry.field}: [${entry.lower_bound}, ${entry.point_estimate}, ${entry.upper_bound}]`
        );
        assert.ok(entry.confidence_score >= 0 && entry.confidence_score <= 1);
      }
    }
  } finally {
    tmp.cleanup();
  }
});

test("ScenarioTrajectory captures regime dynamics, alignment lag, bands, inflection events, and causal links", () => {
  const baseParams = generateSpeculativeParameters(777, true);
  const fastParams = structuredClone(baseParams);
  fastParams.ai_capability_progression.pace = "discontinuous";
  fastParams.ai_capability_progression.horizon_years = 8;
  fastParams.ai_capability_progression.recursive_self_improvement_rate = 0.88;
  fastParams.asi_emergence.takeoff_speed = "acute_days";
  fastParams.alignment_and_control.alignment_maturity = 0.35;
  fastParams.alignment_and_control.deception_risk = 0.68;
  fastParams.geopolitical_competition.race_intensity = 0.85;

  const slowParams = structuredClone(baseParams);
  slowParams.ai_capability_progression.pace = "gradual";
  slowParams.ai_capability_progression.horizon_years = 28;
  slowParams.ai_capability_progression.recursive_self_improvement_rate = 0.25;
  slowParams.asi_emergence.takeoff_speed = "soft_multi_decade";
  slowParams.alignment_and_control.alignment_maturity = 0.82;
  slowParams.alignment_and_control.corrigibility = "verified_corrigible";
  slowParams.alignment_and_control.deception_risk = 0.22;
  slowParams.geopolitical_competition.race_intensity = 0.28;

  const fastUq = buildUncertaintyQuantification({
    parameters: fastParams,
    method: "speculative",
  });
  const slowUq = buildUncertaintyQuantification({
    parameters: slowParams,
    method: "speculative",
  });

  const fastTraj = buildScenarioTrajectory({
    parameters: fastParams,
    uncertainty: fastUq,
    createdAtIso: "2026-06-01T00:00:00.000Z",
  });
  const slowTraj = buildScenarioTrajectory({
    parameters: slowParams,
    uncertainty: slowUq,
    createdAtIso: "2026-06-01T00:00:00.000Z",
  });

  assert.equal(fastTraj.transition_regime, "discontinuous_jump");
  assert.equal(slowTraj.transition_regime, "s_curve_diffusion");
  assert.equal(fastTraj.start_year, 2026);
  assert.equal(fastTraj.end_year, 2034);
  assert.equal(slowTraj.end_year, 2054);

  assert.ok(fastTraj.max_alignment_lag > slowTraj.max_alignment_lag);
  assert.ok(fastTraj.peak_flashpoint_risk > slowTraj.peak_flashpoint_risk);
  assert.equal(fastTraj.phases.length, 5);
  assert.ok(fastTraj.inflection_events.length >= 4);
  assert.ok(fastTraj.causal_links.length >= 4);

  for (const pt of fastTraj.phases) {
    for (const key of [
      "ai_capability_index",
      "alignment_maturity",
      "governance_enforcement",
      "flashpoint_risk",
      "human_agency",
    ] as const) {
      const m = pt[key];
      assert.ok(m.low <= m.value && m.value <= m.high);
    }
  }
});

test("All four pipelines attach trajectory + UQ and stateless/HTTP endpoints backfill legacy scenarios", async () => {
  const tmp = makeTempStore("all-methods");
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-traj-http-"));

  try {
    const signals = [...tmp.store.signals.values()];
    const specRes = await executeExperimentStateless({
      generation_method: "speculative",
      count: 1,
      random_seed: 310,
      signals,
      use_ollama: false,
    });
    const evRes = await executeExperimentStateless({
      generation_method: "evidence_based",
      count: 1,
      random_seed: 311,
      signals,
      use_ollama: false,
    });
    const multiRes = await executeExperimentStateless({
      generation_method: "multi_asi",
      count: 1,
      random_seed: 312,
      signals,
      use_ollama: false,
    });
    const genRes = await executeExperimentStateless({
      generation_method: "genetic",
      count: 2,
      generations: 2,
      population_size: 4,
      random_seed: 313,
      signals,
      parent_scenarios: [specRes.scenarios[0], evRes.scenarios[0]],
      use_ollama: false,
    });

    for (const sc of [
      specRes.scenarios[0],
      evRes.scenarios[0],
      multiRes.scenarios[0],
      genRes.scenarios[0],
    ]) {
      assert.ok(sc.assembled_data.uncertainty_quantification);
      assert.ok(sc.assembled_data.trajectory);
      assert.ok((sc.assembled_data.structured_wildcards?.length ?? 0) >= 1);
    }
    assert.equal(
      genRes.scenarios[0].assembled_data.uncertainty_quantification?.epistemic_regime,
      "evolutionary_hybrid"
    );
    assert.equal(
      multiRes.scenarios[0].assembled_data.uncertainty_quantification?.epistemic_regime,
      "multi_asi_composed"
    );

    // Strip UQ + Trajectory to simulate a legacy Firestore record
    const legacyScenario = JSON.parse(JSON.stringify(specRes.scenarios[0])) as ScenarioRecord;
    delete legacyScenario.assembled_data.trajectory;
    delete legacyScenario.assembled_data.uncertainty_quantification;
    delete legacyScenario.assembled_data.structured_wildcards;

    const backfilled = ensureScenarioTemporalAndUncertainty(legacyScenario);
    assert.ok(backfilled.assembled_data.trajectory);
    assert.ok(backfilled.assembled_data.uncertainty_quantification);
    assert.ok((backfilled.assembled_data.structured_wildcards?.length ?? 0) >= 1);

    const app = createOasiosApp({ isProd: true, distDir: tmpDist });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const base = `http://127.0.0.1:${addr.port}`;

      const listRes = await fetch(`${base}/api/scenarios`);
      const listJson = (await listRes.json()) as { scenarios: ScenarioRecord[] };
      const firstId = listJson.scenarios[0].id;

      const detailRes = await fetch(`${base}/api/scenarios/${firstId}`);
      assert.equal(detailRes.status, 200);
      const detailJson = (await detailRes.json()) as { scenario: ScenarioRecord };
      assert.ok(detailJson.scenario.assembled_data.trajectory);
      assert.ok(detailJson.scenario.assembled_data.uncertainty_quantification);
      assert.ok((detailJson.scenario.assembled_data.structured_wildcards?.length ?? 0) >= 1);

      const postRes = await fetch(`${base}/api/pipeline/scenario-trajectory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: legacyScenario }),
      });
      assert.equal(postRes.status, 200);
      const postJson = (await postRes.json()) as {
        trajectory: unknown;
        uncertainty_quantification: unknown;
        structured_wildcards: unknown[];
      };
      assert.ok(postJson.trajectory);
      assert.ok(postJson.uncertainty_quantification);
      assert.ok(Array.isArray(postJson.structured_wildcards) && postJson.structured_wildcards.length >= 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    tmp.cleanup();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});

test("Structured wildcards drive valid counterfactual branching (store + HTTP + report summary)", async () => {
  const tmp = makeTempStore("wildcard-branch");
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-wc-http-"));

  try {
    const parentExp = tmp.store.createExperiment({
      name: "Wildcard Source",
      generation_method: "speculative",
      random_seed: 912,
    });
    const runOut = await tmp.store.runExperiment(parentExp.id, { count: 1, useOllama: false });
    const parent = runOut.scenarios[0];

    const shocks =
      parent.assembled_data.structured_wildcards ??
      buildStructuredWildcards(
        parent.structured_data,
        parent.assembled_data.scenario.wildcards,
        parent.random_seed
      );
    assert.ok(shocks.length >= 1);
    assert.ok(shocks[0].deltas.length >= 1);

    const branched = await tmp.store.branchScenarioFromWildcard(parent.id, {
      wildcard_id: shocks[0].id,
      wildcard_index: 0,
    });
    assert.equal(branched.scenario.status, "validated");
    assert.deepEqual(branched.scenario.parent_scenario_ids, [parent.id]);
    assert.equal(validateParameterSchema(branched.scenario.structured_data).valid, true);
    assert.equal(
      validateScenarioSchema(branched.scenario.assembled_data.scenario).valid,
      true
    );
    assert.ok(branched.scenario.assembled_data.trajectory);
    assert.ok(branched.scenario.assembled_data.uncertainty_quantification);

    // Report payload aggregates trajectory + UQ stats across all scenarios
    const reportPayload = buildReportDataPayload({
      experiments: [...tmp.store.experiments.values()],
      parameterSetsCount: tmp.store.parameterSets.size,
      scenarios: [...tmp.store.scenarios.values()],
      signals: [...tmp.store.signals.values()],
      validationResults: tmp.store.validationResults,
      scenarioSignals: tmp.store.scenarioSignals,
      parameterSetSignals: tmp.store.parameterSetSignals,
      calibrationReports: [],
    });
    assert.ok(reportPayload.trajectory_uncertainty_summary);
    assert.equal(
      reportPayload.trajectory_uncertainty_summary.scenarios_covered,
      tmp.store.scenarios.size
    );
    assert.ok(reportPayload.trajectory_uncertainty_summary.by_method.length >= 1);

    // HTTP stateless branching endpoint
    const app = createOasiosApp({ isProd: true, distDir: tmpDist });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const base = `http://127.0.0.1:${addr.port}`;

      const res = await fetch(`${base}/api/pipeline/branch-wildcard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parent_scenario: parent,
          wildcard_id: shocks[0].id,
          wildcard_index: 0,
        }),
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as {
        scenarios: ScenarioRecord[];
        shock: { id: string };
      };
      assert.equal(body.shock.id, shocks[0].id);
      assert.equal(body.scenarios.length, 1);
      assert.deepEqual(body.scenarios[0].parent_scenario_ids, [parent.id]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    tmp.cleanup();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
