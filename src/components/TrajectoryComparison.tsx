import { useMemo, useState, useSyncExternalStore } from "react";
import { AlertTriangle, ArrowLeftRight, Download, ArrowUpRight } from "lucide-react";
import { routeHref, go } from "../utils/workflow";
import { explainScenarioPair } from "../utils/comparisonExplainer";
import { ObsDataValue, ObsScrollRegion } from "./ui/ObservatoryPrimitives";
import {
  comparisonCsv,
  methods,
  metricNames,
  pairedPhases,
  pairFor,
  type Metric,
} from "../utils/trajectoryComparison";
import type { ScenarioItem } from "../types";

const colors = ["#087F83", "#7350A3"];
const fmt = (n: number | null) => (n === null ? "—" : n.toFixed(3));
function download(a: ScenarioItem, b: ScenarioItem, metric: Metric) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([comparisonCsv(a, b, metric)], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "oasios-" + metric + "-comparison.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function onSizeChange(notify: () => void) {
  const media = matchMedia("(max-width: 640px)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export default function TrajectoryComparison({
  scenarios,
  query,
}: {
  scenarios: ScenarioItem[];
  query: URLSearchParams;
}) {
  const [phase, focus] = useState(2);
  const { a, b } = pairFor(scenarios, query.get("a"), query.get("b"));
  const raw = query.get("metric") ?? "";
  const metric: Metric = Object.hasOwn(metricNames, raw)
    ? (raw as Metric)
    : "flashpoint_risk";
  const bands = query.get("bands") !== "off";
  function change(fields: Record<string, string>) {
    go(
      "compare",
      new URLSearchParams({
        ...(a ? { a: a.id } : {}),
        ...(b ? { b: b.id } : {}),
        metric,
        bands: bands ? "on" : "off",
        ...fields,
      }).toString(),
    );
  }
  const rows = a && b && a.id !== b.id ? pairedPhases(a, b, metric) : null;
  const explanation = useMemo(
    () => (a && b && a.id !== b.id ? explainScenarioPair(a, b) : null),
    [a, b],
  );
  const [showInputDiff, setShowInputDiff] = useState(false);
  const point = rows?.[phase];
  const compact = useSyncExternalStore(
    onSizeChange,
    () => matchMedia("(max-width: 640px)").matches,
  );
  const spacing = compact ? 82 : 194;
  const x = (i: number) => 64 + spacing * i,
    y = (v: number) => 269 - 245 * v;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="obs-page-heading">
            Compare trajectories
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Aligned by development phase. Calendar years can differ.
            {a && b && a.id !== b.id && (
              <a
                className="ml-2 text-teal-800 underline"
                href={routeHref(
                  "compare",
                  new URLSearchParams({
                    a: a.id,
                    b: b.id,
                    metric,
                    bands: bands ? "on" : "off",
                  }).toString(),
                )}
              >
                Link to this pair
              </a>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={!rows}
            className="obs-secondary"
            onClick={() => a && b && change({ a: b.id, b: a.id })}
          >
            <ArrowLeftRight size={15} />
            Swap A and B
          </button>
          <button
            disabled={
              !rows?.some((r) => r.a.value !== null || r.b.value !== null)
            }
            className="obs-primary"
            onClick={() => a && b && download(a, b, metric)}
          >
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[a, b].map((s, i) => (
          <section key={i} className="obs-card min-w-0 p-4">
            <div className="flex items-center justify-between gap-3 text-sm">
              <strong style={{ color: colors[i] }}>
                Scenario {i ? "B · dashed" : "A · solid"}
              </strong>
              {s && (
                <a
                  className="inline-flex items-center gap-1 text-teal-800 underline"
                  href={routeHref(
                    "scenarios",
                    new URLSearchParams({ scenario: s.id }).toString(),
                  )}
                >
                  Inspect
                  <ArrowUpRight size={14} />
                </a>
              )}
            </div>
            <select
              aria-label={i ? "Scenario B" : "Scenario A"}
              className="mt-3 w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={s?.id ?? ""}
              onChange={(e) => change({ [i ? "b" : "a"]: e.target.value })}
            >
              <option value="" disabled>
                Choose a scenario
              </option>
              {scenarios.map((r) => (
                <option
                  key={r.id}
                  value={r.id}
                  disabled={r.id === (i ? a : b)?.id}
                >
                  {r.title} · {r.id.slice(0, 8)}
                  {!r.assembled_data.trajectory ? " · No trajectory" : ""}
                </option>
              ))}
            </select>
            {s && (
              <p className="mt-2 break-words text-xs leading-5 text-slate-600">
                {methods[s.generation_method]} ·{" "}
                {s.status === "validated" ? "Checks passed" : s.status} ·{" "}
                {s.assembled_data.trajectory?.horizon_years ?? "—"} years ·{" "}
                {s.assembled_data.provenance?.trajectory_reconstructed
                  ? "Reconstructed"
                  : s.assembled_data.trajectory
                    ? "Stored trajectory"
                    : "Trajectory unavailable"}
              </p>
            )}
          </section>
        ))}
      </div>
      {!rows || !point ? (
        <div className="obs-card p-6 text-sm">
          Choose two different scenarios available in this workspace.{" "}
          <a className="underline" href={routeHref("experiments")}>
            Open experiments
          </a>
        </div>
      ) : (
        <section className="obs-card p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="text-sm font-semibold">
              Metric{" "}
              <select
                className="rounded-lg border border-slate-300 p-2 font-normal"
                aria-label="Metric"
                value={metric}
                onChange={(e) => change({ metric: e.target.value })}
              >
                {Object.entries(metricNames).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                className="accent-teal-700"
                type="checkbox"
                checked={bands}
                onChange={(e) =>
                  change({ bands: e.target.checked ? "on" : "off" })
                }
              />
              Show model bands
            </label>
          </div>
          <div
            aria-live="polite"
            className="my-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm tabular-nums"
          >
            <strong>{point.a.label}</strong>
            <span className="text-teal-800">A · {fmt(point.a.value)}</span>
            <span className="text-violet-800">B · {fmt(point.b.value)}</span>
            <span>B − A · {fmt(point.delta)}</span>
          </div>
          <ObsScrollRegion label={`${metricNames[metric]} trajectory comparison chart`}>
            <svg
              className="w-full"
              viewBox={compact ? "0 0 435 315" : "0 0 920 315"}
              role="img"
              aria-label={
                metricNames[metric] +
                " by phase. Exact values in the comparison table."
              }
            >
              {[0, 0.25, 0.5, 0.75, 1].map((n) => (
                <g key={n}>
                  <text
                    x="48"
                    textAnchor="end"
                    y={y(n) + 5}
                    fontSize="14"
                    fill="#526478"
                  >
                    {n.toFixed(2)}
                  </text>
                  <line
                    x1="64"
                    x2={x(4)}
                    y1={y(n)}
                    y2={y(n)}
                    stroke="#dbe4ed"
                  />
                </g>
              ))}
              <line
                x1={x(phase)}
                x2={x(phase)}
                y1="24"
                y2="269"
                stroke="#899bad"
                strokeDasharray="3 4"
              />
              {(["a", "b"] as const).map((side, j) => (
                <g key={side} fill={colors[j]} stroke={colors[j]}>
                  {rows.map((r, i) => {
                    const p = r[side],
                      q = rows[i + 1]?.[side];
                    return (
                      <g key={p.id}>
                        {bands &&
                          p.low !== null &&
                          p.high !== null &&
                          q &&
                          q.low !== null &&
                          q.high !== null && (
                            <polygon
                              points={[
                                [x(i), y(p.low)],
                                [x(i + 1), y(q.low)],
                                [x(i + 1), y(q.high)],
                                [x(i), y(p.high)],
                              ].join(" ")}
                              fillOpacity=".10"
                              stroke="none"
                            />
                          )}
                        {p.value !== null && q && q.value !== null && (
                          <line
                            x1={x(i)}
                            x2={x(i + 1)}
                            y1={y(p.value)}
                            y2={y(q.value)}
                            strokeWidth="3"
                            strokeDasharray={j ? "8 6" : undefined}
                          />
                        )}
                        {p.value !== null &&
                          (j ? (
                            <rect
                              x={x(i) - 4}
                              y={y(p.value) - 4}
                              width="8"
                              height="8"
                            />
                          ) : (
                            <circle
                              cx={x(i)}
                              cy={y(p.value)}
                              r="6"
                              fill="white"
                              strokeWidth="3"
                            />
                          ))}
                      </g>
                    );
                  })}
                </g>
              ))}
              {rows.map((r, i) => (
                <g key={r.a.id}>
                  <text
                    x={x(i)}
                    y="297"
                    textAnchor="middle"
                    fill="#334a62"
                    fontSize="15"
                  >
                    {compact
                      ? ["Base", "Catalyst", "Accel.", "Inflect.", "Stable"][i]
                      : r.a.label}
                  </text>
                  <rect
                    x={x(i) - spacing / 2}
                    width={spacing}
                    y="10"
                    height="300"
                    fill="transparent"
                    onPointerEnter={() => focus(i)}
                    onClick={() => focus(i)}
                  />
                </g>
              ))}
            </svg>
          </ObsScrollRegion>
          <p className="my-3 text-xs leading-5 text-slate-600">
            Choose a phase below to inspect it. Shading shows stored model
            bounds where available. Gaps and dashes indicate missing data. All
            indices use a 0–1 scale.
          </p>
          <ObsScrollRegion label={`${metricNames[metric]} aligned phase comparison table`}>
            <table className="obs-density-table w-full whitespace-nowrap text-right text-sm tabular-nums">
              <thead className="bg-slate-50">
                <tr>
                  <th className="text-left">Phase</th>
                  <th>Year A (yrs)</th>
                  <th>A (0–1 index)</th>
                  <th>Year B (yrs)</th>
                  <th>B (0–1 index)</th>
                  <th>B − A (index Δ)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.a.id}
                    className={
                      phase === i ? "bg-teal-50" : "border-t border-slate-100"
                    }
                  >
                    <th className="text-left font-medium">
                      <button
                        type="button"
                        aria-pressed={phase === i}
                        onClick={() => focus(i)}
                        className="text-teal-800 underline cursor-pointer"
                      >
                        {r.a.label}
                      </button>
                    </th>
                    {[r.a, r.b].flatMap((p, j) => [
                      <td key={"year" + j}>{p.year ?? "—"}</td>,
                      <td key={"score" + j}>
                        <ObsDataValue value={p.value} />
                        {bands && p.low !== null && (
                          <span className="block text-xs text-slate-600">
                            [<ObsDataValue value={p.low} />, <ObsDataValue value={p.high} />]
                          </span>
                        )}
                      </td>,
                    ])}
                    <td><ObsDataValue value={r.delta} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ObsScrollRegion>

          {explanation && (
            <div className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10.5px] font-medium text-slate-500 uppercase">Seed match</div>
                  <div className="mt-0.5 font-semibold text-[#102a43]">
                    {explanation.seedMatch === "matched"
                      ? `Matched (${explanation.seedA})`
                      : explanation.seedMatch === "different"
                        ? `Different (${explanation.seedA} vs ${explanation.seedB})`
                        : "Unavailable"}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10.5px] font-medium text-slate-500 uppercase">Ontology inputs</div>
                  <div className="mt-0.5 font-semibold text-[#102a43] tabular-nums">
                    {explanation.changedInputs.length} changed · {explanation.unchangedCount} unchanged
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10.5px] font-medium text-slate-500 uppercase">Invariant repairs</div>
                  <div className="mt-0.5 font-semibold text-[#102a43] tabular-nums">
                    A: {explanation.repairCountA} · B: {explanation.repairCountB}
                  </div>
                  {explanation.entityNameRepairedCount > 0 && (
                    <div className="mt-0.5 text-[10px] font-medium text-amber-800">
                      Entity-name repaired: {explanation.entityNameRepairedCount}/2
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10.5px] font-medium text-slate-500 uppercase">Evidence coverage</div>
                  <div className="mt-0.5 font-semibold text-[#102a43] tabular-nums">
                    A: {explanation.evidenceCountA} · B: {explanation.evidenceCountB} linked signals
                  </div>
                </div>
              </div>

              {explanation.compatibilityWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-amber-950 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle size={14} className="text-amber-700 shrink-0" />
                    Compatibility &amp; interpretation notes
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11.5px]">
                    {explanation.compatibilityWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.changedInputs.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowInputDiff((v) => !v)}
                    className="font-medium text-teal-800 underline cursor-pointer"
                  >
                    {showInputDiff
                      ? "Hide changed ontology inputs"
                      : `Inspect ${explanation.changedInputs.length} changed input${explanation.changedInputs.length === 1 ? "" : "s"} (${explanation.unchangedCount} unchanged)`}
                  </button>
                  {showInputDiff && (
                    <div className="mt-2 max-h-60 overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-[11.5px] border-collapse">
                        <thead className="bg-slate-50 text-slate-600 sticky top-0">
                          <tr>
                            <th className="p-2 font-semibold">Parameter</th>
                            <th className="p-2 font-semibold">Baseline A</th>
                            <th className="p-2 font-semibold">Alternative B</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {explanation.changedInputs.map((d) => (
                            <tr key={d.path}>
                              <td className="p-2 font-sans text-slate-800">
                                {d.label}
                                <span className="block font-mono text-[10px] text-slate-400">
                                  {d.path}
                                </span>
                              </td>
                              <td className="p-2 text-slate-700">{String(d.aValue ?? "—")}</td>
                              <td className="p-2 text-teal-900 font-medium">{String(d.bValue ?? "—")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="mt-4 text-xs text-slate-600">
            Descriptive comparison only — not a causal estimate. Controlled scenarios are
            counterfactuals excluded from pooled statistics. The flashpoint index (0–1) has no
            calibrated probability interpretation.
          </p>
        </section>
      )}
    </div>
  );
}
