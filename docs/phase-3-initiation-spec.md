# OASIOS Phase 3 Specification — Autonomous Research Initiation

Created 2027-01-01. Implements **Phase 3** of [oasios-2-roadmap.md](oasios-2-roadmap.md)
on top of the Phase 2 research mandate (`research_mandate_v1`) and `previous_sha256`-chained
decisions ledger (`data/dvl/decisions.jsonl`).

**Exit criterion:** OASIOS independently initiates, executes, and closes a bounded
investigation in response to a verified research opportunity — authorized strictly by
the active Phase 2 mandate and recorded in the `previous_sha256`-chained decisions ledger.

---

## 1. Scope (Start Narrow)

Begin with **two recurring, low-risk research families** before opening general initiation:

1. **`forecast_error_audit`** — triggered when a resolved D1 forecast family shows a recurring miss or degrades relative to `last_value` / `historical_mean`.
2. **`evidence_coverage_gap`** — triggered when a D0 weekly freeze drops a category/feed or shows recurring low-eligibility / stale coverage across consecutive weeks.

All other families stay `governance_required` in the mandate.

---

## 2. New Schemas & Ledgers (Draft-07, no `ajv-formats`)

- **`config/schemas/research_opportunity_v1.schema.json`** + append-only `data/dvl/opportunities.jsonl` (`previous_sha256` chained).
- **`config/schemas/research_study_v1.schema.json`** + append-only `data/dvl/studies.jsonl` (`previous_sha256` chained).
- **Backup verification:** add `data/dvl/opportunities.jsonl` and `data/dvl/studies.jsonl` to `server/backupRecovery.ts`.

### Programmatic Invariants (Outside Draft-07)

- **ISO-8601 UTC & ordering:** reuse `isStrictIsoUtcInstant` on `detected_at`, `started_at`, and `closed_at`; require `closed_at >= started_at` when non-null, and monotonic timestamps along each JSONL ledger.
- **Closure consistency:** `closed_conclusive`, `closed_inconclusive`, and `halted` require non-null `closed_at` and `closure_reason`; open states require `closed_at === null`.
- **Budget & deduplication:** enforce `cycles_used <= cycle_budget` on studies and deduplicate active opportunities by `(family, trigger_key)`.
- **Chain integrity:** compute `sha256` over the canonical JSON body *excluding* `sha256`, verify `previous_sha256` equals the prior entry's `sha256` (`null` on line 1), and lock writes with `openSync(..., "wx", 0o600)`.

---

## 3. Mandate Extensions (Phase 2 Integration)

Extend `research_mandate_v1` (or bump to `v2`) additively with:

- New `ActionKind` entries: `opportunity_detect`, `agenda_prioritize`, `study_initiate`, `study_continue`, `study_close`.
- `max_active_studies` (e.g., `2`) and `max_cycles_per_study` (e.g., `4`) under `resource_budgets`.
- `approved_study_families[]`: explicit allowlist mapping each `family` → `protocol_id` → allowed `selected_method` values.

Any attempt to initiate a study outside `approved_study_families`, beyond `max_active_studies`,
or without verified `source_refs` fails closed, logs to `data/dvl/decisions.jsonl`, and
surfaces an exception (`unauthorized_action` or `budget_exceeded`).

---

## 4. Core Modules & Pipeline Steps

1. **Opportunity & gap detector (`server/researchOpportunityDetector.ts`)**
   - Deterministic scan over the latest verified D0 snapshot, D1 score report, and execution summary.
   - Deduplicates by `(family, trigger_key)` so repeated weekly scans do not spawn duplicate opportunities.
2. **Agenda prioritizer (`server/researchAgenda.ts`)**
   - Ranks `open` opportunities using a deterministic, inspectable score (`severity × persistence_weeks × evidence_completeness`), capped at `max_active_studies`.
3. **Study runner (`server/researchStudyRunner.ts`)**
   - Checks active mandate via `authorizeAction`, selects only an approved method from `approved_study_families`, logs `study_initiate` to `decisions.jsonl`, and runs one bounded step per cycle.
   - Auto-continuation / closure: marks `continuing` while `cycles_used < cycle_budget` and new evidence is pending; auto-closes as `closed_conclusive` when the exit criterion is met or `closed_inconclusive` when `cycle_budget` is exhausted.
4. **Read-only CLI & API**
   - CLI `scripts/dvl-research.ts` (`scan`, `agenda`, `studies`, `verify`).
   - Read-only `GET /api/dvl/opportunities` and `GET /api/dvl/studies` plus a read-only **Research Agenda & Active Studies** card in **DVL Workbench → Open Gates**.

---

## 5. Acceptance Tests (`server/__tests__/researchInitiation.test.ts`)

- Deterministic gap detection and duplicate-opportunity suppression across repeated runs.
- Mandate blocks unapproved families, `max_active_studies` overflow, and unverified `source_refs` (logging to `decisions.jsonl`).
- ISO-8601 UTC and `previous_sha256` tamper detection on both new ledgers.
- Full synthetic `forecast_error_audit` study through `open → initiated → continuing → closed_conclusive` and `evidence_coverage_gap` study through `closed_inconclusive` on budget exhaustion with zero human actions required.
- Existing manual workbench runs remain untouched.
