import { useState } from "react";
import {
  Activity,
  BarChart3,
  Compass,
  FileCheck2,
  GitMerge,
  Grid3x3,
  Radio,
} from "lucide-react";
import type { AnalysisSuiteData, CalibrationReport } from "../types";
import {
  CorrelationMatrixHeatmap,
  EmergenceAndRegimeCharts,
  OntologyRadarChart,
  ProvenanceAndCalibrationCharts,
  ScenarioPhaseSpaceScatter,
} from "./charts/ScenarioVisualizations";
import {
  SignalClassificationChart,
  SignalQuadrantScatter,
  SignalSourceTimelineChart,
  SignalTrendsChart,
} from "./charts/SignalVisualizations";

interface ComparativeStats {
  by_method: Record<
    string,
    {
      count: number;
      avg_horizon: number;
      avg_decisiveness: number;
      avg_productivity: number;
      avg_alignment_maturity: number;
      distinct_regimes: number;
    }
  >;
}

type AnalysisView =
  | "synthesis"
  | "signals"
  | "phase-space"
  | "correlations"
  | "provenance";

export function AnalysisTab({
  comparative,
  reports,
  suite,
  onSelectScenario,
}: {
  comparative: ComparativeStats | null;
  reports: CalibrationReport[];
  suite: AnalysisSuiteData | null;
  onSelectScenario?: (scenarioId: string) => void;
}) {
  const [view, setView] = useState<AnalysisView>("synthesis");

  const views: Array<{ key: AnalysisView; label: string; icon: typeof Compass }> = [
    { key: "synthesis", label: "Comparative Synthesis", icon: Compass },
    { key: "signals", label: "Signal Analysis", icon: Radio },
    { key: "phase-space", label: "Scenario Phase Space", icon: Activity },
    { key: "correlations", label: "Correlations & Regimes", icon: Grid3x3 },
    { key: "provenance", label: "Provenance & Calibration", icon: GitMerge },
  ];

  const specSummary = suite?.scenario_analysis.method_summary.speculative;
  const evSummary = suite?.scenario_analysis.method_summary.evidence_based;
  const genSummary = suite?.scenario_analysis.method_summary.genetic;
  const sigSummary = suite?.signal_analysis.summary;
  const trendValAudit = suite?.signal_analysis.trend_validation;

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Analytical Summary */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BarChart3 className="h-4 w-4 text-indigo-600" />
              OASIOS Analytical & Visualization Suite
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Multi-method comparative statistics (speculative, evidence-based, genetic), signal quality quadrants, 8D ontology profiles, Pearson correlations, trajectory phase space, and provenance impact.
            </p>
          </div>

          {suite && (
            <div className="font-mono text-[11px] tabular-nums text-slate-500">
              {suite.totals.scenarios} scenarios · {suite.totals.signals} signals ·{" "}
              {suite.totals.validated_trends} validated trends ·{" "}
              {suite.totals.provenance_links} provenance links
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
          {views.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setView(item.key)}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* View 1: Comparative Synthesis */}
      {view === "synthesis" && (
        <div className="space-y-6">
          {specSummary && evSummary && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Population Dispersion (8D RMS)
                </div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  S={specSummary.within_group_dispersion.toFixed(3)}{" "}
                  <span className="text-indigo-700">
                    · E={evSummary.within_group_dispersion.toFixed(3)}
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? genSummary.within_group_dispersion.toFixed(3) : "—"}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Speculative, Evidence-Based & Genetic spread
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Alignment Maturity Mean
                </div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  S={specSummary.avg_alignment_maturity.toFixed(2)}{" "}
                  <span className="text-indigo-700">
                    · E={evSummary.avg_alignment_maturity.toFixed(2)}
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? genSummary.avg_alignment_maturity.toFixed(2) : "—"}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Mean alignment maturity by method
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Mean Emergence Horizon
                </div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  S={specSummary.avg_horizon.toFixed(1)}y{" "}
                  <span className="text-indigo-700">
                    · E={evSummary.avg_horizon.toFixed(1)}y
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? `${genSummary.avg_horizon.toFixed(1)}y` : "—"}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Mean horizon years by method
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Validated AI/AGI/ASI Trends
                </div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-indigo-700">
                  {suite?.totals.validated_trends ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Across {suite?.signal_analysis.source_breakdown.length ?? 0} active sources
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="mb-4 text-sm font-semibold text-slate-900">
              Ontology Radar Profile (Speculative · Evidence-Based · Genetic Means)
            </h3>
            {!suite ? (
              <div className="text-xs text-slate-500">Loading ontology profiles...</div>
            ) : (
              <OntologyRadarChart
                profiles={suite.scenario_analysis.parameter_profiles}
                methodCounts={{
                  speculative: specSummary?.count ?? 0,
                  evidence_based: evSummary?.count ?? 0,
                  genetic: genSummary?.count ?? 0,
                }}
              />
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="mb-4 text-sm font-semibold text-slate-900">
              Comparative Method Summary Table
            </h3>
            {!comparative && !suite ? (
              <div className="text-xs text-slate-500">Loading comparative summary...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Method</th>
                      <th className="px-4 py-2.5 font-medium">Scenarios</th>
                      <th className="px-4 py-2.5 font-medium">Validated</th>
                      <th className="px-4 py-2.5 font-medium">Distinct Regimes</th>
                      <th className="px-4 py-2.5 font-medium">8D Dispersion</th>
                      <th className="px-4 py-2.5 font-medium">Mean Horizon</th>
                      <th className="px-4 py-2.5 font-medium">Mean Decisiveness</th>
                      <th className="px-4 py-2.5 font-medium">Mean Productivity</th>
                      <th className="px-4 py-2.5 font-medium">Mean Alignment</th>
                      <th className="px-4 py-2.5 font-medium">Mean Deception</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {(["speculative", "evidence_based", "genetic"] as const).map((method) => {
                      const suiteRow = suite?.scenario_analysis.method_summary[method];
                      const compRow = comparative?.by_method[method];
                      const count = suiteRow?.count ?? compRow?.count ?? 0;
                      const empty = count === 0;
                      return (
                        <tr key={method} className="hover:bg-slate-50">
                          <td
                            className={`px-4 py-3 font-semibold ${
                              method === "evidence_based"
                                ? "text-indigo-700"
                                : method === "genetic"
                                  ? "text-amber-700"
                                  : "text-slate-900"
                            }`}
                          >
                            {method}
                          </td>
                          <td className="px-4 py-3">{count}</td>
                          <td className="px-4 py-3">
                            {suiteRow ? `${suiteRow.validated_count}/${count}` : "—"}
                          </td>
                          <td className="px-4 py-3">
                            {suiteRow?.distinct_regimes ?? compRow?.distinct_regimes ?? 0}
                          </td>
                          <td className="px-4 py-3">
                            {empty || !suiteRow
                              ? "—"
                              : suiteRow.within_group_dispersion.toFixed(3)}
                          </td>
                          <td className="px-4 py-3">
                            {empty
                              ? "—"
                              : `${(suiteRow?.avg_horizon ?? compRow?.avg_horizon ?? 0).toFixed(1)}y`}
                          </td>
                          <td className="px-4 py-3">
                            {empty
                              ? "—"
                              : (suiteRow?.avg_decisiveness ?? compRow?.avg_decisiveness ?? 0).toFixed(3)}
                          </td>
                          <td className="px-4 py-3">
                            {empty
                              ? "—"
                              : `${(suiteRow?.avg_productivity ?? compRow?.avg_productivity ?? 0).toFixed(2)}x`}
                          </td>
                          <td className="px-4 py-3">
                            {empty
                              ? "—"
                              : (suiteRow?.avg_alignment_maturity ?? compRow?.avg_alignment_maturity ?? 0).toFixed(3)}
                          </td>
                          <td className="px-4 py-3">
                            {empty || !suiteRow
                              ? "—"
                              : suiteRow.avg_deception_risk.toFixed(3)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-slate-900">
                10-Dimension Distribution Statistics (Min / Median / Mean / StdDev / Max)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Dimension</th>
                      <th className="px-3 py-2 font-medium">All Mean (SD)</th>
                      <th className="px-3 py-2 font-medium">Speculative Mean (Min–Max)</th>
                      <th className="px-3 py-2 font-medium">Evidence Mean (Min–Max)</th>
                      <th className="px-3 py-2 font-medium">Genetic Mean (Min–Max)</th>
                      <th className="px-3 py-2 font-medium">Ev − Spec Shift</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {suite.scenario_analysis.parameter_profiles.map((row) => {
                      const shift = row.evidence_based.mean - row.speculative.mean;
                      const hasGen = (genSummary?.count ?? 0) > 0;
                      return (
                        <tr key={row.key} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-sans font-medium text-slate-900">
                            {row.label}{" "}
                            <span className="font-mono text-[10px] text-slate-400">
                              ({row.unit})
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.all.mean.toFixed(2)} ({row.all.std_dev.toFixed(2)})
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.speculative.mean.toFixed(2)} ({row.speculative.min.toFixed(2)}–
                            {row.speculative.max.toFixed(2)})
                          </td>
                          <td className="px-3 py-2 text-indigo-700">
                            {row.evidence_based.mean.toFixed(2)} (
                            {row.evidence_based.min.toFixed(2)}–
                            {row.evidence_based.max.toFixed(2)})
                          </td>
                          <td className="px-3 py-2 text-amber-700">
                            {hasGen
                              ? `${row.genetic.mean.toFixed(2)} (${row.genetic.min.toFixed(2)}–${row.genetic.max.toFixed(2)})`
                              : "—"}
                          </td>
                          <td
                            className={`px-3 py-2 font-semibold ${
                              shift >= 0 ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {shift >= 0 ? "+" : ""}
                            {shift.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* View 2: Signal Analysis */}
      {view === "signals" && (
        <div className="space-y-6">
          {!suite ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-xs text-slate-500">
              Loading signal analytics...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    Signal Corpus Size
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                    {sigSummary?.total_signals ?? suite.totals.signals}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {sigSummary?.active_sources ?? suite.signal_analysis.source_breakdown.length} active sources
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    High-Impact Quadrant
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-indigo-700">
                    {sigSummary?.high_impact_count ??
                      suite.signal_analysis.scatter_points.filter(
                        (p) => p.relevance_score >= 0.5 && p.confidence_score >= 0.55
                      ).length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Relevance ≥ 0.50 & Confidence ≥ 0.55
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    Mean Signal Quality
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                    rel={(sigSummary?.mean_relevance ?? 0).toFixed(2)}{" "}
                    <span className="text-xs font-normal text-slate-400">·</span>{" "}
                    <span className="text-emerald-700">
                      conf={(sigSummary?.mean_confidence ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {sigSummary?.evidence_linked_count ?? 0} linked to scenario priors
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    Thematic Trend Validator
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700">
                    {trendValAudit?.validated_count ?? suite.signal_analysis.trends.length} passed
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {trendValAudit?.filtered_noise_terms_count ?? 0} non-domain tokens filtered
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="mb-3 text-sm font-semibold text-slate-900">
                    Signal Classification Quality Matrix
                  </h3>
                  <SignalClassificationChart
                    classifications={suite.signal_analysis.classifications}
                  />
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="mb-3 text-sm font-semibold text-slate-900">
                    Signal Relevance × Confidence Quadrant
                  </h3>
                  <SignalQuadrantScatter points={suite.signal_analysis.scatter_points} />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Validated AI / AGI / ASI Thematic Trend Convergence
                  </h3>
                  {trendValAudit && (
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {trendValAudit.ontology_concepts_checked} ontology concepts checked ·{" "}
                      {trendValAudit.rejected_candidate_count} rejected below threshold
                    </span>
                  )}
                </div>
                <SignalTrendsChart trends={suite.signal_analysis.trends} />
                {trendValAudit &&
                  (trendValAudit.rejected_noise_sample.length > 0 ||
                    trendValAudit.rejected_concepts.length > 0) && (
                    <div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-700">
                        Trend Validator Audit:
                      </span>{" "}
                      {trendValAudit.rejected_noise_sample.length > 0 && (
                        <span>
                          filtered non-AI terms (
                          <span className="font-mono text-slate-600">
                            {trendValAudit.rejected_noise_sample.slice(0, 8).join(", ")}
                          </span>
                          )
                        </span>
                      )}
                      {trendValAudit.rejected_concepts.length > 0 && (
                        <span>
                          {trendValAudit.rejected_noise_sample.length > 0 ? " · " : ""}
                          excluded {trendValAudit.rejected_concepts.length} weak concept candidate(s)
                        </span>
                      )}
                    </div>
                  )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-4 text-sm font-semibold text-slate-900">
                  Source Diversity & Temporal Signal Velocity
                </h3>
                <SignalSourceTimelineChart
                  sources={suite.signal_analysis.source_breakdown}
                  timeline={suite.signal_analysis.timeline}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* View 3: Scenario Phase Space */}
      {view === "phase-space" && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">
              Interactive 2D Scenario Trajectory Phase Space
            </h3>
            {!suite ? (
              <div className="text-xs text-slate-500">Loading scenario phase space...</div>
            ) : (
              <ScenarioPhaseSpaceScatter
                points={suite.scenario_analysis.phase_space_points}
                onSelectScenario={onSelectScenario}
              />
            )}
          </div>

          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-slate-900">
                Emergence Mode, Takeoff Speed & Regime Tag Distributions
              </h3>
              <EmergenceAndRegimeCharts
                emergenceModes={suite.scenario_analysis.emergence_modes}
                takeoffSpeeds={suite.scenario_analysis.takeoff_speeds}
                regimeTags={suite.scenario_analysis.regime_tags}
              />
            </div>
          )}
        </div>
      )}

      {/* View 4: Correlations & Regimes */}
      {view === "correlations" && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  8×8 Parameter Pearson Correlation Matrix
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Empirical linear coupling (r ∈ [−1.00, +1.00]) across generated scenarios. Indigo indicates positive correlation; rose indicates inverse coupling.
                </p>
              </div>
            </div>
            {!suite ? (
              <div className="text-xs text-slate-500">Computing correlations...</div>
            ) : (
              <CorrelationMatrixHeatmap
                matrix={suite.scenario_analysis.correlation_matrix}
              />
            )}
          </div>

          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-slate-900">
                Regime & Emergence Profile Breakdown
              </h3>
              <EmergenceAndRegimeCharts
                emergenceModes={suite.scenario_analysis.emergence_modes}
                takeoffSpeeds={suite.scenario_analysis.takeoff_speeds}
                regimeTags={suite.scenario_analysis.regime_tags}
              />
            </div>
          )}
        </div>
      )}

      {/* View 5: Provenance & Calibration */}
      {view === "provenance" && (
        <div className="space-y-6">
          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-slate-900">
                Signal Provenance Influence & Historical Calibration Benchmarks
              </h3>
              <ProvenanceAndCalibrationCharts
                provenanceImpact={suite.scenario_analysis.provenance_impact}
                calibrationSeries={suite.scenario_analysis.calibration_series}
              />
            </div>
          )}

          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                Live 3-Stage Validation Pipeline Audit
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {suite.scenario_analysis.validation_stages.map((st) => (
                  <div
                    key={st.stage}
                    className="rounded border border-slate-200 p-4 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">
                        {st.stage}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-700">
                        {st.pass_rate}% pass
                      </span>
                    </div>
                    <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-600">
                      {st.passed}/{st.checks} checks · {st.errors} errors ·{" "}
                      {st.warnings} warnings
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileCheck2 className="h-4 w-4 text-indigo-600" />
                Historical Validation Calibration Reports ({reports.length})
              </h3>
              <span className="text-xs text-slate-500">Loaded from reports/*.json</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Report</th>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Mode</th>
                    <th className="px-3 py-2 font-medium">Total</th>
                    <th className="px-3 py-2 font-medium">First-Pass Valid</th>
                    <th className="px-3 py-2 font-medium">Mean Latency</th>
                    <th className="px-3 py-2 font-medium">LLM Attempts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {reports.map((rep) => {
                    const rate = rep.summary?.rates?.first_pass_valid;
                    const meanLat = rep.summary?.latency_seconds?.all?.mean;
                    return (
                      <tr key={rep.filename} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-slate-900">{rep.filename}</td>
                        <td className="px-3 py-2.5 text-indigo-700">{rep.model}</td>
                        <td className="px-3 py-2.5">
                          {rep.mock ? "mock" : "real-ollama"}
                        </td>
                        <td className="px-3 py-2.5">{rep.summary?.total ?? "—"}</td>
                        <td className="px-3 py-2.5">
                          {typeof rate === "number"
                            ? `${Math.round(rate * 100)}%`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          {typeof meanLat === "number" ? `${meanLat.toFixed(1)}s` : "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          {rep.summary?.llm_attempts_total ?? 0}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
