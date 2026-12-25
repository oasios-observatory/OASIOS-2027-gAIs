import { routeHref } from "./workflow.ts";
import { scopedStorageKey } from "./researchWorkspace.ts";
import type { ExperimentSummary, ScenarioItem, SignalItem } from "../types.ts";

export type GuidedPathId =
  | "exploratory"
  | "evidence_based"
  | "controlled"
  | "robustness"
  | "forecast"
  | "reproduction";

export interface GuidedWorkspaceSnapshot {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  hasAnalysisSuite: boolean;
  hasForesightScorecards: boolean;
}

export interface GuidedStep {
  id: string;
  title: string;
  view: string;
  query?: string;
  prerequisites: string;
  whatNextDoes: string;
  missingCheck?: (snap: GuidedWorkspaceSnapshot) => string | null;
}

export interface GuidedPath {
  id: GuidedPathId;
  title: string;
  shortDesc: string;
  badge: string;
  steps: GuidedStep[];
}

export interface ActiveGuidedState {
  pathId: GuidedPathId;
  stepIndex: number;
  paused: boolean;
}

export const GUIDED_PATHS: readonly GuidedPath[] = [
  {
    id: "exploratory",
    title: "Exploratory",
    shortDesc: "Question → seed → generate → inspect validation → export package.",
    badge: "Design",
    steps: [
      {
        id: "question",
        title: "Define research question",
        view: "overview",
        prerequisites: "Optional: check existing regime distribution and recent batches.",
        whatNextDoes: "Opens Design → Experiments where you choose method, count, and seed.",
      },
      {
        id: "configure",
        title: "Configure seed & generate",
        view: "experiments",
        prerequisites: "Record a fixed random seed for reproducibility; select speculative or genetic method.",
        whatNextDoes: "Opens Gate & Collisions to check whether any generated scenario blocked publication.",
      },
      {
        id: "gate",
        title: "Inspect validation & gate",
        view: "gate-collisions",
        prerequisites: "At least one saved experiment batch.",
        whatNextDoes: "Opens Scenarios & Validation to inspect individual trajectories and repairs.",
        missingCheck: (s) => (s.experiments.length === 0 ? "No saved experiments in workspace yet." : null),
      },
      {
        id: "inspect",
        title: "Inspect scenario details",
        view: "scenarios",
        prerequisites: "Select a scenario from the batch to inspect trajectory, uncertainty, and repairs.",
        whatNextDoes: "Opens Reports to export a package or PDF summary.",
        missingCheck: (s) => (s.scenarios.length === 0 ? "No scenarios saved yet." : null),
      },
      {
        id: "export",
        title: "Export experiment package",
        view: "pdf-reports",
        prerequisites: "Download JSON/manifest or PDF report (for CLI archive replay, see Research CLI docs).",
        whatNextDoes: "Completes this guided path without altering saved records.",
      },
    ],
  },
  {
    id: "evidence_based",
    title: "Evidence-based",
    shortDesc: "Discover → review → check pooled eligibility → generate → trace parameters.",
    badge: "Discover",
    steps: [
      {
        id: "discover",
        title: "Collect multilingual signals",
        view: "discovery",
        prerequisites: "Browser Discovery inbox stays separate from pooled generation evidence.",
        whatNextDoes: "Opens Source Governance to review verification status and independence.",
      },
      {
        id: "review",
        title: "Review & verify sources",
        view: "governance",
        prerequisites: "Keep unverified or duplicate items distinct from accepted evidence.",
        whatNextDoes: "Opens Signal Feeds to verify eligible pooled signal count and freshness.",
        missingCheck: (s) => (s.signals.length === 0 ? "No pooled signals loaded in workspace." : null),
      },
      {
        id: "eligibility",
        title: "Check pooled eligibility",
        view: "signals",
        prerequisites: "Confirm signals are in the pooled corpus (browser Discovery notes do not auto-enter generation).",
        whatNextDoes: "Opens Experiments to run evidence-based generation with bounded Bayesian log-odds.",
      },
      {
        id: "generate",
        title: "Generate evidence-based batch",
        view: "experiments",
        prerequisites: "Select evidence_based generation method and record seed.",
        whatNextDoes: "Opens Scenarios & Validation to inspect the parameter and signal trace.",
      },
      {
        id: "trace",
        title: "Inspect parameter trace",
        view: "scenarios",
        prerequisites: "Check linked signals and parameter shifts relative to speculative baselines.",
        whatNextDoes: "Completes this guided path.",
        missingCheck: (s) =>
          s.scenarios.some((sc) => sc.generation_method === "evidence_based")
            ? null
            : "No evidence-based scenarios saved yet.",
      },
    ],
  },
  {
    id: "controlled",
    title: "Controlled",
    shortDesc: "Preset → change one factor → matched seeds → compare post-repair inputs.",
    badge: "Counterfactual",
    steps: [
      {
        id: "preset",
        title: "Select a canonical preset",
        view: "controlled",
        query: "mode=presets",
        prerequisites: "Controlled runs are isolated counterfactuals excluded from pooled statistics.",
        whatNextDoes: "Opens Ontology Lab so you can see which parameters move curves vs. invariants.",
      },
      {
        id: "ontology",
        title: "Check parameter & invariant impact",
        view: "ontology-lab",
        prerequisites: "Inspect whether the target factor is trajectory-active, regime/narrative, or inert.",
        whatNextDoes: "Opens Controlled Lab → One-Factor Ladder to vary one input cleanly.",
      },
      {
        id: "ladder",
        title: "Run matched-seed ladder",
        view: "controlled",
        query: "mode=ladder",
        prerequisites: "Keep seed fixed across steps and watch for automatic soft-rule repair flags.",
        whatNextDoes: "Opens Paired Diff / Trajectory Comparison to verify actual post-repair inputs.",
      },
      {
        id: "compare",
        title: "Compare actual post-repair inputs",
        view: "compare",
        prerequisites: "Compare requested vs applied parameter values before interpreting deltas.",
        whatNextDoes: "Completes this guided path (controlled runs stay isolated).",
        missingCheck: (s) => (s.scenarios.length < 2 ? "Need at least two scenarios to compare." : null),
      },
    ],
  },
  {
    id: "robustness",
    title: "Robustness",
    shortDesc: "Study settings → run or cancel → interpret sensitivity → export replayable JSON.",
    badge: "Sensitivity",
    steps: [
      {
        id: "settings",
        title: "Choose study settings",
        view: "simulation-lab",
        prerequisites: "Record replication count, seed, and method settings; previous completed runs remain preserved if canceled.",
        whatNextDoes: "Stays in Simulation Lab while you inspect Morris sensitivity and intervals.",
      },
      {
        id: "interpret",
        title: "Interpret sensitivity & intervals",
        view: "simulation-lab",
        prerequisites: "Check confidence intervals and normalized method comparisons before attributing differences.",
        whatNextDoes: "Opens Reports (Validation & Sensitivity mode) for exportable summaries.",
        missingCheck: (s) =>
          !s.hasAnalysisSuite ? "Analysis suite not loaded yet; run or refresh Simulation Lab." : null,
      },
      {
        id: "export",
        title: "Export replayable study summary",
        view: "pdf-reports",
        query: "mode=validation_sensitivity_report",
        prerequisites: "Verify runtime version and strict robustness reference in Documentation if replaying offline.",
        whatNextDoes: "Completes this guided path.",
      },
    ],
  },
  {
    id: "forecast",
    title: "Forecast",
    shortDesc: "Workspace scorecards vs. offline CLI ledger, UTC cutoffs, and evaluation.",
    badge: "CLI + App",
    steps: [
      {
        id: "distinguish",
        title: "Distinguish workspace vs. offline ledger",
        view: "correlations",
        query: "view=provenance",
        prerequisites: "Workspace scorecards are separate from the offline append-only JSONL forecast registry (oasios-forecast-registry-v1).",
        whatNextDoes: "Opens Reports (Weekly/Monthly Brief) to review time-windowed UTC cutoffs.",
        missingCheck: (s) =>
          !s.hasForesightScorecards
            ? "No workspace foresight scorecards loaded; use the offline CLI registry for prospective forecasts."
            : null,
      },
      {
        id: "cutoffs",
        title: "Review UTC cutoffs & exclusions",
        view: "pdf-reports",
        query: "mode=weekly_brief",
        prerequisites: "Weekly (7-day) and Monthly (30-day) briefs use UTC calendar days and exclude controlled runs.",
        whatNextDoes: "Opens Documentation → Research CLI & 0.9.4 Tools for registration, resolution, and evaluation commands.",
      },
      {
        id: "cli",
        title: "Register, resolve & evaluate via CLI",
        view: "docs",
        query: "section=research-cli",
        prerequisites: "No HTTP API exposes local forecast JSONL files; use npm run registry -- register|resolve|verify|export|evaluate.",
        whatNextDoes: "Completes this guided path.",
      },
    ],
  },
  {
    id: "reproduction",
    title: "Reproduction",
    shortDesc: "Inspect package → verify integrity → replay offline → separate from import.",
    badge: "Verify",
    steps: [
      {
        id: "docs",
        title: "Check package & CLI replay instructions",
        view: "docs",
        query: "section=research-cli",
        prerequisites: "Keep research package verification separate from workspace JSON import.",
        whatNextDoes: "Opens Database & Storage to inspect current workspace counts and backup boundaries.",
      },
      {
        id: "storage",
        title: "Compare workspace vs. snapshot archives",
        view: "storage",
        prerequisites: "Verify whether differences come from missing fingerprints, snapshot-only content, or runtime version.",
        whatNextDoes: "Opens Ontology Lab to confirm frozen 0.9.0 parameter schema and audit counts.",
      },
      {
        id: "ontology",
        title: "Verify frozen 0.9.0 ontology parity",
        view: "ontology-lab",
        prerequisites: "30 parameters, 8 invariants, 9 regime tags, 12 trajectory / 12 regime_narrative / 6 inert.",
        whatNextDoes: "Completes this guided path.",
      },
    ],
  },
];

export function getGuidedPath(id: GuidedPathId): GuidedPath | undefined {
  return GUIDED_PATHS.find((p) => p.id === id);
}

export function guidedStepHref(step: GuidedStep): string {
  return routeHref(step.view, step.query ?? "");
}

export function loadGuidedState(
  scope: string,
  storage?: Pick<Storage, "getItem">,
): ActiveGuidedState | null {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return null;
  try {
    const raw = store.getItem(scopedStorageKey(scope, "guided_path"));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveGuidedState>;
    if (!parsed.pathId || !getGuidedPath(parsed.pathId)) return null;
    const path = getGuidedPath(parsed.pathId)!;
    const idx =
      typeof parsed.stepIndex === "number" && Number.isFinite(parsed.stepIndex)
        ? Math.max(0, Math.min(path.steps.length - 1, Math.floor(parsed.stepIndex)))
        : 0;
    return {
      pathId: parsed.pathId,
      stepIndex: idx,
      paused: Boolean(parsed.paused),
    };
  } catch {
    return null;
  }
}

export function saveGuidedState(
  scope: string,
  state: ActiveGuidedState | null,
  storage?: Pick<Storage, "setItem" | "removeItem">,
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return;
  const key = scopedStorageKey(scope, "guided_path");
  try {
    if (!state) {
      store.removeItem(key);
    } else {
      store.setItem(key, JSON.stringify(state));
    }
  } catch {
    // Ignore storage restrictions.
  }
}
