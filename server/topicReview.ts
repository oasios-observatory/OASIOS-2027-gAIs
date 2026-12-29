import crypto from "node:crypto";
import type { ReviewReasonCode } from "./reviewQueue.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";
import {
  clusterEventsForTopics,
  cosineSimilarity,
  l2Normalize,
  PROVISIONAL_CLUSTER_COSINE_THRESHOLD,
  type Embedder,
  type RejectedTopicReference,
} from "./topicClustering.ts";
import { nameTopicCluster, type LlmGenerateFn } from "./topicNamer.ts";
import {
  filterEventsForTopicDiscovery,
  type NoiseFilterSummary,
  type TopicCandidateInput,
} from "./topicNoiseFilter.ts";
import {
  appendTopicPoolEvent,
  buildFrozenMembershipRule,
  readTopicPoolLedger,
  type ProjectedTopicRecord,
} from "./topicPoolStore.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export type TopicReviewDecision = "approve" | "merge" | "reject";

export interface TopicReviewQueueConvention {
  reason_codes: ReviewReasonCode[];
  requires_human_decision: true;
}

export const TOPIC_PROPOSAL_REVIEW_CONVENTION: TopicReviewQueueConvention = {
  reason_codes: ["unverified_source", "unverified_direction"],
  requires_human_decision: true,
};

function shortHash(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 10);
}

function isUnclassified(event: TopicCandidateInput): boolean {
  const cats = event.categories ?? [];
  if (cats.length === 0) return true;
  return cats.every((c) => !c || c.trim().toLowerCase() === "unclassified");
}

export interface ProposeWeeklyTopicsResult {
  iso_week: string;
  snapshot_sha256: string;
  gate_status: "provisional";
  noise_summary: NoiseFilterSummary;
  proposed_count: number;
  rejected_cluster_count: number;
  topics: ProjectedTopicRecord[];
}

export async function proposeWeeklyTopics(input: {
  poolPath: string;
  snapshot: WeeklySnapshotV1;
  events: TopicCandidateInput[];
  panel: SourcePanelV1;
  embedder: Embedder;
  cosineThreshold?: number;
  minEvents?: number;
  minIndependentDomains?: number;
  llmGenerate?: LlmGenerateFn;
  recordedAt?: Date;
}): Promise<ProposeWeeklyTopicsResult> {
  const filtered = filterEventsForTopicDiscovery(input.events, input.panel);

  const existing = readTopicPoolLedger(input.poolPath);
  const rejectedRefs: RejectedTopicReference[] = existing.topics
    .filter((t) => t.status === "rejected")
    .map((t) => ({
      topic_id: t.topic_id,
      embedding_model_id: t.embedding_model_id,
      vector_dim: t.vector_dim,
      centroid_vector: t.centroid_vector,
    }));

  const clustering = await clusterEventsForTopics({
    events: filtered.eligible,
    panel: input.panel,
    embedder: input.embedder,
    cosineThreshold: input.cosineThreshold,
    minEvents: input.minEvents,
    minIndependentDomains: input.minIndependentDomains,
    rejectedReferences: rejectedRefs,
  });

  const now = input.recordedAt ?? new Date();
  const proposedIds: string[] = [];

  for (const cand of clustering.candidates) {
    const named = await nameTopicCluster(
      {
        cluster_id: cand.cluster_id,
        member_event_ids: cand.member_event_ids,
        members: cand.members,
      },
      { llmGenerate: input.llmGenerate }
    );

    const topicId = `topic-${input.snapshot.iso_week}-${shortHash(
      `${input.snapshot.iso_week}:${cand.member_event_ids.join(",")}:${input.embedder.model_id}`
    )}`;

    appendTopicPoolEvent(
      input.poolPath,
      "propose",
      {
        topic_id: topicId,
        status: "proposed",
        iso_week: input.snapshot.iso_week,
        name: named.name,
        description: named.description,
        rationale: named.rationale,
        origin: named.origin,
        naming_method: named.naming_method,
        cited_event_ids: named.cited_event_ids,
        citation_guard_rejected: named.citation_guard_rejected,
        rejected_cited_ids: named.rejected_cited_ids,
        member_event_ids: cand.member_event_ids,
        distinct_independent_root_domains: cand.distinct_independent_root_domains,
        independent_root_domains: cand.independent_root_domains,
        unclassified_member_share: cand.unclassified_member_share,
        gate_status: "provisional",
        embedding_model_id: cand.embedding_model_id,
        vector_dim: cand.vector_dim,
        centroid_vector: cand.centroid_vector,
        source_snapshot_sha256: input.snapshot.snapshot_sha256,
        near_rejected_topic_id: cand.near_rejected_topic_id,
        near_rejected_similarity: cand.near_rejected_similarity,
      },
      now
    );
    proposedIds.push(topicId);
  }

  const after = readTopicPoolLedger(input.poolPath);
  const topics = proposedIds
    .map((id) => after.topics.find((t) => t.topic_id === id))
    .filter((t): t is ProjectedTopicRecord => t !== undefined);

  return {
    iso_week: input.snapshot.iso_week,
    snapshot_sha256: input.snapshot.snapshot_sha256,
    gate_status: "provisional",
    noise_summary: filtered.summary,
    proposed_count: topics.length,
    rejected_cluster_count: clustering.rejected_clusters.length,
    topics,
  };
}

export function reviewTopic(input: {
  poolPath: string;
  topicId: string;
  decision: TopicReviewDecision;
  reason: string;
  reviewedBy: string;
  mergedIntoTopicId?: string;
  cosineThreshold?: number;
  reviewedAt?: Date;
}): ProjectedTopicRecord {
  const ledger = readTopicPoolLedger(input.poolPath);
  const topic = ledger.topics.find((t) => t.topic_id === input.topicId);
  if (!topic) {
    throw new Error(`Topic "${input.topicId}" not found in pool ledger.`);
  }
  if (!input.reason.trim()) {
    throw new Error("Human review decision requires a non-empty reason.");
  }
  if (!input.reviewedBy.trim()) {
    throw new Error("Human review decision requires a non-empty reviewedBy identifier.");
  }

  const at = input.reviewedAt ?? new Date();
  const atIso = at.toISOString();

  if (input.decision === "approve") {
    const rule = buildFrozenMembershipRule({
      topicId: topic.topic_id,
      embeddingModelId: topic.embedding_model_id,
      vectorDim: topic.vector_dim,
      centroidVector: l2Normalize(topic.centroid_vector),
      cosineThreshold: input.cosineThreshold ?? PROVISIONAL_CLUSTER_COSINE_THRESHOLD,
      approvedMemberEventIds: topic.member_event_ids,
      sourceSnapshotSha256: topic.source_snapshot_sha256,
    });
    appendTopicPoolEvent(
      input.poolPath,
      "approve",
      {
        topic_id: topic.topic_id,
        status: "approved",
        decision_reason: input.reason.trim(),
        reviewed_by: input.reviewedBy.trim(),
        reviewed_at: atIso,
        membership_rule: rule,
      },
      at
    );
  } else if (input.decision === "merge") {
    if (!input.mergedIntoTopicId?.trim()) {
      throw new Error('Decision "merge" requires mergedIntoTopicId.');
    }
    appendTopicPoolEvent(
      input.poolPath,
      "merge",
      {
        topic_id: topic.topic_id,
        status: "merged",
        merged_into_topic_id: input.mergedIntoTopicId.trim(),
        decision_reason: input.reason.trim(),
        reviewed_by: input.reviewedBy.trim(),
        reviewed_at: atIso,
      },
      at
    );
  } else {
    appendTopicPoolEvent(
      input.poolPath,
      "reject",
      {
        topic_id: topic.topic_id,
        status: "rejected",
        decision_reason: input.reason.trim(),
        reviewed_by: input.reviewedBy.trim(),
        reviewed_at: atIso,
      },
      at
    );
  }

  const updated = readTopicPoolLedger(input.poolPath).topics.find(
    (t) => t.topic_id === input.topicId
  );
  if (!updated) throw new Error(`Failed to reload reviewed topic "${input.topicId}".`);
  return updated;
}

export interface TopicMatchItem {
  topic_id: string;
  rule_version: string;
  rule_sha256: string;
  embedding_model_id: string;
  cosine_threshold: number;
  matched_event_ids: string[];
  unclassified_matched_count: number;
  similarities: Array<{ event_cluster_id: string; similarity: number }>;
}

export interface TopicMatchResult {
  iso_week: string;
  snapshot_sha256: string;
  embedding_model_id: string;
  matches: TopicMatchItem[];
}

export async function matchEventsToApprovedTopics(input: {
  poolPath: string;
  snapshot: WeeklySnapshotV1;
  events: TopicCandidateInput[];
  panel: SourcePanelV1;
  embedder: Embedder;
  recordMatch?: boolean;
  recordedAt?: Date;
}): Promise<TopicMatchResult> {
  const ledger = readTopicPoolLedger(input.poolPath);
  const approved = ledger.topics
    .filter((t) => t.status === "approved" && t.membership_rule !== null)
    .sort((a, b) => a.topic_id.localeCompare(b.topic_id));

  if (approved.length === 0) {
    return {
      iso_week: input.snapshot.iso_week,
      snapshot_sha256: input.snapshot.snapshot_sha256,
      embedding_model_id: input.embedder.model_id,
      matches: [],
    };
  }

  // Hard cross-model guard: refuse to compare incompatible embedding spaces
  for (const topic of approved) {
    const rule = topic.membership_rule!;
    if (rule.embedding_model_id !== input.embedder.model_id) {
      throw new Error(
        `Embedding model mismatch for topic "${topic.topic_id}": frozen rule requires embedding_model_id "${rule.embedding_model_id}", got "${input.embedder.model_id}".`
      );
    }
  }

  const filtered = filterEventsForTopicDiscovery(input.events, input.panel);
  const sortedEvents = [...filtered.eligible].sort((a, b) =>
    a.event_cluster_id.localeCompare(b.event_cluster_id)
  );

  const vectors =
    sortedEvents.length > 0
      ? (await input.embedder.embed(sortedEvents.map((e) => `${e.title}\n${e.description}`.trim()))).map(
          l2Normalize
        )
      : [];

  const matches: TopicMatchItem[] = [];
  const shouldRecord = input.recordMatch ?? true;
  const now = input.recordedAt ?? new Date();

  for (const topic of approved) {
    const rule = topic.membership_rule!;
    const matchedIds: string[] = [];
    const similarities: Array<{ event_cluster_id: string; similarity: number }> = [];
    let unclassifiedMatched = 0;

    for (let i = 0; i < sortedEvents.length; i += 1) {
      const vec = vectors[i];
      if (vec.length !== rule.vector_dim) {
        throw new Error(
          `Vector dimension mismatch for topic "${topic.topic_id}": expected ${rule.vector_dim}, got ${vec.length}.`
        );
      }
      const sim = cosineSimilarity(vec, rule.centroid_vector);
      if (sim >= rule.cosine_threshold) {
        matchedIds.push(sortedEvents[i].event_cluster_id);
        similarities.push({
          event_cluster_id: sortedEvents[i].event_cluster_id,
          similarity: sim,
        });
        if (isUnclassified(sortedEvents[i])) unclassifiedMatched += 1;
      }
    }

    if (shouldRecord) {
      appendTopicPoolEvent(
        input.poolPath,
        "record_match",
        {
          topic_id: topic.topic_id,
          iso_week: input.snapshot.iso_week,
          snapshot_sha256: input.snapshot.snapshot_sha256,
          embedding_model_id: input.embedder.model_id,
          matched_event_ids: matchedIds,
          unclassified_matched_count: unclassifiedMatched,
        },
        now
      );
    }

    if (matchedIds.length > 0) {
      matches.push({
        topic_id: topic.topic_id,
        rule_version: rule.rule_version,
        rule_sha256: rule.rule_sha256,
        embedding_model_id: rule.embedding_model_id,
        cosine_threshold: rule.cosine_threshold,
        matched_event_ids: matchedIds,
        unclassified_matched_count: unclassifiedMatched,
        similarities,
      });
    }
  }

  return {
    iso_week: input.snapshot.iso_week,
    snapshot_sha256: input.snapshot.snapshot_sha256,
    embedding_model_id: input.embedder.model_id,
    matches,
  };
}

export interface EightWeekTopicSummaryItem {
  topic_id: string;
  name: string;
  status: ProjectedTopicRecord["status"];
  active_weeks_survived: number;
  total_matched_events: number;
  unclassified_matched_events: number;
  unclassified_match_share: number | null;
}

export interface EightWeekReviewReport {
  ledger_head: string | null;
  total_proposed: number;
  approved_count: number;
  merged_count: number;
  rejected_count: number;
  pending_count: number;
  mean_weeks_survived: number | null;
  total_matched_events: number;
  unclassified_match_share: number | null;
  topics: EightWeekTopicSummaryItem[];
}

export function generateEightWeekReviewReport(poolPath: string): EightWeekReviewReport {
  const ledger = readTopicPoolLedger(poolPath);
  const approvedTopics = ledger.topics.filter((t) => t.status === "approved");
  const mergedCount = ledger.topics.filter((t) => t.status === "merged").length;
  const rejectedCount = ledger.topics.filter((t) => t.status === "rejected").length;
  const pendingCount = ledger.topics.filter((t) => t.status === "proposed").length;

  let totalMatched = 0;
  let totalUnclassifiedMatched = 0;
  let totalWeeksSurvived = 0;

  const items: EightWeekTopicSummaryItem[] = ledger.topics.map((t) => {
    const activeWeeks = new Set(
      t.match_records.filter((m) => m.matched_event_ids.length > 0).map((m) => m.iso_week)
    );
    const matched = t.match_records.reduce((acc, m) => acc + m.matched_event_ids.length, 0);
    const uncl = t.match_records.reduce((acc, m) => acc + m.unclassified_matched_count, 0);

    if (t.status === "approved") {
      totalWeeksSurvived += activeWeeks.size;
      totalMatched += matched;
      totalUnclassifiedMatched += uncl;
    }

    return {
      topic_id: t.topic_id,
      name: t.name,
      status: t.status,
      active_weeks_survived: activeWeeks.size,
      total_matched_events: matched,
      unclassified_matched_events: uncl,
      unclassified_match_share: matched > 0 ? uncl / matched : null,
    };
  });

  return {
    ledger_head: ledger.head,
    total_proposed: ledger.topics.length,
    approved_count: approvedTopics.length,
    merged_count: mergedCount,
    rejected_count: rejectedCount,
    pending_count: pendingCount,
    mean_weeks_survived:
      approvedTopics.length > 0 ? totalWeeksSurvived / approvedTopics.length : null,
    total_matched_events: totalMatched,
    unclassified_match_share:
      approvedTopics.length > 0 && totalMatched > 0
        ? totalUnclassifiedMatched / totalMatched
        : null,
    topics: items,
  };
}
