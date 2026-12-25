import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPeriodicBrief,
  computePeriodicWindow,
  formatDeltaBadge,
  shiftUtcDate,
  toUtcDateKey,
} from "../utils/periodicBrief.ts";
import type { ReportDataPayload } from "../utils/reportAnalytics.ts";
import type { ExperimentSummary, FeedSourceItem, ScenarioItem, SignalItem } from "../types.ts";

function makeSignal(overrides: Partial<SignalItem> & { id: string }): SignalItem {
  return {
    title: `Signal ${overrides.id}`,
    description: null,
    source_name: "arXiv",
    source_url: null,
    publication_date: null,
    signal_type: "research",
    classification: "ai_capability",
    relevance_score: 0.7,
    confidence_score: 0.8,
    content: "content",
    metadata: {},
    ...overrides,
  };
}

function makeScenario(overrides: Partial<ScenarioItem> & { id: string }): ScenarioItem {
  return {
    experiment_id: "exp-1",
    parameter_set_id: "ps-1",
    title: `Scenario ${overrides.id}`,
    generation_method: "speculative",
    target_horizon_years: 10,
    status: "validated",
    assembled_data: {
      scenario: {
        regime_tags: ["fast_takeoff_regime"],
      },
    },
    created_at: "2026-12-20T12:00:00.000Z",
    ...overrides,
  } as ScenarioItem;
}

const baseData = {
  generated_at: "2026-12-24T12:00:00.000Z",
  signal_analysis: { trends: [] },
  time_series_dynamics: {
    changepoints: [
      { bucket: "2026-12-21", direction: "up" as const, kind: "burst", count: 4, z_score: 2.3 },
      { bucket: "2026-10-01", direction: "down" as const, kind: "drop", count: 1, z_score: -2.1 },
    ],
  },
  scenarios: [],
} as unknown as ReportDataPayload;

test("UTC date helpers avoid timezone drift across month boundaries", () => {
  assert.equal(toUtcDateKey("2026-12-24T23:59:59.000Z"), "2026-12-24");
  assert.equal(toUtcDateKey("not-a-date"), null);
  assert.equal(toUtcDateKey("2026-02-30"), null);
  assert.equal(shiftUtcDate("2026-03-01", -1), "2026-02-28");

  const w = computePeriodicWindow("weekly_brief", "2026-12-24");
  assert.equal(w.startDate, "2026-12-18");
  assert.equal(w.endDate, "2026-12-24");
  assert.equal(w.prevStartDate, "2026-12-11");
  assert.equal(w.prevEndDate, "2026-12-17");

  const m = computePeriodicWindow("monthly_brief", "2026-12-24");
  assert.equal(m.startDate, "2026-11-25");
  assert.equal(m.endDate, "2026-12-24");
  assert.equal(m.prevStartDate, "2026-10-26");
  assert.equal(m.prevEndDate, "2026-11-24");
});

test("weekly brief computes window deltas, fallbacks, controlled isolation, and warnings", () => {
  const signals: SignalItem[] = [
    makeSignal({ id: "s1", collection_date: "2026-12-24", source_name: "arXiv", classification: "ai_capability", relevance_score: 0.9, direction_profile: { overall_polarity: "negative", rationale: "", dimensions: {}, extracted_at_version: "1" } }),
    makeSignal({ id: "s2", created_at: "2026-12-22T05:00:00Z", source_name: "arXiv", classification: "alignment_and_safety", relevance_score: 0.7, direction_profile: { overall_polarity: "negative", rationale: "", dimensions: {}, extracted_at_version: "1" } }),
    makeSignal({ id: "s3", publication_date: "2026-12-19", source_name: "GitHub", classification: "ai_capability", relevance_score: 0.4 }),
    makeSignal({ id: "s-prev", collection_date: "2026-12-15", source_name: "arXiv", classification: "governance_and_policy", relevance_score: 0.8 }),
    makeSignal({ id: "s-undated" }),
  ];
  const experiments = [
    {
      id: "e1",
      name: "Batch Alpha",
      generation_method: "evidence_based",
      created_at: "2026-12-23T10:00:00Z",
      counts: { parameter_sets: 5, scenarios_total: 5, scenarios_validated: 4, scenarios_rejected: 1 },
      diagnostic_gate: { publication_state: "blocked", blocking_reasons: [{ code: "LOW_N_EFF" }] },
    },
  ] as unknown as ExperimentSummary[];
  const scenarios = [
    makeScenario({ id: "sc1", created_at: "2026-12-20T00:00:00Z" }),
    makeScenario({ id: "sc-ctrl", generation_method: "controlled", created_at: "2026-12-21T00:00:00Z" }),
  ];
  const feeds = [
    { name: "OpenAI Blog", enabled: true, last_status: "error: timeout" },
  ] as unknown as FeedSourceItem[];

  const brief = buildPeriodicBrief({
    mode: "weekly_brief",
    endDate: "2026-12-24",
    data: baseData,
    signals,
    experiments,
    scenarios,
    feeds,
    hasDiscoverySnapshot: false,
  });

  assert.equal(brief.sufficiency, "sufficient");
  assert.equal(brief.signals.current, 3);
  assert.equal(brief.signals.previous, 1);
  assert.equal(brief.signals.delta, 2);
  assert.equal(brief.signals.pctChange, 200);
  assert.equal(brief.highImpactSignals.current, 2);
  assert.equal(brief.publicationFallbackSignals, 1);
  assert.equal(brief.undatedSignalsExcluded, 1);
  assert.equal(brief.newScenarios.current, 1);
  assert.equal(brief.controlledScenariosInWindow, 1);
  assert.equal(brief.blockedExperimentsInWindow, 1);
  assert.equal(brief.topSourceSharePct, 66.7);
  assert.equal(brief.changepointsInWindow.length, 1);
  assert.equal(brief.subBuckets.length, 0);
  assert.ok(brief.actions.some((a) => a.includes("OpenAI Blog")));
  assert.ok(brief.actions.some((a) => a.includes("blocked experiment")));
  assert.ok(brief.actions.some((a) => a.includes("Single source concentration")));
  assert.ok(brief.actions.some((a) => a.includes("skewed negative")));
  assert.equal(formatDeltaBadge(brief.signals), "+2 (+200%) vs prev");
});

test("monthly brief builds weekly sub-buckets, regime tags, and detects empty/sparse windows", () => {
  const signals: SignalItem[] = [
    makeSignal({ id: "m1", collection_date: "2026-11-26" }),
    makeSignal({ id: "m2", collection_date: "2026-12-20" }),
  ];
  const scenarios = [
    makeScenario({
      id: "ms1",
      created_at: "2026-12-10T00:00:00Z",
      assembled_data: {
        scenario: { regime_tags: ["fast_takeoff_regime", "intense_geopolitical_race"] },
      } as ScenarioItem["assembled_data"],
    }),
  ];

  const sparse = buildPeriodicBrief({
    mode: "monthly_brief",
    endDate: "2026-12-24",
    data: baseData,
    signals,
    scenarios,
  });
  assert.equal(sparse.sufficiency, "sparse");
  assert.equal(sparse.subBuckets.length, 5); // 30 days = 4x7 + 1x2
  assert.equal(sparse.subBuckets[0].signals, 1);
  assert.equal(sparse.regimeTags.length, 2);

  const empty = buildPeriodicBrief({
    mode: "monthly_brief",
    endDate: "2025-01-31",
    data: baseData,
    signals,
    scenarios,
  });
  assert.equal(empty.sufficiency, "empty");
  assert.equal(empty.latestActivityDate, "2026-12-20");
  assert.ok(empty.sufficiencyNote.includes("2026-12-20"));
});
