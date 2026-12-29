import {readFileSync, writeFileSync} from "node:fs";
import {appendForecastEvent, listDueForecasts, readForecastEvaluationInput, verifyForecastRegistry} from "../server/forecastRegistry.ts";
import {evaluateForecasts} from "../src/utils/forecastEvaluation.ts";

try {
  const [action, path, ...args] = process.argv.slice(2);
  if (path && args.length === 1 && (action === "register" || action === "amend" || action === "resolve")) {
    const entry = appendForecastEvent(path, action, JSON.parse(readFileSync(args[0], "utf8")));
    console.log(JSON.stringify(entry));
  } else if (path && action === "verify" && args.length <= 1) {
    console.log(JSON.stringify(verifyForecastRegistry(path, args[0])));
  } else if (path && action === "due" && args.length >= 1 && args.length <= 2) {
    const windowDays = args[1] !== undefined ? Number(args[1]) : 30;
    console.log(JSON.stringify(listDueForecasts(path, args[0], windowDays), null, 2));
  } else if (path && (action === "export" || action === "evaluate") && args.length === 3) {
    const [cutoff, asOf, output] = args;
    const {cards, head} = readForecastEvaluationInput(path, cutoff, asOf);
    const result = action === "export" ? cards : {...evaluateForecasts(cards, cutoff, asOf), registry_head: head};
    writeFileSync(output, JSON.stringify(result, null, 2) + "\n", {flag: "wx", mode: 0o600});
    console.log(`Processed ${cards.length} registered scorecards`);
  } else {
    throw Error("Usage: forecast-registry register|amend|resolve LEDGER INPUT.json (v1) | verify LEDGER [EXPECTED_HEAD] (v1+v2) | due LEDGER AS_OF [WINDOW_DAYS] (v1+v2) | export|evaluate LEDGER CUTOFF AS_OF OUT.json (v1)");
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
