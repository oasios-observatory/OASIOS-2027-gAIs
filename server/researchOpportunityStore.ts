import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { isStrictIsoUtcInstant } from "./researchMandate.ts";

export const RESEARCH_OPPORTUNITY_SCHEMA_VERSION = "oasios-research-opportunity-v1";
export const DEFAULT_OPPORTUNITY_SCHEMA_PATH =
  "config/schemas/research_opportunity_v1.schema.json";
export const DEFAULT_OPPORTUNITY_LEDGER_PATH = "data/dvl/opportunities.jsonl";

export type OpportunityFamily =
  | "forecast_error_audit"
  | "evidence_coverage_gap"
  | "custom";

export type OpportunitySourceRefKind =
  | "weekly_snapshot"
  | "score_report"
  | "execution_summary"
  | "decision_ledger"
  | "other";

export type OpportunityStatus =
  | "open"
  | "queued"
  | "initiated"
  | "deferred"
  | "closed"
  | "rejected";

export interface OpportunitySourceRef {
  kind: OpportunitySourceRefKind;
  ref: string;
  sha256: string;
}

export interface OpportunityPriority {
  score: number;
  severity: number;
  persistence_weeks: number;
  evidence_completeness: number;
}

export interface ResearchOpportunityInput {
  opportunity_id?: string;
  trigger_key: string;
  family: OpportunityFamily;
  detected_at?: string;
  source_refs: OpportunitySourceRef[];
  gap_summary: string;
  priority: OpportunityPriority;
  status: OpportunityStatus;
  reason?: string | null;
  linked_study_id?: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
}

export interface ResearchOpportunityEntry {
  schema_version: typeof RESEARCH_OPPORTUNITY_SCHEMA_VERSION;
  opportunity_id: string;
  trigger_key: string;
  family: OpportunityFamily;
  detected_at: string;
  source_refs: OpportunitySourceRef[];
  gap_summary: string;
  priority: OpportunityPriority;
  status: OpportunityStatus;
  reason?: string | null;
  linked_study_id?: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
  previous_sha256: string | null;
  sha256: string;
}

const VALID_FAMILIES: readonly OpportunityFamily[] = [
  "forecast_error_audit",
  "evidence_coverage_gap",
  "custom",
];

const VALID_SOURCE_REF_KINDS: readonly OpportunitySourceRefKind[] = [
  "weekly_snapshot",
  "score_report",
  "execution_summary",
  "decision_ledger",
  "other",
];

const VALID_STATUSES: readonly OpportunityStatus[] = [
  "open",
  "queued",
  "initiated",
  "deferred",
  "closed",
  "rejected",
];

const ACTIVE_OPPORTUNITY_STATUSES = new Set<OpportunityStatus>([
  "open",
  "queued",
  "initiated",
]);

const ID_RE = /^[a-z0-9][a-z0-9._:-]{2,95}$/;
const MANDATE_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

let cachedValidator: ReturnType<Ajv["compile"]> | null = null;
let cachedSchemaPath: string | null = null;

function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function getSchemaValidator(schemaPath = DEFAULT_OPPORTUNITY_SCHEMA_PATH) {
  const resolved = path.resolve(process.cwd(), schemaPath);
  if (cachedValidator && cachedSchemaPath === resolved) {
    return cachedValidator;
  }
  const schema = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, unknown>;
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(schema);
  cachedValidator = validate;
  cachedSchemaPath = resolved;
  return validate;
}

export function validateOpportunityStructure(
  raw: unknown,
  schemaPath = DEFAULT_OPPORTUNITY_SCHEMA_PATH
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
    if (!isStrictIsoUtcInstant(rec.detected_at)) {
      errors.push("detected_at must be a strict ISO-8601 UTC timestamp.");
    }
  }
  return { ok: errors.length === 0, errors };
}

function normalizeSourceRefs(raw: unknown): OpportunitySourceRef[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("source_refs must be a non-empty array.");
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`source_refs[${idx}] must be an object.`);
    }
    const r = item as Record<string, unknown>;
    if (
      typeof r.kind !== "string" ||
      !(VALID_SOURCE_REF_KINDS as readonly string[]).includes(r.kind)
    ) {
      throw new Error(`source_refs[${idx}].kind is invalid: ${String(r.kind)}.`);
    }
    if (typeof r.ref !== "string" || !r.ref.trim() || r.ref.trim().length > 240) {
      throw new Error(`source_refs[${idx}].ref must be a non-empty string (<= 240 chars).`);
    }
    if (typeof r.sha256 !== "string" || !SHA256_RE.test(r.sha256)) {
      throw new Error(`source_refs[${idx}].sha256 must be a 64-character lowercase hex digest.`);
    }
    return {
      kind: r.kind as OpportunitySourceRefKind,
      ref: r.ref.trim(),
      sha256: r.sha256,
    };
  });
}

function normalizePriority(raw: unknown): OpportunityPriority {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("priority must be an object.");
  }
  const p = raw as Record<string, unknown>;
  const reqUnit = (key: "score" | "severity" | "evidence_completeness"): number => {
    const val = p[key];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 1) {
      throw new Error(`priority.${key} must be a finite number in [0, 1].`);
    }
    return val;
  };
  const persistence = p.persistence_weeks;
  if (typeof persistence !== "number" || !Number.isInteger(persistence) || persistence < 1) {
    throw new Error("priority.persistence_weeks must be an integer >= 1.");
  }
  return {
    score: reqUnit("score"),
    severity: reqUnit("severity"),
    persistence_weeks: persistence,
    evidence_completeness: reqUnit("evidence_completeness"),
  };
}

function generateOpportunityId(family: OpportunityFamily, triggerKey: string): string {
  const hash = crypto.createHash("sha256").update(`${family}:${triggerKey}`).digest("hex").slice(0, 16);
  const slug = family.replace(/_/g, "-");
  return `opp:${slug}:${hash}`;
}

function normalizeOpportunityBody(
  raw: Record<string, unknown>,
  detectedAt: string,
  previousSha256: string | null
): Omit<ResearchOpportunityEntry, "sha256"> {
  if (
    typeof raw.family !== "string" ||
    !(VALID_FAMILIES as readonly string[]).includes(raw.family)
  ) {
    throw new Error(`Invalid opportunity family: ${String(raw.family)}.`);
  }
  if (typeof raw.trigger_key !== "string" || raw.trigger_key.trim().length < 3 || raw.trigger_key.trim().length > 160) {
    throw new Error("trigger_key must be a string between 3 and 160 characters.");
  }
  const triggerKey = raw.trigger_key.trim();
  const opportunityId =
    typeof raw.opportunity_id === "string" && raw.opportunity_id.trim()
      ? raw.opportunity_id.trim()
      : generateOpportunityId(raw.family as OpportunityFamily, triggerKey);
  if (!ID_RE.test(opportunityId)) {
    throw new Error(`Invalid opportunity_id format: ${opportunityId}.`);
  }
  if (!isStrictIsoUtcInstant(detectedAt)) {
    throw new Error("detected_at must be a strict ISO-8601 UTC timestamp.");
  }
  if (typeof raw.gap_summary !== "string" || !raw.gap_summary.trim() || raw.gap_summary.trim().length > 600) {
    throw new Error("gap_summary must be a non-empty string (<= 600 chars).");
  }
  if (
    typeof raw.status !== "string" ||
    !(VALID_STATUSES as readonly string[]).includes(raw.status)
  ) {
    throw new Error(`Invalid opportunity status: ${String(raw.status)}.`);
  }
  if (typeof raw.mandate_id !== "string" || !MANDATE_ID_RE.test(raw.mandate_id)) {
    throw new Error("mandate_id must match ^[a-z0-9][a-z0-9._-]{2,63}$.");
  }
  if (
    typeof raw.mandate_version !== "number" ||
    !Number.isInteger(raw.mandate_version) ||
    raw.mandate_version < 1
  ) {
    throw new Error("mandate_version must be an integer >= 1.");
  }
  if (typeof raw.mandate_sha256 !== "string" || !SHA256_RE.test(raw.mandate_sha256)) {
    throw new Error("mandate_sha256 must be a 64-character lowercase hex digest.");
  }

  const body: Omit<ResearchOpportunityEntry, "sha256"> = {
    schema_version: RESEARCH_OPPORTUNITY_SCHEMA_VERSION,
    opportunity_id: opportunityId,
    trigger_key: triggerKey,
    family: raw.family as OpportunityFamily,
    detected_at: detectedAt,
    source_refs: normalizeSourceRefs(raw.source_refs),
    gap_summary: raw.gap_summary.trim(),
    priority: normalizePriority(raw.priority),
    status: raw.status as OpportunityStatus,
    mandate_id: raw.mandate_id,
    mandate_version: raw.mandate_version,
    mandate_sha256: raw.mandate_sha256,
    previous_sha256: previousSha256,
  };

  if (raw.reason !== undefined) {
    if (raw.reason !== null && (typeof raw.reason !== "string" || raw.reason.length > 600)) {
      throw new Error("reason must be a string (<= 600 chars) or null.");
    }
    body.reason = raw.reason;
  }

  if (raw.linked_study_id !== undefined) {
    if (
      raw.linked_study_id !== null &&
      (typeof raw.linked_study_id !== "string" || !ID_RE.test(raw.linked_study_id))
    ) {
      throw new Error("linked_study_id must match the study ID pattern or be null.");
    }
    body.linked_study_id = raw.linked_study_id;
  }

  return body;
}

function replayOpportunityLedger(text: string): {
  head: string | null;
  latest: string | null;
  entries: number;
  opportunities: ResearchOpportunityEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const opportunities: ResearchOpportunityEntry[] = [];

  if (!text.trim()) {
    return { head, latest, entries, opportunities };
  }

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      throw new Error(`Opportunity ledger line ${i + 1}: invalid JSON.`, { cause: err });
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Opportunity ledger line ${i + 1}: entry must be an object.`);
    }
    const raw = parsed as Record<string, unknown>;
    if (raw.schema_version !== RESEARCH_OPPORTUNITY_SCHEMA_VERSION) {
      throw new Error(
        `Opportunity ledger line ${i + 1}: unsupported schema_version ${String(raw.schema_version)}.`
      );
    }
    if (!isStrictIsoUtcInstant(raw.detected_at)) {
      throw new Error(`Opportunity ledger line ${i + 1}: detected_at must be a strict ISO-8601 UTC timestamp.`);
    }
    if (latest && raw.detected_at < latest) {
      throw new Error(`Opportunity ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const prev =
      raw.previous_sha256 === undefined || raw.previous_sha256 === null
        ? null
        : typeof raw.previous_sha256 === "string"
          ? raw.previous_sha256
          : "__invalid__";
    if (prev !== head) {
      throw new Error(`Opportunity ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const body = normalizeOpportunityBody(raw, raw.detected_at, prev);
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Opportunity ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    const entry: ResearchOpportunityEntry = { ...body, sha256: expectedSha };
    opportunities.push(entry);
    head = expectedSha;
    latest = raw.detected_at;
    entries += 1;
  }

  return { head, latest, entries, opportunities };
}

function withOpportunityLedgerLock<T>(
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
        throw new Error("Opportunity ledger must be a regular file without symlinks or hard links.");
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

export function getLatestOpportunitiesFromEntries(
  entries: readonly ResearchOpportunityEntry[]
): ResearchOpportunityEntry[] {
  const byId = new Map<string, ResearchOpportunityEntry>();
  for (const entry of entries) {
    byId.set(entry.opportunity_id, entry);
  }
  return Array.from(byId.values());
}

export function getActiveOpportunitiesFromEntries(
  entries: readonly ResearchOpportunityEntry[]
): ResearchOpportunityEntry[] {
  return getLatestOpportunitiesFromEntries(entries).filter((entry) =>
    ACTIVE_OPPORTUNITY_STATUSES.has(entry.status)
  );
}

export function opportunityDedupKey(family: OpportunityFamily, triggerKey: string): string {
  return `${family}\u0000${triggerKey}`;
}

export function appendOpportunity(
  ledgerPath: string,
  input: ResearchOpportunityInput,
  options?: { now?: Date }
): ResearchOpportunityEntry {
  const detectedAt = input.detected_at ?? (options?.now ?? new Date()).toISOString();
  if (!isStrictIsoUtcInstant(detectedAt)) {
    throw new Error("detected_at must be a strict ISO-8601 UTC timestamp.");
  }
  return withOpportunityLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayOpportunityLedger(text);
    if (state.latest && detectedAt < state.latest) {
      throw new Error("Opportunity ledger timestamp moved backwards.");
    }
    const body = normalizeOpportunityBody(
      input as unknown as Record<string, unknown>,
      detectedAt,
      state.head
    );
    const nextEntry: ResearchOpportunityEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    replayOpportunityLedger(text + canonicalJson(nextEntry) + "\n");
    const fd = fs.openSync(target, exists ? "a" : "ax", 0o600);
    try {
      fs.writeFileSync(fd, canonicalJson(nextEntry) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return nextEntry;
  });
}

export function appendOpportunityIfNew(
  ledgerPath: string,
  input: ResearchOpportunityInput,
  options?: { now?: Date }
): { entry: ResearchOpportunityEntry; created: boolean } {
  const detectedAt = input.detected_at ?? (options?.now ?? new Date()).toISOString();
  if (!isStrictIsoUtcInstant(detectedAt)) {
    throw new Error("detected_at must be a strict ISO-8601 UTC timestamp.");
  }
  return withOpportunityLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayOpportunityLedger(text);
    const targetKey = opportunityDedupKey(input.family, input.trigger_key.trim());
    const existingActive = getActiveOpportunitiesFromEntries(state.opportunities).find(
      (item) => opportunityDedupKey(item.family, item.trigger_key) === targetKey
    );
    if (existingActive) {
      return { entry: existingActive, created: false };
    }
    if (state.latest && detectedAt < state.latest) {
      throw new Error("Opportunity ledger timestamp moved backwards.");
    }
    const body = normalizeOpportunityBody(
      input as unknown as Record<string, unknown>,
      detectedAt,
      state.head
    );
    const nextEntry: ResearchOpportunityEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    replayOpportunityLedger(text + canonicalJson(nextEntry) + "\n");
    const fd = fs.openSync(target, exists ? "a" : "ax", 0o600);
    try {
      fs.writeFileSync(fd, canonicalJson(nextEntry) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return { entry: nextEntry, created: true };
  });
}

export function readOpportunityLedger(ledgerPath: string): {
  head: string | null;
  entries: number;
  opportunities: ResearchOpportunityEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) {
    return { head: null, entries: 0, opportunities: [] };
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Opportunity ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayOpportunityLedger(fs.readFileSync(ledgerPath, "utf8"));
  return {
    head: state.head,
    entries: state.entries,
    opportunities: state.opportunities,
  };
}

export function verifyOpportunityLedger(ledgerPath: string): {
  valid: true;
  head: string | null;
  entries: number;
  active_count: number;
} {
  const state = readOpportunityLedger(ledgerPath);
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    active_count: getActiveOpportunitiesFromEntries(state.opportunities).length,
  };
}

export function getLatestOpportunitiesById(ledgerPath: string): ResearchOpportunityEntry[] {
  return getLatestOpportunitiesFromEntries(readOpportunityLedger(ledgerPath).opportunities);
}
