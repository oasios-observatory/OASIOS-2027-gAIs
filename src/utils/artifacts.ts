import { auth } from "../firebaseAuth";
import { getStorageMode, emitStorageNotice } from "../services/localWorkspaceStore";
import { version } from "../../package.json";

export interface Artifact<T> {
  id: string;
  createdAt: string;
  engineVersion: string;
  schemaVersion: 1;
  inputHash: string;
  data: T;
  experimentId?: string;
  randomSeed?: number | null;
}
function key(kind: string) {
  return ["oasios-results", getStorageMode(), auth.currentUser?.uid ?? "local", kind].join(":");
}
export function readArtifact<T>(kind: string): Artifact<T> | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(kind)) ?? "null");
    return value?.schemaVersion === 1 && value.engineVersion === version && value.data != null
      ? value
      : null;
  } catch {
    return null;
  }
}
const pending = new Map<string, Promise<void>>();
export function saveArtifact<T>(
  kind: string,
  data: T,
  input: unknown,
  experimentId?: string,
  randomSeed?: number | null,
) {
  const storageKey = key(kind);
  const write = async () => {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(input));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const inputHash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
      const record: Artifact<T> = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        engineVersion: version,
        schemaVersion: 1,
        inputHash,
        data,
        experimentId,
        randomSeed,
      };
      localStorage.setItem(storageKey, JSON.stringify(record));
    } catch {
      emitStorageNotice({
        level: "error",
        message:
          "Could not save the latest " +
          kind +
          " result in this browser. Check available storage before exporting.",
      });
    }
  };
  const job = (pending.get(storageKey) ?? Promise.resolve()).then(write);
  pending.set(storageKey, job);
  void job.then(() => {
    if (pending.get(storageKey) === job) pending.delete(storageKey);
  });
  return job;
}
export async function flushArtifacts() {
  await Promise.all(pending.values());
}
