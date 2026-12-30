import { publishCopy } from "./writeSnapshot.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { syncFeedsStateless } from "./pipelineStateless.ts";
import { partitionSignalsForParameters, type ReviewQueueOptions } from "./reviewQueue.ts";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";
import type { FeedSourceRecord } from "./feedConnectors.ts";
import type { SignalRecord } from "./types.ts";

export interface SourceStatusEntry {
  started_at?: string;
  feed_id: string;
  feed_name: string;
  status: "ok" | "error" | "skipped";
  fetched: number;
  error: string | null;
  recorded_at: string;
}

export interface FailedSourceEntry {
  feed_id: string;
  feed_name: string;
  error: string;
  recorded_at: string;
}

export interface StaleFeedAlert {
  feed_id: string;
  feed_name: string;
  last_synced_at: string | null;
  hours_since_sync: number | null;
  reason: "never_synced" | "exceeded_stale_threshold";
}

export interface ScheduledDigest {
  research_input?: ScheduledCollectionOptions["researchInput"];
  schema_version: "oasios-scheduled-digest-v1";
  run_id: string;
  started_at: string;
  completed_at: string;
  stale_threshold_hours: number;
  totals: {
    feeds_attempted: number;
    feeds_succeeded: number;
    feeds_failed: number;
    stale_feed_count: number;
    fetched_unique_signals: number;
    duplicates_dropped_vs_existing: number;
    new_signals_ingested: number;
    eligible_for_parameters: number;
    routed_to_review_queue: number;
  };
  by_classification: Record<string, number>;
  failed_sources: FailedSourceEntry[];
  stale_feeds: StaleFeedAlert[];
  review_queue_summary: {
    queued_count: number;
    by_reason: Record<string, number>;
  };
  new_signal_ids: string[];
  panel_version?: string;
  panel_sha256?: string;
  source_statuses?: SourceStatusEntry[];
  digest_sha256: string;
}

export interface ScheduledCollectionOptions {
  feeds: FeedSourceRecord[];
  existingContentHashes?: Set<string>;
  limitPerFeed?: number;
  staleAfterHours?: number;
  now?: Date;
  outputDir?: string;
  panel?: SourcePanelV1;
  researchInput?: ReturnType<typeof import("./researchDataAccess.ts").readResearchInput>["descriptor"];
  panelSha256?: string;
  reviewOptions?: ReviewQueueOptions;
  syncFn?: typeof syncFeedsStateless;
}

export function detectStaleFeeds(
  feeds: FeedSourceRecord[],
  staleAfterHours = 48,
  now = new Date()
): StaleFeedAlert[] {
  const alerts: StaleFeedAlert[] = [];
  const nowMs = now.getTime();
  for (const feed of feeds) {
    if (!feed.enabled) continue;
    const raw = feed.last_synced_at;
    if (!raw) {
      alerts.push({
        feed_id: feed.id,
        feed_name: feed.name,
        last_synced_at: null,
        hours_since_sync: null,
        reason: "never_synced",
      });
      continue;
    }
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) {
      alerts.push({
        feed_id: feed.id,
        feed_name: feed.name,
        last_synced_at: raw,
        hours_since_sync: null,
        reason: "never_synced",
      });
      continue;
    }
    const ageHours = Math.max(0, (nowMs - parsed) / (1000 * 60 * 60));
    if (ageHours >= staleAfterHours) {
      alerts.push({
        feed_id: feed.id,
        feed_name: feed.name,
        last_synced_at: raw,
        hours_since_sync: Number(ageHours.toFixed(1)),
        reason: "exceeded_stale_threshold",
      });
    }
  }
  return alerts;
}

export async function runScheduledCollection(
  options: ScheduledCollectionOptions
): Promise<{
  digest: ScheduledDigest;
  new_signals: SignalRecord[];
  updated_feeds: FeedSourceRecord[];
  digest_path: string | null;
}> {
  const now = options.now ?? new Date();
  const startedAt = now.toISOString();
  const staleAfterHours = Math.max(1, options.staleAfterHours ?? 48);
  const enabledFeeds = options.feeds.filter((f) => f.enabled);
  const syncFn = options.syncFn ?? syncFeedsStateless;
  const runId = `sync-${startedAt.replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}`;

  const syncRes = await syncFn({
    feeds: enabledFeeds,
    limit: options.limitPerFeed ?? 6,
  });

  const existingHashes = options.existingContentHashes ?? new Set<string>();
  const newSignals: SignalRecord[] = [];
  let duplicatesDropped = 0;

  for (const sig of syncRes.fetched_signals) {
    if (existingHashes.has(sig.content_hash)) {
      duplicatesDropped += 1;
    } else {
      newSignals.push(sig);
    }
  }

  const byClassification: Record<string, number> = {};
  for (const sig of newSignals) {
    byClassification[sig.classification] = (byClassification[sig.classification] ?? 0) + 1;
  }

  const completedAt = (options.now ? new Date(options.now.getTime()) : new Date()).toISOString();
  const failedSources: FailedSourceEntry[] = syncRes.results
    .filter((r) => r.status === "error")
    .map((r) => ({
      feed_id: r.feed_id,
      feed_name: r.name,
      error: r.error ?? "Unknown sync error",
      recorded_at: r.completed_at ?? completedAt,
    }));

  const staleFeeds = detectStaleFeeds(syncRes.updated_feeds, staleAfterHours, new Date(completedAt));
  const reviewPartition = partitionSignalsForParameters(newSignals, options.reviewOptions);

  const resultByFeed = new Map(syncRes.results.map((r) => [r.feed_id, r]));
  const sourceStatuses: SourceStatusEntry[] = options.feeds.map((feed) => {
    if (!feed.enabled) {
      return {
        feed_id: feed.id,
        feed_name: feed.name,
        status: "skipped",
        started_at: completedAt,
        fetched: 0,
        error: "Feed disabled",
        recorded_at: completedAt,
      };
    }
    const r = resultByFeed.get(feed.id);
    if (!r) {
      return {
        feed_id: feed.id,
        feed_name: feed.name,
        status: "skipped",
        started_at: completedAt,
        fetched: 0,
        error: "No sync result recorded",
        recorded_at: completedAt,
      };
    }
    return {
      feed_id: r.feed_id,
      feed_name: r.name,
      status: r.status === "ok" ? "ok" : "error",
      fetched: r.fetched ?? 0,
      error: r.error ?? null,
      started_at: r.started_at ?? startedAt,
      recorded_at: r.completed_at ?? completedAt,
    };
  });

  const body = {
    schema_version: "oasios-scheduled-digest-v1" as const,
    run_id: runId,
    started_at: startedAt,
    completed_at: completedAt,
    stale_threshold_hours: staleAfterHours,
    totals: {
      feeds_attempted: enabledFeeds.length,
      feeds_succeeded: syncRes.results.filter((r) => r.status === "ok").length,
      feeds_failed: failedSources.length,
      stale_feed_count: staleFeeds.length,
      fetched_unique_signals: syncRes.fetched_signals.length,
      duplicates_dropped_vs_existing: duplicatesDropped,
      new_signals_ingested: newSignals.length,
      eligible_for_parameters: reviewPartition.summary.eligible_count,
      routed_to_review_queue: reviewPartition.summary.queued_count,
    },
    by_classification: byClassification,
    failed_sources: failedSources,
    stale_feeds: staleFeeds,
    review_queue_summary: {
      queued_count: reviewPartition.summary.queued_count,
      by_reason: reviewPartition.summary.by_reason,
    },
    new_signal_ids: newSignals.map((s) => s.id),
    ...(options.panel ? { panel_version: options.panel.panel_version } : {}),
    ...(options.researchInput ? { research_input: options.researchInput } : {}),
    ...(options.panelSha256 ? { panel_sha256: options.panelSha256 } : {}),
    source_statuses: sourceStatuses,
  };

  const digestSha256 = crypto
    .createHash("sha256")
    .update(canonicalJson(body))
    .digest("hex");

  const digest: ScheduledDigest = {
    ...body,
    digest_sha256: digestSha256,
  };

  let digestPath: string | null = null;
  if (options.outputDir) {
    fs.mkdirSync(options.outputDir, { recursive: true });
    const filename = `digest-${runId}.json`;
    digestPath = path.join(options.outputDir, filename);
    publishCopy(digestPath, Buffer.from(JSON.stringify(digest, null, 2) + "\n"));
  }

  return {
    digest,
    new_signals: newSignals,
    updated_feeds: syncRes.updated_feeds,
    digest_path: digestPath,
  };
}

/**
 * Atomically persists newly collected signals and updated feed sync metadata to
 * a target JSON store. Refuses to mutate data/seed/oasios_store.json directly.
 * Returns without rewriting when no new signals or feed changes exist.
 */
export function persistScheduledSyncToStore(
  targetStorePath: string,
  newSignals: SignalRecord[],
  updatedFeeds: FeedSourceRecord[]
): {
  signals_added: number;
  feeds_updated: number;
  wrote_file: boolean;
  backup_path: string | null;
} {
  const resolved = path.resolve(targetStorePath);
  const realTarget = fs.existsSync(resolved) ? fs.realpathSync(resolved) : resolved;
  const seedResolved = path.resolve(process.cwd(), "data", "seed", "oasios_store.json");
  const realSeed = fs.existsSync(seedResolved) ? fs.realpathSync(seedResolved) : seedResolved;
  if (resolved === seedResolved || realTarget === realSeed) {
    throw new Error("Refusing to write scheduled sync output directly to data/seed/oasios_store.json.");
  }

  const rawText = fs.readFileSync(resolved, "utf8");
  const store = JSON.parse(rawText) as {
    feeds?: FeedSourceRecord[];
    signals?: SignalRecord[];
    [key: string]: unknown;
  };

  const existingSignals = Array.isArray(store.signals) ? store.signals : [];
  const existingHashes = new Set(existingSignals.map((s) => s.content_hash));
  const toAdd = newSignals.filter((s) => !existingHashes.has(s.content_hash));

  const existingFeeds = Array.isArray(store.feeds) ? store.feeds : [];
  const updatedById = new Map(updatedFeeds.map((f) => [f.id, f]));
  let feedsUpdated = 0;
  const nextFeeds = existingFeeds.map((feed) => {
    const candidate = updatedById.get(feed.id);
    if (!candidate) return feed;
    if (canonicalJson(candidate) === canonicalJson(feed)) return feed;
    feedsUpdated += 1;
    return candidate;
  });

  if (toAdd.length === 0 && feedsUpdated === 0) {
    return {
      signals_added: 0,
      feeds_updated: 0,
      wrote_file: false,
      backup_path: null,
    };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let backupPath = `${resolved}.${stamp}.bak`;
  if (fs.existsSync(backupPath)) {
    backupPath = `${resolved}.${stamp}-${crypto.randomBytes(2).toString("hex")}.bak`;
  }
  fs.copyFileSync(realTarget, backupPath);

  const nextStore = {
    ...store,
    feeds: nextFeeds,
    signals: [...existingSignals, ...toAdd],
  };
  const tmpPath = `${resolved}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const payload = JSON.stringify(nextStore, null, 2) + "\n";
  const fd = fs.openSync(tmpPath, "w");
  try {
    fs.writeFileSync(fd, payload, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, resolved);

  return {
    signals_added: toAdd.length,
    feeds_updated: feedsUpdated,
    wrote_file: true,
    backup_path: backupPath,
  };
}
