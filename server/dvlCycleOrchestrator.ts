import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  CALIBRATION_MIN_RESOLVED,
  DVL_ONTOLOGY_VERSION,
  BASELINE_MODEL_IDS,
  registerWeeklyForecasts,
  resolveWeeklyForecasts,
  scoreWeeklyForecasts,
  type RegisterWeeklyForecastsResult,
  type ResolveWeeklyForecastsResult,
  type WeeklyScoreReport,
} from "./dvlForecastRunner.ts";
import type { DvlModelId } from "./dvlModels.ts";
import { recordExecutionEventSafe } from "./executionMetrics.ts";
import { withSourceGovernanceOverrides } from "./feedConnectors.ts";
import { readResearchInput } from "./researchDataAccess.ts";
import {
  appendDecisionEventSafe,
  summarizeDecisionLedger,
  type DecisionLedgerSummary,
} from "./researchDecisionStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  MandateValidationError,
  authorizeAction,
  inspectMandateStatus,
  loadActiveMandate,
  type ActionKind,
  type DvlMilestone,
  type LoadedResearchMandate,
} from "./researchMandate.ts";
import {
  runPhase4EpistemicCycle,
  type Phase4EpistemicSummary,
} from "./epistemicInvestigationRunner.ts";
import {
  runPhase3InitiationCycle,
  type Phase3InitiationSummary,
} from "./researchInitiationCycle.ts";
import type { ForecastFamilyScoreInput } from "./researchOpportunityDetector.ts";
import {
  createResourceTracker,
  emptyResourceSnapshot,
} from "./resourceAccounting.ts";
import { loadSourcePanel, type LoadedSourcePanel } from "./sourcePanel.ts";
import {
  FREEZE_GRACE_HOURS,
  assertSnapshotBinding,
  freezeWeeklySnapshot,
  getIsoUtcWeekBounds,
  recomputeWeeklySnapshotSha256,
  type WeeklySnapshotV1,
} from "./weeklySnapshot.ts";
import { publishCopy } from "./writeSnapshot.mjs";

export const CYCLE_STATE_SCHEMA_VERSION = "dvl-cycle-state-v1";
export const WEEKLY_BRIEF_SCHEMA_VERSION = "dvl-weekly-brief-v1";

export type WeeklyCycleStep = "freeze" | "resolve" | "score" | "register" | "brief";
export type CycleStepStatus = "pending" | "completed" | "skipped" | "failed";

export interface CycleStepRecord {
  status: CycleStepStatus;
  completed_at: string | null;
  summary: Record<string, unknown> | null;
  error: string | null;
}

export interface DailySyncCheckpoint {
  status: "completed" | "failed" | "skipped";
  recorded_at: string;
  mode: "write_store" | "dry_run";
  run_id: string | null;
  digest_sha256: string | null;
  attempts_added: number | null;
  feeds_succeeded: number | null;
  feeds_failed: number | null;
  error: string | null;
}

export interface WeeklyCycleState {
  schema_version: typeof CYCLE_STATE_SCHEMA_VERSION;
  iso_week: string;
  target_week: string;
  started_at: string;
  updated_at: string;
  last_run_id: string;
  ontology_version: string;
  sync: DailySyncCheckpoint | null;
  steps: Record<WeeklyCycleStep, CycleStepRecord>;
  artifacts: {
    snapshot_path: string | null;
    snapshot_sha256: string | null;
    completeness: "complete" | "incomplete" | null;
    ledger_head: string | null;
    resolved_count: number;
    registered_count: number;
    skipped_count: number;
    already_registered_count: number;
    brief_json_path: string | null;
    brief_md_path: string | null;
    brief_sha256: string | null;
  };
  mandate_id?: string | null;
  mandate_version?: number | null;
  mandate_sha256?: string | null;
  phase3?: {
    completed_at: string;
    iso_week: string;
    snapshot_sha256: string;
    evaluated_study_keys: string[];
    summary: Phase3InitiationSummary;
  } | null;
  phase4?: {
    completed_at: string;
    iso_week: string;
    snapshot_sha256: string;
    summary: Phase4EpistemicSummary;
  } | null;
  writer_conflict_skips?: number;
  interventions_required: number;
  last_error: string | null;
}

export interface WeeklyBriefingPayload {
  schema_version: typeof WEEKLY_BRIEF_SCHEMA_VERSION;
  iso_week: string;
  target_week: string;
  generated_at: string;
  ontology_version: string;
  snapshot: {
    path: string;
    sha256: string;
    completeness: "complete" | "incomplete";
    eligible_event_count: number;
    core_sources_succeeded: number;
    core_sources_total: number;
    missing_sources: string[];
  };
  ledger: {
    head: string | null;
    resolved_count: number;
    registered_count: number;
    already_registered_count: number;
    insufficient_data_resolutions: number;
    skipped: Array<{ domain: string; model_id: DvlModelId; reason: string }>;
  };
  calibration: {
    status: WeeklyScoreReport["calibration_status"];
    min_resolved: number;
    total_scored: number;
    note: string;
  };
  baselines: DvlModelId[];
  models: WeeklyScoreReport["models"];
  blocked_or_missing: string[];
  brief_sha256: string;
}

export class CycleLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CycleLockError";
  }
}

function sha256Hex(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  writeTextAtomic(filePath, JSON.stringify(data, null, 2) + "\n");
}

function writeTextAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup failures
    }
    throw err;
  }
}

function readJsonIfExists<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function cycleLockPath(dvlDir: string): string {
  return path.join(dvlDir, ".cycle.lock");
}

function cycleStatePath(dvlDir: string, isoWeek: string): string {
  return path.join(dvlDir, "cycle_state", `${isoWeek}.json`);
}

function executionLedgerPath(dvlDir: string): string {
  return path.join(dvlDir, "execution_events.jsonl");
}

function snapshotFilePath(dvlDir: string, isoWeek: string): string {
  return path.join(dvlDir, "snapshots", `${isoWeek}.json`);
}

function forecastLedgerPath(dvlDir: string): string {
  return path.join(dvlDir, "dvl_forecast_registry.jsonl");
}

function decisionLedgerPath(dvlDir: string): string {
  return path.join(dvlDir, "decisions.jsonl");
}

function briefPaths(dvlDir: string, isoWeek: string): { json: string; md: string } {
  const dir = path.join(dvlDir, "briefings");
  return {
    json: path.join(dir, `weekly-brief-${isoWeek}.json`),
    md: path.join(dir, `weekly-brief-${isoWeek}.md`),
  };
}

function getIsoWeekForTimestamp(date: Date): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getNextIsoUtcWeek(isoWeek: string): string {
  const bounds = getIsoUtcWeekBounds(isoWeek);
  const nextMonday = new Date(Date.parse(bounds.week_start) + 7 * 86_400_000);
  return getIsoWeekForTimestamp(nextMonday);
}

/**
 * Earliest ISO week that has not yet started when a closed week is frozen
 * after the 24h Tuesday grace period (isoWeek + 2 weeks).
 */
export function getNextProspectiveIsoUtcWeek(isoWeek: string): string {
  return getNextIsoUtcWeek(getNextIsoUtcWeek(isoWeek));
}

export function getMostRecentlyClosedIsoUtcWeek(now = new Date()): string {
  // Week closes Sunday 23:59:59.999Z, freeze grace closes Tuesday 00:00:00.000Z.
  // Subtract (7 days + grace hours) to land safely inside the most recently frozen week.
  const shifted = new Date(now.getTime() - (7 * 24 + FREEZE_GRACE_HOURS) * 3_600_000);
  return getIsoWeekForTimestamp(shifted);
}

export function withCycleLock<T>(dvlDir: string, command: string, fn: () => T): T {
  fs.mkdirSync(dvlDir, { recursive: true });
  const lockPath = cycleLockPath(dvlDir);
  const token = crypto.randomUUID();
  let fd: number;
  try {
    fd = fs.openSync(lockPath, "wx", 0o600);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      throw new CycleLockError(
        `Another DVL cycle holds ${lockPath}; refusing overlapping execution without modifying the lock.`
      );
    }
    throw err;
  }

  try {
    const body = JSON.stringify({
      token,
      pid: process.pid,
      started_at: new Date().toISOString(),
      command,
    });
    fs.writeFileSync(fd, body, "utf8");
    fs.closeSync(fd);
    return fn();
  } finally {
    try {
      const current = readJsonIfExists<{ token?: string }>(lockPath);
      if (current?.token === token) {
        fs.rmSync(lockPath, { force: true });
      }
    } catch {
      // Do not throw over original error or remove a lock owned by another run
    }
  }
}

export async function withCycleLockAsync<T>(
  dvlDir: string,
  command: string,
  fn: () => Promise<T>
): Promise<T> {
  fs.mkdirSync(dvlDir, { recursive: true });
  const lockPath = cycleLockPath(dvlDir);
  const token = crypto.randomUUID();
  let fd: number;
  try {
    fd = fs.openSync(lockPath, "wx", 0o600);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      throw new CycleLockError(
        `Another DVL cycle holds ${lockPath}; refusing overlapping execution without modifying the lock.`
      );
    }
    throw err;
  }

  try {
    const body = JSON.stringify({
      token,
      pid: process.pid,
      started_at: new Date().toISOString(),
      command,
    });
    fs.writeFileSync(fd, body, "utf8");
    fs.closeSync(fd);
    return await fn();
  } finally {
    try {
      const current = readJsonIfExists<{ token?: string }>(lockPath);
      if (current?.token === token) {
        fs.rmSync(lockPath, { force: true });
      }
    } catch {
      // Do not throw over original error or remove a lock owned by another run
    }
  }
}

function emptyStep(): CycleStepRecord {
  return { status: "pending", completed_at: null, summary: null, error: null };
}

function createInitialCycleState(isoWeek: string, runId: string, nowIso: string): WeeklyCycleState {
  return {
    schema_version: CYCLE_STATE_SCHEMA_VERSION,
    iso_week: isoWeek,
    target_week: getNextProspectiveIsoUtcWeek(isoWeek),
    started_at: nowIso,
    updated_at: nowIso,
    last_run_id: runId,
    ontology_version: DVL_ONTOLOGY_VERSION,
    sync: null,
    steps: {
      freeze: emptyStep(),
      resolve: emptyStep(),
      score: emptyStep(),
      register: emptyStep(),
      brief: emptyStep(),
    },
    artifacts: {
      snapshot_path: null,
      snapshot_sha256: null,
      completeness: null,
      ledger_head: null,
      resolved_count: 0,
      registered_count: 0,
      skipped_count: 0,
      already_registered_count: 0,
      brief_json_path: null,
      brief_md_path: null,
      brief_sha256: null,
    },
    mandate_id: null,
    mandate_version: null,
    mandate_sha256: null,
    writer_conflict_skips: 0,
    interventions_required: 0,
    last_error: null,
  };
}

function verifyExistingSnapshot(filePath: string, expectedWeek: string): WeeklySnapshotV1 {
  const snapshot = JSON.parse(fs.readFileSync(filePath, "utf8")) as WeeklySnapshotV1;
  assertSnapshotBinding(snapshot, expectedWeek);
  const recomputed = recomputeWeeklySnapshotSha256(snapshot);
  if (recomputed !== snapshot.snapshot_sha256) {
    throw new Error(`Frozen snapshot ${filePath} failed SHA-256 verification.`);
  }
  return snapshot;
}

function loadAllVerifiedSnapshots(snapshotsDir: string): WeeklySnapshotV1[] {
  if (!fs.existsSync(snapshotsDir)) return [];
  const files = fs
    .readdirSync(snapshotsDir)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort();
  return files.map((file) => {
    const week = file.slice(0, -".json".length);
    return verifyExistingSnapshot(path.join(snapshotsDir, file), week);
  });
}

function renderWeeklyBriefMarkdown(brief: WeeklyBriefingPayload): string {
  const lines: string[] = [
    `# OASIOS Weekly Observatory Briefing — ${brief.iso_week}`,
    "",
    `- **Generated:** ${brief.generated_at}`,
    `- **Ontology version:** ${brief.ontology_version}`,
    `- **Snapshot:** \`${brief.snapshot.sha256}\` (${brief.snapshot.completeness}, ${brief.snapshot.eligible_event_count} eligible events, ${brief.snapshot.core_sources_succeeded}/${brief.snapshot.core_sources_total} core sources)`,
    `- **Forecast ledger head:** \`${brief.ledger.head ?? "empty"}\``,
    `- **Next target week:** ${brief.target_week}`,
    `- **Brief SHA-256:** \`${brief.brief_sha256}\``,
    "",
    "## D1 Forecast Cycle Counts",
    `- Resolved this cycle: **${brief.ledger.resolved_count}** (${brief.ledger.insufficient_data_resolutions} \`insufficient_data\`)`,
    `- Registered for ${brief.target_week}: **${brief.ledger.registered_count}**`,
    `- Already registered (skipped): **${brief.ledger.already_registered_count}**`,
    "",
    "## Calibration & Baseline Comparisons",
    `- Calibration status: **${brief.calibration.status}** (${brief.calibration.total_scored}/${brief.calibration.min_resolved} resolved forecasts)`,
    `- Note: ${brief.calibration.note}`,
    `- Baselines: ${brief.baselines.map((b) => `\`${b}\``).join(", ")}`,
    "",
  ];

  if (brief.models.length === 0) {
    lines.push("_No scored v2 forecasts yet._", "");
  } else {
    lines.push("| Model | Scored | Count MAE | Skill vs `last_value` | Skill vs `historical_mean` |");
    lines.push("| --- | ---: | ---: | ---: | ---: |");
    for (const m of brief.models) {
      const countMae = m.by_metric.count?.mean_mae ?? null;
      const skillLast = m.skill_vs_last_value.count ?? null;
      const skillHist = m.skill_vs_historical_mean.count ?? null;
      lines.push(
        `| \`${m.model_id}\` | ${m.summary.total_scored} | ${countMae === null ? "—" : countMae.toFixed(3)} | ${skillLast === null ? "—" : skillLast.toFixed(3)} | ${skillHist === null ? "—" : skillHist.toFixed(3)} |`
      );
    }
    lines.push("");
  }

  lines.push("## Blocked / Missing Items");
  if (brief.blocked_or_missing.length === 0) {
    lines.push("- None");
  } else {
    for (const item of brief.blocked_or_missing) {
      lines.push(`- ${item}`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

export function generateWeeklyBriefing(input: {
  dvlDir: string;
  isoWeek: string;
  targetWeek: string;
  generatedAt: string;
  snapshotPath: string;
  snapshot: WeeklySnapshotV1;
  resolveResult: ResolveWeeklyForecastsResult | null;
  registerResult: RegisterWeeklyForecastsResult | null;
  scoreReport: WeeklyScoreReport;
}): { jsonPath: string; mdPath: string; brief: WeeklyBriefingPayload } {
  const paths = briefPaths(input.dvlDir, input.isoWeek);
  const insufficientResolutions = (input.resolveResult?.entries ?? []).filter(
    (e) => e.status === "insufficient_data"
  ).length;
  const skipped = input.registerResult?.skipped ?? [];
  const alreadyRegisteredCount = skipped.filter((s) => s.reason === "already_registered").length;

  const blockedOrMissing: string[] = [];
  if (input.snapshot.completeness === "incomplete") {
    blockedOrMissing.push(
      `Snapshot ${input.isoWeek} is incomplete (missing: ${input.snapshot.missing_sources.join(", ") || "unknown"}).`
    );
  }
  if (insufficientResolutions > 0) {
    blockedOrMissing.push(
      `${insufficientResolutions} forecast resolution(s) recorded as insufficient_data.`
    );
  }
  for (const s of skipped) {
    if (s.reason !== "already_registered") {
      blockedOrMissing.push(`Skipped registration ${s.domain}/${s.model_id}: ${s.reason}.`);
    }
  }

  const calibrationNote =
    input.scoreReport.total_scored < CALIBRATION_MIN_RESOLVED
      ? `n < ${CALIBRATION_MIN_RESOLVED}: calibration assessment deferred until at least ${CALIBRATION_MIN_RESOLVED} resolved forecasts exist.`
      : `n >= ${CALIBRATION_MIN_RESOLVED}: eligible for formal calibration review.`;

  const body: Omit<WeeklyBriefingPayload, "brief_sha256"> = {
    schema_version: WEEKLY_BRIEF_SCHEMA_VERSION,
    iso_week: input.isoWeek,
    target_week: input.targetWeek,
    generated_at: input.generatedAt,
    ontology_version: DVL_ONTOLOGY_VERSION,
    snapshot: {
      path: input.snapshotPath,
      sha256: input.snapshot.snapshot_sha256,
      completeness: input.snapshot.completeness,
      eligible_event_count: input.snapshot.eligible_event_count,
      core_sources_succeeded: input.snapshot.core_sources_succeeded,
      core_sources_total: input.snapshot.core_sources_total,
      missing_sources: [...input.snapshot.missing_sources],
    },
    ledger: {
      head: input.scoreReport.registry_head,
      resolved_count: input.resolveResult?.resolved_count ?? 0,
      registered_count: input.registerResult?.registered_count ?? 0,
      already_registered_count: alreadyRegisteredCount,
      insufficient_data_resolutions: insufficientResolutions,
      skipped,
    },
    calibration: {
      status: input.scoreReport.calibration_status,
      min_resolved: CALIBRATION_MIN_RESOLVED,
      total_scored: input.scoreReport.total_scored,
      note: calibrationNote,
    },
    baselines: [...BASELINE_MODEL_IDS],
    models: input.scoreReport.models,
    blocked_or_missing: blockedOrMissing,
  };

  const brief: WeeklyBriefingPayload = {
    ...body,
    brief_sha256: sha256Hex(body),
  };

  writeJsonAtomic(paths.json, brief);
  writeTextAtomic(paths.md, renderWeeklyBriefMarkdown(brief));
  return { jsonPath: paths.json, mdPath: paths.md, brief };
}

function emptyScoreReport(): WeeklyScoreReport {
  return {
    registry_head: null,
    calibration_status: "insufficient_resolved_forecasts",
    calibration_min_resolved: CALIBRATION_MIN_RESOLVED,
    total_scored: 0,
    excluded_counts: { open: 0, insufficient_data: 0, ambiguous: 0, missing_observed: 0 },
    baselines: [...BASELINE_MODEL_IDS],
    models: [],
  };
}

export interface RunWeeklyCycleOptions {
  dvlDir: string;
  isoWeek: string;
  storePath?: string;
  categories?: string[];
  models?: DvlModelId[];
  /** Override ledger path for isolated fixtures; defaults to <dvlDir>/dvl_forecast_registry.jsonl. */
  ledgerPath?: string;
  /** Override execution ledger path for isolated fixtures; defaults to <dvlDir>/execution_events.jsonl. */
  executionLedger?: string;
  /** Override decision ledger path for isolated fixtures; defaults to <dvlDir>/decisions.jsonl. */
  decisionLedger?: string;
  /** Override active mandate path for isolated fixtures; defaults to config/dvl/research_mandate_v1.json. */
  mandatePath?: string;
  /** Optional pinned mandate SHA-256 to verify at cycle start. */
  expectedMandateSha256?: string | null;
  /** Optional expected source panel override for isolated fixtures. */
  panelOverride?: LoadedSourcePanel;
  /** Optional trusted seam for isolated fixture tests; CLI never exposes clock flags. */
  now?: () => Date;
  /** Optional seam to supply freeze snapshot inputs in isolated tests. */
  freezeSnapshotFn?: (isoWeek: string, frozenAt: string) => WeeklySnapshotV1;
  /** Optional test seam simulating interruption after completing the named step. */
  stopAfterStep?: WeeklyCycleStep;
}

export interface RunWeeklyCycleResult {
  state: WeeklyCycleState;
  resumed: boolean;
  stopped_after_step: WeeklyCycleStep | null;
  phase3?: Phase3InitiationSummary | null;
  phase4?: Phase4EpistemicSummary | null;
}

function collectPriorEvaluatedStudyKeys(dvlDir: string): string[] {
  const stateDir = path.join(dvlDir, "cycle_state");
  if (!fs.existsSync(stateDir)) return [];
  const keys = new Set<string>();
  const files = fs.readdirSync(stateDir).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f));
  for (const file of files) {
    const parsed = readJsonIfExists<WeeklyCycleState>(path.join(stateDir, file));
    for (const k of parsed?.phase3?.evaluated_study_keys ?? []) {
      keys.add(k);
    }
  }
  return Array.from(keys);
}

function buildForecastFamiliesFromScoreReport(
  report: WeeklyScoreReport | null
): ForecastFamilyScoreInput[] {
  if (!report || !report.registry_head || report.models.length === 0) return [];
  const ref = `dvl_forecast_registry.jsonl@${report.registry_head.slice(0, 12)}`;
  const baselineLast = report.models.find((m) => m.model_id === "last_value");
  const baselineHist = report.models.find((m) => m.model_id === "historical_mean");
  const families: ForecastFamilyScoreInput[] = [];
  for (const model of report.models) {
    for (const [metricKey, summary] of Object.entries(model.by_metric)) {
      if (
        metricKey !== "probability" &&
        metricKey !== "count" &&
        metricKey !== "share" &&
        metricKey !== "interval"
      ) {
        continue;
      }
      if (summary.total_scored < 3) continue;
      const baseline =
        model.model_id === "last_value" ? baselineHist : baselineLast ?? baselineHist;
      const baselineMetric = baseline?.by_metric[metricKey];
      families.push({
        family_id: "dvl_weekly",
        model_id: model.model_id,
        metric_type: metricKey,
        summary,
        baseline_mae: baselineMetric?.mean_mae ?? null,
        baseline_brier: baselineMetric?.mean_brier ?? null,
        baseline_name:
          baseline?.model_id === "historical_mean" ? "historical_mean" : "last_value",
        report_ref: ref,
        report_sha256: report.registry_head,
      });
    }
  }
  return families;
}

function countConsecutiveFailedCycles(dvlDir: string, currentIsoWeek: string): number {
  const stateDir = path.join(dvlDir, "cycle_state");
  if (!fs.existsSync(stateDir)) return 0;
  const files = fs
    .readdirSync(stateDir)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort();
  let streak = 0;
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const file = files[i];
    const week = file.slice(0, -".json".length);
    if (week >= currentIsoWeek) continue;
    const parsed = readJsonIfExists<WeeklyCycleState>(path.join(stateDir, file));
    if (!parsed) continue;
    if (parsed.last_error !== null) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

const STEP_MANDATE_BINDING: Record<
  WeeklyCycleStep,
  { action: ActionKind; milestone: DvlMilestone; protocolId?: string; protocolVersion?: string }
> = {
  freeze: {
    action: "d0_weekly_freeze",
    milestone: "D0",
    protocolId: "d0-weekly-freeze",
    protocolVersion: "dvl-week-rules-v3",
  },
  resolve: {
    action: "d1_forecast_resolve",
    milestone: "D1",
    protocolId: "d1-forecast-runner",
    protocolVersion: DVL_ONTOLOGY_VERSION,
  },
  score: {
    action: "d1_forecast_score",
    milestone: "D1",
    protocolId: "d1-forecast-runner",
    protocolVersion: DVL_ONTOLOGY_VERSION,
  },
  register: {
    action: "d1_forecast_register",
    milestone: "D1",
    protocolId: "d1-forecast-runner",
    protocolVersion: DVL_ONTOLOGY_VERSION,
  },
  brief: {
    action: "weekly_briefing_write",
    milestone: "D1",
  },
};

export function runWeeklyCycle(opts: RunWeeklyCycleOptions): RunWeeklyCycleResult {
  const isoWeek = getIsoUtcWeekBounds(opts.isoWeek).iso_week;
  const clock = opts.now ?? (() => new Date());
  const dvlDir = path.resolve(opts.dvlDir);
  const stateFile = cycleStatePath(dvlDir, isoWeek);
  const snapFile = snapshotFilePath(dvlDir, isoWeek);
  const ledgerFile = path.resolve(opts.ledgerPath ?? forecastLedgerPath(dvlDir));
  const execFile = path.resolve(opts.executionLedger ?? executionLedgerPath(dvlDir));
  const decisionFile = path.resolve(opts.decisionLedger ?? decisionLedgerPath(dvlDir));
  const mandatePath = opts.mandatePath ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const runId = `cycle-${isoWeek}-${crypto.randomBytes(4).toString("hex")}`;

  return withCycleLock(dvlDir, `weekly:${isoWeek}`, () => {
    const tracker = createResourceTracker({ trackedDir: dvlDir, now: clock });
    const existingState = readJsonIfExists<WeeklyCycleState>(stateFile);
    const resumed = existingState !== null;
    const state = existingState ?? createInitialCycleState(isoWeek, runId, clock().toISOString());
    state.last_run_id = runId;
    state.last_error = null;

    const persistState = () => {
      state.updated_at = clock().toISOString();
      writeJsonAtomic(stateFile, state);
    };

    // Fail closed if active research mandate is missing, invalid, expired, or drifted.
    let activeMandate: LoadedResearchMandate;
    try {
      activeMandate = loadActiveMandate({
        mandatePath,
        expectedMandateSha256: opts.expectedMandateSha256 ?? null,
        now: clock(),
        panel: opts.panelOverride,
        skipPanelCheck: Boolean(opts.freezeSnapshotFn && !opts.panelOverride),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const category =
        err instanceof MandateValidationError ? err.exception_category : "mandate_invalid";
      const errMeta = err instanceof MandateValidationError ? err : null;
      state.mandate_id = errMeta?.mandate_id ?? null;
      state.mandate_version = errMeta?.mandate_version ?? null;
      state.mandate_sha256 = errMeta?.mandate_sha256 ?? null;
      state.last_error = message;
      state.interventions_required += 1;
      persistState();
      appendDecisionEventSafe(
        decisionFile,
        {
          mandate_id: errMeta?.mandate_id ?? null,
          mandate_version: errMeta?.mandate_version ?? null,
          mandate_sha256: errMeta?.mandate_sha256 ?? null,
          action: "d0_weekly_freeze",
          outcome: "halted",
          exception_category: category,
          reason: message,
          resource_snapshot: tracker.snapshot(),
        },
        { now: clock(), executionLedgerPath: execFile, sourceRunId: runId }
      );
      throw err;
    }

    state.mandate_id = activeMandate.mandate.mandate_id;
    state.mandate_version = activeMandate.mandate.mandate_version;
    state.mandate_sha256 = activeMandate.mandate_sha256;

    const priorConsecutiveFailures = countConsecutiveFailedCycles(dvlDir, isoWeek);

    let targetSnapshot: WeeklySnapshotV1 | null = null;
    let resolveResult: ResolveWeeklyForecastsResult | null = null;
    let registerResult: RegisterWeeklyForecastsResult | null = null;
    let scoreReport: WeeklyScoreReport | null = null;

    const runStep = (
      step: WeeklyCycleStep,
      stage: "d0" | "d1",
      operation: string,
      fn: () => {
        summary: Record<string, unknown>;
        outcome?: "completed" | "skipped";
        artifactSha256?: string | null;
        reasonCode?: string | null;
        note?: string | null;
      }
    ): boolean => {
      const started = clock();
      const startedMs = started.getTime();
      const binding = STEP_MANDATE_BINDING[step];
      const targetWeekBounds =
        step === "register" ? getIsoUtcWeekBounds(state.target_week) : null;
      const lookAheadViolation =
        targetWeekBounds !== null && startedMs >= Date.parse(targetWeekBounds.week_start);

      const auth = authorizeAction(activeMandate, binding.action, {
        now: started,
        ontologyVersion: DVL_ONTOLOGY_VERSION as "1.0" | "2.0",
        milestone: binding.milestone,
        storePath: step === "freeze" && !opts.freezeSnapshotFn ? opts.storePath : undefined,
        panelVersion: activeMandate.panel_match.checked
          ? activeMandate.panel_match.actual_version ?? undefined
          : undefined,
        panelSha256: activeMandate.panel_match.checked
          ? activeMandate.panel_match.actual_sha256 ?? undefined
          : undefined,
        protocolId: binding.protocolId,
        protocolVersion: binding.protocolVersion,
        lookAheadViolation,
        consecutiveFailedCycles: priorConsecutiveFailures,
        resourceSnapshot: tracker.snapshot(),
      });

      appendDecisionEventSafe(
        decisionFile,
        {
          mandate_id: activeMandate.mandate.mandate_id,
          mandate_version: activeMandate.mandate.mandate_version,
          mandate_sha256: activeMandate.mandate_sha256,
          action: binding.action,
          outcome: auth.outcome,
          exception_category: auth.exception_category,
          reason: auth.reason,
          resource_snapshot: tracker.snapshot(),
        },
        {
          now: started,
          executionLedgerPath: auth.allowed ? undefined : execFile,
          sourceRunId: runId,
        }
      );

      if (!auth.allowed) {
        const message = `[${auth.exception_category ?? "unauthorized_action"}] ${auth.reason}`;
        state.steps[step] = {
          status: "failed",
          completed_at: null,
          summary: null,
          error: message,
        };
        state.last_error = message;
        state.interventions_required += 1;
        persistState();
        throw new Error(message);
      }

      try {
        const res = fn();
        const completedAt = clock().toISOString();
        state.steps[step] = {
          status: res.outcome ?? "completed",
          completed_at: completedAt,
          summary: res.summary,
          error: null,
        };
        persistState();
        recordExecutionEventSafe(
          execFile,
          {
            stage,
            operation,
            actor_kind: "automated",
            outcome: res.outcome ?? "completed",
            intervention_kind: "none_routine",
            duration_ms: Math.max(0, clock().getTime() - startedMs),
            target_id: isoWeek,
            reason_code: res.reasonCode ?? null,
            artifact_sha256: res.artifactSha256 ?? null,
            source_run_id: runId,
            note: res.note ?? null,
          },
          clock()
        );
        return opts.stopAfterStep === step;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        state.steps[step] = {
          status: "failed",
          completed_at: null,
          summary: null,
          error: message,
        };
        state.last_error = message;
        state.interventions_required += 1;
        persistState();
        recordExecutionEventSafe(
          execFile,
          {
            stage,
            operation,
            actor_kind: "automated",
            outcome: "failed",
            intervention_kind: "gate_blocked",
            duration_ms: Math.max(0, clock().getTime() - startedMs),
            target_id: isoWeek,
            reason_code: `CYCLE_${step.toUpperCase()}_FAILED`,
            source_run_id: runId,
            note: message,
          },
          clock()
        );
        throw err;
      }
    };

    // 1. Freeze (idempotent --if-absent semantics)
    if (state.steps.freeze.status === "completed" || state.steps.freeze.status === "skipped") {
      targetSnapshot = verifyExistingSnapshot(snapFile, isoWeek);
    } else {
      const stop = runStep("freeze", "d0", "cycle_freeze", () => {
        if (fs.existsSync(snapFile)) {
          targetSnapshot = verifyExistingSnapshot(snapFile, isoWeek);
          state.artifacts.snapshot_path = snapFile;
          state.artifacts.snapshot_sha256 = targetSnapshot.snapshot_sha256;
          state.artifacts.completeness = targetSnapshot.completeness;
          return {
            outcome: "completed",
            reasonCode: "already_frozen",
            artifactSha256: targetSnapshot.snapshot_sha256,
            summary: {
              status: "already_frozen",
              snapshot_path: snapFile,
              snapshot_sha256: targetSnapshot.snapshot_sha256,
              completeness: targetSnapshot.completeness,
            },
          };
        }
        const now = clock();
        const frozenAt = now.toISOString();
        const snapshot = opts.freezeSnapshotFn
          ? opts.freezeSnapshotFn(isoWeek, frozenAt)
          : (() => {
              const input = readResearchInput(opts.storePath);
              const loadedPanel = loadSourcePanel();
              return withSourceGovernanceOverrides(input.governance, () =>
                freezeWeeklySnapshot({
                  governanceSha256: input.descriptor.governance_sha256,
                  isoWeek,
                  signals: input.signals,
                  sourceAttempts: input.sourceAttempts,
                  panel: loadedPanel.panel,
                  panelSha256: loadedPanel.panel_sha256,
                  frozenAt,
                })
              );
            })();
        assertSnapshotBinding(snapshot, isoWeek);
        const verified = recomputeWeeklySnapshotSha256(snapshot);
        if (verified !== snapshot.snapshot_sha256) {
          throw new Error("Snapshot SHA-256 self-verification failed.");
        }
        fs.mkdirSync(path.dirname(snapFile), { recursive: true });
        publishCopy(snapFile, Buffer.from(JSON.stringify(snapshot, null, 2) + "\n"));
        targetSnapshot = snapshot;
        state.artifacts.snapshot_path = snapFile;
        state.artifacts.snapshot_sha256 = snapshot.snapshot_sha256;
        state.artifacts.completeness = snapshot.completeness;
        return {
          outcome: "completed",
          artifactSha256: snapshot.snapshot_sha256,
          summary: {
            status: "frozen",
            snapshot_path: snapFile,
            snapshot_sha256: snapshot.snapshot_sha256,
            completeness: snapshot.completeness,
            eligible_event_count: snapshot.eligible_event_count,
          },
        };
      });
      if (stop) return { state, resumed, stopped_after_step: "freeze" };
    }

    // 2. Resolve open forecasts due for isoWeek
    if (state.steps.resolve.status !== "completed" && state.steps.resolve.status !== "skipped") {
      const snap = targetSnapshot!;
      const stop = runStep("resolve", "d1", "cycle_resolve", () => {
        if (!fs.existsSync(ledgerFile)) {
          resolveResult = {
            target_week: isoWeek,
            target_date: snap.week_end.slice(0, 10),
            completeness: snap.completeness,
            resolved_count: 0,
            entries: [],
          };
          state.artifacts.resolved_count = 0;
          return {
            outcome: "skipped",
            reasonCode: "no_ledger_yet",
            summary: { resolved_count: 0, reason: "no_ledger_yet" },
          };
        }
        const resolved = resolveWeeklyForecasts({
          ledgerPath: ledgerFile,
          targetSnapshot: snap,
          targetWeek: isoWeek,
          resolvedAt: clock().toISOString(),
        });
        resolveResult = resolved;
        state.artifacts.resolved_count = resolved.resolved_count;
        return {
          outcome: "completed",
          artifactSha256: resolved.entries[resolved.entries.length - 1]?.sha256 ?? null,
          summary: {
            resolved_count: resolved.resolved_count,
            completeness: resolved.completeness,
          },
        };
      });
      if (stop) return { state, resumed, stopped_after_step: "resolve" };
    }

    // 3. Score current ledger state
    if (state.steps.score.status !== "completed" && state.steps.score.status !== "skipped") {
      const stop = runStep("score", "d1", "cycle_score", () => {
        const report = fs.existsSync(ledgerFile)
          ? scoreWeeklyForecasts({ ledgerPath: ledgerFile })
          : emptyScoreReport();
        scoreReport = report;
        state.artifacts.ledger_head = report.registry_head;
        return {
          outcome: "completed",
          artifactSha256: report.registry_head,
          summary: {
            registry_head: report.registry_head,
            total_scored: report.total_scored,
            calibration_status: report.calibration_status,
          },
        };
      });
      if (stop) return { state, resumed, stopped_after_step: "score" };
    }

    // 4. Register next week's eligible future forecasts (idempotent)
    if (state.steps.register.status !== "completed" && state.steps.register.status !== "skipped") {
      const stop = runStep("register", "d1", "cycle_register", () => {
        const snapshots = loadAllVerifiedSnapshots(path.join(dvlDir, "snapshots"));
        const now = clock();
        const latestComplete = [...snapshots]
          .filter((s) => s.completeness === "complete")
          .sort((a, b) => a.iso_week.localeCompare(b.iso_week))
          .at(-1);
        const targetWeekBounds = getIsoUtcWeekBounds(state.target_week);
        const nowMs = now.getTime();
        const cutoffAt =
          latestComplete && Date.parse(latestComplete.frozen_at) <= nowMs
            ? latestComplete.frozen_at
            : now.toISOString();
        if (nowMs >= Date.parse(targetWeekBounds.week_start)) {
          throw new Error(
            `Look-ahead violation: current time (${now.toISOString()}) is at or after target week start (${targetWeekBounds.week_start}) for ${state.target_week}.`
          );
        }
        const registered = registerWeeklyForecasts({
          ledgerPath: ledgerFile,
          snapshots,
          targetWeek: state.target_week,
          cutoffAt,
          recordedAt: now.toISOString(),
          categories: opts.categories,
          models: opts.models,
        });
        registerResult = registered;
        const alreadyReg = registered.skipped.filter(
          (s) => s.reason === "already_registered"
        ).length;
        state.artifacts.registered_count = registered.registered_count;
        state.artifacts.skipped_count = registered.skipped.length;
        state.artifacts.already_registered_count = alreadyReg;
        const updatedScore = fs.existsSync(ledgerFile)
          ? scoreWeeklyForecasts({ ledgerPath: ledgerFile })
          : emptyScoreReport();
        scoreReport = updatedScore;
        state.artifacts.ledger_head = updatedScore.registry_head;
        return {
          outcome: registered.registered_count > 0 ? "completed" : "skipped",
          reasonCode:
            registered.registered_count === 0
              ? alreadyReg > 0
                ? "already_registered"
                : registered.skipped[0]?.reason ?? "none_eligible"
              : null,
          artifactSha256: updatedScore.registry_head,
          summary: {
            target_week: registered.target_week,
            registered_count: registered.registered_count,
            skipped_count: registered.skipped.length,
            already_registered_count: alreadyReg,
            ledger_head: updatedScore.registry_head,
          },
        };
      });
      if (stop) return { state, resumed, stopped_after_step: "register" };
    }

    // 5. Generate weekly briefing (JSON + Markdown)
    if (state.steps.brief.status !== "completed" && state.steps.brief.status !== "skipped") {
      runStep("brief", "d1", "weekly_brief", () => {
        const finalScore =
          scoreReport ??
          (fs.existsSync(ledgerFile)
            ? scoreWeeklyForecasts({ ledgerPath: ledgerFile })
            : emptyScoreReport());
        const generated = generateWeeklyBriefing({
          dvlDir,
          isoWeek,
          targetWeek: state.target_week,
          generatedAt: clock().toISOString(),
          snapshotPath: snapFile,
          snapshot: targetSnapshot!,
          resolveResult,
          registerResult,
          scoreReport: finalScore,
        });
        state.artifacts.ledger_head = finalScore.registry_head;
        state.artifacts.brief_json_path = generated.jsonPath;
        state.artifacts.brief_md_path = generated.mdPath;
        state.artifacts.brief_sha256 = generated.brief.brief_sha256;
        return {
          outcome: "completed",
          artifactSha256: generated.brief.brief_sha256,
          summary: {
            brief_json_path: generated.jsonPath,
            brief_md_path: generated.mdPath,
            brief_sha256: generated.brief.brief_sha256,
          },
        };
      });
    }

    // 6. Bounded, checkpointed Phase 3 autonomous research initiation (mandate-gated)
    const effectiveScoreReport =
      scoreReport ??
      (fs.existsSync(ledgerFile) ? scoreWeeklyForecasts({ ledgerPath: ledgerFile }) : emptyScoreReport());

    let phase3: Phase3InitiationSummary | null = null;
    if (activeMandate && targetSnapshot) {
      if (
        state.phase3 &&
        state.phase3.iso_week === isoWeek &&
        state.phase3.snapshot_sha256 === targetSnapshot.snapshot_sha256 &&
        state.phase3.summary.error === null
      ) {
        phase3 = {
          ...state.phase3.summary,
          ran: false,
          skipped_reason: "already_checkpointed",
        };
      } else {
        try {
          const allSnapshots = loadAllVerifiedSnapshots(path.join(dvlDir, "snapshots"))
            .filter((s) => s.iso_week <= isoWeek)
            .sort((a, b) => a.iso_week.localeCompare(b.iso_week));
          const snapshotsForPhase3 =
            allSnapshots.length > 0 && allSnapshots.at(-1)?.iso_week === isoWeek
              ? allSnapshots
              : [...allSnapshots.filter((s) => s.iso_week !== isoWeek), targetSnapshot];
          const priorKeys = collectPriorEvaluatedStudyKeys(dvlDir);
          const forecastFamilies = buildForecastFamiliesFromScoreReport(effectiveScoreReport);

          phase3 = runPhase3InitiationCycle({
            dvlDir,
            loadedMandate: activeMandate,
            decisionLedgerPath: decisionFile,
            snapshots: snapshotsForPhase3,
            forecastFamilies,
            isoWeek,
            alreadyEvaluatedStudyKeys: priorKeys,
            now: clock(),
          });
          if (phase3.error === null) {
            state.phase3 = {
              completed_at: clock().toISOString(),
              iso_week: isoWeek,
              snapshot_sha256: targetSnapshot.snapshot_sha256,
              evaluated_study_keys: Array.from(
                new Set([...(phase3.evaluated_study_keys ?? [])])
              ),
              summary: phase3,
            };
            persistState();
          }
        } catch (err) {
          phase3 = {
            ran: false,
            skipped_reason: "error",
            opportunities_created: 0,
            opportunities_suppressed: 0,
            studies_initiated: 0,
            studies_advanced: 0,
            studies_closed: 0,
            studies_skipped_checkpointed: 0,
            studies_skipped_no_evidence: 0,
            evaluated_study_keys: [],
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    // 7. Bounded, checkpointed Phase 4 epistemic investigation (mandate-gated)
    let phase4: Phase4EpistemicSummary | null = null;
    if (activeMandate && targetSnapshot) {
      if (
        state.phase4 &&
        state.phase4.iso_week === isoWeek &&
        state.phase4.snapshot_sha256 === targetSnapshot.snapshot_sha256 &&
        state.phase4.summary.error === null
      ) {
        phase4 = {
          ...state.phase4.summary,
          ran: false,
          skipped_reason: "already_checkpointed",
        };
      } else {
        try {
          phase4 = runPhase4EpistemicCycle({
            dvlDir,
            loadedMandate: activeMandate,
            decisionLedgerPath: decisionFile,
            snapshot: targetSnapshot,
            scoreReport: effectiveScoreReport,
            now: clock(),
          });
          if (phase4.error === null) {
            state.phase4 = {
              completed_at: clock().toISOString(),
              iso_week: isoWeek,
              snapshot_sha256: targetSnapshot.snapshot_sha256,
              summary: phase4,
            };
            persistState();
          }
        } catch (err) {
          phase4 = {
            ran: false,
            skipped_reason: "error",
            disagreements_detected: 0,
            investigations_created: 0,
            investigations_skipped_duplicate: 0,
            resolved_autonomous: 0,
            deferred: 0,
            escalated: 0,
            exception_requests_created: 0,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    return { state, resumed, stopped_after_step: null, phase3, phase4 };
  });
}

export function recordDailySyncCheckpoint(input: {
  dvlDir: string;
  now?: Date;
  checkpoint: DailySyncCheckpoint;
  mandate?: {
    mandate_id: string | null;
    mandate_version: number | null;
    mandate_sha256: string | null;
  };
  executionLedger?: string;
}): WeeklyCycleState {
  const now = input.now ?? new Date();
  const isoWeek = getIsoWeekForTimestamp(now);
  const dvlDir = path.resolve(input.dvlDir);
  const stateFile = cycleStatePath(dvlDir, isoWeek);
  const execFile = path.resolve(input.executionLedger ?? executionLedgerPath(dvlDir));
  const state =
    readJsonIfExists<WeeklyCycleState>(stateFile) ??
    createInitialCycleState(isoWeek, input.checkpoint.run_id ?? `sync-${isoWeek}`, now.toISOString());
  state.sync = input.checkpoint;
  if (input.mandate) {
    state.mandate_id = input.mandate.mandate_id;
    state.mandate_version = input.mandate.mandate_version;
    state.mandate_sha256 = input.mandate.mandate_sha256;
  }
  state.updated_at = now.toISOString();
  if (input.checkpoint.status === "failed") {
    state.interventions_required += 1;
    state.last_error = input.checkpoint.error;
  }
  writeJsonAtomic(stateFile, state);
  recordExecutionEventSafe(
    execFile,
    {
      stage: "collection",
      operation: input.checkpoint.mode === "write_store" ? "cycle_daily_sync" : "cycle_daily_dry_run",
      actor_kind: "automated",
      outcome:
        input.checkpoint.status === "completed"
          ? "completed"
          : input.checkpoint.status === "skipped"
            ? "skipped"
            : "failed",
      intervention_kind: input.checkpoint.status === "failed" ? "gate_blocked" : "none_routine",
      target_id: isoWeek,
      reason_code: input.checkpoint.status === "failed" ? "DAILY_SYNC_FAILED" : null,
      artifact_sha256: input.checkpoint.digest_sha256,
      source_run_id: input.checkpoint.run_id,
      note:
        input.checkpoint.error ??
        `attempts_added=${input.checkpoint.attempts_added ?? 0}, ok=${input.checkpoint.feeds_succeeded ?? 0}, failed=${input.checkpoint.feeds_failed ?? 0}`,
    },
    now
  );
  return state;
}

export function recordWriterConflictSkip(input: {
  dvlDir: string;
  action: ActionKind;
  reason: string;
  mandatePath?: string;
  now?: Date;
  decisionLedger?: string;
  executionLedger?: string;
}): WeeklyCycleState {
  const now = input.now ?? new Date();
  const isoWeek = getIsoWeekForTimestamp(now);
  const dvlDir = path.resolve(input.dvlDir);
  const stateFile = cycleStatePath(dvlDir, isoWeek);
  const decisionFile = path.resolve(input.decisionLedger ?? decisionLedgerPath(dvlDir));
  const execFile = path.resolve(input.executionLedger ?? executionLedgerPath(dvlDir));
  const inspection = inspectMandateStatus({
    mandatePath: input.mandatePath ?? DEFAULT_RESEARCH_MANDATE_PATH,
    now,
    skipPanelCheck: true,
  });
  const state =
    readJsonIfExists<WeeklyCycleState>(stateFile) ??
    createInitialCycleState(isoWeek, `writer-conflict-${isoWeek}`, now.toISOString());
  // Writer conflicts are tracked separately from last_error / consecutive failed cycles.
  state.writer_conflict_skips = (state.writer_conflict_skips ?? 0) + 1;
  state.updated_at = now.toISOString();
  writeJsonAtomic(stateFile, state);
  appendDecisionEventSafe(
    decisionFile,
    {
      mandate_id: inspection.mandate?.mandate_id ?? null,
      mandate_version: inspection.mandate?.mandate_version ?? null,
      mandate_sha256: inspection.mandate_sha256,
      action: input.action,
      outcome: "blocked",
      exception_category: "writer_conflict",
      reason: input.reason,
      resource_snapshot: emptyResourceSnapshot(),
    },
    { now, executionLedgerPath: execFile }
  );
  return state;
}

export interface CycleStatusSummary {
  dvl_dir: string;
  lock_active: boolean;
  lock_info: Record<string, unknown> | null;
  total_weeks: number;
  latest_week: string | null;
  consecutive_failed_cycles: number;
  writer_conflict_skips: number;
  open_exceptions: Array<{ iso_week: string; error: string }>;
  decisions_summary: DecisionLedgerSummary;
  weeks: WeeklyCycleState[];
}

export function getCycleStatus(dvlDirInput: string): CycleStatusSummary {
  const dvlDir = path.resolve(dvlDirInput);
  const lockFile = cycleLockPath(dvlDir);
  const lockInfo = readJsonIfExists<Record<string, unknown>>(lockFile);
  const stateDir = path.join(dvlDir, "cycle_state");
  const weeks: WeeklyCycleState[] = [];
  if (fs.existsSync(stateDir)) {
    const files = fs
      .readdirSync(stateDir)
      .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
      .sort();
    for (const file of files) {
      const parsed = readJsonIfExists<WeeklyCycleState>(path.join(stateDir, file));
      if (parsed) weeks.push(parsed);
    }
  }
  const openExceptions = weeks
    .filter((w) => w.last_error !== null)
    .map((w) => ({ iso_week: w.iso_week, error: w.last_error! }));
  let consecutiveFailedCycles = 0;
  for (let i = weeks.length - 1; i >= 0; i -= 1) {
    if (weeks[i].last_error !== null) consecutiveFailedCycles += 1;
    else break;
  }
  const writerConflictSkips = weeks.reduce(
    (sum, w) => sum + (w.writer_conflict_skips ?? 0),
    0
  );
  const decisionsSummary = summarizeDecisionLedger(decisionLedgerPath(dvlDir));
  return {
    dvl_dir: dvlDir,
    lock_active: lockInfo !== null,
    lock_info: lockInfo,
    total_weeks: weeks.length,
    latest_week: weeks.at(-1)?.iso_week ?? null,
    consecutive_failed_cycles: consecutiveFailedCycles,
    writer_conflict_skips: writerConflictSkips,
    open_exceptions: openExceptions,
    decisions_summary: decisionsSummary,
    weeks,
  };
}
