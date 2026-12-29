import {
  summarizeDvlSourcePanel,
  summarizeForesightScorecards,
  summarizeOntologyAndRepairs,
} from "./reportFeatureSummaries.ts";
import type {
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
} from "../types.ts";

export type DvlMilestoneState = "implemented" | "gated" | "cli_only";

export interface DvlMilestoneSummary {
  id: "D0" | "D1" | "D2" | "D3" | "D4" | "D5";
  title: string;
  state: DvlMilestoneState;
  badgeLabel: string;
  liveMetric: string;
  detail: string;
  openGate: string | null;
  cliCommand: string;
}

export interface DvlOverviewCounts {
  primaryFeeds: number;
  digestFeeds: number;
  totalScorecards: number;
  needsReAdjudication: number;
  v1Scenarios: number;
  v2Scenarios: number;
}

export function buildDvlMilestoneSummaries(input: {
  feeds: FeedSourceItem[];
  scenarios: ScenarioItem[];
  foresightScorecards: ForesightScorecard[];
}): { counts: DvlOverviewCounts; milestones: DvlMilestoneSummary[] } {
  const panel = summarizeDvlSourcePanel(input.feeds);
  const fc = summarizeForesightScorecards(input.foresightScorecards);
  const ont = summarizeOntologyAndRepairs(
    input.scenarios as unknown as Array<Record<string, unknown>>,
  );

  const counts: DvlOverviewCounts = {
    primaryFeeds: panel.primaryCount,
    digestFeeds: panel.digestCount,
    totalScorecards: fc.total,
    needsReAdjudication: fc.needsReAdjudication,
    v1Scenarios: ont.v1Count,
    v2Scenarios: ont.v2Count,
  };

  const milestones: DvlMilestoneSummary[] = [
    {
      id: "D0",
      title: "Stable Weekly Data",
      state: "implemented",
      badgeLabel: "Implemented · Panel + CLI",
      liveMetric: `${panel.primaryCount} primary · ${panel.digestCount} digest/agg`,
      detail:
        "Frozen weekly snapshots (dvl-week-rules-v1) with Tuesday 00:00Z 24h grace window and strict 100% core-source completeness.",
      openGate: "Configure scheduler host for weekly sync + freeze runs.",
      cliCommand: "npx tsx scripts/freeze-weekly-snapshot.ts",
    },
    {
      id: "D1",
      title: "Numerical Forecasts",
      state: "cli_only",
      badgeLabel: "Implemented · CLI",
      liveMetric:
        fc.total > 0
          ? `${fc.total} scorecard(s) · ${fc.needsReAdjudication} re-adj.`
          : "0 scorecards loaded",
      detail:
        "Mixed v1+v2 hash-chained registry (oasios-forecast-registry-v2) with conjugate/count models and zero look-ahead scoring.",
      openGate:
        fc.needsReAdjudication > 0
          ? "Primary-source re-adjudication pending for flagged seed scorecards."
          : null,
      cliCommand: "npx tsx scripts/dvl-forecast.ts",
    },
    {
      id: "D2",
      title: "Topic Pool (Weak Signals)",
      state: "gated",
      badgeLabel: "Gated · Ollama bge-m3",
      liveMetric: "Embedding check required",
      detail:
        "Deterministic clustering with noise filtering, >=3 events / >=2 independent non-digest domains, and frozen approved membership rules.",
      openGate:
        "Run verify-embeddings.ts locally with Ollama bge-m3 (pass: true) before live proposals.",
      cliCommand: "npx tsx scripts/verify-embeddings.ts --model bge-m3",
    },
    {
      id: "D3",
      title: "Weekly Hypotheses",
      state: "cli_only",
      badgeLabel: "Implemented · CLI",
      liveMetric: "Pre-window approval ledger",
      detail:
        "3-5 candidates across categories, approved D2 topics, and unusual changes; immutable child edits, expiry sweep, and 8-week trial report.",
      openGate: "No dedicated approval UI yet; managed via CLI ledger.",
      cliCommand: "npx tsx scripts/dvl-hypotheses.ts",
    },
    {
      id: "D4",
      title: "Constrained Trends",
      state: "cli_only",
      badgeLabel: "Implemented · CLI",
      liveMetric: "12-week gate (16+ advanced)",
      detail:
        "dvl-trend-report-v1 restricts fits to complete, version-matched snapshots with leave-one-source-out sensitivity (threshold 0.5) and signal-activity warning.",
      openGate: "Accumulate >=12 comparable complete weekly snapshots for status: ok.",
      cliCommand:
        "npx tsx scripts/dvl-trends.ts analyze --snapshots <dir> --out <report.json>",
    },
    {
      id: "D5",
      title: "trend_based Scenarios",
      state: "gated",
      badgeLabel: "Gated · Human Benchmark",
      liveMetric: `${ont.v1Count} v1 · ${ont.v2Count} v2 in store`,
      detail:
        "Versioned mapping rules (dvl-trend-map-v1) with continuation/acceleration/saturation/reversal variants and 6 protected capability parameters.",
      openGate:
        "Requires >=2 paired reviewers (kappa >= 0.7, accuracy >= 0.8, zero leakage) before live runs and global GenerationMethod wiring.",
      cliCommand:
        "npx tsx scripts/dvl-trend-scenarios.ts --trend-report <d4.json> --baseline <params.json> --out <family.json> --allow-unvalidated-what-if",
    },
  ];

  return { counts, milestones };
}
