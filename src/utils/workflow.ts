import { useSyncExternalStore } from "react";
export const workflows = {
  Home: { overview: "Dashboard", storage: "Database & Storage" },
  Generate: {
    experiments: "Experiments",
    evolution: "Evolution",
    "multi-asi": "Multi-ASI",
    controlled: "Controlled Lab",
  },
  Inspect: {
    discovery:"Global Signal Intelligence",
    scenarios: "Scenarios & Validation",
    compare: "Compare trajectories",
    "gate-collisions": "Gate & Collisions",
    signals: "Signal Feeds",
    governance: "Source Governance",
    "time-series": "Time-Series Research",
  },
  Analyze: {
    analysis: "Calibration & Synthesis",
    "phase-space": "Phase Space",
    correlations: "Correlations & Provenance",
    "simulation-lab": "Simulation Lab",
  },
  Output: { "pdf-reports": "Reports", docs: "Documentation" },
};
// Presentation groups are independent of stable URL prefixes and legacy deep links.
export const workspaceViews = {
  Overview: ["overview","storage"],
  Discover: ["discovery","signals"],
  Evidence: ["governance","time-series","gate-collisions"],
  Design: ["experiments","controlled","evolution","multi-asi"],
  Explore: ["scenarios","compare","analysis","phase-space","correlations","simulation-lab"],
  Publish: ["pdf-reports","docs"],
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
  discovery:"Search in multiple languages, review event groups, compare hypotheses and test parameter changes in Controlled Lab. Scores are discovery heuristics.",
  overview: "Review workspace counts, inspect the scenario landscape and open recent experiments. Select a point to inspect its scenario or compare trajectories.",
  compare: "Choose two saved trajectories and a metric. Phases align by development stage. The table shows each scenario’s calendar years and the difference B minus A. Use the band toggle to see model uncertainty.",
  docs: "Search research guides or choose a technical chapter.",
  storage: "Manage Google sign-in, Local-First or Cloud Sync mode, manual Firestore push/pull, and JSON backup export/import. Export a backup before importing and review conflicts before committing.",
  experiments: "Select a generation method and seed. A gate badge opens that batch’s collision assessment.",
  evolution:
    "Select parents and mutation settings. Inherited sections are recorded separately from unrelated collisions.",
  "multi-asi":
    "Compare actors, topology and directed interactions. Save the run to include it in the dossier.",
  controlled:
    "Start with a versioned preset or manual inputs. Interpolate between endpoints, vary one parameter with Ladder or compare two scenarios with Paired Diff. Review repairs and the canonical regression snapshot in Reports. These counterfactuals are excluded from pooled statistics.",
  scenarios: "Inspect validation, trajectory, uncertainty and repairs for the selected scenario.",
  "gate-collisions":
    "Select a batch or the pooled report. Compare highlighted sections. Rates count distinct scenarios and can overlap. Unrelated reuse above the threshold blocks publication. Complete duplicates and near-identical narratives also block within families.",
  signals:
    "Review feed freshness and sync errors. Signal phase space maps evidence by the chosen axes. Clusters do not establish causality.",
  governance: "Review verification status and source independence before accepting evidence.",
  "time-series":
    "Choose a time window and series. Review bursts, changepoints and lag correlations. Sparse windows may be insufficient and lag is not causation.",
  analysis: "Compare cohorts and check effective sample sizes before interpreting differences.",
  "phase-space":
    "Explore scenario projections in 2D or 3D. Switch to signal phase space for evidence clusters.",
  correlations:
    "Check association strength, sample size and provenance. Review calibration separately from narrative validity.",
  "simulation-lab":
    "Run a sweep and inspect Morris sensitivity, repeated-seed intervals and normalized method comparisons. Save the summary for later reporting.",
  "pdf-reports":
    "Select an audience preset and optional sections. Check artifact timestamps and snapshot compatibility before export.",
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
