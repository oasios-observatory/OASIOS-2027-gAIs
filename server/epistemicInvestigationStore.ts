import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { isStrictIsoUtcInstant } from "./researchMandate.ts";

export const EPISTEMIC_INVESTIGATION_SCHEMA_VERSION =
  "oasios-epistemic-investigation-v1";
export const DEFAULT_INVESTIGATION_SCHEMA_PATH =
  "config/schemas/epistemic_investigation_v1.schema.json";
export const DEFAULT_INVESTIGATION_LEDGER_PATH = "data/dvl/investigations.jsonl";

export type DisagreementKind =
  | "directional_conflict"
  | "model_disagreement"
  | "evidence_insufficiency";

export type Consequentiality = "ordinary" | "consequential";

export type InvestigationStatus =
  | "open"
  | "resolved_autonomous"
  | "deferred"
  | "escalated_exception";

export type EpistemicEvidenceRefKind =
  | "weekly_snapshot"
  | "score_report"
  | "study"
  | "opportunity"
  | "signal"
  | "other";

export interface EpistemicEvidenceRef {
  kind: EpistemicEvidenceRefKind;
  ref: string;
  sha256: string;
}

export interface CompetingExplanation {
  explanation_id: string;
  label: string;
  support_score: number;
  evidence_summary: string;
}

export interface ModelComparisonSummary {
  models_compared: string[];
  spread: number | null;
  leader_model: string | null;
  consensus: boolean;
}

export type RobustnessRating =
  | "robust"
  | "sensitive"
  | "insufficient_data"
  | "not_applicable";

export type SufficiencyStatus = "sufficient" | "marginal" | "insufficient";

export interface EpistemicInvestigationInput {
  investigation_id?: string;
  disagreement_kind: DisagreementKind;
  subject_key: string;
  consequentiality: Consequentiality;
  status: InvestigationStatus;
  opened_at: string;
  updated_at: string;
  evidence_refs: EpistemicEvidenceRef[];
  competing_explanations: CompetingExplanation[];
  model_comparison: ModelComparisonSummary | null;
  robustness_rating: RobustnessRating;
  sufficiency_status: SufficiencyStatus;
  disposition_reason: string | null;
  linked_exception_id: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
}

export interface EpistemicInvestigationEntry {
  schema_version: typeof EPISTEMIC_INVESTIGATION_SCHEMA_VERSION;
  investigation_id: string;
  disagreement_kind: DisagreementKind;
  subject_key: string;
  consequentiality: Consequentiality;
  status: InvestigationStatus;
  opened_at: string;
  updated_at: string;
  evidence_refs: EpistemicEvidenceRef[];
  competing_explanations: CompetingExplanation[];
  model_comparison: ModelComparisonSummary | null;
  robustness_rating: RobustnessRating;
  sufficiency_status: SufficiencyStatus;
  disposition_reason: string | null;
  linked_exception_id: string | null;
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
  previous_sha256: string | null;
  sha256: string;
}

const VALID_KINDS = new Set<string>([
  "directional_conflict",
  "model_disagreement",
  "evidence_insufficiency",
]);
const VALID_CONSEQ = new Set<string>(["ordinary", "consequential"]);
const VALID_STATUS = new Set<string>([
  "open",
  "resolved_autonomous",
  "deferred",
  "escalated_exception",
]);
const TERMINAL_STATUS = new Set<string>([
  "resolved_autonomous",
  "deferred",
  "escalated_exception",
]);
const VALID_REF_KINDS = new Set<string>([
  "weekly_snapshot",
  "score_report",
  "study",
  "opportunity",
  "signal",
  "other",
]);
const VALID_ROBUST = new Set<string>([
  "robust",
  "sensitive",
  "insufficient_data",
  "not_applicable",
]);
const VALID_SUFF = new Set<string>(["sufficient", "marginal", "insufficient"]);

const ID_RE = /^[a-z0-9][a-z0-9._:-]{2,95}$/;
const MANDATE_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

let cachedValidator: ReturnType<Ajv["compile"]> | null = null;
let cachedSchemaPath: string | null = null;

function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function getSchemaValidator(schemaPath = DEFAULT_INVESTIGATION_SCHEMA_PATH) {
  const resolved = path.resolve(process.cwd(), schemaPath);
  if (cachedValidator && cachedSchemaPath === resolved) return cachedValidator;
  const schema = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, unknown>;
  const ajv = new Ajv({ allErrors: true });
  cachedValidator = ajv.compile(schema);
  cachedSchemaPath = resolved;
  return cachedValidator;
}

export function validateInvestigationStructure(
  raw: unknown,
  schemaPath = DEFAULT_INVESTIGATION_SCHEMA_PATH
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
    if (!isStrictIsoUtcInstant(rec.opened_at)) {
      errors.push("opened_at must be a strict ISO-8601 UTC timestamp.");
    }
    if (!isStrictIsoUtcInstant(rec.updated_at)) {
      errors.push("updated_at must be a strict ISO-8601 UTC timestamp.");
    }
    if (
      isStrictIsoUtcInstant(rec.opened_at) &&
      isStrictIsoUtcInstant(rec.updated_at) &&
      rec.updated_at < rec.opened_at
    ) {
      errors.push("updated_at must be >= opened_at.");
    }
    if (typeof rec.status === "string" && TERMINAL_STATUS.has(rec.status)) {
      if (typeof rec.disposition_reason !== "string" || !rec.disposition_reason.trim()) {
        errors.push(`status "${rec.status}" requires a non-empty disposition_reason.`);
      }
      if (rec.status === "escalated_exception" && !rec.linked_exception_id) {
        errors.push('status "escalated_exception" requires non-null linked_exception_id.');
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function generateInvestigationId(kind: DisagreementKind, subjectKey: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${kind}:${subjectKey}`)
    .digest("hex")
    .slice(0, 16);
  return `inv:${kind.replace(/_/g, "-")}:${hash}`;
}

function normalizeBody(
  raw: Record<string, unknown>,
  previousSha256: string | null
): Omit<EpistemicInvestigationEntry, "sha256"> {
  if (typeof raw.disagreement_kind !== "string" || !VALID_KINDS.has(raw.disagreement_kind)) {
    throw new Error(`Invalid disagreement_kind: ${String(raw.disagreement_kind)}.`);
  }
  if (
    typeof raw.subject_key !== "string" ||
    raw.subject_key.trim().length < 3 ||
    raw.subject_key.trim().length > 160
  ) {
    throw new Error("subject_key must be 3..160 characters.");
  }
  const subjectKey = raw.subject_key.trim();
  const investigationId =
    typeof raw.investigation_id === "string" && raw.investigation_id.trim()
      ? raw.investigation_id.trim()
      : generateInvestigationId(raw.disagreement_kind as DisagreementKind, subjectKey);
  if (!ID_RE.test(investigationId)) {
    throw new Error(`Invalid investigation_id: ${investigationId}.`);
  }
  if (typeof raw.consequentiality !== "string" || !VALID_CONSEQ.has(raw.consequentiality)) {
    throw new Error(`Invalid consequentiality: ${String(raw.consequentiality)}.`);
  }
  if (typeof raw.status !== "string" || !VALID_STATUS.has(raw.status)) {
    throw new Error(`Invalid investigation status: ${String(raw.status)}.`);
  }
  if (!isStrictIsoUtcInstant(raw.opened_at) || !isStrictIsoUtcInstant(raw.updated_at)) {
    throw new Error("opened_at and updated_at must be strict ISO-8601 UTC timestamps.");
  }
  if (raw.updated_at < raw.opened_at) {
    throw new Error("updated_at must be >= opened_at.");
  }
  if (typeof raw.robustness_rating !== "string" || !VALID_ROBUST.has(raw.robustness_rating)) {
    throw new Error(`Invalid robustness_rating: ${String(raw.robustness_rating)}.`);
  }
  if (typeof raw.sufficiency_status !== "string" || !VALID_SUFF.has(raw.sufficiency_status)) {
    throw new Error(`Invalid sufficiency_status: ${String(raw.sufficiency_status)}.`);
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

  if (!Array.isArray(raw.competing_explanations) || raw.competing_explanations.length === 0) {
    throw new Error("competing_explanations must be a non-empty array.");
  }
  const competing: CompetingExplanation[] = raw.competing_explanations.map((item, idx) => {
    const c = item as Record<string, unknown>;
    if (
      !c ||
      typeof c !== "object" ||
      typeof c.explanation_id !== "string" ||
      !c.explanation_id.trim() ||
      typeof c.label !== "string" ||
      !c.label.trim() ||
      typeof c.support_score !== "number" ||
      !Number.isFinite(c.support_score) ||
      c.support_score < 0 ||
      c.support_score > 1 ||
      typeof c.evidence_summary !== "string" ||
      !c.evidence_summary.trim()
    ) {
      throw new Error(`competing_explanations[${idx}] is invalid.`);
    }
    return {
      explanation_id: c.explanation_id.trim().slice(0, 64),
      label: c.label.trim().slice(0, 120),
      support_score: c.support_score,
      evidence_summary: c.evidence_summary.trim().slice(0, 400),
    };
  });

  const status = raw.status as InvestigationStatus;
  const dispositionReason =
    raw.disposition_reason === null ? null : String(raw.disposition_reason ?? "").trim().slice(0, 600);
  if (TERMINAL_STATUS.has(status) && !dispositionReason) {
    throw new Error(`status "${status}" requires a non-empty disposition_reason.`);
  }
  const linkedExceptionId =
    raw.linked_exception_id === null || raw.linked_exception_id === undefined
      ? null
      : String(raw.linked_exception_id).trim();
  if (linkedExceptionId !== null && !ID_RE.test(linkedExceptionId)) {
    throw new Error(`Invalid linked_exception_id: ${linkedExceptionId}.`);
  }
  if (status === "escalated_exception" && linkedExceptionId === null) {
    throw new Error('status "escalated_exception" requires non-null linked_exception_id.');
  }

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

  const mcRaw = raw.model_comparison;
  let modelComparison: ModelComparisonSummary | null = null;
  if (mcRaw !== null && mcRaw !== undefined) {
    const mc = mcRaw as Record<string, unknown>;
    if (!Array.isArray(mc.models_compared) || typeof mc.consensus !== "boolean") {
      throw new Error("model_comparison is invalid.");
    }
    modelComparison = {
      models_compared: mc.models_compared.map((m) => String(m).slice(0, 64)),
      spread:
        mc.spread === null || mc.spread === undefined
          ? null
          : Number(mc.spread),
      leader_model:
        mc.leader_model === null || mc.leader_model === undefined
          ? null
          : String(mc.leader_model).slice(0, 64),
      consensus: mc.consensus,
    };
  }

  return {
    schema_version: EPISTEMIC_INVESTIGATION_SCHEMA_VERSION,
    investigation_id: investigationId,
    disagreement_kind: raw.disagreement_kind as DisagreementKind,
    subject_key: subjectKey,
    consequentiality: raw.consequentiality as Consequentiality,
    status,
    opened_at: raw.opened_at,
    updated_at: raw.updated_at,
    evidence_refs: evidenceRefs,
    competing_explanations: competing,
    model_comparison: modelComparison,
    robustness_rating: raw.robustness_rating as RobustnessRating,
    sufficiency_status: raw.sufficiency_status as SufficiencyStatus,
    disposition_reason: dispositionReason,
    linked_exception_id: linkedExceptionId,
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
  investigations: EpistemicInvestigationEntry[];
} {
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  const investigations: EpistemicInvestigationEntry[] = [];
  if (!text.trim()) return { head, latest, entries, investigations };

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const raw = JSON.parse(line) as Record<string, unknown>;
    if (raw.schema_version !== EPISTEMIC_INVESTIGATION_SCHEMA_VERSION) {
      throw new Error(`Investigation ledger line ${i + 1}: unsupported schema_version.`);
    }
    const prev = raw.previous_sha256 === null ? null : String(raw.previous_sha256 ?? "__invalid__");
    if (prev !== head) {
      throw new Error(`Investigation ledger line ${i + 1}: broken previous_sha256 chain.`);
    }
    const body = normalizeBody(raw, prev);
    if (latest && body.updated_at < latest) {
      throw new Error(`Investigation ledger line ${i + 1}: timestamp moved backwards.`);
    }
    const expectedSha = fingerprint(body);
    if (raw.sha256 !== expectedSha) {
      throw new Error(`Investigation ledger line ${i + 1}: entry sha256 mismatch.`);
    }
    investigations.push({ ...body, sha256: expectedSha });
    head = expectedSha;
    latest = body.updated_at;
    entries += 1;
  }
  return { head, latest, entries, investigations };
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
        throw new Error("Investigation ledger must be a regular file without symlinks or hard links.");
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

export function appendInvestigation(
  ledgerPath: string,
  input: EpistemicInvestigationInput
): EpistemicInvestigationEntry {
  return withLedgerLock(ledgerPath, ({ target, exists, text }) => {
    const state = replayLedger(text);
    const body = normalizeBody(input as unknown as Record<string, unknown>, state.head);
    if (state.latest && body.updated_at < state.latest) {
      throw new Error("Investigation ledger timestamp moved backwards.");
    }
    const next: EpistemicInvestigationEntry = { ...body, sha256: fingerprint(body) };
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

export function readInvestigationLedger(ledgerPath: string): {
  head: string | null;
  entries: number;
  investigations: EpistemicInvestigationEntry[];
} {
  const stat = fs.lstatSync(ledgerPath, { throwIfNoEntry: false });
  if (!stat) return { head: null, entries: 0, investigations: [] };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Investigation ledger must be a regular file without symlinks or hard links.");
  }
  const state = replayLedger(fs.readFileSync(ledgerPath, "utf8"));
  return { head: state.head, entries: state.entries, investigations: state.investigations };
}

export function getLatestInvestigationsFromEntries(
  entries: readonly EpistemicInvestigationEntry[]
): EpistemicInvestigationEntry[] {
  const byId = new Map<string, EpistemicInvestigationEntry>();
  for (const e of entries) byId.set(e.investigation_id, e);
  return Array.from(byId.values());
}

export function verifyInvestigationLedger(ledgerPath: string): {
  valid: true;
  head: string | null;
  entries: number;
  open_count: number;
} {
  const state = readInvestigationLedger(ledgerPath);
  const openCount = getLatestInvestigationsFromEntries(state.investigations).filter(
    (e) => e.status === "open"
  ).length;
  return { valid: true, head: state.head, entries: state.entries, open_count: openCount };
}
