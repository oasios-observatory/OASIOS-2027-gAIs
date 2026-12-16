import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { createBaseParameters } from "../parameterEngine.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import type { ScenarioRecord } from "../types.ts";
import {
  buildPhaseSpaceSizeScale,
  computePhaseSpaceLayout,
  describeCustomPhaseSpace,
  NUMERIC_SCENARIO_PARAMETERS,
  SCENARIO_PARAMETER_CATALOG,
} from "../../src/utils/phaseSpaceCatalog.ts";
import type { PhaseSpacePoint } from "../../src/types.ts";

function buildTestScenario(
  id: string,
  seed: number,
  mutate: (p: ScenarioRecord["structured_data"]) => void
): ScenarioRecord {
  const params = createBaseParameters();
  mutate(params);
  const payload = synthesizeScenarioPayload(
    params,
    `pset_${id}`,
    "speculative",
    seed
  );
  return {
    id,
    experiment_id: "exp_phase_test",
    parameter_set_id: `pset_${id}`,
    title: payload.title,
    summary: payload.executive_summary,
    narrative: Object.values(payload.narrative_arcs).join("\n\n"),
    structured_data: params,
    assembled_data: {
      scenario: payload,
      provenance: {
        generated_at: "2026-01-01T00:00:00.000Z",
        generator_class: "SpeculativeGenerator",
        generator_version: "1.0.0",
        prompt_version: "1.0.0",
        model_used: "deterministic_template",
        model_version: "1.0.0",
        ollama_requested: false,
        ollama_target_model: null,
        ollama_fallback_triggered: false,
        ollama_error: null,
        random_seed: seed,
        parameter_set_id: `pset_${id}`,
        generation_method: "speculative",
        evidence_signal_ids: [],
        parent_scenario_ids: [],
      },
      correction_attempts: 0,
      validation: {
        structural: true,
        consistency: true,
        semantic: true,
      },
    },
    status: "validated",
    generation_method: "speculative",
    model_name: "deterministic_template",
    model_version: "1.0.0",
    prompt_version: "1.0.0",
    schema_version: "1.0.0",
    random_seed: seed,
    parent_scenario_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    validated_at: "2026-01-01T00:00:00.000Z",
  };
}

test("parameter_schema.json matches SCENARIO_PARAMETER_CATALOG (all 30 fields)", () => {
  const schemaPath = path.resolve(
    process.cwd(),
    "config/schemas/parameter_schema.json"
  );
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf-8")) as {
    properties: Record<string, { properties: Record<string, { type: string }> }>;
  };

  const schemaLeafKeys = new Set<string>();
  for (const domain of Object.values(schema.properties)) {
    for (const key of Object.keys(domain.properties)) {
      schemaLeafKeys.add(key);
    }
  }

  assert.equal(schemaLeafKeys.size, 30);
  assert.equal(SCENARIO_PARAMETER_CATALOG.length, 30);
  assert.equal(NUMERIC_SCENARIO_PARAMETERS.length, 16);

  const catalogKeys = new Set(SCENARIO_PARAMETER_CATALOG.map((m) => m.key));
  assert.equal(catalogKeys.size, 30);
  for (const key of schemaLeafKeys) {
    assert.ok(catalogKeys.has(key as never), `Catalog missing schema key: ${key}`);
  }
});

test("buildAnalysisSuite projects all 30 ParameterConfig values onto phase_space_points", () => {
  const scenarios = [
    buildTestScenario("sc_p1", 101, (p) => {
      p.asi_emergence.emergence_mode = "single_system_breakout";
      p.geopolitical_competition.polarity = "unipolar";
      p.asi_emergence.strategic_decisiveness = 0.88;
      p.technological_concentration.frontier_actor_count = 3;
      p.ai_architecture.paradigm = "world_model_agents";
    }),
    buildTestScenario("sc_p2", 102, (p) => {
      p.asi_emergence.emergence_mode = "single_system_breakout";
      p.geopolitical_competition.polarity = "unipolar";
      p.asi_emergence.strategic_decisiveness = 0.34;
      p.technological_concentration.frontier_actor_count = 14;
      p.ai_architecture.paradigm = "neuro_symbolic";
    }),
    buildTestScenario("sc_p3", 103, (p) => {
      p.asi_emergence.emergence_mode = "distributed_collective_intelligence";
      p.geopolitical_competition.polarity = "multipolar";
      p.asi_emergence.strategic_decisiveness = 0.61;
      p.technological_concentration.frontier_actor_count = 29;
      p.ai_architecture.paradigm = "hybrid_collective";
    }),
  ];

  const suite = buildAnalysisSuite({
    experiments: [
      {
        id: "exp_phase_test",
        name: "Phase Space Projection Test",
        description: "Test",
        generation_method: "speculative",
        status: "completed",
        configuration: { num_scenarios: 3, seed: 101 },
        random_seed: 101,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
        started_at: "2026-01-01T00:00:00.000Z",
        completed_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    scenarios,
    signals: [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
  });

  const points = suite.scenario_analysis.phase_space_points as PhaseSpacePoint[];
  assert.equal(points.length, 3);

  for (const pt of points) {
    for (const meta of SCENARIO_PARAMETER_CATALOG) {
      const val = pt[meta.key as keyof PhaseSpacePoint];
      if (meta.kind === "numeric") {
        assert.equal(
          typeof val,
          "number",
          `Numeric field ${meta.key} missing or invalid on phase_space_points`
        );
      } else {
        assert.equal(
          typeof val,
          "string",
          `Categorical field ${meta.key} missing or invalid on phase_space_points`
        );
        assert.ok((val as string).length > 0);
      }
    }
  }

  assert.equal(points[0].emergence_mode, "single_system_breakout");
  assert.equal(points[0].polarity, "unipolar");
  assert.equal(points[0].frontier_actor_count, 3);
  assert.equal(points[2].emergence_mode, "distributed_collective_intelligence");
  assert.equal(points[2].polarity, "multipolar");

  // Layout test: Categorical x Categorical with colliding cell (sc_p1 & sc_p2)
  const gridLayout = computePhaseSpaceLayout(points, "emergence_mode", "polarity");
  assert.equal(gridLayout.mode, "categorical_grid");
  assert.equal(gridLayout.positioned.length, 3);

  const p1 = gridLayout.positioned.find((x) => x.point.id === "sc_p1")!;
  const p2 = gridLayout.positioned.find((x) => x.point.id === "sc_p2")!;
  const distBetweenSameCellPoints = Math.hypot(
    p1.xNorm - p2.xNorm,
    p1.yNorm - p2.yNorm
  );
  assert.ok(
    distBetweenSameCellPoints > 0.01,
    "Points sharing a categorical cell must receive distinct packed coordinates"
  );
  for (const item of gridLayout.positioned) {
    assert.ok(item.xNorm >= 0 && item.xNorm <= 1);
    assert.ok(item.yNorm >= 0 && item.yNorm <= 1);
  }

  // Mixed & Continuous layouts
  const mixedLayout = computePhaseSpaceLayout(
    points,
    "emergence_mode",
    "strategic_decisiveness"
  );
  assert.equal(mixedLayout.mode, "mixed_x_cat");

  const contLayout = computePhaseSpaceLayout(
    points,
    "alignment_maturity",
    "deception_risk"
  );
  assert.equal(contLayout.mode, "continuous_2d");

  // Size scale & report summary
  const sizeScale = buildPhaseSpaceSizeScale(points, "strategic_decisiveness");
  assert.equal(sizeScale.enabled, true);
  assert.ok(
    sizeScale.radiusFor(points[0], 3.5, 11.5) >
      sizeScale.radiusFor(points[1], 3.5, 11.5)
  );

  const summary = describeCustomPhaseSpace(
    {
      xKey: "emergence_mode",
      yKey: "polarity",
      sizeKey: "strategic_decisiveness",
      includeInReport: true,
    },
    points
  );
  assert.match(summary.headline, /Emergence Mode vs\. Polarity/);
  assert.match(summary.caption, /2\/16 regime cells populated/);
});
