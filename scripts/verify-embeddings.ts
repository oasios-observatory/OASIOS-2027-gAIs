import fs from "node:fs";
import path from "node:path";
import { resolveDiscoveryOllamaBaseUrl } from "../server/discovery.ts";

export interface EmbeddingSmokePair {
  id: string;
  label: "positive" | "negative";
  kind: string;
  text_a: string;
  text_b: string;
}

export interface EmbeddingSmokeFixture {
  schema_version: "dvl-embedding-smoke-v1";
  description: string;
  min_margin: number;
  pairs: EmbeddingSmokePair[];
}

export interface EmbeddingSmokeReport {
  schema_version: "dvl-embedding-smoke-report-v1";
  status: "passed" | "failed" | "embedding_unavailable";
  pass: boolean;
  model_id: string;
  ollama_host: string | null;
  vector_dim: number | null;
  positive_count: number;
  negative_count: number;
  positive_mean_similarity: number | null;
  negative_mean_similarity: number | null;
  margin: number | null;
  min_margin: number;
  error: string | null;
  checked_at: string;
  pair_results: Array<{
    id: string;
    label: "positive" | "negative";
    kind: string;
    similarity: number | null;
  }>;
}

function l2Normalize(vec: number[]): number[] {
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

function cosineNormalized(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function parseFlags(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const val = args[i + 1];
    if (val === undefined || val.startsWith("--")) {
      out[key] = "true";
    } else {
      out[key] = val;
      i += 1;
    }
  }
  return out;
}

export async function runEmbeddingSmokeCheck(input: {
  modelId?: string;
  fixturePath?: string;
  hostOverride?: string;
  timeoutMs?: number;
}): Promise<EmbeddingSmokeReport> {
  const modelId = (input.modelId ?? "bge-m3").trim() || "bge-m3";
  const fixturePath = path.resolve(
    process.cwd(),
    input.fixturePath ?? "config/benchmarks/embedding_smoke_v1.json"
  );
  const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as EmbeddingSmokeFixture;
  const checkedAt = new Date().toISOString();
  const minMargin = Number.isFinite(fixture.min_margin) ? fixture.min_margin : 0.25;
  const posPairs = fixture.pairs.filter((p) => p.label === "positive");
  const negPairs = fixture.pairs.filter((p) => p.label === "negative");

  let baseUrl: string;
  try {
    baseUrl = resolveDiscoveryOllamaBaseUrl(input.hostOverride);
  } catch (err) {
    return {
      schema_version: "dvl-embedding-smoke-report-v1",
      status: "embedding_unavailable",
      pass: false,
      model_id: modelId,
      ollama_host: null,
      vector_dim: null,
      positive_count: posPairs.length,
      negative_count: negPairs.length,
      positive_mean_similarity: null,
      negative_mean_similarity: null,
      margin: null,
      min_margin: minMargin,
      error: err instanceof Error ? err.message : String(err),
      checked_at: checkedAt,
      pair_results: [],
    };
  }

  const allTexts: string[] = [];
  for (const p of fixture.pairs) {
    allTexts.push(p.text_a, p.text_b);
  }

  const uniqueTexts: string[] = [];
  const indexByText = new Map<string, number>();
  const mapping = allTexts.map((text) => {
    const existing = indexByText.get(text);
    if (existing !== undefined) return existing;
    const idx = uniqueTexts.length;
    indexByText.set(text, idx);
    uniqueTexts.push(text);
    return idx;
  });

  const batchSize = 8;
  const timeoutMs = input.timeoutMs ?? 120_000;
  let rawEmbeddings: unknown[];
  try {
    const uniqueVecs: unknown[] = [];
    const totalBatches = Math.ceil(uniqueTexts.length / batchSize);
    for (let b = 0; b < totalBatches; b += 1) {
      const batch = uniqueTexts.slice(b * batchSize, (b + 1) * batchSize);
      const res = await fetch(`${baseUrl}/api/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ model: modelId, input: batch, keep_alive: "10m", truncate: true }),
      });
      if (!res.ok) {
        throw new Error(`Ollama /api/embed returned HTTP ${res.status} for model "${modelId}".`);
      }
      const json = (await res.json()) as { embeddings?: unknown };
      if (!Array.isArray(json.embeddings) || json.embeddings.length !== batch.length) {
        throw new Error("Ollama /api/embed returned empty or mismatched embedding count.");
      }
      uniqueVecs.push(...json.embeddings);
    }
    rawEmbeddings = mapping.map((idx) => uniqueVecs[idx]);
  } catch (err) {
    return {
      schema_version: "dvl-embedding-smoke-report-v1",
      status: "embedding_unavailable",
      pass: false,
      model_id: modelId,
      ollama_host: baseUrl,
      vector_dim: null,
      positive_count: posPairs.length,
      negative_count: negPairs.length,
      positive_mean_similarity: null,
      negative_mean_similarity: null,
      margin: null,
      min_margin: minMargin,
      error: err instanceof Error ? err.message : String(err),
      checked_at: checkedAt,
      pair_results: [],
    };
  }

  if (!Array.isArray(rawEmbeddings) || rawEmbeddings.length !== allTexts.length) {
    return {
      schema_version: "dvl-embedding-smoke-report-v1",
      status: "embedding_unavailable",
      pass: false,
      model_id: modelId,
      ollama_host: baseUrl,
      vector_dim: null,
      positive_count: posPairs.length,
      negative_count: negPairs.length,
      positive_mean_similarity: null,
      negative_mean_similarity: null,
      margin: null,
      min_margin: minMargin,
      error: "Ollama /api/embed returned empty or mismatched embedding count.",
      checked_at: checkedAt,
      pair_results: [],
    };
  }

  let vectorDim: number | null = null;
  let normalized: number[][];
  try {
    normalized = rawEmbeddings.map((vec) => {
      if (!Array.isArray(vec) || vec.length === 0) {
        throw new Error("Empty embedding vector returned.");
      }
      if (vectorDim === null) vectorDim = vec.length;
      if (vec.length !== vectorDim) {
        throw new Error(`Inconsistent vector dimension: expected ${vectorDim}, got ${vec.length}.`);
      }
      return l2Normalize(vec as number[]);
    });
  } catch (err) {
    return {
      schema_version: "dvl-embedding-smoke-report-v1",
      status: "failed",
      pass: false,
      model_id: modelId,
      ollama_host: baseUrl,
      vector_dim: vectorDim,
      positive_count: posPairs.length,
      negative_count: negPairs.length,
      positive_mean_similarity: null,
      negative_mean_similarity: null,
      margin: null,
      min_margin: minMargin,
      error: err instanceof Error ? err.message : String(err),
      checked_at: checkedAt,
      pair_results: [],
    };
  }

  const posSims: number[] = [];
  const negSims: number[] = [];
  const pairResults: EmbeddingSmokeReport["pair_results"] = [];

  for (let i = 0; i < fixture.pairs.length; i += 1) {
    const pair = fixture.pairs[i];
    const sim = cosineNormalized(normalized[i * 2], normalized[i * 2 + 1]);
    pairResults.push({
      id: pair.id,
      label: pair.label,
      kind: pair.kind,
      similarity: sim,
    });
    if (pair.label === "positive") posSims.push(sim);
    else negSims.push(sim);
  }

  const posMean = mean(posSims);
  const negMean = mean(negSims);
  const margin = posMean !== null && negMean !== null ? posMean - negMean : null;
  const pass = margin !== null && margin >= minMargin;

  return {
    schema_version: "dvl-embedding-smoke-report-v1",
    status: pass ? "passed" : "failed",
    pass,
    model_id: modelId,
    ollama_host: baseUrl,
    vector_dim: vectorDim,
    positive_count: posSims.length,
    negative_count: negSims.length,
    positive_mean_similarity: posMean,
    negative_mean_similarity: negMean,
    margin,
    min_margin: minMargin,
    error: pass ? null : `Positive/negative similarity margin (${margin?.toFixed(4) ?? "null"}) < ${minMargin}.`,
    checked_at: checkedAt,
    pair_results: pairResults,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flags = parseFlags(process.argv.slice(2));
  const modelId = flags.model ?? "bge-m3";
  const report = await runEmbeddingSmokeCheck({
    modelId,
    fixturePath: flags.fixture,
    hostOverride: flags.host,
  });
  const json = JSON.stringify(report, null, 2) + "\n";
  if (flags.out) {
    fs.writeFileSync(flags.out, json, { mode: 0o600 });
  }
  console.log(json);
  if (!report.pass) {
    process.exitCode = 1;
  }
}
