import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import {
  buildDvlMilestoneSummaries,
  type DvlMilestoneState,
} from "../utils/dvlStatusSummary.ts";
import { routeHref } from "../utils/workflow.ts";
import type {
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
} from "../types";

const STATE_BADGE_CLASSES: Record<DvlMilestoneState, string> = {
  implemented: "border-emerald-200 bg-emerald-50 text-emerald-800",
  cli_only: "border-sky-200 bg-sky-50 text-sky-900",
  gated: "border-amber-200 bg-amber-50 text-amber-900",
};

interface LiveDvlStatus {
  d0: { snapshots_total: number; complete_snapshots: number; latest_week: string | null };
  d1: { v1_manual_total: number; v1_manual_due: number; v2_total: number; v2_resolved: number };
  d2: { total_topics: number; approved_topics: number; pending_topics: number; smoke_latest: { pass: boolean } | null };
  d3: { total_hypotheses: number; pending_review: number; approved: number; resolved: number };
  d4: { latest_status: "ok" | "insufficient_data" | null; comparable_weeks: number; min_comparable_weeks: number };
  d5: { benchmark_valid: boolean; latest_family_count: number; latest_family_gate_status: string | null };
  open_gates: Array<{ id: string; milestone: string; status: string }>;
}

export function DvlStatusPanel({
  feeds = [],
  scenarios = [],
  foresightScorecards = [],
}: {
  feeds?: FeedSourceItem[];
  scenarios?: ScenarioItem[];
  foresightScorecards?: ForesightScorecard[];
}) {
  const [expanded, setExpanded] = useState(true);
  const [live, setLive] = useState<LiveDvlStatus | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dvl/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveDvlStatus | null) => {
        if (active && data && data.d0) setLive(data);
      })
      .catch(() => {
        // Keep graceful local summary when API is unreachable.
      });
    return () => {
      active = false;
    };
  }, []);

  const { counts, milestones } = useMemo(
    () =>
      buildDvlMilestoneSummaries({
        feeds,
        scenarios,
        foresightScorecards,
      }),
    [feeds, scenarios, foresightScorecards],
  );

  const openGateCount = live
    ? live.open_gates.filter((g) => g.status !== "ready").length
    : null;

  const liveMetricFor = (id: string, fallback: string) => {
    if (!live) return fallback;
    if (id === "D0") {
      return `${live.d0.complete_snapshots} complete / ${live.d0.snapshots_total} snapshots${live.d0.latest_week ? ` · ${live.d0.latest_week}` : ""}`;
    }
    if (id === "D1") {
      return `${live.d1.v2_total} v2 (${live.d1.v2_resolved} resolved) · ${live.d1.v1_manual_due} v1 due`;
    }
    if (id === "D2") {
      return `${live.d2.approved_topics} approved · ${live.d2.pending_topics} pending · ${live.d2.smoke_latest?.pass ? "smoke OK" : "smoke pending"}`;
    }
    if (id === "D3") {
      return `${live.d3.pending_review} pending · ${live.d3.approved} approved · ${live.d3.resolved} resolved`;
    }
    if (id === "D4") {
      return `${live.d4.comparable_weeks}/${live.d4.min_comparable_weeks} comparable weeks${live.d4.latest_status ? ` · ${live.d4.latest_status}` : ""}`;
    }
    if (id === "D5") {
      return `${live.d5.benchmark_valid ? "Benchmark validated" : "Benchmark pending"}${live.d5.latest_family_count > 0 ? ` · ${live.d5.latest_family_count} variants` : ""}`;
    }
    return fallback;
  };

  return (
    <section
      aria-label="DVL Milestones D0 to D5 status"
      className="rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#102a43]">
            DVL Pipeline (D0–D5) &amp; Open Gates
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
            {counts.primaryFeeds} primary · {counts.digestFeeds} digest/agg · {counts.totalScorecards} scorecards · {counts.v1Scenarios} v1 / {counts.v2Scenarios} v2 scenarios
            {openGateCount !== null ? ` · ${openGateCount} open gate(s)` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={routeHref("dvl-lab", "milestone=gates")}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Manage Open Gates
          </a>
          <a
            href={routeHref("dvl-lab", "milestone=D0")}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[#102a43] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e]"
          >
            Open DVL Pipeline
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                Expand
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {milestones.map((m) => (
            <div
              key={m.id}
              className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-[11px] font-semibold text-teal-800">
                    {m.id}
                  </span>{" "}
                  <span className="font-semibold text-slate-900">{m.title}</span>
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATE_BADGE_CLASSES[m.state]}`}
                >
                  {m.badgeLabel}
                </span>
              </div>

              <div className="mt-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-800">
                {liveMetricFor(m.id, m.liveMetric)}
              </div>

              <p className="mt-1 text-[11px] leading-snug text-slate-600">
                {m.detail}
              </p>

              {m.openGate && (
                <div className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-amber-900">
                  <ShieldAlert
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <span>{m.openGate}</span>
                </div>
              )}

              <div className="mt-auto pt-2.5">
                <a
                  href={routeHref("dvl-lab", `milestone=${m.id}`)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-950 hover:underline"
                >
                  Open {m.id} controls
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
