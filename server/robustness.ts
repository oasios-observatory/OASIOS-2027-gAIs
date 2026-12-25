import { readFileSync } from "node:fs";
import { CONTROLLED_PRESETS } from "./controlledPresets.ts";
import {
  assumptions,
  coefficients,
  formulations,
  flashpointIndex,
  type FlashpointPhase,
  type Formulation,
  type Weights,
} from "./flashpoint.ts";
import { createBaseParameters } from "./parameterEngine.ts";
import { validateParameters } from "./parameterRules.ts";
import { SeededRandom } from "./prng.ts";
import { fingerprint } from "./researchIntegrity.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "./trajectoryEngine.ts";
import { jansen, type DesignRow } from "./varianceSensitivity.ts";
import type { ParameterConfig } from "./types.ts";

const engine = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;
const source = fingerprint(
  [
    "robustness",
    "varianceSensitivity",
    "flashpoint",
    "trajectoryEngine",
    "prng",
    "parameterEngine",
    "parameterRules",
  ].map((name) =>
    readFileSync(new URL("./" + name + ".ts", import.meta.url), "utf8"),
  ),
);
const models = Object.keys(formulations) as Formulation[];
const keys = Object.keys(coefficients) as (keyof Weights)[];
const inputs = [
  ["ai_capability_progression", "recursive_self_improvement_rate"],
  ["technological_development", "algorithmic_efficiency_gain"],
  ["alignment_and_control", "alignment_maturity"],
  ["alignment_and_control", "deception_risk"],
  ["governance_regime", "enforcement_capacity"],
  ["geopolitical_competition", "race_intensity"],
] as const;

export function robustnessOptions(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Expected study settings");
  const {
    seed = 606,
    samples = 512,
    spread = 25,
    threshold = 0.65,
  } = raw as Record<string, unknown>;
  if (
    typeof seed !== "number" ||
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > 4294967295
  )
    throw Error("Seed must be an integer from 1 to 4294967295");
  if (
    typeof samples !== "number" ||
    ![128, 256, 512, 1024, 2048].includes(samples)
  )
    throw Error("Choose 128, 256, 512, 1024 or 2048 base rows");
  if (typeof spread !== "number" || ![10, 25, 50].includes(spread))
    throw Error("Coefficient variation must be 10, 25 or 50 percent");
  if (
    typeof threshold !== "number" ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    threshold >= 1
  )
    throw Error("Choose a threshold between zero and one");
  return { seed, samples, spread, threshold };
}

function phasesOf(parameters: ParameterConfig) {
  const check = validateParameters(parameters);
  if (!check.valid)
    throw Error(
      "Invalid study vector. No repairs permitted. " + check.errors.join(", "),
    );
  const phases: FlashpointPhase[] = [];
  const uncertainty = buildUncertaintyQuantification({
    parameters,
    method: "controlled",
  });
  buildScenarioTrajectory({
    parameters,
    uncertainty,
    createdAtIso: "2026-01-01",
    observePhase: (p) => phases.push(p),
  });
  return phases;
}

function peak(phases: FlashpointPhase[], w: Weights, model: Formulation) {
  return Math.max(...phases.map((p) => flashpointIndex(p, w, model)));
}

export function runRobustness(raw: unknown = {}) {
  const settings = robustnessOptions(raw);
  const { seed, samples, spread, threshold } = settings;
  const rng = new SeededRandom(seed);
  const baseline = createBaseParameters();
  const register = keys.map((key) => ({
    key,
    rationale: assumptions[key],
    status: "heuristic" as const,
    nominal: coefficients[key],
    low: coefficients[key] * (1 - spread / 100),
    high: coefficients[key] * (1 + spread / 100),
  }));
  const factors = [
    ...inputs.map(([section, field]) => ({
      key: section + "." + field,
      low: 0.1,
      high: field === "deception_risk" ? 0.6 : 0.9,
    })),
    ...register.map((r) => ({
      key: "coefficient." + r.key,
      low: r.low,
      high: r.high,
    })),
  ];
  const vector = () => factors.map((f) => rng.uniform(f.low, f.high));
  const design = Array.from({ length: samples }, () => ({
    a: vector(),
    b: vector(),
  }));
  function phases(x: number[]) {
    const p = structuredClone(baseline);
    inputs.forEach(([section, field], i) => {
      (p[section] as Record<string, unknown>)[field] = x[i];
    });
    return phasesOf(p);
  }
  function evaluate(x: number[], cached?: FlashpointPhase[]) {
    const pts = cached ?? phases(x);
    const w: Weights = { ...coefficients };
    keys.forEach((key, i) => {
      w[key] = x[inputs.length + i];
    });
    return models.map((m) => peak(pts, w, m));
  }
  const rows = models.map(() => [] as DesignRow[]);
  for (const pair of design) {
    const pts = phases(pair.a);
    const a = evaluate(pair.a, pts),
      b = evaluate(pair.b);
    const hybrids = factors.map((_, i) => {
      const x = pair.a.slice();
      x[i] = pair.b[i];
      return evaluate(x, i >= inputs.length ? pts : undefined);
    });
    models.forEach((_, i) =>
      rows[i].push({ a: a[i], b: b[i], hybrids: hybrids.map((h) => h[i]) }),
    );
  }
  const bootstrapSeed = (seed ^ 0x5a17c921) >>> 0 || 1;
  const sensitivity = models.map((model, i) => {
    const { mean, variance, effects } = jansen(rows[i], bootstrapSeed);
    const deltas = rows[i].flatMap((r, j) => [
      r.a - rows[0][j].a,
      r.b - rows[0][j].b,
    ]);
    const flips = rows[i].reduce(
      (n, r, j) =>
        n +
        Number(r.a >= threshold !== rows[0][j].a >= threshold) +
        Number(r.b >= threshold !== rows[0][j].b >= threshold),
      0,
    );
    return {
      model,
      mean,
      variance,
      threshold_flips: flips,
      mean_absolute_shift:
        deltas.reduce((s, d) => s + Math.abs(d), 0) / deltas.length,
      max_absolute_shift: Math.max(...deltas.map(Math.abs)),
      rankings: effects
        .map((e, j) => ({ key: factors[j].key, ...e }))
        .sort((a, b) => (b.total ?? 0) - (a.total ?? 0)),
    };
  });
  const presets = CONTROLLED_PRESETS.map((p) => {
    const pts = phasesOf(p.parameters);
    const values = models.map((model) => peak(pts, coefficients, model));
    const audit = register.map((c) => {
      const low = peak(pts, { ...coefficients, [c.key]: c.low }, "baseline");
      const high = peak(pts, { ...coefficients, [c.key]: c.high }, "baseline");
      return {
        key: c.key,
        low,
        high,
        flips: low >= threshold !== high >= threshold,
      };
    });
    const tested = [...values, ...audit.flatMap((a) => [a.low, a.high])];
    return {
      id: p.id,
      label: p.label,
      content_hash: p.content_hash,
      values,
      audit,
      min: Math.min(...tested),
      max: Math.max(...tested),
      conclusion:
        Math.min(...tested) >= threshold
          ? "above_or_equal"
          : Math.max(...tested) < threshold
            ? "below"
            : "sensitive",
    };
  });
  const manifest = {
    schema_version: "oasios-robustness-v1",
    engine_version: engine,
    source_sha256: source,
    target: "peak_flashpoint_risk",
    precision: "unrounded five-phase maximum",
    design: "Jansen independent uniform A/B with single-column replacement",
    rng: "Mulberry32",
    ...settings,
    bootstrap_seed: bootstrapSeed,
    bootstrap_replicates: 100,
    paired_cases: 2 * samples,
    evaluations_per_model: samples * (factors.length + 2),
    design_sha256: fingerprint(design),
    baseline,
    factors,
    excluded_from_pooled_stats: true,
    calibrated: false,
  };
  const result = {
    manifest,
    register,
    formulations,
    models,
    sensitivity,
    presets,
  };
  return { ...result, report_sha256: fingerprint(result) };
}
export type RobustnessResult = ReturnType<typeof runRobustness>;
