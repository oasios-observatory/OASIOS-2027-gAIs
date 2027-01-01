import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { OasiosSqliteDb } from "./sqliteStore.ts";
import { readResearchInput } from "./researchDataAccess.ts";
import { getBuiltinSourceGovernanceRegistry } from "./feedConnectors.ts";
import { assertSnapshotBinding, type WeeklySnapshotV1 } from "./weeklySnapshot.ts";
import { verifyForecastRegistry } from "./forecastRegistry.ts";
import { verifyTopicPoolLedger } from "./topicPoolStore.ts";
import { verifyHypothesisLedger } from "./hypothesisStore.ts";
import { recomputeTrendReportSha256, type DvlTrendReportV1 } from "./dvlTrends.ts";
import { verifyDirectionBenchmarkArtifact } from "./directionBenchmarkArtifact.ts";
import { verifyExecutionLedger } from "./executionMetrics.ts";
import { verifyDecisionLedger } from "./researchDecisionStore.ts";
import { verifyOpportunityLedger } from "./researchOpportunityStore.ts";
import { verifyStudyLedger } from "./researchStudyStore.ts";
import { verifyInvestigationLedger } from "./epistemicInvestigationStore.ts";
import { verifyExceptionLedger } from "./exceptionRequestStore.ts";
import {
  computeMandateSha256,
  validateResearchMandateStructure,
  type ResearchMandateV1,
} from "./researchMandate.ts";

export const BACKUP_SCHEMA_VERSION = "oasios-research-backup-v1";
export const BACKUP_MANIFEST_FILE = "backup-manifest.json";
export const BACKUP_STORE_REL = "store/oasios_store.sqlite";
export const BACKUP_DVL_DIR_NAME = "dvl";

export interface BackupFileEntry {
  relative_path: string;
  bytes: number;
  sha256: string;
}

export interface SqliteArtifactVerification {
  bytes: number;
  sha256: string;
  schema_version: string;
  snapshot_version: string;
  saved_at: string;
  integrity_check: "ok";
  source_store_path_sha256: string;
  source_research_input_revision: string;
  content_sha256: string;
  signals_sha256: string;
  feeds_sha256: string;
  governance_sha256: string;
  attempts_sha256: string;
  source_attempts_count: number;
  counts: Record<string, number>;
}

export interface DvlSnapshotVerification {
  relative_path: string;
  iso_week: string;
  snapshot_sha256: string;
  completeness: "complete" | "incomplete";
}

export interface DvlLedgerVerification {
  present: boolean;
  head: string | null;
  entries: number;
  records: number;
}

export interface DvlTrendVerification {
  present: boolean;
  trend_sha256: string | null;
}

export interface DvlTrendScenariosVerification {
  present: boolean;
  scenario_count: number;
  source_trend_sha256: string | null;
}

export interface DvlBenchmarkVerification {
  present: boolean;
  status: "absent" | "valid" | "gated";
  code: string | null;
  dataset_sha256: string | null;
  report_sha256: string | null;
}

export interface DvlMandateSnapshotVerification {
  present: boolean;
  mandate_id: string | null;
  mandate_version: number | null;
  mandate_sha256: string | null;
}

export interface DvlArtifactsSummary {
  snapshots: DvlSnapshotVerification[];
  forecast_registry: DvlLedgerVerification;
  topic_pool: DvlLedgerVerification;
  hypotheses: DvlLedgerVerification;
  execution_events: DvlLedgerVerification;
  decisions: DvlLedgerVerification;
  opportunities?: DvlLedgerVerification;
  studies?: DvlLedgerVerification;
  investigations?: DvlLedgerVerification;
  exception_requests?: DvlLedgerVerification;
  research_mandate: DvlMandateSnapshotVerification;
  trend_report: DvlTrendVerification;
  trend_scenarios: DvlTrendScenariosVerification;
  direction_benchmark: DvlBenchmarkVerification;
}

export interface BackupStoreManifestEntry {
  relative_path: typeof BACKUP_STORE_REL;
  bytes: number;
  sha256: string;
  schema_version: string;
  snapshot_version: string;
  saved_at: string;
  source_store_path_sha256: string;
  source_research_input_revision: string;
  content_sha256: string;
  signals_sha256: string;
  feeds_sha256: string;
  governance_sha256: string;
  attempts_sha256: string;
  source_attempts_count: number;
  counts: Record<string, number>;
}

export interface BackupManifestV1 {
  schema_version: typeof BACKUP_SCHEMA_VERSION;
  created_at: string;
  store: BackupStoreManifestEntry;
  dvl_present: boolean;
  dvl_files: BackupFileEntry[];
  dvl_summary: DvlArtifactsSummary;
  manifest_sha256: string;
}

export interface CreateResearchBackupInput {
  storePath: string;
  dvlDir?: string;
  backupDir: string;
  createdAt?: string;
  /** Optional path to active research_mandate_v1.json to snapshot inside dvl/research_mandate_snapshot.json. */
  mandatePath?: string;
}

export interface BackupVerificationReport {
  valid: true;
  backup_dir: string;
  manifest_sha256: string;
  store: SqliteArtifactVerification;
  dvl_present: boolean;
  dvl_file_count: number;
  dvl_summary: DvlArtifactsSummary;
}

export interface RestoreResearchBackupInput {
  backupDir: string;
  targetStorePath: string;
  targetDvlDir?: string;
}

export interface RestoreResearchBackupResult {
  restored_store_path: string;
  restored_dvl_dir: string | null;
  manifest_sha256: string;
  store_sha256: string;
  content_sha256: string;
  source_research_input_revision: string;
  restored_research_input_revision: string;
  source_attempts_count: number;
  dvl_file_count: number;
  dvl_summary: DvlArtifactsSummary;
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const SNAPSHOT_FILE_RE = /^snapshots\/(\d{4}-W\d{2})\.json$/;

function sha256Hex(bytes: Buffer | string): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function digestCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertValidRelativePosixPath(relPath: string, label: string): void {
  if (
    !relPath ||
    relPath.includes("\0") ||
    relPath.includes("\\") ||
    relPath.startsWith("/") ||
    relPath.endsWith("/") ||
    path.posix.isAbsolute(relPath)
  ) {
    throw new Error(`Invalid relative path for ${label}: ${relPath}`);
  }
  const parts = relPath.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") {
      throw new Error(`Unsafe relative path segment for ${label}: ${relPath}`);
    }
  }
}

function resolveConfinedPath(rootDir: string, relPath: string, label: string): string {
  assertValidRelativePosixPath(relPath, label);
  const rootResolved = path.resolve(rootDir);
  const resolved = path.resolve(rootResolved, ...relPath.split("/"));
  if (!resolved.startsWith(rootResolved + path.sep)) {
    throw new Error(`Path escapes confined root for ${label}: ${relPath}`);
  }
  return resolved;
}

function assertRegularFileNoSymlink(filePath: string, label: string): fs.Stats {
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile()) {
    throw new Error(`${label} must be a regular file (symlinks and special files are refused): ${filePath}`);
  }
  if (stat.nlink !== 1) {
    throw new Error(`${label} must not be hard-linked (nlink=${stat.nlink}): ${filePath}`);
  }
  return stat;
}

function assertDirectoryNoSymlink(dirPath: string, label: string): fs.Stats {
  const stat = fs.lstatSync(dirPath);
  if (!stat.isDirectory()) {
    throw new Error(`${label} must be a real directory (symlinks are refused): ${dirPath}`);
  }
  return stat;
}

function assertNoPathOverlap(pathA: string, labelA: string, pathB: string, labelB: string): void {
  const a = path.resolve(pathA);
  const b = path.resolve(pathB);
  if (a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep)) {
    throw new Error(`${labelA} and ${labelB} must not overlap.`);
  }
}

function assertStoreQuiescent(storePath: string): void {
  for (const suffix of [".writer.lock", ".migration.lock"]) {
    if (fs.lstatSync(storePath + suffix, { throwIfNoEntry: false })) {
      throw new Error(
        `SQLite lock file present (${path.basename(storePath + suffix)}). Stop all writers before backup or restore.`
      );
    }
  }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (fs.lstatSync(storePath + suffix, { throwIfNoEntry: false })) {
      throw new Error(
        `SQLite sidecar present (${path.basename(storePath + suffix)}). Preserve all sidecars, stop writers, and run a clean checkpoint first.`
      );
    }
  }
}

function readJsonFileStrict(filePath: string, label: string): unknown {
  assertRegularFileNoSymlink(filePath, label);
  const raw = fs.readFileSync(filePath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${label}: ${(err as Error).message}`, { cause: err });
  }
}

function writeFileExclusive(filePath: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const fd = fs.openSync(filePath, "wx", 0o600);
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function copyRegularFileExclusive(sourcePath: string, destPath: string, label: string): BackupFileEntry {
  assertRegularFileNoSymlink(sourcePath, label);
  const bytes = fs.readFileSync(sourcePath);
  writeFileExclusive(destPath, bytes);
  return {
    relative_path: path.basename(destPath),
    bytes: bytes.length,
    sha256: sha256Hex(bytes),
  };
}

function verifySqliteArtifact(storePath: string): SqliteArtifactVerification {
  const resolved = path.resolve(storePath);
  assertRegularFileNoSymlink(resolved, "SQLite store");
  assertStoreQuiescent(resolved);

  const fileBytes = fs.readFileSync(resolved);
  const fileSha256 = sha256Hex(fileBytes);

  // Run full PRAGMA integrity_check in read-only immutable mode so no sidecars are created.
  const rawDb = new DatabaseSync(pathToFileURL(resolved).href + "?immutable=1", { readOnly: true });
  try {
    const rows = rawDb.prepare("PRAGMA integrity_check").all() as Array<{ integrity_check?: string }>;
    if (rows.length !== 1 || rows[0]?.integrity_check !== "ok") {
      const detail = rows.map((r) => r.integrity_check ?? "unknown").join("; ");
      throw new Error(`SQLite integrity_check failed: ${detail}`);
    }
  } finally {
    rawDb.close();
  }

  const db = new OasiosSqliteDb(resolved, true);
  try {
    const schemaVersion = db.getMeta("schema_version");
    const snapshotVersion = db.getMeta("snapshot_version");
    const savedAt = db.getMeta("saved_at");
    if (schemaVersion !== "1" || snapshotVersion !== "1" || !savedAt) {
      throw new Error("Unsupported or uninitialized SQLite research store metadata.");
    }
    const snapshot = db.readSnapshot();
    const sourceAttempts = db.readSourceAttempts();
    const governance = snapshot.sourceGovernanceOverrides ?? [];
    const signals = snapshot.signals ?? [];
    const feeds = snapshot.feeds ?? [];
    if (!Array.isArray(signals) || !Array.isArray(feeds) || !Array.isArray(governance)) {
      throw new Error("SQLite store contains invalid research collections.");
    }

    const governance_sha256 = digestCanonical([getBuiltinSourceGovernanceRegistry(), governance]);
    const signals_sha256 = digestCanonical(signals);
    const feeds_sha256 = digestCanonical(feeds);
    const attempts_sha256 = digestCanonical(sourceAttempts);
    const content_sha256 = digestCanonical([snapshot, governance_sha256, sourceAttempts]);
    const source_store_path_sha256 = sha256Hex(fs.realpathSync(resolved));
    const source_research_input_revision = digestCanonical([
      source_store_path_sha256,
      snapshot,
      governance_sha256,
      sourceAttempts,
    ]);

    const counts: Record<string, number> = {
      experiments: snapshot.experiments.length,
      parameterSets: snapshot.parameterSets.length,
      signals: signals.length,
      feeds: feeds.length,
      parameterSetSignals: snapshot.parameterSetSignals.length,
      scenarios: snapshot.scenarios.length,
      scenarioSignals: snapshot.scenarioSignals.length,
      validationResults: snapshot.validationResults.length,
      quantitativeObservations: snapshot.quantitativeObservations?.length ?? 0,
      foresightScorecards: snapshot.foresightScorecards?.length ?? 0,
      deletedBuiltinFeedIds: snapshot.deletedBuiltinFeedIds?.length ?? 0,
      sourceGovernanceOverrides: governance.length,
      simulationSweeps: snapshot.simulationSweeps?.length ?? 0,
      sourceAttempts: sourceAttempts.length,
    };

    return {
      bytes: fileBytes.length,
      sha256: fileSha256,
      schema_version: schemaVersion,
      snapshot_version: snapshotVersion,
      saved_at: savedAt,
      integrity_check: "ok",
      source_store_path_sha256,
      source_research_input_revision,
      content_sha256,
      signals_sha256,
      feeds_sha256,
      governance_sha256,
      attempts_sha256,
      source_attempts_count: sourceAttempts.length,
      counts,
    };
  } finally {
    db.close();
  }
}

function collectAllowedDvlFiles(dvlDir: string): string[] {
  const root = path.resolve(dvlDir);
  assertDirectoryNoSymlink(root, "DVL directory");
  const collected: string[] = [];

  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const name = entry.name;
    if (name.startsWith(".")) {
      throw new Error(`Hidden or temporary entry in DVL directory refused: ${name}`);
    }
    if (name.endsWith(".lock") || name.endsWith(".tmp")) {
      throw new Error(`Active lock or temporary file in DVL directory refused: ${name}`);
    }
    const fullPath = resolveConfinedPath(root, name, `DVL entry ${name}`);
    const stat = fs.lstatSync(fullPath);

    if (stat.isSymbolicLink()) {
      throw new Error(`Symlink in DVL directory refused: ${name}`);
    }
    if (name === "snapshots" && stat.isDirectory()) {
      for (const snapEntry of fs.readdirSync(fullPath, { withFileTypes: true })) {
        const snapName = snapEntry.name;
        if (snapName.startsWith(".") || snapName.endsWith(".lock") || snapName.endsWith(".tmp")) {
          throw new Error(`Unsafe file in DVL snapshots directory refused: snapshots/${snapName}`);
        }
        const rel = `snapshots/${snapName}`;
        const snapFull = resolveConfinedPath(root, rel, `DVL snapshot ${rel}`);
        assertRegularFileNoSymlink(snapFull, `DVL snapshot ${rel}`);
        if (!SNAPSHOT_FILE_RE.test(rel)) {
          throw new Error(`Unexpected file in DVL snapshots directory: ${rel}`);
        }
        collected.push(rel);
      }
      continue;
    }

    if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(`Unsupported or hard-linked entry in DVL directory refused: ${name}`);
    }
    if (!/\.(json|jsonl)$/i.test(name)) {
      throw new Error(`Unexpected non-artifact file in DVL directory refused: ${name}`);
    }
    collected.push(name);
  }

  return collected.sort((a, b) => a.localeCompare(b));
}

function emptyDvlSummary(): DvlArtifactsSummary {
  return {
    snapshots: [],
    forecast_registry: { present: false, head: null, entries: 0, records: 0 },
    topic_pool: { present: false, head: null, entries: 0, records: 0 },
    hypotheses: { present: false, head: null, entries: 0, records: 0 },
    execution_events: { present: false, head: null, entries: 0, records: 0 },
    decisions: { present: false, head: null, entries: 0, records: 0 },
    opportunities: { present: false, head: null, entries: 0, records: 0 },
    studies: { present: false, head: null, entries: 0, records: 0 },
    investigations: { present: false, head: null, entries: 0, records: 0 },
    exception_requests: { present: false, head: null, entries: 0, records: 0 },
    research_mandate: {
      present: false,
      mandate_id: null,
      mandate_version: null,
      mandate_sha256: null,
    },
    trend_report: { present: false, trend_sha256: null },
    trend_scenarios: { present: false, scenario_count: 0, source_trend_sha256: null },
    direction_benchmark: {
      present: false,
      status: "absent",
      code: null,
      dataset_sha256: null,
      report_sha256: null,
    },
  };
}

function verifyDvlArtifacts(dvlDir: string, relFiles: string[]): DvlArtifactsSummary {
  const root = path.resolve(dvlDir);
  const summary = emptyDvlSummary();
  const fileSet = new Set(relFiles);

  for (const rel of relFiles) {
    const fullPath = resolveConfinedPath(root, rel, `DVL artifact ${rel}`);
    assertRegularFileNoSymlink(fullPath, `DVL artifact ${rel}`);

    const snapMatch = SNAPSHOT_FILE_RE.exec(rel);
    if (snapMatch) {
      const parsed = readJsonFileStrict(fullPath, rel) as WeeklySnapshotV1;
      assertSnapshotBinding(parsed, snapMatch[1]);
      summary.snapshots.push({
        relative_path: rel,
        iso_week: parsed.iso_week,
        snapshot_sha256: parsed.snapshot_sha256,
        completeness: parsed.completeness,
      });
      continue;
    }

    if (rel === "dvl_forecast_registry.jsonl") {
      const result = verifyForecastRegistry(fullPath);
      summary.forecast_registry = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.forecasts,
      };
      continue;
    }

    if (rel === "topic_pool.jsonl") {
      const result = verifyTopicPoolLedger(fullPath);
      summary.topic_pool = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.topics,
      };
      continue;
    }

    if (rel === "hypotheses.jsonl") {
      const result = verifyHypothesisLedger(fullPath);
      summary.hypotheses = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.hypotheses,
      };
      continue;
    }

    if (rel === "execution_events.jsonl") {
      const result = verifyExecutionLedger(fullPath);
      summary.execution_events = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.events,
      };
      continue;
    }

    if (rel === "decisions.jsonl") {
      const result = verifyDecisionLedger(fullPath);
      summary.decisions = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.decisions,
      };
      continue;
    }

    if (rel === "opportunities.jsonl") {
      const result = verifyOpportunityLedger(fullPath);
      summary.opportunities = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.active_count,
      };
      continue;
    }

    if (rel === "studies.jsonl") {
      const result = verifyStudyLedger(fullPath);
      summary.studies = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.active_count,
      };
      continue;
    }

    if (rel === "investigations.jsonl") {
      const result = verifyInvestigationLedger(fullPath);
      summary.investigations = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.open_count,
      };
      continue;
    }

    if (rel === "exception_requests.jsonl") {
      const result = verifyExceptionLedger(fullPath);
      summary.exception_requests = {
        present: true,
        head: result.head,
        entries: result.entries,
        records: result.open_count,
      };
      continue;
    }

    if (rel === "research_mandate_snapshot.json") {
      const parsed = readJsonFileStrict(fullPath, rel) as ResearchMandateV1;
      const check = validateResearchMandateStructure(parsed);
      if (!check.ok) {
        throw new Error(`Invalid research mandate snapshot in backup: ${check.errors.join("; ")}`);
      }
      summary.research_mandate = {
        present: true,
        mandate_id: parsed.mandate_id,
        mandate_version: parsed.mandate_version,
        mandate_sha256: computeMandateSha256(parsed),
      };
      continue;
    }

    if (rel === "trends-latest.json") {
      const report = readJsonFileStrict(fullPath, rel) as DvlTrendReportV1;
      if (!isPlainRecord(report) || typeof report.trend_sha256 !== "string") {
        throw new Error("Invalid D4 trend report artifact: missing trend_sha256.");
      }
      const recomputed = recomputeTrendReportSha256(report);
      if (report.trend_sha256 !== recomputed) {
        throw new Error(`D4 trend report hash mismatch (expected ${recomputed}, got ${report.trend_sha256}).`);
      }
      summary.trend_report = {
        present: true,
        trend_sha256: report.trend_sha256,
      };
      continue;
    }

    if (rel === "trend-scenarios-latest.json") {
      const family = readJsonFileStrict(fullPath, rel);
      if (!isPlainRecord(family) || !Array.isArray(family.scenarios)) {
        throw new Error("Invalid D5 trend scenarios artifact.");
      }
      for (let i = 0; i < family.scenarios.length; i += 1) {
        const scenario = family.scenarios[i];
        if (!isPlainRecord(scenario) || typeof scenario.scenario_sha256 !== "string") {
          throw new Error(`Invalid D5 scenario entry at index ${i}: missing scenario_sha256.`);
        }
        const { scenario_sha256, ...body } = scenario;
        const expected = digestCanonical(body);
        if (scenario_sha256 !== expected) {
          throw new Error(`D5 scenario hash mismatch at index ${i}.`);
        }
      }
      summary.trend_scenarios = {
        present: true,
        scenario_count: family.scenarios.length,
        source_trend_sha256:
          typeof family.source_trend_sha256 === "string" ? family.source_trend_sha256 : null,
      };
      continue;
    }

    if (rel === "direction_benchmark_dataset.json" || rel === "direction_benchmark_summary.json") {
      continue; // Verified together below.
    }

    if (rel.endsWith(".json")) {
      const parsed = readJsonFileStrict(fullPath, rel);
      if (!isPlainRecord(parsed) && !Array.isArray(parsed)) {
        throw new Error(`Unexpected JSON root type in DVL artifact ${rel}.`);
      }
    } else if (rel.endsWith(".jsonl")) {
      const text = fs.readFileSync(fullPath, "utf8");
      const lines = text.split("\n").filter((line) => line.trim().length > 0);
      for (let i = 0; i < lines.length; i += 1) {
        try {
          JSON.parse(lines[i]);
        } catch (err) {
          throw new Error(`Invalid JSONL line ${i + 1} in ${rel}: ${(err as Error).message}`, { cause: err });
        }
      }
    }
  }

  const hasDataset = fileSet.has("direction_benchmark_dataset.json");
  const hasSummary = fileSet.has("direction_benchmark_summary.json");
  if (hasDataset || hasSummary) {
    const dataset = hasDataset
      ? readJsonFileStrict(
          resolveConfinedPath(root, "direction_benchmark_dataset.json", "direction benchmark dataset"),
          "direction_benchmark_dataset.json"
        )
      : undefined;
    const storedSummary = hasSummary
      ? readJsonFileStrict(
          resolveConfinedPath(root, "direction_benchmark_summary.json", "direction benchmark summary"),
          "direction_benchmark_summary.json"
        )
      : undefined;
    const verification = verifyDirectionBenchmarkArtifact({ dataset, storedSummary });
    if (
      verification.code === "DIRECTION_BENCHMARK_ARTIFACT_INVALID" ||
      verification.code === "DIRECTION_BENCHMARK_HASH_MISMATCH"
    ) {
      throw new Error(`Direction benchmark artifact verification failed (${verification.code}): ${verification.reason}`);
    }
    summary.direction_benchmark = {
      present: true,
      status: verification.valid ? "valid" : "gated",
      code: verification.code,
      dataset_sha256: verification.dataset_sha256,
      report_sha256: verification.report_sha256,
    };
  }

  summary.snapshots.sort((a, b) => a.relative_path.localeCompare(b.relative_path));
  return summary;
}

function listAllRelativeFilesStrict(rootDir: string, label: string): string[] {
  const root = path.resolve(rootDir);
  assertDirectoryNoSymlink(root, label);
  const files: string[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const fullPath = resolveConfinedPath(root, rel, `${label} entry ${rel}`);
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlink refused inside ${label}: ${rel}`);
      }
      if (stat.isDirectory()) {
        walk(fullPath, rel);
      } else if (stat.isFile()) {
        if (stat.nlink !== 1) {
          throw new Error(`Hard-linked file refused inside ${label}: ${rel}`);
        }
        files.push(rel);
      } else {
        throw new Error(`Special file refused inside ${label}: ${rel}`);
      }
    }
  };

  walk(root, "");
  return files.sort((a, b) => a.localeCompare(b));
}

function validateManifestStructure(raw: unknown): BackupManifestV1 {
  if (!isPlainRecord(raw)) {
    throw new Error("Backup manifest must be a JSON object.");
  }
  if (raw.schema_version !== BACKUP_SCHEMA_VERSION) {
    throw new Error(`Unsupported backup manifest schema_version: ${String(raw.schema_version)}`);
  }
  if (typeof raw.created_at !== "string" || Number.isNaN(Date.parse(raw.created_at))) {
    throw new Error("Backup manifest created_at must be a valid ISO timestamp.");
  }
  if (typeof raw.manifest_sha256 !== "string" || !SHA256_RE.test(raw.manifest_sha256)) {
    throw new Error("Backup manifest manifest_sha256 is missing or malformed.");
  }
  if (!isPlainRecord(raw.store)) {
    throw new Error("Backup manifest store section is invalid.");
  }
  if (raw.store.relative_path !== BACKUP_STORE_REL) {
    throw new Error(`Backup manifest store.relative_path must be ${BACKUP_STORE_REL}.`);
  }
  for (const field of [
    "sha256",
    "source_store_path_sha256",
    "source_research_input_revision",
    "content_sha256",
    "signals_sha256",
    "feeds_sha256",
    "governance_sha256",
    "attempts_sha256",
  ]) {
    if (typeof raw.store[field] !== "string" || !SHA256_RE.test(raw.store[field] as string)) {
      throw new Error(`Backup manifest store.${field} is missing or malformed.`);
    }
  }
  if (
    typeof raw.store.bytes !== "number" ||
    !Number.isInteger(raw.store.bytes) ||
    raw.store.bytes <= 0 ||
    typeof raw.store.source_attempts_count !== "number" ||
    !Number.isInteger(raw.store.source_attempts_count) ||
    raw.store.source_attempts_count < 0 ||
    !isPlainRecord(raw.store.counts)
  ) {
    throw new Error("Backup manifest store byte/count metadata is invalid.");
  }
  if (typeof raw.dvl_present !== "boolean" || !Array.isArray(raw.dvl_files)) {
    throw new Error("Backup manifest dvl metadata is invalid.");
  }
  const seen = new Set<string>();
  for (const entry of raw.dvl_files) {
    if (!isPlainRecord(entry)) {
      throw new Error("Backup manifest dvl_files entry must be an object.");
    }
    if (typeof entry.relative_path !== "string") {
      throw new Error("Backup manifest dvl_files entry missing relative_path.");
    }
    assertValidRelativePosixPath(entry.relative_path, "manifest dvl_files entry");
    if (seen.has(entry.relative_path)) {
      throw new Error(`Duplicate dvl_files entry in backup manifest: ${entry.relative_path}`);
    }
    seen.add(entry.relative_path);
    if (
      typeof entry.bytes !== "number" ||
      !Number.isInteger(entry.bytes) ||
      entry.bytes < 0 ||
      typeof entry.sha256 !== "string" ||
      !SHA256_RE.test(entry.sha256)
    ) {
      throw new Error(`Invalid size/hash for dvl_files entry ${entry.relative_path}.`);
    }
  }
  if (!isPlainRecord(raw.dvl_summary)) {
    throw new Error("Backup manifest dvl_summary is missing.");
  }

  const { manifest_sha256, ...body } = raw;
  const expectedManifestSha = digestCanonical(body);
  if (manifest_sha256 !== expectedManifestSha) {
    throw new Error(
      `Backup manifest hash mismatch (expected ${expectedManifestSha}, got ${manifest_sha256}).`
    );
  }
  return raw as unknown as BackupManifestV1;
}

function assertDvlSummaryMatches(
  expected: DvlArtifactsSummary,
  actual: DvlArtifactsSummary,
  context: string
): void {
  if (canonicalJson(expected) !== canonicalJson(actual)) {
    throw new Error(`${context}: DVL artifact verification summary differs from manifest.`);
  }
}

function assertSqliteMatchesManifest(
  expected: BackupStoreManifestEntry,
  actual: SqliteArtifactVerification,
  context: string
): void {
  if (
    actual.bytes !== expected.bytes ||
    actual.sha256 !== expected.sha256 ||
    actual.schema_version !== expected.schema_version ||
    actual.snapshot_version !== expected.snapshot_version ||
    actual.saved_at !== expected.saved_at ||
    actual.content_sha256 !== expected.content_sha256 ||
    actual.signals_sha256 !== expected.signals_sha256 ||
    actual.feeds_sha256 !== expected.feeds_sha256 ||
    actual.governance_sha256 !== expected.governance_sha256 ||
    actual.attempts_sha256 !== expected.attempts_sha256 ||
    actual.source_attempts_count !== expected.source_attempts_count ||
    canonicalJson(actual.counts) !== canonicalJson(expected.counts)
  ) {
    throw new Error(`${context}: SQLite store metadata or content digest differs from manifest.`);
  }
}

export function createResearchBackup(input: CreateResearchBackupInput): BackupVerificationReport {
  const storePath = path.resolve(input.storePath);
  const backupDir = path.resolve(input.backupDir);
  const dvlDir = input.dvlDir !== undefined ? path.resolve(input.dvlDir) : undefined;

  if (fs.lstatSync(backupDir, { throwIfNoEntry: false })) {
    throw new Error(`Backup destination already exists (refusing to overwrite): ${backupDir}`);
  }
  assertNoPathOverlap(storePath, "SQLite store", backupDir, "backup directory");
  if (dvlDir) {
    assertNoPathOverlap(dvlDir, "DVL directory", backupDir, "backup directory");
  }

  // Verify sources before creating any staging directory.
  const storeVerification = verifySqliteArtifact(storePath);
  const dvlRelFiles = dvlDir ? collectAllowedDvlFiles(dvlDir) : [];
  const dvlSummary = dvlDir ? verifyDvlArtifacts(dvlDir, dvlRelFiles) : emptyDvlSummary();

  const parentDir = path.dirname(backupDir);
  fs.mkdirSync(parentDir, { recursive: true });
  const stagingDir = path.join(
    parentDir,
    `.oasios-backup-staging-${crypto.randomUUID()}`
  );
  fs.mkdirSync(stagingDir, { mode: 0o700 });

  try {
    const stagedStorePath = resolveConfinedPath(stagingDir, BACKUP_STORE_REL, "staged SQLite store");
    const storeCopy = copyRegularFileExclusive(storePath, stagedStorePath, "SQLite store");
    if (storeCopy.sha256 !== storeVerification.sha256 || storeCopy.bytes !== storeVerification.bytes) {
      throw new Error("SQLite store changed while creating backup.");
    }

    const dvlFiles: BackupFileEntry[] = [];
    let finalDvlSummary = dvlSummary;
    if (dvlDir) {
      for (const rel of dvlRelFiles) {
        const src = resolveConfinedPath(dvlDir, rel, `DVL source ${rel}`);
        const dst = resolveConfinedPath(stagingDir, `${BACKUP_DVL_DIR_NAME}/${rel}`, `staged DVL ${rel}`);
        const copied = copyRegularFileExclusive(src, dst, `DVL source ${rel}`);
        dvlFiles.push({
          relative_path: rel,
          bytes: copied.bytes,
          sha256: copied.sha256,
        });
      }
    }

    if (input.mandatePath && !dvlRelFiles.includes("research_mandate_snapshot.json")) {
      const resolvedMandate = path.resolve(input.mandatePath);
      const parsedMandate = readJsonFileStrict(resolvedMandate, "research mandate") as ResearchMandateV1;
      const mandateCheck = validateResearchMandateStructure(parsedMandate);
      if (!mandateCheck.ok) {
        throw new Error(`Active research mandate failed validation during backup: ${mandateCheck.errors.join("; ")}`);
      }
      const dst = resolveConfinedPath(
        stagingDir,
        `${BACKUP_DVL_DIR_NAME}/research_mandate_snapshot.json`,
        "staged research mandate snapshot"
      );
      const copied = copyRegularFileExclusive(resolvedMandate, dst, "research mandate");
      dvlFiles.push({
        relative_path: "research_mandate_snapshot.json",
        bytes: copied.bytes,
        sha256: copied.sha256,
      });
      dvlFiles.sort((a, b) => a.relative_path.localeCompare(b.relative_path));
      finalDvlSummary = {
        ...dvlSummary,
        research_mandate: {
          present: true,
          mandate_id: parsedMandate.mandate_id,
          mandate_version: parsedMandate.mandate_version,
          mandate_sha256: computeMandateSha256(parsedMandate),
        },
      };
    }

    const dvlPresent = Boolean(dvlDir) || dvlFiles.length > 0;

    const manifestBody: Omit<BackupManifestV1, "manifest_sha256"> = {
      schema_version: BACKUP_SCHEMA_VERSION,
      created_at: input.createdAt ?? new Date().toISOString(),
      store: {
        relative_path: BACKUP_STORE_REL,
        bytes: storeVerification.bytes,
        sha256: storeVerification.sha256,
        schema_version: storeVerification.schema_version,
        snapshot_version: storeVerification.snapshot_version,
        saved_at: storeVerification.saved_at,
        source_store_path_sha256: storeVerification.source_store_path_sha256,
        source_research_input_revision: storeVerification.source_research_input_revision,
        content_sha256: storeVerification.content_sha256,
        signals_sha256: storeVerification.signals_sha256,
        feeds_sha256: storeVerification.feeds_sha256,
        governance_sha256: storeVerification.governance_sha256,
        attempts_sha256: storeVerification.attempts_sha256,
        source_attempts_count: storeVerification.source_attempts_count,
        counts: storeVerification.counts,
      },
      dvl_present: dvlPresent,
      dvl_files: dvlFiles,
      dvl_summary: finalDvlSummary,
    };
    const manifest: BackupManifestV1 = {
      ...manifestBody,
      manifest_sha256: digestCanonical(manifestBody),
    };
    writeFileExclusive(
      resolveConfinedPath(stagingDir, BACKUP_MANIFEST_FILE, "backup manifest"),
      canonicalJson(manifest) + "\n"
    );

    // Verify staged backup completely before publishing.
    verifyResearchBackup(stagingDir);
    fs.renameSync(stagingDir, backupDir);
    const published = verifyResearchBackup(backupDir);
    return published;
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    throw err;
  }
}

export function verifyResearchBackup(backupDirInput: string): BackupVerificationReport {
  const backupDir = path.resolve(backupDirInput);
  assertDirectoryNoSymlink(backupDir, "backup directory");

  const manifestPath = resolveConfinedPath(backupDir, BACKUP_MANIFEST_FILE, "backup manifest");
  const manifestRaw = readJsonFileStrict(manifestPath, "backup manifest");
  const manifest = validateManifestStructure(manifestRaw);

  const actualFiles = listAllRelativeFilesStrict(backupDir, "backup directory");
  const expectedFiles = [
    BACKUP_MANIFEST_FILE,
    BACKUP_STORE_REL,
    ...manifest.dvl_files.map((f) => `${BACKUP_DVL_DIR_NAME}/${f.relative_path}`),
  ].sort((a, b) => a.localeCompare(b));

  const actualSet = new Set(actualFiles);
  const expectedSet = new Set(expectedFiles);
  for (const exp of expectedFiles) {
    if (!actualSet.has(exp)) {
      throw new Error(`Missing file in backup directory: ${exp}`);
    }
  }
  for (const act of actualFiles) {
    if (!expectedSet.has(act)) {
      throw new Error(`Unexpected extra file in backup directory: ${act}`);
    }
  }

  const storePath = resolveConfinedPath(backupDir, BACKUP_STORE_REL, "backup SQLite store");
  assertRegularFileNoSymlink(storePath, "backup SQLite store");
  const storeBytes = fs.readFileSync(storePath);
  if (storeBytes.length !== manifest.store.bytes) {
    throw new Error(
      `Backup SQLite store size mismatch: expected ${manifest.store.bytes}, got ${storeBytes.length}.`
    );
  }
  const storeSha = sha256Hex(storeBytes);
  if (storeSha !== manifest.store.sha256) {
    throw new Error(
      `Backup SQLite store hash mismatch: expected ${manifest.store.sha256}, got ${storeSha}.`
    );
  }
  const storeVerification = verifySqliteArtifact(storePath);
  assertSqliteMatchesManifest(manifest.store, storeVerification, "Backup verification");

  const dvlRoot = path.join(backupDir, BACKUP_DVL_DIR_NAME);
  if (manifest.dvl_files.length > 0) {
    assertDirectoryNoSymlink(dvlRoot, "backup DVL directory");
  } else if (fs.lstatSync(dvlRoot, { throwIfNoEntry: false })) {
    throw new Error("Unexpected DVL directory present in backup with zero declared DVL files.");
  }

  for (const entry of manifest.dvl_files) {
    const filePath = resolveConfinedPath(
      backupDir,
      `${BACKUP_DVL_DIR_NAME}/${entry.relative_path}`,
      `backup DVL file ${entry.relative_path}`
    );
    assertRegularFileNoSymlink(filePath, `backup DVL file ${entry.relative_path}`);
    const bytes = fs.readFileSync(filePath);
    if (bytes.length !== entry.bytes) {
      throw new Error(
        `Backup DVL file size mismatch for ${entry.relative_path}: expected ${entry.bytes}, got ${bytes.length}.`
      );
    }
    const sha = sha256Hex(bytes);
    if (sha !== entry.sha256) {
      throw new Error(
        `Backup DVL file hash mismatch for ${entry.relative_path}: expected ${entry.sha256}, got ${sha}.`
      );
    }
  }

  const dvlSummary =
    manifest.dvl_files.length > 0
      ? verifyDvlArtifacts(
          dvlRoot,
          manifest.dvl_files.map((f) => f.relative_path)
        )
      : emptyDvlSummary();
  assertDvlSummaryMatches(manifest.dvl_summary, dvlSummary, "Backup verification");

  return {
    valid: true,
    backup_dir: backupDir,
    manifest_sha256: manifest.manifest_sha256,
    store: storeVerification,
    dvl_present: manifest.dvl_present,
    dvl_file_count: manifest.dvl_files.length,
    dvl_summary: dvlSummary,
  };
}

export function restoreResearchBackup(input: RestoreResearchBackupInput): RestoreResearchBackupResult {
  const backupDir = path.resolve(input.backupDir);
  const targetStorePath = path.resolve(input.targetStorePath);
  const targetDvlDir = input.targetDvlDir !== undefined ? path.resolve(input.targetDvlDir) : undefined;

  // Verify the backup completely before touching any destination path.
  const verified = verifyResearchBackup(backupDir);
  const manifest = validateManifestStructure(
    readJsonFileStrict(
      resolveConfinedPath(backupDir, BACKUP_MANIFEST_FILE, "backup manifest"),
      "backup manifest"
    )
  );

  assertNoPathOverlap(backupDir, "backup directory", targetStorePath, "target SQLite store");
  if (targetDvlDir) {
    assertNoPathOverlap(backupDir, "backup directory", targetDvlDir, "target DVL directory");
    assertNoPathOverlap(targetStorePath, "target SQLite store", targetDvlDir, "target DVL directory");
  }

  // Refuse existing/non-empty restore targets (including sidecars/locks).
  for (const suffix of ["", "-wal", "-shm", "-journal", ".writer.lock", ".migration.lock"]) {
    if (fs.lstatSync(targetStorePath + suffix, { throwIfNoEntry: false })) {
      throw new Error(`Restore target SQLite path or sidecar already exists: ${targetStorePath + suffix}`);
    }
  }
  if (manifest.dvl_files.length > 0 && !targetDvlDir) {
    throw new Error("Backup contains DVL artifacts; provide targetDvlDir to restore them.");
  }
  if (targetDvlDir && fs.lstatSync(targetDvlDir, { throwIfNoEntry: false })) {
    throw new Error(`Restore target DVL directory already exists (refusing to overwrite): ${targetDvlDir}`);
  }

  const storeParent = path.dirname(targetStorePath);
  fs.mkdirSync(storeParent, { recursive: true });
  const stagedStorePath = path.join(storeParent, `.oasios-restore-${crypto.randomUUID()}.sqlite.tmp`);

  let createdStore = false;
  let stagedDvlDir: string | null = null;
  let createdDvlDir = false;

  try {
    copyRegularFileExclusive(
      resolveConfinedPath(backupDir, BACKUP_STORE_REL, "backup SQLite store"),
      stagedStorePath,
      "backup SQLite store"
    );
    const stagedStoreCheck = verifySqliteArtifact(stagedStorePath);
    assertSqliteMatchesManifest(manifest.store, stagedStoreCheck, "Staged restore verification");

    // Atomic no-clobber link into final destination.
    fs.linkSync(stagedStorePath, targetStorePath);
    createdStore = true;
    fs.unlinkSync(stagedStorePath);

    if (targetDvlDir && manifest.dvl_present) {
      const dvlParent = path.dirname(targetDvlDir);
      fs.mkdirSync(dvlParent, { recursive: true });
      stagedDvlDir = path.join(dvlParent, `.oasios-restore-dvl-${crypto.randomUUID()}`);
      fs.mkdirSync(stagedDvlDir, { mode: 0o700 });
      for (const entry of manifest.dvl_files) {
        const src = resolveConfinedPath(
          backupDir,
          `${BACKUP_DVL_DIR_NAME}/${entry.relative_path}`,
          `backup DVL file ${entry.relative_path}`
        );
        const dst = resolveConfinedPath(stagedDvlDir, entry.relative_path, `restored DVL ${entry.relative_path}`);
        const copied = copyRegularFileExclusive(src, dst, `backup DVL file ${entry.relative_path}`);
        if (copied.bytes !== entry.bytes || copied.sha256 !== entry.sha256) {
          throw new Error(`Restored DVL file hash mismatch for ${entry.relative_path}.`);
        }
      }
      fs.renameSync(stagedDvlDir, targetDvlDir);
      createdDvlDir = true;
      stagedDvlDir = null;
    }

    // Re-verify restored SQLite store and DVL directory in place.
    const restoredStoreCheck = verifySqliteArtifact(targetStorePath);
    assertSqliteMatchesManifest(manifest.store, restoredStoreCheck, "Post-restore verification");

    const restoredInput = readResearchInput(targetStorePath);
    if (
      restoredInput.descriptor.mode !== "sqlite" ||
      restoredInput.descriptor.attempts_sha256 !== manifest.store.attempts_sha256 ||
      restoredInput.sourceAttempts.length !== manifest.store.source_attempts_count
    ) {
      throw new Error("Post-restore readResearchInput check failed.");
    }

    let restoredDvlSummary = emptyDvlSummary();
    if (targetDvlDir && manifest.dvl_files.length > 0) {
      const restoredRelFiles = collectAllowedDvlFiles(targetDvlDir);
      const expectedRelFiles = manifest.dvl_files.map((f) => f.relative_path).sort((a, b) => a.localeCompare(b));
      if (canonicalJson(restoredRelFiles) !== canonicalJson(expectedRelFiles)) {
        throw new Error("Post-restore DVL file listing differs from manifest.");
      }
      for (const entry of manifest.dvl_files) {
        const bytes = fs.readFileSync(
          resolveConfinedPath(targetDvlDir, entry.relative_path, `restored DVL ${entry.relative_path}`)
        );
        if (bytes.length !== entry.bytes || sha256Hex(bytes) !== entry.sha256) {
          throw new Error(`Post-restore DVL integrity mismatch for ${entry.relative_path}.`);
        }
      }
      restoredDvlSummary = verifyDvlArtifacts(targetDvlDir, restoredRelFiles);
      assertDvlSummaryMatches(manifest.dvl_summary, restoredDvlSummary, "Post-restore verification");
    }

    return {
      restored_store_path: targetStorePath,
      restored_dvl_dir: targetDvlDir && manifest.dvl_present ? targetDvlDir : null,
      manifest_sha256: verified.manifest_sha256,
      store_sha256: restoredStoreCheck.sha256,
      content_sha256: restoredStoreCheck.content_sha256,
      source_research_input_revision: manifest.store.source_research_input_revision,
      restored_research_input_revision: restoredInput.descriptor.revision,
      source_attempts_count: restoredStoreCheck.source_attempts_count,
      dvl_file_count: manifest.dvl_files.length,
      dvl_summary: restoredDvlSummary,
    };
  } catch (err) {
    if (fs.existsSync(stagedStorePath)) fs.rmSync(stagedStorePath, { force: true });
    if (createdStore && fs.existsSync(targetStorePath)) fs.rmSync(targetStorePath, { force: true });
    if (stagedDvlDir && fs.existsSync(stagedDvlDir)) fs.rmSync(stagedDvlDir, { recursive: true, force: true });
    if (createdDvlDir && targetDvlDir && fs.existsSync(targetDvlDir)) {
      fs.rmSync(targetDvlDir, { recursive: true, force: true });
    }
    throw err;
  }
}
