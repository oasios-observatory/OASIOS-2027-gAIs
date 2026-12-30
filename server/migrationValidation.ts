import { isDeepStrictEqual } from "node:util";
import { inspectSnapshot } from "./snapshotAudit.ts";
import type { SqlitePersistedSnapshot } from "./sqliteStore.ts";

const optionalCollections = [
  "quantitativeObservations",
  "foresightScorecards",
  "simulationSweeps",
  "sourceGovernanceOverrides",
  "deletedBuiltinFeedIds",
] as const;

function checkLinkPairs(
  name: string,
  rows: Array<{ signal_id?: string; [key: string]: unknown }>,
  ownerField: string,
): void {
  const pairs = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const pair = JSON.stringify([row[ownerField], row.signal_id]);
    if (pairs.has(pair)) throw new Error(`${name}[${index}] duplicate link`);
    pairs.add(pair);
  }
}

export function parseMigrationSource(bytes: Buffer): SqlitePersistedSnapshot {
  const audit = inspectSnapshot(bytes);
  if (audit.issues.length > 0) {
    throw new Error(`Invalid migration snapshot: ${audit.issues[0]}`);
  }

  const snapshot = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  ) as SqlitePersistedSnapshot;
  const allowedKeys = new Set([
    "version", "saved_at", ...Object.keys(audit.counts),
  ]);
  if (Object.keys(snapshot).some(key => !allowedKeys.has(key))) {
    throw new Error("Unknown top-level field in migration snapshot");
  }
  if (typeof snapshot.saved_at !== "string" || !Number.isFinite(Date.parse(snapshot.saved_at))) {
    throw new Error("Invalid saved_at in migration snapshot");
  }

  const experimentByParameterSet = new Map(
    snapshot.parameterSets.map(row => [row.id, row.experiment_id]),
  );
  for (const [index, scenario] of snapshot.scenarios.entries()) {
    if (experimentByParameterSet.get(scenario.parameter_set_id as string) !== scenario.experiment_id) {
      throw new Error(`scenarios[${index}] parameter set belongs to a different experiment`);
    }
  }

  checkLinkPairs("parameterSetSignals", snapshot.parameterSetSignals, "parameter_set_id");
  checkLinkPairs("scenarioSignals", snapshot.scenarioSignals, "scenario_id");

  if (snapshot.deletedBuiltinFeedIds?.some(id => id !== id.trim())) {
    throw new Error("Whitespace around a deleted built-in feed ID would be lost in migration");
  }

  for (const key of optionalCollections) snapshot[key] ??= [];
  return snapshot;
}

function sortedByKey<T>(rows: readonly T[], key: (row: T) => string): T[] {
  return [...rows].sort((left, right) => {
    const a = key(left);
    const b = key(right);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function comparableSnapshot(snapshot: SqlitePersistedSnapshot) {
  // SQLite reads these tables in query order. All other collections retain ord.
  return {
    ...snapshot,
    experiments: sortedByKey(snapshot.experiments, row => row.id),
    parameterSets: sortedByKey(snapshot.parameterSets, row => row.id),
    signals: sortedByKey(snapshot.signals, row => row.id),
    feeds: sortedByKey(snapshot.feeds, row => row.id),
    scenarios: sortedByKey(snapshot.scenarios, row => row.id),
    foresightScorecards: sortedByKey(snapshot.foresightScorecards ?? [], row => row.id),
    deletedBuiltinFeedIds: sortedByKey(snapshot.deletedBuiltinFeedIds ?? [], id => id),
    sourceGovernanceOverrides: sortedByKey(snapshot.sourceGovernanceOverrides ?? [], row => row.slug),
    quantitativeObservations: snapshot.quantitativeObservations ?? [],
    simulationSweeps: snapshot.simulationSweeps ?? [],
  };
}

export function verifyMigrationSnapshot(
  expected: SqlitePersistedSnapshot,
  actual: SqlitePersistedSnapshot,
): void {
  const comparableExpected = comparableSnapshot(expected);
  const comparableActual = comparableSnapshot(actual);
  for (const key of Object.keys(comparableExpected) as Array<keyof typeof comparableExpected>) {
    if (!isDeepStrictEqual(comparableExpected[key], comparableActual[key])) {
      throw new Error(`SQLite migration readback differs in ${key}`);
    }
  }
  if (Object.keys(comparableActual).length !== Object.keys(comparableExpected).length) {
    throw new Error("SQLite migration readback contains unexpected fields");
  }
}
