import { useMemo } from "react";
import { ArrowUpRight, Compass } from "lucide-react";
import type { GenerationMethod, ScenarioItem } from "../types";
import {
  buildMapProjector,
  computePossibilityMapLayout,
  POSSIBILITY_MAP_PREVIEW_NOTE,
  POSSIBILITY_METHOD_META,
} from "../utils/possibilityMap";
import { routeHref } from "../utils/workflow";
import { PossibilityMapMarker } from "./PossibilityMapMarker";

const PREVIEW_W = 560;
const PREVIEW_H = 220;

export function PossibilityMapPreview({ scenarios }: { scenarios: ScenarioItem[] }) {
  const layout = useMemo(() => computePossibilityMapLayout(scenarios), [scenarios]);

  const projected = useMemo(() => {
    const projector = buildMapProjector(layout.basePoints, PREVIEW_W, PREVIEW_H, 20);
    return layout.basePoints.map((pt) => ({
      point: pt,
      ...projector(pt.x, pt.y),
    }));
  }, [layout.basePoints]);

  const presentMethods = useMemo(() => {
    const seen = new Set<GenerationMethod>();
    for (const p of layout.basePoints) seen.add(p.generation_method);
    return (Object.keys(POSSIBILITY_METHOD_META) as GenerationMethod[]).filter((m) =>
      seen.has(m),
    );
  }, [layout.basePoints]);

  return (
    <section
      className="obs-card flex min-w-0 flex-col p-4 sm:p-5"
      aria-labelledby="possibility-map-preview-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id="possibility-map-preview-heading"
            className="flex items-center gap-2 font-semibold text-[#102a43]"
          >
            <Compass size={19} className="text-teal-700" />
            Possibility map
          </h3>
          <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
            {layout.baseCount} {layout.baseCount === 1 ? "scenario" : "scenarios"}
            {layout.controlledCount > 0
              ? ` · ${layout.controlledCount} controlled hidden`
              : ""}
            {layout.stress !== null && layout.baseCount >= 3
              ? ` · stress ${layout.stress.toFixed(3)}`
              : ""}
          </p>
        </div>
        <a
          href={routeHref("possibility-map")}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:border-teal-500"
        >
          Open possibility map
          <ArrowUpRight size={14} />
        </a>
      </div>

      {layout.baseCount < 3 ? (
        <div className="mt-3 grid min-h-[180px] place-content-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-600">
          <p className="font-medium text-slate-800">
            At least 3 non-controlled scenarios are needed to draw a similarity map.
          </p>
          <p className="mt-1">
            Currently {layout.baseCount} non-controlled{" "}
            {layout.baseCount === 1 ? "scenario" : "scenarios"} loaded.
          </p>
        </div>
      ) : (
        <div className="mt-3">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <svg
              role="img"
              aria-label={`Preview possibility map of ${layout.baseCount} non-controlled scenarios. ${POSSIBILITY_MAP_PREVIEW_NOTE}`}
              viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}
              className="block h-[200px] w-full"
            >
              <title>Possibility map preview</title>
              <desc>{POSSIBILITY_MAP_PREVIEW_NOTE}</desc>
              {projected.map(({ point, cx, cy }) => {
                const meta = POSSIBILITY_METHOD_META[point.generation_method];
                return (
                  <PossibilityMapMarker
                    key={point.id}
                    shape={meta.shape}
                    cx={cx}
                    cy={cy}
                    size={layout.baseCount > 250 ? 3.2 : 4.6}
                    color={meta.color}
                    strokeWidth={0.9}
                  />
                );
              })}
            </svg>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
            {presentMethods.map((m) => {
              const meta = POSSIBILITY_METHOD_META[m];
              return (
                <span key={m} className="inline-flex items-center gap-1.5">
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <PossibilityMapMarker
                      shape={meta.shape}
                      cx={6}
                      cy={6}
                      size={4}
                      color={meta.color}
                      strokeWidth={0.8}
                    />
                  </svg>
                  {meta.label}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <p className="mt-2.5 text-[11px] text-slate-600">{POSSIBILITY_MAP_PREVIEW_NOTE}</p>
    </section>
  );
}

export default PossibilityMapPreview;
