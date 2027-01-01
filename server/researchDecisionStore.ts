import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { recordExecutionEventSafe } from "./executionMetrics.ts";
import {
  ALL_ACTION_KINDS,
  ALL_EXCEPTION_CATEGORIES,
  type ActionKind,
  type DecisionOutcome,
  type ExceptionCategory,
} from "./researchMandate.ts";
import type { ResourceSnapshot } from "./resourceAccounting.ts";

export const RESEARCH_DECISION_SCHEMA_VERSION = "oasios-research-decision-v1";
export const DEFAULT_DECISION_LEDGER_PATH = "data/dvl/decisions.jsonl";

export interface ResearchDecisionInput {
  decision_id?: string;
  mandate_id: string | null;
  mandate_version: number | null;
  mandate_sha256: string | null;
  action: ActionKind;
  outcome: DecisionOutcome;
  exception_category: ExceptionCategory | null;
  reason: string;
  resource_snapshot: ResourceSnapshot;
}

export interface ResearchDecisionEntry {
  schema_version: typeof RESEARCH_DECISION_SCHEMA_VERSION;
  decision_id: string;
  recorded_at: string;
  mandate_id: string | null;
  mandate_version: number | null;
  mandate_sha256: string | null;
  action: ActionKind;
  outcome: DecisionOutcome;
  exception_category: ExceptionCategory | null;
  reason: string;
  resource_snapshot: ResourceSnapshot;
  previous_sha256: string | null;
  sha256: string;
}

export interface DecisionLedgerSummary {
  total: number;
  head: string | null;
  by_outcome: Record<DecisionOutcome, number>;
  by_exception_category: Record<string, number>;
  open_governance_exceptions: ResearchDecisionEntry[];
  latest_entry: ResearchDecisionEntry | null;
}

const VALID_OUTCOMES: readonly DecisionOutcome[] = [
  "auto_approved",
  "blocked",
  "escalated",
  "halted",
];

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

function normalizeResourceSnapshot(raw: unknown): ResourceSnapshot {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("resource_snapshot must be an object.");
  }
  const r = raw as Record<string, unknown>;
  const reqNum = (key: keyof ResourceSnapshot): number => {
    const val = r[key];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      throw new Error(`resource_snapshot.${key} must be a non-negative finite number.`);
    }
    return val;
  };
  return {
    http_requests: Math.round(reqNum("http_requests")),
    wall_clock_seconds: reqNum("wall_clock_seconds"),
    llm_calls: Math.round(reqNum("llm_calls")),
    embedding_calls: Math.round(reqNum("embedding_calls")),
    disk_delta_mb: reqNum("disk_delta_mb"),
  };
}

function normalizeDecisionBody(
  raw: Record<string, unknown>,
  recordedAt: string,
  previousSha256: string | null
): Omit<ResearchDecisionEntry, "sha256"> {
  const decisionId =
    typeof raw.decision_id === "string" && raw.decision_id.trim()
      ? raw.decision_id.trim()
      : crypto.randomUUID();

  if (raw.mandate_id !== null && (typeof raw.mandate_id !== "string" || !raw.mandate_id.trim())) {
    throw new Error("mandate_id must be a non-empty string or null.");
  }
  if (
    raw.mandate_version !== null &&
    (typeof raw.mandate_version !== "number" || !Number.isInteger(raw.mandate_version) || raw.mandate_version < 1)
  ) {
    throw new Error("mandate_version must be a positive integer or null.");
  }
  if (
    raw.mandate_sha256 !== null &&
    (typeof raw.mandate_sha256 !== "string" || !SHA256_RE.test(raw.mandate_sha256))
  ) {
    throw new Error("mandate_sha256 must be a 64-character lowercase hex digest or null.");
  }
  if (typeof raw.action !== "string" || !(ALL_ACTION_KINDS as readonly string[]).includes(raw.action)) {
    throw new Error(`Invalid decision action: ${String(raw.action)}.`);
  }
  if (typeof raw.outcome !== "string" || !(VALID_OUTCOMES as readonly string[]).includes(raw.outcome)) {
    throw new Error(`Invalid decision outcome: ${String(raw.outcome)}.`);
  }
  if (
    raw.exception_category !== null &&
    (typeof raw.exception_category !== "string" ||
      !(ALL_EXCEPTION_CATEGORIES as readonly string[]).includes(raw.exception_category))
  ) {
    throw new Error(`Invalid exception_category: ${String(raw.exception_category)}.`);
  }
  if (typeof raw.reason !== "string" || !raw.reason.trim()) {
    throw new Error("reason must be a non-empty string.");
  }
  const reason = raw.reason.trim().slice(0, 600);

  return {
    schema_version: RESEARCH_DECISION_SCHEMA_VERSION,
    decision_id: decisionId,
    recorded_at: recordedAt,
    mandate_id: raw.mandate_id,
    mandate_version: raw.mandate_version,
    mandate_sha256: raw.mandate_sha256,
    action: raw.action as ActionKind,
    outcome: raw.outcome as DecisionOutcome,
    exception_category: raw.exception_category as ExceptionCategory | null,
    reason,
    resource_snapshot: normalizeResourceSnapshot(raw.resource_snapshot),
    previous_sha256: previousSha256,
  };
}

function replayDecisionLedger(text: string): {
  head: string | null;
  latest: string | null;
  entries: number;
  decisions: ResearchDecisionEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const decisions: ResearchDecisionEntry[] = [];

  if (!text.trim()) {
    return { head, latest, entries, decisions };
  }

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      throw new Error(`Decision ledger line ${i + 1}: invalid JSON.`, { cause: err });
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Decision ledger line ${i + 1}: entry must be an object.`);
    }
    const raw = parsed as Record<string, unknown>;
    if (raw.schema_version !== RESEARCH_DECISION_SCHEMA_VERSION) {
      throw new Error(
        `Decision ledger line ${i + 1}: unsupported schema_version ${String(raw.schema_version)}.`
      );
    }
    const recordedAt = assertIsoInstant(raw.recorded_at, `line ${i + 1} recorded_at`);
    if (latest && recordedAt < latest) {
      throw new Error(`Decision ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const prev =
      raw.previous_sha256 === undefined || raw.previous_sha256 === null
        ? null
        : typeof raw.previous_sha256 === "string"
          ? raw.previous_sha256
          : "__invalid__";
    if (prev !== head) {
      throw new Error(`Decision ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const body = normalizeDecisionBody(raw, recordedAt, prev);
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Decision ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    const entry: ResearchDecisionEntry = { ...body, sha256: expectedSha };
    decisions.push(entry);
    head = expectedSha;
    latest = recordedAt;
    entries += 1;
  }

  return { head, latest, entries, decisions };
}

function withDecisionLedgerLock<T>(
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
        throw new Error("Decision ledger must be a regular file without symlinks or hard links.");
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

export function appendDecisionEvent(
  ledgerPath: string,
  input: ResearchDecisionInput,
  options?: {
    now?: Date;
    executionLedgerPath?: string;
    sourceRunId?: string | null;
  }
): ResearchDecisionEntry {
  const now = options?.now ?? new Date();
  const entry = withDecisionLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayDecisionLedger(text);
    const recordedAt = assertIsoInstant(now.toISOString(), "recorded_at");
    if (state.latest && recordedAt < state.latest) {
      throw new Error("Decision ledger timestamp moved backwards.");
    }
    const body = normalizeDecisionBody(
      {
        decision_id: input.decision_id,
        mandate_id: input.mandate_id,
        mandate_version: input.mandate_version,
        mandate_sha256: input.mandate_sha256,
        action: input.action,
        outcome: input.outcome,
        exception_category: input.exception_category,
        reason: input.reason,
        resource_snapshot: input.resource_snapshot,
      },
      recordedAt,
      state.head
    );
    const nextEntry: ResearchDecisionEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    replayDecisionLedger(text + canonicalJson(nextEntry) + "\n");
    const fd = fs.openSync(target, exists ? "a" : "ax", 0o600);
    try {
      fs.writeFileSync(fd, canonicalJson(nextEntry) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return nextEntry;
  });

  if (options?.executionLedgerPath) {
    recordExecutionEventSafe(
      options.executionLedgerPath,
      {
        stage: "gate",
        operation: `mandate_${entry.action}`,
        actor_kind: entry.outcome === "auto_approved" ? "automated" : "system_gate",
        outcome:
          entry.outcome === "auto_approved"
            ? "completed"
            : entry.outcome === "halted"
              ? "failed"
              : "blocked",
        intervention_kind: entry.outcome === "auto_approved" ? "none_routine" : "gate_blocked",
        target_id: entry.mandate_id ?? "unknown_mandate",
        reason_code: entry.exception_category,
        artifact_sha256: entry.sha256,
        source_run_id: options.sourceRunId ?? null,
        note: entry.reason.slice(0, 480),
      },
      now
    );
  }

  return entry;
}

export function appendDecisionEventSafe(
  ledgerPath: string,
  input: ResearchDecisionInput,
  options?: {
    now?: Date;
    executionLedgerPath?: string;
    sourceRunId?: string | null;
  }
): ResearchDecisionEntry | null {
  try {
    return appendDecisionEvent(ledgerPath, input, options);
  } catch (err) {
    console.warn(`[OASIOS] Failed to append research decision (${input.action}): ${(err as Error).message}`);
    return null;
  }
}

export function readDecisionEvents(ledgerPath: string): {
  head: string | null;
  entries: number;
  decisions: ResearchDecisionEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) {
    return { head: null, entries: 0, decisions: [] };
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Decision ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayDecisionLedger(fs.readFileSync(ledgerPath, "utf8"));
  return {
    head: state.head,
    entries: state.entries,
    decisions: state.decisions,
  };
}

export function verifyDecisionLedger(ledgerPath: string): {
  valid: true;
  head: string | null;
  entries: number;
  decisions: number;
} {
  const state = readDecisionEvents(ledgerPath);
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    decisions: state.decisions.length,
  };
}

export function summarizeDecisionLedger(ledgerPath: string): DecisionLedgerSummary {
  const state = readDecisionEvents(ledgerPath);
  const byOutcome: Record<DecisionOutcome, number> = {
    auto_approved: 0,
    blocked: 0,
    escalated: 0,
    halted: 0,
  };
  const byExceptionCategory: Record<string, number> = {};
  const openGovernanceExceptions: ResearchDecisionEntry[] = [];

  for (const d of state.decisions) {
    byOutcome[d.outcome] += 1;
    if (d.exception_category) {
      byExceptionCategory[d.exception_category] =
        (byExceptionCategory[d.exception_category] ?? 0) + 1;
    }
    if (d.outcome === "blocked" || d.outcome === "escalated" || d.outcome === "halted") {
      openGovernanceExceptions.push(d);
    }
  }

  return {
    total: state.entries,
    head: state.head,
    by_outcome: byOutcome,
    by_exception_category: byExceptionCategory,
    open_governance_exceptions: openGovernanceExceptions.slice(-25).reverse(),
    latest_entry: state.decisions.at(-1) ?? null,
  };
}
