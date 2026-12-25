import baseline from "../../reports/synthetic-development-v0.9.0.json";
import seed from "../../reports/seed-backtest-v0.9.0.json";

export function EvaluationStatus() {
  const stages = [
    ["Software checks", "Run the test suite for the current checkout. Test results describe software behavior."],
    ["Computational replay", "Compare saved outputs with the matching engine and runtime. Check each package for replay exceptions."],
    ["Synthetic benchmark", `${baseline.overall.n} development examples. Synthetic results do not count toward the 1,600 independent document target.`],
    ["Human review", `${baseline.overall.paired} paired judgments in the synthetic release. Verify recruitment and reviewer independence separately.`],
    ["Held-out evaluation", "No independent held-out release bundled. Freeze event groups and source assignments before assessing retrieval."],
    ["Prospective evaluation", `${seed.scored} of ${seed.total} seed forecasts scored through ${seed.asOf}. Use the backtest below for workspace records.`],
  ];
  return <details className="obs-card p-5 text-sm">
    <summary className="cursor-pointer font-semibold">Research status · bundled evidence</summary>
    <p className="my-3">These statements describe the 0.9.0 reference files. Private audits and external registries are separate.</p>
    <dl className="grid gap-3 sm:grid-cols-2">
      {stages.map(([name, description]) => <div key={name}>
        <dt className="font-semibold text-indigo-800">{name}</dt><dd>{description}</dd>
      </div>)}
    </dl>
    <p className="mt-3">For a frozen forecast history, use <code>npm run registry</code> offline.
      The workspace form below stores ordinary scorecards and does not append registry events.</p>
  </details>;
}
