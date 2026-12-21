import { useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisSuiteData, SignalTrend } from "../../types";
import {
  buildClusterSyndicationView,
  computeDirectionalPolaritySummary,
  computeSignalPhaseSpaceLayout,
  computeSourceIndependenceMatrix,
  DEFAULT_SIGNAL_PHASE_SPACE_FILTER,
  extractResidualTriageItems,
  filterSignalPhaseSpaceData,
  formatSignalDimensionValue,
  loadStoredSignalPhaseSpaceConfig,
  REVIEW_TIER_PALETTE,
  SIGNAL_DIMENSION_CATALOG,
  SIGNAL_DIMENSION_META_BY_KEY,
  SIGNAL_PHASE_SPACE_STORAGE_KEY,
  type SignalColorBy,
  type SignalDimensionKey,
  type SignalPhaseSpaceConfig,
  type SignalPhaseSpaceDatum,
  type SignalPhaseSpaceFilter,
} from "../../utils/signalPhaseSpaceCatalog.ts";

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

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function exportSvgElement(svgEl: SVGSVGElement | null, format: "svg" | "png", filenameBase: string): void {
  if (!svgEl) return;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  const viewBox = svgEl.viewBox.baseVal;
  const w = viewBox && viewBox.width > 0 ? viewBox.width : svgEl.clientWidth || 680;
  const h = viewBox && viewBox.height > 0 ? viewBox.height : svgEl.clientHeight || 340;
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));

  // Prepend solid white background for crisp standalone SVG/PNG export
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(w));
  bg.setAttribute("height", String(h));
  bg.setAttribute("fill", "#ffffff");
  clone.insertBefore(bg, clone.firstChild);

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(clone);

  if (format === "svg") {
    const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filenameBase}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }

  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${filenameBase}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(svgUrl);
  };
  img.onerror = () => {
    URL.revokeObjectURL(svgUrl);
  };
  img.src = svgUrl;
}

export function SignalPhaseSpaceChart({
  data,
}: {
  data: SignalPhaseSpaceDatum[];
}) {
  const [config, setConfig] = useState<SignalPhaseSpaceConfig>(() =>
    loadStoredSignalPhaseSpaceConfig()
  );
  const [filter, setFilter] = useState<SignalPhaseSpaceFilter>(
    DEFAULT_SIGNAL_PHASE_SPACE_FILTER
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SIGNAL_PHASE_SPACE_STORAGE_KEY,
        JSON.stringify(config)
      );
    } catch {
      // ignore storage errors
    }
  }, [config]);

  const filtered = useMemo(
    () => filterSignalPhaseSpaceData(data, filter),
    [data, filter]
  );

  const layout = useMemo(
    () =>
      computeSignalPhaseSpaceLayout(filtered, {
        xKey: config.xKey,
        yKey: config.yKey,
        sizeKey: config.sizeKey,
        colorBy: config.colorBy,
        width: 720,
        height: 360,
      }),
    [filtered, config]
  );

  const selected = useMemo(() => {
    if (!selectedId) return null;
    return layout.points.find((p) => p.datum.id === selectedId) ?? null;
  }, [layout.points, selectedId]);

  const xMeta = SIGNAL_DIMENSION_META_BY_KEY[config.xKey];
  const yMeta = SIGNAL_DIMENSION_META_BY_KEY[config.yKey];
  const sizeMeta = SIGNAL_DIMENSION_META_BY_KEY[config.sizeKey];

  const handleResetFilters = () => {
    setFilter(DEFAULT_SIGNAL_PHASE_SPACE_FILTER);
  };

  if (data.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No signals available for Signal Phase Space exploration.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Axis / Encoding controls + Export */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">X-Axis</span>
            <select
              value={config.xKey}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  xKey: e.target.value as SignalDimensionKey,
                }))
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              {SIGNAL_DIMENSION_CATALOG.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Y-Axis</span>
            <select
              value={config.yKey}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  yKey: e.target.value as SignalDimensionKey,
                }))
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              {SIGNAL_DIMENSION_CATALOG.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Bubble Size</span>
            <select
              value={config.sizeKey}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  sizeKey: e.target.value as SignalDimensionKey,
                }))
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              {SIGNAL_DIMENSION_CATALOG.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Color By</span>
            <select
              value={config.colorBy}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  colorBy: e.target.value as SignalColorBy,
                }))
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value="classification">Domain Class</option>
              <option value="review_tier">Review Tier</option>
              <option value="independence_group">Independence Group</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              exportSvgElement(
                svgRef.current,
                "svg",
                `oasios-signal-phase-space-${config.xKey}-vs-${config.yKey}`
              )
            }
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Export SVG
          </button>
          <button
            type="button"
            onClick={() =>
              exportSvgElement(
                svgRef.current,
                "png",
                `oasios-signal-phase-space-${config.xKey}-vs-${config.yKey}`
              )
            }
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Export PNG
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={filter.excludeResidual}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, excludeResidual: e.target.checked }))
            }
            className="rounded border-slate-300"
          />
          <span>Exclude general_weak_signal</span>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={filter.excludeUnverified}
            onChange={(e) =>
              setFilter((prev) => ({
                ...prev,
                excludeUnverified: e.target.checked,
              }))
            }
            className="rounded border-slate-300"
          />
          <span>Exclude unverified</span>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={filter.linkedOnly}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, linkedOnly: e.target.checked }))
            }
            className="rounded border-slate-300"
          />
          <span>Linked-only</span>
        </label>
        <label className="inline-flex items-center gap-1">
          <span className="text-slate-500">Min rel</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={filter.minRelevance}
            onChange={(e) =>
              setFilter((prev) => ({
                ...prev,
                minRelevance: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
              }))
            }
            className="w-14 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px]"
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span className="text-slate-500">Min conf</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={filter.minConfidence}
            onChange={(e) =>
              setFilter((prev) => ({
                ...prev,
                minConfidence: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
              }))
            }
            className="w-14 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px]"
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span className="text-slate-500">From</span>
          <input
            type="date"
            value={filter.dateFrom}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, dateFrom: e.target.value }))
            }
            className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px]"
          />
        </label>
        <label className="inline-flex items-center gap-1">
          <span className="text-slate-500">To</span>
          <input
            type="date"
            value={filter.dateTo}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, dateTo: e.target.value }))
            }
            className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px]"
          />
        </label>
        <button
          type="button"
          onClick={handleResetFilters}
          className="ml-auto font-medium text-indigo-700 hover:underline"
        >
          Reset
        </button>
        <span className="font-mono text-slate-500 tabular-nums">
          {filtered.length}/{data.length} shown
        </span>
      </div>

      {/* Main SVG Plot */}
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white p-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-auto w-full min-w-[520px] select-none"
          role="img"
          aria-label={`Signal Phase Space: ${xMeta.label} vs ${yMeta.label}`}
        >
          {/* Title inside SVG for clean export */}
          <text
            x={layout.padL}
            y={13}
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontSize="10"
            fontWeight="600"
            fill="#0f172a"
          >
            {yMeta.shortLabel} vs. {xMeta.shortLabel} (size: {sizeMeta.shortLabel}, n=
            {filtered.length})
          </text>

          {/* Gridlines & Ticks */}
          {layout.yTicks.map((t, i) => (
            <g key={`yt-${i}`}>
              <line
                x1={layout.padL}
                y1={t.pos}
                x2={layout.width - layout.padR}
                y2={t.pos}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={layout.padL - 7}
                y={t.pos + 3}
                textAnchor="end"
                fontFamily="ui-monospace, monospace"
                fontSize="9"
                fill="#64748b"
              >
                {t.label}
              </text>
            </g>
          ))}
          {layout.xTicks.map((t, i) => (
            <g key={`xt-${i}`}>
              <line
                x1={t.pos}
                y1={layout.padT}
                x2={t.pos}
                y2={layout.height - layout.padB}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={t.pos}
                y={layout.height - layout.padB + 14}
                textAnchor="middle"
                fontFamily="ui-monospace, monospace"
                fontSize="9"
                fill="#64748b"
              >
                {t.label}
              </text>
            </g>
          ))}

          {/* Axes border */}
          <rect
            x={layout.padL}
            y={layout.padT}
            width={layout.plotW}
            height={layout.plotH}
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1"
          />

          {/* Axis labels */}
          <text
            x={layout.padL + layout.plotW / 2}
            y={layout.height - 8}
            textAnchor="middle"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontSize="10.5"
            fill="#334155"
          >
            {xMeta.label} {xMeta.unit}
          </text>
          <text
            x={14}
            y={layout.padT + layout.plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${layout.padT + layout.plotH / 2})`}
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fontSize="10.5"
            fill="#334155"
          >
            {yMeta.label} {yMeta.unit}
          </text>

          {/* Bubbles */}
          {layout.points.map((pt) => {
            const active = selectedId === pt.datum.id;
            return (
              <circle
                key={pt.datum.id}
                cx={pt.cx}
                cy={pt.cy}
                r={active ? pt.r + 2 : pt.r}
                fill={pt.color}
                fillOpacity={active ? 0.96 : 0.72}
                stroke={active ? "#0f172a" : "#ffffff"}
                strokeWidth={active ? 2 : 1}
                className="cursor-pointer transition-opacity"
                onClick={() => setSelectedId(pt.datum.id)}
              >
                <title>
                  {pt.datum.title} ({xMeta.shortLabel}=
                  {formatSignalDimensionValue(pt.xVal, config.xKey)},{" "}
                  {yMeta.shortLabel}=
                  {formatSignalDimensionValue(pt.yVal, config.yKey)})
                </title>
              </circle>
            );
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
        {layout.colorLegend.slice(0, 12).map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span className="font-mono text-[10px]">{item.label}</span>
            <span className="text-slate-400">({item.count})</span>
          </span>
        ))}
        {layout.colorLegend.length > 12 && (
          <span className="text-[10px] text-slate-400">
            +{layout.colorLegend.length - 12} more groups
          </span>
        )}
      </div>

      {/* Inline Detail Card */}
      {selected ? (
        <div className="rounded-md border border-indigo-200 bg-indigo-50/40 p-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-900">
                {selected.datum.title}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-slate-600 tabular-nums">
                <span>{selected.datum.classification}</span>
                <span>·</span>
                <span>{selected.datum.source_display_name}</span>
                <span>·</span>
                <span>
                  tier={selected.datum.review_tier} (
                  {selected.datum.review_weight.toFixed(2)}x)
                </span>
                <span>·</span>
                <span>group={selected.datum.independence_group}</span>
                {selected.datum.date_iso && (
                  <>
                    <span>·</span>
                    <span>
                      date={selected.datum.date_iso} ({selected.datum.signal_age_days}d)
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isSafeHttpUrl(selected.datum.source_url) && (
                <a
                  href={selected.datum.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-slate-50"
                >
                  Open Source
                </a>
              )}
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="text-[11px] text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-3 border-t border-indigo-100 pt-2.5 md:grid-cols-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Coordinates &amp; Linkage
              </div>
              <div className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-700 tabular-nums">
                <div>
                  {xMeta.shortLabel}:{" "}
                  {formatSignalDimensionValue(selected.xVal, config.xKey)}
                </div>
                <div>
                  {yMeta.shortLabel}:{" "}
                  {formatSignalDimensionValue(selected.yVal, config.yKey)}
                </div>
                <div>
                  {sizeMeta.shortLabel}:{" "}
                  {formatSignalDimensionValue(selected.sizeVal, config.sizeKey)}
                </div>
                <div>
                  Linked scenarios: {selected.datum.linked_scenario_count}
                  {selected.datum.linked_scenario_ids.length > 0 && (
                    <span className="text-slate-500">
                      {" "}
                      ({selected.datum.linked_scenario_ids.slice(0, 4).join(", ")}
                      {selected.datum.linked_scenario_ids.length > 4 ? "…" : ""})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Event Cluster Members ({selected.datum.cluster_member_ids.length})
              </div>
              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-700">
                {selected.datum.cluster_member_titles.slice(0, 4).map((t, i) => (
                  <li key={`${selected.datum.cluster_member_ids[i] ?? i}`} className="truncate">
                    • {t}
                  </li>
                ))}
                {selected.datum.cluster_member_titles.length > 4 && (
                  <li className="text-[10px] text-slate-500">
                    +{selected.datum.cluster_member_titles.length - 4} more members
                  </li>
                )}
              </ul>
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Directional Profile
              </div>
              {selected.datum.signal.direction_profile ? (
                <div className="mt-1 space-y-1 text-[11px] text-slate-700">
                  <div className="font-mono">
                    overall={" "}
                    <span
                      className={
                        selected.datum.signal.direction_profile.overall_polarity ===
                        "positive"
                          ? "font-semibold text-emerald-700"
                          : selected.datum.signal.direction_profile.overall_polarity ===
                              "negative"
                            ? "font-semibold text-rose-700"
                            : "text-slate-600"
                      }
                    >
                      {selected.datum.signal.direction_profile.overall_polarity}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Object.values(
                      selected.datum.signal.direction_profile.dimensions
                    )
                      .slice(0, 5)
                      .map((dim) => (
                        <span
                          key={dim.dimension}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px]"
                        >
                          {dim.dimension}:{dim.direction === "positive" ? "+" : dim.direction === "negative" ? "−" : "0"}
                          {dim.strength.toFixed(1)}
                        </span>
                      ))}
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-[11px] text-slate-500">
                  No directional profile attached.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
          Click any point in the Signal Phase Space to inspect its URL, review tier, cluster members, directional profile, and linked scenarios.
        </div>
      )}
    </div>
  );
}

export function SourceIndependenceMatrixChart({
  data,
}: {
  data: SignalPhaseSpaceDatum[];
}) {
  const rows = useMemo(() => computeSourceIndependenceMatrix(data), [data]);
  const [hoveredSource, setHoveredSource] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No source data available.
      </div>
    );
  }

  const maxCount = Math.max(1, ...rows.map((r) => r.count));
  const width = 680;
  const height = 240;
  const padL = 54;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xPos = (cnt: number) => padL + (cnt / maxCount) * plotW;
  const yBaseFor = (w: number) =>
    padT + (1 - Math.max(0, Math.min(1, (w - 0.35) / 0.8))) * plotH;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Source-Independence vs. Volume Matrix (spot over-represented unverified feeds at a glance)
        </span>
        <span className="font-mono text-rose-700">
          {rows.filter((r) => r.over_represented_unverified).length} over-represented unverified
        </span>
      </div>

      <div className="overflow-x-auto rounded border border-slate-200 bg-white p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[480px]"
          role="img"
          aria-label="Source Independence vs Volume Matrix"
        >
          {/* Danger zone shading: high volume + unverified weight */}
          <rect
            x={padL + plotW * 0.35}
            y={yBaseFor(0.75)}
            width={plotW * 0.65}
            height={height - padB - yBaseFor(0.75)}
            fill="#ffe4e6"
            opacity="0.45"
          />
          {[0.45, 0.65, 1.05].map((wt) => (
            <g key={wt}>
              <line
                x1={padL}
                y1={yBaseFor(wt)}
                x2={width - padR}
                y2={yBaseFor(wt)}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={yBaseFor(wt) + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {wt.toFixed(2)}x
              </text>
            </g>
          ))}
          <text
            x={padL + plotW / 2}
            y={height - 8}
            textAnchor="middle"
            className="fill-slate-600 text-[10px]"
          >
            Signal Volume (count per source)
          </text>
          <text
            x={width - padR - 4}
            y={height - padB - 6}
            textAnchor="end"
            className="fill-rose-700 text-[9px] font-medium"
          >
            Unverified Concentration Zone
          </text>
          {rows.map((r, idx) => {
            const jitterY = ((idx % 5) - 2) * 5;
            const cy = Math.max(padT + 8, Math.min(height - padB - 8, yBaseFor(r.review_weight) + jitterY));
            const cx = xPos(r.count);
            const active = hoveredSource === r.source_name;
            return (
              <circle
                key={r.source_name}
                cx={cx}
                cy={cy}
                r={active ? 8 : Math.max(4.5, Math.min(11, 3.5 + Math.sqrt(r.group_signal_count) * 1.4))}
                fill={REVIEW_TIER_PALETTE[r.review_tier]}
                fillOpacity={active ? 0.95 : 0.72}
                stroke={r.over_represented_unverified ? "#881337" : "#ffffff"}
                strokeWidth={r.over_represented_unverified ? 2.2 : 1}
                onMouseEnter={() => setHoveredSource(r.source_name)}
                onMouseLeave={() => setHoveredSource(null)}
                className="cursor-pointer"
              >
                <title>
                  {r.source_name}: n={r.count} ({r.share_pct}%), weight={r.review_weight}x, group={r.independence_group} ({r.group_signal_count} total)
                </title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div className="max-h-60 overflow-y-auto rounded border border-slate-200">
        <table className="w-full text-left text-[11px]">
          <thead className="sticky top-0 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-2.5 py-1.5">Source</th>
              <th className="px-2.5 py-1.5">Independence Group</th>
              <th className="px-2.5 py-1.5">Tier / Wt</th>
              <th className="px-2.5 py-1.5 text-right">Volume</th>
              <th className="px-2.5 py-1.5 text-right">Group n</th>
              <th className="px-2.5 py-1.5 text-right">Rel</th>
              <th className="px-2.5 py-1.5">Diagnostic</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((r) => (
              <tr
                key={r.source_name}
                className={
                  hoveredSource === r.source_name
                    ? "bg-indigo-50/40"
                    : r.over_represented_unverified
                      ? "bg-rose-50/40"
                      : ""
                }
                onMouseEnter={() => setHoveredSource(r.source_name)}
                onMouseLeave={() => setHoveredSource(null)}
              >
                <td className="px-2.5 py-1.5 font-mono text-slate-900">
                  {r.source_name}
                </td>
                <td className="px-2.5 py-1.5 font-mono text-slate-600">
                  {r.independence_group}
                </td>
                <td className="px-2.5 py-1.5 font-mono">
                  {r.review_weight.toFixed(2)}x
                </td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                  {r.count} ({r.share_pct}%)
                </td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                  {r.group_signal_count}
                </td>
                <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                  {r.mean_relevance.toFixed(2)}
                </td>
                <td className="px-2.5 py-1.5">
                  {r.over_represented_unverified ? (
                    <span className="font-medium text-rose-700">
                      Over-rep. unverified
                    </span>
                  ) : r.is_unverified ? (
                    <span className="text-amber-700">Unverified</span>
                  ) : (
                    <span className="text-emerald-700">Verified tier</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DirectionalPolarityChart({
  data,
}: {
  data: SignalPhaseSpaceDatum[];
}) {
  const rows = useMemo(() => computeDirectionalPolaritySummary(data), [data]);

  if (rows.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No directional polarity annotations attached to the current signal corpus yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Directional Polarity Distribution across Ontology Dimensions (net signed pull: −1.0 to +1.0)
        </span>
        <div className="flex items-center gap-3 font-mono">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-rose-500" /> Away / Negative
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 bg-emerald-600" /> Toward / Positive
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {rows.map((r) => {
          const pct = Math.min(100, Math.abs(r.mean_signed_strength) * 100);
          const isPos = r.mean_signed_strength >= 0;
          return (
            <div
              key={r.dimension}
              className="rounded border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono font-semibold text-slate-900">
                  {r.dimension}
                  <span className="ml-2 font-sans text-[10px] font-normal text-slate-400">
                    {r.section}
                  </span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-slate-600">
                  +{r.positive_count} / −{r.negative_count} / 0:{r.neutral_count} ·
                  mean={r.mean_signed_strength >= 0 ? "+" : ""}
                  {r.mean_signed_strength.toFixed(2)}
                </div>
              </div>
              <div className="mt-1.5 grid grid-cols-2 items-center gap-0">
                <div className="flex h-2.5 justify-end bg-slate-100">
                  {!isPos && (
                    <div
                      className="h-full bg-rose-500"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  )}
                </div>
                <div className="flex h-2.5 justify-start border-l border-slate-400 bg-slate-100">
                  {isPos && r.mean_signed_strength > 0 && (
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ClusterSyndicationViewer({
  data,
  clusteringSummary,
}: {
  data: SignalPhaseSpaceDatum[];
  clusteringSummary?: AnalysisSuiteData["signal_analysis"]["event_clustering"];
}) {
  const view = useMemo(
    () => buildClusterSyndicationView(data, clusteringSummary),
    [data, clusteringSummary]
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const signalById = useMemo(() => {
    const m = new Map<string, SignalPhaseSpaceDatum>();
    for (const d of data) m.set(d.id, d);
    return m;
  }, [data]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">
            Multi-Source Clusters
          </div>
          <div className="font-mono text-base font-semibold tabular-nums text-indigo-700">
            {view.multi_source_clusters.length}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">
            Syndicated Signals
          </div>
          <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
            {view.syndicated_signal_count}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">
            Isolated Singletons
          </div>
          <div className="font-mono text-base font-semibold tabular-nums text-slate-700">
            {view.singleton_count}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">
            Compression Ratio
          </div>
          <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
            {view.compression_ratio.toFixed(2)}x
          </div>
        </div>
      </div>

      {view.multi_source_clusters.length === 0 ? (
        <div className="rounded border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
          All {view.singleton_count} signals are isolated singletons — no multi-source syndicated event clusters detected yet.
        </div>
      ) : (
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {view.multi_source_clusters.map((cluster) => {
            const open = expandedId === cluster.event_cluster_id;
            return (
              <div
                key={cluster.event_cluster_id}
                className="rounded border border-slate-200 bg-white px-3 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">
                      {cluster.canonical_title}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                      {cluster.primary_classification} ·{" "}
                      {cluster.signal_count} signals ·{" "}
                      {cluster.source_multiplicity} src (
                      {cluster.independent_source_multiplicity} indep. groups) ·
                      max rel={cluster.max_relevance.toFixed(2)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedId(open ? null : cluster.event_cluster_id)
                    }
                    className="text-[11px] font-medium text-indigo-700 hover:underline"
                  >
                    {open ? "Hide members" : "Show members"}
                  </button>
                </div>
                {open && (
                  <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-700">
                    <div className="font-mono text-[10px] text-slate-500">
                      Sources: {cluster.source_names.join(", ")} · Groups:{" "}
                      {cluster.independence_groups.join(", ")}
                    </div>
                    {cluster.signal_ids.map((id) => {
                      const d = signalById.get(id);
                      return (
                        <div key={id} className="flex items-center justify-between gap-2">
                          <span className="truncate">• {d?.title ?? id}</span>
                          <span className="shrink-0 font-mono text-[10px] text-slate-500">
                            {d?.source_name ?? ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ResidualTriagePanel({
  data,
}: {
  data: SignalPhaseSpaceDatum[];
}) {
  const allItems = useMemo(() => extractResidualTriageItems(data), [data]);
  const [bandFilter, setBandFilter] = useState<"all" | "near_gate" | "mid" | "low">(
    "all"
  );

  const visible = useMemo(
    () =>
      bandFilter === "all"
        ? allItems
        : allItems.filter((i) => i.gate_proximity_band === bandFilter),
    [allItems, bandFilter]
  );

  const nearCount = allItems.filter((i) => i.gate_proximity_band === "near_gate").length;
  const midCount = allItems.filter((i) => i.gate_proximity_band === "mid").length;
  const lowCount = allItems.filter((i) => i.gate_proximity_band === "low").length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-[11px] text-slate-500">
          Residual (<span className="font-mono">general_weak_signal</span>) triage near the AI-context gate for auditing classifier false negatives/positives.
        </div>
        <div className="flex flex-wrap gap-1 rounded bg-slate-100 p-0.5 text-[11px]">
          {(
            [
              ["all", `All (${allItems.length})`],
              ["near_gate", `Near gate (${nearCount})`],
              ["mid", `Mid (${midCount})`],
              ["low", `Low (${lowCount})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setBandFilter(k)}
              className={`rounded px-2 py-0.5 font-medium ${
                bandFilter === k
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
          No residual <span className="font-mono">general_weak_signal</span> items in this proximity band.
        </div>
      ) : (
        <div className="max-h-80 overflow-y-auto rounded border border-slate-200">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-2.5 py-1.5">Band</th>
                <th className="px-2.5 py-1.5">Signal / Source</th>
                <th className="px-2.5 py-1.5 text-right">Rel / Conf</th>
                <th className="px-2.5 py-1.5">Top Candidate</th>
                <th className="px-2.5 py-1.5">Matched Keywords</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {visible.map((item) => (
                <tr key={item.datum.id} className="align-top">
                  <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                    <span
                      className={
                        item.gate_proximity_band === "near_gate"
                          ? "font-semibold text-amber-700"
                          : item.gate_proximity_band === "mid"
                            ? "text-sky-700"
                            : "text-slate-500"
                      }
                    >
                      {item.gate_proximity_band}
                    </span>
                  </td>
                  <td className="px-2.5 py-1.5">
                    <div className="font-medium text-slate-900">
                      {isSafeHttpUrl(item.datum.source_url) ? (
                        <a
                          href={item.datum.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-indigo-700 hover:underline"
                        >
                          {item.datum.title}
                        </a>
                      ) : (
                        item.datum.title
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {item.datum.source_name} · {item.datum.review_tier}
                    </div>
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {item.datum.relevance_score.toFixed(2)} /{" "}
                    {item.datum.confidence_score.toFixed(2)}
                  </td>
                  <td className="px-2.5 py-1.5 font-mono text-[10px] text-slate-700">
                    {item.top_domain_candidate
                      ? `${item.top_domain_candidate.domain} (${item.top_domain_candidate.score.toFixed(2)})`
                      : "—"}
                  </td>
                  <td className="px-2.5 py-1.5 text-[10px] text-slate-600">
                    {item.matched_keywords.length > 0
                      ? item.matched_keywords.join(", ")
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

