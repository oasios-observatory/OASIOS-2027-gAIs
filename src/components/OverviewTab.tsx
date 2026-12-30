import { EpistemicLegend } from "./EpistemicLegend";
import type { User } from "firebase/auth";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  FlaskConical,
  HardDrive,
  Radio,
  ShieldCheck,
  Layers,
  ArrowUpRight,
  Plus,
  GitCompareArrows,
  History,
  BookOpen,
} from "lucide-react";
import { routeHref } from "../utils/workflow";
import type { GuidedPathId } from "../utils/guidedPaths";
import { AnalystGuidedWorkbench } from "./AnalystGuidedWorkbench";
import { ObservatoryFeatureAtlas } from "./ObservatoryFeatureAtlas";
import { DvlStatusPanel } from "./DvlStatusPanel";
import { methods } from "../utils/trajectoryComparison";
import { lazy, Suspense, useEffect, useState } from "react";
import { ScenarioLandscape } from "./ScenarioLandscape";

const PossibilityMapPreview = lazy(() =>
  import("./PossibilityMapPreview").then((m) => ({
    default: m.PossibilityMapPreview,
  })),
);
import type { ParameterSetDoc } from "../services/firestoreOasios";
import type {
  ExperimentSummary,
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
  SignalItem,
  ValidationRecord,
} from "../types";

interface OverviewData {
  totals: {
    experiments: number;
    parameter_sets: number;
    scenarios: number;
    validated_scenarios: number;
    rejected_scenarios: number;
    signals: number;
    provenance_links: number;
  };
  method_breakdown: Record<string, number>;
  regime_tag_frequency: Array<{ tag: string; count: number }>;
  signal_classifications: Array<{ classification: string; count: number }>;
  recent_experiments: ExperimentSummary[];
  recent_scenarios: ScenarioItem[];
}

export function OverviewTab({
  data,
  user,
  scenarios,
  experiments,
  signals,
  onSelectScenario,
  onNavigate,
  storageMode = "local",
  pendingCloudSync = false,
  isEphemeralPreview = false,
  workspaceError = null,
  hasAnalysisSuite = false,
  foresightScorecardCount = 0,
  feeds = [],
  foresightScorecards = [],
  onStartGuidedPath,
}: {
  data: OverviewData | null;
  user: User | null;
  experiments: ExperimentSummary[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  onRefresh: () => Promise<void>;
  onSelectScenario: (id: string) => void;
  onNavigate: (
    tab: "experiments" | "scenarios" | "signals" | "analysis",
  ) => void;
  storageMode?: "local" | "cloud";
  pendingCloudSync?: boolean;
  isEphemeralPreview?: boolean;
  workspaceError?: string | null;
  hasAnalysisSuite?: boolean;
  foresightScorecardCount?: number;
  feeds?: FeedSourceItem[];
  foresightScorecards?: ForesightScorecard[];
  onStartGuidedPath?: (pathId: GuidedPathId) => void;
}) {
  const [liveDvl, setLiveDvl] = useState<{
    d1: { v1_manual_total: number; v1_manual_due: number; v2_total: number; v2_open: number };
  } | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/dvl/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { d1?: { v1_manual_total: number; v1_manual_due: number; v2_total: number; v2_open: number } } | null) => {
        if (active && json?.d1) setLiveDvl({ d1: json.d1 });
      })
      .catch(() => {
        // Keep workspace-only fallback when offline.
      });
    return () => {
      active = false;
    };
  }, []);
  if (!data) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading observatory overview...
      </div>
    );
  }

  const blocked = experiments.filter(
    (e) => e.diagnostic_gate?.publication_state === "blocked",
  );
  const missing = scenarios.filter(
    (s) => !s.assembled_data.trajectory?.phases?.length,
  ).length;
  const quarantinedSignals = signals.filter(
    (s) => s.ontology_status === "quarantined",
  ).length;
  const latestSignalAt = signals.reduce<string | null>((latest, s) => {
    const ts = s.collection_date || s.publication_date || s.created_at || null;
    if (!ts) return latest;
    return !latest || ts > latest ? ts : latest;
  }, null);
  const latestScenarioAt = scenarios.reduce<string | null>((latest, s) => {
    const ts = s.created_at || null;
    if (!ts) return latest;
    return !latest || ts > latest ? ts : latest;
  }, null);
  const activeScopeLabel = user
    ? storageMode === "cloud"
      ? "Cloud-synced workspace (IndexedDB + manual Firestore)"
      : "Local-First IndexedDB workspace"
    : isEphemeralPreview
      ? "Ephemeral preview workspace"
      : "Local server JSON store";
  const cards = [
    {
      label: "Signals",
      value: data.totals.signals,
      sub: data.totals.provenance_links + " provenance links",
      icon: Radio,
      to: "signals",
      tone: "bg-teal-50 text-teal-800",
    },
    {
      label: "Experiments",
      value: data.totals.experiments,
      sub: data.totals.parameter_sets + " parameter sets",
      icon: FlaskConical,
      to: "experiments",
      tone: "bg-blue-50 text-blue-800",
    },
    {
      label: "Scenarios",
      value: data.totals.scenarios,
      sub: (data.method_breakdown.controlled ?? 0) + " controlled",
      icon: Layers,
      to: "scenarios",
      tone: "bg-violet-50 text-violet-800",
    },
    {
      label: "Checks passed",
      value: data.totals.validated_scenarios,
      sub: data.totals.rejected_scenarios + " rejected",
      icon: CheckCircle2,
      to: "scenarios",
      tone: "bg-emerald-50 text-emerald-800",
    },
  ];
  const maxTagCount = Math.max(
    1,
    ...data.regime_tag_frequency.map((t) => t.count),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[.16em] text-teal-800">
            ASI Ontologies &amp; Scenarios Observatory
          </p>
          <h2 className="obs-page-heading">
            Research overview
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={routeHref("compare")} className="obs-secondary">
            <GitCompareArrows size={16} />
            Compare trajectories
          </a>
          <a href={routeHref("experiments")} className="obs-primary">
            <Plus size={17} />
            New experiment
          </a>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(({ label, value, sub, icon: Icon, to, tone }) => (
          <a
            key={label}
            href={routeHref(to, label==="Checks passed"?"review=validated":"")}
            className="obs-card group flex flex-wrap items-start justify-between gap-1 p-3 transition-colors hover:border-teal-500 sm:p-4"
          >
            <div>
              <p className="text-sm font-medium text-slate-600">{label}</p>
              <p className="my-1 text-3xl font-semibold tracking-tight text-[#102a43] tabular-nums">
                {value.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">{sub}</p>
            </div>
            <span className={"hidden rounded-xl p-2.5 sm:block " + tone}>
              <Icon size={19} />
            </span>
          </a>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <ScenarioLandscape scenarios={scenarios} />
          <Suspense
            fallback={
              <div className="obs-card grid min-h-[260px] place-content-center p-5 text-xs text-slate-500">
                Loading possibility map preview…
              </div>
            }
          >
            <PossibilityMapPreview scenarios={scenarios} />
          </Suspense>
          <EpistemicLegend />
        </div>
        <div className="min-w-0 space-y-4">
          <section className="obs-card p-5">
            <h3 className="mb-3 flex items-center gap-2 font-semibold">
              <ShieldCheck size={19} className="text-teal-700" />
              Research checks
            </h3>
            <div className="divide-y divide-slate-100 text-sm">
              {[
                ["Publication blocks", blocked.length, "gate-collisions"],
                ["Missing trajectories", missing, "scenarios", "review=missing"],
                [
                  "Rejected scenarios",
                  data.totals.rejected_scenarios,
                  "scenarios", "review=rejected",
                ],
              ].map(([title, n, to, filter]) => (
                <a
                  className="flex items-center justify-between gap-2 py-2 text-slate-600 hover:text-teal-800"
                  key={title}
                  href={routeHref(String(to),String(filter??""))}
                >
                  {title}
                  <span
                    className={
                      "rounded-md px-2 py-0.5 text-xs font-semibold " +
                      (n
                        ? "bg-amber-50 text-amber-900"
                        : "bg-slate-100 text-slate-600")
                    }
                  >
                    {n}
                  </span>
                </a>
              ))}
            </div>
            {blocked.map((e) => (
              <a
                key={e.id}
                className="mb-2 block rounded bg-rose-50 p-2 text-xs text-rose-800"
                href={routeHref(
                  "gate-collisions",
                  "experiment=" + encodeURIComponent(e.id),
                )}
              >
                Blocked · {e.name}
              </a>
            ))}
            <a
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal-800"
              href={routeHref("analysis")}
            >
              Structural, semantic and consistency checks{" "}
              <ArrowUpRight size={14} />
            </a>
          </section>
          <section className="obs-card p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold">
                <History size={18} className="text-teal-700" />
                Recent experiments
              </h3>
              <a
                className="text-xs font-semibold text-teal-800"
                href={routeHref("experiments")}
              >
                View all
              </a>
            </div>
            {!data.recent_experiments.length && (
              <a
                href={routeHref("experiments")}
                className="text-sm text-teal-800 underline"
              >
                Create your first experiment
              </a>
            )}
            <div className="divide-y divide-slate-100">
              {data.recent_experiments.slice(0, 3).map((e) => (
                <a
                  key={e.id}
                  href={routeHref(
                    "scenarios",
                    "experiment=" + encodeURIComponent(e.id),
                  )}
                  className="flex items-center justify-between gap-2 py-2 hover:text-teal-800"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium" title={e.name}>
                      {e.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {methods[e.generation_method]} ·{" "}
                      {e.created_at.slice(0, 10)}
                    </p>
                  </div>
                  <ArrowUpRight size={15} className="shrink-0 text-slate-500" />
                </a>
              ))}
            </div>
          </section>
        </div>
      </div>
      <section className="obs-card obs-card-pad">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
              <Clock size={17} aria-hidden="true" className="text-teal-700" />
              Actionable queue &amp; status
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Source: active loaded records · Scope: {activeScopeLabel} · Latest scenario:{" "}
              {latestScenarioAt ? latestScenarioAt.slice(0, 10) : "unavailable"} · Latest signal:{" "}
              {latestSignalAt ? latestSignalAt.slice(0, 10) : "unavailable"}
            </p>
          </div>
          <a
            href={routeHref("storage")}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:underline"
          >
            <HardDrive size={13} />
            Manage storage
          </a>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
            <div className="font-semibold text-slate-800">Open review work</div>
            <p className="text-slate-600">
              {blocked.length} blocked batch{blocked.length === 1 ? "" : "es"} · {missing} missing
              trajector{missing === 1 ? "y" : "ies"} · {quarantinedSignals} quarantined signal
              {quarantinedSignals === 1 ? "" : "s"}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={routeHref(blocked.length ? "gate-collisions" : "scenarios")}
                className="font-medium text-teal-800 underline"
              >
                {blocked.length ? "Open Gate & Collisions" : "Inspect scenarios"}
              </a>
              <a href={routeHref("governance")} className="font-medium text-teal-800 underline">
                Governance
              </a>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <AlertCircle size={13} className="text-teal-700 shrink-0" />
              Due forecast resolutions
            </div>
            <p className="text-slate-600 tabular-nums">
              {liveDvl
                ? `${liveDvl.d1.v1_manual_due} manual v1 due (${liveDvl.d1.v1_manual_total} total) · ${liveDvl.d1.v2_open} automated v2 open (${liveDvl.d1.v2_total} total) · ${foresightScorecardCount} scorecard(s).`
                : `Workspace scorecards loaded: ${foresightScorecardCount}. Open DVL Pipeline or Research Tools to inspect live ledgers.`}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={routeHref("dvl-lab", "milestone=D1")}
                className="font-medium text-teal-800 underline"
              >
                DVL Forecasts (D1)
              </a>
              <a
                href={routeHref("research-tools")}
                className="font-medium text-teal-800 underline"
              >
                Research Tools
              </a>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
            <div className="font-semibold text-slate-800">Storage &amp; sync status</div>
            <p className="text-slate-600">
              {workspaceError
                ? `Error: ${workspaceError}`
                : pendingCloudSync
                  ? "Local changes pending manual push to Firestore."
                  : user && storageMode === "local"
                    ? "Local-First IndexedDB active (no automatic Firestore sync)."
                    : isEphemeralPreview
                      ? "Ephemeral preview session; export JSON or sign in to persist."
                      : "Backup status is not inferred automatically — export JSON before upgrades."}
            </p>
            <a href={routeHref("storage")} className="inline-block font-medium text-teal-800 underline">
              Open Database &amp; Storage
            </a>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
            <div className="font-semibold text-slate-800">Verification results</div>
            <p className="text-slate-600">
              {hasAnalysisSuite
                ? "Analysis suite loaded in session. Independent human validation remains separate."
                : "Analysis suite not yet loaded in this session (unavailable — not zero)."}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={routeHref("simulation-lab")} className="font-medium text-teal-800 underline">
                Simulation Lab
              </a>
              <a href={routeHref("ontology-lab")} className="font-medium text-teal-800 underline">
                Ontology Lab
              </a>
            </div>
          </div>
        </div>
      </section>

      <AnalystGuidedWorkbench
        signalCount={signals.length || data?.totals.signals || 0}
        scenarioCount={scenarios.length || data?.totals.scenarios || 0}
        experimentCount={experiments.length || data?.totals.experiments || 0}
        hasAnalysisSuite={hasAnalysisSuite}
        onStartGuidedPath={onStartGuidedPath}
      />

      <a
        href="#/output/docs?guide=intelligence"
        className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-100 bg-teal-50 px-5 py-3 text-sm text-teal-950"
      >
        <BookOpen size={18} />
        <strong>Global Signal Intelligence guide</strong>
        <span>
          12 chapters on multilingual search, evidence review and scenario
          testing
        </span>
        <span className="ml-auto font-medium">Read the manual →</span>
      </a>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="obs-card min-w-0 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Activity className="h-4 w-4 text-teal-600" />
              Regime tag frequency
            </h2>
            <span className="text-xs text-slate-500">
              Across stored scenarios
            </span>
          </div>
          <div className="space-y-3">
            {data.regime_tag_frequency.map((item) => (
              <div key={item.tag} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700">
                    {item.tag.replaceAll("_", " ")}
                  </span>
                  <span className="font-medium text-slate-900">
                    {item.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-700"
                    style={{ width: `${(item.count / maxTagCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="obs-card min-w-0 p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="h-4 w-4 text-teal-600" />
              Generation methods and signals
            </h2>
            <span className="text-xs text-slate-500">Pipeline breakdown</span>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(data.method_breakdown).map(([method, count]) => (
              <div
                key={method}
                className="rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div className="text-xs text-slate-500">
                  {method.replaceAll("_", " ")}
                </div>
                <div className="mt-1 text-lg font-semibold text-slate-900">
                  {count}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
              Signal Corpus Classifications
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.signal_classifications.map((c) => (
                <div
                  key={c.classification}
                  className="flex items-center justify-between rounded border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <span className="text-slate-700">
                    {c.classification.replaceAll("_", " ")}
                  </span>
                  <span className="font-semibold text-teal-700">{c.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="obs-card min-w-0 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent scenarios
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("scenarios")}
            className="text-xs font-medium text-teal-600 hover:text-teal-800"
          >
            Inspect all scenarios
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {data.recent_scenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => onSelectScenario(sc.id)}
              className="flex w-full flex-wrap items-start justify-between gap-4 py-3 text-left transition hover:bg-slate-50"
            >
              <div className="min-w-0 flex-1 basis-52">
                <div className="text-sm font-medium text-slate-900">
                  {sc.title}
                </div>
                <div className="mt-1 line-clamp-1 text-xs text-slate-600">
                  {sc.summary}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] font-mono text-slate-500">
                  <span>method={sc.generation_method}</span>
                  <span>seed={sc.random_seed ?? "none"}</span>
                  <span>
                    horizon={sc.assembled_data.scenario.target_horizon_years}y
                  </span>
                </div>
              </div>
              <span
                className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
                  sc.status === "validated"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                {sc.status === "validated" ? "Checks passed" : sc.status}
              </span>
            </button>
          ))}
        </div>
      </div>

      <ObservatoryFeatureAtlas
        experiments={experiments}
        scenarios={scenarios}
        signals={signals}
        feeds={feeds}
        foresightScorecards={foresightScorecards}
        hasAnalysisSuite={hasAnalysisSuite}
      />

      <DvlStatusPanel
        feeds={feeds}
        scenarios={scenarios}
        foresightScorecards={foresightScorecards}
      />
    </div>
  );
}
