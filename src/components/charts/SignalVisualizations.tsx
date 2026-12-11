import { useState } from "react";
import type { AnalysisSuiteData, SignalTrend } from "../../types";

export const CLASSIFICATION_COLORS: Record<string, string> = {
  ai_capability: "#4f46e5",
  alignment_and_safety: "#059669",
  compute_and_hardware: "#0284c7",
  governance_and_policy: "#d97706",
  geopolitics_and_security: "#dc2626",
  economic_and_labor: "#7c3aed",
  general_weak_signal: "#64748b",
};

export function SignalClassificationChart({
  classifications,
}: {
  classifications: AnalysisSuiteData["signal_analysis"]["classifications"];
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const maxCount = Math.max(1, ...classifications.map((c) => c.count));

  if (classifications.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No classified signals available yet. Sync live feeds or ingest a signal to visualize classification distributions.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Signal Volume Share vs. Mean Relevance & Confidence [0.00–1.00]</span>
        <div className="flex items-center gap-4 font-mono">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-3 bg-indigo-600" /> Volume
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-3 bg-emerald-600" /> Relevance
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-3 bg-sky-500" /> Confidence
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        {classifications.map((c) => {
          const isHovered = hovered === c.classification;
          const color = CLASSIFICATION_COLORS[c.classification] ?? "#64748b";
          return (
            <div
              key={c.classification}
              onMouseEnter={() => setHovered(c.classification)}
              onMouseLeave={() => setHovered(null)}
              className={`rounded border px-3 py-2.5 transition-colors ${
                isHovered
                  ? "border-indigo-300 bg-indigo-50/30"
                  : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono font-semibold text-slate-900">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{c.classification}</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-slate-600">
                  n={c.count} ({c.share}%) · rel={c.mean_relevance.toFixed(2)} · conf=
                  {c.mean_confidence.toFixed(2)}
                  {c.linked_scenarios > 0 && ` · links=${c.linked_scenarios}`}
                </div>
              </div>

              <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                <div className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-[10px] text-slate-500">Volume</span>
                  <div className="h-2 flex-1 bg-slate-100">
                    <div
                      className="h-full bg-indigo-600"
                      style={{ width: `${Math.max(4, (c.count / maxCount) * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[10px] text-slate-500">Relevance</span>
                  <div className="h-2 flex-1 bg-slate-100">
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.max(3, c.mean_relevance * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-[10px] text-slate-500">Confidence</span>
                  <div className="h-2 flex-1 bg-slate-100">
                    <div
                      className="h-full bg-sky-500"
                      style={{ width: `${Math.max(3, c.mean_confidence * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SignalQuadrantScatter({
  points,
}: {
  points: AnalysisSuiteData["signal_analysis"]["scatter_points"];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState<string>("all");

  const classes = [...new Set(points.map((p) => p.classification))].sort();
  const visible =
    classFilter === "all"
      ? points
      : points.filter((p) => p.classification === classFilter);

  const selected =
    visible.find((p) => p.id === selectedId) ?? visible[0] ?? null;

  const width = 560;
  const height = 280;
  const padL = 44;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xPos = (conf: number) => padL + Math.max(0, Math.min(1, conf)) * plotW;
  const yPos = (rel: number) => padT + (1 - Math.max(0, Math.min(1, rel))) * plotH;

  if (points.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No signal points available for quadrant plotting.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">
          Relevance vs. Classifier Confidence Quadrant (hover or click any signal)
        </span>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
        >
          <option value="all">All classifications ({points.length})</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[420px] select-none"
          role="img"
          aria-label="Signal Relevance versus Confidence Scatter Plot"
        >
          {/* High-priority frontier quadrant shading */}
          <rect
            x={xPos(0.55)}
            y={yPos(1)}
            width={xPos(1) - xPos(0.55)}
            height={yPos(0.5) - yPos(1)}
            fill="#eef2ff"
            opacity="0.55"
          />

          {/* Gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
            <g key={tick}>
              <line
                x1={padL}
                y1={yPos(tick)}
                x2={width - padR}
                y2={yPos(tick)}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <line
                x1={xPos(tick)}
                y1={padT}
                x2={xPos(tick)}
                y2={height - padB}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={yPos(tick) + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {tick.toFixed(2)}
              </text>
              <text
                x={xPos(tick)}
                y={height - padB + 14}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          ))}

          {/* Quadrant threshold guides */}
          <line
            x1={xPos(0.55)}
            y1={padT}
            x2={xPos(0.55)}
            y2={height - padB}
            stroke="#94a3b8"
            strokeDasharray="4 3"
            strokeWidth="1"
          />
          <line
            x1={padL}
            y1={yPos(0.5)}
            x2={width - padR}
            y2={yPos(0.5)}
            stroke="#94a3b8"
            strokeDasharray="4 3"
            strokeWidth="1"
          />

          <text
            x={width - padR - 4}
            y={padT + 12}
            textAnchor="end"
            className="fill-indigo-700 font-sans text-[9px] font-medium"
          >
            High-Impact Evidence Quadrant
          </text>

          {/* Axis labels */}
          <text
            x={padL + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-600 font-sans text-[10px]"
          >
            Classification Confidence Score
          </text>
          <text
            x={12}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 12 ${padT + plotH / 2})`}
            className="fill-slate-600 font-sans text-[10px]"
          >
            Domain Relevance Score
          </text>

          {/* Signal dots */}
          {visible.map((p) => {
            const cx = xPos(p.confidence_score);
            const cy = yPos(p.relevance_score);
            const color = CLASSIFICATION_COLORS[p.classification] ?? "#64748b";
            const active = selected?.id === p.id;
            const r = active ? 6.5 : p.linked_scenarios > 0 ? 5.2 : 4.2;
            return (
              <circle
                key={p.id}
                cx={cx}
                cy={cy}
                r={r}
                fill={color}
                fillOpacity={active ? 1 : 0.82}
                stroke={active ? "#0f172a" : "#ffffff"}
                strokeWidth={active ? 1.8 : 1}
                className="cursor-pointer transition-opacity"
                onMouseEnter={() => setSelectedId(p.id)}
                onClick={() => setSelectedId(p.id)}
              />
            );
          })}
        </svg>
      </div>

      {selected && (
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <div className="font-medium text-slate-900">{selected.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600 tabular-nums">
            <span>{selected.classification}</span>
            <span aria-hidden="true">·</span>
            <span>source={selected.source_name}</span>
            <span aria-hidden="true">·</span>
            <span>rel={selected.relevance_score.toFixed(3)}</span>
            <span aria-hidden="true">·</span>
            <span>conf={selected.confidence_score.toFixed(3)}</span>
            {selected.linked_scenarios > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-indigo-700">
                  linked to {selected.linked_scenarios} scenario(s)
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function SignalTrendsChart({ trends }: { trends: SignalTrend[] }) {
  if (trends.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No validated AI/AGI/ASI trends detected yet.
      </div>
    );
  }

  const top = trends.slice(0, 10);
  const maxSignals = Math.max(1, ...top.map((t) => t.signal_count));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Validated AI/AGI/ASI Concept Convergence & Validation Scores</span>
        <span className="font-mono">Top {top.length} validated concepts</span>
      </div>
      {top.map((t) => {
        const domain = t.domain_dimension ?? t.classifications[0] ?? "ai_capability";
        const color = CLASSIFICATION_COLORS[domain] ?? "#4f46e5";
        const pct = Math.max(6, (t.signal_count / maxSignals) * 100);
        const valScore =
          typeof t.validation_score === "number" ? t.validation_score : t.mean_relevance;
        return (
          <div key={t.concept_id ?? t.topic} className="space-y-1 text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <div className="truncate font-medium text-slate-900">
                {t.topic}{" "}
                <span className="font-mono text-[11px] font-normal text-slate-500">
                  · {domain}
                </span>
              </div>
              <div className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                {t.signal_count} sig
                {typeof t.source_count === "number" ? ` · ${t.source_count} src` : ""}
                {` · val=${valScore.toFixed(2)}`}
              </div>
            </div>
            <div className="relative h-2.5 w-full bg-slate-100">
              <div
                className="h-full"
                style={{ width: `${pct}%`, backgroundColor: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SignalSourceTimelineChart({
  sources,
  timeline,
}: {
  sources: AnalysisSuiteData["signal_analysis"]["source_breakdown"];
  timeline: AnalysisSuiteData["signal_analysis"]["timeline"];
}) {
  const topSources = sources.slice(0, 8);
  const maxSrc = Math.max(1, ...topSources.map((s) => s.count));
  const maxDay = Math.max(1, ...timeline.map((d) => d.count));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div>
        <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500">
          <span className="font-medium text-slate-700">Top Signal Sources by Volume & Relevance</span>
          <span className="font-mono">{sources.length} active sources</span>
        </div>
        {topSources.length === 0 ? (
          <div className="text-xs text-slate-500">No sources recorded.</div>
        ) : (
          <div className="space-y-2">
            {topSources.map((s) => (
              <div key={s.source_name} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-slate-800">{s.source_name}</span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                    {s.count} ({s.share}%) · rel={s.mean_relevance.toFixed(2)}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100">
                  <div
                    className="h-full bg-slate-700"
                    style={{ width: `${Math.max(4, (s.count / maxSrc) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500">
          <span className="font-medium text-slate-700">Signal Temporal Velocity (by Date)</span>
          <span className="font-mono">Last {timeline.length} active dates</span>
        </div>
        {timeline.length === 0 ? (
          <div className="text-xs text-slate-500">No dated signals available.</div>
        ) : (
          <div className="flex h-44 items-end gap-1.5 border-b border-l border-slate-200 px-3 pt-4 pb-2">
            {timeline.map((pt) => {
              const heightPct = Math.max(10, (pt.count / maxDay) * 100);
              return (
                <div
                  key={pt.date}
                  className="group flex flex-1 flex-col items-center justify-end gap-1"
                  title={`${pt.date}: ${pt.count} signals, mean relevance ${pt.mean_relevance.toFixed(2)}`}
                >
                  <span className="font-mono text-[10px] tabular-nums text-slate-600">
                    {pt.count}
                  </span>
                  <div
                    className="w-full max-w-[24px] bg-indigo-600 transition-opacity group-hover:opacity-80"
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="font-mono text-[9px] tabular-nums text-slate-400">
                    {pt.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
