import assert from "node:assert/strict";
import test from "node:test";
import {
  extractFullSpaceProfile,
  extractNullableFullSpaceProfile,
  gowerMixedDistance,
  gowerMixedDistanceSkipMissing,
} from "../utils/gowerDistance.ts";
import {
  buildMapProjector,
  computePossibilityMapLayout,
  type PossibilityMapInputScenario,
} from "../utils/possibilityMap.ts";

function makeScenario(
  id: string,
  method: PossibilityMapInputScenario["generation_method"] = "evidence_based",
  overrides: Partial<{
    horizon_years: number;
    rsi: number;
    efficiency: number;
    autonomy: number;
    interpretability: number;
    displacement: number;
    productivity: number;
    enforcement: number;
    alignment: number;
    deception: number;
    race: number;
    agency: number;
    trust: number;
    openSource: number;
    actors: number;
    decisiveness: number;
    takeoff: string;
    regulatory: string;
    pace: string;
  }> = {},
): PossibilityMapInputScenario {
  return {
    id,
    title: `Scenario ${id}`,
    generation_method: method,
    structured_data: {
      ai_capability_progression: {
        pace: overrides.pace ?? "steady",
        recursive_self_improvement_rate: overrides.rsi ?? 0.4,
        horizon_years: overrides.horizon_years ?? 15,
      },
      technological_development: {
        compute_scaling: "sustained",
        algorithmic_efficiency_gain: overrides.efficiency ?? 0.5,
        hardware_bottleneck: "moderate",
      },
      ai_architecture: {
        paradigm: "hybrid_agents",
        agentic_autonomy: overrides.autonomy ?? 0.5,
        interpretability_level: overrides.interpretability ?? 0.4,
      },
      economic_transformation: {
        automation_displacement: overrides.displacement ?? 0.4,
        distribution_model: "mixed_policy",
        productivity_multiplier: overrides.productivity ?? 4,
      },
      governance_regime: {
        regulatory_model: overrides.regulatory ?? "national_standards",
        enforcement_capacity: overrides.enforcement ?? 0.5,
        international_coordination: "bilateral",
      },
      alignment_and_control: {
        alignment_maturity: overrides.alignment ?? 0.5,
        corrigibility: "partial",
        deception_risk: overrides.deception ?? 0.3,
      },
      geopolitical_competition: {
        polarity: "multipolar",
        race_intensity: overrides.race ?? 0.6,
        espionage_and_proliferation: "contained",
      },
      human_ai_relationship: {
        integration_mode: "augmented",
        human_agency_preservation: overrides.agency ?? 0.6,
        societal_trust: overrides.trust ?? 0.5,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: overrides.openSource ?? 0.4,
        frontier_actor_count: overrides.actors ?? 5,
      },
      asi_emergence: {
        emergence_mode: "gradual_transition",
        takeoff_speed: overrides.takeoff ?? "moderate",
        strategic_decisiveness: overrides.decisiveness ?? 0.5,
      },
    },
  };
}

test("gowerMixedDistanceSkipMissing matches gowerMixedDistance when complete and skips missing fields", () => {
  const a = makeScenario("a", "evidence_based", { horizon_years: 10, alignment: 0.2 });
  const b = makeScenario("b", "speculative", { horizon_years: 40, alignment: 0.8 });

  const exact = gowerMixedDistance(extractFullSpaceProfile(a), extractFullSpaceProfile(b));
  const nullable = gowerMixedDistanceSkipMissing(
    extractNullableFullSpaceProfile(a),
    extractNullableFullSpaceProfile(b),
  );
  assert.ok(Math.abs(exact - nullable) < 1e-12);

  // When a dimension is missing in one scenario, skip it rather than coercing to 0.
  const aMissing = makeScenario("am", "evidence_based", { alignment: 0.9 });
  const bMissing = makeScenario("bm", "evidence_based", { alignment: 0.9 });
  (aMissing.structured_data!.alignment_and_control as Record<string, unknown>).alignment_maturity =
    undefined;
  const distMissing = gowerMixedDistanceSkipMissing(
    extractNullableFullSpaceProfile(aMissing),
    extractNullableFullSpaceProfile(bMissing),
  );
  assert.equal(distMissing, 0);
});

test("possibility map handles empty, one-point, and two-point inputs cleanly", () => {
  const empty = computePossibilityMapLayout([]);
  assert.equal(empty.basePoints.length, 0);
  assert.equal(empty.controlledPoints.length, 0);
  assert.equal(empty.stress, null);

  const one = computePossibilityMapLayout([makeScenario("only")]);
  assert.equal(one.basePoints.length, 1);
  assert.equal(one.basePoints[0].x, 0);
  assert.equal(one.basePoints[0].y, 0);
  assert.equal(one.stress, 0);

  const a = makeScenario("a", "evidence_based", { horizon_years: 5, alignment: 0.1 });
  const b = makeScenario("b", "speculative", { horizon_years: 45, alignment: 0.9 });
  const expectedD = gowerMixedDistanceSkipMissing(
    extractNullableFullSpaceProfile(a),
    extractNullableFullSpaceProfile(b),
  );
  const two = computePossibilityMapLayout([b, a]);
  assert.equal(two.basePoints.length, 2);
  assert.equal(two.basePoints[0].id, "a");
  assert.equal(two.basePoints[1].id, "b");
  assert.ok(Math.abs(two.basePoints[1].x - two.basePoints[0].x - expectedD) < 1e-12);
  assert.equal(two.basePoints[0].y, 0);
  assert.equal(two.basePoints[1].y, 0);
  assert.equal(two.stress, 0);
});

test("possibility map layout is deterministic regardless of input order and ignores derived fields", () => {
  const items = [
    makeScenario("s1", "evidence_based", { horizon_years: 5, alignment: 0.1, actors: 2, takeoff: "fast" }),
    makeScenario("s2", "speculative", { horizon_years: 20, alignment: 0.5, actors: 8, regulatory: "global_treaty" }),
    makeScenario("s3", "genetic", { horizon_years: 45, alignment: 0.9, actors: 20, pace: "gradual" }),
    makeScenario("s4", "multi_asi", { horizon_years: 12, alignment: 0.3, actors: 12, decisiveness: 0.95 }),
    makeScenario("s5", "evidence_based", { horizon_years: 30, alignment: 0.75, enforcement: 0.9 }),
  ];

  const run1 = computePossibilityMapLayout(items);
  const run2 = computePossibilityMapLayout([...items].reverse());

  assert.equal(run1.stress, run2.stress);
  for (let i = 0; i < run1.basePoints.length; i += 1) {
    assert.equal(run1.basePoints[i].id, run2.basePoints[i].id);
    assert.equal(run1.basePoints[i].x, run2.basePoints[i].x);
    assert.equal(run1.basePoints[i].y, run2.basePoints[i].y);
  }

  // Attaching arbitrary derived fields must not alter any coordinate.
  const withDerived = items.map((s) => ({
    ...s,
    assembled_data: { trajectory: { peak_flashpoint_risk: Math.random() } },
  }));
  const runDerived = computePossibilityMapLayout(withDerived);
  for (let i = 0; i < run1.basePoints.length; i += 1) {
    assert.equal(run1.basePoints[i].x, runDerived.basePoints[i].x);
    assert.equal(run1.basePoints[i].y, runDerived.basePoints[i].y);
  }
});

test("identical scenarios coincide both in mixed sets and when all scenarios match", () => {
  const mixed = [
    makeScenario("dupA", "evidence_based", { horizon_years: 10, alignment: 0.2, actors: 3 }),
    makeScenario("dupB", "speculative", { horizon_years: 10, alignment: 0.2, actors: 3 }),
    makeScenario("other1", "genetic", { horizon_years: 45, alignment: 0.9, actors: 25, takeoff: "fast" }),
    makeScenario("other2", "multi_asi", { horizon_years: 30, alignment: 0.7, actors: 12, regulatory: "global_treaty" }),
  ];
  const layout = computePossibilityMapLayout(mixed);
  const pA = layout.basePoints.find((p) => p.id === "dupA")!;
  const pB = layout.basePoints.find((p) => p.id === "dupB")!;
  assert.ok(Math.hypot(pA.x - pB.x, pA.y - pB.y) < 1e-10);

  const allSame = computePossibilityMapLayout([
    makeScenario("i1"),
    makeScenario("i2"),
    makeScenario("i3"),
  ]);
  assert.equal(allSame.stress, 0);
  for (const pt of allSame.basePoints) {
    assert.equal(pt.x, 0);
    assert.equal(pt.y, 0);
  }
});

test("controlled scenarios are placed out-of-sample without moving any base point or changing stress", () => {
  const base = [
    makeScenario("b1", "evidence_based", { horizon_years: 5, alignment: 0.1, actors: 2 }),
    makeScenario("b2", "speculative", { horizon_years: 20, alignment: 0.5, actors: 10, regulatory: "global_treaty" }),
    makeScenario("b3", "genetic", { horizon_years: 40, alignment: 0.85, actors: 20, takeoff: "fast" }),
    makeScenario("b4", "multi_asi", { horizon_years: 14, alignment: 0.3, actors: 6, pace: "rapid" }),
  ];
  const withoutControlled = computePossibilityMapLayout(base);
  const withControlled = computePossibilityMapLayout([
    ...base,
    makeScenario("c1", "controlled", { horizon_years: 50, alignment: 0.0, enforcement: 1.0, actors: 55 }),
    makeScenario("c2", "controlled", { horizon_years: 1, alignment: 1.0, enforcement: 0.0, actors: 1 }),
  ]);

  assert.equal(withControlled.baseCount, withoutControlled.baseCount);
  assert.equal(withControlled.controlledCount, 2);
  assert.equal(withControlled.stress, withoutControlled.stress);
  for (let i = 0; i < withoutControlled.basePoints.length; i += 1) {
    assert.equal(withControlled.basePoints[i].id, withoutControlled.basePoints[i].id);
    assert.equal(withControlled.basePoints[i].x, withoutControlled.basePoints[i].x);
    assert.equal(withControlled.basePoints[i].y, withoutControlled.basePoints[i].y);
  }

  // Overview preview projector and full view projector (with controlled hidden) produce identical pixels.
  const projA = buildMapProjector(withoutControlled.basePoints, 560, 220, 20);
  const projB = buildMapProjector(withControlled.basePoints, 560, 220, 20);
  for (const pt of withoutControlled.basePoints) {
    assert.deepEqual(projA(pt.x, pt.y), projB(pt.x, pt.y));
  }
});

test("possibility map completes cleanly and deterministically for 1,000 scenarios", () => {
  const methods: PossibilityMapInputScenario["generation_method"][] = [
    "evidence_based",
    "speculative",
    "genetic",
    "multi_asi",
  ];
  const takeoffs = ["slow", "moderate", "fast"];
  const regs = ["laissez_faire", "national_standards", "global_treaty"];
  const many: PossibilityMapInputScenario[] = [];
  for (let i = 0; i < 1000; i += 1) {
    const t = ((i * 73) % 100) / 100;
    const u = ((i * 37) % 100) / 100;
    many.push(
      makeScenario(`sc_${String(i).padStart(4, "0")}`, methods[i % methods.length], {
        horizon_years: 1 + (i % 50),
        alignment: t,
        enforcement: u,
        decisiveness: ((i * 19) % 100) / 100,
        actors: 1 + (i % 40),
        takeoff: takeoffs[i % takeoffs.length],
        regulatory: regs[i % regs.length],
      }),
    );
  }

  const start = Date.now();
  const layout = computePossibilityMapLayout(many);
  const elapsedMs = Date.now() - start;

  assert.equal(layout.baseCount, 1000);
  assert.ok(layout.stress !== null && Number.isFinite(layout.stress) && layout.stress >= 0);
  assert.ok(layout.basePoints.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(elapsedMs < 5000, `Expected 1,000-scenario MDS under 5s, got ${elapsedMs}ms`);
});
