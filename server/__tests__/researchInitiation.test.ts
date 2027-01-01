import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildResearchAgenda } from "../researchAgenda.ts";
import { readDecisionEvents } from "../researchDecisionStore.ts";
import {
  computeMandateSha256,
  type ResearchMandateV1,
} from "../researchMandate.ts";
import { detectResearchOpportunities } from "../researchOpportunityDetector.ts";
import {
  appendOpportunity,
  appendOpportunityIfNew,
  readOpportunityLedger,
  validateOpportunityStructure,
  verifyOpportunityLedger,
} from "../researchOpportunityStore.ts";
import {
  advanceStudyCycle,
  initiateStudyForOpportunity,
} from "../researchStudyRunner.ts";
import {
  appendStudyEntry,
  validateStudyStructure,
  verifyStudyLedger,
} from "../researchStudyStore.ts";
import type { WeeklySnapshotV1 } from "../weeklySnapshot.ts";

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);
const DIGEST_C = "c".repeat(64);

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFixtureMandate(overrides?: Partial<ResearchMandateV1>): {
  mandate: ResearchMandateV1;
  mandate_sha256: string;
} {
  const mandate: ResearchMandateV1 = {
    schema_version: "oasios-research-mandate-v1",
    mandate_id: "oasios-test-phase3",
    mandate_version: 1,
    status: "active",
    effective_from: "2027-01-01T00:00:00.000Z",
    expires_at: "2027-12-31T00:00:00.000Z",
    owner: "Test Owner",
    scope: {
      ontology_versions: ["2.0"],
      panel_version: "dvl-panel-v1",
      panel_sha256: DIGEST_A,
      allowed_milestones: ["D0", "D1"],
      allowed_store_paths: ["data/processed/oasios_store.sqlite"],
    },
    authority: {
      routine_actions: [
        "d0_daily_sync",
        "d0_weekly_freeze",
        "d1_forecast_register",
        "d1_forecast_resolve",
        "d1_forecast_score",
        "weekly_briefing_write",
        "opportunity_detect",
        "agenda_prioritize",
        "study_initiate",
        "study_continue",
        "study_close",
      ],
      governance_required_actions: ["mandate_modify", "schema_modify"],
      prohibited_actions: ["d5_scenario_generate_what_if"],
    },
    approved_protocols: [
      {
        protocol_id: "protocol-forecast-audit-v1",
        version: "1.0",
        enabled: true,
        config_sha256: null,
        parameters: {},
      },
      {
        protocol_id: "protocol-coverage-gap-v1",
        version: "1.0",
        enabled: true,
        config_sha256: null,
        parameters: {},
      },
    ],
    approved_study_families: [
      {
        family: "forecast_error_audit",
        protocol_id: "protocol-forecast-audit-v1",
        allowed_methods: ["baseline_error_decomposition", "interval_coverage_audit"],
        max_cycles: 3,
      },
      {
        family: "evidence_coverage_gap",
        protocol_id: "protocol-coverage-gap-v1",
        allowed_methods: ["source_dropout_audit", "eligibility_loss_audit"],
        max_cycles: 2,
      },
    ],
    resource_budgets: {
      max_http_requests_per_cycle: 100,
      max_wall_clock_seconds_per_cycle: 600,
      max_llm_calls_per_cycle: 0,
      max_embedding_calls_per_cycle: 0,
      max_disk_delta_mb_per_week: 50,
      max_active_studies: 1,
      max_cycles_per_study: 4,
    },
    exception_policy: {
      halt_on_categories: ["mandate_invalid", "mandate_expired", "integrity_mismatch"],
      escalate_on_categories: ["unauthorized_action", "budget_exceeded", "unvalidated_method"],
      max_consecutive_failed_cycles: 3,
    },
    ...overrides,
  };
  return { mandate, mandate_sha256: computeMandateSha256(mandate) };
}

function makeSnapshot(isoWeek: string, overrides?: Partial<WeeklySnapshotV1>): WeeklySnapshotV1 {
  return {
    schema_version: "dvl-weekly-snapshot-v1",
    iso_week: isoWeek,
    week_start: "2027-01-04T00:00:00.000Z",
    week_end: "2027-01-11T00:00:00.000Z",
    cutoff_at: "2027-01-12T00:00:00.000Z",
    frozen_at: "2027-01-12T00:05:00.000Z",
    panel_version: "dvl-panel-v1",
    panel_sha256: DIGEST_A,
    classifier_version: "v1",
    dedup_version: "dvl-dedup-v1",
    rules_version: "dvl-week-rules-v3",
    completeness: "incomplete",
    core_sources_total: 12,
    core_sources_succeeded: 9,
    core_success_ratio: 0.75,
    missing_sources: ["feed_a", "feed_b", "feed_c"],
    raw_eligible_signal_count: 10,
    eligible_event_count: 3,
    dedup_ratio: 0.3,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { policy: 0, safety: 3 },
    by_source_status: {},
    included_signal_ids: ["s1", "s2", "s3"],
    clusters: [],
    snapshot_sha256: DIGEST_B,
    ...overrides,
  };
}

test("deterministic opportunity detection and duplicate suppression", () => {
  const dir = makeTempDir("oasios-p3-det-");
  try {
    const { mandate, mandate_sha256 } = makeFixtureMandate();
    const oppLedger = path.join(dir, "opportunities.jsonl");
    const snap1 = makeSnapshot("2027-W01", {
      completeness: "complete",
      core_sources_succeeded: 12,
      core_success_ratio: 1,
      missing_sources: [],
      eligible_event_count: 12,
      by_category: { policy: 4, safety: 8 },
      snapshot_sha256: DIGEST_A,
    });
    const snap2 = makeSnapshot("2027-W02");

    const scan1 = detectResearchOpportunities({
      detected_at: "2027-01-13T00:00:00.000Z",
      mandate: {
        mandate_id: mandate.mandate_id,
        mandate_version: mandate.mandate_version,
        mandate_sha256,
      },
      snapshots: [snap1, snap2],
      forecast_families: [
        {
          family_id: "weekly_safety_count",
          model_id: "count_model",
          metric_type: "count",
          summary: {
            total_scored: 5,
            mean_mae: 3.0,
            mean_brier: null,
            mean_interval_score: null,
            interval_coverage: null,
            interval_count: 0,
            excluded_counts: {
              insufficient_data: 0,
              ambiguous: 0,
              open: 0,
              missing_observed: 0,
            },
          },
          baseline_mae: 1.5,
          baseline_name: "last_value",
          report_ref: "briefings/score-2027-W02.json",
          report_sha256: DIGEST_C,
          consecutive_degraded_weeks: 2,
        },
      ],
    });

    assert.ok(scan1.candidates.length >= 2);
    assert.equal(scan1.suppressed_duplicates.length, 0);

    for (const cand of scan1.candidates) {
      const res = appendOpportunityIfNew(oppLedger, cand);
      assert.equal(res.created, true);
    }

    // Re-running identical scan suppresses every duplicate
    const existing = readOpportunityLedger(oppLedger).opportunities;
    const scan2 = detectResearchOpportunities({
      detected_at: "2027-01-13T01:00:00.000Z",
      mandate: {
        mandate_id: mandate.mandate_id,
        mandate_version: mandate.mandate_version,
        mandate_sha256,
      },
      snapshots: [snap1, snap2],
      existing_opportunities: existing,
    });
    assert.equal(scan2.candidates.length, 0);
    assert.ok(scan2.suppressed_duplicates.length >= 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mandate blocks unapproved family, unapproved method, unverified refs, and max_active_studies overflow", () => {
  const dir = makeTempDir("oasios-p3-mandate-");
  try {
    const { mandate, mandate_sha256 } = makeFixtureMandate();
    const oppLedger = path.join(dir, "opportunities.jsonl");
    const studyLedger = path.join(dir, "studies.jsonl");
    const decisionLedger = path.join(dir, "decisions.jsonl");

    const customOpp = appendOpportunity(oppLedger, {
      trigger_key: "custom:unapproved",
      family: "custom",
      detected_at: "2027-01-10T00:00:00.000Z",
      source_refs: [{ kind: "other", ref: "note", sha256: DIGEST_A }],
      gap_summary: "Unapproved custom family test.",
      priority: { score: 0.5, severity: 0.5, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });

    // 1. Unapproved family
    const blockedFamily = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: customOpp,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T01:00:00.000Z"),
    });
    assert.equal(blockedFamily.initiated, false);
    assert.equal(blockedFamily.auth.exception_category, "unauthorized_action");

    const validOpp1 = appendOpportunity(oppLedger, {
      trigger_key: "forecast_error_audit:fam1",
      family: "forecast_error_audit",
      detected_at: "2027-01-10T02:00:00.000Z",
      source_refs: [{ kind: "score_report", ref: "score1.json", sha256: DIGEST_B }],
      gap_summary: "Forecast degradation 1.",
      priority: { score: 0.8, severity: 0.8, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });

    // 2. Unapproved method
    const blockedMethod = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: validOpp1,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      selected_method: "black_box_magic",
      now: new Date("2027-01-10T02:05:00.000Z"),
    });
    assert.equal(blockedMethod.initiated, false);
    assert.equal(blockedMethod.auth.exception_category, "unvalidated_method");

    // 3. Unverified source_refs
    const badRefsOpp = { ...validOpp1, source_refs: [] };
    const blockedRefs = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: badRefsOpp,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T02:10:00.000Z"),
    });
    assert.equal(blockedRefs.initiated, false);
    assert.equal(blockedRefs.auth.exception_category, "unauthorized_action");

    // 4. First valid initiation succeeds (fills max_active_studies = 1)
    const ok1 = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: validOpp1,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T03:00:00.000Z"),
    });
    assert.equal(ok1.initiated, true);

    // 5. Second valid initiation exceeds max_active_studies = 1
    const validOpp2 = appendOpportunity(oppLedger, {
      trigger_key: "evidence_coverage_gap:fam2",
      family: "evidence_coverage_gap",
      detected_at: "2027-01-10T04:00:00.000Z",
      source_refs: [{ kind: "weekly_snapshot", ref: "snap2.json", sha256: DIGEST_C }],
      gap_summary: "Coverage gap 2.",
      priority: { score: 0.7, severity: 0.7, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });
    const blockedBudget = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: validOpp2,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T04:05:00.000Z"),
    });
    assert.equal(blockedBudget.initiated, false);
    assert.equal(blockedBudget.auth.exception_category, "budget_exceeded");

    // Every attempt logged to decisions.jsonl
    const decisions = readDecisionEvents(decisionLedger);
    assert.equal(decisions.entries, 5);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ISO-8601 UTC and previous_sha256 tamper detection on both ledgers", () => {
  const dir = makeTempDir("oasios-p3-tamper-");
  try {
    const { mandate, mandate_sha256 } = makeFixtureMandate();
    const oppLedger = path.join(dir, "opportunities.jsonl");
    const studyLedger = path.join(dir, "studies.jsonl");

    const opp = appendOpportunity(oppLedger, {
      trigger_key: "forecast_error_audit:tamper",
      family: "forecast_error_audit",
      detected_at: "2027-01-10T00:00:00.000Z",
      source_refs: [{ kind: "score_report", ref: "score.json", sha256: DIGEST_A }],
      gap_summary: "Tamper test opportunity.",
      priority: { score: 0.5, severity: 0.5, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });

    // Reject non-UTC timestamp
    const badIsoCheck = validateOpportunityStructure({
      ...opp,
      detected_at: "2027-01-10T00:00:00+02:00",
    });
    assert.equal(badIsoCheck.ok, false);

    // Reject closed status without closure_reason / closed_at
    const badStudy = appendStudyEntry(studyLedger, {
      opportunity_id: opp.opportunity_id,
      family: "forecast_error_audit",
      protocol_id: "protocol-forecast-audit-v1",
      selected_method: "baseline_error_decomposition",
      ontology_version: "2.0",
      status: "planned",
      started_at: "2027-01-10T00:00:00.000Z",
      closed_at: null,
      cycle_budget: 3,
      cycles_used: 0,
      artifact_refs: [],
      closure_reason: null,
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });
    assert.equal(
      validateStudyStructure({ ...badStudy, status: "closed_conclusive" }).ok,
      false
    );
    assert.equal(
      validateStudyStructure({ ...badStudy, cycles_used: 5 }).ok,
      false
    );

    assert.equal(verifyOpportunityLedger(oppLedger).valid, true);
    assert.equal(verifyStudyLedger(studyLedger).valid, true);

    // Tamper 1 byte in each ledger and confirm verification throws
    const oppRaw = fs.readFileSync(oppLedger, "utf8");
    fs.writeFileSync(oppLedger, oppRaw.replace("Tamper test", "Xamper test"), "utf8");
    assert.throws(() => verifyOpportunityLedger(oppLedger), /sha256 mismatch/);

    const studyRaw = fs.readFileSync(studyLedger, "utf8");
    fs.writeFileSync(studyLedger, studyRaw.replace("baseline_error", "xaseline_error"), "utf8");
    assert.throws(() => verifyStudyLedger(studyLedger), /sha256 mismatch/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("zero-intervention lifecycles: closed_conclusive and closed_inconclusive on budget exhaustion", () => {
  const dir = makeTempDir("oasios-p3-lifecycle-");
  try {
    const { mandate, mandate_sha256 } = makeFixtureMandate({
      resource_budgets: {
        max_http_requests_per_cycle: 100,
        max_wall_clock_seconds_per_cycle: 600,
        max_llm_calls_per_cycle: 0,
        max_embedding_calls_per_cycle: 0,
        max_disk_delta_mb_per_week: 50,
        max_active_studies: 2,
        max_cycles_per_study: 4,
      },
    });
    const oppLedger = path.join(dir, "opportunities.jsonl");
    const studyLedger = path.join(dir, "studies.jsonl");
    const decisionLedger = path.join(dir, "decisions.jsonl");

    // 1. forecast_error_audit: open -> initiated -> continuing -> closed_conclusive
    const opp1 = appendOpportunity(oppLedger, {
      trigger_key: "forecast_error_audit:life1",
      family: "forecast_error_audit",
      detected_at: "2027-01-10T00:00:00.000Z",
      source_refs: [{ kind: "score_report", ref: "score1.json", sha256: DIGEST_A }],
      gap_summary: "Forecast error audit lifecycle.",
      priority: { score: 0.9, severity: 0.9, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });

    const init1 = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: opp1,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T01:00:00.000Z"),
    });
    assert.equal(init1.initiated, true);
    assert.equal(init1.study?.status, "planned");

    const step1 = advanceStudyCycle({
      mandate,
      mandate_sha256,
      study_id: init1.study!.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T02:00:00.000Z"),
      evaluate_step: () => ({ exit_criterion_met: false }),
    });
    assert.equal(step1.closed, false);
    assert.equal(step1.outcome_status, "continuing");
    assert.equal(step1.study.cycles_used, 1);

    const step2 = advanceStudyCycle({
      mandate,
      mandate_sha256,
      study_id: init1.study!.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T03:00:00.000Z"),
      evaluate_step: () => ({
        exit_criterion_met: true,
        conclusion: "Baseline degradation isolated to holiday low-volume week.",
      }),
    });
    assert.equal(step2.closed, true);
    assert.equal(step2.outcome_status, "closed_conclusive");
    assert.equal(step2.opportunity?.status, "closed");

    // 2. evidence_coverage_gap: open -> initiated -> continuing -> closed_inconclusive (budget=2)
    const opp2 = appendOpportunity(oppLedger, {
      trigger_key: "evidence_coverage_gap:life2",
      family: "evidence_coverage_gap",
      detected_at: "2027-01-10T04:00:00.000Z",
      source_refs: [{ kind: "weekly_snapshot", ref: "snap2.json", sha256: DIGEST_B }],
      gap_summary: "Coverage gap budget exhaustion lifecycle.",
      priority: { score: 0.7, severity: 0.7, persistence_weeks: 4, evidence_completeness: 1 },
      status: "open",
      mandate_id: mandate.mandate_id,
      mandate_version: mandate.mandate_version,
      mandate_sha256,
    });

    const init2 = initiateStudyForOpportunity({
      mandate,
      mandate_sha256,
      opportunity: opp2,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T05:00:00.000Z"),
    });
    assert.equal(init2.initiated, true);
    assert.equal(init2.study?.cycle_budget, 2);

    const g1 = advanceStudyCycle({
      mandate,
      mandate_sha256,
      study_id: init2.study!.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T06:00:00.000Z"),
      evaluate_step: () => ({ exit_criterion_met: false }),
    });
    assert.equal(g1.outcome_status, "continuing");

    const g2 = advanceStudyCycle({
      mandate,
      mandate_sha256,
      study_id: init2.study!.study_id,
      opportunity_ledger_path: oppLedger,
      study_ledger_path: studyLedger,
      decision_ledger_path: decisionLedger,
      now: new Date("2027-01-10T07:00:00.000Z"),
      evaluate_step: () => ({ exit_criterion_met: false }),
    });
    assert.equal(g2.closed, true);
    assert.equal(g2.outcome_status, "closed_inconclusive");
    assert.equal(g2.study.cycles_used, 2);
    assert.equal(g2.opportunity?.status, "closed");

    // Agenda sees 0 remaining open opportunities
    const agenda = buildResearchAgenda({
      mandate,
      mandate_sha256,
      opportunities: readOpportunityLedger(oppLedger).opportunities,
      studies: [],
    });
    assert.equal(agenda.selected_to_initiate.length, 0);
    assert.equal(verifyOpportunityLedger(oppLedger).valid, true);
    assert.equal(verifyStudyLedger(studyLedger).valid, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
