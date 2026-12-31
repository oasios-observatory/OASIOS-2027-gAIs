import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import {
  classifyEvidenceRecordEligibility,
  classifyWeeklyEvidence,
} from "../dvlEvidenceEligibility.ts";
import { analyzeDvlTrends } from "../dvlTrends.ts";
import { computeLeaveOneSourceOutSensitivity } from "../dvlTrendSensitivity.ts";
import {
  checkSignalCitationEligibility,
  validateHypothesisCandidate,
} from "../hypothesisValidator.ts";
import { ILLUSTRATIVE_SEED_SIGNAL_URLS } from "../illustrativeSeedSignals.ts";
import { loadSourcePanel } from "../sourcePanel.ts";
import { filterEventsForTopicDiscovery, type TopicCandidateInput } from "../topicNoiseFilter.ts";
import type { SignalRecord } from "../types.ts";
import { getIsoUtcWeekBounds, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

const SEED_URL = [...ILLUSTRATIVE_SEED_SIGNAL_URLS][0];

function makeBaseSignal(overrides: Partial<SignalRecord> = {}): SignalRecord {
  const base = {
    id: "sig-elig-1",
    title: "Independent evaluation of containerized multi-step agent execution sandboxes",
    description:
      "Auditors released reproducible isolation measurements comparing seccomp and gVisor boundaries across long-horizon tasks.",
    content: "Full technical observation from a verified primary feed.",
    source_name: "openai.com",
    source_url: "https://openai.com/index/sandbox-audit-fixture",
    publication_date: "2026-01-06T10:00:00.000Z",
    collection_date: "2026-01-06T11:00:00.000Z",
    created_at: "2026-01-06T11:00:00.000Z",
    classification: "safety",
    classifications: ["safety"],
    confidence_score: 0.8,
    relevance_score: 0.8,
    content_hash: "hash-sig-elig-1",
    signal_type: "research_paper",
    data_origin: "verified_external",
    domain_scores: { safety: 0.8 },
    corroborating_sources: [],
    canonical_identifiers: [],
    classification_revisions: [],
    original_classification: "safety",
    original_relevance_score: 0.8,
    reprocess_revision: 0,
    metadata: { feed_id: "openai_news", collection_method: "feed_connector" },
  };
  return { ...base, ...overrides } as unknown as SignalRecord;
}

function makeTopicCandidate(overrides: Partial<TopicCandidateInput> = {}): TopicCandidateInput {
  return {
    event_cluster_id: "evt-elig-1",
    title: "Independent evaluation of containerized multi-step agent execution sandboxes",
    description:
      "Auditors released reproducible isolation measurements comparing seccomp and gVisor boundaries across long-horizon tasks.",
    canonical_url: "https://openai.com/index/sandbox-audit-fixture",
    independent_root_domains: ["openai.com"],
    independent_source_count: 1,
    member_feed_ids: ["openai_news"],
    categories: ["safety"],
    data_origin: "verified_external",
    source_name: "openai.com",
    ...overrides,
  };
}

function makeComparableSnapshots(count: number, signalsPerWeek: SignalRecord[]): WeeklySnapshotV1[] {
  const snaps: WeeklySnapshotV1[] = [];
  for (let i = 0; i < count; i += 1) {
    const isoWeek = `2026-W${String(i + 2).padStart(2, "0")}`;
    const bounds = getIsoUtcWeekBounds(isoWeek);
    const body = {
      schema_version: "dvl-weekly-snapshot-v1" as const,
      iso_week: isoWeek,
      week_start: bounds.week_start,
      week_end: bounds.week_end,
      cutoff_at: bounds.cutoff_at,
      frozen_at: bounds.cutoff_at,
      panel_version: "dvl-panel-v1",
      panel_sha256: "a".repeat(64),
      classifier_version: "rule-multilabel-v2.1",
      dedup_version: "dvl-dedup-v1",
      rules_version: "dvl-week-rules-v3",
      completeness: "complete" as const,
      core_sources_total: 1,
      core_sources_succeeded: 1,
      core_success_ratio: 1,
      missing_sources: [],
      raw_eligible_signal_count: signalsPerWeek.length,
      eligible_event_count: signalsPerWeek.length,
      dedup_ratio: 1,
      excluded_seed_or_generated_count: 0,
      late_arrivals_count: 0,
      by_category: { safety: signalsPerWeek.length },
      by_source_status: { ok: 1, error: 0, skipped: 0 },
      included_signal_ids: signalsPerWeek.map((s) => s.id),
      clusters: signalsPerWeek.map((s) => ({
        event_cluster_id: `evt-${isoWeek}-${s.id}`,
        representative_signal_id: s.id,
        canonical_url: s.source_url,
        member_signal_ids: [s.id],
        independent_root_domains: ["openai.com"],
        independent_source_count: 1,
        excluded_digest_member_ids: [],
        earliest_publication_date: bounds.week_start,
      })),
    };
    const sha = crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
    snaps.push({ ...body, snapshot_sha256: sha });
  }
  return snaps;
}

describe("P0-08 — Cross-path evidence eligibility consistency", () => {
  it("applies identical eligibility decisions across D0, D2, and D3 for every ineligible class", () => {
    const { panel } = loadSourcePanel();
    const bounds = getIsoUtcWeekBounds("2026-W02");
    const window = {
      startMs: Date.parse(bounds.week_start),
      endMs: Date.parse(bounds.week_end),
      cutoffMs: Date.parse(bounds.cutoff_at),
      panelIds: new Set(panel.sources.map((s) => s.feed_id)),
    };

    const cases: Array<{
      name: string;
      expected: ReturnType<typeof classifyEvidenceRecordEligibility>;
      d2Reason: string;
      signal: SignalRecord;
      topic: TopicCandidateInput;
    }> = [
      {
        name: "seed URL with omitted data_origin",
        expected: "illustrative_seed",
        d2Reason: "illustrative_seed",
        signal: makeBaseSignal({ data_origin: undefined, source_url: SEED_URL }),
        topic: makeTopicCandidate({ data_origin: undefined, canonical_url: SEED_URL }),
      },
      {
        name: "generated via metadata.origin",
        expected: "generated",
        d2Reason: "oasios_generated",
        signal: makeBaseSignal({
          metadata: { feed_id: "openai_news", origin: "oasios_generated" },
        }),
        topic: makeTopicCandidate({ origin: "oasios_generated" }),
      },
      {
        name: "generated via data_origin=inference_hypothesis",
        expected: "generated",
        d2Reason: "oasios_generated",
        signal: makeBaseSignal({ data_origin: "inference_hypothesis" as SignalRecord["data_origin"] }),
        topic: makeTopicCandidate({ data_origin: "inference_hypothesis" }),
      },
      {
        name: "unverified non-external origin",
        expected: "unverified_origin",
        d2Reason: "unverified_origin",
        signal: makeBaseSignal({ data_origin: "synthetic" as SignalRecord["data_origin"] }),
        topic: makeTopicCandidate({ data_origin: "synthetic" }),
      },
      {
        name: "quarantined ontology status",
        expected: "quarantined",
        d2Reason: "quarantined",
        signal: makeBaseSignal({ ontology_status: "quarantined" }),
        topic: makeTopicCandidate({ ontology_status: "quarantined" }),
      },
      {
        name: "blocked source via review_status=rejected",
        expected: "blocked_source",
        d2Reason: "blocked_source",
        signal: makeBaseSignal({
          metadata: { feed_id: "openai_news", review_status: "rejected" },
        }),
        topic: makeTopicCandidate({ review_status: "rejected" }),
      },
      {
        name: "blocked source via source_review_status=quarantined",
        expected: "blocked_source",
        d2Reason: "blocked_source",
        signal: makeBaseSignal({
          metadata: { feed_id: "openai_news", source_review_status: "quarantined" },
        }),
        topic: makeTopicCandidate({ source_review_status: "quarantined" }),
      },
    ];

    // Baseline eligible record passes D0, D2, and D3
    const validSignal = makeBaseSignal();
    assert.equal(classifyWeeklyEvidence(validSignal, window), "eligible");
    assert.equal(filterEventsForTopicDiscovery([makeTopicCandidate()], panel).eligible.length, 1);
    assert.equal(
      checkSignalCitationEligibility(validSignal.id, {
        data_origin: validSignal.data_origin,
        source_url: validSignal.source_url,
        source_name: validSignal.source_name,
        feed_id: "openai_news",
        in_snapshot: true,
      }),
      null,
    );

    for (const c of cases) {
      assert.equal(classifyWeeklyEvidence(c.signal, window), c.expected, `D0 mismatch for ${c.name}`);

      const d2 = filterEventsForTopicDiscovery([c.topic], panel);
      assert.equal(d2.eligible.length, 0, `D2 unexpectedly kept ${c.name}`);
      assert.equal(d2.dropped[0]?.reason, c.d2Reason, `D2 reason mismatch for ${c.name}`);

      const meta = (c.signal.metadata ?? {}) as Record<string, unknown>;
      const d3Error = checkSignalCitationEligibility(c.signal.id, {
        data_origin: c.signal.data_origin,
        oasios_generated: meta.oasios_generated === true,
        origin: typeof meta.origin === "string" ? meta.origin : undefined,
        source_url: c.signal.source_url,
        source_name: c.signal.source_name,
        ontology_status: c.signal.ontology_status,
        review_status: typeof meta.review_status === "string" ? meta.review_status : undefined,
        source_review_status:
          typeof meta.source_review_status === "string" ? meta.source_review_status : undefined,
        feed_id: "openai_news",
        in_snapshot: true,
      });
      assert.ok(d3Error !== null, `D3 unexpectedly allowed ${c.name}`);
    }

    // D3 also rejects valid signals that are not part of the frozen trigger snapshot
    const targetBounds = getIsoUtcWeekBounds("2026-W52");
    const outOfSnap = validateHypothesisCandidate(
      {
        statement: "In 2026-W52, eligible_event_count will be >= 5 across complete core sources.",
        source_kind: "category",
        metric: "eligible_event_count",
        comparator: ">=",
        threshold: 5,
        target_window: {
          iso_week: targetBounds.iso_week,
          window_start: targetBounds.week_start,
          window_end: targetBounds.week_end,
          deadline: targetBounds.cutoff_at,
        },
        evidence_source: "internal_snapshot",
        resolution_rule: "Read eligible_event_count from frozen snapshot 2026-W52 and compare >= 5.",
        cited_signal_ids: ["sig-outside"],
        historical_base_rate: null,
        data_origin: "inference_hypothesis",
      },
      {
        knownSignalMeta: new Map([
          ["sig-outside", { data_origin: "verified_external", in_snapshot: false }],
        ]),
      },
    );
    assert.equal(outOfSnap.valid, false);
    assert.ok(outOfSnap.reason_codes.includes("invalid_citation"));
  });

  it("excludes quarantined, generated, and non-verified signals from D4 trend sensitivity enrichment", () => {
    const clean = makeBaseSignal({ id: "sig-clean" });
    const quarantined = makeBaseSignal({
      id: "sig-quar",
      ontology_status: "quarantined",
      source_name: "evil.example",
      source_url: "https://evil.example/post",
      metadata: { feed_id: "evil_feed" },
    });
    const generated = makeBaseSignal({
      id: "sig-gen",
      metadata: { feed_id: "gen_feed", origin: "oasios_generated" },
    });
    const unverified = makeBaseSignal({
      id: "sig-unver",
      data_origin: "synthetic" as SignalRecord["data_origin"],
      source_name: "synth.example",
      source_url: "https://synth.example/post",
      metadata: { feed_id: "synth_feed" },
    });

    const snapshots = makeComparableSnapshots(12, [clean, quarantined, generated, unverified]);
    const signals = [clean, quarantined, generated, unverified];

    const loso = computeLeaveOneSourceOutSensitivity({
      comparableSnapshots: snapshots,
      signals,
      domain: "safety",
    });
    assert.equal(loso.sources_evaluated, 1);
    assert.deepEqual(
      loso.per_source.map((s) => s.source_key),
      ["openai.com"],
    );

    const report = analyzeDvlTrends({ snapshots, signals, metric: "eligible_event_count" });
    assert.equal(report.status, "ok");
    assert.equal(report.sensitivity?.sources_evaluated, 1);
    assert.deepEqual(
      report.sensitivity?.per_source.map((s) => s.source_key),
      ["openai.com"],
    );
  });
});
