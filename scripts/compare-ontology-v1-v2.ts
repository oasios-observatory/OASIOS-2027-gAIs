import fs from "node:fs";
import path from "node:path";
import { runOntologySwitchoverComparison } from "../server/ontologySwitchover.ts";
import type { SignalRecord } from "../server/types.ts";

function loadLocalSignals(): SignalRecord[] {
  const candidates = [
    path.resolve(process.cwd(), "data", "processed", "oasios_store.json"),
    path.resolve(process.cwd(), "data", "seed", "oasios_store.json"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as {
        signals?: SignalRecord[];
      };
      if (Array.isArray(parsed.signals) && parsed.signals.length > 0) {
        return parsed.signals;
      }
    }
  }
  return [];
}

const minPassArg = process.argv[2] ? Number(process.argv[2]) : 1.0;
const report = await runOntologySwitchoverComparison({
  signals: loadLocalSignals(),
  agreedMinGatePassRate: Number.isFinite(minPassArg) ? minPassArg : 1.0,
  countPerMethod: 2,
});
console.log(JSON.stringify(report, null, 2));
