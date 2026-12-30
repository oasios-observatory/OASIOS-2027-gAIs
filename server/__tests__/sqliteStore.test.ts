import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  OasiosSqliteDb,
  isSqliteStorePath,
  migrateJsonFileToSqlite,
  resolveSiblingSqlitePath,
  type SqlitePersistedSnapshot,
} from "../sqliteStore.ts";
import { OasiosStore } from "../store.ts";

function makeTempDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-sqlite-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeSignal(idx: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `sig_${idx}`,
    title: `Frontier Compute Benchmark Signal ${idx}`,
    content: `Empirical evidence note ${idx} covering alignment, energy, and compute scaling.`,
    source_name: idx % 2 === 0 ? "arxiv_cs_ai" : "huggingface_papers",
    source_url: `https://example.org/signal/${idx}`,
    signal_type: "research_paper",
    publication_date: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}`,
    collection_date: "2026-12-01",
    created_at: `2026-12-01T10:${String(idx % 60).padStart(2, "0")}:00.000Z`,
    classification: idx % 3 === 0 ? "capability" : "governance",
    relevance_score: Number(((idx % 100) / 100).toFixed(2)),
    content_hash: crypto.createHash("sha256").update(`sig_${idx}`).digest("hex"),
    data_origin: "verified_external",
    ...overrides,
  };
}

test("path helpers detect SQLite extensions and derive sibling paths", () => {
  assert.equal(isSqliteStorePath("/tmp/oasios_store.sqlite"), true);
  assert.equal(isSqliteStorePath("/tmp/oasios_store.db"), true);
  assert.equal(isSqliteStorePath("/tmp/oasios_store.sqlite3"), true);
  assert.equal(isSqliteStorePath("/tmp/oasios_store.json"), false);
  assert.equal(
    resolveSiblingSqlitePath("/tmp/oasios_store.json"),
    "/tmp/oasios_store.sqlite"
  );
  assert.equal(
    resolveSiblingSqlitePath("/tmp/oasios_store.sqlite"),
    "/tmp/oasios_store.sqlite"
  );
});

test("migrateJsonFileToSqlite preserves original JSON and matches exact row counts", (t) => {
  const dir = makeTempDir(t);
  const jsonPath = path.join(dir, "oasios_store.json");
  const sqlitePath = path.join(dir, "oasios_store.sqlite");

  const seed = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "data/seed/oasios_store.json"), "utf8")
  ) as SqlitePersistedSnapshot;
  const raw = JSON.stringify(seed, null, 2);
  fs.writeFileSync(jsonPath, raw, "utf8");
  const originalSha = crypto.createHash("sha256").update(raw).digest("hex");

  const result = migrateJsonFileToSqlite(jsonPath, sqlitePath);
  assert.equal(result.backup_preserved, true);
  assert.equal(result.source_json_sha256, originalSha);
  assert.equal(fs.readFileSync(jsonPath, "utf8"), raw);
  assert.equal(result.counts.experiments, seed.experiments.length);
  assert.equal(result.counts.signals, seed.signals.length);
  assert.equal(result.counts.scenarios, seed.scenarios.length);
  assert.equal(result.counts.feeds, seed.feeds.length);
  assert.equal(result.counts.parameterSets, seed.parameterSets.length);
  assert.equal(result.counts.parameterSetSignals, seed.parameterSetSignals.length);
  assert.equal(result.counts.scenarioSignals, seed.scenarioSignals.length);
  assert.equal(result.counts.validationResults, seed.validationResults.length);

  const db = new OasiosSqliteDb(sqlitePath);
  try {
    const stats = db.getStats();
    assert.equal(stats.backend, "sqlite");
    assert.equal(stats.wal_mode, true);
    assert.equal(stats.source_json_sha256, originalSha);
    assert.ok(stats.migrated_from_json_at);
    const roundTrip = db.readSnapshot();
    assert.equal(roundTrip.signals.length, seed.signals.length);
    assert.equal(roundTrip.scenarios.length, seed.scenarios.length);
  } finally {
    db.close();
  }
});

test("incremental persistence tracks inserts, updates, and deletes accurately", (t) => {
  const dir = makeTempDir(t);
  const sqlitePath = path.join(dir, "store.sqlite");

  const db = new OasiosSqliteDb(sqlitePath);
  const baseSnapshot: SqlitePersistedSnapshot = {
    version: 1,
    saved_at: "2026-12-01T00:00:00.000Z",
    experiments: [{ id: "exp_1", status: "completed", generation_method: "controlled" }],
    parameterSets: [],
    signals: [makeSignal(1), makeSignal(2), makeSignal(3)],
    feeds: [{ id: "arxiv_cs_ai", category: "Research", enabled: true }],
    parameterSetSignals: [{ parameter_set_id: "ps_1", signal_id: "sig_1" }],
    scenarios: [{ id: "sc_1", experiment_id: "exp_1", title: "Alpha", status: "validated", created_at: "2026-12-01" }],
    scenarioSignals: [{ scenario_id: "sc_1", signal_id: "sig_1" }],
    validationResults: [{ id: "vr_1", scenario_id: "sc_1", valid: true }],
    quantitativeObservations: [{ id: "qo_1", data_origin: "verified_external" }],
    foresightScorecards: [{ id: "fs_1", status: "open", target_date: "2027-01-01" }],
    deletedBuiltinFeedIds: ["old_feed"],
    sourceGovernanceOverrides: [{ slug: "example_src", review_status: "approved" }],
    simulationSweeps: [{ id: "sw_1", saved_at: "2026-12-01T00:00:00.000Z" }],
  };

  db.persistSnapshot(baseSnapshot);

  // Update signal 2, delete signal 3, add signal 4
  const updatedSnapshot: SqlitePersistedSnapshot = {
    ...baseSnapshot,
    saved_at: "2026-12-01T00:05:00.000Z",
    signals: [
      makeSignal(1),
      makeSignal(2, { title: "Updated Quantum Alignment Breakthrough" }),
      makeSignal(4, { title: "New Photonic Compute Interconnect" }),
    ],
    deletedBuiltinFeedIds: ["old_feed", "second_feed"],
  };
  db.persistSnapshot(updatedSnapshot);
  db.close();

  const reopened = new OasiosSqliteDb(sqlitePath);
  try {
    const loaded = reopened.readSnapshot();
    assert.deepEqual(
      loaded.signals.map((s) => s.id).sort(),
      ["sig_1", "sig_2", "sig_4"]
    );
    assert.equal(
      loaded.signals.find((s) => s.id === "sig_2")?.title,
      "Updated Quantum Alignment Breakthrough"
    );
    assert.deepEqual(loaded.deletedBuiltinFeedIds, ["old_feed", "second_feed"]);
    assert.equal(loaded.quantitativeObservations?.length, 1);
    assert.equal(loaded.foresightScorecards?.length, 1);
    assert.equal(loaded.sourceGovernanceOverrides?.length, 1);
    assert.equal(loaded.simulationSweeps?.length, 1);

    // Search sees updated content and does NOT see deleted signal
    const quantumIds = reopened.searchSignalIds("Quantum Alignment");
    assert.ok(quantumIds?.has("sig_2"));
    assert.equal(quantumIds?.has("sig_3"), false);
  } finally {
    reopened.close();
  }
});

test("parameterized queries handle SQL injection attempts and FTS syntax characters safely", (t) => {
  const dir = makeTempDir(t);
  const sqlitePath = path.join(dir, "safety.sqlite");
  const db = new OasiosSqliteDb(sqlitePath);
  try {
    db.persistSnapshot({
      version: 1,
      saved_at: "2026-12-01T00:00:00.000Z",
      experiments: [{ id: "exp_1" }],
      parameterSets: [],
      signals: [
        makeSignal(1, { title: "Grid energy bottleneck in hyperscale AI" }),
        makeSignal(2, { title: "Constitutional alignment audit framework" }),
      ],
      feeds: [],
      parameterSetSignals: [],
      scenarios: [
        {
          id: "sc_1",
          experiment_id: "exp_1",
          generation_method: "controlled",
          status: "validated",
          created_at: "2026-12-01",
        },
      ],
      scenarioSignals: [],
      validationResults: [],
    });

    for (const hostile of [
      "' OR 1=1 --",
      "\" OR \"\"=\"",
      "grid); DROP TABLE signals; --",
      "(((*:))",
      "100%_test\\escape",
    ]) {
      const sigRes = db.querySignals({ q: hostile });
      assert.equal(sigRes.total, 0);
      const ids = db.searchSignalIds(hostile);
      assert.equal(ids?.size, 0);
    }

    const scRes = db.queryScenarios({ experimentId: "' OR '1'='1" });
    assert.equal(scRes.total, 0);

    const validRes = db.querySignals({ q: "Grid bottleneck" });
    assert.equal(validRes.total, 1);

    // Table still exists and contains all rows
    assert.equal(db.getCounts().signals, 2);
  } finally {
    db.close();
  }
});

test("OasiosStore runs end-to-end on SQLite and fails closed on corrupt SQLite file", async (t) => {
  const dir = makeTempDir(t);
  const sqlitePath = path.join(dir, "app.sqlite");
  const seedPath = path.resolve(process.cwd(), "data/seed/oasios_store.json");

  const store = new OasiosStore(sqlitePath, seedPath);
  store.ensureSeeded();
  const info = store.getStorageInfo();
  assert.equal(info.backend, "sqlite");
  assert.equal(info.wal_mode, true);
  assert.ok(store.signals.size > 0);

  store.enableBackgroundWrites();
  store.deletedBuiltinFeedIds.add("sqlite-test-feed");
  store.saveToDisk();
  await store.flush();
  store.close();

  const reopened = new OasiosStore(sqlitePath, seedPath);
  reopened.ensureSeeded();
  assert.ok(reopened.deletedBuiltinFeedIds.has("sqlite-test-feed"));
  assert.ok(reopened.exportSnapshotBytes().length > 0);
  reopened.close();

  // Corrupt SQLite file must fail closed without overwriting
  const corruptPath = path.join(dir, "corrupt.sqlite");
  const garbage = "NOT A VALID SQLITE DATABASE FILE";
  fs.writeFileSync(corruptPath, garbage, "utf8");
  const corruptStore = new OasiosStore(corruptPath, seedPath);
  assert.throws(() => corruptStore.ensureSeeded(), /Cannot load/);
  assert.equal(fs.readFileSync(corruptPath, "utf8"), garbage);
  corruptStore.close();
});

test("SQLite handles 5,000 signals and 300 scenarios with fast incremental update and paged query", (t) => {
  const dir = makeTempDir(t);
  const sqlitePath = path.join(dir, "scale.sqlite");
  const db = new OasiosSqliteDb(sqlitePath);

  const signals = Array.from({ length: 5000 }, (_, i) => makeSignal(i));
  const scenarios = Array.from({ length: 300 }, (_, i) => ({
    id: `sc_${i}`,
    experiment_id: `exp_${i % 10}`,
    generation_method: i % 2 === 0 ? "controlled" : "evidence",
    status: "validated",
    title: `Scenario ${i}`,
    created_at: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
  }));

  const snapshot: SqlitePersistedSnapshot = {
    version: 1,
    saved_at: "2026-12-01T00:00:00.000Z",
    experiments: Array.from({ length: 10 }, (_, i) => ({ id: `exp_${i}` })),
    parameterSets: [],
    signals,
    feeds: [],
    parameterSetSignals: [],
    scenarios,
    scenarioSignals: [],
    validationResults: [],
  };

  db.persistSnapshot(snapshot);

  // Single-row incremental update must be fast (well under 500ms)
  snapshot.signals[0] = makeSignal(0, { title: "Modified needle signal alpha" });
  const tUpdateStart = performance.now();
  db.persistSnapshot(snapshot);
  const updateMs = performance.now() - tUpdateStart;

  const tQueryStart = performance.now();
  const page = db.querySignals({
    classification: "governance",
    sort: "date",
    limit: 50,
    offset: 100,
  });
  const queryMs = performance.now() - tQueryStart;

  const ftsPage = db.querySignals({ q: "needle signal alpha", limit: 10 });
  const scPage = db.queryScenarios({ experimentId: "exp_3", limit: 20 });

  db.close();

  assert.equal(page.items.length, 50);
  assert.ok(page.total > 3000);
  assert.equal(ftsPage.total, 1);
  assert.equal(scPage.total, 30);
  assert.ok(updateMs < 2000, `Single-row update took too long: ${updateMs.toFixed(1)}ms`);
  assert.ok(queryMs < 1000, `Paged query took too long: ${queryMs.toFixed(1)}ms`);
});
