import {
  getSourceGovernance,
  UNVERIFIED_SOURCE_REVIEW_STATUSES,
  type FeedSourceRecord,
  type SourceReviewStatus,
} from "./feedConnectors.ts";
import type {
  ObservationDataOrigin,
  QuantitativeObservation,
  SignalRecord,
} from "./types.ts";

export type TimeSeriesBucket = "day" | "week" | "month";
export type RollingWindowDays = 7 | 14 | 30;
export type BiasFlagCode =
  | "single_source_spike"
  | "unverified_source_heavy"
  | "new_feed_onset";

export interface TimeSeriesPoint {
  bucket: string;
  start_date: string;
  end_date: string;
  count: number;
  raw_count: number;
  duplicate_count: number;
  independence_group_count: number;
  diversity_adjusted_count: number;
  mean_relevance: number;
  mean_confidence: number;
  domain_counts: Record<string, number>;
  domain_shares: Record<string, number>;
  unverified_count: number;
  unverified_share_pct: number;
  code_or_crowd_count: number;
  code_or_crowd_share_pct: number;
  top_source: string | null;
  top_source_share_pct: number;
  sources: Record<string, number>;
  new_feeds: string[];
  rolling_count: number;
  rolling_diversity_adjusted_count: number;
  rolling_relevance: number;
  bias_flags: BiasFlagCode[];
}

export interface TrendVelocity {
  slope_per_bucket: number;
  slope_per_day: number;
  intercept: number;
  r_squared: number;
  direction: "rising" | "falling" | "flat";
}

export interface FeedCoverageBiasItem {
  bucket: string;
  flags: BiasFlagCode[];
  count: number;
  diversity_adjusted_count: number;
  top_source: string | null;
  top_source_share_pct: number;
  code_or_crowd_share_pct: number;
  unverified_share_pct: number;
  new_feeds: string[];
  note: string;
}

export interface SignalTimeSeriesResult {
  bucket: TimeSeriesBucket;
  window_days: RollingWindowDays;
  rolling_window_bins: number;
  domain: string | null;
  include_residual: boolean;
  exclude_unverified: boolean;
  truncated_start: boolean;
  date_range: { start: string | null; end: string | null };
  summary: {
    total_raw_signals: number;
    total_deduplicated_signals: number;
    total_duplicates_excluded: number;
    total_buckets: number;
    non_empty_buckets: number;
    mean_count_per_bucket: number;
    mean_diversity_adjusted_per_bucket: number;
    mean_relevance: number;
    mean_confidence: number;
    distinct_sources: number;
    distinct_independence_groups: number;
    unverified_share_pct: number;
    velocity_count: TrendVelocity;
    velocity_diversity_adjusted: TrendVelocity;
  };
  available_domains: string[];
  series: TimeSeriesPoint[];
  feed_coverage_bias: FeedCoverageBiasItem[];
  methodology_note: string;
}

export interface ChangepointSignalPreview {
  id: string;
  title: string;
  source_name: string;
  classification: string;
  relevance_score: number;
  review_status: SourceReviewStatus;
}

export interface ChangepointCandidate {
  bucket: string;
  start_date: string;
  end_date: string;
  direction: "up" | "down";
  kind: "burst" | "drop" | "regime_shift";
  count: number;
  diversity_adjusted_count: number;
  baseline_mean: number;
  baseline_std: number;
  z_score: number;
  raw_z_score: number;
  cusum_score: number;
  top_domains: Array<{ domain: string; count: number; share_pct: number }>;
  top_signals: ChangepointSignalPreview[];
  bias_flags: BiasFlagCode[];
}

export interface SignalChangepointsResult {
  bucket: TimeSeriesBucket;
  window_days: RollingWindowDays;
  domain: string | null;
  exclude_unverified: boolean;
  z_threshold: number;
  cusum_threshold: number;
  total_buckets: number;
  changepoints: ChangepointCandidate[];
  methodology_note: string;
}

export interface CrossCorrelationLagPoint {
  lag_days: number;
  overlap_n: number;
  pearson_r: number | null;
  spearman_rho: number | null;
  diversity_pearson_r: number | null;
  diversity_spearman_rho: number | null;
}

export interface IndicatorOriginSummary {
  indicator_id: string;
  unit: string;
  verified_external_count: number;
  illustrative_seed_count: number;
}

export interface CrossCorrelationResult {
  status: "ok" | "insufficient_data";
  reason: string | null;
  indicator_id: string | null;
  indicator_unit: string | null;
  domain: string | null;
  data_origin: ObservationDataOrigin;
  bucket: "day" | "week";
  exclude_unverified: boolean;
  max_lag_days: number;
  lag_step_days: number;
  min_overlap: number;
  signal_buckets_total: number;
  observation_points_in_origin: number;
  observation_buckets_total: number;
  max_overlap_n: number;
  best_lag_days: number | null;
  best_pearson_r: number | null;
  best_spearman_rho: number | null;
  best_diversity_spearman_rho: number | null;
  lag_series: CrossCorrelationLagPoint[];
  aligned_preview: Array<{
    bucket: string;
    signal_count: number;
    diversity_adjusted_count: number;
    observation_value: number;
  }>;
  available_indicators: IndicatorOriginSummary[];
  available_domains: string[];
  methodology_note: string;
}

const RESIDUAL_CLASSIFICATION = "general_weak_signal";
const MAX_BINS = 400;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const ROUND2 = (n: number) => Math.round(n * 100) / 100;
const ROUND1 = (n: number) => Math.round(n * 10) / 10;

const CODE_OR_CROWD_STATUSES = new Set<string>([
  "unreviewed_code_artifact",
  "crowd_submitted_unverified",
]);

function extractIsoDate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseUtcDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

function formatUtcDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addUtcDays(dateStr: string, days: number): string {
  const dt = parseUtcDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcDate(dt);
}

function getBucketKey(dateStr: string, bucket: TimeSeriesBucket): string {
  if (bucket === "day") return dateStr;
  if (bucket === "month") return dateStr.slice(0, 7);
  // ISO week start (Monday) in UTC
  const dt = parseUtcDate(dateStr);
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + offset);
  return formatUtcDate(dt);
}

function getBucketBounds(
  bucketKey: string,
  bucket: TimeSeriesBucket
): { start: string; end: string } {
  if (bucket === "day") return { start: bucketKey, end: bucketKey };
  if (bucket === "week") {
    return { start: bucketKey, end: addUtcDays(bucketKey, 6) };
  }
  const [y, m] = bucketKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${bucketKey}-01`,
    end: `${bucketKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

function stepBucketKey(bucketKey: string, bucket: TimeSeriesBucket, step: number): string {
  if (bucket === "day") return addUtcDays(bucketKey, step);
  if (bucket === "week") return addUtcDays(bucketKey, step * 7);
  const [y, m] = bucketKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1 + step, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function generateBucketKeys(
  minDate: string,
  maxDate: string,
  bucket: TimeSeriesBucket
): { keys: string[]; truncatedStart: boolean } {
  const startKey = getBucketKey(minDate, bucket);
  const endKey = getBucketKey(maxDate, bucket);
  const allKeys: string[] = [];
  let cursor = startKey;
  let guard = 0;
  while (cursor <= endKey && guard < 20000) {
    allKeys.push(cursor);
    cursor = stepBucketKey(cursor, bucket, 1);
    guard += 1;
  }
  if (allKeys.length > MAX_BINS) {
    return {
      keys: allKeys.slice(allKeys.length - MAX_BINS),
      truncatedStart: true,
    };
  }
  return { keys: allKeys, truncatedStart: false };
}

function resolveSignalDate(signal: SignalRecord): string | null {
  return (
    extractIsoDate(signal.publication_date) ||
    extractIsoDate(signal.collection_date) ||
    extractIsoDate(signal.created_at)
  );
}

function bucketDaysApprox(bucket: TimeSeriesBucket): number {
  if (bucket === "day") return 1;
  if (bucket === "week") return 7;
  return 30.4375;
}

function computeRollingWindowBins(
  windowDays: RollingWindowDays,
  bucket: TimeSeriesBucket
): number {
  if (bucket === "day") return windowDays;
  if (bucket === "week") return Math.max(1, Math.round(windowDays / 7));
  return Math.max(1, Math.round(windowDays / 30));
}

function computeLinearVelocity(
  values: number[],
  bucket: TimeSeriesBucket
): TrendVelocity {
  const n = values.length;
  if (n < 2) {
    return {
      slope_per_bucket: 0,
      slope_per_day: 0,
      intercept: n === 1 ? ROUND3(values[0]) : 0,
      r_squared: 0,
      direction: "flat",
    };
  }
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - meanX;
    const dy = values[i] - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = meanY - slope * meanX;
  const r2 = syy === 0 ? 0 : Math.min(1, Math.max(0, (sxy * sxy) / (sxx * syy)));
  const slopePerDay = slope / bucketDaysApprox(bucket);
  const direction: TrendVelocity["direction"] =
    Math.abs(slope) < 0.01 || r2 < 0.05
      ? "flat"
      : slope > 0
        ? "rising"
        : "falling";
  return {
    slope_per_bucket: ROUND3(slope),
    slope_per_day: Math.round(slopePerDay * 10000) / 10000,
    intercept: ROUND3(intercept),
    r_squared: ROUND3(r2),
    direction,
  };
}

function deduplicateByEventCluster(signals: SignalRecord[]): {
  deduped: SignalRecord[];
  duplicatesExcluded: number;
} {
  const winners = new Map<string, SignalRecord>();
  let duplicatesExcluded = 0;

  for (const s of signals) {
    const key =
      s.event_cluster_id && s.event_cluster_id.trim()
        ? `cluster:${s.event_cluster_id.trim()}`
        : `id:${s.id}`;
    const existing = winners.get(key);
    if (!existing) {
      winners.set(key, s);
      continue;
    }
    duplicatesExcluded += 1;
    const sDate = resolveSignalDate(s) ?? "9999-99-99";
    const eDate = resolveSignalDate(existing) ?? "9999-99-99";
    const sBetter =
      s.relevance_score > existing.relevance_score ||
      (s.relevance_score === existing.relevance_score && sDate < eDate) ||
      (s.relevance_score === existing.relevance_score &&
        sDate === eDate &&
        s.id < existing.id);
    if (sBetter) {
      winners.set(key, s);
    }
  }

  return {
    deduped: [...winners.values()],
    duplicatesExcluded,
  };
}

function normalizeWindowDays(raw: number | undefined): RollingWindowDays {
  if (raw === 7 || raw === 14 || raw === 30) return raw;
  return 14;
}

function normalizeBucket(raw: string | undefined): TimeSeriesBucket {
  if (raw === "day" || raw === "week" || raw === "month") return raw;
  return "week";
}

export function normalizeDataOrigin(raw: string | null | undefined): ObservationDataOrigin {
  return raw === "verified_external" ? "verified_external" : "illustrative_seed";
}

export function getEffectiveObservationOrigin(
  obs: Pick<QuantitativeObservation, "data_origin"> | { data_origin?: string | null }
): ObservationDataOrigin {
  return obs.data_origin === "verified_external"
    ? "verified_external"
    : "illustrative_seed";
}

function computeEffectiveGroupCount(groupCounts: Map<string, number>, total: number): number {
  if (total <= 0) return 0;
  let sumSq = 0;
  for (const c of groupCounts.values()) {
    const share = c / total;
    sumSq += share * share;
  }
  return sumSq === 0 ? 0 : ROUND3(1 / sumSq);
}

interface InternalBucketState {
  key: string;
  rawSignals: SignalRecord[];
  dedupedSignals: SignalRecord[];
}

function prepareFilteredBuckets(options: {
  signals: SignalRecord[];
  bucket: TimeSeriesBucket;
  domain: string | null;
  includeResidual: boolean;
  excludeUnverified: boolean;
}): {
  availableDomains: string[];
  bucketKeys: string[];
  truncatedStart: boolean;
  bucketMap: Map<string, InternalBucketState>;
  totalRawInScope: number;
  totalDedupedInScope: number;
  totalDuplicatesExcluded: number;
} {
  const domainSet = new Set<string>();
  const scopedRaw: SignalRecord[] = [];

  for (const s of options.signals) {
    const d = resolveSignalDate(s);
    if (!d) continue;
    const gov = getSourceGovernance(s.source_name);
    if (
      options.excludeUnverified &&
      UNVERIFIED_SOURCE_REVIEW_STATUSES.has(gov.review_status)
    ) {
      continue;
    }
    const cls = s.classification || RESIDUAL_CLASSIFICATION;
    if (!options.includeResidual && cls === RESIDUAL_CLASSIFICATION) {
      continue;
    }
    domainSet.add(cls);
    if (options.domain && cls !== options.domain) {
      continue;
    }
    scopedRaw.push(s);
  }

  const { deduped, duplicatesExcluded } = deduplicateByEventCluster(scopedRaw);
  const availableDomains = [...domainSet].sort();

  if (scopedRaw.length === 0) {
    return {
      availableDomains,
      bucketKeys: [],
      truncatedStart: false,
      bucketMap: new Map(),
      totalRawInScope: 0,
      totalDedupedInScope: 0,
      totalDuplicatesExcluded: 0,
    };
  }

  let minDate = "9999-99-99";
  let maxDate = "0000-00-00";
  for (const s of scopedRaw) {
    const d = resolveSignalDate(s)!;
    if (d < minDate) minDate = d;
    if (d > maxDate) maxDate = d;
  }

  const { keys: bucketKeys, truncatedStart } = generateBucketKeys(
    minDate,
    maxDate,
    options.bucket
  );
  const bucketMap = new Map<string, InternalBucketState>();
  for (const key of bucketKeys) {
    bucketMap.set(key, { key, rawSignals: [], dedupedSignals: [] });
  }

  for (const s of scopedRaw) {
    const d = resolveSignalDate(s)!;
    const key = getBucketKey(d, options.bucket);
    bucketMap.get(key)?.rawSignals.push(s);
  }
  for (const s of deduped) {
    const d = resolveSignalDate(s)!;
    const key = getBucketKey(d, options.bucket);
    bucketMap.get(key)?.dedupedSignals.push(s);
  }

  return {
    availableDomains,
    bucketKeys,
    truncatedStart,
    bucketMap,
    totalRawInScope: scopedRaw.length,
    totalDedupedInScope: deduped.length,
    totalDuplicatesExcluded: duplicatesExcluded,
  };
}

export function buildSignalTimeSeries(options: {
  signals: SignalRecord[];
  feeds?: FeedSourceRecord[];
  bucket?: TimeSeriesBucket;
  windowDays?: RollingWindowDays;
  domain?: string | null;
  includeResidual?: boolean;
  excludeUnverified?: boolean;
}): SignalTimeSeriesResult {
  const bucket = normalizeBucket(options.bucket);
  const windowDays = normalizeWindowDays(options.windowDays);
  const rollingWindowBins = computeRollingWindowBins(windowDays, bucket);
  const domain =
    options.domain && options.domain !== "all" && options.domain.trim()
      ? options.domain.trim()
      : null;
  const includeResidual = options.includeResidual !== false;
  const excludeUnverified = options.excludeUnverified === true;

  const prep = prepareFilteredBuckets({
    signals: options.signals,
    bucket,
    domain,
    includeResidual,
    excludeUnverified,
  });

  const seenSources = new Set<string>();
  const allSources = new Set<string>();
  const allGroups = new Set<string>();
  let totalUnverified = 0;
  let relSumAll = 0;
  let confSumAll = 0;
  let countedDedupAll = 0;

  const rawPoints: TimeSeriesPoint[] = [];
  const feedCoverageBias: FeedCoverageBiasItem[] = [];

  for (let idx = 0; idx < prep.bucketKeys.length; idx += 1) {
    const key = prep.bucketKeys[idx];
    const state = prep.bucketMap.get(key)!;
    const bounds = getBucketBounds(key, bucket);
    const dedup = state.dedupedSignals;
    const count = dedup.length;
    const rawCount = state.rawSignals.length;
    const duplicateCount = Math.max(0, rawCount - count);

    const groupCounts = new Map<string, number>();
    const domainCounts: Record<string, number> = {};
    const sources: Record<string, number> = {};
    const newFeedSet = new Set<string>();

    let relSum = 0;
    let confSum = 0;
    let unverifiedCount = 0;
    let codeOrCrowdCount = 0;

    for (const s of dedup) {
      const gov = getSourceGovernance(s.source_name);
      const src = s.source_name || "unknown";
      sources[src] = (sources[src] ?? 0) + 1;
      allSources.add(src);
      groupCounts.set(
        gov.independence_group,
        (groupCounts.get(gov.independence_group) ?? 0) + 1
      );
      allGroups.add(gov.independence_group);

      if (idx > 0 && !seenSources.has(src)) {
        newFeedSet.add(src);
      }

      const cls = s.classification || RESIDUAL_CLASSIFICATION;
      domainCounts[cls] = (domainCounts[cls] ?? 0) + 1;

      relSum += Number(s.relevance_score ?? 0);
      confSum += Number(s.confidence_score ?? 0);
      if (UNVERIFIED_SOURCE_REVIEW_STATUSES.has(gov.review_status)) {
        unverifiedCount += 1;
        totalUnverified += 1;
      }
      if (CODE_OR_CROWD_STATUSES.has(gov.review_status)) {
        codeOrCrowdCount += 1;
      }
    }

    for (const src of Object.keys(sources)) {
      seenSources.add(src);
    }

    relSumAll += relSum;
    confSumAll += confSum;
    countedDedupAll += count;

    const domainShares: Record<string, number> = {};
    if (count > 0) {
      for (const [dKey, dVal] of Object.entries(domainCounts)) {
        domainShares[dKey] = ROUND1((dVal / count) * 100);
      }
    }

    const sortedSources = Object.entries(sources).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
    const topSource = sortedSources[0]?.[0] ?? null;
    const topSourceCount = sortedSources[0]?.[1] ?? 0;
    const topSourceSharePct = count > 0 ? ROUND1((topSourceCount / count) * 100) : 0;
    const unverifiedSharePct = count > 0 ? ROUND1((unverifiedCount / count) * 100) : 0;
    const codeOrCrowdSharePct = count > 0 ? ROUND1((codeOrCrowdCount / count) * 100) : 0;
    const diversityAdjustedCount = computeEffectiveGroupCount(groupCounts, count);

    const newFeeds = [...newFeedSet].sort();
    const newFeedVolume = newFeeds.reduce((acc, f) => acc + (sources[f] ?? 0), 0);

    const biasFlags: BiasFlagCode[] = [];
    if (count >= 2 && topSourceSharePct >= 60) {
      biasFlags.push("single_source_spike");
    }
    if (count >= 1 && codeOrCrowdSharePct >= 40) {
      biasFlags.push("unverified_source_heavy");
    }
    if (idx > 0 && count >= 2 && newFeedVolume / count >= 0.5) {
      biasFlags.push("new_feed_onset");
    }

    if (biasFlags.length > 0) {
      const reasons: string[] = [];
      if (biasFlags.includes("single_source_spike") && topSource) {
        reasons.push(`${topSource} accounts for ${topSourceSharePct}% of bucket volume`);
      }
      if (biasFlags.includes("unverified_source_heavy")) {
        reasons.push(
          `${codeOrCrowdSharePct}% from unreviewed_code_artifact/crowd_submitted_unverified sources`
        );
      }
      if (biasFlags.includes("new_feed_onset")) {
        reasons.push(`Newly seen feed(s) [${newFeeds.join(", ")}] drove volume onset`);
      }
      feedCoverageBias.push({
        bucket: key,
        flags: biasFlags,
        count,
        diversity_adjusted_count: diversityAdjustedCount,
        top_source: topSource,
        top_source_share_pct: topSourceSharePct,
        code_or_crowd_share_pct: codeOrCrowdSharePct,
        unverified_share_pct: unverifiedSharePct,
        new_feeds: newFeeds,
        note: reasons.join("; "),
      });
    }

    rawPoints.push({
      bucket: key,
      start_date: bounds.start,
      end_date: bounds.end,
      count,
      raw_count: rawCount,
      duplicate_count: duplicateCount,
      independence_group_count: groupCounts.size,
      diversity_adjusted_count: diversityAdjustedCount,
      mean_relevance: count > 0 ? ROUND3(relSum / count) : 0,
      mean_confidence: count > 0 ? ROUND3(confSum / count) : 0,
      domain_counts: domainCounts,
      domain_shares: domainShares,
      unverified_count: unverifiedCount,
      unverified_share_pct: unverifiedSharePct,
      code_or_crowd_count: codeOrCrowdCount,
      code_or_crowd_share_pct: codeOrCrowdSharePct,
      top_source: topSource,
      top_source_share_pct: topSourceSharePct,
      sources,
      new_feeds: newFeeds,
      rolling_count: 0,
      rolling_diversity_adjusted_count: 0,
      rolling_relevance: 0,
      bias_flags: biasFlags,
    });
  }

  // Rolling window means
  for (let i = 0; i < rawPoints.length; i += 1) {
    const startIdx = Math.max(0, i - rollingWindowBins + 1);
    const slice = rawPoints.slice(startIdx, i + 1);
    const len = slice.length;
    const sumCount = slice.reduce((a, p) => a + p.count, 0);
    const sumDiv = slice.reduce((a, p) => a + p.diversity_adjusted_count, 0);
    const nonEmpty = slice.filter((p) => p.count > 0);
    const sumRel = nonEmpty.reduce((a, p) => a + p.mean_relevance, 0);
    rawPoints[i].rolling_count = ROUND2(sumCount / len);
    rawPoints[i].rolling_diversity_adjusted_count = ROUND2(sumDiv / len);
    rawPoints[i].rolling_relevance =
      nonEmpty.length > 0 ? ROUND3(sumRel / nonEmpty.length) : 0;
  }

  const counts = rawPoints.map((p) => p.count);
  const divCounts = rawPoints.map((p) => p.diversity_adjusted_count);
  const totalBuckets = rawPoints.length;
  const nonEmptyBuckets = rawPoints.filter((p) => p.count > 0).length;

  const feedCountNote =
    options.feeds && options.feeds.length > 0
      ? ` Evaluated alongside ${options.feeds.length} configured feed source(s).`
      : "";

  return {
    bucket,
    window_days: windowDays,
    rolling_window_bins: rollingWindowBins,
    domain,
    include_residual: includeResidual,
    exclude_unverified: excludeUnverified,
    truncated_start: prep.truncatedStart,
    date_range: {
      start: rawPoints[0]?.start_date ?? null,
      end: rawPoints[rawPoints.length - 1]?.end_date ?? null,
    },
    summary: {
      total_raw_signals: prep.totalRawInScope,
      total_deduplicated_signals: prep.totalDedupedInScope,
      total_duplicates_excluded: prep.totalDuplicatesExcluded,
      total_buckets: totalBuckets,
      non_empty_buckets: nonEmptyBuckets,
      mean_count_per_bucket:
        totalBuckets > 0
          ? ROUND2(counts.reduce((a, b) => a + b, 0) / totalBuckets)
          : 0,
      mean_diversity_adjusted_per_bucket:
        totalBuckets > 0
          ? ROUND2(divCounts.reduce((a, b) => a + b, 0) / totalBuckets)
          : 0,
      mean_relevance:
        countedDedupAll > 0 ? ROUND3(relSumAll / countedDedupAll) : 0,
      mean_confidence:
        countedDedupAll > 0 ? ROUND3(confSumAll / countedDedupAll) : 0,
      distinct_sources: allSources.size,
      distinct_independence_groups: allGroups.size,
      unverified_share_pct:
        countedDedupAll > 0
          ? ROUND1((totalUnverified / countedDedupAll) * 100)
          : 0,
      velocity_count: computeLinearVelocity(counts, bucket),
      velocity_diversity_adjusted: computeLinearVelocity(divCounts, bucket),
    },
    available_domains: prep.availableDomains,
    series: rawPoints,
    feed_coverage_bias: feedCoverageBias,
    methodology_note: `Event-cluster deduplicated volume grouped by ${bucket} (${rollingWindowBins}-bin rolling window ≈ ${windowDays}d). Source-diversity-adjusted volume uses effective independence groups (1 / sum(share^2)) so single-feed bursts are attenuated.${feedCountNote}`,
  };
}

function meanAndStd(values: number[]): { mean: number; std: number } {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

export function detectSignalChangepoints(options: {
  signals: SignalRecord[];
  feeds?: FeedSourceRecord[];
  bucket?: TimeSeriesBucket;
  windowDays?: RollingWindowDays;
  domain?: string | null;
  includeResidual?: boolean;
  excludeUnverified?: boolean;
  zThreshold?: number;
  cusumThreshold?: number;
}): SignalChangepointsResult {
  const bucket = normalizeBucket(options.bucket);
  const windowDays = normalizeWindowDays(options.windowDays);
  const domain =
    options.domain && options.domain !== "all" && options.domain.trim()
      ? options.domain.trim()
      : null;
  const includeResidual = options.includeResidual !== false;
  const excludeUnverified = options.excludeUnverified === true;
  const zThreshold =
    typeof options.zThreshold === "number" && Number.isFinite(options.zThreshold)
      ? Math.max(1.0, Math.min(6.0, options.zThreshold))
      : 2.0;
  const cusumThreshold =
    typeof options.cusumThreshold === "number" && Number.isFinite(options.cusumThreshold)
      ? Math.max(1.5, Math.min(10.0, options.cusumThreshold))
      : 3.0;

  const ts = buildSignalTimeSeries({
    signals: options.signals,
    feeds: options.feeds,
    bucket,
    windowDays,
    domain,
    includeResidual,
    excludeUnverified,
  });

  if (ts.series.length < 3) {
    return {
      bucket,
      window_days: windowDays,
      domain,
      exclude_unverified: excludeUnverified,
      z_threshold: zThreshold,
      cusum_threshold: cusumThreshold,
      total_buckets: ts.series.length,
      changepoints: [],
      methodology_note:
        "At least 3 time buckets are required for deterministic z-score and CUSUM changepoint detection.",
    };
  }

  const prep = prepareFilteredBuckets({
    signals: options.signals,
    bucket,
    domain,
    includeResidual,
    excludeUnverified,
  });

  const divSeries = ts.series.map((p) => p.diversity_adjusted_count);
  const rawSeries = ts.series.map((p) => p.count);
  const globalDiv = meanAndStd(divSeries);
  const globalRaw = meanAndStd(rawSeries);

  const k = 0.5;
  let cusumPos = 0;
  let cusumNeg = 0;
  const changepoints: ChangepointCandidate[] = [];

  for (let i = 0; i < ts.series.length; i += 1) {
    const p = ts.series[i];
    // Leave-one-out baseline so an extreme burst does not mask itself
    const looDiv = divSeries.filter((_, idx) => idx !== i);
    const looRaw = rawSeries.filter((_, idx) => idx !== i);
    const baseDiv = meanAndStd(looDiv);
    const baseRaw = meanAndStd(looRaw);

    const effStdDiv = baseDiv.std > 0.05 ? baseDiv.std : Math.max(0.5, globalDiv.std);
    const effStdRaw = baseRaw.std > 0.05 ? baseRaw.std : Math.max(0.5, globalRaw.std);

    const zDiv = (p.diversity_adjusted_count - baseDiv.mean) / effStdDiv;
    const zRaw = (p.count - baseRaw.mean) / effStdRaw;

    // Global standardized value for cumulative CUSUM
    const zGlobal =
      globalDiv.std > 0.05 ? (p.diversity_adjusted_count - globalDiv.mean) / globalDiv.std : 0;
    cusumPos = Math.max(0, cusumPos + zGlobal - k);
    cusumNeg = Math.max(0, cusumNeg - zGlobal - k);

    const burstTriggered =
      Math.abs(zDiv) >= zThreshold || Math.abs(zRaw) >= zThreshold;
    const cusumUp = cusumPos >= cusumThreshold;
    const cusumDown = cusumNeg >= cusumThreshold;

    if (!burstTriggered && !cusumUp && !cusumDown) {
      continue;
    }

    const direction: "up" | "down" =
      burstTriggered
        ? (Math.abs(zDiv) >= zThreshold ? zDiv : zRaw) >= 0
          ? "up"
          : "down"
        : cusumUp
          ? "up"
          : "down";

    const kind: ChangepointCandidate["kind"] = burstTriggered
      ? direction === "up"
        ? "burst"
        : "drop"
      : "regime_shift";

    const cusumScore = ROUND2(Math.max(cusumPos, cusumNeg));
    if (cusumUp) cusumPos = 0;
    if (cusumDown) cusumNeg = 0;

    const bucketState = prep.bucketMap.get(p.bucket);
    const topSignals: ChangepointSignalPreview[] = (bucketState?.dedupedSignals ?? [])
      .slice()
      .sort(
        (a, b) =>
          b.relevance_score - a.relevance_score || a.id.localeCompare(b.id)
      )
      .slice(0, 5)
      .map((s) => ({
        id: s.id,
        title: s.title,
        source_name: s.source_name,
        classification: s.classification || RESIDUAL_CLASSIFICATION,
        relevance_score: ROUND3(Number(s.relevance_score ?? 0)),
        review_status: getSourceGovernance(s.source_name).review_status,
      }));

    const topDomains = Object.entries(p.domain_counts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
      .map(([dName, dCount]) => ({
        domain: dName,
        count: dCount,
        share_pct: p.count > 0 ? ROUND1((dCount / p.count) * 100) : 0,
      }));

    changepoints.push({
      bucket: p.bucket,
      start_date: p.start_date,
      end_date: p.end_date,
      direction,
      kind,
      count: p.count,
      diversity_adjusted_count: p.diversity_adjusted_count,
      baseline_mean: ROUND2(baseDiv.mean),
      baseline_std: ROUND2(effStdDiv),
      z_score: ROUND2(zDiv),
      raw_z_score: ROUND2(zRaw),
      cusum_score: cusumScore,
      top_domains: topDomains,
      top_signals: topSignals,
      bias_flags: [...p.bias_flags],
    });
  }

  return {
    bucket,
    window_days: windowDays,
    domain,
    exclude_unverified: excludeUnverified,
    z_threshold: zThreshold,
    cusum_threshold: cusumThreshold,
    total_buckets: ts.series.length,
    changepoints,
    methodology_note: `Deterministic leave-one-out z-score (|z| >= ${zThreshold}) and two-sided tabular CUSUM (k=0.5, h=${cusumThreshold}) on diversity-adjusted ${bucket} volume.`,
  };
}

function computePearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return null;
  return ROUND3(num / denom);
}

function averageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j += 1;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

function computeSpearman(xs: number[], ys: number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  return computePearson(averageRanks(xs), averageRanks(ys));
}

export function computeEmpiricalCrossCorrelation(options: {
  signals: SignalRecord[];
  observations: QuantitativeObservation[];
  indicatorId?: string | null;
  domain?: string | null;
  dataOrigin?: ObservationDataOrigin;
  bucket?: "day" | "week";
  maxLagDays?: number;
  lagStepDays?: number;
  minOverlap?: number;
  excludeUnverified?: boolean;
}): CrossCorrelationResult {
  const dataOrigin = normalizeDataOrigin(options.dataOrigin);
  const bucket: "day" | "week" = options.bucket === "day" ? "day" : "week";
  const excludeUnverified = options.excludeUnverified === true;
  const maxLagDays =
    typeof options.maxLagDays === "number" && Number.isFinite(options.maxLagDays)
      ? Math.max(0, Math.min(180, Math.trunc(options.maxLagDays)))
      : 60;
  const rawStep =
    typeof options.lagStepDays === "number" && Number.isFinite(options.lagStepDays)
      ? Math.max(1, Math.min(30, Math.trunc(options.lagStepDays)))
      : 7;
  const lagStepDays =
    bucket === "week" ? Math.max(7, Math.round(rawStep / 7) * 7) : rawStep;
  const minOverlap =
    typeof options.minOverlap === "number" && Number.isFinite(options.minOverlap)
      ? Math.max(3, Math.min(60, Math.trunc(options.minOverlap)))
      : 6;
  const domain =
    options.domain && options.domain !== "all" && options.domain.trim()
      ? options.domain.trim()
      : null;

  // Summarize available indicators strictly tracking verified_external vs illustrative_seed
  const indicatorMap = new Map<string, IndicatorOriginSummary>();
  for (const obs of options.observations) {
    const id = obs.indicator_id;
    if (!id) continue;
    let entry = indicatorMap.get(id);
    if (!entry) {
      entry = {
        indicator_id: id,
        unit: obs.unit || "",
        verified_external_count: 0,
        illustrative_seed_count: 0,
      };
      indicatorMap.set(id, entry);
    }
    if (getEffectiveObservationOrigin(obs) === "illustrative_seed") {
      entry.illustrative_seed_count += 1;
    } else {
      entry.verified_external_count += 1;
    }
  }
  const availableIndicators = [...indicatorMap.values()].sort((a, b) =>
    a.indicator_id.localeCompare(b.indicator_id)
  );

  // Pick requested indicator or first indicator with observations in the selected origin
  let indicatorId =
    options.indicatorId && options.indicatorId.trim()
      ? options.indicatorId.trim()
      : null;
  if (!indicatorId) {
    const candidate = availableIndicators.find((ind) =>
      dataOrigin === "illustrative_seed"
        ? ind.illustrative_seed_count > 0
        : ind.verified_external_count > 0
    );
    indicatorId = candidate?.indicator_id ?? availableIndicators[0]?.indicator_id ?? null;
  }

  const ts = buildSignalTimeSeries({
    signals: options.signals,
    bucket,
    windowDays: 14,
    domain,
    includeResidual: true,
    excludeUnverified,
  });

  // Strictly isolate observations by requested data_origin (NEVER mix!)
  const originObs = options.observations.filter((obs) => {
    if (getEffectiveObservationOrigin(obs) !== dataOrigin) return false;
    if (indicatorId && obs.indicator_id !== indicatorId) return false;
    return extractIsoDate(obs.observed_date) !== null && Number.isFinite(obs.value);
  });

  const obsBucketAgg = new Map<string, { sum: number; count: number }>();
  for (const obs of originObs) {
    const d = extractIsoDate(obs.observed_date)!;
    const key = getBucketKey(d, bucket);
    const prev = obsBucketAgg.get(key) ?? { sum: 0, count: 0 };
    prev.sum += Number(obs.value);
    prev.count += 1;
    obsBucketAgg.set(key, prev);
  }
  const obsByBucket = new Map<string, number>();
  for (const [key, v] of obsBucketAgg.entries()) {
    obsByBucket.set(key, v.sum / v.count);
  }

  const signalByBucket = new Map<
    string,
    { count: number; diversityAdjusted: number }
  >();
  for (const p of ts.series) {
    signalByBucket.set(p.bucket, {
      count: p.count,
      diversityAdjusted: p.diversity_adjusted_count,
    });
  }

  const indicatorMeta = indicatorId ? indicatorMap.get(indicatorId) : undefined;
  const lagSeries: CrossCorrelationLagPoint[] = [];
  const alignedPreview: CrossCorrelationResult["aligned_preview"] = [];

  for (let lag = -maxLagDays; lag <= maxLagDays; lag += lagStepDays) {
    const bucketShift = bucket === "week" ? Math.round(lag / 7) : lag;
    const sigCounts: number[] = [];
    const sigDivCounts: number[] = [];
    const obsVals: number[] = [];

    for (const [sigBucket, sigVal] of signalByBucket.entries()) {
      const targetObsBucket = stepBucketKey(sigBucket, bucket, bucketShift);
      const obsVal = obsByBucket.get(targetObsBucket);
      if (obsVal === undefined) continue;
      sigCounts.push(sigVal.count);
      sigDivCounts.push(sigVal.diversityAdjusted);
      obsVals.push(obsVal);
      if (lag === 0) {
        alignedPreview.push({
          bucket: sigBucket,
          signal_count: sigVal.count,
          diversity_adjusted_count: sigVal.diversityAdjusted,
          observation_value: ROUND3(obsVal),
        });
      }
    }

    const overlapN = obsVals.length;
    const hasEnough = overlapN >= minOverlap;
    lagSeries.push({
      lag_days: lag,
      overlap_n: overlapN,
      pearson_r: hasEnough ? computePearson(sigCounts, obsVals) : null,
      spearman_rho: hasEnough ? computeSpearman(sigCounts, obsVals) : null,
      diversity_pearson_r: hasEnough ? computePearson(sigDivCounts, obsVals) : null,
      diversity_spearman_rho: hasEnough
        ? computeSpearman(sigDivCounts, obsVals)
        : null,
    });
  }

  alignedPreview.sort((a, b) => a.bucket.localeCompare(b.bucket));

  const maxOverlapN = lagSeries.reduce((m, l) => Math.max(m, l.overlap_n), 0);
  const validLags = lagSeries.filter(
    (l) => l.overlap_n >= minOverlap && (l.spearman_rho !== null || l.pearson_r !== null)
  );

  let status: CrossCorrelationResult["status"] = "ok";
  let reason: string | null = null;
  let bestLag: CrossCorrelationLagPoint | null = null;

  if (!indicatorId) {
    status = "insufficient_data";
    reason = `No quantitative observations available for data_origin=${dataOrigin}.`;
  } else if (originObs.length === 0) {
    status = "insufficient_data";
    reason = `Indicator "${indicatorId}" has 0 observations with data_origin=${dataOrigin}. (${dataOrigin === "verified_external" ? "Illustrative seed rows are strictly excluded from verified metrics." : "No illustrative seed rows logged."})`;
  } else if (validLags.length === 0) {
    status = "insufficient_data";
    reason =
      maxOverlapN < minOverlap
        ? `Insufficient overlapping ${bucket} buckets between signal series and "${indicatorId}" (${dataOrigin}): max overlap ${maxOverlapN} < threshold ${minOverlap}.`
        : `Overlapping buckets (${maxOverlapN}) exist, but signal or observation variance is zero across all lags.`;
  } else {
    bestLag = validLags.slice().sort((a, b) => {
      const scoreA = Math.abs(a.spearman_rho ?? a.pearson_r ?? 0);
      const scoreB = Math.abs(b.spearman_rho ?? b.pearson_r ?? 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return Math.abs(a.lag_days) - Math.abs(b.lag_days);
    })[0];
  }

  return {
    status,
    reason,
    indicator_id: indicatorId,
    indicator_unit: indicatorMeta?.unit ?? null,
    domain,
    data_origin: dataOrigin,
    bucket,
    exclude_unverified: excludeUnverified,
    max_lag_days: maxLagDays,
    lag_step_days: lagStepDays,
    min_overlap: minOverlap,
    signal_buckets_total: ts.series.length,
    observation_points_in_origin: originObs.length,
    observation_buckets_total: obsByBucket.size,
    max_overlap_n: maxOverlapN,
    best_lag_days: bestLag?.lag_days ?? null,
    best_pearson_r: bestLag?.pearson_r ?? null,
    best_spearman_rho: bestLag?.spearman_rho ?? null,
    best_diversity_spearman_rho: bestLag?.diversity_spearman_rho ?? null,
    lag_series: lagSeries,
    aligned_preview: alignedPreview.slice(-24),
    available_indicators: availableIndicators,
    available_domains: ts.available_domains,
    methodology_note: `Strict origin isolation: using ONLY data_origin="${dataOrigin}" observations (never mixing verified_external and illustrative_seed). Positive lag_days means signal volume leads the empirical indicator. Gate: insufficient_data when overlap_n < ${minOverlap}.`,
  };
}
