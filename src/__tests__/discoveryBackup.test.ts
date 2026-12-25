import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DISCOVERY_BACKUP_SCHEMA_VERSION,
  buildDiscoveryBackup,
  parseDiscoveryBackup,
} from "../utils/discoveryBackup.ts";
import type { Doc } from "../utils/discovery.ts";

describe("discovery backup export/import", () => {
  it("round-trips a v1 backup including watchlists, notes, links, and digest snapshot", () => {
    const doc = {
      id: "doc-1",
      source_name: "Crossref",
      source_url: "https://doi.org/10.1000/test",
      title: "Sample multilingual signal",
      description: "Test",
      content: "Sample content",
      signal_type: "research",
      publication_date: "2026-12-01",
      collection_date: "2026-12-02T00:00:00.000Z",
      created_at: "2026-12-02T00:00:00.000Z",
      classification: "ai_safety",
      relevance_score: 0.8,
      confidence_score: 0.75,
      content_hash: "abc123",
      metadata: {},
      language: "en",
    } as Doc;

    const backup = buildDiscoveryBackup({
      scope: "user1local",
      state: {
        docs: [doc],
        watch: [{ query: "alignment", source: "Crossref", page: 1, hours: 24, last: 100 }],
        log: ["Collected 1 item"],
        links: { "doc-1": "evt-1" },
        notes: { "doc-1": { stage: "Candidate", translation: "Translated sample" } },
      },
      digest: { date: "2026-12-23T00:00:00.000Z", query: "alignment" },
      query: "alignment",
      cutoff: "2026-12-23",
    });

    assert.equal(backup.schema_version, DISCOVERY_BACKUP_SCHEMA_VERSION);
    const restored = parseDiscoveryBackup(JSON.stringify(backup));
    assert.equal(restored.schemaVersion, DISCOVERY_BACKUP_SCHEMA_VERSION);
    assert.equal(restored.state.docs.length, 1);
    assert.equal(restored.state.docs[0].id, "doc-1");
    assert.equal(restored.state.watch.length, 1);
    assert.equal(restored.state.watch[0].query, "alignment");
    assert.equal(restored.state.links["doc-1"], "evt-1");
    assert.equal(restored.state.notes["doc-1"]?.stage, "Candidate");
    assert.equal(restored.digest?.query, "alignment");
    assert.equal(restored.query, "alignment");
    assert.equal(restored.cutoff, "2026-12-23");
  });

  it("accepts legacy v0 exports and rejects unsupported schema or invalid JSON", () => {
    const legacy = JSON.stringify({
      state: { docs: [], watch: [], log: ["ok"], links: {}, notes: {} },
      query: "compute",
      cutoff: "2026-10-01",
    });
    const parsed = parseDiscoveryBackup(legacy);
    assert.equal(parsed.schemaVersion, "legacy-v0");
    assert.equal(parsed.query, "compute");
    assert.equal(parsed.digest, null);

    assert.throws(() => parseDiscoveryBackup("not-json"));
    assert.throws(() =>
      parseDiscoveryBackup(JSON.stringify({ schema_version: "future-v99", state: {} })),
    );
    assert.throws(() => parseDiscoveryBackup(JSON.stringify({ query: "missing-state" })));
  });
});
