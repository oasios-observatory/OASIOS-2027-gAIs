import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, ShieldAlert, Terminal } from "lucide-react";
import {
  buildDvlMilestoneSummaries,
  type DvlMilestoneState,
} from "../utils/dvlStatusSummary.ts";
import type {
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
} from "../types";

const STATE_BADGE_CLASSES: Record<DvlMilestoneState, string> = {
  implemented: "border-emerald-300 bg-emerald-50 text-emerald-800",
  cli_only: "border-slate-300 bg-slate-100 text-slate-700",
  gated: "border-amber-300 bg-amber-50 text-amber-900",
};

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { counts, milestones } = useMemo(
    () =>
      buildDvlMilestoneSummaries({
        feeds,
        scenarios,
        foresightScorecards,
      }),
    [feeds, scenarios, foresightScorecards],
  );

  const handleCopy = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1500);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <section
      aria-label="DVL Milestones D0 to D5 status"
      className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              DVL Milestones (D0–D5) &amp; Open Gates
            </h2>
            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
              read-only status
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            Live D0/D1 counts from workspace state plus current CLI entry points and validation gates for D2–D5.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px] tabular-nums">
            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
              D0: {counts.primaryFeeds}p / {counts.digestFeeds}d
            </span>
            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
              D1: {counts.totalScorecards} sc ({counts.needsReAdjudication} re-adj.)
            </span>
            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
              Ont: {counts.v1Scenarios} v1 / {counts.v2Scenarios} v2
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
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
        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {milestones.map((m) => (
            <div
              key={m.id}
              className="flex flex-col rounded-md border border-slate-200 bg-slate-50/50 p-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] font-bold text-teal-800">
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

              <div className="mt-1.5 font-mono text-[10.5px] font-medium text-slate-700">
                {m.liveMetric}
              </div>

              <p className="mt-1 text-[11px] leading-snug text-slate-600">
                {m.detail}
              </p>

              {m.openGate && (
                <div className="mt-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50/80 px-2 py-1.5 text-[10.5px] leading-snug text-amber-950">
                  <ShieldAlert
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <span>{m.openGate}</span>
                </div>
              )}

              <div className="mt-auto pt-2">
                <div className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1">
                  <Terminal
                    className="h-3 w-3 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-700" title={m.cliCommand}>
                    {m.cliCommand}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(m.id, m.cliCommand)}
                    aria-label={`Copy ${m.id} CLI command`}
                    className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    {copiedId === m.id ? (
                      <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
