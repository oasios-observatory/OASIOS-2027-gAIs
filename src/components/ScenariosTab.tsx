import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { methods } from "../utils/trajectoryComparison";
import { routeHref } from "../utils/workflow";
import { TracePanel } from "./EvidenceReview";
import {getParameterLabel,parameterMeta,formatParameterValue} from "../utils/parameterLabels";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";

const ProvenanceMapPanel = lazy(() => import("./ProvenanceMapPanel"));
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Dna,
  Download,
  FileSearch,
  GitBranch,
  Link2,
  Network,
  ShieldCheck,
} from "lucide-react";
import {
  saveExperimentExecution,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import { MultiAsiTopology } from "./MultiAsiTopology";
import { ScenarioTrajectoryPanel } from "./ScenarioTrajectoryPanel";
import {
  ScenarioFingerprintGlyph,
  ScenarioFingerprintLegend,
} from "./ScenarioFingerprintGlyph";
import type {
  ExperimentSummary,
  ScenarioItem,
  ScenarioTrajectory,
  ScenarioUncertaintyQuantification,
  SignalItem,
  StructuredWildcardShock,
  ValidationRecord,
} from "../types";

import { coverageLabel } from "../utils/researchIntegrity";
import { generateBatchPdf, generateScenarioPdf } from "../utils/generateScenarioCollectionPdf";

interface ScenarioDetailResponse {
  scenario: ScenarioItem;
  validation_history: ValidationRecord[];
  linked_signals: Array<{
    signal_id: string;
    relationship_description: string;
    signal: SignalItem | null;
  }>;
}

export function ScenariosTab({
  user,
  scenarios,
  signals,
  validationRecords,
  selectedScenarioId,
  linkedScenario,
  experimentFilter,
  reviewScope,
  onClearExperimentFilter,
  onSelectScenario,
  onRefresh,
}: {
  user: User | null;
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  selectedScenarioId: string | null;
  linkedScenario?: string | null;
  experimentFilter: string | null;
  reviewScope?: "missing" | "validated" | "rejected" | null;
  onClearExperimentFilter: () => void;
  onSelectScenario: (id: string) => void;
  onRefresh?: () => Promise<void> | void;
}) {
  const [viewMode, setViewMode] = useState<"list" | "provenance">("list");
  const [methodFilter, setMethodFilter] = useState<string>("all");
  const [generatorFilter, setGeneratorFilter] = useState<
    "all" | "llm" | "template" | "fallback"
  >("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [takeoffFilter, setTakeoffFilter] = useState<string>("all");
  const [ontologyVersionFilter, setOntologyVersionFilter] = useState<"all" | "1.0" | "2.0">("all");
  const [emergenceStatusFilter, setEmergenceStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortBy, setSortBy] = useState<
    | "default"
    | "created_at"
    | "horizon_years"
    | "peak_flashpoint_risk"
    | "max_alignment_lag"
    | "deception_risk"
    | "alignment_maturity"
    | "frontier_actor_count"
  >("default");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [detail, setDetail] = useState<ScenarioDetailResponse | null>(null);
  const [auditMessage, setAuditMessage] = useState<string | null>(null);
  const [entityRepairBusy, setEntityRepairBusy] = useState(false);
  const [entityRepairMessage, setEntityRepairMessage] = useState<string | null>(null);
  const [branchingKey, setBranchingKey] = useState<string | null>(null);
  const branchElapsedSec = useElapsedTimer(Boolean(branchingKey), branchingKey);
  const branchElapsedSec = useElapsedTimer(Boolean(branchingKey), branchingKey);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [trajectoryFallback, setTrajectoryFallback] = useState<{
    scenarioId: string;
    trajectory?: ScenarioTrajectory;
    uncertainty?: ScenarioUncertaintyQuantification;
    structuredWildcards?: StructuredWildcardShock[];
  } | null>(null);
  const [trajectoryLoading, setTrajectoryLoading] = useState(false);

  const classifyGenerator = (s: ScenarioItem): "llm" | "template" | "fallback" => {
    const isTemplate = /deterministic|template|mock|synthesizer/i.test(s.model_name);
    if (!isTemplate) return "llm";
    return s.assembled_data.provenance?.ollama_fallback_triggered ? "fallback" : "template";
  };

  const takeoffOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of scenarios) {
      const val = s.structured_data.asi_emergence?.takeoff_speed;
      if (val !== undefined && val !== null && String(val).length > 0) {
        set.add(String(val));
      }
    }
    return [...set].sort();
  }, [scenarios]);

  const hasActiveControls =
    methodFilter !== "all" ||
    generatorFilter !== "all" ||
    statusFilter !== "all" ||
    takeoffFilter !== "all" ||
    ontologyVersionFilter !== "all" ||
    emergenceStatusFilter !== "all" ||
    searchQuery.trim() !== "" ||
    sortBy !== "default";

  // An explicit deep link must be able to reveal its target after a filtered visit.
  const pendingSelection = useRef<string | null>(null);
  useEffect(() => {
    const fromList = linkedScenario && linkedScenario === pendingSelection.current;
    pendingSelection.current = null;
    if (fromList) return;
    if (!reviewScope && !experimentFilter && !linkedScenario) return;
    setMethodFilter("all");
    setGeneratorFilter("all");
    setStatusFilter("all");
    setTakeoffFilter("all");
    setOntologyVersionFilter("all");
    setEmergenceStatusFilter("all");
    setSearchQuery("");
  }, [reviewScope, experimentFilter, linkedScenario]);

  const getOntologyVersion = (s: ScenarioItem): "1.0" | "2.0" =>
    s.ontology_version === "2.0" ||
    Boolean(s.emergence_ontology_v2 ?? s.assembled_data?.emergence_ontology_v2)
      ? "2.0"
      : "1.0";

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scenarios.filter((s) => {
      if (reviewScope === "missing" ? s.assembled_data.trajectory?.phases?.length
        : reviewScope && s.status !== reviewScope) return false;
      if (experimentFilter && s.experiment_id !== experimentFilter) return false;
      if (methodFilter !== "all" && s.generation_method !== methodFilter) return false;
      if (generatorFilter !== "all") {
        const kind = classifyGenerator(s);
        if (generatorFilter === "template" && kind === "llm") return false;
        if (generatorFilter === "llm" && kind !== "llm") return false;
        if (generatorFilter === "fallback" && kind !== "fallback") return false;
      }
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (ontologyVersionFilter !== "all" && getOntologyVersion(s) !== ontologyVersionFilter) {
        return false;
      }
      if (emergenceStatusFilter !== "all") {
        const v2 = s.emergence_ontology_v2 ?? s.assembled_data?.emergence_ontology_v2;
        if (!v2 || v2.emergence_status !== emergenceStatusFilter) return false;
      }
      if (
        takeoffFilter !== "all" &&
        s.structured_data.asi_emergence?.takeoff_speed !== takeoffFilter
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          s.title,
          s.model_name,
          s.generation_method,
          getOntologyVersion(s),
          ...(s.assembled_data.scenario.regime_tags ?? []),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "default") return list;
    const dir = sortDir === "asc" ? 1 : -1;
    const numericVal = (s: ScenarioItem): number => {
      switch (sortBy) {
        case "created_at":
          return Date.parse(s.created_at) || 0;
        case "horizon_years":
          return s.assembled_data.scenario.target_horizon_years ?? s.structured_data.ai_capability_progression.horizon_years;
        case "peak_flashpoint_risk":
          return s.assembled_data.trajectory?.peak_flashpoint_risk ?? -1;
        case "max_alignment_lag":
          return s.assembled_data.trajectory?.max_alignment_lag ?? -1;
        case "deception_risk":
          return Number(s.structured_data.alignment_and_control.deception_risk);
        case "alignment_maturity":
          return Number(s.structured_data.alignment_and_control.alignment_maturity);
        case "frontier_actor_count":
          return Number(s.structured_data.technological_concentration.frontier_actor_count);
      }
    };
    return [...list].sort((a, b) => (numericVal(a) - numericVal(b)) * dir);
  }, [
    scenarios,
    experimentFilter,
    reviewScope,
    methodFilter,
    generatorFilter,
    statusFilter,
    takeoffFilter,
    ontologyVersionFilter,
    emergenceStatusFilter,
    searchQuery,
    sortBy,
    sortDir,
  ]);

  const activeId =
    selectedScenarioId && filtered.some((s) => s.id === selectedScenarioId)
      ? selectedScenarioId
      : filtered[0]?.id ?? null;

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      setTrajectoryFallback(null);
      return;
    }
    setAuditMessage(null);
    setEntityRepairMessage(null);

    const localScenario = scenarios.find((s) => s.id === activeId);
    if (user && localScenario) {
      const sigMap = new Map(signals.map((sig) => [sig.id, sig]));
      const history = validationRecords.filter((v) => v.scenario_id === activeId);
      const linked = (localScenario.linked_signals ?? []).map((ls) => ({
        signal_id: ls.signal_id,
        relationship_description: ls.relationship_description,
        signal: sigMap.get(ls.signal_id) ?? null,
      }));
      setDetail({
        scenario: localScenario,
        validation_history: history,
        linked_signals: linked,
      });

      if (
        !localScenario.assembled_data.trajectory ||
        !localScenario.assembled_data.uncertainty_quantification ||
        !localScenario.assembled_data.structured_wildcards
      ) {
        let cancelled = false;
        setTrajectoryLoading(true);
        fetch("/api/pipeline/scenario-trajectory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scenario: localScenario }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              out: {
                trajectory?: ScenarioTrajectory;
                uncertainty_quantification?: ScenarioUncertaintyQuantification;
                structured_wildcards?: StructuredWildcardShock[];
              } | null
            ) => {
              if (!cancelled && out) {
                setTrajectoryFallback({
                  scenarioId: activeId,
                  trajectory: out.trajectory,
                  uncertainty: out.uncertainty_quantification,
                  structuredWildcards: out.structured_wildcards,
                });
              }
            }
          )
          .catch(() => undefined)
          .finally(() => {
            if (!cancelled) setTrajectoryLoading(false);
          });
        return () => {
          cancelled = true;
        };
      }
      setTrajectoryLoading(false);
      return;
    }

    setTrajectoryLoading(false);
    const controller = new AbortController();
    fetch(`/api/scenarios/${encodeURIComponent(activeId)}`, {signal:controller.signal})
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ScenarioDetailResponse | null) => { if(!controller.signal.aborted) setDetail(data); })
      .catch(() => { if(!controller.signal.aborted) setDetail(null); });
    return () => controller.abort();
  }, [activeId, user, scenarios, signals, validationRecords]);

  async function handleReAudit() {
    if (!activeId || !detail) return;
    const res = await fetch("/api/pipeline/audit-scenario", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario_id: activeId,
        payload: detail.scenario.assembled_data.scenario,
        structured_data: detail.scenario.structured_data,
      }),
    });
    const data = await res.json();
    setAuditMessage(
      `Re-audit completed: ${data.passed ? "PASSED" : "FAILED"} (${data.termination_reason}, repairs=${data.repairs_applied})`
    );
  }

  async function handleRepairEntityNames() {
    if (!activeId || !detail || entityRepairBusy) return;
    setEntityRepairBusy(true);
    setEntityRepairMessage(null);
    try {
      const res = await fetch(
        `/api/scenarios/${encodeURIComponent(activeId)}/repair-entity-names`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => null)) as {
        repaired?: boolean;
        scenario?: { id: string; title: string } | null;
        repair_log?: {
          replacements?: Array<{ old_name: string; new_role: string; fields_changed: string[] }>;
          rejected_reasons?: string[];
        };
        error?: string;
      } | null;
      if (!res.ok) {
        setEntityRepairMessage(data?.error ?? "Unable to repair invented entity names.");
        return;
      }
      if (!data?.repaired) {
        const reasons = data?.repair_log?.rejected_reasons ?? [];
        setEntityRepairMessage(
          reasons.length > 0
            ? `Original kept unchanged: ${reasons.join(" ")}`
            : "No undeclared invented entity names required repair.",
        );
        return;
      }
      const summary = (data.repair_log?.replacements ?? [])
        .map((r) => `"${r.old_name}" → "${r.new_role}" (${r.fields_changed.join(", ")})`)
        .join("; ");
      setEntityRepairMessage(
        `Saved new repaired version (original kept unchanged): ${summary || data.scenario?.title || "new version created"}.`,
      );
      onRefresh?.();
    } catch {
      setEntityRepairMessage("Failed to reach entity repair endpoint.");
    } finally {
      setEntityRepairBusy(false);
    }
  }

  async function handleBranchWildcard(
    shock: StructuredWildcardShock | null,
    wildcardIndex: number
  ) {
    if (!detail) return;
    const opKey = shock?.id ?? `idx_${wildcardIndex}`;
    setBranchingKey(opKey);
    setBranchError(null);
    try {
      let nextScenarioId: string | null = null;
      if (user) {
        const peerPayloads = scenarios
          .filter((s) => s.experiment_id === detail.scenario.experiment_id)
          .map((s) => s.assembled_data.scenario);
        const res = await fetch("/api/pipeline/branch-wildcard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parent_scenario: detail.scenario,
            wildcard_id: shock?.id,
            wildcard_index: wildcardIndex,
            peer_payloads: peerPayloads,
          }),
        });
        const payload = (await res.json()) as {
          error?: string;
          experiment: ExperimentSummary;
          parameterSets: ParameterSetDoc[];
          scenarios: ScenarioItem[];
          validationRecords: ValidationRecord[];
          isNewExperiment: boolean;
        };
        if (!res.ok || payload.error) {
          throw new Error(payload.error ?? "Failed to branch counterfactual.");
        }
        await saveExperimentExecution(user.uid, {
          experiment: payload.experiment,
          parameterSets: payload.parameterSets,
          scenarios: payload.scenarios,
          validationRecords: payload.validationRecords,
          isNewExperiment: payload.isNewExperiment,
        });
        nextScenarioId = payload.scenarios[0]?.id ?? null;
      } else {
        const res = await fetch(
          `/api/scenarios/${detail.scenario.id}/branch-wildcard`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              wildcard_id: shock?.id,
              wildcard_index: wildcardIndex,
            }),
          }
        );
        const payload = (await res.json()) as {
          error?: string;
          scenario?: ScenarioItem;
        };
        if (!res.ok || payload.error) {
          throw new Error(payload.error ?? "Failed to branch counterfactual.");
        }
        nextScenarioId = payload.scenario?.id ?? null;
      }
      if (onRefresh) {
        await onRefresh();
      }
      if (nextScenarioId) {
        onSelectScenario(nextScenarioId);
      }
    } catch (err) {
      setBranchError(
        err instanceof Error ? err.message : "Unable to branch scenario."
      );
    } finally {
      setBranchingKey(null);
    }
  }

  const data = detail?.scenario.assembled_data;
  const fallback = trajectoryFallback && trajectoryFallback.scenarioId === detail?.scenario.id
    ? trajectoryFallback : null;
  const trajectory = data?.trajectory ?? fallback?.trajectory;
  const uncertainty = data?.uncertainty_quantification ?? fallback?.uncertainty;
  const trajectorySource = !trajectory ? "Unavailable" :
    !data?.trajectory || data.provenance?.trajectory_reconstructed ? "Reconstructed" : "Recorded";
  const uncertaintySource = !uncertainty ? "Unavailable" :
    !data?.uncertainty_quantification || data.provenance?.uncertainty_reconstructed ? "Reconstructed" : "Recorded";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div
          role="tablist"
          aria-label="Scenarios workspace view"
          className="inline-flex overflow-hidden rounded-md border border-slate-300 bg-slate-50"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className={`px-3 py-1.5 text-xs font-medium ${
              viewMode === "list"
                ? "bg-teal-700 text-white"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            List &amp; Detail
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "provenance"}
            onClick={() => setViewMode("provenance")}
            className={`inline-flex items-center gap-1.5 border-l border-slate-300 px-3 py-1.5 text-xs font-medium ${
              viewMode === "provenance"
                ? "bg-teal-700 text-white"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Provenance Map
          </button>
        </div>
        <span className="text-xs text-slate-500">
          {viewMode === "provenance"
            ? "Read-only recorded Signal → Parameter → Scenario lineage"
            : `${filtered.length} matching scenario${filtered.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {viewMode === "provenance" ? (
        <Suspense
          fallback={
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              Loading provenance map…
            </div>
          }
        >
          <ProvenanceMapPanel
            scenarios={scenarios}
            signals={signals}
            initialScenarioId={selectedScenarioId}
            initialExperimentId={experimentFilter}
            onOpenScenario={(id) => {
              onSelectScenario(id);
              setViewMode("list");
            }}
          />
        </Suspense>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="min-w-0 space-y-3 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Scenarios ({filtered.length})
            </h2>
            {hasActiveControls && (
              <button
                type="button"
                onClick={() => {
                  setMethodFilter("all");
                  setGeneratorFilter("all");
                  setStatusFilter("all");
                  setTakeoffFilter("all");
                  setSearchQuery("");
                  setSortBy("default");
                  setSortDir("desc");
                }}
                className="text-[11px] font-medium text-teal-700 hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <div className="mb-3 space-y-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, tag, or model…"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5 [&_select]:min-w-0">
              <select
                aria-label="Filter by generation method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All methods</option>
                <option value="speculative">speculative</option>
                <option value="evidence_based">evidence_based</option>
                <option value="genetic">genetic</option>
                <option value="controlled">Controlled Lab</option>
                <option value="multi_asi">multi_asi</option>
              </select>
              <select
                aria-label="Filter by generator type"
                value={generatorFilter}
                onChange={(e) =>
                  setGeneratorFilter(
                    e.target.value as "all" | "llm" | "template" | "fallback",
                  )
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All generators</option>
                <option value="llm">LLM (Ollama)</option>
                <option value="template">Template (incl. fallback)</option>
                <option value="fallback">Offline fallback only</option>
              </select>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="validated">Checks passed</option>
                <option value="draft">draft</option>
                <option value="rejected">rejected</option>
                <option value="archived">archived</option>
              </select>
              <select
                aria-label="Filter by takeoff speed"
                value={takeoffFilter}
                onChange={(e) => setTakeoffFilter(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All takeoff speeds</option>
                {takeoffOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by ontology version"
                value={ontologyVersionFilter}
                onChange={(e) =>
                  setOntologyVersionFilter(e.target.value as "all" | "1.0" | "2.0")
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All ontology versions</option>
                <option value="1.0">Ontology v1.0</option>
                <option value="2.0">Ontology v2.0</option>
              </select>
              <select
                aria-label="Filter by emergence status"
                value={emergenceStatusFilter}
                onChange={(e) => setEmergenceStatusFilter(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="all">All emergence statuses</option>
                <option value="emerged">v2: emerged</option>
                <option value="not_emerged">v2: not emerged</option>
                <option value="unresolved">v2: unresolved</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Sort scenarios by"
                value={sortBy}
                onChange={(e) => {
                  const next = e.target.value as typeof sortBy;
                  setSortBy(next);
                  if (next === "horizon_years" || next === "frontier_actor_count") {
                    setSortDir("asc");
                  } else {
                    setSortDir("desc");
                  }
                }}
                className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="default">Sort: Default order</option>
                <option value="created_at">Sort: Created date</option>
                <option value="horizon_years">Sort: Horizon (takeoff years)</option>
                <option value="peak_flashpoint_risk">Sort: Peak flashpoint risk</option>
                <option value="max_alignment_lag">Sort: Max alignment lag</option>
                <option value="deception_risk">Sort: Deception risk</option>
                <option value="alignment_maturity">Sort: Alignment maturity</option>
                <option value="frontier_actor_count">Sort: Frontier actors</option>
              </select>
              <button
                type="button"
                disabled={sortBy === "default"}
                onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                title={sortDir === "asc" ? "Ascending — click for descending" : "Descending — click for ascending"}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <ArrowUpDown className="h-3 w-3" />
                {sortDir === "asc" ? "Asc" : "Desc"}
              </button>
            </div>
          </div>
          <a className="mb-3 block rounded bg-teal-50 p-2 text-xs text-teal-900" href={"#/inspect/gate-collisions"+(experimentFilter?"?experiment="+encodeURIComponent(experimentFilter):"")}>Gate &amp; Collisions →</a>
          {reviewScope && <div className="mb-3 flex items-center justify-between rounded bg-teal-50 p-2 text-xs text-teal-900">
            {reviewScope === "missing" ? "Missing trajectories" : reviewScope === "validated" ? "Checks passed" : "Rejected scenarios"}
            <a href={routeHref("scenarios")} className="font-medium underline">Clear</a>
          </div>}
          {experimentFilter && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded bg-teal-50 px-2.5 py-1.5 text-xs text-teal-900">
              <span>Filtered to 1 experiment ({filtered.length})</span>
              <div className="flex items-center gap-2">
                {filtered.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      generateBatchPdf(
                        filtered,
                        experimentFilter,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
                  >
                    <Download className="h-3 w-3" />
                    Batch PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClearExperimentFilter}
                  className="font-medium underline"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
          <div className="mb-3">
            <ScenarioFingerprintLegend compact />
          </div>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1 lg:max-h-[640px]">
            {filtered.map((sc) => {
              const selected = sc.id === activeId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => { pendingSelection.current = sc.id; onSelectScenario(sc.id); }}
                  className={`w-full rounded-md border p-3 text-left transition ${
                    selected
                      ? "border-teal-600 bg-teal-50/50"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <ScenarioFingerprintGlyph scenario={sc} size="compact" />
                    <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-sm font-semibold text-slate-900">
                      {sc.title}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        sc.status === "validated"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {sc.status === "validated" ? "Checks passed" : sc.status}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-slate-600">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        getOntologyVersion(sc) === "2.0"
                          ? "bg-violet-100 text-violet-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      v{getOntologyVersion(sc)}
                    </span>
                    <span>{methods[sc.generation_method]}</span>
                    <span>seed={sc.random_seed ?? "—"}</span>
                    <span>{sc.assembled_data.scenario.target_horizon_years}y</span>
                    {sortBy === "peak_flashpoint_risk" &&
                      sc.assembled_data.trajectory?.peak_flashpoint_risk !== undefined && (
                        <span className="text-teal-800">
                          risk={sc.assembled_data.trajectory.peak_flashpoint_risk.toFixed(2)}
                        </span>
                      )}
                    {sortBy === "max_alignment_lag" &&
                      sc.assembled_data.trajectory?.max_alignment_lag !== undefined && (
                        <span className="text-teal-800">
                          lag={sc.assembled_data.trajectory.max_alignment_lag.toFixed(2)}
                        </span>
                      )}
                    {sortBy === "deception_risk" && (
                      <span className="text-teal-800">
                        decep={Number(sc.structured_data.alignment_and_control.deception_risk).toFixed(2)}
                      </span>
                    )}
                    {sortBy === "alignment_maturity" && (
                      <span className="text-teal-800">
                        align={Number(sc.structured_data.alignment_and_control.alignment_maturity).toFixed(2)}
                      </span>
                    )}
                    {sortBy === "frontier_actor_count" && (
                      <span className="text-teal-800">
                        actors={sc.structured_data.technological_concentration.frontier_actor_count}
                      </span>
                    )}
                    <span className="truncate">
                      {sc.model_name}
                      {typeof sc.assembled_data.provenance?.llm_temperature === "number" &&
                      !/deterministic|template|mock|synthesizer/i.test(sc.model_name)
                        ? ` (T=${Number.isInteger(sc.assembled_data.provenance.llm_temperature * 10) ? sc.assembled_data.provenance.llm_temperature.toFixed(1) : sc.assembled_data.provenance.llm_temperature.toFixed(2)})`
                        : ""}
                    </span>
                  </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="min-w-0 lg:col-span-8">
        {!detail || detail.scenario.id !== activeId ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {filtered.length ? "Select a scenario to inspect its narrative, parameters, provenance and validation record." : "No scenarios match this view. Clear filters or choose another workspace view."}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-96">
                  <p className="text-xs font-semibold text-teal-800">
                    {methods[detail.scenario.generation_method]} · Ontology v{getOntologyVersion(detail.scenario)} · {detail.scenario.assembled_data.scenario.target_horizon_years} years
                  </p>
                  <h2 className="mt-1 break-words text-xl font-semibold text-slate-900">{detail.scenario.assembled_data.scenario.title}</h2>
                  {(() => {
                    const v2 =
                      detail.scenario.emergence_ontology_v2 ??
                      detail.scenario.assembled_data?.emergence_ontology_v2;
                    if (!v2) return null;
                    const assumption =
                      detail.scenario.emergence_evidence_assumption ??
                      detail.scenario.assembled_data?.emergence_evidence_assumption;
                    return (
                      <div className="mt-2 rounded border border-violet-200 bg-violet-50/70 p-2.5 text-xs text-violet-950">
                        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px]">
                          <span>status=<strong>{v2.emergence_status}</strong></span>
                          <span>visibility=<strong>{v2.visibility}</strong></span>
                          <span>stance=<strong>{v2.timeline.temporal_stance}</strong></span>
                          <span>offset={v2.timeline.offset_years ?? "null"}y</span>
                        </div>
                        {assumption && (
                          <p className="mt-1 text-[11px] text-violet-900">
                            <strong>Stated assumption:</strong> {assumption.rationale}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <details className="mt-2 text-xs text-slate-600">
                    <summary className="cursor-pointer font-medium">Generator, seed and prompt</summary>
                    <div className="mt-1 flex flex-wrap items-center gap-2 break-all font-mono text-xs text-slate-600">
                    <span>seed={detail.scenario.random_seed ?? "none"}</span>
                    <span>•</span>
                    <span>
                      generator/LLM={detail.scenario.model_name}
                      {/deterministic|template|mock|synthesizer/i.test(
                        detail.scenario.model_name
                      )
                        ? detail.scenario.assembled_data.provenance?.ollama_fallback_triggered
                          ? " (offline fallback — deterministic template)"
                          : " (offline fallback — no LLM)"
                        : ` (Ollama LLM${
                            typeof detail.scenario.assembled_data.provenance?.llm_temperature ===
                            "number"
                              ? `, T=${
                                  Number.isInteger(
                                    detail.scenario.assembled_data.provenance.llm_temperature * 10
                                  )
                                    ? detail.scenario.assembled_data.provenance.llm_temperature.toFixed(1)
                                    : detail.scenario.assembled_data.provenance.llm_temperature.toFixed(2)
                                }`
                              : ""
                          })`}
                    </span>
                    <span>•</span>
                    <span>prompt={detail.scenario.prompt_version}</span>
                  </div>
                  </details>
                </div>
                <button
                  type="button"
                  onClick={() => generateScenarioPdf(detail.scenario)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-3 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </button>
                <a className="rounded-md bg-teal-800 px-3 py-2 text-xs font-medium text-white hover:bg-teal-900"
                  href={routeHref("compare", new URLSearchParams({a:detail.scenario.id}).toString())}>Compare trajectories</a>
                <button
                  type="button"
                  onClick={handleReAudit}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  Re-Audit Rules
                </button>
                <button
                  type="button"
                  disabled={entityRepairBusy}
                  onClick={() => void handleRepairEntityNames()}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {entityRepairBusy ? "Repairing…" : "Repair invented names"}
                </button>
              </div>

              <div className="mt-4 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <ScenarioFingerprintGlyph
                  scenario={detail.scenario}
                  size="detail"
                  showValues
                />
                <ScenarioFingerprintLegend compact />
              </div>

              <section aria-label="Research integrity" className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <div className="flex flex-wrap gap-x-5 gap-y-2 font-medium">
                  <span>Scenario checks · {detail.scenario.status === "validated" ? "Passed" : detail.scenario.status}</span>
                  <span>Empirical coverage · {coverageLabel(uncertainty?.empirical_coverage_ratio)}</span>
                  <span>Uncertainty · {uncertaintySource}</span>
                  <span>Trajectory · {trajectorySource}</span>
                </div>
                <p className="mt-2">Checks assess internal consistency. The generated narrative describes a hypothetical scenario. The simulated flashpoint index measures modeled stress on a 0–1 scale. Event probabilities are uncalibrated.</p>
                {detail.scenario.generation_method === "controlled" && <p className="mt-1 font-medium">Controlled counterfactual · zero coverage by design · excluded from pooled statistics</p>}
                {detail.scenario.assembled_data.provenance?.generation_manifest ?
                  <details className="mt-2"><summary className="cursor-pointer text-teal-800">Generation manifest</summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(detail.scenario.assembled_data.provenance.generation_manifest, null, 2)}</pre>
                  </details> : <p className="mt-2">Generation manifest unavailable for this record.</p>}
              </section>

              {detail.scenario.generation_method === "evidence_based" &&
                <TracePanel
                  key={detail.scenario.id}
                  trace={detail.scenario.assembled_data.provenance?.parameter_trace}
                  uncertainty={uncertainty}
                  uncertaintySource={uncertaintySource}
                  signals={detail.linked_signals}
                />}
              {auditMessage && (
                <div className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
                  {auditMessage}
                </div>
              )}
              {entityRepairMessage && (
                <div className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  {entityRepairMessage}
                </div>
              )}
              {(detail.scenario.assembled_data.validation?.entity_name_repaired ||
                detail.scenario.assembled_data.provenance?.entity_name_repair?.accepted) && (
                <div className="mt-3 rounded border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
                  <strong>Entity-name repaired version</strong>
                  {detail.scenario.assembled_data.provenance?.entity_name_repair?.version_number
                    ? ` (v${detail.scenario.assembled_data.provenance.entity_name_repair.version_number})`
                    : ""}
                  {" — "}counted apart from unmodified originals.{" "}
                  {(
                    detail.scenario.assembled_data.provenance?.entity_name_repair?.replacements ?? []
                  )
                    .map(
                      (r) =>
                        `"${r.old_name}" → "${r.new_role}" (${r.fields_changed.join(", ")})`,
                    )
                    .join("; ")}
                </div>
              )}

              {detail.scenario.assembled_data.provenance?.counterfactual_branch && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                  <div className="flex flex-wrap items-center gap-2">
                    <GitBranch className="h-3.5 w-3.5 text-amber-700" />
                    <span className="font-semibold">Counterfactual Branch</span>
                    <span>from</span>
                    {scenarios.some(
                      (s) =>
                        s.id ===
                        detail.scenario.assembled_data.provenance
                          ?.counterfactual_branch?.parent_scenario_id
                    ) ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectScenario(
                            detail.scenario.assembled_data.provenance!
                              .counterfactual_branch!.parent_scenario_id
                          )
                        }
                        className="font-medium text-teal-800 hover:underline"
                      >
                        {
                          detail.scenario.assembled_data.provenance
                            .counterfactual_branch.parent_title
                        }
                      </button>
                    ) : (
                      <span className="font-medium">
                        {
                          detail.scenario.assembled_data.provenance
                            .counterfactual_branch.parent_title
                        }
                      </span>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-amber-800">
                      (
                      {
                        detail.scenario.assembled_data.provenance
                          .counterfactual_branch.timeline_window
                      }
                      , p=
                      {detail.scenario.assembled_data.provenance.counterfactual_branch.shock_plausibility.toFixed(
                        2
                      )}
                      ,{" "}
                      {
                        detail.scenario.assembled_data.provenance
                          .counterfactual_branch.mutations_applied.length
                      }{" "}
                      param deltas)
                    </span>
                  </div>
                </div>
              )}

              <p className="mt-4 text-sm leading-relaxed text-slate-700">
                {detail.scenario.assembled_data.scenario.executive_summary}
              </p>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {detail.scenario.assembled_data.scenario.regime_tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Chronological Narrative Arcs
                </h3>
                <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                  {(
                    [
                      ["Catalyst", detail.scenario.assembled_data.scenario.narrative_arcs.catalyst],
                      ["Acceleration", detail.scenario.assembled_data.scenario.narrative_arcs.acceleration],
                      ["Inflection Point", detail.scenario.assembled_data.scenario.narrative_arcs.inflection_point],
                      ["Stabilization", detail.scenario.assembled_data.scenario.narrative_arcs.stabilization],
                    ] as const
                  ).map(([label, text]) => (
                    <div key={label}>
                      <div className="font-semibold text-slate-900">{label}</div>
                      <p className="mt-0.5">{text}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Systemic Implications & Wildcards
                </h3>
                <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                  {(
                    [
                      ["Economic", detail.scenario.assembled_data.scenario.implications.economic],
                      ["Geopolitical", detail.scenario.assembled_data.scenario.implications.geopolitical],
                      ["Societal", detail.scenario.assembled_data.scenario.implications.societal],
                      ["Alignment", detail.scenario.assembled_data.scenario.implications.alignment],
                    ] as const
                  ).map(([label, text]) => (
                    <div key={label}>
                      <div className="font-semibold text-slate-900">{label}</div>
                      <p className="mt-0.5">{text}</p>
                    </div>
                  ))}
                  <div className="border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-slate-900">
                        Structured Wildcards &amp; Counterfactual Shocks
                      </div>
                      <span className="font-mono text-[10px] text-slate-500">
                        Click Branch to simulate parameter deltas
                      </span>
                    </div>
                    {branchError && (
                      <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                        {branchError}
                      </div>
                    )}
                    {(() => {
                      const activeShocks =
                        detail.scenario.assembled_data.structured_wildcards ??
                        (trajectoryFallback?.scenarioId === detail.scenario.id
                          ? trajectoryFallback.structuredWildcards
                          : undefined);
                      if (activeShocks && activeShocks.length > 0) {
                        return (
                          <div className="mt-2 divide-y divide-slate-100">
                            {activeShocks.map((shock, idx) => {
                              const isBusy = branchingKey === shock.id;
                              return (
                                <div key={shock.id} className="py-2.5 first:pt-1 last:pb-0">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-slate-900">
                                          {shock.title}
                                        </span>
                                        <span className="font-mono text-[10px] tabular-nums text-slate-500">
                                          {shock.timeline_window} · p={shock.plausibility.toFixed(2)} · {shock.severity}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-slate-700">
                                        {shock.description}
                                      </p>
                                      <div className="mt-1 font-mono text-[10px] text-teal-800">
                                        Deltas: {shock.deltas.map((d) => d.summary).join(" | ")}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={Boolean(branchingKey)}
                                      onClick={() =>
                                        void handleBranchWildcard(shock, idx)
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 transition hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                                      title="Clone parameters, apply shock deltas, and generate a linked counterfactual scenario"
                                    >
                                      <GitBranch className="h-3 w-3" />
                                      {isBusy ? `Branching (${formatElapsedSeconds(branchElapsedSec)})…` : "Branch Counterfactual"}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      }
                      return (
                        <ul className="mt-1.5 space-y-2">
                          {detail.scenario.assembled_data.scenario.wildcards.map(
                            (w, idx) => {
                              const isBusy = branchingKey === `idx_${idx}`;
                              return (
                                <li
                                  key={idx}
                                  className="flex items-start justify-between gap-3 border-t border-slate-100 pt-2 first:border-t-0 first:pt-0"
                                >
                                  <span>{w}</span>
                                  <button
                                    type="button"
                                    disabled={Boolean(branchingKey)}
                                    onClick={() =>
                                      void handleBranchWildcard(null, idx)
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                                  >
                                    <GitBranch className="h-3 w-3" />
                                    {isBusy ? `Branching (${formatElapsedSeconds(branchElapsedSec)})…` : "Branch"}
                                  </button>
                                </li>
                              );
                            }
                          )}
                        </ul>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>

            <ScenarioTrajectoryPanel
              trajectory={trajectory}
              uncertainty={uncertainty}
              loading={trajectoryLoading}
            />

            {detail.scenario.generation_method === "genetic" &&
              detail.scenario.assembled_data.provenance && (
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Dna className="h-3.5 w-3.5 text-amber-600" />
                    Evolutionary Lineage & Gene Mutation Diff
                  </h3>

                  <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="font-semibold text-slate-900">
                        Breeding & Parent Genome Inheritance
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600">
                        gen={detail.scenario.assembled_data.provenance.generation ?? 1} ·{" "}
                        {detail.scenario.assembled_data.provenance.operator ?? "evolved"} ·{" "}
                        {detail.scenario.assembled_data.provenance.crossover_strategy ?? "domain_splice"}
                      </div>

                      {detail.scenario.assembled_data.provenance.parent_titles && (
                        <div className="mt-2 space-y-1 text-[11px] text-slate-700">
                          {detail.scenario.assembled_data.provenance.parent_titles.map(
                            (pTitle, idx) => {
                              const parentId =
                                detail.scenario.assembled_data.provenance
                                  ?.parent_scenario_ids?.[idx];
                              const domains =
                                idx === 0
                                  ? detail.scenario.assembled_data.provenance
                                      ?.inherited_from_parent_a
                                  : detail.scenario.assembled_data.provenance
                                      ?.inherited_from_parent_b;
                              return (
                                <div key={`${pTitle}-${idx}`}>
                                  <span className="font-semibold">
                                    Parent {idx === 0 ? "A" : "B"}:
                                  </span>{" "}
                                  {parentId && scenarios.some((s) => s.id === parentId) ? (
                                    <button
                                      type="button"
                                      onClick={() => onSelectScenario(parentId)}
                                      className="text-teal-800 hover:underline"
                                    >
                                      {pTitle}
                                    </button>
                                  ) : (
                                    <span>{pTitle}</span>
                                  )}
                                  {domains && domains.length > 0 && (
                                    <div className="font-mono text-[10px] text-slate-500">
                                      domains: {domains.join(", ")}
                                    </div>
                                  )}
                                </div>
                              );
                            }
                          )}
                        </div>
                      )}

                      {detail.scenario.assembled_data.provenance.fitness && (
                        <div className="mt-2 border-t border-slate-200 pt-2 font-mono text-[11px] tabular-nums text-slate-700">
                          fitness=
                          {detail.scenario.assembled_data.provenance.fitness.composite.toFixed(
                            3
                          )}{" "}
                          · novelty=
                          {detail.scenario.assembled_data.provenance.fitness.novelty.toFixed(
                            3
                          )}{" "}
                          · consist.=
                          {detail.scenario.assembled_data.provenance.fitness.consistency.toFixed(
                            3
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="font-semibold text-slate-900">
                        Gene Mutations (
                        {detail.scenario.assembled_data.provenance.mutations_applied
                          ?.length ?? 0}
                        )
                      </div>
                      {(detail.scenario.assembled_data.provenance.mutations_applied
                        ?.length ?? 0) === 0 ? (
                        <div className="mt-1.5 text-[11px] text-slate-500">
                          No point mutations applied (pure crossover).
                        </div>
                      ) : (
                        <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto font-mono text-[11px] tabular-nums">
                          {detail.scenario.assembled_data.provenance.mutations_applied?.map(
                            (mut, idx) => (
                              <div
                                key={`${mut.path}-${idx}`}
                                className="flex items-center justify-between gap-2 text-slate-700"
                              >
                                <span className="truncate">{getParameterLabel(mut.path)}</span>
                                <span className="whitespace-nowrap shrink-0 text-amber-800">
                                  {String(mut.from)} → {String(mut.to)}
                                </span>
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {(detail.scenario.assembled_data.provenance.parameter_repairs
                        ?.length ?? 0) > 0 && (
                        <div className="mt-2 border-t border-slate-200 pt-1.5 text-[10px] text-slate-500">
                          Repairs:{" "}
                          {detail.scenario.assembled_data.provenance.parameter_repairs?.join(
                            "; "
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

            {detail.scenario.assembled_data.provenance?.multi_asi && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Network className="h-3.5 w-3.5 text-violet-600" />
                    Multi-ASI Ecosystem & Interaction Topology
                  </h3>
                  {(detail.scenario.assembled_data.provenance.multi_asi.source_scenario_ids
                    ?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span>Source scenarios:</span>
                      {detail.scenario.assembled_data.provenance.multi_asi.source_scenario_ids?.map(
                        (sid) => {
                          const src = scenarios.find((s) => s.id === sid);
                          return src ? (
                            <button
                              key={sid}
                              type="button"
                              onClick={() => onSelectScenario(sid)}
                              className="font-medium text-teal-800 hover:underline"
                            >
                              {src.title.slice(0, 32)}
                            </button>
                          ) : null;
                        }
                      )}
                    </div>
                  )}
                </div>
                <MultiAsiTopology
                  composition={detail.scenario.assembled_data.provenance.multi_asi}
                />
              </div>
            )}

            {detail.linked_signals.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Link2 className="h-3.5 w-3.5 text-teal-700" />
                  Evidence Signal Provenance ({detail.linked_signals.length})
                </h3>
                <div className="space-y-2">
                  {detail.linked_signals.map((link) => (
                    <div
                      key={link.signal_id}
                      className="rounded border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="font-medium text-slate-900">
                        {link.signal?.title ?? link.signal_id}
                      </div>
                      <div className="mt-0.5 text-slate-600">
                        {link.relationship_description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                Validation History ({detail.validation_history.length} stage checks)
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {detail.validation_history.map((vr) => (
                  <div
                    key={vr.id}
                    className="rounded border border-slate-200 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {vr.validator_name}
                      </span>
                      {vr.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      stage={vr.validation_stage} • iter={vr.correction_iteration}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      {vr.errors.length} errors, {vr.warnings.length} warnings
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                10-Dimension Trajectory Parameters
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Object.entries(detail.scenario.structured_data).map(
                  ([section, values]) => (
                    <div
                      key={section}
                      className="rounded border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="font-mono text-[11px] font-semibold text-teal-800">
                        {parameterMeta(Object.keys(values)[0])?.group??section}
                      </div>
                      <div className="mt-1.5 space-y-1 text-xs">
                        {Object.entries(values).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2">
                            <span className="text-slate-600">{getParameterLabel(k)}</span>
                            <span className="font-mono font-medium text-slate-900">
                              {formatParameterValue(k,v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      </div>
      )}
    </div>
  );
}
