import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withSourceGovernanceOverrides } from "../feedConnectors.ts";
import {
  buildSignalTimeSeries,
  computeEmpiricalCrossCorrelation,
  detectSignalChangepoints,
} from "../timeSeriesEngine.ts";
import type { QuantitativeObservation, SignalRecord } from "../types.ts";

function makeSignal(overrides: Partial<SignalRecord> & { id: string; date: string }): SignalRecord {
  return {
    id: overrides.id,
    title: overrides.title ?? `Signal ${overrides.id}`,
    description: overrides.description ?? null,
    source_name: overrides.source_name ?? "arxiv",
    source_url: overrides.source_url ?? "https://example.org/signal",
    publication_date: overrides.date,
    collection_date: overrides.date,
    signal_type: overrides.signal_type ?? "article",
    classification: overrides.classification ?? "ai_capability",
    relevance_score: overrides.relevance_score ?? 0.75,
    confidence_score: overrides.confidence_score ?? 0.8,
    content: overrides.content ?? "Synthetic research signal content.",
    event_cluster_id: overrides.event_cluster_id,
    metadata: overrides.metadata ?? {},
    content_hash: overrides.content_hash ?? `hash-${overrides.id}`,
    created_at: `${overrides.date}T00:00:00.000Z`,
  };
}

function makeObservation(
  overrides: Partial<QuantitativeObservation> & {
    id: string;
    observed_date: string;
    value: number;
  }
): QuantitativeObservation {
  return {
    id: overrides.id,
    indicator_id: overrides.indicator_id ?? "compute_index",
    observed_date: overrides.observed_date,
    value: overrides.value,
    unit: overrides.unit ?? "index",
    source_name: overrides.source_name ?? "external_eval_registry",
    source_url: overrides.source_url ?? "https://example.org/obs",
    note: overrides.note ?? null,
    data_origin: overrides.data_origin ?? "verified_external",
    created_at: `${overrides.observed_date}T00:00:00.000Z`,
  };
}

describe("timeSeriesEngine", () => {
  it("deduplicates event clusters and filters residual classification when requested", () => {
    const signals: SignalRecord[] = [
      makeSignal({
        id: "s1",
        date: "2026-01-05",
        event_cluster_id: "cluster_alpha",
        relevance_score: 0.62,
        classification: "ai_capability",
      }),
      makeSignal({
        id: "s2",
        date: "2026-01-06",
        event_cluster_id: "cluster_alpha",
        relevance_score: 0.91,
        classification: "ai_capability",
      }),
      makeSignal({
        id: "s3",
        date: "2026-01-06",
        classification: "general_weak_signal",
        relevance_score: 0.4,
      }),
    ];

    const withResidual = buildSignalTimeSeries({
      signals,
      bucket: "week",
      windowDays: 14,
      includeResidual: true,
    });
    assert.equal(withResidual.summary.total_raw_signals, 3);
    assert.equal(withResidual.summary.total_deduplicated_signals, 2);
    assert.equal(withResidual.summary.total_duplicates_excluded, 1);
    assert.equal(withResidual.series[0].count, 2);

    const noResidual = buildSignalTimeSeries({
      signals,
      bucket: "week",
      windowDays: 14,
      includeResidual: false,
    });
    assert.equal(noResidual.summary.total_deduplicated_signals, 1);
    assert.equal(noResidual.series[0].mean_relevance, 0.91);
  });

  it("computes positive linear velocity and rolling averages on a rising synthetic trend", () => {
    const signals: SignalRecord[] = [];
    // 6 consecutive Mondays: counts 1, 2, 3, 4, 5, 6
    const mondays = [
      "2026-02-02",
      "2026-02-09",
      "2026-02-16",
      "2026-02-23",
      "2026-03-02",
      "2026-03-09",
    ];
    let counter = 0;
    mondays.forEach((monday, idx) => {
      for (let i = 0; i <= idx; i += 1) {
        counter += 1;
        signals.push(
          makeSignal({
            id: `trend-${counter}`,
            date: monday,
            source_name: `src_${i}`,
            classification: "alignment_and_safety",
          })
        );
      }
    });

    const ts = buildSignalTimeSeries({
      signals,
      bucket: "week",
      windowDays: 14, // 2-week rolling window
    });

    assert.equal(ts.series.length, 6);
    assert.equal(ts.rolling_window_bins, 2);
    assert.equal(ts.summary.velocity_count.direction, "rising");
    assert.equal(ts.summary.velocity_count.slope_per_bucket, 1);
    assert.equal(ts.summary.velocity_count.r_squared, 1);
    assert.equal(ts.series[5].rolling_count, 5.5); // avg(5, 6)
  });

  it("attenuates single-feed unverified bursts via diversity adjustment and flags coverage bias", () => {
    const signals: SignalRecord[] = [
      // Week 1 baseline from established source
      makeSignal({
        id: "base-1",
        date: "2026-03-02",
        source_name: "nature",
        classification: "ai_capability",
      }),
      // Week 2: single noisy unverified_code_artifact feed drops 5 items
      ...Array.from({ length: 5 }, (_, i) =>
        makeSignal({
          id: `noisy-${i}`,
          date: "2026-03-09",
          source_name: "unreviewed_repo_feed",
          classification: "ai_capability",
        })
      ),
    ];

    const result = withSourceGovernanceOverrides(
      [
        {
          slug: "unreviewed_repo_feed",
          review_status: "unreviewed_code_artifact",
          independence_group: "unreviewed_repo_grp",
        },
        {
          slug: "nature",
          review_status: "peer_reviewed_journal",
          independence_group: "nature_grp",
        },
      ],
      () =>
        buildSignalTimeSeries({
          signals,
          bucket: "week",
          windowDays: 14,
          excludeUnverified: false,
        })
    );

    assert.equal(result.series.length, 2);
    const burstBin = result.series[1];
    assert.equal(burstBin.count, 5);
    assert.equal(burstBin.diversity_adjusted_count, 1);
    assert.equal(burstBin.code_or_crowd_share_pct, 100);
    assert.ok(burstBin.bias_flags.includes("single_source_spike"));
    assert.ok(burstBin.bias_flags.includes("unverified_source_heavy"));
    assert.ok(burstBin.bias_flags.includes("new_feed_onset"));
    assert.equal(result.feed_coverage_bias.length, 1);

    const filtered = withSourceGovernanceOverrides(
      [
        {
          slug: "unreviewed_repo_feed",
          review_status: "unreviewed_code_artifact",
          independence_group: "unreviewed_repo_grp",
        },
        {
          slug: "nature",
          review_status: "peer_reviewed_journal",
          independence_group: "nature_grp",
        },
      ],
      () =>
        buildSignalTimeSeries({
          signals,
          bucket: "week",
          windowDays: 14,
          excludeUnverified: true,
        })
    );
    assert.equal(filtered.summary.total_deduplicated_signals, 1);
  });

  it("detects a known multi-source burst changepoint with top signals and domains", () => {
    const mondays = [
      "2026-01-05",
      "2026-01-12",
      "2026-01-19",
      "2026-01-26",
      "2026-02-02",
      "2026-02-09",
      "2026-02-16",
      "2026-02-23",
    ];
    const signals: SignalRecord[] = [];
    let idx = 0;

    mondays.forEach((monday, w) => {
      const count = w === 5 ? 7 : 1; // Big burst on 2026-02-09
      for (let i = 0; i < count; i += 1) {
        idx += 1;
        signals.push(
          makeSignal({
            id: `cp-${idx}`,
            title: w === 5 && i === 0 ? "Major Breakthrough Report" : `Routine ${idx}`,
            date: monday,
            source_name: `independent_org_${i}`,
            classification: w === 5 ? "compute_and_hardware" : "ai_capability",
            relevance_score: w === 5 && i === 0 ? 0.98 : 0.65,
          })
        );
      }
    });

    const cp = detectSignalChangepoints({
      signals,
      bucket: "week",
      windowDays: 14,
      zThreshold: 2.0,
      cusumThreshold: 3.0,
    });

    assert.ok(cp.changepoints.length >= 1);
    const hit = cp.changepoints.find((c) => c.bucket === "2026-02-09");
    assert.ok(hit, "Expected changepoint at burst bucket 2026-02-09");
    assert.equal(hit.direction, "up");
    assert.equal(hit.kind, "burst");
    assert.equal(hit.count, 7);
    assert.equal(hit.top_signals[0].title, "Major Breakthrough Report");
    assert.equal(hit.top_signals[0].classification, "compute_and_hardware");
    assert.equal(hit.top_domains[0].domain, "compute_and_hardware");
  });

  it("preserves each top signal's real classification even when general_weak_signal dominates the burst bucket", () => {
    const mondays = [
      "2026-01-05",
      "2026-01-12",
      "2026-01-19",
      "2026-01-26",
      "2026-02-02",
      "2026-02-09",
    ];
    const signals: SignalRecord[] = [];
    let idx = 0;

    mondays.forEach((monday, w) => {
      if (w === 4) {
        signals.push(
          makeSignal({
            id: "anchor-compute",
            title: "Gigawatt-Scale AI Data Center Clusters Face Electrical Grid and HBM Bottlenecks",
            date: monday,
            source_name: "semi_analysis",
            classification: "compute_and_hardware",
            relevance_score: 0.94,
          })
        );
        for (let i = 0; i < 6; i += 1) {
          idx += 1;
          signals.push(
            makeSignal({
              id: `weak-${idx}`,
              title: `General Commentary ${idx}`,
              date: monday,
              source_name: `indep_feed_${i}`,
              classification: "general_weak_signal",
              relevance_score: 0.45,
            })
          );
        }
      } else {
        idx += 1;
        signals.push(
          makeSignal({
            id: `base-${idx}`,
            title: `Baseline ${idx}`,
            date: monday,
            source_name: "arxiv",
            classification: "ai_capability",
            relevance_score: 0.55,
          })
        );
      }
    });

    const cp = detectSignalChangepoints({
      signals,
      bucket: "week",
      windowDays: 14,
      zThreshold: 2.0,
      cusumThreshold: 3.0,
    });
    const hit = cp.changepoints.find((c) => c.bucket === "2026-02-02");
    assert.ok(hit, "Expected burst changepoint on 2026-02-02");
    assert.equal(hit.top_domains[0].domain, "general_weak_signal");
    assert.equal(
      hit.top_signals[0].title,
      "Gigawatt-Scale AI Data Center Clusters Face Electrical Grid and HBM Bottlenecks"
    );
    assert.equal(hit.top_signals[0].classification, "compute_and_hardware");
    for (const sig of hit.top_signals.slice(1)) {
      assert.equal(sig.classification, "general_weak_signal");
    }
  });

  it("identifies a known +14d lead lag in empirical cross-correlation", () => {
    // Signal counts across 10 consecutive weeks
    const counts = [1, 2, 4, 7, 5, 3, 2, 6, 8, 4];
    const startMs = Date.UTC(2026, 0, 5); // Monday 2026-01-05
    const signals: SignalRecord[] = [];
    const observations: QuantitativeObservation[] = [];

    const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

    counts.forEach((c, w) => {
      const weekDate = fmt(startMs + w * 7 * 86400_000);
      for (let i = 0; i < c; i += 1) {
        signals.push(
          makeSignal({
            id: `lag-${w}-${i}`,
            date: weekDate,
            source_name: `src_${i}`,
            classification: "ai_capability",
          })
        );
      }
      // Observation mirrors signal count shifted forward by +14 days (2 weeks)
      const obsDate = fmt(startMs + (w + 2) * 7 * 86400_000);
      observations.push(
        makeObservation({
          id: `obs-${w}`,
          observed_date: obsDate,
          value: c * 10,
          indicator_id: "frontier_eval_score",
          data_origin: "verified_external",
        })
      );
    });

    const cc = computeEmpiricalCrossCorrelation({
      signals,
      observations,
      indicatorId: "frontier_eval_score",
      domain: "ai_capability",
      dataOrigin: "verified_external",
      bucket: "week",
      maxLagDays: 28,
      lagStepDays: 7,
      minOverlap: 6,
    });

    assert.equal(cc.status, "ok");
    assert.equal(cc.best_lag_days, 14);
    assert.equal(cc.best_spearman_rho, 1);
    assert.equal(cc.best_pearson_r, 1);
  });

  it("strictly separates verified_external from illustrative_seed and returns insufficient_data below threshold", () => {
    const startMs = Date.UTC(2026, 0, 5);
    const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

    const signals: SignalRecord[] = Array.from({ length: 8 }, (_, w) =>
      makeSignal({
        id: `iso-${w}`,
        date: fmt(startMs + w * 7 * 86400_000),
        classification: "ai_capability",
      })
    );

    // Only 8 illustrative_seed rows and 2 verified_external rows
    const observations: QuantitativeObservation[] = [
      ...Array.from({ length: 8 }, (_, w) =>
        makeObservation({
          id: `seed-${w}`,
          observed_date: fmt(startMs + w * 7 * 86400_000),
          value: w + 1,
          indicator_id: "safety_metric",
          data_origin: "illustrative_seed",
        })
      ),
      makeObservation({
        id: "ver-1",
        observed_date: fmt(startMs),
        value: 50,
        indicator_id: "safety_metric",
        data_origin: "verified_external",
      }),
      makeObservation({
        id: "ver-2",
        observed_date: fmt(startMs + 7 * 86400_000),
        value: 52,
        indicator_id: "safety_metric",
        data_origin: "verified_external",
      }),
    ];

    const verifiedOnly = computeEmpiricalCrossCorrelation({
      signals,
      observations,
      indicatorId: "safety_metric",
      dataOrigin: "verified_external",
      bucket: "week",
      minOverlap: 6,
    });
    assert.equal(verifiedOnly.status, "insufficient_data");
    assert.equal(verifiedOnly.observation_points_in_origin, 2);
    assert.equal(verifiedOnly.best_lag_days, null);
    assert.equal(verifiedOnly.available_indicators[0].verified_external_count, 2);
    assert.equal(verifiedOnly.available_indicators[0].illustrative_seed_count, 8);

    const seedOnly = computeEmpiricalCrossCorrelation({
      signals,
      observations,
      indicatorId: "safety_metric",
      dataOrigin: "illustrative_seed",
      bucket: "week",
      minOverlap: 6,
    });
    assert.equal(seedOnly.observation_points_in_origin, 8);
    assert.equal(seedOnly.max_overlap_n, 8);
  });
});
