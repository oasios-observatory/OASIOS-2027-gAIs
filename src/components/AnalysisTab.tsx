import { EvaluationStatus } from "./EvaluationStatus";
import { EpistemicLegend } from "./EpistemicLegend";
import { HistoricalBacktest } from "./HistoricalBacktest";
import {Panel} from "./Panel";
import {go} from "../utils/workflow";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { User } from "firebase/auth";
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckSquare,
  Compass,
  FileCheck2,
  FlaskConical,
  GitMerge,
  Grid3x3,
  Lock,
  Plus,
  Radio,
  Trash2,
  Upload,
} from "lucide-react";
import type { DocSectionId } from "./DocumentationTab";
import { SimulationLabPanel } from "./SimulationLabPanel";
import { EvidenceSnapshotDiffPanel } from "./EvidenceSnapshotDiffPanel";
import { RobustFindingsCard } from "./RobustFindingsCard";
import { assessRobustFindings } from "../utils/robustFindings";
import type { ReportDataPayload } from "../utils/reportAnalytics";
import {
  deleteForesightScorecardDoc,
  deleteQuantitativeObservationDoc,
  saveForesightScorecardDoc,
  saveQuantitativeObservationDoc,
  updateForesightScorecardDoc,
} from "../services/firestoreOasios";
import type {
  AnalysisSuiteData,
  CalibrationReport,
  CustomPhaseSpaceConfig,
  ForesightScorecard,
  QuantitativeObservation,
  ScorecardStatus,
  SignalItem,
} from "../types";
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
  | "provenance"
  | "simulation-lab";

const INDICATOR_UNITS: Record<string, string> = {
  ind_compute_elasticity: "log10 FLOP / USD-yr",
  ind_alignment_eval_pass: "pass rate (0-1)",
  ind_cognitive_labor_displacement: "net share delta %",
  ind_compute_metering_verification: "verified clusters %",
};

export function AnalysisTab({
  user = null,
  comparative,
  reports,
  suite,
  quantitativeObservations,
  foresightScorecards,
  signals,
  reportData,
  customPhaseSpace,
  onCustomPhaseSpaceChange,
  onRefresh,
  onSelectScenario,
  onOpenDocs,
  initialView,
  initialViewNonce,
}: {
  user?: User | null;
  comparative: ComparativeStats | null;
  reports: CalibrationReport[];
  suite: AnalysisSuiteData | null;
  quantitativeObservations?: QuantitativeObservation[];
  foresightScorecards?: ForesightScorecard[];
  signals?: SignalItem[];
  reportData?: ReportDataPayload | null;
  customPhaseSpace?: CustomPhaseSpaceConfig;
  onCustomPhaseSpaceChange?: (next: CustomPhaseSpaceConfig) => void;
  onRefresh?: () => Promise<void>;
  onSelectScenario?: (scenarioId: string) => void;
  onOpenDocs?: (section: DocSectionId, anchor?: string) => void;
  initialView?: AnalysisView;
  initialViewNonce?: number;
}) {
  const [view, setView] = useState<AnalysisView>(initialView ?? "synthesis");

  useEffect(() => {
    if (initialView && initialViewNonce) {
      setView(initialView);
    }
  }, [initialView, initialViewNonce]);

  // Quantitative observation form state
  const [obsIndicatorId, setObsIndicatorId] = useState<string>("ind_compute_elasticity");
  const [obsDate, setObsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [obsValue, setObsValue] = useState("");
  const [obsSourceName, setObsSourceName] = useState("");
  const [obsSourceUrl, setObsSourceUrl] = useState("");
  const [obsNote, setObsNote] = useState("");
  const [savingObs, setSavingObs] = useState(false);
  const [importingObs, setImportingObs] = useState(false);
  const [obsStatus, setObsStatus] = useState<string | null>(null);
  const [obsError, setObsError] = useState<string | null>(null);
  const obsImportInputRef = useRef<HTMLInputElement | null>(null);

  // Foresight scorecard form state
  const [scQuestion, setScQuestion] = useState("");
  const [scDomain, setScDomain] = useState("alignment_and_control");
  const [scTargetDate, setScTargetDate] = useState("2027-06-30");
  const [scProb, setScProb] = useState("0.45");
  const [scCriteria, setScCriteria] = useState("");
  const [savingSc, setSavingSc] = useState(false);
  const [resolutionSources,setResolutionSources]=useState<Record<string,string>>({});
  const [scError, setScError] = useState<string | null>(null);

  const views: Array<{ key: AnalysisView; label: string; icon: typeof Compass }> = [
    { key: "synthesis", label: "Comparative Synthesis", icon: Compass },
    { key: "signals", label: "Signal Analysis", icon: Radio },
    { key: "phase-space", label: "Scenario Phase Space", icon: Activity },
    { key: "correlations", label: "Correlations & Regimes", icon: Grid3x3 },
    { key: "provenance", label: "Provenance & Calibration", icon: GitMerge },
    { key: "simulation-lab", label: "Simulation Lab", icon: FlaskConical },
  ];

  const specSummary = suite?.scenario_analysis.method_summary.speculative;
  const evSummary = suite?.scenario_analysis.method_summary.evidence_based;
  const genSummary = suite?.scenario_analysis.method_summary.genetic;
  const multiAsiSummary = suite?.scenario_analysis.method_summary.multi_asi;
  const cohortTiers = suite?.scenario_analysis.cohort_tiers;
  const rqBalance = suite?.research_question_balance;
  const sigSummary = suite?.signal_analysis.summary;
  const trendValAudit = suite?.signal_analysis.trend_validation;
  const activeObservations =
    quantitativeObservations ?? suite?.quantitative_observations ?? [];
  const activeScorecards =
    foresightScorecards ?? suite?.external_validity?.scorecards ?? [];

  async function handleAddObservation(e: FormEvent) {
    e.preventDefault();
    const numericVal = Number(obsValue);
    if (!Number.isFinite(numericVal) || !obsSourceName.trim()) {
      setObsError("Enter a numeric value and source name.");
      return;
    }
    setSavingObs(true);
    setObsError(null);
    const unit = INDICATOR_UNITS[obsIndicatorId] ?? "unit";
    try {
      if (user) {
        const obs: QuantitativeObservation = {
          id: `obs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          indicator_id: obsIndicatorId,
          observed_date: obsDate,
          value: numericVal,
          unit,
          source_name: obsSourceName.trim(),
          source_url: obsSourceUrl.trim() || null,
          note: obsNote.trim(),
          created_at: new Date().toISOString(),
        };
        await saveQuantitativeObservationDoc(user.uid, obs);
      } else {
        const res = await fetch("/api/empirical/observations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            indicator_id: obsIndicatorId,
            observed_date: obsDate,
            value: numericVal,
            unit,
            source_name: obsSourceName.trim(),
            source_url: obsSourceUrl.trim() || null,
            note: obsNote.trim(),
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to save observation");
      }
      setObsValue("");
      setObsNote("");
      setObsStatus("Saved verified external observation.");
      if (onRefresh) await onRefresh();
    } catch (err) {
      setObsError(err instanceof Error ? err.message : "Failed to save observation");
    } finally {
      setSavingObs(false);
    }
  }

  async function handleImportObservations(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportingObs(true);
    setObsError(null);
    setObsStatus(null);
    try {
      const text = await file.text();
      const isJson = file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[");
      if (user) {
        let rows: Array<Record<string, unknown>> = [];
        if (isJson) {
          const parsed = JSON.parse(text) as unknown;
          rows = Array.isArray(parsed)
            ? (parsed as Array<Record<string, unknown>>)
            : parsed && typeof parsed === "object" && Array.isArray((parsed as { observations?: unknown }).observations)
              ? ((parsed as { observations: Array<Record<string, unknown>> }).observations)
              : [];
        } else {
          const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (lines.length < 2) throw new Error("CSV needs a header row plus at least one observation row.");
          const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
          rows = lines.slice(1).map((line) => {
            const vals = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
            const rec: Record<string, unknown> = {};
            headers.forEach((h, i) => { rec[h] = vals[i] ?? ""; });
            return rec;
          });
        }
        let saved = 0;
        let skipped = 0;
        for (const r of rows) {
          const indicatorId = String(r.indicator_id ?? "").trim();
          const observedDate = String(r.observed_date ?? "").trim().slice(0, 10);
          const value = Number(r.value);
          const sourceName = String(r.source_name ?? "").trim();
          if (!indicatorId || !/^\d{4}-\d{2}-\d{2}$/.test(observedDate) || !Number.isFinite(value) || !sourceName) {
            skipped += 1;
            continue;
          }
          const obs: QuantitativeObservation = {
            id: `obs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            indicator_id: indicatorId,
            observed_date: observedDate,
            value,
            unit: String(r.unit ?? INDICATOR_UNITS[indicatorId] ?? "unit").trim(),
            source_name: sourceName,
            source_url: r.source_url ? String(r.source_url).trim() || null : null,
            note: r.note ? String(r.note).trim() : "",
            data_origin: "verified_external",
            created_at: new Date().toISOString(),
          };
          await saveQuantitativeObservationDoc(user.uid, obs);
          saved += 1;
        }
        setObsStatus(`Imported ${saved} observation(s)${skipped > 0 ? ` (${skipped} invalid skipped)` : ""}.`);
      } else {
        const payload = isJson
          ? (() => {
              const parsed = JSON.parse(text) as unknown;
              const list = Array.isArray(parsed)
                ? parsed
                : parsed && typeof parsed === "object" && Array.isArray((parsed as { observations?: unknown }).observations)
                  ? (parsed as { observations: unknown[] }).observations
                  : null;
              if (!list) throw new Error("JSON must be an array or { observations: [...] }.");
              return { observations: list };
            })()
          : { csv: text };
        const res = await fetch("/api/empirical/observations/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as {
          error?: string;
          imported_count?: number;
          duplicate_count?: number;
          rejected_count?: number;
        };
        if (!res.ok) throw new Error(json.error || "Import failed");
        setObsStatus(
          `Imported ${json.imported_count ?? 0} observation(s) (${json.duplicate_count ?? 0} duplicate(s) skipped, ${json.rejected_count ?? 0} invalid).`
        );
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setObsError(err instanceof Error ? err.message : "Failed to import observations");
    } finally {
      setImportingObs(false);
    }
  }

  async function handleDeleteObservation(obsId: string) {
    setObsError(null);
    try {
      if (user) {
        await deleteQuantitativeObservationDoc(user.uid, obsId);
      } else {
        const res = await fetch(`/api/empirical/observations/${obsId}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("Failed to delete observation");
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setObsError(err instanceof Error ? err.message : "Failed to delete observation");
    }
  }

  async function handleAddScorecard(e: FormEvent) {
    e.preventDefault();
    const prob = Number(scProb);
    if (scQuestion.trim().length < 10) {
      setScError("Question must be at least 10 characters with a clear falsifiable condition.");
      return;
    }
    if (!Number.isFinite(prob) || prob < 0.01 || prob > 0.99) {
      setScError("Forecast probability must be between 0.01 and 0.99.");
      return;
    }
    setSavingSc(true);
    setScError(null);
    const nowIso = new Date().toISOString();
    const issuedDate = nowIso.slice(0, 10);
    const isBackfill = scTargetDate <= issuedDate;
    try {
      if (user) {
        const card: ForesightScorecard = {
          id: `scard_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          question: scQuestion.trim(),
          domain: scDomain,
          issued_date: issuedDate,
          target_date: scTargetDate,
          forecast_prob: Math.round(prob * 1000) / 1000,
          status: "open",
          resolution_note: "",
          resolution_criteria: scCriteria.trim() || null,
          pre_registered: !isBackfill,
          is_backfill: isBackfill,
          entered_at: nowIso,
          forecast_origin: isBackfill ? "retrospective" : "prospective",
          evidence_ref: null,
          brier_score: null,
          created_at: nowIso,
          updated_at: nowIso,
        };
        await saveForesightScorecardDoc(user.uid, card);
      } else {
        const res = await fetch("/api/validity/scorecards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: scQuestion.trim(),
            domain: scDomain,
            target_date: scTargetDate,
            forecast_prob: Math.round(prob * 1000) / 1000,
            resolution_criteria: scCriteria.trim() || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to log scorecard");
      }
      setScQuestion("");
      setScCriteria("");
      if (onRefresh) await onRefresh();
    } catch (err) {
      setScError(err instanceof Error ? err.message : "Failed to log scorecard");
    } finally {
      setSavingSc(false);
    }
  }

  async function handleResolveScorecard(
    card: ForesightScorecard,
    nextStatus: ScorecardStatus
  ) {
    if (card.status !== "open") {
      setScError("Resolved scorecards are locked to preserve calibration integrity.");
      return;
    }
    setScError(null);
    const resolution_note=resolutionSources[card.id]?.trim() || card.resolution_note;
    const brier =
      nextStatus === "resolved_yes"
        ? Math.round((card.forecast_prob - 1) ** 2 * 10000) / 10000
        : nextStatus === "resolved_no"
        ? Math.round(card.forecast_prob ** 2 * 10000) / 10000
        : null;
    try {
      if (user) {
        await updateForesightScorecardDoc(user.uid, card.id, {
          status: nextStatus,
          resolution_note,
          brier_score: brier,
          updated_at: new Date().toISOString(),
        });
      } else {
        const res = await fetch(`/api/validity/scorecards/${card.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus, resolution_note }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || "Failed to update scorecard status");
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setScError(err instanceof Error ? err.message : "Failed to update scorecard");
    }
  }

  async function handleDeleteScorecard(cardId: string) {
    setScError(null);
    try {
      if (user) {
        await deleteForesightScorecardDoc(user.uid, cardId);
      } else {
        const res = await fetch(`/api/validity/scorecards/${cardId}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("Failed to delete scorecard");
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setScError(err instanceof Error ? err.message : "Failed to delete scorecard");
    }
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Analytical Summary */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BarChart3 className="h-4 w-4 text-teal-700" />
              OASIOS Analytical & Visualization Suite
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Multi-method comparative statistics (speculative, evidence-based, genetic, multi-ASI), signal quality quadrants, 8D ontology profiles, Pearson correlations, trajectory phase space, and provenance impact.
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
            {views.filter(item=>["synthesis","signals"].includes(view)?["synthesis","signals"].includes(item.key):["correlations","provenance"].includes(view)?["correlations","provenance"].includes(item.key):false).map((item) => {
              const Icon = item.icon;
              const active = view === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => go(item.key==="signals"||item.key==="synthesis"?"analysis":item.key==="provenance"?"correlations":item.key,"view="+item.key)}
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
          {onOpenDocs && (
            <button
              type="button"
              onClick={() => {
                const target: Record<AnalysisView, DocSectionId> = {
                  synthesis: "ontology",
                  signals: "signals",
                  "phase-space": "ontology",
                  correlations: "ontology",
                  provenance: "validation",
                  "simulation-lab": "simulation-lab",
                };
                onOpenDocs(target[view]);
              }}
              className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-3 w-3" />
              View Docs
            </button>
          )}
        </div>
      </div>
      <EpistemicLegend />

      {/* View 1: Comparative Synthesis */}
      {view === "synthesis" && (
        <div className="space-y-6">
          {specSummary && evSummary && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Population Dispersion (8D RMS)
                </div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  S={specSummary.within_group_dispersion.toFixed(3)}{" "}
                  <span className="text-teal-800">
                    · E={evSummary.within_group_dispersion.toFixed(3)}
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? genSummary.within_group_dispersion.toFixed(3) : "—"}
                  </span>
                  {multiAsiSummary && multiAsiSummary.count > 0 && (
                    <>
                      {" "}
                      <span className="text-violet-700">
                        · M={multiAsiSummary.within_group_dispersion.toFixed(3)}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Speculative, Evidence, Genetic & Multi-ASI spread
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Alignment Maturity Mean
                </div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  S={specSummary.avg_alignment_maturity.toFixed(2)}{" "}
                  <span className="text-teal-800">
                    · E={evSummary.avg_alignment_maturity.toFixed(2)}
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? genSummary.avg_alignment_maturity.toFixed(2) : "—"}
                  </span>
                  {multiAsiSummary && multiAsiSummary.count > 0 && (
                    <>
                      {" "}
                      <span className="text-violet-700">
                        · M={multiAsiSummary.avg_alignment_maturity.toFixed(2)}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Mean alignment maturity by method
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Mean Emergence Horizon
                </div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  S={specSummary.avg_horizon.toFixed(1)}y{" "}
                  <span className="text-teal-800">
                    · E={evSummary.avg_horizon.toFixed(1)}y
                  </span>{" "}
                  <span className="text-amber-700">
                    · G={genSummary && genSummary.count > 0 ? `${genSummary.avg_horizon.toFixed(1)}y` : "—"}
                  </span>
                  {multiAsiSummary && multiAsiSummary.count > 0 && (
                    <>
                      {" "}
                      <span className="text-violet-700">
                        · M={multiAsiSummary.avg_horizon.toFixed(1)}y
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Mean horizon years by method
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  Validated AI/AGI/ASI Trends
                </div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-teal-800">
                  {suite?.totals.validated_trends ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Across {suite?.signal_analysis.source_breakdown.length ?? 0} active sources
                </div>
              </div>
            </div>
          )}

          {cohortTiers && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Central Tendency vs. Optimizer Stress-Test Frontier
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {cohortTiers.selection_disclosure}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {cohortTiers.central_tendency.count + cohortTiers.stress_test_frontier.count} total runs
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {[
                  {
                    tier: cohortTiers.central_tendency,
                    accent: "border-slate-200 bg-slate-50",
                    titleColor: "text-slate-900",
                    subtitle: "Neutral Priors (Speculative + Evidence-Based)",
                  },
                  {
                    tier: cohortTiers.stress_test_frontier,
                    accent: "border-amber-200 bg-amber-50/50",
                    titleColor: "text-amber-900",
                    subtitle: "Optimizer & Equilibrium Stress-Tests (Genetic + Multi-ASI)",
                  },
                ].map(({ tier, accent, titleColor, subtitle }) => (
                  <div key={tier.label} className={`rounded border p-4 ${accent}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className={`text-xs font-semibold ${titleColor}`}>{tier.label}</div>
                        <div className="text-[11px] text-slate-500">{subtitle}</div>
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-800">
                        n={tier.count} · n_eff={tier.n_eff.toFixed(1)} · div={tier.diversity_ratio.toFixed(2)}
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-200/80 pt-2.5 font-mono text-[11px] tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-500">Horizon</div>
                        <div className="font-semibold text-slate-900">{tier.avg_horizon.toFixed(1)}y</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">Align</div>
                        <div className="font-semibold text-slate-900">{tier.avg_alignment_maturity.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">Deception</div>
                        <div className="font-semibold text-slate-900">{tier.avg_deception_risk.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">Decisive</div>
                        <div className="font-semibold text-slate-900">{tier.avg_decisiveness.toFixed(2)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rqBalance && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Seven-Question Ontology Coverage &amp; Balance
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Tracks how signals and scenarios map to the 7 core research questions; unmapped noise stays quarantined.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-700">
                  <span>
                    Balance{" "}
                    <strong className="text-slate-900">
                      {rqBalance.balance_score_pct.toFixed(0)}%
                    </strong>
                  </span>
                  <span>
                    Signals {rqBalance.mapped_signals}/{rqBalance.total_signals} mapped
                    {rqBalance.quarantined_signals > 0 && (
                      <span className="ml-1 text-amber-700">
                        ({rqBalance.quarantined_signals} quarantined)
                      </span>
                    )}
                  </span>
                  <span>
                    Scenarios {rqBalance.mapped_scenarios}/{rqBalance.total_scenarios} mapped
                    {rqBalance.quarantined_scenarios > 0 && (
                      <span className="ml-1 text-amber-700">
                        ({rqBalance.quarantined_scenarios} quarantined)
                      </span>
                    )}
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">RQ</th>
                      <th className="py-2 pr-3">Focus</th>
                      <th className="py-2 pr-3 text-right">Signals</th>
                      <th className="py-2 pr-3 text-right">Scenarios</th>
                      <th className="py-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rqBalance.rows.map((row) => {
                      const statusClass =
                        row.coverage_status === "balanced"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : row.coverage_status === "thin"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-red-50 text-red-700 border-red-200";
                      return (
                        <tr key={row.id} className="align-top">
                          <td className="py-2 pr-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {row.code}
                          </td>
                          <td className="py-2 pr-3">
                            <div className="font-medium text-slate-900">{row.label}</div>
                            <div className="text-[11px] text-slate-500">{row.question}</div>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                            {row.signals_count}{" "}
                            <span className="text-[10px] text-slate-400">
                              ({row.signals_share_pct.toFixed(0)}%)
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                            {row.scenarios_count}{" "}
                            <span className="text-[10px] text-slate-400">
                              ({row.scenarios_share_pct.toFixed(0)}%)
                            </span>
                          </td>
                          <td className="py-2 text-right whitespace-nowrap">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${statusClass}`}
                            >
                              {row.coverage_status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="mb-4 text-sm font-semibold text-slate-900">
              Ontology Radar Profile (Speculative · Evidence-Based · Genetic · Multi-ASI Means)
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
                  multi_asi: multiAsiSummary?.count ?? 0,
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
                      <th className="px-4 py-2.5 font-medium">Scenarios (n_eff)</th>
                      <th className="px-4 py-2.5 font-medium">Well-Formed</th>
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
                    {(["speculative", "evidence_based", "genetic", "multi_asi"] as const).map((method) => {
                      const suiteRow = suite?.scenario_analysis.method_summary[method];
                      const compRow = comparative?.by_method[method];
                      const count = suiteRow?.count ?? compRow?.count ?? 0;
                      const nEff = suiteRow?.n_eff ?? count;
                      const lowSample = suiteRow?.low_sample_warning ?? (count > 0 && nEff < 10);
                      const empty = count === 0;
                      return (
                        <tr key={method} className="hover:bg-slate-50">
                          <td
                            className={`px-4 py-3 font-semibold ${
                              method === "evidence_based"
                                ? "text-teal-800"
                                : method === "genetic"
                                  ? "text-amber-700"
                                  : method === "multi_asi"
                                    ? "text-violet-700"
                                    : "text-slate-900"
                            }`}
                          >
                            {method}
                          </td>
                          <td className="px-4 py-3">
                            {count}{" "}
                            {!empty && (
                              <span
                                className={
                                  lowSample
                                    ? "font-semibold text-amber-700"
                                    : "text-slate-500"
                                }
                              >
                                (n_eff={nEff.toFixed(1)} · div=
                                {(
                                  suiteRow?.diversity_ratio ?? nEff / Math.max(1, count)
                                ).toFixed(2)}
                                {lowSample ? " <10" : ""})
                              </span>
                            )}
                          </td>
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
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  10-Dimension Distribution Statistics (Mean · Bootstrap 95% CI · SD · Min–Max)
                </h3>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  30D Gower n_eff + seeded percentile bootstrap intervals
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Dimension</th>
                      <th className="px-3 py-2 font-medium">All Mean (SD · 95% Boot CI)</th>
                      <th className="px-3 py-2 font-medium">Speculative Mean (Min–Max)</th>
                      <th className="px-3 py-2 font-medium">Evidence Mean (Min–Max)</th>
                      <th className="px-3 py-2 font-medium">Genetic Mean (Min–Max)</th>
                      {(multiAsiSummary?.count ?? 0) > 0 && (
                        <th className="px-3 py-2 font-medium">Multi-ASI Mean (Min–Max)</th>
                      )}
                      <th className="px-3 py-2 font-medium">Ev − Spec Shift</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {suite.scenario_analysis.parameter_profiles.map((row) => {
                      const shift = row.evidence_based.mean - row.speculative.mean;
                      const evN = Math.max(1, row.evidence_based.n_eff ?? evSummary?.n_eff ?? evSummary?.count ?? 1);
                      const specN = Math.max(1, row.speculative.n_eff ?? specSummary?.n_eff ?? specSummary?.count ?? 1);
                      const diffCi = 1.96 * Math.sqrt((row.evidence_based.std_dev ** 2) / evN + (row.speculative.std_dev ** 2) / specN);
                      const hasGen = (genSummary?.count ?? 0) > 0;
                      const hasMultiAsi = (multiAsiSummary?.count ?? 0) > 0;
                      const ciBound =
                        typeof row.all.ci95_lower === "number" &&
                        typeof row.all.ci95_upper === "number"
                          ? ` · [${row.all.ci95_lower.toFixed(2)}, ${row.all.ci95_upper.toFixed(2)}]`
                          : typeof row.all.ci95_halfwidth === "number"
                          ? ` · ±${row.all.ci95_halfwidth.toFixed(2)}`
                          : "";
                      return (
                        <tr key={row.key} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-sans font-medium text-slate-900">
                            {row.label}{" "}
                            <span className="font-mono text-[10px] text-slate-400">
                              ({row.unit})
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.all.mean.toFixed(2)} ({row.all.std_dev.toFixed(2)}
                            {ciBound})
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.speculative.mean.toFixed(2)} ({row.speculative.min.toFixed(2)}–
                            {row.speculative.max.toFixed(2)})
                          </td>
                          <td className="px-3 py-2 text-teal-800">
                            {row.evidence_based.mean.toFixed(2)} (
                            {row.evidence_based.min.toFixed(2)}–
                            {row.evidence_based.max.toFixed(2)})
                          </td>
                          <td className="px-3 py-2 text-amber-700">
                            {hasGen
                              ? `${row.genetic.mean.toFixed(2)} (${row.genetic.min.toFixed(2)}–${row.genetic.max.toFixed(2)})`
                              : "—"}
                          </td>
                          {hasMultiAsi && (
                            <td className="px-3 py-2 text-violet-700">
                              {row.multi_asi
                                ? `${row.multi_asi.mean.toFixed(2)} (${row.multi_asi.min.toFixed(2)}–${row.multi_asi.max.toFixed(2)})`
                                : "—"}
                            </td>
                          )}
                          <td
                            className={`px-3 py-2 font-semibold ${
                              shift >= 0 ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {shift >= 0 ? "+" : ""}
                            {shift.toFixed(2)} ±{diffCi.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {suite?.empirical_layer && (
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Empirical Grounding Layer Adequacy &amp; Quantitative Panel Ingestion
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {suite.empirical_layer.note}
                  </p>
                </div>
                <span
                  className={`border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                    suite.empirical_layer.summary_status === "adequate"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : suite.empirical_layer.summary_status === "partial"
                      ? "border-teal-300 bg-teal-50 text-teal-900"
                      : "border-amber-300 bg-amber-50 text-amber-800"
                  }`}
                >
                  status={suite.empirical_layer.summary_status} ·{" "}
                  {suite.empirical_layer.verified_observations_count ??
                    activeObservations.filter((o) => o.data_origin === "verified_external").length}{" "}
                  verified
                  {(suite.empirical_layer.illustrative_seed_count ?? 0) > 0
                    ? ` · ${suite.empirical_layer.illustrative_seed_count} seed`
                    : ""}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                {suite.empirical_layer.indicators.map((ind) => (
                  <div
                    key={ind.id}
                    className="rounded border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-900">{ind.name}</span>
                      <span
                        className={`font-mono text-[10.5px] font-semibold shrink-0 ${
                          ind.adequacy === "adequate"
                            ? "text-emerald-700"
                            : ind.adequacy === "partial"
                            ? "text-teal-800"
                            : "text-amber-700"
                        }`}
                      >
                        {ind.adequacy}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-700">
                      n={ind.observation_count ?? 0} · dates={ind.distinct_dates ?? 0}
                      {ind.date_range ? ` · range=${ind.date_range}` : ""}
                      {ind.latest_value !== null && ind.latest_value !== undefined
                        ? ` · latest=${ind.latest_value} (${ind.latest_date})`
                        : ""}
                    </div>
                    {ind.missing_to_adequacy && (
                      <div className="mt-0.5 font-mono text-[10.5px] font-medium text-slate-800">
                        {ind.missing_to_adequacy}
                      </div>
                    )}
                    <div className="mt-1 text-[11px] leading-relaxed text-slate-600">
                      {ind.reason}
                    </div>
                  </div>
                ))}
              </div>

              {/* Log real quantitative observation */}
              <form
                onSubmit={handleAddObservation}
                className="grid grid-cols-1 gap-2.5 rounded border border-slate-200 bg-slate-50 p-3 text-xs md:grid-cols-12"
              >
                <div className="md:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Indicator
                  </label>
                  <select
                    value={obsIndicatorId}
                    onChange={(e) => setObsIndicatorId(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    {suite.empirical_layer.indicators.map((ind) => (
                      <option key={ind.id} value={ind.id}>
                        {ind.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={obsDate}
                    onChange={(e) => setObsDate(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Value ({INDICATOR_UNITS[obsIndicatorId] ?? "unit"})
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={obsValue}
                    onChange={(e) => setObsValue(e.target.value)}
                    placeholder="e.g. 0.42"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Source (e.g., Epoch / BLS / METR)
                  </label>
                  <input
                    type="text"
                    required
                    value={obsSourceName}
                    onChange={(e) => setObsSourceName(e.target.value)}
                    placeholder="Citation or dataset"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-end md:col-span-2">
                  <button
                    type="submit"
                    disabled={savingObs}
                    className="inline-flex w-full items-center justify-center gap-1 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {savingObs ? "Saving..." : "Log Observation"}
                  </button>
                </div>
                <div className="md:col-span-5">
                  <input
                    type="url"
                    value={obsSourceUrl}
                    onChange={(e) => setObsSourceUrl(e.target.value)}
                    placeholder="Optional source URL (https://...)"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-mono"
                  />
                </div>
                <div className="md:col-span-5">
                  <input
                    type="text"
                    value={obsNote}
                    onChange={(e) => setObsNote(e.target.value)}
                    placeholder="Optional measurement methodology or coverage note"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 md:col-span-2">
                  <input
                    ref={obsImportInputRef}
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={handleImportObservations}
                    className="hidden"
                    aria-label="Import quantitative observations CSV or JSON"
                  />
                  <button
                    type="button"
                    onClick={() => obsImportInputRef.current?.click()}
                    disabled={importingObs}
                    title="CSV columns: indicator_id, observed_date, value, unit, source_name, source_url, note"
                    className="inline-flex w-full items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Upload className="h-3 w-3" />
                    {importingObs ? "Importing..." : "Import CSV/JSON"}
                  </button>
                </div>
                {obsStatus && (
                  <div className="md:col-span-12 text-[11px] text-emerald-700">{obsStatus}</div>
                )}
                {obsError && (
                  <div className="md:col-span-12 text-[11px] text-rose-700">{obsError}</div>
                )}
              </form>

              {activeObservations.length > 0 && (
                <div className="overflow-x-auto rounded border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Indicator</th>
                        <th className="px-3 py-2 font-medium">Value</th>
                        <th className="px-3 py-2 font-medium">Origin</th>
                        <th className="px-3 py-2 font-medium">Source &amp; Note</th>
                        <th className="px-3 py-2 text-right font-medium">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                      {activeObservations.map((obs) => {
                        const isSeed = obs.data_origin !== "verified_external";
                        return (
                        <tr key={obs.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                            {obs.observed_date}
                          </td>
                          <td className="px-3 py-2 font-sans font-medium text-slate-900">
                            {obs.indicator_id}
                          </td>
                          <td className="px-3 py-2 font-semibold text-teal-800">
                            {obs.value} <span className="font-normal text-slate-500">{obs.unit}</span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                                isSeed
                                  ? "border-amber-200 bg-amber-50 text-amber-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {isSeed ? "seed" : "verified"}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-sans text-slate-600">
                            <span className="font-medium text-slate-800">{obs.source_name}</span>
                            {obs.note ? ` — ${obs.note}` : ""}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteObservation(obs.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Delete observation"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-600 md:grid-cols-2">
                <div>
                  <span className="font-semibold text-slate-800">
                    Quantitative Claims ({suite.empirical_layer.claims.length}):
                  </span>{" "}
                  {suite.empirical_layer.claims
                    .map(
                      (c) =>
                        `${c.statement} [${c.adequacy}${
                          typeof c.observation_support === "number"
                            ? `, ${c.observation_support} obs`
                            : ""
                        }]`
                    )
                    .join(" · ")}
                </div>
                <div>
                  <span className="font-semibold text-slate-800">
                    Falsifiable Signposts ({suite.empirical_layer.signposts.length}):
                  </span>{" "}
                  {suite.empirical_layer.signposts
                    .map((sp) => `${sp.signpost} [${sp.status}]`)
                    .join(" · ")}
                </div>
              </div>
            </div>
          )}

          <EvaluationStatus />
          <HistoricalBacktest cards={activeScorecards}/>
          {/* Lightweight External Validity Layer: Foresight Scorecards & Brier Calibration */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <CheckSquare className="h-4 w-4 text-teal-700" />
                  External Validity &amp; Foresight Scorecards (Brier Calibration)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {suite?.external_validity?.note ??
                    "Dated falsifiable predictions paired with binary outcomes to measure out-of-sample calibration without claiming generative predictive certainty."}
                </p>
              </div>
              <div className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 border border-slate-200 bg-slate-50 px-2.5 py-1">
                {suite?.external_validity
                  ? `${suite.external_validity.prospective_resolved_count ?? suite.external_validity.resolved_count} prospective · ${suite.external_validity.open_count} open · ${
                      suite.external_validity.mean_brier_score !== null
                        ? `Brier=${suite.external_validity.mean_brier_score.toFixed(4)}${
                            suite.external_validity.brier_skill_score !== undefined &&
                            suite.external_validity.brier_skill_score !== null
                              ? ` · BSS=${suite.external_validity.brier_skill_score >= 0 ? "+" : ""}${suite.external_validity.brier_skill_score.toFixed(3)}`
                              : ""
                          }`
                        : "unscored"
                    }`
                  : `${activeScorecards.filter((c) => c.status === "resolved_yes" || c.status === "resolved_no").length} resolved · ${activeScorecards.length} total`}
              </div>
            </div>

            {(() => {
              const todayUtc = new Date().toISOString().slice(0, 10);
              const dueCards = activeScorecards
                .filter((c) => c.status === "open" && Boolean(c.target_date) && c.target_date.slice(0, 10) <= todayUtc)
                .sort((a, b) => a.target_date.localeCompare(b.target_date));
              if (dueCards.length === 0) return null;
              const earliest = dueCards[0].target_date.slice(0, 10);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <div>
                    <span className="font-semibold">
                      Due Forecast Resolutions: {dueCards.length} open {dueCards.length === 1 ? "scorecard" : "scorecards"}
                    </span>{" "}
                    <span className="text-amber-900">
                      reached target date on or before {todayUtc} (earliest: {earliest}). Record outcomes with a public source below.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => go("research-tools")}
                    className="rounded border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100"
                  >
                    Open Forecast Registry
                  </button>
                </div>
              );
            })()}

            <form
              onSubmit={handleAddScorecard}
              className="grid grid-cols-1 gap-2.5 rounded border border-slate-200 bg-slate-50 p-3 text-xs md:grid-cols-12"
            >
              <div className="md:col-span-5">
                <label className="mb-1 block text-[11px] font-medium text-slate-700">
                  Falsifiable Prediction Question
                </label>
                <input
                  type="text"
                  required
                  value={scQuestion}
                  onChange={(e) => setScQuestion(e.target.value)}
                  placeholder="e.g., By 2027-06, a frontier lab publishes verified weight-level deceptive eval benchmark?"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-slate-700">
                  Domain
                </label>
                <select
                  value={scDomain}
                  onChange={(e) => setScDomain(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="alignment_and_control">alignment_and_control</option>
                  <option value="ai_capability_progression">ai_capability_progression</option>
                  <option value="technological_development">technological_development</option>
                  <option value="governance_regime">governance_regime</option>
                  <option value="economic_transformation">economic_transformation</option>
                  <option value="geopolitical_competition">geopolitical_competition</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-slate-700">
                  Target Date
                </label>
                <input
                  type="date"
                  required
                  value={scTargetDate}
                  onChange={(e) => setScTargetDate(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="md:col-span-1">
                <label className="mb-1 block text-[11px] font-medium text-slate-700">
                  Prob
                </label>
                <input
                  type="number"
                  min="0.01"
                  max="0.99"
                  step="0.01"
                  required
                  value={scProb}
                  onChange={(e) => setScProb(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex items-end md:col-span-2">
                <button
                  type="submit"
                  disabled={savingSc}
                  className="inline-flex w-full items-center justify-center gap-1 rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingSc ? "Logging..." : "Pre-Register"}
                </button>
              </div>
              <div className="md:col-span-12">
                <input
                  type="text"
                  value={scCriteria}
                  onChange={(e) => setScCriteria(e.target.value)}
                  placeholder="Optional explicit resolution criteria & authoritative source (locked once resolved)"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px]"
                />
              </div>
              {scError && (
                <div className="md:col-span-12 text-[11px] text-rose-700">{scError}</div>
              )}
            </form>

            {suite?.external_validity?.calibration_bins &&
              (suite.external_validity.prospective_resolved_count ?? 0) > 0 && (
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 text-[11px] font-semibold text-slate-800">
                    Prospective Reliability Bins (Forecast Probability vs. Empirical Outcome Rate)
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px] tabular-nums sm:grid-cols-5">
                    {suite.external_validity.calibration_bins.map((bin) => (
                      <div
                        key={bin.label}
                        className="rounded border border-slate-200 bg-white px-2.5 py-1.5"
                      >
                        <div className="font-semibold text-slate-800">{bin.label}</div>
                        <div className="text-slate-500">n={bin.count}</div>
                        <div className="text-teal-800">
                          {bin.empirical_yes_rate !== null
                            ? `${Math.round(bin.empirical_yes_rate * 100)}% YES`
                            : "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {activeScorecards.length === 0 ? (
              <div className="rounded border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                No foresight scorecards logged yet (0 resolved · uncalibrated_baseline). Pre-register dated binary predictions above to build prospective calibration history over time.
              </div>
            ) : (
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Question &amp; Domain</th>
                      <th className="px-3 py-2 font-medium">Issued / Target</th>
                      <th className="px-3 py-2 font-medium">Forecast</th>
                      <th className="px-3 py-2 font-medium">Resolution Status</th>
                      <th className="px-3 py-2 font-medium">Brier</th>
                      <th className="px-3 py-2 text-right font-medium">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {activeScorecards.map((card) => {
                      const isLocked = card.status !== "open";
                      return (
                      <tr key={card.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{card.question}</div>
                          {!isLocked ? <input aria-label={"Resolution evidence for "+card.question}
                            placeholder="Optional resolution URL or DOI before locking" maxLength={500}
                            className="mt-2 w-full rounded border p-2 text-xs"
                            value={resolutionSources[card.id]??card.resolution_note??""}
                            onChange={e=>setResolutionSources({...resolutionSources,[card.id]:e.target.value})}/>
                            : <p className="break-all">{card.resolution_note}</p>}
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                            <span>{card.domain}</span>
                            {(() => {
                              const origin =
                                card.forecast_origin ??
                                (card.is_backfill ? "retrospective" : "imported");
                              const cls =
                                origin === "prospective"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : origin === "retrospective"
                                  ? "border-amber-200 bg-amber-50 text-amber-700"
                                  : "border-slate-200 bg-slate-100 text-slate-600";
                              return (
                                <span className={`rounded border px-1 py-0.5 uppercase ${cls}`}>
                                  {origin}
                                </span>
                              );
                            })()}
                            {card.resolution_criteria && (
                              <span className="font-sans text-slate-500">
                                · Criteria: {card.resolution_criteria}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {card.issued_date} → {card.target_date}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-teal-800">
                          {Math.round(card.forecast_prob * 100)}% ({card.forecast_prob.toFixed(2)})
                        </td>
                        <td className="px-3 py-2.5">
                          {isLocked ? (
                            <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700">
                              <Lock className="h-3 w-3 text-slate-500" />
                              {card.status}
                            </span>
                          ) : (
                            <select
                              value={card.status}
                              onChange={(e) =>
                                void handleResolveScorecard(
                                  card,
                                  e.target.value as ScorecardStatus
                                )
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                            >
                              <option value="open">open</option>
                              <option value="resolved_yes">resolved_yes</option>
                              <option value="resolved_no">resolved_no</option>
                              <option value="ambiguous">ambiguous</option>
                            </select>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700">
                          {typeof card.brier_score === "number"
                            ? card.brier_score.toFixed(4)
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteScorecard(card.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete scorecard"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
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
                    Signal Corpus &amp; Unique Events
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                    {sigSummary?.unique_event_count ?? sigSummary?.total_signals ?? suite.totals.signals}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      events ({sigSummary?.total_signals ?? suite.totals.signals} items)
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {sigSummary?.active_sources ?? suite.signal_analysis.source_breakdown.length} sources · mult {(sigSummary?.mean_source_multiplicity ?? 1).toFixed(2)}x (max {sigSummary?.max_source_multiplicity ?? 1}x)
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    High-Impact Quadrant
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-teal-800">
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

              {suite.signal_analysis.classifier_benchmark && (() => {
                const cb = suite.signal_analysis.classifier_benchmark;
                const gate = cb.ai_context_gate;
                const shortCol = (l: string) =>
                  l === "ai_capability"
                    ? "Cap"
                    : l === "alignment_and_safety"
                    ? "Align"
                    : l === "compute_and_hardware"
                    ? "Comp"
                    : l === "governance_and_policy"
                    ? "Gov"
                    : l === "geopolitics_and_security"
                    ? "Geo"
                    : l === "economic_and_labor"
                    ? "Econ"
                    : "Resid";
                return (
                  <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        External Multi-Label Classifier Evaluation ({cb.benchmark_name}, n={cb.total_cases})
                      </h3>
                      <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums text-slate-700">
                        <span>
                          Macro F1:{" "}
                          <strong className="text-teal-800">
                            {cb.macro_f1_pct}%
                            {cb.bootstrap_ci95
                              ? ` [${cb.bootstrap_ci95.macro_f1_pct[0]}–${cb.bootstrap_ci95.macro_f1_pct[1]}%]`
                              : ""}
                          </strong>
                        </span>
                        {cb.macro_f1_substantive_pct !== undefined && (
                          <span>
                            Subst. F1:{" "}
                            <strong className="text-slate-900">{cb.macro_f1_substantive_pct}%</strong>
                          </span>
                        )}
                        <span>
                          Micro F1:{" "}
                          <strong className="text-slate-900">{cb.micro_f1_pct ?? cb.macro_f1_pct}%</strong>
                        </span>
                        <span>
                          Primary Acc:{" "}
                          <strong className="text-slate-900">
                            {cb.primary_accuracy_pct ?? cb.overall_accuracy_pct}%
                          </strong>
                        </span>
                        {gate && (
                          <span>
                            AI-Gate FNR:{" "}
                            <strong className="text-amber-700">{gate.false_negative_rate_pct}%</strong>
                          </span>
                        )}
                        {cb.classifier_version && (
                          <span className="text-slate-500">
                            {cb.classifier_version} · {cb.classifier_sha256?.slice(0, 8) ?? "n/a"} · leak:{cb.leakage_audit?.status ?? "n/a"}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-slate-500">
                      Evaluated across {cb.total_cases} externally curated items ({cb.multi_label_cases ?? 0} multi-label) sampled from all 6 feed connectors. Legacy 24-item self-authored gold fixture is frozen and excluded from reporting.
                      {gate
                        ? ` AI-context gate: ${gate.true_positives}/${gate.ai_positive_count} AI items admitted (${gate.false_negatives} missed, FNR=${gate.false_negative_rate_pct}%); ${gate.true_negatives}/${gate.non_ai_count} non-AI items rejected (FPR=${gate.false_positive_rate_pct}%).`
                        : ""}
                    </p>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 font-mono text-[10px] uppercase text-slate-500">
                            <tr>
                              <th className="px-2.5 py-1.5">Class</th>
                              <th className="px-2 py-1.5 text-right">Supp</th>
                              <th className="px-2 py-1.5 text-right">Prec</th>
                              <th className="px-2 py-1.5 text-right">Rec</th>
                              <th className="px-2 py-1.5 text-right">F1</th>
                              <th className="px-2 py-1.5 text-right">Floor</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                            {cb.per_class.map((row) => (
                              <tr key={row.classification}>
                                <td className="px-2.5 py-1 font-sans text-slate-800">
                                  {row.classification}
                                </td>
                                <td className="px-2 py-1 text-right text-slate-600">{row.support}</td>
                                <td className="px-2 py-1 text-right text-slate-700">{row.precision_pct}%</td>
                                <td className="px-2 py-1 text-right text-slate-700">{row.recall_pct}%</td>
                                <td className="px-2 py-1 text-right font-semibold text-teal-800">
                                  {row.f1_pct}%
                                </td>
                                <td className="px-2 py-1 text-right text-slate-500">
                                  {row.f1_floor_pct != null ? `${row.f1_floor_pct}%` : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {cb.confusion_matrix && (
                        <div className="overflow-x-auto rounded border border-slate-200">
                          <table className="w-full text-right font-mono text-[10px] tabular-nums">
                            <thead className="bg-slate-50 text-slate-500">
                              <tr>
                                <th className="px-2 py-1.5 text-left">Exp \ Pred</th>
                                {cb.confusion_matrix.labels.map((l) => (
                                  <th key={l} className="px-1.5 py-1.5">
                                    {shortCol(l)}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {cb.confusion_matrix.matrix.map((row, rIdx) => {
                                const lbl = cb.confusion_matrix!.labels[rIdx];
                                return (
                                  <tr key={lbl}>
                                    <td className="px-2 py-1 text-left font-medium text-slate-700">
                                      {shortCol(lbl)}
                                    </td>
                                    {row.map((val, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className={`px-1.5 py-1 ${
                                          rIdx === cIdx && val > 0
                                            ? "bg-teal-50 font-semibold text-teal-900"
                                            : val > 0
                                            ? "text-amber-700"
                                            : "text-slate-300"
                                        }`}
                                      >
                                        {val}
                                      </td>
                                    ))}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Validated AI / AGI / ASI Thematic Trend Convergence
                  </h3>
                  {trendValAudit && (
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {trendValAudit.ontology_concepts_checked} concepts checked ·{" "}
                      {trendValAudit.rejected_candidate_count} rejected ·{" "}
                      {trendValAudit.is_overlapping
                        ? `multi-label overlapping shares sum to ${trendValAudit.total_mention_share_pct ?? "?"}%`
                        : "exclusive shares"}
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
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Source Diversity, Governance & Temporal Signal Velocity
                  </h3>
                  {suite.signal_analysis.source_governance && (
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {suite.signal_analysis.source_governance.independence_group_count} independence groups ·{" "}
                      {suite.signal_analysis.source_governance.reviewed_or_editorial_signals} editorial ·{" "}
                      {suite.signal_analysis.source_governance.preprint_or_community_signals} preprint/forum ·{" "}
                      {suite.signal_analysis.source_governance.unverified_or_crowd_signals} crowd
                    </span>
                  )}
                </div>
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
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Interactive Custom Scenario Phase Space (All 30 Parameters + Dot Size)
              </h3>
              {customPhaseSpace?.includeInReport && (
                <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-medium text-teal-800">
                  Added to PDF &amp; Preview Report
                </span>
              )}
            </div>
            {!suite ? (
              <div className="text-xs text-slate-500">Loading scenario phase space...</div>
            ) : (
              <ScenarioPhaseSpaceScatter
                points={suite.scenario_analysis.phase_space_points}
                customConfig={customPhaseSpace}
                onCustomConfigChange={onCustomPhaseSpaceChange}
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
                  8×8 Generated Parameter Correlations (Pooled & Within-Method)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pearson linear correlations (r ∈ [−1.00, +1.00]) reflect generator constraints and selection pressures within and across methods, not universal causal laws.
                </p>
              </div>
            </div>
            {!suite ? (
              <div className="text-xs text-slate-500">Computing correlations...</div>
            ) : (
              <CorrelationMatrixHeatmap
                matrix={suite.scenario_analysis.correlation_matrix}
                matrices={suite.scenario_analysis.correlation_matrices}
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
          <EvidenceSnapshotDiffPanel signals={signals ?? []} />
          {reportData && (
            <RobustFindingsCard
              findings={assessRobustFindings({ report: reportData })}
            />
          )}
          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-slate-900">
                Signal Provenance Concentration & Non-Mock Calibration Benchmarks
              </h3>
              <ProvenanceAndCalibrationCharts
                provenanceImpact={suite.scenario_analysis.provenance_impact}
                provenanceConcentration={suite.scenario_analysis.provenance_concentration}
                calibrationSeries={suite.scenario_analysis.calibration_series}
                calibrationSummary={suite.scenario_analysis.calibration_summary}
              />
            </div>
          )}

          {suite && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Live 3-Stage Schema & Consistency Well-Formedness Audit
                </h3>
                {suite.scenario_analysis.validation_disclosure && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-600">
                    raw 1st-pass{" "}
                    {suite.scenario_analysis.validation_disclosure.raw_first_pass_rate_pct ??
                      suite.scenario_analysis.validation_disclosure.well_formed_rate_pct}
                    % · post-repair{" "}
                    {suite.scenario_analysis.validation_disclosure.post_repair_pass_rate_pct ??
                      suite.scenario_analysis.validation_disclosure.well_formed_rate_pct}
                    % · {suite.scenario_analysis.validation_disclosure.rejection_rate_pct}% unresolved ·{" "}
                    {suite.scenario_analysis.validation_disclosure.metadata_repairs_applied ?? 0}m/
                    {suite.scenario_analysis.validation_disclosure.substantive_repairs_applied ?? 0}s rep
                  </span>
                )}
              </div>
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
                        {st.pass_rate}% well-formed
                      </span>
                    </div>
                    <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-600">
                      {st.passed}/{st.checks} checks · {st.errors} errors ·{" "}
                      {st.warnings} warnings
                    </div>
                  </div>
                ))}
              </div>
              {suite.scenario_analysis.validation_disclosure && (
                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 text-[11px] text-slate-600 md:grid-cols-2">
                  <div>
                    <div className="font-semibold text-slate-800">
                      What Validators Enforce
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {suite.scenario_analysis.validation_disclosure.checks_enforced.map(
                        (item) => (
                          <li key={item}>{item}</li>
                        )
                      )}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-800">
                      Known Blind Spots (Cannot Guarantee)
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {suite.scenario_analysis.validation_disclosure.blind_spots.map(
                        (item) => (
                          <li key={item}>{item}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileCheck2 className="h-4 w-4 text-teal-700" />
                Historical Calibration Reports ({reports.length})
              </h3>
              <span className="text-xs text-slate-500">
                Loaded from reports/*.json (mock fixture runs separated in weighted summary)
              </span>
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
                        <td className="px-3 py-2.5 text-teal-800">{rep.model}</td>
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

      {/* View 6: Simulation Lab */}
      <Panel active={view === "simulation-lab"}>
        <SimulationLabPanel onSelectScenario={onSelectScenario} onOpenDocs={onOpenDocs} />
      </Panel>
    </div>
  );
}
