# OASIOS research workflow

Updated for revision **0.9.7** (reproducibility, reporting & documentation, building on `0.9.6` visual system & accessibility and `0.9.5` workflow usability; engine and package compatibility remain `0.9.0`). See [Documentation Index](README.md), [Methods and Limitations](methods-and-limitations.md), and [Visual system & accessibility](visual-system.md) for tokens, contrast, density modes (`Comfortable` / `Compact` in the header), keyboard scroll regions, and PDF Unicode/Print-to-PDF guidance. The first row selects one of six workspaces (with the `v0.9.7` badge beside the logo) and the second opens one of **20 destinations**. Returning to a workspace restores its last location during the session (scoped by account and storage mode; explicit deep links always take precedence). Select the OASIOS logo for the dashboard. **View guide** opens contextual documentation. An orientation strip below the header shows the current location, a concise next action, and a **Back to …** link preserving prior filters when navigating between views. Browser Back remains fully supported.

| Workspace | Views (20 total) |
| --- | --- |
| Overview | Dashboard, Database & Storage |
| Discover | Global Signal Intelligence, Signal Feeds |
| Evidence | Source Governance, Time-Series Research, Gate & Collisions |
| Design | Experiments, Controlled Lab, Ontology Lab, Evolution, Multi-ASI |
| Explore | Scenarios & Validation, Compare trajectories, Calibration & Synthesis, Phase Space, Correlations & Provenance, Simulation Lab |
| Publish | Reports, Documentation |

Use **Search** or **Ctrl+K** (⌘K on macOS). Search **views (20), experiments, scenarios and signals** by title or ID within the active accessible workspace. Filter by type, use arrow keys to move through matches, press Enter to open, Clear to reset, and Escape to close (returning focus to the trigger button). Queries stay in memory and are never written to URLs, logs, or shared storage. Original URL prefixes remain valid.

Bookmark the address bar after selecting a view. Examples include `#/inspect/gate-collisions?experiment=ID`, `#/generate/controlled?mode=ladder`, `#/generate/ontology-lab`, `#/analyze/phase-space?view=signals`, `#/output/reports?mode=weekly_brief`, and `#/output/reports?mode=validation_sensitivity_report`. Replace `ID` with the experiment identifier.

## Optional guided research paths

From the dashboard you can start any of **6 optional guided paths** without hiding direct expert access: **Exploratory**, **Evidence-based**, **Controlled**, **Robustness**, **Forecast**, and **Reproduction**. The guided bar shows the current step, prerequisites, missing inputs (derived read-only from loaded state), and what the next action does. Paths can be paused, resumed, or exited per account and storage mode, and moving between steps **never** generates, approves, syncs, overwrites, or resolves records.

## Dashboard and research checks

[Desktop dashboard preview with seed data](screenshots/dashboard-0.7.png)

Select a point or use the scenario selector below the landscape to inspect a record. The horizontal axis shows years to horizon. The vertical axis shows a model-derived peak flashpoint index. The default vertical scale fits the selected method. Enable **Full 0–1 scale** when comparing different filters. Points can overlap. The selector lists each plotted record separately. Controlled counterfactuals use diamonds. The plot includes all statuses with usable coordinates. Records missing either coordinate stay in the workspace and are omitted from the plot.

Open the check counts to review publication blocks, missing trajectories or rejected scenarios. **Clear** removes a dashboard review filter. The **Actionable queue & status** strip shows explicit source, scope, and freshness metadata: open review work (blocked batches, missing trajectories, unverified signals), storage & sync notices, loaded verification status, and **Due forecast resolutions** (explicitly labeled unavailable in the browser because `oasios-forecast-registry-v1` is CLI-only). Missing data is never inferred as zero or backed up.

## Compare trajectories

[Paired trajectory preview with seed data](screenshots/trajectory-comparison-0.7.png)

Start at **Explore → Compare trajectories**, from the landscape or from a scenario detail. Choose two distinct records and one of five indices. A uses a solid line and circles. B uses a dashed line and squares. Swap the order to reverse the signed difference. Use the phase buttons below the chart to inspect individual values without a pointer.

The comparison aligns the five named phases, even when horizons differ. Review the calendar years before interpreting differences. Model bands use the bounds stored on each phase. Missing, repeated or invalid measurements appear as gaps. The comparison does not interpolate missing observations. Controlled cases can be compared descriptively without entering pooled research statistics.

The **Comparison explanation summary** below the table reports seed match status (`matched`, `different`, or `unavailable`), changed vs. unchanged ontology inputs, invariant repair counts, linked evidence coverage, explicit units (`yrs` and `0–1 index`), and compatibility warnings (e.g., mixed controlled vs. empirical runs, differing horizons, reconstructed trajectories). Comparisons are descriptive only and do not imply causation.

**Link to this pair** puts both scenario identifiers, metric and band visibility in the URL. Recipients need access to the same records. **Export CSV** includes identifiers, generation methods, validation status, reconstruction flags when available, phase years, values, bounds and B minus A. Missing fields stay blank. The CSV always includes available bounds even when shading is hidden. Comparisons do not update saved records.

## Controlled Lab & Ontology Lab

Choose one of 11 versioned presets, enter manual values, or interpolate between two anchors. Locked inputs expose inconsistent settings. For unlocked inputs with automatic repair enabled, compare the requested and applied values before interpreting results.

Use One-Factor Ladder to vary one field across its range. A repair can change additional inputs. Check the repair flag on each step. Use Paired Diff to compare two selected scenarios. Numerical deltas use B minus A. The most recent comparison and ladder are available in Reports.

Open **Design → Ontology Lab** for a read-only dependency graph of the frozen `0.9.0` ontology: 10 subsystems (30 parameters), 8 cross-field invariants, 9 regime tag rules, 8 downstream outputs, empirical sensitivity counts, live non-controlled corpus spread, and 8 multilingual Discovery concept packs (20 languages).

Controlled runs are non-empirical counterfactuals excluded from pooled statistics. Run `npm run run:canonical` to create a regression snapshot. The read-only endpoint `/api/reports/canonical-presets/latest` selects the newest valid snapshot by generation time. Compare engine version, preset versions and hashes before interpreting a historical snapshot.

## Inspecting collisions

Click a gate badge to inspect its experiment. Choose the pooled report for an assessment across the workspace. The culprit-first view highlights blocking scenarios inline, surfaces semantic warnings with fix guidance, and lists filterable colliding/overlapping pairs side by side. Highlighting shows shared words. The scores use normalized content-token overlap with quantities retained. Wildcards also use exact item overlap.

The overall, unrelated and lineage percentages each count distinct affected scenarios divided by all eligible scenarios. Categories can overlap. Controlled scenarios are excluded. The 100 strongest pairs are retained for inspection. Counts and gate calculations use the full scan.

The default unrelated limit is 10%. Equality passes this rule. Inherited partial similarity produces an advisory. Cross-experiment deterministic template phrasing (`oasios-deterministic-template-v2`, distinct 30D parameters, similarity `< 0.98`) reports as informational `template_overlap`. Complete matching narrative sections or at least four sections with matching coverage and similarity of 98% or higher in every section block even among relatives. Independent semantic, repair and evidence checks remain in force. Historical assessments can lack pair evidence. Select Reassess current batch to preview the current policy on the available scenario and signal records. This leaves the historical decision unchanged.

## Signals and sensitivity

Review source verification and independence under Evidence (**Source Governance** supports JSON Export/Import in Merge or Replace mode). In Discover, the **Global Signal Intelligence** 5-step pipeline includes the offline interactive **Global Atlas**. In Explore, switch Phase Space between scenarios and signals. Confidence and relevance describe evidence quality. Marker size reflects event multiplicity. For Time-Series Research, check feed coverage and the rolling window before interpreting bursts. Lag correlations require sufficient overlap and cannot establish causation. The PDF uses the report corpus and its documented time window, which can differ from an interactive filter.

Run Simulation Lab with recorded seeds and replication settings. Morris rankings estimate input influence, confidence intervals summarize repeated seeds, and normalized comparisons hold the generation method settings consistent. These measures describe model behavior. Use Save Summary to retain a named server snapshot.

## Reports and transfer safety

| Report (7 modes) | Typical use | Page target |
| --- | --- | --- |
| Executive Brief | Readiness, frontier differences and priorities | 1–2 |
| Weekly Brief | 7-day UTC operational brief vs. prior 7 days | 2–3 |
| Monthly Brief | 30-day UTC strategic brief with weekly sub-buckets vs. prior 30 days | 3–4 |
| Counterfactual Stress Test | Manifest, repairs, canonical regression, ladder and paired changes | 3–6 |
| Signal Intelligence Digest | Feed health, governance, trends, signal projection and temporal evidence | 3–5 |
| Validation & Sensitivity Report | Validator ledger, replication, sensitivity and collision audit | 4–6 |
| Deep Dive Dossier | Extended findings, Multi-ASI interactions, exemplars, parameters and limitations | Variable |

Each preset resets section defaults. Six analytical switches are independent. Optional content, missing data and corpus size change page counts. A missing analysis is not a zero result.

In **Overview → Database & Storage**, imports are **additive merges only** (no destructive replacement) with dry-run previews showing destination, counts, skipped duplicates, rejected items, and omissions. Any change to the selected file, scope, destination, or existing workspace records invalidates the preview fingerprint and requires re-running dry-run inspection before commit. Canceling a preview is non-mutating. OASIOS keeps five separate storage layers with zero automatic migration or background sync: **Local Server JSON**, **Browser IndexedDB** (workspace + separate Discovery store), **Firebase Firestore** (optional manual Push/Pull), **External SQLite Archive** (CLI `research.ts`), and **CLI Forecast Ledgers & Packages** (`forecastRegistry.ts`, manifests).

The browser retains the latest result per research tool, account, origin and storage mode. The cache uses engine and schema versions, UTC timestamps and SHA-256 input fingerprints. It is local to the browser and separate from server backups and cloud synchronization. Use a trusted profile. Clearing site data removes cached artifacts. Re-run analyses after replacing a database and check timestamps before publication. Named sweeps and stored experiment assessments retain their existing storage paths.

## Gate regression check

See [comparison results](../reports/gate-comparison.json). To reproduce, run `node scripts/compare-gates.mjs /path/to/previous/project` with a trusted extracted previous revision and its dependencies. The four seed batches and pooled report stayed clear. In five constructed cases the prior gate blocked two partial inheritance examples. The revised gate cleared both and still blocked the exact, near and unrelated cases. These examples test policy behavior. They cannot establish operational error rates or explain a historical increase in failures.
