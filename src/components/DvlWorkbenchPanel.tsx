import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Waypoints,
} from "lucide-react";
import { go, routeHref } from "../utils/workflow";

export type DvlMilestoneTab = "D0" | "D1" | "D2" | "D3" | "D4" | "D5" | "gates";

interface DvlOpenGate {
  id: string;
  milestone: string;
  title: string;
  status: "ready" | "pending" | "gated";
  detail: string;
}

interface DvlStatusResponse {
  current_iso_week: string;
  panel: {
    panel_version: string;
    total_sources: number;
    core_sources: number;
    primary_sources: number;
    digest_sources: number;
    grace_hours: number;
  };
  d0: {
    snapshots_total: number;
    complete_snapshots: number;
    latest_week: string | null;
    latest_completeness: "complete" | "incomplete" | null;
  };
  d1: {
    v1_manual_total: number;
    v1_manual_open: number;
    v1_manual_due: number;
    v2_total: number;
    v2_open: number;
    v2_resolved: number;
    calibration_min_resolved: number;
    ledger_head: string | null;
  };
  d2: {
    total_topics: number;
    approved_topics: number;
    pending_topics: number;
    rejected_topics: number;
    smoke_latest: {
      model: string;
      pass: boolean;
      margin: number;
      min_margin: number;
      checked_at: string;
      vector_dim: number | null;
    } | null;
    ollama: {
      reachable: boolean;
      host: string | null;
      models: string[];
      error: string | null;
    } | null;
  };
  d3: {
    total_hypotheses: number;
    pending_review: number;
    approved: number;
    resolved: number;
    expired: number;
    ledger_head: string | null;
  };
  d4: {
    min_comparable_weeks: number;
    min_advanced_weeks: number;
    latest_status: "ok" | "insufficient_data" | null;
    latest_metric: string | null;
    comparable_weeks: number;
    latest_sha256: string | null;
  };
  d5: {
    benchmark_valid: boolean;
    benchmark_reason: string | null;
    benchmark_summary: {
      paired_reviewers: number;
      inter_annotator_kappa: number | null;
      overall_accuracy: number | null;
      split_leakage?: boolean;
      recorded_by?: string;
      recorded_at?: string;
      notes?: string | null;
    } | null;
    latest_family_generated_at: string | null;
    latest_family_gate_status: "validated" | "unvalidated_what_if" | null;
    latest_family_count: number;
    baseline_presets: Array<{ id: string; label: string; coverage_group: string }>;
  };
  open_gates: DvlOpenGate[];
}

interface SnapshotSummary {
  iso_week: string;
  completeness: "complete" | "incomplete";
  core_sources_succeeded: number;
  core_sources_total: number;
  raw_eligible_signal_count: number;
  eligible_event_count: number;
  late_arrivals_count: number;
  missing_sources: string[];
  frozen_at: string;
  hash_valid: boolean;
  snapshot_sha256: string;
}

interface D1ForecastItem {
  id: string;
  domain: string;
  question: string;
  target_date: string;
  metric_type: string;
  model_name: string;
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  resolution: {
    status: string;
    observed_value: number | null;
    evidence_ref: string;
  } | null;
}

interface D1Response {
  ledger_head: string | null;
  v2_entries: number;
  v1_manual_count: number;
  forecasts: D1ForecastItem[];
  score: {
    calibration_status: string;
    calibration_min_resolved: number;
    total_scored: number;
    models: Array<{
      model_id: string;
      summary: { total_scored: number; mean_mae: number | null; mean_coverage: number | null };
    }>;
  } | null;
}

interface D2TopicItem {
  topic_id: string;
  iso_week: string;
  status: string;
  name: string;
  description: string;
  distinct_independent_root_domains: number;
  member_event_ids: string[];
  decision_reason: string | null;
  reviewed_by: string | null;
  match_count: number;
}

interface D2Response {
  ledger_head: string | null;
  ollama: { reachable: boolean; host: string | null; models: string[]; error: string | null };
  smoke_latest: {
    model: string;
    pass: boolean;
    margin: number;
    min_margin: number;
    positive_mean: number;
    negative_mean: number;
    checked_at: string;
    vector_dim: number | null;
  } | null;
  topics: D2TopicItem[];
}

interface D3HypothesisItem {
  hypothesis_id: string;
  parent_hypothesis_id: string | null;
  status: string;
  statement: string;
  source_kind: string;
  metric: string;
  comparator: string;
  threshold: number | [number, number];
  evidence_source: "internal_snapshot" | "external_primary_source";
  target_window: { iso_week: string; window_start: string };
  auto_reject_reasons: string[];
  disputed: boolean;
  resolution: {
    outcome: string;
    observed_value: number | null;
    evidence_ref: string;
  } | null;
}

interface D3Response {
  ledger_head: string | null;
  integrity: { valid: boolean; entries: number; hypotheses: number };
  hypotheses: D3HypothesisItem[];
  trial_report: {
    candidates_generated: number;
    approved_count: number;
    rejected_count: number;
    expired_unreviewed_count: number;
    approval_rate: number | null;
    accuracy_vs_baselines: {
      evaluated_count: number;
      hit_rate: number | null;
      brier_score: number | null;
      calibration_status: string;
    };
  };
}

interface D4Response {
  report: {
    status: "ok" | "insufficient_data";
    reason: string | null;
    metric: string;
    comparable_weeks: number;
    required_weeks: number;
    interpretation_warning: string;
    trend_sha256: string;
    velocity: { slope_per_bucket: number; direction: string } | null;
    sensitivity: { single_source_sensitive: boolean; sensitive_sources: string[] } | null;
    bias_flags: string[];
  } | null;
  hash_valid: boolean | null;
  available_snapshots: number;
  complete_snapshots: number;
  min_comparable_weeks: number;
  min_advanced_weeks: number;
}

interface D5Response {
  family: {
    generated_at: string;
    baseline_preset_id: string;
    random_seed: number;
    ontology_version: "1.0" | "2.0";
    validation_gate_status: "validated" | "unvalidated_what_if";
    source_trend_sha256: string;
    scenarios: Array<{
      variant: string;
      effective_multiplier: number;
      validation_gate_status: string;
      empirical_coverage_ratio: number;
      parameter_change_trace: Array<{ parameter: string; baseline_value: number; applied_value: number; delta: number }>;
      parameter_validation: { valid: boolean; error_count: number; warning_count: number };
      narrative_sections: { observed_foundations: string; extrapolations: string; consequences: string };
    }>;
  } | null;
  rules_version: string;
  rules_sha256: string;
  protected_parameters: string[];
  rule_count: number;
  gate: {
    allowed: boolean;
    validation_gate_status: "validated" | "unvalidated_what_if" | "blocked";
    blockers: string[];
    reasons: string[];
  };
  benchmark_summary: {
    paired_reviewers: number;
    inter_annotator_kappa: number | null;
    overall_accuracy: number | null;
    split_leakage?: boolean;
    recorded_by?: string;
    recorded_at?: string;
    notes?: string | null;
  } | null;
  baseline_presets: Array<{ id: string; label: string; tagline: string; coverage_group: string }>;
}

const VALID_TABS: DvlMilestoneTab[] = ["D0", "D1", "D2", "D3", "D4", "D5", "gates"];

const TAB_META: Array<{ id: DvlMilestoneTab; label: string; sub: string }> = [
  { id: "D0", label: "D0 · Weekly Data", sub: "Snapshots" },
  { id: "D1", label: "D1 · Forecasts", sub: "v2 Ledger" },
  { id: "D2", label: "D2 · Topics", sub: "Weak Signals" },
  { id: "D3", label: "D3 · Hypotheses", sub: "Review" },
  { id: "D4", label: "D4 · Trends", sub: "12w Gate" },
  { id: "D5", label: "D5 · Scenarios", sub: "trend_based" },
  { id: "gates", label: "Open Gates", sub: "Prerequisites" },
];

function gateStatusColor(status: string): string {
  if (status === "ready" || status === "validated" || status === "complete" || status === "ok" || status === "approved" || status === "resolved") {
    return "text-emerald-800 bg-emerald-50 border-emerald-200";
  }
  if (status === "pending" || status === "unvalidated_what_if" || status === "proposed" || status === "candidate" || status === "edited") {
    return "text-amber-900 bg-amber-50 border-amber-200";
  }
  return "text-slate-700 bg-slate-100 border-slate-200";
}

function fmtNum(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return Number.isInteger(val) ? String(val) : val.toFixed(digits);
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
    if (!val) return "D0";
    const found = VALID_TABS.find((t) => t.toLowerCase() === val.toLowerCase());
    return found ?? "D0";
  };

  const [tab, setTab] = useState<DvlMilestoneTab>(() => normalizeTab(initialMilestone));
  const [status, setStatus] = useState<DvlStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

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
  const [d5Ontology, setD5Ontology] = useState<"1.0" | "2.0">("1.0");
  const [d5WhatIf, setD5WhatIf] = useState(false);

  const [bmReviewers, setBmReviewers] = useState("2");
  const [bmKappa, setBmKappa] = useState("");
  const [bmAccuracy, setBmAccuracy] = useState("");
  const [bmLeakage, setBmLeakage] = useState(false);
  const [bmBy, setBmBy] = useState("");
  const [bmNotes, setBmNotes] = useState("");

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
      setBmReviewers(String(data.d5.benchmark_summary.paired_reviewers));
      setBmKappa(
        data.d5.benchmark_summary.inter_annotator_kappa !== null
          ? String(data.d5.benchmark_summary.inter_annotator_kappa)
          : "",
      );
      setBmAccuracy(
        data.d5.benchmark_summary.overall_accuracy !== null
          ? String(data.d5.benchmark_summary.overall_accuracy)
          : "",
      );
      setBmLeakage(Boolean(data.d5.benchmark_summary.split_leakage));
      setBmBy(data.d5.benchmark_summary.recorded_by ?? "");
      setBmNotes(data.d5.benchmark_summary.notes ?? "");
    }
  }, []);

  const loadTabData = useCallback(async (activeTab: DvlMilestoneTab) => {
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
    } else if (activeTab === "D5" || activeTab === "gates") {
      setD5(await apiJson<D5Response>("/api/dvl/d5/latest"));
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

  return (
    <div className="space-y-5">
      {/* Compact Header Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[#102a43]">
              DVL Pipeline &amp; Validation Gates
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              End-to-end interactive controls for weekly snapshots, numerical forecasts, topic discovery, hypothesis review, trend fits, and gated scenarios.
            </p>
            {status && (
              <p className="mt-2 font-mono text-xs tabular-nums text-slate-500">
                Week {status.current_iso_week} · {status.panel.core_sources} core sources · {status.d0.complete_snapshots} complete snapshots · {status.d1.v2_total} v2 forecasts · {status.d3.total_hypotheses} hypotheses · {status.open_gates.filter((g) => g.status !== "ready").length} open gate(s)
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void refresh(tab)}
            disabled={loading || busy !== null}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {/* Single-line Tab Rail */}
        <div
          role="tablist"
          aria-label="DVL Milestones"
          className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-200 pb-0"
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
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* D0: Weekly Data */}
      {tab === "D0" && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                <Layers className="h-4 w-4 text-teal-700" />
                D0 · Stable Weekly Data Snapshots
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Grace window: {status?.panel.grace_hours ?? 24}h after Sunday close (Tuesday 00:00Z). Requires 100% of core sources marked ok before cutoff for <span className="font-mono">complete</span> status.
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
                <Play className="h-3.5 w-3.5" />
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
                    <th className="py-2 pr-3 font-medium">Core Feeds</th>
                    <th className="py-2 pr-3 font-medium">Events</th>
                    <th className="py-2 pr-3 font-medium">Late</th>
                    <th className="py-2 pr-3 font-medium">Integrity</th>
                    <th className="py-2 font-medium">Missing Sources</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {snapshots.map((s) => (
                    <tr key={s.iso_week}>
                      <td className="py-2.5 pr-3 font-mono font-medium text-slate-900">{s.iso_week}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${gateStatusColor(s.completeness)}`}>
                          {s.completeness}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{s.core_sources_succeeded}/{s.core_sources_total}</td>
                      <td className="py-2.5 pr-3 font-mono">{s.eligible_event_count} ({s.raw_eligible_signal_count} raw)</td>
                      <td className="py-2.5 pr-3 font-mono">{s.late_arrivals_count}</td>
                      <td className="py-2.5 pr-3 font-mono">{s.hash_valid ? "SHA valid" : "mismatch"}</td>
                      <td className="py-2.5 text-slate-600">{s.missing_sources.length > 0 ? s.missing_sources.join(", ") : "None"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* D1: Numerical Forecasts */}
      {tab === "D1" && (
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

          {d1?.score && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs tabular-nums">
              <div className="font-medium text-slate-800">
                Calibration: <span className="font-mono">{d1.score.calibration_status}</span> · {d1.score.total_scored}/{d1.score.calibration_min_resolved} resolved
              </div>
              <div className="mt-1 flex flex-wrap gap-4 font-mono text-[11px] text-slate-600">
                {d1.score.models.map((m) => (
                  <span key={m.model_id}>
                    {m.model_id}: n={m.summary.total_scored} · MAE={fmtNum(m.summary.mean_mae)} · cov={fmtNum(m.summary.mean_coverage)}
                  </span>
                ))}
              </div>
            </div>
          )}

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
                    <th className="py-2 pr-3 font-medium">Point</th>
                    <th className="py-2 pr-3 font-medium">Interval</th>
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
                      <td className="py-2 pr-3 font-mono">{fmtNum(f.point_estimate)}</td>
                      <td className="py-2 pr-3 font-mono">[{fmtNum(f.lower)}, {fmtNum(f.upper)}]</td>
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
      )}

      {/* D2: Topic Pool */}
      {tab === "D2" && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                <Waypoints className="h-4 w-4 text-teal-700" />
                D2 · Topic Pool from Weak Signals
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Requires verified local Ollama embeddings ({d2Model}) before proposing candidate clusters. Zero placeholder vectors are generated when offline.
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
                Check Embeddings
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
                Propose Topics
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="font-medium text-slate-800">
              Ollama: {d2?.ollama?.reachable ? `Reachable (${d2.ollama.host})` : `Unavailable (${d2?.ollama?.error ?? "not checked"})`}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-600">
              {d2?.smoke_latest
                ? `Last smoke check: ${d2.smoke_latest.pass ? "PASS" : "FAIL"} · ${d2.smoke_latest.model} · dim=${d2.smoke_latest.vector_dim} · margin=${d2.smoke_latest.margin} (min ${d2.smoke_latest.min_margin})`
                : "No passing embedding smoke benchmark recorded yet."}
            </div>
          </div>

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
                <div key={t.topic_id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{t.name}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${gateStatusColor(t.status)}`}>{t.status}</span>
                      <span className="font-mono text-[11px] text-slate-500">{t.iso_week} · {t.distinct_independent_root_domains} domains · {t.member_event_ids.length} events</span>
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
      )}

      {/* D3: Hypotheses */}
      {tab === "D3" && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                <GitBranch className="h-4 w-4 text-teal-700" />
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
                Generate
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

          {d3 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs tabular-nums text-slate-700">
              Ledger {d3.integrity.valid ? "valid" : "INVALID"} · {d3.trial_report.candidates_generated} generated · {d3.trial_report.approved_count} approved · {d3.trial_report.rejected_count} rejected · {d3.trial_report.expired_unreviewed_count} expired · hit rate {fmtNum(d3.trial_report.accuracy_vs_baselines.hit_rate)} · Brier {fmtNum(d3.trial_report.accuracy_vs_baselines.brier_score)}
            </div>
          )}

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
                <div key={h.hypothesis_id} className="space-y-2 p-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${gateStatusColor(h.status)}`}>{h.status}</span>
                        <span className="font-mono text-[11px] text-slate-500">{h.target_window.iso_week} · {h.source_kind} · {h.metric} {h.comparator} {JSON.stringify(h.threshold)}</span>
                        {h.parent_hypothesis_id && <span className="font-mono text-[10.5px] text-slate-500">child of {h.parent_hypothesis_id}</span>}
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
      )}

      {/* D4: Trend Analysis */}
      {tab === "D4" && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
                <TrendingUp className="h-4 w-4 text-teal-700" />
                D4 · Constrained Trend Analysis
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Requires at least {d4?.min_comparable_weeks ?? 12} comparable complete weekly snapshots ({d4?.min_advanced_weeks ?? 16}+ for acceleration and changepoints). Measures observed signal activity only.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="d4-metric" className="text-xs font-medium text-slate-700">Metric</label>
              <input
                id="d4-metric"
                value={d4Metric}
                onChange={(e) => setD4Metric(e.target.value)}
                className="w-44 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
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

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs tabular-nums text-slate-700">
            Local snapshots: {d4?.complete_snapshots ?? 0} complete / {d4?.available_snapshots ?? 0} total
          </div>

          {d4?.report ? (
            <div className="space-y-2 rounded-lg border border-slate-200 p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded border px-1.5 py-0.5 font-medium ${gateStatusColor(d4.report.status)}`}>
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
                </p>
              )}
              {d4.report.sensitivity && (
                <p className="text-slate-600">
                  Leave-one-source-out sensitivity: {d4.report.sensitivity.single_source_sensitive ? `Triggered (${d4.report.sensitivity.sensitive_sources.join(", ")})` : "Not triggered"}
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
      )}

      {/* D5: trend_based Scenarios */}
      {tab === "D5" && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h3 className="text-sm font-semibold text-[#102a43]">
              D5 · trend_based Scenarios
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Rules <span className="font-mono">{d5?.rules_version ?? "dvl-trend-map-v1"}</span> ({d5?.rule_count ?? 0} rules, {d5?.protected_parameters.length ?? 6} protected capability parameters). Output always keeps <span className="font-mono">empirical_coverage_ratio: 0</span>.
            </p>
          </div>

          {d5 && (
            <div className={`rounded-lg border p-3 text-xs ${gateStatusColor(d5.gate.validation_gate_status)}`}>
              <div className="font-semibold">
                Gate status: {d5.gate.validation_gate_status}
              </div>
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
              Generate 4 Variants
            </button>
          </div>

          {d5?.family && (
            <div className="grid gap-3 md:grid-cols-2">
              {d5.family.scenarios.map((sc) => (
                <div key={sc.variant} className="space-y-1.5 rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold capitalize text-slate-900">{sc.variant}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {sc.effective_multiplier}x · {sc.validation_gate_status} · cov={sc.empirical_coverage_ratio}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">{sc.narrative_sections.extrapolations}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Open Gates */}
      {tab === "gates" && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-teal-800">{g.milestone}</span>
                    <span className="font-semibold text-slate-900">{g.title}</span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{g.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${gateStatusColor(g.status)}`}>
                    {g.status}
                  </span>
                  {g.milestone !== "D5" && (
                    <button
                      type="button"
                      onClick={() => selectTab(g.milestone as DvlMilestoneTab)}
                      className="text-xs font-medium text-teal-800 hover:underline"
                    >
                      Open →
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Record Direction Benchmark Gate Summary */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs">
            <div>
              <h4 className="font-semibold text-slate-900">Record D5 Human Direction Benchmark Result</h4>
              <p className="mt-0.5 text-slate-600">
                Enter verified results from an independent paired review (requires &gt;=2 reviewers, Cohen&apos;s kappa &gt;=0.70, accuracy &gt;=0.80, zero split leakage). Never enter placeholder numbers.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="bm-rev" className="block text-[11px] font-medium text-slate-700">Paired Reviewers</label>
                <input id="bm-rev" type="number" min={0} value={bmReviewers} onChange={(e) => setBmReviewers(e.target.value)} className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
              </div>
              <div>
                <label htmlFor="bm-kappa" className="block text-[11px] font-medium text-slate-700">Kappa (−1 to 1)</label>
                <input id="bm-kappa" type="number" step="0.01" min={-1} max={1} value={bmKappa} onChange={(e) => setBmKappa(e.target.value)} placeholder="e.g. 0.78" className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
              </div>
              <div>
                <label htmlFor="bm-acc" className="block text-[11px] font-medium text-slate-700">Accuracy (0 to 1)</label>
                <input id="bm-acc" type="number" step="0.01" min={0} max={1} value={bmAccuracy} onChange={(e) => setBmAccuracy(e.target.value)} placeholder="e.g. 0.85" className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
              </div>
              <div>
                <label htmlFor="bm-by" className="block text-[11px] font-medium text-slate-700">Recorded By</label>
                <input id="bm-by" value={bmBy} onChange={(e) => setBmBy(e.target.value)} placeholder="Reviewer name / ID" className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                aria-label="Benchmark notes"
                value={bmNotes}
                onChange={(e) => setBmNotes(e.target.value)}
                placeholder="Reference artifact or protocol note (optional)"
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={bmLeakage} onChange={(e) => setBmLeakage(e.target.checked)} />
                Split leakage detected
              </label>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction("bm-save", async () => {
                    const res = await apiJson<{ validation: { valid: boolean; reason: string | null } }>(
                      "/api/dvl/gates/direction-benchmark",
                      {
                        method: "POST",
                        body: JSON.stringify({
                          paired_reviewers: Number(bmReviewers) || 0,
                          inter_annotator_kappa: bmKappa === "" ? null : Number(bmKappa),
                          overall_accuracy: bmAccuracy === "" ? null : Number(bmAccuracy),
                          split_leakage: bmLeakage,
                          recorded_by: bmBy,
                          notes: bmNotes || null,
                        }),
                      },
                    );
                    return res.validation.valid
                      ? "Direction benchmark saved — D5 gate is now validated."
                      : `Direction benchmark saved (still gated: ${res.validation.reason}).`;
                  })
                }
                className="rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e] disabled:opacity-50"
              >
                Save Benchmark Summary
              </button>
              {status?.d5.benchmark_summary && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction("bm-clear", async () => {
                      await apiJson("/api/dvl/gates/direction-benchmark", { method: "DELETE" });
                      setBmKappa("");
                      setBmAccuracy("");
                      setBmLeakage(false);
                      setBmBy("");
                      setBmNotes("");
                      return "Cleared direction benchmark summary (D5 gate re-locked).";
                    })
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
