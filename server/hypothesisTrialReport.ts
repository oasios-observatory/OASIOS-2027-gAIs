import { readHypothesisLedger, type HypothesisResolutionOutcome } from "./hypothesisStore.ts";
import { CALIBRATION_MIN_RESOLVED } from "./dvlForecastRunner.ts";

export interface EightWeekTrialReport {
  ledger_head: string | null;
  weeks_filter: string[] | null;
  candidates_generated: number;
  auto_rejected_count: number;
  auto_rejected_by_reason: Record<string, number>;
  reviewed_eligible_count: number;
  approved_count: number;
  rejected_count: number;
  expired_unreviewed_count: number;
  approval_rate: number | null;
  edited_count: number;
  approved_with_prior_edit_count: number;
  edit_rate: number | null;
  mean_changed_fields_per_edit: number | null;
  resolution_breakdown: Record<HypothesisResolutionOutcome, number>;
  disputed_count: number;
  disputed_rate: number | null;
  accuracy_vs_baselines: {
    evaluated_count: number;
    hit_rate: number | null;
    brier_score: number | null;
    calibration_status: "insufficient_resolved_forecasts" | "eligible_for_calibration_check";
    last_value_hit_rate: number | null;
    historical_mean_hit_rate: number | null;
  };
}

function evaluateBaselineHit(
  predicted: number,
  comparator: string,
  threshold: number | [number, number]
): boolean {
  if (comparator === "between" && Array.isArray(threshold)) {
    return predicted >= threshold[0] && predicted <= threshold[1];
  }
  const t = typeof threshold === "number" ? threshold : threshold[0];
  if (comparator === ">") return predicted > t;
  if (comparator === ">=") return predicted >= t;
  if (comparator === "<") return predicted < t;
  if (comparator === "<=") return predicted <= t;
  return false;
}

export function generateEightWeekTrialReport(input: {
  ledgerPath: string;
  weeks?: string[];
}): EightWeekTrialReport {
  const ledger = readHypothesisLedger(input.ledgerPath);
  const weekSet = input.weeks && input.weeks.length > 0 ? new Set(input.weeks) : null;
  const scoped = weekSet
    ? ledger.hypotheses.filter((h) => weekSet.has(h.target_window.iso_week))
    : ledger.hypotheses;

  const autoRejected = scoped.filter((h) => h.status === "auto_rejected");
  const autoRejectedByReason: Record<string, number> = {};
  for (const h of autoRejected) {
    for (const reason of h.auto_reject_reasons) {
      autoRejectedByReason[reason] = (autoRejectedByReason[reason] ?? 0) + 1;
    }
  }

  const approvedSet = scoped.filter((h) => h.status === "approved" || h.status === "resolved");
  const rejectedCount = scoped.filter((h) => h.status === "rejected").length;
  const expiredCount = scoped.filter((h) => h.status === "expired").length;
  const reviewedEligibleCount = approvedSet.length + rejectedCount;

  const editedRecords = scoped.filter((h) => h.parent_hypothesis_id !== null);
  const approvedWithPriorEditCount = approvedSet.filter((h) => h.parent_hypothesis_id !== null).length;
  const meanChangedFields =
    editedRecords.length > 0
      ? editedRecords.reduce((acc, h) => acc + h.changed_fields.length, 0) / editedRecords.length
      : null;

  const resolutionBreakdown: Record<HypothesisResolutionOutcome, number> = {
    true: 0,
    false: 0,
    ambiguous: 0,
    insufficient_data: 0,
  };
  let disputedCount = 0;
  let evaluatedCount = 0;
  let hitCount = 0;
  const brierTerms: number[] = [];
  let lastValEvaluated = 0;
  let lastValHits = 0;
  let histMeanEvaluated = 0;
  let histMeanHits = 0;

  for (const h of scoped) {
    if (h.status !== "resolved" || !h.resolution) continue;
    resolutionBreakdown[h.resolution.outcome] += 1;
    if (h.disputed) disputedCount += 1;

    if (h.resolution.outcome === "true" || h.resolution.outcome === "false") {
      const actual = h.resolution.outcome === "true" ? 1 : 0;
      evaluatedCount += 1;
      if (actual === 1) hitCount += 1;
      if (h.historical_base_rate !== null) {
        brierTerms.push((h.historical_base_rate - actual) ** 2);
      }

      if (h.baseline_forecast_ref) {
        const predHit =
          typeof h.baseline_forecast_ref.hit_prediction === "boolean"
            ? h.baseline_forecast_ref.hit_prediction
            : evaluateBaselineHit(
                h.baseline_forecast_ref.predicted_value,
                h.comparator,
                h.threshold
              );
        const correct = predHit === (actual === 1);
        if (h.baseline_forecast_ref.model_id === "last_value") {
          lastValEvaluated += 1;
          if (correct) lastValHits += 1;
        } else if (h.baseline_forecast_ref.model_id === "historical_mean") {
          histMeanEvaluated += 1;
          if (correct) histMeanHits += 1;
        }
      }
    }
  }

  const resolvedNonInsufficient =
    resolutionBreakdown.true + resolutionBreakdown.false + resolutionBreakdown.ambiguous;

  return {
    ledger_head: ledger.head,
    weeks_filter: input.weeks ?? null,
    candidates_generated: scoped.length,
    auto_rejected_count: autoRejected.length,
    auto_rejected_by_reason: autoRejectedByReason,
    reviewed_eligible_count: reviewedEligibleCount,
    approved_count: approvedSet.length,
    rejected_count: rejectedCount,
    expired_unreviewed_count: expiredCount,
    approval_rate: reviewedEligibleCount > 0 ? approvedSet.length / reviewedEligibleCount : null,
    edited_count: editedRecords.length,
    approved_with_prior_edit_count: approvedWithPriorEditCount,
    edit_rate: approvedSet.length > 0 ? approvedWithPriorEditCount / approvedSet.length : null,
    mean_changed_fields_per_edit: meanChangedFields,
    resolution_breakdown: resolutionBreakdown,
    disputed_count: disputedCount,
    disputed_rate: resolvedNonInsufficient > 0 ? disputedCount / resolvedNonInsufficient : null,
    accuracy_vs_baselines: {
      evaluated_count: evaluatedCount,
      hit_rate: evaluatedCount > 0 ? hitCount / evaluatedCount : null,
      brier_score:
        brierTerms.length > 0
          ? brierTerms.reduce((acc, v) => acc + v, 0) / brierTerms.length
          : null,
      calibration_status:
        evaluatedCount >= CALIBRATION_MIN_RESOLVED
          ? "eligible_for_calibration_check"
          : "insufficient_resolved_forecasts",
      last_value_hit_rate: lastValEvaluated > 0 ? lastValHits / lastValEvaluated : null,
      historical_mean_hit_rate:
        histMeanEvaluated > 0 ? histMeanHits / histMeanEvaluated : null,
    },
  };
}
