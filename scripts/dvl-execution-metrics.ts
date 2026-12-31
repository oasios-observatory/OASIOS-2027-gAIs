import fs from "node:fs";
import path from "node:path";
import {
  summarizeResearchExecution,
  verifyExecutionLedger,
} from "../server/executionMetrics.ts";
import { readResearchInput } from "../server/researchDataAccess.ts";
import { assertSnapshotBinding, type WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function usage(): string {
  return [
    "Usage:",
    "  node --import tsx scripts/dvl-execution-metrics.ts summary [--dvl <dir>] [--store <sqlite>]",
    "  node --import tsx scripts/dvl-execution-metrics.ts verify --ledger <execution_events.jsonl>",
  ].join("\n");
}

function parseFlags(args: string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (!key.startsWith("--")) {
      throw new Error(`Unexpected argument: ${key}`);
    }
    const value = args[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for flag ${key}`);
    }
    if (flags.has(key)) {
      throw new Error(`Duplicate flag ${key}`);
    }
    flags.set(key, value);
    i += 1;
  }
  return flags;
}

function loadSnapshots(snapshotsDir: string): WeeklySnapshotV1[] {
  if (!fs.existsSync(snapshotsDir)) return [];
  const files = fs
    .readdirSync(snapshotsDir)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort();
  return files.map((file) => {
    const snap = JSON.parse(fs.readFileSync(path.join(snapshotsDir, file), "utf8")) as WeeklySnapshotV1;
    assertSnapshotBinding(snap, file.slice(0, -5));
    return snap;
  });
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command) throw new Error(usage());
  const flags = parseFlags(rest);

  if (command === "verify") {
    const ledger = flags.get("--ledger") ?? path.resolve("data/dvl/execution_events.jsonl");
    console.log(JSON.stringify(verifyExecutionLedger(ledger), null, 2));
    return;
  }

  if (command === "summary") {
    const dvlDir = path.resolve(flags.get("--dvl") ?? "data/dvl");
    const storePath = flags.get("--store");
    const sourceAttempts = storePath ? readResearchInput(storePath).sourceAttempts : null;
    const summary = summarizeResearchExecution({
      executionLedgerPath: path.join(dvlDir, "execution_events.jsonl"),
      snapshots: loadSnapshots(path.join(dvlDir, "snapshots")),
      forecastRegistryPath: path.join(dvlDir, "dvl_forecast_registry.jsonl"),
      topicPoolPath: path.join(dvlDir, "topic_pool.jsonl"),
      hypothesisLedgerPath: path.join(dvlDir, "hypotheses.jsonl"),
      sourceAttempts,
    });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${command}\n${usage()}`);
}

try {
  main();
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
}
