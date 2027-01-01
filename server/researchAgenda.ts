import {
  findApprovedStudyFamily,
  type ApprovedStudyFamily,
  type ResearchMandateV1,
} from "./researchMandate.ts";
import {
  getLatestOpportunitiesFromEntries,
  type ResearchOpportunityEntry,
} from "./researchOpportunityStore.ts";
import {
  getActiveStudiesFromEntries,
  type ResearchStudyEntry,
} from "./researchStudyStore.ts";

export interface AgendaItem {
  opportunity_id: string;
  trigger_key: string;
  family: ResearchOpportunityEntry["family"];
  status: ResearchOpportunityEntry["status"];
  gap_summary: string;
  source_refs: ResearchOpportunityEntry["source_refs"];
  rank: number | null;
  score: number;
  raw_product: number;
  severity: number;
  persistence_weeks: number;
  evidence_completeness: number;
  disposition: "initiate" | "queued" | "deferred";
  disposition_reason: string;
  approved_family: ApprovedStudyFamily | null;
  recommended_method: string | null;
  recommended_max_cycles: number | null;
}

export interface ResearchAgendaPlan {
  mandate_id: string;
  mandate_version: number;
  mandate_sha256: string;
  max_active_studies: number;
  max_cycles_per_study: number;
  active_study_count: number;
  remaining_slots: number;
  selected_to_initiate: AgendaItem[];
  queued: AgendaItem[];
  deferred: AgendaItem[];
}

export interface BuildAgendaInput {
  mandate: ResearchMandateV1;
  mandate_sha256: string;
  opportunities: readonly ResearchOpportunityEntry[];
  studies: readonly ResearchStudyEntry[];
}

const DEFAULT_MAX_ACTIVE_STUDIES = 0;
const DEFAULT_MAX_CYCLES_PER_STUDY = 4;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Computes the deterministic, inspectable Phase 3 agenda score from
 * severity * persistence_weeks * evidence_completeness.
 * Returns both the raw product and the bounded [0, 1] score (persistence capped at 4 weeks).
 */
export function computeAgendaScore(priority: ResearchOpportunityEntry["priority"]): {
  raw_product: number;
  score: number;
} {
  const severity = clamp01(priority.severity);
  const persistence = Math.max(1, Math.floor(priority.persistence_weeks));
  const completeness = clamp01(priority.evidence_completeness);
  const raw_product = round4(severity * persistence * completeness);
  const score = round4(clamp01(severity * Math.min(1, persistence / 4) * completeness));
  return { raw_product, score };
}

/**
 * Builds a deterministic, mandate-bounded research agenda from the opportunity
 * and study ledgers. Ranks open/queued opportunities by inspectable score,
 * defers unapproved families, and caps newly selected initiations at
 * max_active_studies - active_study_count.
 */
export function buildResearchAgenda(input: BuildAgendaInput): ResearchAgendaPlan {
  const maxActiveStudies =
    input.mandate.resource_budgets.max_active_studies ?? DEFAULT_MAX_ACTIVE_STUDIES;
  const maxCyclesPerStudy =
    input.mandate.resource_budgets.max_cycles_per_study ?? DEFAULT_MAX_CYCLES_PER_STUDY;

  const activeStudies = getActiveStudiesFromEntries(input.studies);
  const activeOpportunityIds = new Set(activeStudies.map((s) => s.opportunity_id));
  const remainingSlots = Math.max(0, maxActiveStudies - activeStudies.length);

  const latestOpportunities = getLatestOpportunitiesFromEntries(input.opportunities).filter(
    (opp) =>
      (opp.status === "open" || opp.status === "queued") &&
      !activeOpportunityIds.has(opp.opportunity_id)
  );

  const scored = latestOpportunities.map((opp) => {
    const { raw_product, score } = computeAgendaScore(opp.priority);
    const approved = findApprovedStudyFamily(input.mandate, opp.family);
    const hasVerifiedRefs =
      opp.source_refs.length > 0 &&
      opp.source_refs.every((r) => /^[a-f0-9]{64}$/.test(r.sha256));
    return { opp, raw_product, score, approved, hasVerifiedRefs };
  });

  // Deterministic ordering: score desc, raw_product desc, persistence desc, trigger_key asc.
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.raw_product !== a.raw_product) return b.raw_product - a.raw_product;
    if (b.opp.priority.persistence_weeks !== a.opp.priority.persistence_weeks) {
      return b.opp.priority.persistence_weeks - a.opp.priority.persistence_weeks;
    }
    return a.opp.trigger_key.localeCompare(b.opp.trigger_key);
  });

  const selected_to_initiate: AgendaItem[] = [];
  const queued: AgendaItem[] = [];
  const deferred: AgendaItem[] = [];
  let rank = 1;

  for (const row of scored) {
    const baseItem = {
      opportunity_id: row.opp.opportunity_id,
      trigger_key: row.opp.trigger_key,
      family: row.opp.family,
      status: row.opp.status,
      gap_summary: row.opp.gap_summary,
      source_refs: row.opp.source_refs,
      score: row.score,
      raw_product: row.raw_product,
      severity: row.opp.priority.severity,
      persistence_weeks: row.opp.priority.persistence_weeks,
      evidence_completeness: row.opp.priority.evidence_completeness,
      approved_family: row.approved,
    };

    if (!row.hasVerifiedRefs) {
      deferred.push({
        ...baseItem,
        rank: null,
        disposition: "deferred",
        disposition_reason: "unverified_source_refs",
        recommended_method: null,
        recommended_max_cycles: null,
      });
      continue;
    }

    if (!row.approved || row.approved.allowed_methods.length === 0) {
      deferred.push({
        ...baseItem,
        rank: null,
        disposition: "deferred",
        disposition_reason: "unapproved_family",
        recommended_method: null,
        recommended_max_cycles: null,
      });
      continue;
    }

    const recommendedMethod = row.approved.allowed_methods[0];
    const recommendedMaxCycles = Math.min(
      maxCyclesPerStudy,
      row.approved.max_cycles ?? maxCyclesPerStudy
    );

    if (selected_to_initiate.length < remainingSlots) {
      selected_to_initiate.push({
        ...baseItem,
        rank,
        disposition: "initiate",
        disposition_reason: "authorized_within_budget",
        recommended_method: recommendedMethod,
        recommended_max_cycles: recommendedMaxCycles,
      });
    } else {
      queued.push({
        ...baseItem,
        rank,
        disposition: "queued",
        disposition_reason: "max_active_studies_reached",
        recommended_method: recommendedMethod,
        recommended_max_cycles: recommendedMaxCycles,
      });
    }
    rank += 1;
  }

  return {
    mandate_id: input.mandate.mandate_id,
    mandate_version: input.mandate.mandate_version,
    mandate_sha256: input.mandate_sha256,
    max_active_studies: maxActiveStudies,
    max_cycles_per_study: maxCyclesPerStudy,
    active_study_count: activeStudies.length,
    remaining_slots: remainingSlots,
    selected_to_initiate,
    queued,
    deferred,
  };
}
