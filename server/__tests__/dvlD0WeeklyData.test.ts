import { createSourceAttempt } from "../sourceAttempts.ts";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import {
  loadSourcePanel,
  validateSourcePanel,
  type SourcePanelV1,
} from "../sourcePanel.ts";
import {
  persistScheduledSyncToStore,
  runScheduledCollection,
} from "../scheduledCollector.ts";
import {
  canonicalizeUrl,
  clusterEvents,
  DEDUP_VERSION,
} from "../eventDeduplicator.ts";
import {
  appendLateArrivals,
  freezeWeeklySnapshot,
  getIsoUtcWeekBounds,
  recomputeWeeklySnapshotSha256,
  RULES_VERSION,
} from "../weeklySnapshot.ts";
import { buildWeeklyCoverageReport } from "../../scripts/report-weekly-coverage.ts";
import type { FeedSourceRecord } from "../feedConnectors.ts";
import type { SignalRecord } from "../types.ts";

function makeSignal(overrides: Partial<SignalRecord> = {}): SignalRecord {
  const id = overrides.id ?? "sig-" + crypto.randomBytes(3).toString("hex");
  return {
    id,
    title: overrides.title ?? "Frontier lab publishes safety audit results",
    description: overrides.description ?? null,
    source_name: overrides.source_name ?? "openai_news",
    source_url: overrides.source_url ?? `https://openai.com/news/${id}`,
    publication_date: overrides.publication_date ?? "2026-12-16T10:00:00.000Z",
    collection_date: overrides.collection_date ?? "2026-12-16T12:00:00.000Z",
    signal_type: overrides.signal_type ?? "blog",
    classification: overrides.classification ?? "alignment_and_safety",
    relevance_score: overrides.relevance_score ?? 0.85,
    confidence_score: overrides.confidence_score ?? 0.8,
    content: overrides.content ?? "Frontier safety evaluation methodology and benchmark update.",
    data_origin: overrides.data_origin ?? "verified_external",
    direction_status: overrides.direction_status ?? "human_confirmed",
    ontology_status: overrides.ontology_status ?? "mapped",
    metadata: overrides.metadata ?? { feed_id: "openai_news" },
    content_hash: overrides.content_hash ?? crypto.createHash("sha256").update(id).digest("hex"),
    created_at: overrides.created_at ?? "2026-12-16T12:00:00.000Z",
    ...overrides,
  };
}

function makeFeed(id: string, overrides: Partial<FeedSourceRecord> = {}): FeedSourceRecord {
  return {
    id,
    name: overrides.name ?? id,
    category: overrides.category ?? "Research Labs",
    kind: overrides.kind ?? "rss_atom",
    url: overrides.url ?? `https://example.org/${id}/feed.xml`,
    description: overrides.description ?? id,
    enabled: overrides.enabled ?? true,
    builtin: overrides.builtin ?? true,
    last_synced_at: overrides.last_synced_at ?? null,
    last_status: overrides.last_status ?? "idle",
    last_error: overrides.last_error ?? null,
    last_fetched_count: overrides.last_fetched_count ?? 0,
    last_ingested_count: overrides.last_ingested_count ?? 0,
    last_duplicate_count: overrides.last_duplicate_count ?? 0,
  };
}

describe("Sprint 2 — DVL Milestone D0 (Stable Weekly Data)", () => {
  it("D0-01/D0-06.1: validates source_panel_v1, rejects unknown/duplicate/missing-domain IDs, and flags the 3 digest/aggregator feeds", () => {
    const seed = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "data/seed/oasios_store.json"), "utf8")
    ) as { feeds: FeedSourceRecord[] };
    const knownIds = new Set(seed.feeds.map((f) => f.id));

    const loaded = loadSourcePanel();
    assert.equal(loaded.panel.panel_version, "dvl-panel-v1");
    assert.equal(loaded.panel.sources.length, 17);
    assert.match(loaded.panel_sha256, /^[a-f0-9]{64}$/);

    const digestIds = loaded.panel.sources
      .filter((s) => s.is_digest_or_aggregator)
      .map((s) => s.feed_id)
      .sort();
    assert.deepEqual(digestIds, ["hn_ai_signals", "huggingface_papers", "import_ai"]);

    const checkValid = validateSourcePanel(loaded.panel, knownIds);
    assert.equal(checkValid.ok, true, checkValid.errors.join("; "));

    const unknownFeedPanel: SourcePanelV1 = {
      ...loaded.panel,
      sources: [
        ...loaded.panel.sources,
        {
          feed_id: "mystery_unknown_feed",
          tier: "supplemental",
          root_domain: "mystery.example",
          is_digest_or_aggregator: false,
        },
      ],
    };
    assert.equal(validateSourcePanel(unknownFeedPanel, knownIds).ok, false);

    const dupPanel: SourcePanelV1 = {
      ...loaded.panel,
      sources: [...loaded.panel.sources, loaded.panel.sources[0]],
    };
    assert.equal(validateSourcePanel(dupPanel, knownIds).ok, false);

    const missingDomainPanel: SourcePanelV1 = {
      ...loaded.panel,
      sources: loaded.panel.sources.map((s, idx) =>
        idx === 0 ? { ...s, root_domain: "" } : s
      ),
    };
    assert.equal(validateSourcePanel(missingDomainPanel, knownIds).ok, false);
  });

  it("D0-02: hashes digests with canonicalJson, records source statuses, and persists idempotently to an isolated /tmp store", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-d0-02-"));
    try {
      const storePath = path.join(tmpDir, "store.json");
      const initialStore = {
        feeds: [makeFeed("openai_news"), makeFeed("deepmind_blog")],
        signals: [] as SignalRecord[],
      };
      fs.writeFileSync(storePath, JSON.stringify(initialStore, null, 2));

      const sig = makeSignal({
        id: "sig-persist-1",
        content_hash: "hash-persist-1",
        metadata: { feed_id: "openai_news" },
      });
      const now = new Date("2026-12-16T14:00:00.000Z");
      const loaded = loadSourcePanel();

      const run1 = await runScheduledCollection({
        feeds: initialStore.feeds,
        existingContentHashes: new Set(),
        now,
        outputDir: path.join(tmpDir, "digests"),
        panel: loaded.panel,
        panelSha256: loaded.panel_sha256,
        syncFn: async () => ({
          results: [
            { feed_id: "openai_news", name: "openai_news", status: "ok", fetched: 1, error: null },
            {
              feed_id: "deepmind_blog",
              name: "deepmind_blog",
              status: "error",
              fetched: 0,
              error: "HTTP 504 timeout",
            },
          ],
          fetched_signals: [sig],
          updated_feeds: [
            makeFeed("openai_news", { last_synced_at: now.toISOString(), last_status: "ok" }),
            makeFeed("deepmind_blog", {
              last_synced_at: null,
              last_status: "error",
              last_error: "HTTP 504 timeout",
            }),
          ],
        }),
      });

      const { digest_sha256, ...body } = run1.digest;
      const expectedSha = crypto
        .createHash("sha256")
        .update(canonicalJson(body))
        .digest("hex");
      assert.equal(digest_sha256, expectedSha);
      assert.equal(run1.digest.panel_version, "dvl-panel-v1");
      assert.equal(run1.digest.panel_sha256, loaded.panel_sha256);
      assert.equal(run1.digest.source_statuses?.length, 2);
      assert.equal(
        run1.digest.source_statuses?.find((s) => s.feed_id === "deepmind_blog")?.status,
        "error"
      );

      const p1 = persistScheduledSyncToStore(storePath, run1.new_signals, run1.updated_feeds);
      assert.equal(p1.signals_added, 1);
      const after1 = fs.readFileSync(storePath, "utf8");
      const sha1 = crypto.createHash("sha256").update(after1).digest("hex");

      const parsedAfter1 = JSON.parse(after1) as typeof initialStore;
      assert.equal(parsedAfter1.signals.length, 1);
      assert.equal(
        parsedAfter1.feeds.find((f) => f.id === "openai_news")?.last_synced_at,
        now.toISOString()
      );

      // Re-run with identical fetched signal: 0 new signals, store hash unchanged
      const run2 = await runScheduledCollection({
        feeds: parsedAfter1.feeds,
        existingContentHashes: new Set(parsedAfter1.signals.map((s) => s.content_hash)),
        now,
        panel: loaded.panel,
        panelSha256: loaded.panel_sha256,
        syncFn: async () => ({
          results: [
            { feed_id: "openai_news", name: "openai_news", status: "ok", fetched: 1, error: null },
            {
              feed_id: "deepmind_blog",
              name: "deepmind_blog",
              status: "error",
              fetched: 0,
              error: "HTTP 504 timeout",
            },
          ],
          fetched_signals: [sig],
          updated_feeds: parsedAfter1.feeds,
        }),
      });
      assert.equal(run2.new_signals.length, 0);
      assert.equal(run2.digest.totals.duplicates_dropped_vs_existing, 1);
      const p2 = persistScheduledSyncToStore(storePath, run2.new_signals, run2.updated_feeds);
      assert.equal(p2.signals_added, 0);
      const sha2 = crypto.createHash("sha256").update(fs.readFileSync(storePath, "utf8")).digest("hex");
      assert.equal(sha2, sha1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("D0-03/D0-06.4: clusters cross-source rewritten reports into one event_cluster_id and counts distinct non-digest root domains", () => {
    const loaded = loadSourcePanel();
    assert.equal(
      canonicalizeUrl("https://www.openai.com/news/model-audit/?utm_source=hn&ref=123#top"),
      "https://openai.com/news/model-audit"
    );

    const a = makeSignal({
      id: "ev-a",
      title: "OpenAI and DeepMind sign joint frontier safety evaluation charter",
      source_url: "https://www.openai.com/news/joint-safety-charter?utm_source=rss",
      publication_date: "2026-12-16T08:00:00.000Z",
      metadata: { feed_id: "openai_news" },
      content_hash: "h-a",
    });
    const b = makeSignal({
      id: "ev-b",
      title: "Joint frontier safety evaluation charter signed by OpenAI and DeepMind",
      source_url: "https://deepmind.google/blog/safety-charter-2026/",
      publication_date: "2026-12-17T06:00:00.000Z",
      metadata: { feed_id: "deepmind_blog" },
      content_hash: "h-b",
    });
    const digestCopy = makeSignal({
      id: "ev-digest",
      title: "OpenAI and DeepMind sign joint frontier safety evaluation charter",
      source_url: "https://importai.substack.com/p/joint-charter",
      publication_date: "2026-12-17T10:00:00.000Z",
      metadata: { feed_id: "import_ai" },
      content_hash: "h-d",
    });

    const crossClustered = clusterEvents([a, b, digestCopy], loaded.panel);
    assert.equal(crossClustered.dedup_version, DEDUP_VERSION);
    assert.equal(crossClustered.deduplicated_event_count, 1);
    const cluster = crossClustered.clusters[0];
    assert.equal(cluster.member_signal_ids.length, 3);
    // import_ai is excluded from independent_source_count (is_digest_or_aggregator: true)
    assert.equal(cluster.independent_source_count, 2);
    assert.deepEqual(cluster.independent_root_domains.sort(), ["deepmind.google", "openai.com"]);

    // Same root domain syndicated twice -> independent_source_count: 1
    const sameDomain1 = makeSignal({
      id: "sd-1",
      title: "New frontier accelerator cooling architecture benchmark published",
      source_url: "https://openai.com/news/cooling-bench?utm_medium=email",
      publication_date: "2026-12-16T08:00:00.000Z",
      metadata: { feed_id: "openai_news" },
      content_hash: "h-sd1",
    });
    const sameDomain2 = makeSignal({
      id: "sd-2",
      title: "New frontier accelerator cooling architecture benchmark published",
      source_url: "https://www.openai.com/news/cooling-bench/",
      publication_date: "2026-12-16T18:00:00.000Z",
      metadata: { feed_id: "openai_news" },
      content_hash: "h-sd2",
    });
    const sameClustered = clusterEvents([sameDomain1, sameDomain2], loaded.panel);
    assert.equal(sameClustered.deduplicated_event_count, 1);
    assert.equal(sameClustered.clusters[0].independent_source_count, 1);
  });

  it("D0-04/D0-06.2/3/5/6/7: enforces cutoff, excludes seed/generated rows, flags incomplete core failures, reproduces snapshot SHA-256, and keeps late arrivals immutable", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-d0-04-"));
    try {
      const loaded = loadSourcePanel();
      const bounds = getIsoUtcWeekBounds("2026-W51");
      // ISO week 2026-W51: Mon 2026-12-14 00:00:00.000Z -> Sun 2026-12-20 23:59:59.999Z
      // Freeze cutoff: Tue 2026-12-22 00:00:00.000Z
      assert.equal(bounds.week_start, "2026-12-14T00:00:00.000Z");
      assert.equal(bounds.week_end, "2026-12-20T23:59:59.999Z");
      assert.equal(bounds.cutoff_at, "2026-12-22T00:00:00.000Z");

      const coreSources = loaded.panel.sources.filter((s) => s.tier === "core");
      const allCoreOk = coreSources.map((s) => createSourceAttempt({
        feed_id: s.feed_id,
        status: "ok" as const,
        run_id: "test-run", fetched: 0, panel_sha256: loaded.panel_sha256,
        started_at: "2026-12-20T11:55:00Z", completed_at: "2026-12-20T12:00:00Z",
        recorded_at: "2026-12-20T12:00:00.000Z",
      }));

      const onTime = makeSignal({
        id: "sig-ontime",
        title: "Frontier alignment evaluation standard updated",
        publication_date: "2026-12-16T09:00:00.000Z",
        collection_date: "2026-12-16T11:00:00.000Z",
        data_origin: "verified_external",
        metadata: { feed_id: "openai_news" },
      });
      const futureCollected = makeSignal({
        id: "sig-late",
        title: "Late safety report published in W51 but collected after cutoff",
        publication_date: "2026-12-18T09:00:00.000Z",
        collection_date: "2026-12-22T00:00:01.000Z",
        data_origin: "verified_external",
        metadata: { feed_id: "deepmind_blog" },
      });
      const seedRow = makeSignal({
        id: "sig-seed",
        title: "Illustrative seed placeholder signal",
        publication_date: "2026-12-16T10:00:00.000Z",
        collection_date: "2026-12-16T10:00:00.000Z",
        data_origin: "illustrative_seed",
        metadata: { feed_id: "openai_news" },
      });
      const generatedRow = makeSignal({
        id: "sig-oasios-gen",
        title: "OASIOS generated synthetic scenario output",
        publication_date: "2026-12-16T10:00:00.000Z",
        collection_date: "2026-12-16T10:00:00.000Z",
        data_origin: "verified_external",
        metadata: { feed_id: "openai_news", oasios_generated: true },
      });

      const snap = freezeWeeklySnapshot({
        isoWeek: "2026-W51",
        signals: [onTime, futureCollected, seedRow, generatedRow],
        sourceAttempts: allCoreOk,
        panel: loaded.panel,
        panelSha256: loaded.panel_sha256,
        frozenAt: "2026-12-22T00:00:00.000Z",
      });

      assert.equal(snap.rules_version, RULES_VERSION);
      assert.equal(snap.completeness, "complete");
      assert.equal(snap.eligible_event_count, 1);
      assert.equal(snap.excluded_seed_or_generated_count, 2);
      assert.equal(snap.late_arrivals_count, 1);
      assert.deepEqual(snap.included_signal_ids, ["sig-ontime"]);
      assert.equal(recomputeWeeklySnapshotSha256(snap), snap.snapshot_sha256);

      // Persist snapshot and append a later arrival -> frozen snapshot file stays byte-for-byte identical
      const snapPath = path.join(tmpDir, "weekly-2026-W51.json");
      const lateLogPath = path.join(tmpDir, "late-arrivals-2026-W51.json");
      fs.writeFileSync(snapPath, JSON.stringify(snap, null, 2) + "\n", "utf8");
      const beforeBytes = fs.readFileSync(snapPath, "utf8");
      appendLateArrivals(lateLogPath, "2026-W51", [futureCollected], "2026-12-22T00:00:00.000Z");
      const afterBytes = fs.readFileSync(snapPath, "utf8");
      assert.equal(afterBytes, beforeBytes);

      // Inject a single core-source failure on every attempt -> flips completeness to "incomplete"
      const oneCoreFailed = allCoreOk.map((a, idx) =>
        idx === 0 ? createSourceAttempt({ ...a, status: "error" }) : a
      );
      const incompleteSnap = freezeWeeklySnapshot({
        isoWeek: "2026-W51",
        signals: [onTime],
        sourceAttempts: oneCoreFailed,
        panel: loaded.panel,
        panelSha256: loaded.panel_sha256,
        frozenAt: "2026-12-22T00:00:00.000Z",
      });
      assert.equal(incompleteSnap.completeness, "incomplete");
      assert.deepEqual(incompleteSnap.missing_sources, [coreSources[0].feed_id]);

      // Coverage CLI report surfaces null (not 0) for incomplete week metrics
      const coverage = buildWeeklyCoverageReport([snap, incompleteSnap]);
      assert.equal(coverage.length, 2);
      assert.equal(coverage[0].eligible_events, 1);
      assert.equal(coverage[1].completeness, "incomplete");
      assert.equal(coverage[1].eligible_events, null);
      assert.equal(coverage[1].dedup_ratio, null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Sprint 2 P1/P2 hardening: deduplicates Cyrillic titles, filters late sourceAttempts by cutoff_at, blocks symlink seed writes, and writes timestamped backups", () => {
    const loaded = loadSourcePanel();

    // 1. Unicode (Cyrillic) title deduplication across distinct URLs
    const cyr1 = makeSignal({
      id: "cyr-1",
      title: "Исследовательская лаборатория опубликовала протокол безопасности моделей",
      source_url: "https://openai.com/news/protocol-ru-1",
      publication_date: "2026-12-16T08:00:00.000Z",
      metadata: { feed_id: "openai_news" },
      content_hash: "h-cyr1",
    });
    const cyr2 = makeSignal({
      id: "cyr-2",
      title: "Протокол безопасности моделей опубликовала исследовательская лаборатория",
      source_url: "https://deepmind.google/blog/protocol-ru-2",
      publication_date: "2026-12-16T14:00:00.000Z",
      metadata: { feed_id: "deepmind_blog" },
      content_hash: "h-cyr2",
    });
    const cyrClustered = clusterEvents([cyr1, cyr2], loaded.panel);
    assert.equal(cyrClustered.deduplicated_event_count, 1);
    assert.equal(cyrClustered.clusters[0].independent_source_count, 2);

    // 2. Late sourceAttempts (recorded_at > cutoff_at) do not rescue an incomplete week or inflate counts
    const coreSources = loaded.panel.sources.filter((s) => s.tier === "core");
    const attemptsWithLateOk = coreSources.map((s, idx) => createSourceAttempt({
      feed_id: s.feed_id,
      status: "ok" as const,
      run_id: "test-run", fetched: 0, panel_sha256: loaded.panel_sha256,
        started_at: "2026-12-20T11:55:00Z", completed_at: "2026-12-20T12:00:00Z",
      recorded_at: idx === 0 ? "2026-12-22T00:00:01.000Z" : "2026-12-20T12:00:00.000Z",
    }));
    const lateAttemptSnap = freezeWeeklySnapshot({
      isoWeek: "2026-W51",
      signals: [],
      sourceAttempts: attemptsWithLateOk,
      panel: loaded.panel,
      panelSha256: loaded.panel_sha256,
      frozenAt: "2026-12-22T00:00:00.000Z",
    });
    assert.equal(lateAttemptSnap.completeness, "incomplete");
    assert.deepEqual(lateAttemptSnap.missing_sources, [coreSources[0].feed_id]);
    assert.equal(lateAttemptSnap.by_source_status.ok, coreSources.length - 1);

    // 3. Symlink guard refuses indirect writes to data/seed/oasios_store.json & preserves timestamped backups
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dvl-hardening-"));
    try {
      const seedPath = path.resolve(process.cwd(), "data/seed/oasios_store.json");
      const linkPath = path.join(tmpDir, "seed-link.json");
      fs.symlinkSync(seedPath, linkPath);
      assert.throws(
        () => persistScheduledSyncToStore(linkPath, [], []),
        /Refusing to write scheduled sync output directly/
      );

      const isolatedPath = path.join(tmpDir, "isolated.json");
      fs.writeFileSync(isolatedPath, JSON.stringify({ feeds: [], signals: [] }, null, 2));
      const p1 = persistScheduledSyncToStore(isolatedPath, [cyr1], []);
      const p2 = persistScheduledSyncToStore(isolatedPath, [cyr2], []);
      assert.ok(p1.backup_path && p2.backup_path);
      assert.notEqual(p1.backup_path, p2.backup_path);
      assert.ok(fs.existsSync(p1.backup_path));
      assert.ok(fs.existsSync(p2.backup_path));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it("v2 gates panel evidence by origin, governance and observable UTC dates before clustering", () => {
  const { panel, panel_sha256 } = loadSourcePanel();
  const input = {
    isoWeek: "2026-W51", panel, panelSha256: panel_sha256, sourceAttempts: [],
    frozenAt: "2026-12-22T00:00:00.000Z",
    signals: [
      makeSignal({ id: "exact", collection_date: "2026-12-22T01:00:00+01:00" }),
      makeSignal({ id: "connector", data_origin: undefined, publication_date: "2026-12-14",
        metadata: { feed_id: "openai_news", collection_method: "feed_connector" } }),
      makeSignal({ data_origin: undefined }),
      makeSignal({ metadata: { origin: "oasios_generated" } }),
      makeSignal({ metadata: { feed_id: "unlisted" } }),
      makeSignal({ source_url: null }),
      makeSignal({ metadata: { review_status: "rejected" } }),
      makeSignal({ ontology_status: "quarantined" }),
      makeSignal({ publication_date: "2026-02-30" }),
      makeSignal({ publication_date: null }),
      makeSignal({ publication_date: "2026-12-13T23:59:59.999Z" }),
      makeSignal({ collection_date: "" }),
      makeSignal({ collection_date: "2026-12-16T11:00:00" }),
      makeSignal({ collection_date: "2026-12-16T09:00:00Z" }),
      makeSignal({ collection_date: "2026-12-22T00:00:00.001Z" }),
    ],
  };
  const snapshot = freezeWeeklySnapshot(input);
  assert.equal(snapshot.rules_version, "dvl-week-rules-v3");
  assert.deepEqual(snapshot.included_signal_ids, ["connector", "exact"]);
  assert.deepEqual(snapshot.eligibility?.counts, {
    eligible: 2, unverified_origin: 1, generated: 1, outside_panel: 1, invalid_source: 1,
    blocked_source: 1, quarantined: 1, invalid_publication: 2, outside_week: 1, invalid_collection: 2,
    collected_before_publication: 1, collected_after_cutoff: 1,
  });
  assert.equal(snapshot.late_arrivals_count, 1);
  assert.equal(recomputeWeeklySnapshotSha256(snapshot), snapshot.snapshot_sha256);
  snapshot.eligibility!.counts.eligible = 9;
  assert.notEqual(recomputeWeeklySnapshotSha256(snapshot), snapshot.snapshot_sha256);
  for (const frozenAt of ["invalid", "2026-12-21T23:59:59.999Z"]) {
    assert.throws(() => freezeWeeklySnapshot({ ...input, frozenAt }), /cutoff/);
  }
  assert.throws(() => getIsoUtcWeekBounds("2025-W53"), /does not exist/);
  assert.equal(getIsoUtcWeekBounds("2026-W53").week_start, "2026-12-28T00:00:00.000Z");
});
