import crypto from "node:crypto";
import path from "node:path";
import {
  detectEvidenceInsufficiency,
  detectModelDisagreement,
  type DetectedDisagreement,
} from "./contradictionDetector.ts";
import type { WeeklyScoreReport } from "./dvlForecastRunner.ts";
import {
  assessDisagreement,
  type DisagreementAssessmentContext,
  type EpistemicAssessmentResult,
} from "./epistemicAssessor.ts";
import {
  appendInvestigation,
  readInvestigationLedger,
  type EpistemicEvidenceRef,
  type EpistemicInvestigationEntry,
} from "./epistemicInvestigationStore.ts";
import {
  appendExceptionRequest,
  type ExceptionRequestEntry,
} from "./exceptionRequestStore.ts";
import { appendDecisionEvent } from "./researchDecisionStore.ts";
import {
  authorizeAction,
  type LoadedResearchMandate,
} from "./researchMandate.ts";
import { emptyResourceSnapshot } from "./resourceAccounting.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export interface RunEpistemicInvestigationOptions {
  disagreement: DetectedDisagreement;
  context: DisagreementAssessmentContext;
  mandate: LoadedResearchMandate;
  investigation_ledger_path: string;
  exception_ledger_path: string;
  /** Defaults to decisions.jsonl beside the investigation ledger. */
  decision_ledger_path?: string;
  now?: Date;
}

export interface RunEpistemicInvestigationResult {
  investigation: EpistemicInvestigationEntry;
  exception_request: ExceptionRequestEntry | null;
  assessment: EpistemicAssessmentResult;
  escalated: boolean;
}

export class EpistemicAuthorizationError extends Error {}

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
  const { mandate, mandate_sha256 } = options.mandate;
  const decisionLedger =
    options.decision_ledger_path ??
    path.join(path.dirname(options.investigation_ledger_path), "decisions.jsonl");
  const recordDecision = (
    outcome: ReturnType<typeof authorizeAction>["outcome"],
    category: ReturnType<typeof authorizeAction>["exception_category"],
    reason: string
  ) =>
    appendDecisionEvent(
      decisionLedger,
      {
        mandate_id: mandate.mandate_id,
        mandate_version: mandate.mandate_version,
        mandate_sha256,
        action: "epistemic_investigate",
        outcome,
        exception_category: category,
        reason: reason.slice(0, 600),
        resource_snapshot: emptyResourceSnapshot(),
      },
      { now }
    );

  // Fail closed: nothing is written except the refusal itself.
  const auth = authorizeAction(options.mandate, "epistemic_investigate", { now });
  if (!auth.allowed) {
    recordDecision(auth.outcome, auth.exception_category, auth.reason);
    throw new EpistemicAuthorizationError(auth.reason);
  }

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
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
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
    mandate_id: mandate.mandate_id,
    mandate_version: mandate.mandate_version,
    mandate_sha256,
  });

  // The exception category lives on the exception request; the decision cites it.
  recordDecision(
    exceptionRequest ? "escalated" : "auto_approved",
    null,
    exceptionRequest
      ? `${exceptionRequest.exception_id} (${exceptionRequest.category}): ${assessment.disposition_reason}`
      : assessment.disposition_reason
  );

  return {
    investigation,
    exception_request: exceptionRequest,
    assessment,
    escalated: exceptionRequest !== null,
  };
}

export interface RunPhase4EpistemicCycleInput {
  dvlDir: string;
  loadedMandate: LoadedResearchMandate;
  decisionLedgerPath: string;
  snapshot: WeeklySnapshotV1;
  scoreReport?: WeeklyScoreReport | null;
  now?: Date;
  maxInvestigationsPerCycle?: number;
}

export interface Phase4EpistemicSummary {
  ran: boolean;
  skipped_reason: string | null;
  disagreements_detected: number;
  investigations_created: number;
  investigations_skipped_duplicate: number;
  resolved_autonomous: number;
  deferred: number;
  escalated: number;
  exception_requests_created: number;
  error: string | null;
}

const MAX_PHASE4_INVESTIGATIONS_DEFAULT = 5;
const MIN_SCORED_FOR_MODEL_DISAGREEMENT = 3;

function buildWeeklyDisagreements(
  snapshot: WeeklySnapshotV1,
  scoreReport: WeeklyScoreReport | null | undefined
): Array<{
  disagreement: DetectedDisagreement;
  context: DisagreementAssessmentContext;
}> {
  const candidates: Array<{
    disagreement: DetectedDisagreement;
    context: DisagreementAssessmentContext;
  }> = [];

  const snapshotRef: EpistemicEvidenceRef = {
    kind: "weekly_snapshot",
    ref: `snapshots/${snapshot.iso_week}.json`,
    sha256: snapshot.snapshot_sha256,
  };

  // 1. Evidence insufficiency on the closed weekly snapshot (ordinary -> defers without noisy escalation)
  if (snapshot.completeness === "incomplete" || snapshot.core_sources_succeeded < 3) {
    const insuff = detectEvidenceInsufficiency({
      subject_key: `snapshot:${snapshot.iso_week}`,
      independent_sources: snapshot.core_sources_succeeded,
      min_required_sources: Math.min(3, Math.max(1, snapshot.core_sources_total)),
      single_source_sensitive: snapshot.core_sources_succeeded <= 1,
      high_stakes: false,
      evidence_refs: [snapshotRef],
    });
    if (insuff) {
      candidates.push({
        disagreement: insuff,
        context: {
          independent_sources: snapshot.core_sources_succeeded,
          core_coverage_ratio: snapshot.core_success_ratio,
          single_source_sensitive: snapshot.core_sources_succeeded <= 1,
          min_required_sources: Math.min(3, Math.max(1, snapshot.core_sources_total)),
        },
      });
    }
  }

  // 2. Model disagreement on scored D1 forecasts (only when at least 2 models have >= 3 scored items)
  if (scoreReport && scoreReport.registry_head && scoreReport.models.length >= 2) {
    const scoreRef: EpistemicEvidenceRef = {
      kind: "score_report",
      ref: `dvl_forecast_registry.jsonl@${scoreReport.registry_head.slice(0, 12)}`,
      sha256: scoreReport.registry_head,
    };

    const metricChecks: Array<{
      metric: "probability" | "count";
      field: "mean_brier" | "mean_mae";
      spreadThreshold: number;
    }> = [
      { metric: "probability", field: "mean_brier", spreadThreshold: 0.15 },
      { metric: "count", field: "mean_mae", spreadThreshold: 2.0 },
    ];

    for (const check of metricChecks) {
      const predictions = scoreReport.models
        .map((m) => {
          const summary = m.by_metric[check.metric];
          const val = summary?.[check.field];
          if (!summary || summary.total_scored < MIN_SCORED_FOR_MODEL_DISAGREEMENT) return null;
          if (typeof val !== "number" || !Number.isFinite(val)) return null;
          return { model_id: m.model_id, value: val };
        })
        .filter((item): item is { model_id: string; value: number } => item !== null);

      if (predictions.length < 2) continue;

      const disagreement = detectModelDisagreement({
        subject_key: `forecasts:${snapshot.iso_week}:${check.metric}`,
        predictions,
        spread_threshold: check.spreadThreshold,
        high_stakes: false,
        evidence_refs: [snapshotRef, scoreRef],
      });
      if (disagreement) {
        candidates.push({
          disagreement,
          context: {
            independent_sources: snapshot.core_sources_succeeded,
            core_coverage_ratio: snapshot.core_success_ratio,
            alternative_models: predictions,
            consensus_spread_threshold: check.spreadThreshold,
          },
        });
      }
    }
  }

  return candidates;
}

/**
 * Bounded, duplicate-suppressed, mandate-gated Phase 4 epistemic investigation pass
 * intended to run at the end of an unattended weekly D0 -> D1 cycle.
 * Fails closed cleanly when the active mandate omits `epistemic_investigate`.
 */
export function runPhase4EpistemicCycle(
  input: RunPhase4EpistemicCycleInput
): Phase4EpistemicSummary {
  const now = input.now ?? new Date();
  const auth = authorizeAction(input.loadedMandate, "epistemic_investigate", { now });
  if (!auth.allowed) {
    return {
      ran: false,
      skipped_reason: auth.exception_category ?? "unauthorized_action",
      disagreements_detected: 0,
      investigations_created: 0,
      investigations_skipped_duplicate: 0,
      resolved_autonomous: 0,
      deferred: 0,
      escalated: 0,
      exception_requests_created: 0,
      error: null,
    };
  }

  const invLedger = path.join(input.dvlDir, "investigations.jsonl");
  const excLedger = path.join(input.dvlDir, "exception_requests.jsonl");
  const maxPerCycle = Math.max(1, input.maxInvestigationsPerCycle ?? MAX_PHASE4_INVESTIGATIONS_DEFAULT);

  const existingIds = new Set(
    readInvestigationLedger(invLedger).investigations.map((i) => i.investigation_id)
  );
  const candidates = buildWeeklyDisagreements(input.snapshot, input.scoreReport);

  let created = 0;
  let skippedDuplicate = 0;
  let resolvedAutonomous = 0;
  let deferred = 0;
  let escalated = 0;
  let exceptionsCreated = 0;

  for (const candidate of candidates) {
    if (created >= maxPerCycle) break;
    const invId = buildInvestigationId(
      candidate.disagreement.disagreement_kind,
      candidate.disagreement.subject_key
    );
    if (existingIds.has(invId)) {
      skippedDuplicate += 1;
      continue;
    }

    const res = runEpistemicInvestigation({
      disagreement: candidate.disagreement,
      context: candidate.context,
      mandate: input.loadedMandate,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      decision_ledger_path: input.decisionLedgerPath,
      now,
    });
    existingIds.add(res.investigation.investigation_id);
    created += 1;

    if (res.investigation.status === "resolved_autonomous") resolvedAutonomous += 1;
    else if (res.investigation.status === "deferred") deferred += 1;
    else if (res.investigation.status === "escalated_exception") escalated += 1;
    if (res.exception_request) exceptionsCreated += 1;
  }

  return {
    ran: true,
    skipped_reason: null,
    disagreements_detected: candidates.length,
    investigations_created: created,
    investigations_skipped_duplicate: skippedDuplicate,
    resolved_autonomous: resolvedAutonomous,
    deferred,
    escalated,
    exception_requests_created: exceptionsCreated,
    error: null,
  };
}
