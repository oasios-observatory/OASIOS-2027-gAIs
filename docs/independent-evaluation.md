# OASIOS 0.9 · Independent evaluation

## Historical backtesting

Open **Explore → Calibration & Synthesis → Historical backtest**. Choose the forecast cutoff and evaluation date in UTC and export JSON. Before locking a new scorecard, record an outcome URL or DOI in its resolution field. Check the cited source yourself. The evaluator checks reference presence, not the substance of the evidence.

For offline evaluation, supply a scorecard array or store snapshot containing foresightScorecards.

```bash
npm run evaluate -- backtest data/seed/oasios_store.json 2025-12-31 2026-12-23 backtest.json
```

The cutoff includes its entire day. Only explicitly preregistered prospective forecasts created, entered and issued by then are eligible. Targets must fall after the cutoff and through the evaluation date. A binary outcome requires a last update from the target date through the evaluation date and a reference. Each exclusion is counted once at the first failed check. Preserve dated source snapshots. Last update is a proxy for resolution time and current records alone cannot prove that probabilities were never edited.

The Brier score averages squared differences between the forecast and the binary outcome. Skill equals one minus the mean score divided by 0.25, the score of a constant 50% forecast. Empty windows return null. This evaluates explicit forecasts. Scenario stress indices remain outside the scoring pipeline. The [seed run](../reports/seed-backtest-v0.9.0.json) excludes all four records because they lack qualifying prospective registration.

## External review

Use **Discover → Global Signal Intelligence → Benchmark** to export a packet or supply a labeled dataset in the [existing format](empirical-foundations.md). Assign event groups and freeze the split before review. Keep the original file and document selection criteria, conflicts of interest, language competence and reviewer recruitment separately.

```bash
npm run evaluate -- blind source.json packet.json
npm run evaluate -- adjudicate final.json reviewer-a.json reviewer-b.json adjudicated.json
npm run evaluate -- publish adjudicated.json heldout release.json
npm run evaluate -- verify adjudicated.json release.json
```

1. The blind command retains only ID, event, split, source, text and query, with blank labels. Check text for private material and accidental label clues before sharing. Give each reviewer a separate copy. No command transmits data.
2. Each reviewer independently fills in language, relevant, paths and a pseudonymous reviewer string on every record. Keep IDs and other fixed fields unchanged.
3. An adjudicator fills in the final labels on a third copy. Add an adjudication string explaining any difference from either review. The merge checks membership, unchanged material, distinct reviewer IDs, label validity and split leakage. Preserve the resulting file privately. Agreement and kappa concern relevance only.
4. The publish command writes a new aggregate JSON file locally. It accepts development or heldout. It can also score datasets without reviewers. Check paired counts before describing review coverage. The output excludes document text, row IDs, reviewer names and adjudication notes. Review small groups for disclosure risk. No external publication or reviewer authentication is performed.
5. Verify recomputes the full release from the supplied data and current evaluator. Archive the exact source, dataset and version for replay. The digest detects differences, not authorship. Existing output paths are never overwritten.

## Development baseline

The [synthetic release](../reports/synthetic-development-v0.9.0.json) uses 40 constructed examples across 20 languages. There were zero human review pairs. This development fixture cannot establish independent accuracy.

```bash
npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json
```

## Additional tools in 0.9.4

See [the prospective evaluation workflow](evaluation-0.9.4.md) for registration history, time-specific exports, calibration and benchmark readiness. The original backtest and release formats remain supported.
