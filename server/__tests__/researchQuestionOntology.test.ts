import assert from "node:assert/strict";
import test from "node:test";
import { createBaseParameters } from "../parameterEngine.ts";
import { buildScenarioRecordWithValidation } from "../pipelineShared.ts";
import {
  RESEARCH_QUESTIONS,
  classifyResearchQuestionCoverage,
  classifyScenarioResearchQuestions,
  classifySignalResearchQuestions,
  computeResearchQuestionBalance,
} from "../researchQuestionOntology.ts";
import { synthesizeScenarioPayload } from "../scenarioEngine.ts";
import { processRawSignal } from "../signalEngine.ts";

test("RESEARCH_QUESTIONS defines all seven canonical core questions", () => {
  assert.equal(RESEARCH_QUESTIONS.length, 7);
  const codes = RESEARCH_QUESTIONS.map((rq) => rq.code);
  assert.deepEqual(codes, ["RQ1", "RQ2", "RQ3", "RQ4", "RQ5", "RQ6", "RQ7"]);
  const ids = new Set(RESEARCH_QUESTIONS.map((rq) => rq.id));
  assert.equal(ids.size, 7);
});

test("processRawSignal quarantines cue-free general_weak_signal items", () => {
  const noise = processRawSignal({
    title: "Weekly Cafeteria Menu Update",
    content: "Tomato soup and grilled cheese sandwiches available Tuesday through Thursday.",
    source_name: "manual_feed",
  });
  assert.equal(noise.classification, "general_weak_signal");
  assert.deepEqual(noise.research_question_ids, []);
  assert.equal(noise.ontology_status, "quarantined");
  assert.equal(noise.metadata.ontology_status, "quarantined");
  assert.deepEqual(noise.metadata.research_question_ids, []);
});

test("classifySignalResearchQuestions maps competition, transformation, and evolution cues accurately", () => {
  const comp = classifySignalResearchQuestions({
    classification: "geopolitics_and_security",
    title: "Export controls tighten semiconductor foundry access",
    content: "Multipolar rivalry over sovereign compute supply chains intensifies.",
  });
  assert.equal(comp.ontology_status, "mapped");
  assert.ok(comp.research_question_ids.includes("rq5_key_drivers"));

  const trans = classifySignalResearchQuestions({
    classification: "economic_and_labor",
    title: "Autonomous agents trigger labor displacement and GDP shock",
    content: "Rapid productivity multiplier reshapes economic regimes.",
  });
  assert.equal(trans.ontology_status, "mapped");
  assert.ok(trans.research_question_ids.includes("rq6_outcome_divergence"));

  const evo = classifySignalResearchQuestions({
    classification: "general_weak_signal",
    title: "Evolutionary Pareto archive improves diversity search",
    content: "Genetic mutation and crossover yield novel candidate portfolios.",
  });
  assert.equal(evo.ontology_status, "mapped");
  assert.ok(evo.research_question_ids.includes("rq3_genetic_discovery"));
  assert.ok(evo.research_question_ids.includes("rq4_evolution_diversity"));
  assert.ok(evo.research_question_ids.includes("rq7_weak_signal_exploration"));

  const explicitEmpty = classifySignalResearchQuestions({
    classification: "ai_capability",
    title: "Frontier reasoning benchmark update",
    research_question_ids: ["not_a_real_rq"],
  });
  assert.equal(explicitEmpty.ontology_status, "quarantined");
  assert.deepEqual(explicitEmpty.research_question_ids, []);
});

test("classifyScenarioResearchQuestions maps methods and parameter regimes and honors overrides", () => {
  const ev = classifyScenarioResearchQuestions({
    generation_method: "evidence_based",
    evidence_count: 3,
    parameters: {
      geopolitical_dynamics: { race_intensity: 0.85, polarity: "multipolar" },
      economic_system: { market_structure: "oligopoly", productivity_multiplier: 4.5 },
      capabilities: { agentic_autonomy: 0.9 },
      asi_emergence: { emergence_mode: "rapid_takeoff" },
    },
  });
  assert.equal(ev.ontology_status, "mapped");
  assert.ok(ev.research_question_ids.includes("rq1_parameter_effects"));
  assert.ok(ev.research_question_ids.includes("rq2_evidence_vs_speculative"));
  assert.ok(ev.research_question_ids.includes("rq5_key_drivers"));
  assert.ok(ev.research_question_ids.includes("rq6_outcome_divergence"));
  assert.ok(ev.research_question_ids.includes("rq7_weak_signal_exploration"));

  const gen = classifyScenarioResearchQuestions({
    generation_method: "genetic",
    parameters: {},
  });
  assert.equal(gen.ontology_status, "mapped");
  assert.ok(gen.research_question_ids.includes("rq3_genetic_discovery"));
  assert.ok(gen.research_question_ids.includes("rq4_evolution_diversity"));

  const multi = classifyScenarioResearchQuestions({
    generation_method: "multi_asi",
    parameters: {},
  });
  assert.equal(multi.ontology_status, "mapped");
  assert.ok(multi.research_question_ids.includes("rq5_key_drivers"));
  assert.ok(multi.research_question_ids.includes("rq6_outcome_divergence"));

  const quarantined = classifyScenarioResearchQuestions({
    generation_method: "speculative",
    research_question_ids: [],
  });
  assert.equal(quarantined.ontology_status, "quarantined");
  assert.deepEqual(quarantined.research_question_ids, []);
});

test("buildScenarioRecordWithValidation attaches ontology tags to record and provenance", () => {
  const params = createBaseParameters();
  const draft = synthesizeScenarioPayload(params, "ps-rq-test", "genetic", 101);
  const built = buildScenarioRecordWithValidation({
    experimentId: "exp-rq-test",
    parameterSetId: "ps-rq-test",
    parameters: params,
    method: "genetic",
    seed: 101,
    payload: draft,
    modelUsed: "deterministic-template",
    modelVersion: "test-1.0",
    ollamaRequested: false,
    ollamaTargetModel: null,
    ollamaFallbackTriggered: false,
    ollamaError: null,
  });

  assert.equal(built.scenario.ontology_status, "mapped");
  assert.ok(built.scenario.research_question_ids?.includes("rq3_genetic_discovery"));
  assert.ok(built.scenario.research_question_ids?.includes("rq4_evolution_diversity"));
  assert.equal(built.scenario.assembled_data.provenance.ontology_status, "mapped");
  assert.deepEqual(
    built.scenario.assembled_data.provenance.research_question_ids,
    built.scenario.research_question_ids,
  );
});

test("computeResearchQuestionBalance reports mapped/quarantined counts and thin/empty questions", () => {
  const signals = [
    processRawSignal({
      title: "Export controls tighten semiconductor foundry access",
      content: "Geopolitical chip rivalry and oligopoly compute supply chains escalate.",
      source_name: "manual_feed",
    }),
    processRawSignal({
      title: "Weekly Cafeteria Menu Update",
      content: "Tomato soup and grilled cheese sandwiches available Tuesday through Thursday.",
      source_name: "manual_feed",
    }),
  ];
  const scenarios = [
    {
      id: "sc-spec",
      generation_method: "speculative" as const,
      research_question_ids: ["rq1_parameter_effects", "rq2_evidence_vs_speculative"],
      ontology_status: "mapped" as const,
    },
    {
      id: "sc-q",
      generation_method: "speculative" as const,
      research_question_ids: [],
      ontology_status: "quarantined" as const,
    },
  ];

  const balance = computeResearchQuestionBalance(signals, scenarios);
  assert.equal(balance.total_questions, 7);
  assert.equal(balance.total_signals, 2);
  assert.equal(balance.mapped_signals, 1);
  assert.equal(balance.quarantined_signals, 1);
  assert.equal(balance.total_scenarios, 2);
  assert.equal(balance.mapped_scenarios, 1);
  assert.equal(balance.quarantined_scenarios, 1);
  assert.ok(balance.quarantined_signal_ids.includes(signals[1].id));
  assert.ok(balance.quarantined_scenario_ids.includes("sc-q"));
  assert.ok(balance.empty_questions.includes("rq3_genetic_discovery"));
  assert.ok(balance.thin_questions.includes("rq5_key_drivers"));
  assert.equal(balance.balance_score_pct, 0);
});

test("classifyResearchQuestionCoverage enforces scenario share floor when totalScenarios >= 10", () => {
  assert.equal(classifyResearchQuestionCoverage(5, 1, 10), "thin");
  assert.equal(classifyResearchQuestionCoverage(5, 2, 10), "balanced");
  assert.equal(classifyResearchQuestionCoverage(5, 2, 20), "thin"); // 10% < 15%
  assert.equal(classifyResearchQuestionCoverage(5, 3, 20), "balanced"); // 15% >= 15%
  assert.equal(classifyResearchQuestionCoverage(5, 1, 5), "thin"); // < 2 scenarios
  assert.equal(classifyResearchQuestionCoverage(5, 2, 5), "balanced"); // totalScenarios < 10 -> no share floor
  assert.equal(classifyResearchQuestionCoverage(2, 3, 10), "thin"); // < 3 signals
  assert.equal(classifyResearchQuestionCoverage(0, 0, 10), "empty");
});

