import type { ScenarioRecord, SignalRecord } from "./types.ts";

export type ResearchQuestionId =
  | "rq1_parameter_effects"
  | "rq2_evidence_vs_speculative"
  | "rq3_genetic_discovery"
  | "rq4_evolution_diversity"
  | "rq5_key_drivers"
  | "rq6_outcome_divergence"
  | "rq7_weak_signal_exploration";

export type OntologyStatus = "mapped" | "quarantined";

export type CoverageStatus = "balanced" | "thin" | "empty";

export interface ResearchQuestionDefinition {
  id: ResearchQuestionId;
  code: string;
  label: string;
  question: string;
  focus: string;
}

export const RESEARCH_QUESTIONS: readonly ResearchQuestionDefinition[] = [
  {
    id: "rq1_parameter_effects",
    code: "RQ1",
    label: "Parameter Influence",
    question:
      "How do randomized and evidence-informed parameters influence generated ASI scenarios?",
    focus: "parameterization",
  },
  {
    id: "rq2_evidence_vs_speculative",
    code: "RQ2",
    label: "Evidence vs. Speculative",
    question:
      "Do evidence-based scenarios differ systematically from speculative scenarios?",
    focus: "cohort_comparison",
  },
  {
    id: "rq3_genetic_discovery",
    code: "RQ3",
    label: "Genetic Discovery",
    question:
      "Can genetic algorithms discover interesting combinations of future-development parameters?",
    focus: "search_discovery",
  },
  {
    id: "rq4_evolution_diversity",
    code: "RQ4",
    label: "Selection & Diversity",
    question:
      "How does evolutionary selection influence scenario diversity?",
    focus: "diversity_selection",
  },
  {
    id: "rq5_key_drivers",
    code: "RQ5",
    label: "Drivers & Competition",
    question:
      "Which technological, economic, and geopolitical factors appear most frequently across generated futures?",
    focus: "competition_geopolitics",
  },
  {
    id: "rq6_outcome_divergence",
    code: "RQ6",
    label: "Transformation & Divergence",
    question:
      "Which combinations of parameters produce substantially different outcomes?",
    focus: "transformation_divergence",
  },
  {
    id: "rq7_weak_signal_exploration",
    code: "RQ7",
    label: "Weak-Signal Exploration",
    question:
      "How do emerging weak signals influence the exploration of possible futures?",
    focus: "weak_signals",
  },
] as const;

export const VALID_RESEARCH_QUESTION_IDS = new Set<string>(
  RESEARCH_QUESTIONS.map((rq) => rq.id),
);

export interface ResearchQuestionTagResult {
  research_question_ids: ResearchQuestionId[];
  ontology_status: OntologyStatus;
}

export interface ResearchQuestionCoverageRow {
  id: ResearchQuestionId;
  code: string;
  label: string;
  question: string;
  signals_count: number;
  signals_share_pct: number;
  scenarios_count: number;
  scenarios_share_pct: number;
  total_count: number;
  coverage_status: CoverageStatus;
}

export interface ResearchQuestionBalanceSummary {
  total_questions: number;
  total_signals: number;
  mapped_signals: number;
  quarantined_signals: number;
  total_scenarios: number;
  mapped_scenarios: number;
  quarantined_scenarios: number;
  quarantined_signal_ids: string[];
  quarantined_scenario_ids: string[];
  thin_questions: ResearchQuestionId[];
  empty_questions: ResearchQuestionId[];
  balance_score_pct: number;
  rows: ResearchQuestionCoverageRow[];
}

export function sanitizeResearchQuestionIds(
  input: unknown,
): ResearchQuestionId[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<ResearchQuestionId>();
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (VALID_RESEARCH_QUESTION_IDS.has(trimmed)) {
      seen.add(trimmed as ResearchQuestionId);
    }
  }
  return Array.from(seen);
}

const COMPETITION_REGEX =
  /\b(compet|geopolit|export\s+control|chip\s+war|race|rival|monopol|oligopol|multipolar|bipolar|unipolar|sovereign|sanction|tariff|foundry|semiconductor|supply\s+chain|market\s+share|antitrust|national\s+security|defense|military)\b/i;

const TRANSFORMATION_REGEX =
  /\b(transform|autonom|productiv|displace|labor|unemployment|gdp|economic\s+shock|emergen|takeoff|foom|singularity|recursive|self[- ]improv|superintellig|phase\s+shift|paradigm|breakthrough|regime\s+change|sci[- ]fi|biotech|molecular|energy\s+grid)\b/i;

const EVOLUTION_REGEX =
  /\b(genetic|evolution|pareto|search|diversity|mutation|crossover|nsga|novelty|fitness|archive|exploration|optimization|optimizer|portfolio)\b/i;

const PARAMETER_REGEX =
  /\b(benchmark|eval|scaling|compute|flops|parameter|frontier|capability|reasoning|agentic|inference|training|architecture|alignment|safety|interpretability|deception|sycophancy|governance|regulation|policy|treaty|audit|red[- ]team|oversight|control)\b/i;

const WEAK_SIGNAL_REGEX =
  /\b(weak\s+signal|emerging|early\s+indicator|horizon|forecast|precursor|prototype|preprint|arxiv|outlier|novel|anomaly|lab\s+report|rumor|speculati)\b/i;

function dedupeOrdered(ids: ResearchQuestionId[]): ResearchQuestionId[] {
  const order = new Map<ResearchQuestionId, number>();
  RESEARCH_QUESTIONS.forEach((rq, idx) => order.set(rq.id, idx));
  return Array.from(new Set(ids)).sort(
    (a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99),
  );
}

export interface SignalTagInput {
  classification?: string;
  secondary_classifications?: string[];
  title?: string;
  content?: string;
  summary?: string;
  research_question_ids?: unknown;
}

export function classifySignalResearchQuestions(
  signal: SignalTagInput,
): ResearchQuestionTagResult {
  if (signal.research_question_ids !== undefined) {
    const explicit = sanitizeResearchQuestionIds(signal.research_question_ids);
    return {
      research_question_ids: explicit,
      ontology_status: explicit.length > 0 ? "mapped" : "quarantined",
    };
  }

  const matched: ResearchQuestionId[] = [];
  const domains = new Set<string>();
  if (signal.classification) domains.add(signal.classification);
  if (Array.isArray(signal.secondary_classifications)) {
    for (const d of signal.secondary_classifications) {
      if (d) domains.add(d);
    }
  }

  const text = `${signal.title ?? ""} ${signal.summary ?? ""} ${signal.content ?? ""}`.trim();
  const isWeakOnly =
    domains.size === 0 ||
    (domains.size === 1 && domains.has("general_weak_signal"));

  // Domain-driven mappings (matches signalEngine ALL_CLASSIFICATION_OUTCOMES)
  if (
    domains.has("geopolitics_and_security") ||
    domains.has("compute_and_hardware") ||
    domains.has("geopolitics") ||
    domains.has("compute_infrastructure")
  ) {
    matched.push("rq5_key_drivers");
  }
  if (
    domains.has("ai_capability") ||
    domains.has("alignment_and_safety") ||
    domains.has("governance_and_policy") ||
    domains.has("ai_capabilities") ||
    domains.has("alignment_safety") ||
    domains.has("governance_policy")
  ) {
    matched.push("rq1_parameter_effects");
    matched.push("rq2_evidence_vs_speculative");
  }
  if (
    domains.has("economic_and_labor") ||
    domains.has("economic_shifts") ||
    domains.has("societal_impact") ||
    domains.has("biotech_convergence") ||
    domains.has("scientific_discovery") ||
    domains.has("energy_constraints") ||
    domains.has("agentic_autonomy")
  ) {
    matched.push("rq6_outcome_divergence");
  }

  // Cue-driven mappings (especially critical for Competition, Transformation, and weak-signal curation)
  if (COMPETITION_REGEX.test(text)) {
    matched.push("rq5_key_drivers");
  }
  if (TRANSFORMATION_REGEX.test(text)) {
    matched.push("rq6_outcome_divergence");
  }
  if (EVOLUTION_REGEX.test(text)) {
    matched.push("rq3_genetic_discovery", "rq4_evolution_diversity");
  }
  if (PARAMETER_REGEX.test(text)) {
    matched.push("rq1_parameter_effects", "rq2_evidence_vs_speculative");
  }
  if (WEAK_SIGNAL_REGEX.test(text)) {
    matched.push("rq7_weak_signal_exploration");
  }

  // Weak-signal items only map to RQ7 when at least one concrete cue matched;
  // completely uncategorized / cue-free general_weak_signal items are quarantined.
  if (isWeakOnly && matched.length === 0) {
    return {
      research_question_ids: [],
      ontology_status: "quarantined",
    };
  }

  if (domains.has("general_weak_signal") && matched.length > 0) {
    matched.push("rq7_weak_signal_exploration");
  }

  const ordered = dedupeOrdered(matched);
  return {
    research_question_ids: ordered,
    ontology_status: ordered.length > 0 ? "mapped" : "quarantined",
  };
}

export interface ScenarioTagInput {
  generation_method?: string;
  research_question_ids?: unknown;
  parameters?: Record<string, any>;
  regime_tags?: string[];
  evidence_count?: number;
  linked_signal_ids?: string[];
  assembled_data?: {
    provenance?: {
      generation_method?: string;
      linked_signal_ids?: string[];
      evidence_signals?: Array<unknown>;
      research_question_ids?: unknown;
    };
  };
  narrative_text?: string;
}

function getNestedNumber(obj: any, ...path: string[]): number | undefined {
  let cur = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return typeof cur === "number" && Number.isFinite(cur) ? cur : undefined;
}

function getNestedString(obj: any, ...path: string[]): string | undefined {
  let cur = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return typeof cur === "string" ? cur : undefined;
}

export function classifyScenarioResearchQuestions(
  scenario: ScenarioTagInput,
): ResearchQuestionTagResult {
  const explicitRaw =
    scenario.research_question_ids !== undefined
      ? scenario.research_question_ids
      : scenario.assembled_data?.provenance?.research_question_ids;

  if (explicitRaw !== undefined) {
    const explicit = sanitizeResearchQuestionIds(explicitRaw);
    return {
      research_question_ids: explicit,
      ontology_status: explicit.length > 0 ? "mapped" : "quarantined",
    };
  }

  const matched: ResearchQuestionId[] = [];
  const method = String(
    scenario.generation_method ??
      scenario.assembled_data?.provenance?.generation_method ??
      "",
  ).toLowerCase();

  const linkedCount =
    typeof scenario.evidence_count === "number"
      ? scenario.evidence_count
      : (scenario.linked_signal_ids?.length ??
        scenario.assembled_data?.provenance?.linked_signal_ids?.length ??
        scenario.assembled_data?.provenance?.evidence_signals?.length ??
        0);

  if (method.includes("genetic") || method.includes("evolution")) {
    matched.push("rq3_genetic_discovery", "rq4_evolution_diversity");
  }
  if (method.includes("evidence")) {
    matched.push(
      "rq1_parameter_effects",
      "rq2_evidence_vs_speculative",
      "rq7_weak_signal_exploration",
    );
  }
  if (method.includes("speculative") || method.includes("baseline") || method.includes("random")) {
    matched.push("rq1_parameter_effects", "rq2_evidence_vs_speculative");
  }
  if (method.includes("multi_asi") || method.includes("multi-asi")) {
    matched.push("rq5_key_drivers", "rq6_outcome_divergence");
  }

  if (linkedCount > 0) {
    matched.push("rq2_evidence_vs_speculative", "rq7_weak_signal_exploration");
  }

  const params = scenario.parameters ?? {};
  const raceIntensity = getNestedNumber(params, "geopolitical_dynamics", "race_intensity");
  const polarity = getNestedString(params, "geopolitical_dynamics", "polarity")?.toLowerCase() ?? "";
  const marketStructure = getNestedString(params, "economic_system", "market_structure")?.toLowerCase() ?? "";
  const energyConstraint = getNestedString(params, "hardware_compute", "bottleneck")?.toLowerCase() ?? "";

  if (
    (raceIntensity !== undefined && raceIntensity >= 0.65) ||
    polarity === "multipolar" ||
    polarity === "bipolar" ||
    marketStructure === "monopoly" ||
    marketStructure === "oligopoly" ||
    (energyConstraint && energyConstraint !== "none")
  ) {
    matched.push("rq5_key_drivers");
  }

  const autonomy = getNestedNumber(params, "capabilities", "agentic_autonomy");
  const deceptionRisk = getNestedNumber(params, "alignment_safety", "deception_risk");
  const productivity = getNestedNumber(params, "economic_system", "productivity_multiplier");
  const emergenceMode = getNestedString(params, "asi_emergence", "emergence_mode")?.toLowerCase() ?? "";
  const wildcard = getNestedString(params, "exogenous_shocks", "wildcard_event")?.toLowerCase() ?? "";

  if (
    (autonomy !== undefined && (autonomy >= 0.75 || autonomy <= 0.25)) ||
    (deceptionRisk !== undefined && deceptionRisk >= 0.65) ||
    (productivity !== undefined && productivity >= 3) ||
    emergenceMode.includes("rapid") ||
    emergenceMode.includes("explosive") ||
    emergenceMode.includes("discontinuous") ||
    (wildcard && wildcard !== "none")
  ) {
    matched.push("rq6_outcome_divergence");
  }

  const tagsText = Array.isArray(scenario.regime_tags) ? scenario.regime_tags.join(" ") : "";
  if (COMPETITION_REGEX.test(tagsText)) {
    matched.push("rq5_key_drivers");
  }
  if (TRANSFORMATION_REGEX.test(tagsText)) {
    matched.push("rq6_outcome_divergence");
  }

  const ordered = dedupeOrdered(matched);
  return {
    research_question_ids: ordered,
    ontology_status: ordered.length > 0 ? "mapped" : "quarantined",
  };
}

export const RQ_BALANCE_MIN_SIGNALS = 3;
export const RQ_BALANCE_MIN_SCENARIOS = 2;
export const RQ_BALANCE_MIN_SCENARIO_SHARE_PCT = 15;

export function classifyResearchQuestionCoverage(
  signalsCount: number,
  scenariosCount: number,
  totalScenarios: number,
): CoverageStatus {
  if (signalsCount === 0 && scenariosCount === 0) return "empty";
  const sharePct =
    totalScenarios > 0 ? (scenariosCount / totalScenarios) * 100 : 0;
  if (
    signalsCount < RQ_BALANCE_MIN_SIGNALS ||
    scenariosCount < RQ_BALANCE_MIN_SCENARIOS ||
    (totalScenarios >= 10 && sharePct < RQ_BALANCE_MIN_SCENARIO_SHARE_PCT)
  ) {
    return "thin";
  }
  return "balanced";
}

export function computeResearchQuestionBalance(
  signals: Array<Partial<SignalRecord> & { id?: string }>,
  scenarios: Array<Partial<ScenarioRecord> & { id?: string }>,
): ResearchQuestionBalanceSummary {
  const signalCounts = new Map<ResearchQuestionId, number>();
  const scenarioCounts = new Map<ResearchQuestionId, number>();
  for (const rq of RESEARCH_QUESTIONS) {
    signalCounts.set(rq.id, 0);
    scenarioCounts.set(rq.id, 0);
  }

  let mappedSignals = 0;
  let quarantinedSignals = 0;
  const quarantinedSignalIds: string[] = [];

  for (const sig of signals) {
    const tag = classifySignalResearchQuestions(sig);
    if (tag.ontology_status === "quarantined" || tag.research_question_ids.length === 0) {
      quarantinedSignals += 1;
      if (sig.id && quarantinedSignalIds.length < 25) {
        quarantinedSignalIds.push(sig.id);
      }
      continue;
    }
    mappedSignals += 1;
    for (const rqId of tag.research_question_ids) {
      signalCounts.set(rqId, (signalCounts.get(rqId) ?? 0) + 1);
    }
  }

  let mappedScenarios = 0;
  let quarantinedScenarios = 0;
  const quarantinedScenarioIds: string[] = [];

  for (const sc of scenarios) {
    const tag = classifyScenarioResearchQuestions(sc);
    if (tag.ontology_status === "quarantined" || tag.research_question_ids.length === 0) {
      quarantinedScenarios += 1;
      if (sc.id && quarantinedScenarioIds.length < 25) {
        quarantinedScenarioIds.push(sc.id);
      }
      continue;
    }
    mappedScenarios += 1;
    for (const rqId of tag.research_question_ids) {
      scenarioCounts.set(rqId, (scenarioCounts.get(rqId) ?? 0) + 1);
    }
  }

  const totalSignals = signals.length;
  const totalScenarios = scenarios.length;
  const thinQuestions: ResearchQuestionId[] = [];
  const emptyQuestions: ResearchQuestionId[] = [];
  let balancedCount = 0;

  const rows: ResearchQuestionCoverageRow[] = RESEARCH_QUESTIONS.map((rq) => {
    const sCount = signalCounts.get(rq.id) ?? 0;
    const scCount = scenarioCounts.get(rq.id) ?? 0;
    const coverageStatus = classifyResearchQuestionCoverage(
      sCount,
      scCount,
      totalScenarios,
    );
    if (coverageStatus === "empty") emptyQuestions.push(rq.id);
    else if (coverageStatus === "thin") thinQuestions.push(rq.id);
    else balancedCount += 1;

    return {
      id: rq.id,
      code: rq.code,
      label: rq.label,
      question: rq.question,
      signals_count: sCount,
      signals_share_pct:
        totalSignals > 0 ? Number(((sCount / totalSignals) * 100).toFixed(1)) : 0,
      scenarios_count: scCount,
      scenarios_share_pct:
        totalScenarios > 0 ? Number(((scCount / totalScenarios) * 100).toFixed(1)) : 0,
      total_count: sCount + scCount,
      coverage_status: coverageStatus,
    };
  });

  const balanceScorePct = Number(
    ((balancedCount / RESEARCH_QUESTIONS.length) * 100).toFixed(1),
  );

  return {
    total_questions: RESEARCH_QUESTIONS.length,
    total_signals: totalSignals,
    mapped_signals: mappedSignals,
    quarantined_signals: quarantinedSignals,
    total_scenarios: totalScenarios,
    mapped_scenarios: mappedScenarios,
    quarantined_scenarios: quarantinedScenarios,
    quarantined_signal_ids: quarantinedSignalIds,
    quarantined_scenario_ids: quarantinedScenarioIds,
    thin_questions: thinQuestions,
    empty_questions: emptyQuestions,
    balance_score_pct: balanceScorePct,
    rows,
  };
}
