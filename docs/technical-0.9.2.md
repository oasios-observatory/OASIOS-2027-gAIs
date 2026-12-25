# 0.9.2 technical audit

The milestone tracks application maintenance. Engine metadata still uses the 0.9.0 package version. Changing that version affects research manifests and canonical snapshots.

## Storage

The server continues to use one JSON writer per data directory. New files use owner-only permissions on POSIX. The writer creates an exclusive temporary file, flushes its contents, closes it and atomically renames it. It cleans up its own temporary file on failure. This does not guarantee directory durability after sudden power loss. Keep independent backups.

The snapshot command reads a version 1 server snapshot without initializing the application or applying migrations. It reports SHA-256, collection sizes, duplicate or missing entity IDs and unresolved experiment, parameter set, scenario and signal references in core tables. It permits legacy omission of optional collections. It cannot certify scientific validity, detect all semantic errors or authenticate the source.

An optional second path publishes an exact copy only after these checks pass. The destination must be new. The tool creates a hard link to a flushed temporary file in the destination directory and removes the temporary name. Source and destination can be on different filesystems. No existing destination is replaced. If validation fails, keep the original file separately for investigation. Preserve browser, Discovery, SQLite and cloud holdings separately.

For a restore rehearsal, use the backup as the source and a fresh project copy's missing processed database as the destination. Compare the digest and counts before starting the isolated server with automatic sync disabled. Never use a live store as a test target.

## Runtime

Anonymous sessions can start without the Firestore workspace module. Firebase Auth still observes session state. The typed workspace API loads operations on demand and keeps local-first handling and quota fallback. Report rendering loads on download. These modules require access to the running application server on first use. No external research provider is required.

A robustness study can be cancelled from Simulation Lab. The browser aborts the request and the server terminates the worker on disconnect. Existing completed results remain visible. Intermediary proxies may delay disconnect notification.

## Verification

Use npm ci followed by npm run lint, npm test and npm run build. The workflow also checks the seed inventory, canonical generation, synthetic release and robustness study. Run the Firestore rules suite with a separate emulator. Browser smoke checks require a clean profile and an isolated server.

Keep the private sibling directory OASIOS-audit-0.9.2 outside distributions. It contains private snapshots, test copies, screenshots, exported reports and diagnostic logs.

## Results on 24 December 2026

- Node 22.22.2 and 24.12.0 each passed 238 application tests and a production build. Schema parity, TypeScript and ESLint passed on Node 22. The local Java emulator passed 22 Firestore rules tests. No hosted CI job or live cloud sync was run.
- A fresh npm ci succeeded. Firebase dependencies issued Node 22 engine warnings. Use Node 24.12.0 for normal setup. See [exact replay by runtime](model-robustness.md) before comparing numerical hashes. The pre-change code also verified the Node 24 fixture.
- The main entry fell from 930.70 to 441.95 kB minified. The reports panel fell from 696.28 to 188.62 kB. The deferred PDF renderer still triggers a 507.96 kB warning. These are chunk sizes, not total page download measurements.
- Chromium visited all 19 routes, reloaded mobile documentation and exported five parseable PDF files with external requests blocked. Two large study cancellations were followed by a successful 128-row run.
- All 45 original fingerprints matched. The verified copy was restored to a fresh data directory and compared byte for byte. Synthetic snapshot inspection at 1, 10 and 50 times the original record counts completed without detected relationship errors. The largest input was 47.3 MB. Inspection requires memory for the entire snapshot.
- All 11 canonical results matched after excluding generation timestamps on Node 22 with the original Git revision. The seed backtest was byte-identical. Both runtimes verified the synthetic development benchmark. Four SQLite packages survived another exact round trip. Historical replay still reports 19 missing generation fingerprints, 7 trajectory differences and 11 uncertainty differences.
- The original browser profile, external archives and live Firebase holdings remain outside this audit. The changes do not migrate data or change research equations. Large engine refactors, automatic conflict resolution and broad table virtualization remain outside this maintenance pass.
