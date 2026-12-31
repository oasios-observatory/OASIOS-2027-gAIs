import { createSourceAttempt, scheduledAttempts } from "./sourceAttempts.ts";
import { loadSourcePanel } from "./sourcePanel.ts";
import type { ScheduledDigest } from "./scheduledCollector.ts";
import { publishCopy } from "./writeSnapshot.mjs";
import { RULES_VERSION } from "./weeklySnapshot.ts";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { OasiosSqliteDb } from "./sqliteStore.ts";
import { getBuiltinSourceGovernanceRegistry, type FeedSourceRecord, type SourceGovernanceOverride } from "./feedConnectors.ts";
import type { SignalRecord } from "./types.ts";

export const operationalStore = path.resolve("data/processed/oasios_store.sqlite");
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const digest = (value: unknown) => hash(canonicalJson(value));
const sibling = (file: string) => file.slice(0, -path.extname(file).length) + ".json";

function isPidDead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === "ESRCH";
  }
}

export function retireStaleWriterLock(file: string): boolean {
  const lock = file + ".writer.lock";
  try {
    const existingRaw = fs.readFileSync(lock, "utf8");
    const existing = JSON.parse(existingRaw) as { pid?: unknown; token?: unknown };
    if (
      typeof existing?.pid === "number" &&
      Number.isInteger(existing.pid) &&
      existing.pid > 0 &&
      existing.pid !== process.pid &&
      typeof existing.token === "string" &&
      existing.token.length > 0 &&
      isPidDead(existing.pid) &&
      fs.readFileSync(lock, "utf8") === existingRaw
    ) {
      fs.unlinkSync(lock);
      console.warn(`[OASIOS] Retired stale SQLite writer lock from dead PID ${existing.pid}.`);
      return true;
    }
  } catch {
    // Missing, unparseable, or legacy lock: fail closed.
  }
  return false;
}

export function acquireStoreWriter(file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Unsafe SQLite writer path");
  const lock = file + ".writer.lock";
  const token = randomUUID();
  const payload = JSON.stringify({
    token,
    pid: process.pid,
    started_at: new Date().toISOString(),
  });
  try {
    fs.writeFileSync(lock, payload, { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "EEXIST") throw err;
    if (!retireStaleWriterLock(file)) throw err;
    fs.writeFileSync(lock, payload, { flag: "wx", mode: 0o600 });
  }
  function release() {
    process.off("exit", release);
    if (fs.existsSync(lock) && fs.readFileSync(lock, "utf8") === payload) fs.unlinkSync(lock);
  }
  process.once("exit", release);
  if (fs.existsSync(file + ".migration.lock")) {
    release();
    throw Error("Migration active");
  }
  return release;
}

export function checkLegacy(file: string, sourceHash: string | null) {
  const legacy = sibling(file);
  if (fs.lstatSync(legacy, { throwIfNoEntry: false }) && hash(fs.readFileSync(legacy)) !== sourceHash) {
    throw Error("Unverified sibling JSON. Preserve both stores and reconcile offline.");
  }
}

function committed(file: string) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw Error("Unsafe SQLite input");
  const live = fs.existsSync(file + "-wal") && fs.existsSync(file + "-shm");
  function check() {
    if (fs.existsSync(file + ".migration.lock") || fs.existsSync(file + "-journal") ||
        fs.existsSync(file + "-wal") !== live || fs.existsSync(file + "-shm") !== live ||
        fs.statSync(file).ino !== stat.ino || (!live && fs.statSync(file).mtimeMs !== stat.mtimeMs)) {
      throw Error("Unstable SQLite input");
    }
  }
  check();
  const db = new OasiosSqliteDb(file, live ? "live" : true);
  try {
    if (db.getMeta("schema_version") !== "1" || db.getMeta("snapshot_version") !== "1" || !db.getMeta("saved_at")) throw Error("Unsupported or empty SQLite store");
    const snapshot = db.readSnapshot();
    check();
    return { snapshot, sourceAttempts: db.readSourceAttempts(), sourceHash: db.getMeta("source_json_sha256") };
  } finally {
    db.close();
  }
}

export function compareResearchStores(file: string) {
  const { snapshot, sourceHash } = committed(file);
  const bytes = fs.readFileSync(sibling(file));
  const legacy = JSON.parse(bytes.toString());
  const differences = Object.entries(snapshot).flatMap(([name, records]) => {
    if (!Array.isArray(records)) return [];
    const index = (rows: Array<{ id?: string; slug?: string }>) =>
      new Map(rows.map(row => [row.id ?? row.slug ?? digest(row), digest(row)]));
    const old = index(legacy[name] ?? []);
    const current = index(records as Array<{ id?: string; slug?: string }>);
    return [{ name, sqlite: records.length, json: legacy[name]?.length ?? 0,
      sqlite_only: [...current.keys()].filter(id => !old.has(id)).length,
      json_only: [...old.keys()].filter(id => !current.has(id)).length,
      changed: [...current].filter(([id, value]) => old.has(id) && old.get(id) !== value).length }];
  });
  return { original_source: sourceHash === hash(bytes), differences };
}

export function readResearchInput(file = operationalStore) {
  file = path.resolve(file);
  const json = /\.json$/i.test(file);
  const raw = json ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
  const data = json ? undefined : committed(file);
  if (data) checkLegacy(file, data.sourceHash);
  const snapshot = data?.snapshot ?? raw;
  const signals: SignalRecord[] = snapshot.signals ?? [];
  const feeds: FeedSourceRecord[] = snapshot.feeds ?? [];
  const governance: SourceGovernanceOverride[] = snapshot.sourceGovernanceOverrides ?? [];
  if ((!snapshot.signals && !snapshot.feeds) || ![signals, feeds, governance].every(Array.isArray)) {
    throw Error("Invalid research collections");
  }
  const sourceAttempts = data?.sourceAttempts ?? [];
  const governance_sha256 = digest([getBuiltinSourceGovernanceRegistry(), governance]);
  const store_id = hash(fs.realpathSync(file));
  const descriptor = {
    mode: json ? "explicit-json" : "sqlite",
    store_id, schema_version: json ? snapshot.version ?? null : "1",
    revision: digest([store_id, snapshot, governance_sha256, sourceAttempts]),
    attempts_sha256: digest(sourceAttempts),
    signals_sha256: digest(signals), feeds_sha256: digest(feeds), governance_sha256,
    saved_at: snapshot.saved_at ?? null,
    selection_version: "committed-v1", weekly_rules_version: RULES_VERSION,
  };
  return { signals, feeds, governance, sourceAttempts, descriptor, read_at: new Date().toISOString() };
}

export function persistResearchCollection(file: string, revision: string, incoming: SignalRecord[], updates: FeedSourceRecord[], collection?: ScheduledDigest) {
  fs.statSync(file);
  const release = acquireStoreWriter(file);
  try {
    const input = readResearchInput(file);
    if (input.descriptor.mode !== "sqlite" || input.descriptor.revision !== revision) throw Error("Stale or invalid collection revision");
    const hashes = new Set(input.signals.map(s => s.content_hash));
    const ids = new Set(input.signals.map(s => s.id));
    const added = incoming.filter(s => {
      if (hashes.has(s.content_hash)) return false;
      if (!s.content_hash || !s.id || ids.has(s.id)) throw Error("Invalid or conflicting signal");
      hashes.add(s.content_hash);
      ids.add(s.id);
      return true;
    });
    const feeds = new Map(input.feeds.map(f => [f.id, f]));
    let changed = 0;
    for (const feed of updates) {
      if (!feeds.has(feed.id)) throw Error("Unknown feed");
      if (digest(feeds.get(feed.id)) !== digest(feed)) changed++;
      feeds.set(feed.id, feed);
    }
    const panel = collection ? loadSourcePanel() : undefined;
    if (collection && collection.research_input?.revision !== revision) throw Error("Digest revision mismatch");
    // Reject mismatched provenance before creating a backup or opening a writer.
    const candidates = collection && panel
      ? scheduledAttempts(collection, input.feeds, panel.panel, panel.panel_sha256, new Date().toISOString())
      : [];
    const wrote_file = !!(added.length || changed || candidates.length);
    let attempts_added = 0;
    let backup_path: string | null = null;
    if (wrote_file) {
      if (["-wal", "-shm", "-journal"].some(suffix => fs.existsSync(file + suffix))) {
        throw Error("Offline collection requires a clean checkpoint");
      }
      backup_path = file + "." + randomUUID() + ".bak";
      publishCopy(backup_path, fs.readFileSync(file));
      const db = new OasiosSqliteDb(file);
      try {
        const snapshot = db.readSnapshot();
        snapshot.signals.push(...added.map(signal => ({ ...signal })));
        snapshot.feeds = [...feeds.values()].map(feed => ({ ...feed }));
        snapshot.saved_at = new Date().toISOString();
        db.persistSnapshot(snapshot, {
          sourceAttempts: recorded_at => candidates.map(row => createSourceAttempt({ ...row, recorded_at })),
        });
        attempts_added = candidates.length;
      } finally {
        db.close();
      }
    }
    return { attempts_added, signals_added: added.length, feeds_updated: changed, wrote_file, backup_path };
  } finally {
    release();
  }
}
