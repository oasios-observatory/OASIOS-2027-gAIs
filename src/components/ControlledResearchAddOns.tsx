import {saveArtifact,readArtifact} from "../utils/artifacts";
import {getParameterLabel} from "../utils/parameterLabels";
import { useEffect,useMemo, useState } from "react";
import { GitCompare, LineChart, RefreshCw, AlertTriangle } from "lucide-react";
import type {
  ControlledGenerationMetadata,
  ParameterImpactClass,
  ParameterImpactEntry,
  ScenarioItem,
} from "../types";

type ParameterConfig = Record<string, Record<string, string | number>>;

export interface PresetOption {
  id: string;
  label: string;
  version?: string;
  preset_class?: "coherent_extreme" | "boundary_corner";
  coverage_group?: "coherent_extreme" | "boundary_corner" | "tail_risk";
  content_hash?: string;
  parameters: ParameterConfig;
}

interface OneFactorLadderPoint {
  step_index: number;
  value: string | number;
  valid: boolean;
  auto_repaired: boolean;
  repaired_rules: string[];
  target_horizon_years: number;
  max_alignment_lag: number;
  peak_flashpoint_risk: number;
  transition_regime: string;
  regime_tags: string[];
}

export interface OneFactorLadderResponse {
  baseKey?:string;applyAutoRepair?:boolean;
  parameter_path: string;
  parameter_type: "numeric" | "categorical";
  impact_class: ParameterImpactClass;
  steps_count: number;
  excluded_from_pooled_stats: true;
  label: string;
  points: OneFactorLadderPoint[];
}

const IMPACT_LABELS: Record<ParameterImpactClass, string> = {
  trajectory: "trajectory",
  regime_narrative: "regime/narrative",
  inert: "inert",
};

const IMPACT_STYLES: Record<ParameterImpactClass, string> = {
  trajectory: "border-indigo-200 bg-indigo-50 text-indigo-800",
  regime_narrative: "border-amber-200 bg-amber-50 text-amber-800",
  inert: "border-slate-200 bg-slate-100 text-slate-600",
};

function humanize(token: string): string {
  return token
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function fmtVal(value: unknown): string {
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, "");
  }
  if (typeof value === "string") return value.replace(/_/g, " ");
  return String(value ?? "—");
}

function fmtDelta(a: number | null, b: number | null, suffix = ""): string {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return "—";
  const d = b - a;
  if (Math.abs(d) < 1e-6) return `0${suffix}`;
  const sign = d > 0 ? "+" : "";
  const formatted = Number.isInteger(d) ? String(d) : d.toFixed(3).replace(/\.?0+$/, "");
  return `${sign}${formatted}${suffix}`;
}

export function ParameterImpactBadge({
  entry,
}: {
  entry?: ParameterImpactEntry | null;
}) {
  if (!entry) return null;
  const title = `${IMPACT_LABELS[entry.impact]} — ${entry.note}${
    entry.reads_in.length > 0 ? ` (reads: ${entry.reads_in.join(", ")})` : ""
  }`;
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none whitespace-nowrap ${
        IMPACT_STYLES[entry.impact]
      }`}
    >
      {IMPACT_LABELS[entry.impact]}
    </span>
  );
}

function LadderSvgChart({ points }: { points: OneFactorLadderPoint[] }) {
  if (points.length === 0) return null;
  const width = 640;
  const height = 210;
  const pad = { top: 18, right: 20, bottom: 38, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xPos = (idx: number) =>
    points.length === 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (points.length - 1)) * plotW;
  const yPos = (v: number) => pad.top + (1 - Math.max(0, Math.min(1, v))) * plotH;

  const lagLine = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xPos(i).toFixed(1)},${yPos(p.max_alignment_lag).toFixed(1)}`)
    .join(" ");
  const flashLine = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xPos(i).toFixed(1)},${yPos(p.peak_flashpoint_risk).toFixed(1)}`)
    .join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span className="font-medium text-slate-700">
          Response curves (0–1 normalized scale)
        </span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-indigo-600" />
            Max Alignment Lag
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-rose-600" />
            Peak Flashpoint Risk
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="One-factor ladder response chart"
      >
        {yTicks.map((t) => {
          const y = yPos(t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
                fontFamily="ui-monospace, monospace"
              >
                {t.toFixed(2)}
              </text>
            </g>
          );
        })}

        <path d={lagLine} fill="none" stroke="#4f46e5" strokeWidth="2" />
        <path d={flashLine} fill="none" stroke="#e11d48" strokeWidth="2" />

        {points.map((p, i) => {
          const x = xPos(i);
          return (
            <g key={`${p.step_index}-${String(p.value)}`}>
              <circle
                cx={x}
                cy={yPos(p.max_alignment_lag)}
                r={p.valid ? 3.5 : 4}
                fill="#4f46e5"
                stroke={p.valid ? "#ffffff" : "#f59e0b"}
                strokeWidth={p.valid ? 1.5 : 2}
              />
              <circle
                cx={x}
                cy={yPos(p.peak_flashpoint_risk)}
                r={p.valid ? 3.5 : 4}
                fill="#e11d48"
                stroke={p.valid ? "#ffffff" : "#f59e0b"}
                strokeWidth={p.valid ? 1.5 : 2}
              />
              <text
                x={x}
                y={height - 14}
                textAnchor="middle"
                fontSize="9.5"
                fill="#475569"
                fontFamily="ui-monospace, monospace"
              >
                {typeof p.value === "number"
                  ? fmtVal(p.value)
                  : String(p.value).slice(0, 12)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function OneFactorLadderPanel({
  signalPath,
  presets,
  scenarios,
  impactMap,
}: {
  signalPath?:string;
  presets: PresetOption[];
  scenarios: ScenarioItem[];
  impactMap: Record<string, ParameterImpactEntry>;
}) {
  const [saved]=useState(()=>readArtifact<OneFactorLadderResponse>("ladder")?.data);
  const [baseKey, setBaseKey] = useState<string>(() =>
    saved?.baseKey??(presets.length > 0 ? `preset:${presets[0].id}` : "")
  );
  const [parameterPath, setParameterPath] = useState<string>(
    saved?.parameter_path??"alignment_and_control.deception_risk"
  );
  useEffect(()=>{if(signalPath)setParameterPath(signalPath)},[signalPath]);
  const [steps, setSteps] = useState<number>(saved?.steps_count??7);
  const [applyAutoRepair, setApplyAutoRepair] = useState<boolean>(saved?.applyAutoRepair??false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OneFactorLadderResponse | null>(saved??null);

  const parameterOptions = useMemo(() => {
    const entries = Object.values(impactMap);
    if (entries.length > 0) {
      return entries;
    }
    const fallbackBase = presets[0]?.parameters ?? scenarios[0]?.structured_data;
    if (!fallbackBase) return [];
    const list: ParameterImpactEntry[] = [];
    for (const [section, obj] of Object.entries(fallbackBase)) {
      for (const field of Object.keys(obj)) {
        list.push({
          path: `${section}.${field}`,
          section,
          field,
          impact: "inert",
          reads_in: [],
          note: "",
        });
      }
    }
    return list;
  }, [impactMap, presets, scenarios]);

  const effectiveBaseKey = useMemo(() => {
    if (baseKey) return baseKey;
    if (presets.length > 0) return `preset:${presets[0].id}`;
    if (scenarios.length > 0) return `scenario:${scenarios[0].id}`;
    return "";
  }, [baseKey, presets, scenarios]);

  async function handleRunLadder() {
    let baseParams: ParameterConfig | null = null;
    if (effectiveBaseKey.startsWith("preset:")) {
      const id = effectiveBaseKey.slice("preset:".length);
      baseParams = presets.find((p) => p.id === id)?.parameters ?? null;
    } else if (effectiveBaseKey.startsWith("scenario:")) {
      const id = effectiveBaseKey.slice("scenario:".length);
      baseParams = scenarios.find((s) => s.id === id)?.structured_data ?? null;
    }
    if (!baseParams) {
      setError("Select a valid base preset or scenario.");
      return;
    }

    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/controlled/ladder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          base_parameters: baseParams,
          parameter_path: parameterPath,
          steps,
          apply_auto_repair: applyAutoRepair,
        }),
      });
      const json = (await res.json()) as Partial<OneFactorLadderResponse> & {
        error?: string;
      };
      if (!res.ok || !Array.isArray(json.points)) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      await saveArtifact("ladder",{...json,baseKey:effectiveBaseKey,applyAutoRepair},{baseParams,parameterPath,steps,applyAutoRepair});
      setResult(json as OneFactorLadderResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run one-factor ladder.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            One-Factor Parameter Ladder
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            Hold 29 parameters fixed and vary one parameter across its schema range (or all enum values). Runs deterministically with zero LLM overhead and is labeled as{" "}
            <span className="font-medium text-slate-800">
              counterfactual / stress test under chosen inputs
            </span>
            .
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-slate-700">Base Configuration (29 fixed)</span>
          <select
            value={effectiveBaseKey}
            onChange={(e) => setBaseKey(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            {presets.length > 0 && (
              <optgroup label="Canonical Presets">
                {presets.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
            )}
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
          <span className="font-medium text-slate-700">Varied Parameter</span>
          <select
            value={parameterPath}
            onChange={(e) => setParameterPath(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            {parameterOptions.map((opt) => (
              <option key={opt.path} value={opt.path}>
                [{IMPACT_LABELS[opt.impact]}] {getParameterLabel(opt.path)}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-slate-700">Steps (numeric params)</span>
          <select
            value={steps}
            onChange={(e) => setSteps(Number(e.target.value))}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            <option value={5}>5 steps</option>
            <option value={7}>7 steps</option>
            <option value={11}>11 steps</option>
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={applyAutoRepair}
            onChange={(e) => setApplyAutoRepair(e.target.checked)}
            className="rounded border-slate-300"
          />
          Auto-repair rule conflicts on stepped points (flagged per row)
        </label>
        <button
          type="button"
          disabled={running || !effectiveBaseKey}
          onClick={() => void handleRunLadder()}
          className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {running ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LineChart className="h-3.5 w-3.5" />
          )}
          {running ? "Computing Ladder..." : "Run One-Factor Ladder"}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-4 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-medium text-slate-900">
                {getParameterLabel(result.parameter_path)}
              </span>
              <ParameterImpactBadge entry={impactMap[result.parameter_path]} />
              <span>· {result.steps_count} points</span>
            </div>
            <span className="text-[11px] text-slate-500">
              {result.label} · excluded from pooled stats
            </span>
          </div>

          <LadderSvgChart points={result.points} />

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Value</th>
                  <th className="py-2 pr-3">Rule Check</th>
                  <th className="py-2 pr-3 text-right">Horizon</th>
                  <th className="py-2 pr-3 text-right">Max Align. Lag</th>
                  <th className="py-2 pr-3 text-right">Peak Flashpoint</th>
                  <th className="py-2 pr-3">Transition Regime</th>
                  <th className="py-2">Regime Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.points.map((pt) => (
                  <tr
                    key={`${pt.step_index}-${String(pt.value)}`}
                    className={!pt.valid ? "bg-amber-50/40" : "hover:bg-slate-50"}
                  >
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-900">
                      {fmtVal(pt.value)}
                    </td>
                    <td className="py-2 pr-3 text-[11px] text-slate-600">
                      {pt.valid
                        ? "pass"
                        : pt.auto_repaired
                          ? `repaired (${pt.repaired_rules.length})`
                          : "conflict"}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                      {pt.target_horizon_years}y
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                      {pt.max_alignment_lag.toFixed(3)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                      {pt.peak_flashpoint_risk.toFixed(3)}
                    </td>
                    <td className="py-2 pr-3 text-slate-700">
                      {humanize(pt.transition_regime)}
                    </td>
                    <td className="py-2 text-[11px] text-slate-600">
                      {pt.regime_tags.map((t) => t.replace(/_/g, " ")).join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export function PairedVariantsDiffPanel({
  scenarios,
  impactMap,
}: {
  scenarios: ScenarioItem[];
  impactMap: Record<string, ParameterImpactEntry>;
}) {
  const sortedScenarios = useMemo(() => {
    const controlled = scenarios.filter((s) => s.generation_method === "controlled");
    const others = scenarios.filter((s) => s.generation_method !== "controlled");
    return [...controlled, ...others];
  }, [scenarios]);

  const [scenarioAId, setScenarioAId] = useState<string>(()=>readArtifact<{a:string}>("paired")?.data.a??"");
  const [scenarioBId, setScenarioBId] = useState<string>(()=>readArtifact<{b:string}>("paired")?.data.b??"");
  const [showAllParams, setShowAllParams] = useState<boolean>(false);

  const effectiveAId =
    scenarioAId && sortedScenarios.some((s) => s.id === scenarioAId)
      ? scenarioAId
      : sortedScenarios[0]?.id ?? "";
  const effectiveBId =
    scenarioBId && sortedScenarios.some((s) => s.id === scenarioBId)
      ? scenarioBId
      : sortedScenarios[1]?.id ?? sortedScenarios[0]?.id ?? "";

  const scenarioA = sortedScenarios.find((s) => s.id === effectiveAId) ?? null;
  const scenarioB = sortedScenarios.find((s) => s.id === effectiveBId) ?? null;

  const metricRows = useMemo(() => {
    if (!scenarioA || !scenarioB) return [];
    const trajA = scenarioA.assembled_data?.trajectory;
    const trajB = scenarioB.assembled_data?.trajectory;
    const metaA = (
      scenarioA.assembled_data?.provenance as
        | { controlled?: ControlledGenerationMetadata }
        | undefined
    )?.controlled;
    const metaB = (
      scenarioB.assembled_data?.provenance as
        | { controlled?: ControlledGenerationMetadata }
        | undefined
    )?.controlled;

    return [
      {
        label: "target_horizon_years",
        a: `${scenarioA.structured_data.ai_capability_progression.horizon_years}y`,
        b: `${scenarioB.structured_data.ai_capability_progression.horizon_years}y`,
        delta: fmtDelta(
          Number(scenarioA.structured_data.ai_capability_progression.horizon_years),
          Number(scenarioB.structured_data.ai_capability_progression.horizon_years),
          "y"
        ),
      },
      {
        label: "max_alignment_lag",
        a: trajA ? trajA.max_alignment_lag.toFixed(3) : "—",
        b: trajB ? trajB.max_alignment_lag.toFixed(3) : "—",
        delta: fmtDelta(trajA?.max_alignment_lag ?? null, trajB?.max_alignment_lag ?? null),
      },
      {
        label: "peak_flashpoint_risk",
        a: trajA ? trajA.peak_flashpoint_risk.toFixed(3) : "—",
        b: trajB ? trajB.peak_flashpoint_risk.toFixed(3) : "—",
        delta: fmtDelta(
          trajA?.peak_flashpoint_risk ?? null,
          trajB?.peak_flashpoint_risk ?? null
        ),
      },
      {
        label: "transition_regime",
        a: trajA ? humanize(trajA.transition_regime) : "—",
        b: trajB ? humanize(trajB.transition_regime) : "—",
        delta: trajA?.transition_regime === trajB?.transition_regime ? "unchanged" : "shifted",
      },
      {
        label: "regime_tags",
        a: (scenarioA.assembled_data?.scenario?.regime_tags ?? []).join(", ") || "—",
        b: (scenarioB.assembled_data?.scenario?.regime_tags ?? []).join(", ") || "—",
        delta: (() => {
          const setA = new Set(scenarioA.assembled_data?.scenario?.regime_tags ?? []);
          const setB = new Set(scenarioB.assembled_data?.scenario?.regime_tags ?? []);
          const added = [...setB].filter((t) => !setA.has(t));
          const removed = [...setA].filter((t) => !setB.has(t));
          if (added.length === 0 && removed.length === 0) return "unchanged";
          return [
            ...added.map((t) => `+${t}`),
            ...removed.map((t) => `-${t}`),
          ].join(", ");
        })(),
      },
      {
        label: "validation_status",
        a: scenarioA.status,
        b: scenarioB.status,
        delta: scenarioA.status === scenarioB.status ? "unchanged" : "changed",
      },
      {
        label: "preset_version / hash",
        a: metaA?.preset_id
          ? `${metaA.preset_id}@${metaA.preset_version ?? "?"} (${metaA.preset_content_hash?.slice(0, 8) ?? "—"})`
          : "—",
        b: metaB?.preset_id
          ? `${metaB.preset_id}@${metaB.preset_version ?? "?"} (${metaB.preset_content_hash?.slice(0, 8) ?? "—"})`
          : "—",
        delta:
          metaA?.preset_content_hash &&
          metaA.preset_content_hash === metaB?.preset_content_hash
            ? "identical preset"
            : "distinct",
      },
    ];
  }, [scenarioA, scenarioB]);

  useEffect(()=>{
    if(scenarioA&&scenarioB&&scenarioA.id!==scenarioB.id){
      const value={a:scenarioA.id,b:scenarioB.id,metrics:metricRows,paramsA:scenarioA.structured_data,paramsB:scenarioB.structured_data};
      void saveArtifact("paired",value,[scenarioA.id,scenarioB.id],scenarioA.experiment_id);
    }
  },[scenarioA,scenarioB,metricRows]);
  const parameterRows = useMemo(() => {
    if (!scenarioA || !scenarioB) return [];
    const rows: Array<{
      path: string;
      a: string | number;
      b: string | number;
      delta: string;
      changed: boolean;
    }> = [];
    for (const [section, objA] of Object.entries(scenarioA.structured_data)) {
      const objB = (scenarioB.structured_data[section as keyof typeof scenarioB.structured_data] ??
        {}) as Record<string, string | number>;
      for (const [field, valA] of Object.entries(objA as Record<string, string | number>)) {
        const valB = objB[field];
        const changed = valA !== valB;
        if (!showAllParams && !changed) continue;
        rows.push({
          path: `${section}.${field}`,
          a: valA,
          b: valB,
          delta:
            typeof valA === "number" && typeof valB === "number"
              ? fmtDelta(valA, valB)
              : changed
                ? "switched"
                : "0",
          changed,
        });
      }
    }
    return rows;
  }, [scenarioA, scenarioB, showAllParams]);

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">
          Paired Variants Diff (A vs. B)
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Neutral side-by-side delta comparison between any two scenarios (for example a base run and its modified clone). Output is a{" "}
          <span className="font-medium text-slate-800">
            counterfactual / stress test under chosen inputs
          </span>{" "}
          and does not enter pooled cohort statistics.
        </p>
      </div>

      {sortedScenarios.length < 2 ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
          Generate or load at least two scenarios in the workspace to compare parameter and derived-metric deltas side by side.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Scenario A (Baseline)</span>
              <select
                value={effectiveAId}
                onChange={(e) => setScenarioAId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {sortedScenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.generation_method}] {s.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Scenario B (Variant)</span>
              <select
                value={effectiveBId}
                onChange={(e) => setScenarioBId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {sortedScenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.generation_method}] {s.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <GitCompare className="h-3.5 w-3.5 text-slate-500" />
              Derived Metric Deltas (B − A)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Metric</th>
                    <th className="py-2 pr-3">Scenario A</th>
                    <th className="py-2 pr-3">Scenario B</th>
                    <th className="py-2">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {metricRows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-700">
                        {row.label==="target_horizon_years"?getParameterLabel("horizon_years"):humanize(row.label)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">
                        {row.a}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">
                        {row.b}
                      </td>
                      <td className="py-2 font-mono text-[11px] text-slate-700">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-slate-800">
                Parameter Deltas ({parameterRows.filter((r) => r.changed).length} changed of 30)
              </h4>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={showAllParams}
                  onChange={(e) => setShowAllParams(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Show unchanged parameters
              </label>
            </div>
            {parameterRows.length === 0 ? (
              <p className="py-3 text-xs text-slate-500">
                All 30 parameters are identical between Scenario A and Scenario B.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Parameter Path</th>
                      <th className="py-2 pr-3">Impact</th>
                      <th className="py-2 pr-3">A</th>
                      <th className="py-2 pr-3">B</th>
                      <th className="py-2 text-right">Delta (B − A)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parameterRows.map((row) => (
                      <tr key={row.path} className={row.changed ? "bg-slate-50/70" : ""}>
                        <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-800">
                          {getParameterLabel(row.path)}
                        </td>
                        <td className="py-1.5 pr-3">
                          <ParameterImpactBadge entry={impactMap[row.path]} />
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-700">
                          {fmtVal(row.a)}
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-900">
                          {fmtVal(row.b)}
                        </td>
                        <td className="py-1.5 text-right font-mono text-[11px] text-slate-700">
                          {row.delta}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
