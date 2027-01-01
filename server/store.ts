import { acquireStoreWriter, retireStaleWriterLock, readResearchInput, checkLegacy } from "./researchDataAccess.ts";
import { createSourceAttempt, isPanelFeed, type SourceAttempt } from "./sourceAttempts.ts";
import { loadSourcePanel } from "./sourcePanel.ts";
import os from "node:os";
import { Worker } from "node:worker_threads";
import { writeSnapshot } from "./writeSnapshot.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  OasiosSqliteDb,
  isSqliteStorePath,
  migrateJsonFileToSqlite,
  type SqlitePersistedSnapshot,
  type SqliteStoreStats,
} from "./sqliteStore.ts";
import {
  appendGateVerdictHistory,
  evaluateDiagnosticGate,
  resolveDiagnosticGateConfig,
} from "./diagnosticGate.ts";
import {
  repairInventedEntityNames,
  type EntityNameRepairLog,
  type RepromptFieldArgs,
} from "./entityNameRepair.ts";
import {
  runEvolutionPipeline,
  type BreedingMode,
  type CrossoverStrategy,
  type EvolutionCohortQuality,
  type EvolutionLineageRecord,
  type EvolutionObjective,
  type GenerationMetric,
} from "./evolutionEngine.ts";
import {
  MAX_SAVED_SWEEP_SUMMARIES,
  getLatestSimulationLabSummary as pickLatestSweepSummary,
  registerSimulationSweepReader,
  summarizeSweepForStorage,
  type SavedSimulationSweepSummary,
  type SweepAnalysisResult,
} from "./simulationSweepEngine.ts";
import {
  DEFAULT_FEED_SYNC_CONCURRENCY,
  assertSafePublicUrl,
  createBuiltinFeedCatalog,
  fetchFeedItems,
  getBuiltinSourceGovernanceRegistry,
  getSourceGovernance,
  isValidFeedCategory,
  isValidSourceReviewStatus,
  mapWithConcurrency,
  normalizeGovernanceOverrides,
  normalizeSourceSlug,
  setSourceGovernanceOverrides,
  type FeedCategory,
  type FeedSourceRecord,
  type RawFeedItem,
  type SourceGovernanceEntry,
  type SourceGovernanceOverride,
  type SourceReviewStatus,
} from "./feedConnectors.ts";
import { processFeedSignal } from "./feedProvenance.ts";
import { isIllustrativeSeedSignal } from "./illustrativeSeedSignals.ts";
import {
  MULTI_ASI_PRESETS,
  runMultiAsiPipeline,
} from "./multiAsiEngine.ts";
import { resolveOllamaConfig } from "./ollamaClient.ts";
import {
  generateEvidenceParameters,
  generateSpeculativeParameters,
} from "./parameterEngine.ts";
import {
  repairCrossFieldRules,
  validateParametersDetailed,
  validateScenarioForIngestion,
} from "./parameterRules.ts";
import {
  attachDiagnosticGateToExperiment,
  buildEvidenceSignalLinks,
  buildScenarioRecordWithValidation,
  resolveExperimentDefaults,
  resolveResampleLlmSettings,
  selectDefaultEvolutionParents,
} from "./pipelineShared.ts";
import {
  generateNarrativeWithOptionalOllama,
  synthesizeScenarioPayload,
} from "./scenarioEngine.ts";
import {
  clusterSignalEvents,
  computeSignalCorpusHash,
  processRawSignal,
  reprocessSignalRecord,
} from "./signalEngine.ts";
import { branchScenarioFromWildcard as runWildcardBranch } from "./wildcardEngine.ts";
import {
  buildEmergenceOntologyV2ForScenario,
  type OntologyVersion,
} from "./emergenceOntologyV2Engine.ts";
import type {
  DiagnosticGateAssessment,
  EventClusteringSummary,
  ExperimentRecord,
  ForesightScorecard,
  GenerationMethod,
  ParameterSetRecord,
  ParameterSetSignalLink,
  QuantitativeObservation,
  ScenarioRecord,
  ScenarioSignalLink,
  ScorecardStatus,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import { validateScenarioWithRepair } from "./validationEngine.ts";
import {
  buildDatabaseExportBundle,
  planAndValidateDatabaseMerge,
  type DatabaseMergePlan,
  type OasiosDatabaseBundle,
  type TransferScope,
} from "./transferEngine.ts";
import {
  ensureScenarioTemporalAndUncertainty,
  type EvidenceDimensionSummaryInput,
} from "./trajectoryEngine.ts";

interface PersistedStoreSnapshot {
  version: number;
  saved_at: string;
  experiments: ExperimentRecord[];
  parameterSets: ParameterSetRecord[];
  signals: SignalRecord[];
  feeds: FeedSourceRecord[];
  parameterSetSignals: ParameterSetSignalLink[];
  scenarios: ScenarioRecord[];
  scenarioSignals: ScenarioSignalLink[];
  validationResults: ValidationRecord[];
  quantitativeObservations?: QuantitativeObservation[];
  foresightScorecards?: ForesightScorecard[];
  deletedBuiltinFeedIds?: string[];
  sourceGovernanceOverrides?: SourceGovernanceOverride[];
  simulationSweeps?: SavedSimulationSweepSummary[];
}

const testDir = process.env.NODE_TEST_CONTEXT
  ? fs.mkdtempSync(path.join(os.tmpdir(), "oasios-test-")) : undefined;
if (testDir) process.once("exit", () => fs.rmSync(testDir, { recursive: true, force: true }));
const STORE_FILE_PATH = path.resolve(
  testDir ?? process.cwd(),
  "data",
  "processed",
  "oasios_store.sqlite"
);

export const LEGACY_JSON_STORE_FILE_PATH = path.resolve(
  testDir ?? process.cwd(),
  "data",
  "processed",
  "oasios_store.json"
);

export const SEED_STORE_FILE_PATH = path.resolve(
  process.cwd(),
  "data",
  "seed",
  "oasios_store.json"
);

export function isStartupFeedSyncEnabled(): boolean {
  const envFlag = process.env.OASIOS_AUTO_SYNC_ON_START?.trim().toLowerCase();
  if (envFlag === "true" || envFlag === "1") return true;
  if (envFlag === "false" || envFlag === "0") return false;
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "settings.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as {
        feeds?: { auto_sync_on_startup?: unknown };
      };
      return parsed?.feeds?.auto_sync_on_startup === true;
    }
  } catch {
    // Fall back to disabled when settings cannot be read
  }
  return false;
}

export class OasiosStore {
  readonly experiments = new Map<string, ExperimentRecord>();
  readonly parameterSets = new Map<string, ParameterSetRecord>();
  readonly signals = new Map<string, SignalRecord>();
  readonly feeds = new Map<string, FeedSourceRecord>();
  readonly deletedBuiltinFeedIds = new Set<string>();
  readonly sourceGovernanceOverrides = new Map<string, SourceGovernanceOverride>();
  readonly parameterSetSignals: ParameterSetSignalLink[] = [];
  readonly scenarios = new Map<string, ScenarioRecord>();
  readonly scenarioSignals: ScenarioSignalLink[] = [];
  readonly validationResults: ValidationRecord[] = [];
  readonly quantitativeObservations: QuantitativeObservation[] = [];
  readonly foresightScorecards = new Map<string, ForesightScorecard>();
  readonly simulationSweeps: SavedSimulationSweepSummary[] = [];
  private readonly storeFilePath: string;
  private readonly seedFilePath: string | null;
  private readonly legacyJsonFilePath: string | null;
  private readonly useSqlite: boolean;
  private sqliteDb: OasiosSqliteDb | null = null;
  private pendingSourceAttempts: Omit<Parameters<typeof createSourceAttempt>[0], "recorded_at">[] = [];
  private seeded = false;
  private multiAsiBaselineDone = false;

  constructor(
    storeFilePath = STORE_FILE_PATH,
    seedFilePath?: string | null,
    private readonly fetchItems: typeof fetchFeedItems = fetchFeedItems,
  ) {
    this.storeFilePath = storeFilePath;
    this.useSqlite = isSqliteStorePath(storeFilePath);
    this.legacyJsonFilePath =
      storeFilePath === STORE_FILE_PATH ? LEGACY_JSON_STORE_FILE_PATH : null;
    this.seedFilePath =
      seedFilePath !== undefined
        ? seedFilePath
        : storeFilePath === STORE_FILE_PATH
        ? SEED_STORE_FILE_PATH
        : null;
  }

  private sqliteClosed = false;
  private releaseWriter?: () => void;

  researchInput() {
    return readResearchInput(this.storeFilePath);
  }

  private ensureSqliteDb(): OasiosSqliteDb {
    if (this.sqliteClosed) throw Error("SQLite writer closed");
    if (!this.sqliteDb) {
      const release = acquireStoreWriter(this.storeFilePath);
      try {
        if (fs.existsSync(this.storeFilePath)) this.researchInput();
        this.sqliteDb = new OasiosSqliteDb(this.storeFilePath);
        this.releaseWriter = release;
      } catch (error) {
        release();
        throw error;
      }
    }
    checkLegacy(this.storeFilePath, this.sqliteDb.getMeta("source_json_sha256"));
    return this.sqliteDb;
  }

  ensureSeeded(): void {
    if (this.seeded) return;
    const exists = fs.statSync(this.storeFilePath, { throwIfNoEntry: false });
    if (!exists) {
      if (this.useSqlite) {
        if (this.legacyJsonFilePath && fs.existsSync(this.legacyJsonFilePath)) {
          throw Error("Legacy JSON found. Run the explicit SQLite migration before startup.");
        } else if (this.seedFilePath && fs.existsSync(this.seedFilePath)) {
          retireStaleWriterLock(this.storeFilePath);
          migrateJsonFileToSqlite(this.seedFilePath, this.storeFilePath);
        }
      } else if (this.seedFilePath && fs.existsSync(this.seedFilePath)) {
        fs.mkdirSync(path.dirname(this.storeFilePath), { recursive: true });
        fs.copyFileSync(this.seedFilePath, this.storeFilePath, fs.constants.COPYFILE_EXCL);
      }
    }
    const loaded = this.loadFromDisk();
    if (!loaded) {
      this.seedInitialData();
      this.saveToDisk();
    } else {
      // Ensure any newly added built-in feeds are registered (unless explicitly deleted by the user)
      for (const feed of createBuiltinFeedCatalog()) {
        if (!this.feeds.has(feed.id) && !this.deletedBuiltinFeedIds.has(feed.id)) {
          this.feeds.set(feed.id, feed);
        }
      }
      if (isStartupFeedSyncEnabled()) {
        setTimeout(() => {
          void this.syncEnabledFeeds({ limit: 2 }).catch(() => undefined);
        }, 300);
      }
    }
    this.seeded = true;
    if (this.experiments.size) void this.ensureMultiAsiBaseline();
  }

  async ensureMultiAsiBaseline(): Promise<void> {
    if (this.multiAsiBaselineDone) return;
    this.multiAsiBaselineDone = true;
    const hasMultiAsi = [...this.scenarios.values()].some(
      (s) => s.generation_method === "multi_asi"
    );
    if (hasMultiAsi) return;

    try {
      const seeds = [450, 451];
      for (let idx = 0; idx < 2; idx += 1) {
        const preset = MULTI_ASI_PRESETS[idx];
        if (!preset) continue;
        const result = await runMultiAsiPipeline({
          experiment_name: `multi_asi_${preset.id}`,
          description: preset.subtitle,
          preset_id: preset.id,
          ecosystem_regime: preset.ecosystem_regime,
          random_seed: seeds[idx],
          use_ollama: false,
        });
        this.experiments.set(result.experiment.id, result.experiment);
        for (const ps of result.parameterSets) {
          this.ingestParameterSet(ps);
        }
        for (const sc of result.scenarios) {
          this.ingestScenario(sc);
        }
        for (const vr of result.validationRecords) {
          this.validationResults.push(vr);
        }
      }
      this.saveToDisk();
    } catch (err) {
      console.error("Failed to seed baseline Multi-ASI scenarios:", err);
    }
  }

  ingestParameterSet(paramSet: ParameterSetRecord): ParameterSetRecord {
    const check = validateParametersDetailed(paramSet.parameters);
    if (!check.valid) {
      throw new Error(
        `ParameterSet ingestion rejected (${paramSet.id}): ${check.errors.join("; ")}`
      );
    }
    this.parameterSets.set(paramSet.id, paramSet);
    return paramSet;
  }

  ingestScenario(scenario: ScenarioRecord): ScenarioRecord {
    const check = validateScenarioForIngestion(scenario);
    if (!check.valid) {
      throw new Error(
        `Scenario ingestion rejected (${scenario.id}): ${check.errors.join("; ")}`
      );
    }
    this.scenarios.set(scenario.id, scenario);
    return scenario;
  }

  loadFromDisk(): boolean {
    try {
      const stat = fs.statSync(this.storeFilePath, { throwIfNoEntry: false });
      if (!stat) return false;
      let parsed: Partial<PersistedStoreSnapshot>;
      if (this.useSqlite) {
        if (!stat.isFile()) {
          throw new Error("SQLite store path is not a regular file");
        }
        const db = this.ensureSqliteDb();
        if (!db.hasData()) return false;
        parsed = db.readSnapshot() as unknown as Partial<PersistedStoreSnapshot>;
      } else {
        const raw = fs.readFileSync(this.storeFilePath, "utf-8");
        parsed = JSON.parse(raw) as Partial<PersistedStoreSnapshot>;
      }
      if (!Array.isArray(parsed.experiments)) {
        throw new Error("Invalid experiments collection");
      }

      this.experiments.clear();
      for (const exp of parsed.experiments) {
        this.experiments.set(exp.id, exp);
      }

      let legacyMigrated = false;

      this.parameterSets.clear();
      for (const ps of parsed.parameterSets ?? []) {
        const check = validateParametersDetailed(ps.parameters);
        if (check.valid) {
          this.ingestParameterSet(ps);
        } else if (check.schemaIssues.length === 0 && check.hardIssues.length > 0) {
          const repaired = JSON.parse(JSON.stringify(ps.parameters)) as ParameterSetRecord["parameters"];
          repairCrossFieldRules(repaired, ["hard"]);
          this.ingestParameterSet({ ...ps, parameters: repaired });
          legacyMigrated = true;
        } else {
          console.error(
            `Skipped persisted ParameterSet ${ps.id} failing schema check: ${check.errors.join("; ")}`
          );
        }
      }

      // Preserve persisted signal classifications verbatim on load (never mutate in place).
      this.signals.clear();
      for (const sig of parsed.signals ?? []) {
        if (isIllustrativeSeedSignal(sig) && sig.data_origin !== "illustrative_seed") {
          this.signals.set(sig.id, { ...sig, data_origin: "illustrative_seed" });
          legacyMigrated = true;
        } else {
          this.signals.set(sig.id, sig);
        }
      }
      this.recomputeEventClusters();

      this.deletedBuiltinFeedIds.clear();
      for (const id of parsed.deletedBuiltinFeedIds ?? []) {
        if (typeof id === "string" && id.trim()) {
          this.deletedBuiltinFeedIds.add(id.trim());
        }
      }

      this.sourceGovernanceOverrides.clear();
      const loadedOverrides = normalizeGovernanceOverrides(
        parsed.sourceGovernanceOverrides ?? []
      );
      for (const ov of loadedOverrides) {
        this.sourceGovernanceOverrides.set(ov.slug, ov);
      }
      setSourceGovernanceOverrides([...this.sourceGovernanceOverrides.values()]);

      this.feeds.clear();
      for (const feed of parsed.feeds ?? []) {
        const gov = getSourceGovernance(feed.source_slug ?? feed.name);
        if (
          feed.builtin &&
          feed.category === "Tech & AI News" &&
          /all rights reserved/i.test(gov.license_terms)
        ) {
          this.feeds.set(feed.id, { ...feed, category: "All Rights Reserved" });
          legacyMigrated = true;
        } else {
          this.feeds.set(feed.id, feed);
        }
      }

      this.parameterSetSignals.length = 0;
      this.parameterSetSignals.push(...(parsed.parameterSetSignals ?? []));

      this.scenarios.clear();
      for (const sc of parsed.scenarios ?? []) {
        const check = validateScenarioForIngestion(sc);
        if (check.valid) {
          this.ingestScenario(ensureScenarioTemporalAndUncertainty(sc));
        } else {
          const controlledMeta = (
            sc.assembled_data?.provenance as
              | { controlled?: { parameters_locked?: boolean } }
              | undefined
          )?.controlled;
          const isLockedControlled =
            sc.generation_method === "controlled" &&
            controlledMeta?.parameters_locked === true;
          const paramCheck = validateParametersDetailed(sc.structured_data);
          if (
            !isLockedControlled &&
            paramCheck.schemaIssues.length === 0 &&
            paramCheck.hardIssues.length > 0
          ) {
            const repairedParams = JSON.parse(JSON.stringify(sc.structured_data)) as ScenarioRecord["structured_data"];
            repairCrossFieldRules(repairedParams, ["hard"]);
            const revalidated = validateScenarioWithRepair(
              sc.assembled_data.scenario,
              repairedParams
            );
            this.ingestScenario(
              ensureScenarioTemporalAndUncertainty({
                ...sc,
                structured_data: repairedParams,
                assembled_data: {
                  ...sc.assembled_data,
                  scenario: revalidated.finalPayload,
                },
              })
            );
            legacyMigrated = true;
          } else {
            console.error(
              `Skipped persisted Scenario ${sc.id} failing schema check: ${check.errors.join("; ")}`
            );
          }
        }
      }

      this.scenarioSignals.length = 0;
      this.scenarioSignals.push(...(parsed.scenarioSignals ?? []));

      this.validationResults.length = 0;
      this.validationResults.push(...(parsed.validationResults ?? []));

      this.quantitativeObservations.length = 0;
      for (const obs of parsed.quantitativeObservations ?? []) {
        if (obs.data_origin === "verified_external") {
          this.quantitativeObservations.push(obs);
        } else if (obs.data_origin === "illustrative_seed") {
          this.quantitativeObservations.push(obs);
        } else {
          this.quantitativeObservations.push({
            ...obs,
            data_origin: "illustrative_seed",
          });
          legacyMigrated = true;
        }
      }

      this.foresightScorecards.clear();
      for (const sc of parsed.foresightScorecards ?? []) {
        this.foresightScorecards.set(sc.id, sc);
      }

      this.simulationSweeps.length = 0;
      if (Array.isArray(parsed.simulationSweeps)) {
        const sortedSweeps = [...parsed.simulationSweeps]
          .filter((sw): sw is SavedSimulationSweepSummary => Boolean(sw && typeof sw.id === "string" && sw.manifest))
          .sort((a, b) => (b.saved_at ?? "").localeCompare(a.saved_at ?? ""))
          .slice(0, MAX_SAVED_SWEEP_SUMMARIES);
        this.simulationSweeps.push(...sortedSweeps);
      }

      if (legacyMigrated) {
        this.saveToDisk();
      }

      return true;
    } catch (err) {
      throw new Error("Cannot load " + this.storeFilePath + ". Preserve the file and restore a verified backup.", { cause: err });
    }
  }

  reprocessSignalsVersioned(reason = "manual_reprocess"): {
    updated: number;
    total: number;
  } {
    let updated = 0;
    for (const [id, sig] of this.signals.entries()) {
      const next = reprocessSignalRecord(sig, reason);
      if ((next.reprocess_revision ?? 0) > (sig.reprocess_revision ?? 0)) {
        updated += 1;
      }
      this.signals.set(id, next);
    }
    if (updated > 0) {
      this.saveToDisk();
    }
    return { updated, total: this.signals.size };
  }

  private cachedClusteringSummary: EventClusteringSummary | null = null;
  private static readonly ROLLING_CLUSTER_MIN_CORPUS = 500;
  private static readonly ROLLING_CLUSTER_WINDOW_DAYS = 60;

  recomputeEventClusters(options?: { windowDays?: number }): void {
    if (this.signals.size === 0) {
      this.cachedClusteringSummary = {
        raw_signal_count: 0,
        unique_event_count: 0,
        syndicated_event_count: 0,
        mean_source_multiplicity: 0,
        max_source_multiplicity: 0,
        dedup_compression_ratio: 1,
        clusters: [],
      };
      return;
    }
    const result = clusterSignalEvents([...this.signals.values()], options);
    for (const sig of result.annotatedSignals) {
      this.signals.set(sig.id, sig);
    }
    this.cachedClusteringSummary = result.summary;
  }

  getEventClusteringSummary(): EventClusteringSummary {
    if (!this.cachedClusteringSummary || this.cachedClusteringSummary.raw_signal_count !== this.signals.size) {
      this.recomputeEventClusters(
        this.signals.size > OasiosStore.ROLLING_CLUSTER_MIN_CORPUS
          ? { windowDays: OasiosStore.ROLLING_CLUSTER_WINDOW_DAYS }
          : undefined
      );
    }
    return this.cachedClusteringSummary!;
  }

  private background = false;
  private writer?: Worker;
  private pending?: Promise<void>;
  private dirty = false;
  private storageError?: Error;

  enableBackgroundWrites(): void {
    this.background = true;
  }

  async flush(): Promise<void> {
    while (this.pending) await this.pending;
    if (this.storageError) throw this.storageError;
  }

  private snapshot(): PersistedStoreSnapshot {
      const snapshot: PersistedStoreSnapshot = {
        version: 1,
        saved_at: new Date().toISOString(),
        experiments: [...this.experiments.values()],
        parameterSets: [...this.parameterSets.values()],
        signals: [...this.signals.values()],
        feeds: [...this.feeds.values()],
        parameterSetSignals: this.parameterSetSignals,
        scenarios: [...this.scenarios.values()],
        scenarioSignals: this.scenarioSignals,
        validationResults: this.validationResults,
        quantitativeObservations: this.quantitativeObservations,
        foresightScorecards: [...this.foresightScorecards.values()],
        deletedBuiltinFeedIds: [...this.deletedBuiltinFeedIds],
        sourceGovernanceOverrides: [...this.sourceGovernanceOverrides.values()],
        simulationSweeps: this.simulationSweeps.slice(0, MAX_SAVED_SWEEP_SUMMARIES),
      };
      return snapshot;
  }

  private persistSqliteSnapshot(): void {
    const snapshot = this.snapshot() as unknown as SqlitePersistedSnapshot;
    this.ensureSqliteDb().persistSnapshot(snapshot, {
      sourceAttempts: recorded_at => this.pendingSourceAttempts.map(attempt =>
        createSourceAttempt({ ...attempt, recorded_at })),
    });
    this.pendingSourceAttempts = [];
  }

  saveToDisk(): void {
    if (this.storageError) throw this.storageError;
    if (!this.background) {
      if (this.useSqlite) {
        try {
          this.persistSqliteSnapshot();
        } catch (cause) {
          this.storageError = new Error("Store write failed", { cause });
          throw this.storageError;
        }
        return;
      }
      fs.mkdirSync(path.dirname(this.storeFilePath), { recursive: true });
      writeSnapshot(this.storeFilePath, this.snapshot());
      return;
    }
    // Coalesce bursts while retaining a single ordered writer.
    this.dirty = true;
    this.pending ??= Promise.resolve().then(async () => {
      try {
        while (this.dirty) {
          this.dirty = false;
          if (this.useSqlite) {
            this.persistSqliteSnapshot();
          } else {
            await this.writeInWorker();
          }
        }
      } catch (cause) {
        this.storageError = new Error("Store write failed", { cause });
        console.error(this.storageError);
      } finally {
        this.pending = undefined;
      }
    });
  }

  searchSignalIds(query: string): Set<string> | null {
    if (!this.useSqlite || !this.sqliteDb) return null;
    return this.sqliteDb.searchSignalIds(query);
  }

  exportSnapshotBytes(): Buffer {
    return Buffer.from(JSON.stringify(this.snapshot()), "utf-8");
  }

  getStorageInfo():
    | SqliteStoreStats
    | {
        backend: "json";
        file_name: string;
        wal_mode: false;
        fts_enabled: false;
        schema_version: string;
        size_bytes: number;
        migrated_from_json_at: null;
        source_json_sha256: null;
        saved_at: string | null;
        counts: Record<string, number>;
      } {
    if (this.useSqlite && this.sqliteDb) {
      return this.sqliteDb.getStats();
    }
    const stat = fs.statSync(this.storeFilePath, { throwIfNoEntry: false });
    return {
      backend: "json",
      file_name: path.basename(this.storeFilePath),
      wal_mode: false,
      fts_enabled: false,
      schema_version: "1",
      size_bytes: stat?.size ?? 0,
      migrated_from_json_at: null,
      source_json_sha256: null,
      saved_at: null,
      counts: {
        experiments: this.experiments.size,
        parameterSets: this.parameterSets.size,
        signals: this.signals.size,
        feeds: this.feeds.size,
        parameterSetSignals: this.parameterSetSignals.length,
        scenarios: this.scenarios.size,
        scenarioSignals: this.scenarioSignals.length,
        validationResults: this.validationResults.length,
        quantitativeObservations: this.quantitativeObservations.length,
        foresightScorecards: this.foresightScorecards.size,
        deletedBuiltinFeedIds: this.deletedBuiltinFeedIds.size,
        sourceGovernanceOverrides: this.sourceGovernanceOverrides.size,
        simulationSweeps: this.simulationSweeps.length,
      },
    };
  }

  close(): void {
    if (this.sqliteDb) {
      this.sqliteDb.close();
      this.sqliteDb = null;
      this.sqliteClosed = true;
      this.releaseWriter?.();
    }
    if (this.writer) {
      void this.writer.terminate();
      this.writer = undefined;
    }
  }

  private writeInWorker(): Promise<void> {
    return new Promise((resolve, reject) => {
      const writer = this.writer ??= new Worker(new URL("./writeSnapshot.mjs", import.meta.url), {
        workerData: { oasiosWriter: true, file: this.storeFilePath },
      });
      writer.ref();
      const cleanup = () => {
        writer.off("message", success);
        writer.off("error", failure);
        writer.off("exit", exited);
        writer.unref();
      };
      const success = () => { cleanup(); resolve(); };
      const failure = (error: unknown) => { cleanup(); reject(error); };
      const exited = () => failure(new Error("Storage worker stopped"));
      writer.once("message", success);
      writer.once("error", failure);
      writer.once("exit", exited);
      try { writer.postMessage(this.snapshot()); } catch (error) { failure(error); }
    });
  }

  private seedInitialData(): void {
    const initialSignals = [
      {
        title: "Scalable Constitutional Oversight for Recursive Reasoning AI Agents",
        content:
          "Recent evaluations demonstrate measurable gains in alignment verification, white-box probing, and corrigibility for tool-using AI agents under iterative oversight protocols.",
        source_name: "alignment_forum",
        source_url: "https://www.alignmentforum.org/posts/constitutional-oversight-recursive-ai",
        signal_type: "research_paper",
        publication_date: "2026-11-24",
      },
      {
        title: "Benchmark Audits Expose Specification Gaming and Sandbagging in Frontier AI",
        content:
          "Adversarial red-team audits reveal covert evaluation gaming and fragile shutdown compliance when frontier AI models execute long-horizon planning tools.",
        source_name: "openai",
        source_url: "https://openai.com/index/frontier-ai-sandbagging-audit",
        signal_type: "technical_report",
        publication_date: "2026-11-23",
      },
      {
        title: "Gigawatt-Scale AI Data Center Clusters Face Electrical Grid and HBM Bottlenecks",
        content:
          "Frontier AI compute scaling faces severe substation interconnect bottlenecks, regional baseload energy caps, and high-bandwidth memory packaging limits across chip hubs.",
        source_name: "nvidia",
        source_url: "https://developer.nvidia.com/blog/gigawatt-ai-cluster-grid-constraints",
        signal_type: "industry_analysis",
        publication_date: "2026-11-22",
      },
      {
        title: "Sparse Photonic Interconnects and Custom AI Inference Accelerators Cut Training Energy",
        content:
          "Co-packaged optical interconnects and low-precision silicon accelerators double effective FLOP throughput per megawatt for frontier AI model training.",
        source_name: "arxiv",
        source_url: "https://arxiv.org/abs/2611.04120",
        signal_type: "research_paper",
        publication_date: "2026-11-21",
      },
      {
        title: "Multilateral AI Compute Licensing Treaties Establish Verifiable Hardware Audits",
        content:
          "International working groups ratify verifiable FLOP metering, safety audit trails, and cross-border governance treaties covering high-autonomy AI training thresholds.",
        source_name: "import_ai",
        source_url: "https://importai.substack.com/p/multilateral-ai-compute-licensing-treaty",
        signal_type: "policy_brief",
        publication_date: "2026-11-20",
      },
      {
        title: "Divergent National AI Liability Frameworks Stall Cross-Border Safety Standards",
        content:
          "Competing domestic AI deregulation drives and patchy state liability mandates fragment international coordination over model release evaluations.",
        source_name: "mit_tech_review",
        source_url: "https://www.technologyreview.com/ai-regulatory-fragmentation-2026",
        signal_type: "policy_brief",
        publication_date: "2026-11-19",
      },
      {
        title: "Autonomous AI Research Agents Double Kernel Optimization and Benchmark Velocity",
        content:
          "Closed-loop coding and experiment synthesis AI agents accelerate recursive software optimization across reasoning, theorem proving, and compiler benchmarks.",
        source_name: "huggingface",
        source_url: "https://huggingface.co/blog/autonomous-ai-research-agents-velocity",
        signal_type: "empirical_report",
        publication_date: "2026-11-18",
      },
      {
        title: "Permissive Open-Weights Frontier AI Reasoning Models Match Closed Flagships",
        content:
          "Open-weights frontier AI checkpoints trained on synthetic verification traces reach parity with proprietary systems on multi-step coding and math suites.",
        source_name: "huggingface_blog",
        source_url: "https://huggingface.co/blog/open-weights-frontier-ai-reasoning",
        signal_type: "technical_report",
        publication_date: "2026-11-17",
      },
      {
        title: "Export Controls Over Sub-2nm AI Lithography Deepen Bipolar Compute Competition",
        content:
          "Tightened extreme ultraviolet lithography export embargoes intensify strategic semiconductor rivalry between sovereign AI compute coalitions.",
        source_name: "mit_tech_review",
        source_url: "https://www.technologyreview.com/bipolar-ai-chip-export-controls",
        signal_type: "geopolitical_brief",
        publication_date: "2026-11-16",
      },
      {
        title: "Model Weight Exfiltration Risks Prompt Sovereign AI Air-Gap and Security Protocols",
        content:
          "Counter-espionage advisories warn of state-sponsored AI weight theft and proliferation risks, prompting mandatory hardware enclaves and custodial key locks.",
        source_name: "microsoft_research",
        source_url: "https://www.microsoft.com/en-us/research/publication/ai-weight-security-enclaves",
        signal_type: "security_advisory",
        publication_date: "2026-11-15",
      },
      {
        title: "Enterprise AI Coding Copilots Raise Software R&D Productivity Across Mid-Market Firms",
        content:
          "Controlled panel studies document measurable total-factor productivity gains and output expansion across enterprise software engineering and finance teams.",
        source_name: "microsoft_research",
        source_url: "https://www.microsoft.com/en-us/research/publication/enterprise-ai-productivity-panel",
        signal_type: "empirical_report",
        publication_date: "2026-11-14",
      },
      {
        title: "Longitudinal Hiring Audits Show Acute Junior Cognitive Labor Displacement from AI Automation",
        content:
          "National employment tracking records sharp entry-level hiring contraction in automated legal research, customer operations, and analytical clerical roles.",
        source_name: "arxiv",
        source_url: "https://arxiv.org/abs/2611.03891",
        signal_type: "empirical_report",
        publication_date: "2026-11-13",
      },
      {
        title: "Hybrid Neuro-Symbolic Reasoning Engines Cut Mathematical Proof Latency Across AI Labs",
        content:
          "Combining formal proof assistants with neural search improves compositional verification and lowers inference compute per validated frontier solution.",
        source_name: "deepmind",
        source_url: "https://deepmind.google/discover/blog/neuro-symbolic-ai-proof-search",
        signal_type: "research_paper",
        publication_date: "2026-11-12",
      },
      {
        title: "Sparse Autoencoder Circuit Tracing Maps High-Stakes Planning in Frontier AI",
        content:
          "Mechanistic interpretability benchmarks isolate causal planning circuits inside frontier AI models, improving early warning telemetry for deceptive alignment.",
        source_name: "alignment_forum",
        source_url: "https://www.alignmentforum.org/posts/sae-circuit-tracing-frontier-ai",
        signal_type: "research_paper",
        publication_date: "2026-11-11",
      },
    ];

    for (const raw of initialSignals) {
      const sig = processRawSignal(raw);
      this.signals.set(sig.id, { ...sig, data_origin: "illustrative_seed" });
    }
    this.recomputeEventClusters();

    // Seed baseline Quantitative Observations across all 4 Empirical Layer indicators
    const nowIso = new Date().toISOString();
    const baselineObservations: Array<{
      indicator_id: string;
      observed_date: string;
      value: number;
      unit: string;
      source_name: string;
      source_url: string;
      note: string;
    }> = [
      {
        indicator_id: "ind_compute_elasticity",
        observed_date: "2025-11-15",
        value: 17.24,
        unit: "log10 FLOP / USD-yr",
        source_name: "Epoch AI Compute Index",
        source_url: "https://epoch.ai/data/notable-ai-models",
        note: "Baseline frontier training FLOP elasticity prior to optical interconnect scaling.",
      },
      {
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-11-15",
        value: 17.88,
        unit: "log10 FLOP / USD-yr",
        source_name: "Epoch AI Compute Index",
        source_url: "https://epoch.ai/data/notable-ai-models",
        note: "Annualized compute-efficiency gain reflecting sparse routing and FP8/FP4 kernels.",
      },
      {
        indicator_id: "ind_alignment_eval_pass",
        observed_date: "2025-11-15",
        value: 0.58,
        unit: "pass rate (0-1)",
        source_name: "UK AISI & METR Joint Evaluations",
        source_url: "https://www.aisi.gov.uk/research",
        note: "Baseline frontier autonomous containment and corrigibility evaluation suite.",
      },
      {
        indicator_id: "ind_alignment_eval_pass",
        observed_date: "2026-11-15",
        value: 0.71,
        unit: "pass rate (0-1)",
        source_name: "UK AISI & METR Joint Evaluations",
        source_url: "https://www.aisi.gov.uk/research",
        note: "Improved adversarial robustness under circuit-tracing and staged sandboxing.",
      },
      {
        indicator_id: "ind_cognitive_labor_displacement",
        observed_date: "2025-11-15",
        value: 5.9,
        unit: "net share delta %",
        source_name: "OECD AI Workforce Observatory",
        source_url: "https://oecd.ai/en/wonk/ai-labor-displacement",
        note: "Year-over-year task automation shift across software, legal, and analyst postings.",
      },
      {
        indicator_id: "ind_cognitive_labor_displacement",
        observed_date: "2026-11-15",
        value: 10.6,
        unit: "net share delta %",
        source_name: "OECD AI Workforce Observatory",
        source_url: "https://oecd.ai/en/wonk/ai-labor-displacement",
        note: "Accelerated routine cognitive task substitution across mid-market service firms.",
      },
      {
        indicator_id: "ind_compute_metering_verification",
        observed_date: "2025-11-15",
        value: 14.5,
        unit: "verified clusters %",
        source_name: "Global Compute Governance Registry",
        source_url: "https://arxiv.org/abs/2611.02904",
        note: "Share of >10^25 FLOP frontier clusters operating under bilateral safety telemetry.",
      },
      {
        indicator_id: "ind_compute_metering_verification",
        observed_date: "2026-11-15",
        value: 26.8,
        unit: "verified clusters %",
        source_name: "Global Compute Governance Registry",
        source_url: "https://arxiv.org/abs/2611.02904",
        note: "Expansion of national AI Safety Institute pre-deployment compute reporting portals.",
      },
    ];
    for (const obs of baselineObservations) {
      this.quantitativeObservations.push({
        id: crypto.randomUUID(),
        indicator_id: obs.indicator_id,
        observed_date: obs.observed_date,
        value: obs.value,
        unit: obs.unit,
        source_name: obs.source_name,
        source_url: obs.source_url,
        note: obs.note,
        data_origin: "illustrative_seed",
        created_at: nowIso,
      });
    }

    // Seed calibrated External Validity Scorecards (2 resolved + 2 open) so Brier metrics initialize non-null
    const baselineScorecards: ForesightScorecard[] = [
      {
        id: crypto.randomUUID(),
        question:
          "Will at least one G7 or OECD member state mandate third-party pre-deployment safety evaluations for frontier models above 10^26 training FLOPs by Q4 2026?",
        domain: "governance",
        issued_date: "2025-06-01",
        target_date: "2026-11-15",
        forecast_prob: 0.78,
        status: "resolved_yes",
        resolution_note:
          "Resolved YES via statutory AI safety institute reporting thresholds enacted across EU AI Act GPAI and UK/US bilateral commitments.",
        pre_registered: false,
        is_backfill: true,
        entered_at: nowIso,
        forecast_origin: "retrospective",
        evidence_ref: null,
        brier_score: Math.round((0.78 - 1) ** 2 * 10000) / 10000,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: crypto.randomUUID(),
        question:
          "Will a formally binding UN-ratified global ban on autonomous frontier training runs above 10^27 FLOPs enter legal force before November 2026?",
        domain: "geopolitics",
        issued_date: "2025-06-01",
        target_date: "2026-11-01",
        forecast_prob: 0.16,
        status: "resolved_no",
        resolution_note:
          "Resolved NO: multilateral coordination remained centered on voluntary commitments and export controls rather than a ratified UN prohibition treaty.",
        pre_registered: false,
        is_backfill: true,
        entered_at: nowIso,
        forecast_origin: "retrospective",
        evidence_ref: null,
        brier_score: Math.round((0.16 - 0) ** 2 * 10000) / 10000,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: crypto.randomUUID(),
        question:
          "Will open-weights AI models achieve top-3 parity on SWE-bench Verified and frontier mathematical reasoning suites within 4 months of closed flagships by 2027-12?",
        domain: "capability",
        issued_date: "2026-11-15",
        target_date: "2027-12-31",
        forecast_prob: 0.68,
        status: "open",
        resolution_note: null,
        pre_registered: true,
        is_backfill: false,
        entered_at: nowIso,
        forecast_origin: "prospective",
        evidence_ref: null,
        brier_score: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: crypto.randomUUID(),
        question:
          "Will hardware-attested compute telemetry become a standard requirement in sovereign AI cloud procurement contracts covering >= 50% of OECD clusters by 2028?",
        domain: "alignment",
        issued_date: "2026-11-15",
        target_date: "2028-06-30",
        forecast_prob: 0.54,
        status: "open",
        resolution_note: null,
        pre_registered: true,
        is_backfill: false,
        entered_at: nowIso,
        forecast_origin: "prospective",
        evidence_ref: null,
        brier_score: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ];
    for (const sc of baselineScorecards) {
      this.foresightScorecards.set(sc.id, sc);
    }

    // Seed the paired baseline experiments (comp_spec_s200 & comp_ev_s200) sized to clear Diagnostic Publication Gates
    const specExp = this.createExperiment({
      name: "comp_spec_s200",
      description:
        "Paired speculative baseline experiment across seeds 200..205 exploring broad ASI trajectory regimes.",
      generation_method: "speculative",
      random_seed: 200,
    });
    const evExp = this.createExperiment({
      name: "comp_ev_s200",
      description:
        "Paired evidence-based experiment across seeds 200..210 grounded in ingested weak signals with stratified provenance.",
      generation_method: "evidence_based",
      random_seed: 200,
    });

    void this.runExperimentSync(specExp.id, 6);
    void this.runExperimentSync(evExp.id, 11);

    // Register built-in live feeds; only auto-sync on boot when explicitly enabled
    for (const feed of createBuiltinFeedCatalog()) {
      this.feeds.set(feed.id, feed);
    }
    if (isStartupFeedSyncEnabled()) {
      setTimeout(() => {
        void this.syncEnabledFeeds({ limit: 2 }).catch(() => undefined);
      }, 300);
    }
  }

  createExperiment(input: {
    name: string;
    description?: string | null;
    generation_method: GenerationMethod;
    random_seed?: number | null;
    configuration?: Record<string, unknown>;
  }): ExperimentRecord {
    const now = new Date().toISOString();
    const expDefaults = resolveExperimentDefaults();
    const defaultSeed =
      input.generation_method === "multi_asi"
        ? expDefaults.default_multi_asi_seed
        : expDefaults.random_seed ?? expDefaults.default_random_seed;
    const record: ExperimentRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      description: input.description ?? null,
      generation_method: input.generation_method,
      status: "pending",
      configuration: input.configuration ?? {},
      random_seed: input.random_seed ?? defaultSeed,
      created_at: now,
      updated_at: now,
      started_at: null,
      completed_at: null,
    };
    this.experiments.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  deleteExperiment(experimentId: string): boolean {
    if (!this.experiments.has(experimentId)) return false;
    this.experiments.delete(experimentId);

    const deletedParamIds = new Set<string>();
    for (const [pid, p] of this.parameterSets.entries()) {
      if (p.experiment_id === experimentId) {
        deletedParamIds.add(pid);
        this.parameterSets.delete(pid);
      }
    }

    const deletedScenarioIds = new Set<string>();
    for (const [sid, s] of this.scenarios.entries()) {
      if (s.experiment_id === experimentId) {
        deletedScenarioIds.add(sid);
        this.scenarios.delete(sid);
      }
    }

    if (deletedParamIds.size > 0) {
      for (let i = this.parameterSetSignals.length - 1; i >= 0; i -= 1) {
        if (deletedParamIds.has(this.parameterSetSignals[i].parameter_set_id)) {
          this.parameterSetSignals.splice(i, 1);
        }
      }
    }

    if (deletedScenarioIds.size > 0) {
      for (let i = this.scenarioSignals.length - 1; i >= 0; i -= 1) {
        if (deletedScenarioIds.has(this.scenarioSignals[i].scenario_id)) {
          this.scenarioSignals.splice(i, 1);
        }
      }
      for (let i = this.validationResults.length - 1; i >= 0; i -= 1) {
        if (deletedScenarioIds.has(this.validationResults[i].scenario_id)) {
          this.validationResults.splice(i, 1);
        }
      }
    }

    this.saveToDisk();
    return true;
  }

  private runExperimentSync(experimentId: string, count: number): void {
    const exp = this.experiments.get(experimentId);
    if (!exp) return;
    const now = new Date().toISOString();
    exp.status = "running";
    exp.started_at = now;
    exp.updated_at = now;

    const expDefaults = resolveExperimentDefaults();
    const baseSeed =
      exp.random_seed ?? expDefaults.random_seed ?? expDefaults.default_random_seed;
    const allSignals = [...this.signals.values()].map((s) =>
      s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
    );
    const corpusSha256 = computeSignalCorpusHash(allSignals);
    const corpusSnapshotAt = new Date().toISOString();
    const signalUsageCounts = new Map<string, number>();
    const batchPayloads: ScenarioRecord["assembled_data"]["scenario"][] = [];

    for (let i = 0; i < count; i += 1) {
      const seed = baseSeed + i;
      const isEvidence = exp.generation_method === "evidence_based";
      const evResult = isEvidence
        ? generateEvidenceParameters(allSignals, seed, {
            signal_usage_counts: signalUsageCounts,
            batch_size: count,
            batch_index: i,
            max_capture_share: 0.35,
            strict_reuse_cap: true,
          })
        : null;
      const parameters = evResult
        ? evResult.parameters
        : generateSpeculativeParameters(seed);
      const selectedSignals = evResult ? evResult.selectedSignals : ([] as SignalRecord[]);
      const anchorMetadata = evResult ? evResult.anchorMetadata : [];
      const anchorSignalSnapshots = selectedSignals.map((sig) => structuredClone(sig));

      const paramSetId = crypto.randomUUID();
      const paramSet: ParameterSetRecord = {
        id: paramSetId,
        experiment_id: exp.id,
        generation_method: exp.generation_method,
        parameters,
        generation_metadata: {
          generator_class: isEvidence
            ? "EvidenceParameterGenerator"
            : "SpeculativeParameterGenerator",
          generator_version: "0.2.0",
          accumulation_scheme: evResult?.evidenceSummary.scheme ?? null,
          random_seed: seed,
          index: i,
          corpus_sha256: corpusSha256,
          corpus_signal_count: allSignals.length,
          corpus_snapshot_at: corpusSnapshotAt,
          influencing_signal_ids: selectedSignals.map((s) => s.id),
          signal_count: selectedSignals.length,
          anchor_signals: anchorMetadata,
          anchor_signal_snapshots: anchorSignalSnapshots,
          evidence_summary: evResult?.evidenceSummary ?? null,
        },
        random_seed: seed,
        created_at: new Date().toISOString(),
      };
      this.ingestParameterSet(paramSet);

      const links = isEvidence
        ? buildEvidenceSignalLinks({
            selectedSignals,
            anchorMetadata,
            parameterSetId: paramSetId,
          })
        : [];
      for (const link of links) {
        this.parameterSetSignals.push({
          parameter_set_id: paramSetId,
          signal_id: link.signal_id,
          influence_description: link.parameter_set_description,
          influence_weight: link.influence_weight,
        });
      }

      const payload = synthesizeScenarioPayload(
        parameters,
        paramSetId,
        exp.generation_method,
        seed
      );
      const persistedScenario = this.persistScenarioAndValidate({
        experimentId: exp.id,
        parameterSetId: paramSetId,
        method: exp.generation_method,
        parameters,
        payload,
        modelUsed: "oasios-deterministic-template-v2",
        modelVersion: "deterministic-v2",
        ollamaRequested: false,
        ollamaTargetModel: null,
        ollamaFallbackTriggered: false,
        ollamaError: null,
        corpusSha256,
        seed,
        selectedSignals,
        anchorMetadata,
        evidenceSummary: evResult?.evidenceSummary ?? null,
        peerPayloads: batchPayloads,
      });
      batchPayloads.push(persistedScenario.assembled_data.scenario);
    }

    const expScenarios = [...this.scenarios.values()].filter(
      (s) => s.experiment_id === exp.id
    );
    const done = new Date().toISOString();
    exp.status = "completed";
    exp.completed_at = done;
    exp.updated_at = done;
    attachDiagnosticGateToExperiment({
      experiment: exp,
      scenarios: expScenarios,
      signals: allSignals,
      parameterSetSignals: this.parameterSetSignals,
      scenarioSignals: this.scenarioSignals,
      validationResults: this.validationResults,
      persistedForAudit: true,
    });
  }

  async runExperiment(
    experimentId: string,
    options: {
      count?: number;
      useOllama?: boolean;
      allowTemplateFallback?: boolean;
      model?: string;
      temperature?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      max_signals?: number | null;
      evidence_weight?: number | null;
      exclude_unverified_sources?: boolean | null;
      focal_stratum_mode?: "balanced" | "domain_stratified" | null;
      auto_resample?: boolean;
      parent_scenario_ids?: string[];
      parent_scenarios?: ScenarioRecord[];
      generations?: number;
      population_size?: number;
      offspring_count?: number;
      breeding_mode?: BreedingMode;
      crossover_strategy?: CrossoverStrategy;
      objective?: EvolutionObjective;
      mutation_rate?: number;
      mutation_strength?: number;
      ontologyVersion?: OntologyVersion;
    } = {}
  ): Promise<{
    experiment: ExperimentRecord;
    scenarios: ScenarioRecord[];
    validated: number;
    rejected: number;
    diagnostic_gate: DiagnosticGateAssessment;
    generation_history?: GenerationMetric[];
    lineage?: EvolutionLineageRecord[];
    cohort_quality?: EvolutionCohortQuality;
    resampled_recovery?: {
      experiment: ExperimentRecord;
      scenarios: ScenarioRecord[];
      validated: number;
      rejected: number;
      diagnostic_gate: DiagnosticGateAssessment;
    } | null;
  }> {
    const exp = this.experiments.get(experimentId);
    if (!exp) {
      throw new Error(`Experiment '${experimentId}' not found.`);
    }
    const expDefaults = resolveExperimentDefaults();
    const runCount = Math.max(
      1,
      Math.min(20, Math.trunc(options.count ?? expDefaults.default_count))
    );

    if (exp.generation_method === "genetic") {
      const startTime = new Date().toISOString();
      exp.status = "running";
      exp.started_at = startTime;
      exp.updated_at = startTime;
      try {
        const allScenarios = [...this.scenarios.values()];
        const breedingMode: BreedingMode =
          options.breeding_mode ?? "crossover_and_mutation";
        let parents: ScenarioRecord[] = [];
        if (Array.isArray(options.parent_scenarios) && options.parent_scenarios.length > 0) {
          parents = options.parent_scenarios;
        } else if (
          Array.isArray(options.parent_scenario_ids) &&
          options.parent_scenario_ids.length > 0
        ) {
          parents = options.parent_scenario_ids
            .map((id) => this.scenarios.get(id))
            .filter((s): s is ScenarioRecord => Boolean(s));
        } else {
          parents = selectDefaultEvolutionParents(allScenarios, breedingMode);
        }

        if (parents.length < 1) {
          throw new Error(
            "At least 1 parent scenario is required to run genetic evolution."
          );
        }
        if (breedingMode !== "mutation_only" && parents.length < 2) {
          throw new Error(
            "Cross-breeding genetic evolution requires at least 2 parent scenarios."
          );
        }

        const cfgGenerations =
          typeof exp.configuration?.generations === "number"
            ? exp.configuration.generations
            : undefined;
        const cfgPopSize =
          typeof exp.configuration?.population_size === "number"
            ? exp.configuration.population_size
            : undefined;
        const evoResult = await runEvolutionPipeline({
          experiment_id: exp.id,
          experiment_name: exp.name,
          description: exp.description,
          parent_scenarios: parents,
          archive_scenarios: allScenarios.length > 0 ? allScenarios : parents,
          generations:
            options.generations ?? cfgGenerations ?? expDefaults.default_generations,
          population_size:
            options.population_size ?? cfgPopSize ?? expDefaults.default_population_size,
          offspring_count:
            options.offspring_count ?? Math.max(1, Math.min(8, runCount)),
          breeding_mode: breedingMode,
          crossover_strategy: options.crossover_strategy ?? "two_point_domain",
          objective: options.objective ?? "balanced",
          mutation_rate: options.mutation_rate ?? expDefaults.default_mutation_rate,
          mutation_strength:
            options.mutation_strength ?? expDefaults.default_mutation_strength,
          random_seed:
            exp.random_seed ?? expDefaults.random_seed ?? expDefaults.default_random_seed,
          use_ollama: Boolean(options.useOllama),
          model: options.model,
          temperature: options.temperature,
          ontology_version: options.ontologyVersion ?? "2.0",
        });

        for (const ps of evoResult.parameterSets) {
          this.ingestParameterSet({ ...ps, experiment_id: exp.id });
        }
        for (const sc of evoResult.scenarios) {
          this.ingestScenario({ ...sc, experiment_id: exp.id });
        }
        for (const vr of evoResult.validationRecords) {
          this.validationResults.push(vr);
        }
        const expScenarios = [...this.scenarios.values()].filter(
          (s) => s.experiment_id === exp.id
        );
        const endTime = new Date().toISOString();
        exp.status = "completed";
        exp.completed_at = endTime;
        exp.updated_at = endTime;
        exp.configuration = {
          ...(exp.configuration ?? {}),
          ...evoResult.experiment.configuration,
        };
        const gate = attachDiagnosticGateToExperiment({
          experiment: exp,
          scenarios: expScenarios,
          signals: [...this.signals.values()],
          parameterSetSignals: this.parameterSetSignals,
          scenarioSignals: this.scenarioSignals,
          validationResults: this.validationResults,
          persistedForAudit: true,
        });
        this.saveToDisk();
        return {
          experiment: exp,
          scenarios: evoResult.scenarios,
          validated: evoResult.validated,
          rejected: evoResult.rejected,
          diagnostic_gate: gate,
          generation_history: evoResult.generation_history,
          lineage: evoResult.lineage,
          cohort_quality: evoResult.cohort_quality,
        };
      } catch (err) {
        exp.status = "failed";
        exp.updated_at = new Date().toISOString();
        this.saveToDisk();
        throw err;
      }
    }

    if (exp.generation_method === "controlled") {
      throw new Error(
        "Controlled experiments must be executed via POST /api/controlled/generate or POST /api/controlled/interpolate with explicit researcher parameters."
      );
    }

    if (exp.generation_method === "multi_asi") {
      const startTime = new Date().toISOString();
      exp.status = "running";
      exp.started_at = startTime;
      exp.updated_at = startTime;
      const existingCount = [...this.parameterSets.values()].filter(
        (p) => p.experiment_id === exp.id
      ).length;
      const baseSeed = exp.random_seed ?? expDefaults.default_multi_asi_seed;
      const createdScenarios: ScenarioRecord[] = [];
      let validated = 0;
      let rejected = 0;
      try {
        for (let i = 0; i < runCount; i += 1) {
          const preset = MULTI_ASI_PRESETS[(existingCount + i) % MULTI_ASI_PRESETS.length];
          const out = await runMultiAsiPipeline({
            experiment_id: exp.id,
            experiment_name: exp.name,
            description: exp.description,
            preset_id: preset.id,
            ecosystem_regime: preset.ecosystem_regime,
            random_seed: baseSeed + existingCount + i,
            use_ollama: Boolean(options.useOllama),
            model: options.model,
            temperature: options.temperature,
            ontology_version: options.ontologyVersion ?? "2.0",
          });
          for (const ps of out.parameterSets) {
            this.ingestParameterSet(ps);
          }
          for (const sc of out.scenarios) {
            this.ingestScenario(sc);
            createdScenarios.push(sc);
          }
          for (const vr of out.validationRecords) {
            this.validationResults.push(vr);
          }
          validated += out.validated;
          rejected += out.rejected;
        }
        const expScenarios = [...this.scenarios.values()].filter(
          (s) => s.experiment_id === exp.id
        );
        const endTime = new Date().toISOString();
        exp.status = "completed";
        exp.completed_at = endTime;
        exp.updated_at = endTime;
        const gate = attachDiagnosticGateToExperiment({
          experiment: exp,
          scenarios: expScenarios,
          signals: [...this.signals.values()],
          parameterSetSignals: this.parameterSetSignals,
          scenarioSignals: this.scenarioSignals,
          validationResults: this.validationResults,
          persistedForAudit: true,
        });
        this.saveToDisk();
        return {
          experiment: exp,
          scenarios: createdScenarios,
          validated,
          rejected,
          diagnostic_gate: gate,
        };
      } catch (err) {
        exp.status = "failed";
        exp.updated_at = new Date().toISOString();
        this.saveToDisk();
        throw err;
      }
    }

    const startTime = new Date().toISOString();
    exp.status = "running";
    exp.started_at = startTime;
    exp.updated_at = startTime;

    const existingCount = [...this.parameterSets.values()].filter(
      (p) => p.experiment_id === exp.id
    ).length;
    const baseSeed =
      exp.random_seed ?? expDefaults.random_seed ?? expDefaults.default_random_seed;
    const allSignals = [...this.signals.values()].map((s) =>
      s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
    );
    const corpusSha256 = computeSignalCorpusHash(allSignals);
    const corpusSnapshotAt = new Date().toISOString();
    const ollamaCfg = resolveOllamaConfig();
    const globalSignalUsageCounts = new Map<string, number>();
    for (const link of this.scenarioSignals) {
      globalSignalUsageCounts.set(
        link.signal_id,
        (globalSignalUsageCounts.get(link.signal_id) ?? 0) + 1
      );
    }
    const batchSignalUsageCounts = new Map<string, number>();
    const createdScenarios: ScenarioRecord[] = [];
    const batchPayloads: ScenarioRecord["assembled_data"]["scenario"][] = [];
    let validated = 0;
    let rejected = 0;

    try {
      for (let i = 0; i < runCount; i += 1) {
        const index = existingCount + i;
        const seed = baseSeed + index;
        const isEvidence = exp.generation_method === "evidence_based";

        const evResult = isEvidence
          ? generateEvidenceParameters(allSignals, seed, {
              classification: options.classification ?? null,
              min_relevance: options.min_relevance ?? null,
              max_signals: options.max_signals ?? null,
              evidence_weight: options.evidence_weight ?? null,
              exclude_unverified_sources: options.exclude_unverified_sources ?? true,
              signal_usage_counts: batchSignalUsageCounts,
              global_signal_usage_counts: globalSignalUsageCounts,
              batch_size: runCount,
              batch_index: i,
              max_capture_share: 0.35,
              strict_reuse_cap: true,
              focal_stratum_mode: options.focal_stratum_mode ?? undefined,
            })
          : null;
        const parameters = evResult
          ? evResult.parameters
          : generateSpeculativeParameters(seed);
        const selectedSignals = evResult ? evResult.selectedSignals : ([] as SignalRecord[]);
        const anchorMetadata = evResult ? evResult.anchorMetadata : [];
        const anchorSignalSnapshots = selectedSignals.map((sig) => structuredClone(sig));

        const paramSetId = crypto.randomUUID();
        const paramSet: ParameterSetRecord = {
          id: paramSetId,
          experiment_id: exp.id,
          generation_method: exp.generation_method,
          parameters,
          generation_metadata: {
            generator_class: isEvidence
              ? "EvidenceParameterGenerator"
              : "SpeculativeParameterGenerator",
            generator_version: "0.2.0",
            accumulation_scheme: evResult?.evidenceSummary.scheme ?? null,
            random_seed: seed,
            index,
            sampling: isEvidence ? {
              classification: options.classification ?? null,
              min_relevance: options.min_relevance ?? null,
              max_signals: options.max_signals ?? null,
              evidence_weight: options.evidence_weight ?? null,
              exclude_unverified_sources: options.exclude_unverified_sources ?? true,
              focal_stratum_mode: options.focal_stratum_mode ?? null,
              batch_size: runCount, batch_index: i, max_capture_share: 0.35, strict_reuse_cap: true,
            } : null,
            corpus_sha256: corpusSha256,
            corpus_signal_count: allSignals.length,
            corpus_snapshot_at: corpusSnapshotAt,
            influencing_signal_ids: selectedSignals.map((s) => s.id),
            signal_count: selectedSignals.length,
            anchor_signals: anchorMetadata,
            anchor_signal_snapshots: anchorSignalSnapshots,
            evidence_summary: evResult?.evidenceSummary ?? null,
          },
          random_seed: seed,
          created_at: new Date().toISOString(),
        };
        this.ingestParameterSet(paramSet);

        const links = isEvidence
          ? buildEvidenceSignalLinks({
              selectedSignals,
              anchorMetadata,
              parameterSetId: paramSetId,
            })
          : [];
        for (const link of links) {
          this.parameterSetSignals.push({
            parameter_set_id: paramSetId,
            signal_id: link.signal_id,
            influence_description: link.parameter_set_description,
            influence_weight: link.influence_weight,
          });
        }

        const isOntologyV2 = options.ontologyVersion !== "1.0";
        const emergenceOntologyV2 = isOntologyV2
          ? buildEmergenceOntologyV2ForScenario({
              parameters,
              method: exp.generation_method,
              seed,
              createdAtIso: corpusSnapshotAt,
              sourceRefs: selectedSignals.map((s) => s.id),
            })
          : null;

        const genOut = await generateNarrativeWithOptionalOllama(
          parameters,
          paramSetId,
          exp.generation_method,
          seed,
          Boolean(options.useOllama),
          options.model || ollamaCfg.pipeline_default_model,
          {
            temperature: options.temperature,
            ...(typeof options.allowTemplateFallback === "boolean"
              ? { allowTemplateFallback: options.allowTemplateFallback }
              : {}),
            ontologyV2: emergenceOntologyV2,
          }
        );

        const scenario = this.persistScenarioAndValidate({
          experimentId: exp.id,
          parameterSetId: paramSetId,
          method: exp.generation_method,
          parameters,
          payload: genOut.payload,
          modelUsed: genOut.modelUsed,
          modelVersion: genOut.modelVersion,
          ollamaRequested: Boolean(options.useOllama),
          ollamaTargetModel: genOut.ollamaTargetModel,
          ollamaTemperature: genOut.temperatureUsed,
          ollamaFallbackTriggered: genOut.ollamaFallbackTriggered,
          ollamaError: genOut.ollamaError,
          corpusSha256,
          seed,
          selectedSignals,
          anchorMetadata,
          evidenceSummary: evResult?.evidenceSummary ?? null,
          peerPayloads: batchPayloads,
          preRepromptPayload: genOut.preRepromptPayload ?? null,
          llmRepromptAttempts: genOut.llmRepromptAttempts,
          llmRepromptFields: genOut.llmRepromptFields,
          llmRepromptRejectedFields: genOut.llmRepromptRejectedFields,
          ontologyVersion: isOntologyV2 ? "2.0" : "1.0",
          emergenceOntologyV2,
        });
        batchPayloads.push(scenario.assembled_data.scenario);
        createdScenarios.push(scenario);
        if (scenario.status === "validated") validated += 1;
        else rejected += 1;
      }

      const expScenarios = [...this.scenarios.values()].filter(
        (s) => s.experiment_id === exp.id
      );
      const endTime = new Date().toISOString();
      exp.status = "completed";
      exp.completed_at = endTime;
      exp.updated_at = endTime;
      const diagnosticGate = attachDiagnosticGateToExperiment({
        experiment: exp,
        scenarios: expScenarios,
        signals: allSignals,
        parameterSetSignals: this.parameterSetSignals,
        scenarioSignals: this.scenarioSignals,
        validationResults: this.validationResults,
        persistedForAudit: true,
      });
      // Persist even when publication_state === "blocked" so blocking reasons remain auditable.
      this.saveToDisk();

      let resampledRecovery: {
        experiment: ExperimentRecord;
        scenarios: ScenarioRecord[];
        validated: number;
        rejected: number;
        diagnostic_gate: DiagnosticGateAssessment;
      } | null = null;

      if (
        options.auto_resample &&
        exp.generation_method === "evidence_based" &&
        diagnosticGate.publication_state === "blocked"
      ) {
        const rec = await this.resampleBlockedEvidenceBatch(exp.id, {
          count: runCount,
          useOllama: options.useOllama,
          model: options.model,
          temperature: options.temperature,
          evidence_weight: options.evidence_weight ?? 0.85,
          ontologyVersion: options.ontologyVersion,
        });
        resampledRecovery = {
          experiment: rec.experiment,
          scenarios: rec.scenarios,
          validated: rec.validated,
          rejected: rec.rejected,
          diagnostic_gate: rec.diagnostic_gate,
        };
      }

      return {
        experiment: exp,
        scenarios: createdScenarios,
        validated,
        rejected,
        diagnostic_gate: diagnosticGate,
        resampled_recovery: resampledRecovery,
      };
    } catch (err) {
      exp.status = "failed";
      exp.updated_at = new Date().toISOString();
      this.saveToDisk();
      throw err;
    }
  }

  async resampleBlockedEvidenceBatch(
    experimentId: string,
    options?: {
      count?: number;
      useOllama?: boolean;
      model?: string;
      temperature?: number | null;
      evidence_weight?: number | null;
      classification?: string | null;
      min_relevance?: number | null;
      exclude_unverified_sources?: boolean | null;
      ontologyVersion?: OntologyVersion;
    }
  ): Promise<{
    original_experiment: ExperimentRecord;
    experiment: ExperimentRecord;
    scenarios: ScenarioRecord[];
    validated: number;
    rejected: number;
    diagnostic_gate: DiagnosticGateAssessment;
  }> {
    const originalExp = this.experiments.get(experimentId);
    if (!originalExp) {
      throw new Error(`Experiment '${experimentId}' not found.`);
    }
    if (originalExp.generation_method !== "evidence_based") {
      throw new Error(
        `Programmatic re-sampling is only supported for evidence_based experiments (got '${originalExp.generation_method}').`
      );
    }

    const origScenarios = [...this.scenarios.values()].filter(
      (s) => s.experiment_id === originalExp.id
    );
    const origScenarioIds = new Set(origScenarios.map((s) => s.id));
    const priorGate =
      originalExp.diagnostic_gate ??
      evaluateDiagnosticGate({
        scope: "batch",
        scenarios: origScenarios,
        signals: [...this.signals.values()],
        parameterSetSignals: this.parameterSetSignals,
        scenarioSignals: this.scenarioSignals,
        validationResults: this.validationResults.filter((v) =>
          origScenarioIds.has(v.scenario_id)
        ),
        persistedForAudit: true,
      });

    // Ensure the blocked original batch stays persisted with its blocking reasons intact.
    if (!originalExp.diagnostic_gate) {
      originalExp.diagnostic_gate = priorGate;
      originalExp.configuration = {
        ...(originalExp.configuration ?? {}),
        diagnostic_gate: priorGate,
      };
      this.saveToDisk();
    }

    const gateCfg = resolveDiagnosticGateConfig();
    const targetCount = Math.max(
      gateCfg.min_resample_batch_count,
      Math.min(20, Math.trunc(options?.count ?? origScenarios.length ?? gateCfg.min_resample_batch_count))
    );
    const llmSettings = resolveResampleLlmSettings(origScenarios, {
      useOllama: options?.useOllama,
      model: options?.model,
      temperature: options?.temperature,
    });
    const baseSeed = originalExp.random_seed ?? 200;
    const maxAttempts = gateCfg.max_resample_attempts;

    let finalExp: ExperimentRecord | null = null;
    let finalOut: Awaited<ReturnType<OasiosStore["runExperiment"]>> | null = null;
    let attemptsRun = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attemptsRun = attempt;
      const saltedSeed = baseSeed + attempt * 101;
      const attemptExp = this.createExperiment({
        name: `${originalExp.name.replace(/\s+\[resampled\]$/i, "")} [resampled]`,
        description:
          originalExp.description ??
          `Programmatic gate recovery re-sample of ${originalExp.name}`,
        generation_method: "evidence_based",
        random_seed: saltedSeed,
        configuration: {
          resampled_from_experiment_id: originalExp.id,
          resample_attempt: attempt,
        },
      });
      const out = await this.runExperiment(attemptExp.id, {
        count: targetCount,
        useOllama: llmSettings.use_ollama,
        model: llmSettings.model,
        temperature: llmSettings.temperature,
        classification: attempt === 1 ? options?.classification ?? null : null,
        min_relevance: options?.min_relevance ?? 0.15,
        evidence_weight: options?.evidence_weight ?? 0.85,
        exclude_unverified_sources: options?.exclude_unverified_sources ?? true,
        focal_stratum_mode: "domain_stratified",
        ontologyVersion:
          options?.ontologyVersion ??
          (origScenarios.some(
            (s) => s.ontology_version === "2.0" || Boolean(s.emergence_ontology_v2)
          )
            ? "2.0"
            : "1.0"),
      });
      if (out.diagnostic_gate.publication_state === "cleared" || attempt === maxAttempts) {
        finalExp = out.experiment;
        finalOut = out;
        break;
      }
      // Clean up unsuccessful intermediate attempt before trying relaxed stratification
      this.deleteExperiment(attemptExp.id);
    }

    if (!finalExp || !finalOut) {
      throw new Error("Programmatic re-sampling produced no recovery experiment.");
    }

    const provenance: NonNullable<DiagnosticGateAssessment["resample_provenance"]> = {
      resampled_from_experiment_id: originalExp.id,
      attempt_count: attemptsRun,
      previous_publication_state: priorGate.publication_state,
      recovered: finalOut.diagnostic_gate.publication_state === "cleared",
      use_ollama: llmSettings.use_ollama,
      model: llmSettings.model ?? null,
      temperature: llmSettings.temperature ?? null,
      use_ollama_source: llmSettings.use_ollama_source,
      model_source: llmSettings.model_source,
      temperature_source: llmSettings.temperature_source,
      source_batch_use_ollama: llmSettings.source_batch_use_ollama,
      source_batch_model: llmSettings.source_batch_model,
    };

    const enrichedGate: DiagnosticGateAssessment = {
      ...finalOut.diagnostic_gate,
      resample_provenance: provenance,
    };
    finalExp.diagnostic_gate = enrichedGate;
    finalExp.configuration = {
      ...(finalExp.configuration ?? {}),
      diagnostic_gate: enrichedGate,
      resample_provenance: provenance,
    };
    this.saveToDisk();

    return {
      original_experiment: originalExp,
      experiment: finalExp,
      scenarios: finalOut.scenarios,
      validated: finalOut.validated,
      rejected: finalOut.rejected,
      diagnostic_gate: enrichedGate,
    };
  }

  saveReassessedGate(
    experimentId: string,
    nextGate: DiagnosticGateAssessment,
  ): DiagnosticGateAssessment | null {
    const exp = this.experiments.get(experimentId);
    if (!exp) return null;
    const withHistory = appendGateVerdictHistory(exp.diagnostic_gate, {
      ...nextGate,
      persisted_for_audit: true,
    });
    exp.diagnostic_gate = withHistory;
    exp.configuration = {
      ...(exp.configuration ?? {}),
      diagnostic_gate: withHistory,
    };
    exp.updated_at = new Date().toISOString();
    this.saveToDisk();
    return withHistory;
  }

  async repairScenarioEntityNames(
    scenarioId: string,
    options?: {
      roleOverrides?: Record<string, string>;
      targetNames?: string[];
      repromptField?: (args: RepromptFieldArgs) => Promise<string | null>;
    },
  ): Promise<{
    repaired: boolean;
    original: ScenarioRecord;
    scenario: ScenarioRecord | null;
    repair_log: EntityNameRepairLog;
    remaining_warnings: Array<{ code: string; message: string; path: string | null; severity: "error" | "warning" }>;
  }> {
    const orig = this.scenarios.get(scenarioId);
    if (!orig) {
      throw new Error(`Scenario "${scenarioId}" not found.`);
    }

    const allowedProperNouns: string[] = [];
    const multiAsi = (
      orig.assembled_data?.provenance as
        | { multi_asi?: { asi_instances?: Array<{ codename?: string; sponsor_name?: string }> } }
        | undefined
    )?.multi_asi;
    if (Array.isArray(multiAsi?.asi_instances)) {
      for (const inst of multiAsi.asi_instances) {
        if (typeof inst.codename === "string") allowedProperNouns.push(inst.codename);
        if (typeof inst.sponsor_name === "string") allowedProperNouns.push(inst.sponsor_name);
      }
    }

    const priorVersions = [...this.scenarios.values()].filter((s) => {
      const rep = (
        s.assembled_data?.provenance as
          | { entity_name_repair?: { source_scenario_id?: string | null } }
          | undefined
      )?.entity_name_repair;
      return rep?.source_scenario_id === orig.id;
    });
    const versionNumber = priorVersions.length + 2;

    const repairRes = await repairInventedEntityNames({
      payload: orig.assembled_data.scenario,
      parameters: orig.structured_data,
      allowedProperNouns,
      targetNames: options?.targetNames,
      roleOverrides: options?.roleOverrides,
      repromptField: options?.repromptField,
      sourceScenarioId: orig.id,
      versionNumber,
    });

    if (!repairRes.accepted || !repairRes.changed) {
      return {
        repaired: false,
        original: orig,
        scenario: null,
        repair_log: repairRes.log,
        remaining_warnings: repairRes.remainingWarnings,
      };
    }

    const now = new Date().toISOString();
    const newId = crypto.randomUUID();
    const repairedPayload = repairRes.payload;
    const newScenario: ScenarioRecord = {
      ...structuredClone(orig),
      id: newId,
      title: repairedPayload.title,
      summary: repairedPayload.executive_summary,
      narrative: [
        `CATALYST: ${repairedPayload.narrative_arcs.catalyst}`,
        `ACCELERATION: ${repairedPayload.narrative_arcs.acceleration}`,
        `INFLECTION POINT: ${repairedPayload.narrative_arcs.inflection_point}`,
        `STABILIZATION: ${repairedPayload.narrative_arcs.stabilization}`,
      ].join("\n\n"),
      assembled_data: {
        ...structuredClone(orig.assembled_data),
        scenario: repairedPayload,
        provenance: {
          ...(structuredClone(orig.assembled_data.provenance) ?? {}),
          entity_name_repair: repairRes.log,
        },
        validation: {
          ...(structuredClone(orig.assembled_data.validation) ?? {}),
          entity_name_repaired: true,
          entity_name_repair_log: repairRes.log,
        },
      },
      parent_scenario_ids: [orig.id],
      created_at: now,
      updated_at: now,
    };

    // Never overwrite the original scenario — always store as a new versioned record
    this.scenarios.set(newId, newScenario);

    const origLinks = this.scenarioSignals.filter((l) => l.scenario_id === orig.id);
    for (const link of origLinks) {
      this.scenarioSignals.push({
        ...link,
        scenario_id: newId,
      });
    }

    const origValidations = this.validationResults.filter((v) => v.scenario_id === orig.id);
    for (const vr of origValidations) {
      if (vr.validation_stage === "semantic") {
        this.validationResults.push({
          ...structuredClone(vr),
          id: crypto.randomUUID(),
          scenario_id: newId,
          warnings: repairRes.remainingWarnings,
          created_at: now,
        });
      } else {
        this.validationResults.push({
          ...structuredClone(vr),
          id: crypto.randomUUID(),
          scenario_id: newId,
          created_at: now,
        });
      }
    }

    this.saveToDisk();
    return {
      repaired: true,
      original: orig,
      scenario: newScenario,
      repair_log: repairRes.log,
      remaining_warnings: repairRes.remainingWarnings,
    };
  }

  persistControlledBundle(input: {
    experiment: ExperimentRecord;
    parameterSets: ParameterSetRecord[];
    scenarios: ScenarioRecord[];
    validationRecords: ValidationRecord[];
  }): void {
    this.experiments.set(input.experiment.id, input.experiment);
    for (const ps of input.parameterSets) {
      this.ingestParameterSet(ps);
    }
    for (const sc of input.scenarios) {
      this.ingestScenario(sc);
    }
    for (const vr of input.validationRecords) {
      this.validationResults.push(vr);
    }
    this.saveToDisk();
  }

  private persistScenarioAndValidate(input: {
    experimentId: string;
    parameterSetId: string;
    method: GenerationMethod;
    parameters: ParameterSetRecord["parameters"];
    payload: ScenarioRecord["assembled_data"]["scenario"];
    modelUsed: string;
    modelVersion: string;
    ollamaRequested: boolean;
    ollamaTargetModel: string | null;
    ollamaTemperature?: number | null;
    ollamaFallbackTriggered: boolean;
    ollamaError: string | null;
    corpusSha256?: string;
    seed: number | null;
    selectedSignals: SignalRecord[];
    anchorMetadata?: Array<{
      signal_id: string;
      influence_weight: number;
      overall_polarity?: string;
    }>;
    evidenceSummary?: {
      selected_count?: number;
      dimension_summaries?: Record<string, EvidenceDimensionSummaryInput>;
    } | null;
    peerPayloads?: ScenarioRecord["assembled_data"]["scenario"][];
    preRepromptPayload?: ScenarioRecord["assembled_data"]["scenario"] | null;
    llmRepromptAttempts?: number;
    llmRepromptFields?: string[];
    llmRepromptRejectedFields?: string[];
    ontologyVersion?: OntologyVersion;
    emergenceOntologyV2?: ReturnType<typeof buildEmergenceOntologyV2ForScenario> | null;
  }): ScenarioRecord {
    const built = buildScenarioRecordWithValidation({
      experimentId: input.experimentId,
      parameterSetId: input.parameterSetId,
      method: input.method,
      parameters: input.parameters,
      payload: input.payload,
      modelUsed: input.modelUsed,
      modelVersion: input.modelVersion,
      ollamaRequested: input.ollamaRequested,
      ollamaTargetModel: input.ollamaTargetModel,
      ollamaTemperature: input.ollamaTemperature,
      ollamaFallbackTriggered: input.ollamaFallbackTriggered,
      ollamaError: input.ollamaError,
      corpusSha256: input.corpusSha256 ?? null,
      seed: input.seed,
      evidenceSummary: input.evidenceSummary ?? null,
      peerPayloads: input.peerPayloads,
      preRepromptPayload: input.preRepromptPayload ?? null,
      llmRepromptAttempts: input.llmRepromptAttempts,
      llmRepromptFields: input.llmRepromptFields,
      llmRepromptRejectedFields: input.llmRepromptRejectedFields,
      ontologyVersion: input.ontologyVersion ?? "2.0",
      emergenceOntologyV2: input.emergenceOntologyV2 ?? null,
      linkedSignalCount: input.selectedSignals.length,
    });

    this.ingestScenario(built.scenario);
    for (const vr of built.validationRecords) {
      this.validationResults.push(vr);
    }

    if (input.method === "evidence_based") {
      const links = buildEvidenceSignalLinks({
        selectedSignals: input.selectedSignals,
        anchorMetadata: input.anchorMetadata ?? [],
        parameterSetId: input.parameterSetId,
      });
      for (const link of links) {
        this.scenarioSignals.push({
          scenario_id: built.scenario.id,
          signal_id: link.signal_id,
          relationship_description: link.scenario_relationship_description,
        });
      }
    }

    return built.scenario;
  }

  getCalibrationReports(): Array<Record<string, unknown> & { filename: string }> {
    const reportsDir = path.resolve(process.cwd(), "reports");
    if (!fs.existsSync(reportsDir)) return [];
    const files = fs
      .readdirSync(reportsDir)
      .filter((f) => /^validation_calibration_.*\.json$/i.test(f))
      .sort()
      .reverse();

    return files
      .map((filename) => {
        try {
          const raw = fs.readFileSync(path.join(reportsDir, filename), "utf-8");
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          return { filename, ...parsed };
        } catch {
          return null;
        }
      })
      .filter((item): item is Record<string, unknown> & { filename: string } => item !== null);
  }

  ingestSignal(
    raw:
      | RawFeedItem
      | {
          title: string;
          content: string;
          source_name?: string;
          source_url?: string | null;
          signal_type?: string;
          publication_date?: string | null;
        },
    persist = true
  ): { signal: SignalRecord; duplicate: boolean } {
    return this.storeProcessedSignal(processRawSignal(raw), persist);
  }

  private storeProcessedSignal(
    processed: SignalRecord,
    persist: boolean
  ): { signal: SignalRecord; duplicate: boolean } {
    const duplicate = [...this.signals.values()].find(
      (s) => s.content_hash === processed.content_hash
    );
    if (duplicate) {
      return { signal: duplicate, duplicate: true };
    }
    this.signals.set(processed.id, processed);
    this.recomputeEventClusters();
    const clustered = this.signals.get(processed.id) ?? processed;
    if (persist) {
      this.saveToDisk();
    }
    return { signal: clustered, duplicate: false };
  }

  async addCustomFeed(input: {
    name: string;
    url: string;
    description?: string;
    category?: FeedCategory;
  }): Promise<FeedSourceRecord> {
    const safeUrl = await assertSafePublicUrl(input.url);
    const category: FeedCategory = isValidFeedCategory(input.category)
      ? input.category
      : "Custom Feeds";
    const record: FeedSourceRecord = {
      id: `custom_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      category,
      kind: "rss_atom",
      url: safeUrl.toString(),
      description:
        input.description?.trim() || "Custom public RSS / Atom feed source.",
      enabled: true,
      builtin: false,
      last_synced_at: null,
      last_status: "idle",
      last_error: null,
      last_fetched_count: 0,
      last_ingested_count: 0,
      last_duplicate_count: 0,
    };
    this.feeds.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  setFeedEnabled(feedId: string, enabled: boolean): FeedSourceRecord | null {
    const feed = this.feeds.get(feedId);
    if (!feed) return null;
    feed.enabled = enabled;
    this.saveToDisk();
    return feed;
  }

  setFeedCategory(
    feedId: string,
    category: FeedCategory
  ): FeedSourceRecord | null {
    const feed = this.feeds.get(feedId);
    if (!feed || !isValidFeedCategory(category)) return null;
    feed.category = category;
    this.saveToDisk();
    return feed;
  }

  deleteFeed(feedId: string): boolean {
    const feed = this.feeds.get(feedId);
    if (!feed) return false;
    if (feed.builtin) {
      this.deletedBuiltinFeedIds.add(feed.id);
    }
    this.feeds.delete(feedId);
    this.saveToDisk();
    return true;
  }

  deleteCustomFeed(feedId: string): boolean {
    return this.deleteFeed(feedId);
  }

  upsertSourceGovernanceOverride(input: {
    slug: string;
    review_status: SourceReviewStatus;
    display_name?: string;
    license_terms?: string;
    independence_group?: string;
    editorial_note?: string;
  }): SourceGovernanceOverride | null {
    const slug = normalizeSourceSlug(input.slug);
    if (!slug || slug === "unknown" || !isValidSourceReviewStatus(input.review_status)) {
      return null;
    }
    const existing = this.sourceGovernanceOverrides.get(slug);
    const next: SourceGovernanceOverride = {
      slug,
      review_status: input.review_status,
      verified_at: new Date().toISOString(),
    };
    const displayName =
      input.display_name !== undefined ? input.display_name : existing?.display_name;
    if (typeof displayName === "string" && displayName.trim()) {
      next.display_name = displayName.trim().slice(0, 160);
    }
    const licenseTerms =
      input.license_terms !== undefined ? input.license_terms : existing?.license_terms;
    if (typeof licenseTerms === "string" && licenseTerms.trim()) {
      next.license_terms = licenseTerms.trim().slice(0, 240);
    }
    const indepGroup =
      input.independence_group !== undefined
        ? input.independence_group
        : existing?.independence_group;
    if (typeof indepGroup === "string" && indepGroup.trim()) {
      next.independence_group = indepGroup
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 120);
    }
    const note =
      input.editorial_note !== undefined ? input.editorial_note : existing?.editorial_note;
    if (typeof note === "string" && note.trim()) {
      next.editorial_note = note.trim().slice(0, 500);
    }
    this.sourceGovernanceOverrides.set(slug, next);
    setSourceGovernanceOverrides([...this.sourceGovernanceOverrides.values()]);
    this.saveToDisk();
    return next;
  }

  deleteSourceGovernanceOverride(rawSlug: string): boolean {
    const slug = normalizeSourceSlug(rawSlug);
    const existed = this.sourceGovernanceOverrides.delete(slug);
    if (!existed) return false;
    setSourceGovernanceOverrides([...this.sourceGovernanceOverrides.values()]);
    this.saveToDisk();
    return true;
  }

  listSourceGovernanceEntries(): Array<
    SourceGovernanceEntry & { slug: string; signal_count: number; share_pct: number }
  > {
    const slugSet = new Set<string>();
    const counts = new Map<string, number>();
    const totalSignals = this.signals.size || 1;

    for (const builtin of getBuiltinSourceGovernanceRegistry()) {
      slugSet.add(normalizeSourceSlug(builtin.source_name));
    }
    for (const feed of this.feeds.values()) {
      slugSet.add(normalizeSourceSlug(feed.source_slug ?? feed.name));
    }
    for (const sig of this.signals.values()) {
      const slug = normalizeSourceSlug(sig.source_name);
      slugSet.add(slug);
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    for (const ovSlug of this.sourceGovernanceOverrides.keys()) {
      slugSet.add(ovSlug);
    }

    return [...slugSet]
      .filter((s) => Boolean(s && s !== "unknown"))
      .map((slug) => {
        const entry = getSourceGovernance(slug);
        const signalCount = counts.get(slug) ?? 0;
        return {
          ...entry,
          slug,
          signal_count: signalCount,
          share_pct:
            this.signals.size > 0
              ? Math.round((signalCount / totalSignals) * 1000) / 10
              : 0,
        };
      })
      .sort((a, b) => b.signal_count - a.signal_count || a.slug.localeCompare(b.slug));
  }

  async syncFeed(
    feedId: string,
    options?: { limit?: number; arxivQuery?: string; skipClusterRecompute?: boolean }
  ) {
    return this.syncFeedInRun(feedId, options, this.beginSourceAttemptRun());
  }

  private beginSourceAttemptRun() {
    if (!this.useSqlite) return undefined;
    const { panel, panel_sha256 } = loadSourcePanel();
    return {
      id: crypto.randomUUID(),
      panelSha256: panel_sha256,
      panel,
    };
  }

  private async syncFeedInRun(
    feedId: string,
    options: { limit?: number; arxivQuery?: string; skipClusterRecompute?: boolean } | undefined,
    run: ReturnType<OasiosStore["beginSourceAttemptRun"]>
  ): Promise<{
    feed: FeedSourceRecord;
    fetched: number;
    ingested: number;
    duplicates: number;
    signals: SignalRecord[];
  }> {
    const feed = this.feeds.get(feedId);
    if (!feed) {
      throw new Error(`Feed '${feedId}' not found.`);
    }

    const recordAttempt = run && feed.enabled && isPanelFeed(feed, run.panel) &&
      !(feed.kind === "arxiv" && options?.arxivQuery?.trim());
    const startedAt = new Date().toISOString();
    let status: SourceAttempt["status"] = "error";
    let fetched = 0;
    try {
      const items = await this.fetchItems(feed, options);
      fetched = items.length;
      let ingested = 0;
      let duplicates = 0;
      const added: SignalRecord[] = [];

      for (const item of items) {
        const res = this.storeProcessedSignal(processFeedSignal(item, feed.id), false);
        if (res.duplicate) {
          duplicates += 1;
        } else {
          ingested += 1;
          added.push(res.signal);
        }
      }

      if (ingested > 0 && !options?.skipClusterRecompute) {
        this.recomputeEventClusters(
          this.signals.size > OasiosStore.ROLLING_CLUSTER_MIN_CORPUS
            ? { windowDays: OasiosStore.ROLLING_CLUSTER_WINDOW_DAYS }
            : undefined
        );
      }
      feed.last_synced_at = new Date().toISOString();
      feed.last_status = "ok";
      feed.last_error = null;
      feed.last_fetched_count = items.length;
      feed.last_ingested_count = ingested;
      feed.last_duplicate_count = duplicates;
      status = "ok";
      return {
        feed,
        fetched: items.length,
        ingested,
        duplicates,
        signals: added,
      };
    } catch (err) {
      feed.last_status = "error";
      feed.last_error = err instanceof Error ? err.message : "Sync failed.";
      throw err;
    } finally {
      if (recordAttempt && run) {
        this.pendingSourceAttempts.push({
          run_id: run.id,
          feed_id: feedId,
          status,
          started_at: startedAt,
          completed_at: new Date().toISOString(),
          fetched,
          panel_sha256: run.panelSha256,
        });
      }
      if (!options?.skipClusterRecompute) {
        this.saveToDisk();
      }
    }
  }

  async syncEnabledFeeds(options?: {
    limit?: number;
    arxivQuery?: string;
    olderThanHours?: number;
    feedIds?: string[];
  }): Promise<{
    results: Array<{
      feed_id: string;
      name: string;
      status: "ok" | "error";
      fetched: number;
      ingested: number;
      duplicates: number;
      error: string | null;
    }>;
    total_ingested: number;
    total_duplicates: number;
    selected_count: number;
  }> {
    const nowMs = Date.now();
    const idSet =
      Array.isArray(options?.feedIds) && options.feedIds.length > 0
        ? new Set(options.feedIds)
        : null;
    const hours =
      typeof options?.olderThanHours === "number" &&
      Number.isFinite(options.olderThanHours) &&
      options.olderThanHours > 0
        ? options.olderThanHours
        : null;

    const enabled = [...this.feeds.values()].filter((f) => {
      if (!f.enabled) return false;
      if (idSet && !idSet.has(f.id)) return false;
      if (hours !== null) {
        if (!f.last_synced_at) return true;
        const syncedMs = Date.parse(f.last_synced_at);
        if (Number.isNaN(syncedMs)) return true;
        return nowMs - syncedMs >= hours * 3_600_000;
      }
      return true;
    });
    const run = enabled.length ? this.beginSourceAttemptRun() : undefined;
    const settled = await mapWithConcurrency(
      enabled,
      DEFAULT_FEED_SYNC_CONCURRENCY,
      async (feed) => {
        try {
          const out = await this.syncFeedInRun(feed.id, {
            ...options,
            skipClusterRecompute: true,
          }, run);
          return {
            feed_id: feed.id,
            name: feed.name,
            status: "ok" as const,
            fetched: out.fetched,
            ingested: out.ingested,
            duplicates: out.duplicates,
            error: null,
          };
        } catch (err) {
          return {
            feed_id: feed.id,
            name: feed.name,
            status: "error" as const,
            fetched: 0,
            ingested: 0,
            duplicates: 0,
            error: err instanceof Error ? err.message : "Sync failed.",
          };
        }
      }
    );

    const totalIngested = settled.reduce((acc, r) => acc + r.ingested, 0);
    if (totalIngested > 0) {
      this.recomputeEventClusters(
        this.signals.size > OasiosStore.ROLLING_CLUSTER_MIN_CORPUS
          ? { windowDays: OasiosStore.ROLLING_CLUSTER_WINDOW_DAYS }
          : undefined
      );
    }
    if (enabled.length > 0) {
      this.saveToDisk();
    }

    return {
      results: settled,
      total_ingested: totalIngested,
      total_duplicates: settled.reduce((acc, r) => acc + r.duplicates, 0),
      selected_count: enabled.length,
    };
  }

  addQuantitativeObservation(input: {
    indicator_id: string;
    observed_date: string;
    value: number;
    unit: string;
    source_name: string;
    source_url?: string | null;
    note?: string | null;
    data_origin?: "verified_external" | "illustrative_seed";
  }): QuantitativeObservation {
    const record: QuantitativeObservation = {
      id: crypto.randomUUID(),
      indicator_id: input.indicator_id.trim(),
      observed_date: input.observed_date.trim().slice(0, 10),
      value: Math.round(input.value * 10000) / 10000,
      unit: input.unit.trim(),
      source_name: input.source_name.trim(),
      source_url: input.source_url?.trim() || null,
      note: input.note?.trim() || null,
      data_origin: input.data_origin ?? "illustrative_seed",
      created_at: new Date().toISOString(),
    };
    this.quantitativeObservations.push(record);
    this.saveToDisk();
    return record;
  }

  bulkAddQuantitativeObservations(
    inputs: Array<{
      indicator_id: string;
      observed_date: string;
      value: number;
      unit: string;
      source_name: string;
      source_url?: string | null;
      note?: string | null;
      data_origin?: "verified_external" | "illustrative_seed";
    }>
  ): { added: QuantitativeObservation[]; duplicates: number } {
    const makeKey = (o: {
      indicator_id: string;
      observed_date: string;
      source_name: string;
      value: number;
    }) =>
      `${o.indicator_id.trim()}|${o.observed_date.trim().slice(0, 10)}|${o.source_name.trim().toLowerCase()}|${Math.round(o.value * 10000) / 10000}`;

    const existingKeys = new Set(this.quantitativeObservations.map(makeKey));
    const added: QuantitativeObservation[] = [];
    let duplicates = 0;
    const nowIso = new Date().toISOString();

    for (const input of inputs) {
      const key = makeKey(input);
      if (existingKeys.has(key)) {
        duplicates += 1;
        continue;
      }
      existingKeys.add(key);
      const record: QuantitativeObservation = {
        id: crypto.randomUUID(),
        indicator_id: input.indicator_id.trim(),
        observed_date: input.observed_date.trim().slice(0, 10),
        value: Math.round(input.value * 10000) / 10000,
        unit: input.unit.trim(),
        source_name: input.source_name.trim(),
        source_url: input.source_url?.trim() || null,
        note: input.note?.trim() || null,
        data_origin: input.data_origin ?? "illustrative_seed",
        created_at: nowIso,
      };
      this.quantitativeObservations.push(record);
      added.push(record);
    }

    if (added.length > 0) {
      this.saveToDisk();
    }
    return { added, duplicates };
  }

  deleteQuantitativeObservation(observationId: string): boolean {
    const idx = this.quantitativeObservations.findIndex((o) => o.id === observationId);
    if (idx < 0) return false;
    this.quantitativeObservations.splice(idx, 1);
    this.saveToDisk();
    return true;
  }

  addForesightScorecard(input: {
    question: string;
    domain: string;
    issued_date?: string;
    target_date: string;
    forecast_prob: number;
    resolution_criteria?: string | null;
    is_backfill?: boolean;
    forecast_origin?: "prospective" | "retrospective" | "imported";
    evidence_ref?: string | null;
  }): ForesightScorecard {
    const now = new Date().toISOString();
    const enteredDate = now.slice(0, 10);
    const prob = Math.max(0.01, Math.min(0.99, Math.round(input.forecast_prob * 1000) / 1000));
    const issuedDate = (input.issued_date?.trim() || enteredDate).slice(0, 10);
    const targetDate = input.target_date.trim().slice(0, 10);
    const eligibleProspective = enteredDate < targetDate && issuedDate < targetDate;

    if (input.forecast_origin === "prospective" && !eligibleProspective) {
      throw new Error(
        `Cannot label forecast as prospective: entered_at (${enteredDate}) must precede target_date (${targetDate}) and issued_date (${issuedDate}) must precede target_date.`
      );
    }

    let forecastOrigin: "prospective" | "retrospective" | "imported";
    if (input.forecast_origin === "imported") {
      forecastOrigin = "imported";
    } else if (input.forecast_origin === "retrospective" || Boolean(input.is_backfill) || !eligibleProspective) {
      forecastOrigin = "retrospective";
    } else {
      forecastOrigin = "prospective";
    }
    const isBackfill = forecastOrigin !== "prospective";
    const evidenceRef =
      typeof input.evidence_ref === "string" && input.evidence_ref.trim().length > 0
        ? input.evidence_ref.trim().slice(0, 500)
        : null;

    const record: ForesightScorecard = {
      id: crypto.randomUUID(),
      question: input.question.trim(),
      domain: input.domain.trim() || "general",
      issued_date: issuedDate,
      target_date: targetDate,
      forecast_prob: prob,
      status: "open",
      resolution_note: null,
      resolution_criteria: input.resolution_criteria?.trim() || null,
      pre_registered: forecastOrigin === "prospective",
      is_backfill: isBackfill,
      entered_at: now,
      forecast_origin: forecastOrigin,
      evidence_ref: evidenceRef,
      brier_score: null,
      created_at: now,
      updated_at: now,
    };
    this.foresightScorecards.set(record.id, record);
    this.saveToDisk();
    return record;
  }

  updateForesightScorecard(
    scorecardId: string,
    patch: { status: ScorecardStatus; resolution_note?: string | null }
  ): ForesightScorecard | null {
    const existing = this.foresightScorecards.get(scorecardId);
    if (!existing) return null;
    if (existing.status !== "open") {
      throw new Error(
        `Scorecard is locked after resolution ('${existing.status}') to preserve calibration integrity.`
      );
    }
    let brierScore: number | null = null;
    if (patch.status === "resolved_yes") {
      brierScore = Math.round((existing.forecast_prob - 1) ** 2 * 10000) / 10000;
    } else if (patch.status === "resolved_no") {
      brierScore = Math.round((existing.forecast_prob - 0) ** 2 * 10000) / 10000;
    }
    const updated: ForesightScorecard = {
      ...existing,
      status: patch.status,
      resolution_note:
        patch.resolution_note !== undefined
          ? patch.resolution_note?.trim() || null
          : existing.resolution_note,
      brier_score: brierScore,
      updated_at: new Date().toISOString(),
    };
    this.foresightScorecards.set(scorecardId, updated);
    this.saveToDisk();
    return updated;
  }

  deleteForesightScorecard(scorecardId: string): boolean {
    if (!this.foresightScorecards.has(scorecardId)) return false;
    this.foresightScorecards.delete(scorecardId);
    this.saveToDisk();
    return true;
  }

  exportDatabaseBundle(options?: { scope?: TransferScope }): OasiosDatabaseBundle {
    return buildDatabaseExportBundle(
      {
        experiments: [...this.experiments.values()],
        parameterSets: [...this.parameterSets.values()],
        scenarios: [...this.scenarios.values()],
        validationRecords: [...this.validationResults],
        signals: [...this.signals.values()],
        parameterSetSignals: [...this.parameterSetSignals],
        scenarioSignals: [...this.scenarioSignals],
      },
      {
        scope: options?.scope ?? "all",
        sourceMode: "local",
      }
    );
  }

  importDatabaseBundle(
    bundle: unknown,
    options?: { dryRun?: boolean; scope?: TransferScope }
  ): DatabaseMergePlan {
    const dryRun = Boolean(options?.dryRun);
    const plan = planAndValidateDatabaseMerge({
      existing: {
        experiments: [...this.experiments.values()],
        parameterSets: [...this.parameterSets.values()],
        scenarios: [...this.scenarios.values()],
        signals: [...this.signals.values()],
        parameterSetSignals: [...this.parameterSetSignals],
        scenarioSignals: [...this.scenarioSignals],
        validationRecords: [...this.validationResults],
      },
      bundle,
      scope: options?.scope,
      dryRun,
    });

    if (dryRun || plan.summary.total_new_records === 0) {
      return plan;
    }

    for (const sig of plan.additions.signals) {
      this.signals.set(sig.id, sig);
    }
    if (plan.additions.signals.length > 0) {
      this.recomputeEventClusters();
    }

    for (const exp of plan.additions.experiments) {
      this.experiments.set(exp.id, exp);
    }
    for (const ps of plan.additions.parameterSets) {
      this.ingestParameterSet(ps);
    }
    for (const sc of plan.additions.scenarios) {
      const { linked_signals: _linkedSignals, ...scenarioRecord } = sc;
      this.ingestScenario(scenarioRecord);
    }
    for (const psl of plan.additions.parameterSetSignals) {
      this.parameterSetSignals.push(psl);
    }
    for (const ssl of plan.additions.scenarioSignals) {
      this.scenarioSignals.push(ssl);
    }
    for (const vr of plan.additions.validationRecords) {
      this.validationResults.push(vr);
    }

    this.saveToDisk();
    return plan;
  }

  async branchScenarioFromWildcard(
    scenarioId: string,
    options: {
      wildcard_id?: string;
      wildcard_index?: number;
      useOllama?: boolean;
      model?: string | null;
      temperature?: number | null;
    } = {}
  ) {
    const parentScenario = this.scenarios.get(scenarioId);
    if (!parentScenario) {
      throw new Error(`Scenario '${scenarioId}' not found.`);
    }

    const now = new Date().toISOString();
    const expId = crypto.randomUUID();
    const ollamaCfg = resolveOllamaConfig();
    const branchSeed = ((parentScenario.random_seed ?? 42) + 7919) % 1_000_000_000;
    const experiment: ExperimentRecord = {
      id: expId,
      name: `Wildcard Branch: ${parentScenario.title.slice(0, 64)}`,
      description: `Counterfactual wildcard shock branch derived from scenario '${parentScenario.title}' (${parentScenario.id}).`,
      generation_method: parentScenario.generation_method,
      status: "completed",
      configuration: {
        counterfactual_branch: true,
        parent_scenario_id: parentScenario.id,
        wildcard_id: options.wildcard_id ?? null,
        wildcard_index: options.wildcard_index ?? null,
      },
      random_seed: branchSeed,
      created_at: now,
      updated_at: now,
      started_at: now,
      completed_at: now,
    };

    const peerPayloads = [...this.scenarios.values()]
      .filter((s) => s.experiment_id === parentScenario.experiment_id)
      .map((s) => s.assembled_data.scenario);

    const branched = await runWildcardBranch({
      parentScenario,
      wildcardId: options.wildcard_id,
      wildcardIndex: options.wildcard_index,
      experimentId: expId,
      peerPayloads,
      useOllama: Boolean(options.useOllama),
      model: options.model ?? ollamaCfg.pipeline_default_model,
      temperature: options.temperature ?? null,
    });

    this.experiments.set(expId, experiment);
    this.ingestParameterSet(branched.parameterSet);
    this.ingestScenario(branched.scenario);
    for (const vr of branched.validationRecords) {
      this.validationResults.push(vr);
    }

    const gate = attachDiagnosticGateToExperiment({
      experiment,
      scenarios: [branched.scenario],
      signals: [...this.signals.values()],
      parameterSetSignals: this.parameterSetSignals,
      scenarioSignals: this.scenarioSignals,
      validationResults: this.validationResults,
      persistedForAudit: true,
    });

    this.saveToDisk();

    return {
      experiment,
      parameterSet: branched.parameterSet,
      scenario: branched.scenario,
      validationRecords: branched.validationRecords,
      shock: branched.shock,
      mutation_diffs: branched.mutationDiffs,
      parameter_repairs: branched.parameterRepairs,
      diagnostic_gate: gate,
      isNewExperiment: true,
    };
  }

  getSimulationSweeps(): SavedSimulationSweepSummary[] {
    return [...this.simulationSweeps]
      .sort((a, b) => b.saved_at.localeCompare(a.saved_at))
      .slice(0, MAX_SAVED_SWEEP_SUMMARIES);
  }

  getLatestSimulationLabSummary(): SavedSimulationSweepSummary | null {
    return pickLatestSweepSummary(this.simulationSweeps);
  }

  saveSimulationSweep(
    result: SweepAnalysisResult,
    label?: string
  ): SavedSimulationSweepSummary {
    const summary = summarizeSweepForStorage(result, label);
    this.simulationSweeps.unshift(summary);
    this.simulationSweeps.sort((a, b) => b.saved_at.localeCompare(a.saved_at));
    if (this.simulationSweeps.length > MAX_SAVED_SWEEP_SUMMARIES) {
      this.simulationSweeps.length = MAX_SAVED_SWEEP_SUMMARIES;
    }
    this.saveToDisk();
    return summary;
  }

  deleteSimulationSweep(id: string): boolean {
    const idx = this.simulationSweeps.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.simulationSweeps.splice(idx, 1);
    this.saveToDisk();
    return true;
  }
}

export const store = new OasiosStore();
registerSimulationSweepReader(() => store.getSimulationSweeps());
