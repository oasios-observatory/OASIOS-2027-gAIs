# DVL Milestone D1 — Numerical Weekly Forecasting

Updated 2026-12-29. Implements Sprint 3 (`oasios-forecast-registry-v2`, scoring primitives, statistical baseline & probabilistic models, automated `register → resolve → score` loop, and CLI runner) on top of frozen Sprint 2 UTC weekly snapshots (`dvl-weekly-snapshot-v1`).

## Goals & Non-Goals

- **In scope (D1)**: take weekly numerical forecasts (`eligible_event_count` and category / category-pair shares) from pre-window registration → automated resolution → baseline-compared scoring with zero manual steps and zero look-ahead leakage.
- **Backward compatibility**: existing `oasios-forecast-registry-v1` entries remain byte-for-byte untouched and readable inside mixed v1+v2 hash chains via `readMixedForecastRegistry`, `verifyForecastRegistry`, and `listDueForecasts`. Historical v1 `amend` entries stay readable; v2 strictly rejects `amend` (use `supersede`).
- **Out of scope**: D2 topic clustering/embeddings, D3 LLM hypothesis generation, D5 `trend_based` scenarios, and automatic model retuning from resolved forecasts.

## Registry v2 (`oasios-forecast-registry-v2`)

Schema: `config/schemas/forecast_registry_v2.schema.json` (checked by `scripts/check-schemas.ts`).

| Field / rule | Requirement |
| --- | --- |
| `action` | `"register" \| "supersede" \| "resolve"` (`amend` rejected in v2) |
| `metric_type` | `"probability" \| "count" \| "share" \| "interval"` |
| Numeric invariants | All numerics must satisfy `Number.isFinite`; missing values are explicit `null` (never `0`) |
| Interval invariants | Whenever `lower`/`upper` are present: `lower <= upper`, `confidence_level` in `(0, 1)`, and `lower <= point_estimate <= upper` when `point_estimate` is present |
| Resolution statuses | `"resolved_yes" \| "resolved_no" \| "ambiguous" \| "insufficient_data"` (with `observed_value: null` mandatory on `insufficient_data`) |
| `evidence` | `{ cutoff_at, snapshot_sha256, iso_week, panel_version, rules_version, source_coverage }` |
| `evidence_ref` (v2) | Accepts URL, DOI, or 64-hex `snapshot_sha256` |
| Anti-leakage | `evidence.cutoff_at <= recorded_at` and `target_date > recorded_at.slice(0, 10)` |

## Metrics & Domain Encoding

The runner encodes forecast targets deterministically inside `domain` so `resolveWeeklyForecasts` resolves open forecasts without extending the strict v2 schema keys:

| Target metric | `domain` | `metric_type` | Resolution formula |
| --- | --- | --- | --- |
| Eligible event count | `eligible_event_count` | `count` | `targetSnapshot.eligible_event_count` |
| Category share | `category_share:<cat>` | `share` | `by_category[<cat>] / eligible_event_count` (`insufficient_data` if `eligible_event_count === 0`) |
| Category-pair share | `category_pair_share:<a>+<b>` | `share` | Co-occurring pair count / `eligible_event_count` (`insufficient_data` if `eligible_event_count === 0`) |

## Models (`server/dvlModels.ts`, `dvl-models-v1`)

All models consume only complete snapshots (`completeness === "complete"`) where `cutoff_at <= input.cutoffAt` and (when `targetWeekStart` is given) `week_end < targetWeekStart`, sorted ascending by `iso_week`. Default rolling window is `K = 8` complete weeks and default interval confidence level is `0.80`.

| Model ID | Target metrics | Min complete weeks | Equations |
| --- | --- | --- | --- |
| `last_value` (baseline) | Count, share | `1` | `point_estimate = y_{t-1}`; no interval (`lower/upper/confidence_level = null`) |
| `historical_mean` (baseline) | Count, share | `4` | `point_estimate = mean(y_{t-K..t-1})`; no interval |
| `beta_binomial` | Category / pair share | `4` | Uniform prior `Beta(1, 1)`, posterior `Beta(1 + sum(k), 1 + sum(n - k))`, point `alpha' / (alpha' + beta')`, exact discrete Beta-Binomial predictive quantiles at `n_pred = max(1, round(mean(n)))` clamped to `[0, 1]` |
| `count_model` | Eligible event count | `4` | Sample mean `mu` and unbiased variance `s^2`. If `s^2 <= 1.25 * mu` (or `mu === 0`): **Poisson**(`lambda = mu`). Otherwise: **Negative Binomial**(`r = mu^2 / (s^2 - mu)`, `p = r / (r + mu)`). Exact discrete CDF quantiles at `(1 - confidenceLevel) / 2` and `1 - (1 - confidenceLevel) / 2` |

When available complete history is below the minimum threshold, models return `status: "insufficient_data"` with `null` estimates (never `0`).

## Scoring & Calibration Gate (`server/dvlScoring.ts`, `server/dvlForecastRunner.ts`)

- `mae(predicted, observed) = |predicted - observed|`
- `brier(predictedProb, observed) = (predictedProb - observed)^2` (unrounded IEEE-754)
- `isCovered(lower, upper, observed) = lower <= observed <= upper`
- `intervalScore(lower, upper, observed, confidenceLevel)` — Gneiting & Raftery (2007) proper scoring rule with `alpha = 1 - confidenceLevel`:
  `(upper - lower) + (2 / alpha) * max(0, lower - observed) + (2 / alpha) * max(0, observed - upper)`
- `skillScore(modelScore, baselineScore) = 1 - modelScore / baselineScore` (`null` when `baselineScore === 0`)
- Exclusions are tracked explicitly in `excluded_counts: { insufficient_data, ambiguous, open, missing_observed }`.
- Every model is compared against `last_value` and `historical_mean` on matching `metric_type` families.
- **Calibration gate**: `calibration_status` is `"insufficient_resolved_forecasts"` whenever `total_scored < 20` and `"eligible_for_calibration_check"` once `total_scored >= 20`.

## Anti-Leakage Guarantees

1. Registration requires `evidence.cutoff_at <= recorded_at < targetBounds.week_start`. The API and CLI use the process clock and check the deadline again under the ledger lock. Tests can supply a fixed clock to the programmatic runner.
2. Training uses complete frozen snapshots with intact hashes and canonical ISO week bounds. A snapshot is eligible only if it was frozen between its weekly cutoff and the forecast evidence cutoff, inclusive.
3. Resolution requires the outcome's ISO week and exact UTC bounds to match its target. The outcome must be frozen at or after the canonical weekly cutoff and available by the ledger write time.
4. An incomplete outcome, a different weekly rules or panel version, or an unavailable metric yields `insufficient_data` with `observed_value: null`. If the outcome file is absent, the forecast remains open.
5. The v2 ledger writer checks the full batch before appending it. It enforces monotonic `recorded_at`, `evidence.cutoff_at <= recorded_at`, and `target_date > recorded_at.slice(0, 10)` for registration, and rejects symlinks and hard links.

## CLI Usage (`scripts/dvl-forecast.ts`)

The CLI uses the process clock and rejects the former `--recorded-at` and `--resolved-at` options. For resolution, use `--target-week YYYY-Www` or `--target-week=YYYY-Www` to require an exact match with the supplied outcome snapshot. Each option may appear once.

```bash
# 1. Register before the target week begins, substituting a future week and an available evidence cutoff
npx tsx scripts/dvl-forecast.ts register \
  --ledger /tmp/dvl-forecasts.jsonl \
  --snapshots /tmp/training-snapshots.json \
  --target-week 2026-W52 \
  --cutoff 2026-12-15T00:00:00.000Z \
  --categories alignment_and_safety

# 2. Resolve open forecasts once the target week snapshot is frozen
npx tsx scripts/dvl-forecast.ts resolve \
  --ledger /tmp/dvl-forecasts.jsonl \
  --snapshot /tmp/target-2026-W52.json \
  --target-week 2026-W52

# 3. Score resolved forecasts against last_value and historical_mean baselines
npx tsx scripts/dvl-forecast.ts score \
  --ledger /tmp/dvl-forecasts.jsonl \
  --out /tmp/dvl-score-report.json

# 4. Verify integrity or inspect due dates of mixed v1+v2 ledgers
npx tsx scripts/forecast-registry.ts verify /tmp/dvl-forecasts.jsonl
npx tsx scripts/forecast-registry.ts due /tmp/dvl-forecasts.jsonl 2026-12-20 30
```

## Verification

- TDD suite: `server/__tests__/dvlD1Forecasts.test.ts` (covers mixed v1+v2 chains, v2 validation rejects, zero look-ahead, incomplete-week handling, `< 4` week min-history guard, Poisson → Negative Binomial overdispersion switch, automated `register → resolve → score` loop, baseline comparison, calibration gate, and scoring primitives).
- Backward-compatibility suite: `server/__tests__/forecastRegistry.test.ts`.
