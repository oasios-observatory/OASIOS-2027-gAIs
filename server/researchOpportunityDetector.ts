import crypto from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import type { ForecastBatchScoreSummary } from "./dvlScoring.ts";
import type { ResearchExecutionSummary } from "./executionMetrics.ts";
import { isStrictIsoUtcInstant } from "./researchMandate.ts";
import {
  opportunityDedupKey,
  type OpportunityPriority,
  type OpportunitySourceRef,
  type ResearchOpportunityEntry,
  type ResearchOpportunityInput,
} from "./researchOpportunityStore.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export interface ForecastFamilyScoreInput {
  family_id: string;
  model_id: string;
  metric_type: "probability" | "count" | "share" | "interval";
  summary: ForecastBatchScoreSummary;
  baseline_mae?: number | null;
  baseline_brier?: number | null;
  baseline_name?: "last_value" | "historical_mean";
  report_ref: string;
  report_sha256: string;
  consecutive_degraded_weeks?: number;
}

export interface OpportunityDetectionInput {
  detected_at: string;
  mandate: {
    mandate_id: string;
    mandate_version: number;
    mandate_sha256: string;
  };
  /** Weekly D0 snapshots ordered oldest -> newest (latest snapshot is last). */
  snapshots?: WeeklySnapshotV1[];
  /** Optional D1 forecast family score reports to audit against baselines. */
  forecast_families?: ForecastFamilyScoreInput[];
  /** Optional execution summary for supplementary evidence completeness context. */
  execution_summary?: {
    summary: ResearchExecutionSummary;
    ref: string;
    sha256: string;
  };
  /** Existing ledger entries used to suppress duplicate active (family, trigger_key) items. */
  existing_opportunities?: readonly ResearchOpportunityEntry[];
  /** Thresholds (defaults tuned for conservative, deterministic detection). */
  thresholds?: {
    min_scored_forecasts?: number;
    min_coverage_ratio?: number;
    min_eligible_events?: number;
    mae_degradation_ratio?: number;
    brier_degradation_delta?: number;
    coverage_miss_tolerance?: number;
  };
}

export interface OpportunityDetectionResult {
  candidates: ResearchOpportunityInput[];
  suppressed_duplicates: Array<{
    family: ResearchOpportunityInput["family"];
    trigger_key: string;
    existing_opportunity_id: string;
  }>;
}

const DEFAULT_THRESHOLDS = {
  min_scored_forecasts: 3,
  min_coverage_ratio: 1,
  min_eligible_events: 5,
  mae_degradation_ratio: 0.1,
  brier_degradation_delta: 0.05,
  coverage_miss_tolerance: 0.15,
};

const ACTIVE_STATUSES = new Set<ResearchOpportunityEntry["status"]>([
  "open",
  "queued",
  "initiated",
]);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function computePriority(
  severity: number,
  persistenceWeeks: number,
  evidenceCompleteness: number
): OpportunityPriority {
  const sev = round4(clamp01(severity));
  const pers = Math.max(1, Math.floor(persistenceWeeks));
  const comp = round4(clamp01(evidenceCompleteness));
  // Normalize persistence factor over a 4-week window so score stays in [0, 1].
  const score = round4(clamp01(sev * Math.min(1, pers / 4) * comp));
  return {
    score,
    severity: sev,
    persistence_weeks: pers,
    evidence_completeness: comp,
  };
}

function buildStableOpportunityId(family: string, triggerKey: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(canonicalJson({ family, trigger_key: triggerKey }))
    .digest("hex")
    .slice(0, 16);
  return `opp:${family.replace(/_/g, "-")}:${hash}`;
}

function detectForecastErrorAudits(
  input: OpportunityDetectionInput,
  thresholds: typeof DEFAULT_THRESHOLDS
): ResearchOpportunityInput[] {
  const results: ResearchOpportunityInput[] = [];
  const families = input.forecast_families ?? [];

  for (const item of families) {
    const { summary } = item;
    if (summary.total_scored < thresholds.min_scored_forecasts) {
      continue;
    }

    const reasons: string[] = [];
    let severity = 0;

    if (
      summary.mean_mae !== null &&
      item.baseline_mae !== undefined &&
      item.baseline_mae !== null &&
      item.baseline_mae > 0
    ) {
      const ratio = (summary.mean_mae - item.baseline_mae) / item.baseline_mae;
      if (ratio >= thresholds.mae_degradation_ratio) {
        const baselineLabel = item.baseline_name ?? "baseline";
        reasons.push(
          `MAE ${summary.mean_mae.toFixed(3)} exceeds ${baselineLabel} ${item.baseline_mae.toFixed(3)} (+${(ratio * 100).toFixed(1)}%)`
        );
        severity = Math.max(severity, clamp01(0.45 + ratio));
      }
    }

    if (
      summary.mean_brier !== null &&
      item.baseline_brier !== undefined &&
      item.baseline_brier !== null
    ) {
      const delta = summary.mean_brier - item.baseline_brier;
      if (delta >= thresholds.brier_degradation_delta) {
        const baselineLabel = item.baseline_name ?? "baseline";
        reasons.push(
          `Brier ${summary.mean_brier.toFixed(3)} worse than ${baselineLabel} ${item.baseline_brier.toFixed(3)} (+${delta.toFixed(3)})`
        );
        severity = Math.max(severity, clamp01(0.4 + delta * 2.5));
      }
    }

    if (
      summary.interval_count >= thresholds.min_scored_forecasts &&
      summary.interval_coverage !== null
    ) {
      const targetCoverage = 0.8;
      const shortfall = targetCoverage - summary.interval_coverage;
      if (shortfall > thresholds.coverage_miss_tolerance) {
        reasons.push(
          `interval coverage ${(summary.interval_coverage * 100).toFixed(1)}% below ${(targetCoverage * 100).toFixed(0)}% target`
        );
        severity = Math.max(severity, clamp01(0.4 + shortfall));
      }
    }

    if (reasons.length === 0) {
      continue;
    }

    const totalExcluded =
      summary.excluded_counts.insufficient_data +
      summary.excluded_counts.ambiguous +
      summary.excluded_counts.open +
      summary.excluded_counts.missing_observed;
    const totalAttempts = summary.total_scored + totalExcluded;
    const evidenceCompleteness =
      totalAttempts > 0 ? summary.total_scored / totalAttempts : 0;

    const triggerKey = `forecast_error_audit:${item.family_id}:${item.model_id}:${item.metric_type}`;
    const persistenceWeeks = Math.max(1, item.consecutive_degraded_weeks ?? 1);
    const sourceRefs: OpportunitySourceRef[] = [
      {
        kind: "score_report",
        ref: item.report_ref,
        sha256: item.report_sha256,
      },
    ];
    if (input.execution_summary) {
      sourceRefs.push({
        kind: "execution_summary",
        ref: input.execution_summary.ref,
        sha256: input.execution_summary.sha256,
      });
    }

    results.push({
      opportunity_id: buildStableOpportunityId("forecast_error_audit", triggerKey),
      trigger_key: triggerKey,
      family: "forecast_error_audit",
      detected_at: input.detected_at,
      source_refs: sourceRefs,
      gap_summary: `Forecast family "${item.family_id}" (${item.model_id}/${item.metric_type}, n=${summary.total_scored}): ${reasons.join("; ")}.`.slice(
        0,
        600
      ),
      priority: computePriority(severity, persistenceWeeks, evidenceCompleteness),
      status: "open",
      reason: null,
      linked_study_id: null,
      mandate_id: input.mandate.mandate_id,
      mandate_version: input.mandate.mandate_version,
      mandate_sha256: input.mandate.mandate_sha256,
    });
  }

  return results;
}

function detectEvidenceCoverageGaps(
  input: OpportunityDetectionInput,
  thresholds: typeof DEFAULT_THRESHOLDS
): ResearchOpportunityInput[] {
  const snapshots = input.snapshots ?? [];
  if (snapshots.length === 0) {
    return [];
  }

  const results: ResearchOpportunityInput[] = [];
  const latest = snapshots[snapshots.length - 1];
  const prior = snapshots.length >= 2 ? snapshots[snapshots.length - 2] : null;

  const baseSourceRefs: OpportunitySourceRef[] = [
    {
      kind: "weekly_snapshot",
      ref: `snapshots/${latest.iso_week}.json`,
      sha256: latest.snapshot_sha256,
    },
  ];
  if (prior) {
    baseSourceRefs.push({
      kind: "weekly_snapshot",
      ref: `snapshots/${prior.iso_week}.json`,
      sha256: prior.snapshot_sha256,
    });
  }
  if (input.execution_summary) {
    baseSourceRefs.push({
      kind: "execution_summary",
      ref: input.execution_summary.ref,
      sha256: input.execution_summary.sha256,
    });
  }

  // 1) Incomplete weekly freeze / dropped core sources
  if (
    latest.completeness === "incomplete" ||
    latest.core_success_ratio < thresholds.min_coverage_ratio ||
    latest.missing_sources.length > 0
  ) {
    let consecutiveIncomplete = 0;
    for (let i = snapshots.length - 1; i >= 0; i -= 1) {
      const snap = snapshots[i];
      if (snap.completeness === "incomplete" || snap.missing_sources.length > 0) {
        consecutiveIncomplete += 1;
      } else {
        break;
      }
    }
    const missingLabel =
      latest.missing_sources.length > 0
        ? latest.missing_sources.slice(0, 6).join(", ")
        : "unspecified";
    const severity = clamp01(1 - latest.core_success_ratio * 0.85);
    const triggerKey = `evidence_coverage_gap:core_sources:${latest.panel_version}`;
    results.push({
      opportunity_id: buildStableOpportunityId("evidence_coverage_gap", triggerKey),
      trigger_key: triggerKey,
      family: "evidence_coverage_gap",
      detected_at: input.detected_at,
      source_refs: baseSourceRefs,
      gap_summary: `Week ${latest.iso_week} freeze is ${latest.completeness} (${latest.core_sources_succeeded}/${latest.core_sources_total} core sources; missing: ${missingLabel}).`.slice(
        0,
        600
      ),
      priority: computePriority(
        Math.max(0.35, severity),
        Math.max(1, consecutiveIncomplete),
        clamp01(latest.core_success_ratio)
      ),
      status: "open",
      reason: null,
      linked_study_id: null,
      mandate_id: input.mandate.mandate_id,
      mandate_version: input.mandate.mandate_version,
      mandate_sha256: input.mandate.mandate_sha256,
    });
  }

  // 2) Dropped category compared to prior week
  if (prior) {
    for (const [category, prevCount] of Object.entries(prior.by_category).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (prevCount <= 0) continue;
      const currCount = latest.by_category[category] ?? 0;
      if (currCount === 0) {
        const triggerKey = `evidence_coverage_gap:category_dropped:${category}`;
        const completeness =
          latest.core_sources_total > 0
            ? latest.core_sources_succeeded / latest.core_sources_total
            : 0;
        results.push({
          opportunity_id: buildStableOpportunityId("evidence_coverage_gap", triggerKey),
          trigger_key: triggerKey,
          family: "evidence_coverage_gap",
          detected_at: input.detected_at,
          source_refs: baseSourceRefs,
          gap_summary: `Category "${category}" dropped from ${prevCount} eligible event(s) in ${prior.iso_week} to 0 in ${latest.iso_week}.`.slice(
            0,
            600
          ),
          priority: computePriority(0.6, 1, clamp01(completeness)),
          status: "open",
          reason: null,
          linked_study_id: null,
          mandate_id: input.mandate.mandate_id,
          mandate_version: input.mandate.mandate_version,
          mandate_sha256: input.mandate.mandate_sha256,
        });
      }
    }
  }

  // 3) Low eligible event volume across latest week(s)
  if (latest.eligible_event_count < thresholds.min_eligible_events) {
    let consecutiveLow = 0;
    for (let i = snapshots.length - 1; i >= 0; i -= 1) {
      if (snapshots[i].eligible_event_count < thresholds.min_eligible_events) {
        consecutiveLow += 1;
      } else {
        break;
      }
    }
    const ratio =
      thresholds.min_eligible_events > 0
        ? latest.eligible_event_count / thresholds.min_eligible_events
        : 0;
    const triggerKey = `evidence_coverage_gap:low_volume:${latest.panel_version}`;
    results.push({
      opportunity_id: buildStableOpportunityId("evidence_coverage_gap", triggerKey),
      trigger_key: triggerKey,
      family: "evidence_coverage_gap",
      detected_at: input.detected_at,
      source_refs: baseSourceRefs,
      gap_summary: `Week ${latest.iso_week} recorded only ${latest.eligible_event_count} eligible event(s) (minimum threshold: ${thresholds.min_eligible_events}).`.slice(
        0,
        600
      ),
      priority: computePriority(
        clamp01(0.3 + (1 - ratio) * 0.5),
        Math.max(1, consecutiveLow),
        clamp01(latest.core_success_ratio)
      ),
      status: "open",
      reason: null,
      linked_study_id: null,
      mandate_id: input.mandate.mandate_id,
      mandate_version: input.mandate.mandate_version,
      mandate_sha256: input.mandate.mandate_sha256,
    });
  }

  return results;
}

/**
 * Deterministic opportunity & gap detector for Phase 3 research initiation.
 * Scans verified D0 snapshots and D1 forecast score reports and suppresses
 * duplicate active opportunities sharing the same (family, trigger_key).
 */
export function detectResearchOpportunities(
  input: OpportunityDetectionInput
): OpportunityDetectionResult {
  if (!isStrictIsoUtcInstant(input.detected_at)) {
    throw new Error("detected_at must be a strict ISO-8601 UTC timestamp.");
  }

  const thresholds = {
    ...DEFAULT_THRESHOLDS,
    ...(input.thresholds ?? {}),
  };

  // Resolve latest status per opportunity_id to build active dedup index.
  const latestById = new Map<string, ResearchOpportunityEntry>();
  for (const entry of input.existing_opportunities ?? []) {
    latestById.set(entry.opportunity_id, entry);
  }
  const activeByKey = new Map<string, ResearchOpportunityEntry>();
  for (const entry of latestById.values()) {
    if (ACTIVE_STATUSES.has(entry.status)) {
      activeByKey.set(opportunityDedupKey(entry.family, entry.trigger_key), entry);
    }
  }

  const rawCandidates = [
    ...detectForecastErrorAudits(input, thresholds),
    ...detectEvidenceCoverageGaps(input, thresholds),
  ];

  // Deterministic ordering: highest priority score first, then stable trigger_key.
  rawCandidates.sort((a, b) => {
    if (b.priority.score !== a.priority.score) {
      return b.priority.score - a.priority.score;
    }
    return a.trigger_key.localeCompare(b.trigger_key);
  });

  const candidates: ResearchOpportunityInput[] = [];
  const suppressed_duplicates: OpportunityDetectionResult["suppressed_duplicates"] = [];

  for (const cand of rawCandidates) {
    const key = opportunityDedupKey(cand.family, cand.trigger_key);
    const existing = activeByKey.get(key);
    if (existing) {
      suppressed_duplicates.push({
        family: cand.family,
        trigger_key: cand.trigger_key,
        existing_opportunity_id: existing.opportunity_id,
      });
      continue;
    }
    candidates.push(cand);
  }

  return { candidates, suppressed_duplicates };
}
