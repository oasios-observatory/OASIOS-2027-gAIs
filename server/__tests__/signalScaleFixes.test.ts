import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import { clusterSignalEvents, processRawSignal } from "../signalEngine.ts";
import { store } from "../store.ts";

test("clusterSignalEvents rolling window preserves archived cluster IDs while clustering new recent signals", () => {
  const archivedA = processRawSignal({
    title: "Archived Compute Export Restrictions Treaty 2024",
    content: "Historical policy announcement on semiconductor export controls.",
    source_name: "mit_tech_review",
    source_url: "https://example.org/archived-a-2024",
    signal_type: "article",
    publication_date: "2024-01-10",
  });
  const archivedClustered = clusterSignalEvents([archivedA]).annotatedSignals[0];
  assert.ok(archivedClustered.event_cluster_id);

  const recent1 = processRawSignal({
    title: "New Frontier Safety Benchmark Released Today",
    content: "Evaluation suite measures deceptive alignment and oversight robustness.",
    source_name: "openai_news",
    source_url: "https://example.org/recent-1-2026",
    signal_type: "article",
    publication_date: "2026-12-20",
  });
  const recent2 = processRawSignal({
    title: "New Frontier Safety Benchmark Released Today",
    content: "Evaluation suite measures deceptive alignment and oversight robustness across labs.",
    source_name: "deepmind_blog",
    source_url: "https://example.org/recent-2-2026",
    signal_type: "article",
    publication_date: "2026-12-21",
  });

  const windowed = clusterSignalEvents([archivedClustered, recent1, recent2], {
    windowDays: 60,
    referenceDateMs: Date.parse("2026-12-25T00:00:00Z"),
  });

  assert.equal(windowed.summary.raw_signal_count, 3);
  assert.equal(windowed.summary.unique_event_count, 2);

  const outArchived = windowed.annotatedSignals.find((s) => s.id === archivedClustered.id);
  const outRecent1 = windowed.annotatedSignals.find((s) => s.id === recent1.id);
  const outRecent2 = windowed.annotatedSignals.find((s) => s.id === recent2.id);

  assert.equal(outArchived?.event_cluster_id, archivedClustered.event_cluster_id);
  assert.ok(outRecent1?.event_cluster_id);
  assert.equal(outRecent1?.event_cluster_id, outRecent2?.event_cluster_id);
});

test("GET /api/signals supports pagination, filtering, and GET /api/signals/summary returns compact counts", async () => {
  store.ensureSeeded();
  const app = express();
  const router = express.Router();
  registerSignalsAndAnalysisRoutes(router);
  app.use("/api", router);

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const base = `http://127.0.0.1:${addr.port}/api`;

    const summaryRes = await fetch(`${base}/signals/summary`);
    assert.equal(summaryRes.status, 200);
    const summary = (await summaryRes.json()) as {
      total: number;
      by_classification: Record<string, number>;
      by_origin: Record<string, number>;
      signals?: unknown;
      event_clustering: { raw_signal_count: number };
    };
    assert.ok(summary.total > 0);
    assert.equal(summary.signals, undefined);
    assert.equal(summary.event_clustering.raw_signal_count, summary.total);

    const pageRes = await fetch(`${base}/signals?limit=5&offset=0&sort=date`);
    assert.equal(pageRes.status, 200);
    const page = (await pageRes.json()) as {
      signals: Array<{ id: string; data_origin?: string }>;
      pagination: { total: number; returned: number; limit: number; offset: number; has_more: boolean };
    };
    assert.equal(page.signals.length, 5);
    assert.equal(page.pagination.total, summary.total);
    assert.equal(page.pagination.returned, 5);
    assert.equal(page.pagination.limit, 5);
    assert.equal(page.pagination.offset, 0);
    assert.equal(page.pagination.has_more, summary.total > 5);

    const page2Res = await fetch(`${base}/signals?limit=5&offset=5&sort=date`);
    assert.equal(page2Res.status, 200);
    const page2 = (await page2Res.json()) as { signals: Array<{ id: string }> };
    const ids1 = new Set(page.signals.map((s) => s.id));
    assert.ok(page2.signals.every((s) => !ids1.has(s.id)));

    const originRes = await fetch(`${base}/signals?data_origin=illustrative_seed&limit=50`);
    assert.equal(originRes.status, 200);
    const originJson = (await originRes.json()) as {
      signals: Array<{ data_origin?: string }>;
    };
    assert.ok(originJson.signals.length > 0);
    assert.ok(originJson.signals.every((s) => s.data_origin === "illustrative_seed"));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
