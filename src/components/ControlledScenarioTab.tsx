import { formatElapsedSeconds, useElapsedTimer } from "../hooks/useElapsedTimer";
import {Panel} from "./Panel";
import {saveArtifact,readArtifact} from "../utils/artifacts";
import {getParameterLabel} from "../utils/parameterLabels";
import {go,useRoute} from "../utils/workflow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  FlaskConical,
  Lock,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Unlock,
  Wrench,
} from "lucide-react";
import {
  saveExperimentExecution,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import type {
  ControlledConfigurationMode,
  ControlledExperimentalRole,
  ControlledGenerationMetadata,
  ExperimentSummary,
  ParameterImpactEntry,
  PresetClass,
  ScenarioItem,
  ValidationRecord,
} from "../types";
import {
  OneFactorLadderPanel,
  PairedVariantsDiffPanel,
  ParameterImpactBadge,
} from "./ControlledResearchAddOns";
import { OllamaModelSelector } from "./OllamaModelSelector";

type ParameterConfig = Record<string, Record<string, string | number>>;

interface ControlledPreset {
  id: string;
  version?: string;
  preset_class?: PresetClass;
  coverage_group?: "coherent_extreme" | "boundary_corner" | "tail_risk";
  label: string;
  short_label?: string;
  description?: string;
  tagline?: string;
  intent?: string;
  rationale: string;
  experimental_role: ControlledExperimentalRole;
  content_hash?: string;
  parameters: ParameterConfig;
}

interface JsonSchemaProperty {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

interface JsonSchemaSection {
  type?: string;
  properties?: Record<string, JsonSchemaProperty>;
}

interface ParameterJsonSchema {
  properties?: Record<string, JsonSchemaSection>;
}

interface ValidationDiffEntry {
  path: string;
  before: unknown;
  after: unknown;
}

interface ValidationPreviewResponse {
  valid: boolean;
  errors: string[];
  schema_issues: Array<{ path: string; message: string; keyword?: string }>;
  cross_field_issues: Array<{
    rule_id: string;
    message: string;
    fields?: string[];
  }>;
  repaired_parameters: ParameterConfig | null;
  diff: ValidationDiffEntry[];
}

interface ControlledGenerateResponse {
  experiment: ExperimentSummary;
  parameterSet: ParameterSetDoc;
  scenario: ScenarioItem;
  validationRecords: ValidationRecord[];
  generation_metadata: ControlledGenerationMetadata;
}

interface InterpolationStepPoint {
  step_index: number;
  steps_total: number;
  t: number;
  scenario: ScenarioItem;
  parameterSet: ParameterSetDoc;
  generation_metadata: ControlledGenerationMetadata;
  transition_regime: string;
  regime_tags: string[];
  max_alignment_lag: number;
  peak_flashpoint_risk: number;
}

interface InterpolationRegimeTransition {
  step_index: number;
  t: number;
  from_transition_regime: string;
  to_transition_regime: string;
  added_tags: string[];
  removed_tags: string[];
  max_alignment_lag_delta: number;
  peak_flashpoint_risk_delta: number;
  categorical_switched: boolean;
}

interface ControlledInterpolateResponse {
  experiment: ExperimentSummary;
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  validationRecords: ValidationRecord[];
  points: InterpolationStepPoint[];
  regime_transitions: InterpolationRegimeTransition[];
  categorical_switch_at: number;
  steps: number;
}

type BuilderMode =
  | "manual"
  | "presets"
  | "interpolation"
  | "ladder"
  | "paired_diff";

const SECTION_ORDER: Array<{ key: string; label: string }> = [
  { key: "ai_capability_progression", label: "01. AI Capability Progression" },
  { key: "technological_development", label: "02. Technological Development" },
  { key: "ai_architecture", label: "03. AI Architecture" },
  { key: "economic_transformation", label: "04. Economic Transformation" },
  { key: "governance_regime", label: "05. Governance Regime" },
  { key: "alignment_and_control", label: "06. Alignment & Control" },
  { key: "geopolitical_competition", label: "07. Geopolitical Competition" },
  { key: "human_ai_relationship", label: "08. Human–AI Relationship" },
  { key: "technological_concentration", label: "09. Technological Concentration" },
  { key: "asi_emergence", label: "10. ASI Emergence" },
];

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function humanize(token: string): string {
  return token
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatVal(value: unknown): string {
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, "");
  }
  if (typeof value === "string") return value.replace(/_/g, " ");
  return String(value ?? "—");
}

function fmtNum2(value: string | number | undefined): string {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "—";
}

function getNumericStep(field: string, schema: JsonSchemaProperty): number {
  if (schema.type === "integer") return 1;
  if (field === "productivity_multiplier") return 0.1;
  return 0.01;
}

function buildDefaultParameters(): ParameterConfig {
  return {
    ai_capability_progression: {
      pace: "steady",
      recursive_self_improvement_rate: 0.45,
      horizon_years: 12,
    },
    technological_development: {
      compute_scaling: "exponential",
      algorithmic_efficiency_gain: 0.55,
      hardware_bottleneck: "energy",
    },
    ai_architecture: {
      paradigm: "world_model_agents",
      agentic_autonomy: 0.55,
      interpretability_level: 0.45,
    },
    economic_transformation: {
      automation_displacement: 0.45,
      productivity_multiplier: 3.5,
      distribution_model: "public_compute_dividends",
    },
    governance_regime: {
      regulatory_model: "national_licensing",
      enforcement_capacity: 0.55,
      international_coordination: "multilateral_partial",
    },
    alignment_and_control: {
      alignment_maturity: 0.55,
      corrigibility: "conditionally_stable",
      deception_risk: 0.35,
    },
    geopolitical_competition: {
      race_intensity: 0.55,
      polarity: "bipolar",
      espionage_and_proliferation: "moderate_leakage",
    },
    human_ai_relationship: {
      integration_mode: "cognitive_augmentation",
      human_agency_preservation: 0.6,
      societal_trust: 0.55,
    },
    technological_concentration: {
      market_structure: "oligopoly",
      open_source_viability: 0.45,
      frontier_actor_count: 5,
    },
    asi_emergence: {
      emergence_mode: "institutional_cyborg_network",
      takeoff_speed: "moderate_years",
      strategic_decisiveness: 0.45,
    },
  };
}

function extractAnchorParams(
  anchorKey: string,
  presets: ControlledPreset[],
  scenarios: ScenarioItem[]
): { parameters: ParameterConfig; id: string; label: string } | null {
  if (anchorKey.startsWith("preset:")) {
    const id = anchorKey.slice("preset:".length);
    const p = presets.find((item) => item.id === id);
    if (!p) return null;
    return { parameters: p.parameters, id: p.id, label: p.label };
  }
  if (anchorKey.startsWith("scenario:")) {
    const id = anchorKey.slice("scenario:".length);
    const sc = scenarios.find((item) => item.id === id);
    if (!sc) return null;
    return { parameters: sc.structured_data, id: sc.id, label: sc.title };
  }
  return null;
}

export function ControlledScenarioTab({
  user,
  scenarios,
  parameterSchema,
  onRefresh,
  onSelectScenario,
  onOpenPhaseSpace,
  onOpenSimulationLab,
}: {
  user: User | null;
  scenarios: ScenarioItem[];
  parameterSchema: ParameterJsonSchema | null;
  onRefresh: () => Promise<void>;
  onSelectScenario: (scenarioId: string) => void;
  onOpenPhaseSpace: () => void;
  onOpenSimulationLab: () => void;
}) {
  const {query}=useRoute();
  const signalTest=query.has("signal")?JSON.parse(sessionStorage.getItem("signal-test")||"null") as {id:string;title:string;path:string}|null:null;
  const modeKey=query.get("mode")??"presets";
  const mode:BuilderMode=["manual","presets","interpolation","ladder","paired_diff"].includes(modeKey)?modeKey as BuilderMode:"presets";
  const setMode=(v:BuilderMode)=>go("controlled","mode="+v);
  const [presets, setPresets] = useState<ControlledPreset[]>([]);
  const [impactMap, setImpactMap] = useState<Record<string, ParameterImpactEntry>>({});
  const [presetFilter, setPresetFilter] = useState<
    "all" | "coherent_extreme" | "tail_risk" | "boundary_corner"
  >("all");
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsError, setPresetsError] = useState<string | null>(null);
  const [localSchema, setLocalSchema] = useState<ParameterJsonSchema | null>(
    parameterSchema
  );

  // Manual editor state
  const [parameters, setParameters] = useState<ParameterConfig>(() =>
    buildDefaultParameters()
  );
  const [parametersLocked, setParametersLocked] = useState(true);
  const [experimentalRole, setExperimentalRole] =
    useState<ControlledExperimentalRole>("controlled_comparison");
  const [configurationMode, setConfigurationMode] =
    useState<ControlledConfigurationMode>("manual");
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [clonedFromScenarioId, setClonedFromScenarioId] = useState<string | null>(
    null
  );
  const [experimentName, setExperimentName] = useState("");
  const [titleHint, setTitleHint] = useState("");
  const [randomSeed, setRandomSeed] = useState("4242");
  const [ontologyVersion, setOntologyVersion] = useState<"1.0" | "2.0">("2.0");

  // Optional Ollama selector (single Manual / Preset runs only)
  const [useOllama, setUseOllama] = useState(false);
  const [ollamaModel, setOllamaModel] = useState("Gemma3:4b");
  const [ollamaTemperature, setOllamaTemperature] = useState(0.7);

  // Debounced live validation state
  const [validation, setValidation] = useState<ValidationPreviewResponse | null>(
    null
  );
  const [validating, setValidating] = useState(false);
  const validateReqId = useRef(0);

  // Interpolation sweep state
  const [anchorAKey, setAnchorAKey] = useState("preset:maximum_acceleration");
  const [anchorBKey, setAnchorBKey] = useState("preset:maximum_human_agency");
  const [sweepSteps, setSweepSteps] = useState(5);
  const [categoricalSwitchAt, setCategoricalSwitchAt] = useState(0.5);
  const [sweepAutoRepair, setSweepAutoRepair] = useState(true);
  const [sweepName, setSweepName] = useState("");
  const [sweepSeed, setSweepSeed] = useState("5150");

  // Execution / results state
  const [running, setRunning] = useState(false);
  const elapsedSec = useElapsedTimer(running);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [lastSingle, setLastSingle] = useState<ControlledGenerateResponse | null>(()=>readArtifact<ControlledGenerateResponse>("controlled")?.data??null);
  const [lastSweep, setLastSweep] =
    useState<ControlledInterpolateResponse | null>(()=>readArtifact<ControlledInterpolateResponse>("interpolation")?.data??null);

  useEffect(() => {
    if (parameterSchema) {
      setLocalSchema(parameterSchema);
      return;
    }
    let cancelled = false;
    fetch("/api/schemas")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { parameter_schema?: ParameterJsonSchema } | null) => {
        if (!cancelled && data?.parameter_schema) {
          setLocalSchema(data.parameter_schema);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [parameterSchema]);

  const loadPresets = useCallback(async () => {
    setPresetsLoading(true);
    setPresetsError(null);
    try {
      const res = await fetch("/api/controlled/presets");
      if (!res.ok) throw new Error(`HTTP ${res.status} loading controlled presets`);
      const json = (await res.json()) as {
        presets?: ControlledPreset[];
        parameter_impact_map?: Record<string, ParameterImpactEntry>;
      };
      const list = json.presets ?? [];
      setPresets(list);
      if (json.parameter_impact_map) {
        setImpactMap(json.parameter_impact_map);
      }
      if (list.length >= 2) {
        setAnchorAKey((prev) =>
          prev && list.some((p) => `preset:${p.id}` === prev)
            ? prev
            : `preset:${list[0].id}`
        );
        setAnchorBKey((prev) =>
          prev && list.some((p) => `preset:${p.id}` === prev)
            ? prev
            : `preset:${list[Math.min(4, list.length - 1)].id}`
        );
      }
    } catch (err) {
      setPresetsError(
        err instanceof Error ? err.message : "Failed to load controlled presets."
      );
    } finally {
      setPresetsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  // Debounced live validation against POST /api/controlled/validate
  useEffect(() => {
    if (mode !== "manual") return;
    const reqId = validateReqId.current + 1;
    validateReqId.current = reqId;
    const timer = window.setTimeout(() => {
      setValidating(true);
      fetch("/api/controlled/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parameters }),
      })
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`Validation HTTP ${r.status}`);
          }
          return (await r.json()) as ValidationPreviewResponse;
        })
        .then((res) => {
          if (validateReqId.current === reqId) {
            setValidation(res);
          }
        })
        .catch(() => {
          if (validateReqId.current === reqId) {
            setValidation(null);
          }
        })
        .finally(() => {
          if (validateReqId.current === reqId) {
            setValidating(false);
          }
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [mode, parameters]);

  const controlledScenarios = useMemo(
    () =>
      scenarios
        .filter((s) => s.generation_method === "controlled")
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [scenarios]
  );

  function updateField(
    section: string,
    field: string,
    nextValue: string | number
  ) {
    setParameters((prev) => ({
      ...prev,
      [section]: {
        ...(prev[section] ?? {}),
        [field]: nextValue,
      },
    }));
    // Once a user manually edits parameters, track mode as manual unless reset from a preset
    if (configurationMode !== "manual") {
      setConfigurationMode("manual");
      setSelectedPresetId(null);
    }
  }

  function handleCloneScenario(scenarioId: string) {
    if (!scenarioId) return;
    const source = scenarios.find((s) => s.id === scenarioId);
    if (!source) return;
    setParameters(cloneJson(source.structured_data));
    setClonedFromScenarioId(source.id);
    setSelectedPresetId(null);
    setConfigurationMode("manual");
    setExperimentalRole("controlled_comparison");
    setTitleHint(`${source.title} (Controlled Variant)`.slice(0, 140));
    setActionError(null);
    setActionSuccess(
      `Loaded parameters from "${source.title}". Locked mode preserves exact values.`
    );
    setMode("manual");
  }

  function handleLoadPresetIntoEditor(preset: ControlledPreset) {
    setParameters(cloneJson(preset.parameters));
    setSelectedPresetId(preset.id);
    setClonedFromScenarioId(null);
    setConfigurationMode("extreme_preset");
    setExperimentalRole(preset.experimental_role);
    setExperimentName(`Controlled Preset: ${preset.label}`);
    setTitleHint(`${preset.label} Boundary Run`);
    setActionError(null);
    setActionSuccess(`Loaded preset "${preset.label}" into Manual editor.`);
    setMode("manual");
  }

  function handleApplyAutoRepair() {
    if (!validation?.repaired_parameters) return;
    setParameters(cloneJson(validation.repaired_parameters));
    setActionError(null);
    setActionSuccess(
      `Applied ${validation.diff.length} explicit cross-field auto-repair adjustment${validation.diff.length === 1 ? "" : "s"}.`
    );
  }

  async function handleGenerateSingle(opts?: {
    overrideParams?: ParameterConfig;
    overrideMode?: ControlledConfigurationMode;
    overridePresetId?: string | null;
    overrideRole?: ControlledExperimentalRole;
    overrideExpName?: string;
    overrideTitleHint?: string;
    overrideLocked?: boolean;
  }) {
    setRunning(true);
    setActionError(null);
    setActionSuccess(null);
    setLastSweep(null);

    const parsedSeed = Number(randomSeed);
    const seed = Number.isFinite(parsedSeed) ? Math.trunc(parsedSeed) : 4242;
    const locked = opts?.overrideLocked ?? parametersLocked;

    try {
      const res = await fetch("/api/controlled/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experiment_name:
            opts?.overrideExpName ?? (experimentName.trim() || undefined),
          title_hint: opts?.overrideTitleHint ?? (titleHint.trim() || null),
          configuration_mode: opts?.overrideMode ?? configurationMode,
          preset_id:
            opts?.overridePresetId !== undefined
              ? opts.overridePresetId
              : selectedPresetId,
          cloned_from_scenario_id: opts?.overridePresetId
            ? null
            : clonedFromScenarioId,
          experimental_role: opts?.overrideRole ?? experimentalRole,
          parameters: opts?.overrideParams ?? parameters,
          parameters_locked: locked,
          apply_auto_repair: !locked,
          use_ollama: useOllama,
          ollama_model: useOllama ? ollamaModel : null,
          temperature: useOllama ? ollamaTemperature : null,
          random_seed: seed,
          persist: !user,
          ontology_version: ontologyVersion,
        }),
      });

      const data = (await res.json()) as Partial<ControlledGenerateResponse> & {
        error?: string;
        conflicts?: string[];
        diff?: ValidationDiffEntry[];
        repaired_parameters?: ParameterConfig | null;
      };

      if (!res.ok || !data.experiment || !data.scenario || !data.parameterSet) {
        const conflictText =
          Array.isArray(data.conflicts) && data.conflicts.length > 0
            ? ` Conflicts: ${data.conflicts.join(" | ")}`
            : "";
        throw new Error(`${data.error || `HTTP ${res.status}`}${conflictText}`);
      }

      if (user) {
        await saveExperimentExecution(user.uid, {
          experiment: data.experiment,
          parameterSets: [data.parameterSet],
          scenarios: [data.scenario],
          validationRecords: data.validationRecords ?? [],
          isNewExperiment: true,
        });
      }

      await saveArtifact("controlled",data,parameters,data.scenario.experiment_id,data.scenario.random_seed);
      setLastSingle(data as ControlledGenerateResponse);
      setActionSuccess(
        `Generated controlled scenario "${data.scenario.title}" (excluded from pooled statistics, empirical coverage = 0%).`
      );
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Failed to generate controlled scenario."
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleRunInterpolation() {
    const anchorA = extractAnchorParams(anchorAKey, presets, scenarios);
    const anchorB = extractAnchorParams(anchorBKey, presets, scenarios);
    if (!anchorA || !anchorB) {
      setActionError("Select valid Anchor A and Anchor B configurations.");
      return;
    }

    setRunning(true);
    setActionError(null);
    setActionSuccess(null);
    setLastSingle(null);

    const parsedSeed = Number(sweepSeed);
    const seed = Number.isFinite(parsedSeed) ? Math.trunc(parsedSeed) : 5150;

    try {
      const res = await fetch("/api/controlled/interpolate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anchor_a_parameters: anchorA.parameters,
          anchor_b_parameters: anchorB.parameters,
          anchor_a_id: anchorA.id,
          anchor_b_id: anchorB.id,
          anchor_a_label: anchorA.label,
          anchor_b_label: anchorB.label,
          steps: sweepSteps,
          categorical_switch_at: categoricalSwitchAt,
          apply_auto_repair: sweepAutoRepair,
          experiment_name: sweepName.trim() || undefined,
          random_seed: seed,
          persist: !user,
          ontology_version: ontologyVersion,
        }),
      });

      const data = (await res.json()) as Partial<ControlledInterpolateResponse> & {
        error?: string;
        conflicts?: string[];
      };

      if (!res.ok || !data.experiment || !data.scenarios || !data.points) {
        const conflictText =
          Array.isArray(data.conflicts) && data.conflicts.length > 0
            ? ` Conflicts: ${data.conflicts.join(" | ")}`
            : "";
        throw new Error(`${data.error || `HTTP ${res.status}`}${conflictText}`);
      }

      if (user) {
        await saveExperimentExecution(user.uid, {
          experiment: data.experiment,
          parameterSets: data.parameterSets ?? [],
          scenarios: data.scenarios,
          validationRecords: data.validationRecords ?? [],
          isNewExperiment: true,
        });
      }

      await saveArtifact("interpolation",data,data.points.map(p=>p.generation_metadata.requested_parameters));
      setLastSweep(data as ControlledInterpolateResponse);
      setActionSuccess(
        `Completed ${data.steps}-step interpolation sweep (${data.regime_transitions?.length ?? 0} regime transition${data.regime_transitions?.length === 1 ? "" : "s"} detected).`
      );
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Failed to run interpolation sweep."
      );
    } finally {
      setRunning(false);
    }
  }

  const hasConflicts = validation ? !validation.valid : false;

  return (
    <div className="space-y-6">
      {/* Header panel */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-900">
              Controlled Scenario Lab
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              Author deterministic boundary stress tests, load versioned canonical presets, run linear A → B interpolation sweeps, or inspect One-Factor Ladders and Paired Diffs across all 30 ontology parameters. Every controlled output is a{" "}
              <span className="font-medium text-slate-800">
                counterfactual / stress test under chosen inputs
              </span>{" "}
              with <span className="font-mono text-slate-800">0%</span> empirical coverage — strictly excluded from pooled means, effective sample size, correlation matrices, and empirical diagnostic gates.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-500">
              <span className="font-mono tabular-nums">
                {controlledScenarios.length} controlled run{controlledScenarios.length === 1 ? "" : "s"} in workspace
              </span>
              <span aria-hidden="true">·</span>
              <span>counterfactual / stress test under chosen inputs</span>
              <span aria-hidden="true">·</span>
              <span>
                {parametersLocked ? "Parameters locked by default" : "Auto-repair enabled on unlock"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenPhaseSpace}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Activity className="h-3.5 w-3.5 text-teal-700" />
              Open in Phase Space Explorer
            </button>
            <button
              type="button"
              onClick={onOpenSimulationLab}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FlaskConical className="h-3.5 w-3.5 text-teal-700" />
              Open in Simulation Lab
            </button>
          </div>
        </div>

        {/* Sub-mode segmented tabs */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { key: "presets", label: `Presets (${presets.length || 11})` },
                { key: "manual", label: "Manual" },
                { key: "interpolation", label: "A → B Interpolation" },
                { key: "ladder", label: "One-Factor Ladder" },
                { key: "paired_diff", label: "Paired Diff (A vs. B)" },
              ] as const
            ).map((item) => {
              const active = mode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setMode(item.key);
                    setActionError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {(mode === "presets" || mode === "manual") && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                <span className="whitespace-nowrap">Clone scenario:</span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    handleCloneScenario(e.target.value);
                    e.target.value = "";
                  }}
                  className="max-w-[260px] truncate rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Select existing scenario...</option>
                  {scenarios.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.generation_method}] {s.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      </section>

      {actionError && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* MODE 1: EXTREME PRESETS */}
      {mode === "presets" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <OllamaModelSelector
              useOllama={useOllama}
              onToggleUseOllama={setUseOllama}
              selectedModel={ollamaModel}
              onSelectModel={setOllamaModel}
              temperature={ollamaTemperature}
              onChangeTemperature={setOllamaTemperature}
              accent="indigo"
            />
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex items-center gap-1.5">
                <span>Seed:</span>
                <input
                  type="number"
                  value={randomSeed}
                  onChange={(e) => setRandomSeed(e.target.value)}
                  className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Ontology:</span>
                <select
                  aria-label="Ontology version"
                  value={ontologyVersion}
                  onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                >
                  <option value="1.0">1.0</option>
                  <option value="2.0">2.0</option>
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white p-1 text-[11px]">
              {(
                [
                  { key: "all", label: `All (${presets.length})` },
                  {
                    key: "coherent_extreme",
                    label: `Coherent Extreme (${presets.filter((p) => p.coverage_group === "coherent_extreme").length})`,
                  },
                  {
                    key: "tail_risk",
                    label: `Tail Risk (${presets.filter((p) => p.coverage_group === "tail_risk").length})`,
                  },
                  {
                    key: "boundary_corner",
                    label: `Boundary Fixtures (${presets.filter((p) => p.preset_class === "boundary_corner").length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setPresetFilter(f.key)}
                  className={`rounded px-2.5 py-1 font-medium transition whitespace-nowrap ${
                    presetFilter === f.key
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              Default narrative: deterministic template (use_ollama: false)
            </span>
          </div>

          {presetsLoading ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Loading canonical controlled presets...
            </div>
          ) : presetsError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              {presetsError}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {presets
                .filter((preset) => {
                  if (presetFilter === "all") return true;
                  if (presetFilter === "boundary_corner") {
                    return preset.preset_class === "boundary_corner";
                  }
                  if (presetFilter === "tail_risk") {
                    return preset.coverage_group === "tail_risk";
                  }
                  return preset.coverage_group === "coherent_extreme";
                })
                .map((preset) => {
                const p = preset.parameters;
                const isFixture = preset.preset_class === "boundary_corner";
                return (
                  <article
                    key={preset.id}
                    className={`flex flex-col justify-between rounded-lg border bg-white p-4 ${
                      isFixture ? "border-amber-200" : "border-slate-200"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-medium ${
                              isFixture
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-slate-50 text-slate-700"
                            }`}
                          >
                            {isFixture
                              ? "boundary_corner fixture"
                              : preset.coverage_group === "tail_risk"
                                ? "coherent_extreme · tail_risk"
                                : "coherent_extreme"}
                          </span>
                          <span className="font-mono text-slate-400">
                            v{preset.version ?? "1.0.0"}
                            {preset.content_hash
                              ? ` · #${preset.content_hash.slice(0, 8)}`
                              : ""}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-semibold text-slate-900">
                          {preset.label}
                        </h3>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {preset.description ?? preset.tagline}
                      </p>
                      <p className="border-t border-slate-100 pt-2 text-[11px] leading-relaxed text-slate-500">
                        {preset.rationale}
                      </p>

                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-100 pt-2.5 text-[11px]">
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Horizon</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {p.ai_capability_progression.horizon_years}y
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">RSI Rate</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {fmtNum2(p.ai_capability_progression.recursive_self_improvement_rate)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Alignment</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {fmtNum2(p.alignment_and_control.alignment_maturity)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Deception</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {fmtNum2(p.alignment_and_control.deception_risk)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Agency</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {fmtNum2(p.human_ai_relationship.human_agency_preservation)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Actors</dt>
                          <dd className="font-mono tabular-nums text-slate-800">
                            {p.technological_concentration.frontier_actor_count}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        disabled={running}
                        onClick={() =>
                          void handleGenerateSingle({
                            overrideParams: preset.parameters,
                            overrideMode: "extreme_preset",
                            overridePresetId: preset.id,
                            overrideRole: preset.experimental_role,
                            overrideExpName: `Controlled Preset: ${preset.label}`,
                            overrideTitleHint: `${preset.label} Boundary Run`,
                            overrideLocked: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3" />
                        {running ? `Generating (${formatElapsedSeconds(elapsedSec)})…` : "Generate Locked"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadPresetIntoEditor(preset)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        Customize in Manual
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* MODE 2: MANUAL SCHEMA-DRIVEN EDITOR */}
      {signalTest&&mode==="manual"&&<div className="rounded-lg bg-teal-50 p-4 text-sm"><strong>Signal impact · {signalTest.title}</strong><p>Suggested input · {getParameterLabel(signalTest.path)}. Record a baseline before editing the value. Compare saved results in Paired Diff.</p><button className="underline" onClick={()=>{setTitleHint(("Signal "+signalTest.id).slice(0,140));document.getElementById(signalTest.path)?.focus()}}>Approve reference and focus parameter</button> · <button className="underline" onClick={()=>go("controlled","mode=ladder&signal=1")}>Explore sensitivity in Ladder</button><ImpactPreview key={signalTest.id+signalTest.path} path={signalTest.path} signalId={signalTest.id} parameters={parameters} seed={randomSeed}/></div>}
      {mode === "manual" && (
        <section className="space-y-4">
          {/* Controls bar */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-700">Experiment Name</span>
                <input
                  type="text"
                  placeholder="Optional label"
                  value={experimentName}
                  onChange={(e) => setExperimentName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-700">Scenario Title Hint</span>
                <input
                  type="text"
                  placeholder="Optional scenario title"
                  value={titleHint}
                  onChange={(e) => setTitleHint(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-700">Experimental Role</span>
                <select
                  value={experimentalRole}
                  onChange={(e) =>
                    setExperimentalRole(e.target.value as ControlledExperimentalRole)
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="controlled_comparison">Controlled comparison</option>
                  <option value="boundary_stress_test">Boundary stress test</option>
                  <option value="interpolation_point">Interpolation point</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Random Seed</span>
                  <input
                    type="number"
                    value={randomSeed}
                    onChange={(e) => setRandomSeed(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Ontology</span>
                  <select
                    value={ontologyVersion}
                    onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="1.0">1.0</option>
                    <option value="2.0">2.0</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => setParametersLocked((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    parametersLocked
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-amber-300 bg-amber-50 text-amber-900"
                  }`}
                >
                  {parametersLocked ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      Parameters Locked (Strict)
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      Unlocked (Allow Auto-Repair)
                    </>
                  )}
                </button>

                <span className="text-[11px] text-slate-500">
                  {parametersLocked
                    ? "Conflicting cross-field edits return HTTP 400 and never silently mutate your values."
                    : "When conflicting, generation applies documented cross-field auto-repair rules."}
                </span>

                {clonedFromScenarioId && (
                  <span className="text-[11px] text-slate-500">
                    Cloned from{" "}
                    <span className="font-mono text-slate-700">
                      {clonedFromScenarioId.slice(0, 8)}
                    </span>
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={running || (parametersLocked && hasConflicts)}
                onClick={() => void handleGenerateSingle()}
                className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {running ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {running ? `Generating (${formatElapsedSeconds(elapsedSec)})…` : "Generate Controlled Scenario"}
              </button>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <OllamaModelSelector
                useOllama={useOllama}
                onToggleUseOllama={setUseOllama}
                selectedModel={ollamaModel}
                onSelectModel={setOllamaModel}
                temperature={ollamaTemperature}
                onChangeTemperature={setOllamaTemperature}
                accent="indigo"
              />
            </div>
          </div>

          {/* Live validation & explicit auto-repair diff */}
          <div
            className={`rounded-lg border px-4 py-3 text-xs ${
              validating
                ? "border-slate-200 bg-slate-50 text-slate-600"
                : validation?.valid
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                : validation
                ? "border-amber-200 bg-amber-50/80 text-amber-950"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-medium">
                {validating ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-500" />
                    Validating 30 parameters against schema & cross-field rules...
                  </>
                ) : validation?.valid ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Valid configuration · 0 schema issues · 0 cross-field conflicts
                  </>
                ) : validation ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    {validation.schema_issues.length} schema issue
                    {validation.schema_issues.length === 1 ? "" : "s"} ·{" "}
                    {validation.cross_field_issues.length} cross-field conflict
                    {validation.cross_field_issues.length === 1 ? "" : "s"}
                  </>
                ) : (
                  <span>Validation preview ready.</span>
                )}
              </div>

              {validation &&
                !validation.valid &&
                validation.repaired_parameters &&
                validation.diff.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyAutoRepair}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-white px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Apply Auto-Repair ({validation.diff.length})
                  </button>
                )}
            </div>

            {validation && !validation.valid && (
              <div className="mt-3 space-y-2 border-t border-amber-200/70 pt-2.5">
                <ul className="list-disc space-y-1 pl-5 text-[11px] text-amber-950">
                  {validation.schema_issues.map((issue, idx) => (
                    <li key={`schema-${idx}`}>
                      <span className="font-mono">{getParameterLabel(issue.path)}</span>: {issue.message}
                    </li>
                  ))}
                  {validation.cross_field_issues.map((issue) => (
                    <li key={issue.rule_id}>
                      <span className="font-mono">{issue.rule_id}</span>: {issue.message}
                    </li>
                  ))}
                </ul>

                {validation.diff.length > 0 && (
                  <div className="overflow-x-auto rounded border border-amber-200 bg-white">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-amber-100 bg-amber-50/50 text-slate-600">
                        <tr>
                          <th className="px-3 py-1.5 font-medium">Parameter Path</th>
                          <th className="px-3 py-1.5 font-medium">Current</th>
                          <th className="px-3 py-1.5 font-medium">Proposed Auto-Repair</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {validation.diff.map((d) => (
                          <tr key={getParameterLabel(d.path)}>
                            <td className="px-3 py-1.5 text-slate-800">{getParameterLabel(d.path)}</td>
                            <td className="px-3 py-1.5 text-rose-700">
                              {formatVal(d.before)}
                            </td>
                            <td className="px-3 py-1.5 text-emerald-700">
                              {formatVal(d.after)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 10 Ontology Sections dynamically driven by parameter_schema.json */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {SECTION_ORDER.map(({ key, label }) => {
              const sectionObj = parameters[key] as Record<string, string | number>;
              const schemaProps = localSchema?.properties?.[key]?.properties ?? {};
              const fields = Object.keys(sectionObj);
              return (
                <div
                  key={key}
                  className="rounded-lg border border-slate-200 bg-white p-4"
                >
                  <h3 className="mb-3 border-b border-slate-100 pb-2 text-xs font-semibold text-slate-900">
                    {label}
                  </h3>
                  <div className="space-y-3">
                    {fields.map((field) => {
                      const val = sectionObj[field];
                      const fieldSchema = schemaProps[field] ?? {};
                      const isNumeric = typeof val === "number";
                      if (isNumeric) {
                        const min =
                          typeof fieldSchema.minimum === "number"
                            ? fieldSchema.minimum
                            : 0;
                        const max =
                          typeof fieldSchema.maximum === "number"
                            ? fieldSchema.maximum
                            : 1;
                        const step = getNumericStep(field, fieldSchema);
                        return (
                          <div key={field} className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <label
                                  htmlFor={`${key}.${field}`}
                                  className="text-slate-700"
                                >
                                  {getParameterLabel(`${key}.${field}`)}
                                </label>
                                <ParameterImpactBadge
                                  entry={impactMap[`${key}.${field}`]}
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  [{min}..{max}]
                                </span>
                                <input
                                  id={`${key}.${field}`}
                                  type="number"
                                  min={min}
                                  max={max}
                                  step={step}
                                  value={val}
                                  onChange={(e) => {
                                    const next = Number(e.target.value);
                                    if (!Number.isFinite(next)) return;
                                    const clamped = Math.max(min, Math.min(max, next));
                                    updateField(
                                      key,
                                      field,
                                      fieldSchema.type === "integer"
                                        ? Math.round(clamped)
                                        : Math.round(clamped * 10000) / 10000
                                    );
                                  }}
                                  className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none"
                                />
                              </div>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={val}
                              onChange={(e) => {
                                const next = Number(e.target.value);
                                updateField(
                                  key,
                                  field,
                                  fieldSchema.type === "integer"
                                    ? Math.round(next)
                                    : Math.round(next * 10000) / 10000
                                );
                              }}
                              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-teal-700"
                            />
                          </div>
                        );
                      }

                      const options =
                        Array.isArray(fieldSchema.enum) && fieldSchema.enum.length > 0
                          ? fieldSchema.enum
                          : [String(val)];
                      return (
                        <div
                          key={field}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label
                              htmlFor={`${key}.${field}`}
                              className="text-slate-700"
                            >
                              {getParameterLabel(`${key}.${field}`)}
                            </label>
                            <ParameterImpactBadge
                              entry={impactMap[`${key}.${field}`]}
                            />
                          </div>
                          <select
                            id={`${key}.${field}`}
                            value={String(val)}
                            onChange={(e) => updateField(key, field, e.target.value)}
                            className="max-w-[230px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                          >
                            {options.map((opt) => (
                              <option key={opt} value={opt}>
                                {humanize(opt)}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* MODE 3: A -> B LINEAR INTERPOLATION */}
      {mode === "interpolation" && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              A → B Linear Parameter Interpolation
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Interpolates numeric parameters linearly from{" "}
              <span className="font-mono">t = 0.00</span> (Anchor A) to{" "}
              <span className="font-mono">t = 1.00</span> (Anchor B), switching categorical enums at the configured threshold. Runs deterministically without LLM overhead and flags regime transitions along the trajectory.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Anchor A (t = 0.00)</span>
              <select
                value={anchorAKey}
                onChange={(e) => setAnchorAKey(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <optgroup label="Extreme Presets">
                  {presets.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                {scenarios.length > 0 && (
                  <optgroup label="Workspace Scenarios">
                    {scenarios.map((s) => (
                      <option key={s.id} value={`scenario:${s.id}`}>
                        [{s.generation_method}] {s.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Anchor B (t = 1.00)</span>
              <select
                value={anchorBKey}
                onChange={(e) => setAnchorBKey(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <optgroup label="Extreme Presets">
                  {presets.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
                {scenarios.length > 0 && (
                  <optgroup label="Workspace Scenarios">
                    {scenarios.map((s) => (
                      <option key={s.id} value={`scenario:${s.id}`}>
                        [{s.generation_method}] {s.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Steps (2–21)</span>
              <input
                type="number"
                min={2}
                max={21}
                step={1}
                value={sweepSteps}
                onChange={(e) =>
                  setSweepSteps(
                    Math.max(2, Math.min(21, Math.trunc(Number(e.target.value) || 5)))
                  )
                }
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">
                Categorical Switch at t
              </span>
              <input
                type="number"
                min={0.05}
                max={1}
                step={0.05}
                value={categoricalSwitchAt}
                onChange={(e) =>
                  setCategoricalSwitchAt(
                    Math.max(
                      0.05,
                      Math.min(1, Number(e.target.value) || 0.5)
                    )
                  )
                }
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Sweep Name</span>
              <input
                type="text"
                placeholder="Optional sweep label"
                value={sweepName}
                onChange={(e) => setSweepName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-700">Base Seed</span>
                <input
                  type="number"
                  value={sweepSeed}
                  onChange={(e) => setSweepSeed(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-slate-700">Ontology</span>
                <select
                  value={ontologyVersion}
                  onChange={(e) => setOntologyVersion(e.target.value as "1.0" | "2.0")}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="1.0">1.0</option>
                  <option value="2.0">2.0</option>
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={sweepAutoRepair}
                onChange={(e) => setSweepAutoRepair(e.target.checked)}
                className="rounded border-slate-300"
              />
              Allow explicit cross-field auto-repair on intermediate sweep points (logged per point)
            </label>

            <button
              type="button"
              disabled={running || presets.length === 0}
              onClick={() => void handleRunInterpolation()}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {running ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRight className="h-3.5 w-3.5" />
              )}
              {running ? `Running Sweep (${formatElapsedSeconds(elapsedSec)})…` : `Run ${sweepSteps}-Step Sweep`}
            </button>
          </div>
        </section>
      )}

      {/* MODE 4: ONE-FACTOR LADDER */}
      <Panel active={mode === "ladder"}>
        <OneFactorLadderPanel signalPath={signalTest?.path}
          presets={presets}
          scenarios={scenarios}
          impactMap={impactMap}
        />
      </Panel>

      {/* MODE 5: PAIRED VARIANTS DIFF */}
      <Panel active={mode === "paired_diff"}>
        <PairedVariantsDiffPanel
          scenarios={scenarios}
          impactMap={impactMap}
        />
      </Panel>

      {/* Latest single controlled scenario result */}
      {lastSingle && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                counterfactual / stress test under chosen inputs ·{" "}
                {humanize(lastSingle.generation_metadata.configuration_mode)} ·{" "}
                {lastSingle.generation_metadata.parameters_locked ? "Locked" : "Unlocked"} ·{" "}
                {lastSingle.generation_metadata.auto_repaired
                  ? `Auto-repaired (${lastSingle.generation_metadata.repaired_rules.join(", ")})`
                  : "Unmodified vector"}
                {lastSingle.generation_metadata.preset_content_hash
                  ? ` · v${lastSingle.generation_metadata.preset_version ?? "1.0.0"} #${lastSingle.generation_metadata.preset_content_hash.slice(0, 8)}`
                  : ""}
              </p>
              {lastSingle.generation_metadata.rule_warnings &&
                lastSingle.generation_metadata.rule_warnings.length > 0 && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700">
                    Soft rule warning
                    {lastSingle.generation_metadata.rule_warnings.length === 1 ? "" : "s"}:{" "}
                    {lastSingle.generation_metadata.rule_warnings
                      .map((w) => w.code)
                      .join(", ")}
                  </p>
                )}
              <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                {lastSingle.scenario.title}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectScenario(lastSingle.scenario.id)}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Inspect Scenario
              </button>
              <button
                type="button"
                onClick={onOpenPhaseSpace}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Phase Space
              </button>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            {lastSingle.scenario.assembled_data.scenario.executive_summary}
          </p>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
            <span>
              Scenario checks · <span className="font-medium text-slate-800">{lastSingle.scenario.status === "validated" ? "Passed" : lastSingle.scenario.status}</span> · Controlled counterfactual · zero empirical coverage by design
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Epistemic regime:{" "}
              <span className="font-mono text-slate-800">
                researcher_controlled
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Empirical coverage: <span className="font-mono tabular-nums text-slate-800">0%</span>
            </span>
            {lastSingle.scenario.assembled_data.scenario.regime_tags.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Regimes:{" "}
                  {lastSingle.scenario.assembled_data.scenario.regime_tags
                    .map((t) => t.replace(/_/g, " "))
                    .join(", ")}
                </span>
              </>
            )}
          </div>
        </section>
      )}

      {/* Latest interpolation sweep result */}
      {lastSweep && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                Interpolation Sweep · {lastSweep.steps} steps · Switch at t=
                <span className="font-mono tabular-nums">
                  {lastSweep.categorical_switch_at.toFixed(2)}
                </span>{" "}
                · {lastSweep.regime_transitions.length} transition
                {lastSweep.regime_transitions.length === 1 ? "" : "s"}
              </p>
              <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                {lastSweep.experiment.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={onOpenPhaseSpace}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              View Sweep in Phase Space
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Step</th>
                  <th className="py-2 pr-3 text-right">t</th>
                  <th className="py-2 pr-3">Transition Regime</th>
                  <th className="py-2 pr-3 text-right">Max Lag</th>
                  <th className="py-2 pr-3 text-right">Peak Flashpoint</th>
                  <th className="py-2 pr-3">Auto-Repair</th>
                  <th className="py-2 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lastSweep.points.map((pt) => {
                  const tr = lastSweep.regime_transitions.find(
                    (item) => item.step_index === pt.step_index
                  );
                  return (
                    <tr
                      key={pt.scenario.id}
                      className={tr?.categorical_switched ? "bg-amber-50/50" : "hover:bg-slate-50"}
                    >
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-700">
                        {pt.step_index + 1}/{pt.steps_total}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-900">
                        {pt.t.toFixed(2)}
                      </td>
                      <td className="py-2 pr-3 text-slate-700">
                        {humanize(pt.transition_regime)}
                        {tr?.categorical_switched && (
                          <span className="ml-2 text-[10px] font-medium text-amber-800">
                            (categorical switch)
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                        {pt.max_alignment_lag.toFixed(3)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                        {pt.peak_flashpoint_risk.toFixed(3)}
                      </td>
                      <td className="py-2 pr-3 text-[11px] text-slate-600">
                        {pt.generation_metadata.auto_repaired
                          ? `${pt.generation_metadata.repaired_rules.length} rule${pt.generation_metadata.repaired_rules.length === 1 ? "" : "s"}`
                          : "None"}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectScenario(pt.scenario.id)}
                          className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Existing controlled runs table */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Saved Controlled Scenarios ({controlledScenarios.length})
          </h3>
          <span className="text-[11px] text-slate-500">
            Excluded from pooled empirical statistics · Empirical coverage 0%
          </span>
        </div>

        {controlledScenarios.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No researcher-controlled scenarios yet. Generate one of the 6 extreme presets above or configure a manual run to add reference landmarks to Phase Space Explorer.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Mode</th>
                  <th className="py-2 pr-3">Lock</th>
                  <th className="py-2 pr-3 text-right">Horizon</th>
                  <th className="py-2 pr-3 text-right">Align.</th>
                  <th className="py-2 pr-3 text-right">Decep.</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {controlledScenarios.slice(0, 25).map((sc) => {
                  const meta = (
                    sc.assembled_data?.provenance as
                      | { controlled?: ControlledGenerationMetadata }
                      | undefined
                  )?.controlled;
                  return (
                    <tr key={sc.id} className="hover:bg-slate-50">
                      <td className="py-2 pr-3 font-medium text-slate-900">
                        {sc.title}
                      </td>
                      <td className="py-2 pr-3 text-slate-600">
                        {meta?.configuration_mode
                          ? humanize(meta.configuration_mode)
                          : "Manual"}
                        {meta?.preset_id ? ` · ${humanize(meta.preset_id)}` : ""}
                        {meta?.interpolation
                          ? ` · t=${meta.interpolation.t.toFixed(2)}`
                          : ""}
                      </td>
                      <td className="py-2 pr-3 text-[11px] text-slate-600">
                        {meta?.parameters_locked === false
                          ? meta.auto_repaired
                            ? "Unlocked (repaired)"
                            : "Unlocked"
                          : "Locked"}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                        {sc.structured_data.ai_capability_progression.horizon_years}y
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                        {fmtNum2(sc.structured_data.alignment_and_control?.alignment_maturity)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                        {fmtNum2(sc.structured_data.alignment_and_control?.deception_risk)}
                      </td>
                      <td className="py-2 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleCloneScenario(sc.id)}
                            className="text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap"
                          >
                            Clone
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectScenario(sc.id)}
                            className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                          >
                            Inspect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function ImpactPreview({path,signalId,parameters,seed}:{path:string;signalId:string;parameters:ParameterConfig;seed:string}){
 const [group,field]=path.split(".");
 const base=parameters[group]?.[field];
 const [value,change]=useState("");
 const [feedback,show]=useState("");
 const [busy,setBusy]=useState(false);
 if(base===undefined)return null;
 async function compare(){
 setBusy(true);show("");
 try{
 const proposed=typeof base==="number"?Number(value):value;
 if(proposed===base||!value.trim()||!Number.isFinite(Number(seed)))throw Error("Select a different value and a numeric seed.");
 const alternate={...parameters,[group]:{...parameters[group],[field]:proposed}};
 const results=await Promise.all([parameters,alternate].map(async params=>{
 const response=await fetch("/api/controlled/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({parameters:params,parameters_locked:true,apply_auto_repair:false,use_ollama:false,persist:false,random_seed:Number(seed),experimental_role:"controlled_comparison"})});
 const json=await response.json();if(!response.ok)throw Error(json.error||"Validation failed");
 const t=json.scenario.assembled_data.trajectory;
 if(!t)throw Error("Trajectory unavailable");
 return t;
 }));
 const metrics=["max_alignment_lag","peak_flashpoint_risk","horizon_years"].map(k=>({label:k,a:String(results[0][k]),b:String(results[1][k]),delta:(results[1][k]-results[0][k]).toFixed(4)}));
 const payload={a:"Signal "+signalId+" baseline",b:"Signal "+signalId+" variant",paramsA:parameters,paramsB:alternate,metrics};
 await saveArtifact("signalImpact",payload,{path,signalId,seed,parameters,proposed},undefined,Number(seed));
 show("Seed "+seed+" · "+base+" → "+proposed+"\n"+metrics.map(m=>m.label.replaceAll("_"," ")+" · "+m.a+" → "+m.b+" (change "+m.delta+")").join("\n"));
 }catch(e){show(String(e))}finally{setBusy(false)}
 }
 return <div className="mt-3 space-y-2 rounded border bg-white p-3"><p>Use the current editor as baseline A. Both runs use the same seed and locked inputs. Results stay outside pooled statistics.</p>
 <label>Baseline {base} · Proposed B {field==="hardware_bottleneck"?<select value={value} onChange={e=>change(e.target.value)}>{["","none","energy","semiconductor_supply","memory_bandwidth"].map(v=><option key={v} value={v}>{v.replaceAll("_"," ")||"Choose"}</option>)}</select>:<input className="w-24 border p-1" type="number" min="0" max="1" step=".01" value={value} onChange={e=>change(e.target.value)}/>}</label>
 <button type="button" disabled={busy} className="ml-3 rounded bg-teal-800 px-3 py-2 text-white" onClick={compare}>Approve and compare A/B</button>
 <p className="whitespace-pre-wrap">{feedback}</p></div>
}
