import crypto from "node:crypto";
import type { DetectedDisagreement } from "./contradictionDetector.ts";
import {
  assessDisagreement,
  type DisagreementAssessmentContext,
  type EpistemicAssessmentResult,
} from "./epistemicAssessor.ts";
import {
  appendInvestigation,
  type EpistemicInvestigationEntry,
} from "./epistemicInvestigationStore.ts";
import {
  appendExceptionRequest,
  type ExceptionRequestEntry,
} from "./exceptionRequestStore.ts";
import { appendDecisionEventSafe } from "./researchDecisionStore.ts";
import { emptyResourceSnapshot } from "./resourceAccounting.ts";

export interface RunEpistemicInvestigationOptions {
  disagreement: DetectedDisagreement;
  context: DisagreementAssessmentContext;
  mandate: {
    mandate_id: string;
    mandate_version: number;
    mandate_sha256: string;
  };
  investigation_ledger_path: string;
  exception_ledger_path: string;
  decision_ledger_path?: string;
  now?: Date;
}

export interface RunEpistemicInvestigationResult {
  investigation: EpistemicInvestigationEntry;
  exception_request: ExceptionRequestEntry | null;
  assessment: EpistemicAssessmentResult;
  escalated: boolean;
}

function buildInvestigationId(kind: string, subjectKey: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${kind}:${subjectKey}`)
    .digest("hex")
    .slice(0, 16);
  return `inv:${kind.replace(/_/g, "-")}:${hash}`;
}

/**
 * Executes a deterministic Phase 4 epistemic investigation:
 * - Ordinary disagreements are resolved autonomously or deferred without creating exception requests.
 * - Consequential unresolved cases emit a structured exception_request_v1 entry and log escalation.
 */
export function runEpistemicInvestigation(
  options: RunEpistemicInvestigationOptions
): RunEpistemicInvestigationResult {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const assessment = assessDisagreement(options.disagreement, options.context);
  const investigationId = buildInvestigationId(
    options.disagreement.disagreement_kind,
    options.disagreement.subject_key
  );

  let exceptionRequest: ExceptionRequestEntry | null = null;

  if (
    assessment.recommended_status === "escalated_exception" &&
    assessment.exception_category &&
    assessment.exception_severity
  ) {
    exceptionRequest = appendExceptionRequest(options.exception_ledger_path, {
      investigation_id: investigationId,
      category: assessment.exception_category,
      severity: assessment.exception_severity,
      summary: options.disagreement.summary.slice(0, 600),
      evidence_refs: options.disagreement.evidence_refs,
      options: assessment.exception_options,
      status: "open",
      created_at: nowIso,
      resolved_at: null,
      resolution_note: null,
      mandate_id: options.mandate.mandate_id,
      mandate_version: options.mandate.mandate_version,
      mandate_sha256: options.mandate.mandate_sha256,
    });
  }

  const investigation = appendInvestigation(options.investigation_ledger_path, {
    investigation_id: investigationId,
    disagreement_kind: options.disagreement.disagreement_kind,
    subject_key: options.disagreement.subject_key,
    consequentiality: options.disagreement.consequentiality,
    status: assessment.recommended_status,
    opened_at: nowIso,
    updated_at: nowIso,
    evidence_refs: options.disagreement.evidence_refs,
    competing_explanations: options.disagreement.competing_explanations,
    model_comparison: assessment.model_comparison,
    robustness_rating: assessment.robustness_rating,
    sufficiency_status: assessment.sufficiency_status,
    disposition_reason: assessment.disposition_reason,
    linked_exception_id: exceptionRequest?.exception_id ?? null,
    mandate_id: options.mandate.mandate_id,
    mandate_version: options.mandate.mandate_version,
    mandate_sha256: options.mandate.mandate_sha256,
  });

  if (options.decision_ledger_path) {
    appendDecisionEventSafe(
      options.decision_ledger_path,
      {
        mandate_id: options.mandate.mandate_id,
        mandate_version: options.mandate.mandate_version,
        mandate_sha256: options.mandate.mandate_sha256,
        action: "study_continue",
        outcome: exceptionRequest ? "escalated" : "auto_approved",
        exception_category: exceptionRequest ? "unauthorized_action" : null,
        reason: assessment.disposition_reason.slice(0, 600),
        resource_snapshot: emptyResourceSnapshot(),
      },
      { now }
    );
  }

  return {
    investigation,
    exception_request: exceptionRequest,
    assessment,
    escalated: exceptionRequest !== null,
  };
}
