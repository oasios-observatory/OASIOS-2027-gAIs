import { resolveDiscoveryOllamaBaseUrl } from "./discovery.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";
import {
  getIndependentPrimaryDomains,
  type TopicCandidateInput,
} from "./topicNoiseFilter.ts";

export { type TopicCandidateInput };

export const PROVISIONAL_CLUSTER_COSINE_THRESHOLD = 0.78;
export const PROVISIONAL_MIN_EVENTS = 3;
export const PROVISIONAL_MIN_INDEPENDENT_DOMAINS = 2;
export const DEFAULT_REJECTED_OVERLAP_THRESHOLD = 0.75;

export interface Embedder {
  model_id: string;
  embed(texts: string[]): Promise<number[][]>;
}

export interface RejectedTopicReference {
  topic_id: string;
  embedding_model_id: string;
  vector_dim: number;
  centroid_vector: number[];
}

export interface TopicClusterCandidate {
  cluster_id: string;
  member_event_ids: string[];
  members: TopicCandidateInput[];
  event_count: number;
  independent_root_domains: string[];
  distinct_independent_root_domains: number;
  unclassified_count: number;
  unclassified_member_share: number;
  embedding_model_id: string;
  vector_dim: number;
  centroid_vector: number[];
  gate_status: "provisional";
  near_rejected_topic_id: string | null;
  near_rejected_similarity: number | null;
}

export interface RejectedClusterInfo {
  cluster_id: string;
  member_event_ids: string[];
  event_count: number;
  distinct_independent_root_domains: number;
  reasons: string[];
}

export interface TopicClusteringResult {
  gate_status: "provisional";
  embedding_model_id: string;
  vector_dim: number | null;
  cosine_threshold: number;
  min_events: number;
  min_independent_domains: number;
  candidates: TopicClusterCandidate[];
  rejected_clusters: RejectedClusterInfo[];
}

export function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (const x of vec) {
    if (!Number.isFinite(x)) {
      throw new Error("Embedding vector contains non-finite numeric value.");
    }
    sumSq += x * x;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error("Embedding vector has zero or non-finite norm.");
  }
  return vec.map((x) => x / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!Number.isFinite(denom) || denom === 0) return 0;
  return dot / denom;
}

export function meanCentroid(vectors: number[][]): number[] {
  if (vectors.length === 0) {
    throw new Error("Cannot compute centroid of zero vectors.");
  }
  const dim = vectors[0].length;
  const sums = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    if (vec.length !== dim) {
      throw new Error(`Inconsistent vector dimension: expected ${dim}, got ${vec.length}`);
    }
    for (let i = 0; i < dim; i += 1) sums[i] += vec[i];
  }
  return l2Normalize(sums.map((s) => s / vectors.length));
}

export const DEFAULT_EMBED_BATCH_SIZE = 16;
export const DEFAULT_EMBED_TIMEOUT_MS = 180_000;
export const DEFAULT_EMBED_KEEP_ALIVE = "10m";
export const DEFAULT_EMBED_MAX_CHARS = 2_000;

export interface OllamaEmbedderOptions {
  batchSize?: number;
  keepAlive?: string;
  truncate?: boolean;
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name ?? "";
  const message = (err as { message?: string }).message ?? "";
  return name === "TimeoutError" || name === "AbortError" || /aborted due to timeout|timed out/i.test(message);
}

export function createOllamaEmbedder(
  modelId = "bge-m3",
  hostOverride?: string,
  timeoutMs = DEFAULT_EMBED_TIMEOUT_MS,
  options: OllamaEmbedderOptions = {}
): Embedder {
  const baseUrl = resolveDiscoveryOllamaBaseUrl(hostOverride);
  const batchSize = Math.max(1, Math.min(64, Math.round(options.batchSize ?? DEFAULT_EMBED_BATCH_SIZE)));
  const keepAlive = options.keepAlive ?? DEFAULT_EMBED_KEEP_ALIVE;
  const truncate = options.truncate ?? true;

  return {
    model_id: modelId,
    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];

      // Deduplicate identical strings to avoid redundant Ollama inference (e.g. smoke pairs).
      const uniqueTexts: string[] = [];
      const indexByText = new Map<string, number>();
      const mapping: number[] = texts.map((text) => {
        const existing = indexByText.get(text);
        if (existing !== undefined) return existing;
        const idx = uniqueTexts.length;
        indexByText.set(text, idx);
        uniqueTexts.push(text);
        return idx;
      });

      const uniqueVectors: number[][] = [];
      const totalBatches = Math.ceil(uniqueTexts.length / batchSize);

      for (let b = 0; b < totalBatches; b += 1) {
        const start = b * batchSize;
        const batch = uniqueTexts.slice(start, start + batchSize);
        let res: Response;
        try {
          res = await fetch(`${baseUrl}/api/embed`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(timeoutMs),
            body: JSON.stringify({
              model: modelId,
              input: batch,
              keep_alive: keepAlive,
              truncate,
            }),
          });
        } catch (err) {
          if (isTimeoutError(err)) {
            const secs = Math.round(timeoutMs / 1000);
            throw new Error(
              `Ollama /api/embed timed out after ${secs}s on batch ${b + 1}/${totalBatches} (${batch.length} texts) for model "${modelId}". First runs cold-load the model into memory — wait for it to finish loading or check CPU/GPU load.`,
              { cause: err }
            );
          }
          throw err;
        }
        if (!res.ok) {
          throw new Error(`Ollama /api/embed failed with HTTP ${res.status} for model "${modelId}".`);
        }
        const json = (await res.json()) as { embeddings?: unknown };
        if (!Array.isArray(json.embeddings) || json.embeddings.length !== batch.length) {
          throw new Error("Ollama /api/embed returned empty or mismatched embedding count.");
        }
        for (const vec of json.embeddings) {
          uniqueVectors.push(l2Normalize(vec as number[]));
        }
      }

      return mapping.map((idx) => uniqueVectors[idx]);
    },
  };
}

function isUnclassifiedEvent(event: TopicCandidateInput): boolean {
  const cats = event.categories ?? [];
  if (cats.length === 0) return true;
  return cats.every((c) => !c || c.trim().toLowerCase() === "unclassified");
}

function formatEmbeddingText(event: TopicCandidateInput): string {
  const raw = `${event.title}\n${event.description}`.trim();
  return raw.length > DEFAULT_EMBED_MAX_CHARS ? raw.slice(0, DEFAULT_EMBED_MAX_CHARS) : raw;
}

export async function clusterEventsForTopics(input: {
  events: TopicCandidateInput[];
  panel: SourcePanelV1;
  embedder: Embedder;
  cosineThreshold?: number;
  minEvents?: number;
  minIndependentDomains?: number;
  rejectedReferences?: RejectedTopicReference[];
  rejectedOverlapThreshold?: number;
}): Promise<TopicClusteringResult> {
  const cosineThreshold = input.cosineThreshold ?? PROVISIONAL_CLUSTER_COSINE_THRESHOLD;
  const minEvents = input.minEvents ?? PROVISIONAL_MIN_EVENTS;
  const minIndependentDomains =
    input.minIndependentDomains ?? PROVISIONAL_MIN_INDEPENDENT_DOMAINS;
  const rejectedThreshold = input.rejectedOverlapThreshold ?? DEFAULT_REJECTED_OVERLAP_THRESHOLD;

  // Deterministic ordering by event_cluster_id before embedding & clustering
  const sorted = [...input.events].sort((a, b) =>
    a.event_cluster_id.localeCompare(b.event_cluster_id)
  );
  if (sorted.length === 0) {
    return {
      gate_status: "provisional",
      embedding_model_id: input.embedder.model_id,
      vector_dim: null,
      cosine_threshold: cosineThreshold,
      min_events: minEvents,
      min_independent_domains: minIndependentDomains,
      candidates: [],
      rejected_clusters: [],
    };
  }

  const rawVectors = await input.embedder.embed(sorted.map(formatEmbeddingText));
  if (rawVectors.length !== sorted.length) {
    throw new Error(`Embedder returned ${rawVectors.length} vectors for ${sorted.length} events.`);
  }
  const normalized = rawVectors.map(l2Normalize);
  const vectorDim = normalized[0].length;
  for (const vec of normalized) {
    if (vec.length !== vectorDim) {
      throw new Error(`Inconsistent embedding dimension: expected ${vectorDim}, got ${vec.length}.`);
    }
  }

  // Deterministic single-pass centroid clustering
  interface RawCluster {
    members: TopicCandidateInput[];
    vectors: number[][];
    centroid: number[];
  }
  const clusters: RawCluster[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const event = sorted[i];
    const vec = normalized[i];
    let bestIdx = -1;
    let bestSim = -Infinity;

    for (let c = 0; c < clusters.length; c += 1) {
      const sim = cosineSimilarity(vec, clusters[c].centroid);
      if (sim >= cosineThreshold && sim > bestSim) {
        bestSim = sim;
        bestIdx = c;
      }
    }

    if (bestIdx >= 0) {
      const target = clusters[bestIdx];
      target.members.push(event);
      target.vectors.push(vec);
      target.centroid = meanCentroid(target.vectors);
    } else {
      clusters.push({
        members: [event],
        vectors: [vec],
        centroid: vec,
      });
    }
  }

  const candidates: TopicClusterCandidate[] = [];
  const rejectedClusters: RejectedClusterInfo[] = [];

  for (let idx = 0; idx < clusters.length; idx += 1) {
    const raw = clusters[idx];
    const clusterId = `cluster-${String(idx + 1).padStart(3, "0")}`;
    const memberIds = raw.members.map((m) => m.event_cluster_id).sort();

    // Recompute independent non-digest root domains strictly from panel rules
    const primaryDomainSet = new Set<string>();
    let unclassifiedCount = 0;
    for (const member of raw.members) {
      for (const d of getIndependentPrimaryDomains(member, input.panel)) {
        primaryDomainSet.add(d);
      }
      if (isUnclassifiedEvent(member)) unclassifiedCount += 1;
    }

    const independentDomains = [...primaryDomainSet].sort();
    const failReasons: string[] = [];
    if (memberIds.length < minEvents) {
      failReasons.push(`event_count (${memberIds.length}) < provisional minimum (${minEvents})`);
    }
    if (independentDomains.length < minIndependentDomains) {
      failReasons.push(
        `distinct_independent_root_domains (${independentDomains.length}) < provisional minimum (${minIndependentDomains})`
      );
    }

    if (failReasons.length > 0) {
      rejectedClusters.push({
        cluster_id: clusterId,
        member_event_ids: memberIds,
        event_count: memberIds.length,
        distinct_independent_root_domains: independentDomains.length,
        reasons: failReasons,
      });
      continue;
    }

    // Check overlap against previously rejected topics (flag only; never silently suppress)
    let nearRejectedId: string | null = null;
    let nearRejectedSim: number | null = null;
    for (const ref of input.rejectedReferences ?? []) {
      if (
        ref.embedding_model_id !== input.embedder.model_id ||
        ref.vector_dim !== vectorDim
      ) {
        continue;
      }
      const sim = cosineSimilarity(raw.centroid, ref.centroid_vector);
      if (sim >= rejectedThreshold && (nearRejectedSim === null || sim > nearRejectedSim)) {
        nearRejectedSim = sim;
        nearRejectedId = ref.topic_id;
      }
    }

    candidates.push({
      cluster_id: clusterId,
      member_event_ids: memberIds,
      members: raw.members,
      event_count: memberIds.length,
      independent_root_domains: independentDomains,
      distinct_independent_root_domains: independentDomains.length,
      unclassified_count: unclassifiedCount,
      unclassified_member_share: unclassifiedCount / memberIds.length,
      embedding_model_id: input.embedder.model_id,
      vector_dim: vectorDim,
      centroid_vector: raw.centroid,
      gate_status: "provisional",
      near_rejected_topic_id: nearRejectedId,
      near_rejected_similarity: nearRejectedSim,
    });
  }

  return {
    gate_status: "provisional",
    embedding_model_id: input.embedder.model_id,
    vector_dim: vectorDim,
    cosine_threshold: cosineThreshold,
    min_events: minEvents,
    min_independent_domains: minIndependentDomains,
    candidates,
    rejected_clusters: rejectedClusters,
  };
}
