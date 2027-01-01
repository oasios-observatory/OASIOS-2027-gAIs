import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { isStrictIsoUtcInstant } from "./researchMandate.ts";
import type { OpportunityFamily } from "./researchOpportunityStore.ts";

export const RESEARCH_STUDY_SCHEMA_VERSION = "oasios-research-study-v1";
export const DEFAULT_STUDY_SCHEMA_PATH = "config/schemas/research_study_v1.schema.json";
export const DEFAULT_STUDY_LEDGER_PATH = "data/dvl/studies.jsonl";

export type StudyStatus =
  | "planned"
  | "running"
  | "continuing"
  | "closed_conclusive"
  | "closed_inconclusive"
  | "halted";

export type StudyArtifactRefKind =
  | "audit_report"
  | "coverage_report"
  | "score_report"
  | "briefing"
  | "decision_ref";

export interface StudyArtifactRef {
  kind: StudyArtifactRefKind;
  path: string;
  sha256: string;
}

export interface ResearchStudyInput {
  study_id?: string;
  opportunity_id: string;
  family: OpportunityFamily;
  protocol_id: string;
  selected_method: string;
  ontology_version: "1.0" | "2.0";
  status: StudyStatus;
  started_at: string;
  closed_at: string | null;
  cycle_budget: number;
  cycles_used: number;
  artifact_refs: StudyArtifactRef[];
  closure_reason: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
}

export interface ResearchStudyEntry {
  schema_version: typeof RESEARCH_STUDY_SCHEMA_VERSION;
  study_id: string;
  opportunity_id: string;
  family: OpportunityFamily;
  protocol_id: string;
  selected_method: string;
  ontology_version: "1.0" | "2.0";
  status: StudyStatus;
  started_at: string;
  closed_at: string | null;
  cycle_budget: number;
  cycles_used: number;
  artifact_refs: StudyArtifactRef[];
  closure_reason: string | null;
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

const VALID_STATUSES: readonly StudyStatus[] = [
  "planned",
  "running",
  "continuing",
  "closed_conclusive",
  "closed_inconclusive",
  "halted",
];

const CLOSED_STATUSES = new Set<StudyStatus>([
  "closed_conclusive",
  "closed_inconclusive",
  "halted",
]);

const ACTIVE_STATUSES = new Set<StudyStatus>(["planned", "running", "continuing"]);

const VALID_ARTIFACT_KINDS: readonly StudyArtifactRefKind[] = [
  "audit_report",
  "coverage_report",
  "score_report",
  "briefing",
  "decision_ref",
];

const ID_RE = /^[a-z0-9][a-z0-9._:-]{2,95}$/;
const MANDATE_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

let cachedValidator: ReturnType<Ajv["compile"]> | null = null;
let cachedSchemaPath: string | null = null;

function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function getSchemaValidator(schemaPath = DEFAULT_STUDY_SCHEMA_PATH) {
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

export function validateStudyStructure(
  raw: unknown,
  schemaPath = DEFAULT_STUDY_SCHEMA_PATH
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
    if (!isStrictIsoUtcInstant(rec.started_at)) {
      errors.push("started_at must be a strict ISO-8601 UTC timestamp.");
    }
    if (rec.closed_at !== null && !isStrictIsoUtcInstant(rec.closed_at)) {
      errors.push("closed_at must be a strict ISO-8601 UTC timestamp or null.");
    }
    if (
      isStrictIsoUtcInstant(rec.started_at) &&
      isStrictIsoUtcInstant(rec.closed_at) &&
      rec.closed_at < rec.started_at
    ) {
      errors.push("closed_at must be greater than or equal to started_at.");
    }
    if (typeof rec.status === "string" && CLOSED_STATUSES.has(rec.status as StudyStatus)) {
      if (rec.closed_at === null) {
        errors.push(`status "${rec.status}" requires non-null closed_at.`);
      }
      if (typeof rec.closure_reason !== "string" || !rec.closure_reason.trim()) {
        errors.push(`status "${rec.status}" requires a non-empty closure_reason.`);
      }
    } else if (typeof rec.status === "string" && ACTIVE_STATUSES.has(rec.status as StudyStatus)) {
      if (rec.closed_at !== null) {
        errors.push(`open status "${rec.status}" requires closed_at === null.`);
      }
    }
    if (
      typeof rec.cycles_used === "number" &&
      typeof rec.cycle_budget === "number" &&
      rec.cycles_used > rec.cycle_budget
    ) {
      errors.push("cycles_used must be less than or equal to cycle_budget.");
    }
  }
  return { ok: errors.length === 0, errors };
}

function normalizeArtifactRefs(raw: unknown): StudyArtifactRef[] {
  if (!Array.isArray(raw)) {
    throw new Error("artifact_refs must be an array.");
  }
  return raw.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`artifact_refs[${idx}] must be an object.`);
    }
    const r = item as Record<string, unknown>;
    if (
      typeof r.kind !== "string" ||
      !(VALID_ARTIFACT_KINDS as readonly string[]).includes(r.kind)
    ) {
      throw new Error(`artifact_refs[${idx}].kind is invalid: ${String(r.kind)}.`);
    }
    if (typeof r.path !== "string" || !r.path.trim() || r.path.trim().length > 240) {
      throw new Error(`artifact_refs[${idx}].path must be a non-empty string (<= 240 chars).`);
    }
    if (typeof r.sha256 !== "string" || !SHA256_RE.test(r.sha256)) {
      throw new Error(`artifact_refs[${idx}].sha256 must be a 64-character lowercase hex digest.`);
    }
    return {
      kind: r.kind as StudyArtifactRefKind,
      path: r.path.trim(),
      sha256: r.sha256,
    };
  });
}

function generateStudyId(family: OpportunityFamily, opportunityId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${family}:${opportunityId}`)
    .digest("hex")
    .slice(0, 16);
  const slug = family.replace(/_/g, "-");
  return `study:${slug}:${hash}`;
}

function normalizeStudyBody(
  raw: Record<string, unknown>,
  previousSha256: string | null
): Omit<ResearchStudyEntry, "sha256"> {
  if (
    typeof raw.family !== "string" ||
    !(VALID_FAMILIES as readonly string[]).includes(raw.family)
  ) {
    throw new Error(`Invalid study family: ${String(raw.family)}.`);
  }
  if (typeof raw.opportunity_id !== "string" || !ID_RE.test(raw.opportunity_id)) {
    throw new Error(`Invalid opportunity_id format: ${String(raw.opportunity_id)}.`);
  }
  const studyId =
    typeof raw.study_id === "string" && raw.study_id.trim()
      ? raw.study_id.trim()
      : generateStudyId(raw.family as OpportunityFamily, raw.opportunity_id);
  if (!ID_RE.test(studyId)) {
    throw new Error(`Invalid study_id format: ${studyId}.`);
  }
  if (typeof raw.protocol_id !== "string" || !raw.protocol_id.trim() || raw.protocol_id.trim().length > 64) {
    throw new Error("protocol_id must be a non-empty string (<= 64 chars).");
  }
  if (
    typeof raw.selected_method !== "string" ||
    !raw.selected_method.trim() ||
    raw.selected_method.trim().length > 64
  ) {
    throw new Error("selected_method must be a non-empty string (<= 64 chars).");
  }
  if (raw.ontology_version !== "1.0" && raw.ontology_version !== "2.0") {
    throw new Error(`Invalid ontology_version: ${String(raw.ontology_version)}.`);
  }
  if (
    typeof raw.status !== "string" ||
    !(VALID_STATUSES as readonly string[]).includes(raw.status)
  ) {
    throw new Error(`Invalid study status: ${String(raw.status)}.`);
  }
  if (!isStrictIsoUtcInstant(raw.started_at)) {
    throw new Error("started_at must be a strict ISO-8601 UTC timestamp.");
  }
  if (raw.closed_at !== null && !isStrictIsoUtcInstant(raw.closed_at)) {
    throw new Error("closed_at must be a strict ISO-8601 UTC timestamp or null.");
  }
  if (raw.closed_at !== null && raw.closed_at < raw.started_at) {
    throw new Error("closed_at must be greater than or equal to started_at.");
  }

  const status = raw.status as StudyStatus;
  if (raw.closure_reason !== null && (typeof raw.closure_reason !== "string" || raw.closure_reason.length > 600)) {
    throw new Error("closure_reason must be a string (<= 600 chars) or null.");
  }
  if (CLOSED_STATUSES.has(status)) {
    if (raw.closed_at === null) {
      throw new Error(`status "${status}" requires non-null closed_at.`);
    }
    if (!raw.closure_reason || !raw.closure_reason.trim()) {
      throw new Error(`status "${status}" requires a non-empty closure_reason.`);
    }
  } else if (raw.closed_at !== null) {
    throw new Error(`open status "${status}" requires closed_at === null.`);
  }

  if (
    typeof raw.cycle_budget !== "number" ||
    !Number.isInteger(raw.cycle_budget) ||
    raw.cycle_budget < 1 ||
    raw.cycle_budget > 52
  ) {
    throw new Error("cycle_budget must be an integer between 1 and 52.");
  }
  if (
    typeof raw.cycles_used !== "number" ||
    !Number.isInteger(raw.cycles_used) ||
    raw.cycles_used < 0
  ) {
    throw new Error("cycles_used must be a non-negative integer.");
  }
  if (raw.cycles_used > raw.cycle_budget) {
    throw new Error("cycles_used must be less than or equal to cycle_budget.");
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

  return {
    schema_version: RESEARCH_STUDY_SCHEMA_VERSION,
    study_id: studyId,
    opportunity_id: raw.opportunity_id,
    family: raw.family as OpportunityFamily,
    protocol_id: raw.protocol_id.trim(),
    selected_method: raw.selected_method.trim(),
    ontology_version: raw.ontology_version,
    status,
    started_at: raw.started_at,
    closed_at: raw.closed_at,
    cycle_budget: raw.cycle_budget,
    cycles_used: raw.cycles_used,
    artifact_refs: normalizeArtifactRefs(raw.artifact_refs),
    closure_reason: raw.closure_reason === null ? null : raw.closure_reason.trim(),
    mandate_id: raw.mandate_id,
    mandate_version: raw.mandate_version,
    mandate_sha256: raw.mandate_sha256,
    previous_sha256: previousSha256,
  };
}

function entryEventInstant(entry: Pick<ResearchStudyEntry, "started_at" | "closed_at">): string {
  return entry.closed_at ?? entry.started_at;
}

function replayStudyLedger(text: string): {
  head: string | null;
  latest: string | null;
  entries: number;
  studies: ResearchStudyEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const studies: ResearchStudyEntry[] = [];

  if (!text.trim()) {
    return { head, latest, entries, studies };
  }

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      throw new Error(`Study ledger line ${i + 1}: invalid JSON.`, { cause: err });
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Study ledger line ${i + 1}: entry must be an object.`);
    }
    const raw = parsed as Record<string, unknown>;
    if (raw.schema_version !== RESEARCH_STUDY_SCHEMA_VERSION) {
      throw new Error(
        `Study ledger line ${i + 1}: unsupported schema_version ${String(raw.schema_version)}.`
      );
    }
    const prev =
      raw.previous_sha256 === undefined || raw.previous_sha256 === null
        ? null
        : typeof raw.previous_sha256 === "string"
          ? raw.previous_sha256
          : "__invalid__";
    if (prev !== head) {
      throw new Error(`Study ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const body = normalizeStudyBody(raw, prev);
    const instant = entryEventInstant(body);
    if (latest && instant < latest) {
      throw new Error(`Study ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Study ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    const entry: ResearchStudyEntry = { ...body, sha256: expectedSha };
    studies.push(entry);
    head = expectedSha;
    latest = instant;
    entries += 1;
  }

  return { head, latest, entries, studies };
}

function withStudyLedgerLock<T>(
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
        throw new Error("Study ledger must be a regular file without symlinks or hard links.");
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

export function getLatestStudiesFromEntries(
  entries: readonly ResearchStudyEntry[]
): ResearchStudyEntry[] {
  const byId = new Map<string, ResearchStudyEntry>();
  for (const entry of entries) {
    byId.set(entry.study_id, entry);
  }
  return Array.from(byId.values());
}

export function getActiveStudiesFromEntries(
  entries: readonly ResearchStudyEntry[]
): ResearchStudyEntry[] {
  return getLatestStudiesFromEntries(entries).filter((entry) =>
    ACTIVE_STATUSES.has(entry.status)
  );
}

export function appendStudyEntry(
  ledgerPath: string,
  input: ResearchStudyInput
): ResearchStudyEntry {
  return withStudyLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayStudyLedger(text);
    const body = normalizeStudyBody(
      input as unknown as Record<string, unknown>,
      state.head
    );
    const instant = entryEventInstant(body);
    if (state.latest && instant < state.latest) {
      throw new Error("Study ledger timestamp moved backwards.");
    }
    const nextEntry: ResearchStudyEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    replayStudyLedger(text + canonicalJson(nextEntry) + "\n");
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

export function readStudyLedger(ledgerPath: string): {
  head: string | null;
  entries: number;
  studies: ResearchStudyEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) {
    return { head: null, entries: 0, studies: [] };
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Study ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayStudyLedger(fs.readFileSync(ledgerPath, "utf8"));
  return {
    head: state.head,
    entries: state.entries,
    studies: state.studies,
  };
}

export function verifyStudyLedger(ledgerPath: string): {
  valid: true;
  head: string | null;
  entries: number;
  active_count: number;
} {
  const state = readStudyLedger(ledgerPath);
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    active_count: getActiveStudiesFromEntries(state.studies).length,
  };
}

export function getLatestStudiesById(ledgerPath: string): ResearchStudyEntry[] {
  return getLatestStudiesFromEntries(readStudyLedger(ledgerPath).studies);
}
