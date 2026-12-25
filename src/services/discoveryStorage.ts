import {
  canUseIndexedDb,
  IDB_DISCOVERY_STORE,
  openLocalDb,
} from "./localIndexedDb";

export type DiscoveryBackend = "indexeddb" | "localstorage" | "memory";

interface DiscoveryRow<T = unknown> {
  key: string;
  scope: string;
  kind: "state" | "digest";
  data: T;
  updatedAt: string;
}

const LEGACY_STATE_PREFIX = "discovery-v1:";
const LEGACY_DIGEST_PREFIX = "digest:";

function stateRowKey(scope: string): string {
  return `state:${scope}`;
}

function digestRowKey(scope: string): string {
  return `digest:${scope}`;
}

async function idbGetDiscovery<T>(key: string): Promise<T | undefined> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_DISCOVERY_STORE, "readonly");
    const req = tx.objectStore(IDB_DISCOVERY_STORE).get(key);
    req.onsuccess = () => {
      const row = req.result as DiscoveryRow<T> | undefined;
      resolve(row ? row.data : undefined);
    };
    req.onerror = () => reject(req.error ?? new Error("IndexedDB discovery read failed"));
  });
}

async function idbPutDiscovery<T>(row: DiscoveryRow<T>): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_DISCOVERY_STORE, "readwrite");
    const req = tx.objectStore(IDB_DISCOVERY_STORE).put(row);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("IndexedDB discovery write failed"));
  });
}

export function readLegacyLocalStorageJson<T>(
  storageKey: string,
  storage?: Pick<Storage, "getItem"> | null,
): T | null {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (!target) return null;
    const raw = target.getItem(storageKey);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function removeLegacyLocalStorageKey(storageKey: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore
  }
}

function writeLegacyLocalStorageJson(storageKey: string, value: unknown): boolean {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(storageKey, JSON.stringify(value));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function readDiscoveryState<T>(
  scope: string,
  fallback: T,
): Promise<{ data: T; backend: DiscoveryBackend; migrated: boolean }> {
  const rowKey = stateRowKey(scope);
  const legacyKey = LEGACY_STATE_PREFIX + scope;

  if (canUseIndexedDb()) {
    try {
      const fromIdb = await idbGetDiscovery<T>(rowKey);
      if (fromIdb !== undefined && fromIdb !== null) {
        return { data: fromIdb, backend: "indexeddb", migrated: false };
      }
      const fromLegacy = readLegacyLocalStorageJson<T>(legacyKey);
      if (fromLegacy !== null) {
        await idbPutDiscovery({
          key: rowKey,
          scope,
          kind: "state",
          data: fromLegacy,
          updatedAt: new Date().toISOString(),
        });
        removeLegacyLocalStorageKey(legacyKey);
        return { data: fromLegacy, backend: "indexeddb", migrated: true };
      }
      return { data: fallback, backend: "indexeddb", migrated: false };
    } catch {
      // Fall back to localStorage below
    }
  }

  const fromLegacy = readLegacyLocalStorageJson<T>(legacyKey);
  if (fromLegacy !== null) {
    return { data: fromLegacy, backend: "localstorage", migrated: false };
  }
  return { data: fallback, backend: "memory", migrated: false };
}

export async function writeDiscoveryState<T>(
  scope: string,
  data: T,
): Promise<DiscoveryBackend> {
  const rowKey = stateRowKey(scope);
  const legacyKey = LEGACY_STATE_PREFIX + scope;

  if (canUseIndexedDb()) {
    try {
      await idbPutDiscovery({
        key: rowKey,
        scope,
        kind: "state",
        data,
        updatedAt: new Date().toISOString(),
      });
      removeLegacyLocalStorageKey(legacyKey);
      return "indexeddb";
    } catch {
      // Fall back to localStorage below
    }
  }

  return writeLegacyLocalStorageJson(legacyKey, data) ? "localstorage" : "memory";
}

export async function readDiscoveryDigest<T = Record<string, unknown>>(
  scope: string,
): Promise<T | null> {
  const rowKey = digestRowKey(scope);
  const legacyKey = LEGACY_DIGEST_PREFIX + scope;

  if (canUseIndexedDb()) {
    try {
      const fromIdb = await idbGetDiscovery<T>(rowKey);
      if (fromIdb !== undefined && fromIdb !== null) {
        return fromIdb;
      }
      const fromLegacy = readLegacyLocalStorageJson<T>(legacyKey);
      if (fromLegacy !== null) {
        await idbPutDiscovery({
          key: rowKey,
          scope,
          kind: "digest",
          data: fromLegacy,
          updatedAt: new Date().toISOString(),
        });
        removeLegacyLocalStorageKey(legacyKey);
        return fromLegacy;
      }
      return null;
    } catch {
      // Fall back to localStorage below
    }
  }

  return readLegacyLocalStorageJson<T>(legacyKey);
}

export async function writeDiscoveryDigest<T>(
  scope: string,
  data: T,
): Promise<DiscoveryBackend> {
  const rowKey = digestRowKey(scope);
  const legacyKey = LEGACY_DIGEST_PREFIX + scope;

  if (canUseIndexedDb()) {
    try {
      await idbPutDiscovery({
        key: rowKey,
        scope,
        kind: "digest",
        data,
        updatedAt: new Date().toISOString(),
      });
      removeLegacyLocalStorageKey(legacyKey);
      return "indexeddb";
    } catch {
      // Fall back to localStorage below
    }
  }

  return writeLegacyLocalStorageJson(legacyKey, data) ? "localstorage" : "memory";
}
