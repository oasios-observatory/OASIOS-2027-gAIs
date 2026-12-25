import { useState } from "react";
import audit from "../constants/parameterAudit.json";
import { getParameterLabel } from "../utils/parameterLabels";
import { RESEARCH_CLASSES } from "../utils/researchClasses";
import { EPISTEMIC_BASIS } from "../utils/epistemicInterpretation";

const classes: Record<string, string> = {
  trajectory: "Trajectory",
  regime_narrative: "Tags or annotations",
  inert: "No direct effect detected",
};
const total = audit.reduce((n, row) => n + row.evaluated_count, 0);

export function MethodologyPanel() {
  const [filter, setFilter] = useState("");
  const rows = audit.filter(row => !filter || row.observed_impact === filter);
  return <section className="space-y-4 text-sm leading-relaxed text-slate-700">
    <h3 className="font-semibold text-slate-900">How to interpret a research claim</h3>
    <dl className="grid gap-3 sm:grid-cols-2">
      {Object.entries(RESEARCH_CLASSES).map(([label, text]) =>
        <div key={label}><dt className="font-semibold text-indigo-800">{label}</dt><dd>{text}</dd></div>)}
    </dl>
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-semibold">What supports an individual input?</summary>
      {Object.values(EPISTEMIC_BASIS).map(({label, description}) =>
        <p key={label} className="mt-2"><strong>{label}</strong> · {description}</p>)}
    </details>
    <h3 className="font-semibold text-slate-900">Parameter contribution audit</h3>
    <p>Engine 0.9.0 · Node 22.22.2 · 11 canonical presets · {total.toLocaleString("en-US")} evaluated contrasts.
      Each trial changes one input. We tested alternative categories and a grid of numeric values.
      Schema failures and hard conflicts are excluded without repair.</p>
    <p>Trajectory changes take precedence over changes to tags or annotations.
      Uncertainty changes count separately. An input can affect several columns.
      A zero applies only to the tested settings and output precision. This study does not measure real-world causation.</p>
    <label className="block">Observed effect
      <select className="ml-2 max-w-full rounded border p-2" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All inputs ({audit.length})</option>
        {Object.entries(classes).map(([id,label]) => <option key={id} value={id}>{label} ({audit.filter(r => r.observed_impact === id).length})</option>)}
      </select>
    </label>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Parameter contribution results">
      <table className="w-full text-left text-sm [&_td]:p-2 [&_th]:p-2">
        <caption className="pb-2 text-left">Trials with a change, grouped by input. Open an input for its declared role.</caption>
        <thead className="bg-slate-100"><tr>{["Input","Evaluated","Trajectory","Tags or text","Uncertainty","Excluded"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.path} className="border-b border-slate-200">
          <th scope="row" className="min-w-48 font-medium">
            <details><summary className="cursor-pointer text-indigo-800">{getParameterLabel(r.path)}</summary>
              <code className="break-all text-xs">{r.path}</code>
              <p>Declared · {r.declared_impact}</p>
              <p>Observed · {classes[r.observed_impact] ?? "Unavailable"}</p>
            </details>
          </th>
          <td>{r.evaluated_count}</td><td>{r.trajectory_change_count}</td>
          <td>{r.regime_narrative_change_count}</td><td>{r.uncertainty_change_count}</td><td>{r.rejected_count}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>Run <code>npm run --silent audit:parameters</code> offline for individual contrasts, preset fingerprints and exclusions.</p>
  </section>;
}
