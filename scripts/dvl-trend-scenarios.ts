import fs from "node:fs";
import path from "node:path";
import type { DirectionBenchmarkGateSummary } from "../server/dvlD5Gate.ts";
import type { DvlTrendReportV1 } from "../server/dvlTrends.ts";
import { generateTrendScenarioFamily } from "../server/trendScenarioEngine.ts";
import { loadTrendMappingRules } from "../server/trendScenarioRules.ts";
import type { ParameterConfig } from "../server/types.ts";

const USAGE =
  "Usage: dvl-trend-scenarios --trend-report <d4.json> --baseline <params.json> --out <family.json> [--benchmark-dataset <dataset.json>] [--benchmark <summary.json>] [--rules <rules.json>] [--seed 42] [--allow-unvalidated-what-if]";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return;
  }
  const trendReportPath = parseFlag(args, "--trend-report");
  const baselinePath = parseFlag(args, "--baseline");
  const outPath = parseFlag(args, "--out");
  const rulesPath = parseFlag(args, "--rules");
  const benchmarkPath = parseFlag(args, "--benchmark");
  const benchmarkDatasetPath = parseFlag(args, "--benchmark-dataset");
  const seed = Number(parseFlag(args, "--seed") ?? "42");
  const allowUnvalidatedWhatIf = args.includes("--allow-unvalidated-what-if");

  if (!trendReportPath || !baselinePath || !outPath) {
    throw new Error(USAGE);
  }

  if (benchmarkPath && !benchmarkDatasetPath && !allowUnvalidatedWhatIf) {
    throw new Error(
      "Refusing bare --benchmark summary without --benchmark-dataset <oasios-direction-benchmark-v1.json>. Live validated D5 generation requires verifying the benchmark dataset artifact."
    );
  }

  const trendReport = JSON.parse(
    fs.readFileSync(path.resolve(trendReportPath), "utf8")
  ) as DvlTrendReportV1;
  const baselineParameters = JSON.parse(
    fs.readFileSync(path.resolve(baselinePath), "utf8")
  ) as ParameterConfig;
  const benchmarkDataset = benchmarkDatasetPath
    ? (JSON.parse(fs.readFileSync(path.resolve(benchmarkDatasetPath), "utf8")) as unknown)
    : undefined;
  const benchmarkSummary = benchmarkPath
    ? (JSON.parse(
        fs.readFileSync(path.resolve(benchmarkPath), "utf8")
      ) as DirectionBenchmarkGateSummary)
    : null;
  const { rules, rules_sha256 } = loadTrendMappingRules(rulesPath);

  const family = generateTrendScenarioFamily({
    baselineParameters,
    randomSeed: Number.isFinite(seed) ? Math.trunc(seed) : 42,
    trendReport,
    rules,
    rulesSha256: rules_sha256,
    benchmarkDataset,
    benchmarkSummary,
    allowUnvalidatedWhatIf,
  });

  const resolvedOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, JSON.stringify(family, null, 2) + "\n", "utf8");
  console.log(
    JSON.stringify(
      {
        out: resolvedOut,
        source_benchmark_sha256: family[0]?.source_benchmark_sha256 ?? null,
        variants: family.map((s) => ({
          variant: s.variant,
          validation_gate_status: s.validation_gate_status,
          changes: s.parameter_change_trace.length,
          scenario_sha256: s.scenario_sha256,
        })),
      },
      null,
      2
    )
  );
}

try {
  main();
} catch (err) {
  console.error("dvl-trend-scenarios failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
