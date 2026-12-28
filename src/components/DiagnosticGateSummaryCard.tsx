import type { ReactNode } from "react";
import type { DiagnosticGateAssessment } from "../types";

export function isSampleSizeOnlyGate(gate: DiagnosticGateAssessment): boolean {
  return (
    gate.publication_state === "flagged" &&
    gate.blocking_reasons.length === 0 &&
    gate.flag_reasons.length > 0 &&
    gate.flag_reasons.every(
      (r) =>
        r.reason_class === "sample_size_only" ||
        r.code === "EVIDENCE_LOW_SAMPLE_COUNT",
    )
  );
}

export function DiagnosticGateSummaryCard({
  gate,
  actions,
}: {
  gate: DiagnosticGateAssessment;
  actions?: ReactNode;
}) {
  const sampleOnly = isSampleSizeOnlyGate(gate);
  const bb = gate.metrics.boilerplate_breakdown;
  const rows = bb
    ? (["speculative", "evidence_based", "genetic", "multi_asi"] as const)
        .map((method) => ({ method, ...bb.by_method[method] }))
        .filter((r) => r.total_scenarios > 0)
    : [];

  return (
    <div
      className={`rounded-md p-4 ${
        gate.publication_state === "blocked"
          ? "border-2 border-rose-500 bg-rose-50/90"
          : gate.publication_state === "flagged"
            ? "border-2 border-amber-400 bg-amber-50/80"
            : "border border-emerald-300 bg-emerald-50/70"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold text-white ${
              gate.publication_state === "blocked"
                ? "bg-rose-700"
                : gate.publication_state === "flagged"
                  ? "bg-amber-700"
                  : "bg-emerald-700"
            }`}
          >
            {sampleOnly
              ? "PUBLICATION GATE: TOO SMALL TO ASSESS"
              : `PUBLICATION GATE: ${gate.publication_state.toUpperCase()}`}
          </span>
          <span className="text-xs font-semibold text-slate-900">
            {gate.publication_state === "blocked"
              ? "Batch/corpus blocked from cleared publication due to active diagnostic gate violations"
              : sampleOnly
                ? "Too small to assess (sample size below 3) — not counted as a quality flag"
                : gate.publication_state === "flagged"
                  ? "Advisory gate flags present — review caveats before publication"
                  : "All automated diagnostic gate thresholds satisfied"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] text-slate-600">
            Evaluated {new Date(gate.evaluated_at).toLocaleString()}
          </span>
          {actions}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono text-xs">
        <div className="rounded border border-slate-200 bg-white/90 px-3 py-2">
          <div className="font-sans text-[10px] font-medium text-slate-500">
            Evidence n_eff (min {gate.thresholds.evidence_min_n_eff.toFixed(1)})
          </div>
          <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
            {gate.metrics.evidence_n_eff !== null
              ? gate.metrics.evidence_n_eff.toFixed(1)
              : "n/a"}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-white/90 px-3 py-2">
          <div className="font-sans text-[10px] font-medium text-slate-500">
            Top-1 Capture (max {gate.thresholds.top1_provenance_capture_max_pct}%)
          </div>
          <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
            {gate.metrics.top1_provenance_capture_pct.toFixed(1)}%
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-white/90 px-3 py-2">
          <div className="font-sans text-[10px] font-medium text-slate-500">
            Sem. Warn Rate (block &gt;{" "}
            {(gate.thresholds.semantic_warnings_per_scenario_block_threshold ?? 0.1).toFixed(2)}
            /sc)
          </div>
          <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
            {gate.metrics.semantic_warnings_per_scenario != null
              ? `${gate.metrics.semantic_warnings_per_scenario.toFixed(2)}/sc`
              : gate.metrics.semantic_warnings_on_validated}
            {(gate.metrics.entity_warnings_on_validated ?? 0) > 0 && (
              <span className="ml-1 font-sans text-[10px] font-normal text-slate-500">
                (+{gate.metrics.entity_warnings_on_validated} entity info)
              </span>
            )}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-white/90 px-3 py-2">
          <div className="font-sans text-[10px] font-medium text-slate-500">
            {gate.metrics.unrelated_boilerplate_rate_pct == null ? "Legacy" : "Unrelated"}{" "}
            boilerplate (max {gate.thresholds.max_boilerplate_rate_pct}%)
          </div>
          <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
            {(
              gate.metrics.unrelated_boilerplate_rate_pct ??
              gate.metrics.boilerplate_rate_pct
            ).toFixed(1)}
            %
          </div>
        </div>
      </div>

      {bb && (
        <div className="mt-3 rounded border border-slate-200 bg-white/90 p-2.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">
              Overall collision breakdown by method and ancestry
            </span>
            <span className="font-mono text-[10px] text-slate-600 tabular-nums">
              Pairs: {bb.pairs.total_colliding_pairs} total ({bb.pairs.parent_child_pairs}{" "}
              parent-child · {bb.pairs.sibling_pairs} sibling · {bb.pairs.unrelated_pairs}{" "}
              unrelated)
              {(bb.pairs.template_overlap_pairs ?? 0) > 0
                ? ` · Template overlap (info): ${bb.pairs.template_overlap_pairs} pairs`
                : ""}{" "}
              | Template-padded: {bb.template_padded_scenarios} (
              {bb.template_padded_in_boilerplate} colliding)
            </span>
          </div>
          {rows.length > 0 && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left font-mono text-[10px] tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Method</th>
                    <th className="py-1 px-2 text-right font-medium">Colliding / n</th>
                    <th className="py-1 px-2 text-right font-medium">Rate</th>
                    <th className="py-1 px-2 text-right font-medium">Prose</th>
                    <th className="py-1 px-2 text-right font-medium">Wildcard</th>
                    <th className="py-1 pl-2 text-right font-medium">Padded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {rows.map((r) => (
                    <tr key={r.method}>
                      <td className="py-1 pr-2 font-medium text-slate-900">{r.method}</td>
                      <td className="py-1 px-2 text-right">
                        {r.boilerplate_scenarios}/{r.total_scenarios}
                      </td>
                      <td className="py-1 px-2 text-right">
                        {r.boilerplate_rate_pct.toFixed(1)}%
                      </td>
                      <td className="py-1 px-2 text-right">{r.prose_collision_scenarios}</td>
                      <td className="py-1 px-2 text-right">{r.wildcard_collision_scenarios}</td>
                      <td className="py-1 pl-2 text-right">{r.template_padded_scenarios}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {bb.pairs.total_colliding_pairs > 0 && (
            <div className="mt-1.5 font-mono text-[10px] text-slate-500 tabular-nums">
              Collision mix: {bb.pairs.prose_only_pairs} prose-only ·{" "}
              {bb.pairs.wildcard_only_pairs} wildcard-only ·{" "}
              {bb.pairs.both_prose_and_wildcard_pairs} both ({bb.pairs.same_experiment_pairs}{" "}
              intra-exp / {bb.pairs.cross_experiment_pairs} cross-exp)
            </div>
          )}
        </div>
      )}

      {gate.blocking_reasons.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-rose-200 pt-2.5 text-xs text-rose-900">
          <div className="font-semibold">
            Blocking Reasons ({gate.blocking_reasons.length}):
          </div>
          <ul className="list-disc space-y-1 pl-4">
            {gate.blocking_reasons.map((r) => (
              <li key={r.code}>
                <span className="font-mono text-[11px] font-bold">[{r.code}]</span>{" "}
                {r.message}
              </li>
            ))}
          </ul>
          {(gate.recovery_hint || gate.resample_recommended) && (
            <div className="pt-1 font-medium text-rose-950">
              Recovery path:{" "}
              {gate.recovery_hint ??
                'Use "Re-sample" on blocked evidence experiments in the Experiments tab (preserves blocked batches for audit while generating a stratified batch).'}
            </div>
          )}
        </div>
      )}

      {gate.flag_reasons.length > 0 && (
        <div className="mt-2.5 space-y-1 border-t border-amber-200/80 pt-2 text-[11px] text-amber-900">
          <div className="font-semibold">
            {sampleOnly
              ? `Sample-Size Notice (${gate.flag_reasons.length} — not counted as quality flag):`
              : `Advisory Flags (${gate.flag_reasons.length}):`}
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {gate.flag_reasons.map((r) => (
              <li key={r.code}>
                <span className="font-mono font-semibold">[{r.code}]</span> {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
