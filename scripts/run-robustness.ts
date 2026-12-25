import { readFileSync } from "node:fs";
import { runRobustness } from "../server/robustness.ts";
import { fingerprint } from "../server/researchIntegrity.ts";
try {
  const args = process.argv.slice(2);
  if (args[0] === "--verify" && args.length === 2) {
    const report = JSON.parse(readFileSync(args[1], "utf8"));
    if (report?.manifest?.schema_version !== "oasios-robustness-v1")
      throw Error("Unknown report format");
    const replay = runRobustness(report.manifest);
    if (fingerprint(replay) !== fingerprint(report))
      throw Error(
        "Replay differs. Check report content, engine version and study source.",
      );
    console.log("Reproduced report " + replay.report_sha256);
  } else {
    if (args.length > 4 || args.includes("--verify"))
      throw Error(
        "Expected seed, samples, spread and threshold, or --verify report.json",
      );
    const [seed, samples, spread, threshold] = args.map(Number);
    console.log(
      JSON.stringify(
        runRobustness({ seed, samples, spread, threshold }),
        null,
        2,
      ),
    );
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
