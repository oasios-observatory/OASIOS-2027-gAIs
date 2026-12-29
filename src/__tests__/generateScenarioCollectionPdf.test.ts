import assert from "node:assert/strict";
import test from "node:test";
import {
  buildScenarioCollectionFilename,
  buildScenarioCollectionPdfDoc,
  pdfSafe,
} from "../utils/generateScenarioCollectionPdf.ts";
import type { ScenarioItem } from "../types.ts";

function makeScenario(overrides: Partial<ScenarioItem> = {}): ScenarioItem {
  return {
    id: overrides.id ?? "sc-1",
    experiment_id: overrides.experiment_id ?? "exp-1",
    parameter_set_id: overrides.parameter_set_id ?? "ps-1",
    title: overrides.title ?? "Test Scenario Alpha",
    summary: overrides.summary ?? "A concise test scenario summary.",
    narrative: overrides.narrative ?? "Full test narrative.",
    generation_method: overrides.generation_method ?? "speculative",
    model_name: overrides.model_name ?? "oasios-deterministic-template-v2",
    prompt_version: overrides.prompt_version ?? "v1",
    random_seed: overrides.random_seed ?? 42,
    status: overrides.status ?? "validated",
    created_at: overrides.created_at ?? "2026-12-29T10:00:00.000Z",
    structured_data: overrides.structured_data ?? {
      ai_capability_progression: { horizon_years: 8 },
      geopolitical_competition: { race_intensity: 0.62 },
    },
    assembled_data: overrides.assembled_data ?? {
      scenario: {
        title: overrides.title ?? "Test Scenario Alpha",
        executive_summary: "Executive summary text for Alpha.",
        target_horizon_years: 8,
        emergence_profile: {
          mode: "gradual",
          takeoff_speed: "moderate",
          capability_pace: "steady",
          strategic_decisiveness: 0.45,
        },
        narrative_arcs: {
          catalyst: "Initial compute milestone.",
          acceleration: "Rapid enterprise rollout.",
          inflection_point: "Governance negotiation.",
          stabilization: "Shared audit protocols.",
        },
        implications: {
          economic: "Productivity shifts.",
          geopolitical: "Export controls tighten.",
          societal: "Workforce adaptation.",
          alignment: "Interpretability investment.",
        },
        wildcards: ["Unexpected open-weight breakthrough"],
        regime_tags: ["multipolar", "moderated"],
      },
      validation: {
        passed: true,
        termination_reason: "clean",
        iterations: 1,
        repairs_applied: 0,
      },
      trajectory: {
        peak_flashpoint_risk: 0.54,
        max_alignment_lag: 0.21,
      } as ScenarioItem["assembled_data"]["trajectory"],
    },
  };
}

test("pdfSafe sanitizes smart quotes, arrows, and delta symbols", () => {
  assert.equal(pdfSafe("“AI” → Δx ≥ 0.5 — test"), '"AI" -> Deltax >= 0.5 -- test');
});

test("buildScenarioCollectionFilename formats single, batch, and selection names", () => {
  assert.equal(
    buildScenarioCollectionFilename("single", "Test Scenario Alpha!", 1, "2026-12-29T12:00:00Z"),
    "oasios-scenario-test-scenario-alpha-2026-12-29.pdf",
  );
  assert.equal(
    buildScenarioCollectionFilename("batch", "Matched Study 2026", 3, "2026-12-29T12:00:00Z"),
    "oasios-batch-matched-study-2026-2026-12-29.pdf",
  );
  assert.equal(
    buildScenarioCollectionFilename("selection", "custom", 4, "2026-12-29T12:00:00Z"),
    "oasios-selected-scenarios-4-2026-12-29.pdf",
  );
});

test("buildScenarioCollectionPdfDoc builds single, batch, and multi-scenario selection PDFs", () => {
  const s1 = makeScenario({ id: "sc-1", title: "Alpha Scenario" });
  const s2 = makeScenario({
    id: "sc-2",
    title: "Beta Scenario",
    generation_method: "evidence_based",
    status: "rejected",
  });

  const singleDoc = buildScenarioCollectionPdfDoc({
    mode: "single",
    scenarios: [s1],
    options: { generatedAt: "2026-12-29T12:00:00Z" },
  });
  assert.equal(singleDoc.getNumberOfPages(), 1);

  const batchDoc = buildScenarioCollectionPdfDoc({
    mode: "batch",
    scenarios: [s1, s2],
    options: {
      title: "Batch Report: Exp-1",
      generatedAt: "2026-12-29T12:00:00Z",
    },
  });
  assert.ok(batchDoc.getNumberOfPages() >= 2);

  const selDoc = buildScenarioCollectionPdfDoc({
    mode: "selection",
    scenarios: [s1, s2],
    options: {
      fictionalNamesNotice: "Organizations named in this scenario are fictional.",
      generatedAt: "2026-12-29T12:00:00Z",
    },
  });
  assert.ok(selDoc.getNumberOfPages() >= 2);
});
