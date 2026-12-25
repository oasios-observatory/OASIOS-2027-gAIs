import test from "node:test";
import assert from "node:assert/strict";
import {
  isFeedStale,
  MS_PER_HOUR,
  normalizeStaleHours,
  selectStaleFeeds,
  STALE_SYNC_OPTIONS,
} from "../utils/feedStaleness.ts";

test("STALE_SYNC_OPTIONS covers 6h, 12h, 24h, 48h, 72h, and 168h windows", () => {
  assert.deepEqual(
    STALE_SYNC_OPTIONS.map((o) => o.hours),
    [6, 12, 24, 48, 72, 168],
  );
  assert.equal(normalizeStaleHours("12"), 12);
  assert.equal(normalizeStaleHours(0), null);
  assert.equal(normalizeStaleHours(-5), null);
  assert.equal(normalizeStaleHours(99999), 8760);
});

test("isFeedStale excludes disabled feeds, includes never-synced/invalid timestamps, and respects exact boundary", () => {
  const now = Date.parse("2026-12-25T12:00:00.000Z");
  const isoAgo = (hours: number) => new Date(now - hours * MS_PER_HOUR).toISOString();

  assert.equal(
    isFeedStale({ id: "disabled", enabled: false, last_synced_at: null }, 6, now),
    false,
  );
  assert.equal(
    isFeedStale({ id: "never", enabled: true, last_synced_at: null }, 24, now),
    true,
  );
  assert.equal(
    isFeedStale({ id: "bad", enabled: true, last_synced_at: "not-a-date" }, 24, now),
    true,
  );
  assert.equal(
    isFeedStale({ id: "fresh", enabled: true, last_synced_at: isoAgo(5.9) }, 6, now),
    false,
  );
  assert.equal(
    isFeedStale({ id: "edge", enabled: true, last_synced_at: isoAgo(6.0) }, 6, now),
    true,
  );

  const selected = selectStaleFeeds(
    [
      { id: "a", enabled: true, last_synced_at: isoAgo(2) },
      { id: "b", enabled: true, last_synced_at: isoAgo(13) },
      { id: "c", enabled: true, last_synced_at: isoAgo(30) },
      { id: "d", enabled: true, last_synced_at: null },
      { id: "e", enabled: false, last_synced_at: isoAgo(200) },
    ],
    12,
    now,
  );
  assert.deepEqual(
    selected.map((f) => f.id),
    ["b", "c", "d"],
  );
});
