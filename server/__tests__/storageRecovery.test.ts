import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OasiosStore } from "../store.ts";

function fixture(t: test.TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-storage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "store.json");
}

test("unreadable snapshots survive repeated startup attempts", t => {
  const file = fixture(t);
  fs.writeFileSync(file + ".seed", '{"experiments":[]}');
  for (const raw of ["{", "{}", '{"experiments":null}']) {
    fs.writeFileSync(file, raw);
    const store = new OasiosStore(file, file + ".seed");
    for (let i = 0; i < 2; i++) assert.throws(() => store.ensureSeeded(), /Cannot load/);
    assert.equal(fs.readFileSync(file, "utf8"), raw);
  }
});

test("empty experiment list and last queued changes survive restart", async t => {
  const file = fixture(t);
  const store = new OasiosStore(file);
  store.enableBackgroundWrites();
  store.saveToDisk();
  await Promise.resolve();
  store.deletedBuiltinFeedIds.add("test-feed");
  store.saveToDisk();
  await store.flush();
  const reopened = new OasiosStore(file);
  reopened.ensureSeeded();
  assert.equal(reopened.experiments.size, 0);
  assert.ok(reopened.deletedBuiltinFeedIds.has("test-feed"));
});

test("write failures reach callers and stop subsequent background writes", async t => {
  const file = fixture(t);
  fs.mkdirSync(file);
  const store = new OasiosStore(file);
  assert.throws(() => store.saveToDisk());
  store.enableBackgroundWrites();
  store.saveToDisk();
  await assert.rejects(store.flush(), /Store write failed/);
  assert.throws(() => store.saveToDisk(), /Store write failed/);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["store.json"]);
});
