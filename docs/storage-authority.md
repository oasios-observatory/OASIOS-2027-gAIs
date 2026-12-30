# P0-03 research data authority

Scope covers SQLite access, server store ownership, DVL routes, scheduled collection, weekly freeze, ontology comparison and trends. Risks include stale in-memory state, competing migration, implicit legacy selection and incompatible reports. Acceptance requires observational reads, explicit legacy inputs, divergence rejection, writer exclusion, durable collection, API/CLI parity and unchanged historical replay. P0-04 subsequently updated [weekly eligibility](dvl-d0-rules.md). P0-05 adds committed source-attempt history.

## Operational contract

Run from the project root. The DVL API, scheduled sync, weekly freeze, ontology comparison and trend analysis use committed `data/processed/oasios_store.sqlite`. Research reads never initialize a database, run migration or initiate collection. They inspect a cold store in immutable mode or use a read-only transaction with the live WAL and shared memory present. A missing store, unsupported schema, interrupted migration or inconsistent sidecars requires investigation. Fresh application startup can initialize from the seed when both stores are absent. A legacy-only installation requires [explicit migration](sqlite-migration-recovery.md).

Use `--store path.json` explicitly for legacy, seed, fixture or archived input. These CLI inputs are read-only. Use `--snapshots-only` for historical trend runs without signal enrichment. Browser data, Firestore, separate ledgers and historical reports stay independent.

The reader returns a UTC read time separately from the stable descriptor. The descriptor includes a path-derived store identifier, schema, saved time, selection and weekly rules versions, canonical snapshot revision and SHA-256 digests of signals, feeds, source attempts and governance including built-ins. Moving a file changes its store identifier. Retain CLI stdout or API freeze responses alongside artifacts. Existing weekly and trend artifact schemas remain unchanged. The digest includes its input descriptor when supplied. Weekly API and CLI freezes share the committed attempt history. Match the freeze time and input revision to reproduce snapshot hashes. The optional CLI `--digest` checks that an intact digest is referenced by an eligible attempt in the requested window. It cannot add coverage.

## Reconciling a sibling JSON file

Run `node --import tsx scripts/compare-research-stores.ts [path/to/store.sqlite]` with writers stopped. The command compares the same-stem JSON and prints per-collection counts and differences using IDs, slugs or content fingerprints. Anonymous record changes appear as removals and additions. Only a byte match against the recorded migration source establishes historical provenance. A newer SQLite revision can coexist with that unchanged source. A mismatch, including reformatting, exits nonzero and blocks operational access. Preserve both copies and inspect differences before explicitly archiving a superseded sibling or migrating a verified source into a fresh destination. No automatic merge or timestamp preference applies.

## Scheduled writes

Dry-run collection can fetch feeds and publish a digest. To persist, stop the server and all other writers, confirm a clean checkpoint and run the following command.

```bash
node --import tsx scripts/run-scheduled-sync.ts --write-store data/processed/oasios_store.sqlite
```

An alternate SQLite target must also be the explicit input. Commit requires exclusive ownership and the same revision used for collection. Changed batches create a unique adjacent backup before transactional persistence. A digest alone does not establish commit success. Check the command exit status and persistence result. Keep backups private. Restart the server after collection.

The server retains a sibling `.writer.lock` for its in-memory store lifetime. Migration and collection respect this lock. After abnormal termination, preserve the database and sidecars, verify no owner remains and inspect recovery state before retiring a stale lock. External SQLite tools do not honor this protocol. Use a local filesystem and keep unmanaged writers offline.
