import fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { randomUUID } from "node:crypto";

function publish(file, contents, replace) {
  const temp = file + "." + randomUUID() + ".tmp";
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, contents);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (replace) fs.renameSync(temp, file);
    else fs.linkSync(temp, file); // Atomic create-only publication, even with competing writers.
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export function writeSnapshot(file, snapshot) {
  publish(file, JSON.stringify(snapshot), true);
}

export function publishCopy(file, bytes) {
  publish(file, bytes, false);
}

if (workerData?.oasiosWriter) {
  parentPort.on("message", snapshot => {
    writeSnapshot(workerData.file, snapshot);
    parentPort.postMessage(true);
  });
}
