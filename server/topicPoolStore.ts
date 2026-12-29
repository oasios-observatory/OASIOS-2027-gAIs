import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { fingerprint } from "./researchIntegrity.ts";

export const TOPIC_POOL_SCHEMA_VERSION = "dvl-topic-pool-v1" as const;

export type TopicStatus = "proposed" | "approved" | "merged" | "rejected";
export type TopicPoolAction = "propose" | "approve" | "merge" | "reject" | "record_match";

export interface FrozenMembershipRule {
  rule_version: string;
  embedding_model_id: string;
  vector_dim: number;
  centroid_vector: number[];
  cosine_threshold: number;
  approved_member_event_ids: string[];
  source_snapshot_sha256: string;
  rule_sha256: string;
}

export interface TopicProposalPayload {
  topic_id: string;
  iso_week: string;
  name: string;
  description: string;
  rationale: string;
  origin: "generated_label";
  naming_method: "ollama_llm" | "deterministic_keyword_fallback";
  cited_event_ids: string[];
  citation_guard_rejected: boolean;
  rejected_cited_ids: string[];
  member_event_ids: string[];
  distinct_independent_root_domains: number;
  independent_root_domains: string[];
  unclassified_member_share: number;
  gate_status: "provisional";
  embedding_model_id: string;
  vector_dim: number;
  centroid_vector: number[];
  source_snapshot_sha256: string;
  near_rejected_topic_id: string | null;
  near_rejected_similarity: number | null;
}

export interface TopicMatchRecord {
  iso_week: string;
  snapshot_sha256: string;
  embedding_model_id: string;
  matched_event_ids: string[];
  unclassified_matched_count: number;
  matched_at: string;
}

export interface TopicPoolEntry {
  schema_version: typeof TOPIC_POOL_SCHEMA_VERSION;
  action: TopicPoolAction;
  recorded_at: string;
  previous_sha256: string | null;
  payload: Record<string, unknown> & { topic_id: string };
  sha256: string;
}

export interface ProjectedTopicRecord {
  topic_id: string;
  status: TopicStatus;
  iso_week: string;
  name: string;
  description: string;
  rationale: string;
  origin: "generated_label";
  naming_method: "ollama_llm" | "deterministic_keyword_fallback";
  cited_event_ids: string[];
  citation_guard_rejected: boolean;
  rejected_cited_ids: string[];
  member_event_ids: string[];
  distinct_independent_root_domains: number;
  independent_root_domains: string[];
  unclassified_member_share: number;
  gate_status: "provisional";
  embedding_model_id: string;
  vector_dim: number;
  centroid_vector: number[];
  source_snapshot_sha256: string;
  near_rejected_topic_id: string | null;
  near_rejected_similarity: number | null;
  proposed_at: string;
  decision_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  merged_into_topic_id: string | null;
  membership_rule: FrozenMembershipRule | null;
  match_records: TopicMatchRecord[];
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing or invalid ${field}.`);
  }
  return value.trim();
}

function assertSha256(value: unknown, field: string): string {
  const s = assertNonEmptyString(value, field);
  if (!/^[a-f0-9]{64}$/.test(s)) {
    throw new Error(`Invalid SHA-256 for ${field}.`);
  }
  return s;
}

function assertFiniteVector(value: unknown, field: string): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${field} must be a non-empty numeric array.`);
  }
  const out: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      throw new Error(`${field} contains non-finite value.`);
    }
    out.push(item);
  }
  return out;
}

function assertIsoInstant(value: unknown, field: string): string {
  const s = assertNonEmptyString(value, field);
  if (!Number.isFinite(Date.parse(s))) {
    throw new Error(`Invalid ISO timestamp for ${field}.`);
  }
  return new Date(s).toISOString();
}

export function computeMembershipRuleSha256(
  ruleWithoutHash: Omit<FrozenMembershipRule, "rule_sha256">
): string {
  return fingerprint(ruleWithoutHash);
}

export function buildFrozenMembershipRule(input: {
  topicId: string;
  ruleVersion?: string;
  embeddingModelId: string;
  vectorDim: number;
  centroidVector: number[];
  cosineThreshold: number;
  approvedMemberEventIds: string[];
  sourceSnapshotSha256: string;
}): FrozenMembershipRule {
  if (!Number.isFinite(input.cosineThreshold) || input.cosineThreshold < -1 || input.cosineThreshold > 1) {
    throw new Error(`Invalid cosine_threshold: ${input.cosineThreshold}`);
  }
  const vec = assertFiniteVector(input.centroidVector, "centroid_vector");
  if (vec.length !== input.vectorDim) {
    throw new Error(`centroid_vector length (${vec.length}) != vector_dim (${input.vectorDim}).`);
  }
  const memberIds = [...new Set(input.approvedMemberEventIds)].sort();
  if (memberIds.length === 0) {
    throw new Error("approved_member_event_ids must be non-empty.");
  }
  const body: Omit<FrozenMembershipRule, "rule_sha256"> = {
    rule_version: input.ruleVersion ?? `topic-${input.topicId}-v1`,
    embedding_model_id: assertNonEmptyString(input.embeddingModelId, "embedding_model_id"),
    vector_dim: input.vectorDim,
    centroid_vector: vec,
    cosine_threshold: input.cosineThreshold,
    approved_member_event_ids: memberIds,
    source_snapshot_sha256: assertSha256(input.sourceSnapshotSha256, "source_snapshot_sha256"),
  };
  return {
    ...body,
    rule_sha256: computeMembershipRuleSha256(body),
  };
}

function replayLedger(text: string): {
  topics: Map<string, ProjectedTopicRecord>;
  head: string | null;
  latest: string | null;
  entries: number;
} {
  const topics = new Map<string, ProjectedTopicRecord>();
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;

  if (text && !text.endsWith("\n")) {
    throw new Error("Topic pool ledger ends with an incomplete line.");
  }

  for (const line of text.split("\n").slice(0, -1)) {
    entries += 1;
    const raw = JSON.parse(line) as TopicPoolEntry;
    if (!raw || typeof raw !== "object" || raw.schema_version !== TOPIC_POOL_SCHEMA_VERSION) {
      throw new Error(`Entry ${entries}: invalid schema_version.`);
    }
    const { sha256, ...body } = raw;
    if (body.previous_sha256 !== head) {
      throw new Error(`Entry ${entries}: hash chain broken.`);
    }
    if (fingerprint(body) !== sha256) {
      throw new Error(`Entry ${entries}: sha256 integrity mismatch.`);
    }
    if (latest && body.recorded_at < latest) {
      throw new Error(`Entry ${entries}: timestamp moved backwards.`);
    }

    const p = body.payload;
    const topicId = assertNonEmptyString(p.topic_id, "payload.topic_id");

    if (body.action === "propose") {
      if (topics.has(topicId)) {
        throw new Error(`Entry ${entries}: duplicate topic_id "${topicId}".`);
      }
      const vec = assertFiniteVector(p.centroid_vector, "centroid_vector");
      const vectorDim = Number(p.vector_dim);
      if (!Number.isInteger(vectorDim) || vectorDim !== vec.length) {
        throw new Error(`Entry ${entries}: invalid vector_dim.`);
      }
      const memberIds = Array.isArray(p.member_event_ids)
        ? (p.member_event_ids as string[])
        : [];
      const citedIds = Array.isArray(p.cited_event_ids)
        ? (p.cited_event_ids as string[])
        : [];
      topics.set(topicId, {
        topic_id: topicId,
        status: "proposed",
        iso_week: assertNonEmptyString(p.iso_week, "iso_week"),
        name: assertNonEmptyString(p.name, "name"),
        description: assertNonEmptyString(p.description, "description"),
        rationale: assertNonEmptyString(p.rationale, "rationale"),
        origin: "generated_label",
        naming_method:
          p.naming_method === "ollama_llm"
            ? "ollama_llm"
            : "deterministic_keyword_fallback",
        cited_event_ids: citedIds,
        citation_guard_rejected: Boolean(p.citation_guard_rejected),
        rejected_cited_ids: Array.isArray(p.rejected_cited_ids)
          ? (p.rejected_cited_ids as string[])
          : [],
        member_event_ids: memberIds,
        distinct_independent_root_domains: Number(p.distinct_independent_root_domains),
        independent_root_domains: Array.isArray(p.independent_root_domains)
          ? (p.independent_root_domains as string[])
          : [],
        unclassified_member_share: Number(p.unclassified_member_share),
        gate_status: "provisional",
        embedding_model_id: assertNonEmptyString(p.embedding_model_id, "embedding_model_id"),
        vector_dim: vectorDim,
        centroid_vector: vec,
        source_snapshot_sha256: assertSha256(p.source_snapshot_sha256, "source_snapshot_sha256"),
        near_rejected_topic_id:
          typeof p.near_rejected_topic_id === "string" ? p.near_rejected_topic_id : null,
        near_rejected_similarity:
          typeof p.near_rejected_similarity === "number" && Number.isFinite(p.near_rejected_similarity)
            ? p.near_rejected_similarity
            : null,
        proposed_at: body.recorded_at,
        decision_reason: null,
        reviewed_by: null,
        reviewed_at: null,
        merged_into_topic_id: null,
        membership_rule: null,
        match_records: [],
      });
    } else if (body.action === "approve") {
      const topic = topics.get(topicId);
      if (!topic) throw new Error(`Entry ${entries}: unknown topic_id "${topicId}".`);
      if (topic.status !== "proposed") {
        throw new Error(`Entry ${entries}: cannot approve topic in status "${topic.status}".`);
      }
      const rule = p.membership_rule as FrozenMembershipRule;
      const { rule_sha256, ...ruleBody } = rule;
      if (computeMembershipRuleSha256(ruleBody) !== rule_sha256) {
        throw new Error(`Entry ${entries}: membership_rule sha256 mismatch.`);
      }
      topic.status = "approved";
      topic.decision_reason = assertNonEmptyString(p.decision_reason, "decision_reason");
      topic.reviewed_by = assertNonEmptyString(p.reviewed_by, "reviewed_by");
      topic.reviewed_at = assertIsoInstant(p.reviewed_at, "reviewed_at");
      topic.membership_rule = rule;
    } else if (body.action === "merge") {
      const topic = topics.get(topicId);
      if (!topic) throw new Error(`Entry ${entries}: unknown topic_id "${topicId}".`);
      if (topic.status !== "proposed") {
        throw new Error(`Entry ${entries}: cannot merge topic in status "${topic.status}".`);
      }
      const targetId = assertNonEmptyString(p.merged_into_topic_id, "merged_into_topic_id");
      const target = topics.get(targetId);
      if (!target || target.status === "rejected" || targetId === topicId) {
        throw new Error(`Entry ${entries}: invalid merge target "${targetId}".`);
      }
      topic.status = "merged";
      topic.merged_into_topic_id = targetId;
      topic.decision_reason = assertNonEmptyString(p.decision_reason, "decision_reason");
      topic.reviewed_by = assertNonEmptyString(p.reviewed_by, "reviewed_by");
      topic.reviewed_at = assertIsoInstant(p.reviewed_at, "reviewed_at");
    } else if (body.action === "reject") {
      const topic = topics.get(topicId);
      if (!topic) throw new Error(`Entry ${entries}: unknown topic_id "${topicId}".`);
      if (topic.status !== "proposed") {
        throw new Error(`Entry ${entries}: cannot reject topic in status "${topic.status}".`);
      }
      // Rejected topics are never deleted; retained for audit and future near-match flags.
      topic.status = "rejected";
      topic.decision_reason = assertNonEmptyString(p.decision_reason, "decision_reason");
      topic.reviewed_by = assertNonEmptyString(p.reviewed_by, "reviewed_by");
      topic.reviewed_at = assertIsoInstant(p.reviewed_at, "reviewed_at");
    } else if (body.action === "record_match") {
      const topic = topics.get(topicId);
      if (!topic) throw new Error(`Entry ${entries}: unknown topic_id "${topicId}".`);
      if (topic.status !== "approved") {
        throw new Error(`Entry ${entries}: cannot record match for non-approved topic "${topicId}".`);
      }
      topic.match_records.push({
        iso_week: assertNonEmptyString(p.iso_week, "iso_week"),
        snapshot_sha256: assertSha256(p.snapshot_sha256, "snapshot_sha256"),
        embedding_model_id: assertNonEmptyString(p.embedding_model_id, "embedding_model_id"),
        matched_event_ids: Array.isArray(p.matched_event_ids)
          ? (p.matched_event_ids as string[])
          : [],
        unclassified_matched_count: Number(p.unclassified_matched_count ?? 0),
        matched_at: body.recorded_at,
      });
    } else {
      throw new Error(`Entry ${entries}: unknown action "${String(body.action)}".`);
    }

    head = sha256;
    latest = body.recorded_at;
  }

  return { topics, head, latest, entries };
}

function withPoolLock<T>(
  poolPath: string,
  fn: (ctx: { target: string; exists: boolean; text: string }) => T
): T {
  const lockPath = `${poolPath}.lock`;
  const lockFd = openSync(lockPath, "wx", 0o600);
  try {
    let text = "";
    let exists = true;
    try {
      if (realpathSync(poolPath) !== poolPath) {
        throw new Error("Use the real non-symlink path for the topic pool ledger.");
      }
      const st = statSync(poolPath);
      if (!st.isFile() || st.nlink !== 1) {
        throw new Error("Topic pool ledger must be a regular file without hard links.");
      }
      text = readFileSync(poolPath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      exists = false;
    }
    return fn({ target: poolPath, exists, text });
  } finally {
    closeSync(lockFd);
    unlinkSync(lockPath);
  }
}

export function appendTopicPoolEvent(
  poolPath: string,
  action: TopicPoolAction,
  payload: Record<string, unknown> & { topic_id: string },
  now = new Date()
): TopicPoolEntry {
  return withPoolLock(poolPath, ({ target, exists, text }) => {
    const state = replayLedger(text);
    const recordedAt = assertIsoInstant(now.toISOString(), "recorded_at");
    if (state.latest && recordedAt < state.latest) {
      throw new Error("Topic pool ledger timestamp moved backwards.");
    }
    const body = {
      schema_version: TOPIC_POOL_SCHEMA_VERSION,
      action,
      recorded_at: recordedAt,
      previous_sha256: state.head,
      payload,
    };
    const entry: TopicPoolEntry = {
      ...body,
      sha256: fingerprint(body),
    };
    // Validate state transition before appending bytes
    replayLedger(text + canonicalJson(entry) + "\n");
    const fd = openSync(target, exists ? "a" : "ax", 0o600);
    try {
      writeFileSync(fd, canonicalJson(entry) + "\n");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return entry;
  });
}

export function readTopicPoolLedger(poolPath: string): {
  head: string | null;
  entries: number;
  topics: ProjectedTopicRecord[];
} {
  let text: string;
  try {
    text = readFileSync(poolPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { head: null, entries: 0, topics: [] };
    }
    throw err;
  }
  const state = replayLedger(text);
  return {
    head: state.head,
    entries: state.entries,
    topics: [...state.topics.values()].sort((a, b) => a.topic_id.localeCompare(b.topic_id)),
  };
}

export function verifyTopicPoolLedger(
  poolPath: string,
  expectedHead?: string
): { valid: boolean; head: string | null; entries: number; topics: number } {
  const text = readFileSync(poolPath, "utf8");
  const state = replayLedger(text);
  if (expectedHead && state.head !== expectedHead) {
    throw new Error(`Topic pool head mismatch: expected ${expectedHead}, got ${state.head}.`);
  }
  return {
    valid: true,
    head: state.head,
    entries: state.entries,
    topics: state.topics.size,
  };
}
