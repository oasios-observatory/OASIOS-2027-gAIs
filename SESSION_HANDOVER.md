# OASIOS session handover

Updated 2026-12-23. Start in the directory containing this file and package.json.

## Resume here

The latest completed work separated cross-experiment deterministic template phrasing (`oasios-deterministic-template-v2`, distinct 30D parameters, similarity `< 0.98`) into an informational `template_overlap` metric inside `server/diagnosticGate.ts` (preserving strict `DUPLICATE_NARRATIVE`, intra-experiment, identical-parameter, and cross-experiment LLM checks, and keeping `max_boilerplate_rate_pct = 10%`), added diagnostic-specific `recovery_hint` / `resample_recommended` logic, bumped the app to `0.3.0` with the new logo and `OASIOS team` author attribution, gated the hosted Ephemeral Preview Mode banner on `K_SERVICE`, and fixed reverse-proxy origin checks for hosted Cloud Run previews. This builds on Scenarios sorting/filters, IndexedDB v2 + Discovery migration, Firebase controls moved into `Home → Database & Storage`, reviewer findings #1–#4, Node `>=22.18.0` compatibility, and Controlled Scenarios (Part A & B). No further implementation task is pending approval or in progress.

The project owner wants multilingual horizon scanning, transparent evidence review and reproducible scenario experiments. Preserve existing panels, research records, deterministic offline operation and JSON compatibility.

## Run and verify

Node.js `>=22.18.0` is supported and passes all checks (`engines.node`); Node.js `24.12+` LTS is recommended to avoid the `@firebase/ai` peer engine warning. Check `node --version` first.

```bash
npm ci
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

The current workspace passed 210 automated tests (across backend and frontend test files), schema checks, TypeScript, ESLint, and production build. Heavy views and panels are now lazy-loaded via `React.lazy()` + `Suspense` (shrinking the initial entry chunk from ~2.75 MB to ~2.1 MB, with `PdfReportTab` split into its own chunk); further incremental splitting of the largest files (`generateOasiosPdf.ts`, `signalEngine.ts`, `PdfReportTab.tsx`, etc.) is recommended as they are modified. Forwarded-host origin trust in `server.ts` honors `APP_URL`, `TRUST_PROXY=true`, and Cloud Run `K_SERVICE` (unless `TRUST_PROXY=false`), while direct local servers stay fail-closed. Earlier browser checks covered both manual entry points, search for Brier, direct reload at 390 px, all five PDF exports, and matched-seed A/B comparison. Firestore emulator rules (`npm run test:rules`) remain unverified in this environment because Java is not installed. These are point-in-time results, not a guarantee after changes.

## Where to look

| Area | Files and behavior |
| --- | --- |
| Navigation | `src/App.tsx`, `src/utils/workflow.ts`, and `src/components/Panel.tsx`. Five groups with hash routes, retained panel state, and `React.lazy()` + `Suspense` code-splitting (`OverviewTab` stays eager; `Discovery` stays mounted inside `Suspense` for scheduled checks). |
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
2. **Validate multilingual retrieval.** Twenty language packs cover eight mapped concepts. Detection and scoring are heuristics. `scripts/evaluate-discovery.mjs` and `reports/discovery-smoke.json` cover 160 dictionary examples (kanji-only Japanese detection was fixed from 2/8 to **8/8**; Chinese stays **8/8**). The separate 188-case classifier benchmark and 198 automated tests measure different things. The proposed 1,600-document independently labeled multilingual dataset has not been assembled.
3. **Verify optional services.** Crossref and GitHub returned live results. OpenAlex can return HTTP 429 without authentication; `OPENALEX_API_KEY` is optional on the server for higher rate limits. Ollama uses validated `OLLAMA_HOST` (default loopback port 11434). Gemma3:4b translated a Japanese test. No compatible embedding model was verified. Test `bge-m3` if available before claiming semantic search or cross-language duplicate quality. Never include credentials or private observations in releases.
4. **Strengthen prospective evaluation.** Replay uses current labels and links with a collection cutoff. Freeze dated forecasts, source coverage and ontology versions before measuring lead time. The atlas currently summarizes languages and entered geography. A geographic map, validated reranking and continuous background collection remain future work.
5. **Repo hygiene & emulator verification.** Only `bun.lock` is present at the repo root. Sample files `img.png` and `oasios-observatory-report-2026-12-11.pdf` remain at the root untouched. Run `npm run test:rules` in a local environment with Java and the Firebase emulator installed.

These are recommendations, not commitments. Ask what the owner wants next if no new task is given.

## Release checklist

Re-run checks above, smoke-test affected routes and inspect exported reports where relevant. Package the project directory with its single lockfile (`bun.lock`), seed, docs and this handover. Exclude `node_modules`, `dist`, `.env` (including any `OPENALEX_API_KEY`), live database files, personal exports and backups. Verify archive integrity and contents. Update this file when the baseline or known limitations change.
