# OASIOS Observatory Changelog

Milestone revisions advance independently of the frozen research engine/schema (`0.9.0` in `package.json`).

## 2027-01-02 — Phases 2–4 stabilization & public asset cleanup
- **Daily sync fail-closed budgets**: added `evaluatePreFlightHttpBudget` and `DailyBudgetExceededError` (`server/resourceAccounting.ts`, `scripts/dvl-cycle.ts`) so daily sync aborts before fetching on oversized feed plans and before persisting on post-collection budget overruns, recording mandate metadata and `status: "failed"` checkpoints.
- **Phase 3 checkpointing & evaluators**: keyed study evaluation on `(study_id, iso_week, snapshot_sha256)`, added deterministic `evidence_coverage_gap` and `forecast_error_audit` evaluators, skipped advancement without evidence/evaluators, and checkpointed Phase 3 inside `cycle_state/<week>.json`.
- **Phase 4 authorization & weekly integration**: enabled `epistemic_investigate` in `config/dvl/research_mandate_v1.json`, added bounded duplicate-suppressed `runPhase4EpistemicCycle` (`server/epistemicInvestigationRunner.ts`), and wired it as a checkpointed Step 7 of `runWeeklyCycle`.
- **Hygiene & verification**: removed 3 leaked markdown attachments from `public/assets/aistudio/`; local test suite passing (**549/549**).

## 2027-01-01 — Phase 0 completion, Ontology v2 cutover, Phases 1–4
- **Phase 0 (`P0-06`–`P0-10`) & hygiene**: completed prospective timing/target-window binding, direction benchmark artifact verification, unified cross-path evidence eligibility, fail-closed backup/recovery verification, and hash-chained execution/intervention metrics (`data/dvl/execution_events.jsonl`); removed stale `.writer.lock` and 7 unreferenced `public/assets/aistudio/` files; restored 62 optional platform entries in `package-lock.json` and upgraded `.github/workflows/ci.yml` actions to `@v5`.
- **Ontology `2.0` default cutover**: switched UI, API, and low-level engine defaults (plus `DVL_ONTOLOGY_VERSION`) to `"2.0"` with strict HTTP `400` validation in `dvlRoutes.ts`, while keeping `package.json` / `ENGINE_COMPAT_VERSION` at `"0.9.0"` for existing Node 22/24 strict robustness replays.
- **Phase 1 — Autonomous observation & forecasting (awaiting 2 live cycles & CI)**: added idempotent `--if-absent` weekly snapshot freeze, duplicate-safe D1 registration, `server/dvlCycleOrchestrator.ts`, `scripts/dvl-cycle.ts` (`daily`/`weekly`/`status`), automated weekly briefings, and updated `docs/dvl-scheduler-setup.md`.
- **Phase 2 — Research mandate & bounded autonomy**: added `config/schemas/research_mandate_v1.schema.json`, `config/dvl/research_mandate_v1.json` (bound to `dvl-panel-v1` on Ontology `2.0`), `server/researchMandate.ts`, `previous_sha256`-chained `data/dvl/decisions.jsonl`, `server/resourceAccounting.ts`, read-only CLI/API (`GET /api/dvl/mandate`, `GET /api/dvl/decisions`), backup verification, Open Gates card, and `docs/phase-2-mandate-spec.md`.
- **Phases 3–4 — Research initiation & epistemic investigation**: completed Draft-07 opportunity/study/investigation/exception schemas, hash-chained stores, deterministic detectors/assessor/runners, backup checks, read-only CLIs/APIs, and Open Gates cards.

## 1.0.0-rc.1 — Feature freeze & release candidate audit (2026-12-25; Phase 0 updated 2026-12-27)
- Advanced header/docs/export revision label to `v1.0.0-rc.1` (frozen engine/schema remains `0.9.0` in `package.json`).
- Phase 0 hardening (2026-12-27): generated authoritative `package-lock.json` (`npm ci`); verified client socket address in `enforceAllowedHost` / `enforceSameOriginForMutations` and required `OASIOS_API_TOKEN` bearer auth on external binds; added clause-scoped negation/rejection suppression in `extractSignalDirectionProfile`; issued `reports/robustness-v1.0.0-rc.1.json` (`report_sha256: 212d8a10…`, numerically identical to preserved `reports/robustness-v0.9.0.json`); aligned Node requirement (`>=22.18.0` supported, `24.12.0+` LTS recommended & pinned in `.nvmrc`) and live test count (**350/350** across 43 backend + 28 frontend test files).
- Published full acceptance matrix, verified SHA-256 digests, and remaining open GA gates (Java-backed `npm run test:rules`, manual accessibility & 7-PDF visual audit, independent Astra review, and isolated browser backup check) in [docs/release-candidate-1.0.0-rc.1.md](docs/release-candidate-1.0.0-rc.1.md).

## 0.9.7 — Reproducibility, reporting and documentation (2026-12-25)
- Added shared 5-level reproduction taxonomy (`Archived`, `Integrity verified`, `Computationally replayed`, `Deterministically regenerated`, `Independently reproduced` requiring external attestation) in `src/utils/reproductionLevels.ts`, `server/researchPackage.ts`, and `scripts/research.ts` (`verify` prints optional revision metadata; `replay --summary` reports conservative experiment-level coverage).
- Added optional additive `metadata_version: "1"` support to `oasios-package-v1` exports (`pack`, `portablePackage`, and **Design → Experiments → Download research package**) while preserving byte-for-byte compatibility with legacy packages without `metadata`.
- Displayed conservative pre-replay readiness hints per experiment row (`Archived (legacy)`, `Snapshot ready`, `Regenerable (unverified)`).
- Standardized revision (`v0.9.7`), engine compatibility (`0.9.0`), epistemic notice, and methods/package references across Vector PDF, Print Dossier HTML, JSON report bundles, and the Report Payload Scope card across all 7 PDF modes.
- Added citable [docs/methods-and-limitations.md](docs/methods-and-limitations.md), structured [docs/README.md](docs/README.md) index (preserving all flat doc links), and this changelog.

## 0.9.6 — Visual system and accessibility (2026-12-25)
- Added centralized revision metadata (`src/constants/version.ts`) and header version badge (`v0.9.6`).
- Centralized semantic design tokens, scalable `rem` typography roles, offline/multilingual font fallbacks, 3 px focus outlines, `prefers-reduced-motion`, and `@media (forced-colors: active)` support in `src/index.css`.
- Added scoped **Comfortable / Compact** density toggle tolerating blocked `localStorage` and shared accessible primitives (`src/components/ui/ObservatoryPrimitives.tsx`).
- Applied pilot accessibility/contrast upgrades to Overview, Trajectory Comparison, Database & Storage, and Ontology Lab views.
- Added `Δ`/`−` transliteration in `jsPDF` output and surfaced the PDF Unicode / Print-to-PDF limitation notice (`docs/visual-system.md`).

## 0.9.5 — Research workflow and usability (2026-12-25)
- Added **Design → Ontology Lab** (interactive graph across 10 subsystems, 30 parameters, 8 invariants, 9 regime tags, 8 outputs, and 8×20 Discovery packs).
- Added account-scoped last-view restoration, orientation strip with contextual **Back to …** and next actions, unified **Research Search (`Ctrl/⌘+K`)** across 20 destinations + entities, and 6 optional non-mutating guided paths.
- Upgraded Overview dashboard queue, explainable trajectory comparisons (seed match, input diffs, repair counts, units, non-causal notes), transfer preview invalidation fingerprints, 5-store storage boundaries guide, and unsaved-edit guards.
- Added **Weekly Brief** and **Monthly Brief** report modes (7 PDF modes total) and fixed `CorrelationMatrixHeatmap` Spearman ρ crash.

## 0.9.4 — Empirical validation and prospective evaluation
- Added local CLI prospective forecast registry (`server/forecastRegistry.ts`, `scripts/forecast-registry.ts`) and benchmark audit tooling (`server/benchmarkAudit.ts`, `scripts/benchmark-audit.ts`). Documented in `docs/evaluation-0.9.4.md`.

## 0.9.3 — Research methodology and transparency
- Added formal methodology documentation (`docs/methodology-0.9.3.md`), parameter contribution audit (`scripts/audit-parameter-contribution.ts`), and epistemic labels.

## 0.9.2 — Technical architecture and reliability
- Modularized server routes and lazy-loaded heavy UI panels; expanded emulator/integration audit (`docs/technical-0.9.2.md`).

## 0.9.1 — Preservation and baseline stabilization
- Verified checksums, storage inventory, and reproducible recovery baseline (`docs/baseline-0.9.1.md`).

## 0.1–0.9.0 — Core Observatory foundations
- Seeded/evidence/genetic/multi-ASI/controlled scenario generation, 30D ontology, 20-language Discovery inbox, Morris/Jansen robustness study (`reports/robustness-v0.9.0.json`), `oasios-package-v1` + SQLite archive (`docs/research-packages.md`), and publication diagnostic gates.
