import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  FileText,
  Filter,
  FlaskConical,
  Layers,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import type {
  ExperimentSummary,
  GenerationMethod,
  ScenarioItem,
} from "../types";
import {
  buildStudySummaries,
  computeStudySeedPlan,
  formatStudyDescription,
  normalizeStudyId,
  STUDY_CORE_METHODS,
  STUDY_METHOD_LABELS,
  type StudyCohortSummary,
} from "../utils/studyPlan";
import { go } from "../utils/workflow";
import { generateBatchPdf } from "../utils/generateScenarioCollectionPdf";

export interface StudyBatchRequest {
  method: GenerationMethod;
  name: string;
  description: string;
  seed: number;
  count: number;
  studyId: string;
  studyName: string;
}

interface StudySynthesisPanelProps {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  activeStudyFilter: string;
  onFilterStudy: (studyId: string) => void;
  onRunBatch: (req: StudyBatchRequest) => Promise<{
    experimentName: string;
    validated: number;
    rejected: number;
    publicationState?: string;
  }>;
  onAfterRun: () => Promise<void>;
  useOllama: boolean;
  ollamaModel: string;
  ollamaTemperature: number;
  disabled?: boolean;
}

function defaultStudyName(): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `Matched Study ${stamp}`;
}

export function StudySynthesisPanel({
  experiments,
  scenarios,
  activeStudyFilter,
  onFilterStudy,
  onRunBatch,
  onAfterRun,
  useOllama,
  ollamaModel,
  ollamaTemperature,
  disabled = false,
}: StudySynthesisPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [studyName, setStudyName] = useState(defaultStudyName);
  const [studyNote, setStudyNote] = useState("");
  const [selectedMethods, setSelectedMethods] = useState<GenerationMethod[]>([
    "speculative",
    "evidence_based",
    "multi_asi",
  ]);
  const [countPerMethod, setCountPerMethod] = useState("5");
  const [baseSeed, setBaseSeed] = useState("1000");
  const [running, setRunning] = useState(false);
  const elapsedSec = useElapsedTimer(running);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [runSummary, setRunSummary] = useState<string | null>(null);

  const studies = useMemo(
    () => buildStudySummaries(experiments, scenarios),
    [experiments, scenarios],
  );

  const validatedParentCount = useMemo(
    () =>
      scenarios.filter(
        (s) => s.status === "validated" && s.generation_method !== "controlled",
      ).length,
    [scenarios],
  );

  const corpusByMethod = useMemo(() => {
    const counts: Record<GenerationMethod, number> = {
      speculative: 0,
      evidence_based: 0,
      multi_asi: 0,
      genetic: 0,
      controlled: 0,
    };
    for (const sc of scenarios) {
      counts[sc.generation_method] = (counts[sc.generation_method] ?? 0) + 1;
    }
    return counts;
  }, [scenarios]);

  const parsedCount =
    countPerMethod.trim() === "" ? 5 : Math.trunc(Number(countPerMethod));
  const safeCount =
    Number.isFinite(parsedCount) && parsedCount > 0 ? Math.min(20, parsedCount) : 5;
  const countTooLow =
    countPerMethod.trim() !== "" &&
    Number.isFinite(parsedCount) &&
    parsedCount < 3;

  const seedPlan = useMemo(
    () =>
      computeStudySeedPlan(
        Number(baseSeed) || 1000,
        selectedMethods,
        safeCount,
      ),
    [baseSeed, selectedMethods, safeCount],
  );

  const canRunGenetic = validatedParentCount >= 2;
  const isBusy = running || disabled;

  function toggleMethod(method: GenerationMethod) {
    if (method === "genetic" && !canRunGenetic) return;
    setSelectedMethods((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method],
    );
  }

  async function executeSequence(
    targetStudyName: string,
    targetStudyId: string,
    targetNote: string | null,
    plan: ReturnType<typeof computeStudySeedPlan>,
  ) {
    if (plan.length === 0) return;
    setRunning(true);
    setRunError(null);
    setRunSummary(null);
    const completed: string[] = [];
    const description = formatStudyDescription(
      targetStudyName,
      targetStudyId,
      targetNote,
    );

    try {
      for (let i = 0; i < plan.length; i += 1) {
        const step = plan[i];
        const label = STUDY_METHOD_LABELS[step.method];
        setProgressMsg(
          `Running batch ${i + 1}/${plan.length}: ${label} (${step.count} scenarios, seed ${step.seed})…`,
        );
        const expName = `${targetStudyName} · ${label} · Seed ${step.seed}`;
        const out = await onRunBatch({
          method: step.method,
          name: expName,
          description,
          seed: step.seed,
          count: step.count,
          studyId: targetStudyId,
          studyName: targetStudyName,
        });
        const gateNote = out.publicationState
          ? ` [${out.publicationState.toUpperCase()}]`
          : "";
        completed.push(
          `${label}: ${out.validated}/${out.validated + out.rejected} passed${gateNote}`,
        );
      }
      await onAfterRun();
      onFilterStudy(targetStudyId);
      setRunSummary(
        `Completed study "${targetStudyName}" (${completed.length} separate batch${completed.length === 1 ? "" : "es"}): ${completed.join(" · ")}.`,
      );
    } catch (err) {
      await onAfterRun().catch(() => {});
      const msg = err instanceof Error ? err.message : "Study batch run failed.";
      const partial =
        completed.length > 0
          ? ` Saved earlier batches: ${completed.join(" · ")}.`
          : "";
      setRunError(`${msg}${partial}`);
    } finally {
      setRunning(false);
      setProgressMsg(null);
    }
  }

  async function handleLaunchStudy() {
    const cleanName = studyName.trim() || defaultStudyName();
    const studyId = normalizeStudyId(cleanName);
    await executeSequence(cleanName, studyId, studyNote.trim() || null, seedPlan);
  }

  async function handleRunMissingMethod(
    study: StudyCohortSummary,
    method: GenerationMethod,
  ) {
    if (method === "genetic" && !canRunGenetic) return;
    const seedOffset =
      STUDY_CORE_METHODS.indexOf(method) * 100 + study.experimentIds.length * 17;
    const seed = (Number(baseSeed) || 1000) + Math.max(0, seedOffset);
    await executeSequence(study.studyName, study.studyId, null, [
      { method, seed, count: Math.max(3, safeCount) },
    ]);
  }

  return (
    <section
      aria-labelledby="study-synthesis-heading"
      className="rounded-lg border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="study-synthesis-heading"
            className="flex items-center gap-2 text-sm font-semibold text-slate-900"
          >
            <Layers className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Corpus Synthesis &amp; Study Plan
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Run separate single-method batches under one study label, track gate readiness, then synthesize across methods.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => go("analysis")}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
            Analysis
          </button>
          <button
            type="button"
            onClick={() => go("possibility-map")}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Compass className="h-3 w-3" aria-hidden="true" />
            Possibility Map
          </button>
          <button
            type="button"
            onClick={() => go("pdf-reports")}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            Reports
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
          >
            <FlaskConical className="h-3 w-3" aria-hidden="true" />
            {expanded ? "Hide Study Launcher" : "New Matched Study"}
            {expanded ? (
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Live pooled corpus method coverage */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STUDY_CORE_METHODS.map((method) => {
          const n = corpusByMethod[method];
          const ok = n >= 3;
          return (
            <div
              key={method}
              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <div className="text-[10.5px] font-medium text-slate-500">
                {STUDY_METHOD_LABELS[method]}
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-1">
                <span className="font-mono text-sm font-semibold text-slate-900">
                  {n}
                </span>
                <span
                  className={`text-[10px] font-medium ${
                    ok ? "text-emerald-700" : n > 0 ? "text-amber-700" : "text-slate-400"
                  }`}
                >
                  {ok ? "Ready" : n > 0 ? "< 3" : "None"}
                </span>
              </div>
            </div>
          );
        })}
        <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <div className="text-[10.5px] font-medium text-slate-500">
            Controlled (isolated)
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-1">
            <span className="font-mono text-sm font-semibold text-slate-700">
              {corpusByMethod.controlled}
            </span>
            <span className="text-[10px] text-slate-400">Excluded</span>
          </div>
        </div>
      </div>

      {/* Expandable matched cohort launcher */}
      {expanded && (
        <div className="mt-4 space-y-3 rounded-md border border-teal-200 bg-teal-50/40 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div className="md:col-span-2">
              <label
                htmlFor="study-plan-name"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Study Name
              </label>
              <input
                id="study-plan-name"
                type="text"
                value={studyName}
                onChange={(e) => setStudyName(e.target.value)}
                placeholder="e.g., Q4 Alignment Baseline"
                className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
              <p className="mt-1 text-[10.5px] text-slate-500">
                Tagged as{" "}
                <span className="font-mono">
                  [study:{normalizeStudyId(studyName || defaultStudyName())}]
                </span>{" "}
                in each batch description (works in Local &amp; Cloud Sync).
              </p>
            </div>
            <div>
              <label
                htmlFor="study-plan-seed"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Base Seed
              </label>
              <input
                id="study-plan-seed"
                type="number"
                value={baseSeed}
                onChange={(e) => setBaseSeed(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="study-plan-count"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Scenarios / Method
              </label>
              <input
                id="study-plan-count"
                type="number"
                min={1}
                max={20}
                value={countPerMethod}
                onChange={(e) => setCountPerMethod(e.target.value)}
                className={`w-full rounded border bg-white px-3 py-1.5 text-sm focus:outline-none ${
                  countTooLow
                    ? "border-amber-400 focus:border-amber-600"
                    : "border-slate-300 focus:border-teal-600"
                }`}
              />
              <p className="mt-1 text-[10.5px] text-slate-500">
                Min 3 (5+ recommended)
              </p>
            </div>
          </div>

          <div>
            <label
              htmlFor="study-plan-note"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Research Question / Note (optional)
            </label>
            <input
              id="study-plan-note"
              type="text"
              value={studyNote}
              onChange={(e) => setStudyNote(e.target.value)}
              placeholder="e.g., Compare speculative priors against current evidence signals"
              className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700">
              Methods to run (each saved as its own single-method batch)
            </span>
            <div className="flex flex-wrap gap-2">
              {STUDY_CORE_METHODS.map((method) => {
                const checked = selectedMethods.includes(method);
                const locked = method === "genetic" && !canRunGenetic;
                return (
                  <label
                    key={method}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs ${
                      locked
                        ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                        : checked
                          ? "cursor-pointer border-teal-600 bg-white font-medium text-teal-900"
                          : "cursor-pointer border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={locked}
                      onChange={() => toggleMethod(method)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    {STUDY_METHOD_LABELS[method]}
                    {locked ? " (needs 2+ validated parents)" : ""}
                  </label>
                );
              })}
            </div>
          </div>

          {countTooLow && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                Counts below 3 will flag evidence-based batches for low sample size.
              </span>
              <button
                type="button"
                onClick={() => setCountPerMethod("5")}
                className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
              >
                Set to 5
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-teal-200/80 pt-3">
            <div className="space-y-0.5 text-[11px] text-slate-600">
              <div>
                <strong>Seed schedule:</strong>{" "}
                {seedPlan.length > 0 ? (
                  <span className="font-mono">
                    {seedPlan
                      .map((s) => `${STUDY_METHOD_LABELS[s.method]} ${s.seed}`)
                      .join(" · ")}
                  </span>
                ) : (
                  "Select at least one method"
                )}
              </div>
              <div>
                <strong>Generator:</strong>{" "}
                {useOllama
                  ? `Ollama (${ollamaModel}, temp ${ollamaTemperature})`
                  : "Deterministic template (configure Ollama below to change)"}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLaunchStudy}
              disabled={isBusy || seedPlan.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {running
                ? `Running Matched Study (${formatElapsedSeconds(elapsedSec)})…`
                : `Run ${seedPlan.length} Matched Batch${seedPlan.length === 1 ? "" : "es"}`}
            </button>
          </div>
        </div>
      )}

      {progressMsg && (
        <div
          aria-live="polite"
          className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900"
        >
          {progressMsg}
        </div>
      )}
      {runSummary && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span>{runSummary}</span>
        </div>
      )}
      {runError && (
        <div
          role="alert"
          className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          {runError}
        </div>
      )}

      {/* Tagged Studies Tracker */}
      {studies.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-800">
              Active Studies ({studies.length})
            </h3>
            {activeStudyFilter !== "all" && (
              <button
                type="button"
                onClick={() => onFilterStudy("all")}
                className="text-[11px] font-medium text-teal-700 underline hover:text-teal-900"
              >
                Clear study filter
              </button>
            )}
          </div>

          <div className="space-y-2">
            {studies.map((study) => {
              const isFiltered = activeStudyFilter === study.studyId;
              const badgeCls =
                study.readiness === "ready"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : study.readiness === "attention"
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-slate-300 bg-slate-100 text-slate-700";

              return (
                <div
                  key={study.studyId}
                  className={`rounded-md border p-3 ${
                    isFiltered
                      ? "border-teal-500 bg-teal-50/40"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {study.studyName}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeCls}`}
                        >
                          {study.readiness}
                        </span>
                        <span className="font-mono text-[10.5px] text-slate-500">
                          {study.totalScenarios} scenarios · {study.experimentIds.length} batches
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onFilterStudy(isFiltered ? "all" : study.studyId)
                        }
                        aria-pressed={isFiltered}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                          isFiltered
                            ? "border-teal-700 bg-teal-700 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <Filter className="h-3 w-3" aria-hidden="true" />
                        {isFiltered ? "Filtered" : "Filter Registry"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          go(
                            "possibility-map",
                            "study=" + encodeURIComponent(study.studyId),
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Map
                      </button>
                      <button
                        type="button"
                        disabled={study.totalScenarios === 0}
                        onClick={() => {
                          const expSet = new Set(study.experimentIds);
                          const studyScenarios = scenarios.filter((s) => expSet.has(s.experiment_id));
                          generateBatchPdf(studyScenarios, study.studyName, {
                            title: `Study Batch Report: ${study.studyName}`,
                            scopeLabel: `${study.experimentIds.length} batch(es) | ${studyScenarios.length} scenario(s)`,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-40"
                        title="Download all scenarios in this study as a batch PDF"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        Batch PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => go("pdf-reports")}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Report
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {STUDY_CORE_METHODS.map((method) => {
                      const slot = study.byMethod[method];
                      const missing = slot.batchCount === 0;
                      const lockedGenetic = method === "genetic" && !canRunGenetic;
                      const tone = missing
                        ? "border-dashed border-slate-300 bg-slate-50 text-slate-500"
                        : slot.gateState === "blocked"
                          ? "border-rose-300 bg-rose-50 text-rose-800"
                          : slot.gateState === "flagged" || slot.lowSampleBatchCount > 0
                            ? "border-amber-300 bg-amber-50 text-amber-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800";

                      return (
                        <div
                          key={method}
                          className={`flex items-center justify-between gap-1 rounded border px-2 py-1 text-[11px] ${tone}`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {STUDY_METHOD_LABELS[method]}
                            </div>
                            <div className="font-mono text-[10px]">
                              {missing
                                ? "0 scenarios"
                                : `${slot.scenarioCount} · ${slot.gateState}`}
                            </div>
                          </div>
                          {missing && (
                            <button
                              type="button"
                              disabled={isBusy || lockedGenetic}
                              onClick={() => handleRunMissingMethod(study, method)}
                              title={
                                lockedGenetic
                                  ? "Needs at least 2 validated parent scenarios"
                                  : `Run a separate ${STUDY_METHOD_LABELS[method]} batch in this study`
                              }
                              className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              + Run
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
