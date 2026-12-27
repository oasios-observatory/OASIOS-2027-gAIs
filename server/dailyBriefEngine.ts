import {
  getInstalledOllamaModelDigest,
  resolveOllamaConfig,
  sanitizeLlmTemperature,
} from "./ollamaClient.ts";
import { postOllamaGenerateJson } from "./scenarioEngine.ts";
import type { SignalRecord } from "./types.ts";

export interface DailyBriefSignalRef {
  ref: string; // e.g. "S1"
  id: string;
  title: string;
  source_name: string;
  source_url: string | null;
  classification: string;
  relevance_score: number;
  confidence_score: number;
  date: string;
  date_source: "collection" | "created" | "publication";
}

export interface DailyBriefMetrics {
  total_in_window: number;
  included_in_prompt: number;
  unique_sources: number;
  high_impact_count: number;
  mean_relevance: number | null;
  mean_confidence: number | null;
  publication_fallback_count: number;
  undated_excluded: number;
  by_classification: Array<{ classification: string; count: number; share_pct: number }>;
  top_sources: Array<{ source: string; count: number; share_pct: number }>;
  polarity: {
    positive: number;
    negative: number;
    neutral: number;
    unspecified: number;
  };
}

export interface DailyBriefSections {
  headline: string;
  key_developments: string[];
  cross_signal_threads: string[];
  watchlist: string[];
  suggested_batch_focus: string;
}

export interface DailyBriefCitationAudit {
  valid_refs: string[];
  invalid_refs_stripped: string[];
  uncited_signal_count: number;
  grounding_ok: boolean;
}

export type DailyBriefMode =
  | "llm_synthesized"
  | "deterministic_fallback"
  | "sparse_skipped";

export interface DailySignalBriefResult {
  id: string;
  generated_at: string;
  scope: "window" | "newly_synced";
  window_hours: number;
  window_start: string | null;
  window_end: string;
  sufficiency: "sufficient" | "sparse" | "empty";
  mode: DailyBriefMode;
  model_used: string | null;
  model_version: string | null;
  temperature_used: number | null;
  ollama_fallback_triggered: boolean;
  ollama_error: string | null;
  disclaimer: string;
  metrics: DailyBriefMetrics;
  signal_refs: DailyBriefSignalRef[];
  sections: DailyBriefSections;
  citation_audit: DailyBriefCitationAudit;
}

export interface GenerateDailyBriefInput {
  signals: SignalRecord[];
  windowHours?: number;
  signalIds?: string[];
  useOllama?: boolean;
  model?: string;
  temperature?: number | null;
  minSignals?: number;
  maxPromptSignals?: number;
  now?: Date;
}

const DEFAULT_BRIEF_TEMPERATURE = 0.4;
const ROUND1 = (n: number) => Math.round(n * 10) / 10;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;

function parseDateMs(raw: unknown): { ms: number; iso: string } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) return null;
  return { ms, iso: new Date(ms).toISOString() };
}

function resolveSignalTimestamp(s: SignalRecord): {
  ms: number;
  iso: string;
  source: "collection" | "created" | "publication";
} | null {
  const collection = parseDateMs(s.collection_date);
  if (collection) return { ...collection, source: "collection" };
  const created = parseDateMs(s.created_at);
  if (created) return { ...created, source: "created" };
  const publication = parseDateMs(s.publication_date);
  if (publication) return { ...publication, source: "publication" };
  return null;
}

function inferPolarity(s: SignalRecord): "positive" | "negative" | "neutral" | "unspecified" {
  const meta = s.metadata;
  const raw =
    typeof s.direction_profile?.overall_polarity === "string"
      ? s.direction_profile.overall_polarity
      : typeof meta?.direction === "string"
        ? meta.direction
        : typeof meta?.polarity === "string"
          ? meta.polarity
          : typeof meta?.sentiment === "string"
            ? meta.sentiment
            : null;
  if (!raw) return "unspecified";
  const lower = raw.toLowerCase();
  if (lower.includes("pos") || lower.includes("accel") || lower.includes("opt")) return "positive";
  if (lower.includes("neg") || lower.includes("risk") || lower.includes("decel")) return "negative";
  if (lower.includes("neut")) return "neutral";
  return "unspecified";
}

function compositeScore(s: SignalRecord): number {
  const rel = typeof s.relevance_score === "number" && Number.isFinite(s.relevance_score) ? s.relevance_score : 0;
  const conf = typeof s.confidence_score === "number" && Number.isFinite(s.confidence_score) ? s.confidence_score : 0;
  return rel * 0.6 + conf * 0.4;
}

function compactExcerpt(text: string, maxChars = 240): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

const BRIEF_SECTION_MAP: Record<string, keyof DailyBriefSections> = {
  HEADLINE: "headline",
  SUMMARY: "headline",
  KEY_DEVELOPMENTS: "key_developments",
  DEVELOPMENTS: "key_developments",
  HIGHLIGHTS: "key_developments",
  CROSS_SIGNAL_THREADS: "cross_signal_threads",
  THREADS: "cross_signal_threads",
  THEMES: "cross_signal_threads",
  PATTERNS: "cross_signal_threads",
  WATCHLIST: "watchlist",
  CONTRADICTIONS: "watchlist",
  OPEN_QUESTIONS: "watchlist",
  SUGGESTED_BATCH_FOCUS: "suggested_batch_focus",
  BATCH_FOCUS: "suggested_batch_focus",
  NEXT_STEP: "suggested_batch_focus",
};

function cleanBullet(line: string): string {
  return line.replace(/^(?:[-*•]|\d+[.)])\s*/, "").replace(/^\*\*|\*\*$/g, "").trim();
}

export function parseDailyBriefSections(raw: string): DailyBriefSections | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const buckets = new Map<keyof DailyBriefSections, string[]>();
  let current: keyof DailyBriefSections | null = null;

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const match = line.match(
      /^(?:#{1,4}\s*)?(?:\*\*|__)?([A-Za-z][A-Za-z_ ]{1,30}?)(?:\*\*|__)?\s*(?::\s*(?:\*\*|__)?\s*(.*)|$)$/
    );
    if (match) {
      const normalized = match[1].trim().toUpperCase().replace(/\s+/g, "_");
      const mapped = BRIEF_SECTION_MAP[normalized];
      const hasColon = line.includes(":");
      const isHeading = /^#{1,4}\s/.test(line);
      if (mapped && (hasColon || isHeading || !match[2])) {
        current = mapped;
        if (!buckets.has(current)) buckets.set(current, []);
        const inline = (match[2] ?? "").replace(/^\s*(?:\*\*|__)\s*/, "").trim();
        if (inline) buckets.get(current)!.push(inline);
        continue;
      }
    }

    if (current) {
      buckets.get(current)!.push(line);
    }
  }

  const headline = (buckets.get("headline") ?? []).join(" ").replace(/\s+/g, " ").trim();
  const key_developments = (buckets.get("key_developments") ?? [])
    .map(cleanBullet)
    .filter(Boolean)
    .slice(0, 6);
  const cross_signal_threads = (buckets.get("cross_signal_threads") ?? [])
    .map(cleanBullet)
    .filter(Boolean)
    .slice(0, 4);
  const watchlist = (buckets.get("watchlist") ?? [])
    .map(cleanBullet)
    .filter(Boolean)
    .slice(0, 4);
  const suggested_batch_focus = (buckets.get("suggested_batch_focus") ?? [])
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (!headline && key_developments.length === 0) {
    return null;
  }

  return {
    headline: headline || key_developments[0] || "",
    key_developments,
    cross_signal_threads,
    watchlist,
    suggested_batch_focus,
  };
}

export function auditAndSanitizeBriefCitations(
  sections: DailyBriefSections,
  validRefSet: Set<string>
): { sections: DailyBriefSections; audit: DailyBriefCitationAudit } {
  const validFound = new Set<string>();
  const invalidFound = new Set<string>();
  const refRegex = /\[(S\d+(?:\s*,\s*S\d+)*)\]/gi;

  const sanitizeText = (text: string): string =>
    text
      .replace(refRegex, (_full, inner: string) => {
        const tokens = inner
          .split(",")
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean);
        const kept: string[] = [];
        for (const tok of tokens) {
          if (validRefSet.has(tok)) {
            validFound.add(tok);
            kept.push(tok);
          } else {
            invalidFound.add(tok);
          }
        }
        return kept.length > 0 ? `[${kept.join(", ")}]` : "";
      })
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim();

  const sanitized: DailyBriefSections = {
    headline: sanitizeText(sections.headline),
    key_developments: sections.key_developments.map(sanitizeText).filter(Boolean),
    cross_signal_threads: sections.cross_signal_threads.map(sanitizeText).filter(Boolean),
    watchlist: sections.watchlist.map(sanitizeText).filter(Boolean),
    suggested_batch_focus: sanitizeText(sections.suggested_batch_focus),
  };

  return {
    sections: sanitized,
    audit: {
      valid_refs: [...validFound].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
      invalid_refs_stripped: [...invalidFound].sort(),
      uncited_signal_count: Math.max(0, validRefSet.size - validFound.size),
      grounding_ok: validFound.size > 0 && invalidFound.size === 0,
    },
  };
}

function buildDeterministicSections(
  refs: DailyBriefSignalRef[],
  metrics: DailyBriefMetrics,
  scope: "window" | "newly_synced",
  windowHours: number
): DailyBriefSections {
  if (refs.length === 0) {
    return {
      headline:
        scope === "newly_synced"
          ? "No newly ingested signals were supplied for this brief."
          : `No signals fall within the last ${windowHours} hours.`,
      key_developments: [],
      cross_signal_threads: [],
      watchlist: [],
      suggested_batch_focus:
        "Sync external feeds or widen the lookback window before running an evidence-based batch.",
    };
  }

  const topClass = metrics.by_classification[0];
  const scopeLabel =
    scope === "newly_synced" ? "newly synced batch" : `${windowHours}-hour window`;
  const headline = `${metrics.total_in_window} signal${metrics.total_in_window === 1 ? "" : "s"} across ${metrics.unique_sources} source${metrics.unique_sources === 1 ? "" : "s"} in the ${scopeLabel}${
    topClass ? `, led by ${topClass.classification} (${topClass.count})` : ""
  }.`;

  const key_developments = refs
    .slice(0, 5)
    .map(
      (r) =>
        `${r.title} — ${r.source_name} (${r.classification}, rel ${r.relevance_score.toFixed(2)}) [${r.ref}]`
    );

  const cross_signal_threads = metrics.by_classification
    .slice(0, 3)
    .map(
      (c) =>
        `${c.classification}: ${c.count} signal${c.count === 1 ? "" : "s"} (${c.share_pct.toFixed(1)}% of window).`
    );

  const watchlist: string[] = [];
  if (metrics.publication_fallback_count > 0) {
    watchlist.push(
      `${metrics.publication_fallback_count} signal${metrics.publication_fallback_count === 1 ? "" : "s"} used publication-date fallback rather than collection time.`
    );
  }
  if (metrics.high_impact_count > 0) {
    watchlist.push(
      `${metrics.high_impact_count} high-relevance signal${metrics.high_impact_count === 1 ? "" : "s"} (relevance >= 0.70) warrant closer review.`
    );
  }

  const suggested_batch_focus = topClass
    ? `Consider an evidence-based batch focused on ${topClass.classification} signals (${topClass.count} in scope) to test how recent observations shift trajectory parameters.`
    : "Review the listed signals before updating scenario parameters.";

  return {
    headline,
    key_developments,
    cross_signal_threads,
    watchlist,
    suggested_batch_focus,
  };
}

function buildDailyBriefPrompt(
  refs: DailyBriefSignalRef[],
  signalById: Map<string, SignalRecord>,
  metrics: DailyBriefMetrics,
  scope: "window" | "newly_synced",
  windowHours: number
): string {
  const scopeText =
    scope === "newly_synced"
      ? `newly synced feed batch (${metrics.total_in_window} signals)`
      : `last ${windowHours} hours (${metrics.total_in_window} signals across ${metrics.unique_sources} sources)`;

  const classLine = metrics.by_classification
    .slice(0, 6)
    .map((c) => `${c.classification}=${c.count}`)
    .join(", ");

  const signalLines = refs.map((r) => {
    const raw = signalById.get(r.id);
    const excerpt = compactExcerpt(raw?.description || raw?.content || "", 220);
    return `[${r.ref}] ${r.title} | source=${r.source_name} | domain=${r.classification} | rel=${r.relevance_score.toFixed(2)} | date=${r.date.slice(0, 10)}\n  Excerpt: ${excerpt || "(metadata only)"}`;
  });

  return [
    "You are an Artificial Superintelligence foresight analyst writing a concise daily signal brief strictly grounded in the numbered signals below.",
    `Scope: ${scopeText}. Domain counts (pre-computed): ${classLine || "none"}. High-relevance count (>=0.70): ${metrics.high_impact_count}.`,
    "",
    "Strict grounding rules:",
    "- Cite ONLY the provided IDs using square brackets like [S1] or [S2, S4]. Never invent an ID outside the list below.",
    "- Do NOT invent statistics, dates, organizations, or counts that are not shown above.",
    "- Keep every bullet concise, specific, and plain English.",
    "- Return plain text using the exact section labels below (NO JSON, NO code fences).",
    "",
    "Required sections:",
    "HEADLINE: one crisp sentence summarizing the main shift in this batch.",
    "KEY_DEVELOPMENTS: 3 to 5 bullet lines ('- ...'), each citing at least one [S#].",
    "CROSS_SIGNAL_THREADS: 2 to 3 bullet lines ('- ...') naming themes or tensions connecting multiple [S#] items.",
    "WATCHLIST: 1 to 3 bullet lines ('- ...') on uncertainties, contradictions, or low-coverage areas.",
    "SUGGESTED_BATCH_FOCUS: 1 to 2 sentences proposing a concrete follow-up evidence-based scenario batch.",
    "",
    "Signals:",
    ...signalLines,
  ].join("\n");
}

export async function generateDailySignalBrief(
  input: GenerateDailyBriefInput
): Promise<DailySignalBriefResult> {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const windowHours = Math.max(1, Math.min(720, Math.trunc(input.windowHours ?? 24)));
  const minSignals = Math.max(1, Math.min(20, Math.trunc(input.minSignals ?? 3)));
  const maxPromptSignals = Math.max(3, Math.min(30, Math.trunc(input.maxPromptSignals ?? 20)));
  const explicitIds =
    Array.isArray(input.signalIds) && input.signalIds.length > 0
      ? new Set(input.signalIds)
      : null;
  const scope: "window" | "newly_synced" = explicitIds ? "newly_synced" : "window";
  const windowStartMs = explicitIds ? null : nowMs - windowHours * 3_600_000;
  const skewMs = 5 * 60_000;

  let undatedExcluded = 0;
  let publicationFallbackCount = 0;
  const matched: Array<{
    signal: SignalRecord;
    date: string;
    dateSource: "collection" | "created" | "publication";
    score: number;
  }> = [];

  for (const s of input.signals) {
    if (explicitIds && !explicitIds.has(s.id)) continue;
    const resolved = resolveSignalTimestamp(s);
    if (!resolved) {
      if (explicitIds) {
        matched.push({
          signal: s,
          date: now.toISOString(),
          dateSource: "created",
          score: compositeScore(s),
        });
      } else {
        undatedExcluded += 1;
      }
      continue;
    }
    if (
      !explicitIds &&
      windowStartMs !== null &&
      (resolved.ms < windowStartMs || resolved.ms > nowMs + skewMs)
    ) {
      continue;
    }
    if (resolved.source === "publication") publicationFallbackCount += 1;
    matched.push({
      signal: s,
      date: resolved.iso,
      dateSource: resolved.source,
      score: compositeScore(s),
    });
  }

  matched.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));

  const classCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  const polarity = { positive: 0, negative: 0, neutral: 0, unspecified: 0 };
  let relSum = 0;
  let confSum = 0;
  let highImpactCount = 0;

  for (const m of matched) {
    const cls = m.signal.classification || "unclassified";
    classCounts.set(cls, (classCounts.get(cls) ?? 0) + 1);
    const src = m.signal.source_name || "unknown";
    sourceCounts.set(src, (sourceCounts.get(src) ?? 0) + 1);
    const rel =
      typeof m.signal.relevance_score === "number" && Number.isFinite(m.signal.relevance_score)
        ? m.signal.relevance_score
        : 0;
    const conf =
      typeof m.signal.confidence_score === "number" && Number.isFinite(m.signal.confidence_score)
        ? m.signal.confidence_score
        : 0;
    relSum += rel;
    confSum += conf;
    if (rel >= 0.7) highImpactCount += 1;
    polarity[inferPolarity(m.signal)] += 1;
  }

  const total = matched.length;
  const promptRows = matched.slice(0, maxPromptSignals);
  const signalRefs: DailyBriefSignalRef[] = promptRows.map((m, idx) => ({
    ref: `S${idx + 1}`,
    id: m.signal.id,
    title: m.signal.title,
    source_name: m.signal.source_name,
    source_url: m.signal.source_url ?? null,
    classification: m.signal.classification || "unclassified",
    relevance_score: ROUND3(m.signal.relevance_score ?? 0),
    confidence_score: ROUND3(m.signal.confidence_score ?? 0),
    date: m.date,
    date_source: m.dateSource,
  }));
  const validRefSet = new Set(signalRefs.map((r) => r.ref));
  const signalById = new Map(promptRows.map((m) => [m.signal.id, m.signal]));

  const metrics: DailyBriefMetrics = {
    total_in_window: total,
    included_in_prompt: signalRefs.length,
    unique_sources: sourceCounts.size,
    high_impact_count: highImpactCount,
    mean_relevance: total > 0 ? ROUND3(relSum / total) : null,
    mean_confidence: total > 0 ? ROUND3(confSum / total) : null,
    publication_fallback_count: publicationFallbackCount,
    undated_excluded: undatedExcluded,
    by_classification: [...classCounts.entries()]
      .map(([classification, count]) => ({
        classification,
        count,
        share_pct: total > 0 ? ROUND1((100 * count) / total) : 0,
      }))
      .sort((a, b) => b.count - a.count || a.classification.localeCompare(b.classification)),
    top_sources: [...sourceCounts.entries()]
      .map(([source, count]) => ({
        source,
        count,
        share_pct: total > 0 ? ROUND1((100 * count) / total) : 0,
      }))
      .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
      .slice(0, 8),
    polarity,
  };

  const sufficiency: DailySignalBriefResult["sufficiency"] =
    total === 0 ? "empty" : total < minSignals ? "sparse" : "sufficient";

  const baseId = `daily-brief-${now.toISOString().slice(0, 10)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const windowStartIso = windowStartMs !== null ? new Date(windowStartMs).toISOString() : null;

  const buildFallbackResult = (
    mode: "deterministic_fallback" | "sparse_skipped",
    ollamaFallbackTriggered: boolean,
    ollamaError: string | null,
    _targetModel: string | null
  ): DailySignalBriefResult => {
    const rawSections = buildDeterministicSections(signalRefs, metrics, scope, windowHours);
    const { sections, audit } = auditAndSanitizeBriefCitations(rawSections, validRefSet);
    return {
      id: baseId,
      generated_at: now.toISOString(),
      scope,
      window_hours: windowHours,
      window_start: windowStartIso,
      window_end: now.toISOString(),
      sufficiency,
      mode,
      model_used: mode === "deterministic_fallback" ? "deterministic-brief-v1" : null,
      model_version: mode === "deterministic_fallback" ? "v1" : null,
      temperature_used: null,
      ollama_fallback_triggered: ollamaFallbackTriggered,
      ollama_error: ollamaError,
      disclaimer:
        mode === "sparse_skipped"
          ? `Skipped LLM synthesis because only ${total} signal${total === 1 ? "" : "s"} matched (minimum ${minSignals}). Counts reflect stored records.`
          : "Deterministic summary generated directly from stored signal metadata and counts.",
      metrics,
      signal_refs: signalRefs,
      sections,
      citation_audit: audit,
    };
  };

  if (sufficiency !== "sufficient") {
    return buildFallbackResult("sparse_skipped", false, null, null);
  }

  if (!input.useOllama) {
    return buildFallbackResult("deterministic_fallback", false, null, null);
  }

  const cfg = resolveOllamaConfig();
  const targetModel =
    typeof input.model === "string" && input.model.trim()
      ? input.model.trim()
      : cfg.pipeline_default_model;
  const effectiveTemperature = sanitizeLlmTemperature(
    input.temperature,
    DEFAULT_BRIEF_TEMPERATURE
  );

  const probe = await getInstalledOllamaModelDigest(targetModel, 1500);
  if (!probe.reachable) {
    return buildFallbackResult(
      "deterministic_fallback",
      true,
      probe.error ?? `Ollama unreachable at ${cfg.host}.`,
      targetModel
    );
  }

  const prompt = buildDailyBriefPrompt(signalRefs, signalById, metrics, scope, windowHours);
  const timeoutMs = Math.min(240_000, Math.max(15_000, cfg.timeout_seconds * 1000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await postOllamaGenerateJson(
      `${cfg.host}/api/generate`,
      {
        model: targetModel,
        prompt,
        stream: false,
        options: {
          temperature: effectiveTemperature,
          top_p: cfg.top_p,
          num_ctx: cfg.context_length,
        },
      },
      controller.signal,
      timeoutMs
    );
    if (!res.ok) {
      const snippet = await res.text().catch(() => "");
      return buildFallbackResult(
        "deterministic_fallback",
        true,
        `Ollama /api/generate returned HTTP ${res.status}${snippet ? `: ${snippet.slice(0, 140)}` : ""}`,
        targetModel
      );
    }
    const data = (await res.json()) as { response?: string };
    const rawText = typeof data.response === "string" ? data.response.trim() : "";
    const parsed = parseDailyBriefSections(rawText);
    if (!parsed) {
      return buildFallbackResult(
        "deterministic_fallback",
        true,
        `Ollama returned an unparseable daily brief for model ${targetModel}.`,
        targetModel
      );
    }
    const { sections, audit } = auditAndSanitizeBriefCitations(parsed, validRefSet);
    return {
      id: baseId,
      generated_at: now.toISOString(),
      scope,
      window_hours: windowHours,
      window_start: windowStartIso,
      window_end: now.toISOString(),
      sufficiency,
      mode: "llm_synthesized",
      model_used: targetModel,
      model_version: probe.digest ?? "digest-unavailable",
      temperature_used: effectiveTemperature,
      ollama_fallback_triggered: false,
      ollama_error: null,
      disclaimer:
        "LLM-synthesized commentary grounded in the cited signal IDs below. All counts and metrics are computed deterministically from stored records.",
      metrics,
      signal_refs: signalRefs,
      sections,
      citation_audit: audit,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return buildFallbackResult(
      "deterministic_fallback",
      true,
      `Ollama daily brief failed for ${targetModel}: ${msg}`,
      targetModel
    );
  } finally {
    clearTimeout(timer);
  }
}
