import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EVOLUTION_OBJECTIVE_SPECS } from "./evolutionEngine.ts";
import { getSourceGovernance, type SourceReviewStatus } from "./feedConnectors.ts";
import { SeededRandom } from "./prng.ts";
import { computeResearchQuestionBalance } from "./researchQuestionOntology.ts";
import {
  clusterSignalEvents,
  detectValidatedTrendsReport,
  evaluateClassifierBenchmark,
  reprocessSignalRecord,
} from "./signalEngine.ts";
import type {
  CentralVsFrontierSummary,
  CohortTierSummary,
  ControlledGenerationMetadata,
  ExperimentRecord,
  ExternalValiditySummary,
  ForesightScorecard,
  GenerationMethod,
  ParameterSetSignalLink,
  QuantitativeObservation,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import {
  computeEffectiveSampleSize,
  evaluateDiagnosticGate,
  scenarioCoreVector,
} from "./diagnosticGate.ts";
import { VALIDATOR_CAPABILITY_DISCLOSURE } from "./validationEngine.ts";

export interface DistributionStat {
  min: number;
  mean: number;
  median: number;
  std_dev: number;
  max: number;
  ci95_halfwidth: number;
  ci95_lower: number;
  ci95_upper: number;
  ci_method: "bootstrap_percentile";
  n: number;
  n_eff: number;
}

const ROUND4 = (n: number) => Math.round(n * 10000) / 10000;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const ROUND2 = (n: number) => Math.round(n * 100) / 100;
const ROUND1 = (n: number) => Math.round(n * 10) / 10;

export interface GitManifest {
  git_commit: string;
  git_tracked: boolean;
  git_dirty: boolean;
  git_warning: string | null;
}

function hasGitRepoRoot(startDir: string): boolean {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return true;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return false;
}

let cachedGitManifest: GitManifest | null = null;
export function getGitCommitManifest(forceRefresh = false): GitManifest {
  if (cachedGitManifest && !forceRefresh) return cachedGitManifest;
  if (!hasGitRepoRoot(process.cwd())) {
    cachedGitManifest = {
      git_commit: "snapshot-untracked",
      git_tracked: false,
      git_dirty: true,
      git_warning:
        "UNTRACKED SNAPSHOT (exported workspace archive without .git metadata). Code revision relies on corpus_sha256, snapshot_id, and package configuration instead of git checkout.",
    };
    return cachedGitManifest;
  }
  try {
    const out = execSync("git rev-parse --short HEAD", {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 1500,
    })
      .toString("utf-8")
      .trim();
    if (!out) {
      throw new Error("git rev-parse returned empty commit hash");
    }
    let dirty = false;
    let warning: string | null = null;
    try {
      const statusOut = execSync("git status --porcelain", {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 1500,
      })
        .toString("utf-8")
        .trim();
      dirty = statusOut.length > 0;
      if (dirty) {
        warning =
          "DIRTY WORKING TREE: uncommitted or untracked changes present relative to HEAD.";
      }
    } catch {
      dirty = true;
      warning = "Unable to verify git working tree cleanliness.";
    }
    cachedGitManifest = {
      git_commit: out,
      git_tracked: true,
      git_dirty: dirty,
      git_warning: warning,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    cachedGitManifest = {
      git_commit: "snapshot-untracked",
      git_tracked: false,
      git_dirty: true,
      git_warning: `UNTRACKED SNAPSHOT (git inspection unavailable: ${reason}). Exact code revision cannot be checked out via git; rely on corpus_sha256 and snapshot_id.`,
    };
  }
  return cachedGitManifest;
}

function readModelConfigSummary(): {
  provider: string;
  default_model: string;
  temperature: number | null;
  top_p: number | null;
  host: string;
  context_length: number | null;
  config_source: string;
} {
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "ollama.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as Record<
        string,
        unknown
      >;
      const unifiedModel = String(parsed.model ?? parsed.default_model ?? "Gemma3:4b");
      return {
        provider: String(parsed.provider ?? "ollama"),
        default_model: unifiedModel,
        temperature:
          typeof parsed.temperature === "number" ? parsed.temperature : 0.7,
        top_p: typeof parsed.top_p === "number" ? parsed.top_p : 0.9,
        host: String(parsed.host ?? "http://localhost:11434"),
        context_length:
          typeof parsed.context_length === "number" ? parsed.context_length : 4096,
        config_source: "config/ollama.json",
      };
    }
  } catch {
    // Ignore read issues
  }
  return {
    provider: "ollama",
    default_model: "Gemma3:4b",
    temperature: 0.7,
    top_p: 0.9,
    host: "http://localhost:11434",
    context_length: 4096,
    config_source: "config/ollama.json",
  };
}

function computeDistribution(
  values: number[],
  effectiveN: number,
  seedTag = "dist"
): DistributionStat {
  const n = values.length;
  if (n === 0) {
    return {
      min: 0,
      mean: 0,
      median: 0,
      std_dev: 0,
      max: 0,
      ci95_halfwidth: 0,
      ci95_lower: 0,
      ci95_upper: 0,
      ci_method: "bootstrap_percentile",
      n: 0,
      n_eff: 0,
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);

  let ciLower: number;
  let ciUpper: number;
  if (n === 1 || Math.abs(max - min) <= 1e-12) {
    ciLower = min;
    ciUpper = max;
  } else {
    const seedHex = crypto
      .createHash("sha256")
      .update(`${seedTag}|${n}|${ROUND3(min)}|${ROUND3(max)}|${ROUND3(mean)}`)
      .digest("hex")
      .slice(0, 8);
    const seedInt = parseInt(seedHex, 16) % 2147483647 || 1;
    const rng = new SeededRandom(seedInt);
    const bootCount = 400;
    const resampleSize = Math.max(1, Math.min(n, Math.round(effectiveN)));
    const bootMeans: number[] = [];
    for (let b = 0; b < bootCount; b += 1) {
      let sum = 0;
      for (let k = 0; k < resampleSize; k += 1) {
        sum += values[rng.randint(0, n - 1)];
      }
      bootMeans.push(sum / resampleSize);
    }
    bootMeans.sort((a, b) => a - b);
    const lowIdx = Math.floor(0.025 * (bootCount - 1));
    const highIdx = Math.ceil(0.975 * (bootCount - 1));
    ciLower = Math.max(min, Math.min(max, bootMeans[lowIdx]));
    ciUpper = Math.max(ciLower, Math.min(max, bootMeans[highIdx]));
  }
  const rLower = ROUND3(ciLower);
  const rUpper = ROUND3(ciUpper);
  const ciHalfwidth = ROUND3((rUpper - rLower) / 2);

  return {
    min: ROUND3(min),
    mean: ROUND3(mean),
    median: ROUND3(median),
    std_dev: ROUND3(stdDev),
    max: ROUND3(max),
    ci95_halfwidth: ciHalfwidth,
    ci95_lower: rLower,
    ci95_upper: rUpper,
    ci_method: "bootstrap_percentile",
    n,
    n_eff: ROUND1(effectiveN),
  };
}

function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom <= 1e-12) return 0;
  return ROUND3(Math.max(-1, Math.min(1, num / denom)));
}

function toAverageRanks(values: number[]): number[] {
  const n = values.length;
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && Math.abs(indexed[j].v - indexed[i].v) <= 1e-12) {
      j += 1;
    }
    const avgRank = (i + j - 1) / 2 + 1;
    for (let k = i; k < j; k += 1) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j;
  }
  return ranks;
}

export function spearmanCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const rx = toAverageRanks(xs.slice(0, n));
  const ry = toAverageRanks(ys.slice(0, n));
  return pearsonCorrelation(rx, ry);
}

function computeNormalizedDispersion(group: ScenarioRecord[]): number {
  if (group.length < 2) return 0;
  const vectors = group.map(scenarioCoreVector);
  let sumDist = 0;
  let pairs = 0;
  for (let i = 0; i < vectors.length; i += 1) {
    for (let j = i + 1; j < vectors.length; j += 1) {
      let sq = 0;
      for (let d = 0; d < vectors[i].length; d += 1) {
        const diff = vectors[i][d] - vectors[j][d];
        sq += diff * diff;
      }
      sumDist += Math.sqrt(sq / vectors[i].length);
      pairs += 1;
    }
  }
  return pairs > 0 ? ROUND4(sumDist / pairs) : 0;
}

export function buildAnalysisSuite(input: {
  experiments: ExperimentRecord[];
  scenarios: Array<
    ScenarioRecord & {
      linked_signals?: Array<{
        signal_id: string;
        relationship_description?: string;
        influence_weight?: number;
      }>;
    }
  >;
  signals: SignalRecord[];
  parameterSetSignals: ParameterSetSignalLink[];
  scenarioSignals: ScenarioSignalLink[];
  validationResults: ValidationRecord[];
  calibrationReports: Array<Record<string, unknown> & { filename: string }>;
  quantitativeObservations?: QuantitativeObservation[];
  foresightScorecards?: ForesightScorecard[];
}) {
  const {
    experiments,
    scenarios,
    parameterSetSignals,
    scenarioSignals,
    validationResults,
    calibrationReports,
  } = input;
  const quantitativeObservations = Array.isArray(input.quantitativeObservations)
    ? input.quantitativeObservations
    : [];
  const foresightScorecards = Array.isArray(input.foresightScorecards)
    ? input.foresightScorecards
    : [];

  // Enrich legacy signals missing direction_profile without overwriting persisted classifications,
  // and compute cross-feed event clusters so multiplicity is surfaced consistently.
  const enrichedSignals = input.signals.map((s) =>
    s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
  );
  const eventClustering = clusterSignalEvents(enrichedSignals);
  const signals = eventClustering.annotatedSignals;

  const expNameById = new Map(experiments.map((e) => [e.id, e.name]));

  const controlledGroup = scenarios.filter((s) => s.generation_method === "controlled");
  const analyticalScenarios = scenarios.filter(
    (s) => s.generation_method !== "controlled"
  );
  const controlledScenarioIds = new Set(controlledGroup.map((s) => s.id));
  const analyticalScenarioIds = new Set(analyticalScenarios.map((s) => s.id));
  const controlledParamSetIds = new Set(
    controlledGroup.map((s) => s.parameter_set_id)
  );

  // Derive effective provenance from explicit link tables or embedded scenario.linked_signals
  // Strictly exclude controlled scenarios so they cannot alter empirical signal link counts or concentration.
  const existingScenarioLinkIds = new Set(scenarioSignals.map((l) => l.scenario_id));
  const effectiveScenarioSignals: Array<{
    scenario_id: string;
    signal_id: string;
    relationship_description: string;
  }> = scenarioSignals.filter((l) => !controlledScenarioIds.has(l.scenario_id));
  const effectiveParamSignals: Array<{
    signal_id: string;
    influence_weight: number;
  }> = parameterSetSignals.filter(
    (l) => !controlledParamSetIds.has(l.parameter_set_id)
  );

  for (const sc of analyticalScenarios) {
    if (!existingScenarioLinkIds.has(sc.id) && Array.isArray(sc.linked_signals)) {
      for (const ls of sc.linked_signals) {
        effectiveScenarioSignals.push({
          scenario_id: sc.id,
          signal_id: ls.signal_id,
          relationship_description: ls.relationship_description ?? "",
        });
        if (typeof ls.influence_weight === "number") {
          effectiveParamSignals.push({
            signal_id: ls.signal_id,
            influence_weight: ls.influence_weight,
          });
        }
      }
    }
  }

  // Signal Provenance Aggregation
  const sigLinkCounts = new Map<string, number>();
  const sigLinkedScenarioIds = new Map<string, Set<string>>();
  const sigWeights = new Map<string, number[]>();
  for (const link of effectiveScenarioSignals) {
    sigLinkCounts.set(link.signal_id, (sigLinkCounts.get(link.signal_id) ?? 0) + 1);
    const idSet = sigLinkedScenarioIds.get(link.signal_id) ?? new Set<string>();
    idSet.add(link.scenario_id);
    sigLinkedScenarioIds.set(link.signal_id, idSet);
  }
  for (const link of effectiveParamSignals) {
    const arr = sigWeights.get(link.signal_id) ?? [];
    arr.push(link.influence_weight);
    sigWeights.set(link.signal_id, arr);
  }

  // 1. Signal Classification Breakdown
  const classAgg = new Map<
    string,
    {
      count: number;
      relSum: number;
      confSum: number;
      kwSum: number;
      linkedScenarios: number;
      weights: number[];
    }
  >();

  for (const sig of signals) {
    const entry = classAgg.get(sig.classification) ?? {
      count: 0,
      relSum: 0,
      confSum: 0,
      kwSum: 0,
      linkedScenarios: 0,
      weights: [],
    };
    const kw =
      (
        sig.metadata?.relevance_breakdown as
          | { keyword_score?: number }
          | undefined
      )?.keyword_score ?? 0;
    entry.count += 1;
    entry.relSum += sig.relevance_score;
    entry.confSum += sig.confidence_score;
    entry.kwSum += kw;
    entry.linkedScenarios += sigLinkCounts.get(sig.id) ?? 0;
    const wArr = sigWeights.get(sig.id);
    if (wArr && wArr.length > 0) entry.weights.push(...wArr);
    classAgg.set(sig.classification, entry);
  }

  const totalSignals = Math.max(1, signals.length);
  const signalClassifications = [...classAgg.entries()]
    .map(([classification, v]) => ({
      classification,
      is_residual: classification === "general_weak_signal",
      count: v.count,
      share: Math.round((v.count / totalSignals) * 1000) / 10,
      mean_relevance: ROUND3(v.relSum / v.count),
      mean_confidence: ROUND3(v.confSum / v.count),
      mean_keyword_score: ROUND3(v.kwSum / v.count),
      linked_scenarios: v.linkedScenarios,
      mean_influence_weight:
        v.weights.length > 0
          ? ROUND3(v.weights.reduce((a, b) => a + b, 0) / v.weights.length)
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.mean_relevance - a.mean_relevance);

  const residualEntry = signalClassifications.find(
    (c) => c.classification === "general_weak_signal"
  );

  // 2. Signal Scatter Points (Relevance vs Confidence Quadrant)
  const signalScatter = signals.map((s) => ({
    id: s.id,
    title: s.title,
    source_name: s.source_name,
    classification: s.classification,
    relevance_score: ROUND3(s.relevance_score),
    confidence_score: ROUND3(s.confidence_score),
    publication_date: s.publication_date,
    linked_scenarios: sigLinkCounts.get(s.id) ?? 0,
    linked_scenario_ids: [...(sigLinkedScenarioIds.get(s.id) ?? [])].slice(0, 20),
  }));

  // 3. Signal Source Breakdown & Source Governance
  const sourceAgg = new Map<
    string,
    {
      count: number;
      relSum: number;
      confSum: number;
      classes: Map<string, number>;
    }
  >();
  for (const sig of signals) {
    const cur = sourceAgg.get(sig.source_name) ?? {
      count: 0,
      relSum: 0,
      confSum: 0,
      classes: new Map<string, number>(),
    };
    cur.count += 1;
    cur.relSum += sig.relevance_score;
    cur.confSum += sig.confidence_score;
    cur.classes.set(
      sig.classification,
      (cur.classes.get(sig.classification) ?? 0) + 1
    );
    sourceAgg.set(sig.source_name, cur);
  }

  const sourceBreakdown = [...sourceAgg.entries()]
    .map(([source_name, v]) => {
      const topClass =
        [...v.classes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
        "general_weak_signal";
      const gov = getSourceGovernance(source_name);
      return {
        source_name,
        display_name: gov.display_name,
        count: v.count,
        share: Math.round((v.count / totalSignals) * 1000) / 10,
        mean_relevance: ROUND3(v.relSum / v.count),
        mean_confidence: ROUND3(v.confSum / v.count),
        top_classification: topClass,
        license_terms: gov.license_terms,
        review_status: gov.review_status,
        independence_group: gov.independence_group,
        editorial_note: gov.editorial_note,
        is_override: Boolean(gov.is_override),
        verified_at: gov.verified_at,
      };
    })
    .sort((a, b) => b.count - a.count || b.mean_relevance - a.mean_relevance);

  const independenceGroups = new Set(sourceBreakdown.map((s) => s.independence_group));
  const reviewStatusGroups = (statuses: SourceReviewStatus[]) =>
    sourceBreakdown
      .filter((s) => statuses.includes(s.review_status))
      .reduce((acc, s) => acc + s.count, 0);

  const sourceGovernance = {
    total_sources: sourceBreakdown.length,
    independence_group_count: independenceGroups.size,
    reviewed_or_editorial_signals: reviewStatusGroups([
      "peer_reviewed_journal",
      "government_regulatory_agency",
      "standards_body_publication",
      "independent_think_tank",
      "benchmark_evaluation_org",
      "verified_dataset_registry",
      "editorial_journalism",
      "expert_moderated_forum",
      "analyst_curated_newsletter",
      "academic_lab_blog",
    ]),
    preprint_or_community_signals: reviewStatusGroups([
      "preprint_unreviewed",
      "community_curated",
      "open_source_maintainer_release",
      "technical_documentation",
    ]),
    vendor_disclosure_signals: reviewStatusGroups([
      "vendor_primary_disclosure",
      "vendor_research_blog",
      "regulatory_filing_or_earnings",
    ]),
    unverified_or_crowd_signals: reviewStatusGroups([
      "crowd_submitted_unverified",
      "prediction_market_signal",
      "unreviewed_code_artifact",
      "social_media_unverified",
      "unverified_external",
    ]),
    sources: sourceBreakdown.map((s) => ({
      source_name: s.source_name,
      display_name: s.display_name,
      count: s.count,
      share_pct: s.share,
      mean_relevance: s.mean_relevance,
      license_terms: s.license_terms,
      review_status: s.review_status,
      independence_group: s.independence_group,
      editorial_note: s.editorial_note,
      is_override: s.is_override,
      verified_at: s.verified_at,
    })),
  };

  // 4. Signal Publication Timeline
  const dateAgg = new Map<string, { count: number; relSum: number }>();
  for (const sig of signals) {
    const day = (sig.publication_date || sig.collection_date || "").slice(0, 10);
    if (!day) continue;
    const cur = dateAgg.get(day) ?? { count: 0, relSum: 0 };
    cur.count += 1;
    cur.relSum += sig.relevance_score;
    dateAgg.set(day, cur);
  }
  const signalTimeline = [...dateAgg.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, v]) => ({
      date,
      count: v.count,
      mean_relevance: ROUND3(v.relSum / v.count),
    }));

  // 5. Validated Thematic Trends + Overlap Disclosure
  const validatedTrends = detectValidatedTrendsReport(signals, 2, 12);
  const totalTrendMentionSharePct = ROUND1(
    validatedTrends.trends.reduce((acc, t) => acc + Number(t.share ?? 0) * 100, 0)
  );
  const trendValidationWithOverlap = {
    ...validatedTrends.validation,
    is_overlapping: true,
    total_mention_share_pct: totalTrendMentionSharePct,
    overlap_note: `Multi-label thematic matching: individual signals can match multiple ontology themes (or none), so the share column sums to ${totalTrendMentionSharePct}%${totalTrendMentionSharePct > 100 ? " (>100%)" : ""}.`,
  };

  const classifierBenchmark = evaluateClassifierBenchmark();

  const signalHighImpactCount = signals.filter(
    (s) => s.relevance_score >= 0.5 && s.confidence_score >= 0.55
  ).length;
  const signalEvidenceLinkedCount = signals.filter(
    (s) => (sigLinkCounts.get(s.id) ?? 0) > 0
  ).length;
  const signalSummary = {
    total_signals: signals.length,
    unique_event_count: eventClustering.summary.unique_event_count,
    syndicated_event_count: eventClustering.summary.syndicated_event_count,
    mean_source_multiplicity: eventClustering.summary.mean_source_multiplicity,
    max_source_multiplicity: eventClustering.summary.max_source_multiplicity,
    high_impact_count: signalHighImpactCount,
    active_sources: sourceBreakdown.length,
    independence_groups: independenceGroups.size,
    mean_relevance:
      signals.length > 0
        ? ROUND3(signals.reduce((acc, s) => acc + s.relevance_score, 0) / signals.length)
        : 0,
    mean_confidence:
      signals.length > 0
        ? ROUND3(signals.reduce((acc, s) => acc + s.confidence_score, 0) / signals.length)
        : 0,
    evidence_linked_count: signalEvidenceLinkedCount,
    residual_unclassified_count: residualEntry?.count ?? 0,
    residual_unclassified_share_pct: residualEntry?.share ?? 0,
  };

  // 6. Scenario Parameter Profiles, Dispersion, and Similarity-Adjusted Effective Sample Size (n_eff)
  // Controlled scenarios are strictly separated from pooled empirical/generative cohorts.
  const specGroup = analyticalScenarios.filter((s) => s.generation_method === "speculative");
  const evGroup = analyticalScenarios.filter((s) => s.generation_method === "evidence_based");
  const genGroup = analyticalScenarios.filter((s) => s.generation_method === "genetic");
  const multiAsiGroup = analyticalScenarios.filter((s) => s.generation_method === "multi_asi");

  const nEffAll = computeEffectiveSampleSize(analyticalScenarios);
  const nEffSpec = computeEffectiveSampleSize(specGroup, analyticalScenarios);
  const nEffEv = computeEffectiveSampleSize(evGroup, analyticalScenarios);
  const nEffGen = computeEffectiveSampleSize(genGroup, analyticalScenarios);
  const nEffMultiAsi = computeEffectiveSampleSize(multiAsiGroup, analyticalScenarios);
  const nEffControlled = computeEffectiveSampleSize(controlledGroup);

  const dimensions: Array<{
    key: string;
    label: string;
    shortLabel: string;
    unit: string;
    normalized: boolean;
    extract: (s: ScenarioRecord) => number;
  }> = [
    {
      key: "strategic_decisiveness",
      label: "Strategic Decisiveness",
      shortLabel: "Decisiveness",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.asi_emergence.strategic_decisiveness,
    },
    {
      key: "recursive_self_improvement_rate",
      label: "Recursive Self-Improvement",
      shortLabel: "RSI Rate",
      unit: "0-1",
      normalized: true,
      extract: (s) =>
        s.structured_data.ai_capability_progression.recursive_self_improvement_rate,
    },
    {
      key: "agentic_autonomy",
      label: "Agentic Autonomy",
      shortLabel: "Autonomy",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.ai_architecture.agentic_autonomy,
    },
    {
      key: "alignment_maturity",
      label: "Alignment Maturity",
      shortLabel: "Alignment",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.alignment_and_control.alignment_maturity,
    },
    {
      key: "deception_risk",
      label: "Deception Risk",
      shortLabel: "Deception",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.alignment_and_control.deception_risk,
    },
    {
      key: "race_intensity",
      label: "Geopolitical Race Intensity",
      shortLabel: "Race Intensity",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.geopolitical_competition.race_intensity,
    },
    {
      key: "enforcement_capacity",
      label: "Governance Enforcement",
      shortLabel: "Enforcement",
      unit: "0-1",
      normalized: true,
      extract: (s) => s.structured_data.governance_regime.enforcement_capacity,
    },
    {
      key: "human_agency_preservation",
      label: "Human Agency Preservation",
      shortLabel: "Human Agency",
      unit: "0-1",
      normalized: true,
      extract: (s) =>
        s.structured_data.human_ai_relationship.human_agency_preservation,
    },
    {
      key: "horizon_years",
      label: "Target Horizon",
      shortLabel: "Horizon (yrs)",
      unit: "yrs",
      normalized: false,
      extract: (s) => s.structured_data.ai_capability_progression.horizon_years,
    },
    {
      key: "productivity_multiplier",
      label: "Productivity Multiplier",
      shortLabel: "Productivity",
      unit: "x",
      normalized: false,
      extract: (s) =>
        s.structured_data.economic_transformation.productivity_multiplier,
    },
  ];

  const parameterProfiles = dimensions.map((d) => ({
    key: d.key,
    label: d.label,
    short_label: d.shortLabel,
    unit: d.unit,
    normalized: d.normalized,
    all: computeDistribution(analyticalScenarios.map(d.extract), nEffAll, `all:${d.key}`),
    speculative: computeDistribution(specGroup.map(d.extract), nEffSpec, `spec:${d.key}`),
    evidence_based: computeDistribution(evGroup.map(d.extract), nEffEv, `ev:${d.key}`),
    genetic: computeDistribution(genGroup.map(d.extract), nEffGen, `gen:${d.key}`),
    multi_asi: computeDistribution(multiAsiGroup.map(d.extract), nEffMultiAsi, `multi:${d.key}`),
  }));

  // 7. Pairwise Pearson & Spearman Rank Correlation Matrices (Pooled + Within-Method Generator Constraints)
  const corrDims = [
    dimensions[8], // horizon_years
    dimensions[0], // strategic_decisiveness
    dimensions[1], // recursive_self_improvement_rate
    dimensions[3], // alignment_maturity
    dimensions[4], // deception_risk
    dimensions[5], // race_intensity
    dimensions[6], // enforcement_capacity
    dimensions[9], // productivity_multiplier
  ];

  const corrLabels = corrDims.map((d) => ({
    key: d.key,
    label: d.label,
    short_label: d.shortLabel,
  }));

  const buildCorrelationBlock = (subset: ScenarioRecord[], scopeLabel: string) => {
    const series = corrDims.map((d) => subset.map(d.extract));
    const values: number[][] = corrDims.map((_, i) =>
      corrDims.map((__, j) =>
        i === j ? 1 : pearsonCorrelation(series[i], series[j])
      )
    );
    const spearmanValues: number[][] = corrDims.map((_, i) =>
      corrDims.map((__, j) =>
        i === j ? 1 : spearmanCorrelation(series[i], series[j])
      )
    );
    const pairs: Array<{ dim_a: string; dim_b: string; r: number; rho: number }> = [];
    for (let i = 0; i < corrDims.length; i += 1) {
      for (let j = i + 1; j < corrDims.length; j += 1) {
        pairs.push({
          dim_a: corrDims[i].label,
          dim_b: corrDims[j].label,
          r: values[i][j],
          rho: spearmanValues[i][j],
        });
      }
    }
    return {
      scope: scopeLabel,
      n: subset.length,
      dimensions: corrLabels,
      values,
      spearman_values: spearmanValues,
      top_pairs: [...pairs].sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 6),
      top_spearman_pairs: [...pairs]
        .sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho))
        .slice(0, 6)
        .map((p) => ({ dim_a: p.dim_a, dim_b: p.dim_b, r: p.r, rho: p.rho })),
    };
  };

  const pooledCorr = buildCorrelationBlock(analyticalScenarios, "pooled");
  const correlationMatrices = {
    pooled: pooledCorr,
    speculative: buildCorrelationBlock(specGroup, "speculative"),
    evidence_based: buildCorrelationBlock(evGroup, "evidence_based"),
    genetic: buildCorrelationBlock(genGroup, "genetic"),
    multi_asi: buildCorrelationBlock(multiAsiGroup, "multi_asi"),
    generator_constraint_note:
      "Generated parameter correlations reflect structural generator coupling rules, coherence repairs, and evolutionary selection rather than empirical real-world causal laws. Researcher-controlled scenarios are excluded from all pooled and method correlation matrices.",
  };

  // 8. 2D Phase Space Points per Scenario (all 30 Scenario ParameterConfig axes)
  const phaseSpacePoints = scenarios.map((s) => {
    const d = s.structured_data;
    return {
      id: s.id,
      title: s.title,
      experiment_name: expNameById.get(s.experiment_id) ?? "Experiment",
      generation_method: s.generation_method,
      status: s.status,
      seed: s.random_seed,
      // 16 Numeric parameters
      horizon_years: d.ai_capability_progression.horizon_years,
      recursive_self_improvement_rate: ROUND3(
        d.ai_capability_progression.recursive_self_improvement_rate
      ),
      algorithmic_efficiency_gain: ROUND3(
        d.technological_development.algorithmic_efficiency_gain
      ),
      agentic_autonomy: ROUND3(d.ai_architecture.agentic_autonomy),
      interpretability_level: ROUND3(d.ai_architecture.interpretability_level),
      automation_displacement: ROUND3(
        d.economic_transformation.automation_displacement
      ),
      productivity_multiplier: ROUND3(
        d.economic_transformation.productivity_multiplier
      ),
      enforcement_capacity: ROUND3(d.governance_regime.enforcement_capacity),
      alignment_maturity: ROUND3(d.alignment_and_control.alignment_maturity),
      deception_risk: ROUND3(d.alignment_and_control.deception_risk),
      race_intensity: ROUND3(d.geopolitical_competition.race_intensity),
      human_agency_preservation: ROUND3(
        d.human_ai_relationship.human_agency_preservation
      ),
      societal_trust: ROUND3(d.human_ai_relationship.societal_trust),
      open_source_viability: ROUND3(
        d.technological_concentration.open_source_viability
      ),
      frontier_actor_count: d.technological_concentration.frontier_actor_count,
      strategic_decisiveness: ROUND3(d.asi_emergence.strategic_decisiveness),
      // 14 Categorical parameters
      pace: d.ai_capability_progression.pace,
      compute_scaling: d.technological_development.compute_scaling,
      hardware_bottleneck: d.technological_development.hardware_bottleneck,
      paradigm: d.ai_architecture.paradigm,
      distribution_model: d.economic_transformation.distribution_model,
      regulatory_model: d.governance_regime.regulatory_model,
      international_coordination: d.governance_regime.international_coordination,
      corrigibility: d.alignment_and_control.corrigibility,
      polarity: d.geopolitical_competition.polarity,
      espionage_and_proliferation:
        d.geopolitical_competition.espionage_and_proliferation,
      integration_mode: d.human_ai_relationship.integration_mode,
      market_structure: d.technological_concentration.market_structure,
      takeoff_speed:
        d.asi_emergence.takeoff_speed ??
        s.assembled_data.scenario.emergence_profile.takeoff_speed,
      emergence_mode:
        d.asi_emergence.emergence_mode ??
        s.assembled_data.scenario.emergence_profile.mode,
      regime_tags: s.assembled_data.scenario.regime_tags,
      ...(s.generation_method === "controlled"
        ? {
            controlled_metadata:
              ((s.assembled_data?.provenance as Record<string, unknown> | undefined)
                ?.controlled as ControlledGenerationMetadata | undefined) ?? null,
          }
        : {}),
    };
  });

  // 9. Categorical Distributions
  const buildCategoricalBreakdown = (
    extractor: (s: ScenarioRecord) => string
  ) => {
    const map = new Map<
      string,
      {
        total: number;
        speculative: number;
        evidence_based: number;
        genetic: number;
        multi_asi: number;
      }
    >();
    for (const s of analyticalScenarios) {
      const key = extractor(s);
      const cur = map.get(key) ?? {
        total: 0,
        speculative: 0,
        evidence_based: 0,
        genetic: 0,
        multi_asi: 0,
      };
      cur.total += 1;
      if (s.generation_method === "speculative") cur.speculative += 1;
      if (s.generation_method === "evidence_based") cur.evidence_based += 1;
      if (s.generation_method === "genetic") cur.genetic += 1;
      if (s.generation_method === "multi_asi") cur.multi_asi += 1;
      map.set(key, cur);
    }
    const denom = Math.max(1, analyticalScenarios.length);
    return [...map.entries()]
      .map(([category, v]) => ({
        category,
        total: v.total,
        share: Math.round((v.total / denom) * 1000) / 10,
        speculative: v.speculative,
        evidence_based: v.evidence_based,
        genetic: v.genetic,
        multi_asi: v.multi_asi,
      }))
      .sort((a, b) => b.total - a.total);
  };

  const emergenceModes = buildCategoricalBreakdown(
    (s) => s.assembled_data.scenario.emergence_profile.mode
  );
  const takeoffSpeeds = buildCategoricalBreakdown(
    (s) => s.assembled_data.scenario.emergence_profile.takeoff_speed
  );

  const regimeMap = new Map<
    string,
    {
      total: number;
      speculative: number;
      evidence_based: number;
      genetic: number;
      multi_asi: number;
    }
  >();
  for (const s of analyticalScenarios) {
    for (const tag of s.assembled_data.scenario.regime_tags) {
      const cur = regimeMap.get(tag) ?? {
        total: 0,
        speculative: 0,
        evidence_based: 0,
        genetic: 0,
        multi_asi: 0,
      };
      cur.total += 1;
      if (s.generation_method === "speculative") cur.speculative += 1;
      if (s.generation_method === "evidence_based") cur.evidence_based += 1;
      if (s.generation_method === "genetic") cur.genetic += 1;
      if (s.generation_method === "multi_asi") cur.multi_asi += 1;
      regimeMap.set(tag, cur);
    }
  }
  const totalScenariosDenom = Math.max(1, analyticalScenarios.length);
  const regimeTags = [...regimeMap.entries()]
    .map(([tag, v]) => ({
      tag,
      total: v.total,
      share: Math.round((v.total / totalScenariosDenom) * 1000) / 10,
      speculative: v.speculative,
      evidence_based: v.evidence_based,
      genetic: v.genetic,
      multi_asi: v.multi_asi,
    }))
    .sort((a, b) => b.total - a.total);

  // 10. Signal-to-Scenario Provenance Impact & Concentration Diagnostics
  const signalMap = new Map(signals.map((s) => [s.id, s]));
  const scenarioMap = new Map(analyticalScenarios.map((s) => [s.id, s]));
  const provByClass = new Map<
    string,
    {
      links: number;
      scenarioIds: Set<string>;
      alignSum: number;
      decSum: number;
      decepSum: number;
    }
  >();

  for (const link of effectiveScenarioSignals) {
    const sig = signalMap.get(link.signal_id);
    const sc = scenarioMap.get(link.scenario_id);
    if (!sig || !sc) continue;
    const cur = provByClass.get(sig.classification) ?? {
      links: 0,
      scenarioIds: new Set<string>(),
      alignSum: 0,
      decSum: 0,
      decepSum: 0,
    };
    cur.links += 1;
    if (!cur.scenarioIds.has(sc.id)) {
      cur.scenarioIds.add(sc.id);
      cur.alignSum += sc.structured_data.alignment_and_control.alignment_maturity;
      cur.decSum += sc.structured_data.asi_emergence.strategic_decisiveness;
      cur.decepSum += sc.structured_data.alignment_and_control.deception_risk;
    }
    provByClass.set(sig.classification, cur);
  }

  const provenanceImpact = [...provByClass.entries()]
    .map(([classification, v]) => {
      const scCount = Math.max(1, v.scenarioIds.size);
      return {
        classification,
        links_count: v.links,
        unique_scenarios: v.scenarioIds.size,
        mean_scenario_alignment: ROUND3(v.alignSum / scCount),
        mean_scenario_decisiveness: ROUND3(v.decSum / scCount),
        mean_scenario_deception: ROUND3(v.decepSum / scCount),
      };
    })
    .sort((a, b) => b.links_count - a.links_count);

  const sortedLinkSignals = [...sigLinkCounts.entries()]
    .map(([signal_id, count]) => ({
      signal_id,
      title: signalMap.get(signal_id)?.title ?? signal_id,
      classification: signalMap.get(signal_id)?.classification ?? "unknown",
      count,
    }))
    .sort((a, b) => b.count - a.count);

  const totalLinksCount = effectiveScenarioSignals.length;
  const top1Sig = sortedLinkSignals[0] ?? null;
  const top3Sum = sortedLinkSignals.slice(0, 3).reduce((acc, s) => acc + s.count, 0);
  const herfindahlHhi =
    totalLinksCount > 0
      ? ROUND4(
          sortedLinkSignals.reduce(
            (acc, s) => acc + (s.count / totalLinksCount) ** 2,
            0
          )
        )
      : 0;
  const alignVals = provenanceImpact.map((p) => p.mean_scenario_alignment);
  const decVals = provenanceImpact.map((p) => p.mean_scenario_decisiveness);
  const alignSpread =
    alignVals.length > 1
      ? ROUND3(Math.max(...alignVals) - Math.min(...alignVals))
      : 0;
  const decSpread =
    decVals.length > 1 ? ROUND3(Math.max(...decVals) - Math.min(...decVals)) : 0;
  const differentialShiftDetected = alignSpread >= 0.02 || decSpread >= 0.02;

  const provenanceConcentration = {
    total_links: totalLinksCount,
    unique_signals_linked: sortedLinkSignals.length,
    top1_signal_id: top1Sig?.signal_id ?? null,
    top1_signal_title: top1Sig?.title ?? null,
    top1_links: top1Sig?.count ?? 0,
    top1_link_share_pct:
      totalLinksCount > 0 && top1Sig
        ? ROUND1((top1Sig.count / totalLinksCount) * 100)
        : 0,
    top1_evidence_capture_pct:
      evGroup.length > 0 && top1Sig
        ? ROUND1((Math.min(top1Sig.count, evGroup.length) / evGroup.length) * 100)
        : 0,
    top3_link_share_pct:
      totalLinksCount > 0 ? ROUND1((top3Sum / totalLinksCount) * 100) : 0,
    herfindahl_hhi: herfindahlHhi,
    align_spread: alignSpread,
    dec_spread: decSpread,
    differential_shift_detected: differentialShiftDetected,
    diagnostic_note:
      totalLinksCount === 0
        ? "No scenario-to-signal provenance links recorded yet."
        : !differentialShiftDetected
        ? `No differential parameter shift detected across signal classes (alignment spread=${alignSpread.toFixed(3)}, decisiveness spread=${decSpread.toFixed(3)}): shared high-frequency anchor signals link broadly across the same evidence scenarios (top signal "${top1Sig?.title ?? "N/A"}" appears in ${top1Sig?.count ?? 0} scenarios; HHI=${herfindahlHhi.toFixed(4)}).`
        : `Differential provenance sensitivity observed (alignment spread=${alignSpread.toFixed(3)}, decisiveness spread=${decSpread.toFixed(3)}); top signal "${top1Sig?.title ?? "N/A"}" links to ${top1Sig?.count ?? 0} scenarios (HHI=${herfindahlHhi.toFixed(4)}).`,
  };

  // 11. Validation Stage Stats, Schema Conformance Rate & Capability Disclosure
  const analyticalValidationResults = validationResults.filter((vr) =>
    analyticalScenarioIds.has(vr.scenario_id)
  );
  const stageMap = new Map<
    string,
    { checks: number; passed: number; errors: number; warnings: number }
  >();
  for (const vr of analyticalValidationResults) {
    const cur = stageMap.get(vr.validation_stage) ?? {
      checks: 0,
      passed: 0,
      errors: 0,
      warnings: 0,
    };
    cur.checks += 1;
    if (vr.passed) cur.passed += 1;
    cur.errors += vr.errors.length;
    cur.warnings += vr.warnings.length;
    stageMap.set(vr.validation_stage, cur);
  }
  const validationStages = ["structural", "semantic", "consistency"].map(
    (stage) => {
      const v = stageMap.get(stage) ?? {
        checks: 0,
        passed: 0,
        errors: 0,
        warnings: 0,
      };
      return {
        stage,
        ...v,
        pass_rate:
          v.checks > 0 ? Math.round((v.passed / v.checks) * 1000) / 10 : 100,
      };
    }
  );

  const METADATA_REPAIR_FIELDS = new Set([
    "target_horizon_years",
    "emergence_profile",
    "regime_tags",
  ]);
  const iter0ByScenario = new Map<string, ValidationRecord[]>();
  for (const vr of analyticalValidationResults) {
    if ((vr.correction_iteration ?? 0) === 0) {
      const list = iter0ByScenario.get(vr.scenario_id) ?? [];
      list.push(vr);
      iter0ByScenario.set(vr.scenario_id, list);
    }
  }

  let rawFirstPassCount = 0;
  let repairedToPassCount = 0;
  let metadataRepairsTotal = 0;
  let substantiveRepairsTotal = 0;
  let rejectedCollidingRepairsTotal = 0;
  for (const s of analyticalScenarios) {
    const valMeta = (s.assembled_data?.validation ?? {}) as {
      raw_first_pass_passed?: boolean;
      repairs_applied?: number;
      metadata_repairs_applied?: number;
      substantive_repairs_applied?: number;
      rejected_colliding_repairs?: number;
      fields_changed?: string[];
    };
    const iter0 = iter0ByScenario.get(s.id);
    const rawPassed =
      typeof valMeta.raw_first_pass_passed === "boolean"
        ? valMeta.raw_first_pass_passed
        : iter0 && iter0.length > 0
        ? iter0.every((v) => v.passed)
        : s.status === "validated" &&
          Number(s.assembled_data?.correction_attempts ?? 0) === 0;
    if (rawPassed) {
      rawFirstPassCount += 1;
    } else if (s.status === "validated") {
      repairedToPassCount += 1;
    }

    if (
      typeof valMeta.metadata_repairs_applied === "number" ||
      typeof valMeta.substantive_repairs_applied === "number"
    ) {
      metadataRepairsTotal += Number(valMeta.metadata_repairs_applied ?? 0);
      substantiveRepairsTotal += Number(valMeta.substantive_repairs_applied ?? 0);
    } else if (Array.isArray(valMeta.fields_changed) && valMeta.fields_changed.length > 0) {
      for (const f of valMeta.fields_changed) {
        if (METADATA_REPAIR_FIELDS.has(f)) metadataRepairsTotal += 1;
        else substantiveRepairsTotal += 1;
      }
    } else {
      const legacyRepairs = Number(valMeta.repairs_applied ?? 0);
      if (Number.isFinite(legacyRepairs) && legacyRepairs > 0) {
        substantiveRepairsTotal += legacyRepairs;
      }
    }
    rejectedCollidingRepairsTotal += Number(valMeta.rejected_colliding_repairs ?? 0);
  }

  const wellFormedCount = analyticalScenarios.filter((s) => s.status === "validated").length;
  const rejectedCount = analyticalScenarios.filter((s) => s.status === "rejected").length;
  const analyticalCount = analyticalScenarios.length;
  const validationDisclosure = {
    checks_enforced: VALIDATOR_CAPABILITY_DISCLOSURE.can_catch,
    blind_spots: VALIDATOR_CAPABILITY_DISCLOSURE.cannot_catch,
    ...VALIDATOR_CAPABILITY_DISCLOSURE,
    raw_first_pass_scenarios: rawFirstPassCount,
    raw_first_pass_rate_pct:
      analyticalCount > 0 ? ROUND1((rawFirstPassCount / analyticalCount) * 100) : 0,
    repaired_to_pass_scenarios: repairedToPassCount,
    well_formed_scenarios: wellFormedCount,
    post_repair_pass_scenarios: wellFormedCount,
    post_repair_pass_rate_pct:
      analyticalCount > 0 ? ROUND1((wellFormedCount / analyticalCount) * 100) : 0,
    rejected_scenarios: rejectedCount,
    unresolved_failures: rejectedCount,
    well_formed_rate_pct:
      analyticalCount > 0 ? ROUND1((wellFormedCount / analyticalCount) * 100) : 0,
    rejection_rate_pct:
      analyticalCount > 0 ? ROUND1((rejectedCount / analyticalCount) * 100) : 0,
    metadata_repairs_applied: metadataRepairsTotal,
    substantive_repairs_applied: substantiveRepairsTotal,
    rejected_colliding_repairs: rejectedCollidingRepairsTotal,
  };

  // 12. Calibration Series & Scenario-Weighted Non-Mock Breakdown Per Model
  const calibrationSeries = [...calibrationReports]
    .slice()
    .reverse()
    .map((rep) => {
      const summary = rep.summary as
        | {
            total?: number;
            rates?: { first_pass_valid?: number };
            latency_seconds?: { all?: { mean?: number } };
            llm_attempts_total?: number;
          }
        | undefined;
      return {
        filename: String(rep.filename),
        label: String(rep.filename)
          .replace("validation_calibration_", "")
          .replace(".json", "")
          .slice(0, 15),
        model: String(rep.model ?? "unknown"),
        mode: rep.mock ? "mock" : "real-ollama",
        generated_at: typeof rep.generated_at === "string" ? rep.generated_at : null,
        is_mock: Boolean(rep.mock),
        total: Number(summary?.total ?? 0),
        first_pass_valid_pct: Math.round(
          Number(summary?.rates?.first_pass_valid ?? 0) * 1000
        ) / 10,
        mean_latency_sec:
          Math.round(Number(summary?.latency_seconds?.all?.mean ?? 0) * 100) / 100,
        llm_attempts: Number(summary?.llm_attempts_total ?? 0),
      };
    });

  const nonMockCalRuns = calibrationSeries.filter((c) => !c.is_mock && c.total > 0);
  const mockCalRuns = calibrationSeries.filter((c) => c.is_mock);
  const nonMockScenariosTotal = nonMockCalRuns.reduce((acc, c) => acc + c.total, 0);
  const nonMockDates = nonMockCalRuns
    .map((c) => c.generated_at?.slice(0, 10) ?? null)
    .filter((d): d is string => Boolean(d))
    .sort();
  const earliestCalDate = nonMockDates[0] ?? null;
  const latestCalDate = nonMockDates[nonMockDates.length - 1] ?? null;
  const calDateRange =
    earliestCalDate && latestCalDate
      ? earliestCalDate === latestCalDate
        ? earliestCalDate
        : `${earliestCalDate}..${latestCalDate}`
      : null;
  const weightedFirstPassPct =
    nonMockScenariosTotal > 0
      ? ROUND1(
          nonMockCalRuns.reduce(
            (acc, c) => acc + c.first_pass_valid_pct * c.total,
            0
          ) / nonMockScenariosTotal
        )
      : 0;
  const weightedLatencySec =
    nonMockScenariosTotal > 0
      ? ROUND2(
          nonMockCalRuns.reduce(
            (acc, c) => acc + c.mean_latency_sec * c.total,
            0
          ) / nonMockScenariosTotal
        )
      : 0;

  const modelCalMap = new Map<
    string,
    {
      model: string;
      mode: string;
      runs: number;
      total_scenarios: number;
      weighted_valid_sum: number;
      weighted_latency_sum: number;
    }
  >();
  for (const run of nonMockCalRuns) {
    const cur = modelCalMap.get(run.model) ?? {
      model: run.model,
      mode: run.mode,
      runs: 0,
      total_scenarios: 0,
      weighted_valid_sum: 0,
      weighted_latency_sum: 0,
    };
    cur.runs += 1;
    cur.total_scenarios += run.total;
    cur.weighted_valid_sum += run.first_pass_valid_pct * run.total;
    cur.weighted_latency_sum += run.mean_latency_sec * run.total;
    modelCalMap.set(run.model, cur);
  }

  const calibrationSummary = {
    non_mock_runs: nonMockCalRuns.length,
    non_mock_scenarios: nonMockScenariosTotal,
    mock_runs_excluded: mockCalRuns.length,
    mock_scenarios_excluded: mockCalRuns.reduce((acc, c) => acc + c.total, 0),
    weighted_first_pass_pct: weightedFirstPassPct,
    weighted_latency_sec: weightedLatencySec,
    earliest_date: earliestCalDate,
    latest_date: latestCalDate,
    date_range: calDateRange,
    by_model: [...modelCalMap.values()]
      .map((m) => ({
        model: m.model,
        mode: m.mode,
        runs: m.runs,
        total_scenarios: m.total_scenarios,
        weighted_first_pass_pct: ROUND1(
          m.weighted_valid_sum / Math.max(1, m.total_scenarios)
        ),
        weighted_latency_sec: ROUND2(
          m.weighted_latency_sum / Math.max(1, m.total_scenarios)
        ),
      }))
      .sort((a, b) => b.total_scenarios - a.total_scenarios),
  };

  // 13. Optimizer Selection Objective Usage & Specs
  const objectiveUsage: Record<string, number> = {};
  for (const s of genGroup) {
    const obj = String(
      (s.assembled_data?.provenance as { objective?: string } | undefined)
        ?.objective ?? "balanced"
    );
    objectiveUsage[obj] = (objectiveUsage[obj] ?? 0) + 1;
  }
  const optimizerSpecs = Object.values(EVOLUTION_OBJECTIVE_SPECS).map((spec) => ({
    ...spec,
    observed_scenarios: objectiveUsage[spec.objective] ?? 0,
  }));

  // 14. Empirical Layer Status (Quantitative Panel Ingestion + Signals + Claims + Signposts)
  const countTopicSignals = (pattern: RegExp) =>
    signals.filter((s) => pattern.test(`${s.title} ${s.content}`)).length;

  const computeMentions = countTopicSignals(
    /compute|datacenter|gpu|cluster|semiconductor|flop|scaling/i
  );
  const alignMentions = countTopicSignals(
    /alignment|oversight|deception|corrigib|scheming|eval/i
  );
  const laborMentions = countTopicSignals(
    /labor|wage|employment|workforce|displacement|productivity/i
  );
  const treatyMentions = countTopicSignals(
    /treaty|licensing|export control|inspection|verification/i
  );

  const obsByIndicator = new Map<string, QuantitativeObservation[]>();
  for (const obs of quantitativeObservations) {
    const arr = obsByIndicator.get(obs.indicator_id) ?? [];
    arr.push(obs);
    obsByIndicator.set(obs.indicator_id, arr);
  }

  const indicatorMeta = [
    {
      id: "ind_compute_elasticity",
      name: "Effective Training Compute & Grid Headroom",
      unit: "FLOPs / MW (panel series)",
      observed_signal_mentions: computeMentions,
      emptyReason:
        "RSS/preprint text mentions hardware constraints without standardized multi-quarter MW/FLOP time-series.",
    },
    {
      id: "ind_alignment_eval_pass",
      name: "Frontier Deceptive-Alignment Eval Failure Rate",
      unit: "% benchmark failures",
      observed_signal_mentions: alignMentions,
      emptyReason:
        "No standardized external eval ledger connected; qualitative forum/preprint abstracts only.",
    },
    {
      id: "ind_cognitive_labor_displacement",
      name: "Cognitive Sector Employment & Wage Shift",
      unit: "YoY % displacement",
      observed_signal_mentions: laborMentions,
      emptyReason:
        "Economic macro series not yet ingested into quantitative baseline store.",
    },
    {
      id: "ind_compute_metering_verification",
      name: "Cross-Jurisdiction Compute Telemetry Verification Coverage",
      unit: "% covered frontier clusters",
      observed_signal_mentions: treatyMentions,
      emptyReason:
        "Policy proposals tracked as text signals; operational inspection telemetry absent.",
    },
  ];

  const verifiedObsCountTotal = quantitativeObservations.filter(
    (o) => o.data_origin === "verified_external"
  ).length;
  const seedObsCountTotal = quantitativeObservations.length - verifiedObsCountTotal;

  const dynamicIndicators = indicatorMeta.map((meta) => {
    const allSeries = [...(obsByIndicator.get(meta.id) ?? [])].sort((a, b) =>
      a.observed_date.localeCompare(b.observed_date)
    );
    const verifiedSeries = allSeries.filter(
      (o) => o.data_origin === "verified_external"
    );
    const seedCount = allSeries.length - verifiedSeries.length;
    const distinctDates = new Set(
      verifiedSeries.map((o) => o.observed_date.slice(0, 10))
    ).size;
    const obsCount = verifiedSeries.length;
    const earliest = obsCount > 0 ? verifiedSeries[0] : null;
    const latest = obsCount > 0 ? verifiedSeries[obsCount - 1] : null;
    const prev = obsCount > 1 ? verifiedSeries[obsCount - 2] : null;
    const earliestDate = earliest ? earliest.observed_date.slice(0, 10) : null;
    const latestDate = latest ? latest.observed_date.slice(0, 10) : null;
    const dateRange =
      earliestDate && latestDate
        ? earliestDate === latestDate
          ? earliestDate
          : `${earliestDate} to ${latestDate}`
        : null;
    const trendDelta =
      latest && prev ? ROUND3(latest.value - prev.value) : null;

    const missingForPartial = Math.max(0, 3 - obsCount);
    const missingForAdequateObs = Math.max(0, 6 - obsCount);
    const missingForAdequateDates = Math.max(0, 2 - distinctDates);
    const missingToAdequacyParts: string[] = [];
    if (missingForAdequateObs > 0) {
      missingToAdequacyParts.push(
        `+${missingForAdequateObs} verified obs`
      );
    }
    if (missingForAdequateDates > 0) {
      missingToAdequacyParts.push(
        `+${missingForAdequateDates} distinct date${missingForAdequateDates === 1 ? "" : "s"}`
      );
    }
    const missingToAdequacy =
      missingToAdequacyParts.length === 0
        ? "Meets adequate threshold"
        : `${missingToAdequacyParts.join(", ")} for adequate${missingForPartial > 0 ? ` (+${missingForPartial} obs for partial)` : ""}`;

    let adequacy: "insufficient_data" | "partial" | "adequate" = "insufficient_data";
    let reason =
      seedCount > 0
        ? `${seedCount} illustrative seed point(s) excluded from adequacy scoring; log >=3 verified external observations for partial status.`
        : meta.emptyReason;
    if (obsCount >= 6 && distinctDates >= 2) {
      adequacy = "adequate";
      reason = `${obsCount} verified external observations spanning ${distinctDates} distinct dates (latest ${latest?.value} ${latest?.unit || meta.unit} on ${latest?.observed_date}).`;
    } else if (obsCount >= 3) {
      adequacy = "partial";
      reason = `${obsCount} verified external observations logged across ${distinctDates} distinct date(s); >=6 across >=2 dates required for adequate calibration.`;
    } else if (obsCount > 0) {
      reason = `Only ${obsCount} verified external observation(s) logged so far; >=3 observations needed for partial status.`;
    }

    return {
      id: meta.id,
      name: meta.name,
      unit: meta.unit,
      observed_signal_mentions: meta.observed_signal_mentions,
      observation_count: obsCount,
      seed_observation_count: seedCount,
      distinct_dates: distinctDates,
      earliest_date: earliestDate,
      date_range: dateRange,
      latest_value: latest ? ROUND3(latest.value) : null,
      latest_date: latest ? latest.observed_date : null,
      trend_delta: trendDelta,
      missing_for_partial: missingForPartial,
      missing_for_adequate_obs: missingForAdequateObs,
      missing_for_adequate_dates: missingForAdequateDates,
      missing_to_adequacy: missingToAdequacy,
      adequacy,
      reason,
    };
  });

  const indMap = new Map(dynamicIndicators.map((i) => [i.id, i]));
  const adequateIndCount = dynamicIndicators.filter((i) => i.adequacy === "adequate").length;
  const partialOrAdequateCount = dynamicIndicators.filter(
    (i) => i.adequacy === "partial" || i.adequacy === "adequate"
  ).length;
  const empiricalSummaryStatus: "insufficient_data" | "partial" | "adequate" =
    adequateIndCount >= 2 && partialOrAdequateCount === dynamicIndicators.length
      ? "adequate"
      : partialOrAdequateCount > 0 || verifiedObsCountTotal > 0
      ? "partial"
      : "insufficient_data";

  const alignObsCount = indMap.get("ind_alignment_eval_pass")?.observation_count ?? 0;
  const computePlusTreatyObsCount =
    (indMap.get("ind_compute_elasticity")?.observation_count ?? 0) +
    (indMap.get("ind_compute_metering_verification")?.observation_count ?? 0);
  const treatyObsCount =
    indMap.get("ind_compute_metering_verification")?.observation_count ?? 0;

  const empiricalLayer = {
    summary_status: empiricalSummaryStatus,
    observations_count: quantitativeObservations.length,
    verified_observations_count: verifiedObsCountTotal,
    illustrative_seed_count: seedObsCountTotal,
    note:
      verifiedObsCountTotal === 0 && seedObsCountTotal === 0
        ? "OASIOS currently ingests text abstracts/metadata without logged quantitative time-series points; indicators carry explicit 'insufficient_data' flags until measured panel observations are ingested."
        : verifiedObsCountTotal === 0
        ? `${seedObsCountTotal} illustrative seed point(s) present, but 0 verified external observations logged — indicators remain 'insufficient_data' until real source-cited measurements are imported.`
        : `${verifiedObsCountTotal} verified external observation(s) logged${seedObsCountTotal > 0 ? ` (${seedObsCountTotal} illustrative seed excluded)` : ""} (${adequateIndCount}/4 indicators adequate, ${partialOrAdequateCount}/4 partial+adequate).`,
    indicators: dynamicIndicators,
    claims: [
      {
        id: "claim_oversight_scaling",
        statement:
          "Constitutional and automated oversight keeps alignment maturity stable above 0.8 agentic autonomy.",
        evidence_mentions: alignMentions,
        observation_support: alignObsCount,
        adequacy: (indMap.get("ind_alignment_eval_pass")?.adequacy ?? "insufficient_data") as
          | "insufficient_data"
          | "partial"
          | "adequate",
        verdict:
          alignObsCount >= 6
            ? `Backed by ${alignObsCount} verified eval observations (latest ${indMap.get("ind_alignment_eval_pass")?.latest_value ?? "n/a"}%).`
            : alignObsCount > 0
            ? `${alignObsCount} verified eval observation(s) logged; insufficient longitudinal panel density to resolve claim.`
            : "Unresolved empirical claim: generator assumptions vary widely across methods and lack verified longitudinal eval calibration.",
      },
      {
        id: "claim_compute_concentration",
        statement:
          "Frontier capability remains concentrated among <=6 actors due to semiconductor and power choke points.",
        evidence_mentions: computeMentions + treatyMentions,
        observation_support: computePlusTreatyObsCount,
        adequacy: (computePlusTreatyObsCount >= 6
          ? "adequate"
          : computePlusTreatyObsCount >= 3
          ? "partial"
          : "insufficient_data") as "insufficient_data" | "partial" | "adequate",
        verdict:
          computePlusTreatyObsCount >= 6
            ? `${computePlusTreatyObsCount} verified compute and metering observations logged across tracked hubs.`
            : computePlusTreatyObsCount > 0
            ? `${computePlusTreatyObsCount} verified compute/metering observations logged; macro concentration panel still sparse.`
            : "Supported only by qualitative preprint/blog frequency; open-weights diffusion benchmarks remain incomplete.",
      },
    ],
    signposts: [
      {
        id: "sp_autonomous_eval_gaming",
        signpost: "Verified reproducible eval-gaming in frontier agent sandboxes",
        observed_signals: alignMentions,
        observation_support: alignObsCount,
        status: (alignObsCount >= 6
          ? "triggered"
          : alignObsCount >= 3
          ? "monitoring"
          : "insufficient_data") as "insufficient_data" | "monitoring" | "triggered",
        threshold: ">= 3 independent peer-reviewed benchmark replications (or >=6 logged eval points)",
      },
      {
        id: "sp_treaty_hardware_metering",
        signpost: "Binding multilateral compute telemetry or fab licensing treaty ratified",
        observed_signals: treatyMentions,
        observation_support: treatyObsCount,
        status: (treatyObsCount >= 6
          ? "triggered"
          : treatyObsCount >= 3
          ? "monitoring"
          : "insufficient_data") as "insufficient_data" | "monitoring" | "triggered",
        threshold: "Ratified treaty text across >= 2 frontier blocs",
      },
    ],
    trends: {
      validated_theme_count: validatedTrends.trends.length,
      adequacy:
        verifiedObsCountTotal > 0
          ? "text_abstract_cooccurrence_plus_panel"
          : ("text_abstract_cooccurrence_only" as const),
      status_label:
        verifiedObsCountTotal > 0
          ? `Text co-occurrence validated · ${verifiedObsCountTotal} verified panel points (${empiricalSummaryStatus})`
          : validatedTrends.trends.length > 0
          ? "Text co-occurrence validated (verified time-series baseline insufficient_data)"
          : "insufficient_data",
    },
  };

  // 14b. External Validity Layer (Prospective vs. Retrospective/Imported Foresight Scorecards & Brier Calibration)
  const sortedScorecards = [...foresightScorecards]
    .map((s) => ({
      ...s,
      forecast_origin:
        s.forecast_origin === "prospective" ||
        s.forecast_origin === "retrospective" ||
        s.forecast_origin === "imported"
          ? s.forecast_origin
          : ("imported" as const),
    }))
    .sort((a, b) => b.issued_date.localeCompare(a.issued_date));
  const isProspectiveCard = (s: ForesightScorecard): boolean =>
    s.forecast_origin === "prospective" && !s.is_backfill;
  const resolvedBinary = sortedScorecards.filter(
    (s) => s.status === "resolved_yes" || s.status === "resolved_no"
  );
  const prospectiveTotalCount = sortedScorecards.filter(isProspectiveCard).length;
  const prospectiveResolved = resolvedBinary.filter(isProspectiveCard);
  const backfillResolved = resolvedBinary.filter((s) => !isProspectiveCard(s));
  const openCount = sortedScorecards.filter((s) => s.status === "open").length;
  const ambiguousCount = sortedScorecards.filter((s) => s.status === "ambiguous").length;

  const scoreItem = (s: ForesightScorecard): number => {
    if (typeof s.brier_score === "number" && Number.isFinite(s.brier_score)) {
      return s.brier_score;
    }
    const outcome = s.status === "resolved_yes" ? 1 : 0;
    return (s.forecast_prob - outcome) ** 2;
  };

  const prospectiveBriers = prospectiveResolved.map(scoreItem);
  const backfillBriers = backfillResolved.map(scoreItem);
  const meanBrier =
    prospectiveBriers.length > 0
      ? ROUND4(prospectiveBriers.reduce((a, b) => a + b, 0) / prospectiveBriers.length)
      : null;
  const brierSkillScore =
    meanBrier !== null ? ROUND4(1 - meanBrier / 0.25) : null;
  const backfillBrier =
    backfillBriers.length > 0
      ? ROUND4(backfillBriers.reduce((a, b) => a + b, 0) / backfillBriers.length)
      : null;

  const calibrationBins = [
    { label: "0–19%", min_prob: 0, max_prob: 0.2 },
    { label: "20–39%", min_prob: 0.2, max_prob: 0.4 },
    { label: "40–59%", min_prob: 0.4, max_prob: 0.6 },
    { label: "60–79%", min_prob: 0.6, max_prob: 0.8 },
    { label: "80–100%", min_prob: 0.8, max_prob: 1.01 },
  ].map((bin) => {
    const members = prospectiveResolved.filter(
      (s) => s.forecast_prob >= bin.min_prob && s.forecast_prob < bin.max_prob
    );
    if (members.length === 0) {
      return {
        label: bin.label,
        min_prob: bin.min_prob,
        max_prob: bin.max_prob > 1 ? 1 : bin.max_prob,
        count: 0,
        mean_forecast_prob: null,
        empirical_yes_rate: null,
      };
    }
    const meanProb =
      members.reduce((sum, s) => sum + s.forecast_prob, 0) / members.length;
    const yesRate =
      members.filter((s) => s.status === "resolved_yes").length / members.length;
    return {
      label: bin.label,
      min_prob: bin.min_prob,
      max_prob: bin.max_prob > 1 ? 1 : bin.max_prob,
      count: members.length,
      mean_forecast_prob: ROUND3(meanProb),
      empirical_yes_rate: ROUND3(yesRate),
    };
  });

  const calibrationStatus: "insufficient_data" | "preliminary" | "active" =
    prospectiveResolved.length === 0
      ? "insufficient_data"
      : prospectiveResolved.length < 5
      ? "preliminary"
      : "active";
  const calibrationClaimNote =
    prospectiveResolved.length < 10
      ? "No calibration claim can be made."
      : `Prospective calibration active (n=${prospectiveResolved.length} >= 10).`;

  const externalValidity: ExternalValiditySummary = {
    total_questions: sortedScorecards.length,
    open_count: openCount,
    resolved_count: resolvedBinary.length,
    prospective_total_count: prospectiveTotalCount,
    prospective_resolved_count: prospectiveResolved.length,
    backfill_resolved_count: backfillResolved.length,
    retrospective_imported_resolved_count: backfillResolved.length,
    ambiguous_count: ambiguousCount,
    mean_brier_score: meanBrier,
    brier_skill_score: brierSkillScore,
    backfill_brier_score: backfillBrier,
    retrospective_imported_brier_score: backfillBrier,
    calibration_claim_note: calibrationClaimNote,
    calibration_bins: calibrationBins,
    calibration_status: calibrationStatus,
    note:
      sortedScorecards.length === 0
        ? "No external foresight calibration questions recorded yet (0 prospective resolved). No calibration claim can be made."
        : prospectiveResolved.length === 0
        ? `${openCount} open question(s); prospective resolved n=0${backfillResolved.length > 0 ? ` | retrospective/imported resolved n=${backfillResolved.length} (excluded from live calibration, Brier=${backfillBrier?.toFixed(4)})` : ""}. No calibration claim can be made.`
        : `Prospective resolved n=${prospectiveResolved.length} (Brier=${meanBrier?.toFixed(4)}, skill vs. 0.25 coin flip=${brierSkillScore !== null ? `${brierSkillScore >= 0 ? "+" : ""}${brierSkillScore.toFixed(3)}` : "n/a"})${backfillResolved.length > 0 ? ` | retrospective/imported resolved n=${backfillResolved.length} (Brier=${backfillBrier?.toFixed(4)}, excluded)` : ""}. ${prospectiveResolved.length < 10 ? "No calibration claim can be made." : ""}`.trim(),
    scorecards: sortedScorecards,
  };

  // 15. Observed Bounds (to keep Limitations always synchronized with pooled analytical corpus)
  const horizonAll = computeDistribution(
    analyticalScenarios.map((s) => s.structured_data.ai_capability_progression.horizon_years),
    nEffAll
  );
  const prodAll = computeDistribution(
    analyticalScenarios.map((s) => s.structured_data.economic_transformation.productivity_multiplier),
    nEffAll
  );
  const actorsAll = computeDistribution(
    analyticalScenarios.map((s) => s.structured_data.technological_concentration.frontier_actor_count),
    nEffAll
  );
  const observedBounds = {
    horizon_years: {
      observed_min: horizonAll.min,
      observed_max: horizonAll.max,
      generator_min: 1,
      generator_max: 50,
    },
    productivity_multiplier: {
      observed_min: prodAll.min,
      observed_max: prodAll.max,
      generator_min: 1.1,
      generator_max: 20.0,
    },
    frontier_actor_count: {
      observed_min: actorsAll.min,
      observed_max: actorsAll.max,
    },
    unit_axes: { min: 0, max: 1 },
  };

  // 16. Report Provenance & Reproducibility Manifest
  const canonicalFingerprint = JSON.stringify({
    exp_ids: experiments.map((e) => e.id).sort(),
    sig_hashes: signals.map((s) => s.content_hash).sort(),
    sc_ids: scenarios.map((s) => `${s.id}:${s.random_seed ?? "none"}`).sort(),
  });
  const corpusSha256 = crypto
    .createHash("sha256")
    .update(canonicalFingerprint)
    .digest("hex");

  const sigDates = signals
    .map((s) => (s.publication_date || s.collection_date || "").slice(0, 10))
    .filter(Boolean)
    .sort();
  const scDates = scenarios
    .map((s) => (s.created_at || "").slice(0, 10))
    .filter(Boolean)
    .sort();

  const observedModelsMap = new Map<string, number>();
  const observedTempsMap = new Map<string, Set<number>>();
  for (const s of scenarios) {
    observedModelsMap.set(
      s.model_name,
      (observedModelsMap.get(s.model_name) ?? 0) + 1
    );
    const prov = s.assembled_data?.provenance as Record<string, unknown> | undefined;
    const temp = prov?.llm_temperature;
    if (typeof temp === "number" && Number.isFinite(temp)) {
      const set = observedTempsMap.get(s.model_name) ?? new Set<number>();
      set.add(Math.round(temp * 100) / 100);
      observedTempsMap.set(s.model_name, set);
    }
  }
  const isDeterministicModelName = (name: string) =>
    /deterministic|template|mock|synthesizer/i.test(name);

  const observedModels = [...observedModelsMap.entries()]
    .map(([model, scenarios_count]) => {
      const isLlm = !isDeterministicModelName(model);
      const temps = isLlm
        ? [...(observedTempsMap.get(model) ?? [])].sort((a, b) => a - b)
        : [];
      return {
        model,
        scenarios_count,
        is_llm: isLlm,
        ...(temps.length > 0 ? { temperatures: temps } : {}),
      };
    })
    .sort((a, b) => b.scenarios_count - a.scenarios_count);

  const llmScenariosCount = observedModels
    .filter((m) => m.is_llm)
    .reduce((acc, m) => acc + m.scenarios_count, 0);
  const deterministicScenariosCount = observedModels
    .filter((m) => !m.is_llm)
    .reduce((acc, m) => acc + m.scenarios_count, 0);
  const observedModelsText =
    observedModels.length > 0
      ? observedModels
          .map((m) => {
            if (!m.is_llm) {
              return `${m.model} (${m.scenarios_count}, offline deterministic)`;
            }
            const tempNote =
              m.temperatures && m.temperatures.length > 0
                ? `, T=${m.temperatures.join("/")}`
                : "";
            return `${m.model} (${m.scenarios_count}, LLM${tempNote})`;
          })
          .join(", ")
      : "none";

  const modelConfig = readModelConfigSummary();
  const gitManifest = getGitCommitManifest();
  const gitCommit = gitManifest.git_commit;
  const generatedIso = new Date().toISOString();

  const provenance = {
    git_commit: gitCommit,
    git_tracked: gitManifest.git_tracked,
    git_dirty: gitManifest.git_dirty,
    git_warning: gitManifest.git_warning,
    corpus_sha256: corpusSha256,
    snapshot_id: `${corpusSha256.slice(0, 12)}@${generatedIso.slice(0, 19)}Z`,
    config_model: modelConfig,
    observed_models: observedModels,
    llm_runtime: {
      configured_provider: modelConfig.provider,
      configured_default_model: modelConfig.default_model,
      pipeline_ollama_model: modelConfig.default_model,
      config_source: modelConfig.config_source,
      fallback_synthesizer: "oasios-deterministic-template-v2",
      llm_scenarios_count: llmScenariosCount,
      deterministic_scenarios_count: deterministicScenariosCount,
      observed_summary:
        llmScenariosCount > 0
          ? `${observedModelsText} | Ollama config (${modelConfig.config_source}): ${modelConfig.default_model}`
          : `${observedModelsText} — no external LLM invoked; optional Ollama target (${modelConfig.config_source}): ${modelConfig.default_model}`,
    },
    signal_date_range: {
      min: sigDates[0] ?? "none",
      max: sigDates[sigDates.length - 1] ?? "none",
    },
    scenario_date_range: {
      min: scDates[0] ?? "none",
      max: scDates[scDates.length - 1] ?? "none",
    },
    seeds_recorded: [...new Set(experiments.map((e) => e.random_seed).filter((v) => v != null))].slice(0, 12),
    reproduction_steps: [
      gitManifest.git_tracked && !gitManifest.git_dirty
        ? `Checkout git commit ${gitCommit} and run 'npm run setup' (or 'npm ci').`
        : `Snapshot replay (${gitCommit}): run 'npm run setup' (or 'npm install && npm run build') and 'npm run start:local' inside the exported workspace archive (${gitManifest.git_warning ?? "working tree snapshot"}).`,
      `Verify signal corpus SHA-256 prefix ${corpusSha256.slice(0, 12)} and config/ollama.json (model=${modelConfig.default_model}).`,
      `Replay experiments via POST /api/experiments + POST /api/experiments/:id/run using recorded random_seed values, or export JSON snapshot from GET /api/report-data.`,
    ],
    ...(() => {
      const manifestMap = new Map<
        string,
        {
          preset_id: string;
          preset_version: string | null;
          preset_class: "coherent_extreme" | "boundary_corner" | null;
          preset_content_hash: string | null;
          count: number;
        }
      >();
      for (const s of scenarios) {
        if (s.generation_method !== "controlled") continue;
        const meta = (s.assembled_data?.provenance as Record<string, unknown> | undefined)
          ?.controlled as ControlledGenerationMetadata | undefined;
        if (!meta?.preset_id) continue;
        const key = `${meta.preset_id}::${meta.preset_version ?? ""}::${meta.preset_content_hash ?? ""}`;
        const existing = manifestMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          manifestMap.set(key, {
            preset_id: meta.preset_id,
            preset_version: meta.preset_version ?? null,
            preset_class: meta.preset_class ?? null,
            preset_content_hash: meta.preset_content_hash ?? null,
            count: 1,
          });
        }
      }
      return manifestMap.size > 0
        ? { controlled_preset_manifest: [...manifestMap.values()] }
        : {};
    })(),
    attribution: {
      author: "OASIOS team",
      license: "MIT License",
    },
  };

  const buildMethodSummary = (group: ScenarioRecord[], effN: number, scopeTag: string) => {
    const count = group.length;
    if (count === 0) {
      return {
        count: 0,
        n_eff: 0,
        diversity_ratio: 0,
        low_sample_warning: true,
        validated_count: 0,
        rejected_count: 0,
        distinct_regimes: 0,
        within_group_dispersion: 0,
        avg_horizon: 0,
        avg_decisiveness: 0,
        avg_alignment_maturity: 0,
        avg_deception_risk: 0,
        avg_productivity: 0,
        ci95: {
          decisiveness: 0,
          alignment_maturity: 0,
          deception_risk: 0,
          human_agency: 0,
          horizon: 0,
          productivity: 0,
        },
        ci95_bounds: {
          decisiveness: { lower: 0, upper: 0 },
          alignment_maturity: { lower: 0, upper: 0 },
          deception_risk: { lower: 0, upper: 0 },
          human_agency: { lower: 0, upper: 0 },
          horizon: { lower: 0, upper: 0 },
          productivity: { lower: 0, upper: 0 },
        },
      };
    }
    const regimes = new Set(
      group.map((s) => s.assembled_data.scenario.regime_tags.join("|"))
    );
    const dDec = computeDistribution(
      group.map((s) => s.structured_data.asi_emergence.strategic_decisiveness),
      effN,
      `${scopeTag}:decisiveness`
    );
    const dAlign = computeDistribution(
      group.map((s) => s.structured_data.alignment_and_control.alignment_maturity),
      effN,
      `${scopeTag}:alignment`
    );
    const dDecep = computeDistribution(
      group.map((s) => s.structured_data.alignment_and_control.deception_risk),
      effN,
      `${scopeTag}:deception`
    );
    const dAgency = computeDistribution(
      group.map((s) => s.structured_data.human_ai_relationship.human_agency_preservation),
      effN,
      `${scopeTag}:agency`
    );
    const dHor = computeDistribution(
      group.map((s) => s.structured_data.ai_capability_progression.horizon_years),
      effN,
      `${scopeTag}:horizon`
    );
    const dProd = computeDistribution(
      group.map((s) => s.structured_data.economic_transformation.productivity_multiplier),
      effN,
      `${scopeTag}:productivity`
    );

    const validatedInGroup = group.filter((s) => s.status === "validated").length;
    const isPilot = count < 10 || effN < 5;
    return {
      count,
      n_eff: ROUND1(effN),
      diversity_ratio: ROUND3(effN / count),
      low_sample_warning: isPilot,
      is_pilot: isPilot,
      comparative_eligible: !isPilot,
      validated_count: validatedInGroup,
      rejected_count: count - validatedInGroup,
      distinct_regimes: regimes.size,
      within_group_dispersion: computeNormalizedDispersion(group),
      avg_horizon: dHor.mean,
      avg_decisiveness: dDec.mean,
      avg_alignment_maturity: dAlign.mean,
      avg_deception_risk: dDecep.mean,
      avg_productivity: dProd.mean,
      ci95: {
        decisiveness: dDec.ci95_halfwidth,
        alignment_maturity: dAlign.ci95_halfwidth,
        deception_risk: dDecep.ci95_halfwidth,
        human_agency: dAgency.ci95_halfwidth,
        horizon: dHor.ci95_halfwidth,
        productivity: dProd.ci95_halfwidth,
      },
      ci95_bounds: {
        decisiveness: { lower: dDec.ci95_lower, upper: dDec.ci95_upper },
        alignment_maturity: { lower: dAlign.ci95_lower, upper: dAlign.ci95_upper },
        deception_risk: { lower: dDecep.ci95_lower, upper: dDecep.ci95_upper },
        human_agency: { lower: dAgency.ci95_lower, upper: dAgency.ci95_upper },
        horizon: { lower: dHor.ci95_lower, upper: dHor.ci95_upper },
        productivity: { lower: dProd.ci95_lower, upper: dProd.ci95_upper },
      },
    };
  };

  // 17. Separate Central Tendency vs. Optimizer & Interaction Stress-Test Frontier
  const buildTierSummary = (
    label: string,
    methods: GenerationMethod[],
    group: ScenarioRecord[]
  ): CohortTierSummary => {
    const count = group.length;
    if (count === 0) {
      return {
        label,
        methods,
        count: 0,
        n_eff: 0,
        diversity_ratio: 0,
        avg_horizon: 0,
        avg_alignment_maturity: 0,
        avg_deception_risk: 0,
        avg_decisiveness: 0,
        avg_autonomy: 0,
        avg_productivity: 0,
      };
    }
    const effN = computeEffectiveSampleSize(group, analyticalScenarios);
    const isPilot = count < 10 || effN < 5;
    const meanOf = (fn: (s: ScenarioRecord) => number) =>
      ROUND3(group.reduce((acc, s) => acc + fn(s), 0) / count);
    return {
      label: isPilot ? `${label} [PILOT]` : label,
      methods,
      count,
      n_eff: ROUND1(effN),
      diversity_ratio: ROUND3(effN / count),
      avg_horizon: ROUND2(meanOf((s) => s.structured_data.ai_capability_progression.horizon_years)),
      avg_alignment_maturity: meanOf((s) => s.structured_data.alignment_and_control.alignment_maturity),
      avg_deception_risk: meanOf((s) => s.structured_data.alignment_and_control.deception_risk),
      avg_decisiveness: meanOf((s) => s.structured_data.asi_emergence.strategic_decisiveness),
      avg_autonomy: meanOf((s) => s.structured_data.ai_architecture.agentic_autonomy),
      avg_productivity: ROUND2(meanOf((s) => s.structured_data.economic_transformation.productivity_multiplier)),
      is_pilot: isPilot,
      comparative_eligible: !isPilot,
    };
  };

  const buildControlledTierSummary = (group: ScenarioRecord[]): CohortTierSummary => {
    const count = group.length;
    if (count === 0) {
      return {
        label: "Controlled Reference (Non-Empirical, Excluded)",
        methods: ["controlled"],
        count: 0,
        n_eff: 0,
        diversity_ratio: 0,
        avg_horizon: 0,
        avg_alignment_maturity: 0,
        avg_deception_risk: 0,
        avg_decisiveness: 0,
        avg_autonomy: 0,
        avg_productivity: 0,
        is_pilot: true,
        comparative_eligible: false,
        empirical_coverage_ratio: 0,
        empirical_coverage_label: "researcher-controlled / non-empirical",
      };
    }
    const meanOf = (fn: (s: ScenarioRecord) => number) =>
      ROUND3(group.reduce((acc, s) => acc + fn(s), 0) / count);
    return {
      label: "Controlled Reference (Non-Empirical, Excluded)",
      methods: ["controlled"],
      count,
      n_eff: ROUND1(nEffControlled),
      diversity_ratio: ROUND3(nEffControlled / count),
      avg_horizon: ROUND2(meanOf((s) => s.structured_data.ai_capability_progression.horizon_years)),
      avg_alignment_maturity: meanOf((s) => s.structured_data.alignment_and_control.alignment_maturity),
      avg_deception_risk: meanOf((s) => s.structured_data.alignment_and_control.deception_risk),
      avg_decisiveness: meanOf((s) => s.structured_data.asi_emergence.strategic_decisiveness),
      avg_autonomy: meanOf((s) => s.structured_data.ai_architecture.agentic_autonomy),
      avg_productivity: ROUND2(meanOf((s) => s.structured_data.economic_transformation.productivity_multiplier)),
      is_pilot: true,
      comparative_eligible: false,
      empirical_coverage_ratio: 0,
      empirical_coverage_label: "researcher-controlled / non-empirical",
    };
  };

  const controlledPresets: Record<string, number> = {};
  const controlledModes: Record<string, number> = {};
  const controlledRoles: Record<string, number> = {};
  let controlledLockedCount = 0;
  for (const s of controlledGroup) {
    const meta = (s.assembled_data?.provenance as Record<string, unknown> | undefined)
      ?.controlled as ControlledGenerationMetadata | undefined;
    const mode = meta?.configuration_mode ?? "manual";
    const role = meta?.experimental_role ?? "controlled_comparison";
    controlledModes[mode] = (controlledModes[mode] ?? 0) + 1;
    controlledRoles[role] = (controlledRoles[role] ?? 0) + 1;
    if (meta?.preset_id) {
      controlledPresets[meta.preset_id] = (controlledPresets[meta.preset_id] ?? 0) + 1;
    }
    if (meta?.parameters_locked) controlledLockedCount += 1;
  }

  const controlledReference = {
    count: controlledGroup.length,
    n_eff: ROUND1(nEffControlled),
    empirical_coverage_ratio: 0,
    empirical_coverage_label: "researcher-controlled / non-empirical",
    excluded_from_pooled_stats: true,
    note:
      controlledGroup.length === 0
        ? "No researcher-controlled scenarios recorded. Controlled runs are excluded from pooled statistics, n_eff, Figure 4A correlation matrices, and empirical diagnostic gates."
        : `${controlledGroup.length} researcher-controlled scenario(s) excluded from pooled means, n_eff, Figure 4A correlations, Speculative vs Evidence comparisons, and empirical diagnostic gates (empirical coverage: 0%, researcher-controlled / non-empirical).`,
    summary: buildMethodSummary(controlledGroup, nEffControlled, "controlled_reference"),
    presets: controlledPresets,
    modes: controlledModes,
    experimental_roles: controlledRoles,
    locked_count: controlledLockedCount,
  };

  const centralTendencyGroup = [...specGroup, ...evGroup];
  const frontierStressGroup = [...genGroup, ...multiAsiGroup];

  const cohortTiers: CentralVsFrontierSummary = {
    central_tendency: buildTierSummary(
      "Central Tendency Envelope (Speculative + Evidence)",
      ["speculative", "evidence_based"],
      centralTendencyGroup
    ),
    stress_test_frontier: buildTierSummary(
      "Stress-Test Frontier (Genetic + Multi-ASI)",
      ["genetic", "multi_asi"],
      frontierStressGroup
    ),
    genetic_frontier: buildTierSummary(
      "Genetic Optimizer Frontier",
      ["genetic"],
      genGroup
    ),
    multi_asi_frontier: buildTierSummary(
      "Multi-ASI Interaction Frontier",
      ["multi_asi"],
      multiAsiGroup
    ),
    controlled_reference: buildControlledTierSummary(controlledGroup),
    selection_disclosure:
      "Genetic runs optimize fitness objectives and Multi-ASI runs couple interacting superintelligences; keep these stress-test frontier regimes visually separate from Central Tendency envelopes. Researcher-controlled scenarios are strictly excluded from pooled means, n_eff, correlations, and empirical diagnostic gates (empirical coverage = 0%).",
  };

  const diagnosticGate = evaluateDiagnosticGate({
    scope: "report",
    scenarios,
    signals,
    parameterSetSignals,
    scenarioSignals,
    validationResults,
    persistedForAudit: true,
  });

  return {
    generated_at: generatedIso,
    provenance,
    diagnostic_gate: diagnosticGate,
    totals: {
      experiments: experiments.length,
      scenarios: analyticalScenarios.length,
      controlled_scenarios: controlledGroup.length,
      n_eff_total: nEffAll,
      validated_scenarios: wellFormedCount,
      well_formed_scenarios: wellFormedCount,
      raw_first_pass_scenarios: rawFirstPassCount,
      repaired_to_pass_scenarios: repairedToPassCount,
      rejected_scenarios: rejectedCount,
      metadata_repairs_applied: metadataRepairsTotal,
      substantive_repairs_applied: substantiveRepairsTotal,
      rejected_colliding_repairs: rejectedCollidingRepairsTotal,
      signals: signals.length,
      unique_events: eventClustering.summary.unique_event_count,
      provenance_links: effectiveScenarioSignals.length,
      validated_trends: validatedTrends.trends.length,
      calibration_runs: calibrationReports.length,
      non_mock_calibration_runs: nonMockCalRuns.length,
    },
    signal_analysis: {
      summary: signalSummary,
      event_clustering: eventClustering.summary,
      classifications: signalClassifications,
      scatter_points: signalScatter,
      source_breakdown: sourceBreakdown,
      source_governance: sourceGovernance,
      classifier_benchmark: classifierBenchmark,
      timeline: signalTimeline,
      trends: validatedTrends.trends,
      trend_validation: trendValidationWithOverlap,
    },
    scenario_analysis: {
      method_summary: {
        speculative: buildMethodSummary(specGroup, nEffSpec, "speculative"),
        evidence_based: buildMethodSummary(evGroup, nEffEv, "evidence_based"),
        genetic: buildMethodSummary(genGroup, nEffGen, "genetic"),
        multi_asi: buildMethodSummary(multiAsiGroup, nEffMultiAsi, "multi_asi"),
      },
      cohort_tiers: cohortTiers,
      controlled_reference: controlledReference,
      parameter_profiles: parameterProfiles,
      correlation_matrix: pooledCorr,
      correlation_matrices: correlationMatrices,
      phase_space_points: phaseSpacePoints,
      emergence_modes: emergenceModes,
      takeoff_speeds: takeoffSpeeds,
      regime_tags: regimeTags,
      provenance_impact: provenanceImpact,
      provenance_concentration: provenanceConcentration,
      validation_stages: validationStages,
      validation_disclosure: validationDisclosure,
      calibration_series: calibrationSeries,
      calibration_summary: calibrationSummary,
      optimizer_specs: optimizerSpecs,
      observed_bounds: observedBounds,
    },
    empirical_layer: empiricalLayer,
    quantitative_observations: quantitativeObservations,
    external_validity: externalValidity,
    research_question_balance: computeResearchQuestionBalance(signals, analyticalScenarios),
  };
}
