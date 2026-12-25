# OASIOS 0.8 · Portable research packages

In **Design → Experiments**, finish a run and select **Download research package**. Wait for workspace synchronization first. Browser hashing requires localhost or HTTPS. Alternatively download the original manifest and wrap it offline with the pack command below. Each package contains a single experiment manifest, parameter sets, scenarios, validation history and the available provenance and evidence snapshots. Review private notes and source material before sharing. Preserve full workspace backups separately.

## Offline use

Run in an installed OASIOS checkout with the same engine and configuration as the original run. No server, cloud account or model service is required.

```bash
npm run research -- pack manifest.json package.json.export
npm run research -- verify package.json.export
npm run research -- replay package.json.export
npm run research -- replay package.json.export --summary
npm run research -- archive package.json.export research.sqlite
npm run research -- list research.sqlite
npm run research -- restore research.sqlite DIGEST restored.json
npm run research -- replay restored.json
```

Substitute the downloaded package filename for package.json.export and the full digest from list for DIGEST. Output files must be new. Restore writes a separate package file and leaves the workspace unchanged.

**Verify** checks the canonical JSON SHA-256 digest and experiment membership, and reports optional `metadata_version: "1"` revision info (`app_revision`, `engine_version`) when present. Historical `oasios-package-v1` packages without `metadata` remain valid without conversion. An embedded digest detects changes relative to the recorded value. It cannot establish authorship. Keep an independently recorded digest with published results.

**Replay** checks parameter and output fingerprints, regenerates seeded speculative inputs and recomputes uncertainty, five-phase trajectories and structured wildcards. First-pass deterministic speculative, evidence-based and controlled templates can be regenerated. Controlled titles are retained because researchers may customize them. Pass `--summary` to include the conservative 5-level experiment summary alongside scenario rows:

1. **Archived** — preserved without a verified integrity digest.
2. **Integrity verified** — matches recorded SHA-256 fingerprint.
3. **Computationally replayed** — analytical outputs (uncertainty, trajectory, wildcards) matched recomputation with zero issues.
4. **Deterministically regenerated** — seeded parameters and deterministic template narratives reproduced with zero issues.
5. **Independently reproduced** — requires an external attestation record with a matching 64-character SHA-256 digest; never auto-assigned by local replay.

Inspect the parameters and narrative fields per scenario for the actual replay mode. Snapshot stages use archived inputs, including evidence-derived parameters, evolutionary selections, repaired narratives and LLM text. The command does not refetch the corpus, regenerate LLM responses or rerun publication gates. Differences, missing parameter sets and unavailable legacy fingerprints produce a nonzero exit. Preserve original records when investigating a mismatch.

## SQLite archive

The optional archive uses Node's built-in SQLite module, which may emit an experimental warning. Use a dedicated database file. Each package and its scenario index are written together in one transaction. The digest is the primary key. Repeating the identical package is idempotent. A new export timestamp creates a distinct historical snapshot. Experiment and scenario IDs are indexed for research queries. List and restore use read-only connections. Recheck restored files with replay. The archive holds plain research data and should receive the same access protections as the workspace.

Existing JSON storage, IndexedDB and Firebase workflows require no migration.
