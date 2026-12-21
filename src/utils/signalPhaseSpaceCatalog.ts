import { STATUS_META_BY_VALUE } from "../constants/sourceGovernance.ts";
import type {
  AnalysisSuiteData,
  EventClusteringSummary,
  SignalEventCluster,
  SignalItem,
  SourceGovernanceOverride,
} from "../types";

export type SignalDimensionKey =
  | "relevance_score"
  | "confidence_score"
  | "signal_age_days"
  | "source_review_weight"
  | "directional_polarity_magnitude"
  | "dimension_impact_spread"
  | "linked_scenario_count"
  | "event_cluster_multiplicity";

export type SignalColorBy =
  | "classification"
  | "review_tier"
  | "independence_group";

export type SignalReviewTier =
  | "editorial_or_vendor"
  | "preprint_or_community"
  | "unverified";

export interface SignalDimensionMeta {
  key: SignalDimensionKey;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  defaultDomain?: [number, number];
  integer?: boolean;
}

export const SIGNAL_DIMENSION_CATALOG: readonly SignalDimensionMeta[] = [
  {
    key: "relevance_score",
    label: "Domain Relevance Score",
    shortLabel: "Relevance",
    unit: "[0–1]",
    description: "Classifier relevance to AGI/ASI foresight ontology domains.",
    defaultDomain: [0, 1],
  },
  {
    key: "confidence_score",
    label: "Classification Confidence",
    shortLabel: "Confidence",
    unit: "[0–1]",
    description: "Classifier certainty in the assigned primary domain class.",
    defaultDomain: [0, 1],
  },
  {
    key: "signal_age_days",
    label: "Signal Age (Days)",
    shortLabel: "Age (d)",
    unit: "days",
    description: "Elapsed days between publication/collection date and reference date.",
    integer: true,
  },
  {
    key: "source_review_weight",
    label: "Source Review Weight",
    shortLabel: "Review Weight",
    unit: "x",
    description: "Governance weighting multiplier (1.05x verified, 0.65x crowd/external, 0.45x code/social).",
    defaultDomain: [0.4, 1.1],
  },
  {
    key: "directional_polarity_magnitude",
    label: "Directional Polarity Magnitude",
    shortLabel: "Polarity Mag.",
    unit: "[0–1]",
    description: "Mean strength across non-neutral ontology dimension annotations.",
    defaultDomain: [0, 1],
  },
  {
    key: "dimension_impact_spread",
    label: "Dimension Impact Spread",
    shortLabel: "Dim. Spread",
    unit: "dims",
    description: "Count of ontology dimensions with non-neutral directional signals (or mapped classifications).",
    integer: true,
  },
  {
    key: "linked_scenario_count",
    label: "Linked Scenario Count",
    shortLabel: "Linked Scen.",
    unit: "scen",
    description: "Number of scenarios referencing this signal as evidence.",
    integer: true,
  },
  {
    key: "event_cluster_multiplicity",
    label: "Event Cluster Multiplicity",
    shortLabel: "Cluster Mult.",
    unit: "src",
    description: "Number of corroborating sources/signals grouped into the same event cluster.",
    integer: true,
  },
] as const;

export const SIGNAL_DIMENSION_META_BY_KEY: Record<
  SignalDimensionKey,
  SignalDimensionMeta
> = Object.fromEntries(
  SIGNAL_DIMENSION_CATALOG.map((m) => [m.key, m])
) as Record<SignalDimensionKey, SignalDimensionMeta>;

export interface SignalPhaseSpaceConfig {
  xKey: SignalDimensionKey;
  yKey: SignalDimensionKey;
  sizeKey: SignalDimensionKey;
  colorBy: SignalColorBy;
}

export const DEFAULT_SIGNAL_PHASE_SPACE_CONFIG: SignalPhaseSpaceConfig = {
  xKey: "confidence_score",
  yKey: "relevance_score",
  sizeKey: "event_cluster_multiplicity",
  colorBy: "classification",
};

export const SIGNAL_PHASE_SPACE_STORAGE_KEY = "oasios_signal_phase_space_v1";

export function loadStoredSignalPhaseSpaceConfig(): SignalPhaseSpaceConfig {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return DEFAULT_SIGNAL_PHASE_SPACE_CONFIG;
    }
    const raw = window.localStorage.getItem(SIGNAL_PHASE_SPACE_STORAGE_KEY);
    if (!raw) return DEFAULT_SIGNAL_PHASE_SPACE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SignalPhaseSpaceConfig>;
    const validKey = (k: unknown): k is SignalDimensionKey =>
      typeof k === "string" && k in SIGNAL_DIMENSION_META_BY_KEY;
    const validColor = (c: unknown): c is SignalColorBy =>
      c === "classification" ||
      c === "review_tier" ||
      c === "independence_group";
    return {
      xKey: validKey(parsed.xKey) ? parsed.xKey : DEFAULT_SIGNAL_PHASE_SPACE_CONFIG.xKey,
      yKey: validKey(parsed.yKey) ? parsed.yKey : DEFAULT_SIGNAL_PHASE_SPACE_CONFIG.yKey,
      sizeKey: validKey(parsed.sizeKey)
        ? parsed.sizeKey
        : DEFAULT_SIGNAL_PHASE_SPACE_CONFIG.sizeKey,
      colorBy: validColor(parsed.colorBy)
        ? parsed.colorBy
        : DEFAULT_SIGNAL_PHASE_SPACE_CONFIG.colorBy,
    };
  } catch {
    return DEFAULT_SIGNAL_PHASE_SPACE_CONFIG;
  }
}

export interface SignalPhaseSpaceFilter {
  excludeResidual: boolean;
  excludeUnverified: boolean;
  dateFrom: string;
  dateTo: string;
  minRelevance: number;
  minConfidence: number;
  linkedOnly: boolean;
}

export const DEFAULT_SIGNAL_PHASE_SPACE_FILTER: SignalPhaseSpaceFilter = {
  excludeResidual: false,
  excludeUnverified: false,
  dateFrom: "",
  dateTo: "",
  minRelevance: 0,
  minConfidence: 0,
  linkedOnly: false,
};

export interface SignalPhaseSpaceDatum {
  signal: SignalItem;
  id: string;
  title: string;
  source_name: string;
  source_display_name: string;
  source_url: string | null;
  classification: string;
  date_iso: string | null;
  review_status: string;
  review_tier: SignalReviewTier;
  review_weight: number;
  is_unverified: boolean;
  independence_group: string;
  event_cluster_id: string | null;
  cluster_member_ids: string[];
  cluster_member_titles: string[];
  event_cluster_multiplicity: number;
  linked_scenario_count: number;
  linked_scenario_ids: string[];
  relevance_score: number;
  confidence_score: number;
  signal_age_days: number;
  directional_polarity_magnitude: number;
  dimension_impact_spread: number;
}

export const CLASSIFICATION_PALETTE: Record<string, string> = {
  ai_capability: "#4f46e5",
  alignment_and_safety: "#059669",
  compute_and_hardware: "#0284c7",
  governance_and_policy: "#d97706",
  geopolitics_and_security: "#dc2626",
  economic_and_labor: "#7c3aed",
  general_weak_signal: "#64748b",
};

export const REVIEW_TIER_PALETTE: Record<SignalReviewTier, string> = {
  editorial_or_vendor: "#059669",
  preprint_or_community: "#0284c7",
  unverified: "#dc2626",
};

const GROUP_FALLBACK_PALETTE = [
  "#4f46e5",
  "#059669",
  "#0284c7",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0d9488",
  "#db2777",
  "#65a30d",
  "#475569",
];

function extractIsoDate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1] : null;
}

function parseReviewWeight(status: string): number {
  const label = STATUS_META_BY_VALUE.get(status)?.weight;
  if (label === "1.05x") return 1.05;
  if (label === "0.45x") return 0.45;
  return 0.65;
}

function inferFallbackStatus(sourceName: string): string {
  const s = sourceName.toLowerCase();
  if (s.includes("github")) return "unreviewed_code_artifact";
  if (s.includes("hackernews") || s === "hn") return "crowd_submitted_unverified";
  if (s.includes("arxiv")) return "preprint_unreviewed";
  if (s.includes("huggingface") || s.includes("alignment")) return "community_curated";
  if (s.includes("custom") || s.includes("manual")) return "unverified_external";
  return "editorial_journalism";
}

function deriveReviewTier(status: string): SignalReviewTier {
  const meta = STATUS_META_BY_VALUE.get(status);
  if (meta?.unverified) return "unverified";
  if (meta?.group === "preprint_technical_and_community") {
    return "preprint_or_community";
  }
  return "editorial_or_vendor";
}

function computeDirectionStats(signal: SignalItem): {
  magnitude: number;
  spread: number;
} {
  const dims = signal.direction_profile?.dimensions;
  if (dims && typeof dims === "object") {
    const entries = Object.values(dims).filter(
      (d) => d && d.direction !== "neutral" && Number.isFinite(d.strength)
    );
    if (entries.length > 0) {
      const meanStrength =
        entries.reduce((acc, d) => acc + Math.max(0, Math.min(1, d.strength)), 0) /
        entries.length;
      return {
        magnitude: Math.round(meanStrength * 1000) / 1000,
        spread: entries.length,
      };
    }
  }
  const classesCount = Array.isArray(signal.classifications)
    ? signal.classifications.filter((c) => c !== "general_weak_signal").length
    : signal.classification !== "general_weak_signal"
      ? 1
      : 0;
  return {
    magnitude: 0,
    spread: classesCount,
  };
}

export function enrichSignalsForPhaseSpace(options: {
  signals: SignalItem[];
  signalAnalysis?: AnalysisSuiteData["signal_analysis"] | null;
  sourceGovernanceOverrides?: SourceGovernanceOverride[];
  referenceDateIso?: string;
}): SignalPhaseSpaceDatum[] {
  const refDateStr =
    extractIsoDate(options.referenceDateIso) ??
    new Date().toISOString().slice(0, 10);
  const refMs = Date.parse(`${refDateStr}T00:00:00.000Z`);

  const signalById = new Map<string, SignalItem>();
  for (const s of options.signals) {
    signalById.set(s.id, s);
  }

  // Governance maps
  const govBySource = new Map<
    string,
    {
      review_status: string;
      independence_group: string;
      display_name: string;
    }
  >();
  for (const entry of options.signalAnalysis?.source_governance?.sources ?? []) {
    govBySource.set(entry.source_name.toLowerCase(), {
      review_status: entry.review_status,
      independence_group: entry.independence_group,
      display_name: entry.display_name,
    });
  }
  for (const ov of options.sourceGovernanceOverrides ?? []) {
    const slug = ov.slug.toLowerCase();
    const prev = govBySource.get(slug);
    govBySource.set(slug, {
      review_status: ov.review_status,
      independence_group:
        ov.independence_group || prev?.independence_group || `external_${slug}`,
      display_name: ov.display_name || prev?.display_name || ov.slug,
    });
  }

  // Linked scenario lookup from scatter_points
  const linkBySignalId = new Map<
    string,
    { count: number; ids: string[] }
  >();
  for (const pt of options.signalAnalysis?.scatter_points ?? []) {
    linkBySignalId.set(pt.id, {
      count: pt.linked_scenarios ?? 0,
      ids: Array.isArray(pt.linked_scenario_ids) ? pt.linked_scenario_ids : [],
    });
  }

  // Cluster lookup
  const clusterBySignalId = new Map<string, SignalEventCluster>();
  for (const cluster of options.signalAnalysis?.event_clustering?.clusters ?? []) {
    for (const sigId of cluster.signal_ids) {
      clusterBySignalId.set(sigId, cluster);
    }
  }

  // Also fallback grouping by event_cluster_id directly across signals
  const fallbackClusters = new Map<string, SignalItem[]>();
  for (const s of options.signals) {
    if (!s.event_cluster_id) continue;
    const list = fallbackClusters.get(s.event_cluster_id) ?? [];
    list.push(s);
    fallbackClusters.set(s.event_cluster_id, list);
  }

  return options.signals.map((s) => {
    const srcKey = (s.source_name || "unknown").toLowerCase();
    const gov = govBySource.get(srcKey);
    const reviewStatus = gov?.review_status ?? inferFallbackStatus(s.source_name);
    const reviewTier = deriveReviewTier(reviewStatus);
    const reviewWeight = parseReviewWeight(reviewStatus);
    const isUnverified = reviewTier === "unverified";
    const independenceGroup =
      gov?.independence_group ??
      `group_${srcKey.replace(/[^a-z0-9]+/g, "_") || "unknown"}`;

    const dateIso =
      extractIsoDate(s.publication_date) ||
      extractIsoDate(s.collection_date) ||
      extractIsoDate(s.created_at);
    let ageDays = 0;
    if (dateIso) {
      const sigMs = Date.parse(`${dateIso}T00:00:00.000Z`);
      if (Number.isFinite(sigMs) && Number.isFinite(refMs)) {
        ageDays = Math.max(0, Math.round((refMs - sigMs) / 86400_000));
      }
    }

    const dirStats = computeDirectionStats(s);
    const linkInfo = linkBySignalId.get(s.id);
    const cluster = clusterBySignalId.get(s.id);
    const fallbackMembers = s.event_cluster_id
      ? fallbackClusters.get(s.event_cluster_id) ?? [s]
      : [s];

    const clusterMemberIds = cluster
      ? cluster.signal_ids
      : fallbackMembers.map((m) => m.id);
    const clusterMemberTitles = clusterMemberIds
      .map((id) => signalById.get(id)?.title ?? id)
      .slice(0, 10);
    const multiplicity = Math.max(
      1,
      cluster?.source_multiplicity ??
        s.source_multiplicity ??
        fallbackMembers.length
    );

    return {
      signal: s,
      id: s.id,
      title: s.title,
      source_name: s.source_name,
      source_display_name: gov?.display_name ?? s.source_name,
      source_url: s.source_url,
      classification: s.classification,
      date_iso: dateIso,
      review_status: reviewStatus,
      review_tier: reviewTier,
      review_weight: reviewWeight,
      is_unverified: isUnverified,
      independence_group: independenceGroup,
      event_cluster_id: cluster?.event_cluster_id ?? s.event_cluster_id ?? null,
      cluster_member_ids: clusterMemberIds,
      cluster_member_titles: clusterMemberTitles,
      event_cluster_multiplicity: multiplicity,
      linked_scenario_count: linkInfo?.count ?? 0,
      linked_scenario_ids: linkInfo?.ids ?? [],
      relevance_score: Math.round((s.relevance_score ?? 0) * 1000) / 1000,
      confidence_score: Math.round((s.confidence_score ?? 0) * 1000) / 1000,
      signal_age_days: ageDays,
      directional_polarity_magnitude: dirStats.magnitude,
      dimension_impact_spread: dirStats.spread,
    };
  });
}

export function extractSignalDimensionValue(
  datum: SignalPhaseSpaceDatum,
  key: SignalDimensionKey
): number {
  switch (key) {
    case "relevance_score":
      return datum.relevance_score;
    case "confidence_score":
      return datum.confidence_score;
    case "signal_age_days":
      return datum.signal_age_days;
    case "source_review_weight":
      return datum.review_weight;
    case "directional_polarity_magnitude":
      return datum.directional_polarity_magnitude;
    case "dimension_impact_spread":
      return datum.dimension_impact_spread;
    case "linked_scenario_count":
      return datum.linked_scenario_count;
    case "event_cluster_multiplicity":
      return datum.event_cluster_multiplicity;
  }
}

export function formatSignalDimensionValue(
  value: number,
  key: SignalDimensionKey
): string {
  const meta = SIGNAL_DIMENSION_META_BY_KEY[key];
  if (meta.integer) return String(Math.round(value));
  if (key === "source_review_weight") return `${value.toFixed(2)}x`;
  return value.toFixed(2);
}

export function filterSignalPhaseSpaceData(
  data: SignalPhaseSpaceDatum[],
  filter: SignalPhaseSpaceFilter
): SignalPhaseSpaceDatum[] {
  return data.filter((d) => {
    if (filter.excludeResidual && d.classification === "general_weak_signal") {
      return false;
    }
    if (filter.excludeUnverified && d.is_unverified) {
      return false;
    }
    if (filter.linkedOnly && d.linked_scenario_count <= 0) {
      return false;
    }
    if (d.relevance_score < filter.minRelevance) {
      return false;
    }
    if (d.confidence_score < filter.minConfidence) {
      return false;
    }
    if (filter.dateFrom && (!d.date_iso || d.date_iso < filter.dateFrom)) {
      return false;
    }
    if (filter.dateTo && (!d.date_iso || d.date_iso > filter.dateTo)) {
      return false;
    }
    return true;
  });
}

export interface SignalSizeScale {
  minVal: number;
  maxVal: number;
  radiusFor: (datum: SignalPhaseSpaceDatum) => number;
}

export function buildSignalSizeScale(
  data: SignalPhaseSpaceDatum[],
  sizeKey: SignalDimensionKey
): SignalSizeScale {
  if (data.length === 0) {
    return { minVal: 0, maxVal: 0, radiusFor: () => 5 };
  }
  const vals = data.map((d) => extractSignalDimensionValue(d, sizeKey));
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = maxVal - minVal;
  return {
    minVal,
    maxVal,
    radiusFor: (datum) => {
      if (span <= 0) return 6.2;
      const t = Math.max(
        0,
        Math.min(1, (extractSignalDimensionValue(datum, sizeKey) - minVal) / span)
      );
      return Math.round((4.5 + Math.sqrt(t) * 11.5) * 10) / 10;
    },
  };
}

export interface SignalPhaseSpacePointLayout {
  datum: SignalPhaseSpaceDatum;
  cx: number;
  cy: number;
  r: number;
  color: string;
  colorKey: string;
  xVal: number;
  yVal: number;
  sizeVal: number;
}

export interface SignalPhaseSpaceLayout {
  width: number;
  height: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
  xDomain: [number, number];
  yDomain: [number, number];
  xTicks: Array<{ value: number; pos: number; label: string }>;
  yTicks: Array<{ value: number; pos: number; label: string }>;
  sizeScale: SignalSizeScale;
  colorLegend: Array<{ key: string; label: string; color: string; count: number }>;
  points: SignalPhaseSpacePointLayout[];
}

function resolveAxisDomain(
  values: number[],
  key: SignalDimensionKey
): [number, number] {
  const meta = SIGNAL_DIMENSION_META_BY_KEY[key];
  if (meta.defaultDomain) return meta.defaultDomain;
  if (values.length === 0) return [0, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return min === 0 ? [0, 1] : [Math.max(0, min - 1), max + 1];
  }
  const pad = (max - min) * 0.08;
  return [Math.max(0, Math.floor((min - pad) * 10) / 10), Math.ceil((max + pad) * 10) / 10];
}

function buildLinearTicks(
  domain: [number, number],
  key: SignalDimensionKey,
  toPos: (v: number) => number,
  count = 5
): Array<{ value: number; pos: number; label: string }> {
  const [min, max] = domain;
  const ticks: Array<{ value: number; pos: number; label: string }> = [];
  for (let i = 0; i < count; i += 1) {
    const frac = i / Math.max(1, count - 1);
    const val = min + frac * (max - min);
    ticks.push({
      value: Math.round(val * 1000) / 1000,
      pos: Math.round(toPos(val) * 10) / 10,
      label: formatSignalDimensionValue(val, key),
    });
  }
  return ticks;
}

function resolveColorMap(
  data: SignalPhaseSpaceDatum[],
  colorBy: SignalColorBy
): {
  colorFor: (d: SignalPhaseSpaceDatum) => { key: string; color: string };
  legend: Array<{ key: string; label: string; color: string; count: number }>;
} {
  const counts = new Map<string, number>();
  const keyOf = (d: SignalPhaseSpaceDatum) =>
    colorBy === "classification"
      ? d.classification
      : colorBy === "review_tier"
        ? d.review_tier
        : d.independence_group;
  for (const d of data) {
    const k = keyOf(d);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const sortedKeys = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k);

  const colorMap = new Map<string, string>();
  sortedKeys.forEach((k, idx) => {
    if (colorBy === "classification") {
      colorMap.set(k, CLASSIFICATION_PALETTE[k] ?? GROUP_FALLBACK_PALETTE[idx % GROUP_FALLBACK_PALETTE.length]);
    } else if (colorBy === "review_tier") {
      colorMap.set(
        k,
        REVIEW_TIER_PALETTE[k as SignalReviewTier] ??
          GROUP_FALLBACK_PALETTE[idx % GROUP_FALLBACK_PALETTE.length]
      );
    } else {
      colorMap.set(k, GROUP_FALLBACK_PALETTE[idx % GROUP_FALLBACK_PALETTE.length]);
    }
  });

  const formatLabel = (k: string) => {
    if (colorBy === "review_tier") {
      if (k === "editorial_or_vendor") return "Editorial / Vendor (1.05x)";
      if (k === "preprint_or_community") return "Preprint / Community (1.05x)";
      return "Unverified / Crowd (≤0.65x)";
    }
    return k;
  };

  return {
    colorFor: (d) => {
      const k = keyOf(d);
      return { key: k, color: colorMap.get(k) ?? "#64748b" };
    },
    legend: sortedKeys.map((k) => ({
      key: k,
      label: formatLabel(k),
      color: colorMap.get(k) ?? "#64748b",
      count: counts.get(k) ?? 0,
    })),
  };
}

export function computeSignalPhaseSpaceLayout(
  data: SignalPhaseSpaceDatum[],
  options: {
    xKey: SignalDimensionKey;
    yKey: SignalDimensionKey;
    sizeKey: SignalDimensionKey;
    colorBy: SignalColorBy;
    width?: number;
    height?: number;
    padL?: number;
    padR?: number;
    padT?: number;
    padB?: number;
  }
): SignalPhaseSpaceLayout {
  const width = options.width ?? 680;
  const height = options.height ?? 340;
  const padL = options.padL ?? 54;
  const padR = options.padR ?? 22;
  const padT = options.padT ?? 20;
  const padB = options.padB ?? 42;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);

  const xVals = data.map((d) => extractSignalDimensionValue(d, options.xKey));
  const yVals = data.map((d) => extractSignalDimensionValue(d, options.yKey));
  const xDomain = resolveAxisDomain(xVals, options.xKey);
  const yDomain = resolveAxisDomain(yVals, options.yKey);
  const xSpan = xDomain[1] - xDomain[0] || 1;
  const ySpan = yDomain[1] - yDomain[0] || 1;

  const xToPos = (v: number) =>
    padL + Math.max(0, Math.min(1, (v - xDomain[0]) / xSpan)) * plotW;
  const yToPos = (v: number) =>
    padT + (1 - Math.max(0, Math.min(1, (v - yDomain[0]) / ySpan))) * plotH;

  const sizeScale = buildSignalSizeScale(data, options.sizeKey);
  const { colorFor, legend } = resolveColorMap(data, options.colorBy);

  const points: SignalPhaseSpacePointLayout[] = data.map((datum) => {
    const xVal = extractSignalDimensionValue(datum, options.xKey);
    const yVal = extractSignalDimensionValue(datum, options.yKey);
    const sizeVal = extractSignalDimensionValue(datum, options.sizeKey);
    const { key: colorKey, color } = colorFor(datum);
    return {
      datum,
      cx: Math.round(xToPos(xVal) * 10) / 10,
      cy: Math.round(yToPos(yVal) * 10) / 10,
      r: sizeScale.radiusFor(datum),
      color,
      colorKey,
      xVal,
      yVal,
      sizeVal,
    };
  });

  // Sort larger bubbles underneath so smaller points remain clickable
  points.sort((a, b) => b.r - a.r || a.datum.id.localeCompare(b.datum.id));

  return {
    width,
    height,
    padL,
    padR,
    padT,
    padB,
    plotW,
    plotH,
    xDomain,
    yDomain,
    xTicks: buildLinearTicks(xDomain, options.xKey, xToPos, 5),
    yTicks: buildLinearTicks(yDomain, options.yKey, yToPos, 5),
    sizeScale,
    colorLegend: legend,
    points,
  };
}

export interface SourceIndependenceMatrixRow {
  source_name: string;
  display_name: string;
  independence_group: string;
  review_status: string;
  review_tier: SignalReviewTier;
  review_weight: number;
  is_unverified: boolean;
  count: number;
  share_pct: number;
  group_signal_count: number;
  mean_relevance: number;
  mean_confidence: number;
  over_represented_unverified: boolean;
}

export function computeSourceIndependenceMatrix(
  data: SignalPhaseSpaceDatum[]
): SourceIndependenceMatrixRow[] {
  const total = Math.max(1, data.length);
  const groupCounts = new Map<string, number>();
  const sourceAgg = new Map<
    string,
    {
      source_name: string;
      display_name: string;
      independence_group: string;
      review_status: string;
      review_tier: SignalReviewTier;
      review_weight: number;
      is_unverified: boolean;
      count: number;
      relSum: number;
      confSum: number;
    }
  >();

  for (const d of data) {
    groupCounts.set(
      d.independence_group,
      (groupCounts.get(d.independence_group) ?? 0) + 1
    );
    const prev = sourceAgg.get(d.source_name);
    if (prev) {
      prev.count += 1;
      prev.relSum += d.relevance_score;
      prev.confSum += d.confidence_score;
    } else {
      sourceAgg.set(d.source_name, {
        source_name: d.source_name,
        display_name: d.source_display_name,
        independence_group: d.independence_group,
        review_status: d.review_status,
        review_tier: d.review_tier,
        review_weight: d.review_weight,
        is_unverified: d.is_unverified,
        count: 1,
        relSum: d.relevance_score,
        confSum: d.confidence_score,
      });
    }
  }

  return [...sourceAgg.values()]
    .map((v) => {
      const sharePct = Math.round((v.count / total) * 1000) / 10;
      const groupCount = groupCounts.get(v.independence_group) ?? v.count;
      return {
        source_name: v.source_name,
        display_name: v.display_name,
        independence_group: v.independence_group,
        review_status: v.review_status,
        review_tier: v.review_tier,
        review_weight: v.review_weight,
        is_unverified: v.is_unverified,
        count: v.count,
        share_pct: sharePct,
        group_signal_count: groupCount,
        mean_relevance: Math.round((v.relSum / v.count) * 1000) / 1000,
        mean_confidence: Math.round((v.confSum / v.count) * 1000) / 1000,
        over_represented_unverified:
          v.is_unverified && (sharePct >= 10 || v.count >= 5),
      };
    })
    .sort((a, b) => b.count - a.count || a.source_name.localeCompare(b.source_name));
}

export interface DirectionalPolarityDimensionRow {
  dimension: string;
  section: string;
  positive_count: number;
  negative_count: number;
  neutral_count: number;
  total_annotations: number;
  mean_signed_strength: number;
  mean_magnitude: number;
  net_pull_pct: number;
}

export function computeDirectionalPolaritySummary(
  data: SignalPhaseSpaceDatum[]
): DirectionalPolarityDimensionRow[] {
  const agg = new Map<
    string,
    {
      dimension: string;
      section: string;
      pos: number;
      neg: number;
      neu: number;
      signedSum: number;
      magSum: number;
    }
  >();

  for (const d of data) {
    const dims = d.signal.direction_profile?.dimensions;
    if (!dims) continue;
    for (const entry of Object.values(dims)) {
      if (!entry || !entry.dimension) continue;
      const prev = agg.get(entry.dimension) ?? {
        dimension: entry.dimension,
        section: entry.section || "general",
        pos: 0,
        neg: 0,
        neu: 0,
        signedSum: 0,
        magSum: 0,
      };
      const strength = Math.max(0, Math.min(1, Number(entry.strength ?? 0)));
      if (entry.direction === "positive") {
        prev.pos += 1;
        prev.signedSum += strength;
        prev.magSum += strength;
      } else if (entry.direction === "negative") {
        prev.neg += 1;
        prev.signedSum -= strength;
        prev.magSum += strength;
      } else {
        prev.neu += 1;
      }
      agg.set(entry.dimension, prev);
    }
  }

  return [...agg.values()]
    .map((v) => {
      const total = v.pos + v.neg + v.neu;
      const active = Math.max(1, v.pos + v.neg);
      return {
        dimension: v.dimension,
        section: v.section,
        positive_count: v.pos,
        negative_count: v.neg,
        neutral_count: v.neu,
        total_annotations: total,
        mean_signed_strength:
          v.pos + v.neg > 0
            ? Math.round((v.signedSum / active) * 1000) / 1000
            : 0,
        mean_magnitude:
          v.pos + v.neg > 0 ? Math.round((v.magSum / active) * 1000) / 1000 : 0,
        net_pull_pct:
          v.pos + v.neg > 0
            ? Math.round(((v.pos - v.neg) / active) * 1000) / 10
            : 0,
      };
    })
    .sort(
      (a, b) =>
        b.positive_count + b.negative_count - (a.positive_count + a.negative_count) ||
        Math.abs(b.mean_signed_strength) - Math.abs(a.mean_signed_strength) ||
        a.dimension.localeCompare(b.dimension)
    );
}

export interface ClusterSyndicationSummary {
  multi_source_clusters: SignalEventCluster[];
  singleton_count: number;
  syndicated_signal_count: number;
  compression_ratio: number;
}

export function buildClusterSyndicationView(
  data: SignalPhaseSpaceDatum[],
  clusteringSummary?: EventClusteringSummary | null
): ClusterSyndicationSummary {
  const clusters: SignalEventCluster[] = clusteringSummary?.clusters
    ? clusteringSummary.clusters
    : (() => {
        const grouped = new Map<string, SignalPhaseSpaceDatum[]>();
        for (const d of data) {
          const cid = d.event_cluster_id ?? `singleton_${d.id}`;
          const list = grouped.get(cid) ?? [];
          list.push(d);
          grouped.set(cid, list);
        }
        return [...grouped.entries()].map(([cid, members]) => {
          const sorted = members
            .slice()
            .sort((a, b) => b.relevance_score - a.relevance_score);
          const srcSet = new Set(members.map((m) => m.source_name));
          const grpSet = new Set(members.map((m) => m.independence_group));
          return {
            event_cluster_id: cid,
            canonical_title: sorted[0]?.title ?? cid,
            canonical_identifiers: [],
            signal_ids: members.map((m) => m.id),
            signal_count: members.length,
            source_names: [...srcSet].sort(),
            independence_groups: [...grpSet].sort(),
            source_multiplicity: srcSet.size,
            independent_source_multiplicity: grpSet.size,
            representative_signal_id: sorted[0]?.id ?? "",
            primary_classification: sorted[0]?.classification ?? "general_weak_signal",
            max_relevance: sorted[0]?.relevance_score ?? 0,
          };
        });
      })();

  const multi = clusters
    .filter((c) => c.signal_count > 1 || c.source_multiplicity > 1)
    .sort(
      (a, b) =>
        b.independent_source_multiplicity - a.independent_source_multiplicity ||
        b.signal_count - a.signal_count ||
        b.max_relevance - a.max_relevance
    );
  const singletonCount = clusters.filter(
    (c) => c.signal_count <= 1 && c.source_multiplicity <= 1
  ).length;
  const syndicatedSignalCount = multi.reduce((acc, c) => acc + c.signal_count, 0);
  const rawTotal = data.length || clusteringSummary?.raw_signal_count || 0;
  const uniqueTotal = clusters.length;

  return {
    multi_source_clusters: multi,
    singleton_count: singletonCount,
    syndicated_signal_count: syndicatedSignalCount,
    compression_ratio:
      uniqueTotal > 0 ? Math.round((rawTotal / uniqueTotal) * 100) / 100 : 1,
  };
}

export interface ResidualTriageItem {
  datum: SignalPhaseSpaceDatum;
  gate_proximity_band: "near_gate" | "mid" | "low";
  matched_keywords: string[];
  top_domain_candidate: { domain: string; score: number } | null;
}

export function extractResidualTriageItems(
  data: SignalPhaseSpaceDatum[]
): ResidualTriageItem[] {
  return data
    .filter((d) => d.classification === "general_weak_signal")
    .map((d) => {
      const keywords =
        d.signal.metadata?.relevance_breakdown?.matched_keywords ??
        d.signal.metadata?.classification_terms ??
        [];
      const domainScores = d.signal.domain_scores ?? {};
      const topDomainEntry = Object.entries(domainScores)
        .filter(([k, v]) => k !== "general_weak_signal" && Number.isFinite(v))
        .sort((a, b) => b[1] - a[1])[0];
      const topCandidate = topDomainEntry
        ? {
            domain: topDomainEntry[0],
            score: Math.round(topDomainEntry[1] * 1000) / 1000,
          }
        : null;

      const nearGate =
        d.relevance_score >= 0.42 ||
        (topCandidate !== null && topCandidate.score >= 0.25) ||
        keywords.length >= 2;
      const mid = d.relevance_score >= 0.25 || keywords.length >= 1;

      return {
        datum: d,
        gate_proximity_band: (nearGate
          ? "near_gate"
          : mid
            ? "mid"
            : "low") as ResidualTriageItem["gate_proximity_band"],
        matched_keywords: keywords.slice(0, 6),
        top_domain_candidate: topCandidate,
      };
    })
    .sort((a, b) => {
      const rank = { near_gate: 0, mid: 1, low: 2 };
      if (rank[a.gate_proximity_band] !== rank[b.gate_proximity_band]) {
        return rank[a.gate_proximity_band] - rank[b.gate_proximity_band];
      }
      return (
        b.datum.relevance_score - a.datum.relevance_score ||
        b.datum.confidence_score - a.datum.confidence_score
      );
    });
}
