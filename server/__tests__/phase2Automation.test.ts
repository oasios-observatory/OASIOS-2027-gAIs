import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { FeedSourceRecord } from "../feedConnectors.ts";
import { appendForecastEvent, listDueForecasts } from "../forecastRegistry.ts";
import { classifySignalForReview, partitionSignalsForParameters } from "../reviewQueue.ts";
import { detectStaleFeeds, runScheduledCollection } from "../scheduledCollector.ts";
import { isCueNegatedOrRejected } from "../signalNegation.ts";
import type { SignalRecord } from "../types.ts";

function makeSignal(overrides: Partial<SignalRecord> = {}): SignalRecord {
  return {
    id: overrides.id ?? "sig-1",
    title: overrides.title ?? "Frontier compute benchmark release",
    description: overrides.description ?? null,
    source_name: overrides.source_name ?? "NIST",
    source_url: overrides.source_url ?? "https://example.org/signal",
    publication_date: overrides.publication_date ?? "2026-12-01",
    collection_date: overrides.collection_date ?? "2026-12-01T00:00:00.000Z",
    signal_type: overrides.signal_type ?? "report",
    classification: overrides.classification ?? "compute_and_hardware",
    relevance_score: overrides.relevance_score ?? 0.8,
    confidence_score: overrides.confidence_score ?? 0.85,
    content: overrides.content ?? "New benchmark report published by standards body.",
    data_origin: overrides.data_origin ?? "verified_external",
    direction_status: overrides.direction_status ?? "human_confirmed",
    ontology_status: overrides.ontology_status ?? "mapped",
    metadata: overrides.metadata ?? {},
    content_hash: overrides.content_hash ?? "hash-default",
    created_at: overrides.created_at ?? "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeFeed(overrides: Partial<FeedSourceRecord> = {}): FeedSourceRecord {
  return {
    id: overrides.id ?? "feed-1",
    name: overrides.name ?? "Example Feed",
    category: overrides.category ?? "Academic & Preprints",
    kind: overrides.kind ?? "rss_atom",
    url: overrides.url ?? "https://example.org/feed.xml",
    description: overrides.description ?? "Test feed",
    enabled: overrides.enabled ?? true,
    builtin: overrides.builtin ?? false,
    last_synced_at: overrides.last_synced_at ?? null,
    last_status: overrides.last_status ?? "idle",
    last_error: overrides.last_error ?? null,
    last_fetched_count: overrides.last_fetched_count ?? 0,
    last_ingested_count: overrides.last_ingested_count ?? 0,
    last_duplicate_count: overrides.last_duplicate_count ?? 0,
  };
}

test("review queue routes low-confidence, conflicting-direction, and quarantined signals", () => {
  const clean = makeSignal({ id: "clean", confidence_score: 0.82 });
  assert.equal(classifySignalForReview(clean), null);

  const lowConf = makeSignal({ id: "low", confidence_score: 0.41 });
  const lowItem = classifySignalForReview(lowConf);
  assert.ok(lowItem);
  assert.deepEqual(lowItem.reasons, ["low_confidence"]);

  const conflicting = makeSignal({
    id: "conflict",
    confidence_score: 0.78,
    direction_profile: {
      overall_polarity: "neutral",
      rationale: "Mixed evidence in governance regime",
      extracted_at_version: "rule-multilabel-v2.1",
      dimensions: {
        "governance_regime.enforcement_capacity": {
          dimension: "enforcement_capacity",
          section: "governance_regime",
          direction: "positive",
          strength: 0.6,
          rationale: "New licensing authority created",
          matched_cues: ["licensing"],
        },
        "governance_regime.international_coordination": {
          dimension: "international_coordination",
          section: "governance_regime",
          direction: "negative",
          strength: 0.55,
          rationale: "Talks broke down between major blocs",
          matched_cues: ["fragmented"],
        },
      },
    },
  });
  const conflictItem = classifySignalForReview(conflicting);
  assert.ok(conflictItem);
  assert.ok(conflictItem.reasons.includes("conflicting_direction"));

  const quarantined = makeSignal({ id: "quar", ontology_status: "quarantined" });
  const quarItem = classifySignalForReview(quarantined);
  assert.ok(quarItem);
  assert.ok(quarItem.reasons.includes("quarantined_or_rejected"));

  const strictUnverified = makeSignal({
    id: "unver",
    source_name: "Hacker News",
    direction_status: "auto_unverified",
    metadata: { source_review_status: "crowd_submitted_unverified" },
  });
  const strictItem = classifySignalForReview(strictUnverified, {
    requireVerifiedSource: true,
    requireApprovedDirection: true,
  });
  assert.ok(strictItem);
  assert.ok(strictItem.reasons.includes("unverified_source"));
  assert.ok(strictItem.reasons.includes("unverified_direction"));

  const partitioned = partitionSignalsForParameters([clean, lowConf, conflicting, quarantined]);
  assert.equal(partitioned.eligible.length, 1);
  assert.equal(partitioned.eligible[0].id, "clean");
  assert.equal(partitioned.queued_for_review.length, 3);
  assert.equal(partitioned.summary.queued_count, 3);
  assert.equal(partitioned.summary.by_reason.low_confidence, 1);
  assert.equal(partitioned.summary.by_reason.conflicting_direction, 1);
  assert.equal(partitioned.summary.by_reason.quarantined_or_rejected, 1);
});

test("scheduled collector deduplicates, reports failed sources and stale feeds, and writes traceable digest", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-sched-"));
  try {
    const now = new Date("2026-12-28T12:00:00.000Z");
    const staleAlerts = detectStaleFeeds(
      [
        makeFeed({ id: "never", name: "Never Synced", last_synced_at: null }),
        makeFeed({
          id: "old",
          name: "Old Feed",
          last_synced_at: "2026-12-25T00:00:00.000Z",
        }),
        makeFeed({
          id: "fresh",
          name: "Fresh Feed",
          last_synced_at: "2026-12-28T06:00:00.000Z",
        }),
        makeFeed({ id: "disabled", name: "Disabled", enabled: false, last_synced_at: null }),
      ],
      48,
      now
    );
    assert.deepEqual(
      staleAlerts.map((a) => [a.feed_id, a.reason]),
      [
        ["never", "never_synced"],
        ["old", "exceeded_stale_threshold"],
      ]
    );

    const existingSig = makeSignal({ id: "existing", content_hash: "hash-existing" });
    const newGood = makeSignal({
      id: "new-good",
      content_hash: "hash-new-good",
      confidence_score: 0.9,
      classification: "ai_capability",
    });
    const newLowConf = makeSignal({
      id: "new-low",
      content_hash: "hash-new-low",
      confidence_score: 0.35,
      classification: "governance_and_policy",
    });

    const feeds = [
      makeFeed({ id: "ok-feed", name: "OK Feed" }),
      makeFeed({ id: "fail-feed", name: "Failing Feed" }),
    ];

    const res = await runScheduledCollection({
      feeds,
      existingContentHashes: new Set([existingSig.content_hash]),
      staleAfterHours: 48,
      now,
      outputDir: tmpDir,
      syncFn: async () => ({
        results: [
          { feed_id: "ok-feed", name: "OK Feed", status: "ok", fetched: 3, error: null },
          {
            feed_id: "fail-feed",
            name: "Failing Feed",
            status: "error",
            fetched: 0,
            error: "HTTP 503 upstream timeout",
          },
        ],
        fetched_signals: [existingSig, newGood, newLowConf],
        updated_feeds: [
          makeFeed({
            id: "ok-feed",
            name: "OK Feed",
            last_synced_at: now.toISOString(),
            last_status: "ok",
          }),
          makeFeed({
            id: "fail-feed",
            name: "Failing Feed",
            last_synced_at: "2026-12-20T00:00:00.000Z",
            last_status: "error",
            last_error: "HTTP 503 upstream timeout",
          }),
        ],
      }),
    });

    assert.equal(res.digest.totals.feeds_attempted, 2);
    assert.equal(res.digest.totals.feeds_succeeded, 1);
    assert.equal(res.digest.totals.feeds_failed, 1);
    assert.equal(res.digest.totals.duplicates_dropped_vs_existing, 1);
    assert.equal(res.digest.totals.new_signals_ingested, 2);
    assert.equal(res.digest.totals.eligible_for_parameters, 1);
    assert.equal(res.digest.totals.routed_to_review_queue, 1);
    assert.equal(res.digest.failed_sources.length, 1);
    assert.equal(res.digest.failed_sources[0].feed_id, "fail-feed");
    assert.equal(res.digest.stale_feeds.length, 1);
    assert.equal(res.digest.stale_feeds[0].feed_id, "fail-feed");
    assert.match(res.digest.digest_sha256, /^[a-f0-9]{64}$/);
    assert.ok(res.digest_path && fs.existsSync(res.digest_path));

    const persisted = JSON.parse(fs.readFileSync(res.digest_path, "utf8")) as typeof res.digest;
    assert.equal(persisted.digest_sha256, res.digest.digest_sha256);
    assert.equal(persisted.by_classification.ai_capability, 1);
    assert.equal(persisted.by_classification.governance_and_policy, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("forecast registry listDueForecasts categorizes overdue, due_today, upcoming, and excludes resolved", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-due-"));
  const ledgerPath = path.join(tmpDir, "registry.jsonl");
  try {
    const hash = "a".repeat(64);
    const makeRegister = (id: string, target_date: string, prob: number) => ({
      id,
      question: `Question ${id}`,
      domain: "governance",
      target_date,
      resolution_criteria: "Official published source.",
      forecast_prob: prob,
      evidence: {
        cutoff_at: "2026-01-01T00:00:00.000Z",
        snapshot_sha256: hash,
        source_coverage: "seed-check",
      },
      model: {
        name: "oasios-rule",
        version: "0.9.0",
        configuration_sha256: hash,
        ontology_version: "0.9.0",
      },
    });

    appendForecastEvent(
      ledgerPath,
      "register",
      makeRegister("f-overdue", "2026-12-10", 0.65),
      new Date("2026-01-10T00:00:00.000Z")
    );
    appendForecastEvent(
      ledgerPath,
      "register",
      makeRegister("f-today", "2026-12-28", 0.5),
      new Date("2026-01-11T00:00:00.000Z")
    );
    appendForecastEvent(
      ledgerPath,
      "register",
      makeRegister("f-upcoming", "2027-01-10", 0.35),
      new Date("2026-01-12T00:00:00.000Z")
    );
    appendForecastEvent(
      ledgerPath,
      "register",
      makeRegister("f-later", "2027-06-01", 0.25),
      new Date("2026-01-13T00:00:00.000Z")
    );
    appendForecastEvent(
      ledgerPath,
      "register",
      makeRegister("f-resolved", "2026-11-01", 0.8),
      new Date("2026-01-14T00:00:00.000Z")
    );
    appendForecastEvent(
      ledgerPath,
      "resolve",
      {
        id: "f-resolved",
        status: "resolved_yes",
        evidence_ref: "https://example.org/official-resolution",
        resolution_note: "Confirmed by primary record.",
      },
      new Date("2026-11-02T00:00:00.000Z")
    );

    const report = listDueForecasts(ledgerPath, "2026-12-28", 30);
    assert.equal(report.total_open, 4);
    assert.equal(report.total_resolved, 1);
    assert.deepEqual(
      report.overdue.map((f) => [f.id, f.days_from_as_of]),
      [["f-overdue", -18]]
    );
    assert.deepEqual(
      report.due_today.map((f) => [f.id, f.days_from_as_of]),
      [["f-today", 0]]
    );
    assert.deepEqual(
      report.upcoming.map((f) => [f.id, f.days_from_as_of]),
      [["f-upcoming", 13]]
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extracted signalNegation helper suppresses negated and rejected cues", () => {
  const negated = "Regulators report no evidence of deceptive alignment in the audit.";
  const startNeg = negated.indexOf("deceptive alignment");
  assert.equal(isCueNegatedOrRejected(negated, startNeg, startNeg + "deceptive alignment".length), true);

  const rejected = "The international compute cap treaty was rejected by negotiators.";
  const startRej = rejected.indexOf("compute cap treaty");
  assert.equal(isCueNegatedOrRejected(rejected, startRej, startRej + "compute cap treaty".length), true);

  const affirmed = "Audit confirmed deceptive alignment during evaluation.";
  const startAff = affirmed.indexOf("deceptive alignment");
  assert.equal(isCueNegatedOrRejected(affirmed, startAff, startAff + "deceptive alignment".length), false);
});

test("GitHub Actions CI workflow covers install, lint, test, build, replay, benchmark, and rules tests", () => {
  const ciPath = path.resolve(".github/workflows/ci.yml");
  const content = fs.readFileSync(ciPath, "utf8");
  for (const required of [
    "npm ci",
    "npm run lint",
    "npm test",
    "npm run build",
    "npm run robustness -- --verify server/__tests__/fixtures/robustness-v1.0.0-rc.1-node24.12.0.json",
    "npm install -g firebase-tools@15.40.0",
    "npm run robustness -- --verify reports/robustness-v1.0.0-rc.1.json",
    "npm run evaluate -- verify config/benchmarks/discovery-challenge-v1.json reports/synthetic-development-v0.9.0.json",
    "npm run test:rules",
  ]) {
    assert.ok(content.includes(required), `CI workflow missing required step: ${required}`);
  }
});
