import { destinations, guides, routeHref } from "./workflow.ts";

export interface PreviousContext {
  view: string;
  label: string;
  workspace: string;
  hash: string;
}

export interface NextActionMeta {
  label: string;
  to: string;
  query?: string;
}

const KEY_PREFIX = "oasios:095:";

function safeScope(scope: string): string {
  const cleaned = scope.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
  return cleaned || "preview";
}

/**
 * Returns a storage key strictly scoped to the active account + storage mode.
 * Legacy unscoped keys are intentionally left untouched for backward compatibility.
 */
export function scopedStorageKey(scope: string, name: string): string {
  return `${KEY_PREFIX}${safeScope(scope)}:${name}`;
}

export function loadLastWorkspaceViews(
  scope: string,
  storage?: Pick<Storage, "getItem">,
): Record<string, string> {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return {};
  try {
    const raw = store.getItem(scopedStorageKey(scope, "last_views"));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [ws, hash] of Object.entries(parsed)) {
      if (typeof hash === "string" && hash.startsWith("#/")) {
        out[ws] = hash;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLastWorkspaceViews(
  scope: string,
  map: Record<string, string>,
  storage?: Pick<Storage, "setItem">,
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return;
  try {
    store.setItem(scopedStorageKey(scope, "last_views"), JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function loadScopedPreference<T>(
  scope: string,
  name: string,
  fallback: T,
  storage?: Pick<Storage, "getItem">,
): T {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return fallback;
  try {
    const raw = store.getItem(scopedStorageKey(scope, `pref:${name}`));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveScopedPreference<T>(
  scope: string,
  name: string,
  value: T,
  storage?: Pick<Storage, "setItem">,
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!store) return;
  try {
    store.setItem(scopedStorageKey(scope, `pref:${name}`), JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

/**
 * Resolves whether to honor the explicit URL hash or fall back to a saved view.
 * Explicit deep links (non-empty hash with a route segment) always win.
 */
export function resolveInitialHash(
  explicitHash: string,
  savedViews: Record<string, string>,
  defaultWorkspace = "Overview",
): string {
  const trimmed = explicitHash.trim();
  if (trimmed && trimmed !== "#" && trimmed !== "#/" && trimmed.startsWith("#/")) {
    return trimmed;
  }
  const restored = savedViews[defaultWorkspace];
  if (restored && restored.startsWith("#/")) return restored;
  return routeHref("overview");
}

export function destinationForView(view: string) {
  return destinations.find((d) => d.key === view) ?? destinations[0];
}

export function shortPurposeForView(view: string): string {
  const full = guides[view] ?? "";
  if (!full) return "Inspect and manage records in this workspace.";
  const firstSentence = full.split(/(?<=[.!?])\s+/)[0] ?? full;
  return firstSentence.length > 140 ? `${firstSentence.slice(0, 137)}…` : firstSentence;
}

const NEXT_ACTIONS: Record<string, NextActionMeta> = {
  overview: { label: "Start an experiment", to: "experiments" },
  storage: { label: "Return to dashboard", to: "overview" },
  discovery: { label: "Review signal feeds", to: "signals" },
  signals: { label: "Check source governance", to: "governance" },
  governance: { label: "Open DVL Pipeline", to: "dvl-lab" },
  "time-series": { label: "Open DVL Pipeline", to: "dvl-lab", query: "milestone=D4" },
  "dvl-lab": { label: "Verify in Research Tools", to: "research-tools" },
  "gate-collisions": { label: "Inspect scenarios", to: "scenarios" },
  "research-tools": { label: "Review forecast calibration", to: "analysis" },
  experiments: { label: "Inspect gates & collisions", to: "gate-collisions" },
  controlled: { label: "Inspect Ontology Lab", to: "ontology-lab" },
  "ontology-lab": { label: "Test in Controlled Lab", to: "controlled", query: "mode=manual" },
  evolution: { label: "Inspect resulting scenarios", to: "scenarios" },
  "multi-asi": { label: "Export in Reports", to: "pdf-reports", query: "mode=deep_dive" },
  scenarios: { label: "Compare trajectories", to: "compare" },
  compare: { label: "Run sensitivity sweep", to: "simulation-lab" },
  analysis: { label: "Explore phase space", to: "phase-space" },
  "phase-space": { label: "Check correlations & provenance", to: "correlations" },
  "possibility-map": { label: "Inspect scenarios", to: "scenarios" },
  correlations: { label: "Run Simulation Lab", to: "simulation-lab" },
  "simulation-lab": { label: "Build report", to: "pdf-reports", query: "mode=validation_sensitivity_report" },
  "pdf-reports": { label: "Read workflow guide", to: "docs" },
  docs: { label: "Return to dashboard", to: "overview" },
};

export function nextActionForView(view: string): NextActionMeta {
  return NEXT_ACTIONS[view] ?? { label: "Go to dashboard", to: "overview" };
}

// --- Lightweight unsaved-edit dirty registry ---
const dirtyRegistry = new Map<string, string>();
const dirtyListeners = new Set<() => void>();

function notifyDirty() {
  for (const listener of dirtyListeners) listener();
}

export function markUnsaved(id: string, label: string): void {
  if (!id) return;
  dirtyRegistry.set(id, label);
  notifyDirty();
}

export function clearUnsaved(id: string): void {
  if (dirtyRegistry.delete(id)) notifyDirty();
}

export function resetAllUnsaved(): void {
  if (dirtyRegistry.size > 0) {
    dirtyRegistry.clear();
    notifyDirty();
  }
}

export function getUnsavedEntries(): Array<{ id: string; label: string }> {
  return [...dirtyRegistry.entries()].map(([id, label]) => ({ id, label }));
}

export function hasUnsavedEdits(): boolean {
  return dirtyRegistry.size > 0;
}

export function subscribeUnsaved(listener: () => void): () => void {
  dirtyListeners.add(listener);
  return () => {
    dirtyListeners.delete(listener);
  };
}
