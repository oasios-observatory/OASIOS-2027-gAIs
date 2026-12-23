import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getInstalledOllamaModelDigest, resolveOllamaConfig } from "../server/ollamaClient.ts";
import { executeExperimentStateless } from "../server/pipelineStateless.ts";
import type { GenerationMethod, ParameterConfig } from "../server/types.ts";

export type ComparisonMetricKey =
  | "agentic_autonomy"
  | "alignment_maturity"
  | "human_agency_preservation"
  | "deception_risk"
  | "horizon_years"
  | "strategic_decisiveness";

export const COMPARISON_METRICS: readonly ComparisonMetricKey[] = [
  "agentic_autonomy",
  "alignment_maturity",
  "human_agency_preservation",
  "deception_risk",
  "horizon_years",
  "strategic_decisiveness",
];

export interface ComparisonScenarioLike {
  structured_data: ParameterConfig;
}

export interface ComparisonRunnerInput {
  method: GenerationMethod;
  seed: number;
  count: number;
  model: string;
  temperature: number;
  use_ollama: boolean;
}

export interface ComparisonRunnerOutput {
  scenarios: ComparisonScenarioLike[];
  elapsed_ms: number;
}

export type ComparisonRunner = (
  input: ComparisonRunnerInput
) => Promise<ComparisonRunnerOutput>;

export interface MethodComparisonRunSummary {
  method: GenerationMethod;
  seed: number;
  scenario_count: number;
  elapsed_ms: number;
  metric_means: Record<ComparisonMetricKey, number>;
}

export interface MethodComparisonMetricDiff {
  metric: ComparisonMetricKey;
  method_a: GenerationMethod;
  method_b: GenerationMethod;
  mean_a: number;
  mean_b: number;
  mean_diff: number;
  ci95_low: number;
  ci95_high: number;
  includes_zero: boolean;
  n_seeds: number;
}

export interface MethodComparisonResult {
  schema_version: "1.0";
  model: string;
  temperature: number;
  count_per_run: number;
  seeds: number[];
  methods: GenerationMethod[];
  bootstrap_resamples: number;
  runs: MethodComparisonRunSummary[];
  pairwise_diffs: MethodComparisonMetricDiff[];
  confounders: {
    model_confounded: false;
    fixed_model: string;
    fixed_temperature: number;
    seeds: number[];
    note: string;
  };
}

export interface ControlledComparisonOptions {
  model: string;
  temperature: number;
  methods: GenerationMethod[];
  seeds: number[];
  count_per_run: number;
  use_ollama?: boolean;
  bootstrap_resamples?: number;
}

export function loadDefaultComparisonSeeds(): number {
  try {
    const raw = readFileSync(path.resolve("config/experiments.json"), "utf8");
    const parsed = JSON.parse(raw) as { default_comparison_seeds?: unknown };
    const value = Number(parsed.default_comparison_seeds);
    if (Number.isFinite(value) && value >= 1) {
      return Math.trunc(value);
    }
  } catch {
    // Fall back to default 5 when config cannot be read.
  }
  return 5;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function extractMetric(s: ComparisonScenarioLike, key: ComparisonMetricKey): number {
  const d = s.structured_data;
  switch (key) {
    case "agentic_autonomy":
      return d.ai_architecture.agentic_autonomy;
    case "alignment_maturity":
      return d.alignment_and_control.alignment_maturity;
    case "human_agency_preservation":
      return d.human_ai_relationship.human_agency_preservation;
    case "deception_risk":
      return d.alignment_and_control.deception_risk;
    case "horizon_years":
      return d.ai_capability_progression.horizon_years;
    case "strategic_decisiveness":
      return d.asi_emergence.strategic_decisiveness;
  }
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapMeanDiffCi95(
  valuesA: number[],
  valuesB: number[],
  resamples = 1000,
  rngSeed = 20261219
): { mean_a: number; mean_b: number; mean_diff: number; ci95_low: number; ci95_high: number; includes_zero: boolean } {
  const meanA = mean(valuesA);
  const meanB = mean(valuesB);
  const diff = meanA - meanB;
  if (valuesA.length === 0 || valuesB.length === 0) {
    return {
      mean_a: round4(meanA),
      mean_b: round4(meanB),
      mean_diff: round4(diff),
      ci95_low: round4(diff),
      ci95_high: round4(diff),
      includes_zero: true,
    };
  }

  const rng = mulberry32(rngSeed);
  const diffs: number[] = [];
  const paired = valuesA.length === valuesB.length;
  for (let r = 0; r < resamples; r++) {
    if (paired) {
      let sum = 0;
      const n = valuesA.length;
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(rng() * n);
        sum += valuesA[idx] - valuesB[idx];
      }
      diffs.push(sum / n);
    } else {
      let sumA = 0;
      for (let i = 0; i < valuesA.length; i++) {
        sumA += valuesA[Math.floor(rng() * valuesA.length)];
      }
      let sumB = 0;
      for (let i = 0; i < valuesB.length; i++) {
        sumB += valuesB[Math.floor(rng() * valuesB.length)];
      }
      diffs.push(sumA / valuesA.length - sumB / valuesB.length);
    }
  }
  diffs.sort((a, b) => a - b);
  const lowIdx = Math.max(0, Math.floor(0.025 * (diffs.length - 1)));
  const highIdx = Math.min(diffs.length - 1, Math.ceil(0.975 * (diffs.length - 1)));
  const low = diffs[lowIdx];
  const high = diffs[highIdx];
  return {
    mean_a: round4(meanA),
    mean_b: round4(meanB),
    mean_diff: round4(diff),
    ci95_low: round4(low),
    ci95_high: round4(high),
    includes_zero: low <= 0 && high >= 0,
  };
}

async function defaultRunner(input: ComparisonRunnerInput): Promise<ComparisonRunnerOutput> {
  const start = Date.now();
  const result = await executeExperimentStateless({
    name: `Method Comparison · ${input.method} · ${input.model} · Seed ${input.seed}`,
    generation_method: input.method,
    count: input.count,
    random_seed: input.seed,
    signals: [],
    use_ollama: input.use_ollama,
    model: input.model,
    temperature: input.temperature,
  });
  return {
    scenarios: result.scenarios,
    elapsed_ms: Date.now() - start,
  };
}

export async function runControlledMethodComparison(
  options: ControlledComparisonOptions,
  runner: ComparisonRunner = defaultRunner
): Promise<MethodComparisonResult> {
  const bootstrapResamples = Math.max(100, Math.trunc(options.bootstrap_resamples ?? 1000));
  const useOllama = options.use_ollama ?? true;
  const runs: MethodComparisonRunSummary[] = [];

  for (const seed of options.seeds) {
    for (const method of options.methods) {
      const output = await runner({
        method,
        seed,
        count: options.count_per_run,
        model: options.model,
        temperature: options.temperature,
        use_ollama: useOllama,
      });
      const metricMeans = {} as Record<ComparisonMetricKey, number>;
      for (const metric of COMPARISON_METRICS) {
        metricMeans[metric] = round4(mean(output.scenarios.map((s) => extractMetric(s, metric))));
      }
      runs.push({
        method,
        seed,
        scenario_count: output.scenarios.length,
        elapsed_ms: output.elapsed_ms,
        metric_means: metricMeans,
      });
    }
  }

  const pairwiseDiffs: MethodComparisonMetricDiff[] = [];
  for (let i = 0; i < options.methods.length; i++) {
    for (let j = i + 1; j < options.methods.length; j++) {
      const methodA = options.methods[i];
      const methodB = options.methods[j];
      const runsA = runs.filter((r) => r.method === methodA);
      const runsB = runs.filter((r) => r.method === methodB);
      for (const metric of COMPARISON_METRICS) {
        const valsA = runsA.map((r) => r.metric_means[metric]);
        const valsB = runsB.map((r) => r.metric_means[metric]);
        const stats = bootstrapMeanDiffCi95(
          valsA,
          valsB,
          bootstrapResamples,
          20261219 + i * 97 + j * 31 + COMPARISON_METRICS.indexOf(metric) * 13
        );
        pairwiseDiffs.push({
          metric,
          method_a: methodA,
          method_b: methodB,
          ...stats,
          n_seeds: Math.min(valsA.length, valsB.length),
        });
      }
    }
  }

  return {
    schema_version: "1.0",
    model: options.model,
    temperature: options.temperature,
    count_per_run: options.count_per_run,
    seeds: [...options.seeds],
    methods: [...options.methods],
    bootstrap_resamples: bootstrapResamples,
    runs,
    pairwise_diffs: pairwiseDiffs,
    confounders: {
      model_confounded: false,
      fixed_model: options.model,
      fixed_temperature: options.temperature,
      seeds: [...options.seeds],
      note: `Controlled design: all methods run with fixed model=${options.model}, temperature=${options.temperature}, and matched seeds [${options.seeds.join(", ")}].`,
    },
  };
}

function parseArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const eq = process.argv.find((a) => a.startsWith(prefix));
  if (eq) return eq.slice(prefix.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith("--")) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const VALID_METHODS = new Set<GenerationMethod>([
  "speculative",
  "evidence_based",
  "genetic",
  "multi_asi",
]);

async function main(): Promise<void> {
  const cfg = resolveOllamaConfig();
  const model = parseArg("model") || cfg.pipeline_default_model;
  const tempRaw = parseArg("temperature");
  const temperature =
    tempRaw !== undefined && Number.isFinite(Number(tempRaw))
      ? Number(tempRaw)
      : cfg.temperature;
  const defaultK = loadDefaultComparisonSeeds();
  const seedCount = Math.max(1, Math.trunc(Number(parseArg("seeds") || defaultK)));
  const baseSeed = Math.trunc(Number(parseArg("base-seed") || 500));
  const countPerRun = Math.max(1, Math.trunc(Number(parseArg("count") || 5)));
  const bootstrapResamples = Math.max(100, Math.trunc(Number(parseArg("bootstrap") || 1000)));
  const useOllama = parseArg("use-ollama") !== "false";
  const rawMethods = (parseArg("methods") || "speculative,evidence_based")
    .split(",")
    .map((m) => m.trim())
    .filter((m): m is GenerationMethod => VALID_METHODS.has(m as GenerationMethod));
  const methods: GenerationMethod[] =
    rawMethods.length >= 2 ? rawMethods : ["speculative", "evidence_based"];
  const seeds = Array.from({ length: seedCount }, (_, idx) => baseSeed + idx);

  if (useOllama) {
    const probe = await getInstalledOllamaModelDigest(model, 2500);
    if (!probe.reachable) {
      console.error(
        `Ollama is not reachable for model "${model}" at ${cfg.host}: ${probe.error ?? "unreachable"}. Pass --use-ollama=false to run deterministically.`
      );
      process.exit(1);
    }
  }

  console.log(
    `Running controlled method comparison: model=${model}, T=${temperature}, methods=${methods.join(",")}, seeds=${seeds.join(",")}, count=${countPerRun}`
  );
  const start = Date.now();
  const result = await runControlledMethodComparison({
    model,
    temperature,
    methods,
    seeds,
    count_per_run: countPerRun,
    use_ollama: useOllama,
    bootstrap_resamples: bootstrapResamples,
  });
  const elapsedSec = Math.round(((Date.now() - start) / 1000) * 10) / 10;
  console.log(`Completed in ${elapsedSec}s`);
  console.log(JSON.stringify(result, null, 2));
}

const isMain =
  Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
