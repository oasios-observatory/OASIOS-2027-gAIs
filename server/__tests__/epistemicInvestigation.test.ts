import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  detectDirectionalConflict,
  detectEvidenceInsufficiency,
  detectModelDisagreement,
} from "../contradictionDetector.ts";
import { runEpistemicInvestigation } from "../epistemicInvestigationRunner.ts";
import {
  validateInvestigationStructure,
  verifyInvestigationLedger,
} from "../epistemicInvestigationStore.ts";
import {
  validateExceptionRequestStructure,
  verifyExceptionLedger,
} from "../exceptionRequestStore.ts";
import { readDecisionEvents } from "../researchDecisionStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  type LoadedResearchMandate,
  type ResearchMandateV1,
} from "../researchMandate.ts";

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);

const baseMandate = JSON.parse(
  fs.readFileSync(DEFAULT_RESEARCH_MANDATE_PATH, "utf8")
) as ResearchMandateV1;
const MANDATE_REF = {
  mandate: {
    ...baseMandate,
    mandate_id: "oasios-test-phase4",
    authority: {
      ...baseMandate.authority,
      routine_actions: [...baseMandate.authority.routine_actions, "epistemic_investigate" as const],
    },
  },
  mandate_sha256: DIGEST_A,
} as unknown as LoadedResearchMandate;

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("ordinary directional conflict resolves autonomously without escalation", () => {
  const dir = makeTempDir("oasios-p4-ord-");
  try {
    const invLedger = path.join(dir, "investigations.jsonl");
    const excLedger = path.join(dir, "exception_requests.jsonl");
    const decLedger = path.join(dir, "decisions.jsonl");

    const disagreement = detectDirectionalConflict({
      subject_key: "policy:2027-W01",
      positive_count: 8,
      negative_count: 1,
      independent_sources: 5,
      evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: DIGEST_A }],
    });
    assert.ok(disagreement);
    assert.equal(disagreement.consequentiality, "ordinary");

    const result = runEpistemicInvestigation({
      disagreement,
      context: {
        independent_sources: 5,
        core_coverage_ratio: 1,
      },
      mandate: MANDATE_REF,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      decision_ledger_path: decLedger,
      now: new Date("2027-01-12T01:00:00.000Z"),
    });

    assert.equal(result.escalated, false);
    assert.equal(result.exception_request, null);
    assert.equal(result.investigation.status, "resolved_autonomous");
    assert.equal(verifyExceptionLedger(excLedger).entries, 0);
    assert.equal(verifyInvestigationLedger(invLedger).entries, 1);
    assert.equal(readDecisionEvents(decLedger).decisions[0]?.outcome, "auto_approved");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ordinary sparse evidence insufficiency defers without escalating", () => {
  const dir = makeTempDir("oasios-p4-defer-");
  try {
    const invLedger = path.join(dir, "investigations.jsonl");
    const excLedger = path.join(dir, "exception_requests.jsonl");

    const disagreement = detectEvidenceInsufficiency({
      subject_key: "compute:2027-W01",
      independent_sources: 1,
      min_required_sources: 3,
      single_source_sensitive: true,
      high_stakes: false,
      evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: DIGEST_B }],
    });
    assert.ok(disagreement);

    const result = runEpistemicInvestigation({
      disagreement,
      context: {
        independent_sources: 1,
        core_coverage_ratio: 0.6,
        single_source_sensitive: true,
      },
      mandate: MANDATE_REF,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      now: new Date("2027-01-12T02:00:00.000Z"),
    });

    assert.equal(result.escalated, false);
    assert.equal(result.investigation.status, "deferred");
    assert.equal(result.investigation.sufficiency_status, "insufficient");
    assert.equal(result.investigation.robustness_rating, "insufficient_data");
    assert.equal(verifyExceptionLedger(excLedger).entries, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("consequential balanced conflict and wide model divergence emit structured exception requests", () => {
  const dir = makeTempDir("oasios-p4-exc-");
  try {
    const invLedger = path.join(dir, "investigations.jsonl");
    const excLedger = path.join(dir, "exception_requests.jsonl");
    const decLedger = path.join(dir, "decisions.jsonl");

    const conflict = detectDirectionalConflict({
      subject_key: "safety:2027-W02",
      positive_count: 4,
      negative_count: 4,
      independent_sources: 4,
      evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W02.json", sha256: DIGEST_A }],
    });
    assert.ok(conflict);
    assert.equal(conflict.consequentiality, "consequential");

    const r1 = runEpistemicInvestigation({
      disagreement: conflict,
      context: { independent_sources: 4, core_coverage_ratio: 1 },
      mandate: MANDATE_REF,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      decision_ledger_path: decLedger,
      now: new Date("2027-01-12T03:00:00.000Z"),
    });
    assert.equal(r1.escalated, true);
    assert.equal(r1.investigation.status, "escalated_exception");
    assert.equal(r1.exception_request?.category, "unresolved_contradiction");
    assert.equal(r1.exception_request?.options.length, 2);

    const divergence = detectModelDisagreement({
      subject_key: "forecast:safety_rate",
      predictions: [
        { model_id: "last_value", value: 0.2 },
        { model_id: "historical_mean", value: 0.8 },
      ],
      spread_threshold: 0.25,
      evidence_refs: [{ kind: "score_report", ref: "briefings/score.json", sha256: DIGEST_B }],
    });
    assert.ok(divergence);
    assert.equal(divergence.consequentiality, "consequential");

    const r2 = runEpistemicInvestigation({
      disagreement: divergence,
      context: {
        independent_sources: 4,
        core_coverage_ratio: 1,
        alternative_models: [
          { model_id: "last_value", value: 0.2 },
          { model_id: "historical_mean", value: 0.8 },
        ],
      },
      mandate: MANDATE_REF,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      decision_ledger_path: decLedger,
      now: new Date("2027-01-12T04:00:00.000Z"),
    });
    assert.equal(r2.escalated, true);
    assert.equal(r2.exception_request?.category, "material_model_divergence");
    assert.equal(r2.investigation.model_comparison?.consensus, false);
    assert.equal(r2.investigation.model_comparison?.spread, 0.6);

    assert.equal(verifyInvestigationLedger(invLedger).valid, true);
    assert.equal(verifyExceptionLedger(excLedger).open_count, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ISO-8601 UTC, terminal invariants, and 1-byte tamper detection on Phase 4 ledgers", () => {
  const dir = makeTempDir("oasios-p4-tamper-");
  try {
    const invLedger = path.join(dir, "investigations.jsonl");
    const excLedger = path.join(dir, "exception_requests.jsonl");
    const conflict = detectDirectionalConflict({
      subject_key: "tamper:2027-W03",
      positive_count: 3,
      negative_count: 3,
      independent_sources: 3,
      evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W03.json", sha256: DIGEST_A }],
    })!;
    const res = runEpistemicInvestigation({
      disagreement: conflict,
      context: { independent_sources: 3, core_coverage_ratio: 1 },
      mandate: MANDATE_REF,
      investigation_ledger_path: invLedger,
      exception_ledger_path: excLedger,
      now: new Date("2027-01-12T05:00:00.000Z"),
    });

    assert.equal(
      validateInvestigationStructure({
        ...res.investigation,
        opened_at: "2027-01-12T05:00:00+01:00",
      }).ok,
      false
    );
    assert.equal(
      validateExceptionRequestStructure({
        ...res.exception_request!,
        status: "resolved",
      }).ok,
      false
    );

    const invRaw = fs.readFileSync(invLedger, "utf8");
    fs.writeFileSync(invLedger, invRaw.replace("tamper:", "xamper:"), "utf8");
    assert.throws(() => verifyInvestigationLedger(invLedger), /sha256 mismatch/);

    const excRaw = fs.readFileSync(excLedger, "utf8");
    fs.writeFileSync(excLedger, excRaw.replace("tamper:", "xamper:"), "utf8");
    assert.throws(() => verifyExceptionLedger(excLedger), /sha256 mismatch/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
