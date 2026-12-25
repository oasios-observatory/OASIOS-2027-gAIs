import { RESEARCH_LEGEND } from "../utils/researchClasses";
import { EPISTEMIC_BASIS, UNCERTAINTY_INTERPRETATION } from "../utils/epistemicInterpretation";

export function EpistemicLegend() {
  return (
    <section aria-label="Epistemic legend" className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
      <h3 className="font-semibold">Epistemic legend</h3>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {Object.entries(EPISTEMIC_BASIS).map(([source, { label, description }]) => (
          <div key={source}>
            <dt className="inline font-semibold">{label}</dt>{" "}
            <dd className="inline">{description}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2">{RESEARCH_LEGEND}</p>
      <p className="mt-2">{UNCERTAINTY_INTERPRETATION}</p>
    </section>
  );
}
