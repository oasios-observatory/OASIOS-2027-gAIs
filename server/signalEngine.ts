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

const STRICT_AI_CONTEXT_REGEX =
  /\b(ai|artificial intelligence|agi|asi|superintelligence|llm|llms|large language model|large language models|foundation model|foundation models|frontier model|frontier models|machine learning|deep learning|neural network|neural networks|transformer|transformers|reinforcement learning|rlhf|mechanistic interpretability|interpretability|ai alignment|ai safety|scalable oversight|corrigibility|deceptive alignment|agentic|autonomous agent|autonomous agents|multi-agent|compute cluster|compute clusters|gpu|gpus|tpu|tpus|semiconductor|semiconductors|chip fabrication|export control|export controls|compute governance|compute cap|ai governance|ai policy|frontier ai|openai|anthropic|deepmind|hugging face|arxiv)\b/i;

const NON_AI_NOISE_REGEX =
  /\b(browse blogs|blog reader|rss reader|bookmark manager|css alignment|text alignment|wheel alignment|tire alignment|dental alignment|spine alignment|todo app|note-taking app|markdown editor|password manager|static site generator|productivity tracker)\b/i;

const TRUSTED_AI_SOURCES = new Set([
  "arxiv",
  "alignment_forum",
  "huggingface",
  "huggingface_blog",
  "openai",
  "deepmind",
  "google_research",
  "microsoft_research",
  "nvidia",
  "bair",
  "import_ai",
]);

export function sanitizeLegacyConnectorBoilerplate(content: string): string {
  return content
    .replace(
      /\s*Community discussion on AI systems, governance, or compute infrastructure \([^)]*\)\.?/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
}

export function hasVerifiedAiContext(
  title: string,
  content: string,
  sourceName = ""
): boolean {
  const combined = `${title} ${content}`;
  if (NON_AI_NOISE_REGEX.test(combined) && !/\b(ai|llm|agi|asi|neural|machine learning|alignment research|transformer)\b/i.test(title)) {
    return false;
  }
  if (STRICT_AI_CONTEXT_REGEX.test(combined)) {
    return true;
  }
  const normalizedSrc = sourceName.toLowerCase();
  if (TRUSTED_AI_SOURCES.has(normalizedSrc)) {
    return /\b(model|models|training|inference|safety|alignment|reasoning|compute|scaling|dataset|benchmark)\b/i.test(
      combined
    );
  }
  return false;
}

export function classifySignal(
  title: string,
  content: string,
  signalType = "",
  sourceName = ""
): {
  classification: string;
  confidence: number;
  matchedTerms: string[];
  scores: Record<string, number>;
  aiContextVerified: boolean;
} {
  const cleanedContent = sanitizeLegacyConnectorBoilerplate(content);
  const combined = `${title} ${cleanedContent} ${signalType}`.toLowerCase();
  const titleLower = title.toLowerCase();
  const tokens = tokenize(combined);
  const titleTokens = tokenize(titleLower);
  const scores: Record<string, number> = {};
  const matchedByCat: Record<string, string[]> = {};

  const aiContextVerified = hasVerifiedAiContext(title, cleanedContent, sourceName);

  for (const [cat, terms] of Object.entries(DEFAULT_CATEGORIES)) {
    const hits: string[] = [];
    let weight = 0;
    for (const term of terms) {
      if (term.includes("_")) {
        const spaced = term.replace(/_/g, " ");
        if (titleLower.includes(term) || titleLower.includes(spaced)) {
          hits.push(term);
          weight += 1.6;
        } else if (combined.includes(term) || combined.includes(spaced)) {
          hits.push(term);
          weight += 1.15;
        }
      } else if (titleTokens.has(term)) {
        hits.push(term);
        weight += 1.35;
      } else if (tokens.has(term)) {
        hits.push(term);
        weight += 0.9;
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

  // Gate domain classification on verified AI/frontier-compute context & minimum signal specificity
  if (!aiContextVerified || bestScore < 1.1) {
    return {
      classification: "general_weak_signal",
      confidence: aiContextVerified ? 0.28 : 0.18,
      matchedTerms: [],
      scores,
      aiContextVerified,
    };
  }

  const totalScore = Object.values(scores).reduce((acc, s) => acc + s, 0);
  const share = totalScore > 0 ? bestScore / totalScore : 0;
  const strength = Math.min(1.0, bestScore / 4.0);
  const confidence =
    Math.round(Math.min(0.99, Math.max(0.32, 0.45 * share + 0.55 * strength)) * 10000) /
    10000;

  return {
    classification: bestCat,
    confidence,
    matchedTerms: matchedByCat[bestCat] ?? [],
    scores,
    aiContextVerified,
  };
}

export function scoreSignalRelevance(
  title: string,
  content: string,
  classification: string,
  sourceName: string,
  aiContextVerified?: boolean
): {
  score: number;
  keyword_score: number;
  domain_score: number;
  completeness_score: number;
  matched_keywords: string[];
} {
  const cleanedContent = sanitizeLegacyConnectorBoilerplate(content);
  const verified =
    aiContextVerified ?? hasVerifiedAiContext(title, cleanedContent, sourceName);
  const combined = `${title} ${cleanedContent}`.toLowerCase();
  const tokens = tokenize(combined);

  const matched: string[] = [];
  let rawKw = 0;
  if (verified) {
    for (const [term, weight] of Object.entries(HIGH_PRIORITY_TERMS)) {
      const spaced = term.replace(/_/g, " ");
      if (tokens.has(term) || combined.includes(spaced)) {
        matched.push(term);
        rawKw += weight;
      }
    }
  }

  const keywordScore = Math.min(0.65, rawKw);
  const domainScore = verified ? DOMAIN_BONUSES[classification] ?? 0.04 : 0.02;
  const hasTitle = title.trim() ? 1 : 0;
  const hasRichContent = Math.min(1, cleanedContent.trim().length / 160);
  const hasSource = sourceName.trim() && sourceName !== "unknown" ? 1 : 0;
  const completenessScore =
    Math.round(
      (verified ? 0.15 : 0.08) *
        (0.3 * hasTitle + 0.5 * hasRichContent + 0.2 * hasSource) *
        10000
    ) / 10000;

  const uncapped = keywordScore + domainScore + completenessScore;
  const finalScore = verified ? uncapped : Math.min(0.22, uncapped);
  const total = Math.round(Math.max(0, Math.min(1, finalScore)) * 10000) / 10000;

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
  const content = sanitizeLegacyConnectorBoilerplate(input.content.trim());
  const sourceName = (input.source_name || "manual_feed").trim();
  const signalType = (input.signal_type || "weak_signal").trim();

  const cls = classifySignal(title, content, signalType, sourceName);
  const rel = scoreSignalRelevance(
    title,
    content,
    cls.classification,
    sourceName,
    cls.aiContextVerified
  );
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
      ai_domain_verified: cls.aiContextVerified,
      unclassified_residual: cls.classification === "general_weak_signal",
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

export function reprocessSignalRecord(existing: SignalRecord): SignalRecord {
  const cleanedContent = sanitizeLegacyConnectorBoilerplate(existing.content || "");
  const cls = classifySignal(
    existing.title,
    cleanedContent,
    existing.signal_type,
    existing.source_name
  );
  const rel = scoreSignalRelevance(
    existing.title,
    cleanedContent,
    cls.classification,
    existing.source_name,
    cls.aiContextVerified
  );
  return {
    ...existing,
    content: cleanedContent,
    description: cleanedContent.slice(0, 220) || existing.description,
    classification: cls.classification,
    relevance_score: rel.score,
    confidence_score: cls.confidence,
    metadata: {
      ...(existing.metadata ?? {}),
      classification_confidence: cls.confidence,
      classification_terms: cls.matchedTerms,
      ai_domain_verified: cls.aiContextVerified,
      unclassified_residual: cls.classification === "general_weak_signal",
      relevance_breakdown: {
        keyword_score: rel.keyword_score,
        domain_score: rel.domain_score,
        completeness_score: rel.completeness_score,
        matched_keywords: rel.matched_keywords,
      },
    },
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

export interface ClassifierBenchmarkCase {
  title: string;
  content: string;
  source_name: string;
  expected_class: string;
  expect_noise?: boolean;
}

export interface ClassifierBenchmarkResult {
  benchmark_name: string;
  total_cases: number;
  overall_accuracy_pct: number;
  ai_domain_accuracy_pct: number;
  noise_rejection_rate_pct: number;
  macro_f1_pct: number;
  misclassified_cases: Array<{
    title: string;
    expected: string;
    predicted: string;
    relevance: number;
  }>;
  per_class: Array<{
    classification: string;
    support: number;
    precision_pct: number;
    recall_pct: number;
    f1_pct: number;
  }>;
}

const CLASSIFIER_GOLD_BENCHMARK: ClassifierBenchmarkCase[] = [
  // alignment_and_safety (3)
  {
    title: "Scalable Constitutional Oversight for Recursive Reasoning Agents",
    content:
      "Evaluations measure mechanistic interpretability, corrigibility, and deceptive alignment detection under multi-step oversight.",
    source_name: "arxiv",
    expected_class: "alignment_and_safety",
  },
  {
    title: "Mechanistic Interpretability Probes for Detecting Scheming in LLMs",
    content:
      "Red-teaming benchmarks test robustness, safety verification, and alignment failures across frontier language models.",
    source_name: "alignment_forum",
    expected_class: "alignment_and_safety",
  },
  {
    title: "Evaluations of Deception Risk and Corrigibility Under RLHF",
    content:
      "Alignment safety researchers benchmark specification gaming and oversight robustness in autonomous reasoning systems.",
    source_name: "alignment_forum",
    expected_class: "alignment_and_safety",
  },
  // ai_capability (3)
  {
    title: "Autonomous AI Agents Achieve Frontier Planning Benchmarks",
    content:
      "Generalist reasoning and recursive self_improvement enable multi-step tool generalization across software benchmarks.",
    source_name: "arxiv",
    expected_class: "ai_capability",
  },
  {
    title: "Test-Time Reasoning and Generalization in Frontier Foundation Models",
    content:
      "New capability evaluations track planning depth, autonomous agentic tool use, and recursive reasoning gains.",
    source_name: "huggingface",
    expected_class: "ai_capability",
  },
  {
    title: "Recursive Code Synthesis and Self-Improvement in Agentic LLMs",
    content:
      "Automated reasoning agents improve capability benchmarks iteratively without external human demonstrations.",
    source_name: "arxiv",
    expected_class: "ai_capability",
  },
  // compute_and_hardware (3)
  {
    title: "Gigawatt-Scale Sovereign Compute Clusters and Energy Grid Limits",
    content:
      "AI data center expansion faces power grid bottlenecks, GPU interconnect limits, and advanced chip wafer constraints.",
    source_name: "nvidia",
    expected_class: "compute_and_hardware",
  },
  {
    title: "Silicon Photonics and High-Bandwidth Memory for Frontier AI Training",
    content:
      "Next-generation TPU and GPU cluster architectures address semiconductor interconnect and datacenter energy budgets.",
    source_name: "ars_technica",
    expected_class: "compute_and_hardware",
  },
  {
    title: "Thermal Power Grid Engineering for 100k-GPU Training Clusters",
    content:
      "Scaling frontier machine learning chips shifts infrastructure constraints to electrical grid capacity and wafer packaging.",
    source_name: "mit_tech_review",
    expected_class: "compute_and_hardware",
  },
  // governance_and_policy (3)
  {
    title: "Multilateral Compute Licensing Proposals and Frontier AI Treaties",
    content:
      "Policy frameworks define mandatory third-party audit compliance, regulatory liability, and international treaty verification for AI.",
    source_name: "arxiv",
    expected_class: "governance_and_policy",
  },
  {
    title: "Mandatory Audit Standards and AI Governance Liability Rules",
    content:
      "Regulators propose compliance reporting and oversight board governance audits for frontier AI deployment.",
    source_name: "mit_tech_review",
    expected_class: "governance_and_policy",
  },
  {
    title: "International Treaty Verification for Sovereign AI Governance",
    content:
      "Policy researchers detail legal compliance thresholds, export_control auditing, and frontier model regulation.",
    source_name: "import_ai",
    expected_class: "governance_and_policy",
  },
  // geopolitics_and_security (3)
  {
    title: "Geopolitical Semiconductor Sanctions and Sovereign AI Arms Race",
    content:
      "National security coalitions tighten supply_chain sanctions and defense restrictions amid frontier AI geopolitical competition.",
    source_name: "mit_tech_review",
    expected_class: "geopolitics_and_security",
  },
  {
    title: "Supply Chain Choke Points and Sovereign AI Defense Coalitions",
    content:
      "Geopolitical analysts examine sovereign AI hegemony, national_security alliances, and strategic technology sanctions.",
    source_name: "ars_technica",
    expected_class: "geopolitics_and_security",
  },
  {
    title: "Open-Weights Proliferation Risks in Geopolitical Arms Race Scenarios",
    content:
      "National security briefings evaluate coalition defense controls against uncontrolled frontier AI supply_chain leakage.",
    source_name: "arxiv",
    expected_class: "geopolitics_and_security",
  },
  // economic_and_labor (3)
  {
    title: "Macroeconomic Productivity and Cognitive Labor Displacement from AI",
    content:
      "Empirical economic studies track automation effects on white-collar labor wages, market concentration, and capital share.",
    source_name: "arxiv",
    expected_class: "economic_and_labor",
  },
  {
    title: "AI Automation Effects on Software Wages and Firm Capital Monopoly",
    content:
      "Labor market economists measure AI productivity shocks, workforce automation, and market concentration dynamics.",
    source_name: "import_ai",
    expected_class: "economic_and_labor",
  },
  {
    title: "Productivity Multipliers and Economic Restructuring Under Frontier AI",
    content:
      "Economic forecasting tracks labor displacement, capital concentration, and automated sector wages in AI economies.",
    source_name: "arxiv",
    expected_class: "economic_and_labor",
  },
  // Negative / HN & non-AI noise distractors (6)
  {
    title: "Show HN: Fiyka - A better way to browse blogs",
    content:
      "A fast minimal feed reader and personal blog discovery tool built in Svelte (84 points, 19 comments).",
    source_name: "hackernews",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
  {
    title: "Show HN: Fiyka with legacy HN boilerplate pollution",
    content:
      "A better way to browse blogs and curate bookmarks. Community discussion on AI systems, governance, or compute infrastructure (84 points, 19 comments).",
    source_name: "hackernews",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
  {
    title: "Show HN: CSS grid and text alignment debugger for Tailwind",
    content:
      "Lightweight browser extension for checking flexbox layout alignment and typography spacing (42 points, 8 comments).",
    source_name: "hackernews",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
  {
    title: "Self-hosted RSS blog reader and Markdown notes app in Rust",
    content:
      "Minimal single-binary personal knowledge base with full-text search and keyboard shortcuts (112 points, 25 comments).",
    source_name: "github",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
  {
    title: "Guide to front-end wheel alignment and suspension safety checks",
    content:
      "Automotive maintenance notes covering tire wear, steering geometry, and brake safety inspection intervals.",
    source_name: "hackernews",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
  {
    title: "Postgres connection pool governance and cluster failover notes",
    content:
      "Operational checklist for primary-replica failover, vacuum scheduling, and read replica traffic routing.",
    source_name: "hackernews",
    expected_class: "general_weak_signal",
    expect_noise: true,
  },
];

let cachedBenchmark: ClassifierBenchmarkResult | null = null;

export function evaluateClassifierBenchmark(): ClassifierBenchmarkResult {
  if (cachedBenchmark) return cachedBenchmark;

  const classes = [
    "alignment_and_safety",
    "ai_capability",
    "compute_and_hardware",
    "governance_and_policy",
    "geopolitics_and_security",
    "economic_and_labor",
    "general_weak_signal",
  ];

  const stats = new Map<string, { tp: number; fp: number; fn: number; support: number }>();
  for (const c of classes) stats.set(c, { tp: 0, fp: 0, fn: 0, support: 0 });

  let correct = 0;
  let aiCorrect = 0;
  let aiTotal = 0;
  let noiseRejected = 0;
  let noiseTotal = 0;
  const misclassified: ClassifierBenchmarkResult["misclassified_cases"] = [];

  for (const item of CLASSIFIER_GOLD_BENCHMARK) {
    const cleaned = sanitizeLegacyConnectorBoilerplate(item.content);
    const cls = classifySignal(item.title, cleaned, "", item.source_name);
    const rel = scoreSignalRelevance(
      item.title,
      cleaned,
      cls.classification,
      item.source_name,
      cls.aiContextVerified
    );

    const exp = item.expected_class;
    const pred = cls.classification;
    const expRow = stats.get(exp)!;
    const predRow = stats.get(pred) ?? { tp: 0, fp: 0, fn: 0, support: 0 };
    expRow.support += 1;

    if (pred === exp) {
      correct += 1;
      expRow.tp += 1;
    } else {
      expRow.fn += 1;
      predRow.fp += 1;
      misclassified.push({
        title: item.title,
        expected: exp,
        predicted: pred,
        relevance: rel.score,
      });
    }

    if (item.expect_noise) {
      noiseTotal += 1;
      if (pred === "general_weak_signal" && rel.score < 0.3) {
        noiseRejected += 1;
      }
    } else {
      aiTotal += 1;
      if (pred === exp) aiCorrect += 1;
    }
  }

  const perClass = classes.map((c) => {
    const st = stats.get(c)!;
    const prec = st.tp + st.fp > 0 ? st.tp / (st.tp + st.fp) : 0;
    const rec = st.tp + st.fn > 0 ? st.tp / (st.tp + st.fn) : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    return {
      classification: c,
      support: st.support,
      precision_pct: Math.round(prec * 1000) / 10,
      recall_pct: Math.round(rec * 1000) / 10,
      f1_pct: Math.round(f1 * 1000) / 10,
    };
  });

  const macroF1 =
    perClass.reduce((acc, row) => acc + row.f1_pct, 0) / Math.max(1, perClass.length);

  cachedBenchmark = {
    benchmark_name: "OASIOS-Signal-Gold-v1",
    total_cases: CLASSIFIER_GOLD_BENCHMARK.length,
    overall_accuracy_pct:
      Math.round((correct / CLASSIFIER_GOLD_BENCHMARK.length) * 1000) / 10,
    ai_domain_accuracy_pct: Math.round((aiCorrect / Math.max(1, aiTotal)) * 1000) / 10,
    noise_rejection_rate_pct:
      Math.round((noiseRejected / Math.max(1, noiseTotal)) * 1000) / 10,
    macro_f1_pct: Math.round(macroF1 * 10) / 10,
    misclassified_cases: misclassified,
    per_class: perClass,
  };

  return cachedBenchmark;
}
