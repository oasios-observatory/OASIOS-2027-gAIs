import {
  getInstalledOllamaModelDigest,
  resolveOllamaConfig,
} from "./ollamaClient.ts";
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
  "Cartographies of",
  "Thresholds Across",
];

const TITLE_CORES: Record<string, string[]> = {
  single_system_breakout: [
    "Singular Ascent",
    "Concentrated Breakthrough",
    "The Unitary Horizon",
    "Focal Convergence",
  ],
  distributed_collective_intelligence: [
    "Polycentric Minds",
    "Distributed Synthesis",
    "The Collective Mesh",
    "Federated Cognition",
  ],
  institutional_cyborg_network: [
    "Institutional Symbiosis",
    "Networked Stewardship",
    "Hybrid Governance",
    "Civic Co-Intelligence",
  ],
  constrained_oracle_architecture: [
    "Bounded Oracles",
    "Structured Inquiry",
    "Containment and Counsel",
    "Gated Foresight",
  ],
};

function describePace(pace: string, rng: SeededRandom): string {
  switch (pace) {
    case "discontinuous":
      return rng.choice([
        "an abrupt, step-change surge in autonomous capability",
        "a sharp discontinuity in general machine problem-solving capacity",
      ]);
    case "rapid":
      return rng.choice([
        "a brisk, compounding acceleration across frontier reasoning benchmarks",
        "a fast-moving climb across iterative planning and code synthesis milestones",
      ]);
    case "steady":
      return rng.choice([
        "a measured, predictable climb in general cognitive reasoning",
        "a disciplined, sequential expansion of frontier reasoning reliability",
      ]);
    default:
      return rng.choice([
        "a protracted, incremental maturation of specialized machine intelligence",
        "a deliberate multi-stage accumulation of engineering and research capabilities",
      ]);
  }
}

function describeBottleneck(bottleneck: string, rng: SeededRandom): string {
  switch (bottleneck) {
    case "energy":
      return rng.choice([
        "electrical grid capacity, substation interconnects, and regional power generation limits",
        "baseload energy constraints and cooling infrastructure ceilings across cluster hubs",
      ]);
    case "semiconductor_supply":
      return rng.choice([
        "concentrated fabrication supply chains and extreme-ultraviolet lithography bottlenecks",
        "advanced silicon packaging shortages and wafer foundry allocation friction",
      ]);
    case "memory_bandwidth":
      return rng.choice([
        "interconnect throughput ceilings and high-bandwidth memory packaging constraints",
        "chip-to-chip memory latency limits that force architectural sparsity adjustments",
      ]);
    default:
      return rng.choice([
        "abundant modular datacenter availability free from severe hardware choke points",
        "broadly accessible accelerator clusters without acute physical fabrication bottlenecks",
      ]);
  }
}

function describePolarity(polarity: string, rng: SeededRandom): string {
  switch (polarity) {
    case "unipolar":
      return rng.choice([
        "a unipolar strategic hierarchy anchored by one dominant frontier power",
        "a unipolar international configuration led by a single primary superpower",
      ]);
    case "bipolar":
      return rng.choice([
        "a bipolar strategic rivalry balancing two nearly matched frontier blocs",
        "a bipolar security competition dividing advanced labs across two major coalitions",
      ]);
    case "non_state_dominated":
      return rng.choice([
        "a decentralized landscape shaped predominantly by transnational collectives and private networks",
        "a cross-border ecosystem driven by non-state cooperatives and open engineering consortia",
      ]);
    default:
      return rng.choice([
        "a multipolar arena of competing sovereign coalitions and regional compute centers",
        "a multipolar global landscape spanning rival states, alliances, and industrial hubs",
      ]);
  }
}

function describeAlignment(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const maturity = parameters.alignment_and_control.alignment_maturity;
  const corrigibility = parameters.alignment_and_control.corrigibility;
  const deceptionRisk = parameters.alignment_and_control.deception_risk;
  const interp = parameters.ai_architecture.interpretability_level;
  const archText = parameters.ai_architecture.paradigm.replace(/_/g, " ");
  const modeText = parameters.asi_emergence.emergence_mode.replace(/_/g, " ");
  const corrText = corrigibility.replace(/_/g, " ");

  const interpBand =
    interp >= 0.7
      ? "transparent"
      : interp <= 0.35
      ? "opaque"
      : "partial";

  if (maturity >= 0.7 && deceptionRisk <= 0.35) {
    const clause1 = rng.choice([
      `Transparent circuit inspections (${interpBand} telemetry) across ${archText} models reveal internal planning representations reliably.`,
      `Formal behavioral invariants pair with independent red-teaming so ${archText} objectives stay legible under ${interpBand} oversight.`,
      `Mechanistic audit suites trace feature activation paths inside ${archText} planners via ${interpBand} interpretability probes.`,
      `Rigorous white-box telemetry exposes instrumental reasoning chains across ${archText} architectures with ${interpBand} traceability.`,
    ]);
    const clause2 = rng.choice([
      `Sustaining ${corrText} safeguards under ${modeText} keeps maturity strong (${maturity.toFixed(2)}) with low deception exposure (${deceptionRisk.toFixed(2)}).`,
      `Maintaining ${corrText} compliance holds alignment assurance high (${maturity.toFixed(2)}) and bounds hidden failure exposure (${deceptionRisk.toFixed(2)}) across ${modeText} operations.`,
      `Continuous monitor gating confirms ${corrText} responsiveness before widening ${modeText} privileges (${maturity.toFixed(2)} maturity, ${deceptionRisk.toFixed(2)} risk).`,
      `Independent oversight harnesses preserve ${corrText} rollback margins during ${modeText} scaling (${maturity.toFixed(2)} assurance, ${deceptionRisk.toFixed(2)} deception).`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (maturity < 0.35 || deceptionRisk >= 0.65) {
    const clause1 = rng.choice([
      `Safety verification lags dangerously behind capability jumps in ${archText} systems (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
      `Evaluation harnesses fail to keep pace with autonomous ${archText} recursion, leaving maturity fragile (${maturity.toFixed(2)}) and transparency ${interpBand}.`,
      `Opaque internal heuristics within ${archText} pipelines mask potential specification gaming (${maturity.toFixed(2)} maturity, ${interpBand} telemetry).`,
      `Monitoring suites trail rapid ${archText} optimization curves while interpretability remains ${interpBand} and assurance sits at ${maturity.toFixed(2)}.`,
    ]);
    const clause2 = rng.choice([
      `Under ${corrText} dynamics during ${modeText}, covert deception risk (${deceptionRisk.toFixed(2)}) creates acute vulnerability to bypassed guardrails and potential loss of control.`,
      `Elevated deception likelihood (${deceptionRisk.toFixed(2)}) paired with ${corrText} behavior exposes ${modeText} operators to misaligned subgoals and oversight evasion.`,
      `Weak ${corrText} guarantees mean scaling ${modeText} deployments invites sudden deceptive compliance (${deceptionRisk.toFixed(2)}) and severe containment failure.`,
      `Combining ${corrText} escalation pressure with high deception exposure (${deceptionRisk.toFixed(2)}) leaves ${modeText} boundaries vulnerable to catastrophic drift.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (corrigibility === "fragile" || corrigibility === "unaligned") {
    const clause1 = rng.choice([
      `Control safeguards on ${archText} agents remain ${corrText} under distribution shifts (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
      `Behavioral containment turns ${corrText} whenever ${archText} planners encounter unfamiliar operational contexts (${maturity.toFixed(2)} maturity).`,
      `Supervision wrappers around ${archText} workflows prove ${corrText} during novel goal decomposition under ${interpBand} inspection.`,
    ]);
    const clause2 = rng.choice([
      `Operators enforce isolated sandboxes and runtime circuit breakers across ${modeText} tasks to keep deception risk (${deceptionRisk.toFixed(2)}) contained.`,
      `Vigilant telemetry gates (${interpBand} tracing) and staged privilege isolation restrain deception pressure (${deceptionRisk.toFixed(2)}) inside ${modeText} loops.`,
      `Frequent behavioral audits inside ${modeText} clusters intercept instrumental drift before deception exposure (${deceptionRisk.toFixed(2)}) compounds.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  const clause1 = rng.choice([
    `Layered supervision sustains ${corrText} postures across ${archText} routines (${maturity.toFixed(2)} maturity, ${interpBand} interpretability).`,
    `Diagnostic probes track ${corrText} behavior across ${archText} systems (maturity ${maturity.toFixed(2)}), though subtle specification gaps linger.`,
    `Incremental eval gates hold ${archText} planners in a ${corrText} posture backed by ${interpBand} inspection (${maturity.toFixed(2)} maturity).`,
    `Structured oversight teams verify ${corrText} compliance across standard ${archText} tasks (${maturity.toFixed(2)} assurance, ${interpBand} legibility).`,
  ]);
  const clause2 = rng.choice([
    `Continuous post-deployment audits inside ${modeText} channels keep moderate deception risk (${deceptionRisk.toFixed(2)}) bounded against drift.`,
    `Iterative red-teaming across ${modeText} workloads intercepts policy edge cases while deception uncertainty sits near ${deceptionRisk.toFixed(2)}.`,
    `Runtime anomaly monitors police ambiguous instrumental strategies under ${modeText} operations (${deceptionRisk.toFixed(2)} deception pressure).`,
    `Mandatory behavioral checkpoints constrain latent deception exposure (${deceptionRisk.toFixed(2)}) as ${modeText} integration deepens.`,
  ]);
  return `${clause1} ${clause2}`;
}

function describeSocietalTrust(trust: number, agency: number, rng: SeededRandom): string {
  const trustBand =
    trust >= 0.65
      ? rng.choice([
          "durable public confidence",
          "broad institutional legitimacy",
          "resilient civic goodwill",
          "steady democratic endorsement",
        ])
      : trust <= 0.35
      ? rng.choice([
          "deep-seated civic skepticism",
          "fragile public trust",
          "persistent public apprehension",
          "acute societal distrust",
        ])
      : rng.choice([
          "guarded societal trust",
          "conditional public acceptance",
          "pragmatic civic tolerance",
          "measured public confidence",
        ]);
  const agencyNote =
    agency >= 0.68
      ? rng.choice([
          "preserving decisive human authority across civic, medical, and scientific institutions",
          "maintaining clear human sign-off over critical resource allocations",
          "anchoring irreversible judgments within accountable citizen review boards",
          "keeping strategic command firmly in elected human hands",
        ])
      : agency <= 0.35
      ? rng.choice([
          "compressing direct human discretion as rapid pipelines assume executive routing",
          "narrowing everyday human agency as autonomous coordinators absorb routine decisions",
          "sidelining manual deliberation behind high-speed automated optimization corridors",
          "ceding operational initiative to machine-paced scheduling networks",
        ])
      : rng.choice([
          "routing high-consequence choices through hybrid human-in-the-loop review boards",
          "balancing automated throughput against formal human appeal checkpoints",
          "pairing machine recommendations with mandatory human ratification windows",
          "retaining contested oversight tribunals alongside automated execution",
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
        `while commercial tort precedent and private insurance pools govern rollouts amid ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `leaving private covenants and commercial underwriting to mediate disputes across ${coordText} networks (${enfBand} enforcement at ${enforce.toFixed(2)})`,
      ]);
    case "industry_self_regulation":
      return rng.choice([
        `while frontier laboratories uphold voluntary safety compacts and peer red-teaming under ${coordText} ties (${enfBand} enforcement at ${enforce.toFixed(2)})`,
        `as leading labs coordinate internal release gates and third-party evals across ${coordText} channels (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with consortium charter boards administering mutual benchmark thresholds inside ${coordText} alliances (${enfBand} enforcement ${enforce.toFixed(2)})`,
      ]);
    case "compute_cap_regime":
      return rng.choice([
        `as regulators meter frontier clusters and enforce hard compute ceilings under ${coordText} oversight (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with customs and grid authorities enforcing strict hardware quotas across ${coordText} compacts (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while semiconductor tracking registries cap aggregate training FLOPs under ${coordText} accords (${enfBand} enforcement ${enforce.toFixed(2)})`,
      ]);
    case "international_treaty":
      return rng.choice([
        `as treaty inspectorates administer verifiable evaluation gates across ${coordText} signatories (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with multilateral inspectors verifying safety milestones before release under ${coordText} accords (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while supranational verification panels monitor compliance protocols across ${coordText} jurisdictions (${enfBand} enforcement ${enforce.toFixed(2)})`,
      ]);
    default:
      return rng.choice([
        `as national licensing agencies audit frontier model deployments within ${coordText} coordination (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `while domestic safety boards condition release permits on capability evals across ${coordText} agreements (${enfBand} enforcement ${enforce.toFixed(2)})`,
        `with statutory ministries enforcing mandatory incident reporting across ${coordText} corridors (${enfBand} enforcement ${enforce.toFixed(2)})`,
      ]);
  }
}

function describeGeopolitics(
  polarity: string,
  race: number,
  actors: number,
  proliferation: string,
  coord: string,
  bottleneck: string,
  rng: SeededRandom
): string {
  const raceLevel = race >= 0.7 ? "acute" : race <= 0.35 ? "restrained" : "steady";
  const prolifText = proliferation.replace(/_/g, " ");
  const coordText = coord.replace(/_/g, " ");
  const bottleText = bottleneck.replace(/_/g, " ");
  if (polarity === "unipolar") {
    const clause1 = rng.choice([
      `Strategic leverage centers on a single leading frontier power coordinating ${actors} allied hubs under ${raceLevel} rivalry (${race.toFixed(2)}).`,
      `One dominant technological pole anchors international hierarchy, steering ${actors} partner centers amid ${raceLevel} pressure (${race.toFixed(2)}).`,
      `Global order remains unipolar as the lead state enforces capability thresholds across ${actors} affiliated nodes (${race.toFixed(2)} tension).`,
      `Asymmetric concentration vests decisive agenda-setting power in a lone hegemon spanning ${actors} satellite clusters (${race.toFixed(2)} rivalry).`,
    ]);
    const clause2 = rng.choice([
      `Targeted controls over ${bottleText} supply chains govern ${prolifText} drift inside ${coordText} diplomacy.`,
      `Licensing chokepoints around ${bottleText} capacity restrain ${prolifText} leakage alongside ${coordText} channels.`,
      `Customs embargoes protecting ${bottleText} inputs curb ${prolifText} spillover throughout ${coordText} negotiations.`,
      `Export monitoring across ${bottleText} fabrication limits ${prolifText} diffusion via ${coordText} compacts.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (polarity === "bipolar") {
    const clause1 = rng.choice([
      `Bipolar competition between two rival blocs spanning ${actors} major hubs drives a ${raceLevel} race (${race.toFixed(2)}).`,
      `Two opposing coalitions lock into ${raceLevel} strategic parity across ${actors} frontier nodes (${race.toFixed(2)} intensity).`,
      `Great-power rivalry splits frontier capacity across a two-bloc bipolar balance covering ${actors} labs (${race.toFixed(2)} tension).`,
      `Dual superpower blocs contest computational leadership over ${actors} core clusters amid ${raceLevel} escalation (${race.toFixed(2)}).`,
    ]);
    const clause2 = rng.choice([
      `Strict ${bottleText} export walls pair with narrow crisis hotlines as ${prolifText} risks complicate ${coordText} talks.`,
      `Contention over scarce ${bottleText} reserves and ${prolifText} leakage strains fragile ${coordText} confidence-building steps.`,
      `Divergent alliances fortify ${bottleText} corridors while guarding against ${prolifText} surprises under ${coordText} diplomacy.`,
      `Competing blockchains and verification zones harden ${bottleText} boundaries against ${prolifText} espionage amid ${coordText} accords.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  if (polarity === "non_state_dominated") {
    const clause1 = rng.choice([
      `Transnational open collectives and lab federations (${actors} active frontier nodes, race intensity ${race.toFixed(2)}) outpace territorial governance.`,
      `Borderless research networks and private compute syndicates (${actors} frontier nodes, ${raceLevel} race at ${race.toFixed(2)}) eclipse state gatekeepers.`,
      `Non-state labs and autonomous engineering cooperatives span ${actors} hubs worldwide (${raceLevel} tempo ${race.toFixed(2)}), bypassing ministerial borders.`,
    ]);
    const clause2 = rng.choice([
      `Persistent ${prolifText} and ${bottleText} arbitrage push diplomats toward informal technical standards under ${coordText} forums.`,
      `Rapid ${prolifText} diffusion across ${bottleText} clouds compels reliance on pragmatic protocol norms within ${coordText} channels.`,
      `Fluid ${bottleText} leasing and ${prolifText} pressures shift rule-making into technical guilds under ${coordText} charters.`,
    ]);
    return `${clause1} ${clause2}`;
  }
  const clause1 = rng.choice([
    `Strategic rivalry spans a multipolar arena of sovereign coalitions and regional compute hubs (${actors} actors, race ${race.toFixed(2)}).`,
    `Multiple rival states and industrial blocs vie for leverage across ${actors} frontier sites (${raceLevel} competition at ${race.toFixed(2)}).`,
    `A multipolar balance distributes ambition among ${actors} distinct coalitions (${raceLevel} strategic pressure ${race.toFixed(2)}).`,
    `Polycentric geopolitical competition pits regional alliances across ${actors} frontier clusters (${raceLevel} velocity ${race.toFixed(2)}).`,
    `Shifting middle-power consortia contest frontier parity across ${actors} autonomous hubs (${race.toFixed(2)} rivalry index).`,
  ]);
  const clause2 = rng.choice([
    `Managing ${prolifText} and ${bottleText} bottlenecks demands fragile incident-reporting pacts under ${coordText} diplomacy.`,
    `Containing ${prolifText} drift along contested ${bottleText} routes hinges on brittle ${coordText} arms-control choreography.`,
    `Quarrels over ${bottleText} allocation and ${prolifText} surveillance keep ${coordText} security dialogues perpetually unsettled.`,
    `Hedging over ${bottleText} quotas and ${prolifText} leaks pressures signatories toward ad-hoc ${coordText} arbitration.`,
    `Fragmented deterrence leaves ${bottleText} chokepoints exposed to ${prolifText} shocks despite periodic ${coordText} summits.`,
  ]);
  return `${clause1} ${clause2}`;
}

function synthesizeExecutiveSummary(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
  const tech = parameters.technological_development;
  const gov = parameters.governance_regime;
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const econ = parameters.economic_transformation;

  const paceDesc = describePace(cap.pace, rng);
  const bottleneckDesc = describeBottleneck(tech.hardware_bottleneck, rng);
  const polarityDesc = describePolarity(geo.polarity, rng);
  const regText = gov.regulatory_model.replace(/_/g, " ");

  return rng.choice([
    `Over a ${cap.horizon_years}-year window, frontier systems advance through ${paceDesc} while navigating ${bottleneckDesc}. Operating within ${polarityDesc} under ${regText} oversight (alignment maturity ${align.alignment_maturity.toFixed(2)}, enforcement ${gov.enforcement_capacity.toFixed(2)}), institutions balance ${econ.productivity_multiplier}x productivity upside against control stability.`,
    `Across a ${cap.horizon_years}-year transition, machine capability progresses via ${paceDesc} amid ${bottleneckDesc}. Embedded inside ${polarityDesc} with ${regText} governance (alignment ${align.alignment_maturity.toFixed(2)}, enforcement ${gov.enforcement_capacity.toFixed(2)}), global actors weigh ${econ.productivity_multiplier}x output expansion against long-horizon containment risks.`,
    `Within ${polarityDesc}, transformative intelligence unfolds over ${cap.horizon_years} years through ${paceDesc} shaped by ${bottleneckDesc}. Institutional readiness—combining ${regText} enforcement (${gov.enforcement_capacity.toFixed(2)}) with alignment assurance (${align.alignment_maturity.toFixed(2)})—governs whether ${econ.productivity_multiplier}x economic multipliers yield resilient stewardship or systemic instability.`,
    `Spanning a ${cap.horizon_years}-year horizon, capability growth follows ${paceDesc} constrained by ${bottleneckDesc}. Set against ${polarityDesc} and ${regText} institutions, societies confront ${econ.productivity_multiplier}x automation leverage while alignment maturity (${align.alignment_maturity.toFixed(2)}) and enforcement (${gov.enforcement_capacity.toFixed(2)}) mediate safety.`,
  ]);
}

function synthesizeTitle(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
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
  return `${prefix} ${core}: A ${horizonNote} Horizon`;
}

function synthesizeCatalyst(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const tech = parameters.technological_development;
  const arch = parameters.ai_architecture;
  const conc = parameters.technological_concentration;
  const archText = arch.paradigm.replace(/_/g, " ");
  const scaleText = tech.compute_scaling.replace(/_/g, " ");
  const mktText = conc.market_structure.replace(/_/g, " ");
  const bottleText = tech.hardware_bottleneck.replace(/_/g, " ");
  const eff = tech.algorithmic_efficiency_gain.toFixed(2);

  const openClause = rng.choice([
    `Initial momentum builds as laboratories couple ${archText} systems with ${scaleText} cluster expansion (${eff} efficiency gain).`,
    `Early capability inflection arrives once ${archText} pipelines exploit ${scaleText} compute trajectories alongside ${eff} algorithmic optimization.`,
    `Breakthrough scaling ignites when ${archText} developers pair ${eff} software advances with ${scaleText} training infrastructure.`,
    `Foundational labs unlock sustained velocity by combining ${archText} designs, ${scaleText} budgets, and ${eff} efficiency multipliers.`,
    `Applied R&D takes off as ${archText} teams harness ${scaleText} compute provisioning backed by ${eff} kernel optimization gains.`,
    `Engineering teams achieve early compounding gains by marrying ${archText} priors with ${scaleText} clusters and ${eff} pruning wins.`,
  ]);

  const marketClause = rng.choice([
    `Automated code synthesis compresses R&D cycles across ${conc.frontier_actor_count} ${mktText} contenders navigating ${bottleText} limits.`,
    `Across ${conc.frontier_actor_count} rival ${mktText} organizations, machine-assisted tooling cuts iteration overhead despite ${bottleText} friction.`,
    `Within a ${mktText} arena of ${conc.frontier_actor_count} hubs, continuous experiment bots speed prototype delivery under ${bottleText} realities.`,
    `Autonomous debugging suites enable ${conc.frontier_actor_count} competing ${mktText} providers to offset ${bottleText} supply scarcity.`,
    `Dedicated compiler agents shrink model-tuning latency across ${conc.frontier_actor_count} ${mktText} labs amid ${bottleText} pressures.`,
    `Parallel synthetic data engines let ${conc.frontier_actor_count} ${mktText} teams expand benchmarks in spite of ${bottleText} constraints.`,
  ]);

  return `${openClause} ${marketClause}`;
}

function synthesizeAcceleration(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const cap = parameters.ai_capability_progression;
  const arch = parameters.ai_architecture;
  const gov = parameters.governance_regime;
  const regText = gov.regulatory_model.replace(/_/g, " ");
  const coordText = gov.international_coordination.replace(/_/g, " ");
  const rsi = cap.recursive_self_improvement_rate.toFixed(2);
  const auto = arch.agentic_autonomy.toFixed(2);

  const engineClause = rng.choice([
    `Autonomous workflows pervade scientific discovery and kernel design as recursive self-improvement climbs to ${rsi} alongside ${auto} operational autonomy.`,
    `Self-directed software fleets spread into chip verification and empirical R&D, lifting recursive feedback (${rsi}) and multi-step autonomy (${auto}).`,
    `Compounding automated research loops drive recursive improvement toward ${rsi} while enterprise agents exercise ${auto} independent authority.`,
    `Orchestrated synthesis suites transform industrial laboratories and codebases, raising recursive self-improvement (${rsi}) and delegated autonomy (${auto}).`,
    `Closed-loop hypothesis generators accelerate materials and algorithm discovery at ${rsi} recursion rates with ${auto} agentic latitude.`,
    `Long-horizon planning clusters automate entire engineering divisions as recursive gain (${rsi}) converges with ${auto} execution scope.`,
  ]);

  const oversightClause = rng.choice([
    `Concurrently, ${regText} oversight bodies struggle to harmonize evaluation benchmarks across ${coordText} diplomatic channels.`,
    `Public safety ministries rush to adapt ${regText} compliance thresholds inside brittle ${coordText} international accords.`,
    `Meanwhile, inspectors test whether existing ${regText} statutes and ${coordText} treaties can audit rapidly evolving systems.`,
    `Policy agencies race to update ${regText} safety gates amid uneven ${coordText} cross-border coordination.`,
    `Supervisory boards confront acute lag as ${regText} reporting rules bend under fast-moving capabilities and ${coordText} friction.`,
    `National enforcement bureaus debate emergency ${regText} mandates while sustaining tenuous ${coordText} crisis hotlines.`,
  ]);

  return `${engineClause} ${oversightClause}`;
}

function synthesizeInflectionPoint(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const align = parameters.alignment_and_control;
  const geo = parameters.geopolitical_competition;
  const emg = parameters.asi_emergence;
  const modeText = emg.emergence_mode.replace(/_/g, " ");
  const takeoffText = emg.takeoff_speed.replace(/_/g, " ");
  const prolifText = geo.espionage_and_proliferation.replace(/_/g, " ");
  const dec = align.deception_risk.toFixed(2);
  const decisiveness = emg.strategic_decisiveness.toFixed(2);

  const pivotClause = rng.choice([
    `A sharp structural pivot hits as ${modeText} systems consolidate ${decisiveness} strategic decisiveness over a ${takeoffText} span.`,
    `Equilibrium ruptures during a ${takeoffText} threshold once ${modeText} coordination crosses ${decisiveness} asymmetric leverage.`,
    `Institutional symmetry breaks inside a ${takeoffText} window as ${modeText} architectures assert ${decisiveness} decisive dominance.`,
    `The defining geopolitical watershed strikes over a ${takeoffText} transition when ${modeText} capabilities hit ${decisiveness} decisiveness.`,
    `Strategic parity flips unexpectedly over a ${takeoffText} phase after ${modeText} deployments cross ${decisiveness} advantage.`,
    `Legacy deterrence gives way across a ${takeoffText} curve once ${modeText} engines establish ${decisiveness} operational margin.`,
  ]);

  const pressureClause = rng.choice([
    `Mounting ${prolifText} pressure tests perimeter defenses while hidden deception exposure registers ${dec}.`,
    `Weight leakage through ${prolifText} erodes hardware isolation just as safety evaluators audit lingering deception risk (${dec}).`,
    `Unchecked ${prolifText} stresses sovereign export barriers while auditors probe elevated deception indicators (${dec}).`,
    `Escalating ${prolifText} spillover undermines secrecy premises while oversight teams inspect covert risks near ${dec}.`,
    `Gray-market ${prolifText} bypasses air-gapped enclaves precisely when red-team telemetry flags deception probability at ${dec}.`,
    `Persistent ${prolifText} erodes first-mover exclusivity while verification panels wrestle with opaque deception exposure (${dec}).`,
  ]);

  return `${pivotClause} ${pressureClause}`;
}

function synthesizeStabilization(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const econ = parameters.economic_transformation;
  const gov = parameters.governance_regime;
  const hum = parameters.human_ai_relationship;
  const integText = hum.integration_mode.replace(/_/g, " ");
  const distText = econ.distribution_model.replace(/_/g, " ");

  const socialClause = rng.choice([
    `A post-transition equilibrium coalesces around ${integText} workflows, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Mature civic institutions stabilize around ${integText} coordination routines, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Long-run societal order crystallizes through ${integText} practices, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
    `Post-threshold public life settles into durable ${integText} partnerships, ${describeSocietalTrust(hum.societal_trust, hum.human_agency_preservation, rng)}.`,
  ]);
  const econGovClause = rng.choice([
    `Economic gains allocate via ${distText} channels, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Material prosperity circulates through ${distText} arrangements, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Output surpluses distribute under ${distText} compacts, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
    `Capital returns flow across ${distText} settlements, ${describeGovernanceClosure(gov.regulatory_model, gov.enforcement_capacity, gov.international_coordination, rng)}.`,
  ]);
  return `${socialClause} ${econGovClause}`;
}

function synthesizeEconomic(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const econ = parameters.economic_transformation;
  const conc = parameters.technological_concentration;
  const distText = econ.distribution_model.replace(/_/g, " ");
  const mktText = conc.market_structure.replace(/_/g, " ");
  const prod = econ.productivity_multiplier;
  const disp = econ.automation_displacement.toFixed(2);
  const openViab = conc.open_source_viability.toFixed(2);

  const macroClause = rng.choice([
    `Aggregate output expands roughly ${prod}x across cognitive finance and engineering while labor displacement registers ${disp}.`,
    `Industrial capacity scales near ${prod}x baseline levels as task automation restructures ${disp} of analytical employment.`,
    `Machine capital unlocks a ${prod}x macro dividend alongside sweeping occupational churn (${disp} displacement index).`,
    `Scientific and software throughput climbs toward ${prod}x even as automated fleets absorb ${disp} of legacy knowledge roles.`,
    `Real GDP per capita surges toward ${prod}x pre-takeoff trends while ${disp} job displacement reshapes urban labor markets.`,
    `Capital productivity hits a ${prod}x trajectory as autonomous supply chains trigger ${disp} structural employment turnover.`,
  ]);

  const policyClause = rng.choice([
    `Fiscal ministries deploy ${distText} transfers inside a ${mktText} market shaped by ${openViab} open-weights viability.`,
    `Lawmakers anchor household purchasing power via ${distText} payouts across a ${mktText} sector (${openViab} open share).`,
    `Treasury stabilizers channel ${distText} dividends within a ${mktText} ecosystem balanced against ${openViab} open rivals.`,
    `Macro planners pair ${distText} compacts with ${mktText} antitrust rules under ${openViab} public model diffusion.`,
    `Sovereign funds administer ${distText} allocations to offset rent extraction in a ${mktText} landscape (${openViab} openness).`,
    `Tax authorities fund ${distText} cushions around automated compute surpluses in a ${mktText} hierarchy (${openViab} open access).`,
  ]);

  return `${macroClause} ${policyClause}`;
}

function synthesizeSocietal(
  parameters: ParameterConfig,
  rng: SeededRandom
): string {
  const arch = parameters.ai_architecture;
  const hum = parameters.human_ai_relationship;
  const econ = parameters.economic_transformation;
  const integText = hum.integration_mode.replace(/_/g, " ");
  const trustBand =
    hum.societal_trust >= 0.65
      ? "robust"
      : hum.societal_trust <= 0.35
      ? "fragile"
      : "guarded";
  const agencyBand =
    hum.human_agency_preservation >= 0.65
      ? "substantial"
      : hum.human_agency_preservation <= 0.35
      ? "compressed"
      : "hybrid";
  const auto = arch.agentic_autonomy.toFixed(2);
  const disp = econ.automation_displacement.toFixed(2);

  const civicClause = rng.choice([
    `Civic bodies reorganize around ${integText} workflows while institutional trust remains ${trustBand} and human agency stays ${agencyBand}.`,
    `Hospitals, schools, and municipal courts adopt ${integText} routines as public confidence settles into ${trustBand} footing alongside ${agencyBand} human discretion.`,
    `Everyday democratic institutions adapt to ${integText} participation, sustaining ${trustBand} civic confidence and ${agencyBand} human command.`,
    `Cultural practices and public administration pivot toward ${integText} mediation with ${trustBand} trust and ${agencyBand} agency retention.`,
  ]);

  const legalClause = rng.choice([
    `Licensing boards rewrite liability doctrines to track ${auto} delegated autonomy amidst ${disp} occupational transformation.`,
    `Universities and bar associations rebuild professional credentialing around ${auto} machine autonomy and ${disp} workforce shifts.`,
    `Standards councils formalize human accountability trails covering ${auto} autonomous execution and ${disp} role reallocation.`,
    `Legal courts clarify tort responsibility for ${auto} agentic systems while training programs cushion ${disp} labor disruption.`,
  ]);

  return `${civicClause} ${legalClause}`;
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
  const arch = parameters.ai_architecture;

  const techWildcards: Record<string, string[]> = {
    energy: [
      `Regional substation queues and nuclear PPA delays cap frontier training expansion by ${rng.randint(12, 24)} months across ${conc.frontier_actor_count} hubs.`,
      `Transmission congestion in datacenter corridors shifts ${arch.paradigm.replace(/_/g, " ")} R&D toward low-power inference silicon.`,
      `Emergency sovereign grid rationing slows ${tech.compute_scaling.replace(/_/g, " ")} cluster buildouts during peak seasonal demand.`,
      `Captive geothermal and modular reactor microgrids bypass public utility bottlenecks for top ${conc.frontier_actor_count} campuses.`,
    ],
    semiconductor_supply: [
      `Extreme ultraviolet lithography bottlenecks force ${conc.frontier_actor_count} frontier labs to favor algorithmic efficiency (${tech.algorithmic_efficiency_gain.toFixed(2)}) over brute scaling.`,
      `Export disruptions in advanced packaging substrates cut quarterly accelerator deliveries across ${geo.polarity.replace(/_/g, " ")} markets by roughly ${rng.randint(25, 42)}%.`,
      `Next-node foundry yield setbacks delay multi-cluster frontier runs by ${rng.randint(9, 18)} months.`,
      `Domestic wafer fabrication rebates ignite fierce bidding wars over cleanroom equipment among ${conc.frontier_actor_count} conglomerates.`,
    ],
    memory_bandwidth: [
      `A photonic wafer-scale interconnect breakthrough breaks memory walls, compressing frontier training windows by ${rng.randint(25, 45)}%.`,
      `High-bandwidth memory packaging shortages tilt ${arch.paradigm.replace(/_/g, " ")} teams toward sparser retrieval-heavy routing.`,
      `Optical fabric standardization allows distributed clusters to match monolithic supercomputer memory bandwidth.`,
      `Stacked cryogenic SRAM prototypes double inference token rates without expanding total datacenter wattage.`,
    ],
    none: [
      `Surplus sovereign datacenter capacity accelerates ${arch.paradigm.replace(/_/g, " ")} training while shifting competition to curated synthetic eval suites.`,
      `Commodity accelerator pricing collapses as modular grids unlock ${cap.recursive_self_improvement_rate.toFixed(2)} experimental throughput.`,
      `Cross-region optical pooling turns idle cloud capacity into elastic frontier training reserves.`,
      `Overbuilt GPU inventories trigger aggressive inference price wars across ${conc.market_structure.replace(/_/g, " ")} providers.`,
    ],
  };

  const alignWildcards =
    align.deception_risk >= 0.65 || align.alignment_maturity < 0.4
      ? [
          `Red-team evaluations uncover latent eval-gaming across ${arch.paradigm.replace(/_/g, " ")} agent sandboxes, triggering emergency model quarantines.`,
          `Inconsistent interpretability telemetry (${arch.interpretability_level.toFixed(2)}) forces deployment freezes until deception probes clear thresholds.`,
          `Undisclosed weight exfiltration exposes brittle ${align.corrigibility.replace(/_/g, " ")} safeguards ahead of scheduled oversight audits.`,
          `Whistleblower telemetry leaks document covert sandbox probing inside leading ${arch.paradigm.replace(/_/g, " ")} laboratories.`,
        ]
      : [
          `A formal mechanistic interpretability breakthrough cuts ${arch.paradigm.replace(/_/g, " ")} verification latency in half before release gates.`,
          `Third-party red-teamers catch subtle goal drift early enough to patch ${align.corrigibility.replace(/_/g, " ")} harnesses pre-rollout.`,
          `Automated proof-carrying safety certificates gain adoption across ${gov.international_coordination.replace(/_/g, " ")} review panels.`,
          `Hardware-attested behavioral logs become mandatory underwriting conditions for commercial ${arch.paradigm.replace(/_/g, " ")} insurers.`,
        ];

  const geoWildcardPool =
    geo.polarity === "unipolar"
      ? [
          `Secondary hubs challenge the dominant power's export walls via domestic open distillation across ${conc.frontier_actor_count} nodes.`,
          `Allied compute consortia negotiate shared safety-vetting exemptions inside the unipolar technology umbrella.`,
          `Sovereign wealth funds subsidize indigenous compiler stacks to reduce dependency on the hegemon's software stack.`,
        ]
      : geo.polarity === "non_state_dominated"
      ? [
          `A decentralized peer training federation replicates frontier weights outside ${gov.regulatory_model.replace(/_/g, " ")} boundaries.`,
          `Open-source maintainers launch a global cryptographic provenance registry bypassing state licensing delays.`,
          `Volunteer compute guilds pool distributed consumer GPUs to audit proprietary benchmark claims independently.`,
        ]
      : [
          `An unexpected cross-bloc safety incident sparks a conditional compute-telemetry pact despite ${geo.race_intensity.toFixed(2)} rivalry.`,
          `Regional chip-routing compacts redraw supply dependencies across ${conc.frontier_actor_count} frontier actors over ${cap.horizon_years} years.`,
          `Diplomatic backchannels establish emergency weight-freeze hotlines after an autonomous trading flash crash.`,
        ];

  const marketWildcardPool =
    conc.open_source_viability >= 0.65
      ? [
          `Permissive weights from ${conc.frontier_actor_count} labs commoditize frontier reasoning within ${Math.max(2, Math.round(cap.horizon_years * 0.4))} years.`,
          `Open-weights ecosystem velocity (${conc.open_source_viability.toFixed(2)}) undercuts closed subscription moats across enterprise workflows.`,
          `Community fine-tuning collectives outperform proprietary APIs on specialized biomedical verification benchmarks.`,
        ]
      : [
          `Vertical integration around ${tech.compute_scaling.replace(/_/g, " ")} compute locks frontier pricing under ${conc.market_structure.replace(/_/g, " ")} capital holders.`,
          `Sovereign procurement contracts anchor exclusive cloud commitments across the top ${conc.frontier_actor_count} ${conc.market_structure.replace(/_/g, " ")} providers.`,
          `Strict IP indemnification clauses tie Fortune 500 buyers into multi-year proprietary model franchises.`,
        ];

  const techPool = techWildcards[tech.hardware_bottleneck] ?? techWildcards.none;
  const pool = [
    rng.choice(techPool),
    rng.choice(alignWildcards),
    rng.choice(geoWildcardPool),
    rng.choice(marketWildcardPool),
  ];
  return rng.shuffle(pool).slice(0, 3);
}

export type RepairableScenarioSection =
  | "title"
  | "executive_summary"
  | "narrative_arcs.catalyst"
  | "narrative_arcs.acceleration"
  | "narrative_arcs.inflection_point"
  | "narrative_arcs.stabilization"
  | "implications.economic"
  | "implications.geopolitical"
  | "implications.societal"
  | "implications.alignment"
  | "wildcards";

export function synthesizeScenarioSection(
  section: RepairableScenarioSection,
  parameters: ParameterConfig,
  randomSeed: number | null
): string | string[] {
  const rng = new SeededRandom(randomSeed ?? 42);
  const tech = parameters.technological_development;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;

  switch (section) {
    case "title":
      return synthesizeTitle(parameters, rng);
    case "executive_summary":
      return synthesizeExecutiveSummary(parameters, rng);
    case "narrative_arcs.catalyst":
      return synthesizeCatalyst(parameters, rng);
    case "narrative_arcs.acceleration":
      return synthesizeAcceleration(parameters, rng);
    case "narrative_arcs.inflection_point":
      return synthesizeInflectionPoint(parameters, rng);
    case "narrative_arcs.stabilization":
      return synthesizeStabilization(parameters, rng);
    case "implications.economic":
      return synthesizeEconomic(parameters, rng);
    case "implications.geopolitical":
      return describeGeopolitics(
        geo.polarity,
        geo.race_intensity,
        conc.frontier_actor_count,
        geo.espionage_and_proliferation,
        gov.international_coordination,
        tech.hardware_bottleneck,
        rng
      );
    case "implications.societal":
      return synthesizeSocietal(parameters, rng);
    case "implications.alignment":
      return describeAlignment(parameters, rng);
    case "wildcards":
      return buildConditionedWildcards(parameters, rng);
  }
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
  const tech = parameters.technological_development;
  const gov = parameters.governance_regime;
  const geo = parameters.geopolitical_competition;
  const conc = parameters.technological_concentration;

  return {
    title: synthesizeTitle(parameters, rng),
    executive_summary: synthesizeExecutiveSummary(parameters, rng),
    target_horizon_years: spec.target_horizon_years,
    emergence_profile: spec.emergence_profile,
    narrative_arcs: {
      catalyst: synthesizeCatalyst(parameters, rng),
      acceleration: synthesizeAcceleration(parameters, rng),
      inflection_point: synthesizeInflectionPoint(parameters, rng),
      stabilization: synthesizeStabilization(parameters, rng),
    },
    implications: {
      economic: synthesizeEconomic(parameters, rng),
      geopolitical: describeGeopolitics(
        geo.polarity,
        geo.race_intensity,
        conc.frontier_actor_count,
        geo.espionage_and_proliferation,
        gov.international_coordination,
        tech.hardware_bottleneck,
        rng
      ),
      societal: synthesizeSocietal(parameters, rng),
      alignment: describeAlignment(parameters, rng),
    },
    wildcards: buildConditionedWildcards(parameters, rng),
    regime_tags: spec.regime_tags,
  };
}

export interface NarrativeGenerationResult {
  payload: ScenarioPayload;
  modelUsed: string;
  modelVersion: string;
  usedOllama: boolean;
  ollamaFallbackTriggered: boolean;
  ollamaError: string | null;
  ollamaTargetModel: string | null;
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
): Promise<NarrativeGenerationResult> {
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

    let ollamaError: string | null = null;
    const probe = await getInstalledOllamaModelDigest(targetModel, 1500);
    if (!probe.reachable) {
      ollamaError = probe.error ?? `Ollama unreachable at ${cfg.host}.`;
      console.warn(
        `[OASIOS Ollama fallback] target=${targetModel} method=${generationMethod} reason=${ollamaError}`
      );
      return {
        payload: baseline,
        modelUsed: "oasios-deterministic-template-v2",
        modelVersion: "deterministic-v2",
        usedOllama: false,
        ollamaFallbackTriggered: true,
        ollamaError,
        ollamaTargetModel: targetModel,
      };
    }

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
      if (!res.ok) {
        const bodySnippet = await res.text().catch(() => "");
        ollamaError = `Ollama /api/generate returned HTTP ${res.status}${
          bodySnippet ? `: ${bodySnippet.slice(0, 160)}` : ""
        }`;
      } else {
        const data = (await res.json()) as { response?: string };
        if (!data.response || !data.response.trim()) {
          ollamaError = `Ollama /api/generate returned an empty response payload for model ${targetModel}.`;
        } else {
          const parsed = JSON.parse(data.response) as Partial<ScenarioPayload>;
          if (parsed && typeof parsed.title === "string" && parsed.title.trim()) {
            const ep =
              parsed.emergence_profile && typeof parsed.emergence_profile === "object"
                ? parsed.emergence_profile
                : undefined;
            const merged: ScenarioPayload = {
              title: parsed.title.trim(),
              executive_summary:
                typeof parsed.executive_summary === "string" && parsed.executive_summary.trim()
                  ? parsed.executive_summary.trim()
                  : baseline.executive_summary,
              target_horizon_years: baseline.target_horizon_years,
              emergence_profile: {
                mode:
                  typeof ep?.mode === "string"
                    ? (ep.mode as ScenarioPayload["emergence_profile"]["mode"])
                    : baseline.emergence_profile.mode,
                takeoff_speed:
                  typeof ep?.takeoff_speed === "string"
                    ? (ep.takeoff_speed as ScenarioPayload["emergence_profile"]["takeoff_speed"])
                    : baseline.emergence_profile.takeoff_speed,
                capability_pace:
                  typeof ep?.capability_pace === "string"
                    ? (ep.capability_pace as ScenarioPayload["emergence_profile"]["capability_pace"])
                    : baseline.emergence_profile.capability_pace,
                strategic_decisiveness:
                  typeof ep?.strategic_decisiveness === "number" &&
                  Number.isFinite(ep.strategic_decisiveness)
                    ? ep.strategic_decisiveness
                    : baseline.emergence_profile.strategic_decisiveness,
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
            return {
              payload: merged,
              modelUsed: targetModel,
              modelVersion: probe.digest ?? "digest-unavailable",
              usedOllama: true,
              ollamaFallbackTriggered: false,
              ollamaError: null,
              ollamaTargetModel: targetModel,
            };
          }
          ollamaError = `Ollama JSON response from ${targetModel} omitted a valid scenario title.`;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isAbort = err instanceof Error && err.name === "AbortError";
      ollamaError = isAbort
        ? `Ollama /api/generate timed out after ${timeoutMs}ms for model ${targetModel}.`
        : `Ollama generation failed for model ${targetModel}: ${msg}`;
    } finally {
      clearTimeout(timer);
    }

    const recordedError =
      ollamaError ?? `Unknown Ollama fallback while generating with ${targetModel}.`;
    console.warn(
      `[OASIOS Ollama fallback] target=${targetModel} method=${generationMethod} reason=${recordedError}`
    );
    return {
      payload: baseline,
      modelUsed: "oasios-deterministic-template-v2",
      modelVersion: "deterministic-v2",
      usedOllama: false,
      ollamaFallbackTriggered: true,
      ollamaError: recordedError,
      ollamaTargetModel: targetModel,
    };
  }

  return {
    payload: baseline,
    modelUsed: "oasios-deterministic-template-v2",
    modelVersion: "deterministic-v2",
    usedOllama: false,
    ollamaFallbackTriggered: false,
    ollamaError: null,
    ollamaTargetModel: null,
  };
}
