import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Compass, RotateCcw } from "lucide-react";
import type { ExperimentSummary, GenerationMethod, ScenarioItem } from "../types";
import {
  buildMapProjector,
  computePossibilityMapLayout,
  POSSIBILITY_MAP_DISCLAIMER,
  POSSIBILITY_METHOD_META,
  type PossibilityMapPoint,
} from "../utils/possibilityMap";
import {
  buildStudyScenarioIdSet,
  buildStudySummaries,
  normalizeStudyId,
} from "../utils/studyPlan";
import { routeHref } from "../utils/workflow";
import { PossibilityMapMarker } from "./PossibilityMapMarker";
import {
  ScenarioFingerprintGlyph,
  ScenarioFingerprintLegend,
} from "./ScenarioFingerprintGlyph";

const SVG_W = 760;
const SVG_H = 440;
const PAD = 32;

const BASE_METHODS: GenerationMethod[] = [
  "evidence_based",
  "speculative",
  "genetic",
  "multi_asi",
];

function formatNum(value: number | null, digits = 2, suffix = ""): string {
  return value === null ? "unavailable" : `${value.toFixed(digits)}${suffix}`;
}

export function PossibilityMapPanel({
  scenarios,
  experiments = [],
  initialStudyFilter = null,
  onSelectScenario,
}: {
  scenarios: ScenarioItem[];
  experiments?: ExperimentSummary[];
  initialStudyFilter?: string | null;
  onSelectScenario: (id: string) => void;
}) {
  const [showControlled, setShowControlled] = useState(false);
  const [studyFilter, setStudyFilter] = useState<string>(() =>
    initialStudyFilter ? normalizeStudyId(initialStudyFilter) : "all",
  );
  const [methodFilter, setMethodFilter] = useState<string>("all");
  const [takeoffFilter, setTakeoffFilter] = useState<string>("all");
  const [regFilter, setRegFilter] = useState<string>("all");
  const [maxHorizon, setMaxHorizon] = useState<number>(50);
  const [minAlignment, setMinAlignment] = useState<number>(0);
  const [minEnforcement, setMinEnforcement] = useState<number>(0);
  const [activeId, setActiveId] = useState<string>("");

  useEffect(() => {
    if (initialStudyFilter) {
      setStudyFilter(normalizeStudyId(initialStudyFilter));
    }
  }, [initialStudyFilter]);

  const studies = useMemo(
    () => buildStudySummaries(experiments, scenarios),
    [experiments, scenarios],
  );

  const studyExperimentIds = useMemo(() => {
    if (studyFilter === "all") return null;
    return buildStudyScenarioIdSet(studyFilter, experiments);
  }, [studyFilter, experiments]);

  // Layout is computed strictly once per scenario list; filters NEVER recompute coordinates.
  const layout = useMemo(() => computePossibilityMapLayout(scenarios), [scenarios]);

  const scenarioById = useMemo(() => {
    const map = new Map<string, ScenarioItem>();
    for (const s of scenarios) map.set(s.id, s);
    return map;
  }, [scenarios]);

  const takeoffOptions = useMemo(() => {
    const set = new Set<string>();
    for (const pt of layout.basePoints) if (pt.takeoffSpeed) set.add(pt.takeoffSpeed);
    for (const pt of layout.controlledPoints) if (pt.takeoffSpeed) set.add(pt.takeoffSpeed);
    return [...set].sort();
  }, [layout]);

  const regOptions = useMemo(() => {
    const set = new Set<string>();
    for (const pt of layout.basePoints) if (pt.regulatoryModel) set.add(pt.regulatoryModel);
    for (const pt of layout.controlledPoints) if (pt.regulatoryModel) set.add(pt.regulatoryModel);
    return [...set].sort();
  }, [layout]);

  // All parameter filters only hide points; layout.basePoints / layout.controlledPoints stay frozen.
  const visiblePoints = useMemo(() => {
    const pool = showControlled
      ? [...layout.basePoints, ...layout.controlledPoints]
      : layout.basePoints;

    return pool.filter((pt) => {
      if (studyExperimentIds) {
        const sc = scenarioById.get(pt.id);
        if (!sc || !studyExperimentIds.has(sc.experiment_id)) return false;
      }
      if (methodFilter !== "all" && pt.generation_method !== methodFilter) return false;
      if (takeoffFilter !== "all" && pt.takeoffSpeed !== takeoffFilter) return false;
      if (regFilter !== "all" && pt.regulatoryModel !== regFilter) return false;
      if (pt.horizonYears !== null && pt.horizonYears > maxHorizon) return false;
      if (pt.alignmentMaturity !== null && pt.alignmentMaturity < minAlignment) return false;
      if (pt.enforcementCapacity !== null && pt.enforcementCapacity < minEnforcement) return false;
      return true;
    });
  }, [
    layout,
    showControlled,
    studyExperimentIds,
    scenarioById,
    methodFilter,
    takeoffFilter,
    regFilter,
    maxHorizon,
    minAlignment,
    minEnforcement,
  ]);

  // Same baseBounds projector when controlled points are hidden -> identical coords to Overview preview.
  const projected = useMemo(() => {
    const extentSource = showControlled
      ? [...layout.basePoints, ...layout.controlledPoints]
      : layout.basePoints;
    const projector = buildMapProjector(extentSource, SVG_W, SVG_H, PAD);
    return visiblePoints.map((pt) => ({
      point: pt,
      ...projector(pt.x, pt.y),
    }));
  }, [layout, showControlled, visiblePoints]);

  const activePoint: PossibilityMapPoint | null =
    visiblePoints.find((p) => p.id === activeId) ?? visiblePoints[0] ?? null;

  const activeScenario = activePoint ? scenarioById.get(activePoint.id) ?? null : null;

  const hasFilters =
    studyFilter !== "all" ||
    methodFilter !== "all" ||
    takeoffFilter !== "all" ||
    regFilter !== "all" ||
    maxHorizon < 50 ||
    minAlignment > 0 ||
    minEnforcement > 0;

  const resetFilters = () => {
    setStudyFilter("all");
    setMethodFilter("all");
    setTakeoffFilter("all");
    setRegFilter("all");
    setMaxHorizon(50);
    setMinAlignment(0);
    setMinEnforcement(0);
  };

  // Roving keyboard navigation across visible points (avoids 1,000 sequential tab stops).
  const handleMapKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (visiblePoints.length === 0) return;
    const idx = Math.max(
      0,
      visiblePoints.findIndex((p) => p.id === activePoint?.id),
    );
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setActiveId(visiblePoints[(idx + 1) % visiblePoints.length].id);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setActiveId(visiblePoints[(idx - 1 + visiblePoints.length) % visiblePoints.length].id);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveId(visiblePoints[0].id);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveId(visiblePoints[visiblePoints.length - 1].id);
    } else if ((e.key === "Enter" || e.key === " ") && activePoint) {
      e.preventDefault();
      onSelectScenario(activePoint.id);
    }
  };

  const markerSize = visiblePoints.length > 400 ? 3.4 : visiblePoints.length > 150 ? 4.4 : 5.6;

  return (
    <div className="space-y-4">
      <div className="obs-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-[#102a43]">
              <Compass size={20} className="text-teal-700" />
              Possibility Map
            </h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-700">
              {POSSIBILITY_MAP_DISCLAIMER}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-700">
            <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 tabular-nums">
              {visiblePoints.length} shown · {layout.baseCount} base
              {layout.controlledCount > 0 ? ` · ${layout.controlledCount} controlled` : ""}
            </span>
            <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 tabular-nums">
              Stress-1:{" "}
              {layout.stress === null ? "unavailable" : layout.stress.toFixed(4)}
            </span>
          </div>
        </div>

        {/* Parameter filters — hide points only, never recompute layout */}
        {studies.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50/50 px-3 py-2 text-xs">
            <label className="flex items-center gap-2">
              <span className="font-medium text-slate-700">Study cohort</span>
              <select
                value={studyFilter}
                onChange={(e) => setStudyFilter(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="all">All corpus scenarios</option>
                {studies.map((st) => (
                  <option key={st.studyId} value={st.studyId}>
                    {st.studyName} ({st.totalScenarios})
                  </option>
                ))}
              </select>
            </label>
            {studyFilter !== "all" && (
              <button
                type="button"
                onClick={() => setStudyFilter("all")}
                className="text-[11px] font-medium text-teal-700 underline hover:text-teal-900"
              >
                Show full corpus
              </button>
            )}
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700">Generation method</span>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All visible methods</option>
              {BASE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {POSSIBILITY_METHOD_META[m].label}
                </option>
              ))}
              {showControlled && (
                <option value="controlled">
                  {POSSIBILITY_METHOD_META.controlled.label}
                </option>
              )}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700">Takeoff speed</span>
            <select
              value={takeoffFilter}
              onChange={(e) => setTakeoffFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All takeoff speeds</option>
              {takeoffOptions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700">Regulatory model</span>
            <select
              value={regFilter}
              onChange={(e) => setRegFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All regulatory models</option>
              {regOptions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col justify-between gap-2">
            <label className="flex items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={showControlled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setShowControlled(next);
                  if (!next && methodFilter === "controlled") setMethodFilter("all");
                }}
                className="accent-teal-700"
              />
              Show controlled ({layout.controlledCount})
            </label>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex w-fit items-center gap-1 text-[11px] font-semibold text-teal-800 underline"
              >
                <RotateCcw size={12} />
                Reset filters
              </button>
            )}
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700 tabular-nums">
              Max horizon: {maxHorizon} yrs
            </span>
            <input
              type="range"
              min={1}
              max={50}
              step={1}
              value={maxHorizon}
              onChange={(e) => setMaxHorizon(Number(e.target.value))}
              className="accent-teal-700"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700 tabular-nums">
              Min alignment maturity: {minAlignment.toFixed(2)}
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={minAlignment}
              onChange={(e) => setMinAlignment(Number(e.target.value))}
              className="accent-teal-700"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700 tabular-nums">
              Min enforcement capacity: {minEnforcement.toFixed(2)}
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={minEnforcement}
              onChange={(e) => setMinEnforcement(Number(e.target.value))}
              className="accent-teal-700"
            />
          </label>

          <p className="self-end text-[11px] text-slate-600">
            Filters hide points without recomputing positions. Controlled scenarios project
            without moving other points.
          </p>
        </div>

        {/* Empty state when fewer than 3 non-controlled scenarios */}
        {layout.baseCount < 3 ? (
          <div className="mt-4 grid min-h-[260px] place-content-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 text-center text-sm text-slate-600">
            <p className="font-semibold text-slate-900">
              At least 3 non-controlled scenarios are required for a 2D possibility map.
            </p>
            <p className="mt-1 text-xs">
              Loaded: {layout.baseCount} non-controlled, {layout.controlledCount} controlled.
              Generate or import additional scenarios in Experiments to compute the similarity layout.
            </p>
            <a
              href={routeHref("experiments")}
              className="mt-3 inline-flex justify-center text-xs font-semibold text-teal-800 underline"
            >
              Open Experiments
            </a>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
            <div className="min-w-0">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <svg
                  tabIndex={0}
                  role="application"
                  aria-label={`Interactive 2D possibility map of ${visiblePoints.length} scenarios. Use arrow keys, Home, or End to move between scenarios, and Enter to open the selected scenario. ${POSSIBILITY_MAP_DISCLAIMER}`}
                  aria-activedescendant={activePoint ? `pmap-pt-${activePoint.id}` : undefined}
                  onKeyDown={handleMapKeyDown}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  className="block h-auto w-full focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-teal-600"
                >
                  <title>2D Gower-MDS Possibility Map</title>
                  <desc>{POSSIBILITY_MAP_DISCLAIMER}</desc>
                  {/* No axes, no cluster borders, no density shading */}
                  {projected.map(({ point, cx, cy }) => {
                    const meta = POSSIBILITY_METHOD_META[point.generation_method];
                    const active = activePoint?.id === point.id;
                    return (
                      <g
                        key={point.id}
                        id={`pmap-pt-${point.id}`}
                        role="option"
                        aria-selected={active}
                        className="cursor-pointer"
                        onClick={() => {
                          setActiveId(point.id);
                          onSelectScenario(point.id);
                        }}
                        onPointerEnter={(e) => {
                          if (e.pointerType === "mouse") setActiveId(point.id);
                        }}
                      >
                        <title>
                          {`${point.title} (${meta.label})`}
                        </title>
                        {active && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={markerSize + 5}
                            fill="none"
                            stroke="#076d70"
                            strokeWidth="2"
                            className="obs-map-active-ring"
                          />
                        )}
                        <PossibilityMapMarker
                          shape={meta.shape}
                          cx={cx}
                          cy={cy}
                          size={active ? markerSize + 1.5 : markerSize}
                          color={meta.color}
                          active={active}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Shape + Color Legend */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  {(showControlled
                    ? ([...BASE_METHODS, "controlled"] as GenerationMethod[])
                    : BASE_METHODS
                  ).map((m) => {
                    const meta = POSSIBILITY_METHOD_META[m];
                    return (
                      <span key={m} className="inline-flex items-center gap-1.5">
                        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                          <PossibilityMapMarker
                            shape={meta.shape}
                            cx={7}
                            cy={7}
                            size={4.4}
                            color={meta.color}
                            strokeWidth={0.9}
                          />
                        </svg>
                        {meta.label}
                      </span>
                    );
                  })}
                </div>
                <span className="text-[11px] text-slate-500">
                  Arrow keys / Home / End to browse · Enter or click to open
                </span>
              </div>
            </div>

            {/* Selected scenario readout + fingerprint */}
            <aside
              className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs"
              aria-live="polite"
            >
              {activePoint ? (
                <>
                  <div>
                    <p className="font-semibold text-teal-800">
                      {POSSIBILITY_METHOD_META[activePoint.generation_method].label}
                      {activePoint.isControlled ? " · placed out-of-sample" : ""}
                    </p>
                    <h3 className="mt-0.5 break-words text-sm font-semibold text-slate-900">
                      {activePoint.title}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {activePoint.id}
                      {activePoint.randomSeed !== null ? ` · seed=${activePoint.randomSeed}` : ""}
                    </p>
                  </div>

                  {activeScenario && (
                    <ScenarioFingerprintGlyph
                      scenario={activeScenario}
                      size="detail"
                      showValues
                    />
                  )}

                  <dl className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2.5 text-[11px]">
                    <div>
                      <dt className="text-slate-500">Takeoff speed</dt>
                      <dd className="font-mono text-slate-900">
                        {activePoint.takeoffSpeed ?? "unavailable"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Regulatory model</dt>
                      <dd className="font-mono text-slate-900">
                        {activePoint.regulatoryModel ?? "unavailable"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Horizon</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        {formatNum(activePoint.horizonYears, 0, " yrs")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Missing params</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        {activePoint.missingDimensionCount} / 30
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => onSelectScenario(activePoint.id)}
                      className="obs-primary inline-flex items-center gap-1.5"
                    >
                      Open scenario
                      <ArrowUpRight size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-slate-600">
                  No scenarios match the active filters. Reset filters to inspect the layout.
                </p>
              )}
            </aside>
          </div>
        )}

        <div className="mt-4">
          <ScenarioFingerprintLegend compact />
        </div>
      </div>
    </div>
  );
}

export default PossibilityMapPanel;
