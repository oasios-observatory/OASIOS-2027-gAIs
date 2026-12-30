# Phase 0 baseline and recovery record

P0-01 • 30 December 2026 • Checkpoint 0A

The scope is preservation, inventory, isolated restoration and pre-change verification. Only this record and the handover change in the checkout. Persistence work awaits checkpoint review.

## Original checkout

Git worktree `aac7dd93733d28cc6c521bbd347d1e7e3e77b734` was clean, with no pending, untracked or ignored files reported. The archive-only description in the historical handover does not apply here. App revision 1.0.0-rc.1 retains engine compatibility 0.9.0. Preserve original equations, schemas, seeds, versions and fingerprints.

| Holding | Inventory and verification |
| --- | --- |
| Tracked tree | 470 files, 9,372,081 bytes |
| Seed snapshot | `data/seed/oasios_store.json`, version 1, 972,577 bytes, SHA-256 `1736d8f7e4f16bb7986511e37afaca8290d79f0fcef9d53c8048ae86d2a8623c` |
| Historical reports | All 20 JSON files parsed, 216,664 bytes. RC.1 robustness file SHA-256 `480d6bb71f0ebcdcc1380c44d570730f51ed0c8c0e65b839ce1a939a9998915e` |
| Dependency baseline | Authoritative package-lock.json SHA-256 `52d810a1a6ae892cf03eeb3f2c3ca78553df01652e08f8ff9c795712dc8f9743`. bun.lock remains a mirror |
| Local operational data | Only placeholders in processed, raw and exports. No operational SQLite, WAL, legacy processed JSON, DVL ledgers or weekly snapshots found in this checkout |
| Separate holdings | Browser workspace and Discovery, cloud records, personal packages and external SQLite archives remain unverified. Their absence from Git says nothing about their existence elsewhere |

The seed contains 4 experiments, 19 parameter sets, 55 signals, 17 feeds, 42 parameter-set links, 19 scenarios, 42 scenario links, 75 validation results, 8 quantitative observations and 4 scorecards. Of 285 records, 244 carry illustrative origin and 41 carry verified external origin. These are stored labels. All 19 scenario schema versions are 0.1.0.

In-memory Python inspection resolved 300 direct references across experiments, parameter sets, scenarios, signals, both link collections and validation results. No duplicate IDs within collections, duplicate link pairs or experiment mismatches between scenarios and parameter sets were found. Parent lists were empty.

## Recovery exercise

Private scratch directory `P0-01-aac7dd9` holds the tracked source and research files, outside the checkout. Treat it as temporary local recovery evidence. No credentials, live workspaces or external holdings were requested. The tar contains full tracked content and must remain private.

| Private artifact | SHA-256 |
| --- | --- |
| source.tar | `95eb391870f592fbe5d50424f43ea2570d6b6bac99a4ea94bf06e65f40e66846` |
| inventory.json | `524e2a4972f16de7490a9359cf8622f59fe194d46ca07c3544214f6e621a63cf` |

A Git archive of the original revision was extracted into an empty private directory. Each tracked path was checked byte-for-byte against both the archive member and the restored file. All 470 matched. The inventory records path, size and SHA-256 for each. For recovery verify both outer digests, extract into a new empty directory, compare the full file set and hashes against the inventory before running the application, then use a separate disposable copy for tests. Disable startup sync with `OASIOS_AUTO_SYNC_ON_START=false`. Do not point the restore at original browser or cloud data.

This proves tracked source and seed restoration only. It cannot establish operational database recovery or SQLite/JSON parity. The backend defaults to SQLite while some CLI tools select processed or seed JSON. No store was selected or migrated in the original checkout. See [storage recovery](../README.md#storage-recovery) and [research integrity](research-integrity.md).

## Fresh checks on the archived revision

Linux x86_64, npm 10.9.7, isolated Node 24.12.0 from .nvmrc unless stated. The host default was Node 22.22.2. Initial npm cache permissions and sandbox IPC restrictions were environmental. Checks below used a temporary cache, local loopback and tsx IPC with startup synchronization disabled. No production workspace was used.

| Check | Fresh result |
| --- | --- |
| npm ci --no-audit --no-fund | Passed, 411 packages |
| npm run check:schemas | Passed |
| npm run doctor | Exit 1 before and after build. Production server and health probe passed. Missing dist/index.html is an issue. No .env supplied |
| npm test | 441 passed of 442, 20 suites, none skipped. Active snapshot audit returned 200 instead of expected 404. The test at server/__tests__/researchToolsRoutes.test.ts line 100 branches on legacy JSON existence. The route at server/routes/researchToolsRoutes.ts line 498 exports the active store |
| npm run lint | Failed after schema checks with 42 TypeScript duplicate identifier or redeclaration diagnostics. Independent node_modules/.bin/eslint . reported 23 errors |
| npm run build | Failed during Vite compilation on duplicate timer declarations. No usable production bundle established |
| npm run --silent audit:parameters | 30 parameters, 1,331 evaluated contrasts, no rejections. All fields in the checked-in parameterAudit.json summaries matched |
| npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json | Passed with 49449e7f29e796331cabe975c040b82f07f64645a4d2f611c1afd34529046fc8 |

Timer diagnostics affect ControlledScenarioTab, DailySignalBriefPanel, DvlWorkbenchPanel, EvolutionTab, ExperimentsTab, MultiAsiTab, ScenariosTab and StudySynthesisPanel under src/components. No source fixes were applied.

### Strict robustness replay

The CI command `npm run robustness -- --verify reports/robustness-v1.0.0-rc.1.json` failed on pinned Node 24.12.0. A recursive comparison with the in-memory replay found 118 differing numbers (maximum absolute difference 4.440892098500626e-16) and report_sha256. Against the Node 24 fixture in [model robustness](model-robustness.md), the same runtime had zero numeric differences but manifest.source_sha256 and report_sha256 differed. Neither strict Node 24 check passed.

On Node 22.22.2, `node --import tsx scripts/run-robustness.ts --verify reports/robustness-v1.0.0-rc.1.json` passed exactly with 212d8a10b70045090bbd89d9a2e007ff863ca86cee371a586accc7df5f36005e. No reference was regenerated or relaxed. Keep runtime selection and reference reconciliation open for review.

### Firestore rules

All 22 tests passed with npm run test:rules using an isolated demo configuration, OpenJDK 21.0.13.1, firebase-tools 15.40.0 and Firestore emulator 1.22.0. The first attempt using firebase-tools 16.0.1 refused Java 21 because that CLI requires Java 25. No live cloud verification is implied.

## Checkpoint 0A

Tracked recovery passed. The application baseline has open failures and live data recovery remains unverified. Stop for owner review before P0-02. Do not treat the baseline as an operational release.

## P0-01A stabilization

Scope approved after checkpoint 0A. Restore compilation, correct the active-store test and reconcile the CI toolchain. No changes to persistence, equations, original references, schema versions or operational data. P0-02 remains paused.

- Removed eight duplicate timer imports and five repeated declarations. Preserved each timer's original inputs.
- The route regression checks the hash of the actual active-store export and retains the missing-input rejection. A fresh export could have a different saved_at timestamp.
- The additive Linux x64 Node 24.12.0 RC.1 fixture reproduced the pre-change digest recorded during baseline inspection. Its manifest matched the original RC.1 manifest exactly. The full output matched the historical Node 24 fixture after accounting solely for source_sha256 and report_sha256. The new file SHA-256 is 05fee9279358e99827aa406b162b7a7c79efc90cb155143905d342501e9f3bcd.
- Both [strict replay commands](model-robustness.md#reproduce-the-reference-study) passed locally using the same Node 24 dependency installation. The Node 24 report digest was f16c4c74adc2c15b7761b3bf6953f76ffbe55234de57236dfbc5135c6b0216b5. Node 22.22.2 reproduced the original RC.1 digest above. No comparison tolerances changed.
- The first run after updating CI failed the workflow regression because the Node 22 command used a direct runner. Restored the npm wrapper and added checks for the Node 24 reference and Firebase CLI pin.

Fresh isolated Linux x64 verification on Node 24.12.0 and npm 10.9.7 with startup sync off passed the offline locked install, schema parity, lint, build, doctor, synthetic benchmark and all 442 application tests in 20 suites. The final CI regression edit also passed targeted ESLint and project TypeScript checks. The parameter audit matched all 30 checked-in summaries over 1,331 contrasts. All 22 rules tests passed with Java 21.0.13.1 and firebase-tools 15.40.0. Vite warned of chunks above 500 kB and doctor used defaults without a local .env file. Hosted CI was not run.

A fresh independent Codex reviewer substituted for Astra and found no blocking issues after recheck. Workflow assertions check command presence only. Runtime pairing was exercised locally. External and live holdings remain unverified as described above.
