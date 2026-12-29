import { EpistemicLegend } from "./EpistemicLegend";
import { EpistemicClaimsCard } from "./pdf/EpistemicClaimsCard";
import { buildEpistemicClaimsLedger } from "../utils/epistemicReportClaims";
import {
  DiagnosticGateSummaryCard,
  isSampleSizeOnlyGate,
} from "./DiagnosticGateSummaryCard";
import { PDF_UNICODE_LIMITATION_NOTE } from "../utils/densityPreference";
import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version";
import { buildStandardReportMetadata } from "../utils/reproductionLevels";
import {
  extras,
  presetDescriptions,
  resolveReportPreset,
  titles,
  type ReportMode,
} from "../utils/reportPresets";
import {
  buildPeriodicBrief,
  isPeriodicBriefMode,
  toUtcDateKey,
} from "../utils/periodicBrief";
import { PeriodicBriefPreview } from "./pdf/PeriodicBriefPreview";
import {
  FICTIONAL_REPORT_NAMES_LABEL,
  FICTIONAL_REPORT_ROLE_ENTRIES,
  applyFictionalNamesToScenarios,
} from "../utils/reportFictionalNames";
import {flushArtifacts,readArtifact} from "../utils/artifacts";
import {readDiscoveryDigest} from "../services/discoveryStorage";
import {go,routeHref,useRoute} from "../utils/workflow";
import type {ResearchData} from "../utils/pdfSections/audience";
import {
  summarizeDvlSourcePanel,
  summarizeForesightScorecards,
  summarizeOntologyAndRepairs,
} from "../utils/reportFeatureSummaries";
import type { ForesightScorecard } from "../types";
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
import type { CustomPhaseSpaceConfig, SignalItem } from "../types";
import {
  DEFAULT_CUSTOM_PHASE_SPACE_CONFIG,
  describeCustomPhaseSpace,
} from "../utils/phaseSpaceCatalog";
import {
  buildCrossMethodInsight,
  buildLimitationsGuide,
  buildObservatoryHealth,
  buildPhasedScenarioBriefings,
  buildReportExplanations,
  computeTrajectoryUncertaintySummary,
  formatOptimizerFormula,
  selectExemplarScenarios,
  summarizeScenarioGeneratorModels,
  type ReportConfig,
  type ReportDataPayload,
} from "../utils/reportAnalytics";
import { BriefingsAndLimitationsSection } from "./pdf/BriefingsAndLimitationsSection";
import { generateSelectedScenariosPdf } from "../utils/generateScenarioCollectionPdf";
import { TrajectoryUncertaintySection } from "./pdf/TrajectoryUncertaintySection";

export function PdfReportTab({
  discoveryScope,experiments,feeds,scenarios,signals,foresightScorecards,
  initialData,
  loadError,
  customPhaseSpace,
  onCustomPhaseSpaceChange,
  onRefreshWorkspace,
}: {
  discoveryScope?:string;
  experiments?:ResearchData["experiments"];
  feeds?:ResearchData["feeds"];scenarios?:ResearchData["scenarios"];
  signals?:SignalItem[];
  foresightScorecards?:ForesightScorecard[];
  initialData?: ReportDataPayload | null;
  loadError?: string | null;
  customPhaseSpace?: CustomPhaseSpaceConfig;
  onCustomPhaseSpaceChange?: (next: CustomPhaseSpaceConfig) => void;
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
  const [selSearch, setSelSearch] = useState("");
  const [selMethod, setSelMethod] = useState("all");
  const [selStatus, setSelStatus] = useState("all");
  const [selExperiment, setSelExperiment] = useState("all");
  const [selOntology, setSelOntology] = useState<"all" | "1.0" | "2.0">("all");
  const [selectedScenarioIds, setSelectedScenarioIds] = useState<string[]>([]);
  const [localCustomPhaseSpace, setLocalCustomPhaseSpace] =
    useState<CustomPhaseSpaceConfig>(DEFAULT_CUSTOM_PHASE_SPACE_CONFIG);

  const activeCustomPhaseSpace = customPhaseSpace ?? localCustomPhaseSpace;
  const updateCustomPhaseSpace = (next: CustomPhaseSpaceConfig) => {
    if (onCustomPhaseSpaceChange) {
      onCustomPhaseSpaceChange(next);
    } else {
      setLocalCustomPhaseSpace(next);
    }
  };

  const [config, setConfig] = useState<ReportConfig>({
    ...resolveReportPreset("deep_dive"),
    title: "OASIOS Observatory Trajectory & Signal Intelligence Report",
    subtitle:
      "Full-Corpus Statistical Synthesis, Multi-Method Visualizations & Curated Exemplar Dossier",
    author: "OASIOS team",
    methodFilter: "all",
    exemplarCount: 6,
  });
  const {query}=useRoute();
  const mode=query.get("mode")??"deep_dive";
  useEffect(()=>{
   if(mode && Object.hasOwn(titles,mode)){
    const key=mode as ReportMode;
    setConfig(prev=>prev.reportMode===key?prev:{...prev,...resolveReportPreset(key),useFictionalReportNames:prev.useFictionalReportNames??false,title:"OASIOS | "+titles[key],subtitle:key==="deep_dive"?"Full analytical archive":key==="weekly_brief"?"7-day operational intelligence brief":key==="monthly_brief"?"30-day strategic synthesis brief":"Research and decision support"});
   }
  },[mode]);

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

  const selectableScenarios = useMemo(() => {
    const source = scenarios ?? data?.scenarios ?? [];
    const q = selSearch.trim().toLowerCase();
    return source.filter((sc) => {
      if (selMethod !== "all" && sc.generation_method !== selMethod) return false;
      if (selStatus !== "all" && sc.status !== selStatus) return false;
      if (selExperiment !== "all" && sc.experiment_id !== selExperiment) return false;
      if (selOntology !== "all") {
        const raw = sc as unknown as Record<string, unknown>;
        const hasV2 = Boolean(
          raw.emergence_ontology_v2 ??
            (sc.assembled_data as unknown as Record<string, unknown> | undefined)
              ?.emergence_ontology_v2,
        );
        if (selOntology === "2.0" && !hasV2) return false;
        if (selOntology === "1.0" && hasV2) return false;
      }
      if (q) {
        const title = (sc.assembled_data?.scenario?.title ?? sc.title ?? "").toLowerCase();
        const summary = (sc.assembled_data?.scenario?.executive_summary ?? sc.summary ?? "").toLowerCase();
        const model = (sc.model_name ?? "").toLowerCase();
        if (!title.includes(q) && !summary.includes(q) && !model.includes(q) && !sc.id.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [scenarios, data?.scenarios, selSearch, selMethod, selStatus, selExperiment, selOntology]);

  const selectedScenarioList = useMemo(() => {
    const source = scenarios ?? data?.scenarios ?? [];
    const idSet = new Set(selectedScenarioIds);
    return source.filter((sc) => idSet.has(sc.id));
  }, [scenarios, data?.scenarios, selectedScenarioIds]);

  const handleDownloadSelectedPdf = useCallback(() => {
    if (selectedScenarioList.length === 0) return;
    const prepared = applyFictionalNamesToScenarios(
      selectedScenarioList,
      Boolean(config.useFictionalReportNames),
    );
    const res = generateSelectedScenariosPdf(prepared, {
      scopeLabel: `Selected ${prepared.length} scenario(s)`,
      fictionalNamesNotice: config.useFictionalReportNames
        ? FICTIONAL_REPORT_NAMES_LABEL
        : null,
    });
    setLastExport({ filename: res.filename, pageCount: res.pageCount });
  }, [selectedScenarioList, config.useFictionalReportNames]);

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

  const reportExemplarScenarios = useMemo(() => {
    return applyFictionalNamesToScenarios(
      exemplarScenarios,
      Boolean(config.useFictionalReportNames)
    );
  }, [exemplarScenarios, config.useFictionalReportNames]);

  const phasedBriefings = useMemo(() => {
    return buildPhasedScenarioBriefings(reportExemplarScenarios);
  }, [reportExemplarScenarios]);

  const limitationsGuide = useMemo(() => {
    if (!data) return null;
    return buildLimitationsGuide(data);
  }, [data]);

  const genModelSummary = useMemo(() => {
    if (!data) return null;
    return summarizeScenarioGeneratorModels(data, filteredScenarios);
  }, [data, filteredScenarios]);

  const trajectoryUncertaintySummary = useMemo(() => {
    if (!data) return null;
    return computeTrajectoryUncertaintySummary(
      filteredScenarios,
      data.trajectory_uncertainty_summary
    );
  }, [data, filteredScenarios]);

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
      multi_asi: row.multi_asi ?? { min: 0, mean: 0, median: 0, std_dev: 0, max: 0 },
    }));
  }, [data]);

  const customPhaseSummary = useMemo(
    () => describeCustomPhaseSpace(activeCustomPhaseSpace, filteredPhasePoints),
    [activeCustomPhaseSpace, filteredPhasePoints]
  );

  const [hasDiscoveryDigest, setHasDiscoveryDigest] = useState(false);

  useEffect(() => {
    let active = true;
    if (!discoveryScope || !isPeriodicBriefMode(config.reportMode)) {
      setHasDiscoveryDigest(false);
      return;
    }
    void readDiscoveryDigest(discoveryScope)
      .then((digest) => {
        if (active) setHasDiscoveryDigest(Boolean(digest));
      })
      .catch(() => {
        if (active) setHasDiscoveryDigest(false);
      });
    return () => {
      active = false;
    };
  }, [discoveryScope, config.reportMode]);

  const periodicBrief = useMemo(() => {
    if (!data || !isPeriodicBriefMode(config.reportMode)) return null;
    return buildPeriodicBrief({
      mode: config.reportMode,
      endDate: config.periodEndDate,
      data,
      signals,
      experiments,
      scenarios: applyFictionalNamesToScenarios(
        scenarios ?? data.scenarios,
        Boolean(config.useFictionalReportNames)
      ),
      feeds,
      hasDiscoverySnapshot: hasDiscoveryDigest,
    });
  }, [
    data,
    config.reportMode,
    config.periodEndDate,
    config.useFictionalReportNames,
    signals,
    experiments,
    scenarios,
    feeds,
    hasDiscoveryDigest,
  ]);

  async function handleDownloadPdf() {
    if (!data || !explanations) return;
    setGeneratingPdf(true);
    try {
      let logoDataUrl: string | null = null;
      try {
        const res = await fetch("/assets/aistudio/oasios-logo-720_79a70a2b.png");
        if (res.ok) {
          const blob = await res.blob();
          logoDataUrl = await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () =>
              resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
          });
        }
      } catch {
        logoDataUrl = null;
      }
      await flushArtifacts();
      const canonical=config.includeControlledStressTests?await fetch("/api/reports/canonical-presets/latest").then(r=>r.ok?r.json():undefined).catch(()=>undefined):undefined;
      const discoveryDigest=discoveryScope?((await readDiscoveryDigest<NonNullable<ResearchData["discovery"]>>(discoveryScope))??undefined):undefined;
      const briefForPdf=isPeriodicBriefMode(config.reportMode)?buildPeriodicBrief({mode:config.reportMode,endDate:config.periodEndDate,data,signals,experiments,scenarios:applyFictionalNamesToScenarios(scenarios??data.scenarios,Boolean(config.useFictionalReportNames)),feeds,hasDiscoverySnapshot:Boolean(discoveryDigest)}):undefined;
      const research:ResearchData={discovery:discoveryDigest,canonical,experiments,feeds,signals,foresightScorecards,brief:briefForPdf,scenarios,ladder:readArtifact("ladder"),signalImpact:readArtifact("signalImpact"),paired:readArtifact("paired"),composition:readArtifact("topology"),controlled:readArtifact("controlled"),interpolation:readArtifact("interpolation"),simulation:readArtifact("simulation")};
      const sweep=research.simulation?.data.report_summary;
      const simulation_lab_summary=sweep&&(!data.simulation_lab_summary||sweep.saved_at>data.simulation_lab_summary.saved_at)?sweep:data.simulation_lab_summary;
      const { generateOasiosPdfReport } = await import("../utils/generateOasiosPdf");
      const result = generateOasiosPdfReport({
        research,
        data:{...data,simulation_lab_summary},
        config: { ...config, customPhaseSpace: activeCustomPhaseSpace },
        filteredScenarios,
        exemplarScenarios: reportExemplarScenarios,
        explanations,
        logoDataUrl,
      });
      setLastExport(result);
    } catch(err){
      setError(err instanceof Error?err.message:"PDF export failed.");
    } finally {
      setGeneratingPdf(false);
    }
  }

  function handleExportJson() {
    if (!data || !explanations) return;
    const bundle = {
      oasios_metadata: buildStandardReportMetadata(),
      report_config: { ...config, customPhaseSpace: activeCustomPhaseSpace },
      fictional_names_disclosure: config.useFictionalReportNames
        ? FICTIONAL_REPORT_NAMES_LABEL
        : null,
      custom_phase_space: activeCustomPhaseSpace.includeInReport
        ? {
            config: activeCustomPhaseSpace,
            headline: customPhaseSummary.headline,
            caption: customPhaseSummary.caption,
            points_in_scope: filteredPhasePoints.length,
          }
        : null,
      generated_at: data.generated_at,
      provenance: data.provenance,
      diagnostic_gate: data.diagnostic_gate,
      explanations,
      cross_method_insight: crossMethod,
      observatory_health: observatoryHealth,
      empirical_layer: data.empirical_layer,
      quantitative_observations: data.quantitative_observations,
      external_validity: data.external_validity,
      trajectory_uncertainty_summary: trajectoryUncertaintySummary,
      simulation_lab_summary: data.simulation_lab_summary ?? null,
      time_series_dynamics: data.time_series_dynamics ?? null,
      periodic_brief: periodicBrief ?? null,
      summary: data.summary,
      signal_analysis: {
        summary: data.signal_analysis.summary,
        classifications: data.signal_analysis.classifications,
        source_breakdown: data.signal_analysis.source_breakdown,
        source_governance: data.signal_analysis.source_governance,
        classifier_benchmark: data.signal_analysis.classifier_benchmark,
        timeline: data.signal_analysis.timeline,
        trends: data.signal_analysis.trends,
        trend_validation: data.signal_analysis.trend_validation,
        exemplar_signals: data.signal_analysis.exemplar_signals,
      },
      scenario_analysis: {
        speculative_count: data.scenario_analysis.speculative_count,
        evidence_count: data.scenario_analysis.evidence_count,
        genetic_count: data.scenario_analysis.genetic_count,
        multi_asi_count: data.scenario_analysis.multi_asi_count ?? 0,
        cohort_tiers: data.scenario_analysis.cohort_tiers,
        method_summary: data.scenario_analysis.method_summary,
        parameter_comparison: data.scenario_analysis.parameter_comparison,
        correlation_matrix: data.scenario_analysis.correlation_matrix,
        correlation_matrices: data.scenario_analysis.correlation_matrices,
        emergence_modes: data.scenario_analysis.emergence_modes,
        takeoff_speeds: data.scenario_analysis.takeoff_speeds,
        regime_tags: data.scenario_analysis.regime_tags,
        provenance_impact: data.scenario_analysis.provenance_impact,
        provenance_concentration: data.scenario_analysis.provenance_concentration,
        validation_stages: data.scenario_analysis.validation_stages,
        validation_disclosure: data.scenario_analysis.validation_disclosure,
        calibration_reports: data.scenario_analysis.calibration_reports,
        calibration_summary: data.scenario_analysis.calibration_summary,
        optimizer_specs: data.scenario_analysis.optimizer_specs,
        observed_bounds: data.scenario_analysis.observed_bounds,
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
        <div>Unable to build report data: {error ?? loadError ?? "Unknown error"}</div>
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
  const nonMockCalibrations = data.scenario_analysis.calibration_reports.filter(
    (r) => !r.mock
  );
  const visibleCalibrations =
    nonMockCalibrations.length > 0
      ? nonMockCalibrations
      : data.scenario_analysis.calibration_reports;
  const maxProvLinks = Math.max(
    1,
    ...data.scenario_analysis.provenance_impact.map((p) => p.links_count)
  );
  const specMethod = data.scenario_analysis.method_summary.speculative;
  const evMethod = data.scenario_analysis.method_summary.evidence_based;
  const genMethod = data.scenario_analysis.method_summary.genetic;
  const multiAsiMethod = data.scenario_analysis.method_summary.multi_asi;
  const controlledRef = data.scenario_analysis.controlled_reference;
  const multiAsiCount = data.scenario_analysis.multi_asi_count ?? 0;
  const wellFormedCount =
    data.summary.well_formed_scenarios ?? data.summary.validated_scenarios;
  const wellFormedRate =
    data.summary.well_formed_rate ?? data.summary.validation_pass_rate;
  const rawFirstPassCount =
    data.summary.raw_first_pass_scenarios ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_scenarios ??
    wellFormedCount;
  const rawFirstPassRate =
    data.summary.raw_first_pass_rate ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_rate_pct ??
    (data.summary.scenarios > 0
      ? Math.round((rawFirstPassCount / data.summary.scenarios) * 1000) / 10
      : 0);
  const metadataRepairs =
    data.summary.metadata_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.metadata_repairs_applied ??
    0;
  const substantiveRepairs =
    data.summary.substantive_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.substantive_repairs_applied ??
    0;
  const rejectionRate =
    data.summary.rejection_rate ??
    (data.summary.scenarios > 0
      ? Math.round((data.summary.rejected_scenarios / data.summary.scenarios) * 1000) / 10
      : 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Configuration & Export Studio */}
      <aside className="no-print space-y-4 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-teal-700" />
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
              <span className="mb-1.5 block text-xs font-medium text-slate-700">
                Report Hierarchy Mode
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1">
                {(Object.keys(titles) as ReportMode[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      go("pdf-reports","mode="+mode)
                    }
                    className={`rounded px-2 py-1.5 text-xs font-medium transition whitespace-normal ${
                      config.reportMode === mode
                        ? "bg-white text-teal-800 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {titles[mode]}
                  </button>
                ))}
              </div>
              <fieldset className="mt-4 space-y-2 text-xs"><legend className="mb-1 font-semibold">Independent analytical sections</legend>
              {(Object.keys(extras) as (keyof typeof extras)[]).map(k=><label key={k} className="flex items-center gap-2"><input type="checkbox" checked={!!config[k]} onChange={e=>setConfig(prev=>({...prev,[k]:e.target.checked}))}/>{extras[k]}</label>)}
              <p className="text-slate-500">Optional sections can extend the target page count. Research results use the latest saved run in this browser workspace.</p></fieldset>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                {presetDescriptions[config.reportMode]}
              </p>
              {isPeriodicBriefMode(config.reportMode) && (
                <div className="mt-3 rounded-md border border-teal-200 bg-teal-50/50 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="brief-end-date"
                      className="font-semibold text-teal-950"
                    >
                      Period End Date (UTC)
                    </label>
                    <span className="font-mono text-[10px] text-teal-800">
                      {config.reportMode === "weekly_brief" ? "7-day window" : "30-day window"}
                    </span>
                  </div>
                  <input
                    id="brief-end-date"
                    type="date"
                    value={
                      config.periodEndDate ||
                      toUtcDateKey(data.generated_at) ||
                      new Date().toISOString().slice(0, 10)
                    }
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        periodEndDate: e.target.value || undefined,
                      }))
                    }
                    className="w-full rounded border border-teal-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          periodEndDate: new Date().toISOString().slice(0, 10),
                        }))
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Today
                    </button>
                    {periodicBrief?.latestActivityDate && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            periodEndDate: periodicBrief.latestActivityDate!,
                          }))
                        }
                        className="rounded border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-50"
                      >
                        Latest activity ({periodicBrief.latestActivityDate})
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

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
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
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
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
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
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700">
                Scenario Scope Filter
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1 sm:grid-cols-5">
                {(
                  [
                    ["all", "All"],
                    ["speculative", "Spec."],
                    ["evidence_based", "Evid."],
                    ["genetic", "Genetic"],
                    ["multi_asi", "Multi-ASI"],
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
            {config.reportMode==="deep_dive"&&<> <div className="text-xs font-medium text-slate-700">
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
                [
                  "includeTrajectoryAndUncertainty",
                  "07B. Temporal Trajectories & Epistemic Uncertainty",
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
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{label}</span>
              </label>
            ))}

            </>}<label className="flex cursor-pointer items-start gap-2 rounded border border-teal-100 bg-teal-50/50 px-2 py-1.5 text-xs text-slate-800">
              <input
                type="checkbox"
                checked={activeCustomPhaseSpace.includeInReport}
                onChange={(e) =>
                  updateCustomPhaseSpace({
                    ...activeCustomPhaseSpace,
                    includeInReport: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-teal-300 text-teal-700 focus:ring-teal-600"
              />
              <span>
                <span className="font-medium text-teal-950">
                  Custom Phase Space Graph
                </span>
                <span className="block font-mono text-[10px] text-teal-800">
                  {customPhaseSummary.headline}
                </span>
              </span>
            </label>

            <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(config.useFictionalReportNames)}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      useFictionalReportNames: e.target.checked,
                    }))
                  }
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Use fictional organization names (report only)
                  </span>
                  <span className="block text-[11px] leading-snug text-slate-600">
                    Maps descriptive roles to fixed fictional names in report output only. Stored text, validation, and comparisons stay unchanged.
                  </span>
                </span>
              </label>
              {config.useFictionalReportNames && (
                <div className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                  Label added: {FICTIONAL_REPORT_NAMES_LABEL}
                </div>
              )}
              <details className="mt-1.5 text-[11px] text-slate-600">
                <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900">
                  View role-to-name formula ({FICTIONAL_REPORT_ROLE_ENTRIES.length})
                </summary>
                <p className="mt-1 text-[10px] leading-snug text-slate-500">
                  Name = abbreviation + (scenario start year - 12) + organization type. Uses trajectory start year when present, otherwise creation year.
                </p>
                <dl className="mt-1.5 max-h-40 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 font-mono text-[10px]">
                  {FICTIONAL_REPORT_ROLE_ENTRIES.map(({ role, formula }) => (
                    <div key={role} className="flex justify-between gap-2">
                      <dt className="text-slate-500">{role}</dt>
                      <dd className="text-right text-slate-900">{formula}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>
          </div>

          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={generatingPdf}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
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
            <p className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs leading-snug text-slate-600">
              {PDF_UNICODE_LIMITATION_NOTE}
            </p>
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
              <dd className="text-teal-800">{data.signal_analysis.exemplar_signals.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Scenarios in Scope (Stats)</dt>
              <dd className="text-slate-900">{filteredScenarios.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Scenario Exemplars Featured</dt>
              <dd className="text-teal-800">{exemplarScenarios.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Calibration Runs</dt>
              <dd className="text-slate-900">
                {data.scenario_analysis.calibration_reports.length}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Revision / Engine</dt>
              <dd className="text-slate-900">
                v{APP_REVISION} · engine {ENGINE_COMPAT_VERSION}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Visualizations & Tables</dt>
              <dd className="text-slate-900">10 Charts · 7 Tables</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Ontology (v1 / v2)</dt>
              <dd className="text-slate-900">
                {(() => {
                  const s = summarizeOntologyAndRepairs(
                    filteredScenarios as unknown as Array<Record<string, unknown>>,
                  );
                  return `${s.v1Count} / ${s.v2Count} (${s.entityNameRepairedCount} rep.)`;
                })()}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">DVL Source Panel</dt>
              <dd className="text-slate-900">
                {(() => {
                  const p = summarizeDvlSourcePanel(feeds ?? []);
                  return `${p.primaryCount} primary · ${p.digestCount} agg`;
                })()}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Foresight Scorecards</dt>
              <dd className="text-slate-900">
                {(() => {
                  const fc = summarizeForesightScorecards(foresightScorecards ?? []);
                  return fc.total > 0
                    ? `${fc.total} (${fc.needsReAdjudication} re-adj.)`
                    : "0";
                })()}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Scenario Generator / LLM</dt>
              <dd className="font-mono text-[11px] text-slate-900">
                {genModelSummary?.shortLabel ?? "oasios-deterministic-template-v2"}
              </dd>
            </div>
          </dl>
          <div className="mt-3 border-t border-slate-100 pt-2.5">
            <a
              href={routeHref("ontology-lab")}
              className="text-[11px] font-medium text-teal-800 hover:underline"
            >
              Need the frozen 0.9.0 + v2 Ontology PDF? Open Ontology Lab →
            </a>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900">Selected Scenarios PDF</div>
            <span className="font-mono text-[10.5px] tabular-nums text-teal-800">
              {selectedScenarioList.length} sel · {selectableScenarios.length} shown
            </span>
          </div>
          <div className="mt-2.5 space-y-2">
            <input
              type="search"
              value={selSearch}
              onChange={(e) => setSelSearch(e.target.value)}
              placeholder="Filter title, model, or ID..."
              aria-label="Filter scenarios for PDF selection"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-[11px] text-slate-800 focus:border-teal-600 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={selMethod}
                onChange={(e) => setSelMethod(e.target.value)}
                aria-label="Filter selection by method"
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700"
              >
                <option value="all">All methods</option>
                <option value="speculative">Speculative</option>
                <option value="evidence_based">Evidence-Based</option>
                <option value="genetic">Genetic</option>
                <option value="multi_asi">Multi-ASI</option>
                <option value="controlled">Controlled</option>
              </select>
              <select
                value={selStatus}
                onChange={(e) => setSelStatus(e.target.value)}
                aria-label="Filter selection by status"
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700"
              >
                <option value="all">All statuses</option>
                <option value="validated">Checks passed</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={selExperiment}
                onChange={(e) => setSelExperiment(e.target.value)}
                aria-label="Filter selection by batch"
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700"
              >
                <option value="all">All batches</option>
                {(experiments ?? []).map((exp) => (
                  <option key={exp.id} value={exp.id}>
                    {exp.name || exp.id}
                  </option>
                ))}
              </select>
              <select
                value={selOntology}
                onChange={(e) => setSelOntology(e.target.value as "all" | "1.0" | "2.0")}
                aria-label="Filter selection by ontology version"
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700"
              >
                <option value="all">All ontologies</option>
                <option value="1.0">Ontology v1.0</option>
                <option value="2.0">Ontology v2.0</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  const next = new Set(selectedScenarioIds);
                  for (const sc of selectableScenarios) next.add(sc.id);
                  setSelectedScenarioIds([...next]);
                }}
                className="font-medium text-teal-800 hover:underline"
              >
                Select all shown
              </button>
              <button
                type="button"
                onClick={() => setSelectedScenarioIds([])}
                className="font-medium text-slate-600 hover:underline"
              >
                Clear
              </button>
            </div>
            <div className="max-h-52 space-y-1 overflow-y-auto rounded border border-slate-200 bg-slate-50/50 p-1.5">
              {selectableScenarios.length === 0 ? (
                <p className="p-2 text-center text-[11px] text-slate-500">
                  No scenarios match these filters.
                </p>
              ) : (
                selectableScenarios.map((sc) => {
                  const checked = selectedScenarioIds.includes(sc.id);
                  const label = sc.assembled_data?.scenario?.title ?? sc.title ?? sc.id;
                  return (
                    <label
                      key={sc.id}
                      className={`flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-[11px] transition ${
                        checked ? "bg-teal-50 text-teal-950" : "hover:bg-white text-slate-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedScenarioIds((prev) =>
                            e.target.checked
                              ? [...prev, sc.id]
                              : prev.filter((id) => id !== sc.id),
                          );
                        }}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{label}</span>
                        <span className="font-mono text-[9.5px] text-slate-500">
                          {sc.generation_method} · {sc.status} · {sc.assembled_data?.scenario?.target_horizon_years ?? "?"}y
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <button
              type="button"
              disabled={selectedScenarioList.length === 0}
              onClick={handleDownloadSelectedPdf}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 transition hover:bg-teal-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Download Selected PDF ({selectedScenarioList.length})
            </button>
          </div>
        </div>
      </aside>

      {/* Right Editorial Report Preview */}
      <article className="print-only-full space-y-6 lg:col-span-8">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {/* Masthead */}
          <div className="border-b border-slate-200 bg-slate-900 px-6 py-7 text-white sm:px-8">
            <div className="flex items-start justify-between gap-5">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[11px] font-medium tracking-widest text-teal-300">
                  {config.reportMode === "executive_brief"
                    ? "OASIOS OBSERVATORY · EXECUTIVE BRIEF (1–2 PAGE SYNTHESIS)"
                    : "OASIOS OBSERVATORY · "+titles[config.reportMode].toUpperCase()}
                </div>
                <h1 className="mt-2 font-editorial text-2xl font-semibold leading-tight text-white text-balance sm:text-3xl">
                  {config.title || "OASIOS Observatory Analytical Report"}
                </h1>
                <p className="mt-2 text-sm text-slate-300">{config.subtitle}</p>
              </div>
              <img
                src="/assets/aistudio/oasios-logo-720_79a70a2b.png"
                alt="OASIOS Observatory logo"
                className="h-20 w-20 shrink-0 rounded-lg border border-slate-700/80 bg-black object-contain p-1 sm:h-24 sm:w-24"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3 font-mono text-[11px] text-slate-300">
              <span>Author: {config.author}</span>
              <span aria-hidden="true">·</span>
              <span>
                License:{" "}
                {data.provenance?.attribution.license === "MIT"
                  ? "MIT License"
                  : data.provenance?.attribution.license ?? "MIT License"}
              </span>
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
              <span aria-hidden="true">·</span>
              <span>
                Generator / LLM:{" "}
                {genModelSummary?.shortLabel ?? "oasios-deterministic-template-v2"}
              </span>
              {data.provenance?.git_dirty && (
                <>
                  <span aria-hidden="true" className="print:hidden">·</span>
                  <span
                    className="print:hidden rounded border border-amber-400/60 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-amber-200"
                    title={
                      data.provenance.git_warning ||
                      "Uncommitted or untracked changes present relative to HEAD."
                    }
                  >
                    Uncommitted changes
                    {data.provenance.git_commit
                      ? ` (${data.provenance.git_commit.slice(0, 7)})`
                      : ""}
                  </span>
                </>
              )}
            </div>
          </div>

          <section className="space-y-2 p-5 text-sm"><h3 className="font-semibold">{titles[config.reportMode]} · PDF contents</h3>
          {(Object.keys(extras) as (keyof typeof extras)[]).filter(k=>config[k]).map(k=><p key={k}>{extras[k]}</p>)}
          {config.includeControlledStressTests&&<p>Non-empirical counterfactuals, excluded from pooled stats.</p>}
          {config.includeCollisionDiagnostics&&<p>Publication gate · {data.diagnostic_gate?.publication_state??"Unavailable"} · {data.diagnostic_gate?.colliding_pairs_total??"Unknown"} pairs</p>}</section>
          <div className="px-5 pb-3"><EpistemicLegend /></div>
          {config.useFictionalReportNames && (
            <div className="mx-5 mb-3 rounded border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
              {FICTIONAL_REPORT_NAMES_LABEL}
            </div>
          )}
          {periodicBrief ? (
            <PeriodicBriefPreview
              brief={periodicBrief}
              onJumpToLatest={(date) =>
                setConfig((prev) => ({ ...prev, periodEndDate: date }))
              }
              onSwitchToMonthly={() => go("pdf-reports", "mode=monthly_brief")}
            />
          ) : config.reportMode !== "deep_dive" && config.reportMode !== "executive_brief" ? <div className="border-t p-5 text-sm">
          {config.reportMode==="signal_intelligence_digest"?<p>{data.signal_analysis.summary.total_signals} signals · {data.signal_analysis.summary.active_sources} active sources · {data.signal_analysis.trends.length} ontology trends</p>:config.reportMode==="validation_sensitivity_report"?<p>{data.summary.validated_scenarios} validated · {data.summary.rejected_scenarios} rejected · {data.summary.total_repairs_applied} repairs</p>:<p>Controlled Lab results and regression coverage are checked at export. Missing analyses are identified in the PDF.</p>}</div> : config.reportMode === "executive_brief" ? (
            <div className="space-y-6 p-6 sm:p-8">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  [
                    "Corpus & Effective n",
                    `${data.summary.scenarios} (n_eff=${(data.summary.n_eff_total ?? data.summary.scenarios).toFixed(1)})`,
                    `div=${((data.summary.n_eff_total ?? data.summary.scenarios) / Math.max(1, data.summary.scenarios)).toFixed(2)} · S=${data.scenario_analysis.speculative_count} E=${data.scenario_analysis.evidence_count} G=${data.scenario_analysis.genetic_count} M=${multiAsiCount}`,
                  ],
                  [
                    "Raw / Post-Repair",
                    `${rawFirstPassRate}% / ${wellFormedRate}%`,
                    `${data.summary.rejected_scenarios} fail · ${metadataRepairs}m/${substantiveRepairs}s rep`,
                  ],
                  [
                    "Empirical Panel",
                    `${data.empirical_layer?.summary_status ?? "insufficient_data"}`,
                    `${data.empirical_layer?.verified_observations_count ?? 0} verified${(data.empirical_layer?.illustrative_seed_count ?? 0) > 0 ? ` · ${data.empirical_layer?.illustrative_seed_count} seed` : ""} across ${data.empirical_layer?.indicators.length ?? 4} indicators`,
                  ],
                  [
                    "External Validity",
                    `${data.external_validity?.prospective_resolved_count ?? data.external_validity?.resolved_count ?? 0} prosp · ${data.external_validity?.retrospective_imported_resolved_count ?? data.external_validity?.backfill_resolved_count ?? 0} retro/imp`,
                    (data.external_validity?.prospective_resolved_count ?? data.external_validity?.resolved_count ?? 0) < 10
                      ? "No calibration claim can be made."
                      : data.external_validity?.mean_brier_score !== null &&
                        data.external_validity?.mean_brier_score !== undefined
                      ? `Brier=${data.external_validity.mean_brier_score.toFixed(4)}${data.external_validity.brier_skill_score !== null && data.external_validity.brier_skill_score !== undefined ? ` · BSS=${data.external_validity.brier_skill_score >= 0 ? "+" : ""}${data.external_validity.brier_skill_score.toFixed(3)}` : ""}`
                      : `${data.external_validity?.calibration_status ?? "insufficient_data"}`,
                  ],
                ].map(([label, val, sub]) => (
                  <div
                    key={label}
                    className="rounded border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <div className="text-[11px] font-medium text-slate-500">{label}</div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                      {val}
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-slate-500">
                      {sub}
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Executive Synthesis &amp; Generator Disclosure
                </div>
                <p className="mt-1.5 font-editorial text-sm leading-relaxed text-slate-700">
                  {explanations.executiveSynthesis}
                </p>
              </div>

              {data.scenario_analysis.cohort_tiers && (
                <div className="rounded border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Central Tendency vs. Optimizer Stress-Test Frontier
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      Separates neutral priors from fitness-optimized boundary extremes
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Cohort Tier</th>
                          <th className="px-3 py-2 text-right font-medium">n (n_eff · div)</th>
                          <th className="px-3 py-2 text-right font-medium">Horizon</th>
                          <th className="px-3 py-2 text-right font-medium">Align.</th>
                          <th className="px-3 py-2 text-right font-medium">Decep.</th>
                          <th className="px-3 py-2 text-right font-medium">Decis.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {[
                          data.scenario_analysis.cohort_tiers.central_tendency,
                          data.scenario_analysis.cohort_tiers.stress_test_frontier,
                        ].map((tier) => (
                          <tr key={tier.label}>
                            <td className="px-3 py-2 font-sans font-semibold text-slate-900">
                              {tier.label}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {tier.count} ({tier.n_eff.toFixed(1)} · div={tier.diversity_ratio.toFixed(2)})
                            </td>
                            <td className="px-3 py-2 text-right">{tier.avg_horizon.toFixed(1)}y</td>
                            <td className="px-3 py-2 text-right">{tier.avg_alignment_maturity.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">{tier.avg_deception_risk.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">{tier.avg_decisiveness.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {data.scenario_analysis.cohort_tiers.selection_disclosure}
                  </p>
                </div>
              )}

              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Priority Governance &amp; Methodological Actions (P1 / P2)
                </div>
                <div className="mt-2.5 divide-y divide-slate-200">
                  {observatoryHealth.actions.map((act) => (
                    <div
                      key={`${act.priority}-${act.area}`}
                      className="py-2 first:pt-0 last:pb-0 text-xs"
                    >
                      <div className="font-mono text-[11px] font-semibold text-slate-800">
                        <span
                          className={
                            act.priority === "P1"
                              ? "text-rose-700"
                              : act.priority === "P2"
                              ? "text-amber-700"
                              : "text-slate-600"
                          }
                        >
                          {act.priority}
                        </span>{" "}
                        · {act.area}
                      </div>
                      <div className="mt-0.5 font-medium text-slate-900">{act.action}</div>
                      <div className="mt-0.5 text-[11px] text-slate-600">{act.rationale}</div>
                    </div>
                  ))}
                </div>
              </div>

              <EpistemicClaimsCard
                ledger={buildEpistemicClaimsLedger({
                  data,
                  signals,
                  mode: "brief",
                })}
              />

              {activeCustomPhaseSpace.includeInReport && (
                <div className="print-break-inside-avoid space-y-2.5 rounded border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Custom Phase Space: {customPhaseSummary.headline} (n=
                      {filteredPhasePoints.length})
                    </div>
                    <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[10px] text-teal-800">
                      Custom Projection
                    </span>
                  </div>
                  <ScenarioPhaseSpaceScatter
                    points={filteredPhasePoints}
                    customConfig={activeCustomPhaseSpace}
                    interactive={false}
                  />
                  <p className="text-[11px] leading-relaxed text-slate-600">
                    {customPhaseSummary.caption}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-10 p-6 sm:p-8">
            <EpistemicClaimsCard
              ledger={buildEpistemicClaimsLedger({
                data,
                signals,
                mode: "dossier",
              })}
            />
            {/* 01. Executive Summary */}
            {config.includeExecutiveSummary && (
              <section className="print-break-inside-avoid space-y-5">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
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
                      `S=${data.scenario_analysis.speculative_count} · E=${data.scenario_analysis.evidence_count} · G=${data.scenario_analysis.genetic_count} · M=${multiAsiCount} (n_eff=${(data.summary.n_eff_total ?? data.summary.scenarios).toFixed(1)})`,
                    ],
                    [
                      "Raw / Post-Repair",
                      `${rawFirstPassCount} / ${wellFormedCount} of ${data.summary.scenarios}`,
                      `raw ${rawFirstPassRate}% · post ${wellFormedRate}% · ${rejectionRate}% fail`,
                    ],
                    [
                      "Weak Signal Corpus",
                      `${data.summary.signals}`,
                      `${data.summary.active_sources} feeds (${data.summary.independence_groups ?? "?"} groups) · ${data.summary.high_impact_signals} high`,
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
                  <div className="mt-1.5 space-y-2 font-editorial text-sm leading-relaxed text-slate-700">
                    {explanations.executiveSynthesis
                      .split(/\n{2,}/)
                      .filter(Boolean)
                      .map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                  </div>
                </div>

                {genModelSummary && (
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900">
                        Scenario Generator & LLM Provenance
                      </div>
                      <span className="font-mono text-[11px] text-slate-600">
                        {genModelSummary.llmCount > 0
                          ? `LLM-generated: ${genModelSummary.llmCount} | Deterministic fallback: ${genModelSummary.deterministicCount}`
                          : `Offline deterministic fallback (${genModelSummary.deterministicCount} scenarios · 0 external LLM calls)`}
                      </span>
                    </div>
                    <dl className="mt-2.5 grid grid-cols-1 gap-2.5 text-[11px] sm:grid-cols-3">
                      <div className="rounded border border-slate-100 bg-slate-50 p-2.5">
                        <dt className="font-medium text-slate-500">Observed Scenario Engine(s)</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {genModelSummary.observedBreakdown}
                        </dd>
                      </div>
                      <div className="rounded border border-slate-100 bg-slate-50 p-2.5">
                        <dt className="font-medium text-slate-500">Configured Local Ollama Target</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {genModelSummary.configuredTarget}
                        </dd>
                      </div>
                      <div className="rounded border border-slate-100 bg-slate-50 p-2.5">
                        <dt className="font-medium text-slate-500">Historical Calibration LLMs</dt>
                        <dd className="mt-0.5 font-mono text-slate-900">
                          {genModelSummary.calibrationModels}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* Highlighted Cross-Method & Optimizer Comparison Callout */}
                <div className="rounded border border-teal-200 bg-teal-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      {crossMethod.headline}
                    </div>
                    <div className="font-mono text-[11px] text-teal-800">
                      {crossMethod.primaryLabel} vs. {crossMethod.baselineLabel}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                          <span className="text-[11px] font-semibold text-teal-800">
                            {m.deltaText}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {m.ciText}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          Base: <span className="font-mono tabular-nums">{m.baselineValue}</span> · {m.directionNote}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1 border-t border-teal-200/70 pt-2.5 text-[11px] leading-relaxed text-slate-700">
                    <div>
                      <span className="font-semibold text-slate-900">Effective Sample Caveat: </span>
                      {crossMethod.sampleCaveat}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Optimizer Selection Effect: </span>
                      {crossMethod.optimizerEffectNote}
                    </div>
                    <div className={`mt-1 rounded border p-2 ${crossMethod.confounders.model_confounded ? "border-amber-300 bg-amber-50/80" : "border-slate-200 bg-white/80"}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">Confounders:</span>
                        {crossMethod.confounders.model_confounded && (
                          <span className="rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                            MODEL CONFOUNDED
                          </span>
                        )}
                        <span className="text-[10.5px] text-slate-600">{crossMethod.confounders.note}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-700">
                        {crossMethod.confounders.per_method
                          .filter((m) => m.n > 0)
                          .map((m) => (
                            <span key={m.method}>
                              {m.method} (n={m.n}): model={m.models.join(", ") || "unspecified"} · T={m.temperatures.length ? m.temperatures.join("/") : "n/a"} · seed={m.seeds.length ? m.seeds.join("/") : "n/a"}
                            </span>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>

                {data.scenario_analysis.cohort_tiers && (() => {
                  const ct = data.scenario_analysis.cohort_tiers;
                  const tiers = [
                    ct.central_tendency,
                    ct.stress_test_frontier,
                    ...(ct.controlled_reference && ct.controlled_reference.count > 0
                      ? [ct.controlled_reference]
                      : []),
                  ];
                  return (
                    <div className="rounded border border-slate-200 bg-white p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-900">
                          Central Tendency vs. Optimizer Frontier{tiers.length === 3 ? " vs. Controlled Reference" : ""}
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          Table 1S · Separates neutral priors, optimizer extremes{tiers.length === 3 ? ", and non-empirical controlled probes" : ""}
                        </span>
                      </div>
                      <div className={`grid grid-cols-1 gap-3 text-xs ${tiers.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                        {tiers.map((tier) => (
                          <div
                            key={tier.label}
                            className={`rounded border p-3 font-mono tabular-nums ${
                              tier.empirical_coverage_ratio === 0
                                ? "border-teal-200 bg-teal-50/50"
                                : "border-slate-200 bg-slate-50"
                            }`}
                          >
                            <div className="font-sans font-semibold text-slate-900">
                              {tier.label}
                            </div>
                            {tier.empirical_coverage_ratio === 0 && (
                              <div className="mt-0.5 text-[10px] font-semibold text-teal-800">
                                0% empirical coverage · researcher-controlled / non-empirical
                              </div>
                            )}
                            <div className="mt-1 text-[11px] text-slate-700">
                              n={tier.count} · n_eff={tier.n_eff.toFixed(1)} · div=
                              {tier.diversity_ratio.toFixed(2)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600">
                              horizon={tier.avg_horizon.toFixed(1)}y · align=
                              {tier.avg_alignment_maturity.toFixed(2)} · decep=
                              {tier.avg_deception_risk.toFixed(2)} · decis=
                              {tier.avg_decisiveness.toFixed(2)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

            {/* 02. Data Quality & Observatory Health (Separated: Tool Integrity vs. World-Signal Coverage) */}
            {config.includeObservatoryHealth && (
              <section className="print-break-inside-avoid space-y-5 border-t border-slate-200 pt-8">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-2">
                  <div>
                    <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
                      02. DATA QUALITY & OBSERVATORY HEALTH
                    </div>
                    <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                      Pipeline Diagnostics, External Signal Coverage & Actions
                    </h2>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs font-semibold text-slate-700">
                    {data.diagnostic_gate && (() => {
                      const sampleOnly = isSampleSizeOnlyGate(data.diagnostic_gate);
                      return (
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-bold tracking-wide ${
                            data.diagnostic_gate.publication_state === "blocked"
                              ? "border-rose-500 bg-rose-100 text-rose-800"
                              : data.diagnostic_gate.publication_state === "flagged"
                              ? "border-amber-400 bg-amber-100 text-amber-800"
                              : "border-emerald-400 bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {sampleOnly
                            ? "GATE: TOO SMALL TO ASSESS"
                            : `GATE: ${data.diagnostic_gate.publication_state.toUpperCase()}`}
                        </span>
                      );
                    })()}
                    <span>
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
                    </span>
                  </div>
                </div>

                {data.diagnostic_gate && (
                  <DiagnosticGateSummaryCard gate={data.diagnostic_gate} />
                )}

                <p className="text-xs leading-relaxed text-slate-700">
                  {observatoryHealth.summaryText}
                </p>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-7">
                    {/* Table 0A: Tool & Pipeline Diagnostics */}
                    <div className="overflow-x-auto rounded border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-800">
                        Table 0A. Pipeline & Generator Diagnostics (Tool Integrity)
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Diagnostic Metric</th>
                            <th className="px-3 py-2 text-right font-medium">Observed / Target</th>
                            <th className="px-3 py-2 text-right font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {observatoryHealth.toolDiagnostics.map((hm) => (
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

                    {/* Table 0B: World-Signal Coverage & Empirical Panel */}
                    <div className="overflow-x-auto rounded border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-800">
                        Table 0B. External Corpus & World-Signal Coverage
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Coverage Metric</th>
                            <th className="px-3 py-2 text-right font-medium">Observed</th>
                            <th className="px-3 py-2 text-right font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {observatoryHealth.worldSignalCoverage.map((hm) => (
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
                  </div>

                  <div className="space-y-4 lg:col-span-5">
                    <div className="rounded border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs font-semibold text-slate-900">
                        Prioritized Observatory Actions & Trade-Offs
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
                            <div className="mt-1 text-[10.5px] leading-snug text-teal-900">
                              <span className="font-semibold">Trade-off:</span> {act.tradeOff}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {data.scenario_analysis.validation_disclosure && (
                      <div className="rounded border border-slate-200 bg-white p-4 text-[11px] text-slate-600">
                        <div className="text-xs font-semibold text-slate-900">
                          Table 0C. Validator Scope vs. Blind Spots
                        </div>
                        <div className="mt-2 font-semibold text-slate-800">Can Catch:</div>
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                          {data.scenario_analysis.validation_disclosure.checks_enforced.map(
                            (item) => (
                              <li key={item}>{item}</li>
                            )
                          )}
                        </ul>
                        <div className="mt-2 font-semibold text-slate-800">Cannot Catch:</div>
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                          {data.scenario_analysis.validation_disclosure.blind_spots.map(
                            (item) => (
                              <li key={item}>{item}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* 03. Signal Intelligence */}
            {config.includeSignalAnalysis && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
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
                      "Corpus & Unique Events",
                      `${data.signal_analysis.summary.unique_event_count ?? data.signal_analysis.summary.total_signals} / ${data.signal_analysis.summary.active_sources}`,
                      `${data.signal_analysis.summary.total_signals} raw · ${(data.signal_analysis.summary.mean_source_multiplicity ?? 1).toFixed(2)}x mult`,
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
                        <span className="inline-block h-2.5 w-2.5 bg-teal-700" />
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
                              {cls.is_residual || cls.classification === "general_weak_signal"
                                ? " (residual)"
                                : ""}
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
                            <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-teal-800 whitespace-nowrap">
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
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-teal-800">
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Table 1B. Validated AI / AGI / ASI Thematic Trends ({data.signal_analysis.trend_validation.validator_name})
                        </h4>
                        {data.signal_analysis.trend_validation.is_overlapping && (
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            Overlapping multi-label mentions (sum ={" "}
                            {data.signal_analysis.trend_validation.total_mention_share_pct ?? "?"}%)
                          </span>
                        )}
                      </div>
                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2 font-medium">Validated Topic</th>
                              <th className="px-3 py-2 font-medium">Dimension</th>
                              <th className="px-3 py-2 text-right font-medium">Signals</th>
                              <th className="px-3 py-2 text-right font-medium">Mention Share</th>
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
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-teal-800">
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

                  {/* External Classifier Evaluation & Table 1C: Source Governance */}
                  {data.signal_analysis.classifier_benchmark && (() => {
                    const cb = data.signal_analysis.classifier_benchmark;
                    const gate = cb.ai_context_gate;
                    return (
                      <div className="space-y-2.5 rounded border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">
                            External Multi-Label Classifier Evaluation ({cb.benchmark_name}, n={cb.total_cases}):{" "}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-700">
                            Macro F1={cb.macro_f1_pct}%
                            {cb.bootstrap_ci95
                              ? ` [${cb.bootstrap_ci95.macro_f1_pct[0]}–${cb.bootstrap_ci95.macro_f1_pct[1]}%]`
                              : ""}
                            {cb.macro_f1_substantive_pct !== undefined
                              ? ` · Subst F1=${cb.macro_f1_substantive_pct}%`
                              : ""}
                            {" "}· Micro F1={cb.micro_f1_pct ?? cb.macro_f1_pct}% · Primary Acc={cb.primary_accuracy_pct ?? cb.overall_accuracy_pct}%
                            {gate
                              ? ` · AI-Gate FNR=${gate.false_negative_rate_pct}% (${gate.false_negatives}/${gate.ai_positive_count}) · Gate FPR=${gate.false_positive_rate_pct}%`
                              : ""}
                            {cb.classifier_version
                              ? ` · ${cb.classifier_version} (${cb.classifier_sha256?.slice(0, 8) ?? "n/a"}, leak=${cb.leakage_audit?.status ?? "n/a"})`
                              : ""}
                          </span>
                        </div>
                        {cb.per_class && cb.per_class.length > 0 && (
                          <div className="overflow-x-auto rounded border border-slate-200 bg-white">
                            <table className="w-full text-left text-[10px]">
                              <thead className="bg-slate-100 font-mono text-slate-500 uppercase">
                                <tr>
                                  <th className="px-2 py-1">Outcome Class</th>
                                  <th className="px-2 py-1 text-right">Supp</th>
                                  <th className="px-2 py-1 text-right">Prec %</th>
                                  <th className="px-2 py-1 text-right">Recall %</th>
                                  <th className="px-2 py-1 text-right">F1 %</th>
                                  <th className="px-2 py-1 text-right">Floor</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                                {cb.per_class.map((row) => (
                                  <tr key={row.classification}>
                                    <td className="px-2 py-1 font-sans text-slate-800">{row.classification}</td>
                                    <td className="px-2 py-1 text-right">{row.support}</td>
                                    <td className="px-2 py-1 text-right">{row.precision_pct}%</td>
                                    <td className="px-2 py-1 text-right">{row.recall_pct}%</td>
                                    <td className="px-2 py-1 text-right font-semibold text-teal-800">{row.f1_pct}%</td>
                                    <td className="px-2 py-1 text-right text-slate-500">
                                      {row.f1_floor_pct != null ? `${row.f1_floor_pct}%` : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {data.signal_analysis.source_governance &&
                    data.signal_analysis.source_governance.sources.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-slate-900">
                            Table 1C. Source Governance, Licensing & Independence Groups
                          </h4>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {data.signal_analysis.source_governance.independence_group_count} independence groups ·{" "}
                            {data.signal_analysis.source_governance.reviewed_or_editorial_signals} editorial ·{" "}
                            {data.signal_analysis.source_governance.unverified_or_crowd_signals} crowd
                          </span>
                        </div>
                        <div className="overflow-x-auto rounded border border-slate-200">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                              <tr>
                                <th className="px-3 py-2 font-medium">Source</th>
                                <th className="px-3 py-2 font-medium">Independence Group</th>
                                <th className="px-3 py-2 font-medium">Review Status</th>
                                <th className="px-3 py-2 font-medium">License / Terms</th>
                                <th className="px-3 py-2 text-right font-medium">Signals</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {data.signal_analysis.source_governance.sources
                                .slice(0, 12)
                                .map((src) => (
                                  <tr key={src.source_name}>
                                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                      {src.source_name}
                                    </td>
                                    <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                                      {src.independence_group}
                                    </td>
                                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                                      {src.review_status}
                                    </td>
                                    <td className="px-3 py-2 text-[11px] text-slate-600">
                                      {src.license_terms}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                                      {src.count} ({src.share_pct}%)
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
                      Table Commentary (Tables 1A, 1B & 1C):{" "}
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
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
                    04. SCENARIO COMPARATIVE ANALYSIS
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    8D Ontology Radar, Method Aggregates & 10-Dimension Statistics
                  </h2>
                </div>

                {/* Figure 2A: Ontology Radar */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 2A. 8-Dimension Ontology Radar Profile (Speculative · Evidence-Based · Genetic · Multi-ASI)
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <OntologyRadarChart
                      profiles={radarProfiles}
                      methodCounts={{
                        speculative: data.scenario_analysis.speculative_count,
                        evidence_based: data.scenario_analysis.evidence_count,
                        genetic: data.scenario_analysis.genetic_count,
                        multi_asi: multiAsiCount,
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
                        <span className="inline-block h-2.5 w-2.5 bg-teal-600" />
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
                      {multiAsiCount > 0 && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-block h-2.5 w-2.5 bg-violet-600" />
                          Multi-ASI (n={multiAsiCount})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-4">
                    {(() => {
                      const hasMultiAsi = multiAsiCount > 0;
                      const rowStep = hasMultiAsi ? 46 : 38;
                      return (
                        <svg
                          viewBox={`0 0 680 ${28 + normalizedComparison.length * rowStep}`}
                          className="w-full"
                          role="img"
                          aria-label="Speculative, evidence-based, genetic, and multi-ASI normalized parameter comparison"
                        >
                          {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => {
                            const x = 190 + tick * 320;
                            return (
                              <g key={tick}>
                                <line
                                  x1={x}
                                  y1={8}
                                  x2={x}
                                  y2={14 + normalizedComparison.length * rowStep}
                                  stroke="#e2e8f0"
                                  strokeDasharray={tick === 0 ? undefined : "3 3"}
                                />
                                <text
                                  x={x}
                                  y={24 + normalizedComparison.length * rowStep}
                                  textAnchor="middle"
                                  className="fill-slate-400 font-mono text-[10px]"
                                >
                                  {tick.toFixed(2)}
                                </text>
                              </g>
                            );
                          })}

                          {normalizedComparison.map((row, idx) => {
                            const y = 14 + idx * rowStep;
                            const genMean = row.genetic?.mean ?? 0;
                            const hasGen = data.scenario_analysis.genetic_count > 0;
                            const multiMean = row.multi_asi?.mean ?? 0;
                            return (
                              <g key={row.key}>
                                <text
                                  x={4}
                                  y={y + (hasMultiAsi ? 22 : 18)}
                                  className="fill-slate-800 text-[11px] font-medium"
                                >
                                  {row.label}
                                </text>
                                <rect
                                  x={190}
                                  y={y + 2}
                                  width={320}
                                  height={7}
                                  rx={2}
                                  fill="#f1f5f9"
                                />
                                <rect
                                  x={190}
                                  y={y + 2}
                                  width={Math.max(3, row.speculative.mean * 320)}
                                  height={7}
                                  rx={2}
                                  fill="#6366f1"
                                />
                                <rect
                                  x={190}
                                  y={y + 11}
                                  width={320}
                                  height={7}
                                  rx={2}
                                  fill="#f1f5f9"
                                />
                                <rect
                                  x={190}
                                  y={y + 11}
                                  width={Math.max(3, row.evidence_based.mean * 320)}
                                  height={7}
                                  rx={2}
                                  fill="#10b981"
                                />
                                <rect
                                  x={190}
                                  y={y + 20}
                                  width={320}
                                  height={7}
                                  rx={2}
                                  fill="#f1f5f9"
                                />
                                {hasGen && (
                                  <rect
                                    x={190}
                                    y={y + 20}
                                    width={Math.max(3, genMean * 320)}
                                    height={7}
                                    rx={2}
                                    fill="#d97706"
                                  />
                                )}
                                {hasMultiAsi && (
                                  <>
                                    <rect
                                      x={190}
                                      y={y + 29}
                                      width={320}
                                      height={7}
                                      rx={2}
                                      fill="#f1f5f9"
                                    />
                                    <rect
                                      x={190}
                                      y={y + 29}
                                      width={Math.max(3, multiMean * 320)}
                                      height={7}
                                      rx={2}
                                      fill="#7c3aed"
                                    />
                                  </>
                                )}
                                <text
                                  x={520}
                                  y={y + (hasMultiAsi ? 22 : 18)}
                                  className="fill-slate-800 font-mono text-[10px] tabular-nums"
                                >
                                  {row.speculative.mean.toFixed(2)} /{" "}
                                  {row.evidence_based.mean.toFixed(2)} /{" "}
                                  {hasGen ? genMean.toFixed(2) : "—"}
                                  {hasMultiAsi ? ` / ${multiMean.toFixed(2)}` : ""}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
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
                    Table 2A. Comparative Method Summary (Raw n, Effective n_eff & Well-Formedness)
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Method</th>
                          <th className="px-3 py-2 text-right font-medium">Raw n (n_eff)</th>
                          <th className="px-3 py-2 text-right font-medium">Well-Formed</th>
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
                            ["evidence_based", evMethod, "text-teal-800"],
                            ["genetic", genMethod, "text-amber-700"],
                            ...(multiAsiMethod
                              ? ([["multi_asi", multiAsiMethod, "text-violet-700"]] as const)
                              : []),
                            ...(controlledRef && controlledRef.count > 0
                              ? ([["controlled*", controlledRef.summary, "text-teal-800"]] as const)
                              : []),
                          ] as const
                        ).map(([method, stats, cls]) => {
                          const empty = stats.count === 0;
                          const nEff = stats.n_eff ?? stats.count;
                          const lowSample = stats.low_sample_warning ?? (!empty && nEff < 10);
                          return (
                            <tr
                              key={method}
                              className={
                                method === "controlled*"
                                  ? "bg-teal-50/40 hover:bg-teal-50/70"
                                  : "hover:bg-slate-50"
                              }
                            >
                              <td className={`px-3 py-2 font-semibold ${cls}`}>
                                {method}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {stats.count}{" "}
                                {!empty && (
                                  <span
                                    className={
                                      lowSample ? "text-amber-700 font-semibold" : "text-slate-500"
                                    }
                                  >
                                    ({nEff.toFixed(1)} · div=
                                    {(
                                      stats.diversity_ratio ?? nEff / Math.max(1, stats.count)
                                    ).toFixed(2)}
                                    {lowSample ? " <10" : ""})
                                  </span>
                                )}
                              </td>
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
                  {controlledRef && controlledRef.count > 0 && (
                    <p className="font-mono text-[11px] text-teal-800">
                      * controlled: 0% empirical coverage · researcher-controlled / non-empirical — excluded from pooled means, n_eff, correlation matrices, and empirical diagnostic gates.
                    </p>
                  )}
                </div>

                {/* Table 2B: Parameter Comparison */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Table 2B. 10-Dimension Trajectory Parameter Statistics (Mean · Bootstrap 95% CI · SD · Min–Max)
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Metric (Unit)</th>
                          <th className="px-3 py-2 text-right font-medium">
                            All Mean (SD · 95% Boot CI)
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
                          {multiAsiCount > 0 && (
                            <th className="px-3 py-2 text-right font-medium">
                              Multi-ASI (Min–Max)
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.scenario_analysis.parameter_comparison.map((row) => {
                          const hasGen = data.scenario_analysis.genetic_count > 0;
                          const bootText =
                            typeof row.all.ci95_lower === "number" &&
                            typeof row.all.ci95_upper === "number"
                              ? `${row.all.std_dev.toFixed(2)} · [${row.all.ci95_lower.toFixed(2)}, ${row.all.ci95_upper.toFixed(2)}]`
                              : `${row.all.std_dev.toFixed(2)} · med ${row.all.median.toFixed(2)}`;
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
                                  ({bootText})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-teal-800">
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
                              {multiAsiCount > 0 && (
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-violet-700">
                                  {row.multi_asi ? (
                                    <>
                                      {row.multi_asi.mean.toFixed(2)}{" "}
                                      <span className="text-slate-500">
                                        ({row.multi_asi.min.toFixed(2)}–{row.multi_asi.max.toFixed(2)})
                                      </span>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              )}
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
                  <div className={`rounded border p-3 text-[11px] leading-relaxed ${crossMethod.confounders.model_confounded ? "border-amber-300 bg-amber-50/70" : "border-slate-200 bg-white"}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">Confounders (Table 2B):</span>
                      {crossMethod.confounders.model_confounded && (
                        <span className="rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                          MODEL CONFOUNDED
                        </span>
                      )}
                      <span className="text-slate-600">{crossMethod.confounders.note}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-700">
                      {crossMethod.confounders.per_method
                        .filter((m) => m.n > 0)
                        .map((m) => (
                          <span key={m.method}>
                            {m.method} (n={m.n}): model={m.models.join(", ") || "unspecified"} · T={m.temperatures.length ? m.temperatures.join("/") : "n/a"} · seed={m.seeds.length ? m.seeds.join("/") : "n/a"}
                          </span>
                        ))}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 05. Phase Space, Regimes & Curated Exemplar Matrix */}
            {config.includeRegimeAndMatrix && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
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
                    <ScenarioPhaseSpaceScatter
                      points={filteredPhasePoints}
                      interactive={false}
                      defaultPresetId="align_deception"
                    />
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
                        multi_asi: r.multi_asi_count ?? 0,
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

                {/* Figure 3D (Optional Custom Phase Space selected by user) */}
                {activeCustomPhaseSpace.includeInReport && (
                  <div className="print-break-inside-avoid space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Figure 3D. Custom Scenario Phase Space: {customPhaseSummary.headline} (n=
                        {filteredPhasePoints.length} in Scope)
                      </h3>
                      <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[10px] text-teal-800">
                        Custom Analysis View
                      </span>
                    </div>
                    <div className="rounded border border-slate-200 bg-white p-4">
                      <ScenarioPhaseSpaceScatter
                        points={filteredPhasePoints}
                        customConfig={activeCustomPhaseSpace}
                        interactive={false}
                      />
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Custom Projection Summary (Figure 3D):{" "}
                      </span>
                      {customPhaseSummary.caption}
                    </div>
                  </div>
                )}

                {/* Table 3: Curated Exemplar Scenario Matrix */}
                <div className="print-break-inside-avoid space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Table 3. Curated Exemplar Scenario Matrix (n={exemplarScenarios.length} Selected from {filteredScenarios.length} Scoped Trajectories)
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500">
                      Strongest · Extremes · Corpus Centroid · v1={filteredScenarios.filter((s) => !(s.ontology_version === "2.0" || s.emergence_ontology_v2 || s.assembled_data?.emergence_ontology_v2)).length} · v2={filteredScenarios.filter((s) => s.ontology_version === "2.0" || s.emergence_ontology_v2 || s.assembled_data?.emergence_ontology_v2).length}
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Exemplar Role</th>
                          <th className="px-3 py-2 font-medium">Scenario</th>
                          <th className="px-3 py-2 font-medium">Method</th>
                          <th className="px-3 py-2 font-medium">Ont.</th>
                          <th className="px-3 py-2 text-right font-medium">Horizon</th>
                          <th className="px-3 py-2 font-medium">Takeoff</th>
                          <th className="px-3 py-2 text-right font-medium">Decis.</th>
                          <th className="px-3 py-2 text-right font-medium">Align.</th>
                          <th className="px-3 py-2 text-right font-medium">Decep.</th>
                          <th className="px-3 py-2 text-right font-medium">Prod.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportExemplarScenarios.map((sc) => (
                          <tr key={sc.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-[11px] font-semibold text-teal-800 whitespace-nowrap">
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
                            <td className="px-3 py-2 font-mono text-[11px] text-violet-700">
                              v{sc.ontology_version === "2.0" || sc.emergence_ontology_v2 || sc.assembled_data?.emergence_ontology_v2 ? "2.0" : "1.0"}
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

            {/* Standalone Custom Phase Space if Section 05 is unchecked */}
            {!config.includeRegimeAndMatrix && activeCustomPhaseSpace.includeInReport && (
              <section className="print-break-inside-avoid space-y-4 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
                    CUSTOM SCENARIO PHASE SPACE
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    {customPhaseSummary.headline} (n={filteredPhasePoints.length} in Scope)
                  </h2>
                </div>
                <div className="rounded border border-slate-200 bg-white p-4">
                  <ScenarioPhaseSpaceScatter
                    points={filteredPhasePoints}
                    customConfig={activeCustomPhaseSpace}
                    interactive={false}
                  />
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                  <span className="font-semibold text-slate-900">
                    Custom Projection Summary:{" "}
                  </span>
                  {customPhaseSummary.caption}
                </div>
              </section>
            )}

            {/* 06. Correlations & Provenance Impact */}
            {config.includeCorrelationsAndProvenance && (
              <section className="space-y-6 border-t border-slate-200 pt-8">
                <div className="border-b border-slate-200 pb-2">
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
                    06. GENERATED PARAMETER CORRELATIONS & PROVENANCE
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    8×8 Generated Parameter Correlation Matrix & Signal Provenance Audit
                  </h2>
                </div>

                {/* Figure 4A Correlation Matrix */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 4A. 8×8 Generated Parameter Correlation Matrix (Pooled & Within-Method Generator Constraints)
                  </h3>
                  <div className="rounded border border-slate-200 bg-white p-4">
                    <CorrelationMatrixHeatmap
                      matrix={data.scenario_analysis.correlation_matrix}
                      matrices={data.scenario_analysis.correlation_matrices}
                    />
                  </div>
                </div>

                {/* Figure 4B Provenance Coverage & Concentration */}
                <div className="print-break-inside-avoid space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Figure 4B. Signal-to-Scenario Provenance Coverage, Concentration & Parameter Spread
                  </h3>
                  {data.scenario_analysis.provenance_concentration && (
                    <div className="rounded border border-amber-200 bg-amber-50/50 p-3 text-xs text-slate-700">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                        <span>
                          Unique Signals Linked: {data.scenario_analysis.provenance_concentration.unique_signals_linked} · Top-1 Capture: {data.scenario_analysis.provenance_concentration.top1_evidence_capture_pct}%
                        </span>
                        <span>
                          HHI: {data.scenario_analysis.provenance_concentration.herfindahl_hhi.toFixed(4)} · Align Spread: {data.scenario_analysis.provenance_concentration.align_spread.toFixed(3)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {data.scenario_analysis.provenance_concentration.diagnostic_note}
                      </p>
                    </div>
                  )}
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
                            <span className="font-mono text-[11px] tabular-nums text-teal-800">
                              {item.links_count} links · {item.unique_scenarios} scenarios
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full bg-slate-100">
                            <div
                              className="h-full bg-teal-700"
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
                  <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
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
                        Figure 5. Non-Mock Calibration First-Pass Validity (%) & Weighted Mean Latency
                      </h3>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                        <span className="inline-block h-2.5 w-2.5 bg-teal-500" />
                        First-Pass Valid Rate (%) — Mock runs excluded
                      </span>
                    </div>

                    {data.scenario_analysis.calibration_summary && (
                      <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          Scenario-Weighted Non-Mock Mean:{" "}
                          {data.scenario_analysis.calibration_summary.weighted_first_pass_pct}% valid ·{" "}
                          {data.scenario_analysis.calibration_summary.weighted_latency_sec}s latency ({data.scenario_analysis.calibration_summary.non_mock_scenarios} scenarios / {data.scenario_analysis.calibration_summary.non_mock_runs} runs; {data.scenario_analysis.calibration_summary.mock_runs_excluded} mock excluded{data.scenario_analysis.calibration_summary.date_range ? `; as of ${data.scenario_analysis.calibration_summary.latest_date} [${data.scenario_analysis.calibration_summary.date_range}]` : ""})
                        </div>
                        <div className="mt-1 flex flex-wrap gap-4 font-mono text-[11px] text-slate-600 tabular-nums">
                          {data.scenario_analysis.calibration_summary.by_model.map((m) => (
                            <span key={m.model}>
                              {m.model}: {m.weighted_first_pass_pct}% valid · {m.weighted_latency_sec}s (n={m.total_scenarios}, {m.runs} runs)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="rounded border border-slate-200 bg-white p-4">
                      <svg
                        viewBox={`0 0 680 ${20 + visibleCalibrations.length * 26}`}
                        className="w-full"
                        role="img"
                        aria-label="Non-mock calibration first-pass validity and latency chart"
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
                    Table 5. Schema & Coherence Well-Formedness Audit & Calibration Runs
                  </h3>
                  <div className="overflow-x-auto rounded border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Validation Stage</th>
                          <th className="px-3 py-2 text-right font-medium">Checks</th>
                          <th className="px-3 py-2 text-right font-medium">Well-Formed</th>
                          <th className="px-3 py-2 text-right font-medium">
                            Well-Formed %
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
                            <th
                              className="px-3 py-2 text-right font-medium"
                              title="Post-generation validation repair retry attempts (0 indicates every scenario passed schema validation on the initial synthesis LLM call)"
                            >
                              Repair Calls
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.scenario_analysis.calibration_reports.map((rep) => {
                            const rate = rep.summary?.rates?.first_pass_valid;
                            const meanLat = rep.summary?.latency_seconds?.all?.mean;
                            return (
                              <tr
                                key={rep.filename}
                                className={rep.mock ? "bg-slate-50/70 text-slate-400" : ""}
                              >
                                <td className="px-3 py-2 font-mono text-[11px]">
                                  {rep.filename}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-teal-800">
                                  {rep.model}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px]">
                                  {rep.mock ? "mock (excluded)" : "real-ollama"}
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

                  {data.scenario_analysis.optimizer_specs &&
                    data.scenario_analysis.optimizer_specs.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Table 5C. Evolutionary Optimizer Fitness Objectives & Selection Pressure Disclosure
                        </h4>
                        <div className="overflow-x-auto rounded border border-slate-200">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                              <tr>
                                <th className="px-3 py-2 font-medium">Objective</th>
                                <th className="px-3 py-2 text-right font-medium">Scen.</th>
                                <th className="px-3 py-2 font-medium">Weights (Nov/Div/Con/Sig)</th>
                                <th className="px-3 py-2 font-medium">Significance Reward</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {data.scenario_analysis.optimizer_specs.map((opt) => (
                                <tr key={opt.objective}>
                                  <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                    {opt.objective}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                                    {opt.observed_scenarios}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-teal-800">
                                    {opt.weights.novelty}/{opt.weights.diversity}/
                                    {opt.weights.consistency}/{opt.weights.significance}
                                  </td>
                                  <td className="px-3 py-2 text-[11px] text-slate-600">
                                    {formatOptimizerFormula(opt)}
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
                      Table Commentary (Table 5):{" "}
                    </span>
                    {explanations.calibrationTable}
                  </div>
                </div>
              </section>
            )}

            {config.includeTrajectoryAndUncertainty && (
              <TrajectoryUncertaintySection
                summary={trajectoryUncertaintySummary}
                exemplarScenarios={reportExemplarScenarios}
              />
            )}

            <BriefingsAndLimitationsSection
              config={config}
              data={data}
              phasedBriefings={phasedBriefings}
              limitationsGuide={limitationsGuide}
            />

            {/* Section 11: Simulation Lab Findings Preview */}
{config.includeSimulationLab&&(            <section className="space-y-3 border-t border-slate-200 pt-6">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-teal-800">
                  Section 11
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Simulation Lab Findings &amp; Tipping-Point Slice
                </h3>
              </div>
              {!data.simulation_lab_summary ? (
                <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <span className="font-mono font-semibold">no_sweep_saved</span>: Run and save a multi-seed sweep in the Analysis → Simulation Lab panel to embed Morris sensitivity drivers, noise robustness envelopes, method-normalized comparison, and 2D tipping-point slices in this report.
                </div>
              ) : (
                <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                  <div className="flex flex-wrap gap-4 font-mono text-[11px] text-slate-800">
                    <span>
                      Manifest:{" "}
                      <strong>
                        {data.simulation_lab_summary.manifest.manifest_id}
                      </strong>
                    </span>
                    <span>
                      Config hash:{" "}
                      <strong>
                        {data.simulation_lab_summary.manifest.config_hash.slice(0, 12)}
                      </strong>
                    </span>
                    <span>
                      Seed/Replicates:{" "}
                      <strong>
                        {data.simulation_lab_summary.manifest.seed} /{" "}
                        {data.simulation_lab_summary.manifest.replicates}
                      </strong>
                    </span>
                    <span>
                      Target mean:{" "}
                      <strong>
                        {data.simulation_lab_summary.replication_headline.target_mean.mean.toFixed(3)}
                      </strong>{" "}
                      (95% CI [
                      {data.simulation_lab_summary.replication_headline.target_mean.ci95_low.toFixed(3)}
                      ,{" "}
                      {data.simulation_lab_summary.replication_headline.target_mean.ci95_high.toFixed(3)}
                      ])
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Top Morris drivers:{" "}
                    {data.simulation_lab_summary.top_sensitivity
                      .slice(0, 5)
                      .map((r) => `${r.key} (mu*=${r.mu_star.toFixed(3)})`)
                      .join(", ")}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    2D slice:{" "}
                    {data.simulation_lab_summary.heatmap_summary.x_label} ×{" "}
                    {data.simulation_lab_summary.heatmap_summary.y_label} (
                    {data.simulation_lab_summary.heatmap_summary.resolution}×
                    {data.simulation_lab_summary.heatmap_summary.resolution},{" "}
                    {data.simulation_lab_summary.heatmap_summary.ridge_summary})
                  </div>
                </div>
              )}
            </section>)}

            {/* Section 12: Time-Series & Signal Dynamics Preview */}
{config.includeTimeSeriesResearch&&(            <section className="space-y-3 border-t border-slate-200 pt-6">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-teal-800">
                  Section 12
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Time-Series &amp; Signal Dynamics
                </h3>
              </div>
              {!data.time_series_dynamics ? (
                <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                  Time-series dynamics summary not attached to this report payload.
                </div>
              ) : (
                <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                  <div className="flex flex-wrap gap-4 font-mono text-[11px] text-slate-800">
                    <span>
                      Deduped:{" "}
                      <strong>
                        {data.time_series_dynamics.summary.total_deduplicated_signals}
                      </strong>{" "}
                      ({data.time_series_dynamics.summary.total_duplicates_excluded} dupes)
                    </span>
                    <span>
                      Velocity:{" "}
                      <strong>
                        {data.time_series_dynamics.summary.velocity_count.slope_per_bucket >= 0
                          ? "+"
                          : ""}
                        {data.time_series_dynamics.summary.velocity_count.slope_per_bucket.toFixed(2)}
                        /bin
                      </strong>{" "}
                      ({data.time_series_dynamics.summary.velocity_count.direction})
                    </span>
                    <span>
                      Changepoints:{" "}
                      <strong>
                        {data.time_series_dynamics.changepoints.length}
                      </strong>
                    </span>
                    <span>
                      Bias flags:{" "}
                      <strong>
                        {data.time_series_dynamics.feed_coverage_bias.length}
                      </strong>
                    </span>
                    <span>
                      Lag checks (verified_external):{" "}
                      <strong>
                        {data.time_series_dynamics.cross_correlations.length}
                      </strong>{" "}
                      ({data.time_series_dynamics.illustrative_seed_excluded_count} seed excluded)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Window: {data.time_series_dynamics.parameters.bucket} buckets ·{" "}
                    {data.time_series_dynamics.parameters.window_days}d rolling ·{" "}
                    range {data.time_series_dynamics.date_range.start ?? "--"} to{" "}
                    {data.time_series_dynamics.date_range.end ?? "--"}
                  </div>
                </div>
              )}
            </section>)}
          </div>
          )}
        </div>
      </article>
    </div>
  );
}
