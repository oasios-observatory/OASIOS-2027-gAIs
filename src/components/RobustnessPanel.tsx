import { useEffect, useRef, useState } from "react";
import type { RobustnessResult } from "../../server/robustness";
import { getParameterLabel } from "../utils/parameterLabels";

const fmt = (n: number | null) => (n == null ? "—" : n.toFixed(3));
const interval = (a: number[] | null) =>
  a ? "[" + a.map(fmt).join(", ") + "]" : "Unavailable";
const names = {
  baseline: "Baseline",
  weakest: "Weakest safeguard",
  overlap: "Overlapping pressures",
};
const factorName = (key: string) =>
  key.startsWith("coefficient.")
    ? "Weight · " + key.slice(12)
    : getParameterLabel(key);
type Download = (content: string, name: string, mime: string) => void;

function studyCsv(r: RobustnessResult) {
  const lines = [
    [
      "model",
      "factor",
      "lower",
      "upper",
      "first",
      "first_p025",
      "first_p975",
      "total",
      "total_p025",
      "total_p975",
      "seed",
      "samples",
      "spread_pct",
      "threshold",
      "report_sha256",
    ].join(","),
  ];
  for (const model of r.sensitivity)
    for (const row of model.rankings) {
      const f = r.manifest.factors.find((f) => f.key === row.key)!;
      lines.push(
        [
          model.model,
          row.key,
          f.low,
          f.high,
          row.first,
          ...(row.first_interval ?? [null, null]),
          row.total,
          ...(row.total_interval ?? [null, null]),
          r.manifest.seed,
          r.manifest.samples,
          r.manifest.spread,
          r.manifest.threshold,
          r.report_sha256,
        ].join(","),
      );
    }
  return lines.join("\r\n");
}

export function RobustnessPanel({ download }: { download: Download }) {
  const [study, setStudy] = useState<RobustnessResult>();
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [index, select] = useState(0);
  const [preset, choose] = useState(0);
  const result = study?.sensitivity[index];
  const probe = study?.presets[preset];
  return (
    <details className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-800">
      <summary className="cursor-pointer font-semibold">
        Model robustness · Global sensitivity and coefficient audit
      </summary>
      <p className="my-3 max-w-4xl text-sm text-slate-600">
        How sensitive is the peak flashpoint index to six inputs, five
        coefficients and the choice of equation? This synthetic study keeps the
        remaining inputs fixed. It neither reads nor modifies saved scenarios.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const settings = Object.fromEntries(
            [...fields].map(([key, v]) => [key, Number(v)]),
          );
          if (current.current) return;
          const controller = new AbortController();
          current.current = controller;
          setBusy(true);
          fail("");
          try {
            const response = await fetch("/api/analysis/robustness", {
              method: "POST",
              signal: controller.signal,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(settings),
            });
            const report = await response.json();
            if (!response.ok) throw Error(report.error ?? "Study failed");
            if (controller.signal.aborted) return;
            setStudy(report);
            select(0);
            choose(0);
          } catch (err) {
            if (!controller.signal.aborted) fail((err as Error).message);
          } finally {
            current.current = null;
            setBusy(false);
          }
        }}
      >
        <fieldset
          disabled={busy}
          className="flex flex-wrap items-end gap-3 text-xs font-medium [&_input]:mt-1 [&_input]:block [&_input]:w-32 [&_input]:rounded [&_input]:border [&_input]:p-2 [&_select]:mt-1 [&_select]:block [&_select]:rounded [&_select]:border [&_select]:p-2"
        >
          <label>
            Study seed
            <input
              type="number"
              name="seed"
              required
              min="1"
              max="4294967295"
              defaultValue="606"
            />
          </label>
          <label>
            Base rows
            <select name="samples" defaultValue="512">
              {[128, 256, 512, 1024, 2048].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Coefficient range
            <select name="spread" defaultValue="25">
              {[10, 25, 50].map((n) => (
                <option key={n} value={n}>
                  ±{n}%
                </option>
              ))}
            </select>
          </label>
          <label>
            Index threshold
            <input
              type="number"
              name="threshold"
              required
              min="0.001"
              max="0.999"
              step="0.001"
              defaultValue="0.65"
            />
          </label>
          <button className="rounded bg-teal-800 px-4 py-2.5 font-semibold text-white disabled:opacity-50">
            {busy ? "Computing…" : "Run robustness study"}
          </button>
        </fieldset>
        {busy && (
          <div className="mt-3 flex items-center gap-3">
            <span role="status">Computing three equations. Previous results remain available.</span>
            <button type="button" className="rounded border px-3 py-2"
              onClick={() => current.current?.abort()}>Cancel study</button>
          </div>
        )}
      </form>
      {error && (
        <p role="alert" className="mt-3 text-rose-800">
          {error}
        </p>
      )}
      {study && result && probe && (
        <div className="mt-5 space-y-5 border-t pt-4 [&_td]:p-2 [&_th]:p-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <p role="status" className="mr-auto">
              Completed · seed {study.manifest.seed} · {study.manifest.samples}{" "}
              base rows · ±{study.manifest.spread}% · threshold{" "}
              {study.manifest.threshold} ·{" "}
              {study.manifest.evaluations_per_model.toLocaleString()}{" "}
              evaluations per equation
            </p>
            <button
              className="rounded border px-3 py-2"
              onClick={() =>
                download(
                  JSON.stringify(study, null, 2),
                  "oasios-robustness-" +
                    study.report_sha256.slice(0, 10) +
                    ".json",
                  "application/json",
                )
              }
            >
              Study JSON
            </button>
            <button
              className="rounded border px-3 py-2"
              onClick={() =>
                download(
                  studyCsv(study),
                  "oasios-sensitivity-" +
                    study.report_sha256.slice(0, 10) +
                    ".csv",
                  "text/csv",
                )
              }
            >
              Sensitivity CSV
            </button>
          </div>
          <section>
            <h4 className="font-semibold">Paired equation comparison</h4>
            <p className="mt-1 text-xs text-slate-600">
              Select an equation to inspect its variance estimates. Crossings
              count threshold classifications that differ from baseline across{" "}
              {study.manifest.paired_cases} identical input vectors.
              Crossings depend on the chosen stress-index cutoff and describe
              sensitivity to the equation under this design.
            </p>
            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              {study.sensitivity.map((s, i) => (
                <button
                  key={s.model}
                  aria-pressed={i === index}
                  onClick={() => select(i)}
                  className={
                    "rounded-lg border p-3 text-left " +
                    (i === index
                      ? "border-teal-700 bg-teal-50"
                      : "border-slate-200")
                  }
                >
                  <strong>{names[s.model]}</strong>
                  <span className="my-2 block text-xs">
                    {study.formulations[s.model]}
                  </span>
                  <span className="block text-xs tabular-nums">
                    Mean peak {fmt(s.mean)} · Mean absolute shift{" "}
                    {fmt(s.mean_absolute_shift)} · {s.threshold_flips} crossings
                  </span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4 className="font-semibold">
              {names[result.model]} · Jansen sensitivity estimates
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              First-order effects measure individual contributions to variance.
              Total effects include interactions. Brackets show 95% bootstrap
              intervals from 100 paired-row resamples. They describe sampling
              variation under the selected equation and input ranges. Small
              rank differences warrant checking larger samples and additional
              seeds. Sampling noise can put estimates outside 0–1. Bars use a
              0–1 scale. Dashes indicate undefined estimates.
            </p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-right text-xs tabular-nums">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="text-left">Factor</th>
                    <th>Uniform range</th>
                    <th>First order</th>
                    <th>Total effect</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rankings.map((row) => {
                    const f = study.manifest.factors.find(
                      (v) => v.key === row.key,
                    )!;
                    return (
                      <tr key={row.key} className="border-t">
                        <th
                          scope="row"
                          className="min-w-40 text-left font-medium"
                        >
                          {factorName(row.key)}
                          <span className="mt-1 block h-1.5 rounded bg-slate-100">
                            <span
                              className="block h-full rounded bg-teal-700"
                              style={{
                                width:
                                  Math.max(0, Math.min(1, row.total ?? 0)) *
                                    100 +
                                  "%",
                              }}
                            />
                          </span>
                        </th>
                        <td className="whitespace-nowrap">
                          {fmt(f.low)} – {fmt(f.high)}
                        </td>
                        <td>
                          {fmt(row.first)}
                          <span className="block whitespace-nowrap text-slate-500">
                            {interval(row.first_interval)}
                          </span>
                        </td>
                        <td>
                          {fmt(row.total)}
                          <span className="block whitespace-nowrap text-slate-500">
                            {interval(row.total_interval)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <section className="space-y-2">
            <h4 className="font-semibold">
              Canonical stress tests ·{" "}
              {study.presets.filter((p) => p.conclusion === "sensitive").length}{" "}
              of {study.presets.length} threshold-sensitive
            </h4>
            <p className="text-xs text-slate-600">
              Each range covers three nominal equations and the baseline with
              one coefficient at a time at its lower or upper bound. Select a
              preset for its coefficient audit. These are model indices, not
              event probabilities.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs tabular-nums">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="text-left">Preset</th>
                    {study.models.map((m) => (
                      <th key={m}>{names[m]}</th>
                    ))}
                    <th>Tested range</th>
                    <th>Threshold</th>
                  </tr>
                </thead>
                <tbody>
                  {study.presets.map((p, i) => (
                    <tr
                      key={p.id}
                      className={
                        "border-t " + (i === preset ? "bg-teal-50" : "")
                      }
                    >
                      <th className="text-left">
                        <button
                          aria-pressed={preset === i}
                          onClick={() => choose(i)}
                          className="text-left text-teal-800 underline"
                        >
                          {p.label}
                        </button>
                      </th>
                      {p.values.map((v, j) => (
                        <td key={j}>{fmt(v)}</td>
                      ))}
                      <td className="whitespace-nowrap">
                        {fmt(p.min)} – {fmt(p.max)}
                      </td>
                      <td
                        className={
                          p.conclusion === "sensitive"
                            ? "font-semibold text-amber-800"
                            : ""
                        }
                      >
                        {p.conclusion === "above_or_equal"
                          ? "At or above"
                          : p.conclusion === "below"
                            ? "Below"
                            : "Sensitive"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h4 className="pt-2 font-semibold">
              Coefficient audit · {probe.label}
            </h4>
            <p className="text-xs">
              All five values are heuristic. The tested ranges reflect the
              selected stress setting. Protection is subtracted. Baseline peak{" "}
              {fmt(probe.values[0])}.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs tabular-nums">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="text-left">Assumption</th>
                    <th>Nominal</th>
                    <th>Bounds</th>
                    <th>Peak at low</th>
                    <th>Peak at high</th>
                    <th>Crossing</th>
                  </tr>
                </thead>
                <tbody>
                  {study.register.map((c, i) => (
                    <tr className="border-t" key={c.key}>
                      <th className="text-left">
                        {c.key}
                        <span className="block font-normal">{c.rationale}</span>
                      </th>
                      <td>{fmt(c.nominal)}</td>
                      <td className="whitespace-nowrap">
                        {fmt(c.low)} – {fmt(c.high)}
                      </td>
                      <td>{fmt(probe.audit[i].low)}</td>
                      <td>{fmt(probe.audit[i].high)}</td>
                      <td>{probe.audit[i].flips ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="break-all text-xs text-slate-500">
              Report SHA-256 · {study.report_sha256}
            </p>
          </section>
        </div>
      )}
    </details>
  );
}
