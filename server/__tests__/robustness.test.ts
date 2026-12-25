import test from "node:test";
import assert from "node:assert/strict";
import { SeededRandom } from "../prng.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { coefficients, flashpointIndex } from "../flashpoint.ts";
import { jansen } from "../varianceSensitivity.ts";
import { runRobustness, robustnessOptions } from "../robustness.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "../trajectoryEngine.ts";

test("Jansen recovers analytical variance shares, pure interactions and null variance", () => {
  const rng = new SeededRandom(793);
  const sample = (f: (x: number, y: number) => number) =>
    Array.from({ length: 12000 }, () => {
      const x = rng.next() - 0.5,
        y = rng.next() - 0.5,
        u = rng.next() - 0.5,
        v = rng.next() - 0.5;
      return { a: f(x, y), b: f(u, v), hybrids: [f(u, y), f(x, v)] };
    });
  const additive = jansen(
    sample((x, y) => x + 2 * y),
    42,
    10,
  );
  for (const [i, expected] of [0.2, 0.8].entries()) {
    const e = additive.effects[i];
    assert.ok(Math.abs(e.total! - expected) < 0.04);
    assert.ok(Math.abs(e.first! - expected) < 0.04);
    assert.ok(e.total_interval![0] <= e.total_interval![1]);
  }
  for (const e of jansen(
    sample((x, y) => x * y),
    42,
    2,
  ).effects) {
    assert.ok(Math.abs(e.first!) < 0.06);
    assert.ok(Math.abs(e.total! - 1) < 0.06);
  }
  const fixed = jansen(
    sample(() => 0.5),
    1,
    2,
  );
  assert.equal(fixed.variance, 0);
  assert.equal(fixed.effects[0].total, null);
  assert.equal(fixed.effects[1].first_interval, null);
  assert.throws(() => jansen([{ a: 1, b: 1, hybrids: [] }], 1));
});

test("baseline preserves the original equation, clamping, and multi-ASI term", () => {
  const rng = new SeededRandom(2026);
  for (let i = 0; i < 100; i++) {
    const [t, capability, alignment, governance, race, deception] = Array.from(
      { length: 6 },
      () => rng.next(),
    );
    const multiBonus = (rng.next() - 0.35) * 0.28;
    const point = {
      t,
      capability,
      alignment,
      governance,
      race,
      deception,
      multiBonus,
    };
    const gap = Math.max(
      0,
      capability - (alignment * 0.55 + governance * 0.45),
    );
    const expected =
      0.16 +
      0.38 * gap +
      0.22 *
        race *
        (0.4 + 0.6 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85)) +
      0.18 * deception * Math.pow(t, 0.8) +
      multiBonus -
      0.14 * alignment * t;
    assert.equal(
      flashpointIndex(point),
      Math.max(0.05, Math.min(0.97, expected)),
    );
    assert.ok(
      flashpointIndex(point, coefficients, "weakest") >= flashpointIndex(point),
    );
    assert.ok(
      flashpointIndex(point, coefficients, "overlap") <= flashpointIndex(point),
    );
  }
});

test("study is reproducible, preserves canonical parameters, and audits all coefficient bounds", () => {
  const before = JSON.stringify(CONTROLLED_PRESETS);
  const settings = { samples: 128, seed: 606 };
  const result = runRobustness(settings);
  assert.deepEqual(runRobustness(settings), result);
  assert.notEqual(
    runRobustness({ ...settings, seed: 607 }).manifest.design_sha256,
    result.manifest.design_sha256,
  );
  assert.equal(result.manifest.evaluations_per_model, 128 * 13);
  assert.equal(result.manifest.excluded_from_pooled_stats, true);
  assert.equal(result.sensitivity[0].threshold_flips, 0);
  assert.equal(result.sensitivity[0].max_absolute_shift, 0);
  assert.equal(result.sensitivity.length, 3);
  for (const model of result.sensitivity) {
    assert.equal(model.rankings.length, 11);
    assert.ok(
      model.rankings.every(
        (r) => Number.isFinite(r.total) && Number.isFinite(r.first),
      ),
    );
  }
  for (const [i, p] of result.presets.entries()) {
    const parameters = CONTROLLED_PRESETS[i].parameters;
    const uncertainty = buildUncertaintyQuantification({
      parameters,
      method: "controlled",
    });
    const trajectory = buildScenarioTrajectory({ parameters, uncertainty });
    assert.equal(
      Math.round(p.values[0] * 1000) / 1000,
      trajectory.peak_flashpoint_risk,
    );
    assert.equal(p.audit.length, 5);
    for (const entry of p.audit) {
      if (entry.key === "protection") assert.ok(entry.low >= entry.high);
      else assert.ok(entry.low <= entry.high);
    }
    assert.equal(p.conclusion === "sensitive", p.min < 0.65 && p.max >= 0.65);
  }
  assert.equal(JSON.stringify(CONTROLLED_PRESETS), before);
});

test("study settings reject invalid seeds, unbounded workloads and invalid thresholds", () => {
  for (const raw of [
    null,
    [],
    { seed: 0 },
    { seed: 1.2 },
    { seed: 2 ** 32 },
    { samples: 999999 },
    { spread: 100 },
    { threshold: NaN },
    { threshold: 1 },
    { samples: "128" },
  ]) {
    assert.throws(() => robustnessOptions(raw));
  }
});
