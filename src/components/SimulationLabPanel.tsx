import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  GitBranch,
  Layers,
  Play,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import type { DocSectionId } from "./DocumentationTab";

type SweepSourceMode = "hybrid" | "synthetic" | "corpus";
type SweepTargetMetric =
  | "max_alignment_lag"
  | "peak_flashpoint_risk"
  | "horizon_years"
  | "deception_risk";
type SweepConditionTarget =
  | "transition_regime"
  | "emergence_mode"
  | "takeoff_speed"
  | "high_flashpoint_risk";

interface AttractorBasin {
  cluster_id: number;
  label: string;
  size: number;
  share_pct: number;
  medoid_id: string;
  medoid_title: string;
  medoid_source: "corpus" | "synthetic";
  medoid_method: string;
  dominant_emergence_mode: string;
  dominant_takeoff_speed: string;
  dominant_transition_regime: string;
  dominant_corrigibility: string;
  mean_horizon_years: number;
  mean_alignment_lag: number;
  mean_peak_flashpoint: number;
  mean_intra_distance: number;
}

interface MorrisSensitivityEntry {
  key: string;
  label: string;
  section: string;
  param_type?: "numeric" | "categorical";
  mu: number;
  mu_star: number;
  sigma: number;
  nonlinearity_ratio: number;
  normalized_importance: number;
}

interface NoiseRobustnessRow {
  jitter_level: number;
  jitter_pct: number;
  repair_trigger_rate_pct: number;
  regime_flip_rate_pct: number;
  mean_gower_drift: number;
  mean_target_abs_delta: number;
  p95_target_abs_delta: number;
}

interface DomainAblationRow {
  section: string;
  label: string;
  param_count: number;
  baseline_std: number;
  ablated_std: number;
  variance_reduction_pct: number;
  mean_abs_shift: number;
}

interface RuleThresholdSensitivityRow {
  setting: "strict (-0.10)" | "baseline" | "relaxed (+0.10)";
  alignment_threshold: number;
  deception_cap: number;
  corrigibility_cap: number;
  triggered_count: number;
  triggered_pct: number;
}

interface SignalRobustnessSummary {
  total_signals: number;
  top_source_name: string | null;
  top_source_share_pct: number;
  top_class_shift_without_top_source_pct: number;
  label_noise_flip_rate_pct: number;
  simulated_class_distribution_shift_pct: number;
}

interface IndependentModelPrediction {
  id: string;
  title: string;
  source: "corpus" | "synthetic";
  model_a_horizon_years: number;
  model_a_alignment_lag: number;
  model_a_flashpoint_risk: number;
  model_a_regime: string;
  model_b_horizon_years: number;
  model_b_capability_surge: number;
  model_b_alignment_gap: number;
  model_b_regime: string;
  model_c_escalation_risk: number;
  model_c_cooperation_index: number;
  model_c_defection_incentive: number;
  model_c_regime: string;
  divergence_score: number;
  divergence_driver: string;
}

interface IndependentModelComparisonResult {
  sample_size: number;
  disclosure: string;
  model_descriptions: Array<{
    id: string;
    name: string;
    paradigm: string;
    core_assumptions: string;
  }>;
  agreement_metrics: {
    horizon_spearman_a_vs_b: number;
    horizon_mae_years_a_vs_b: number;
    alignment_gap_spearman_a_vs_b: number;
    escalation_spearman_a_vs_c: number;
    escalation_mae_a_vs_c: number;
    risk_regime_agreement_pct: number;
    mean_divergence_score: number;
  };
  regime_distributions: {
    model_b_compute_econ: Array<{ regime: string; count: number; share_pct: number }>;
    model_c_game_theory: Array<{ regime: string; count: number; share_pct: number }>;
  };
  top_divergent_cases: IndependentModelPrediction[];
}

interface NonlinearTransitionScan {
  key: string;
  label: string;
  min: number;
  max: number;
  unit: string;
  max_abs_jump: number;
  jump_at_value: number;
  jump_from_y: number;
  jump_to_y: number;
  regime_flip_count: number;
  repair_crossing_count: number;
  regime_flips: Array<{ at_value: number; from_regime: string; to_regime: string }>;
  repair_crossings: Array<{ at_value: number; repair_count: number }>;
  points: Array<{
    x_value: number;
    y_value: number;
    transition_regime: string;
    repair_count: number;
  }>;
}

interface ConditionRule {
  rule_id: number;
  conditions: string[];
  predicted_class: string;
  support: number;
  support_pct: number;
  purity_pct: number;
  baseline_share_pct: number;
  lift: number;
}

interface SweepAnalysisResult {
  generated_at: string;
  disclosure: string;
  config: {
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    condition_target: SweepConditionTarget;
    seed: number;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    morris_trajectories: number;
    scan_parameter: string;
  };
  attractors: {
    selected_k: number;
    silhouette_score: number;
    evaluated_k_scores: Array<{ k: number; silhouette: number }>;
    mean_pairwise_gower: number;
    basins: AttractorBasin[];
  };
  sensitivity: {
    target_metric: SweepTargetMetric;
    trajectories: number;
    delta_normalized: number;
    rankings: MorrisSensitivityEntry[];
  };
  robustness: {
    noise_levels: NoiseRobustnessRow[];
    domain_ablation: DomainAblationRow[];
    rule_threshold_sensitivity?: RuleThresholdSensitivityRow[];
    signal_robustness?: SignalRobustnessSummary;
  };
  transitions: {
    target_metric: SweepTargetMetric;
    scans: NonlinearTransitionScan[];
  };
  conditions: {
    target_label: SweepConditionTarget;
    in_sample_accuracy_pct: number;
    classes: string[];
    rules: ConditionRule[];
  };
  independent_models?: IndependentModelComparisonResult;
}

const TARGET_LABELS: Record<SweepTargetMetric, string> = {
  max_alignment_lag: "Max Alignment Lag",
  peak_flashpoint_risk: "Peak Flashpoint Risk",
  horizon_years: "Target Horizon (yrs)",
  deception_risk: "Deception Risk",
};

const CONDITION_LABELS: Record<SweepConditionTarget, string> = {
  transition_regime: "Transition Regime",
  emergence_mode: "Emergence Mode",
  takeoff_speed: "Takeoff Speed",
  high_flashpoint_risk: "High Flashpoint (≥0.65)",
};

const SCAN_PARAM_OPTIONS: Array<{ key: string; label: string }> = [
  { key: "ai_capability_progression.recursive_self_improvement_rate", label: "RSI Rate" },
  { key: "alignment_and_control.alignment_maturity", label: "Alignment Maturity" },
  { key: "alignment_and_control.deception_risk", label: "Deception Risk" },
  { key: "geopolitical_competition.race_intensity", label: "Race Intensity" },
  { key: "governance_regime.enforcement_capacity", label: "Governance Enforcement" },
  { key: "ai_architecture.agentic_autonomy", label: "Agentic Autonomy" },
  { key: "ai_architecture.interpretability_level", label: "Interpretability" },
  { key: "human_ai_relationship.human_agency_preservation", label: "Human Agency" },
  { key: "economic_transformation.automation_displacement", label: "Automation Displacement" },
  { key: "technological_development.algorithmic_efficiency_gain", label: "Algorithmic Efficiency" },
  { key: "asi_emergence.strategic_decisiveness", label: "Strategic Decisiveness" },
  { key: "technological_concentration.frontier_actor_count", label: "Frontier Actor Count" },
];

function TransitionSparkChart({ scan }: { scan: NonlinearTransitionScan }) {
  const width = 320;
  const height = 104;
  const padX = 24;
  const padY = 14;
  const ys = scan.points.map((p) => p.y_value);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const ySpan = Math.max(0.01, maxY - minY);
  const xSpan = Math.max(0.001, scan.max - scan.min);

  const sx = (x: number) => padX + ((x - scan.min) / xSpan) * (width - padX * 2);
  const sy = (y: number) => height - padY - ((y - minY) / ySpan) * (height - padY * 2);
  const pathD = scan.points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${sx(p.x_value).toFixed(1)} ${sy(p.y_value).toFixed(1)}`)
    .join(" ");

  return (
    <div className="rounded border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
        <span className="font-semibold text-slate-900">{scan.label}</span>
        <span className="font-mono text-[10px] tabular-nums text-slate-600">
          max Δ={scan.max_abs_jump.toFixed(3)} @ {scan.jump_at_value} ·{" "}
          {scan.regime_flip_count} flip{scan.regime_flip_count === 1 ? "" : "s"} ·{" "}
          {scan.repair_crossing_count} repair crossing{scan.repair_crossing_count === 1 ? "" : "s"}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-24 w-full overflow-visible"
        role="img"
        aria-label={`${scan.label} transition curve`}
      >
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={padY}
          x2={padX}
          y2={height - padY}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <path d={pathD} fill="none" stroke="#4f46e5" strokeWidth="2" />
        {scan.regime_flips.map((flip, idx) => (
          <line
            key={`${flip.at_value}-${idx}`}
            x1={sx(flip.at_value)}
            y1={padY}
            x2={sx(flip.at_value)}
            y2={height - padY}
            stroke="#d97706"
            strokeWidth="1.25"
            strokeDasharray="3 2"
          />
        ))}
        {scan.points.map((p, idx) =>
          p.repair_count > 0 ? (
            <circle
              key={`rep-${idx}`}
              cx={sx(p.x_value)}
              cy={sy(p.y_value)}
              r="2.5"
              fill="#e11d48"
            />
          ) : null
        )}
        <text x={padX} y={height - 2} fontSize="9" fill="#64748b" fontFamily="monospace">
          {scan.min}
        </text>
        <text
          x={width - padX}
          y={height - 2}
          textAnchor="end"
          fontSize="9"
          fill="#64748b"
          fontFamily="monospace"
        >
          {scan.max}
        </text>
        <text x={2} y={padY + 3} fontSize="8.5" fill="#64748b" fontFamily="monospace">
          {maxY.toFixed(2)}
        </text>
        <text x={2} y={height - padY} fontSize="8.5" fill="#64748b" fontFamily="monospace">
          {minY.toFixed(2)}
        </text>
      </svg>
      {scan.regime_flips.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10px] text-amber-800">
          {scan.regime_flips.slice(0, 3).map((f, i) => (
            <span key={i} className="rounded bg-amber-100/80 px-1.5 py-0.5">
              @{f.at_value}: {f.from_regime.replace(/_/g, " ")} → {f.to_regime.replace(/_/g, " ")}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function SimulationLabPanel({
  onSelectScenario,
  onOpenDocs,
}: {
  onSelectScenario?: (scenarioId: string) => void;
  onOpenDocs?: (section: DocSectionId, anchor?: string) => void;
}) {
  const [sourceMode, setSourceMode] = useState<SweepSourceMode>("hybrid");
  const [targetMetric, setTargetMetric] = useState<SweepTargetMetric>("max_alignment_lag");
  const [conditionTarget, setConditionTarget] =
    useState<SweepConditionTarget>("transition_regime");
  const [sampleSize, setSampleSize] = useState(80);
  const [seed, setSeed] = useState(2026);
  const [scanParam, setScanParam] = useState(
    "ai_capability_progression.recursive_self_improvement_rate"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SweepAnalysisResult | null>(null);
  const [sensitivityFilter, setSensitivityFilter] = useState<"all" | "numeric" | "categorical">("all");

  async function runSweep(override?: {
    source_mode?: SweepSourceMode;
    target_metric?: SweepTargetMetric;
    condition_target?: SweepConditionTarget;
    sample_size?: number;
    seed?: number;
    scan_parameter?: string;
  }) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analysis/sweep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_mode: override?.source_mode ?? sourceMode,
          target_metric: override?.target_metric ?? targetMetric,
          condition_target: override?.condition_target ?? conditionTarget,
          sample_size: override?.sample_size ?? sampleSize,
          morris_trajectories: 12,
          seed: override?.seed ?? seed,
          scan_parameter: override?.scan_parameter ?? scanParam,
        }),
      });
      const json = (await res.json()) as SweepAnalysisResult & { error?: string };
      if (!res.ok) throw new Error(json.error || "Simulation sweep failed.");
      setResult(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation sweep failed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runSweep();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      {/* Controls & Methodological Framing */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sliders className="h-4 w-4 text-indigo-600" />
              Unified Parameter Sweep &amp; Robustness Runner
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Runs a single deterministic sweep over the 30-parameter OASIOS schema, cross-field repair rules, and trajectory model to power attractor discovery, Morris sensitivity, robustness testing, tipping-point scans, and condition rules.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenDocs && (
              <button
                type="button"
                onClick={() => onOpenDocs("simulation-lab")}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
                Guide
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void runSweep()}
              className="inline-flex items-center gap-1.5 rounded bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {loading ? "Running Sweep..." : "Run Sweep"}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="text-[11px] font-medium text-slate-600">
            Ensemble Source
            <select
              value={sourceMode}
              onChange={(e) => setSourceMode(e.target.value as SweepSourceMode)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
            >
              <option value="hybrid">Corpus + Synthetic</option>
              <option value="synthetic">Synthetic Only</option>
              <option value="corpus">Live Corpus Only</option>
            </select>
          </label>
          <label className="text-[11px] font-medium text-slate-600">
            Sensitivity Target
            <select
              value={targetMetric}
              onChange={(e) => setTargetMetric(e.target.value as SweepTargetMetric)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
            >
              {Object.entries(TARGET_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-medium text-slate-600">
            Condition Target
            <select
              value={conditionTarget}
              onChange={(e) => setConditionTarget(e.target.value as SweepConditionTarget)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
            >
              {Object.entries(CONDITION_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-medium text-slate-600">
            Focus Scan Driver
            <select
              value={scanParam}
              onChange={(e) => setScanParam(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
            >
              {SCAN_PARAM_OPTIONS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-medium text-slate-600">
            Sample Size
            <select
              value={sampleSize}
              onChange={(e) => setSampleSize(Number(e.target.value))}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-800"
            >
              <option value={40}>40</option>
              <option value={80}>80</option>
              <option value={140}>140</option>
            </select>
          </label>
          <label className="text-[11px] font-medium text-slate-600">
            Seed
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 2026)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-800"
            />
          </label>
        </div>

        <div className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {result?.disclosure ??
            "All sweep, sensitivity, attractor, transition, and decision-rule outputs characterize properties of the OASIOS parameter schema, cross-field rules, and trajectory model — not confirmed real-world frequencies."}
        </div>

        {error && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </div>

      {!result && loading && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-xs text-slate-500">
          Running deterministic parameter sweep...
        </div>
      )}

      {result && (
        <>
          {/* 1. Scenario Attractors */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Layers className="h-4 w-4 text-indigo-600" />
                1. Scenario Attractors (30D Gower k-medoids Basins)
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={() => onOpenDocs("simulation-lab", "sim-attractors")}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    Docs
                  </button>
                )}
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-slate-600">
                k={result.attractors.selected_k} · silhouette={result.attractors.silhouette_score.toFixed(3)} · mean Gower={result.attractors.mean_pairwise_gower.toFixed(3)} · n={result.config.sample_size} ({result.config.corpus_count_used} corpus, {result.config.synthetic_count_used} synth)
              </span>
            </div>
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Basin</th>
                    <th className="px-3 py-2 font-medium text-right">Share</th>
                    <th className="px-3 py-2 font-medium">Dominant Regime &amp; Posture</th>
                    <th className="px-3 py-2 font-medium text-right">Horizon</th>
                    <th className="px-3 py-2 font-medium text-right">Align Lag</th>
                    <th className="px-3 py-2 font-medium text-right">Flashpoint</th>
                    <th className="px-3 py-2 font-medium">Medoid Exemplar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {result.attractors.basins.map((b) => (
                    <tr key={b.cluster_id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900">{b.label}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {b.share_pct}% (n={b.size})
                      </td>
                      <td className="px-3 py-2 font-mono text-[10.5px] text-slate-600">
                        {b.dominant_emergence_mode.replace(/_/g, " ")} ·{" "}
                        {b.dominant_takeoff_speed.replace(/_/g, " ")} ·{" "}
                        {b.dominant_corrigibility.replace(/_/g, " ")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {b.mean_horizon_years.toFixed(1)}y
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {b.mean_alignment_lag.toFixed(3)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {b.mean_peak_flashpoint.toFixed(3)}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {b.medoid_source === "corpus" && onSelectScenario ? (
                          <button
                            type="button"
                            onClick={() => onSelectScenario(b.medoid_id)}
                            className="text-left font-medium text-indigo-700 hover:underline"
                          >
                            {b.medoid_title}
                          </button>
                        ) : (
                          <span>{b.medoid_title}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. Morris Parameter Sensitivity (Full 30D: 16 Numeric + 14 Categorical) */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Activity className="h-4 w-4 text-indigo-600" />
                2. Global Parameter Sensitivity (30D Morris Elementary Effects)
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={() => onOpenDocs("simulation-lab", "sim-sensitivity")}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    Docs
                  </button>
                )}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 text-[10.5px] font-medium">
                  {(["all", "numeric", "categorical"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSensitivityFilter(f)}
                      className={`rounded px-2 py-0.5 capitalize ${
                        sensitivityFilter === f
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {f === "all" ? `All (${result.sensitivity.rankings.length})` : f}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  target={TARGET_LABELS[result.sensitivity.target_metric]} · {result.sensitivity.trajectories} traj
                </span>
              </div>
            </div>
            <p className="mb-3 text-[11px] text-slate-500">
              <strong>μ*</strong> measures overall influence strength across all 16 numeric parameters (step Δ={result.sensitivity.delta_normalized}) and 14 categorical enums (single-category flips); <strong>σ</strong> captures nonlinearity and interaction effects.
            </p>
            <div className="space-y-2">
              {result.sensitivity.rankings
                .filter((r) => sensitivityFilter === "all" || (r.param_type ?? "numeric") === sensitivityFilter)
                .slice(0, 12)
                .map((r) => (
                  <div key={r.key} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                    <div className="col-span-5 flex items-center gap-1.5 truncate font-medium text-slate-800 sm:col-span-3">
                      <span
                        className={`shrink-0 rounded border px-1 py-0.2 font-mono text-[9px] uppercase ${
                          r.param_type === "categorical"
                            ? "border-violet-200 bg-violet-50 text-violet-700"
                            : "border-slate-200 bg-slate-50 text-slate-600"
                        }`}
                      >
                        {r.param_type === "categorical" ? "cat" : "num"}
                      </span>
                      <span className="truncate">{r.label}</span>
                    </div>
                    <div className="col-span-4 sm:col-span-6">
                      <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100">
                        <div
                          className={`h-full rounded ${
                            r.param_type === "categorical" ? "bg-violet-600" : "bg-indigo-600"
                          }`}
                          style={{ width: `${Math.min(100, r.normalized_importance)}%` }}
                        />
                      </div>
                    </div>
                    <div className="col-span-3 text-right font-mono text-[10.5px] tabular-nums text-slate-600">
                      μ*={r.mu_star.toFixed(3)} · σ={r.sigma.toFixed(3)}
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* 3. Robustness & Domain Ablation */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                3a. Perturbation Robustness (Numeric Jitter)
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={() => onOpenDocs("simulation-lab", "sim-robustness")}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    Docs
                  </button>
                )}
              </h3>
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Jitter</th>
                      <th className="px-3 py-2 text-right font-medium">Repair Rate</th>
                      <th className="px-3 py-2 text-right font-medium">Regime Flips</th>
                      <th className="px-3 py-2 text-right font-medium">Gower Drift</th>
                      <th className="px-3 py-2 text-right font-medium">Mean |Δy| (p95)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                    {result.robustness.noise_levels.map((row) => (
                      <tr key={row.jitter_level}>
                        <td className="px-3 py-2 font-semibold text-slate-800">±{row.jitter_pct}%</td>
                        <td className="px-3 py-2 text-right text-amber-700">
                          {row.repair_trigger_rate_pct}%
                        </td>
                        <td className="px-3 py-2 text-right text-rose-700">
                          {row.regime_flip_rate_pct}%
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700">
                          {row.mean_gower_drift.toFixed(3)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700">
                          {row.mean_target_abs_delta.toFixed(3)} ({row.p95_target_abs_delta.toFixed(3)})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                3b. Domain Ablation (Variance Reduction When Midpoint-Locked)
              </h3>
              <div className="space-y-2">
                {result.robustness.domain_ablation.slice(0, 7).map((d) => {
                  const pct = Math.max(0, Math.min(100, d.variance_reduction_pct));
                  return (
                    <div key={d.section} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                      <div className="col-span-4 truncate font-medium text-slate-800">
                        {d.label}
                      </div>
                      <div className="col-span-5">
                        <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100">
                          <div
                            className="h-full rounded bg-emerald-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <div className="col-span-3 text-right font-mono text-[10.5px] tabular-nums text-slate-600">
                        {d.variance_reduction_pct >= 0 ? "+" : ""}
                        {d.variance_reduction_pct}% var
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {result.robustness.rule_threshold_sensitivity && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  3c. Rule-Threshold Sensitivity (Alignment / Deception Caps)
                </h3>
                <div className="overflow-x-auto rounded border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-medium">Threshold Setting</th>
                        <th className="px-3 py-2 text-right font-medium">Align ≥</th>
                        <th className="px-3 py-2 text-right font-medium">Decep Cap</th>
                        <th className="px-3 py-2 text-right font-medium">Corr Cap</th>
                        <th className="px-3 py-2 text-right font-medium">Triggered</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                      {result.robustness.rule_threshold_sensitivity.map((r) => (
                        <tr key={r.setting}>
                          <td className="px-3 py-2 font-sans font-medium text-slate-800">
                            {r.setting}
                          </td>
                          <td className="px-3 py-2 text-right">{r.alignment_threshold.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right">{r.deception_cap.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right">{r.corrigibility_cap.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-amber-700">
                            {r.triggered_count} ({r.triggered_pct}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.robustness.signal_robustness && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  3d. Signal-Corpus Robustness (Source Drop &amp; Classifier Noise)
                </h3>
                {result.robustness.signal_robustness.total_signals === 0 ? (
                  <p className="text-xs text-slate-500">
                    No corpus signals loaded for source-drop or label-noise testing.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-[11px]">
                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="text-slate-500">Top Signal Source</div>
                      <div className="mt-1 font-mono font-semibold text-slate-900">
                        {result.robustness.signal_robustness.top_source_name} (
                        {result.robustness.signal_robustness.top_source_share_pct}%)
                      </div>
                      <div className="mt-0.5 text-slate-500">
                        n={result.robustness.signal_robustness.total_signals} signals
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="text-slate-500">Leave-Top-Source-Out Shift</div>
                      <div className="mt-1 font-mono font-semibold text-indigo-700">
                        {result.robustness.signal_robustness.top_class_shift_without_top_source_pct}% TVD
                      </div>
                      <div className="mt-0.5 text-slate-500">
                        class distribution drift
                      </div>
                    </div>
                    <div className="col-span-2 rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="text-slate-500">
                        Simulated {result.robustness.signal_robustness.label_noise_flip_rate_pct}% Classifier Label-Noise Shift
                      </div>
                      <div className="mt-1 font-mono font-semibold text-amber-700">
                        {result.robustness.signal_robustness.simulated_class_distribution_shift_pct}% total variation distance
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. Nonlinear Transitions */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                4. Nonlinear Transition &amp; Tipping-Point Scans ({TARGET_LABELS[result.transitions.target_metric]})
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={() => onOpenDocs("simulation-lab", "sim-transitions")}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    Docs
                  </button>
                )}
              </h3>
              <span className="text-[11px] text-slate-500">
                Dashed amber = regime flip · Red dot = cross-field rule repair triggered
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {result.transitions.scans.map((scan) => (
                <TransitionSparkChart key={scan.key} scan={scan} />
              ))}
            </div>
          </div>

          {/* 5. Condition Rules */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <GitBranch className="h-4 w-4 text-indigo-600" />
                5. Interpretable Condition Rules ({CONDITION_LABELS[result.conditions.target_label]})
                {onOpenDocs && (
                  <button
                    type="button"
                    onClick={() => onOpenDocs("simulation-lab", "sim-conditions")}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    Docs
                  </button>
                )}
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-slate-600">
                in-sample tree fit={result.conditions.in_sample_accuracy_pct}% · {result.conditions.rules.length} leaf rules
              </span>
            </div>
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">IF Conditions</th>
                    <th className="px-3 py-2 font-medium">THEN Predicted Outcome</th>
                    <th className="px-3 py-2 text-right font-medium">Support</th>
                    <th className="px-3 py-2 text-right font-medium">Purity</th>
                    <th className="px-3 py-2 text-right font-medium">Lift vs Base</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {result.conditions.rules.map((r) => (
                    <tr key={r.rule_id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono text-[10.5px] text-slate-700">
                        {r.conditions.join(" AND ")}
                      </td>
                      <td className="px-3 py-2 font-semibold text-indigo-800">
                        {r.predicted_class.replace(/_/g, " ")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {r.support} ({r.support_pct}%)
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        {r.purity_pct}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {r.lift.toFixed(2)}× ({r.baseline_share_pct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. Independent Baseline Model Comparison */}
          {result.independent_models && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  6. Independent Modelling Assumptions Comparison (Models A / B / C)
                  {onOpenDocs && (
                    <button
                      type="button"
                      onClick={() => onOpenDocs("simulation-lab", "sim-independent")}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <BookOpen className="h-2.5 w-2.5" />
                      Docs
                    </button>
                  )}
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  n={result.independent_models.sample_size} · risk agreement=
                  {result.independent_models.agreement_metrics.risk_regime_agreement_pct}% · mean divergence=
                  {result.independent_models.agreement_metrics.mean_divergence_score.toFixed(3)}
                </span>
              </div>
              <p className="mb-3 text-[11px] text-slate-500">
                {result.independent_models.disclosure}
              </p>

              <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                {result.independent_models.model_descriptions.map((m) => (
                  <div key={m.id} className="rounded border border-slate-200 bg-slate-50 p-3 text-[11px]">
                    <div className="font-semibold text-slate-900">{m.name}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-indigo-700">{m.paradigm}</div>
                    <div className="mt-1 text-slate-600">{m.core_assumptions}</div>
                  </div>
                ))}
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                <div className="rounded border border-slate-200 p-3">
                  <div className="font-sans text-[10.5px] text-slate-500">Horizon ρ (A vs B)</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.independent_models.agreement_metrics.horizon_spearman_a_vs_b.toFixed(3)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    MAE {result.independent_models.agreement_metrics.horizon_mae_years_a_vs_b} yrs
                  </div>
                </div>
                <div className="rounded border border-slate-200 p-3">
                  <div className="font-sans text-[10.5px] text-slate-500">Alignment Gap ρ (A vs B)</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.independent_models.agreement_metrics.alignment_gap_spearman_a_vs_b.toFixed(3)}
                  </div>
                  <div className="text-[10px] text-slate-500">rank agreement</div>
                </div>
                <div className="rounded border border-slate-200 p-3">
                  <div className="font-sans text-[10.5px] text-slate-500">Escalation ρ (A vs C)</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.independent_models.agreement_metrics.escalation_spearman_a_vs_c.toFixed(3)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    MAE {result.independent_models.agreement_metrics.escalation_mae_a_vs_c.toFixed(3)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 p-3">
                  <div className="font-sans text-[10.5px] text-slate-500">Risk Bucket Agreement</div>
                  <div className="mt-1 text-sm font-semibold text-emerald-700">
                    {result.independent_models.agreement_metrics.risk_regime_agreement_pct}%
                  </div>
                  <div className="text-[10px] text-slate-500">A vs C (low/mid/high)</div>
                </div>
              </div>

              <div className="mb-3 flex flex-wrap gap-4 text-[10.5px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-700">Model B Regimes:</span>
                  {result.independent_models.regime_distributions.model_b_compute_econ.map((r) => (
                    <span
                      key={r.regime}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-slate-700"
                    >
                      {r.regime.replace(/_/g, " ")} {r.share_pct}%
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-700">Model C Regimes:</span>
                  {result.independent_models.regime_distributions.model_c_game_theory.map((r) => (
                    <span
                      key={r.regime}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-slate-700"
                    >
                      {r.regime.replace(/_/g, " ")} {r.share_pct}%
                    </span>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Top Divergent Scenario</th>
                      <th className="px-3 py-2 text-right font-medium">Horizon A / B</th>
                      <th className="px-3 py-2 text-right font-medium">Gap A / B</th>
                      <th className="px-3 py-2 text-right font-medium">Risk A / C</th>
                      <th className="px-3 py-2 text-right font-medium">Divergence</th>
                      <th className="px-3 py-2 font-medium">Primary Driver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {result.independent_models.top_divergent_cases.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {row.source === "corpus" && onSelectScenario ? (
                            <button
                              type="button"
                              onClick={() => onSelectScenario(row.id)}
                              className="text-left text-indigo-700 hover:underline"
                            >
                              {row.title}
                            </button>
                          ) : (
                            row.title
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {row.model_a_horizon_years}y / {row.model_b_horizon_years}y
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {row.model_a_alignment_lag.toFixed(2)} / {row.model_b_alignment_gap.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {row.model_a_flashpoint_risk.toFixed(2)} / {row.model_c_escalation_risk.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-rose-700">
                          {row.divergence_score.toFixed(3)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{row.divergence_driver}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
