import crypto from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  buildSignalTimeSeries,
  detectSignalChangepoints,
  type BiasFlagCode,
  type ChangepointCandidate,
  type TrendVelocity,
} from "./timeSeriesEngine.ts";
import { classifyEvidenceRecordEligibility } from "./dvlEvidenceEligibility.ts";
import {
  computeLeaveOneSourceOutSensitivity,
  type LeaveOneSourceOutResult,
} from "./dvlTrendSensitivity.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";
import type { SignalRecord } from "./types.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export const DVL_TRENDS_SCHEMA_VERSION = "dvl-trend-report-v1";
export const MIN_COMPARABLE_WEEKS = 12;
export const MIN_ADVANCED_WEEKS = 16;
export const SIGNAL_ACTIVITY_WARNING =
  "Measures observed signal activity only, not technological progress or real-world capability change.";

export interface ExcludedWeekEntry {
  iso_week: string;
  reason:
    | "incomplete"
    | "panel_version_mismatch"
    | "classifier_version_mismatch"
    | "dedup_version_mismatch"
    | "rules_version_mismatch";
}

export interface TrendLevelSummary {
  mean: number;
  median: number;
  min: number;
  max: number;
  latest_week: string;
  latest_value: number;
}

export interface TrendChangeSummary {
  recent_4w_mean: number;
  prior_4w_mean: number;
  absolute_change: number;
  relative_change_pct: number | null;
}

export interface AccelerationSummary {
  status: "ok" | "insufficient_data";
  reason?: string;
  early_half_slope: number | null;
  late_half_slope: number | null;
  acceleration_delta: number | null;
}

export interface ChangepointSummary {
  status: "ok" | "insufficient_data";
  reason?: string;
  changepoints: ChangepointCandidate[];
}

export interface DvlTrendReportV1 {
  schema_version: "dvl-trend-report-v1";
  status: "ok" | "insufficient_data";
  reason: string | null;
  measurement_kind: "signal_activity";
  interpretation_warning: string;
  metric: string;
  required_weeks: number;
  comparable_weeks: number;
  reference_versions: {
    panel_version: string | null;
    classifier_version: string | null;
    dedup_version: string | null;
    rules_version?: string;
  };
  comparable_iso_weeks: string[];
  excluded_incomplete_weeks: string[];
  excluded_incomparable_weeks: ExcludedWeekEntry[];
  level: TrendLevelSummary | null;
  change: TrendChangeSummary | null;
  velocity: TrendVelocity | null;
  acceleration: AccelerationSummary;
  changepoints: ChangepointSummary;
  cross_correlations: {
    status: "disabled_by_default";
    note: string;
  };
  sensitivity: LeaveOneSourceOutResult | null;
  bias_flags: BiasFlagCode[];
  source_snapshot_sha256s: string[];
  observation_signal_ids: string[];
  trend_sha256: string;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function assertValidMetric(metric: string): void {
  if (metric === "eligible_event_count") return;
  if (metric.startsWith("category:") && metric.slice("category:".length).trim().length > 0) return;
  throw new Error(
    `Unsupported D4 metric "${metric}" (expected "eligible_event_count" or "category:<name>").`
  );
}

function extractMetricValue(snapshot: WeeklySnapshotV1, metric: string): number {
  assertValidMetric(metric);
  if (metric === "eligible_event_count") return snapshot.eligible_event_count;
  const cat = metric.slice("category:".length);
  const count = snapshot.by_category[cat];
  return Number.isFinite(count) ? count : 0;
}

function simpleOlsSlope(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const xMean = (n - 1) / 2;
  const yMean = mean(values);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - xMean;
    num += dx * (values[i] - yMean);
    den += dx * dx;
  }
  return den === 0 ? 0 : num / den;
}

function buildWeeklySeriesVelocity(values: number[]): TrendVelocity {
  const n = values.length;
  const slope = simpleOlsSlope(values);
  const yMean = mean(values);
  const xMean = (n - 1) / 2;
  const intercept = yMean - slope * xMean;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i += 1) {
    const pred = intercept + slope * i;
    ssTot += (values[i] - yMean) ** 2;
    ssRes += (values[i] - pred) ** 2;
  }
  const r2 = ssTot === 0 ? 0 : Math.max(0, 1 - ssRes / ssTot);
  const direction: TrendVelocity["direction"] =
    Math.abs(slope) < 1e-6 ? "flat" : slope > 0 ? "rising" : "falling";
  return {
    slope_per_bucket: Number(slope.toFixed(6)),
    slope_per_day: Number((slope / 7).toFixed(6)),
    intercept: Number(intercept.toFixed(6)),
    r_squared: Number(r2.toFixed(6)),
    direction,
  };
}

export function selectComparableSnapshots(input: {
  snapshots: WeeklySnapshotV1[];
  panelVersion?: string;
  classifierVersion?: string;
  dedupVersion?: string;
}): {
  comparable: WeeklySnapshotV1[];
  excludedIncomplete: string[];
  excludedIncomparable: ExcludedWeekEntry[];
  referenceVersions: {
    panel_version: string | null;
    classifier_version: string | null;
    dedup_version: string | null;
    rules_version?: string;
  };
} {
  const sorted = [...input.snapshots].sort((a, b) => a.iso_week.localeCompare(b.iso_week));
  const complete = sorted.filter((s) => s.completeness === "complete");
  const excludedIncomplete = sorted
    .filter((s) => s.completeness !== "complete")
    .map((s) => s.iso_week);

  if (complete.length === 0) {
    return {
      comparable: [],
      excludedIncomplete,
      excludedIncomparable: [],
      referenceVersions: {
        panel_version: input.panelVersion ?? null,
        classifier_version: input.classifierVersion ?? null,
        dedup_version: input.dedupVersion ?? null,
      },
    };
  }

  // Default reference era: most recent complete snapshot's versions.
  const latest = complete[complete.length - 1];
  const refPanel = input.panelVersion ?? latest.panel_version;
  const refClassifier = input.classifierVersion ?? latest.classifier_version;
  const refDedup = input.dedupVersion ?? latest.dedup_version;
  const refRules = latest.rules_version;

  const comparable: WeeklySnapshotV1[] = [];
  const excludedIncomparable: ExcludedWeekEntry[] = [];

  for (const snap of complete) {
    if (snap.panel_version !== refPanel) {
      excludedIncomparable.push({ iso_week: snap.iso_week, reason: "panel_version_mismatch" });
      continue;
    }
    if (snap.classifier_version !== refClassifier) {
      excludedIncomparable.push({ iso_week: snap.iso_week, reason: "classifier_version_mismatch" });
      continue;
    }
    if (snap.dedup_version !== refDedup) {
      excludedIncomparable.push({ iso_week: snap.iso_week, reason: "dedup_version_mismatch" });
      continue;
    }
    if (!refRules || snap.rules_version !== refRules) {
      excludedIncomparable.push({ iso_week: snap.iso_week, reason: "rules_version_mismatch" });
      continue;
    }
    comparable.push(snap);
  }

  return {
    comparable,
    excludedIncomplete,
    excludedIncomparable,
    referenceVersions: {
      panel_version: refPanel,
      classifier_version: refClassifier,
      dedup_version: refDedup,
      ...(refRules && refRules !== "dvl-week-rules-v1" ? { rules_version: refRules } : {}),
    },
  };
}

export function recomputeTrendReportSha256(report: DvlTrendReportV1): string {
  const { trend_sha256: _ignored, ...body } = report;
  void _ignored;
  return crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
}

function finalizeReport(body: Omit<DvlTrendReportV1, "trend_sha256">): DvlTrendReportV1 {
  const trendSha256 = crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
  return {
    ...body,
    trend_sha256: trendSha256,
  };
}

/**
 * Generates a reproducible DVL Milestone D4 signal-activity trend report from
 * frozen D0 weekly snapshots. Enforces the 12-comparable-week gate and returns
 * explicit "insufficient_data" (never 0 or "flat") when prerequisites are unmet.
 */
export function analyzeDvlTrends(input: {
  snapshots: WeeklySnapshotV1[];
  signals?: SignalRecord[];
  panel?: SourcePanelV1;
  metric?: string;
  panelVersion?: string;
  classifierVersion?: string;
  dedupVersion?: string;
  includeAdvanced?: boolean;
}): DvlTrendReportV1 {
  const metric = input.metric?.trim() || "eligible_event_count";
  assertValidMetric(metric);
  const selected = selectComparableSnapshots({
    snapshots: input.snapshots,
    panelVersion: input.panelVersion,
    classifierVersion: input.classifierVersion,
    dedupVersion: input.dedupVersion,
  });

  const { comparable, excludedIncomplete, excludedIncomparable, referenceVersions } = selected;
  const sourceSnapshotHashes = comparable.map((s) => s.snapshot_sha256);
  const observationIds = [
    ...new Set(comparable.flatMap((s) => s.included_signal_ids)),
  ].sort();

  if (comparable.length < MIN_COMPARABLE_WEEKS) {
    return finalizeReport({
      schema_version: DVL_TRENDS_SCHEMA_VERSION,
      status: "insufficient_data",
      reason: "fewer_than_12_comparable_weeks",
      measurement_kind: "signal_activity",
      interpretation_warning: SIGNAL_ACTIVITY_WARNING,
      metric,
      required_weeks: MIN_COMPARABLE_WEEKS,
      comparable_weeks: comparable.length,
      reference_versions: referenceVersions,
      comparable_iso_weeks: comparable.map((s) => s.iso_week),
      excluded_incomplete_weeks: excludedIncomplete,
      excluded_incomparable_weeks: excludedIncomparable,
      level: null,
      change: null,
      velocity: null,
      acceleration: {
        status: "insufficient_data",
        reason: "fewer_than_16_comparable_weeks",
        early_half_slope: null,
        late_half_slope: null,
        acceleration_delta: null,
      },
      changepoints: {
        status: "insufficient_data",
        reason: "fewer_than_16_comparable_weeks",
        changepoints: [],
      },
      cross_correlations: {
        status: "disabled_by_default",
        note: "Non-causal exploratory cross-correlations are disabled for D4 trend reporting.",
      },
      sensitivity: null,
      bias_flags: [],
      source_snapshot_sha256s: sourceSnapshotHashes,
      observation_signal_ids: observationIds,
    });
  }

  const values = comparable.map((s) => extractMetricValue(s, metric));
  const latestSnap = comparable[comparable.length - 1];
  const level: TrendLevelSummary = {
    mean: Number(mean(values).toFixed(6)),
    median: Number(median(values).toFixed(6)),
    min: Math.min(...values),
    max: Math.max(...values),
    latest_week: latestSnap.iso_week,
    latest_value: values[values.length - 1],
  };

  const recent4 = values.slice(-4);
  const prior4 = values.slice(-8, -4);
  const recentMean = mean(recent4);
  const priorMean = mean(prior4);
  const absChange = recentMean - priorMean;
  const relChange = priorMean > 0 ? (absChange / priorMean) * 100 : null;
  const change: TrendChangeSummary = {
    recent_4w_mean: Number(recentMean.toFixed(6)),
    prior_4w_mean: Number(priorMean.toFixed(6)),
    absolute_change: Number(absChange.toFixed(6)),
    relative_change_pct: relChange === null ? null : Number(relChange.toFixed(4)),
  };

  const velocity = buildWeeklySeriesVelocity(values);

  const signals = input.signals ?? [];
  const signalsById = new Map(signals.map((s) => [s.id, s]));
  const domain = metric.startsWith("category:") ? metric.slice("category:".length) : null;
  const repSignals: SignalRecord[] = [];
  for (const snap of comparable) {
    const includedIds = new Set(snap.included_signal_ids);
    for (const cluster of snap.clusters) {
      if (!includedIds.has(cluster.representative_signal_id)) continue;
      const sig = signalsById.get(cluster.representative_signal_id);
      if (!sig) continue;
      if (classifyEvidenceRecordEligibility(sig, { requireSourceUrl: false }) !== "eligible") continue;
      repSignals.push(sig);
    }
  }

  const biasFlagsSet = new Set<BiasFlagCode>();
  let sensitivity: LeaveOneSourceOutResult | null = null;
  if (repSignals.length > 0) {
    const tsRes = buildSignalTimeSeries({
      signals: repSignals,
      bucket: "week",
      domain,
      includeResidual: true,
      excludeUnverified: false,
    });
    for (const b of tsRes.feed_coverage_bias) {
      for (const f of b.flags) biasFlagsSet.add(f);
    }
    sensitivity = computeLeaveOneSourceOutSensitivity({
      comparableSnapshots: comparable,
      signals,
      panel: input.panel,
      domain,
    });
  }

  let acceleration: AccelerationSummary = {
    status: "insufficient_data",
    reason:
      comparable.length < MIN_ADVANCED_WEEKS
        ? "fewer_than_16_comparable_weeks"
        : "advanced_stats_not_requested",
    early_half_slope: null,
    late_half_slope: null,
    acceleration_delta: null,
  };

  let changepoints: ChangepointSummary = {
    status: "insufficient_data",
    reason:
      comparable.length < MIN_ADVANCED_WEEKS
        ? "fewer_than_16_comparable_weeks"
        : "advanced_stats_not_requested",
    changepoints: [],
  };

  if (input.includeAdvanced && comparable.length >= MIN_ADVANCED_WEEKS) {
    const mid = Math.floor(values.length / 2);
    const earlySlope = simpleOlsSlope(values.slice(0, mid));
    const lateSlope = simpleOlsSlope(values.slice(mid));
    acceleration = {
      status: "ok",
      early_half_slope: Number(earlySlope.toFixed(6)),
      late_half_slope: Number(lateSlope.toFixed(6)),
      acceleration_delta: Number((lateSlope - earlySlope).toFixed(6)),
    };

    const variance =
      values.reduce((acc, v) => acc + (v - mean(values)) ** 2, 0) / values.length;
    if (variance <= 1e-12) {
      changepoints = {
        status: "insufficient_data",
        reason: "constant_series_variance",
        changepoints: [],
      };
    } else if (repSignals.length > 0) {
      const cpRes = detectSignalChangepoints({
        signals: repSignals,
        bucket: "week",
        domain,
        includeResidual: true,
        excludeUnverified: false,
      });
      changepoints = {
        status: "ok",
        changepoints: cpRes.changepoints,
      };
    } else {
      changepoints = {
        status: "insufficient_data",
        reason: "signal_records_required_for_changepoints",
        changepoints: [],
      };
    }
  }

  return finalizeReport({
    schema_version: DVL_TRENDS_SCHEMA_VERSION,
    status: "ok",
    reason: null,
    measurement_kind: "signal_activity",
    interpretation_warning: SIGNAL_ACTIVITY_WARNING,
    metric,
    required_weeks: MIN_COMPARABLE_WEEKS,
    comparable_weeks: comparable.length,
    reference_versions: referenceVersions,
    comparable_iso_weeks: comparable.map((s) => s.iso_week),
    excluded_incomplete_weeks: excludedIncomplete,
    excluded_incomparable_weeks: excludedIncomparable,
    level,
    change,
    velocity,
    acceleration,
    changepoints,
    cross_correlations: {
      status: "disabled_by_default",
      note: "Non-causal exploratory cross-correlations are disabled for D4 trend reporting.",
    },
    sensitivity,
    bias_flags: [...biasFlagsSet].sort(),
    source_snapshot_sha256s: sourceSnapshotHashes,
    observation_signal_ids: observationIds,
  });
}
