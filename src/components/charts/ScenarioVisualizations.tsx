import { useState } from "react";
import type { AnalysisSuiteData } from "../../types";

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

type PhaseAxisKey =
  | "alignment_maturity"
  | "deception_risk"
  | "horizon_years"
  | "strategic_decisiveness"
  | "race_intensity"
  | "enforcement_capacity"
  | "productivity_multiplier"
  | "human_agency_preservation";

const PHASE_PRESETS: Array<{
  id: string;
  label: string;
  xKey: PhaseAxisKey;
  yKey: PhaseAxisKey;
  xLabel: string;
  yLabel: string;
  xDomain: [number, number];
  yDomain: [number, number];
}> = [
  {
    id: "align_deception",
    label: "Alignment Maturity vs. Deception Risk",
    xKey: "alignment_maturity",
    yKey: "deception_risk",
    xLabel: "Alignment Maturity [0–1]",
    yLabel: "Deception Risk [0–1]",
    xDomain: [0, 1],
    yDomain: [0, 1],
  },
  {
    id: "horizon_decisive",
    label: "Target Horizon vs. Strategic Decisiveness",
    xKey: "horizon_years",
    yKey: "strategic_decisiveness",
    xLabel: "Target Horizon (Years)",
    yLabel: "Strategic Decisiveness [0–1]",
    xDomain: [1, 50],
    yDomain: [0, 1],
  },
  {
    id: "race_enforce",
    label: "Race Intensity vs. Governance Enforcement",
    xKey: "race_intensity",
    yKey: "enforcement_capacity",
    xLabel: "Geopolitical Race Intensity [0–1]",
    yLabel: "Governance Enforcement Capacity [0–1]",
    xDomain: [0, 1],
    yDomain: [0, 1],
  },
  {
    id: "prod_agency",
    label: "Productivity Multiplier vs. Human Agency",
    xKey: "productivity_multiplier",
    yKey: "human_agency_preservation",
    xLabel: "Productivity Multiplier (x)",
    yLabel: "Human Agency Preservation [0–1]",
    xDomain: [1, 20],
    yDomain: [0, 1],
  },
];

export function ScenarioPhaseSpaceScatter({
  points,
  onSelectScenario,
}: {
  points: AnalysisSuiteData["scenario_analysis"]["phase_space_points"];
  onSelectScenario?: (id: string) => void;
}) {
  const [presetId, setPresetId] = useState(PHASE_PRESETS[0].id);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const preset = PHASE_PRESETS.find((p) => p.id === presetId) ?? PHASE_PRESETS[0];
  const activePoint =
    points.find((p) => p.id === selectedId) ?? points[0] ?? null;

  if (points.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        Generate scenarios to inspect phase-space trajectories.
      </div>
    );
  }

  const width = 560;
  const height = 290;
  const padL = 46;
  const padR = 20;
  const padT = 18;
  const padB = 36;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xValues = points.map((p) => Number(p[preset.xKey]));
  const yValues = points.map((p) => Number(p[preset.yKey]));
  const xMin = Math.min(preset.xDomain[0], ...xValues);
  const xMax = Math.max(preset.xDomain[1], ...xValues);
  const yMin = Math.min(preset.yDomain[0], ...yValues);
  const yMax = Math.max(preset.yDomain[1], ...yValues);

  const xPos = (v: number) =>
    padL + ((v - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;
  const yPos = (v: number) =>
    padT + (1 - (v - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map(
    (f) => Math.round((xMin + f * (xMax - xMin)) * 100) / 100
  );
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(
    (f) => Math.round((yMin + f * (yMax - yMin)) * 100) / 100
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
          {PHASE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPresetId(p.id)}
              className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                preset.id === p.id
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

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
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[420px] select-none"
          role="img"
          aria-label={`Scenario Phase Space: ${preset.label}`}
        >
          {yTicks.map((val, idx) => (
            <g key={`y-${idx}`}>
              <line
                x1={padL}
                y1={yPos(val)}
                x2={width - padR}
                y2={yPos(val)}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={yPos(val) + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {val}
              </text>
            </g>
          ))}

          {xTicks.map((val, idx) => (
            <g key={`x-${idx}`}>
              <line
                x1={xPos(val)}
                y1={padT}
                x2={xPos(val)}
                y2={height - padB}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={xPos(val)}
                y={height - padB + 14}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px]"
              >
                {val}
              </text>
            </g>
          ))}

          <text
            x={padL + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-600 font-sans text-[10px]"
          >
            {preset.xLabel}
          </text>
          <text
            x={12}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 12 ${padT + plotH / 2})`}
            className="fill-slate-600 font-sans text-[10px]"
          >
            {preset.yLabel}
          </text>

          {points.map((pt) => {
            const cx = xPos(Number(pt[preset.xKey]));
            const cy = yPos(Number(pt[preset.yKey]));
            const fillColor =
              pt.generation_method === "evidence_based"
                ? "#4f46e5"
                : pt.generation_method === "genetic"
                  ? "#d97706"
                  : pt.generation_method === "multi_asi"
                    ? "#7c3aed"
                    : "#475569";
            const active = activePoint?.id === pt.id;
            return (
              <circle
                key={pt.id}
                cx={cx}
                cy={cy}
                r={active ? 7 : 5.5}
                fill={fillColor}
                fillOpacity={active ? 1 : 0.85}
                stroke={active ? "#0f172a" : "#ffffff"}
                strokeWidth={active ? 2 : 1.2}
                className="cursor-pointer"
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
            <div className="font-semibold text-slate-900">{activePoint.title}</div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              {activePoint.experiment_name} · {activePoint.generation_method} · seed=
              {activePoint.seed ?? "—"} · horizon={activePoint.horizon_years}y ·{" "}
              {preset.xKey}={Number(activePoint[preset.xKey]).toFixed(2)} ·{" "}
              {preset.yKey}={Number(activePoint[preset.yKey]).toFixed(2)}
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

  const activeMatrix =
    matrices && matrices[scope] ? matrices[scope]! : matrix;
  const { dimensions, values, top_pairs } = activeMatrix;

  if (dimensions.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        Need at least 2 scenarios to compute Pearson correlations.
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
      {matrices && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
            {(
              [
                ["pooled", `Pooled (n=${matrices.pooled.n ?? "all"})`],
                ["speculative", `Speculative (n=${matrices.speculative.n ?? 0})`],
                ["evidence_based", `Evidence-Based (n=${matrices.evidence_based.n ?? 0})`],
                ["genetic", `Genetic (n=${matrices.genetic.n ?? 0})`],
                ...(matrices.multi_asi
                  ? ([["multi_asi", `Multi-ASI (n=${matrices.multi_asi.n ?? 0})`]] as const)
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
          <span className="text-[11px] text-slate-500">
            Generated Parameter Correlations (Generator Constraints)
          </span>
        </div>
      )}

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
                    Pearson r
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
                      const r = values[i]?.[j] ?? 0;
                      const isDiag = i === j;
                      return (
                        <td
                          key={colDim.key}
                          onMouseEnter={() => setHoveredCell({ i, j })}
                          onMouseLeave={() => setHoveredCell(null)}
                          className="cursor-default border border-white p-1.5 text-center font-mono tabular-nums"
                          style={{
                            backgroundColor: cellBg(r, isDiag),
                            color: cellText(r, isDiag),
                          }}
                        >
                          {r.toFixed(2)}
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
            </div>
          )}
        </div>

        <div className="space-y-2 lg:col-span-4">
          <div className="text-xs font-semibold text-slate-900">
            Strongest Generated Parameter Correlations ({scope})
          </div>
          <div className="space-y-1.5">
            {top_pairs.map((pair) => (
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
                      pair.r >= 0 ? "text-indigo-700" : "text-rose-700"
                    }`}
                  >
                    r={pair.r >= 0 ? "+" : ""}
                    {pair.r.toFixed(2)}
                  </span>
                </div>
              </div>
            ))}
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
              {calibrationSummary.weighted_latency_sec}s latency ({calibrationSummary.non_mock_scenarios} scenarios across {calibrationSummary.non_mock_runs} runs; {calibrationSummary.mock_runs_excluded} mock excluded)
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
