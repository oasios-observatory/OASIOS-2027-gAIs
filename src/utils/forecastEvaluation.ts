import type { ForesightScorecard } from "../types";
import { backtest } from "./backtest";

type Row = ReturnType<typeof backtest>["rows"][number];
const DAY_MS = 86_400_000;
const CONFIDENCE = 0.95;
const REFERENCE_BRIER = 0.25;

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function boundedMeanInterval(value: number | null, count: number) {
  if (value === null) return null;
  const radius = Math.sqrt(Math.log(2 / (1 - CONFIDENCE)) / (2 * count));
  return { lower: Math.max(0, value - radius), upper: Math.min(1, value + radius) };
}

function summarize(rows: Row[]) {
  const brier = mean(rows.map(row => row.brier));
  const interval = boundedMeanInterval(brier, rows.length);
  return {
    count: rows.length,
    mean_brier: brier,
    mean_brier_interval: interval,
    skill_vs_half: brier === null ? null : 1 - brier / REFERENCE_BRIER,
    skill_interval: interval && {
      lower: 1 - interval.upper / REFERENCE_BRIER,
      upper: 1 - interval.lower / REFERENCE_BRIER,
    },
  };
}

export function evaluateForecasts(cards: ForesightScorecard[], cutoff: string, asOf: string) {
  const result = backtest(cards, cutoff, asOf);
  const { rows, excluded } = result;
  const reliability_bins = Array.from({ length: 5 }, (_, index) => {
    const min_prob = index / 5;
    const max_prob = (index + 1) / 5;
    const members = rows.filter(row => row.probability >= min_prob &&
      (index === 4 || row.probability < max_prob));
    const empirical_yes_rate = mean(members.map(row => row.outcome));
    return {
      min_prob,
      max_prob,
      includes_max: index === 4,
      count: members.length,
      mean_forecast_prob: mean(members.map(row => row.probability)),
      empirical_yes_rate,
      empirical_yes_rate_interval: boundedMeanInterval(empirical_yes_rate, members.length),
    };
  });
  const calibrationGap = reliability_bins.reduce((sum, bin) =>
    sum + bin.count * Math.abs((bin.mean_forecast_prob ?? 0) - (bin.empirical_yes_rate ?? 0)), 0);

  const horizons = rows.map(row => (Date.parse(row.target) - Date.parse(row.issued)) / DAY_MS);
  const horizon_breakdown = [
    { min_days: 1, max_days: 30 },
    { min_days: 31, max_days: 90 },
    { min_days: 91, max_days: 365 },
    { min_days: 366, max_days: null },
  ].map(({ min_days, max_days }) => ({
    min_days,
    max_days,
    ...summarize(rows.filter((_, index) => horizons[index] >= min_days &&
      (max_days === null || horizons[index] <= max_days))),
  }));

  const unresolved = excluded.unresolved_or_ambiguous ?? 0;
  const resolutionOutsideWindow = excluded.resolution_outside_window ?? 0;
  const missingEvidence = excluded.missing_evidence ?? 0;
  const eligible = rows.length + unresolved + resolutionOutsideWindow + missingEvidence;

  // A hypothetical status change lets the original evaluator apply its timestamp
  // and evidence checks to ambiguous records without changing stored scorecards.
  const ambiguous = cards.filter(card => card.status === "ambiguous");
  const sensitivityRows = ambiguous.length
    ? backtest(ambiguous.map(card => ({ ...card, status: "resolved_yes" })), cutoff, asOf).rows
    : [];
  const sensitivityCount = rows.length + sensitivityRows.length;
  const observedLoss = rows.reduce((sum, row) => sum + row.brier, 0);
  let lowerLoss = observedLoss;
  let upperLoss = observedLoss;
  for (const row of sensitivityRows) {
    const lossIfNo = row.probability ** 2;
    lowerLoss += Math.min(lossIfNo, row.brier);
    upperLoss += Math.max(lossIfNo, row.brier);
  }

  return {
    schema_version: "oasios-forecast-evaluation-v1",
    cutoff,
    asOf,
    status: rows.length ? "descriptive" : "no_scored_forecasts",
    total: result.total,
    excluded,
    reference: { strategy: "fixed_constant", probability: 0.5, brier: REFERENCE_BRIER },
    intervals: {
      method: "hoeffding",
      confidence: CONFIDENCE,
      interpretation: "Pointwise bounds conditional on independent forecast outcomes. Shared events can invalidate this assumption.",
    },
    overall: summarize(rows),
    calibration: {
      mean_forecast_probability: mean(rows.map(row => row.probability)),
      observed_yes_rate: mean(rows.map(row => row.outcome)),
      weighted_absolute_bin_gap: rows.length ? calibrationGap / rows.length : null,
      reliability_bins,
    },
    horizon_breakdown,
    resolution_coverage: {
      eligible,
      scored: rows.length,
      fraction: eligible ? rows.length / eligible : null,
      unresolved_or_ambiguous: unresolved,
      resolution_outside_window: resolutionOutsideWindow,
      missing_evidence: missingEvidence,
    },
    ambiguity_sensitivity: {
      eligible_ambiguous: sensitivityRows.length,
      combined_count: sensitivityCount,
      method: "per_record_binary_assignments",
      mean_brier_bounds: sensitivityRows.length ? {
        lower: lowerLoss / sensitivityCount,
        upper: upperLoss / sensitivityCount,
      } : null,
    },
  };
}
