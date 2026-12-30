import fs from "node:fs";
import path from "node:path";
import type { DirectionBenchmarkGateSummary } from "../server/dvlD5Gate.ts";
import type { DvlTrendReportV1 } from "../server/dvlTrends.ts";
import { generateTrendScenarioFamily } from "../server/trendScenarioEngine.ts";
import { loadTrendMappingRules } from "../server/trendScenarioRules.ts";
import type { ParameterConfig } from "../server/types.ts";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: dvl-trend-scenarios --trend-report <d4.json> --baseline <params.json> --out <family.json> [--benchmark <summary.json>] [--rules <rules.json>] [--seed 42] [--allow-unvalidated-what-if]"
    );
    return;
  }
  const trendReportPath = parseFlag(args, "--trend-report");
  const baselinePath = parseFlag(args, "--baseline");
  const outPath = parseFlag(args, "--out");
  const rulesPath = parseFlag(args, "--rules");
  const benchmarkPath = parseFlag(args, "--benchmark");
  const seed = Number(parseFlag(args, "--seed") ?? "42");
  const allowUnvalidatedWhatIf = args.includes("--allow-unvalidated-what-if");

  if (!trendReportPath || !baselinePath || !outPath) {
    throw new Error(
      "Usage: dvl-trend-scenarios --trend-report <d4.json> --baseline <params.json> --out <family.json> [--benchmark <summary.json>] [--rules <rules.json>] [--seed 42] [--allow-unvalidated-what-if]"
    );
  }

  const trendReport = JSON.parse(
    fs.readFileSync(path.resolve(trendReportPath), "utf8")
  ) as DvlTrendReportV1;
  const baselineParameters = JSON.parse(
    fs.readFileSync(path.resolve(baselinePath), "utf8")
  ) as ParameterConfig;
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
