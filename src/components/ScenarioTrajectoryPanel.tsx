import { useState } from "react";
import { Activity, AlertCircle, ArrowRight, GitCommit, Layers, ShieldAlert } from "lucide-react";
import type {
  EpistemicSource,
  ScenarioTrajectory,
  ScenarioUncertaintyQuantification,
  TrajectoryPoint,
} from "../types";

interface ScenarioTrajectoryPanelProps {
  trajectory?: ScenarioTrajectory;
  uncertainty?: ScenarioUncertaintyQuantification;
  loading?: boolean;
}

const SERIES_META = [
  {
    key: "ai_capability_index",
    label: "AI Capability",
    color: "#4f46e5",
    fill: "rgba(79, 70, 229, 0.13)",
  },
  {
    key: "alignment_maturity",
    label: "Alignment Maturity",
    color: "#059669",
    fill: "rgba(5, 150, 105, 0.11)",
  },
  {
    key: "governance_enforcement",
    label: "Governance",
    color: "#0284c7",
    fill: "rgba(2, 132, 199, 0.10)",
  },
  {
    key: "flashpoint_risk",
    label: "Flashpoint Risk",
    color: "#e11d48",
    fill: "rgba(225, 29, 72, 0.12)",
  },
  {
    key: "human_agency",
    label: "Human Agency",
    color: "#d97706",
    fill: "rgba(217, 119, 6, 0.09)",
  },
] as const;

type SeriesKey = (typeof SERIES_META)[number]["key"];

const EPISTEMIC_STYLE: Record<
  EpistemicSource,
  { label: string; badgeClass: string; barClass: string }
> = {
  empirical_signal: {
    label: "Empirical Signal",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    barClass: "bg-emerald-500",
  },
  structural_prior: {
    label: "Structural Prior",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
    barClass: "bg-sky-500",
  },
  evolved_hybrid: {
    label: "Evolved Hybrid",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    barClass: "bg-amber-500",
  },
  ecosystem_derived: {
    label: "Ecosystem Derived",
    badgeClass: "border-violet-200 bg-violet-50 text-violet-800",
    barClass: "bg-violet-500",
  },
  speculative: {
    label: "Speculative",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
    barClass: "bg-slate-400",
  },
};

function normalizeEntryRange(sectionField: string, minVal: number, maxVal: number, val: number): number {
  let domainMin: number;
  let domainMax: number;
  if (sectionField === "horizon_years") {
    domainMin = 1;
    domainMax = 50;
  } else if (sectionField === "productivity_multiplier") {
    domainMin = 1;
    domainMax = 20;
  } else if (sectionField === "frontier_actor_count") {
    domainMin = 1;
    domainMax = 60;
  } else {
    domainMin = Math.min(0, minVal);
    domainMax = Math.max(1, maxVal);
  }
  const span = Math.max(1e-6, domainMax - domainMin);
  return Math.max(0, Math.min(100, ((val - domainMin) / span) * 100));
}

export function ScenarioTrajectoryPanel({
  trajectory,
  uncertainty,
  loading = false,
}: ScenarioTrajectoryPanelProps) {
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    ai_capability_index: true,
    alignment_maturity: true,
    governance_enforcement: true,
    flashpoint_risk: true,
    human_agency: false,
  });
  const [selectedPhaseIdx, setSelectedPhaseIdx] = useState<number>(3);
  const [showAllIntervals, setShowAllIntervals] = useState(false);

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-5 text-xs text-slate-500">
        Computing temporal trajectory and epistemic uncertainty bounds...
      </div>
    );
  }

  if (!trajectory && !uncertainty) {
    return null;
  }

  const toggleSeries = (key: SeriesKey) => {
    setVisibleSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // SVG dimensions
  const width = 680;
  const height = 240;
  const padLeft = 42;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const phases: TrajectoryPoint[] = trajectory?.phases ?? [];
  const xForIdx = (idx: number) =>
    phases.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (phases.length - 1)) * plotW;
  const yForVal = (val: number) => padTop + (1 - Math.max(0, Math.min(1, val))) * plotH;

  const clampedPhaseIdx = Math.min(
    Math.max(0, selectedPhaseIdx),
    Math.max(0, phases.length - 1)
  );
  const activePhase = phases[clampedPhaseIdx] ?? null;

  const uqEntries = uncertainty?.entries ?? [];
  const displayedUqEntries = showAllIntervals ? uqEntries : uqEntries.slice(0, 8);

  return (
    <div className="space-y-5">
      {trajectory && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Activity className="h-3.5 w-3.5 text-indigo-600" />
                Temporal Scenario Trajectory ({trajectory.start_year}–{trajectory.end_year})
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Phased state-variable evolution with uncertainty envelopes (click any phase marker to inspect drivers).
              </p>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                regime={trajectory.transition_regime}
              </span>
              <span
                className={`rounded border px-2 py-0.5 ${
                  trajectory.peak_flashpoint_risk >= 0.65
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                peak_risk={Math.round(trajectory.peak_flashpoint_risk * 100)}% ({trajectory.peak_flashpoint_year})
              </span>
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                max_align_lag={trajectory.max_alignment_lag.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Series toggles */}
          <div className="mb-3 flex flex-wrap gap-2">
            {SERIES_META.map((s) => {
              const active = visibleSeries[s.key];
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => toggleSeries(s.key)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-xs"
                    style={{ backgroundColor: active ? s.color : "#cbd5e1" }}
                  />
                  {s.label}
                </button>
              );
            })}
          </div>

          {/* SVG Chart */}
          <div className="w-full overflow-x-auto rounded border border-slate-100 bg-slate-50/40 p-2">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-auto w-full min-w-[500px] select-none"
              role="img"
              aria-label="Scenario trajectory over time"
            >
              {/* Grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                const y = yForVal(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={width - padRight}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray={tick === 0 || tick === 1 ? undefined : "3 3"}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {Math.round(tick * 100)}%
                    </text>
                  </g>
                );
              })}

              {/* Vertical guide for selected phase */}
              {activePhase && (
                <line
                  x1={xForIdx(clampedPhaseIdx)}
                  y1={padTop}
                  x2={xForIdx(clampedPhaseIdx)}
                  y2={height - padBottom}
                  stroke="#94a3b8"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              )}

              {/* Shaded confidence bands + Lines */}
              {SERIES_META.map((s) => {
                if (!visibleSeries[s.key] || phases.length === 0) return null;
                const upperPts = phases
                  .map((pt, i) => `${xForIdx(i)},${yForVal(pt[s.key].high)}`)
                  .join(" ");
                const lowerPts = [...phases]
                  .reverse()
                  .map((pt, revIdx) => {
                    const i = phases.length - 1 - revIdx;
                    return `${xForIdx(i)},${yForVal(pt[s.key].low)}`;
                  })
                  .join(" ");
                const linePts = phases
                  .map((pt, i) => `${xForIdx(i)},${yForVal(pt[s.key].value)}`)
                  .join(" ");

                return (
                  <g key={s.key}>
                    <polygon points={`${upperPts} ${lowerPts}`} fill={s.fill} />
                    <polyline
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2.2}
                      strokeLinejoin="round"
                      points={linePts}
                    />
                    {phases.map((pt, i) => (
                      <circle
                        key={`${s.key}-${pt.phase_id}`}
                        cx={xForIdx(i)}
                        cy={yForVal(pt[s.key].value)}
                        r={i === clampedPhaseIdx ? 4.5 : 3}
                        fill={i === clampedPhaseIdx ? "#ffffff" : s.color}
                        stroke={s.color}
                        strokeWidth={2}
                        className="cursor-pointer"
                        onClick={() => setSelectedPhaseIdx(i)}
                      />
                    ))}
                  </g>
                );
              })}

              {/* X-axis phase labels */}
              {phases.map((pt, i) => (
                <g
                  key={pt.phase_id}
                  className="cursor-pointer"
                  onClick={() => setSelectedPhaseIdx(i)}
                >
                  <text
                    x={xForIdx(i)}
                    y={height - padBottom + 14}
                    textAnchor="middle"
                    className={`font-mono text-[10px] ${
                      i === clampedPhaseIdx ? "fill-indigo-700 font-bold" : "fill-slate-600"
                    }`}
                  >
                    {pt.year}
                  </text>
                  <text
                    x={xForIdx(i)}
                    y={height - padBottom + 26}
                    textAnchor="middle"
                    className={`text-[9px] ${
                      i === clampedPhaseIdx ? "fill-indigo-600 font-semibold" : "fill-slate-400"
                    }`}
                  >
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {/* Selected phase inspection card */}
          {activePhase && (
            <div className="mt-3 rounded border border-indigo-100 bg-indigo-50/40 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Phase: {activePhase.label} ({activePhase.year}, T+{activePhase.years_from_start}y)
                </span>
                <div className="flex flex-wrap gap-3 font-mono text-[11px] tabular-nums text-slate-700">
                  <span>
                    Cap={Math.round(activePhase.ai_capability_index.value * 100)}% [
                    {Math.round(activePhase.ai_capability_index.low * 100)}–
                    {Math.round(activePhase.ai_capability_index.high * 100)}%]
                  </span>
                  <span>
                    Align={Math.round(activePhase.alignment_maturity.value * 100)}% [
                    {Math.round(activePhase.alignment_maturity.low * 100)}–
                    {Math.round(activePhase.alignment_maturity.high * 100)}%]
                  </span>
                  <span>
                    Gov={Math.round(activePhase.governance_enforcement.value * 100)}%
                  </span>
                  <span className="text-rose-700">
                    Risk={Math.round(activePhase.flashpoint_risk.value * 100)}%
                  </span>
                </div>
              </div>
              <p className="mt-1.5 text-slate-700">{activePhase.dominant_driver}</p>
            </div>
          )}

          {/* Inflection Events & Causal Links */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <GitCommit className="h-3.5 w-3.5 text-indigo-600" />
                Dated Transition &amp; Inflection Events
              </h4>
              <div className="space-y-2">
                {trajectory.inflection_events.map((evt) => (
                  <div
                    key={evt.id}
                    className="rounded border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {evt.year}: {evt.title}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          evt.severity === "critical"
                            ? "bg-rose-100 text-rose-800"
                            : evt.severity === "high"
                              ? "bg-amber-100 text-amber-800"
                              : evt.severity === "moderate"
                                ? "bg-sky-100 text-sky-800"
                                : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {evt.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">{evt.trigger_condition}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <ShieldAlert className="h-3.5 w-3.5 text-indigo-600" />
                Causal Feedback &amp; Dependency Edges
              </h4>
              <div className="space-y-2">
                {trajectory.causal_links.map((edge, idx) => (
                  <div
                    key={`${edge.source_dimension}-${edge.target_dimension}-${idx}`}
                    className="rounded border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-800">
                        {edge.source_dimension}
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        {edge.target_dimension}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          edge.polarity === "reinforcing"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {edge.polarity === "reinforcing" ? "+ reinforcing" : "− dampening"} ({edge.strength.toFixed(2)})
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">{edge.mechanism}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {uncertainty && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                Parameter Uncertainty Quantification
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Distinguishes signal-anchored parameters from structural priors and ungrounded speculation.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                regime={uncertainty.epistemic_regime}
              </span>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                empirical={Math.round(uncertainty.empirical_coverage_ratio * 100)}%
              </span>
              <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-indigo-800">
                confidence={Math.round(uncertainty.overall_confidence * 100)}%
              </span>
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                mean_width=±{Math.round(uncertainty.mean_interval_width * 50)}%
              </span>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-2 text-[11px]">
            {(Object.entries(uncertainty.epistemic_breakdown) as Array<[EpistemicSource, number]>)
              .filter(([, count]) => count > 0)
              .map(([source, count]) => (
                <span
                  key={source}
                  className={`rounded border px-2 py-0.5 font-medium ${EPISTEMIC_STYLE[source].badgeClass}`}
                >
                  {EPISTEMIC_STYLE[source].label}: {count}
                </span>
              ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-1.5 pr-3">Parameter</th>
                  <th className="px-2 py-1.5">Epistemic Basis</th>
                  <th className="px-3 py-1.5">Credible Band</th>
                  <th className="px-2 py-1.5 text-right">Low / Point / High</th>
                  <th className="py-1.5 pl-2 text-right">Conf.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedUqEntries.map((entry) => {
                  const style = EPISTEMIC_STYLE[entry.epistemic_source];
                  const leftPct = normalizeEntryRange(
                    entry.field,
                    entry.lower_bound,
                    entry.upper_bound,
                    entry.lower_bound
                  );
                  const rightPct = normalizeEntryRange(
                    entry.field,
                    entry.lower_bound,
                    entry.upper_bound,
                    entry.upper_bound
                  );
                  const pointPct = normalizeEntryRange(
                    entry.field,
                    entry.lower_bound,
                    entry.upper_bound,
                    entry.point_estimate
                  );
                  return (
                    <tr key={`${entry.section}.${entry.field}`}>
                      <td className="py-2 pr-3 font-medium text-slate-800">
                        {entry.label}
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${style.badgeClass}`}
                        >
                          {style.label}
                        </span>
                      </td>
                      <td className="min-w-[140px] px-3 py-2">
                        <div className="relative h-2 w-full rounded bg-slate-100">
                          <div
                            className={`absolute top-0 h-2 rounded opacity-45 ${style.barClass}`}
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(4, rightPct - leftPct)}%`,
                            }}
                          />
                          <div
                            className="absolute -top-0.5 h-3 w-1 rounded bg-slate-900"
                            style={{ left: `calc(${pointPct}% - 2px)` }}
                          />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-[11px] tabular-nums text-slate-700">
                        [{entry.lower_bound} ·{" "}
                        <span className="font-semibold text-slate-900">
                          {entry.point_estimate}
                        </span>{" "}
                        · {entry.upper_bound}]
                      </td>
                      <td className="py-2 pl-2 text-right font-mono text-[11px] tabular-nums text-slate-700">
                        {Math.round(entry.confidence_score * 100)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {uqEntries.length > 8 && (
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
              <span className="flex items-center gap-1 text-[11px] text-slate-500">
                <AlertCircle className="h-3 w-3" />
                Intervals shrink when corroborated by high-confidence independent weak signals.
              </span>
              <button
                type="button"
                onClick={() => setShowAllIntervals((prev) => !prev)}
                className="font-medium text-indigo-600 hover:text-indigo-800"
              >
                {showAllIntervals
                  ? "Show top 8 parameters"
                  : `Show all ${uqEntries.length} quantitative parameters`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
