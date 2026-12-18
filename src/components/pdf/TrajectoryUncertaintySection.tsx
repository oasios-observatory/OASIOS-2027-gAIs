import type { TrajectoryUncertaintyReportSummary } from "../../types";
import type { ExemplarScenarioItem } from "../../utils/reportAnalytics";

function formatToken(token: string): string {
  return token.replace(/_/g, " ");
}

export function TrajectoryUncertaintySection({
  summary,
  exemplarScenarios,
}: {
  summary: TrajectoryUncertaintyReportSummary | null;
  exemplarScenarios: ExemplarScenarioItem[];
}) {
  if (!summary || summary.scenarios_covered === 0) {
    return (
      <section className="space-y-4 border-t border-slate-200 pt-8">
        <div className="border-b border-slate-200 pb-2">
          <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
            07B. TEMPORAL TRAJECTORIES &amp; EPISTEMIC UNCERTAINTY
          </div>
          <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
            Temporal Inflection Dynamics, Alignment Lag &amp; Parameter Uncertainty
          </h2>
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
          No trajectory or epistemic uncertainty records are available for the currently selected scope.
        </div>
      </section>
    );
  }

  const totalDims = Math.max(
    1,
    Object.values(summary.epistemic_source_counts).reduce((a, b) => a + b, 0)
  );
  const epistemicRows = (
    [
      ["empirical_signal", "Empirical Signal Anchor", "#059669"],
      ["ecosystem_derived", "Multi-ASI Ecosystem Derived", "#7c3aed"],
      ["structural_prior", "Cross-Field Structural Prior", "#4f46e5"],
      ["evolved_hybrid", "Evolutionary Crossover/Mutation", "#d97706"],
      ["speculative", "Speculative Unanchored Prior", "#64748b"],
    ] as const
  )
    .map(([key, label, color]) => ({
      key,
      label,
      color,
      count: summary.epistemic_source_counts[key] ?? 0,
      pct: Math.round(((summary.epistemic_source_counts[key] ?? 0) / totalDims) * 1000) / 10,
    }))
    .filter((r) => r.count > 0);

  return (
    <section className="space-y-6 border-t border-slate-200 pt-8">
      <div className="border-b border-slate-200 pb-2">
        <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
          07B. TEMPORAL TRAJECTORIES &amp; EPISTEMIC UNCERTAINTY
        </div>
        <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
          Temporal Inflection Dynamics, Alignment Lag &amp; Epistemic Coverage (n={summary.scenarios_covered})
        </h2>
      </div>

      {/* 4 Crisp KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
          <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
            Mean Confidence
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
            {(summary.mean_overall_confidence * 100).toFixed(1)}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            width={summary.mean_interval_width.toFixed(3)}
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
          <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
            Empirical Coverage
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700">
            {(summary.empirical_coverage_ratio * 100).toFixed(1)}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            Signal + ecosystem share
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
          <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
            Mean Peak Flashpoint
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-rose-700">
            {summary.mean_peak_flashpoint_risk.toFixed(3)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            0–1 escalation index
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50/70 p-3">
          <div className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
            Max Alignment Lag
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-700">
            {summary.mean_max_alignment_lag.toFixed(3)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            Capability − alignment gap
          </div>
        </div>
      </div>

      {/* Epistemic Source Breakdown & Transition Regimes SVG */}
      <div className="print-break-inside-avoid grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold text-slate-900">
            Figure 6A. Epistemic Grounding Mix ({totalDims} Numeric Parameter Slots)
          </h3>
          <div className="mt-3 space-y-2.5">
            {epistemicRows.map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-700">{row.label}</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {row.count} ({row.pct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
                  <div
                    className="h-full rounded"
                    style={{
                      width: `${Math.min(100, row.pct)}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold text-slate-900">
            Figure 6B. Temporal Transition Regimes Across Corpus
          </h3>
          <div className="mt-3 space-y-2.5">
            {summary.transition_regimes.map((tr) => {
              const pct = Math.round(tr.share * 1000) / 10;
              return (
                <div key={tr.regime} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-slate-800">
                      {formatToken(tr.regime)}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {tr.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
                    <div
                      className="h-full rounded bg-indigo-600"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Table 6A: By Method Trajectory & Epistemic Comparison */}
      {summary.by_method.length > 0 && (
        <div className="print-break-inside-avoid space-y-2">
          <h3 className="text-xs font-semibold text-slate-900">
            Table 6A. Epistemic Grounding &amp; Trajectory Risk by Generation Methodology
          </h3>
          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Method</th>
                  <th className="px-3 py-2 text-right font-medium">Scenarios</th>
                  <th className="px-3 py-2 text-right font-medium">Confidence</th>
                  <th className="px-3 py-2 text-right font-medium">Empirical Cov.</th>
                  <th className="px-3 py-2 text-right font-medium">Peak Flashpoint</th>
                  <th className="px-3 py-2 text-right font-medium">Alignment Lag</th>
                  <th className="px-3 py-2 font-medium">Dominant Regime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.by_method.map((row) => (
                  <tr key={row.method}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      {row.method}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {row.count}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {(row.mean_confidence * 100).toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                      {(row.empirical_coverage_ratio * 100).toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">
                      {row.mean_peak_flashpoint_risk.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                      {row.mean_alignment_lag.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {formatToken(row.dominant_regime)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Table 6B: Exemplar Scenario Trajectory & Epistemic Profiles */}
      {exemplarScenarios.some(
        (sc) => sc.assembled_data.trajectory && sc.assembled_data.uncertainty_quantification
      ) && (
        <div className="print-break-inside-avoid space-y-2">
          <h3 className="text-xs font-semibold text-slate-900">
            Table 6B. Curated Exemplar Trajectory Inflections &amp; Confidence Scores
          </h3>
          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Exemplar Role</th>
                  <th className="px-3 py-2 font-medium">Scenario Title</th>
                  <th className="px-3 py-2 font-medium">Regime</th>
                  <th className="px-3 py-2 text-right font-medium">Peak Risk (Year)</th>
                  <th className="px-3 py-2 text-right font-medium">Align. Lag</th>
                  <th className="px-3 py-2 text-right font-medium">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exemplarScenarios.map((sc) => {
                  const uq = sc.assembled_data.uncertainty_quantification;
                  const tr = sc.assembled_data.trajectory;
                  if (!uq || !tr) return null;
                  return (
                    <tr key={sc.id}>
                      <td className="px-3 py-2 font-mono text-[11px] font-semibold text-indigo-700">
                        {sc.exemplar_role}
                      </td>
                      <td className="px-3 py-2 text-slate-900">{sc.title}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                        {formatToken(tr.transition_regime)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">
                        {tr.peak_flashpoint_risk.toFixed(2)} ({tr.peak_flashpoint_year})
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                        {tr.max_alignment_lag.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">
                        {(uq.overall_confidence * 100).toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
