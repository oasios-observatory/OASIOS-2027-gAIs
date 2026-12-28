import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Camera, ExternalLink, GitCompare } from "lucide-react";
import type { SignalItem } from "../types";
import {
  buildEvidenceSnapshot,
  diffEvidenceSnapshots,
  loadSavedEvidenceSnapshots,
  saveEvidenceSnapshot,
  type EvidenceSnapshot,
} from "../utils/evidenceSnapshotDiff";

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

export function EvidenceSnapshotDiffPanel({ signals }: { signals: SignalItem[] }) {
  const [savedSnapshots, setSavedSnapshots] = useState<EvidenceSnapshot[]>(() =>
    loadSavedEvidenceSnapshots(),
  );
  const [label, setLabel] = useState("");
  const [selectedBaselineId, setSelectedBaselineId] = useState<string>("");
  const [notice, setNotice] = useState<string | null>(null);

  const liveSnapshot = useMemo(
    () =>
      buildEvidenceSnapshot({
        id: "live-current",
        label: "Current live signals",
        signals,
        recordedAt: new Date().toISOString(),
      }),
    [signals],
  );

  const baseline = useMemo(() => {
    if (savedSnapshots.length === 0) return null;
    return (
      savedSnapshots.find((s) => s.id === selectedBaselineId) ??
      savedSnapshots[0]
    );
  }, [savedSnapshots, selectedBaselineId]);

  const diff = useMemo(() => {
    if (!baseline) return null;
    return diffEvidenceSnapshots(baseline, liveSnapshot);
  }, [baseline, liveSnapshot]);

  function handleSaveSnapshot() {
    const snap = buildEvidenceSnapshot({
      label: label.trim() || `Evidence snapshot (${new Date().toISOString().slice(0, 10)})`,
      signals,
    });
    const next = saveEvidenceSnapshot(snap);
    setSavedSnapshots(next);
    setSelectedBaselineId(snap.id);
    setLabel("");
    setNotice(`Saved snapshot "${snap.label}" (${snap.signal_count} signals, fp ${snap.fingerprint.slice(0, 8)}).`);
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
            <GitCompare size={16} aria-hidden="true" className="text-teal-700" />
            Evidence Snapshot Comparison &amp; Signal Attribution
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Save a local evidence snapshot to track how incoming, removed, or updated signals shift directional pressure over time.
          </p>
        </div>
        <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-slate-600">
          Live: {signals.length} signals · {savedSnapshots.length} saved
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
        <label className="flex-1 min-w-[180px] text-[11px] font-medium text-slate-700">
          Snapshot label
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Pre-refresh baseline"
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          />
        </label>
        <button
          type="button"
          onClick={handleSaveSnapshot}
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
        >
          <Camera size={13} aria-hidden="true" />
          Save current snapshot
        </button>

        {savedSnapshots.length > 0 && (
          <label className="min-w-[200px] text-[11px] font-medium text-slate-700">
            Compare baseline vs. live
            <select
              value={baseline?.id ?? ""}
              onChange={(e) => setSelectedBaselineId(e.target.value)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              {savedSnapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.signal_count} sig · {s.recorded_at.slice(0, 10)})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {notice && (
        <p role="status" className="text-xs text-emerald-800">
          {notice}
        </p>
      )}

      {!diff ? (
        <p className="text-xs text-slate-600">
          No saved baseline yet. Save the current evidence snapshot above before syncing or updating signals to inspect shift attribution.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              ["Added signals", diff.summary.added_count],
              ["Removed signals", diff.summary.removed_count],
              ["Modified signals", diff.summary.modified_count],
              ["Parameter shifts", diff.summary.changed_parameter_count],
            ].map(([name, val]) => (
              <div key={String(name)} className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[10.5px] text-slate-500">{name}</div>
                <div className="font-mono text-base font-semibold tabular-nums text-[#102a43]">
                  {val}
                </div>
              </div>
            ))}
          </div>

          {diff.parameter_shifts.length === 0 ? (
            <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              No directional parameter shifts between <strong>{diff.baseline_label}</strong> and current live signals.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  Attributed shifts: <strong>{diff.summary.attributed_parameter_count}</strong> of{" "}
                  <strong>{diff.summary.changed_parameter_count}</strong>
                </span>
                {diff.unattributed_shift_count > 0 && (
                  <span className="text-amber-800">
                    {diff.unattributed_shift_count} shift(s) had no matching signal change.
                  </span>
                )}
              </div>

              {diff.parameter_shifts.map((shift) => (
                <details
                  key={shift.path}
                  className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                >
                  <summary className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50">
                    <span className="font-medium text-[#102a43]">
                      {shift.label} <span className="font-mono text-[10.5px] text-slate-500">({shift.path})</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-500">
                        {shift.before ?? "n/a"} → {shift.after ?? "n/a"}
                      </span>
                      {shift.delta !== null && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            shift.delta > 0
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-rose-50 text-rose-800"
                          }`}
                        >
                          {shift.delta > 0 ? (
                            <ArrowUpRight size={11} aria-hidden="true" />
                          ) : (
                            <ArrowDownRight size={11} aria-hidden="true" />
                          )}
                          {shift.delta > 0 ? "+" : ""}
                          {shift.delta.toFixed(3)}
                        </span>
                      )}
                      <span className="text-slate-500">
                        {shift.attributions.length} signal(s)
                      </span>
                    </span>
                  </summary>
                  <div className="border-t border-slate-100 bg-slate-50/50 px-3.5 py-2.5 space-y-1.5 text-[11px]">
                    {shift.attributions.length === 0 ? (
                      <p className="text-slate-500">No individual signal change mapped to this shift.</p>
                    ) : (
                      shift.attributions.map((attr) => {
                        const safeUrl = safeHttpUrl(attr.source_url);
                        return (
                          <div
                            key={`${shift.path}-${attr.signal_id}-${attr.change_type}`}
                            className="flex flex-wrap items-start justify-between gap-2 rounded border border-slate-200/80 bg-white px-2.5 py-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-700">
                                  {attr.change_type}
                                </span>
                                <span className="font-medium text-slate-900">{attr.title}</span>
                              </div>
                              <div className="text-slate-500">
                                {attr.source_name} · {attr.rationale}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono text-[10.5px] tabular-nums">
                              <span
                                className={
                                  attr.alignment_with_shift === "supports_shift"
                                    ? "text-emerald-700"
                                    : attr.alignment_with_shift === "opposes_shift"
                                      ? "text-amber-700"
                                      : "text-slate-500"
                                }
                              >
                                {attr.estimated_contribution > 0 ? "+" : ""}
                                {attr.estimated_contribution.toFixed(3)}
                              </span>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-teal-800 hover:underline"
                                >
                                  Source
                                  <ExternalLink size={10} aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
