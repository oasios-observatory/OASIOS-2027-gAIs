import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { canonicalJson } from "../../src/utils/packageEncoding.ts";
import {
  analyzeDvlTrends,
  recomputeTrendReportSha256,
  SIGNAL_ACTIVITY_WARNING,
} from "../dvlTrends.ts";
import type { SignalRecord } from "../types.ts";
import type { WeeklySnapshotV1 } from "../weeklySnapshot.ts";

function makeSignal(id: string, isoWeekDate: string, sourceDomain: string): SignalRecord {
  const hash = crypto.createHash("sha256").update(`${id}|${isoWeekDate}|${sourceDomain}`).digest("hex");
  return {
    id,
    title: `Signal ${id} from ${sourceDomain}`,
    description: `Observation recorded for ${sourceDomain} on ${isoWeekDate}.`,
    content: `Detailed signal activity text from ${sourceDomain} on ${isoWeekDate}.`,
    source_name: sourceDomain,
    source_url: `https://${sourceDomain}/posts/${id}`,
    publication_date: `${isoWeekDate}T12:00:00.000Z`,
    collection_date: `${isoWeekDate}T13:00:00.000Z`,
    created_at: `${isoWeekDate}T13:00:00.000Z`,
    classification: "safety",
    classifications: ["safety"],
    confidence_score: 0.75,
    relevance_score: 0.7,
    content_hash: hash,
    signal_type: "research_paper",
    data_origin: "verified_external",
    domain_scores: { safety: 0.75 },
    corroborating_sources: [],
    canonical_identifiers: [],
    classification_revisions: [],
    original_classification: "safety",
    original_relevance_score: 0.7,
    reprocess_revision: 0,
    metadata: { feed_id: sourceDomain },
  } as unknown as SignalRecord;
}

function makeWeekSnapshot(options: {
  weekNumber: number;
  count: number;
  completeness?: "complete" | "incomplete";
  panelVersion?: string;
  classifierVersion?: string;
  dedupVersion?: string;
  sourceCounts?: Record<string, number>;
}): { snapshot: WeeklySnapshotV1; signals: SignalRecord[] } {
  const wStr = String(options.weekNumber).padStart(2, "0");
  const isoWeek = `2026-W${wStr}`;
  // Construct monotonic Monday dates starting 2026-01-05 (W02) for simple fixture timestamps.
  const baseMs = Date.UTC(2026, 0, 5) + (options.weekNumber - 2) * 7 * 86_400_000;
  const startDate = new Date(baseMs).toISOString();
  const endDate = new Date(baseMs + 7 * 86_400_000 - 1).toISOString();
  const cutoffAt = new Date(baseMs + 8 * 86_400_000).toISOString();
  const dayStr = new Date(baseMs + 86_400_000).toISOString().slice(0, 10);

  const signals: SignalRecord[] = [];
  const dist = options.sourceCounts ?? { "alpha.org": options.count };
  let idx = 0;
  for (const [domain, cnt] of Object.entries(dist)) {
    for (let i = 0; i < cnt; i += 1) {
      signals.push(makeSignal(`sig-w${wStr}-${idx}`, dayStr, domain));
      idx += 1;
    }
  }

  const body = {
    schema_version: "dvl-weekly-snapshot-v1" as const,
    iso_week: isoWeek,
    week_start: startDate,
    week_end: endDate,
    cutoff_at: cutoffAt,
    frozen_at: cutoffAt,
    panel_version: options.panelVersion ?? "dvl-panel-v1",
    panel_sha256: "a".repeat(64),
    classifier_version: options.classifierVersion ?? "rule-multilabel-v2.1",
    dedup_version: options.dedupVersion ?? "dvl-dedup-v1",
    rules_version: "dvl-week-rules-v1",
    completeness: options.completeness ?? "complete",
    core_sources_total: 2,
    core_sources_succeeded: options.completeness === "incomplete" ? 1 : 2,
    core_success_ratio: options.completeness === "incomplete" ? 0.5 : 1,
    missing_sources: options.completeness === "incomplete" ? ["beta.org"] : [],
    raw_eligible_signal_count: signals.length,
    eligible_event_count: signals.length,
    dedup_ratio: signals.length > 0 ? 1 : null,
    excluded_seed_or_generated_count: 0,
    late_arrivals_count: 0,
    by_category: { safety: signals.length },
    by_source_status: { ok: 2, error: 0, skipped: 0 },
    included_signal_ids: signals.map((s) => s.id).sort(),
    clusters: signals.map((s) => ({
      event_cluster_id: `evt-${s.id}`,
      representative_signal_id: s.id,
      canonical_url: s.source_url,
      member_signal_ids: [s.id],
      independent_root_domains: [s.source_name],
      independent_source_count: 1,
      excluded_digest_member_ids: [],
      earliest_publication_date: s.publication_date,
    })),
  };
  const sha = crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
  return { snapshot: { ...body, snapshot_sha256: sha }, signals };
}

describe("DVL Milestone D4 — Trend Measurements", () => {
  it("excludes a prior weekly rules era from trend estimates", () => {
    const weeks = Array.from({ length: 12 }, (_, i) => makeWeekSnapshot({ weekNumber: i + 2, count: 5 }));
    weeks[11].snapshot.rules_version = "dvl-week-rules-v2";
    const report = analyzeDvlTrends({ snapshots: weeks.map((week) => week.snapshot), signals: weeks.flatMap((week) => week.signals) });
    assert.equal(report.status, "insufficient_data");
    assert.equal(report.comparable_weeks, 1);
    assert.equal(report.excluded_incomparable_weeks.length, 11);
    assert.ok(report.excluded_incomparable_weeks.every((week) => week.reason === "rules_version_mismatch"));
    assert.equal(report.reference_versions.rules_version, "dvl-week-rules-v2");
    assert.equal(report.trend_sha256, recomputeTrendReportSha256(report));
  });
  it("returns insufficient_data when fewer than 12 comparable weeks exist", () => {
    const weeks = Array.from({ length: 11 }, (_, i) =>
      makeWeekSnapshot({ weekNumber: i + 2, count: 5 + i })
    );
    const report = analyzeDvlTrends({
      snapshots: weeks.map((w) => w.snapshot),
      signals: weeks.flatMap((w) => w.signals),
    });
    assert.equal(report.status, "insufficient_data");
    assert.equal(report.reason, "fewer_than_12_comparable_weeks");
    assert.equal(report.level, null);
    assert.equal(report.change, null);
    assert.equal(report.velocity, null);
    assert.equal(report.measurement_kind, "signal_activity");
    assert.equal(report.interpretation_warning, SIGNAL_ACTIVITY_WARNING);

    assert.throws(
      () =>
        analyzeDvlTrends({
          snapshots: weeks.map((w) => w.snapshot),
          signals: weeks.flatMap((w) => w.signals),
          metric: "unsupported_metric",
        }),
      /Unsupported D4 metric/
    );
  });

  it("excludes incomparable panel_version snapshots and drops below 12-week gate", () => {
    const weeks = Array.from({ length: 12 }, (_, i) =>
      makeWeekSnapshot({
        weekNumber: i + 2,
        count: 4 + i,
        panelVersion: i < 2 ? "dvl-panel-v0" : "dvl-panel-v1",
      })
    );
    const report = analyzeDvlTrends({
      snapshots: weeks.map((w) => w.snapshot),
      signals: weeks.flatMap((w) => w.signals),
    });
    assert.equal(report.status, "insufficient_data");
    assert.equal(report.comparable_weeks, 10);
    assert.equal(report.excluded_incomparable_weeks.length, 2);
  });

  it("excludes incomplete weeks before counting the 12-week threshold", () => {
    const weeks = Array.from({ length: 13 }, (_, i) =>
      makeWeekSnapshot({
        weekNumber: i + 2,
        count: 6,
        completeness: i === 3 || i === 7 ? "incomplete" : "complete",
      })
    );
    const report = analyzeDvlTrends({
      snapshots: weeks.map((w) => w.snapshot),
      signals: weeks.flatMap((w) => w.signals),
    });
    assert.equal(report.status, "insufficient_data");
    assert.equal(report.comparable_weeks, 11);
    assert.equal(report.excluded_incomplete_weeks.length, 2);
  });

  it("labels completed reports as signal_activity with non-progress warning", () => {
    const weeks = Array.from({ length: 12 }, (_, i) =>
      makeWeekSnapshot({ weekNumber: i + 2, count: 4 + i })
    );
    const report = analyzeDvlTrends({
      snapshots: weeks.map((w) => w.snapshot),
      signals: weeks.flatMap((w) => w.signals),
    });
    assert.equal(report.status, "ok");
    assert.equal(report.measurement_kind, "signal_activity");
    assert.equal(report.interpretation_warning, SIGNAL_ACTIVITY_WARNING);
    assert.ok(report.level !== null && report.change !== null && report.velocity !== null);
    assert.equal(report.velocity.direction, "rising");
  });

  it("flags single_source_sensitive when one source drives the trend direction", () => {
    const weeks = Array.from({ length: 12 }, (_, i) =>
      makeWeekSnapshot({
        weekNumber: i + 2,
        count: 0,
        sourceCounts: {
          "steady-a.org": 2,
          "steady-b.org": 2,
          "spike.org": i >= 8 ? 10 : 0,
        },
      })
    );
    const report = analyzeDvlTrends({
      snapshots: weeks.map((w) => w.snapshot),
      signals: weeks.flatMap((w) => w.signals),
    });
    assert.equal(report.status, "ok");
    assert.ok(report.sensitivity !== null);
    assert.equal(report.sensitivity.single_source_sensitive, true);
    assert.ok(report.sensitivity.sensitive_sources.includes("spike.org"));
  });

  it("gates acceleration and changepoints at 16+ weeks with includeAdvanced", () => {
    const weeks12 = Array.from({ length: 12 }, (_, i) =>
      makeWeekSnapshot({ weekNumber: i + 2, count: 5 + i })
    );
    const r12 = analyzeDvlTrends({
      snapshots: weeks12.map((w) => w.snapshot),
      signals: weeks12.flatMap((w) => w.signals),
      includeAdvanced: true,
    });
    assert.equal(r12.acceleration.status, "insufficient_data");
    assert.equal(r12.changepoints.status, "insufficient_data");

    const weeks16 = Array.from({ length: 16 }, (_, i) =>
      makeWeekSnapshot({ weekNumber: i + 2, count: i < 8 ? 2 : 2 + (i - 7) * 2 })
    );
    const r16 = analyzeDvlTrends({
      snapshots: weeks16.map((w) => w.snapshot),
      signals: weeks16.flatMap((w) => w.signals),
      includeAdvanced: true,
    });
    assert.equal(r16.acceleration.status, "ok");
    assert.ok((r16.acceleration.acceleration_delta ?? 0) > 0);
    assert.equal(r16.changepoints.status, "ok");
  });

  it("reproduces identical trend_sha256 and traces observation IDs to snapshots", () => {
    const weeks = Array.from({ length: 12 }, (_, i) =>
      makeWeekSnapshot({ weekNumber: i + 2, count: 3 + (i % 4) })
    );
    const snapshots = weeks.map((w) => w.snapshot);
    const signals = weeks.flatMap((w) => w.signals);

    const a = analyzeDvlTrends({ snapshots, signals });
    const b = analyzeDvlTrends({ snapshots, signals });
    assert.equal(a.trend_sha256, b.trend_sha256);
    assert.equal(recomputeTrendReportSha256(a), a.trend_sha256);

    const allIncluded = new Set(snapshots.flatMap((s) => s.included_signal_ids));
    for (const id of a.observation_signal_ids) {
      assert.ok(allIncluded.has(id));
    }
  });
});
