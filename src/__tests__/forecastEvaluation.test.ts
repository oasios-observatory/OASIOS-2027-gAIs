import assert from "node:assert/strict";
import { test } from "node:test";
import type { ForesightScorecard } from "../types";
import { backtest } from "../utils/backtest";
import { evaluateForecasts } from "../utils/forecastEvaluation";

const cutoff = "2025-12-31";
const asOf = "2026-01-31";
function card(id: string, fields: Partial<ForesightScorecard> = {}): ForesightScorecard {
  return {
    id,
    question: id,
    domain: "fixture",
    issued_date: cutoff,
    target_date: "2026-01-30",
    forecast_prob: 0.25,
    status: "resolved_yes",
    resolution_note: null,
    pre_registered: true,
    forecast_origin: "prospective",
    evidence_ref: "https://example.org/resolution",
    brier_score: null,
    created_at: "2025-12-31T00:00:00Z",
    updated_at: "2026-01-30T00:00:00Z",
    ...fields,
  };
}

test("forecast supplement uses legacy scored rows and preserves the legacy report", () => {
  const cards = [
    card("zero", { forecast_prob: 0, status: "resolved_no" }),
    card("point-two", { forecast_prob: 0.2, issued_date: "2025-12-30" }),
    card("point-eight", { forecast_prob: 0.8, issued_date: "2025-10-31" }),
    card("one", { forecast_prob: 1, issued_date: "2025-01-29" }),
  ];
  const legacy = backtest(cards, cutoff, asOf);
  const report = evaluateForecasts(cards, cutoff, asOf);
  assert.equal(report.schema_version, "oasios-forecast-evaluation-v1");
  assert.deepEqual(backtest(cards, cutoff, asOf), legacy);
  assert.equal(report.overall.mean_brier, legacy.mean_brier);
  assert.equal(report.overall.skill_vs_half, legacy.skill_vs_half);
  assert.deepEqual(report.calibration.reliability_bins.map(bin => bin.count), [1, 1, 0, 0, 2]);
  assert.equal(report.calibration.reliability_bins[2].empirical_yes_rate_interval, null);
  assert.deepEqual(report.horizon_breakdown.map(horizon => horizon.count), [1, 1, 1, 1]);
  assert.equal(report.overall.mean_brier_interval?.lower, 0);
  assert.ok(Math.abs((report.overall.mean_brier_interval?.upper ?? 0) - 0.8490507578703097) < 1e-12);
  assert.equal(report.resolution_coverage.fraction, 1);
});

test("coverage retains eligible unscored rows and ambiguity bounds use qualified rows only", () => {
  const cards = [
    card("scored", { forecast_prob: 0.5 }),
    card("ambiguous", { status: "ambiguous", forecast_prob: 0.75 }),
    card("ambiguous-no-evidence", { status: "ambiguous", evidence_ref: null }),
    card("ambiguous-late", { status: "ambiguous", updated_at: "2026-02-01T00:00:00Z" }),
    card("open", { status: "open" }),
    card("late", { updated_at: "2026-02-01T00:00:00Z" }),
    card("no-evidence", { evidence_ref: null }),
    card("retrospective", { status: "ambiguous", forecast_origin: "retrospective" }),
  ];
  const report = evaluateForecasts(cards, cutoff, asOf);
  assert.deepEqual(report.resolution_coverage, {
    eligible: 7, scored: 1, fraction: 1 / 7, unresolved_or_ambiguous: 4,
    resolution_outside_window: 1, missing_evidence: 1,
  });
  assert.equal(report.ambiguity_sensitivity.eligible_ambiguous, 1);
  assert.equal(report.ambiguity_sensitivity.combined_count, 2);
  assert.deepEqual(report.ambiguity_sensitivity.mean_brier_bounds, { lower: 0.15625, upper: 0.40625 });
});

test("empty windows distinguish undefined metrics from zero resolution coverage", () => {
  const empty = evaluateForecasts([], cutoff, asOf);
  assert.equal(empty.status, "no_scored_forecasts");
  assert.equal(empty.overall.mean_brier, null);
  assert.equal(empty.overall.skill_interval, null);
  assert.equal(empty.resolution_coverage.fraction, null);
  assert.equal(empty.ambiguity_sensitivity.mean_brier_bounds, null);
  const pending = evaluateForecasts([card("open", { status: "open" })], cutoff, asOf);
  assert.equal(pending.resolution_coverage.fraction, 0);
});
