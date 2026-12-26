import assert from "node:assert/strict";
import test from "node:test";
import type { ScenarioItem, SignalItem } from "../types.ts";
import { buildProvenanceGraph } from "../utils/provenanceGraph.ts";

function makeSignal(overrides: Partial<SignalItem> & { id: string }): SignalItem {
  return {
    title: `Signal ${overrides.id}`,
    description: null,
    source_name: "arxiv",
    source_url: `https://arxiv.org/abs/${overrides.id}`,
    publication_date: "2026-12-01",
    signal_type: "research_paper",
    classification: "alignment_and_safety",
    relevance_score: 0.8,
    confidence_score: 0.75,
    content: `Excerpt for ${overrides.id}.`,
    metadata: {},
    ...overrides,
  };
}

function makeScenario(overrides: Partial<ScenarioItem> & { id: string }): ScenarioItem {
  return {
    experiment_id: "exp_1",
    parameter_set_id: "ps_1",
    title: `Scenario ${overrides.id}`,
    summary: "Summary",
    narrative: "Narrative",
    generation_method: "evidence_based",
    model_name: "oasios-deterministic-template-v2",
    prompt_version: "0.9.0",
    random_seed: 42,
    status: "validated",
    created_at: "2026-12-01T00:00:00Z",
    structured_data: {},
    assembled_data: {
      scenario: {
        title: `Scenario ${overrides.id}`,
        executive_summary: "Summary",
        target_horizon_years: 8,
        emergence_profile: {
          mode: "distributed",
          takeoff_speed: "moderate",
          capability_pace: "steady",
          strategic_decisiveness: 0.5,
        },
        narrative_arcs: {},
      },
      provenance: {},
    } as ScenarioItem["assembled_data"],
    ...overrides,
  };
}

test("buildProvenanceGraph creates hard parameter_trace lineage, missing stubs, and shared cluster metadata", () => {
  const signals = [
    makeSignal({
      id: "sig_a",
      title: "Eval paper A",
      classification: "alignment_and_safety",
      event_cluster_id: "cluster_1",
      direction_profile: {
        overall_polarity: "positive",
        rationale: "Positive safety result",
        dimensions: {},
        extracted_at_version: "0.9.0",
      },
    }),
    makeSignal({
      id: "sig_b",
      title: "Eval paper B",
      classification: "compute_and_hardware",
      event_cluster_id: "cluster_1",
      direction_profile: {
        overall_polarity: "negative",
        rationale: "Compute constraint",
        dimensions: {},
        extracted_at_version: "0.9.0",
      },
    }),
  ];

  const scenario = makeScenario({
    id: "sc_traced",
    title: "Traced Scenario",
    assembled_data: {
      scenario: {
        title: "Traced Scenario",
        executive_summary: "Summary",
        target_horizon_years: 8,
        emergence_profile: {
          mode: "distributed",
          takeoff_speed: "moderate",
          capability_pace: "steady",
          strategic_decisiveness: 0.5,
        },
        narrative_arcs: {},
      },
      provenance: {
        parameter_trace: [
          {
            path: "alignment.deception_risk",
            prior: 0.5,
            applied: 0.62,
            positive_mass: 0.7,
            negative_mass: 0.3,
            disagreement: 0.6,
            contributions: [
              {
                signal_id: "sig_a",
                title: "Eval paper A",
                source: "arxiv",
                independence_group: "open_preprint",
                direction: "positive",
                weight: 0.7,
                rationale: "Supports risk shift",
              },
              {
                signal_id: "sig_missing",
                title: "Archived Signal",
                source: "old_feed",
                independence_group: "legacy",
                direction: "negative",
                weight: 0.3,
                rationale: "Countervailing item",
              },
            ],
          },
        ],
      },
    } as ScenarioItem["assembled_data"],
    linked_signals: [
      {
        signal_id: "sig_a",
        title: "Eval paper A",
        classification: "alignment_and_safety",
        relevance_score: 0.8,
        relationship_description: "Already traced",
      },
      {
        signal_id: "sig_b",
        title: "Eval paper B",
        classification: "compute_and_hardware",
        relevance_score: 0.65,
        relationship_description: "Untraced direct link",
      },
    ],
  });

  const graph = buildProvenanceGraph([scenario], signals);
  assert.equal(graph.scenarios.length, 1);
  assert.equal(graph.parameters.length, 1);
  assert.equal(graph.signals.length, 3);
  assert.equal(graph.stats.missingSignalCount, 1);
  assert.equal(graph.stats.tracedScenarioCount, 1);
  assert.equal(graph.stats.sharedClusters.length, 1);
  assert.deepEqual(graph.stats.sharedClusters[0].signalIds, ["sig_a", "sig_b"]);

  // sig_a is traced (no duplicate scenario_link edge); sig_b keeps scenario_link
  const sigAEdges = graph.edges.filter((e) => e.signalId === "sig_a");
  assert.deepEqual(sigAEdges.map((e) => e.kind), ["trace_contribution"]);
  const sigBEdges = graph.edges.filter((e) => e.signalId === "sig_b");
  assert.deepEqual(sigBEdges.map((e) => e.kind), ["scenario_link"]);

  const missingNode = graph.signals.find((s) => s.signalId === "sig_missing");
  assert.equal(missingNode?.missingFromStore, true);
});

test("buildProvenanceGraph enforces polarity, linkKind, scenario focus, and top-k caps", () => {
  const signals = Array.from({ length: 5 }, (_, idx) =>
    makeSignal({
      id: `s_${idx}`,
      direction_profile: {
        overall_polarity: idx % 2 === 0 ? "positive" : "negative",
        rationale: "test",
        dimensions: {},
        extracted_at_version: "0.9.0",
      },
    })
  );

  const sc1 = makeScenario({
    id: "sc_1",
    experiment_id: "exp_a",
    linked_signals: signals.map((s, idx) => ({
      signal_id: s.id,
      title: s.title,
      classification: s.classification,
      relevance_score: 0.9 - idx * 0.05,
      relationship_description: "Direct link",
      influence_weight: 0.9 - idx * 0.1,
    })),
  });
  const sc2 = makeScenario({
    id: "sc_2",
    experiment_id: "exp_b",
    linked_signals: [
      {
        signal_id: "s_0",
        title: "Signal s_0",
        classification: "alignment_and_safety",
        relevance_score: 0.8,
        relationship_description: "Direct link",
      },
    ],
  });

  const capped = buildProvenanceGraph([sc1, sc2], signals, {
    experimentId: "exp_a",
    polarity: "positive",
    linkKind: "scenario_link",
    maxSignals: 2,
  });
  assert.equal(capped.scenarios.length, 1);
  assert.equal(capped.scenarios[0].scenarioId, "sc_1");
  assert.equal(capped.signals.length, 2);
  assert.equal(capped.stats.truncatedSignals, 1); // 3 positive signals total, 2 kept
  assert.equal(capped.edges.every((e) => e.kind === "scenario_link"), true);
});
