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
  now?: Date;
  evaluateStudyStep?: (study: ResearchStudyEntry) => StudyStepResult;
}

export interface Phase3InitiationSummary {
  ran: boolean;
  skipped_reason: string | null;
  opportunities_created: number;
  opportunities_suppressed: number;
  studies_initiated: number;
  studies_advanced: number;
  studies_closed: number;
  error: string | null;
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
      error: null,
    };
  }

  const oppLedger = path.join(input.dvlDir, "opportunities.jsonl");
  const studyLedger = path.join(input.dvlDir, "studies.jsonl");

  let created = 0;
  let initiated = 0;
  let advanced = 0;
  let closed = 0;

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

  // 2. Advance existing active studies by one bounded cycle
  const preActiveStudies = getActiveStudiesFromEntries(readStudyLedger(studyLedger).studies);
  for (const activeStudy of preActiveStudies) {
    const stepRes = advanceStudyCycle({
      mandate,
      mandate_sha256: mandateSha,
      study_id: activeStudy.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: input.decisionLedgerPath,
      now,
      evaluate_step: input.evaluateStudyStep,
    });
    advanced += 1;
    if (stepRes.closed) closed += 1;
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
    error: null,
  };
}
