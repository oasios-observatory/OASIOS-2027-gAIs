import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_FEED_SYNC_CONCURRENCY,
  fetchTextWithLimit,
  mapWithConcurrency,
} from "../feedConnectors.ts";

const PUBLIC_DNS = async () => [{ address: "93.184.216.34", family: 4 }];

test("mapWithConcurrency caps parallel workers and preserves order", async () => {
  let active = 0;
  let peak = 0;
  const items = [10, 20, 30, 40, 50, 60, 70];

  const out = await mapWithConcurrency(
    items,
    DEFAULT_FEED_SYNC_CONCURRENCY,
    async (value, idx) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, idx % 2 === 0 ? 15 : 5));
      active -= 1;
      return value * 2;
    }
  );

  assert.equal(peak, DEFAULT_FEED_SYNC_CONCURRENCY);
  assert.deepEqual(out, items.map((n) => n * 2));
});

test("fetchTextWithLimit retries transient socket hang up and sets Connection close", async () => {
  let attempts = 0;
  let observedTimeout = 0;
  let observedConnection = "";

  const body = await fetchTextWithLimit(
    "https://example.com/feed.xml",
    "application/rss+xml",
    {
      lookup: PUBLIC_DNS,
      retryDelayMs: 0,
      requestFn: async (req) => {
        attempts += 1;
        observedTimeout = req.timeoutMs;
        observedConnection = req.headers.Connection ?? "";
        if (attempts === 1) {
          throw new Error("socket hang up");
        }
        return { statusCode: 200, headers: {}, body: "<rss/>" };
      },
    }
  );

  assert.equal(body, "<rss/>");
  assert.equal(attempts, 2);
  assert.equal(observedTimeout, 15000);
  assert.equal(observedConnection, "close");
});

test("fetchTextWithLimit retries transient HTTP 503 and skips retry on HTTP 404", async () => {
  let retryAttempts = 0;
  const okBody = await fetchTextWithLimit(
    "https://example.com/busy.xml",
    "application/rss+xml",
    {
      lookup: PUBLIC_DNS,
      retryDelayMs: 0,
      requestFn: async () => {
        retryAttempts += 1;
        if (retryAttempts === 1) {
          return { statusCode: 503, headers: {}, body: "unavailable" };
        }
        return { statusCode: 200, headers: {}, body: "<feed/>" };
      },
    }
  );
  assert.equal(okBody, "<feed/>");
  assert.equal(retryAttempts, 2);

  let notFoundAttempts = 0;
  await assert.rejects(
    () =>
      fetchTextWithLimit("https://example.com/missing.xml", "application/rss+xml", {
        lookup: PUBLIC_DNS,
        retryDelayMs: 0,
        requestFn: async () => {
          notFoundAttempts += 1;
          return { statusCode: 404, headers: {}, body: "missing" };
        },
      }),
    /HTTP 404/
  );
  assert.equal(notFoundAttempts, 1);
});
