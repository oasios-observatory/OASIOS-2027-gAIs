import test from "node:test";
import assert from "node:assert/strict";
import { destinations, routeHref, workspaceViews } from "../utils/workflow.ts";
import {
  clearUnsaved,
  getUnsavedEntries,
  hasUnsavedEdits,
  loadLastWorkspaceViews,
  markUnsaved,
  nextActionForView,
  resetAllUnsaved,
  resolveInitialHash,
  saveLastWorkspaceViews,
  scopedStorageKey,
} from "../utils/researchWorkspace.ts";
import { runResearchSearch } from "../utils/researchSearch.ts";
import {
  GUIDED_PATHS,
  guidedStepHref,
  loadGuidedState,
  saveGuidedState,
} from "../utils/guidedPaths.ts";
import { explainScenarioPair } from "../utils/comparisonExplainer.ts";
import {
  computeTransferContextFingerprint,
  describeTransferDestination,
  STORAGE_BOUNDARIES,
  TRANSFER_OMISSIONS,
} from "../utils/transferSafety.ts";
import type { ExperimentSummary, ScenarioItem, SignalItem } from "../types.ts";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeScenario(
  id: string,
  overrides: {
    title?: string;
    method?: ScenarioItem["generation_method"];
    seed?: number | null;
    pace?: string;
    deception?: number;
    horizon?: number;
    repairCount?: number;
    linkedSignals?: number;
    reconstructed?: boolean;
  } = {},
): ScenarioItem {
  const linked = Array.from({ length: overrides.linkedSignals ?? 0 }, (_, i) => ({
    signal_id: `sig-${i}`,
    title: `Signal ${i}`,
    weight: 0.2,
  }));
  const repairs = Array.from({ length: overrides.repairCount ?? 0 }, (_, i) => `REPAIR_${i}`);
  return {
    id,
    experiment_id: "exp-1",
    parameter_set_id: `ps-${id}`,
    title: overrides.title ?? `Scenario ${id}`,
    summary: "Summary",
    narrative: "Narrative",
    generation_method: overrides.method ?? "speculative",
    model_name: "oasios-deterministic-template-v2",
    prompt_version: "0.9.0",
    random_seed: overrides.seed === undefined ? 42 : overrides.seed,
    status: "validated",
    created_at: "2026-12-20T00:00:00.000Z",
    linked_signals: linked,
    structured_data: {
      ai_capability_progression: {
        pace: overrides.pace ?? "rapid",
        horizon_years: overrides.horizon ?? 10,
      },
      alignment_and_control: {
        deception_risk: overrides.deception ?? 0.3,
      },
    },
    assembled_data: {
      scenario: {
        title: overrides.title ?? `Scenario ${id}`,
        executive_summary: "",
        target_horizon_years: overrides.horizon ?? 10,
        emergence_profile: {
          mode: "distributed",
          takeoff_speed: "moderate_years",
          capability_pace: overrides.pace ?? "rapid",
          strategic_decisiveness: 0.5,
        },
        narrative_arcs: {
          catalyst: "",
          acceleration: "",
          inflection_point: "",
          stabilization: "",
        },
        regime_tags: [],
      },
      trajectory: {
        horizon_years: overrides.horizon ?? 10,
        phases: [{ id: "baseline", label: "Baseline" }],
      },
      validation: {
        passed: true,
        termination_reason: "ok",
        iterations: 1,
        repairs_applied: repairs.length,
      },
      provenance: {
        trajectory_reconstructed: Boolean(overrides.reconstructed),
        parameter_repairs: repairs,
      },
    },
  } as unknown as ScenarioItem;
}

const sampleExperiments: ExperimentSummary[] = [
  {
    id: "exp-alpha-01",
    name: "Alpha Alignment Batch",
    generation_method: "speculative",
    created_at: "2026-12-20T00:00:00.000Z",
    counts: { scenarios_total: 4 },
    diagnostic_gate: { publication_state: "blocked" },
  } as unknown as ExperimentSummary,
];

const sampleSignals: SignalItem[] = [
  {
    id: "sig-compute-99",
    title: "Frontier Compute Governance Memo",
    source_name: "arxiv",
    classification: "governance",
    collection_date: "2026-12-22T00:00:00.000Z",
  } as unknown as SignalItem,
];

test("0.9.5 navigation covers all 23 destinations, deep-link precedence, and account-scoped storage", () => {
  assert.equal(destinations.length, 23);
  assert.ok(workspaceViews.Design.includes("ontology-lab"));
  assert.ok(workspaceViews.Design.includes("gate-collisions"));
  assert.ok(workspaceViews.Discover.includes("time-series"));
  assert.ok(workspaceViews.Evidence.includes("dvl-lab"));
  assert.ok(workspaceViews.Evidence.includes("research-tools"));
  assert.ok(workspaceViews.Explore.includes("possibility-map"));

  for (const d of destinations) {
    const href = routeHref(d.key);
    assert.ok(href.startsWith("#/"), `Expected hash route for ${d.key}`);
    const next = nextActionForView(d.key);
    assert.ok(next.label.length > 0 && next.to.length > 0);
  }

  const mem = createMemoryStorage();
  saveLastWorkspaceViews("userA:local", { Design: "#/generate/ontology-lab" }, mem);
  saveLastWorkspaceViews("userB:cloud", { Design: "#/generate/controlled" }, mem);

  assert.equal(loadLastWorkspaceViews("userA:local", mem).Design, "#/generate/ontology-lab");
  assert.equal(loadLastWorkspaceViews("userB:cloud", mem).Design, "#/generate/controlled");
  assert.notEqual(scopedStorageKey("userA:local", "x"), scopedStorageKey("userB:cloud", "x"));

  // Explicit deep link always wins over saved last view
  assert.equal(
    resolveInitialHash("#/inspect/scenarios?scenario=abc", { Overview: "#/home/storage" }),
    "#/inspect/scenarios?scenario=abc",
  );
  assert.equal(resolveInitialHash("", { Overview: "#/home/storage" }), "#/home/storage");
  assert.equal(resolveInitialHash("", {}), "#/home/overview");
});

test("0.9.5 unified research search returns typed matches by title or ID and handles empty/no-match states", () => {
  const scenarios = [makeScenario("sc-omega-77", { title: "Omega Fast Takeoff" })];
  const corpus = { experiments: sampleExperiments, scenarios, signals: sampleSignals };

  const initial = runResearchSearch("", corpus);
  assert.equal(initial.length, 23);
  assert.ok(initial.some((r) => r.href.includes("possibility-map")));
  assert.ok(initial.every((r) => r.kind === "view"));

  const byId = runResearchSearch("exp-alpha-01", corpus);
  assert.equal(byId[0]?.kind, "experiment");
  assert.equal(byId[0]?.kindLabel, "Experiment");
  assert.ok(byId[0]?.href.includes("gate-collisions")); // blocked experiment routes directly to gate view

  const byTitle = runResearchSearch("Omega", corpus);
  assert.equal(byTitle[0]?.kind, "scenario");
  assert.equal(byTitle[0]?.title, "Omega Fast Takeoff");

  const sigMatch = runResearchSearch("sig-compute-99", corpus, "signal");
  assert.equal(sigMatch.length, 1);
  assert.equal(sigMatch[0]?.kindLabel, "Signal");

  const none = runResearchSearch("zzz-no-such-record-999", corpus);
  assert.equal(none.length, 0);
});

test("0.9.5 guided paths support all 6 workflows, live missing checks, and scoped pause/resume", () => {
  assert.deepEqual(
    GUIDED_PATHS.map((p) => p.id),
    ["exploratory", "evidence_based", "controlled", "robustness", "forecast", "reproduction"],
  );
  for (const path of GUIDED_PATHS) {
    assert.ok(path.steps.length >= 3);
    for (const step of path.steps) {
      assert.ok(guidedStepHref(step).startsWith("#/"));
      assert.ok(step.prerequisites.length > 0);
      assert.ok(step.whatNextDoes.length > 0);
    }
  }

  const emptySnap = {
    experiments: [],
    scenarios: [],
    signals: [],
    hasAnalysisSuite: false,
    hasForesightScorecards: false,
  };
  const forecastPath = GUIDED_PATHS.find((p) => p.id === "forecast")!;
  assert.ok(forecastPath.steps[0].missingCheck?.(emptySnap)?.includes("CLI registry"));

  const mem = createMemoryStorage();
  saveGuidedState("u1:local", { pathId: "controlled", stepIndex: 2, paused: true }, mem);
  assert.deepEqual(loadGuidedState("u1:local", mem), {
    pathId: "controlled",
    stepIndex: 2,
    paused: true,
  });
  assert.equal(loadGuidedState("u2:cloud", mem), null);
  saveGuidedState("u1:local", null, mem);
  assert.equal(loadGuidedState("u1:local", mem), null);
});

test("0.9.5 comparison explainer flags seed mismatch, input diffs, repairs, evidence coverage, and controlled isolation", () => {
  const a = makeScenario("a", {
    method: "controlled",
    seed: 100,
    pace: "gradual",
    deception: 0.2,
    horizon: 10,
    repairCount: 1,
    linkedSignals: 0,
  });
  const b = makeScenario("b", {
    method: "evidence_based",
    seed: 200,
    pace: "rapid",
    deception: 0.6,
    horizon: 20,
    repairCount: 0,
    linkedSignals: 3,
    reconstructed: true,
  });

  const info = explainScenarioPair(a, b);
  assert.equal(info.seedMatch, "different");
  assert.equal(info.mixedControlledEmpirical, true);
  assert.equal(info.repairCountA, 1);
  assert.equal(info.repairCountB, 0);
  assert.equal(info.evidenceCountA, 0);
  assert.equal(info.evidenceCountB, 3);
  assert.equal(info.reconstructedB, true);
  assert.equal(info.changedInputs.length, 3); // pace, horizon_years, deception_risk
  assert.ok(info.compatibilityWarnings.length >= 4);
});

test("0.9.5 transfer safety detects stale previews and separates all 5 storage layers", () => {
  assert.equal(STORAGE_BOUNDARIES.length, 5);
  assert.ok(TRANSFER_OMISSIONS.length >= 4);

  assert.equal(describeTransferDestination(false, "local").label, "Local Server Store");
  assert.equal(
    describeTransferDestination(true, "local").label,
    "Local-First Browser IndexedDB",
  );
  assert.equal(describeTransferDestination(true, "local").writesCloudDirectly, false);

  const baseInput = {
    destinationKey: "local-server:local",
    scope: "all",
    filename: "backup.json",
    bundleSizeChars: 1200,
    bundleSnippet: '{"format":"oasios"}',
    existingIds: {
      experiments: ["e1"],
      parameterSets: ["p1"],
      scenarios: ["s1"],
      signals: ["g1"],
      validationRecords: ["v1"],
    },
  };
  const fp1 = computeTransferContextFingerprint(baseInput);
  const fpSame = computeTransferContextFingerprint(baseInput);
  const fpChangedScope = computeTransferContextFingerprint({ ...baseInput, scope: "signals" });
  const fpChangedDest = computeTransferContextFingerprint({
    ...baseInput,
    destinationKey: "uid-1:cloud",
  });
  const fpChangedRecords = computeTransferContextFingerprint({
    ...baseInput,
    existingIds: { ...baseInput.existingIds, scenarios: ["s1", "s2"] },
  });

  assert.equal(fp1, fpSame);
  assert.notEqual(fp1, fpChangedScope);
  assert.notEqual(fp1, fpChangedDest);
  assert.notEqual(fp1, fpChangedRecords);
});

test("0.9.5 unsaved-edit guard registry tracks and clears dirty modules safely", () => {
  resetAllUnsaved();
  assert.equal(hasUnsavedEdits(), false);

  markUnsaved("controlled-manual", "Controlled Lab manual inputs");
  assert.equal(hasUnsavedEdits(), true);
  assert.deepEqual(getUnsavedEntries(), [
    { id: "controlled-manual", label: "Controlled Lab manual inputs" },
  ]);

  clearUnsaved("controlled-manual");
  assert.equal(hasUnsavedEdits(), false);
  resetAllUnsaved();
});
