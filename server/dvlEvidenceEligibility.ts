import { evidenceTime } from "./evidenceTime.ts";
import { resolveFeedId } from "./eventDeduplicator.ts";
import { getSourceGovernance } from "./feedConnectors.ts";
import { isIllustrativeSeedSignal } from "./illustrativeSeedSignals.ts";
import type { SignalRecord } from "./types.ts";

export const ELIGIBILITY_VERSION = "dvl-evidence-v2";

export interface EvidenceWindow {
  startMs: number;
  endMs: number;
  cutoffMs: number;
  panelIds: ReadonlySet<string>;
}

export interface EvidenceRecordCandidate {
  data_origin?: string | null;
  source_url?: string | null;
  source_name?: string | null;
  ontology_status?: string | null;
  metadata?: Record<string, unknown> | null;
}

export type EvidenceRecordDecision =
  | "illustrative_seed"
  | "generated"
  | "unverified_origin"
  | "outside_panel"
  | "invalid_source"
  | "quarantined"
  | "blocked_source"
  | "eligible";

export type WeeklyEvidenceDecision =
  | EvidenceRecordDecision
  | "invalid_publication"
  | "outside_week"
  | "invalid_collection"
  | "collected_before_publication"
  | "collected_after_cutoff";

const BLOCKED_REVIEW_STATUSES = new Set<string>(["quarantined", "rejected"]);

/**
 * Single shared source of truth for non-windowed DVL evidence record eligibility
 * across D0 snapshot freezing, D2 topic discovery, D3 hypothesis citations, and
 * D4 trend/sensitivity enrichment.
 */
export function classifyEvidenceRecordEligibility(
  signal: EvidenceRecordCandidate,
  options: {
    panelIds?: ReadonlySet<string>;
    requireSourceUrl?: boolean;
    extraFeedIds?: string[];
  } = {},
): EvidenceRecordDecision {
  const meta = (signal.metadata ?? {}) as Record<string, unknown>;
  if (isIllustrativeSeedSignal(signal)) return "illustrative_seed";
  if (
    meta.oasios_generated === true ||
    meta.origin === "oasios_generated" ||
    signal.data_origin === "oasios_generated" ||
    signal.data_origin === "inference_hypothesis"
  ) {
    return "generated";
  }
  const connector =
    meta.collection_method === "feed_connector" &&
    typeof meta.feed_id === "string" &&
    meta.feed_id.trim().length > 0;
  if (
    signal.data_origin !== "verified_external" &&
    !(signal.data_origin === undefined && connector)
  ) {
    return "unverified_origin";
  }
  const feed = resolveFeedId(signal as SignalRecord);
  if (options.panelIds && (!feed || !options.panelIds.has(feed))) {
    return "outside_panel";
  }
  const requireSourceUrl = options.requireSourceUrl ?? true;
  if (
    requireSourceUrl &&
    (!signal.source_name?.trim() ||
      !signal.source_url ||
      !URL.canParse(signal.source_url) ||
      !["https:", "http:"].includes(new URL(signal.source_url).protocol))
  ) {
    return "invalid_source";
  }
  if (
    signal.ontology_status === "quarantined" ||
    meta.ontology_status === "quarantined"
  ) {
    return "quarantined";
  }
  const statuses: unknown[] = [
    meta.source_review_status,
    meta.review_status,
  ];
  if (signal.source_name?.trim()) {
    statuses.push(getSourceGovernance(signal.source_name).review_status);
  }
  if (feed) {
    statuses.push(getSourceGovernance(feed).review_status);
  }
  for (const extraFeedId of options.extraFeedIds ?? []) {
    if (extraFeedId?.trim()) {
      statuses.push(getSourceGovernance(extraFeedId).review_status);
    }
  }
  if (statuses.some((status) => typeof status === "string" && BLOCKED_REVIEW_STATUSES.has(status))) {
    return "blocked_source";
  }
  return "eligible";
}

export function classifyWeeklyEvidence(
  signal: SignalRecord,
  window: EvidenceWindow,
): WeeklyEvidenceDecision {
  const base = classifyEvidenceRecordEligibility(signal, {
    panelIds: window.panelIds,
    requireSourceUrl: true,
  });
  if (base !== "eligible") return base;
  const published = evidenceTime(signal.publication_date, true);
  if (!Number.isFinite(published)) return "invalid_publication";
  if (published < window.startMs || published > window.endMs) return "outside_week";
  const collected = evidenceTime(signal.collection_date);
  if (!Number.isFinite(collected)) return "invalid_collection";
  if (collected < published) return "collected_before_publication";
  if (collected > window.cutoffMs) return "collected_after_cutoff";
  return "eligible";
}

export type EvidenceCounts = Partial<Record<WeeklyEvidenceDecision, number>>;
