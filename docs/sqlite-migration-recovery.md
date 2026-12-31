# Offline SQLite migration and recovery

P0-02 applies to the server's version 1 JSON snapshot. Browser IndexedDB, Discovery, Firestore, research packages and DVL ledgers remain separate. The migration does not reconcile divergent stores. A force rebuild replaces the entire destination and can remove newer research from the active view.

P0-05 stores DVL source attempts inside SQLite. A JSON rebuild has no attempt history. Retain and verify the original SQLite backup for historical coverage, including when replacing a database with an otherwise identical JSON snapshot. For full SQLite + DVL ledger/snapshot backup, tamper verification, and isolated restore drills, see [P0-09 backup and recovery verification](p0-09.md).

## Before starting

1. Stop the application, collectors and other writers. Use a trusted local directory with stable paths and enough space for the new database and a full copy of the previous one. Use an isolated copy for rehearsals.
2. Set `OASIOS_AUTO_SYNC_ON_START=false` for recovery. Preserve an independent backup of the original source and database. If SQLite sidecars remain, preserve the complete set together. Do not remove sidecars to bypass a failed check. Obtain a verified clean checkpoint with the owning SQLite application before migration.
3. Verify which source is authoritative. Use the real paths to separate regular files. File symlinks and hard-linked destinations are refused. The default paths are data/processed/oasios_store.json and data/processed/oasios_store.sqlite. No seed fallback occurs in the CLI.

## Preview and import

Run from the project root with installed dependencies. Replace the example paths with private staging paths.

```bash
export OASIOS_AUTO_SYNC_ON_START=false
node --import tsx scripts/migrate-store-sqlite.ts --from staging/source.json --to staging/research.sqlite --dry-run
node --import tsx scripts/migrate-store-sqlite.ts --from staging/source.json --to staging/research.sqlite
node --import tsx scripts/migrate-store-sqlite.ts --to staging/research.sqlite --verify
```

Preview validates input, checks an existing destination offline and reports expected collection counts, size of the source, its SHA-256 and destination presence. It creates no directories or database. Errors exit nonzero. The separate verify command opens a quiescent database read-only and checks SQLite integrity, schema and readable records. It reports stats. It cannot establish equality to a JSON file by itself.

Import requires version 1, a parseable saved_at, and arrays for experiments, parameterSets, signals, feeds, parameterSetSignals, scenarios, scenarioSignals and validationResults. Only missing quantitativeObservations, foresightScorecards, deletedBuiltinFeedIds, sourceGovernanceOverrides and simulationSweeps default to empty arrays. Unknown top-level fields and malformed collections block migration. Correct errors in a separate reviewed copy. Keep the original unchanged.

The importer validates IDs, direct references, link pairs and experiment membership. It checks the complete reopened payload before and after publication. Keyed tables may read back in SQL query order. Links, validations, observations and sweeps retain their stored order. This is storage-level equivalence, not scientific validation of individual claims.

## Replacement and recovery

Default publication uses a same-directory hard link with no overwrite. Use a filesystem supporting hard links. Only pass `--force` instead of `--dry-run` when explicitly authorized to replace an existing offline OASIOS database. Review the preview and check for divergent data first. The importer saves a verified sibling copy named `<destination>.<uuid>.bak` before replacement and reports its path on success. Retain this file separately. The source remains unchanged.

A migration lock blocks competing imports. A lock or temporary file can survive a crash. Stop all writers, preserve the directory, confirm ownership and inspect artifacts before retiring a stale lock. Verify the intended target and backup separately. Restore a verified backup to a fresh path, compare fingerprints and counts and inspect the result before switching files. Never start the application against a missing destination as a recovery test. P0-03 requires explicit legacy migration. Fresh startup can still initialize from seed data.

If final verification fails, rollback is attempted only while the published file still matches the staged identity and bytes and has no sidecars. If rollback is unsafe, keep the target and recovery copy for manual inspection. The migration lock coordinates cooperating processes only. It cannot guarantee exclusion of external writers, path changes or power loss. Keep writers stopped throughout.
