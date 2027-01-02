import path from "node:path";
import { buildResearchAgenda } from "./researchAgenda.ts";
import {
  authorizeAction,
  type LoadedResearchMandate,
} from "./researchMandate.ts";
import {
  detectResearchOpportunities,
  type ForecastFamilyScoreInput,
} from "./researchOpportunityDetector.ts";
import {
  appendOpportunityIfNew,
  getLatestOpportunitiesFromEntries,
  readOpportunityLedger,
} from "./researchOpportunityStore.ts";
import type { ResearchOpportunityEntry } from "./researchOpportunityStore.ts";
import {
  advanceStudyCycle,
  initiateStudyForOpportunity,
  type StudyStepResult,
} from "./researchStudyRunner.ts";
import {
  getActiveStudiesFromEntries,
  readStudyLedger,
  type ResearchStudyEntry,
} from "./researchStudyStore.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export interface RunPhase3InitiationCycleInput {
  dvlDir: string;
  loadedMandate: LoadedResearchMandate;
  decisionLedgerPath: string;
  snapshots: WeeklySnapshotV1[];
  forecastFamilies?: ForecastFamilyScoreInput[];
  /** Explicit ISO week for idempotency keying; defaults to latest snapshot iso_week. */
  isoWeek?: string;
  /** Prior evaluation keys (`${study_id}:${iso_week}:${snapshot_sha256}`) to skip on retry. */
  alreadyEvaluatedStudyKeys?: readonly string[];
  now?: Date;
  evaluateStudyStep?: (study: ResearchStudyEntry) => StudyStepResult | null;
}

export interface Phase3InitiationSummary {
  ran: boolean;
  skipped_reason: string | null;
  opportunities_created: number;
  opportunities_suppressed: number;
  studies_initiated: number;
  studies_advanced: number;
  studies_closed: number;
  studies_skipped_checkpointed?: number;
  studies_skipped_no_evidence?: number;
  evaluated_study_keys?: string[];
  error: string | null;
}

export function buildStudyEvaluationKey(
  studyId: string,
  isoWeek: string,
  snapshotSha256: string
): string {
  return `${studyId}:${isoWeek}:${snapshotSha256}`;
}

function evaluateStudyStepDeterministically(
  study: ResearchStudyEntry,
  opportunity: ResearchOpportunityEntry | undefined,
  latestSnapshot: WeeklySnapshotV1 | null,
  forecastFamilies: readonly ForecastFamilyScoreInput[]
): StudyStepResult | null {
  if (!opportunity) return null;

  if (study.family === "evidence_coverage_gap") {
    if (!latestSnapshot) return null;
    const ref = {
      kind: "coverage_report" as const,
      path: `snapshots/${latestSnapshot.iso_week}.json`,
      sha256: latestSnapshot.snapshot_sha256,
    };
    const triggerKey = opportunity.trigger_key;
    if (triggerKey.startsWith("evidence_coverage_gap:core_sources:")) {
      const restored =
        latestSnapshot.completeness === "complete" &&
        latestSnapshot.core_success_ratio >= 1 &&
        latestSnapshot.missing_sources.length === 0;
      return {
        exit_criterion_met: restored,
        artifact_refs: [ref],
        conclusion: restored
          ? `Core source coverage restored in ${latestSnapshot.iso_week} (${latestSnapshot.core_sources_succeeded}/${latestSnapshot.core_sources_total}).`
          : `Core source coverage gap persists in ${latestSnapshot.iso_week} (${latestSnapshot.core_sources_succeeded}/${latestSnapshot.core_sources_total}; missing: ${latestSnapshot.missing_sources.slice(0, 6).join(", ") || "unspecified"}).`,
      };
    }
    if (triggerKey.startsWith("evidence_coverage_gap:category_dropped:")) {
      const category = triggerKey.slice("evidence_coverage_gap:category_dropped:".length);
      const count = latestSnapshot.by_category[category] ?? 0;
      const recovered = count > 0;
      return {
        exit_criterion_met: recovered,
        artifact_refs: [ref],
        conclusion: recovered
          ? `Category "${category}" recovered with ${count} eligible event(s) in ${latestSnapshot.iso_week}.`
          : `Category "${category}" remains at 0 eligible events in ${latestSnapshot.iso_week}.`,
      };
    }
    if (triggerKey.startsWith("evidence_coverage_gap:low_volume:")) {
      const minEligible = 5;
      const recovered = latestSnapshot.eligible_event_count >= minEligible;
      return {
        exit_criterion_met: recovered,
        artifact_refs: [ref],
        conclusion: recovered
          ? `Eligible event volume recovered in ${latestSnapshot.iso_week} (${latestSnapshot.eligible_event_count} >= ${minEligible}).`
          : `Eligible event volume remains low in ${latestSnapshot.iso_week} (${latestSnapshot.eligible_event_count} < ${minEligible}).`,
      };
    }
    return null;
  }

  if (study.family === "forecast_error_audit") {
    const match = forecastFamilies.find(
      (f) =>
        `forecast_error_audit:${f.family_id}:${f.model_id}:${f.metric_type}` ===
        opportunity.trigger_key
    );
    if (!match || match.summary.total_scored < 3) return null;

    const issues: string[] = [];
    if (
      match.summary.mean_mae !== null &&
      match.baseline_mae !== undefined &&
      match.baseline_mae !== null &&
      match.baseline_mae > 0
    ) {
      const ratio = (match.summary.mean_mae - match.baseline_mae) / match.baseline_mae;
      if (ratio >= 0.1) {
        issues.push(`MAE +${(ratio * 100).toFixed(1)}% vs ${match.baseline_name ?? "baseline"}`);
      }
    }
    if (
      match.summary.mean_brier !== null &&
      match.baseline_brier !== undefined &&
      match.baseline_brier !== null
    ) {
      const delta = match.summary.mean_brier - match.baseline_brier;
      if (delta >= 0.05) {
        issues.push(`Brier +${delta.toFixed(3)} vs ${match.baseline_name ?? "baseline"}`);
      }
    }
    if (
      match.summary.interval_count >= 3 &&
      match.summary.interval_coverage !== null &&
      0.8 - match.summary.interval_coverage > 0.15
    ) {
      issues.push(`interval coverage ${(match.summary.interval_coverage * 100).toFixed(1)}%`);
    }

    const cleared = issues.length === 0;
    return {
      exit_criterion_met: cleared,
      artifact_refs: [
        {
          kind: "score_report",
          path: match.report_ref,
          sha256: match.report_sha256,
        },
      ],
      conclusion: cleared
        ? `Forecast audit cleared for ${match.model_id}/${match.metric_type} (n=${match.summary.total_scored}).`
        : `Forecast degradation persists for ${match.model_id}/${match.metric_type} (n=${match.summary.total_scored}): ${issues.join("; ")}.`,
    };
  }

  return null;
}

/**
 * Bounded, mandate-gated Phase 3 initiation pass intended to run at the end of
 * an unattended weekly D0 -> D1 cycle. Existing Phase 1/2 mandates without
 * `approved_study_families` or `opportunity_detect` are skipped cleanly.
 */
export function runPhase3InitiationCycle(
  input: RunPhase3InitiationCycleInput
): Phase3InitiationSummary {
  const now = input.now ?? new Date();
  const mandate = input.loadedMandate.mandate;
  const mandateSha = input.loadedMandate.mandate_sha256;

  if (!mandate.approved_study_families || mandate.approved_study_families.length === 0) {
    return {
      ran: false,
      skipped_reason: "no_approved_study_families",
      opportunities_created: 0,
      opportunities_suppressed: 0,
      studies_initiated: 0,
      studies_advanced: 0,
      studies_closed: 0,
      studies_skipped_checkpointed: 0,
      studies_skipped_no_evidence: 0,
      evaluated_study_keys: [],
      error: null,
    };
  }

  const detectAuth = authorizeAction(input.loadedMandate, "opportunity_detect", { now });
  if (!detectAuth.allowed) {
    return {
      ran: false,
      skipped_reason: detectAuth.exception_category ?? "unauthorized_action",
      opportunities_created: 0,
      opportunities_suppressed: 0,
      studies_initiated: 0,
      studies_advanced: 0,
      studies_closed: 0,
      studies_skipped_checkpointed: 0,
      studies_skipped_no_evidence: 0,
      evaluated_study_keys: [],
      error: null,
    };
  }

  const oppLedger = path.join(input.dvlDir, "opportunities.jsonl");
  const studyLedger = path.join(input.dvlDir, "studies.jsonl");
  const latestSnapshot = input.snapshots.length > 0 ? input.snapshots[input.snapshots.length - 1] : null;
  const cycleWeek = input.isoWeek ?? latestSnapshot?.iso_week ?? null;
  const cycleSnapshotSha = latestSnapshot?.snapshot_sha256 ?? null;
  const alreadyEvaluated = new Set(input.alreadyEvaluatedStudyKeys ?? []);
  const evaluatedStudyKeys: string[] = [];

  let created = 0;
  let initiated = 0;
  let advanced = 0;
  let closed = 0;
  let skippedCheckpointed = 0;
  let skippedNoEvidence = 0;

  // 1. Detect & persist new opportunities (duplicate-suppressed)
  const existingOpps = readOpportunityLedger(oppLedger).opportunities;
  const detection = detectResearchOpportunities({
    detected_at: now.toISOString(),
    mandate: {
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256: mandateSha,
    },
    snapshots: input.snapshots,
    forecast_families: input.forecastFamilies,
    existing_opportunities: existingOpps,
  });
  let suppressed = detection.suppressed_duplicates.length;

  for (const cand of detection.candidates) {
    const res = appendOpportunityIfNew(oppLedger, cand, { now });
    if (res.created) created += 1;
    else suppressed += 1;
  }

  // Build latest opportunity index for deterministic study evaluation
  const oppsAfterDetect = readOpportunityLedger(oppLedger).opportunities;
  const oppByIdForEval = new Map(
    getLatestOpportunitiesFromEntries(oppsAfterDetect).map((o) => [o.opportunity_id, o])
  );

  // 2. Advance existing active studies ONLY when not checkpointed for this (study, week, snapshot)
  //    AND backed by an explicit callback or deterministic evidence evaluation.
  const preActiveStudies = getActiveStudiesFromEntries(readStudyLedger(studyLedger).studies);
  for (const activeStudy of preActiveStudies) {
    const evalKey =
      cycleWeek && cycleSnapshotSha
        ? buildStudyEvaluationKey(activeStudy.study_id, cycleWeek, cycleSnapshotSha)
        : null;
    if (evalKey && alreadyEvaluated.has(evalKey)) {
      skippedCheckpointed += 1;
      continue;
    }

    const evaluation = input.evaluateStudyStep
      ? input.evaluateStudyStep(activeStudy)
      : evaluateStudyStepDeterministically(
          activeStudy,
          oppByIdForEval.get(activeStudy.opportunity_id),
          latestSnapshot,
          input.forecastFamilies ?? []
        );

    if (!evaluation) {
      skippedNoEvidence += 1;
      continue;
    }

    const stepRes = advanceStudyCycle({
      mandate,
      mandate_sha256: mandateSha,
      study_id: activeStudy.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: input.decisionLedgerPath,
      now,
      evaluate_step: () => evaluation,
    });
    advanced += 1;
    if (stepRes.closed) closed += 1;
    if (evalKey) evaluatedStudyKeys.push(evalKey);
  }

  // 3. Prioritize remaining open opportunities & initiate within max_active_studies
  const updatedOpps = readOpportunityLedger(oppLedger).opportunities;
  const updatedStudies = readStudyLedger(studyLedger).studies;
  const agenda = buildResearchAgenda({
    mandate,
    mandate_sha256: mandateSha,
    opportunities: updatedOpps,
    studies: updatedStudies,
  });
  const latestOppById = new Map(
    getLatestOpportunitiesFromEntries(updatedOpps).map((o) => [o.opportunity_id, o])
  );

  for (const item of agenda.selected_to_initiate) {
    const opp = latestOppById.get(item.opportunity_id);
    if (!opp) continue;
    const initRes = initiateStudyForOpportunity({
      mandate,
      mandate_sha256: mandateSha,
      opportunity: opp,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: input.decisionLedgerPath,
      now,
      protocol_id: item.approved_family?.protocol_id,
      selected_method: item.recommended_method ?? undefined,
    });
    if (initRes.initiated) initiated += 1;
  }

  return {
    ran: true,
    skipped_reason: null,
    opportunities_created: created,
    opportunities_suppressed: suppressed,
    studies_initiated: initiated,
    studies_advanced: advanced,
    studies_closed: closed,
    studies_skipped_checkpointed: skippedCheckpointed,
    studies_skipped_no_evidence: skippedNoEvidence,
    evaluated_study_keys: evaluatedStudyKeys,
    error: null,
  };
}
