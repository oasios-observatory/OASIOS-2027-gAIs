import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSourceAttempt, isPanelFeed, type SourceAttempt } from "../sourceAttempts.ts";
import { freezeWeeklySnapshot } from "../weeklySnapshot.ts";
import { computeSourcePanelSha256, loadSourcePanel } from "../sourcePanel.ts";
import { migrateJsonFileToSqlite, OasiosSqliteDb } from "../sqliteStore.ts";
import { readResearchInput, persistResearchCollection } from "../researchDataAccess.ts";
import { runScheduledCollection } from "../scheduledCollector.ts";

const loaded = loadSourcePanel();
const panel = { ...loaded.panel, sources: [loaded.panel.sources.find(s => s.tier === "core")!] };
const panelSha256 = computeSourcePanelSha256(panel);
const start = "2026-12-14T00:00:00.000Z";
const cutoff = "2026-12-22T00:00:00.000Z";
function attempt(overrides: Partial<SourceAttempt> = {}) {
  return createSourceAttempt({
    feed_id: panel.sources[0].feed_id, run_id: "first", status: "ok", fetched: 0,
    started_at: start, completed_at: start, recorded_at: start, panel_sha256: panelSha256,
    ...overrides,
  });
}
function freeze(sourceAttempts: SourceAttempt[]) {
  return freezeWeeklySnapshot({
    isoWeek: "2026-W51", signals: [], sourceAttempts, panel, panelSha256, frozenAt: cutoff,
  });
}
function fixture(t: test.TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-attempts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "store.sqlite");
  const copy = path.join(dir, "seed.json");
  fs.copyFileSync("data/seed/oasios_store.json", copy);
  migrateJsonFileToSqlite(copy, file);
  return file;
}

test("only a genuine matching success within the inclusive window establishes weekly coverage", () => {
  const ignored = [
    attempt({ run_id: "prior", started_at: "2026-12-13T23:59:59.999Z" }),
    attempt({ run_id: "late", recorded_at: "2026-12-22T00:00:00.001Z" }),
    attempt({ run_id: "different", panel_sha256: loaded.panel_sha256 }),
    attempt({ run_id: "outside", feed_id: "outside" }),
  ];
  const error = attempt({ run_id: "failure", status: "error", recorded_at: cutoff });
  const skipped = attempt({ run_id: "skip", status: "skipped" });
  assert.deepEqual(freeze(ignored), freeze([]));
  const missing = freeze([error, skipped]);
  assert.equal(missing.completeness, "incomplete");
  assert.deepEqual(missing.missing_sources, [error.feed_id]);
  const ok = attempt();
  const retry = attempt({ run_id: "retry", started_at: cutoff, completed_at: cutoff, recorded_at: cutoff });
  const result = freeze([ok, error, skipped, retry, ok]);
  assert.equal(result.completeness, "complete");
  assert.deepEqual(result.by_source_status, { ok: 2, error: 1, skipped: 1 });
  assert.equal(result.source_attempt_hashes?.length, 4);
  assert.deepEqual(result, freeze([retry, skipped, error, ok]));
  assert.notEqual(result.snapshot_sha256, freeze([ok, error, skipped, attempt({ ...retry, fetched: 1 })]).snapshot_sha256);
  assert.throws(() => freeze([{ ...error, status: "ok" }]), /integrity/);
  assert.throws(() => freeze([ok, attempt({ status: "error" })]), /Conflicting/);
  assert.throws(() => attempt({ completed_at: "2026-02-30T12:00:00Z" }), /Invalid/);
  assert.throws(() => attempt({ completed_at: cutoff }), /Invalid/);
});

test("legacy read is observational and conflicting attempts roll back the entire SQLite write", t => {
  const file = fixture(t);
  const legacy = new DatabaseSync(file);
  legacy.exec("DROP TABLE source_attempts");
  legacy.close();
  const bytes = fs.readFileSync(file);
  assert.deepEqual(readResearchInput(file).sourceAttempts, []);
  assert.deepEqual(fs.readFileSync(file), bytes);
  const db = new OasiosSqliteDb(file);
  const row = attempt();
  try {
    const snapshot = db.readSnapshot();
    db.persistSnapshot(snapshot, { sourceAttempts: [row, row] });
    const saved = readResearchInput(file);
    assert.deepEqual(saved.sourceAttempts, [row]);
    snapshot.feeds[0].enabled = !snapshot.feeds[0].enabled;
    assert.throws(() => db.persistSnapshot(snapshot, {
      sourceAttempts: [attempt({ run_id: "next" }), attempt({ status: "error" })],
    }), /collision/);
    assert.deepEqual(readResearchInput(file).descriptor, saved.descriptor);
  } finally {
    db.close();
  }
  const raw = new DatabaseSync(file);
  try {
    assert.throws(() => raw.prepare("INSERT OR REPLACE INTO source_attempts VALUES (?, ?, ?)")
      .run(row.run_id, row.feed_id, JSON.stringify(attempt({ status: "error" }))), /append-only/);
    assert.throws(() => raw.exec("DELETE FROM source_attempts"), /append-only/);
    assert.throws(() => raw.exec("UPDATE source_attempts SET payload='{}'"), /append-only/);
  } finally {
    raw.close();
  }
  assert.deepEqual(readResearchInput(file).sourceAttempts, [row]);
});

test("a scheduled dry run cannot supply coverage, persistence binds history to the digest and revision", async t => {
  const file = fixture(t);
  const input = readResearchInput(file);
  const feed = input.feeds.find(f => f.id === panel.sources[0].feed_id)!;
  assert.equal(input.feeds.filter(f => isPanelFeed(f, loaded.panel)).length, loaded.panel.sources.length);
  assert.equal(isPanelFeed({ ...feed, kind: "github" }, loaded.panel), false);
  assert.equal(isPanelFeed({ ...feed, url: feed.url + "?other" }, loaded.panel), false);
  const result = await runScheduledCollection({
    feeds: [feed], researchInput: input.descriptor, panel: loaded.panel, panelSha256: loaded.panel_sha256,
    existingContentHashes: new Set(), now: new Date("2025-01-02T12:00:00Z"),
    syncFn: async () => ({
      results: [{ feed_id: feed.id, name: feed.name, status: "ok", fetched: 0, error: null }],
      updated_feeds: [feed], fetched_signals: [],
    }),
  });
  assert.deepEqual(readResearchInput(file).sourceAttempts, []);
  const revision = input.descriptor.revision;
  assert.throws(() => persistResearchCollection(file, revision, [], [feed],
    { ...result.digest, run_id: "tamper" }), /digest/);
  assert.deepEqual(readResearchInput(file).descriptor, input.descriptor);
  const body = { ...result.digest, started_at: "2025-02-30T00:00:00Z" };
  const { digest_sha256: ignored, ...unsigned } = body;
  void ignored;
  body.digest_sha256 = createHash("sha256").update(canonicalJson(unsigned)).digest("hex");
  assert.throws(() => persistResearchCollection(file, revision, [], [feed], body), /digest timestamps/);
  const persisted = persistResearchCollection(file, revision, [], [feed], result.digest);
  assert.equal(persisted.attempts_added, 1);
  const after = readResearchInput(file);
  assert.notEqual(after.descriptor.revision, revision);
  assert.equal(after.sourceAttempts[0].digest_sha256, result.digest.digest_sha256);
  assert.equal(after.sourceAttempts[0].status, "ok");
  assert.equal(after.sourceAttempts[0].fetched, 0);
  assert.throws(() => persistResearchCollection(file, revision, [], [feed], result.digest), /Stale/);
});

test("stateful batch and single sync preserve prior successes, failures and run identity", async t => {
  const { OasiosStore } = await import("../store.ts");
  const file = fixture(t);
  const original = process.env.OASIOS_AUTO_SYNC_ON_START;
  process.env.OASIOS_AUTO_SYNC_ON_START = "false";
  const store = new OasiosStore(file, null, async feed => {
    if (feed.id === "deepmind_blog") throw Error("private failure detail");
    return [];
  });
  try {
    store.ensureSeeded();
    await store.syncEnabledFeeds({ feedIds: ["openai_news", "deepmind_blog"] });
    const batch = store.researchInput().sourceAttempts;
    assert.deepEqual(batch.map(a => a.status), ["error", "ok"]);
    assert.equal(batch[0].run_id, batch[1].run_id);
    assert.equal(JSON.stringify(batch).includes("private failure detail"), false);
    store.enableBackgroundWrites();
    await assert.rejects(store.syncFeed("deepmind_blog"), /private failure/);
    await store.syncFeed("arxiv_cs_ai", { arxivQuery: "custom" });
    store.deleteFeed("openai_news");
    await store.flush();
  } finally {
    store.close();
    if (original === undefined) delete process.env.OASIOS_AUTO_SYNC_ON_START;
    else process.env.OASIOS_AUTO_SYNC_ON_START = original;
  }
  const history = readResearchInput(file).sourceAttempts;
  assert.equal(history.length, 3);
  assert.equal(new Set(history.map(row => row.run_id)).size, 2);
  assert.equal(history.filter(row => row.status === "ok").length, 1);
});
