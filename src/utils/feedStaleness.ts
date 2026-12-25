export interface FeedSyncTimestampLike {
  id: string;
  enabled: boolean;
  last_synced_at?: string | null;
}

export interface StaleSyncOption {
  hours: number;
  label: string;
}

export const STALE_SYNC_OPTIONS: readonly StaleSyncOption[] = [
  { hours: 6, label: "6 hours" },
  { hours: 12, label: "12 hours" },
  { hours: 24, label: "24 hours" },
  { hours: 48, label: "48 hours" },
  { hours: 72, label: "3 days (72h)" },
  { hours: 168, label: "7 days (168h)" },
] as const;

export const MS_PER_HOUR = 60 * 60 * 1000;

export function normalizeStaleHours(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(8760, num);
}

/**
 * Returns true if an active feed has never been synced (or has an invalid timestamp)
 * or its last sync is at least `olderThanHours` old relative to `nowMs`.
 */
export function isFeedStale(
  feed: FeedSyncTimestampLike,
  olderThanHours: number,
  nowMs = Date.now(),
): boolean {
  if (!feed.enabled) return false;
  if (!Number.isFinite(olderThanHours) || olderThanHours <= 0) return true;
  if (!feed.last_synced_at) return true;
  const syncedMs = Date.parse(feed.last_synced_at);
  if (Number.isNaN(syncedMs)) return true;
  return nowMs - syncedMs >= olderThanHours * MS_PER_HOUR;
}

export function selectStaleFeeds<T extends FeedSyncTimestampLike>(
  feeds: T[],
  olderThanHours: number,
  nowMs = Date.now(),
): T[] {
  return feeds.filter((feed) => isFeedStale(feed, olderThanHours, nowMs));
}
