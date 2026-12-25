import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { auditFile, inspectSnapshot } from "../snapshotAudit.ts";
import { writeSnapshot } from "../writeSnapshot.mjs";

const seed = "data/seed/oasios_store.json";
const bytes = readFileSync(seed);
function temp() { return mkdtempSync(join(tmpdir(), "oasios-audit-")); }

test("backup is byte-exact and cannot replace another snapshot", t => {
  const dir = temp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const copy = join(dir, "backup.json");
  const result = auditFile(seed, copy);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(readFileSync(copy), bytes);
  if (process.platform !== "win32") assert.equal(statSync(copy).mode & 0o077, 0);
  assert.throws(() => auditFile(seed, copy), { code: "EEXIST" });
  assert.deepEqual(readdirSync(dir), ["backup.json"]);
  assert.deepEqual(auditFile(copy), result);
});

test("malformed and unsupported inputs fail before publication", () => {
  for (const input of ["{", "null", '{"version":2}', '{"version":1,"experiments":{}}']) {
    assert.throws(() => inspectSnapshot(Buffer.from(input)));
  }
});

test("unresolved links and duplicate identifiers block new copies without repair", t => {
  const dir = temp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "broken.json");
  const data = JSON.parse(bytes.toString());
  data.experiments.push(data.experiments[0]);
  data.scenarioSignals[0].signal_id = "__missing__";
  const original = JSON.stringify(data);
  writeFileSync(source, original);
  const result = auditFile(source, join(dir, "copy.json"));
  assert.equal(result.issues.length, 2);
  assert.deepEqual(readdirSync(dir), ["broken.json"]);
  assert.equal(readFileSync(source, "utf8"), original);
});

test("failed serialization and rename preserve prior files and clean temporary files", t => {
  const dir = temp();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "live.json");
  writeSnapshot(file, { revision: 1 });
  assert.throws(() => writeSnapshot(file, { broken: 1n }));
  assert.throws(() => writeSnapshot(file, undefined));
  assert.equal(readFileSync(file, "utf8"), '{"revision":1}');
  assert.throws(() => writeSnapshot(dir, {}));
  writeSnapshot(file, { revision: 2 });
  assert.deepEqual(readdirSync(dir), ["live.json"]);
  assert.equal(readFileSync(file, "utf8"), '{"revision":2}');
});
