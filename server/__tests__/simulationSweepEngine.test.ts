import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBaseParameters } from "../parameterEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import {
  MAX_SAVED_SWEEP_SUMMARIES,
  SIMULATION_ENGINE_VERSION,
  SWEEP_CATEGORICAL_PARAMS,
  SWEEP_NUMERIC_PARAMS,
  computeDistributionStats,
  getLatestSimulationLabSummary,
  runSimulationSweep,
  scanParameterInteractionHeatmap,
} from "../simulationSweepEngine.ts";
import { OasiosStore } from "../store.ts";
import type { ScenarioRecord } from "../types.ts";

test("runSimulationSweep discovers valid Gower k-medoids attractor basins covering the entire sample", () => {
  const res = runSimulationSweep({
    source_mode: "synthetic",
    sample_size: 40,
    morris_trajectories: 6,
    seed: 2026,
    replicates: 1,
    heatmap_resolution: 5,
    include_method_comparison: false,
  });

  assert.equal(res.config.sample_size, 40);
  assert.ok(res.attractors.selected_k >= 2 && res.attractors.selected_k <= 6);
  assert.equal(res.attractors.basins.length, res.attractors.selected_k);
  const totalAssigned = res.attractors.basins.reduce((acc, b) => acc + b.size, 0);
  assert.equal(totalAssigned, 40);
  assert.ok(res.attractors.silhouette_score >= -1 && res.attractors.silhouette_score <= 1);
  assert.ok(res.attractors.mean_pairwise_gower >= 0 && res.attractors.mean_pairwise_gower <= 1);
  for (const b of res.attractors.basins) {
    assert.ok(b.medoid_id.length > 0);
    assert.ok(b.dominant_transition_regime.length > 0);
    assert.ok(b.dominant_emergence_mode.length > 0);
  }
});

test("30D Morris sensitivity ranks all 16 numeric and 14 categorical parameters with bounded normalized importance", () => {
  const res = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "peak_flashpoint_risk",
    sample_size: 24,
    morris_trajectories: 6,
    seed: 1010,
    replicates: 1,
    heatmap_resolution: 4,
    include_method_comparison: false,
  });

  assert.equal(
    res.sensitivity.rankings.length,
    SWEEP_NUMERIC_PARAMS.length + SWEEP_CATEGORICAL_PARAMS.length
  );
  const numCount = res.sensitivity.rankings.filter((r) => r.param_type === "numeric").length;
  const catCount = res.sensitivity.rankings.filter((r) => r.param_type === "categorical").length;
  assert.equal(numCount, SWEEP_NUMERIC_PARAMS.length);
  assert.equal(catCount, SWEEP_CATEGORICAL_PARAMS.length);
  assert.equal(res.sensitivity.rankings[0].normalized_importance, 100);
  for (let i = 1; i < res.sensitivity.rankings.length; i += 1) {
    assert.ok(res.sensitivity.rankings[i - 1].mu_star >= res.sensitivity.rankings[i].mu_star);
  }
});

test("robustness suite computes jitter levels, domain ablation, rule-threshold sensitivity, and signal source-drop shift", () => {
  const signals = [
    processRawSignal({
      title: "Frontier Safety Audit Reveals Reward Hacking Risk",
      content:
        "Independent red-team evaluations detect deceptive alignment and oversight evasion in autonomous agents.",
      source_name: "alignment_forum",
      signal_type: "research_paper",
    }),
    processRawSignal({
      title: "Frontier Safety Audit Reveals Reward Hacking Risk Follow-Up",
      content:
        "Continued red-team testing flags persistent alignment failure across recursive reasoning models.",
      source_name: "alignment_forum",
      signal_type: "research_paper",
    }),
    processRawSignal({
      title: "Sovereign Chip Export Restrictions Tighten Foundry Capacity",
      content:
        "Lithography bottlenecks slow frontier accelerator supply and increase geopolitical competition.",
      source_name: "arxiv",
      signal_type: "policy_brief",
    }),
  ];

  const res = runSimulationSweep({
    corpusSignals: signals,
    source_mode: "synthetic",
    sample_size: 24,
    morris_trajectories: 6,
    seed: 3030,
    replicates: 1,
    heatmap_resolution: 4,
    include_method_comparison: false,
  });

  assert.deepEqual(
    res.robustness.noise_levels.map((r) => r.jitter_pct),
    [5, 10, 20]
  );
  assert.ok(res.robustness.domain_ablation.length >= 6);
  assert.equal(res.robustness.rule_threshold_sensitivity.length, 3);
  assert.equal(res.robustness.signal_robustness.total_signals, 3);
  assert.equal(res.robustness.signal_robustness.top_source_name, "alignment_forum");
  assert.ok(res.robustness.signal_robustness.top_source_share_pct > 60);
});

test("nonlinear transition scans and CART condition rules produce structured tipping-point and rule outputs", () => {
  const res = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    condition_target: "transition_regime",
    sample_size: 40,
    morris_trajectories: 6,
    seed: 2027,
    replicates: 1,
    scan_parameter: "alignment_and_control.alignment_maturity",
    heatmap_resolution: 4,
    include_method_comparison: false,
  });

  assert.equal(res.transitions.scans.length, 4);
  assert.equal(res.transitions.scans[0].key, "alignment_and_control.alignment_maturity");
  assert.equal(res.transitions.scans[0].points.length, 21);

  assert.ok(res.conditions.rules.length >= 1);
  assert.ok(res.conditions.in_sample_accuracy_pct >= 0 && res.conditions.in_sample_accuracy_pct <= 100);
  const supportSum = res.conditions.rules.reduce((acc, r) => acc + r.support, 0);
  assert.equal(supportSum, 40);
});

test("independent baseline comparison evaluates Models A, B, and C with bounded agreement metrics", () => {
  const res = runSimulationSweep({
    source_mode: "synthetic",
    sample_size: 30,
    morris_trajectories: 6,
    seed: 5555,
    replicates: 1,
    heatmap_resolution: 4,
    include_method_comparison: false,
  });

  assert.equal(res.independent_models.sample_size, 30);
  assert.equal(res.independent_models.model_descriptions.length, 3);
  const m = res.independent_models.agreement_metrics;
  assert.ok(m.horizon_spearman_a_vs_b >= -1 && m.horizon_spearman_a_vs_b <= 1);
  assert.ok(m.escalation_spearman_a_vs_c >= -1 && m.escalation_spearman_a_vs_c <= 1);
  assert.ok(m.risk_regime_agreement_pct >= 0 && m.risk_regime_agreement_pct <= 100);
  assert.ok(res.independent_models.top_divergent_cases.length > 0);
});

test("replication envelope and manifest are deterministic across identical seeds and satisfy CI invariants", () => {
  const runA = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    sample_size: 24,
    morris_trajectories: 6,
    seed: 1337,
    replicates: 4,
    heatmap_resolution: 5,
  });
  const runB = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    sample_size: 24,
    morris_trajectories: 6,
    seed: 1337,
    replicates: 4,
    heatmap_resolution: 5,
  });

  // Manifest determinism & integrity
  assert.equal(runA.manifest.engine_version, SIMULATION_ENGINE_VERSION);
  assert.equal(runA.manifest.seed, 1337);
  assert.equal(runA.manifest.replicates, 4);
  assert.equal(runA.manifest.replicate_seeds.length, 4);
  assert.equal(new Set(runA.manifest.replicate_seeds).size, 4);
  assert.match(runA.manifest.corpus_sha256, /^[0-9a-f]{64}$/);
  assert.match(runA.manifest.config_hash, /^[0-9a-f]{64}$/);
  assert.equal(runA.manifest.config_hash, runB.manifest.config_hash);
  assert.equal(runA.manifest.corpus_sha256, runB.manifest.corpus_sha256);
  assert.equal(
    Object.keys(runA.manifest.param_ranges).length,
    SWEEP_NUMERIC_PARAMS.length
  );

  // Replication determinism
  assert.equal(runA.replication.replicates, 4);
  assert.deepEqual(runA.replication.per_replicate, runB.replication.per_replicate);
  assert.deepEqual(runA.replication.metrics, runB.replication.metrics);

  // Quantile & 95% bootstrap CI ordering invariants
  for (const st of Object.values(runA.replication.metrics)) {
    assert.equal(st.n, 4);
    assert.ok(st.min <= st.q1, `expected min ${st.min} <= q1 ${st.q1}`);
    assert.ok(st.q1 <= st.median, `expected q1 ${st.q1} <= median ${st.median}`);
    assert.ok(st.median <= st.q3, `expected median ${st.median} <= q3 ${st.q3}`);
    assert.ok(st.q3 <= st.max, `expected q3 ${st.q3} <= max ${st.max}`);
    assert.ok(Math.abs(st.iqr - (st.q3 - st.q1)) < 0.001);
    assert.ok(st.min <= st.ci95_low && st.ci95_low <= st.mean);
    assert.ok(st.mean <= st.ci95_high && st.ci95_high <= st.max);
  }

  // Standalone bootstrap helper handles single-value edge case cleanly
  const single = computeDistributionStats([0.42], 99, 200);
  assert.equal(single.mean, 0.42);
  assert.equal(single.ci95_low, 0.42);
  assert.equal(single.ci95_high, 0.42);
  assert.equal(single.iqr, 0);
});

test("2D parameter interaction heatmap matches requested resolution, handles basin classification, and detects repairs", () => {
  const anchor = createBaseParameters();
  const numericSlice = scanParameterInteractionHeatmap({
    anchor,
    x_param: "alignment_and_control.alignment_maturity",
    y_param: "alignment_and_control.deception_risk",
    resolution: 6,
    metric: "deception_risk",
  });

  assert.equal(numericSlice.resolution, 6);
  assert.equal(numericSlice.x_values.length, 6);
  assert.equal(numericSlice.y_values.length, 6);
  assert.equal(numericSlice.cells.length, 6);
  for (const row of numericSlice.cells) {
    assert.equal(row.length, 6);
  }
  // High alignment + high deception triggers cross-field repair
  assert.ok(
    numericSlice.repair_cell_count > 0,
    "expected alignment vs deception slice to trigger at least one cross-field repair"
  );
  assert.ok(numericSlice.ridge_summary.length > 0);
  assert.ok(
    !/[^\x20-\x7E]/.test(numericSlice.ridge_summary),
    `expected ASCII-only ridge_summary, got: ${numericSlice.ridge_summary}`
  );

  // Basin classification slice returns categorical labels & coverage summing to ~100%
  const basinSlice = scanParameterInteractionHeatmap({
    anchor,
    x_param: "alignment_and_control.alignment_maturity",
    y_param: "geopolitical_competition.race_intensity",
    resolution: 5,
    metric: "basin_classification",
  });
  assert.equal(basinSlice.is_categorical, true);
  assert.equal(basinSlice.cells.length, 5);
  assert.equal(basinSlice.cells[0].length, 5);
  const shareSum = basinSlice.basin_counts.reduce((acc, b) => acc + b.share_pct, 0);
  assert.ok(shareSum >= 99 && shareSum <= 101, `expected basin shares ~100%, got ${shareSum}`);
});

test("hybrid mode bootstrap-resamples corpus replicates when corpus fills sample_size so CI reflects real variance", () => {
  // Build 20 distinct synthetic ScenarioRecord-like entries matching sample_size=20 so neededSynth === 0
  const fakeCorpus = Array.from({ length: 20 }, (_, i) => {
    const base = createBaseParameters();
    base.alignment_and_control.alignment_maturity = 0.1 + (i / 19) * 0.8;
    base.alignment_and_control.deception_risk = 0.8 - (i / 19) * 0.6;
    base.geopolitical_competition.race_intensity = 0.2 + (i / 19) * 0.7;
    base.ai_capability_progression.horizon_years = 5 + i * 2;
    return {
      id: `corp-${i}`,
      experiment_id: "exp-hybrid-ci",
      title: `Corpus Scenario ${i + 1}`,
      summary: "Synthetic test scenario for hybrid bootstrap CI verification.",
      narrative: "Test narrative.",
      generation_method: "speculative" as const,
      random_seed: 8080 + i,
      structured_data: base,
      metadata: {},
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    } as unknown as ScenarioRecord;
  });

  const hybridRes = runSimulationSweep({
    corpusScenarios: fakeCorpus,
    source_mode: "hybrid",
    sample_size: 20,
    morris_trajectories: 6,
    seed: 2026,
    replicates: 5,
    heatmap_resolution: 4,
    include_method_comparison: false,
  });

  assert.equal(hybridRes.manifest.corpus_count_used, 20);
  assert.equal(hybridRes.manifest.synthetic_count_used, 0);
  assert.equal(new Set(hybridRes.manifest.replicate_seeds).size, 5);

  const lagStats = hybridRes.replication.metrics.max_alignment_lag;
  assert.ok(lagStats.ci95_low <= lagStats.mean && lagStats.mean <= lagStats.ci95_high);
  assert.ok(lagStats.min <= lagStats.median && lagStats.median <= lagStats.max);
  assert.ok(
    lagStats.max > lagStats.min,
    `expected non-zero inter-replicate spread in hybrid mode when corpus varies, got min=${lagStats.min} max=${lagStats.max}`
  );
  assert.ok(
    !/[^\x20-\x7E]/.test(hybridRes.heatmap.ridge_summary),
    `expected ASCII-only heatmap ridge_summary, got: ${hybridRes.heatmap.ridge_summary}`
  );
});

test("method-normalized comparison runs all 4 methods deterministically and handles empty signal corpus honestly", () => {
  const withoutSignals = runSimulationSweep({
    source_mode: "synthetic",
    sample_size: 20,
    morris_trajectories: 6,
    seed: 4242,
    replicates: 2,
    include_method_comparison: true,
  });
  assert.ok(withoutSignals.method_comparison);
  assert.equal(withoutSignals.method_comparison.engine, "deterministic_local");
  const methodsNoSig = new Map(
    withoutSignals.method_comparison.methods.map((m) => [m.method, m])
  );
  assert.equal(methodsNoSig.get("speculative")?.available, true);
  assert.equal(methodsNoSig.get("evidence_based")?.available, false);
  assert.equal(methodsNoSig.get("genetic")?.available, true);
  assert.equal(methodsNoSig.get("multi_asi")?.available, true);

  const signals = [
    processRawSignal({
      title: "Interpretability Verification Reduces Deception in Autonomous Agents",
      content:
        "Formal verification and mechanistic interpretability audits lower deception risk and improve alignment maturity.",
      source_name: "alignment_forum",
      signal_type: "research_paper",
    }),
    processRawSignal({
      title: "Export Controls Tighten Frontier Semiconductor Compute Supply",
      content:
        "Lithography restrictions intensify geopolitical rivalry while slowing hyperscale compute expansion.",
      source_name: "arxiv",
      signal_type: "policy_brief",
    }),
  ];
  const withSignals = runSimulationSweep({
    corpusSignals: signals,
    source_mode: "synthetic",
    sample_size: 20,
    morris_trajectories: 6,
    seed: 4242,
    replicates: 2,
    include_method_comparison: true,
  });
  const methodsWithSig = new Map(
    withSignals.method_comparison!.methods.map((m) => [m.method, m])
  );
  assert.equal(methodsWithSig.get("evidence_based")?.available, true);
  assert.ok((methodsWithSig.get("evidence_based")?.n ?? 0) >= 8);
});

test("OasiosStore persists bounded saved sweep summaries and getLatestSimulationLabSummary returns newest", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-sweep-store-"));
  const storePath = path.join(tmpDir, "oasios_store.json");
  try {
    const testStore = new OasiosStore(storePath, null);
    // loadFromDisk requires at least one persisted experiment record
    testStore.experiments.set("exp-sweep-test", {
      id: "exp-sweep-test",
      name: "Sweep Store Test",
      description: null,
      generation_method: "speculative",
      random_seed: 777,
      configuration: {},
      status: "completed",
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const sweep = runSimulationSweep({
      source_mode: "synthetic",
      sample_size: 20,
      morris_trajectories: 6,
      seed: 777,
      replicates: 2,
      heatmap_resolution: 4,
      include_method_comparison: false,
    });

    for (let i = 0; i < MAX_SAVED_SWEEP_SUMMARIES + 4; i += 1) {
      testStore.saveSimulationSweep(sweep, `Run #${i + 1}`);
    }
    const saved = testStore.getSimulationSweeps();
    assert.equal(saved.length, MAX_SAVED_SWEEP_SUMMARIES);

    const reloaded = new OasiosStore(storePath, null);
    assert.equal(reloaded.loadFromDisk(), true);
    assert.equal(reloaded.getSimulationSweeps().length, MAX_SAVED_SWEEP_SUMMARIES);

    const latest = getLatestSimulationLabSummary(reloaded.getSimulationSweeps());
    assert.ok(latest);
    assert.equal(latest.manifest.seed, 777);
    assert.equal(reloaded.getLatestSimulationLabSummary()?.id, latest.id);

    assert.equal(reloaded.deleteSimulationSweep(latest.id), true);
    assert.equal(reloaded.getSimulationSweeps().length, MAX_SAVED_SWEEP_SUMMARIES - 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
