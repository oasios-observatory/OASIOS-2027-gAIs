import connectors from "../config/dvl/source_connectors_v1.json" with { type: "json" };
import { createHash } from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import { evidenceTime } from "./evidenceTime.ts";
import type { FeedSourceRecord } from "./feedConnectors.ts";
import type { ScheduledDigest } from "./scheduledCollector.ts";
import type { SourcePanelV1 } from "./sourcePanel.ts";

export interface SourceAttempt {
  schema_version: "dvl-source-attempt-v1";
  run_id: string;
  feed_id: string;
  panel_sha256: string;
  started_at: string;
  completed_at: string;
  recorded_at: string;
  status: "ok" | "error" | "skipped";
  fetched: number;
  digest_sha256?: string;
  attempt_sha256: string;
}

type AttemptInput = Omit<SourceAttempt, "schema_version" | "attempt_sha256">;
const sha = (data: unknown) => createHash("sha256").update(canonicalJson(data)).digest("hex");
const validHash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function isPanelFeed(feed: FeedSourceRecord, panel: SourcePanelV1) {
  const domain = panel.sources.find(s => s.feed_id === feed.id)?.root_domain;
  if (!domain || !feed.builtin || !URL.canParse(feed.url)) return false;
  const pin = connectors[feed.id as keyof typeof connectors];
  if (!pin || pin.kind !== feed.kind || pin.url_sha256 !== createHash("sha256").update(feed.url).digest("hex")) {
    return false;
  }
  const url = new URL(feed.url);
  return url.protocol === "https:" && (url.hostname === domain || url.hostname.endsWith("." + domain));
}

export function createSourceAttempt(input: AttemptInput): SourceAttempt {
  const { run_id, feed_id, panel_sha256, status, fetched, started_at, completed_at, recorded_at,
    digest_sha256 } = input;
  const times = [started_at, completed_at, recorded_at].map(t => evidenceTime(t));
  if (![run_id, feed_id].every(id => typeof id === "string" && id.trim() && id === id.trim()) ||
      !validHash(panel_sha256) || (digest_sha256 !== undefined && !validHash(digest_sha256)) ||
      !["ok", "error", "skipped"].includes(status) || !Number.isSafeInteger(fetched) || fetched < 0 ||
      !recorded_at || !times.every(Number.isFinite) || times[0] > times[1] || times[1] > times[2]) {
    throw Error("Invalid source attempt");
  }
  const body = { schema_version: "dvl-source-attempt-v1" as const, run_id, feed_id, panel_sha256,
    status, fetched, started_at, completed_at, recorded_at, ...(digest_sha256 ? { digest_sha256 } : {}) };
  return { ...body, attempt_sha256: sha(body) };
}

export function validateSourceAttempt(value: unknown): SourceAttempt {
  if (!value || typeof value !== "object") throw Error("Invalid source attempt");
  const attempt = createSourceAttempt(value as AttemptInput);
  if (canonicalJson(value) !== canonicalJson(attempt)) throw Error("Source attempt integrity mismatch");
  return attempt;
}

export function verifyDigest(digest: ScheduledDigest, panelHash: string) {
  const { digest_sha256, ...body } = digest;
  const start = evidenceTime(body.started_at);
  const end = evidenceTime(body.completed_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) throw Error("Invalid digest timestamps");
  if (body.schema_version !== "oasios-scheduled-digest-v1" || body.panel_sha256 !== panelHash ||
      digest_sha256 !== sha(body) || !Array.isArray(body.source_statuses)) {
    throw Error("Invalid collection digest or panel");
  }
  return body.source_statuses;
}

export function scheduledAttempts(digest: ScheduledDigest, feeds: FeedSourceRecord[],
  panel: SourcePanelV1, panelHash: string, recordedAt: string) {
  const statuses = verifyDigest(digest, panelHash);
  if (digest.panel_version !== panel.panel_version || evidenceTime(digest.completed_at) > evidenceTime(recordedAt)) {
    throw Error("Invalid digest panel or recording time");
  }
  const byId = new Map(feeds.map(f => [f.id, f]));
  const seen = new Set<string>();
  return statuses.flatMap(row => {
    const feed = byId.get(row.feed_id);
    if (!feed || seen.has(row.feed_id)) throw Error("Unknown or duplicate digest feed");
    seen.add(row.feed_id);
    if (!isPanelFeed(feed, panel)) return [];
    if ((!feed.enabled && row.status !== "skipped") || !row.started_at ||
        evidenceTime(row.started_at) < evidenceTime(digest.started_at) ||
        evidenceTime(row.recorded_at) > evidenceTime(digest.completed_at)) throw Error("Invalid collection timing or feed state");
    return [createSourceAttempt({
      run_id: digest.run_id, feed_id: feed.id, panel_sha256: panelHash, status: row.status,
      fetched: row.fetched, started_at: row.started_at, completed_at: row.recorded_at,
      recorded_at: recordedAt, digest_sha256: digest.digest_sha256,
    })];
  });
}

export function selectSourceAttempts(rows: SourceAttempt[], panel: SourcePanelV1,
  panelHash: string, startMs: number, cutoffMs: number) {
  const ids = new Set(panel.sources.map(s => s.feed_id));
  const unique = new Map<string, SourceAttempt>();
  for (const raw of rows) {
    const row = validateSourceAttempt(raw);
    if (!ids.has(row.feed_id) || row.panel_sha256 !== panelHash ||
        evidenceTime(row.started_at) < startMs || evidenceTime(row.recorded_at) > cutoffMs) continue;
    const key = JSON.stringify([row.run_id, row.feed_id]);
    const prior = unique.get(key);
    if (prior && prior.attempt_sha256 !== row.attempt_sha256) throw Error("Conflicting source attempts");
    unique.set(key, row);
  }
  return [...unique.values()].sort((a, b) => a.attempt_sha256.localeCompare(b.attempt_sha256));
}
