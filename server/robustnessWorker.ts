import { parentPort, workerData } from "node:worker_threads";
import { runRobustness } from "./robustness.ts";
if (parentPort) parentPort.postMessage(runRobustness(workerData));
