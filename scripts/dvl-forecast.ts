import { readFileSync, writeFileSync } from "node:fs";
import {
  registerWeeklyForecasts,
  resolveWeeklyForecasts,
  scoreWeeklyForecasts,
} from "../server/dvlForecastRunner.ts";
import type { DvlModelId } from "../server/dvlModels.ts";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const val = args[i + 1];
    if (val === undefined || val.startsWith("--")) {
      flags[key] = "true";
    } else {
      flags[key] = val;
      i += 1;
    }
  }
  return flags;
}

function loadSnapshots(filePath: string): WeeklySnapshotV1[] {
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  if (Array.isArray(parsed)) return parsed as WeeklySnapshotV1[];
  if (parsed && typeof parsed === "object" && "schema_version" in parsed) {
    return [parsed as WeeklySnapshotV1];
  }
  throw new Error(`Expected WeeklySnapshotV1 object or array in ${filePath}`);
}

try {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  if (command === "register") {
    const ledgerPath = flags.ledger;
    const snapshotsPath = flags.snapshots;
    const targetWeek = flags["target-week"];
    const cutoffAt = flags.cutoff;
    const recordedAt = flags["recorded-at"] ?? new Date().toISOString();
    if (!ledgerPath || !snapshotsPath || !targetWeek || !cutoffAt) {
      throw new Error(
        "Usage: dvl-forecast register --ledger FILE --snapshots FILE --target-week YYYY-Www --cutoff ISO [--recorded-at ISO] [--categories a,b] [--models m1,m2]"
      );
    }
    const categories = flags.categories
      ? flags.categories.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    const models = flags.models
      ? (flags.models.split(",").map((s) => s.trim()).filter(Boolean) as DvlModelId[])
      : undefined;
    const result = registerWeeklyForecasts({
      ledgerPath,
      snapshots: loadSnapshots(snapshotsPath),
      targetWeek,
      cutoffAt,
      recordedAt,
      categories,
      models,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "resolve") {
    const ledgerPath = flags.ledger;
    const snapshotPath = flags.snapshot;
    const resolvedAt = flags["resolved-at"] ?? new Date().toISOString();
    if (!ledgerPath || !snapshotPath) {
      throw new Error(
        "Usage: dvl-forecast resolve --ledger FILE --snapshot FILE [--resolved-at ISO]"
      );
    }
    const snapshots = loadSnapshots(snapshotPath);
    if (snapshots.length !== 1) {
      throw new Error("resolve expects --snapshot pointing to a single WeeklySnapshotV1 JSON object");
    }
    const result = resolveWeeklyForecasts({
      ledgerPath,
      targetSnapshot: snapshots[0],
      resolvedAt,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "score") {
    const ledgerPath = flags.ledger;
    if (!ledgerPath) {
      throw new Error("Usage: dvl-forecast score --ledger FILE [--out FILE]");
    }
    const report = scoreWeeklyForecasts({ ledgerPath });
    const json = JSON.stringify(report, null, 2) + "\n";
    if (flags.out) {
      writeFileSync(flags.out, json, { mode: 0o600 });
    }
    console.log(json);
  } else {
    throw new Error(
      "Usage: dvl-forecast register|resolve|score [options]"
    );
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
