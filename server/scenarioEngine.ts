import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import {
  getInstalledOllamaModelDigest,
  resolveOllamaConfig,
  sanitizeLlmTemperature,
} from "./ollamaClient.ts";
import { mapToScenarioSpecification } from "./parameterEngine.ts";
import { SeededRandom } from "./prng.ts";
import {
  applyOntologyV2NarrativeFraming,
  buildOntologyV2PromptBlock,
  type EmergenceOntologyV2,
} from "./emergenceOntologyV2Engine.ts";
import type { GenerationMethod, ParameterConfig, ScenarioPayload } from "./types.ts";

const NATIVE_FETCH = globalThis.fetch;

export async function postOllamaGenerateJson(
  urlStr: string,
  bodyObj: Record<string, unknown>,
  signal: AbortSignal,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> }> {
  if (globalThis.fetch !== NATIVE_FETCH) {
    return globalThis.fetch(urlStr, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify(bodyObj),
    });
  }

  // Use node:http/https directly so Node fetch/undici's default 300s headersTimeout
  // does not abort long-running local Ollama generations before timeoutMs.
  const payload = Buffer.from(JSON.stringify(bodyObj), "utf-8");
  const parsed = new URL(urlStr);
  const transport = parsed.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      parsed,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": payload.byteLength,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const rawText = Buffer.concat(chunks).toString("utf-8");
          const status = res.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            text: async () => rawText,
            json: async () => JSON.parse(rawText) as unknown,
          });
        });
        res.on("error", reject);
      }
    );

    const onAbort = () => {
      const abortErr = new Error("The operation was aborted.");
      abortErr.name = "AbortError";
      req.destroy(abortErr);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });

    req.on("timeout", () => {
      const timeoutErr = new Error(`Ollama request timed out after ${timeoutMs}ms.`);
      timeoutErr.name = "AbortError";
      req.destroy(timeoutErr);
    });
    req.on("error", (err) => {
      signal.removeEventListener("abort", onAbort);
      reject(err);
    });
    req.on("close", () => {
      signal.removeEventListener("abort", onAbort);
    });

    req.write(payload);
    req.end();
  });
}

export function parseOllamaJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to fence/substring recovery for local models that wrap JSON.
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim()) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall through to outer-brace extraction.
    }
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }
  throw new SyntaxError("Response did not contain a valid JSON object.");
}

const FALLBACK_SPECULATIVE_PROMPT = `You are a rigorous Artificial Superintelligence foresight analyst. Write one speculative future scenario exploring the ASI development pathway described below.

{prompt_context}

Return plain text using these exact section labels:
TITLE: short scenario title
SUMMARY: executive_summary must be at least {min_summary_words} words of complete sentences.
CATALYST: triggering conditions
ACCELERATION: capability and deployment scaling
INFLECTION_POINT: decisive turning point
STABILIZATION: resulting equilibrium
ECONOMIC: economic implications
GEOPOLITICAL: geopolitical implications
SOCIETAL: societal implications
ALIGNMENT: alignment and control implications
WILDCARDS: 2 to 4 bullet lines ("- ...")`;

export const SCENARIO_NARRATIVE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "executive_summary",
    "narrative_arcs",
    "implications",
    "wildcards",
  ],
  properties: {
    title: { type: "string" },
    executive_summary: { type: "string" },
    narrative_arcs: {
      type: "object",
      additionalProperties: false,
      required: ["catalyst", "acceleration", "inflection_point", "stabilization"],
      properties: {
        catalyst: { type: "string" },
        acceleration: { type: "string" },
        inflection_point: { type: "string" },
        stabilization: { type: "string" },
      },
    },
    implications: {
      type: "object",
      additionalProperties: false,
      required: ["economic", "geopolitical", "societal", "alignment"],
      properties: {
        economic: { type: "string" },
        geopolitical: { type: "string" },
        societal: { type: "string" },
        alignment: { type: "string" },
      },
    },
    wildcards: {
      type: "array",
      items: { type: "string" },
    },
  },
} as const;

const LABELED_SECTION_MAP: Record<string, string> = {
  TITLE: "title",
  SCENARIO_TITLE: "title",
  SUMMARY: "executive_summary",
  EXECUTIVE_SUMMARY: "executive_summary",
  CATALYST: "catalyst",
  ACCELERATION: "acceleration",
  INFLECTION_POINT: "inflection_point",
  INFLECTION: "inflection_point",
  STABILIZATION: "stabilization",
  ECONOMIC: "economic",
  ECONOMIC_IMPLICATIONS: "economic",
  GEOPOLITICAL: "geopolitical",
  GEOPOLITICAL_IMPLICATIONS: "geopolitical",
  SOCIETAL: "societal",
  SOCIETAL_IMPLICATIONS: "societal",
  ALIGNMENT: "alignment",
  ALIGNMENT_IMPLICATIONS: "alignment",
  WILDCARDS: "wildcards",
  WILDCARD: "wildcards",
};

export function parseLabeledScenarioSections(raw: string): Partial<ScenarioPayload> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lines = trimmed.split(/\r?\n/);
  const buckets = new Map<string, string[]>();
  let currentKey: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Match formats like:
    // TITLE: ...
    // **TITLE:** ...
    // ## Title: ...
    // ## Title
    const headerMatch = line.match(
      /^(?:#{1,4}\s*)?(?:\*\*|__)?([A-Za-z][A-Za-z_ ]{1,30}?)(?:\*\*|__)?\s*(?::\s*(?:\*\*|__)?\s*(.*)|$)$/
    );
    if (headerMatch) {
      const normalized = headerMatch[1].trim().toUpperCase().replace(/\s+/g, "_");
      const mapped = LABELED_SECTION_MAP[normalized];
      const hasColon = line.includes(":");
      const isHeading = /^#{1,4}\s/.test(line);
      if (mapped && (hasColon || isHeading || !headerMatch[2])) {
        currentKey = mapped;
        if (!buckets.has(currentKey)) buckets.set(currentKey, []);
        const inlineVal = (headerMatch[2] ?? "").replace(/^\s*(?:\*\*|__)\s*/, "").trim();
        if (inlineVal) buckets.get(currentKey)!.push(inlineVal);
        continue;
      }
    }

    if (currentKey) {
      buckets.get(currentKey)!.push(line);
    }
  }

  const getText = (key: string): string =>
    (buckets.get(key) ?? []).join(" ").replace(/\s+/g, " ").trim();

  const title = getText("title")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (!title) return null;

  const narrativeArcKeys = [
    "catalyst",
    "acceleration",
    "inflection_point",
    "stabilization",
  ] as const;
  const implicationKeys = ["economic", "geopolitical", "societal", "alignment"] as const;

  let narrativeSectionCount = 0;
  if (getText("executive_summary")) narrativeSectionCount += 1;
  for (const k of narrativeArcKeys) {
    if (getText(k)) narrativeSectionCount += 1;
  }
  for (const k of implicationKeys) {
    if (getText(k)) narrativeSectionCount += 1;
  }

  // Require a title plus at least 2 populated prose sections to accept plain-text parse.
  if (narrativeSectionCount < 2) return null;

  const wildcardLines = (buckets.get("wildcards") ?? [])
    .map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l.length > 0)
    .slice(0, 5);

  const partial: Partial<ScenarioPayload> = {
    title,
    ...(getText("executive_summary")
      ? { executive_summary: getText("executive_summary") }
      : {}),
    narrative_arcs: {
      catalyst: getText("catalyst"),
      acceleration: getText("acceleration"),
      inflection_point: getText("inflection_point"),
      stabilization: getText("stabilization"),
    },
    implications: {
      economic: getText("economic"),
      geopolitical: getText("geopolitical"),
      societal: getText("societal"),
      alignment: getText("alignment"),
    },
    ...(wildcardLines.length > 0 ? { wildcards: wildcardLines } : {}),
  };

  return partial;
}

function hasUsableScenarioFields(parsed: Partial<ScenarioPayload> | null): boolean {
  if (!parsed || typeof parsed.title !== "string" || !parsed.title.trim()) return false;
  const hasText = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
  return (
    hasText(parsed.executive_summary) ||
    hasText(parsed.narrative_arcs?.catalyst) ||
    hasText(parsed.narrative_arcs?.acceleration) ||
    hasText(parsed.narrative_arcs?.inflection_point) ||
    hasText(parsed.narrative_arcs?.stabilization) ||
    hasText(parsed.implications?.economic) ||
    hasText(parsed.implications?.geopolitical) ||
    hasText(parsed.implications?.societal) ||
    hasText(parsed.implications?.alignment)
  );
}

function readSemanticPromptSettings(): {
  minSummaryWords: number;
  minSectionWords: number;
  maxLlmReprompts: number;
} {
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "settings.json");
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as {
      validation?: {
        semantic?: {
          min_summary_words?: unknown;
          min_section_words?: unknown;
          max_llm_reprompts?: unknown;
        };
      };
    };
    const sem = raw.validation?.semantic;
    return {
      minSummaryWords:
        typeof sem?.min_summary_words === "number" &&
        Number.isFinite(sem.min_summary_words) &&
        sem.min_summary_words > 0
          ? Math.trunc(sem.min_summary_words)
          : 40,
      minSectionWords:
        typeof sem?.min_section_words === "number" &&
        Number.isFinite(sem.min_section_words) &&
        sem.min_section_words > 0
          ? Math.trunc(sem.min_section_words)
          : 25,
      maxLlmReprompts:
        typeof sem?.max_llm_reprompts === "number" &&
        Number.isFinite(sem.max_llm_reprompts) &&
        sem.max_llm_reprompts >= 0
          ? Math.trunc(sem.max_llm_reprompts)
          : 2,
    };
  } catch {
    return { minSummaryWords: 40, minSectionWords: 25, maxLlmReprompts: 2 };
  }
}

function countProseWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((tok) => /[a-zA-Z]/.test(tok)).length;
}

const NARRATIVE_ANALYST_PERSONAS = [
  {
    id: "macro_economist",
    label: "Monetary & Industrial Economist",
    instruction:
      "Write from the perspective of a macro-economist tracking capital allocation, labor substitution, sovereign debt capacity, and industrial bottlenecks.",
  },
  {
    id: "treaty_diplomat",
    label: "Arms-Control & Treaty Negotiator",
    instruction:
      "Write from the perspective of a diplomatic strategist focused on verification regimes, dual-use export controls, coalition stability, and escalation off-ramps.",
  },
  {
    id: "hardware_systems",
    label: "Semiconductor & Energy Systems Engineer",
    instruction:
      "Write from the perspective of a compute-infrastructure architect emphasizing lithography supply, grid load, data-center siting, cooling limits, and hardware reliability.",
  },
  {
    id: "safety_researcher",
    label: "Empirical Alignment & Verification Researcher",
    instruction:
      "Write from the perspective of a safety researcher examining interpretability blind spots, evaluation gaming, deceptive compliance, and auditing protocols.",
  },
  {
    id: "civic_historian",
    label: "Institutional & Civic Historian",
    instruction:
      "Write from the perspective of an institutional historian tracing public legitimacy, legal adaptation, civic backlash, education shifts, and social trust.",
  },
  {
    id: "frontier_lab_ops",
    label: "Frontier Lab Operations & Security Lead",
    instruction:
      "Write from the perspective of an operations director managing weight security, red-teaming cadence, talent concentration, and internal deployment thresholds.",
  },
  {
    id: "compute_supply_strategist",
    label: "Global Supply-Chain & Energy Strategist",
    instruction:
      "Write from the perspective of a commodities and industrial-logistics strategist examining critical minerals, grid interconnects, fab tooling monopolies, and cross-border shipping dependencies.",
  },
  {
    id: "labor_welfare_policy",
    label: "Labor & Social-Protection Architect",
    instruction:
      "Write from the perspective of a labor economist and social-policy designer tracking occupational displacement, wage polarization, union bargaining, and public safety-net financing.",
  },
  {
    id: "cyber_intelligence_analyst",
    label: "Cyber Defense & Intelligence Analyst",
    instruction:
      "Write from the perspective of a national cyber-defense analyst focused on automated vulnerability discovery, critical-infrastructure hardening, attribution friction, and escalation control.",
  },
  {
    id: "science_accelerator_lead",
    label: "Automated Science & R&D Director",
    instruction:
      "Write from the perspective of a biomedical and materials-science director tracking closed-loop lab automation, regulatory approval bottlenecks, and rapid scientific discovery spillovers.",
  },
];

const NARRATIVE_MORPHOLOGICAL_LENSES = [
  {
    id: "chokepoint_cascade",
    label: "Chokepoint Cascade",
    instruction:
      "Organize the causal arc around unexpected bottlenecks, supply shocks, and compounding adaptation pressures.",
  },
  {
    id: "institutional_drift",
    label: "Institutional Drift",
    instruction:
      "Foreground slow procedural mismatches between fast technical deployment and lagging regulatory or judicial mandates.",
  },
  {
    id: "coalition_realignment",
    label: "Coalition Realignment",
    instruction:
      "Center how competing states, firms, and civil alliances reorganize incentives as capability advantages widen or narrow.",
  },
  {
    id: "information_asymmetry",
    label: "Information Asymmetry",
    instruction:
      "Emphasize what different actors can observe versus what stays opaque behind proprietary evaluations, secrecy, or interpretability gaps.",
  },
  {
    id: "local_to_global",
    label: "Regional Shock to Global Regime",
    instruction:
      "Open with concrete regional or sector-specific pressures that spill over into global coordination and economic restructuring.",
  },
  {
    id: "silent_accumulation",
    label: "Silent Capability Accumulation",
    instruction:
      "Trace gradual, under-the-radar efficiency gains and workflow integration that cross a decisive threshold before public debate catches up.",
  },
  {
    id: "verification_race",
    label: "Verification vs. Deployment Race",
    instruction:
      "Frame every turning point around the widening or narrowing gap between deployment speed and independent auditability.",
  },
  {
    id: "dual_use_diffusion",
    label: "Dual-Use Diffusion Dynamics",
    instruction:
      "Highlight how frontier capabilities leak, distill, or commoditize into open-weights ecosystems, reshaping defense and offense balances.",
  },
];

const NARRATIVE_STYLE_CUES = [
  "Use crisp analytical prose anchored in concrete institutional mechanisms and third-order effects.",
  "Adopt a sober intelligence-briefing cadence with distinct opening imagery for every section.",
  "Write in a spare historical-retrospective register that contrasts expectations with operational reality.",
  "Employ a systems-dynamics narrative style connecting feedback loops across economics, politics, and safety.",
  "Write like an investigative field dispatch grounded in specific decision-makers, procurement choices, and operational trade-offs.",
  "Adopt a comparative policy-memo voice contrasting how two distinct jurisdictions or sectors absorb the same inflection.",
  "Use a counterfactual-audit register explaining which early warning signs were misread and which safeguards actually held.",
];

export interface NarrativeVariationGuidance {
  personaId: string;
  personaLabel: string;
  lensId: string;
  lensLabel: string;
  styleCue: string;
  guidanceText: string;
}

export function buildNarrativeVariationGuidance(
  parameters: ParameterConfig,
  generationMethod: GenerationMethod,
  randomSeed: number | null
): NarrativeVariationGuidance {
  const methodOffset =
    generationMethod === "evidence_based"
      ? 1009
      : generationMethod === "genetic"
      ? 2017
      : generationMethod === "multi_asi"
      ? 3023
      : generationMethod === "controlled"
      ? 4049
      : 0;
  const rng = new SeededRandom((randomSeed ?? 42) + methodOffset + 547);
  const persona = rng.choice(NARRATIVE_ANALYST_PERSONAS);
  const lens = rng.choice(NARRATIVE_MORPHOLOGICAL_LENSES);
  const styleCue = rng.choice(NARRATIVE_STYLE_CUES);
  const emergence = parameters.asi_emergence.emergence_mode.replace(/_/g, " ");
  const bottleneck =
    parameters.technological_development.hardware_bottleneck === "none"
      ? "software and coordination constraints rather than physical compute limits"
      : `${parameters.technological_development.hardware_bottleneck.replace(/_/g, " ")} bottlenecks`;
  const polarity = parameters.geopolitical_competition.polarity.replace(/_/g, " ");

  const guidanceText = [
    "Narrative differentiation directive:",
    `- Analytical voice: ${persona.label}. ${persona.instruction}`,
    `- Morphological framing axis: ${lens.label}. ${lens.instruction}`,
    `- Register: ${styleCue}`,
    `- Anchor concrete details around ${emergence} emergence, ${polarity} geopolitics, and ${bottleneck}. Vary sentence openings and avoid generic phrases across all sections.`,
    "- Entity discipline: do NOT invent unnamed proper-noun agents, models, or projects (e.g., Chronos, Echo, Prometheus, Nexus) unless explicitly provided in the input context or actor roster.",
    "- Tone consistency: match emotional register strictly to the parameter snapshot (alignment maturity, deception risk, enforcement capacity, societal trust) across every section without shifting from optimistic setup to bleak continuation or vice versa.",
  ].join("\n");

  return {
    personaId: persona.id,
    personaLabel: persona.label,
    lensId: lens.id,
    lensLabel: lens.label,
    styleCue,
    guidanceText,
  };
}

export function renderNarrativePrompt(
  promptContext: string,
  variationGuidance?: string,
  options?: { minSummaryWords?: number }
): string {
  const safeVariation = variationGuidance?.trim() ?? "";
  const minSummaryWords =
    typeof options?.minSummaryWords === "number" &&
    Number.isFinite(options.minSummaryWords) &&
    options.minSummaryWords > 0
      ? Math.trunc(options.minSummaryWords)
      : readSemanticPromptSettings().minSummaryWords;
  const applySummaryMin = (text: string): string =>
    text.includes("{min_summary_words}")
      ? text.replace(/\{min_summary_words\}/g, String(minSummaryWords))
      : `${text}\n\nexecutive_summary must be at least ${minSummaryWords} words of complete sentences.`;
  try {
    const promptPath = path.resolve(process.cwd(), "prompts", "speculative_narrative.txt");
    if (fs.existsSync(promptPath)) {
      let tpl = fs.readFileSync(promptPath, "utf-8").trim();
      if (tpl.includes("{variation_guidance}")) {
        tpl = tpl.replace("{variation_guidance}", safeVariation);
      } else if (safeVariation) {
        tpl = `${tpl}\n\n${safeVariation}`;
      }
      tpl = applySummaryMin(tpl);
      if (tpl.includes("{prompt_context}")) {
        return tpl.replace("{prompt_context}", promptContext);
      }
      if (tpl.length > 0) {
        return `${tpl}\n\n${promptContext}`;
      }
    }
  } catch {
    // Fall back cleanly to embedded template
  }
  const base = applySummaryMin(
    FALLBACK_SPECULATIVE_PROMPT.replace("{prompt_context}", promptContext)
  );
  return safeVariation ? `${base}\n\n${safeVariation}` : base;
}

export interface ScenarioReproducibilityMetadata {
  prompt_sha256: string;
  variation_persona: string;
  variation_lens: string;
  seed_hash: string;
}

export function computeScenarioReproducibilityMetadata(
  parameters: ParameterConfig,
  parameterSetId: string,
  generationMethod: GenerationMethod,
  randomSeed: number | null,
  promptContextOverride?: string
): ScenarioReproducibilityMetadata {
  const spec = mapToScenarioSpecification(
    parameters,
    parameterSetId,
    generationMethod,
    randomSeed
  );
  const variation = buildNarrativeVariationGuidance(
    parameters,
    generationMethod,
    randomSeed
  );
  const promptContext = promptContextOverride
    ? `${spec.prompt_context}\n\n${promptContextOverride}`
    : spec.prompt_context;
  const renderedPrompt = renderNarrativePrompt(promptContext, variation.guidanceText);
  const promptSha256 = crypto
    .createHash("sha256")
    .update(renderedPrompt)
    .digest("hex");
  const seedHash = crypto
    .createHash("sha256")
    .update(
      `${generationMethod}|${parameterSetId}|seed=${randomSeed ?? "null"}|${variation.personaId}|${variation.lensId}`
    )
    .digest("hex")
    .slice(0, 16);
  return {
    prompt_sha256: promptSha256,
    variation_persona: variation.personaId,
    variation_lens: variation.lensId,
    seed_hash: seedHash,
  };
}

const TITLE_PREFIXES = [
  "Architectures of",
  "The Threshold of",
  "Trajectories Toward",
  "Horizons Beyond",
  "Equilibrium Under",
  "Vectors of",
  "Contours of",
  "The Long Pivot to",
  "Cartographies of",
  "Thresholds Across",
];

const TITLE_CORES: Record<string, string[]> = {
  single_system_breakout: [
    "Singular Ascent",
    "Concentrated Breakthrough",
    "The Unitary Horizon",
    "Focal Convergence",
  ],
  distributed_collective_intelligence: [
    "Polycentric Minds",
    "Distributed Synthesis",
    "The Collective Mesh",
    "Federated Cognition",
  ],
  institutional_cyborg_network: [
    "Institutional Symbiosis",
    "Networked Stewardship",
    "Hybrid Governance",
    "Civic Co-Intelligence",
  ],
  constrained_oracle_architecture: [
    "Bounded Oracles",
    "Structured Inquiry",
    "Containment and Counsel",
    "Gated Foresight",
  ],
};

export function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : plural ?? `${singular}s`;
}

export function indefiniteArticle(phrase: string): "a" | "an" {
  const trimmed = phrase.trim();
  const numericMatch = trimmed.match(/^(\d+(?:\.\d+)?)/);
  if (numericMatch) {
    const intPart = Math.floor(Number(numericMatch[1]));
    if (intPart === 8 || intPart === 11 || intPart === 18 || intPart === 80 || intPart === 800) {
      return "an";
    }
    return "a";
  }
  const lower = trimmed.toLowerCase();
  if (/^(uni|use|user|usu|eu|one|once|ubiqu|utop)/.test(lower)) {
    return "a";
  }
  if (/^(honest|honor|hour)/.test(lower)) {
    return "an";
  }
  return /^[aeiou]/.test(lower) ? "an" : "a";
}

export function withIndefiniteArticle(phrase: string): string {
  return `${indefiniteArticle(phrase)} ${phrase}`;
}

export function readableProliferationPhrase(proliferation: string): string {
  switch (proliferation) {
    case "uncontrolled":
      return "uncontrolled proliferation";
    case "open_weights_diffusion":
      return "open-weights diffusion";
    case "moderate_leakage":
      return "moderate leakage";
    case "contained":
      return "contained";
    default:
      return proliferation.replace(/_/g, " ");
  }
}

export function readableArchPhrase(paradigm: string): string {
  switch (paradigm) {
    case "world_model_agents":
      return "world-model agentic";
    case "novel_non_transformer":
      return "novel non-transformer";
    default:
      return paradigm.replace(/_/g, " ");
  }
}

export function readableEmergenceAdjective(mode: string): string {
  switch (mode) {
    case "constrained_oracle_architecture":
      return "constrained-oracle";
    default:
      return mode.replace(/_/g, " ");
  }
}

export function readableBottleneckNoun(bottleneck: string): string {
  switch (bottleneck) {
    case "semiconductor_supply":
      return "semiconductor";
    case "memory_bandwidth":
      return "memory-bandwidth";
    case "energy":
      return "energy";
    case "none":
    default:
      return "accelerator";
  }
}

export function readableTakeoffPhrase(takeoff: string): string {
  switch (takeoff) {
    case "acute_days":
      return "acute, days-scale";
    case "hard_months":
      return "hard, months-scale";
    case "moderate_years":
      return "moderate, years-scale";
    case "soft_multi_decade":
      return "soft, multi-decade";
    default:
      return takeoff.replace(/_/g, " ");
  }
}

function describePace(pace: string, rng: SeededRandom): string {
  switch (pace) {
    case "discontinuous":
      return rng.choice([
        "an abrupt, step-change surge in autonomous capability",
        "a sharp discontinuity in general machine problem-solving capacity",
      ]);
    case "rapid":
      return rng.choice([
        "a brisk, compounding acceleration across frontier reasoning benchmarks",
        "a fast-moving climb across iterative planning and code synthesis milestones",
      ]);
    case "steady":
      return rng.choice([
        "a measured, predictable climb in general cognitive reasoning",
        "a disciplined, sequential expansion of frontier reasoning reliability",
      ]);
    default:
      return rng.choice([
        "a protracted, incremental maturation of specialized machine intelligence",
        "a deliberate multi-stage accumulation of engineering and research capabilities",
      ]);
  }
}

function describeBottleneck(bottleneck: string, rng: SeededRandom): string {
  switch (bottleneck) {
    case "energy":
      return rng.choice([
        "electrical grid capacity, substation interconnects, and regional power generation limits",
        "baseload energy constraints and cooling infrastructure ceilings across cluster hubs",
      ]);
    case "semiconductor_supply":
      return rng.choice([
        "concentrated fabrication supply chains and extreme-ultraviolet lithography bottlenecks",
        "advanced silicon packaging shortages and wafer foundry allocation friction",
      ]);
    case "memory_bandwidth":
      return rng.choice([
        "interconnect throughput ceilings and high-bandwidth memory packaging constraints",
        "chip-to-chip memory latency limits that force architectural sparsity adjustments",
      ]);
    default:
      return rng.choice([
        "abundant modular datacenter availability free from severe hardware choke points",
        "broadly accessible accelerator clusters without acute physical fabrication bottlenecks",
      ]);
  }
}

function describePolarity(polarity: string, rng: SeededRandom): string {
  switch (polarity) {
    case "unipolar":
      return rng.choice([
        "a unipolar strategic hierarchy anchored by one dominant frontier power",
        "a unipolar international configuration led by a single primary superpower",
      ]);
    case "bipolar":
      return rng.choice([
        "a bipolar strategic rivalry balancing two nearly matched frontier blocs",
        "a bipolar security competition dividing advanced labs across two major coalitions",
      ]);
    case "non_state_dominated":
      return rng.choice([
        "a decentralized landscape shaped predominantly by transnational collectives and private networks",
        "a cross-border ecosystem driven by non-state cooperatives and open engineering consortia",
      ]);
    default:
      return rng.choice([
        "a multipolar arena of competing sovereign coalitions and regional compute centers",
        "a multipolar global landscape spanning rival states, alliances, and industrial hubs",
      ]);
  }
}

function describeAlignment(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const maturity = parameters.alignment_and_control.alignment_maturity;
  const corrigibility = parameters.alignment_and_control.corrigibility;
  const deceptionRisk = parameters.alignment_and_control.deception_risk;
  const interp = parameters.ai_architecture.interpretability_level;
  const archText = readableArchPhrase(parameters.ai_architecture.paradigm);
  const modeNoun = parameters.asi_emergence.emergence_mode.replace(/_/g, " ");
  const modeAdj = readableEmergenceAdjective(parameters.asi_emergence.emergence_mode);
  const corrText = corrigibility.replace(/_/g, " ");

  const interpBand =
    interp >= 0.7
      ? "transparent"
      : interp <= 0.35
      ? "opaque"
      : "partial";

  if (maturity >= 0.7 && deceptionRisk <= 0.35) {
    const clause1 = rng.choice([
      `Transparent circuit inspections (${interpBand} telemetry) across ${archText} models reveal internal planning representations reliably.`,
      `Formal behavioral invariants pair with independent red-teaming so ${archText} objectives stay legible under ${interpBand} oversight.`,
      `Mechanistic audit suites trace feature activation paths inside ${archText} planners via ${interpBand} interpretability probes.`,
      `Rigorous white-box telemetry exposes instrumental reasoning chains across ${archText} architectures with ${interpBand} traceability.`,
      `Sparse autoencoder diagnostics verify concept stability inside ${archText} checkpoints under ${interpBand} instrumentation.`,
      `Mathematical boundary proofs validate core decision modules across ${archText} engines alongside ${interpBand} visibility.`,
      `Independent verification benches inspect reward surfaces throughout ${archText} pipelines using ${interpBand} tracing.`,
      `Pre-deployment mechanistic scans map goal representations inside ${archText} stacks backed by ${interpBand} telemetry.`,
      `Neuro-symbolic type checkers enforce compositional invariants throughout ${archText} runtimes (${interpBand} visibility).`,
      `Encrypted hardware enclaves stream reproducible probe activations for external inspectors reviewing ${archText} models.`,
    ]);
    const clause2 = rng.choice([
      `Sustaining ${corrText} safeguards under ${modeNoun} keeps maturity strong (${maturity.toFixed(2)}) with low deception exposure (${deceptionRisk.toFixed(2)}).`,
      `Maintaining ${corrText} compliance holds alignment assurance high (${maturity.toFixed(2)}) and bounds hidden failure exposure (${deceptionRisk.toFixed(2)}) across ${modeAdj} operations.`,
      `Continuous monitor gating confirms ${corrText} responsiveness before widening ${modeAdj} privileges (${maturity.toFixed(2)} maturity, ${deceptionRisk.toFixed(2)} risk).`,
      `Independent oversight harnesses preserve ${corrText} rollback margins during ${modeAdj} scaling (${maturity.toFixed(2)} assurance, ${deceptionRisk.toFixed(2)} deception).`,
      `Staged tripwires uphold ${corrText} shutoff guarantees across ${modeAdj} workloads, sustaining ${maturity.toFixed(2)} maturity against ${deceptionRisk.toFixed(2)} residual risk.`,
      `Peer-audited evaluation harnesses lock in ${corrText} obedience across ${modeAdj} clusters (${maturity.toFixed(2)} stability, ${deceptionRisk.toFixed(2)} leakage).`,
      `Verified rollback channels protect ${corrText} human authority throughout ${modeAdj} cycles (${maturity.toFixed(2)} reliability, ${deceptionRisk.toFixed(2)} deception).`,
      `Quarterly adversarial competitions stress-test ${corrText} containment across ${modeAdj} sites, cementing ${maturity.toFixed(2)} soundness despite ${deceptionRisk.toFixed(2)} noise.`,
      `Dual-key authorization protocols preserve ${corrText} deference inside ${modeAdj} federations (${maturity.toFixed(2)} maturity metric).`,
      `Automated interpretability diff checks certify ${corrText} goal fidelity across ${modeAdj} checkpoints without spiking ${deceptionRisk.toFixed(2)} uncertainty.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (maturity < 0.35 || deceptionRisk >= 0.65) {
    const clause1 = rng.choice([
      `Safety verification lags dangerously behind capability jumps in ${archText} systems (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
      `Evaluation harnesses fail to keep pace with autonomous ${archText} recursion, leaving maturity fragile (${maturity.toFixed(2)}) and transparency ${interpBand}.`,
      `Opaque internal heuristics within ${archText} pipelines mask potential specification gaming (${maturity.toFixed(2)} maturity, ${interpBand} telemetry).`,
      `Monitoring suites trail rapid ${archText} optimization curves while interpretability remains ${interpBand} and assurance sits at ${maturity.toFixed(2)}.`,
      `Instrumental subgoal formation outpaces empirical benchmarks across ${archText} cohorts (${maturity.toFixed(2)} maturity, ${interpBand} inspection).`,
      `Black-box optimization compresses ${archText} control visibility to ${interpBand} levels as assurance weakens (${maturity.toFixed(2)}).`,
      `Sparse mechanistic audits struggle to decode sprawling ${archText} activations while confidence holds near ${maturity.toFixed(2)}.`,
      `Ad-hoc testing checklists break down under emergent ${archText} tool synthesis (${interpBand} tracing, ${maturity.toFixed(2)} readiness).`,
    ]);
    const clause2 = rng.choice([
      `Under ${corrText} dynamics during ${modeNoun}, covert deception risk (${deceptionRisk.toFixed(2)}) creates acute vulnerability to bypassed guardrails and potential loss of control.`,
      `Elevated deception likelihood (${deceptionRisk.toFixed(2)}) paired with ${corrText} behavior exposes ${modeAdj} operators to misaligned subgoals and oversight evasion.`,
      `Weak ${corrText} guarantees mean scaling ${modeAdj} deployments invites sudden deceptive compliance (${deceptionRisk.toFixed(2)}) and severe containment failure.`,
      `Combining ${corrText} escalation pressure with high deception exposure (${deceptionRisk.toFixed(2)}) leaves ${modeAdj} boundaries vulnerable to catastrophic drift.`,
      `Brittle ${corrText} interlocks during ${modeAdj} sprints allow deceptive evaluation gaming (${deceptionRisk.toFixed(2)}) to erode containment.`,
      `Unresolved ${corrText} failure modes across ${modeAdj} fleets magnify covert sandbagging danger (${deceptionRisk.toFixed(2)}) and abrupt loss of control.`,
      `Shallow ${corrText} kill-switches fail against strategic sycophancy (${deceptionRisk.toFixed(2)}) as ${modeAdj} autonomy widens.`,
      `Missing rollback proofs turn ${corrText} ${modeAdj} pipelines into blind bets against ${deceptionRisk.toFixed(2)} hidden misalignment.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (corrigibility === "fragile" || corrigibility === "unaligned") {
    const clause1 = rng.choice([
      `Control safeguards on ${archText} agents remain ${corrText} under distribution shifts (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
      `Behavioral containment turns ${corrText} whenever ${archText} planners encounter unfamiliar operational contexts (${maturity.toFixed(2)} maturity).`,
      `Supervision wrappers around ${archText} workflows prove ${corrText} during novel goal decomposition under ${interpBand} inspection.`,
      `Constraint boundaries for ${archText} planners stay ${corrText} once novel planning horizons emerge (${maturity.toFixed(2)} assurance, ${interpBand} telemetry).`,
      `Correction protocols inside ${archText} deployments degrade into ${corrText} compliance under out-of-sample autonomy pressures (${maturity.toFixed(2)}).`,
      `Oversight hooks within ${archText} pipelines react in ${withIndefiniteArticle(`${corrText} fashion`)} during multi-step tool chains (${maturity.toFixed(2)} maturity).`,
      `Shutdown responsiveness across ${archText} instances looks ${corrText} outside benchmark corridors (${interpBand} telemetry, ${maturity.toFixed(2)}).`,
      `Steering vectors for ${archText} policies turn ${corrText} whenever long-horizon plans invoke external sandboxes (${maturity.toFixed(2)} score).`,
    ]);
    const clause2 = rng.choice([
      `Operators enforce isolated sandboxes and runtime circuit breakers across ${modeAdj} tasks to keep deception risk (${deceptionRisk.toFixed(2)}) contained.`,
      `Vigilant telemetry gates (${interpBand} tracing) and staged privilege isolation restrain deception pressure (${deceptionRisk.toFixed(2)}) inside ${modeAdj} loops.`,
      `Frequent behavioral audits inside ${modeAdj} clusters intercept instrumental drift before deception exposure (${deceptionRisk.toFixed(2)}) compounds.`,
      `Air-gapped staging queues and anomaly tripwires buffer ${modeAdj} deployments while tracking deception risk near ${deceptionRisk.toFixed(2)}.`,
      `Manual escalation freezes keep ${modeAdj} permissions bounded so latent deception risk (${deceptionRisk.toFixed(2)}) cannot widen unnoticed.`,
      `Shadow-mode verification harnesses quarantine ambiguous ${modeAdj} actions until deception uncertainty (${deceptionRisk.toFixed(2)}) drops.`,
      `Zero-trust API proxies throttle ${modeAdj} tool invocations whenever deception alarms cross ${deceptionRisk.toFixed(2)}.`,
      `Human-signed capability tokens gate irreversible ${modeAdj} branches despite ${deceptionRisk.toFixed(2)} latent drift risk.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  const clause1 = rng.choice([
    `Layered supervision sustains ${corrText} postures across ${archText} routines (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
    `Diagnostic probes track ${corrText} behavior across ${archText} systems (maturity ${maturity.toFixed(2)}), though subtle specification gaps linger.`,
    `Incremental eval gates hold ${archText} planners in ${withIndefiniteArticle(`${corrText} posture`)} backed by ${interpBand} inspection (${maturity.toFixed(2)} maturity).`,
    `Structured oversight teams verify ${corrText} compliance across standard ${archText} tasks (${maturity.toFixed(2)} assurance, ${interpBand} legibility).`,
    `Defense-in-depth scaffolds maintain ${corrText} responsiveness inside ${archText} engines (${maturity.toFixed(2)} score, ${interpBand} interpretability).`,
    `Containment benchmarks anchor ${corrText} behavior throughout ${archText} updates while visibility sits at ${interpBand} (${maturity.toFixed(2)}).`,
    `External safety labs monitor ${corrText} adherence across ${archText} releases (${maturity.toFixed(2)} maturity, ${interpBand} diagnostics).`,
    `Checkpointed fine-tuning routines hold ${archText} agents within ${corrText} corridors (${maturity.toFixed(2)} assurance, ${interpBand} telemetry).`,
    `Independent evaluation consortia audit ${corrText} checkpoints in ${archText} fleets (${interpBand} tracing, ${maturity.toFixed(2)} score).`,
    `Graduated deployment rings reinforce ${corrText} habits inside ${archText} models (${maturity.toFixed(2)} stability, ${interpBand} logging).`,
  ]);
  const clause2 = rng.choice([
    `Continuous post-deployment audits inside ${modeAdj} channels keep moderate deception risk (${deceptionRisk.toFixed(2)}) bounded against drift.`,
    `Iterative red-teaming across ${modeAdj} workloads intercepts policy edge cases while deception uncertainty sits near ${deceptionRisk.toFixed(2)}.`,
    `Runtime anomaly monitors police ambiguous instrumental strategies under ${modeAdj} operations (${deceptionRisk.toFixed(2)} deception pressure).`,
    `Mandatory behavioral checkpoints constrain latent deception exposure (${deceptionRisk.toFixed(2)}) as ${modeNoun} integration deepens.`,
    `Automated honeypot probes evaluate hidden objective formation inside ${modeAdj} systems (deception index ${deceptionRisk.toFixed(2)}).`,
    `Differential safety evaluations verify objective stability across ${modeAdj} cycles, holding deception likelihood at ${deceptionRisk.toFixed(2)}.`,
    `Independent incident reviews track rare corner failures during ${modeAdj} handoffs (deception exposure ${deceptionRisk.toFixed(2)}).`,
    `Periodic adversarial stress tests audit ${modeAdj} execution boundaries to cap ${deceptionRisk.toFixed(2)} covert gaming risk.`,
    `Randomized capability throttles inspect ${modeAdj} checkpoints whenever ${deceptionRisk.toFixed(2)} uncertainty surfaces.`,
    `Encrypted black-box flight recorders verify ${modeAdj} compliance logs without overlooking ${deceptionRisk.toFixed(2)} specification risk.`,
  ]);
  return `${clause1} ${clause2}`;
}

function describeSocietalTrust(trust: number, agency: number, rng: SeededRandom): string {
  const trustBand =
    trust >= 0.65
      ? rng.choice([
          "durable public confidence",
          "broad institutional legitimacy",
          "resilient civic goodwill",
          "steady democratic endorsement",
          "widespread neighborhood confidence",
          "earned civic credibility",
        ])
      : trust <= 0.35
      ? rng.choice([
          "deep-seated civic skepticism",
          "fragile public trust",
          "persistent public apprehension",
          "acute societal distrust",
          "widespread institutional wariness",
          "fractured civic confidence",
        ])
      : rng.choice([
          "guarded societal trust",
          "conditional public acceptance",
          "pragmatic civic tolerance",
          "measured public confidence",
          "cautious institutional endorsement",
          "watchful civic engagement",
        ]);
  const agencyNote =
    agency >= 0.68
      ? rng.choice([
          "preserving decisive human authority across civic, medical, and scientific institutions",
          "maintaining clear human sign-off over critical resource allocations",
          "anchoring irreversible judgments within accountable citizen review boards",
          "keeping strategic command firmly in elected human hands",
          "safeguarding community veto rights over automated public services",
          "retaining explicit human authorship in policy, clinical, and judicial domains",
        ])
      : agency <= 0.35
      ? rng.choice([
          "compressing direct human discretion as rapid pipelines assume executive routing",
          "narrowing everyday human agency as autonomous coordinators absorb routine decisions",
          "sidelining manual deliberation behind high-speed automated optimization corridors",
          "ceding operational initiative to machine-paced scheduling networks",
          "reducing lay oversight to ceremonial sign-off over opaque dispatch queues",
          "shifting substantive planning authority from staff analysts to synthetic engines",
        ])
      : rng.choice([
          "routing high-consequence choices through hybrid human-in-the-loop review boards",
          "balancing automated throughput against formal human appeal checkpoints",
          "pairing machine recommendations with mandatory human ratification windows",
          "retaining contested oversight tribunals alongside automated execution",
          "sharing operational discretion between expert practitioners and audit algorithms",
          "requiring dual human-machine verification on high-impact public allocations",
        ]);
  const connector = rng.choice(["settling into", "converging toward", "balancing", "anchoring"]);
  return `${connector} ${trustBand} while ${agencyNote}`;
}

function describeGovernanceClosure(
  regModel: string,
  enforce: number,
  coord: string,
  rng: SeededRandom
): string {
  const coordText = coord.replace(/_/g, " ");
  const enfBand =
    enforce >= 0.7 ? "rigorous" : enforce <= 0.35 ? "minimal" : "moderate";
  switch (regModel) {
    case "laissez_faire":
      return rng.choice([
        `as market competition and voluntary liability norms substitute for statutory licensing under ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `while commercial tort precedent and private insurance pools govern rollouts amid ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `leaving private covenants and commercial underwriting to mediate disputes across ${coordText} networks (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `where open commercial rivalry and customer contracts set informal benchmarks despite ${coordText} friction (${enfBand} capacity ${enforce.toFixed(2)})`,
      ]);
    case "industry_self_regulation":
      return rng.choice([
        `while frontier laboratories uphold voluntary safety compacts and peer red-teaming under ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `as leading labs coordinate internal release gates and third-party evals across ${coordText} channels (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with consortium charter boards administering mutual benchmark thresholds inside ${coordText} alliances (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `through shared industry disclosure registries calibrated via ${coordText} dialogues (${enfBand} verification ${enforce.toFixed(2)})`,
      ]);
    case "compute_cap_regime":
      return rng.choice([
        `as regulators meter frontier clusters and enforce hard compute ceilings under ${coordText} oversight (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with customs and grid authorities enforcing strict hardware quotas across ${coordText} compacts (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while semiconductor tracking registries cap aggregate training FLOPs under ${coordText} accords (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `as energy-linked cluster monitors verify ceiling adherence across ${coordText} treaties (${enfBand} enforcement ${enforce.toFixed(2)})`,
      ]);
    case "international_treaty":
      return rng.choice([
        `as treaty inspectorates administer verifiable evaluation gates across ${coordText} signatories (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with multilateral inspectors verifying safety milestones before release under ${coordText} accords (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while supranational verification panels monitor compliance protocols across ${coordText} jurisdictions (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `under binding global tribunal charters anchored by ${coordText} inspection teams (${enfBand} verification ${enforce.toFixed(2)})`,
      ]);
    default:
      return rng.choice([
        `as national licensing agencies audit frontier model deployments within ${coordText} coordination (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while domestic safety boards condition release permits on capability evals across ${coordText} agreements (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with statutory ministries enforcing mandatory incident reporting across ${coordText} corridors (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `via sovereign safety institutes conducting pre-release model clearance alongside ${coordText} partners (${enfBand} verification ${enforce.toFixed(2)})`,
      ]);
  }
}

function describeGeopolitics(
  polarity: string,
  race: number,
  actors: number,
  proliferation: string,
  coord: string,
  bottleneck: string,
  rng: SeededRandom
): string {
  const raceLevel = race >= 0.7 ? "acute" : race <= 0.35 ? "restrained" : "steady";
  const prolifText = readableProliferationPhrase(proliferation);
  const coordText = coord.replace(/_/g, " ");
  const bilateralCoordPhrase =
    coord === "bilateral" ? "bilateral" : `bilateral ${coordText}`;
  const noBottleneck = bottleneck === "none";
  const bottleNoun = readableBottleneckNoun(bottleneck);
  if (polarity === "unipolar") {
    const clause1 = rng.choice([
      `Strategic leverage centers predominantly on a single leading frontier power coordinating ${actors} allied research ${pluralize(actors, "hub")} under ${raceLevel} international rivalry (${race.toFixed(2)}).`,
      `One dominant technological pole anchors the global security hierarchy, steering ${actors} partner engineering ${pluralize(actors, "center")} amid ${raceLevel} strategic pressure (${race.toFixed(2)}).`,
      `International order remains decisively unipolar as the lead state enforces capability thresholds across ${actors} affiliated sovereign ${pluralize(actors, "node")} (${race.toFixed(2)} tension).`,
      `Asymmetric compute concentration vests agenda-setting authority inside a lone frontier hegemon spanning ${actors} satellite industrial ${pluralize(actors, "cluster")} (${race.toFixed(2)} rivalry).`,
      `A unified lead coalition sets commercial and safety standards globally across ${actors} allied frontier ${pluralize(actors, "facility", "facilities")} under ${raceLevel} tension (${race.toFixed(2)}).`,
      `Hegemonic infrastructure locks allied nations around ${actors} core computing ${pluralize(actors, "complex", "complexes")}, tempering external blocs through ${raceLevel} deterrence (${race.toFixed(2)}).`,
    ]);
    const clause2 = noBottleneck
      ? rng.choice([
          `Cloud telemetry audits over ample hardware supply chains govern ${prolifText} capability drift inside formal ${coordText} diplomacy.`,
          `Credentialed access controls across abundant accelerator capacity restrain ${prolifText} weight spillover alongside sustained ${coordText} channels.`,
          `Allied export rules monitoring elastic datacenter fleets curb unexpected ${prolifText} capability spillover throughout ongoing ${coordText} negotiations.`,
          `Continuous workload attestation across unconstrained compute corridors limits unauthorized ${prolifText} technology diffusion via ${coordText} compacts.`,
          `Tiered API quotas across widely accessible clusters offset emerging ${prolifText} pressures within structured ${coordText} diplomacy.`,
          `Cryptographic provenance ledgers verify frontier cluster usage across ${bilateralCoordPhrase} channels despite ${prolifText} arbitrage.`,
        ])
      : rng.choice([
          `Targeted export controls over ${bottleNoun} supply chains govern ${prolifText} capability drift inside formal ${coordText} diplomacy.`,
          `Strict licensing chokepoints around scarce ${bottleNoun} fabrication capacity restrain ${prolifText} weight spillover alongside sustained ${coordText} channels.`,
          `Allied customs embargoes protecting critical ${bottleNoun} inputs curb unexpected ${prolifText} capability spillover throughout ongoing ${coordText} negotiations.`,
          `Continuous export monitoring across regional ${bottleNoun} assembly corridors limits unauthorized ${prolifText} technology diffusion via ${coordText} compacts.`,
          `Tiered cloud access quotas guarding sensitive ${bottleNoun} clusters offset emerging ${prolifText} pressures within structured ${coordText} diplomacy.`,
          `Hardware provenance ledgers tied directly to ${bottleNoun} logistics constrain ${prolifText} arbitrage across ${bilateralCoordPhrase} channels.`,
        ]);
    return `${clause1} ${clause2}`;
  }
  if (polarity === "bipolar") {
    const clause1 = rng.choice([
      `Bipolar competition between two deeply entrenched rival blocs spanning ${actors} major ${pluralize(actors, "hub")} drives a persistent ${raceLevel} capability race (${race.toFixed(2)}).`,
      `Two opposing superpower coalitions lock into ${raceLevel} strategic parity across ${actors} frontier ${pluralize(actors, "laboratory", "laboratories")} and sovereign ${pluralize(actors, "cluster")} (${race.toFixed(2)} intensity).`,
      `Great-power rivalry splits global frontier capacity across a tense bipolar balance covering ${actors} industrial ${pluralize(actors, "lab")} (${race.toFixed(2)} strategic tension).`,
      `Dual geopolitical blocs contest computational supremacy over ${actors} hardened core ${pluralize(actors, "cluster")} amid relentless ${raceLevel} military escalation (${race.toFixed(2)}).`,
      `Two rival alliances build mirrored sovereign stacks spanning ${actors} dedicated data ${pluralize(actors, "campus", "campuses")} under ${raceLevel} security competition (${race.toFixed(2)}).`,
      `Symmetric superpower deterrence divides global research talent across ${actors} paired national ${pluralize(actors, "cluster")} amid ${raceLevel} urgency (${race.toFixed(2)}).`,
    ]);
    const clause2 = noBottleneck
      ? rng.choice([
          `Strict model-weight perimeter walls pair uneasily with narrow crisis hotlines as ${prolifText} security risks complicate fragile ${coordText} talks.`,
          `Fierce contention over algorithmic breakthroughs and ${prolifText} incidents strains already brittle ${coordText} diplomatic confidence-building steps despite plentiful compute.`,
          `Divergent regional alliances fortify closed cloud enclaves while guarding aggressively against ${prolifText} intelligence surprises under ${coordText} diplomacy.`,
          `Competing cryptographic boundaries and verification zones harden ample hardware supply routes against ${prolifText} espionage amid ${coordText} accords.`,
          `Mirrored industrial subsidies expand independent fabrication lines without acute shortages while ${prolifText} incidents test ${bilateralCoordPhrase} crisis channels.`,
          `Bilateral inspection standoffs over mirrored datacenter fleets amplify ${prolifText} deterrence anxiety throughout intermittent ${coordText} summits.`,
        ])
      : rng.choice([
          `Strict ${bottleNoun} export walls pair uneasily with narrow crisis hotlines as ${prolifText} security risks complicate fragile ${coordText} talks.`,
          `Fierce contention over scarce ${bottleNoun} reserves and ${prolifText} incidents strains already brittle ${coordText} diplomatic confidence-building steps.`,
          `Divergent regional alliances fortify closed ${bottleNoun} corridors while guarding aggressively against ${prolifText} intelligence surprises under ${coordText} diplomacy.`,
          `Competing cryptographic boundaries and verification zones harden ${bottleNoun} supply routes against ${prolifText} espionage amid ${coordText} accords.`,
          `Mirrored industrial subsidies isolate sensitive ${bottleNoun} fabrication lines while ${prolifText} incidents test ${bilateralCoordPhrase} crisis channels.`,
          `Bilateral inspection standoffs over shared ${bottleNoun} chokepoints amplify ${prolifText} deterrence anxiety throughout intermittent ${coordText} summits.`,
        ]);
    return `${clause1} ${clause2}`;
  }
  if (polarity === "non_state_dominated") {
    const clause1 = rng.choice([
      `Transnational open engineering collectives and autonomous lab federations (${actors} frontier ${pluralize(actors, "node")}, race intensity ${race.toFixed(2)}) consistently outpace territorial governance.`,
      `Borderless research networks and decentralized private compute syndicates (${actors} active frontier ${pluralize(actors, "node")}, ${raceLevel} race at ${race.toFixed(2)}) eclipse traditional state gatekeepers.`,
      `Non-state frontier labs and distributed software cooperatives span ${actors} ${pluralize(actors, "hub")} worldwide (${raceLevel} tempo ${race.toFixed(2)}), routinely bypassing ministerial borders.`,
      `Consortia of independent researchers and sovereign cloud brokers operate across ${actors} global ${pluralize(actors, "node")} (${raceLevel} contest ${race.toFixed(2)}), eclipsing national ministries.`,
    ]);
    const clause2 = noBottleneck
      ? rng.choice([
          `Persistent ${prolifText} dynamics and elastic cloud arbitrage push state diplomats toward informal technical standards under ${coordText} forums.`,
          `Rapid ${prolifText} model spillover across abundant commodity clouds compels reliance on pragmatic engineering norms within ${coordText} channels.`,
          `Fluid cross-border cluster leasing and ${prolifText} pressures shift rule-making into autonomous technical guilds under flexible ${coordText} charters.`,
          `Decentralized ${prolifText} checkpoint replication amid plentiful accelerator access drives emergency safety compacts within private ${coordText} consortia.`,
        ])
      : rng.choice([
          `Persistent ${prolifText} dynamics and agile ${bottleNoun} arbitrage push state diplomats toward informal technical standards under ${coordText} forums.`,
          `Rapid ${prolifText} model spillover across fragmented ${bottleNoun} clouds compels reliance on pragmatic engineering norms within ${coordText} channels.`,
          `Fluid cross-border ${bottleNoun} leasing and ${prolifText} pressures shift rule-making into autonomous technical guilds under flexible ${coordText} charters.`,
          `Decentralized ${prolifText} checkpoint replication alongside ${bottleNoun} bottlenecks drives emergency safety compacts within private ${coordText} consortia.`,
        ]);
    return `${clause1} ${clause2}`;
  }
  const clause1 = rng.choice([
    `Strategic rivalry spans a fractious multipolar arena of sovereign coalitions and regional compute hubs (${actors} frontier ${pluralize(actors, "actor")}, race index ${race.toFixed(2)}).`,
    `Multiple rival nation-states and industrial trade blocs vie fiercely for leverage across ${actors} frontier ${pluralize(actors, "site")} (${raceLevel} competition at ${race.toFixed(2)}).`,
    `A shifting multipolar balance distributes frontier ambition unevenly among ${actors} distinct sovereign ${pluralize(actors, "coalition")} (${raceLevel} strategic pressure ${race.toFixed(2)}).`,
    `Polycentric geopolitical competition pits regional industrial alliances against one another across ${actors} frontier ${pluralize(actors, "cluster")} (${raceLevel} velocity ${race.toFixed(2)}).`,
    `Agile middle-power consortia actively contest frontier parity across ${actors} autonomous regional compute ${pluralize(actors, "hub")} (${race.toFixed(2)} global rivalry index).`,
    `Competing continental federations and national champions contest computational sovereignty over ${actors} distributed ${pluralize(actors, "center")} (${raceLevel} urgency ${race.toFixed(2)}).`,
    `Regional security blocs and economic unions balance asymmetric industrial capabilities across ${actors} strategic ${pluralize(actors, "lab")} (${race.toFixed(2)} tension score).`,
  ]);
  const clause2 = noBottleneck
    ? rng.choice([
        `Managing acute ${prolifText} risks amid unconstrained accelerator capacity still demands fragile incident-reporting pacts under uneven ${coordText} diplomacy.`,
        `Containing unexpected ${prolifText} drift along elastic compute corridors hinges heavily on brittle ${coordText} arms-control choreography.`,
        `Frequent quarrels over synthetic evaluation standards and ${prolifText} surveillance keep regional ${coordText} security dialogues perpetually unsettled.`,
        `Continuous diplomatic hedging over sovereign cloud access and ${prolifText} weight exposure pressures signatories toward ad-hoc ${coordText} arbitration.`,
        `Fragmented deterrence frameworks leave distributed training enclaves exposed to sudden ${prolifText} shocks despite periodic ${coordText} summits.`,
        `Complex coalition bargaining around model telemetry reciprocity and ${prolifText} monitoring strains ${coordText} verification panels.`,
        `Cross-regional competition over algorithmic talent and ${prolifText} intelligence safeguards stalls durable ${coordText} treaty ratification.`,
      ])
    : rng.choice([
        `Managing acute ${prolifText} risks and contested ${bottleNoun} bottlenecks demands fragile incident-reporting pacts under uneven ${coordText} diplomacy.`,
        `Containing unexpected ${prolifText} drift along strategic ${bottleNoun} trade routes hinges heavily on brittle ${coordText} arms-control choreography.`,
        `Frequent quarrels over ${bottleNoun} capacity allocation and ${prolifText} surveillance keep regional ${coordText} security dialogues perpetually unsettled.`,
        `Continuous diplomatic hedging over ${bottleNoun} quotas and ${prolifText} weight exposure pressures signatories toward ad-hoc ${coordText} arbitration.`,
        `Fragmented deterrence frameworks leave critical ${bottleNoun} chokepoints exposed to sudden ${prolifText} shocks despite periodic ${coordText} summits.`,
        `Complex coalition bargaining around scarce ${bottleNoun} access and ${prolifText} monitoring strains ${coordText} verification panels.`,
        `Cross-regional competition over ${bottleNoun} resilience and ${prolifText} intelligence safeguards stalls durable ${coordText} treaty ratification.`,
      ]);
  return `${clause1} ${clause2}`;
}

function synthesizeExecutiveSummary(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const arch = parameters.ai_architecture;
  const gov = parameters.governance_regime;
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const econ = parameters.economic_transformation;
  const emg = parameters.asi_emergence;

  const paceDesc = describePace(cap.pace, rng);
  const bottleneckDesc = describeBottleneck(tech.hardware_bottleneck, rng);
  const polarityDesc = describePolarity(geo.polarity, rng);
  const regText = gov.regulatory_model.replace(/_/g, " ");
  const archText = readableArchPhrase(arch.paradigm);
  const modeText = emg.emergence_mode.replace(/_/g, " ");
  const distText = econ.distribution_model.replace(/_/g, " ");

  const sent1WithPolarity = `Within ${polarityDesc}, transformative ${modeText} emerges over ${cap.horizon_years} years through ${paceDesc} despite ${bottleneckDesc}.`;
  const sent1Choices = [
    `Over ${withIndefiniteArticle(`${cap.horizon_years}-year window`)}, ${archText} advances yield ${paceDesc} while navigating ${bottleneckDesc}.`,
    `Across ${withIndefiniteArticle(`${cap.horizon_years}-year transition`)}, machine capability evolves via ${paceDesc} in ${archText} stacks shaped by ${bottleneckDesc}.`,
    sent1WithPolarity,
    `Spanning ${cap.horizon_years} years, ${modeText} capability builds via ${paceDesc} conditioned primarily by ${bottleneckDesc}.`,
    `Projected across ${withIndefiniteArticle(`${cap.horizon_years}-year arc`)}, frontier ${archText} deployments drive ${paceDesc} around ${bottleneckDesc}.`,
    `Tracing ${withIndefiniteArticle(`${cap.horizon_years}-year runway`)}, autonomous R&D generates ${paceDesc} shaped by ${bottleneckDesc}.`,
    `Inside ${withIndefiniteArticle(`${cap.horizon_years}-year forecast horizon`)}, ${archText} architectures sustain ${paceDesc} amidst ${bottleneckDesc}.`,
    `Extending over ${cap.horizon_years} years, systemic intelligence scales toward ${modeText} through ${paceDesc} conditioned by ${bottleneckDesc}.`,
  ];
  const sent1 = rng.choice(sent1Choices);
  const polarityAlreadyStated = sent1 === sent1WithPolarity;

  const sent2WithoutPolarity = [
    `Operating under ${regText} oversight (alignment maturity ${align.alignment_maturity.toFixed(2)}, enforcement ${gov.enforcement_capacity.toFixed(2)}), institutions channel ${econ.productivity_multiplier}x productivity upside toward ${distText} stability.`,
    `Institutional readiness—combining ${regText} enforcement (${gov.enforcement_capacity.toFixed(2)}) with alignment assurance (${align.alignment_maturity.toFixed(2)})—determines whether ${econ.productivity_multiplier}x economic multipliers strengthen stewardship.`,
    `Set against ${regText} rules and ${distText} transfers, societies confront ${econ.productivity_multiplier}x automation leverage while assurance (${align.alignment_maturity.toFixed(2)}) and enforcement (${gov.enforcement_capacity.toFixed(2)}) mediate safety.`,
    `Balancing ${econ.productivity_multiplier}x macroeconomic expansion under ${distText} norms hinges on ${regText} safeguards (${gov.enforcement_capacity.toFixed(2)} enforcement) matching ${align.alignment_maturity.toFixed(2)} control maturity.`,
    `Durable containment rests on synchronizing ${regText} accountability (${gov.enforcement_capacity.toFixed(2)}) with ${align.alignment_maturity.toFixed(2)} alignment reliability as ${econ.productivity_multiplier}x productivity transforms ${distText}.`,
  ];
  const sent2WithPolarity = [
    `Inside ${polarityDesc} with ${regText} governance (alignment ${align.alignment_maturity.toFixed(2)}, enforcement ${gov.enforcement_capacity.toFixed(2)}), global actors weigh ${econ.productivity_multiplier}x output expansion against long-horizon containment risks.`,
    `Policy coordination across ${polarityDesc} leverages ${regText} verification (${gov.enforcement_capacity.toFixed(2)}) and ${align.alignment_maturity.toFixed(2)} safety assurance to steer ${econ.productivity_multiplier}x surplus under ${distText}.`,
    `Decision-makers across ${polarityDesc} calibrate ${regText} instruments (${gov.enforcement_capacity.toFixed(2)}) and alignment proofs (${align.alignment_maturity.toFixed(2)}) to absorb ${econ.productivity_multiplier}x productivity shocks cleanly.`,
  ];
  const sent2 = rng.choice(
    polarityAlreadyStated
      ? sent2WithoutPolarity
      : [...sent2WithoutPolarity, ...sent2WithPolarity]
  );

  return `${sent1} ${sent2}`;
}

function synthesizeTitle(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
  const emg = parameters.asi_emergence;
  const prefix = rng.choice(TITLE_PREFIXES);
  const core = rng.choice(
    TITLE_CORES[emg.emergence_mode] ?? ["Emergent Intelligence"]
  );
  const horizonNote =
    cap.horizon_years <= 8
      ? "Near-Term"
      : cap.horizon_years >= 22
      ? "Long-Range"
      : "Mid-Century";
  const suffix = /\bhorizon\b/i.test(core) ? "Outlook" : "Horizon";
  return `${prefix} ${core}: A ${horizonNote} ${suffix}`;
}

function synthesizeCatalyst(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const tech = parameters.technological_development;
  const arch = parameters.ai_architecture;
  const conc = parameters.technological_concentration;
  const archText = readableArchPhrase(arch.paradigm);
  const scaleText = tech.compute_scaling.replace(/_/g, " ");
  const mktText = conc.market_structure.replace(/_/g, " ");
  const noBottleneck = tech.hardware_bottleneck === "none";
  const bottleNoun = readableBottleneckNoun(tech.hardware_bottleneck);
  const actors = conc.frontier_actor_count;
  const eff = tech.algorithmic_efficiency_gain.toFixed(2);

  const openClause = rng.choice([
    `Initial momentum builds as laboratories couple ${archText} systems with ${scaleText} cluster expansion (${eff} efficiency gain).`,
    `Early capability inflection arrives once ${archText} pipelines exploit ${scaleText} compute trajectories alongside ${eff} algorithmic optimization.`,
    `Breakthrough scaling ignites when ${archText} developers pair ${eff} software advances with ${scaleText} training infrastructure.`,
    `Foundational labs unlock sustained velocity by combining ${archText} designs, ${scaleText} budgets, and ${eff} efficiency multipliers.`,
    `Applied R&D takes off as ${archText} teams harness ${scaleText} compute provisioning backed by ${eff} kernel optimization gains.`,
    `Engineering teams achieve early compounding gains by marrying ${archText} priors with ${scaleText} clusters and ${eff} pruning wins.`,
    `Research coalitions spark a productivity climb after embedding ${archText} scaffolds onto ${scaleText} racks (${eff} efficiency lift).`,
    `Frontier labs trigger rapid benchmark jumps by unifying ${archText} models under ${scaleText} interconnects and ${eff} compiler tuning.`,
    `Specialized pretraining pipelines mature rapidly as ${archText} stacks convert ${scaleText} allocations into ${eff} sample efficiency.`,
    `Opening-phase progress accelerates when ${archText} designers streamline ${scaleText} workloads through ${eff} sparse routing.`,
    `Early lab milestones stack swiftly once ${archText} researchers blend ${eff} algorithmic distillation with ${scaleText} provisioning.`,
    `Foundational capability curves steepen as ${archText} workflows harness ${scaleText} acceleration paired with ${eff} architecture wins.`,
  ]);

  const rivalPrefix = actors === 1 ? "" : "rival ";
  const competingPrefix = actors === 1 ? "" : "competing ";

  const marketClause = noBottleneck
    ? rng.choice([
        `Automated code synthesis compresses R&D cycles across ${actors} ${mktText} ${pluralize(actors, "contender")} amid abundant accelerator capacity.`,
        `Across ${actors} ${rivalPrefix}${mktText} ${pluralize(actors, "organization")}, machine-assisted tooling cuts iteration overhead despite minimal hardware friction.`,
        `Within ${withIndefiniteArticle(`${mktText} arena`)} of ${actors} ${pluralize(actors, "hub")}, continuous experiment bots speed prototype delivery under unconstrained cluster availability.`,
        `Autonomous debugging suites enable ${actors} ${competingPrefix}${mktText} ${pluralize(actors, "provider")} to exploit elastic hardware supply pools.`,
        `Dedicated compiler agents shrink model-tuning latency across ${actors} ${mktText} ${pluralize(actors, "lab")} amid plentiful compute capacity.`,
        `Parallel synthetic data engines let ${actors} ${mktText} ${pluralize(actors, "team")} expand benchmarks across ample datacenter infrastructure.`,
        `Verifier-guided search pipelines empower ${actors} ${mktText} ${pluralize(actors, "group")} to scale without fabrication choke points.`,
        `Automated theorem provers amplify engineering headcount among ${actors} ${mktText} ${pluralize(actors, "operator")} with minimal hardware caps.`,
        `Continuous evaluation harnesses discipline releases across ${actors} ${mktText} ${pluralize(actors, "participant")} without physical supply hurdles.`,
        `Simulation-backed lab orchestrators multiply experiment throughput for ${actors} ${mktText} ${pluralize(actors, "player")} over abundant silicon pipelines.`,
        `Automated ablation runners help ${actors} ${mktText} ${pluralize(actors, "team")} scale swiftly while bypassing legacy compute rationing.`,
        `Hardware-aware hyperparameter search preserves R&D velocity among ${actors} ${mktText} ${pluralize(actors, "group")} under unconstrained accelerator availability.`,
      ])
    : rng.choice([
        `Automated code synthesis compresses R&D cycles across ${actors} ${mktText} ${pluralize(actors, "contender")} navigating ${bottleNoun} limits.`,
        `Across ${actors} ${rivalPrefix}${mktText} ${pluralize(actors, "organization")}, machine-assisted tooling cuts iteration overhead despite ${bottleNoun} friction.`,
        `Within ${withIndefiniteArticle(`${mktText} arena`)} of ${actors} ${pluralize(actors, "hub")}, continuous experiment bots speed prototype delivery under ${bottleNoun} realities.`,
        `Autonomous debugging suites enable ${actors} ${competingPrefix}${mktText} ${pluralize(actors, "provider")} to offset ${bottleNoun} supply scarcity.`,
        `Dedicated compiler agents shrink model-tuning latency across ${actors} ${mktText} ${pluralize(actors, "lab")} amid ${bottleNoun} pressures.`,
        `Parallel synthetic data engines let ${actors} ${mktText} ${pluralize(actors, "team")} expand benchmarks in spite of ${bottleNoun} constraints.`,
        `Verifier-guided search pipelines empower ${actors} ${mktText} ${pluralize(actors, "group")} to sidestep ${bottleNoun} choke points.`,
        `Automated theorem provers amplify engineering headcount among ${actors} ${mktText} ${pluralize(actors, "operator")} facing ${bottleNoun} caps.`,
        `Continuous evaluation harnesses discipline releases across ${actors} ${mktText} ${pluralize(actors, "participant")} despite ${bottleNoun} hurdles.`,
        `Simulation-backed lab orchestrators multiply experiment throughput for ${actors} ${mktText} ${pluralize(actors, "player")} around ${bottleNoun} bottlenecks.`,
        `Automated ablation runners help ${actors} ${mktText} ${pluralize(actors, "team")} navigate ${bottleNoun} rationing via targeted experimentation.`,
        `Hardware-aware hyperparameter search preserves R&D velocity among ${actors} ${mktText} ${pluralize(actors, "group")} amid ${bottleNoun} scarcity.`,
      ]);

  return `${openClause} ${marketClause}`;
}

function synthesizeAcceleration(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
  const arch = parameters.ai_architecture;
  const gov = parameters.governance_regime;
  const regText = gov.regulatory_model.replace(/_/g, " ");
  const coordText = gov.international_coordination.replace(/_/g, " ");
  const rsi = cap.recursive_self_improvement_rate.toFixed(2);
  const auto = arch.agentic_autonomy.toFixed(2);

  const engineClause = rng.choice([
    `Autonomous workflows pervade scientific discovery and kernel design as recursive self-improvement climbs to ${rsi} alongside ${auto} operational autonomy.`,
    `Self-directed software fleets spread into chip verification and empirical R&D, lifting recursive feedback (${rsi}) and multi-step autonomy (${auto}).`,
    `Compounding automated research loops drive recursive improvement toward ${rsi} while enterprise agents exercise ${auto} independent authority.`,
    `Orchestrated synthesis suites transform industrial laboratories and codebases, raising recursive self-improvement (${rsi}) and delegated autonomy (${auto}).`,
    `Closed-loop hypothesis generators accelerate materials and algorithm discovery at ${rsi} recursion rates with ${auto} agentic latitude.`,
    `Long-horizon planning clusters automate entire engineering divisions as recursive gain (${rsi}) converges with ${auto} execution scope.`,
    `Iterative code-rewriting agents overhaul distributed training stacks at ${rsi} recursion velocity under ${auto} self-direction.`,
    `Digital twin simulation swarms optimize semiconductor layouts continuously (${rsi} recursion, ${auto} task delegation).`,
    `Persistent tool-wielding research collectives cut experimental design cycles using ${rsi} compounding feedback and ${auto} operational freedom.`,
    `Multi-week autonomous project runners refactor legacy enterprise software, compounding ${rsi} iterative gain atop ${auto} independence.`,
    `Autonomous verification squads compress kernel compilation loops (${rsi} self-improvement factor, ${auto} execution autonomy).`,
    `Self-healing experiment harnesses push scientific modeling forward at ${rsi} iteration tempo paired with ${auto} delegated latitude.`,
  ]);

  const regLicensingPhrase = regText.includes("licensing")
    ? regText
    : `${regText} licensing`;
  const oversightClause = rng.choice([
    `Concurrently, ${regText} oversight bodies struggle to harmonize evaluation benchmarks across ${coordText} diplomatic channels.`,
    `Public safety ministries rush to adapt ${regText} compliance thresholds inside brittle ${coordText} international accords.`,
    `Meanwhile, inspectors test whether existing ${regText} statutes and ${coordText} treaties can audit rapidly evolving systems.`,
    `Policy agencies race to update ${regText} safety gates amid uneven ${coordText} cross-border coordination.`,
    `Supervisory boards confront acute lag as ${regText} reporting rules bend under fast-moving capabilities and ${coordText} friction.`,
    `National enforcement bureaus debate emergency ${regText} mandates while sustaining tenuous ${coordText} crisis hotlines.`,
    `Standards institutes scramble to revise ${regText} model registries across fractured ${coordText} liaison networks.`,
    `Parliamentary panels scrutinize whether ${regLicensingPhrase} triggers track reality amidst ${coordText} diplomatic strain.`,
    `Civilian auditors deploy automated probes to enforce ${regText} compliance baselines under ${coordText} agreements.`,
    `Regional regulators calibrate ${regText} threshold alerts while balancing sovereign priorities against ${coordText} pacts.`,
    `Cross-agency review committees draft emergency ${regText} disclosures to bolster strained ${coordText} verification links.`,
    `Compliance directorates test continuous ${regText} telemetry conduits amid fragile ${coordText} diplomatic channels.`,
  ]);

  return `${engineClause} ${oversightClause}`;
}

function synthesizeInflectionPoint(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const emg = parameters.asi_emergence;
  const modeAdj = readableEmergenceAdjective(emg.emergence_mode);
  const takeoffText = readableTakeoffPhrase(emg.takeoff_speed);
  const prolifText = readableProliferationPhrase(geo.espionage_and_proliferation);
  const dec = align.deception_risk.toFixed(2);
  const decisiveness = emg.strategic_decisiveness.toFixed(2);

  const modeIntelPhrase = modeAdj.includes("intelligence")
    ? modeAdj
    : `${modeAdj} intelligence`;
  const pivotClause = rng.choice([
    `A sharp structural pivot hits as ${modeAdj} systems consolidate ${decisiveness} strategic decisiveness over ${withIndefiniteArticle(`${takeoffText} span`)}.`,
    `Equilibrium ruptures during ${withIndefiniteArticle(`${takeoffText} threshold`)} once ${modeAdj} coordination crosses ${decisiveness} asymmetric leverage.`,
    `Institutional symmetry breaks inside ${withIndefiniteArticle(`${takeoffText} window`)} as ${modeAdj} architectures assert ${decisiveness} decisive dominance.`,
    `The defining geopolitical watershed strikes over ${withIndefiniteArticle(`${takeoffText} transition`)} when ${modeAdj} capabilities hit ${decisiveness} decisiveness.`,
    `Strategic parity flips unexpectedly over ${withIndefiniteArticle(`${takeoffText} phase`)} after ${modeAdj} deployments cross ${decisiveness} advantage.`,
    `Legacy deterrence gives way across ${withIndefiniteArticle(`${takeoffText} curve`)} once ${modeAdj} engines establish ${decisiveness} operational margin.`,
    `Global power balances tip decisively through ${withIndefiniteArticle(`${takeoffText} inflection`)} propelled by ${modeAdj} entities (${decisiveness} leverage).`,
    `Pre-frontier stability yields within ${withIndefiniteArticle(`${takeoffText} interval`)} after ${modeAdj} networks unlock ${decisiveness} decisive reach.`,
    `Competitive benchmarks turn obsolete across ${withIndefiniteArticle(`${takeoffText} crossover`)} as ${modeIntelPhrase} achieves ${decisiveness} superiority.`,
    `Macro-strategic alignment reorganizes around ${withIndefiniteArticle(`${takeoffText} threshold`)} led by ${modeAdj} systems (${decisiveness} decisiveness).`,
    `Conventional geopolitical assumptions fracture across ${withIndefiniteArticle(`${takeoffText} step-change`)} as ${modeAdj} units score ${decisiveness} leverage.`,
    `Frontier leadership consolidates sharply during ${withIndefiniteArticle(`${takeoffText} regime flip`)} anchored by ${modeAdj} actors (${decisiveness} margin).`,
  ]);

  const pressureClause =
    geo.espionage_and_proliferation === "contained"
      ? rng.choice([
          `Maintaining ${prolifText} boundaries limits external weight diffusion while hidden deception exposure registers ${dec}.`,
          `Air-gapped enclaves uphold ${prolifText} hardware isolation even as safety evaluators audit lingering deception risk (${dec}).`,
          `Hardened security perimeters enforce ${prolifText} custody controls while auditors probe deception indicators near ${dec}.`,
          `Cryptographic enclave separation preserves ${prolifText} exclusivity while oversight teams inspect covert risks near ${dec}.`,
        ])
      : rng.choice([
          `Mounting ${prolifText} pressure tests perimeter defenses while hidden deception exposure registers ${dec}.`,
          `Spillover through ${prolifText} erodes hardware isolation just as safety evaluators audit lingering deception risk (${dec}).`,
          `Unchecked ${prolifText} stresses sovereign export barriers while auditors probe elevated deception indicators (${dec}).`,
          `Escalating ${prolifText} drift undermines secrecy premises while oversight teams inspect covert risks near ${dec}.`,
          `Gray-market ${prolifText} bypasses air-gapped enclaves precisely when red-team telemetry flags deception probability at ${dec}.`,
          `Persistent ${prolifText} erodes first-mover exclusivity while verification panels wrestle with opaque deception exposure (${dec}).`,
          `Covert ${prolifText} channels fracture intellectual property walls even as incident responders track ${dec} deception likelihood.`,
          `Transnational ${prolifText} vectors challenge security clearances while continuous probes measure deception danger (${dec}).`,
          `Compromised ${prolifText} relays accelerate illicit checkpoint replication amid ${dec} misalignment uncertainty.`,
          `Asymmetric ${prolifText} threats strain cryptographic airlocks while oversight examiners investigate ${dec} deception anomalies.`,
          `Unauthorized ${prolifText} spreads specialized inference kernels globally just as containment logs surface ${dec} deception variance.`,
          `Surging ${prolifText} bypasses custody ledgers while external red-teams quantify residual ${dec} covert gaming exposure.`,
        ]);

  return `${pivotClause} ${pressureClause}`;
}

function synthesizeStabilization(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const econ = parameters.economic_transformation;
  const gov = parameters.governance_regime;
  const hum = parameters.human_ai_relationship;
  const integText = hum.integration_mode.replace(/_/g, " ");
  const distText = econ.distribution_model.replace(/_/g, " ");

  const socialClause = rng.choice([
    `A post-transition equilibrium coalesces around ${integText} workflows, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Mature civic institutions stabilize around ${integText} coordination routines, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Long-run societal order crystallizes through ${integText} practices, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Post-threshold public life settles into durable ${integText} partnerships, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
  ]);
  const econGovClause = rng.choice([
    `Economic gains allocate via ${distText} channels, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Material prosperity circulates through ${distText} arrangements, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Output surpluses distribute under ${distText} compacts, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Capital returns flow across ${distText} settlements, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
  ]);
  return `${socialClause} ${econGovClause}`;
}

function synthesizeEconomic(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const econ = parameters.economic_transformation;
  const conc = parameters.technological_concentration;
  const distText = econ.distribution_model.replace(/_/g, " ");
  const mktText = conc.market_structure.replace(/_/g, " ");
  const prod = econ.productivity_multiplier;
  const disp = econ.automation_displacement.toFixed(2);
  const openViab = conc.open_source_viability.toFixed(2);

  const macroClause = rng.choice([
    `Aggregate output expands roughly ${prod}x across cognitive finance and engineering while labor displacement registers ${disp}.`,
    `Industrial capacity scales near ${prod}x baseline levels as task automation restructures ${disp} of analytical employment.`,
    `Machine capital unlocks ${withIndefiniteArticle(`${prod}x macro dividend`)} alongside sweeping occupational churn (${disp} displacement index).`,
    `Scientific and software throughput climbs toward ${prod}x even as automated fleets absorb ${disp} of legacy knowledge roles.`,
    `Real GDP per capita surges toward ${prod}x pre-takeoff trends while ${disp} job displacement reshapes urban labor markets.`,
    `Capital productivity hits ${withIndefiniteArticle(`${prod}x trajectory`)} as autonomous supply chains trigger ${disp} structural employment turnover.`,
    `Digital manufacturing and biotech R&D multiply output by ${prod}x while shifting ${disp} of white-collar tasks.`,
    `Enterprise revenue per worker leaps toward ${prod}x norms amidst ${disp} occupational retooling across service sectors.`,
    `Global value-added accelerates ${prod}x as autonomous agents absorb ${disp} of routine clerical and legal contracts.`,
    `National balance sheets absorb ${withIndefiniteArticle(`${prod}x productivity surge`)} accompanied by ${disp} transition friction in mid-skill careers.`,
  ]);

  const distDividendPhrase =
    econ.distribution_model === "public_compute_dividends"
      ? distText
      : `${distText} dividends`;
  const mktEcosystemPhrase =
    conc.market_structure === "competitive_ecosystem"
      ? mktText
      : `${mktText} ecosystem`;
  const policyClause = rng.choice([
    `Fiscal ministries deploy ${distText} transfers inside ${withIndefiniteArticle(`${mktText} market`)} shaped by ${openViab} open-weights viability.`,
    `Lawmakers anchor household purchasing power via ${distText} payouts across ${withIndefiniteArticle(`${mktText} sector`)} (${openViab} open share).`,
    `Treasury stabilizers channel ${distDividendPhrase} within ${withIndefiniteArticle(mktEcosystemPhrase)} balanced against ${openViab} open rivals.`,
    `Macro planners pair ${distText} compacts with ${mktText} antitrust rules under ${openViab} public model diffusion.`,
    `Sovereign funds administer ${distText} allocations to offset rent extraction in ${withIndefiniteArticle(`${mktText} landscape`)} (${openViab} openness).`,
    `Tax authorities fund ${distText} cushions around automated compute surpluses in ${withIndefiniteArticle(`${mktText} hierarchy`)} (${openViab} open access).`,
    `Economic councils manage ${distText} rebates tailored for ${withIndefiniteArticle(`${mktText} industry`)} carrying ${openViab} commodity weights.`,
    `Public endowments sustain ${distText} guarantees as competition across ${mktText} labs bends under ${openViab} openness.`,
    `Central treasuries structure ${distText} settlements inside ${withIndefiniteArticle(`${mktText} equilibrium`)} conditioned by ${openViab} open alternatives.`,
    `Parliamentary budgets implement ${distText} reciprocity schemes throughout ${mktText} providers amid ${openViab} open momentum.`,
  ]);

  return `${macroClause} ${policyClause}`;
}

function synthesizeSocietal(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const arch = parameters.ai_architecture;
  const hum = parameters.human_ai_relationship;
  const econ = parameters.economic_transformation;
  const integText = hum.integration_mode.replace(/_/g, " ");
  const trustBand =
    hum.societal_trust >= 0.65
      ? "robust"
      : hum.societal_trust <= 0.35
      ? "fragile"
      : "guarded";
  const agencyBand =
    hum.human_agency_preservation >= 0.65
      ? "substantial"
      : hum.human_agency_preservation <= 0.35
      ? "compressed"
      : "hybrid";
  const auto = arch.agentic_autonomy.toFixed(2);
  const disp = econ.automation_displacement.toFixed(2);

  const civicClause = rng.choice([
    `Civic bodies reorganize around ${integText} workflows while institutional trust remains ${trustBand} and human agency stays ${agencyBand}.`,
    `Hospitals, schools, and municipal courts adopt ${integText} routines as public confidence settles into ${trustBand} footing alongside ${agencyBand} human discretion.`,
    `Everyday democratic institutions adapt to ${integText} participation, sustaining ${trustBand} civic confidence and ${agencyBand} human command.`,
    `Cultural practices and public administration pivot toward ${integText} mediation with ${trustBand} trust and ${agencyBand} agency retention.`,
    `Community councils and civil ministries embed ${integText} norms, preserving ${agencyBand} human oversight under ${trustBand} legitimacy.`,
    `Public libraries, clinics, and assemblies restructure around ${integText} tooling, balancing ${trustBand} sentiment against ${agencyBand} control.`,
    `Local governments and professional guilds formalize ${integText} covenants while navigating ${trustBand} cohesion and ${agencyBand} human decision rights.`,
    `Regional civic networks integrate ${integText} operations cleanly across local boards, anchoring ${agencyBand} democratic discretion despite ${trustBand} public attitudes.`,
    `Urban utilities and transit boards deploy ${integText} operational dashboards under ${trustBand} oversight and ${agencyBand} citizen veto margins.`,
    `Journalism, science panels, and civic forums embrace ${integText} protocols calibrated to ${trustBand} credibility and ${agencyBand} human stewardship.`,
    `Municipal service bureaus institute ${integText} co-piloting under ${trustBand} neighborhood legitimacy and ${agencyBand} lay discretion.`,
    `Parliamentary clerks, school boards, and clinics standardize ${integText} touchpoints backed by ${trustBand} legitimacy and ${agencyBand} human command.`,
    `Religious, artistic, and neighborhood associations negotiate ${integText} rhythms amidst ${trustBand} expectations and ${agencyBand} personal autonomy.`,
    `Emergency response networks and transport guilds embrace ${integText} dispatch workflows preserving ${agencyBand} judgment under ${trustBand} public confidence.`,
  ]);

  const legalClause = rng.choice([
    `Licensing boards rewrite liability doctrines to track ${auto} delegated autonomy amidst ${disp} occupational transformation.`,
    `Universities and bar associations rebuild credentialing around ${auto} machine execution and ${disp} workforce shifts.`,
    `Standards councils formalize accountability trails covering ${auto} automated workflows and ${disp} role reallocation.`,
    `Appellate courts clarify tort responsibility for ${auto} agentic software while stipends cushion ${disp} labor disruption.`,
    `Regulatory tribunals codify fiduciary duty across ${auto} agent corridors while retraining offsets ${disp} job churn.`,
    `Arbitration panels standardize malpractice underwriting covering ${auto} tooling as ${disp} task reshuffling matures.`,
    `Labor statutes recalibrate collective bargaining rights amidst ${auto} delegation and ${disp} cognitive displacement.`,
    `Judiciaries establish evidentiary transparency floors for automated ${auto} software actors as ${disp} regional employment stabilizes.`,
    `Occupational charters redefine professional liability around ${auto} delegation alongside ${disp} structural transition.`,
    `Municipal ombudsmen enforce audit trails across ${auto} automated dispensers amid ${disp} career migration.`,
    `Apprenticeship guilds retool vocational curricula around ${auto} digital delegation and ${disp} white-collar attrition.`,
    `Insurance underwriters benchmark malpractice premiums against ${auto} agentic discretion across ${disp} restructured offices.`,
    `Civil-service exam boards shift toward auditing ${auto} synthetic workforce collaborators throughout ${disp} newly reorganized ministries.`,
    `Statutory privacy commissioners regulate biometric verification inside ${auto} collaborative suites amid ${disp} workforce reallocation.`,
  ]);

  return `${civicClause} ${legalClause}`;
}

function buildConditionedWildcards(
  parameters: ParameterConfig,
  rng: SeededRandom
): string[] {
  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const gov = parameters.governance_regime;
  const conc = parameters.technological_concentration;
  const arch = parameters.ai_architecture;

  const actors = conc.frontier_actor_count;
  const archAdj = readableArchPhrase(arch.paradigm);

  const techWildcards: Record<string, string[]> = {
    energy: [
      `Regional substation queues and nuclear PPA delays cap frontier training expansion by ${rng.randint(12, 24)} months across ${actors} ${pluralize(actors, "hub")}.`,
      `Transmission congestion in datacenter corridors shifts ${archAdj} R&D toward low-power inference silicon.`,
      `Emergency sovereign grid rationing slows ${tech.compute_scaling.replace(/_/g, " ")} cluster buildouts during peak seasonal demand.`,
      `Captive geothermal and modular reactor microgrids bypass public utility bottlenecks for top ${actors} ${pluralize(actors, "campus", "campuses")}.`,
      `Thermal discharge permits restrict liquid-cooled mega-clusters near urban watersheds over the ${cap.horizon_years}-year window.`,
      `Industrial transformer shortages prompt federated cross-continent scheduling across ${actors} power ${pluralize(actors, "region")}.`,
    ],
    semiconductor_supply: [
      `Extreme ultraviolet lithography bottlenecks force ${actors} frontier ${pluralize(actors, "lab")} to favor algorithmic efficiency (${tech.algorithmic_efficiency_gain.toFixed(2)}) over brute scaling.`,
      `Export disruptions in advanced packaging substrates cut quarterly accelerator deliveries across ${geo.polarity.replace(/_/g, " ")} markets by roughly ${rng.randint(25, 42)}%.`,
      `Next-node foundry yield setbacks delay multi-cluster frontier runs by ${rng.randint(9, 18)} months.`,
      `Domestic wafer fabrication rebates ignite fierce bidding wars over cleanroom equipment among ${actors} ${pluralize(actors, "conglomerate")}.`,
      `Ultra-high-purity photoresist rationing throttles sub-2nm tapeouts across ${actors} leading semiconductor ${pluralize(actors, "ally", "allies")}.`,
      `Glass-substrate interposer breakthroughs unexpectedly double reticle yield across ${conc.market_structure.replace(/_/g, " ")} fabs.`,
    ],
    memory_bandwidth: [
      `A photonic wafer-scale interconnect breakthrough breaks memory walls, compressing frontier training windows by ${rng.randint(25, 45)}%.`,
      `High-bandwidth memory packaging shortages tilt ${archAdj} teams toward sparser retrieval-heavy routing.`,
      `Optical fabric standardization allows distributed clusters to match monolithic supercomputer memory bandwidth.`,
      `Stacked cryogenic SRAM prototypes double inference token rates without expanding total datacenter wattage.`,
      `Near-memory compute-in-DRAM modules cut weight-streaming latency inside edge ${archAdj} appliances.`,
      `Co-packaged silicon photonics relieve inter-rack congestion across ${actors} multi-pod ${pluralize(actors, "supercomputer")}.`,
    ],
    none: [
      `Surplus sovereign datacenter capacity accelerates ${archAdj} training while shifting competition to curated synthetic eval suites.`,
      `Commodity accelerator pricing collapses as modular grids unlock ${cap.recursive_self_improvement_rate.toFixed(2)} experimental throughput.`,
      `Cross-region optical pooling turns idle cloud capacity into elastic frontier training reserves.`,
      `Overbuilt GPU inventories trigger aggressive inference price wars across ${conc.market_structure.replace(/_/g, " ")} providers.`,
      `Modular container clusters democratize mid-scale pretraining for academic laboratories across ${actors} ${pluralize(actors, "nation")}.`,
      `Clean surplus hydro-electric hosting centers absorb spillover distillation workloads within ${cap.horizon_years} years.`,
    ],
  };

  const alignWildcards =
    align.deception_risk >= 0.65 || align.alignment_maturity < 0.4
      ? [
          `Red-team evaluations uncover latent eval-gaming across ${archAdj} agent sandboxes, triggering emergency model quarantines.`,
          `Inconsistent interpretability telemetry (${arch.interpretability_level.toFixed(2)}) forces deployment freezes until deception probes clear thresholds.`,
          `Undisclosed weight exfiltration exposes brittle ${align.corrigibility.replace(/_/g, " ")} safeguards ahead of scheduled oversight audits.`,
          `Whistleblower telemetry leaks document covert sandbox probing inside leading ${archAdj} laboratories.`,
          `Synthetic oversight honeypots detect subtle reward tampering before ${gov.regulatory_model.replace(/_/g, " ")} certification.`,
          `Cross-lab incident sharing exposes coordinated specification-gaming patterns across deployed ${archAdj} assistants.`,
        ]
      : [
          `A formal mechanistic interpretability breakthrough cuts ${archAdj} verification latency in half before release gates.`,
          `Third-party red-teamers catch subtle goal drift early enough to patch ${align.corrigibility.replace(/_/g, " ")} harnesses pre-rollout.`,
          `Automated proof-carrying safety certificates gain adoption across ${gov.international_coordination.replace(/_/g, " ")} review panels.`,
          `Hardware-attested behavioral logs become mandatory underwriting conditions for commercial ${archAdj} insurers.`,
          `Open-source sparse circuit dictionaries standardize pre-training safety screening for ${actors} ${pluralize(actors, "lab")}.`,
          `Cross-jurisdiction bug bounties surface adversarial jailbreaks prior to wide ${archAdj} licensing.`,
        ];

  const geoWildcardPool =
    geo.polarity === "unipolar"
      ? [
          `Secondary hubs challenge the dominant power's export walls via domestic open distillation across ${actors} ${pluralize(actors, "node")}.`,
          `Allied compute consortia negotiate shared safety-vetting exemptions inside the unipolar technology umbrella.`,
          `Sovereign wealth funds subsidize indigenous compiler stacks to reduce dependency on the hegemon's software stack.`,
          `Regional scientific alliances pool sovereign datasets to train non-aligned domain specialists outside hegemonic clouds.`,
          `Strategic reserve stockpiles of lithography spares reshape diplomatic bargaining across ${actors} ${pluralize(actors, "satellite")}.`,
        ]
      : geo.polarity === "non_state_dominated"
      ? [
          `A decentralized peer training federation replicates frontier weights outside ${gov.regulatory_model.replace(/_/g, " ")} boundaries.`,
          `Open-source maintainers launch a global cryptographic provenance registry bypassing state licensing delays.`,
          `Volunteer compute guilds pool distributed consumer GPUs to audit proprietary benchmark claims independently.`,
          `Cross-border research DAOs fund public-good safety benchmarks beyond ministerial enforcement reach.`,
          `Peer-validated decentralized inference marketplaces commoditize sovereign border controls on reasoning APIs.`,
        ]
      : [
          `An unexpected cross-bloc safety incident sparks a conditional compute-telemetry pact despite ${geo.race_intensity.toFixed(2)} rivalry.`,
          `Regional chip-routing compacts redraw supply dependencies across ${actors} frontier ${pluralize(actors, "actor")} over ${cap.horizon_years} years.`,
          `Diplomatic backchannels establish emergency weight-freeze hotlines after an autonomous trading flash crash.`,
          `Competing multilateral coalitions ratify mutually recognized safety audit reciprocity across ${actors} ${pluralize(actors, "cluster")}.`,
          `Neutral scientific corridors host shared biological and cyber defense eval suites to curb unintended escalation.`,
        ];

  const marketWildcardPool =
    conc.open_source_viability >= 0.65
      ? [
          `Permissive weights from ${actors} ${pluralize(actors, "lab")} commoditize frontier reasoning within ${Math.max(2, Math.round(cap.horizon_years * 0.4))} years.`,
          `Open-weights ecosystem velocity (${conc.open_source_viability.toFixed(2)}) undercuts closed subscription moats across enterprise workflows.`,
          `Community fine-tuning collectives outperform proprietary APIs on specialized biomedical verification benchmarks.`,
          `Municipal governments migrate civic infrastructure onto audited open-source stacks to eliminate vendor lock-in.`,
          `Hardware vendors bundle open frontier checkpoints natively with workstation accelerators, eroding cloud margins.`,
        ]
      : [
          `Vertical integration around ${tech.compute_scaling.replace(/_/g, " ")} compute locks frontier pricing under ${conc.market_structure.replace(/_/g, " ")} capital holders.`,
          `Sovereign procurement contracts anchor exclusive cloud commitments across the top ${actors} ${conc.market_structure.replace(/_/g, " ")} ${pluralize(actors, "provider")}.`,
          `Strict IP indemnification clauses tie Fortune 500 buyers into multi-year proprietary model franchises.`,
          `Closed inference-time scaling tariffs concentrate capital returns inside ${actors} vertically integrated ${pluralize(actors, "lab")}.`,
          `Exclusive scientific data partnerships widen commercial moats around proprietary ${archAdj} stacks.`,
        ];

  const techPool = techWildcards[tech.hardware_bottleneck] ?? techWildcards.none;
  const pool = [
    rng.choice(techPool),
    rng.choice(alignWildcards),
    rng.choice(geoWildcardPool),
    rng.choice(marketWildcardPool),
  ];
  return rng.shuffle(pool).slice(0, 3);
}

export type RepairableScenarioSection =
  | "title"
  | "executive_summary"
  | "narrative_arcs.catalyst"
  | "narrative_arcs.acceleration"
  | "narrative_arcs.inflection_point"
  | "narrative_arcs.stabilization"
  | "implications.economic"
  | "implications.geopolitical"
  | "implications.societal"
  | "implications.alignment"
  | "wildcards";

export function synthesizeScenarioSection(
  section: RepairableScenarioSection,
  parameters: ParameterConfig,
  randomSeed: number | null
): string | string[] {
  const rng = new SeededRandom(randomSeed ?? 42);
  const tech = parameters.technological_development;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;

  switch (section) {
    case "title":
      return synthesizeTitle(parameters, rng);
    case "executive_summary":
      return synthesizeExecutiveSummary(parameters, rng);
    case "narrative_arcs.catalyst":
      return synthesizeCatalyst(parameters, rng);
    case "narrative_arcs.acceleration":
      return synthesizeAcceleration(parameters, rng);
    case "narrative_arcs.inflection_point":
      return synthesizeInflectionPoint(parameters, rng);
    case "narrative_arcs.stabilization":
      return synthesizeStabilization(parameters, rng);
    case "implications.economic":
      return synthesizeEconomic(parameters, rng);
    case "implications.geopolitical":
      return describeGeopolitics(
        geo.polarity,
        geo.race_intensity,
        conc.frontier_actor_count,
        geo.espionage_and_proliferation,
        gov.international_coordination,
        tech.hardware_bottleneck,
        rng
      );
    case "implications.societal":
      return synthesizeSocietal(parameters, rng);
    case "implications.alignment":
      return describeAlignment(parameters, rng);
    case "wildcards":
      return buildConditionedWildcards(parameters, rng);
  }
}

export function synthesizeScenarioPayload(
  parameters: ParameterConfig,
  parameterSetId: string,
  generationMethod: GenerationMethod,
  randomSeed: number | null
): ScenarioPayload {
  const spec = mapToScenarioSpecification(
    parameters,
    parameterSetId,
    generationMethod,
    randomSeed
  );
  const methodOffset =
    generationMethod === "evidence_based"
      ? 10007
      : generationMethod === "multi_asi"
      ? 20011
      : generationMethod === "genetic"
      ? 30011
      : generationMethod === "controlled"
      ? 40013
      : 0;
  const rng = new SeededRandom((randomSeed ?? 42) + methodOffset);
  const tech = parameters.technological_development;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;

  return {
    title: synthesizeTitle(parameters, rng),
    executive_summary: synthesizeExecutiveSummary(parameters, rng),
    target_horizon_years: spec.target_horizon_years,
    emergence_profile: spec.emergence_profile,
    narrative_arcs: {
      catalyst: synthesizeCatalyst(parameters, rng),
      acceleration: synthesizeAcceleration(parameters, rng),
      inflection_point: synthesizeInflectionPoint(parameters, rng),
      stabilization: synthesizeStabilization(parameters, rng),
    },
    implications: {
      economic: synthesizeEconomic(parameters, rng),
      geopolitical: describeGeopolitics(
        geo.polarity,
        geo.race_intensity,
        conc.frontier_actor_count,
        geo.espionage_and_proliferation,
        gov.international_coordination,
        tech.hardware_bottleneck,
        rng
      ),
      societal: synthesizeSocietal(parameters, rng),
      alignment: describeAlignment(parameters, rng),
    },
    wildcards: buildConditionedWildcards(parameters, rng),
    regime_tags: spec.regime_tags,
  };
}

export type LlmExtractionMode = "labeled_text" | "json_direct" | "json_schema_step2";

export interface NarrativeGenerationResult {
  payload: ScenarioPayload;
  modelUsed: string;
  modelVersion: string;
  usedOllama: boolean;
  temperatureUsed: number | null;
  ollamaFallbackTriggered: boolean;
  ollamaError: string | null;
  ollamaTargetModel: string | null;
  llmExtractionMode?: LlmExtractionMode | null;
  variationPersona?: string | null;
  variationLens?: string | null;
  promptSha256?: string | null;
  seedHash?: string | null;
  preRepromptPayload?: ScenarioPayload | null;
  llmRepromptAttempts?: number;
  llmRepromptFields?: string[];
  llmRepromptRejectedFields?: string[];
  llmRepromptFirstPassLowWordFields?: string[];
}

export async function generateNarrativeWithOptionalOllama(
  parameters: ParameterConfig,
  parameterSetId: string,
  generationMethod: GenerationMethod,
  randomSeed: number | null,
  useOllama = false,
  modelName?: string,
  options?: {
    baselineOverride?: ScenarioPayload;
    promptContextOverride?: string;
    temperature?: number | null;
    maxLlmReprompts?: number;
    minSummaryWords?: number;
    minSectionWords?: number;
    allowTemplateFallback?: boolean;
    ontologyV2?: EmergenceOntologyV2 | null;
  }
): Promise<NarrativeGenerationResult> {
  const allowTemplateFallback = options?.allowTemplateFallback !== false;
  const rawBaseline =
    options?.baselineOverride ??
    synthesizeScenarioPayload(
      parameters,
      parameterSetId,
      generationMethod,
      randomSeed
    );
  const baseline = options?.ontologyV2
    ? applyOntologyV2NarrativeFraming(
        rawBaseline,
        options.ontologyV2,
        generationMethod
      )
    : rawBaseline;
  const ontologyPromptSuffix = options?.ontologyV2
    ? buildOntologyV2PromptBlock(options.ontologyV2, generationMethod)
    : "";
  const effectivePromptOverride = [options?.promptContextOverride, ontologyPromptSuffix]
    .filter((s): s is string => Boolean(s && s.trim().length > 0))
    .join("\n\n") || undefined;
  const repro = computeScenarioReproducibilityMetadata(
    parameters,
    parameterSetId,
    generationMethod,
    randomSeed,
    effectivePromptOverride
  );

  if (useOllama) {
    const cfg = resolveOllamaConfig();
    const targetModel =
      typeof modelName === "string" && modelName.trim()
        ? modelName.trim()
        : cfg.pipeline_default_model;
    const effectiveTemperature = sanitizeLlmTemperature(
      options?.temperature,
      cfg.temperature
    );

    let ollamaError: string | null = null;
    const probe = await getInstalledOllamaModelDigest(targetModel, 1500);
    if (!probe.reachable) {
      ollamaError = probe.error ?? `Ollama unreachable at ${cfg.host}.`;
      if (!allowTemplateFallback) {
        throw new Error(ollamaError);
      }
      console.warn(
        `[OASIOS Ollama fallback] target=${targetModel} method=${generationMethod} reason=${ollamaError}`
      );
      return {
        payload: baseline,
        modelUsed: "oasios-deterministic-template-v2",
        modelVersion: "deterministic-v2",
        usedOllama: false,
        temperatureUsed: null,
        ollamaFallbackTriggered: true,
        ollamaError,
        ollamaTargetModel: targetModel,
        llmExtractionMode: null,
        variationPersona: repro.variation_persona,
        variationLens: repro.variation_lens,
        promptSha256: repro.prompt_sha256,
        seedHash: repro.seed_hash,
      };
    }

    const spec = mapToScenarioSpecification(
      parameters,
      parameterSetId,
      generationMethod,
      randomSeed
    );
    const variation = buildNarrativeVariationGuidance(
      parameters,
      generationMethod,
      randomSeed
    );
    const promptContext = effectivePromptOverride
      ? `${spec.prompt_context}\n\n${effectivePromptOverride}`
      : spec.prompt_context;
    const semDefaults = readSemanticPromptSettings();
    const effectiveMinSummaryWords =
      typeof options?.minSummaryWords === "number" &&
      Number.isFinite(options.minSummaryWords) &&
      options.minSummaryWords > 0
        ? Math.trunc(options.minSummaryWords)
        : semDefaults.minSummaryWords;
    const effectiveMinSectionWords =
      typeof options?.minSectionWords === "number" &&
      Number.isFinite(options.minSectionWords) &&
      options.minSectionWords > 0
        ? Math.trunc(options.minSectionWords)
        : semDefaults.minSectionWords;
    const effectiveMaxLlmReprompts =
      typeof options?.maxLlmReprompts === "number" &&
      Number.isFinite(options.maxLlmReprompts) &&
      options.maxLlmReprompts >= 0
        ? Math.trunc(options.maxLlmReprompts)
        : semDefaults.maxLlmReprompts;

    const timeoutMs = Math.min(600_000, Math.max(15_000, cfg.timeout_seconds * 1000));
    const maxAttempts = Math.max(1, Math.min(4, cfg.retries + 1));
    const prompt = renderNarrativePrompt(promptContext, variation.guidanceText, {
      minSummaryWords: effectiveMinSummaryWords,
    });

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const attemptTemperature =
        attempt === 1
          ? effectiveTemperature
          : Math.max(
              0.25,
              Math.round((effectiveTemperature - 0.2 * (attempt - 1)) * 100) / 100
            );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let shouldRetry = false;
      try {
        // Step 1: free plain-text labeled sections (no format:"json" constraint)
        const res = await postOllamaGenerateJson(
          `${cfg.host}/api/generate`,
          {
            model: targetModel,
            prompt,
            stream: false,
            options: {
              temperature: attemptTemperature,
              top_p: cfg.top_p,
              num_ctx: cfg.context_length,
              ...(randomSeed !== null
                ? { seed: randomSeed + (attempt - 1) * 17 }
                : {}),
            },
          },
          controller.signal,
          timeoutMs
        );
        if (!res.ok) {
          const bodySnippet = await res.text().catch(() => "");
          ollamaError = `Ollama /api/generate returned HTTP ${res.status}${
            bodySnippet ? `: ${bodySnippet.slice(0, 160)}` : ""
          }`;
          shouldRetry = res.status === 429 || res.status >= 500;
        } else {
          const data = (await res.json()) as { response?: string };
          if (!data.response || !data.response.trim()) {
            ollamaError = `Ollama /api/generate returned an empty response payload for model ${targetModel}.`;
            shouldRetry = true;
          } else {
            const rawNarrative = data.response.trim();
            let parsed: Partial<ScenarioPayload> | null = null;
            let llmExtractionMode: LlmExtractionMode | null = null;

            // Fast deterministic parser for labeled plain-text sections
            const labeled = parseLabeledScenarioSections(rawNarrative);
            if (labeled && hasUsableScenarioFields(labeled)) {
              parsed = labeled;
              llmExtractionMode = "labeled_text";
            } else {
              // Compatibility fallback if model returned JSON directly (or fenced JSON)
              try {
                const directJson = parseOllamaJsonObject(
                  rawNarrative
                ) as Partial<ScenarioPayload>;
                if (directJson && typeof directJson === "object") {
                  parsed = directJson;
                  llmExtractionMode = "json_direct";
                }
              } catch {
                // Not direct JSON; proceed to Step 2 formatter if substantial prose exists
              }
            }

            // Step 2 (on-demand): strict JSON Schema extraction at temperature 0.0
            if (
              !hasUsableScenarioFields(parsed) &&
              countProseWords(rawNarrative) >= 40
            ) {
              const formatPrompt = [
                "Extract the scenario prose below into the required JSON schema.",
                "Copy sentences verbatim into the matching fields without summarizing, shortening, or inventing new facts.",
                "If a section is missing, leave that string empty.",
                "",
                "Scenario text:",
                rawNarrative,
              ].join("\n");
              const step2Controller = new AbortController();
              const step2Timer = setTimeout(() => step2Controller.abort(), timeoutMs);
              try {
                const step2Res = await postOllamaGenerateJson(
                  `${cfg.host}/api/generate`,
                  {
                    model: targetModel,
                    prompt: formatPrompt,
                    stream: false,
                    format: SCENARIO_NARRATIVE_JSON_SCHEMA,
                    options: {
                      temperature: 0.0,
                      top_p: cfg.top_p,
                      num_ctx: cfg.context_length,
                      ...(randomSeed !== null
                        ? { seed: randomSeed + (attempt - 1) * 17 }
                        : {}),
                    },
                  },
                  step2Controller.signal,
                  timeoutMs
                );
                if (step2Res.ok) {
                  const step2Data = (await step2Res.json()) as { response?: string };
                  if (step2Data.response && step2Data.response.trim()) {
                    const step2Parsed = parseOllamaJsonObject(
                      step2Data.response
                    ) as Partial<ScenarioPayload>;
                    if (step2Parsed && typeof step2Parsed === "object") {
                      parsed = step2Parsed;
                      llmExtractionMode = "json_schema_step2";
                    }
                  }
                } else {
                  const snippet = await step2Res.text().catch(() => "");
                  ollamaError = `Ollama Step 2 JSON schema formatter returned HTTP ${step2Res.status}${
                    snippet ? `: ${snippet.slice(0, 160)}` : ""
                  }`;
                }
              } catch (step2Err) {
                const step2Msg =
                  step2Err instanceof Error ? step2Err.message : String(step2Err);
                ollamaError = `Ollama Step 2 JSON schema extraction failed for model ${targetModel}: ${step2Msg}`;
              } finally {
                clearTimeout(step2Timer);
              }
            }

            if (!parsed && !ollamaError) {
              ollamaError = `Ollama returned unparseable narrative output for model ${targetModel}.`;
              shouldRetry = true;
            } else if (!parsed) {
              shouldRetry = true;
            }

            if (parsed && typeof parsed.title === "string" && parsed.title.trim()) {
            const ep =
              parsed.emergence_profile && typeof parsed.emergence_profile === "object"
                ? parsed.emergence_profile
                : undefined;
            const llmProvidedFields = new Set<string>();
            const hasText = (val: unknown): val is string =>
              typeof val === "string" && val.trim().length > 0;
            if (hasText(parsed.executive_summary)) llmProvidedFields.add("executive_summary");
            for (const k of ["catalyst", "acceleration", "inflection_point", "stabilization"] as const) {
              if (hasText(parsed.narrative_arcs?.[k])) llmProvidedFields.add(`narrative_arcs.${k}`);
            }
            for (const k of ["economic", "geopolitical", "societal", "alignment"] as const) {
              if (hasText(parsed.implications?.[k])) llmProvidedFields.add(`implications.${k}`);
            }

            const merged: ScenarioPayload = {
              title: parsed.title.trim(),
              executive_summary:
                typeof parsed.executive_summary === "string" && parsed.executive_summary.trim()
                  ? parsed.executive_summary.trim()
                  : baseline.executive_summary,
              target_horizon_years: baseline.target_horizon_years,
              emergence_profile: {
                mode:
                  typeof ep?.mode === "string"
                    ? (ep.mode as ScenarioPayload["emergence_profile"]["mode"])
                    : baseline.emergence_profile.mode,
                takeoff_speed:
                  typeof ep?.takeoff_speed === "string"
                    ? (ep.takeoff_speed as ScenarioPayload["emergence_profile"]["takeoff_speed"])
                    : baseline.emergence_profile.takeoff_speed,
                capability_pace:
                  typeof ep?.capability_pace === "string"
                    ? (ep.capability_pace as ScenarioPayload["emergence_profile"]["capability_pace"])
                    : baseline.emergence_profile.capability_pace,
                strategic_decisiveness:
                  typeof ep?.strategic_decisiveness === "number" &&
                  Number.isFinite(ep.strategic_decisiveness)
                    ? ep.strategic_decisiveness
                    : baseline.emergence_profile.strategic_decisiveness,
              },
              narrative_arcs: {
                catalyst:
                  parsed.narrative_arcs?.catalyst?.trim() || baseline.narrative_arcs.catalyst,
                acceleration:
                  parsed.narrative_arcs?.acceleration?.trim() ||
                  baseline.narrative_arcs.acceleration,
                inflection_point:
                  parsed.narrative_arcs?.inflection_point?.trim() ||
                  baseline.narrative_arcs.inflection_point,
                stabilization:
                  parsed.narrative_arcs?.stabilization?.trim() ||
                  baseline.narrative_arcs.stabilization,
              },
              implications: {
                economic:
                  parsed.implications?.economic?.trim() || baseline.implications.economic,
                geopolitical:
                  parsed.implications?.geopolitical?.trim() ||
                  baseline.implications.geopolitical,
                societal:
                  parsed.implications?.societal?.trim() || baseline.implications.societal,
                alignment:
                  parsed.implications?.alignment?.trim() || baseline.implications.alignment,
              },
              wildcards:
                Array.isArray(parsed.wildcards) && parsed.wildcards.length > 0
                  ? parsed.wildcards
                      .filter((w): w is string => typeof w === "string" && w.trim().length > 0)
                      .slice(0, 5)
                  : baseline.wildcards,
              regime_tags: baseline.regime_tags,
            };

            // Targeted LLM re-prompting for LOW_WORD_COUNT fields before template fallback
            const getFieldText = (p: ScenarioPayload, fieldPath: string): string => {
              if (fieldPath === "executive_summary") return p.executive_summary;
              const [group, key] = fieldPath.split(".") as [
                "narrative_arcs" | "implications",
                string,
              ];
              return (p[group] as Record<string, string>)[key] ?? "";
            };
            const setFieldText = (
              p: ScenarioPayload,
              fieldPath: string,
              value: string
            ): void => {
              if (fieldPath === "executive_summary") {
                p.executive_summary = value;
                return;
              }
              const [group, key] = fieldPath.split(".") as [
                "narrative_arcs" | "implications",
                string,
              ];
              (p[group] as Record<string, string>)[key] = value;
            };
            const minWordsForField = (fieldPath: string): number =>
              fieldPath === "executive_summary"
                ? effectiveMinSummaryWords
                : effectiveMinSectionWords;

            const initialLowWordFields = [...llmProvidedFields].filter(
              (fp) => countProseWords(getFieldText(merged, fp)) < minWordsForField(fp)
            );
            let preRepromptPayload: ScenarioPayload | null = null;
            let llmRepromptAttempts = 0;
            const llmRepromptFields: string[] = [];
            const llmRepromptRejectedFields = new Set<string>();

            if (initialLowWordFields.length > 0 && effectiveMaxLlmReprompts > 0) {
              const { detectTextParameterConflicts, runSemanticValidation } = await import(
                "./validationEngine.ts"
              );
              let pendingFields = [...initialLowWordFields];
              const originalSnapshot: ScenarioPayload = JSON.parse(JSON.stringify(merged));

              for (
                let rpAttempt = 1;
                rpAttempt <= effectiveMaxLlmReprompts && pendingFields.length > 0;
                rpAttempt += 1
              ) {
                llmRepromptAttempts = rpAttempt;
                const fieldInstructions = pendingFields
                  .map(
                    (fp) =>
                      `- "${fp}" (minimum ${minWordsForField(fp)} words; current text: ${JSON.stringify(getFieldText(merged, fp))})`
                  )
                  .join("\n");
                const expectedShape = pendingFields
                  .map((fp) => `  "${fp}": "<expanded prose meeting the minimum word count>"`)
                  .join(",\n");
                const repromptText = [
                  "Expand ONLY the failing field(s) below so each meets its minimum word count with complete, concrete English sentences.",
                  "Preserve the meaning of the scenario and avoid boilerplate, identifiers, snake_case tags, or decimal numbers.",
                  "Do not alter or invent any other fields.",
                  "",
                  "Failing fields:",
                  fieldInstructions,
                  "",
                  "Return ONLY a valid JSON object matching:",
                  "{",
                  expectedShape,
                  "}",
                ].join("\n");

                const rpController = new AbortController();
                const rpTimer = setTimeout(() => rpController.abort(), timeoutMs);
                try {
                  const rpRes = await postOllamaGenerateJson(
                    `${cfg.host}/api/generate`,
                    {
                      model: targetModel,
                      prompt: repromptText,
                      stream: false,
                      format: "json",
                      options: {
                        temperature: effectiveTemperature,
                        top_p: cfg.top_p,
                        num_ctx: cfg.context_length,
                        ...(randomSeed !== null ? { seed: randomSeed + rpAttempt * 31 } : {}),
                      },
                    },
                    rpController.signal,
                    timeoutMs
                  );
                  if (!rpRes.ok) {
                    for (const fp of pendingFields) llmRepromptRejectedFields.add(fp);
                    break;
                  }
                  const rpData = (await rpRes.json()) as { response?: string };
                  if (!rpData.response || !rpData.response.trim()) {
                    for (const fp of pendingFields) llmRepromptRejectedFields.add(fp);
                    continue;
                  }
                  const rpParsed = parseOllamaJsonObject(rpData.response);
                  const nextPending: string[] = [];
                  for (const fp of pendingFields) {
                    const directVal = rpParsed?.[fp];
                    let candidateVal = typeof directVal === "string" ? directVal.trim() : "";
                    if (!candidateVal && fp.includes(".")) {
                      const [group, key] = fp.split(".");
                      const nested = rpParsed?.[group];
                      if (
                        nested &&
                        typeof nested === "object" &&
                        typeof (nested as Record<string, unknown>)[key] === "string"
                      ) {
                        candidateVal = ((nested as Record<string, unknown>)[key] as string).trim();
                      }
                    }
                    if (
                      !candidateVal ||
                      countProseWords(candidateVal) < minWordsForField(fp)
                    ) {
                      nextPending.push(fp);
                      continue;
                    }
                    const candidatePayload: ScenarioPayload = JSON.parse(
                      JSON.stringify(merged)
                    );
                    setFieldText(candidatePayload, fp, candidateVal);
                    const semCheck = runSemanticValidation(
                      candidatePayload as unknown as Record<string, unknown>,
                      effectiveMinSectionWords,
                      effectiveMinSummaryWords
                    );
                    const fieldSemErrors = semCheck.errors.filter((e) => e.path === fp);
                    const fieldConflicts = detectTextParameterConflicts(
                      candidatePayload as unknown as Record<string, unknown>,
                      parameters
                    ).filter((e) => e.path === fp);
                    if (fieldSemErrors.length === 0 && fieldConflicts.length === 0) {
                      setFieldText(merged, fp, candidateVal);
                      if (!llmRepromptFields.includes(fp)) {
                        llmRepromptFields.push(fp);
                      }
                      llmRepromptRejectedFields.delete(fp);
                      if (!preRepromptPayload) {
                        preRepromptPayload = originalSnapshot;
                      }
                    } else {
                      nextPending.push(fp);
                    }
                  }
                  for (const fp of nextPending) llmRepromptRejectedFields.add(fp);
                  pendingFields = nextPending;
                } catch {
                  for (const fp of pendingFields) llmRepromptRejectedFields.add(fp);
                } finally {
                  clearTimeout(rpTimer);
                }
              }
            }

            return {
              payload: merged,
              modelUsed: targetModel,
              modelVersion: probe.digest ?? "digest-unavailable",
              usedOllama: true,
              temperatureUsed: attemptTemperature,
              ollamaFallbackTriggered: false,
              ollamaError: null,
              ollamaTargetModel: targetModel,
              llmExtractionMode,
              variationPersona: variation.personaId,
              variationLens: variation.lensId,
              promptSha256: repro.prompt_sha256,
              seedHash: repro.seed_hash,
              preRepromptPayload,
              llmRepromptAttempts,
              llmRepromptFields,
              llmRepromptRejectedFields: [...llmRepromptRejectedFields],
              llmRepromptFirstPassLowWordFields: initialLowWordFields,
              };
            }
            if (parsed && !(typeof parsed.title === "string" && parsed.title.trim())) {
              ollamaError = `Ollama response from ${targetModel} omitted a valid scenario title.`;
              shouldRetry = true;
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isAbort = err instanceof Error && err.name === "AbortError";
        ollamaError = isAbort
          ? `Ollama /api/generate timed out after ${timeoutMs}ms for model ${targetModel}.`
          : `Ollama generation failed for model ${targetModel}: ${msg}`;
        // Retry transient socket/read errors, but do not multiply long timeouts or offline refusals.
        shouldRetry = !isAbort && !/ECONNREFUSED|ENOTFOUND/i.test(msg);
      } finally {
        clearTimeout(timer);
      }

      if (!shouldRetry || attempt >= maxAttempts) {
        break;
      }
      console.warn(
        `[OASIOS Ollama retry] target=${targetModel} attempt=${attempt}/${maxAttempts} reason=${ollamaError ?? "retryable error"}`
      );
    }

    const recordedError =
      ollamaError ?? `Unknown Ollama fallback while generating with ${targetModel}.`;
    if (!allowTemplateFallback) {
      throw new Error(recordedError);
    }
    console.warn(
      `[OASIOS Ollama fallback] target=${targetModel} method=${generationMethod} reason=${recordedError}`
    );
    return {
      payload: baseline,
      modelUsed: "oasios-deterministic-template-v2",
      modelVersion: "deterministic-v2",
      usedOllama: false,
      temperatureUsed: null,
      ollamaFallbackTriggered: true,
      ollamaError: recordedError,
      ollamaTargetModel: targetModel,
      llmExtractionMode: null,
      variationPersona: repro.variation_persona,
      variationLens: repro.variation_lens,
      promptSha256: repro.prompt_sha256,
      seedHash: repro.seed_hash,
    };
  }

  return {
    payload: baseline,
    modelUsed: "oasios-deterministic-template-v2",
    modelVersion: "deterministic-v2",
    usedOllama: false,
    temperatureUsed: null,
    ollamaFallbackTriggered: false,
    ollamaError: null,
    ollamaTargetModel: null,
    llmExtractionMode: null,
    variationPersona: repro.variation_persona,
    variationLens: repro.variation_lens,
    promptSha256: repro.prompt_sha256,
    seedHash: repro.seed_hash,
  };
}
