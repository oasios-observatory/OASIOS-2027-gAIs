import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { auditBenchmark } from "../benchmarkAudit.ts";
import type { BenchmarkRow } from "../../src/utils/discoveryBenchmark.ts";

const row: BenchmarkRow = {
  id: "private-row",
  event: "first-event",
  source: "Independent press",
  text: "private source document",
  query: '"ai safety"',
  language: "en",
  relevant: false,
  paths: [],
  split: "development",
  reviews: [{ reviewer: "private-a", relevant: false }, { reviewer: "private-b", relevant: false }],
};

test("synthetic fixture measures readiness gaps without exposing private row identifiers", () => {
  const input = JSON.parse(readFileSync(
    new URL("../../config/benchmarks/discovery-challenge-v1.json", import.meta.url), "utf8",
  ));
  const report = auditBenchmark(input);
  assert.deepEqual(report.target, { languages: 20, documents_per_language: 80, documents: 1600 });
  assert.equal(report.coverage.paired, 0);
  assert.equal(report.coverage.documents, 40);
  assert.equal(report.structurally_ready, false);
  assert.equal(report.by_language.en.documents_needed, 78);
  assert.equal(report.splits.heldout.scores, null);
  assert.ok(!JSON.stringify(report).includes(input[0].id));
});

test("duplicate queries count once for document targets and normalized source or event overlap blocks readiness", () => {
  const data: BenchmarkRow[] = [
    row,
    { ...row, id: "private-repeated", query: '"ai governance"' },
    { ...row, id: "private-heldout", text: "Second private source document", event: " FIRST-EVENT ",
      source: " independent   press ", split: "heldout" },
  ];
  const report = auditBenchmark(data);
  assert.equal(report.coverage.documents, 2);
  assert.equal(report.coverage.paired, 3);
  assert.deepEqual(report.split_independence, {
    shared_events: 1, shared_normalized_documents: 0, shared_source_labels: 1,
  });
  assert.ok(report.blockers.includes("cross_split_overlap"));
  assert.equal(report.splits.heldout.scores, null);
  assert.ok(auditBenchmark(data, { includeHeldout: true }).splits.heldout.scores);
  assert.throws(() => auditBenchmark([row, { ...data[2], text: row.text.toUpperCase() }]), /Cross-split leakage/);
});

test("retrieval includes reproducible event bootstrap intervals and suppresses undefined metrics", () => {
  const records: BenchmarkRow[] = [
    { ...row, text: "AI safety report", relevant: true },
    { ...row, id: "other", event: "another-event", text: "AI safety update", relevant: true },
  ];
  const result = auditBenchmark(records).splits.development.scores;
  assert.ok(result);
  assert.deepEqual(result.retrieval.micro.f1, {
    estimate: 1, interval_95: { lower: 1, upper: 1 }, defined_resamples: 1000,
  });
  assert.equal(result.retrieval.macro.f1.estimate, 1);
  assert.deepEqual(result, auditBenchmark(records).splits.development.scores);
  assert.equal(auditBenchmark([row]).splits.development.scores?.retrieval.micro.f1.interval_95, null);
});

test("readiness requires globally unique documents and both classes per language and split", () => {
  const fixture = JSON.parse(readFileSync(
    new URL("../../config/benchmarks/discovery-challenge-v1.json", import.meta.url), "utf8",
  )) as BenchmarkRow[];
  const codes = [...new Set(fixture.map(({ language }) => language))];
  const records = codes.flatMap((language) => Array.from({ length: 80 }, (_, index) => ({
    ...row,
    language,
    id: language + index,
    text: "document " + index,
    relevant: index % 2 === 0,
    event: "event " + index,
    source: index < 40 ? "First source" : "Second source",
    split: index < 40 ? "development" as const : "heldout" as const,
  })));
  const report = auditBenchmark(records);
  assert.equal(report.coverage.documents, 80);
  assert.equal(report.conflicting_language_documents, 80);
  assert.ok(Object.values(report.by_language).every(({ documents_needed }) => documents_needed === 0));
  assert.ok(report.blockers.includes("document_targets_incomplete"));
  assert.ok(report.blockers.includes("conflicting_document_language_labels"));
  assert.ok(!report.blockers.includes("language_split_class_coverage_incomplete"));
  const id = records[0].language;
  const missingClass = records.filter((entry) =>
    entry.language !== id || entry.split !== "heldout" || entry.relevant,
  );
  assert.ok(auditBenchmark(missingClass).blockers.includes("language_split_class_coverage_incomplete"));
});

test("held-out-only datasets require explicit held-out scoring", () => {
  const data = [{ ...row, split: "heldout" as const }];
  assert.throws(() => auditBenchmark(data), /requires --heldout/);
  assert.ok(auditBenchmark(data, { includeHeldout: true }).splits.heldout.scores);
});
