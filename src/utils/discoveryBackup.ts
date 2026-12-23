import type { Doc } from "./discovery";

export const DISCOVERY_BACKUP_SCHEMA_VERSION = "oasios-discovery-backup-v1" as const;

export interface DiscoveryWatchItem {
  query: string;
  source: string;
  page: number;
  hours: number;
  last: number;
}

export interface DiscoveryWorkspaceState {
  docs: Doc[];
  watch: DiscoveryWatchItem[];
  log: string[];
  links: Record<string, string>;
  notes: Record<string, Record<string, string>>;
}

export interface DiscoveryBackupPayload {
  schema_version: typeof DISCOVERY_BACKUP_SCHEMA_VERSION;
  exported_at: string;
  scope: string;
  state: DiscoveryWorkspaceState;
  digest: Record<string, unknown> | null;
  query: string;
  cutoff: string;
  results?: unknown[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateWatchItem(item: unknown): item is DiscoveryWatchItem {
  if (!isPlainObject(item)) return false;
  return (
    typeof item.query === "string" &&
    typeof item.source === "string" &&
    typeof item.page === "number" &&
    Number.isFinite(item.page) &&
    typeof item.hours === "number" &&
    Number.isFinite(item.hours) &&
    typeof item.last === "number" &&
    Number.isFinite(item.last)
  );
}

function normalizeStringRecord(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

function normalizeNotes(raw: unknown): Record<string, Record<string, string>> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, Record<string, string>> = {};
  for (const [docId, entry] of Object.entries(raw)) {
    if (isPlainObject(entry)) {
      out[docId] = normalizeStringRecord(entry);
    }
  }
  return out;
}

function normalizeState(raw: unknown): DiscoveryWorkspaceState {
  if (!isPlainObject(raw)) {
    throw new Error("Backup is missing a valid 'state' object.");
  }
  const docs = Array.isArray(raw.docs)
    ? raw.docs.filter((d): d is Doc => isPlainObject(d) && typeof d.id === "string" && typeof d.title === "string")
    : [];
  const watch = Array.isArray(raw.watch) ? raw.watch.filter(validateWatchItem) : [];
  const log = Array.isArray(raw.log)
    ? raw.log.filter((item): item is string => typeof item === "string")
    : [];
  const links = normalizeStringRecord(raw.links);
  const notes = normalizeNotes(raw.notes);
  return { docs, watch, log, links, notes };
}

export function buildDiscoveryBackup(input: {
  scope: string;
  state: DiscoveryWorkspaceState;
  digest: Record<string, unknown> | null;
  query: string;
  cutoff: string;
  results?: unknown[];
}): DiscoveryBackupPayload {
  return {
    schema_version: DISCOVERY_BACKUP_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    scope: input.scope,
    state: input.state,
    digest: input.digest,
    query: input.query,
    cutoff: input.cutoff,
    ...(input.results ? { results: input.results } : {}),
  };
}

export function parseDiscoveryBackup(rawJson: string): {
  schemaVersion: string;
  state: DiscoveryWorkspaceState;
  digest: Record<string, unknown> | null;
  query: string;
  cutoff: string;
} {
  if (typeof rawJson !== "string" || !rawJson.trim()) {
    throw new Error("Backup file is empty.");
  }
  if (rawJson.length > 20 * 1024 * 1024) {
    throw new Error("Backup file exceeds the 20 MB browser import limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Backup file is not valid JSON.");
  }
  if (!isPlainObject(parsed)) {
    throw new Error("Backup JSON root must be an object.");
  }
  if (
    parsed.schema_version !== undefined &&
    parsed.schema_version !== DISCOVERY_BACKUP_SCHEMA_VERSION
  ) {
    throw new Error(`Unsupported discovery backup schema: ${String(parsed.schema_version)}.`);
  }

  const state = normalizeState(parsed.state);
  const digest = isPlainObject(parsed.digest) ? parsed.digest : null;
  const query = typeof parsed.query === "string" ? parsed.query.slice(0, 512) : "";
  const cutoff = typeof parsed.cutoff === "string" ? parsed.cutoff.slice(0, 32) : "";

  return {
    schemaVersion:
      typeof parsed.schema_version === "string"
        ? parsed.schema_version
        : "legacy-v0",
    state,
    digest,
    query,
    cutoff,
  };
}
