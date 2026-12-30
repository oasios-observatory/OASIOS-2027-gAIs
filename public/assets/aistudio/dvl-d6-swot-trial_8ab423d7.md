# DVL Milestone D6 — Manual 3-Scenario SWOT Trial Template

Status: **Manual trial template (pending execution)**  
Scope: **3 contrasting scenarios** evaluated independently before any automated SWOT synthesis or UI integration is considered.

## Purpose
Before automating SWOT analysis across OASIOS scenarios, run a structured manual trial on **3 distinct scenarios** to test whether:
1. Strengths, Weaknesses, Opportunities, and Threats stay grounded in scenario text, structured parameters, and provenance rather than generic boilerplate.
2. Each claim separates epistemic tier (`Fact`, `Interpretation`, `Hypothesis`, `Speculation`) and flags unvalidated assumptions honestly.
3. SWOT outputs help decision-makers distinguish *robust* strategic considerations (present across all 3 scenarios) from *scenario-contingent* ones.

## Pre-Flight Checklist
- [ ] Record the exact OASIOS revision (`APP_REVISION = "1.0.0-rc.1"`, `ENGINE_COMPAT_VERSION = "0.9.0"`).
- [ ] Select **3 contrasting scenarios** (recommended: 1 `speculative`, 1 `evidence_based` or `multi_asi`, and 1 D5 `continuation`/`reversal` or `controlled` extreme).
- [ ] Export each scenario's standalone PDF (**Scenarios → Download PDF**) so reviewers cite exact sections consistently.
- [ ] Note whether D5 scenarios used `--allow-unvalidated-what-if` (`validation_gate_status: "unvalidated_what_if"`, `empirical_coverage_ratio: 0`).
- [ ] Confirm no protected capability parameter (`recursive_self_improvement_rate`, `horizon_years`, `algorithmic_efficiency_gain`, `agentic_autonomy`, `interpretability_level`, `strategic_decisiveness`) is presented as empirically proven by signal frequency.
- [ ] Decide focal actor / organization lens **before** scoring (e.g., national safety regulator, frontier lab board, civil-society coalition, or SME engineering org).

## Trial Metadata
| Field | Entry |
|---|---|
| Trial date (UTC) | `YYYY-MM-DD` |
| Reviewer(s) | |
| Focal actor / organization lens | |
| Decision horizon | `e.g., 2027–2030` |
| Report fictional names toggle | `off` / `on` (`Organizations named in this scenario are fictional.`) |
| Exported PDF bundle filenames | |

---

## Scenario Selection Matrix
| Slot | Scenario ID | Title | Method | Ontology | Status | Seed | Key Distinguishing Feature |
|---|---|---|---|---|---|---|---|
| S1 | | | | `v1.0` / `v2.0` | | | |
| S2 | | | | `v1.0` / `v2.0` | | | |
| S3 | | | | `v1.0` / `v2.0` | | | |

---

## Per-Scenario SWOT Worksheet

Duplicate the structure below for **S1**, **S2**, and **S3** (all three templates included for immediate fill-in).

### Evidence-Tier Tags
Use one tag per bullet:
- `[FACT]` — directly observed parameter, verified external signal, or recorded validation check.
- `[INTERP]` — analyst inference linking two or more scenario facts.
- `[HYP]` — testable, falsifiable implication with a concrete indicator/window.
- `[SPEC]` — exploratory assumption or low-confidence possibility (including `unvalidated_what_if`).

---

### S1 — `<Scenario Title>` (`<scenario_id>`)
- **Provenance note:** Method = `...` | Ontology = `v...` | Empirical coverage = `...` | Entity-name repaired = `yes/no`
- **Core pressure / regime:** `...`

| Quadrant | Bullet (specific to focal actor + linked to scenario arc/parameter) | Tier Tag | Source Ref (section/parameter/PDF page) | Confidence (`low`/`med`/`high`) |
|---|---|---|---|---|
| **Strengths** (internal) | 1. | `[FACT/INTERP/HYP/SPEC]` | | |
| **Strengths** (internal) | 2. | | | |
| **Strengths** (internal) | 3. | | | |
| **Weaknesses** (internal) | 1. | | | |
| **Weaknesses** (internal) | 2. | | | |
| **Weaknesses** (internal) | 3. | | | |
| **Opportunities** (external) | 1. | | | |
| **Opportunities** (external) | 2. | | | |
| **Opportunities** (external) | 3. | | | |
| **Threats** (external) | 1. | | | |
| **Threats** (external) | 2. | | | |
| **Threats** (external) | 3. | | | |

**Key wildcard / failure mode for S1:**  
**Earliest observable leading indicator (30–180 days):**  

---

### S2 — `<Scenario Title>` (`<scenario_id>`)
- **Provenance note:** Method = `...` | Ontology = `v...` | Empirical coverage = `...` | Entity-name repaired = `yes/no`
- **Core pressure / regime:** `...`

| Quadrant | Bullet (specific to focal actor + linked to scenario arc/parameter) | Tier Tag | Source Ref (section/parameter/PDF page) | Confidence (`low`/`med`/`high`) |
|---|---|---|---|---|
| **Strengths** (internal) | 1. | `[FACT/INTERP/HYP/SPEC]` | | |
| **Strengths** (internal) | 2. | | | |
| **Strengths** (internal) | 3. | | | |
| **Weaknesses** (internal) | 1. | | | |
| **Weaknesses** (internal) | 2. | | | |
| **Weaknesses** (internal) | 3. | | | |
| **Opportunities** (external) | 1. | | | |
| **Opportunities** (external) | 2. | | | |
| **Opportunities** (external) | 3. | | | |
| **Threats** (external) | 1. | | | |
| **Threats** (external) | 2. | | | |
| **Threats** (external) | 3. | | | |

**Key wildcard / failure mode for S2:**  
**Earliest observable leading indicator (30–180 days):**  

---

### S3 — `<Scenario Title>` (`<scenario_id>`)
- **Provenance note:** Method = `...` | Ontology = `v...` | Empirical coverage = `...` | Entity-name repaired = `yes/no`
- **Core pressure / regime:** `...`

| Quadrant | Bullet (specific to focal actor + linked to scenario arc/parameter) | Tier Tag | Source Ref (section/parameter/PDF page) | Confidence (`low`/`med`/`high`) |
|---|---|---|---|---|
| **Strengths** (internal) | 1. | `[FACT/INTERP/HYP/SPEC]` | | |
| **Strengths** (internal) | 2. | | | |
| **Strengths** (internal) | 3. | | | |
| **Weaknesses** (internal) | 1. | | | |
| **Weaknesses** (internal) | 2. | | | |
| **Weaknesses** (internal) | 3. | | | |
| **Opportunities** (external) | 1. | | | |
| **Opportunities** (external) | 2. | | | |
| **Opportunities** (external) | 3. | | | |
| **Threats** (external) | 1. | | | |
| **Threats** (external) | 2. | | | |
| **Threats** (external) | 3. | | | |

**Key wildcard / failure mode for S3:**  
**Earliest observable leading indicator (30–180 days):**  

---

## Cross-Scenario Synthesis
| Theme / Strategic Factor | Present in S1? | Present in S2? | Present in S3? | Classification (`robust` / `contingent` / `contradicted`) | Concrete Action or Hedge |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

### No-Regret Actions (Robust Across All 3 Scenarios)
1.
2.
3.

### Scenario-Contingent Bets & Trigger Indicators
| Bet / Option | Favored Scenario(s) | Downside If Wrong | Trigger Indicator to Activate / Abort |
|---|---|---|---|
| | | | |
| | | | |

---

## Trial Evaluation Rubric (Decide Whether to Automate D6)
Score each criterion `1` (weak) to `5` (strong) after completing all 3 worksheets:

| Criterion | Score (1–5) | Notes / Failure Examples |
|---|---|---|
| Grounding (claims map cleanly to scenario refs without inventing facts) | | |
| Non-boilerplate specificity (bullets differ meaningfully across S1/S2/S3) | | |
| Internal vs. external separation (Strengths/Weaknesses stay truly internal) | | |
| Epistemic honesty (`[FACT]` vs `[HYP]`/`[SPEC]` kept clean; `unvalidated_what_if` flagged) | | |
| Decision utility (produced actionable no-regret items and clear triggers) | | |

### Go / No-Go Decision
- [ ] **Proceed to D6 spec/automation** (only if all criteria >= 3 and grounding >= 4).
- [ ] **Revise manual template & re-run** (list specific failure modes below).
- [ ] **Keep D6 manual-only** (rationale below).

**Notes & follow-up actions:**
