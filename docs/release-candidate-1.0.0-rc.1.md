# OASIOS Observatory — Release Candidate 1.0.0-rc.1 Audit Report

**Status:** Post-freeze Release Candidate (`v1.0.0-rc.1`, `0.9.4` freeze lifted on 2026-12-27; frozen engine/schema `0.9.0` in `package.json`)  
**Audit date:** 2026-12-25 (updated 2026-12-27)  
**Runtime:** Node.js `v22.24.0`, Linux x64 (extracted non-git archive; **`bun.lock` 123 KB only — no `package-lock.json` present in this checkout**)  
**Model disclosure:** Executed in a single-model session (`gemini-helium`). An independent fresh `Astra` review remains required before promoting `1.0.0-rc.1` to `1.0.0` GA.

---

## 1. Release Acceptance Matrix

| Category | Status | Verified evidence / notes |
| --- | --- | --- |
| **Functional preservation** | PASS | All **6 workspaces**, **22 destinations** (added `Evidence → Research Tools` and `Explore → Possibility Map`), **7 PDF modes**, **6+ independent report switches**, Discovery (`20` languages × `8` concepts), Controlled Lab (`11` presets), Simulation Lab, Research Search (`Ctrl/⌘+K`), `6` guided paths, Study Plan matched cohorts, and `Comfortable`/`Compact` density modes retained. Stale `0.9.4` UI copy in `workflow.ts`, `IntelligenceGuide.tsx`, and `DocumentationTab.tsx` cleaned up on 2026-12-27. |
| **Research data & reference digests** | PASS | Seed database, robustness study, synthetic benchmark, and seed backtest remain intact with exact SHA-256 digests recorded below. |
| **Determinism & canonical replay** | **RE-CHECK** | Passed at 2026-12-25 RC.1 (`exit 0`, `3886f553d650ff8bcce103b28302421993cd7450f500130afa9f3bb9af31559e`). On 2026-12-27, `npm run robustness -- --verify reports/robustness-v0.9.0.json` exited `1` (`Replay differs`) due to `source_sha256` drift from an earlier edit to `server/parameterEngine.ts`; re-verify/re-baseline before tagging `1.0.0`. `src/constants/parameterAudit.json` covers **30 parameters / 1,331 contrasts**. |
| **Synthetic benchmark verification** | PASS | `npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json` exited `0` (`Verified 49449e7f29e796331cabe975c040b82f07f64645a4d2f611c1afd34529046fc8`) on 2026-12-27. |
| **Historical format compatibility** | PASS | Legacy `oasios-package-v1` (without `metadata`) stays byte-for-byte identical between browser and server and verifies unchanged alongside `metadata_version: "1"` packages. |
| **Research packages & SQLite archive** | PASS | Isolated `/tmp` round-trip (`pack` → `verify` → `replay --summary` → `archive` → `restore` → `replay --summary`) passed at 2026-12-25 RC.1 with `overall_level: "deterministically_regenerated"`, `issues_count: 0`, `external_attestation_present: false`. |
| **Automated testing** | PASS | **333/333** tests passed (`12` suites, `0` failed, `0` skipped) on Node `v22.24.0` (verified 2026-12-26/27). |
| **Schema parity, TypeScript & ESLint** | PASS | `check-schemas` (14 ParameterConfig + 3 ScenarioPayload enums), `tsc --noEmit`, and `eslint .` exited `0` with no errors or warnings. |
| **Production build & boot** | PASS | `vite build` succeeded; `npm run doctor` confirmed Express 5 production boot + `/api/health` + SPA routing at RC.1. |
| **Offline operation & optional services** | PASS | Deterministic generation works without Ollama (`npm run doctor` reports optional Ollama absent). |
| **Security & isolation architecture** | PASS | Confirmed on 2026-12-27: `server.ts` enforces same-origin checks on `POST`/`PUT`/`PATCH`/`DELETE` (`X-Forwarded-Host` fail-closed unless `TRUST_PROXY=true` or `K_SERVICE`), `enforceAllowedHost` guards `/api`, `server/routes.ts` flushes pending writes and fails closed with HTTP `503` while skipping `res.json` flushes on read-only methods, and `security_spec.md` / `firestore.rules` enforce strict user ownership, referential integrity, terminal-state immutability, and key/size bounds. |
| **Research methodology & empirical claims** | PASS | Citable [Methods and Limitations](methods-and-limitations.md) documents epistemic classes, inert parameters (6 inert in trajectory/regime math; `espionage_and_proliferation` also 0 in primary UQ, though read by Model C / prose / rules / Gower distance), `F1 = 0.00` on 3 synthetic `recursive_self_improvement_rate` rows, Latin-1 PDF constraint, and 0 paired human reviewers. |
| **Documentation & link integrity** | PASS | **18 markdown files** checked with **0 broken internal links** at RC.1. |
| **Firebase rules emulator (`npm run test:rules`)** | **NOT VERIFIED** | Firebase CLI is present, but **Java is unavailable** in this container. Must run locally before `1.0.0` GA. |
| **Live cloud sync** | **NOT VERIFIED** | Intentionally excluded from RC verification (`OASIOS_AUTO_SYNC_ON_START=false`). |
| **Accessibility & multi-viewport visual audit** | **NOT VERIFIED** | `axe-core`, Playwright/Puppeteer, Windows forced-colors, and screen readers (NVDA/VoiceOver) are unavailable in this container. Run manual checks across `1440/1024/768/390/320 px` and `200%`/`400%` zoom before `1.0.0` GA. |
| **Visual inspection of 7 PDF exports** | **NOT VERIFIED** | Automated metadata & vector visual unit checks passed; manually inspect all 7 exported PDFs and browser **Print Dossier → Save as PDF** (including multilingual text) before `1.0.0` GA. |
| **Isolated full workspace backup/restore** | **PARTIAL** | Research package SQLite round-trip passed; browser IndexedDB / Discovery / Source Governance backups require manual export verification on the owner's original profile and origin. |
| **Independent `Astra` review** | **OPEN** | Required separate session reviewing `0.9.5`–`1.0.0-rc.1` diffs against acceptance criteria before tagging `1.0.0` GA. |
| **Reproducible `npm ci` lockfile** | **OPEN** | Verified absent in this checkout (`bun.lock` 123 KB only; no `package-lock.json` on disk). Generate and commit/ship `package-lock.json` in the `1.0.0` GA archive. Note: if a separate extracted archive already contains `package-lock.json`, verify its integrity against `package.json`. |
| **External human benchmark annotation** | **OPEN** | `0` paired reviewers recorded across both benchmark reports; independent human review remains open before empirical accuracy claims. |

---

## 2. Verified Reference Digests (SHA-256)

| File | SHA-256 |
| --- | --- |
| `data/seed/oasios_store.json` | `259160b6bf7a05506985054614a4c34e9e93a045a08332e32ea68394a2066bd7` |
| `reports/robustness-v0.9.0.json` | `cdeef8f3ef7060363b10242859065a230f605cc46001226bf81cdd116e7e5b06` |
| `reports/synthetic-development-v0.9.0.json` | `46caac44b8a3f6625f6c6fcde3ae38c0c4ac1eaadcc4a81db037d27ec11c9531` |
| `reports/seed-backtest-v0.9.0.json` | `0822c22d0b704bdd5dd3238cbbf43e5870836c102343888ee292d559305e4693` |

---

## 3. Release Notes & Known Limitations Carried into 1.0 RC

- **Empirical validation remains open** (scientific, not software): 0 independent human reviewer pairs on the 40-example synthetic development release; 0 eligible prospective records in the seed backtest; the proposed 1,600-document multilingual corpus has not yet been assembled.
- **Built-in Vector PDF (`jsPDF`)** is limited to **ISO-8859-1 (Latin-1)**; use browser **Print Dossier → Save as PDF** for Cyrillic, Arabic, Chinese, Japanese, or RTL text.
- **Multi-store separation**: server JSON, browser IndexedDB (including Discovery), Source Governance overrides, optional SQLite archives, and Firebase Firestore remain independent stores.
- **Node.js `>=22.18.0` supported; `24.12+` LTS recommended** to silence `@firebase/ai` peer engine warnings (use the matching runtime fixture when verifying robustness studies).

---

## 4. Large-Module Modularity Notes (Post-RC Refactoring Candidates)

Observed sizes on disk (2026-12-27; left unsplit during RC triage to avoid regression risk):
- `src/components/PdfReportTab.tsx` — `159 KB`
- `server/scenarioEngine.ts` — `120 KB`
- `src/components/DocumentationTab.tsx` — `112 KB`
- `server/signalEngine.ts` — `107 KB`
- `src/components/AnalysisTab.tsx` — `100 KB`
- `server/store.ts` — `92 KB`

---

## 5. Go / No-Go Checklist to Tag `1.0.0` GA

1. Run an independent fresh `Astra` review of changes from `0.9.5` through current post-freeze changes (including `server/parameterEngine.ts` `source_sha256` impact on `robustness-v0.9.0.json`).
2. Run `npm run test:rules` locally with Java + Firebase Firestore emulator.
3. Complete manual multi-viewport/keyboard/`axe-core`/screen-reader spot checks and visually inspect all 7 PDF modes (plus Print-to-PDF multilingual output).
4. Ensure `package-lock.json` is present and matches `package.json` for `npm ci` (absent in this checkout), and verify full browser IndexedDB / Discovery / Source Governance backup & restore on an isolated profile.
5. Record progress on external human benchmark annotation (`paired > 0`) or explicitly keep empirical-accuracy claims out of scope for `1.0.0`.
6. Tag `1.0.0` only after steps 1–5 are recorded in `SESSION_HANDOVER.md` and `CHANGELOG.md`.
