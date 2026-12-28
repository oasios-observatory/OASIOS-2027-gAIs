import type { SignalItem } from "../types.ts";
import { getParameterLabel } from "./parameterLabels.ts";

export interface SignalDirectionImpact {
  direction: "positive" | "negative" | "neutral";
  strength: number;
  rationale: string;
}

export interface EvidenceSnapshotSignal {
  id: string;
  title: string;
  source_name: string;
  source_url: string | null;
  content_hash: string;
  classification: string;
  relevance_score: number;
  confidence_score: number;
  data_origin: "verified_external" | "illustrative_seed" | "unknown";
  direction_status: "human_confirmed" | "auto_unverified" | "unknown";
  dimension_impacts: Record<string, SignalDirectionImpact>;
}

export interface EvidenceSnapshot {
  schema_version: "oasios-evidence-snapshot-v1";
  id: string;
  label: string;
  recorded_at: string;
  fingerprint: string;
  signal_count: number;
  signals: EvidenceSnapshotSignal[];
  /** Flattened section.field values (real parameter set means when supplied, otherwise directional pressure index). */
  parameter_values: Record<string, number | string>;
  parameter_source: "parameter_sets" | "signal_pressure_index";
}

export type SignalChangeType = "added" | "removed" | "modified";

export interface SignalShiftAttribution {
  signal_id: string;
  title: string;
  source_name: string;
  source_url: string | null;
  data_origin: EvidenceSnapshotSignal["data_origin"];
  change_type: SignalChangeType;
  signal_direction: "positive" | "negative" | "neutral";
  estimated_contribution: number;
  alignment_with_shift: "supports_shift" | "opposes_shift" | "neutral";
  rationale: string;
}

export interface ParameterShiftEntry {
  path: string;
  label: string;
  before: number | string | null;
  after: number | string | null;
  delta: number | null;
  shift_direction: "increased" | "decreased" | "changed" | "unchanged";
  attributions: SignalShiftAttribution[];
}

export interface EvidenceSnapshotDiff {
  baseline_id: string;
  baseline_label: string;
  baseline_recorded_at: string;
  current_id: string;
  current_label: string;
  current_recorded_at: string;
  signals_added: EvidenceSnapshotSignal[];
  signals_removed: EvidenceSnapshotSignal[];
  signals_modified: Array<{
    signal_id: string;
    title: string;
    source_name: string;
    before_hash: string;
    after_hash: string;
    changed_dimensions: string[];
  }>;
  parameter_shifts: ParameterShiftEntry[];
  unattributed_shift_count: number;
  summary: {
    added_count: number;
    removed_count: number;
    modified_count: number;
    changed_parameter_count: number;
    attributed_parameter_count: number;
  };
}

/** Deterministic browser-safe 64-bit FNV-1a hex fingerprint (two passes for 128-bit hex). */
export function deterministicSnapshotFingerprint(input: string): string {
  const hashPass = (seed: number, salt: number): string => {
    let h = seed >>> 0;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i) ^ salt;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return (
    hashPass(0x811c9dc5, 0) +
    hashPass(0x9e3779b9, 17) +
    hashPass(0x85ebca6b, 31) +
    hashPass(0xc2b2ae35, 53)
  );
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function normalizeSignal(signal: SignalItem): EvidenceSnapshotSignal {
  const impacts: Record<string, SignalDirectionImpact> = {};
  const dims = signal.direction_profile?.dimensions ?? {};
  for (const [key, entry] of Object.entries(dims)) {
    const fullPath = key.includes(".") ? key : `${entry.section}.${entry.dimension}`;
    impacts[fullPath] = {
      direction: entry.direction,
      strength: round4(entry.strength),
      rationale: entry.rationale,
    };
  }
  const contentHash =
    signal.content_hash ??
    deterministicSnapshotFingerprint(
      `${signal.id}|${signal.title}|${signal.source_name}|${signal.relevance_score}|${signal.confidence_score}|${JSON.stringify(impacts)}`,
    );
  return {
    id: signal.id,
    title: signal.title,
    source_name: signal.source_name,
    source_url: signal.source_url ?? null,
    content_hash: contentHash,
    classification: signal.classification,
    relevance_score: round4(signal.relevance_score),
    confidence_score: round4(signal.confidence_score),
    data_origin: signal.data_origin ?? "unknown",
    direction_status: signal.direction_status ?? "unknown",
    dimension_impacts: impacts,
  };
}

/**
 * Derives a deterministic bounded directional pressure index [-1, 1] per ontology dimension
 * directly from the signal pool so snapshots can always be compared even without new model runs.
 */
export function computeSignalPressureIndex(
  signals: EvidenceSnapshotSignal[],
): Record<string, number> {
  const totals = new Map<string, number>();
  const weights = new Map<string, number>();

  for (const sig of signals) {
    const baseWeight = Math.max(0.05, sig.relevance_score * sig.confidence_score);
    for (const [path, impact] of Object.entries(sig.dimension_impacts)) {
      const sign = impact.direction === "positive" ? 1 : impact.direction === "negative" ? -1 : 0;
      const contrib = sign * impact.strength * baseWeight;
      totals.set(path, (totals.get(path) ?? 0) + contrib);
      weights.set(path, (weights.get(path) ?? 0) + baseWeight);
    }
  }

  const out: Record<string, number> = {};
  for (const path of [...totals.keys()].sort()) {
    const raw = (totals.get(path) ?? 0) / Math.max(1e-6, weights.get(path) ?? 1);
    out[path] = round4(Math.max(-1, Math.min(1, raw)));
  }
  return out;
}

export function buildEvidenceSnapshot(options: {
  id?: string;
  label: string;
  signals: SignalItem[];
  parameterValues?: Record<string, number | string>;
  recordedAt?: string;
}): EvidenceSnapshot {
  const recordedAt = options.recordedAt ?? new Date().toISOString();
  const normalizedSignals = [...options.signals]
    .map(normalizeSignal)
    .sort((a, b) => a.id.localeCompare(b.id));
  const useProvided =
    options.parameterValues && Object.keys(options.parameterValues).length > 0;
  const parameterValues: Record<string, number | string> = useProvided
    ? Object.fromEntries(
        Object.entries(options.parameterValues!)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, typeof v === "number" ? round4(v) : v]),
      )
    : computeSignalPressureIndex(normalizedSignals);

  const fp = deterministicSnapshotFingerprint(
    JSON.stringify({
      signals: normalizedSignals.map((s) => [s.id, s.content_hash, s.dimension_impacts]),
      parameter_values: parameterValues,
    }),
  );

  return {
    schema_version: "oasios-evidence-snapshot-v1",
    id: options.id ?? `snap_${recordedAt.replace(/[:.]/g, "-")}_${fp.slice(0, 6)}`,
    label: options.label.trim() || `Snapshot ${recordedAt.slice(0, 10)}`,
    recorded_at: recordedAt,
    fingerprint: fp,
    signal_count: normalizedSignals.length,
    signals: normalizedSignals,
    parameter_values: parameterValues,
    parameter_source: useProvided ? "parameter_sets" : "signal_pressure_index",
  };
}

function signedSignalForce(sig: EvidenceSnapshotSignal, path: string): number {
  const impact = sig.dimension_impacts[path];
  if (!impact) return 0;
  const sign = impact.direction === "positive" ? 1 : impact.direction === "negative" ? -1 : 0;
  return round4(sign * impact.strength * Math.max(0.05, sig.relevance_score * sig.confidence_score));
}

export function diffEvidenceSnapshots(
  baseline: EvidenceSnapshot,
  current: EvidenceSnapshot,
): EvidenceSnapshotDiff {
  const baseMap = new Map(baseline.signals.map((s) => [s.id, s]));
  const currMap = new Map(current.signals.map((s) => [s.id, s]));

  const added: EvidenceSnapshotSignal[] = [];
  const removed: EvidenceSnapshotSignal[] = [];
  const modified: EvidenceSnapshotDiff["signals_modified"] = [];

  for (const [id, sig] of currMap.entries()) {
    const prev = baseMap.get(id);
    if (!prev) {
      added.push(sig);
    } else {
      const dims = new Set([
        ...Object.keys(prev.dimension_impacts),
        ...Object.keys(sig.dimension_impacts),
      ]);
      const changedDims: string[] = [];
      for (const d of dims) {
        if (JSON.stringify(prev.dimension_impacts[d]) !== JSON.stringify(sig.dimension_impacts[d])) {
          changedDims.push(d);
        }
      }
      if (prev.content_hash !== sig.content_hash || changedDims.length > 0) {
        modified.push({
          signal_id: id,
          title: sig.title,
          source_name: sig.source_name,
          before_hash: prev.content_hash,
          after_hash: sig.content_hash,
          changed_dimensions: changedDims.sort(),
        });
      }
    }
  }

  for (const [id, sig] of baseMap.entries()) {
    if (!currMap.has(id)) removed.push(sig);
  }

  const allPaths = new Set([
    ...Object.keys(baseline.parameter_values),
    ...Object.keys(current.parameter_values),
  ]);
  for (const s of [...added, ...removed]) {
    for (const d of Object.keys(s.dimension_impacts)) allPaths.add(d);
  }
  for (const m of modified) {
    for (const d of m.changed_dimensions) allPaths.add(d);
  }

  const shifts: ParameterShiftEntry[] = [];
  let unattributedCount = 0;

  for (const paramPath of allPaths) {
    const before = Object.hasOwn(baseline.parameter_values, paramPath)
      ? baseline.parameter_values[paramPath]
      : null;
    const after = Object.hasOwn(current.parameter_values, paramPath)
      ? current.parameter_values[paramPath]
      : null;

    if (before === after) continue;
    const isNumeric =
      (typeof before === "number" || before === null) &&
      (typeof after === "number" || after === null);
    const delta =
      isNumeric ? round4((after ?? 0) - (before ?? 0)) : null;
    if (isNumeric && delta === 0 && before !== null && after !== null) continue;

    const shiftDir: ParameterShiftEntry["shift_direction"] =
      delta !== null
        ? delta > 0
          ? "increased"
          : delta < 0
            ? "decreased"
            : "unchanged"
        : "changed";

    const attributions: SignalShiftAttribution[] = [];

    for (const sig of added) {
      const impact = sig.dimension_impacts[paramPath];
      if (!impact) continue;
      const force = signedSignalForce(sig, paramPath);
      attributions.push({
        signal_id: sig.id,
        title: sig.title,
        source_name: sig.source_name,
        source_url: sig.source_url,
        data_origin: sig.data_origin,
        change_type: "added",
        signal_direction: impact.direction,
        estimated_contribution: force,
        alignment_with_shift:
          shiftDir === "increased"
            ? force > 0
              ? "supports_shift"
              : force < 0
                ? "opposes_shift"
                : "neutral"
            : shiftDir === "decreased"
              ? force < 0
                ? "supports_shift"
                : force > 0
                  ? "opposes_shift"
                  : "neutral"
              : "neutral",
        rationale: impact.rationale || `Added signal tagged ${impact.direction} on ${paramPath}.`,
      });
    }

    for (const sig of removed) {
      const impact = sig.dimension_impacts[paramPath];
      if (!impact) continue;
      // Removing a positive signal pushes the snapshot downward (opposite force)
      const force = round4(-signedSignalForce(sig, paramPath));
      attributions.push({
        signal_id: sig.id,
        title: sig.title,
        source_name: sig.source_name,
        source_url: sig.source_url,
        data_origin: sig.data_origin,
        change_type: "removed",
        signal_direction: impact.direction,
        estimated_contribution: force,
        alignment_with_shift:
          shiftDir === "increased"
            ? force > 0
              ? "supports_shift"
              : force < 0
                ? "opposes_shift"
                : "neutral"
            : shiftDir === "decreased"
              ? force < 0
                ? "supports_shift"
                : force > 0
                  ? "opposes_shift"
                  : "neutral"
              : "neutral",
        rationale: `Removed signal previously tagged ${impact.direction} on ${paramPath}.`,
      });
    }

    for (const mod of modified) {
      if (!mod.changed_dimensions.includes(paramPath)) continue;
      const prev = baseMap.get(mod.signal_id)!;
      const curr = currMap.get(mod.signal_id)!;
      const force = round4(signedSignalForce(curr, paramPath) - signedSignalForce(prev, paramPath));
      const currImpact = curr.dimension_impacts[paramPath];
      attributions.push({
        signal_id: curr.id,
        title: curr.title,
        source_name: curr.source_name,
        source_url: curr.source_url,
        data_origin: curr.data_origin,
        change_type: "modified",
        signal_direction: currImpact?.direction ?? "neutral",
        estimated_contribution: force,
        alignment_with_shift:
          shiftDir === "increased"
            ? force > 0
              ? "supports_shift"
              : force < 0
                ? "opposes_shift"
                : "neutral"
            : shiftDir === "decreased"
              ? force < 0
                ? "supports_shift"
                : force > 0
                  ? "opposes_shift"
                  : "neutral"
              : "neutral",
        rationale: currImpact?.rationale ?? `Updated directional impact on ${paramPath}.`,
      });
    }

    attributions.sort(
      (a, b) => Math.abs(b.estimated_contribution) - Math.abs(a.estimated_contribution),
    );
    if (attributions.length === 0) unattributedCount += 1;

    shifts.push({
      path: paramPath,
      label: getParameterLabel(paramPath),
      before,
      after,
      delta,
      shift_direction: shiftDir,
      attributions,
    });
  }

  shifts.sort((a, b) => {
    const absA = a.delta !== null ? Math.abs(a.delta) : 1;
    const absB = b.delta !== null ? Math.abs(b.delta) : 1;
    return absB - absA || a.path.localeCompare(b.path);
  });

  return {
    baseline_id: baseline.id,
    baseline_label: baseline.label,
    baseline_recorded_at: baseline.recorded_at,
    current_id: current.id,
    current_label: current.label,
    current_recorded_at: current.recorded_at,
    signals_added: added,
    signals_removed: removed,
    signals_modified: modified,
    parameter_shifts: shifts,
    unattributed_shift_count: unattributedCount,
    summary: {
      added_count: added.length,
      removed_count: removed.length,
      modified_count: modified.length,
      changed_parameter_count: shifts.length,
      attributed_parameter_count: shifts.length - unattributedCount,
    },
  };
}

const SNAPSHOT_STORAGE_KEY = "oasios_evidence_snapshots_v1";
const MAX_SAVED_SNAPSHOTS = 12;

export function loadSavedEvidenceSnapshots(
  storage?: Pick<Storage, "getItem">,
): EvidenceSnapshot[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EvidenceSnapshot =>
        Boolean(item) &&
        typeof item === "object" &&
        (item as EvidenceSnapshot).schema_version === "oasios-evidence-snapshot-v1" &&
        Array.isArray((item as EvidenceSnapshot).signals),
    );
  } catch {
    return [];
  }
}

export function saveEvidenceSnapshot(
  snapshot: EvidenceSnapshot,
  storage?: Pick<Storage, "getItem" | "setItem">,
): EvidenceSnapshot[] {
  const existing = loadSavedEvidenceSnapshots(storage).filter((s) => s.id !== snapshot.id);
  const next = [snapshot, ...existing].slice(0, MAX_SAVED_SNAPSHOTS);
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (store) {
    try {
      store.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode restrictions.
    }
  }
  return next;
}
