import test from "node:test";
import assert from "node:assert/strict";
import parameterAuditJson from "../constants/parameterAudit.json" with { type: "json" };
import {
  buildOntologyGraph,
  computeParameterCorpusStats,
  computeRegimeTagCounts,
} from "../utils/ontologyGraph.ts";
import type { ScenarioItem } from "../types.ts";

function makeScenario(
  id: string,
  method: ScenarioItem["generation_method"],
  overrides: {
    pace?: string;
    deception_risk?: number;
    regime_tags?: string[];
  } = {},
): ScenarioItem {
  return {
    id,
    experiment_id: "exp-1",
    parameter_set_id: `ps-${id}`,
    title: `Scenario ${id}`,
    summary: "Summary",
    narrative: "Narrative",
    generation_method: method,
    model_name: "test",
    prompt_version: "0.9.0",
    random_seed: 1,
    status: "validated",
    created_at: "2026-12-01T00:00:00.000Z",
    structured_data: {
      ai_capability_progression: {
        pace: overrides.pace ?? "rapid",
      },
      alignment_and_control: {
        deception_risk: overrides.deception_risk ?? 0.4,
      },
    },
    assembled_data: {
      scenario: {
        title: `Scenario ${id}`,
        executive_summary: "",
        target_horizon_years: 10,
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
        regime_tags: overrides.regime_tags ?? [],
      },
    },
  } as unknown as ScenarioItem;
}

test("buildOntologyGraph exposes exact 0.9.0 ontology counts matching parameterAudit", () => {
  const graph = buildOntologyGraph();

  assert.equal(graph.summary.dimensionCount, 10);
  assert.equal(graph.summary.parameterCount, 30);
  assert.equal(graph.summary.trajectoryCount, 12);
  assert.equal(graph.summary.regimeNarrativeCount, 12);
  assert.equal(graph.summary.inertCount, 6);
  assert.equal(graph.summary.invariantCount, 8);
  assert.equal(graph.summary.regimeCount, 9);
  assert.equal(graph.summary.outputCount, 8);
  assert.equal(graph.summary.discoveryPackCount, 8);
  assert.equal(graph.summary.languageCount, 20);

  const auditMap = new Map(parameterAuditJson.map((r) => [r.path, r]));
  for (const param of graph.parameters) {
    const rec = auditMap.get(param.id);
    assert.ok(rec, `Missing parameterAudit entry for ${param.id}`);
    assert.equal(param.impact, rec.observed_impact);
    assert.equal(param.audit.evaluated_count, rec.evaluated_count);
  }
});

test("buildOntologyGraph produces zero dangling edges across all layers", () => {
  const graph = buildOntologyGraph();
  const paramIds = new Set(graph.parameters.map((p) => p.id));
  const regimeIds = new Set(graph.regimes.map((r) => r.id));
  const outputIds = new Set(graph.outputs.map((o) => o.id));

  for (const inv of graph.invariants) {
    assert.ok(paramIds.has(inv.sourceParam), `Invalid invariant source ${inv.sourceParam}`);
    assert.ok(paramIds.has(inv.targetParam), `Invalid invariant target ${inv.targetParam}`);
  }

  for (const edge of graph.edges) {
    assert.ok(paramIds.has(edge.from), `Edge ${edge.id} has unknown from node ${edge.from}`);
    if (edge.kind === "invariant" || edge.kind === "discovery") {
      assert.ok(paramIds.has(edge.to), `Edge ${edge.id} has unknown parameter to node ${edge.to}`);
    } else if (edge.kind === "regime") {
      assert.ok(
        regimeIds.has(edge.to) || outputIds.has(edge.to),
        `Edge ${edge.id} has unknown regime/output to node ${edge.to}`,
      );
    } else {
      assert.ok(outputIds.has(edge.to), `Edge ${edge.id} has unknown output to node ${edge.to}`);
    }
  }

  // Only espionage_and_proliferation has zero uncertainty_change_count among the 6 inert fields
  const uqOutput = graph.outputs.find((o) => o.id === "out_uq");
  assert.ok(uqOutput);
  assert.equal(uqOutput.inputs.includes("geopolitical_competition.espionage_and_proliferation"), false);
});

test("computeParameterCorpusStats and computeRegimeTagCounts exclude controlled scenarios", () => {
  const graph = buildOntologyGraph();
  const paceParam = graph.parameters.find((p) => p.id === "ai_capability_progression.pace")!;
  const deceptionParam = graph.parameters.find((p) => p.id === "alignment_and_control.deception_risk")!;

  const scenarios: ScenarioItem[] = [
    makeScenario("s1", "speculative", {
      pace: "rapid",
      deception_risk: 0.2,
      regime_tags: ["fast_takeoff_regime", "high_alignment_assurance"],
    }),
    makeScenario("s2", "evidence_based", {
      pace: "gradual",
      deception_risk: 0.6,
      regime_tags: ["gradual_transition_regime"],
    }),
    makeScenario("s3", "controlled", {
      pace: "discontinuous",
      deception_risk: 0.99,
      regime_tags: ["acute_alignment_vulnerability"],
    }),
  ];

  const paceStats = computeParameterCorpusStats(paceParam, scenarios);
  assert.equal(paceStats.count, 2);
  assert.deepEqual(
    paceStats.enumCounts?.map((r) => [r.value, r.count, r.sharePct]),
    [
      ["rapid", 1, 50],
      ["gradual", 1, 50],
    ],
  );

  const deceptionStats = computeParameterCorpusStats(deceptionParam, scenarios);
  assert.equal(deceptionStats.count, 2);
  assert.deepEqual(deceptionStats.numeric, { min: 0.2, max: 0.6, mean: 0.4 });

  const tagCounts = computeRegimeTagCounts(scenarios);
  assert.deepEqual(tagCounts["fast_takeoff_regime"], { count: 1, sharePct: 50 });
  assert.deepEqual(tagCounts["gradual_transition_regime"], { count: 1, sharePct: 50 });
  assert.equal(tagCounts["acute_alignment_vulnerability"], undefined);
});
