import assert from "node:assert/strict";
import test from "node:test";
import type {
  DailyBriefSignalRef,
  DailySignalBriefRecord,
} from "../components/DailySignalBriefPanel";
import {
  buildDailyBriefFilename,
  buildDailyBriefPdfDoc,
} from "../utils/generateDailyBriefPdf";

function makeSignalRefs(count: number): DailyBriefSignalRef[] {
  const domains = ["capability", "governance", "compute", "alignment", "economy"];
  return Array.from({ length: count }, (_, idx) => ({
    ref: `S${idx + 1}`,
    id: `sig-${idx + 1}`,
    title: `Signal ${idx + 1}: Frontier lab announces “scaling milestone” — phase ${idx + 1}…`,
    source_name: `Source ${((idx % 4) + 1)}`,
    source_url: `https://example.org/signals/${idx + 1}`,
    classification: domains[idx % domains.length],
    relevance_score: Number((0.6 + (idx % 4) * 0.1).toFixed(2)),
    confidence_score: 0.8,
    date: "2026-12-27T10:00:00.000Z",
    date_source: idx % 5 === 0 ? "publication" : "collection",
  }));
}

function makeFixture(
  overrides: Partial<DailySignalBriefRecord> = {},
): DailySignalBriefRecord {
  const refs = overrides.signal_refs ?? makeSignalRefs(22);
  return {
    id: "brief-test-1",
    generated_at: "2026-12-27T12:34:56.000Z",
    scope: "window",
    window_hours: 24,
    window_start: "2026-12-26T12:34:56.000Z",
    window_end: "2026-12-27T12:34:56.000Z",
    sufficiency: "sufficient",
    mode: "llm_synthesized",
    model_used: "gemma3:12b",
    model_version: "1.0",
    temperature_used: 0.4,
    ollama_fallback_triggered: false,
    ollama_error: null,
    disclaimer: "Synthesized commentary — verify against cited [S#] grounding rows.",
    metrics: {
      total_in_window: refs.length,
      included_in_prompt: refs.length,
      unique_sources: 4,
      high_impact_count: 6,
      mean_relevance: 0.78,
      mean_confidence: 0.8,
      publication_fallback_count: 5,
      undated_excluded: 1,
      by_classification: [
        { classification: "capability", count: 5, share_pct: 22.7 },
        { classification: "governance", count: 5, share_pct: 22.7 },
        { classification: "compute", count: 4, share_pct: 18.2 },
        { classification: "alignment", count: 4, share_pct: 18.2 },
        { classification: "economy", count: 4, share_pct: 18.2 },
      ],
      top_sources: [
        { source: "Source 1", count: 6, share_pct: 27.3 },
        { source: "Source 2", count: 6, share_pct: 27.3 },
        { source: "Source 3", count: 5, share_pct: 22.7 },
        { source: "Source 4", count: 5, share_pct: 22.7 },
      ],
      polarity: { positive: 8, negative: 5, neutral: 7, unspecified: 2 },
    },
    signal_refs: refs,
    sections: {
      headline: "Compute build-outs accelerate ≥2× while oversight lags [S1][S2]…",
      key_developments: [
        "Major training cluster announcement tied to energy siting debates [S1].",
        "New evaluation protocol proposed across two safety institutes [S2][S3].",
      ],
      cross_signal_threads: [
        "Hardware bottlenecks ↔ sovereign grid policy converge across regions [S1][S4].",
      ],
      watchlist: [
        "Track independent replication of benchmark claims before updating priors [S5].",
      ],
      suggested_batch_focus:
        "Prioritize compute governance & verification capacity for the next scenario batch.",
    },
    citation_audit: {
      valid_refs: ["S1", "S2", "S3", "S4", "S5"],
      invalid_refs_stripped: [],
      uncited_signal_count: refs.length - 5,
      grounding_ok: true,
    },
    ...overrides,
  };
}

test("buildDailyBriefFilename formats window and post-sync filenames", () => {
  assert.equal(
    buildDailyBriefFilename(makeFixture({ scope: "window", window_hours: 72 })),
    "oasios-daily-signal-brief-2026-12-27-72h.pdf",
  );
  assert.equal(
    buildDailyBriefFilename(makeFixture({ scope: "newly_synced", window_hours: 24 })),
    "oasios-daily-signal-brief-2026-12-27-post-sync.pdf",
  );
});

test("buildDailyBriefPdfDoc generates valid multi-page PDF with Unicode-safe output", () => {
  const doc = buildDailyBriefPdfDoc(
    makeFixture({
      ollama_fallback_triggered: true,
      ollama_error: "connection refused — fell back to deterministic summary",
    }),
  );
  assert.ok(
    doc.getNumberOfPages() >= 2,
    `Expected multi-page PDF for 22 grounding rows, got ${doc.getNumberOfPages()}`,
  );

  const buffer = Buffer.from(doc.output("arraybuffer"));
  assert.ok(buffer.byteLength > 2000, `Unexpectedly small PDF (${buffer.byteLength} bytes)`);
  assert.equal(buffer.subarray(0, 5).toString("ascii"), "%PDF-");
});
