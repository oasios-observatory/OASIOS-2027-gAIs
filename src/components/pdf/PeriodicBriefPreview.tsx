import { AlertTriangle, Calendar, CheckCircle2, Info, TrendingDown, TrendingUp } from "lucide-react";
import {
  formatDeltaBadge,
  type PeriodicBriefSummary,
} from "../../utils/periodicBrief";

function formatToken(raw: string): string {
  return raw.replaceAll("_", " ");
}

function deltaClass(delta: number): string {
  if (delta > 0) return "text-teal-700";
  if (delta < 0) return "text-amber-700";
  return "text-slate-500";
}

export function PeriodicBriefPreview({
  brief,
  onJumpToLatest,
  onSwitchToMonthly,
}: {
  brief: PeriodicBriefSummary;
  onJumpToLatest?: (date: string) => void;
  onSwitchToMonthly?: () => void;
}) {
  const isMonthly = brief.window.mode === "monthly_brief";
  const maxDomainCount = Math.max(1, ...brief.domainShifts.map((d) => Math.max(d.current, d.previous)));
  const maxBucketSignals = Math.max(1, ...brief.subBuckets.map((b) => b.signals));

  return (
    <div className="space-y-6 border-t border-slate-200 p-6 sm:p-8">
      {/* Window & sufficiency banner */}
      <div
        className={`rounded-lg border p-4 text-xs ${
          brief.sufficiency === "empty"
            ? "border-amber-300 bg-amber-50/70 text-amber-950"
            : brief.sufficiency === "sparse"
              ? "border-amber-200 bg-amber-50/50 text-amber-950"
              : "border-teal-200 bg-teal-50/50 text-teal-950"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold">
              {brief.sufficiency === "sufficient" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              )}
              <span>
                {brief.window.label}: {brief.window.startDate} to {brief.window.endDate}
              </span>
              <span className="rounded border border-current/20 px-1.5 py-0.5 font-mono text-[10px] uppercase">
                {brief.sufficiency}
              </span>
            </div>
            <p className="leading-relaxed opacity-90">
              {brief.sufficiencyNote} Compared against prior {brief.window.days}-day window (
              {brief.window.prevStartDate} to {brief.window.prevEndDate}).
            </p>
            {(brief.undatedSignalsExcluded > 0 || brief.publicationFallbackSignals > 0) && (
              <p className="flex items-center gap-1.5 text-[11px] opacity-80">
                <Info className="h-3.5 w-3.5 shrink-0" />
                {brief.undatedSignalsExcluded > 0
                  ? `${brief.undatedSignalsExcluded} undated signal${brief.undatedSignalsExcluded === 1 ? "" : "s"} excluded. `
                  : ""}
                {brief.publicationFallbackSignals > 0
                  ? `${brief.publicationFallbackSignals} signal${brief.publicationFallbackSignals === 1 ? "" : "s"} used publication date fallback.`
                  : ""}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {brief.sufficiency !== "sufficient" &&
              brief.latestActivityDate &&
              brief.latestActivityDate !== brief.window.endDate &&
              onJumpToLatest && (
                <button
                  type="button"
                  onClick={() => onJumpToLatest(brief.latestActivityDate!)}
                  className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
                >
                  <Calendar className="h-3 w-3" />
                  Jump to latest ({brief.latestActivityDate})
                </button>
              )}
            {!isMonthly && brief.sufficiency === "sparse" && onSwitchToMonthly && (
              <button
                type="button"
                onClick={onSwitchToMonthly}
                className="rounded border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
              >
                Try Monthly Brief (30d)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Delta Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            label: "Collected Signals",
            value: brief.signals.current,
            badge: formatDeltaBadge(brief.signals),
            delta: brief.signals.delta,
          },
          {
            label: "High-Impact (≥ 0.65)",
            value: brief.highImpactSignals.current,
            badge: formatDeltaBadge(brief.highImpactSignals),
            delta: brief.highImpactSignals.delta,
          },
          {
            label: "Active Sources",
            value: brief.activeSources.current,
            badge: `Top share: ${brief.topSourceSharePct}%`,
            delta: brief.activeSources.delta,
          },
          {
            label: "Experiments / Scenarios",
            value: `${brief.newExperiments.current} / ${brief.newScenarios.current}`,
            badge: `${brief.blockedExperimentsInWindow} blocked · ${brief.controlledScenariosInWindow} ctrl`,
            delta: brief.newExperiments.delta,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
          >
            <div className="text-[11px] font-medium text-slate-600">{kpi.label}</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#102a43]">
              {kpi.value}
            </div>
            <div className={`mt-1 flex items-center gap-1 text-[10.5px] font-medium ${deltaClass(kpi.delta)}`}>
              {kpi.delta > 0 && <TrendingUp className="h-3 w-3 shrink-0" />}
              {kpi.delta < 0 && <TrendingDown className="h-3 w-3 shrink-0" />}
              <span>{kpi.badge}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Data Origin, DVL Panel & Ontology v1/v2 Strip */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-[11px] sm:grid-cols-3">
        <div className="space-y-0.5">
          <div className="font-semibold text-[#102a43]">Signal Data Origin</div>
          <div className="font-mono tabular-nums text-slate-600">
            {brief.dataOrigins.verifiedExternal} verified · {brief.dataOrigins.illustrativeSeed} seed · {brief.dataOrigins.unspecified} unspecified
          </div>
        </div>
        <div className="space-y-0.5 sm:border-l sm:border-slate-100 sm:pl-3">
          <div className="font-semibold text-[#102a43]">
            Source Panel ({brief.sourcePanel.panelVersion})
          </div>
          <div className="font-mono tabular-nums text-slate-600">
            {brief.sourcePanel.primarySourcesInWindow} primary · {brief.sourcePanel.digestSourcesInWindow} digest/agg
          </div>
        </div>
        <div className="space-y-0.5 sm:border-l sm:border-slate-100 sm:pl-3">
          <div className="font-semibold text-[#102a43]">Ontology &amp; Repairs</div>
          <div className="font-mono tabular-nums text-slate-600">
            v1 {brief.ontologyBreakdown.v1Count} · v2 {brief.ontologyBreakdown.v2Count} · {brief.ontologyBreakdown.entityNameRepairedCount} repaired
          </div>
        </div>
      </div>

      {/* Monthly Weekly Sub-Buckets */}
      {isMonthly && brief.subBuckets.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
            Weekly Activity Breakdown (30-Day Window)
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
            {brief.subBuckets.map((b) => (
              <div
                key={b.label}
                className="rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px]"
              >
                <div className="font-mono text-[10px] font-semibold text-slate-600">
                  {b.label}
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded bg-slate-200">
                  <div
                    className="h-full rounded bg-teal-600"
                    style={{ width: `${Math.max(4, Math.round((b.signals / maxBucketSignals) * 100))}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono tabular-nums text-slate-700">
                  <span>{b.signals} sig</span>
                  <span className="text-slate-500">{b.highImpact} hi</span>
                  <span className="text-teal-800">{b.scenarios} sc</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Domain Shifts & Polarity */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
            Domain Shifts vs. Prior {brief.window.days} Days
          </h3>
          {brief.domainShifts.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No signals in current or prior window.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {brief.domainShifts.map((d) => (
                <div key={d.classification} className="text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-800">
                      {formatToken(d.classification)}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                      {d.current} ({d.sharePct}%){" "}
                      <span className={deltaClass(d.delta)}>
                        {d.delta > 0 ? `+${d.delta}` : d.delta}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded bg-slate-100">
                    <div
                      className="h-full rounded bg-teal-600"
                      style={{ width: `${Math.round((d.current / maxDomainCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
            Source Concentration &amp; Polarity
          </h3>
          {brief.topSources.length === 0 ? (
            <p className="text-xs text-slate-500">No active sources in this window.</p>
          ) : (
            <div className="space-y-1.5">
              {brief.topSources.slice(0, 6).map((s) => (
                <div
                  key={s.source}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-slate-700">
                    {s.source}
                    {s.isDigestOrAggregator && (
                      <span className="ml-1.5 font-mono text-[10px] text-amber-700">
                        · agg
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                    {s.count} ({s.sharePct}%)
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
            <div className="font-semibold text-slate-800">Directional Polarity</div>
            <div className="mt-1 flex flex-wrap gap-3 font-mono tabular-nums">
              <span className="text-emerald-700">+{brief.polarity.positive} pos</span>
              <span className="text-amber-700">−{brief.polarity.negative} neg</span>
              <span className="text-slate-600">{brief.polarity.neutral} neutral</span>
              <span className="text-slate-400">{brief.polarity.unspecified} n/a</span>
            </div>
          </div>
          {brief.meanRelevance !== null && brief.meanConfidence !== null && (
            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
              Mean relevance: {brief.meanRelevance.toFixed(3)} · Mean confidence:{" "}
              {brief.meanConfidence.toFixed(3)}
            </div>
          )}
        </section>
      </div>

      {/* Top Signals */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
          Top Signals in Window ({brief.topSignals.length})
        </h3>
        {brief.topSignals.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No collected signals fall within {brief.window.startDate}–{brief.window.endDate}.
          </p>
        ) : (
          <div className="mt-2.5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Signal</th>
                  <th className="px-2.5 py-1.5 font-medium">Source</th>
                  <th className="px-2.5 py-1.5 font-medium">Date</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Rel.</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Conf.</th>
                  <th className="px-2.5 py-1.5 font-medium">Pol.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {brief.topSignals.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="px-2.5 py-2">
                      <div className="font-medium text-slate-900">{s.title}</div>
                      <div className="text-[10.5px] text-slate-500">
                        {formatToken(s.classification)}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap text-slate-600">{s.source}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-600">
                      {s.date}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-800">
                      {s.relevance.toFixed(2)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono text-[11px] tabular-nums text-slate-600">
                      {s.confidence.toFixed(2)}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap text-[11px] text-slate-600">
                      {s.polarity ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Experiments & Regime Tags */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
            Experiments in Window ({brief.experiments.length})
          </h3>
          {brief.experiments.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No new experiments created in this window.</p>
          ) : (
            <ul className="mt-2.5 divide-y divide-slate-100 text-xs">
              {brief.experiments.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900">{e.name}</div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      {formatToken(e.method)} · {e.createdDate} · {e.scenarioCount} scenarios
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      e.gateState === "blocked"
                        ? "border-rose-200 bg-rose-50 text-rose-800"
                        : e.gateState === "pass"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}
                  >
                    {e.gateState}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102a43]">
            {isMonthly ? "Regime Tags & Watch Actions" : "Feed Health & Watch Actions"}
          </h3>
          {isMonthly && brief.regimeTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {brief.regimeTags.map((r) => (
                <span
                  key={r.tag}
                  className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10.5px] font-medium text-teal-900"
                >
                  {formatToken(r.tag)} · {r.count}
                </span>
              ))}
            </div>
          )}
          <div className="text-[11px] text-slate-600">
            Feeds: <strong>{brief.feedSummary.enabled}</strong> / {brief.feedSummary.total} enabled
            {brief.feedSummary.errors > 0 ? (
              <span className="ml-1.5 font-semibold text-rose-700">
                ({brief.feedSummary.errors} error{brief.feedSummary.errors === 1 ? "" : "s"})
              </span>
            ) : (
              <span className="ml-1.5 text-emerald-700">(no active errors)</span>
            )}
          </div>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-700">
            {brief.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
