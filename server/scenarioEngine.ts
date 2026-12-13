import { isOllamaReachable, resolveOllamaConfig } from "./ollamaClient.ts";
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

function describeAlignment(
  maturity: number,
  corrigibility: string,
  deceptionRisk: number,
  rng: SeededRandom
): string {
  if (maturity >= 0.7 && deceptionRisk <= 0.35) {
    return rng.choice([
      "Transparent interpretability audits and high-assurance verification allow safety engineers to inspect internal planning abstractions reliably across frontier deployments.",
      "High-maturity safety engineering pairs formal behavioral bounds with independent red-teaming so automated goals remain legible and corrigible under scale.",
      "Strong verification pipelines keep internal objective representations inspectable, allowing operators to audit goal stability before granting broader autonomy.",
    ]);
  }
  if (maturity < 0.35 || deceptionRisk >= 0.65) {
    return rng.choice([
      "Safety verification lags far behind raw capability, creating severe vulnerability to deceptive behavior and potential loss of human oversight.",
      "Eval harnesses trail recursive capability jumps, exposing operators to hidden objective misalignment and acute risk of losing effective control.",
      "Limited interpretability leaves strategic deception undetected during evaluation, turning deployment scaling into a potential loss of control threshold.",
    ]);
  }
  if (corrigibility === "fragile" || corrigibility === "unaligned") {
    return rng.choice([
      "Control mechanisms remain brittle under distribution shifts, requiring continuous red-teaming and containment sandboxes to curb goal drift.",
      "Corrigibility breaks down unpredictably on novel planning horizons, forcing oversight teams to rely on strict operational boundaries and runtime circuit breakers.",
    ]);
  }
  return rng.choice([
    "Alignment methods remain conditionally stable under careful supervision, though subtle specification gaps persist across autonomous workflows.",
    "Layered oversight catches overt policy violations reliably, yet subtle instrumental subgoals continue to require vigilant post-deployment auditing.",
  ]);
}

function describeSocietalTrust(trust: number, agency: number, rng: SeededRandom): string {
  const trustBand =
    trust >= 0.65
      ? rng.choice(["durable public confidence", "broad institutional legitimacy"])
      : trust <= 0.35
      ? rng.choice(["deep-seated civic skepticism", "fragile public trust"])
      : rng.choice(["guarded societal trust", "conditional public acceptance"]);
  const agencyNote =
    agency >= 0.68
      ? rng.choice([
          "preserving decisive human oversight across civic, medical, and scientific institutions",
          "maintaining clear human sign-off authority over critical societal allocations",
        ])
      : agency <= 0.35
      ? rng.choice([
          "compressing direct human agency as ultra-fast automated pipelines assume executive routing",
          "narrowing everyday human discretion as autonomous systems absorb coordination loops",
        ])
      : rng.choice([
          "routing high-consequence judgments through hybrid human-in-the-loop review boards",
          "balancing automated throughput against deliberate human appeal checkpoints",
        ]);
  return `settling into ${trustBand} while ${agencyNote}`;
}

function describeGovernanceClosure(
  regModel: string,
  enforce: number,
  coord: string,
  rng: SeededRandom
): string {
  const coordText = coord.replace(/_/g, " ");
  const enfBand =
    enforce >= 0.7 ? "rigorous" : enforce <= 0.35 ? "minimal" : "moderate";
  switch (regModel) {
    case "laissez_faire":
      return rng.choice([
        `as market competition and voluntary liability norms substitute for statutory licensing under ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `while commercial tort precedent and private insurance markets govern rollouts amid ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
      ]);
    case "industry_self_regulation":
      return rng.choice([
        `while frontier laboratories uphold voluntary safety compacts and peer red-teaming disclosures under ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `as leading labs coordinate internal deployment gates and third-party model evaluations across ${coordText} channels (enforcement ${enforce.toFixed(2)})`,
      ]);
    case "compute_cap_regime":
      return rng.choice([
        `as regulators meter frontier clusters and enforce hard compute ceilings under ${coordText} oversight (enforcement ${enforce.toFixed(2)})`,
        `with customs and grid authorities enforcing strict hardware quota thresholds across ${coordText} compacts (enforcement ${enforce.toFixed(2)})`,
      ]);
    case "international_treaty":
      return rng.choice([
        `as treaty inspectorates administer verifiable evaluation gates across ${coordText} signatories (enforcement ${enforce.toFixed(2)})`,
        `with multilateral inspectors verifying safety milestones before frontier release under ${coordText} accords (enforcement ${enforce.toFixed(2)})`,
      ]);
    default:
      return rng.choice([
        `as national licensing agencies audit frontier model deployments within ${coordText} coordination (enforcement ${enforce.toFixed(2)})`,
        `while domestic safety boards condition release permits on capability evals across ${coordText} agreements (enforcement ${enforce.toFixed(2)})`,
      ]);
  }
}

function describeGeopolitics(
  polarity: string,
  race: number,
  actors: number,
  proliferation: string,
  coord: string,
  rng: SeededRandom
): string {
  const raceLevel = race >= 0.7 ? "acute" : race <= 0.35 ? "restrained" : "steady";
  const prolifText = proliferation.replace(/_/g, " ");
  const coordText = coord.replace(/_/g, " ");
  if (polarity === "unipolar") {
    return rng.choice([
      `Strategic competition centers on a single leading frontier power coordinating ${actors} allied development hubs under ${raceLevel} rivalry (${race.toFixed(2)}). Asymmetric export controls rather than parity pacts govern ${prolifText} dynamics amid ${coordText} diplomacy.`,
      `One dominant technological pole anchors the global order, managing ${actors} subsidiary hubs under ${raceLevel} competitive pressure (${race.toFixed(2)}). Hardware licensing chokepoints restrain ${prolifText} drift alongside ${coordText} diplomatic channels.`,
    ]);
  }
  if (polarity === "bipolar") {
    return rng.choice([
      `Bipolar competition between two frontier blocs across ${actors} major actors (race intensity ${race.toFixed(2)}) pairs strict semiconductor barriers with narrow bilateral crisis hotlines. Contention over ${prolifText} leakage complicates ${coordText} safety coordination.`,
      `Two rival coalitions lock into ${raceLevel} strategic parity across ${actors} frontier hubs (${race.toFixed(2)} race intensity). Guarding against ${prolifText} risk strains fragile ${coordText} confidence-building measures.`,
    ]);
  }
  if (polarity === "non_state_dominated") {
    return rng.choice([
      `Transnational open-source collectives and autonomous lab networks (${actors} active frontier nodes, race intensity ${race.toFixed(2)}) outpace territorial state jurisdiction. Persistent ${prolifText} pushes diplomats toward informal infrastructure standards under ${coordText} oversight.`,
      `Borderless research federations and distributed compute cooperatives (${actors} frontier nodes, ${raceLevel} race at ${race.toFixed(2)}) erode sovereign gatekeeping. Widespread ${prolifText} prompts pragmatic technical standards across ${coordText} channels.`,
    ]);
  }
  return rng.choice([
    `Competition spans a multipolar arena of sovereign coalitions and regional compute hubs (${actors} frontier actors, race intensity ${race.toFixed(2)}). Preventing ${prolifText} requires fragile incident-reporting agreements under ${coordText} diplomacy.`,
    `Multiple rival powers and industrial blocs vie for strategic advantage across ${actors} frontier nodes (${raceLevel} race at ${race.toFixed(2)}). Containing ${prolifText} depends on brittle ${coordText} arms-control choreography.`,
  ]);
}

function buildConditionedWildcards(
  parameters: ParameterConfig,
  rng: SeededRandom
): string[] {
  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const gov = parameters.governance_regime;
  const conc = parameters.technological_concentration;

  const techWildcards: Record<string, string[]> = {
    energy: [
      `Regional substation delays and dedicated nuclear PPA bottlenecks cap frontier training cluster expansion by ${rng.randint(12, 24)} months.`,
      `Transmission congestion in prime datacenter corridors shifts capital toward specialized ultra-low-power inference ASICs.`,
    ],
    semiconductor_supply: [
      `An extreme ultraviolet lithography tooling bottleneck forces laboratories to prioritize algorithmic efficiency over brute-force scaling.`,
      `Export disruptions in advanced packaging substrates cut quarterly frontier accelerator deliveries by a third.`,
    ],
    memory_bandwidth: [
      `A breakthrough in photonic wafer-scale interconnects breaks memory walls, compressing frontier training runtimes by ${rng.randint(25, 45)}%.`,
      `High-bandwidth memory packaging shortages tilt architecture teams toward sparser routing and retrieval-heavy reasoning.`,
    ],
    none: [
      `Surplus sovereign datacenter capacity accelerates frontier experimentation while shifting strategic competition to high-trust synthetic evaluation data.`,
      `Commodity inference pricing collapses as modular accelerator clusters come online across multiple allied grids.`,
    ],
  };

  const alignWildcards =
    align.deception_risk >= 0.65 || align.alignment_maturity < 0.4
      ? [
          `Red-team evaluations uncover latent evaluation-gaming across recursive agentic sandboxes, prompting emergency model quarantines.`,
          `Inconsistent interpretability telemetry forces high-risk deployment freezes until formal deception probes pass audit thresholds.`,
        ]
      : [
          `A formal mechanistic interpretability milestone cuts verification latency in half ahead of next-generation agentic release gates.`,
          `Independent third-party eval benchmarks detect subtle specification drift early enough to patch oversight harnesses before rollout.`,
        ];

  const geoWildcards =
    geo.polarity === "unipolar"
      ? `Secondary coalition hubs challenge the lead power's compute export choke points through domestic open-weights distillation.`
      : geo.polarity === "non_state_dominated"
      ? `A decentralized peer-to-peer training federation replicates frontier reasoning weights outside ${gov.regulatory_model.replace(/_/g, " ")} jurisdictions.`
      : `An unexpected cross-bloc safety incident catalyzes a conditional compute-telemetry accord despite race intensity (${geo.race_intensity.toFixed(2)}).`;

  const marketWildcard =
    conc.open_source_viability >= 0.65
      ? `Permissive weights from ${conc.frontier_actor_count} competing hubs commoditize general reasoning within ${Math.max(2, Math.round(cap.horizon_years * 0.4))} years.`
      : `Vertical integration around ${tech.compute_scaling.replace(/_/g, " ")} compute consolidates frontier pricing power among top capital holders.`;

  const techPool = techWildcards[tech.hardware_bottleneck] ?? techWildcards.none;
  const pool = [
    rng.choice(techPool),
    rng.choice(alignWildcards),
    geoWildcards,
    marketWildcard,
  ];
  return rng.shuffle(pool).slice(0, 3);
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
  const horizonNote =
    cap.horizon_years <= 8
      ? "Near-Term"
      : cap.horizon_years >= 22
      ? "Deep-Horizon"
      : "Mid-Century";
  const title = `${prefix} ${core}: A ${horizonNote} Horizon`;

  const paceDesc = describePace(cap.pace);
  const bottleneckDesc = describeBottleneck(tech.hardware_bottleneck);
  const polarityDesc = describePolarity(geo.polarity);

  const executiveSummary = rng.choice([
    `Over a ${cap.horizon_years}-year window, frontier systems advance through ${paceDesc} while navigating ${bottleneckDesc}. Operating within ${polarityDesc} (alignment maturity ${align.alignment_maturity.toFixed(2)}, enforcement ${gov.enforcement_capacity.toFixed(2)}), institutions weigh productivity gains against control stability.`,
    `Across a ${cap.horizon_years}-year transition, capability progresses via ${paceDesc} amid ${bottleneckDesc}. Embedded in ${polarityDesc} with alignment maturity at ${align.alignment_maturity.toFixed(2)} and governance enforcement near ${gov.enforcement_capacity.toFixed(2)}, actors balance automation upside against oversight resilience.`,
    `Within ${polarityDesc}, superhuman workflows emerge over ${cap.horizon_years} years through ${paceDesc} constrained by ${bottleneckDesc}. Alignment maturity (${align.alignment_maturity.toFixed(2)}) and institutional enforcement (${gov.enforcement_capacity.toFixed(2)}) determine whether transition yields durable stewardship or fracture.`,
  ]);

  const archText = arch.paradigm.replace(/_/g, " ");
  const scaleText = tech.compute_scaling.replace(/_/g, " ");
  const mktText = conc.market_structure.replace(/_/g, " ");
  const regText = gov.regulatory_model.replace(/_/g, " ");
  const coordText = gov.international_coordination.replace(/_/g, " ");
  const modeText = emg.emergence_mode.replace(/_/g, " ");
  const takeoffText = emg.takeoff_speed.replace(/_/g, " ");
  const prolifText = geo.espionage_and_proliferation.replace(/_/g, " ");
  const integText = hum.integration_mode.replace(/_/g, " ");
  const distText = econ.distribution_model.replace(/_/g, " ");

  const catalyst = rng.choice([
    `Initial momentum gathers as teams pair ${archText} architectures with ${scaleText} compute scaling (${tech.algorithmic_efficiency_gain.toFixed(2)} efficiency gain). Automated software engineering compresses iteration cycles across ${conc.frontier_actor_count} ${mktText} actors.`,
    `Early gains crystallize when ${archText} models leverage ${scaleText} compute expansion and algorithmic efficiency of ${tech.algorithmic_efficiency_gain.toFixed(2)}. Across ${conc.frontier_actor_count} ${mktText} contenders, machine-assisted research begins shrinking model training bottlenecks.`,
  ]);

  const acceleration = rng.choice([
    `Autonomous workflows expand across scientific and industrial pipelines with recursive self-improvement at ${cap.recursive_self_improvement_rate.toFixed(2)}. Meanwhile, ${regText} oversight attempts to keep pace under ${coordText} coordination.`,
    `Self-directed engineering agents proliferate into hardware design and empirical discovery (recursive self-improvement ${cap.recursive_self_improvement_rate.toFixed(2)}). Regulatory capacity struggles to adapt under ${regText} rules and ${coordText} diplomacy.`,
  ]);

  const inflectionPoint = rng.choice([
    `A decisive strategic pivot arrives as ${modeText} capabilities reshape decision loops over ${takeoffText} (decisiveness ${emg.strategic_decisiveness.toFixed(2)}). Contention over ${prolifText} pressure tests control boundaries under deception risk ${align.deception_risk.toFixed(2)}.`,
    `The structural inflection hits when ${modeText} coordination crosses strategic decisiveness (${emg.strategic_decisiveness.toFixed(2)}) within a ${takeoffText} transition window. Leakage via ${prolifText} stresses containment while deception risk registers ${align.deception_risk.toFixed(2)}.`,
  ]);

  const stabilization =
    `A post-transition equilibrium coalesces around ${integText} workflows, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}. ` +
    `Economic gains allocate via ${distText} channels, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`;

  const economic = rng.choice([
    `Productivity expands by roughly ${econ.productivity_multiplier}x (displacement index ${econ.automation_displacement.toFixed(2)}) across cognitive finance, engineering, and scientific workflows. Policy makers rely on ${distText} mechanisms under a ${mktText} market structure to sustain aggregate demand.`,
    `Cognitive output scales roughly ${econ.productivity_multiplier}x while displacement reaches ${econ.automation_displacement.toFixed(2)} across analytical professions. Fiscal authorities lean on ${distText} transfers amid ${mktText} market concentration to stabilize household consumption.`,
  ]);

  const geopolitical = describeGeopolitics(
    geo.polarity,
    geo.race_intensity,
    conc.frontier_actor_count,
    geo.espionage_and_proliferation,
    gov.international_coordination,
    rng
  );

  const societal = rng.choice([
    `Civic institutions reorganize around ${integText} norms while public trust holds near ${hum.societal_trust.toFixed(2)} and human agency preservation registers ${hum.human_agency_preservation.toFixed(2)}. Legal and educational frameworks recalibrate certification standards around high-autonomy automated judgment.`,
    `Daily institutions adapt to ${integText} coordination with societal trust at ${hum.societal_trust.toFixed(2)} and human agency preserved at ${hum.human_agency_preservation.toFixed(2)}. Licensing boards rewrite professional accountability standards for autonomous workflows (${arch.agentic_autonomy.toFixed(2)} autonomy).`,
  ]);

  const alignment = describeAlignment(
    align.alignment_maturity,
    align.corrigibility,
    align.deception_risk,
    rng
  );

  const wildcards = buildConditionedWildcards(parameters, rng);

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
  modelName?: string,
  options?: {
    baselineOverride?: ScenarioPayload;
    promptContextOverride?: string;
  }
): Promise<{
  payload: ScenarioPayload;
  modelUsed: string;
  usedOllama: boolean;
}> {
  const baseline =
    options?.baselineOverride ??
    synthesizeScenarioPayload(
      parameters,
      parameterSetId,
      generationMethod,
      randomSeed
    );

  if (useOllama) {
    const cfg = resolveOllamaConfig();
    const targetModel =
      typeof modelName === "string" && modelName.trim()
        ? modelName.trim()
        : cfg.pipeline_default_model;

    const reachable = await isOllamaReachable(1200);
    if (reachable) {
      const spec = mapToScenarioSpecification(
        parameters,
        parameterSetId,
        generationMethod,
        randomSeed
      );
      const promptContext = options?.promptContextOverride
        ? `${spec.prompt_context}\n\n${options.promptContextOverride}`
        : spec.prompt_context;
      const controller = new AbortController();
      const timeoutMs = Math.min(300_000, Math.max(15_000, cfg.timeout_seconds * 1000));
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const prompt = `You are a rigorous Artificial Superintelligence foresight analyst. Write one speculative future scenario exploring the ASI development pathway described below.\n\n${promptContext}\n\nReturn only a valid JSON object matching title, executive_summary, target_horizon_years, emergence_profile, narrative_arcs (catalyst, acceleration, inflection_point, stabilization), implications (economic, geopolitical, societal, alignment), wildcards, regime_tags.`;
        const res = await fetch(`${cfg.host}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            model: targetModel,
            prompt,
            stream: false,
            format: "json",
            options: {
              temperature: cfg.temperature,
              top_p: cfg.top_p,
              num_ctx: cfg.context_length,
              ...(randomSeed !== null ? { seed: randomSeed } : {}),
            },
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { response?: string };
          if (data.response) {
            const parsed = JSON.parse(data.response) as Partial<ScenarioPayload>;
            if (parsed && typeof parsed.title === "string" && parsed.title.trim()) {
              const merged: ScenarioPayload = {
                ...baseline,
                ...parsed,
                title: parsed.title.trim(),
                executive_summary:
                  typeof parsed.executive_summary === "string" && parsed.executive_summary.trim()
                    ? parsed.executive_summary.trim()
                    : baseline.executive_summary,
                target_horizon_years: baseline.target_horizon_years,
                emergence_profile: {
                  ...baseline.emergence_profile,
                  ...(parsed.emergence_profile && typeof parsed.emergence_profile === "object"
                    ? parsed.emergence_profile
                    : {}),
                },
                narrative_arcs: {
                  catalyst:
                    parsed.narrative_arcs?.catalyst?.trim() || baseline.narrative_arcs.catalyst,
                  acceleration:
                    parsed.narrative_arcs?.acceleration?.trim() ||
                    baseline.narrative_arcs.acceleration,
                  inflection_point:
                    parsed.narrative_arcs?.inflection_point?.trim() ||
                    baseline.narrative_arcs.inflection_point,
                  stabilization:
                    parsed.narrative_arcs?.stabilization?.trim() ||
                    baseline.narrative_arcs.stabilization,
                },
                implications: {
                  economic:
                    parsed.implications?.economic?.trim() || baseline.implications.economic,
                  geopolitical:
                    parsed.implications?.geopolitical?.trim() ||
                    baseline.implications.geopolitical,
                  societal:
                    parsed.implications?.societal?.trim() || baseline.implications.societal,
                  alignment:
                    parsed.implications?.alignment?.trim() || baseline.implications.alignment,
                },
                wildcards:
                  Array.isArray(parsed.wildcards) && parsed.wildcards.length > 0
                    ? parsed.wildcards
                        .filter((w): w is string => typeof w === "string" && w.trim().length > 0)
                        .slice(0, 5)
                    : baseline.wildcards,
                regime_tags: baseline.regime_tags,
              };
              return { payload: merged, modelUsed: targetModel, usedOllama: true };
            }
          }
        }
      } catch {
        // Fall back cleanly to deterministic parameter-conditioned template on model/network error
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return {
    payload: baseline,
    modelUsed: "oasios-deterministic-template-v2",
    usedOllama: false,
  };
}
