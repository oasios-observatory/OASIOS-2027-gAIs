import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ModuleErrorBoundary, Panel, PanelFallback } from "./components/Panel";
import { enrichSignalsForPhaseSpace } from "./utils/signalPhaseSpaceCatalog";
import { workflows, go, routeHref, useRoute } from "./utils/workflow";
import { onAuthStateChanged, type User } from "firebase/auth";
import { LogIn, X } from "lucide-react";
import { WorkspaceHeader } from "./components/WorkspaceHeader";
import { OverviewTab } from "./components/OverviewTab";
import { GuidedPathBanner } from "./components/GuidedPathBanner";
import type { DocSectionId } from "./components/DocumentationTab";
import { auth, signInWithGoogle, signOutUser } from "./firebaseAuth";
import {
  loadGuidedState,
  saveGuidedState,
  type ActiveGuidedState,
  type GuidedPathId,
} from "./utils/guidedPaths";
import {
  destinationForView,
  getUnsavedEntries,
  hasUnsavedEdits,
  nextActionForView,
  shortPurposeForView,
  subscribeUnsaved,
  type PreviousContext,
} from "./utils/researchWorkspace";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";

const Comparison = lazy(() => import("./components/TrajectoryComparison"));
const Discovery = lazy(() =>
  import("./components/Discovery").then((m) => ({ default: m.Discovery })),
);
const GatePanel = lazy(() =>
  import("./components/GatePanel").then((m) => ({ default: m.GatePanel })),
);
const DatabaseTransferPanel = lazy(() =>
  import("./components/DatabaseTransferPanel").then((m) => ({
    default: m.DatabaseTransferPanel,
  })),
);
const SourceGovernancePanel = lazy(() =>
  import("./components/SourceGovernancePanel").then((m) => ({
    default: m.SourceGovernancePanel,
  })),
);
const TimeSeriesResearchPanel = lazy(() =>
  import("./components/TimeSeriesResearchPanel").then((m) => ({
    default: m.TimeSeriesResearchPanel,
  })),
);
const ResearchToolsPanel = lazy(() =>
  import("./components/ResearchToolsPanel").then((m) => ({
    default: m.ResearchToolsPanel,
  })),
);
const DvlWorkbenchPanel = lazy(() =>
  import("./components/DvlWorkbenchPanel").then((m) => ({
    default: m.DvlWorkbenchPanel,
  })),
);
const PossibilityMapPanel = lazy(() =>
  import("./components/PossibilityMapPanel").then((m) => ({
    default: m.PossibilityMapPanel,
  })),
);
const SignalPhaseSpaceChart = lazy(() =>
  import("./components/charts/SignalVisualizations").then((m) => ({
    default: m.SignalPhaseSpaceChart,
  })),
);
const AnalysisTab = lazy(() =>
  import("./components/AnalysisTab").then((m) => ({ default: m.AnalysisTab })),
);
const ControlledScenarioTab = lazy(() =>
  import("./components/ControlledScenarioTab").then((m) => ({
    default: m.ControlledScenarioTab,
  })),
);
const OntologyLabTab = lazy(() =>
  import("./components/OntologyLabTab").then((m) => ({
    default: m.OntologyLabTab,
  })),
);
const DocumentationTab = lazy(() =>
  import("./components/DocumentationTab").then((m) => ({
    default: m.DocumentationTab,
  })),
);
const EvolutionTab = lazy(() =>
  import("./components/EvolutionTab").then((m) => ({ default: m.EvolutionTab })),
);
const ExperimentsTab = lazy(() =>
  import("./components/ExperimentsTab").then((m) => ({
    default: m.ExperimentsTab,
  })),
);
const MultiAsiTab = lazy(() =>
  import("./components/MultiAsiTab").then((m) => ({ default: m.MultiAsiTab })),
);
const PdfReportTab = lazy(() =>
  import("./components/PdfReportTab").then((m) => ({ default: m.PdfReportTab })),
);
const ScenariosTab = lazy(() =>
  import("./components/ScenariosTab").then((m) => ({ default: m.ScenariosTab })),
);
const SignalsTab = lazy(() =>
  import("./components/SignalsTab").then((m) => ({ default: m.SignalsTab })),
);
import {
  isFirestoreQuotaError,
  loadOrBootstrapWorkspace,
  syncPullCloudToLocal,
  syncPushLocalToCloud,
  type ParameterSetDoc,
  type WorkspaceSnapshot,
} from "./services/firestoreOasios";
import {
  emitStorageNotice,
  getCachedLocalWorkspaceMeta,
  getStorageMode,
  setStorageMode,
  subscribeStorageNotice,
  type StorageMode,
  type StorageNotice,
} from "./services/localWorkspaceStore";
import type {
  AnalysisSuiteData,
  CalibrationReport,
  CustomPhaseSpaceConfig,
  ExperimentSummary,
  FeedSourceItem,
  ForesightScorecard,
  QuantitativeObservation,
  ScenarioItem,
  SignalItem,
  SignalTrend,
  TrendValidationSummary,
  ValidationRecord,
} from "./types";
import { CUSTOM_PHASE_SPACE_STORAGE_KEY, loadStoredCustomPhaseSpaceConfig } from "./utils/phaseSpaceCatalog";
import type { ReportDataPayload } from "./utils/reportAnalytics";

type TabKey =
  | "overview"
  | "experiments"
  | "scenarios"
  | "multi-asi"
  | "controlled"
  | "ontology-lab"
  | "signals"
  | "analysis"
  | "pdf-reports"
  | "evolution"
  | "docs";

function buildOverviewFromSnapshot(snapshot: WorkspaceSnapshot): Parameters<typeof OverviewTab>[0]["data"] {
  const { experiments, parameterSets, scenarios, signals } = snapshot;
  const validatedCount = scenarios.filter((s) => s.status === "validated").length;
  const rejectedCount = scenarios.filter((s) => s.status === "rejected").length;

  const methodCounts: Record<string, number> = {
    speculative: 0,
    evidence_based: 0,
    genetic: 0,
    multi_asi: 0,
    controlled: 0,
  };
  const tagCounts = new Map<string, number>();
  let provenanceLinks = 0;

  for (const s of scenarios) {
    methodCounts[s.generation_method] = (methodCounts[s.generation_method] ?? 0) + 1;
    provenanceLinks += s.linked_signals?.length ?? 0;
    for (const tag of s.assembled_data.scenario.regime_tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  const classificationCounts = new Map<string, number>();
  for (const sig of signals) {
    classificationCounts.set(sig.classification, (classificationCounts.get(sig.classification) ?? 0) + 1);
  }

  return {
    totals: {
      experiments: experiments.length,
      parameter_sets: parameterSets.length,
      scenarios: scenarios.length,
      validated_scenarios: validatedCount,
      rejected_scenarios: rejectedCount,
      signals: signals.length,
      provenance_links: provenanceLinks,
    },
    method_breakdown: methodCounts,
    regime_tag_frequency: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count),
    signal_classifications: [...classificationCounts.entries()]
      .map(([classification, count]) => ({ classification, count }))
      .sort((a, b) => b.count - a.count),
    recent_experiments: [...experiments]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 6),
    recent_scenarios: [...scenarios].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6),
  };
}

export function App() {
  const { view, group, query } = useRoute();
  useEffect(() => { window.scrollTo(0,0); }, [view]);
  const activeTab = group === "Analyze" ? "analysis" : view;
  const setActiveTab = (tab: TabKey) => go(tab);
  const [govOpen, setGovOpen] = useState(true);
  const [prevContext, setPrevContext] = useState<PreviousContext | null>(null);
  const lastSeenRouteRef = useRef<PreviousContext | null>(null);
  const [pendingActionConfirm, setPendingActionConfirm] = useState<{
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [unsavedCount, setUnsavedCount] = useState(() => getUnsavedEntries().length);
  const signalMap = query.get("view") === "signals";
  const analysisView =
    view === "analysis"
      ? signalMap
        ? "signals"
        : "synthesis"
      : view === "correlations"
        ? query.get("view") === "provenance"
          ? "provenance"
          : "correlations"
        : view === "simulation-lab"
          ? "simulation-lab"
          : "phase-space";
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [isEphemeralPreview, setIsEphemeralPreview] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceSyncing, setWorkspaceSyncing] = useState(false);
  const [storageMode, setStorageModeState] = useState<StorageMode>(() => getStorageMode());
  const [pendingCloudSync, setPendingCloudSync] = useState(false);
  const [cloudSyncBusy, setCloudSyncBusy] = useState<"push" | "pull" | null>(null);
  const [storageNotice, setStorageNotice] = useState<StorageNotice | null>(null);

  const [overview, setOverview] = useState<null | Parameters<typeof OverviewTab>[0]["data"]>(null);
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);
  const [parameterSets, setParameterSets] = useState<ParameterSetDoc[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioItem[]>([]);
  const [validationRecords, setValidationRecords] = useState<ValidationRecord[]>([]);
  const [signals, setSignals] = useState<SignalItem[]>([]);
  const [feeds, setFeeds] = useState<FeedSourceItem[]>([]);
  const [trends, setTrends] = useState<SignalTrend[]>([]);
  const [trendValidation, setTrendValidation] = useState<TrendValidationSummary | null>(null);
  const [reports, setReports] = useState<CalibrationReport[]>([]);
  const [quantitativeObservations, setQuantitativeObservations] = useState<QuantitativeObservation[]>([]);
  const [foresightScorecards, setForesightScorecards] = useState<ForesightScorecard[]>([]);
  const [comparative, setComparative] = useState<Parameters<typeof AnalysisTab>[0]["comparative"]>(null);
  const [analysisSuite, setAnalysisSuite] = useState<AnalysisSuiteData | null>(null);
  const [reportData, setReportData] = useState<ReportDataPayload | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [sourceGovernanceOverrides, setSourceGovernanceOverrides] = useState<
    import("./types").SourceGovernanceOverride[]
  >([]);
  const [schemas, setSchemas] = useState<Parameters<typeof DocumentationTab>[0]["schemas"]>(null);

  const activeScope = `${user?.uid ?? "preview"}:${storageMode}`;
  const [guidedState, setGuidedState] = useState<ActiveGuidedState | null>(() =>
    loadGuidedState(`${auth.currentUser?.uid ?? "preview"}:${getStorageMode()}`),
  );

  useEffect(() => {
    setGuidedState(loadGuidedState(activeScope));
  }, [activeScope]);

  const updateGuidedState = useCallback(
    (next: ActiveGuidedState | null) => {
      setGuidedState(next);
      saveGuidedState(activeScope, next);
    },
    [activeScope],
  );

  const startGuidedPath = useCallback(
    (pathId: GuidedPathId) => {
      updateGuidedState({ pathId, stepIndex: 0, paused: false });
    },
    [updateGuidedState],
  );

  useEffect(() => {
    const sync = () => setUnsavedCount(getUnsavedEntries().length);
    const unsub = subscribeUnsaved(sync);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedEdits()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      unsub();
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  const currentHash = location.hash || "#/" + group.toLowerCase() + "/" + view;
  useEffect(() => {
    const dest = destinationForView(view);
    const current: PreviousContext = {
      view,
      label: dest.label,
      workspace: dest.workspace,
      hash: currentHash,
    };
    const prev = lastSeenRouteRef.current;
    if (prev && prev.hash !== current.hash) {
      if (prev.view !== current.view) {
        setPrevContext(prev);
      }
      lastSeenRouteRef.current = current;
    } else if (!prev) {
      lastSeenRouteRef.current = current;
    }
  }, [view, currentHash]);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const [experimentFilter, setExperimentFilter] = useState<string | null>(null);
  const [docTarget, setDocTarget] = useState<{
    section: DocSectionId;
    anchor?: string;
  } | null>(null);
  const [customPhaseSpace, setCustomPhaseSpace] = useState<CustomPhaseSpaceConfig>(() =>
    loadStoredCustomPhaseSpaceConfig(),
  );
  const openAnalysisSubView = (v: string) => go(v);
  const review = query.get("review");
  const reviewScope = review === "missing" || review === "rejected" || review === "validated" ? review : null;
  const expQuery = query.get("experiment");
  const scQuery = query.get("scenario");
  useEffect(() => {
    if (view === "scenarios") {
      setExperimentFilter(expQuery);
      if (scQuery) setSelectedScenarioId(scQuery);
    }
  }, [view, expQuery, scQuery]);
  const openDocs = useCallback((section: DocSectionId, anchor?: string) => {
    setDocTarget({ section, anchor });
    go("docs");
  }, []);

  const clearDocTarget = useCallback(() => {
    setDocTarget(null);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_PHASE_SPACE_STORAGE_KEY, JSON.stringify(customPhaseSpace));
    } catch {
      // Ignore storage quota errors
    }
  }, [customPhaseSpace]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { runtime?: { ephemeral?: boolean } } | null) => {
        if (!cancelled && typeof json?.runtime?.ephemeral === "boolean") {
          setIsEphemeralPreview(json.runtime.ephemeral);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return subscribeStorageNotice((notice) => {
      setStorageNotice(notice);
      setStorageModeState(getStorageMode());
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setWorkspaceError(null);
    setReportError(null);
    const activeUser = auth.currentUser;

    // Fetch static schemas if not loaded
    if (!schemas) {
      fetch("/api/schemas")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setSchemas(data);
        })
        .catch(() => undefined);
    }

    if (activeUser) {
      setWorkspaceSyncing(true);
      try {
        const snapshot = await loadOrBootstrapWorkspace(activeUser.uid);
        const localMeta = getCachedLocalWorkspaceMeta(activeUser.uid);
        setPendingCloudSync(Boolean(localMeta?.pendingCloudSync));
        setStorageModeState(getStorageMode());
        const obsList = snapshot.quantitativeObservations ?? [];
        const scCards = snapshot.foresightScorecards ?? [];
        const govOverrides = snapshot.sourceGovernanceOverrides ?? [];
        setExperiments(snapshot.experiments);
        setParameterSets(snapshot.parameterSets);
        setScenarios(snapshot.scenarios);
        setValidationRecords(snapshot.validationRecords);
        setSignals(snapshot.signals);
        setFeeds(snapshot.feeds);
        setReports(snapshot.calibrationReports);
        setQuantitativeObservations(obsList);
        setForesightScorecards(scCards);
        setSourceGovernanceOverrides(govOverrides);
        setOverview(buildOverviewFromSnapshot(snapshot));

        const [suiteRes, reportRes] = await Promise.all([
          fetch("/api/pipeline/analysis-suite", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              experiments: snapshot.experiments,
              scenarios: snapshot.scenarios,
              signals: snapshot.signals,
              validationRecords: snapshot.validationRecords,
              quantitativeObservations: obsList,
              foresightScorecards: scCards,
              sourceGovernanceOverrides: govOverrides,
            }),
          }),
          fetch("/api/pipeline/report-data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              experiments: snapshot.experiments,
              parameterSetsCount: snapshot.parameterSets.length,
              scenarios: snapshot.scenarios,
              signals: snapshot.signals,
              validationRecords: snapshot.validationRecords,
              quantitativeObservations: obsList,
              foresightScorecards: scCards,
              sourceGovernanceOverrides: govOverrides,
            }),
          }),
        ]);

        if (suiteRes.ok) {
          const suiteJson = (await suiteRes.json()) as {
            suite: AnalysisSuiteData;
            comparative: Parameters<typeof AnalysisTab>[0]["comparative"];
            calibration_reports?: CalibrationReport[];
          };
          setAnalysisSuite(suiteJson.suite);
          setComparative(suiteJson.comparative);
          setTrends(suiteJson.suite.signal_analysis.trends ?? []);
          setTrendValidation(suiteJson.suite.signal_analysis.trend_validation ?? null);
          if (suiteJson.calibration_reports) {
            setReports(suiteJson.calibration_reports);
          }
        }
        if (reportRes.ok) {
          setReportData((await reportRes.json()) as ReportDataPayload);
          setReportError(null);
        } else {
          let detail = `HTTP ${reportRes.status}`;
          try {
            const errJson = (await reportRes.json()) as { error?: string };
            if (errJson?.error) detail = `${detail}: ${errJson.error}`;
          } catch {
            // Keep HTTP status fallback
          }
          setReportError(detail);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unable to load your persistent Firestore workspace.";
        setWorkspaceError(message);
        setReportError(message);
      } finally {
        setWorkspaceSyncing(false);
      }
      return;
    }

    // Signed-out preview mode (ephemeral server baseline)
    const [ovRes, expRes, scRes, sigRes, feedRes, govRes, repRes, compRes, suiteRes, reportRes] =
      await Promise.all([
        fetch("/api/overview"),
        fetch("/api/experiments"),
        fetch("/api/scenarios"),
        fetch("/api/signals?limit=500"),
        fetch("/api/signals/feeds"),
        fetch("/api/signals/governance"),
        fetch("/api/reports"),
        fetch("/api/analysis/comparative"),
        fetch("/api/analysis/suite"),
        fetch("/api/report-data"),
      ]);

    if (ovRes.ok) setOverview(await ovRes.json());
    if (expRes.ok) {
      const json = await expRes.json();
      setExperiments(json.experiments ?? []);
    }
    if (scRes.ok) {
      const json = await scRes.json();
      setScenarios(json.scenarios ?? []);
    }
    if (sigRes.ok) {
      const json = await sigRes.json();
      setSignals(json.signals ?? []);
      setTrends(json.trends ?? []);
      setTrendValidation(json.trend_validation ?? null);
    }
    if (feedRes.ok) {
      const json = await feedRes.json();
      setFeeds(json.feeds ?? []);
    }
    if (govRes.ok) {
      const json = await govRes.json();
      setSourceGovernanceOverrides(json.overrides ?? []);
    }
    if (repRes.ok) {
      const json = await repRes.json();
      setReports(json.reports ?? []);
    }
    if (compRes.ok) {
      setComparative(await compRes.json());
    }
    if (suiteRes.ok) {
      const suiteJson = (await suiteRes.json()) as AnalysisSuiteData;
      setAnalysisSuite(suiteJson);
      setQuantitativeObservations(suiteJson.quantitative_observations ?? []);
      setForesightScorecards(suiteJson.external_validity?.scorecards ?? []);
    }
    if (reportRes.ok) {
      setReportData(await reportRes.json());
      setReportError(null);
    } else {
      let detail = `HTTP ${reportRes.status}`;
      try {
        const errJson = (await reportRes.json()) as { error?: string };
        if (errJson?.error) detail = `${detail}: ${errJson.error}`;
      } catch {
        // Keep HTTP status fallback
      }
      setReportError(detail);
    }
  }, [schemas]);

  useEffect(() => {
    if (!authReady) return;
    void refreshAll();
  }, [authReady, user, refreshAll]);

  async function handleSignIn() {
    setAuthBusy(true);
    setWorkspaceError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : "Google sign-in was cancelled or failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    setAuthBusy(true);
    setWorkspaceError(null);
    try {
      await signOutUser();
      setParameterSets([]);
      setValidationRecords([]);
      setQuantitativeObservations([]);
      setForesightScorecards([]);
      setSourceGovernanceOverrides([]);
      setPendingCloudSync(false);
    } finally {
      setAuthBusy(false);
    }
  }

  function handleToggleStorageMode(next: StorageMode) {
    setStorageMode(next);
    setStorageModeState(next);
    emitStorageNotice({
      level: "info",
      message:
        next === "local"
          ? "Local-First mode enabled: all reads and writes stay in this browser with zero Firestore calls."
          : "Cloud Sync mode enabled: changes save locally first and mirror to Firestore. Use Local-First whenever you want to preserve quota.",
    });
  }

  async function handlePushToCloud() {
    if (!user || cloudSyncBusy) return;
    setCloudSyncBusy("push");
    setWorkspaceError(null);
    try {
      await syncPushLocalToCloud(user.uid);
      const localMeta = getCachedLocalWorkspaceMeta(user.uid);
      setPendingCloudSync(Boolean(localMeta?.pendingCloudSync));
    } catch (err) {
      if (!isFirestoreQuotaError(err)) {
        emitStorageNotice({
          level: "error",
          message:
            err instanceof Error
              ? `Cloud push failed: ${err.message}`
              : "Cloud push failed. Your local workspace is unchanged.",
        });
      }
    } finally {
      setCloudSyncBusy(null);
      setStorageModeState(getStorageMode());
    }
  }

  async function handlePullFromCloud() {
    if (!user || cloudSyncBusy) return;
    setCloudSyncBusy("pull");
    setWorkspaceError(null);
    try {
      await syncPullCloudToLocal(user.uid);
      setPendingCloudSync(false);
      await refreshAll();
    } catch (err) {
      if (!isFirestoreQuotaError(err)) {
        emitStorageNotice({
          level: "error",
          message:
            err instanceof Error
              ? `Cloud pull failed: ${err.message}`
              : "Cloud pull failed. Your local workspace is unchanged.",
        });
      }
    } finally {
      setCloudSyncBusy(null);
      setStorageModeState(getStorageMode());
    }
  }

  const currentLabel = Object.entries(workflows[group]).find(([k]) => k === view)?.[1];
  const detailGuide =
    view === "controlled"
      ? (query.get("mode") ?? "presets")
      : view === "phase-space" && signalMap
        ? "signal-map"
        : view === "correlations" && query.get("view") === "provenance"
          ? "provenance"
          : view === "analysis" && signalMap
            ? "signal-analysis"
            : null;
  const detailMap: Record<string, string> = {
    presets: "Presets",
    manual: "Manual",
    interpolation: "Interpolation",
    ladder: "One-Factor Ladder",
    paired_diff: "Paired Diff",
    "signal-map": "Signal Phase Space",
    provenance: "Provenance",
    "signal-analysis": "Signal Analysis",
  };
  const focus = detailGuide && Object.hasOwn(detailMap, detailGuide) ? detailGuide : null;

  const confirmIfUnsaved = (message: string, action: () => void) => {
    if (hasUnsavedEdits()) {
      setPendingActionConfirm({ message, onConfirm: action });
      return;
    }
    action();
  };

  const currentDest = destinationForView(view);
  const nextAction = nextActionForView(view);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <WorkspaceHeader
        key={(user?.uid ?? "preview") + storageMode}
        view={view}
        scope={activeScope}
        experiments={experiments}
        scenarios={scenarios}
        signals={signals}
        cloud={!!user && storageMode === "cloud"}
        syncing={workspaceSyncing}
        docs={focus ? detailMap[focus] : currentLabel ?? view}
        openGuide={() =>
          view === "discovery"
            ? go("docs", "guide=intelligence")
            : openDocs("workflow", "guide-" + (focus ?? view))
        }
      />
      <main id="main-workspace" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {pendingActionConfirm && (
          <div
            role="alertdialog"
            aria-label="Unsaved edits confirmation"
            className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <span>{pendingActionConfirm.message}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingActionConfirm(null)}
                className="rounded border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = pendingActionConfirm.onConfirm;
                  setPendingActionConfirm(null);
                  fn();
                }}
                className="rounded bg-amber-700 px-2.5 py-1 font-medium text-white hover:bg-amber-800 cursor-pointer"
              >
                Continue anyway
              </button>
            </div>
          </div>
        )}

        {view !== "overview" && (
          <div className="obs-context-strip no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#c7d4e1] bg-white px-3.5 py-2 text-xs text-[#334e68] shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {prevContext && prevContext.view !== view && (
                <a
                  href={prevContext.hash}
                  className="inline-flex items-center gap-1 rounded border border-[#b8c7d6] bg-[#eef3f8] px-2 py-0.5 font-semibold text-[#102a43] transition-colors hover:bg-[#e1eaf3] shrink-0"
                >
                  <ArrowLeft size={12} aria-hidden="true" />
                  Back to {prevContext.label}
                </a>
              )}
              <span className="inline-flex items-center gap-1 text-[#475569]">
                <span className="font-medium text-[#334e68]">{currentDest.workspace}</span>
                <ChevronRight size={13} aria-hidden="true" className="text-[#076d70]" />
                <strong className="font-semibold text-[#0c2336]">{currentDest.label}</strong>
              </span>
              <span className="hidden md:inline text-slate-400">·</span>
              <span className="hidden md:inline truncate max-w-md text-[#475569]">
                {shortPurposeForView(view)}
              </span>
              {unsavedCount > 0 && (
                <span className="rounded bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10.5px] font-medium text-amber-900">
                  {unsavedCount} unsaved edit{unsavedCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {nextAction.to !== view && (
              <a
                href={routeHref(nextAction.to, nextAction.query ?? "")}
                className="inline-flex items-center gap-1 font-semibold text-[#076d70] hover:underline shrink-0"
              >
                Next: {nextAction.label}
                <ArrowRight size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        {guidedState && (
          <GuidedPathBanner
            state={guidedState}
            snapshot={{
              experiments,
              scenarios,
              signals,
              hasAnalysisSuite: Boolean(analysisSuite),
              hasForesightScorecards: foresightScorecards.length > 0,
            }}
            onChangeStep={(idx) =>
              updateGuidedState({ ...guidedState, stepIndex: idx, paused: false })
            }
            onTogglePause={(paused) =>
              updateGuidedState({ ...guidedState, paused })
            }
            onExit={() => updateGuidedState(null)}
          />
        )}

        {authReady && !user && isEphemeralPreview && (
          <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-950">
            <div>
              <span className="font-semibold">Ephemeral Preview Mode:</span> Sign in with Google to enable
              durable browser Local-First storage (IndexedDB) across reloads, with optional manual Cloud
              backup to Firestore.
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              Enable Local-First Workspace
            </button>
          </div>
        )}

        {storageNotice && (
          <div
            className={`no-print mb-5 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
              storageNotice.level === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : storageNotice.level === "warning"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            <div className="space-y-1">
              <p>{storageNotice.message}</p>
              {storageNotice.upgradeUrl && (
                <a
                  href={storageNotice.upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block font-medium underline hover:opacity-80"
                >
                  Open Firestore Database Quota Settings
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStorageNotice(null)}
              aria-label="Dismiss notice"
              className="shrink-0 rounded p-0.5 hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {workspaceError && (
          <div className="no-print mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {workspaceError}
          </div>
        )}

        <div key={(user?.uid ?? "preview") + storageMode}>
          <Suspense fallback={null}>
            <Discovery active={view==="discovery"} scope={(user?.uid??"preview")+storageMode} signals={signals}/>
          </Suspense>
          <Panel active={view === "storage"}>
            <DatabaseTransferPanel
              user={user}
              authReady={authReady}
              authBusy={authBusy}
              storageMode={storageMode}
              cloudSyncBusy={cloudSyncBusy}
              pendingCloudSync={pendingCloudSync}
              onSignIn={handleSignIn}
              onSignOut={() =>
                new Promise<void>((resolve) => {
                  confirmIfUnsaved(
                    "You have unsaved edits in this workspace. Sign out anyway?",
                    () => {
                      void handleSignOut().finally(resolve);
                    },
                  );
                })
              }
              onToggleStorageMode={(next) =>
                confirmIfUnsaved(
                  "You have unsaved edits. Switch storage mode anyway?",
                  () => handleToggleStorageMode(next),
                )
              }
              onPushToCloud={handlePushToCloud}
              onPullFromCloud={handlePullFromCloud}
              experiments={experiments}
              parameterSets={parameterSets}
              scenarios={scenarios}
              signals={signals}
              feeds={feeds}
              sourceGovernanceOverrides={sourceGovernanceOverrides}
              validationRecords={validationRecords}
              onRefresh={refreshAll}
            />
          </Panel>
          {view === "gate-collisions" && (
            <ModuleErrorBoundary>
              <Suspense fallback={<PanelFallback />}>
                <GatePanel
                  signals={signals} validationRecords={validationRecords} sourceGovernanceOverrides={sourceGovernanceOverrides}
                  key={expQuery}
                  id={expQuery}
                  experiments={experiments}
                  scenarios={scenarios}
                  report={reportData?.diagnostic_gate ?? analysisSuite?.diagnostic_gate}
                  onGateSaved={(experimentId, nextGate) => {
                    setExperiments((prev) =>
                      prev.map((exp) =>
                        exp.id === experimentId ? { ...exp, diagnostic_gate: nextGate } : exp,
                      ),
                    );
                  }}
                />
              </Suspense>
            </ModuleErrorBoundary>
          )}
          <Panel active={view === "governance"}>
            <SourceGovernancePanel
              user={user}
              signals={signals}
              feeds={feeds}
              overrides={sourceGovernanceOverrides}
              signalAnalysis={analysisSuite?.signal_analysis ?? null}
              onRefresh={refreshAll}
              expanded={govOpen}
              onToggleExpanded={() => setGovOpen((v) => !v)}
            />
          </Panel>
          <Panel active={view === "time-series"}>
            <TimeSeriesResearchPanel />
          </Panel>
          <Panel active={view === "dvl-lab"}>
            <DvlWorkbenchPanel initialMilestone={query.get("milestone")} />
          </Panel>
          <Panel active={view === "research-tools"}>
            <ResearchToolsPanel
              experiments={experiments}
              onNavigate={(v) => go(v)}
            />
          </Panel>
          <Panel active={view === "possibility-map"}>
            <PossibilityMapPanel
              scenarios={scenarios}
              experiments={experiments}
              initialStudyFilter={view === "possibility-map" ? query.get("study") : null}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
            />
          </Panel>
          {view === "phase-space" && (
            <div className="mb-4 flex gap-4 text-sm text-teal-800">
              <button onClick={() => go(view)}>Scenario projections</button>
              <button onClick={() => go(view, "view=signals")}>Signal phase space</button>
            </div>
          )}
          {view === "phase-space" && signalMap && (
            <Suspense
              fallback={
                <div className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center text-xs text-slate-500">
                  Loading chart…
                </div>
              }
            >
              <SignalPhaseSpaceChart
                data={enrichSignalsForPhaseSpace({
                  signals,
                  signalAnalysis: analysisSuite?.signal_analysis ?? null,
                  sourceGovernanceOverrides,
                })}
              />
            </Suspense>
          )}
          {view === "compare" && <Suspense fallback={<p>Loading comparison…</p>}>
            <Comparison scenarios={scenarios} query={query} />
          </Suspense>}
          <Panel active={activeTab === "overview"}>
            <OverviewTab
              data={overview}
              user={user}
              experiments={experiments}
              parameterSets={parameterSets}
              scenarios={scenarios}
              signals={signals}
              validationRecords={validationRecords}
              storageMode={storageMode}
              pendingCloudSync={pendingCloudSync}
              isEphemeralPreview={isEphemeralPreview}
              workspaceError={workspaceError}
              hasAnalysisSuite={Boolean(analysisSuite)}
              foresightScorecardCount={foresightScorecards.length}
              feeds={feeds}
              foresightScorecards={foresightScorecards}
              onStartGuidedPath={startGuidedPath}
              onRefresh={refreshAll}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          </Panel>

          <Panel active={activeTab === "experiments"}>
            <ExperimentsTab
              user={user}
              experiments={experiments}
              signals={signals}
              parameterSets={parameterSets}
              scenarios={scenarios}
              validationRecords={validationRecords}
              diagnosticGate={reportData?.diagnostic_gate ?? analysisSuite?.diagnostic_gate}
              onRefresh={refreshAll}
              onInspectExperimentScenarios={(expId) => {
                go("scenarios", "experiment=" + encodeURIComponent(expId));
              }}
            />
          </Panel>

          <Panel active={activeTab === "scenarios"}>
            <ScenariosTab
              user={user}
              scenarios={scenarios}
              signals={signals}
              validationRecords={validationRecords}
              selectedScenarioId={scQuery ?? selectedScenarioId}
              linkedScenario={view === "scenarios" ? scQuery : null}
              reviewScope={reviewScope}
              experimentFilter={experimentFilter}
              onClearExperimentFilter={() => {
                setExperimentFilter(null);
                go("scenarios");
              }}
              onSelectScenario={(id) => {
                setSelectedScenarioId(id);
                go(
                  "scenarios",
                  new URLSearchParams({
                    ...(experimentFilter ? { experiment: experimentFilter } : {}),
                    ...(reviewScope ? { review: reviewScope } : {}),
                    scenario: id,
                  }).toString(),
                );
              }}
              onRefresh={refreshAll}
            />
          </Panel>

          <Panel active={activeTab === "multi-asi"}>
            <MultiAsiTab
              user={user}
              scenarios={scenarios}
              onRefresh={refreshAll}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
            />
          </Panel>

          <Panel active={activeTab === "controlled"}>
            <ControlledScenarioTab
              user={user}
              scenarios={scenarios}
              parameterSchema={
                (schemas?.parameter_schema as Parameters<
                  typeof ControlledScenarioTab
                >[0]["parameterSchema"]) ?? null
              }
              onRefresh={refreshAll}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
              onOpenPhaseSpace={() => openAnalysisSubView("phase-space")}
              onOpenSimulationLab={() => openAnalysisSubView("simulation-lab")}
            />
          </Panel>

          <Panel active={activeTab === "ontology-lab"}>
            <OntologyLabTab scenarios={scenarios} />
          </Panel>

          <Panel active={activeTab === "signals"}>
            <SignalsTab
              user={user}
              signals={signals}
              initialFeeds={feeds}
              trends={trends}
              trendValidation={trendValidation}
              signalAnalysis={analysisSuite?.signal_analysis ?? null}
              sourceGovernanceOverrides={sourceGovernanceOverrides}
              onRefresh={refreshAll}
            />
          </Panel>

          <Panel active={activeTab === "analysis" && !(view === "phase-space" && signalMap)}>
            <AnalysisTab
              user={user}
              comparative={comparative}
              reports={reports}
              suite={analysisSuite}
              quantitativeObservations={quantitativeObservations}
              foresightScorecards={foresightScorecards}
              signals={signals}
              reportData={reportData}
              customPhaseSpace={customPhaseSpace}
              onCustomPhaseSpaceChange={setCustomPhaseSpace}
              onRefresh={refreshAll}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
              onOpenDocs={openDocs}
              initialView={analysisView}
              initialViewNonce={1}
            />
          </Panel>

          <Panel active={activeTab === "pdf-reports"}>
            <PdfReportTab discoveryScope={(user?.uid??"preview")+storageMode}
              experiments={experiments}
              feeds={feeds}
              scenarios={scenarios}
              signals={signals}
              foresightScorecards={foresightScorecards}
              initialData={reportData}
              loadError={reportError}
              customPhaseSpace={customPhaseSpace}
              onCustomPhaseSpaceChange={setCustomPhaseSpace}
              onRefreshWorkspace={refreshAll}
            />
          </Panel>

          <Panel active={activeTab === "evolution"}>
            <EvolutionTab
              user={user}
              scenarios={scenarios}
              experiments={experiments}
              onRefresh={refreshAll}
              onSelectScenario={(id) => {
                go("scenarios", "scenario=" + encodeURIComponent(id));
              }}
            />
          </Panel>

          <Panel active={activeTab === "docs"}>
            <DocumentationTab
              schemas={schemas}
              initialSection={query.get("guide")==="intelligence"?"intelligence":docTarget?.section ?? null}
              initialAnchor={query.get("guide")==="intelligence"?"signal-manual":docTarget?.anchor ?? null}
              onSectionFocused={clearDocTarget}
            />
          </Panel>
        </div>
      </main>
    </div>
  );
}

export default App;
