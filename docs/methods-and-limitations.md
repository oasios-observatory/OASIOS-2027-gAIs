# OASIOS Observatory — Methods and Limitations

**Document status:** Citable methodological reference for **OASIOS Observatory v0.9.7** (frozen engine/schema **0.9.0**).  
**Last updated:** 2026-12-25.

> **Important epistemic notice:** OASIOS produces exploratory scenario outputs, model-derived indices, and structured literature traces. None of its trajectory values, flashpoint indices, or synthetic benchmarks represent empirically calibrated real-world probabilities of artificial superintelligence emergence or outcomes.

---

## 1. Purpose and Scope

OASIOS Observatory is a local-first research environment for:
1. Multilingual horizon scanning across 20 language packs and 8 concept mappings.
2. Evidence-informed, speculative, genetic, multi-ASI, and controlled counterfactual scenario experiments.
3. Parameter influence tracing, structural robustness analysis, and phase-aligned trajectory comparisons.
4. Cryptographically fingerprinted research packages (`oasios-package-v1`), optional SQLite archives, and offline computational replay.

The `0.9.0` computational engine, ontology definitions, random seeds, canonical presets, and `reports/robustness-v0.9.0.json` reference remain frozen through `0.9.7` so historical artifacts stay comparable across revisions.

---

## 2. Ontology and Parameterization

- **30-dimensional parameter space** organized across 10 subsystems (accessible interactively in **Design → Ontology Lab** and formally documented in [methodology-0.9.3.md](methodology-0.9.3.md)).
- **Parameter contribution audit** (`npm run --silent audit:parameters`): across 1,331 contrasts (30 inputs × 11 canonical presets), the impact map distinguishes **12 trajectory parameters**, **12 regime/narrative parameters**, and **6 inert parameters**. Five of six inputs tagged as inert still change uncertainty outputs. Inert parameters are never silently activated in historical models.
- **Controlled scenarios**: 11 versioned canonical presets with SHA-256 `content_hash`, matched-seed One-Factor Ladder, and paired A/B comparisons isolate individual factor shifts from sampling variation.

---

## 3. Epistemic Classifications

Outputs across the UI, charts, comparisons, and exported reports distinguish:

| Classification | Meaning |
| --- | --- |
| **Observed** | Directly recorded empirical information or collected source text |
| **Derived** | Computed deterministically from recorded observations |
| **Assumed** | Researcher-defined premise, prior, or preset configuration |
| **Simulated** | Output of the computational trajectory/uncertainty model |
| **Generated** | Constructed scenario narrative (deterministic template or optional LLM) |
| **Forecast** | Explicit prediction paired with a resolution criterion and target date |
| **Evaluated** | Forecast or classifier result scored against eligible held-out outcomes |

Evidence-to-parameter influence uses a **bounded Bayesian log-odds weighting procedure** (`server/evidenceTrace.ts`). Empirical calibration of those weights remains an open research question separate from internal software consistency.

---

## 4. Uncertainty and Structural Robustness

OASIOS separates sampling variation, parameter uncertainty, evidence uncertainty, structural model uncertainty, coefficient sensitivity, and narrative variation.

- **Jansen sensitivity & paired structural alternatives** ([model-robustness.md](model-robustness.md)): identifies threshold sensitivity in at least two canonical presets (*Maximum Acceleration* and *Governance Breakdown*).
- **Runtime-specific reference fixtures**: Node `22.22.2` reproduces the original `reports/robustness-v0.9.0.json` snapshot; Node `24.12.0` matches the dedicated regression fixture in `server/__tests__/fixtures/robustness-v0.9.0-node24.12.0.json`.

---

## 5. Reproduction Levels (v0.9.7 Taxonomy)

Every scenario replay and research package summary classifies reproduction using five ordered levels (`src/utils/reproductionLevels.ts`):

| Level | Meaning | Assignable by local CLI? |
| --- | --- | --- |
| **Archived** | Original research outputs are preserved without a verified integrity digest. | Yes |
| **Integrity verified** | Stored package content matches its recorded SHA-256 digest (`oasios-package-v1`). | Yes |
| **Computationally replayed** | Uncertainty, 5-phase trajectories, and structured wildcards matched recomputation from saved inputs with zero issues. | Yes |
| **Deterministically regenerated** | Seeded parameter draws and deterministic template narratives (`oasios-deterministic-template-v2`) reproduced from original inputs with zero issues. | Yes |
| **Independently reproduced** | A separate environment or researcher attested reproduction of the documented result with a matching 64-char SHA-256 digest. | **No** (requires external attestation) |

Experiment summaries are **conservative**: mixed packages report the lowest level across their included scenarios, while per-component counts disclose how many scenarios were seeded vs. snapshot-backed.

Optional package metadata (`metadata_version: "1"`) records revision, frozen engine version, source revision, working state, runtime, random seeds, model IDs, prompt-hash counts, reproduction coverage, known missing dependencies, and verification status. Legacy `oasios-package-v1` packages without `metadata` remain valid and verifiable without conversion.

---

## 6. Empirical Validation and Prospective Forecasting Status

- **Multilingual benchmark**: The bundled development release covers 40 synthetic examples across 20 languages with **0 independent human reviewer pairs**. The separate 160-example dictionary exercise (`scripts/evaluate-discovery.mjs`) tests internal keyword consistency only (Chinese **8/8**, Japanese **8/8** after kanji-only fix). The proposed 1,600-document independently labeled corpus has **not** yet been assembled.
- **Prospective forecast evaluation**: Seed backtest records are excluded as ineligible, leaving Brier score and skill properly undefined. Local CLI registry tooling (`npm run registry`, `server/forecastRegistry.ts`) provides append-only registration and resolution histories, separate from browser workspace scorecards.
- **Independent validation claim boundary**: Software tests (**284+** passing) verify internal logic, schema parity, and computational determinism—**not** real-world predictive validity.

---

## 7. Known Technical and Reporting Limitations

1. **Multi-store data separation**: Server JSON (`data/processed/oasios_store.json`), browser IndexedDB (`oasios_observatory_local_v1` including Discovery), Source Governance overrides, optional SQLite archives, and optional Firebase Firestore are independent stores. Keep `OASIOS_AUTO_SYNC_ON_START=false` during migrations and back up each store separately.
2. **Built-in Vector PDF encoding**: `jsPDF` uses standard Helvetica/Courier fonts limited to **ISO-8859-1 (Latin-1)**. Non-Latin-1 scripts (Cyrillic, Arabic, Chinese, Japanese) and RTL layouts are transliterated or replaced with spaces (`Δ` → `Delta`, `−` → `-`). Use browser **Print Dossier → Save as PDF** when exporting multilingual content.
3. **Diagnostic gates**: Cross-experiment deterministic template pairs with distinct 30D parameters and similarity `< 0.98` report as informational `template_overlap` and do not block publication gates; exact/near duplicates (`>= 0.98`), intra-experiment collisions, identical-parameter duplicates, and cross-experiment LLM collisions still block strictly (`max_boilerplate_rate_pct = 10%`).
4. **Optional external services**: OpenAlex may return HTTP 429 without `OPENALEX_API_KEY`. Local Ollama models and semantic embeddings (`bge-m3`) are optional and unverified unless tested in the local deployment environment.
5. **Accessibility verification scope**: See [visual-system.md](visual-system.md). Automated unit tests verify contrast ratios, density scoping, and metadata formatting; multi-viewport browser screenshots, `axe-core` scans, Windows forced-colors verification, and manual screen-reader testing (NVDA/VoiceOver) require external tooling outside headless CI containers.

---

## 8. Suggested Citation

```text
OASIOS team. (2026). OASIOS Observatory: Methods and Limitations
(Revision 0.9.7; Engine/Schema 0.9.0). MIT License.
Reference: docs/methods-and-limitations.md
```

When citing a specific experiment run, include the experiment's `oasios-package-v1` SHA-256 digest, the reported reproduction level, the Node.js runtime version, and whether optional LLM narrative generation was enabled.
