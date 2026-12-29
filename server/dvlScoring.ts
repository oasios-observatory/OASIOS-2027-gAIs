export type ScorableOutcomeStatus =
  | "resolved_yes"
  | "resolved_no"
  | "ambiguous"
  | "insufficient_data"
  | "open";

export interface ExcludedCounts {
  insufficient_data: number;
  ambiguous: number;
  open: number;
  missing_observed: number;
}

export interface ScorableForecastItem {
  id: string;
  model_id: string;
  metric_type: "probability" | "count" | "share" | "interval";
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  confidence_level: number | null;
  status: ScorableOutcomeStatus;
  observed_value: number | null;
}

export interface ForecastBatchScoreSummary {
  total_scored: number;
  mean_mae: number | null;
  mean_brier: number | null;
  mean_interval_score: number | null;
  interval_coverage: number | null;
  interval_count: number;
  excluded_counts: ExcludedCounts;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Mean Absolute Error for a single forecast/observation pair.
 * Returns null if either input is null or non-finite.
 */
export function mae(
  predicted: number | null | undefined,
  observed: number | null | undefined
): number | null {
  if (!isFiniteNumber(predicted) || !isFiniteNumber(observed)) return null;
  return Math.abs(predicted - observed);
}

/**
 * Brier score (squared error) for a probability forecast vs. binary/numeric outcome.
 * Returns exact unrounded IEEE-754 value, or null if either input is null or non-finite.
 */
export function brier(
  predictedProb: number | null | undefined,
  observed: number | null | undefined
): number | null {
  if (!isFiniteNumber(predictedProb) || !isFiniteNumber(observed)) return null;
  return (predictedProb - observed) ** 2;
}

/**
 * Whether an observed value falls within the inclusive prediction interval [lower, upper].
 */
export function isCovered(
  lower: number | null | undefined,
  upper: number | null | undefined,
  observed: number | null | undefined
): boolean | null {
  if (!isFiniteNumber(lower) || !isFiniteNumber(upper) || !isFiniteNumber(observed)) {
    return null;
  }
  if (lower > upper) return null;
  return observed >= lower && observed <= upper;
}

/**
 * Gneiting & Raftery (2007) proper interval score for a central prediction interval
 * at confidence level (1 - alpha) in (0, 1).
 * Lower is better.
 */
export function intervalScore(
  lower: number | null | undefined,
  upper: number | null | undefined,
  observed: number | null | undefined,
  confidenceLevel: number | null | undefined
): number | null {
  if (
    !isFiniteNumber(lower) ||
    !isFiniteNumber(upper) ||
    !isFiniteNumber(observed) ||
    !isFiniteNumber(confidenceLevel)
  ) {
    return null;
  }
  if (lower > upper || confidenceLevel <= 0 || confidenceLevel >= 1) return null;
  const alpha = 1 - confidenceLevel;
  const width = upper - lower;
  const belowPenalty = observed < lower ? (2 / alpha) * (lower - observed) : 0;
  const abovePenalty = observed > upper ? (2 / alpha) * (observed - upper) : 0;
  return width + belowPenalty + abovePenalty;
}

/**
 * Relative skill score against a baseline: 1 - (modelScore / baselineScore).
 * Positive values indicate improvement over baseline when lower score is better.
 * Returns null when baselineScore === 0 or any input is non-finite.
 */
export function skillScore(
  modelScore: number | null | undefined,
  baselineScore: number | null | undefined
): number | null {
  if (!isFiniteNumber(modelScore) || !isFiniteNumber(baselineScore)) return null;
  if (baselineScore === 0) return null;
  return 1 - modelScore / baselineScore;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * Pure batch scorer that tracks exclusions cleanly (never coercing missing/insufficient outcomes to 0).
 */
export function scoreForecastBatch(items: ScorableForecastItem[]): ForecastBatchScoreSummary {
  const excluded: ExcludedCounts = {
    insufficient_data: 0,
    ambiguous: 0,
    open: 0,
    missing_observed: 0,
  };
  const maeValues: number[] = [];
  const brierValues: number[] = [];
  const intervalScores: number[] = [];
  let coveredCount = 0;
  let totalScored = 0;

  for (const item of items) {
    if (item.status === "open") {
      excluded.open += 1;
      continue;
    }
    if (item.status === "insufficient_data") {
      excluded.insufficient_data += 1;
      continue;
    }
    if (item.status === "ambiguous") {
      excluded.ambiguous += 1;
      continue;
    }
    const observed =
      isFiniteNumber(item.observed_value)
        ? item.observed_value
        : item.metric_type === "probability"
          ? item.status === "resolved_yes"
            ? 1
            : item.status === "resolved_no"
              ? 0
              : null
          : null;

    if (observed === null) {
      excluded.missing_observed += 1;
      continue;
    }

    let scoredThis = false;
    const itemMae = mae(item.point_estimate, observed);
    if (itemMae !== null) {
      maeValues.push(itemMae);
      scoredThis = true;
    }

    if (item.metric_type === "probability" || item.metric_type === "share") {
      const itemBrier = brier(item.point_estimate, observed);
      if (itemBrier !== null) {
        brierValues.push(itemBrier);
        scoredThis = true;
      }
    }

    const itemIs = intervalScore(item.lower, item.upper, observed, item.confidence_level);
    const covered = isCovered(item.lower, item.upper, observed);
    if (itemIs !== null && covered !== null) {
      intervalScores.push(itemIs);
      if (covered) coveredCount += 1;
      scoredThis = true;
    }

    if (scoredThis) {
      totalScored += 1;
    } else {
      excluded.missing_observed += 1;
    }
  }

  return {
    total_scored: totalScored,
    mean_mae: mean(maeValues),
    mean_brier: mean(brierValues),
    mean_interval_score: mean(intervalScores),
    interval_coverage: intervalScores.length > 0 ? coveredCount / intervalScores.length : null,
    interval_count: intervalScores.length,
    excluded_counts: excluded,
  };
}
