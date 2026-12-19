import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import {
  SWEEP_CATEGORICAL_PARAMS,
  SWEEP_NUMERIC_PARAMS,
  runSimulationSweep,
} from "../simulationSweepEngine.ts";
import { processRawSignal } from "../signalEngine.ts";

test("runSimulationSweep is strictly deterministic for a given seed and config", () => {
  const a = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    condition_target: "transition_regime",
    sample_size: 40,
    morris_trajectories: 8,
    seed: 1337,
  });
  const b = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    condition_target: "transition_regime",
    sample_size: 40,
    morris_trajectories: 8,
    seed: 1337,
  });

  assert.deepEqual(a.attractors, b.attractors);
  assert.deepEqual(a.sensitivity, b.sensitivity);
  assert.deepEqual(a.robustness, b.robustness);
  assert.deepEqual(a.transitions, b.transitions);
  assert.deepEqual(a.conditions, b.conditions);
  assert.deepEqual(a.independent_models, b.independent_models);
  assert.match(a.disclosure, /not confirmed real-world frequencies/i);
});

test("attractors partition the ensemble into valid k-medoids basins with bounded silhouette", () => {
  const res = runSimulationSweep({
    source_mode: "synthetic",
    sample_size: 50,
    morris_trajectories: 6,
    seed: 42,
  });

  assert.ok(res.attractors.selected_k >= 2 && res.attractors.selected_k <= 6);
  assert.equal(res.attractors.basins.length, res.attractors.selected_k);
  assert.ok(
    res.attractors.silhouette_score >= -1 && res.attractors.silhouette_score <= 1
  );
  const totalSize = res.attractors.basins.reduce((sum, b) => sum + b.size, 0);
  assert.equal(totalSize, 50);
  assert.ok(res.attractors.mean_pairwise_gower > 0);
});

test("Morris sensitivity ranks all 30 parameters and robustness checks stay consistent", () => {
  const sampleSignals = [
    processRawSignal({
      title: "Frontier Alignment Red-Team Audit",
      content: "Corrigibility and mechanistic interpretability evaluations for autonomous agents.",
      source_name: "alignment_forum",
    }),
    processRawSignal({
      title: "Gigawatt GPU Cluster Expansion",
      content: "Semiconductor lithography and energy bottlenecks constrain compute scaling.",
      source_name: "nvidia",
    }),
    processRawSignal({
      title: "Multilateral Compute Metering Treaty",
      content: "International governance licensing requires verifiable hardware audits.",
      source_name: "alignment_forum",
    }),
  ];

  const res = runSimulationSweep({
    corpusSignals: sampleSignals,
    source_mode: "synthetic",
    target_metric: "peak_flashpoint_risk",
    sample_size: 45,
    morris_trajectories: 10,
    seed: 99,
  });

  assert.equal(
    res.sensitivity.rankings.length,
    SWEEP_NUMERIC_PARAMS.length + SWEEP_CATEGORICAL_PARAMS.length
  );
  assert.equal(
    res.sensitivity.rankings.filter((r) => r.param_type === "numeric").length,
    16
  );
  assert.equal(
    res.sensitivity.rankings.filter((r) => r.param_type === "categorical").length,
    14
  );
  assert.equal(res.sensitivity.rankings[0].normalized_importance, 100);
  for (let i = 0; i < res.sensitivity.rankings.length; i += 1) {
    assert.ok(res.sensitivity.rankings[i].mu_star >= 0);
    assert.ok(res.sensitivity.rankings[i].sigma >= 0);
    if (i > 0) {
      assert.ok(
        res.sensitivity.rankings[i - 1].mu_star >= res.sensitivity.rankings[i].mu_star
      );
    }
  }

  assert.equal(res.robustness.noise_levels.length, 3);
  const [j5, j10, j20] = res.robustness.noise_levels;
  assert.ok(j5.mean_gower_drift <= j10.mean_gower_drift);
  assert.ok(j10.mean_gower_drift <= j20.mean_gower_drift);
  assert.ok(res.robustness.domain_ablation.length >= 8);

  const [strict, baseline, relaxed] = res.robustness.rule_threshold_sensitivity;
  assert.ok(strict.triggered_count >= baseline.triggered_count);
  assert.ok(baseline.triggered_count >= relaxed.triggered_count);

  assert.equal(res.robustness.signal_robustness.total_signals, 3);
  assert.equal(res.robustness.signal_robustness.top_source_name, "alignment_forum");
  assert.ok(res.robustness.signal_robustness.top_source_share_pct > 50);
});

test("transition scanner, condition rules, and independent baseline models return consistent metrics", () => {
  const scanKey = "alignment_and_control.alignment_maturity";
  const res = runSimulationSweep({
    source_mode: "synthetic",
    target_metric: "max_alignment_lag",
    condition_target: "high_flashpoint_risk",
    sample_size: 60,
    morris_trajectories: 6,
    seed: 2026,
    scan_parameter: scanKey,
  });

  assert.equal(res.transitions.scans.length, 4);
  assert.equal(res.transitions.scans[0].key, scanKey);
  assert.equal(res.transitions.scans[0].points.length, 21);

  assert.ok(res.conditions.rules.length >= 1);
  assert.ok(
    res.conditions.in_sample_accuracy_pct >= 0 &&
      res.conditions.in_sample_accuracy_pct <= 100
  );
  const ruleSupportSum = res.conditions.rules.reduce((s, r) => s + r.support, 0);
  assert.equal(ruleSupportSum, 60);

  const im = res.independent_models;
  assert.equal(im.sample_size, 60);
  assert.equal(im.model_descriptions.length, 3);
  assert.ok(
    im.agreement_metrics.horizon_spearman_a_vs_b >= -1 &&
      im.agreement_metrics.horizon_spearman_a_vs_b <= 1
  );
  assert.ok(
    im.agreement_metrics.escalation_spearman_a_vs_c >= -1 &&
      im.agreement_metrics.escalation_spearman_a_vs_c <= 1
  );
  assert.ok(
    im.agreement_metrics.risk_regime_agreement_pct >= 0 &&
      im.agreement_metrics.risk_regime_agreement_pct <= 100
  );
  assert.ok(im.top_divergent_cases.length >= 1);
  assert.ok(im.top_divergent_cases.length <= 6);
});

test("POST /api/analysis/sweep serves full sweep payload cleanly", async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerSignalsAndAnalysisRoutes(router);
  app.use("/api", router);

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const resp = await fetch(`http://127.0.0.1:${addr.port}/api/analysis/sweep`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source_mode: "synthetic",
        target_metric: "horizon_years",
        condition_target: "emergence_mode",
        sample_size: 36,
        morris_trajectories: 6,
        seed: 777,
      }),
    });
    assert.equal(resp.status, 200);
    const json = (await resp.json()) as {
      config: { sample_size: number; target_metric: string };
      attractors: { basins: unknown[] };
      sensitivity: { rankings: unknown[] };
      conditions: { rules: unknown[] };
      independent_models: { model_descriptions: unknown[] };
    };
    assert.equal(json.config.sample_size, 36);
    assert.equal(json.config.target_metric, "horizon_years");
    assert.ok(json.attractors.basins.length >= 2);
    assert.equal(json.sensitivity.rankings.length, 30);
    assert.ok(json.conditions.rules.length >= 1);
    assert.equal(json.independent_models.model_descriptions.length, 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
