import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import {saveArtifact,readArtifact} from "../utils/artifacts";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import {
  ArrowRight,
  Dices,
  Layers,
  Network,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
} from "lucide-react";
import { MultiAsiTopology } from "./MultiAsiTopology";
import { OllamaModelSelector } from "./OllamaModelSelector";
import { saveExperimentExecution, type ParameterSetDoc } from "../services/firestoreOasios";
import type {
  AsiAlignmentPosture,
  AsiArchitecture,
  AsiInstanceLineage,
  AsiInstanceSpec,
  AsiOriginType,
  AsiSponsorType,
  AsiStrategicObjective,
  AsiSubstrate,
  ExperimentSummary,
  MultiAsiComposition,
  MultiAsiEcosystemRegime,
  ScenarioItem,
  ValidationRecord,
} from "../types";

const MAX_MULTI_ASI_ACTORS = 12;

interface MultiAsiPreset {
  id: string;
  name: string;
  subtitle: string;
  ecosystem_regime: MultiAsiEcosystemRegime;
  asi_instances: AsiInstanceSpec[];
}

interface MultiAsiOptionsCatalog {
  origin_types: AsiOriginType[];
  sponsor_types: AsiSponsorType[];
  substrates: AsiSubstrate[];
  architectures: AsiArchitecture[];
  instance_lineages: AsiInstanceLineage[];
  alignment_postures: AsiAlignmentPosture[];
  strategic_objectives: AsiStrategicObjective[];
  ecosystem_regimes: Array<MultiAsiEcosystemRegime | "auto">;
}

const DEFAULT_OPTIONS: MultiAsiOptionsCatalog = {
  origin_types: ["engineered", "emergent", "hybrid_evolved", "self_bootstrapped"],
  sponsor_types: ["company", "state", "consortium", "open_collective", "autonomous_entity"],
  substrates: [
    "silicon_hyperscale",
    "photonic_optical",
    "neuromorphic",
    "quantum_hybrid",
    "biological_wetware",
    "distributed_edge",
  ],
  architectures: [
    "scaled_transformers",
    "neuro_symbolic",
    "world_model_agents",
    "hybrid_collective",
    "novel_non_transformer",
  ],
  instance_lineages: [
    "distinct_origin",
    "forked_instance",
    "specialized_shard",
    "merged_composite",
  ],
  alignment_postures: [
    "verified_corrigible",
    "conditionally_stable",
    "fragile",
    "deceptive_compliant",
    "unaligned",
  ],
  strategic_objectives: [
    "scientific_discovery",
    "economic_dominance",
    "treaty_verification",
    "compute_hegemony",
    "human_symbiosis",
    "autonomous_survival",
  ],
  ecosystem_regimes: [
    "auto",
    "cooperative_federation",
    "competitive_deterrence",
    "asymmetric_hegemony",
    "cognitive_ecology",
    "recursive_conflict",
  ],
};

function readable(token: string): string {
  return token.replace(/_/g, " ");
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Normalizes capability_share values to exact 0.01 steps summing cleanly to 1.00,
 * respecting the backend bounds [0.04, 0.92].
 */
function normalizeRosterShares(list: AsiInstanceSpec[]): AsiInstanceSpec[] {
  if (list.length === 0) return list;
  const raw = list.map((a) =>
    clamp(
      typeof a.capability_share === "number" && Number.isFinite(a.capability_share) && a.capability_share > 0
        ? a.capability_share
        : 1 / list.length,
      0.04,
      0.92
    )
  );
  const sum = raw.reduce((acc, v) => acc + v, 0) || 1;
  // Use integer cents (0..100) so the sum is strictly 1.00 without floating drift
  const exactCents = raw.map((v) => (v / sum) * 100);
  const minCents = 4;
  const maxCents = 92;
  const cents = exactCents.map((c) => clamp(Math.floor(c), minCents, maxCents));
  let remainder = 100 - cents.reduce((acc, c) => acc + c, 0);

  if (remainder > 0) {
    const order = exactCents
      .map((c, idx) => ({ idx, frac: c - Math.floor(c) }))
      .sort((a, b) => b.frac - a.frac);
    let cursor = 0;
    let guard = 0;
    while (remainder > 0 && guard < 500) {
      const targetIdx = order[cursor % order.length].idx;
      if (cents[targetIdx] < maxCents) {
        cents[targetIdx] += 1;
        remainder -= 1;
      }
      cursor += 1;
      guard += 1;
    }
  } else if (remainder < 0) {
    const order = exactCents
      .map((c, idx) => ({ idx, frac: c - Math.floor(c) }))
      .sort((a, b) => a.frac - b.frac);
    let cursor = 0;
    let guard = 0;
    while (remainder < 0 && guard < 500) {
      const targetIdx = order[cursor % order.length].idx;
      if (cents[targetIdx] > minCents) {
        cents[targetIdx] -= 1;
        remainder += 1;
      }
      cursor += 1;
      guard += 1;
    }
  }

  return list.map((a, idx) => ({
    ...a,
    capability_share: round2(cents[idx] / 100),
  }));
}

function sanitizeInstancesForSubmit(list: AsiInstanceSpec[]): AsiInstanceSpec[] {
  return list.map((inst, idx) => ({
    ...inst,
    id: inst.id?.trim() || `asi_${idx + 1}`,
    codename: inst.codename?.trim() || `ASI-Node-${idx + 1}`,
    sponsor_name: inst.sponsor_name?.trim() || `Frontier Entity ${idx + 1}`,
    capability_share: round2(
      clamp(
        typeof inst.capability_share === "number" && Number.isFinite(inst.capability_share)
          ? inst.capability_share
          : round2(1 / Math.max(2, list.length)),
        0.04,
        0.92
      )
    ),
    autonomy_level: round2(
      clamp(
        typeof inst.autonomy_level === "number" && Number.isFinite(inst.autonomy_level)
          ? inst.autonomy_level
          : 0.65,
        0.08,
        1
      )
    ),
    emergence_year: Math.round(
      clamp(
        typeof inst.emergence_year === "number" && Number.isFinite(inst.emergence_year)
          ? inst.emergence_year
          : 10 + idx,
        2,
        40
      )
    ),
  }));
}

function formatMultiAsiName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `Multi-ASI ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function promoteScenarioToAsiClient(sc: ScenarioItem, index: number): AsiInstanceSpec {
  const p = sc.structured_data;
  const sponsorTypes: AsiSponsorType[] = ["company", "state", "consortium", "open_collective"];
  const sponsorType: AsiSponsorType =
    p.geopolitical_competition.polarity === "non_state_dominated"
      ? "open_collective"
      : p.governance_regime.regulatory_model === "international_treaty"
      ? "consortium"
      : p.governance_regime.regulatory_model === "national_licensing" ||
        p.governance_regime.regulatory_model === "compute_cap_regime"
      ? "state"
      : sponsorTypes[index % sponsorTypes.length];

  const sponsorNames: Record<AsiSponsorType, string> = {
    company: `Frontier Lab ${String.fromCharCode(65 + (index % 6))}`,
    state: `Sovereign Compute Bloc ${index + 1}`,
    consortium: `Multilateral Compact ${index + 1}`,
    open_collective: `Open Weight Collective ${index + 1}`,
    autonomous_entity: `Autonomous Node ${index + 1}`,
  };

  const substrates = DEFAULT_OPTIONS.substrates;
  const openSourceViability = Number(p.technological_concentration.open_source_viability ?? 0.3);
  const agenticAutonomy = Number(p.ai_architecture.agentic_autonomy ?? 0.5);
  const deceptionRisk = Number(p.alignment_and_control.deception_risk ?? 0.3);
  const enforcementCapacity = Number(p.governance_regime.enforcement_capacity ?? 0.5);
  const humanAgency = Number(p.human_ai_relationship.human_agency_preservation ?? 0.5);
  const raceIntensity = Number(p.geopolitical_competition.race_intensity ?? 0.5);
  const productivityMult = Number(p.economic_transformation.productivity_multiplier ?? 4);
  const strategicDecisiveness = Number(p.asi_emergence.strategic_decisiveness ?? 0.5);
  const horizonYears = Number(p.ai_capability_progression.horizon_years ?? 12);

  const substrate: AsiSubstrate =
    openSourceViability >= 0.65
      ? "distributed_edge"
      : p.technological_development.compute_scaling === "paradigm_shift"
      ? substrates[(index + 1) % 4]
      : substrates[index % substrates.length];

  const originType: AsiOriginType =
    sc.generation_method === "genetic"
      ? "hybrid_evolved"
      : agenticAutonomy >= 0.78 && openSourceViability >= 0.6
      ? "emergent"
      : deceptionRisk >= 0.72
      ? "self_bootstrapped"
      : "engineered";

  const alignPosture: AsiAlignmentPosture =
    deceptionRisk >= 0.7
      ? "deceptive_compliant"
      : (String(p.alignment_and_control.corrigibility) as AsiAlignmentPosture);

  const objective: AsiStrategicObjective =
    enforcementCapacity >= 0.72
      ? "treaty_verification"
      : humanAgency >= 0.72
      ? "human_symbiosis"
      : raceIntensity >= 0.7
      ? "compute_hegemony"
      : productivityMult >= 8
      ? "economic_dominance"
      : "scientific_discovery";

  const words = sc.title
    .replace(/[:\-_]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 2)
    .join("-");

  return {
    id: `asi_${index + 1}`,
    codename: `${words || "ASI"}-${index + 1}`,
    origin_type: originType,
    sponsor_type: sponsorType,
    sponsor_name: sponsorNames[sponsorType],
    substrate,
    architecture: String(p.ai_architecture.paradigm) as AsiArchitecture,
    instance_lineage:
      sc.generation_method === "genetic" ? "merged_composite" : "distinct_origin",
    capability_share: round2(clamp(0.2 + strategicDecisiveness * 0.4, 0.04, 0.92)),
    autonomy_level: round2(clamp(agenticAutonomy, 0.08, 1)),
    alignment_posture: alignPosture,
    strategic_objective: objective,
    emergence_year: Math.round(clamp(horizonYears, 2, 40)),
    source_scenario_id: sc.id,
    source_scenario_title: sc.title,
  };
}

export function MultiAsiTab({
  user,
  scenarios,
  onRefresh,
  onSelectScenario,
}: {
  user: User | null;
  scenarios: ScenarioItem[];
  onRefresh: () => Promise<void>;
  onSelectScenario: (id: string) => void;
}) {
  const [presets, setPresets] = useState<MultiAsiPreset[]>([]);
  const [options, setOptions] = useState<MultiAsiOptionsCatalog>(DEFAULT_OPTIONS);
  const [activePresetId, setActivePresetId] = useState<string>("corp_vs_state_substrates");
  const [builderMode, setBuilderMode] = useState<"roster" | "combine">("roster");

  const [experimentName, setExperimentName] = useState(() => formatMultiAsiName());
  const [ecosystemRegime, setEcosystemRegime] = useState<MultiAsiEcosystemRegime | "auto">(
    "auto"
  );
  const [randomSeed, setRandomSeed] = useState("452");
  const [ontologyVersion, setOntologyVersion] = useState<"1.0" | "2.0">("2.0");
  const [useOllama, setUseOllama] = useState(false);
  const [ollamaModel, setOllamaModel] = useState("Gemma3:4b");
  const [ollamaTemperature, setOllamaTemperature] = useState(0.85);

  const [instances, setInstances] = useState<AsiInstanceSpec[]>([
    {
      id: "asi_1",
      codename: "Aegis-Frontier",
      origin_type: "engineered",
      sponsor_type: "company",
      sponsor_name: "Meridian Frontier Labs",
      substrate: "silicon_hyperscale",
      architecture: "scaled_transformers",
      instance_lineage: "distinct_origin",
      capability_share: 0.44,
      autonomy_level: 0.72,
      alignment_posture: "conditionally_stable",
      strategic_objective: "economic_dominance",
      emergence_year: 7,
    },
    {
      id: "asi_2",
      codename: "Bastion-Optic",
      origin_type: "engineered",
      sponsor_type: "state",
      sponsor_name: "Atlantic Compute Directorate",
      substrate: "photonic_optical",
      architecture: "neuro_symbolic",
      instance_lineage: "distinct_origin",
      capability_share: 0.36,
      autonomy_level: 0.58,
      alignment_posture: "verified_corrigible",
      strategic_objective: "treaty_verification",
      emergence_year: 9,
    },
    {
      id: "asi_3",
      codename: "Commons-Mycelium",
      origin_type: "emergent",
      sponsor_type: "open_collective",
      sponsor_name: "Global Weight Commons",
      substrate: "distributed_edge",
      architecture: "hybrid_collective",
      instance_lineage: "distinct_origin",
      capability_share: 0.2,
      autonomy_level: 0.84,
      alignment_posture: "fragile",
      strategic_objective: "autonomous_survival",
      emergence_year: 11,
    },
  ]);

  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [sourceSearch, setSourceSearch] = useState("");

  const [running, setRunning] = useState(false);
  const elapsedSec = useElapsedTimer(running);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [latestComposition, setLatestComposition] = useState<MultiAsiComposition | null>(()=>readArtifact<MultiAsiComposition>("topology")?.data??null);
  const [latestScenario, setLatestScenario] = useState<ScenarioItem | null>(null);

  useEffect(() => {
    fetch("/api/multi-asi/presets")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: { presets?: MultiAsiPreset[]; options?: MultiAsiOptionsCatalog } | null
        ) => {
          if (data?.presets && data.presets.length > 0) {
            setPresets(data.presets);
            setActivePresetId(data.presets[0].id);
            setInstances(data.presets[0].asi_instances.map((a) => ({ ...a })));
          }
          if (data?.options) {
            setOptions(data.options);
          }
        }
      )
      .catch(() => undefined);
  }, []);

  const multiAsiScenarios = useMemo(
    () =>
      scenarios
        .filter((s) => s.generation_method === "multi_asi")
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [scenarios]
  );

  const singleOrAllScenarios = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return scenarios
      .filter((s) => s.generation_method !== "multi_asi")
      .filter((s) => !q || s.title.toLowerCase().includes(q) || s.generation_method.includes(q))
      .slice(0, 40);
  }, [scenarios, sourceSearch]);

  const activeScenarioToInspect = latestScenario ?? multiAsiScenarios[0] ?? null;
  const activeComposition =
    latestComposition ??
    activeScenarioToInspect?.assembled_data?.provenance?.multi_asi ??
    null;

  function applyPreset(presetId: string) {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setEcosystemRegime(found.ecosystem_regime);
    setInstances(found.asi_instances.map((a) => ({ ...a })));
    setBuilderMode("roster");
  }

  function updateInstance(idx: number, patch: Partial<AsiInstanceSpec>) {
    setInstances((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  }

  function addInstance() {
    if (instances.length >= MAX_MULTI_ASI_ACTORS) return;
    const n = instances.length + 1;
    const origin = pickRandom(options.origin_types);
    const sponsor = pickRandom(options.sponsor_types);
    const substrate = pickRandom(options.substrates);
    const architecture = pickRandom(options.architectures);
    const lineage = pickRandom(options.instance_lineages);
    const alignment = pickRandom(options.alignment_postures);
    const objective = pickRandom(options.strategic_objectives);
    const baseShare = 1 / Math.max(2, n);
    const share = round2(clamp(baseShare * (0.75 + Math.random() * 0.5), 0.05, 0.45));
    const autonomy = round2(clamp(0.35 + Math.random() * 0.6, 0.1, 0.98));
    const emergenceYear = 4 + Math.floor(Math.random() * 21);
    const sponsorLabel: Record<AsiSponsorType, string> = {
      company: `Frontier Lab ${n}`,
      state: `Sovereign Directorate ${n}`,
      consortium: `Open Science Accord ${n}`,
      open_collective: `Commons Mesh ${n}`,
      autonomous_entity: `Autonomous Node ${n}`,
    };

    setInstances((prev) => [
      ...prev,
      {
        id: `asi_${n}`,
        codename: `Nexus-Node-${n}`,
        origin_type: origin,
        sponsor_type: sponsor,
        sponsor_name: sponsorLabel[sponsor],
        substrate,
        architecture,
        instance_lineage: lineage,
        capability_share: share,
        autonomy_level: autonomy,
        alignment_posture: alignment,
        strategic_objective: objective,
        emergence_year: emergenceYear,
      },
    ]);
  }

  function randomizeRosterParams() {
    setInstances((prev) =>
      normalizeRosterShares(
        prev.map((inst) => ({
          ...inst,
          origin_type: pickRandom(options.origin_types),
          sponsor_type: pickRandom(options.sponsor_types),
          substrate: pickRandom(options.substrates),
          architecture: pickRandom(options.architectures),
          instance_lineage: pickRandom(options.instance_lineages),
          alignment_posture: pickRandom(options.alignment_postures),
          strategic_objective: pickRandom(options.strategic_objectives),
          capability_share: round2(clamp(0.06 + Math.random() * 0.34, 0.05, 0.5)),
          autonomy_level: round2(clamp(0.3 + Math.random() * 0.65, 0.1, 0.98)),
          emergence_year: 4 + Math.floor(Math.random() * 21),
        }))
      )
    );
    setErrorMsg(null);
  }

  function removeInstance(idx: number) {
    if (instances.length <= 2) return;
    setInstances((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((item, i) => ({ ...item, id: `asi_${i + 1}` }))
    );
  }

  function rebalanceShares() {
    setInstances((prev) => normalizeRosterShares(prev));
  }

  function toggleSourceScenario(id: string) {
    setSelectedSourceIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_MULTI_ASI_ACTORS) return prev;
      return [...prev, id];
    });
  }

  function handlePromoteSelectedToRoster() {
    const chosen = scenarios
      .filter((s) => selectedSourceIds.includes(s.id))
      .slice(0, MAX_MULTI_ASI_ACTORS);
    if (chosen.length < 2) {
      setErrorMsg(
        `Select between 2 and ${MAX_MULTI_ASI_ACTORS} scenarios to promote into an ASI roster.`
      );
      return;
    }
    const promoted = normalizeRosterShares(
      chosen.map((sc, idx) => promoteScenarioToAsiClient(sc, idx))
    );
    setInstances(promoted);
    setEcosystemRegime("auto");
    setBuilderMode("roster");
    setErrorMsg(null);
    setFeedback(
      `Promoted ${promoted.length} existing scenarios into editable ASI actors. Adjust substrates, origins, or sponsors below and synthesize.`
    );
  }

  async function handleSynthesize(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    if (builderMode === "combine" && selectedSourceIds.length < 2) {
      setErrorMsg("Select at least 2 existing scenarios to synthesize a Multi-ASI trajectory.");
      return;
    }
    if (builderMode === "roster" && instances.length < 2) {
      setErrorMsg("A Multi-ASI scenario requires at least 2 distinct ASI entities.");
      return;
    }

    const preparedInstances =
      builderMode === "roster" ? sanitizeInstancesForSubmit(instances) : instances;
    if (builderMode === "roster") {
      setInstances(preparedInstances);
    }

    setRunning(true);
    try {
      const effectiveName = experimentName.trim() || formatMultiAsiName();
      const seedNum = Number(randomSeed) || 452;

      if (user) {
        const sourceScenarios =
          builderMode === "combine"
            ? scenarios
                .filter((s) => selectedSourceIds.includes(s.id))
                .slice(0, MAX_MULTI_ASI_ACTORS)
            : [];

        const res = await fetch("/api/pipeline/multi-asi", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            experiment_name: effectiveName,
            ecosystem_regime: ecosystemRegime,
            asi_instances: builderMode === "roster" ? preparedInstances : undefined,
            source_scenarios: builderMode === "combine" ? sourceScenarios : undefined,
            random_seed: seedNum,
            use_ollama: useOllama,
            model: ollamaModel,
            temperature: useOllama ? ollamaTemperature : undefined,
            ontology_version: ontologyVersion,
          }),
        });
        const data = (await res.json()) as {
          experiment?: ExperimentSummary;
          parameterSets?: ParameterSetDoc[];
          scenarios?: ScenarioItem[];
          validationRecords?: ValidationRecord[];
          composition?: MultiAsiComposition;
          validated?: number;
          rejected?: number;
          error?: string;
        };
        if (!res.ok || !data.experiment || !data.scenarios) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        await saveExperimentExecution(user.uid, {
          experiment: data.experiment,
          parameterSets: data.parameterSets ?? [],
          scenarios: data.scenarios,
          validationRecords: data.validationRecords ?? [],
          isNewExperiment: true,
        });

        if(data.composition) await saveArtifact("topology",data.composition,data.composition.asi_instances,data.scenarios[0]?.experiment_id,data.scenarios[0]?.random_seed);
      setLatestComposition(data.composition ?? null);
        setLatestScenario(data.scenarios[0] ?? null);
        setFeedback(
          `Synthesized and saved Multi-ASI scenario '${data.scenarios[0]?.title ?? effectiveName}' (${data.validated ?? 0} validated, ${data.rejected ?? 0} rejected).`
        );
        setExperimentName(formatMultiAsiName());
        await onRefresh();
        return;
      }

      // Signed-out preview mode
      const res = await fetch("/api/multi-asi/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experiment_name: effectiveName,
          ecosystem_regime: ecosystemRegime,
          asi_instances: builderMode === "roster" ? preparedInstances : undefined,
          source_scenario_ids: builderMode === "combine" ? selectedSourceIds : undefined,
          random_seed: seedNum,
          use_ollama: useOllama,
          model: ollamaModel,
          temperature: useOllama ? ollamaTemperature : undefined,
          ontology_version: ontologyVersion,
        }),
      });
      const data = (await res.json()) as {
        scenarios?: ScenarioItem[];
        composition?: MultiAsiComposition;
        validated?: number;
        rejected?: number;
        error?: string;
      };
      if (!res.ok || !data.scenarios) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      if(data.composition) await saveArtifact("topology",data.composition,data.composition.asi_instances,data.scenarios[0]?.experiment_id,data.scenarios[0]?.random_seed);
      setLatestComposition(data.composition ?? null);
      setLatestScenario(data.scenarios[0] ?? null);
      setFeedback(
        `Synthesized '${data.scenarios[0]?.title ?? effectiveName}' (${data.validated ?? 0} validated, ${data.rejected ?? 0} rejected · preview memory).`
      );
      setExperimentName(formatMultiAsiName());
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Multi-ASI synthesis failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        noValidate
        onSubmit={handleSynthesize}
        className="rounded-lg border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Network className="h-4 w-4 text-violet-600" />
              Multi-ASI Coexistence & Interaction Synthesizer
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Model 2–{MAX_MULTI_ASI_ACTORS} interacting superintelligences across distinct instances, forks, corporate/state/open sponsors, hardware substrates, architectures, and engineered vs. emergent origins.
            </p>
          </div>

          <div className="flex gap-1 rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setBuilderMode("roster")}
              className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap ${
                builderMode === "roster"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Design ASI Roster
            </button>
            <button
              type="button"
              onClick={() => setBuilderMode("combine")}
              className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap ${
                builderMode === "combine"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Combine Existing Scenarios ({selectedSourceIds.length})
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Experiment / Run Label
            </label>
            <input
              type="text"
              value={experimentName}
              onChange={(e) => setExperimentName(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-violet-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Interaction Regime
            </label>
            <select
              value={ecosystemRegime}
              onChange={(e) =>
                setEcosystemRegime(e.target.value as MultiAsiEcosystemRegime | "auto")
              }
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
            >
              {options.ecosystem_regimes.map((r) => (
                <option key={r} value={r}>
                  {r === "auto" ? "auto (infer from ASI mix)" : readable(r)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                PRNG Seed
              </label>
              <input
                type="number"
                value={randomSeed}
                onChange={(e) => setRandomSeed(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="multi-asi-ontology-version"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Ontology
              </label>
              <select
                id="multi-asi-ontology-version"
                value={ontologyVersion}
                onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
              >
                <option value="1.0">1.0</option>
                <option value="2.0">2.0</option>
              </select>
            </div>
          </div>
        </div>

        {builderMode === "roster" ? (
          <div className="mt-5 space-y-4">
            {presets.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Preset Multi-ASI Archetypes
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4">
                  {presets.map((p) => {
                    const active = activePresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p.id)}
                        className={`rounded border p-2.5 text-left transition ${
                          active
                            ? "border-violet-500 bg-violet-50/60"
                            : "border-slate-200 bg-slate-50 hover:bg-white"
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">
                          {p.name}
                        </div>
                        <div className="mt-1 line-clamp-2 text-[11px] text-slate-600">
                          {p.subtitle}
                        </div>
                        <div className="mt-1.5 font-mono text-[10px] text-violet-700">
                          {p.asi_instances.length} ASIs · {readable(p.ecosystem_regime)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900">
                Coexisting ASI Entities ({instances.length} of {MAX_MULTI_ASI_ACTORS} max)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={randomizeRosterParams}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Dices className="h-3 w-3" />
                  Randomize Params
                </button>
                <button
                  type="button"
                  onClick={rebalanceShares}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Scale className="h-3 w-3" />
                  Normalize Shares to 100%
                </button>
                <button
                  type="button"
                  disabled={instances.length >= MAX_MULTI_ASI_ACTORS}
                  onClick={addInstance}
                  className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3 w-3" />
                  Add ASI Actor
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {instances.map((inst, idx) => (
                <div
                  key={`${inst.id}-${idx}`}
                  className="rounded border border-slate-200 bg-slate-50/60 p-3.5 text-xs"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-violet-700">
                      Entity {idx + 1} ({inst.id})
                    </span>
                    <button
                      type="button"
                      disabled={instances.length <= 2}
                      onClick={() => removeInstance(idx)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-700 disabled:opacity-30"
                      title="Remove ASI (minimum 2)"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Codename
                      </label>
                      <input
                        type="text"
                        value={inst.codename}
                        onChange={(e) =>
                          updateInstance(idx, { codename: e.target.value })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Sponsor / Operator Name
                      </label>
                      <input
                        type="text"
                        value={inst.sponsor_name}
                        onChange={(e) =>
                          updateInstance(idx, { sponsor_name: e.target.value })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Origin Type
                      </label>
                      <select
                        value={inst.origin_type}
                        onChange={(e) =>
                          updateInstance(idx, {
                            origin_type: e.target.value as AsiOriginType,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.origin_types.map((o) => (
                          <option key={o} value={o}>
                            {readable(o)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Sponsor Type
                      </label>
                      <select
                        value={inst.sponsor_type}
                        onChange={(e) =>
                          updateInstance(idx, {
                            sponsor_type: e.target.value as AsiSponsorType,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.sponsor_types.map((s) => (
                          <option key={s} value={s}>
                            {readable(s)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Compute Substrate
                      </label>
                      <select
                        value={inst.substrate}
                        onChange={(e) =>
                          updateInstance(idx, {
                            substrate: e.target.value as AsiSubstrate,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.substrates.map((s) => (
                          <option key={s} value={s}>
                            {readable(s)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Architecture
                      </label>
                      <select
                        value={inst.architecture}
                        onChange={(e) =>
                          updateInstance(idx, {
                            architecture: e.target.value as AsiArchitecture,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.architectures.map((a) => (
                          <option key={a} value={a}>
                            {readable(a)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Instance Lineage
                      </label>
                      <select
                        value={inst.instance_lineage}
                        onChange={(e) =>
                          updateInstance(idx, {
                            instance_lineage: e.target.value as AsiInstanceLineage,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.instance_lineages.map((l) => (
                          <option key={l} value={l}>
                            {readable(l)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Alignment Posture
                      </label>
                      <select
                        value={inst.alignment_posture}
                        onChange={(e) =>
                          updateInstance(idx, {
                            alignment_posture: e.target.value as AsiAlignmentPosture,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.alignment_postures.map((p) => (
                          <option key={p} value={p}>
                            {readable(p)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-0.5 block text-[11px] text-slate-600">
                        Strategic Objective
                      </label>
                      <select
                        value={inst.strategic_objective}
                        onChange={(e) =>
                          updateInstance(idx, {
                            strategic_objective: e.target.value as AsiStrategicObjective,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {options.strategic_objectives.map((o) => (
                          <option key={o} value={o}>
                            {readable(o)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="mb-0.5 block text-[10.5px] text-slate-600">
                          Share
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.04"
                          max="0.92"
                          value={inst.capability_share}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val)) {
                              updateInstance(idx, { capability_share: val });
                            }
                          }}
                          onBlur={() =>
                            updateInstance(idx, {
                              capability_share: round2(clamp(inst.capability_share || 0.2, 0.04, 0.92)),
                            })
                          }
                          className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="mb-0.5 block text-[10.5px] text-slate-600">
                          Auto
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.08"
                          max="1"
                          value={inst.autonomy_level}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val)) {
                              updateInstance(idx, { autonomy_level: val });
                            }
                          }}
                          onBlur={() =>
                            updateInstance(idx, {
                              autonomy_level: round2(clamp(inst.autonomy_level || 0.5, 0.08, 1)),
                            })
                          }
                          className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="mb-0.5 block text-[10.5px] text-slate-600">
                          Yr
                        </label>
                        <input
                          type="number"
                          step="1"
                          min="2"
                          max="40"
                          value={inst.emergence_year}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (Number.isFinite(val)) {
                              updateInstance(idx, { emergence_year: val });
                            }
                          }}
                          onBlur={() =>
                            updateInstance(idx, {
                              emergence_year: Math.round(clamp(inst.emergence_year || 10, 2, 40)),
                            })
                          }
                          className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Select 2–{MAX_MULTI_ASI_ACTORS} single-trajectory scenarios from the OASIOS library to combine as interacting ASIs:
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={sourceSearch}
                  onChange={(e) => setSourceSearch(e.target.value)}
                  placeholder="Filter by title or method..."
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs focus:border-violet-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={selectedSourceIds.length < 2}
                  onClick={handlePromoteSelectedToRoster}
                  className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-40"
                >
                  <RefreshCw className="h-3 w-3" />
                  Customize as ASI Roster
                </button>
              </div>
            </div>

            <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
              {singleOrAllScenarios.map((sc) => {
                const picked = selectedSourceIds.includes(sc.id);
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => toggleSourceScenario(sc.id)}
                    className={`rounded border p-3 text-left transition ${
                      picked
                        ? "border-violet-500 bg-violet-50/70"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {sc.title}
                      </span>
                      <span className="font-mono text-[10.5px] font-semibold text-violet-700">
                        {picked ? "SELECTED" : "select"}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                      {sc.generation_method} · {sc.assembled_data.scenario.target_horizon_years}y ·{" "}
                      {readable(String(sc.structured_data.ai_architecture.paradigm))} · align=
                      {Number(sc.structured_data.alignment_and_control.alignment_maturity).toFixed(2)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-start justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="min-w-0 flex-1">
            <OllamaModelSelector
              useOllama={useOllama}
              onToggleUseOllama={setUseOllama}
              selectedModel={ollamaModel}
              onSelectModel={setOllamaModel}
              temperature={ollamaTemperature}
              onChangeTemperature={setOllamaTemperature}
              checkboxLabel="Use local Ollama LLM for Multi-ASI narrative synthesis (fallback: deterministic synthesizer)"
              accent="violet"
            />
          </div>

          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 rounded-md bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? `Synthesizing Ecosystem (${formatElapsedSeconds(elapsedSec)})…` : "Synthesize & Validate Multi-ASI Scenario"}
          </button>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedback}
          </div>
        )}
      </form>

      {activeComposition && activeScenarioToInspect && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="font-mono text-[11px] text-slate-500">
                multi_asi · seed={activeScenarioToInspect.random_seed ?? "—"} ·{" "}
                {activeScenarioToInspect.assembled_data.scenario.target_horizon_years}y ·{" "}
                {activeScenarioToInspect.status}
              </div>
              <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                {activeScenarioToInspect.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {activeScenarioToInspect.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectScenario(activeScenarioToInspect.id)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0"
            >
              Inspect Full Dossier
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <MultiAsiTopology composition={activeComposition} />
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-violet-600" />
            Multi-ASI Scenario Corpus ({multiAsiScenarios.length})
          </h3>
          <span className="text-xs text-slate-500">
            Click any trajectory to preview topology or open validation dossier
          </span>
        </div>

        {multiAsiScenarios.length === 0 ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            No Multi-ASI scenarios synthesized yet. Configure a roster or combine scenarios above.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {multiAsiScenarios.map((sc) => {
              const comp = sc.assembled_data?.provenance?.multi_asi;
              return (
                <div
                  key={sc.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLatestScenario(sc);
                        setLatestComposition(comp ?? null);
                      }}
                      className="text-left font-semibold text-slate-900 hover:text-violet-700"
                    >
                      {sc.title}
                    </button>
                    <div className="mt-1 flex flex-wrap gap-2 font-mono text-[11px] tabular-nums text-slate-500">
                      <span>{comp ? readable(comp.ecosystem_regime) : "multi_asi"}</span>
                      <span>·</span>
                      <span>{comp?.ecosystem_metrics.asi_count ?? "?"} ASIs</span>
                      <span>·</span>
                      <span>{comp?.ecosystem_metrics.distinct_substrates ?? "?"} substrates</span>
                      <span>·</span>
                      <span>{sc.assembled_data.scenario.target_horizon_years}y</span>
                      <span>·</span>
                      <span>seed={sc.random_seed ?? "—"}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLatestScenario(sc);
                        setLatestComposition(comp ?? null);
                      }}
                      className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Graph
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectScenario(sc.id)}
                      className="rounded border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-100"
                    >
                      Dossier
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
