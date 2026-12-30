import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  History,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { SignalItem } from "../types";
import { downloadDailyBriefPdf } from "../utils/generateDailyBriefPdf";
import { OllamaModelSelector } from "./OllamaModelSelector";

export interface DailyBriefSignalRef {
  ref: string;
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

export interface DailySignalBriefRecord {
  id: string;
  generated_at: string;
  scope: "window" | "newly_synced";
  window_hours: number;
  window_start: string | null;
  window_end: string;
  sufficiency: "sufficient" | "sparse" | "empty";
  mode: "llm_synthesized" | "deterministic_fallback" | "sparse_skipped";
  model_used: string | null;
  model_version: string | null;
  temperature_used: number | null;
  ollama_fallback_triggered: boolean;
  ollama_error: string | null;
  disclaimer: string;
  metrics: {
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
  };
  signal_refs: DailyBriefSignalRef[];
  sections: {
    headline: string;
    key_developments: string[];
    cross_signal_threads: string[];
    watchlist: string[];
    suggested_batch_focus: string;
  };
  citation_audit: {
    valid_refs: string[];
    invalid_refs_stripped: string[];
    uncited_signal_count: number;
    grounding_ok: boolean;
  };
}

export interface PostSyncBriefTrigger {
  nonce: number;
  signalIds?: string[];
  newSignals?: SignalItem[];
  ingestedCount: number;
}

interface StoredBriefPrefs {
  autoAfterSync: boolean;
  useOllama: boolean;
  model: string;
  temperature: number;
  windowHours: number;
}

const PREFS_KEY = "oasios_daily_brief_prefs_v1";
const EXPERIMENTS_OLLAMA_PREFS_KEY = "oasios_experiments_ollama_prefs_v1";
const MAX_HISTORY = 20;

function historyStorageKey(accountId: string): string {
  return `oasios_daily_brief_history_v1:${accountId}`;
}

function loadPrefs(): StoredBriefPrefs {
  const defaults: StoredBriefPrefs = {
    autoAfterSync: false,
    useOllama: false,
    model: "Gemma3:4b",
    temperature: 0.4,
    windowHours: 24,
  };
  try {
    const expRaw = window.localStorage.getItem(EXPERIMENTS_OLLAMA_PREFS_KEY);
    if (expRaw) {
      const exp = JSON.parse(expRaw) as { useOllama?: boolean; ollamaModel?: string };
      if (typeof exp.ollamaModel === "string" && exp.ollamaModel.trim()) {
        defaults.model = exp.ollamaModel.trim();
      }
      if (typeof exp.useOllama === "boolean") {
        defaults.useOllama = exp.useOllama;
      }
    }
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StoredBriefPrefs>;
    return {
      autoAfterSync:
        typeof parsed.autoAfterSync === "boolean"
          ? parsed.autoAfterSync
          : defaults.autoAfterSync,
      useOllama:
        typeof parsed.useOllama === "boolean" ? parsed.useOllama : defaults.useOllama,
      model:
        typeof parsed.model === "string" && parsed.model.trim()
          ? parsed.model.trim()
          : defaults.model,
      temperature:
        typeof parsed.temperature === "number" && Number.isFinite(parsed.temperature)
          ? Math.max(0, Math.min(1.5, parsed.temperature))
          : defaults.temperature,
      windowHours:
        typeof parsed.windowHours === "number" &&
        [24, 72, 168].includes(parsed.windowHours)
          ? parsed.windowHours
          : defaults.windowHours,
    };
  } catch {
    return defaults;
  }
}

function loadHistory(accountId: string): DailySignalBriefRecord[] {
  try {
    const raw = window.localStorage.getItem(historyStorageKey(accountId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as DailySignalBriefRecord[]) : [];
  } catch {
    return [];
  }
}

function saveHistory(accountId: string, items: DailySignalBriefRecord[]): void {
  try {
    window.localStorage.setItem(
      historyStorageKey(accountId),
      JSON.stringify(items.slice(0, MAX_HISTORY))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function isSafeHttpUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function formatWindowLabel(hours: number): string {
  if (hours === 24) return "Last 24h";
  if (hours === 72) return "Last 72h";
  if (hours === 168) return "Last 7d";
  return `${hours}h`;
}

export function DailySignalBriefPanel({
  accountId,
  signals,
  isSignedIn,
  postSyncTrigger,
}: {
  accountId: string;
  signals: SignalItem[];
  isSignedIn: boolean;
  postSyncTrigger: PostSyncBriefTrigger | null;
}) {
  const [prefs, setPrefs] = useState<StoredBriefPrefs>(() => loadPrefs());
  const [history, setHistory] = useState<DailySignalBriefRecord[]>(() =>
    loadHistory(accountId)
  );
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const items = loadHistory(accountId);
    return items[0]?.id ?? null;
  });
  const [generating, setGenerating] = useState(false);
  const elapsedSec = useElapsedTimer(generating);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);
  const lastHandledNonce = useRef<number>(0);

  useEffect(() => {
    const loaded = loadHistory(accountId);
    setHistory(loaded);
    setSelectedId(loaded[0]?.id ?? null);
  }, [accountId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  const activeBrief = useMemo(
    () => history.find((b) => b.id === selectedId) ?? history[0] ?? null,
    [history, selectedId]
  );

  const runBriefGeneration = useCallback(
    async (opts?: {
      signalIds?: string[];
      extraSignals?: SignalItem[];
      reason?: "manual" | "post_sync";
    }) => {
      setGenerating(true);
      setErrorMsg(null);
      setStatusNote(
        opts?.reason === "post_sync"
          ? "Generating post-sync signal brief..."
          : null
      );
      try {
        // Merge any freshly ingested signals ahead of refreshed parent prop
        const byId = new Map<string, SignalItem>();
        for (const s of signals) byId.set(s.id, s);
        for (const s of opts?.extraSignals ?? []) byId.set(s.id, s);
        const mergedSignals = [...byId.values()];

        const res = await fetch("/api/signals/daily-brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isSignedIn || (opts?.extraSignals?.length ?? 0) > 0
              ? { signals: mergedSignals }
              : {}),
            window_hours: prefs.windowHours,
            ...(opts?.signalIds && opts.signalIds.length > 0
              ? { signal_ids: opts.signalIds }
              : {}),
            use_ollama: prefs.useOllama,
            model: prefs.model,
            temperature: prefs.temperature,
            min_signals: 3,
          }),
        });
        const json = (await res.json()) as {
          brief?: DailySignalBriefRecord;
          error?: string;
        };
        if (!res.ok || !json.brief) {
          throw new Error(json.error || "Failed to generate daily signal brief.");
        }
        const nextBrief = json.brief;
        setHistory((prev) => {
          const next = [nextBrief, ...prev.filter((b) => b.id !== nextBrief.id)].slice(
            0,
            MAX_HISTORY
          );
          saveHistory(accountId, next);
          return next;
        });
        setSelectedId(nextBrief.id);
        setShowSources(false);
        setStatusNote(
          opts?.reason === "post_sync"
            ? `Post-sync brief ready (${nextBrief.metrics.total_in_window} signal${
                nextBrief.metrics.total_in_window === 1 ? "" : "s"
              }).`
            : null
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to generate daily signal brief."
        );
        setStatusNote(null);
      } finally {
        setGenerating(false);
      }
    },
    [accountId, isSignedIn, prefs.model, prefs.temperature, prefs.useOllama, prefs.windowHours, signals]
  );

  // Non-blocking post-sync auto-generation when opted in
  useEffect(() => {
    if (!postSyncTrigger || postSyncTrigger.nonce === lastHandledNonce.current) return;
    lastHandledNonce.current = postSyncTrigger.nonce;
    if (!prefs.autoAfterSync) return;
    if (postSyncTrigger.ingestedCount <= 0) {
      setStatusNote("Sync finished with 0 new signals — skipped automatic brief.");
      return;
    }
    void runBriefGeneration({
      signalIds: postSyncTrigger.signalIds,
      extraSignals: postSyncTrigger.newSignals,
      reason: "post_sync",
    });
  }, [postSyncTrigger, prefs.autoAfterSync, runBriefGeneration]);

  function handleDeleteActive() {
    if (!activeBrief) return;
    setHistory((prev) => {
      const next = prev.filter((b) => b.id !== activeBrief.id);
      saveHistory(accountId, next);
      setSelectedId(next[0]?.id ?? null);
      return next;
    });
  }

  return (
    <section
      aria-labelledby="daily-signal-brief-heading"
      className="rounded-lg border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="daily-signal-brief-heading"
            className="flex items-center gap-2 text-sm font-semibold text-slate-900"
          >
            <FileText className="h-4 w-4 text-teal-700" />
            Daily Signal Brief
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Synthesizes recent signals with deterministic counts and cited [S#] references.
            Runs independently after feed sync so Ollama never blocks ingestion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={prefs.windowHours}
            onChange={(e) =>
              setPrefs((p) => ({ ...p, windowHours: Number(e.target.value) }))
            }
            aria-label="Daily brief time window"
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value={24}>Last 24h</option>
            <option value={72}>Last 72h</option>
            <option value={168}>Last 7d</option>
          </select>

          <button
            type="button"
            onClick={() => void runBriefGeneration({ reason: "manual" })}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 ${generating ? "animate-pulse" : ""}`} />
            {generating ? `Generating (${formatElapsedSeconds(elapsedSec)})…` : "Generate Daily Brief"}
          </button>

          {activeBrief && (
            <button
              type="button"
              onClick={() => downloadDailyBriefPdf(activeBrief)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <div className="min-w-0 flex-1">
          <OllamaModelSelector
            useOllama={prefs.useOllama}
            onToggleUseOllama={(next) =>
              setPrefs((p) => ({ ...p, useOllama: next }))
            }
            selectedModel={prefs.model}
            onSelectModel={(next) => setPrefs((p) => ({ ...p, model: next }))}
            temperature={prefs.temperature}
            onChangeTemperature={(next) =>
              setPrefs((p) => ({ ...p, temperature: next }))
            }
            checkboxLabel="Synthesize narrative commentary with local Ollama (fallback: deterministic summary)"
            accent="indigo"
          />
          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 pl-6 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={prefs.autoAfterSync}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, autoAfterSync: e.target.checked }))
              }
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Auto-generate brief after feed sync when new signals arrive</span>
          </label>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2">
            <History className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={activeBrief?.id ?? ""}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Saved daily brief history"
              className="max-w-[230px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
            >
              {history.map((item) => (
                <option key={item.id} value={item.id}>
                  {new Date(item.generated_at).toLocaleString()} ·{" "}
                  {item.metrics.total_in_window} sig ·{" "}
                  {item.mode === "llm_synthesized" ? "LLM" : "Det."}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleDeleteActive}
              title="Delete selected brief from local history"
              className="rounded border border-slate-200 p-1 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {statusNote && (
        <div className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs text-teal-800">
          {statusNote}
        </div>
      )}
      {errorMsg && (
        <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {!activeBrief ? (
        <div className="mt-4 rounded border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
          No daily brief generated yet. Click <strong>Generate Daily Brief</strong> or enable{" "}
          <strong>Auto-generate brief after feed sync</strong>.
        </div>
      ) : (
        <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {activeBrief.mode === "llm_synthesized" ? (
                <span className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800">
                  <Sparkles className="h-3 w-3" />
                  LLM-Synthesized · {activeBrief.model_used}
                </span>
              ) : activeBrief.mode === "sparse_skipped" ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                  <AlertTriangle className="h-3 w-3" />
                  Sparse Window (LLM Skipped)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                  <FileText className="h-3 w-3" />
                  Deterministic Summary
                </span>
              )}

              <span className="inline-flex items-center gap-1 text-slate-500">
                <Clock className="h-3 w-3" />
                {activeBrief.scope === "newly_synced"
                  ? "Newly synced batch"
                  : formatWindowLabel(activeBrief.window_hours)}{" "}
                · {new Date(activeBrief.generated_at).toLocaleString()}
              </span>

              {activeBrief.mode === "llm_synthesized" && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] ${
                    activeBrief.citation_audit.grounding_ok
                      ? "text-emerald-700"
                      : "text-amber-700"
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {activeBrief.citation_audit.valid_refs.length} cited ref
                  {activeBrief.citation_audit.valid_refs.length === 1 ? "" : "s"}
                  {activeBrief.citation_audit.invalid_refs_stripped.length > 0
                    ? ` · ${activeBrief.citation_audit.invalid_refs_stripped.length} invalid ref stripped`
                    : ""}
                </span>
              )}
            </div>

            <div className="font-mono text-[11px] text-slate-600">
              {activeBrief.metrics.total_in_window} signals ·{" "}
              {activeBrief.metrics.unique_sources} sources ·{" "}
              {activeBrief.metrics.high_impact_count} high-rel
            </div>
          </div>

          {activeBrief.ollama_fallback_triggered && activeBrief.ollama_error && (
            <div className="rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
              Ollama fallback triggered: {activeBrief.ollama_error}
            </div>
          )}

          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Headline
            </div>
            <p className="mt-1 text-sm font-medium leading-relaxed text-slate-900">
              {activeBrief.sections.headline}
            </p>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {activeBrief.disclaimer}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {activeBrief.sections.key_developments.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  Key Developments
                </h3>
                <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-800">
                  {activeBrief.sections.key_developments.map((item, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-3">
              {activeBrief.sections.cross_signal_threads.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Cross-Signal Threads
                  </h3>
                  <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-800">
                    {activeBrief.sections.cross_signal_threads.map((item, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeBrief.sections.watchlist.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Watchlist &amp; Open Questions
                  </h3>
                  <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-slate-700">
                    {activeBrief.sections.watchlist.map((item, idx) => (
                      <li key={idx} className="flex gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {activeBrief.sections.suggested_batch_focus && (
            <div className="rounded border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs text-teal-900">
              <strong className="font-semibold">Suggested Batch Focus:</strong>{" "}
              {activeBrief.sections.suggested_batch_focus}
            </div>
          )}

          {activeBrief.signal_refs.length > 0 && (
            <div className="border-t border-slate-100 pt-2.5">
              <button
                type="button"
                onClick={() => setShowSources((v) => !v)}
                className="text-xs font-medium text-teal-700 hover:text-teal-900"
              >
                {showSources ? "Hide" : "Show"} Grounding Signals (
                {activeBrief.signal_refs.length}
                {activeBrief.metrics.total_in_window > activeBrief.signal_refs.length
                  ? ` of ${activeBrief.metrics.total_in_window}`
                  : ""}
                )
              </button>
              {showSources && (
                <div className="mt-2 max-h-64 overflow-y-auto rounded border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                      <tr>
                        <th className="px-2.5 py-1.5 font-mono">Ref</th>
                        <th className="px-2.5 py-1.5">Signal</th>
                        <th className="px-2.5 py-1.5">Domain</th>
                        <th className="px-2.5 py-1.5 text-right">Rel.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeBrief.signal_refs.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="px-2.5 py-1.5 font-mono font-semibold text-teal-800">
                            [{r.ref}]
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-800">
                            <div className="flex items-start gap-1.5">
                              <span>{r.title}</span>
                              {isSafeHttpUrl(r.source_url) && (
                                <a
                                  href={r.source_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open ${r.title}`}
                                  className="mt-0.5 shrink-0 text-slate-400 hover:text-teal-700"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {r.source_name} · {r.date.slice(0, 10)}
                              {r.date_source === "publication"
                                ? " (pub. date fallback)"
                                : ""}
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600">
                            {r.classification}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-[11px] text-slate-700">
                            {r.relevance_score.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
