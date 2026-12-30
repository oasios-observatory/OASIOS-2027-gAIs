import crypto from "node:crypto";
import { getPanelEntryByFeedId, type SourcePanelV1 } from "./sourcePanel.ts";
import type { SignalRecord } from "./types.ts";

export const DEDUP_VERSION = "dvl-dedup-v1";
const DEFAULT_WINDOW_HOURS = 72;
const DEFAULT_JACCARD_THRESHOLD = 0.6;

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
]);

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "for",
  "on",
  "at",
  "by",
  "with",
  "from",
  "as",
  "is",
  "are",
  "be",
  "new",
]);

export interface EventCluster {
  event_cluster_id: string;
  representative_signal_id: string;
  canonical_url: string | null;
  member_signal_ids: string[];
  independent_root_domains: string[];
  independent_source_count: number;
  excluded_digest_member_ids: string[];
  earliest_publication_date: string | null;
}

export interface EventDeduplicationResult {
  dedup_version: string;
  raw_signal_count: number;
  deduplicated_event_count: number;
  dedup_ratio: number | null;
  clusters: EventCluster[];
}

export function canonicalizeUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.searchParams.sort();
    let pathname = parsed.pathname.replace(/\/+$/, "");
    if (!pathname) pathname = "/";
    parsed.pathname = pathname;
    const out = parsed.toString();
    return pathname === "/" && !parsed.search ? out.replace(/\/$/, "") : out;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

export function tokenizeTitle(title: string): Set<string> {
  // Preserve Unicode letters/digits so Cyrillic, Arabic, Greek, and accented Latin titles cluster.
  // Follow-up: add character n-gram fallback for spaceless CJK scripts (Chinese/Japanese).
  const cleaned = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));
  return new Set(cleaned);
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function parseTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function resolveFeedId(signal: SignalRecord): string | null {
  const meta = signal.metadata as Record<string, unknown> | undefined;
  const direct = (signal as SignalRecord & { source_feed_id?: string }).source_feed_id;
  const ids = [meta?.feed_id, direct].filter(id => id !== undefined);
  if (ids.length) {
    if (ids.some(id => typeof id !== "string" || !id.trim())) return null;
    const unique = new Set(ids.map(id => String(id).trim()));
    return unique.size === 1 ? [...unique][0] : null;
  }
  if (typeof signal.source_name === "string" && signal.source_name.trim()) {
    return signal.source_name.trim();
  }
  return null;
}

function extractRootDomainFallback(canonicalUrl: string | null): string | null {
  if (!canonicalUrl) return null;
  try {
    return new URL(canonicalUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Clusters cross-source syndicated/rewritten reports into deterministic
 * event_cluster_id entries using canonical URL equality and title Jaccard
 * similarity within a configurable UTC publication window (±72h default).
 */
export function clusterEvents(
  signals: SignalRecord[],
  panel?: SourcePanelV1,
  options?: {
    windowHours?: number;
    jaccardThreshold?: number;
  }
): EventDeduplicationResult {
  const windowMs = (options?.windowHours ?? DEFAULT_WINDOW_HOURS) * 60 * 60 * 1000;
  const threshold = options?.jaccardThreshold ?? DEFAULT_JACCARD_THRESHOLD;
  const panelMap = panel ? getPanelEntryByFeedId(panel) : null;

  // Sort deterministically by publication timestamp then signal id.
  const ordered = [...signals].sort((a, b) => {
    const ta = parseTimestampMs(a.publication_date) ?? 0;
    const tb = parseTimestampMs(b.publication_date) ?? 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const groups: Array<{
    members: SignalRecord[];
    urls: Set<string>;
    tokens: Set<string>[];
    times: number[];
  }> = [];

  for (const sig of ordered) {
    const cUrl = canonicalizeUrl(sig.source_url);
    const tokens = tokenizeTitle(sig.title ?? "");
    const tMs = parseTimestampMs(sig.publication_date) ?? parseTimestampMs(sig.collection_date) ?? 0;

    let matchedIdx = -1;
    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i];
      if (cUrl && g.urls.has(cUrl)) {
        matchedIdx = i;
        break;
      }
      const withinWindow = g.times.some((gt) => Math.abs(gt - tMs) <= windowMs);
      if (!withinWindow) continue;
      const similar = g.tokens.some((gtok) => jaccardSimilarity(gtok, tokens) >= threshold);
      if (similar) {
        matchedIdx = i;
        break;
      }
    }

    if (matchedIdx >= 0) {
      groups[matchedIdx].members.push(sig);
      if (cUrl) groups[matchedIdx].urls.add(cUrl);
      groups[matchedIdx].tokens.push(tokens);
      groups[matchedIdx].times.push(tMs);
    } else {
      groups.push({
        members: [sig],
        urls: new Set(cUrl ? [cUrl] : []),
        tokens: [tokens],
        times: [tMs],
      });
    }
  }

  const clusters: EventCluster[] = groups.map((g) => {
    const sortedIds = g.members.map((m) => m.id).sort();
    const clusterHash = crypto
      .createHash("sha256")
      .update(`${DEDUP_VERSION}|${sortedIds.join("|")}`)
      .digest("hex")
      .slice(0, 16);

    const domainSet = new Set<string>();
    const excludedDigestIds: string[] = [];

    for (const m of g.members) {
      const feedId = resolveFeedId(m);
      const entry = feedId && panelMap ? panelMap.get(feedId) : undefined;
      if (entry?.is_digest_or_aggregator) {
        excludedDigestIds.push(m.id);
        continue;
      }
      const domain =
        entry?.root_domain ?? extractRootDomainFallback(canonicalizeUrl(m.source_url));
      if (domain) domainSet.add(domain.toLowerCase());
    }

    const rep = g.members[0];
    return {
      event_cluster_id: `evt-${clusterHash}`,
      representative_signal_id: rep.id,
      canonical_url: canonicalizeUrl(rep.source_url),
      member_signal_ids: sortedIds,
      independent_root_domains: [...domainSet].sort(),
      independent_source_count: domainSet.size,
      excluded_digest_member_ids: excludedDigestIds.sort(),
      earliest_publication_date: rep.publication_date,
    };
  });

  const rawCount = signals.length;
  const dedupCount = clusters.length;
  return {
    dedup_version: DEDUP_VERSION,
    raw_signal_count: rawCount,
    deduplicated_event_count: dedupCount,
    dedup_ratio: rawCount > 0 ? Number((dedupCount / rawCount).toFixed(4)) : null,
    clusters,
  };
}
