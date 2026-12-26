/**
 * Canonical URLs of the 14 hardcoded illustrative seed signals shipped in
 * server/store.ts and data/seed/oasios_store.json. These records are retained
 * for demonstration/history but marked `data_origin: "illustrative_seed"` and
 * excluded from default evidence selection until manually verified against live
 * primary sources.
 */
export const ILLUSTRATIVE_SEED_SIGNAL_URLS = new Set<string>([
  "https://www.alignmentforum.org/posts/constitutional-oversight-recursive-ai",
  "https://openai.com/index/frontier-ai-sandbagging-audit",
  "https://developer.nvidia.com/blog/gigawatt-ai-cluster-grid-constraints",
  "https://arxiv.org/abs/2611.04120",
  "https://importai.substack.com/p/multilateral-ai-compute-licensing-treaty",
  "https://www.technologyreview.com/ai-regulatory-fragmentation-2026",
  "https://huggingface.co/blog/autonomous-ai-research-agents-velocity",
  "https://huggingface.co/blog/open-weights-frontier-ai-reasoning",
  "https://www.technologyreview.com/bipolar-ai-chip-export-controls",
  "https://www.microsoft.com/en-us/research/publication/ai-weight-security-enclaves",
  "https://www.microsoft.com/en-us/research/publication/enterprise-ai-productivity-panel",
  "https://arxiv.org/abs/2611.03891",
  "https://deepmind.google/discover/blog/neuro-symbolic-ai-proof-search",
  "https://www.alignmentforum.org/posts/sae-circuit-tracing-frontier-ai",
]);

export function isIllustrativeSeedSignal(signal: {
  source_url?: string | null;
  data_origin?: string | null;
}): boolean {
  if (signal.data_origin === "illustrative_seed") return true;
  if (signal.data_origin === "verified_external") return false;
  const rawUrl = (signal.source_url ?? "").trim();
  return Boolean(rawUrl && ILLUSTRATIVE_SEED_SIGNAL_URLS.has(rawUrl));
}
