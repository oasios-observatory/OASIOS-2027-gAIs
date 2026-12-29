import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  destinations,
  routeHref,
  workspaceViews,
} from "../utils/workflow";
import { isEntityNameRepaired } from "../utils/comparisonExplainer";
import { readScenarioOntologyV2 } from "../utils/emergenceOntologyV2";
import type {
  ExperimentSummary,
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
  SignalItem,
} from "../types";

const DIGEST_FEED_IDS = new Set([
  "import_ai",
  "hn_ai_signals",
  "huggingface_papers",
]);

interface StackedSegment {
  label: string;
  count: number;
  color: string;
}

function ProportionalBar({
  title,
  segments,
  emptyLabel,
}: {
  title: string;
  segments: StackedSegment[];
  emptyLabel: string;
}) {
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  const active = segments.filter((s) => s.count > 0);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-[#102a43]">{title}</span>
        <span className="font-mono tabular-nums text-slate-600">
          {total.toLocaleString()} total
        </span>
      </div>
      {total === 0 ? (
        <div className="h-2.5 w-full rounded bg-slate-100" aria-label={emptyLabel} />
      ) : (
        <svg
          role="img"
          aria-label={`${title}: ${active.map((s) => `${s.label} ${s.count}`).join(", ")}`}
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          className="block h-2.5 w-full overflow-hidden rounded bg-slate-100"
        >
          {active.reduce<{ offset: number; nodes: ReactNode[] }>(
            (acc, seg) => {
              const width = (seg.count / total) * 100;
              acc.nodes.push(
                <rect
                  key={seg.label}
                  x={acc.offset}
                  y={0}
                  width={width}
                  height={4}
                  fill={seg.color}
                >
                  <title>
                    {seg.label}: {seg.count} ({((seg.count / total) * 100).toFixed(1)}%)
                  </title>
                </rect>,
              );
              acc.offset += width;
              return acc;
            },
            { offset: 0, nodes: [] },
          ).nodes}
        </svg>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-sm"
              style={{ backgroundColor: seg.color }}
            />
            <span>{seg.label}</span>
            <span className="font-mono font-medium text-[#102a43]">
              {seg.count}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function MiniDonut({
  label,
  segments,
}: {
  label: string;
  segments: StackedSegment[];
}) {
  const total = segments.reduce((s, x) => s + x.count, 0);
  const r = 15.9155; // circumference ~= 100
  let offset = 25;

  return (
    <div className="flex items-center gap-3.5">
      <svg
        role="img"
        aria-label={`${label}: ${
          total === 0
            ? "no records loaded"
            : segments.map((s) => `${s.label} ${s.count}`).join(", ")
        }`}
        viewBox="0 0 42 42"
        className="h-14 w-14 shrink-0"
      >
        <circle cx="21" cy="21" r={r} fill="transparent" stroke="#e2e8f0" strokeWidth="5.5" />
        {total > 0 &&
          segments
            .filter((s) => s.count > 0)
            .map((seg) => {
              const pct = (seg.count / total) * 100;
              const node = (
                <circle
                  key={seg.label}
                  cx="21"
                  cy="21"
                  r={r}
                  fill="transparent"
                  stroke={seg.color}
                  strokeWidth="5.5"
                  strokeDasharray={`${pct} ${100 - pct}`}
                  strokeDashoffset={offset}
                />
              );
              offset -= pct;
              return node;
            })}
        <text
          x="21"
          y="22.5"
          textAnchor="middle"
          className="fill-[#102a43] font-mono text-[8.5px] font-semibold tabular-nums"
        >
          {total}
        </text>
      </svg>
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-semibold text-[#102a43]">{label}</p>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
          {segments.map((s) => (
            <span key={s.label}>
              {s.label}: <span className="font-mono text-[#102a43]">{s.count}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const FEATURE_SUMMARIES: Record<string, string> = {
  overview: "Workspace metrics, scenario landscape, possibility map, and feature index",
  storage: "Google sign-in, Local-First IndexedDB, Firestore sync, and JSON backup",
  discovery: "20-language horizon scanning, Radar trends, Global Atlas, and digests",
  signals: "17-source RSS/API feeds, sync errors, freshness, and signal map",
  governance: "Source independence, verification overrides, and JSON backup/restore",
  "time-series": "Bursts, changepoints, and lag-correlation series analysis",
  "gate-collisions": "Blocking rules, semantic warning rates, and colliding pairs",
  "research-tools": "Scorecards, manifest checks, robustness replay, and benchmarks",
  experiments: "Speculative, evidence-based, genetic, and Multi-ASI batch runner",
  controlled: "11 canonical presets, 30-input editor, Ladder, Interpolation, and Diff",
  "ontology-lab": "0.9.0 dependency graph plus Ontology 2.0 emergence builder",
  evolution: "Genetic crossover, mutation tracking, and lineage inheritance",
  "multi-asi": "Multi-actor topology graph, codenames, and directed interactions",
  scenarios: "Validation, Ontology v1/v2 filters, repairs, and uncertainty traces",
  compare: "Phase-aligned trajectory diff (B minus A) with uncertainty bands",
  analysis: "Cohort calibration, evidence snapshot diffs, and robust findings",
  "phase-space": "2D/3D scenario projections and evidence cluster phase space",
  "possibility-map": "Gower-MDS parameter similarity map across non-controlled runs",
  correlations: "Association strength, provenance concentration, and calibration",
  "simulation-lab": "Morris sensitivity sweeps and repeated-seed robustness intervals",
  "pdf-reports": "7 modes, Short Brief / Full Dossier, epistemic claims, fictional names",
  docs: "Workflow guides, 12-chapter Signal Intelligence manual, and CLI specs",
};

type WorkspaceFilter = "All" | keyof typeof workspaceViews;

export function ObservatoryFeatureAtlas({
  experiments,
  scenarios,
  signals,
  feeds = [],
  foresightScorecards = [],
  hasAnalysisSuite = false,
}: {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  feeds?: FeedSourceItem[];
  foresightScorecards?: ForesightScorecard[];
  hasAnalysisSuite?: boolean;
}) {
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilter>("All");

  const signalStats = useMemo(() => {
    let verified = 0;
    let seed = 0;
    let unspecified = 0;
    let mapped = 0;
    let quarantined = 0;
    let rejected = 0;
    let otherReview = 0;
    for (const s of signals) {
      if (s.data_origin === "verified_external") verified += 1;
      else if (s.data_origin === "illustrative_seed") seed += 1;
      else unspecified += 1;

      if (s.ontology_status === "mapped") mapped += 1;
      else if (s.ontology_status === "quarantined") quarantined += 1;
      else if (s.ontology_status === "rejected") rejected += 1;
      else otherReview += 1;
    }
    return { verified, seed, unspecified, mapped, quarantined, rejected, otherReview };
  }, [signals]);

  const feedStats = useMemo(() => {
    let ok = 0;
    let error = 0;
    let idle = 0;
    let digestCount = 0;
    let primaryCount = 0;
    for (const f of feeds) {
      if (f.last_status === "ok") ok += 1;
      else if (f.last_status === "error") error += 1;
      else idle += 1;
      if (DIGEST_FEED_IDS.has(f.id)) digestCount += 1;
      else primaryCount += 1;
    }
    return { ok, error, idle, digestCount, primaryCount };
  }, [feeds]);

  const scenarioStats = useMemo(() => {
    let v1 = 0;
    let v2 = 0;
    let emerged = 0;
    let notEmerged = 0;
    let unresolved = 0;
    let repaired = 0;
    let multiAsi = 0;
    let genetic = 0;
    let controlled = 0;

    for (const sc of scenarios) {
      const candidate =
        sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2;
      let envData: ReturnType<typeof readScenarioOntologyV2>["data"] = null;
      if (candidate != null) {
        try {
          const env = readScenarioOntologyV2({ emergence_ontology_v2: candidate });
          if (env.version === "2.0" && env.data) {
            envData = env.data;
          }
        } catch {
          // Leave envData null if payload fails v2 validation
        }
      }
      if (envData) {
        v2 += 1;
        if (envData.emergence_status === "emerged") emerged += 1;
        else if (envData.emergence_status === "not_emerged") notEmerged += 1;
        else unresolved += 1;
      } else if (sc.ontology_version === "2.0") {
        v2 += 1;
      } else {
        v1 += 1;
      }
      if (isEntityNameRepaired(sc)) repaired += 1;
      if (sc.generation_method === "multi_asi") multiAsi += 1;
      if (sc.generation_method === "genetic") genetic += 1;
      if (sc.generation_method === "controlled") controlled += 1;
    }
    return { v1, v2, emerged, notEmerged, unresolved, repaired, multiAsi, genetic, controlled };
  }, [scenarios]);

  const scorecardStats = useMemo(() => {
    let open = 0;
    let resolvedYes = 0;
    let resolvedNo = 0;
    let ambiguous = 0;
    let needsAdjudication = 0;
    for (const c of foresightScorecards) {
      if (c.status === "open") open += 1;
      else if (c.status === "resolved_yes") resolvedYes += 1;
      else if (c.status === "resolved_no") resolvedNo += 1;
      else if (c.status === "ambiguous") ambiguous += 1;
      if (
        (c as ForesightScorecard & { verification_status?: string }).verification_status ===
        "needs_primary_source_re_adjudication"
      ) {
        needsAdjudication += 1;
      }
    }
    return { open, resolvedYes, resolvedNo, ambiguous, needsAdjudication };
  }, [foresightScorecards]);

  const blockedBatches = useMemo(
    () =>
      experiments.filter((e) => e.diagnostic_gate?.publication_state === "blocked")
        .length,
    [experiments],
  );

  const liveMetricFor = (key: string): string => {
    switch (key) {
      case "overview":
        return `${destinations.length} views indexed`;
      case "storage":
        return "Local + manual cloud";
      case "discovery":
        return "20 languages · 8 concepts";
      case "signals":
        return `${feeds.length} feeds · ${signals.length} signals`;
      case "governance":
        return `${signalStats.quarantined} quarantined`;
      case "time-series":
        return signals.length > 0 ? `${signals.length} dated rows` : "Awaiting signals";
      case "gate-collisions":
        return blockedBatches > 0 ? `${blockedBatches} blocked` : "0 blocked";
      case "research-tools":
        return `${foresightScorecards.length} scorecards`;
      case "experiments":
        return `${experiments.length} batches`;
      case "controlled":
        return `${scenarioStats.controlled} runs · 11 presets`;
      case "ontology-lab":
        return `v1 ${scenarioStats.v1} · v2 ${scenarioStats.v2}`;
      case "evolution":
        return `${scenarioStats.genetic} genetic runs`;
      case "multi-asi":
        return `${scenarioStats.multiAsi} multi-ASI runs`;
      case "scenarios":
        return `${scenarios.length} total · ${scenarioStats.repaired} repaired`;
      case "compare":
        return scenarios.length >= 2 ? "Ready to pair" : "Need 2 scenarios";
      case "analysis":
        return hasAnalysisSuite ? "Suite loaded" : "Load on open";
      case "phase-space":
        return `${scenarios.length} scenarios · ${signals.length} signals`;
      case "possibility-map":
        return `${scenarios.length - scenarioStats.controlled} base runs`;
      case "correlations":
        return hasAnalysisSuite ? "Suite loaded" : "Load on open";
      case "simulation-lab":
        return "Morris + seed CI";
      case "pdf-reports":
        return "7 modes · Brief & Dossier";
      case "docs":
        return "12-chapter manual";
      default:
        return "Available";
    }
  };

  const visibleDestinations =
    workspaceFilter === "All"
      ? destinations
      : destinations.filter((d) => d.workspace === workspaceFilter);

  const filterTabs: WorkspaceFilter[] = [
    "All",
    ...(Object.keys(workspaceViews) as Array<keyof typeof workspaceViews>),
  ];

  return (
    <div className="space-y-5">
      {/* Visual coverage strip: Evidence origin, Ontology v1/v2, Feed panel, Scorecards */}
      <section
        aria-label="Evidence, ontology, and source coverage visuals"
        className="obs-card p-5"
      >
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#102a43]">
              Evidence, ontology &amp; source coverage
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Live distributions across loaded signals, DVL source panel feeds, ontology versions, repairs, and foresight scorecards.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-medium text-teal-800">
            <a href={routeHref("ontology-lab")} className="hover:underline whitespace-nowrap shrink-0">
              Ontology Lab →
            </a>
            <a href={routeHref("research-tools")} className="hover:underline whitespace-nowrap shrink-0">
              Research Tools →
            </a>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <ProportionalBar
              title="Signal data origin"
              emptyLabel="No signals loaded"
              segments={[
                { label: "Verified external", count: signalStats.verified, color: "#087f83" },
                { label: "Illustrative seed", count: signalStats.seed, color: "#b45309" },
                { label: "Unspecified", count: signalStats.unspecified, color: "#94a3b8" },
              ]}
            />
            <ProportionalBar
              title="Signal review status"
              emptyLabel="No signals loaded"
              segments={[
                { label: "Mapped", count: signalStats.mapped, color: "#0f766e" },
                { label: "Quarantined", count: signalStats.quarantined, color: "#d97706" },
                { label: "Rejected", count: signalStats.rejected, color: "#be123c" },
                { label: "Unreviewed", count: signalStats.otherReview, color: "#cbd5e1" },
              ]}
            />
            <MiniDonut
              label="Feed panel sync health"
              segments={[
                { label: "Synced ok", count: feedStats.ok, color: "#087f83" },
                { label: "Error", count: feedStats.error, color: "#be123c" },
                { label: "Idle", count: feedStats.idle, color: "#94a3b8" },
              ]}
            />
            <p className="text-[11px] text-slate-600 tabular-nums">
              Source panel mix: {feedStats.primaryCount} primary · {feedStats.digestCount} digest/aggregator excluded from independent counts (import_ai, hn_ai_signals, huggingface_papers).
            </p>
          </div>

          <div className="space-y-4">
            <ProportionalBar
              title="Scenario ontology version (no inference for v1)"
              emptyLabel="No scenarios loaded"
              segments={[
                { label: "Ontology v1.0", count: scenarioStats.v1, color: "#315372" },
                { label: "Ontology v2.0", count: scenarioStats.v2, color: "#087f83" },
              ]}
            />
            <ProportionalBar
              title="Ontology 2.0 emergence status"
              emptyLabel="No Ontology 2.0 scenarios loaded yet"
              segments={[
                { label: "Emerged", count: scenarioStats.emerged, color: "#087f83" },
                { label: "Unresolved", count: scenarioStats.unresolved, color: "#b45309" },
                { label: "Not emerged", count: scenarioStats.notEmerged, color: "#64748b" },
              ]}
            />
            <MiniDonut
              label="Foresight scorecards"
              segments={[
                { label: "Open", count: scorecardStats.open, color: "#087f83" },
                { label: "Yes", count: scorecardStats.resolvedYes, color: "#0f766e" },
                { label: "No", count: scorecardStats.resolvedNo, color: "#315372" },
                { label: "Ambiguous", count: scorecardStats.ambiguous, color: "#b45309" },
              ]}
            />
            <p className="text-[11px] text-slate-600 tabular-nums">
              Entity-name repaired scenarios: {scenarioStats.repaired} · Scorecards awaiting primary-source re-adjudication: {scorecardStats.needsAdjudication}.
              {scenarioStats.v2 === 0 && " v2 emergence counts remain empty until v2 scenarios are generated."}
            </p>
          </div>
        </div>
      </section>

      {/* Complete 22-destination directory with interactive workspace filter */}
      <section
        aria-label="All observatory features directory"
        className="obs-card p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#102a43]">
              All observatory features ({destinations.length} destinations)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Every workspace view is directly reachable below. Select a workspace group to narrow the index.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Filter observatory features by workspace"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            {filterTabs.map((tab) => {
              const active = workspaceFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setWorkspaceFilter(tab)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? "bg-white text-[#102a43] shadow-sm"
                      : "text-slate-600 hover:text-[#102a43]"
                  }`}
                >
                  {tab === "All" ? `All (${destinations.length})` : tab}
                </button>
              );
            })}
          </div>
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {visibleDestinations.map((dest) => (
            <a
              key={dest.key}
              href={routeHref(dest.key)}
              className="group flex flex-wrap items-center justify-between gap-3 py-2.5 px-1 transition-colors hover:bg-slate-50"
            >
              <div className="min-w-0 flex-1 basis-64">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-medium text-[#102a43] group-hover:text-teal-800">
                    {dest.label}
                  </span>
                  <span className="text-xs text-slate-500">· {dest.workspace}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {FEATURE_SUMMARIES[dest.key] ?? "Open workspace view"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <span className="font-mono tabular-nums text-slate-600 whitespace-nowrap">
                  {liveMetricFor(dest.key)}
                </span>
                <ArrowUpRight
                  size={14}
                  aria-hidden="true"
                  className="text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-teal-700"
                />
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
