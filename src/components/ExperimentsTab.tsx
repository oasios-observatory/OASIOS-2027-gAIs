import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import {portablePackage} from "../utils/packageEncoding";
import { experimentManifest } from "../utils/researchIntegrity";
import {
  assessStoredExperimentReproductionHint,
  buildPackageMetadata,
} from "../utils/reproductionLevels";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { AlertTriangle, Download, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { OllamaModelSelector } from "./OllamaModelSelector";
import {
  DiagnosticGateSummaryCard,
  isSampleSizeOnlyGate,
} from "./DiagnosticGateSummaryCard";
import {
  StudySynthesisPanel,
  type StudyBatchRequest,
} from "./StudySynthesisPanel";
import { parseStudyFromExperiment } from "../utils/studyPlan";
import {
  deleteExperimentCascade,
  saveExperimentExecution,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import type {
  DiagnosticGateAssessment,
  ExperimentSummary,
  GenerationMethod,
  PublicationState,
  ScenarioItem,
  SignalItem,
  ValidationRecord,
} from "../types";
import { buildScenarioDiagnostics } from "../utils/gateDiagnostics";
import { generateBatchPdf } from "../utils/generateScenarioCollectionPdf";

const METHOD_LABELS: Record<GenerationMethod, string> = {
  speculative: "Speculative",
  evidence_based: "Evidence-Based",
  genetic: "Genetic",
  multi_asi: "Multi-ASI",
  controlled: "Controlled",
};

const TIMESTAMP_ONLY_NAME_RE =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?$/;

function formatShortTimestamp(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return typeof isoOrDate === "string" ? isoOrDate : "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDefaultExperimentName(
  method: GenerationMethod,
  seed: number | string | null | undefined,
  date = new Date()
): string {
  const label = METHOD_LABELS[method] ?? "Experiment";
  const seedPart =
    seed !== null && seed !== undefined && String(seed).trim() !== ""
      ? ` · Seed ${seed}`
      : "";
  return `${label} Batch${seedPart} · ${formatShortTimestamp(date)}`;
}

function isTimestampOnlyName(rawName: string | null | undefined): boolean {
  const trimmed = rawName?.trim() ?? "";
  return !trimmed || TIMESTAMP_ONLY_NAME_RE.test(trimmed);
}

function resolveExperimentDisplayName(exp: ExperimentSummary): {
  title: string;
  autoNamed: boolean;
} {
  const raw = exp.name?.trim() ?? "";
  if (raw && !TIMESTAMP_ONLY_NAME_RE.test(raw)) {
    return { title: raw, autoNamed: false };
  }
  const label = METHOD_LABELS[exp.generation_method] ?? "Experiment";
  const seedPart =
    exp.random_seed !== null && exp.random_seed !== undefined
      ? ` · Seed ${exp.random_seed}`
      : "";
  return {
    title: `${label} Run${seedPart}`,
    autoNamed: true,
  };
}

function formatModelLabel(models: string[]): string {
  if (models.length === 0) return "—";
  return models
    .map((m) =>
      m === "oasios-deterministic-template-v2" ? "deterministic-v2" : m
    )
    .join(", ");
}

const OLLAMA_PREFS_STORAGE_KEY = "oasios_experiments_ollama_prefs_v1";

interface StoredOllamaPrefs {
  useOllama: boolean;
  ollamaModel: string;
  ollamaTemperature: number;
}

function loadStoredOllamaPrefs(): StoredOllamaPrefs {
  const defaults: StoredOllamaPrefs = {
    useOllama: false,
    ollamaModel: "Gemma3:4b",
    ollamaTemperature: 0.7,
  };
  try {
    const raw = window.localStorage.getItem(OLLAMA_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StoredOllamaPrefs>;
    return {
      useOllama:
        typeof parsed.useOllama === "boolean" ? parsed.useOllama : defaults.useOllama,
      ollamaModel:
        typeof parsed.ollamaModel === "string" && parsed.ollamaModel.trim()
          ? parsed.ollamaModel.trim()
          : defaults.ollamaModel,
      ollamaTemperature:
        typeof parsed.ollamaTemperature === "number" &&
        Number.isFinite(parsed.ollamaTemperature)
          ? Math.max(0, Math.min(1.5, parsed.ollamaTemperature))
          : defaults.ollamaTemperature,
    };
  } catch {
    return defaults;
  }
}

export function ExperimentsTab({
  user,
  experiments,
  signals,
  parameterSets,
  scenarios,
  validationRecords,
  diagnosticGate = null,
  onRefresh,
  onInspectExperimentScenarios,
}: {
  user: User | null;
  experiments: ExperimentSummary[];
  signals: SignalItem[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  validationRecords: ValidationRecord[];
  diagnosticGate?: DiagnosticGateAssessment | null;
  onRefresh: () => Promise<void>;
  onInspectExperimentScenarios: (experimentId: string) => void;
}) {
  function manifestButton(exp: ExperimentSummary) {
    const expScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
    const missingManifestCount = expScenarios.filter(
      (s) => !Object.hasOwn(s.assembled_data?.provenance ?? {}, "generation_manifest"),
    ).length;
    const deterministicTemplateCount = expScenarios.filter(
      (s) => s.model_name === "oasios-deterministic-template-v2",
    ).length;
    const seededCount = expScenarios.filter(
      (s) =>
        s.generation_method === "speculative" &&
        typeof s.random_seed === "number" &&
        Number.isInteger(s.random_seed) &&
        !s.assembled_data?.provenance?.counterfactual_branch,
    ).length;
    const hint = assessStoredExperimentReproductionHint({
      scenarioCount: expScenarios.length,
      missingManifestCount,
      deterministicTemplateCount,
      seededCount,
    });
    return <div className="space-y-1">
      <div
        className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
        title={hint.detail}
      >
        {hint.label}
      </div>
      {manifestDownload(exp)}
      <button type="button" className="block text-xs font-medium text-teal-800 hover:underline"
        onClick={async () => {
          try {
            const data = user ? experimentManifest(exp,scenarios,parameterSets,validationRecords)
              : await fetch("/api/experiments/"+encodeURIComponent(exp.id)+"/manifest").then(r=>{
                if(!r.ok)throw Error("Cannot load this experiment");
                return r.json();
              });
            if(!data.scenarios.length || (data.inventory.expected_scenarios != null &&
              data.inventory.expected_scenarios !== data.scenarios.length)) throw Error("A complete, nonempty scenario inventory is required.");
            const metadata = buildPackageMetadata(data, {
              workingState: "browser_export",
              runtime: "browser",
            });
            const pkg=await portablePackage(data, { metadata });
            const link=document.createElement("a");
            link.href=URL.createObjectURL(new Blob([JSON.stringify(pkg,null,2)],{type:"application/json"}));
            link.download="oasios-package-"+pkg.sha256.slice(0,12)+".json";
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),5000);
          } catch(e) {setErrorMsg((e as Error).message);}
        }}>Download research package</button>
    </div>;
  }
  function manifestDownload(exp: ExperimentSummary) {
    if (!user) return (
      <a className="block text-xs font-medium text-teal-800 hover:underline"
        href={`/api/experiments/${encodeURIComponent(exp.id)}/manifest`} download
        aria-label={`Download research manifest for ${exp.name}`}>Download manifest</a>
    );
    return (
      <button type="button" className="block text-xs font-medium text-teal-800 hover:underline"
        aria-label={`Download research manifest for ${exp.name}`}
        onClick={() => {
          const manifest = experimentManifest(exp, scenarios, parameterSets, validationRecords);
          const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], {type: "application/json"}));
          const link = document.createElement("a");
          link.href = url;
          link.download = `oasios-manifest-${exp.id}.json`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}>Download manifest</button>
    );
  }

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<GenerationMethod>("speculative");
  const [seed, setSeed] = useState("300");
  const [ontologyVersion, setOntologyVersion] = useState<"1.0" | "2.0">("2.0");
  const [runCount, setRunCount] = useState("3");
  const [minRelevance, setMinRelevance] = useState("0.2");
  const [evidenceWeight, setEvidenceWeight] = useState("0.65");
  const [classification, setClassification] = useState("");
  const [maxSignals, setMaxSignals] = useState("");
  const [gateFilter, setGateFilter] = useState<
    "all" | "blocked" | "boilerplate" | "flagged" | "cleared"
  >("all");
  const [studyFilter, setStudyFilter] = useState<string>("all");
  const [excludeUnverifiedSources, setExcludeUnverifiedSources] = useState(true);
  const [useOllama, setUseOllama] = useState<boolean>(
    () => loadStoredOllamaPrefs().useOllama
  );
  const [ollamaModel, setOllamaModel] = useState<string>(
    () => loadStoredOllamaPrefs().ollamaModel
  );
  const [ollamaTemperature, setOllamaTemperature] = useState<number>(
    () => loadStoredOllamaPrefs().ollamaTemperature
  );
  const [requireLlm, setRequireLlm] = useState(false);
  const [ollamaToggleTouched, setOllamaToggleTouched] = useState(false);

  useEffect(() => {
    try {
      const payload: StoredOllamaPrefs = {
        useOllama,
        ollamaModel,
        ollamaTemperature,
      };
      window.localStorage.setItem(OLLAMA_PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or access errors
    }
  }, [useOllama, ollamaModel, ollamaTemperature]);

  function computeExistingSignalUsage(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const sc of scenarios) {
      if (sc.generation_method !== "evidence_based") continue;
      for (const link of sc.linked_signals ?? []) {
        counts[link.signal_id] = (counts[link.signal_id] ?? 0) + 1;
      }
    }
    return counts;
  }

  const [gateOverrides, setGateOverrides] = useState<
    Record<string, DiagnosticGateAssessment>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingElapsedSec = useElapsedTimer(creating);
  const rowBusyElapsedSec = useElapsedTimer(Boolean(busyId), busyId);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackLinks, setFeedbackLinks] = useState<
    Array<{ label: string; experimentId: string }>
  >([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function deriveExperimentGate(exp: ExperimentSummary): {
    state: PublicationState | null;
    summary: string;
    canResample: boolean;
    fullGate: DiagnosticGateAssessment | null;
  } {
    const gate = gateOverrides[exp.id] ?? exp.diagnostic_gate ?? null;
    if (gate) {
      const reasonMsg =
        gate.blocking_reasons[0]?.message ??
        gate.flag_reasons[0]?.message ??
        `n_eff=${gate.metrics.evidence_n_eff ?? gate.metrics.batch_n_eff}, top1=${gate.metrics.top1_provenance_capture_pct}%`;
      return {
        state: gate.publication_state,
        summary: reasonMsg,
        canResample: gate.can_resample && exp.generation_method === "evidence_based",
        fullGate: gate,
      };
    }

    const expScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
    if (expScenarios.length === 0) {
      return { state: null, summary: "No scenarios yet", canResample: false, fullGate: null };
    }

    const validatedIds = new Set(
      expScenarios.filter((s) => s.status === "validated").map((s) => s.id)
    );
    const latestSemBySc = new Map<string, ValidationRecord>();
    for (const vr of validationRecords) {
      if (!validatedIds.has(vr.scenario_id) || vr.validation_stage !== "semantic") continue;
      const prev = latestSemBySc.get(vr.scenario_id);
      if (!prev || vr.correction_iteration >= prev.correction_iteration) {
        latestSemBySc.set(vr.scenario_id, vr);
      }
    }
    let semWarnings = 0;
    for (const vr of latestSemBySc.values()) {
      semWarnings += vr.warnings.length;
    }

    const evSc = expScenarios.filter((s) => s.generation_method === "evidence_based");
    let top1Pct = 0;
    if (evSc.length > 0) {
      const counts = new Map<string, number>();
      for (const sc of evSc) {
        const uniq = new Set((sc.linked_signals ?? []).map((l) => l.signal_id));
        for (const sigId of uniq) {
          counts.set(sigId, (counts.get(sigId) ?? 0) + 1);
        }
      }
      const maxHits = Math.max(0, ...counts.values());
      if (evSc.length >= 3 || maxHits >= 2) {
        top1Pct = Math.round((maxHits / evSc.length) * 1000) / 10;
      }
    }

    if (semWarnings > 0) {
      return {
        state: "blocked",
        summary: `${semWarnings} semantic warning(s) on validated scenarios`,
        canResample: exp.generation_method === "evidence_based",
        fullGate: null,
      };
    }
    if (top1Pct > 35) {
      return {
        state: "blocked",
        summary: `Top-1 provenance capture ${top1Pct}% (> 35%)`,
        canResample: exp.generation_method === "evidence_based",
        fullGate: null,
      };
    }
    if (expScenarios.some((s) => s.status === "rejected")) {
      return {
        state: "flagged",
        summary: "Contains rejected scenario(s)",
        canResample: exp.generation_method === "evidence_based",
        fullGate: null,
      };
    }
    if (evSc.length > 0 && evSc.length < 3) {
      return {
        state: "flagged",
        summary: `Batch has ${evSc.length} evidence scenario${evSc.length === 1 ? "" : "s"}, below the 3-scenario minimum; n_eff cannot reach 3.0 regardless of scenario quality. Run a larger batch (at least 5 scenarios).`,
        canResample: true,
        fullGate: null,
      };
    }
    return {
      state: "cleared",
      summary: "Gate cleared",
      canResample: false,
      fullGate: null,
    };
  }

  function formatGateFeedbackSuffix(gate?: DiagnosticGateAssessment | null): string {
    if (!gate) return "";
    if (gate.publication_state === "blocked") {
      const reasons = gate.blocking_reasons.map((r) => r.code).join(", ");
      return ` Gate: BLOCKED (${reasons}) — persisted for audit.`;
    }
    if (gate.publication_state === "flagged") {
      return ` Gate: FLAGGED (${gate.flag_reasons.map((r) => r.code).join(", ")}).`;
    }
    return " Gate: CLEARED.";
  }

  async function handleCreateAndRun(e: FormEvent) {
    e.preventDefault();
    const effectiveName =
      name.trim() || formatDefaultExperimentName(method, Number(seed) || 200);
    setCreating(true);
    setErrorMsg(null);
    setFeedback(null);
    setFeedbackLinks([]);
    try {
      if (user) {
        if (method === "genetic") {
          const parents = scenarios.filter((s) => s.status === "validated").slice(0, 4);
          if (parents.length < 2) {
            throw new Error(
              "Cross-breeding requires at least 2 existing scenarios. Generate speculative or evidence-based scenarios first."
            );
          }
          const res = await fetch("/api/pipeline/evolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              experiment_name: effectiveName,
              description: description.trim() || null,
              parent_scenarios: parents,
              archive_scenarios: scenarios,
              generations: 3,
              population_size: 8,
              offspring_count: Math.max(1, Math.min(8, Number(runCount) || 3)),
              breeding_mode: "crossover_and_mutation",
              crossover_strategy: "two_point_domain",
              objective: "balanced",
              mutation_rate: 0.35,
              mutation_strength: 0.22,
              random_seed: Number(seed) || 200,
              use_ollama: useOllama,
              model: ollamaModel,
              temperature: useOllama ? ollamaTemperature : undefined,
              ontology_version: ontologyVersion,
            }),
          });
          const evoJson = await res.json();
          if (!res.ok) {
            throw new Error(evoJson.error || "Genetic evolution failed");
          }

          await saveExperimentExecution(user.uid, {
            experiment: evoJson.experiment,
            parameterSets: evoJson.parameterSets,
            scenarios: evoJson.scenarios,
            validationRecords: evoJson.validationRecords,
            isNewExperiment: true,
          });

          if (evoJson.diagnostic_gate && evoJson.experiment?.id) {
            setGateOverrides((prev) => ({
              ...prev,
              [evoJson.experiment.id]: evoJson.diagnostic_gate as DiagnosticGateAssessment,
            }));
          }

          setFeedback(
            `Saved evolution '${effectiveName}' to workspace: ${evoJson.validated} validated, ${evoJson.rejected} rejected.${formatGateFeedbackSuffix(evoJson.diagnostic_gate)}`
          );
          setName("");
          setDescription("");
          await onRefresh();
          return;
        }

        const res = await fetch("/api/pipeline/execute-experiment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: effectiveName,
            description: description.trim() || null,
            generation_method: method,
            random_seed: Number(seed) || 200,
            count: Number(runCount) || 3,
            signals,
            use_ollama: useOllama,
            allow_template_fallback: useOllama ? !requireLlm : true,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
            classification: classification || null,
            min_relevance: Number(minRelevance),
            max_signals: (() => {
              const trimmed = maxSignals.trim();
              if (!trimmed) return null;
              const n = Math.trunc(Number(trimmed));
              return Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : null;
            })(),
            evidence_weight: Number(evidenceWeight),
            exclude_unverified_sources: excludeUnverifiedSources,
            existing_signal_usage: computeExistingSignalUsage(),
            ontology_version: ontologyVersion,
          }),
        });
        const runJson = await res.json();
        if (!res.ok) {
          throw new Error(runJson.error || "Experiment execution failed");
        }

        await saveExperimentExecution(user.uid, {
          experiment: runJson.experiment,
          parameterSets: runJson.parameterSets,
          scenarios: runJson.scenarios,
          validationRecords: runJson.validationRecords,
          isNewExperiment: true,
        });

        if (runJson.diagnostic_gate && runJson.experiment?.id) {
          setGateOverrides((prev) => ({
            ...prev,
            [runJson.experiment.id]: runJson.diagnostic_gate as DiagnosticGateAssessment,
          }));
        }

        setFeedback(
          `Saved '${effectiveName}' to workspace: ${runJson.validated} validated, ${runJson.rejected} rejected.${formatGateFeedbackSuffix(runJson.diagnostic_gate)}`
        );
        setName("");
        setDescription("");
        await onRefresh();
        return;
      }

      // Signed-out ephemeral preview mode
      if (method === "genetic") {
        const res = await fetch("/api/evolution/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            experiment_name: effectiveName,
            description: description.trim() || null,
            generations: 3,
            population_size: 8,
            offspring_count: Math.max(1, Math.min(8, Number(runCount) || 3)),
            breeding_mode: "crossover_and_mutation",
            crossover_strategy: "two_point_domain",
            objective: "balanced",
            mutation_rate: 0.35,
            mutation_strength: 0.22,
            random_seed: Number(seed) || 200,
            use_ollama: useOllama,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
            ontology_version: ontologyVersion,
          }),
        });
        const evoJson = await res.json();
        if (!res.ok) {
          throw new Error(evoJson.error || "Genetic evolution failed");
        }
        setFeedback(
          `Evolved '${effectiveName}': ${evoJson.validated} validated, ${evoJson.rejected} rejected (preview memory only).${formatGateFeedbackSuffix(evoJson.diagnostic_gate)}`
        );
        setName("");
        setDescription("");
        await onRefresh();
        return;
      }

      const createRes = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: effectiveName,
          description: description.trim() || null,
          generation_method: method,
          random_seed: Number(seed) || 200,
        }),
      });
      const createdJson = await createRes.json();
      if (!createRes.ok) {
        throw new Error(createdJson.error || "Failed to create experiment");
      }

      const expId = createdJson.experiment.id as string;

      const runRes = await fetch(`/api/experiments/${expId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: Number(runCount) || 3,
          use_ollama: useOllama,
          allow_template_fallback: useOllama ? !requireLlm : true,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
          classification: classification || null,
          min_relevance: Number(minRelevance),
          max_signals: (() => {
            const trimmed = maxSignals.trim();
            if (!trimmed) return null;
            const n = Math.trunc(Number(trimmed));
            return Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : null;
          })(),
          evidence_weight: Number(evidenceWeight),
          exclude_unverified_sources: excludeUnverifiedSources,
          ontology_version: ontologyVersion,
        }),
      });
      const runJson = await runRes.json();
      if (!runRes.ok) {
        throw new Error(runJson.error || "Experiment run failed");
      }
      setFeedback(
        `Executed '${effectiveName}': ${runJson.validated} validated, ${runJson.rejected} rejected (preview memory only).${formatGateFeedbackSuffix(runJson.diagnostic_gate)}`
      );

      setName("");
      setDescription("");
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Operation failed");
    } finally {
      setCreating(false);
    }
  }

  async function handleRunMore(exp: ExperimentSummary) {
    setBusyId(exp.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (user) {
        if (exp.generation_method === "genetic") {
          const parents = scenarios.filter((s) => s.status === "validated").slice(0, 4);
          if (parents.length < 2) {
            throw new Error("At least 2 validated parent scenarios are required.");
          }
          const existingParamCount = parameterSets.filter(
            (p) => p.experiment_id === exp.id
          ).length;
          const existingOnto: "1.0" | "2.0" = scenarios.some(
            (s) =>
              s.experiment_id === exp.id &&
              (s.ontology_version === "2.0" || Boolean(s.emergence_ontology_v2))
          )
            ? "2.0"
            : "1.0";
          const res = await fetch("/api/pipeline/evolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              experiment_name: exp.name,
              description: exp.description,
              parent_scenarios: parents,
              archive_scenarios: scenarios,
              generations: 2,
              population_size: 6,
              offspring_count: 2,
              breeding_mode: "crossover_and_mutation",
              crossover_strategy: "uniform_domain",
              objective: "max_novelty",
              mutation_rate: 0.35,
              mutation_strength: 0.22,
              random_seed: (exp.random_seed ?? 400) + existingParamCount * 17,
              use_ollama: useOllama,
              model: ollamaModel,
              temperature: useOllama ? ollamaTemperature : undefined,
              ontology_version: existingOnto,
            }),
          });
          const evoJson = await res.json();
          if (!res.ok) {
            throw new Error(evoJson.error || `HTTP ${res.status}`);
          }
          await saveExperimentExecution(user.uid, {
            experiment: { ...exp, status: "completed", completed_at: new Date().toISOString() },
            parameterSets: (evoJson.parameterSets as ParameterSetDoc[]).map((ps) => ({
              ...ps,
              experiment_id: exp.id,
            })),
            scenarios: (evoJson.scenarios as ScenarioItem[]).map((sc) => ({
              ...sc,
              experiment_id: exp.id,
            })),
            validationRecords: (evoJson.validationRecords as ValidationRecord[]).map((vr) => ({
              ...vr,
              experiment_id: exp.id,
            })),
            isNewExperiment: false,
          });
          setFeedback(
            `Evolved and saved 2 more scenarios for '${exp.name}' (${evoJson.validated} validated, ${evoJson.rejected} rejected).`
          );
          await onRefresh();
          return;
        }

        const existingParamCount = parameterSets.filter(
          (p) => p.experiment_id === exp.id
        ).length;
        const existingOnto: "1.0" | "2.0" = scenarios.some(
          (s) =>
            s.experiment_id === exp.id &&
            (s.ontology_version === "2.0" || Boolean(s.emergence_ontology_v2))
        )
          ? "2.0"
          : "1.0";
        const res = await fetch("/api/pipeline/execute-experiment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            experiment_id: exp.id,
            name: exp.name,
            description: exp.description,
            generation_method: exp.generation_method,
            random_seed: exp.random_seed,
            created_at: exp.created_at,
            count: 2,
            existing_parameter_count: existingParamCount,
            signals,
            use_ollama: useOllama,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
            exclude_unverified_sources: excludeUnverifiedSources,
            existing_signal_usage: computeExistingSignalUsage(),
            ontology_version: existingOnto,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        await saveExperimentExecution(user.uid, {
          experiment: json.experiment,
          parameterSets: json.parameterSets,
          scenarios: json.scenarios,
          validationRecords: json.validationRecords,
          isNewExperiment: false,
        });
        if (json.diagnostic_gate) {
          setGateOverrides((prev) => ({
            ...prev,
            [exp.id]: json.diagnostic_gate as DiagnosticGateAssessment,
          }));
        }
        setFeedback(
          `Generated and saved 2 more scenarios for '${exp.name}' (${json.validated} validated, ${json.rejected} rejected).${formatGateFeedbackSuffix(json.diagnostic_gate)}`
        );
        await onRefresh();
        return;
      }

      const existingOnto: "1.0" | "2.0" = scenarios.some(
        (s) =>
          s.experiment_id === exp.id &&
          (s.ontology_version === "2.0" || Boolean(s.emergence_ontology_v2))
      )
        ? "2.0"
        : "1.0";
      const res = await fetch(`/api/experiments/${exp.id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: 2,
          use_ollama: useOllama,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
          exclude_unverified_sources: excludeUnverifiedSources,
          ontology_version: existingOnto,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setFeedback(
        `Generated 2 more scenarios for '${exp.name}' (${json.validated} validated, ${json.rejected} rejected).${formatGateFeedbackSuffix(json.diagnostic_gate)}`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run experiment");
    } finally {
      setBusyId(null);
    }
  }

  function formatResampleLlmFeedback(
    gate: DiagnosticGateAssessment | null | undefined,
    generatedScenarios: ScenarioItem[] | undefined
  ): string {
    const prov = gate?.resample_provenance;
    if (!prov) return "";
    const parts: string[] = [];
    const inheritedItems: string[] = [];
    if (prov.use_ollama_source === "inherited") {
      inheritedItems.push(`use_ollama=${String(prov.use_ollama ?? false)}`);
    }
    if (prov.model_source === "inherited" && prov.model) {
      inheritedItems.push(`model=${prov.model}`);
    }
    if (
      prov.temperature_source === "inherited" &&
      prov.temperature !== null &&
      prov.temperature !== undefined
    ) {
      inheritedItems.push(`temperature=${prov.temperature}`);
    }
    if (inheritedItems.length > 0) {
      parts.push(`Inherited from source batch: ${inheritedItems.join(", ")}.`);
    }

    const usedTemplate =
      Array.isArray(generatedScenarios) && generatedScenarios.length > 0
        ? generatedScenarios.every(
            (s) => s.model_name === "oasios-deterministic-template-v2"
          )
        : prov.use_ollama === false;

    if (prov.source_batch_use_ollama === true && usedTemplate) {
      const sourceModel = prov.source_batch_model ?? "an Ollama LLM";
      if (prov.use_ollama === false) {
        parts.push(
          `Warning: Re-sample used the deterministic template generator (Ollama was not requested). Source batch used ${sourceModel}.`
        );
      } else {
        parts.push(
          `Warning: Re-sample fell back to the deterministic template generator. Source batch used ${sourceModel}.`
        );
      }
    }

    return parts.length > 0 ? ` ${parts.join(" ")}` : "";
  }

  async function handleResampleBlocked(exp: ExperimentSummary, currentGateState: PublicationState | null) {
    setBusyId(exp.id);
    setErrorMsg(null);
    setFeedback(null);
    setFeedbackLinks([]);
    try {
      const sourceScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
      const llmOverrides = ollamaToggleTouched
        ? {
            use_ollama: useOllama,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
          }
        : {};

      if (user) {
        const res = await fetch("/api/pipeline/resample-experiment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source_experiment_id: exp.id,
            source_experiment_name: exp.name,
            description: exp.description,
            random_seed: exp.random_seed ?? 200,
            count: Math.max(5, exp.counts?.scenarios_total ?? 5),
            signals,
            ...llmOverrides,
            exclude_unverified_sources: excludeUnverifiedSources,
            previous_publication_state: currentGateState ?? "blocked",
            source_scenarios: sourceScenarios,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        await saveExperimentExecution(user.uid, {
          experiment: json.experiment,
          parameterSets: json.parameterSets,
          scenarios: json.scenarios,
          validationRecords: json.validationRecords,
          isNewExperiment: true,
        });
        if (json.diagnostic_gate && json.experiment?.id) {
          setGateOverrides((prev) => ({
            ...prev,
            [json.experiment.id]: json.diagnostic_gate as DiagnosticGateAssessment,
          }));
        }
        setFeedback(
          `Re-sampled '${exp.name}' into recovery batch '${json.experiment.name}' (original kept for audit).${formatGateFeedbackSuffix(json.diagnostic_gate)}${formatResampleLlmFeedback(json.diagnostic_gate, json.scenarios)}`
        );
        setFeedbackLinks([
          { label: "Audit original batch", experimentId: exp.id },
          ...(json.experiment?.id
            ? [{ label: "Inspect new batch", experimentId: json.experiment.id as string }]
            : []),
        ]);
        await onRefresh();
        return;
      }

      const res = await fetch(`/api/experiments/${exp.id}/resample`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: Math.max(5, exp.counts?.scenarios_total ?? 5),
          ...llmOverrides,
          exclude_unverified_sources: excludeUnverifiedSources,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setFeedback(
        `Programmatic re-sampling created '${json.experiment.name}' (original blocked batch preserved for audit).${formatGateFeedbackSuffix(json.diagnostic_gate)}${formatResampleLlmFeedback(json.diagnostic_gate, json.scenarios)}`
      );
      setFeedbackLinks([
        { label: "Audit original batch", experimentId: exp.id },
        ...(json.experiment?.id
          ? [{ label: "Inspect new batch", experimentId: json.experiment.id as string }]
          : []),
      ]);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Re-sampling failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(expId: string) {
    setBusyId(expId);
    setErrorMsg(null);
    try {
      if (user) {
        const parameterSetIds = parameterSets
          .filter((p) => p.experiment_id === expId)
          .map((p) => p.id);
        const expScenarios = scenarios.filter((s) => s.experiment_id === expId);
        const scenarioIds = expScenarios.map((s) => s.id);
        const scenarioIdSet = new Set(scenarioIds);
        const validationIds = validationRecords
          .filter(
            (v) => v.experiment_id === expId || scenarioIdSet.has(v.scenario_id)
          )
          .map((v) => v.id);

        await deleteExperimentCascade(user.uid, expId, {
          parameterSetIds,
          scenarioIds,
          validationIds,
        });
        await onRefresh();
        return;
      }

      const res = await fetch(`/api/experiments/${expId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  }

  // Build set of scenario IDs involved in corpus-level hard-gate colliding/duplicate pairs
  // (catches cross-experiment boilerplate collisions that single-batch gates may miss).
  const corpusCollidingScenarioIds = new Set<string>();
  for (const pair of diagnosticGate?.colliding_pairs ?? []) {
    if (
      pair.exact_duplicate ||
      pair.near_duplicate ||
      (pair.contributes_to_hard_gate && !pair.template_overlap)
    ) {
      corpusCollidingScenarioIds.add(pair.scenario_a_id);
      corpusCollidingScenarioIds.add(pair.scenario_b_id);
    }
  }

  const experimentRows = experiments.map((exp) => {
    const gateInfo = deriveExperimentGate(exp);
    const fullGate = gateInfo.fullGate;
    const hasBatchBoilerplateReason = Boolean(
      fullGate?.blocking_reasons.some(
        (r) => r.code === "BOILERPLATE_RATE_EXCEEDED" || r.code === "DUPLICATE_NARRATIVE",
      ) ||
        fullGate?.flag_reasons.some(
          (r) => r.code === "BOILERPLATE_RATE_EXCEEDED" || r.code === "DUPLICATE_NARRATIVE",
        ),
    );
    const batchBoilerplateRate =
      fullGate?.metrics.unrelated_boilerplate_rate_pct ?? fullGate?.metrics.boilerplate_rate_pct;
    const maxBoilerplatePct = fullGate?.thresholds.max_boilerplate_rate_pct ?? 10;
    const hasBatchBoilerplateRate =
      typeof batchBoilerplateRate === "number" && batchBoilerplateRate > maxBoilerplatePct;
    const hasCorpusCollision =
      corpusCollidingScenarioIds.size > 0 &&
      scenarios.some((s) => s.experiment_id === exp.id && corpusCollidingScenarioIds.has(s.id));

    const studyTag = parseStudyFromExperiment(exp);

    return {
      exp,
      gateInfo,
      studyTag,
      failsBoilerplate:
        hasBatchBoilerplateReason || hasBatchBoilerplateRate || hasCorpusCollision,
    };
  });

  async function handleRunStudyBatch(req: StudyBatchRequest): Promise<{
    experimentName: string;
    validated: number;
    rejected: number;
    publicationState?: string;
  }> {
    if (user) {
      const parentScenarios =
        req.method === "genetic"
          ? scenarios
              .filter(
                (s) =>
                  s.status === "validated" &&
                  s.generation_method !== "controlled",
              )
              .slice(0, 12)
          : undefined;

      const res = await fetch("/api/pipeline/execute-experiment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: req.name,
          description: req.description,
          generation_method: req.method,
          random_seed: req.seed,
          count: req.count,
          signals,
          use_ollama: useOllama,
          allow_template_fallback: useOllama ? !requireLlm : true,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
          classification: classification || null,
          min_relevance: Number(minRelevance),
          max_signals: (() => {
            const trimmed = maxSignals.trim();
            if (!trimmed) return null;
            const n = Math.trunc(Number(trimmed));
            return Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : null;
          })(),
          evidence_weight: Number(evidenceWeight),
          exclude_unverified_sources: excludeUnverifiedSources,
          existing_signal_usage: computeExistingSignalUsage(),
          ...(req.method === "genetic"
            ? {
                parent_scenarios: parentScenarios,
                archive_scenarios: scenarios.filter(
                  (s) => s.generation_method !== "controlled",
                ),
                generations: 3,
                population_size: 8,
                offspring_count: Math.max(1, Math.min(8, req.count)),
                breeding_mode: "crossover_and_mutation",
                crossover_strategy: "two_point_domain",
                objective: "balanced",
                mutation_rate: 0.35,
                mutation_strength: 0.22,
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Failed to run ${req.method} batch`);
      }

      const expWithStudy = {
        ...json.experiment,
        description: req.description,
      };
      await saveExperimentExecution(user.uid, {
        experiment: expWithStudy,
        parameterSets: json.parameterSets,
        scenarios: json.scenarios,
        validationRecords: json.validationRecords,
        isNewExperiment: true,
      });

      if (json.diagnostic_gate && json.experiment?.id) {
        setGateOverrides((prev) => ({
          ...prev,
          [json.experiment.id]: json.diagnostic_gate as DiagnosticGateAssessment,
        }));
      }

      return {
        experimentName: expWithStudy.name as string,
        validated: Number(json.validated ?? 0),
        rejected: Number(json.rejected ?? 0),
        publicationState: json.diagnostic_gate?.publication_state,
      };
    }

    // Signed-out ephemeral preview mode
    if (req.method === "genetic") {
      const res = await fetch("/api/evolution/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experiment_name: req.name,
          description: req.description,
          generations: 3,
          population_size: 8,
          offspring_count: Math.max(1, Math.min(8, req.count)),
          breeding_mode: "crossover_and_mutation",
          crossover_strategy: "two_point_domain",
          objective: "balanced",
          mutation_rate: 0.35,
          mutation_strength: 0.22,
          random_seed: req.seed,
          use_ollama: useOllama,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Genetic evolution failed");
      return {
        experimentName: req.name,
        validated: Number(json.validated ?? 0),
        rejected: Number(json.rejected ?? 0),
        publicationState: json.diagnostic_gate?.publication_state,
      };
    }

    const createRes = await fetch("/api/experiments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: req.name,
        description: req.description,
        generation_method: req.method,
        random_seed: req.seed,
      }),
    });
    const createdJson = await createRes.json();
    if (!createRes.ok) {
      throw new Error(createdJson.error || "Failed to create experiment");
    }
    const expId = createdJson.experiment.id as string;
    const runRes = await fetch(`/api/experiments/${expId}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        count: req.count,
        use_ollama: useOllama,
        allow_template_fallback: useOllama ? !requireLlm : true,
        model: ollamaModel,
        temperature: useOllama ? ollamaTemperature : undefined,
        classification: classification || null,
        min_relevance: Number(minRelevance),
        max_signals: (() => {
          const trimmed = maxSignals.trim();
          if (!trimmed) return null;
          const n = Math.trunc(Number(trimmed));
          return Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : null;
        })(),
        evidence_weight: Number(evidenceWeight),
        exclude_unverified_sources: excludeUnverifiedSources,
      }),
    });
    const runJson = await runRes.json();
    if (!runRes.ok) {
      throw new Error(runJson.error || `Failed to run ${req.method} batch`);
    }
    return {
      experimentName: req.name,
      validated: Number(runJson.validated ?? 0),
      rejected: Number(runJson.rejected ?? 0),
      publicationState: runJson.diagnostic_gate?.publication_state,
    };
  }

  const blockedExpCount = experimentRows.filter((r) => r.gateInfo.state === "blocked").length;
  const boilerplateExpCount = experimentRows.filter((r) => r.failsBoilerplate).length;
  const flaggedExpCount = experimentRows.filter((r) => r.gateInfo.state === "flagged").length;
  const clearedExpCount = experimentRows.filter((r) => r.gateInfo.state === "cleared").length;
  const activeStudyName =
    studyFilter === "all"
      ? null
      : experimentRows.find((r) => r.studyTag?.studyId === studyFilter)?.studyTag
          ?.studyName ?? studyFilter;
  const filteredRows = experimentRows.filter((r) => {
    if (studyFilter !== "all" && r.studyTag?.studyId !== studyFilter) return false;
    if (gateFilter === "all") return true;
    if (gateFilter === "boilerplate") return r.failsBoilerplate;
    return r.gateInfo.state === gateFilter;
  });
  const corpusSampleOnly = diagnosticGate ? isSampleSizeOnlyGate(diagnosticGate) : false;

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreateAndRun}
        className="rounded-lg border border-slate-200 bg-white p-5"
      >
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-teal-700" />
          Configure & Run New Experiment
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Experiment Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={formatDefaultExperimentName(method, seed || "200")}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
            <p className="mt-1 text-[10.5px] text-slate-400">
              Leave blank to auto-name from method, seed, and timestamp.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Generation Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as GenerationMethod)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            >
              <option value="speculative">speculative</option>
              <option value="evidence_based">evidence_based</option>
              <option value="genetic">genetic (evolution)</option>
              <option value="multi_asi">multi_asi (interacting ASIs)</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Base Seed
              </label>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="experiment-ontology-version"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Ontology
              </label>
              <select
                id="experiment-ontology-version"
                value={ontologyVersion}
                onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="1.0">1.0</option>
                <option value="2.0">2.0</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="experiment-run-count"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Count
              </label>
              <input
                id="experiment-run-count"
                type="number"
                min={1}
                max={20}
                value={runCount}
                onChange={(e) => setRunCount(e.target.value)}
                aria-invalid={
                  runCount.trim() !== "" &&
                  Number.isFinite(Number(runCount)) &&
                  Math.trunc(Number(runCount)) < 3
                }
                aria-describedby="experiment-run-count-hint"
                className={`w-full rounded border px-3 py-1.5 text-sm focus:outline-none ${
                  runCount.trim() !== "" &&
                  Number.isFinite(Number(runCount)) &&
                  Math.trunc(Number(runCount)) < 3
                    ? "border-amber-400 bg-amber-50/40 focus:border-amber-600"
                    : "border-slate-300 focus:border-teal-600"
                }`}
              />
              <p
                id="experiment-run-count-hint"
                className="mt-1 text-[10.5px] text-slate-400"
              >
                Min 3 per batch{method === "evidence_based" ? " (5+ rec.)" : ""}
              </p>
            </div>
          </div>
        </div>

        {(() => {
          const trimmed = runCount.trim();
          const parsedCount = trimmed === "" ? 3 : Math.trunc(Number(trimmed));
          if (!Number.isFinite(parsedCount) || parsedCount >= 3) return null;
          const displayCount = Math.max(0, parsedCount);
          return (
            <div
              role="alert"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span>
                  {method === "evidence_based" ? (
                    <>
                      <strong>Below 3-scenario minimum ({displayCount}).</strong>{" "}
                      Evidence-based batches with fewer than 3 scenarios cannot reach{" "}
                      <span className="font-mono">n_eff &ge; 3.0</span> and will be flagged
                      regardless of scenario quality. Use at least 3 scenarios (5+ recommended).
                    </>
                  ) : (
                    <>
                      <strong>Below 3-scenario minimum ({displayCount}).</strong>{" "}
                      Use at least 3 scenarios per batch to meet the standard cohort minimum and
                      avoid single-run sampling noise.
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRunCount("3")}
                  className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  Set to 3
                </button>
                <button
                  type="button"
                  onClick={() => setRunCount("5")}
                  className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  Set to 5
                </button>
              </div>
            </div>
          );
        })()}

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Research hypothesis or ablation configuration"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          {method === "evidence_based" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Signal Classification Filter
                </label>
                <select
                  value={classification}
                  onChange={(e) => setClassification(e.target.value)}
                  className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
                >
                  <option value="">All classifications</option>
                  <option value="alignment_and_safety">alignment_and_safety</option>
                  <option value="compute_and_hardware">compute_and_hardware</option>
                  <option value="governance_and_policy">governance_and_policy</option>
                  <option value="geopolitics_and_security">geopolitics_and_security</option>
                  <option value="economic_and_labor">economic_and_labor</option>
                  <option value="ai_capability">ai_capability</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Min Rel.
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={minRelevance}
                    onChange={(e) => setMinRelevance(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Weight
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={evidenceWeight}
                    onChange={(e) => setEvidenceWeight(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="evidence-max-signals"
                    className="mb-1 block text-xs font-medium text-slate-700"
                    title="Optional cap per scenario (1–20). Leave blank for Auto: 8 single, 5 in batches of 3+."
                  >
                    Max Signals
                  </label>
                  <input
                    id="evidence-max-signals"
                    type="number"
                    step="1"
                    min="1"
                    max="20"
                    placeholder="Auto"
                    value={maxSignals}
                    onChange={(e) => setMaxSignals(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="md:col-span-4 rounded border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={excludeUnverifiedSources}
                    onChange={(e) => setExcludeUnverifiedSources(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                  />
                  Exclude unreviewed code repos & crowd aggregators (GitHub/HN) from Evidence priors
                </label>
                <p className="mt-1 pl-5 text-[11px] text-slate-500">
                  Enforces bounded Bayesian updates, strict per-signal reuse caps, and round-robin stratification across classifications and independence groups to raise Evidence n_eff. Leaving <strong>Max Signals</strong> blank uses Auto (up to 8 single, 5 in batches of 3+); higher manual values (15–20) in batch runs can reduce cross-scenario diversity.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="min-w-0 flex-1">
            <OllamaModelSelector
              useOllama={useOllama}
              onToggleUseOllama={(next) => {
                setOllamaToggleTouched(true);
                setUseOllama(next);
              }}
              selectedModel={ollamaModel}
              onSelectModel={setOllamaModel}
              temperature={ollamaTemperature}
              onChangeTemperature={setOllamaTemperature}
              checkboxLabel="Attempt local Ollama inference (fallback: oasios-deterministic-template-v2)"
              accent="indigo"
            />
            {useOllama && (
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 pl-6 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={requireLlm}
                  onChange={(e) => setRequireLlm(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  Strict LLM mode (fail instead of falling back to deterministic template)
                </span>
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {creating ? `Running Pipeline (${formatElapsedSeconds(creatingElapsedSec)})…` : "Create & Run Experiment"}
          </button>
        </div>

        {feedback && (
          <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <div>{feedback}</div>
            {feedbackLinks.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {feedbackLinks.map((link) => (
                  <button
                    key={`${link.experimentId}-${link.label}`}
                    type="button"
                    onClick={() => onInspectExperimentScenarios(link.experimentId)}
                    className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    {link.label} →
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errorMsg}
          </div>
        )}
      </form>

      <StudySynthesisPanel
        experiments={experiments}
        scenarios={scenarios}
        activeStudyFilter={studyFilter}
        onFilterStudy={setStudyFilter}
        onRunBatch={handleRunStudyBatch}
        onAfterRun={onRefresh}
        useOllama={useOllama}
        ollamaModel={ollamaModel}
        ollamaTemperature={ollamaTemperature}
        disabled={creating}
      />

      {diagnosticGate && (
        <section
          aria-labelledby="design-pipeline-diagnostics-heading"
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="design-pipeline-diagnostics-heading"
                className="text-sm font-semibold text-slate-900"
              >
                Pipeline Diagnostics &amp; Publication Gate
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Corpus-level collision, boilerplate, and evidence concentration checks across saved batches.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold">
              <span
                className={`rounded border px-2 py-0.5 tracking-wide ${
                  diagnosticGate.publication_state === "blocked"
                    ? "border-rose-500 bg-rose-100 text-rose-800"
                    : diagnosticGate.publication_state === "flagged"
                      ? "border-amber-400 bg-amber-100 text-amber-800"
                      : "border-emerald-400 bg-emerald-100 text-emerald-800"
                }`}
              >
                {corpusSampleOnly
                  ? "GATE: TOO SMALL TO ASSESS"
                  : `GATE: ${diagnosticGate.publication_state.toUpperCase()}`}
              </span>
              <a
                href="#/inspect/gate-collisions"
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-sans text-[11px] font-medium text-teal-800 hover:border-teal-500"
              >
                Open Gate &amp; Collisions →
              </a>
            </div>
          </div>

          <DiagnosticGateSummaryCard
            gate={diagnosticGate}
            actions={
              blockedExpCount > 0 || boilerplateExpCount > 0 ? (
                <>
                  {blockedExpCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setGateFilter((cur) => (cur === "blocked" ? "all" : "blocked"))
                      }
                      aria-pressed={gateFilter === "blocked"}
                      className={`rounded border px-2.5 py-1 text-[11px] font-semibold ${
                        gateFilter === "blocked"
                          ? "border-rose-700 bg-rose-700 text-white"
                          : "border-rose-400 bg-white text-rose-800 hover:bg-rose-100"
                      }`}
                    >
                      {gateFilter === "blocked"
                        ? "Showing blocked only (Clear)"
                        : `Show blocked only (${blockedExpCount})`}
                    </button>
                  )}
                  {boilerplateExpCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setGateFilter((cur) =>
                          cur === "boilerplate" ? "all" : "boilerplate",
                        )
                      }
                      aria-pressed={gateFilter === "boilerplate"}
                      title="Experiments failing BOILERPLATE_RATE_EXCEEDED / DUPLICATE_NARRATIVE or participating in corpus-level colliding/duplicate pairs"
                      className={`rounded border px-2.5 py-1 text-[11px] font-semibold ${
                        gateFilter === "boilerplate"
                          ? "border-rose-700 bg-rose-700 text-white"
                          : "border-rose-300 bg-white text-rose-800 hover:bg-rose-100"
                      }`}
                    >
                      {gateFilter === "boilerplate"
                        ? "Showing boilerplate failures (Clear)"
                        : `Boilerplate gate (${boilerplateExpCount})`}
                    </button>
                  )}
                </>
              ) : undefined
            }
          />
        </section>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Experiment Registry ({filteredRows.length}
              {gateFilter !== "all" || studyFilter !== "all"
                ? ` of ${experiments.length}`
                : ""}
              )
            </h2>
            <span className="text-[11px] text-slate-500">
              {activeStudyName ? (
                <>
                  Scoped to study <strong>{activeStudyName}</strong> ·{" "}
                  <button
                    type="button"
                    onClick={() => setStudyFilter("all")}
                    className="font-medium text-teal-700 underline hover:text-teal-900"
                  >
                    Show all experiments
                  </button>
                </>
              ) : (
                "Legacy timestamp-only runs are shown with method & seed labels."
              )}
            </span>
          </div>
          <div
            role="group"
            aria-label="Filter experiments by publication gate status"
            className="flex flex-wrap items-center gap-1.5 text-xs"
          >
            {(
              [
                { id: "all", label: `All (${experiments.length})` },
                { id: "blocked", label: `Blocked only (${blockedExpCount})` },
                {
                  id: "boilerplate",
                  label: `Boilerplate gate (${boilerplateExpCount})`,
                  title:
                    "Experiments failing BOILERPLATE_RATE_EXCEEDED / DUPLICATE_NARRATIVE or participating in corpus-level colliding/duplicate pairs",
                },
                { id: "flagged", label: `Flagged (${flaggedExpCount})` },
                { id: "cleared", label: `Cleared (${clearedExpCount})` },
              ] as const
            ).map((opt) => {
              const active = gateFilter === opt.id;
              const tone =
                opt.id === "blocked" || opt.id === "boilerplate"
                  ? active
                    ? "border-rose-700 bg-rose-700 text-white"
                    : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                  : opt.id === "flagged"
                    ? active
                      ? "border-amber-700 bg-amber-700 text-white"
                      : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    : opt.id === "cleared"
                      ? active
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : active
                        ? "border-slate-800 bg-slate-800 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50";
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  title={"title" in opt ? opt.title : undefined}
                  onClick={() => setGateFilter(opt.id)}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium tabular-nums ${tone}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {filteredRows.length === 0 && (
          <div className="px-5 py-8 text-center text-xs text-slate-600">
            <p>
              {gateFilter === "blocked"
                ? "No experiments are currently blocked."
                : gateFilter === "boilerplate"
                  ? "No experiments are currently failing the boilerplate or duplicate gate."
                  : gateFilter === "flagged"
                    ? "No experiments are currently flagged."
                    : gateFilter === "cleared"
                      ? "No experiments have cleared the gate yet."
                      : "No experiments recorded yet."}
            </p>
            {gateFilter !== "all" && (
              <button
                type="button"
                onClick={() => setGateFilter("all")}
                className="mt-2 font-semibold text-teal-800 underline"
              >
                Show all experiments
              </button>
            )}
          </div>
        )}

        {/* Desktop / tablet compact 4-column table (zero horizontal scroll) */}
        <div className={filteredRows.length === 0 ? "hidden" : "hidden md:block"}>
          <table className="w-full table-fixed text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="w-[39%] px-4 py-2.5 font-medium">Experiment</th>
                <th className="w-[28%] px-3 py-2.5 font-medium">Status &amp; Gate</th>
                <th className="w-[13%] px-3 py-2.5 font-medium">Scenarios</th>
                <th className="w-[20%] px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map(({ exp, gateInfo, studyTag }) => {
                const expModels = [
                  ...new Set(
                    scenarios
                      .filter((s) => s.experiment_id === exp.id)
                      .map((s) => s.model_name)
                      .filter(Boolean)
                  ),
                ];
                const display = resolveExperimentDisplayName(exp);
                const fullCreated = new Date(exp.created_at).toLocaleString();
                const shortCreated = formatShortTimestamp(exp.created_at);
                const modelShort = formatModelLabel(expModels);
                const rawTimestampHint = isTimestampOnlyName(exp.name)
                  ? `Stored label: ${exp.name}`
                  : undefined;

                return (
                  <tr
                    key={exp.id}
                    className={
                      gateInfo.state === "blocked"
                        ? "bg-rose-50/40 hover:bg-rose-50/70"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="px-4 py-3 align-top">
                      <div
                        className="break-words font-medium text-slate-900"
                        title={rawTimestampHint}
                      >
                        {display.title}
                        {display.autoNamed && (
                          <span className="ml-1.5 font-mono text-[10px] font-normal text-slate-400">
                            (auto)
                          </span>
                        )}
                      </div>
                      {studyTag && (
                        <button
                          type="button"
                          onClick={() =>
                            setStudyFilter((cur) =>
                              cur === studyTag.studyId ? "all" : studyTag.studyId,
                            )
                          }
                          className="mt-1 inline-block rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-100"
                        >
                          Study: {studyTag.studyName}
                        </button>
                      )}
                      {exp.description && !studyTag && (
                        <div
                          className="mt-0.5 line-clamp-1 text-[11px] text-slate-500"
                          title={exp.description}
                        >
                          {exp.description}
                        </div>
                      )}
                      <div
                        className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-slate-500"
                        title={`Created: ${fullCreated}${expModels.length ? ` · Models: ${expModels.join(", ")}` : ""}`}
                      >
                        <span className="font-medium text-slate-700">
                          {exp.generation_method}
                        </span>
                        <span>· seed {exp.random_seed ?? "—"}</span>
                        <span className="tabular-nums">· {shortCreated}</span>
                        <span className="truncate max-w-[180px]">· {modelShort}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-medium text-slate-700">
                          {exp.status}
                        </span>
                        {gateInfo.state && (
                          <a href={"#/inspect/gate-collisions?experiment="+encodeURIComponent(exp.id)}
                            title={gateInfo.summary}
                            className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide ${
                              gateInfo.state === "blocked"
                                ? "border-rose-400 bg-rose-100 text-rose-800"
                                : gateInfo.state === "flagged"
                                ? "border-amber-400 bg-amber-100 text-amber-800"
                                : "border-emerald-300 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {gateInfo.state.toUpperCase()}
                          </a>
                        )}
                      </div>
                      {gateInfo.state && gateInfo.state !== "cleared" && (() => {
                        const expScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
                        const diag = buildScenarioDiagnostics({
                          scenarios: expScenarios,
                          validationRecords,
                          gate: gateInfo.fullGate,
                        });
                        const culprits = diag
                          .filter((d) => d.role === "blocking" || d.role === "flagged")
                          .slice(0, 2);
                        return (
                          <div className="mt-1 space-y-1">
                            <div
                              className="break-words text-[10.5px] leading-snug text-slate-600"
                              title={gateInfo.summary}
                            >
                              {gateInfo.summary}
                            </div>
                            {culprits.length > 0 && (
                              <div className="space-y-0.5 rounded border border-rose-200/80 bg-rose-50/50 px-2 py-1 text-[10px]">
                                <div className="font-semibold text-rose-900">
                                  {culprits.some((c) => c.role === "blocking")
                                    ? "Blocking / affected:"
                                    : "Flagged:"}
                                </div>
                                {culprits.map((c) => (
                                  <div key={c.scenarioId} className="truncate">
                                    <a
                                      href={c.href}
                                      className="font-medium text-teal-800 hover:underline"
                                      title={`${c.title} — ${c.badges.join(", ")}`}
                                    >
                                      {c.title}
                                    </a>
                                    {c.badges[0] && (
                                      <span className="ml-1 text-slate-500">
                                        ({c.badges[0]})
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                              <a
                                href={"#/inspect/gate-collisions?experiment=" + encodeURIComponent(exp.id)}
                                className="text-[10.5px] font-semibold text-rose-800 hover:underline"
                              >
                                See blockers &amp; pairs →
                              </a>
                              <button
                                type="button"
                                onClick={() => onInspectExperimentScenarios(exp.id)}
                                className="text-[10.5px] font-medium text-teal-700 hover:underline"
                                title="Open this experiment's scenarios to inspect provenance, validation records, and re-run audit"
                              >
                                Audit in Scenarios →
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                      {(() => {
                        const sourceId =
                          gateInfo.fullGate?.resample_provenance?.resampled_from_experiment_id;
                        if (!sourceId || !experiments.some((e) => e.id === sourceId)) {
                          return null;
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => onInspectExperimentScenarios(sourceId)}
                            className="mt-1 block text-[10px] font-medium text-slate-500 hover:text-teal-700 hover:underline"
                            title="Open the original source batch's scenarios for audit"
                          >
                            Audit source batch →
                          </button>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3 align-top font-mono">
                      <button
                        type="button"
                        onClick={() => onInspectExperimentScenarios(exp.id)}
                        className="text-left text-[11px] font-medium text-teal-700 hover:underline tabular-nums"
                      >
                        {exp.counts?.scenarios_validated ?? 0} /{" "}
                        {exp.counts?.scenarios_total ?? 0} passed checks
                      </button>
                      {manifestButton(exp)}
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {gateInfo.canResample && (() => {
                          const lowSampleOnly =
                            gateInfo.state === "flagged" &&
                            (gateInfo.fullGate
                              ? gateInfo.fullGate.blocking_reasons.length === 0 &&
                                gateInfo.fullGate.flag_reasons.length > 0 &&
                                gateInfo.fullGate.flag_reasons.every(
                                  (r) =>
                                    r.reason_class === "sample_size_only" ||
                                    r.code === "EVIDENCE_LOW_SAMPLE_COUNT"
                                )
                              : gateInfo.summary.includes("below the 3-scenario minimum"));
                          return (
                            <button
                              type="button"
                              disabled={busyId === exp.id}
                              onClick={() => handleResampleBlocked(exp, gateInfo.state)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-50 whitespace-nowrap ${
                                lowSampleOnly
                                  ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                  : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                              }`}
                              title={
                                lowSampleOnly
                                  ? "The original batch stays flagged for audit in Scenarios (click 'Audit in Scenarios' or its scenario count to inspect validation records and provenance); a new larger experiment is created."
                                  : "Programmatic recovery: generate a fresh stratified batch while preserving this batch for audit in Scenarios"
                              }
                            >
                              <RotateCcw className="h-3 w-3" />
                              {busyId === exp.id
                                ? `${lowSampleOnly ? "Running" : "Re-sampling"} (${formatElapsedSeconds(rowBusyElapsedSec)})…`
                                : lowSampleOnly
                                  ? "Run larger batch"
                                  : "Re-sample"}
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          disabled={scenarios.filter((s) => s.experiment_id === exp.id).length === 0}
                          onClick={() =>
                            generateBatchPdf(
                              scenarios.filter((s) => s.experiment_id === exp.id),
                              display.title,
                              { scopeLabel: `Experiment ${exp.id} | ${exp.generation_method}` },
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-40 whitespace-nowrap"
                          title="Download all scenarios in this batch as a PDF report"
                        >
                          <Download className="h-3 w-3" />
                          PDF
                        </button>
                        <button
                          type="button"
                          disabled={busyId === exp.id}
                          onClick={() => handleRunMore(exp)}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                          title="Generate 2 more scenarios in this experiment"
                        >
                          {busyId === exp.id ? `Running (${formatElapsedSeconds(rowBusyElapsedSec)})…` : "+2 Runs"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === exp.id}
                          onClick={() => handleDelete(exp.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                          title="Delete experiment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile stacked list (zero horizontal scroll) */}
        <div className={filteredRows.length === 0 ? "hidden" : "divide-y divide-slate-100 md:hidden"}>
          {filteredRows.map(({ exp, gateInfo, studyTag }) => {
            const expModels = [
              ...new Set(
                scenarios
                  .filter((s) => s.experiment_id === exp.id)
                  .map((s) => s.model_name)
                  .filter(Boolean)
              ),
            ];
            const display = resolveExperimentDisplayName(exp);
            const shortCreated = formatShortTimestamp(exp.created_at);
            const modelShort = formatModelLabel(expModels);

            return (
              <div
                key={exp.id}
                className={`space-y-2 p-4 text-xs ${
                  gateInfo.state === "blocked" ? "bg-rose-50/40" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="break-words font-medium text-slate-900">
                      {display.title}
                      {display.autoNamed && (
                        <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                          (auto)
                        </span>
                      )}
                    </div>
                    {studyTag && (
                      <button
                        type="button"
                        onClick={() =>
                          setStudyFilter((cur) =>
                            cur === studyTag.studyId ? "all" : studyTag.studyId,
                          )
                        }
                        className="mt-1 inline-block rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-100"
                      >
                        Study: {studyTag.studyName}
                      </button>
                    )}
                    {exp.description && !studyTag && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {exp.description}
                      </div>
                    )}
                  </div>
                  {gateInfo.state && (
                    <a href={"#/inspect/gate-collisions?experiment="+encodeURIComponent(exp.id)}
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide ${
                        gateInfo.state === "blocked"
                          ? "border-rose-400 bg-rose-100 text-rose-800"
                          : gateInfo.state === "flagged"
                          ? "border-amber-400 bg-amber-100 text-amber-800"
                          : "border-emerald-300 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {gateInfo.state.toUpperCase()}
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-slate-500">
                  <span className="font-medium text-slate-700">
                    {exp.generation_method}
                  </span>
                  <span>· seed {exp.random_seed ?? "—"}</span>
                  <span>· {exp.status}</span>
                  <span className="tabular-nums">· {shortCreated}</span>
                  <span>· {modelShort}</span>
                </div>
                {gateInfo.state && gateInfo.state !== "cleared" && (() => {
                  const expScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
                  const culprits = buildScenarioDiagnostics({
                    scenarios: expScenarios,
                    validationRecords,
                    gate: gateInfo.fullGate,
                  })
                    .filter((d) => d.role === "blocking" || d.role === "flagged")
                    .slice(0, 2);
                  return (
                    <div className="space-y-1 text-[10.5px] text-slate-600">
                      <div>{gateInfo.summary}</div>
                      {culprits.map((c) => (
                        <div key={c.scenarioId} className="truncate">
                          <a href={c.href} className="font-medium text-teal-800 hover:underline">
                            {c.title}
                          </a>
                          {c.badges[0] && (
                            <span className="ml-1 text-slate-500">({c.badges[0]})</span>
                          )}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-x-3">
                        <a
                          href={"#/inspect/gate-collisions?experiment=" + encodeURIComponent(exp.id)}
                          className="font-semibold text-rose-800 hover:underline"
                        >
                          See blockers &amp; pairs →
                        </a>
                        <button
                          type="button"
                          onClick={() => onInspectExperimentScenarios(exp.id)}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          Audit in Scenarios →
                        </button>
                      </div>
                    </div>
                  );
                })()}
                {(() => {
                  const sourceId =
                    gateInfo.fullGate?.resample_provenance?.resampled_from_experiment_id;
                  if (!sourceId || !experiments.some((e) => e.id === sourceId)) {
                    return null;
                  }
                  return (
                    <button
                      type="button"
                      onClick={() => onInspectExperimentScenarios(sourceId)}
                      className="block text-[10.5px] font-medium text-slate-500 hover:text-teal-700 hover:underline"
                    >
                      Audit source batch →
                    </button>
                  );
                })()}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onInspectExperimentScenarios(exp.id)}
                    className="font-mono text-[11px] font-medium text-teal-700 hover:underline tabular-nums"
                  >
                    {exp.counts?.scenarios_validated ?? 0} /{" "}
                    {exp.counts?.scenarios_total ?? 0} passed checks
                  </button>
                  {manifestButton(exp)}
                  <div className="flex items-center gap-1.5">
                    {gateInfo.canResample && (() => {
                      const lowSampleOnly =
                        gateInfo.state === "flagged" &&
                        (gateInfo.fullGate
                          ? gateInfo.fullGate.blocking_reasons.length === 0 &&
                            gateInfo.fullGate.flag_reasons.length > 0 &&
                            gateInfo.fullGate.flag_reasons.every(
                              (r) =>
                                r.reason_class === "sample_size_only" ||
                                r.code === "EVIDENCE_LOW_SAMPLE_COUNT"
                            )
                          : gateInfo.summary.includes("below the 3-scenario minimum"));
                      return (
                        <button
                          type="button"
                          disabled={busyId === exp.id}
                          onClick={() => handleResampleBlocked(exp, gateInfo.state)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-50 ${
                            lowSampleOnly
                              ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                              : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                          }`}
                          title={
                            lowSampleOnly
                              ? "The original batch stays flagged for audit and a new larger experiment is created."
                              : "Programmatic recovery: generate a fresh stratified batch while preserving this batch for audit"
                          }
                        >
                          <RotateCcw className="h-3 w-3" />
                          {busyId === exp.id
                            ? `${lowSampleOnly ? "Running" : "Re-sampling"} (${formatElapsedSeconds(rowBusyElapsedSec)})…`
                            : lowSampleOnly
                              ? "Run larger batch"
                              : "Re-sample"}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      disabled={busyId === exp.id}
                      onClick={() => handleRunMore(exp)}
                      className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {busyId === exp.id ? `Running (${formatElapsedSeconds(rowBusyElapsedSec)})…` : "+2 Runs"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === exp.id}
                      onClick={() => handleDelete(exp.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete experiment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
