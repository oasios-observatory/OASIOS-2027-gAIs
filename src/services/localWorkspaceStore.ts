import type { WorkspaceSnapshot } from "./firestoreOasios";
import {
  canUseIndexedDb,
  IDB_LEGACY_WORKSPACES_STORE,
  IDB_WORKSPACE_META_STORE,
  IDB_WORKSPACE_RECORDS_STORE,
  openLocalDb,
} from "./localIndexedDb";

export type StorageMode = "local" | "cloud";

export const STORAGE_MODE_KEY = "oasios_storage_mode_v1";
const LS_WORKSPACE_PREFIX = "oasios_local_workspace_v1:";

export type WorkspaceCollectionName = keyof WorkspaceSnapshot;

export const WORKSPACE_COLLECTIONS: WorkspaceCollectionName[] = [
  "experiments",
  "parameterSets",
  "scenarios",
  "validationRecords",
  "signals",
  "feeds",
  "quantitativeObservations",
  "foresightScorecards",
  "calibrationReports",
  "sourceGovernanceOverrides",
];

export interface LocalWorkspaceEnvelope {
  uid: string;
  snapshot: WorkspaceSnapshot;
  updatedAt: string;
  pendingCloudSync: boolean;
  lastCloudSyncAt: string | null;
  backend: "indexeddb" | "localstorage" | "memory";
}

interface WorkspaceMetaRow {
  uid: string;
  schemaVersion: 2;
  updatedAt: string;
  pendingCloudSync: boolean;
  lastCloudSyncAt: string | null;
  counts: Record<WorkspaceCollectionName, number>;
}

interface WorkspaceRecordRow {
  key: string;
  uid: string;
  collection: WorkspaceCollectionName;
  scopeKey: string;
  recordId: string;
  order: number;
  fingerprint: string;
  data: unknown;
}

export interface StorageNotice {
  level: "info" | "warning" | "error";
  message: string;
  upgradeUrl?: string;
}

const memoryCache = new Map<string, LocalWorkspaceEnvelope>();
const recordFingerprintsCache = new Map<string, Map<string, string>>();
const noticeListeners = new Set<(notice: StorageNotice | null) => void>();

export function subscribeStorageNotice(
  listener: (notice: StorageNotice | null) => void,
): () => void {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
}

export function emitStorageNotice(notice: StorageNotice | null): void {
  for (const listener of noticeListeners) {
    listener(notice);
  }
}

export function getStorageMode(): StorageMode {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return "local";
    }
    const raw = window.localStorage.getItem(STORAGE_MODE_KEY);
    return raw === "cloud" ? "cloud" : "local";
  } catch {
    return "local";
  }
}

export function setStorageMode(mode: StorageMode): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_MODE_KEY, mode);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function isLocalFirstMode(): boolean {
  return getStorageMode() === "local";
}

export function emptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    experiments: [],
    parameterSets: [],
    scenarios: [],
    validationRecords: [],
    signals: [],
    feeds: [],
    quantitativeObservations: [],
    foresightScorecards: [],
    calibrationReports: [],
    sourceGovernanceOverrides: [],
  };
}

export function getWorkspaceRecordId(
  collection: WorkspaceCollectionName,
  item: unknown,
  fallbackIndex: number,
): string {
  if (item && typeof item === "object") {
    const rec = item as Record<string, unknown>;
    if (collection === "calibrationReports" && typeof rec.filename === "string" && rec.filename) {
      return rec.filename;
    }
    if (
      collection === "sourceGovernanceOverrides" &&
      typeof rec.slug === "string" &&
      rec.slug
    ) {
      return rec.slug;
    }
    if (typeof rec.id === "string" && rec.id) {
      return rec.id;
    }
    if (typeof rec.filename === "string" && rec.filename) {
      return rec.filename;
    }
    if (typeof rec.slug === "string" && rec.slug) {
      return rec.slug;
    }
  }
  return `__idx_${fallbackIndex}`;
}

function makeRecordKey(
  uid: string,
  collection: WorkspaceCollectionName,
  recordId: string,
): string {
  return `${uid}::${collection}::${recordId}`;
}

function makeScopeKey(uid: string, collection: WorkspaceCollectionName): string {
  return `${uid}::${collection}`;
}

export function buildRecordFingerprint(data: unknown, order: number): string {
  return `${order}:${JSON.stringify(data)}`;
}

export interface SnapshotDiffResult {
  upserts: WorkspaceRecordRow[];
  deletes: string[];
  nextFingerprints: Map<string, string>;
  counts: Record<WorkspaceCollectionName, number>;
}

export function diffSnapshotRecords(
  uid: string,
  prevFingerprints: Map<string, string> | undefined,
  snapshot: WorkspaceSnapshot,
): SnapshotDiffResult {
  const upserts: WorkspaceRecordRow[] = [];
  const nextFingerprints = new Map<string, string>();
  const counts = {} as Record<WorkspaceCollectionName, number>;

  for (const collection of WORKSPACE_COLLECTIONS) {
    const rawItems = snapshot[collection];
    const items = Array.isArray(rawItems) ? rawItems : [];
    counts[collection] = items.length;
    const scopeKey = makeScopeKey(uid, collection);
    const seenIds = new Set<string>();

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      let recordId = getWorkspaceRecordId(collection, item, i);
      if (seenIds.has(recordId)) {
        recordId = `${recordId}#${i}`;
      }
      seenIds.add(recordId);

      const key = makeRecordKey(uid, collection, recordId);
      const fingerprint = buildRecordFingerprint(item, i);
      nextFingerprints.set(key, fingerprint);

      if (!prevFingerprints || prevFingerprints.get(key) !== fingerprint) {
        upserts.push({
          key,
          uid,
          collection,
          scopeKey,
          recordId,
          order: i,
          fingerprint,
          data: item,
        });
      }
    }
  }

  const deletes: string[] = [];
  if (prevFingerprints) {
    for (const key of prevFingerprints.keys()) {
      if (!nextFingerprints.has(key)) {
        deletes.push(key);
      }
    }
  }

  return { upserts, deletes, nextFingerprints, counts };
}

function cloneSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  try {
    return JSON.parse(JSON.stringify(snapshot)) as WorkspaceSnapshot;
  } catch {
    return {
      experiments: [...snapshot.experiments],
      parameterSets: [...snapshot.parameterSets],
      scenarios: [...snapshot.scenarios],
      validationRecords: [...snapshot.validationRecords],
      signals: [...snapshot.signals],
      feeds: [...snapshot.feeds],
      quantitativeObservations: [...(snapshot.quantitativeObservations ?? [])],
      foresightScorecards: [...(snapshot.foresightScorecards ?? [])],
      calibrationReports: [...(snapshot.calibrationReports ?? [])],
      sourceGovernanceOverrides: [...(snapshot.sourceGovernanceOverrides ?? [])],
    };
  }
}

export function assembleSnapshotFromRecordRows(
  rows: Array<{
    key: string;
    collection: WorkspaceCollectionName;
    order: number;
    fingerprint: string;
    data: unknown;
  }>,
): { snapshot: WorkspaceSnapshot; fingerprints: Map<string, string> } {
  const buckets: Record<WorkspaceCollectionName, Array<{ order: number; data: unknown }>> = {
    experiments: [],
    parameterSets: [],
    scenarios: [],
    validationRecords: [],
    signals: [],
    feeds: [],
    quantitativeObservations: [],
    foresightScorecards: [],
    calibrationReports: [],
    sourceGovernanceOverrides: [],
  };
  const fingerprints = new Map<string, string>();

  for (const row of rows) {
    if (WORKSPACE_COLLECTIONS.includes(row.collection)) {
      buckets[row.collection].push({ order: row.order ?? 0, data: row.data });
      fingerprints.set(row.key, row.fingerprint ?? buildRecordFingerprint(row.data, row.order ?? 0));
    }
  }

  const snapshot = emptyWorkspaceSnapshot();
  for (const collection of WORKSPACE_COLLECTIONS) {
    buckets[collection].sort((a, b) => a.order - b.order);
    (snapshot as unknown as Record<WorkspaceCollectionName, unknown[]>)[collection] =
      buckets[collection].map((entry) => entry.data);
  }

  return { snapshot, fingerprints };
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function idbGetV2(uid: string): Promise<LocalWorkspaceEnvelope | null> {
  const db = await openLocalDb();

  // Check v2 metadata first
  const meta = await new Promise<WorkspaceMetaRow | undefined>((resolve, reject) => {
    const tx = db.transaction(IDB_WORKSPACE_META_STORE, "readonly");
    const req = tx.objectStore(IDB_WORKSPACE_META_STORE).get(uid);
    req.onsuccess = () => resolve(req.result as WorkspaceMetaRow | undefined);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB meta read failed"));
  });

  if (meta) {
    const rows = await new Promise<WorkspaceRecordRow[]>((resolve, reject) => {
      const tx = db.transaction(IDB_WORKSPACE_RECORDS_STORE, "readonly");
      const index = tx.objectStore(IDB_WORKSPACE_RECORDS_STORE).index("uid");
      const req = index.getAll(uid);
      req.onsuccess = () => resolve((req.result as WorkspaceRecordRow[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB records read failed"));
    });

    const { snapshot, fingerprints } = assembleSnapshotFromRecordRows(rows);
    recordFingerprintsCache.set(uid, fingerprints);
    return {
      uid,
      snapshot,
      updatedAt: meta.updatedAt,
      pendingCloudSync: meta.pendingCloudSync,
      lastCloudSyncAt: meta.lastCloudSyncAt,
      backend: "indexeddb",
    };
  }

  // Transparent one-time migration from legacy v1 monolithic record
  const legacy = await new Promise<LocalWorkspaceEnvelope | undefined>((resolve, reject) => {
    const tx = db.transaction(IDB_LEGACY_WORKSPACES_STORE, "readonly");
    const req = tx.objectStore(IDB_LEGACY_WORKSPACES_STORE).get(uid);
    req.onsuccess = () => resolve(req.result as LocalWorkspaceEnvelope | undefined);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB legacy read failed"));
  });

  if (!legacy || !legacy.snapshot) {
    return null;
  }

  const migrated: LocalWorkspaceEnvelope = {
    uid,
    snapshot: cloneSnapshot(legacy.snapshot),
    updatedAt: legacy.updatedAt || new Date().toISOString(),
    pendingCloudSync: Boolean(legacy.pendingCloudSync),
    lastCloudSyncAt: legacy.lastCloudSyncAt ?? null,
    backend: "indexeddb",
  };

  await idbWriteV2(migrated, undefined, true);
  return migrated;
}

async function idbWriteV2(
  envelope: LocalWorkspaceEnvelope,
  prevFingerprints: Map<string, string> | undefined,
  deleteLegacyBlob = false,
): Promise<void> {
  const db = await openLocalDb();
  const diff = diffSnapshotRecords(envelope.uid, prevFingerprints, envelope.snapshot);
  const meta: WorkspaceMetaRow = {
    uid: envelope.uid,
    schemaVersion: 2,
    updatedAt: envelope.updatedAt,
    pendingCloudSync: envelope.pendingCloudSync,
    lastCloudSyncAt: envelope.lastCloudSyncAt,
    counts: diff.counts,
  };

  const storeNames = deleteLegacyBlob
    ? [IDB_WORKSPACE_META_STORE, IDB_WORKSPACE_RECORDS_STORE, IDB_LEGACY_WORKSPACES_STORE]
    : [IDB_WORKSPACE_META_STORE, IDB_WORKSPACE_RECORDS_STORE];

  const tx = db.transaction(storeNames, "readwrite");
  const recordStore = tx.objectStore(IDB_WORKSPACE_RECORDS_STORE);
  const metaStore = tx.objectStore(IDB_WORKSPACE_META_STORE);

  for (const key of diff.deletes) {
    recordStore.delete(key);
  }
  for (const row of diff.upserts) {
    recordStore.put(row);
  }
  metaStore.put(meta);

  if (deleteLegacyBlob) {
    tx.objectStore(IDB_LEGACY_WORKSPACES_STORE).delete(envelope.uid);
  }

  await txDone(tx);
  recordFingerprintsCache.set(envelope.uid, diff.nextFingerprints);
}

async function idbDeleteV2(uid: string): Promise<void> {
  const db = await openLocalDb();
  const existingKeys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const tx = db.transaction(IDB_WORKSPACE_RECORDS_STORE, "readonly");
    const index = tx.objectStore(IDB_WORKSPACE_RECORDS_STORE).index("uid");
    const req = index.getAllKeys(uid);
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB key read failed"));
  });

  const tx = db.transaction(
    [IDB_WORKSPACE_META_STORE, IDB_WORKSPACE_RECORDS_STORE, IDB_LEGACY_WORKSPACES_STORE],
    "readwrite",
  );
  const recordStore = tx.objectStore(IDB_WORKSPACE_RECORDS_STORE);
  for (const key of existingKeys) {
    recordStore.delete(key);
  }
  tx.objectStore(IDB_WORKSPACE_META_STORE).delete(uid);
  tx.objectStore(IDB_LEGACY_WORKSPACES_STORE).delete(uid);
  await txDone(tx);
}

function lsGet(uid: string): LocalWorkspaceEnvelope | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LS_WORKSPACE_PREFIX + uid);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalWorkspaceEnvelope;
    if (!parsed || typeof parsed !== "object" || !parsed.snapshot) return null;
    return { ...parsed, backend: "localstorage" };
  } catch {
    return null;
  }
}

function lsPut(envelope: LocalWorkspaceEnvelope): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    window.localStorage.setItem(
      LS_WORKSPACE_PREFIX + envelope.uid,
      JSON.stringify({ ...envelope, backend: "localstorage" }),
    );
    return true;
  } catch {
    return false;
  }
}

function lsDelete(uid: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.removeItem(LS_WORKSPACE_PREFIX + uid);
  } catch {
    // Ignore
  }
}

export async function readLocalWorkspace(
  uid: string,
): Promise<LocalWorkspaceEnvelope | null> {
  const cached = memoryCache.get(uid);
  if (cached) return cached;

  if (canUseIndexedDb()) {
    try {
      const fromIdb = await idbGetV2(uid);
      if (fromIdb) {
        memoryCache.set(uid, fromIdb);
        return fromIdb;
      }
    } catch {
      // Fall through to localStorage fallback
    }
  }

  const fromLs = lsGet(uid);
  if (fromLs) {
    memoryCache.set(uid, fromLs);
    if (canUseIndexedDb()) {
      try {
        await idbWriteV2({ ...fromLs, backend: "indexeddb" }, undefined, true);
        fromLs.backend = "indexeddb";
        lsDelete(uid);
      } catch {
        // Keep localStorage fallback if IndexedDB write fails
      }
    }
    return fromLs;
  }

  return null;
}

export async function writeLocalWorkspace(
  uid: string,
  snapshot: WorkspaceSnapshot,
  meta?: {
    pendingCloudSync?: boolean;
    lastCloudSyncAt?: string | null;
  },
): Promise<LocalWorkspaceEnvelope> {
  const prev = memoryCache.get(uid);
  const envelope: LocalWorkspaceEnvelope = {
    uid,
    snapshot: cloneSnapshot(snapshot),
    updatedAt: new Date().toISOString(),
    pendingCloudSync: meta?.pendingCloudSync ?? prev?.pendingCloudSync ?? false,
    lastCloudSyncAt:
      meta?.lastCloudSyncAt !== undefined
        ? meta.lastCloudSyncAt
        : (prev?.lastCloudSyncAt ?? null),
    backend: "memory",
  };

  if (canUseIndexedDb()) {
    try {
      const prevFingerprints = recordFingerprintsCache.get(uid);
      await idbWriteV2({ ...envelope, backend: "indexeddb" }, prevFingerprints, !prevFingerprints);
      envelope.backend = "indexeddb";
      memoryCache.set(uid, envelope);
      return envelope;
    } catch {
      // Fall through to localStorage fallback
    }
  }

  if (lsPut(envelope)) {
    envelope.backend = "localstorage";
  } else {
    emitStorageNotice({
      level: "warning",
      message:
        "Browser storage is full or blocked; changes are kept in memory for this session. Export a JSON backup from Database & Storage.",
    });
  }

  memoryCache.set(uid, envelope);
  return envelope;
}

export async function mutateLocalWorkspace(
  uid: string,
  updater: (current: WorkspaceSnapshot) => WorkspaceSnapshot,
  options?: { pendingCloudSync?: boolean },
): Promise<LocalWorkspaceEnvelope> {
  const existing = await readLocalWorkspace(uid);
  const base = existing?.snapshot ?? emptyWorkspaceSnapshot();
  const next = updater(cloneSnapshot(base));
  return writeLocalWorkspace(uid, next, {
    pendingCloudSync: options?.pendingCloudSync ?? true,
  });
}

export async function clearLocalWorkspace(uid: string): Promise<void> {
  memoryCache.delete(uid);
  recordFingerprintsCache.delete(uid);
  if (canUseIndexedDb()) {
    try {
      await idbDeleteV2(uid);
    } catch {
      // Ignore
    }
  }
  lsDelete(uid);
}

export function getCachedLocalWorkspaceMeta(uid: string): {
  updatedAt: string;
  pendingCloudSync: boolean;
  lastCloudSyncAt: string | null;
  backend: "indexeddb" | "localstorage" | "memory";
} | null {
  const entry = memoryCache.get(uid);
  if (!entry) return null;
  return {
    updatedAt: entry.updatedAt,
    pendingCloudSync: entry.pendingCloudSync,
    lastCloudSyncAt: entry.lastCloudSyncAt,
    backend: entry.backend,
  };
}

export function estimateWorkspaceBytes(snapshot: WorkspaceSnapshot): number {
  try {
    return new Blob([JSON.stringify(snapshot)]).size;
  } catch {
    return 0;
  }
}
