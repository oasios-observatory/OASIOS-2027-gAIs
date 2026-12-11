import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  Printer,
  RefreshCw,
} from "lucide-react";
import {
  CorrelationMatrixHeatmap,
  EmergenceAndRegimeCharts,
  OntologyRadarChart,
  ScenarioPhaseSpaceScatter,
} from "./charts/ScenarioVisualizations";
import {
  SignalQuadrantScatter,
  SignalSourceTimelineChart,
} from "./charts/SignalVisualizations";
import { generateOasiosPdfReport } from "../utils/generateOasiosPdf";
import {
  buildCrossMethodInsight,
  buildLimitationsGuide,
  buildObservatoryHealth,
  buildPhasedScenarioBriefings,
  buildReportExplanations,
  selectExemplarScenarios,
  type ReportConfig,
  type ReportDataPayload,
} from "../utils/reportAnalytics";

export function PdfReportTab({
  initialData,
  onRefreshWorkspace,
}: {
  initialData?: ReportDataPayload | null;
  onRefreshWorkspace?: () => Promise<void>;
}) {
  const [data, setData] = useState<ReportDataPayload | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [lastExport, setLastExport] = useState<{
    filename: string;
    pageCount: number;
  } | null>(null);

  const [config, setConfig] = useState<ReportConfig>({
    title: "OASIOS Observatory Trajectory & Signal Intelligence Report",
    subtitle:
      "Full-Corpus Statistical Synthesis, Multi-Method Visualizations & Curated Exemplar Dossier",
    author: "OASIOS Research Observatory",
    methodFilter: "all",
    exemplarCount: 6,
    includeExecutiveSummary: true,
    includeObservatoryHealth: true,
    includeSignalAnalysis: true,
    includeComparativeAnalysis: true,
    includeRegimeAndMatrix: true,
    includeCorrelationsAndProvenance: true,
    includeValidationAndCalibration: true,
    includeRecentScenarios: true,
    includeScenarioParameters: true,
    includeLimitationsGuide: true,
  });

  useEffect(() => {
    if (initialData) {
      setData(initialData);
      setLoading(false);
    }
  }, [initialData]);

  const loadReportData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (onRefreshWorkspace) {
        await onRefreshWorkspace();
        return;
      }
      const res = await fetch("/api/report-data");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ReportDataPayload;
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load observatory report data."
      );
    } finally {
      setLoading(false);
    }
  }, [onRefreshWorkspace]);

  useEffect(() => {
    if (initialData) return;
    void loadReportData();
  }, [initialData, loadReportData]);

  const filteredScenarios = useMemo(() => {
    if (!data) return [];
    if (config.methodFilter === "all") return data.scenarios;
    return data.scenarios.filter((s) => s.generation_method === config.methodFilter);
  }, [data, config.methodFilter]);

  const filteredPhasePoints = useMemo(() => {
    if (!data) return [];
    if (config.methodFilter === "all") return data.scenario_analysis.phase_space_points;
    return data.scenario_analysis.phase_space_points.filter(
      (p) => p.generation_method === config.methodFilter
    );
  }, [data, config.methodFilter]);

  const exemplarScenarios = useMemo(() => {
    return selectExemplarScenarios(filteredScenarios, config.exemplarCount);
  }, [filteredScenarios, config.exemplarCount]);

  const explanations = useMemo(() => {
    if (!data) return null;
    return buildReportExplanations(
      data,
      filteredScenarios,
      exemplarScenarios,
      config.methodFilter
    );
  }, [data, filteredScenarios, exemplarScenarios, config.methodFilter]);

  const crossMethod = useMemo(() => {
    if (!data) return null;
    return buildCrossMethodInsight(data);
  }, [data]);

  const observatoryHealth = useMemo(() => {
    if (!data) return null;
    return buildObservatoryHealth(data);
  }, [data]);

  const phasedBriefings = useMemo(() => {
    return buildPhasedScenarioBriefings(exemplarScenarios);
  }, [exemplarScenarios]);

  const limitationsGuide = useMemo(() => {
    if (!data) return null;
    return buildLimitationsGuide(data);
  }, [data]);

  const radarProfiles = useMemo(() => {
    if (!data) return [];
    return data.scenario_analysis.parameter_comparison.map((row) => ({
      key: row.key,
      label: row.label,
      short_label: row.short_label ?? row.label,
      unit: row.unit,
      normalized: row.normalized,
      all: row.all,
      speculative: row.speculative,
      evidence_based: row.evidence_based,
      genetic: row.genetic ?? { min: 0, mean: 0, median: 0, std_dev: 0, max: 0 },
    }));
  }, [data]);

  function handleDownloadPdf() {
    if (!data || !explanations) return;
    setGeneratingPdf(true);
    try {
      const result = generateOasiosPdfReport({
        data,
        config,
        filteredScenarios,
        exemplarScenarios,
        explanations,
      });
      setLastExport(result);
    } finally {
      setGeneratingPdf(false);
    }
  }

  function handleExportJson() {
    if (!data || !explanations) return;
    const bundle = {
      report_config: config,
      generated_at: data.generated_at,
      explanations,
      cross_method_insight: crossMethod,
      observatory_health: observatoryHealth,
      summary: data.summary,
      signal_analysis: {
        summary: data.signal_analysis.summary,
        classifications: data.signal_analysis.classifications,
        source_breakdown: data.signal_analysis.source_breakdown,
        timeline: data.signal_analysis.timeline,
        trends: data.signal_analysis.trends,
        trend_validation: data.signal_analysis.trend_validation,
        exemplar_signals: data.signal_analysis.exemplar_signals,
      },
      scenario_analysis: {
        speculative_count: data.scenario_analysis.speculative_count,
        evidence_count: data.scenario_analysis.evidence_count,
        genetic_count: data.scenario_analysis.genetic_count,
        method_summary: data.scenario_analysis.method_summary,
        parameter_comparison: data.scenario_analysis.parameter_comparison,
        correlation_matrix: data.scenario_analysis.correlation_matrix,
        emergence_modes: data.scenario_analysis.emergence_modes,
        takeoff_speeds: data.scenario_analysis.takeoff_speeds,
        regime_tags: data.scenario_analysis.regime_tags,
        provenance_impact: data.scenario_analysis.provenance_impact,
        validation_stages: data.scenario_analysis.validation_stages,
        calibration_reports: data.scenario_analysis.calibration_reports,
      },
      phased_exemplar_briefings: phasedBriefings,
      limitations_guide: limitationsGuide,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oasios-report-bundle-${new Date(data.generated_at)
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Assembling live signal corpus, statistical matrices, and exemplar trajectories...
      </div>
    );
  }

  if (
    error ||
    !data ||
    !explanations ||
    !crossMethod ||
    !observatoryHealth ||
    !limitationsGuide
  ) {
    return (
      <div className="rounded-lg border border-rose-200 bg-white p-8 text-center text-sm text-rose-700">
        <div>Unable to build report data: {error ?? "Unknown error"}</div>
        <button
          type="button"
          onClick={() => void loadReportData()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const normalizedComparison = data.scenario_analysis.parameter_comparison.filter(
    (r) => r.normalized
  );
  const visibleCalibrations = data.scenario_analysis.calibration_reports.slice(0, 8);
  const maxProvLinks = Math.max(
    1,
    ...data.scenario_analysis.provenance_impact.map((p) => p.links_count)
  );
  const specMethod = data.scenario_analysis.method_summary.speculative;
  const evMethod = data.scenario_analysis.method_summary.evidence_based;
  const genMethod = data.scenario_analysis.method_summary.genetic;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Configuration & Export Studio */}
      <aside className="no-print space-y-4 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-indigo-600" />
              Report & PDF Studio
            </h2>
            <button
              type="button"
              onClick={() => void loadReportData()}
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
              title="Refresh data from live store"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              Sync Data
            </button>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            Synthesizes collected corpus statistics, all observatory visualizations, and curated strongest, extreme, and centroid exemplars without dumping raw lists.
          </p>

          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label
                htmlFor="report-title"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Report Title
              </label>
              <input
                id="report-title"
                type="text"
                value={config.title}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, title: e.target.value }))
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="report-subtitle"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Subtitle
              </label>
              <input
                id="report-subtitle"
                type="text"
                value={config.subtitle}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, subtitle: e.target.value }))
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="report-author"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Prepared By
              </label>
              <input
                id="report-author"
                type="text"
                value={config.author}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, author: e.target.value }))
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700">
                Scenario Scope Filter
              </span>
              <div className="grid grid-cols-4 gap-1 rounded-md bg-slate-100 p-1">
                {(
                  [
                    ["all", "All"],
                    ["speculative", "Spec."],
                    ["evidence_based", "Evid."],
                    ["genetic", "Genetic"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, methodFilter: key }))
                    }
                    className={`rounded px-2 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                      config.methodFilter === key
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700">
                Curated Exemplar Scenarios (Extremes & Average)
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1">
                {[4, 6, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, exemplarCount: n }))
                    }
                    className={`rounded px-2 py-1.5 font-mono text-xs font-medium tabular-nums transition whitespace-nowrap shrink-0 ${
                      config.exemplarCount === n
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {n} Exemplars
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
            <div className="text-xs font-medium text-slate-700">
              Included Dossier Sections
            </div>
            {(
              [
                [
                  "includeExecutiveSummary",
                  "01. Executive Synthesis & Method Trade-Offs",
                ],
                [
                  "includeObservatoryHealth",
                  "02. Data Quality & Observatory Health",
                ],
                ["includeSignalAnalysis", "03. Signal Intelligence, Quadrants & Trends"],
                [
                  "includeComparativeAnalysis",
                  "04. Radar, Method Summary & 10-Dim Stats",
                ],
                [
                  "includeRegimeAndMatrix",
                  "05. Phase Space, Regimes & Exemplar Index",
                ],
                [
                  "includeCorrelationsAndProvenance",
                  "06. Pearson Correlations & Provenance Impact",
                ],
                [
                  "includeValidationAndCalibration",
                  "07. Validation Audit & Calibration Runs",
                ],
                ["includeRecentScenarios", "08. Phased Exemplar Scenario Briefings"],
                [
                  "includeScenarioParameters",
                  "Include 10-Dim Parameter Snapshot per Briefing",
                ],
                [
                  "includeLimitationsGuide",
                  "09. Limitations & Interpretation Guide",
                ],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
              >
                <input
                  type="checkbox"
                  checked={config[field]}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, [field]: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={generatingPdf}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {generatingPdf ? "Rendering Vector PDF..." : "Download PDF Report"}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Dossier
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FileJson className="h-3.5 w-3.5" />
                Export JSON
              </button>
            </div>
          </div>

          {lastExport && (
            <div className="mt-3 flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold">PDF Report Downloaded</div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-emerald-800">
                  {lastExport.filename} · {lastExport.pageCount} pages
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <div className="font-semibold text-slate-900">Report Payload Scope</div>
          <dl className="mt-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
            <div className="flex justify-between">
              <dt className="text-slate-500">Collected Signals (Stats)</dt>
              <dd className="text-slate-900">{data.signal_analysis.summary.total_signals}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Signal Exemplars Selected</dt>
              <dd className="text-indigo-700">{data.signal_analysis.exemplar_signals.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Scenarios in Scope (Stats)</dt>
              <dd className="text-slate-900">{filteredScenarios.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Scenario Exemplars Featured</dt>
              <dd className="text-indigo-700">{exemplarScenarios.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Calibration Runs</dt>
              <dd className="text-slate-900">
                {data.scenario_analysis.calibration_reports.length}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Visualizations & Tables</dt>
              <dd className="text-slate-900">10 Charts · 7 Tables</dd>
            </div>
          </dl>
        </div>
      </aside>

      {/* Right Editorial Report Preview */}
      <article className="print-only-full space-y-6 lg:col-span-8">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {/* Masthead */}
          <div className="border-b border-slate-200 bg-slate-900 px-6 py-7 text-white sm:px-8">
            <div className="font-mono text-[11px] font-medium tracking-widest text-indigo-300">
              OASIOS OBSERVATORY · ANALYTICAL RESEARCH DOSSIER
            </div>
            <h1 className="mt-2 font-editorial text-2xl font-semibold leading-tight text-white text-balance sm:text-3xl">
              {config.title || "OASIOS Observatory Analytical Report"}
            </h1>
            <p className="mt-2 text-sm text-slate-300">{config.subtitle}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3 font-mono text-[11px] text-slate-300">
              <span>Prepared by {config.author}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Generated {new Date(data.generated_at).toLocaleString()}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Scope:{" "}
                {config.methodFilter === "all"
                  ? "All Generation Methods"
                  : config.methodFilter}
              </span>
            </div>
          </div>

          <div className="space-y-10 p-6 sm:p-8">
            {/* 01. Executive Summary */}
            {config.includeExecutiveSummary && (
              <section className="print-break-inside-avoid space-y-5">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    01. EXECUTIVE OVERVIEW
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    Collected Corpus Statistics & Observatory Synthesis
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    [
                      "Experiments / Sets",
                      `${data.summary.experiments} / ${data.summary.parameter_sets}`,
                      `S=${data.scenario_analysis.speculative_count} · E=${data.scenario_analysis.evidence_count} · G=${data.scenario_analysis.genetic_count}`,
                    ],
                    [
                      "Validated Scenarios",
                      `${data.summary.validated_scenarios} / ${data.summary.scenarios}`,
                      `${data.summary.validation_pass_rate}% pass rate`,
                    ],
                    [
                      "Weak Signal Corpus",
                      `${data.summary.signals}`,
                      `${data.summary.active_sources} sources · ${data.summary.high_impact_signals} high-impact`,
                    ],
                    [
                      "Regimes & Trends",
                      `${data.summary.distinct_regimes} / ${data.summary.validated_trends}`,
                      `${data.summary.provenance_links} links · ${data.summary.total_repairs_applied} repairs`,
                    ],
                  ].map(([label, val, sub]) => (
                    <div
                      key={label}
                      className="rounded border border-slate-200 bg-slate-50 p-3.5"
                    >
                      <div className="text-[11px] font-medium text-slate-500">
                        {label}
                      </div>
                      <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
                        {val}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                        {sub}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-900">
                    Executive Synthesis
                  </div>
                  <p className="mt-1.5 font-editorial text-sm leading-relaxed text-slate-700">
                    {explanations.executiveSynthesis}
                  </p>
                </div>

                {/* Highlighted Cross-Method Trade-Off Callout */}
                <div className="rounded border border-indigo-200 bg-indigo-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      {crossMethod.headline}
                    </div>
                    <div className="font-mono text-[11px] text-indigo-700">
                      {crossMethod.primaryLabel} vs. {crossMethod.baselineLabel}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {crossMethod.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded border border-slate-200 bg-white p-2.5"
                      >
                        <div className="text-[11px] font-medium text-slate-500">
                          {m.label}
                        </div>
                        <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                          <span className="text-sm font-semibold text-slate-900">
                            {m.primaryValue}
                          </span>
                          <span className="text-[11px] font-semibold text-indigo-700">
                            {m.deltaText}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          Base: <span className="font-mono tabular-nums">{m.baselineValue}</span> · {m.directionNote}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* 02. Data Quality & Observatory Health */}
            {config.includeObservatoryHealth && (
              <section className="print-break-inside-avoid space-y-5 border-t border-slate-200 pt-8">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-2">
                  <div>
                    <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                      02. DATA QUALITY & OBSERVATORY HEALTH
                    </div>
                    <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                      Corpus Integrity Audit & Prioritized Actions
                    </h2>
                  </div>
                  <div className="font-mono text-xs font-semibold text-slate-700">
                    Overall Status:{" "}
                    <span
                      className={
                        observatoryHealth.overallStatus === "Nominal"
                          ? "text-emerald-700"
                          : observatoryHealth.overallStatus === "Attention"
                          ? "text-amber-700"
                          : "text-rose-700"
                      }
                    >
                      {observatoryHealth.overallStatus}
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-slate-700">
                  {observatoryHealth.summaryText}
                </p>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="overflow-x-auto rounded border border-slate-200 lg:col-span-7">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Integrity Metric</th>
                          <th className="px-3 py-2 text-right font-medium">Observed</th>
                          <th className="px-3 py-2 text-right font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {observatoryHealth.metrics.map((hm) => (
                          <tr key={hm.label} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-900">{hm.label}</div>
                              <div className="text-[11px] text-slate-500">{hm.note}</div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              <div className="font-semibold text-slate-900">{hm.value}</div>
                              <div className="text-[10px] text-slate-500">{hm.benchmark}</div>
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono text-[11px] font-semibold ${
                                hm.status === "Nominal"
                                  ? "text-emerald-700"
                                  : hm.status === "Attention"
                                  ? "text-amber-700"
                                  : "text-rose-700"
                              }`}
                            >
                              {hm.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
                    <div className="text-xs font-semibold text-slate-900">
                      Prioritized Observatory Actions
                    </div>
                    <div className="mt-3 space-y-3">
                      {observatoryHealth.actions.map((act) => (
                        <div
                          key={`${act.priority}-${act.area}`}
                          className="border-b border-slate-200 pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span
                              className={
                                act.priority === "P1"
                                  ? "font-bold text-rose-700"
                                  : act.priority === "P2"
                                  ? "font-bold text-amber-700"
                                  : "font-semibold text-slate-600"
                              }
                            >
                              {act.priority}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                            <span className="font-semibold text-slate-800">{act.area}</span>
                          </div>
                          <div className="mt-1 text-xs font-medium text-slate-900">
                            {act.action}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                            {act.rationale}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 03. Signal Intelligence */}
            {config.includeSignalAnalysis && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    03. SIGNAL INTELLIGENCE
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    Signal Corpus Statistics, Quality Quadrants & Exemplars
                  </h2>
                </div>

                {/* Signal Statistics Strip */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    [
                      "Corpus & Sources",
                      `${data.signal_analysis.summary.total_signals} / ${data.signal_analysis.summary.active_sources}`,
                      "Total signals / Active feeds",
                    ],
                    [
                      "High-Impact Quadrant",
                      `${data.signal_analysis.summary.high_impact_count}`,
                      "Rel >= 0.50 & Conf >= 0.55",
                    ],
                    [
                      "Mean Rel. / Conf.",
                      `${data.signal_analysis.summary.mean_relevance.toFixed(2)} / ${data.signal_analysis.summary.mean_confidence.toFixed(2)}`,
                      `${data.signal_analysis.summary.evidence_linked_count} evidence-linked`,
                    ],
                    [
                      "Trend Validator Audit",
                      `${data.signal_analysis.trend_validation.validated_count} passed`,
                      `${data.signal_analysis.trend_validation.filtered_noise_terms_count} non-AI terms filtered`,
                    ],
                  ].map(([label, val, sub]) => (
                    <div
                      key={label}
                      className="rounded border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="text-[11px] font-medium text-slate-500">
                        {label}
                      </div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                        {val}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
                    </div>
                  ))}
                </div>

                {/* Figure 1A SVG Chart */}
                <div className="print-break-inside-avoid space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Figure 1A. Signal Classification Mean Relevance vs. Confidence (n={data.signal_analysis.summary.total_signals})
                    </h3>
                    <div className="flex items-center gap-4 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 bg-indigo-600" />
                        Mean Relevance (0–1)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 bg-sky-500" />
                        Mean Confidence (0–1)
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-4">
                    <svg
                      viewBox={`0 0 680 ${Math.max(
                        110,
                        28 + data.signal_analysis.classifications.length * 36
                      )}`}
                      className="w-full"
                      role="img"
                      aria-label="Signal classification mean relevance and confidence chart"
                    >
                      {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => {
                        const x = 210 + tick * 360;
                        return (
                          <g key={tick}>
                            <line
                              x1={x}
                              y1={10}
                              x2={x}
                              y2={
                                18 + data.signal_analysis.classifications.length * 36
                              }
                              stroke="#e2e8f0"
                              strokeDasharray={tick === 0 ? undefined : "3 3"}
                            />
                            <text
                              x={x}
                              y={
                                28 + data.signal_analysis.classifications.length * 36
                              }
                              textAnchor="middle"
                              className="fill-slate-400 font-mono text-[10px]"
                            >
                              {tick.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}

                      {data.signal_analysis.classifications.map((cls, idx) => {
                        const y = 16 + idx * 36;
                        return (
                          <g key={cls.classification}>
                            <text
                              x={4}
                              y={y + 10}
                              className="fill-slate-800 font-mono text-[11px] font-medium"
                            >
                              {cls.classification}
                            </text>
                            <text
                              x={4}
                              y={y + 23}
                              className="fill-slate-500 font-sans text-[10px]"
                            >
                              n={cls.count} ({cls.share}%)
                            </text>
                            <rect
                              x={210}
                              y={y + 2}
                              width={360}
                              height={10}
                              rx={2}
                              fill="#f1f5f9"
                            />
                            <rect
                              x={210}
                              y={y + 2}
                              width={Math.max(4, cls.mean_relevance * 360)}
                              height={10}
                              rx={2}
                              fill="#4f46e5"
                            />
                            <rect
                              x={210}
                              y={y + 15}
                              width={360}
                              height={8}
                              rx={2}
                              fill="#f1f5f9"
                            />
                            <rect
                              x={210}
                              y={y + 15}
                              width={Math.max(4, cls.mean_confidence * 360)}
                              height={8}
                              rx={2}
                              fill="#0ea5e9"
                            />
                            <text
                              x={580}
                              y={y + 15}
                              className="fill-slate-800 font-mono text-[11px] tabular-nums"
                            >
                              {cls.mean_relevance.toFixed(2)} /{" "}
                              {cls.mean_confidence.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                {/* Figure 1B Quadrant Scatter */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 1B. Signal Relevance × Confidence Quadrant Scatter
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <SignalQuadrantScatter points={data.signal_analysis.scatter_points} />
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Analytical Interpretation (Figures 1A & 1B):{" "}
                    </span>
                    {explanations.signalGraph}
                  </div>
                </div>

                {/* Figure 1C Source Diversity & Timeline */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 1C. Feed Source Diversity & Temporal Signal Velocity
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <SignalSourceTimelineChart
                      sources={data.signal_analysis.source_breakdown}
                      timeline={data.signal_analysis.timeline}
                    />
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Analytical Interpretation (Figure 1C):{" "}
                    </span>
                    {explanations.signalSourcesAndTimeline}
                  </div>
                </div>

                {/* Table 1A: Curated Exemplar Signals */}
                <div className="print-break-inside-avoid space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Table 1A. Curated Exemplar Weak Signals (n={data.signal_analysis.exemplar_signals.length} Selected from {data.signal_analysis.summary.total_signals} Collected)
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500">
                      Strongest · Peak Extreme · Average · Boundary
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Exemplar Role</th>
                          <th className="px-3 py-2 font-medium">Signal Title & Rationale</th>
                          <th className="px-3 py-2 font-medium">Domain / Source</th>
                          <th className="px-3 py-2 text-right font-medium">Rel.</th>
                          <th className="px-3 py-2 text-right font-medium">Conf.</th>
                          <th className="px-3 py-2 text-right font-medium">Links</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.signal_analysis.exemplar_signals.map((sig) => (
                          <tr key={sig.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                              {sig.exemplar_role}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-900">{sig.title}</div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {sig.exemplar_rationale}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                              <div>{sig.classification}</div>
                              <div className="text-slate-400">{sig.source_name}</div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-indigo-700">
                              {sig.relevance_score.toFixed(3)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                              {sig.confidence_score.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                              {sig.linked_scenarios}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Table 1B: Validated Thematic Trends */}
                  {data.signal_analysis.trends.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-900">
                        Table 1B. Validated AI / AGI / ASI Thematic Trends ({data.signal_analysis.trend_validation.validator_name})
                      </h4>
                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2 font-medium">Validated Topic</th>
                              <th className="px-3 py-2 font-medium">Dimension</th>
                              <th className="px-3 py-2 text-right font-medium">Signals</th>
                              <th className="px-3 py-2 text-right font-medium">Share</th>
                              <th className="px-3 py-2 text-right font-medium">Mean Rel.</th>
                              <th className="px-3 py-2 text-right font-medium">Val. Score</th>
                              <th className="px-3 py-2 font-medium">Classifications</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.signal_analysis.trends.map((tr) => (
                              <tr key={tr.topic}>
                                <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                  {tr.topic}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                                  {tr.domain_dimension}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {tr.signal_count}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {Math.round(tr.share * 100)}%
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-indigo-700">
                                  {tr.mean_relevance.toFixed(3)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                                  {(tr.validation_score ?? 0).toFixed(2)}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                                  {tr.classifications.join(", ")}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Table Commentary (Tables 1A & 1B):{" "}
                    </span>
                    {explanations.signalTable}
                  </div>
                </div>
              </section>
            )}

            {/* 04. Comparative Trajectory Analysis */}
            {config.includeComparativeAnalysis && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    04. SCENARIO COMPARATIVE ANALYSIS
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    8D Ontology Radar, Method Aggregates & 10-Dimension Statistics
                  </h2>
                </div>

                {/* Figure 2A: Ontology Radar */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 2A. 8-Dimension Ontology Radar Profile (Speculative · Evidence-Based · Genetic)
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <OntologyRadarChart
                      profiles={radarProfiles}
                      methodCounts={{
                        speculative: data.scenario_analysis.speculative_count,
                        evidence_based: data.scenario_analysis.evidence_count,
                        genetic: data.scenario_analysis.genetic_count,
                      }}
                    />
                  </div>
                </div>

                {/* Figure 2B Grouped Bar Chart */}
                <div className="print-break-inside-avoid space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Figure 2B. Mean Normalized Ontology Dimensions [0.00–1.00]
                    </h3>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 bg-indigo-500" />
                        Speculative (n={data.scenario_analysis.speculative_count})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 bg-emerald-500" />
                        Evidence-Based (n={data.scenario_analysis.evidence_count})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 bg-amber-600" />
                        Genetic (n={data.scenario_analysis.genetic_count})
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-4">
                    <svg
                      viewBox={`0 0 680 ${28 + normalizedComparison.length * 38}`}
                      className="w-full"
                      role="img"
                      aria-label="Speculative, evidence-based, and genetic normalized parameter comparison"
                    >
                      {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => {
                        const x = 190 + tick * 340;
                        return (
                          <g key={tick}>
                            <line
                              x1={x}
                              y1={8}
                              x2={x}
                              y2={14 + normalizedComparison.length * 38}
                              stroke="#e2e8f0"
                              strokeDasharray={tick === 0 ? undefined : "3 3"}
                            />
                            <text
                              x={x}
                              y={24 + normalizedComparison.length * 38}
                              textAnchor="middle"
                              className="fill-slate-400 font-mono text-[10px]"
                            >
                              {tick.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}

                      {normalizedComparison.map((row, idx) => {
                        const y = 14 + idx * 38;
                        const genMean = row.genetic?.mean ?? 0;
                        const hasGen = data.scenario_analysis.genetic_count > 0;
                        return (
                          <g key={row.key}>
                            <text
                              x={4}
                              y={y + 18}
                              className="fill-slate-800 text-[11px] font-medium"
                            >
                              {row.label}
                            </text>
                            <rect
                              x={190}
                              y={y + 2}
                              width={340}
                              height={7.5}
                              rx={2}
                              fill="#f1f5f9"
                            />
                            <rect
                              x={190}
                              y={y + 2}
                              width={Math.max(3, row.speculative.mean * 340)}
                              height={7.5}
                              rx={2}
                              fill="#6366f1"
                            />
                            <rect
                              x={190}
                              y={y + 11.5}
                              width={340}
                              height={7.5}
                              rx={2}
                              fill="#f1f5f9"
                            />
                            <rect
                              x={190}
                              y={y + 11.5}
                              width={Math.max(3, row.evidence_based.mean * 340)}
                              height={7.5}
                              rx={2}
                              fill="#10b981"
                            />
                            <rect
                              x={190}
                              y={y + 21}
                              width={340}
                              height={7.5}
                              rx={2}
                              fill="#f1f5f9"
                            />
                            {hasGen && (
                              <rect
                                x={190}
                                y={y + 21}
                                width={Math.max(3, genMean * 340)}
                                height={7.5}
                                rx={2}
                                fill="#d97706"
                              />
                            )}
                            <text
                              x={540}
                              y={y + 18}
                              className="fill-slate-800 font-mono text-[10.5px] tabular-nums"
                            >
                              {row.speculative.mean.toFixed(2)} /{" "}
                              {row.evidence_based.mean.toFixed(2)} /{" "}
                              {hasGen ? genMean.toFixed(2) : "—"}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Analytical Interpretation (Figures 2A & 2B):{" "}
                    </span>
                    {explanations.comparativeGraph}
                  </div>
                </div>

                {/* Table 2A: Comparative Method Summary */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Table 2A. Comparative Method Summary (Aggregated Cohort Telemetry)
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Method</th>
                          <th className="px-3 py-2 text-right font-medium">Scenarios</th>
                          <th className="px-3 py-2 text-right font-medium">Validated</th>
                          <th className="px-3 py-2 text-right font-medium">Regimes</th>
                          <th className="px-3 py-2 text-right font-medium">8D Disp.</th>
                          <th className="px-3 py-2 text-right font-medium">Horizon</th>
                          <th className="px-3 py-2 text-right font-medium">Decis.</th>
                          <th className="px-3 py-2 text-right font-medium">Prod.</th>
                          <th className="px-3 py-2 text-right font-medium">Align.</th>
                          <th className="px-3 py-2 text-right font-medium">Decep.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {(
                          [
                            ["speculative", specMethod, "text-slate-900"],
                            ["evidence_based", evMethod, "text-indigo-700"],
                            ["genetic", genMethod, "text-amber-700"],
                          ] as const
                        ).map(([method, stats, cls]) => {
                          const empty = stats.count === 0;
                          return (
                            <tr key={method} className="hover:bg-slate-50">
                              <td className={`px-3 py-2 font-semibold ${cls}`}>
                                {method}
                              </td>
                              <td className="px-3 py-2 text-right">{stats.count}</td>
                              <td className="px-3 py-2 text-right">
                                {stats.validated_count}/{stats.count}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {stats.distinct_regimes}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : stats.within_group_dispersion.toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : `${stats.avg_horizon.toFixed(1)}y`}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : stats.avg_decisiveness.toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : `${stats.avg_productivity.toFixed(2)}x`}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : stats.avg_alignment_maturity.toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {empty ? "—" : stats.avg_deception_risk.toFixed(3)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Table 2B: Parameter Comparison */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Table 2B. 10-Dimension Trajectory Parameter Statistics (Mean · SD · Median · Min–Max)
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Metric (Unit)</th>
                          <th className="px-3 py-2 text-right font-medium">
                            All Mean (SD · Med)
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            Speculative (Min–Max)
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            Evidence (Min–Max)
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            Genetic (Min–Max)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.scenario_analysis.parameter_comparison.map((row) => {
                          const hasGen = data.scenario_analysis.genetic_count > 0;
                          return (
                            <tr key={row.key} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-medium text-slate-900">
                                {row.label}{" "}
                                <span className="font-mono text-[10px] text-slate-400">
                                  ({row.unit})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800">
                                {row.all.mean.toFixed(2)}{" "}
                                <span className="text-slate-500">
                                  ({row.all.std_dev.toFixed(2)} · {row.all.median.toFixed(2)})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-indigo-700">
                                {row.speculative.mean.toFixed(2)}{" "}
                                <span className="text-slate-500">
                                  ({row.speculative.min.toFixed(2)}–{row.speculative.max.toFixed(2)})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                                {row.evidence_based.mean.toFixed(2)}{" "}
                                <span className="text-slate-500">
                                  ({row.evidence_based.min.toFixed(2)}–{row.evidence_based.max.toFixed(2)})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                                {hasGen && row.genetic ? (
                                  <>
                                    {row.genetic.mean.toFixed(2)}{" "}
                                    <span className="text-slate-500">
                                      ({row.genetic.min.toFixed(2)}–{row.genetic.max.toFixed(2)})
                                    </span>
                                  </>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Table Commentary (Tables 2A & 2B):{" "}
                    </span>
                    {explanations.comparativeTable}
                  </div>
                </div>
              </section>
            )}

            {/* 05. Phase Space, Regimes & Curated Exemplar Matrix */}
            {config.includeRegimeAndMatrix && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    05. PHASE SPACE, REGIMES & EXEMPLAR INDEX
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    Trajectory Phase Space, Emergence Topology & Curated Exemplars
                  </h2>
                </div>

                {/* Figure 3A: Scenario Phase Space */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 3A. 2D Scenario Trajectory Phase Space (n={filteredPhasePoints.length} in Scope)
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <ScenarioPhaseSpaceScatter points={filteredPhasePoints} />
                  </div>
                </div>

                {/* Figure 3B & 3C: Emergence, Takeoff & Regime Tags */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 3B. Emergence Modes, Takeoff Speeds & Analytical Regime Prevalence
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <EmergenceAndRegimeCharts
                      emergenceModes={data.scenario_analysis.emergence_modes}
                      takeoffSpeeds={data.scenario_analysis.takeoff_speeds}
                      regimeTags={data.scenario_analysis.regime_tags.map((r) => ({
                        tag: r.tag,
                        total: r.count,
                        share: r.share,
                        speculative: r.speculative_count,
                        evidence_based: r.evidence_count,
                        genetic: r.genetic_count ?? 0,
                      }))}
                    />
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Analytical Interpretation (Figures 3A & 3B):{" "}
                    </span>
                    {explanations.phaseSpaceAndRegimeGraph}
                  </div>
                </div>

                {/* Table 3: Curated Exemplar Scenario Matrix */}
                <div className="print-break-inside-avoid space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Table 3. Curated Exemplar Scenario Matrix (n={exemplarScenarios.length} Selected from {filteredScenarios.length} Scoped Trajectories)
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500">
                      Strongest · Extremes · Corpus Centroid
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Exemplar Role</th>
                          <th className="px-3 py-2 font-medium">Scenario</th>
                          <th className="px-3 py-2 font-medium">Method</th>
                          <th className="px-3 py-2 text-right font-medium">Horizon</th>
                          <th className="px-3 py-2 font-medium">Takeoff</th>
                          <th className="px-3 py-2 text-right font-medium">Decis.</th>
                          <th className="px-3 py-2 text-right font-medium">Align.</th>
                          <th className="px-3 py-2 text-right font-medium">Decep.</th>
                          <th className="px-3 py-2 text-right font-medium">Prod.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exemplarScenarios.map((sc) => (
                          <tr key={sc.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                              {sc.exemplar_role}
                            </td>
                            <td className="max-w-[210px] px-3 py-2">
                              <div className="truncate font-medium text-slate-900">
                                {sc.title}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {sc.exemplar_rationale}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                              {sc.generation_method}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">
                              {sc.assembled_data.scenario.target_horizon_years}y
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                              {sc.assembled_data.scenario.emergence_profile.takeoff_speed}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {Number(
                                sc.structured_data.asi_emergence.strategic_decisiveness
                              ).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {Number(
                                sc.structured_data.alignment_and_control.alignment_maturity
                              ).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {Number(
                                sc.structured_data.alignment_and_control.deception_risk
                              ).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {Number(
                                sc.structured_data.economic_transformation
                                  .productivity_multiplier
                              ).toFixed(1)}
                              x
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Table Commentary (Table 3):{" "}
                    </span>
                    {explanations.scenarioMatrixTable}
                  </div>
                </div>
              </section>
            )}

            {/* 06. Correlations & Provenance Impact */}
            {config.includeCorrelationsAndProvenance && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    06. PARAMETER CORRELATIONS & PROVENANCE
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    8×8 Pearson Correlation Matrix & Signal Provenance Impact
                  </h2>
                </div>

                {/* Figure 4A Correlation Matrix */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 4A. 8×8 Ontology Parameter Pearson Correlation Matrix (r ∈ [−1.00, +1.00])
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <CorrelationMatrixHeatmap
                      matrix={data.scenario_analysis.correlation_matrix}
                    />
                  </div>
                </div>

                {/* Figure 4B Provenance Impact */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 4B. Signal-to-Scenario Provenance Impact by Signal Classification
                  </h3>
                  {data.scenario_analysis.provenance_impact.length === 0 ? (
                    <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                      No explicit signal-to-scenario provenance links recorded yet. Run an evidence-based experiment to populate downstream provenance shifts.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {data.scenario_analysis.provenance_impact.map((item) => (
                        <div
                          key={item.classification}
                          className="rounded border border-slate-200 bg-white p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900">
                              {item.classification}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-indigo-700">
                              {item.links_count} links · {item.unique_scenarios} scenarios
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full bg-slate-100">
                            <div
                              className="h-full bg-indigo-600"
                              style={{
                                width: `${Math.max(
                                  6,
                                  (item.links_count / maxProvLinks) * 100
                                )}%`,
                              }}
                            />
                          </div>
                          <div className="mt-1.5 font-mono text-[11px] tabular-nums text-slate-600">
                            align={item.mean_scenario_alignment.toFixed(2)} · decis=
                            {item.mean_scenario_decisiveness.toFixed(2)} · decep=
                            {item.mean_scenario_deception.toFixed(2)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Analytical Interpretation (Figures 4A & 4B):{" "}
                    </span>
                    {explanations.correlationAndProvenanceGraph}
                  </div>
                </div>
              </section>
            )}

            {/* 07. Validation & Calibration */}
            {config.includeValidationAndCalibration && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    07. VALIDATION & CALIBRATION
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    3-Stage Validation Audit & Historical Calibration Benchmarks
                  </h2>
                </div>

                {visibleCalibrations.length > 0 && (
                  <div className="print-break-inside-avoid space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Figure 5. Historical Calibration First-Pass Validity (%) & Mean Latency
                      </h3>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                        <span className="inline-block h-2.5 w-2.5 bg-teal-500" />
                        First-Pass Valid Rate (%)
                      </span>
                    </div>

                    <div className="rounded border border-slate-200 bg-white p-4">
                      <svg
                        viewBox={`0 0 680 ${20 + visibleCalibrations.length * 26}`}
                        className="w-full"
                        role="img"
                        aria-label="Calibration first-pass validity and latency chart"
                      >
                        {visibleCalibrations.map((rep, idx) => {
                          const y = 12 + idx * 26;
                          const rate = rep.summary?.rates?.first_pass_valid ?? 0;
                          const pct = Math.round(rate * 100);
                          const lat = rep.summary?.latency_seconds?.all?.mean;
                          const shortName = rep.filename
                            .replace("validation_calibration_", "")
                            .replace(".json", "");
                          return (
                            <g key={rep.filename}>
                              <text
                                x={4}
                                y={y + 12}
                                className="fill-slate-800 font-mono text-[10.5px]"
                              >
                                {shortName} ({rep.model})
                              </text>
                              <rect
                                x={260}
                                y={y + 3}
                                width={310}
                                height={12}
                                rx={2}
                                fill="#f1f5f9"
                              />
                              <rect
                                x={260}
                                y={y + 3}
                                width={Math.max(4, rate * 310)}
                                height={12}
                                rx={2}
                                fill="#14b8a6"
                              />
                              <text
                                x={580}
                                y={y + 13}
                                className="fill-slate-800 font-mono text-[11px] tabular-nums"
                              >
                                {pct}%{typeof lat === "number" ? ` · ${lat.toFixed(1)}s` : ""}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Analytical Interpretation (Figure 5):{" "}
                      </span>
                      {explanations.calibrationGraph}
                    </div>
                  </div>
                )}

                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Table 5. Live 3-Stage Validation Audit & Calibration Benchmark Ledger
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Validation Stage</th>
                          <th className="px-3 py-2 text-right font-medium">Checks</th>
                          <th className="px-3 py-2 text-right font-medium">Passed</th>
                          <th className="px-3 py-2 text-right font-medium">
                            Pass Rate
                          </th>
                          <th className="px-3 py-2 text-right font-medium">Errors</th>
                          <th className="px-3 py-2 text-right font-medium">Warnings</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.scenario_analysis.validation_stages.map((st) => (
                          <tr key={st.stage}>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                              {st.stage}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {st.checks}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {st.passed}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                              {st.pass_rate}%
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {st.errors}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {st.warnings}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {data.scenario_analysis.calibration_reports.length > 0 && (
                    <div className="overflow-x-auto rounded border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Calibration Report</th>
                            <th className="px-3 py-2 font-medium">Model</th>
                            <th className="px-3 py-2 font-medium">Mode</th>
                            <th className="px-3 py-2 text-right font-medium">Total</th>
                            <th className="px-3 py-2 text-right font-medium">
                              First-Pass
                            </th>
                            <th className="px-3 py-2 text-right font-medium">
                              Mean Latency
                            </th>
                            <th className="px-3 py-2 text-right font-medium">
                              LLM Calls
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.scenario_analysis.calibration_reports.map((rep) => {
                            const rate = rep.summary?.rates?.first_pass_valid;
                            const meanLat = rep.summary?.latency_seconds?.all?.mean;
                            return (
                              <tr key={rep.filename}>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-900">
                                  {rep.filename}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-indigo-700">
                                  {rep.model}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                                  {rep.mock ? "mock" : "real-ollama"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {rep.summary?.total ?? "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {typeof rate === "number"
                                    ? `${Math.round(rate * 100)}%`
                                    : "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {typeof meanLat === "number"
                                    ? `${meanLat.toFixed(1)}s`
                                    : "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {rep.summary?.llm_attempts_total ?? 0}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Table Commentary (Table 5):{" "}
                    </span>
                    {explanations.calibrationTable}
                  </div>
                </div>
              </section>
            )}

            {/* 08. Phased Exemplar Scenario Briefings */}
            {config.includeRecentScenarios && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    08. STRUCTURED SCENARIO BRIEFINGS
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    Curated Trajectory Briefings ({phasedBriefings.length} Exemplars: Foundations → Scaling → Pivot → Emergence → Equilibrium)
                  </h2>
                </div>

                {phasedBriefings.length === 0 ? (
                  <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    No scenarios match the selected method filter. Run an experiment or switch to All.
                  </div>
                ) : (
                  <div className="space-y-6">
                    {phasedBriefings.map((briefing, idx) => {
                      const sc = briefing.scenario;
                      return (
                        <div
                          key={sc.id}
                          className="print-break-inside-avoid rounded-lg border border-slate-200 bg-white p-5"
                        >
                          <div className="border-b border-slate-100 pb-3">
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                              <span className="font-semibold text-indigo-700">
                                Briefing 0{idx + 1} · {sc.exemplar_role}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700">{sc.generation_method}</span>
                              <span aria-hidden="true">·</span>
                              <span>exp={sc.experiment_name}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                horizon={sc.assembled_data.scenario.target_horizon_years}y
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  sc.status === "validated"
                                    ? "font-semibold text-emerald-700"
                                    : "font-semibold text-rose-700"
                                }
                              >
                                {sc.status}
                              </span>
                            </div>
                            <h3 className="mt-1 font-editorial text-lg font-semibold text-slate-900">
                              {sc.assembled_data.scenario.title}
                            </h3>
                            <p className="mt-1 text-xs text-slate-500">
                              Selection rationale: {sc.exemplar_rationale}
                            </p>
                            <div className="mt-2 font-mono text-[11px] text-indigo-700">
                              Regimes: {sc.assembled_data.scenario.regime_tags.join(" · ")}
                            </div>
                          </div>

                          {/* Phased Template: Foundations -> Scaling -> Pivot -> Emergence -> Equilibrium */}
                          <div className="mt-4 divide-y divide-slate-100 rounded border border-slate-200 bg-slate-50">
                            {briefing.phases.map((ph, pIdx) => (
                              <div
                                key={ph.phase}
                                className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-12"
                              >
                                <div className="sm:col-span-3">
                                  <div className="font-mono text-[11px] font-semibold text-indigo-700">
                                    0{pIdx + 1}. {ph.phase}
                                  </div>
                                  <div className="mt-0.5 font-mono text-[10px] leading-snug text-slate-500 tabular-nums">
                                    {ph.anchors}
                                  </div>
                                </div>
                                <div className="text-xs leading-relaxed text-slate-700 sm:col-span-9">
                                  {ph.narrative}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-4 grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
                            {briefing.implicationsSummary.map((imp) => (
                              <div
                                key={imp.label}
                                className="rounded border border-slate-200 bg-white p-3"
                              >
                                <div className="font-semibold text-slate-900">
                                  {imp.label} Implications
                                </div>
                                <p className="mt-1 leading-relaxed text-slate-600">
                                  {imp.text}
                                </p>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                            <div>
                              <span className="font-semibold text-slate-900">
                                Wildcards:{" "}
                              </span>
                              {briefing.wildcards.join(" / ")}
                            </div>
                            {sc.linked_signals.length > 0 && (
                              <div className="font-mono text-[11px] text-slate-600">
                                <span className="font-sans font-semibold text-slate-900">
                                  Provenance ({sc.linked_signals.length}):{" "}
                                </span>
                                {sc.linked_signals
                                  .map(
                                    (ls) =>
                                      `${ls.title} (${ls.classification}, rel=${ls.relevance_score.toFixed(2)})`
                                  )
                                  .join(" · ")}
                              </div>
                            )}
                          </div>

                          {config.includeScenarioParameters && (
                            <div className="mt-3 border-t border-slate-100 pt-3">
                              <div className="mb-1.5 text-xs font-semibold text-slate-900">
                                Key Ontology Parameter Snapshot
                              </div>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-slate-600 sm:grid-cols-3">
                                <span>
                                  compute:{" "}
                                  <strong className="text-slate-900">
                                    {
                                      sc.structured_data.technological_development
                                        .compute_scaling
                                    }
                                  </strong>
                                </span>
                                <span>
                                  paradigm:{" "}
                                  <strong className="text-slate-900">
                                    {sc.structured_data.ai_architecture.paradigm}
                                  </strong>
                                </span>
                                <span>
                                  autonomy:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {sc.structured_data.ai_architecture.agentic_autonomy}
                                  </strong>
                                </span>
                                <span>
                                  human agency:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {
                                      sc.structured_data.human_ai_relationship
                                        .human_agency_preservation
                                    }
                                  </strong>
                                </span>
                                <span>
                                  productivity:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {
                                      sc.structured_data.economic_transformation
                                        .productivity_multiplier
                                    }
                                    x
                                  </strong>
                                </span>
                                <span>
                                  regulatory:{" "}
                                  <strong className="text-slate-900">
                                    {
                                      sc.structured_data.governance_regime
                                        .regulatory_model
                                    }
                                  </strong>
                                </span>
                                <span>
                                  alignment:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {
                                      sc.structured_data.alignment_and_control
                                        .alignment_maturity
                                    }
                                  </strong>
                                </span>
                                <span>
                                  deception:{" "}
                                  <strong className="text-slate-900 tabular-nums">
                                    {
                                      sc.structured_data.alignment_and_control
                                        .deception_risk
                                    }
                                  </strong>
                                </span>
                                <span>
                                  polarity:{" "}
                                  <strong className="text-slate-900">
                                    {
                                      sc.structured_data.geopolitical_competition
                                        .polarity
                                    }
                                  </strong>
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 09. Limitations & Interpretation Guide */}
            {config.includeLimitationsGuide && (
              <section className="print-break-inside-avoid space-y-4 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-indigo-600">
                    09. LIMITATIONS & INTERPRETATION GUIDE
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    Methodological Scope, Sample Asymmetry & Reading Guardrails
                  </h2>
                </div>

                <p className="font-mono text-[11px] text-slate-600">
                  {limitationsGuide.scopeNote}
                </p>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {limitationsGuide.items.map((item) => (
                    <div
                      key={item.category}
                      className="rounded border border-slate-200 bg-slate-50 p-4 text-xs"
                    >
                      <div className="font-semibold text-slate-900">
                        {item.category}
                      </div>
                      <p className="mt-1.5 leading-relaxed text-slate-700">
                        {item.limitation}
                      </p>
                      <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600">
                        <span className="font-semibold text-indigo-700">
                          Interpretation rule:{" "}
                        </span>
                        {item.interpretationRule}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
