import { matchesHypothesisTargetWeek } from "./hypothesisTiming.ts";
import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { fingerprint } from "./researchIntegrity.ts";

export const HYPOTHESIS_SCHEMA_VERSION = "dvl-hypothesis-v1" as const;

export type HypothesisStatus =
  | "candidate"
  | "auto_rejected"
  | "edited"
  | "approved"
  | "rejected"
  | "expired"
  | "resolved";

export type HypothesisAction =
  | "propose"
  | "auto_reject"
  | "edit"
  | "approve"
  | "reject"
  | "expire"
  | "resolve"
  | "dispute";

export type HypothesisSourceKind = "category" | "approved_topic" | "unusual_change";
export type HypothesisComparator = ">" | ">=" | "<" | "<=" | "between";
export type HypothesisEvidenceSource = "internal_snapshot" | "external_primary_source";
export type HypothesisResolutionOutcome = "true" | "false" | "ambiguous" | "insufficient_data";

export interface HypothesisTargetWindow {
  iso_week: string;
  window_start: string;
  window_end: string;
  deadline: string;
}

export interface BaselineForecastRef {
  model_id: "last_value" | "historical_mean";
  predicted_value: number;
  hit_prediction?: boolean | null;
  predicted_prob?: number | null;
}

export interface HypothesisResolution {
  outcome: HypothesisResolutionOutcome;
  observed_value: number | null;
  evidence_ref: string;
  resolved_by: string;
  resolved_at: string;
  resolution_note: string;
}

export interface HypothesisRecord {
  hypothesis_id: string;
  parent_hypothesis_id: string | null;
  edit_reason: string | null;
  edited_by: string | null;
  changed_fields: string[];
  status: HypothesisStatus;
  statement: string;
  source_kind: HypothesisSourceKind;
  metric: string;
  comparator: HypothesisComparator;
  threshold: number | [number, number];
  target_window: HypothesisTargetWindow;
  evidence_source: HypothesisEvidenceSource;
  resolution_rule: string;
  cited_signal_ids: string[];
  historical_base_rate: number | null;
  baseline_forecast_ref: BaselineForecastRef | null;
  data_origin: "inference_hypothesis";
  auto_reject_reasons: string[];
  review_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  proposed_at: string;
  resolution: HypothesisResolution | null;
  disputed: boolean;
  dispute_reason: string | null;
  disputed_by: string | null;
  disputed_at: string | null;
}

export interface HypothesisLedgerEntry {
  schema_version: typeof HYPOTHESIS_SCHEMA_VERSION;
  action: HypothesisAction;
  recorded_at: string;
  previous_sha256: string | null;
  payload: Record<string, unknown> & { hypothesis_id: string };
  sha256: string;
}

function assertStr(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing or invalid ${field}.`);
  }
  return value.trim();
}

function assertIsoInstant(value: unknown, field: string): string {
  const s = assertStr(value, field);
  if (!Number.isFinite(Date.parse(s))) {
    throw new Error(`Invalid ISO timestamp for ${field}.`);
  }
  return new Date(s).toISOString();
}

function assertThreshold(value: unknown): number | [number, number] {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    value[0] <= value[1]
  ) {
    return [value[0], value[1]];
  }
  throw new Error("Invalid threshold (expected finite number or [lower, upper]).");
}

function buildRecordFromPayload(
  p: Record<string, unknown>,
  status: HypothesisStatus,
  recordedAt: string
): HypothesisRecord {
  const tw = p.target_window as HypothesisTargetWindow;
  return {
    hypothesis_id: assertStr(p.hypothesis_id, "hypothesis_id"),
    parent_hypothesis_id:
      typeof p.parent_hypothesis_id === "string" && p.parent_hypothesis_id.trim()
        ? p.parent_hypothesis_id.trim()
        : null,
    edit_reason:
      typeof p.edit_reason === "string" && p.edit_reason.trim() ? p.edit_reason.trim() : null,
    edited_by:
      typeof p.edited_by === "string" && p.edited_by.trim() ? p.edited_by.trim() : null,
    changed_fields: Array.isArray(p.changed_fields) ? (p.changed_fields as string[]) : [],
    status,
    statement: assertStr(p.statement, "statement"),
    source_kind: p.source_kind as HypothesisSourceKind,
    metric: assertStr(p.metric, "metric"),
    comparator: p.comparator as HypothesisComparator,
    threshold: assertThreshold(p.threshold),
    target_window: {
      iso_week: assertStr(tw.iso_week, "target_window.iso_week"),
      window_start: assertIsoInstant(tw.window_start, "target_window.window_start"),
      window_end: assertIsoInstant(tw.window_end, "target_window.window_end"),
      deadline: assertIsoInstant(tw.deadline, "target_window.deadline"),
    },
    evidence_source: p.evidence_source as HypothesisEvidenceSource,
    resolution_rule: typeof p.resolution_rule === "string" ? p.resolution_rule : "",
    cited_signal_ids: Array.isArray(p.cited_signal_ids) ? (p.cited_signal_ids as string[]) : [],
    historical_base_rate:
      p.historical_base_rate === null || p.historical_base_rate === undefined
        ? null
        : typeof p.historical_base_rate === "number" && Number.isFinite(p.historical_base_rate)
          ? p.historical_base_rate
          : null,
    baseline_forecast_ref:
      p.baseline_forecast_ref && typeof p.baseline_forecast_ref === "object"
        ? (p.baseline_forecast_ref as BaselineForecastRef)
        : null,
    data_origin: "inference_hypothesis",
    auto_reject_reasons: Array.isArray(p.auto_reject_reasons)
      ? (p.auto_reject_reasons as string[])
      : [],
    review_reason: null,
    reviewed_by: null,
    reviewed_at: null,
    proposed_at: recordedAt,
    resolution: null,
    disputed: false,
    dispute_reason: null,
    disputed_by: null,
    disputed_at: null,
  };
}

function replayLedger(text: string): {
  hypotheses: Map<string, HypothesisRecord>;
  head: string | null;
  latest: string | null;
  entries: number;
} {
  const hypotheses = new Map<string, HypothesisRecord>();
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;

  if (text && !text.endsWith("\n")) {
    throw new Error("Hypothesis ledger ends with an incomplete line.");
  }

  for (const line of text.split("\n").slice(0, -1)) {
    entries += 1;
    const raw = JSON.parse(line) as HypothesisLedgerEntry;
    if (!raw || typeof raw !== "object" || raw.schema_version !== HYPOTHESIS_SCHEMA_VERSION) {
      throw new Error(`Entry ${entries}: invalid schema_version.`);
    }
    const { sha256, ...body } = raw;
    if (body.previous_sha256 !== head) {
      throw new Error(`Entry ${entries}: hash chain broken.`);
    }
    if (fingerprint(body) !== sha256) {
      throw new Error(`Entry ${entries}: sha256 integrity mismatch.`);
    }
    if (latest && body.recorded_at < latest) {
      throw new Error(`Entry ${entries}: timestamp moved backwards.`);
    }

    const p = body.payload;
    const id = assertStr(p.hypothesis_id, "payload.hypothesis_id");

    if (body.action === "propose") {
      if (hypotheses.has(id)) throw new Error(`Entry ${entries}: duplicate hypothesis_id "${id}".`);
      hypotheses.set(id, buildRecordFromPayload(p, "candidate", body.recorded_at));
    } else if (body.action === "auto_reject") {
      if (hypotheses.has(id)) throw new Error(`Entry ${entries}: duplicate hypothesis_id "${id}".`);
      hypotheses.set(id, buildRecordFromPayload(p, "auto_rejected", body.recorded_at));
    } else if (body.action === "edit") {
      if (hypotheses.has(id)) throw new Error(`Entry ${entries}: duplicate hypothesis_id "${id}".`);
      const parentId = assertStr(p.parent_hypothesis_id, "parent_hypothesis_id");
      if (!hypotheses.has(parentId)) {
        throw new Error(`Entry ${entries}: parent_hypothesis_id "${parentId}" not found.`);
      }
      assertStr(p.edit_reason, "edit_reason");
      assertStr(p.edited_by, "edited_by");
      // Parent record remains untouched; edited child is appended as a distinct immutable record.
      const nextStatus: HypothesisStatus =
        p.status === "auto_rejected" ? "auto_rejected" : "edited";
      hypotheses.set(id, buildRecordFromPayload(p, nextStatus, body.recorded_at));
    } else if (body.action === "approve") {
      const rec = hypotheses.get(id);
      if (!rec) throw new Error(`Entry ${entries}: unknown hypothesis_id "${id}".`);
      if (rec.status !== "candidate" && rec.status !== "edited") {
        throw new Error(`Entry ${entries}: cannot approve hypothesis in status "${rec.status}".`);
      }
      const approvedAt = assertIsoInstant(p.reviewed_at ?? body.recorded_at, "reviewed_at");
      if (Date.parse(approvedAt) >= Date.parse(rec.target_window.window_start)) {
        throw new Error(
          `Entry ${entries}: cannot approve hypothesis "${id}" at or after target window_start.`
        );
      }
      rec.status = "approved";
      rec.reviewed_by = assertStr(p.reviewed_by, "reviewed_by");
      rec.reviewed_at = approvedAt;
      rec.review_reason =
        typeof p.review_reason === "string" && p.review_reason.trim()
          ? p.review_reason.trim()
          : null;
    } else if (body.action === "reject") {
      const rec = hypotheses.get(id);
      if (!rec) throw new Error(`Entry ${entries}: unknown hypothesis_id "${id}".`);
      if (rec.status !== "candidate" && rec.status !== "edited") {
        throw new Error(`Entry ${entries}: cannot reject hypothesis in status "${rec.status}".`);
      }
      rec.status = "rejected";
      rec.reviewed_by = assertStr(p.reviewed_by, "reviewed_by");
      rec.reviewed_at = assertIsoInstant(p.reviewed_at ?? body.recorded_at, "reviewed_at");
      rec.review_reason = assertStr(p.review_reason, "review_reason");
    } else if (body.action === "expire") {
      const rec = hypotheses.get(id);
      if (!rec) throw new Error(`Entry ${entries}: unknown hypothesis_id "${id}".`);
      if (rec.status !== "candidate" && rec.status !== "edited") {
        throw new Error(`Entry ${entries}: cannot expire hypothesis in status "${rec.status}".`);
      }
      rec.status = "expired";
      rec.review_reason =
        typeof p.review_reason === "string" && p.review_reason.trim()
          ? p.review_reason.trim()
          : "Target window opened without pre-window approval.";
      rec.reviewed_at = body.recorded_at;
    } else if (body.action === "resolve") {
      const rec = hypotheses.get(id);
      if (!rec) throw new Error(`Entry ${entries}: unknown hypothesis_id "${id}".`);
      if (rec.status !== "approved") {
        throw new Error(`Entry ${entries}: cannot resolve hypothesis in status "${rec.status}".`);
      }
      const outcome = p.outcome as HypothesisResolutionOutcome;
      if (
        outcome !== "true" &&
        outcome !== "false" &&
        outcome !== "ambiguous" &&
        outcome !== "insufficient_data"
      ) {
        throw new Error(`Entry ${entries}: invalid resolution outcome "${String(outcome)}".`);
      }
      const observedValue =
        p.observed_value === null || p.observed_value === undefined
          ? null
          : typeof p.observed_value === "number" && Number.isFinite(p.observed_value)
            ? p.observed_value
            : (() => {
                throw new Error(`Entry ${entries}: invalid observed_value.`);
              })();
      if (outcome === "insufficient_data" && observedValue !== null) {
        throw new Error(`Entry ${entries}: insufficient_data must have observed_value: null.`);
      }
      const evidenceRef = assertStr(p.evidence_ref, "evidence_ref");
      rec.status = "resolved";
      rec.resolution = {
        outcome,
        observed_value: observedValue,
        evidence_ref: evidenceRef,
        resolved_by: assertStr(p.resolved_by, "resolved_by"),
        resolved_at: assertIsoInstant(p.resolved_at ?? body.recorded_at, "resolved_at"),
        resolution_note:
          typeof p.resolution_note === "string" && p.resolution_note.trim()
            ? p.resolution_note.trim()
            : `Resolved as ${outcome}.`,
      };
    } else if (body.action === "dispute") {
      const rec = hypotheses.get(id);
      if (!rec) throw new Error(`Entry ${entries}: unknown hypothesis_id "${id}".`);
      if (rec.status !== "resolved" || rec.resolution === null) {
        throw new Error(`Entry ${entries}: cannot dispute unresolved hypothesis "${id}".`);
      }
      // Dispute flag never overwrites the original resolution verdict.
      rec.disputed = true;
      rec.dispute_reason = assertStr(p.dispute_reason, "dispute_reason");
      rec.disputed_by = assertStr(p.disputed_by, "disputed_by");
      rec.disputed_at = assertIsoInstant(p.disputed_at ?? body.recorded_at, "disputed_at");
    } else {
      throw new Error(`Entry ${entries}: unknown action "${String(body.action)}".`);
    }

    head = sha256;
    latest = body.recorded_at;
  }

  return { hypotheses, head, latest, entries };
}

function withLedgerLock<T>(
  ledgerPath: string,
  fn: (ctx: { target: string; exists: boolean; text: string }) => T
): T {
  const lockPath = `${ledgerPath}.lock`;
  const lockFd = openSync(lockPath, "wx", 0o600);
  try {
    let text = "";
    let exists = true;
    try {
      if (realpathSync(ledgerPath) !== ledgerPath) {
        throw new Error("Use the real non-symlink path for the hypothesis ledger.");
      }
      const st = statSync(ledgerPath);
      if (!st.isFile() || st.nlink !== 1) {
        throw new Error("Hypothesis ledger must be a regular file without hard links.");
      }
      text = readFileSync(ledgerPath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      exists = false;
    }
    return fn({ target: ledgerPath, exists, text });
  } finally {
    closeSync(lockFd);
    unlinkSync(lockPath);
  }
}

type HypothesisWrite = Pick<HypothesisLedgerEntry, "action" | "payload">;
type PrepareHypothesisWrite = (state: ReadonlyMap<string, HypothesisRecord>, recordedAt: string) => HypothesisWrite;

function writeHypothesisEvents(
  ledgerPath: string,
  prepareWrites: PrepareHypothesisWrite[],
  now?: Date
): HypothesisLedgerEntry[] {
  return withLedgerLock(ledgerPath, ({ target, exists, text }) => {
    let state = replayLedger(text);
    const recordedAt = assertIsoInstant((now ?? new Date()).toISOString(), "recorded_at");
    if (state.latest && recordedAt < state.latest) {
      throw new Error("Hypothesis ledger timestamp moved backwards.");
    }
    const entries: HypothesisLedgerEntry[] = [];
    let appended = "";
    for (const prepareWrite of prepareWrites) {
      const { action, payload } = prepareWrite(state.hypotheses, recordedAt);
      // Replay uses the original record semantics. Apply current requirements to new writes.
      const rec = state.hypotheses.get(payload.hypothesis_id);
      if (action === "propose" || action === "auto_reject" || action === "edit") {
        const candidate = buildRecordFromPayload(payload, "candidate", recordedAt);
        if (!matchesHypothesisTargetWeek(candidate.target_window)) {
          throw new Error("Target window must match the ISO week and UTC boundaries.");
        }
        if (recordedAt >= candidate.target_window.window_start) {
          throw new Error("Hypothesis write must precede the target window_start.");
        }
      }
      if (rec && action === "approve") {
        if (!matchesHypothesisTargetWeek(rec.target_window)) {
          throw new Error("Target window must match the ISO week and UTC boundaries.");
        }
        if (recordedAt >= rec.target_window.window_start) {
          throw new Error(`Cannot approve hypothesis "${rec.hypothesis_id}" at or after window_start (${rec.target_window.window_start}).`);
        }
        payload.reviewed_at = recordedAt;
      }
      if (rec && action === "resolve") {
        if (!matchesHypothesisTargetWeek(rec.target_window)) {
          throw new Error("Target window must match the ISO week and UTC boundaries.");
        }
        if (rec.reviewed_at === null || rec.reviewed_at >= rec.target_window.window_start) {
          throw new Error(`Hypothesis "${rec.hypothesis_id}" lacks pre-window approval.`);
        }
        const earliest = rec.evidence_source === "internal_snapshot"
          ? rec.target_window.deadline
          : rec.target_window.window_end;
        if (recordedAt < earliest) {
          throw new Error(`Cannot resolve hypothesis "${rec.hypothesis_id}" before ${earliest}.`);
        }
        payload.resolved_at = recordedAt;
      }
      const body = {
        schema_version: HYPOTHESIS_SCHEMA_VERSION,
        action,
        recorded_at: recordedAt,
        previous_sha256: state.head,
        payload,
      };
      const entry: HypothesisLedgerEntry = { ...body, sha256: fingerprint(body) };
      entries.push(entry);
      appended += canonicalJson(entry) + "\n";
      state = replayLedger(text + appended);
    }
    const fd = openSync(target, exists ? "a" : "ax", 0o600);
    try {
      writeFileSync(fd, appended);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return entries;
  });
}

export function appendHypothesisEvent(
  ledgerPath: string,
  action: HypothesisAction,
  payload: HypothesisLedgerEntry["payload"],
  now?: Date,
  evidenceAvailableAt?: string
): HypothesisLedgerEntry {
  return writeHypothesisEvents(ledgerPath, [(_state, recordedAt) => {
    if (evidenceAvailableAt !== undefined && recordedAt < assertIsoInstant(evidenceAvailableAt, "frozen_at")) {
      throw new Error("Hypothesis write clock precedes the evidence freeze.");
    }
    return { action, payload: { ...payload } };
  }], now)[0];
}

export function appendHypothesisProposals(
  ledgerPath: string,
  proposals: Array<(hypotheses: HypothesisRecord[], recordedAt: string) => HypothesisWrite>,
  now?: Date
): HypothesisLedgerEntry[] {
  return writeHypothesisEvents(
    ledgerPath,
    proposals.map((prepare) => (state, recordedAt) => prepare([...state.values()], recordedAt)),
    now
  );
}

export function readHypothesisLedger(ledgerPath: string): {
  head: string | null;
  entries: number;
  hypotheses: HypothesisRecord[];
} {
  let text: string;
  try {
    text = readFileSync(ledgerPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { head: null, entries: 0, hypotheses: [] };
    }
    throw err;
  }
  const state = replayLedger(text);
  return {
    head: state.head,
    entries: state.entries,
    hypotheses: [...state.hypotheses.values()].sort((a, b) =>
      a.hypothesis_id.localeCompare(b.hypothesis_id)
    ),
  };
}

export function verifyHypothesisLedger(
  ledgerPath: string,
  expectedHead?: string
): { valid: boolean; head: string | null; entries: number; hypotheses: number } {
  const text = readFileSync(ledgerPath, "utf8");
  const state = replayLedger(text);
  if (expectedHead && state.head !== expectedHead) {
    throw new Error(`Hypothesis ledger head mismatch: expected ${expectedHead}, got ${state.head}.`);
  }
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    hypotheses: state.hypotheses.size,
  };
}
