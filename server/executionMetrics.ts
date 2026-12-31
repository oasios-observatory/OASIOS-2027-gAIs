import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { readMixedForecastRegistry } from "./forecastRegistry.ts";
import { readHypothesisLedger } from "./hypothesisStore.ts";
import type { SourceAttempt } from "./sourceAttempts.ts";
import { readTopicPoolLedger } from "./topicPoolStore.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export const EXECUTION_EVENT_SCHEMA_VERSION = "oasios-execution-event-v1";
export const EXECUTION_SUMMARY_SCHEMA_VERSION = "oasios-execution-summary-v1";

export type ExecutionStage =
  | "collection"
  | "d0"
  | "d1"
  | "d2"
  | "d3"
  | "d4"
  | "d5"
  | "backup"
  | "gate";

export type ExecutionActorKind =
  | "automated"
  | "human_operator"
  | "human_reviewer"
  | "system_gate";

export type ExecutionOutcome = "completed" | "blocked" | "failed" | "skipped";

export type InterventionKind =
  | "none_routine"
  | "manual_trigger"
  | "human_approval"
  | "human_edit"
  | "human_rejection"
  | "human_dispute"
  | "human_resolution"
  | "gate_blocked"
  | "recovery_action";

export interface ExecutionEventInput {
  stage: ExecutionStage;
  operation: string;
  actor_kind: ExecutionActorKind;
  outcome: ExecutionOutcome;
  intervention_kind: InterventionKind;
  duration_ms?: number | null;
  target_id?: string | null;
  reason_code?: string | null;
  artifact_sha256?: string | null;
  source_run_id?: string | null;
  note?: string | null;
}

export interface ExecutionEventPayload {
  stage: ExecutionStage;
  operation: string;
  actor_kind: ExecutionActorKind;
  outcome: ExecutionOutcome;
  intervention_kind: InterventionKind;
  duration_ms: number | null;
  target_id: string | null;
  reason_code: string | null;
  artifact_sha256: string | null;
  source_run_id: string | null;
  note: string | null;
}

export interface ExecutionEventEntry {
  schema_version: typeof EXECUTION_EVENT_SCHEMA_VERSION;
  recorded_at: string;
  previous_sha256: string | null;
  payload: ExecutionEventPayload;
  sha256: string;
}

export interface DerivedLedgerActivity {
  snapshots: {
    total: number;
    complete: number;
    incomplete: number;
  };
  source_attempts: {
    total: number;
    ok: number;
    error: number;
    skipped: number;
  } | null;
  forecasts_v2: {
    total: number;
    open: number;
    resolved: number;
  };
  topics: {
    total: number;
    proposed: number;
    approved: number;
    merged: number;
    rejected: number;
    review_decisions: number;
  };
  hypotheses: {
    total: number;
    candidate: number;
    edited: number;
    approved: number;
    rejected: number;
    expired: number;
    resolved: number;
    review_interventions: number;
  };
}

export interface ResearchExecutionSummary {
  schema_version: typeof EXECUTION_SUMMARY_SCHEMA_VERSION;
  generated_at: string;
  interpretation_note: string;
  measurement_ready_for_baseline: boolean;
  recorded_events: {
    total: number;
    ledger_head: string | null;
    by_stage: Record<ExecutionStage, number>;
    by_outcome: Record<ExecutionOutcome, number>;
    by_actor_kind: Record<ExecutionActorKind, number>;
    by_intervention_kind: Record<InterventionKind, number>;
    automated_attempt_count: number;
    unattended_completed_count: number;
    unattended_completion_rate: number | null;
    human_intervention_count: number;
    human_intervention_rate: number | null;
    gate_block_count: number;
    failure_count: number;
    skipped_count: number;
    median_duration_ms: number | null;
  };
  derived_ledger_activity: DerivedLedgerActivity;
}

const VALID_STAGES: readonly ExecutionStage[] = [
  "collection",
  "d0",
  "d1",
  "d2",
  "d3",
  "d4",
  "d5",
  "backup",
  "gate",
];

const VALID_ACTORS: readonly ExecutionActorKind[] = [
  "automated",
  "human_operator",
  "human_reviewer",
  "system_gate",
];

const VALID_OUTCOMES: readonly ExecutionOutcome[] = [
  "completed",
  "blocked",
  "failed",
  "skipped",
];

const VALID_INTERVENTIONS: readonly InterventionKind[] = [
  "none_routine",
  "manual_trigger",
  "human_approval",
  "human_edit",
  "human_rejection",
  "human_dispute",
  "human_resolution",
  "gate_blocked",
  "recovery_action",
];

const HUMAN_INTERVENTIONS = new Set<InterventionKind>([
  "manual_trigger",
  "human_approval",
  "human_edit",
  "human_rejection",
  "human_dispute",
  "human_resolution",
  "recovery_action",
]);

const SHA256_RE = /^[a-f0-9]{64}$/;

function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function assertIsoInstant(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty ISO timestamp.`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new Error(`${label} is not a valid ISO timestamp.`);
  }
  return new Date(ms).toISOString();
}

function assertEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new Error(`${label} must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

function assertRequiredText(value: unknown, label: string, maxLen: number): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new Error(`${label} exceeds maximum length of ${maxLen}.`);
  }
  return trimmed;
}

function normalizeOptionalText(value: unknown, label: string, maxLen: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new Error(`${label} must be a string or null.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen) {
    throw new Error(`${label} exceeds maximum length of ${maxLen}.`);
  }
  return trimmed;
}

function normalizePayload(input: unknown): ExecutionEventPayload {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Execution event payload must be an object.");
  }
  const raw = input as Record<string, unknown>;
  const stage = assertEnum(raw.stage, VALID_STAGES, "payload.stage");
  const operation = assertRequiredText(raw.operation, "payload.operation", 120);
  const actor_kind = assertEnum(raw.actor_kind, VALID_ACTORS, "payload.actor_kind");
  const outcome = assertEnum(raw.outcome, VALID_OUTCOMES, "payload.outcome");
  const intervention_kind = assertEnum(
    raw.intervention_kind,
    VALID_INTERVENTIONS,
    "payload.intervention_kind"
  );

  let duration_ms: number | null = null;
  if (raw.duration_ms !== undefined && raw.duration_ms !== null) {
    if (
      typeof raw.duration_ms !== "number" ||
      !Number.isFinite(raw.duration_ms) ||
      raw.duration_ms < 0
    ) {
      throw new Error("payload.duration_ms must be a non-negative finite number or null.");
    }
    duration_ms = Math.round(raw.duration_ms);
  }

  let artifact_sha256: string | null = null;
  if (raw.artifact_sha256 !== undefined && raw.artifact_sha256 !== null) {
    if (typeof raw.artifact_sha256 !== "string" || !SHA256_RE.test(raw.artifact_sha256)) {
      throw new Error("payload.artifact_sha256 must be a 64-character lowercase hex digest or null.");
    }
    artifact_sha256 = raw.artifact_sha256;
  }

  return {
    stage,
    operation,
    actor_kind,
    outcome,
    intervention_kind,
    duration_ms,
    target_id: normalizeOptionalText(raw.target_id, "payload.target_id", 160),
    reason_code: normalizeOptionalText(raw.reason_code, "payload.reason_code", 120),
    artifact_sha256,
    source_run_id: normalizeOptionalText(raw.source_run_id, "payload.source_run_id", 160),
    note: normalizeOptionalText(raw.note, "payload.note", 500),
  };
}

function replayExecutionLedger(text: string): {
  head: string | null;
  latest: string | null;
  entries: number;
  events: ExecutionEventEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const events: ExecutionEventEntry[] = [];

  if (!text.trim()) {
    return { head, latest, entries, events };
  }

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      throw new Error(`Execution ledger line ${i + 1}: invalid JSON.`, { cause: err });
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Execution ledger line ${i + 1}: entry must be an object.`);
    }
    const raw = parsed as Record<string, unknown>;
    if (raw.schema_version !== EXECUTION_EVENT_SCHEMA_VERSION) {
      throw new Error(
        `Execution ledger line ${i + 1}: unsupported schema_version ${String(raw.schema_version)}.`
      );
    }
    const recordedAt = assertIsoInstant(raw.recorded_at, `line ${i + 1} recorded_at`);
    if (latest && recordedAt < latest) {
      throw new Error(`Execution ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const prev =
      raw.previous_sha256 === undefined || raw.previous_sha256 === null
        ? null
        : typeof raw.previous_sha256 === "string"
          ? raw.previous_sha256
          : "__invalid__";
    if (prev !== head) {
      throw new Error(`Execution ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const payload = normalizePayload(raw.payload);
    const body = {
      schema_version: EXECUTION_EVENT_SCHEMA_VERSION as typeof EXECUTION_EVENT_SCHEMA_VERSION,
      recorded_at: recordedAt,
      previous_sha256: prev,
      payload,
    };
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Execution ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    const entry: ExecutionEventEntry = { ...body, sha256: expectedSha };
    events.push(entry);
    head = expectedSha;
    latest = recordedAt;
    entries += 1;
  }

  return { head, latest, entries, events };
}

function withExecutionLedgerLock<T>(
  ledgerPath: string,
  fn: (ctx: { target: string; exists: boolean; text: string }) => T
): T {
  const dir = path.dirname(path.resolve(ledgerPath));
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(fs.realpathSync(dir), path.basename(ledgerPath));
  const lockPath = target + ".lock";
  const lockFd = fs.openSync(lockPath, "wx", 0o600);
  try {
    let exists = true;
    let text = "";
    try {
      const stat = fs.lstatSync(target);
      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error("Execution ledger must be a regular file without symlinks or hard links.");
      }
      text = fs.readFileSync(target, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      exists = false;
    }
    return fn({ target, exists, text });
  } finally {
    fs.closeSync(lockFd);
    fs.unlinkSync(lockPath);
  }
}

export function appendExecutionEvent(
  ledgerPath: string,
  input: ExecutionEventInput,
  now = new Date()
): ExecutionEventEntry {
  const payload = normalizePayload(input);
  return withExecutionLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayExecutionLedger(text);
    const recordedAt = assertIsoInstant(now.toISOString(), "recorded_at");
    if (state.latest && recordedAt < state.latest) {
      throw new Error("Execution ledger timestamp moved backwards.");
    }
    const body = {
      schema_version: EXECUTION_EVENT_SCHEMA_VERSION as typeof EXECUTION_EVENT_SCHEMA_VERSION,
      recorded_at: recordedAt,
      previous_sha256: state.head,
      payload,
    };
    const entry: ExecutionEventEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    // Verify transition before appending bytes.
    replayExecutionLedger(text + canonicalJson(entry) + "\n");
    const fd = fs.openSync(target, exists ? "a" : "ax", 0o600);
    try {
      fs.writeFileSync(fd, canonicalJson(entry) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return entry;
  });
}

export function recordExecutionEventSafe(
  ledgerPath: string,
  input: ExecutionEventInput,
  now = new Date()
): ExecutionEventEntry | null {
  try {
    return appendExecutionEvent(ledgerPath, input, now);
  } catch (err) {
    console.warn(`[OASIOS] Failed to append execution event (${input.operation}): ${(err as Error).message}`);
    return null;
  }
}

export function readExecutionEvents(ledgerPath: string): {
  head: string | null;
  entries: number;
  events: ExecutionEventEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) {
    return { head: null, entries: 0, events: [] };
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Execution ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayExecutionLedger(fs.readFileSync(ledgerPath, "utf8"));
  return {
    head: state.head,
    entries: state.entries,
    events: state.events,
  };
}

export function verifyExecutionLedger(
  ledgerPath: string,
  expectedHead?: string
): { valid: true; head: string | null; entries: number; events: number } {
  const stat = fs.lstatSync(ledgerPath);
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Execution ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayExecutionLedger(fs.readFileSync(ledgerPath, "utf8"));
  if (expectedHead !== undefined && state.head !== expectedHead) {
    throw new Error(
      `Execution ledger head mismatch: expected ${expectedHead}, got ${state.head}.`
    );
  }
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    events: state.events.length,
  };
}

function initCounters<T extends string>(keys: readonly T[]): Record<T, number> {
  const out = {} as Record<T, number>;
  for (const key of keys) {
    out[key] = 0;
  }
  return out;
}

function roundRate(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Number((numerator / denominator).toFixed(4));
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
}

function readForecastsSafe(forecastRegistryPath?: string): { total: number; open: number; resolved: number } {
  if (!forecastRegistryPath || !fs.existsSync(forecastRegistryPath)) {
    return { total: 0, open: 0, resolved: 0 };
  }
  const reg = readMixedForecastRegistry(forecastRegistryPath);
  const v2 = reg.forecasts.filter((f) => f.schema_version === "oasios-forecast-registry-v2");
  const open = v2.filter((f) => f.resolution === null).length;
  return { total: v2.length, open, resolved: v2.length - open };
}

export interface SummarizeResearchExecutionInput {
  executionLedgerPath: string;
  snapshots?: WeeklySnapshotV1[];
  forecastRegistryPath?: string;
  topicPoolPath?: string;
  hypothesisLedgerPath?: string;
  sourceAttempts?: SourceAttempt[] | null;
  now?: Date;
}

export function summarizeResearchExecution(
  input: SummarizeResearchExecutionInput
): ResearchExecutionSummary {
  const ledger = readExecutionEvents(input.executionLedgerPath);

  const by_stage = initCounters(VALID_STAGES);
  const by_outcome = initCounters(VALID_OUTCOMES);
  const by_actor_kind = initCounters(VALID_ACTORS);
  const by_intervention_kind = initCounters(VALID_INTERVENTIONS);

  let automatedAttemptCount = 0;
  let unattendedCompletedCount = 0;
  let humanInterventionCount = 0;
  let gateBlockCount = 0;
  let failureCount = 0;
  let skippedCount = 0;
  const durations: number[] = [];

  for (const entry of ledger.events) {
    const p = entry.payload;
    by_stage[p.stage] += 1;
    by_outcome[p.outcome] += 1;
    by_actor_kind[p.actor_kind] += 1;
    by_intervention_kind[p.intervention_kind] += 1;

    if (p.actor_kind === "automated") {
      automatedAttemptCount += 1;
      if (p.outcome === "completed" && p.intervention_kind === "none_routine") {
        unattendedCompletedCount += 1;
      }
    }
    if (
      p.actor_kind === "human_operator" ||
      p.actor_kind === "human_reviewer" ||
      HUMAN_INTERVENTIONS.has(p.intervention_kind)
    ) {
      humanInterventionCount += 1;
    }
    if (p.outcome === "blocked" || p.intervention_kind === "gate_blocked") {
      gateBlockCount += 1;
    }
    if (p.outcome === "failed") failureCount += 1;
    if (p.outcome === "skipped") skippedCount += 1;
    if (p.duration_ms !== null) durations.push(p.duration_ms);
  }

  const snaps = input.snapshots ?? [];
  const completeSnaps = snaps.filter((s) => s.completeness === "complete").length;

  const sourceAttemptsSummary =
    input.sourceAttempts === undefined || input.sourceAttempts === null
      ? null
      : {
          total: input.sourceAttempts.length,
          ok: input.sourceAttempts.filter((a) => a.status === "ok").length,
          error: input.sourceAttempts.filter((a) => a.status === "error").length,
          skipped: input.sourceAttempts.filter((a) => a.status === "skipped").length,
        };

  const forecasts_v2 = readForecastsSafe(input.forecastRegistryPath);

  const topicLedger =
    input.topicPoolPath && fs.existsSync(input.topicPoolPath)
      ? readTopicPoolLedger(input.topicPoolPath)
      : { topics: [] };
  const topicProposed = topicLedger.topics.filter((t) => t.status === "proposed").length;
  const topicApproved = topicLedger.topics.filter((t) => t.status === "approved").length;
  const topicMerged = topicLedger.topics.filter((t) => t.status === "merged").length;
  const topicRejected = topicLedger.topics.filter((t) => t.status === "rejected").length;

  const hypLedger =
    input.hypothesisLedgerPath && fs.existsSync(input.hypothesisLedgerPath)
      ? readHypothesisLedger(input.hypothesisLedgerPath)
      : { hypotheses: [] };
  const hypCandidate = hypLedger.hypotheses.filter((h) => h.status === "candidate").length;
  const hypEdited = hypLedger.hypotheses.filter((h) => h.status === "edited").length;
  const hypApproved = hypLedger.hypotheses.filter((h) => h.status === "approved").length;
  const hypRejected = hypLedger.hypotheses.filter((h) => h.status === "rejected").length;
  const hypExpired = hypLedger.hypotheses.filter((h) => h.status === "expired").length;
  const hypResolved = hypLedger.hypotheses.filter((h) => h.status === "resolved").length;
  const hypReviewInterventions = hypEdited + hypApproved + hypRejected;

  return {
    schema_version: EXECUTION_SUMMARY_SCHEMA_VERSION,
    generated_at: (input.now ?? new Date()).toISOString(),
    interpretation_note:
      "Phase 0 execution and intervention measurement observes actual ledger activity without relaxing any existing control gates. Rates are null when their denominator is zero.",
    measurement_ready_for_baseline: ledger.entries > 0 || snaps.length > 0,
    recorded_events: {
      total: ledger.entries,
      ledger_head: ledger.head,
      by_stage,
      by_outcome,
      by_actor_kind,
      by_intervention_kind,
      automated_attempt_count: automatedAttemptCount,
      unattended_completed_count: unattendedCompletedCount,
      unattended_completion_rate: roundRate(unattendedCompletedCount, automatedAttemptCount),
      human_intervention_count: humanInterventionCount,
      human_intervention_rate: roundRate(humanInterventionCount, ledger.entries),
      gate_block_count: gateBlockCount,
      failure_count: failureCount,
      skipped_count: skippedCount,
      median_duration_ms: computeMedian(durations),
    },
    derived_ledger_activity: {
      snapshots: {
        total: snaps.length,
        complete: completeSnaps,
        incomplete: snaps.length - completeSnaps,
      },
      source_attempts: sourceAttemptsSummary,
      forecasts_v2,
      topics: {
        total: topicLedger.topics.length,
        proposed: topicProposed,
        approved: topicApproved,
        merged: topicMerged,
        rejected: topicRejected,
        review_decisions: topicApproved + topicMerged + topicRejected,
      },
      hypotheses: {
        total: hypLedger.hypotheses.length,
        candidate: hypCandidate,
        edited: hypEdited,
        approved: hypApproved,
        rejected: hypRejected,
        expired: hypExpired,
        resolved: hypResolved,
        review_interventions: hypReviewInterventions,
      },
    },
  };
}
