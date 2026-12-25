import { useMemo, useState } from "react";
import type {
  AnalysisSuiteData,
  CustomPhaseSpaceConfig,
  NumericScenarioParameterKey,
  PhaseSpacePoint,
  ScenarioParameterKey,
} from "../../types";
import {
  buildPhaseSpaceSizeScale,
  computePhaseSpaceLayout,
  formatCategoryLabel,
  formatNumericValue,
  formatShortCategoryLabel,
  formatSignalInfluenceTag,
  getParameterMeta,
  NUMERIC_SCENARIO_PARAMETERS,
  SCENARIO_PARAMETER_CATALOG,
} from "../../utils/phaseSpaceCatalog";

export function OntologyRadarChart({
  profiles,
  methodCounts,
}: {
  profiles: AnalysisSuiteData["scenario_analysis"]["parameter_profiles"];
  methodCounts?: {
    speculative: number;
    evidence_based: number;
    genetic: number;
    multi_asi?: number;
  };
}) {
  const dims = profiles.filter((p) => p.normalized);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (dims.length < 3) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        Insufficient normalized ontology dimensions for radar projection.
      </div>
    );
  }

  const specActive = methodCounts ? methodCounts.speculative > 0 : true;
  const evActive = methodCounts ? methodCounts.evidence_based > 0 : true;
  const genActive = methodCounts
    ? methodCounts.genetic > 0
    : dims.some((d) => (d.genetic?.mean ?? 0) > 0);
  const multiAsiActive = methodCounts
    ? (methodCounts.multi_asi ?? 0) > 0
    : dims.some((d) => (d.multi_asi?.mean ?? 0) > 0);

  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 112;
  const levels = [0.25, 0.5, 0.75, 1.0];

  const pointAt = (idx: number, val: number) => {
    const angle = (Math.PI * 2 * idx) / dims.length - Math.PI / 2;
    const r = Math.max(0, Math.min(1, val)) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const toPolygon = (extractor: (d: (typeof dims)[number]) => number) =>
    dims
      .map((d, i) => {
        const pt = pointAt(i, extractor(d));
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(" ");

  const specPoly = toPolygon((d) => d.speculative.mean);
  const evPoly = toPolygon((d) => d.evidence_based.mean);
  const genPoly = toPolygon((d) => d.genetic?.mean ?? 0);
  const multiAsiPoly = toPolygon((d) => d.multi_asi?.mean ?? 0);
  const activeDim = hoveredIdx !== null ? dims[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>8-Dimension Normalized Trajectory Mean Profile [0.00–1.00]</span>
        <div className="flex flex-wrap items-center gap-4 font-mono">
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            <span className="inline-block h-2.5 w-2.5 border border-slate-600 bg-slate-500/25" />
            Speculative{methodCounts ? ` (n=${methodCounts.speculative})` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5 text-indigo-700">
            <span className="inline-block h-2.5 w-2.5 border border-indigo-600 bg-indigo-600/25" />
            Evidence-Based{methodCounts ? ` (n=${methodCounts.evidence_based})` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700">
            <span className="inline-block h-2.5 w-2.5 border border-amber-600 bg-amber-500/25" />
            Genetic{methodCounts ? ` (n=${methodCounts.genetic})` : ""}
          </span>
          {(multiAsiActive || (methodCounts && (methodCounts.multi_asi ?? 0) > 0)) && (
            <span className="inline-flex items-center gap-1.5 text-violet-700">
              <span className="inline-block h-2.5 w-2.5 border border-violet-600 bg-violet-500/25" />
              Multi-ASI{methodCounts ? ` (n=${methodCounts.multi_asi ?? 0})` : ""}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="h-auto w-full max-w-[330px] shrink-0 select-none"
          role="img"
          aria-label="8-Dimension Ontology Radar Chart"
        >
          {levels.map((lv) => {
            const ring = dims
              .map((_, i) => {
                const pt = pointAt(i, lv);
                return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
              })
              .join(" ");
            return (
              <polygon
                key={lv}
                points={ring}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="1"
              />
            );
          })}

          {dims.map((d, i) => {
            const outer = pointAt(i, 1.0);
            const labelPt = pointAt(i, 1.22);
            const anchor =
              Math.abs(labelPt.x - cx) < 10
                ? "middle"
                : labelPt.x > cx
                ? "start"
                : "end";
            return (
              <g key={d.key}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />
                <text
                  x={labelPt.x}
                  y={labelPt.y + 3}
                  textAnchor={anchor}
                  className={`cursor-pointer font-sans text-[9.5px] ${
                    hoveredIdx === i
                      ? "fill-indigo-700 font-semibold"
                      : "fill-slate-600"
                  }`}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  {d.short_label}
                </text>
              </g>
            );
          })}

          {specActive && (
            <polygon
              points={specPoly}
              fill="#64748b"
              fillOpacity="0.16"
              stroke="#475569"
              strokeWidth="1.75"
            />
          )}
          {evActive && (
            <polygon
              points={evPoly}
              fill="#4f46e5"
              fillOpacity="0.2"
              stroke="#4f46e5"
              strokeWidth="2"
            />
          )}
          {genActive && (
            <polygon
              points={genPoly}
              fill="#d97706"
              fillOpacity="0.2"
              stroke="#d97706"
              strokeWidth="2"
            />
          )}
          {multiAsiActive && (
            <polygon
              points={multiAsiPoly}
              fill="#7c3aed"
              fillOpacity="0.16"
              stroke="#7c3aed"
              strokeWidth="2"
            />
          )}

          {dims.map((d, i) => {
            const ptEv = pointAt(i, d.evidence_based.mean);
            const ptSpec = pointAt(i, d.speculative.mean);
            const ptGen = pointAt(i, d.genetic?.mean ?? 0);
            const ptMa = pointAt(i, d.multi_asi?.mean ?? 0);
            return (
              <g
                key={d.key}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {specActive && <circle cx={ptSpec.x} cy={ptSpec.y} r={3} fill="#475569" />}
                {evActive && <circle cx={ptEv.x} cy={ptEv.y} r={3.5} fill="#4f46e5" />}
                {genActive && <circle cx={ptGen.x} cy={ptGen.y} r={3.5} fill="#d97706" />}
                {multiAsiActive && <circle cx={ptMa.x} cy={ptMa.y} r={3.5} fill="#7c3aed" />}
              </g>
            );
          })}
        </svg>

        <div className="w-full flex-1 space-y-2 text-xs">
          {activeDim ? (
            <div className="rounded border border-indigo-200 bg-indigo-50/40 p-3">
              <div className="font-semibold text-slate-900">{activeDim.label}</div>
              <div
                className={`mt-2 grid grid-cols-1 gap-2 font-mono text-[11px] tabular-nums ${
                  multiAsiActive ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"
                }`}
              >
                <div>
                  <div className="text-slate-500">Speculative Mean</div>
                  <div className="font-semibold text-slate-800">
                    {specActive
                      ? `${activeDim.speculative.mean.toFixed(3)} (sd ${activeDim.speculative.std_dev.toFixed(3)})`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-indigo-700">Evidence-Based Mean</div>
                  <div className="font-semibold text-indigo-800">
                    {evActive
                      ? `${activeDim.evidence_based.mean.toFixed(3)} (sd ${activeDim.evidence_based.std_dev.toFixed(3)})`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-amber-700">Genetic Mean</div>
                  <div className="font-semibold text-amber-800">
                    {genActive
                      ? `${activeDim.genetic.mean.toFixed(3)} (sd ${activeDim.genetic.std_dev.toFixed(3)})`
                      : "— (no evolved runs yet)"}
                  </div>
                </div>
                {multiAsiActive && activeDim.multi_asi && (
                  <div>
                    <div className="text-violet-700">Multi-ASI Mean</div>
                    <div className="font-semibold text-violet-800">
                      {`${activeDim.multi_asi.mean.toFixed(3)} (sd ${activeDim.multi_asi.std_dev.toFixed(3)})`}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
              Hover over any axis vertex to inspect Speculative, Evidence-Based, Genetic, and Multi-ASI means and standard deviations.
            </div>
          )}

          <div className="divide-y divide-slate-100 rounded border border-slate-200">
            {dims.map((d, i) => {
              const evDelta = d.evidence_based.mean - d.speculative.mean;
              return (
                <div
                  key={d.key}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] transition-colors ${
                    hoveredIdx === i ? "bg-indigo-50/50" : ""
                  }`}
                >
                  <span className="text-slate-700">{d.short_label}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    S={specActive ? d.speculative.mean.toFixed(2) : "—"} · E=
                    {evActive ? d.evidence_based.mean.toFixed(2) : "—"} ·{" "}
                    <span className="text-amber-700">
                      G={genActive ? d.genetic.mean.toFixed(2) : "—"}
                    </span>
                    {multiAsiActive && d.multi_asi && (
                      <>
                        {" "}·{" "}
                        <span className="text-violet-700">
                          M={d.multi_asi.mean.toFixed(2)}
                        </span>
                      </>
                    )}{" "}
                    <span
                      className={
                        evDelta >= 0 ? "text-emerald-700" : "text-rose-700"
                      }
                    >
                      (E−S {evDelta >= 0 ? "+" : ""}
                      {evDelta.toFixed(2)})
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const PHASE_PRESETS: Array<{
  id: string;
  label: string;
  xKey: ScenarioParameterKey;
  yKey: ScenarioParameterKey;
  sizeKey: NumericScenarioParameterKey | "none";
}> = [
  {
    id: "align_deception",
    label: "Alignment vs. Deception",
    xKey: "alignment_maturity",
    yKey: "deception_risk",
    sizeKey: "none",
  },
  {
    id: "emergence_polarity",
    label: "Emergence Mode × Polarity",
    xKey: "emergence_mode",
    yKey: "polarity",
    sizeKey: "strategic_decisiveness",
  },
  {
    id: "horizon_decisive",
    label: "Horizon vs. Decisiveness",
    xKey: "horizon_years",
    yKey: "strategic_decisiveness",
    sizeKey: "productivity_multiplier",
  },
  {
    id: "race_enforce",
    label: "Race vs. Enforcement",
    xKey: "race_intensity",
    yKey: "enforcement_capacity",
    sizeKey: "deception_risk",
  },
  {
    id: "prod_agency",
    label: "Productivity vs. Agency",
    xKey: "productivity_multiplier",
    yKey: "human_agency_preservation",
    sizeKey: "societal_trust",
  },
];

const PARAMETER_GROUPS = Array.from(
  SCENARIO_PARAMETER_CATALOG.reduce((map, param) => {
    const list = map.get(param.sectionLabel) ?? [];
    list.push(param);
    map.set(param.sectionLabel, list);
    return map;
  }, new Map<string, (typeof SCENARIO_PARAMETER_CATALOG)[number][]>())
);

function splitTwoLines(text: string, maxChars = 13): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(" ");
  if (words.length <= 1) return [text.slice(0, maxChars), text.slice(maxChars)];
  let line1 = "";
  let line2 = "";
  for (const w of words) {
    if ((line1 ? `${line1} ${w}` : w).length <= maxChars || !line1) {
      line1 = line1 ? `${line1} ${w}` : w;
    } else {
      line2 = line2 ? `${line2} ${w}` : w;
    }
  }
  return line2 ? [line1, line2] : [line1];
}

function formatAxisPointValue(
  pt: PhaseSpacePoint,
  key: ScenarioParameterKey
): string {
  const meta = getParameterMeta(key);
  if (meta.kind === "categorical") {
    return formatCategoryLabel(String(pt[key] ?? "unknown"));
  }
  return formatNumericValue(
    key as NumericScenarioParameterKey,
    Number(pt[key])
  );
}

export function ScenarioPhaseSpaceScatter({
  points,
  onSelectScenario,
  customConfig,
  onCustomConfigChange,
  interactive = true,
  defaultPresetId = "align_deception",
}: {
  points: PhaseSpacePoint[];
  onSelectScenario?: (id: string) => void;
  customConfig?: CustomPhaseSpaceConfig;
  onCustomConfigChange?: (next: CustomPhaseSpaceConfig) => void;
  interactive?: boolean;
  defaultPresetId?: string;
}) {
  const initialPreset =
    PHASE_PRESETS.find((p) => p.id === defaultPresetId) ?? PHASE_PRESETS[0];

  const [localConfig, setLocalConfig] = useState<CustomPhaseSpaceConfig>({
    xKey: initialPreset.xKey,
    yKey: initialPreset.yKey,
    sizeKey: initialPreset.sizeKey,
    includeInReport: false,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showControlled, setShowControlled] = useState(true);

  const activeConfig = customConfig ?? localConfig;
  const updateConfig = (patch: Partial<CustomPhaseSpaceConfig>) => {
    const next = { ...activeConfig, ...patch };
    if (onCustomConfigChange) {
      onCustomConfigChange(next);
    } else {
      setLocalConfig(next);
    }
  };

  const controlledCount = useMemo(
    () => points.filter((p) => p.generation_method === "controlled").length,
    [points]
  );

  const visiblePoints = useMemo(
    () =>
      showControlled
        ? points
        : points.filter((p) => p.generation_method !== "controlled"),
    [points, showControlled]
  );

  const activePreset = PHASE_PRESETS.find(
    (p) =>
      p.xKey === activeConfig.xKey &&
      p.yKey === activeConfig.yKey &&
      p.sizeKey === activeConfig.sizeKey
  );

  const layout = useMemo(
    () =>
      computePhaseSpaceLayout(
        visiblePoints,
        activeConfig.xKey,
        activeConfig.yKey
      ),
    [visiblePoints, activeConfig.xKey, activeConfig.yKey]
  );

  const sizeScale = useMemo(
    () => buildPhaseSpaceSizeScale(visiblePoints, activeConfig.sizeKey),
    [visiblePoints, activeConfig.sizeKey]
  );

  const activePoint =
    visiblePoints.find((p) => p.id === selectedId) ?? visiblePoints[0] ?? null;

  const interpolationTracks = useMemo(() => {
    if (!showControlled) return [];
    const groups = new Map<
      string,
      Array<{
        xNorm: number;
        yNorm: number;
        stepIndex: number;
        t: number;
        point: PhaseSpacePoint;
      }>
    >();
    for (const pos of layout.positioned) {
      const pt = pos.point;
      if (pt.generation_method !== "controlled") continue;
      const meta = pt.controlled_metadata;
      if (!meta || meta.configuration_mode !== "interpolation_sweep") continue;
      const interp = meta.interpolation;
      if (!interp) continue;
      const groupKey = `${pt.experiment_name}::${interp.anchor_a_id}::${interp.anchor_b_id}`;
      const list = groups.get(groupKey) ?? [];
      list.push({
        xNorm: pos.xNorm,
        yNorm: pos.yNorm,
        stepIndex: interp.step_index,
        t: interp.t,
        point: pt,
      });
      groups.set(groupKey, list);
    }
    return [...groups.entries()]
      .map(([key, items]) => ({
        key,
        items: items.sort((a, b) => a.stepIndex - b.stepIndex || a.t - b.t),
      }))
      .filter((g) => g.items.length >= 2);
  }, [layout.positioned, showControlled]);

  if (points.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        Generate scenarios to inspect phase-space trajectories.
      </div>
    );
  }

  const width = 640;
  const height = layout.mode === "categorical_grid" ? 350 : 320;
  const padL = layout.yMeta.kind === "categorical" ? 116 : 50;
  const padR = 22;
  const padT = 20;
  const padB = layout.xMeta.kind === "categorical" ? 52 : 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toSvgX = (xNorm: number) => padL + Math.max(0, Math.min(1, xNorm)) * plotW;
  const toSvgY = (yNorm: number) =>
    padT + (1 - Math.max(0, Math.min(1, yNorm))) * plotH;

  const xTicks =
    layout.xMeta.kind === "numeric"
      ? [0, 0.25, 0.5, 0.75, 1].map((f) => {
          const val =
            layout.xDomain[0] + f * (layout.xDomain[1] - layout.xDomain[0]);
          return {
            norm: f,
            label:
              activeConfig.xKey === "horizon_years" ||
              activeConfig.xKey === "frontier_actor_count"
                ? String(Math.round(val))
                : activeConfig.xKey === "productivity_multiplier"
                  ? `${val.toFixed(1)}x`
                  : val.toFixed(2),
          };
        })
      : [];

  const yTicks =
    layout.yMeta.kind === "numeric"
      ? [0, 0.25, 0.5, 0.75, 1].map((f) => {
          const val =
            layout.yDomain[0] + f * (layout.yDomain[1] - layout.yDomain[0]);
          return {
            norm: f,
            label:
              activeConfig.yKey === "horizon_years" ||
              activeConfig.yKey === "frontier_actor_count"
                ? String(Math.round(val))
                : activeConfig.yKey === "productivity_multiplier"
                  ? `${val.toFixed(1)}x`
                  : val.toFixed(2),
          };
        })
      : [];

  // Sort dots: larger dots underneath smaller dots, hovered/selected dot always on top
  const sortedPositioned = [...layout.positioned].sort((a, b) => {
    const aSel = activePoint?.id === a.point.id ? 1 : 0;
    const bSel = activePoint?.id === b.point.id ? 1 : 0;
    if (aSel !== bSel) return aSel - bSel;
    const rA = sizeScale.enabled ? sizeScale.radiusFor(a.point, 3.6, 11.5) : 5.2;
    const rB = sizeScale.enabled ? sizeScale.radiusFor(b.point, 3.6, 11.5) : 5.2;
    return rB - rA;
  });

  const nx = Math.max(1, layout.xCategories.length);
  const ny = Math.max(1, layout.yCategories.length);

  return (
    <div className="space-y-3">
      {interactive && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
              {PHASE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    updateConfig({
                      xKey: p.xKey,
                      yKey: p.yKey,
                      sizeKey: p.sizeKey,
                    })
                  }
                  className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    activePreset?.id === p.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.label}
                </button>
              ))}
              {!activePreset && (
                <span className="rounded bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                  Custom Mapping
                </span>
              )}
            </div>

            {onCustomConfigChange && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-medium text-indigo-900 hover:bg-indigo-50">
                <input
                  type="checkbox"
                  checked={activeConfig.includeInReport}
                  onChange={(e) =>
                    updateConfig({ includeInReport: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Add this graph to report</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 rounded-md border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="phase-x-select"
                className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-700"
              >
                <span>X Axis (Horizontal)</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {layout.xMeta.kind} ·{" "}
                  {formatSignalInfluenceTag(layout.xMeta.signalInfluence)}
                </span>
              </label>
              <select
                id="phase-x-select"
                value={activeConfig.xKey}
                onChange={(e) =>
                  updateConfig({ xKey: e.target.value as ScenarioParameterKey })
                }
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {PARAMETER_GROUPS.map(([sectionLabel, params]) => (
                  <optgroup key={`x-${sectionLabel}`} label={sectionLabel}>
                    {params.map((p) => (
                      <option key={`x-${p.key}`} value={p.key}>
                        {p.label} ({p.kind === "categorical" ? "Cat" : "Num"} ·{" "}
                        {formatSignalInfluenceTag(p.signalInfluence)})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="phase-y-select"
                className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-700"
              >
                <span>Y Axis (Vertical)</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {layout.yMeta.kind} ·{" "}
                  {formatSignalInfluenceTag(layout.yMeta.signalInfluence)}
                </span>
              </label>
              <select
                id="phase-y-select"
                value={activeConfig.yKey}
                onChange={(e) =>
                  updateConfig({ yKey: e.target.value as ScenarioParameterKey })
                }
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {PARAMETER_GROUPS.map(([sectionLabel, params]) => (
                  <optgroup key={`y-${sectionLabel}`} label={sectionLabel}>
                    {params.map((p) => (
                      <option key={`y-${p.key}`} value={p.key}>
                        {p.label} ({p.kind === "categorical" ? "Cat" : "Num"} ·{" "}
                        {formatSignalInfluenceTag(p.signalInfluence)})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="phase-size-select"
                className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-700"
              >
                <span>Dot Size (3rd Numeric)</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {sizeScale.enabled && sizeScale.meta
                    ? formatSignalInfluenceTag(sizeScale.meta.signalInfluence)
                    : "Uniform radius"}
                </span>
              </label>
              <select
                id="phase-size-select"
                value={activeConfig.sizeKey}
                onChange={(e) =>
                  updateConfig({
                    sizeKey: e.target.value as NumericScenarioParameterKey | "none",
                  })
                }
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="none">None (Uniform Dot Size)</option>
                {NUMERIC_SCENARIO_PARAMETERS.map((p) => (
                  <option key={`s-${p.key}`} value={p.key}>
                    {p.label} ({p.unit}) ·{" "}
                    {formatSignalInfluenceTag(p.signalInfluence)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </>
      )}

      {/* Legend row: generation method colors + dot size scale */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-600" />
            speculative
          </span>
          <span className="inline-flex items-center gap-1.5 text-indigo-700">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-600" />
            evidence_based
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" />
            genetic
          </span>
          <span className="inline-flex items-center gap-1.5 text-violet-700">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-violet-600" />
            multi_asi
          </span>
          {controlledCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-teal-800">
              <span className="inline-block h-2.5 w-2.5 rotate-45 border border-slate-900 bg-teal-600" />
              controlled ({controlledCount}, landmark)
            </span>
          )}
          {interpolationTracks.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-teal-800">
              <span className="inline-block w-4 border-t-2 border-dashed border-teal-700" />
              A-&gt;B sweep
            </span>
          )}
          {interactive && controlledCount > 0 && (
            <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded border border-teal-200 bg-teal-50/70 px-2 py-0.5 font-sans text-[11px] font-medium text-teal-900 hover:bg-teal-50">
              <input
                type="checkbox"
                checked={showControlled}
                onChange={(e) => setShowControlled(e.target.checked)}
                className="h-3 w-3 rounded border-teal-300 text-teal-700 focus:ring-teal-500"
              />
              <span>Show controlled landmarks</span>
            </label>
          )}
        </div>

        {sizeScale.enabled && sizeScale.meta && (
          <div className="flex items-center gap-2.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-slate-600">
            <span className="font-sans font-medium text-slate-700">
              Size = {sizeScale.meta.shortLabel}:
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-1.5 w-1.5 rounded-full border border-slate-500 bg-slate-200" />
              {formatNumericValue(
                sizeScale.key as NumericScenarioParameterKey,
                sizeScale.min
              )}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-slate-500 bg-slate-200" />
              {formatNumericValue(
                sizeScale.key as NumericScenarioParameterKey,
                sizeScale.mid
              )}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-3.5 w-3.5 rounded-full border border-slate-500 bg-slate-200" />
              {formatNumericValue(
                sizeScale.key as NumericScenarioParameterKey,
                sizeScale.max
              )}
            </span>
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[460px] select-none"
          role="img"
          aria-label={`Scenario Phase Space: ${layout.xMeta.label} vs ${layout.yMeta.label}`}
        >
          {/* Categorical 2D Matrix Cells */}
          {layout.mode === "categorical_grid" &&
            layout.yCategories.map((yCat, yi) =>
              layout.xCategories.map((xCat, xi) => {
                const cellX = padL + (xi / nx) * plotW;
                const cellY = padT + (1 - (yi + 1) / ny) * plotH;
                const cellW = plotW / nx;
                const cellH = plotH / ny;
                const count = layout.cellCounts.get(`${xi}:${yi}`) ?? 0;
                const shaded = (xi + yi) % 2 === 0;
                return (
                  <g key={`cell-${xCat}-${yCat}`}>
                    <rect
                      x={cellX}
                      y={cellY}
                      width={cellW}
                      height={cellH}
                      fill={shaded ? "#f8fafc" : "#ffffff"}
                      stroke="#cbd5e1"
                      strokeWidth="0.9"
                    />
                    <text
                      x={cellX + cellW - 5}
                      y={cellY + 11}
                      textAnchor="end"
                      className={`font-mono text-[8.5px] ${
                        count > 0 ? "fill-slate-500" : "fill-slate-300"
                      }`}
                    >
                      n={count}
                    </text>
                  </g>
                );
              })
            )}

          {/* Mixed Horizontal or Vertical Category Bands */}
          {layout.mode === "mixed_x_cat" &&
            layout.xCategories.map((xCat, xi) => {
              const bandX = padL + (xi / nx) * plotW;
              const bandW = plotW / nx;
              return (
                <rect
                  key={`xband-${xCat}`}
                  x={bandX}
                  y={padT}
                  width={bandW}
                  height={plotH}
                  fill={xi % 2 === 0 ? "#f8fafc" : "#ffffff"}
                  stroke="#e2e8f0"
                  strokeWidth="0.9"
                />
              );
            })}

          {layout.mode === "mixed_y_cat" &&
            layout.yCategories.map((yCat, yi) => {
              const bandY = padT + (1 - (yi + 1) / ny) * plotH;
              const bandH = plotH / ny;
              return (
                <rect
                  key={`yband-${yCat}`}
                  x={padL}
                  y={bandY}
                  width={plotW}
                  height={bandH}
                  fill={yi % 2 === 0 ? "#f8fafc" : "#ffffff"}
                  stroke="#e2e8f0"
                  strokeWidth="0.9"
                />
              );
            })}

          {/* Continuous Y Ticks */}
          {yTicks.map((t, idx) => (
            <g key={`y-${idx}`}>
              <line
                x1={padL}
                y1={toSvgY(t.norm)}
                x2={width - padR}
                y2={toSvgY(t.norm)}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={toSvgY(t.norm) + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {t.label}
              </text>
            </g>
          ))}

          {/* Continuous X Ticks */}
          {xTicks.map((t, idx) => (
            <g key={`x-${idx}`}>
              <line
                x1={toSvgX(t.norm)}
                y1={padT}
                x2={toSvgX(t.norm)}
                y2={height - padB}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={toSvgX(t.norm)}
                y={height - padB + 14}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {t.label}
              </text>
            </g>
          ))}

          {/* Categorical X Axis Labels */}
          {layout.xMeta.kind === "categorical" &&
            layout.xCategories.map((xCat, xi) => {
              const label = formatShortCategoryLabel(xCat);
              const lines = splitTwoLines(label, 14);
              const cx = toSvgX((xi + 0.5) / nx);
              return (
                <g key={`xlabel-${xCat}`}>
                  {lines.map((ln, li) => (
                    <text
                      key={li}
                      x={cx}
                      y={height - padB + 13 + li * 10}
                      textAnchor="middle"
                      className="fill-slate-600 font-mono text-[8.5px]"
                    >
                      {ln}
                    </text>
                  ))}
                </g>
              );
            })}

          {/* Categorical Y Axis Labels */}
          {layout.yMeta.kind === "categorical" &&
            layout.yCategories.map((yCat, yi) => {
              const label = formatShortCategoryLabel(yCat);
              const cy = toSvgY((yi + 0.5) / ny);
              return (
                <text
                  key={`ylabel-${yCat}`}
                  x={padL - 7}
                  y={cy + 3}
                  textAnchor="end"
                  className="fill-slate-600 font-mono text-[8.5px]"
                >
                  {label}
                </text>
              );
            })}

          {/* Axis Titles */}
          <text
            x={padL + plotW / 2}
            y={height - 5}
            textAnchor="middle"
            className="fill-slate-700 font-sans text-[10px] font-medium"
          >
            {layout.xMeta.label}
            {layout.xMeta.unit ? ` (${layout.xMeta.unit})` : ""}
          </text>
          <text
            x={13}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 13 ${padT + plotH / 2})`}
            className="fill-slate-700 font-sans text-[10px] font-medium"
          >
            {layout.yMeta.label}
            {layout.yMeta.unit ? ` (${layout.yMeta.unit})` : ""}
          </text>

          {/* Controlled A->B Interpolation Sweep Polylines */}
          {interpolationTracks.map((track) => {
            const ptsStr = track.items
              .map(
                (it) =>
                  `${toSvgX(it.xNorm).toFixed(1)},${toSvgY(it.yNorm).toFixed(1)}`
              )
              .join(" ");
            const first = track.items[0];
            const last = track.items[track.items.length - 1];
            return (
              <g key={`interp-${track.key}`}>
                <polyline
                  points={ptsStr}
                  fill="none"
                  stroke="#0f766e"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                  strokeOpacity="0.85"
                />
                {first && (
                  <text
                    x={toSvgX(first.xNorm)}
                    y={toSvgY(first.yNorm) - 10}
                    textAnchor="middle"
                    className="fill-teal-800 font-mono text-[8.5px] font-semibold"
                  >
                    t=0
                  </text>
                )}
                {last && (
                  <text
                    x={toSvgX(last.xNorm)}
                    y={toSvgY(last.yNorm) - 10}
                    textAnchor="middle"
                    className="fill-teal-800 font-mono text-[8.5px] font-semibold"
                  >
                    t=1
                  </text>
                )}
              </g>
            );
          })}

          {/* Scenario Dots & Controlled Landmarks */}
          {sortedPositioned.map(({ point: pt, xNorm, yNorm }) => {
            const cx = toSvgX(xNorm);
            const cy = toSvgY(yNorm);
            const isControlled = pt.generation_method === "controlled";
            const fillColor = isControlled
              ? "#0d9488"
              : pt.generation_method === "evidence_based"
                ? "#4f46e5"
                : pt.generation_method === "genetic"
                  ? "#d97706"
                  : pt.generation_method === "multi_asi"
                    ? "#7c3aed"
                    : "#475569";
            const active = activePoint?.id === pt.id;
            const baseR = sizeScale.enabled
              ? sizeScale.radiusFor(pt, 3.6, 11.5)
              : 5.2;
            const r = active ? baseR + 1.5 : baseR;

            if (isControlled) {
              const d = r + 1.6;
              const diamondPts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
              const isPreset =
                pt.controlled_metadata?.configuration_mode === "extreme_preset";
              return (
                <g
                  key={pt.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setSelectedId(pt.id)}
                  onClick={() => setSelectedId(pt.id)}
                >
                  {isPreset && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={d + 2.8}
                      fill="none"
                      stroke="#0f766e"
                      strokeWidth="0.9"
                      strokeDasharray="2 2"
                      strokeOpacity="0.7"
                    />
                  )}
                  <polygon
                    points={diamondPts}
                    fill={fillColor}
                    fillOpacity={active ? 1 : 0.92}
                    stroke="#0f172a"
                    strokeWidth={active ? 2 : 1.2}
                  />
                </g>
              );
            }

            return (
              <circle
                key={pt.id}
                cx={cx}
                cy={cy}
                r={r}
                fill={fillColor}
                fillOpacity={active ? 1 : 0.84}
                stroke={active ? "#0f172a" : "#ffffff"}
                strokeWidth={active ? 2 : 1.1}
                className="cursor-pointer transition-opacity"
                onMouseEnter={() => setSelectedId(pt.id)}
                onClick={() => setSelectedId(pt.id)}
              />
            );
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
              <span>{activePoint.title}</span>
              {activePoint.generation_method === "controlled" && (
                <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800 ring-1 ring-teal-200">
                  controlled landmark · non-empirical (0% coverage)
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              <span>{activePoint.experiment_name}</span>
              <span>· {activePoint.generation_method}</span>
              {activePoint.generation_method === "controlled" &&
                activePoint.controlled_metadata && (
                  <>
                    <span>
                      · mode={activePoint.controlled_metadata.configuration_mode}
                    </span>
                    {activePoint.controlled_metadata.preset_id && (
                      <span>
                        · preset={activePoint.controlled_metadata.preset_id}
                      </span>
                    )}
                    {activePoint.controlled_metadata.interpolation && (
                      <span>
                        · t=
                        {activePoint.controlled_metadata.interpolation.t.toFixed(
                          2
                        )}{" "}
                        (step{" "}
                        {activePoint.controlled_metadata.interpolation
                          .step_index + 1}
                        /
                        {
                          activePoint.controlled_metadata.interpolation
                            .steps_total
                        }
                        )
                      </span>
                    )}
                    <span>
                      · locked=
                      {String(activePoint.controlled_metadata.parameters_locked)}
                    </span>
                  </>
                )}
              <span>· seed={activePoint.seed ?? "—"}</span>
              <span>
                · {layout.xMeta.shortLabel}=
                <strong className="text-slate-900">
                  {formatAxisPointValue(activePoint, activeConfig.xKey)}
                </strong>
              </span>
              <span>
                · {layout.yMeta.shortLabel}=
                <strong className="text-slate-900">
                  {formatAxisPointValue(activePoint, activeConfig.yKey)}
                </strong>
              </span>
              {sizeScale.enabled && sizeScale.meta && (
                <span>
                  · {sizeScale.meta.shortLabel}=
                  <strong className="text-indigo-700">
                    {formatAxisPointValue(
                      activePoint,
                      sizeScale.key as NumericScenarioParameterKey
                    )}
                  </strong>
                </span>
              )}
            </div>
          </div>
          {onSelectScenario && (
            <button
              type="button"
              onClick={() => onSelectScenario(activePoint.id)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 whitespace-nowrap shrink-0"
            >
              Inspect Scenario
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function CorrelationMatrixHeatmap({
  matrix,
  matrices,
}: {
  matrix: AnalysisSuiteData["scenario_analysis"]["correlation_matrix"];
  matrices?: AnalysisSuiteData["scenario_analysis"]["correlation_matrices"];
}) {
  const [hoveredCell, setHoveredCell] = useState<{ i: number; j: number } | null>(
    null
  );
  const [scope, setScope] = useState<
    "pooled" | "speculative" | "evidence_based" | "genetic" | "multi_asi"
  >("pooled");
  const [metric, setMetric] = useState<"pearson" | "spearman">("pearson");

  const activeMatrix =
    matrices && matrices[scope] ? matrices[scope]! : matrix;
  const {
    dimensions = [],
    values = [],
    spearman_values,
    top_pairs = [],
    top_spearman_pairs,
  } = activeMatrix ?? {};
  const hasSpearman =
    Array.isArray(spearman_values) && spearman_values.length === dimensions.length;
  const effectiveMetric = metric === "spearman" && hasSpearman ? "spearman" : "pearson";
  const displayValues =
    effectiveMetric === "spearman" && spearman_values ? spearman_values : values;
  const displayPairs =
    effectiveMetric === "spearman" && top_spearman_pairs && top_spearman_pairs.length > 0
      ? top_spearman_pairs
      : top_pairs;

  if (dimensions.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        Need at least 2 scenarios to compute correlations.
      </div>
    );
  }

  const cellBg = (r: number, isDiag: boolean) => {
    if (isDiag) return "#e2e8f0";
    if (r >= 0) {
      const alpha = Math.min(0.85, Math.max(0.06, Math.abs(r) * 0.85));
      return `rgba(79, 70, 229, ${alpha.toFixed(2)})`;
    }
    const alpha = Math.min(0.85, Math.max(0.06, Math.abs(r) * 0.85));
    return `rgba(225, 29, 72, ${alpha.toFixed(2)})`;
  };

  const cellText = (r: number, isDiag: boolean) => {
    if (isDiag) return "#334155";
    return Math.abs(r) >= 0.45 ? "#ffffff" : "#0f172a";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {matrices ? (
          <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
            {(
              [
                ["pooled", `Pooled (n=${matrices.pooled?.n ?? "all"})`],
                ["speculative", `Speculative (n=${matrices.speculative?.n ?? 0})`],
                ["evidence_based", `Evidence-Based (n=${matrices.evidence_based?.n ?? 0})`],
                ["genetic", `Genetic (n=${matrices.genetic?.n ?? 0})`],
                ...(matrices.multi_asi
                  ? ([["multi_asi", `Multi-ASI (n=${matrices.multi_asi?.n ?? 0})`]] as const)
                  : []),
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScope(k)}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                  scope === k
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[11px] text-slate-500">
            Generated Parameter Correlations (Generator Constraints)
          </span>
        )}

        <div className="flex items-center gap-2">
          {hasSpearman && (
            <div className="flex rounded-md bg-slate-100 p-1">
              {(
                [
                  ["pearson", "Pearson r"],
                  ["spearman", "Spearman ρ"],
                ] as const
              ).map(([mKey, mLbl]) => (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => setMetric(mKey)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                    effectiveMetric === mKey
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {mLbl}
                </button>
              ))}
            </div>
          )}
          {matrices && (
            <span className="text-[11px] text-slate-500">
              Generated Parameter Correlations
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-x-auto lg:col-span-8">
          {(activeMatrix.n ?? 99) < 2 ? (
            <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Need at least 2 scenarios in the {scope} cohort to compute within-method correlations.
            </div>
          ) : (
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="p-1.5 text-left font-medium text-slate-500">
                    {effectiveMetric === "spearman" ? "Spearman ρ" : "Pearson r"}
                  </th>
                  {dimensions.map((d) => (
                    <th
                      key={d.key}
                      className="p-1.5 text-center font-mono font-medium text-slate-700"
                      title={d.label}
                    >
                      {d.short_label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dimensions.map((rowDim, i) => (
                  <tr key={rowDim.key}>
                    <td className="p-1.5 font-mono font-medium text-slate-700 whitespace-nowrap">
                      {rowDim.short_label}
                    </td>
                    {dimensions.map((colDim, j) => {
                      const val = displayValues[i]?.[j] ?? 0;
                      const isDiag = i === j;
                      return (
                        <td
                          key={colDim.key}
                          onMouseEnter={() => setHoveredCell({ i, j })}
                          onMouseLeave={() => setHoveredCell(null)}
                          className="cursor-default border border-white p-1.5 text-center font-mono tabular-nums"
                          style={{
                            backgroundColor: cellBg(val, isDiag),
                            color: cellText(val, isDiag),
                          }}
                        >
                          {val.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {hoveredCell && (activeMatrix.n ?? 99) >= 2 && (
            <div className="mt-2 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700">
              <span className="font-semibold">
                {dimensions[hoveredCell.i].label}
              </span>{" "}
              ×{" "}
              <span className="font-semibold">
                {dimensions[hoveredCell.j].label}
              </span>
              : Pearson r ={" "}
              <span className="font-mono font-semibold tabular-nums">
                {(values[hoveredCell.i]?.[hoveredCell.j] ?? 0).toFixed(3)}
              </span>
              {hasSpearman && spearman_values && (
                <>
                  {" "}
                  · Spearman ρ ={" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {(spearman_values[hoveredCell.i]?.[hoveredCell.j] ?? 0).toFixed(3)}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 lg:col-span-4">
          <div className="text-xs font-semibold text-slate-900">
            Strongest Parameter Correlations ({scope} ·{" "}
            {effectiveMetric === "spearman" ? "Spearman ρ" : "Pearson r"})
          </div>
          <div className="space-y-1.5">
            {displayPairs.map((pair) => {
              const primaryRaw =
                effectiveMetric === "spearman" && typeof pair.rho === "number"
                  ? pair.rho
                  : pair.r;
              const primaryVal =
                typeof primaryRaw === "number" && Number.isFinite(primaryRaw)
                  ? primaryRaw
                  : 0;
              const secondaryLabel =
                effectiveMetric === "spearman"
                  ? typeof pair.r === "number" && Number.isFinite(pair.r)
                    ? `r=${pair.r >= 0 ? "+" : ""}${pair.r.toFixed(2)}`
                    : null
                  : typeof pair.rho === "number" && Number.isFinite(pair.rho)
                    ? `ρ=${pair.rho >= 0 ? "+" : ""}${pair.rho.toFixed(2)}`
                    : null;
              return (
                <div
                  key={`${pair.dim_a}-${pair.dim_b}`}
                  className="rounded border border-slate-200 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">
                      {pair.dim_a} × {pair.dim_b}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        primaryVal >= 0 ? "text-indigo-700" : "text-rose-700"
                      }`}
                    >
                      {effectiveMetric === "spearman" ? "ρ" : "r"}=
                      {primaryVal >= 0 ? "+" : ""}
                      {primaryVal.toFixed(2)}
                      {secondaryLabel && (
                        <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                          ({secondaryLabel})
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {matrices?.generator_constraint_note && (
            <p className="pt-1 text-[11px] leading-relaxed text-slate-500">
              {matrices.generator_constraint_note}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function EmergenceAndRegimeCharts({
  emergenceModes,
  takeoffSpeeds,
  regimeTags,
}: {
  emergenceModes: AnalysisSuiteData["scenario_analysis"]["emergence_modes"];
  takeoffSpeeds: AnalysisSuiteData["scenario_analysis"]["takeoff_speeds"];
  regimeTags: AnalysisSuiteData["scenario_analysis"]["regime_tags"];
}) {
  const maxRegime = Math.max(1, ...regimeTags.map((r) => r.total));

  const renderMethodBars = (
    title: string,
    rows: AnalysisSuiteData["scenario_analysis"]["emergence_modes"]
  ) => {
    const maxRow = Math.max(1, ...rows.map((r) => r.total));
    return (
      <div className="space-y-2.5">
        <div className="text-xs font-semibold text-slate-900">{title}</div>
        {rows.length === 0 ? (
          <div className="text-xs text-slate-500">No scenarios available.</div>
        ) : (
          rows.map((row) => (
            <div key={row.category} className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-slate-800">{row.category}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  {row.total} ({row.share}%) · spec={row.speculative} · ev=
                  {row.evidence_based} · gen={row.genetic ?? 0} · ma={row.multi_asi ?? 0}
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden bg-slate-100">
                <div
                  className="bg-slate-600"
                  style={{ width: `${(row.speculative / maxRow) * 100}%` }}
                />
                <div
                  className="bg-indigo-600"
                  style={{ width: `${(row.evidence_based / maxRow) * 100}%` }}
                />
                <div
                  className="bg-amber-600"
                  style={{ width: `${((row.genetic ?? 0) / maxRow) * 100}%` }}
                />
                <div
                  className="bg-violet-600"
                  style={{ width: `${((row.multi_asi ?? 0) / maxRow) * 100}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {renderMethodBars("Emergence Mode Distribution (Spec · Evid · Gen · Multi-ASI)", emergenceModes)}
        {renderMethodBars("Takeoff Speed Distribution (Spec · Evid · Gen · Multi-ASI)", takeoffSpeeds)}
      </div>

      <div className="border-t border-slate-100 pt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">
            Analytical Regime Tag Attribution
          </span>
          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="inline-block h-2.5 w-2.5 bg-slate-600" />
              speculative
            </span>
            <span className="inline-flex items-center gap-1.5 text-indigo-700">
              <span className="inline-block h-2.5 w-2.5 bg-indigo-600" />
              evidence_based
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-700">
              <span className="inline-block h-2.5 w-2.5 bg-amber-600" />
              genetic
            </span>
            <span className="inline-flex items-center gap-1.5 text-violet-700">
              <span className="inline-block h-2.5 w-2.5 bg-violet-600" />
              multi_asi
            </span>
          </div>
        </div>
        <div className="space-y-2.5">
          {regimeTags.map((tag) => (
            <div key={tag.tag} className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-slate-800">{tag.tag}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  {tag.total} scenarios ({tag.share}%) · spec={tag.speculative} · ev=
                  {tag.evidence_based} · gen={tag.genetic ?? 0} · ma={tag.multi_asi ?? 0}
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden bg-slate-100">
                <div
                  className="bg-slate-600"
                  style={{ width: `${(tag.speculative / maxRegime) * 100}%` }}
                />
                <div
                  className="bg-indigo-600"
                  style={{ width: `${(tag.evidence_based / maxRegime) * 100}%` }}
                />
                <div
                  className="bg-amber-600"
                  style={{ width: `${((tag.genetic ?? 0) / maxRegime) * 100}%` }}
                />
                <div
                  className="bg-violet-600"
                  style={{ width: `${((tag.multi_asi ?? 0) / maxRegime) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProvenanceAndCalibrationCharts({
  provenanceImpact,
  provenanceConcentration,
  calibrationSeries,
  calibrationSummary,
}: {
  provenanceImpact: AnalysisSuiteData["scenario_analysis"]["provenance_impact"];
  provenanceConcentration?: AnalysisSuiteData["scenario_analysis"]["provenance_concentration"];
  calibrationSeries: AnalysisSuiteData["scenario_analysis"]["calibration_series"];
  calibrationSummary?: AnalysisSuiteData["scenario_analysis"]["calibration_summary"];
}) {
  const maxLinks = Math.max(1, ...provenanceImpact.map((p) => p.links_count));
  const width = 560;
  const height = 220;
  const padL = 40;
  const padR = 40;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const nonMockSeries = calibrationSeries.filter((c) => !c.is_mock);
  const displaySeries = nonMockSeries.length > 0 ? nonMockSeries : calibrationSeries;
  const maxLat = Math.max(1, ...displaySeries.map((c) => c.mean_latency_sec));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="text-xs font-semibold text-slate-900">
          Signal-to-Scenario Provenance Coverage & Link Concentration
        </div>
        {provenanceConcentration && (
          <div className="rounded border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-slate-900">
              <span>
                Unique Linked Signals: {provenanceConcentration.unique_signals_linked} ·
                Top-1 Capture: {provenanceConcentration.top1_evidence_capture_pct}%
              </span>
              <span>HHI: {provenanceConcentration.herfindahl_hhi.toFixed(4)}</span>
            </div>
            <div className="mt-1 text-slate-600">
              {provenanceConcentration.diagnostic_note}
            </div>
          </div>
        )}
        {provenanceImpact.length === 0 ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
            Run an evidence-based experiment to trace signal provenance links into scenarios.
          </div>
        ) : (
          <div className="space-y-2.5">
            {provenanceImpact.map((item) => (
              <div
                key={item.classification}
                className="rounded border border-slate-200 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900">
                    {item.classification}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-indigo-700">
                    {item.links_count} links → {item.unique_scenarios} scenarios
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full bg-slate-100">
                  <div
                    className="h-full bg-indigo-600"
                    style={{
                      width: `${Math.max(5, (item.links_count / maxLinks) * 100)}%`,
                    }}
                  />
                </div>
                <div className="mt-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                  mean scenario alignment={item.mean_scenario_alignment.toFixed(2)} ·
                  decisiveness={item.mean_scenario_decisiveness.toFixed(2)} · deception=
                  {item.mean_scenario_deception.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">
            Non-Mock Calibration Benchmarks: Validity (%) vs. Latency (s)
          </span>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1 text-indigo-700">
              <span className="inline-block h-2 w-3 bg-indigo-600" />
              First-Pass %
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700">
              <span className="inline-block h-2 w-3 bg-amber-500" />
              Latency (s)
            </span>
          </div>
        </div>

        {calibrationSummary && (
          <div className="rounded border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
            <div className="font-mono font-semibold text-slate-900 tabular-nums">
              Weighted Non-Mock Mean: {calibrationSummary.weighted_first_pass_pct}% valid ·{" "}
              {calibrationSummary.weighted_latency_sec}s latency ({calibrationSummary.non_mock_scenarios} scenarios across {calibrationSummary.non_mock_runs} runs; {calibrationSummary.mock_runs_excluded} mock excluded{calibrationSummary.date_range ? `; ${calibrationSummary.date_range}` : ""})
            </div>
            {calibrationSummary.by_model.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-3 font-mono text-[10.5px] text-slate-600 tabular-nums">
                {calibrationSummary.by_model.map((m) => (
                  <span key={m.model}>
                    {m.model}: {m.weighted_first_pass_pct}% / {m.weighted_latency_sec}s (n={m.total_scenarios})
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {displaySeries.length === 0 ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
            No calibration JSON reports found in reports/.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-auto w-full min-w-[380px] select-none"
              role="img"
              aria-label="Calibration First-Pass Validity and Latency Chart"
            >
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = padT + (1 - pct / 100) * plotH;
                return (
                  <g key={pct}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 5}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[9px]"
                    >
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {displaySeries.map((pt, idx) => {
                const step = plotW / Math.max(1, displaySeries.length);
                const x = padL + idx * step + step / 2;
                const barW = Math.min(20, step * 0.42);
                const barH = (pt.first_pass_valid_pct / 100) * plotH;
                return (
                  <g key={pt.filename}>
                    <rect
                      x={x - barW / 2}
                      y={padT + plotH - barH}
                      width={barW}
                      height={Math.max(2, barH)}
                      fill="#4f46e5"
                      fillOpacity="0.82"
                    />
                    <text
                      x={x}
                      y={height - padB + 13}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[8.5px]"
                    >
                      R{idx + 1}
                    </text>
                  </g>
                );
              })}

              {displaySeries.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#d97706"
                  strokeWidth="2"
                  points={displaySeries
                    .map((pt, idx) => {
                      const step = plotW / displaySeries.length;
                      const x = padL + idx * step + step / 2;
                      const y =
                        padT + (1 - pt.mean_latency_sec / maxLat) * plotH;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ")}
                />
              )}

              {displaySeries.map((pt, idx) => {
                const step = plotW / Math.max(1, displaySeries.length);
                const x = padL + idx * step + step / 2;
                const y = padT + (1 - pt.mean_latency_sec / maxLat) * plotH;
                return (
                  <circle
                    key={`lat-${pt.filename}`}
                    cx={x}
                    cy={y}
                    r={3.5}
                    fill="#d97706"
                    stroke="#ffffff"
                    strokeWidth="1"
                  >
                    <title>{`${pt.filename} (${pt.model}): ${pt.first_pass_valid_pct}% valid, ${pt.mean_latency_sec}s latency`}</title>
                  </circle>
                );
              })}

              <text
                x={width - padR + 5}
                y={padT + 4}
                className="fill-amber-700 font-mono text-[9px]"
              >
                {maxLat.toFixed(0)}s
              </text>
              <text
                x={width - padR + 5}
                y={padT + plotH}
                className="fill-amber-700 font-mono text-[9px]"
              >
                0s
              </text>
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
