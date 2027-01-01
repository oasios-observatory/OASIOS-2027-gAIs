import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileBarChart2,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Waypoints,
} from "lucide-react";
import { useElapsedTimer, formatElapsedSeconds } from "../hooks/useElapsedTimer";
import { go, routeHref } from "../utils/workflow";
import {
  EmbeddingMarginChart,
  ForecastAccuracyChart,
  HypothesisFunnelChart,
  PipelineReadinessRail,
  ScenarioDeltaChart,
  SnapshotVolumeChart,
  TrendSeriesChart,
} from "./dvl/DvlCharts";
import { DvlGuideWizard } from "./dvl/DvlGuideWizard";
import { buildMilestoneGuide } from "./dvl/dvlGuides";
import { DvlReportView } from "./dvl/DvlReportView";
import {
  fmtNum,
  fmtPct,
  isOllamaModelInstalled,
  type D1Response,
  type D2Response,
  type D3Response,
  type D4Response,
  type D5Response,
  type DvlMilestoneTab,
  type DvlStatusResponse,
  type ExecutionMetricsResponse,
  type MandateStatusResponse,
  type OpportunitiesResponse,
  type StudiesResponse,
  type InvestigationsResponse,
  type ExceptionsResponse,
  type SnapshotSummary,
} from "./dvl/dvlTypes";

export type { DvlMilestoneTab };

const VALID_TABS: DvlMilestoneTab[] = [
  "wizard",
  "D0",
  "D1",
  "D2",
  "D3",
  "D4",
  "D5",
  "reports",
  "gates",
];

const TAB_META: Array<{ id: DvlMilestoneTab; label: string }> = [
  { id: "wizard", label: "Guide & Wizard" },
  { id: "D0", label: "D0 · Weekly Data" },
  { id: "D1", label: "D1 · Forecasts" },
  { id: "D2", label: "D2 · Topics" },
  { id: "D3", label: "D3 · Hypotheses" },
  { id: "D4", label: "D4 · Trends" },
  { id: "D5", label: "D5 · Scenarios" },
  { id: "reports", label: "Reports" },
  { id: "gates", label: "Open Gates" },
];

function stateTextColor(status: string): string {
  if (
    status === "ready" ||
    status === "validated" ||
    status === "complete" ||
    status === "ok" ||
    status === "approved" ||
    status === "resolved"
  ) {
    return "text-emerald-800";
  }
  if (
    status === "pending" ||
    status === "unvalidated_what_if" ||
    status === "proposed" ||
    status === "candidate" ||
    status === "edited"
  ) {
    return "text-amber-800";
  }
  if (status === "blocked" || status === "auto_rejected" || status === "rejected" || status === "incomplete") {
    return "text-rose-800";
  }
  return "text-slate-600";
}

function gatePanelClass(status: string): string {
  if (status === "validated" || status === "ready" || status === "ok") {
    return "border-emerald-200 bg-emerald-50/70 text-emerald-900";
  }
  if (status === "unvalidated_what_if" || status === "pending") {
    return "border-amber-200 bg-amber-50/70 text-amber-900";
  }
  return "border-slate-200 bg-slate-50 text-slate-800";
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; error_code?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export function DvlWorkbenchPanel({ initialMilestone }: { initialMilestone?: string | null }) {
  const normalizeTab = (val: string | null | undefined): DvlMilestoneTab => {
    if (!val) return "wizard";
    const found = VALID_TABS.find((t) => t.toLowerCase() === val.toLowerCase());
    return found ?? "wizard";
  };

  const [tab, setTab] = useState<DvlMilestoneTab>(() => normalizeTab(initialMilestone));
  const [status, setStatus] = useState<DvlStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const busyElapsedSec = useElapsedTimer(
    busy === "d2-smoke" || busy === "d2-propose" || busy === "d3-gen" || busy === "d5-gen",
    busy
  );

  // Per-tab data
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [freezeWeek, setFreezeWeek] = useState("");
  const [dryRunResult, setDryRunResult] = useState<Record<string, unknown> | null>(null);

  const [d1, setD1] = useState<D1Response | null>(null);
  const [d1TargetWeek, setD1TargetWeek] = useState("");
  const [d1Categories, setD1Categories] = useState("agents, safety");

  const [d2, setD2] = useState<D2Response | null>(null);
  const [d2Model, setD2Model] = useState("bge-m3");
  const [d2Week, setD2Week] = useState("");
  const [d2Reviewer, setD2Reviewer] = useState("researcher");
  const [d2Reason, setD2Reason] = useState("");

  const [d3, setD3] = useState<D3Response | null>(null);
  const [d3TriggerWeek, setD3TriggerWeek] = useState("");
  const [d3TargetWeek, setD3TargetWeek] = useState("");
  const [d3Reviewer, setD3Reviewer] = useState("researcher");
  const [d3Reason, setD3Reason] = useState("");
  const [editingHypId, setEditingHypId] = useState<string | null>(null);
  const [editStatement, setEditStatement] = useState("");
  const [editReason, setEditReason] = useState("");

  const [d4, setD4] = useState<D4Response | null>(null);
  const [d4Metric, setD4Metric] = useState("eligible_event_count");
  const [d4Advanced, setD4Advanced] = useState(false);

  const [d5, setD5] = useState<D5Response | null>(null);
  const [d5Preset, setD5Preset] = useState("");
  const [d5Seed, setD5Seed] = useState("42");
  const [d5Ontology, setD5Ontology] = useState<"1.0" | "2.0">("2.0");
  const [d5WhatIf, setD5WhatIf] = useState(false);

  const [bmDatasetJson, setBmDatasetJson] = useState<string>("");
  const [bmFileName, setBmFileName] = useState<string>("");
  const [bmBy, setBmBy] = useState("");
  const [bmNotes, setBmNotes] = useState("");
  const [execMetrics, setExecMetrics] = useState<ExecutionMetricsResponse | null>(null);
  const [mandateStatus, setMandateStatus] = useState<MandateStatusResponse | null>(null);
  const [opportunitiesData, setOpportunitiesData] = useState<OpportunitiesResponse | null>(null);
  const [studiesData, setStudiesData] = useState<StudiesResponse | null>(null);
  const [expandedStudyId, setExpandedStudyId] = useState<string | null>(null);
  const [investigationsData, setInvestigationsData] = useState<InvestigationsResponse | null>(null);
  const [exceptionsData, setExceptionsData] = useState<ExceptionsResponse | null>(null);

  useEffect(() => {
    if (initialMilestone) setTab(normalizeTab(initialMilestone));
  }, [initialMilestone]);

  const loadStatus = useCallback(async () => {
    const data = await apiJson<DvlStatusResponse>("/api/dvl/status");
    setStatus(data);
    setFreezeWeek((cur) => cur || data.current_iso_week);
    setD1TargetWeek((cur) => cur || data.current_iso_week);
    setD2Week((cur) => cur || data.d0.latest_week || data.current_iso_week);
    setD3TriggerWeek((cur) => cur || data.d0.latest_week || data.current_iso_week);
    setD3TargetWeek((cur) => cur || data.current_iso_week);
    setD5Preset((cur) => cur || data.d5.baseline_presets[0]?.id || "");
    if (data.d5.benchmark_summary) {
      setBmBy(data.d5.benchmark_summary.recorded_by ?? "");
      setBmNotes(data.d5.benchmark_summary.notes ?? "");
    }
  }, []);

  const loadTabData = useCallback(async (activeTab: DvlMilestoneTab) => {
    if (activeTab === "reports") {
      const [snaps, d1Res, d2Res, d3Res, d4Res, d5Res] = await Promise.all([
        apiJson<{ snapshots: SnapshotSummary[] }>("/api/dvl/d0/snapshots"),
        apiJson<D1Response>("/api/dvl/d1/forecasts"),
        apiJson<D2Response>("/api/dvl/d2/topics"),
        apiJson<D3Response>("/api/dvl/d3/hypotheses"),
        apiJson<D4Response>("/api/dvl/d4/latest"),
        apiJson<D5Response>("/api/dvl/d5/latest"),
      ]);
      setSnapshots(snaps.snapshots);
      setD1(d1Res);
      setD2(d2Res);
      setD3(d3Res);
      setD4(d4Res);
      setD5(d5Res);
      return;
    }
    if (activeTab === "D0") {
      const res = await apiJson<{ snapshots: SnapshotSummary[] }>("/api/dvl/d0/snapshots");
      setSnapshots(res.snapshots);
    } else if (activeTab === "D1") {
      setD1(await apiJson<D1Response>("/api/dvl/d1/forecasts"));
    } else if (activeTab === "D2") {
      setD2(await apiJson<D2Response>("/api/dvl/d2/topics"));
    } else if (activeTab === "D3") {
      setD3(await apiJson<D3Response>("/api/dvl/d3/hypotheses"));
    } else if (activeTab === "D4") {
      setD4(await apiJson<D4Response>("/api/dvl/d4/latest"));
    } else if (activeTab === "D5") {
      setD5(await apiJson<D5Response>("/api/dvl/d5/latest"));
    } else if (activeTab === "gates") {
      const [d5Res, metricsRes, mandateRes, oppRes, studyRes, invRes, excRes] = await Promise.all([
        apiJson<D5Response>("/api/dvl/d5/latest"),
        apiJson<ExecutionMetricsResponse>("/api/dvl/execution-metrics"),
        apiJson<MandateStatusResponse>("/api/dvl/mandate"),
        apiJson<OpportunitiesResponse>("/api/dvl/opportunities"),
        apiJson<StudiesResponse>("/api/dvl/studies"),
        apiJson<InvestigationsResponse>("/api/dvl/investigations"),
        apiJson<ExceptionsResponse>("/api/dvl/exceptions"),
      ]);
      setD5(d5Res);
      setExecMetrics(metricsRes);
      setMandateStatus(mandateRes);
      setOpportunitiesData(oppRes);
      setStudiesData(studyRes);
      setInvestigationsData(invRes);
      setExceptionsData(excRes);
    }
  }, []);

  const refresh = useCallback(
    async (activeTab = tab) => {
      setLoading(true);
      try {
        await Promise.all([loadStatus(), loadTabData(activeTab)]);
      } catch (err) {
        setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to load DVL state." });
      } finally {
        setLoading(false);
      }
    },
    [loadStatus, loadTabData, tab],
  );

  useEffect(() => {
    void refresh(tab);
  }, [tab, refresh]);

  const runAction = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setNotice(null);
    try {
      const message = await fn();
      await Promise.all([loadStatus(), loadTabData(tab)]);
      setNotice({ kind: "ok", text: message });
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : `${label} failed.` });
    } finally {
      setBusy(null);
    }
  };

  const selectTab = (next: DvlMilestoneTab) => {
    setTab(next);
    setNotice(null);
    go("dvl-lab", `milestone=${next}`);
  };

  const activeGuide = useMemo(
    () =>
      buildMilestoneGuide(tab, {
        status,
        snapshots,
        d1,
        d2,
        d2Model,
        d3,
        d4,
        d5,
      }),
    [tab, status, snapshots, d1, d2, d2Model, d3, d4, d5],
  );

  const d2InstalledModels = d2?.ollama?.models ?? status?.d2.ollama?.models ?? [];
  const d2ModelInstalled = Boolean(
    d2?.ollama?.reachable && isOllamaModelInstalled(d2InstalledModels, d2Model),
  );

  const d4CategoryOptions = useMemo(() => {
    const cats = new Set<string>();
    for (const point of d4?.series ?? []) {
      for (const k of Object.keys(point.by_category ?? {})) {
        cats.add(`category:${k}`);
      }
    }
    return ["eligible_event_count", ...[...cats].sort()];
  }, [d4]);

  return (
    <div className="space-y-5">
      {/* Header Summary + Pipeline Readiness Rail */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[#102a43]">
              DVL Pipeline &amp; Validation Gates
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Guided workflows, visual diagnostics, and audit reports across weekly snapshots, forecasts, topic clusters, hypotheses, trend fits, and gated scenarios.
            </p>
            {status && (
              <p className="mt-1.5 font-mono text-xs tabular-nums text-slate-500">
                Week {status.current_iso_week} · {status.panel.core_sources} core sources · {status.d0.complete_snapshots} complete snapshots · {status.d1.v2_total} v2 forecasts · {status.d3.total_hypotheses} hypotheses · {status.open_gates.filter((g) => g.status !== "ready").length} open gate(s)
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => selectTab("reports")}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileBarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
              View Reports
            </button>
            <button
              type="button"
              onClick={() => void refresh(tab)}
              disabled={loading || busy !== null}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        <PipelineReadinessRail status={status} activeTab={tab} onSelectTab={selectTab} />

        {/* Single-line Tab Rail */}
        <div
          role="tablist"
          aria-label="DVL Milestones"
          className="flex gap-1 overflow-x-auto border-b border-slate-200"
        >
          {TAB_META.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => selectTab(item.id)}
                className={
                  "shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer " +
                  (active
                    ? "border-teal-700 text-teal-900"
                    : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900")
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          className={
            "flex items-start gap-2 rounded-lg border px-4 py-3 text-xs " +
            (notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900")
          }
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Guide & Wizard Overview */}
      {tab === "wizard" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded compact={false} />
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
              <BookOpen className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Key Safeguards &amp; Where Reports Live
            </h3>
            <div className="mt-3 grid gap-4 md:grid-cols-3 text-xs text-slate-700">
              <div>
                <div className="font-semibold text-slate-900">No hindsight leakage</div>
                <p className="mt-1 leading-relaxed text-slate-600">
                  D0 snapshots freeze each ISO week after a 24-hour grace window. D1 forecasts and D3 hypotheses must be created before the target week opens.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-900">No fake embeddings or benchmarks</div>
                <p className="mt-1 leading-relaxed text-slate-600">
                  D2 requires a real local Ollama embedding model (<span className="font-mono">bge-m3</span>) passing cosine margin &ge;0.25. D5 stays locked until D4 has 12+ comparable weeks and a human benchmark is recorded.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-900">Shareable audit reports</div>
                <p className="mt-1 leading-relaxed text-slate-600">
                  Open the <strong>Reports</strong> tab to inspect all milestone summaries side by side and download Markdown or JSON exports or print the report.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* D0: Weekly Data */}
      {tab === "D0" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={snapshots.length === 0} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                  <Layers className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  D0 · Stable Weekly Data Snapshots
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Grace window: {status?.panel.grace_hours ?? 24}h after Sunday close (Tuesday 00:00Z). Requires 100% of core sources ok before cutoff for complete status.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="d0-iso-week" className="text-xs font-medium text-slate-700">
                  ISO Week
                </label>
                <input
                  id="d0-iso-week"
                  value={freezeWeek}
                  onChange={(e) => setFreezeWeek(e.target.value)}
                  placeholder="2026-W53"
                  className="w-28 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("freeze", async () => {
                      const res = await apiJson<{ snapshot: SnapshotSummary; saved_to: string }>(
                        "/api/dvl/d0/freeze-week",
                        { method: "POST", body: JSON.stringify({ iso_week: freezeWeek }) },
                      );
                      return `Frozen ${res.snapshot.iso_week} (${res.snapshot.completeness}, ${res.snapshot.eligible_event_count} events) → ${res.saved_to}`;
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {busy === "freeze" ? "Freezing…" : "Freeze Week"}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("dry-run", async () => {
                      const res = await apiJson<{ digest: { totals: Record<string, number> } }>(
                        "/api/dvl/d0/dry-run-sync",
                        { method: "POST", body: JSON.stringify({ limit_per_feed: 3 }) },
                      );
                      setDryRunResult(res.digest.totals);
                      return `Dry-run checked ${res.digest.totals.feeds_attempted} feeds (${res.digest.totals.feeds_succeeded} ok, ${res.digest.totals.new_signals_ingested} new signals previewed; store unchanged).`;
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busy === "dry-run" ? "Checking…" : "Dry-Run Sync"}
                </button>
              </div>
            </div>

            {dryRunResult && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs tabular-nums text-slate-700">
                Dry-run preview: {String(dryRunResult.feeds_succeeded ?? 0)}/{String(dryRunResult.feeds_attempted ?? 0)} feeds ok · {String(dryRunResult.feeds_failed ?? 0)} failed · {String(dryRunResult.new_signals_ingested ?? 0)} candidate new signals · {String(dryRunResult.duplicates_dropped_vs_existing ?? 0)} duplicates skipped
              </div>
            )}

            <SnapshotVolumeChart snapshots={snapshots} />

            {snapshots.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
                No weekly snapshots frozen yet. Click <strong>Freeze Week</strong> to capture the first immutable snapshot under <span className="font-mono">data/dvl/snapshots/</span>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Week</th>
                      <th className="py-2 pr-3 font-medium">Completeness</th>
                      <th className="py-2 pr-3 font-medium text-right">Core Feeds</th>
                      <th className="py-2 pr-3 font-medium text-right">Events (raw)</th>
                      <th className="py-2 pr-3 font-medium text-right">Late</th>
                      <th className="py-2 pr-3 font-medium">Integrity</th>
                      <th className="py-2 font-medium">Missing Sources</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {snapshots.map((s) => (
                      <tr key={s.iso_week}>
                        <td className="py-2.5 pr-3 font-mono font-medium text-slate-900">{s.iso_week}</td>
                        <td className={`py-2.5 pr-3 font-medium ${stateTextColor(s.completeness)}`}>{s.completeness}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{s.core_sources_succeeded}/{s.core_sources_total}</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{s.eligible_event_count} ({s.raw_eligible_signal_count})</td>
                        <td className="py-2.5 pr-3 text-right font-mono">{s.late_arrivals_count}</td>
                        <td className="py-2.5 pr-3 font-mono">{s.hash_valid ? "SHA valid" : "mismatch"}</td>
                        <td className="py-2.5 text-slate-600">{s.missing_sources.length > 0 ? s.missing_sources.join(", ") : "None"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* D1: Numerical Forecasts */}
      {tab === "D1" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={!d1 || d1.forecasts.length === 0} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#102a43]">
                  D1 · Numerical Forecasts (v2 Ledger)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Pre-window registration, automated target-week resolution, and baseline-compared scoring. Manual v1 ledger ({d1?.v1_manual_count ?? 0} entries) lives in{" "}
                  <a href={routeHref("research-tools")} className="font-medium text-teal-800 underline">
                    Research Tools
                  </a>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="d1-week" className="text-xs font-medium text-slate-700">Target Week</label>
                <input
                  id="d1-week"
                  value={d1TargetWeek}
                  onChange={(e) => setD1TargetWeek(e.target.value)}
                  className="w-28 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
                <label htmlFor="d1-cats" className="text-xs font-medium text-slate-700">Categories</label>
                <input
                  id="d1-cats"
                  value={d1Categories}
                  onChange={(e) => setD1Categories(e.target.value)}
                  className="w-36 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d1-reg", async () => {
                      const categories = d1Categories.split(",").map((c) => c.trim()).filter(Boolean);
                      const res = await apiJson<{ registered_count: number; skipped: Array<{ reason: string }> }>(
                        "/api/dvl/d1/register",
                        { method: "POST", body: JSON.stringify({ target_week: d1TargetWeek, categories }) },
                      );
                      return `Registered ${res.registered_count} forecast(s) for ${d1TargetWeek} (${res.skipped.length} skipped).`;
                    })
                  }
                  className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  Register
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d1-res", async () => {
                      const res = await apiJson<{ resolved_count: number; completeness: string }>(
                        "/api/dvl/d1/resolve",
                        { method: "POST", body: JSON.stringify({ target_week: d1TargetWeek }) },
                      );
                      return `Resolved ${res.resolved_count} forecast(s) from ${d1TargetWeek} (${res.completeness}).`;
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Resolve
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d1-score", async () => {
                      const res = await apiJson<{ total_scored: number; calibration_status: string }>(
                        "/api/dvl/d1/score",
                        { method: "POST" },
                      );
                      return `Scored ${res.total_scored} resolved forecast(s) (${res.calibration_status}).`;
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Score
                </button>
              </div>
            </div>

            {d1 && <ForecastAccuracyChart forecasts={d1.forecasts} score={d1.score} />}

            {!d1 || d1.forecasts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
                No automated v2 forecasts registered yet. Freeze at least one complete D0 snapshot first, then click <strong>Register</strong> for an upcoming ISO week.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">ID</th>
                      <th className="py-2 pr-3 font-medium">Domain</th>
                      <th className="py-2 pr-3 font-medium">Model</th>
                      <th className="py-2 pr-3 font-medium text-right">Point</th>
                      <th className="py-2 pr-3 font-medium text-right">Interval</th>
                      <th className="py-2 pr-3 font-medium">Target</th>
                      <th className="py-2 font-medium">Resolution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {d1.forecasts.map((f) => (
                      <tr key={f.id}>
                        <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">{f.id}</td>
                        <td className="py-2 pr-3 font-mono text-[11px]">{f.domain}</td>
                        <td className="py-2 pr-3">{f.model_name}</td>
                        <td className="py-2 pr-3 text-right font-mono">{fmtNum(f.point_estimate)}</td>
                        <td className="py-2 pr-3 text-right font-mono">[{fmtNum(f.lower)}, {fmtNum(f.upper)}]</td>
                        <td className="py-2 pr-3 font-mono">{f.target_date}</td>
                        <td className="py-2 font-mono">
                          {f.resolution ? `${f.resolution.status} (${fmtNum(f.resolution.observed_value)})` : "open"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* D2: Topic Pool */}
      {tab === "D2" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={!d2?.smoke_latest?.pass} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                  <Waypoints className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  D2 · Topic Pool from Weak Signals
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Requires verified local Ollama embeddings (<span className="font-mono">{d2Model}</span>) before proposing candidate clusters. Zero placeholder vectors are generated when offline.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="d2-model" className="text-xs font-medium text-slate-700">Model</label>
                <input
                  id="d2-model"
                  value={d2Model}
                  onChange={(e) => setD2Model(e.target.value)}
                  className="w-28 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d2-smoke", async () => {
                      const res = await apiJson<{ pass: boolean; margin: number; min_margin: number; model: string }>(
                        "/api/dvl/d2/check-embeddings",
                        { method: "POST", body: JSON.stringify({ model: d2Model }) },
                      );
                      return `Smoke benchmark ${res.pass ? "PASSED" : "FAILED"} for ${res.model} (margin ${res.margin} vs min ${res.min_margin}).`;
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busy === "d2-smoke" ? `Checking (${formatElapsedSeconds(busyElapsedSec)})…` : "Check Embeddings"}
                </button>
                <input
                  aria-label="Topic proposal ISO week"
                  value={d2Week}
                  onChange={(e) => setD2Week(e.target.value)}
                  className="w-28 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d2-propose", async () => {
                      const res = await apiJson<{ proposed_count: number; rejected_cluster_count: number }>(
                        "/api/dvl/d2/propose",
                        { method: "POST", body: JSON.stringify({ iso_week: d2Week, model: d2Model }) },
                      );
                      return `Proposed ${res.proposed_count} candidate topic(s) for ${d2Week} (${res.rejected_cluster_count} filtered out).`;
                    })
                  }
                  className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  {busy === "d2-propose" ? `Proposing (${formatElapsedSeconds(busyElapsedSec)})…` : "Propose Topics"}
                </button>
              </div>
            </div>

            {/* Live Ollama & Installed Model Check */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-medium text-slate-800">
                  Ollama: {d2?.ollama?.reachable ? `Reachable (${d2.ollama.host})` : `Unavailable (${d2?.ollama?.error ?? "not checked"})`}
                </div>
                {d2?.ollama?.reachable && (
                  <span className={`font-mono text-[11px] font-medium ${d2ModelInstalled ? "text-emerald-800" : "text-amber-900"}`}>
                    {d2ModelInstalled ? `"${d2Model}" installed` : `"${d2Model}" missing — run: ollama pull ${d2Model}`}
                  </span>
                )}
              </div>
              {d2InstalledModels.length > 0 && (
                <div className="text-[11px] text-slate-600">
                  Installed models:{" "}
                  <span className="font-mono text-slate-800">{d2InstalledModels.join(", ")}</span>
                </div>
              )}
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                Batched embedding requests (deduplicated, keep_alive 10m, 120s/batch smoke · 180s/batch propose)
                {(busy === "d2-smoke" || busy === "d2-propose") &&
                  ` · running ${formatElapsedSeconds(busyElapsedSec)} (first run may spend 15–40s loading ${d2Model})`}
              </div>
            </div>

            <EmbeddingMarginChart smoke={d2?.smoke_latest ?? null} d2={d2} />

            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="d2-rev" className="block text-[11px] font-medium text-slate-600">Reviewer ID</label>
                <input id="d2-rev" value={d2Reviewer} onChange={(e) => setD2Reviewer(e.target.value)} className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label htmlFor="d2-reason" className="block text-[11px] font-medium text-slate-600">Decision Reason (required for approve/reject)</label>
                <input id="d2-reason" value={d2Reason} onChange={(e) => setD2Reason(e.target.value)} placeholder="Independent domains verified" className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            {!d2 || d2.topics.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
                Topic pool ledger is empty. Pass the local Ollama embedding check, then propose topics from a frozen D0 weekly snapshot.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {d2.topics.map((t) => (
                  <div key={t.topic_id} className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-semibold text-slate-900">{t.name}</span>
                        <span className={`font-mono text-[11px] font-medium ${stateTextColor(t.status)}`}>{t.status}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {t.iso_week} · {t.distinct_independent_root_domains} domains · {t.member_event_ids.length} events · {t.match_count} matches
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{t.description}</p>
                    </div>
                    {t.status === "proposed" && (
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(`approve-${t.topic_id}`, async () => {
                              await apiJson("/api/dvl/d2/review", {
                                method: "POST",
                                body: JSON.stringify({
                                  topic_id: t.topic_id,
                                  decision: "approve",
                                  reason: d2Reason || "Approved via DVL workbench",
                                  reviewed_by: d2Reviewer || "researcher",
                                }),
                              });
                              return `Approved topic ${t.topic_id}.`;
                            })
                          }
                          className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(`reject-${t.topic_id}`, async () => {
                              await apiJson("/api/dvl/d2/review", {
                                method: "POST",
                                body: JSON.stringify({
                                  topic_id: t.topic_id,
                                  decision: "reject",
                                  reason: d2Reason || "Rejected via DVL workbench",
                                  reviewed_by: d2Reviewer || "researcher",
                                }),
                              });
                              return `Rejected topic ${t.topic_id} (retained in ledger).`;
                            })
                          }
                          className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 font-medium text-rose-800 hover:bg-rose-100"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* D3: Hypotheses */}
      {tab === "D3" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={!d3 || d3.hypotheses.length === 0} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                  <GitBranch className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  D3 · Weekly Hypotheses &amp; Pre-Window Approval
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Immutable append-only ledger. Edits create linked child versions without mutating originals; unapproved candidates expire when the target week opens.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="d3-trig" className="text-xs font-medium text-slate-700">Trigger</label>
                <input id="d3-trig" value={d3TriggerWeek} onChange={(e) => setD3TriggerWeek(e.target.value)} className="w-24 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                <label htmlFor="d3-targ" className="text-xs font-medium text-slate-700">Target</label>
                <input id="d3-targ" value={d3TargetWeek} onChange={(e) => setD3TargetWeek(e.target.value)} className="w-24 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d3-gen", async () => {
                      const res = await apiJson<{ candidates: unknown[]; auto_rejected: unknown[] }>(
                        "/api/dvl/d3/generate",
                        {
                          method: "POST",
                          body: JSON.stringify({ trigger_week: d3TriggerWeek, target_week: d3TargetWeek }),
                        },
                      );
                      return `Generated ${res.candidates.length} candidate(s) and ${res.auto_rejected.length} auto-rejected record(s).`;
                    })
                  }
                  className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  {busy === "d3-gen" ? `Generating (${formatElapsedSeconds(busyElapsedSec)})…` : "Generate"}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d3-exp", async () => {
                      const res = await apiJson<{ expired_ids: string[] }>("/api/dvl/d3/expire", { method: "POST" });
                      return `Expiry sweep marked ${res.expired_ids.length} overdue candidate(s) expired.`;
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Expire Overdue
                </button>
              </div>
            </div>

            {d3 && <HypothesisFunnelChart report={d3.trial_report} />}

            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="d3-rev" className="block text-[11px] font-medium text-slate-600">Reviewer ID</label>
                <input id="d3-rev" value={d3Reviewer} onChange={(e) => setD3Reviewer(e.target.value)} className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label htmlFor="d3-reason" className="block text-[11px] font-medium text-slate-600">Reason (required for reject / dispute)</label>
                <input id="d3-reason" value={d3Reason} onChange={(e) => setD3Reason(e.target.value)} placeholder="Clear falsifiable threshold" className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            {!d3 || d3.hypotheses.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
                No hypotheses in ledger yet. Freeze a complete D0 trigger snapshot, then click <strong>Generate</strong>.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {d3.hypotheses.map((h) => (
                  <div key={h.hypothesis_id} className="space-y-2 p-3.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className={`font-mono text-[11px] font-semibold ${stateTextColor(h.status)}`}>{h.status}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {h.target_window.iso_week} · {h.source_kind} · {h.metric} {h.comparator} {JSON.stringify(h.threshold)}
                          </span>
                          {h.parent_hypothesis_id && (
                            <span className="font-mono text-[10.5px] text-slate-500">child of {h.parent_hypothesis_id}</span>
                          )}
                        </div>
                        <p className="mt-1 font-medium text-slate-900">{h.statement}</p>
                        {h.auto_reject_reasons.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-rose-700">Auto-reject: {h.auto_reject_reasons.join(", ")}</p>
                        )}
                        {h.resolution && (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                            Outcome: {h.resolution.outcome} (obs={fmtNum(h.resolution.observed_value)}){h.disputed ? " · DISPUTED" : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-1.5">
                        {(h.status === "candidate" || h.status === "edited") && (
                          <>
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => {
                                setEditingHypId(h.hypothesis_id);
                                setEditStatement(h.statement);
                                setEditReason("");
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(`d3-app-${h.hypothesis_id}`, async () => {
                                  await apiJson("/api/dvl/d3/approve", {
                                    method: "POST",
                                    body: JSON.stringify({
                                      hypothesis_id: h.hypothesis_id,
                                      approved_by: d3Reviewer || "researcher",
                                      reason: d3Reason || undefined,
                                    }),
                                  });
                                  return `Approved ${h.hypothesis_id}.`;
                                })
                              }
                              className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(`d3-rej-${h.hypothesis_id}`, async () => {
                                  await apiJson("/api/dvl/d3/reject", {
                                    method: "POST",
                                    body: JSON.stringify({
                                      hypothesis_id: h.hypothesis_id,
                                      rejected_by: d3Reviewer || "researcher",
                                      reason: d3Reason || "Rejected during review",
                                    }),
                                  });
                                  return `Rejected ${h.hypothesis_id}.`;
                                })
                              }
                              className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 font-medium text-rose-800 hover:bg-rose-100"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {h.status === "approved" && h.evidence_source === "internal_snapshot" && (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() =>
                              void runAction(`d3-res-${h.hypothesis_id}`, async () => {
                                await apiJson("/api/dvl/d3/resolve", {
                                  method: "POST",
                                  body: JSON.stringify({
                                    hypothesis_id: h.hypothesis_id,
                                    target_week: h.target_window.iso_week,
                                  }),
                                });
                                return `Resolved ${h.hypothesis_id} from snapshot ${h.target_window.iso_week}.`;
                              })
                            }
                            className="rounded border border-teal-300 bg-teal-50 px-2.5 py-1 font-medium text-teal-900 hover:bg-teal-100"
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    </div>
                    {editingHypId === h.hypothesis_id && (
                      <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                        <input
                          aria-label="Revised hypothesis statement"
                          value={editStatement}
                          onChange={(e) => setEditStatement(e.target.value)}
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <input
                            aria-label="Edit reason"
                            value={editReason}
                            onChange={(e) => setEditReason(e.target.value)}
                            placeholder="Why create this child revision?"
                            className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() =>
                              void runAction("d3-edit", async () => {
                                const child = await apiJson<{ hypothesis_id: string }>("/api/dvl/d3/edit", {
                                  method: "POST",
                                  body: JSON.stringify({
                                    parent_hypothesis_id: h.hypothesis_id,
                                    edited_by: d3Reviewer || "researcher",
                                    edit_reason: editReason || "Refined wording",
                                    patch: { statement: editStatement },
                                  }),
                                });
                                setEditingHypId(null);
                                return `Created child version ${child.hypothesis_id} (original preserved).`;
                              })
                            }
                            className="rounded bg-[#102a43] px-3 py-1 text-xs font-medium text-white"
                          >
                            Save Child Revision
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingHypId(null)}
                            className="rounded border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* D4: Trend Analysis */}
      {tab === "D4" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={!d4?.report} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                  <TrendingUp className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  D4 · Constrained Trend Analysis
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Requires {d4?.min_comparable_weeks ?? 12}+ comparable complete weekly snapshots ({d4?.min_advanced_weeks ?? 16}+ for acceleration and changepoints). Measures observed signal activity only.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="d4-metric" className="text-xs font-medium text-slate-700">Metric</label>
                <select
                  id="d4-metric"
                  value={d4Metric}
                  onChange={(e) => setD4Metric(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                >
                  {d4CategoryOptions.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input type="checkbox" checked={d4Advanced} onChange={(e) => setD4Advanced(e.target.checked)} />
                  Advanced (16+ wks)
                </label>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d4-run", async () => {
                      const res = await apiJson<{ report: { status: string; comparable_weeks: number; required_weeks: number } }>(
                        "/api/dvl/d4/analyze",
                        { method: "POST", body: JSON.stringify({ metric: d4Metric, include_advanced: d4Advanced }) },
                      );
                      return `Saved trends-latest.json: status=${res.report.status} (${res.report.comparable_weeks}/${res.report.required_weeks} comparable weeks).`;
                    })
                  }
                  className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  Analyze
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("d4-verify", async () => {
                      const res = await apiJson<{ valid: boolean; status: string }>("/api/dvl/d4/verify", {
                        method: "POST",
                      });
                      return `Trend report SHA-256 verification: ${res.valid ? "VALID" : "MISMATCH"} (status=${res.status}).`;
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Verify Hash
                </button>
              </div>
            </div>

            {d4 && <TrendSeriesChart d4={d4} metric={d4Metric} />}

            {d4?.report ? (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className={`font-mono font-semibold ${stateTextColor(d4.report.status)}`}>
                    {d4.report.status}
                  </span>
                  <span className="font-mono text-slate-700">
                    metric={d4.report.metric} · {d4.report.comparable_weeks}/{d4.report.required_weeks} weeks · hash={d4.hash_valid ? "valid" : "mismatch"}
                  </span>
                </div>
                {d4.report.reason && <p className="text-slate-700">{d4.report.reason}</p>}
                {d4.report.velocity && (
                  <p className="font-mono text-slate-800">
                    Slope: {fmtNum(d4.report.velocity.slope_per_bucket, 4)} / week · Direction: {d4.report.velocity.direction}
                    {d4.report.change ? ` · 4w Δ: ${fmtNum(d4.report.change.absolute_change, 2)} (${fmtNum(d4.report.change.relative_change_pct, 1)}%)` : ""}
                  </p>
                )}
                {d4.report.sensitivity && (
                  <p className="text-slate-600">
                    Leave-one-source-out sensitivity:{" "}
                    {d4.report.sensitivity.single_source_sensitive
                      ? `Triggered (${d4.report.sensitivity.sensitive_sources.join(", ")})`
                      : "Stable across sources"}
                  </p>
                )}
                <p className="text-[11px] text-slate-500">{d4.report.interpretation_warning}</p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-600">
                No saved D4 trend report yet. Click <strong>Analyze</strong> to run constrained trend analysis against your frozen D0 snapshots.
              </div>
            )}
          </section>
        </div>
      )}

      {/* D5: trend_based Scenarios */}
      {tab === "D5" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} defaultExpanded={!d5?.gate.allowed} />

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h3 className="text-sm font-semibold text-[#102a43]">
                D5 · trend_based Scenarios
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Rules <span className="font-mono">{d5?.rules_version ?? "dvl-trend-map-v1"}</span> ({d5?.rule_count ?? 0} mapping rules · {d5?.protected_parameters.length ?? 6} protected capability parameters). Output always keeps <span className="font-mono">empirical_coverage_ratio: 0</span>.
              </p>
            </div>

            {d5 && (
              <div className={`rounded-lg border p-3.5 text-xs ${gatePanelClass(d5.gate.validation_gate_status)}`}>
                <div className="font-semibold">Gate status: {d5.gate.validation_gate_status}</div>
                {d5.gate.reasons.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {d5.gate.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="d5-preset" className="block text-[11px] font-medium text-slate-600">Baseline Preset</label>
                <select
                  id="d5-preset"
                  value={d5Preset}
                  onChange={(e) => setD5Preset(e.target.value)}
                  className="mt-0.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {(d5?.baseline_presets ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="d5-seed" className="block text-[11px] font-medium text-slate-600">Seed</label>
                <input id="d5-seed" type="number" value={d5Seed} onChange={(e) => setD5Seed(e.target.value)} className="mt-0.5 w-24 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs" />
              </div>
              <div>
                <label htmlFor="d5-ont" className="block text-[11px] font-medium text-slate-600">Ontology</label>
                <select id="d5-ont" value={d5Ontology} onChange={(e) => setD5Ontology(e.target.value as "1.0" | "2.0")} className="mt-0.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                  <option value="1.0">1.0</option>
                  <option value="2.0">2.0</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-1.5 pb-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={d5WhatIf} onChange={(e) => setD5WhatIf(e.target.checked)} />
                Explicit unvalidated what-if mode
              </label>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction("d5-gen", async () => {
                    const res = await apiJson<{ family: { scenarios: unknown[]; validation_gate_status: string } }>(
                      "/api/dvl/d5/generate",
                      {
                        method: "POST",
                        body: JSON.stringify({
                          baseline_preset_id: d5Preset,
                          random_seed: Number(d5Seed) || 42,
                          ontology_version: d5Ontology,
                          allow_unvalidated_what_if: d5WhatIf,
                        }),
                      },
                    );
                    return `Generated ${res.family.scenarios.length} trend-based variants (${res.family.validation_gate_status}).`;
                  })
                }
                className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
              >
                {busy === "d5-gen" ? `Generating (${formatElapsedSeconds(busyElapsedSec)})…` : "Generate 4 Variants"}
              </button>
            </div>

            {d5 && <ScenarioDeltaChart d5={d5} />}

            {d5?.family && (
              <div className="grid gap-3 md:grid-cols-2">
                {d5.family.scenarios.map((sc) => (
                  <div key={sc.variant} className="space-y-1.5 rounded-lg border border-slate-200 p-3.5 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold capitalize text-slate-900">{sc.variant}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {sc.effective_multiplier}x · {sc.validation_gate_status} · cov={sc.empirical_coverage_ratio}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-600">{sc.narrative_sections.extrapolations}</p>
                  </div>
                ))}
              </div>
            )}

            {d5?.rules && d5.rules.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <h4 className="text-xs font-semibold text-[#102a43]">Versioned mapping rules &amp; locked parameters</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-1.5 pr-3 font-medium">Metric</th>
                        <th className="py-1.5 pr-3 font-medium">Target parameter</th>
                        <th className="py-1.5 pr-3 font-medium text-right">Slope scale</th>
                        <th className="py-1.5 pr-3 font-medium text-right">Max |Δ|</th>
                        <th className="py-1.5 font-medium">Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {d5.rules.map((r) => (
                        <tr key={r.rule_id}>
                          <td className="py-2 pr-3 font-mono text-[11px]">{r.metric}</td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">{r.target_parameter}</td>
                          <td className="py-2 pr-3 text-right font-mono">{r.slope_scale}</td>
                          <td className="py-2 pr-3 text-right font-mono">{r.max_abs_delta}</td>
                          <td className="py-2 text-slate-600">{r.rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-slate-500">
                  Protected capability parameters (never altered by signal volume):{" "}
                  <span className="font-mono text-slate-700">{d5.protected_parameters.join(", ")}</span>
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Unified Reports */}
      {tab === "reports" && (
        <DvlReportView
          status={status}
          snapshots={snapshots}
          d1={d1}
          d2={d2}
          d3={d3}
          d4={d4}
          d5={d5}
        />
      )}

      {/* Open Gates */}
      {tab === "gates" && (
        <div className="space-y-4">
          <DvlGuideWizard guide={activeGuide} onSelectTab={selectTab} />

          <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
                Open Validation Gates &amp; Prerequisites
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Live status across D0–D5 prerequisites. External human validation results are only stored when explicitly entered by a reviewer.
              </p>
            </div>

            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {(status?.open_gates ?? []).map((g) => (
                <div key={g.id} className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono font-semibold text-teal-800">{g.milestone}</span>
                      <span className="font-semibold text-slate-900">{g.title}</span>
                    </div>
                    <p className="mt-0.5 text-slate-600">{g.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className={`font-mono text-[11px] font-semibold ${stateTextColor(g.status)}`}>
                      {g.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTab(g.milestone as DvlMilestoneTab)}
                      className="text-xs font-medium text-teal-800 hover:underline whitespace-nowrap"
                    >
                      Open →
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Verify Direction Benchmark Dataset Artifact */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <div>
                <h4 className="font-semibold text-slate-900">Verify D5 Human Direction Benchmark Artifact</h4>
                <p className="mt-0.5 text-slate-600">
                  Upload a frozen, dual-annotated <span className="font-mono">oasios-direction-benchmark-v1</span> JSON dataset. The server recomputes SHA-256 digests, Cohen&apos;s kappa (&ge;0.70), overall accuracy (&ge;0.80), challenge-tag accuracy (negation &ge;0.75, hedging &ge;0.70, failed policy &ge;0.75), and split leakage. Self-declared summary numbers are rejected.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="bm-dataset-file" className="block text-[11px] font-medium text-slate-700">
                    Dataset Artifact (.json)
                  </label>
                  <input
                    id="bm-dataset-file"
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) {
                        setBmDatasetJson("");
                        setBmFileName("");
                        return;
                      }
                      setBmFileName(file.name);
                      void file.text().then((text) => setBmDatasetJson(text));
                    }}
                    className="mt-0.5 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-0.5 file:text-xs file:font-medium file:text-slate-800"
                  />
                  {bmFileName && (
                    <p className="mt-1 text-[11px] font-mono text-slate-500 truncate">Loaded: {bmFileName}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="bm-by" className="block text-[11px] font-medium text-slate-700">Recorded By</label>
                  <input
                    id="bm-by"
                    value={bmBy}
                    onChange={(e) => setBmBy(e.target.value)}
                    placeholder="Reviewer name / ID"
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  aria-label="Benchmark notes"
                  value={bmNotes}
                  onChange={(e) => setBmNotes(e.target.value)}
                  placeholder="Reference protocol or adjudication note (optional)"
                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={busy !== null || !bmDatasetJson}
                  onClick={() =>
                    void runAction("bm-save", async () => {
                      let parsed: unknown;
                      try {
                        parsed = JSON.parse(bmDatasetJson);
                      } catch {
                        throw new Error("Selected file is not valid JSON.");
                      }
                      const res = await apiJson<{
                        validation: { valid: boolean; reason: string | null };
                      }>("/api/dvl/gates/direction-benchmark", {
                        method: "POST",
                        body: JSON.stringify({
                          dataset: parsed,
                          recorded_by: bmBy,
                          notes: bmNotes || null,
                        }),
                      });
                      return res.validation.valid
                        ? "Direction benchmark artifact verified — D5 gate is now ready."
                        : `Artifact scored and saved (still gated: ${res.validation.reason}).`;
                    })
                  }
                  className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
                >
                  Verify &amp; Save Artifact
                </button>
                {status?.d5.benchmark_summary && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void runAction("bm-clear", async () => {
                        await apiJson("/api/dvl/gates/direction-benchmark", { method: "DELETE" });
                        setBmDatasetJson("");
                        setBmFileName("");
                        setBmBy("");
                        setBmNotes("");
                        return "Cleared direction benchmark artifact and summary (D5 gate re-locked).";
                      })
                    }
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear
                  </button>
                )}
              </div>
              {status?.d5.benchmark_summary && (
                <div className="space-y-1 text-[11px] font-mono text-slate-600 tabular-nums">
                  <p>
                    Status:{" "}
                    <span className={status.d5.benchmark_valid ? "font-semibold text-teal-800" : "font-semibold text-amber-800"}>
                      {status.d5.benchmark_valid ? "verified" : "gated"}
                    </span>
                    {" · "}
                    {status.d5.benchmark_summary.paired_reviewers} reviewers · κ={fmtNum(status.d5.benchmark_summary.inter_annotator_kappa, 2)} · acc={fmtPct(status.d5.benchmark_summary.overall_accuracy)}
                    {status.d5.benchmark_summary.dataset_sha256 && (
                      <> · sha={status.d5.benchmark_summary.dataset_sha256.slice(0, 12)}…</>
                    )}
                  </p>
                  {status.d5.benchmark_reason && !status.d5.benchmark_valid && (
                    <p className="font-sans text-amber-800">{status.d5.benchmark_reason}</p>
                  )}
                </div>
              )}
            </div>

            {/* Execution & Human Intervention Measurement (P0-10, read-only) */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-slate-900">Research Execution &amp; Human Intervention</h4>
                  <p className="mt-0.5 text-slate-600">
                    Read-only summary from <span className="font-mono">execution_events.jsonl</span> and committed D0–D3 ledgers. Rates display <span className="font-mono">—</span> when denominators are zero.
                  </p>
                </div>
                <span className={`font-mono text-[11px] font-semibold ${execMetrics?.measurement_ready_for_baseline ? "text-teal-800" : "text-slate-600"}`}>
                  {execMetrics?.measurement_ready_for_baseline ? "baseline active" : "no events yet"}
                </span>
              </div>

              {execMetrics ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Recorded Events</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {execMetrics.recorded_events.total}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Unattended Completion</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {fmtPct(execMetrics.recorded_events.unattended_completion_rate)}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {execMetrics.recorded_events.unattended_completed_count}/{execMetrics.recorded_events.automated_attempt_count} automated
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Human Intervention</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {fmtPct(execMetrics.recorded_events.human_intervention_rate)}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {execMetrics.recorded_events.human_intervention_count} intervention(s)
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Gate Blocks / Failures</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {execMetrics.recorded_events.gate_block_count} / {execMetrics.recorded_events.failure_count}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Median {execMetrics.recorded_events.median_duration_ms !== null ? `${fmtNum(execMetrics.recorded_events.median_duration_ms, 0)} ms` : "—"}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-x-6 gap-y-1 border-t border-slate-200 pt-2.5 font-mono text-[11px] text-slate-600 tabular-nums sm:grid-cols-2 lg:grid-cols-3">
                    <p>D0 Snapshots: {execMetrics.derived_ledger_activity.snapshots.complete}/{execMetrics.derived_ledger_activity.snapshots.total} complete</p>
                    <p>
                      Source Attempts:{" "}
                      {execMetrics.derived_ledger_activity.source_attempts
                        ? `${execMetrics.derived_ledger_activity.source_attempts.ok} ok · ${execMetrics.derived_ledger_activity.source_attempts.error} err · ${execMetrics.derived_ledger_activity.source_attempts.skipped} skip`
                        : "unavailable"}
                    </p>
                    <p>D1 Forecasts (v2): {execMetrics.derived_ledger_activity.forecasts_v2.resolved}/{execMetrics.derived_ledger_activity.forecasts_v2.total} resolved</p>
                    <p>D2 Topics: {execMetrics.derived_ledger_activity.topics.review_decisions} review(s) · {execMetrics.derived_ledger_activity.topics.proposed} pending</p>
                    <p>D3 Hypotheses: {execMetrics.derived_ledger_activity.hypotheses.review_interventions} review(s) · {execMetrics.derived_ledger_activity.hypotheses.resolved} resolved</p>
                    <p className="truncate">
                      Ledger Head: {execMetrics.recorded_events.ledger_head ? `${execMetrics.recorded_events.ledger_head.slice(0, 12)}…` : "—"}
                    </p>
                  </div>
                </>
              ) : (
                <p className="text-slate-500">Loading execution metrics…</p>
              )}
            </div>

            {/* Active Research Mandate & Exceptions (Phase 2, read-only) */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-slate-900">Active Mandate &amp; Exceptions</h4>
                  <p className="mt-0.5 text-slate-600">
                    Read-only view of <span className="font-mono">config/dvl/research_mandate_v1.json</span> and <span className="font-mono">decisions.jsonl</span>. Automated runners fail closed; no manual override controls are exposed.
                  </p>
                </div>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    mandateStatus?.valid ? "text-teal-800" : mandateStatus ? "text-rose-800" : "text-slate-500"
                  }`}
                >
                  {mandateStatus
                    ? mandateStatus.valid
                      ? "active & verified"
                      : mandateStatus.exception_category ?? "invalid"
                    : "loading"}
                </span>
              </div>

              {mandateStatus ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Mandate</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900 truncate">
                        {mandateStatus.mandate
                          ? `${mandateStatus.mandate.mandate_id} v${mandateStatus.mandate.mandate_version}`
                          : "unavailable"}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        {mandateStatus.mandate_sha256 ? `${mandateStatus.mandate_sha256.slice(0, 12)}…` : "—"}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Scope</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                        {mandateStatus.mandate
                          ? `${mandateStatus.mandate.scope.allowed_milestones.join(", ")} · Ont ${mandateStatus.mandate.scope.ontology_versions.join("/")}`
                          : "—"}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        Panel {mandateStatus.panel_match.ok ? "matched" : "drift"}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Routine / Gov / Prohibited</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {mandateStatus.mandate
                          ? `${mandateStatus.mandate.authority.routine_actions.length} / ${mandateStatus.mandate.authority.governance_required_actions.length} / ${mandateStatus.mandate.authority.prohibited_actions.length}`
                          : "—"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Halt after {mandateStatus.mandate?.exception_policy.max_consecutive_failed_cycles ?? "—"} failed cycle(s)
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Decisions Logged</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {mandateStatus.decisions_summary.total}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {mandateStatus.decisions_summary.by_outcome.auto_approved} ok ·{" "}
                        {mandateStatus.decisions_summary.by_outcome.blocked +
                          mandateStatus.decisions_summary.by_outcome.escalated +
                          mandateStatus.decisions_summary.by_outcome.halted}{" "}
                        gated
                      </p>
                    </div>
                  </div>

                  {mandateStatus.errors.length > 0 && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900">
                      {mandateStatus.errors.join(" ")}
                    </div>
                  )}

                  {mandateStatus.decisions_summary.open_governance_exceptions.length > 0 ? (
                    <div className="space-y-1 border-t border-slate-200 pt-2.5">
                      <p className="text-[11px] font-semibold text-slate-700">Recent Blocked / Escalated / Halted Decisions</p>
                      <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                        {mandateStatus.decisions_summary.open_governance_exceptions.slice(0, 5).map((ex) => (
                          <div key={ex.decision_id} className="px-2.5 py-2 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {ex.action} · {ex.outcome}
                                {ex.exception_category ? ` (${ex.exception_category})` : ""}
                              </span>
                              <span className="font-mono text-slate-500">{ex.recorded_at}</span>
                            </div>
                            <p className="mt-0.5 text-slate-600">{ex.reason}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                      No blocked, escalated, or halted mandate decisions recorded.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-slate-500">Loading active mandate status…</p>
              )}
            </div>
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-slate-900">Research Agenda &amp; Active Studies</h4>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Read-only view of <span className="font-mono">opportunities.jsonl</span> and <span className="font-mono">studies.jsonl</span> (Phase 3 initiation ledgers).
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-600">
                  {studiesData ? `${studiesData.active_count} active / ${studiesData.total_studies} total` : "—"}
                </span>
              </div>

              {opportunitiesData && studiesData ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Opportunities</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{opportunitiesData.active_count}</p>
                      <p className="text-[10px] text-slate-500">{opportunitiesData.total_opportunities} total</p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Active Slots</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                        {opportunitiesData.agenda
                          ? `${opportunitiesData.agenda.active_study_count} / ${opportunitiesData.agenda.max_active_studies}`
                          : `${studiesData.active_count}`}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {opportunitiesData.agenda ? `${opportunitiesData.agenda.remaining_slots} remaining` : "No active mandate"}
                      </p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Queued / Deferred</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                        {opportunitiesData.agenda
                          ? `${opportunitiesData.agenda.queued.length} / ${opportunitiesData.agenda.deferred.length}`
                          : "—"}
                      </p>
                      <p className="text-[10px] text-slate-500">Prioritized deterministically</p>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Cycle Cap</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                        {opportunitiesData.agenda?.max_cycles_per_study ?? "—"}
                      </p>
                      <p className="text-[10px] text-slate-500">Cycles per study</p>
                    </div>
                  </div>

                  {opportunitiesData.agenda &&
                  (opportunitiesData.agenda.selected_to_initiate.length > 0 ||
                    opportunitiesData.agenda.queued.length > 0 ||
                    opportunitiesData.agenda.deferred.length > 0) ? (
                    <div className="space-y-1.5 border-t border-slate-200 pt-2.5">
                      <p className="text-[11px] font-semibold text-slate-700">Ranked Research Agenda</p>
                      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
                        <table className="min-w-full divide-y divide-slate-200 text-[11px]">
                          <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                            <tr>
                              <th className="px-2.5 py-1.5">#</th>
                              <th className="px-2.5 py-1.5">Opportunity</th>
                              <th className="px-2.5 py-1.5">Score</th>
                              <th className="px-2.5 py-1.5">Disposition</th>
                              <th className="px-2.5 py-1.5">Method / Reason</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {[
                              ...opportunitiesData.agenda.selected_to_initiate,
                              ...opportunitiesData.agenda.queued,
                              ...opportunitiesData.agenda.deferred,
                            ]
                              .slice(0, 12)
                              .map((item) => (
                                <tr key={item.opportunity_id}>
                                  <td className="px-2.5 py-1.5 font-mono text-slate-500">{item.rank ?? "—"}</td>
                                  <td className="px-2.5 py-1.5">
                                    <div className="font-mono font-semibold text-slate-900">{item.family}</div>
                                    <div className="font-mono text-[10px] text-slate-500">{item.trigger_key}</div>
                                  </td>
                                  <td className="px-2.5 py-1.5 font-mono text-slate-800">{fmtNum(item.score, 3)}</td>
                                  <td className="px-2.5 py-1.5">
                                    <span
                                      className={`inline-flex rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                        item.disposition === "initiate"
                                          ? "bg-teal-50 text-teal-800"
                                          : item.disposition === "queued"
                                            ? "bg-amber-50 text-amber-800"
                                            : "bg-slate-100 text-slate-700"
                                      }`}
                                    >
                                      {item.disposition}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-1.5 font-mono text-[10px] text-slate-600">
                                    {item.recommended_method ?? item.disposition_reason}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <p className="border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                      No open, queued, or deferred opportunities in the agenda.
                    </p>
                  )}

                  {studiesData.studies.length > 0 ? (
                    <div className="space-y-1 border-t border-slate-200 pt-2.5">
                      <p className="text-[11px] font-semibold text-slate-700">Recent Studies (click to inspect)</p>
                      <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                        {studiesData.studies.slice(0, 8).map((s) => {
                          const isOpen = expandedStudyId === s.study_id;
                          const linkedOpp = opportunitiesData.opportunities.find(
                            (o) => o.opportunity_id === s.opportunity_id
                          );
                          return (
                            <div key={s.study_id} className="text-[11px]">
                              <button
                                type="button"
                                onClick={() => setExpandedStudyId(isOpen ? null : s.study_id)}
                                className="flex w-full flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-slate-50"
                              >
                                <span className="font-mono font-semibold text-slate-900">
                                  {isOpen ? "▾" : "▸"} {s.family} · {s.status} ({s.cycles_used}/{s.cycle_budget})
                                </span>
                                <span className="font-mono text-slate-500">{s.selected_method}</span>
                              </button>
                              {isOpen && (
                                <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 space-y-1 text-[10px] text-slate-700">
                                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono">
                                    <span>Study: {s.study_id}</span>
                                    <span>Protocol: {s.protocol_id}</span>
                                    <span>Ontology: {s.ontology_version}</span>
                                  </div>
                                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-slate-500">
                                    <span>Started: {s.started_at}</span>
                                    <span>Closed: {s.closed_at ?? "open"}</span>
                                  </div>
                                  {linkedOpp && (
                                    <p className="text-slate-700">
                                      <span className="font-semibold">Gap:</span> {linkedOpp.gap_summary}
                                    </p>
                                  )}
                                  {s.closure_reason && (
                                    <p className="text-slate-700">
                                      <span className="font-semibold">Closure:</span> {s.closure_reason}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                      No autonomous studies recorded yet.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-slate-500">Loading research agenda and studies…</p>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Epistemic Investigations &amp; Exceptions
                </h4>
                <span className="text-[11px] text-slate-500">
                  Read-only audit ledger summary
                </span>
              </div>
              {investigationsData && exceptionsData ? (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Investigations</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                        {investigationsData.total_investigations}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {investigationsData.counts.open} open
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Autonomous</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-700">
                        {investigationsData.counts.resolved_autonomous}
                      </p>
                      <p className="text-[10px] text-slate-500">resolved</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Deferred</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-amber-700">
                        {investigationsData.counts.deferred}
                      </p>
                      <p className="text-[10px] text-slate-500">low-evidence / pending</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Exceptions</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold text-rose-700">
                        {exceptionsData.open_count}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {exceptionsData.total_exceptions} total
                      </p>
                    </div>
                  </div>
                  {exceptionsData.exceptions.filter((e) => e.status === "open").length > 0 ? (
                    <div className="space-y-1.5 border-t border-slate-200 pt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                        Open Exception Requests
                      </p>
                      {exceptionsData.exceptions
                        .filter((e) => e.status === "open")
                        .slice(0, 5)
                        .map((e) => (
                          <div
                            key={e.exception_id}
                            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-mono text-[11px] font-semibold text-slate-900">
                                {e.category}
                              </span>
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-700">
                                {e.severity}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-700">{e.summary}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                              {e.exception_id} · inv {e.investigation_id}
                            </p>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className="border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                      No open exception requests.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-slate-500">Loading epistemic investigations and exceptions…</p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
