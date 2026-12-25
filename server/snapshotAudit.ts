import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { publishCopy } from "./writeSnapshot.mjs";

const required = ["experiments", "parameterSets", "signals", "feeds", "scenarios",
  "validationResults", "parameterSetSignals", "scenarioSignals"];
const optional = ["quantitativeObservations", "foresightScorecards", "simulationSweeps",
  "sourceGovernanceOverrides", "deletedBuiltinFeedIds"];
const references: Record<string, Record<string, string>> = {
  parameterSets: { experiment_id: "experiments" },
  scenarios: { experiment_id: "experiments", parameter_set_id: "parameterSets" },
  validationResults: { scenario_id: "scenarios" },
  parameterSetSignals: { parameter_set_id: "parameterSets", signal_id: "signals" },
  scenarioSignals: { scenario_id: "scenarios", signal_id: "signals" },
};

// Inspect raw bytes without starting the store, migrating records or contacting services.
export function inspectSnapshot(bytes: Buffer) {
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (data?.version !== 1) throw Error("Expected a version 1 server snapshot");
  const counts: Record<string, number> = {};
  const ids = new Map<string, Set<string>>();
  const issues: string[] = [];
  for (const name of [...required, ...optional.filter(key => key in data)]) {
    const rows = data[name];
    if (!Array.isArray(rows)) throw Error("Invalid collection " + name);
    counts[name] = rows.length;
    const seen = new Set<string>();
    ids.set(name, seen);
    for (const [index, row] of rows.entries()) {
      if (name === "deletedBuiltinFeedIds") {
        if (typeof row !== "string" || !row.trim() || seen.has(row)) {
          issues.push(name + "[" + index + "] invalid or duplicate ID");
        }
        seen.add(row);
        continue;
      }
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw Error("Invalid row in " + name);
      }
      if (name === "parameterSetSignals" || name === "scenarioSignals") continue;
      const id = name === "sourceGovernanceOverrides" ? row.slug : row.id;
      if (typeof id !== "string" || !id.trim() || seen.has(id)) {
        issues.push(name + "[" + index + "] missing or duplicate ID");
      }
      seen.add(id);
    }
  }
  for (const [name, fields] of Object.entries(references)) {
    for (const [index, row] of data[name].entries()) {
      for (const [field, target] of Object.entries(fields)) {
        if (!ids.get(target)?.has(row[field])) issues.push(name + "[" + index + "] unresolved " + field);
      }
    }
  }
  return { sha256: createHash("sha256").update(bytes).digest("hex"), counts, issues };
}

export function auditFile(source: string, destination?: string) {
  const bytes = readFileSync(source);
  const result = inspectSnapshot(bytes);
  if (destination && !result.issues.length) {
    publishCopy(destination, bytes);
    if (!readFileSync(destination).equals(bytes)) throw Error("Backup verification failed");
  }
  return result;
}
