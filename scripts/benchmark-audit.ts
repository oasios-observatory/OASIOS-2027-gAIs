import { readFileSync } from "node:fs";
import { auditBenchmark } from "../server/benchmarkAudit.ts";

try {
  const [path, flag, ...rest] = process.argv.slice(2);
  if (!path || (flag !== undefined && flag !== "--heldout") || rest.length) {
    throw Error("Usage: tsx scripts/benchmark-audit.ts <dataset.json> [--heldout]");
  }
  const input: unknown = JSON.parse(readFileSync(path, "utf8"));
  console.log(JSON.stringify(auditBenchmark(input, { includeHeldout: flag === "--heldout" }), null, 2));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
