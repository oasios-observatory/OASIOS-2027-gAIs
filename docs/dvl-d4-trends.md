# DVL Milestone D4 — Constrained Trend Analysis

Schema version: `dvl-trend-report-v1`

Sprint 6 implemented DVL Milestone D4 to constrain time-series trend analysis over frozen weekly snapshots from Milestone D0, keeping statistical claims bounded strictly to observed signal activity.

## Files Added
- `server/dvlTrends.ts` — comparability filtering, 12-week gate, trend report generation, deterministic SHA-256 verification, and optional 16-week advanced statistics.
- `server/dvlTrendSensitivity.ts` — leave-one-source-out (LOSO) slope sensitivity analysis against the baseline trend report.
- `scripts/dvl-trends.ts` — CLI entry point (`analyze` and `verify` subcommands).
- `server/__tests__/dvlD4Trends.test.ts` — TDD verification suite covering gating, comparability filtering, LOSO sensitivity, and report hashing.

## Core Constants & Gates
- `DVL_TRENDS_SCHEMA_VERSION = "dvl-trend-report-v1"`
- `MIN_COMPARABLE_WEEKS = 12` — hard minimum number of comparable complete weekly snapshots required for `status: "ok"`. Fewer weeks return an insufficient-data status without fitting or extrapolating a slope.
- `MIN_ADVANCED_WEEKS = 16` — minimum comparable weeks required before `acceleration` and `changepoints` are emitted (and only when `--include-advanced` is passed).
- `LOSO_SLOPE_DELTA_RATIO_THRESHOLD = 0.5` — flags single-source sensitivity when dropping one source shifts `slope_per_bucket` beyond 50% relative to the full trend slope.
- `SIGNAL_ACTIVITY_WARNING`: `"Measures observed signal activity only, not technological progress or real-world capability change."`
- `cross_correlations`: `disabled_by_default`.

## Comparability Filtering
Before fitting or running LOSO sensitivity, snapshots are filtered strictly to:
1. `completeness === "complete"` (incomplete weeks are excluded, never imputed as `0`).
2. Matching `panel_version`, `classifier_version`, `dedup_version` and weekly `rules_version` (defaulting to the latest complete snapshot's version tuple).

## CLI Usage
The default input is the committed operational SQLite store. Use `--snapshots-only` to reproduce historical runs without signal enrichment. See [research data authority](storage-authority.md).
Analyze snapshots and write a hashed D4 report:
```bash
npx tsx scripts/dvl-trends.ts analyze \
  --snapshots <dir> \
  --out <report.json> \
  [--store <store-path> | --snapshots-only] \
  [--panel <source_panel.json>] \
  [--metric eligible_event_count|category:<name>] \
  [--include-advanced]
```

Verify an existing D4 report against its source snapshots:
```bash
npx tsx scripts/dvl-trends.ts verify \
  --report <report.json> \
  --snapshots <dir> \
  [--store <store-path> | --snapshots-only] \
  [--panel <source_panel.json>]
```

## Bundled v10 P2 Polish Fixes
The Sprint 6 applier (`apply_sprint6_d4_and_v10_polish_20261229.py`) also landed 4 minor P2 polish fixes alongside D4:
- `server/dvlModels.ts`: added `matchVersions` check for version-aligned model inputs.
- `server/dvlScoring.ts`: added `"share"` squared-error (`brier`) scoring support.
- `server/hypothesisWorkflow.ts`: collision-free `childId` hashing using `canonicalJson(merged)` and optional `knownCategories` guard.

## Verification Status
Verified locally on Sprint 6 apply: focused D4 tests **28/28 passed**, `npm run lint` passed, full `npm test` **426/426 passed** (`19` suites, `0` fail, `0` skipped), and `npm run build` (`vite v8.4.2`) succeeded in `1.33s`.

## Known Limitations
- Trend outputs measure observed signal/publication activity only and cannot establish real-world capability progress.
- Downscaling to fewer than 12 comparable complete snapshots blocks empirical slope output rather than falling back to partial weeks.
