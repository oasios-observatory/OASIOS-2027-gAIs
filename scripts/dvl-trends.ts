import fs from "node:fs";
import path from "node:path";
import { analyzeDvlTrends, recomputeTrendReportSha256, type DvlTrendReportV1 } from "../server/dvlTrends.ts";
import { loadSourcePanel } from "../server/sourcePanel.ts";
import type { SignalRecord } from "../server/types.ts";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

function loadSnapshotsFromDir(dirPath: string): WeeklySnapshotV1[] {
  const resolved = path.resolve(dirPath);
  const files = fs
    .readdirSync(resolved)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map(
    (f) => JSON.parse(fs.readFileSync(path.join(resolved, f), "utf8")) as WeeklySnapshotV1
  );
}

function loadSignalsFromStore(storePath?: string): SignalRecord[] {
  if (!storePath) return [];
  const raw = JSON.parse(fs.readFileSync(path.resolve(storePath), "utf8")) as {
    signals?: SignalRecord[];
  };
  return Array.isArray(raw.signals) ? raw.signals : [];
}

function printUsage(): void {
  console.log(
    [
      "Usage:",
      "  dvl-trends analyze --snapshots <dir> --out <report.json> [--store <oasios_store.json>] [--panel <source_panel.json>] [--metric eligible_event_count|category:<name>] [--include-advanced]",
      "  dvl-trends verify --report <report.json> --snapshots <dir> [--store <oasios_store.json>] [--panel <source_panel.json>] [--include-advanced]",
    ].join("\n")
  );
}

function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
    printUsage();
    return;
  }
  const [command, ...args] = rawArgs;
  if (command === "analyze") {
    const snapshotsDir = parseFlag(args, "--snapshots");
    const outPath = parseFlag(args, "--out");
    if (!snapshotsDir || !outPath) {
      throw new Error(
        "Usage: dvl-trends analyze --snapshots <dir> --out <report.json> [--store <oasios_store.json>] [--panel <source_panel.json>] [--metric eligible_event_count|category:<name>] [--include-advanced]"
      );
    }
    const metric = parseFlag(args, "--metric") ?? "eligible_event_count";
    const storePath = parseFlag(args, "--store");
    const panelPath = parseFlag(args, "--panel");
    const includeAdvanced = args.includes("--include-advanced");

    const snapshots = loadSnapshotsFromDir(snapshotsDir);
    const signals = loadSignalsFromStore(storePath);
    const panel = panelPath ? loadSourcePanel(panelPath).panel : undefined;

    const report = analyzeDvlTrends({
      snapshots,
      signals,
      panel,
      metric,
      includeAdvanced,
    });

    const resolvedOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log(
      JSON.stringify(
        {
          out: resolvedOut,
          status: report.status,
          comparable_weeks: report.comparable_weeks,
          trend_sha256: report.trend_sha256,
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "verify") {
    const reportPath = parseFlag(args, "--report");
    const snapshotsDir = parseFlag(args, "--snapshots");
    if (!reportPath || !snapshotsDir) {
      throw new Error(
        "Usage: dvl-trends verify --report <report.json> --snapshots <dir> [--store <oasios_store.json>] [--panel <source_panel.json>] [--include-advanced]"
      );
    }
    const saved = JSON.parse(fs.readFileSync(path.resolve(reportPath), "utf8")) as DvlTrendReportV1;
    const savedDigest = recomputeTrendReportSha256(saved);
    if (savedDigest !== saved.trend_sha256) {
      throw new Error(
        `Trend report internal hash mismatch: expected ${saved.trend_sha256}, got ${savedDigest}`
      );
    }

    const snapshots = loadSnapshotsFromDir(snapshotsDir);
    const signals = loadSignalsFromStore(parseFlag(args, "--store"));
    const panelPath = parseFlag(args, "--panel");
    const panel = panelPath ? loadSourcePanel(panelPath).panel : undefined;

    const rebuilt = analyzeDvlTrends({
      snapshots,
      signals,
      panel,
      metric: saved.metric,
      panelVersion: saved.reference_versions.panel_version ?? undefined,
      classifierVersion: saved.reference_versions.classifier_version ?? undefined,
      dedupVersion: saved.reference_versions.dedup_version ?? undefined,
      includeAdvanced: args.includes("--include-advanced") || saved.acceleration.status === "ok",
    });

    if (rebuilt.trend_sha256 !== saved.trend_sha256) {
      throw new Error(
        `Snapshot replay mismatch: saved trend_sha256=${saved.trend_sha256}, rebuilt=${rebuilt.trend_sha256}`
      );
    }

    console.log(JSON.stringify({ verified: true, trend_sha256: rebuilt.trend_sha256 }, null, 2));
    return;
  }

  throw new Error(
    "Usage: dvl-trends analyze|verify ... (pass --snapshots <dir> and --out|--report <file>)"
  );
}

try {
  main();
} catch (err) {
  console.error("dvl-trends failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
