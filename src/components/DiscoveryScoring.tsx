import { useState } from "react";
import {
  evaluateBenchmark,
  type BenchmarkRow,
} from "../utils/discoveryBenchmark";
import challenge from "../../config/benchmarks/discovery-challenge-v1.json";

const pct = (n: number | null) =>
  n === null ? "—" : (100 * n).toFixed(1) + "%";

export function DiscoveryScoring() {
  const [split, select] = useState<BenchmarkRow["split"]>("development");
  const [report, setReport] = useState<ReturnType<typeof evaluateBenchmark>>();
  const [label, setLabel] = useState("");
  const [error, fail] = useState("");
  const [busy, pending] = useState(false);
  async function score(file?: File) {
    pending(true);
    fail("");
    setReport(undefined);
    try {
      const input = file ? JSON.parse(await file.text()) : challenge;
      setReport(evaluateBenchmark(input, file ? split : "development"));
      setLabel(
        file
          ? file.name + " · supplied labels"
          : "Synthetic challenge · 20 languages · no independent human validation",
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : "Could not read labels");
    } finally {
      pending(false);
    }
  }
  return (
    <div className="space-y-3 border-t pt-3">
      <h3>Score a labeled dataset</h3>
      <p>
        Scoring runs in this browser. It evaluates lexical retrieval and concept
        mapping. Reserve the held-out split for final evaluation.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Split{" "}
          <select
            disabled={busy}
            value={split}
            onChange={(e) => {
              select(e.target.value as BenchmarkRow["split"]);
              setReport(undefined);
              fail("");
            }}
          >
            <option value="development">Development</option>
            <option value="heldout">Held out</option>
          </select>
        </label>
        <label>
          Labels{" "}
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            className="max-w-full"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void score(file);
            }}
          />
        </label>
        {split === "development" && (
          <button disabled={busy} onClick={() => void score()}>
            Run synthetic challenge
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}
      {report && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          <p className="font-medium">
            {label} · {report.split}
          </p>
          <p>
            {report.overall.n} rows · {report.overall.events} events ·{" "}
            {report.overall.sources}{" "}
            {report.overall.sources === 1 ? "source" : "sources"} · Macro F1{" "}
            {pct(report.macro_f1)} across {report.macro_languages} languages
            with defined scores
          </p>
          <p>
            Paired reviews {report.overall.paired} · Agreement{" "}
            {pct(report.overall.agreement)} · Cohen’s κ{" "}
            {report.overall.cohen_kappa?.toFixed(3) ?? "—"}
          </p>
          <div className="overflow-auto">
            <table className="w-full text-right text-xs tabular-nums [&_td]:p-2 [&_th]:p-2">
              <thead>
                <tr>
                  {[
                    "Language",
                    "Rows",
                    "Precision",
                    "Recall",
                    "F1",
                    "Language accuracy",
                    "Exact paths",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries({
                  Overall: report.overall,
                  ...report.by_language,
                }).map(([code, r]) => (
                  <tr className="border-t" key={code}>
                    <th scope="row">{code}</th>
                    <td>{r.n}</td>
                    <td>{pct(r.precision)}</td>
                    <td>{pct(r.recall)}</td>
                    <td>{pct(r.f1)}</td>
                    <td>{pct(r.language_accuracy)}</td>
                    <td>{pct(r.exact_path_accuracy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs">
            A dash indicates insufficient data. Review provenance requires
            separate verification.
          </p>
          <details>
            <summary className="cursor-pointer">
              Concept scores, confusion counts and retrieval errors
            </summary>
            <pre className="max-h-72 overflow-auto text-xs">
              {JSON.stringify(report, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
