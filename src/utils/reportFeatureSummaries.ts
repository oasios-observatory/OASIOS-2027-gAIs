import sourcePanelJson from "../../config/dvl/source_panel_v1.json";
import { isEntityNameRepaired } from "./comparisonExplainer.ts";
import {
  isDisputedEmergence,
  readScenarioOntologyV2,
  type EmergenceOntologyV2,
} from "./emergenceOntologyV2.ts";
import type {
  FeedSourceItem,
  ForesightScorecard,
  ScenarioItem,
  SignalItem,
} from "../types";

export interface SourcePanelEntry {
  feed_id: string;
  tier: "core" | "supplemental";
  root_domain: string;
  is_digest_or_aggregator: boolean;
}

const PANEL_SOURCES = sourcePanelJson.sources as SourcePanelEntry[];
const PANEL_BY_ID = new Map<string, SourcePanelEntry>(
  PANEL_SOURCES.map((s) => [s.feed_id, s]),
);

export const DVL_PANEL_VERSION = sourcePanelJson.panel_version;
export const DVL_DIGEST_FEED_IDS: ReadonlySet<string> = new Set(
  PANEL_SOURCES.filter((s) => s.is_digest_or_aggregator).map((s) => s.feed_id),
);

const DIGEST_NAME_PATTERNS = [
  /\bimport\s*ai\b/i,
  /\bhacker\s*news\b/i,
  /\bhn\s*ai\b/i,
  /\bhugging\s*face\s*daily\s*papers\b/i,
  /\bhf\s*daily\s*papers\b/i,
];

export function isDigestOrAggregatorFeed(feedIdOrName?: string | null): boolean {
  if (!feedIdOrName) return false;
  const trimmed = feedIdOrName.trim();
  if (DVL_DIGEST_FEED_IDS.has(trimmed)) return true;
  return DIGEST_NAME_PATTERNS.some((re) => re.test(trimmed));
}

export function getSourcePanelEntry(feedId?: string | null): SourcePanelEntry | null {
  if (!feedId) return null;
  return PANEL_BY_ID.get(feedId.trim()) ?? null;
}

export interface DvlSourcePanelSummary {
  panelVersion: string;
  totalConfigured: number;
  coreCount: number;
  supplementalCount: number;
  primaryCount: number;
  digestCount: number;
  digestIds: string[];
  activeFeedsCount: number;
  enabledCount: number;
  okCount: number;
  errorCount: number;
  idleCount: number;
}

export function summarizeDvlSourcePanel(
  feeds: FeedSourceItem[] = [],
): DvlSourcePanelSummary {
  const digestIds = [...DVL_DIGEST_FEED_IDS];
  const corePanel = PANEL_SOURCES.filter((s) => s.tier === "core").length;
  const suppPanel = PANEL_SOURCES.filter((s) => s.tier === "supplemental").length;
  const primaryPanel = PANEL_SOURCES.filter((s) => !s.is_digest_or_aggregator).length;

  let enabledCount = 0;
  let okCount = 0;
  let errorCount = 0;
  let idleCount = 0;
  let matchedDigest = 0;

  for (const f of feeds) {
    if (f.enabled) enabledCount += 1;
    const status = (f.last_status ?? "").toLowerCase();
    if (status === "ok") okCount += 1;
    else if (status.includes("error")) errorCount += 1;
    else idleCount += 1;
    if (isDigestOrAggregatorFeed(f.id) || isDigestOrAggregatorFeed(f.name)) {
      matchedDigest += 1;
    }
  }

  return {
    panelVersion: DVL_PANEL_VERSION,
    totalConfigured: feeds.length > 0 ? feeds.length : PANEL_SOURCES.length,
    coreCount: corePanel,
    supplementalCount: suppPanel,
    primaryCount: feeds.length > 0 ? Math.max(0, feeds.length - matchedDigest) : primaryPanel,
    digestCount: feeds.length > 0 ? matchedDigest : digestIds.length,
    digestIds,
    activeFeedsCount: feeds.length,
    enabledCount,
    okCount,
    errorCount,
    idleCount,
  };
}

export interface SignalOriginSummary {
  total: number;
  verifiedExternal: number;
  illustrativeSeed: number;
  unspecified: number;
  mapped: number;
  quarantined: number;
  rejected: number;
  unreviewed: number;
}

export function summarizeSignalOrigins(signals: SignalItem[] = []): SignalOriginSummary {
  let verifiedExternal = 0;
  let illustrativeSeed = 0;
  let unspecified = 0;
  let mapped = 0;
  let quarantined = 0;
  let rejected = 0;
  let unreviewed = 0;

  for (const s of signals) {
    if (s.data_origin === "verified_external") verifiedExternal += 1;
    else if (s.data_origin === "illustrative_seed") illustrativeSeed += 1;
    else unspecified += 1;

    if (s.ontology_status === "mapped") mapped += 1;
    else if (s.ontology_status === "quarantined") quarantined += 1;
    else if (s.ontology_status === "rejected") rejected += 1;
    else unreviewed += 1;
  }

  return {
    total: signals.length,
    verifiedExternal,
    illustrativeSeed,
    unspecified,
    mapped,
    quarantined,
    rejected,
    unreviewed,
  };
}

export interface OntologyV2CorpusSummary {
  total: number;
  v1Count: number;
  v2Count: number;
  invalidV2Count: number;
  emergenceStatus: {
    emerged: number;
    not_emerged: number;
    unresolved: number;
  };
  visibility: {
    covert: number;
    hidden_by_humans: number;
    announced: number;
    not_applicable: number;
  };
  temporalStance: {
    past: number;
    present: number;
    future: number;
    undetermined: number;
  };
  disputedCount: number;
  statedAssumptionCount: number;
  entityNameRepairedCount: number;
  v2Records: Array<{
    id: string;
    title: string;
    ontology: EmergenceOntologyV2;
    disputed: boolean;
    statedAssumption: boolean;
  }>;
}

export function extractScenarioOntologyV2(
  sc: Partial<ScenarioItem> & Record<string, unknown>,
): { isV2: boolean; data: EmergenceOntologyV2 | null; invalid: boolean } {
  const assembled = sc.assembled_data as
    | (ScenarioItem["assembled_data"] & { emergence_ontology_v2?: unknown })
    | undefined;
  const candidate =
    (sc as { emergence_ontology_v2?: unknown }).emergence_ontology_v2 ??
    assembled?.emergence_ontology_v2;
  if (candidate != null) {
    try {
      const env = readScenarioOntologyV2({ emergence_ontology_v2: candidate });
      if (env.version === "2.0" && env.data) {
        return { isV2: true, data: env.data, invalid: false };
      }
    } catch {
      return { isV2: true, data: null, invalid: true };
    }
  }
  if ((sc as { ontology_version?: string }).ontology_version === "2.0") {
    return { isV2: true, data: null, invalid: false };
  }
  return { isV2: false, data: null, invalid: false };
}

export function summarizeOntologyAndRepairs(
  scenarios: Array<Partial<ScenarioItem> & Record<string, unknown>> = [],
): OntologyV2CorpusSummary {
  const summary: OntologyV2CorpusSummary = {
    total: scenarios.length,
    v1Count: 0,
    v2Count: 0,
    invalidV2Count: 0,
    emergenceStatus: { emerged: 0, not_emerged: 0, unresolved: 0 },
    visibility: {
      covert: 0,
      hidden_by_humans: 0,
      announced: 0,
      not_applicable: 0,
    },
    temporalStance: { past: 0, present: 0, future: 0, undetermined: 0 },
    disputedCount: 0,
    statedAssumptionCount: 0,
    entityNameRepairedCount: 0,
    v2Records: [],
  };

  for (const sc of scenarios) {
    if (isEntityNameRepaired(sc as ScenarioItem)) {
      summary.entityNameRepairedCount += 1;
    }
    const parsed = extractScenarioOntologyV2(sc);
    if (!parsed.isV2) {
      summary.v1Count += 1;
      continue;
    }
    summary.v2Count += 1;
    if (parsed.invalid) {
      summary.invalidV2Count += 1;
      continue;
    }
    if (!parsed.data) continue;

    const v2 = parsed.data;
    summary.emergenceStatus[v2.emergence_status] += 1;
    summary.visibility[v2.visibility] += 1;
    summary.temporalStance[v2.timeline.temporal_stance] += 1;
    const disputed = isDisputedEmergence(v2);
    if (disputed) summary.disputedCount += 1;

    const assembled = sc.assembled_data as
      | { emergence_evidence_assumption?: unknown }
      | undefined;
    const statedAssumption = Boolean(
      (sc as { emergence_evidence_assumption?: unknown }).emergence_evidence_assumption ??
        assembled?.emergence_evidence_assumption,
    );
    if (statedAssumption) summary.statedAssumptionCount += 1;

    summary.v2Records.push({
      id: String(sc.id ?? ""),
      title: String(sc.title ?? sc.assembled_data?.scenario?.title ?? "Untitled scenario"),
      ontology: v2,
      disputed,
      statedAssumption,
    });
  }

  return summary;
}

export interface ForesightScorecardSummary {
  total: number;
  open: number;
  resolvedYes: number;
  resolvedNo: number;
  ambiguous: number;
  needsReAdjudication: number;
}

export function summarizeForesightScorecards(
  scorecards: ForesightScorecard[] = [],
): ForesightScorecardSummary {
  let open = 0;
  let resolvedYes = 0;
  let resolvedNo = 0;
  let ambiguous = 0;
  let needsReAdjudication = 0;

  for (const c of scorecards) {
    if (c.status === "open") open += 1;
    else if (c.status === "resolved_yes") resolvedYes += 1;
    else if (c.status === "resolved_no") resolvedNo += 1;
    else if (c.status === "ambiguous") ambiguous += 1;

    if (
      (c as ForesightScorecard & { verification_status?: string }).verification_status ===
      "needs_primary_source_re_adjudication"
    ) {
      needsReAdjudication += 1;
    }
  }

  return {
    total: scorecards.length,
    open,
    resolvedYes,
    resolvedNo,
    ambiguous,
    needsReAdjudication,
  };
}
