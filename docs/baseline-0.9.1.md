# 0.9.1 preservation audit

24 December 2026 · Application and research engine 0.9.0 · Node 22.22.2

## Recovery

Keep the private migration directory OASIOS-migration-20261224-110826 intact. Follow RESTORE.md in a fresh location. Commit e19fdb9789a2385e836cf9f8f5f179b247fdbd67 alone omits pending and untracked work. All seven checksums passed. The reconstructed worktree matched status.txt and the original files outside .git before testing. The separate data archive matched both database trees. Disable automatic sync and keep credentials out of tests.

Private sibling directory OASIOS-baseline-0.9.1 holds the test copy, logs, routes.json, screens, export-inventory.txt and research.sha256. Run sha256sum -c ../OASIOS-baseline-0.9.1/research.sha256 from the original project to check 45 data, report, config and prompt files. Keep this directory private. The restored test copy has generated outputs and its .env was moved to private-env outside the test tree.

Both seed and processed stores separately contain 4 experiments, 19 parameter sets, 19 scenarios, 55 signals, 17 feeds, 42 parameter links, 42 scenario links, 75 validation results, 8 quantitative observations and 4 scorecards. Do not sum these snapshots.

## Verification

Doctor, schema parity, TypeScript, ESLint, 233 application tests and production build passed using restored dependencies. npm ci dry run passed separately. The build warned about large chunks. The Firebase CLI was absent. All 22 rules tests passed directly with the local Firestore 1.19.8 emulator and Java 21. Chromium captured 19 routes and a mobile documentation reload in a fresh profile with external requests blocked. This was a smoke check. Export controls were inventoried from source, without exercising every operation.

The synthetic development release and robustness study verified. The seed backtest matched byte for byte with zero eligible forecasts. All 11 canonical presets matched the latest 0.9.0 report apart from generated_at timestamps.

## Historical replay exception

All four experiment packages survived SQLite archive and restore with exact object equality and verified digests. All 19 narratives used snapshots and lacked original generation fingerprints. Recomputing with 0.9.0 differed for 7 stored trajectories and 11 uncertainty outputs. Both fields exist on every record. Preserve these original values. Identify originating engines and compare them in isolation before attributing causes. Do not backfill fingerprints as if recorded at generation.

## Open preservation checks

Original browser IndexedDB and Discovery require separate exports from the original origin and profile. Compare counts and restored contents in isolation. Independently inventory any external SQLite archives and Firebase records before retiring copies. A temporary SQLite test and emulator cannot verify those holdings. Keep automatic synchronization disabled during recovery.
