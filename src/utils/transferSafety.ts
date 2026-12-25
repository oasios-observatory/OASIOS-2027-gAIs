import type { StorageMode } from "../services/localWorkspaceStore.ts";

export interface StorageBoundaryInfo {
  id: string;
  label: string;
  location: string;
  includedInJsonBackup: string;
  notes: string;
}

export const STORAGE_BOUNDARIES: readonly StorageBoundaryInfo[] = [
  {
    id: "server_json",
    label: "Local Server JSON Store",
    location: "data/processed/oasios_store.json",
    includedInJsonBackup: "Yes (when signed out / local server)",
    notes: "Single atomic snapshot store; missing storage initializes from data/seed.",
  },
  {
    id: "indexed_db",
    label: "Browser IndexedDB",
    location: "oasios_observatory_local_v1",
    includedInJsonBackup: "Workspace records yes; Discovery separate",
    notes: "Per-record local storage for signed-in Local-First mode plus Discovery inbox/digests.",
  },
  {
    id: "firestore",
    label: "Firebase Firestore",
    location: "Optional manual cloud backup",
    includedInJsonBackup: "Workspace records only (manual Push/Pull)",
    notes: "Zero automatic sync in Local-First mode; Discovery data is not synced to Firestore.",
  },
  {
    id: "sqlite",
    label: "External SQLite Archive",
    location: "CLI scripts/research.ts",
    includedInJsonBackup: "Separate offline archive",
    notes: "Used for portable research packages and offline replay; never auto-migrated.",
  },
  {
    id: "cli_ledgers",
    label: "CLI Forecast Ledger & Packages",
    location: "forecastRegistry.ts JSONL & manifests",
    includedInJsonBackup: "No (CLI-only, hash-chained)",
    notes: "Append-only prospective forecast registry; no browser HTTP API exposes these files.",
  },
];

export const TRANSFER_OMISSIONS: readonly string[] = [
  "Feeds and Source Governance verification overrides are omitted from standalone oasios-db-bundle files — use the Complete Setup Backup bundle or individual JSON controls above.",
  "Browser Discovery inbox, watchlists, translations, review notes, and digest snapshots (use Discovery's own JSON backup).",
  "Browser cached analysis artifacts (re-run Simulation Lab / Time-Series after restoring).",
  "External SQLite research archives and CLI forecast-registry JSONL ledgers.",
];

export function describeTransferDestination(
  hasUser: boolean,
  storageMode: StorageMode,
): { label: string; detail: string; writesCloudDirectly: boolean } {
  if (!hasUser) {
    return {
      label: "Local Server Store",
      detail: "Additive merge into data/processed/oasios_store.json (existing IDs preserved, duplicates skipped).",
      writesCloudDirectly: false,
    };
  }
  if (storageMode === "local") {
    return {
      label: "Local-First Browser IndexedDB",
      detail: "Additive merge into this browser's IndexedDB workspace only (zero Firestore writes until you click Push).",
      writesCloudDirectly: false,
    };
  }
  return {
    label: "Cloud Sync Workspace (IndexedDB + manual Push)",
    detail: "Merges into IndexedDB locally first; use Push to Firestore to mirror additions to cloud storage.",
    writesCloudDirectly: false,
  };
}

/**
 * Computes a lightweight deterministic fingerprint for a transfer preview context.
 * Changing the bundle, scope, destination, or existing workspace records invalidates the preview.
 */
export function computeTransferContextFingerprint(input: {
  destinationKey: string;
  scope: string;
  filename: string | null;
  bundleSizeChars: number;
  bundleSnippet: string;
  existingIds: {
    experiments: string[];
    parameterSets: string[];
    scenarios: string[];
    signals: string[];
    validationRecords: string[];
  };
}): string {
  const canonical = JSON.stringify({
    d: input.destinationKey,
    s: input.scope,
    f: input.filename ?? "",
    n: input.bundleSizeChars,
    p: input.bundleSnippet,
    c: [
      input.existingIds.experiments.length,
      input.existingIds.parameterSets.length,
      input.existingIds.scenarios.length,
      input.existingIds.signals.length,
      input.existingIds.validationRecords.length,
    ],
    e: [...input.existingIds.experiments].sort(),
    ps: [...input.existingIds.parameterSets].sort(),
    sc: [...input.existingIds.scenarios].sort(),
    sg: [...input.existingIds.signals].sort(),
    vr: [...input.existingIds.validationRecords].sort(),
  });
  // Simple FNV-1a 32-bit hash for browser-safe synchronous stale-preview detection
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `tx-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
