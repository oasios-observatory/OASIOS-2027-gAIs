# OASIOS Phase 4 Specification — Autonomous Epistemic Investigation

Created 2027-01-01. Implements **Phase 4** of [oasios-2-roadmap.md](oasios-2-roadmap.md)
on top of Phase 2 (`research_mandate_v1`, `decisions.jsonl`) and Phase 3 (`opportunities.jsonl`,
`studies.jsonl`, `researchStudyRunner.ts`).

**Exit criterion:** Ordinary disagreements are investigated and resolved or deferred
without routine escalation, while consequential unresolved cases remain visible as
structured exception requests backed by verified evidence.

---

## 1. Scope (Bounded Epistemic Cases)

Begin with **three deterministic disagreement classes**:

1. **`directional_conflict`** — Eligible verified signals on the same topic/category point in opposite directions within the same weekly window.
2. **`model_disagreement`** — Active D1 forecast models diverge beyond a configured spread threshold or invert relative to `last_value` / `historical_mean`.
3. **`evidence_insufficiency`** — A claim, study, or trend relies on too few independent non-digest sources, incomplete weekly snapshots, or high single-source sensitivity.

Ordinary low-consequence disagreements are handled autonomously (resolved or deferred with recorded rationale). Consequential unresolved cases emit a structured `exception_request_v1` entry for human review.

---

## 2. New Schemas & Ledgers (Draft-07, no `ajv-formats`)

- **`config/schemas/epistemic_investigation_v1.schema.json`** + append-only `data/dvl/investigations.jsonl` (`previous_sha256` chained).
- **`config/schemas/exception_request_v1.schema.json`** + append-only `data/dvl/exception_requests.jsonl` (`previous_sha256` chained).
- **Backup verification:** add both ledgers to `server/backupRecovery.ts`.

### Programmatic Invariants (Outside Draft-07)

- **ISO-8601 UTC & ordering:** reuse `isStrictIsoUtcInstant` on `opened_at`, `updated_at`, `resolved_at`, `created_at`; enforce `updated_at >= opened_at` and monotonic timestamps along each JSONL ledger.
- **Disposition consistency:** `resolved_autonomous`, `deferred`, and `escalated_exception` require non-empty `disposition_reason`; `escalated_exception` requires non-null `linked_exception_id`.
- **Exception resolution consistency:** `open` exception requests require `resolved_at === null`; terminal states (`approved_override`, `confirmed_defer`, `rejected`, `resolved`) require non-null `resolved_at` and non-empty `resolution_note`.
- **Chain integrity:** compute `sha256` over canonical JSON excluding `sha256`, verify `previous_sha256` equals the prior entry's `sha256` (`null` on line 1), and lock writes with `openSync(..., "wx", 0o600)`.

---

## 3. Core Modules & Staged Delivery

1. **Stage 0 — Schemas & spec** (current)
   - Draft-07 `epistemic_investigation_v1.schema.json`, `exception_request_v1.schema.json`, and this spec.
2. **Increment 1 — Validation, stores & contradiction detector**
   - Wire both schemas into `scripts/check-schemas.ts`.
   - Implement `server/epistemicInvestigationStore.ts` and `server/exceptionRequestStore.ts`.
   - Implement deterministic `server/contradictionDetector.ts` (directional conflicts, model disagreements, competing explanation hypotheses).
3. **Increment 2 — Sufficiency, robustness & alternative-model comparator**
   - Implement `server/epistemicAssessor.ts` (source independence & completeness check, alternative-model spread comparison, sensitivity/robustness rating, and deferral thresholds).
4. **Increment 3 — Investigation runner & orchestrator hookup**
   - Implement `server/epistemicInvestigationRunner.ts` (ordinary disagreements closed/deferred autonomously; consequential unresolved cases escalated to `exception_requests.jsonl` + `decisions.jsonl`).
   - Wire hash-chain checks into `server/backupRecovery.ts` and add bounded hook to `server/dvlCycleOrchestrator.ts`.
5. **Increment 4 — CLI, API, UI & reference-case acceptance tests**
   - Read-only `scripts/dvl-epistemic.ts` (`list`, `exceptions`, `verify`).
   - Read-only `GET /api/dvl/investigations` and `GET /api/dvl/exceptions` plus a read-only **Epistemic Investigations & Exceptions** card in **DVL Workbench → Open Gates**.
   - Acceptance suite `server/__tests__/epistemicInvestigation.test.ts` evaluated against labeled human-reviewed reference cases (ordinary vs. consequential).

---

## 4. Acceptance Criteria

- Ordinary low-consequence disagreements complete as `resolved_autonomous` or `deferred` with zero exception requests created.
- Consequential unresolved cases reliably emit structured `exception_request_v1` records with verified `evidence_refs` and concrete decision options.
- Competing explanations and alternative-model comparisons remain inspectable and deterministic.
- Both new ledgers pass `isStrictIsoUtcInstant`, `previous_sha256` tamper checks, and `backupRecovery.ts` verification.
