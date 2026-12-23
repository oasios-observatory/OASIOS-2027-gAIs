# OASIOS research workflow

The first row selects a workflow. The second row opens a view. Selecting a group restores its last location during the session. Use the Docs button to open the current view’s guide. Browser Back returns to the research panel.

| Workflow | Views |
| --- | --- |
| Home | Overview, Database & Storage |
| Generate | Experiments, Evolution, Multi-ASI, Controlled Lab |
| Inspect | Scenarios & Validation, Gate & Collisions, Signal Feeds, Source Governance, Time-Series Research |
| Analyze | Calibration & Synthesis, Phase Space, Correlations & Provenance, Simulation Lab |
| Output | Reports, Documentation |

Bookmark the address bar after selecting a view. Examples include `#/inspect/gate-collisions?experiment=ID`, `#/generate/controlled?mode=ladder`, `#/analyze/phase-space?view=signals` and `#/output/reports?mode=validation_sensitivity_report`. Replace ID with the experiment identifier.

## Controlled Lab

Choose one of 11 versioned presets, enter manual values, or interpolate between two anchors. Locked inputs expose inconsistent settings. For unlocked inputs with automatic repair enabled, compare the requested and applied values before interpreting results.

Use One-Factor Ladder to vary one field across its range. A repair can change additional inputs. Check the repair flag on each step. Use Paired Diff to compare two selected scenarios. Numerical deltas use B minus A. The most recent comparison and ladder are available in Reports.

Controlled runs are non-empirical counterfactuals excluded from pooled statistics. Run `npm run run:canonical` to create a regression snapshot. The read-only endpoint `/api/reports/canonical-presets/latest` selects the newest valid snapshot by generation time. Compare engine version, preset versions and hashes before interpreting a historical snapshot.

## Inspecting collisions

Click a gate badge to inspect its experiment. Choose the pooled report for an assessment across the workspace. Sort or search the table and select a pair to compare matched sections. Highlighting shows shared words. The scores use normalized content-token overlap with quantities retained. Wildcards also use exact item overlap.

The overall, unrelated and lineage percentages each count distinct affected scenarios divided by all eligible scenarios. Categories can overlap. Controlled scenarios are excluded. The 100 strongest pairs are retained for inspection. Counts and gate calculations use the full scan.

The default unrelated limit is 10%. Equality passes this rule. Inherited partial similarity produces an advisory. Complete matching narrative sections or at least four sections with matching coverage and similarity of 98% or higher in every section block even among relatives. This conservative near-duplicate cutoff is provisional. Independent semantic, repair and evidence checks remain in force. Historical assessments can lack pair evidence. Select Reassess current batch to preview the current policy on the available scenario and signal records. This leaves the historical decision unchanged.

## Signals and sensitivity

Review source verification and independence under Inspect. In Analyze, switch Phase Space between scenarios and signals. Confidence and relevance describe evidence quality. Marker size reflects event multiplicity. For Time-Series Research, check feed coverage and the rolling window before interpreting bursts. Lag correlations require sufficient overlap and cannot establish causation. The PDF uses the report corpus and its documented time window, which can differ from an interactive filter.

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
