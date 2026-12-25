import { useState } from "react";
import { ArrowUpRight, ChartScatter, GitCompareArrows } from "lucide-react";
import type { GenerationMethod, ScenarioItem } from "../types";
import { routeHref } from "../utils/workflow";
import { isIndex, methods } from "../utils/trajectoryComparison";
const colors: Record<GenerationMethod, string> = {
  evidence_based: "#087F83",
  speculative: "#6154b4",
  genetic: "#bb4836",
  multi_asi: "#b36a0b",
  controlled: "#315372",
};
export function ScenarioLandscape({
  scenarios,
}: {
  scenarios: ScenarioItem[];
}) {
  const [method, setMethod] = useState("all");
  const [selected, select] = useState("");
  const [full, scale] = useState(false);
  const candidates = scenarios.filter(
    (s) => method === "all" || s.generation_method === method,
  );
  const points = candidates.flatMap((s) => {
    const t = s.assembled_data?.trajectory;
    return t &&
      isIndex(t.peak_flashpoint_risk) &&
      Number.isFinite(t.horizon_years) &&
      t.horizon_years > 0
      ? [{ s, x: t.horizon_years, y: t.peak_flashpoint_risk }]
      : [];
  });
  const current = points.find((p) => p.s.id === selected) ?? points[0];
  const xMax = 5 * Math.ceil(points.reduce((m, p) => Math.max(m, p.x), 5) / 5);
  const min = full
    ? 0
    : Math.max(
        0,
        Math.floor(points.reduce((m, p) => Math.min(m, p.y), 1) * 10 - 0.35) /
          10,
      );
  const max = full
    ? 1
    : Math.min(
        1,
        Math.ceil(points.reduce((m, p) => Math.max(m, p.y), 0) * 10 + 0.35) /
          10,
      );
  const left = (x: number) => (100 * x) / xMax + "%";
  const top = (y: number) => (100 * (max - y)) / (max - min) + "%";
  return (
    <section
      className="obs-card flex min-w-0 flex-col p-4 sm:p-5"
      aria-labelledby="landscape"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="landscape" className="flex items-center gap-2 font-semibold">
          <ChartScatter size={19} className="text-teal-700" />
          Scenario landscape
        </h3>
        <select
          aria-label="Filter landscape by generation method"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        >
          <option value="all">All methods</option>
          {Object.entries(methods).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="mb-3 mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-600">
        <span>
          Peak flashpoint index · {points.length} of {candidates.length}{" "}
          scenarios plotted
        </span>
        <label className="flex gap-1.5">
          <input
            type="checkbox"
            className="accent-teal-700"
            checked={full}
            onChange={(e) => scale(e.target.checked)}
          />
          Full 0–1 scale
        </label>
      </div>
      {current ? (
        <>
          <div
            className="mx-3 mb-9 ml-10 mt-2 min-h-48 flex-1 relative text-xs tabular-nums text-slate-500"
            role="group"
            aria-label="Peak flashpoint index by horizon in years"
          >
            {Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className="absolute inset-x-0 border-t border-slate-200"
                style={{ top: i * 25 + "%" }}
              >
                <span className="absolute whitespace-nowrap right-full -translate-y-1/2 pr-3">
                  {(max - ((max - min) * i) / 4).toFixed(2)}
                </span>
              </div>
            ))}
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="absolute inset-y-0 border-l border-dashed border-slate-200"
                style={{ left: i * 20 + "%" }}
              >
                <span className="absolute whitespace-nowrap top-full mt-2 -translate-x-1/2">
                  {(i * xMax) / 5}y
                </span>
              </div>
            ))}
            <div
              className="pointer-events-none absolute bottom-0 border-l border-dashed border-slate-500"
              style={{ left: left(current.x), top: top(current.y) }}
            />
            {points.map((p) => {
              const active = p === current;
              const label =
                methods[p.s.generation_method] +
                " · " +
                p.s.title +
                " · " +
                p.x +
                " years · " +
                p.y.toFixed(3);
              return (
                <button
                  key={p.s.id}
                  aria-pressed={active}
                  title={label}
                  aria-label={label}
                  tabIndex={-1}
                  onClick={() => select(p.s.id)}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") select(p.s.id);
                  }}
                  className="absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
                  style={{ left: left(p.x), top: top(p.y) }}
                >
                  <span
                    className={
                      "size-3.5 border-2 border-white " +
                      (p.s.generation_method === "controlled"
                        ? "rotate-45"
                        : "rounded-full")
                    }
                    style={{
                      background: colors[p.s.generation_method],
                      boxShadow: active
                        ? "0 0 0 2px " +
                          colors[p.s.generation_method] +
                          ", 0 0 0 6px " +
                          colors[p.s.generation_method] +
                          "22"
                        : undefined,
                    }}
                  />
                </button>
              );
            })}
          </div>
          <div className="mb-3 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-slate-600">
            {Object.entries(methods).map(
              ([key, label]) =>
                points.some((p) => p.s.generation_method === key) && (
                  <span key={key} className="inline-flex items-center gap-1.5">
                    <span
                      className={
                        "size-2.5 " +
                        (key === "controlled" ? "rotate-45" : "rounded-full")
                      }
                      style={{ background: colors[key as GenerationMethod] }}
                    />
                    {label}
                  </span>
                ),
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
            <div className="min-w-0 flex-1 basis-52">
              <select
                aria-label="Select plotted scenario"
                className="w-full truncate bg-transparent text-sm font-semibold"
                value={current.s.id}
                onChange={(e) => select(e.target.value)}
              >
                {points.map((p) => (
                  <option key={p.s.id} value={p.s.id}>
                    {p.s.title} · {p.s.id.slice(0, 8)}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs tabular-nums text-slate-600">
                {methods[current.s.generation_method]} · {current.x} years ·
                Peak {current.y.toFixed(3)} ·{" "}
                {current.s.status === "validated"
                  ? "Checks passed"
                  : current.s.status}
                {current.s.assembled_data.provenance?.trajectory_reconstructed
                  ? " · Reconstructed"
                  : ""}
              </p>
            </div>
            <div className="flex gap-3 text-xs font-semibold text-teal-800">
              <a
                className="inline-flex items-center gap-1"
                href={routeHref(
                  "scenarios",
                  new URLSearchParams({ scenario: current.s.id }).toString(),
                )}
              >
                Inspect
                <ArrowUpRight size={14} />
              </a>
              <a
                className="inline-flex items-center gap-1"
                href={routeHref(
                  "compare",
                  new URLSearchParams({ a: current.s.id }).toString(),
                )}
              >
                <GitCompareArrows size={15} />
                Compare
              </a>
            </div>
          </div>
        </>
      ) : (
        <div className="grid min-h-56 place-content-center gap-3 text-center text-sm text-slate-600">
          <p>No trajectories with both a horizon and a peak index.</p>
          {method !== "all" ? (
            <button
              onClick={() => setMethod("all")}
              className="text-teal-800 underline"
            >
              Show all methods
            </button>
          ) : (
            <a
              className="text-teal-800 underline"
              href={routeHref("experiments")}
            >
              Open experiments
            </a>
          )}
        </div>
      )}
    </section>
  );
}
