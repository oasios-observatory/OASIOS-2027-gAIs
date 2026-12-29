# DVL Milestone D0 Rules (`dvl-week-rules-v1`)

This document records the frozen rules governing OASIOS weekly snapshots for DVL Milestone D0 (**Stable Weekly Data**).

## 1. Source Panel (`dvl-panel-v1`)
- Defined in `config/dvl/source_panel_v1.json` and checked against `data/seed/oasios_store.json` feed IDs and `config/schemas/source_panel_v1.schema.json` in `scripts/check-schemas.ts`.
- All 17 seed feeds carry `tier` (`"core"` vs. `"supplemental"`), `root_domain`, and `is_digest_or_aggregator`.
- Digest/aggregator feeds excluded from independent-source counts:
  - `import_ai` (`importai.substack.com`)
  - `hn_ai_signals` (`hn.algolia.com`)
  - `huggingface_papers` (`huggingface.co`)

## 2. Event Deduplication (`dvl-dedup-v1`)
- Implemented in `server/eventDeduplicator.ts`.
- Runs after `content_hash` deduplication using canonical URL matching (stripping `www.`, trailing slashes, fragments, and tracking query parameters) and title-token Jaccard similarity (`>= 0.60`) within a `±72h` UTC publication window.
- `independent_source_count` counts distinct `root_domain` values from non-digest sources only.

## 3. ISO UTC Week & Cutoff Rules
- **Week boundary:** Monday `00:00:00.000Z` through Sunday `23:59:59.999Z`.
- **Freeze cutoff:** Tuesday `00:00:00.000Z` (late-data grace window after week close).
- **Immutability:** Signals published in week `W` whose `collection_date` is after `cutoff_at` never enter or mutate `W`'s frozen snapshot; they are recorded separately via `appendLateArrivals`.
- **Exclusions:** Any record with `data_origin === "illustrative_seed"` or `metadata.oasios_generated === true` is excluded from weekly counts.

## 4. Incomplete-Week Classification
A weekly snapshot is marked `completeness: "incomplete"` if:
- fewer than **80%** of `tier: "core"` panel sources succeeded during week `W`, **OR**
- any `tier: "core"` panel source failed on every attempt in week `W` (listed in `missing_sources[]`).

Coverage reports (`scripts/report-weekly-coverage.ts`) emit **`null`** (never `0`) for `eligible_events`, `dedup_ratio`, and `by_category` on incomplete weeks.
