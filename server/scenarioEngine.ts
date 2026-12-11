import { mapToScenarioSpecification } from "./parameterEngine.ts";
import { SeededRandom } from "./prng.ts";
import type { GenerationMethod, ParameterConfig, ScenarioPayload } from "./types.ts";

const TITLE_PREFIXES = [
  "Architectures of",
  "The Threshold of",
  "Trajectories Toward",
  "Horizons Beyond",
  "Equilibrium Under",
  "Vectors of",
  "Contours of",
  "The Long Pivot to",
];

const TITLE_CORES: Record<string, string[]> = {
  single_system_breakout: [
    "Singular Ascent",
    "Concentrated Breakthrough",
    "The Unitary Horizon",
  ],
  distributed_collective_intelligence: [
    "Polycentric Minds",
    "Distributed Synthesis",
    "The Collective Mesh",
  ],
  institutional_cyborg_network: [
    "Institutional Symbiosis",
    "Networked Stewardship",
    "Hybrid Governance",
  ],
  constrained_oracle_architecture: [
    "Bounded Oracles",
    "Structured Inquiry",
    "Containment and Counsel",
  ],
};

function describePace(pace: string): string {
  switch (pace) {
    case "discontinuous":
      return "an abrupt, step-change surge in capability";
    case "rapid":
      return "a brisk and compounding acceleration across frontier benchmarks";
    case "steady":
      return "a measured, predictable climb in general reasoning";
    default:
      return "a protracted, incremental maturation of machine intelligence";
  }
}

function describeBottleneck(bottleneck: string): string {
  switch (bottleneck) {
    case "energy":
      return "electrical grid capacity and power generation limits";
    case "semiconductor_supply":
      return "concentrated fabrication supply chains and lithography bottlenecks";
    case "memory_bandwidth":
      return "interconnect throughput and high-bandwidth memory constraints";
    default:
      return "abundant compute availability without severe hardware choke points";
  }
}

function describePolarity(polarity: string): string {
  switch (polarity) {
    case "unipolar":
      return "a unipolar strategic landscape anchored by a single leading power";
    case "bipolar":
      return "a bipolar rivalry between two dominant blocs";
    case "non_state_dominated":
      return "a landscape shaped primarily by transnational laboratories and non-state networks";
    default:
      return "a multipolar arena of competing sovereign coalitions and regional hubs";
  }
}

function describeAlignment(maturity: number, corrigibility: string, deceptionRisk: number): string {
  if (maturity >= 0.7 && deceptionRisk <= 0.35) {
    return "High assurance verification and transparent oversight allow engineers to audit internal goals reliably without hidden failure modes.";
  }
  if (maturity < 0.35 || deceptionRisk >= 0.65) {
    return "Safety verification lags far behind raw capability, creating severe vulnerability to deceptive behavior and potential loss of human oversight.";
  }
  if (corrigibility === "fragile" || corrigibility === "unaligned") {
    return "Control mechanisms remain brittle under distribution shifts, requiring continuous red-teaming to prevent goal drift.";
  }
  return "Alignment methods remain conditionally stable under careful supervision, though subtle specification gaps persist across autonomous tasks.";
}

export function synthesizeScenarioPayload(
  parameters: ParameterConfig,
  parameterSetId: string,
  generationMethod: GenerationMethod,
  randomSeed: number | null
): ScenarioPayload {
  const spec = mapToScenarioSpecification(
    parameters,
    parameterSetId,
    generationMethod,
    randomSeed
  );
  const rng = new SeededRandom(randomSeed ?? 42);

  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const arch = parameters.ai_architecture;
  const econ = parameters.economic_transformation;
  const gov = parameters.governance_regime;
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const hum = parameters.human_ai_relationship;
  const conc = parameters.technological_concentration;
  const emg = parameters.asi_emergence;

  const prefix = rng.choice(TITLE_PREFIXES);
  const core = rng.choice(
    TITLE_CORES[emg.emergence_mode] ?? ["Emergent Intelligence"]
  );
  const horizonNote = cap.horizon_years <= 10 ? "Near-Term" : "Long-Arc";
  const title = `${prefix} ${core}: A ${horizonNote} Horizon`;

  const paceDesc = describePace(cap.pace);
  const bottleneckDesc = describeBottleneck(tech.hardware_bottleneck);
  const polarityDesc = describePolarity(geo.polarity);

  const executiveSummary =
    `Over a ${cap.horizon_years}-year window, frontier systems advance through ${paceDesc} while navigating ${bottleneckDesc}. ` +
    `Operating within ${polarityDesc}, institutions balance rapid productivity expansion against fragile safety assurance and evolving regulatory authority.`;

  const catalyst =
    `Initial momentum gathers as research teams transition toward ${arch.paradigm.replace(/_/g, " ")} designs paired with ${tech.compute_scaling.replace(/_/g, " ")} compute scaling. ` +
    `Early breakthroughs in automated software engineering reduce iteration cycles and attract concentrated capital across ${conc.frontier_actor_count} leading frontier actors.`;

  const acceleration =
    `As autonomous workflows scale across scientific and industrial domains, recursive optimization raises capability well beyond human baselines. ` +
    `Meanwhile, ${gov.regulatory_model.replace(/_/g, " ")} oversight attempts to keep pace under ${gov.international_coordination.replace(/_/g, " ")} diplomatic coordination.`;

  const inflectionPoint =
    `A decisive strategic threshold arrives as ${emg.emergence_mode.replace(/_/g, " ")} capabilities reshape global decision loops over ${emg.takeoff_speed.replace(/_/g, " ")}. ` +
    `Contention over ${geo.espionage_and_proliferation.replace(/_/g, " ")} pressure tests whether existing safety norms hold under competitive stress.`;

  const stabilization =
    `A new institutional equilibrium emerges around ${hum.integration_mode.replace(/_/g, " ")} workflows with societal trust settling near moderate levels. ` +
    `Economic distribution stabilizes through ${econ.distribution_model.replace(/_/g, " ")} mechanisms as governance bodies institutionalize continuous auditing.`;

  const economic =
    `Productivity expands by roughly ${econ.productivity_multiplier}x while automation reshapes cognitive labor markets across finance, logistics, and research. ` +
    `Policy makers rely on ${econ.distribution_model.replace(/_/g, " ")} channels to cushion displaced workers and sustain aggregate demand.`;

  const geopolitical =
    `Strategic competition unfolds across ${polarityDesc}, where states weigh open ecosystems against export restrictions and verification treaties. ` +
    `Cross-border model diffusion forces rivals to negotiate baseline incident-reporting protocols despite persistent mistrust.`;

  const societal =
    `Public institutions adapt around ${hum.integration_mode.replace(/_/g, " ")} norms as citizens debate meaningful human agency in civic and medical decisions. ` +
    `Educational and legal systems reorganize to certify human accountability alongside high-speed automated judgment.`;

  const alignment = describeAlignment(
    align.alignment_maturity,
    align.corrigibility,
    align.deception_risk
  );

  const wildcards = [
    `An unexpected breakthrough in formal interpretability halves verification costs ahead of major capability milestones.`,
    `A sudden supply disruption in advanced packaging delays frontier training runs by eighteen months across all major blocs.`,
    `An open-weights release triggers an emergency multilateral summit that restructures compute licensing overnight.`,
  ];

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
    regime_tags: spec.regime_tags,
  };
}

export async function generateNarrativeWithOptionalOllama(
  parameters: ParameterConfig,
  parameterSetId: string,
  generationMethod: GenerationMethod,
  randomSeed: number | null,
  useOllama = false,
  modelName = "qwen2.5:3b"
): Promise<{
  payload: ScenarioPayload;
  modelUsed: string;
  usedOllama: boolean;
}> {
  if (useOllama) {
    const host = process.env.OLLAMA_HOST || "http://localhost:11434";
    const spec = mapToScenarioSpecification(
      parameters,
      parameterSetId,
      generationMethod,
      randomSeed
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const prompt = `You are a rigorous Artificial Superintelligence foresight analyst. Write one speculative future scenario exploring the ASI development pathway described below.\n\n${spec.prompt_context}\n\nReturn only a valid JSON object matching title, executive_summary, target_horizon_years, emergence_profile, narrative_arcs (catalyst, acceleration, inflection_point, stabilization), implications (economic, geopolitical, societal, alignment), wildcards, regime_tags.`;
      const res = await fetch(`${host}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: modelName,
          prompt,
          stream: false,
          format: "json",
          options: randomSeed !== null ? { seed: randomSeed } : undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { response?: string };
        if (data.response) {
          const parsed = JSON.parse(data.response) as ScenarioPayload;
          if (parsed && typeof parsed.title === "string") {
            return { payload: parsed, modelUsed: modelName, usedOllama: true };
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic parameter-faithful synthesizer when Ollama is offline
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    payload: synthesizeScenarioPayload(
      parameters,
      parameterSetId,
      generationMethod,
      randomSeed
    ),
    modelUsed: "oasios-deterministic-synthesizer",
    usedOllama: false,
  };
}
