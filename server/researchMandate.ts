import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  checkResourceBudgets,
  type ResourceBudgets,
  type ResourceSnapshot,
} from "./resourceAccounting.ts";
import { loadSourcePanel, type LoadedSourcePanel } from "./sourcePanel.ts";

export const RESEARCH_MANDATE_SCHEMA_VERSION = "oasios-research-mandate-v1";
export const DEFAULT_RESEARCH_MANDATE_PATH = "config/dvl/research_mandate_v1.json";
export const DEFAULT_RESEARCH_MANDATE_SCHEMA_PATH = "config/schemas/research_mandate_v1.schema.json";

export const ALL_ACTION_KINDS = [
  "d0_daily_sync",
  "d0_weekly_freeze",
  "d1_forecast_register",
  "d1_forecast_resolve",
  "d1_forecast_score",
  "weekly_briefing_write",
  "d2_topic_propose",
  "d2_topic_approve",
  "d3_hypothesis_generate",
  "d3_hypothesis_approve",
  "d4_trend_analyze",
  "d5_scenario_generate_validated",
  "d5_scenario_generate_what_if",
  "source_panel_modify",
  "ontology_version_change",
  "schema_modify",
  "mandate_modify",
  "backup_restore",
  "opportunity_detect",
  "agenda_prioritize",
  "study_initiate",
  "study_continue",
  "study_close",
  "epistemic_investigate",
] as const;

export type ActionKind = (typeof ALL_ACTION_KINDS)[number];

export const ALL_EXCEPTION_CATEGORIES = [
  "mandate_invalid",
  "mandate_expired",
  "unauthorized_action",
  "source_drift",
  "integrity_mismatch",
  "deadline_missed",
  "look_ahead_violation",
  "budget_exceeded",
  "protocol_change",
  "unvalidated_method",
  "writer_conflict",
  "repeated_failure",
] as const;

export type ExceptionCategory = (typeof ALL_EXCEPTION_CATEGORIES)[number];

export type MandateStatus = "draft" | "active" | "superseded" | "revoked";
export type DecisionOutcome = "auto_approved" | "blocked" | "escalated" | "halted";
export type DvlMilestone = "D0" | "D1" | "D2" | "D3" | "D4" | "D5";

export interface MandateProtocolApproval {
  protocol_id: string;
  version: string;
  enabled: boolean;
  config_sha256?: string | null;
  parameters: Record<string, unknown>;
}

export interface ApprovedStudyFamily {
  family: "forecast_error_audit" | "evidence_coverage_gap" | "custom";
  protocol_id: string;
  allowed_methods: string[];
  max_cycles?: number;
}

export interface ResearchMandateV1 {
  schema_version: typeof RESEARCH_MANDATE_SCHEMA_VERSION;
  mandate_id: string;
  mandate_version: number;
  status: MandateStatus;
  effective_from: string;
  expires_at: string | null;
  owner: string;
  notes?: string;
  parent_mandate_sha256?: string | null;
  scope: {
    ontology_versions: Array<"1.0" | "2.0">;
    panel_version: string;
    panel_sha256: string;
    allowed_milestones: DvlMilestone[];
    allowed_store_paths: string[];
  };
  authority: {
    routine_actions: ActionKind[];
    governance_required_actions: ActionKind[];
    prohibited_actions: ActionKind[];
  };
  approved_protocols: MandateProtocolApproval[];
  approved_study_families?: ApprovedStudyFamily[];
  resource_budgets: ResourceBudgets;
  exception_policy: {
    halt_on_categories: ExceptionCategory[];
    escalate_on_categories: ExceptionCategory[];
    max_consecutive_failed_cycles: number;
  };
}

export interface LoadedResearchMandate {
  mandate: ResearchMandateV1;
  mandate_sha256: string;
  source_path: string;
  checked_at: string;
  panel_match: {
    checked: boolean;
    ok: boolean;
    expected_version: string | null;
    expected_sha256: string | null;
    actual_version: string | null;
    actual_sha256: string | null;
  };
}

export interface MandateInspectionResult {
  valid: boolean;
  source_path: string;
  checked_at: string;
  exception_category: ExceptionCategory | null;
  errors: string[];
  mandate: ResearchMandateV1 | null;
  mandate_sha256: string | null;
  panel_match: LoadedResearchMandate["panel_match"];
}

export interface MandateAuthorizationContext {
  now?: Date;
  ontologyVersion?: "1.0" | "2.0";
  milestone?: DvlMilestone;
  storePath?: string;
  panelVersion?: string;
  panelSha256?: string;
  protocolId?: string;
  protocolVersion?: string;
  protocolConfigSha256?: string | null;
  lookAheadViolation?: boolean;
  benchmarkValid?: boolean;
  consecutiveFailedCycles?: number;
  resourceSnapshot?: ResourceSnapshot;
  studyFamily?: string;
  selectedMethod?: string;
  activeStudyCount?: number;
  cyclesUsed?: number;
  verifiedSourceRefs?: boolean;
}

export interface MandateAuthorizationResult {
  allowed: boolean;
  outcome: DecisionOutcome;
  exception_category: ExceptionCategory | null;
  reason: string;
  requires_governance: boolean;
}

export class MandateValidationError extends Error {
  readonly exception_category: ExceptionCategory;
  readonly mandate_id: string | null;
  readonly mandate_version: number | null;
  readonly mandate_sha256: string | null;

  constructor(
    message: string,
    exceptionCategory: ExceptionCategory,
    meta?: {
      mandate_id?: string | null;
      mandate_version?: number | null;
      mandate_sha256?: string | null;
    }
  ) {
    super(message);
    this.name = "MandateValidationError";
    this.exception_category = exceptionCategory;
    this.mandate_id = meta?.mandate_id ?? null;
    this.mandate_version = meta?.mandate_version ?? null;
    this.mandate_sha256 = meta?.mandate_sha256 ?? null;
  }
}

const ISO_UTC_INSTANT_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

let cachedSchemaValidator: ReturnType<Ajv["compile"]> | null = null;
let cachedSchemaPath: string | null = null;

export function isStrictIsoUtcInstant(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_UTC_INSTANT_RE.test(value)) {
    return false;
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const normalized = new Date(ms).toISOString();
  // Guard against calendar rollovers like 2027-02-30T00:00:00.000Z
  return normalized.slice(0, 19) === value.slice(0, 19);
}

export function computeMandateSha256(mandate: ResearchMandateV1): string {
  return crypto.createHash("sha256").update(canonicalJson(mandate)).digest("hex");
}

function getSchemaValidator(schemaPath = DEFAULT_RESEARCH_MANDATE_SCHEMA_PATH) {
  const resolved = path.resolve(process.cwd(), schemaPath);
  if (cachedSchemaValidator && cachedSchemaPath === resolved) {
    return cachedSchemaValidator;
  }
  const schema = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, unknown>;
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(schema);
  cachedSchemaValidator = validate;
  cachedSchemaPath = resolved;
  return validate;
}

export function validateActionDisjointness(authority: ResearchMandateV1["authority"]): string[] {
  const errors: string[] = [];
  const seen = new Map<ActionKind, string>();
  const groups: Array<[string, ActionKind[]]> = [
    ["routine_actions", authority.routine_actions],
    ["governance_required_actions", authority.governance_required_actions],
    ["prohibited_actions", authority.prohibited_actions],
  ];
  for (const [groupName, actions] of groups) {
    for (const action of actions) {
      const prior = seen.get(action);
      if (prior) {
        errors.push(`Action "${action}" appears in both ${prior} and ${groupName}.`);
      } else {
        seen.set(action, groupName);
      }
    }
  }
  return errors;
}

export function validateResearchMandateStructure(
  raw: unknown,
  schemaPath = DEFAULT_RESEARCH_MANDATE_SCHEMA_PATH
): { ok: boolean; errors: string[] } {
  const validate = getSchemaValidator(schemaPath);
  const errors: string[] = [];
  if (!validate(raw)) {
    for (const err of validate.errors ?? []) {
      errors.push(`${err.instancePath || "/"} ${err.message ?? "invalid"}`);
    }
    return { ok: false, errors };
  }

  const mandate = raw as ResearchMandateV1;
  if (!isStrictIsoUtcInstant(mandate.effective_from)) {
    errors.push("effective_from must be a strict ISO-8601 UTC instant (e.g. 2027-01-01T00:00:00.000Z).");
  }
  if (mandate.expires_at !== null && !isStrictIsoUtcInstant(mandate.expires_at)) {
    errors.push("expires_at must be null or a strict ISO-8601 UTC instant.");
  }
  if (
    mandate.expires_at !== null &&
    isStrictIsoUtcInstant(mandate.effective_from) &&
    isStrictIsoUtcInstant(mandate.expires_at) &&
    Date.parse(mandate.expires_at) <= Date.parse(mandate.effective_from)
  ) {
    errors.push("expires_at must be strictly later than effective_from.");
  }

  errors.push(...validateActionDisjointness(mandate.authority));
  return { ok: errors.length === 0, errors };
}

export interface LoadActiveMandateOptions {
  mandatePath?: string;
  schemaPath?: string;
  expectedMandateSha256?: string | null;
  now?: Date;
  panel?: LoadedSourcePanel;
  skipPanelCheck?: boolean;
}

export function loadActiveMandate(options?: LoadActiveMandateOptions): LoadedResearchMandate {
  const sourcePath = path.resolve(process.cwd(), options?.mandatePath ?? DEFAULT_RESEARCH_MANDATE_PATH);
  const now = options?.now ?? new Date();
  const checkedAt = now.toISOString();

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(sourcePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new MandateValidationError(
        `Active research mandate not found at ${sourcePath}.`,
        "mandate_invalid"
      );
    }
    throw err;
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new MandateValidationError(
      `Research mandate must be a regular file without symlinks or hard links: ${sourcePath}.`,
      "mandate_invalid"
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  } catch (err) {
    throw new MandateValidationError(
      `Research mandate JSON parse failed: ${(err as Error).message}`,
      "mandate_invalid"
    );
  }

  const structure = validateResearchMandateStructure(parsed, options?.schemaPath);
  if (!structure.ok) {
    throw new MandateValidationError(
      `Research mandate failed validation: ${structure.errors.join("; ")}`,
      "mandate_invalid"
    );
  }

  const mandate = parsed as ResearchMandateV1;
  const mandateSha = computeMandateSha256(mandate);
  const meta = {
    mandate_id: mandate.mandate_id,
    mandate_version: mandate.mandate_version,
    mandate_sha256: mandateSha,
  };

  if (options?.expectedMandateSha256 && mandateSha !== options.expectedMandateSha256) {
    throw new MandateValidationError(
      `Mandate SHA-256 mismatch (expected ${options.expectedMandateSha256}, computed ${mandateSha}).`,
      "mandate_invalid",
      meta
    );
  }

  if (mandate.status !== "active") {
    throw new MandateValidationError(
      `Mandate "${mandate.mandate_id}" is not active (status="${mandate.status}").`,
      "mandate_expired",
      meta
    );
  }

  const nowMs = now.getTime();
  const effectiveMs = Date.parse(mandate.effective_from);
  if (nowMs < effectiveMs) {
    throw new MandateValidationError(
      `Mandate "${mandate.mandate_id}" is not effective yet (effective_from=${mandate.effective_from}, now=${checkedAt}).`,
      "mandate_expired",
      meta
    );
  }
  if (mandate.expires_at !== null && nowMs >= Date.parse(mandate.expires_at)) {
    throw new MandateValidationError(
      `Mandate "${mandate.mandate_id}" expired at ${mandate.expires_at} (now=${checkedAt}).`,
      "mandate_expired",
      meta
    );
  }

  const panelMatch: LoadedResearchMandate["panel_match"] = {
    checked: false,
    ok: true,
    expected_version: mandate.scope.panel_version,
    expected_sha256: mandate.scope.panel_sha256,
    actual_version: null,
    actual_sha256: null,
  };

  if (!options?.skipPanelCheck) {
    const loadedPanel = options?.panel ?? loadSourcePanel();
    panelMatch.checked = true;
    panelMatch.actual_version = loadedPanel.panel.panel_version;
    panelMatch.actual_sha256 = loadedPanel.panel_sha256;
    if (
      loadedPanel.panel.panel_version !== mandate.scope.panel_version ||
      loadedPanel.panel_sha256 !== mandate.scope.panel_sha256
    ) {
      panelMatch.ok = false;
      throw new MandateValidationError(
        `Source panel drift detected: mandate expects ${mandate.scope.panel_version} (${mandate.scope.panel_sha256}), active panel is ${loadedPanel.panel.panel_version} (${loadedPanel.panel_sha256}).`,
        "source_drift",
        meta
      );
    }
  }

  return {
    mandate,
    mandate_sha256: mandateSha,
    source_path: sourcePath,
    checked_at: checkedAt,
    panel_match: panelMatch,
  };
}

export function inspectMandateStatus(options?: LoadActiveMandateOptions): MandateInspectionResult {
  const sourcePath = path.resolve(process.cwd(), options?.mandatePath ?? DEFAULT_RESEARCH_MANDATE_PATH);
  const now = options?.now ?? new Date();
  const checkedAt = now.toISOString();
  try {
    const loaded = loadActiveMandate(options);
    return {
      valid: true,
      source_path: loaded.source_path,
      checked_at: loaded.checked_at,
      exception_category: null,
      errors: [],
      mandate: loaded.mandate,
      mandate_sha256: loaded.mandate_sha256,
      panel_match: loaded.panel_match,
    };
  } catch (err) {
    let parsedMandate: ResearchMandateV1 | null = null;
    let mandateSha: string | null = null;
    try {
      if (fs.existsSync(sourcePath)) {
        const raw = JSON.parse(fs.readFileSync(sourcePath, "utf8")) as ResearchMandateV1;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          parsedMandate = raw;
          mandateSha = computeMandateSha256(raw);
        }
      }
    } catch {
      parsedMandate = null;
      mandateSha = null;
    }

    const category: ExceptionCategory =
      err instanceof MandateValidationError ? err.exception_category : "mandate_invalid";
    const expectedVersion = parsedMandate?.scope?.panel_version ?? null;
    const expectedSha = parsedMandate?.scope?.panel_sha256 ?? null;
    let actualVersion: string | null = null;
    let actualSha: string | null = null;
    let panelChecked = false;
    let panelOk = false;
    if (!options?.skipPanelCheck) {
      try {
        const loadedPanel = options?.panel ?? loadSourcePanel();
        panelChecked = true;
        actualVersion = loadedPanel.panel.panel_version;
        actualSha = loadedPanel.panel_sha256;
        panelOk =
          expectedVersion === actualVersion &&
          expectedSha === actualSha;
      } catch {
        panelChecked = false;
      }
    }

    return {
      valid: false,
      source_path: sourcePath,
      checked_at: checkedAt,
      exception_category: category,
      errors: [err instanceof Error ? err.message : String(err)],
      mandate: parsedMandate,
      mandate_sha256:
        err instanceof MandateValidationError && err.mandate_sha256
          ? err.mandate_sha256
          : mandateSha,
      panel_match: {
        checked: panelChecked,
        ok: panelOk,
        expected_version: expectedVersion,
        expected_sha256: expectedSha,
        actual_version: actualVersion,
        actual_sha256: actualSha,
      },
    };
  }
}

function classifyOutcome(
  mandate: ResearchMandateV1,
  category: ExceptionCategory,
  fallback: Exclude<DecisionOutcome, "auto_approved">
): DecisionOutcome {
  if (mandate.exception_policy.halt_on_categories.includes(category)) {
    return "halted";
  }
  if (mandate.exception_policy.escalate_on_categories.includes(category)) {
    return "escalated";
  }
  return fallback;
}

function normalizeStorePathForMatch(filePath: string): string {
  const resolved = path.resolve(process.cwd(), filePath);
  const rel = path.relative(process.cwd(), resolved).split(path.sep).join("/");
  return rel && !rel.startsWith("..") ? rel : resolved.split(path.sep).join("/");
}

export function authorizeAction(
  loaded: LoadedResearchMandate,
  action: ActionKind,
  context?: MandateAuthorizationContext
): MandateAuthorizationResult {
  const mandate = loaded.mandate;
  const now = context?.now ?? new Date();
  const nowMs = now.getTime();

  // 1. Mandate lifecycle & validity window
  if (mandate.status !== "active") {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "mandate_expired", "halted"),
      exception_category: "mandate_expired",
      reason: `Mandate "${mandate.mandate_id}" status is "${mandate.status}".`,
      requires_governance: true,
    };
  }
  if (nowMs < Date.parse(mandate.effective_from)) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "mandate_expired", "halted"),
      exception_category: "mandate_expired",
      reason: `Mandate "${mandate.mandate_id}" is not effective until ${mandate.effective_from}.`,
      requires_governance: true,
    };
  }
  if (mandate.expires_at !== null && nowMs >= Date.parse(mandate.expires_at)) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "mandate_expired", "halted"),
      exception_category: "mandate_expired",
      reason: `Mandate "${mandate.mandate_id}" expired at ${mandate.expires_at}.`,
      requires_governance: true,
    };
  }

  // 2. Non-bypassable safety checks
  if (context?.lookAheadViolation) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "look_ahead_violation", "halted"),
      exception_category: "look_ahead_violation",
      reason: `Action "${action}" blocked due to look-ahead window violation.`,
      requires_governance: true,
    };
  }

  if (
    context?.consecutiveFailedCycles !== undefined &&
    context.consecutiveFailedCycles >= mandate.exception_policy.max_consecutive_failed_cycles
  ) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "repeated_failure", "halted"),
      exception_category: "repeated_failure",
      reason: `Consecutive failed cycles (${context.consecutiveFailedCycles}) reached halt ceiling (${mandate.exception_policy.max_consecutive_failed_cycles}).`,
      requires_governance: true,
    };
  }

  // 3. Action authority classification
  if (mandate.authority.prohibited_actions.includes(action)) {
    return {
      allowed: false,
      outcome: "blocked",
      exception_category: "unauthorized_action",
      reason: `Action "${action}" is explicitly prohibited by mandate "${mandate.mandate_id}".`,
      requires_governance: true,
    };
  }

  if (mandate.authority.governance_required_actions.includes(action)) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "unauthorized_action", "escalated"),
      exception_category: "unauthorized_action",
      reason: `Action "${action}" requires explicit human governance approval under mandate "${mandate.mandate_id}".`,
      requires_governance: true,
    };
  }

  if (!mandate.authority.routine_actions.includes(action)) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "unauthorized_action", "escalated"),
      exception_category: "unauthorized_action",
      reason: `Action "${action}" is not listed in routine_actions under mandate "${mandate.mandate_id}".`,
      requires_governance: true,
    };
  }

  // 4. Scope checks
  if (context?.milestone && !mandate.scope.allowed_milestones.includes(context.milestone)) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "unauthorized_action", "blocked"),
      exception_category: "unauthorized_action",
      reason: `Milestone "${context.milestone}" is outside allowed_milestones [${mandate.scope.allowed_milestones.join(", ")}].`,
      requires_governance: true,
    };
  }

  if (
    context?.ontologyVersion &&
    !mandate.scope.ontology_versions.includes(context.ontologyVersion)
  ) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "protocol_change", "blocked"),
      exception_category: "protocol_change",
      reason: `Ontology version "${context.ontologyVersion}" is outside mandate scope [${mandate.scope.ontology_versions.join(", ")}].`,
      requires_governance: true,
    };
  }

  if (context?.storePath) {
    const normalizedTarget = normalizeStorePathForMatch(context.storePath);
    const allowedSet = new Set(
      mandate.scope.allowed_store_paths.map((p) => normalizeStorePathForMatch(p))
    );
    if (!allowedSet.has(normalizedTarget)) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "unauthorized_action", "blocked"),
        exception_category: "unauthorized_action",
        reason: `Store path "${normalizedTarget}" is outside allowed_store_paths.`,
        requires_governance: true,
      };
    }
  }

  if (
    (context?.panelVersion !== undefined && context.panelVersion !== mandate.scope.panel_version) ||
    (context?.panelSha256 !== undefined && context.panelSha256 !== mandate.scope.panel_sha256)
  ) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "source_drift", "escalated"),
      exception_category: "source_drift",
      reason: `Active source panel (${context.panelVersion ?? "?"} / ${context.panelSha256?.slice(0, 12) ?? "?"}) drifts from mandate (${mandate.scope.panel_version} / ${mandate.scope.panel_sha256.slice(0, 12)}).`,
      requires_governance: true,
    };
  }

  // 5. Protocol binding
  if (context?.protocolId) {
    const match = mandate.approved_protocols.find((p) => p.protocol_id === context.protocolId);
    if (!match || !match.enabled) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "protocol_change", "blocked"),
        exception_category: "protocol_change",
        reason: `Protocol "${context.protocolId}" is not approved or is disabled in mandate "${mandate.mandate_id}".`,
        requires_governance: true,
      };
    }
    if (context.protocolVersion && match.version !== context.protocolVersion) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "protocol_change", "blocked"),
        exception_category: "protocol_change",
        reason: `Protocol "${context.protocolId}" version "${context.protocolVersion}" differs from approved "${match.version}".`,
        requires_governance: true,
      };
    }
    if (
      match.config_sha256 &&
      context.protocolConfigSha256 !== undefined &&
      match.config_sha256 !== context.protocolConfigSha256
    ) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "protocol_change", "blocked"),
        exception_category: "protocol_change",
        reason: `Protocol "${context.protocolId}" config_sha256 mismatch.`,
        requires_governance: true,
      };
    }
  }

  // 6. Unvalidated method gate
  if (action === "d5_scenario_generate_validated" && context?.benchmarkValid === false) {
    return {
      allowed: false,
      outcome: classifyOutcome(mandate, "unvalidated_method", "blocked"),
      exception_category: "unvalidated_method",
      reason: "Validated D5 scenario generation requires a verified human direction benchmark artifact.",
      requires_governance: true,
    };
  }

  // 6b. Phase 3 study initiation / continuation gates
  if (action === "study_initiate") {
    if (context?.verifiedSourceRefs === false) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "unauthorized_action", "blocked"),
        exception_category: "unauthorized_action",
        reason: "Study initiation requires verified source_refs.",
        requires_governance: true,
      };
    }
    const families = mandate.approved_study_families ?? [];
    const familyMatch = families.find(
      (f) =>
        f.family === context?.studyFamily &&
        (context?.protocolId === undefined || f.protocol_id === context.protocolId)
    );
    if (!context?.studyFamily || !familyMatch) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "unauthorized_action", "blocked"),
        exception_category: "unauthorized_action",
        reason: `Study family "${context?.studyFamily ?? "unknown"}" is not in approved_study_families under mandate "${mandate.mandate_id}".`,
        requires_governance: true,
      };
    }
    if (
      context.selectedMethod &&
      !familyMatch.allowed_methods.includes(context.selectedMethod)
    ) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "unvalidated_method", "blocked"),
        exception_category: "unvalidated_method",
        reason: `Method "${context.selectedMethod}" is not approved for study family "${familyMatch.family}".`,
        requires_governance: true,
      };
    }
    const maxActive = mandate.resource_budgets.max_active_studies;
    if (
      maxActive !== undefined &&
      context.activeStudyCount !== undefined &&
      context.activeStudyCount >= maxActive
    ) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "budget_exceeded", "blocked"),
        exception_category: "budget_exceeded",
        reason: `Active study count (${context.activeStudyCount}) has reached max_active_studies (${maxActive}).`,
        requires_governance: true,
      };
    }
  }

  if (action === "study_continue") {
    const maxCycles = mandate.resource_budgets.max_cycles_per_study;
    if (
      maxCycles !== undefined &&
      context?.cyclesUsed !== undefined &&
      context.cyclesUsed >= maxCycles
    ) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "budget_exceeded", "blocked"),
        exception_category: "budget_exceeded",
        reason: `Study cycles_used (${context.cyclesUsed}) has reached max_cycles_per_study (${maxCycles}).`,
        requires_governance: true,
      };
    }
  }

  // 7. Resource budgets
  if (context?.resourceSnapshot) {
    const budgetCheck = checkResourceBudgets(context.resourceSnapshot, mandate.resource_budgets);
    if (!budgetCheck.ok) {
      return {
        allowed: false,
        outcome: classifyOutcome(mandate, "budget_exceeded", "blocked"),
        exception_category: "budget_exceeded",
        reason: `Resource budget exceeded: ${budgetCheck.exceeded.join("; ")}.`,
        requires_governance: true,
      };
    }
  }

  return {
    allowed: true,
    outcome: "auto_approved",
    exception_category: null,
    reason: `Authorized routine action "${action}" under mandate "${mandate.mandate_id}" v${mandate.mandate_version}.`,
    requires_governance: false,
  };
}

export function findApprovedStudyFamily(
  mandate: ResearchMandateV1,
  family: string,
  protocolId?: string
): ApprovedStudyFamily | null {
  const families = mandate.approved_study_families ?? [];
  return (
    families.find(
      (f) => f.family === family && (protocolId === undefined || f.protocol_id === protocolId)
    ) ?? null
  );
}
