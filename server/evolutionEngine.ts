import crypto from "node:crypto";
import {
  deriveRegimeTags,
  validateParameters,
} from "./parameterEngine.ts";
import { SeededRandom } from "./prng.ts";
import { generateNarrativeWithOptionalOllama } from "./scenarioEngine.ts";
import type {
  ExperimentRecord,
  ParameterConfig,
  ParameterSetRecord,
  ScenarioRecord,
  ValidationRecord,
} from "./types.ts";
import { validateScenarioWithRepair } from "./validationEngine.ts";

export type BreedingMode = "crossover_and_mutation" | "crossover_only" | "mutation_only";
export type CrossoverStrategy = "two_point_domain" | "uniform_domain" | "arithmetic_blend";
export type EvolutionObjective =
  | "balanced"
  | "max_novelty"
  | "alignment_resilience"
  | "tail_risk";

export interface GeneMutation {
  path: string;
  kind: "continuous" | "integer" | "categorical";
  from: string | number;
  to: string | number;
}

export interface FitnessBreakdown {
  composite: number;
  novelty: number;
  diversity: number;
  consistency: number;
  significance: number;
}

export interface GenerationMetric {
  generation: number;
  best_fitness: number;
  mean_fitness: number;
  mean_novelty: number;
  mean_consistency: number;
  best_regime_tags: string[];
  candidate_count: number;
}

export interface EvolutionLineageRecord {
  child_scenario_id: string;
  child_title: string;
  generation: number;
  operator: "cross_bred_and_mutated" | "cross_bred" | "mutated";
  crossover_strategy: CrossoverStrategy;
  parent_ids: string[];
  parent_titles: string[];
  inherited_from_parent_a: string[];
  inherited_from_parent_b: string[];
  blended_domains: string[];
  mutations_applied: GeneMutation[];
  repairs_applied: string[];
  fitness: FitnessBreakdown;
  regime_tags: string[];
  status: "validated" | "rejected";
}

export interface EvolvedScenarioRecord extends ScenarioRecord {
  linked_signals: [];
}

const DOMAIN_ORDER: Array<keyof ParameterConfig> = [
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
];

const UNIT_GENES: Array<[keyof ParameterConfig, string]> = [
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

const CATEGORICAL_ALLELES: Array<{
  section: keyof ParameterConfig;
  field: string;
  options: readonly string[];
}> = [
  {
    section: "ai_capability_progression",
    field: "pace",
    options: ["gradual", "steady", "rapid", "discontinuous"],
  },
  {
    section: "technological_development",
    field: "compute_scaling",
    options: ["plateauing", "linear", "exponential", "paradigm_shift"],
  },
  {
    section: "technological_development",
    field: "hardware_bottleneck",
    options: ["none", "energy", "semiconductor_supply", "memory_bandwidth"],
  },
  {
    section: "ai_architecture",
    field: "paradigm",
    options: [
      "scaled_transformers",
      "neuro_symbolic",
      "world_model_agents",
      "hybrid_collective",
      "novel_non_transformer",
    ],
  },
  {
    section: "economic_transformation",
    field: "distribution_model",
    options: [
      "market_concentrated",
      "universal_basic_income",
      "public_compute_dividends",
      "post_scarcity_commons",
    ],
  },
  {
    section: "governance_regime",
    field: "regulatory_model",
    options: [
      "laissez_faire",
      "industry_self_regulation",
      "national_licensing",
      "international_treaty",
      "compute_cap_regime",
    ],
  },
  {
    section: "governance_regime",
    field: "international_coordination",
    options: ["fragmented", "bilateral", "multilateral_partial", "global_consensus"],
  },
  {
    section: "alignment_and_control",
    field: "corrigibility",
    options: ["verified_corrigible", "conditionally_stable", "fragile", "unaligned"],
  },
  {
    section: "geopolitical_competition",
    field: "polarity",
    options: ["unipolar", "bipolar", "multipolar", "non_state_dominated"],
  },
  {
    section: "geopolitical_competition",
    field: "espionage_and_proliferation",
    options: ["contained", "moderate_leakage", "open_weights_diffusion", "uncontrolled"],
  },
  {
    section: "human_ai_relationship",
    field: "integration_mode",
    options: [
      "tool_assistance",
      "cognitive_augmentation",
      "delegated_governance",
      "marginalization",
      "symbiotic_coevolution",
    ],
  },
  {
    section: "technological_concentration",
    field: "market_structure",
    options: ["monopoly", "oligopoly", "competitive_ecosystem", "decentralized_mesh"],
  },
  {
    section: "asi_emergence",
    field: "emergence_mode",
    options: [
      "single_system_breakout",
      "distributed_collective_intelligence",
      "institutional_cyborg_network",
      "constrained_oracle_architecture",
    ],
  },
  {
    section: "asi_emergence",
    field: "takeoff_speed",
    options: ["soft_multi_decade", "moderate_years", "hard_months", "acute_days"],
  },
];

const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const CLAMP01 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;

function cloneParams(params: ParameterConfig): ParameterConfig {
  return JSON.parse(JSON.stringify(params)) as ParameterConfig;
}

function chromosomeDistance(a: ParameterConfig, b: ParameterConfig): number {
  let sq = 0;
  let dims = 0;
  for (const [section, field] of UNIT_GENES) {
    const va = Number((a[section] as Record<string, unknown>)[field] ?? 0.5);
    const vb = Number((b[section] as Record<string, unknown>)[field] ?? 0.5);
    sq += (va - vb) ** 2;
    dims += 1;
  }
  const hDiff =
    (a.ai_capability_progression.horizon_years -
      b.ai_capability_progression.horizon_years) /
    49;
  const pDiff =
    (a.economic_transformation.productivity_multiplier -
      b.economic_transformation.productivity_multiplier) /
    19;
  const fDiff =
    (a.technological_concentration.frontier_actor_count -
      b.technological_concentration.frontier_actor_count) /
    59;
  sq += hDiff ** 2 + pDiff ** 2 + fDiff ** 2;
  dims += 3;

  for (const cat of CATEGORICAL_ALLELES) {
    const va = (a[cat.section] as Record<string, unknown>)[cat.field];
    const vb = (b[cat.section] as Record<string, unknown>)[cat.field];
    if (va !== vb) sq += 0.36;
    dims += 1;
  }

  return Math.sqrt(sq / Math.max(1, dims));
}

export function repairEvolvedParameters(params: ParameterConfig): string[] {
  const repairs: string[] = [];
  const conc = params.technological_concentration;
  const align = params.alignment_and_control;
  const cap = params.ai_capability_progression;
  const emg = params.asi_emergence;
  const gov = params.governance_regime;

  if (conc.market_structure === "monopoly" && conc.frontier_actor_count > 2) {
    conc.frontier_actor_count = 2;
    repairs.push("Clamped frontier_actor_count <= 2 for monopoly market_structure");
  }
  if (conc.market_structure === "decentralized_mesh" && conc.frontier_actor_count < 3) {
    conc.frontier_actor_count = 3;
    repairs.push("Raised frontier_actor_count >= 3 for decentralized_mesh");
  }
  if (align.corrigibility === "verified_corrigible" && align.deception_risk > 0.5) {
    align.deception_risk = 0.42;
    repairs.push("Bounded deception_risk <= 0.42 for verified_corrigible");
  }
  if (emg.takeoff_speed === "soft_multi_decade" && cap.horizon_years < 10) {
    cap.horizon_years = 10;
    repairs.push("Extended horizon_years >= 10 for soft_multi_decade takeoff");
  }
  if (gov.regulatory_model === "laissez_faire" && gov.enforcement_capacity > 0.55) {
    gov.enforcement_capacity = 0.45;
    repairs.push("Bounded enforcement_capacity <= 0.45 under laissez_faire");
  }
  if (cap.pace === "discontinuous" && cap.horizon_years > 20) {
    cap.horizon_years = 14;
    repairs.push("Aligned horizon_years <= 14 with discontinuous pace");
  }

  return repairs;
}

export interface EvolutionObjectiveSpec {
  objective: EvolutionObjective;
  label: string;
  weights: {
    novelty: number;
    diversity: number;
    consistency: number;
    significance: number;
  };
  significance_formula: string;
  selection_bias_note: string;
}

export const EVOLUTION_OBJECTIVE_SPECS: Record<
  EvolutionObjective,
  EvolutionObjectiveSpec
> = {
  balanced: {
    objective: "balanced",
    label: "Balanced Frontier Search",
    weights: { novelty: 0.3, diversity: 0.25, consistency: 0.25, significance: 0.2 },
    significance_formula:
      "0.5 * decisiveness + 0.5 * min(1, 0.9 * rsi_rate + 0.4 * max(0, autonomy - alignment))",
    selection_bias_note:
      "Rewards high strategic decisiveness, fast recursive self-improvement, and capability-alignment gaps while maintaining novelty & constraint checks.",
  },
  max_novelty: {
    objective: "max_novelty",
    label: "Maximum Novelty Exploration",
    weights: { novelty: 0.48, diversity: 0.27, consistency: 0.15, significance: 0.1 },
    significance_formula:
      "0.5 * decisiveness + 0.5 * min(1, 0.9 * rsi_rate + 0.4 * max(0, autonomy - alignment))",
    selection_bias_note:
      "Heavily selects boundary outliers far from parent/archive centroids rather than central high-probability modes.",
  },
  alignment_resilience: {
    objective: "alignment_resilience",
    label: "Alignment & Oversight Resilience",
    weights: { novelty: 0.2, diversity: 0.2, consistency: 0.25, significance: 0.35 },
    significance_formula:
      "0.75 * mean(alignment_maturity, human_agency_preservation, 1 - deception_risk) + 0.25 * enforcement_capacity",
    selection_bias_note:
      "Explicitly optimizes toward high alignment maturity, high human agency, high governance enforcement, and low deception.",
  },
  tail_risk: {
    objective: "tail_risk",
    label: "Extreme Tail-Risk Discovery",
    weights: { novelty: 0.25, diversity: 0.2, consistency: 0.2, significance: 0.35 },
    significance_formula:
      "mean(decisiveness, rsi_rate, max(0, autonomy - alignment), race_intensity)",
    selection_bias_note:
      "Explicitly seeks adversarial fast-takeoff / high-race / low-alignment tail scenarios for stress testing.",
  },
};

export function evaluateChromosomeFitness(
  candidate: ParameterConfig,
  archive: ParameterConfig[],
  regimeCounts: Map<string, number>,
  objective: EvolutionObjective
): FitnessBreakdown {
  // 1. Novelty: mean distance to 3 nearest neighbors in archive
  let novelty = 0.72;
  if (archive.length > 0) {
    const distances = archive
      .map((other) => chromosomeDistance(candidate, other))
      .sort((a, b) => a - b)
      .slice(0, Math.min(3, archive.length));
    const meanDist = distances.reduce((acc, d) => acc + d, 0) / distances.length;
    novelty = CLAMP01(meanDist / 0.52);
  }

  // 2. Regime Diversity: inverse frequency of derived regime signature
  const tags = deriveRegimeTags(candidate);
  const sig = tags.join("|");
  const totalArchive = Math.max(1, archive.length);
  const seenCount = regimeCounts.get(sig) ?? 0;
  const diversity = CLAMP01(1 - seenCount / Math.max(2, totalArchive * 0.65));

  // 3. Internal Consistency: structural + soft alignment/governance coherence
  const check = validateParameters(candidate);
  let consistency = check.valid ? 1.0 : 0.35;
  consistency -= check.warnings.length * 0.1;

  const align = candidate.alignment_and_control;
  const gov = candidate.governance_regime;
  if (align.alignment_maturity >= 0.7 && align.deception_risk > 0.6) {
    consistency -= 0.15;
  }
  if (
    gov.international_coordination === "global_consensus" &&
    candidate.geopolitical_competition.race_intensity > 0.85
  ) {
    consistency -= 0.1;
  }
  consistency = CLAMP01(consistency);

  // 4. Strategic Significance tailored to objective
  const autonomyGap = Math.max(
    0,
    candidate.ai_architecture.agentic_autonomy - align.alignment_maturity
  );
  const decisiveness = candidate.asi_emergence.strategic_decisiveness;
  const rsi = candidate.ai_capability_progression.recursive_self_improvement_rate;
  const alignmentSafety =
    (align.alignment_maturity +
      candidate.human_ai_relationship.human_agency_preservation +
      (1 - align.deception_risk)) /
    3;
  const tailRisk =
    (decisiveness +
      rsi +
      autonomyGap +
      candidate.geopolitical_competition.race_intensity) /
    4;

  let significance = (decisiveness + Math.min(1, rsi * 0.9 + autonomyGap * 0.4)) / 2;
  let weights = EVOLUTION_OBJECTIVE_SPECS.balanced.weights;

  if (objective === "max_novelty") {
    weights = EVOLUTION_OBJECTIVE_SPECS.max_novelty.weights;
  } else if (objective === "alignment_resilience") {
    significance = CLAMP01(alignmentSafety * 0.75 + gov.enforcement_capacity * 0.25);
    weights = EVOLUTION_OBJECTIVE_SPECS.alignment_resilience.weights;
  } else if (objective === "tail_risk") {
    significance = CLAMP01(tailRisk);
    weights = EVOLUTION_OBJECTIVE_SPECS.tail_risk.weights;
  }

  const composite = ROUND3(
    novelty * weights.novelty +
      diversity * weights.diversity +
      consistency * weights.consistency +
      significance * weights.significance
  );

  return {
    composite,
    novelty: ROUND3(novelty),
    diversity: ROUND3(diversity),
    consistency: ROUND3(consistency),
    significance: ROUND3(CLAMP01(significance)),
  };
}

export function crossoverChromosomes(
  parentA: ParameterConfig,
  parentB: ParameterConfig,
  strategy: CrossoverStrategy,
  rng: SeededRandom
): {
  child: ParameterConfig;
  inheritedFromA: string[];
  inheritedFromB: string[];
  blendedDomains: string[];
} {
  const child = cloneParams(parentA);
  const inheritedFromA: string[] = [];
  const inheritedFromB: string[] = [];
  const blendedDomains: string[] = [];

  if (strategy === "two_point_domain") {
    const cut1 = rng.randint(1, DOMAIN_ORDER.length - 3);
    const cut2 = rng.randint(cut1 + 2, DOMAIN_ORDER.length - 1);
    for (let i = 0; i < DOMAIN_ORDER.length; i += 1) {
      const domain = DOMAIN_ORDER[i];
      if (i >= cut1 && i < cut2) {
        (child[domain] as unknown) = JSON.parse(JSON.stringify(parentB[domain]));
        inheritedFromB.push(domain);
      } else {
        inheritedFromA.push(domain);
      }
    }
  } else if (strategy === "uniform_domain") {
    for (const domain of DOMAIN_ORDER) {
      if (rng.next() < 0.5) {
        (child[domain] as unknown) = JSON.parse(JSON.stringify(parentB[domain]));
        inheritedFromB.push(domain);
      } else {
        inheritedFromA.push(domain);
      }
    }
    // Guarantee mix from both parents when at least 2 domains exist
    if (inheritedFromB.length === 0) {
      const swap = DOMAIN_ORDER[rng.randint(0, DOMAIN_ORDER.length - 1)];
      (child[swap] as unknown) = JSON.parse(JSON.stringify(parentB[swap]));
      inheritedFromB.push(swap);
      const idx = inheritedFromA.indexOf(swap);
      if (idx >= 0) inheritedFromA.splice(idx, 1);
    } else if (inheritedFromA.length === 0) {
      const swap = DOMAIN_ORDER[rng.randint(0, DOMAIN_ORDER.length - 1)];
      (child[swap] as unknown) = JSON.parse(JSON.stringify(parentA[swap]));
      inheritedFromA.push(swap);
      const idx = inheritedFromB.indexOf(swap);
      if (idx >= 0) inheritedFromB.splice(idx, 1);
    }
  } else {
    // Arithmetic continuous blend + uniform categorical inheritance
    const alpha = rng.uniform(0.32, 0.68);
    for (const domain of DOMAIN_ORDER) {
      blendedDomains.push(domain);
    }
    for (const [section, field] of UNIT_GENES) {
      const va = Number((parentA[section] as Record<string, unknown>)[field] ?? 0.5);
      const vb = Number((parentB[section] as Record<string, unknown>)[field] ?? 0.5);
      (child[section] as Record<string, number | string>)[field] = CLAMP01(
        alpha * va + (1 - alpha) * vb
      );
    }
    child.ai_capability_progression.horizon_years = Math.max(
      1,
      Math.min(
        50,
        Math.round(
          alpha * parentA.ai_capability_progression.horizon_years +
            (1 - alpha) * parentB.ai_capability_progression.horizon_years
        )
      )
    );
    child.economic_transformation.productivity_multiplier =
      Math.round(
        Math.max(
          1,
          Math.min(
            20,
            alpha * parentA.economic_transformation.productivity_multiplier +
              (1 - alpha) * parentB.economic_transformation.productivity_multiplier
          )
        ) * 100
      ) / 100;
    child.technological_concentration.frontier_actor_count = Math.max(
      1,
      Math.min(
        60,
        Math.round(
          alpha * parentA.technological_concentration.frontier_actor_count +
            (1 - alpha) * parentB.technological_concentration.frontier_actor_count
        )
      )
    );
    for (const cat of CATEGORICAL_ALLELES) {
      const fromB = rng.next() < 0.5;
      const source = fromB ? parentB : parentA;
      (child[cat.section] as Record<string, string | number>)[cat.field] = (
        source[cat.section] as Record<string, string | number>
      )[cat.field];
    }
  }

  return { child, inheritedFromA, inheritedFromB, blendedDomains };
}

export function mutateChromosome(
  params: ParameterConfig,
  mutationRate: number,
  mutationStrength: number,
  rng: SeededRandom,
  forceAtLeastOne = false
): { mutated: ParameterConfig; mutations: GeneMutation[] } {
  const mutated = cloneParams(params);
  const mutations: GeneMutation[] = [];

  for (const [section, field] of UNIT_GENES) {
    if (rng.next() < mutationRate) {
      const obj = mutated[section] as Record<string, number | string>;
      const prev = Number(obj[field]);
      const delta = rng.uniform(-mutationStrength, mutationStrength);
      const next = CLAMP01(prev + delta);
      if (Math.abs(next - prev) >= 0.005) {
        obj[field] = next;
        mutations.push({
          path: `${section}.${field}`,
          kind: "continuous",
          from: ROUND3(prev),
          to: ROUND3(next),
        });
      }
    }
  }

  if (rng.next() < mutationRate) {
    const prev = mutated.ai_capability_progression.horizon_years;
    const step = Math.max(1, Math.round(mutationStrength * 22));
    const next = Math.max(1, Math.min(50, prev + rng.randint(-step, step)));
    if (next !== prev) {
      mutated.ai_capability_progression.horizon_years = next;
      mutations.push({
        path: "ai_capability_progression.horizon_years",
        kind: "integer",
        from: prev,
        to: next,
      });
    }
  }

  if (rng.next() < mutationRate) {
    const prev = mutated.economic_transformation.productivity_multiplier;
    const delta = rng.uniform(-mutationStrength * 8, mutationStrength * 8);
    const next = Math.round(Math.max(1.1, Math.min(20, prev + delta)) * 100) / 100;
    if (Math.abs(next - prev) >= 0.05) {
      mutated.economic_transformation.productivity_multiplier = next;
      mutations.push({
        path: "economic_transformation.productivity_multiplier",
        kind: "continuous",
        from: prev,
        to: next,
      });
    }
  }

  if (rng.next() < mutationRate * 0.75) {
    const prev = mutated.technological_concentration.frontier_actor_count;
    const step = Math.max(1, Math.round(mutationStrength * 14));
    const next = Math.max(1, Math.min(60, prev + rng.randint(-step, step)));
    if (next !== prev) {
      mutated.technological_concentration.frontier_actor_count = next;
      mutations.push({
        path: "technological_concentration.frontier_actor_count",
        kind: "integer",
        from: prev,
        to: next,
      });
    }
  }

  for (const cat of CATEGORICAL_ALLELES) {
    if (rng.next() < mutationRate * 0.55) {
      const obj = mutated[cat.section] as Record<string, string | number>;
      const prev = String(obj[cat.field]);
      const alts = cat.options.filter((opt) => opt !== prev);
      if (alts.length > 0) {
        const next = rng.choice(alts);
        obj[cat.field] = next;
        mutations.push({
          path: `${cat.section}.${cat.field}`,
          kind: "categorical",
          from: prev,
          to: next,
        });
      }
    }
  }

  if (forceAtLeastOne && mutations.length === 0) {
    const [section, field] = rng.choice(UNIT_GENES);
    const obj = mutated[section] as Record<string, number | string>;
    const prev = Number(obj[field]);
    const sign = prev > 0.7 ? -1 : prev < 0.3 ? 1 : rng.next() < 0.5 ? 1 : -1;
    const next = CLAMP01(prev + sign * Math.max(0.08, mutationStrength * 0.8));
    obj[field] = next;
    mutations.push({
      path: `${section}.${field}`,
      kind: "continuous",
      from: ROUND3(prev),
      to: ROUND3(next),
    });
  }

  return { mutated, mutations };
}

interface CandidateIndividual {
  parameters: ParameterConfig;
  generation: number;
  seed: number;
  operator: "elite" | "cross_bred_and_mutated" | "cross_bred" | "mutated";
  parentIds: string[];
  parentTitles: string[];
  inheritedFromA: string[];
  inheritedFromB: string[];
  blendedDomains: string[];
  mutationsApplied: GeneMutation[];
  repairsApplied: string[];
  fitness: FitnessBreakdown;
}

export async function runEvolutionPipeline(input: {
  experiment_name?: string;
  description?: string | null;
  parent_scenarios: ScenarioRecord[];
  archive_scenarios?: ScenarioRecord[];
  generations?: number;
  population_size?: number;
  offspring_count?: number;
  breeding_mode?: BreedingMode;
  crossover_strategy?: CrossoverStrategy;
  objective?: EvolutionObjective;
  mutation_rate?: number;
  mutation_strength?: number;
  random_seed?: number | null;
  use_ollama?: boolean;
  model?: string;
}): Promise<{
  experiment: ExperimentRecord;
  parameterSets: ParameterSetRecord[];
  scenarios: EvolvedScenarioRecord[];
  validationRecords: ValidationRecord[];
  generation_history: GenerationMetric[];
  lineage: EvolutionLineageRecord[];
  validated: number;
  rejected: number;
}> {
  if (!Array.isArray(input.parent_scenarios) || input.parent_scenarios.length < 1) {
    throw new Error("Select at least 1 parent scenario to run evolution.");
  }

  const breedingMode: BreedingMode = input.breeding_mode ?? "crossover_and_mutation";
  if (breedingMode !== "mutation_only" && input.parent_scenarios.length < 2) {
    throw new Error("Cross-breeding requires at least 2 parent scenarios.");
  }

  const crossoverStrategy: CrossoverStrategy =
    input.crossover_strategy ?? "two_point_domain";
  const objective: EvolutionObjective = input.objective ?? "balanced";
  const generations = Math.max(1, Math.min(5, Math.trunc(input.generations ?? 3)));
  const populationSize = Math.max(
    4,
    Math.min(12, Math.trunc(input.population_size ?? 8))
  );
  const offspringCount = Math.max(
    1,
    Math.min(8, Math.trunc(input.offspring_count ?? 4))
  );
  const mutationRate = Math.max(0.05, Math.min(0.85, input.mutation_rate ?? 0.25));
  const mutationStrength = Math.max(
    0.05,
    Math.min(0.45, input.mutation_strength ?? 0.18)
  );
  const baseSeed =
    typeof input.random_seed === "number" ? Math.trunc(input.random_seed) : 700;

  const rng = new SeededRandom(baseSeed);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const defaultName = `Evolution ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const experimentId = crypto.randomUUID();
  const startedAt = now.toISOString();

  const archivePool = (input.archive_scenarios ?? input.parent_scenarios).map(
    (s) => s.structured_data
  );
  const regimeCounts = new Map<string, number>();
  for (const p of archivePool) {
    const key = deriveRegimeTags(p).join("|");
    regimeCounts.set(key, (regimeCounts.get(key) ?? 0) + 1);
  }

  // Initialize Gen 0 from user-selected parent scenarios
  let population: CandidateIndividual[] = input.parent_scenarios.map((sc, idx) => {
    const params = cloneParams(sc.structured_data);
    return {
      parameters: params,
      generation: 0,
      seed: baseSeed + idx,
      operator: "elite",
      parentIds: [sc.id],
      parentTitles: [sc.title],
      inheritedFromA: DOMAIN_ORDER.map(String),
      inheritedFromB: [],
      blendedDomains: [],
      mutationsApplied: [],
      repairsApplied: [],
      fitness: evaluateChromosomeFitness(params, archivePool, regimeCounts, objective),
    };
  });

  const generationHistory: GenerationMetric[] = [];
  const allOffspringArchive: CandidateIndividual[] = [];

  const tournamentPick = (pool: CandidateIndividual[]): CandidateIndividual => {
    const k = Math.min(3, pool.length);
    let best = pool[rng.randint(0, pool.length - 1)];
    for (let i = 1; i < k; i += 1) {
      const challenger = pool[rng.randint(0, pool.length - 1)];
      if (challenger.fitness.composite > best.fitness.composite) {
        best = challenger;
      }
    }
    return best;
  };

  for (let gen = 1; gen <= generations; gen += 1) {
    const sortedPrev = [...population].sort(
      (a, b) => b.fitness.composite - a.fitness.composite
    );
    const nextPop: CandidateIndividual[] = [];

    // Keep top 2 elites in working pool (unless Gen 1 needs strictly new children later)
    const eliteKeep = Math.min(2, sortedPrev.length);
    for (let e = 0; e < eliteKeep && nextPop.length < populationSize; e += 1) {
      nextPop.push(sortedPrev[e]);
    }

    let slotIdx = 0;
    while (nextPop.length < populationSize) {
      const childSeed = baseSeed + gen * 100 + slotIdx;
      slotIdx += 1;

      const parentA = tournamentPick(sortedPrev);
      let candidateParams: ParameterConfig;
      let parentIds = [parentA.parentIds[0] ?? "seed"];
      let parentTitles = [parentA.parentTitles[0] ?? "Parent"];
      let inheritedFromA: string[] = [];
      let inheritedFromB: string[] = [];
      let blendedDomains: string[] = [];
      let operator: CandidateIndividual["operator"] = "mutated";

      if (breedingMode !== "mutation_only" && sortedPrev.length >= 2) {
        let parentB = tournamentPick(sortedPrev);
        let tries = 0;
        while (parentB === parentA && tries < 6) {
          parentB = sortedPrev[rng.randint(0, sortedPrev.length - 1)];
          tries += 1;
        }
        if (parentB === parentA) {
          parentB = sortedPrev.find((p) => p !== parentA) ?? sortedPrev[0];
        }

        const cross = crossoverChromosomes(
          parentA.parameters,
          parentB.parameters,
          crossoverStrategy,
          rng
        );
        candidateParams = cross.child;
        inheritedFromA = cross.inheritedFromA;
        inheritedFromB = cross.inheritedFromB;
        blendedDomains = cross.blendedDomains;
        parentIds = [
          ...new Set([
            ...(parentA.parentIds.slice(0, 1)),
            ...(parentB.parentIds.slice(0, 1)),
          ]),
        ];
        parentTitles = [
          ...new Set([
            ...(parentA.parentTitles.slice(0, 1)),
            ...(parentB.parentTitles.slice(0, 1)),
          ]),
        ];
        operator =
          breedingMode === "crossover_only" ? "cross_bred" : "cross_bred_and_mutated";
      } else {
        candidateParams = cloneParams(parentA.parameters);
        inheritedFromA = DOMAIN_ORDER.map(String);
        operator = "mutated";
      }

      let mutationsApplied: GeneMutation[] = [];
      if (breedingMode !== "crossover_only") {
        const mut = mutateChromosome(
          candidateParams,
          mutationRate,
          mutationStrength,
          rng,
          breedingMode === "mutation_only"
        );
        candidateParams = mut.mutated;
        mutationsApplied = mut.mutations;
      }

      const repairsApplied = repairEvolvedParameters(candidateParams);
      const fitness = evaluateChromosomeFitness(
        candidateParams,
        [...archivePool, ...nextPop.map((x) => x.parameters)],
        regimeCounts,
        objective
      );

      const child: CandidateIndividual = {
        parameters: candidateParams,
        generation: gen,
        seed: childSeed,
        operator,
        parentIds,
        parentTitles,
        inheritedFromA,
        inheritedFromB,
        blendedDomains,
        mutationsApplied,
        repairsApplied,
        fitness,
      };
      nextPop.push(child);
      allOffspringArchive.push(child);
    }

    population = nextPop;

    const genOnly = population.filter((c) => c.generation === gen);
    const metricsPool = genOnly.length > 0 ? genOnly : population;
    const sortedGen = [...metricsPool].sort(
      (a, b) => b.fitness.composite - a.fitness.composite
    );
    const meanFit =
      metricsPool.reduce((acc, c) => acc + c.fitness.composite, 0) / metricsPool.length;
    const meanNov =
      metricsPool.reduce((acc, c) => acc + c.fitness.novelty, 0) / metricsPool.length;
    const meanCons =
      metricsPool.reduce((acc, c) => acc + c.fitness.consistency, 0) / metricsPool.length;

    generationHistory.push({
      generation: gen,
      best_fitness: sortedGen[0]?.fitness.composite ?? 0,
      mean_fitness: ROUND3(meanFit),
      mean_novelty: ROUND3(meanNov),
      mean_consistency: ROUND3(meanCons),
      best_regime_tags: sortedGen[0]
        ? deriveRegimeTags(sortedGen[0].parameters)
        : [],
      candidate_count: metricsPool.length,
    });
  }

  // Pick top distinct evolved offspring (prefer latest generation, fill from archive if needed)
  const sortedOffspring = [...allOffspringArchive].sort((a, b) => {
    if (b.generation !== a.generation) return b.generation - a.generation;
    return b.fitness.composite - a.fitness.composite;
  });

  const selectedOffspring: CandidateIndividual[] = [];
  const seenSignatures = new Set<string>();
  for (const cand of sortedOffspring) {
    if (selectedOffspring.length >= offspringCount) break;
    const sig = JSON.stringify(cand.parameters);
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    selectedOffspring.push(cand);
  }

  const parameterSets: ParameterSetRecord[] = [];
  const scenarios: EvolvedScenarioRecord[] = [];
  const validationRecords: ValidationRecord[] = [];
  const lineage: EvolutionLineageRecord[] = [];
  let validated = 0;
  let rejected = 0;

  for (let i = 0; i < selectedOffspring.length; i += 1) {
    const child = selectedOffspring[i];
    const paramSetId = crypto.randomUUID();
    const psNow = new Date().toISOString();

    const paramSet: ParameterSetRecord = {
      id: paramSetId,
      experiment_id: experimentId,
      generation_method: "genetic",
      parameters: child.parameters,
      generation_metadata: {
        generator_class: "GeneticEvolutionEngine",
        generator_version: "1.0.0",
        generation: child.generation,
        operator: child.operator,
        breeding_mode: breedingMode,
        crossover_strategy: crossoverStrategy,
        objective,
        parent_scenario_ids: child.parentIds,
        parent_titles: child.parentTitles,
        inherited_from_parent_a: child.inheritedFromA,
        inherited_from_parent_b: child.inheritedFromB,
        blended_domains: child.blendedDomains,
        mutations_applied: child.mutationsApplied,
        repairs_applied: child.repairsApplied,
        fitness: child.fitness,
        random_seed: child.seed,
        index: i,
      },
      random_seed: child.seed,
      created_at: psNow,
    };
    parameterSets.push(paramSet);

    const { payload, modelUsed } = await generateNarrativeWithOptionalOllama(
      child.parameters,
      paramSetId,
      "genetic",
      child.seed,
      Boolean(input.use_ollama),
      input.model || "qwen2.5:3b"
    );

    const validation = validateScenarioWithRepair(payload, child.parameters);
    const finalScenario = validation.finalPayload;
    const scNow = new Date().toISOString();
    const scenarioId = crypto.randomUUID();

    const narrativeText = [
      `CATALYST: ${finalScenario.narrative_arcs.catalyst}`,
      `ACCELERATION: ${finalScenario.narrative_arcs.acceleration}`,
      `INFLECTION_POINT: ${finalScenario.narrative_arcs.inflection_point}`,
      `STABILIZATION: ${finalScenario.narrative_arcs.stabilization}`,
    ].join("\n\n");

    const scenarioStatus = validation.passed ? "validated" : "rejected";
    if (scenarioStatus === "validated") validated += 1;
    else rejected += 1;

    const scenario: EvolvedScenarioRecord = {
      id: scenarioId,
      experiment_id: experimentId,
      parameter_set_id: paramSetId,
      title: finalScenario.title,
      summary: finalScenario.executive_summary,
      narrative: narrativeText,
      structured_data: child.parameters,
      assembled_data: {
        scenario: finalScenario,
        provenance: {
          generator_class: "GeneticEvolutionEngine",
          generator_version: "1.0.0",
          random_seed: child.seed,
          generation: child.generation,
          operator: child.operator,
          breeding_mode: breedingMode,
          crossover_strategy: crossoverStrategy,
          objective,
          parent_scenario_ids: child.parentIds,
          parent_titles: child.parentTitles,
          inherited_from_parent_a: child.inheritedFromA,
          inherited_from_parent_b: child.inheritedFromB,
          blended_domains: child.blendedDomains,
          mutations_applied: child.mutationsApplied,
          parameter_repairs: child.repairsApplied,
          fitness: child.fitness,
        },
        correction_attempts: 0,
        validation: {
          passed: validation.passed,
          termination_reason: validation.terminationReason,
          iterations: validation.reports.length,
          repairs_applied: validation.repairsApplied,
        },
      },
      generation_method: "genetic",
      model_name: modelUsed,
      model_version: "latest",
      prompt_version: "v1.1",
      schema_version: "0.1.0",
      random_seed: child.seed,
      parent_scenario_ids: child.parentIds,
      status: scenarioStatus,
      created_at: scNow,
      updated_at: scNow,
      validated_at: validation.passed ? scNow : null,
      linked_signals: [],
    };
    scenarios.push(scenario);

    lineage.push({
      child_scenario_id: scenarioId,
      child_title: scenario.title,
      generation: child.generation,
      operator: child.operator === "elite" ? "mutated" : child.operator,
      crossover_strategy: crossoverStrategy,
      parent_ids: child.parentIds,
      parent_titles: child.parentTitles,
      inherited_from_parent_a: child.inheritedFromA,
      inherited_from_parent_b: child.inheritedFromB,
      blended_domains: child.blendedDomains,
      mutations_applied: child.mutationsApplied,
      repairs_applied: child.repairsApplied,
      fitness: child.fitness,
      regime_tags: finalScenario.regime_tags,
      status: scenarioStatus,
    });

    for (const report of validation.reports) {
      for (const vr of report.results) {
        validationRecords.push({
          id: crypto.randomUUID(),
          scenario_id: scenarioId,
          validation_stage: vr.stage,
          validator_name: vr.validator_name,
          passed: vr.passed,
          errors: vr.errors.slice(0, 20),
          warnings: vr.warnings.slice(0, 20),
          correction_iteration: report.iteration,
          execution_metadata: {
            duration_seconds: vr.duration_seconds,
          },
          created_at: scNow,
        });
      }
    }
  }

  const completedAt = new Date().toISOString();
  const experiment: ExperimentRecord = {
    id: experimentId,
    name: input.experiment_name?.trim() || defaultName,
    description:
      input.description?.trim() ||
      `Evolutionary run (${breedingMode}, ${crossoverStrategy}, ${generations} gen, obj=${objective})`,
    generation_method: "genetic",
    status: "completed",
    configuration: {
      generations,
      population_size: populationSize,
      offspring_count: offspringCount,
      breeding_mode: breedingMode,
      crossover_strategy: crossoverStrategy,
      objective,
      mutation_rate: mutationRate,
      mutation_strength: mutationStrength,
      parent_ids: input.parent_scenarios.map((s) => s.id),
    },
    random_seed: baseSeed,
    created_at: startedAt,
    updated_at: completedAt,
    started_at: startedAt,
    completed_at: completedAt,
  };

  return {
    experiment,
    parameterSets,
    scenarios,
    validationRecords,
    generation_history: generationHistory,
    lineage,
    validated,
    rejected,
  };
}
