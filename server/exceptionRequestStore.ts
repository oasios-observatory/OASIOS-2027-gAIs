import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import type { EpistemicEvidenceRef, EpistemicEvidenceRefKind } from "./epistemicInvestigationStore.ts";
import { isStrictIsoUtcInstant } from "./researchMandate.ts";

export const EXCEPTION_REQUEST_SCHEMA_VERSION = "oasios-exception-request-v1";
export const DEFAULT_EXCEPTION_SCHEMA_PATH =
  "config/schemas/exception_request_v1.schema.json";
export const DEFAULT_EXCEPTION_LEDGER_PATH = "data/dvl/exception_requests.jsonl";

export type ExceptionRequestCategory =
  | "unresolved_contradiction"
  | "material_model_divergence"
  | "insufficient_high_stakes_evidence"
  | "mandate_boundary";

export type ExceptionSeverity = "low" | "medium" | "high" | "critical";

export type ExceptionRequestStatus =
  | "open"
  | "approved_override"
  | "confirmed_defer"
  | "rejected"
  | "resolved";

export interface ExceptionOption {
  option_id: string;
  label: string;
  tradeoff: string;
}

export interface ExceptionRequestInput {
  exception_id?: string;
  investigation_id: string;
  category: ExceptionRequestCategory;
  severity: ExceptionSeverity;
  summary: string;
  evidence_refs: EpistemicEvidenceRef[];
  options: ExceptionOption[];
  status: ExceptionRequestStatus;
  created_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
}

export interface ExceptionRequestEntry {
  schema_version: typeof EXCEPTION_REQUEST_SCHEMA_VERSION;
  exception_id: string;
  investigation_id: string;
  category: ExceptionRequestCategory;
  severity: ExceptionSeverity;
  summary: string;
  evidence_refs: EpistemicEvidenceRef[];
  options: ExceptionOption[];
  status: ExceptionRequestStatus;
  created_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
  previous_sha256: string | null;
  sha256: string;
}

const VALID_CATS = new Set<string>([
  "unresolved_contradiction",
  "material_model_divergence",
  "insufficient_high_stakes_evidence",
  "mandate_boundary",
]);
const VALID_SEV = new Set<string>(["low", "medium", "high", "critical"]);
const VALID_STATUS = new Set<string>([
  "open",
  "approved_override",
  "confirmed_defer",
  "rejected",
  "resolved",
]);
const VALID_REF_KINDS = new Set<string>([
  "weekly_snapshot",
  "score_report",
  "study",
  "opportunity",
  "signal",
  "other",
]);

const ID_RE = /^[a-z0-9][a-z0-9._:-]{2,95}$/;
const MANDATE_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

let cachedValidator: ReturnType<Ajv["compile"]> | null = null;
let cachedSchemaPath: string | null = null;

function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function getSchemaValidator(schemaPath = DEFAULT_EXCEPTION_SCHEMA_PATH) {
  const resolved = path.resolve(process.cwd(), schemaPath);
  if (cachedValidator && cachedSchemaPath === resolved) return cachedValidator;
  const schema = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, unknown>;
  const ajv = new Ajv({ allErrors: true });
  cachedValidator = ajv.compile(schema);
  cachedSchemaPath = resolved;
  return cachedValidator;
}

export function validateExceptionRequestStructure(
  raw: unknown,
  schemaPath = DEFAULT_EXCEPTION_SCHEMA_PATH
): { ok: boolean; errors: string[] } {
  const validate = getSchemaValidator(schemaPath);
  const errors: string[] = [];
  if (!validate(raw)) {
    for (const err of validate.errors ?? []) {
      errors.push(`${err.instancePath || "/"} ${err.message ?? "invalid"}`);
    }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    if (!isStrictIsoUtcInstant(rec.created_at)) {
      errors.push("created_at must be a strict ISO-8601 UTC timestamp.");
    }
    if (rec.resolved_at !== null && !isStrictIsoUtcInstant(rec.resolved_at)) {
      errors.push("resolved_at must be a strict ISO-8601 UTC timestamp or null.");
    }
    if (rec.status === "open" && rec.resolved_at !== null) {
      errors.push('status "open" requires resolved_at === null.');
    }
    if (rec.status !== "open") {
      if (rec.resolved_at === null) {
        errors.push(`terminal status "${String(rec.status)}" requires non-null resolved_at.`);
      }
      if (typeof rec.resolution_note !== "string" || !rec.resolution_note.trim()) {
        errors.push(`terminal status "${String(rec.status)}" requires non-empty resolution_note.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function generateExceptionId(investigationId: string, category: ExceptionRequestCategory): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${investigationId}:${category}`)
    .digest("hex")
    .slice(0, 16);
  return `exc:${hash}`;
}

function normalizeBody(
  raw: Record<string, unknown>,
  previousSha256: string | null
): Omit<ExceptionRequestEntry, "sha256"> {
  if (typeof raw.investigation_id !== "string" || !ID_RE.test(raw.investigation_id)) {
    throw new Error(`Invalid investigation_id: ${String(raw.investigation_id)}.`);
  }
  if (typeof raw.category !== "string" || !VALID_CATS.has(raw.category)) {
    throw new Error(`Invalid exception category: ${String(raw.category)}.`);
  }
  const exceptionId =
    typeof raw.exception_id === "string" && raw.exception_id.trim()
      ? raw.exception_id.trim()
      : generateExceptionId(raw.investigation_id, raw.category as ExceptionRequestCategory);
  if (!ID_RE.test(exceptionId)) {
    throw new Error(`Invalid exception_id: ${exceptionId}.`);
  }
  if (typeof raw.severity !== "string" || !VALID_SEV.has(raw.severity)) {
    throw new Error(`Invalid exception severity: ${String(raw.severity)}.`);
  }
  if (typeof raw.summary !== "string" || !raw.summary.trim() || raw.summary.trim().length > 600) {
    throw new Error("summary must be 1..600 characters.");
  }
  if (typeof raw.status !== "string" || !VALID_STATUS.has(raw.status)) {
    throw new Error(`Invalid exception status: ${String(raw.status)}.`);
  }
  if (!isStrictIsoUtcInstant(raw.created_at)) {
    throw new Error("created_at must be a strict ISO-8601 UTC timestamp.");
  }
  if (raw.resolved_at !== null && !isStrictIsoUtcInstant(raw.resolved_at)) {
    throw new Error("resolved_at must be a strict ISO-8601 UTC timestamp or null.");
  }
  if (raw.status === "open" && raw.resolved_at !== null) {
    throw new Error('status "open" requires resolved_at === null.');
  }
  const resolutionNote =
    raw.resolution_note === null ? null : String(raw.resolution_note ?? "").trim().slice(0, 600);
  if (raw.status !== "open") {
    if (raw.resolved_at === null) {
      throw new Error(`terminal status "${raw.status}" requires non-null resolved_at.`);
    }
    if (!resolutionNote) {
      throw new Error(`terminal status "${raw.status}" requires non-empty resolution_note.`);
    }
  }
  if (!Array.isArray(raw.evidence_refs) || raw.evidence_refs.length === 0) {
    throw new Error("evidence_refs must be a non-empty array.");
  }
  const evidenceRefs: EpistemicEvidenceRef[] = raw.evidence_refs.map((item, idx) => {
    const r = item as Record<string, unknown>;
    if (!r || typeof r !== "object" || typeof r.kind !== "string" || !VALID_REF_KINDS.has(r.kind)) {
      throw new Error(`evidence_refs[${idx}].kind is invalid.`);
    }
    if (typeof r.ref !== "string" || !r.ref.trim() || r.ref.trim().length > 240) {
      throw new Error(`evidence_refs[${idx}].ref is invalid.`);
    }
    if (typeof r.sha256 !== "string" || !SHA256_RE.test(r.sha256)) {
      throw new Error(`evidence_refs[${idx}].sha256 must be 64-char hex.`);
    }
    return {
      kind: r.kind as EpistemicEvidenceRefKind,
      ref: r.ref.trim(),
      sha256: r.sha256,
    };
  });
  if (!Array.isArray(raw.options) || raw.options.length < 2) {
    throw new Error("options must contain at least 2 entries.");
  }
  const options: ExceptionOption[] = raw.options.map((item, idx) => {
    const o = item as Record<string, unknown>;
    if (
      !o ||
      typeof o !== "object" ||
      typeof o.option_id !== "string" ||
      !o.option_id.trim() ||
      typeof o.label !== "string" ||
      !o.label.trim() ||
      typeof o.tradeoff !== "string" ||
      !o.tradeoff.trim()
    ) {
      throw new Error(`options[${idx}] is invalid.`);
    }
    return {
      option_id: o.option_id.trim().slice(0, 64),
      label: o.label.trim().slice(0, 120),
      tradeoff: o.tradeoff.trim().slice(0, 300),
    };
  });

  if (typeof raw.mandate_id !== "string" || !MANDATE_ID_RE.test(raw.mandate_id)) {
    throw new Error("mandate_id is invalid.");
  }
  if (
    typeof raw.mandate_version !== "number" ||
    !Number.isInteger(raw.mandate_version) ||
    raw.mandate_version < 1
  ) {
    throw new Error("mandate_version must be an integer >= 1.");
  }
  if (typeof raw.mandate_sha256 !== "string" || !SHA256_RE.test(raw.mandate_sha256)) {
    throw new Error("mandate_sha256 must be 64-char hex.");
  }

  return {
    schema_version: EXCEPTION_REQUEST_SCHEMA_VERSION,
    exception_id: exceptionId,
    investigation_id: raw.investigation_id,
    category: raw.category as ExceptionRequestCategory,
    severity: raw.severity as ExceptionSeverity,
    summary: raw.summary.trim(),
    evidence_refs: evidenceRefs,
    options,
    status: raw.status as ExceptionRequestStatus,
    created_at: raw.created_at,
    resolved_at: raw.resolved_at,
    resolution_note: resolutionNote,
    mandate_id: raw.mandate_id,
    mandate_version: raw.mandate_version,
    mandate_sha256: raw.mandate_sha256,
    previous_sha256: previousSha256,
  };
}

function replayLedger(text: string): {
  head: string | null;
  latest: string | null;
  entries: number;
  requests: ExceptionRequestEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const requests: ExceptionRequestEntry[] = [];
  if (!text.trim()) return { head, latest, entries, requests };

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const raw = JSON.parse(line) as Record<string, unknown>;
    if (raw.schema_version !== EXCEPTION_REQUEST_SCHEMA_VERSION) {
      throw new Error(`Exception ledger line ${i + 1}: unsupported schema_version.`);
    }
    const prev = raw.previous_sha256 === null ? null : String(raw.previous_sha256 ?? "__invalid__");
    if (prev !== head) {
      throw new Error(`Exception ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const body = normalizeBody(raw, prev);
    const instant = body.resolved_at ?? body.created_at;
    if (latest && instant < latest) {
      throw new Error(`Exception ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Exception ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    requests.push({ ...body, sha256: expectedSha });
    head = expectedSha;
    latest = instant;
    entries += 1;
  }
  return { head, latest, entries, requests };
}

function withLedgerLock<T>(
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
        throw new Error("Exception ledger must be a regular file without symlinks or hard links.");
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

export function appendExceptionRequest(
  ledgerPath: string,
  input: ExceptionRequestInput
): ExceptionRequestEntry {
  return withLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayLedger(text);
    const body = normalizeBody(input as unknown as Record<string, unknown>, state.head);
    const instant = body.resolved_at ?? body.created_at;
    if (state.latest && instant < state.latest) {
      throw new Error("Exception ledger timestamp moved backwards.");
    }
    const next: ExceptionRequestEntry = { ...body, sha256: fingerprint(body) };
    replayLedger(text + canonicalJson(next) + "\n");
    const fd = fs.openSync(target, exists ? "a" : "ax", 0o600);
    try {
      fs.writeFileSync(fd, canonicalJson(next) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return next;
  });
}

export function readExceptionLedger(ledgerPath: string): {
  head: string | null;
  entries: number;
  requests: ExceptionRequestEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) return { head: null, entries: 0, requests: [] };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Exception ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayLedger(fs.readFileSync(ledgerPath, "utf8"));
  return { head: state.head, entries: state.entries, requests: state.requests };
}

export function getLatestExceptionsFromEntries(
  entries: readonly ExceptionRequestEntry[]
): ExceptionRequestEntry[] {
  const byId = new Map<string, ExceptionRequestEntry>();
  for (const e of entries) byId.set(e.exception_id, e);
  return Array.from(byId.values());
}

export function verifyExceptionLedger(ledgerPath: string): {
  valid: true;
  head: string | null;
  entries: number;
  open_count: number;
} {
  const state = readExceptionLedger(ledgerPath);
  const openCount = getLatestExceptionsFromEntries(state.requests).filter(
    (e) => e.status === "open"
  ).length;
  return { valid: true, head: state.head, entries: state.entries, open_count: openCount };
}
