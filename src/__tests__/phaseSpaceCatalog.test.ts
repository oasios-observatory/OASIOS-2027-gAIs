import test from "node:test";
import assert from "node:assert/strict";
import {
  SCENARIO_PARAMETER_CATALOG,
  NUMERIC_SCENARIO_PARAMETERS,
  buildPhaseSpaceSizeScale,
  computePhaseSpaceLayout,
  describeCustomPhaseSpace,
  formatCategoryLabel,
  formatNumericValue,
} from "../utils/phaseSpaceCatalog.ts";
import type { PhaseSpacePoint } from "../types.ts";

function makePoint(overrides: Partial<PhaseSpacePoint> = {}): PhaseSpacePoint {
  return {
    id: overrides.id ?? "sc-1",
    title: overrides.title ?? "Baseline Trajectory",
    experiment_name: overrides.experiment_name ?? "Exp A",
    generation_method: overrides.generation_method ?? "speculative",
    status: overrides.status ?? "validated",
    seed: overrides.seed ?? 42,
    horizon_years: overrides.horizon_years ?? 12,
    recursive_self_improvement_rate: overrides.recursive_self_improvement_rate ?? 0.55,
    algorithmic_efficiency_gain: overrides.algorithmic_efficiency_gain ?? 0.62,
    agentic_autonomy: overrides.agentic_autonomy ?? 0.68,
    interpretability_level: overrides.interpretability_level ?? 0.45,
    automation_displacement: overrides.automation_displacement ?? 0.51,
    productivity_multiplier: overrides.productivity_multiplier ?? 4.2,
    enforcement_capacity: overrides.enforcement_capacity ?? 0.52,
    alignment_maturity: overrides.alignment_maturity ?? 0.64,
    deception_risk: overrides.deception_risk ?? 0.31,
    race_intensity: overrides.race_intensity ?? 0.6,
    human_agency_preservation: overrides.human_agency_preservation ?? 0.72,
    societal_trust: overrides.societal_trust ?? 0.54,
    open_source_viability: overrides.open_source_viability ?? 0.48,
    frontier_actor_count: overrides.frontier_actor_count ?? 6,
    strategic_decisiveness: overrides.strategic_decisiveness ?? 0.7,
    pace: overrides.pace ?? "rapid",
    compute_scaling: overrides.compute_scaling ?? "exponential",
    hardware_bottleneck: overrides.hardware_bottleneck ?? "energy",
    paradigm: overrides.paradigm ?? "world_model_agents",
    distribution_model: overrides.distribution_model ?? "universal_basic_income",
    regulatory_model: overrides.regulatory_model ?? "national_licensing",
    international_coordination: overrides.international_coordination ?? "multilateral_partial",
    corrigibility: overrides.corrigibility ?? "conditionally_stable",
    polarity: overrides.polarity ?? "bipolar",
    espionage_and_proliferation: overrides.espionage_and_proliferation ?? "moderate_leakage",
    integration_mode: overrides.integration_mode ?? "cognitive_augmentation",
    market_structure: overrides.market_structure ?? "oligopoly",
    takeoff_speed: overrides.takeoff_speed ?? "moderate_years",
    emergence_mode: overrides.emergence_mode ?? "distributed_collective_intelligence",
    regime_tags: overrides.regime_tags ?? ["balanced_transition"],
  };
}

test("SCENARIO_PARAMETER_CATALOG enumerates all 30 parameters (16 numeric, 14 categorical)", () => {
  assert.equal(SCENARIO_PARAMETER_CATALOG.length, 30);
  assert.equal(NUMERIC_SCENARIO_PARAMETERS.length, 16);
  const categorical = SCENARIO_PARAMETER_CATALOG.filter((p) => p.kind === "categorical");
  assert.equal(categorical.length, 14);
  for (const param of categorical) {
    assert.ok(Array.isArray(param.categories) && param.categories.length >= 3);
  }
});

test("computePhaseSpaceLayout supports continuous_2d, mixed, and categorical_grid modes deterministically", () => {
  const p1 = makePoint({
    id: "a1",
    horizon_years: 10,
    alignment_maturity: 0.25,
    emergence_mode: "single_system_breakout",
    polarity: "bipolar",
  });
  const p2 = makePoint({
    id: "a2",
    horizon_years: 30,
    alignment_maturity: 0.75,
    generation_method: "evidence_based",
    emergence_mode: "single_system_breakout",
    polarity: "bipolar",
  });
  const p3 = makePoint({
    id: "a3",
    horizon_years: 20,
    alignment_maturity: 0.5,
    generation_method: "genetic",
    emergence_mode: "distributed_collective_intelligence",
    polarity: "multipolar",
  });

  const cont = computePhaseSpaceLayout([p1, p2, p3], "horizon_years", "alignment_maturity");
  assert.equal(cont.mode, "continuous_2d");
  assert.equal(cont.positioned.length, 3);
  for (const pos of cont.positioned) {
    assert.ok(pos.xNorm >= 0 && pos.xNorm <= 1);
    assert.ok(pos.yNorm >= 0 && pos.yNorm <= 1);
    assert.equal(pos.xCellIdx, null);
    assert.equal(pos.yCellIdx, null);
  }

  const mixed = computePhaseSpaceLayout([p1, p2, p3], "emergence_mode", "alignment_maturity");
  assert.equal(mixed.mode, "mixed_x_cat");
  assert.notEqual(mixed.positioned[0].xNorm, mixed.positioned[1].xNorm);

  const grid = computePhaseSpaceLayout([p1, p2, p3], "emergence_mode", "polarity");
  assert.equal(grid.mode, "categorical_grid");
  // p1 and p2 share the same cell and must be unpacked to distinct coordinates
  assert.notEqual(
    `${grid.positioned[0].xNorm}:${grid.positioned[0].yNorm}`,
    `${grid.positioned[1].xNorm}:${grid.positioned[1].yNorm}`
  );
  assert.equal(grid.cellCounts.get("0:1"), 2);
});

test("buildPhaseSpaceSizeScale and describeCustomPhaseSpace compute accurate bounds and metadata", () => {
  const points = [
    makePoint({ id: "s1", productivity_multiplier: 2.0, strategic_decisiveness: 0.2 }),
    makePoint({ id: "s2", productivity_multiplier: 10.0, strategic_decisiveness: 0.9 }),
  ];

  const scale = buildPhaseSpaceSizeScale(points, "productivity_multiplier");
  assert.equal(scale.enabled, true);
  assert.equal(scale.min, 2.0);
  assert.equal(scale.max, 10.0);
  assert.equal(scale.radiusFor(points[0], 4, 14), 4);
  assert.equal(scale.radiusFor(points[1], 4, 14), 14);

  const disabled = buildPhaseSpaceSizeScale(points, "none");
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.radiusFor(points[0], 4, 14), 9);

  const summary = describeCustomPhaseSpace(
    {
      xKey: "emergence_mode",
      yKey: "polarity",
      sizeKey: "strategic_decisiveness",
      includeInReport: true,
    },
    points
  );
  assert.match(summary.headline, /Emergence Mode vs\. Polarity/);
  assert.match(summary.caption, /n=2 trajectories/);
  assert.equal(formatCategoryLabel("single_system_breakout"), "Single System Breakout");
  assert.equal(formatNumericValue("productivity_multiplier", 4.56), "4.6x");
});
