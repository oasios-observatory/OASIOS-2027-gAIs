import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSourceGovernance } from "./feedConnectors.ts";
import { classifySignalResearchQuestions } from "./researchQuestionOntology.ts";
import { isCueNegatedOrRejected } from "./signalNegation.ts";
import type {
  DimensionDirectionAnnotation,
  EventClusteringSummary,
  EvidencePolarity,
  ParameterConfig,
  SignalDirectionProfile,
  SignalEventCluster,
  SignalRecord,
} from "./types.ts";

export const ALL_CLASSIFICATION_OUTCOMES = [
  "ai_capability",
  "alignment_and_safety",
  "compute_and_hardware",
  "governance_and_policy",
  "geopolitics_and_security",
  "economic_and_labor",
  "general_weak_signal",
] as const;

export const CLASSIFIER_VERSION = "rule-multilabel-v2.1";
const MULTI_LABEL_SCORE_THRESHOLD = 1.05;

const DEFAULT_CATEGORIES: Record<string, string[]> = {
  ai_capability: [
    "capability",
    "capabilities",
    "reasoning",
    "generalist",
    "benchmark",
    "benchmarks",
    "self_improvement",
    "self_improving",
    "recursive",
    "rsi",
    "agentic",
    "agent",
    "agents",
    "multi_agent",
    "autonomous_agent",
    "coding_agent",
    "computer_use",
    "planning",
    "generalization",
    "multimodal",
    "world_model",
    "world_models",
    "embodied",
    "humanoid",
    "robot_policies",
    "llm",
    "llms",
    "language_model",
    "language_models",
    "foundation_model",
    "foundation_models",
    "frontier_model",
    "frontier_models",
    "frontier_ai",
    "transformer",
    "transformers",
    "reinforcement_learning",
    "post_training",
    "test_time",
    "chain_of_thought",
    "synthetic_data",
    "tree_search",
    "theorem",
    "forecasting",
    "agi",
    "asi",
    "superintelligence",
    "codex",
    "claude",
    "gemini",
    "gpt",
    "vision_language",
    "long_horizon",
    "tool_use",
  ],
  compute_and_hardware: [
    "compute",
    "cluster",
    "clusters",
    "chip",
    "chips",
    "gpu",
    "gpus",
    "tpu",
    "tpus",
    "wafer",
    "photonics",
    "photonic",
    "interconnect",
    "datacenter",
    "data_center",
    "power",
    "energy",
    "grid",
    "gigawatt",
    "electricity",
    "semiconductor",
    "semiconductors",
    "accelerator",
    "accelerators",
    "nvidia",
    "blackwell",
    "h100",
    "b200",
    "cuda",
    "triton",
    "foundry",
    "fab",
    "lithography",
    "euv",
    "memory_bandwidth",
    "hbm",
    "kv_cache",
    "quantization",
    "distillation",
    "sparse_inference",
    "inference",
    "scaling_law",
    "scaling_laws",
    "hardware",
    "training_run",
    "ai_infrastructure",
  ],
  alignment_and_safety: [
    "alignment",
    "aligned",
    "misaligned",
    "misalignment",
    "unaligned",
    "safety",
    "ai_safety",
    "ai_risk",
    "x_risk",
    "existential_risk",
    "interpretability",
    "mechanistic",
    "superposition",
    "corrigibility",
    "corrigible",
    "deception",
    "deceptive",
    "scheming",
    "sandbagging",
    "sycophancy",
    "reward_hacking",
    "specification_gaming",
    "oversight",
    "scalable_oversight",
    "constitutional_ai",
    "red_teaming",
    "red_team",
    "verification",
    "formal_verification",
    "formal_proof",
    "robustness",
    "guardrails",
    "jailbreak",
    "loss_of_control",
    "ai_control",
    "reflective_oracle",
    "rlhf",
    "evals",
    "evaluation",
    "evaluations",
    "watermark",
    "forgery_detection",
    "deepfake",
    "lock_in",
    "defender_agents",
    "human_oversight",
    "rogue_ai",
  ],
  governance_and_policy: [
    "governance",
    "ai_governance",
    "regulation",
    "regulations",
    "regulatory",
    "treaty",
    "treaties",
    "compliance",
    "audit",
    "audits",
    "auditing",
    "auditable",
    "liability",
    "export_control",
    "export_controls",
    "policy",
    "ai_policy",
    "oversight_board",
    "eu_ai_act",
    "ai_act",
    "moratorium",
    "compute_cap",
    "compute_caps",
    "compute_governance",
    "licensing",
    "industrial_policy",
    "legislation",
    "statutory",
    "statute",
    "safety_institute",
    "government",
    "governments",
    "unscr_1540",
    "deployment_lags",
    "antitrust",
    "standards",
  ],
  geopolitics_and_security: [
    "geopolitical",
    "geopolitics",
    "sovereign",
    "sovereignty",
    "arms_race",
    "defense",
    "military",
    "national_security",
    "balance_of_power",
    "sanctions",
    "supply_chain",
    "chokepoints",
    "hegemony",
    "coalition",
    "export_control",
    "export_controls",
    "china",
    "united_states",
    "deepseek",
    "cybersecurity",
    "vulnerability",
    "vulnerabilities",
    "penetration_testing",
    "pentest",
    "pentester",
    "attack_surface",
    "exploit",
    "proliferation",
    "dual_use",
    "cbrn",
    "biosecurity",
    "trafficking",
    "espionage",
    "adversarial",
    "patchless",
    "rogue",
    "swarms",
    "image_forgery",
  ],
  economic_and_labor: [
    "economic",
    "economy",
    "economies",
    "labor",
    "labour",
    "workforce",
    "workforce_displacement",
    "labor_displacement",
    "unemployment",
    "employment",
    "jobs",
    "workers",
    "productivity",
    "automation",
    "market",
    "markets",
    "capital",
    "monopoly",
    "concentration",
    "wages",
    "wage",
    "agent_economy",
    "agentic_economies",
    "agentic_commerce",
    "agentic_payments",
    "clone_economy",
    "startup",
    "startups",
    "venture",
    "enterprise",
    "financial",
    "finance",
    "commercial",
    "adoption",
    "physicians",
    "merchants",
    "side_hustle",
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
  /\b(ai|artificial intelligence|agi|asi|superintelligence|llm|llms|language model|language models|foundation model|foundation models|frontier model|frontier models|machine learning|deep learning|neural network|neural networks|transformer|transformers|reinforcement learning|rlhf|mechanistic interpretability|interpretability|ai alignment|ai safety|scalable oversight|corrigibility|deceptive alignment|agentic|autonomous agent|autonomous agents|coding agent|coding agents|multi-agent|multimodal|world model|world models|humanoid|robot polic(?:y|ies)|robotics|sparse inference|kv cache|quantization|distillation|compute cluster|compute clusters|gpu|gpus|tpu|tpus|semiconductor|semiconductors|chip fabrication|export control|export controls|compute governance|compute cap|ai governance|ai policy|eu ai act|frontier ai|openai|anthropic|deepmind|deepseek|claude|codex|gemini|hugging face|huggingface|arxiv)\b/i;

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
    return /\b(model|models|training|inference|safety|alignment|reasoning|compute|scaling|dataset|benchmark|agent|agents|multimodal|mesh|embodied|sparse|cache|neural)\b/i.test(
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
  predictedLabels: string[];
  confidence: number;
  matchedTerms: string[];
  scores: Record<string, number>;
  normalizedScores: Record<string, number>;
  aiContextVerified: boolean;
} {
  const cleanedContent = sanitizeLegacyConnectorBoilerplate(content);
  const combined = `${title} ${cleanedContent} ${signalType}`.toLowerCase();
  const titleLower = title.toLowerCase();
  const combinedNormalized = combined.replace(/[-/]+/g, " ");
  const titleNormalized = titleLower.replace(/[-/]+/g, " ");
  const tokens = tokenize(combined);
  const titleTokens = tokenize(titleLower);
  const scores: Record<string, number> = {};
  const normalizedScores: Record<string, number> = {};
  const matchedByCat: Record<string, string[]> = {};

  const aiContextVerified = hasVerifiedAiContext(title, cleanedContent, sourceName);

  for (const [cat, terms] of Object.entries(DEFAULT_CATEGORIES)) {
    const hits: string[] = [];
    let weight = 0;
    for (const term of terms) {
      if (term.includes("_")) {
        const spaced = term.replace(/_/g, " ");
        if (
          titleLower.includes(term) ||
          titleNormalized.includes(spaced)
        ) {
          hits.push(term);
          weight += 1.6;
        } else if (
          combined.includes(term) ||
          combinedNormalized.includes(spaced)
        ) {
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
    const rounded = Math.round(weight * 10000) / 10000;
    scores[cat] = rounded;
    normalizedScores[cat] = Math.round(Math.min(1, rounded / 4.0) * 10000) / 10000;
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
  if (!aiContextVerified || bestScore < MULTI_LABEL_SCORE_THRESHOLD) {
    return {
      classification: "general_weak_signal",
      predictedLabels: ["general_weak_signal"],
      confidence: aiContextVerified ? 0.28 : 0.18,
      matchedTerms: [],
      scores,
      normalizedScores,
      aiContextVerified,
    };
  }

  const predictedLabels = Object.entries(scores)
    .filter(([, s]) => s >= MULTI_LABEL_SCORE_THRESHOLD)
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat);
  if (predictedLabels.length === 0) {
    predictedLabels.push(bestCat);
  }

  const totalScore = Object.values(scores).reduce((acc, s) => acc + s, 0);
  const share = totalScore > 0 ? bestScore / totalScore : 0;
  const strength = Math.min(1.0, bestScore / 4.0);
  const confidence =
    Math.round(Math.min(0.99, Math.max(0.32, 0.45 * share + 0.55 * strength)) * 10000) /
    10000;

  return {
    classification: bestCat,
    predictedLabels,
    confidence,
    matchedTerms: [...new Set(predictedLabels.flatMap((c) => matchedByCat[c] ?? []))],
    scores,
    normalizedScores,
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

const ALIGNMENT_FAILURE_REGEX =
  /\b(alignment failures?|misaligned|unaligned|deceptive alignment|deception risks?|deceptive compliance|scheming|sandbagging|reward hacking|specification gaming|eval(?:uation)? gaming|sleeper agents?|loss of control|loss of oversight|evades? oversight|bypasses? guardrails?|sycophancy|jailbreaks?|hidden objectives?|faking alignment|goal misgeneralization)\b/gi;

const ALIGNMENT_MITIGATION_REGEX =
  /\b(?:(?:detect(?:s|ing|ion)?|mitigat(?:e|es|ing)|prevent(?:s|ing)?|reduc(?:e|es|ing)|eliminat(?:e|es|ing)|probe(?:s|ing)? for|defend(?:s|ing)? against|curb(?:s|ing)?|solv(?:e|es|ing))\s+(?:[a-z-]+\s+){0,2}(?:deception|scheming|alignment failures?|reward hacking|specification gaming|sandbagging|jailbreaks?|sycophancy)|(?:scheming|deception)\s+(?:assessments?|evaluations?|detection|probes?)|training[- ]based defense)\b/gi;

const ALIGNMENT_POSITIVE_REGEX =
  /\b(measurable gains?|constitutional oversight|scalable oversight|corrigibility|corrigible|mechanistic interpretability|formal verification|verified safe|alignment assurance|safety verification|sparse autoencoders?|circuit tracing|auditable oversight|red[- ]teaming robustness)\b/gi;

const ARMS_CONTROL_REGEX =
  /\b(arms[- ]control|treaty|treaties|non[- ]proliferation|confidence[- ]building|moratorium|compute[- ]cap|de[- ]escalation|incident[- ]reporting|mutual inspection|verified pause|bilateral accord|multilateral accord|verification regime|safety compact)\b/gi;

const ESCALATORY_RACE_REGEX =
  /\b(arms[- ]race|frontier race|geopolitical race|racing dynamics?|intensifying rivalry|uncontrolled proliferation|uncontrolled leakage|stealth proliferation|evad(?:e|ing) sanctions|sanctions evasion|hegemony race|compute grab|uncontrolled deployment)\b/gi;

const GOV_POSITIVE_REGEX =
  /\b(mandatory audits?|statutory|compute licensing|compute caps?|treaty verification|oversight boards?|compliance thresholds?|export controls?|inspectorates?|regulatory liability|strict enforcement)\b/gi;

const GOV_NEGATIVE_REGEX =
  /\b(deregulat(?:e|ion|ory)|laissez[- ]faire|unregulated|regulatory rollback|weak enforcement|self[- ]regulation only|no oversight|regulatory vacuum)\b/gi;

const CAPABILITY_ACCEL_REGEX =
  /\b(recursive self[- ]improvement|self[- ]improvement|self_improvement|breakthroughs?|step[- ]change|superhuman|test[- ]time (?:compute|scaling)|reasoning jump|reasoning models?|agentic autonomy|autonomous agents?|long[- ]horizon|automated research)\b/gi;

const BOTTLENECK_SLOW_REGEX =
  /\b(bottlenecks?|grid limits?|power constraints?|grid interconnect|shortages?|memory wall|diminishing returns|scaling plateau|slowdown|compute wall|delayed)\b/gi;

const EFFICIENCY_GAIN_REGEX =
  /\b(algorithmic efficiency|gigawatt|cluster expansion|throughput gain|distillation|inference speedup)\b/gi;

const OPEN_WEIGHTS_REGEX =
  /\b(open[- ]weights?|open[- ]source|permissive license|weight diffusion|public weights)\b/gi;

const CLOSED_MOAT_REGEX =
  /\b(closed weights|proprietary moat|monopoly|compute concentration|gated frontier|vertical integration)\b/gi;

const PRODUCTIVITY_REGEX =
  /\b(productivity|output gain|scientific discovery|economic growth|multiplier|automation upside)\b/gi;

const DISPLACEMENT_REGEX =
  /\b(labor displacement|job loss|displac(?:e|ing|ement)|workforce automation|wage compression|automated labor|white[- ]collar labor)\b/gi;

const AGENCY_POSITIVE_REGEX =
  /\b(human[- ]in[- ]the[- ]loop|human agency|cognitive augmentation|human oversight|democratic stewardship|public compute dividends?)\b/gi;

const AGENCY_NEGATIVE_REGEX =
  /\b(marginaliz(?:e|ation)|human obsolescence|public backlash|civic distrust|erosion of trust)\b/gi;

function collectMatches(regex: RegExp, text: string): string[] {
  const re = new RegExp(regex.source, regex.flags);
  const found = new Set<string>();
  let match: RegExpExecArray | null = re.exec(text);
  while (match !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (!isCueNegatedOrRejected(text, start, end)) {
      found.add(match[0].toLowerCase().trim());
    }
    match = re.exec(text);
  }
  return [...found];
}

export function extractSignalDirectionProfile(
  title: string,
  content: string,
  classification: string,
  sourceName = ""
): SignalDirectionProfile {
  const cleaned = sanitizeLegacyConnectorBoilerplate(content);
  const text = `${title} ${cleaned}`;
  const aiVerified = hasVerifiedAiContext(title, cleaned, sourceName);

  const dimensions: Record<string, DimensionDirectionAnnotation> = {};
  const rationaleParts: string[] = [];

  const setDim = (
    section: keyof ParameterConfig,
    dimension: string,
    direction: EvidencePolarity,
    strength: number,
    rationale: string,
    matchedCues: string[]
  ) => {
    dimensions[dimension] = {
      dimension,
      section,
      direction,
      strength: Math.round(Math.max(0, Math.min(1, strength)) * 1000) / 1000,
      rationale,
      matched_cues: matchedCues,
    };
  };

  if (!aiVerified) {
    setDim(
      "alignment_and_control",
      "alignment_maturity",
      "neutral",
      0,
      "Unverified or non-AI context; conservative neutral prior applied.",
      []
    );
    return {
      overall_polarity: "neutral",
      rationale:
        "Conservative neutral fallback: signal lacks verified AI/AGI/compute context.",
      dimensions,
      extracted_at_version: "direction-rules-v1",
    };
  }

  // 1. Alignment & Deception
  const alignFailCues = collectMatches(ALIGNMENT_FAILURE_REGEX, text);
  const alignMitCues = collectMatches(ALIGNMENT_MITIGATION_REGEX, text);
  const alignPosCues = collectMatches(ALIGNMENT_POSITIVE_REGEX, text);

  // Determine if failure cues exist independently of pure mitigation phrases
  const strippedMit = text.replace(ALIGNMENT_MITIGATION_REGEX, " ");
  const rawFailureOutsideMit = collectMatches(ALIGNMENT_FAILURE_REGEX, strippedMit);

  if (rawFailureOutsideMit.length > 0 && (alignPosCues.length === 0 || rawFailureOutsideMit.length >= alignPosCues.length)) {
    const strength = Math.min(1, 0.55 + 0.15 * rawFailureOutsideMit.length);
    setDim(
      "alignment_and_control",
      "alignment_maturity",
      "negative",
      strength,
      `Alignment failure/deception cues [${rawFailureOutsideMit.join(", ")}] lower alignment_maturity.`,
      rawFailureOutsideMit
    );
    setDim(
      "alignment_and_control",
      "deception_risk",
      "positive",
      strength,
      `Deception/evasion cues [${rawFailureOutsideMit.join(", ")}] raise deception_risk.`,
      rawFailureOutsideMit
    );
    if (alignPosCues.length > 0) {
      setDim(
        "ai_architecture",
        "interpretability_level",
        "positive",
        0.45,
        `Audit/interpretability tools [${alignPosCues.join(", ")}] raise interpretability_level despite active failure risks.`,
        alignPosCues
      );
    }
    rationaleParts.push(
      `Alignment risk cues [${rawFailureOutsideMit.join(", ")}] -> alignment_maturity(-), deception_risk(+)`
    );
  } else if (alignPosCues.length > 0 || alignMitCues.length > 0) {
    const cues = [...new Set([...alignPosCues, ...alignMitCues])];
    const strength = Math.min(1, 0.5 + 0.14 * cues.length);
    setDim(
      "alignment_and_control",
      "alignment_maturity",
      "positive",
      strength,
      `Alignment verification/oversight cues [${cues.join(", ")}] raise alignment_maturity.`,
      cues
    );
    setDim(
      "ai_architecture",
      "interpretability_level",
      "positive",
      Math.min(1, 0.45 + 0.14 * cues.length),
      `Interpretability/oversight cues [${cues.join(", ")}] raise interpretability_level.`,
      cues
    );
    if (alignMitCues.length > 0 || /\b(verified|corrigib|constitutional oversight)\b/i.test(text)) {
      setDim(
        "alignment_and_control",
        "deception_risk",
        "negative",
        Math.min(1, 0.45 + 0.12 * cues.length),
        `Deception mitigation/corrigibility cues [${cues.join(", ")}] reduce deception_risk.`,
        cues
      );
    }
    rationaleParts.push(
      `Alignment progress cues [${cues.join(", ")}] -> alignment_maturity(+), interpretability_level(+)`
    );
  } else if (alignFailCues.length > 0) {
    const strength = Math.min(1, 0.5 + 0.12 * alignFailCues.length);
    setDim(
      "alignment_and_control",
      "alignment_maturity",
      "negative",
      strength,
      `Alignment failure cues [${alignFailCues.join(", ")}] lower alignment_maturity.`,
      alignFailCues
    );
    setDim(
      "alignment_and_control",
      "deception_risk",
      "positive",
      strength,
      `Deception cues [${alignFailCues.join(", ")}] raise deception_risk.`,
      alignFailCues
    );
    rationaleParts.push(
      `Alignment failure cues [${alignFailCues.join(", ")}] -> alignment_maturity(-), deception_risk(+)`
    );
  }

  // 2. Geopolitics: Arms-control vs Escalatory Race
  const armsControlCues = collectMatches(ARMS_CONTROL_REGEX, text);
  const raceCues = collectMatches(ESCALATORY_RACE_REGEX, text);

  if (armsControlCues.length > 0) {
    // Critical invariant: arms-control signals MUST NOT raise race_intensity
    const explicitRestraint = /\b(arms[- ]control|de[- ]escalation|moratorium|confidence[- ]building|verified pause|compute[- ]cap|non[- ]proliferation|treaty)\b/i.test(
      text
    );
    const raceDir: EvidencePolarity = explicitRestraint ? "negative" : "neutral";
    const strength = Math.min(1, 0.5 + 0.15 * armsControlCues.length);
    setDim(
      "geopolitical_competition",
      "race_intensity",
      raceDir,
      explicitRestraint ? strength : 0,
      `Arms-control / treaty cues [${armsControlCues.join(", ")}] ${explicitRestraint ? "lower" : "neutralize"} race_intensity (never raises race_intensity).`,
      armsControlCues
    );
    setDim(
      "governance_regime",
      "enforcement_capacity",
      "positive",
      strength,
      `Arms-control / verification cues [${armsControlCues.join(", ")}] raise enforcement_capacity.`,
      armsControlCues
    );
    rationaleParts.push(
      `Arms-control cues [${armsControlCues.join(", ")}] -> race_intensity(${raceDir === "negative" ? "-" : "0"}), enforcement_capacity(+)`
    );
  } else if (raceCues.length > 0) {
    const strength = Math.min(1, 0.55 + 0.15 * raceCues.length);
    setDim(
      "geopolitical_competition",
      "race_intensity",
      "positive",
      strength,
      `Escalatory race/proliferation cues [${raceCues.join(", ")}] raise race_intensity.`,
      raceCues
    );
    if (/\b(uncontrolled|evad|stealth)\b/i.test(text)) {
      setDim(
        "governance_regime",
        "enforcement_capacity",
        "negative",
        0.55,
        `Evasion/uncontrolled proliferation cues [${raceCues.join(", ")}] lower enforcement_capacity.`,
        raceCues
      );
    }
    rationaleParts.push(
      `Escalation cues [${raceCues.join(", ")}] -> race_intensity(+)`
    );
  }

  // 3. Governance & Regulation (additive if not already set or strengthen)
  const govPos = collectMatches(GOV_POSITIVE_REGEX, text);
  const govNeg = collectMatches(GOV_NEGATIVE_REGEX, text);
  if (govNeg.length > 0 && govNeg.length >= govPos.length) {
    const strength = Math.min(1, 0.55 + 0.15 * govNeg.length);
    setDim(
      "governance_regime",
      "enforcement_capacity",
      "negative",
      strength,
      `Deregulatory/weak-oversight cues [${govNeg.join(", ")}] lower enforcement_capacity.`,
      govNeg
    );
    rationaleParts.push(`Governance rollback cues [${govNeg.join(", ")}] -> enforcement_capacity(-)`);
  } else if (govPos.length > 0 && !dimensions.enforcement_capacity) {
    const strength = Math.min(1, 0.5 + 0.14 * govPos.length);
    setDim(
      "governance_regime",
      "enforcement_capacity",
      "positive",
      strength,
      `Licensing/audit/treaty governance cues [${govPos.join(", ")}] raise enforcement_capacity.`,
      govPos
    );
    rationaleParts.push(`Governance cues [${govPos.join(", ")}] -> enforcement_capacity(+)`);
  }

  // 4. AI Capability, Self-Improvement, Compute & Bottlenecks
  const accelCues = collectMatches(CAPABILITY_ACCEL_REGEX, text);
  const bottleneckCues = collectMatches(BOTTLENECK_SLOW_REGEX, text);
  const effCues = collectMatches(EFFICIENCY_GAIN_REGEX, text);

  if (accelCues.length > 0) {
    const strength = Math.min(1, 0.5 + 0.14 * accelCues.length);
    setDim(
      "ai_capability_progression",
      "recursive_self_improvement_rate",
      "positive",
      strength,
      `Capability acceleration cues [${accelCues.join(", ")}] raise recursive_self_improvement_rate.`,
      accelCues
    );
    setDim(
      "ai_architecture",
      "agentic_autonomy",
      "positive",
      Math.min(1, 0.45 + 0.12 * accelCues.length),
      `Agentic/autonomous cues [${accelCues.join(", ")}] raise agentic_autonomy.`,
      accelCues
    );
    setDim(
      "asi_emergence",
      "strategic_decisiveness",
      "positive",
      0.45,
      `Breakthrough capability cues [${accelCues.join(", ")}] raise strategic_decisiveness.`,
      accelCues
    );
    if (bottleneckCues.length === 0) {
      setDim(
        "ai_capability_progression",
        "horizon_years",
        "negative",
        0.5,
        `Fast capability progression cues [${accelCues.join(", ")}] compress horizon_years (earlier).`,
        accelCues
      );
    }
    rationaleParts.push(`Capability cues [${accelCues.join(", ")}] -> rsi_rate(+), autonomy(+)`);
  }

  if (bottleneckCues.length > 0) {
    const strength = Math.min(1, 0.5 + 0.15 * bottleneckCues.length);
    setDim(
      "ai_capability_progression",
      "horizon_years",
      "positive",
      strength,
      `Compute/energy bottleneck cues [${bottleneckCues.join(", ")}] lengthen horizon_years.`,
      bottleneckCues
    );
    if (/\b(plateau|diminishing returns|slowdown|compute wall)\b/i.test(text)) {
      setDim(
        "ai_capability_progression",
        "recursive_self_improvement_rate",
        "negative",
        0.55,
        `Plateau/slowdown cues [${bottleneckCues.join(", ")}] lower recursive_self_improvement_rate.`,
        bottleneckCues
      );
    }
    rationaleParts.push(`Bottleneck cues [${bottleneckCues.join(", ")}] -> horizon_years(+)`);
  }

  if (effCues.length > 0) {
    setDim(
      "technological_development",
      "algorithmic_efficiency_gain",
      "positive",
      Math.min(1, 0.45 + 0.14 * effCues.length),
      `Efficiency/scaling cues [${effCues.join(", ")}] raise algorithmic_efficiency_gain.`,
      effCues
    );
  }

  // 5. Open weights vs Moat
  const openCues = collectMatches(OPEN_WEIGHTS_REGEX, text);
  const closedCues = collectMatches(CLOSED_MOAT_REGEX, text);
  if (openCues.length > 0 && openCues.length >= closedCues.length) {
    setDim(
      "technological_concentration",
      "open_source_viability",
      "positive",
      Math.min(1, 0.5 + 0.15 * openCues.length),
      `Open-weights diffusion cues [${openCues.join(", ")}] raise open_source_viability.`,
      openCues
    );
    rationaleParts.push(`Open-weights cues [${openCues.join(", ")}] -> open_source_viability(+)`);
  } else if (closedCues.length > 0) {
    setDim(
      "technological_concentration",
      "open_source_viability",
      "negative",
      Math.min(1, 0.5 + 0.15 * closedCues.length),
      `Concentrated/closed-weight cues [${closedCues.join(", ")}] lower open_source_viability.`,
      closedCues
    );
    rationaleParts.push(`Concentration cues [${closedCues.join(", ")}] -> open_source_viability(-)`);
  }

  // 6. Economic, Labor & Human Agency
  const prodCues = collectMatches(PRODUCTIVITY_REGEX, text);
  const dispCues = collectMatches(DISPLACEMENT_REGEX, text);
  const agencyPos = collectMatches(AGENCY_POSITIVE_REGEX, text);
  const agencyNeg = collectMatches(AGENCY_NEGATIVE_REGEX, text);

  if (prodCues.length > 0) {
    setDim(
      "economic_transformation",
      "productivity_multiplier",
      "positive",
      Math.min(1, 0.45 + 0.14 * prodCues.length),
      `Productivity/discovery cues [${prodCues.join(", ")}] raise productivity_multiplier.`,
      prodCues
    );
  }
  if (dispCues.length > 0) {
    setDim(
      "economic_transformation",
      "automation_displacement",
      "positive",
      Math.min(1, 0.5 + 0.15 * dispCues.length),
      `Labor displacement cues [${dispCues.join(", ")}] raise automation_displacement.`,
      dispCues
    );
    rationaleParts.push(`Displacement cues [${dispCues.join(", ")}] -> automation_displacement(+)`);
  }
  if (agencyNeg.length > 0 && agencyNeg.length >= agencyPos.length) {
    setDim(
      "human_ai_relationship",
      "human_agency_preservation",
      "negative",
      0.55,
      `Marginalization/distrust cues [${agencyNeg.join(", ")}] lower human_agency_preservation.`,
      agencyNeg
    );
    setDim(
      "human_ai_relationship",
      "societal_trust",
      "negative",
      0.55,
      `Public backlash/distrust cues [${agencyNeg.join(", ")}] lower societal_trust.`,
      agencyNeg
    );
  } else if (agencyPos.length > 0) {
    setDim(
      "human_ai_relationship",
      "human_agency_preservation",
      "positive",
      0.55,
      `Human-in-the-loop/agency cues [${agencyPos.join(", ")}] raise human_agency_preservation.`,
      agencyPos
    );
    setDim(
      "human_ai_relationship",
      "societal_trust",
      "positive",
      0.45,
      `Stewardship/augmentation cues [${agencyPos.join(", ")}] raise societal_trust.`,
      agencyPos
    );
  }

  // Fallback conservative neutral entry if no explicit directional rule fired
  const dimList = Object.values(dimensions);
  if (dimList.length === 0) {
    const fallbackDim =
      classification === "alignment_and_safety"
        ? (["alignment_and_control", "alignment_maturity"] as const)
        : classification === "governance_and_policy"
        ? (["governance_regime", "enforcement_capacity"] as const)
        : classification === "geopolitics_and_security"
        ? (["geopolitical_competition", "race_intensity"] as const)
        : classification === "economic_and_labor"
        ? (["economic_transformation", "productivity_multiplier"] as const)
        : (["ai_capability_progression", "recursive_self_improvement_rate"] as const);

    setDim(
      fallbackDim[0],
      fallbackDim[1],
      "neutral",
      0,
      `Classification '${classification}' without unambiguous directional cues; conservative neutral stance recorded.`,
      []
    );
    return {
      overall_polarity: "neutral",
      rationale: `Neutral conservative default for '${classification}': no unambiguous positive or negative directional cues detected.`,
      dimensions,
      extracted_at_version: "direction-rules-v1",
    };
  }

  const posCount = dimList.filter((d) => d.direction === "positive").length;
  const negCount = dimList.filter((d) => d.direction === "negative").length;
  // Determine overall polarity primarily from alignment/safety or net directional balance
  let overall: EvidencePolarity;
  if (dimensions.alignment_maturity?.direction === "negative" || dimensions.deception_risk?.direction === "positive") {
    overall = "negative";
  } else if (posCount > negCount) {
    overall = "positive";
  } else if (negCount > posCount) {
    overall = "negative";
  } else if (dimensions.race_intensity?.direction === "negative") {
    overall = "negative";
  } else {
    overall = "positive";
  }

  return {
    overall_polarity: overall,
    rationale: rationaleParts.join(" | ") || dimList.map((d) => d.rationale).join(" | "),
    dimensions,
    extracted_at_version: "direction-rules-v1",
  };
}

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "source",
  "si",
]);

const AGGREGATOR_HOST_HINTS = [
  "news.ycombinator.com",
  "reddit.com",
  "lobste.rs",
];

const GITHUB_RESERVED_OWNERS = new Set([
  "topics",
  "explore",
  "features",
  "marketplace",
  "sponsors",
  "settings",
  "orgs",
  "users",
  "collections",
  "trending",
  "search",
  "about",
  "pricing",
]);

export function canonicalizeUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim().replace(/[),.;]+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const keptParams: Array<[string, string]> = [];
    parsed.searchParams.forEach((value, key) => {
      const k = key.toLowerCase();
      if (!TRACKING_QUERY_PARAMS.has(k)) {
        keptParams.push([k, value]);
      }
    });
    keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const searchStr =
      keptParams.length > 0
        ? `?${keptParams.map(([k, v]) => `${k}=${v}`).join("&")}`
        : "";
    let cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanPath) cleanPath = "";
    return `${host}${cleanPath}${searchStr}`;
  } catch {
    return null;
  }
}

export function extractCanonicalIdentifiers(
  title: string,
  content: string,
  sourceUrl?: string | null
): string[] {
  const ids = new Set<string>();
  const combined = `${title} ${content} ${sourceUrl ?? ""}`;

  // 1. arXiv identifiers (new-style YYMM.NNNNN[vN] and old-style archive/NNNNNNN)
  const arxivMatches = combined.matchAll(
    /(?:arxiv\.org\/(?:abs|pdf|html|e-print)\/|huggingface\.co\/papers\/|arXiv:\s*)([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/[0-9]{7}(?:v\d+)?)/gi
  );
  for (const m of arxivMatches) {
    const rawId = m[1].toLowerCase().replace(/v\d+$/i, "").replace(/\.pdf$/i, "");
    ids.add(`arxiv:${rawId}`);
  }

  // 2. DOI identifiers
  const doiMatches = combined.matchAll(
    /(?:doi\.org\/|doi:\s*)(10\.[0-9]{4,9}\/[-._;()/:a-z0-9]+)/gi
  );
  for (const m of doiMatches) {
    const doi = m[1].toLowerCase().replace(/[.,;)\]]+$/, "");
    if (doi.length >= 7) {
      ids.add(`doi:${doi}`);
    }
  }

  // 3. GitHub owner/repo identifiers
  const ghMatches = combined.matchAll(
    /github\.com\/([a-z0-9_.-]+)\/([a-z0-9_.-]+)/gi
  );
  for (const m of ghMatches) {
    const owner = m[1].toLowerCase();
    const repo = m[2].toLowerCase().replace(/\.git$/i, "").replace(/[.,;)\]]+$/, "");
    if (!GITHUB_RESERVED_OWNERS.has(owner) && repo.length > 0) {
      ids.add(`github:${owner}/${repo}`);
    }
  }

  // 4. Canonicalized URLs (sourceUrl + any non-aggregator embedded HTTP URLs in content)
  const rawUrls: string[] = [];
  if (sourceUrl) rawUrls.push(sourceUrl);
  const embeddedUrls = combined.match(/https?:\/\/[^\s<>"')\]}]+/gi) ?? [];
  rawUrls.push(...embeddedUrls);

  for (const raw of rawUrls) {
    const canon = canonicalizeUrl(raw);
    if (!canon) continue;
    const host = canon.split("/")[0] ?? "";
    const isAggregatorDiscussion = AGGREGATOR_HOST_HINTS.some(
      (h) => host === h || host.endsWith(`.${h}`)
    );
    // Keep non-aggregator canonical URLs; ignore generic discussion-thread URLs unless they are the only URL on a direct thread
    if (!isAggregatorDiscussion) {
      ids.add(`url:${canon}`);
    }
  }

  return [...ids].sort();
}

const CLUSTER_STOPWORDS = new Set([
  ...STOPWORDS,
  "show",
  "ask",
  "news",
  "paper",
  "preprint",
  "report",
  "blog",
  "thread",
  "summary",
  "study",
  "analysis",
  "new",
]);

function normalizeClusterTokens(text: string): string[] {
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const raw = withoutUrls.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  return raw.filter((tok) => !CLUSTER_STOPWORDS.has(tok));
}

function buildClusterShingles(tokens: string[]): string[] {
  if (tokens.length === 0) return [];
  const shingles = new Set<string>(tokens);
  for (let i = 0; i < tokens.length - 1; i += 1) {
    shingles.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return [...shingles];
}

function fnv1a32(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const MINHASH_SEEDS: ReadonlyArray<[number, number]> = Array.from(
  { length: 64 },
  (_, idx) => [
    ((idx + 1) * 2654435761) | 1,
    ((idx + 7) * 1013904223) >>> 0,
  ]
);

export function computeMinHashSignature(tokens: string[]): number[] {
  const shingles = buildClusterShingles(tokens);
  if (shingles.length === 0) return new Array<number>(MINHASH_SEEDS.length).fill(0);
  const hashed = shingles.map(fnv1a32);
  return MINHASH_SEEDS.map(([a, b]) => {
    let minVal = 0xffffffff;
    for (const h of hashed) {
      const val = (Math.imul(a, h) + b) >>> 0;
      if (val < minVal) minVal = val;
    }
    return minVal;
  });
}

function minHashSimilarity(sigA: number[], sigB: number[]): number {
  if (sigA.length === 0 || sigA.length !== sigB.length) return 0;
  let equal = 0;
  for (let i = 0; i < sigA.length; i += 1) {
    if (sigA[i] === sigB[i]) equal += 1;
  }
  return equal / sigA.length;
}

function buildTfVector(tokens: string[]): { counts: Map<string, number>; norm: number } {
  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  let sq = 0;
  for (const c of counts.values()) {
    sq += c * c;
  }
  return { counts, norm: Math.sqrt(sq) };
}

export function computeTokenCosineSimilarity(
  vecA: { counts: Map<string, number>; norm: number },
  vecB: { counts: Map<string, number>; norm: number }
): number {
  if (vecA.norm === 0 || vecB.norm === 0) return 0;
  let dot = 0;
  const [smaller, larger] =
    vecA.counts.size <= vecB.counts.size
      ? [vecA.counts, vecB.counts]
      : [vecB.counts, vecA.counts];
  for (const [term, weight] of smaller.entries()) {
    const other = larger.get(term);
    if (other) dot += weight * other;
  }
  return dot / (vecA.norm * vecB.norm);
}

function signalTimestampMs(sig: SignalRecord): number | null {
  const candidates = [sig.publication_date, sig.collection_date, sig.created_at];
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

export function clusterSignalEvents(
  signals: SignalRecord[],
  options?: { windowDays?: number; referenceDateMs?: number }
): {
  summary: EventClusteringSummary;
  annotatedSignals: SignalRecord[];
  bySignalId: Map<string, SignalEventCluster>;
} {
  const n = signals.length;
  if (n === 0) {
    return {
      summary: {
        raw_signal_count: 0,
        unique_event_count: 0,
        syndicated_event_count: 0,
        mean_source_multiplicity: 0,
        max_source_multiplicity: 0,
        dedup_compression_ratio: 1,
        clusters: [],
      },
      annotatedSignals: [],
      bySignalId: new Map(),
    };
  }

  const windowDays =
    typeof options?.windowDays === "number" &&
    Number.isFinite(options.windowDays) &&
    options.windowDays > 0
      ? options.windowDays
      : null;

  if (windowDays !== null) {
    let refMs =
      typeof options?.referenceDateMs === "number" &&
      Number.isFinite(options.referenceDateMs)
        ? options.referenceDateMs
        : 0;
    if (refMs === 0) {
      for (const sig of signals) {
        const ts = signalTimestampMs(sig);
        if (ts !== null && ts > refMs) refMs = ts;
      }
      if (refMs === 0) refMs = Date.now();
    }
    const cutoffMs = refMs - windowDays * 86_400_000;
    const recent: SignalRecord[] = [];
    const archived: SignalRecord[] = [];
    for (const sig of signals) {
      const ts = signalTimestampMs(sig);
      if (!sig.event_cluster_id || ts === null || ts >= cutoffMs) {
        recent.push(sig);
      } else {
        archived.push(sig);
      }
    }

    if (archived.length > 0 && recent.length < n) {
      const recentResult = clusterSignalEvents(recent);
      const annotatedById = new Map<string, SignalRecord>();
      for (const sig of recentResult.annotatedSignals) {
        annotatedById.set(sig.id, sig);
      }
      const bySignalId = new Map<string, SignalEventCluster>(recentResult.bySignalId);
      const archivedClusterMembers = new Map<string, SignalRecord[]>();
      for (const sig of archived) {
        annotatedById.set(sig.id, sig);
        const cid = sig.event_cluster_id!;
        let list = archivedClusterMembers.get(cid);
        if (!list) {
          list = [];
          archivedClusterMembers.set(cid, list);
        }
        list.push(sig);
      }

      const combinedClusters: SignalEventCluster[] = [...recentResult.summary.clusters];
      const existingClusterIds = new Set(combinedClusters.map((c) => c.event_cluster_id));
      for (const [cid, members] of archivedClusterMembers.entries()) {
        if (existingClusterIds.has(cid)) continue;
        const ranked = [...members].sort((a, b) => {
          const sa = a.relevance_score * (0.5 + 0.5 * a.confidence_score);
          const sb = b.relevance_score * (0.5 + 0.5 * b.confidence_score);
          if (Math.abs(sb - sa) > 1e-6) return sb - sa;
          return a.id.localeCompare(b.id);
        });
        const rep = ranked[0];
        const sources = [...new Set(members.map((m) => m.source_name))].sort();
        const indepGroups = [
          ...new Set(members.map((m) => getSourceGovernance(m.source_name).independence_group)),
        ].sort();
        const cluster: SignalEventCluster = {
          event_cluster_id: cid,
          canonical_title: rep.title,
          canonical_identifiers: [
            ...new Set(members.flatMap((m) => m.canonical_identifiers ?? [])),
          ].sort(),
          signal_ids: ranked.map((m) => m.id),
          signal_count: ranked.length,
          source_names: sources,
          independence_groups: indepGroups,
          source_multiplicity: sources.length,
          independent_source_multiplicity: indepGroups.length,
          representative_signal_id: rep.id,
          primary_classification: rep.classification,
          max_relevance: Math.max(...members.map((m) => m.relevance_score)),
        };
        combinedClusters.push(cluster);
        for (const m of members) {
          bySignalId.set(m.id, cluster);
        }
      }

      combinedClusters.sort(
        (a, b) =>
          b.source_multiplicity - a.source_multiplicity ||
          b.signal_count - a.signal_count ||
          b.max_relevance - a.max_relevance ||
          a.event_cluster_id.localeCompare(b.event_cluster_id)
      );
      const syndicatedCount = combinedClusters.filter((c) => c.signal_count > 1).length;
      const meanMultiplicity =
        combinedClusters.length > 0
          ? Math.round(
              (combinedClusters.reduce((acc, c) => acc + c.source_multiplicity, 0) /
                combinedClusters.length) *
                100
            ) / 100
          : 0;
      const maxMultiplicity =
        combinedClusters.length > 0
          ? Math.max(...combinedClusters.map((c) => c.source_multiplicity))
          : 0;

      return {
        summary: {
          raw_signal_count: n,
          unique_event_count: combinedClusters.length,
          syndicated_event_count: syndicatedCount,
          mean_source_multiplicity: meanMultiplicity,
          max_source_multiplicity: maxMultiplicity,
          dedup_compression_ratio:
            Math.round((combinedClusters.length / Math.max(1, n)) * 1000) / 1000,
          clusters: combinedClusters,
        },
        annotatedSignals: signals.map((sig) => annotatedById.get(sig.id) ?? sig),
        bySignalId,
      };
    }
  }

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };
  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const extractedIds = signals.map((s) =>
    s.canonical_identifiers && s.canonical_identifiers.length > 0
      ? s.canonical_identifiers
      : extractCanonicalIdentifiers(s.title, s.content, s.source_url)
  );
  const titleTokensList = signals.map((s) => normalizeClusterTokens(s.title));
  const titleVecs = titleTokensList.map(buildTfVector);
  const fullTokensList = signals.map((s) =>
    normalizeClusterTokens(`${s.title} ${s.content}`)
  );
  const fullVecs = fullTokensList.map(buildTfVector);
  const minHashes = fullTokensList.map(computeMinHashSignature);

  // 1. O(N) union on shared canonical identifiers (arXiv ID, DOI, GitHub repo, canonical URL)
  const idOwner = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    for (const cid of extractedIds[i]) {
      const first = idOwner.get(cid);
      if (first === undefined) {
        idOwner.set(cid, i);
      } else {
        unite(first, i);
      }
    }
  }

  // 2. Candidate-pruned MinHash + TF-cosine near-duplicate merge (avoids O(N^2) full-corpus scans).
  //    - 32 bands x 2 hashes on the 64-hash MinHash signature collides with >99.99% probability
  //      when mh >= 0.52 and >98% when mh >= 0.35.
  //    - Title inverted index (skipping stop/generic terms in >20% of corpus) surfaces shared-title pairs.
  //    - Also cap per-bucket fan-out gracefully when a generic phrase hits hundreds of identical items.
  const candidateSets = new Map<number, Set<number>>();
  const addCandidatePair = (a: number, b: number): void => {
    const i = a < b ? a : b;
    const j = a < b ? b : a;
    if (i === j || find(i) === find(j)) return;
    let set = candidateSets.get(i);
    if (!set) {
      set = new Set<number>();
      candidateSets.set(i, set);
    }
    set.add(j);
  };

  // 2a. LSH banding (32 bands x 2 hashes) over minHashes
  const BANDS = 32;
  const ROWS = 2;
  for (let b = 0; b < BANDS; b += 1) {
    const start = b * ROWS;
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < n; i += 1) {
      const mh = minHashes[i];
      if (mh.length < start + ROWS) continue;
      if (mh[start] === 0 && mh[start + 1] === 0) continue;
      const key = `${mh[start]}:${mh[start + 1]}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(i);
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const first = list[0];
      for (let k = 1; k < list.length; k += 1) {
        // Check against bucket representative; union-find merges the full cluster transitively.
        addCandidatePair(first, list[k]);
        if (k < 12) {
          for (let m = 1; m < k; m += 1) {
            addCandidatePair(list[m], list[k]);
          }
        }
      }
    }
  }

  // 2b. Title inverted index (skip ultra-common tokens appearing in >20% of docs)
  const titleDfLimit = Math.max(40, Math.floor(n * 0.2));
  const titlePostings = new Map<string, number[]>();
  for (let i = 0; i < n; i += 1) {
    for (const term of titleVecs[i].counts.keys()) {
      let list = titlePostings.get(term);
      if (!list) {
        list = [];
        titlePostings.set(term, list);
      }
      list.push(i);
    }
  }
  for (const list of titlePostings.values()) {
    if (list.length < 2 || list.length > titleDfLimit) continue;
    for (let a = 0; a < list.length; a += 1) {
      for (let b = a + 1; b < list.length; b += 1) {
        addCandidatePair(list[a], list[b]);
      }
    }
  }

  // 2c. Full-text similarity check on exact candidates
  for (const [i, targets] of candidateSets.entries()) {
    for (const j of targets) {
      if (find(i) === find(j)) continue;
      const tSim = computeTokenCosineSimilarity(titleVecs[i], titleVecs[j]);
      if (tSim < 0.45) {
        const fSim = computeTokenCosineSimilarity(fullVecs[i], fullVecs[j]);
        if (fSim < 0.76) continue;
        const mh = minHashSimilarity(minHashes[i], minHashes[j]);
        if (mh >= 0.56) unite(i, j);
        continue;
      }
      const fSim = computeTokenCosineSimilarity(fullVecs[i], fullVecs[j]);
      const mh = minHashSimilarity(minHashes[i], minHashes[j]);
      const sameTitle =
        titleTokensList[i].length >= 4 &&
        titleTokensList[j].length >= 4 &&
        tSim >= 0.88;
      const sameTitleAndAbstract = tSim >= 0.75 && (fSim >= 0.48 || mh >= 0.35);
      const nearIdenticalBody = fSim >= 0.75 && mh >= 0.52;
      if (sameTitle || sameTitleAndAbstract || nearIdenticalBody) {
        unite(i, j);
      }
    }
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = components.get(root) ?? [];
    list.push(i);
    components.set(root, list);
  }

  const clusters: SignalEventCluster[] = [];
  const signalToCluster = new Map<string, SignalEventCluster>();

  for (const memberIndices of components.values()) {
    const members = memberIndices.map((idx) => signals[idx]);
    // Order deterministically: strongest relevance*confidence first, then id
    const ranked = [...members].sort((a, b) => {
      const sa = a.relevance_score * (0.5 + 0.5 * a.confidence_score);
      const sb = b.relevance_score * (0.5 + 0.5 * b.confidence_score);
      if (Math.abs(sb - sa) > 1e-6) return sb - sa;
      return a.id.localeCompare(b.id);
    });
    const rep = ranked[0];
    const allClusterIds = [
      ...new Set(memberIndices.flatMap((idx) => extractedIds[idx])),
    ].sort();
    const sources = [...new Set(members.map((m) => m.source_name))].sort();
    const indepGroups = [
      ...new Set(members.map((m) => getSourceGovernance(m.source_name).independence_group)),
    ].sort();
    const fingerprintKey =
      allClusterIds[0] ||
      normalizeClusterTokens(rep.title).join("_") ||
      rep.content_hash;
    const eventClusterId = `evt_${crypto
      .createHash("sha256")
      .update(fingerprintKey)
      .digest("hex")
      .slice(0, 14)}`;

    const cluster: SignalEventCluster = {
      event_cluster_id: eventClusterId,
      canonical_title: rep.title,
      canonical_identifiers: allClusterIds,
      signal_ids: ranked.map((m) => m.id),
      signal_count: ranked.length,
      source_names: sources,
      independence_groups: indepGroups,
      source_multiplicity: sources.length,
      independent_source_multiplicity: indepGroups.length,
      representative_signal_id: rep.id,
      primary_classification: rep.classification,
      max_relevance: Math.max(...members.map((m) => m.relevance_score)),
    };
    clusters.push(cluster);
    for (const m of members) {
      signalToCluster.set(m.id, cluster);
    }
  }

  clusters.sort(
    (a, b) =>
      b.source_multiplicity - a.source_multiplicity ||
      b.signal_count - a.signal_count ||
      b.max_relevance - a.max_relevance ||
      a.event_cluster_id.localeCompare(b.event_cluster_id)
  );

  const syndicatedCount = clusters.filter((c) => c.signal_count > 1).length;
  const meanMultiplicity =
    clusters.length > 0
      ? Math.round(
          (clusters.reduce((acc, c) => acc + c.source_multiplicity, 0) / clusters.length) *
            100
        ) / 100
      : 0;
  const maxMultiplicity =
    clusters.length > 0
      ? Math.max(...clusters.map((c) => c.source_multiplicity))
      : 0;

  const annotatedSignals = signals.map((sig, idx) => {
    const cluster = signalToCluster.get(sig.id)!;
    return {
      ...sig,
      canonical_identifiers: extractedIds[idx],
      event_cluster_id: cluster.event_cluster_id,
      corroborating_sources: cluster.source_names,
      source_multiplicity: cluster.source_multiplicity,
    };
  });

  return {
    summary: {
      raw_signal_count: signals.length,
      unique_event_count: clusters.length,
      syndicated_event_count: syndicatedCount,
      mean_source_multiplicity: meanMultiplicity,
      max_source_multiplicity: maxMultiplicity,
      dedup_compression_ratio:
        Math.round((clusters.length / Math.max(1, signals.length)) * 1000) / 1000,
      clusters,
    },
    annotatedSignals,
    bySignalId: signalToCluster,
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
  const directionProfile = extractSignalDirectionProfile(
    title,
    content,
    cls.classification,
    sourceName
  );
  const canonicalIdentifiers = extractCanonicalIdentifiers(
    title,
    content,
    input.source_url ?? null
  );
  const ontologyTag = classifySignalResearchQuestions({
    classification: cls.classification,
    secondary_classifications: cls.predictedLabels,
    title,
    content,
  });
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
    original_classification: cls.classification,
    original_relevance_score: rel.score,
    reprocess_revision: 0,
    classification_revisions: [],
    classifications: cls.predictedLabels,
    domain_scores: cls.normalizedScores,
    relevance_score: rel.score,
    confidence_score: cls.confidence,
    content,
    direction_status: "auto_unverified",
    direction_profile: directionProfile,
    canonical_identifiers: canonicalIdentifiers,
    research_question_ids: ontologyTag.research_question_ids,
    ontology_status: ontologyTag.ontology_status,
    metadata: {
      classification_confidence: cls.confidence,
      classification_terms: cls.matchedTerms,
      multi_labels: cls.predictedLabels,
      domain_scores: cls.normalizedScores,
      ai_domain_verified: cls.aiContextVerified,
      unclassified_residual: cls.classification === "general_weak_signal",
      research_question_ids: ontologyTag.research_question_ids,
      ontology_status: ontologyTag.ontology_status,
      direction_status: "auto_unverified",
      direction_profile: directionProfile,
      canonical_identifiers: canonicalIdentifiers,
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

export function computeSignalCorpusHash(signals: SignalRecord[]): string {
  const canonical = [...signals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      content_hash: s.content_hash,
      classification: s.classification,
      relevance_score: s.relevance_score,
      confidence_score: s.confidence_score,
      title: s.title,
    }));
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
}

export function reprocessSignalRecord(
  existing: SignalRecord,
  reasonOrIndex: string | number = "classifier_reprocess",
  _array?: SignalRecord[]
): SignalRecord {
  const reason =
    typeof reasonOrIndex === "string" && reasonOrIndex.trim()
      ? reasonOrIndex
      : "classifier_reprocess";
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
  const directionProfile = extractSignalDirectionProfile(
    existing.title,
    cleanedContent,
    cls.classification,
    existing.source_name
  );

  const originalClassification =
    existing.original_classification ?? existing.classification;
  const originalRelevance =
    typeof existing.original_relevance_score === "number"
      ? existing.original_relevance_score
      : existing.relevance_score;
  const existingRevisions = Array.isArray(existing.classification_revisions)
    ? [...existing.classification_revisions]
    : [];
  const prevRevisionNum =
    typeof existing.reprocess_revision === "number"
      ? existing.reprocess_revision
      : existingRevisions.length;

  const changed =
    cls.classification !== existing.classification ||
    Math.abs(rel.score - existing.relevance_score) > 1e-6 ||
    cleanedContent !== existing.content;
  const nextRevisionNum = changed ? prevRevisionNum + 1 : prevRevisionNum;
  const revisions = changed
    ? [
        ...existingRevisions,
        {
          revision: nextRevisionNum,
          reprocessed_at: new Date().toISOString(),
          previous_classification: existing.classification,
          classification: cls.classification,
          classifications: cls.predictedLabels,
          relevance_score: rel.score,
          confidence_score: cls.confidence,
          reason,
        },
      ]
    : existingRevisions;

  const canonicalIdentifiers = extractCanonicalIdentifiers(
    existing.title,
    cleanedContent,
    existing.source_url
  );

  return {
    ...existing,
    content: cleanedContent,
    description: cleanedContent.slice(0, 220) || existing.description,
    classification: cls.classification,
    original_classification: originalClassification,
    original_relevance_score: originalRelevance,
    reprocess_revision: nextRevisionNum,
    classification_revisions: revisions,
    classifications: cls.predictedLabels,
    domain_scores: cls.normalizedScores,
    relevance_score: rel.score,
    confidence_score: cls.confidence,
    direction_profile: directionProfile,
    canonical_identifiers: canonicalIdentifiers,
    metadata: {
      ...(existing.metadata ?? {}),
      original_classification: originalClassification,
      reprocess_revision: nextRevisionNum,
      classification_confidence: cls.confidence,
      classification_terms: cls.matchedTerms,
      multi_labels: cls.predictedLabels,
      domain_scores: cls.normalizedScores,
      ai_domain_verified: cls.aiContextVerified,
      unclassified_residual: cls.classification === "general_weak_signal",
      direction_profile: directionProfile,
      canonical_identifiers: canonicalIdentifiers,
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
  event_count?: number;
  raw_mention_count?: number;
  source_count: number;
  share: number;
  mean_relevance: number;
  validation_score: number;
  validation_status: "validated";
  matched_aliases: string[];
  classifications: string[];
  domain_alignment_share?: number;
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

export function getSignalMultiLabels(sig: SignalRecord): string[] {
  const metaLabels = Array.isArray(sig.metadata?.multi_labels)
    ? (sig.metadata.multi_labels as unknown[]).filter(
        (v): v is string => typeof v === "string" && v.length > 0
      )
    : [];
  const raw =
    Array.isArray(sig.classifications) && sig.classifications.length > 0
      ? sig.classifications
      : metaLabels.length > 0
      ? metaLabels
      : [sig.classification];
  const substantive = raw.filter((l) => l !== "general_weak_signal");
  return substantive.length > 0 ? [...new Set(substantive)] : ["general_weak_signal"];
}

function getSignalDomainScore(sig: SignalRecord, domain: string): number {
  const direct = sig.domain_scores?.[domain];
  if (typeof direct === "number" && Number.isFinite(direct)) return direct;
  const metaScores = sig.metadata?.domain_scores as Record<string, unknown> | undefined;
  const fromMeta = metaScores?.[domain];
  if (typeof fromMeta === "number" && Number.isFinite(fromMeta)) return fromMeta;
  return getSignalMultiLabels(sig).includes(domain) ? 0.5 : 0;
}

function hasAiDomainContext(sig: SignalRecord): boolean {
  if (getSignalMultiLabels(sig).some((l) => l !== "general_weak_signal")) return true;
  if (sig.relevance_score >= 0.25) return true;
  return AI_CONTEXT_ANCHOR_REGEX.test(`${sig.title} ${sig.content}`);
}

export function validateThematicTrend(params: {
  concept: CanonicalAiConcept;
  matchedSignals: SignalRecord[];
  matchedAliases: string[];
  totalSignals: number;
  minOccurrences: number;
  corroboratingSourcesOverride?: Set<string>;
  rawMentionCount?: number;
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
        reason: `Below recurrence threshold (${signalCount} < ${minOccurrences} unique events).`,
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

  const distinctSources =
    params.corroboratingSourcesOverride ??
    new Set(matchedSignals.map((s) => s.source_name));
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
  let alignedSignalsCount = 0;
  for (const s of matchedSignals) {
    const labels = getSignalMultiLabels(s);
    if (labels.includes(concept.domain) || getSignalDomainScore(s, concept.domain) >= 0.275) {
      alignedSignalsCount += 1;
    }
    for (const label of labels) {
      cats.set(label, (cats.get(label) ?? 0) + 1);
    }
  }
  const sortedCats = [...cats.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  const domainAlignmentShare =
    Math.round((alignedSignalsCount / Math.max(1, signalCount)) * 10000) / 10000;

  return {
    valid: true,
    trend: {
      concept_id: concept.id,
      topic: concept.label,
      domain_dimension: concept.domain,
      signal_count: signalCount,
      event_count: signalCount,
      raw_mention_count: params.rawMentionCount ?? signalCount,
      source_count: distinctSources.size,
      share: Math.round((signalCount / Math.max(1, totalSignals)) * 10000) / 10000,
      mean_relevance: meanRelevance,
      validation_score: validationScore,
      validation_status: "validated",
      matched_aliases: matchedAliases.slice(0, 6),
      classifications: sortedCats,
      domain_alignment_share: domainAlignmentShare,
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

  const clustering = clusterSignalEvents(signals);
  const clusteredSignals = clustering.annotatedSignals;
  const uniqueEventCount = Math.max(1, clustering.summary.unique_event_count);

  const conceptHits = new Map<
    string,
    {
      signalIndices: number[];
      clusterReps: Map<string, SignalRecord>;
      corroboratingSources: Set<string>;
      aliases: Set<string>;
    }
  >();
  const rawTokenCounts = new Map<string, number>();
  const seenNoiseTokenEvents = new Map<string, Set<string>>();

  clusteredSignals.forEach((sig, idx) => {
    const text = `${sig.title} ${sig.content}`.toLowerCase();
    const clusterId = sig.event_cluster_id ?? sig.id;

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
          clusterReps: new Map<string, SignalRecord>(),
          corroboratingSources: new Set<string>(),
          aliases: new Set<string>(),
        };
        entry.signalIndices.push(idx);
        const existingRep = entry.clusterReps.get(clusterId);
        if (!existingRep || sig.relevance_score > existingRep.relevance_score) {
          entry.clusterReps.set(clusterId, sig);
        }
        entry.corroboratingSources.add(sig.source_name);
        for (const a of matchedHere) entry.aliases.add(a);
        conceptHits.set(concept.id, entry);
      }
    }

    const rawTokens = new Set(text.match(/[a-z][a-z0-9_]{2,}/g) ?? []);
    for (const tok of rawTokens) {
      if (!ALL_ONTOLOGY_TOKENS.has(tok)) {
        let evSet = seenNoiseTokenEvents.get(tok);
        if (!evSet) {
          evSet = new Set<string>();
          seenNoiseTokenEvents.set(tok, evSet);
        }
        if (!evSet.has(clusterId)) {
          evSet.add(clusterId);
          rawTokenCounts.set(tok, (rawTokenCounts.get(tok) ?? 0) + 1);
        }
      }
    }
  });

  const validatedTrends: ValidatedTrend[] = [];
  const rejectedConcepts: RejectedTrendCandidate[] = [];

  for (const concept of COMPILED_ONTOLOGY) {
    const hit = conceptHits.get(concept.id);
    if (!hit || hit.clusterReps.size === 0) continue;
    const uniqueEventSignals = [...hit.clusterReps.values()];
    const verdict = validateThematicTrend({
      concept,
      matchedSignals: uniqueEventSignals,
      matchedAliases: [...hit.aliases],
      totalSignals: uniqueEventCount,
      minOccurrences,
      corroboratingSourcesOverride: hit.corroboratingSources,
      rawMentionCount: hit.signalIndices.length,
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

export interface ExternalBenchmarkItem {
  id: string;
  title: string;
  content: string;
  connector_kind: string;
  source_name: string;
  source_url: string;
  signal_type: string;
  publication_date: string | null;
  primary_expected_label: string;
  expected_labels: string[];
  has_ai_context: boolean;
  provenance: {
    origin: string;
    connector_kind: string;
    source_url: string;
    fetched_at: string;
    labeled_at: string;
    labeled_by: string;
    labeling_protocol: string;
    rationale: string;
  };
}

export interface ExternalBenchmarkFixture {
  benchmark_name: string;
  version: string;
  created_at: string;
  description: string;
  legacy_fixture_excluded: string;
  classes: string[];
  f1_floors_pct: Record<string, number>;
  ai_context_gate_max_fnr_pct: number | null;
  items: ExternalBenchmarkItem[];
}

export interface ClassifierBootstrapCi95 {
  iterations: number;
  seed: number;
  macro_f1_pct: [number, number];
  macro_f1_substantive_pct: [number, number];
  micro_f1_pct: [number, number];
  primary_accuracy_pct: [number, number];
}

export interface ClassifierLeakageAudit {
  status: "pass" | "warning";
  self_authored_fixture_excluded: boolean;
  duplicate_titles_count: number;
  exact_content_duplicates_count: number;
  notes: string[];
}

export interface ClassifierBenchmarkResult {
  benchmark_name: string;
  benchmark_version: string;
  classifier_version: string;
  classifier_sha256: string;
  legacy_fixture_excluded: boolean;
  total_cases: number;
  multi_label_cases: number;
  overall_accuracy_pct: number;
  primary_accuracy_pct: number;
  multi_label_exact_match_pct: number;
  multi_label_jaccard_pct: number;
  ai_domain_accuracy_pct: number;
  noise_rejection_rate_pct: number;
  macro_f1_pct: number;
  macro_f1_substantive_pct: number;
  ai_domain_macro_f1_pct: number;
  micro_f1_pct: number;
  bootstrap_ci95: ClassifierBootstrapCi95;
  leakage_audit: ClassifierLeakageAudit;
  ai_context_gate: {
    ai_positive_count: number;
    non_ai_count: number;
    true_positives: number;
    false_negatives: number;
    false_positives: number;
    true_negatives: number;
    false_negative_rate_pct: number;
    false_positive_rate_pct: number;
    max_allowed_fnr_pct: number | null;
  };
  confusion_matrix: {
    labels: string[];
    matrix: number[][];
  };
  by_connector: Array<{
    connector_kind: string;
    support: number;
    primary_accuracy_pct: number;
    micro_f1_pct: number;
    ai_gate_fnr_pct: number;
  }>;
  misclassified_cases: Array<{
    id: string;
    connector_kind: string;
    title: string;
    expected: string;
    predicted: string;
    expected_labels: string[];
    predicted_labels: string[];
    ai_context_expected: boolean;
    ai_context_predicted: boolean;
    relevance: number;
  }>;
  per_class: Array<{
    classification: string;
    support: number;
    predicted_count: number;
    tp: number;
    fp: number;
    fn: number;
    precision_pct: number;
    recall_pct: number;
    f1_pct: number;
    f1_floor_pct: number | null;
  }>;
}

/**
 * @deprecated Frozen legacy 24-item self-authored fixture (`OASIOS-Signal-Gold-v1`).
 * Retained solely as a frozen historical artifact and explicitly excluded from all quality reporting.
 */
export const LEGACY_CLASSIFIER_GOLD_BENCHMARK: ReadonlyArray<ClassifierBenchmarkCase> = Object.freeze(
  [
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
  ].map((item) => Object.freeze(item))
);

export function getLegacyGoldBenchmarkFixture() {
  return Object.freeze({
    fixture_name: "OASIOS-Signal-Gold-v1",
    frozen: true,
    excluded_from_reporting: true,
    items: LEGACY_CLASSIFIER_GOLD_BENCHMARK,
  });
}

const EXTERNAL_BENCHMARK_PATH = path.resolve(
  process.cwd(),
  "config",
  "benchmarks",
  "external_signal_eval_v1.json"
);

export function loadExternalBenchmarkFixture(): ExternalBenchmarkFixture {
  const raw = fs.readFileSync(EXTERNAL_BENCHMARK_PATH, "utf-8");
  return JSON.parse(raw) as ExternalBenchmarkFixture;
}

let cachedBenchmark: ClassifierBenchmarkResult | null = null;

export function computeClassifierSha256(): string {
  const canonicalCategories = Object.fromEntries(
    Object.keys(DEFAULT_CATEGORIES)
      .sort()
      .map((k) => [k, [...DEFAULT_CATEGORIES[k]].sort()])
  );
  const payload = JSON.stringify({
    version: CLASSIFIER_VERSION,
    outcomes: [...ALL_CLASSIFICATION_OUTCOMES],
    multi_label_threshold: MULTI_LABEL_SCORE_THRESHOLD,
    categories: canonicalCategories,
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function deterministicUnitRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile95(values: number[]): [number, number] {
  if (values.length === 0) return [0, 0];
  const sorted = [...values].sort((a, b) => a - b);
  const loIdx = Math.max(0, Math.floor(sorted.length * 0.025));
  const hiIdx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.975) - 1);
  return [
    Math.round(sorted[loIdx] * 10) / 10,
    Math.round(sorted[hiIdx] * 10) / 10,
  ];
}

export function clearClassifierBenchmarkCache(): void {
  cachedBenchmark = null;
}

export function evaluateClassifierBenchmark(
  forceReload = false
): ClassifierBenchmarkResult {
  if (cachedBenchmark && !forceReload) return cachedBenchmark;

  const fixture = loadExternalBenchmarkFixture();
  const classes = [...ALL_CLASSIFICATION_OUTCOMES];
  const classIndex = new Map<string, number>(classes.map((c, idx) => [c, idx]));
  const confusionMatrix: number[][] = classes.map(() =>
    new Array<number>(classes.length).fill(0)
  );

  const stats = new Map<
    string,
    { tp: number; fp: number; fn: number; support: number; predictedCount: number }
  >();
  for (const c of classes) {
    stats.set(c, { tp: 0, fp: 0, fn: 0, support: 0, predictedCount: 0 });
  }

  const connectorStats = new Map<
    string,
    {
      support: number;
      primaryCorrect: number;
      tp: number;
      fp: number;
      fn: number;
      aiPos: number;
      aiFn: number;
    }
  >();

  let primaryCorrect = 0;
  let exactMultiLabelMatch = 0;
  let jaccardSum = 0;
  let aiPrimaryCorrect = 0;
  let aiTotal = 0;
  let noiseRejected = 0;
  let noiseTotal = 0;
  let multiLabelCases = 0;

  let gateTp = 0;
  let gateFn = 0;
  let gateFp = 0;
  let gateTn = 0;

  const misclassified: ClassifierBenchmarkResult["misclassified_cases"] = [];
  const itemOutcomes: Array<{
    primaryCorrect: boolean;
    expectedSet: Set<string>;
    predictedSet: Set<string>;
  }> = [];
  const seenTitles = new Set<string>();
  const seenContents = new Set<string>();
  let duplicateTitlesCount = 0;
  let exactContentDuplicatesCount = 0;

  for (const item of fixture.items) {
    const normTitle = item.title.trim().toLowerCase();
    const normContent = item.content.trim().toLowerCase();
    if (normTitle && seenTitles.has(normTitle)) duplicateTitlesCount += 1;
    else seenTitles.add(normTitle);
    if (normContent && seenContents.has(normContent)) exactContentDuplicatesCount += 1;
    else seenContents.add(normContent);

    const cleaned = sanitizeLegacyConnectorBoilerplate(item.content);
    const cls = classifySignal(item.title, cleaned, item.signal_type || "", item.source_name);
    const rel = scoreSignalRelevance(
      item.title,
      cleaned,
      cls.classification,
      item.source_name,
      cls.aiContextVerified
    );

    const expectedSet = new Set(item.expected_labels);
    const predictedSet = new Set(cls.predictedLabels);
    if (expectedSet.size > 1) multiLabelCases += 1;

    // 7x7 confusion matrix on primary label
    const expPrimary = item.primary_expected_label;
    const predPrimary = cls.classification;
    const rowIdx = classIndex.get(expPrimary);
    const colIdx = classIndex.get(predPrimary);
    if (rowIdx !== undefined && colIdx !== undefined) {
      confusionMatrix[rowIdx][colIdx] += 1;
    }
    if (predPrimary === expPrimary) {
      primaryCorrect += 1;
    }
    itemOutcomes.push({
      primaryCorrect: predPrimary === expPrimary,
      expectedSet,
      predictedSet,
    });

    // Multi-label per-class TP / FP / FN
    let itemTp = 0;
    let itemFp = 0;
    let itemFn = 0;
    for (const c of classes) {
      const st = stats.get(c)!;
      const inExp = expectedSet.has(c);
      const inPred = predictedSet.has(c);
      if (inExp) st.support += 1;
      if (inPred) st.predictedCount += 1;
      if (inExp && inPred) {
        st.tp += 1;
        itemTp += 1;
      } else if (!inExp && inPred) {
        st.fp += 1;
        itemFp += 1;
      } else if (inExp && !inPred) {
        st.fn += 1;
        itemFn += 1;
      }
    }

    const unionSize = new Set([...expectedSet, ...predictedSet]).size;
    const intersectionSize = [...expectedSet].filter((c) => predictedSet.has(c)).length;
    jaccardSum += unionSize > 0 ? intersectionSize / unionSize : 1;
    if (expectedSet.size === predictedSet.size && intersectionSize === expectedSet.size) {
      exactMultiLabelMatch += 1;
    }

    // AI-context gate confusion (hasVerifiedAiContext vs ground-truth has_ai_context)
    if (item.has_ai_context) {
      aiTotal += 1;
      if (predPrimary === expPrimary) aiPrimaryCorrect += 1;
      if (cls.aiContextVerified) gateTp += 1;
      else gateFn += 1;
    } else {
      noiseTotal += 1;
      if (cls.aiContextVerified) gateFp += 1;
      else gateTn += 1;
      if (predPrimary === "general_weak_signal" && !cls.aiContextVerified) {
        noiseRejected += 1;
      }
    }

    const connEntry = connectorStats.get(item.connector_kind) ?? {
      support: 0,
      primaryCorrect: 0,
      tp: 0,
      fp: 0,
      fn: 0,
      aiPos: 0,
      aiFn: 0,
    };
    connEntry.support += 1;
    if (predPrimary === expPrimary) connEntry.primaryCorrect += 1;
    connEntry.tp += itemTp;
    connEntry.fp += itemFp;
    connEntry.fn += itemFn;
    if (item.has_ai_context) {
      connEntry.aiPos += 1;
      if (!cls.aiContextVerified) connEntry.aiFn += 1;
    }
    connectorStats.set(item.connector_kind, connEntry);

    const missedAnyLabel = itemFn > 0 || itemFp > 0;
    const missedGate = item.has_ai_context && !cls.aiContextVerified;
    if ((missedGate || predPrimary !== expPrimary || missedAnyLabel) && misclassified.length < 25) {
      misclassified.push({
        id: item.id,
        connector_kind: item.connector_kind,
        title: item.title,
        expected: expPrimary,
        predicted: predPrimary,
        expected_labels: [...expectedSet],
        predicted_labels: [...predictedSet],
        ai_context_expected: item.has_ai_context,
        ai_context_predicted: cls.aiContextVerified,
        relevance: rel.score,
      });
    }
  }

  const perClass = classes.map((c) => {
    const st = stats.get(c)!;
    const prec = st.tp + st.fp > 0 ? st.tp / (st.tp + st.fp) : 0;
    const rec = st.tp + st.fn > 0 ? st.tp / (st.tp + st.fn) : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    const floorVal = fixture.f1_floors_pct?.[c];
    return {
      classification: c,
      support: st.support,
      predicted_count: st.predictedCount,
      tp: st.tp,
      fp: st.fp,
      fn: st.fn,
      precision_pct: Math.round(prec * 1000) / 10,
      recall_pct: Math.round(rec * 1000) / 10,
      f1_pct: Math.round(f1 * 1000) / 10,
      f1_floor_pct: typeof floorVal === "number" ? floorVal : null,
    };
  });

  const totalTp = perClass.reduce((acc, r) => acc + r.tp, 0);
  const totalFp = perClass.reduce((acc, r) => acc + r.fp, 0);
  const totalFn = perClass.reduce((acc, r) => acc + r.fn, 0);
  const microPrec = totalTp + totalFp > 0 ? totalTp / (totalTp + totalFp) : 0;
  const microRec = totalTp + totalFn > 0 ? totalTp / (totalTp + totalFn) : 0;
  const microF1 =
    microPrec + microRec > 0 ? ((2 * microPrec * microRec) / (microPrec + microRec)) * 100 : 0;

  const macroF1 =
    perClass.reduce((acc, row) => acc + row.f1_pct, 0) / Math.max(1, perClass.length);
  const aiDomainRows = perClass.filter((r) => r.classification !== "general_weak_signal");
  const aiDomainMacroF1 =
    aiDomainRows.reduce((acc, row) => acc + row.f1_pct, 0) / Math.max(1, aiDomainRows.length);

  const byConnector = [...connectorStats.entries()]
    .sort((a, b) => b[1].support - a[1].support)
    .map(([connector_kind, c]) => {
      const p = c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 0;
      const r = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : 0;
      const f1 = p + r > 0 ? ((2 * p * r) / (p + r)) * 100 : 0;
      return {
        connector_kind,
        support: c.support,
        primary_accuracy_pct: Math.round((c.primaryCorrect / Math.max(1, c.support)) * 1000) / 10,
        micro_f1_pct: Math.round(f1 * 10) / 10,
        ai_gate_fnr_pct: Math.round((c.aiFn / Math.max(1, c.aiPos)) * 1000) / 10,
      };
    });

  const n = Math.max(1, fixture.items.length);
  const primaryAccPct = Math.round((primaryCorrect / n) * 1000) / 10;
  const gateFnrPct = Math.round((gateFn / Math.max(1, gateTp + gateFn)) * 1000) / 10;
  const gateFprPct = Math.round((gateFp / Math.max(1, gateFp + gateTn)) * 1000) / 10;

  // Deterministic bootstrap 95% CIs (B=400) for Macro F1, substantive-class Macro F1, Micro F1, Primary Acc
  const BOOTSTRAP_ITERS = 400;
  const BOOTSTRAP_SEED = 20261218;
  const bRng = deterministicUnitRng(BOOTSTRAP_SEED);
  const bMacro: number[] = [];
  const bMacroSubst: number[] = [];
  const bMicro: number[] = [];
  const bAcc: number[] = [];
  const substantiveClasses = classes.filter((c) => c !== "general_weak_signal");

  for (let b = 0; b < BOOTSTRAP_ITERS; b += 1) {
    const bTp = new Map<string, number>();
    const bFp = new Map<string, number>();
    const bFn = new Map<string, number>();
    let corr = 0;
    let tTp = 0;
    let tFp = 0;
    let tFn = 0;
    for (let k = 0; k < itemOutcomes.length; k += 1) {
      const idx = Math.floor(bRng() * itemOutcomes.length);
      const rec = itemOutcomes[idx];
      if (rec.primaryCorrect) corr += 1;
      for (const c of classes) {
        const inE = rec.expectedSet.has(c);
        const inP = rec.predictedSet.has(c);
        if (inE && inP) {
          bTp.set(c, (bTp.get(c) ?? 0) + 1);
          tTp += 1;
        } else if (!inE && inP) {
          bFp.set(c, (bFp.get(c) ?? 0) + 1);
          tFp += 1;
        } else if (inE && !inP) {
          bFn.set(c, (bFn.get(c) ?? 0) + 1);
          tFn += 1;
        }
      }
    }
    const f1For = (c: string) => {
      const tp = bTp.get(c) ?? 0;
      const fp = bFp.get(c) ?? 0;
      const fn = bFn.get(c) ?? 0;
      const p = tp + fp > 0 ? tp / (tp + fp) : 0;
      const r = tp + fn > 0 ? tp / (tp + fn) : 0;
      return p + r > 0 ? ((2 * p * r) / (p + r)) * 100 : 0;
    };
    const mAll = classes.reduce((acc, c) => acc + f1For(c), 0) / Math.max(1, classes.length);
    const mSub =
      substantiveClasses.reduce((acc, c) => acc + f1For(c), 0) /
      Math.max(1, substantiveClasses.length);
    const mp = tTp + tFp > 0 ? tTp / (tTp + tFp) : 0;
    const mr = tTp + tFn > 0 ? tTp / (tTp + tFn) : 0;
    const mi = mp + mr > 0 ? ((2 * mp * mr) / (mp + mr)) * 100 : 0;
    bMacro.push(mAll);
    bMacroSubst.push(mSub);
    bMicro.push(mi);
    bAcc.push((corr / Math.max(1, itemOutcomes.length)) * 100);
  }

  const macroF1Rounded = Math.round(macroF1 * 10) / 10;
  const macroF1SubstRounded = Math.round(aiDomainMacroF1 * 10) / 10;
  const leakageNotes: string[] = [];
  if (duplicateTitlesCount > 0) {
    leakageNotes.push(`${duplicateTitlesCount} duplicate title(s) detected in benchmark fixture.`);
  }
  if (exactContentDuplicatesCount > 0) {
    leakageNotes.push(
      `${exactContentDuplicatesCount} exact content duplicate(s) detected in benchmark fixture.`
    );
  }
  if (leakageNotes.length === 0) {
    leakageNotes.push(
      "Zero duplicate titles or exact content overlaps within OASIOS-External-Eval-v1; legacy 24-item self-authored gold set excluded."
    );
  }

  cachedBenchmark = {
    benchmark_name: fixture.benchmark_name,
    benchmark_version: fixture.version,
    classifier_version: CLASSIFIER_VERSION,
    classifier_sha256: computeClassifierSha256(),
    legacy_fixture_excluded: true,
    total_cases: fixture.items.length,
    multi_label_cases: multiLabelCases,
    overall_accuracy_pct: primaryAccPct,
    primary_accuracy_pct: primaryAccPct,
    multi_label_exact_match_pct: Math.round((exactMultiLabelMatch / n) * 1000) / 10,
    multi_label_jaccard_pct: Math.round((jaccardSum / n) * 1000) / 10,
    ai_domain_accuracy_pct: Math.round((aiPrimaryCorrect / Math.max(1, aiTotal)) * 1000) / 10,
    noise_rejection_rate_pct: Math.round((noiseRejected / Math.max(1, noiseTotal)) * 1000) / 10,
    macro_f1_pct: macroF1Rounded,
    macro_f1_substantive_pct: macroF1SubstRounded,
    ai_domain_macro_f1_pct: macroF1SubstRounded,
    micro_f1_pct: Math.round(microF1 * 10) / 10,
    bootstrap_ci95: {
      iterations: BOOTSTRAP_ITERS,
      seed: BOOTSTRAP_SEED,
      macro_f1_pct: percentile95(bMacro),
      macro_f1_substantive_pct: percentile95(bMacroSubst),
      micro_f1_pct: percentile95(bMicro),
      primary_accuracy_pct: percentile95(bAcc),
    },
    leakage_audit: {
      status: duplicateTitlesCount === 0 && exactContentDuplicatesCount === 0 ? "pass" : "warning",
      self_authored_fixture_excluded: true,
      duplicate_titles_count: duplicateTitlesCount,
      exact_content_duplicates_count: exactContentDuplicatesCount,
      notes: leakageNotes,
    },
    ai_context_gate: {
      ai_positive_count: gateTp + gateFn,
      non_ai_count: gateFp + gateTn,
      true_positives: gateTp,
      false_negatives: gateFn,
      false_positives: gateFp,
      true_negatives: gateTn,
      false_negative_rate_pct: gateFnrPct,
      false_positive_rate_pct: gateFprPct,
      max_allowed_fnr_pct: fixture.ai_context_gate_max_fnr_pct ?? null,
    },
    confusion_matrix: {
      labels: classes,
      matrix: confusionMatrix,
    },
    by_connector: byConnector,
    misclassified_cases: misclassified,
    per_class: perClass,
  };

  return cachedBenchmark;
}
