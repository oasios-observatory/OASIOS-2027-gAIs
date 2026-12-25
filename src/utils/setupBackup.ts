import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version.ts";
import {
  buildSourceGovernanceBackup,
  parseSourceGovernanceBackup,
  type SourceGovernanceBackupFile,
} from "./sourceGovernanceBackup.ts";
import type {
  FeedCategory,
  FeedSourceItem,
  SourceGovernanceOverride,
} from "../types";

export const SETUP_BACKUP_SCHEMA = "oasios-setup-bundle-v1";
export const ALL_FEEDS_BACKUP_FORMAT = "oasios-feeds-backup";
export const CUSTOM_FEEDS_BACKUP_FORMAT = "oasios-custom-feeds-backup";

const VALID_FEED_CATEGORIES: readonly FeedCategory[] = [
  "Tech Company Blogs",
  "Research Labs",
  "Tech & AI News",
  "Academic & Preprints",
  "All Rights Reserved",
  "Custom Feeds",
];

export interface FeedBackupEntry {
  name: string;
  url: string;
  description?: string;
  category?: FeedCategory;
  kind?: FeedSourceItem["kind"];
  source_slug?: string;
  enabled?: boolean;
  builtin?: boolean;
}

export interface FeedsBackupFile {
  format: typeof ALL_FEEDS_BACKUP_FORMAT | typeof CUSTOM_FEEDS_BACKUP_FORMAT;
  version: 1;
  scope?: "all" | "custom";
  exported_at: string;
  feeds: FeedBackupEntry[];
}

export interface SetupBundleCounts {
  experiments: number;
  parameter_sets: number;
  scenarios: number;
  validation_records: number;
  signals: number;
  feeds: number;
  source_governance_overrides: number;
}

export interface OasiosSetupBundleV1 {
  schema_version: typeof SETUP_BACKUP_SCHEMA;
  exported_at: string;
  app_revision: string;
  engine_version: string;
  counts: SetupBundleCounts;
  database: Record<string, unknown>;
  feeds: FeedsBackupFile;
  source_governance: SourceGovernanceBackupFile;
}

export interface ParsedSetupBundle {
  schemaVersion: string;
  exportedAt: string | null;
  appRevision: string | null;
  database: Record<string, unknown> | null;
  feeds: FeedBackupEntry[];
  feedsInvalidCount: number;
  governanceOverrides: SourceGovernanceOverride[];
  governanceSkippedCount: number;
}

export function isSafeFeedUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeFeedUrlKey(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    parsed.hash = "";
    const normalizedPath = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${normalizedPath}${parsed.search}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export function buildFeedsBackup(
  feeds: FeedSourceItem[],
  scope: "all" | "custom" = "all",
  exportedAt = new Date().toISOString(),
): FeedsBackupFile {
  const list = scope === "custom" ? feeds.filter((f) => !f.builtin) : feeds;
  return {
    format: scope === "all" ? ALL_FEEDS_BACKUP_FORMAT : CUSTOM_FEEDS_BACKUP_FORMAT,
    version: 1,
    ...(scope === "all" ? { scope: "all" as const } : {}),
    exported_at: exportedAt,
    feeds: list.map((f) => ({
      name: f.name,
      url: f.url,
      category: f.category,
      ...(scope === "all"
        ? {
            kind: f.kind,
            ...(f.source_slug ? { source_slug: f.source_slug } : {}),
            builtin: Boolean(f.builtin),
          }
        : {}),
      ...(f.description ? { description: f.description } : {}),
      enabled: f.enabled,
    })),
  };
}

export function parseFeedsBackupValue(parsed: unknown): {
  entries: FeedBackupEntry[];
  invalidCount: number;
} {
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { feeds?: unknown }).feeds)
      ? (parsed as { feeds: unknown[] }).feeds
      : null;

  if (!list) {
    throw new Error(
      "Invalid feeds backup: expected an OASIOS feeds backup JSON object or an array of feeds.",
    );
  }

  const entries: FeedBackupEntry[] = [];
  let invalidCount = 0;

  for (const item of list) {
    if (!item || typeof item !== "object") {
      invalidCount += 1;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!name || !isSafeFeedUrl(url)) {
      invalidCount += 1;
      continue;
    }
    const description =
      typeof rec.description === "string" && rec.description.trim()
        ? rec.description.trim()
        : undefined;
    const category =
      typeof rec.category === "string" &&
      (VALID_FEED_CATEGORIES as readonly string[]).includes(rec.category)
        ? (rec.category as FeedCategory)
        : undefined;
    const enabled = typeof rec.enabled === "boolean" ? rec.enabled : true;
    entries.push({ name, url, description, category, enabled });
  }

  return { entries, invalidCount };
}

export function parseFeedsBackup(rawText: string): {
  entries: FeedBackupEntry[];
  invalidCount: number;
} {
  return parseFeedsBackupValue(JSON.parse(rawText) as unknown);
}

export function buildSetupBundle(input: {
  database: Record<string, unknown>;
  feeds: FeedSourceItem[];
  sourceGovernanceOverrides: SourceGovernanceOverride[];
  exportedAt?: string;
}): OasiosSetupBundleV1 {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const feedsBackup = buildFeedsBackup(input.feeds, "all", exportedAt);
  const governanceBackup = buildSourceGovernanceBackup(
    input.sourceGovernanceOverrides,
    exportedAt,
  );
  const dbArrayLen = (key: string) => {
    const v = input.database[key];
    return Array.isArray(v) ? v.length : 0;
  };
  return {
    schema_version: SETUP_BACKUP_SCHEMA,
    exported_at: exportedAt,
    app_revision: APP_REVISION,
    engine_version: ENGINE_COMPAT_VERSION,
    counts: {
      experiments: dbArrayLen("experiments"),
      parameter_sets: dbArrayLen("parameterSets"),
      scenarios: dbArrayLen("scenarios"),
      validation_records: dbArrayLen("validationRecords"),
      signals: dbArrayLen("signals"),
      feeds: feedsBackup.feeds.length,
      source_governance_overrides: governanceBackup.override_count,
    },
    database: input.database,
    feeds: feedsBackup,
    source_governance: governanceBackup,
  };
}

export function parseSetupBundle(rawText: string): ParsedSetupBundle {
  const parsed = JSON.parse(rawText) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid setup bundle: expected an OASIOS setup bundle JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schema_version !== SETUP_BACKUP_SCHEMA) {
    throw new Error(
      `Unsupported setup bundle schema "${String(obj.schema_version ?? "")}". Expected "${SETUP_BACKUP_SCHEMA}".`,
    );
  }

  const database =
    obj.database && typeof obj.database === "object" && !Array.isArray(obj.database)
      ? (obj.database as Record<string, unknown>)
      : null;

  let feeds: FeedBackupEntry[] = [];
  let feedsInvalidCount = 0;
  if (obj.feeds !== undefined && obj.feeds !== null) {
    const parsedFeeds = parseFeedsBackupValue(obj.feeds);
    feeds = parsedFeeds.entries;
    feedsInvalidCount = parsedFeeds.invalidCount;
  }

  let governanceOverrides: SourceGovernanceOverride[] = [];
  let governanceSkippedCount = 0;
  if (obj.source_governance !== undefined && obj.source_governance !== null) {
    const parsedGov = parseSourceGovernanceBackup(JSON.stringify(obj.source_governance));
    governanceOverrides = parsedGov.overrides;
    governanceSkippedCount = parsedGov.skipped.length;
  }

  return {
    schemaVersion: SETUP_BACKUP_SCHEMA,
    exportedAt: typeof obj.exported_at === "string" ? obj.exported_at : null,
    appRevision: typeof obj.app_revision === "string" ? obj.app_revision : null,
    database,
    feeds,
    feedsInvalidCount,
    governanceOverrides,
    governanceSkippedCount,
  };
}

export function partitionIncomingFeeds(
  incoming: FeedBackupEntry[],
  existingFeeds: Array<Pick<FeedSourceItem, "url">>,
): { toImport: FeedBackupEntry[]; duplicatesSkipped: number } {
  const seen = new Set(existingFeeds.map((f) => normalizeFeedUrlKey(f.url)));
  const toImport: FeedBackupEntry[] = [];
  let duplicatesSkipped = 0;
  for (const entry of incoming) {
    const key = normalizeFeedUrlKey(entry.url);
    if (seen.has(key)) {
      duplicatesSkipped += 1;
      continue;
    }
    seen.add(key);
    toImport.push(entry);
  }
  return { toImport, duplicatesSkipped };
}
