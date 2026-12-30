import { withSourceGovernanceOverrides } from "../server/feedConnectors.ts";
import { runOntologySwitchoverComparison } from "../server/ontologySwitchover.ts";
import { readResearchInput } from "../server/researchDataAccess.ts";

const args = process.argv.slice(2);
const storeFlagIndex = args.indexOf("--store");
let storePath: string | undefined;
if (storeFlagIndex !== -1) {
  storePath = args[storeFlagIndex + 1];
  if (!storePath || storePath.startsWith("--")) {
    throw new Error("--store requires a SQLite or JSON file path.");
  }
  args.splice(storeFlagIndex, 2);
}
const minPassArg = args[0] ? Number(args[0]) : 1.0;
const input = readResearchInput(storePath);
const report = await withSourceGovernanceOverrides(input.governance, () =>
  runOntologySwitchoverComparison({
    signals: input.signals,
    agreedMinGatePassRate: Number.isFinite(minPassArg) ? minPassArg : 1.0,
    countPerMethod: 2,
  })
);
console.log(JSON.stringify({ ...report, research_input: input.descriptor }, null, 2));
