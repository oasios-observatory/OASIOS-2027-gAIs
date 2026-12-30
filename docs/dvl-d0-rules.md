# DVL weekly evidence rules

New freezes use `dvl-week-rules-v3` and `dvl-evidence-v2`. The weekly snapshot envelope stays at v1. Historical v1 and v2 snapshots retain their original hashes. Their original fields are sufficient for verification. Neither freeze entry point replaces an existing file.

## Eligibility for new snapshots

The API and CLI classify each input once before event clustering. The first matching exclusion wins. The snapshot hash covers the policy version, decision counts and, for operational reads, the input governance digest. Counts describe the entire input store, including records outside the selected week. Missing count keys mean zero.

1. Exclude illustrative seeds, including legacy seed URLs under the existing seed policy, and OASIOS-generated records. Require explicit `verified_external` origin or a new connector observation with recorded feed ID and collection method and no conflicting origin. Connector provenance means the item was collected. It does not certify the truth of its content.
2. Require an unambiguous panel ID from `metadata.feed_id` or `source_feed_id`. When both are absent an exact source-name match to a panel ID is accepted for legacy verified records. Require a source name and HTTP(S) URL. Reject ontology quarantine and blocked source metadata. Panel membership and URL syntax do not authenticate a publisher.
3. Require a real UTC publication day or a zoned ISO timestamp within the week. Require an explicit zoned collection instant at or after publication and no later than the inclusive cutoff. Date-only publication has day precision. An invalid collection time is counted separately from a late arrival. Creation time cannot substitute for collection time.
4. Reject nonexistent ISO weeks and freezes before cutoff. The CLI also rejects future freeze timestamps. Coverage uses the committed source attempts described below.

New connector observations preserve supplied instants in UTC. Supported inputs include ISO days, zoned ISO timestamps with seconds and up to millisecond precision, and common zoned RSS dates. Missing or unsupported dates remain null. Existing records are never backfilled. Older unmarked feed observations can therefore be excluded.

D1 training uses complete snapshots available by the forecast cutoff under the latest eligible weekly rules. Registration must precede the target week. Resolution requires an available frozen target, and a rules mismatch produces `insufficient_data`. D4 excludes weeks with different rules from its latest complete reference week. A change of rules can reduce usable history below a model's minimum sample size.

## 1. Source Panel (`dvl-panel-v1`)
- Defined in `config/dvl/source_panel_v1.json` and checked against `data/seed/oasios_store.json` feed IDs and `config/schemas/source_panel_v1.schema.json` in `scripts/check-schemas.ts`.
- All 17 seed feeds carry `tier` (`"core"` vs. `"supplemental"`), `root_domain`, and `is_digest_or_aggregator`.
- Digest/aggregator feeds excluded from independent-source counts:
  - `import_ai` (`importai.substack.com`)
  - `hn_ai_signals` (`hn.algolia.com`)
  - `huggingface_papers` (`huggingface.co`)

## 2. Event Deduplication (`dvl-dedup-v1`)
- Implemented in `server/eventDeduplicator.ts`.
- Runs after `content_hash` deduplication using canonical URL matching (stripping `www.`, trailing slashes, fragments, and tracking query parameters) and Unicode-aware title-token Jaccard similarity (`[^\p{L}\p{N}\s]` preserved, threshold `>= 0.60`) within a `±72h` UTC publication window.
- Follow-up: add a character n-gram fallback for spaceless CJK scripts (Chinese/Japanese).
- `independent_source_count` counts distinct `root_domain` values from non-digest sources only.

## 3. ISO UTC Week & Cutoff Rules
- **Week boundary:** Monday `00:00:00.000Z` through Sunday `23:59:59.999Z`.
- **Freeze cutoff:** Tuesday `00:00:00.000Z` (**24-hour** grace window after Sunday `23:59:59.999Z` close; controlled by `FREEZE_GRACE_HOURS = 24` in `server/weeklySnapshot.ts`). Confirm before Sprint 3 if a 48-hour window (Wednesday `00:00:00.000Z`) is preferred instead.
- **Immutability:** Signals published in week `W` whose `collection_date` is after `cutoff_at` never enter or mutate the frozen event set. The separate `appendLateArrivals` helper can log them. Attempts outside the observation window are excluded from both completeness and `by_source_status`.
- **Exclusions:** Any record with `data_origin === "illustrative_seed"` or `metadata.oasios_generated === true` is excluded from weekly counts.

## 4. Incomplete-Week Classification
A weekly snapshot requires at least one committed `ok` attempt for every core panel source. Each qualifying attempt must start at or after Monday 00:00 UTC and be recorded by the following Tuesday 00:00 UTC, inclusive. The one-day grace period overlaps the next observation window. One attempt can therefore contribute to both windows. Publication evidence still belongs to its own ISO week. A panel without core sources is invalid.

The ledger records a logical connector invocation per feed and run. Network retries within that invocation do not count separately. A successful invocation with zero items demonstrates connector health only. It cannot establish publication completeness, successful extraction of every item or source reliability. Errors and skips contribute to the status breakdown without erasing an earlier success. With no qualifying history the week is incomplete, even if every feed currently reports success.

Both freeze paths use the same SQLite read transaction for evidence and attempts. They require matching panel fingerprints and panel feed IDs. Collection checks the built-in feed flag, panel domain, connector type and endpoint fingerprints in [the connector registry](../config/dvl/source_connectors_v1.json). Custom arXiv queries and disabled feeds cannot supply a successful baseline attempt. The scheduler records skipped sources. An unselected feed in stateful sync has no fabricated attempt.

SQLite adds `source_attempts` on writable open. A legacy read without this table returns empty history. Rows carry a run ID, feed ID, panel hash, start, completion, recording time, status, fetched count, optional scheduled digest hash and canonical SHA-256. Operational recording time is sampled inside the SQLite transaction just before insertion. It is a logical timestamp, not a measurement of the final disk flush. Only committed rows are visible. The same identity and payload is idempotent. Conflicting inserts roll back the entire write. The ledger excludes error text. Separate scheduled digests can contain diagnostic details and should remain private.

Each snapshot includes a sorted list of qualifying attempt hashes. The list participates in the snapshot hash. These checks detect accidental changes but do not authenticate the database against a privileged writer. Copy the complete database for recovery. JSON imports and feed status fields cannot reconstruct historical attempts. No attempts are backfilled.

Coverage reports (`scripts/report-weekly-coverage.ts`) emit **`null`** (never `0`) for `eligible_events`, `dedup_ratio`, and `by_category` on incomplete weeks.

## P0-04 change scope

New freezes use versioned evidence selection in the weekly snapshot, feed ingestion and API/CLI paths. Trend and forecast consumers must separate incompatible rules. Risks include changing historical hashes, admitting synthetic or untraceable evidence, replacing earlier weeks and inferring missing times. Acceptance covers panel provenance, blocked sources, strict dates, cutoff boundaries, reason counts, non-replacement and historical compatibility. P0-05 subsequently replaces inference with recorded history.

## P0-05 scope and acceptance

Replace mutable feed summaries with committed, append-only SQLite attempt history across stateful sync, scheduled collection and both freeze paths. Preserve existing stores and snapshots without inferred backfill. Verify rollback, provenance, duplicate handling, exact time boundaries, panel identity, dry-run isolation and API/CLI agreement. Weekly comparability changes require a new rules version.
