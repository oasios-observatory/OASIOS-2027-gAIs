import { useSyncExternalStore } from "react";
export const workflows = {
  Home: { overview: "Dashboard", storage: "Storage" },
  Generate: {
    experiments: "Experiments",
    evolution: "Evolution",
    "multi-asi": "Multi-ASI",
    controlled: "Controlled Lab",
    "ontology-lab": "Ontology Lab",
  },
  Inspect: {
    discovery: "Global Signals",
    scenarios: "Scenarios",
    compare: "Compare",
    "gate-collisions": "Publication Gate",
    signals: "Signal Feeds",
    governance: "Governance",
    "time-series": "Time Series",
    "dvl-lab": "DVL Pipeline",
    "research-tools": "Research Tools",
  },
  Analyze: {
    analysis: "Calibration",
    "phase-space": "Phase Space",
    "possibility-map": "Possibility Map",
    correlations: "Correlations",
    "simulation-lab": "Simulation Lab",
  },
  Output: { "pdf-reports": "Reports", docs: "Documentation" },
};
// Presentation groups are independent of stable URL prefixes and legacy deep links.
export const workspaceViews = {
  Overview: ["overview", "storage"],
  Discover: ["discovery", "signals", "time-series"],
  Evidence: ["governance", "dvl-lab", "research-tools"],
  Design: ["experiments", "controlled", "ontology-lab", "evolution", "multi-asi", "gate-collisions"],
  Explore: ["scenarios", "compare", "analysis", "phase-space", "possibility-map", "correlations", "simulation-lab"],
  Publish: ["pdf-reports", "docs"],
} as const;
export const destinations = Object.entries(workspaceViews).flatMap(([workspace,views]) =>
  views.map(key => ({
    workspace, key, label: (workflows[groupOf(key)!] as Record<string,string>)[key],
  }))
);
export const workspaceMenus = Object.fromEntries(Object.keys(workspaceViews).map(workspace => [
  workspace, Object.fromEntries(destinations.filter(item=>item.workspace===workspace).map(item=>[item.key,item.label]))
]));
export const guides: Record<string, string> = {
  discovery:"Follow the 5-step pipeline from multilingual collection to Radar trends, the interactive Global Atlas, hypothesis review, and Controlled Lab stress tests or digest snapshots. Scores are discovery heuristics.",
  overview: "Review workspace counts, live DVL milestone progress, and recent experiments. Open any milestone directly to manage snapshots, forecasts, hypotheses, or trend gates.",
  compare: "Choose two saved trajectories and a metric. Phases align by development stage. The table shows each scenario’s calendar years and the difference B minus A. Use the band toggle to see model uncertainty.",
  docs: "Browse current workspace workflows, validation gates, the 12-chapter Signal Intelligence manual, CLI reproducibility tools, or technical schemas.",
  storage: "Manage Google sign-in, Local-First or Cloud Sync mode, manual Firestore push/pull, and JSON backup export/import. Export a backup before importing and review conflicts before committing.",
  experiments: "Select a generation method and seed. Blocked batches highlight culprit scenarios inline—click See blockers & pairs to open the culprit-first Gate & Collisions view.",
  evolution:
    "Select parents and mutation settings. Inherited sections are recorded separately from unrelated collisions.",
  "multi-asi":
    "Compare actors, topology and directed interactions. Save the run to include it in the dossier.",
  controlled:
    "Start with a versioned preset or manual inputs. Interpolate between endpoints, vary one parameter with Ladder or compare two scenarios with Paired Diff. Review repairs and the canonical regression snapshot in Reports. These counterfactuals are excluded from pooled statistics.",
  "ontology-lab":
    "Inspect the read-only 0.9.0 ontology dependency graph linking 10 subsystems (30 parameters) to 8 cross-field invariants, 9 regime tag rules, 8 downstream outputs, and 8 multilingual Discovery concept packs.",
  scenarios: "Inspect validation, trajectory, uncertainty and repairs for the selected scenario.",
  "gate-collisions":
    "Select a batch or the pooled report to see blocking reasons, culprit-first expandable scenarios, all semantic warnings with fix guidance, and filterable colliding/overlapping pairs side by side. Unrelated reuse above 10% and near-identical narratives (>= 0.98) block publication; cross-experiment template_overlap is informational.",
  signals:
    "Review feed freshness and sync errors. Signal phase space maps evidence by the chosen axes. Clusters do not establish causality.",
  governance: "Review verification status and source independence before accepting evidence, and use Export JSON / Import JSON (Merge or Replace) to back up or restore source verification overrides.",
  "time-series":
    "Choose a time window and series. Review bursts, changepoints and lag correlations. Sparse windows may be insufficient and lag is not causation.",
  "dvl-lab":
    "Operate the full DVL research pipeline (D0 weekly snapshots, D1 numerical forecasts, D2 topic pool, D3 hypotheses, D4 constrained trends, D5 trend-based scenarios) and manage open validation gates.",
  "research-tools":
    "Manage dated forecasts and due resolutions, verify experiment manifests, robustness reports and research packages, audit snapshots, and run parameter or discovery benchmarks in-process.",
  analysis: "Compare cohorts and check effective sample sizes before interpreting differences.",
  "phase-space":
    "Explore scenario projections in 2D or 3D. Switch to signal phase space for evidence clusters.",
  "possibility-map":
    "Positions approximate overall similarity across stored parameters via deterministic Gower-MDS. Axes have no direct meaning. Density and gaps do not indicate likelihood or unexplored possibilities.",
  correlations:
    "Check association strength, sample size and provenance. Review calibration separately from narrative validity.",
  "simulation-lab":
    "Run a sweep and inspect Morris sensitivity, repeated-seed intervals and normalized method comparisons. Save the summary for later reporting.",
  "pdf-reports":
    "Select an audience preset (including 7-day Weekly Brief and 30-day Monthly Brief) and optional sections. Check period windows, artifact timestamps and snapshot compatibility before export.",
};
export function groupOf(view: string) {
  return Object.keys(workflows).find((k) => Object.hasOwn(workflows[k as keyof typeof workflows], view)) as
    keyof typeof workflows | undefined;
}
export function routeHref(view: string, query = "") {
  return "#/" +
    (groupOf(view) ?? "Home").toLowerCase() +
    "/" +
    (view === "pdf-reports" ? "reports" : view) +
    (query ? "?" + query : "");
}
export function go(view: string, query = "") {
  location.hash = routeHref(view, query);
}
function subscribe(f: () => void) {
  window.addEventListener("hashchange", f);
  return () => window.removeEventListener("hashchange", f);
}
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [path, q] = hash.split("?");
  const key = path.split("/").pop() || "overview";
  const view = key === "reports" ? "pdf-reports" : groupOf(key) ? key : "overview";
  return { view, group: groupOf(view)!, query: new URLSearchParams(q) };
}

export const subGuides: Record<string, Record<string, string>> = {
  controlled: {
    presets: "Presets • Select a versioned input set and review its purpose and hash before running it.",
    manual:
      "Manual • Edit the 30 inputs. Check validation conflicts before unlocking parameters and applying repairs.",
    interpolation:
      "Interpolation • Choose two anchors, a step count and the switch point for categorical inputs.",
    ladder:
      "One-Factor Ladder • Choose an input and inspect the risk response across steps. Check repairs before attributing an effect to one input.",
    paired_diff:
      "Paired Diff • Choose A and B. Numerical changes are B minus A. Compare the outcome metrics with changed inputs.",
  },
  analysis: {
    "signal-analysis": "Signal Analysis • Compare classifications, governance and evidence concentration.",
  },
  "phase-space": {
    "signal-map":
      "Signal Phase Space • Review confidence and relevance alongside marker size and source verification.",
  },
  correlations: {
    provenance: "Provenance • Check source concentration and calibration coverage before comparing methods.",
  },
};
