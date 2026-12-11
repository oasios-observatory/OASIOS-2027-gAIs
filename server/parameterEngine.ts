import { SeededRandom } from "./prng.ts";
import type {
  GenerationMethod,
  ParameterConfig,
  ScenarioSpecification,
  SignalRecord,
} from "./types.ts";

function sampleFloat(rng: SeededRandom, low: number, high: number): number {
  return Math.round(rng.uniform(low, high) * 1000) / 1000;
}

function clampUnit(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

export function validateParameters(parameters: ParameterConfig): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (
    parameters.technological_concentration.market_structure === "monopoly" &&
    parameters.technological_concentration.frontier_actor_count > 2
  ) {
    errors.push(
      `Inconsistent market_structure='monopoly' with frontier_actor_count=${parameters.technological_concentration.frontier_actor_count}.`
    );
  }

  if (
    parameters.technological_concentration.market_structure === "decentralized_mesh" &&
    parameters.technological_concentration.frontier_actor_count < 3
  ) {
    errors.push(
      `Inconsistent market_structure='decentralized_mesh' with frontier_actor_count=${parameters.technological_concentration.frontier_actor_count}.`
    );
  }

  if (
    parameters.alignment_and_control.corrigibility === "verified_corrigible" &&
    parameters.alignment_and_control.deception_risk > 0.5
  ) {
    errors.push(
      "Inconsistent alignment_and_control: 'verified_corrigible' cannot coexist with deception_risk > 0.5."
    );
  }

  if (
    parameters.asi_emergence.takeoff_speed === "soft_multi_decade" &&
    parameters.ai_capability_progression.horizon_years < 10
  ) {
    warnings.push(
      "Short horizon_years (<10) paired with 'soft_multi_decade' takeoff_speed."
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function generateSpeculativeParameters(
  randomSeed: number | null = null,
  enforceCoherence = true
): ParameterConfig {
  const rng = new SeededRandom(randomSeed);

  const pace = rng.choice(["gradual", "steady", "rapid", "discontinuous"] as const);
  let rsiRate: number;
  let horizonYears: number;
  if (enforceCoherence && pace === "discontinuous") {
    rsiRate = sampleFloat(rng, 0.65, 1.0);
    horizonYears = rng.randint(2, 12);
  } else if (enforceCoherence && pace === "gradual") {
    rsiRate = sampleFloat(rng, 0.05, 0.45);
    horizonYears = rng.randint(15, 45);
  } else {
    rsiRate = sampleFloat(rng, 0.1, 0.9);
    horizonYears = rng.randint(3, 35);
  }

  const computeScaling = rng.choice([
    "plateauing",
    "linear",
    "exponential",
    "paradigm_shift",
  ] as const);
  const algorithmicEfficiency = sampleFloat(rng, 0.1, 0.95);
  const hardwareBottleneck = rng.choice([
    "none",
    "energy",
    "semiconductor_supply",
    "memory_bandwidth",
  ] as const);

  const paradigm = rng.choice([
    "scaled_transformers",
    "neuro_symbolic",
    "world_model_agents",
    "hybrid_collective",
    "novel_non_transformer",
  ] as const);
  const agenticAutonomy = sampleFloat(rng, 0.15, 0.98);
  const interpretabilityLevel =
    enforceCoherence && paradigm === "neuro_symbolic"
      ? sampleFloat(rng, 0.45, 0.95)
      : sampleFloat(rng, 0.05, 0.85);

  const automationDisplacement = sampleFloat(rng, 0.1, 0.95);
  const productivityMultiplier = Math.round(rng.uniform(1.2, 15.0) * 100) / 100;
  const distributionModel = rng.choice([
    "market_concentrated",
    "universal_basic_income",
    "public_compute_dividends",
    "post_scarcity_commons",
  ] as const);

  const regulatoryModel = rng.choice([
    "laissez_faire",
    "industry_self_regulation",
    "national_licensing",
    "international_treaty",
    "compute_cap_regime",
  ] as const);
  const enforcementCapacity =
    enforceCoherence && regulatoryModel === "laissez_faire"
      ? sampleFloat(rng, 0.05, 0.4)
      : sampleFloat(rng, 0.25, 0.95);
  const internationalCoordination = rng.choice([
    "fragmented",
    "bilateral",
    "multilateral_partial",
    "global_consensus",
  ] as const);

  const alignmentMaturity = sampleFloat(rng, 0.05, 0.95);
  let corrigibility: ParameterConfig["alignment_and_control"]["corrigibility"];
  let deceptionRisk: number;
  if (enforceCoherence && alignmentMaturity >= 0.75) {
    corrigibility = rng.choice(["verified_corrigible", "conditionally_stable"] as const);
    deceptionRisk = sampleFloat(rng, 0.02, 0.35);
  } else if (enforceCoherence && alignmentMaturity < 0.3) {
    corrigibility = rng.choice(["fragile", "unaligned"] as const);
    deceptionRisk = sampleFloat(rng, 0.45, 0.95);
  } else {
    corrigibility = rng.choice([
      "verified_corrigible",
      "conditionally_stable",
      "fragile",
      "unaligned",
    ] as const);
    deceptionRisk =
      corrigibility === "verified_corrigible"
        ? sampleFloat(rng, 0.05, 0.45)
        : sampleFloat(rng, 0.15, 0.85);
  }

  const raceIntensity = sampleFloat(rng, 0.1, 0.98);
  const polarity = rng.choice([
    "unipolar",
    "bipolar",
    "multipolar",
    "non_state_dominated",
  ] as const);
  const espionageAndProliferation = rng.choice([
    "contained",
    "moderate_leakage",
    "open_weights_diffusion",
    "uncontrolled",
  ] as const);

  const integrationMode = rng.choice([
    "tool_assistance",
    "cognitive_augmentation",
    "delegated_governance",
    "marginalization",
    "symbiotic_coevolution",
  ] as const);
  const humanAgency =
    enforceCoherence && integrationMode === "marginalization"
      ? sampleFloat(rng, 0.05, 0.35)
      : sampleFloat(rng, 0.25, 0.95);
  const societalTrust = sampleFloat(rng, 0.1, 0.9);

  const marketStructure = rng.choice([
    "monopoly",
    "oligopoly",
    "competitive_ecosystem",
    "decentralized_mesh",
  ] as const);
  let frontierActorCount: number;
  let openSourceViability: number;
  if (marketStructure === "monopoly") {
    frontierActorCount = 1;
    openSourceViability = sampleFloat(rng, 0.05, 0.35);
  } else if (marketStructure === "oligopoly") {
    frontierActorCount = rng.randint(2, 6);
    openSourceViability = sampleFloat(rng, 0.15, 0.6);
  } else if (marketStructure === "competitive_ecosystem") {
    frontierActorCount = rng.randint(5, 25);
    openSourceViability = sampleFloat(rng, 0.4, 0.85);
  } else {
    frontierActorCount = rng.randint(10, 60);
    openSourceViability = sampleFloat(rng, 0.65, 0.98);
  }

  const emergenceMode = rng.choice([
    "single_system_breakout",
    "distributed_collective_intelligence",
    "institutional_cyborg_network",
    "constrained_oracle_architecture",
  ] as const);
  const takeoffSpeed =
    enforceCoherence && horizonYears < 10
      ? rng.choice(["moderate_years", "hard_months", "acute_days"] as const)
      : rng.choice([
          "soft_multi_decade",
          "moderate_years",
          "hard_months",
          "acute_days",
        ] as const);
  const strategicDecisiveness = sampleFloat(rng, 0.2, 0.98);

  const params: ParameterConfig = {
    ai_capability_progression: {
      pace,
      recursive_self_improvement_rate: rsiRate,
      horizon_years: horizonYears,
    },
    technological_development: {
      compute_scaling: computeScaling,
      algorithmic_efficiency_gain: algorithmicEfficiency,
      hardware_bottleneck: hardwareBottleneck,
    },
    ai_architecture: {
      paradigm,
      agentic_autonomy: agenticAutonomy,
      interpretability_level: interpretabilityLevel,
    },
    economic_transformation: {
      automation_displacement: automationDisplacement,
      productivity_multiplier: productivityMultiplier,
      distribution_model: distributionModel,
    },
    governance_regime: {
      regulatory_model: regulatoryModel,
      enforcement_capacity: enforcementCapacity,
      international_coordination: internationalCoordination,
    },
    alignment_and_control: {
      alignment_maturity: alignmentMaturity,
      corrigibility,
      deception_risk: deceptionRisk,
    },
    geopolitical_competition: {
      race_intensity: raceIntensity,
      polarity,
      espionage_and_proliferation: espionageAndProliferation,
    },
    human_ai_relationship: {
      integration_mode: integrationMode,
      human_agency_preservation: humanAgency,
      societal_trust: societalTrust,
    },
    technological_concentration: {
      market_structure: marketStructure,
      open_source_viability: openSourceViability,
      frontier_actor_count: frontierActorCount,
    },
    asi_emergence: {
      emergence_mode: emergenceMode,
      takeoff_speed: takeoffSpeed,
      strategic_decisiveness: strategicDecisiveness,
    },
  };

  const check = validateParameters(params);
  if (!check.valid) {
    throw new Error(`Generated speculative parameters failed validation: ${check.errors.join("; ")}`);
  }
  return params;
}

function createBaseParameters(): ParameterConfig {
  return {
    ai_capability_progression: {
      pace: "steady",
      recursive_self_improvement_rate: 0.45,
      horizon_years: 12,
    },
    technological_development: {
      compute_scaling: "linear",
      algorithmic_efficiency_gain: 0.45,
      hardware_bottleneck: "none",
    },
    ai_architecture: {
      paradigm: "hybrid_collective",
      agentic_autonomy: 0.45,
      interpretability_level: 0.5,
    },
    economic_transformation: {
      automation_displacement: 0.45,
      productivity_multiplier: 3.5,
      distribution_model: "public_compute_dividends",
    },
    governance_regime: {
      regulatory_model: "national_licensing",
      enforcement_capacity: 0.5,
      international_coordination: "multilateral_partial",
    },
    alignment_and_control: {
      alignment_maturity: 0.5,
      corrigibility: "conditionally_stable",
      deception_risk: 0.35,
    },
    geopolitical_competition: {
      race_intensity: 0.55,
      polarity: "multipolar",
      espionage_and_proliferation: "moderate_leakage",
    },
    human_ai_relationship: {
      integration_mode: "cognitive_augmentation",
      human_agency_preservation: 0.55,
      societal_trust: 0.5,
    },
    technological_concentration: {
      market_structure: "oligopoly",
      open_source_viability: 0.45,
      frontier_actor_count: 4,
    },
    asi_emergence: {
      emergence_mode: "distributed_collective_intelligence",
      takeoff_speed: "moderate_years",
      strategic_decisiveness: 0.5,
    },
  };
}

const UNIT_FLOAT_PATHS: Array<[keyof ParameterConfig, string]> = [
  ["ai_capability_progression", "recursive_self_improvement_rate"],
  ["technological_development", "algorithmic_efficiency_gain"],
  ["ai_architecture", "agentic_autonomy"],
  ["ai_architecture", "interpretability_level"],
  ["economic_transformation", "automation_displacement"],
  ["governance_regime", "enforcement_capacity"],
  ["alignment_and_control", "alignment_maturity"],
  ["alignment_and_control", "deception_risk"],
  ["geopolitical_competition", "race_intensity"],
  ["human_ai_relationship", "human_agency_preservation"],
  ["human_ai_relationship", "societal_trust"],
  ["technological_concentration", "open_source_viability"],
  ["asi_emergence", "strategic_decisiveness"],
];

const CLASSIFICATION_DELTAS: Record<string, Array<[keyof ParameterConfig, string, number]>> = {
  alignment: [
    ["alignment_and_control", "alignment_maturity", 0.14],
    ["alignment_and_control", "deception_risk", -0.08],
    ["ai_architecture", "interpretability_level", 0.1],
  ],
  compute: [
    ["ai_capability_progression", "recursive_self_improvement_rate", 0.1],
    ["economic_transformation", "automation_displacement", 0.08],
    ["technological_concentration", "open_source_viability", -0.06],
  ],
  governance: [
    ["governance_regime", "enforcement_capacity", 0.14],
    ["human_ai_relationship", "human_agency_preservation", 0.08],
  ],
  geopolitic: [
    ["geopolitical_competition", "race_intensity", 0.14],
    ["technological_concentration", "open_source_viability", -0.08],
  ],
  economic: [
    ["economic_transformation", "automation_displacement", 0.14],
    ["human_ai_relationship", "societal_trust", -0.05],
  ],
  ai_capability: [
    ["ai_capability_progression", "recursive_self_improvement_rate", 0.12],
    ["ai_architecture", "agentic_autonomy", 0.09],
  ],
};

export interface EvidenceOptions {
  classification?: string | null;
  source_name?: string | null;
  min_relevance?: number | null;
  max_signals?: number | null;
  evidence_weight?: number | null;
}

export function selectEvidenceSignals(
  allSignals: SignalRecord[],
  options: EvidenceOptions = {}
): SignalRecord[] {
  const floor = options.min_relevance ?? 0.0;
  const cap = options.max_signals ?? 20;
  if (cap <= 0) return [];

  return allSignals
    .filter((s) => {
      if (options.classification && s.classification !== options.classification) {
        return false;
      }
      if (options.source_name && s.source_name !== options.source_name) {
        return false;
      }
      return (s.relevance_score ?? 0.5) >= floor;
    })
    .sort((a, b) => {
      const relDiff = (b.relevance_score ?? 0.5) - (a.relevance_score ?? 0.5);
      if (relDiff !== 0) return relDiff;
      return (b.confidence_score ?? 0.5) - (a.confidence_score ?? 0.5);
    })
    .slice(0, cap);
}

export function generateEvidenceParameters(
  allSignals: SignalRecord[],
  randomSeed: number | null = null,
  options: EvidenceOptions = {}
): { parameters: ParameterConfig; selectedSignals: SignalRecord[] } {
  const rng = new SeededRandom(randomSeed);
  const weightFactor = Math.max(0, Math.min(1, options.evidence_weight ?? 0.65));
  const selected = selectEvidenceSignals(allSignals, options);
  const params = createBaseParameters();

  for (const [section, field] of UNIT_FLOAT_PATHS) {
    const target = params[section] as Record<string, number | string>;
    const jitter = rng.uniform(-0.06, 0.06);
    target[field] = clampUnit(Number(target[field]) + jitter);
  }

  params.economic_transformation.productivity_multiplier =
    Math.round(Math.max(1, Math.min(20, 3.5 + rng.uniform(-1.0, 1.5))) * 100) / 100;
  params.ai_capability_progression.horizon_years = Math.max(
    1,
    Math.min(50, 12 + rng.randint(-3, 5))
  );

  if (selected.length > 0) {
    const deltas = new Map<string, number>();
    let totalWeight = 0;

    for (const sig of selected) {
      const rel = sig.relevance_score ?? 0.5;
      const conf = sig.confidence_score ?? 0.7;
      const sigWeight = Math.max(0.05, rel * Math.max(0.1, conf));
      totalWeight += sigWeight;

      const label = (sig.classification || "").toLowerCase();
      for (const [domainKey, domainDeltas] of Object.entries(CLASSIFICATION_DELTAS)) {
        if (label.includes(domainKey)) {
          for (const [section, field, delta] of domainDeltas) {
            const key = `${section}.${field}`;
            deltas.set(key, (deltas.get(key) ?? 0) + delta * sigWeight);
          }
        }
      }
    }

    if (totalWeight > 0) {
      for (const [section, field] of UNIT_FLOAT_PATHS) {
        const weightedDelta = deltas.get(`${section}.${field}`) ?? 0;
        const target = params[section] as Record<string, number | string>;
        const adjusted =
          Number(target[field]) + (weightedDelta / totalWeight) * weightFactor;
        target[field] = clampUnit(adjusted);
      }
    }
  }

  // Enforce consistency invariants
  const cap = params.ai_capability_progression;
  const tech = params.technological_development;
  const align = params.alignment_and_control;
  const conc = params.technological_concentration;
  const emergence = params.asi_emergence;

  if (cap.recursive_self_improvement_rate >= 0.75) {
    cap.pace = "rapid";
    emergence.takeoff_speed = "moderate_years";
  } else if (cap.recursive_self_improvement_rate <= 0.25) {
    cap.pace = "gradual";
    emergence.takeoff_speed = "soft_multi_decade";
    if (cap.horizon_years < 10) cap.horizon_years = 10;
  }

  if (tech.algorithmic_efficiency_gain >= 0.72) {
    tech.compute_scaling = "exponential";
  } else if (tech.algorithmic_efficiency_gain <= 0.3) {
    tech.compute_scaling = "linear";
  }

  if (conc.market_structure === "monopoly" && conc.frontier_actor_count > 2) {
    conc.frontier_actor_count = 2;
  } else if (conc.market_structure === "decentralized_mesh" && conc.frontier_actor_count < 3) {
    conc.frontier_actor_count = 3;
  }

  if (align.corrigibility === "verified_corrigible" && align.deception_risk > 0.5) {
    align.deception_risk = 0.45;
  }

  if (emergence.takeoff_speed === "soft_multi_decade" && cap.horizon_years < 10) {
    cap.horizon_years = 10;
  }

  const check = validateParameters(params);
  if (!check.valid) {
    throw new Error(`Evidence parameters failed validation: ${check.errors.join("; ")}`);
  }

  return { parameters: params, selectedSignals: selected };
}

export function deriveRegimeTags(parameters: ParameterConfig): string[] {
  const tags: string[] = [];
  const cap = parameters.ai_capability_progression;
  const align = parameters.alignment_and_control;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;
  const emg = parameters.asi_emergence;

  if (
    cap.pace === "rapid" ||
    cap.pace === "discontinuous" ||
    emg.takeoff_speed === "hard_months" ||
    emg.takeoff_speed === "acute_days"
  ) {
    tags.push("fast_takeoff_regime");
  } else {
    tags.push("gradual_transition_regime");
  }

  if (align.alignment_maturity >= 0.7 && align.deception_risk <= 0.35) {
    tags.push("high_alignment_assurance");
  } else if (align.alignment_maturity < 0.35 || align.deception_risk >= 0.65) {
    tags.push("acute_alignment_vulnerability");
  }

  if (
    gov.enforcement_capacity >= 0.65 &&
    (gov.international_coordination === "multilateral_partial" ||
      gov.international_coordination === "global_consensus")
  ) {
    tags.push("strong_global_governance");
  } else if (
    gov.regulatory_model === "laissez_faire" ||
    gov.international_coordination === "fragmented"
  ) {
    tags.push("uncoordinated_regulatory_landscape");
  }

  if (geo.race_intensity >= 0.7) {
    tags.push("intense_geopolitical_race");
  }

  if (conc.market_structure === "monopoly" || conc.market_structure === "oligopoly") {
    tags.push("concentrated_compute_power");
  } else {
    tags.push("diffused_capability_ecosystem");
  }

  return tags;
}

export function mapToScenarioSpecification(
  parameters: ParameterConfig,
  parameterSetId: string | null = null,
  generationMethod: GenerationMethod = "speculative",
  randomSeed: number | null = null
): ScenarioSpecification {
  const regimeTags = deriveRegimeTags(parameters);
  const cap = parameters.ai_capability_progression;
  const emg = parameters.asi_emergence;

  const lines = [
    `ANALYTICAL REGIME TAGS: ${regimeTags.join(", ")}`,
    "",
    "TRAJECTORY PARAMETERS:",
    ...Object.entries(parameters).map(([sectionName, sectionValues]) => {
      const formatted = Object.entries(sectionValues)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      return `- ${sectionName}: ${formatted}`;
    }),
  ];

  return {
    parameter_set_id: parameterSetId,
    generation_method: generationMethod,
    random_seed: randomSeed,
    target_horizon_years: cap.horizon_years,
    emergence_profile: {
      mode: emg.emergence_mode,
      takeoff_speed: emg.takeoff_speed,
      capability_pace: cap.pace,
      strategic_decisiveness: emg.strategic_decisiveness,
    },
    regime_tags: regimeTags,
    dimensions: parameters,
    prompt_context: lines.join("\n"),
  };
}
