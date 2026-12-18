import { useEffect, useState } from "react";
import {
  Activity,
  GitBranch,
  Layers,
  Play,
  ShieldAlert,
  Sliders,
} from "lucide-react";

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
}: {
  onSelectScenario?: (scenarioId: string) => void;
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

          {/* 2. Morris Parameter Sensitivity */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Activity className="h-4 w-4 text-indigo-600" />
                2. Global Parameter Sensitivity (Morris Elementary Effects)
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-slate-600">
                target={TARGET_LABELS[result.sensitivity.target_metric]} · {result.sensitivity.trajectories} trajectories · Δ={result.sensitivity.delta_normalized}
              </span>
            </div>
            <p className="mb-3 text-[11px] text-slate-500">
              <strong>μ*</strong> measures overall influence strength; <strong>σ</strong> captures nonlinearity and interaction effects across parameter combinations.
            </p>
            <div className="space-y-2">
              {result.sensitivity.rankings.slice(0, 10).map((r) => (
                <div key={r.key} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                  <div className="col-span-4 truncate font-medium text-slate-800 sm:col-span-3">
                    {r.label}
                  </div>
                  <div className="col-span-5 sm:col-span-6">
                    <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100">
                      <div
                        className="h-full rounded bg-indigo-600"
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
          </div>

          {/* 4. Nonlinear Transitions */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                4. Nonlinear Transition &amp; Tipping-Point Scans ({TARGET_LABELS[result.transitions.target_metric]})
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
        </>
      )}
    </div>
  );
}
