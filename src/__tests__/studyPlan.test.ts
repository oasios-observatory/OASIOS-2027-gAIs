import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExperimentSummary, GenerationMethod, ScenarioItem } from "../types";
import {
  buildStudyScenarioIdSet,
  buildStudySummaries,
  computeStudySeedPlan,
  formatStudyDescription,
  normalizeStudyId,
  parseStudyFromExperiment,
} from "../utils/studyPlan";

function makeExp(
  id: string,
  method: GenerationMethod,
  overrides: Partial<ExperimentSummary> = {},
): ExperimentSummary {
  return {
    id,
    name: `${method} run`,
    description: null,
    generation_method: method,
    status: "completed",
    random_seed: 100,
    created_at: "2026-12-26T10:00:00.000Z",
    completed_at: "2026-12-26T10:05:00.000Z",
    ...overrides,
  };
}

function makeScenario(
  id: string,
  experimentId: string,
  method: GenerationMethod,
  status: "validated" | "rejected" = "validated",
): ScenarioItem {
  return {
    id,
    experiment_id: experimentId,
    parameter_set_id: `ps-${id}`,
    generation_method: method,
    title: `Scenario ${id}`,
    summary: `Summary ${id}`,
    narrative: `Narrative ${id}`,
    model_name: "oasios-deterministic-template-v2",
    prompt_version: "v2",
    random_seed: 100,
    status,
    structured_data: {},
    assembled_data: {} as ScenarioItem["assembled_data"],
    created_at: "2026-12-26T10:02:00.000Z",
  };
}

describe("studyPlan helpers", () => {
  it("normalizes study ids and round-trips formatted descriptions", () => {
    const id = normalizeStudyId("Q4 Frontier Baseline Study!");
    assert.equal(id, "q4-frontier-baseline-study");

    const desc = formatStudyDescription("Q4 Frontier Baseline", id, "Compare priors vs evidence");
    const parsed = parseStudyFromExperiment(makeExp("e1", "speculative", { description: desc }));
    assert.deepEqual(parsed, {
      studyId: "q4-frontier-baseline-study",
      studyName: "Q4 Frontier Baseline",
      note: "Compare priors vs evidence",
    });

    const untagged = parseStudyFromExperiment(makeExp("e2", "evidence_based", { description: "Plain note" }));
    assert.equal(untagged, null);
  });

  it("supports configuration.study_id fallback when description has no tag", () => {
    const parsed = parseStudyFromExperiment(
      makeExp("e3", "multi_asi", {
        configuration: { study_id: "Regime Test", study_name: "Regime Test 2026" },
      }),
    );
    assert.deepEqual(parsed, {
      studyId: "regime-test",
      studyName: "Regime Test 2026",
      note: null,
    });
  });

  it("computes disjoint seed plans across matched methods", () => {
    const plan = computeStudySeedPlan(500, ["speculative", "evidence_based", "multi_asi"], 5);
    assert.deepEqual(plan, [
      { method: "speculative", seed: 500, count: 5 },
      { method: "evidence_based", seed: 600, count: 5 },
      { method: "multi_asi", seed: 700, count: 5 },
    ]);

    const large = computeStudySeedPlan(100, ["speculative", "evidence_based"], 15);
    assert.equal(large[1].seed - large[0].seed, 150);
  });

  it("builds study readiness summaries and isolates controlled runs", () => {
    const descA = formatStudyDescription("Alpha Cohort", "alpha-cohort");
    const descB = formatStudyDescription("Beta Cohort", "beta-cohort");

    const experiments: ExperimentSummary[] = [
      makeExp("a-spec", "speculative", {
        description: descA,
        diagnostic_gate: { publication_state: "cleared" } as ExperimentSummary["diagnostic_gate"],
      }),
      makeExp("a-ev", "evidence_based", {
        description: descA,
        diagnostic_gate: { publication_state: "cleared" } as ExperimentSummary["diagnostic_gate"],
      }),
      makeExp("a-ctrl", "controlled", { description: descA }),
      makeExp("b-ev", "evidence_based", {
        description: descB,
        diagnostic_gate: { publication_state: "flagged" } as ExperimentSummary["diagnostic_gate"],
      }),
    ];

    const scenarios: ScenarioItem[] = [
      makeScenario("s1", "a-spec", "speculative"),
      makeScenario("s2", "a-spec", "speculative"),
      makeScenario("s3", "a-spec", "speculative"),
      makeScenario("s4", "a-ev", "evidence_based"),
      makeScenario("s5", "a-ev", "evidence_based"),
      makeScenario("s6", "a-ev", "evidence_based"),
      makeScenario("s7", "a-ctrl", "controlled"),
      makeScenario("s8", "b-ev", "evidence_based"),
    ];

    const studies = buildStudySummaries(experiments, scenarios);
    assert.equal(studies.length, 2);

    const alpha = studies.find((s) => s.studyId === "alpha-cohort")!;
    assert.equal(alpha.readiness, "ready");
    assert.equal(alpha.totalScenarios, 6);
    assert.equal(alpha.controlledCount, 1);
    assert.deepEqual(alpha.coreMethodsPresent, ["speculative", "evidence_based"]);
    assert.deepEqual(alpha.missingCoreMethods, ["multi_asi", "genetic"]);

    const beta = studies.find((s) => s.studyId === "beta-cohort")!;
    assert.equal(beta.readiness, "attention");
    assert.equal(beta.lowSampleBatchCount, 1);

    const alphaIds = buildStudyScenarioIdSet("alpha-cohort", experiments);
    assert.equal(alphaIds.size, 3);
    assert.ok(alphaIds.has("a-spec") && alphaIds.has("a-ev") && alphaIds.has("a-ctrl"));
  });
});
