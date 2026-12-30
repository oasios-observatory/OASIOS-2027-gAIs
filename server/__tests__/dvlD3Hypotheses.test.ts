import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import {
  readHypothesisLedger,
  verifyHypothesisLedger,
  type HypothesisRecord,
} from "../hypothesisStore.ts";
import { validateHypothesisCandidate } from "../hypothesisValidator.ts";
import { generateWeeklyHypotheses } from "../hypothesisGenerator.ts";
import {
  approveHypothesis,
  disputeHypothesis,
  editHypothesis,
  expireOverdueHypotheses,
  resolveHypothesis,
} from "../hypothesisWorkflow.ts";
import { generateEightWeekTrialReport } from "../hypothesisTrialReport.ts";
import type { ProjectedTopicRecord } from "../topicPoolStore.ts";
import { getIsoUtcWeekBounds, recomputeWeeklySnapshotSha256, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function sha256(seed: string): string {
  return crypto.createHash("sha256").update(seed).digest("hex");
}

function makeTempLedger(): { dir: string; ledgerPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-d3-"));
  return { dir, ledgerPath: path.join(dir, "hypotheses.jsonl") };
}

function makeSnapshot(input: {
  isoWeek: string;
  eligibleEventCount: number;
  byCategory: Record<string, number>;
  completeness?: "complete" | "incomplete";
  signalIds?: string[];
}): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(input.isoWeek);
  const sigIds =
    input.signalIds ??
    Array.from({ length: Math.max(1, input.eligibleEventCount) }, (_, i) => `sig-${input.isoWeek}-${i}`);
  const snapshot: WeeklySnapshotV1 = {
    schema_version: "dvl-weekly-snapshot-v1",
    iso_week: bounds.iso_week,
    week_start: bounds.week_start,
    week_end: bounds.week_end,
    cutoff_at: bounds.cutoff_at,
    frozen_at: bounds.cutoff_at,
    panel_version: "dvl-panel-v1",
    panel_sha256: sha256("panel-v1"),
    classifier_version: "rule-multilabel-v2.1",
    dedup_version: "dvl-dedup-v1",
    rules_version: "dvl-week-rules-v1",
    completeness: input.completeness ?? "complete",
    core_sources_total: 12,
    core_sources_succeeded: input.completeness === "incomplete" ? 11 : 12,
    core_success_ratio: input.completeness === "incomplete" ? 0.9167 : 1,
    missing_sources: input.completeness === "incomplete" ? ["openai_news"] : [],
    raw_eligible_signal_count: input.eligibleEventCount,
    eligible_event_count: input.eligibleEventCount,
    dedup_ratio: input.eligibleEventCount > 0 ? 1 : null,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { ...input.byCategory },
    by_source_status: { ok: input.completeness === "incomplete" ? 11 : 12, error: input.completeness === "incomplete" ? 1 : 0, skipped: 0 },
    included_signal_ids: sigIds,
    clusters: sigIds.map((id, i) => ({
      event_cluster_id: `evt-${input.isoWeek}-${i}`,
      representative_signal_id: id,
      canonical_url: `https://example.org/${id}`,
      member_signal_ids: [id],
      independent_root_domains: ["openai.com"],
      independent_source_count: 1,
      excluded_digest_member_ids: [],
      earliest_publication_date: bounds.week_start,
    })),
    snapshot_sha256: "",
  };
  snapshot.snapshot_sha256 = recomputeWeeklySnapshotSha256(snapshot);
  return snapshot;
}

function makeTopic(topicId: string, status: ProjectedTopicRecord["status"]): ProjectedTopicRecord {
  return {
    topic_id: topicId,
    status,
    iso_week: "2026-W50",
    name: `Topic ${topicId}`,
    description: "Emerging weak-signal technical cluster.",
    rationale: "Passed provisional gate.",
    origin: "generated_label",
    naming_method: "deterministic_keyword_fallback",
    cited_event_ids: ["evt-1"],
    citation_guard_rejected: false,
    rejected_cited_ids: [],
    member_event_ids: ["evt-1", "evt-2", "evt-3"],
    distinct_independent_root_domains: 2,
    independent_root_domains: ["openai.com", "arxiv.org"],
    unclassified_member_share: 0.67,
    gate_status: "provisional",
    embedding_model_id: "bge-m3",
    vector_dim: 4,
    centroid_vector: [1, 0, 0, 0],
    source_snapshot_sha256: sha256("topic-snap"),
    near_rejected_topic_id: null,
    near_rejected_similarity: null,
    proposed_at: "2026-12-15T01:00:00.000Z",
    decision_reason: status === "proposed" ? null : "Reviewed.",
    reviewed_by: status === "proposed" ? null : "analyst-1",
    reviewed_at: status === "proposed" ? null : "2026-12-15T01:00:00.000Z",
    merged_into_topic_id: null,
    membership_rule: null,
    match_records: [],
  };
}

describe("Sprint 5 — DVL Milestone D3 (Weekly Hypotheses with Approval)", () => {
  it("D3-06.1: generates 3-5 candidates across categories, approved topics, and unusual changes; ignores proposed/rejected topics; uses null base rate when <4 prior complete weeks", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const prior2 = [
        makeSnapshot({ isoWeek: "2026-W48", eligibleEventCount: 10, byCategory: { agents: 4, safety: 3 } }),
        makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 11, byCategory: { agents: 4, safety: 3 } }),
      ];
      const current = makeSnapshot({
        isoWeek: "2026-W50",
        eligibleEventCount: 22,
        byCategory: { agents: 12, safety: 5 },
      });
      const topics = [
        makeTopic("topic-approved-1", "approved"),
        makeTopic("topic-proposed-skip", "proposed"),
        makeTopic("topic-rejected-skip", "rejected"),
      ];

      const res = generateWeeklyHypotheses({
        ledgerPath,
        snapshot: current,
        priorSnapshots: prior2,
        targetWeek: "2026-W52",
        approvedTopics: topics,
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });

      assert.ok(res.candidates.length >= 3 && res.candidates.length <= 5);
      const metrics = res.candidates.map((c) => c.metric);
      assert.ok(metrics.some((m) => m.includes("topic-approved-1")));
      assert.equal(metrics.some((m) => m.includes("topic-proposed-skip")), false);
      assert.equal(metrics.some((m) => m.includes("topic-rejected-skip")), false);
      assert.ok(res.candidates.some((c) => c.source_kind === "unusual_change"));
      assert.ok(res.candidates.every((c) => c.historical_base_rate === null));
      assert.ok(res.candidates.every((c) => c.data_origin === "inference_hypothesis"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D3-06.2: vagueness and citation validator auto-rejects hedges, generic rules, seed, and generated citations", () => {
    const bounds = getIsoUtcWeekBounds("2026-W52");
    const validBase = {
      statement: "In 2026-W52, eligible_event_count will be >= 14 across complete core sources.",
      source_kind: "category" as const,
      metric: "eligible_event_count",
      comparator: ">=" as const,
      threshold: 14,
      target_window: {
        iso_week: bounds.iso_week,
        window_start: bounds.week_start,
        window_end: bounds.week_end,
        deadline: bounds.cutoff_at,
      },
      evidence_source: "internal_snapshot" as const,
      resolution_rule: "Evaluate eligible_event_count in frozen snapshot 2026-W52 against >= 14.",
      cited_signal_ids: ["sig-real-1"],
      historical_base_rate: 0.5,
      data_origin: "inference_hypothesis" as const,
    };
    const knownMeta = new Map<string, { data_origin?: string; oasios_generated?: boolean }>([
      ["sig-real-1", { data_origin: "verified_external" }],
      ["sig-seed", { data_origin: "illustrative_seed" }],
      ["sig-gen", { data_origin: "verified_external", oasios_generated: true }],
    ]);

    assert.equal(
      validateHypothesisCandidate(validBase, { knownSignalMeta: knownMeta, recordedAt: "2026-12-15T01:00:00.000Z" }).valid,
      true
    );

    const vague = validateHypothesisCandidate(
      { ...validBase, statement: "AI safety may significantly increase next week across various labs." },
      { knownSignalMeta: knownMeta }
    );
    assert.equal(vague.valid, false);
    assert.ok(vague.reason_codes.includes("vague"));

    const shortRule = validateHypothesisCandidate(
      { ...validBase, resolution_rule: "Check later." },
      { knownSignalMeta: knownMeta }
    );
    assert.equal(shortRule.valid, false);
    assert.ok(shortRule.reason_codes.includes("vague"));

    const seedCite = validateHypothesisCandidate(
      { ...validBase, cited_signal_ids: ["sig-seed"] },
      { knownSignalMeta: knownMeta }
    );
    assert.equal(seedCite.valid, false);
    assert.ok(seedCite.reason_codes.includes("invalid_citation"));

    const genCite = validateHypothesisCandidate(
      { ...validBase, cited_signal_ids: ["sig-gen"] },
      { knownSignalMeta: knownMeta }
    );
    assert.equal(genCite.valid, false);
    assert.ok(genCite.reason_codes.includes("invalid_citation"));
  });

  it("D3-06.3: rejects exact metric/week/comparator/threshold duplicates and near-duplicate Unicode statements (Jaccard >= 0.80)", () => {
    const bounds = getIsoUtcWeekBounds("2026-W52");
    const existing: HypothesisRecord[] = [
      {
        hypothesis_id: "hyp-1",
        parent_hypothesis_id: null,
        edit_reason: null,
        edited_by: null,
        changed_fields: [],
        status: "approved",
        statement: "In 2026-W52, safety evaluations for autonomous agents will reach at least 12 events.",
        source_kind: "category",
        metric: "category_count:safety",
        comparator: ">=",
        threshold: 12,
        target_window: {
          iso_week: bounds.iso_week,
          window_start: bounds.week_start,
          window_end: bounds.week_end,
          deadline: bounds.cutoff_at,
        },
        evidence_source: "internal_snapshot",
        resolution_rule: "Read by_category.safety from frozen snapshot 2026-W52 and compare >= 12.",
        cited_signal_ids: ["sig-1"],
        historical_base_rate: null,
        baseline_forecast_ref: null,
        data_origin: "inference_hypothesis",
        auto_reject_reasons: [],
        review_reason: null,
        reviewed_by: "analyst-1",
        reviewed_at: "2026-12-15T02:00:00.000Z",
        proposed_at: "2026-12-15T01:00:00.000Z",
        resolution: null,
        disputed: false,
        dispute_reason: null,
        disputed_by: null,
        disputed_at: null,
      },
    ];

    const exactDup = validateHypothesisCandidate(
      {
        statement: "Different wording completely with count threshold twelve.",
        source_kind: "category",
        metric: "category_count:safety",
        comparator: ">=",
        threshold: 12,
        target_window: existing[0].target_window,
        evidence_source: "internal_snapshot",
        resolution_rule: "Read by_category.safety from frozen snapshot 2026-W52 and compare >= 12.",
        cited_signal_ids: ["sig-1"],
        historical_base_rate: null,
        data_origin: "inference_hypothesis",
      },
      { existingHypotheses: existing }
    );
    assert.equal(exactDup.valid, false);
    assert.ok(exactDup.reason_codes.includes("duplicate"));

    const nearDup = validateHypothesisCandidate(
      {
        statement: "In 2026-W52, safety evaluations for autonomous agents will reach at least 15 events.",
        source_kind: "category",
        metric: "category_count:safety",
        comparator: ">=",
        threshold: 15,
        target_window: existing[0].target_window,
        evidence_source: "internal_snapshot",
        resolution_rule: "Read by_category.safety from frozen snapshot 2026-W52 and compare >= 15.",
        cited_signal_ids: ["sig-1"],
        historical_base_rate: null,
        data_origin: "inference_hypothesis",
      },
      { existingHypotheses: existing }
    );
    assert.equal(nearDup.valid, false);
    assert.ok(nearDup.reason_codes.includes("duplicate"));
  });

  it("D3-06.4: immutable edits create linked child records with parent_hypothesis_id and changed_fields[] without mutating parent", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const current = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 15, byCategory: { agents: 7, safety: 5 } });
      const gen = generateWeeklyHypotheses({
        ledgerPath,
        snapshot: current,
        priorSnapshots: [],
        targetWeek: "2026-W52",
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const parent = gen.candidates[0];
      const originalStatement = parent.statement;

      const edited = editHypothesis({
        ledgerPath,
        parentHypothesisId: parent.hypothesis_id,
        patch: { threshold: 20, statement: `${parent.statement} Adjusted threshold 20.` },
        editReason: "Tighten threshold to match quarterly baseline.",
        editedBy: "analyst-1",
        editedAt: new Date("2026-12-15T02:00:00.000Z"),
      });

      assert.equal(edited.parent_hypothesis_id, parent.hypothesis_id);
      assert.equal(edited.status, "edited");
      assert.deepEqual(edited.changed_fields.sort(), ["statement", "threshold"]);

      const ledger = readHypothesisLedger(ledgerPath);
      const reloadedParent = ledger.hypotheses.find((h) => h.hypothesis_id === parent.hypothesis_id)!;
      assert.equal(reloadedParent.statement, originalStatement);
      assert.equal(reloadedParent.threshold, parent.threshold);
      assert.equal(verifyHypothesisLedger(ledgerPath).valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D3-06.5: enforces pre-window approval gate and sweeps overdue candidates to expired", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const current = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 14, byCategory: { agents: 6, safety: 5 } });
      const gen = generateWeeklyHypotheses({
        ledgerPath,
        snapshot: current,
        priorSnapshots: [],
        targetWeek: "2026-W52", // starts 2026-12-21T00:00:00.000Z
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const [h1, h2, h3] = gen.candidates;

      const approved = approveHypothesis({
        ledgerPath,
        hypothesisId: h1.hypothesis_id,
        approvedBy: "analyst-1",
        approvedAt: new Date("2026-12-20T23:59:59.999Z"),
        reason: "Testable before window open.",
      });
      assert.equal(approved.status, "approved");

      const before = fs.readFileSync(ledgerPath);
      // Approval failure leaves the candidate pending for the expiry sweep.
      assert.throws(() =>
        approveHypothesis({
          ledgerPath,
          hypothesisId: h2.hypothesis_id,
          approvedBy: "analyst-1",
          approvedAt: new Date("2026-12-21T00:00:00.000Z"),
        })
      );

      assert.throws(() =>
        approveHypothesis({
          ledgerPath,
          hypothesisId: h3.hypothesis_id,
          approvedBy: "analyst-1",
          approvedAt: new Date("2026-12-21T00:00:00.001Z"),
        }),
        /window_start/
      );
      const edit = {
        ledgerPath,
        parentHypothesisId: h2.hypothesis_id,
        editedBy: "analyst-1",
        editReason: "Move observation cutoff",
      };
      assert.throws(() => editHypothesis({
        ...edit,
        patch: {
          evidence_source: "external_primary_source",
          target_window: { ...h2.target_window, deadline: h2.target_window.window_end },
        },
        editedAt: new Date("2026-12-20T23:59:59.999Z"),
      }), /UTC boundaries/);
      assert.throws(() => editHypothesis({
        ...edit,
        patch: { threshold: 200 },
        editedAt: new Date("2026-12-21T00:00:00.000Z"),
      }), /window_start/);
      assert.deepEqual(fs.readFileSync(ledgerPath), before);

      // The expiry sweep handles both overdue candidates.
      const swept = expireOverdueHypotheses({
        ledgerPath,
        now: new Date("2026-12-21T00:01:00.000Z"),
      });
      assert.ok(swept.expired_ids.includes(h3.hypothesis_id));

      const after = readHypothesisLedger(ledgerPath);
      assert.equal(after.hypotheses.find((h) => h.hypothesis_id === h1.hypothesis_id)?.status, "approved");
      assert.equal(after.hypotheses.find((h) => h.hypothesis_id === h2.hypothesis_id)?.status, "expired");
      assert.equal(after.hypotheses.find((h) => h.hypothesis_id === h3.hypothesis_id)?.status, "expired");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D3-06.6: supports auto-resolution of internal snapshots, insufficient_data on incomplete weeks, manual external citation guard, and non-destructive dispute flags", (t) => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const current = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 15, byCategory: { agents: 6, safety: 5 } });
      const gen = generateWeeklyHypotheses({
        ledgerPath,
        snapshot: current,
        priorSnapshots: [],
        targetWeek: "2026-W52",
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const hCount = gen.candidates.find((c) => c.metric === "eligible_event_count")!;
      const hAgents = gen.candidates.find((c) => c.metric === "category_count:agents")!;

      approveHypothesis({ ledgerPath, hypothesisId: hCount.hypothesis_id, approvedBy: "a1", approvedAt: new Date("2026-12-16T00:00:00.000Z") });
      approveHypothesis({ ledgerPath, hypothesisId: hAgents.hypothesis_id, approvedBy: "a1", approvedAt: new Date("2026-12-16T00:00:00.000Z") });

      // Edit & approve external hypothesis chronologically before window opens
      const extChild = editHypothesis({
        ledgerPath,
        parentHypothesisId: gen.candidates[2].hypothesis_id,
        patch: {
          evidence_source: "external_primary_source",
          statement: "By 2026-W52, regulator publishes >= 1 formal safety guidance PDF.",
          resolution_rule: "Confirm official PDF published on agency portal before cutoff.",
        },
        editReason: "Convert to external primary-source check.",
        editedBy: "a1",
        editedAt: new Date("2026-12-16T01:00:00.000Z"),
      });
      approveHypothesis({ ledgerPath, hypothesisId: extChild.hypothesis_id, approvedBy: "a1", approvedAt: new Date("2026-12-16T02:00:00.000Z") });

      const before = fs.readFileSync(ledgerPath);
      const target = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 10, byCategory: {} });
      const internal = { ledgerPath, hypothesisId: hAgents.hypothesis_id };
      const atCutoff = new Date(target.cutoff_at);
      const beforeCutoff = new Date(atCutoff.getTime() - 1);
      assert.throws(() => resolveHypothesis({ ...internal, targetSnapshot: target, resolvedAt: beforeCutoff }), /unavailable/);
      assert.throws(() => resolveHypothesis({ ...internal, resolvedAt: atCutoff }), /requires targetSnapshot/);
      assert.throws(() => resolveHypothesis({ ...internal, targetSnapshot: current, resolvedAt: atCutoff }), /registered target window/);
      const shiftedBounds = { ...target, week_end: new Date(Date.parse(target.week_end) - 1).toISOString() };
      shiftedBounds.snapshot_sha256 = recomputeWeeklySnapshotSha256(shiftedBounds);
      assert.throws(() => resolveHypothesis({ ...internal, targetSnapshot: shiftedBounds, resolvedAt: atCutoff }), /registered target window/);
      const badHash = { ...target, eligible_event_count: 99 };
      assert.throws(() => resolveHypothesis({ ...internal, targetSnapshot: badHash, resolvedAt: atCutoff }), /hash mismatch/);
      const frozenLater = { ...target, frozen_at: new Date(atCutoff.getTime() + 1).toISOString() };
      frozenLater.snapshot_sha256 = recomputeWeeklySnapshotSha256(frozenLater);
      assert.throws(() => resolveHypothesis({ ...internal, targetSnapshot: frozenLater, resolvedAt: atCutoff }), /unavailable/);

      // Move the clock between the workflow decision and the locked write.
      t.mock.timers.enable({ apis: ["Date"], now: Date.parse(frozenLater.frozen_at) });
      try {
        assert.throws(() => resolveHypothesis({
          ...internal,
          get targetSnapshot() {
            t.mock.timers.setTime(atCutoff.getTime());
            return frozenLater;
          },
        }), /precedes the evidence freeze/);
        assert.deepEqual(fs.readFileSync(ledgerPath), before);
      } finally {
        t.mock.timers.reset();
      }

      const external = {
        ledgerPath,
        hypothesisId: extChild.hypothesis_id,
        observedExternal: "true" as const,
        evidenceRef: "https://example.gov/safety-guidance-2026.pdf",
        resolvedBy: "a1",
      };
      const atWindowEnd = new Date(target.week_end);
      assert.throws(() => resolveHypothesis({
        ...external,
        resolvedAt: new Date(atWindowEnd.getTime() - 1),
      }), /before/);
      assert.throws(() => resolveHypothesis({
        ...external,
        observedExternal: undefined,
        resolvedAt: atWindowEnd,
      }), /Invalid external resolution outcome/);
      assert.deepEqual(fs.readFileSync(ledgerPath), before);
      const externalAtEnd = resolveHypothesis({
        ...external,
        resolvedAt: atWindowEnd,
      });
      assert.equal(externalAtEnd.resolution?.outcome, "true");

      // Incomplete target week resolves at the cutoff with a missing observation.
      const incTarget = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 0, byCategory: {}, completeness: "incomplete" });
      const resInc = resolveHypothesis({
        ledgerPath,
        hypothesisId: hAgents.hypothesis_id,
        targetSnapshot: incTarget,
        resolvedAt: atCutoff,
      });
      assert.equal(resInc.resolution?.outcome, "insufficient_data");
      assert.equal(resInc.resolution?.observed_value, null);

      // Complete target week -> auto-resolved true/false
      const okTarget = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 50, byCategory: { agents: 20 } });
      const resOk = resolveHypothesis({
        ledgerPath,
        hypothesisId: hCount.hypothesis_id,
        targetSnapshot: okTarget,
        resolvedAt: new Date("2026-12-29T01:05:00.000Z"),
      });
      assert.ok(resOk.resolution?.outcome === "true" || resOk.resolution?.outcome === "false");
      assert.equal(resOk.resolution?.evidence_ref, okTarget.snapshot_sha256);

      // Dispute flag preserves original verdict
      const priorOutcome = resOk.resolution?.outcome;
      const disputed = disputeHypothesis({
        ledgerPath,
        hypothesisId: hCount.hypothesis_id,
        disputedBy: "reviewer-2",
        disputeReason: "One source outage occurred right before freeze.",
        disputedAt: new Date("2026-12-29T02:00:00.000Z"),
      });
      assert.equal(disputed.disputed, true);
      assert.equal(disputed.resolution?.outcome, priorOutcome);

      // External hypothesis citation guard
      assert.throws(() =>
        resolveHypothesis({
          ledgerPath,
          hypothesisId: extChild.hypothesis_id,
          observedExternal: "true",
          resolvedBy: "a1",
          evidenceRef: "",
          resolvedAt: new Date("2026-12-29T03:00:00.000Z"),
        })
      );
      assert.equal(verifyHypothesisLedger(ledgerPath).valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects generation before evidence is available or once the target opens", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const snapshot = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 10, byCategory: { agents: 8 } });
      const config = { ledgerPath, snapshot, targetWeek: "2026-W52", priorSnapshots: [] };
      assert.throws(() => generateWeeklyHypotheses({
        ...config, recordedAt: new Date(Date.parse(snapshot.frozen_at) - 1),
      }), /unavailable/);
      assert.throws(() => generateWeeklyHypotheses({
        ...config, recordedAt: new Date("2026-12-21T00:00:00.000Z"),
      }), /window_start/);
      const prior = makeSnapshot({ isoWeek: "2026-W49", eligibleEventCount: 10, byCategory: { agents: 8 } });
      prior.frozen_at = "2026-12-15T01:00:00.001Z";
      prior.snapshot_sha256 = recomputeWeeklySnapshotSha256(prior);
      assert.throws(() => generateWeeklyHypotheses({
        ...config, priorSnapshots: [prior], recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      }), /unavailable/);
      assert.equal(fs.existsSync(ledgerPath), false);

      const futureTopic = makeTopic("future-topic", "approved");
      futureTopic.reviewed_at = new Date(Date.parse(snapshot.frozen_at) + 1).toISOString();
      const result = generateWeeklyHypotheses({
        ...config, recordedAt: new Date(snapshot.frozen_at), approvedTopics: [futureTopic],
      });
      assert.ok(result.candidates.length > 0);
      assert.ok(result.candidates.every((candidate) => candidate.source_kind !== "approved_topic"));
      assert.equal(verifyHypothesisLedger(ledgerPath).valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the whole generation batch off the ledger if the write clock crosses the cutoff or retreats", (t) => {
    const { dir, ledgerPath } = makeTempLedger();
    const snapshot = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 10, byCategory: { agents: 8 } });
    const targetWeek = "2026-W52";
    const windowStart = Date.parse(getIsoUtcWeekBounds(targetWeek).week_start);
    const plannedAt = windowStart - 1;
    t.mock.timers.enable({ apis: ["Date"], now: plannedAt });
    try {
      const metadata = { data_origin: "verified_external" };
      const knownSignalMeta = new Map(snapshot.included_signal_ids.map((id) => [id, metadata]));
      for (const [writeTime, error] of [
        [windowStart, /window_start/],
        [plannedAt - 1, /clock moved backwards/],
      ] as const) {
        t.mock.timers.setTime(plannedAt);
        const lookup = t.mock.method(knownSignalMeta, "get", () => {
          t.mock.timers.setTime(writeTime);
          return metadata;
        });
        assert.throws(() => generateWeeklyHypotheses({
          ledgerPath, snapshot, targetWeek, priorSnapshots: [], knownSignalMeta,
        }), error);
        lookup.mock.restore();
        assert.equal(fs.existsSync(ledgerPath), false);
      }
    } finally {
      t.mock.timers.reset();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects caller timestamps at the CLI without appending an event", async (t) => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const snapshot = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 10, byCategory: {} });
      const seed = generateWeeklyHypotheses({
        ledgerPath, snapshot, targetWeek: "2026-W52", priorSnapshots: [],
        recordedAt: new Date(snapshot.frozen_at),
      });
      const id = seed.candidates[0].hypothesis_id;
      const before = fs.readFileSync(ledgerPath);
      const originalArgv = process.argv;
      const originalExitCode = process.exitCode;
      const errorLog = t.mock.method(console, "error", () => {});
      const attempts = [
        ["generate", [], "--recorded-at"],
        ["review", ["--id", id, "--decision", "approve"], "--at"],
        ["expire", [], "--now"],
        ["resolve", ["--id", id], "--at"],
      ] as const;
      try {
        for (const [index, [command, flags, clock]] of attempts.entries()) {
          process.argv = [
            process.execPath, "scripts/dvl-hypotheses.ts",
            command, "--ledger", ledgerPath, ...flags,
            ...(index % 2 === 0
              ? [clock, "2026-12-15T01:00:00.000Z"]
              : [`${clock}=2026-12-15T01:00:00.000Z`]),
          ];
          const firstNewCall = errorLog.mock.callCount();
          await import(`../../scripts/dvl-hypotheses.ts?timestamp-test=${index}`);
          assert.equal(process.exitCode, 1);
          assert.ok(errorLog.mock.calls.slice(firstNewCall).some(
            (call) => String(call.arguments[0]).includes("writes use the process clock")
          ));
          assert.deepEqual(fs.readFileSync(ledgerPath), before);
          process.exitCode = originalExitCode;
        }
      } finally {
        process.argv = originalArgv;
        process.exitCode = originalExitCode;
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads historical approvals and early external resolutions without applying new write rules during replay", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const snapshot = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 10, byCategory: {} });
      generateWeeklyHypotheses({
        ledgerPath, snapshot, targetWeek: "2026-W52", priorSnapshots: [],
        recordedAt: new Date(snapshot.frozen_at),
      });
      const { sha256: originalHash, ...legacyProposal } = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
      assert.ok(originalHash);
      const payload = legacyProposal.payload;
      payload.evidence_source = "external_primary_source";
      payload.target_window.deadline = payload.target_window.window_end;
      const proposal = { ...legacyProposal, sha256: sha256(canonicalJson(legacyProposal)) };
      const approvalBody = {
        ...legacyProposal,
        previous_sha256: proposal.sha256,
        action: "approve",
        payload: { hypothesis_id: payload.hypothesis_id, reviewed_by: "historical-reviewer" },
      };
      const approval = { ...approvalBody, sha256: sha256(canonicalJson(approvalBody)) };
      const historical = [proposal, approval].map(canonicalJson).join("\n") + "\n";
      fs.writeFileSync(ledgerPath, historical);
      assert.equal(readHypothesisLedger(ledgerPath).hypotheses[0].status, "approved");
      assert.throws(() => resolveHypothesis({
        ledgerPath,
        hypothesisId: payload.hypothesis_id,
        observedExternal: "true",
        evidenceRef: "historical-record",
        resolvedBy: "historical-reviewer",
        resolvedAt: new Date("2026-12-29T00:00:00.000Z"),
      }), /UTC boundaries/);
      assert.equal(fs.readFileSync(ledgerPath, "utf8"), historical);

      const resolutionBody = {
        ...legacyProposal,
        previous_sha256: approval.sha256,
        action: "resolve",
        payload: {
          hypothesis_id: payload.hypothesis_id,
          outcome: "true",
          evidence_ref: "historical-record",
          resolved_by: "historical-reviewer",
        },
      };
      const resolution = { ...resolutionBody, sha256: sha256(canonicalJson(resolutionBody)) };
      fs.appendFileSync(ledgerPath, canonicalJson(resolution) + "\n");
      assert.equal(verifyHypothesisLedger(ledgerPath).valid, true);
      assert.equal(readHypothesisLedger(ledgerPath).hypotheses[0].resolution?.outcome, "true");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D3-06.7: 8-week trial report returns null on empty denominators and exact approval/edit/disputed rates plus baseline comparison", () => {
    const { dir, ledgerPath } = makeTempLedger();
    try {
      const empty = generateEightWeekTrialReport({ ledgerPath });
      assert.equal(empty.candidates_generated, 0);
      assert.equal(empty.approval_rate, null);
      assert.equal(empty.edit_rate, null);
      assert.equal(empty.disputed_rate, null);
      assert.equal(empty.accuracy_vs_baselines.calibration_status, "insufficient_resolved_forecasts");

      const current = makeSnapshot({ isoWeek: "2026-W50", eligibleEventCount: 15, byCategory: { agents: 6, safety: 5 } });
      const gen = generateWeeklyHypotheses({
        ledgerPath,
        snapshot: current,
        priorSnapshots: [],
        targetWeek: "2026-W52",
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const edited = editHypothesis({
        ledgerPath,
        parentHypothesisId: gen.candidates[0].hypothesis_id,
        patch: { threshold: 10 },
        editReason: "Align with expected winter volume.",
        editedBy: "a1",
        editedAt: new Date("2026-12-15T02:00:00.000Z"),
      });
      approveHypothesis({ ledgerPath, hypothesisId: edited.hypothesis_id, approvedBy: "a1", approvedAt: new Date("2026-12-15T03:00:00.000Z") });
      const okTarget = makeSnapshot({ isoWeek: "2026-W52", eligibleEventCount: 14, byCategory: { agents: 7, safety: 6 } });
      resolveHypothesis({
        ledgerPath,
        hypothesisId: edited.hypothesis_id,
        targetSnapshot: okTarget,
        resolvedAt: new Date("2026-12-29T01:00:00.000Z"),
      });
      disputeHypothesis({
        ledgerPath,
        hypothesisId: edited.hypothesis_id,
        disputedBy: "r2",
        disputeReason: "Edge timing check.",
        disputedAt: new Date("2026-12-29T02:00:00.000Z"),
      });

      const report = generateEightWeekTrialReport({ ledgerPath });
      assert.equal(report.approved_count, 1);
      assert.equal(report.edit_rate, 1);
      assert.equal(report.mean_changed_fields_per_edit, 1);
      assert.equal(report.disputed_rate, 1);
      assert.equal(report.accuracy_vs_baselines.calibration_status, "insufficient_resolved_forecasts");
      assert.equal(report.accuracy_vs_baselines.evaluated_count, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
