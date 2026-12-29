import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadSourcePanel } from "../sourcePanel.ts";
import { filterEventsForTopicDiscovery } from "../topicNoiseFilter.ts";
import {
  clusterEventsForTopics,
  l2Normalize,
  type Embedder,
  type TopicCandidateInput,
} from "../topicClustering.ts";
import { nameTopicCluster } from "../topicNamer.ts";
import {
  readTopicPoolLedger,
  verifyTopicPoolLedger,
} from "../topicPoolStore.ts";
import {
  generateEightWeekReviewReport,
  matchEventsToApprovedTopics,
  proposeWeeklyTopics,
  reviewTopic,
} from "../topicReview.ts";
import { getIsoUtcWeekBounds, type WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function sha256(seed: string): string {
  return crypto.createHash("sha256").update(seed).digest("hex");
}

function makeTempPool(): { dir: string; poolPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-d2-"));
  return { dir, poolPath: path.join(dir, "topic-pool.jsonl") };
}

function makeStubEmbedder(
  vectorMap: Record<string, number[]>,
  modelId = "stub-bge-m3-v1"
): Embedder {
  const fallback = l2Normalize([0, 0, 0, 1]);
  return {
    model_id: modelId,
    async embed(texts: string[]): Promise<number[][]> {
      return texts.map((text) => {
        for (const [key, vec] of Object.entries(vectorMap)) {
          if (text.includes(key)) return l2Normalize(vec);
        }
        return fallback;
      });
    },
  };
}

function makeEvent(overrides: Partial<TopicCandidateInput> & { event_cluster_id: string }): TopicCandidateInput {
  return {
    title: "Long-horizon agent sandboxing evaluations revealed multi-step tool containment gaps",
    description:
      "Independent technical evaluators documented repeated tool-permission boundary crossings during autonomous multi-step execution benchmarks.",
    canonical_url: `https://example.org/${overrides.event_cluster_id}`,
    independent_root_domains: ["openai.com"],
    independent_source_count: 1,
    member_feed_ids: ["openai_news"],
    categories: ["unclassified"],
    data_origin: "verified_external",
    ...overrides,
  };
}

function makeSnapshot(isoWeek: string, events: TopicCandidateInput[]): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(isoWeek);
  return {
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
    completeness: "complete",
    core_sources_total: 12,
    core_sources_succeeded: 12,
    core_success_ratio: 1,
    missing_sources: [],
    raw_eligible_signal_count: events.length,
    eligible_event_count: events.length,
    dedup_ratio: events.length > 0 ? 1 : null,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: {},
    by_source_status: { ok: 12, error: 0, skipped: 0 },
    included_signal_ids: events.map((e) => e.event_cluster_id),
    clusters: events.map((e) => ({
      event_cluster_id: e.event_cluster_id,
      representative_signal_id: e.event_cluster_id,
      canonical_url: e.canonical_url ?? null,
      member_signal_ids: [e.event_cluster_id],
      independent_root_domains: e.independent_root_domains,
      independent_source_count: e.independent_source_count,
      excluded_digest_member_ids: [],
      earliest_publication_date: bounds.week_start,
    })),
    snapshot_sha256: sha256(`snap-${isoWeek}-${events.length}`),
  };
}

describe("Sprint 4 — DVL Milestone D2 (Topic Pool from Weak Signals)", () => {
  it("D2-06.1: noise filter drops short stubs, seed, generated, paywall boilerplate, and digest-only clusters with exact counts", () => {
    const { panel } = loadSourcePanel();
    const events: TopicCandidateInput[] = [
      makeEvent({
        event_cluster_id: "evt-ok-1",
      }),
      makeEvent({
        event_cluster_id: "evt-short",
        title: "AI update",
        description: "Short stub only.",
      }),
      makeEvent({
        event_cluster_id: "evt-seed",
        data_origin: "illustrative_seed",
      }),
      makeEvent({
        event_cluster_id: "evt-gen",
        oasios_generated: true,
      }),
      makeEvent({
        event_cluster_id: "evt-digest-only",
        independent_root_domains: [],
        independent_source_count: 0,
        member_feed_ids: ["import_ai", "hn_ai_signals", "huggingface_papers"],
      }),
      makeEvent({
        event_cluster_id: "evt-paywall",
        description: "Subscribe to continue reading this article on our website. Please log in to view the full story today.",
      }),
    ];

    const filtered = filterEventsForTopicDiscovery(events, panel);
    assert.deepEqual(
      filtered.eligible.map((e) => e.event_cluster_id),
      ["evt-ok-1"]
    );
    assert.equal(filtered.summary.total_input, 6);
    assert.equal(filtered.summary.eligible_count, 1);
    assert.equal(filtered.summary.dropped_count, 5);
    assert.equal(filtered.summary.by_reason.too_short, 1);
    assert.equal(filtered.summary.by_reason.illustrative_seed, 1);
    assert.equal(filtered.summary.by_reason.oasios_generated, 1);
    assert.equal(filtered.summary.by_reason.digest_only, 1);
    assert.equal(filtered.summary.by_reason.boilerplate_stub, 1);
  });

  it("D2-06.2: enforces provisional independent-source gate (3 events + >=2 non-digest root domains, including unclassified weak signals)", async () => {
    const { panel } = loadSourcePanel();
    const embedder = makeStubEmbedder({
      "SAME_DOMAIN": [1, 0, 0, 0],
      "DIGEST_MIX": [0, 1, 0, 0],
      "VALID_TOPIC": [0, 0, 1, 0],
    });

    const events: TopicCandidateInput[] = [
      // 3 events from 1 root domain -> rejected
      makeEvent({ event_cluster_id: "sd-1", title: "SAME_DOMAIN report alpha about grid telemetry resilience and battery dispatch controls", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"] }),
      makeEvent({ event_cluster_id: "sd-2", title: "SAME_DOMAIN report beta about grid telemetry resilience and battery dispatch controls", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"] }),
      makeEvent({ event_cluster_id: "sd-3", title: "SAME_DOMAIN report gamma about grid telemetry resilience and battery dispatch controls", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"] }),

      // 3 events: 2 digests + 1 primary -> rejected (<2 independent primary domains)
      makeEvent({ event_cluster_id: "dm-1", title: "DIGEST_MIX weekly summary on robotics actuator torque efficiency breakthroughs", independent_root_domains: ["importai.substack.com"], independent_source_count: 0, member_feed_ids: ["import_ai"] }),
      makeEvent({ event_cluster_id: "dm-2", title: "DIGEST_MIX discussion thread on robotics actuator torque efficiency breakthroughs", independent_root_domains: ["hn.algolia.com"], independent_source_count: 0, member_feed_ids: ["hn_ai_signals"] }),
      makeEvent({ event_cluster_id: "dm-3", title: "DIGEST_MIX primary note on robotics actuator torque efficiency breakthroughs", independent_root_domains: ["openai.com"], independent_source_count: 1, member_feed_ids: ["openai_news"] }),

      // 3 events from 2 distinct primary root domains (including unclassified weak signals) -> proposed
      makeEvent({ event_cluster_id: "vt-1", title: "VALID_TOPIC sovereign compute water-cooling regulations across northern data hubs", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"], categories: ["unclassified"] }),
      makeEvent({ event_cluster_id: "vt-2", title: "VALID_TOPIC sovereign compute water-cooling standards across northern data hubs", independent_root_domains: ["deepmind.google"], member_feed_ids: ["deepmind_blog"], categories: ["unclassified"] }),
      makeEvent({ event_cluster_id: "vt-3", title: "VALID_TOPIC sovereign compute water-cooling audits across northern data hubs", independent_root_domains: ["arxiv.org"], member_feed_ids: ["arxiv_cs_ai"], categories: ["infrastructure"] }),
    ];

    const res = await clusterEventsForTopics({
      events,
      panel,
      embedder,
      cosineThreshold: 0.78,
    });

    assert.equal(res.gate_status, "provisional");
    assert.equal(res.candidates.length, 1);
    assert.equal(res.rejected_clusters.length, 2);
    assert.deepEqual(res.candidates[0].member_event_ids, ["vt-1", "vt-2", "vt-3"]);
    assert.equal(res.candidates[0].distinct_independent_root_domains, 3);
    assert.equal(Number(res.candidates[0].unclassified_member_share.toFixed(4)), Number((2 / 3).toFixed(4)));
  });

  it("D2-06.3: rejects fabricated LLM citations and falls back to clearly tagged deterministic_keyword_fallback when offline", async () => {
    const cluster = {
      cluster_id: "cand-1",
      member_event_ids: ["evt-1", "evt-2", "evt-3"],
      members: [
        makeEvent({ event_cluster_id: "evt-1", title: "Geothermal compute cooling agreements expand across Nordic research clusters" }),
        makeEvent({ event_cluster_id: "evt-2", title: "Nordic data centers sign geothermal cooling contracts for compute clusters" }),
        makeEvent({ event_cluster_id: "evt-3", title: "Geothermal cooling infrastructure accelerates sovereign compute clusters" }),
      ],
    };

    const fabricatedRes = await nameTopicCluster(cluster, {
      llmGenerate: async () =>
        JSON.stringify({
          name: "Nordic Geothermal Compute",
          description: "Clusters adopting geothermal cooling.",
          rationale: "Three independent sources.",
          cited_event_ids: ["evt-1", "evt-FABRICATED-999"],
        }),
    });
    assert.equal(fabricatedRes.origin, "generated_label");
    assert.equal(fabricatedRes.citation_guard_rejected, true);
    assert.deepEqual(fabricatedRes.rejected_cited_ids, ["evt-FABRICATED-999"]);
    assert.equal(fabricatedRes.naming_method, "deterministic_keyword_fallback");
    assert.ok(fabricatedRes.cited_event_ids.every((id) => cluster.member_event_ids.includes(id)));

    const offlineRes = await nameTopicCluster(cluster, {
      llmGenerate: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    assert.equal(offlineRes.origin, "generated_label");
    assert.equal(offlineRes.naming_method, "deterministic_keyword_fallback");
    assert.ok(offlineRes.cited_event_ids.length >= 1);
    assert.ok(offlineRes.cited_event_ids.every((id) => cluster.member_event_ids.includes(id)));
  });

  it("D2-06.4: retains rejected topics with decision_reason and flags near_rejected_topic_id on future similar clusters", async () => {
    const { dir, poolPath } = makeTempPool();
    try {
      const { panel } = loadSourcePanel();
      const embedder = makeStubEmbedder({
        "NOISE_TOPIC": [0.99, 0.1, 0, 0],
      });
      const eventsW50 = [
        makeEvent({ event_cluster_id: "w50-1", title: "NOISE_TOPIC promotional benchmark leaderboard teaser announced for Q1 launch", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"] }),
        makeEvent({ event_cluster_id: "w50-2", title: "NOISE_TOPIC promotional benchmark leaderboard preview published by partner lab", independent_root_domains: ["nvidia.com"], member_feed_ids: ["nvidia_blog"] }),
        makeEvent({ event_cluster_id: "w50-3", title: "NOISE_TOPIC promotional benchmark leaderboard blog teaser posted publicly", independent_root_domains: ["arxiv.org"], member_feed_ids: ["arxiv_cs_ai"] }),
      ];
      const snapW50 = makeSnapshot("2026-W50", eventsW50);

      const offlineLlm = async () => {
        throw new Error("offline");
      };
      const prop1 = await proposeWeeklyTopics({
        poolPath,
        snapshot: snapW50,
        events: eventsW50,
        panel,
        embedder,
        llmGenerate: offlineLlm,
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      assert.equal(prop1.proposed_count, 1);
      const topicId = prop1.topics[0].topic_id;

      reviewTopic({
        poolPath,
        topicId,
        decision: "reject",
        reason: "Marketing teaser cluster with no durable technical mechanism.",
        reviewedBy: "analyst-1",
        reviewedAt: new Date("2026-12-15T02:00:00.000Z"),
      });

      const ledgerAfterReject = readTopicPoolLedger(poolPath);
      const retained = ledgerAfterReject.topics.find((t) => t.topic_id === topicId);
      assert.ok(retained);
      assert.equal(retained.status, "rejected");
      assert.equal(retained.decision_reason, "Marketing teaser cluster with no durable technical mechanism.");

      const eventsW51 = [
        makeEvent({ event_cluster_id: "w51-1", title: "NOISE_TOPIC promotional benchmark leaderboard teaser updated for winter release", independent_root_domains: ["openai.com"], member_feed_ids: ["openai_news"] }),
        makeEvent({ event_cluster_id: "w51-2", title: "NOISE_TOPIC promotional benchmark leaderboard preview refreshed by consortium", independent_root_domains: ["nvidia.com"], member_feed_ids: ["nvidia_blog"] }),
        makeEvent({ event_cluster_id: "w51-3", title: "NOISE_TOPIC promotional benchmark leaderboard commentary added this week", independent_root_domains: ["arxiv.org"], member_feed_ids: ["arxiv_cs_ai"] }),
      ];
      const snapW51 = makeSnapshot("2026-W51", eventsW51);

      const prop2 = await proposeWeeklyTopics({
        poolPath,
        snapshot: snapW51,
        events: eventsW51,
        panel,
        embedder,
        llmGenerate: offlineLlm,
        recordedAt: new Date("2026-12-22T01:00:00.000Z"),
      });
      assert.equal(prop2.proposed_count, 1);
      assert.equal(prop2.topics[0].near_rejected_topic_id, topicId);
      assert.ok((prop2.topics[0].near_rejected_similarity ?? 0) >= 0.75);
      assert.equal(verifyTopicPoolLedger(poolPath).valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D2-06.5: freezes membership_rule on approval, matches reproducibly, and rejects mismatched embedding_model_id", async () => {
    const { dir, poolPath } = makeTempPool();
    try {
      const { panel } = loadSourcePanel();
      const embedder = makeStubEmbedder({
        "PHOTONIC": [1, 0, 0, 0],
        "UNRELATED": [0, 0, 1, 0],
      }, "bge-m3-test-v1");

      const eventsW50 = [
        makeEvent({ event_cluster_id: "ph-1", title: "PHOTONIC optical interconnect wafers enter pilot packaging lines at two fabs", independent_root_domains: ["nvidia.com"], member_feed_ids: ["nvidia_blog"], categories: ["unclassified"] }),
        makeEvent({ event_cluster_id: "ph-2", title: "PHOTONIC optical interconnect transceivers cut inference rack power draw", independent_root_domains: ["aws.amazon.com"], member_feed_ids: ["aws_ml_blog"], categories: ["infrastructure"] }),
        makeEvent({ event_cluster_id: "ph-3", title: "PHOTONIC optical interconnect routing benchmarks released by university lab", independent_root_domains: ["berkeley.edu"], member_feed_ids: ["bair_blog"], categories: ["unclassified"] }),
      ];
      const snapW50 = makeSnapshot("2026-W50", eventsW50);
      const prop = await proposeWeeklyTopics({
        poolPath,
        snapshot: snapW50,
        events: eventsW50,
        panel,
        embedder,
        llmGenerate: async () => {
          throw new Error("offline");
        },
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const topicId = prop.topics[0].topic_id;

      const approved = reviewTopic({
        poolPath,
        topicId,
        decision: "approve",
        reason: "Durable hardware architecture shift tracked by three independent sources.",
        reviewedBy: "analyst-1",
        cosineThreshold: 0.8,
        reviewedAt: new Date("2026-12-15T02:00:00.000Z"),
      });
      assert.ok(approved.membership_rule);
      assert.equal(approved.membership_rule.rule_version, `topic-${topicId}-v1`);
      assert.equal(approved.membership_rule.embedding_model_id, "bge-m3-test-v1");
      assert.equal(approved.membership_rule.cosine_threshold, 0.8);
      assert.match(approved.membership_rule.rule_sha256, /^[a-f0-9]{64}$/);

      const futureEvents = [
        makeEvent({ event_cluster_id: "fut-hit", title: "PHOTONIC co-packaged optics enter validation for regional inference clusters", independent_root_domains: ["microsoft.com"], categories: ["unclassified"] }),
        makeEvent({ event_cluster_id: "fut-miss", title: "UNRELATED agricultural sensor networks map seasonal soil moisture anomalies", independent_root_domains: ["arxiv.org"], categories: ["unclassified"] }),
      ];
      const snapW51 = makeSnapshot("2026-W51", futureEvents);

      const match1 = await matchEventsToApprovedTopics({
        poolPath,
        snapshot: snapW51,
        events: futureEvents,
        panel,
        embedder,
        recordMatch: false,
      });
      const match2 = await matchEventsToApprovedTopics({
        poolPath,
        snapshot: snapW51,
        events: futureEvents,
        panel,
        embedder,
        recordMatch: false,
      });
      assert.deepEqual(match1.matches, match2.matches);
      assert.equal(match1.matches.length, 1);
      assert.deepEqual(match1.matches[0].matched_event_ids, ["fut-hit"]);

      const wrongEmbedder = makeStubEmbedder({ "PHOTONIC": [1, 0, 0, 0] }, "different-model-v2");
      await assert.rejects(
        () =>
          matchEventsToApprovedTopics({
            poolPath,
            snapshot: snapW51,
            events: futureEvents,
            panel,
            embedder: wrongEmbedder,
            recordMatch: false,
          }),
        /model.*mismatch|embedding_model_id/i
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D2-06.6: maintains zero coupling to scenario parameter mutations and frozen v1 schemas", () => {
    const d2Files = [
      "server/topicPoolStore.ts",
      "server/topicNoiseFilter.ts",
      "server/topicClustering.ts",
      "server/topicNamer.ts",
      "server/topicReview.ts",
    ];
    const forbidden = [
      "parameter_schema.json",
      "scenario_schema.json",
      "parameterEngine",
      "scenarioEngine",
      "ParameterConfig",
    ];
    for (const rel of d2Files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      for (const token of forbidden) {
        assert.equal(
          content.includes(token),
          false,
          `Forbidden coupling token "${token}" found in ${rel}`
        );
      }
    }
  });

  it("D2-06.7: 8-week review reports survival counts and unclassified share (null, never 0, when no approved topics)", async () => {
    const { dir, poolPath } = makeTempPool();
    try {
      const emptyReport = generateEightWeekReviewReport(poolPath);
      assert.equal(emptyReport.approved_count, 0);
      assert.equal(emptyReport.mean_weeks_survived, null);
      assert.equal(emptyReport.unclassified_match_share, null);

      const { panel } = loadSourcePanel();
      const embedder = makeStubEmbedder({
        "MEMRISTOR": [0, 1, 0, 0],
      }, "bge-m3-test-v1");
      const eventsW50 = [
        makeEvent({ event_cluster_id: "m-1", title: "MEMRISTOR analog crossbar arrays reduce transformer matrix energy overhead", independent_root_domains: ["research.google"], member_feed_ids: ["google_research"], categories: ["unclassified"] }),
        makeEvent({ event_cluster_id: "m-2", title: "MEMRISTOR analog crossbar chips demonstrate drift mitigation under heat", independent_root_domains: ["microsoft.com"], member_feed_ids: ["microsoft_research"], categories: ["unclassified"] }),
        makeEvent({ event_cluster_id: "m-3", title: "MEMRISTOR analog crossbar manufacturing yields improve at pilot foundry", independent_root_domains: ["arxiv.org"], member_feed_ids: ["arxiv_cs_ai"], categories: ["infrastructure"] }),
      ];
      const prop = await proposeWeeklyTopics({
        poolPath,
        snapshot: makeSnapshot("2026-W50", eventsW50),
        events: eventsW50,
        panel,
        embedder,
        llmGenerate: async () => {
          throw new Error("offline");
        },
        recordedAt: new Date("2026-12-15T01:00:00.000Z"),
      });
      const topicId = prop.topics[0].topic_id;
      reviewTopic({
        poolPath,
        topicId,
        decision: "approve",
        reason: "Relevant emerging hardware topic.",
        reviewedBy: "analyst-1",
        cosineThreshold: 0.8,
        reviewedAt: new Date("2026-12-15T02:00:00.000Z"),
      });

      const eventsW51 = [
        makeEvent({ event_cluster_id: "m-w51-u", title: "MEMRISTOR crossbar prototype achieves lower inference drift across cycles", independent_root_domains: ["research.google"], member_feed_ids: ["google_research"], categories: ["unclassified"] }),
        makeEvent({ event_cluster_id: "m-w51-c", title: "MEMRISTOR crossbar prototype benchmarked for low-power edge inference", independent_root_domains: ["microsoft.com"], member_feed_ids: ["microsoft_research"], categories: ["infrastructure"] }),
      ];
      await matchEventsToApprovedTopics({
        poolPath,
        snapshot: makeSnapshot("2026-W51", eventsW51),
        events: eventsW51,
        panel,
        embedder,
        recordMatch: true,
        recordedAt: new Date("2026-12-22T01:00:00.000Z"),
      });

      const report = generateEightWeekReviewReport(poolPath);
      assert.equal(report.total_proposed, 1);
      assert.equal(report.approved_count, 1);
      assert.equal(report.topics[0].active_weeks_survived, 1);
      assert.equal(report.unclassified_match_share, 0.5);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
