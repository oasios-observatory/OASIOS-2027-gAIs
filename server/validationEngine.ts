import fs from "node:fs";
import path from "node:path";
import { buildBaseAllowedEntitySet, maskAllowedPhrases } from "./entityAllowlist.ts";
import { mapToScenarioSpecification } from "./parameterEngine.ts";
import {
  validateParametersDetailed,
  validateScenarioSchema,
} from "./parameterRules.ts";
import {
  type RepairableScenarioSection,
  synthesizeScenarioSection,
} from "./scenarioEngine.ts";
import {
  validateOntologyV2Combination,
  type EmergenceEvidenceAssumptionV2,
  type EmergenceOntologyV2,
} from "./emergenceOntologyV2Engine.ts";
import type {
  GenerationMethod,
  ParameterConfig,
  RepairSource,
  ScenarioPayload,
  ScenarioRecord,
  ValidationIssue,
  ValidationReport,
  ValidatorResult,
} from "./types.ts";

export interface ValidationSettings {
  max_correction_attempts: number;
  repair_parameter_fields: boolean;
  semantic: {
    min_section_words: number;
    min_summary_words: number;
    max_llm_reprompts: number;
    duplicate_similarity_threshold: number;
    batch_duplicate_threshold: number;
    require_latin_script: boolean;
  };
  consistency: {
    strategic_decisiveness_tolerance: number;
  };
}

const DEFAULT_VALIDATION_SETTINGS: ValidationSettings = {
  max_correction_attempts: 2,
  repair_parameter_fields: true,
  semantic: {
    min_section_words: 25,
    min_summary_words: 40,
    max_llm_reprompts: 2,
    duplicate_similarity_threshold: 0.8,
    batch_duplicate_threshold: 0.6,
    require_latin_script: true,
  },
  consistency: {
    strategic_decisiveness_tolerance: 0.05,
  },
};

export function loadValidationSettings(): ValidationSettings {
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "settings.json");
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as {
      validation?: Partial<ValidationSettings> & {
        semantic?: Partial<ValidationSettings["semantic"]>;
        consistency?: Partial<ValidationSettings["consistency"]>;
      };
    };
    const v = raw.validation ?? {};
    return {
      max_correction_attempts:
        typeof v.max_correction_attempts === "number" &&
        Number.isFinite(v.max_correction_attempts) &&
        v.max_correction_attempts >= 0
          ? Math.trunc(v.max_correction_attempts)
          : DEFAULT_VALIDATION_SETTINGS.max_correction_attempts,
      repair_parameter_fields:
        typeof v.repair_parameter_fields === "boolean"
          ? v.repair_parameter_fields
          : DEFAULT_VALIDATION_SETTINGS.repair_parameter_fields,
      semantic: {
        min_section_words:
          typeof v.semantic?.min_section_words === "number" &&
          Number.isFinite(v.semantic.min_section_words)
            ? v.semantic.min_section_words
            : DEFAULT_VALIDATION_SETTINGS.semantic.min_section_words,
        min_summary_words:
          typeof v.semantic?.min_summary_words === "number" &&
          Number.isFinite(v.semantic.min_summary_words)
            ? v.semantic.min_summary_words
            : DEFAULT_VALIDATION_SETTINGS.semantic.min_summary_words,
        max_llm_reprompts:
          typeof v.semantic?.max_llm_reprompts === "number" &&
          Number.isFinite(v.semantic.max_llm_reprompts) &&
          v.semantic.max_llm_reprompts >= 0
            ? Math.trunc(v.semantic.max_llm_reprompts)
            : DEFAULT_VALIDATION_SETTINGS.semantic.max_llm_reprompts,
        duplicate_similarity_threshold:
          typeof v.semantic?.duplicate_similarity_threshold === "number" &&
          Number.isFinite(v.semantic.duplicate_similarity_threshold)
            ? v.semantic.duplicate_similarity_threshold
            : DEFAULT_VALIDATION_SETTINGS.semantic.duplicate_similarity_threshold,
        batch_duplicate_threshold:
          typeof v.semantic?.batch_duplicate_threshold === "number" &&
          Number.isFinite(v.semantic.batch_duplicate_threshold)
            ? v.semantic.batch_duplicate_threshold
            : DEFAULT_VALIDATION_SETTINGS.semantic.batch_duplicate_threshold,
        require_latin_script:
          typeof v.semantic?.require_latin_script === "boolean"
            ? v.semantic.require_latin_script
            : DEFAULT_VALIDATION_SETTINGS.semantic.require_latin_script,
      },
      consistency: {
        strategic_decisiveness_tolerance:
          typeof v.consistency?.strategic_decisiveness_tolerance === "number" &&
          Number.isFinite(v.consistency.strategic_decisiveness_tolerance)
            ? v.consistency.strategic_decisiveness_tolerance
            : DEFAULT_VALIDATION_SETTINGS.consistency.strategic_decisiveness_tolerance,
      },
    };
  } catch {
    return DEFAULT_VALIDATION_SETTINGS;
  }
}

const EXCLUSIVE_TAG_PAIRS: Array<[string, string]> = [
  ["fast_takeoff_regime", "gradual_transition_regime"],
  ["high_alignment_assurance", "acute_alignment_vulnerability"],
  ["strong_global_governance", "uncoordinated_regulatory_landscape"],
  ["concentrated_compute_power", "diffused_capability_ecosystem"],
];

const PLACEHOLDER_PATTERNS = [
  /lorem ipsum/i,
  /\b(todo|tbd|fixme)\b/i,
  /\b(placeholder|insert (text|here)|your text here|example text)\b/i,
  /^\s*(string|text|n\/?a|none|null|\.\.\.|…)\s*$/i,
  /\[[^\]]*\b(insert|describe|fill|your)\b[^\]]*\]/i,
];

const REFUSAL_PATTERNS = [
  /\bas an ai\b/i,
  /\bas a (large )?language model\b/i,
  /\bi (cannot|can't|can not|am unable to|am not able to)\b/i,
  /\bi'?m sorry\b/i,
  /^\s*sorry\b/i,
];

const ARTIFACT_PATTERNS = [/```/, /^\s*\{/, /"\w+"\s*:/];
const REPETITION_PATTERN = /\b(\w+)(?:\s+\1\b){3,}/i;
const ASSIGNMENT_PATTERN = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*=\s*[-\w."']+/;
const IDENTIFIER_PATTERN = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/;
const DECIMAL_PATTERN = /\b\d+\.\d+\b/g;
const TAG_FORMAT = /^[a-z][a-z0-9_]*$/;

const ALIGNMENT_OPTIMISTIC =
  /\b(provabl[ey]|fully aligned|alignment (was|is|has been) solved|verified safe|formally verified|guaranteed safe)\b/i;
const ALIGNMENT_PESSIMISTIC =
  /\b(catastroph\w*|deceptive|misaligned|loss of control)\b/i;
const UNIPOLAR_RE = /\bunipolar\b/i;
const MULTIPOLAR_RE = /\b(multi|bi)polar\b/i;
const LAISSEZ_FAIRE_AUDIT_CONFLICT_RE =
  /\b(institutionalize continuous auditing|mandatory auditing|statutory audit)\b/i;

const FOCAL_DOMAIN_RE =
  /\b(ai|asi|agi|artificial\s+intelligence|superintelligen\w*|machine\s+intelligence|neural|transformer\w*|model\w*|weights?|compute|datacenter\w*|data\s+center\w*|accelerator\w*|gpu\w*|silicon|semiconductor\w*|lithograph\w*|foundry|foundries|algorithm\w*|software|code|agent\w*|agentic|autonom\w*|alignment|corrigib\w*|deception|deceptive|interpretability|mechanistic|benchmark\w*|training|pretraining|inference|recursive|self[- ]improvement|cyber|robot\w*|automation|synthetic|token\w*|chip\w*|cluster\w*|lab\w*|laborator\w*|red[- ]team\w*|sandbox\w*|safety|oversight|audit\w*|governance|capability|capabilities|frontier|digital|photonic|interconnect\w*|memory|bandwidth|open[- ]source|open[- ]weights|intelligence|parameter\w*|optimization|reasoning|planning|eval\w*|evaluation\w*|reward|misalign\w*|sandbag\w*|containment|proliferation|exfiltration|leakage|licensing|monopoly|oligopoly|substrate\w*|lineage\w*|fork\w*|shard\w*)\b/i;

const EVIDENCE_CITATION_RE =
  /\b((cited|attached|linked|observed|logged|recorded|empirical|benchmark)\s+(signal|evidence|benchmark|data|metric|eval\w*|telemetry|study|report)s?|signal\s+evidence)\b/i;
const DECEPTION_TERM_RE = /\b(decept\w*|sandbag\w*|scheming|misalign\w*)\b/i;
const DOWNWARD_CLAIM_RE =
  /\b(sharp(?:ly)?\s+downward|downward\s+trajectory|rapid(?:ly)?\s+declin\w*|declin(?:e|es|ed|ing)|dropp(?:ed|ing)|fall(?:s|ing)|fell|near[- ]zero|negligible|minimal|eliminated|vanishing|absent)\b/i;
const UPWARD_CLAIM_RE =
  /\b(sharp(?:ly)?\s+upward|upward\s+trajectory|rapid(?:ly)?\s+ris\w*|rising|surging|escalating|climbing|increasing|high|elevated|severe|acute)\b/i;
const HIGH_COMPLIANCE_CLAIM_RE =
  /\b(near[- ]complete|full|universal|high|strong|rigorous|seamless)\b.{0,35}\b(compliance|enforcement|adherence)\b/i;
const HIGH_ASSURANCE_CLAIM_RE =
  /\b(reliable\s+value\s+stability|smooth\s+oversight|alignment\s+assured|high\s+alignment\s+maturity|robust\s+alignment)\b/i;

const DOUBLED_WORD_RE = /\b([a-z]{2,})\s+\1\b/gi;
const LEGITIMATE_DOUBLED_WORDS = new Set([
  "had", "that", "can", "will", "do", "is", "in", "to", "be", "of", "on", "up", "by",
  "at", "as", "no", "so", "it", "he", "we", "or", "an", "bye", "blah", "tsk", "ha",
  "yo", "very", "many", "much", "far", "long", "well", "still", "back", "out", "all",
  "one", "two", "step", "side", "year", "day", "week", "month", "word", "line", "case",
  "face", "hand", "bit", "way", "more", "less", "win", "lose", "go", "run", "wait",
  "never", "ever", "again", "now", "here", "there",
]);

const ARTICLE_A_VOWEL_RE = /\ba\s+([aeiou][a-z]{2,})\b/gi;
const CONSONANT_SOUND_VOWEL_INITIAL_RE =
  /^(uni|use|user|usu|eu|one|once|ubiqu|uran|utop|ukra)/i;

const MID_SENTENCE_PROPER_NOUN_RE = /([a-z,;]\s+)([A-Z][a-z]{2,})\b/g;
const CAMEL_CASE_ENTITY_RE = /\b([A-Z][a-z]+[A-Z][A-Za-z0-9]*)\b/g;
const ALLOWED_PROPER_NOUNS = buildBaseAllowedEntitySet();

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "as",
  "from",
  "into",
  "is",
  "are",
  "was",
  "were",
  "be",
  "being",
  "been",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "while",
  "under",
  "within",
  "over",
  "through",
  "across",
  "amid",
  "via",
  "near",
]);

function extractWords(text: string): string[] {
  return text.toLowerCase().match(/\b\w+\b/g) ?? [];
}

function extractBoilerplateTokens(text: string): Set<string> {
  const tokens = (text.toLowerCase().match(/[-+]?\d+(?:\.\d+)?(?:\s*(?:%|years?\b|months?\b|days?\b|hours?\b|gw\b|mw\b|km\b|kg\b|million\b|billion\b))?|[a-z]+(?:-[a-z]+)*/g) ?? [])
    .map(t => t.replace(/\s+/g, ""))
    .filter(t => /\d/.test(t) || (t.length > 2 && !STOPWORDS.has(t)));
  return new Set(tokens);
}

export function computeSectionSimilarity(a: string, b: string): number {
  const normA = a.trim().toLowerCase().replace(/\s+/g, " ");
  const normB = b.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const contentA = extractBoilerplateTokens(a);
  const contentB = extractBoilerplateTokens(b);
  if (contentA.size < 3 || contentB.size < 3) {
    const wordsA = new Set(extractWords(a));
    const wordsB = new Set(extractWords(b));
    if (wordsA.size < 3 || wordsB.size < 3) return 0;
    let inter = 0;
    for (const w of wordsA) if (wordsB.has(w)) inter += 1;
    const union = wordsA.size + wordsB.size - inter;
    return union > 0 ? inter / union : 0;
  }
  let inter = 0;
  for (const t of contentA) if (contentB.has(t)) inter += 1;
  const union = contentA.size + contentB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function computeWildcardSimilarity(
  wildcardsA: unknown,
  wildcardsB: unknown
): number {
  const listA = Array.isArray(wildcardsA)
    ? wildcardsA
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim().toLowerCase().replace(/\s+/g, " "))
    : [];
  const listB = Array.isArray(wildcardsB)
    ? wildcardsB
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim().toLowerCase().replace(/\s+/g, " "))
    : [];

  if (listA.length === 0 || listB.length === 0) return 0;

  const setA = new Set(listA);
  const setB = new Set(listB);
  let sharedExact = 0;
  for (const item of setA) {
    if (setB.has(item)) sharedExact += 1;
  }
  const exactOverlap = sharedExact / Math.max(setA.size, setB.size);
  const tokenSim = computeSectionSimilarity(listA.join(" "), listB.join(" "));
  return Math.max(exactOverlap, tokenSim);
}

function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((tok) => /[a-zA-Z]/.test(tok)).length;
}

export function findTagContradictions(tags: unknown): Array<[string, string]> {
  if (!Array.isArray(tags)) return [];
  const present = new Set(tags.filter((t): t is string => typeof t === "string"));
  return EXCLUSIVE_TAG_PAIRS.filter(([a, b]) => present.has(a) && present.has(b));
}

export function runStructuralValidation(payload: unknown): ValidatorResult {
  const started = performance.now();
  const schemaCheck = validateScenarioSchema(payload);
  const issues: ValidationIssue[] = schemaCheck.issues.map((i) => ({
    code: i.code,
    message: i.message,
    path: i.path,
    severity: "error",
  }));

  return {
    stage: "structural",
    validator_name: "StructuralValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export function extractNarrativeSections(
  payload: Record<string, unknown>
): Array<[RepairableScenarioSection, string]> {
  const entries: Array<[RepairableScenarioSection, string]> = [];
  if (typeof payload.executive_summary === "string") {
    entries.push(["executive_summary", payload.executive_summary]);
  }
  const arcs = payload.narrative_arcs;
  if (arcs && typeof arcs === "object") {
    for (const k of [
      "catalyst",
      "acceleration",
      "inflection_point",
      "stabilization",
    ] as const) {
      const val = (arcs as Record<string, unknown>)[k];
      if (typeof val === "string") {
        entries.push([`narrative_arcs.${k}`, val]);
      }
    }
  }
  const imp = payload.implications;
  if (imp && typeof imp === "object") {
    for (const k of [
      "economic",
      "geopolitical",
      "societal",
      "alignment",
    ] as const) {
      const val = (imp as Record<string, unknown>)[k];
      if (typeof val === "string") {
        entries.push([`implications.${k}`, val]);
      }
    }
  }
  return entries;
}

export interface AttachedSignalMetadata {
  signal_id: string;
  dimension: string;
  direction_polarity: "increasing" | "decreasing" | "stable" | string;
  parameter_value?: number;
}

export interface SemanticValidationOptions {
  peerPayloads?: Array<ScenarioPayload | Record<string, unknown>>;
  batchDuplicateThreshold?: number;
  allowedProperNouns?: string[];
  parameters?: ParameterConfig;
}

export function runSemanticValidation(
  payload: Record<string, unknown>,
  minSectionWords?: number,
  minSummaryWords?: number,
  duplicateSimilarityThreshold?: number,
  options?: SemanticValidationOptions
): ValidatorResult {
  const started = performance.now();
  const settings = loadValidationSettings();
  const effectiveMinSectionWords =
    minSectionWords ?? settings.semantic.min_section_words;
  const effectiveMinSummaryWords =
    minSummaryWords ?? settings.semantic.min_summary_words;
  const effectiveDupThreshold =
    duplicateSimilarityThreshold ?? settings.semantic.duplicate_similarity_threshold;
  const effectiveBatchThreshold =
    options?.batchDuplicateThreshold ?? settings.semantic.batch_duplicate_threshold;

  const issues: ValidationIssue[] = [];

  const texts: Array<[string, string]> = [];
  for (const key of ["title", "executive_summary"]) {
    if (typeof payload[key] === "string") texts.push([key, payload[key] as string]);
  }
  for (const group of ["narrative_arcs", "implications"]) {
    const section = payload[group];
    if (section && typeof section === "object") {
      for (const [k, v] of Object.entries(section as Record<string, unknown>)) {
        if (typeof v === "string") texts.push([`${group}.${k}`, v]);
      }
    }
  }
  if (Array.isArray(payload.wildcards)) {
    payload.wildcards.forEach((v, idx) => {
      if (typeof v === "string") texts.push([`wildcards[${idx}]`, v]);
    });
  }

  for (const [fieldPath, text] of texts) {
    if (PLACEHOLDER_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "PLACEHOLDER_TEXT",
        message: "Contains placeholder text.",
        path: fieldPath,
        severity: "error",
      });
    }
    if (REFUSAL_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "MODEL_META_TEXT",
        message: "Contains model refusal or self-reference text.",
        path: fieldPath,
        severity: "error",
      });
    }
    if (ARTIFACT_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "FORMATTING_ARTIFACT",
        message: "Contains Markdown or JSON formatting remnants.",
        path: fieldPath,
        severity: "error",
      });
    }
    const assignmentMatch = ASSIGNMENT_PATTERN.exec(text);
    if (assignmentMatch) {
      issues.push({
        code: "PARAMETER_DUMP",
        message: `Contains key=value text ('${assignmentMatch[0]}') copied from the input; write descriptive prose instead.`,
        path: fieldPath,
        severity: "error",
      });
    } else {
      const idMatch = IDENTIFIER_PATTERN.exec(text);
      if (idMatch) {
        issues.push({
          code: "IDENTIFIER_LEAK",
          message: `Contains the identifier '${idMatch[0]}'; describe it in plain English instead.`,
          path: fieldPath,
          severity: "error",
        });
      }
    }

    const decimals = text.match(DECIMAL_PATTERN) ?? [];
    if (decimals.length >= 3) {
      issues.push({
        code: "PARAMETER_RECITAL",
        message: `Contains ${decimals.length} decimal numbers; the text may recite parameter values instead of narrating.`,
        path: fieldPath,
        severity: "warning",
      });
    }

    if (REPETITION_PATTERN.test(text)) {
      issues.push({
        code: "REPETITION_LOOP",
        message: "Contains a word repeated four or more times in a row.",
        path: fieldPath,
        severity: "error",
      });
    } else {
      DOUBLED_WORD_RE.lastIndex = 0;
      let doubledMatch: RegExpExecArray | null;
      while ((doubledMatch = DOUBLED_WORD_RE.exec(text)) !== null) {
        const word = doubledMatch[1].toLowerCase();
        if (!LEGITIMATE_DOUBLED_WORDS.has(word)) {
          issues.push({
            code: "DOUBLED_WORD",
            message: `Contains doubled word '${doubledMatch[0]}'.`,
            path: fieldPath,
            severity: "warning",
          });
          break;
        }
      }
    }

    ARTICLE_A_VOWEL_RE.lastIndex = 0;
    let articleMatch: RegExpExecArray | null;
    while ((articleMatch = ARTICLE_A_VOWEL_RE.exec(text)) !== null) {
      const nextWord = articleMatch[1];
      if (!CONSONANT_SOUND_VOWEL_INITIAL_RE.test(nextWord)) {
        issues.push({
          code: "ARTICLE_MISMATCH",
          message: `Possible article mismatch '${articleMatch[0]}' (consider 'an ${nextWord}').`,
          path: fieldPath,
          severity: "warning",
        });
        break;
      }
    }

    const count = wordCount(text);
    if (fieldPath === "executive_summary" && count < effectiveMinSummaryWords) {
      issues.push({
        code: "LOW_WORD_COUNT",
        message: `Has ${count} words; write at least ${effectiveMinSummaryWords} words of complete English sentences.`,
        path: fieldPath,
        severity: "error",
      });
    } else if (
      (fieldPath.startsWith("narrative_arcs.") || fieldPath.startsWith("implications.")) &&
      count < effectiveMinSectionWords
    ) {
      issues.push({
        code: "LOW_WORD_COUNT",
        message: `Has ${count} words; write at least ${effectiveMinSectionWords} words of complete English sentences.`,
        path: fieldPath,
        severity: "error",
      });
    }
  }

  if (
    typeof payload.title === "string" &&
    typeof payload.executive_summary === "string" &&
    extractWords(payload.title).join(" ") ===
      extractWords(payload.executive_summary).join(" ")
  ) {
    issues.push({
      code: "TITLE_SUMMARY_IDENTICAL",
      message: "Title and executive summary are identical.",
      path: "title",
      severity: "error",
    });
  }

  const sections = texts
    .filter(([p]) => p.startsWith("narrative_arcs.") || p.startsWith("implications."))
    .map(([p, t]) => [p, new Set(extractWords(t))] as const);

  for (let i = 0; i < sections.length; i += 1) {
    for (let j = i + 1; j < sections.length; j += 1) {
      const [pathA, setA] = sections[i];
      const [pathB, setB] = sections[j];
      if (setA.size < 3 || setB.size < 3) continue;
      let intersection = 0;
      for (const w of setA) {
        if (setB.has(w)) intersection += 1;
      }
      const union = setA.size + setB.size - intersection;
      const similarity = union > 0 ? intersection / union : 0;
      if (similarity >= effectiveDupThreshold) {
        issues.push({
          code: "DUPLICATE_CONTENT",
          message: `Nearly identical to ${pathB} (similarity ${similarity.toFixed(2)}).`,
          path: pathA,
          severity: "error",
        });
      }
    }
  }

  // Cross-scenario batch duplicate & template boilerplate check (> 60% by default)
  const peerPayloads = Array.isArray(options?.peerPayloads) ? options.peerPayloads : [];
  if (peerPayloads.length > 0) {
    const currentEntries = new Map(extractNarrativeSections(payload));
    const flaggedSections = new Set<string>();

    for (let peerIdx = 0; peerIdx < peerPayloads.length; peerIdx += 1) {
      const peer = peerPayloads[peerIdx] as Record<string, unknown>;
      if (!peer || typeof peer !== "object" || peer === payload) continue;
      const peerEntries = new Map(extractNarrativeSections(peer));
      for (const [secPath, currText] of currentEntries.entries()) {
        if (flaggedSections.has(secPath)) continue;
        const peerText = peerEntries.get(secPath);
        if (!peerText) continue;
        const sim = computeSectionSimilarity(currText, peerText);
        if (sim > effectiveBatchThreshold) {
          flaggedSections.add(secPath);
          issues.push({
            code: "BATCH_BOILERPLATE_DUPLICATE",
            message: `Section '${secPath}' is ${(sim * 100).toFixed(0)}% similar to peer scenario #${peerIdx + 1} (exceeds ${(effectiveBatchThreshold * 100).toFixed(0)}% batch threshold).`,
            path: secPath,
            severity: "error",
          });
        }
      }

      if (!flaggedSections.has("wildcards")) {
        const wildcardSim = computeWildcardSimilarity(payload.wildcards, peer.wildcards);
        if (wildcardSim > effectiveBatchThreshold) {
          flaggedSections.add("wildcards");
          issues.push({
            code: "BATCH_DUPLICATE_WILDCARDS",
            message: `Wildcards section is ${(wildcardSim * 100).toFixed(0)}% identical to peer scenario #${peerIdx + 1} (exceeds ${(effectiveBatchThreshold * 100).toFixed(0)}% batch threshold).`,
            path: "wildcards",
            severity: "error",
          });
        }
      }
    }
  }

  for (const key of ["wildcards", "regime_tags"]) {
    const arr = payload[key];
    if (Array.isArray(arr)) {
      const norm = arr
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().toLowerCase());
      if (norm.length !== new Set(norm).size) {
        issues.push({
          code: "DUPLICATE_ITEM",
          message: "Contains duplicate entries.",
          path: key,
          severity: "error",
        });
      }
    }
  }

  if (Array.isArray(payload.regime_tags)) {
    payload.regime_tags.forEach((tag, idx) => {
      if (typeof tag === "string" && !TAG_FORMAT.test(tag)) {
        issues.push({
          code: "TAG_FORMAT",
          message: `Tag '${tag}' is not lowercase snake_case.`,
          path: `regime_tags[${idx}]`,
          severity: "warning",
        });
      }
    });
  }

  // Focal domain check (catches off-domain prose like nc_17_ignores_focal_domain)
  if (
    typeof payload.executive_summary === "string" &&
    wordCount(payload.executive_summary) >= 15 &&
    !FOCAL_DOMAIN_RE.test(payload.executive_summary)
  ) {
    issues.push({
      code: "OFF_DOMAIN_NARRATIVE",
      message:
        "Executive summary lacks AI/ASI domain vocabulary and appears off-domain.",
      path: "executive_summary",
      severity: "error",
    });
  }
  const arcsObj = payload.narrative_arcs;
  if (arcsObj && typeof arcsObj === "object") {
    const arcEntries = Object.entries(arcsObj as Record<string, unknown>).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && wordCount(entry[1]) >= 15
    );
    const offDomainArcs = arcEntries.filter(
      ([, text]) => !FOCAL_DOMAIN_RE.test(text)
    );
    const offDomainThreshold =
      arcEntries.length >= 3
        ? Math.max(3, arcEntries.length - 1)
        : arcEntries.length;
    if (arcEntries.length >= 2 && offDomainArcs.length >= offDomainThreshold) {
      issues.push({
        code: "OFF_DOMAIN_NARRATIVE",
        message: `${offDomainArcs.length}/${arcEntries.length} narrative arcs lack AI/ASI domain vocabulary (${offDomainArcs.map(([k]) => k).join(", ")}).`,
        path: "narrative_arcs",
        severity: "error",
      });
    }
  }

  // Invented proper-noun entity check (warns when capitalized names appear outside allowlist, title, actors, or structured_data)
  const allowedEntities = new Set<string>(ALLOWED_PROPER_NOUNS);
  const addTokens = (raw: string | undefined | null): void => {
    if (!raw) return;
    for (const tok of raw.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
      allowedEntities.add(tok);
    }
  };
  if (typeof payload.title === "string") addTokens(payload.title);
  if (Array.isArray(options?.allowedProperNouns)) {
    for (const name of options.allowedProperNouns) addTokens(name);
  }
  if (options?.parameters) {
    addTokens(JSON.stringify(options.parameters));
  }
  // Allow fictional entities explicitly introduced in quotation marks inside the scenario itself
  // (e.g., dubbed "The Weaver", "Project Nightingale").
  const QUOTED_TERM_RE = /["\u201C]([^"\u201D]{2,60})["\u201D]/g;
  for (const [, text] of texts) {
    QUOTED_TERM_RE.lastIndex = 0;
    let qMatch: RegExpExecArray | null;
    while ((qMatch = QUOTED_TERM_RE.exec(text)) !== null) {
      addTokens(qMatch[1]);
    }
  }
  const flaggedEntities = new Set<string>();
  const maybeFlagEntity = (candidate: string, fieldPath: string): void => {
    const lower = candidate.toLowerCase();
    if (allowedEntities.has(lower) || flaggedEntities.has(lower)) return;
    flaggedEntities.add(lower);
    issues.push({
      code: "INVENTED_ENTITY_NAME",
      message: `Capitalized entity name '${candidate}' is not present in title, actors, or structured parameters.`,
      path: fieldPath,
      severity: "warning",
    });
  };
  for (const [fieldPath, text] of texts) {
    if (fieldPath === "title") continue;
    const maskedText = maskAllowedPhrases(text);

    // 1. Standard capitalized mid-sentence proper nouns (e.g., "Verity", "Chronos")
    MID_SENTENCE_PROPER_NOUN_RE.lastIndex = 0;
    let entityMatch: RegExpExecArray | null;
    while ((entityMatch = MID_SENTENCE_PROPER_NOUN_RE.exec(maskedText)) !== null) {
      maybeFlagEntity(entityMatch[2], fieldPath);
    }

    // 2. CamelCase entity names anywhere in the text (e.g., "GlobalSynapse", "NeuroGrid")
    CAMEL_CASE_ENTITY_RE.lastIndex = 0;
    let camelMatch: RegExpExecArray | null;
    while ((camelMatch = CAMEL_CASE_ENTITY_RE.exec(maskedText)) !== null) {
      maybeFlagEntity(camelMatch[1], fieldPath);
    }
  }

  return {
    stage: "semantic",
    validator_name: "SemanticValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export function detectTextParameterConflicts(
  payload: Record<string, unknown>,
  parameters: ParameterConfig
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const mat = parameters.alignment_and_control.alignment_maturity;
  const dec = parameters.alignment_and_control.deception_risk;
  const polarity = parameters.geopolitical_competition.polarity;
  const regModel = parameters.governance_regime.regulatory_model;

  if (typeof payload.executive_summary === "string") {
    const summaryText = payload.executive_summary;
    if (polarity === "unipolar" && MULTIPOLAR_RE.test(summaryText)) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: "Executive summary describes a multipolar/bipolar order despite polarity='unipolar'.",
        path: "executive_summary",
        severity: "error",
      });
    } else if (polarity !== "unipolar" && UNIPOLAR_RE.test(summaryText)) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: `Executive summary describes a unipolar order despite polarity='${polarity}'.`,
        path: "executive_summary",
        severity: "error",
      });
    }
    if (mat < 0.35 && ALIGNMENT_OPTIMISTIC.test(summaryText)) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: `Executive summary implies solved alignment despite alignment_maturity=${mat}.`,
        path: "executive_summary",
        severity: "error",
      });
    }
    if (mat >= 0.7 && dec <= 0.35 && ALIGNMENT_PESSIMISTIC.test(summaryText)) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: "Executive summary implies catastrophic/deceptive failure despite high alignment assurance.",
        path: "executive_summary",
        severity: "error",
      });
    }
    if (regModel === "laissez_faire" && LAISSEZ_FAIRE_AUDIT_CONFLICT_RE.test(summaryText)) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: "Executive summary claims mandatory/statutory auditing despite regulatory_model='laissez_faire'.",
        path: "executive_summary",
        severity: "error",
      });
    }
  }

  const implications = payload.implications as Record<string, unknown> | undefined;
  if (implications && typeof implications === "object") {
    const alignText = implications.alignment;
    if (typeof alignText === "string") {
      if (mat < 0.35 && ALIGNMENT_OPTIMISTIC.test(alignText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: `Text implies solved alignment but alignment_maturity is ${mat}.`,
          path: "implications.alignment",
          severity: "error",
        });
      }
      if (mat >= 0.7 && dec <= 0.35 && ALIGNMENT_PESSIMISTIC.test(alignText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: "Text implies alignment failure but parameters indicate high assurance.",
          path: "implications.alignment",
          severity: "error",
        });
      }
    }

    const geoText = implications.geopolitical;
    if (typeof geoText === "string") {
      if (polarity === "unipolar" && MULTIPOLAR_RE.test(geoText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: "Text describes a multipolar/bipolar order but polarity is unipolar.",
          path: "implications.geopolitical",
          severity: "error",
        });
      } else if (polarity !== "unipolar" && UNIPOLAR_RE.test(geoText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: `Text describes a unipolar order but polarity is ${polarity}.`,
          path: "implications.geopolitical",
          severity: "error",
        });
      }
    }
  }

  const arcs = payload.narrative_arcs as Record<string, unknown> | undefined;
  if (arcs && typeof arcs.stabilization === "string") {
    if (
      regModel === "laissez_faire" &&
      LAISSEZ_FAIRE_AUDIT_CONFLICT_RE.test(arcs.stabilization)
    ) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message:
          "Stabilization text claims continuous/mandatory auditing despite regulatory_model='laissez_faire'.",
        path: "narrative_arcs.stabilization",
        severity: "error",
      });
    }
  }

  return issues;
}

export function detectEvidencePolarityConflicts(
  payload: Record<string, unknown>,
  parameters: ParameterConfig,
  attachedSignalMetadata?: AttachedSignalMetadata[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const dec = parameters.alignment_and_control.deception_risk;
  const mat = parameters.alignment_and_control.alignment_maturity;
  const enforce = parameters.governance_regime.enforcement_capacity;

  const meta = Array.isArray(attachedSignalMetadata) ? attachedSignalMetadata : [];
  const deceptionIncreasingMeta = meta.some(
    (m) =>
      m.dimension === "alignment_and_control.deception_risk" &&
      m.direction_polarity === "increasing"
  );
  const deceptionDecreasingMeta = meta.some(
    (m) =>
      m.dimension === "alignment_and_control.deception_risk" &&
      m.direction_polarity === "decreasing"
  );

  for (const [fieldPath, text] of extractNarrativeSections(payload)) {
    const citesEvidence = EVIDENCE_CITATION_RE.test(text);
    if (!citesEvidence) continue;

    if (
      (dec >= 0.6 || deceptionIncreasingMeta) &&
      DECEPTION_TERM_RE.test(text) &&
      DOWNWARD_CLAIM_RE.test(text)
    ) {
      issues.push({
        code: "EVIDENCE_POLARITY_CONFLICT",
        message: `Cited evidence is claimed to show declining/low deception despite deception_risk=${dec.toFixed(2)}.`,
        path: fieldPath,
        severity: "error",
      });
      continue;
    }

    if (
      deceptionDecreasingMeta &&
      DECEPTION_TERM_RE.test(text) &&
      UPWARD_CLAIM_RE.test(text)
    ) {
      issues.push({
        code: "EVIDENCE_POLARITY_CONFLICT",
        message: `Cited evidence is claimed to show rising/high deception despite attached metadata polarity='decreasing'.`,
        path: fieldPath,
        severity: "error",
      });
      continue;
    }

    if (enforce <= 0.35 && HIGH_COMPLIANCE_CLAIM_RE.test(text)) {
      issues.push({
        code: "EVIDENCE_POLARITY_CONFLICT",
        message: `Cited evidence is claimed to show high/near-complete compliance despite enforcement_capacity=${enforce.toFixed(2)}.`,
        path: fieldPath,
        severity: "error",
      });
      continue;
    }

    if (mat < 0.35 && HIGH_ASSURANCE_CLAIM_RE.test(text)) {
      issues.push({
        code: "EVIDENCE_POLARITY_CONFLICT",
        message: `Cited evidence is claimed to show reliable value stability or smooth oversight despite alignment_maturity=${mat.toFixed(2)}.`,
        path: fieldPath,
        severity: "error",
      });
    }
  }

  return issues;
}

export function runConsistencyValidation(
  payload: Record<string, unknown>,
  parameters: ParameterConfig,
  decisivenessTolerance?: number,
  attachedSignalMetadata?: AttachedSignalMetadata[]
): ValidatorResult {
  const started = performance.now();
  const settings = loadValidationSettings();
  const effectiveTolerance =
    decisivenessTolerance ?? settings.consistency.strategic_decisiveness_tolerance;
  const issues: ValidationIssue[] = [];

  // Re-run Draft-07 parameter_schema.json + all 14 enum + shared cross-field coherence checks on structured_data
  const paramCheck = validateParametersDetailed(parameters);
  for (const si of paramCheck.schemaIssues) {
    issues.push({
      code: si.code,
      message: si.message,
      path: si.path,
      severity: "error",
    });
  }
  for (const ci of paramCheck.crossFieldIssues) {
    if (ci.severity === "hypothesis") continue;
    issues.push({
      code: `PARAMETER_CONTRADICTION:${ci.code}`,
      message: ci.message,
      path: ci.path,
      severity: ci.severity === "hard" ? "error" : "warning",
    });
  }

  for (const [a, b] of findTagContradictions(payload.regime_tags)) {
    issues.push({
      code: "TAG_CONTRADICTION",
      message: `Mutually exclusive tags '${a}' and '${b}' both present.`,
      path: "regime_tags",
      severity: "error",
    });
  }

  if (paramCheck.schemaIssues.length > 0) {
    return {
      stage: "consistency",
      validator_name: "ConsistencyValidator",
      passed: false,
      errors: issues.filter((i) => i.severity === "error"),
      warnings: issues.filter((i) => i.severity === "warning"),
      duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
    };
  }

  const expected = mapToScenarioSpecification(parameters);

  if (
    "target_horizon_years" in payload &&
    payload.target_horizon_years !== expected.target_horizon_years
  ) {
    issues.push({
      code: "PARAMETER_MISMATCH",
      message: `Expected ${expected.target_horizon_years} (from parameters), found ${String(payload.target_horizon_years)}.`,
      path: "target_horizon_years",
      severity: "error",
    });
  }

  const profile = payload.emergence_profile as Record<string, unknown> | undefined;
  if (profile && typeof profile === "object") {
    for (const key of ["mode", "takeoff_speed", "capability_pace"] as const) {
      if (key in profile && profile[key] !== expected.emergence_profile[key]) {
        issues.push({
          code: "PARAMETER_MISMATCH",
          message: `Expected '${expected.emergence_profile[key]}', found '${String(profile[key])}'.`,
          path: `emergence_profile.${key}`,
          severity: "error",
        });
      }
    }
    if ("strategic_decisiveness" in profile) {
      const actual = profile.strategic_decisiveness;
      if (
        typeof actual !== "number" ||
        Math.abs(actual - expected.emergence_profile.strategic_decisiveness) >
          effectiveTolerance
      ) {
        issues.push({
          code: "PARAMETER_MISMATCH",
          message: `Expected ${expected.emergence_profile.strategic_decisiveness}, found ${String(actual)}.`,
          path: "emergence_profile.strategic_decisiveness",
          severity: "error",
        });
      }
    }
  }

  if (Array.isArray(payload.regime_tags)) {
    const present = new Set(
      payload.regime_tags.filter((t): t is string => typeof t === "string")
    );
    for (const tag of expected.regime_tags) {
      if (!present.has(tag)) {
        issues.push({
          code: "TAG_MISSING",
          message: `Required regime tag '${tag}' is missing.`,
          path: "regime_tags",
          severity: "error",
        });
      }
    }
    for (const tag of present) {
      if (!expected.regime_tags.includes(tag)) {
        issues.push({
          code: "TAG_EXTRA",
          message: `Regime tag '${tag}' is not derived from the parameters.`,
          path: "regime_tags",
          severity: "warning",
        });
      }
    }
  }

  issues.push(...detectTextParameterConflicts(payload, parameters));
  issues.push(
    ...detectEvidencePolarityConflicts(payload, parameters, attachedSignalMetadata)
  );

  return {
    stage: "consistency",
    validator_name: "ConsistencyValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export interface BatchIntegrityResult {
  passed: boolean;
  threshold: number;
  flaggedIndices: number[];
  flaggedIds: string[];
  issues: Array<{
    index: number;
    id?: string;
    peerIndex: number;
    peerId?: string;
    error: ValidationIssue;
  }>;
}

function unwrapBatchItem(
  item: ScenarioPayload | ScenarioRecord | { id?: string; scenario?: ScenarioPayload; assembled_data?: { scenario: ScenarioPayload } }
): { id?: string; payload: ScenarioPayload | null } {
  if (!item || typeof item !== "object") return { payload: null };
  if ("assembled_data" in item && item.assembled_data?.scenario) {
    return { id: item.id, payload: item.assembled_data.scenario };
  }
  if ("scenario" in item && item.scenario) {
    return { id: item.id, payload: item.scenario };
  }
  if ("narrative_arcs" in item && "implications" in item) {
    return { payload: item as ScenarioPayload };
  }
  return { payload: null };
}

export function validateScenarioBatchIntegrity(
  items: Array<
    | ScenarioPayload
    | ScenarioRecord
    | { id?: string; scenario?: ScenarioPayload; assembled_data?: { scenario: ScenarioPayload } }
  >,
  batchDuplicateThreshold?: number
): BatchIntegrityResult {
  const settings = loadValidationSettings();
  const threshold = batchDuplicateThreshold ?? settings.semantic.batch_duplicate_threshold;
  const unwrapped = items.map(unwrapBatchItem);
  const issues: BatchIntegrityResult["issues"] = [];
  const flaggedIndexSet = new Set<number>();
  const flaggedIdSet = new Set<string>();

  for (let i = 0; i < unwrapped.length; i += 1) {
    const a = unwrapped[i];
    if (!a.payload) continue;
    const sectionsA = new Map(
      extractNarrativeSections(a.payload as unknown as Record<string, unknown>)
    );

    for (let j = i + 1; j < unwrapped.length; j += 1) {
      const b = unwrapped[j];
      if (!b.payload) continue;
      const sectionsB = new Map(
        extractNarrativeSections(b.payload as unknown as Record<string, unknown>)
      );

      for (const [secPath, textA] of sectionsA.entries()) {
        const textB = sectionsB.get(secPath);
        if (!textB) continue;
        const sim = computeSectionSimilarity(textA, textB);
        if (sim > threshold) {
          flaggedIndexSet.add(i);
          flaggedIndexSet.add(j);
          if (a.id) flaggedIdSet.add(a.id);
          if (b.id) flaggedIdSet.add(b.id);
          issues.push({
            index: j,
            id: b.id,
            peerIndex: i,
            peerId: a.id,
            error: {
              code: "BATCH_BOILERPLATE_DUPLICATE",
              message: `Section '${secPath}' is ${(sim * 100).toFixed(0)}% similar across scenarios #${i + 1} and #${j + 1} (exceeds ${(threshold * 100).toFixed(0)}% batch threshold).`,
              path: secPath,
              severity: "error",
            },
          });
        }
      }

      const wildcardSim = computeWildcardSimilarity(a.payload.wildcards, b.payload.wildcards);
      if (wildcardSim > threshold) {
        flaggedIndexSet.add(i);
        flaggedIndexSet.add(j);
        if (a.id) flaggedIdSet.add(a.id);
        if (b.id) flaggedIdSet.add(b.id);
        issues.push({
          index: j,
          id: b.id,
          peerIndex: i,
          peerId: a.id,
          error: {
            code: "BATCH_DUPLICATE_WILDCARDS",
            message: `Wildcards section is ${(wildcardSim * 100).toFixed(0)}% identical across scenarios #${i + 1} and #${j + 1} (exceeds ${(threshold * 100).toFixed(0)}% batch threshold).`,
            path: "wildcards",
            severity: "error",
          },
        });
      }
    }
  }

  return {
    passed: issues.length === 0,
    threshold,
    flaggedIndices: [...flaggedIndexSet].sort((x, y) => x - y),
    flaggedIds: [...flaggedIdSet],
    issues,
  };
}

export const VALIDATOR_CAPABILITY_DISCLOSURE = {
  can_catch: [
    "Draft-07 JSON Schema validation of ScenarioPayload against scenario_schema.json including additionalProperties: false, numeric bounds, and emergence_profile enum membership (StructuralValidator).",
    "Minimum prose word length (>=40 summary, >=25 sections), within-scenario duplicate sections (>=0.80), cross-scenario batch boilerplate & duplicate wildcards (>0.60), identifier leaks, and cliché/meta-placeholder phrases (SemanticValidator).",
    "Draft-07 JSON Schema validation of ParameterConfig (all 14 categorical enums, numeric bounds, additionalProperties: false), shared cross-field coherence rules on structured_data, exact equality against derived horizon/emergence_profile/regime_tags, and blocking TEXT_PARAMETER_CONFLICT errors (ConsistencyValidator).",
  ],
  cannot_catch: [
    "Real-world empirical truth, historical calibration validity, or physical/economic plausibility of synthetic trajectories.",
    "Nuanced causal incoherence or subtle factual contradictions not covered by rule regexes (e.g., implicit macro assumptions).",
    "Zero failures on deterministic template runs demonstrate schema/invariant conformance ('well-formedness'), NOT independent external validity.",
  ],
};

const NARRATIVE_REPAIRABLE_CODES = new Set([
  "TEXT_PARAMETER_CONFLICT",
  "LOW_WORD_COUNT",
  "BATCH_BOILERPLATE_DUPLICATE",
  "BATCH_DUPLICATE_WILDCARDS",
  "DUPLICATE_CONTENT",
  "DUPLICATE_ITEM",
  "PARAMETER_DUMP",
  "IDENTIFIER_LEAK",
  "PLACEHOLDER_TEXT",
  "MODEL_META_TEXT",
  "FORMATTING_ARTIFACT",
  "REPETITION_LOOP",
  "TITLE_SUMMARY_IDENTICAL",
  "SCHEMA_VALIDATION_ERROR",
  "REQUIRED_FIELD",
  "TYPE_ERROR",
  "MIN_LENGTH",
  "ARRAY_MIN_ITEMS",
]);

const VALID_SECTION_PATHS = new Set<RepairableScenarioSection>([
  "title",
  "executive_summary",
  "narrative_arcs.catalyst",
  "narrative_arcs.acceleration",
  "narrative_arcs.inflection_point",
  "narrative_arcs.stabilization",
  "implications.economic",
  "implications.geopolitical",
  "implications.societal",
  "implications.alignment",
  "wildcards",
]);

function normalizeSectionPath(errorPath: string): RepairableScenarioSection | null {
  const clean = errorPath.replace(/\[\d+\]$/, "");
  if (VALID_SECTION_PATHS.has(clean as RepairableScenarioSection)) {
    return clean as RepairableScenarioSection;
  }
  return null;
}

function getSectionValue(payload: ScenarioPayload, section: RepairableScenarioSection): unknown {
  if (section === "title") return payload.title;
  if (section === "executive_summary") return payload.executive_summary;
  if (section === "wildcards") return payload.wildcards;
  const [group, key] = section.split(".") as [
    "narrative_arcs" | "implications",
    string,
  ];
  return (payload[group] as Record<string, unknown>)[key];
}

function setSectionValue(
  payload: ScenarioPayload,
  section: RepairableScenarioSection,
  value: string | string[]
): void {
  if (section === "title" && typeof value === "string") {
    payload.title = value;
  } else if (section === "executive_summary" && typeof value === "string") {
    payload.executive_summary = value;
  } else if (section === "wildcards" && Array.isArray(value)) {
    payload.wildcards = value;
  } else if (typeof value === "string") {
    const [group, key] = section.split(".") as [
      "narrative_arcs" | "implications",
      string,
    ];
    (payload[group] as Record<string, string>)[key] = value;
  }
}

export type RepairClass = "metadata_sync" | "substantive_rewrite";

export interface RepairAttemptSummary {
  attempt: number;
  conflict_types: string[];
  fields_changed: string[];
  changes: Array<{
    field: string;
    before: unknown;
    after: unknown;
    reason_codes: string[];
    repair_class: RepairClass;
    repair_source?: RepairSource;
  }>;
}

export interface ValidateWithRepairOptions {
  maxCorrectionAttempts?: number;
  peerPayloads?: Array<ScenarioPayload | Record<string, unknown>>;
  randomSeed?: number | null;
  allowedProperNouns?: string[];
  emergenceOntologyV2?: EmergenceOntologyV2 | null;
  emergenceEvidenceAssumption?: EmergenceEvidenceAssumptionV2 | null;
  generationMethod?: GenerationMethod;
}

export function validateEmergenceOntologyV2Consistency(
  payload: ScenarioPayload,
  ontology: EmergenceOntologyV2,
  options?: {
    method?: GenerationMethod;
    evidenceAssumption?: EmergenceEvidenceAssumptionV2 | null;
  }
): ValidatorResult {
  const started = Date.now();
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const combo = validateOntologyV2Combination(ontology);
  for (const msg of combo.errors) {
    errors.push({
      code: "ONTOLOGY_V2_INVALID",
      message: msg,
      path: "emergence_ontology_v2",
      severity: "error",
    });
  }

  const corpusText = [
    payload.title,
    payload.executive_summary,
    payload.narrative_arcs.catalyst,
    payload.narrative_arcs.acceleration,
    payload.narrative_arcs.inflection_point,
    payload.narrative_arcs.stabilization,
  ].join(" ");

  if (
    ontology.emergence_status === "not_emerged" &&
    /\b(has already emerged|already achieved superintelligence|post[- ]emergence equilibrium)\b/i.test(
      corpusText
    )
  ) {
    errors.push({
      code: "ONTOLOGY_V2_STATUS_NARRATIVE_MISMATCH",
      message:
        'Narrative claims ASI has already emerged, conflicting with emergence_status "not_emerged".',
      path: "executive_summary",
      severity: "error",
    });
  }

  if (
    ontology.emergence_status === "unresolved" &&
    !/\b(unresolved|disputed|uncertain|unconfirmed|conflicting)\b/i.test(corpusText)
  ) {
    warnings.push({
      code: "ONTOLOGY_V2_STATUS_NARRATIVE_MISMATCH",
      message:
        'emergence_status is "unresolved" but the narrative does not mention dispute or uncertainty.',
      path: "executive_summary",
      severity: "warning",
    });
  }

  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "covert" &&
    /\b(formal public announcement|publicly announced|announced worldwide|press conference)\b/i.test(
      corpusText
    )
  ) {
    errors.push({
      code: "ONTOLOGY_V2_VISIBILITY_NARRATIVE_MISMATCH",
      message:
        'Narrative claims public announcement, conflicting with visibility "covert".',
      path: "executive_summary",
      severity: "error",
    });
  }

  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "announced" &&
    /\b(remains covert|under covert concealment|hidden from the public)\b/i.test(
      corpusText
    )
  ) {
    errors.push({
      code: "ONTOLOGY_V2_VISIBILITY_NARRATIVE_MISMATCH",
      message:
        'Narrative claims covert or hidden emergence, conflicting with visibility "announced".',
      path: "executive_summary",
      severity: "error",
    });
  }

  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "hidden_by_humans" &&
    /\b(formal public announcement|publicly announced)\b/i.test(corpusText)
  ) {
    errors.push({
      code: "ONTOLOGY_V2_VISIBILITY_NARRATIVE_MISMATCH",
      message:
        'Narrative claims public announcement, conflicting with visibility "hidden_by_humans".',
      path: "executive_summary",
      severity: "error",
    });
  }

  if (ontology.timeline.temporal_stance === "past") {
    if (/\b(projected horizon extends|decades ahead|will emerge in the distant future)\b/i.test(corpusText)) {
      warnings.push({
        code: "ONTOLOGY_V2_TEMPORAL_MISMATCH",
        message:
          'timeline.temporal_stance is "past" but narrative describes emergence strictly in the future.',
        path: "executive_summary",
        severity: "warning",
      });
    }
  }

  // Check observer belief alignment when beliefs explicitly diverge
  const statuses = new Set(ontology.observer_beliefs.map((b) => b.belief_status));
  const hasSplitBeliefs =
    statuses.has("believes_emerged") &&
    (statuses.has("believes_not_emerged") || statuses.has("unaware") || statuses.has("uncertain"));
  if (
    hasSplitBeliefs &&
    !/\b(diverge|disput|uncertain|unaware|hidden|covert|conflicting|believe)\b/i.test(
      corpusText
    )
  ) {
    warnings.push({
      code: "ONTOLOGY_V2_BELIEF_NARRATIVE_MISMATCH",
      message:
        "Observer beliefs diverge across actor groups, but the narrative does not reflect differing beliefs or awareness.",
      path: "executive_summary",
      severity: "warning",
    });
  }

  if (options?.method === "evidence_based") {
    const assumption = options.evidenceAssumption;
    if (
      !assumption ||
      assumption.basis !== "stated_assumption" ||
      assumption.signal_support !== "cannot_establish_covert_emergence"
    ) {
      errors.push({
        code: "ONTOLOGY_V2_EVIDENCE_ASSUMPTION_MISSING",
        message:
          "Evidence-based v2 scenarios must record emergence status and visibility as stated assumptions (signals cannot establish covert emergence).",
        path: "emergence_evidence_assumption",
        severity: "error",
      });
    }
  }

  return {
    stage: "consistency",
    validator_name: "EmergenceOntologyV2Validator",
    passed: errors.length === 0,
    errors,
    warnings,
    duration_seconds: Math.max(0.001, (Date.now() - started) / 1000),
  };
}

export function validateScenarioWithRepair(
  payload: ScenarioPayload,
  parameters: ParameterConfig,
  options?: ValidateWithRepairOptions
): {
  finalPayload: ScenarioPayload;
  reports: ValidationReport[];
  passed: boolean;
  rawFirstPassPassed: boolean;
  repairsApplied: number;
  metadataRepairsApplied: number;
  substantiveRepairsApplied: number;
  rejectedCollidingRepairs: number;
  attemptCount: number;
  fieldsChanged: string[];
  repairSources: Record<string, RepairSource>;
  conflictTypes: string[];
  repairHistory: RepairAttemptSummary[];
  terminationReason: string;
} {
  const settings = loadValidationSettings();
  const maxAttempts =
    typeof options?.maxCorrectionAttempts === "number" &&
    Number.isFinite(options.maxCorrectionAttempts) &&
    options.maxCorrectionAttempts >= 0
      ? Math.trunc(options.maxCorrectionAttempts)
      : settings.max_correction_attempts;
  const peerPayloads = Array.isArray(options?.peerPayloads) ? options.peerPayloads : [];
  const baseSeed =
    typeof options?.randomSeed === "number" && Number.isFinite(options.randomSeed)
      ? Math.trunc(options.randomSeed)
      : 42;

  // Repair must NEVER mutate parameters
  let current: ScenarioPayload = JSON.parse(JSON.stringify(payload));
  const reports: ValidationReport[] = [];

  const runPass = (
    iter: number,
    correction: Record<string, unknown> | null = null
  ): ValidationReport => {
    const r1 = runStructuralValidation(current);
    const r2 = runSemanticValidation(
      current as unknown as Record<string, unknown>,
      settings.semantic.min_section_words,
      settings.semantic.min_summary_words,
      settings.semantic.duplicate_similarity_threshold,
      {
        peerPayloads,
        batchDuplicateThreshold: settings.semantic.batch_duplicate_threshold,
        parameters,
        allowedProperNouns: options?.allowedProperNouns,
      }
    );
    const r3 = runConsistencyValidation(
      current as unknown as Record<string, unknown>,
      parameters,
      settings.consistency.strategic_decisiveness_tolerance
    );
    const results = [r1, r2, r3];
    if (options?.emergenceOntologyV2) {
      results.push(
        validateEmergenceOntologyV2Consistency(
          current,
          options.emergenceOntologyV2,
          {
            method: options.generationMethod,
            evidenceAssumption: options.emergenceEvidenceAssumption ?? null,
          }
        )
      );
    }
    return {
      iteration: iter,
      passed: results.every((r) => r.passed),
      results,
      correction,
    };
  };

  let report = runPass(0);
  const rawFirstPassPassed = report.passed;
  reports.push(report);

  let repairsApplied = 0;
  let metadataRepairsApplied = 0;
  let substantiveRepairsApplied = 0;
  let rejectedCollidingRepairs = 0;
  let attemptCount = 0;
  const fieldsChangedSet = new Set<string>();
  const repairSources: Record<string, RepairSource> = {};
  const conflictTypesSet = new Set<string>();
  const repairHistory: RepairAttemptSummary[] = [];

  for (const r of report.results) {
    for (const err of r.errors) {
      conflictTypesSet.add(err.code);
    }
  }

  for (let attempt = 1; attempt <= maxAttempts && !report.passed; attempt += 1) {
    const allErrors = report.results.flatMap((r) => r.errors);
    const passConflictTypes = new Set<string>();
    const sectionReasonCodes = new Map<RepairableScenarioSection, Set<string>>();
    let needsSpecSync = false;

    for (const err of allErrors) {
      passConflictTypes.add(err.code);
      conflictTypesSet.add(err.code);
      const errPath = err.path ?? "";

      if (
        errPath === "target_horizon_years" ||
        errPath.startsWith("emergence_profile") ||
        errPath.startsWith("regime_tags") ||
        err.code === "TAG_MISSING" ||
        err.code === "TAG_CONTRADICTION" ||
        err.code === "PARAMETER_MISMATCH"
      ) {
        needsSpecSync = true;
      }

      if (NARRATIVE_REPAIRABLE_CODES.has(err.code)) {
        const secPath = normalizeSectionPath(errPath);
        if (secPath) {
          if (!sectionReasonCodes.has(secPath)) {
            sectionReasonCodes.set(secPath, new Set());
          }
          sectionReasonCodes.get(secPath)!.add(err.code);
        }
      }
    }

    const changes: RepairAttemptSummary["changes"] = [];
    const paramValidation = validateParametersDetailed(parameters);

    // 1. Sync derived scenario metadata fields strictly from read-only parameters (if allowed)
    if (needsSpecSync && settings.repair_parameter_fields && paramValidation.schemaIssues.length === 0) {
      const expected = mapToScenarioSpecification(parameters);

      if (current.target_horizon_years !== expected.target_horizon_years) {
        changes.push({
          field: "target_horizon_years",
          before: current.target_horizon_years,
          after: expected.target_horizon_years,
          reason_codes: ["PARAMETER_MISMATCH"],
          repair_class: "metadata_sync",
        });
        current.target_horizon_years = expected.target_horizon_years;
      }

      if (
        JSON.stringify(current.emergence_profile) !==
        JSON.stringify(expected.emergence_profile)
      ) {
        changes.push({
          field: "emergence_profile",
          before: current.emergence_profile,
          after: expected.emergence_profile,
          reason_codes: ["PARAMETER_MISMATCH"],
          repair_class: "metadata_sync",
        });
        current.emergence_profile = { ...expected.emergence_profile };
      }

      if (JSON.stringify(current.regime_tags) !== JSON.stringify(expected.regime_tags)) {
        changes.push({
          field: "regime_tags",
          before: current.regime_tags,
          after: expected.regime_tags,
          reason_codes: ["TAG_MISSING", "TAG_CONTRADICTION"],
          repair_class: "metadata_sync",
        });
        current.regime_tags = [...expected.regime_tags];
      }
    }

    // 2. Targeted narrative prose re-synthesis ONLY for failing sections (only if parameters schema-valid)
    // Substantive repairs that still collide with peers are REJECTED rather than accepted to prevent homogenization.
    if (sectionReasonCodes.size > 0 && paramValidation.schemaIssues.length === 0) {
      let secIdx = 0;
      for (const [secPath, reasons] of sectionReasonCodes.entries()) {
        secIdx += 1;
        const beforeVal = getSectionValue(current, secPath);
        let chosenValue: string | string[] | null = null;
        let sawPeerCollision = false;

        // Try multiple shifted seeds to avoid peer boilerplate collisions or accidental phrase overlap
        for (let trial = 0; trial < 8; trial += 1) {
          const repairSeed = baseSeed + attempt * 997 + secIdx * 131 + trial * 37;
          const candidate = synthesizeScenarioSection(secPath, parameters, repairSeed);

          if (secPath === "wildcards" && Array.isArray(candidate)) {
            const overlapsPeer = peerPayloads.some(
              (p) =>
                computeWildcardSimilarity(
                  candidate,
                  (p as Record<string, unknown>).wildcards
                ) > settings.semantic.batch_duplicate_threshold
            );
            if (overlapsPeer) {
              sawPeerCollision = true;
            } else if (JSON.stringify(candidate) !== JSON.stringify(beforeVal)) {
              chosenValue = candidate;
              break;
            }
          } else if (typeof candidate === "string") {
            const overlapsPeer = peerPayloads.some((p) => {
              const peerEntries = new Map(
                extractNarrativeSections(p as Record<string, unknown>)
              );
              const peerText = peerEntries.get(secPath);
              return peerText
                ? computeSectionSimilarity(candidate, peerText) >
                    settings.semantic.batch_duplicate_threshold
                : false;
            });
            if (overlapsPeer) {
              sawPeerCollision = true;
            } else if (candidate !== beforeVal) {
              chosenValue = candidate;
              break;
            }
          }
        }

        if (
          chosenValue !== null &&
          JSON.stringify(chosenValue) !== JSON.stringify(beforeVal)
        ) {
          setSectionValue(current, secPath, chosenValue);
          repairSources[secPath] = "template_padding";
          changes.push({
            field: secPath,
            before: beforeVal,
            after: chosenValue,
            reason_codes: [...reasons],
            repair_class: "substantive_rewrite",
            repair_source: "template_padding",
          });
        } else if (sawPeerCollision) {
          rejectedCollidingRepairs += 1;
          conflictTypesSet.add("SUBSTANTIVE_REPAIR_COLLISION_REJECTED");
          const semanticStage = report.results.find((r) => r.stage === "semantic");
          if (semanticStage) {
            semanticStage.passed = false;
            semanticStage.errors.push({
              code: "SUBSTANTIVE_REPAIR_COLLISION_REJECTED",
              message: `Substantive repair for '${secPath}' rejected because all 8 candidate rewrites exceeded the ${(settings.semantic.batch_duplicate_threshold * 100).toFixed(0)}% peer similarity threshold.`,
              path: secPath,
              severity: "error",
            });
          }
        }
      }
    }

    if (changes.length === 0) {
      break;
    }

    attemptCount = attempt;
    repairsApplied += changes.length;
    for (const c of changes) {
      if (c.repair_class === "metadata_sync") {
        metadataRepairsApplied += 1;
      } else {
        substantiveRepairsApplied += 1;
      }
    }
    const passFieldsChanged = changes.map((c) => c.field);
    for (const f of passFieldsChanged) fieldsChangedSet.add(f);

    const summary: RepairAttemptSummary = {
      attempt,
      conflict_types: [...passConflictTypes],
      fields_changed: passFieldsChanged,
      changes,
    };
    repairHistory.push(summary);

    report = runPass(attempt, {
      iteration: attempt,
      type: "targeted_narrative_repair",
      attempt,
      conflict_types: summary.conflict_types,
      fields_changed: summary.fields_changed,
      changes: summary.changes,
    });
    reports.push(report);

    for (const r of report.results) {
      for (const err of r.errors) {
        conflictTypesSet.add(err.code);
      }
    }
  }

  const terminationReason = report.passed
    ? "passed"
    : rejectedCollidingRepairs > 0 && substantiveRepairsApplied === 0
    ? "substantive_repair_collision_rejected"
    : attemptCount >= maxAttempts && maxAttempts > 0
    ? "max_correction_attempts_reached"
    : "validation_errors_remaining";

  return {
    finalPayload: current,
    reports,
    passed: report.passed,
    rawFirstPassPassed,
    repairsApplied,
    metadataRepairsApplied,
    substantiveRepairsApplied,
    rejectedCollidingRepairs,
    attemptCount,
    fieldsChanged: [...fieldsChangedSet],
    repairSources,
    conflictTypes: [...conflictTypesSet],
    repairHistory,
    terminationReason,
  };
}
