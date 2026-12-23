import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { evaluateDiagnosticGate as current } from "../server/diagnosticGate.ts";
const previousRoot = process.argv[2];
if (!previousRoot) throw Error("Supply an extracted previous project directory.");
const { evaluateDiagnosticGate: previous } = await import(
  pathToFileURL(path.resolve(previousRoot, "server/diagnosticGate.ts")).href
);
const seed = JSON.parse(fs.readFileSync("data/seed/oasios_store.json", "utf8"));
const [a, b] = seed.scenarios;
const fixture = (kind) => {
  const left = globalThis.structuredClone(a),
    right = globalThis.structuredClone(b);
  left.id = "left";
  right.id = "right";
  right.experiment_id = left.experiment_id;
  left.generation_method = right.generation_method = "genetic";
  left.parent_scenario_ids = [];
  right.parent_scenario_ids = ["left"];
  const one = left.assembled_data.scenario,
    two = right.assembled_data.scenario;
  if (kind === "exact" || kind === "near") {
    right.assembled_data.scenario = globalThis.structuredClone(one);
    if (kind === "near") right.assembled_data.scenario.executive_summary += "!";
  } else {
    two.executive_summary = one.executive_summary;
    two.narrative_arcs.catalyst =
      "Transit cooperatives auction lightweight ceramic drone components throughout remote islands.";
    if (kind === "unrelated") right.parent_scenario_ids = [];
    if (kind === "siblings") {
      left.parent_scenario_ids = ["parent"];
      right.parent_scenario_ids = ["parent"];
    }
  }
  return [left, right];
};
function check(scenarios, scope = "batch") {
  const input = {
    scope,
    scenarios,
    signals: seed.signals,
    validationResults: seed.validationResults.filter((v) => scenarios.some((s) => s.id === v.scenario_id)),
    scenarioSignals: seed.scenarioSignals,
    parameterSetSignals: seed.parameterSetSignals,
  };
  const read = (g) => ({
    state: g.publication_state,
    overall_pct: g.metrics.boilerplate_rate_pct,
    unrelated_pct: g.metrics.unrelated_boilerplate_rate_pct,
    lineage_pct: g.metrics.lineage_boilerplate_rate_pct,
    blocks: g.blocking_reasons.map((r) => r.code),
  });
  const before = read(previous(input)),
    after = read(current(input));
  return {
    before,
    after,
    transition: before.state + " -> " + after.state,
    explanation:
      before.state === after.state
        ? "No state change"
        : after.lineage_pct && !after.unrelated_pct && !after.blocks.length
          ? "Inherited partial similarity is advisory."
          : "Review changed reason codes and rates.",
  };
}
const historical = seed.experiments.map((e) => ({
  batch: e.name,
  ...check(seed.scenarios.filter((s) => s.experiment_id === e.id)),
}));
historical.push({ batch: "Pooled", ...check(seed.scenarios, "report") });
const labeled = ["exact", "near", "unrelated", "parent_child", "siblings"].map((kind) => ({
  kind,
  expectedBlock: ["exact", "near", "unrelated"].includes(kind),
  ...check(fixture(kind)),
}));
const errors = (key) => ({
  falsePositives: labeled.filter((t) => !t.expectedBlock && t[key].state === "blocked").length,
  falseNegatives: labeled.filter((t) => t.expectedBlock && t[key].state !== "blocked").length,
});
console.log(
  JSON.stringify(
    {
      source: "Bundled seed plus constructed cases. No external validation.",
      historical,
      labeled,
      before: errors("before"),
      after: errors("after"),
    },
    null,
    2,
  ),
);
