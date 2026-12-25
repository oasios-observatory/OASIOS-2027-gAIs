import { RobustnessPanel } from "./RobustnessPanel";
import {saveArtifact,readArtifact} from "../utils/artifacts";
import {getParameterLabel} from "../utils/parameterLabels";
import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  Download,
  GitBranch,
  Grid,
  Layers,
  Play,
  Save,
  ShieldAlert,
  Sliders,
  Trash2,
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

type HeatmapOutcomeMetric =
  | "alignment_maturity"
  | "deception_risk"
  | "target_horizon_years"
  | "max_alignment_lag"
  | "peak_flashpoint_risk"
  | "basin_classification";

interface DistributionStats {
  n: number;
  mean: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  ci95_low: number;
  ci95_high: number;
}

interface ReplicationEnvelope {
  replicates: number;
  seeds: number[];
  bootstrap_resamples: number;
  metrics: {
    target_mean: DistributionStats;
    max_alignment_lag: DistributionStats;
    peak_flashpoint_risk: DistributionStats;
    horizon_years: DistributionStats;
    deception_risk: DistributionStats;
    repair_rate_pct: DistributionStats;
    high_flashpoint_share_pct: DistributionStats;
    mean_pairwise_gower: DistributionStats;
    silhouette_score: DistributionStats;
  };
}

interface SweepManifest {
  manifest_id: string;
  seed: number;
  replicates: number;
  replicate_seeds: number[];
  engine_version: string;
  corpus_sha256: string;
  timestamp: string;
  method: string;
  source_mode: SweepSourceMode;
  target_metric: SweepTargetMetric;
  condition_target: SweepConditionTarget;
  sample_size: number;
  corpus_count_used: number;
  synthetic_count_used: number;
  morris_trajectories: number;
  scan_parameter: string;
  heatmap_x_param: string;
  heatmap_y_param: string;
  heatmap_resolution: number;
  heatmap_metric: HeatmapOutcomeMetric;
  git_commit: string | null;
  config_hash: string;
}

interface HeatmapCell {
  xi: number;
  yi: number;
  x_value: number;
  y_value: number;
  numeric_value: number;
  label: string;
  transition_regime: string;
  basin_id: number | null;
  basin_label: string | null;
  repair_count: number;
}

interface HeatmapTippingEdge {
  from_x: number;
  from_y: number;
  to_x: number;
  to_y: number;
  delta: number;
  regime_changed: boolean;
  from_regime: string;
  to_regime: string;
}

interface ParameterInteractionHeatmap {
  x_param: string;
  x_label: string;
  x_unit: string;
  y_param: string;
  y_label: string;
  y_unit: string;
  resolution: number;
  metric: HeatmapOutcomeMetric;
  is_categorical: boolean;
  x_values: number[];
  y_values: number[];
  min_value: number;
  max_value: number;
  repair_cell_count: number;
  unique_regimes: string[];
  basin_counts: Array<{ label: string; count: number; share_pct: number }>;
  tipping_edges: HeatmapTippingEdge[];
  ridge_summary: string;
  cells: HeatmapCell[][];
}

interface MethodNormalizedRow {
  method: string;
  available: boolean;
  reason: string | null;
  engine: "deterministic_local";
  n: number;
  mean_horizon_years: number;
  mean_alignment_lag: number;
  mean_peak_flashpoint_risk: number;
  mean_deception_risk: number;
  mean_alignment_maturity: number;
  repair_rate_pct: number;
  high_flashpoint_share_pct: number;
  mean_pairwise_gower: number;
  regime_diversity: number;
  dominant_regime: string;
  dominant_emergence_mode: string;
}

interface MethodNormalizedComparison {
  seed: number;
  sample_size_per_method: number;
  engine: "deterministic_local";
  disclosure: string;
  methods: MethodNormalizedRow[];
  pairwise_gower: Array<{
    method_a: string;
    method_b: string;
    mean_gower_distance: number;
  }>;
}

interface SavedSimulationSweepSummary {
  id: string;
  label: string;
  saved_at: string;
  manifest: {
    manifest_id: string;
    seed: number;
    replicates: number;
    engine_version: string;
    corpus_sha256: string;
    config_hash: string;
    git_commit: string | null;
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    sample_size: number;
    heatmap_metric: HeatmapOutcomeMetric;
  };
  replication_headline: {
    replicates: number;
    target_metric: SweepTargetMetric;
    target_mean: DistributionStats;
    peak_flashpoint_risk: DistributionStats;
    horizon_years: DistributionStats;
  };
  attractors_summary: {
    selected_k: number;
    silhouette_score: number;
  };
}

interface SweepAnalysisResult {
  report_summary?:import("../utils/reportAnalytics").ReportSimulationLabSummary;
  generated_at: string;
  disclosure: string;
  manifest?: SweepManifest;
  config: {
    source_mode: SweepSourceMode;
    target_metric: SweepTargetMetric;
    condition_target: SweepConditionTarget;
    seed: number;
    replicates?: number;
    sample_size: number;
    corpus_count_used: number;
    synthetic_count_used: number;
    morris_trajectories: number;
    scan_parameter: string;
  };
  replication?: ReplicationEnvelope;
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
  heatmap?: ParameterInteractionHeatmap;
  conditions: {
    target_label: SweepConditionTarget;
    in_sample_accuracy_pct: number;
    classes: string[];
    rules: ConditionRule[];
  };
  independent_models?: IndependentModelComparisonResult;
  method_comparison?: MethodNormalizedComparison | null;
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
  { key: "ai_capability_progression.recursive_self_improvement_rate", label: getParameterLabel("ai_capability_progression.recursive_self_improvement_rate") },
  { key: "alignment_and_control.alignment_maturity", label: getParameterLabel("alignment_and_control.alignment_maturity") },
  { key: "alignment_and_control.deception_risk", label: getParameterLabel("alignment_and_control.deception_risk") },
  { key: "geopolitical_competition.race_intensity", label: getParameterLabel("geopolitical_competition.race_intensity") },
  { key: "governance_regime.enforcement_capacity", label: getParameterLabel("governance_regime.enforcement_capacity") },
  { key: "ai_architecture.agentic_autonomy", label: getParameterLabel("ai_architecture.agentic_autonomy") },
  { key: "ai_architecture.interpretability_level", label: getParameterLabel("ai_architecture.interpretability_level") },
  { key: "human_ai_relationship.human_agency_preservation", label: getParameterLabel("human_ai_relationship.human_agency_preservation") },
  { key: "economic_transformation.automation_displacement", label: getParameterLabel("economic_transformation.automation_displacement") },
  { key: "technological_development.algorithmic_efficiency_gain", label: getParameterLabel("technological_development.algorithmic_efficiency_gain") },
  { key: "asi_emergence.strategic_decisiveness", label: getParameterLabel("asi_emergence.strategic_decisiveness") },
  { key: "technological_concentration.frontier_actor_count", label: getParameterLabel("technological_concentration.frontier_actor_count") },
];

const HEATMAP_METRIC_LABELS: Record<HeatmapOutcomeMetric, string> = {
  peak_flashpoint_risk: "Peak Flashpoint Risk",
  max_alignment_lag: "Max Alignment Lag",
  alignment_maturity: "Alignment Maturity",
  deception_risk: "Deception Risk",
  target_horizon_years: "Target Horizon (yrs)",
  basin_classification: "Basin Classification",
};

const BASIN_PALETTE = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#e11d48",
  "#8b5cf6",
];

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildSweepCsv(result: SweepAnalysisResult): string {
  const lines: string[] = [];
  lines.push(["section", "name", "col1", "col2", "col3", "col4", "col5", "col6"].map(csvCell).join(","));
  if (result.manifest) {
    lines.push([
      "manifest",
      result.manifest.manifest_id,
      `seed=${result.manifest.seed}`,
      `replicates=${result.manifest.replicates}`,
      `engine=${result.manifest.engine_version}`,
      `corpus_sha256=${result.manifest.corpus_sha256}`,
      `config_hash=${result.manifest.config_hash}`,
      `git_commit=${result.manifest.git_commit ?? "n/a"}`,
    ].map(csvCell).join(","));
  }
  if (result.replication) {
    for (const [k, st] of Object.entries(result.replication.metrics)) {
      lines.push([
        "replication",
        k,
        `mean=${st.mean}`,
        `median=${st.median}`,
        `iqr=${st.iqr}`,
        `ci95_low=${st.ci95_low}`,
        `ci95_high=${st.ci95_high}`,
        `n=${st.n}`,
      ].map(csvCell).join(","));
    }
  }
  for (const r of result.sensitivity.rankings) {
    lines.push([
      "morris_sensitivity",
      getParameterLabel(r.key),
      r.param_type ?? "numeric",
      r.mu_star,
      r.sigma,
      r.normalized_importance,
      "",
      "",
    ].map(csvCell).join(","));
  }
  if (result.heatmap) {
    for (const row of result.heatmap.cells) {
      for (const cell of row) {
        lines.push([
          "heatmap_2d",
          `${result.heatmap.x_label} vs ${result.heatmap.y_label}`,
          cell.x_value,
          cell.y_value,
          cell.numeric_value,
          cell.transition_regime,
          cell.basin_label ?? "",
          `repairs=${cell.repair_count}`,
        ].map(csvCell).join(","));
      }
    }
  }
  if (result.method_comparison) {
    for (const m of result.method_comparison.methods) {
      lines.push([
        "method_comparison",
        m.method,
        m.available ? "available" : "unavailable",
        `n=${m.n}`,
        `horizon=${m.mean_horizon_years}`,
        `align_lag=${m.mean_alignment_lag}`,
        `flashpoint=${m.mean_peak_flashpoint_risk}`,
        `repair_pct=${m.repair_rate_pct}`,
      ].map(csvCell).join(","));
    }
  }
  return lines.join("\n");
}

function triggerFileDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function heatCellColor(
  value: number,
  minVal: number,
  maxVal: number,
  metric: HeatmapOutcomeMetric
): string {
  const span = Math.max(0.0001, maxVal - minVal);
  const t = Math.max(0, Math.min(1, (value - minVal) / span));
  const higherIsRiskier =
    metric === "peak_flashpoint_risk" ||
    metric === "max_alignment_lag" ||
    metric === "deception_risk";
  const u = higherIsRiskier ? t : 1 - t;
  const hue = Math.round(145 - u * 135); // emerald (145) -> amber (70) -> rose-red (10)
  const sat = 72;
  const light = Math.round(92 - u * 34);
  return `hsl(${hue} ${sat}% ${light}%)`;
}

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
        <span className="font-semibold text-slate-900">{getParameterLabel(scan.key)}</span>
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
        aria-label={`${getParameterLabel(scan.key)} transition curve`}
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
  const [replicates, setReplicates] = useState(5);
  const [includeMethodComp, setIncludeMethodComp] = useState(true);
  const [scanParam, setScanParam] = useState(
    "ai_capability_progression.recursive_self_improvement_rate"
  );
  const [heatmapX, setHeatmapX] = useState("alignment_and_control.alignment_maturity");
  const [heatmapY, setHeatmapY] = useState("geopolitical_competition.race_intensity");
  const [heatmapRes, setHeatmapRes] = useState(7);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapOutcomeMetric>("peak_flashpoint_risk");
  const [heatmapLoading, setHeatmapLoading] = useState(false);
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null);
  const [savedSweeps, setSavedSweeps] = useState<SavedSimulationSweepSummary[]>([]);
  const [saveLabel, setSaveLabel] = useState("");
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SweepAnalysisResult | null>(()=>readArtifact<SweepAnalysisResult>("simulation")?.data??null);
  const [sensitivityFilter, setSensitivityFilter] = useState<"all" | "numeric" | "categorical">("all");

  async function loadSavedSweeps() {
    try {
      const res = await fetch("/api/analysis/sweeps");
      if (!res.ok) return;
      const json = (await res.json()) as { sweeps?: SavedSimulationSweepSummary[] };
      if (Array.isArray(json.sweeps)) setSavedSweeps(json.sweeps);
    } catch {
      // Ignore silent load errors when preview server restarts
    }
  }

  async function runSweep(override?: {
    source_mode?: SweepSourceMode;
    target_metric?: SweepTargetMetric;
    condition_target?: SweepConditionTarget;
    sample_size?: number;
    seed?: number;
    replicates?: number;
    scan_parameter?: string;
  }) {
    setLoading(true);
    setError(null);
    setSaveStatus(null);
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
          replicates: override?.replicates ?? replicates,
          scan_parameter: override?.scan_parameter ?? scanParam,
          heatmap_x_param: heatmapX,
          heatmap_y_param: heatmapY,
          heatmap_resolution: heatmapRes,
          heatmap_metric: heatmapMetric,
          include_method_comparison: includeMethodComp,
        }),
      });
      const json = (await res.json()) as SweepAnalysisResult & { error?: string };
      if (!res.ok) throw new Error(json.error || "Simulation sweep failed.");
      await saveArtifact("simulation",json,json.manifest??json.config,undefined,json.manifest?.seed);
      setResult(json);
      setHoveredCell(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation sweep failed.");
    } finally {
      setLoading(false);
    }
  }

  async function rescanHeatmap() {
    setHeatmapLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analysis/sweep/heatmap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seed,
          source_mode: sourceMode,
          x_param: heatmapX,
          y_param: heatmapY,
          resolution: heatmapRes,
          metric: heatmapMetric,
        }),
      });
      const json = (await res.json()) as { heatmap?: ParameterInteractionHeatmap; error?: string };
      if (!res.ok || !json.heatmap) {
        throw new Error(json.error || "2D heatmap scan failed.");
      }
      setResult((prev) => (prev ? { ...prev, heatmap: json.heatmap } : prev));
      setHoveredCell(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "2D heatmap scan failed.");
    } finally {
      setHeatmapLoading(false);
    }
  }

  async function saveCurrentSweep() {
    if (!result) return;
    setSaving(true);
    setSaveStatus(null);
    setError(null);
    try {
      const res = await fetch("/api/analysis/sweeps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          result,
          label: saveLabel.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        sweeps?: SavedSimulationSweepSummary[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Failed to save sweep summary.");
      if (Array.isArray(json.sweeps)) setSavedSweeps(json.sweeps);
      setSaveLabel("");
      setSaveStatus("Saved compact sweep summary to oasios_store.json.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save sweep summary.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSavedSweep(id: string) {
    try {
      const res = await fetch(`/api/analysis/sweeps/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { sweeps?: SavedSimulationSweepSummary[] };
      if (res.ok && Array.isArray(json.sweeps)) {
        setSavedSweeps(json.sweeps);
      }
    } catch {
      setError("Failed to delete saved sweep summary.");
    }
  }

  useEffect(() => {
    if(!result) void runSweep();
    void loadSavedSweeps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <RobustnessPanel download={triggerFileDownload} />
      {/* Controls & Methodological Framing */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sliders className="h-4 w-4 text-indigo-600" />
              Unified Parameter Sweep &amp; Robustness Runner
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Runs deterministic multi-seed sweeps over the 30-parameter OASIOS schema, cross-field repair rules, and trajectory model for replication envelopes, attractor discovery, Morris sensitivity, 2D phase-slice heatmaps, and method-normalized comparisons.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            {result && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      JSON.stringify(result, null, 2),
                      `oasios-sweep-seed${result.config.seed}-r${result.config.replicates ?? 1}.json`,
                      "application/json"
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      buildSweepCsv(result),
                      `oasios-sweep-seed${result.config.seed}-r${result.config.replicates ?? 1}.csv`,
                      "text/csv"
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              </>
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

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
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
                  {getParameterLabel(p.key)}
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
            Replicates
            <select
              value={replicates}
              onChange={(e) => setReplicates(Number(e.target.value))}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-800"
            >
              <option value={1}>1 (single)</option>
              <option value={3}>3 seeds</option>
              <option value={5}>5 seeds</option>
              <option value={10}>10 seeds</option>
              <option value={15}>15 seeds</option>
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

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-[11px] text-slate-700">
            <input
              type="checkbox"
              checked={includeMethodComp}
              onChange={(e) => setIncludeMethodComp(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Include Method-Normalized Comparison Mode (deterministic local engine)
          </label>

          {result && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={saveLabel}
                onChange={(e) => setSaveLabel(e.target.value)}
                placeholder="Optional label for saved sweep..."
                className="w-52 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] text-slate-800"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveCurrentSweep()}
                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save Summary"}
              </button>
            </div>
          )}
        </div>

        {result?.manifest && (
          <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[10.5px] text-slate-600">
            <span className="font-semibold text-slate-800">Sweep Manifest:</span>{" "}
            {result.manifest.engine_version} · seed={result.manifest.seed} · r={result.manifest.replicates} ·{" "}
            corpus_sha256={result.manifest.corpus_sha256.slice(0, 12)} ·{" "}
            config_hash={result.manifest.config_hash.slice(0, 12)}
            {result.manifest.git_commit ? ` · git=${result.manifest.git_commit}` : ""} ·{" "}
            {result.manifest.timestamp.slice(0, 19).replace("T", " ")}Z
          </div>
        )}

        <div className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {result?.disclosure ??
            "All sweep, sensitivity, attractor, transition, and decision-rule outputs characterize properties of the OASIOS parameter schema, cross-field rules, and trajectory model — not confirmed real-world frequencies."}
        </div>

        {saveStatus && (
          <div className="mt-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-800">
            {saveStatus}
          </div>
        )}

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
          {/* 1a. Multi-Seed Replication Envelope */}
          {result.replication && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  0. Multi-Seed Replication Envelope (Bootstrap 95% CIs)
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  r={result.replication.replicates} seeds · {result.replication.bootstrap_resamples} bootstrap resamples
                </span>
              </div>
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Outcome Metric</th>
                      <th className="px-3 py-2 text-right font-medium">Mean</th>
                      <th className="px-3 py-2 text-right font-medium">Median</th>
                      <th className="px-3 py-2 text-right font-medium">IQR</th>
                      <th className="px-3 py-2 text-right font-medium">95% Bootstrap CI</th>
                      <th className="px-3 py-2 text-right font-medium">Range (Min–Max)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                    {([
                      ["Target (" + TARGET_LABELS[result.config.target_metric] + ")", result.replication.metrics.target_mean],
                      ["Horizon (yrs)", result.replication.metrics.horizon_years],
                      ["Max Alignment Lag", result.replication.metrics.max_alignment_lag],
                      ["Peak Flashpoint Risk", result.replication.metrics.peak_flashpoint_risk],
                      ["Deception Risk", result.replication.metrics.deception_risk],
                      ["Repair Rate (%)", result.replication.metrics.repair_rate_pct],
                      ["High Flashpoint Share (%)", result.replication.metrics.high_flashpoint_share_pct],
                      ["Mean Pairwise Gower", result.replication.metrics.mean_pairwise_gower],
                    ] as Array<[string, DistributionStats]>).map(([label, st]) => (
                      <tr key={label} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-sans font-medium text-slate-800">{label}</td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-900">{st.mean.toFixed(3)}</td>
                        <td className="px-3 py-2 text-right text-slate-700">{st.median.toFixed(3)}</td>
                        <td className="px-3 py-2 text-right text-slate-700">{st.iqr.toFixed(3)}</td>
                        <td className="px-3 py-2 text-right text-indigo-700">
                          [{st.ci95_low.toFixed(3)}, {st.ci95_high.toFixed(3)}]
                        </td>
                        <td className="px-3 py-2 text-right text-slate-500">
                          {st.min.toFixed(3)}–{st.max.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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
                      <span className="truncate">{getParameterLabel(r.key)}</span>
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

          {/* 4b. 2D Parameter Interaction Heatmap / Phase-Slice Scanner */}
          {result.heatmap && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Grid className="h-4 w-4 text-indigo-600" />
                  4b. 2D Parameter Interaction Heatmap / Phase-Slice Scanner
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  {result.heatmap.resolution}×{result.heatmap.resolution} ·{" "}
                  {result.heatmap.repair_cell_count} repaired cells ·{" "}
                  {result.heatmap.unique_regimes.length} regimes
                </span>
              </div>

              <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-[11px] font-medium text-slate-600">
                  X Parameter
                  <select
                    value={heatmapX}
                    onChange={(e) => setHeatmapX(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                  >
                    {SCAN_PARAM_OPTIONS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {getParameterLabel(p.key)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-slate-600">
                  Y Parameter
                  <select
                    value={heatmapY}
                    onChange={(e) => setHeatmapY(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                  >
                    {SCAN_PARAM_OPTIONS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {getParameterLabel(p.key)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-slate-600">
                  Outcome Metric
                  <select
                    value={heatmapMetric}
                    onChange={(e) => setHeatmapMetric(e.target.value as HeatmapOutcomeMetric)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                  >
                    {Object.entries(HEATMAP_METRIC_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-slate-600">
                  Resolution
                  <select
                    value={heatmapRes}
                    onChange={(e) => setHeatmapRes(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-800"
                  >
                    <option value={5}>5×5</option>
                    <option value={7}>7×7</option>
                    <option value={9}>9×9</option>
                    <option value={11}>11×11</option>
                  </select>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={heatmapLoading}
                    onClick={() => void rescanHeatmap()}
                    className="w-full rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    {heatmapLoading ? "Scanning..." : "Rescan Slice"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2 overflow-x-auto">
                  <div className="inline-block min-w-[340px]">
                    <div className="flex flex-col gap-1">
                      {[...result.heatmap.cells].reverse().map((row, rRevIdx) => {
                        const yi = result.heatmap!.cells.length - 1 - rRevIdx;
                        return (
                          <div key={yi} className="flex items-center gap-1">
                            <span className="w-12 text-right font-mono text-[10px] text-slate-500">
                              {result.heatmap!.y_values[yi]}
                            </span>
                            {row.map((cell) => {
                              const basinColor =
                                BASIN_PALETTE[
                                  Math.max(0, (cell.basin_id ?? 1) - 1) % BASIN_PALETTE.length
                                ];
                              const bg = result.heatmap!.is_categorical
                                ? basinColor
                                : heatCellColor(
                                    cell.numeric_value,
                                    result.heatmap!.min_value,
                                    result.heatmap!.max_value,
                                    result.heatmap!.metric
                                  );
                              return (
                                <button
                                  key={`${cell.xi}-${cell.yi}`}
                                  type="button"
                                  onMouseEnter={() => setHoveredCell(cell)}
                                  onFocus={() => setHoveredCell(cell)}
                                  style={{ backgroundColor: bg }}
                                  className={`flex h-9 w-11 items-center justify-center rounded font-mono text-[9.5px] font-semibold transition-transform hover:scale-105 ${
                                    result.heatmap!.is_categorical
                                      ? "text-white"
                                      : "text-slate-900"
                                  } ${
                                    cell.repair_count > 0
                                      ? "ring-2 ring-rose-500 ring-offset-1"
                                      : "border border-slate-300/60"
                                  }`}
                                  title={`${result.heatmap!.x_label}=${cell.x_value}, ${result.heatmap!.y_label}=${cell.y_value}: ${cell.label} (${cell.transition_regime})`}
                                >
                                  {result.heatmap!.is_categorical
                                    ? `B${cell.basin_id ?? "?"}`
                                    : cell.numeric_value >= 10
                                      ? cell.numeric_value.toFixed(0)
                                      : cell.numeric_value.toFixed(2)}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-1 flex items-center gap-1 pl-13">
                      {result.heatmap.x_values.map((xv) => (
                        <span
                          key={xv}
                          className="w-11 text-center font-mono text-[10px] text-slate-500"
                        >
                          {xv}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 text-center text-[10.5px] font-medium text-slate-600">
                      X: {result.heatmap.x_label} ({result.heatmap.x_unit}) · Y: {result.heatmap.y_label} ({result.heatmap.y_unit}) · Rose ring = cross-field repair triggered
                    </div>
                  </div>
                </div>

                <div className="space-y-3 text-[11px]">
                  <div className="rounded border border-indigo-200 bg-indigo-50/60 p-3">
                    <div className="font-semibold text-indigo-900">Ridge / Tipping Summary</div>
                    <p className="mt-1 text-indigo-800">{result.heatmap.ridge_summary}</p>
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 p-3">
                    <div className="font-semibold text-slate-800">Selected Cell Readout</div>
                    {hoveredCell ? (
                      <div className="mt-1 space-y-0.5 font-mono text-[10.5px] text-slate-700">
                        <div>
                          {result.heatmap.x_label}={hoveredCell.x_value}, {result.heatmap.y_label}={hoveredCell.y_value}
                        </div>
                        <div>
                          {HEATMAP_METRIC_LABELS[result.heatmap.metric]}: <strong>{hoveredCell.label}</strong>
                        </div>
                        <div>regime: {hoveredCell.transition_regime.replace(/_/g, " ")}</div>
                        <div>repairs: {hoveredCell.repair_count}</div>
                      </div>
                    ) : (
                      <p className="mt-1 text-slate-500">Hover or focus any cell to inspect values and repairs.</p>
                    )}
                  </div>
                  {result.heatmap.basin_counts.length > 0 && (
                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="mb-1.5 font-semibold text-slate-800">Basin / Regime Coverage</div>
                      <div className="flex flex-wrap gap-1">
                        {result.heatmap.basin_counts.slice(0, 5).map((bc) => (
                          <span
                            key={bc.label}
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                          >
                            {bc.label}: {bc.share_pct}%
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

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
          {/* 7. Method-Normalized Comparison Mode */}
          {result.method_comparison && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  7. Method-Normalized Comparison Mode (Fixed Deterministic Engine)
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  engine={result.method_comparison.engine} · n={result.method_comparison.sample_size_per_method}/method · seed={result.method_comparison.seed}
                </span>
              </div>
              <p className="mb-3 text-[11px] text-slate-500">
                {result.method_comparison.disclosure}
              </p>
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Method</th>
                      <th className="px-3 py-2 text-right font-medium">n</th>
                      <th className="px-3 py-2 text-right font-medium">Horizon</th>
                      <th className="px-3 py-2 text-right font-medium">Align Lag</th>
                      <th className="px-3 py-2 text-right font-medium">Flashpoint</th>
                      <th className="px-3 py-2 text-right font-medium">Deception</th>
                      <th className="px-3 py-2 text-right font-medium">Repair %</th>
                      <th className="px-3 py-2 text-right font-medium">Gower Div.</th>
                      <th className="px-3 py-2 font-medium">Dominant Regime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                    {result.method_comparison.methods.map((m) => (
                      <tr key={m.method} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-sans font-semibold text-slate-900">
                          {m.method}
                        </td>
                        {m.available ? (
                          <>
                            <td className="px-3 py-2 text-right text-slate-700">{m.n}</td>
                            <td className="px-3 py-2 text-right text-slate-700">{m.mean_horizon_years.toFixed(1)}y</td>
                            <td className="px-3 py-2 text-right text-slate-700">{m.mean_alignment_lag.toFixed(3)}</td>
                            <td className="px-3 py-2 text-right text-amber-700">{m.mean_peak_flashpoint_risk.toFixed(3)}</td>
                            <td className="px-3 py-2 text-right text-slate-700">{m.mean_deception_risk.toFixed(3)}</td>
                            <td className="px-3 py-2 text-right text-rose-700">{m.repair_rate_pct}%</td>
                            <td className="px-3 py-2 text-right text-indigo-700">{m.mean_pairwise_gower.toFixed(3)}</td>
                            <td className="px-3 py-2 font-sans text-slate-700">
                              {m.dominant_regime.replace(/_/g, " ")} ({m.regime_diversity} uniq)
                            </td>
                          </>
                        ) : (
                          <td colSpan={8} className="px-3 py-2 font-sans text-slate-500">
                            {m.reason ?? "Unavailable"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.method_comparison.pairwise_gower.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10.5px] text-slate-600">
                  <span className="font-sans font-semibold text-slate-700">Pairwise Gower:</span>
                  {result.method_comparison.pairwise_gower.map((p) => (
                    <span
                      key={`${p.method_a}-${p.method_b}`}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5"
                    >
                      {p.method_a} ↔ {p.method_b}: {p.mean_gower_distance.toFixed(3)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 8. Saved Sweep Summaries (persisted in oasios_store.json) */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                8. Saved Sweep Summaries (oasios_store.json)
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                {savedSweeps.length} / 20 saved · newest auto-selected for PDF report
              </span>
            </div>
            {savedSweeps.length === 0 ? (
              <p className="text-xs text-slate-500">
                No saved sweep summaries yet. Click &ldquo;Save Summary&rdquo; above to persist a compact, size-bounded manifest &amp; replication snapshot.
              </p>
            ) : (
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Label</th>
                      <th className="px-3 py-2 font-medium">Manifest</th>
                      <th className="px-3 py-2 text-right font-medium">Target Mean (95% CI)</th>
                      <th className="px-3 py-2 text-right font-medium">Horizon</th>
                      <th className="px-3 py-2 text-right font-medium">Basins</th>
                      <th className="px-3 py-2 text-right font-medium">Saved</th>
                      <th className="px-3 py-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {savedSweeps.map((sw, idx) => (
                      <tr key={sw.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {sw.label}
                          {idx === 0 && (
                            <span className="ml-2 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-indigo-700">
                              LATEST
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10.5px] text-slate-600">
                          seed={sw.manifest.seed} · r={sw.manifest.replicates} · #{sw.manifest.config_hash.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {sw.replication_headline.target_mean.mean.toFixed(3)} [{sw.replication_headline.target_mean.ci95_low.toFixed(3)}, {sw.replication_headline.target_mean.ci95_high.toFixed(3)}]
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {sw.replication_headline.horizon_years.mean.toFixed(1)}y
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          k={sw.attractors_summary.selected_k}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[10.5px] text-slate-500">
                          {sw.saved_at.slice(0, 16).replace("T", " ")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void deleteSavedSweep(sw.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[10.5px] text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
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
    </div>
  );
}
