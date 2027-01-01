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

const DIGEST = "a".repeat(64);
const NOW = new Date("2027-01-12T01:00:00.000Z");
const baseMandate = JSON.parse(
  fs.readFileSync(DEFAULT_RESEARCH_MANDATE_PATH, "utf8")
) as ResearchMandateV1;

test("investigation is refused when the mandate does not grant it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-inv-"));
  try {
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
          mandate: { mandate: baseMandate, mandate_sha256: DIGEST } as unknown as LoadedResearchMandate,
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
