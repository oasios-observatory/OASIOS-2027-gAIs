import type {
  CustomPhaseSpaceConfig,
  NumericScenarioParameterKey,
  PhaseSpacePoint,
  ScenarioParameterKey,
} from "../types";

export type SignalInfluenceType = "direct" | "direct_indirect" | "indirect";

export interface ScenarioParameterMeta {
  key: ScenarioParameterKey;
  section: string;
  sectionLabel: string;
  label: string;
  shortLabel: string;
  kind: "numeric" | "categorical";
  domain?: [number, number];
  unit?: string;
  categories?: readonly string[];
  signalInfluence: SignalInfluenceType;
}

export const SCENARIO_PARAMETER_CATALOG: readonly ScenarioParameterMeta[] = [
  // 1. ai_capability_progression
  {
    key: "pace",
    section: "ai_capability_progression",
    sectionLabel: "AI Capability Progression",
    label: "Capability Pace",
    shortLabel: "Pace",
    kind: "categorical",
    categories: ["gradual", "steady", "rapid", "discontinuous"],
    signalInfluence: "direct_indirect",
  },
  {
    key: "recursive_self_improvement_rate",
    section: "ai_capability_progression",
    sectionLabel: "AI Capability Progression",
    label: "Recursive Self-Improvement Rate",
    shortLabel: "RSI Rate",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "horizon_years",
    section: "ai_capability_progression",
    sectionLabel: "AI Capability Progression",
    label: "Target Horizon (Years)",
    shortLabel: "Horizon (y)",
    kind: "numeric",
    domain: [1, 50],
    unit: "yrs",
    signalInfluence: "direct",
  },
  // 2. technological_development
  {
    key: "compute_scaling",
    section: "technological_development",
    sectionLabel: "Technological Development",
    label: "Compute Scaling Regime",
    shortLabel: "Compute Scaling",
    kind: "categorical",
    categories: ["plateauing", "linear", "exponential", "paradigm_shift"],
    signalInfluence: "direct_indirect",
  },
  {
    key: "algorithmic_efficiency_gain",
    section: "technological_development",
    sectionLabel: "Technological Development",
    label: "Algorithmic Efficiency Gain",
    shortLabel: "Algo. Efficiency",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "hardware_bottleneck",
    section: "technological_development",
    sectionLabel: "Technological Development",
    label: "Hardware Bottleneck",
    shortLabel: "Hardware Bottleneck",
    kind: "categorical",
    categories: ["none", "energy", "semiconductor_supply", "memory_bandwidth"],
    signalInfluence: "direct",
  },
  // 3. ai_architecture
  {
    key: "paradigm",
    section: "ai_architecture",
    sectionLabel: "AI Architecture",
    label: "Architecture Paradigm",
    shortLabel: "Paradigm",
    kind: "categorical",
    categories: [
      "scaled_transformers",
      "neuro_symbolic",
      "world_model_agents",
      "hybrid_collective",
      "novel_non_transformer",
    ],
    signalInfluence: "direct",
  },
  {
    key: "agentic_autonomy",
    section: "ai_architecture",
    sectionLabel: "AI Architecture",
    label: "Agentic Autonomy",
    shortLabel: "Autonomy",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "interpretability_level",
    section: "ai_architecture",
    sectionLabel: "AI Architecture",
    label: "Interpretability Level",
    shortLabel: "Interpretability",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  // 4. economic_transformation
  {
    key: "automation_displacement",
    section: "economic_transformation",
    sectionLabel: "Economic Transformation",
    label: "Automation Displacement",
    shortLabel: "Displacement",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "productivity_multiplier",
    section: "economic_transformation",
    sectionLabel: "Economic Transformation",
    label: "Productivity Multiplier",
    shortLabel: "Productivity (x)",
    kind: "numeric",
    domain: [1, 20],
    unit: "x",
    signalInfluence: "direct",
  },
  {
    key: "distribution_model",
    section: "economic_transformation",
    sectionLabel: "Economic Transformation",
    label: "Economic Distribution Model",
    shortLabel: "Distribution Model",
    kind: "categorical",
    categories: [
      "market_concentrated",
      "universal_basic_income",
      "public_compute_dividends",
      "post_scarcity_commons",
    ],
    signalInfluence: "direct_indirect",
  },
  // 5. governance_regime
  {
    key: "regulatory_model",
    section: "governance_regime",
    sectionLabel: "Governance Regime",
    label: "Regulatory Model",
    shortLabel: "Regulatory Model",
    kind: "categorical",
    categories: [
      "laissez_faire",
      "industry_self_regulation",
      "national_licensing",
      "international_treaty",
      "compute_cap_regime",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "enforcement_capacity",
    section: "governance_regime",
    sectionLabel: "Governance Regime",
    label: "Governance Enforcement Capacity",
    shortLabel: "Enforcement",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "international_coordination",
    section: "governance_regime",
    sectionLabel: "Governance Regime",
    label: "International Coordination",
    shortLabel: "Coordination",
    kind: "categorical",
    categories: [
      "fragmented",
      "bilateral",
      "multilateral_partial",
      "global_consensus",
    ],
    signalInfluence: "direct_indirect",
  },
  // 6. alignment_and_control
  {
    key: "alignment_maturity",
    section: "alignment_and_control",
    sectionLabel: "Alignment & Control",
    label: "Alignment Maturity",
    shortLabel: "Alignment",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "corrigibility",
    section: "alignment_and_control",
    sectionLabel: "Alignment & Control",
    label: "Corrigibility Regime",
    shortLabel: "Corrigibility",
    kind: "categorical",
    categories: [
      "verified_corrigible",
      "conditionally_stable",
      "fragile",
      "unaligned",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "deception_risk",
    section: "alignment_and_control",
    sectionLabel: "Alignment & Control",
    label: "Deception Risk",
    shortLabel: "Deception Risk",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  // 7. geopolitical_competition
  {
    key: "race_intensity",
    section: "geopolitical_competition",
    sectionLabel: "Geopolitical Competition",
    label: "Geopolitical Race Intensity",
    shortLabel: "Race Intensity",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "polarity",
    section: "geopolitical_competition",
    sectionLabel: "Geopolitical Competition",
    label: "Geopolitical Polarity",
    shortLabel: "Polarity",
    kind: "categorical",
    categories: ["unipolar", "bipolar", "multipolar", "non_state_dominated"],
    signalInfluence: "direct_indirect",
  },
  {
    key: "espionage_and_proliferation",
    section: "geopolitical_competition",
    sectionLabel: "Geopolitical Competition",
    label: "Espionage & Proliferation",
    shortLabel: "Proliferation",
    kind: "categorical",
    categories: [
      "contained",
      "moderate_leakage",
      "open_weights_diffusion",
      "uncontrolled",
    ],
    signalInfluence: "direct_indirect",
  },
  // 8. human_ai_relationship
  {
    key: "integration_mode",
    section: "human_ai_relationship",
    sectionLabel: "Human–AI Relationship",
    label: "Human–AI Integration Mode",
    shortLabel: "Integration Mode",
    kind: "categorical",
    categories: [
      "tool_assistance",
      "cognitive_augmentation",
      "delegated_governance",
      "marginalization",
      "symbiotic_coevolution",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "human_agency_preservation",
    section: "human_ai_relationship",
    sectionLabel: "Human–AI Relationship",
    label: "Human Agency Preservation",
    shortLabel: "Human Agency",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "societal_trust",
    section: "human_ai_relationship",
    sectionLabel: "Human–AI Relationship",
    label: "Societal Trust",
    shortLabel: "Societal Trust",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  // 9. technological_concentration
  {
    key: "market_structure",
    section: "technological_concentration",
    sectionLabel: "Technological Concentration",
    label: "Market Structure",
    shortLabel: "Market Structure",
    kind: "categorical",
    categories: [
      "monopoly",
      "oligopoly",
      "competitive_ecosystem",
      "decentralized_mesh",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "open_source_viability",
    section: "technological_concentration",
    sectionLabel: "Technological Concentration",
    label: "Open-Source Viability",
    shortLabel: "Open-Source",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
  {
    key: "frontier_actor_count",
    section: "technological_concentration",
    sectionLabel: "Technological Concentration",
    label: "Frontier Actor Count",
    shortLabel: "Frontier Actors",
    kind: "numeric",
    domain: [1, 100],
    unit: "actors",
    signalInfluence: "indirect",
  },
  // 10. asi_emergence
  {
    key: "emergence_mode",
    section: "asi_emergence",
    sectionLabel: "ASI Emergence",
    label: "Emergence Mode",
    shortLabel: "Emergence Mode",
    kind: "categorical",
    categories: [
      "single_system_breakout",
      "distributed_collective_intelligence",
      "institutional_cyborg_network",
      "constrained_oracle_architecture",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "takeoff_speed",
    section: "asi_emergence",
    sectionLabel: "ASI Emergence",
    label: "Takeoff Speed",
    shortLabel: "Takeoff Speed",
    kind: "categorical",
    categories: [
      "soft_multi_decade",
      "moderate_years",
      "hard_months",
      "acute_days",
    ],
    signalInfluence: "direct_indirect",
  },
  {
    key: "strategic_decisiveness",
    section: "asi_emergence",
    sectionLabel: "ASI Emergence",
    label: "Strategic Decisiveness",
    shortLabel: "Decisiveness",
    kind: "numeric",
    domain: [0, 1],
    unit: "[0–1]",
    signalInfluence: "direct",
  },
];

export const PARAMETER_META_BY_KEY: Record<
  ScenarioParameterKey,
  ScenarioParameterMeta
> = Object.fromEntries(
  SCENARIO_PARAMETER_CATALOG.map((meta) => [meta.key, meta])
) as Record<ScenarioParameterKey, ScenarioParameterMeta>;

export const NUMERIC_SCENARIO_PARAMETERS = SCENARIO_PARAMETER_CATALOG.filter(
  (p): p is ScenarioParameterMeta & { key: NumericScenarioParameterKey } =>
    p.kind === "numeric"
);

export const DEFAULT_CUSTOM_PHASE_SPACE_CONFIG: CustomPhaseSpaceConfig = {
  xKey: "emergence_mode",
  yKey: "polarity",
  sizeKey: "strategic_decisiveness",
  includeInReport: false,
};

export const CUSTOM_PHASE_SPACE_STORAGE_KEY = "oasios_custom_phase_space_v1";

export function loadStoredCustomPhaseSpaceConfig(): CustomPhaseSpaceConfig {
  if (typeof window === "undefined") return DEFAULT_CUSTOM_PHASE_SPACE_CONFIG;
  try {
    const raw = window.localStorage.getItem(CUSTOM_PHASE_SPACE_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_PHASE_SPACE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<CustomPhaseSpaceConfig>;
    const xKey =
      parsed.xKey && parsed.xKey in PARAMETER_META_BY_KEY
        ? parsed.xKey
        : DEFAULT_CUSTOM_PHASE_SPACE_CONFIG.xKey;
    const yKey =
      parsed.yKey && parsed.yKey in PARAMETER_META_BY_KEY
        ? parsed.yKey
        : DEFAULT_CUSTOM_PHASE_SPACE_CONFIG.yKey;
    const sizeKey =
      parsed.sizeKey === "none" ||
      (parsed.sizeKey &&
        PARAMETER_META_BY_KEY[parsed.sizeKey]?.kind === "numeric")
        ? parsed.sizeKey
        : DEFAULT_CUSTOM_PHASE_SPACE_CONFIG.sizeKey;
    return {
      xKey,
      yKey,
      sizeKey,
      includeInReport: Boolean(parsed.includeInReport),
    };
  } catch {
    return DEFAULT_CUSTOM_PHASE_SPACE_CONFIG;
  }
}

export function getParameterMeta(
  key: ScenarioParameterKey
): ScenarioParameterMeta {
  return PARAMETER_META_BY_KEY[key] ?? PARAMETER_META_BY_KEY.alignment_maturity;
}

export function formatCategoryLabel(raw: string): string {
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function formatShortCategoryLabel(raw: string): string {
  const compact: Record<string, string> = {
    single_system_breakout: "Single Breakout",
    distributed_collective_intelligence: "Distributed Coll.",
    institutional_cyborg_network: "Inst. Cyborg Net",
    constrained_oracle_architecture: "Constrained Oracle",
    non_state_dominated: "Non-State Dom.",
    soft_multi_decade: "Soft (Decades)",
    moderate_years: "Moderate (Years)",
    hard_months: "Hard (Months)",
    acute_days: "Acute (Days)",
    scaled_transformers: "Scaled Transf.",
    world_model_agents: "World Models",
    hybrid_collective: "Hybrid Collective",
    novel_non_transformer: "Novel Non-Transf.",
    semiconductor_supply: "Semicond. Supply",
    memory_bandwidth: "Memory BW",
    market_concentrated: "Market Conc.",
    universal_basic_income: "UBI",
    public_compute_dividends: "Public Compute Div.",
    post_scarcity_commons: "Post-Scarcity",
    industry_self_regulation: "Self-Regulation",
    national_licensing: "Natl. Licensing",
    international_treaty: "Intl. Treaty",
    compute_cap_regime: "Compute Cap",
    multilateral_partial: "Multilat. Partial",
    global_consensus: "Global Consensus",
    verified_corrigible: "Verified Corrig.",
    conditionally_stable: "Cond. Stable",
    open_weights_diffusion: "Open-Weights Diff.",
    cognitive_augmentation: "Cognitive Aug.",
    delegated_governance: "Delegated Gov.",
    symbiotic_coevolution: "Symbiotic Coev.",
    competitive_ecosystem: "Competitive Ecosys.",
    decentralized_mesh: "Decentralized Mesh",
  };
  return compact[raw] ?? formatCategoryLabel(raw);
}

export function formatSignalInfluenceTag(inf: SignalInfluenceType): string {
  if (inf === "direct") return "Signal-Direct";
  if (inf === "direct_indirect") return "Signal-Direct+Indirect";
  return "Indirect";
}

export function formatNumericValue(
  key: NumericScenarioParameterKey,
  value: number
): string {
  if (key === "horizon_years") return `${Math.round(value)}y`;
  if (key === "frontier_actor_count") return `${Math.round(value)}`;
  if (key === "productivity_multiplier") return `${value.toFixed(1)}x`;
  return value.toFixed(2);
}

export function extractPointValue(
  pt: PhaseSpacePoint,
  key: ScenarioParameterKey
): number | string {
  const val = pt[key as keyof PhaseSpacePoint];
  return val as number | string;
}

export interface PhaseSpaceSizeScale {
  enabled: boolean;
  key: NumericScenarioParameterKey | "none";
  meta: ScenarioParameterMeta | null;
  min: number;
  mid: number;
  max: number;
  radiusFor: (pt: PhaseSpacePoint, minR: number, maxR: number) => number;
}

export function buildPhaseSpaceSizeScale(
  points: PhaseSpacePoint[],
  sizeKey: NumericScenarioParameterKey | "none"
): PhaseSpaceSizeScale {
  if (sizeKey === "none" || points.length === 0) {
    return {
      enabled: false,
      key: "none",
      meta: null,
      min: 0,
      mid: 0,
      max: 0,
      radiusFor: (_pt, minR, maxR) => (minR + maxR) * 0.5,
    };
  }
  const meta = getParameterMeta(sizeKey);
  const vals = points
    .map((p) => Number(p[sizeKey]))
    .filter((v) => Number.isFinite(v));
  const min = vals.length > 0 ? Math.min(...vals) : 0;
  const max = vals.length > 0 ? Math.max(...vals) : 1;
  const mid = (min + max) / 2;

  return {
    enabled: true,
    key: sizeKey,
    meta,
    min,
    mid,
    max,
    radiusFor: (pt, minR, maxR) => {
      const v = Number(pt[sizeKey]);
      if (!Number.isFinite(v) || max - min < 1e-9) {
        return (minR + maxR) * 0.5;
      }
      const norm = Math.max(0, Math.min(1, (v - min) / (max - min)));
      return minR + Math.sqrt(norm) * (maxR - minR);
    },
  };
}

export interface PositionedPhasePoint {
  point: PhaseSpacePoint;
  xNorm: number; // [0, 1] across plot width
  yNorm: number; // [0, 1] from bottom (0) to top (1) across plot height
  xCellIdx: number | null;
  yCellIdx: number | null;
}

export interface PhaseSpaceLayoutResult {
  mode: "continuous_2d" | "mixed_x_cat" | "mixed_y_cat" | "categorical_grid";
  xMeta: ScenarioParameterMeta;
  yMeta: ScenarioParameterMeta;
  xCategories: string[];
  yCategories: string[];
  xDomain: [number, number];
  yDomain: [number, number];
  cellCounts: Map<string, number>;
  positioned: PositionedPhasePoint[];
}

export function computePhaseSpaceLayout(
  points: PhaseSpacePoint[],
  xKey: ScenarioParameterKey,
  yKey: ScenarioParameterKey
): PhaseSpaceLayoutResult {
  const xMeta = getParameterMeta(xKey);
  const yMeta = getParameterMeta(yKey);

  const collectCategories = (
    meta: ScenarioParameterMeta,
    key: ScenarioParameterKey
  ): string[] => {
    const base = [...(meta.categories ?? [])];
    for (const pt of points) {
      const val = String(pt[key] ?? "unknown");
      if (!base.includes(val)) base.push(val);
    }
    return base;
  };

  const xCategories =
    xMeta.kind === "categorical" ? collectCategories(xMeta, xKey) : [];
  const yCategories =
    yMeta.kind === "categorical" ? collectCategories(yMeta, yKey) : [];

  const xNums =
    xMeta.kind === "numeric"
      ? points.map((p) => Number(p[xKey])).filter((v) => Number.isFinite(v))
      : [];
  const yNums =
    yMeta.kind === "numeric"
      ? points.map((p) => Number(p[yKey])).filter((v) => Number.isFinite(v))
      : [];

  const xDomain: [number, number] =
    xMeta.kind === "numeric"
      ? [
          Math.min(xMeta.domain?.[0] ?? 0, ...(xNums.length ? xNums : [0])),
          Math.max(xMeta.domain?.[1] ?? 1, ...(xNums.length ? xNums : [1])),
        ]
      : [0, Math.max(1, xCategories.length)];

  const yDomain: [number, number] =
    yMeta.kind === "numeric"
      ? [
          Math.min(yMeta.domain?.[0] ?? 0, ...(yNums.length ? yNums : [0])),
          Math.max(yMeta.domain?.[1] ?? 1, ...(yNums.length ? yNums : [1])),
        ]
      : [0, Math.max(1, yCategories.length)];

  const mode =
    xMeta.kind === "categorical" && yMeta.kind === "categorical"
      ? "categorical_grid"
      : xMeta.kind === "categorical"
        ? "mixed_x_cat"
        : yMeta.kind === "categorical"
          ? "mixed_y_cat"
          : "continuous_2d";

  const cellCounts = new Map<string, number>();

  if (mode === "continuous_2d") {
    const positioned = points.map((pt) => ({
      point: pt,
      xNorm:
        (Number(pt[xKey]) - xDomain[0]) /
        Math.max(1e-9, xDomain[1] - xDomain[0]),
      yNorm:
        (Number(pt[yKey]) - yDomain[0]) /
        Math.max(1e-9, yDomain[1] - yDomain[0]),
      xCellIdx: null,
      yCellIdx: null,
    }));
    return {
      mode,
      xMeta,
      yMeta,
      xCategories,
      yCategories,
      xDomain,
      yDomain,
      cellCounts,
      positioned,
    };
  }

  // Group points by categorical bucket for collision-free deterministic spiral/lane layout
  const buckets = new Map<string, PhaseSpacePoint[]>();
  for (const pt of points) {
    const xi =
      xMeta.kind === "categorical"
        ? Math.max(0, xCategories.indexOf(String(pt[xKey])))
        : -1;
    const yi =
      yMeta.kind === "categorical"
        ? Math.max(0, yCategories.indexOf(String(pt[yKey])))
        : -1;
    const bucketKey = `${xi}:${yi}`;
    const arr = buckets.get(bucketKey) ?? [];
    arr.push(pt);
    buckets.set(bucketKey, arr);
    if (mode === "categorical_grid") {
      cellCounts.set(bucketKey, (cellCounts.get(bucketKey) ?? 0) + 1);
    }
  }

  // Sort deterministically inside each bucket so positions stay stable across renders/PDF
  for (const arr of buckets.values()) {
    arr.sort((a, b) => {
      if (a.generation_method !== b.generation_method) {
        return a.generation_method.localeCompare(b.generation_method);
      }
      return a.id.localeCompare(b.id);
    });
  }

  const slotIndex = new Map<string, { idx: number; total: number }>();
  for (const arr of buckets.values()) {
    arr.forEach((pt, idx) => {
      slotIndex.set(pt.id, { idx, total: arr.length });
    });
  }

  const GOLDEN_ANGLE = 2.399963229728653;
  const positioned: PositionedPhasePoint[] = points.map((pt) => {
    const xi =
      xMeta.kind === "categorical"
        ? Math.max(0, xCategories.indexOf(String(pt[xKey])))
        : null;
    const yi =
      yMeta.kind === "categorical"
        ? Math.max(0, yCategories.indexOf(String(pt[yKey])))
        : null;
    const slot = slotIndex.get(pt.id) ?? { idx: 0, total: 1 };

    if (mode === "categorical_grid" && xi !== null && yi !== null) {
      const nx = Math.max(1, xCategories.length);
      const ny = Math.max(1, yCategories.length);
      const cellCenterX = (xi + 0.5) / nx;
      const cellCenterY = (yi + 0.5) / ny;
      let dx = 0;
      let dy = 0;
      if (slot.total > 1) {
        const radiusFraction =
          0.34 * Math.sqrt(slot.idx / Math.max(1, slot.total - 1));
        const theta = slot.idx * GOLDEN_ANGLE;
        dx = (radiusFraction * Math.cos(theta)) / nx;
        dy = (radiusFraction * Math.sin(theta)) / ny;
      }
      return {
        point: pt,
        xNorm: cellCenterX + dx,
        yNorm: cellCenterY + dy,
        xCellIdx: xi,
        yCellIdx: yi,
      };
    }

    if (mode === "mixed_x_cat" && xi !== null) {
      const nx = Math.max(1, xCategories.length);
      const laneOffset =
        slot.total <= 1
          ? 0
          : (((slot.idx + 0.5) / slot.total) - 0.5) * 0.62;
      return {
        point: pt,
        xNorm: (xi + 0.5 + laneOffset) / nx,
        yNorm:
          (Number(pt[yKey]) - yDomain[0]) /
          Math.max(1e-9, yDomain[1] - yDomain[0]),
        xCellIdx: xi,
        yCellIdx: null,
      };
    }

    // mixed_y_cat
    const ny = Math.max(1, yCategories.length);
    const laneOffset =
      slot.total <= 1 ? 0 : (((slot.idx + 0.5) / slot.total) - 0.5) * 0.62;
    return {
      point: pt,
      xNorm:
        (Number(pt[xKey]) - xDomain[0]) /
        Math.max(1e-9, xDomain[1] - xDomain[0]),
      yNorm: ((yi ?? 0) + 0.5 + laneOffset) / ny,
      xCellIdx: null,
      yCellIdx: yi,
    };
  });

  return {
    mode,
    xMeta,
    yMeta,
    xCategories,
    yCategories,
    xDomain,
    yDomain,
    cellCounts,
    positioned,
  };
}

export function describeCustomPhaseSpace(
  config: CustomPhaseSpaceConfig,
  points: PhaseSpacePoint[]
): {
  headline: string;
  caption: string;
} {
  const xMeta = getParameterMeta(config.xKey);
  const yMeta = getParameterMeta(config.yKey);
  const sizeMeta =
    config.sizeKey !== "none" ? getParameterMeta(config.sizeKey) : null;
  const layout = computePhaseSpaceLayout(points, config.xKey, config.yKey);
  const sizeScale = buildPhaseSpaceSizeScale(points, config.sizeKey);

  const xTag = `${xMeta.label} [${formatSignalInfluenceTag(xMeta.signalInfluence)}]`;
  const yTag = `${yMeta.label} [${formatSignalInfluenceTag(yMeta.signalInfluence)}]`;
  const sizePart = sizeMeta
    ? `, dot size scaled by ${sizeMeta.label} [${formatSignalInfluenceTag(sizeMeta.signalInfluence)}] (${formatNumericValue(
        sizeScale.key as NumericScenarioParameterKey,
        sizeScale.min
      )} to ${formatNumericValue(
        sizeScale.key as NumericScenarioParameterKey,
        sizeScale.max
      )})`
    : ", uniform dot radius";

  const headline = `${xMeta.shortLabel} vs. ${yMeta.shortLabel}${
    sizeMeta ? ` (Size: ${sizeMeta.shortLabel})` : ""
  }`;

  let topologyNote: string;
  if (layout.mode === "categorical_grid") {
    const totalCells = layout.xCategories.length * layout.yCategories.length;
    const occupiedCells = Array.from(layout.cellCounts.values()).filter(
      (c) => c > 0
    ).length;
    topologyNote = ` Discrete ${layout.xCategories.length}x${layout.yCategories.length} contingency grid (${occupiedCells}/${totalCells} regime cells populated; points packed deterministically inside each cell to avoid overplotting).`;
  } else if (layout.mode === "mixed_x_cat" || layout.mode === "mixed_y_cat") {
    topologyNote =
      " Mixed categorical-continuous projection preserving exact continuous values with horizontal/vertical lane separation across categorical states.";
  } else {
    topologyNote =
      " Continuous 2D parameter manifold shaded by generation method.";
  }

  return {
    headline,
    caption: `Projects n=${points.length} trajectories across X=${xTag}, Y=${yTag}${sizePart}.${topologyNote}`,
  };
}

