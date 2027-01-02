# OASIOS 2.0 roadmap recovery

Recovered 2026-12-30 from section 20 of the owner's non-final architecture proposal against `aac7dd9`. The excerpt below preserves the original phase order. The final step numbering remains unknown. The README milestone table uses separate numbering.

## Current status (2027-01-02)

| Stage / Phase | Status | Notes |
| --- | --- | --- |
| **Phase 0 (`P0-01`–`P0-10`)** | Implemented; external sign-off pending | All Phase 0 audit items implemented (`P0-07` benchmark verification, `P0-08` cross-path eligibility, `P0-09` backup/restore, `P0-10` execution metrics). Hosted Node `24.12.0` / Java 21 CI and fresh independent review remain open. |
| **Ontology `2.0` cutover** | Implemented in workspace | UI, API, and low-level engine defaults switched to `"2.0"` (`DVL_ONTOLOGY_VERSION = "2.0"`). `package.json` / `ENGINE_COMPAT_VERSION` stay at `"0.9.0"` to preserve existing Node 22/24 strict robustness replays. |
| **Phase 1 — Autonomous observation & forecasting** | Built & rehearsed; awaiting live proof | `server/dvlCycleOrchestrator.ts`, `scripts/dvl-cycle.ts`, idempotent `--if-absent` freeze & duplicate-safe D1 registration complete. Needs live host timers (`docs/dvl-scheduler-setup.md`), 2 real complete weekly cycles, and green hosted CI to close formally. |
| **Phase 2 — Research mandate & bounded autonomy** | Stabilized in workspace | Mandate engine, `previous_sha256`-chained `decisions.jsonl`, resource accounting, read-only CLI/API, and Open Gates card complete. `scripts/dvl-cycle.ts` now enforces pre-flight HTTP caps and aborts fail-closed before persistence on budget overruns, recording mandate metadata on daily sync checkpoints. |
| **Phase 3 — Autonomous research initiation** | Stabilized in workspace | All 4 increments complete plus 2027-01-02 stabilization: study evaluation is checkpointed per `(study_id, iso_week, snapshot_sha256)`, uses deterministic `evidence_coverage_gap` and `forecast_error_audit` evaluators backed by verified evidence, and skips advancement when no evaluator/evidence exists. Fresh independent review still open. |
| **Phase 4 — Autonomous epistemic investigation** | Authorized & integrated in workspace | All 4 increments complete plus 2027-01-02 stabilization: `epistemic_investigate` enabled in `config/dvl/research_mandate_v1.json` (still fails closed when omitted), bounded duplicate-suppressed `runPhase4EpistemicCycle` wired as a checkpointed Step 7 of `runWeeklyCycle`. Full suite **549/549**, lint & build green. Fresh independent review still open. |

## Confirmed through P0-05

PR #1 merged at `d16f522`. The [handover](../SESSION_HANDOVER.md) records the baseline and stabilization (01/01A), migration safeguards (02), SQLite authority (03), weekly eligibility and immutable snapshots (04), and committed source attempts (05). Live scheduling and operational recovery remain unverified.

## P0-06 — Prospective timing and hypothesis target binding

The owner authorized this reconstructed step on 2026-12-30. See the [decisions and acceptance checks](p0-06.md). Audit prospective timing in [D1](dvl-d1-forecasting.md) and target-window binding in [D3](dvl-d3-hypotheses.md). Existing controls include server-time registration and pre-window approval. Check API and CLI behavior before deciding which changes are needed.

Use isolated fixtures with sync disabled. Check just before, at and after deadlines, attempted backdating, late evidence, wrong-week resolution and missing outcomes. Verify rejected operations leave existing records intact and historical artifacts remain readable. Preserve existing interfaces and fingerprints. Review findings before advancing to a later step.

Keep benchmark artifact verification, cross-path eligibility, backup restoration and measurement of human intervention and research execution on the Phase 0 checklist. Reassess each against existing tests before marking it complete.

## Saved proposal excerpt

# 20. Revised development roadmap

The original development roadmap should be reordered around the ability to conduct bounded autonomous research.

## Phase 0 — Research integrity and autonomy baseline

**Priority: Immediate**

Resolve the critical audit findings:

- SQLite and JSON data divergence.
- Migration preservation risks.
- Weekly snapshot validity and immutability.
- Prospective timing enforcement.
- Hypothesis target-window binding.
- Benchmark artifact verification.
- Evidence eligibility consistency.
- Backup and recovery verification.

Introduce measurement of human intervention and research execution before reducing existing controls.

### Exit criterion

The project can demonstrate that unattended repetition of supported research operations preserves scientific integrity.

---

## Phase 1 — Autonomous observation and forecasting

**Priority: Highest initial operational milestone**

Establish a complete, narrow autonomous research cycle using the existing D0 and D1 foundations.

```text
Scheduled evidence collection
             ↓
Verified weekly freeze
             ↓
Eligible future forecast registration
             ↓
Outcome availability
             ↓
Automatic forecast resolution
             ↓
Baseline comparison
             ↓
Research briefing
             ↓
Next observation cycle
```

This should become the first demonstrable autonomous research capability.

### Acceptance checks

- The browser can remain closed.
- Duplicate scheduling cannot create duplicate forecast registrations.
- A restart can recover an interrupted operation.
- Late information cannot enter an earlier forecast.
- Missing observations remain unavailable.
- A missed forecast deadline cannot be backdated.
- Scoring can be independently reproduced.
- Routine successful cycles do not require researcher action.

---

## Phase 2 — Research mandate and bounded autonomy

Introduce:

- Versioned Research Mandates.
- Approved protocol definitions.
- Delegated authority boundaries.
- Research resource accounting.
- Persistent research decisions.
- Explicit exception categories.
- Activity and intervention measurement.

### Exit criterion

The system can distinguish authorized routine work from activities requiring governance decisions.

---

## Phase 3 — Autonomous research initiation

Introduce:

- Research opportunity tracking.
- Gap identification.
- Research agenda prioritization.
- Autonomous creation of eligible Studies.
- Approved method selection.
- Automatic investigation continuation and closure.

Begin with narrow, recurring research families.

### Exit criterion

OASIOS independently initiates a scientifically meaningful investigation in response to a verified research opportunity.

---

## Phase 4 — Autonomous epistemic investigation

Extend:

- Contradiction investigation.
- Competing explanation generation.
- Alternative-model comparison.
- Automatic robustness assessment.
- Evidence sufficiency checks.
- Research deferral.
- Structured exception requests.

Evaluate automated handling against human-reviewed reference cases.

### Exit criterion

Ordinary disagreements are investigated without routine escalation, while consequential unresolved cases remain visible.

**Status (2027-01-01):** Implemented in workspace — see [phase-4-epistemic-spec.md](phase-4-epistemic-spec.md) and [SESSION_HANDOVER.md](../SESSION_HANDOVER.md). Verified locally with `npm run lint`, `npm test` (541/541), `npm run build`, `scripts/dvl-epistemic.ts`, and live `GET /api/dvl/investigations` / `GET /api/dvl/exceptions` smoke checks.

---

## Phase 5 — Autonomous findings and research communication

Introduce:

- Persistent scientific findings.
- Significance assessment.
- Changed-conclusion detection.
- Autonomous internal reporting.
- Evidence-dependent reassessment.
- Follow-up research initiation.

### Exit criterion

The observatory independently communicates a meaningful research development with traceable evidence, limitations and subsequent research actions.

---

## Phase 6 — Oversight-centered user interface

Develop:

- Autonomous observatory dashboard.
- Human decision inbox.
- Research portfolio views.
- Autonomous decision inspection.
- Scientific performance monitoring.
- Research mandate management.
- Simplified daily research briefings.

Preserve the existing analytical laboratory functionality.

### Exit criterion

A researcher can understand the state of the observatory and address necessary exceptions without routinely navigating operational workflows.

---

## Phase 7 — Independent autonomy evaluation

Conduct controlled evaluation of:

- Unattended completion.
- Scientific validity.
- Forecast performance.
- Missed escalation cases.
- Unnecessary human interventions.
- Computational efficiency.
- Research relevance.
- Independent reproducibility.
- Researcher cognitive workload.

### Exit criterion

Independent evaluation demonstrates that increased autonomy preserves or improves research validity while reducing unnecessary human workload.

---
