import parameterSchemaJson from "../../config/schemas/parameter_schema.json";
import parameterAuditJson from "../constants/parameterAudit.json";
import { languages, packs } from "./discovery.ts";
import { getParameterLabel, getParameterShortLabel, parameterMeta } from "./parameterLabels.ts";
import type { ScenarioItem } from "../types";

export type ParameterImpactClass = "trajectory" | "regime_narrative" | "inert";

export type OntologyEdgeKind =
  | "invariant"
  | "regime"
  | "trajectory"
  | "uq"
  | "discovery";

export interface ParameterAuditRecord {
  path: string;
  declared_impact: ParameterImpactClass;
  observed_impact: ParameterImpactClass;
  matches_declaration: boolean;
  evaluated_count: number;
  rejected_count: number;
  trajectory_change_count: number;
  regime_narrative_change_count: number;
  uncertainty_change_count: number;
}

export interface OntologyParameterNode {
  id: string; // e.g. "ai_capability_progression.pace"
  section: string;
  sectionIndex: number;
  sectionLabel: string;
  field: string;
  label: string;
  shortLabel: string;
  description: string;
  type: "enum" | "float" | "integer";
  domainLabel: string;
  enumValues?: string[];
  min?: number;
  max?: number;
  impact: ParameterImpactClass;
  audit: ParameterAuditRecord;
  readsIn: string[];
  impactNote: string;
  discoveryPack: {
    conceptIndex: number;
    aliasCount: number;
    sampleAliases: Array<{ language: string; terms: string }>;
  } | null;
}

export interface OntologyInvariantNode {
  id: string; // rule code
  code: string;
  sourceParam: string;
  targetParam: string;
  severity: "soft" | "hard" | "hypothesis";
  condition: string;
  repairAction: string;
  indirectNote?: string;
}

export interface OntologyRegimeNode {
  id: string; // regime tag
  tag: string;
  group: string;
  inputs: string[];
  ruleText: string;
}

export interface OntologyOutputNode {
  id: string;
  label: string;
  category: "numeric" | "discrete" | "uq" | "narrative";
  description: string;
  inputs: string[];
}

export interface OntologyEdge {
  id: string;
  from: string;
  to: string;
  kind: OntologyEdgeKind;
  label: string;
}

export interface OntologyGraph {
  version: string;
  schemaVersion: string;
  dimensions: Array<{
    key: string;
    index: number;
    label: string;
    parameterIds: string[];
  }>;
  parameters: OntologyParameterNode[];
  invariants: OntologyInvariantNode[];
  regimes: OntologyRegimeNode[];
  outputs: OntologyOutputNode[];
  edges: OntologyEdge[];
  summary: {
    dimensionCount: number;
    parameterCount: number;
    trajectoryCount: number;
    regimeNarrativeCount: number;
    inertCount: number;
    invariantCount: number;
    regimeCount: number;
    outputCount: number;
    discoveryPackCount: number;
    languageCount: number;
  };
}

export type OntologySelection =
  | { kind: "parameter"; id: string }
  | { kind: "invariant"; id: string }
  | { kind: "regime"; id: string }
  | { kind: "output"; id: string };

const SECTION_ORDER = [
  "ai_capability_progression",
  "technological_development",
  "ai_architecture",
  "economic_transformation",
  "governance_regime",
  "alignment_and_control",
  "geopolitical_competition",
  "human_ai_relationship",
  "technological_concentration",
  "asi_emergence",
] as const;

const SECTION_LABELS: Record<string, string> = {
  ai_capability_progression: "AI Capability Progression",
  technological_development: "Technological Development",
  ai_architecture: "AI Architecture",
  economic_transformation: "Economic Transformation",
  governance_regime: "Governance Regime",
  alignment_and_control: "Alignment & Control",
  geopolitical_competition: "Geopolitical Competition",
  human_ai_relationship: "Human–AI Relationship",
  technological_concentration: "Technological Concentration",
  asi_emergence: "ASI Emergence",
};

const PARAMETER_META_NOTES: Record<string, { readsIn: string[]; note: string }> = {
  "ai_capability_progression.pace": {
    readsIn: ["trajectoryEngine.inferTransitionRegime", "parameterEngine.deriveRegimeTags"],
    note: "Selects discontinuous/gradual transition regime and fast takeoff regime tag.",
  },
  "ai_capability_progression.recursive_self_improvement_rate": {
    readsIn: ["trajectoryEngine.capabilityCurve", "trajectoryEngine.buildScenarioTrajectory"],
    note: "Raises capability ceiling, alignment lag, and flashpoint risk.",
  },
  "ai_capability_progression.horizon_years": {
    readsIn: ["trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags", "simulationSweepEngine"],
    note: "Sets target_horizon_years, phase years, and fast takeoff threshold.",
  },
  "technological_development.compute_scaling": {
    readsIn: ["trajectoryEngine.dominantDriver", "trajectoryEngine.inflectionEvents"],
    note: "Appears in catalyst driver text and compute threshold trigger; no numeric curve effect.",
  },
  "technological_development.algorithmic_efficiency_gain": {
    readsIn: ["trajectoryEngine.capabilityCurve", "trajectoryEngine.buildScenarioTrajectory"],
    note: "Raises capability curve ceiling, alignment lag, and flashpoint risk.",
  },
  "technological_development.hardware_bottleneck": {
    readsIn: ["trajectoryEngine.capabilityCurve"],
    note: "Applies drag term (0 to 0.08) to the capability curve ceiling.",
  },
  "ai_architecture.paradigm": {
    readsIn: ["trajectoryEngine.dominantDriver"],
    note: "Appears in baseline dominant driver text; no numeric curve effect.",
  },
  "ai_architecture.agentic_autonomy": {
    readsIn: ["trajectoryEngine.causalLinks"],
    note: "Scales causal link display strength only; not used in trajectory curve formulas.",
  },
  "ai_architecture.interpretability_level": {
    readsIn: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  "economic_transformation.automation_displacement": {
    readsIn: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  "economic_transformation.productivity_multiplier": {
    readsIn: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  "economic_transformation.distribution_model": {
    readsIn: ["trajectoryEngine.inflectionEvents"],
    note: "Appears in stabilization equilibrium trigger description; no numeric curve effect.",
  },
  "governance_regime.regulatory_model": {
    readsIn: ["parameterEngine.deriveRegimeTags", "trajectoryEngine.dominantDriver", "trajectoryEngine.inflectionEvents"],
    note: "Triggers uncoordinated_regulatory_landscape (laissez_faire) and clamps enforcement_capacity indirectly via invariant.",
  },
  "governance_regime.enforcement_capacity": {
    readsIn: ["trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags"],
    note: "Drives governance_enforcement curve, capability-governance gap, and flashpoint_risk.",
  },
  "governance_regime.international_coordination": {
    readsIn: ["trajectoryEngine.inferTransitionRegime", "trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags"],
    note: "Scales governance multiplier, lag exponent, oscillatory regime, and regime tags.",
  },
  "alignment_and_control.alignment_maturity": {
    readsIn: ["trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags", "simulationSweepEngine"],
    note: "Drives alignment_maturity curve, alignment lag, flashpoint_risk, and regime tags.",
  },
  "alignment_and_control.corrigibility": {
    readsIn: ["trajectoryEngine.dominantDriver", "trajectoryEngine.inflectionEvents", "simulationSweepEngine"],
    note: "Sets corrigibility gate severity and clamps deception_risk indirectly via invariant.",
  },
  "alignment_and_control.deception_risk": {
    readsIn: ["trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags", "simulationSweepEngine"],
    note: "Directly adds +0.18 * deception_risk * t^0.8 to flashpoint_risk and triggers regime tags.",
  },
  "geopolitical_competition.race_intensity": {
    readsIn: ["trajectoryEngine.inferTransitionRegime", "trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags"],
    note: "Directly raises flashpoint_risk, switches oscillatory regime, and triggers race tag.",
  },
  "geopolitical_competition.polarity": {
    readsIn: ["trajectoryEngine.inflectionEvents"],
    note: "Appears in governance stress trigger text; indirectly caps frontier_actor_count when unipolar.",
  },
  "geopolitical_competition.espionage_and_proliferation": {
    readsIn: ["parameterRules"],
    note: "Validated in ontology/rules; not read by trajectory curves or regime tags.",
  },
  "human_ai_relationship.integration_mode": {
    readsIn: ["trajectoryEngine.dominantDriver", "trajectoryEngine.inflectionEvents", "trajectoryEngine.causalLinks"],
    note: "Sets stabilization driver prose and causal link polarity; no numeric curve effect.",
  },
  "human_ai_relationship.human_agency_preservation": {
    readsIn: ["trajectoryEngine.buildScenarioTrajectory"],
    note: "Directly sets the human_agency trajectory curve endpoint.",
  },
  "human_ai_relationship.societal_trust": {
    readsIn: ["trajectoryEngine.inflectionEvents"],
    note: "Quoted in stabilization equilibrium trigger text; no numeric curve effect.",
  },
  "technological_concentration.market_structure": {
    readsIn: ["parameterEngine.deriveRegimeTags"],
    note: "Selects concentrated_compute_power vs. diffused_capability_ecosystem regime tag.",
  },
  "technological_concentration.open_source_viability": {
    readsIn: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard shocks; not read by trajectory curves or regime tags.",
  },
  "technological_concentration.frontier_actor_count": {
    readsIn: ["trajectoryEngine.dominantDriver"],
    note: "Quoted in baseline dominant driver text; constrained by market_structure and polarity invariants.",
  },
  "asi_emergence.emergence_mode": {
    readsIn: ["trajectoryEngine.dominantDriver", "simulationSweepEngine"],
    note: "Quoted in inflection driver prose and sweep dominant_emergence_mode; no numeric curve effect.",
  },
  "asi_emergence.takeoff_speed": {
    readsIn: ["trajectoryEngine.inferTransitionRegime", "trajectoryEngine.buildScenarioTrajectory", "parameterEngine.deriveRegimeTags", "simulationSweepEngine"],
    note: "Drives discontinuous/s-curve regime, alignment lag penalty, and fast takeoff tag.",
  },
  "asi_emergence.strategic_decisiveness": {
    readsIn: ["uncertainty_quantification"],
    note: "Recorded in ontology/UQ and wildcard prose; not read by trajectory curves or regime tags.",
  },
};

// Mirrors server/parameterRules.ts CROSS_FIELD_RULES (8 invariants)
export const ONTOLOGY_INVARIANTS: readonly OntologyInvariantNode[] = [
  {
    id: "MONOPOLY_ACTOR_CAP",
    code: "MONOPOLY_ACTOR_CAP",
    sourceParam: "technological_concentration.market_structure",
    targetParam: "technological_concentration.frontier_actor_count",
    severity: "soft",
    condition: 'market_structure = "monopoly" AND frontier_actor_count > 2',
    repairAction: "Clamp frontier_actor_count to 2",
  },
  {
    id: "DECENTRALIZED_MESH_ACTOR_FLOOR",
    code: "DECENTRALIZED_MESH_ACTOR_FLOOR",
    sourceParam: "technological_concentration.market_structure",
    targetParam: "technological_concentration.frontier_actor_count",
    severity: "soft",
    condition: 'market_structure = "decentralized_mesh" AND frontier_actor_count < 3',
    repairAction: "Raise frontier_actor_count to 3",
  },
  {
    id: "UNIPOLAR_ACTOR_CAP",
    code: "UNIPOLAR_ACTOR_CAP",
    sourceParam: "geopolitical_competition.polarity",
    targetParam: "technological_concentration.frontier_actor_count",
    severity: "soft",
    condition: 'polarity = "unipolar" AND frontier_actor_count > 6',
    repairAction: "Clamp frontier_actor_count to 2 (monopoly) or 4",
  },
  {
    id: "VERIFIED_CORRIGIBLE_DECEPTION_CAP",
    code: "VERIFIED_CORRIGIBLE_DECEPTION_CAP",
    sourceParam: "alignment_and_control.corrigibility",
    targetParam: "alignment_and_control.deception_risk",
    severity: "soft",
    condition: 'corrigibility = "verified_corrigible" AND deception_risk > 0.50',
    repairAction: "Clamp deception_risk to 0.42",
    indirectNote:
      "Creates indirect Morris sensitivity on corrigibility because clamping deception_risk alters flashpoint_risk.",
  },
  {
    id: "HIGH_ALIGNMENT_HIGH_DECEPTION",
    code: "HIGH_ALIGNMENT_HIGH_DECEPTION",
    sourceParam: "alignment_and_control.alignment_maturity",
    targetParam: "alignment_and_control.deception_risk",
    severity: "soft",
    condition: "alignment_maturity >= 0.70 AND deception_risk > 0.60",
    repairAction: "Clamp deception_risk to 0.48",
  },
  {
    id: "SOFT_MULTI_DECADE_HORIZON_FLOOR",
    code: "SOFT_MULTI_DECADE_HORIZON_FLOOR",
    sourceParam: "asi_emergence.takeoff_speed",
    targetParam: "ai_capability_progression.horizon_years",
    severity: "soft",
    condition: 'takeoff_speed = "soft_multi_decade" AND horizon_years < 10',
    repairAction: "Extend horizon_years to 10",
  },
  {
    id: "LAISSEZ_FAIRE_ENFORCEMENT_CAP",
    code: "LAISSEZ_FAIRE_ENFORCEMENT_CAP",
    sourceParam: "governance_regime.regulatory_model",
    targetParam: "governance_regime.enforcement_capacity",
    severity: "soft",
    condition: 'regulatory_model = "laissez_faire" AND enforcement_capacity > 0.55',
    repairAction: "Clamp enforcement_capacity to 0.45",
    indirectNote:
      "Creates indirect Morris sensitivity on regulatory_model because clamping enforcement_capacity alters flashpoint_risk.",
  },
  {
    id: "DISCONTINUOUS_PACE_HORIZON_CAP",
    code: "DISCONTINUOUS_PACE_HORIZON_CAP",
    sourceParam: "ai_capability_progression.pace",
    targetParam: "ai_capability_progression.horizon_years",
    severity: "soft",
    condition: 'pace = "discontinuous" AND horizon_years > 20',
    repairAction: "Clamp horizon_years to 14",
  },
];

// Mirrors server/parameterEngine.ts deriveRegimeTags (9 tags)
export const ONTOLOGY_REGIMES: readonly OntologyRegimeNode[] = [
  {
    id: "fast_takeoff_regime",
    tag: "fast_takeoff_regime",
    group: "Takeoff Velocity",
    inputs: [
      "asi_emergence.takeoff_speed",
      "ai_capability_progression.pace",
      "ai_capability_progression.horizon_years",
    ],
    ruleText:
      'takeoff_speed != "soft_multi_decade" AND ((takeoff_speed in {hard_months, acute_days} AND horizon_years <= 25) OR (pace in {rapid, discontinuous} AND horizon_years <= 20))',
  },
  {
    id: "gradual_transition_regime",
    tag: "gradual_transition_regime",
    group: "Takeoff Velocity",
    inputs: [
      "asi_emergence.takeoff_speed",
      "ai_capability_progression.pace",
      "ai_capability_progression.horizon_years",
    ],
    ruleText: "Complement of fast_takeoff_regime.",
  },
  {
    id: "high_alignment_assurance",
    tag: "high_alignment_assurance",
    group: "Alignment Posture",
    inputs: [
      "alignment_and_control.alignment_maturity",
      "alignment_and_control.deception_risk",
    ],
    ruleText: "alignment_maturity >= 0.70 AND deception_risk <= 0.35",
  },
  {
    id: "acute_alignment_vulnerability",
    tag: "acute_alignment_vulnerability",
    group: "Alignment Posture",
    inputs: [
      "alignment_and_control.alignment_maturity",
      "alignment_and_control.deception_risk",
    ],
    ruleText: "alignment_maturity < 0.35 OR deception_risk >= 0.65",
  },
  {
    id: "strong_global_governance",
    tag: "strong_global_governance",
    group: "Governance Strength",
    inputs: [
      "governance_regime.enforcement_capacity",
      "governance_regime.international_coordination",
    ],
    ruleText:
      "enforcement_capacity >= 0.65 AND international_coordination in {multilateral_partial, global_consensus}",
  },
  {
    id: "uncoordinated_regulatory_landscape",
    tag: "uncoordinated_regulatory_landscape",
    group: "Governance Strength",
    inputs: [
      "governance_regime.regulatory_model",
      "governance_regime.international_coordination",
    ],
    ruleText:
      'regulatory_model = "laissez_faire" OR international_coordination = "fragmented"',
  },
  {
    id: "intense_geopolitical_race",
    tag: "intense_geopolitical_race",
    group: "Competition",
    inputs: ["geopolitical_competition.race_intensity"],
    ruleText: "race_intensity >= 0.70",
  },
  {
    id: "concentrated_compute_power",
    tag: "concentrated_compute_power",
    group: "Concentration",
    inputs: ["technological_concentration.market_structure"],
    ruleText: "market_structure in {monopoly, oligopoly}",
  },
  {
    id: "diffused_capability_ecosystem",
    tag: "diffused_capability_ecosystem",
    group: "Concentration",
    inputs: ["technological_concentration.market_structure"],
    ruleText: "market_structure in {competitive_ecosystem, decentralized_mesh}",
  },
];

export const ONTOLOGY_OUTPUTS: readonly OntologyOutputNode[] = [
  {
    id: "out_capability_curve",
    label: "Capability Curve",
    category: "numeric",
    description:
      "Time-stepped frontier capability curve shaped by recursive self-improvement, algorithmic efficiency, and hardware drag.",
    inputs: [
      "ai_capability_progression.recursive_self_improvement_rate",
      "technological_development.algorithmic_efficiency_gain",
      "technological_development.hardware_bottleneck",
      "ai_capability_progression.horizon_years",
    ],
  },
  {
    id: "out_alignment_lag",
    label: "Alignment Lag",
    category: "numeric",
    description:
      "Peak gap between capability progression and alignment/governance readiness across the trajectory.",
    inputs: [
      "ai_capability_progression.recursive_self_improvement_rate",
      "technological_development.algorithmic_efficiency_gain",
      "alignment_and_control.alignment_maturity",
      "governance_regime.international_coordination",
      "asi_emergence.takeoff_speed",
    ],
  },
  {
    id: "out_flashpoint_risk",
    label: "Peak Flashpoint Risk",
    category: "numeric",
    description:
      "Composite crisis risk combining capability-governance gap, deception risk, race intensity, and alignment maturity.",
    inputs: [
      "ai_capability_progression.recursive_self_improvement_rate",
      "technological_development.algorithmic_efficiency_gain",
      "governance_regime.enforcement_capacity",
      "alignment_and_control.alignment_maturity",
      "alignment_and_control.deception_risk",
      "geopolitical_competition.race_intensity",
    ],
  },
  {
    id: "out_transition_regime",
    label: "Transition Regime",
    category: "discrete",
    description:
      "Discrete dynamical class (e.g., gradual S-curve, discontinuous jump, oscillatory racing).",
    inputs: [
      "ai_capability_progression.pace",
      "asi_emergence.takeoff_speed",
      "governance_regime.international_coordination",
      "geopolitical_competition.race_intensity",
    ],
  },
  {
    id: "out_human_agency",
    label: "Human Agency Curve",
    category: "numeric",
    description:
      "Trajectory curve endpoint preserving human control and decision autonomy.",
    inputs: ["human_ai_relationship.human_agency_preservation"],
  },
  {
    id: "out_horizon",
    label: "Target Horizon (yrs)",
    category: "numeric",
    description: "Exact emergence horizon year mirrored into scenario phase timestamps.",
    inputs: ["ai_capability_progression.horizon_years"],
  },
  {
    id: "out_narrative_drivers",
    label: "Drivers & Inflections",
    category: "narrative",
    description:
      "Dominant driver prose, causal-link labels, and inflection event descriptions.",
    inputs: [
      "technological_development.compute_scaling",
      "ai_architecture.paradigm",
      "ai_architecture.agentic_autonomy",
      "economic_transformation.distribution_model",
      "governance_regime.regulatory_model",
      "alignment_and_control.corrigibility",
      "geopolitical_competition.polarity",
      "human_ai_relationship.integration_mode",
      "human_ai_relationship.societal_trust",
      "technological_concentration.frontier_actor_count",
      "asi_emergence.emergence_mode",
    ],
  },
  {
    id: "out_uq",
    label: "Uncertainty & Bounds",
    category: "uq",
    description:
      "Epistemic classification (empirical, assumption-driven, speculative) and plausible parameter intervals.",
    inputs: (parameterAuditJson as ParameterAuditRecord[])
      .filter((r) => r.uncertainty_change_count > 0)
      .map((r) => r.path),
  },
];

interface JsonSchemaProperty {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, JsonSchemaProperty>;
}

export function buildOntologyGraph(): OntologyGraph {
  const schemaProps = (
    parameterSchemaJson as unknown as {
      properties: Record<string, { properties: Record<string, JsonSchemaProperty> }>;
    }
  ).properties;

  const auditMap = new Map(
    (parameterAuditJson as ParameterAuditRecord[]).map((rec) => [rec.path, rec]),
  );

  const packByPath = new Map<
    string,
    { conceptIndex: number; aliasCount: number; sampleAliases: Array<{ language: string; terms: string }> }
  >();
  packs.forEach((pack, conceptIndex) => {
    const [path, ...langTerms] = pack;
    const sampleAliases = langTerms.map((terms, idx) => ({
      language: languages[idx] ?? `l${idx}`,
      terms,
    }));
    const aliasCount = langTerms.reduce(
      (sum, terms) => sum + terms.split("|").filter(Boolean).length,
      0,
    );
    packByPath.set(path, { conceptIndex, aliasCount, sampleAliases });
  });

  const parameters: OntologyParameterNode[] = [];
  const dimensions: OntologyGraph["dimensions"] = [];

  SECTION_ORDER.forEach((sectionKey, sectionIndex) => {
    const sectionDef = schemaProps[sectionKey];
    const fields = Object.entries(sectionDef?.properties ?? {});
    const parameterIds: string[] = [];

    for (const [field, def] of fields) {
      const path = `${sectionKey}.${field}`;
      parameterIds.push(path);
      const audit = auditMap.get(path)!;
      const meta = parameterMeta(path);
      const info = PARAMETER_META_NOTES[path] ?? { readsIn: [], note: "" };

      const paramType: OntologyParameterNode["type"] = Array.isArray(def.enum)
        ? "enum"
        : def.type === "integer"
          ? "integer"
          : "float";

      const domainLabel = Array.isArray(def.enum)
        ? `${def.enum.length} options: ${def.enum.join(" | ")}`
        : `[${def.minimum ?? 0}, ${def.maximum ?? 1}]`;

      parameters.push({
        id: path,
        section: sectionKey,
        sectionIndex,
        sectionLabel: SECTION_LABELS[sectionKey] ?? sectionKey,
        field,
        label: getParameterLabel(path),
        shortLabel: getParameterShortLabel(path),
        description: meta?.description ?? info.note,
        type: paramType,
        domainLabel,
        enumValues: def.enum,
        min: def.minimum,
        max: def.maximum,
        impact: audit.observed_impact,
        audit,
        readsIn: info.readsIn,
        impactNote: info.note,
        discoveryPack: packByPath.get(path) ?? null,
      });
    }

    dimensions.push({
      key: sectionKey,
      index: sectionIndex,
      label: SECTION_LABELS[sectionKey] ?? sectionKey,
      parameterIds,
    });
  });

  const edges: OntologyEdge[] = [];
  for (const inv of ONTOLOGY_INVARIANTS) {
    edges.push({
      id: `inv:${inv.code}`,
      from: inv.sourceParam,
      to: inv.targetParam,
      kind: "invariant",
      label: inv.code,
    });
  }
  for (const reg of ONTOLOGY_REGIMES) {
    for (const inputPath of reg.inputs) {
      edges.push({
        id: `reg:${inputPath}->${reg.id}`,
        from: inputPath,
        to: reg.id,
        kind: "regime",
        label: reg.tag,
      });
    }
  }
  for (const out of ONTOLOGY_OUTPUTS) {
    const kind: OntologyEdgeKind =
      out.category === "uq"
        ? "uq"
        : out.category === "narrative"
          ? "regime"
          : "trajectory";
    for (const inputPath of out.inputs) {
      edges.push({
        id: `out:${inputPath}->${out.id}`,
        from: inputPath,
        to: out.id,
        kind,
        label: out.label,
      });
    }
  }
  for (const p of parameters) {
    if (p.discoveryPack) {
      edges.push({
        id: `disc:${p.id}`,
        from: p.id,
        to: p.id,
        kind: "discovery",
        label: `${p.discoveryPack.aliasCount} multilingual aliases`,
      });
    }
  }

  return {
    version: "0.9.0 (inspected in milestone 0.9.4)",
    schemaVersion: "0.1.0 (Draft-07)",
    dimensions,
    parameters,
    invariants: [...ONTOLOGY_INVARIANTS],
    regimes: [...ONTOLOGY_REGIMES],
    outputs: [...ONTOLOGY_OUTPUTS],
    edges,
    summary: {
      dimensionCount: dimensions.length,
      parameterCount: parameters.length,
      trajectoryCount: parameters.filter((p) => p.impact === "trajectory").length,
      regimeNarrativeCount: parameters.filter((p) => p.impact === "regime_narrative").length,
      inertCount: parameters.filter((p) => p.impact === "inert").length,
      invariantCount: ONTOLOGY_INVARIANTS.length,
      regimeCount: ONTOLOGY_REGIMES.length,
      outputCount: ONTOLOGY_OUTPUTS.length,
      discoveryPackCount: packByPath.size,
      languageCount: languages.length,
    },
  };
}

export interface ParameterCorpusStats {
  count: number;
  numeric?: { min: number; max: number; mean: number };
  enumCounts?: Array<{ value: string; count: number; sharePct: number }>;
}

export function computeParameterCorpusStats(
  param: OntologyParameterNode,
  scenarios: ScenarioItem[],
): ParameterCorpusStats {
  const empirical = scenarios.filter((s) => s.generation_method !== "controlled");
  const values: Array<string | number> = [];
  for (const sc of empirical) {
    const val = sc.structured_data?.[param.section]?.[param.field];
    if (val !== undefined && val !== null) values.push(val);
  }
  if (values.length === 0) return { count: 0 };

  if (param.type === "enum") {
    const counts = new Map<string, number>();
    for (const v of values) {
      const k = String(v);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return {
      count: values.length,
      enumCounts: [...counts.entries()]
        .map(([value, count]) => ({
          value,
          count,
          sharePct: Math.round((count / values.length) * 1000) / 10,
        }))
        .sort((a, b) => b.count - a.count),
    };
  }

  const nums = values.map(Number).filter(Number.isFinite);
  if (nums.length === 0) return { count: 0 };
  const sum = nums.reduce((a, b) => a + b, 0);
  return {
    count: nums.length,
    numeric: {
      min: Math.round(Math.min(...nums) * 1000) / 1000,
      max: Math.round(Math.max(...nums) * 1000) / 1000,
      mean: Math.round((sum / nums.length) * 1000) / 1000,
    },
  };
}

export function computeRegimeTagCounts(
  scenarios: ScenarioItem[],
): Record<string, { count: number; sharePct: number }> {
  const empirical = scenarios.filter((s) => s.generation_method !== "controlled");
  const total = empirical.length;
  const counts = new Map<string, number>();
  for (const sc of empirical) {
    for (const tag of sc.assembled_data?.scenario?.regime_tags ?? []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  const result: Record<string, { count: number; sharePct: number }> = {};
  for (const [tag, count] of counts.entries()) {
    result[tag] = {
      count,
      sharePct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    };
  }
  return result;
}
