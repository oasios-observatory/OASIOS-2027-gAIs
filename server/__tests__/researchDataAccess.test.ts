import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { migrateJsonFileToSqlite } from "../sqliteStore.ts";
import { LEGACY_JSON_STORE_FILE_PATH, OasiosStore } from "../store.ts";
import { compareResearchStores, persistResearchCollection, readResearchInput } from "../researchDataAccess.ts";

function fixture(t: test.TestContext, sibling = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-research-access-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, sibling ? "store.json" : "source.json");
  const target = path.join(dir, "store.sqlite");
  fs.copyFileSync(path.resolve("data/seed/oasios_store.json"), source);
  const original = fs.readFileSync(source);
  migrateJsonFileToSqlite(source, target);
  assert.deepEqual(fs.readFileSync(source), original);
  return { dir, source, target, original };
}

function files(dir: string) {
  return new Map(fs.readdirSync(dir).sort().map((name) => [name, fs.readFileSync(path.join(dir, name))]));
}

test("missing SQLite fails without creating it or falling back to sibling JSON", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-research-missing-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.resolve("data/seed/oasios_store.json"), path.join(dir, "store.json"));
  const before = files(dir);
  const target = path.join(dir, "store.sqlite");
  assert.throws(() => readResearchInput(target));
  assert.throws(() => persistResearchCollection(target, "missing", [], []));
  assert.deepEqual(files(dir), before);
});

test("SQLite read is observational and returns stable provenance", (t) => {
  const { dir, target } = fixture(t);
  const before = files(dir);
  const input = readResearchInput(target);
  assert.ok(input.signals.length > 0);
  assert.ok(input.feeds.length > 0);
  assert.ok(input.descriptor.revision);
  for (const digest of [input.descriptor.signals_sha256, input.descriptor.feeds_sha256, input.descriptor.governance_sha256]) {
    assert.match(digest, /^[a-f0-9]{64}$/);
  }
  assert.ok(input.descriptor.mode);
  assert.deepEqual(readResearchInput(target).descriptor, input.descriptor);
  assert.deepEqual(files(dir), before);
});

test("a migrated sibling JSON remains untouched and later divergence blocks access", (t) => {
  const { dir, source, target, original } = fixture(t, true);
  const input = readResearchInput(target);
  assert.deepEqual(fs.readFileSync(source), original);
  const changed = JSON.parse(original.toString("utf8"));
  changed.signals[0].title += " changed outside SQLite";
  fs.writeFileSync(source, JSON.stringify(changed));
  const before = files(dir);
  assert.throws(() => readResearchInput(target));
  assert.throws(() => persistResearchCollection(target, input.descriptor.revision, [], []));
  assert.deepEqual(files(dir), before);
});

test("collection writes deduplicate hashes, update feeds, reject stale revisions and survive reopen", (t) => {
  const { target } = fixture(t);
  const before = readResearchInput(target);
  const signal = { ...before.signals[0], id: "research-access-new-signal", content_hash: "research-access-new-hash" };
  const duplicate = { ...signal, id: "research-access-duplicate" };
  const existing = { ...before.signals[0], id: "research-access-existing-hash" };
  const feed = { ...before.feeds[0], last_synced_at: "2030-01-02T03:04:05.000Z" };
  const result = persistResearchCollection(target, before.descriptor.revision, [signal, duplicate, existing], [feed]);
  assert.equal(result.signals_added, 1);
  assert.equal(result.feeds_updated, 1);
  assert.equal(result.wrote_file, true);
  assert.deepEqual(readResearchInput(result.backup_path!).signals, before.signals);
  const after = readResearchInput(target);
  assert.notEqual(after.descriptor.revision, before.descriptor.revision);
  assert.equal(after.signals.filter((s) => s.content_hash === signal.content_hash).length, 1);
  assert.deepEqual(after.feeds.find((f) => f.id === feed.id), feed);
  assert.throws(() => persistResearchCollection(target, before.descriptor.revision, [], []));
  assert.deepEqual(readResearchInput(target).descriptor, after.descriptor);
});

test("active server writer blocks collection persistence while reads remain available", (t) => {
  const { target } = fixture(t);
  const previousSync = process.env.OASIOS_AUTO_SYNC_ON_START;
  process.env.OASIOS_AUTO_SYNC_ON_START = "false";
  const server = new OasiosStore(target, null);
  try {
    server.ensureSeeded();
    const input = readResearchInput(target);
    const signal = { ...input.signals[0], id: "blocked-signal", content_hash: "blocked-hash" };
    assert.throws(() => persistResearchCollection(target, input.descriptor.revision, [signal], []));
    assert.deepEqual(readResearchInput(target).descriptor, input.descriptor);
  } finally {
    server.close();
    if (previousSync === undefined) delete process.env.OASIOS_AUTO_SYNC_ON_START;
    else process.env.OASIOS_AUTO_SYNC_ON_START = previousSync;
  }
  assert.equal(readResearchInput(target).signals.some((s) => s.id === "blocked-signal"), false);
});

test("legacy-only startup requires explicit import in the isolated test store", () => {
  assert.ok(process.env.NODE_TEST_CONTEXT);
  const dir = path.dirname(LEGACY_JSON_STORE_FILE_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.resolve("data/seed/oasios_store.json"), LEGACY_JSON_STORE_FILE_PATH, fs.constants.COPYFILE_EXCL);
  const before = files(dir);
  assert.throws(() => new OasiosStore().ensureSeeded(), /explicit SQLite migration/);
  assert.deepEqual(files(dir), before);
});

test("comparison exposes changed and missing records without merging", (t) => {
  const { source, target, original, dir } = fixture(t, true);
  assert.equal(compareResearchStores(target).original_source, true);
  const json = JSON.parse(original.toString());
  json.signals[0].title += " edit";
  json.feeds.pop();
  fs.writeFileSync(source, JSON.stringify(json));
  const before = files(dir);
  const report = compareResearchStores(target);
  assert.equal(report.original_source, false);
  assert.equal(report.differences.find(row => row.name === "signals")?.changed, 1);
  assert.equal(report.differences.find(row => row.name === "feeds")?.sqlite_only, 1);
  assert.equal(readResearchInput(source).descriptor.mode, "explicit-json");
  assert.throws(() => new OasiosStore(target, null).ensureSeeded(), /Cannot load/);
  assert.deepEqual(files(dir), before);
});

test("invalid SQLite and interrupted migration fail closed", (t) => {
  const { dir, target } = fixture(t);
  fs.writeFileSync(target + ".migration.lock", "test");
  const before = files(dir);
  assert.throws(() => readResearchInput(target));
  assert.throws(() => persistResearchCollection(target, "invalid", [], []));
  assert.deepEqual(files(dir), before);
  const invalid = path.join(dir, "invalid.sqlite");
  fs.writeFileSync(invalid, "invalid");
  const corrupt = files(dir);
  assert.throws(() => readResearchInput(invalid));
  assert.deepEqual(files(dir), corrupt);
});
