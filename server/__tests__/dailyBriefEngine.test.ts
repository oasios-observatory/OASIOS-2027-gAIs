import assert from "node:assert/strict";
import test from "node:test";
import {
  auditAndSanitizeBriefCitations,
  generateDailySignalBrief,
  parseDailyBriefSections,
} from "../dailyBriefEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import type { SignalRecord } from "../types.ts";

function makeRecentSignal(idx: number, hoursAgo: number, overrides?: Partial<SignalRecord>): SignalRecord {
  const base = processRawSignal({
    title: `Signal ${idx}: Frontier compute governance update`,
    content: `Detailed observation ${idx} covering semiconductor export rules, verification treaties, and alignment testing benchmarks.`,
    source_name: idx % 2 === 0 ? "arxiv" : "alignment_forum",
    signal_type: "research_paper",
  });
  const ts = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  return {
    ...base,
    id: `sig-brief-${idx}`,
    relevance_score: 0.72 + (idx % 3) * 0.08,
    confidence_score: 0.75,
    collection_date: ts,
    created_at: ts,
    publication_date: ts,
    ...overrides,
  };
}

test("parseDailyBriefSections extracts plain-text headings, bullets, and focus", () => {
  const sample = [
    "HEADLINE: Compute verification moves from policy debate to pilot audits.",
    "KEY_DEVELOPMENTS:",
    "- Labs published shared telemetry specs [S1].",
    "- Regional regulators proposed licensing thresholds [S2, S3].",
    "CROSS_SIGNAL_THREADS:",
    "- Both compute governance and alignment groups converge on runtime monitoring [S1, S3].",
    "WATCHLIST:",
    "- Independent audit capacity remains underspecified [S2].",
    "SUGGESTED_BATCH_FOCUS: Run an evidence-based batch testing high verification enforcement.",
  ].join("\n");

  const parsed = parseDailyBriefSections(sample);
  assert.ok(parsed);
  assert.equal(parsed.headline, "Compute verification moves from policy debate to pilot audits.");
  assert.equal(parsed.key_developments.length, 2);
  assert.equal(parsed.cross_signal_threads.length, 1);
  assert.equal(parsed.watchlist.length, 1);
  assert.ok(parsed.suggested_batch_focus.includes("verification enforcement"));
});

test("auditAndSanitizeBriefCitations keeps valid [S#] refs and strips hallucinated ones", () => {
  const sections = {
    headline: "Shift detected [S1, S99].",
    key_developments: ["Confirmed update [S2].", "Bad ref only [S42]."],
    cross_signal_threads: ["Thread linking [S1] and [S3, S8]."],
    watchlist: [],
    suggested_batch_focus: "",
  };
  const { sections: clean, audit } = auditAndSanitizeBriefCitations(
    sections,
    new Set(["S1", "S2", "S3"])
  );

  assert.equal(clean.headline, "Shift detected [S1].");
  assert.equal(clean.key_developments[1], "Bad ref only.");
  assert.equal(clean.cross_signal_threads[0], "Thread linking [S1] and [S3].");
  assert.deepEqual(audit.valid_refs, ["S1", "S2", "S3"]);
  assert.deepEqual(audit.invalid_refs_stripped, ["S42", "S8", "S99"]);
  assert.equal(audit.uncited_signal_count, 0);
  assert.equal(audit.grounding_ok, false);
});

test("generateDailySignalBrief skips LLM on sparse windows (<3 signals)", async () => {
  const s1 = makeRecentSignal(1, 2);
  const s2 = makeRecentSignal(2, 5);
  const out = await generateDailySignalBrief({
    signals: [s1, s2],
    windowHours: 24,
    useOllama: true,
    minSignals: 3,
  });

  assert.equal(out.sufficiency, "sparse");
  assert.equal(out.mode, "sparse_skipped");
  assert.equal(out.metrics.total_in_window, 2);
  assert.equal(out.ollama_fallback_triggered, false);
});

test("generateDailySignalBrief synthesizes grounded LLM brief with Ollama and strips invalid refs", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({ models: [{ name: "Gemma3:4b", digest: "sha256:brief" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        format?: unknown;
        options?: { temperature?: number };
      };
      assert.equal(body.format, undefined);
      assert.equal(body.options?.temperature, 0.4);
      const response = [
        "HEADLINE: New verification signals tighten compute oversight expectations [S1].",
        "KEY_DEVELOPMENTS:",
        "- Telemetry proposal gains momentum across labs [S1, S2].",
        "- Export rules interact with audit treaties [S3, S99].",
        "CROSS_SIGNAL_THREADS:",
        "- Governance and alignment narratives converge on verifiable metering [S1, S3].",
        "WATCHLIST:",
        "- Hardware attestation gaps persist [S2].",
        "SUGGESTED_BATCH_FOCUS: Test an evidence-based batch contrasting high vs low enforcement.",
      ].join("\n");
      return new Response(JSON.stringify({ response }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const signals = [
      makeRecentSignal(1, 1),
      makeRecentSignal(2, 3),
      makeRecentSignal(3, 6),
      makeRecentSignal(4, 96), // outside 24h window
    ];
    const out = await generateDailySignalBrief({
      signals,
      windowHours: 24,
      useOllama: true,
      model: "Gemma3:4b",
    });

    assert.equal(out.mode, "llm_synthesized");
    assert.equal(out.model_used, "Gemma3:4b");
    assert.equal(out.metrics.total_in_window, 3);
    assert.deepEqual(out.citation_audit.valid_refs, ["S1", "S2", "S3"]);
    assert.deepEqual(out.citation_audit.invalid_refs_stripped, ["S99"]);
    assert.equal(out.ollama_fallback_triggered, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("generateDailySignalBrief falls back deterministically when Ollama is unreachable", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("ECONNREFUSED 127.0.0.1:11434");
  }) as typeof fetch;

  try {
    const signals = [
      makeRecentSignal(1, 1),
      makeRecentSignal(2, 2),
      makeRecentSignal(3, 4),
    ];
    const out = await generateDailySignalBrief({
      signals,
      windowHours: 24,
      useOllama: true,
      model: "Gemma3:4b",
    });

    assert.equal(out.mode, "deterministic_fallback");
    assert.equal(out.ollama_fallback_triggered, true);
    assert.ok(out.ollama_error?.includes("ECONNREFUSED"));
    assert.equal(out.metrics.total_in_window, 3);
    assert.equal(out.sections.key_developments.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
