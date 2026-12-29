import assert from "node:assert/strict";
import test from "node:test";
import { CANONICAL_V2_ARCHETYPES } from "../utils/emergenceOntologyV2.ts";
import {
  buildOntologyPdfDoc,
  buildOntologyPdfFilename,
} from "../utils/generateOntologyPdf.ts";
import { buildOntologyGraph } from "../utils/ontologyGraph.ts";
import {
  isDigestOrAggregatorFeed,
  summarizeDvlSourcePanel,
  summarizeForesightScorecards,
  summarizeOntologyAndRepairs,
  summarizeSignalOrigins,
} from "../utils/reportFeatureSummaries.ts";
import type {
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
  SignalItem,
} from "../types.ts";

test("isDigestOrAggregatorFeed matches DVL panel v1 digest IDs and display names", () => {
  assert.equal(isDigestOrAggregatorFeed("import_ai"), true);
  assert.equal(isDigestOrAggregatorFeed("hn_ai_signals"), true);
  assert.equal(isDigestOrAggregatorFeed("huggingface_papers"), true);
  assert.equal(isDigestOrAggregatorFeed("Import AI Newsletter"), true);
  assert.equal(isDigestOrAggregatorFeed("Hacker News AI & Safety"), true);
  assert.equal(isDigestOrAggregatorFeed("Hugging Face Daily Papers"), true);
  assert.equal(isDigestOrAggregatorFeed("openai_news"), false);
  assert.equal(isDigestOrAggregatorFeed("arXiv CS.AI"), false);
});

test("summarizeOntologyAndRepairs strictly separates v1 and v2 without inference", () => {
  const scenarios = [
    {
      id: "sc-v1",
      title: "Legacy v1 Scenario",
    },
    {
      id: "sc-v2-top",
      title: "Top-level v2 Scenario",
      emergence_ontology_v2: CANONICAL_V2_ARCHETYPES[1].ontology,
    },
    {
      id: "sc-v2-nested",
      title: "Nested v2 Scenario",
      assembled_data: {
        emergence_ontology_v2: CANONICAL_V2_ARCHETYPES[0].ontology,
        emergence_evidence_assumption: { basis: "stated_assumption" },
      },
    },
  ] as unknown as Array<Partial<ScenarioItem> & Record<string, unknown>>;

  const summary = summarizeOntologyAndRepairs(scenarios);
  assert.equal(summary.total, 3);
  assert.equal(summary.v1Count, 1);
  assert.equal(summary.v2Count, 2);
  assert.equal(summary.invalidV2Count, 0);
  assert.equal(summary.statedAssumptionCount, 1);
  assert.equal(summary.v2Records.length, 2);
});

test("summarizeSignalOrigins, DVL panel, and scorecards count categories accurately", () => {
  const signals = [
    { data_origin: "verified_external", ontology_status: "mapped" },
    { data_origin: "illustrative_seed", ontology_status: "quarantined" },
    { ontology_status: "rejected" },
  ] as unknown as SignalItem[];
  const sigSum = summarizeSignalOrigins(signals);
  assert.equal(sigSum.verifiedExternal, 1);
  assert.equal(sigSum.illustrativeSeed, 1);
  assert.equal(sigSum.unspecified, 1);
  assert.equal(sigSum.mapped, 1);
  assert.equal(sigSum.quarantined, 1);
  assert.equal(sigSum.rejected, 1);

  const feeds = [
    { id: "openai_news", name: "OpenAI News", enabled: true, last_status: "ok" },
    { id: "import_ai", name: "Import AI", enabled: true, last_status: "error: timeout" },
  ] as unknown as FeedSourceItem[];
  const panelSum = summarizeDvlSourcePanel(feeds);
  assert.equal(panelSum.panelVersion, "dvl-panel-v1");
  assert.equal(panelSum.primaryCount, 1);
  assert.equal(panelSum.digestCount, 1);
  assert.equal(panelSum.okCount, 1);
  assert.equal(panelSum.errorCount, 1);

  const scorecards = [
    { status: "open", verification_status: "needs_primary_source_re_adjudication" },
    { status: "resolved_yes" },
    { status: "resolved_no" },
    { status: "ambiguous" },
  ] as unknown as ForesightScorecard[];
  const scSum = summarizeForesightScorecards(scorecards);
  assert.equal(scSum.total, 4);
  assert.equal(scSum.open, 1);
  assert.equal(scSum.resolvedYes, 1);
  assert.equal(scSum.resolvedNo, 1);
  assert.equal(scSum.ambiguous, 1);
  assert.equal(scSum.needsReAdjudication, 1);
});

test("buildOntologyPdfDoc produces valid multi-page PDF for frozen 0.9.0 + v2 scenarios", () => {
  const graph = buildOntologyGraph();
  const filename = buildOntologyPdfFilename(graph, "2026-12-29T10:00:00.000Z");
  assert.equal(filename, "oasios-ontology-0.9.0-v2-report-2026-12-29.pdf");

  const scenarios = [
    {
      id: "sc-1",
      title: "Legacy Run",
      assembled_data: { scenario: { title: "Legacy Run" } },
    },
    {
      id: "sc-2",
      title: "Covert Emergence Test",
      emergence_ontology_v2: CANONICAL_V2_ARCHETYPES[1].ontology,
      assembled_data: {
        scenario: { title: "Covert Emergence Test" },
        emergence_evidence_assumption: { stated: true },
      },
    },
  ] as unknown as ScenarioItem[];

  const doc = buildOntologyPdfDoc({
    graph,
    scenarios,
    generatedAt: "2026-12-29T10:00:00.000Z",
    selection: { kind: "parameter", id: "ai_capability_progression.pace" },
  });
  assert.ok(doc.getNumberOfPages() >= 2, `Expected multi-page PDF, got ${doc.getNumberOfPages()}`);
  const buffer = Buffer.from(doc.output("arraybuffer"));
  assert.ok(buffer.byteLength > 3000, `Unexpectedly small PDF (${buffer.byteLength} bytes)`);
  assert.equal(buffer.subarray(0, 5).toString("ascii"), "%PDF-");
});
