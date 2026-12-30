import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  OasiosSqliteDb,
  migrateJsonFileToSqlite,
  previewJsonMigration,
  inspectOfflineStore,
} from "../sqliteStore.ts";

function fixture(t: test.TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-migration-integrity-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, source: path.join(dir, "source.json"), target: path.join(dir, "target.sqlite") };
}

function snapshot() {
  return {
    version: 1,
    saved_at: "2026-12-01T00:00:00.000Z",
    experiments: [{ id: "e1" }],
    parameterSets: [{ id: "p1", experiment_id: "e1" }],
    signals: [{ id: "s1" }],
    feeds: [{ id: "f1" }],
    parameterSetSignals: [{ parameter_set_id: "p1", signal_id: "s1" }],
    scenarios: [{ id: "c1", experiment_id: "e1", parameter_set_id: "p1" }],
    scenarioSignals: [{ scenario_id: "c1", signal_id: "s1" }],
    validationResults: [{ id: "v1", scenario_id: "c1" }],
  };
}

function writeJson(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function files(dir: string) {
  return fs.readdirSync(dir).sort();
}

test("valid seed with absent optional collections migrates without changing source", (t) => {
  const { source, target } = fixture(t);
  const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
  for (const key of ["quantitativeObservations", "foresightScorecards", "deletedBuiltinFeedIds", "sourceGovernanceOverrides", "simulationSweeps"]) delete seed[key];
  writeJson(source, seed);
  const original = fs.readFileSync(source);
  const result = migrateJsonFileToSqlite(source, target);
  assert.deepEqual(fs.readFileSync(source), original);
  assert.equal(result.counts.experiments, seed.experiments.length);
  assert.equal(result.counts.scenarioSignals, seed.scenarioSignals.length);
  const db = new OasiosSqliteDb(target);
  try {
    assert.equal(db.readSnapshot().signals.length, seed.signals.length);
    assert.equal(db.readSnapshot().quantitativeObservations?.length, 0);
  } finally { db.close(); }
});

test("preview validates without creating or modifying files", (t) => {
  const { dir, source, target } = fixture(t);
  writeJson(source, snapshot());
  const before = fs.readFileSync(source);
  const names = files(dir);
  previewJsonMigration(source, target);
  assert.deepEqual(files(dir), names);
  assert.deepEqual(fs.readFileSync(source), before);
  assert.equal(fs.existsSync(target), false);
  writeJson(source, { ...snapshot(), signals: null });
  const malformed = fs.readFileSync(source);
  assert.throws(() => previewJsonMigration(source, target));
  assert.deepEqual(files(dir), names);
  assert.deepEqual(fs.readFileSync(source), malformed);
});

test("source and destination aliases cannot overwrite the JSON", async (t) => {
  for (const kind of ["same", "relative", "hardlink", "symlink", "source-symlink"] as const) {
    await t.test(kind, (t) => {
      const { dir, source } = fixture(t);
      writeJson(source, snapshot());
      const original = fs.readFileSync(source);
      let input = source;
      let target = source;
      if (kind === "relative") target = path.join(dir, ".", "source.json");
      if (kind === "hardlink") { target = path.join(dir, "alias.sqlite"); fs.linkSync(source, target); }
      if (kind === "symlink") { target = path.join(dir, "alias.sqlite"); fs.symlinkSync(source, target); }
      if (kind === "source-symlink") { input = path.join(dir, "alias.json"); fs.symlinkSync(source, input); }
      const before = files(dir);
      assert.throws(() => migrateJsonFileToSqlite(input, target, { force: true }));
      assert.deepEqual(fs.readFileSync(source), original);
      assert.deepEqual(files(dir), before);
    });
  }
});

test("malformed collections, duplicate identities and dangling links are rejected without writes", async (t) => {
  const cases: Array<[string, unknown]> = [
    ["invalid JSON", "{bad"],
    ["missing required collection", (() => { const s = snapshot(); delete (s as Partial<typeof s>).signals; return s; })()],
    ["malformed required collection", { ...snapshot(), scenarios: {} }],
    ["malformed optional collection", { ...snapshot(), simulationSweeps: null }],
    ["duplicate ID", { ...snapshot(), signals: [{ id: "s1" }, { id: "s1" }] }],
    ["duplicate parameter link", { ...snapshot(), parameterSetSignals: [{ parameter_set_id: "p1", signal_id: "s1" }, { parameter_set_id: "p1", signal_id: "s1" }] }],
    ["duplicate scenario link", { ...snapshot(), scenarioSignals: [{ scenario_id: "c1", signal_id: "s1" }, { scenario_id: "c1", signal_id: "s1" }] }],
    ["dangling parameter link", { ...snapshot(), parameterSetSignals: [{ parameter_set_id: "missing", signal_id: "s1" }] }],
    ["dangling scenario link", { ...snapshot(), scenarioSignals: [{ scenario_id: "c1", signal_id: "missing" }] }],
    ["dangling experiment", { ...snapshot(), scenarios: [{ id: "c1", experiment_id: "missing" }] }],
    ["dangling validation", { ...snapshot(), validationResults: [{ id: "v1", scenario_id: "missing" }] }],
  ];
  for (const [name, data] of cases) {
    await t.test(name, (t) => {
      const { dir, source, target } = fixture(t);
      if (name === "invalid JSON") fs.writeFileSync(source, data as string); else writeJson(source, data);
      const original = fs.readFileSync(source);
      assert.throws(() => previewJsonMigration(source, target));
      assert.throws(() => migrateJsonFileToSqlite(source, target));
      assert.deepEqual(fs.readFileSync(source), original);
      assert.deepEqual(files(dir), ["source.json"]);
    });
  }
});

test("existing destination requires force and force preserves a verified backup", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  const previous = fs.readFileSync(target);
  const next = { ...snapshot(), signals: [{ id: "s1", title: "updated" }] };
  writeJson(source, next);
  const sourceBytes = fs.readFileSync(source);
  assert.throws(() => migrateJsonFileToSqlite(source, target));
  assert.deepEqual(fs.readFileSync(target), previous);
  const result = migrateJsonFileToSqlite(source, target, { force: true });
  assert.ok(result.backup_path);
  assert.deepEqual(fs.readFileSync(result.backup_path), previous);
  assert.deepEqual(fs.readFileSync(source), sourceBytes);
  const db = new OasiosSqliteDb(target);
  try { assert.equal(db.readSnapshot().signals[0].title, "updated"); } finally { db.close(); }
});

test("existing SQLite sidecars block force without changing any file", async (t) => {
  for (const suffix of ["-wal", "-shm"]) {
    await t.test(suffix, (t) => {
      const { dir, source, target } = fixture(t);
      writeJson(source, snapshot());
      migrateJsonFileToSqlite(source, target);
      fs.writeFileSync(target + suffix, "sidecar sentinel");
      const before = new Map(files(dir).map((name) => [name, fs.readFileSync(path.join(dir, name))]));
      assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }));
      assert.deepEqual(files(dir), [...before.keys()]);
      for (const [name, bytes] of before) assert.deepEqual(fs.readFileSync(path.join(dir, name)), bytes);
    });
  }
});

test("dangling destination symlink is rejected", (t) => {
  const { dir, source, target } = fixture(t);
  writeJson(source, snapshot());
  fs.symlinkSync(path.join(dir, "missing.sqlite"), target);
  assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }));
  assert.equal(fs.lstatSync(target).isSymbolicLink(), true);
  assert.equal(fs.existsSync(path.join(dir, "missing.sqlite")), false);
});

test("source changes before commit abort migration and preserve existing destination", (t) => {
  const { dir, source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  const previous = fs.readFileSync(target);
  const originalPersist = OasiosSqliteDb.prototype.persistSnapshot;
  t.mock.method(OasiosSqliteDb.prototype, "persistSnapshot", function (this: OasiosSqliteDb, ...args: Parameters<typeof originalPersist>) {
    const result = originalPersist.apply(this, args);
    fs.appendFileSync(source, "\n ");
    return result;
  });
  assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }));
  assert.deepEqual(fs.readFileSync(target), previous);
  assert.deepEqual(files(dir), ["source.json", "target.sqlite"]);
});

test("write failure preserves source and destination and removes temporary files", (t) => {
  const { dir, source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  const sourceBytes = fs.readFileSync(source);
  const previous = fs.readFileSync(target);
  t.mock.method(OasiosSqliteDb.prototype, "persistSnapshot", () => { throw new Error("simulated disk failure"); });
  assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }));
  assert.deepEqual(fs.readFileSync(source), sourceBytes);
  assert.deepEqual(fs.readFileSync(target), previous);
  assert.deepEqual(files(dir), ["source.json", "target.sqlite"]);
});

test("same-count payload drift fails before publication", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  const read = OasiosSqliteDb.prototype.readSnapshot;
  t.mock.method(OasiosSqliteDb.prototype, "readSnapshot", function (this: OasiosSqliteDb) {
    const result = read.call(this);
    result.signals[0].title = "unexpected change";
    return result;
  });
  assert.throws(() => migrateJsonFileToSqlite(source, target), /readback differs in signals/);
  assert.equal(fs.existsSync(target), false);
});

test("a failed published readback restores the previous database", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  const previous = fs.readFileSync(target);
  writeJson(source, { ...snapshot(), signals: [{ id: "s1", title: "revision" }] });
  const read = OasiosSqliteDb.prototype.readSnapshot;
  t.mock.method(OasiosSqliteDb.prototype, "readSnapshot", function (this: OasiosSqliteDb) {
    const result = read.call(this);
    if (this.filePath === target && result.signals[0].title === "revision") {
      throw Error("publication readback failed");
    }
    return result;
  });
  assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }), /publication readback failed/);
  assert.deepEqual(fs.readFileSync(target), previous);
});

test("competing migration cannot publish while the first writer owns the destination", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  const persist = OasiosSqliteDb.prototype.persistSnapshot;
  let attempted = false;
  t.mock.method(OasiosSqliteDb.prototype, "persistSnapshot", function (
    this: OasiosSqliteDb, ...args: Parameters<typeof persist>
  ) {
    if (!attempted) {
      attempted = true;
      assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }), { code: "EEXIST" });
      assert.equal(fs.existsSync(target), false);
    }
    persist.apply(this, args);
  });
  migrateJsonFileToSqlite(source, target);
  assert.ok(attempted);
});

test("a live OASIOS writer blocks replacement", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  const active = new OasiosSqliteDb(target);
  try {
    assert.throws(() => migrateJsonFileToSqlite(source, target, { force: true }), /sidecar/);
    assert.equal(active.getCounts().signals, 1);
  } finally {
    active.close();
  }
});

test("rollback never removes a competing replacement after publication", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  const read = OasiosSqliteDb.prototype.readSnapshot;
  t.mock.method(OasiosSqliteDb.prototype, "readSnapshot", function (this: OasiosSqliteDb) {
    if (this.filePath === target) {
      fs.renameSync(target, target + ".moved");
      fs.writeFileSync(target, "other writer");
      throw Error("read failed");
    }
    return read.call(this);
  });
  assert.throws(() => migrateJsonFileToSqlite(source, target), /rollback unsafe/);
  assert.equal(fs.readFileSync(target, "utf8"), "other writer");
});

test("offline verification rejects a symlink to a SQLite store", (t) => {
  const { source, target } = fixture(t);
  writeJson(source, snapshot());
  migrateJsonFileToSqlite(source, target);
  fs.symlinkSync(target, target + ".alias");
  assert.throws(() => inspectOfflineStore(target + ".alias"), /regular file/);
});
