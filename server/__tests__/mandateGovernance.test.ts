import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectDirectionalConflict } from "../contradictionDetector.ts";
import {
  EpistemicAuthorizationError,
  runEpistemicInvestigation,
} from "../epistemicInvestigationRunner.ts";
import { readDecisionEvents } from "../researchDecisionStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  type LoadedResearchMandate,
  type ResearchMandateV1,
} from "../researchMandate.ts";
import { appendOpportunity, readOpportunityLedger } from "../researchOpportunityStore.ts";
import { advanceStudyCycle, initiateStudyForOpportunity } from "../researchStudyRunner.ts";

import {
  DailyBudgetExceededError,
  emptyResourceSnapshot,
  evaluatePreFlightHttpBudget,
} from "../resourceAccounting.ts";
import {
  buildStudyEvaluationKey,
  runPhase3InitiationCycle,
} from "../researchInitiationCycle.ts";
import { runPhase4EpistemicCycle } from "../epistemicInvestigationRunner.ts";
import { readInvestigationLedger } from "../epistemicInvestigationStore.ts";
import { readStudyLedger } from "../researchStudyStore.ts";
import type { WeeklySnapshotV1 } from "../weeklySnapshot.ts";

const DIGEST = "a".repeat(64);
const DIGEST_B = "b".repeat(64);
const NOW = new Date("2027-01-12T01:00:00.000Z");
const baseMandate = JSON.parse(
  fs.readFileSync(DEFAULT_RESEARCH_MANDATE_PATH, "utf8")
) as ResearchMandateV1;

function makeCoverageSnapshot(
  isoWeek: string,
  sha: string,
  opts: { complete: boolean; eligible: number }
): WeeklySnapshotV1 {
  return {
    schema_version: "dvl-weekly-snapshot-v1",
    iso_week: isoWeek,
    week_start: "2027-01-04T00:00:00.000Z",
    week_end: "2027-01-10T23:59:59.999Z",
    frozen_at: NOW.toISOString(),
    panel_version: "dvl-panel-v1",
    panel_sha256: DIGEST,
    governance_sha256: DIGEST,
    completeness: opts.complete ? "complete" : "incomplete",
    core_sources_total: 4,
    core_sources_succeeded: opts.complete ? 4 : 2,
    core_success_ratio: opts.complete ? 1 : 0.5,
    missing_sources: opts.complete ? [] : ["core_c", "core_d"],
    eligible_event_count: opts.eligible,
    by_category: { agents: opts.eligible },
    snapshot_sha256: sha,
  } as unknown as WeeklySnapshotV1;
}

test("investigation is refused when the mandate does not grant it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-inv-"));
  try {
    const mandateWithoutEpistemic: ResearchMandateV1 = {
      ...baseMandate,
      authority: {
        ...baseMandate.authority,
        routine_actions: baseMandate.authority.routine_actions.filter(
          (a) => a !== "epistemic_investigate"
        ),
      },
    };
    const disagreement = detectDirectionalConflict({
      subject_key: "policy:2027-W01",
      positive_count: 8,
      negative_count: 1,
      independent_sources: 5,
      evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: DIGEST }],
    });
    assert.ok(disagreement);
    const invLedger = path.join(dir, "investigations.jsonl");
    assert.throws(
      () =>
        runEpistemicInvestigation({
          disagreement,
          context: { independent_sources: 5, core_coverage_ratio: 1 },
          mandate: { mandate: mandateWithoutEpistemic, mandate_sha256: DIGEST } as unknown as LoadedResearchMandate,
          investigation_ledger_path: invLedger,
          exception_ledger_path: path.join(dir, "exception_requests.jsonl"),
          now: NOW,
        }),
      EpistemicAuthorizationError
    );
    assert.equal(fs.existsSync(invLedger), false);
    const [decision] = readDecisionEvents(path.join(dir, "decisions.jsonl")).decisions;
    assert.equal(decision?.action, "epistemic_investigate");
    assert.equal(decision?.outcome, "escalated");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shipped active mandate authorizes epistemic_investigate and phase 4 fails closed when omitted", () => {
  assert.equal(baseMandate.authority.routine_actions.includes("epistemic_investigate"), true);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-p4-"));
  try {
    const snapshot = makeCoverageSnapshot("2027-W01", DIGEST, { complete: false, eligible: 2 });
    const withoutEpistemic: LoadedResearchMandate = {
      mandate: {
        ...baseMandate,
        authority: {
          ...baseMandate.authority,
          routine_actions: baseMandate.authority.routine_actions.filter(
            (a) => a !== "epistemic_investigate"
          ),
        },
      },
      mandate_sha256: DIGEST,
    } as unknown as LoadedResearchMandate;

    const denied = runPhase4EpistemicCycle({
      dvlDir: dir,
      loadedMandate: withoutEpistemic,
      decisionLedgerPath: path.join(dir, "decisions.jsonl"),
      snapshot,
      now: NOW,
    });
    assert.equal(denied.ran, false);
    assert.equal(denied.skipped_reason, "unauthorized_action");
    assert.equal(readInvestigationLedger(path.join(dir, "investigations.jsonl")).investigations.length, 0);

    const authorized: LoadedResearchMandate = {
      mandate: baseMandate,
      mandate_sha256: DIGEST,
    } as unknown as LoadedResearchMandate;
    const first = runPhase4EpistemicCycle({
      dvlDir: dir,
      loadedMandate: authorized,
      decisionLedgerPath: path.join(dir, "decisions.jsonl"),
      snapshot,
      now: NOW,
    });
    assert.equal(first.ran, true);
    assert.equal(first.investigations_created, 1);
    assert.equal(first.deferred, 1);
    assert.equal(first.exception_requests_created, 0);

    const repeat = runPhase4EpistemicCycle({
      dvlDir: dir,
      loadedMandate: authorized,
      decisionLedgerPath: path.join(dir, "decisions.jsonl"),
      snapshot,
      now: NOW,
    });
    assert.equal(repeat.ran, true);
    assert.equal(repeat.investigations_created, 0);
    assert.equal(repeat.investigations_skipped_duplicate, 1);
    assert.equal(readInvestigationLedger(path.join(dir, "investigations.jsonl")).investigations.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-flight HTTP budget check rejects oversized daily feed plans fail-closed", () => {
  const pre = evaluatePreFlightHttpBudget(emptyResourceSnapshot(), 101, {
    ...baseMandate.resource_budgets,
    max_http_requests_per_cycle: 100,
  });
  assert.equal(pre.ok, false);
  const err = new DailyBudgetExceededError("pre_flight", pre.exceeded, pre.snapshot);
  assert.match(err.message, /\[budget_exceeded\] Pre-flight budget exceeded/);
  assert.equal(pre.snapshot.http_requests, 101);
});

test("phase 3 checkpoints per (study, iso_week, snapshot_sha256) and evaluates evidence deterministically", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-p3-ckpt-"));
  try {
    const decisionLedger = path.join(dir, "decisions.jsonl");
    const loaded = { mandate: baseMandate, mandate_sha256: DIGEST } as unknown as LoadedResearchMandate;

    const incompleteSnap = makeCoverageSnapshot("2027-W01", DIGEST, { complete: false, eligible: 8 });
    const week1 = runPhase3InitiationCycle({
      dvlDir: dir,
      loadedMandate: loaded,
      decisionLedgerPath: decisionLedger,
      snapshots: [incompleteSnap],
      isoWeek: "2027-W01",
      now: NOW,
    });
    assert.equal(week1.ran, true);
    assert.equal(week1.studies_initiated, 1);

    const studyAfterWeek1 = readStudyLedger(path.join(dir, "studies.jsonl")).studies.at(-1)!;
    assert.equal(studyAfterWeek1.cycles_used, 0);

    // Next week still incomplete -> advances once with deterministic coverage evaluation
    const stillIncomplete = makeCoverageSnapshot("2027-W02", DIGEST_B, { complete: false, eligible: 8 });
    const week2First = runPhase3InitiationCycle({
      dvlDir: dir,
      loadedMandate: loaded,
      decisionLedgerPath: decisionLedger,
      snapshots: [incompleteSnap, stillIncomplete],
      isoWeek: "2027-W02",
      now: new Date("2027-01-19T01:00:00.000Z"),
    });
    assert.equal(week2First.studies_advanced, 1);
    const evalKeys = week2First.evaluated_study_keys ?? [];
    assert.ok(
      evalKeys.includes(buildStudyEvaluationKey(studyAfterWeek1.study_id, "2027-W02", DIGEST_B))
    );

    // Same-week retry passing checkpointed keys -> does NOT burn another cycle
    const week2Retry = runPhase3InitiationCycle({
      dvlDir: dir,
      loadedMandate: loaded,
      decisionLedgerPath: decisionLedger,
      snapshots: [incompleteSnap, stillIncomplete],
      isoWeek: "2027-W02",
      alreadyEvaluatedStudyKeys: evalKeys,
      now: new Date("2027-01-19T02:00:00.000Z"),
    });
    assert.equal(week2Retry.studies_advanced, 0);
    assert.equal(week2Retry.studies_skipped_checkpointed, 1);
    const afterRetry = readStudyLedger(path.join(dir, "studies.jsonl")).studies
      .filter((s) => s.study_id === studyAfterWeek1.study_id)
      .at(-1)!;
    assert.equal(afterRetry.cycles_used, 1);

    // Missing evidence (empty snapshots) -> does NOT advance or burn cycles
    const noEvidence = runPhase3InitiationCycle({
      dvlDir: dir,
      loadedMandate: loaded,
      decisionLedgerPath: decisionLedger,
      snapshots: [],
      isoWeek: "2027-W03",
      now: new Date("2027-01-26T01:00:00.000Z"),
    });
    assert.equal(noEvidence.studies_advanced, 0);
    assert.ok((noEvidence.studies_skipped_no_evidence ?? 0) >= 1);

    // Recovered snapshot -> deterministically closes the coverage study as closed_conclusive
    const recoveredSnap = makeCoverageSnapshot("2027-W03", "c".repeat(64), { complete: true, eligible: 8 });
    const week3 = runPhase3InitiationCycle({
      dvlDir: dir,
      loadedMandate: loaded,
      decisionLedgerPath: decisionLedger,
      snapshots: [incompleteSnap, stillIncomplete, recoveredSnap],
      isoWeek: "2027-W03",
      alreadyEvaluatedStudyKeys: evalKeys,
      now: new Date("2027-01-26T02:00:00.000Z"),
    });
    assert.equal(week3.studies_closed, 1);
    const closedStudy = readStudyLedger(path.join(dir, "studies.jsonl")).studies
      .filter((s) => s.study_id === studyAfterWeek1.study_id)
      .at(-1)!;
    assert.equal(closedStudy.status, "closed_conclusive");
    assert.equal(closedStudy.cycles_used, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a study stays open when the mandate refuses study_close", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-study-"));
  try {
    const mandate: ResearchMandateV1 = {
      ...baseMandate,
      authority: {
        ...baseMandate.authority,
        routine_actions: baseMandate.authority.routine_actions.filter((a) => a !== "study_close"),
      },
    };
    const paths = {
      opportunity_ledger_path: path.join(dir, "opportunities.jsonl"),
      study_ledger_path: path.join(dir, "studies.jsonl"),
      decision_ledger_path: path.join(dir, "decisions.jsonl"),
    };
    const common = { mandate, mandate_sha256: DIGEST, now: NOW, ...paths };
    const opportunity = appendOpportunity(paths.opportunity_ledger_path, {
      trigger_key: "evidence_coverage_gap:governance",
      family: "evidence_coverage_gap",
      detected_at: NOW.toISOString(),
      source_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: DIGEST }],
      gap_summary: "Coverage gap governance check.",
      priority: { score: 0.7, severity: 0.7, persistence_weeks: 2, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256: DIGEST,
    });
    const started = initiateStudyForOpportunity({ ...common, opportunity });
    assert.equal(started.initiated, true);
    const step = advanceStudyCycle({
      ...common,
      study_id: started.study!.study_id,
      evaluate_step: () => ({ exit_criterion_met: true }),
    });
    assert.equal(step.closed, false);
    assert.equal(step.outcome_status, started.study!.status);
    assert.equal(step.decision.action, "study_close");
    assert.notEqual(step.decision.outcome, "auto_approved");
    const latest = readOpportunityLedger(paths.opportunity_ledger_path).opportunities.at(-1);
    assert.notEqual(latest?.status, "closed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
