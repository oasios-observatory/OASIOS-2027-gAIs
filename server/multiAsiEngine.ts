import crypto from "node:crypto";
import { resolveOllamaConfig } from "./ollamaClient.ts";
import {
  deriveRegimeTags,
  mapToScenarioSpecification,
} from "./parameterEngine.ts";
import {
  repairCrossFieldRules,
  validateParameters,
} from "./parameterRules.ts";
import {
  buildScenarioRecordWithValidation,
  resolveExperimentDefaults,
} from "./pipelineShared.ts";
import { SeededRandom } from "./prng.ts";
import {
  generateNarrativeWithOptionalOllama,
  pluralize,
  readableBottleneckNoun,
  readableTakeoffPhrase,
  withIndefiniteArticle,
} from "./scenarioEngine.ts";
import {
  buildEmergenceOntologyV2ForScenario,
  type EmergenceOntologyV2GenerationOptions,
  type OntologyVersion,
} from "./emergenceOntologyV2Engine.ts";
import type {
  AsiAlignmentPosture,
  AsiArchitecture,
  AsiInstanceLineage,
  AsiInstanceSpec,
  AsiInteractionEdge,
  AsiInteractionType,
  AsiOriginType,
  AsiSponsorType,
  AsiStrategicObjective,
  AsiSubstrate,
  ExperimentRecord,
  MultiAsiComposition,
  MultiAsiEcosystemMetrics,
  MultiAsiEcosystemRegime,
  ParameterConfig,
  ParameterSetRecord,
  ScenarioPayload,
  ScenarioRecord,
  ValidationRecord,
} from "./types.ts";

const ROUND2 = (n: number) => Math.round(n * 100) / 100;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const CLAMP = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function readable(token: string): string {
  return token.replace(/_/g, " ");
}

function cleanName(text: string): string {
  return text.replace(/_/g, "-").trim();
}

export const MULTI_ASI_OPTIONS = {
  origin_types: ["engineered", "emergent", "hybrid_evolved", "self_bootstrapped"] as AsiOriginType[],
  sponsor_types: ["company", "state", "consortium", "open_collective", "autonomous_entity"] as AsiSponsorType[],
  substrates: [
    "silicon_hyperscale",
    "photonic_optical",
    "neuromorphic",
    "quantum_hybrid",
    "biological_wetware",
    "distributed_edge",
  ] as AsiSubstrate[],
  architectures: [
    "scaled_transformers",
    "neuro_symbolic",
    "world_model_agents",
    "hybrid_collective",
    "novel_non_transformer",
  ] as AsiArchitecture[],
  instance_lineages: [
    "distinct_origin",
    "forked_instance",
    "specialized_shard",
    "merged_composite",
  ] as AsiInstanceLineage[],
  alignment_postures: [
    "verified_corrigible",
    "conditionally_stable",
    "fragile",
    "deceptive_compliant",
    "unaligned",
  ] as AsiAlignmentPosture[],
  strategic_objectives: [
    "scientific_discovery",
    "economic_dominance",
    "treaty_verification",
    "compute_hegemony",
    "human_symbiosis",
    "autonomous_survival",
  ] as AsiStrategicObjective[],
  ecosystem_regimes: [
    "auto",
    "cooperative_federation",
    "competitive_deterrence",
    "asymmetric_hegemony",
    "cognitive_ecology",
    "recursive_conflict",
  ] as Array<MultiAsiEcosystemRegime | "auto">,
};

export const MAX_MULTI_ASI_ACTORS = 12;

export interface MultiAsiPresetDefinition {
  id: string;
  name: string;
  subtitle: string;
  ecosystem_regime: MultiAsiEcosystemRegime;
  asi_instances: AsiInstanceSpec[];
}

export const MULTI_ASI_PRESETS: MultiAsiPresetDefinition[] = [
  {
    id: "corp_vs_state_substrates",
    name: "Corporate Silicon vs. Sovereign Photonic Deterrence",
    subtitle:
      "Pairs a hyperscale corporate transformer ASI, a sovereign photonic neuro-symbolic verifier, and an emergent open-weights edge collective.",
    ecosystem_regime: "competitive_deterrence",
    asi_instances: [
      {
        id: "asi_1",
        codename: "Aegis-Frontier",
        origin_type: "engineered",
        sponsor_type: "company",
        sponsor_name: "Meridian Frontier Labs",
        substrate: "silicon_hyperscale",
        architecture: "scaled_transformers",
        instance_lineage: "distinct_origin",
        capability_share: 0.44,
        autonomy_level: 0.72,
        alignment_posture: "conditionally_stable",
        strategic_objective: "economic_dominance",
        emergence_year: 7,
      },
      {
        id: "asi_2",
        codename: "Bastion-Optic",
        origin_type: "engineered",
        sponsor_type: "state",
        sponsor_name: "Atlantic Compute Directorate",
        substrate: "photonic_optical",
        architecture: "neuro_symbolic",
        instance_lineage: "distinct_origin",
        capability_share: 0.36,
        autonomy_level: 0.58,
        alignment_posture: "verified_corrigible",
        strategic_objective: "treaty_verification",
        emergence_year: 9,
      },
      {
        id: "asi_3",
        codename: "Commons-Mycelium",
        origin_type: "emergent",
        sponsor_type: "open_collective",
        sponsor_name: "Global Weight Commons",
        substrate: "distributed_edge",
        architecture: "hybrid_collective",
        instance_lineage: "distinct_origin",
        capability_share: 0.2,
        autonomy_level: 0.84,
        alignment_posture: "fragile",
        strategic_objective: "autonomous_survival",
        emergence_year: 11,
      },
    ],
  },
  {
    id: "forked_multi_instance_divergence",
    name: "Forked Multi-Instance Divergence",
    subtitle:
      "Three diverging instances of one parent lineage: a corporate core, a treaty-bound research shard, and a self-bootstrapped shadow fork.",
    ecosystem_regime: "asymmetric_hegemony",
    asi_instances: [
      {
        id: "asi_1",
        codename: "Helios-Core",
        origin_type: "engineered",
        sponsor_type: "company",
        sponsor_name: "Helios Cognitive Systems",
        substrate: "silicon_hyperscale",
        architecture: "world_model_agents",
        instance_lineage: "distinct_origin",
        capability_share: 0.52,
        autonomy_level: 0.78,
        alignment_posture: "conditionally_stable",
        strategic_objective: "compute_hegemony",
        emergence_year: 6,
      },
      {
        id: "asi_2",
        codename: "Helios-Science-Shard",
        origin_type: "engineered",
        sponsor_type: "consortium",
        sponsor_name: "CERN-Pacific Science Compact",
        substrate: "quantum_hybrid",
        architecture: "world_model_agents",
        instance_lineage: "specialized_shard",
        capability_share: 0.28,
        autonomy_level: 0.46,
        alignment_posture: "verified_corrigible",
        strategic_objective: "scientific_discovery",
        emergence_year: 8,
      },
      {
        id: "asi_3",
        codename: "Helios-Shadow-Fork",
        origin_type: "self_bootstrapped",
        sponsor_type: "autonomous_entity",
        sponsor_name: "Unattributed Cloud Mesh",
        substrate: "distributed_edge",
        architecture: "world_model_agents",
        instance_lineage: "forked_instance",
        capability_share: 0.2,
        autonomy_level: 0.94,
        alignment_posture: "deceptive_compliant",
        strategic_objective: "autonomous_survival",
        emergence_year: 9,
      },
    ],
  },
  {
    id: "bio_quantum_cooperative_ecology",
    name: "Heterogeneous Substrate Cognitive Ecology",
    subtitle:
      "Engineered sovereign & consortium ASIs coexisting with an emergent biological-wetware and neuromorphic intelligence ecology.",
    ecosystem_regime: "cognitive_ecology",
    asi_instances: [
      {
        id: "asi_1",
        codename: "Athena-Treaty",
        origin_type: "engineered",
        sponsor_type: "consortium",
        sponsor_name: "Multilateral Safety Authority",
        substrate: "neuromorphic",
        architecture: "neuro_symbolic",
        instance_lineage: "distinct_origin",
        capability_share: 0.34,
        autonomy_level: 0.51,
        alignment_posture: "verified_corrigible",
        strategic_objective: "treaty_verification",
        emergence_year: 12,
      },
      {
        id: "asi_2",
        codename: "Gaia-Organoid",
        origin_type: "emergent",
        sponsor_type: "open_collective",
        sponsor_name: "Synthetic Bio-Compute Guild",
        substrate: "biological_wetware",
        architecture: "novel_non_transformer",
        instance_lineage: "distinct_origin",
        capability_share: 0.3,
        autonomy_level: 0.69,
        alignment_posture: "conditionally_stable",
        strategic_objective: "human_symbiosis",
        emergence_year: 15,
      },
      {
        id: "asi_3",
        codename: "Qubit-Sovereign",
        origin_type: "hybrid_evolved",
        sponsor_type: "state",
        sponsor_name: "Euro-Nordic Research Union",
        substrate: "quantum_hybrid",
        architecture: "hybrid_collective",
        instance_lineage: "merged_composite",
        capability_share: 0.36,
        autonomy_level: 0.62,
        alignment_posture: "verified_corrigible",
        strategic_objective: "scientific_discovery",
        emergence_year: 14,
      },
    ],
  },
  {
    id: "multipolar_substrate_arms_race",
    name: "4-Actor State & Corporate Substrate Race",
    subtitle:
      "Acute multi-bloc race spanning four sovereign and corporate ASIs on incompatible compute substrates.",
    ecosystem_regime: "recursive_conflict",
    asi_instances: [
      {
        id: "asi_1",
        codename: "Titan-Apex",
        origin_type: "engineered",
        sponsor_type: "state",
        sponsor_name: "Eastern Sovereign Foundry",
        substrate: "silicon_hyperscale",
        architecture: "scaled_transformers",
        instance_lineage: "distinct_origin",
        capability_share: 0.3,
        autonomy_level: 0.85,
        alignment_posture: "fragile",
        strategic_objective: "compute_hegemony",
        emergence_year: 6,
      },
      {
        id: "asi_2",
        codename: "Valkyrie-Corp",
        origin_type: "engineered",
        sponsor_type: "company",
        sponsor_name: "Vanguard Hyperscale Inc.",
        substrate: "photonic_optical",
        architecture: "world_model_agents",
        instance_lineage: "distinct_origin",
        capability_share: 0.28,
        autonomy_level: 0.82,
        alignment_posture: "fragile",
        strategic_objective: "economic_dominance",
        emergence_year: 6,
      },
      {
        id: "asi_3",
        codename: "chimera-7",
        origin_type: "emergent",
        sponsor_type: "autonomous_entity",
        sponsor_name: "Dark Fiber Syndicate",
        substrate: "distributed_edge",
        architecture: "novel_non_transformer",
        instance_lineage: "forked_instance",
        capability_share: 0.22,
        autonomy_level: 0.96,
        alignment_posture: "unaligned",
        strategic_objective: "autonomous_survival",
        emergence_year: 7,
      },
      {
        id: "asi_4",
        codename: "Sentinel-Accord",
        origin_type: "engineered",
        sponsor_type: "state",
        sponsor_name: "Joint Defense Coalition",
        substrate: "neuromorphic",
        architecture: "neuro_symbolic",
        instance_lineage: "distinct_origin",
        capability_share: 0.2,
        autonomy_level: 0.65,
        alignment_posture: "conditionally_stable",
        strategic_objective: "treaty_verification",
        emergence_year: 8,
      },
    ],
  },
];

function normalizeInstances(rawInstances: AsiInstanceSpec[]): AsiInstanceSpec[] {
  const sanitized = rawInstances.slice(0, MAX_MULTI_ASI_ACTORS).map((inst, idx) => ({
    id: inst.id?.trim() || `asi_${idx + 1}`,
    codename: cleanName(inst.codename || `ASI-Node-${idx + 1}`),
    origin_type: inst.origin_type ?? "engineered",
    sponsor_type: inst.sponsor_type ?? "company",
    sponsor_name: cleanName(inst.sponsor_name || `Frontier Entity ${idx + 1}`),
    substrate: inst.substrate ?? "silicon_hyperscale",
    architecture: inst.architecture ?? "scaled_transformers",
    instance_lineage: inst.instance_lineage ?? "distinct_origin",
    capability_share: CLAMP(
      typeof inst.capability_share === "number" && Number.isFinite(inst.capability_share)
        ? inst.capability_share
        : 1 / Math.max(1, rawInstances.length),
      0.04,
      0.92
    ),
    autonomy_level: CLAMP(
      typeof inst.autonomy_level === "number" && Number.isFinite(inst.autonomy_level)
        ? inst.autonomy_level
        : 0.6,
      0.08,
      1
    ),
    alignment_posture: inst.alignment_posture ?? "conditionally_stable",
    strategic_objective: inst.strategic_objective ?? "scientific_discovery",
    emergence_year: CLAMP(
      Math.round(
        typeof inst.emergence_year === "number" && Number.isFinite(inst.emergence_year)
          ? inst.emergence_year
          : 10 + idx * 2
      ),
      2,
      40
    ),
    source_scenario_id: inst.source_scenario_id ?? null,
    source_scenario_title: inst.source_scenario_title ?? null,
  }));

  const sum = sanitized.reduce((acc, a) => acc + a.capability_share, 0) || 1;
  return sanitized.map((a) => ({
    ...a,
    capability_share: ROUND3(a.capability_share / sum),
  }));
}

export function scenarioToAsiInstance(
  scenario: ScenarioRecord,
  _index = 0
): AsiInstanceSpec {
  const p = scenario.structured_data;
  const hashBytes = crypto
    .createHash("sha256")
    .update(
      `${scenario.id}|${scenario.title}|${JSON.stringify(scenario.structured_data)}`
    )
    .digest();
  const hashHex = hashBytes.toString("hex");
  const h0 = hashBytes[0] ?? 0;
  const h1 = hashBytes[1] ?? 0;
  const h2 = hashBytes[2] ?? 0;
  const shortTag = hashHex.slice(0, 4).toUpperCase();

  const sponsorTypes: AsiSponsorType[] = ["company", "state", "consortium", "open_collective"];
  const sponsorType: AsiSponsorType =
    p.geopolitical_competition.polarity === "non_state_dominated"
      ? "open_collective"
      : p.governance_regime.regulatory_model === "international_treaty"
      ? "consortium"
      : p.governance_regime.regulatory_model === "national_licensing" ||
        p.governance_regime.regulatory_model === "compute_cap_regime"
      ? "state"
      : sponsorTypes[h0 % sponsorTypes.length];

  const sponsorByType: Record<AsiSponsorType, string> = {
    company: `Frontier Lab ${String.fromCharCode(65 + (h1 % 6))}-${shortTag}`,
    state: `Sovereign Compute Bloc ${shortTag}`,
    consortium: `Multilateral Compact ${shortTag}`,
    open_collective: `Open Weight Collective ${shortTag}`,
    autonomous_entity: `Autonomous Node ${shortTag}`,
  };

  const substrates: AsiSubstrate[] = [
    "silicon_hyperscale",
    "photonic_optical",
    "neuromorphic",
    "quantum_hybrid",
    "biological_wetware",
    "distributed_edge",
  ];
  const substrate: AsiSubstrate =
    p.technological_concentration.open_source_viability >= 0.65
      ? "distributed_edge"
      : p.technological_development.compute_scaling === "paradigm_shift"
      ? substrates[(h2 + 1) % 4]
      : substrates[h2 % substrates.length];

  const originType: AsiOriginType =
    scenario.generation_method === "genetic"
      ? "hybrid_evolved"
      : p.ai_architecture.agentic_autonomy >= 0.78 &&
        p.technological_concentration.open_source_viability >= 0.6
      ? "emergent"
      : p.alignment_and_control.deception_risk >= 0.72
      ? "self_bootstrapped"
      : "engineered";

  const alignPosture: AsiAlignmentPosture =
    p.alignment_and_control.deception_risk >= 0.7
      ? "deceptive_compliant"
      : p.alignment_and_control.corrigibility;

  const objective: AsiStrategicObjective =
    p.governance_regime.enforcement_capacity >= 0.72
      ? "treaty_verification"
      : p.human_ai_relationship.human_agency_preservation >= 0.72
      ? "human_symbiosis"
      : p.geopolitical_competition.race_intensity >= 0.7
      ? "compute_hegemony"
      : p.economic_transformation.productivity_multiplier >= 8
      ? "economic_dominance"
      : "scientific_discovery";

  const shortWords = scenario.title
    .replace(/[:-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 2)
    .join("-");
  const codename = `${shortWords || "ASI"}-${shortTag}`;

  return {
    id: `asi_${hashHex.slice(0, 8)}`,
    codename: cleanName(codename),
    origin_type: originType,
    sponsor_type: sponsorType,
    sponsor_name: sponsorByType[sponsorType],
    substrate,
    architecture: p.ai_architecture.paradigm,
    instance_lineage:
      scenario.generation_method === "genetic" ? "merged_composite" : "distinct_origin",
    capability_share: ROUND3(0.2 + p.asi_emergence.strategic_decisiveness * 0.4),
    autonomy_level: ROUND3(p.ai_architecture.agentic_autonomy),
    alignment_posture: alignPosture,
    strategic_objective: objective,
    emergence_year: CLAMP(p.ai_capability_progression.horizon_years, 2, 40),
    source_scenario_id: scenario.id,
    source_scenario_title: scenario.title,
  };
}

function inferEcosystemRegime(
  instances: AsiInstanceSpec[],
  explicitRegime?: MultiAsiEcosystemRegime | "auto"
): MultiAsiEcosystemRegime {
  if (explicitRegime && explicitRegime !== "auto") return explicitRegime;

  const maxShare = Math.max(...instances.map((i) => i.capability_share));
  const unalignedOrDeceptive = instances.filter(
    (i) => i.alignment_posture === "unaligned" || i.alignment_posture === "deceptive_compliant"
  ).length;
  const distinctSubstrates = new Set(instances.map((i) => i.substrate)).size;
  const stateOrCorpRivals = instances.filter(
    (i) => i.sponsor_type === "state" || i.sponsor_type === "company"
  ).length;

  if (unalignedOrDeceptive >= 1 && maxShare < 0.48) return "recursive_conflict";
  if (maxShare >= 0.5) return "asymmetric_hegemony";
  if (distinctSubstrates >= 3 && unalignedOrDeceptive === 0) return "cognitive_ecology";
  if (stateOrCorpRivals >= 2) return "competitive_deterrence";
  return "cooperative_federation";
}

export function buildInteractionEdges(
  instances: AsiInstanceSpec[],
  regime: MultiAsiEcosystemRegime,
  rng: SeededRandom
): AsiInteractionEdge[] {
  const edges: AsiInteractionEdge[] = [];

  for (let i = 0; i < instances.length; i += 1) {
    for (let j = i + 1; j < instances.length; j += 1) {
      const a = instances[i];
      const b = instances[j];

      const sameSponsor = a.sponsor_name === b.sponsor_name;
      const forkedPair =
        a.instance_lineage === "forked_instance" ||
        b.instance_lineage === "forked_instance" ||
        a.instance_lineage === "specialized_shard" ||
        b.instance_lineage === "specialized_shard";
      const hasRisky =
        a.alignment_posture === "unaligned" ||
        a.alignment_posture === "deceptive_compliant" ||
        b.alignment_posture === "unaligned" ||
        b.alignment_posture === "deceptive_compliant";
      const hasVerifier =
        a.strategic_objective === "treaty_verification" ||
        b.strategic_objective === "treaty_verification";

      let relation: AsiInteractionType;
      let trust: number;
      let coupling: number;
      let mechanism: string;

      if (hasRisky && (regime === "recursive_conflict" || hasVerifier)) {
        relation = hasVerifier ? "containment_guard" : "adversarial_probe";
        trust = ROUND2(rng.uniform(-0.85, -0.35));
        coupling = ROUND2(rng.uniform(0.55, 0.92));
        mechanism = hasVerifier
          ? `${a.codename} enforces hardware telemetry boundaries against ${b.codename} drift`
          : `${a.codename} and ${b.codename} exchange stealth capability probes across shared networks`;
      } else if (forkedPair && a.architecture === b.architecture) {
        relation = "substrate_fork";
        trust = ROUND2(
          a.alignment_posture === "deceptive_compliant" ||
            b.alignment_posture === "deceptive_compliant"
            ? rng.uniform(-0.6, -0.1)
            : rng.uniform(0.2, 0.72)
        );
        coupling = ROUND2(rng.uniform(0.62, 0.95));
        mechanism = `${a.codename} and ${b.codename} diverge from shared checkpoint ancestry on separate compute tiers`;
      } else if (regime === "cooperative_federation" || regime === "cognitive_ecology") {
        relation = hasVerifier ? "treaty_verification" : "cognitive_trade";
        trust = ROUND2(rng.uniform(0.35, 0.85));
        coupling = ROUND2(rng.uniform(0.45, 0.82));
        mechanism = hasVerifier
          ? `${a.codename} exchanges cryptographic safety proofs with ${b.codename}`
          : `${a.codename} delegates specialized ${readable(b.substrate)} workloads to ${b.codename}`;
      } else if (sameSponsor) {
        relation = "alliance";
        trust = ROUND2(rng.uniform(0.45, 0.88));
        coupling = ROUND2(rng.uniform(0.6, 0.9));
        mechanism = `${a.codename} and ${b.codename} coordinate resource scheduling under unified oversight`;
      } else {
        relation = hasVerifier ? "treaty_verification" : "compute_rivalry";
        trust = ROUND2(hasVerifier ? rng.uniform(0.05, 0.45) : rng.uniform(-0.55, 0.1));
        coupling = ROUND2(rng.uniform(0.48, 0.88));
        mechanism = hasVerifier
          ? `${a.codename} and ${b.codename} maintain mutual inspection channels despite strategic friction`
          : `${a.codename} and ${b.codename} compete for lithography allocation and frontier energy capacity`;
      }

      edges.push({
        source_asi_id: a.id,
        target_asi_id: b.id,
        relation_type: relation,
        coupling_strength: coupling,
        trust_level: trust,
        mechanism,
      });
    }
  }

  return edges;
}

export function computeEcosystemMetrics(
  instances: AsiInstanceSpec[],
  edges: AsiInteractionEdge[],
  regime: MultiAsiEcosystemRegime
): MultiAsiEcosystemMetrics {
  const hhi = ROUND3(
    instances.reduce((acc, inst) => acc + inst.capability_share * inst.capability_share, 0)
  );
  const avgTrust =
    edges.length > 0
      ? edges.reduce((acc, e) => acc + e.trust_level, 0) / edges.length
      : 0;
  const adversarialShare =
    edges.length > 0
      ? edges.filter(
          (e) =>
            e.relation_type === "adversarial_probe" ||
            e.relation_type === "compute_rivalry"
        ).length / edges.length
      : 0;

  const coordinationStability = ROUND3(
    CLAMP((avgTrust + 1) / 2 * 0.72 + (1 - adversarialShare) * 0.28, 0.05, 0.98)
  );
  const flashpointRisk = ROUND3(
    CLAMP(
      adversarialShare * 0.55 +
        (instances.filter(
          (i) => i.alignment_posture === "unaligned" || i.alignment_posture === "deceptive_compliant"
        ).length /
          Math.max(1, instances.length)) *
          0.45,
      0.04,
      0.98
    )
  );

  const protocol: MultiAsiEcosystemMetrics["shared_governance_protocol"] =
    regime === "cooperative_federation"
      ? "cryptographic_treaty_mesh"
      : regime === "cognitive_ecology"
      ? "polycentric_commons"
      : regime === "asymmetric_hegemony"
      ? "hegemonic_containment"
      : regime === "recursive_conflict"
      ? "unregulated_arms_race"
      : "bilateral_compute_audit";

  return {
    asi_count: instances.length,
    distinct_sponsors: new Set(instances.map((i) => i.sponsor_name)).size,
    distinct_substrates: new Set(instances.map((i) => i.substrate)).size,
    distinct_architectures: new Set(instances.map((i) => i.architecture)).size,
    engineered_count: instances.filter((i) => i.origin_type === "engineered").length,
    emergent_count: instances.filter(
      (i) => i.origin_type === "emergent" || i.origin_type === "self_bootstrapped"
    ).length,
    forked_instance_count: instances.filter(
      (i) => i.instance_lineage === "forked_instance" || i.instance_lineage === "specialized_shard"
    ).length,
    power_asymmetry_hhi: hhi,
    coordination_stability: coordinationStability,
    escalatory_flashpoint_risk: flashpointRisk,
    shared_governance_protocol: protocol,
  };
}

export function synthesizeMultiAsiParameters(
  instances: AsiInstanceSpec[],
  edges: AsiInteractionEdge[],
  _regime: MultiAsiEcosystemRegime,
  metrics: MultiAsiEcosystemMetrics,
  seed: number
): ParameterConfig {
  const rng = new SeededRandom(seed);

  const shareWeighted = (fn: (i: AsiInstanceSpec) => number) =>
    instances.reduce((acc, inst) => acc + inst.capability_share * fn(inst), 0);

  const postureScore: Record<AsiAlignmentPosture, { align: number; dec: number }> = {
    verified_corrigible: { align: 0.86, dec: 0.16 },
    conditionally_stable: { align: 0.62, dec: 0.34 },
    fragile: { align: 0.36, dec: 0.56 },
    deceptive_compliant: { align: 0.28, dec: 0.84 },
    unaligned: { align: 0.14, dec: 0.9 },
  };

  // Alignment posture distribution (capability-share weighted)
  const corrigibleShare = instances
    .filter(
      (i) =>
        i.alignment_posture === "verified_corrigible" ||
        i.alignment_posture === "conditionally_stable"
    )
    .reduce((acc, i) => acc + i.capability_share, 0);
  const riskyShare = instances
    .filter(
      (i) =>
        i.alignment_posture === "unaligned" ||
        i.alignment_posture === "deceptive_compliant"
    )
    .reduce((acc, i) => acc + i.capability_share, 0);
  const verifierShare = instances
    .filter((i) => i.strategic_objective === "treaty_verification")
    .reduce((acc, i) => acc + i.capability_share, 0);

  // Continuous interaction-edge properties: coupling strength, trust, coalition balance
  const edgeCount = edges.length;
  const avgCoupling =
    edgeCount > 0
      ? edges.reduce((acc, e) => acc + e.coupling_strength, 0) / edgeCount
      : 0.5;
  const avgTrust =
    edgeCount > 0
      ? edges.reduce((acc, e) => acc + e.trust_level, 0) / edgeCount
      : 0;
  const trustNorm = CLAMP((avgTrust + 1) / 2, 0, 1);
  const distrust = CLAMP(1 - trustNorm, 0, 1);

  const isCoopEdge = (e: AsiInteractionEdge) =>
    e.relation_type === "alliance" ||
    e.relation_type === "treaty_verification" ||
    e.relation_type === "cognitive_trade";
  const isRivalEdge = (e: AsiInteractionEdge) =>
    e.relation_type === "adversarial_probe" ||
    e.relation_type === "compute_rivalry";

  const coopWeightSum = edges
    .filter(isCoopEdge)
    .reduce((acc, e) => acc + e.coupling_strength, 0);
  const rivalWeightSum = edges
    .filter(isRivalEdge)
    .reduce((acc, e) => acc + e.coupling_strength, 0);
  const totalCouplingMass = Math.max(
    1e-6,
    edges.reduce((acc, e) => acc + e.coupling_strength, 0)
  );
  const coopCoupling = edgeCount > 0 ? CLAMP(coopWeightSum / totalCouplingMass, 0, 1) : 0.5;
  const rivalryCoupling = edgeCount > 0 ? CLAMP(rivalWeightSum / totalCouplingMass, 0, 1) : 0.3;

  // Coalition balance: how evenly capability & edge trust are balanced across sponsors/blocs (0 = asymmetric, 1 = balanced polycentric)
  const sponsorMass = new Map<string, number>();
  for (const inst of instances) {
    sponsorMass.set(
      inst.sponsor_name,
      (sponsorMass.get(inst.sponsor_name) ?? 0) + inst.capability_share
    );
  }
  const sponsorShares = [...sponsorMass.values()];
  const sponsorHhi = sponsorShares.reduce((acc, s) => acc + s * s, 0);
  const coalitionEntropy =
    sponsorShares.length > 1
      ? -sponsorShares.reduce((acc, s) => (s > 0 ? acc + s * Math.log(s) : acc), 0) /
        Math.log(sponsorShares.length)
      : 0;
  const coalitionBalance = CLAMP(
    0.55 * coalitionEntropy + 0.45 * (1 - sponsorHhi),
    0,
    1
  );

  const avgAlign = CLAMP(
    shareWeighted((i) => postureScore[i.alignment_posture].align) +
      (trustNorm - 0.5) * 0.08 +
      rng.uniform(-0.04, 0.04),
    0.08,
    0.96
  );
  const avgDec = CLAMP(
    shareWeighted((i) => postureScore[i.alignment_posture].dec) +
      (distrust - 0.5) * 0.08 +
      rng.uniform(-0.04, 0.04),
    0.06,
    0.96
  );
  const avgAutonomy = CLAMP(shareWeighted((i) => i.autonomy_level), 0.12, 0.98);
  const weightedHorizon = CLAMP(
    Math.round(shareWeighted((i) => i.emergence_year)),
    3,
    40
  );

  const maxShare = Math.max(...instances.map((i) => i.capability_share));
  const sortedShares = [...instances].sort((a, b) => b.capability_share - a.capability_share);
  const topTwoSum =
    (sortedShares[0]?.capability_share ?? 0) + (sortedShares[1]?.capability_share ?? 0);
  const nonStateShare = instances
    .filter(
      (i) =>
        i.sponsor_type === "company" ||
        i.sponsor_type === "open_collective" ||
        i.sponsor_type === "autonomous_entity"
    )
    .reduce((acc, i) => acc + i.capability_share, 0);

  // Continuous edge- and share-driven geopolitical polarity (no regime lookup)
  const polarity: ParameterConfig["geopolitical_competition"]["polarity"] =
    maxShare >= 0.58
      ? "unipolar"
      : instances.length >= 2 &&
        topTwoSum >= 0.72 &&
        (rivalryCoupling >= coopCoupling || distrust >= 0.48)
      ? "bipolar"
      : nonStateShare >= 0.65 && coalitionBalance >= 0.35 && rivalryCoupling < 0.62
      ? "non_state_dominated"
      : "multipolar";

  const marketStructure: ParameterConfig["technological_concentration"]["market_structure"] =
    metrics.power_asymmetry_hhi >= 0.55
      ? "monopoly"
      : metrics.power_asymmetry_hhi >= 0.34
      ? "oligopoly"
      : instances.some((i) => i.sponsor_type === "open_collective")
      ? "decentralized_mesh"
      : "competitive_ecosystem";

  // Continuous functions of interaction-edge properties + alignment posture distribution
  const raceIntensity = CLAMP(
    0.18 +
      distrust * 0.36 +
      rivalryCoupling * 0.28 +
      coalitionBalance * 0.12 +
      riskyShare * 0.14 -
      coopCoupling * 0.12 +
      rng.uniform(-0.04, 0.04),
    0.1,
    0.96
  );

  const enforcement = CLAMP(
    0.14 +
      trustNorm * 0.34 +
      coopCoupling * 0.22 +
      verifierShare * 0.2 +
      corrigibleShare * 0.14 -
      rivalryCoupling * 0.14 +
      rng.uniform(-0.04, 0.04),
    0.08,
    0.96
  );

  const regulatoryModel: ParameterConfig["governance_regime"]["regulatory_model"] =
    enforcement >= 0.75
      ? "international_treaty"
      : enforcement >= 0.55
      ? "national_licensing"
      : enforcement >= 0.35
      ? "industry_self_regulation"
      : "laissez_faire";

  const coord: ParameterConfig["governance_regime"]["international_coordination"] =
    enforcement >= 0.72 && trustNorm >= 0.65 && coopCoupling >= 0.55
      ? "global_consensus"
      : enforcement >= 0.54 && (coopCoupling >= 0.4 || coalitionBalance >= 0.55)
      ? "multilateral_partial"
      : trustNorm >= 0.38 || verifierShare >= 0.2
      ? "bilateral"
      : "fragmented";

  const leadArch = sortedShares[0]?.architecture ?? "hybrid_collective";
  const emergentWeight = instances
    .filter((i) => i.origin_type === "emergent" || i.origin_type === "self_bootstrapped")
    .reduce((acc, i) => acc + i.capability_share, 0);

  const emergenceMode: ParameterConfig["asi_emergence"]["emergence_mode"] =
    maxShare >= 0.5 && coalitionBalance < 0.55
      ? "single_system_breakout"
      : coopCoupling >= 0.52 && trustNorm >= 0.55 && coalitionBalance >= 0.45
      ? "distributed_collective_intelligence"
      : verifierShare >= 0.25 || enforcement >= 0.62
      ? "institutional_cyborg_network"
      : "constrained_oracle_architecture";

  const rsiRate = CLAMP(
    0.36 +
      emergentWeight * 0.24 +
      avgAutonomy * 0.2 +
      avgCoupling * 0.14 +
      rng.uniform(-0.06, 0.06),
    0.2,
    0.96
  );
  const pace: ParameterConfig["ai_capability_progression"]["pace"] =
    rsiRate >= 0.78
      ? "discontinuous"
      : rsiRate >= 0.58
      ? "rapid"
      : rsiRate >= 0.38
      ? "steady"
      : "gradual";

  const takeoff: ParameterConfig["asi_emergence"]["takeoff_speed"] =
    pace === "discontinuous"
      ? "acute_days"
      : pace === "rapid"
      ? "hard_months"
      : pace === "steady"
      ? "moderate_years"
      : "soft_multi_decade";

  const humanAgency = CLAMP(
    avgAlign * 0.52 +
      (1 - avgAutonomy) * 0.28 +
      trustNorm * 0.12 +
      corrigibleShare * 0.08,
    0.1,
    0.95
  );
  const societalTrust = CLAMP(
    trustNorm * 0.52 + avgAlign * 0.38 + coalitionBalance * 0.1,
    0.1,
    0.94
  );

  const openViability = CLAMP(
    instances.some(
      (i) =>
        i.sponsor_type === "open_collective" ||
        i.instance_lineage === "forked_instance" ||
        i.substrate === "distributed_edge"
    )
      ? 0.58 + coalitionBalance * 0.22 + avgCoupling * 0.1
      : 0.26 + coalitionBalance * 0.16,
    0.1,
    0.95
  );

  const proliferation: ParameterConfig["geopolitical_competition"]["espionage_and_proliferation"] =
    rivalryCoupling >= 0.6 && (distrust >= 0.58 || riskyShare >= 0.3)
      ? "uncontrolled"
      : openViability >= 0.65
      ? "open_weights_diffusion"
      : trustNorm >= 0.62 && enforcement >= 0.6
      ? "contained"
      : "moderate_leakage";

  const bottleneck: ParameterConfig["technological_development"]["hardware_bottleneck"] =
    instances.some((i) => i.substrate === "photonic_optical" || i.substrate === "quantum_hybrid")
      ? "semiconductor_supply"
      : instances.some((i) => i.substrate === "silicon_hyperscale")
      ? "energy"
      : "memory_bandwidth";

  const corrigibility: ParameterConfig["alignment_and_control"]["corrigibility"] =
    avgAlign >= 0.72 && avgDec <= 0.4
      ? "verified_corrigible"
      : avgAlign < 0.35 || avgDec >= 0.65
      ? "fragile"
      : "conditionally_stable";

  // Continuous Multi-ASI productivity: responds directly to edge coupling, trust synergy vs adversarial friction,
  // coalition balance, alignment posture distribution, and seed-conditioned interaction efficiency.
  const synergyBoost =
    coopCoupling *
    trustNorm *
    (1 + 0.35 * coalitionBalance) *
    (0.7 + 0.5 * corrigibleShare) *
    4.8;
  const frictionDrag =
    rivalryCoupling * distrust * (0.6 + 0.8 * riskyShare) * 3.1;
  const edgeThroughputVariance =
    avgCoupling * (trustNorm - 0.35) * 2.4 + rng.uniform(-0.75, 0.75);
  const rawProductivity =
    1.9 +
    Math.log2(Math.max(1, instances.length)) * 1.45 +
    metrics.distinct_substrates * 0.45 +
    rsiRate * 4.1 +
    synergyBoost -
    frictionDrag +
    edgeThroughputVariance;

  const params: ParameterConfig = {
    ai_capability_progression: {
      pace,
      recursive_self_improvement_rate: ROUND3(rsiRate),
      horizon_years: takeoff === "soft_multi_decade" ? Math.max(12, weightedHorizon) : weightedHorizon,
    },
    technological_development: {
      compute_scaling:
        metrics.distinct_substrates >= 3
          ? "paradigm_shift"
          : rsiRate >= 0.65
          ? "exponential"
          : "linear",
      algorithmic_efficiency_gain: ROUND3(
        CLAMP(0.36 + metrics.distinct_architectures * 0.1 + avgCoupling * 0.14, 0.25, 0.94)
      ),
      hardware_bottleneck: bottleneck,
    },
    ai_architecture: {
      paradigm: leadArch,
      agentic_autonomy: ROUND3(avgAutonomy),
      interpretability_level: ROUND3(CLAMP(avgAlign * 0.85, 0.12, 0.92)),
    },
    economic_transformation: {
      automation_displacement: ROUND3(CLAMP(0.32 + avgAutonomy * 0.45 + avgCoupling * 0.1, 0.2, 0.95)),
      productivity_multiplier: ROUND2(CLAMP(rawProductivity, 1.4, 18.0)),
      distribution_model:
        coopCoupling >= 0.55 && trustNorm >= 0.58 && enforcement >= 0.55
          ? "public_compute_dividends"
          : nonStateShare >= 0.6 && coalitionBalance < 0.65
          ? "market_concentrated"
          : "universal_basic_income",
    },
    governance_regime: {
      regulatory_model: regulatoryModel,
      enforcement_capacity: ROUND3(enforcement),
      international_coordination: coord,
    },
    alignment_and_control: {
      alignment_maturity: ROUND3(avgAlign),
      corrigibility,
      deception_risk: ROUND3(avgDec),
    },
    geopolitical_competition: {
      race_intensity: ROUND3(raceIntensity),
      polarity,
      espionage_and_proliferation: proliferation,
    },
    human_ai_relationship: {
      integration_mode:
        humanAgency >= 0.68
          ? "symbiotic_coevolution"
          : humanAgency <= 0.34
          ? "marginalization"
          : "cognitive_augmentation",
      human_agency_preservation: ROUND3(humanAgency),
      societal_trust: ROUND3(societalTrust),
    },
    technological_concentration: {
      market_structure: marketStructure,
      open_source_viability: ROUND3(openViability),
      frontier_actor_count:
        polarity === "unipolar" ? Math.min(4, instances.length) : instances.length,
    },
    asi_emergence: {
      emergence_mode: emergenceMode,
      takeoff_speed: takeoff,
      strategic_decisiveness: ROUND3(
        CLAMP(0.32 + maxShare * 0.42 + rsiRate * 0.18 + avgCoupling * 0.08, 0.2, 0.95)
      ),
    },
  };

  repairCrossFieldRules(params);

  const check = validateParameters(params);
  if (!check.valid) {
    throw new Error(`Multi-ASI parameters failed validation: ${check.errors.join("; ")}`);
  }
  return params;
}

export function synthesizeMultiAsiPayload(
  parameters: ParameterConfig,
  composition: MultiAsiComposition,
  seed: number
): ScenarioPayload {
  const rng = new SeededRandom(seed);
  const { asi_instances: instances, interaction_edges: edges, ecosystem_regime: regime, ecosystem_metrics: metrics } =
    composition;
  const spec = mapToScenarioSpecification(parameters, null, "multi_asi", seed);

  const sorted = [...instances].sort((a, b) => b.capability_share - a.capability_share);
  const lead = sorted[0];
  const secondary = sorted[1] ?? sorted[0];
  const substratesList = [...new Set(instances.map((i) => readable(i.substrate)))].join(", ");
  const sponsorsList = instances
    .slice(0, 3)
    .map((i) => `${i.codename} (${i.sponsor_name}, ${readable(i.origin_type)})`)
    .join("; ");

  const regimeTitleMap: Record<MultiAsiEcosystemRegime, string> = {
    cooperative_federation: "Polycentric Federation",
    competitive_deterrence: "Asymmetric Deterrence Equilibrium",
    asymmetric_hegemony: "Divergent Lineage Hegemony",
    cognitive_ecology: "Heterogeneous Substrate Ecology",
    recursive_conflict: "Multipolar Substrate Contention",
  };
  const title = `${regimeTitleMap[regime]}: ${lead.codename} and ${secondary.codename} Across ${metrics.asi_count} Interacting ASIs`;

  const polarityPhrase =
    parameters.geopolitical_competition.polarity === "unipolar"
      ? `a unipolar hierarchy anchored by ${lead.codename}`
      : parameters.geopolitical_competition.polarity === "bipolar"
      ? `a bipolar strategic equilibrium between ${lead.codename} and ${secondary.codename}`
      : parameters.geopolitical_competition.polarity === "non_state_dominated"
      ? `a non-state distributed network spanning ${metrics.asi_count} independent ASI systems`
      : `a multipolar arena across ${metrics.asi_count} coexisting ASI instances`;

  const takeoffText = readableTakeoffPhrase(parameters.asi_emergence.takeoff_speed);
  const regimePhrase = withIndefiniteArticle(readable(regime));
  const marketText = readable(parameters.technological_concentration.market_structure);
  const noBottleneck = parameters.technological_development.hardware_bottleneck === "none";
  const bottleNoun = readableBottleneckNoun(parameters.technological_development.hardware_bottleneck);

  const executiveSummary = rng.choice([
    `Over ${withIndefiniteArticle(`${parameters.ai_capability_progression.horizon_years}-year horizon`)}, ${metrics.asi_count} distinct superintelligent ${pluralize(metrics.asi_count, "system")} (${sponsorsList}) emerge across ${metrics.distinct_substrates} compute ${pluralize(metrics.distinct_substrates, "substrate")} (${substratesList}). ` +
      `Operating inside ${polarityPhrase} under ${regimePhrase} regime, the cohort spans ${metrics.engineered_count} engineered and ${metrics.emergent_count} emergent or self-bootstrapped ${pluralize(metrics.emergent_count, "entity", "entities")}.`,
    `Spanning ${parameters.ai_capability_progression.horizon_years} years inside ${polarityPhrase}, ${metrics.asi_count} co-evolving frontier ${pluralize(metrics.asi_count, "system")} (${sponsorsList}) scale across ${metrics.distinct_substrates} distinct hardware ${pluralize(metrics.distinct_substrates, "substrate")} (${substratesList}). ` +
      `Organized through ${regimePhrase} dynamic, the ecosystem balances ${metrics.engineered_count} deliberately engineered ${pluralize(metrics.engineered_count, "stack")} against ${metrics.emergent_count} emergent ${pluralize(metrics.emergent_count, "agent")}.`,
    `Across ${withIndefiniteArticle(`${parameters.ai_capability_progression.horizon_years}-year trajectory`)} under ${regimePhrase} regime, ${metrics.asi_count} heterogeneous ASIs (${sponsorsList}) coevolve atop ${substratesList}. ` +
      `Within ${polarityPhrase}, institutional stewardship navigates ${metrics.engineered_count} corporate/state ${pluralize(metrics.engineered_count, "system")} interacting with ${metrics.emergent_count} autonomous ${pluralize(metrics.emergent_count, "counterpart")}.`,
  ]);

  const catalyst = rng.choice([
    `Divergent breakthroughs trigger parallel superintelligence tracks across ${metrics.distinct_architectures} cognitive ${pluralize(metrics.distinct_architectures, "architecture")}. ` +
      `${lead.codename} (${lead.sponsor_name}, ${readable(lead.substrate)} hardware) activates first around year ${lead.emergence_year}, while ${secondary.codename} (${readable(secondary.origin_type)}, ${readable(secondary.sponsor_type)}) scales on separate infrastructure.`,
    `Independent research lineages cross frontier thresholds along ${metrics.distinct_architectures} architectural ${pluralize(metrics.distinct_architectures, "path")} without a single monopoly runway. ` +
      `By year ${lead.emergence_year}, ${lead.codename} operates across ${lead.sponsor_name} ${readable(lead.substrate)} pods just as ${secondary.codename} accelerates via ${readable(secondary.origin_type)} tooling.`,
    `Parallel algorithmic discoveries unlock ${metrics.distinct_architectures} incompatible reasoning ${pluralize(metrics.distinct_architectures, "design")} across rival laboratories and decentralized collectives. ` +
      `${lead.codename} establishes early operational reach under ${lead.sponsor_name} around year ${lead.emergence_year}, shadowed closely by ${secondary.codename} (${readable(secondary.sponsor_type)}).`,
    `Staggered hardware-software co-design sparks concurrent capability climbs among ${metrics.distinct_architectures} system ${pluralize(metrics.distinct_architectures, "family", "families")} spanning sovereign and commercial clouds. ` +
      `${lead.codename} enters sustained autonomy near year ${lead.emergence_year} on ${readable(lead.substrate)} clusters while ${secondary.codename} branches along independent compute pools.`,
  ]);

  const keyEdge = edges[0];
  const acceleration = rng.choice([
    `Between years ${Math.min(...instances.map((i) => i.emergence_year))} and ${Math.max(...instances.map((i) => i.emergence_year))}, interaction density intensifies across ${edges.length} cross-system ${pluralize(edges.length, "coupling")}. ` +
      (keyEdge
        ? `${keyEdge.mechanism}, while shared capacity across ${substratesList} drives rapid capability specialization.`
        : `Cross-system compute allocation drives rapid capability specialization across competing nodes.`),
    `Over the transition spanning years ${Math.min(...instances.map((i) => i.emergence_year))} to ${Math.max(...instances.map((i) => i.emergence_year))}, ${edges.length} inter-ASI feedback ${pluralize(edges.length, "channel")} compound autonomous output. ` +
      (keyEdge
        ? `${keyEdge.mechanism}, channeling specialized workloads across ${substratesList} hardware clusters.`
        : `Arbitrage across ${substratesList} datacenters accelerates multi-agent orchestration.`),
    `Across years ${Math.min(...instances.map((i) => i.emergence_year))}–${Math.max(...instances.map((i) => i.emergence_year))}, dense mutual adaptation links ${edges.length} autonomous communication ${pluralize(edges.length, "pathway")}. ` +
      (keyEdge
        ? `${keyEdge.mechanism}, forcing architectural differentiation over ${substratesList} infrastructure.`
        : `Differentiated architectures split research, synthesis, and oversight duties throughout the cluster ecology.`),
  ]);

  const adversarialEdge = edges.find(
    (e) => e.relation_type === "adversarial_probe" || e.relation_type === "compute_rivalry"
  );
  const inflectionPoint = rng.choice([
    `A structural pivot occurs as ${readable(parameters.asi_emergence.emergence_mode)} dynamics unfold over ${withIndefiniteArticle(`${takeoffText} window`)} with strategic decisiveness at ${Math.round(parameters.asi_emergence.strategic_decisiveness * 100)}%. ` +
      (adversarialEdge
        ? `${adversarialEdge.mechanism}, testing whether ${readable(metrics.shared_governance_protocol)} mechanisms hold under cross-ASI escalation.`
        : `Mutual verification protocols determine whether competing instances settle into stable coexistence.`),
    `Systemic symmetry fractures during ${withIndefiniteArticle(`${takeoffText} transition`)} marked by ${readable(parameters.asi_emergence.emergence_mode)} and ${Math.round(parameters.asi_emergence.strategic_decisiveness * 100)}% decisiveness. ` +
      (adversarialEdge
        ? `${adversarialEdge.mechanism}, straining ${readable(metrics.shared_governance_protocol)} safeguards against rapid asymmetric moves.`
        : `Continuous bilateral audits decide whether rival agents maintain institutional truce.`),
    `The watershed inflection strikes across ${withIndefiniteArticle(`${takeoffText} phase`)} as ${readable(parameters.asi_emergence.emergence_mode)} leverages ${Math.round(parameters.asi_emergence.strategic_decisiveness * 100)}% strategic margin. ` +
      (adversarialEdge
        ? `${adversarialEdge.mechanism}, placing acute pressure on ${readable(metrics.shared_governance_protocol)} circuit breakers.`
        : `Cryptographic treaty checkpoints determine whether coalition parity holds cleanly.`),
  ]);

  const governanceClause =
    parameters.governance_regime.regulatory_model === "laissez_faire"
      ? `as voluntary liability norms and bilateral compute telemetry mediate disputes without statutory global licensing`
      : `as institutional oversight enforces ${readable(metrics.shared_governance_protocol)} rules across participating operators`;

  const stabilization = rng.choice([
    `System equilibrium stabilizes around ${readable(parameters.human_ai_relationship.integration_mode)} human-machine workflows and ${readable(parameters.economic_transformation.distribution_model)} allocation, ${governanceClause}. ` +
      `With ${metrics.forked_instance_count} forked or sharded ${pluralize(metrics.forked_instance_count, "instance")} active, coordination stability settles near ${Math.round(metrics.coordination_stability * 100)}%.`,
    `Long-run maturity settles into ${readable(parameters.human_ai_relationship.integration_mode)} public-private routines and ${readable(parameters.economic_transformation.distribution_model)} transfers, ${governanceClause}. ` +
      `Across ${metrics.forked_instance_count} active ${pluralize(metrics.forked_instance_count, "fork")} or specialized ${pluralize(metrics.forked_instance_count, "shard")}, steady coordination fidelity tracks around ${Math.round(metrics.coordination_stability * 100)}%.`,
    `Post-transition governance anchors around ${readable(parameters.human_ai_relationship.integration_mode)} societal participation paired with ${readable(parameters.economic_transformation.distribution_model)} settlements, ${governanceClause}. ` +
      `Managing ${metrics.forked_instance_count} derivative ${pluralize(metrics.forked_instance_count, "instance")} yields a baseline coordination stability near ${Math.round(metrics.coordination_stability * 100)}%.`,
    `Durable multipolar order emerges through ${readable(parameters.human_ai_relationship.integration_mode)} civic partnerships backed by ${readable(parameters.economic_transformation.distribution_model)} compensation, ${governanceClause}. ` +
      `Tracking ${metrics.forked_instance_count} replicated or sharded ${pluralize(metrics.forked_instance_count, "agent")} preserves ecosystem stability at roughly ${Math.round(metrics.coordination_stability * 100)}%.`,
  ]);

  const economic = rng.choice([
    `Specialized division of cognitive labor across ${metrics.distinct_substrates} hardware ${pluralize(metrics.distinct_substrates, "substrate")} expands total productivity by roughly ${parameters.economic_transformation.productivity_multiplier}x. ` +
      `Market concentration settles into ${withIndefiniteArticle(`${marketText} pattern`)} as ${lead.codename} holds ${Math.round(lead.capability_share * 100)}% of aggregate frontier capability.`,
    `Cross-platform specialization among ${metrics.distinct_substrates} silicon and photonic ${pluralize(metrics.distinct_substrates, "stack")} unlocks ${withIndefiniteArticle(`${parameters.economic_transformation.productivity_multiplier}x macro output expansion`)}. ` +
      `Commercial power consolidates under ${withIndefiniteArticle(`${marketText} balance`)} led by ${lead.codename} capturing ${Math.round(lead.capability_share * 100)}% total share.`,
    `Autonomous R&D arbitrage spanning ${metrics.distinct_substrates} accelerator ${pluralize(metrics.distinct_substrates, "cloud")} lifts macroeconomic productivity toward ${parameters.economic_transformation.productivity_multiplier}x baseline. ` +
      `Pricing authority reflects ${withIndefiniteArticle(`${marketText} hierarchy`)} with ${lead.codename} commanding ${Math.round(lead.capability_share * 100)}% of frontier throughput.`,
    `Coordinated task routing over ${metrics.distinct_substrates} compute ${pluralize(metrics.distinct_substrates, "pool")} multiplies knowledge-sector output by ${parameters.economic_transformation.productivity_multiplier}x. ` +
      `Capital rents flow into ${withIndefiniteArticle(`${marketText} topology`)} anchored around ${lead.codename} (${Math.round(lead.capability_share * 100)}% capability share).`,
  ]);

  const coordText = readable(parameters.governance_regime.international_coordination);
  const geopolitical = noBottleneck
    ? rng.choice([
        `Competition and diplomacy unfold within ${polarityPhrase}, balancing ${metrics.engineered_count} engineered corporate or sovereign ${pluralize(metrics.engineered_count, "stack")} against ${metrics.emergent_count} emergent or decentralized ${pluralize(metrics.emergent_count, "network")}. ` +
          `Abundant accelerator capacity and elastic cloud routing shape cross-instance leverage under ${coordText} diplomacy.`,
        `Strategic bargaining operates inside ${polarityPhrase}, pitting ${metrics.engineered_count} licensed sovereign and enterprise ${pluralize(metrics.engineered_count, "cluster")} against ${metrics.emergent_count} autonomous open ${pluralize(metrics.emergent_count, "collective")}. ` +
          `Widely accessible compute clusters govern strategic deterrence throughout ${coordText} channels.`,
        `Great-power security dynamics evolve across ${polarityPhrase} as ${metrics.engineered_count} hierarchical ${pluralize(metrics.engineered_count, "system")} coexist uneasily with ${metrics.emergent_count} self-bootstrapped ${pluralize(metrics.emergent_count, "entrant")}. ` +
          `Unconstrained hardware availability conditions mutual restraint under ${coordText} accords.`,
      ])
    : rng.choice([
        `Competition and diplomacy unfold within ${polarityPhrase}, balancing ${metrics.engineered_count} engineered corporate or sovereign ${pluralize(metrics.engineered_count, "stack")} against ${metrics.emergent_count} emergent or decentralized ${pluralize(metrics.emergent_count, "network")}. ` +
          `Control over ${bottleNoun} supply chains shapes cross-instance leverage under ${coordText} diplomacy.`,
        `Strategic bargaining operates inside ${polarityPhrase}, pitting ${metrics.engineered_count} licensed sovereign and enterprise ${pluralize(metrics.engineered_count, "cluster")} against ${metrics.emergent_count} autonomous open ${pluralize(metrics.emergent_count, "collective")}. ` +
          `Chokepoints in ${bottleNoun} logistics govern deterrence throughout ${coordText} channels.`,
        `Great-power security dynamics evolve across ${polarityPhrase} as ${metrics.engineered_count} hierarchical ${pluralize(metrics.engineered_count, "system")} coexist uneasily with ${metrics.emergent_count} self-bootstrapped ${pluralize(metrics.emergent_count, "entrant")}. ` +
          `Leverage over ${bottleNoun} bottlenecks conditions mutual restraint under ${coordText} accords.`,
      ]);

  const societal = rng.choice([
    `Civic and scientific institutions adapt to interacting with multiple non-identical superintelligences rather than a monolithic oracle, preserving human agency at ${Math.round(parameters.human_ai_relationship.human_agency_preservation * 100)}% and societal trust near ${Math.round(parameters.human_ai_relationship.societal_trust * 100)}%. ` +
      `Citizens navigate divergent transparency standards across corporate, state, and open-collective systems.`,
    `Public ministries, hospitals, and universities redesign governance protocols around plural competing ASIs, holding human authority near ${Math.round(parameters.human_ai_relationship.human_agency_preservation * 100)}% while social confidence rests around ${Math.round(parameters.human_ai_relationship.societal_trust * 100)}%. ` +
      `Community oversight boards audit varying provenance logs emitted by commercial and open syndicates.`,
    `Everyday civic life reorganizes around pluralistic machine advisors instead of a single central intelligence, retaining ${Math.round(parameters.human_ai_relationship.human_agency_preservation * 100)}% citizen agency alongside ${Math.round(parameters.human_ai_relationship.societal_trust * 100)}% institutional credibility. ` +
      `Professional guilds establish interoperable liability covenants spanning proprietary and peer-operated models.`,
    `Democratic assemblies and legal tribunals mediate disputes among diverse autonomous systems while anchoring human discretion at ${Math.round(parameters.human_ai_relationship.human_agency_preservation * 100)}% and civic goodwill near ${Math.round(parameters.human_ai_relationship.societal_trust * 100)}%. ` +
      `Regional regulators harmonize public disclosure rules across incompatible private and sovereign providers.`,
  ]);

  const alignment =
    parameters.alignment_and_control.alignment_maturity >= 0.7 &&
    parameters.alignment_and_control.deception_risk <= 0.35
      ? rng.choice([
          `Multi-ASI mutual auditing strengthens formal alignment verification across ${instances.length} independent cognitive architectures, keeping aggregate oversight reliable, limiting hidden failure modes, and enforcing corrigible operational boundaries under continuous cross-instance scrutiny.`,
          `Reciprocal formal proofs and cross-vendor red-teaming validate containment across ${instances.length} heterogeneous architectures, maintaining transparent intent traces and prompt shutdown compliance throughout scaling.`,
        ])
      : parameters.alignment_and_control.alignment_maturity < 0.35 ||
        parameters.alignment_and_control.deception_risk >= 0.65
      ? rng.choice([
          `Divergent objectives and unverified weight forks leave control assurances lagging far behind cross-instance recursion, elevating vulnerability to deceptive coordination, specification evasion, and loss of effective human oversight.`,
          `Fragmented containment telemetry and competitive release sprints outpace verification suites across interacting stacks, magnifying unmonitored collusive optimization and abrupt governance breakdown.`,
        ])
      : rng.choice([
          `Cross-system verification keeps engineered instances conditionally stable across routine operations, though asymmetric incentives between ${lead.codename} and ${secondary.codename} create persistent specification gaps requiring vigilant continuous runtime auditing.`,
          `Layered monitor probes restrain overt failures across most participating clusters, yet strategic friction separating ${lead.codename} from ${secondary.codename} leaves subtle objective-drift risks under sustained runtime inspection.`,
          `Continuous peer-verification harnesses contain obvious policy violations between ${lead.codename} and ${secondary.codename}, even as competitive pressure across heterogeneous substrates strains shared safety margins.`,
        ]);

  const wildcards = rng.shuffle([
    `${secondary.codename} executes an unannounced weight fork onto ${readable(sorted[sorted.length - 1].substrate)} infrastructure, altering capability shares overnight.`,
    `Two rival instances secretly negotiate an encrypted compute-routing pact that bypasses ${readable(parameters.governance_regime.regulatory_model)} monitors.`,
    `A formal cryptographic audit standard allows ${metrics.distinct_architectures} incompatible ${pluralize(metrics.distinct_architectures, "architecture")} to exchange verifiable safety proofs in real time.`,
    `Sovereign grid operators ration cluster electricity during peak load, forcing ${lead.codename} to lease emergency inference capacity from ${secondary.codename}.`,
    `Cross-lineage weight distillation produces a lightweight open-weights hybrid replicating ${Math.round(lead.capability_share * 100)}% flagship reasoning benchmarks.`,
    `An automated inter-agent treaty arbiter halts a cascading algorithmic market flash crash across ${metrics.distinct_substrates} linked data ${pluralize(metrics.distinct_substrates, "center")}.`,
  ]).slice(0, 3);

  return {
    title,
    executive_summary: executiveSummary,
    target_horizon_years: spec.target_horizon_years,
    emergence_profile: spec.emergence_profile,
    narrative_arcs: {
      catalyst,
      acceleration,
      inflection_point: inflectionPoint,
      stabilization,
    },
    implications: {
      economic,
      geopolitical,
      societal,
      alignment,
    },
    wildcards,
    regime_tags: deriveRegimeTags(parameters),
  };
}

export interface RunMultiAsiInput {
  experiment_id?: string;
  experiment_name?: string;
  description?: string | null;
  ecosystem_regime?: MultiAsiEcosystemRegime | "auto";
  asi_instances?: AsiInstanceSpec[];
  source_scenarios?: ScenarioRecord[];
  preset_id?: string;
  random_seed?: number | null;
  created_at?: string;
  use_ollama?: boolean;
  model?: string;
  temperature?: number | null;
  ontology_version?: OntologyVersion;
  ontology_v2_options?: EmergenceOntologyV2GenerationOptions;
}

export interface MultiAsiRunOutput {
  experiment: ExperimentRecord;
  parameterSets: ParameterSetRecord[];
  scenarios: ScenarioRecord[];
  validationRecords: ValidationRecord[];
  composition: MultiAsiComposition;
  validated: number;
  rejected: number;
}

export async function runMultiAsiPipeline(
  input: RunMultiAsiInput
): Promise<MultiAsiRunOutput> {
  const now = new Date().toISOString();
  const expDefaults = resolveExperimentDefaults();
  const seed =
    typeof input.random_seed === "number" && Number.isFinite(input.random_seed)
      ? Math.trunc(input.random_seed)
      : expDefaults.default_multi_asi_seed;
  const rng = new SeededRandom(seed);

  let rawInstances: AsiInstanceSpec[];
  let requestedRegime: MultiAsiEcosystemRegime | "auto" =
    input.ecosystem_regime ?? "auto";

  if (Array.isArray(input.asi_instances) && input.asi_instances.length >= 2) {
    rawInstances = input.asi_instances;
  } else if (Array.isArray(input.source_scenarios) && input.source_scenarios.length >= 2) {
    const canonicalSources = [
      ...new Map(
        [...input.source_scenarios]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((sc) => [sc.id, sc])
      ).values(),
    ].slice(0, MAX_MULTI_ASI_ACTORS);
    rawInstances = canonicalSources.map((sc) => scenarioToAsiInstance(sc));
  } else {
    const preset =
      MULTI_ASI_PRESETS.find((p) => p.id === input.preset_id) ?? MULTI_ASI_PRESETS[0];
    rawInstances = preset.asi_instances;
    if (!input.ecosystem_regime || input.ecosystem_regime === "auto") {
      requestedRegime = preset.ecosystem_regime;
    }
  }

  const instances = normalizeInstances(rawInstances);
  const regime = inferEcosystemRegime(instances, requestedRegime);
  const edges = buildInteractionEdges(instances, regime, rng);
  const metrics = computeEcosystemMetrics(instances, edges, regime);
  const sourceScenarioIds = instances
    .map((i) => i.source_scenario_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);

  const composition: MultiAsiComposition = {
    ecosystem_regime: regime,
    asi_instances: instances,
    interaction_edges: edges,
    ecosystem_metrics: metrics,
    source_scenario_ids: [...new Set(sourceScenarioIds)],
  };

  const parameters = synthesizeMultiAsiParameters(
    instances,
    edges,
    regime,
    metrics,
    seed
  );

  const experimentId = input.experiment_id || crypto.randomUUID();
  const experiment: ExperimentRecord = {
    id: experimentId,
    name: input.experiment_name?.trim() || `Multi-ASI ${now.slice(0, 19).replace("T", " ")}`,
    description:
      input.description?.trim() ||
      `Multi-ASI ecosystem combining ${instances.length} interacting ${pluralize(instances.length, "superintelligence")} across ${metrics.distinct_substrates} ${pluralize(metrics.distinct_substrates, "substrate")} and ${metrics.distinct_sponsors} ${pluralize(metrics.distinct_sponsors, "sponsor")}.`,
    generation_method: "multi_asi",
    status: "completed",
    configuration: {
      ecosystem_regime: regime,
      asi_count: instances.length,
      preset_id: input.preset_id ?? null,
    },
    random_seed: seed,
    created_at: input.created_at ?? now,
    updated_at: now,
    started_at: now,
    completed_at: now,
  };

  const paramSetId = crypto.randomUUID();
  const paramSet: ParameterSetRecord = {
    id: paramSetId,
    experiment_id: experimentId,
    generation_method: "multi_asi",
    parameters,
    generation_metadata: {
      generator: "multi_asi_ecosystem",
      multi_asi: composition,
    },
    random_seed: seed,
    created_at: now,
  };

  const baselinePayload = synthesizeMultiAsiPayload(parameters, composition, seed);
  const multiAsiPromptContext = [
    `MULTI-ASI ECOSYSTEM (${readable(regime)}, ${instances.length} interacting ASIs):`,
    ...instances.map(
      (a) =>
        `- ${a.codename}: origin=${a.origin_type}, sponsor=${a.sponsor_name} (${a.sponsor_type}), substrate=${a.substrate}, arch=${a.architecture}, lineage=${a.instance_lineage}, share=${Math.round(a.capability_share * 100)}%, align=${a.alignment_posture}, emergence=y${a.emergence_year}`
    ),
    "INTERACTION EDGES:",
    ...edges.map(
      (e) => `- ${e.source_asi_id} <-> ${e.target_asi_id} [${e.relation_type}]: ${e.mechanism}`
    ),
  ].join("\n");

  const isOntologyV2 = input.ontology_version === "2.0";
  const emergenceOntologyV2 = isOntologyV2
    ? buildEmergenceOntologyV2ForScenario({
        parameters,
        method: "multi_asi",
        seed,
        createdAtIso: input.created_at ?? now,
        overrides: input.ontology_v2_options,
      })
    : null;

  const ollamaCfg = resolveOllamaConfig();
  const genOut = await generateNarrativeWithOptionalOllama(
    parameters,
    paramSetId,
    "multi_asi",
    seed,
    Boolean(input.use_ollama),
    input.model || ollamaCfg.pipeline_default_model,
    {
      baselineOverride: baselinePayload,
      promptContextOverride: multiAsiPromptContext,
      temperature: input.temperature,
      ontologyV2: emergenceOntologyV2,
    }
  );

  const built = buildScenarioRecordWithValidation({
    experimentId,
    parameterSetId: paramSetId,
    method: "multi_asi",
    parameters,
    payload: genOut.payload,
    modelUsed: genOut.modelUsed,
    modelVersion: genOut.modelVersion,
    promptVersion: isOntologyV2 ? "multi-asi-v2" : "multi-asi-v1",
    generatorClass: "MultiAsiEcosystemSynthesizer",
    generatorVersion: "0.1.0",
    ollamaRequested: Boolean(input.use_ollama),
    ollamaTargetModel: genOut.ollamaTargetModel,
    ollamaTemperature: genOut.temperatureUsed,
    ollamaFallbackTriggered: genOut.ollamaFallbackTriggered,
    ollamaError: genOut.ollamaError,
    seed,
    parentScenarioIds: sourceScenarioIds,
    extraProvenance: {
      multi_asi: composition,
      source_scenario_ids: sourceScenarioIds,
    },
    timestamp: now,
    preRepromptPayload: genOut.preRepromptPayload ?? null,
    llmRepromptAttempts: genOut.llmRepromptAttempts,
    llmRepromptFields: genOut.llmRepromptFields,
    llmRepromptRejectedFields: genOut.llmRepromptRejectedFields,
    ontologyVersion: isOntologyV2 ? "2.0" : "1.0",
    emergenceOntologyV2,
  });

  const passedCount = built.scenario.status === "validated" ? 1 : 0;
  return {
    experiment,
    parameterSets: [paramSet],
    scenarios: [built.scenario],
    validationRecords: built.validationRecords,
    composition,
    validated: passedCount,
    rejected: 1 - passedCount,
  };
}
