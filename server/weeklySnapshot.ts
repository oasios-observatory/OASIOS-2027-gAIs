import { selectSourceAttempts, type SourceAttempt } from "./sourceAttempts.ts";
import { computeSourcePanelSha256, validateSourcePanel } from "./sourcePanel.ts";
import { evidenceTime } from "./evidenceTime.ts";
import { classifyWeeklyEvidence, ELIGIBILITY_VERSION, type EvidenceCounts } from "./dvlEvidenceEligibility.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { clusterEvents, DEDUP_VERSION, type EventCluster } from "./eventDeduplicator.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";
import type { SignalRecord } from "./types.ts";

export const RULES_VERSION = "dvl-week-rules-v3";
export const CLASSIFIER_VERSION = "rule-multilabel-v2.1";
/** Grace window after Sunday 23:59:59.999Z close (24h = Tuesday 00:00:00.000Z). */
export const FREEZE_GRACE_HOURS = 24;

export interface IsoUtcWeekBounds {
  iso_week: string;
  week_start: string;
  week_end: string;
  cutoff_at: string;
}

export interface WeeklySnapshotV1 {
  schema_version: "dvl-weekly-snapshot-v1";
  iso_week: string;
  week_start: string;
  week_end: string;
  cutoff_at: string;
  frozen_at: string;
  panel_version: string;
  panel_sha256: string;
  classifier_version: string;
  dedup_version: string;
  rules_version: string;
  source_attempt_hashes?: string[];
  eligibility?: { version: string; counts: EvidenceCounts; governance_sha256?: string };
  completeness: "complete" | "incomplete";
  core_sources_total: number;
  core_sources_succeeded: number;
  core_success_ratio: number;
  missing_sources: string[];
  raw_eligible_signal_count: number;
  eligible_event_count: number;
  dedup_ratio: number | null;
  excluded_seed_or_generated_count: number;
  late_arrivals_count: number;
  by_category: Record<string, number>;
  by_source_status: Record<string, number>;
  included_signal_ids: string[];
  clusters: EventCluster[];
  snapshot_sha256: string;
}

export interface LateArrivalEntry {
  signal_id: string;
  iso_week: string;
  publication_date: string | null;
  collection_date: string;
  logged_at: string;
  reason: "collected_after_cutoff";
}

export function getIsoUtcWeekBounds(isoWeek: string): IsoUtcWeekBounds {
  const match = /^(\d{4})-W(\d{2})$/.exec(isoWeek.trim());
  if (!match) {
    throw new Error(`Invalid ISO UTC week "${isoWeek}" (expected YYYY-Www).`);
  }
  const year = Number.parseInt(match[1], 10);
  const week = Number.parseInt(match[2], 10);
  if (week < 1 || week > 53) {
    throw new Error(`ISO week number out of range: ${week}`);
  }

  // ISO week 1 always contains January 4th (UTC).
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7; // 1=Mon .. 7=Sun
  const week1MondayMs = jan4.getTime() - (jan4Day - 1) * 86_400_000;
  const startMs = week1MondayMs + (week - 1) * 7 * 86_400_000;
  if (new Date(startMs + 3 * 86_400_000).getUTCFullYear() !== year) {
    throw Error("ISO week does not exist in the requested year");
  }
  const endMs = startMs + 7 * 86_400_000 - 1;
  // Freeze runs Tuesday 00:00:00.000Z (FREEZE_GRACE_HOURS = 24h after week close Sun 23:59:59.999Z).
  const cutoffMs = startMs + 7 * 86_400_000 + FREEZE_GRACE_HOURS * 3_600_000;

  return {
    iso_week: `${year}-W${String(week).padStart(2, "0")}`,
    week_start: new Date(startMs).toISOString(),
    week_end: new Date(endMs).toISOString(),
    cutoff_at: new Date(cutoffMs).toISOString(),
  };
}

export function recomputeWeeklySnapshotSha256(snapshot: WeeklySnapshotV1): string {
  const { snapshot_sha256: _ignored, ...body } = snapshot;
  void _ignored;
  return crypto.createHash("sha256").update(canonicalJson(body)).digest("hex");
}

export function assertSnapshotBinding(
  snapshot: WeeklySnapshotV1,
  expectedWeek = snapshot.iso_week,
): IsoUtcWeekBounds {
  const bounds = getIsoUtcWeekBounds(expectedWeek);
  if (snapshot.schema_version !== "dvl-weekly-snapshot-v1" ||
      snapshot.iso_week !== bounds.iso_week ||
      snapshot.week_start !== bounds.week_start ||
      snapshot.week_end !== bounds.week_end ||
      snapshot.cutoff_at !== bounds.cutoff_at) {
    throw Error(`Snapshot does not match the ISO week and UTC boundaries for ${bounds.iso_week}`);
  }
  if (!(Date.parse(snapshot.frozen_at) >= Date.parse(bounds.cutoff_at))) {
    throw Error(`Snapshot for ${bounds.iso_week} was frozen before its cutoff (${bounds.cutoff_at})`);
  }
  if (snapshot.snapshot_sha256 !== recomputeWeeklySnapshotSha256(snapshot)) {
    throw Error(`Snapshot hash mismatch for ${bounds.iso_week}`);
  }
  if (snapshot.completeness !== "complete" && snapshot.completeness !== "incomplete") {
    throw Error(`Snapshot completeness is invalid for ${bounds.iso_week}`);
  }
  return bounds;
}

export function freezeWeeklySnapshot(input: {
  isoWeek: string;
  signals: SignalRecord[];
  sourceAttempts: SourceAttempt[];
  panel: SourcePanelV1;
  panelSha256: string;
  frozenAt: string;
  classifierVersion?: string;
  governanceSha256?: string;
}): WeeklySnapshotV1 {
  const bounds = getIsoUtcWeekBounds(input.isoWeek);
  const startMs = Date.parse(bounds.week_start);
  const endMs = Date.parse(bounds.week_end);
  const cutoffMs = Date.parse(bounds.cutoff_at);

  const frozenMs = evidenceTime(input.frozenAt);
  if (!Number.isFinite(frozenMs) || frozenMs < cutoffMs) throw Error("Freeze requires a valid timestamp at or after cutoff");
  const window = { startMs, endMs, cutoffMs, panelIds: new Set(input.panel.sources.map(s => s.feed_id)) };
  const counts: EvidenceCounts = {};
  const eligibleSignals = input.signals.filter(signal => {
    const decision = classifyWeeklyEvidence(signal, window);
    counts[decision] = (counts[decision] ?? 0) + 1;
    return decision === "eligible";
  });
  const excludedSeedOrGenerated = (counts.illustrative_seed ?? 0) + (counts.generated ?? 0);
  const lateArrivals = counts.collected_after_cutoff ?? 0;

  const dedup = clusterEvents(eligibleSignals, input.panel);

  const coreIds = input.panel.sources
    .filter((s) => s.tier === "core")
    .map((s) => s.feed_id)
    .sort();

  if (!coreIds.length || !validateSourcePanel(input.panel).ok ||
      computeSourcePanelSha256(input.panel) !== input.panelSha256) {
    throw Error("Invalid or mismatched source panel");
  }
  const eligibleAttempts = selectSourceAttempts(input.sourceAttempts, input.panel,
    input.panelSha256, startMs, cutoffMs);

  const attemptsByFeed = new Map<string, SourceAttempt[]>();
  for (const att of eligibleAttempts) {
    const arr = attemptsByFeed.get(att.feed_id) ?? [];
    arr.push(att);
    attemptsByFeed.set(att.feed_id, arr);
  }

  const missingSources: string[] = [];
  let coreSucceeded = 0;
  for (const coreId of coreIds) {
    const attempts = attemptsByFeed.get(coreId) ?? [];
    const anyOk = attempts.some((a) => a.status === "ok");
    if (anyOk) {
      coreSucceeded += 1;
    } else {
      missingSources.push(coreId);
    }
  }

  const coreSuccessRatio =
    coreIds.length > 0 ? Number((coreSucceeded / coreIds.length).toFixed(4)) : 0;
  // Strict 100% rule: every tier:"core" source must record at least one "ok" attempt by cutoff_at.
  const completeness: "complete" | "incomplete" =
    missingSources.length > 0 ? "incomplete" : "complete";

  const byCategory: Record<string, number> = {};
  const repIds = new Set(dedup.clusters.map((c) => c.representative_signal_id));
  for (const sig of eligibleSignals) {
    if (!repIds.has(sig.id)) continue;
    const cat = sig.classification || "unclassified";
    byCategory[cat] = (byCategory[cat] ?? 0) + 1;
  }

  const bySourceStatus: Record<string, number> = { ok: 0, error: 0, skipped: 0 };
  for (const att of eligibleAttempts) {
    bySourceStatus[att.status] = (bySourceStatus[att.status] ?? 0) + 1;
  }

  const body = {
    schema_version: "dvl-weekly-snapshot-v1" as const,
    iso_week: bounds.iso_week,
    week_start: bounds.week_start,
    week_end: bounds.week_end,
    cutoff_at: bounds.cutoff_at,
    frozen_at: input.frozenAt,
    panel_version: input.panel.panel_version,
    panel_sha256: input.panelSha256,
    classifier_version: input.classifierVersion ?? CLASSIFIER_VERSION,
    dedup_version: DEDUP_VERSION,
    rules_version: RULES_VERSION,
    source_attempt_hashes: eligibleAttempts.map(a => a.attempt_sha256),
    eligibility: { version: ELIGIBILITY_VERSION, counts,
      ...(input.governanceSha256 ? { governance_sha256: input.governanceSha256 } : {}) },
    completeness,
    core_sources_total: coreIds.length,
    core_sources_succeeded: coreSucceeded,
    core_success_ratio: coreSuccessRatio,
    missing_sources: missingSources,
    raw_eligible_signal_count: eligibleSignals.length,
    eligible_event_count: dedup.deduplicated_event_count,
    dedup_ratio: dedup.dedup_ratio,
    excluded_seed_or_generated_count: excludedSeedOrGenerated,
    late_arrivals_count: lateArrivals,
    by_category: byCategory,
    by_source_status: bySourceStatus,
    included_signal_ids: eligibleSignals.map((s) => s.id).sort(),
    clusters: dedup.clusters,
  };

  const snapshotSha256 = crypto
    .createHash("sha256")
    .update(canonicalJson(body))
    .digest("hex");

  return {
    ...body,
    snapshot_sha256: snapshotSha256,
  };
}

/**
 * Appends signals that arrived after a week's frozen cutoff to a separate
 * late-arrivals JSON log so the frozen weekly snapshot file is never mutated.
 */
export function appendLateArrivals(
  lateLogPath: string,
  isoWeek: string,
  lateSignals: SignalRecord[],
  loggedAt: string
): LateArrivalEntry[] {
  const resolved = path.resolve(lateLogPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const existing: LateArrivalEntry[] = fs.existsSync(resolved)
    ? (JSON.parse(fs.readFileSync(resolved, "utf8")) as LateArrivalEntry[])
    : [];
  const seen = new Set(existing.map((e) => `${e.iso_week}:${e.signal_id}`));
  const added: LateArrivalEntry[] = [];
  for (const sig of lateSignals) {
    const key = `${isoWeek}:${sig.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push({
      signal_id: sig.id,
      iso_week: isoWeek,
      publication_date: sig.publication_date,
      collection_date: sig.collection_date || sig.created_at,
      logged_at: loggedAt,
      reason: "collected_after_cutoff",
    });
  }
  const next = [...existing, ...added];
  fs.writeFileSync(resolved, JSON.stringify(next, null, 2) + "\n", "utf8");
  return added;
}
