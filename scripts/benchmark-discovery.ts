import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { evaluateBenchmark } from "../src/utils/discoveryBenchmark.ts";
const [file, split = "development"] = process.argv.slice(2);
if (split !== "development" && split !== "heldout")
  throw Error("Choose development or heldout");
const path = file ?? "config/benchmarks/discovery-challenge-v1.json";
const raw = readFileSync(path);
const result = evaluateBenchmark(JSON.parse(raw.toString()), split);
console.log(
  JSON.stringify(
    {
      schema_version: "discovery-benchmark-v1",
      dataset: path,
      dataset_sha256: createHash("sha256").update(raw).digest("hex"),
      engine_version: JSON.parse(readFileSync("package.json", "utf8")).version,
      notice: file
        ? "Supplied labels. Review independence and adjudication require external verification."
        : "Synthetic development examples. No independent human validation.",
      ...result,
    },
    null,
    2,
  ),
);
