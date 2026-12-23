export const IDB_DB_NAME = "oasios_observatory_local_v1";
export const IDB_VERSION = 2;

export const IDB_LEGACY_WORKSPACES_STORE = "workspaces";
export const IDB_WORKSPACE_META_STORE = "workspace_meta";
export const IDB_WORKSPACE_RECORDS_STORE = "workspace_records";
export const IDB_DISCOVERY_STORE = "discovery_data";

export function canUseIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openLocalDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_LEGACY_WORKSPACES_STORE)) {
          db.createObjectStore(IDB_LEGACY_WORKSPACES_STORE, { keyPath: "uid" });
        }
        if (!db.objectStoreNames.contains(IDB_WORKSPACE_META_STORE)) {
          db.createObjectStore(IDB_WORKSPACE_META_STORE, { keyPath: "uid" });
        }
        if (!db.objectStoreNames.contains(IDB_WORKSPACE_RECORDS_STORE)) {
          const recordStore = db.createObjectStore(IDB_WORKSPACE_RECORDS_STORE, {
            keyPath: "key",
          });
          recordStore.createIndex("uid", "uid", { unique: false });
          recordStore.createIndex("scopeKey", "scopeKey", { unique: false });
        }
        if (!db.objectStoreNames.contains(IDB_DISCOVERY_STORE)) {
          const discoveryStore = db.createObjectStore(IDB_DISCOVERY_STORE, {
            keyPath: "key",
          });
          discoveryStore.createIndex("scope", "scope", { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("IndexedDB open failed"));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error("IndexedDB upgrade blocked by another tab"));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
  return dbPromise;
}
