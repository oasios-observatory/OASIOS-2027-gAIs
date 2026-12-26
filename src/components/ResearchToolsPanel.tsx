import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { ExperimentSummary, ForesightScorecard } from "../types";

type ToolSection = "registry" | "integrity" | "benchmarks";

interface RegistryItem {
  id: string;
  question: string;
  domain: string;
  target_date: string;
  resolution_criteria: string;
  registered_at: string;
  updated_at: string;
  revision_count: number;
  forecast_prob: number;
  status: "open" | "resolved_yes" | "resolved_no" | "ambiguous";
  evidence_ref: string | null;
  resolution_note: string | null;
  reviewer: string | null;
  is_due: boolean;
  days_until_target: number;
}

interface RegistryResponse {
  today_utc: string;
  registry_exists: boolean;
  head: string | null;
  entries: number;
  error: string | null;
  forecasts: RegistryItem[];
  due_registry: RegistryItem[];
  due_scorecards: ForesightScorecard[];
  due_total: number;
  defaults: {
    cutoff_at: string;
    snapshot_sha256: string;
    configuration_sha256: string;
    model_name: string;
    model_version: string;
    ontology_version: string;
    source_coverage: string;
  };
}

interface Props {
  experiments: ExperimentSummary[];
  onNavigate?: (view: string) => void;
}

async function readJsonFile(file: File): Promise<unknown> {
  const text = await file.text();
  return JSON.parse(text);
}

function ResultBox({
  ok,
  title,
  data,
  error,
}: {
  ok?: boolean;
  title: string;
  data?: unknown;
  error?: string | null;
}) {
  if (!error && data === undefined) return null;
  const tone = error || ok === false
    ? "border-rose-300 bg-rose-50 text-rose-950"
    : ok === true
    ? "border-emerald-300 bg-emerald-50 text-emerald-950"
    : "border-slate-200 bg-slate-50 text-slate-900";
  return (
    <div className={`mt-3 rounded border p-3 text-xs ${tone}`}>
      <div className="flex items-center gap-1.5 font-semibold">
        {error || ok === false ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
        )}
        <span>{title}</span>
      </div>
      {error && <p className="mt-1 text-rose-800">{error}</p>}
      {data !== undefined && (
        <pre className="mt-2 max-h-64 overflow-auto rounded border border-slate-200/80 bg-white p-2 font-mono text-[11px] text-slate-800">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function ResearchToolsPanel({ experiments, onNavigate }: Props) {
  const [section, setSection] = useState<ToolSection>("registry");

  // Forecast registry state
  const [registry, setRegistry] = useState<RegistryResponse | null>(null);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regActionMsg, setRegActionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [fcQuestion, setFcQuestion] = useState("");
  const [fcDomain, setFcDomain] = useState("alignment_and_control");
  const [fcTargetDate, setFcTargetDate] = useState("2027-06-30");
  const [fcProb, setFcProb] = useState("0.50");
  const [fcCriteria, setFcCriteria] = useState("");
  const [fcBusy, setFcBusy] = useState(false);

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resStatus, setResStatus] = useState<"resolved_yes" | "resolved_no" | "ambiguous">("resolved_yes");
  const [resRef, setResRef] = useState("");
  const [resNote, setResNote] = useState("");
  const [resReviewer, setResReviewer] = useState("");

  const [amendingId, setAmendingId] = useState<string | null>(null);
  const [amendProb, setAmendProb] = useState("0.50");

  const [expectedHead, setExpectedHead] = useState("");
  const [verifyRegResult, setVerifyRegResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});

  const [evalCutoff, setEvalCutoff] = useState("");
  const [evalAsOf, setEvalAsOf] = useState(() => new Date().toISOString().slice(0, 10));
  const [evalResult, setEvalResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});

  // Integrity & Replay state
  const [selectedExpId, setSelectedExpId] = useState("");
  const [manifestResult, setManifestResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [robustnessResult, setRobustnessResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [snapshotResult, setSnapshotResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [packageResult, setPackageResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});

  // Benchmarks & Audits state
  const [canonicalResult, setCanonicalResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [canonicalBusy, setCanonicalBusy] = useState(false);
  const [paramResult, setParamResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [paramBusy, setParamBusy] = useState(false);
  const [discoverySplit, setDiscoverySplit] = useState<"development" | "heldout">("development");
  const [discoveryResult, setDiscoveryResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [benchHeldout, setBenchHeldout] = useState(false);
  const [benchResult, setBenchResult] = useState<{ ok?: boolean; data?: unknown; error?: string | null }>({});

  const loadRegistry = useCallback(async () => {
    setRegLoading(true);
    setRegError(null);
    try {
      const res = await fetch("/api/research-tools/registry");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load forecast registry.");
      setRegistry(json as RegistryResponse);
      if (!evalCutoff && json?.today_utc) setEvalCutoff(json.today_utc);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : "Failed to load forecast registry.");
    } finally {
      setRegLoading(false);
    }
  }, [evalCutoff]);

  useEffect(() => {
    void loadRegistry();
  }, [loadRegistry]);

  async function handleRegisterForecast(e: FormEvent) {
    e.preventDefault();
    setFcBusy(true);
    setRegActionMsg(null);
    try {
      const res = await fetch("/api/research-tools/registry/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: fcQuestion.trim(),
          domain: fcDomain,
          target_date: fcTargetDate,
          forecast_prob: Number(fcProb),
          resolution_criteria: fcCriteria.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Registration failed.");
      setFcQuestion("");
      setFcCriteria("");
      setRegActionMsg({ ok: true, text: `Registered forecast ${json.entry.payload.id} in append-only ledger.` });
      await loadRegistry();
    } catch (err) {
      setRegActionMsg({ ok: false, text: err instanceof Error ? err.message : "Registration failed." });
    } finally {
      setFcBusy(false);
    }
  }

  async function handleResolveSubmit(e: FormEvent) {
    e.preventDefault();
    if (!resolvingId) return;
    setFcBusy(true);
    setRegActionMsg(null);
    try {
      const res = await fetch("/api/research-tools/registry/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: resolvingId,
          status: resStatus,
          evidence_ref: resRef.trim(),
          resolution_note: resNote.trim(),
          ...(resReviewer.trim() ? { reviewer: resReviewer.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Resolution failed.");
      setResolvingId(null);
      setResRef("");
      setResNote("");
      setResReviewer("");
      setRegActionMsg({ ok: true, text: `Resolved ${json.entry.payload.id} as ${resStatus}.` });
      await loadRegistry();
    } catch (err) {
      setRegActionMsg({ ok: false, text: err instanceof Error ? err.message : "Resolution failed." });
    } finally {
      setFcBusy(false);
    }
  }

  async function handleAmendSubmit(e: FormEvent) {
    e.preventDefault();
    if (!amendingId) return;
    setFcBusy(true);
    setRegActionMsg(null);
    try {
      const res = await fetch("/api/research-tools/registry/amend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: amendingId, forecast_prob: Number(amendProb) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Amendment failed.");
      setAmendingId(null);
      setRegActionMsg({ ok: true, text: `Amended probability for ${json.entry.payload.id}.` });
      await loadRegistry();
    } catch (err) {
      setRegActionMsg({ ok: false, text: err instanceof Error ? err.message : "Amendment failed." });
    } finally {
      setFcBusy(false);
    }
  }

  async function handleVerifyRegistry() {
    setVerifyRegResult({});
    try {
      const res = await fetch("/api/research-tools/registry/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(expectedHead.trim() ? { expected_head: expectedHead.trim() } : {}),
      });
      const json = await res.json();
      if (!res.ok) {
        setVerifyRegResult({ ok: false, error: json?.error || "Verification failed." });
        return;
      }
      setVerifyRegResult({ ok: true, data: json });
    } catch (err) {
      setVerifyRegResult({ ok: false, error: err instanceof Error ? err.message : "Verification failed." });
    }
  }

  async function handleEvaluateRegistry() {
    setEvalResult({});
    try {
      const res = await fetch("/api/research-tools/registry/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cutoff: evalCutoff, as_of: evalAsOf }),
      });
      const json = await res.json();
      if (!res.ok) {
        setEvalResult({ ok: false, error: json?.error || "Evaluation failed." });
        return;
      }
      setEvalResult({ ok: true, data: json });
    } catch (err) {
      setEvalResult({ ok: false, error: err instanceof Error ? err.message : "Evaluation failed." });
    }
  }

  async function postJsonTool(
    url: string,
    payload: unknown,
    setter: (v: { ok?: boolean; data?: unknown; error?: string | null }) => void
  ) {
    setter({});
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setter({ ok: false, error: json?.error || `Request failed (${res.status}).` });
        return;
      }
      setter({ ok: json?.ok !== false, data: json });
    } catch (err) {
      setter({ ok: false, error: err instanceof Error ? err.message : "Request failed." });
    }
  }

  const dueCount = registry?.due_total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Research Verification &amp; Audit Tools</h2>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            Run the append-only forecast registry, due-resolution queue, manifest and robustness
            verification, snapshot audits, canonical stress-test presets, and benchmark scoring
            directly from the dashboard.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void loadRegistry()}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${regLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {registry?.registry_exists && (
            <a
              href="/api/research-tools/registry/export"
              download="forecast_registry.jsonl"
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSONL
            </a>
          )}
        </div>
      </div>

      {/* Section tabs */}
      <div role="tablist" aria-label="Research tool sections" className="flex flex-wrap gap-6 border-b border-slate-200 text-xs font-medium">
        {[
          {
            id: "registry" as const,
            label: dueCount > 0 ? `Forecast Registry & Due (${dueCount})` : "Forecast Registry & Due",
          },
          { id: "integrity" as const, label: "Integrity & Replay" },
          { id: "benchmarks" as const, label: "Benchmarks & Audits" },
        ].map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={section === tab.id}
            onClick={() => setSection(tab.id)}
            className={`-mb-px border-b-2 pb-2.5 transition ${
              section === tab.id
                ? "border-teal-700 text-teal-900"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {section === "registry" && (
        <div className="space-y-4">
          {regError && (
            <div className="rounded border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
              {regError}
            </div>
          )}
          {registry?.error && (
            <div className="rounded border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
              Registry integrity error: {registry.error}
            </div>
          )}
          {regActionMsg && (
            <div
              className={`rounded border px-4 py-2.5 text-xs ${
                regActionMsg.ok
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-900"
              }`}
            >
              {regActionMsg.text}
            </div>
          )}

          {/* Due & Overdue Resolutions Banner */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Due Forecast Resolutions (as of {registry?.today_utc ?? "today UTC"})
              </h3>
              <span className={`text-xs font-medium ${dueCount > 0 ? "text-amber-800" : "text-slate-500"}`}>
                {dueCount} due / overdue
              </span>
            </div>

            {dueCount === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No registered forecasts or workspace scorecards are due for resolution yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                {registry?.due_registry.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-200 bg-amber-50/70 px-3 py-2.5"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{item.question}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-amber-900">
                        Registry · {item.id} · target {item.target_date} · p={item.forecast_prob.toFixed(2)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setResolvingId(item.id);
                        setAmendingId(null);
                      }}
                      className="rounded bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900"
                    >
                      Resolve Now
                    </button>
                  </div>
                ))}
                {registry?.due_scorecards.map((card) => (
                  <div
                    key={card.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-200 bg-amber-50/50 px-3 py-2.5"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{card.question}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                        Workspace Scorecard · target {card.target_date} · p={card.forecast_prob.toFixed(2)}
                      </div>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate("analysis")}
                        className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Open Scorecards
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Inline Resolve Form */}
          {resolvingId && (
            <form
              onSubmit={handleResolveSubmit}
              className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-amber-950">Resolve Forecast: {resolvingId}</h3>
                <button
                  type="button"
                  onClick={() => setResolvingId(null)}
                  className="text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Outcome</span>
                  <select
                    value={resStatus}
                    onChange={(e) =>
                      setResStatus(e.target.value as "resolved_yes" | "resolved_no" | "ambiguous")
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="resolved_yes">resolved_yes</option>
                    <option value="resolved_no">resolved_no</option>
                    <option value="ambiguous">ambiguous</option>
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-700">
                    Evidence URL or DOI (required)
                  </span>
                  <input
                    type="text"
                    required
                    value={resRef}
                    onChange={(e) => setResRef(e.target.value)}
                    placeholder="https://... or 10.1234/..."
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-700">Resolution Note (required)</span>
                  <input
                    type="text"
                    required
                    value={resNote}
                    onChange={(e) => setResNote(e.target.value)}
                    placeholder="State how the outcome met or missed the criteria."
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Reviewer (optional)</span>
                  <input
                    type="text"
                    value={resReviewer}
                    onChange={(e) => setResReviewer(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={fcBusy}
                className="rounded bg-amber-800 px-3 py-1.5 font-medium text-white hover:bg-amber-900 disabled:opacity-50"
              >
                {fcBusy ? "Appending…" : "Append Final Resolution"}
              </button>
            </form>
          )}

          {/* Inline Amend Form */}
          {amendingId && (
            <form
              onSubmit={handleAmendSubmit}
              className="flex flex-wrap items-end gap-3 rounded-lg border border-teal-300 bg-teal-50 p-4 text-xs"
            >
              <div>
                <div className="font-semibold text-teal-950">Amend Probability: {amendingId}</div>
                <label className="mt-1 block text-slate-700">
                  New probability (0–1)
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.01"
                    required
                    value={amendProb}
                    onChange={(e) => setAmendProb(e.target.value)}
                    className="ml-2 w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={fcBusy}
                className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                Save Amendment
              </button>
              <button
                type="button"
                onClick={() => setAmendingId(null)}
                className="px-2 py-1.5 text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Register New Forecast */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Pre-Register Forecast in Append-Only JSONL Ledger
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Snapshot SHA-256, engine version, and evidence cutoff are filled automatically from the
              active store. Entries are hash-chained (`oasios-forecast-registry-v1`).
            </p>
            <form onSubmit={handleRegisterForecast} className="mt-3 grid grid-cols-1 gap-2.5 text-xs md:grid-cols-12">
              <label className="md:col-span-5">
                <span className="mb-1 block font-medium text-slate-700">Question</span>
                <input
                  type="text"
                  required
                  value={fcQuestion}
                  onChange={(e) => setFcQuestion(e.target.value)}
                  placeholder="Will a frontier lab publish X by target date?"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </label>
              <label className="md:col-span-2">
                <span className="mb-1 block font-medium text-slate-700">Domain</span>
                <select
                  value={fcDomain}
                  onChange={(e) => setFcDomain(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="alignment_and_control">alignment_and_control</option>
                  <option value="ai_capability_progression">ai_capability_progression</option>
                  <option value="governance_regime">governance_regime</option>
                  <option value="economic_transformation">economic_transformation</option>
                  <option value="geopolitical_competition">geopolitical_competition</option>
                </select>
              </label>
              <label className="md:col-span-2">
                <span className="mb-1 block font-medium text-slate-700">Target Date (UTC)</span>
                <input
                  type="date"
                  required
                  value={fcTargetDate}
                  onChange={(e) => setFcTargetDate(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </label>
              <label className="md:col-span-1">
                <span className="mb-1 block font-medium text-slate-700">Prob</span>
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  required
                  value={fcProb}
                  onChange={(e) => setFcProb(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </label>
              <div className="flex items-end md:col-span-2">
                <button
                  type="submit"
                  disabled={fcBusy}
                  className="w-full rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {fcBusy ? "Saving…" : "Register"}
                </button>
              </div>
              <label className="md:col-span-12">
                <span className="mb-1 block font-medium text-slate-700">Resolution Criteria (required)</span>
                <input
                  type="text"
                  required
                  value={fcCriteria}
                  onChange={(e) => setFcCriteria(e.target.value)}
                  placeholder="Exact falsifiable source/threshold used to resolve YES vs NO."
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </label>
            </form>
          </section>

          {/* Registered Forecasts Table */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Ledger Entries ({registry?.entries ?? 0} events · {registry?.forecasts.length ?? 0} forecasts)
              </h3>
              {registry?.head && (
                <span className="font-mono text-[11px] text-slate-500">
                  head: {registry.head.slice(0, 16)}…
                </span>
              )}
            </div>

            {!registry?.forecasts.length ? (
              <p className="mt-2 text-xs text-slate-500">
                No forecasts registered in the append-only ledger yet.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded border border-slate-200">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-3 py-2">ID / Question</th>
                      <th className="px-3 py-2">Target</th>
                      <th className="px-3 py-2">Prob (rev)</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {registry.forecasts.map((item) => (
                      <tr key={item.id} className="bg-white">
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{item.question}</div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {item.id} · {item.domain}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">
                          {item.target_date}
                          {item.is_due && item.status === "open" && (
                            <span className="ml-1.5 font-sans font-semibold text-amber-800">due</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-800">
                          {item.forecast_prob.toFixed(2)} ({item.revision_count})
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{item.status}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {item.status === "open" && !item.is_due && (
                            <button
                              type="button"
                              onClick={() => {
                                setAmendingId(item.id);
                                setAmendProb(String(item.forecast_prob));
                                setResolvingId(null);
                              }}
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Amend
                            </button>
                          )}
                          {item.status === "open" && item.is_due && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingId(item.id);
                                setAmendingId(null);
                              }}
                              className="rounded bg-amber-800 px-2 py-1 text-[11px] font-medium text-white hover:bg-amber-900"
                            >
                              Resolve
                            </button>
                          )}
                          {item.status !== "open" && <span className="text-[11px] text-slate-400">locked</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Verify & Evaluate controls */}
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-800">Verify Hash Chain</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={expectedHead}
                    onChange={(e) => setExpectedHead(e.target.value)}
                    placeholder="Optional expected SHA-256 head"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleVerifyRegistry()}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Verify
                  </button>
                </div>
                <ResultBox
                  ok={verifyRegResult.ok}
                  title={verifyRegResult.ok ? "Hash Chain Verified" : "Verification Failed"}
                  data={verifyRegResult.data}
                  error={verifyRegResult.error}
                />
              </div>

              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-800">Evaluate Registry Cohort</div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="date"
                    aria-label="Evaluation cutoff date"
                    value={evalCutoff}
                    onChange={(e) => setEvalCutoff(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                  />
                  <input
                    type="date"
                    aria-label="Evaluation as-of date"
                    value={evalAsOf}
                    onChange={(e) => setEvalAsOf(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleEvaluateRegistry()}
                    className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800"
                  >
                    Evaluate
                  </button>
                </div>
                <ResultBox
                  ok={evalResult.ok}
                  title={evalResult.ok ? "Evaluation Summary" : "Evaluation Error"}
                  data={evalResult.data}
                  error={evalResult.error}
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {section === "integrity" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Verify Manifest */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Verify Experiment Manifest</h3>
            <p className="mt-1 text-slate-600">
              Checks parameter, output, and evidence-trace SHA-256 fingerprints for an experiment in
              this workspace or an uploaded <span className="font-mono">experiment-manifest-v1</span> JSON.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                aria-label="Select experiment to verify"
                value={selectedExpId}
                onChange={(e) => setSelectedExpId(e.target.value)}
                className="min-w-[180px] flex-1 rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Choose experiment…</option>
                {experiments.map((exp) => (
                  <option key={exp.id} value={exp.id}>
                    {exp.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedExpId}
                onClick={() =>
                  void postJsonTool(
                    "/api/research-tools/verify-manifest",
                    { experiment_id: selectedExpId },
                    setManifestResult
                  )
                }
                className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                Verify Selected
              </button>
            </div>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <FileJson className="h-3.5 w-3.5" />
              Upload Manifest JSON
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const manifest = await readJsonFile(file);
                    await postJsonTool(
                      "/api/research-tools/verify-manifest",
                      { manifest },
                      setManifestResult
                    );
                  } catch {
                    setManifestResult({ ok: false, error: "Invalid JSON file." });
                  }
                }}
              />
            </label>
            <ResultBox
              ok={manifestResult.ok}
              title={manifestResult.ok ? "Manifest Verified" : "Manifest Issues"}
              data={manifestResult.data}
              error={manifestResult.error}
            />
          </section>

          {/* Audit Snapshot */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Audit Snapshot JSON</h3>
            <p className="mt-1 text-slate-600">
              Validates collection schemas, ID uniqueness, and cross-table references without
              mutating or migrating records.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void postJsonTool(
                    "/api/research-tools/audit-snapshot",
                    { source: "active_store" },
                    setSnapshotResult
                  )
                }
                className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800"
              >
                Audit Active Server Store
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
                <FileJson className="h-3.5 w-3.5" />
                Upload Snapshot JSON
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const snapshot = await readJsonFile(file);
                      await postJsonTool(
                        "/api/research-tools/audit-snapshot",
                        { snapshot },
                        setSnapshotResult
                      );
                    } catch {
                      setSnapshotResult({ ok: false, error: "Invalid JSON file." });
                    }
                  }}
                />
              </label>
            </div>
            <ResultBox
              ok={snapshotResult.ok}
              title={snapshotResult.ok ? "Snapshot Clean" : "Snapshot Issues"}
              data={snapshotResult.data}
              error={snapshotResult.error}
            />
          </section>

          {/* Verify Robustness Report */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Verify Robustness Report</h3>
            <p className="mt-1 text-slate-600">
              Replays an uploaded <span className="font-mono">oasios-robustness-v1</span> report
              deterministically and checks its SHA-256 fingerprint.
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <FileJson className="h-3.5 w-3.5" />
              Upload Robustness JSON
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const report = await readJsonFile(file);
                    await postJsonTool(
                      "/api/research-tools/verify-robustness",
                      { report },
                      setRobustnessResult
                    );
                  } catch {
                    setRobustnessResult({ ok: false, error: "Invalid JSON file." });
                  }
                }}
              />
            </label>
            <ResultBox
              ok={robustnessResult.ok}
              title={robustnessResult.ok ? "Robustness Reproduced" : "Verification Failed"}
              data={robustnessResult.data}
              error={robustnessResult.error}
            />
          </section>

          {/* Verify & Replay Research Package */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Verify &amp; Replay Research Package</h3>
            <p className="mt-1 text-slate-600">
              Verifies an <span className="font-mono">oasios-package-v1</span> bundle and replays
              its scenarios to summarize reproduction levels.
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <FileJson className="h-3.5 w-3.5" />
              Upload Package JSON
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const pkg = await readJsonFile(file);
                    await postJsonTool(
                      "/api/research-tools/verify-package",
                      { package: pkg },
                      setPackageResult
                    );
                  } catch {
                    setPackageResult({ ok: false, error: "Invalid JSON file." });
                  }
                }}
              />
            </label>
            <ResultBox
              ok={packageResult.ok}
              title={packageResult.ok ? "Package Verified & Replayed" : "Package Verification Failed"}
              data={packageResult.data}
              error={packageResult.error}
            />
          </section>
        </div>
      )}

      {section === "benchmarks" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Canonical Stress-Test Presets */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Canonical Controlled Presets</h3>
            <p className="mt-1 text-slate-600">
              Executes all canonical counterfactual presets deterministically and saves a fresh
              timestamped snapshot in <span className="font-mono">reports/</span> for PDF reports.
            </p>
            <button
              type="button"
              disabled={canonicalBusy}
              onClick={async () => {
                setCanonicalBusy(true);
                await postJsonTool("/api/research-tools/canonical-presets/run", {}, setCanonicalResult);
                setCanonicalBusy(false);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {canonicalBusy ? "Running presets…" : "Run Canonical Presets"}
            </button>
            <ResultBox
              ok={canonicalResult.ok}
              title={canonicalResult.ok ? "Canonical Presets Completed" : "Run Failed"}
              data={canonicalResult.data}
              error={canonicalResult.error}
            />
          </section>

          {/* Parameter Contribution Audit */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Parameter Contribution Audit</h3>
            <p className="mt-1 text-slate-600">
              Runs the deterministic parameter-contribution diagnostic suite across active model
              mechanisms.
            </p>
            <button
              type="button"
              disabled={paramBusy}
              onClick={async () => {
                setParamBusy(true);
                await postJsonTool("/api/research-tools/audit-parameters", {}, setParamResult);
                setParamBusy(false);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {paramBusy ? "Auditing…" : "Run Parameter Audit"}
            </button>
            <ResultBox
              ok={paramResult.ok}
              title={paramResult.ok ? "Parameter Audit Output" : "Audit Failed"}
              data={paramResult.data}
              error={paramResult.error}
            />
          </section>

          {/* Discovery Benchmark */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Discovery Benchmark Scoring</h3>
            <p className="mt-1 text-slate-600">
              Evaluates the bundled <span className="font-mono">discovery-challenge-v1.json</span>{" "}
              dataset or an uploaded file on the selected split.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                aria-label="Discovery benchmark split"
                value={discoverySplit}
                onChange={(e) => setDiscoverySplit(e.target.value as "development" | "heldout")}
                className="rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="development">development</option>
                <option value="heldout">heldout</option>
              </select>
              <button
                type="button"
                disabled={discoveryBusy}
                onClick={async () => {
                  setDiscoveryBusy(true);
                  await postJsonTool(
                    "/api/research-tools/discovery-benchmark",
                    { split: discoverySplit },
                    setDiscoveryResult
                  );
                  setDiscoveryBusy(false);
                }}
                className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {discoveryBusy ? "Scoring…" : "Run Bundled Benchmark"}
              </button>
            </div>
            <ResultBox
              ok={discoveryResult.ok}
              title={discoveryResult.ok ? "Discovery Benchmark Result" : "Benchmark Failed"}
              data={discoveryResult.data}
              error={discoveryResult.error}
            />
          </section>

          {/* Classifier Benchmark Audit */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">External Classifier Benchmark Audit</h3>
            <p className="mt-1 text-slate-600">
              Uploads a labelled multi-label dataset JSON to audit readiness, coverage, and class
              balance.
            </p>
            <label className="mt-2 flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={benchHeldout}
                onChange={(e) => setBenchHeldout(e.target.checked)}
              />
              Include held-out split
            </label>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <FileJson className="h-3.5 w-3.5" />
              Upload Dataset JSON
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const dataset = await readJsonFile(file);
                    await postJsonTool(
                      "/api/research-tools/audit-benchmark",
                      { dataset, include_heldout: benchHeldout },
                      setBenchResult
                    );
                  } catch {
                    setBenchResult({ ok: false, error: "Invalid JSON file." });
                  }
                }}
              />
            </label>
            <ResultBox
              ok={benchResult.ok}
              title={benchResult.ok ? "Benchmark Audit Result" : "Audit Failed"}
              data={benchResult.data}
              error={benchResult.error}
            />
          </section>
        </div>
      )}
    </div>
  );
}

export default ResearchToolsPanel;
