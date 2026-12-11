import crypto from "node:crypto";
import type { SignalRecord } from "./types.ts";

const DEFAULT_CATEGORIES: Record<string, string[]> = {
  ai_capability: [
    "capability",
    "reasoning",
    "generalist",
    "benchmark",
    "self_improvement",
    "recursive",
    "agentic",
    "planning",
    "generalization",
  ],
  compute_and_hardware: [
    "compute",
    "cluster",
    "chip",
    "gpu",
    "tpu",
    "wafer",
    "photonics",
    "interconnect",
    "datacenter",
    "data_center",
    "power",
    "energy",
    "grid",
  ],
  alignment_and_safety: [
    "alignment",
    "safety",
    "interpretability",
    "corrigibility",
    "deception",
    "oversight",
    "red_teaming",
    "verification",
    "robustness",
  ],
  governance_and_policy: [
    "governance",
    "regulation",
    "treaty",
    "compliance",
    "audit",
    "liability",
    "export_control",
    "policy",
    "oversight_board",
  ],
  geopolitics_and_security: [
    "geopolitical",
    "sovereign",
    "arms_race",
    "defense",
    "national_security",
    "sanctions",
    "supply_chain",
    "hegemony",
    "coalition",
  ],
  economic_and_labor: [
    "economic",
    "labor",
    "productivity",
    "automation",
    "market",
    "capital",
    "monopoly",
    "concentration",
    "wages",
  ],
};

const HIGH_PRIORITY_TERMS: Record<string, number> = {
  superintelligence: 0.35,
  asi: 0.3,
  agi: 0.25,
  artificial_general_intelligence: 0.25,
  self_improvement: 0.25,
  recursive: 0.2,
  alignment: 0.2,
  corrigibility: 0.2,
  interpretability: 0.18,
  compute: 0.15,
  cluster: 0.15,
  governance: 0.15,
  treaty: 0.15,
  export_control: 0.15,
  agentic: 0.15,
  autonomy: 0.15,
};

const DOMAIN_BONUSES: Record<string, number> = {
  ai_capability: 0.2,
  alignment_and_safety: 0.2,
  compute_and_hardware: 0.16,
  governance_and_policy: 0.15,
  geopolitics_and_security: 0.14,
  economic_and_labor: 0.12,
  general_weak_signal: 0.04,
};

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "from", "this", "into", "over", "under",
  "are", "were", "was", "has", "have", "had", "been", "being", "will", "would",
  "could", "should", "can", "may", "might", "must", "its", "their", "them",
  "they", "you", "your", "our", "out", "about", "more", "most", "many", "some",
  "such", "than", "then", "there", "these", "those", "between", "through",
  "during", "while", "where", "when", "what", "which", "who", "how", "why",
  "now", "new", "here", "also", "just", "only", "very", "well", "like", "make",
  "made", "built", "build", "using", "used", "use", "work", "works", "working",
  "way", "ways", "first", "two", "one", "three", "all", "any", "both", "each",
  "few", "other", "another", "same", "but", "not", "yes", "yet", "still",
  "high", "low", "large", "small", "long", "short", "part", "take", "get",
  "see", "show", "shows", "shown", "give", "given", "help", "helps", "need",
  "needs", "want", "try", "keep", "set", "run", "running", "read", "post",
  "blog", "article", "paper", "papers", "report", "reports", "study", "studies",
  "research", "researchers", "team", "company", "model", "models", "system",
  "systems", "data", "code", "open", "tool", "tools", "today", "year", "years",
  "week", "month", "time", "times", "http", "https", "www", "com", "org",
  "html", "rss", "xml", "feed", "github", "arxiv", "stars", "points",
  "comments", "language", "topics", "discussion", "community", "based",
]);

interface CanonicalAiConcept {
  id: string;
  label: string;
  domain: string;
  specificity: number;
  aliases: string[];
}

const AI_CONCEPT_ONTOLOGY: CanonicalAiConcept[] = [
  {
    id: "autonomous_agents_and_tool_use",
    label: "Autonomous Agents & Tool Use",
    domain: "ai_capability",
    specificity: 0.96,
    aliases: [
      "autonomous agent",
      "autonomous agents",
      "ai agent",
      "ai agents",
      "agentic",
      "agents",
      "multi-agent",
      "tool use",
      "tool-using",
      "agent",
    ],
  },
  {
    id: "alignment_and_oversight",
    label: "AI Alignment & Oversight",
    domain: "alignment_and_safety",
    specificity: 0.98,
    aliases: [
      "alignment",
      "ai alignment",
      "scalable oversight",
      "oversight",
      "constitutional ai",
      "value alignment",
      "rlhf",
      "aligned",
      "unaligned",
    ],
  },
  {
    id: "ai_safety_and_robustness",
    label: "AI Safety & Robustness",
    domain: "alignment_and_safety",
    specificity: 0.94,
    aliases: [
      "ai safety",
      "safety",
      "robustness",
      "red teaming",
      "red-teaming",
      "guardrails",
      "safety evaluation",
      "evals",
      "jailbreak",
    ],
  },
  {
    id: "mechanistic_interpretability",
    label: "Interpretability & Auditing",
    domain: "alignment_and_safety",
    specificity: 0.96,
    aliases: [
      "mechanistic interpretability",
      "interpretability",
      "explainability",
      "sparse autoencoder",
      "probing",
      "audit",
      "auditing",
    ],
  },
  {
    id: "corrigibility_and_deception",
    label: "Corrigibility & Deception Risk",
    domain: "alignment_and_safety",
    specificity: 0.98,
    aliases: [
      "corrigibility",
      "corrigible",
      "deception",
      "deceptive",
      "sycophancy",
      "scheming",
      "reward hacking",
      "specification gaming",
    ],
  },
  {
    id: "agi_and_superintelligence",
    label: "AGI & Superintelligence",
    domain: "ai_capability",
    specificity: 1.0,
    aliases: [
      "superintelligence",
      "artificial superintelligence",
      "artificial general intelligence",
      "asi",
      "agi",
      "frontier ai",
      "transformative ai",
      "recursive self-improvement",
      "self-improvement",
    ],
  },
  {
    id: "reasoning_and_planning",
    label: "Frontier Reasoning & Planning",
    domain: "ai_capability",
    specificity: 0.92,
    aliases: [
      "reasoning",
      "chain of thought",
      "chain-of-thought",
      "test-time compute",
      "planning",
      "tree search",
      "formal verification",
      "verification",
    ],
  },
  {
    id: "compute_clusters_and_energy",
    label: "Compute Clusters & Energy Grid",
    domain: "compute_and_hardware",
    specificity: 0.93,
    aliases: [
      "compute cluster",
      "compute clusters",
      "compute",
      "datacenter",
      "data center",
      "gigawatt",
      "sovereign compute",
      "energy grid",
      "power grid",
      "interconnect",
    ],
  },
  {
    id: "semiconductors_and_accelerators",
    label: "Semiconductors & AI Accelerators",
    domain: "compute_and_hardware",
    specificity: 0.93,
    aliases: [
      "semiconductor",
      "semiconductors",
      "gpu",
      "gpus",
      "tpu",
      "tpus",
      "chip",
      "chips",
      "wafer",
      "nvidia",
      "blackwell",
      "photonics",
      "memory bandwidth",
    ],
  },
  {
    id: "scaling_and_efficiency",
    label: "Scaling & Algorithmic Efficiency",
    domain: "compute_and_hardware",
    specificity: 0.9,
    aliases: [
      "scaling laws",
      "scaling law",
      "scaling",
      "algorithmic efficiency",
      "distillation",
      "quantization",
      "inference",
      "mixture of experts",
      "sparsity",
    ],
  },
  {
    id: "reinforcement_learning",
    label: "Reinforcement Learning & Post-Training",
    domain: "ai_capability",
    specificity: 0.92,
    aliases: [
      "reinforcement learning",
      "post-training",
      "fine-tuning",
      "finetuning",
      "policy optimization",
      "self-play",
    ],
  },
  {
    id: "world_models_and_robotics",
    label: "World Models & Embodied AI",
    domain: "ai_capability",
    specificity: 0.91,
    aliases: [
      "world model",
      "world models",
      "robotics",
      "embodied",
      "multimodal",
      "vision-language",
    ],
  },
  {
    id: "foundation_models_and_llms",
    label: "Foundation Models & LLMs",
    domain: "ai_capability",
    specificity: 0.89,
    aliases: [
      "large language model",
      "large language models",
      "foundation model",
      "foundation models",
      "frontier model",
      "frontier models",
      "transformer",
      "transformers",
      "llm",
      "llms",
    ],
  },
  {
    id: "benchmarks_and_synthetic_data",
    label: "Capability Benchmarks & Synthetic Data",
    domain: "ai_capability",
    specificity: 0.87,
    aliases: [
      "benchmark",
      "benchmarks",
      "synthetic data",
      "capability evaluation",
      "evaluations",
    ],
  },
  {
    id: "governance_and_licensing",
    label: "AI Governance & Regulatory Licensing",
    domain: "governance_and_policy",
    specificity: 0.94,
    aliases: [
      "governance",
      "ai governance",
      "regulation",
      "regulatory",
      "licensing",
      "compute cap",
      "treaty",
      "compliance",
      "ai policy",
      "policy",
      "legislation",
    ],
  },
  {
    id: "geopolitics_and_export_controls",
    label: "Geopolitics & Export Controls",
    domain: "geopolitics_and_security",
    specificity: 0.95,
    aliases: [
      "export control",
      "export controls",
      "geopolitical",
      "geopolitics",
      "sovereign ai",
      "sovereign",
      "sanctions",
      "national security",
      "arms race",
      "supply chain",
    ],
  },
  {
    id: "open_weights_and_ecosystem",
    label: "Open-Weights & Model Diffusion",
    domain: "geopolitics_and_security",
    specificity: 0.91,
    aliases: [
      "open weights",
      "open-weights",
      "open source",
      "open-source",
      "weights diffusion",
      "olmo",
      "llama",
    ],
  },
  {
    id: "automation_and_economic_impact",
    label: "Automation & Economic Productivity",
    domain: "economic_and_labor",
    specificity: 0.9,
    aliases: [
      "automation",
      "labor displacement",
      "labor",
      "productivity",
      "economic",
      "workforce",
      "cognitive labor",
    ],
  },
  {
    id: "cyber_and_bio_risk",
    label: "Frontier Cyber & Biosecurity",
    domain: "geopolitics_and_security",
    specificity: 0.92,
    aliases: [
      "cybersecurity",
      "biosecurity",
      "dual-use",
      "proliferation",
      "cbrn",
    ],
  },
  {
    id: "ai_for_scientific_discovery",
    label: "AI for Scientific Discovery",
    domain: "ai_capability",
    specificity: 0.86,
    aliases: [
      "alphafold",
      "protein",
      "scientific discovery",
      "theorem",
      "molecular",
      "forecasting",
    ],
  },
];

function tokenize(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
}

export function classifySignal(
  title: string,
  content: string,
  signalType = ""
): {
  classification: string;
  confidence: number;
  matchedTerms: string[];
  scores: Record<string, number>;
} {
  const combined = `${title} ${content} ${signalType}`.toLowerCase();
  const tokens = tokenize(combined);
  const scores: Record<string, number> = {};
  const matchedByCat: Record<string, string[]> = {};

  for (const [cat, terms] of Object.entries(DEFAULT_CATEGORIES)) {
    const hits: string[] = [];
    let weight = 0;
    for (const term of terms) {
      if (term.includes("_")) {
        const spaced = term.replace(/_/g, " ");
        if (combined.includes(term) || combined.includes(spaced)) {
          hits.push(term);
          weight += 1.25;
        }
      } else if (tokens.has(term)) {
        hits.push(term);
        weight += 1.0;
      }
    }
    scores[cat] = Math.round(weight * 10000) / 10000;
    matchedByCat[cat] = hits;
  }

  let bestCat = "general_weak_signal";
  let bestScore = 0;
  for (const [cat, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }

  if (bestScore <= 0) {
    return {
      classification: "general_weak_signal",
      confidence: 0.25,
      matchedTerms: [],
      scores,
    };
  }

  const totalScore = Object.values(scores).reduce((acc, s) => acc + s, 0);
  const share = totalScore > 0 ? bestScore / totalScore : 0;
  const strength = Math.min(1.0, bestScore / 4.0);
  const confidence =
    Math.round(Math.min(0.99, Math.max(0.3, 0.45 * share + 0.55 * strength)) * 10000) /
    10000;

  return {
    classification: bestCat,
    confidence,
    matchedTerms: matchedByCat[bestCat] ?? [],
    scores,
  };
}

export function scoreSignalRelevance(
  title: string,
  content: string,
  classification: string,
  sourceName: string
): {
  score: number;
  keyword_score: number;
  domain_score: number;
  completeness_score: number;
  matched_keywords: string[];
} {
  const combined = `${title} ${content}`.toLowerCase();
  const tokens = tokenize(combined);

  const matched: string[] = [];
  let rawKw = 0;
  for (const [term, weight] of Object.entries(HIGH_PRIORITY_TERMS)) {
    const spaced = term.replace(/_/g, " ");
    if (tokens.has(term) || combined.includes(spaced)) {
      matched.push(term);
      rawKw += weight;
    }
  }

  const keywordScore = Math.min(0.65, rawKw);
  const domainScore = DOMAIN_BONUSES[classification] ?? 0.05;
  const hasTitle = title.trim() ? 1 : 0;
  const hasRichContent = Math.min(1, content.trim().length / 160);
  const hasSource = sourceName.trim() && sourceName !== "unknown" ? 1 : 0;
  const completenessScore =
    Math.round(0.15 * (0.3 * hasTitle + 0.5 * hasRichContent + 0.2 * hasSource) * 10000) /
    10000;

  const total =
    Math.round(Math.max(0, Math.min(1, keywordScore + domainScore + completenessScore)) * 10000) /
    10000;

  return {
    score: total,
    keyword_score: Math.round(keywordScore * 10000) / 10000,
    domain_score: Math.round(domainScore * 10000) / 10000,
    completeness_score: completenessScore,
    matched_keywords: matched,
  };
}

export function processRawSignal(input: {
  title: string;
  content: string;
  source_name?: string;
  source_url?: string | null;
  signal_type?: string;
  publication_date?: string | null;
}): SignalRecord {
  const now = new Date().toISOString();
  const title = input.title.trim();
  const content = input.content.trim();
  const sourceName = (input.source_name || "manual_feed").trim();
  const signalType = (input.signal_type || "weak_signal").trim();

  const cls = classifySignal(title, content, signalType);
  const rel = scoreSignalRelevance(title, content, cls.classification, sourceName);
  const contentHash = crypto
    .createHash("sha256")
    .update(`${title.toLowerCase()}|${content.toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);

  return {
    id: crypto.randomUUID(),
    title,
    description: content.slice(0, 220),
    source_name: sourceName,
    source_url: input.source_url ?? null,
    publication_date: input.publication_date ?? now.slice(0, 10),
    collection_date: now,
    signal_type: signalType,
    classification: cls.classification,
    relevance_score: rel.score,
    confidence_score: cls.confidence,
    content,
    metadata: {
      classification_confidence: cls.confidence,
      classification_terms: cls.matchedTerms,
      relevance_breakdown: {
        keyword_score: rel.keyword_score,
        domain_score: rel.domain_score,
        completeness_score: rel.completeness_score,
        matched_keywords: rel.matched_keywords,
      },
    },
    content_hash: contentHash,
    created_at: now,
  };
}

export interface ValidatedTrend {
  concept_id: string;
  topic: string;
  domain_dimension: string;
  signal_count: number;
  source_count: number;
  share: number;
  mean_relevance: number;
  validation_score: number;
  validation_status: "validated";
  matched_aliases: string[];
  classifications: string[];
}

export interface RejectedTrendCandidate {
  topic: string;
  domain_dimension: string;
  signal_count: number;
  mean_relevance: number;
  reason: string;
}

export interface TrendValidationSummary {
  validator_name: string;
  total_signals_analyzed: number;
  ontology_concepts_checked: number;
  validated_count: number;
  rejected_candidate_count: number;
  filtered_noise_terms_count: number;
  rejected_noise_sample: string[];
  rejected_concepts: RejectedTrendCandidate[];
}

const VALID_AI_DOMAINS = new Set([
  "ai_capability",
  "alignment_and_safety",
  "compute_and_hardware",
  "governance_and_policy",
  "geopolitics_and_security",
  "economic_and_labor",
]);

const AI_CONTEXT_ANCHOR_REGEX =
  /\b(ai|artificial intelligence|agi|asi|superintelligence|llm|llms|language model|foundation model|machine learning|deep learning|neural|transformer|alignment|interpretability|agentic|autonomous agent|robotics|compute|gpu|tpu|semiconductor|reinforcement learning)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAliasRegex(alias: string): RegExp {
  const escaped = escapeRegex(alias.toLowerCase()).replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
}

const COMPILED_ONTOLOGY = AI_CONCEPT_ONTOLOGY.map((concept) => ({
  ...concept,
  compiledAliases: concept.aliases.map((alias) => ({
    alias,
    regex: buildAliasRegex(alias),
  })),
}));

const ALL_ONTOLOGY_TOKENS = new Set<string>();
for (const concept of AI_CONCEPT_ONTOLOGY) {
  for (const alias of concept.aliases) {
    for (const tok of alias.toLowerCase().match(/[a-z0-9_]+/g) ?? []) {
      ALL_ONTOLOGY_TOKENS.add(tok);
    }
  }
}

function hasAiDomainContext(sig: SignalRecord): boolean {
  if (sig.classification !== "general_weak_signal") return true;
  if (sig.relevance_score >= 0.25) return true;
  return AI_CONTEXT_ANCHOR_REGEX.test(`${sig.title} ${sig.content}`);
}

export function validateThematicTrend(params: {
  concept: CanonicalAiConcept;
  matchedSignals: SignalRecord[];
  matchedAliases: string[];
  totalSignals: number;
  minOccurrences: number;
}):
  | { valid: true; trend: ValidatedTrend }
  | { valid: false; rejection: RejectedTrendCandidate } {
  const { concept, matchedSignals, matchedAliases, totalSignals, minOccurrences } = params;
  const signalCount = matchedSignals.length;
  const meanRelevance =
    signalCount > 0
      ? Math.round(
          (matchedSignals.reduce((acc, s) => acc + s.relevance_score, 0) / signalCount) *
            10000
        ) / 10000
      : 0;

  if (!VALID_AI_DOMAINS.has(concept.domain) || concept.specificity < 0.8) {
    return {
      valid: false,
      rejection: {
        topic: concept.label,
        domain_dimension: concept.domain,
        signal_count: signalCount,
        mean_relevance: meanRelevance,
        reason: "Insufficient AI/AGI/ASI domain specificity (< 0.80).",
      },
    };
  }

  if (signalCount < minOccurrences) {
    return {
      valid: false,
      rejection: {
        topic: concept.label,
        domain_dimension: concept.domain,
        signal_count: signalCount,
        mean_relevance: meanRelevance,
        reason: `Below recurrence threshold (${signalCount} < ${minOccurrences} signals).`,
      },
    };
  }

  const aiContextSignals = matchedSignals.filter(hasAiDomainContext);
  if (aiContextSignals.length === 0 || aiContextSignals.length / signalCount < 0.5) {
    return {
      valid: false,
      rejection: {
        topic: concept.label,
        domain_dimension: concept.domain,
        signal_count: signalCount,
        mean_relevance: meanRelevance,
        reason: "Matched corpus items lack confirmed AI/AGI/ASI domain context.",
      },
    };
  }

  if (meanRelevance < 0.25) {
    return {
      valid: false,
      rejection: {
        topic: concept.label,
        domain_dimension: concept.domain,
        signal_count: signalCount,
        mean_relevance: meanRelevance,
        reason: `Mean signal relevance below floor (${meanRelevance.toFixed(2)} < 0.25).`,
      },
    };
  }

  const distinctSources = new Set(matchedSignals.map((s) => s.source_name));
  const sourceFactor = Math.min(1, distinctSources.size / 3);
  const validationScore =
    Math.round(
      Math.max(
        0,
        Math.min(
          1,
          0.45 * concept.specificity + 0.35 * meanRelevance + 0.2 * sourceFactor
        )
      ) * 10000
    ) / 10000;

  if (validationScore < 0.65) {
    return {
      valid: false,
      rejection: {
        topic: concept.label,
        domain_dimension: concept.domain,
        signal_count: signalCount,
        mean_relevance: meanRelevance,
        reason: `Composite validation score below threshold (${validationScore.toFixed(2)} < 0.65).`,
      },
    };
  }

  const cats = new Map<string, number>();
  for (const s of matchedSignals) {
    cats.set(s.classification, (cats.get(s.classification) ?? 0) + 1);
  }
  const sortedCats = [...cats.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  return {
    valid: true,
    trend: {
      concept_id: concept.id,
      topic: concept.label,
      domain_dimension: concept.domain,
      signal_count: signalCount,
      source_count: distinctSources.size,
      share: Math.round((signalCount / Math.max(1, totalSignals)) * 10000) / 10000,
      mean_relevance: meanRelevance,
      validation_score: validationScore,
      validation_status: "validated",
      matched_aliases: matchedAliases.slice(0, 6),
      classifications: sortedCats,
    },
  };
}

export function detectValidatedTrendsReport(
  signals: SignalRecord[],
  minOccurrences = 2,
  maxTrends = 12
): {
  trends: ValidatedTrend[];
  validation: TrendValidationSummary;
} {
  if (signals.length === 0) {
    return {
      trends: [],
      validation: {
        validator_name: "ThematicTrendValidator",
        total_signals_analyzed: 0,
        ontology_concepts_checked: COMPILED_ONTOLOGY.length,
        validated_count: 0,
        rejected_candidate_count: 0,
        filtered_noise_terms_count: 0,
        rejected_noise_sample: [],
        rejected_concepts: [],
      },
    };
  }

  const conceptHits = new Map<
    string,
    { signalIndices: number[]; aliases: Set<string> }
  >();
  const rawTokenCounts = new Map<string, number>();

  signals.forEach((sig, idx) => {
    const text = `${sig.title} ${sig.content}`.toLowerCase();

    for (const concept of COMPILED_ONTOLOGY) {
      const matchedHere: string[] = [];
      for (const item of concept.compiledAliases) {
        if (item.regex.test(text)) {
          matchedHere.push(item.alias);
        }
      }
      if (matchedHere.length > 0) {
        const entry = conceptHits.get(concept.id) ?? {
          signalIndices: [],
          aliases: new Set<string>(),
        };
        entry.signalIndices.push(idx);
        for (const a of matchedHere) entry.aliases.add(a);
        conceptHits.set(concept.id, entry);
      }
    }

    const rawTokens = new Set(text.match(/[a-z][a-z0-9_]{2,}/g) ?? []);
    for (const tok of rawTokens) {
      if (!ALL_ONTOLOGY_TOKENS.has(tok)) {
        rawTokenCounts.set(tok, (rawTokenCounts.get(tok) ?? 0) + 1);
      }
    }
  });

  const validatedTrends: ValidatedTrend[] = [];
  const rejectedConcepts: RejectedTrendCandidate[] = [];

  for (const concept of COMPILED_ONTOLOGY) {
    const hit = conceptHits.get(concept.id);
    if (!hit || hit.signalIndices.length === 0) continue;
    const matchedSignals = hit.signalIndices.map((i) => signals[i]);
    const verdict = validateThematicTrend({
      concept,
      matchedSignals,
      matchedAliases: [...hit.aliases],
      totalSignals: signals.length,
      minOccurrences,
    });
    if (verdict.valid) {
      validatedTrends.push(verdict.trend);
    } else {
      rejectedConcepts.push(verdict.rejection);
    }
  }

  validatedTrends.sort(
    (a, b) =>
      b.signal_count - a.signal_count ||
      b.validation_score - a.validation_score ||
      b.mean_relevance - a.mean_relevance
  );

  const frequentNoiseTokens = [...rawTokenCounts.entries()]
    .filter(([, count]) => count >= minOccurrences)
    .sort((a, b) => b[1] - a[1]);

  const stopwordOrGenericSample = frequentNoiseTokens
    .filter(([tok]) => STOPWORDS.has(tok) || tok.length <= 4)
    .slice(0, 8)
    .map(([tok]) => tok);

  const fallbackSample =
    stopwordOrGenericSample.length > 0
      ? stopwordOrGenericSample
      : frequentNoiseTokens.slice(0, 8).map(([tok]) => tok);

  const trimmedTrends = validatedTrends.slice(0, maxTrends);

  return {
    trends: trimmedTrends,
    validation: {
      validator_name: "ThematicTrendValidator",
      total_signals_analyzed: signals.length,
      ontology_concepts_checked: COMPILED_ONTOLOGY.length,
      validated_count: trimmedTrends.length,
      rejected_candidate_count: rejectedConcepts.length,
      filtered_noise_terms_count: frequentNoiseTokens.length,
      rejected_noise_sample: fallbackSample,
      rejected_concepts: rejectedConcepts.slice(0, 6),
    },
  };
}

export function detectSignalTrends(
  signals: SignalRecord[],
  minOccurrences = 2,
  maxTrends = 12
): ValidatedTrend[] {
  return detectValidatedTrendsReport(signals, minOccurrences, maxTrends).trends;
}
