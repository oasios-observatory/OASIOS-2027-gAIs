import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import {getParameterLabel} from "../utils/parameterLabels";
import { useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import {
  ArrowRight,
  Dna,
  GitBranch,
  Play,
  Sparkles,
  Wrench,
} from "lucide-react";
import { OllamaModelSelector } from "./OllamaModelSelector";
import { saveExperimentExecution } from "../services/firestoreOasios";
import type {
  BreedingMode,
  CrossoverStrategy,
  EvolutionLineageRecord,
  EvolutionObjective,
  ExperimentSummary,
  GenerationMetric,
  ScenarioItem,
} from "../types";

interface EvolutionRunResult {
  experiment: ExperimentSummary;
  parameterSets: unknown[];
  scenarios: ScenarioItem[];
  validationRecords: unknown[];
  generation_history: GenerationMetric[];
  lineage: EvolutionLineageRecord[];
  validated: number;
  rejected: number;
}

function formatEvolutionName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `Evolution ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function selectDiverseParents(scenarios: ScenarioItem[], maxCount = 4): string[] {
  const ranked = [...scenarios].sort((a, b) => {
    if (a.status !== b.status) return a.status === "validated" ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });

  const picked: string[] = [];
  const seenKeys = new Set<string>();
  for (const sc of ranked) {
    const firstTag = sc.assembled_data.scenario.regime_tags[0] ?? "none";
    const key = `${sc.generation_method}:${firstTag}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      picked.push(sc.id);
      if (picked.length >= maxCount) break;
    }
  }
  for (const sc of ranked) {
    if (picked.length >= maxCount) break;
    if (!picked.includes(sc.id)) {
      picked.push(sc.id);
    }
  }
  return picked;
}

function operatorLabel(op: string | undefined): string {
  if (op === "cross_bred_and_mutated") return "Cross-Bred + Mutated";
  if (op === "cross_bred") return "Cross-Bred";
  if (op === "mutated") return "Mutated";
  return "Evolved";
}

function EvolutionConvergenceChart({
  history,
}: {
  history: GenerationMetric[];
}) {
  if (history.length === 0) return null;

  const width = 560;
  const height = 210;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xPos = (idx: number) => {
    if (history.length === 1) return padL + plotW / 2;
    return padL + (idx / (history.length - 1)) * plotW;
  };
  const yPos = (val: number) =>
    padT + (1 - Math.max(0, Math.min(1, val))) * plotH;

  const buildPolyline = (getter: (g: GenerationMetric) => number) =>
    history
      .map((g, i) => `${xPos(i).toFixed(1)},${yPos(getter(g)).toFixed(1)}`)
      .join(" ");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-900">
          Multi-Generation Fitness & Novelty Convergence
        </span>
        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-amber-700">
            <span className="inline-block h-2 w-3 bg-amber-600" />
            Best Fitness
          </span>
          <span className="inline-flex items-center gap-1.5 text-teal-800">
            <span className="inline-block h-2 w-3 bg-teal-700" />
            Mean Fitness
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <span className="inline-block h-2 w-3 bg-emerald-600" />
            Mean Novelty
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[380px] select-none"
          role="img"
          aria-label="Evolutionary Generation Fitness Chart"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
            const y = yPos(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[9px]"
                >
                  {tick.toFixed(2)}
                </text>
              </g>
            );
          })}

          {history.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke="#d97706"
                strokeWidth="2.2"
                points={buildPolyline((g) => g.best_fitness)}
              />
              <polyline
                fill="none"
                stroke="#4f46e5"
                strokeWidth="2"
                points={buildPolyline((g) => g.mean_fitness)}
              />
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="1.75"
                strokeDasharray="4 3"
                points={buildPolyline((g) => g.mean_novelty)}
              />
            </>
          )}

          {history.map((g, idx) => {
            const x = xPos(idx);
            return (
              <g key={g.generation}>
                <circle
                  cx={x}
                  cy={yPos(g.best_fitness)}
                  r={4}
                  fill="#d97706"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                >
                  <title>{`Gen ${g.generation}: best=${g.best_fitness.toFixed(3)}`}</title>
                </circle>
                <circle
                  cx={x}
                  cy={yPos(g.mean_fitness)}
                  r={3.5}
                  fill="#4f46e5"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                >
                  <title>{`Gen ${g.generation}: mean=${g.mean_fitness.toFixed(3)}`}</title>
                </circle>
                <circle
                  cx={x}
                  cy={yPos(g.mean_novelty)}
                  r={3}
                  fill="#059669"
                  stroke="#ffffff"
                  strokeWidth="1"
                >
                  <title>{`Gen ${g.generation}: novelty=${g.mean_novelty.toFixed(3)}`}</title>
                </circle>
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-600 font-mono text-[9.5px]"
                >
                  Gen {g.generation}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function EvolutionTab({
  user,
  scenarios,
  experiments,
  onRefresh,
  onSelectScenario,
}: {
  user: User | null;
  scenarios: ScenarioItem[];
  experiments: ExperimentSummary[];
  onRefresh: () => Promise<void>;
  onSelectScenario: (id: string) => void;
}) {
  const [selectedParentIds, setSelectedParentIds] = useState<string[]>(() =>
    selectDiverseParents(scenarios, 4)
  );
  const [parentMethodFilter, setParentMethodFilter] = useState<string>("all");
  const [parentSearch, setParentSearch] = useState("");

  const [experimentName, setExperimentName] = useState(() =>
    formatEvolutionName()
  );
  const [description, setDescription] = useState(
    "Cross-bred & mutated 10-dimension ASI trajectories exploring novel boundary regimes"
  );
  const [breedingMode, setBreedingMode] = useState<BreedingMode>(
    "crossover_and_mutation"
  );
  const [crossoverStrategy, setCrossoverStrategy] =
    useState<CrossoverStrategy>("two_point_domain");
  const [objective, setObjective] = useState<EvolutionObjective>("balanced");
  const [generations, setGenerations] = useState("3");
  const [populationSize, setPopulationSize] = useState("8");
  const [offspringCount, setOffspringCount] = useState("4");
  const [mutationRate, setMutationRate] = useState("0.35");
  const [mutationStrength, setMutationStrength] = useState("0.22");
  const [randomSeed, setRandomSeed] = useState("420");
  const [ontologyVersion, setOntologyVersion] = useState<"1.0" | "2.0">("2.0");
  const [useOllama, setUseOllama] = useState(false);
  const [ollamaModel, setOllamaModel] = useState("Gemma3:4b");
  const [ollamaTemperature, setOllamaTemperature] = useState(0.85);

  const [running, setRunning] = useState(false);
  const elapsedSec = useElapsedTimer(running);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestRun, setLatestRun] = useState<EvolutionRunResult | null>(null);

  const validParentIds = useMemo(() => {
    const existingIds = new Set(scenarios.map((s) => s.id));
    const retained = selectedParentIds.filter((id) => existingIds.has(id));
    if (retained.length > 0) return retained;
    return selectDiverseParents(scenarios, 4);
  }, [scenarios, selectedParentIds]);

  const filteredPool = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    return scenarios.filter((sc) => {
      if (parentMethodFilter !== "all" && sc.generation_method !== parentMethodFilter) {
        return false;
      }
      if (!q) return true;
      return (
        sc.title.toLowerCase().includes(q) ||
        sc.assembled_data.scenario.regime_tags.some((t) =>
          t.toLowerCase().includes(q)
        )
      );
    });
  }, [scenarios, parentMethodFilter, parentSearch]);

  const persistedLineageCards = useMemo<EvolutionLineageRecord[]>(() => {
    if (latestRun && latestRun.lineage.length > 0) {
      return latestRun.lineage;
    }
    return scenarios
      .filter((s) => s.generation_method === "genetic")
      .map((s) => {
        const prov = s.assembled_data.provenance;
        return {
          child_scenario_id: s.id,
          child_title: s.title,
          generation: prov?.generation ?? 1,
          operator: prov?.operator ?? "cross_bred_and_mutated",
          crossover_strategy: prov?.crossover_strategy ?? "two_point_domain",
          parent_ids: prov?.parent_scenario_ids ?? [],
          parent_titles: prov?.parent_titles ?? [],
          inherited_from_parent_a: prov?.inherited_from_parent_a ?? [],
          inherited_from_parent_b: prov?.inherited_from_parent_b ?? [],
          blended_domains: prov?.blended_domains ?? [],
          mutations_applied: prov?.mutations_applied ?? [],
          repairs_applied: prov?.parameter_repairs ?? [],
          fitness: prov?.fitness ?? {
            composite: 0,
            novelty: 0,
            diversity: 0,
            consistency: 0,
            significance: 0,
          },
          regime_tags: s.assembled_data.scenario.regime_tags,
          status: s.status === "validated" ? "validated" : "rejected",
        };
      });
  }, [latestRun, scenarios]);

  const geneticExperiments = useMemo(
    () =>
      experiments
        .filter((e) => e.generation_method === "genetic")
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [experiments]
  );

  function toggleParent(id: string) {
    setSelectedParentIds((prev) => {
      const base = prev.length > 0 ? prev : validParentIds;
      if (base.includes(id)) {
        return base.filter((x) => x !== id);
      }
      return [...base, id];
    });
  }

  async function handleRunEvolution(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    const minParents = breedingMode === "mutation_only" ? 1 : 2;
    if (validParentIds.length < minParents) {
      setErrorMsg(
        breedingMode === "mutation_only"
          ? "Select at least 1 parent scenario to mutate."
          : "Select at least 2 parent scenarios for cross-breeding."
      );
      return;
    }

    const parentMap = new Map(scenarios.map((s) => [s.id, s]));
    const parentScenarios = validParentIds
      .map((id) => parentMap.get(id))
      .filter((s): s is ScenarioItem => Boolean(s));

    const effectiveName = experimentName.trim() || formatEvolutionName();
    setRunning(true);

    try {
      if (user) {
        const res = await fetch("/api/pipeline/evolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            experiment_name: effectiveName,
            description: description.trim() || null,
            parent_scenarios: parentScenarios,
            archive_scenarios: scenarios,
            generations: Number(generations) || 3,
            population_size: Number(populationSize) || 8,
            offspring_count: Number(offspringCount) || 4,
            breeding_mode: breedingMode,
            crossover_strategy: crossoverStrategy,
            objective,
            mutation_rate: Number(mutationRate) || 0.35,
            mutation_strength: Number(mutationStrength) || 0.22,
            random_seed: Number(randomSeed) || 420,
            use_ollama: useOllama,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
            ontology_version: ontologyVersion,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Evolution pipeline failed.");
        }

        await saveExperimentExecution(user.uid, {
          experiment: data.experiment,
          parameterSets: data.parameterSets,
          scenarios: data.scenarios,
          validationRecords: data.validationRecords,
          isNewExperiment: true,
        });

        setLatestRun(data as EvolutionRunResult);
        setFeedback(
          `Saved evolution '${effectiveName}' to workspace: ${data.scenarios.length} offspring (${data.validated} validated, ${data.rejected} rejected).`
        );
        setExperimentName(formatEvolutionName());
        await onRefresh();
        return;
      }

      const res = await fetch("/api/evolution/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experiment_name: effectiveName,
          description: description.trim() || null,
          parent_scenario_ids: validParentIds,
          generations: Number(generations) || 3,
          population_size: Number(populationSize) || 8,
          offspring_count: Number(offspringCount) || 4,
          breeding_mode: breedingMode,
          crossover_strategy: crossoverStrategy,
          objective,
          mutation_rate: Number(mutationRate) || 0.35,
          mutation_strength: Number(mutationStrength) || 0.22,
          random_seed: Number(randomSeed) || 420,
          use_ollama: useOllama,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
          ontology_version: ontologyVersion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Evolution pipeline failed.");
      }

      setLatestRun(data as EvolutionRunResult);
      setFeedback(
        `Executed evolution '${effectiveName}': ${data.scenarios.length} offspring (${data.validated} validated, ${data.rejected} rejected) in preview memory.`
      );
      setExperimentName(formatEvolutionName());
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Evolution run failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Architecture Overview */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Dna className="h-4 w-4 text-amber-600" />
              Evolutionary Scenario Pipeline
            </h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">
              Recombines 10-dimension ASI scenario chromosomes across ontology domain boundaries, applies bounded continuous and categorical gene mutations, repairs structural constraints, and validates every synthesized offspring trajectory through the 3-stage OASIOS validator.
            </p>
          </div>
          <div className="font-mono text-[11px] tabular-nums text-slate-500">
            {geneticExperiments.length} evolution runs ·{" "}
            {scenarios.filter((s) => s.generation_method === "genetic").length} evolved scenarios
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
          {[
            ["1. Parent Pool", "Seed & filter parent genomes"],
            ["2. Fitness", "Novelty, diversity & coherence"],
            ["3. Selection", "k=3 tournament + elitism"],
            ["4. Cross-Breeding", "Domain splice or convex blend"],
            ["5. Mutation & Audit", "Gene shifts + 3-stage validation"],
          ].map(([title, desc]) => (
            <div
              key={title}
              className="rounded border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
            >
              <div className="font-semibold text-slate-900">{title}</div>
              <div className="mt-0.5 text-[11px] text-slate-600">{desc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Parent Pool + Configurator Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Parent Pool */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Parent Scenarios ({validParentIds.length} selected)
              </h3>
              <p className="text-[11px] text-slate-500">
                Select {breedingMode === "mutation_only" ? "1+" : "2+"} scenarios to breed and mutate
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedParentIds(selectDiverseParents(scenarios, 4))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Auto-Select Diverse (4)
              </button>
              <button
                type="button"
                onClick={() => setSelectedParentIds([])}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={parentSearch}
              onChange={(e) => setParentSearch(e.target.value)}
              placeholder="Filter parent title or regime tag..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
            />
            <select
              value={parentMethodFilter}
              onChange={(e) => setParentMethodFilter(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1.5 text-xs"
            >
              <option value="all">All methods</option>
              <option value="speculative">speculative</option>
              <option value="evidence_based">evidence_based</option>
              <option value="genetic">genetic</option>
              <option value="multi_asi">multi_asi</option>
            </select>
          </div>

          <div className="mt-3 max-h-[380px] space-y-2 overflow-y-auto pr-1">
            {filteredPool.length === 0 ? (
              <div className="rounded border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                No matching parent scenarios found.
              </div>
            ) : (
              filteredPool.map((sc) => {
                const checked = validParentIds.includes(sc.id);
                const horizon = sc.structured_data.ai_capability_progression?.horizon_years;
                const align = Number(
                  sc.structured_data.alignment_and_control?.alignment_maturity ?? 0
                );
                const decisiveness = Number(
                  sc.structured_data.asi_emergence?.strategic_decisiveness ?? 0
                );
                return (
                  <label
                    key={sc.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded border p-2.5 text-xs transition ${
                      checked
                        ? "border-amber-500 bg-amber-50/40"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleParent(sc.id)}
                      className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-900">
                          {sc.title}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap shrink-0">
                          {sc.status}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-600">
                        {sc.generation_method} · {horizon ?? "?"}y · align={align.toFixed(2)} · dec=
                        {decisiveness.toFixed(2)}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                        {sc.assembled_data.scenario.regime_tags.join(" · ")}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Breeding & Mutation Configurator */}
        <form
          onSubmit={handleRunEvolution}
          className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7"
        >
          <div className="space-y-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <GitBranch className="h-4 w-4 text-teal-700" />
              Breeding & Mutation Parameters
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Evolution Run Name
                </label>
                <input
                  type="text"
                  value={experimentName}
                  onChange={(e) => setExperimentName(e.target.value)}
                  className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Random Seed
                </label>
                <input
                  type="number"
                  value={randomSeed}
                  onChange={(e) => setRandomSeed(e.target.value)}
                  className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="evolution-ontology-version"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Ontology
                </label>
                <select
                  id="evolution-ontology-version"
                  value={ontologyVersion}
                  onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                >
                  <option value="1.0">1.0</option>
                  <option value="2.0">2.0</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Hypothesis / Experiment Notes
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Breeding Mode
                </label>
                <select
                  value={breedingMode}
                  onChange={(e) => setBreedingMode(e.target.value as BreedingMode)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                >
                  <option value="crossover_and_mutation">Cross-Breed & Mutate</option>
                  <option value="crossover_only">Cross-Breed Only</option>
                  <option value="mutation_only">Mutate Only</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Crossover Strategy
                </label>
                <select
                  value={crossoverStrategy}
                  disabled={breedingMode === "mutation_only"}
                  onChange={(e) =>
                    setCrossoverStrategy(e.target.value as CrossoverStrategy)
                  }
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100 focus:border-teal-600 focus:outline-none"
                >
                  <option value="two_point_domain">Two-Point Domain Splice</option>
                  <option value="uniform_domain">Uniform Domain Mix</option>
                  <option value="arithmetic_blend">Arithmetic Continuous Blend</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Fitness Objective
                </label>
                <select
                  value={objective}
                  onChange={(e) =>
                    setObjective(e.target.value as EvolutionObjective)
                  }
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                >
                  <option value="balanced">Balanced Frontier</option>
                  <option value="max_novelty">Max Structural Novelty</option>
                  <option value="alignment_resilience">Alignment Resilience</option>
                  <option value="tail_risk">Tail-Risk Stress Test</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Generations (1–5)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={generations}
                  onChange={(e) => setGenerations(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Pop / Gen (4–12)
                </label>
                <input
                  type="number"
                  min={4}
                  max={12}
                  value={populationSize}
                  onChange={(e) => setPopulationSize(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Offspring (1–8)
                </label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={offspringCount}
                  onChange={(e) => setOffspringCount(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Mut. Rate ({Number(mutationRate).toFixed(2)})
                </label>
                <input
                  type="range"
                  min="0.05"
                  max="0.85"
                  step="0.05"
                  disabled={breedingMode === "crossover_only"}
                  value={mutationRate}
                  onChange={(e) => setMutationRate(e.target.value)}
                  className="mt-1.5 w-full accent-amber-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Mut. Step ({Number(mutationStrength).toFixed(2)})
                </label>
                <input
                  type="range"
                  min="0.05"
                  max="0.45"
                  step="0.02"
                  disabled={breedingMode === "crossover_only"}
                  value={mutationStrength}
                  onChange={(e) => setMutationStrength(e.target.value)}
                  className="mt-1.5 w-full accent-amber-600"
                />
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <OllamaModelSelector
                  useOllama={useOllama}
                  onToggleUseOllama={setUseOllama}
                  selectedModel={ollamaModel}
                  onSelectModel={setOllamaModel}
                  temperature={ollamaTemperature}
                  onChangeTemperature={setOllamaTemperature}
                  checkboxLabel="Attempt local Ollama narrative synthesis (fallback: oasios-deterministic-template-v2)"
                  accent="amber"
                />
              </div>

              <button
                type="submit"
                disabled={running}
                className="inline-flex items-center gap-2 rounded-md bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? `Evolving Scenarios (${formatElapsedSeconds(elapsedSec)})…` : "Run Evolution Pipeline"}
              </button>
            </div>

            {feedback && (
              <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {feedback}
              </div>
            )}
            {errorMsg && (
              <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Latest Run Convergence Chart */}
      {latestRun && latestRun.generation_history.length > 0 && (
        <div className="grid grid-cols-1 gap-6 rounded-lg border border-slate-200 bg-white p-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <EvolutionConvergenceChart history={latestRun.generation_history} />
          </div>
          <div className="space-y-2 lg:col-span-5">
            <div className="text-xs font-semibold text-slate-900">
              Generation Telemetry ({latestRun.experiment.name})
            </div>
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">Gen</th>
                    <th className="px-2.5 py-1.5 font-medium">Best</th>
                    <th className="px-2.5 py-1.5 font-medium">Mean</th>
                    <th className="px-2.5 py-1.5 font-medium">Novelty</th>
                    <th className="px-2.5 py-1.5 font-medium">Consist.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {latestRun.generation_history.map((g) => (
                    <tr key={g.generation}>
                      <td className="px-2.5 py-1.5 text-slate-800">G{g.generation}</td>
                      <td className="px-2.5 py-1.5 font-semibold text-amber-700">
                        {g.best_fitness.toFixed(3)}
                      </td>
                      <td className="px-2.5 py-1.5 text-teal-800">
                        {g.mean_fitness.toFixed(3)}
                      </td>
                      <td className="px-2.5 py-1.5 text-emerald-700">
                        {g.mean_novelty.toFixed(3)}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-700">
                        {g.mean_consistency.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Offspring Lineage & Gene Mutation Diffs */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-amber-600" />
              {latestRun
                ? `Evolved Offspring Lineage (${persistedLineageCards.length})`
                : `Saved Genetic Scenario Lineage (${persistedLineageCards.length})`}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Domain-level parent inheritance, gene-level mutations, coherence repairs, and fitness evaluation per evolved scenario.
            </p>
          </div>
        </div>

        {persistedLineageCards.length === 0 ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            Select parent scenarios above and click Run Evolution Pipeline to synthesize cross-bred and mutated scenarios.
          </div>
        ) : (
          <div className="space-y-4">
            {persistedLineageCards.map((item) => (
              <div
                key={item.child_scenario_id}
                className="rounded-md border border-slate-200 p-4 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Gen {item.generation} · {operatorLabel(item.operator)} ·{" "}
                      {item.crossover_strategy} · status={item.status}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900">
                      {item.child_title}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600">
                      {item.regime_tags.join(" · ")}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectScenario(item.child_scenario_id)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0"
                  >
                    Inspect Scenario
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                {/* Fitness Breakdown */}
                <div className="mt-3 grid grid-cols-2 gap-2 rounded bg-slate-50 p-2.5 font-mono text-[11px] tabular-nums sm:grid-cols-5">
                  <div>
                    <span className="text-slate-500">Composite: </span>
                    <span className="font-semibold text-amber-700">
                      {item.fitness.composite.toFixed(3)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Novelty: </span>
                    <span className="font-semibold text-slate-900">
                      {item.fitness.novelty.toFixed(3)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Diversity: </span>
                    <span className="font-semibold text-slate-900">
                      {item.fitness.diversity.toFixed(3)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Consistency: </span>
                    <span className="font-semibold text-slate-900">
                      {item.fitness.consistency.toFixed(3)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Significance: </span>
                    <span className="font-semibold text-slate-900">
                      {item.fitness.significance.toFixed(3)}
                    </span>
                  </div>
                </div>

                {/* Parent Lineage & Domain Recombination */}
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded border border-slate-200 p-3">
                    <div className="font-semibold text-slate-900">
                      Parent Recombination
                    </div>
                    <div className="mt-1.5 space-y-1 text-[11px] text-slate-600">
                      {item.parent_titles[0] && (
                        <div>
                          <span className="font-semibold text-slate-800">
                            Parent A:
                          </span>{" "}
                          {item.parent_titles[0]}
                          {item.inherited_from_parent_a.length > 0 && (
                            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                              domains: {item.inherited_from_parent_a.join(", ")}
                            </div>
                          )}
                        </div>
                      )}
                      {item.parent_titles[1] && (
                        <div className="pt-1">
                          <span className="font-semibold text-slate-800">
                            Parent B:
                          </span>{" "}
                          {item.parent_titles[1]}
                          {item.inherited_from_parent_b.length > 0 && (
                            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                              domains: {item.inherited_from_parent_b.join(", ")}
                            </div>
                          )}
                        </div>
                      )}
                      {item.blended_domains.length > 0 && (
                        <div className="pt-1 font-mono text-[10px] text-teal-800">
                          Convex-blended across {item.blended_domains.length} domains
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        Gene Mutations ({item.mutations_applied.length})
                      </span>
                      {item.repairs_applied.length > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                          <Wrench className="h-3 w-3" />
                          {item.repairs_applied.length} coherence repairs
                        </span>
                      )}
                    </div>

                    {item.mutations_applied.length === 0 ? (
                      <div className="mt-1.5 text-[11px] text-slate-500">
                        Pure cross-bred recombination (no stochastic point mutations).
                      </div>
                    ) : (
                      <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] tabular-nums">
                        {item.mutations_applied.map((mut, idx) => (
                          <div
                            key={`${mut.path}-${idx}`}
                            className="flex items-center justify-between gap-2 text-slate-700"
                          >
                            <span className="truncate">{getParameterLabel(mut.path)}</span>
                            <span className="whitespace-nowrap shrink-0 text-amber-800">
                              {String(mut.from)} → {String(mut.to)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {item.repairs_applied.length > 0 && (
                      <div className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                        Repairs: {item.repairs_applied.join("; ")}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
