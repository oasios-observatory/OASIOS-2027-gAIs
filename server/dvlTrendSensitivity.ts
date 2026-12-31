import { classifyEvidenceRecordEligibility } from "./dvlEvidenceEligibility.ts";
import {
  buildSignalTimeSeries,
  type BiasFlagCode,
  type TrendVelocity,
} from "./timeSeriesEngine.ts";
import { getPanelEntryByFeedId, type SourcePanelV1 } from "./sourcePanel.ts";
import type { SignalRecord } from "./types.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export const LOSO_SLOPE_DELTA_RATIO_THRESHOLD = 0.5;

export interface SourceSensitivityEntry {
  source_key: string;
  feed_ids: string[];
  root_domain: string;
  dropped_signal_count: number;
  remaining_signal_count: number;
  slope_without_source: number;
  slope_delta: number;
  relative_slope_shift: number | null;
  direction_without_source: TrendVelocity["direction"];
  direction_flipped: boolean;
  sensitive: boolean;
}

export interface LeaveOneSourceOutResult {
  full_slope_per_week: number;
  full_direction: TrendVelocity["direction"];
  sources_evaluated: number;
  single_source_sensitive: boolean;
  sensitive_sources: string[];
  per_source: SourceSensitivityEntry[];
  bias_flags: BiasFlagCode[];
}

function resolveSignalSource(
  signal: SignalRecord,
  panelMap: Map<string, { feed_id: string; root_domain: string; is_digest_or_aggregator: boolean }> | null
): { source_key: string; feed_id: string; root_domain: string; is_digest: boolean } {
  const meta = signal.metadata as Record<string, unknown> | undefined;
  const rawFeedId =
    meta && typeof meta.feed_id === "string" && meta.feed_id.trim()
      ? meta.feed_id.trim()
      : typeof signal.source_name === "string" && signal.source_name.trim()
        ? signal.source_name.trim()
        : "unknown";

  const entry = panelMap?.get(rawFeedId);
  if (entry) {
    return {
      source_key: entry.root_domain.toLowerCase(),
      feed_id: entry.feed_id,
      root_domain: entry.root_domain.toLowerCase(),
      is_digest: entry.is_digest_or_aggregator,
    };
  }

  let fallbackDomain = rawFeedId.toLowerCase();
  if (typeof signal.source_url === "string" && signal.source_url.trim()) {
    try {
      fallbackDomain = new URL(signal.source_url).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      // Keep source_name / feed_id fallback.
    }
  }
  return {
    source_key: fallbackDomain,
    feed_id: rawFeedId,
    root_domain: fallbackDomain,
    is_digest: false,
  };
}

function buildWeeklyRepresentativeSignals(
  snapshots: WeeklySnapshotV1[],
  signalsById: Map<string, SignalRecord>
): SignalRecord[] {
  const reps: SignalRecord[] = [];
  for (const snap of snapshots) {
    const includedIds = new Set(snap.included_signal_ids);
    for (const cluster of snap.clusters) {
      if (!includedIds.has(cluster.representative_signal_id)) continue;
      const sig = signalsById.get(cluster.representative_signal_id);
      if (!sig) continue;
      if (classifyEvidenceRecordEligibility(sig, { requireSourceUrl: false }) !== "eligible") continue;
      reps.push(sig);
    }
  }
  return reps;
}

function computeWeeklySlope(
  signals: SignalRecord[],
  domain: string | null
): { velocity: TrendVelocity; biasFlags: BiasFlagCode[] } {
  const res = buildSignalTimeSeries({
    signals,
    bucket: "week",
    domain,
    includeResidual: true,
    excludeUnverified: false,
  });
  const flags = new Set<BiasFlagCode>();
  for (const item of res.feed_coverage_bias) {
    for (const f of item.flags) flags.add(f);
  }
  return {
    velocity: res.summary.velocity_count,
    biasFlags: [...flags].sort(),
  };
}

/**
 * Computes Leave-One-Source-Out (LOSO) sensitivity across comparable frozen weekly
 * snapshots by dropping each primary root_domain in turn and recomputing weekly
 * OLS velocity using the existing timeSeriesEngine.ts implementation.
 */
export function computeLeaveOneSourceOutSensitivity(input: {
  comparableSnapshots: WeeklySnapshotV1[];
  signals: SignalRecord[];
  panel?: SourcePanelV1;
  domain?: string | null;
  slopeDeltaRatioThreshold?: number;
}): LeaveOneSourceOutResult {
  const ratioThreshold =
    typeof input.slopeDeltaRatioThreshold === "number" &&
    Number.isFinite(input.slopeDeltaRatioThreshold)
      ? Math.max(0.01, input.slopeDeltaRatioThreshold)
      : LOSO_SLOPE_DELTA_RATIO_THRESHOLD;

  const panelMap = input.panel ? getPanelEntryByFeedId(input.panel) : null;
  const signalsById = new Map(input.signals.map((s) => [s.id, s]));
  const baseReps = buildWeeklyRepresentativeSignals(input.comparableSnapshots, signalsById);

  // Exclude digest/aggregator sources from LOSO perturbation candidates if panel is supplied.
  const sourceGroups = new Map<string, { feedIds: Set<string>; rootDomain: string; count: number }>();
  const nonDigestReps: SignalRecord[] = [];
  for (const sig of baseReps) {
    const info = resolveSignalSource(sig, panelMap);
    if (info.is_digest) continue;
    nonDigestReps.push(sig);
    const existing = sourceGroups.get(info.source_key) ?? {
      feedIds: new Set<string>(),
      rootDomain: info.root_domain,
      count: 0,
    };
    existing.feedIds.add(info.feed_id);
    existing.count += 1;
    sourceGroups.set(info.source_key, existing);
  }

  const domain = input.domain ?? null;
  const full = computeWeeklySlope(nonDigestReps, domain);
  const fullSlope = full.velocity.slope_per_bucket;
  const fullDir = full.velocity.direction;

  const perSource: SourceSensitivityEntry[] = [];
  const sensitiveSources: string[] = [];

  for (const [sourceKey, group] of [...sourceGroups.entries()].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const filtered = nonDigestReps.filter(
      (sig) => resolveSignalSource(sig, panelMap).source_key !== sourceKey
    );
    const without = computeWeeklySlope(filtered, domain);
    const slopeWithout = without.velocity.slope_per_bucket;
    const slopeDelta = slopeWithout - fullSlope;
    const relativeShift =
      Math.abs(fullSlope) > 1e-12 ? Math.abs(slopeDelta) / Math.abs(fullSlope) : null;
    const directionFlipped = without.velocity.direction !== fullDir;
    const sensitive =
      directionFlipped || (relativeShift !== null && relativeShift >= ratioThreshold);

    if (sensitive) {
      sensitiveSources.push(sourceKey);
    }

    perSource.push({
      source_key: sourceKey,
      feed_ids: [...group.feedIds].sort(),
      root_domain: group.rootDomain,
      dropped_signal_count: group.count,
      remaining_signal_count: filtered.length,
      slope_without_source: Number(slopeWithout.toFixed(6)),
      slope_delta: Number(slopeDelta.toFixed(6)),
      relative_slope_shift: relativeShift === null ? null : Number(relativeShift.toFixed(6)),
      direction_without_source: without.velocity.direction,
      direction_flipped: directionFlipped,
      sensitive,
    });
  }

  return {
    full_slope_per_week: Number(fullSlope.toFixed(6)),
    full_direction: fullDir,
    sources_evaluated: perSource.length,
    single_source_sensitive: sensitiveSources.length > 0,
    sensitive_sources: sensitiveSources,
    per_source: perSource,
    bias_flags: full.biasFlags,
  };
}
