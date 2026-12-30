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

export function classifyWeeklyEvidence(signal: SignalRecord, window: EvidenceWindow) {
  const meta = signal.metadata ?? {};
  if (isIllustrativeSeedSignal(signal)) return "illustrative_seed";
  if (meta.oasios_generated === true || meta.origin === "oasios_generated") return "generated";
  const connector = meta.collection_method === "feed_connector" && typeof meta.feed_id === "string" && meta.feed_id.trim();
  if (signal.data_origin !== "verified_external" && !(signal.data_origin === undefined && connector)) {
    return "unverified_origin";
  }
  const feed = resolveFeedId(signal);
  if (!feed || !window.panelIds.has(feed)) return "outside_panel";
  if (!signal.source_name?.trim() || !signal.source_url || !URL.canParse(signal.source_url) ||
      !["https:", "http:"].includes(new URL(signal.source_url).protocol)) return "invalid_source";
  if (signal.ontology_status === "quarantined" || meta.ontology_status === "quarantined") return "quarantined";
  const statuses = [meta.source_review_status, meta.review_status,
    getSourceGovernance(signal.source_name).review_status, getSourceGovernance(feed).review_status];
  if (statuses.some(status => status === "quarantined" || status === "rejected")) return "blocked_source";
  const published = evidenceTime(signal.publication_date, true);
  if (!Number.isFinite(published)) return "invalid_publication";
  if (published < window.startMs || published > window.endMs) return "outside_week";
  const collected = evidenceTime(signal.collection_date);
  if (!Number.isFinite(collected)) return "invalid_collection";
  if (collected < published) return "collected_before_publication";
  if (collected > window.cutoffMs) return "collected_after_cutoff";
  return "eligible";
}

export type EvidenceCounts = Partial<Record<ReturnType<typeof classifyWeeklyEvidence>, number>>;
