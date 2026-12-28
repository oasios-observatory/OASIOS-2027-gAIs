import { resolveOllamaConfig } from "./ollamaClient.ts";
import { extractSignalDirectionProfile } from "./signalEngine.ts";
import type {
  DimensionDirectionAnnotation,
  EvidencePolarity,
  ParameterConfig,
  SignalDirectionProfile,
} from "./types.ts";

const DIMENSION_TO_SECTION: Record<string, keyof ParameterConfig> = {
  recursive_self_improvement_rate: "ai_capability_progression",
  horizon_years: "ai_capability_progression",
  algorithmic_efficiency_gain: "technological_development",
  agentic_autonomy: "ai_architecture",
  interpretability_level: "ai_architecture",
  automation_displacement: "economic_transformation",
  productivity_multiplier: "economic_transformation",
  enforcement_capacity: "governance_regime",
  alignment_maturity: "alignment_and_control",
  deception_risk: "alignment_and_control",
  race_intensity: "geopolitical_competition",
  human_agency_preservation: "human_ai_relationship",
  societal_trust: "human_ai_relationship",
  open_source_viability: "technological_concentration",
  strategic_decisiveness: "asi_emergence",
};

const VALID_POLARITIES = new Set<EvidencePolarity>(["positive", "negative", "neutral"]);

export const LLM_DIRECTION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["overall_polarity", "dimensions"],
  properties: {
    overall_polarity: { type: "string", enum: ["positive", "negative", "neutral"] },
    dimensions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["dimension", "direction", "strength", "quote", "rationale"],
        properties: {
          dimension: { type: "string", enum: Object.keys(DIMENSION_TO_SECTION) },
          direction: { type: "string", enum: ["positive", "negative", "neutral"] },
          strength: { type: "number", minimum: 0, maximum: 1 },
          quote: { type: "string" },
          rationale: { type: "string" },
        },
      },
    },
  },
} as const;

export interface LlmDirectionQuoteClaim {
  dimension: string;
  section: keyof ParameterConfig;
  direction: EvidencePolarity;
  strength: number;
  quote: string;
  quote_verified: boolean;
  rationale: string;
}

export interface DirectionExtractionResult {
  profile: SignalDirectionProfile;
  extractor_used: "ollama_quoted" | "rules_fallback" | "rules_only";
  model_used: string | null;
  fallback_triggered: boolean;
  fallback_reason: string | null;
  verified_claims: LlmDirectionQuoteClaim[];
  unverified_quotes_dropped: number;
  duration_ms: number;
}

export interface DirectionExtractorOptions {
  use_ollama?: boolean;
  model?: string;
  host?: string;
  timeout_ms?: number;
  fetchImpl?: typeof fetch;
}

export interface DirectionComparisonRow {
  dimension: string;
  rule_direction: EvidencePolarity | null;
  llm_direction: EvidencePolarity | null;
  agreed: boolean;
  llm_quote: string | null;
  llm_quote_verified: boolean | null;
}

export interface DirectionComparisonReport {
  signal_title: string;
  rule_overall: EvidencePolarity;
  llm_overall: EvidencePolarity | null;
  extractor_used: DirectionExtractionResult["extractor_used"];
  fallback_triggered: boolean;
  fallback_reason: string | null;
  unverified_quotes_dropped: number;
  agreement_rate: number | null;
  rows: DirectionComparisonRow[];
  rule_duration_ms: number;
  llm_duration_ms: number;
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function verifySupportingQuote(quote: string, sourceText: string): boolean {
  const normQuote = normalizeForQuoteMatch(quote);
  if (normQuote.length < 8) return false;
  const normSource = normalizeForQuoteMatch(sourceText);
  return normSource.includes(normQuote);
}

function buildDirectionPrompt(title: string, content: string, classification: string): string {
  const dims = Object.keys(DIMENSION_TO_SECTION).join(", ");
  return [
    "You are classifying parameter direction for a horizon-scanning signal.",
    "Only use the text below. Do NOT infer claims not stated in the text.",
    "Pay strict attention to negation, hedging, uncertainty, and failed/rejected policy proposals (assign 'neutral' when a cue is negated, hedged without finding, or a proposal failed/stalled).",
    `Allowed dimensions: ${dims}`,
    "For every dimension you emit, 'quote' MUST be copied verbatim from the Title or Content.",
    "Return JSON matching the required schema.",
    "",
    `Classification hint: ${classification}`,
    `Title: ${title}`,
    `Content: ${content}`,
  ].join("\n");
}

function parseLlmClaims(
  rawText: string,
  fullSourceText: string
): {
  overall: EvidencePolarity;
  verifiedClaims: LlmDirectionQuoteClaim[];
  droppedCount: number;
} {
  const parsed = JSON.parse(rawText) as {
    overall_polarity?: string;
    dimensions?: Array<Record<string, unknown>>;
  };
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.dimensions)) {
    throw new Error("Invalid direction JSON payload.");
  }
  const overall = VALID_POLARITIES.has(parsed.overall_polarity as EvidencePolarity)
    ? (parsed.overall_polarity as EvidencePolarity)
    : "neutral";

  const verifiedClaims: LlmDirectionQuoteClaim[] = [];
  let droppedCount = 0;

  for (const row of parsed.dimensions) {
    const dimension = typeof row.dimension === "string" ? row.dimension.trim() : "";
    const section = DIMENSION_TO_SECTION[dimension];
    const direction = row.direction as EvidencePolarity;
    const quote = typeof row.quote === "string" ? row.quote.trim() : "";
    const rationale = typeof row.rationale === "string" ? row.rationale.trim() : "";
    const rawStrength = typeof row.strength === "number" ? row.strength : 0;
    const strength = Math.max(0, Math.min(1, Number.isFinite(rawStrength) ? rawStrength : 0));

    if (!section || !VALID_POLARITIES.has(direction)) {
      droppedCount += 1;
      continue;
    }

    const ok = verifySupportingQuote(quote, fullSourceText);
    if (!ok) {
      droppedCount += 1;
      continue;
    }

    verifiedClaims.push({
      dimension,
      section,
      direction,
      strength: Math.round(strength * 1000) / 1000,
      quote,
      quote_verified: true,
      rationale: rationale || `Supported by verbatim quote: "${quote}"`,
    });
  }

  return { overall, verifiedClaims, droppedCount };
}

function claimsToProfile(
  overall: EvidencePolarity,
  claims: LlmDirectionQuoteClaim[],
  modelUsed: string
): SignalDirectionProfile {
  const dimensions: Record<string, DimensionDirectionAnnotation> = {};
  for (const c of claims) {
    dimensions[c.dimension] = {
      dimension: c.dimension,
      section: c.section,
      direction: c.direction,
      strength: c.direction === "neutral" ? 0 : c.strength,
      rationale: c.rationale,
      matched_cues: [c.quote],
    };
  }
  return {
    overall_polarity: overall,
    rationale: `LLM (${modelUsed}) quoted direction extraction with ${claims.length} verbatim-verified claim(s).`,
    dimensions,
    extracted_at_version: "direction-llm-quoted-v1",
  };
}

/**
 * Extracts per-parameter direction using local Ollama with mandatory verbatim quote
 * verification, falling back cleanly to the deterministic rule extractor when
 * Ollama is disabled, unreachable, malformed, or emits no verified quotes.
 */
export async function extractDirectionWithLlmFallback(
  input: {
    title: string;
    content: string;
    classification: string;
    source_name?: string;
  },
  options: DirectionExtractorOptions = {}
): Promise<DirectionExtractionResult> {
  const t0 = Date.now();
  const rulesProfile = () =>
    extractSignalDirectionProfile(
      input.title,
      input.content,
      input.classification,
      input.source_name ?? ""
    );

  if (!options.use_ollama) {
    return {
      profile: rulesProfile(),
      extractor_used: "rules_only",
      model_used: null,
      fallback_triggered: false,
      fallback_reason: null,
      verified_claims: [],
      unverified_quotes_dropped: 0,
      duration_ms: Date.now() - t0,
    };
  }

  const cfg = resolveOllamaConfig();
  const host = (options.host ?? cfg.host).replace(/\/+$/, "");
  const model = (options.model?.trim() || cfg.pipeline_default_model).trim();
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, options.timeout_ms ?? 30_000);
  const fullSourceText = `${input.title} ${input.content}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${host}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        format: LLM_DIRECTION_JSON_SCHEMA,
        options: { temperature: 0, top_p: 1 },
        prompt: buildDirectionPrompt(input.title, input.content, input.classification),
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as { response?: string };
    if (typeof body?.response !== "string" || !body.response.trim()) {
      throw new Error("Empty Ollama response");
    }

    const { overall, verifiedClaims, droppedCount } = parseLlmClaims(
      body.response,
      fullSourceText
    );
    if (verifiedClaims.length === 0) {
      return {
        profile: rulesProfile(),
        extractor_used: "rules_fallback",
        model_used: model,
        fallback_triggered: true,
        fallback_reason:
          droppedCount > 0
            ? `All ${droppedCount} LLM dimension claim(s) failed verbatim quote verification.`
            : "LLM returned zero dimension claims.",
        verified_claims: [],
        unverified_quotes_dropped: droppedCount,
        duration_ms: Date.now() - t0,
      };
    }

    return {
      profile: claimsToProfile(overall, verifiedClaims, model),
      extractor_used: "ollama_quoted",
      model_used: model,
      fallback_triggered: false,
      fallback_reason: null,
      verified_claims: verifiedClaims,
      unverified_quotes_dropped: droppedCount,
      duration_ms: Date.now() - t0,
    };
  } catch (err) {
    return {
      profile: rulesProfile(),
      extractor_used: "rules_fallback",
      model_used: model,
      fallback_triggered: true,
      fallback_reason: err instanceof Error ? err.message : String(err),
      verified_claims: [],
      unverified_quotes_dropped: 0,
      duration_ms: Date.now() - t0,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function compareRuleAndLlmDirection(
  input: {
    title: string;
    content: string;
    classification: string;
    source_name?: string;
  },
  options: Omit<DirectionExtractorOptions, "use_ollama"> = {}
): Promise<DirectionComparisonReport> {
  const tRule0 = Date.now();
  const ruleProfile = extractSignalDirectionProfile(
    input.title,
    input.content,
    input.classification,
    input.source_name ?? ""
  );
  const ruleMs = Date.now() - tRule0;

  const llmRes = await extractDirectionWithLlmFallback(input, {
    ...options,
    use_ollama: true,
  });

  const allDims = new Set<string>([
    ...Object.keys(ruleProfile.dimensions),
    ...(llmRes.extractor_used === "ollama_quoted"
      ? Object.keys(llmRes.profile.dimensions)
      : []),
  ]);

  const claimByDim = new Map(llmRes.verified_claims.map((c) => [c.dimension, c]));
  const rows: DirectionComparisonRow[] = [];
  let agreedCount = 0;

  for (const dim of [...allDims].sort()) {
    const rDir = ruleProfile.dimensions[dim]?.direction ?? null;
    const lDir =
      llmRes.extractor_used === "ollama_quoted"
        ? llmRes.profile.dimensions[dim]?.direction ?? null
        : null;
    const claim = claimByDim.get(dim);
    const agreed = rDir !== null && lDir !== null ? rDir === lDir : false;
    if (agreed) agreedCount += 1;
    rows.push({
      dimension: dim,
      rule_direction: rDir,
      llm_direction: lDir,
      agreed,
      llm_quote: claim?.quote ?? null,
      llm_quote_verified: claim ? claim.quote_verified : null,
    });
  }

  const comparableCount =
    llmRes.extractor_used === "ollama_quoted" ? rows.length : 0;

  return {
    signal_title: input.title,
    rule_overall: ruleProfile.overall_polarity,
    llm_overall:
      llmRes.extractor_used === "ollama_quoted"
        ? llmRes.profile.overall_polarity
        : null,
    extractor_used: llmRes.extractor_used,
    fallback_triggered: llmRes.fallback_triggered,
    fallback_reason: llmRes.fallback_reason,
    unverified_quotes_dropped: llmRes.unverified_quotes_dropped,
    agreement_rate:
      comparableCount > 0 ? Number((agreedCount / comparableCount).toFixed(4)) : null,
    rows,
    rule_duration_ms: ruleMs,
    llm_duration_ms: llmRes.duration_ms,
  };
}
