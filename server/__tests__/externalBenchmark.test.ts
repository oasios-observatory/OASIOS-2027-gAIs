import assert from "node:assert/strict";
import test from "node:test";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import {
  ALL_CLASSIFICATION_OUTCOMES,
  classifySignal,
  detectValidatedTrendsReport,
  evaluateClassifierBenchmark,
  getLegacyGoldBenchmarkFixture,
  loadExternalBenchmarkFixture,
  processRawSignal,
} from "../signalEngine.ts";
import type { ExperimentRecord, ScenarioRecord } from "../types.ts";

test("external benchmark fixture covers >=150 real items across all 6 connectors, all 7 outcomes, multi-label cases, and documented provenance", () => {
  const fixture = loadExternalBenchmarkFixture();
  assert.equal(fixture.benchmark_name, "OASIOS-External-Eval-v1");
  assert.ok(fixture.items.length >= 150, `Expected >= 150 items, got ${fixture.items.length}`);

  const connectors = new Set(fixture.items.map((item) => item.connector_kind));
  const expectedConnectors = [
    "arxiv",
    "huggingface",
    "github",
    "alignment_forum",
    "hackernews",
    "rss_atom",
  ];
  for (const conn of expectedConnectors) {
    assert.ok(connectors.has(conn), `Missing connector_kind: ${conn}`);
  }

  const primaryOutcomes = new Set(fixture.items.map((item) => item.primary_expected_label));
  const multiOutcomes = new Set(fixture.items.flatMap((item) => item.expected_labels));
  for (const cls of ALL_CLASSIFICATION_OUTCOMES) {
    assert.ok(primaryOutcomes.has(cls), `Missing primary outcome class: ${cls}`);
    assert.ok(multiOutcomes.has(cls), `Missing multi-label outcome class: ${cls}`);
  }

  const multiLabelItems = fixture.items.filter((item) => item.expected_labels.length > 1);
  assert.ok(
    multiLabelItems.length >= 30,
    `Expected substantial multi-label coverage, got ${multiLabelItems.length}`
  );

  for (const item of fixture.items) {
    assert.ok(item.id && item.title && typeof item.content === "string");
    assert.ok(item.expected_labels.includes(item.primary_expected_label));
    assert.ok(item.provenance);
    assert.ok(item.provenance.origin.length > 0);
    assert.equal(item.provenance.connector_kind, item.connector_kind);
    assert.ok(/^https?:\/\//.test(item.provenance.source_url));
    assert.ok(item.provenance.labeled_by.length > 0);
    assert.ok(item.provenance.labeling_protocol.length > 0);
    assert.ok(item.provenance.rationale.length > 10);
  }
});

test("external benchmark computes confusion matrix, AI-context gate FNR, excludes legacy 24-item fixture, and meets per-class F1 floors", () => {
  const fixture = loadExternalBenchmarkFixture();
  const res = evaluateClassifierBenchmark(true);

  assert.equal(res.benchmark_name, "OASIOS-External-Eval-v1");
  assert.equal(res.legacy_fixture_excluded, true);
  assert.equal(res.total_cases, fixture.items.length);
  assert.ok(res.total_cases >= 150);

  // Verify 7x7 confusion matrix sums to total_cases
  assert.deepEqual(res.confusion_matrix.labels, [...ALL_CLASSIFICATION_OUTCOMES]);
  assert.equal(res.confusion_matrix.matrix.length, 7);
  const cmTotal = res.confusion_matrix.matrix.flat().reduce((a, b) => a + b, 0);
  assert.equal(cmTotal, res.total_cases);

  // Verify AI-context gate FNR metric is bounded by honest baseline ceiling
  assert.ok(res.ai_context_gate.ai_positive_count > 100);
  assert.ok(res.ai_context_gate.non_ai_count >= 25);
  assert.equal(
    res.ai_context_gate.true_positives + res.ai_context_gate.false_negatives,
    res.ai_context_gate.ai_positive_count
  );
  if (fixture.ai_context_gate_max_fnr_pct !== null) {
    assert.ok(
      res.ai_context_gate.false_negative_rate_pct <= fixture.ai_context_gate_max_fnr_pct,
      `AI-context gate FNR ${res.ai_context_gate.false_negative_rate_pct}% exceeded ceiling ${fixture.ai_context_gate_max_fnr_pct}%`
    );
  }

  // Enforce every per-class F1 floor recorded from initial honest measurement
  assert.equal(res.per_class.length, 7);
  for (const row of res.per_class) {
    const floor = fixture.f1_floors_pct[row.classification];
    assert.equal(typeof floor, "number", `Missing F1 floor for ${row.classification}`);
    assert.ok(
      row.f1_pct >= floor,
      `Class ${row.classification} F1 ${row.f1_pct}% fell below floor ${floor}% (P=${row.precision_pct}%, R=${row.recall_pct}%)`
    );
  }

  // Confirm legacy fixture remains frozen & separate
  const legacy = getLegacyGoldBenchmarkFixture();
  assert.equal(legacy.excluded_from_reporting, true);
  assert.notEqual(res.benchmark_name, legacy.fixture_name);
});

test("multi-label scoring emits secondary domains and propagates into downstream trend validation", () => {
  const cls = classifySignal(
    "International Compute Licensing Treaty and Alignment Safety Verification Audits",
    "Frontier AI treaty governance mandates safety verification, alignment oversight, and compliance audits.",
    "policy_analysis",
    "arxiv"
  );
  assert.ok(
    cls.predictedLabels.includes("governance_and_policy"),
    `Expected governance_and_policy in ${JSON.stringify(cls.predictedLabels)}`
  );
  assert.ok(
    cls.predictedLabels.includes("alignment_and_safety"),
    `Expected alignment_and_safety in ${JSON.stringify(cls.predictedLabels)}`
  );

  const s1 = processRawSignal({
    title: "International Compute Licensing Treaty and Alignment Verification Oversight",
    content:
      "Frontier AI governance policy mandates formal verification, scalable oversight, and audit compliance.",
    source_name: "arxiv",
  });
  const s2 = processRawSignal({
    title: "Mandatory Audit Standards and Alignment Oversight for Frontier AI",
    content:
      "Regulatory oversight boards require safety alignment verification, compliance auditing, and treaty monitoring.",
    source_name: "mit_tech_review",
  });
  const s3 = processRawSignal({
    title: "Treaty Governance Audits and Corrigibility Verification for AI Agents",
    content:
      "International oversight frameworks combine regulatory compliance audits with alignment corrigibility benchmarks.",
    source_name: "import_ai",
  });

  for (const s of [s1, s2, s3]) {
    assert.ok((s.classifications?.length ?? 0) >= 2);
  }

  const report = detectValidatedTrendsReport([s1, s2, s3], 2, 12);
  assert.ok(report.trends.length >= 1);
  const alignedTrend = report.trends.find(
    (t) => t.topic.includes("Governance") || t.topic.includes("Alignment")
  );
  assert.ok(alignedTrend, "Expected validated governance/alignment trend");
  assert.ok(
    alignedTrend.classifications.includes("governance_and_policy") &&
      alignedTrend.classifications.includes("alignment_and_safety"),
    `Expected multi-label trend classifications, got ${JSON.stringify(alignedTrend.classifications)}`
  );
});

test("buildAnalysisSuite excludes legacy OASIOS-Signal-Gold-v1 and reports external benchmark", () => {
  const s1 = processRawSignal({
    title: "Frontier Alignment Verification and Governance Audit",
    content: "Scalable oversight and compliance audits for frontier AI models.",
    source_name: "arxiv",
  });
  const s2 = processRawSignal({
    title: "Multilateral Compute Cap Treaty and Export Controls",
    content: "International AI treaty and semiconductor export controls.",
    source_name: "import_ai",
  });
  const suite = buildAnalysisSuite({
    signals: [s1, s2],
    experiments: [] as ExperimentRecord[],
    scenarios: [] as ScenarioRecord[],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
  });
  const bench = suite.signal_analysis.classifier_benchmark as {
    benchmark_name: string;
    legacy_fixture_excluded: boolean;
    total_cases: number;
  };
  assert.equal(bench.benchmark_name, "OASIOS-External-Eval-v1");
  assert.equal(bench.legacy_fixture_excluded, true);
  assert.ok(bench.total_cases >= 150);
});
