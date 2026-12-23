# OASIOS session handover

Updated 2026-12-23. Start in the directory containing this file and package.json.

## Resume here

The last completed feature was the searchable 12-chapter Global Signal Intelligence manual. The source baseline is OASIOS-2027-dashboard-guide.zip. OASIOS-2027-handover.zip adds this file only. Use the handover archive or the working tree under global/OASIOS-2027-gAIs-main. The separate OASIOS-2027-workflows directory is older.

The project owner wants multilingual horizon scanning, transparent evidence review and reproducible scenario experiments. Preserve existing panels, research records, deterministic offline operation and JSON compatibility. Deliver tested updates as a new ZIP. No further implementation task is pending approval or in progress.

## Run and verify

Use Node.js 24.12 or newer. Check node --version first. The previous session used a temporary Node installation. Do not assume it still exists.

```bash
npm ci
npm run check:schemas
npm test
npm run lint
npm run build
OASIOS_AUTO_SYNC_ON_START=false NODE_ENV=production npm start
```

Open http://127.0.0.1:3000 unless the server prints another port. Run one process per data directory. Back up data/processed/oasios_store.json before upgrades. Missing storage initializes from data/seed. An empty experiment list is valid. Preserve unreadable files and restore a verified backup. A failed background write puts the API into an error state requiring investigation and restart.

The dashboard release passed 188 tests, schema checks, TypeScript, ESLint and production build. The build warned about large chunks. Browser checks covered both manual entry points, search for Brier, and direct reload at 390 px. Earlier checks exercised all five PDF exports and matched-seed A/B comparison. Firestore emulator rules were not verified. These are prior results, not a guarantee after changes.

## Where to look

| Area | Files and behavior |
| --- | --- |
| Navigation | src/App.tsx, src/utils/workflow.ts and src/components/Panel.tsx. Five groups with hash routes and retained panel state. |
| Manual | src/components/IntelligenceGuide.tsx and DocumentationTab.tsx. Home → Overview → Read the manual or #/output/docs?guide=intelligence. Keep examples and formulas synchronized with code. |
| Discovery | #/inspect/discovery. src/components/Discovery.tsx, src/utils/discovery.ts, src/utils/regional.ts and server/discovery.ts. Browser inbox is separate from pooled evidence. |
| Existing evidence engine | server/signalEngine.ts, feedConnectors.ts and timeSeriesEngine.ts. The original classifier remains in place. |
| Validation | server/diagnosticGate.ts and validationEngine.ts. Overall, unrelated and lineage rates can overlap. Unrelated reuse above 10% by default blocks publication. Complete and near duplicates block regardless of ancestry. The 98% near-duplicate cutoff is provisional. Keep the 100-pair display cap separate from totals. |
| Experiments | ControlledScenarioTab.tsx and ControlledResearchAddOns.tsx under src/components. Controlled counterfactuals stay outside pooled statistics. src/utils/parameterLabels.ts covers 30 inputs. |
| Reports | src/components/PdfReportTab.tsx, src/utils/reportPresets.ts, generateOasiosPdf.ts and pdfSections/audience.ts. Five templates and six independent switches. Save a digest snapshot before exporting discovery results. |
| Storage | server/store.ts, server/writeSnapshot.mjs, server/routes.ts and src/utils/artifacts.ts. Browser artifacts are separate from server snapshots. |

Read docs/global-intelligence.md and docs/workflow-guide.md for operation and limitations. See reports/gate-comparison.json for the small policy regression exercise. Do not infer real-world accuracy from constructed cases.

## Known limits and recommended next work

1. **Protect research data first.** Watchlists, review notes, translations and digest snapshots live in browser local storage scoped by account and mode. Standard database transfer and cloud sync omit them. Export JSON before clearing data. Consider versioned import, round-trip tests and durable indexed storage. Scheduled checks currently require an open workspace.
2. **Validate multilingual retrieval.** Twenty language packs cover eight mapped concepts. Detection and scoring are heuristics. scripts/evaluate-discovery.mjs and reports/discovery-smoke.json cover 160 dictionary examples. The separate 188-case classifier benchmark and 188 automated tests measure different things. The proposed 1,600-document independently labeled multilingual dataset has not been assembled.
3. **Verify optional services.** Crossref and GitHub returned live results. OpenAlex returned HTTP 429. OPENALEX_API_KEY is optional on the server. Ollama uses server loopback port 11434. Gemma3:4b translated a Japanese test. No compatible embedding model was verified. Test bge-m3 if available before claiming semantic search or cross-language duplicate quality. Never include credentials or private observations in releases.
4. **Strengthen prospective evaluation.** Replay uses current labels and links with a collection cutoff. Freeze dated forecasts, source coverage and ontology versions before measuring lead time. The atlas currently summarizes languages and entered geography. A geographic map, validated reranking and continuous background collection remain future work.

These are recommendations, not commitments. Ask what the owner wants next if no new task is given.

## Release checklist

Re-run checks above, smoke-test affected routes and inspect exported reports where relevant. Package the project directory with its lockfile, seed, docs and this handover. Exclude node_modules, dist, .env, live database files, personal exports and backups. Verify ZIP integrity and contents. Update this file when the baseline or known limitations change.
