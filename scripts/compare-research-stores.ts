import { compareResearchStores, operationalStore } from "../server/researchDataAccess.ts";

const report = compareResearchStores(process.argv[2] ?? operationalStore);
console.log(JSON.stringify(report, null, 2));
if (!report.original_source) process.exitCode = 1;
