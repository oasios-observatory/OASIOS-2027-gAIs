import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeCohensKappa,
  DIRECTION_BENCHMARK_THRESHOLDS,
  evaluateDirectionBenchmark,
  type DirectionBenchmarkDataset,
} from "../directionBenchmark.ts";
import {
  compareRuleAndLlmDirection,
  extractDirectionWithLlmFallback,
  verifySupportingQuote,
} from "../directionExtractor.ts";
import { evaluateChromosomeFitness } from "../evolutionEngine.ts";
import { createBaseParameters } from "../parameterEngine.ts";
import { extractSignalDirectionProfile } from "../signalEngine.ts";

test("direction benchmark computes Cohen's kappa, detects leakage, and keeps template honestly awaiting human review", () => {
  const perfect = computeCohensKappa([
    ["positive", "positive"],
    ["negative", "negative"],
    ["neutral", "neutral"],
    ["neutral", "neutral"],
  ]);
  assert.equal(perfect.kappa, 1);
  assert.equal(perfect.observed_agreement, 1);

  const partial = computeCohensKappa([
    ["positive", "positive"],
    ["negative", "neutral"],
    ["neutral", "neutral"],
    ["positive", "negative"],
  ]);
  assert.equal(partial.observed_agreement, 0.5);
  assert.ok(partial.kappa !== null && partial.kappa < 0.5);

  const fixturePath = path.resolve(
    process.cwd(),
    "config/benchmarks/direction_eval_protocol_v1.json"
  );
  const protocol = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as DirectionBenchmarkDataset;
  assert.equal(protocol.status, "protocol_template_awaiting_human_annotation");

  const report = evaluateDirectionBenchmark(
    protocol,
    (item) => {
      const p = extractSignalDirectionProfile(item.title, item.content, "general_weak_signal", item.source_name);
      return p.dimensions[item.parameter_dimension]?.direction ?? "neutral";
    },
    "heldout"
  );
  assert.equal(report.gates.human_annotation_ready, false);
  assert.equal(report.gates.leakage_free, true);
  assert.equal(report.inter_annotator.kappa, null);
  assert.equal(report.thresholds.min_overall_accuracy, DIRECTION_BENCHMARK_THRESHOLDS.min_overall_accuracy);
  assert.equal(report.gates.negation_accuracy_pass, true);
  assert.equal(report.gates.failed_policy_accuracy_pass, true);
});

test("LLM direction extractor verifies verbatim quotes and falls back to rules on failure or hallucinated quotes", async () => {
  const src = "Red-team audits found no deceptive alignment during evaluation.";
  assert.equal(verifySupportingQuote("no deceptive alignment during evaluation", src), true);
  assert.equal(verifySupportingQuote("massive deceptive alignment observed", src), false);

  const sample = {
    title: "Safety audit update",
    content: "Red-team audits found no deceptive alignment during evaluation.",
    classification: "alignment_and_safety",
    source_name: "alignment_forum",
  };

  // Valid quoted Ollama response
  const okFetch = (async () =>
    new Response(
      JSON.stringify({
        response: JSON.stringify({
          overall_polarity: "neutral",
          dimensions: [
            {
              dimension: "alignment_maturity",
              direction: "neutral",
              strength: 0,
              quote: "found no deceptive alignment during evaluation",
              rationale: "Negated failure cue.",
            },
            {
              dimension: "deception_risk",
              direction: "positive",
              strength: 0.9,
              quote: "this sentence does not exist in the input",
              rationale: "Should be dropped.",
            },
          ],
        }),
      }),
      { status: 200 }
    )) as typeof fetch;

  const llmOk = await extractDirectionWithLlmFallback(sample, {
    use_ollama: true,
    fetchImpl: okFetch,
  });
  assert.equal(llmOk.extractor_used, "ollama_quoted");
  assert.equal(llmOk.fallback_triggered, false);
  assert.equal(llmOk.verified_claims.length, 1);
  assert.equal(llmOk.unverified_quotes_dropped, 1);
  assert.equal(llmOk.profile.dimensions.deception_risk, undefined);

  // Forced failure triggers clean fallback to deterministic rules
  const failFetch = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;
  const cmp = await compareRuleAndLlmDirection(sample, { fetchImpl: failFetch });
  assert.equal(cmp.extractor_used, "rules_fallback");
  assert.equal(cmp.fallback_triggered, true);
  assert.match(cmp.fallback_reason ?? "", /ECONNREFUSED/);
});

test("seed database embeds data_origin on every record and flags G7/OECD forecast for primary-source re-adjudication", () => {
  const seed = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "data/seed/oasios_store.json"), "utf8")
  ) as Record<string, unknown>;

  for (const key of [
    "experiments",
    "parameterSets",
    "feeds",
    "parameterSetSignals",
    "scenarios",
    "scenarioSignals",
    "validationResults",
    "quantitativeObservations",
    "foresightScorecards",
  ]) {
    const arr = seed[key] as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(arr) && arr.length > 0, `Expected non-empty seed array ${key}`);
    for (const row of arr) {
      assert.equal(
        row.data_origin,
        "illustrative_seed",
        `Missing data_origin='illustrative_seed' in ${key}`
      );
    }
  }

  const signals = seed.signals as Array<Record<string, unknown>>;
  assert.equal(signals.length, 55);
  assert.equal(
    signals.every((s) => s.data_origin === "illustrative_seed" || s.data_origin === "verified_external"),
    true
  );
  assert.equal(signals.filter((s) => s.data_origin === "illustrative_seed").length, 14);
  assert.equal(signals.filter((s) => s.data_origin === "verified_external").length, 41);

  const scorecards = seed.foresightScorecards as Array<Record<string, unknown>>;
  const g7 = scorecards.find((s) => s.id === "1f8dbf58-b98d-4285-85d4-0b92aa781759");
  assert.ok(g7, "Expected G7/OECD seed scorecard");
  assert.equal(g7.verification_status, "needs_primary_source_re_adjudication");
});

test("genetic balanced and max_novelty objectives have zero upward skew toward high decisiveness/RSI while tail_risk retains it", () => {
  const highDrama = createBaseParameters();
  highDrama.asi_emergence.strategic_decisiveness = 0.85;
  highDrama.ai_capability_progression.recursive_self_improvement_rate = 0.85;

  const lowDrama = createBaseParameters();
  lowDrama.asi_emergence.strategic_decisiveness = 0.15;
  lowDrama.ai_capability_progression.recursive_self_improvement_rate = 0.15;

  const regimeCounts = new Map<string, number>();

  for (const obj of ["balanced", "max_novelty"] as const) {
    const hi = evaluateChromosomeFitness(highDrama, [], regimeCounts, obj);
    const lo = evaluateChromosomeFitness(lowDrama, [], regimeCounts, obj);
    assert.equal(
      hi.significance,
      lo.significance,
      `Expected symmetric significance under ${obj}, got high=${hi.significance} vs low=${lo.significance}`
    );
  }

  const hiTail = evaluateChromosomeFitness(highDrama, [], regimeCounts, "tail_risk");
  const loTail = evaluateChromosomeFitness(lowDrama, [], regimeCounts, "tail_risk");
  assert.ok(
    hiTail.significance > loTail.significance,
    `Expected tail_risk to favor high decisiveness/RSI (${hiTail.significance} > ${loTail.significance})`
  );
});
