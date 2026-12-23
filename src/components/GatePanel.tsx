import { useState } from "react";
import type { CollisionPair, DiagnosticGateAssessment, ExperimentSummary, ScenarioItem } from "../types";
import { go } from "../utils/workflow";
const pct = (x: number) => Number((x * 100).toFixed(4)) + "%";
function section(sc: ScenarioItem | undefined, path: string) {
  const v = path
    .split(".")
    .reduce<unknown>(
      (obj, k) => (obj && typeof obj === "object" ? (obj as Record<string, unknown>)[k] : undefined),
      sc?.assembled_data.scenario,
    );
  return Array.isArray(v) ? v.join(" • ") : String(v ?? "Section unavailable");
}
function highlight(text: string, other: string) {
  const words = new Set(other.toLowerCase().split(/\s+/));
  return text.split(/(\s+)/).map((w, i) => (words.has(w.toLowerCase()) ? <mark key={i}>{w}</mark> : w));
}
export function GatePanel({
  experiments,
  scenarios,
  report,
  signals,
  validationRecords,
  sourceGovernanceOverrides,
  id,
}: {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: import("../types").SignalItem[];
  validationRecords: import("../types").ValidationRecord[];
  sourceGovernanceOverrides: import("../types").SourceGovernanceOverride[];
  report?: DiagnosticGateAssessment;
  id: string | null;
}) {
  const [preview, setPreview] = useState<DiagnosticGateAssessment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const historical = id ? experiments.find((e) => e.id === id)?.diagnostic_gate : report;
  const gate = preview ?? historical;
  async function reassess() {
    setBusy(true);
    setError("");
    try {
      const batch = scenarios.filter((s) => s.experiment_id === id);
      const ids = new Set(batch.map((s) => s.id));
      const response = await fetch("/api/pipeline/reassess-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experimentId: id,
          scenarios: batch,
          signals,
          validationRecords: validationRecords.filter((r) => ids.has(r.scenario_id)),
          sourceGovernanceOverrides,
        }),
      });
      if (!response.ok) throw Error("Unable to reassess. Check that the experiment has scenarios.");
      setPreview(await response.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reassessment unavailable.");
    } finally {
      setBusy(false);
    }
  }
  const [pair, select] = useState<CollisionPair | null>(null);
  const [sort, setSort] = useState({ key: "Similarity", dir: -1 });
  const [filter, setFilter] = useState("");
  const m = gate?.metrics;
  function cells(p: CollisionPair) {
    return {
      "Scenario A": p.scenario_a_title || p.scenario_a_id,
      "Scenario B": p.scenario_b_title || p.scenario_b_id,
      Relationship: p.relationship,
      Sections: [
        ...p.matched_sections.map((s) => s.path),
        ...(p.wildcard_collided ? ["wildcards"] : []),
      ].join(", "),
      Similarity: p.max_similarity,
      Policy: p.exact_duplicate
        ? "Exact duplicate"
        : p.near_duplicate
          ? "Near duplicate"
          : p.template_overlap
            ? "Template overlap (info)"
            : p.contributes_to_hard_gate
              ? "Unrelated rate"
              : "Inherited",
    };
  }
  const rows = (gate?.colliding_pairs ?? [])
    .filter((p) => JSON.stringify(p).toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => {
      const k = sort.key as keyof ReturnType<typeof cells>;
      return (
        sort.dir *
        (k === "Similarity"
          ? a.max_similarity - b.max_similarity
          : String(cells(a)[k]).localeCompare(String(cells(b)[k])))
      );
    });
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm">
      <h2 className="text-xl font-semibold">Gate &amp; Collisions</h2>
      {id && (
        <a
          className="block text-indigo-700 underline"
          href={"#/inspect/scenarios?experiment=" + encodeURIComponent(id)}
        >
          Inspect batch scenarios
        </a>
      )}
      <select
        aria-label="Assessment scope"
        className="max-w-full border p-2"
        value={id ?? ""}
        onChange={(e) =>
          go("gate-collisions", e.target.value ? "experiment=" + encodeURIComponent(e.target.value) : "")
        }
      >
        <option value="">Pooled report</option>
        {experiments.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      {id && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="rounded border px-3 py-2"
            disabled={busy}
            onClick={() => (preview ? setPreview(null) : void reassess())}
          >
            {busy ? "Checking…" : preview ? "Return to original" : "Reassess current batch"}
          </button>
          {preview && (
            <span>
              Preview only · Original status {historical?.publication_state ?? "unavailable"}. Saved records
              are unchanged.
            </span>
          )}
          {error && <span role="alert">{error}</span>}
        </div>
      )}
      {!gate || !m ? (
        <p>Assessment unavailable for this selection.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 rounded-lg bg-slate-50 p-4">
            <b>{gate.publication_state.toUpperCase()}</b> Overall {m.boilerplate_rate_pct}% · Unrelated{" "}
            {m.unrelated_boilerplate_rate_pct == null
              ? "unavailable"
              : m.unrelated_boilerplate_rate_pct + "%"}{" "}
            · Lineage{" "}
            {m.lineage_boilerplate_rate_pct == null ? "unavailable" : m.lineage_boilerplate_rate_pct + "%"}
            {m.template_overlap_rate_pct != null
              ? ` · Template overlap ${m.template_overlap_rate_pct}% (${m.template_overlap_scenarios ?? 0} info)`
              : ""}{" "}
            · Limit {gate.thresholds.max_boilerplate_rate_pct}%
          </div>
          {gate.lineage_warning}
          <p>
            Rates may overlap. {gate.similarity_algorithm_version ?? "Legacy assessment"} ·{" "}
            {gate.evaluated_at}
          </p>
          {[...gate.blocking_reasons, ...gate.flag_reasons].map((r, i) => (
            <p key={i}>{r.message}</p>
          ))}
          <p>
            {gate.colliding_pairs
              ? `Showing ${rows.length} of ${gate.colliding_pairs_total} pairs. ${gate.colliding_pairs_truncated ? "Only the 100 strongest matches are retained." : ""}`
              : "Pair details unavailable in this historical assessment."}
          </p>
          <input
            className="rounded border p-2"
            placeholder="Filter pairs or sections"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {["Scenario A", "Scenario B", "Relationship", "Sections", "Similarity", "Policy"].map(
                    (key) => (
                      <th className="p-2" key={key}>
                        <button onClick={() => setSort({ key, dir: key === sort.key ? -sort.dir : 1 })}>
                          {key} {key === sort.key ? (sort.dir === 1 ? "↑" : "↓") : ""}
                        </button>
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr className="border-t hover:bg-indigo-50" key={i} onClick={() => select(p)}>
                    {Object.values(cells(p)).map((v, j) => (
                      <td className="p-2" key={j}>
                        {j === 0 ? (
                          <button className="text-indigo-700 underline" onClick={() => select(p)}>
                            {v}
                          </button>
                        ) : typeof v === "number" ? (
                          pct(v)
                        ) : (
                          String(v).replaceAll("_", " ")
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {pair && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => select(null)}
          className="m-auto max-h-[85vh] w-[90vw] max-w-5xl overflow-auto rounded-xl p-6 backdrop:bg-slate-900/50"
        >
          <button className="float-right rounded border px-3 py-1" onClick={() => select(null)}>
            Close
          </button>
          <h3 className="font-semibold">
            {pair.scenario_a_title} vs {pair.scenario_b_title}
          </h3>
          <p>
            {pair.scenario_a_id} / {pair.scenario_b_id}
          </p>
          {[
            ...pair.matched_sections,
            ...(pair.wildcard_collided ? [{ path: "wildcards", similarity: pair.wildcard_similarity }] : []),
          ].map((s) => {
            const [a, b] = [pair.scenario_a_id, pair.scenario_b_id].map((k) =>
              section(
                scenarios.find((sc) => sc.id === k),
                s.path,
              ),
            );
            return (
              <div key={s.path} className="mt-4">
                <b>
                  {s.path.replace(/[_.]/g, " ")} · {pct(s.similarity)}
                </b>
                <div className="grid gap-4 md:grid-cols-2">
                  <p>{highlight(a, b)}</p>
                  <p>{highlight(b, a)}</p>
                </div>
              </div>
            );
          })}
        </dialog>
      )}
    </section>
  );
}
