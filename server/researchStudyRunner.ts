import crypto from "node:crypto";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  appendDecisionEvent,
  type ResearchDecisionEntry,
} from "./researchDecisionStore.ts";
import {
  authorizeAction,
  findApprovedStudyFamily,
  type LoadedResearchMandate,
  type MandateAuthorizationResult,
  type ResearchMandateV1,
} from "./researchMandate.ts";
import {
  appendOpportunity,
  getLatestOpportunitiesFromEntries,
  readOpportunityLedger,
  type ResearchOpportunityEntry,
} from "./researchOpportunityStore.ts";
import {
  appendStudyEntry,
  getActiveStudiesFromEntries,
  getLatestStudiesFromEntries,
  readStudyLedger,
  type ResearchStudyEntry,
  type StudyArtifactRef,
  type StudyStatus,
} from "./researchStudyStore.ts";
import { emptyResourceSnapshot, type ResourceSnapshot } from "./resourceAccounting.ts";

export interface StudyStepResult {
  exit_criterion_met: boolean;
  conclusion?: string;
  artifact_refs?: StudyArtifactRef[];
  resource_snapshot?: ResourceSnapshot;
}

export interface InitiateStudyOptions {
  mandate: ResearchMandateV1;
  mandate_sha256: string;
  opportunity: ResearchOpportunityEntry;
  opportunity_ledger_path: string;
  study_ledger_path: string;
  decision_ledger_path: string;
  now?: Date;
  ontology_version?: "1.0" | "2.0";
  protocol_id?: string;
  selected_method?: string;
  resource_snapshot?: ResourceSnapshot;
}

export interface InitiateStudyResult {
  initiated: boolean;
  auth: MandateAuthorizationResult;
  decision: ResearchDecisionEntry;
  study: ResearchStudyEntry | null;
  opportunity: ResearchOpportunityEntry | null;
}

export interface AdvanceStudyOptions {
  mandate: ResearchMandateV1;
  mandate_sha256: string;
  study_id: string;
  opportunity_ledger_path: string;
  study_ledger_path: string;
  decision_ledger_path: string;
  now?: Date;
  evaluate_step?: (study: ResearchStudyEntry) => StudyStepResult;
  resource_snapshot?: ResourceSnapshot;
}

export interface AdvanceStudyResult {
  study: ResearchStudyEntry;
  decision: ResearchDecisionEntry;
  opportunity: ResearchOpportunityEntry | null;
  closed: boolean;
  outcome_status: StudyStatus;
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const CLOSED_STUDY_STATUSES = new Set<StudyStatus>([
  "closed_conclusive",
  "closed_inconclusive",
  "halted",
]);

function hasVerifiedSourceRefs(opportunity: ResearchOpportunityEntry): boolean {
  return (
    Array.isArray(opportunity.source_refs) &&
    opportunity.source_refs.length > 0 &&
    opportunity.source_refs.every(
      (r) =>
        typeof r.ref === "string" &&
        r.ref.trim().length > 0 &&
        typeof r.sha256 === "string" &&
        SHA256_RE.test(r.sha256)
    )
  );
}

function buildDeterministicStudyId(family: string, opportunityId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(canonicalJson({ family, opportunity_id: opportunityId }))
    .digest("hex")
    .slice(0, 16);
  return `study:${family.replace(/_/g, "-")}:${hash}`;
}

function toLoadedMandate(
  mandate: ResearchMandateV1,
  mandateSha256: string,
  now: Date
): LoadedResearchMandate {
  return {
    mandate,
    mandate_sha256: mandateSha256,
    source_path: "runtime",
    checked_at: now.toISOString(),
    panel_match: {
      checked: false,
      ok: true,
      expected_version: mandate.scope.panel_version,
      expected_sha256: mandate.scope.panel_sha256,
      actual_version: null,
      actual_sha256: null,
    },
  };
}

function makeDecisionRef(decisionLedgerPath: string, decisionSha256: string): StudyArtifactRef {
  return {
    kind: "decision_ref",
    path: path.basename(decisionLedgerPath).slice(0, 240),
    sha256: decisionSha256,
  };
}

/**
 * Mandate-gated study initiation.
 * Every attempt (approved or blocked) is appended to decisions.jsonl.
 * Authorized studies are appended to studies.jsonl as "planned" and linked
 * back in opportunities.jsonl as "initiated".
 */
export function initiateStudyForOpportunity(
  options: InitiateStudyOptions
): InitiateStudyResult {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const resourceSnapshot = options.resource_snapshot ?? emptyResourceSnapshot();
  const ontologyVersion =
    options.ontology_version ?? options.mandate.scope.ontology_versions[0] ?? "2.0";

  const studyState = readStudyLedger(options.study_ledger_path);
  const activeCount = getActiveStudiesFromEntries(studyState.studies).length;
  const approvedFamily = findApprovedStudyFamily(
    options.mandate,
    options.opportunity.family,
    options.protocol_id
  );
  const protocolId = options.protocol_id ?? approvedFamily?.protocol_id;
  const selectedMethod =
    options.selected_method ?? approvedFamily?.allowed_methods[0];
  const verifiedRefs = hasVerifiedSourceRefs(options.opportunity);

  const auth = authorizeAction(toLoadedMandate(options.mandate, options.mandate_sha256, now), "study_initiate", {
    now,
    ontologyVersion,
    protocolId,
    studyFamily: options.opportunity.family,
    selectedMethod,
    activeStudyCount: activeCount,
    verifiedSourceRefs: verifiedRefs,
    resourceSnapshot,
  });

  const decision = appendDecisionEvent(
    options.decision_ledger_path,
    {
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
      action: "study_initiate",
      outcome: auth.outcome,
      exception_category: auth.exception_category,
      reason: auth.reason,
      resource_snapshot: resourceSnapshot,
    },
    { now }
  );

  if (!auth.allowed || !approvedFamily || !protocolId || !selectedMethod) {
    return {
      initiated: false,
      auth,
      decision,
      study: null,
      opportunity: null,
    };
  }

  const maxCyclesBudget = Math.min(
    options.mandate.resource_budgets.max_cycles_per_study ?? 4,
    approvedFamily.max_cycles ?? options.mandate.resource_budgets.max_cycles_per_study ?? 4
  );
  const studyId = buildDeterministicStudyId(
    options.opportunity.family,
    options.opportunity.opportunity_id
  );

  const study = appendStudyEntry(options.study_ledger_path, {
    study_id: studyId,
    opportunity_id: options.opportunity.opportunity_id,
    family: options.opportunity.family,
    protocol_id: protocolId,
    selected_method: selectedMethod,
    ontology_version: ontologyVersion,
    status: "planned",
    started_at: nowIso,
    closed_at: null,
    cycle_budget: Math.max(1, maxCyclesBudget),
    cycles_used: 0,
    artifact_refs: [makeDecisionRef(options.decision_ledger_path, decision.sha256)],
    closure_reason: null,
    mandate_id: options.mandate.mandate_id,
    mandate_version: options.mandate.mandate_version,
    mandate_sha256: options.mandate_sha256,
  });

  const opportunity = appendOpportunity(
    options.opportunity_ledger_path,
    {
      opportunity_id: options.opportunity.opportunity_id,
      trigger_key: options.opportunity.trigger_key,
      family: options.opportunity.family,
      detected_at: nowIso,
      source_refs: options.opportunity.source_refs,
      gap_summary: options.opportunity.gap_summary,
      priority: options.opportunity.priority,
      status: "initiated",
      reason: `Initiated study ${study.study_id} using ${selectedMethod}.`,
      linked_study_id: study.study_id,
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
    },
    { now }
  );

  return {
    initiated: true,
    auth,
    decision,
    study,
    opportunity,
  };
}

/**
 * Advances a bounded study by one cycle:
 * - Marks "continuing" while cycles_used < cycle_budget and exit criterion is unmet.
 * - Automatically closes as "closed_conclusive" when exit criterion is met.
 * - Automatically closes as "closed_inconclusive" when cycle_budget is exhausted.
 */
export function advanceStudyCycle(options: AdvanceStudyOptions): AdvanceStudyResult {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();

  const studyState = readStudyLedger(options.study_ledger_path);
  const latestStudy = getLatestStudiesFromEntries(studyState.studies).find(
    (s) => s.study_id === options.study_id
  );
  if (!latestStudy) {
    throw new Error(`Study not found: ${options.study_id}`);
  }
  if (CLOSED_STUDY_STATUSES.has(latestStudy.status)) {
    throw new Error(`Study "${options.study_id}" is already closed (${latestStudy.status}).`);
  }

  const baseSnapshot = options.resource_snapshot ?? emptyResourceSnapshot();

  // Check continuation authority before stepping
  const continueAuth = authorizeAction(toLoadedMandate(options.mandate, options.mandate_sha256, now), "study_continue", {
    now,
    ontologyVersion: latestStudy.ontology_version,
    protocolId: latestStudy.protocol_id,
    studyFamily: latestStudy.family,
    cyclesUsed: latestStudy.cycles_used,
    resourceSnapshot: baseSnapshot,
  });

  if (!continueAuth.allowed) {
    // Budget exhausted -> close automatically as closed_inconclusive
    const closeReason =
      continueAuth.exception_category === "budget_exceeded"
        ? `Cycle budget exhausted (${latestStudy.cycles_used}/${latestStudy.cycle_budget}) before exit criterion was met.`
        : `Study halted by mandate gate: ${continueAuth.reason}`;
    const closeStatus: StudyStatus =
      continueAuth.exception_category === "budget_exceeded"
        ? "closed_inconclusive"
        : "halted";

    const haltAuth = authorizeAction(toLoadedMandate(options.mandate, options.mandate_sha256, now), "study_close", {
      now,
    });
    if (!haltAuth.allowed) {
      return refuseStudyClose(options, latestStudy, haltAuth, closeStatus, baseSnapshot, now);
    }

    const decision = appendDecisionEvent(
      options.decision_ledger_path,
      {
        mandate_id: options.mandate.mandate_id,
        mandate_version: options.mandate.mandate_version,
        mandate_sha256: options.mandate_sha256,
        action: "study_close",
        outcome: "auto_approved",
        exception_category: continueAuth.exception_category,
        reason: closeReason.slice(0, 600),
        resource_snapshot: baseSnapshot,
      },
      { now }
    );

    const closedStudy = appendStudyEntry(options.study_ledger_path, {
      study_id: latestStudy.study_id,
      opportunity_id: latestStudy.opportunity_id,
      family: latestStudy.family,
      protocol_id: latestStudy.protocol_id,
      selected_method: latestStudy.selected_method,
      ontology_version: latestStudy.ontology_version,
      status: closeStatus,
      started_at: latestStudy.started_at,
      closed_at: nowIso,
      cycle_budget: latestStudy.cycle_budget,
      cycles_used: latestStudy.cycles_used,
      artifact_refs: [
        ...latestStudy.artifact_refs,
        makeDecisionRef(options.decision_ledger_path, decision.sha256),
      ],
      closure_reason: closeReason.slice(0, 600),
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
    });

    const updatedOpportunity = closeLinkedOpportunity(
      options.opportunity_ledger_path,
      latestStudy.opportunity_id,
      closedStudy.study_id,
      closeReason,
      options.mandate,
      options.mandate_sha256,
      now
    );

    return {
      study: closedStudy,
      decision,
      opportunity: updatedOpportunity,
      closed: true,
      outcome_status: closeStatus,
    };
  }

  // Execute one bounded deterministic step
  const stepResult: StudyStepResult = options.evaluate_step
    ? options.evaluate_step(latestStudy)
    : { exit_criterion_met: false };
  const stepSnapshot = stepResult.resource_snapshot ?? baseSnapshot;
  const nextCyclesUsed = Math.min(latestStudy.cycle_budget, latestStudy.cycles_used + 1);
  const newArtifactRefs = [...latestStudy.artifact_refs, ...(stepResult.artifact_refs ?? [])];

  if (stepResult.exit_criterion_met || nextCyclesUsed >= latestStudy.cycle_budget) {
    const closeStatus: StudyStatus = stepResult.exit_criterion_met
      ? "closed_conclusive"
      : "closed_inconclusive";
    const closeReason = (
      stepResult.conclusion ??
      (stepResult.exit_criterion_met
        ? `Exit criterion met on cycle ${nextCyclesUsed}/${latestStudy.cycle_budget}.`
        : `Cycle budget exhausted (${nextCyclesUsed}/${latestStudy.cycle_budget}) before exit criterion was met.`)
    ).slice(0, 600);

    const closeAuth = authorizeAction(toLoadedMandate(options.mandate, options.mandate_sha256, now), "study_close", {
      now,
      ontologyVersion: latestStudy.ontology_version,
      protocolId: latestStudy.protocol_id,
      studyFamily: latestStudy.family,
      resourceSnapshot: stepSnapshot,
    });
    if (!closeAuth.allowed) {
      return refuseStudyClose(options, latestStudy, closeAuth, closeStatus, stepSnapshot, now);
    }

    const decision = appendDecisionEvent(
      options.decision_ledger_path,
      {
        mandate_id: options.mandate.mandate_id,
        mandate_version: options.mandate.mandate_version,
        mandate_sha256: options.mandate_sha256,
        action: "study_close",
        outcome: "auto_approved",
        exception_category: null,
        reason: closeReason,
        resource_snapshot: stepSnapshot,
      },
      { now }
    );

    const closedStudy = appendStudyEntry(options.study_ledger_path, {
      study_id: latestStudy.study_id,
      opportunity_id: latestStudy.opportunity_id,
      family: latestStudy.family,
      protocol_id: latestStudy.protocol_id,
      selected_method: latestStudy.selected_method,
      ontology_version: latestStudy.ontology_version,
      status: closeStatus,
      started_at: latestStudy.started_at,
      closed_at: nowIso,
      cycle_budget: latestStudy.cycle_budget,
      cycles_used: nextCyclesUsed,
      artifact_refs: [
        ...newArtifactRefs,
        makeDecisionRef(options.decision_ledger_path, decision.sha256),
      ],
      closure_reason: closeReason,
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
    });

    const updatedOpportunity = closeLinkedOpportunity(
      options.opportunity_ledger_path,
      latestStudy.opportunity_id,
      closedStudy.study_id,
      closeReason,
      options.mandate,
      options.mandate_sha256,
      now
    );

    return {
      study: closedStudy,
      decision,
      opportunity: updatedOpportunity,
      closed: true,
      outcome_status: closeStatus,
    };
  }

  // Otherwise continue on next cycle
  const decision = appendDecisionEvent(
    options.decision_ledger_path,
    {
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
      action: "study_continue",
      outcome: "auto_approved",
      exception_category: null,
      reason: `Continuing study ${latestStudy.study_id} (${nextCyclesUsed}/${latestStudy.cycle_budget} cycles used).`,
      resource_snapshot: stepSnapshot,
    },
    { now }
  );

  const continuingStudy = appendStudyEntry(options.study_ledger_path, {
    study_id: latestStudy.study_id,
    opportunity_id: latestStudy.opportunity_id,
    family: latestStudy.family,
    protocol_id: latestStudy.protocol_id,
    selected_method: latestStudy.selected_method,
    ontology_version: latestStudy.ontology_version,
    status: "continuing",
    started_at: latestStudy.started_at,
    closed_at: null,
    cycle_budget: latestStudy.cycle_budget,
    cycles_used: nextCyclesUsed,
    artifact_refs: [
      ...newArtifactRefs,
      makeDecisionRef(options.decision_ledger_path, decision.sha256),
    ],
    closure_reason: null,
    mandate_id: options.mandate.mandate_id,
    mandate_version: options.mandate.mandate_version,
    mandate_sha256: options.mandate_sha256,
  });

  return {
    study: continuingStudy,
    decision,
    opportunity: null,
    closed: false,
    outcome_status: "continuing",
  };
}

/**
 * The mandate refused study_close: record the refusal and change nothing else.
 * The study and its opportunity stay open until the mandate allows the closure.
 */
function refuseStudyClose(
  options: AdvanceStudyOptions,
  study: ResearchStudyEntry,
  auth: ReturnType<typeof authorizeAction>,
  proposedStatus: StudyStatus,
  snapshot: ResourceSnapshot,
  now: Date
): AdvanceStudyResult {
  const decision = appendDecisionEvent(
    options.decision_ledger_path,
    {
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate_sha256,
      action: "study_close",
      outcome: auth.outcome,
      exception_category: auth.exception_category,
      reason: `Study ${study.study_id} left open (proposed ${proposedStatus}). ${auth.reason}`.slice(0, 600),
      resource_snapshot: snapshot,
    },
    { now }
  );
  return { study, decision, opportunity: null, closed: false, outcome_status: study.status };
}

function closeLinkedOpportunity(
  opportunityLedgerPath: string,
  opportunityId: string,
  studyId: string,
  reason: string,
  mandate: ResearchMandateV1,
  mandateSha256: string,
  now: Date
): ResearchOpportunityEntry | null {
  const oppState = readOpportunityLedger(opportunityLedgerPath);
  const latestOpp = getLatestOpportunitiesFromEntries(oppState.opportunities).find(
    (o) => o.opportunity_id === opportunityId
  );
  if (!latestOpp || latestOpp.status === "closed") {
    return null;
  }
  return appendOpportunity(
    opportunityLedgerPath,
    {
      opportunity_id: latestOpp.opportunity_id,
      trigger_key: latestOpp.trigger_key,
      family: latestOpp.family,
      detected_at: now.toISOString(),
      source_refs: latestOpp.source_refs,
      gap_summary: latestOpp.gap_summary,
      priority: latestOpp.priority,
      status: "closed",
      reason: reason.slice(0, 600),
      linked_study_id: studyId,
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256: mandateSha256,
    },
    { now }
  );
}
