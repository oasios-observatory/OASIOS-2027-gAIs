import assert from "node:assert/strict";
import test from "node:test";
import { parseXmlFeed } from "../feedConnectors.ts";
import { processFeedSignal } from "../feedProvenance.ts";
import { processRawSignal } from "../signalEngine.ts";

test("connector processing records the feed and keeps an absent publication date", () => {
  const [item] = parseXmlFeed(`
    <rss><channel><item>
      <title>Frontier AI lab publishes safety evaluations</title>
      <link>https://example.org/safety</link>
      <description>A new benchmark measures the reliability of autonomous AI systems.</description>
    </item></channel></rss>
  `, "example_lab", "blog", 1);
  assert.ok(item);
  assert.equal(item.publication_date, null);

  const fetched = processFeedSignal(item, "example_lab_news");
  const manual = processRawSignal(item);
  assert.equal(fetched.publication_date, null);
  assert.equal(fetched.metadata.feed_id, "example_lab_news");
  assert.equal(fetched.metadata.collection_method, "feed_connector");
  assert.equal(fetched.data_origin, undefined);
  assert.ok(Number.isFinite(Date.parse(fetched.collection_date)));
  assert.equal(fetched.content_hash, manual.content_hash);
  assert.equal(fetched.classification, manual.classification);
  assert.equal(manual.metadata.feed_id, undefined);
  assert.equal(manual.metadata.collection_method, undefined);
  assert.equal(manual.publication_date, manual.collection_date.slice(0, 10));
});

test("connector processing retains the supplied publication date and source label", () => {
  const [item] = parseXmlFeed(`
    <rss><channel><item>
      <title>Frontier AI lab publishes safety evaluations</title>
      <link>https://example.org/safety</link>
      <pubDate>Wed, 16 Dec 2026 15:30:00 GMT</pubDate>
    </item></channel></rss>
  `, "example_lab", "blog", 1);
  assert.ok(item);
  assert.equal(item.publication_date, "2026-12-16T15:30:00.000Z");
  const fetched = processFeedSignal(item, "example_lab_news");
  assert.equal(fetched.publication_date, item.publication_date);
  assert.equal(fetched.source_name, "example_lab");
  assert.equal(fetched.metadata.feed_id, "example_lab_news");
});

test("feed dates cannot roll into a valid week or hide collection before publication", async () => {
  const { classifyWeeklyEvidence } = await import("../dvlEvidenceEligibility.ts");
  const window = {
    panelIds: new Set(["example"]), startMs: Date.parse("2026-03-02"),
    endMs: Date.parse("2026-03-09") - 1, cutoffMs: Date.parse("2026-03-10"),
  };
  for (const date of ["2026-02-30", "30 Feb 2026 12:00:00 GMT", "2026-03-02T15:00:00Z"]) {
    const [raw] = parseXmlFeed(`<rss><channel><item><title>AI agents for safety testing</title>
      <link>https://example.org/agents</link><pubDate>${date}</pubDate></item></channel></rss>`,
    "example", "blog", 1);
    const signal = processFeedSignal(raw, "example");
    signal.collection_date = "2026-03-02T14:00:00Z";
    signal.ontology_status = "mapped";
    assert.equal(classifyWeeklyEvidence(signal, window),
      date.startsWith("2026-03") ? "collected_before_publication" : "invalid_publication");
  }
});
