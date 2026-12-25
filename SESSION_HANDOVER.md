# OASIOS session handover

Updated 2026-12-25. Start in the directory containing this file and package.json.

## Resume here

Follow [AGENTS.md](AGENTS.md) for model assignments and independent review. Continue in OASIOS-coding-session-24.12. The sibling 0.3.0 checkout and Git HEAD alone lack pending project work. Inspect Git status and preserve all edits, untracked files and ignored data. Do not reset or clean the worktree.

**Last checkpoint — [1.0.0-rc.1 feature freeze & release candidate audit](docs/release-candidate-1.0.0-rc.1.md)** (building on `0.9.7` [docs index](docs/README.md), [0.9.6 visual system and accessibility](docs/visual-system.md), 0.9.5 research workflow and usability, [0.9.4 prospective forecasts and external benchmark review](docs/evaluation-0.9.4.md), and [0.9.3 research methodology and transparency](docs/methodology-0.9.3.md)). Keep `package.json` version, ontology schemas, seeds, equations, and `reports/robustness-v0.9.0.json` at `0.9.0`.

What `1.0.0-rc.1` verified (2026-12-25, Node `v22.24.0`, single-model session `gemini-helium`, no new features added):
- **Revision `v1.0.0-rc.1`**: updated `src/constants/version.ts` (header badge, Documentation tab, PDF/Print/JSON provenance) while keeping `ENGINE_COMPAT_VERSION = "0.9.0"`.
- **Golden verification passed**: `npm run robustness -- --verify reports/robustness-v0.9.0.json` (exit `0`, `3886f553d650ff8bcce103b28302421993cd7450f500130afa9f3bb9af31559e`), `npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json` (exit `0`), `parameterAudit.json` (**0 summary diffs across 30 parameters / 1,331 contrasts**), isolated `/tmp` `oasios-package-v1` + SQLite archive round-trip (`deterministically_regenerated`, `0` issues), `npm run doctor` (Express 5 boot + `/api/health` + SPA), **18** markdown files (**0 broken links**), `check:schemas`, `tsc --noEmit`, `eslint .`, `vite build`, and **289/289** tests.
- **Open GA gates before tagging `1.0.0`** (detailed in [docs/release-candidate-1.0.0-rc.1.md](docs/release-candidate-1.0.0-rc.1.md)): independent fresh `Astra` review, local `npm run test:rules` (needs Java + Firestore emulator), manual multi-viewport/keyboard/`axe-core`/screen-reader & 7-PDF visual inspection, `package-lock.json` for `npm ci`, and isolated browser IndexedDB/Discovery/Source Governance backup check.

Prior checkpoint — [0.9.7 reproducibility, reporting and documentation](docs/README.md):

What `0.9.7` added:
- **Revision `v0.9.7` metadata** (`src/constants/version.ts`): header badge, Documentation tab, PDF/Print/JSON provenance, and `docs/workflow-guide.md` now show `v0.9.7` while keeping `ENGINE_COMPAT_VERSION = "0.9.0"`.
- **5-level reproduction taxonomy & conservative summaries** (`src/utils/reproductionLevels.ts`, `server/researchPackage.ts`, `scripts/research.ts`): classifies scenarios as `Archived`, `Integrity verified`, `Computationally replayed`, `Deterministically regenerated`, or `Independently reproduced` (never auto-assigned locally; requires external attestation with a 64-char SHA-256 digest). Added `replay --summary` and revision output on `verify`.
- **Backward-compatible optional package metadata** (`src/utils/packageEncoding.ts`, `server/researchPackage.ts`, `src/components/ExperimentsTab.tsx`): new `oasios-package-v1` browser exports attach optional `metadata_version: "1"` (revision, engine version, source revision, working state, runtime, seeds, evidence review state, model IDs, prompt-hash count, reproduction coverage, missing dependencies, verification status). Calling `pack(m)` or `portablePackage(m)` without `options` stays byte-for-byte identical, and historical packages without `metadata` still verify unchanged. Added conservative pre-replay readiness badges in **Design → Experiments**.
- **Consistent reporting across all 7 PDF modes** (`src/components/PdfReportTab.tsx`, `src/utils/generateOasiosPdf.ts`, `src/components/pdf/BriefingsAndLimitationsSection.tsx`): standardized `oasios_metadata` in JSON report bundles, `v0.9.7 · engine 0.9.0` in Report Payload Scope, and revision/methods/package lines in Vector PDF and Print Dossier HTML (preserving the `0.9.6` Latin-1 / Print-to-PDF notice).
- **Citable documentation & index**: added [docs/methods-and-limitations.md](docs/methods-and-limitations.md), [docs/README.md](docs/README.md) (organizing all flat `docs/*.md` files without moving or breaking links), and [CHANGELOG.md](CHANGELOG.md); updated `README.md`, `docs/research-packages.md`, and `docs/workflow-guide.md`.

Model substitution & verification note (2026-12-25, Node `v22.24.0`, non-git AI Studio copy with `bun.lock` only): implemented and verified in a single-model session (`gemini-helium`) rather than separate `Sol` / `Astra` sessions; an independent fresh `Astra` review remains recommended before entering `1.0 RC`. Checks passed: `check:schemas`, `tsc --noEmit`, `eslint .`, `vite build`, **289/289** automated tests (`src/__tests__/reproducibility097.test.ts` + `visualSystem096.test.ts` + `researchWorkflow095.test.ts` + `ontologyGraph.test.ts` + prior 270). Not run in this container (no `axe`/`playwright`/`puppeteer` or screen reader installed, no Java/Firestore emulator): multi-viewport Chromium screenshots, `axe-core` scans, Windows forced-colors verification, NVDA/VoiceOver checks, live cloud sync, and `npm run test:rules`.

Prior checkpoint — [0.9.6 visual system and accessibility](docs/visual-system.md):
- **Centralized revision metadata & header badge** (`src/constants/version.ts`, `src/components/WorkspaceHeader.tsx`, `src/components/DocumentationTab.tsx`): displays `v0.9.6` beside the OASIOS logo (`APP_REVISION = "0.9.6"`, `ENGINE_COMPAT_VERSION = "0.9.0"`).
- **Centralized design system tokens, typography & forced-colors** (`src/index.css`): semantic navy/teal/paper/surface/muted-text tokens (WCAG 2.2 AA contrast verified in tests), scalable `rem` typography roles with offline/multilingual fallbacks, 3 px `:focus-visible` outlines with `scroll-margin-top: 5rem`, `prefers-reduced-motion`, and `@media (forced-colors: active)`.
- **Comfortable / Compact density toggle** (`src/utils/densityPreference.ts`, `src/components/WorkspaceHeader.tsx`): scoped per account + storage mode, tolerates blocked `localStorage`, keeps hit areas >= 32 px (`compact`) / 40 px (`comfortable`) without hiding fields or altering precision.
- **Shared accessible UI primitives** (`src/components/ui/ObservatoryPrimitives.tsx`): `ObsStatusBadge`, `ObsAlertBanner` (`role="alert"` / `role="status"`), `ObsEmptyState`, `ObsScrollRegion` (keyboard-focusable labeled 2D scroll container), `ObsDataValue` (unavailable vs. zero), and `ObsChartFrame`.
- **Pilot migration & contrast fixes**: upgraded `OverviewTab.tsx`, `TrajectoryComparison.tsx`, `DatabaseTransferPanel.tsx`, and `OntologyLabTab.tsx` (preserving `ScenarioVisualizations.tsx` `indigo-*` vs. `teal-*` series distinction, mounted `<Discovery>`, all 20 routes, 7 PDF modes, and CSV semantics).
- **PDF Unicode / Print-to-PDF clarity** (`src/utils/generateOasiosPdf.ts`, `src/components/PdfReportTab.tsx`): added `Δ` (`Delta`) and `−` (`-`) transliteration, surfaced `PDF_UNICODE_LIMITATION_NOTE` next to download/print controls recommending browser **Print Dossier → Save as PDF** for Cyrillic/Arabic/Chinese/Japanese exports, and documented full tokens/limits in `docs/visual-system.md`.

Model substitution & verification note at 0.9.6 (2026-12-25, Node `v22.24.0`): single-model session (`gemini-helium`), **284/284** automated tests passed, `check:schemas`, `tsc --noEmit`, `eslint .`, `vite build` passed.

Prior checkpoint — **0.9.5 research workflow and usability**:
- **20 destinations across 6 workspaces** (including `Design → ontology-lab`), account/storage-mode-scoped last-view restoration (`src/utils/researchWorkspace.ts`), deep-link precedence, orientation strip with contextual **Back to …** and next-action links.
- **Unified Research Search (`Ctrl/⌘+K`)** (`src/utils/researchSearch.ts`, `src/components/WorkspaceHeader.tsx`) covering all 20 views plus experiments, scenarios, and signals by title/ID, with type filter pills, keyboard navigation, clear/empty/no-match states, focus return, and in-memory-only queries (never written to URLs/logs/shared storage).
- **6 optional non-mutating guided research paths** (`src/utils/guidedPaths.ts`, `src/components/GuidedPathBanner.tsx`): Exploratory, Evidence-based, Controlled, Robustness, Forecast (distinguishing workspace scorecards from CLI-only `oasios-forecast-registry-v1`), and Reproduction (separate from workspace import), with live prerequisite checks and scoped pause/resume/exit.
- **Actionable dashboard** (`src/components/OverviewTab.tsx`): source/scope/freshness strip, open review work (blocked batches, missing trajectories, quarantined signals), explicit *Unavailable / CLI-only* due forecast resolutions, storage/sync notices, loaded verification status, and guided-path launcher.
- **Explainable comparisons** (`src/utils/comparisonExplainer.ts`, `src/components/TrajectoryComparison.tsx`): seed match status, changed vs. unchanged ontology inputs, invariant repair counts, linked evidence coverage, explicit units (`yrs`, `0–1 index`), non-causal & controlled-isolation warnings; existing CSV and phase alignment preserved.
- **Transfer safety & unsaved-edit guard** (`src/utils/transferSafety.ts`, `src/components/DatabaseTransferPanel.tsx`): deterministic preview invalidation fingerprint across file/scope/destination/workspace changes, explicit additive-only & non-mutating cancel controls, omissions disclosure, 5-store **Storage Boundaries & Recovery Guide**, plus `beforeunload` and inline confirmation on sign-out/storage-mode switch.
- **7 PDF report modes** (`src/utils/reportPresets.ts`, including `weekly_brief` and `monthly_brief`), plus culprit-first `Gate & Collisions`, offline `Global Atlas`, and `Source Governance` JSON export/import.

Local 0.9.4 tools (`server/forecastRegistry.ts`, `server/benchmarkAudit.ts`, `scripts/forecast-registry.ts`, `scripts/benchmark-audit.ts`) and their tests remain present and unchanged. `reports/robustness-v0.9.0.json` SHA-256 unchanged (`cdeef8f3ef7060363b10242859065a230f605cc46001226bf81cdd116e7e5b06` raw file; `3886f553d650ff8bcce103b28302421993cd7450f500130afa9f3bb9af31559e` canonical replay digest recorded at 0.9.3).

Run `npm run --silent audit:parameters` for the isolated contrast report. The documentation panel uses src/constants/parameterAudit.json, checked against the executable audit by a regression test. All 1,331 contrasts across 30 inputs and 11 presets reproduced exactly on Node 22.22.2. Five of six inputs classified as inert still changed uncertainty outputs.

Prior verification on Node 22.22.2 (at 0.9.3) passed 244 tests, lint, build, diagnostics, the seed backtest, synthetic benchmark, canonical comparison excluding generation times, and 45 research checksums. Earlier verification on Node 22.24.0 (2026-12-24, non-git AI Studio copy) passed `check:schemas`, `tsc --noEmit`, `eslint .`, `vite build`, **258/258** automated tests, and strict robustness replay (`reports/robustness-v0.9.0.json` digest `3886f553d650ff8bcce103b28302421993cd7450f500130afa9f3bb9af31559e`). Fixed two `tsc --noEmit` errors in `plainLanguageReport.test.ts` and `plainLanguageReport.ts` and unified 401 `indigo-*` UI class tokens across 29 files to the navy/teal palette (keeping `ScenarioVisualizations.tsx` indigo-vs-teal series distinct).

The [0.9.2 technical audit](docs/technical-0.9.2.md) records 238 application tests passing on each of Node 22.22.2 and 24.12.0, 22 Firestore emulator tests, successful builds, 19 browser routes and five PDF exports. Use the [runtime-specific robustness references](docs/model-robustness.md). Hosted CI and independent human validation remain open.

The [0.9.1 preservation audit](docs/baseline-0.9.1.md) remains applicable. All 45 research file checksums matched at 0.9.2. Historical replay still shows 19 missing generation fingerprints, seven trajectory differences and 11 uncertainty differences. Preserve the original records.

Browser records are separate. Keep the original profile and origin, export Discovery and Database & Storage JSON from the original application, and verify record counts before retiring any copy. Preserve external SQLite archives and cloud data separately. Keep automatic sync off during migration.

Version 0.9 adds [independent evaluation tools](docs/independent-evaluation.md). The seed backtest has no eligible prospective records. The development benchmark remains synthetic and requires independent human review.

Version 0.8 adds [research packages](docs/research-packages.md), an optional SQLite archive and offline computational replay. The existing workspace is unchanged.

Version 0.7 introduces six navigation workspaces, a dashboard landscape, review links and phase-aligned trajectory comparisons. Stable URL prefixes remain unchanged. The [workflow guide](docs/workflow-guide.md) covers shortcuts, controls and export semantics. Use the 0.7 report with the current engine for exact replay.

Version 0.6 adds a separate Simulation Lab robustness study with Jansen estimates, paired structural alternatives and a canonical coefficient audit. See [Model robustness](docs/model-robustness.md). Use the runtime-specific verification commands in that guide. Node 22.22.2 reproduces the original report and Node 24.12.0 matches a separate regression fixture.

Version 0.5 adds reviewed parameter claims, opposing evidence traces, and offline multilingual benchmark scoring. See [Empirical foundations](docs/empirical-foundations.md). The bundled challenge is synthetic. Independent reviewer collection remains open.

Version 0.4 adds generation provenance, experiment manifest downloads and verification, separate coverage and output checks, and full-precision peak selection. See [the research integrity guide](docs/research-integrity.md). Existing records require no migration.

Version 0.3 separated cross-experiment deterministic template phrasing (`oasios-deterministic-template-v2`, distinct 30D parameters, similarity `< 0.98`) into an informational `template_overlap` metric inside `server/diagnosticGate.ts` (preserving strict `DUPLICATE_NARRATIVE`, intra-experiment, identical-parameter, and cross-experiment LLM checks, and keeping `max_boilerplate_rate_pct = 10%`), added diagnostic-specific `recovery_hint` / `resample_recommended` logic, bumped the app to `0.3.0` with the new logo and `OASIOS team` author attribution, gated the hosted Ephemeral Preview Mode banner on `K_SERVICE`, and fixed reverse-proxy origin checks for hosted Cloud Run previews. This builds on Scenarios sorting/filters, IndexedDB v2 + Discovery migration, Firebase controls moved into `Home → Database & Storage`, reviewer findings #1–#4, Node `>=22.18.0` compatibility, and Controlled Scenarios (Part A & B). No further implementation task is pending approval or in progress.

The project owner wants multilingual horizon scanning, transparent evidence review and reproducible scenario experiments. Preserve existing panels, research records, deterministic offline operation and JSON compatibility.

## Run and verify

Node.js `>=22.18.0` is supported and passes all checks (`engines.node`); Node.js `24.12+` LTS is recommended to avoid the `@firebase/ai` peer engine warning. Check `node --version` first.

```bash
npm install # or npm ci when package-lock.json is present (this checkout has bun.lock only)
npm run doctor
npm run check:schemas
npm test
npm run lint
npm run build
npm run run:canonical # optional: regenerate reports/ canonical preset snapshot
OASIOS_AUTO_SYNC_ON_START=false NODE_ENV=production npm start
```

Optional environment variables (neither is required locally; see `.env.example`):

- `OPENALEX_API_KEY`: optional server-side key passed to OpenAlex requests to avoid shared HTTP 429 rate limits; Crossref and GitHub do not require it.
- `TRUST_PROXY`: boolean toggle (default `false`). Set `TRUST_PROXY=true` only when running behind a trusted reverse proxy (e.g., Cloud Run / Nginx) that overwrites `X-Forwarded-Host`; otherwise spoofed headers are rejected by the same-origin CSRF check.
- `OLLAMA_HOST`: optional validated `http:`/`https:` URL (defaults to `http://localhost:11434`).

Open http://127.0.0.1:3000 unless the server prints another port. Run one process per data directory. Back up data/processed/oasios_store.json before upgrades. Missing storage initializes from data/seed. An empty experiment list is valid. Preserve unreadable files and restore a verified backup. A failed background write puts the API into an error state requiring investigation and restart.

An earlier baseline passed 210 automated tests (across backend and frontend test files), schema checks, TypeScript, ESLint, and production build. Heavy views and panels are now lazy-loaded via `React.lazy()` + `Suspense` (shrinking the initial entry chunk from ~2.75 MB to ~2.1 MB, with `PdfReportTab` split into its own chunk); further incremental splitting of the largest files (`generateOasiosPdf.ts`, `signalEngine.ts`, `PdfReportTab.tsx`, etc.) is recommended as they are modified. Forwarded-host origin trust in `server.ts` honors `APP_URL`, `TRUST_PROXY=true`, and Cloud Run `K_SERVICE` (unless `TRUST_PROXY=false`), while direct local servers stay fail-closed. Earlier browser checks covered both manual entry points, search for Brier, direct reload at 390 px, all five PDF exports, and matched-seed A/B comparison. The 0.9.1 audit ran the rules suite directly with a temporary Java runtime and emulator. These are point-in-time results, not a guarantee after changes.

## Where to look

| Area | Files and behavior |
| --- | --- |
| Navigation | `src/App.tsx`, `src/utils/workflow.ts`, `src/components/WorkspaceHeader.tsx`, and `src/components/Panel.tsx`. Six workspaces (`Overview`, `Discover`, `Evidence`, `Design`, `Explore`, `Publish`) with hash routes, retained panel state, navy/teal theme accents, and `React.lazy()` + `Suspense` code-splitting (`OverviewTab` stays eager; `Discovery` stays mounted inside `Suspense` for scheduled checks). |
| Manual | `src/components/IntelligenceGuide.tsx` and `DocumentationTab.tsx`. Home → Overview → Read the manual or `#/output/docs?guide=intelligence`. Keep examples and formulas synchronized with code. |
| Discovery | `#/inspect/discovery`. `src/components/Discovery.tsx`, `src/utils/discovery.ts`, `src/utils/discoveryBackup.ts`, `src/utils/regional.ts`, and `server/discovery.ts`. Browser inbox is separate from pooled evidence, supports versioned JSON export/import (`oasios-discovery-backup-v1`, 20 MB cap, legacy v0 import), validates source/task/model/target inputs (`400` vs `502`), and enforces 30 req/min per-IP rate limiting. |
| Existing evidence engine | `server/signalEngine.ts`, `feedConnectors.ts`, and `timeSeriesEngine.ts`. The original classifier remains in place. |
| Validation & Security | `server/diagnosticGate.ts`, `validationEngine.ts`, `server.ts`, and `security_spec.md`. Overall, unrelated, lineage, and informational `template_overlap` rates are tracked separately. Cross-experiment `oasios-deterministic-template-v2` pairs with distinct 30D parameters and `< 0.98` similarity report as informational `template_overlap` (excluding them from blocking `unrelated_boilerplate`), while exact/near duplicates (`>= 0.98`), intra-experiment collisions, identical-parameter template duplicates, and cross-experiment LLM collisions still block strictly (`max_boilerplate_rate_pct = 10%`). `recovery_hint` and `resample_recommended` reflect actual blocking reasons. Keep the 100-pair display cap separate from totals. `security_spec.md` includes `'controlled'`, and `server.ts` keeps direct local `x-forwarded-host` fail-closed. |
| Experiments & Canonical Set | `ControlledScenarioTab.tsx`, `ControlledResearchAddOns.tsx`, `server/controlledEngine.ts`, `server/controlledPresets.ts`, `server/parameterImpactMap.ts`, `server/canonicalSnapshot.ts`, and `scripts/run-canonical-presets.ts`. Clone-safe repair diff metadata, 11 versioned canonical presets with SHA-256 `content_hash`, 30-parameter impact badges (12 trajectory / 12 regime_narrative / 6 inert), One-Factor Ladder, Paired A/B Diff, and statistically isolated counterfactuals. `src/utils/parameterLabels.ts` covers 30 inputs. |
| Reports | `src/components/PdfReportTab.tsx`, `src/utils/reportPresets.ts`, `generateOasiosPdf.ts`, and `pdfSections/audience.ts`. Five templates and six independent switches. Save a digest snapshot before exporting discovery results. |
| Storage | `server/store.ts`, `server/writeSnapshot.mjs`, `server/routes.ts`, `src/services/localIndexedDb.ts`, `src/services/localWorkspaceStore.ts`, `src/services/discoveryStorage.ts`, and `src/utils/artifacts.ts`. Browser workspace storage uses IndexedDB v2 per-record incremental writes (`workspace_meta` + `workspace_records`) with transparent v1 migration; Discovery state and digests share the same IndexedDB database (`discovery_data`) with automatic `localStorage` migration. Read-only `GET`/`HEAD`/`OPTIONS` skip redundant `store.flush()` while preserving fail-closed `503` on storage error. |

Read docs/global-intelligence.md and docs/workflow-guide.md for operation and limitations. See reports/gate-comparison.json for the small policy regression exercise. Do not infer real-world accuracy from constructed cases.

## Known limits and recommended next work

1. **Long-term storage scaling.** Browser workspace records and Discovery data (watchlists, review notes, translations, and digest snapshots) now live in IndexedDB v2 (`oasios_observatory_local_v1`) with automatic migration from legacy `localStorage` / v1 blobs, and versioned JSON export/import (`oasios-discovery-backup-v1`) remains available. Standard database transfer and cloud sync still omit Discovery data, and scheduled checks require an open workspace. On the server side, `data/processed/oasios_store.json` (~921 KB) still uses a single atomic JSON snapshot worker; migrating the server store to SQLite (keeping JSON export/import) is the recommended next step once dataset volume grows substantially.
2. **Validate multilingual retrieval.** Twenty language packs cover eight mapped concepts. Detection and scoring are heuristics. `scripts/evaluate-discovery.mjs` and `reports/discovery-smoke.json` cover 160 dictionary examples (kanji-only Japanese detection was fixed from 2/8 to **8/8**; Chinese stays **8/8**). The separate 188-case classifier benchmark and **258** automated tests measure different things. The proposed 1,600-document independently labeled multilingual dataset has not been assembled.
3. **Verify optional services.** Crossref and GitHub returned live results. OpenAlex can return HTTP 429 without authentication; `OPENALEX_API_KEY` is optional on the server for higher rate limits. Ollama uses validated `OLLAMA_HOST` (default loopback port 11434). Gemma3:4b translated a Japanese test. No compatible embedding model was verified. Test `bge-m3` if available before claiming semantic search or cross-language duplicate quality. Never include credentials or private observations in releases.
4. **Strengthen prospective evaluation.** Replay uses current labels and links with a collection cutoff. Freeze dated forecasts in the local `forecastRegistry.ts` ledger (note: an exclusive `.lock` file left by a crashed process requires manual inspection before removal), source coverage, and ontology versions before measuring lead time. The atlas currently summarizes languages and entered geography. A geographic map, validated reranking and continuous background collection remain future work.
5. **Repo hygiene & emulator verification.** This checkout does not include `package-lock.json` (only `bun.lock`); regenerate/include `package-lock.json` before relying on `npm ci`. Unused legacy assets (`oasios_logo1_544b16e4.png`, `oasios-observatory-report-2026-12-11-1_75eb749e.pdf`, and `img.png`) were removed. Timestamped `reports/canonical-presets-*.json` snapshots accumulate across runs and can be pruned when archiving. Run `npm run test:rules` in a local environment with Java and the Firebase emulator installed.

These are recommendations, not commitments. Ask what the owner wants next if no new task is given.

## Release checklist

Re-run checks above, smoke-test affected routes and inspect exported reports where relevant. Package the project directory with package-lock.json for npm ci, seed, docs and this handover. Exclude `node_modules`, `dist`, `.env` (including any `OPENALEX_API_KEY`), live database files, personal exports and backups. Verify archive integrity and contents. Update this file when the baseline or known limitations change.
