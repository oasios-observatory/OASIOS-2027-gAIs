import type { ScenarioParameterKey } from "../types";
import { PARAMETER_IMPACT_LIST } from "../../server/parameterImpactMap.ts";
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
    unit: "0-1",
    signalInfluence: "direct",
  },
  {
    key: "horizon_years",
    section: "ai_capability_progression",
    sectionLabel: "AI Capability Progression",
    label: "AI Emergence Horizon",
    shortLabel: "Horizon (y)",
    kind: "numeric",
    domain: [1, 50],
    unit: "years",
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
    unit: "0-1",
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
    unit: "0-1",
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
    unit: "0-1",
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
    unit: "0-1",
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
    unit: "0-1",
    signalInfluence: "direct",
  },
  {
    key: "international_coordination",
    section: "governance_regime",
    sectionLabel: "Governance Regime",
    label: "International Coordination",
    shortLabel: "Coordination",
    kind: "categorical",
    categories: ["fragmented", "bilateral", "multilateral_partial", "global_consensus"],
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
    unit: "0-1",
    signalInfluence: "direct",
  },
  {
    key: "corrigibility",
    section: "alignment_and_control",
    sectionLabel: "Alignment & Control",
    label: "Corrigibility Regime",
    shortLabel: "Corrigibility",
    kind: "categorical",
    categories: ["verified_corrigible", "conditionally_stable", "fragile", "unaligned"],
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
    unit: "0-1",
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
    unit: "0-1",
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
    categories: ["contained", "moderate_leakage", "open_weights_diffusion", "uncontrolled"],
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
    unit: "0-1",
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
    unit: "0-1",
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
    categories: ["monopoly", "oligopoly", "competitive_ecosystem", "decentralized_mesh"],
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
    unit: "0-1",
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
    categories: ["soft_multi_decade", "moderate_years", "hard_months", "acute_days"],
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
    unit: "0-1",
    signalInfluence: "direct",
  },
];

export interface ParameterLabelMeta {
  path: string;
  label: string;
  shortLabel: string;
  unit?: string;
  group: string;
  description: string;
  valueType: "integer" | "number" | "enum";
  precision?: number;
  enumLabels?: Record<string, string>;
}
const readable = (s: string) => s.replace(/[._]/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());
export const PARAMETER_LABELS: Record<string, ParameterLabelMeta> = Object.fromEntries(
  SCENARIO_PARAMETER_CATALOG.map((p) => {
    const path = p.section + "." + p.key;
    const integer = p.key === "horizon_years" || p.key === "frontier_actor_count";
    const value: ParameterLabelMeta = {
      path,
      label: p.label,
      shortLabel: p.shortLabel,
      unit: p.unit,
      group: p.sectionLabel,
      description: PARAMETER_IMPACT_LIST.find((x) => x.path === path)!.note,
      valueType: p.kind === "categorical" ? "enum" : integer ? "integer" : "number",
      precision: integer ? 0 : 4,
      enumLabels: p.categories ? Object.fromEntries(p.categories.map((k) => [k, readable(k)])) : undefined,
    };
    return [path, value];
  }),
);
const byField = Object.fromEntries(Object.values(PARAMETER_LABELS).map((m) => [m.path.split(".")[1], m]));
export function parameterMeta(path: string): ParameterLabelMeta | undefined {
  return PARAMETER_LABELS[path] ?? byField[path];
}
export function getParameterLabel(path: string) {
  const m = parameterMeta(path);
  return m ? m.label + (m.unit ? " (" + m.unit + ")" : "") : readable(path);
}
export function getParameterShortLabel(path: string) {
  return parameterMeta(path)?.shortLabel ?? readable(path);
}
export function formatParameterValue(path: string, value: unknown) {
  const m = parameterMeta(path);
  if (value == null) return "Unavailable";
  return typeof value === "number"
    ? Number(value.toFixed(m?.precision ?? 4)) + (m?.unit ? " " + m.unit : "")
    : (m?.enumLabels?.[String(value)] ?? String(value).replaceAll("_", " "));
}
