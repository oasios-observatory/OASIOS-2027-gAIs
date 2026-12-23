import fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { randomUUID } from "node:crypto";

export function writeSnapshot(file, snapshot) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(snapshot), { flag: "wx", flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

if (workerData?.oasiosWriter) {
  parentPort.on("message", snapshot => {
    writeSnapshot(workerData.file, snapshot);
    parentPort.postMessage(true);
  });
}
