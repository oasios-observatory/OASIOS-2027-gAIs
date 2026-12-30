import { pathToFileURL } from "node:url";
import { parseMigrationSource, verifyMigrationSnapshot } from "./migrationValidation.ts";
import { publishCopy } from "./writeSnapshot.mjs";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { validateSourceAttempt, type SourceAttempt } from "./sourceAttempts.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";

export interface SqlitePersistedSnapshot {
  version: number;
  saved_at: string;
  experiments: Array<{
    id: string;
    status?: string;
    generation_method?: string;
    created_at?: string;
    updated_at?: string;
    [key: string]: unknown;
  }>;
  parameterSets: Array<{
    id: string;
    experiment_id?: string;
    created_at?: string;
    [key: string]: unknown;
  }>;
  signals: Array<{
    id: string;
    title?: string;
    content?: string;
    source_name?: string;
    classification?: string;
    data_origin?: string;
    publication_date?: string | null;
    created_at?: string;
    relevance_score?: number;
    content_hash?: string;
    [key: string]: unknown;
  }>;
  feeds: Array<{
    id: string;
    category?: string;
    enabled?: boolean;
    source_slug?: string;
    [key: string]: unknown;
  }>;
  parameterSetSignals: Array<{
    parameter_set_id?: string;
    signal_id?: string;
    [key: string]: unknown;
  }>;
  scenarios: Array<{
    id: string;
    experiment_id?: string;
    generation_method?: string;
    status?: string;
    title?: string;
    created_at?: string;
    [key: string]: unknown;
  }>;
  scenarioSignals: Array<{
    scenario_id?: string;
    signal_id?: string;
    [key: string]: unknown;
  }>;
  validationResults: Array<{
    id?: string;
    scenario_id?: string;
    [key: string]: unknown;
  }>;
  quantitativeObservations?: Array<{
    id?: string;
    data_origin?: string;
    [key: string]: unknown;
  }>;
  foresightScorecards?: Array<{
    id: string;
    status?: string;
    target_date?: string;
    [key: string]: unknown;
  }>;
  deletedBuiltinFeedIds?: string[];
  sourceGovernanceOverrides?: Array<{
    slug: string;
    [key: string]: unknown;
  }>;
  simulationSweeps?: Array<{
    id: string;
    saved_at?: string;
    [key: string]: unknown;
  }>;
}

export interface SqliteStoreStats {
  backend: "sqlite";
  file_name: string;
  wal_mode: boolean;
  fts_enabled: boolean;
  schema_version: string;
  size_bytes: number;
  migrated_from_json_at: string | null;
  source_json_sha256: string | null;
  saved_at: string | null;
  counts: Record<string, number>;
}

export interface SqliteMigrationResult {
  source_json_path: string;
  target_sqlite_path: string;
  source_json_sha256: string;
  source_json_bytes: number;
  target_sqlite_bytes: number;
  counts: Record<string, number>;
  backup_preserved: boolean;
  backup_path?: string;
}

const SCHEMA_VERSION = "1";

export function isSqliteStorePath(filePath: string): boolean {
  return /\.(sqlite|sqlite3|db)$/i.test(filePath);
}

export function resolveSiblingSqlitePath(jsonPath: string): string {
  return isSqliteStorePath(jsonPath)
    ? jsonPath
    : jsonPath.replace(/\.json$/i, "") + ".sqlite";
}

function sha256Hex(raw: string | Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function toSafeText(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function toSafeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function sanitizeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["*^():]/g, "").trim())
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"*`).join(" AND ");
}

function makeOrderedKey(baseId: string | undefined, ord: number, payload: string): string {
  if (baseId && baseId.trim()) return baseId.trim();
  return `row_${ord}_${sha256Hex(payload).slice(0, 16)}`;
}

function parseSnapshotRow<T>(row: Record<string, unknown>, label: string): T {
  const payload = row.payload;
  if (typeof payload !== "string") {
    throw new Error(`Invalid SQLite payload in ${label}`);
  }
  return JSON.parse(payload) as T;
}

function countSnapshotCollections(snapshot: SqlitePersistedSnapshot): Record<string, number> {
  return {
    experiments: snapshot.experiments.length,
    parameterSets: snapshot.parameterSets.length,
    signals: snapshot.signals.length,
    feeds: snapshot.feeds.length,
    parameterSetSignals: snapshot.parameterSetSignals.length,
    scenarios: snapshot.scenarios.length,
    scenarioSignals: snapshot.scenarioSignals.length,
    validationResults: snapshot.validationResults.length,
    quantitativeObservations: snapshot.quantitativeObservations?.length ?? 0,
    foresightScorecards: snapshot.foresightScorecards?.length ?? 0,
    deletedBuiltinFeedIds: snapshot.deletedBuiltinFeedIds?.length ?? 0,
    sourceGovernanceOverrides: snapshot.sourceGovernanceOverrides?.length ?? 0,
    simulationSweeps: snapshot.simulationSweeps?.length ?? 0,
  };
}

interface KeyedStatements {
  upsert: StatementSync;
  del: StatementSync;
}

export class OasiosSqliteDb {
  readonly filePath: string;
  private readonly db: DatabaseSync;
  private ftsEnabled = false;
  private closed = false;

  // In-memory cache of last persisted serialized payloads to write only changed rows.
  private readonly syncedExperiments = new Map<string, string>();
  private readonly syncedParameterSets = new Map<string, string>();
  private readonly syncedSignals = new Map<string, string>();
  private readonly syncedFeeds = new Map<string, string>();
  private readonly syncedParameterSetSignals = new Map<string, string>();
  private readonly syncedScenarios = new Map<string, string>();
  private readonly syncedScenarioSignals = new Map<string, string>();
  private readonly syncedValidationResults = new Map<string, string>();
  private readonly syncedQuantitativeObservations = new Map<string, string>();
  private readonly syncedForesightScorecards = new Map<string, string>();
  private readonly syncedDeletedFeeds = new Set<string>();
  private readonly syncedGovernanceOverrides = new Map<string, string>();
  private readonly syncedSimulationSweeps = new Map<string, string>();
  private baselineLoaded = false;

  private readonly stmtSetMeta: StatementSync;
  private readonly stmtGetMeta: StatementSync;
  private readonly experimentsStmts: KeyedStatements;
  private readonly parameterSetsStmts: KeyedStatements;
  private readonly signalsStmts: KeyedStatements;
  private readonly feedsStmts: KeyedStatements;
  private readonly paramSetSignalsStmts: KeyedStatements;
  private readonly scenariosStmts: KeyedStatements;
  private readonly scenarioSignalsStmts: KeyedStatements;
  private readonly validationResultsStmts: KeyedStatements;
  private readonly quantObsStmts: KeyedStatements;
  private readonly scorecardsStmts: KeyedStatements;
  private readonly deletedFeedInsert: StatementSync;
  private readonly deletedFeedDelete: StatementSync;
  private readonly govOverrideStmts: KeyedStatements;
  private readonly sweepsStmts: KeyedStatements;
  private ftsDeleteStmt?: StatementSync;
  private ftsInsertStmt?: StatementSync;

  constructor(filePath: string, offlineInspection: boolean | "live" = false) {
    this.filePath = path.resolve(filePath);
    if (!offlineInspection) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      if (fs.existsSync(this.filePath + ".migration.lock")) throw Error("SQLite migration in progress");
    }

    // Only inspect quiescent files. Immutable mode avoids creating SQLite sidecars.
    this.db = offlineInspection
      ? new DatabaseSync(offlineInspection === "live" ? this.filePath : pathToFileURL(this.filePath).href + "?immutable=1", { readOnly: true })
      : new DatabaseSync(this.filePath);
    try {
      if (!offlineInspection) this.db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;
        PRAGMA temp_store = MEMORY;
      `);

      if (offlineInspection) this.db.exec("BEGIN");
      this.verifyExistingIntegrity();
      if (offlineInspection) {
        this.ftsEnabled = !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='signals_fts'").get();
      } else {
        this.initSchema();
        this.initFts();
      }

      this.stmtSetMeta = this.db.prepare(
        "INSERT INTO store_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
      );
      this.stmtGetMeta = this.db.prepare(
        "SELECT value FROM store_meta WHERE key = ?"
      );

      this.experimentsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO experiments(id, status, generation_method, created_at, updated_at, payload)
          VALUES(?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status=excluded.status,
            generation_method=excluded.generation_method,
            created_at=excluded.created_at,
            updated_at=excluded.updated_at,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM experiments WHERE id = ?"),
      };

      this.parameterSetsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO parameter_sets(id, experiment_id, created_at, payload)
          VALUES(?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            experiment_id=excluded.experiment_id,
            created_at=excluded.created_at,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM parameter_sets WHERE id = ?"),
      };

      this.signalsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO signals(
            id, title, content, source_name, classification, data_origin,
            publication_date, created_at, relevance_score, content_hash, payload
          )
          VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            content=excluded.content,
            source_name=excluded.source_name,
            classification=excluded.classification,
            data_origin=excluded.data_origin,
            publication_date=excluded.publication_date,
            created_at=excluded.created_at,
            relevance_score=excluded.relevance_score,
            content_hash=excluded.content_hash,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM signals WHERE id = ?"),
      };

      this.feedsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO feeds(id, category, enabled, source_slug, payload)
          VALUES(?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            category=excluded.category,
            enabled=excluded.enabled,
            source_slug=excluded.source_slug,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM feeds WHERE id = ?"),
      };

      this.paramSetSignalsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO parameter_set_signals(row_key, parameter_set_id, signal_id, ord, payload)
          VALUES(?, ?, ?, ?, ?)
          ON CONFLICT(row_key) DO UPDATE SET
            parameter_set_id=excluded.parameter_set_id,
            signal_id=excluded.signal_id,
            ord=excluded.ord,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM parameter_set_signals WHERE row_key = ?"),
      };

      this.scenariosStmts = {
        upsert: this.db.prepare(`
          INSERT INTO scenarios(id, experiment_id, generation_method, status, title, created_at, payload)
          VALUES(?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            experiment_id=excluded.experiment_id,
            generation_method=excluded.generation_method,
            status=excluded.status,
            title=excluded.title,
            created_at=excluded.created_at,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM scenarios WHERE id = ?"),
      };

      this.scenarioSignalsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO scenario_signals(row_key, scenario_id, signal_id, ord, payload)
          VALUES(?, ?, ?, ?, ?)
          ON CONFLICT(row_key) DO UPDATE SET
            scenario_id=excluded.scenario_id,
            signal_id=excluded.signal_id,
            ord=excluded.ord,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM scenario_signals WHERE row_key = ?"),
      };

      this.validationResultsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO validation_results(row_key, scenario_id, ord, payload)
          VALUES(?, ?, ?, ?)
          ON CONFLICT(row_key) DO UPDATE SET
            scenario_id=excluded.scenario_id,
            ord=excluded.ord,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM validation_results WHERE row_key = ?"),
      };

      this.quantObsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO quantitative_observations(row_key, data_origin, ord, payload)
          VALUES(?, ?, ?, ?)
          ON CONFLICT(row_key) DO UPDATE SET
            data_origin=excluded.data_origin,
            ord=excluded.ord,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM quantitative_observations WHERE row_key = ?"),
      };

      this.scorecardsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO foresight_scorecards(id, status, target_date, payload)
          VALUES(?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status=excluded.status,
            target_date=excluded.target_date,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM foresight_scorecards WHERE id = ?"),
      };

      this.deletedFeedInsert = this.db.prepare(
        "INSERT OR IGNORE INTO deleted_builtin_feeds(id) VALUES(?)"
      );
      this.deletedFeedDelete = this.db.prepare(
        "DELETE FROM deleted_builtin_feeds WHERE id = ?"
      );

      this.govOverrideStmts = {
        upsert: this.db.prepare(`
          INSERT INTO source_governance_overrides(slug, payload)
          VALUES(?, ?)
          ON CONFLICT(slug) DO UPDATE SET payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM source_governance_overrides WHERE slug = ?"),
      };

      this.sweepsStmts = {
        upsert: this.db.prepare(`
          INSERT INTO simulation_sweeps(id, saved_at, ord, payload)
          VALUES(?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            saved_at=excluded.saved_at,
            ord=excluded.ord,
            payload=excluded.payload
        `),
        del: this.db.prepare("DELETE FROM simulation_sweeps WHERE id = ?"),
      };

      if (this.ftsEnabled) {
        this.ftsDeleteStmt = this.db.prepare("DELETE FROM signals_fts WHERE id = ?");
        this.ftsInsertStmt = this.db.prepare(
          "INSERT INTO signals_fts(id, title, content, source_name) VALUES(?, ?, ?, ?)"
        );
      }

      if (!offlineInspection) this.stmtSetMeta.run("schema_version", SCHEMA_VERSION);
    } catch (err) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors during failed initialization
      }
      throw err;
    }
  }

  private verifyExistingIntegrity(): void {
    const check = this.db.prepare("PRAGMA quick_check").get() as
      | { quick_check?: string }
      | undefined;
    if (check && check.quick_check && check.quick_check !== "ok") {
      throw new Error(`SQLite integrity check failed: ${check.quick_check}`);
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS store_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS source_attempts (
        run_id TEXT NOT NULL,
        feed_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (run_id, feed_id)
      );
      CREATE TRIGGER IF NOT EXISTS source_attempts_no_replace
        BEFORE INSERT ON source_attempts
        WHEN EXISTS (SELECT 1 FROM source_attempts WHERE run_id = NEW.run_id AND feed_id = NEW.feed_id)
        BEGIN
          SELECT RAISE(ABORT, 'Source attempts are append-only');
        END;
      CREATE TRIGGER IF NOT EXISTS source_attempts_no_update
        BEFORE UPDATE ON source_attempts BEGIN
        SELECT RAISE(ABORT, 'Source attempts are append-only');
      END;
      CREATE TRIGGER IF NOT EXISTS source_attempts_no_delete
        BEFORE DELETE ON source_attempts BEGIN
        SELECT RAISE(ABORT, 'Source attempts are append-only');
      END;

      CREATE TABLE IF NOT EXISTS experiments (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT '',
        generation_method TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_experiments_created_at ON experiments(created_at DESC);

      CREATE TABLE IF NOT EXISTS parameter_sets (
        id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_parameter_sets_experiment ON parameter_sets(experiment_id);

      CREATE TABLE IF NOT EXISTS signals (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        source_name TEXT NOT NULL DEFAULT '',
        classification TEXT NOT NULL DEFAULT '',
        data_origin TEXT NOT NULL DEFAULT '',
        publication_date TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '',
        relevance_score REAL NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_signals_publication_date ON signals(publication_date DESC, relevance_score DESC);
      CREATE INDEX IF NOT EXISTS idx_signals_classification ON signals(classification);
      CREATE INDEX IF NOT EXISTS idx_signals_source_name ON signals(source_name);
      CREATE INDEX IF NOT EXISTS idx_signals_data_origin ON signals(data_origin);
      CREATE INDEX IF NOT EXISTS idx_signals_relevance ON signals(relevance_score DESC);
      CREATE INDEX IF NOT EXISTS idx_signals_content_hash ON signals(content_hash);

      CREATE TABLE IF NOT EXISTS feeds (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1,
        source_slug TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS parameter_set_signals (
        row_key TEXT PRIMARY KEY,
        parameter_set_id TEXT NOT NULL DEFAULT '',
        signal_id TEXT NOT NULL DEFAULT '',
        ord INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_pss_param_set ON parameter_set_signals(parameter_set_id);
      CREATE INDEX IF NOT EXISTS idx_pss_signal ON parameter_set_signals(signal_id);

      CREATE TABLE IF NOT EXISTS scenarios (
        id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL DEFAULT '',
        generation_method TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scenarios_experiment ON scenarios(experiment_id);
      CREATE INDEX IF NOT EXISTS idx_scenarios_method ON scenarios(generation_method);
      CREATE INDEX IF NOT EXISTS idx_scenarios_status ON scenarios(status);
      CREATE INDEX IF NOT EXISTS idx_scenarios_created_at ON scenarios(created_at DESC);

      CREATE TABLE IF NOT EXISTS scenario_signals (
        row_key TEXT PRIMARY KEY,
        scenario_id TEXT NOT NULL DEFAULT '',
        signal_id TEXT NOT NULL DEFAULT '',
        ord INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ss_scenario ON scenario_signals(scenario_id);
      CREATE INDEX IF NOT EXISTS idx_ss_signal ON scenario_signals(signal_id);

      CREATE TABLE IF NOT EXISTS validation_results (
        row_key TEXT PRIMARY KEY,
        scenario_id TEXT NOT NULL DEFAULT '',
        ord INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_validation_scenario ON validation_results(scenario_id);

      CREATE TABLE IF NOT EXISTS quantitative_observations (
        row_key TEXT PRIMARY KEY,
        data_origin TEXT NOT NULL DEFAULT '',
        ord INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS foresight_scorecards (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT '',
        target_date TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scorecards_status_date ON foresight_scorecards(status, target_date);

      CREATE TABLE IF NOT EXISTS deleted_builtin_feeds (
        id TEXT PRIMARY KEY
      );

      CREATE TABLE IF NOT EXISTS source_governance_overrides (
        slug TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS simulation_sweeps (
        id TEXT PRIMARY KEY,
        saved_at TEXT NOT NULL DEFAULT '',
        ord INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sweeps_saved_at ON simulation_sweeps(saved_at DESC);
    `);
  }

  private initFts(): void {
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS signals_fts
        USING fts5(id UNINDEXED, title, content, source_name);
      `);
      this.ftsEnabled = true;
    } catch {
      this.ftsEnabled = false;
    }
  }

  hasData(): boolean {
    const initialized = this.stmtGetMeta.get("saved_at") as { value?: string } | undefined;
    if (initialized?.value) return true;
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM experiments").get() as
      | { n?: number }
      | undefined;
    return Number(row?.n ?? 0) > 0;
  }

  getMeta(key: string): string | null {
    const row = this.stmtGetMeta.get(key) as { value?: string } | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.stmtSetMeta.run(key, value);
  }

  readSourceAttempts(): SourceAttempt[] {
    const table = this.db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'source_attempts'"
    ).get();
    if (!table) return [];
    const rows = this.db.prepare(
      "SELECT run_id, feed_id, payload FROM source_attempts ORDER BY run_id, feed_id"
    ).all() as Array<{ run_id: string; feed_id: string; payload: string }>;
    return rows.map((row) => {
      const attempt = validateSourceAttempt(JSON.parse(row.payload));
      if (attempt.run_id !== row.run_id || attempt.feed_id !== row.feed_id) {
        throw Error("Source attempt key mismatch");
      }
      return attempt;
    });
  }

  readSnapshot(): SqlitePersistedSnapshot {
    this.syncedExperiments.clear();
    this.syncedParameterSets.clear();
    this.syncedSignals.clear();
    this.syncedFeeds.clear();
    this.syncedParameterSetSignals.clear();
    this.syncedScenarios.clear();
    this.syncedScenarioSignals.clear();
    this.syncedValidationResults.clear();
    this.syncedQuantitativeObservations.clear();
    this.syncedForesightScorecards.clear();
    this.syncedDeletedFeeds.clear();
    this.syncedGovernanceOverrides.clear();
    this.syncedSimulationSweeps.clear();

    const experiments = (
      this.db.prepare("SELECT id, payload FROM experiments ORDER BY created_at ASC, id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedExperiments.set(String(row.id), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["experiments"][number]>(row, "experiments");
    });

    const parameterSets = (
      this.db.prepare("SELECT id, payload FROM parameter_sets ORDER BY created_at ASC, id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedParameterSets.set(String(row.id), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["parameterSets"][number]>(row, "parameter_sets");
    });

    const signals = (
      this.db.prepare("SELECT id, payload FROM signals ORDER BY publication_date DESC, relevance_score DESC, id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedSignals.set(String(row.id), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["signals"][number]>(row, "signals");
    });

    const feeds = (
      this.db.prepare("SELECT id, payload FROM feeds ORDER BY id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedFeeds.set(String(row.id), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["feeds"][number]>(row, "feeds");
    });

    const parameterSetSignals = (
      this.db.prepare("SELECT row_key, payload FROM parameter_set_signals ORDER BY ord ASC, row_key ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedParameterSetSignals.set(String(row.row_key), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["parameterSetSignals"][number]>(
        row,
        "parameter_set_signals"
      );
    });

    const scenarios = (
      this.db.prepare("SELECT id, payload FROM scenarios ORDER BY created_at DESC, id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedScenarios.set(String(row.id), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["scenarios"][number]>(row, "scenarios");
    });

    const scenarioSignals = (
      this.db.prepare("SELECT row_key, payload FROM scenario_signals ORDER BY ord ASC, row_key ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedScenarioSignals.set(String(row.row_key), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["scenarioSignals"][number]>(
        row,
        "scenario_signals"
      );
    });

    const validationResults = (
      this.db.prepare("SELECT row_key, payload FROM validation_results ORDER BY ord ASC, row_key ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedValidationResults.set(String(row.row_key), payload);
      return parseSnapshotRow<SqlitePersistedSnapshot["validationResults"][number]>(
        row,
        "validation_results"
      );
    });

    const quantitativeObservations = (
      this.db.prepare("SELECT row_key, payload FROM quantitative_observations ORDER BY ord ASC, row_key ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedQuantitativeObservations.set(String(row.row_key), payload);
      return parseSnapshotRow<NonNullable<SqlitePersistedSnapshot["quantitativeObservations"]>[number]>(
        row,
        "quantitative_observations"
      );
    });

    const foresightScorecards = (
      this.db.prepare("SELECT id, payload FROM foresight_scorecards ORDER BY target_date ASC, id ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedForesightScorecards.set(String(row.id), payload);
      return parseSnapshotRow<NonNullable<SqlitePersistedSnapshot["foresightScorecards"]>[number]>(
        row,
        "foresight_scorecards"
      );
    });

    const deletedBuiltinFeedIds = (
      this.db.prepare("SELECT id FROM deleted_builtin_feeds ORDER BY id ASC").all() as Array<{
        id: string;
      }>
    ).map((row) => {
      const id = String(row.id);
      this.syncedDeletedFeeds.add(id);
      return id;
    });

    const sourceGovernanceOverrides = (
      this.db.prepare("SELECT slug, payload FROM source_governance_overrides ORDER BY slug ASC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedGovernanceOverrides.set(String(row.slug), payload);
      return parseSnapshotRow<NonNullable<SqlitePersistedSnapshot["sourceGovernanceOverrides"]>[number]>(
        row,
        "source_governance_overrides"
      );
    });

    const simulationSweeps = (
      this.db.prepare("SELECT id, payload FROM simulation_sweeps ORDER BY ord ASC, saved_at DESC").all() as Array<
        Record<string, unknown>
      >
    ).map((row) => {
      const payload = String(row.payload);
      this.syncedSimulationSweeps.set(String(row.id), payload);
      return parseSnapshotRow<NonNullable<SqlitePersistedSnapshot["simulationSweeps"]>[number]>(
        row,
        "simulation_sweeps"
      );
    });

    this.baselineLoaded = true;
    const savedAt = this.getMeta("saved_at") ?? new Date().toISOString();
    return {
      version: Number(this.getMeta("snapshot_version") ?? 1),
      saved_at: savedAt,
      experiments,
      parameterSets,
      signals,
      feeds,
      parameterSetSignals,
      scenarios,
      scenarioSignals,
      validationResults,
      quantitativeObservations,
      foresightScorecards,
      deletedBuiltinFeedIds,
      sourceGovernanceOverrides,
      simulationSweeps,
    };
  }

  /**
   * Incrementally persist only inserted, modified, or deleted rows
   * inside a single atomic SQLite transaction.
   */
  persistSnapshot(
    snapshot: SqlitePersistedSnapshot,
    options?: {
      forceFullSync?: boolean;
      meta?: Record<string, string>;
      sourceAttempts?: SourceAttempt[] | ((recordedAt: string) => SourceAttempt[]);
    }
  ): void {
    const force = Boolean(options?.forceFullSync) || !this.baselineLoaded;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (force) {
        this.db.exec(`
          DELETE FROM experiments;
          DELETE FROM parameter_sets;
          DELETE FROM signals;
          DELETE FROM feeds;
          DELETE FROM parameter_set_signals;
          DELETE FROM scenarios;
          DELETE FROM scenario_signals;
          DELETE FROM validation_results;
          DELETE FROM quantitative_observations;
          DELETE FROM foresight_scorecards;
          DELETE FROM deleted_builtin_feeds;
          DELETE FROM source_governance_overrides;
          DELETE FROM simulation_sweeps;
        `);
        if (this.ftsEnabled) {
          this.db.exec("DELETE FROM signals_fts;");
        }
        this.syncedExperiments.clear();
        this.syncedParameterSets.clear();
        this.syncedSignals.clear();
        this.syncedFeeds.clear();
        this.syncedParameterSetSignals.clear();
        this.syncedScenarios.clear();
        this.syncedScenarioSignals.clear();
        this.syncedValidationResults.clear();
        this.syncedQuantitativeObservations.clear();
        this.syncedForesightScorecards.clear();
        this.syncedDeletedFeeds.clear();
        this.syncedGovernanceOverrides.clear();
        this.syncedSimulationSweeps.clear();
      }

      // Experiments
      {
        const nextIds = new Set<string>();
        for (const exp of snapshot.experiments) {
          const id = toSafeText(exp.id);
          const payload = JSON.stringify(exp);
          nextIds.add(id);
          if (this.syncedExperiments.get(id) !== payload) {
            this.experimentsStmts.upsert.run(
              id,
              toSafeText(exp.status),
              toSafeText(exp.generation_method),
              toSafeText(exp.created_at),
              toSafeText(exp.updated_at),
              payload
            );
            this.syncedExperiments.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedExperiments.keys()]) {
          if (!nextIds.has(prevId)) {
            this.experimentsStmts.del.run(prevId);
            this.syncedExperiments.delete(prevId);
          }
        }
      }

      // Parameter sets
      {
        const nextIds = new Set<string>();
        for (const ps of snapshot.parameterSets) {
          const id = toSafeText(ps.id);
          const payload = JSON.stringify(ps);
          nextIds.add(id);
          if (this.syncedParameterSets.get(id) !== payload) {
            this.parameterSetsStmts.upsert.run(
              id,
              toSafeText(ps.experiment_id),
              toSafeText(ps.created_at),
              payload
            );
            this.syncedParameterSets.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedParameterSets.keys()]) {
          if (!nextIds.has(prevId)) {
            this.parameterSetsStmts.del.run(prevId);
            this.syncedParameterSets.delete(prevId);
          }
        }
      }

      // Signals (+ FTS5 sync)
      {
        const nextIds = new Set<string>();
        for (const sig of snapshot.signals) {
          const id = toSafeText(sig.id);
          const payload = JSON.stringify(sig);
          nextIds.add(id);
          if (this.syncedSignals.get(id) !== payload) {
            const title = toSafeText(sig.title);
            const content = toSafeText(sig.content);
            const sourceName = toSafeText(sig.source_name);
            this.signalsStmts.upsert.run(
              id,
              title,
              content,
              sourceName,
              toSafeText(sig.classification),
              toSafeText(sig.data_origin),
              toSafeText(sig.publication_date),
              toSafeText(sig.created_at),
              toSafeNumber(sig.relevance_score),
              toSafeText(sig.content_hash),
              payload
            );
            if (this.ftsEnabled && this.ftsDeleteStmt && this.ftsInsertStmt) {
              this.ftsDeleteStmt.run(id);
              this.ftsInsertStmt.run(id, title, content, sourceName);
            }
            this.syncedSignals.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedSignals.keys()]) {
          if (!nextIds.has(prevId)) {
            this.signalsStmts.del.run(prevId);
            if (this.ftsEnabled && this.ftsDeleteStmt) {
              this.ftsDeleteStmt.run(prevId);
            }
            this.syncedSignals.delete(prevId);
          }
        }
      }

      // Feeds
      {
        const nextIds = new Set<string>();
        for (const feed of snapshot.feeds) {
          const id = toSafeText(feed.id);
          const payload = JSON.stringify(feed);
          nextIds.add(id);
          if (this.syncedFeeds.get(id) !== payload) {
            this.feedsStmts.upsert.run(
              id,
              toSafeText(feed.category),
              feed.enabled === false ? 0 : 1,
              toSafeText(feed.source_slug),
              payload
            );
            this.syncedFeeds.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedFeeds.keys()]) {
          if (!nextIds.has(prevId)) {
            this.feedsStmts.del.run(prevId);
            this.syncedFeeds.delete(prevId);
          }
        }
      }

      // ParameterSet <-> Signal links
      {
        const nextKeys = new Set<string>();
        for (let i = 0; i < snapshot.parameterSetSignals.length; i += 1) {
          const link = snapshot.parameterSetSignals[i];
          const payload = JSON.stringify(link);
          const key = `pss_${i}_${sha256Hex(payload).slice(0, 16)}`;
          nextKeys.add(key);
          if (this.syncedParameterSetSignals.get(key) !== payload) {
            this.paramSetSignalsStmts.upsert.run(
              key,
              toSafeText(link.parameter_set_id),
              toSafeText(link.signal_id),
              i,
              payload
            );
            this.syncedParameterSetSignals.set(key, payload);
          }
        }
        for (const prevKey of [...this.syncedParameterSetSignals.keys()]) {
          if (!nextKeys.has(prevKey)) {
            this.paramSetSignalsStmts.del.run(prevKey);
            this.syncedParameterSetSignals.delete(prevKey);
          }
        }
      }

      // Scenarios
      {
        const nextIds = new Set<string>();
        for (const sc of snapshot.scenarios) {
          const id = toSafeText(sc.id);
          const payload = JSON.stringify(sc);
          nextIds.add(id);
          if (this.syncedScenarios.get(id) !== payload) {
            this.scenariosStmts.upsert.run(
              id,
              toSafeText(sc.experiment_id),
              toSafeText(sc.generation_method),
              toSafeText(sc.status),
              toSafeText(sc.title),
              toSafeText(sc.created_at),
              payload
            );
            this.syncedScenarios.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedScenarios.keys()]) {
          if (!nextIds.has(prevId)) {
            this.scenariosStmts.del.run(prevId);
            this.syncedScenarios.delete(prevId);
          }
        }
      }

      // Scenario <-> Signal links
      {
        const nextKeys = new Set<string>();
        for (let i = 0; i < snapshot.scenarioSignals.length; i += 1) {
          const link = snapshot.scenarioSignals[i];
          const payload = JSON.stringify(link);
          const key = `ss_${i}_${sha256Hex(payload).slice(0, 16)}`;
          nextKeys.add(key);
          if (this.syncedScenarioSignals.get(key) !== payload) {
            this.scenarioSignalsStmts.upsert.run(
              key,
              toSafeText(link.scenario_id),
              toSafeText(link.signal_id),
              i,
              payload
            );
            this.syncedScenarioSignals.set(key, payload);
          }
        }
        for (const prevKey of [...this.syncedScenarioSignals.keys()]) {
          if (!nextKeys.has(prevKey)) {
            this.scenarioSignalsStmts.del.run(prevKey);
            this.syncedScenarioSignals.delete(prevKey);
          }
        }
      }

      // Validation results
      {
        const nextKeys = new Set<string>();
        for (let i = 0; i < snapshot.validationResults.length; i += 1) {
          const vr = snapshot.validationResults[i];
          const payload = JSON.stringify(vr);
          const key = makeOrderedKey(
            typeof vr.id === "string" ? vr.id : undefined,
            i,
            payload
          );
          nextKeys.add(key);
          if (this.syncedValidationResults.get(key) !== payload) {
            this.validationResultsStmts.upsert.run(
              key,
              toSafeText(vr.scenario_id),
              i,
              payload
            );
            this.syncedValidationResults.set(key, payload);
          }
        }
        for (const prevKey of [...this.syncedValidationResults.keys()]) {
          if (!nextKeys.has(prevKey)) {
            this.validationResultsStmts.del.run(prevKey);
            this.syncedValidationResults.delete(prevKey);
          }
        }
      }

      // Quantitative observations
      {
        const list = snapshot.quantitativeObservations ?? [];
        const nextKeys = new Set<string>();
        for (let i = 0; i < list.length; i += 1) {
          const obs = list[i];
          const payload = JSON.stringify(obs);
          const key = makeOrderedKey(
            typeof obs.id === "string" ? obs.id : undefined,
            i,
            payload
          );
          nextKeys.add(key);
          if (this.syncedQuantitativeObservations.get(key) !== payload) {
            this.quantObsStmts.upsert.run(
              key,
              toSafeText(obs.data_origin),
              i,
              payload
            );
            this.syncedQuantitativeObservations.set(key, payload);
          }
        }
        for (const prevKey of [...this.syncedQuantitativeObservations.keys()]) {
          if (!nextKeys.has(prevKey)) {
            this.quantObsStmts.del.run(prevKey);
            this.syncedQuantitativeObservations.delete(prevKey);
          }
        }
      }

      // Foresight scorecards
      {
        const list = snapshot.foresightScorecards ?? [];
        const nextIds = new Set<string>();
        for (const sc of list) {
          const id = toSafeText(sc.id);
          const payload = JSON.stringify(sc);
          nextIds.add(id);
          if (this.syncedForesightScorecards.get(id) !== payload) {
            this.scorecardsStmts.upsert.run(
              id,
              toSafeText(sc.status),
              toSafeText(sc.target_date),
              payload
            );
            this.syncedForesightScorecards.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedForesightScorecards.keys()]) {
          if (!nextIds.has(prevId)) {
            this.scorecardsStmts.del.run(prevId);
            this.syncedForesightScorecards.delete(prevId);
          }
        }
      }

      // Deleted built-in feed IDs
      {
        const nextIds = new Set<string>();
        for (const rawId of snapshot.deletedBuiltinFeedIds ?? []) {
          const id = toSafeText(rawId).trim();
          if (!id) continue;
          nextIds.add(id);
          if (!this.syncedDeletedFeeds.has(id)) {
            this.deletedFeedInsert.run(id);
            this.syncedDeletedFeeds.add(id);
          }
        }
        for (const prevId of [...this.syncedDeletedFeeds]) {
          if (!nextIds.has(prevId)) {
            this.deletedFeedDelete.run(prevId);
            this.syncedDeletedFeeds.delete(prevId);
          }
        }
      }

      // Source governance overrides
      {
        const list = snapshot.sourceGovernanceOverrides ?? [];
        const nextSlugs = new Set<string>();
        for (const ov of list) {
          const slug = toSafeText(ov.slug);
          const payload = JSON.stringify(ov);
          nextSlugs.add(slug);
          if (this.syncedGovernanceOverrides.get(slug) !== payload) {
            this.govOverrideStmts.upsert.run(slug, payload);
            this.syncedGovernanceOverrides.set(slug, payload);
          }
        }
        for (const prevSlug of [...this.syncedGovernanceOverrides.keys()]) {
          if (!nextSlugs.has(prevSlug)) {
            this.govOverrideStmts.del.run(prevSlug);
            this.syncedGovernanceOverrides.delete(prevSlug);
          }
        }
      }

      // Simulation sweeps
      {
        const list = snapshot.simulationSweeps ?? [];
        const nextIds = new Set<string>();
        for (let i = 0; i < list.length; i += 1) {
          const sw = list[i];
          const id = toSafeText(sw.id);
          const payload = JSON.stringify(sw);
          nextIds.add(id);
          if (this.syncedSimulationSweeps.get(id) !== payload) {
            this.sweepsStmts.upsert.run(id, toSafeText(sw.saved_at), i, payload);
            this.syncedSimulationSweeps.set(id, payload);
          }
        }
        for (const prevId of [...this.syncedSimulationSweeps.keys()]) {
          if (!nextIds.has(prevId)) {
            this.sweepsStmts.del.run(prevId);
            this.syncedSimulationSweeps.delete(prevId);
          }
        }
      }

      this.stmtSetMeta.run("snapshot_version", String(snapshot.version ?? 1));
      this.stmtSetMeta.run("saved_at", snapshot.saved_at);
      if (options?.meta) {
        for (const [key, value] of Object.entries(options.meta)) {
          this.stmtSetMeta.run(key, value);
        }
      }

      // Stamp operational rows after acquiring the write transaction and persisting the batch.
      const attempts = typeof options?.sourceAttempts === "function"
        ? options.sourceAttempts(new Date().toISOString())
        : options?.sourceAttempts;
      if (attempts?.length) {
        const get = this.db.prepare("SELECT payload FROM source_attempts WHERE run_id = ? AND feed_id = ?");
        const insert = this.db.prepare("INSERT INTO source_attempts (run_id, feed_id, payload) VALUES (?, ?, ?)");
        for (const input of attempts) {
          const attempt = validateSourceAttempt(input);
          const payload = canonicalJson(attempt);
          const existing = get.get(attempt.run_id, attempt.feed_id) as { payload: string } | undefined;
          if (existing) {
            const stored = validateSourceAttempt(JSON.parse(existing.payload));
            if (stored.run_id !== attempt.run_id || stored.feed_id !== attempt.feed_id || canonicalJson(stored) !== payload) {
              throw Error("Source attempt identity collision");
            }
          } else {
            insert.run(attempt.run_id, attempt.feed_id, payload);
          }
        }
      }

      this.db.exec("COMMIT");
      this.baselineLoaded = true;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failure if transaction already aborted
      }
      this.baselineLoaded = false;
      throw err;
    }
  }

  /**
   * Fast indexed/FTS5 search returning matching signal IDs using parameterized SQL.
   */
  searchSignalIds(rawQuery: string): Set<string> | null {
    const trimmed = rawQuery.trim();
    if (!trimmed) return null;

    if (this.ftsEnabled) {
      const ftsExpr = sanitizeFtsQuery(trimmed);
      if (ftsExpr) {
        try {
          const rows = this.db
            .prepare("SELECT id FROM signals_fts WHERE signals_fts MATCH ?")
            .all(ftsExpr) as Array<{ id: string }>;
          return new Set(rows.map((r) => String(r.id)));
        } catch {
          // Fall back to parameterized LIKE search below
        }
      }
    }

    const pattern = `%${trimmed.replace(/[%_\\]/g, "\\$&")}%`;
    const rows = this.db
      .prepare(
        `SELECT id FROM signals
         WHERE title LIKE ? ESCAPE '\\'
            OR content LIKE ? ESCAPE '\\'
            OR source_name LIKE ? ESCAPE '\\'`
      )
      .all(pattern, pattern, pattern) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  /**
   * Parameterized paged signal query directly against indexed SQLite tables.
   */
  querySignals<T>(options: {
    classification?: string;
    sourceName?: string;
    dataOrigin?: string;
    q?: string;
    days?: number | null;
    sort?: "date" | "relevance";
    limit?: number | null;
    offset?: number;
  } = {}): { items: T[]; total: number } {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (options.classification && options.classification !== "all") {
      where.push("s.classification = ?");
      params.push(options.classification);
    }
    if (options.sourceName && options.sourceName !== "all") {
      where.push("s.source_name = ?");
      params.push(options.sourceName);
    }
    if (
      options.dataOrigin === "verified_external" ||
      options.dataOrigin === "illustrative_seed"
    ) {
      where.push("s.data_origin = ?");
      params.push(options.dataOrigin);
    }
    if (typeof options.days === "number" && Number.isFinite(options.days) && options.days > 0) {
      const cutoffIso = new Date(Date.now() - options.days * 86_400_000).toISOString();
      where.push("COALESCE(NULLIF(s.publication_date, ''), s.created_at) >= ?");
      params.push(cutoffIso.slice(0, 10));
    }

    const qTrim = options.q?.trim() ?? "";
    let joinFts = false;
    if (qTrim) {
      const ftsExpr = this.ftsEnabled ? sanitizeFtsQuery(qTrim) : "";
      if (this.ftsEnabled && ftsExpr) {
        joinFts = true;
        where.push("signals_fts MATCH ?");
        params.push(ftsExpr);
      } else {
        const pattern = `%${qTrim.replace(/[%_\\]/g, "\\$&")}%`;
        where.push(
          "(s.title LIKE ? ESCAPE '\\' OR s.content LIKE ? ESCAPE '\\' OR s.source_name LIKE ? ESCAPE '\\')"
        );
        params.push(pattern, pattern, pattern);
      }
    }

    const fromClause = joinFts
      ? "FROM signals s JOIN signals_fts ON signals_fts.id = s.id"
      : "FROM signals s";
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const orderClause =
      options.sort === "date"
        ? "ORDER BY COALESCE(NULLIF(s.publication_date, ''), s.created_at) DESC, s.relevance_score DESC"
        : "ORDER BY s.relevance_score DESC, COALESCE(NULLIF(s.publication_date, ''), s.created_at) DESC";

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS n ${fromClause} ${whereClause}`)
      .get(...params) as { n?: number } | undefined;
    const total = Number(totalRow?.n ?? 0);

    const limit =
      typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
        ? Math.trunc(options.limit)
        : null;
    const offset =
      typeof options.offset === "number" && Number.isFinite(options.offset) && options.offset >= 0
        ? Math.trunc(options.offset)
        : 0;

    let sql = `SELECT s.payload ${fromClause} ${whereClause} ${orderClause}`;
    const pageParams = [...params];
    if (limit !== null) {
      sql += " LIMIT ? OFFSET ?";
      pageParams.push(limit, offset);
    } else if (offset > 0) {
      sql += " LIMIT -1 OFFSET ?";
      pageParams.push(offset);
    }

    const rows = this.db.prepare(sql).all(...pageParams) as Array<{ payload: string }>;
    return {
      items: rows.map((r) => JSON.parse(String(r.payload)) as T),
      total,
    };
  }

  /**
   * Parameterized paged scenario query directly against indexed SQLite tables.
   */
  queryScenarios<T>(options: {
    experimentId?: string;
    method?: string;
    status?: string;
    limit?: number | null;
    offset?: number;
  } = {}): { items: T[]; total: number } {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (options.experimentId) {
      where.push("experiment_id = ?");
      params.push(options.experimentId);
    }
    if (options.method) {
      where.push("generation_method = ?");
      params.push(options.method);
    }
    if (options.status) {
      where.push("status = ?");
      params.push(options.status);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS n FROM scenarios ${whereClause}`)
      .get(...params) as { n?: number } | undefined;
    const total = Number(totalRow?.n ?? 0);

    const limit =
      typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
        ? Math.trunc(options.limit)
        : null;
    const offset =
      typeof options.offset === "number" && Number.isFinite(options.offset) && options.offset >= 0
        ? Math.trunc(options.offset)
        : 0;

    let sql = `SELECT payload FROM scenarios ${whereClause} ORDER BY created_at DESC, id ASC`;
    const pageParams = [...params];
    if (limit !== null) {
      sql += " LIMIT ? OFFSET ?";
      pageParams.push(limit, offset);
    } else if (offset > 0) {
      sql += " LIMIT -1 OFFSET ?";
      pageParams.push(offset);
    }

    const rows = this.db.prepare(sql).all(...pageParams) as Array<{ payload: string }>;
    return {
      items: rows.map((r) => JSON.parse(String(r.payload)) as T),
      total,
    };
  }

  getCounts(): Record<string, number> {
    const countOf = (table: string): number => {
      const row = this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as
        | { n?: number }
        | undefined;
      return Number(row?.n ?? 0);
    };
    return {
      experiments: countOf("experiments"),
      parameterSets: countOf("parameter_sets"),
      signals: countOf("signals"),
      feeds: countOf("feeds"),
      parameterSetSignals: countOf("parameter_set_signals"),
      scenarios: countOf("scenarios"),
      scenarioSignals: countOf("scenario_signals"),
      validationResults: countOf("validation_results"),
      quantitativeObservations: countOf("quantitative_observations"),
      foresightScorecards: countOf("foresight_scorecards"),
      deletedBuiltinFeedIds: countOf("deleted_builtin_feeds"),
      sourceGovernanceOverrides: countOf("source_governance_overrides"),
      simulationSweeps: countOf("simulation_sweeps"),
    };
  }

  getStats(): SqliteStoreStats {
    const stat = fs.statSync(this.filePath, { throwIfNoEntry: false });
    const walRow = this.db.prepare("PRAGMA journal_mode").get() as
      | { journal_mode?: string }
      | undefined;
    return {
      backend: "sqlite",
      file_name: path.basename(this.filePath),
      wal_mode: String(walRow?.journal_mode ?? "").toLowerCase() === "wal",
      fts_enabled: this.ftsEnabled,
      schema_version: this.getMeta("schema_version") ?? SCHEMA_VERSION,
      size_bytes: stat?.size ?? 0,
      migrated_from_json_at: this.getMeta("migrated_from_json_at"),
      source_json_sha256: this.getMeta("source_json_sha256"),
      saved_at: this.getMeta("saved_at"),
      counts: this.getCounts(),
    };
  }

  checkpointAndClose(): void {
    if (this.closed) return;
    const result = this.db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    if (result?.busy !== 0) throw Error("SQLite checkpoint failed or busy");
    this.db.close();
    this.closed = true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.db.close();
    } catch {
      // Ignore close errors
    }
  }
}

function requireOffline(file: string): void {
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (fs.lstatSync(file + suffix, { throwIfNoEntry: false })) {
      throw Error("SQLite sidecar present. Stop the writer and verify a clean checkpoint first.");
    }
  }
}

export function inspectOfflineStore(file: string, expected?: SqlitePersistedSnapshot) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile()) throw Error("Offline inspection requires a regular file");
  requireOffline(file);
  const db = new OasiosSqliteDb(file, true);
  try {
    if (db.getMeta("schema_version") !== SCHEMA_VERSION) throw Error("Unsupported SQLite schema");
    const stats = db.getStats();
    // Immutable SQLite connections report journal_mode=delete even for WAL files.
    const fd = fs.openSync(file, "r");
    try {
      const format = Buffer.alloc(2);
      fs.readSync(fd, format, 0, 2, 18);
      stats.wal_mode = format[0] === 2 && format[1] === 2;
    } finally {
      fs.closeSync(fd);
    }
    const actual = db.readSnapshot();
    if (expected) verifyMigrationSnapshot(expected, actual);
    return stats;
  } finally {
    db.close();
  }
}

function fileIdentity(file: string) {
  const stat = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw Error("Migration requires regular files, without file symlinks");
  return [stat.dev, stat.ino, stat.size, stat.ctimeNs].join(":");
}

function migrationPlan(source: string, target: string) {
  const from = path.resolve(source);
  const to = path.resolve(target);
  const sourceId = fileIdentity(from);
  if (!sourceId) throw Error("Legacy JSON store not found");
  const destinationId = fileIdentity(to);
  if (destinationId && fs.statSync(to).nlink !== 1) throw Error("Hard-linked destination is unsafe");
  if (sourceId === destinationId) throw Error("Migration source and destination must differ");
  requireOffline(to);
  const bytes = fs.readFileSync(from);
  const snapshot = parseMigrationSource(bytes);
  const summary = {
    source_json_path: from,
    target_sqlite_path: to,
    source_json_bytes: bytes.length,
    source_json_sha256: sha256Hex(bytes),
    counts: countSnapshotCollections(snapshot),
    destination_exists: destinationId !== null,
  };
  return { from, to, sourceId, destinationId, snapshot, summary };
}

export function previewJsonMigration(source: string, target: string) {
  const plan = migrationPlan(source, target);
  if (plan.destinationId) inspectOfflineStore(plan.to);
  return plan.summary;
}

/** Offline v1 import. Never write through a source or replace an unverified target. */
export function migrateJsonFileToSqlite(
  source: string,
  target: string,
  options: { force?: boolean } = {}
): SqliteMigrationResult {
  const { from, to, sourceId, destinationId, snapshot, summary } = migrationPlan(source, target);
  if (destinationId && !options.force) throw Error("Target SQLite store already exists");
  const checkInputs = () => {
    requireOffline(to);
    if (fileIdentity(to) !== destinationId) throw Error("SQLite destination changed during migration");
    if (fileIdentity(from) !== sourceId || sha256Hex(fs.readFileSync(from)) !== summary.source_json_sha256) {
      throw Error("JSON source changed during migration");
    }
  };
  const verify = (file: string) => {
    const stats = inspectOfflineStore(file, snapshot);
    if (stats.source_json_sha256 !== summary.source_json_sha256) throw Error("Migration source hash mismatch");
    return stats;
  };

  fs.mkdirSync(path.dirname(to), { recursive: true });
  const lock = to + ".migration.lock";
  const token = crypto.randomUUID();
  const tmp = to + "." + token + ".tmp";
  const fd = fs.openSync(lock, "wx", 0o600);
  try {
    if (fs.existsSync(to + ".writer.lock")) throw Error("SQLite writer active");
    checkInputs();
    if (destinationId) inspectOfflineStore(to);
    fs.closeSync(fs.openSync(tmp, "wx", 0o600));
    const db = new OasiosSqliteDb(tmp);
    try {
      db.persistSnapshot(snapshot, {
        forceFullSync: true,
        meta: {
          migrated_from_json_at: new Date().toISOString(),
          source_json_sha256: summary.source_json_sha256,
          source_json_name: path.basename(from),
        },
      });
      db.checkpointAndClose();
    } finally {
      db.close();
    }
    verify(tmp);
    const staged = fs.statSync(tmp, { bigint: true });
    const stagedHash = sha256Hex(fs.readFileSync(tmp));
    const assertPublished = () => {
      requireOffline(to);
      const current = fs.lstatSync(to, { bigint: true });
      if (current.dev !== staged.dev || current.ino !== staged.ino ||
          sha256Hex(fs.readFileSync(to)) !== stagedHash) {
        throw Error("Published database changed");
      }
    };
    checkInputs();
    let backup: string | undefined;
    if (destinationId) {
      backup = to + "." + token + ".bak";
      const previous = fs.readFileSync(to);
      publishCopy(backup, previous);
      if (!fs.readFileSync(backup).equals(previous)) throw Error("SQLite recovery copy differs");
      inspectOfflineStore(backup);
      checkInputs();
      fs.renameSync(tmp, to);
    } else {
      fs.linkSync(tmp, to); // Atomic no-clobber even against a non-cooperating creator.
    }

    try {
      const stats = verify(to);
      assertPublished();
      return {
        ...summary,
        target_sqlite_bytes: stats.size_bytes,
        backup_preserved: true,
        backup_path: backup,
      };
    } catch (error) {
      try {
        assertPublished();
        if (backup) {
          const rollback = backup + ".restore";
          publishCopy(rollback, fs.readFileSync(backup));
          assertPublished();
          fs.renameSync(rollback, to);
        } else {
          fs.unlinkSync(to);
        }
      } catch (cause) {
        throw Error("Automatic rollback unsafe. Inspect destination and " + (backup ?? from), { cause });
      }
      throw error;
    }
  } finally {
    fs.closeSync(fd);
    for (const file of [tmp, tmp + "-wal", tmp + "-shm", tmp + "-journal", lock]) {
      fs.rmSync(file, { force: true });
    }
  }
}
