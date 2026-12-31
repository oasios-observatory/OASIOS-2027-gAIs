import { classifyEvidenceRecordEligibility } from "./dvlEvidenceEligibility.ts";
import { getPanelEntryByFeedId, type SourcePanelV1 } from "./sourcePanel.ts";

export const DEFAULT_MIN_NON_WHITESPACE_CHARS = 80;

export const DEFAULT_BOILERPLATE_PATTERNS: RegExp[] = [
  /subscribe to continue reading/i,
  /please log in to view/i,
  /enable javascript to view/i,
  /access denied\s*[—:-]?\s*you do not have permission/i,
  /sign in to read the full/i,
  /this content is available to subscribers only/i,
];

export type NoiseDropReason =
  | "illustrative_seed"
  | "oasios_generated"
  | "unverified_origin"
  | "quarantined"
  | "blocked_source"
  | "digest_only"
  | "too_short"
  | "boilerplate_stub";

export interface TopicCandidateInput {
  event_cluster_id: string;
  title: string;
  description: string;
  canonical_url?: string | null;
  independent_root_domains: string[];
  independent_source_count: number;
  member_feed_ids?: string[];
  categories?: string[];
  data_origin?: string;
  oasios_generated?: boolean;
  origin?: string;
  source_name?: string;
  ontology_status?: string;
  review_status?: string;
  source_review_status?: string;
  collection_method?: string;
}

export interface DroppedEventRecord {
  event_cluster_id: string;
  reason: NoiseDropReason;
  detail: string;
}

export interface NoiseFilterSummary {
  total_input: number;
  eligible_count: number;
  dropped_count: number;
  by_reason: Record<NoiseDropReason, number>;
}

export interface NoiseFilterResult {
  eligible: TopicCandidateInput[];
  dropped: DroppedEventRecord[];
  summary: NoiseFilterSummary;
}

export function getDigestDomains(panel: SourcePanelV1): Set<string> {
  const digestDomains = new Set<string>();
  const primaryDomains = new Set<string>();
  for (const entry of panel.sources) {
    const domain = entry.root_domain.trim().toLowerCase();
    if (entry.is_digest_or_aggregator) digestDomains.add(domain);
    else primaryDomains.add(domain);
  }
  // Only treat a domain as strictly digest-only if no primary source shares it
  // (e.g. huggingface.co hosts both primary huggingface_blog and digest huggingface_papers).
  const exclusiveDigest = new Set<string>();
  for (const d of digestDomains) {
    if (!primaryDomains.has(d)) exclusiveDigest.add(d);
  }
  return exclusiveDigest;
}

export function getIndependentPrimaryDomains(
  event: TopicCandidateInput,
  panel: SourcePanelV1
): string[] {
  const byFeed = getPanelEntryByFeedId(panel);
  const exclusiveDigestDomains = getDigestDomains(panel);
  const feedIds = event.member_feed_ids ?? [];

  const domains = new Set<string>();
  if (feedIds.length > 0) {
    let sawKnownFeed = false;
    for (const fid of feedIds) {
      const entry = byFeed.get(fid);
      if (entry) {
        sawKnownFeed = true;
        if (!entry.is_digest_or_aggregator) {
          domains.add(entry.root_domain.trim().toLowerCase());
        }
      }
    }
    if (sawKnownFeed) {
      return [...domains].sort();
    }
  }

  for (const rawDomain of event.independent_root_domains) {
    const norm = rawDomain.trim().toLowerCase();
    if (!norm) continue;
    if (exclusiveDigestDomains.has(norm)) continue;
    domains.add(norm);
  }
  return [...domains].sort();
}

export function filterEventsForTopicDiscovery(
  events: TopicCandidateInput[],
  panel: SourcePanelV1,
  options: {
    minNonWhitespaceChars?: number;
    boilerplatePatterns?: RegExp[];
  } = {}
): NoiseFilterResult {
  const minChars = options.minNonWhitespaceChars ?? DEFAULT_MIN_NON_WHITESPACE_CHARS;
  const patterns = options.boilerplatePatterns ?? DEFAULT_BOILERPLATE_PATTERNS;

  const eligible: TopicCandidateInput[] = [];
  const dropped: DroppedEventRecord[] = [];
  const byReason: Record<NoiseDropReason, number> = {
    illustrative_seed: 0,
    oasios_generated: 0,
    unverified_origin: 0,
    quarantined: 0,
    blocked_source: 0,
    digest_only: 0,
    too_short: 0,
    boilerplate_stub: 0,
  };

  for (const event of events) {
    const primaryFeedId = event.member_feed_ids?.[0];
    const eligibility = classifyEvidenceRecordEligibility(
      {
        data_origin: event.data_origin,
        source_url: event.canonical_url,
        source_name: event.source_name,
        ontology_status: event.ontology_status,
        metadata: {
          oasios_generated: event.oasios_generated,
          origin: event.origin,
          review_status: event.review_status,
          source_review_status: event.source_review_status,
          collection_method: event.collection_method,
          feed_id: primaryFeedId,
        },
      },
      {
        requireSourceUrl: false,
        extraFeedIds: event.member_feed_ids,
      },
    );

    if (eligibility !== "eligible") {
      const reasonMap: Record<string, { reason: NoiseDropReason; detail: string }> = {
        illustrative_seed: {
          reason: "illustrative_seed",
          detail: "Excluded illustrative seed record before topic clustering.",
        },
        generated: {
          reason: "oasios_generated",
          detail: "Excluded OASIOS-generated artifact before topic clustering.",
        },
        unverified_origin: {
          reason: "unverified_origin",
          detail: `Excluded record with non-verified data_origin (${event.data_origin ?? "missing"}).`,
        },
        quarantined: {
          reason: "quarantined",
          detail: "Excluded quarantined record before topic clustering.",
        },
        blocked_source: {
          reason: "blocked_source",
          detail: "Excluded record from quarantined or rejected source before topic clustering.",
        },
      };
      const mapped = reasonMap[eligibility] ?? {
        reason: "unverified_origin" as NoiseDropReason,
        detail: `Excluded record failing evidence eligibility (${eligibility}).`,
      };
      byReason[mapped.reason] += 1;
      dropped.push({
        event_cluster_id: event.event_cluster_id,
        reason: mapped.reason,
        detail: mapped.detail,
      });
      continue;
    }

    const primaryDomains = getIndependentPrimaryDomains(event, panel);
    if (event.independent_source_count <= 0 || primaryDomains.length === 0) {
      byReason.digest_only += 1;
      dropped.push({
        event_cluster_id: event.event_cluster_id,
        reason: "digest_only",
        detail: "No independent non-digest primary source remained after aggregator exclusion.",
      });
      continue;
    }

    const combinedText = `${event.title ?? ""} ${event.description ?? ""}`.trim();
    const nonWsLength = combinedText.replace(/\s+/g, "").length;
    if (nonWsLength < minChars) {
      byReason.too_short += 1;
      dropped.push({
        event_cluster_id: event.event_cluster_id,
        reason: "too_short",
        detail: `Non-whitespace length (${nonWsLength}) < minimum (${minChars}).`,
      });
      continue;
    }

    const matchedPattern = patterns.find((re) => re.test(combinedText));
    if (matchedPattern) {
      byReason.boilerplate_stub += 1;
      dropped.push({
        event_cluster_id: event.event_cluster_id,
        reason: "boilerplate_stub",
        detail: `Matched paywall/boilerplate deny pattern ${matchedPattern.toString()}.`,
      });
      continue;
    }

    eligible.push(event);
  }

  return {
    eligible,
    dropped,
    summary: {
      total_input: events.length,
      eligible_count: eligible.length,
      dropped_count: dropped.length,
      by_reason: byReason,
    },
  };
}
