# OASIOS Observatory Changelog

Milestone revisions advance independently of the frozen research engine/schema (`0.9.0` in `package.json`).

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
