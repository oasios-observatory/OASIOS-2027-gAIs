import type { WorkspaceSnapshot } from "./firestoreOasios";

export type StorageMode = "local" | "cloud";

export const STORAGE_MODE_KEY = "oasios_storage_mode_v1";
const IDB_DB_NAME = "oasios_observatory_local_v1";
const IDB_STORE_NAME = "workspaces";
const IDB_VERSION = 1;
const LS_WORKSPACE_PREFIX = "oasios_local_workspace_v1:";

export interface LocalWorkspaceEnvelope {
  uid: string;
  snapshot: WorkspaceSnapshot;
  updatedAt: string;
  pendingCloudSync: boolean;
  lastCloudSyncAt: string | null;
  backend: "indexeddb" | "localstorage" | "memory";
}

export interface StorageNotice {
  level: "info" | "warning" | "error";
  message: string;
  upgradeUrl?: string;
}

const memoryCache = new Map<string, LocalWorkspaceEnvelope>();
const noticeListeners = new Set<(notice: StorageNotice | null) => void>();

export function subscribeStorageNotice(
  listener: (notice: StorageNotice | null) => void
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

function canUseIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openLocalDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: "uid" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("IndexedDB open failed"));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
  return dbPromise;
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

async function idbGet(uid: string): Promise<LocalWorkspaceEnvelope | null> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, "readonly");
    const store = tx.objectStore(IDB_STORE_NAME);
    const req = store.get(uid);
    req.onsuccess = () => {
      const res = req.result as LocalWorkspaceEnvelope | undefined;
      resolve(res ? { ...res, backend: "indexeddb" } : null);
    };
    req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
  });
}

async function idbPut(envelope: LocalWorkspaceEnvelope): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, "readwrite");
    const store = tx.objectStore(IDB_STORE_NAME);
    const req = store.put(envelope);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB write failed"));
  });
}

async function idbDelete(uid: string): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, "readwrite");
    const store = tx.objectStore(IDB_STORE_NAME);
    const req = store.delete(uid);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB delete failed"));
  });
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
      JSON.stringify({ ...envelope, backend: "localstorage" })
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
  uid: string
): Promise<LocalWorkspaceEnvelope | null> {
  const cached = memoryCache.get(uid);
  if (cached) return cached;

  if (canUseIndexedDb()) {
    try {
      const fromIdb = await idbGet(uid);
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
  }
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
      await idbPut({ ...envelope, backend: "indexeddb" });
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
        "Browser storage is full or blocked; changes are kept in memory for this session. Export a JSON backup from Overview > Database Transfer.",
    });
  }

  memoryCache.set(uid, envelope);
  return envelope;
}

export async function mutateLocalWorkspace(
  uid: string,
  updater: (current: WorkspaceSnapshot) => WorkspaceSnapshot,
  options?: { pendingCloudSync?: boolean }
): Promise<LocalWorkspaceEnvelope> {
  const existing = await readLocalWorkspace(uid);
  const base: WorkspaceSnapshot = existing?.snapshot ?? {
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
  const next = updater(cloneSnapshot(base));
  return writeLocalWorkspace(uid, next, {
    pendingCloudSync: options?.pendingCloudSync ?? true,
  });
}

export async function clearLocalWorkspace(uid: string): Promise<void> {
  memoryCache.delete(uid);
  if (canUseIndexedDb()) {
    try {
      await idbDelete(uid);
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
