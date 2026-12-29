import type {
  ExperimentSummary,
  FeedSourceItem,
  ScenarioItem,
  SignalItem,
} from "../types";
import type { ReportDataPayload } from "./reportAnalytics";
import {
  DVL_PANEL_VERSION,
  isDigestOrAggregatorFeed,
  summarizeOntologyAndRepairs,
  summarizeSignalOrigins,
} from "./reportFeatureSummaries.ts";

export type PeriodicBriefMode = "weekly_brief" | "monthly_brief";

export const PERIOD_DAYS: Record<PeriodicBriefMode, number> = {
  weekly_brief: 7,
  monthly_brief: 30,
};

export interface PeriodicBriefWindow {
  mode: PeriodicBriefMode;
  label: string;
  days: number;
  startDate: string; // YYYY-MM-DD (inclusive, UTC)
  endDate: string; // YYYY-MM-DD (inclusive, UTC)
  prevStartDate: string; // YYYY-MM-DD (inclusive, UTC)
  prevEndDate: string; // YYYY-MM-DD (inclusive, UTC)
}

export interface PeriodicBriefMetricDelta {
  current: number;
  previous: number;
  delta: number;
  pctChange: number | null; // null when previous === 0
}

export interface PeriodicBriefDomainShift {
  classification: string;
  current: number;
  previous: number;
  delta: number;
  sharePct: number;
}

export interface PeriodicBriefSignalRow {
  id: string;
  title: string;
  source: string;
  classification: string;
  date: string;
  dateSource: "collection" | "created" | "publication";
  relevance: number;
  confidence: number;
  compositeScore: number;
  polarity: "positive" | "negative" | "neutral" | null;
}

export interface PeriodicBriefSourceRow {
  source: string;
  count: number;
  sharePct: number;
  isDigestOrAggregator: boolean;
}

export interface PeriodicBriefExperimentRow {
  id: string;
  name: string;
  method: string;
  createdDate: string;
  scenarioCount: number;
  gateState: string;
  blockingCount: number;
}

export interface PeriodicBriefSubBucket {
  label: string;
  startDate: string;
  endDate: string;
  signals: number;
  highImpact: number;
  scenarios: number;
}

export interface PeriodicBriefRegimeRow {
  tag: string;
  count: number;
  sharePct: number;
}

export interface PeriodicBriefSummary {
  window: PeriodicBriefWindow;
  sufficiency: "sufficient" | "sparse" | "empty";
  sufficiencyNote: string;
  latestActivityDate: string | null;
  undatedSignalsExcluded: number;
  publicationFallbackSignals: number;
  signals: PeriodicBriefMetricDelta;
  highImpactSignals: PeriodicBriefMetricDelta;
  activeSources: PeriodicBriefMetricDelta;
  newExperiments: PeriodicBriefMetricDelta;
  newScenarios: PeriodicBriefMetricDelta; // excludes controlled
  controlledScenariosInWindow: number;
  blockedExperimentsInWindow: number;
  meanRelevance: number | null;
  meanConfidence: number | null;
  polarity: {
    positive: number;
    negative: number;
    neutral: number;
    unspecified: number;
  };
  dataOrigins: {
    verifiedExternal: number;
    illustrativeSeed: number;
    unspecified: number;
  };
  sourcePanel: {
    panelVersion: string;
    primarySourcesInWindow: number;
    digestSourcesInWindow: number;
    digestSourceNames: string[];
  };
  ontologyBreakdown: {
    v1Count: number;
    v2Count: number;
    emerged: number;
    notEmerged: number;
    unresolved: number;
    disputedCount: number;
    entityNameRepairedCount: number;
  };
  domainShifts: PeriodicBriefDomainShift[];
  topSignals: PeriodicBriefSignalRow[];
  topSources: PeriodicBriefSourceRow[];
  topSourceSharePct: number;
  experiments: PeriodicBriefExperimentRow[];
  subBuckets: PeriodicBriefSubBucket[]; // populated for monthly_brief
  regimeTags: PeriodicBriefRegimeRow[]; // populated for monthly_brief (and non-empty windows)
  changepointsInWindow: Array<{
    bucket: string;
    direction: "up" | "down";
    kind: string;
    count: number;
    zScore: number;
  }>;
  topTrends: Array<{
    topic: string;
    signalCount: number;
    meanRelevance: number;
    validationStatus: string;
  }>;
  feedSummary: {
    total: number;
    enabled: number;
    errors: number;
    errorNames: string[];
  };
  actions: string[];
}

export function isPeriodicBriefMode(mode: string): mode is PeriodicBriefMode {
  return mode === "weekly_brief" || mode === "monthly_brief";
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

export function toUtcDateKey(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const direct = DATE_RE.exec(trimmed);
  if (direct) {
    const y = Number(direct[1]);
    const m = Number(direct[2]);
    const d = Number(direct[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    ) {
      return `${direct[1]}-${direct[2]}-${direct[3]}`;
    }
    return null;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

export function shiftUtcDate(dateKey: string, deltaDays: number): string {
  const m = DATE_RE.exec(dateKey);
  if (!m) return dateKey;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function computePeriodicWindow(
  mode: PeriodicBriefMode,
  endDateInput?: string | null,
): PeriodicBriefWindow {
  const days = PERIOD_DAYS[mode];
  const endDate =
    toUtcDateKey(endDateInput) ?? new Date().toISOString().slice(0, 10);
  const startDate = shiftUtcDate(endDate, -(days - 1));
  const prevEndDate = shiftUtcDate(startDate, -1);
  const prevStartDate = shiftUtcDate(prevEndDate, -(days - 1));
  return {
    mode,
    label: mode === "weekly_brief" ? "7-Day Weekly Brief" : "30-Day Monthly Brief",
    days,
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
  };
}

function inRange(dateKey: string | null, start: string, end: string): boolean {
  return !!dateKey && dateKey >= start && dateKey <= end;
}

function makeDelta(current: number, previous: number): PeriodicBriefMetricDelta {
  const delta = current - previous;
  const pctChange =
    previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
  return { current, previous, delta, pctChange };
}

function resolveSignalDate(s: SignalItem): {
  date: string | null;
  dateSource: "collection" | "created" | "publication" | null;
} {
  const collected = toUtcDateKey(s.collection_date);
  if (collected) return { date: collected, dateSource: "collection" };
  const created = toUtcDateKey(s.created_at);
  if (created) return { date: created, dateSource: "created" };
  const published = toUtcDateKey(s.publication_date);
  if (published) return { date: published, dateSource: "publication" };
  return { date: null, dateSource: null };
}

export function findLatestActivityDate(input: {
  signals?: SignalItem[];
  experiments?: ExperimentSummary[];
  scenarios?: ScenarioItem[];
}): string | null {
  let latest: string | null = null;
  const consider = (d: string | null) => {
    if (d && (!latest || d > latest)) latest = d;
  };
  for (const s of input.signals ?? []) consider(resolveSignalDate(s).date);
  for (const e of input.experiments ?? []) consider(toUtcDateKey(e.created_at));
  for (const sc of input.scenarios ?? []) consider(toUtcDateKey(sc.created_at));
  return latest;
}

export function buildPeriodicBrief(input: {
  mode: PeriodicBriefMode;
  endDate?: string | null;
  data: ReportDataPayload;
  signals?: SignalItem[];
  experiments?: ExperimentSummary[];
  scenarios?: ScenarioItem[];
  feeds?: FeedSourceItem[];
  hasDiscoverySnapshot?: boolean;
}): PeriodicBriefSummary {
  const { mode, data } = input;
  const fallbackEnd = toUtcDateKey(data.generated_at) ?? new Date().toISOString().slice(0, 10);
  const window = computePeriodicWindow(mode, input.endDate || fallbackEnd);

  const signalList = input.signals ?? [];
  const experimentList = input.experiments ?? [];
  const scenarioList = input.scenarios ?? data.scenarios ?? [];
  const feedList = input.feeds ?? [];

  const latestActivityDate = findLatestActivityDate({
    signals: signalList,
    experiments: experimentList,
    scenarios: scenarioList,
  });

  // Partition signals into current and previous windows
  let undatedSignalsExcluded = 0;
  let publicationFallbackSignals = 0;

  interface DatedSignal {
    item: SignalItem;
    date: string;
    dateSource: "collection" | "created" | "publication";
  }
  const currSignals: DatedSignal[] = [];
  const prevSignals: DatedSignal[] = [];

  for (const s of signalList) {
    const resolved = resolveSignalDate(s);
    if (!resolved.date || !resolved.dateSource) {
      undatedSignalsExcluded += 1;
      continue;
    }
    if (inRange(resolved.date, window.startDate, window.endDate)) {
      if (resolved.dateSource === "publication") publicationFallbackSignals += 1;
      currSignals.push({ item: s, date: resolved.date, dateSource: resolved.dateSource });
    } else if (inRange(resolved.date, window.prevStartDate, window.prevEndDate)) {
      prevSignals.push({ item: s, date: resolved.date, dateSource: resolved.dateSource });
    }
  }

  const currHigh = currSignals.filter((s) => s.item.relevance_score >= 0.65).length;
  const prevHigh = prevSignals.filter((s) => s.item.relevance_score >= 0.65).length;

  const currSourceCounts = new Map<string, number>();
  const prevSources = new Set<string>();
  const currDomainCounts = new Map<string, number>();
  const prevDomainCounts = new Map<string, number>();
  const polarity = { positive: 0, negative: 0, neutral: 0, unspecified: 0 };

  let relSum = 0;
  let confSum = 0;

  for (const { item } of currSignals) {
    const src = item.source_name?.trim() || "Unknown";
    currSourceCounts.set(src, (currSourceCounts.get(src) ?? 0) + 1);
    const cls = item.classification?.trim() || "general_weak_signal";
    currDomainCounts.set(cls, (currDomainCounts.get(cls) ?? 0) + 1);
    relSum += Number.isFinite(item.relevance_score) ? item.relevance_score : 0;
    confSum += Number.isFinite(item.confidence_score) ? item.confidence_score : 0;
    const pol = item.direction_profile?.overall_polarity;
    if (pol === "positive" || pol === "negative" || pol === "neutral") {
      polarity[pol] += 1;
    } else {
      polarity.unspecified += 1;
    }
  }
  for (const { item } of prevSignals) {
    prevSources.add(item.source_name?.trim() || "Unknown");
    const cls = item.classification?.trim() || "general_weak_signal";
    prevDomainCounts.set(cls, (prevDomainCounts.get(cls) ?? 0) + 1);
  }

  // Experiments and scenarios in windows
  const currExps = experimentList.filter((e) =>
    inRange(toUtcDateKey(e.created_at), window.startDate, window.endDate),
  );
  const prevExps = experimentList.filter((e) =>
    inRange(toUtcDateKey(e.created_at), window.prevStartDate, window.prevEndDate),
  );

  const currNonControlled = scenarioList.filter(
    (sc) =>
      sc.generation_method !== "controlled" &&
      inRange(toUtcDateKey(sc.created_at), window.startDate, window.endDate),
  );
  const prevNonControlled = scenarioList.filter(
    (sc) =>
      sc.generation_method !== "controlled" &&
      inRange(toUtcDateKey(sc.created_at), window.prevStartDate, window.prevEndDate),
  );
  const controlledScenariosInWindow = scenarioList.filter(
    (sc) =>
      sc.generation_method === "controlled" &&
      inRange(toUtcDateKey(sc.created_at), window.startDate, window.endDate),
  ).length;

  const experiments: PeriodicBriefExperimentRow[] = currExps
    .map((e) => ({
      id: e.id,
      name: e.name,
      method: e.generation_method,
      createdDate: toUtcDateKey(e.created_at) ?? "—",
      scenarioCount: e.counts?.scenarios_total ?? 0,
      gateState: e.diagnostic_gate?.publication_state ?? "unassessed",
      blockingCount: e.diagnostic_gate?.blocking_reasons?.length ?? 0,
    }))
    .sort((a, b) => b.createdDate.localeCompare(a.createdDate));

  const blockedExperimentsInWindow = experiments.filter(
    (e) => e.gateState === "blocked",
  ).length;

  // Domain shifts sorted by current count, then absolute delta
  const allDomains = new Set([
    ...currDomainCounts.keys(),
    ...prevDomainCounts.keys(),
  ]);
  const domainShifts: PeriodicBriefDomainShift[] = [...allDomains]
    .map((classification) => {
      const current = currDomainCounts.get(classification) ?? 0;
      const previous = prevDomainCounts.get(classification) ?? 0;
      return {
        classification,
        current,
        previous,
        delta: current - previous,
        sharePct:
          currSignals.length > 0
            ? Math.round((current / currSignals.length) * 1000) / 10
            : 0,
      };
    })
    .sort((a, b) => b.current - a.current || Math.abs(b.delta) - Math.abs(a.delta));

  // Top signals (6 for weekly, 10 for monthly)
  const topLimit = mode === "weekly_brief" ? 6 : 10;
  const topSignals: PeriodicBriefSignalRow[] = currSignals
    .map(({ item, date, dateSource }) => {
      const relevance = Number.isFinite(item.relevance_score) ? item.relevance_score : 0;
      const confidence = Number.isFinite(item.confidence_score) ? item.confidence_score : 0;
      return {
        id: item.id,
        title: item.title,
        source: item.source_name?.trim() || "Unknown",
        classification: item.classification?.trim() || "general_weak_signal",
        date,
        dateSource,
        relevance: Math.round(relevance * 1000) / 1000,
        confidence: Math.round(confidence * 1000) / 1000,
        compositeScore: Math.round((relevance * 0.7 + confidence * 0.3) * 1000) / 1000,
        polarity: item.direction_profile?.overall_polarity ?? null,
      };
    })
    .sort(
      (a, b) =>
        b.compositeScore - a.compositeScore || b.date.localeCompare(a.date),
    )
    .slice(0, topLimit);

  // Source concentration
  const topSources: PeriodicBriefSourceRow[] = [...currSourceCounts.entries()]
    .map(([source, count]) => ({
      source,
      count,
      sharePct:
        currSignals.length > 0
          ? Math.round((count / currSignals.length) * 1000) / 10
          : 0,
      isDigestOrAggregator: isDigestOrAggregatorFeed(source),
    }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
    .slice(0, mode === "weekly_brief" ? 6 : 10);

  const allWindowSources = [...currSourceCounts.keys()];
  const digestSourceNames = allWindowSources.filter((src) =>
    isDigestOrAggregatorFeed(src),
  );
  const sourcePanel = {
    panelVersion: DVL_PANEL_VERSION,
    primarySourcesInWindow: allWindowSources.length - digestSourceNames.length,
    digestSourcesInWindow: digestSourceNames.length,
    digestSourceNames,
  };

  const originStats = summarizeSignalOrigins(currSignals.map((s) => s.item));
  const dataOrigins = {
    verifiedExternal: originStats.verifiedExternal,
    illustrativeSeed: originStats.illustrativeSeed,
    unspecified: originStats.unspecified,
  };

  const ontStats = summarizeOntologyAndRepairs(
    currNonControlled as Array<Partial<ScenarioItem> & Record<string, unknown>>,
  );
  const ontologyBreakdown = {
    v1Count: ontStats.v1Count,
    v2Count: ontStats.v2Count,
    emerged: ontStats.emergenceStatus.emerged,
    notEmerged: ontStats.emergenceStatus.not_emerged,
    unresolved: ontStats.emergenceStatus.unresolved,
    disputedCount: ontStats.disputedCount,
    entityNameRepairedCount: ontStats.entityNameRepairedCount,
  };

  const topSourceSharePct = topSources[0]?.sharePct ?? 0;

  // Monthly weekly sub-buckets (oldest -> newest across 30 days)
  const subBuckets: PeriodicBriefSubBucket[] = [];
  if (mode === "monthly_brief") {
    let cursor = window.startDate;
    let weekIdx = 1;
    while (cursor <= window.endDate) {
      const candidateEnd = shiftUtcDate(cursor, 6);
      const bEnd = candidateEnd > window.endDate ? window.endDate : candidateEnd;
      const sigs = currSignals.filter((s) => inRange(s.date, cursor, bEnd));
      const scens = currNonControlled.filter((sc) =>
        inRange(toUtcDateKey(sc.created_at), cursor, bEnd),
      );
      subBuckets.push({
        label: `W${weekIdx} (${cursor.slice(5)}–${bEnd.slice(5)})`,
        startDate: cursor,
        endDate: bEnd,
        signals: sigs.length,
        highImpact: sigs.filter((s) => s.item.relevance_score >= 0.65).length,
        scenarios: scens.length,
      });
      cursor = shiftUtcDate(bEnd, 1);
      weekIdx += 1;
    }
  }

  // Regime tags across new non-controlled scenarios in window
  const regimeCounts = new Map<string, number>();
  for (const sc of currNonControlled) {
    for (const tag of sc.assembled_data?.scenario?.regime_tags ?? []) {
      regimeCounts.set(tag, (regimeCounts.get(tag) ?? 0) + 1);
    }
  }
  const regimeTags: PeriodicBriefRegimeRow[] = [...regimeCounts.entries()]
    .map(([tag, count]) => ({
      tag,
      count,
      sharePct:
        currNonControlled.length > 0
          ? Math.round((count / currNonControlled.length) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  // Changepoints overlapping the window from time-series dynamics
  const changepointsInWindow = (data.time_series_dynamics?.changepoints ?? [])
    .filter((cp) => {
      const cpDate = toUtcDateKey(cp.bucket);
      return inRange(cpDate, window.startDate, window.endDate);
    })
    .slice(0, 6)
    .map((cp) => ({
      bucket: cp.bucket,
      direction: cp.direction,
      kind: cp.kind,
      count: cp.count,
      zScore: Math.round(cp.z_score * 100) / 100,
    }));

  // Top ontology trends (corpus context)
  const topTrends = [...(data.signal_analysis.trends ?? [])]
    .sort((a, b) => b.signal_count - a.signal_count)
    .slice(0, mode === "weekly_brief" ? 5 : 8)
    .map((t) => ({
      topic: t.topic,
      signalCount: t.signal_count,
      meanRelevance: Math.round(t.mean_relevance * 1000) / 1000,
      validationStatus: t.validation_status ?? "unvalidated",
    }));

  // Feed summary
  const errorFeeds = feedList.filter(
    (f) => f.enabled && f.last_status && f.last_status.toLowerCase().includes("error"),
  );
  const feedSummary = {
    total: feedList.length,
    enabled: feedList.filter((f) => f.enabled).length,
    errors: errorFeeds.length,
    errorNames: errorFeeds.map((f) => f.name).slice(0, 5),
  };

  // Sufficiency classification
  const minSufficient = mode === "weekly_brief" ? 3 : 8;
  const totalActivity =
    currSignals.length + currExps.length + currNonControlled.length + controlledScenariosInWindow;
  const sufficiency: PeriodicBriefSummary["sufficiency"] =
    totalActivity === 0
      ? "empty"
      : currSignals.length < minSufficient
        ? "sparse"
        : "sufficient";

  const sufficiencyNote =
    sufficiency === "empty"
      ? latestActivityDate
        ? `No collected signals, experiments, or scenarios fall between ${window.startDate} and ${window.endDate}. Latest recorded activity is ${latestActivityDate}.`
        : `No dated records exist in ${window.startDate} to ${window.endDate}.`
      : sufficiency === "sparse"
        ? `Low signal volume (${currSignals.length} signal${currSignals.length === 1 ? "" : "s"} in ${window.days} days; target >= ${minSufficient}). Treat period-over-period shifts as anecdotal rather than trend evidence.`
        : `Period covers ${currSignals.length} collected signals across ${currSourceCounts.size} sources (${window.startDate} to ${window.endDate}). Counts reflect ingested observations, not real-world event rates.`;

  // Deterministic watch actions
  const actions: string[] = [];
  if (sufficiency !== "sufficient") {
    actions.push(
      mode === "weekly_brief"
        ? "Sync enabled feeds or switch to the Monthly Brief if weekly signal volume remains sparse."
        : "Expand active feeds or Discovery watchlists to build a thicker 30-day evidence window.",
    );
  }
  if (dataOrigins.illustrativeSeed > 0) {
    actions.push(
      `${dataOrigins.illustrativeSeed} signal${dataOrigins.illustrativeSeed === 1 ? "" : "s"} in this window are marked illustrative_seed; frozen DVL weekly snapshots exclude seed records.`,
    );
  }
  if (sourcePanel.digestSourcesInWindow > 0) {
    actions.push(
      `Digest/aggregator feeds active (${sourcePanel.digestSourceNames.join(", ")}); panel ${DVL_PANEL_VERSION} excludes them from independent source counts.`,
    );
  }
  if (feedSummary.errors > 0) {
    actions.push(
      `Investigate ${feedSummary.errors} failing feed${feedSummary.errors === 1 ? "" : "s"} (${feedSummary.errorNames.join(", ")}) in Discover → Signal Feeds.`,
    );
  }
  if (blockedExperimentsInWindow > 0) {
    actions.push(
      `Review ${blockedExperimentsInWindow} blocked experiment${blockedExperimentsInWindow === 1 ? "" : "s"} in Evidence → Gate & Collisions to inspect culprit scenarios and warnings.`,
    );
  }
  if (currSignals.length >= 3 && topSourceSharePct > 30) {
    actions.push(
      `Single source concentration is ${topSourceSharePct}% (${topSources[0]?.source}); diversify feeds to stay below the 30% single-source threshold.`,
    );
  }
  if (changepointsInWindow.length > 0) {
    actions.push(
      `Verify ${changepointsInWindow.length} time-series changepoint${changepointsInWindow.length === 1 ? "" : "s"} against source coverage bias before interpreting as an acceleration.`,
    );
  }
  if (polarity.negative > polarity.positive && polarity.negative >= 2) {
    actions.push(
      `Signal polarity skewed negative (${polarity.negative} negative vs. ${polarity.positive} positive); check opposing evidence traces on linked parameter priors.`,
    );
  }
  if (!input.hasDiscoverySnapshot) {
    actions.push(
      "Save a Discovery digest snapshot in Discover → Global Signal Intelligence to include multilingual priority candidates and concept convergence.",
    );
  }
  if (actions.length === 0) {
    actions.push(
      "Maintain regular feed syncs, review unverified source overrides in Source Governance, and compare this window against the prior brief.",
    );
  }

  return {
    window,
    sufficiency,
    sufficiencyNote,
    latestActivityDate,
    undatedSignalsExcluded,
    publicationFallbackSignals,
    signals: makeDelta(currSignals.length, prevSignals.length),
    highImpactSignals: makeDelta(currHigh, prevHigh),
    activeSources: makeDelta(currSourceCounts.size, prevSources.size),
    newExperiments: makeDelta(currExps.length, prevExps.length),
    newScenarios: makeDelta(currNonControlled.length, prevNonControlled.length),
    controlledScenariosInWindow,
    blockedExperimentsInWindow,
    meanRelevance:
      currSignals.length > 0
        ? Math.round((relSum / currSignals.length) * 1000) / 1000
        : null,
    meanConfidence:
      currSignals.length > 0
        ? Math.round((confSum / currSignals.length) * 1000) / 1000
        : null,
    polarity,
    dataOrigins,
    sourcePanel,
    ontologyBreakdown,
    domainShifts,
    topSignals,
    topSources,
    topSourceSharePct,
    experiments,
    subBuckets,
    regimeTags,
    changepointsInWindow,
    topTrends,
    feedSummary,
    actions: actions.slice(0, 6),
  };
}

export function formatDeltaBadge(metric: PeriodicBriefMetricDelta): string {
  if (metric.previous === 0 && metric.current === 0) return "No change (prev 0)";
  const sign = metric.delta > 0 ? "+" : "";
  if (metric.pctChange === null) return `${sign}${metric.delta} (prev 0)`;
  return `${sign}${metric.delta} (${sign}${metric.pctChange}%) vs prev`;
}
