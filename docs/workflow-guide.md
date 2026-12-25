# OASIOS research workflow

As of version 0.7, the first row selects a workspace and the second opens a view. Returning to a workspace restores its last location during the session. Select the OASIOS logo for the dashboard. **View guide** opens contextual documentation. Browser Back returns to the previous view.

| Workspace | Views |
| --- | --- |
| Overview | Dashboard, Database & Storage |
| Discover | Global Signal Intelligence, Signal Feeds |
| Evidence | Source Governance, Time-Series Research, Gate & Collisions |
| Design | Experiments, Controlled Lab, Evolution, Multi-ASI |
| Explore | Scenarios & Validation, Compare trajectories, Calibration & Synthesis, Phase Space, Correlations & Provenance, Simulation Lab |
| Publish | Reports, Documentation |

Use **Find a view** or **Ctrl+K** (⌘K on macOS). Search by workspace, title or route name, use the arrow keys to move through matches and press Enter. Escape closes the finder. The original URL prefixes remain valid.

Bookmark the address bar after selecting a view. Examples include `#/inspect/gate-collisions?experiment=ID`, `#/generate/controlled?mode=ladder`, `#/analyze/phase-space?view=signals` and `#/output/reports?mode=validation_sensitivity_report`. Replace ID with the experiment identifier.

## Dashboard and research checks

[Desktop dashboard preview with seed data](screenshots/dashboard-0.7.png)

Select a point or use the scenario selector below the landscape to inspect a record. The horizontal axis shows years to horizon. The vertical axis shows a model-derived peak flashpoint index. The default vertical scale fits the selected method. Enable **Full 0–1 scale** when comparing different filters. Points can overlap. The selector lists each plotted record separately. Controlled counterfactuals use diamonds. The plot includes all statuses with usable coordinates. Records missing either coordinate stay in the workspace and are omitted from the plot.

Open the check counts to review publication blocks, missing trajectories or rejected scenarios. **Clear** removes a dashboard review filter. The checks-passed card opens scenarios that passed the configured pipeline. Validation and empirical grounding remain separate. Recent experiments link to their associated scenarios.

## Compare trajectories

[Paired trajectory preview with seed data](screenshots/trajectory-comparison-0.7.png)

Start at **Explore → Compare trajectories**, from the landscape or from a scenario detail. Choose two distinct records and one of five indices. A uses a solid line and circles. B uses a dashed line and squares. Swap the order to reverse the signed difference. Use the phase buttons below the chart to inspect individual values without a pointer.

The comparison aligns the five named phases, even when horizons differ. Review the calendar years before interpreting differences. Model bands use the bounds stored on each phase. Missing, repeated or invalid measurements appear as gaps. The comparison does not interpolate missing observations. Controlled cases can be compared descriptively without entering pooled research statistics.

**Link to this pair** puts both scenario identifiers, metric and band visibility in the URL. Recipients need access to the same records. **Export CSV** includes identifiers, generation methods, validation status, reconstruction flags when available, phase years, values, bounds and B minus A. Missing fields stay blank. The CSV always includes available bounds even when shading is hidden. Comparisons do not update saved records.

## Controlled Lab

Choose one of 11 versioned presets, enter manual values, or interpolate between two anchors. Locked inputs expose inconsistent settings. For unlocked inputs with automatic repair enabled, compare the requested and applied values before interpreting results.

Use One-Factor Ladder to vary one field across its range. A repair can change additional inputs. Check the repair flag on each step. Use Paired Diff to compare two selected scenarios. Numerical deltas use B minus A. The most recent comparison and ladder are available in Reports.

Controlled runs are non-empirical counterfactuals excluded from pooled statistics. Run `npm run run:canonical` to create a regression snapshot. The read-only endpoint `/api/reports/canonical-presets/latest` selects the newest valid snapshot by generation time. Compare engine version, preset versions and hashes before interpreting a historical snapshot.

## Inspecting collisions

Click a gate badge to inspect its experiment. Choose the pooled report for an assessment across the workspace. Sort or search the table and select a pair to compare matched sections. Highlighting shows shared words. The scores use normalized content-token overlap with quantities retained. Wildcards also use exact item overlap.

The overall, unrelated and lineage percentages each count distinct affected scenarios divided by all eligible scenarios. Categories can overlap. Controlled scenarios are excluded. The 100 strongest pairs are retained for inspection. Counts and gate calculations use the full scan.

The default unrelated limit is 10%. Equality passes this rule. Inherited partial similarity produces an advisory. Complete matching narrative sections or at least four sections with matching coverage and similarity of 98% or higher in every section block even among relatives. This conservative near-duplicate cutoff is provisional. Independent semantic, repair and evidence checks remain in force. Historical assessments can lack pair evidence. Select Reassess current batch to preview the current policy on the available scenario and signal records. This leaves the historical decision unchanged.

## Signals and sensitivity

Review source verification and independence under Evidence. In Explore, switch Phase Space between scenarios and signals. Confidence and relevance describe evidence quality. Marker size reflects event multiplicity. For Time-Series Research, check feed coverage and the rolling window before interpreting bursts. Lag correlations require sufficient overlap and cannot establish causation. The PDF uses the report corpus and its documented time window, which can differ from an interactive filter.

Run Simulation Lab with recorded seeds and replication settings. Morris rankings estimate input influence, confidence intervals summarize repeated seeds, and normalized comparisons hold the generation method settings consistent. These measures describe model behavior. Use Save Summary to retain a named server snapshot.

## Reports and persistence

| Report | Typical use | Page target |
| --- | --- | --- |
| Executive Brief | Readiness, frontier differences and priorities | 1–2 |
| Counterfactual Stress Test | Manifest, repairs, canonical regression, ladder and paired changes | 3–6 |
| Signal Intelligence Digest | Feed health, governance, trends, signal projection and temporal evidence | 3–5 |
| Validation & Sensitivity Report | Validator ledger, replication, sensitivity and collision audit | 4–6 |
| Deep Dive Dossier | Extended findings, Multi-ASI interactions, exemplars, parameters and limitations | Variable |

Each preset resets section defaults. Six analytical switches are independent. Optional content, missing data and corpus size change page counts. A missing analysis is not a zero result.

The browser retains the latest result per research tool, account, origin and storage mode. The cache uses engine and schema versions, UTC timestamps and SHA-256 input fingerprints. It is local to the browser and separate from server backups and cloud synchronization. Use a trusted profile. Clearing site data removes cached artifacts. Re-run analyses after replacing a database and check timestamps before publication. Named sweeps and stored experiment assessments retain their existing storage paths.

## Gate regression check

See [comparison results](../reports/gate-comparison.json). To reproduce, run `node scripts/compare-gates.mjs /path/to/previous/project` with a trusted extracted previous revision and its dependencies. The four seed batches and pooled report stayed clear. In five constructed cases the prior gate blocked two partial inheritance examples. The revised gate cleared both and still blocked the exact, near and unrelated cases. These examples test policy behavior. They cannot establish operational error rates or explain a historical increase in failures.
