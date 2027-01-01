# OASIOS Phase 2 Specification — Research Mandate & Bounded Autonomy

Created 2027-01-01. Implements **Phase 2** of [oasios-2-roadmap.md](oasios-2-roadmap.md) on top of the Ontology `2.0` baseline, P0-10 (`server/executionMetrics.ts`), and Phase 1's unattended D0→D1 loop.

**Exit criterion:** The system can distinguish authorized routine work from activities requiring governance decisions.

---

## 1. Design Principles

- **Fail closed on missing or invalid mandate:** If no valid active mandate is loaded (or its canonical SHA-256 fails pinned verification), automated runners refuse to execute mutating actions and log `exception_category: "mandate_invalid"`.
- **Single source of truth:** Every automated decision records the exact `mandate_id`, `mandate_version`, and canonically computed `mandate_sha256` active at execution time. Because `research_mandate_v1.json` sets `additionalProperties: false` and carries no embedded self-hash field, `mandate_sha256` is computed canonically at load time (like `panel_sha256`) and pinned externally in decision-ledger entries, cycle checkpoints, or optional `--expected-mandate-sha256`.
- **No silent relaxation of P0/D0–D5 gates:** A mandate can restrict allowed actions or tighten budgets, never bypass look-ahead guards, benchmark verification, hash integrity, or human approval rules.
- **Automated/scheduled scope:** Mandate enforcement gates unattended and scheduled cycle runners (`scripts/dvl-cycle.ts`, `server/dvlCycleOrchestrator.ts`) without silently blocking manual interactive researcher actions inside the DVL Workbench.
- **Writer conflicts tracked separately:** SQLite `.writer.lock` and `.cycle.lock` skips emit `writer_conflict` decisions and do not increment `consecutive_failed_cycles`, preventing false `repeated_failure` halts while the interactive web server is running.
- **Append-only decision trail:** Mirror P0-10's hash-chained JSONL pattern (`data/dvl/execution_events.jsonl`, using `previous_sha256` and `sha256`) so decisions are auditable and tamper-evident.

---

## 2. Draft-07 Schema: `config/schemas/research_mandate_v1.schema.json`

Matches repository Draft-07 conventions (`$id`, `additionalProperties: false`, explicit `schema_version` const, validated via Ajv in `scripts/check-schemas.ts`). Because the repository does not depend on `ajv-formats`, strict ISO-8601 UTC instant validation for `effective_from` and `expires_at` is enforced programmatically in `server/researchMandate.ts` and `scripts/check-schemas.ts`.

Disjointness between `routine_actions`, `governance_required_actions`, and `prohibited_actions` is likewise enforced programmatically.

---

## 3. Exception Categories

| Category | Severity | Default Handling | Requires Human Governance? | Trigger Example |
| --- | --- | --- | --- | --- |
| `mandate_invalid` | critical | halt cycle | Yes | Missing mandate file, Ajv validation error, bad timestamp, or SHA-256 mismatch |
| `mandate_expired` | critical | halt cycle | Yes | `now >= expires_at`, `now < effective_from`, or `status !== "active"` |
| `unauthorized_action` | high | block / escalate | Yes | Action absent from `routine_actions`, listed in `governance_required_actions`/`prohibited_actions`, or store/milestone outside scope |
| `integrity_mismatch` | critical | halt cycle | Yes | Snapshot, ledger, or digest SHA-256 verification fails |
| `look_ahead_violation` | critical | halt / block | Yes | Write clock `>= target_week.week_start` or `< evidence_cutoff` |
| `deadline_missed` | medium | skip & escalate | Yes (if repeated) | Weekly freeze or forecast registration window missed |
| `source_drift` | medium | escalate | Yes | Panel SHA-256 or `panel_version` mismatch |
| `budget_exceeded` | high | block remaining step | Yes | HTTP requests, LLM calls, embedding calls, runtime, or disk delta exceeds mandate cap |
| `protocol_change` | high | block action | Yes | Protocol version, ontology version, or `config_sha256` differs from active mandate |
| `unvalidated_method` | high | block action | Yes | Attempting `d5_scenario_generate_validated` without verified benchmark |
| `writer_conflict` | medium | skip & retry next tick | No (unless repeated) | Active SQLite `.writer.lock` or `.cycle.lock` (tracked separately from failed cycles) |
| `repeated_failure` | high | halt scheduler | Yes | Consecutive failed cycles `>= max_consecutive_failed_cycles` |

---

## 4. Starter Active Mandate: `config/dvl/research_mandate_v1.json`

Aligned with `loadSourcePanel()` (`panel_version: "dvl-panel-v1"`, `panel_sha256: "3d634e690ab8fb65c2ccbbf82036f32a4c4ca7e169fd0bfc51cb45e5c0e2c75c"`), `dvl-week-rules-v3`, and Ontology `2.0` (`d1-forecast-runner` version `"2.0"`).

---

## 5. Persistent Research Decisions Ledger (`data/dvl/decisions.jsonl`)

Append-only, hash-chained JSONL (mirroring `server/executionMetrics.ts`):

- `schema_version`: `"oasios-research-decision-v1"`
- `decision_id`: deterministic or UUID
- `recorded_at`: ISO-8601 UTC write clock (monotonic)
- `mandate_id`, `mandate_version`, `mandate_sha256`
- `action`: `ActionKind`
- `outcome`: `"auto_approved" | "blocked" | "escalated" | "halted"`
- `exception_category`: `ExceptionCategory | null`
- `reason`: concise machine/human-readable string
- `resource_snapshot`: `{ http_requests, wall_clock_seconds, llm_calls, embedding_calls, disk_delta_mb }`
- `previous_sha256`, `sha256`: canonical hash-chain links

---

## 6. Implemented Increments

1. **Schema & validation parity**: `config/schemas/research_mandate_v1.schema.json`, `config/dvl/research_mandate_v1.json`, and `scripts/check-schemas.ts` validation (Ajv + ISO UTC + disjointness + source-panel binding).
2. **Mandate engine (`server/researchMandate.ts`)**: `loadActiveMandate`, `inspectMandateStatus`, `authorizeAction`, `computeMandateSha256`.
3. **Decision ledger (`server/researchDecisionStore.ts`)**: append-only, locked, hash-chained `decisions.jsonl` using `previous_sha256` with optional paired `recordExecutionEventSafe` emission.
4. **Resource accounting (`server/resourceAccounting.ts`)**: per-cycle HTTP, wall-clock, LLM/embedding, and disk delta tracker checked against `resource_budgets`.
5. **Orchestrator integration, CLI & API**: mandate enforcement in `server/dvlCycleOrchestrator.ts` and `scripts/dvl-cycle.ts` (with isolated `--mandate` support for tests/rehearsals and separate `writer_conflict` tracking), read-only CLI `scripts/dvl-mandate.ts`, and read-only `GET /api/dvl/mandate` & `GET /api/dvl/decisions`.
6. **Backup, UI & tests**: `decisions.jsonl` and optional `research_mandate_snapshot.json` verification in `server/backupRecovery.ts`, read-only **Active Mandate & Exceptions** card in **DVL Workbench → Open Gates**, and `server/__tests__/researchMandate.test.ts`.
