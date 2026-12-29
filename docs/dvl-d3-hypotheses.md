# DVL Milestone D3 — Weekly Hypotheses with Approval

Updated 2026-12-29. Implements Sprint 5 (`dvl-hypothesis-v1`, automated vagueness/duplicate/citation validator, weekly 3–5 candidate generator, immutable edit history, pre-window approval & expiry sweep, dual-mode resolution with non-destructive disputes, CLI `scripts/dvl-hypotheses.ts`, and 8-week trial evaluation report).

## Core Principles & Isolation

- **Zero scenario or model-tuning coupling**: D3 hypotheses carry `data_origin: "inference_hypothesis"` and never feed into `ParameterConfig`, frozen v1 schemas, or automatic D1 model retuning.
- **Immutability**: Append-only `canonicalJson` SHA-256 hash-chained JSONL ledger (`config/schemas/dvl_hypothesis_v1.schema.json`). Edits append a linked child record with `parent_hypothesis_id`, `edit_reason`, `edited_by`, and exact `changed_fields[]` without altering the parent. Auto-rejected, human-rejected, and expired hypotheses remain permanently in the ledger.
- **Pre-window discipline**: Approval succeeds strictly before `target_window.window_start`. Overdue unapproved candidates transition immutably to `"expired"`.

## Candidate Contract (`dvl-hypothesis-v1`)

Required fields for every candidate reaching human review:

- `statement` — concrete, falsifiable sentence
- `source_kind` — `"category" | "approved_topic" | "unusual_change"`
- `metric` — e.g., `eligible_event_count`, `category_count:<cat>`, `category_share:<cat>`, `topic_match_count:<topic_id>`
- `comparator` — `">" | ">=" | "<" | "<=" | "between"`
- `threshold` — finite number or `[lower, upper]` (with `lower <= upper`)
- `target_window` — `{ iso_week, window_start, window_end, deadline }` with `window_start < window_end <= deadline`
- `evidence_source` — `"internal_snapshot" | "external_primary_source"`
- `resolution_rule` — `>= 20` chars with a concrete measurement/source anchor
- `cited_signal_ids[]` — `>= 1` verified signal ID (never `illustrative_seed`, never `oasios_generated`)
- `historical_base_rate` — `number | null` (`null` when `< 4` complete prior weeks exist — never `0`)
- `baseline_forecast_ref` — optional link to D1 `last_value` or `historical_mean`
- `data_origin` — `"inference_hypothesis"`

Lifecycle statuses: `"candidate" | "auto_rejected" | "edited" | "approved" | "rejected" | "expired" | "resolved"`.

## Automated Validator Rules (`server/hypothesisValidator.ts`)

| Check | Reason code | Rule |
| --- | --- | --- |
| Structural | `structural` | All required fields, finite thresholds, valid UTC `window_start < window_end <= deadline` |
| Look-ahead | `look_ahead` | `recorded_at < target_window.window_start` |
| Vagueness | `vague` | Rejects unanchored hedge terms (`may significantly`, `might grow`, `likely to see`, `TBD`, `various`, etc.) and `resolution_rule < 20` chars or lacking numeric/source anchor |
| Citation | `invalid_citation` | Requires `>= 1` valid signal ID; rejects nonexistent, `illustrative_seed`, or `oasios_generated` citations |
| Duplicate | `duplicate` | Rejects exact `(metric, iso_week, comparator, threshold)` key match or Unicode `Jaccard >= 0.80` statement overlap in the same `iso_week` (excludes `parent_hypothesis_id` when editing) |

## Candidate Generation (`server/hypothesisGenerator.ts`)

Generates **3–5** testable candidates per week across three tracks:

1. **Category activity**: overall `eligible_event_count` and top 2 non-`unclassified` categories.
2. **Approved D2 topics**: expected match count for an `"approved"` D2 topic (strictly ignores `proposed`, `rejected`, or `merged` topics).
3. **Unusual changes**: descriptive (non-causal) hypothesis when week-over-week event volume moves by `>= 25%` relative to the prior complete week.

## Weekly Reviewer SLA & Dispute Policy

- **Pre-window review SLA**: budget **20–30 minutes/week** after Tuesday `00:00Z` snapshot freeze to `approve`, `edit`, or `reject` the 3–5 candidates **before Monday `00:00Z`** of the target ISO week. Anything unapproved when the window opens is swept to `"expired"`.
- **Dual-mode resolution**:
  - `internal_snapshot`: resolved automatically in code from the target frozen `WeeklySnapshotV1` (`incomplete` → `"insufficient_data"`, `observed_value: null`; complete → exact `"true" | "false"` with `evidence_ref: snapshot.snapshot_sha256`).
  - `external_primary_source`: requires manual resolution with non-empty `resolved_by` and cited `evidence_ref` URL/document ID.
- **Dispute tie-breaking policy**: Any reviewer can append `dispute` with a reason without overwriting the original verdict. Disputed outcomes undergo secondary adjudication by a different reviewer; unresolved ties are tracked in `disputed_rate` during the 8-week trial evaluation.

## 8-Week Trial Evaluation (`server/hypothesisTrialReport.ts`)

Reports (returning `null`, never `0`, on empty denominators):

- `candidates_generated`, `auto_rejected_count`, `auto_rejected_by_reason`
- `approval_rate = approved / (approved + rejected)`
- `expired_unreviewed_count`
- `edit_rate = approved_with_prior_edit / approved`, `mean_changed_fields_per_edit`
- `resolution_breakdown: { true, false, ambiguous, insufficient_data }`
- `disputed_count`, `disputed_rate = disputed / (true + false + ambiguous)`
- `accuracy_vs_baselines`: hit rate, Brier score (from `historical_base_rate`), `last_value_hit_rate`, `historical_mean_hit_rate`, and `calibration_status: "insufficient_resolved_forecasts"` until `n >= 20`.

## CLI Usage (`scripts/dvl-hypotheses.ts`)

```bash
# 1. Generate weekly candidates (3-5)
npx tsx scripts/dvl-hypotheses.ts generate \
  --ledger /tmp/hypotheses.jsonl \
  --snapshot /tmp/weekly-2026-W50.json \
  --priors /tmp/priors.json \
  --topics /tmp/topic-pool.jsonl \
  --target-week 2026-W52 \
  --recorded-at 2026-12-15T01:00:00.000Z

# 2. Review (approve | edit | reject) strictly before window_start
npx tsx scripts/dvl-hypotheses.ts review --ledger /tmp/hypotheses.jsonl --id <ID> --decision approve --reviewer analyst-1 --at 2026-12-16T00:00:00.000Z
npx tsx scripts/dvl-hypotheses.ts review --ledger /tmp/hypotheses.jsonl --id <ID> --decision edit --reviewer analyst-1 --reason "Tighten threshold" --patch '{"threshold":16}' --at 2026-12-16T00:30:00.000Z
npx tsx scripts/dvl-hypotheses.ts review --ledger /tmp/hypotheses.jsonl --id <ID> --decision reject --reviewer analyst-1 --reason "Redundant" --at 2026-12-16T01:00:00.000Z

# 3. Sweep overdue unapproved candidates to expired
npx tsx scripts/dvl-hypotheses.ts expire --ledger /tmp/hypotheses.jsonl --now 2026-12-21T00:01:00.000Z

# 4. Resolve (auto internal snapshot OR manual external citation)
npx tsx scripts/dvl-hypotheses.ts resolve --ledger /tmp/hypotheses.jsonl --id <ID> --snapshot /tmp/target-2026-W52.json --at 2026-12-29T01:00:00.000Z
npx tsx scripts/dvl-hypotheses.ts resolve --ledger /tmp/hypotheses.jsonl --id <EXT_ID> --outcome true --evidence-ref https://example.gov/doc.pdf --reviewer analyst-1 --at 2026-12-29T02:00:00.000Z

# 5. Flag a dispute without overwriting verdict
npx tsx scripts/dvl-hypotheses.ts dispute --ledger /tmp/hypotheses.jsonl --id <ID> --reviewer reviewer-2 --reason "Source outage near cutoff" --at 2026-12-29T03:00:00.000Z

# 6. Run 8-week trial evaluation report
npx tsx scripts/dvl-hypotheses.ts trial-8w --ledger /tmp/hypotheses.jsonl
```
