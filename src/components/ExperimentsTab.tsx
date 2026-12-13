import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { Play, Plus, Trash2 } from "lucide-react";
import { OllamaModelSelector } from "./OllamaModelSelector";
import {
  deleteExperimentCascade,
  saveExperimentExecution,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import type {
  ExperimentSummary,
  GenerationMethod,
  ScenarioItem,
  SignalItem,
  ValidationRecord,
} from "../types";

function formatTimestampName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function ExperimentsTab({
  user,
  experiments,
  signals,
  parameterSets,
  scenarios,
  validationRecords,
  onRefresh,
  onInspectExperimentScenarios,
}: {
  user: User | null;
  experiments: ExperimentSummary[];
  signals: SignalItem[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  validationRecords: ValidationRecord[];
  onRefresh: () => Promise<void>;
  onInspectExperimentScenarios: (experimentId: string) => void;
}) {
  const [name, setName] = useState(() => formatTimestampName());
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<GenerationMethod>("speculative");
  const [seed, setSeed] = useState("300");
  const [runCount, setRunCount] = useState("3");
  const [minRelevance, setMinRelevance] = useState("0.2");
  const [evidenceWeight, setEvidenceWeight] = useState("0.65");
  const [classification, setClassification] = useState("");
  const [excludeUnverifiedSources, setExcludeUnverifiedSources] = useState(true);
  const [useOllama, setUseOllama] = useState(false);
  const [ollamaModel, setOllamaModel] = useState("qwen2.5:3b");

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

  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleCreateAndRun(e: FormEvent) {
    e.preventDefault();
    const effectiveName = name.trim() || formatTimestampName();
    setCreating(true);
    setErrorMsg(null);
    setFeedback(null);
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

          setFeedback(
            `Saved evolution '${effectiveName}' to cloud database: ${evoJson.validated} validated, ${evoJson.rejected} rejected.`
          );
          setName(formatTimestampName());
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
            model: ollamaModel,
            classification: classification || null,
            min_relevance: Number(minRelevance),
            evidence_weight: Number(evidenceWeight),
            exclude_unverified_sources: excludeUnverifiedSources,
            existing_signal_usage: computeExistingSignalUsage(),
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

        setFeedback(
          `Saved '${effectiveName}' to cloud database: ${runJson.validated} validated, ${runJson.rejected} rejected.`
        );
        setName(formatTimestampName());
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
          }),
        });
        const evoJson = await res.json();
        if (!res.ok) {
          throw new Error(evoJson.error || "Genetic evolution failed");
        }
        setFeedback(
          `Evolved '${effectiveName}': ${evoJson.validated} validated, ${evoJson.rejected} rejected (preview memory only).`
        );
        setName(formatTimestampName());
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
          model: ollamaModel,
          classification: classification || null,
          min_relevance: Number(minRelevance),
          evidence_weight: Number(evidenceWeight),
          exclude_unverified_sources: excludeUnverifiedSources,
        }),
      });
      const runJson = await runRes.json();
      if (!runRes.ok) {
        throw new Error(runJson.error || "Experiment run failed");
      }
      setFeedback(
        `Executed '${effectiveName}': ${runJson.validated} validated, ${runJson.rejected} rejected (preview memory only).`
      );

      setName(formatTimestampName());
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
            exclude_unverified_sources: excludeUnverifiedSources,
            existing_signal_usage: computeExistingSignalUsage(),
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
        setFeedback(
          `Generated and saved 2 more scenarios for '${exp.name}' (${json.validated} validated, ${json.rejected} rejected).`
        );
        await onRefresh();
        return;
      }

      const res = await fetch(`/api/experiments/${exp.id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: 2,
          use_ollama: useOllama,
          model: ollamaModel,
          exclude_unverified_sources: excludeUnverifiedSources,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setFeedback(
        `Generated 2 more scenarios for '${exp.name}' (${json.validated} validated, ${json.rejected} rejected).`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run experiment");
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

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreateAndRun}
        className="rounded-lg border border-slate-200 bg-white p-5"
      >
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-indigo-600" />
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
              placeholder="YYYY-MM-DD HH:MM:SS"
              className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Generation Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as GenerationMethod)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="speculative">speculative</option>
              <option value="evidence_based">evidence_based</option>
              <option value="genetic">genetic (evolution)</option>
              <option value="multi_asi">multi_asi (interacting ASIs)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Base Seed
              </label>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Count
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={runCount}
                onChange={(e) => setRunCount(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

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
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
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
                  className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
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
              <div className="grid grid-cols-2 gap-2">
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
              </div>
              <div className="md:col-span-4 rounded border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={excludeUnverifiedSources}
                    onChange={(e) => setExcludeUnverifiedSources(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Exclude unreviewed code repos & crowd aggregators (GitHub/HN) from Evidence priors
                </label>
                <p className="mt-1 pl-5 text-[11px] text-slate-500">
                  Enforces strict per-signal reuse caps and round-robin stratification across classifications and independence groups to raise Evidence n_eff.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="min-w-0 flex-1">
            <OllamaModelSelector
              useOllama={useOllama}
              onToggleUseOllama={setUseOllama}
              selectedModel={ollamaModel}
              onSelectModel={setOllamaModel}
              checkboxLabel="Attempt local Ollama inference (fallback: oasios-deterministic-template-v2)"
              accent="indigo"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {creating ? "Running Pipeline..." : "Create & Run Experiment"}
          </button>
        </div>

        {feedback && (
          <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedback}
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errorMsg}
          </div>
        )}
      </form>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Experiment Registry ({experiments.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Method</th>
                <th className="px-4 py-2.5 font-medium">Generator / LLM</th>
                <th className="px-4 py-2.5 font-medium">Seed</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Scenarios</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {experiments.map((exp) => {
                const expModels = [
                  ...new Set(
                    scenarios
                      .filter((s) => s.experiment_id === exp.id)
                      .map((s) => s.model_name)
                      .filter(Boolean)
                  ),
                ];
                return (
                <tr key={exp.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{exp.name}</div>
                    {exp.description && (
                      <div className="mt-0.5 max-w-md truncate text-[11px] text-slate-500">
                        {exp.description}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">
                    {exp.generation_method}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                    {expModels.length > 0 ? expModels.join(", ") : "—"}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                    {exp.random_seed ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                    {new Date(exp.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-[11px] font-medium text-slate-700">
                      {exp.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <button
                      type="button"
                      onClick={() => onInspectExperimentScenarios(exp.id)}
                      className="text-indigo-600 hover:underline"
                    >
                      {exp.counts?.scenarios_validated ?? 0} valid /{" "}
                      {exp.counts?.scenarios_total ?? 0} total
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === exp.id}
                        onClick={() => handleRunMore(exp)}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        +2 Scenarios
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
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
