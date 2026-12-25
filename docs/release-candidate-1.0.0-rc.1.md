# OASIOS Observatory — Release Candidate 1.0.0-rc.1 Audit Report

**Status:** Feature-frozen Release Candidate (`v1.0.0-rc.1`, frozen engine/schema `0.9.0` in `package.json`)  
**Audit date:** 2026-12-25  
**Runtime:** Node.js `v22.24.0`, npm `10.9.9`, Linux x64 (non-git AI Studio copy with `bun.lock` only)  
**Model disclosure:** Executed in a single-model session (`gemini-helium`). An independent fresh `Astra` review remains required before promoting `1.0.0-rc.1` to `1.0.0` GA.

---

## 1. Release Acceptance Matrix

| Category | Status | Verified evidence / notes |
| --- | --- | --- |
| **Functional preservation** | PASS | All **6 workspaces**, **20 destinations** (including `Design → Ontology Lab`), **7 PDF modes**, **6 independent report switches**, Discovery (`20` languages × `8` concepts), Controlled Lab (`11` presets), Simulation Lab, Research Search (`Ctrl/⌘+K`), `6` guided paths, and `Comfortable`/`Compact` density modes retained. |
| **Research data & reference digests** | PASS | Seed database, robustness study, synthetic benchmark, and seed backtest remain intact with exact SHA-256 digests recorded below. |
| **Determinism & canonical replay** | PASS | `npm run robustness -- --verify reports/robustness-v0.9.0.json` exited `0` (`3886f553d650ff8bcce103b28302421993cd7450f500130afa9f3bb9af31559e`). `src/constants/parameterAudit.json` matched fresh computation with **0 summary diffs** across **30 parameters / 1,331 contrasts**. Node `24.12.0` fixture expectedly differs under Node `22.24.0` (documented runtime behavior). |
| **Synthetic benchmark verification** | PASS | `npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json` exited `0` (`Verified 49449e7f29e796331cabe975c040b82f07f64645a4d2f611c1afd34529046fc8`). Discovery smoke (`160` dictionary examples) executed cleanly. |
| **Historical format compatibility** | PASS | Legacy `oasios-package-v1` (without `metadata`) stays byte-for-byte identical between browser and server and verifies unchanged alongside `metadata_version: "1"` packages. |
| **Research packages & SQLite archive** | PASS | Isolated `/tmp` round-trip (`pack` → `verify` → `replay --summary` → `archive` → `restore` → `replay --summary`) passed with `overall_level: "deterministically_regenerated"`, `issues_count: 0`, `external_attestation_present: false`. |
| **Automated testing** | PASS | **289/289** tests passed (`11` suites, `0` failed, `0` skipped) on Node `v22.24.0`. |
| **Schema parity, TypeScript & ESLint** | PASS | `check-schemas` (14 ParameterConfig + 3 ScenarioPayload enums), `tsc --noEmit`, and `eslint .` exited `0` with no errors or warnings. |
| **Production build & boot** | PASS | `vite build` succeeded; `npm run doctor` confirmed Express 5 production boot + `/api/health` + SPA routing. |
| **Offline operation & optional services** | PASS | Deterministic generation works without Ollama (`npm run doctor` reports optional Ollama absent). |
| **Security hygiene** | PASS | Static scan across `src/`, `server/`, and `scripts/` found zero hardcoded API/private keys. |
| **Research methodology & empirical claims** | PASS | Citable [Methods and Limitations](methods-and-limitations.md) documents epistemic classes, inert parameters, Latin-1 PDF constraint, and open human/prospective evaluation boundaries. Seed backtest keeps Brier/skill `null` (`4/4` excluded). |
| **Documentation & link integrity** | PASS | **18 markdown files** checked with **0 broken internal links**. Thematic [docs/README.md](README.md) index and [CHANGELOG.md](../CHANGELOG.md) added without breaking flat links. |
| **Firebase rules emulator (`npm run test:rules`)** | **NOT VERIFIED** | Java / Firestore emulator is unavailable in this container. Must run locally before `1.0.0` GA. |
| **Live cloud sync** | **NOT VERIFIED** | Intentionally excluded from RC verification (`OASIOS_AUTO_SYNC_ON_START=false`). |
| **Accessibility & multi-viewport visual audit** | **NOT VERIFIED** | `axe-core`, Playwright/Puppeteer, Windows forced-colors, and screen readers (NVDA/VoiceOver) are unavailable in this container. Run manual checks across `1440/1024/768/390/320 px` and `200%`/`400%` zoom before `1.0.0` GA. |
| **Visual inspection of 7 PDF exports** | **NOT VERIFIED** | Automated metadata checks passed; manually inspect all 7 exported PDFs and browser **Print Dossier → Save as PDF** (including multilingual text) before `1.0.0` GA. |
| **Isolated full workspace backup/restore** | **PARTIAL** | Research package SQLite round-trip passed; browser IndexedDB / Discovery / Source Governance backups require manual export verification on the owner's original profile and origin. |
| **Independent `Astra` review** | **OPEN** | Required separate session reviewing `0.9.5`–`1.0.0-rc.1` diffs against acceptance criteria before tagging `1.0.0` GA. |
| **Reproducible `npm ci` lockfile** | **OPEN** | Workspace contains `bun.lock` only; generate `package-lock.json` before releasing `1.0.0` GA archive. |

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

## 4. Go / No-Go Checklist to Tag `1.0.0` GA

1. Run an independent fresh `Astra` review of changes from `0.9.5` through `1.0.0-rc.1`.
2. Run `npm run test:rules` locally with Java + Firebase Firestore emulator.
3. Complete manual multi-viewport/keyboard/`axe-core`/screen-reader spot checks and visually inspect all 7 PDF modes (plus Print-to-PDF multilingual output).
4. Generate `package-lock.json` for `npm ci` and verify full browser IndexedDB / Discovery / Source Governance backup & restore on an isolated profile.
5. Tag `1.0.0` only after steps 1–4 are recorded in `SESSION_HANDOVER.md` and `CHANGELOG.md`.
