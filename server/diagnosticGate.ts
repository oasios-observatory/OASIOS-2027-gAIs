import fs from "node:fs";
import path from "node:path";
import { getSourceGovernance, UNVERIFIED_SOURCE_REVIEW_STATUSES } from "./feedConnectors.ts";
import type {
  BoilerplateBreakdown,
  BoilerplateMethodBreakdown,
  BoilerplatePairBreakdown,
  DiagnosticGateAssessment,
  DiagnosticGateReason,
  DiagnosticGateVerdictHistoryEntry,
  GenerationMethod,
  ParameterSetSignalLink,
  PublicationState,
  ScenarioRecord,
  ScenarioSignalLink,
  SemanticWarningDetail,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import {
  computeSectionSimilarity,
  computeWildcardSimilarity,
  extractNarrativeSections,
  loadValidationSettings,
} from "./validationEngine.ts";
import {
  extractFullSpaceProfile as extractFullSpaceProfileShared,
  gowerMixedDistance,
  type FullSpaceParameterProfile,
} from "../src/utils/gowerDistance.ts";

export const GATE_RULE_VERSION = "gate-rules-v2";
export const ENTITY_WARNING_CODE = "INVENTED_ENTITY_NAME";

export interface DiagnosticGateConfig {
  evidence_min_n_eff: number;
  top1_provenance_capture_max_pct: number;
  max_semantic_warnings_validated: number;
  semantic_warnings_block_threshold: number;
  semantic_warnings_per_scenario_advisory_threshold: number;
  semantic_warnings_per_scenario_block_threshold: number;
  max_boilerplate_rate_pct: number;
  max_unverified_source_share_pct: number;
  max_single_source_share_pct: number;
  advisory_min_n_eff: number;
  max_resample_attempts: number;
  min_resample_batch_count: number;
}

const DEFAULT_GATE_CONFIG: DiagnosticGateConfig = {
  evidence_min_n_eff: 3.0,
  top1_provenance_capture_max_pct: 35,
  max_semantic_warnings_validated: 0,
  semantic_warnings_block_threshold: 12,
  semantic_warnings_per_scenario_advisory_threshold: 0,
  semantic_warnings_per_scenario_block_threshold: 0.1,
  max_boilerplate_rate_pct: 10,
  max_unverified_source_share_pct: 25,
  max_single_source_share_pct: 30,
  advisory_min_n_eff: 10.0,
  max_resample_attempts: 2,
  min_resample_batch_count: 5,
};

const ROUND1 = (n: number) => Math.round(n * 10) / 10;
const ROUND3 = (n: number) => Math.round(n * 1000) / 1000;
const DETERMINISTIC_TEMPLATE_MODEL = "oasios-deterministic-template-v2";

export function appendGateVerdictHistory(
  previous: DiagnosticGateAssessment | null | undefined,
  next: DiagnosticGateAssessment,
  replacedAt: string = new Date().toISOString(),
): DiagnosticGateAssessment {
  if (!previous) {
    return {
      ...next,
      rule_version: next.rule_version ?? GATE_RULE_VERSION,
    };
  }
  const priorHistory: DiagnosticGateVerdictHistoryEntry[] = Array.isArray(previous.verdict_history)
    ? [...previous.verdict_history]
    : [];
  const nextRuleVersion = next.rule_version ?? GATE_RULE_VERSION;
  const entry: DiagnosticGateVerdictHistoryEntry = {
    publication_state: previous.publication_state,
    evaluated_at: previous.evaluated_at,
    rule_version: previous.rule_version ?? previous.similarity_algorithm_version ?? "legacy",
    ...(previous.similarity_algorithm_version
      ? { similarity_algorithm_version: previous.similarity_algorithm_version }
      : {}),
    replaced_at: replacedAt,
    replaced_by_rule_version: nextRuleVersion,
    semantic_warnings_on_validated: previous.metrics.semantic_warnings_on_validated,
    ...(previous.metrics.entity_warnings_on_validated != null
      ? { entity_warnings_on_validated: previous.metrics.entity_warnings_on_validated }
      : {}),
    ...(previous.metrics.semantic_warnings_per_scenario != null
      ? { semantic_warnings_per_scenario: previous.metrics.semantic_warnings_per_scenario }
      : {}),
    blocking_codes: previous.blocking_reasons.map((r) => r.code),
    flag_codes: previous.flag_reasons.map((r) => r.code),
  };
  return {
    ...next,
    rule_version: nextRuleVersion,
    verdict_history: [...priorHistory, entry],
  };
}

export function resolveDiagnosticGateConfig(): DiagnosticGateConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), "config", "settings.json");
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as {
      diagnostic_gates?: Partial<DiagnosticGateConfig>;
    };
    const g = raw.diagnostic_gates ?? {};
    const num = (v: unknown, fallback: number, min = 0) =>
      typeof v === "number" && Number.isFinite(v) && v >= min ? v : fallback;
    return {
      evidence_min_n_eff: num(g.evidence_min_n_eff, DEFAULT_GATE_CONFIG.evidence_min_n_eff, 1),
      top1_provenance_capture_max_pct: num(
        g.top1_provenance_capture_max_pct,
        DEFAULT_GATE_CONFIG.top1_provenance_capture_max_pct,
        1,
      ),
      max_semantic_warnings_validated: Math.trunc(
        num(g.max_semantic_warnings_validated, DEFAULT_GATE_CONFIG.max_semantic_warnings_validated, 0),
      ),
      semantic_warnings_block_threshold: Math.trunc(
        num(
          g.semantic_warnings_block_threshold,
          DEFAULT_GATE_CONFIG.semantic_warnings_block_threshold,
          0,
        ),
      ),
      semantic_warnings_per_scenario_advisory_threshold: num(
        g.semantic_warnings_per_scenario_advisory_threshold,
        DEFAULT_GATE_CONFIG.semantic_warnings_per_scenario_advisory_threshold,
        0,
      ),
      semantic_warnings_per_scenario_block_threshold: num(
        g.semantic_warnings_per_scenario_block_threshold,
        DEFAULT_GATE_CONFIG.semantic_warnings_per_scenario_block_threshold,
        0,
      ),
      max_boilerplate_rate_pct: num(
        g.max_boilerplate_rate_pct,
        DEFAULT_GATE_CONFIG.max_boilerplate_rate_pct,
        0,
      ),
      max_unverified_source_share_pct: num(
        g.max_unverified_source_share_pct,
        DEFAULT_GATE_CONFIG.max_unverified_source_share_pct,
        1,
      ),
      max_single_source_share_pct: num(
        g.max_single_source_share_pct,
        DEFAULT_GATE_CONFIG.max_single_source_share_pct,
        1,
      ),
      advisory_min_n_eff: num(g.advisory_min_n_eff, DEFAULT_GATE_CONFIG.advisory_min_n_eff, 1),
      max_resample_attempts: Math.trunc(
        num(g.max_resample_attempts, DEFAULT_GATE_CONFIG.max_resample_attempts, 1),
      ),
      min_resample_batch_count: Math.trunc(
        num(g.min_resample_batch_count, DEFAULT_GATE_CONFIG.min_resample_batch_count, 3),
      ),
    };
  } catch {
    return { ...DEFAULT_GATE_CONFIG };
  }
}

export function scenarioCoreVector(s: ScenarioRecord): number[] {
  return [
    s.structured_data.asi_emergence.strategic_decisiveness,
    s.structured_data.ai_capability_progression.recursive_self_improvement_rate,
    s.structured_data.ai_architecture.agentic_autonomy,
    s.structured_data.alignment_and_control.alignment_maturity,
    s.structured_data.alignment_and_control.deception_risk,
    s.structured_data.geopolitical_competition.race_intensity,
    s.structured_data.governance_regime.enforcement_capacity,
    s.structured_data.human_ai_relationship.human_agency_preservation,
  ];
}

export { gowerMixedDistance, type FullSpaceParameterProfile };

/**
 * Extracts all 30 dimensions of ParameterConfig:
 * - 16 continuous numeric dimensions normalized to [0, 1]
 * - 14 categorical enum dimensions for exact indicator distance
 */
export function extractFullSpaceProfile(s: ScenarioRecord): FullSpaceParameterProfile {
  return extractFullSpaceProfileShared(s);
}

const DEFAULT_GOWER_BANDWIDTH = 0.045;
const MIN_GOWER_BANDWIDTH = 0.015;
const MAX_GOWER_BANDWIDTH = 0.08;

export function calibrateGowerBandwidth(referenceScenarios: ScenarioRecord[]): {
  sigma: number;
  median_distance: number;
  reference_size: number;
} {
  const n = referenceScenarios.length;
  if (n < 3) {
    return {
      sigma: DEFAULT_GOWER_BANDWIDTH,
      median_distance: 0,
      reference_size: n,
    };
  }
  const profiles = referenceScenarios.map(extractFullSpaceProfile);
  const pairwise: number[] = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      pairwise.push(gowerMixedDistance(profiles[i], profiles[j]));
    }
  }
  if (pairwise.length === 0) {
    return {
      sigma: DEFAULT_GOWER_BANDWIDTH,
      median_distance: 0,
      reference_size: n,
    };
  }
  pairwise.sort((a, b) => a - b);
  const mid = Math.floor(pairwise.length / 2);
  const medianDist = pairwise.length % 2 === 0 ? (pairwise[mid - 1] + pairwise[mid]) / 2 : pairwise[mid];
  const calibrated = Math.max(MIN_GOWER_BANDWIDTH, Math.min(MAX_GOWER_BANDWIDTH, medianDist * 0.16));
  return {
    sigma: Math.round(calibrated * 10000) / 10000,
    median_distance: Math.round(medianDist * 10000) / 10000,
    reference_size: n,
  };
}

export function computeEffectiveSampleSizeDetails(
  group: ScenarioRecord[],
  referenceGroup?: ScenarioRecord[],
): {
  n_eff: number;
  sigma: number;
  median_reference_distance: number;
  dimensions: number;
} {
  const n = group.length;
  if (n <= 1) {
    return {
      n_eff: n,
      sigma: DEFAULT_GOWER_BANDWIDTH,
      median_reference_distance: 0,
      dimensions: 30,
    };
  }
  const ref = referenceGroup && referenceGroup.length >= Math.max(4, group.length) ? referenceGroup : group;
  const cal = calibrateGowerBandwidth(ref);
  const profiles = group.map(extractFullSpaceProfile);
  const twoSigmaSq = 2 * cal.sigma * cal.sigma;
  let totalKernelSum = n;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const dist = gowerMixedDistance(profiles[i], profiles[j]);
      const sim = Math.exp(-(dist * dist) / twoSigmaSq);
      totalKernelSum += 2 * sim;
    }
  }
  const nEff = (n * n) / Math.max(n, totalKernelSum);
  return {
    n_eff: ROUND1(Math.max(1, Math.min(n, nEff))),
    sigma: cal.sigma,
    median_reference_distance: cal.median_distance,
    dimensions: 30,
  };
}

/**
 * Similarity-adjusted effective sample size (Hill / Leinster-Cobbold effective number)
 * across the full 30D parameter space (16 normalized numeric + 14 categorical enums via Gower mixed distance)
 * using an empirically calibrated Gaussian kernel bandwidth.
 */
export function computeEffectiveSampleSize(
  group: ScenarioRecord[],
  referenceGroup?: ScenarioRecord[],
): number {
  return computeEffectiveSampleSizeDetails(group, referenceGroup).n_eff;
}

export type GateScenarioInput = ScenarioRecord & {
  linked_signals?: Array<{
    signal_id: string;
    title?: string;
    relationship_description?: string;
    influence_weight?: number;
  }>;
};

export function evaluateDiagnosticGate(input: {
  scope: "batch" | "report";
  scenarios: GateScenarioInput[];
  signals?: SignalRecord[];
  parameterSetSignals?: ParameterSetSignalLink[];
  scenarioSignals?: ScenarioSignalLink[];
  validationResults?: ValidationRecord[];
  thresholdsOverride?: Partial<DiagnosticGateConfig>;
  persistedForAudit?: boolean;
  resampleProvenance?: DiagnosticGateAssessment["resample_provenance"];
}): DiagnosticGateAssessment {
  const baseCfg = resolveDiagnosticGateConfig();
  const cfg: DiagnosticGateConfig = {
    ...baseCfg,
    ...(input.thresholdsOverride ?? {}),
  };
  const valSettings = loadValidationSettings();
  const batchDuplicateThreshold = valSettings.semantic.batch_duplicate_threshold;

  const rawScenarios = input.scenarios ?? [];
  const controlledScenarios = rawScenarios.filter((s) => s.generation_method === "controlled");
  const scenarios = rawScenarios.filter((s) => s.generation_method !== "controlled");
  const isPureControlledBatch =
    rawScenarios.length > 0 && controlledScenarios.length === rawScenarios.length;
  const totalScenarios = scenarios.length;
  const validatedSet = new Set(scenarios.filter((s) => s.status === "validated").map((s) => s.id));
  const validatedScenarios = validatedSet.size;
  const rejectedScenarios = scenarios.filter((s) => s.status === "rejected").length;
  const evScenarios = scenarios.filter((s) => s.generation_method === "evidence_based");
  const evidenceScenarios = evScenarios.length;

  const batchNEff = computeEffectiveSampleSize(scenarios);
  const evidenceNEff = evidenceScenarios > 0 ? computeEffectiveSampleSize(evScenarios, scenarios) : null;

  // Provenance capture across target scenarios
  const scenarioIdSet = new Set(scenarios.map((s) => s.id));
  const evIdSet = new Set(evScenarios.map((s) => s.id));
  const signalMap = new Map((input.signals ?? []).map((s) => [s.id, s]));
  const paramSignalsByPs = new Map<string, string[]>();
  for (const psl of input.parameterSetSignals ?? []) {
    const arr = paramSignalsByPs.get(psl.parameter_set_id) ?? [];
    arr.push(psl.signal_id);
    paramSignalsByPs.set(psl.parameter_set_id, arr);
  }
  const scSignalsByScenario = new Map<string, string[]>();
  for (const link of input.scenarioSignals ?? []) {
    if (!scenarioIdSet.has(link.scenario_id)) continue;
    const arr = scSignalsByScenario.get(link.scenario_id) ?? [];
    arr.push(link.signal_id);
    scSignalsByScenario.set(link.scenario_id, arr);
  }

  const signalScenarioHits = new Map<string, Set<string>>();
  const signalTitleLookup = new Map<string, string>();
  const targetProvenanceScenarios = evScenarios.length > 0 ? evScenarios : scenarios;
  let scenariosWithProvenance = 0;
  for (const sc of targetProvenanceScenarios) {
    const embedded = sc.linked_signals ?? [];
    let ids: string[];
    if (embedded.length > 0) {
      ids = embedded.map((l) => {
        if (l.title) signalTitleLookup.set(l.signal_id, l.title);
        return l.signal_id;
      });
    } else {
      const fromSc = scSignalsByScenario.get(sc.id) ?? [];
      ids = fromSc.length > 0 ? fromSc : (paramSignalsByPs.get(sc.parameter_set_id) ?? []);
    }
    const uniqIds = new Set(ids);
    if (uniqIds.size > 0) {
      scenariosWithProvenance += 1;
    }
    for (const sigId of uniqIds) {
      const set = signalScenarioHits.get(sigId) ?? new Set<string>();
      set.add(sc.id);
      signalScenarioHits.set(sigId, set);
    }
  }

  let top1SignalId: string | null = null;
  let top1Count = 0;
  for (const [sigId, scIds] of signalScenarioHits.entries()) {
    if (scIds.size > top1Count) {
      top1Count = scIds.size;
      top1SignalId = sigId;
    }
  }
  const top1Title = top1SignalId
    ? (signalMap.get(top1SignalId)?.title ?? signalTitleLookup.get(top1SignalId) ?? top1SignalId)
    : null;
  const cohortSizeForProvenance = evIdSet.size > 0 ? evIdSet.size : totalScenarios;
  const captureDenom = scenariosWithProvenance > 0 ? scenariosWithProvenance : cohortSizeForProvenance;
  const top1CapturePct =
    captureDenom > 0 && top1Count > 0 ? ROUND1((Math.min(top1Count, captureDenom) / captureDenom) * 100) : 0;

  // Semantic warnings on validated scenarios (inspect final validation iteration per stage)
  const validationResults = (input.validationResults ?? []).filter((vr) =>
    scenarioIdSet.has(vr.scenario_id),
  );
  const latestValidationByScenarioStage = new Map<string, ValidationRecord>();
  for (const vr of validationResults) {
    const key = `${vr.scenario_id}::${vr.validation_stage}`;
    const prev = latestValidationByScenarioStage.get(key);
    if (!prev || vr.correction_iteration >= prev.correction_iteration) {
      latestValidationByScenarioStage.set(key, vr);
    }
  }

  let semanticWarningsOnValidated = 0;
  let entityWarningsOnValidated = 0;
  let nonSemanticWarningsOnValidated = 0;
  const boilerplateScenarioIds = new Set<string>();
  const validationFlaggedScenarioIds = new Set<string>();
  const proseCollisionScenarioIds = new Set<string>();
  const wildcardCollisionScenarioIds = new Set<string>();
  const unrelatedBoilerplateScenarioIds = new Set<string>();
  const templatePaddedScenarioIds = new Set<string>();

  const hasTemplatePaddingRecord = (meta: unknown): boolean => {
    if (!meta || typeof meta !== "object") return false;
    const sources = (meta as Record<string, unknown>).repair_sources;
    if (!sources || typeof sources !== "object") return false;
    return Object.values(sources as Record<string, unknown>).some((v) => v === "template_padding");
  };

  for (const sc of scenarios) {
    if (hasTemplatePaddingRecord(sc.assembled_data?.validation)) {
      templatePaddedScenarioIds.add(sc.id);
    }
  }

  const scenarioTitleById = new Map(scenarios.map((sc) => [sc.id, sc.title]));
  const semanticWarningDetails: SemanticWarningDetail[] = [];

  for (const vr of latestValidationByScenarioStage.values()) {
    if (vr.validation_stage === "semantic" && validatedSet.has(vr.scenario_id)) {
      for (const w of vr.warnings) {
        if (w.code === ENTITY_WARNING_CODE) {
          entityWarningsOnValidated += 1;
        } else {
          semanticWarningsOnValidated += 1;
        }
        semanticWarningDetails.push({
          scenario_id: vr.scenario_id,
          scenario_title: scenarioTitleById.get(vr.scenario_id) ?? vr.scenario_id,
          code: w.code,
          field_path: w.path ?? "",
          message: w.message,
          severity: w.severity,
          correction_iteration: vr.correction_iteration,
        });
      }
    } else if (validatedSet.has(vr.scenario_id)) {
      nonSemanticWarningsOnValidated += vr.warnings.length;
    }
    if (hasTemplatePaddingRecord(vr.execution_metadata)) {
      templatePaddedScenarioIds.add(vr.scenario_id);
    }
    const issues = [...vr.errors, ...vr.warnings];
    const hasProseFlag = issues.some((issue) => issue.code === "BATCH_BOILERPLATE_DUPLICATE");
    const hasWildcardFlag = issues.some((issue) => issue.code === "BATCH_DUPLICATE_WILDCARDS");
    if (hasProseFlag || hasWildcardFlag) {
      boilerplateScenarioIds.add(vr.scenario_id);
      validationFlaggedScenarioIds.add(vr.scenario_id);
      if (hasProseFlag) proseCollisionScenarioIds.add(vr.scenario_id);
      if (hasWildcardFlag) wildcardCollisionScenarioIds.add(vr.scenario_id);
    }
  }

  const pairBreakdown: BoilerplatePairBreakdown = {
    total_colliding_pairs: 0,
    parent_child_pairs: 0,
    sibling_pairs: 0,
    unrelated_pairs: 0,
    same_experiment_pairs: 0,
    cross_experiment_pairs: 0,
    prose_only_pairs: 0,
    wildcard_only_pairs: 0,
    both_prose_and_wildcard_pairs: 0,
    template_overlap_pairs: 0,
  };

  const lineage = new Set<string>();
  const templateOverlapScenarioIds = new Set<string>();
  const pairs: import("./types.ts").CollisionPair[] = [];
  let duplicates = 0;
  // Pairwise cross-scenario boilerplate scan directly over scenario payloads:
  // - Intra-experiment (or batch scope): any single section or wildcard collision > batchDuplicateThreshold flags boilerplate.
  // - Cross-experiment (report scope): flag when >= 3 sections (or >= 2 sections + wildcards) collide, catching copied scenarios across experiments.
  // - Cross-experiment pairs where BOTH scenarios come from the deterministic offline template with distinct 30D parameters and non-duplicate prose (< 0.98) are tracked separately as informational template_overlap instead of inflating the blocking unrelated_boilerplate rate.
  if (totalScenarios >= 2) {
    const sectionMaps = scenarios.map(
      (sc) =>
        new Map(
          extractNarrativeSections(
            (sc.assembled_data?.scenario ?? {}) as unknown as Record<string, unknown>,
          ),
        ),
    );
    const parentSets = scenarios.map(
      (sc) => new Set(Array.isArray(sc.parent_scenario_ids) ? sc.parent_scenario_ids : []),
    );
    const profiles = scenarios.map(extractFullSpaceProfile);
    for (let i = 0; i < totalScenarios; i += 1) {
      for (let j = i + 1; j < totalScenarios; j += 1) {
        const sameExperiment =
          input.scope === "batch" || scenarios[i].experiment_id === scenarios[j].experiment_id;
        const matched: { path: string; similarity: number }[] = [];
        let identical = sectionMaps[i].size === sectionMaps[j].size && sectionMaps[i].size > 0;
        let near = identical && sectionMaps[i].size >= 4;
        for (const [secPath, txtA] of sectionMaps[i].entries()) {
          const txtB = sectionMaps[j].get(secPath);
          const similarity = txtB ? computeSectionSimilarity(txtA, txtB) : 0;
          identical &&= !!txtB && txtA.trim().toLowerCase() === txtB.trim().toLowerCase();
          near &&= similarity >= 0.98;
          if (similarity > batchDuplicateThreshold) matched.push({ path: secPath, similarity });
        }
        const wSim = computeWildcardSimilarity(
          scenarios[i].assembled_data?.scenario?.wildcards,
          scenarios[j].assembled_data?.scenario?.wildcards,
        );
        const collidedSections = matched.length;
        const wildcardCollided = wSim > batchDuplicateThreshold;
        const proseCollided = sameExperiment
          ? collidedSections >= 1
          : collidedSections >= 3 || (collidedSections >= 2 && wildcardCollided);
        const isPairBoilerplate = sameExperiment
          ? collidedSections >= 1 || wildcardCollided
          : collidedSections >= 3 || (collidedSections >= 2 && wildcardCollided);
        if (isPairBoilerplate || identical || near) {
          const idA = scenarios[i].id;
          const idB = scenarios[j].id;
          const isParentChild = parentSets[i].has(idB) || parentSets[j].has(idA);
          const isSibling = !isParentChild && [...parentSets[i]].some((pid) => parentSets[j].has(pid));
          const bothDeterministicTemplate =
            scenarios[i].model_name === DETERMINISTIC_TEMPLATE_MODEL &&
            scenarios[j].model_name === DETERMINISTIC_TEMPLATE_MODEL;
          const isCrossExperimentTemplateOverlap =
            !sameExperiment &&
            bothDeterministicTemplate &&
            !identical &&
            !near &&
            !isParentChild &&
            !isSibling &&
            gowerMixedDistance(profiles[i], profiles[j]) > 0;

          if (identical || near) duplicates++;

          if (isCrossExperimentTemplateOverlap) {
            pairBreakdown.template_overlap_pairs = (pairBreakdown.template_overlap_pairs ?? 0) + 1;
            templateOverlapScenarioIds.add(idA);
            templateOverlapScenarioIds.add(idB);
          } else {
            boilerplateScenarioIds.add(idA);
            boilerplateScenarioIds.add(idB);
            pairBreakdown.total_colliding_pairs += 1;

            if (sameExperiment) {
              pairBreakdown.same_experiment_pairs += 1;
            } else {
              pairBreakdown.cross_experiment_pairs += 1;
            }

            if (proseCollided && wildcardCollided) {
              pairBreakdown.both_prose_and_wildcard_pairs += 1;
            } else if (proseCollided) {
              pairBreakdown.prose_only_pairs += 1;
            } else {
              pairBreakdown.wildcard_only_pairs += 1;
            }

            if (proseCollided) {
              proseCollisionScenarioIds.add(idA);
              proseCollisionScenarioIds.add(idB);
            }
            if (wildcardCollided) {
              wildcardCollisionScenarioIds.add(idA);
              wildcardCollisionScenarioIds.add(idB);
            }

            if (isParentChild || isSibling) {
              lineage.add(idA);
              lineage.add(idB);
            }
            if (isParentChild) {
              pairBreakdown.parent_child_pairs += 1;
            } else if (isSibling) {
              pairBreakdown.sibling_pairs += 1;
            } else {
              pairBreakdown.unrelated_pairs += 1;
              unrelatedBoilerplateScenarioIds.add(idA);
              unrelatedBoilerplateScenarioIds.add(idB);
            }
          }

          pairs.push({
            scenario_a_id: idA,
            scenario_b_id: idB,
            scenario_a_title: scenarios[i].title,
            scenario_b_title: scenarios[j].title,
            experiment_a_id: scenarios[i].experiment_id,
            experiment_b_id: scenarios[j].experiment_id,
            same_experiment: scenarios[i].experiment_id === scenarios[j].experiment_id,
            relationship: isParentChild ? "parent_child" : isSibling ? "sibling" : "unrelated",
            prose_collided: proseCollided,
            wildcard_collided: wildcardCollided,
            wildcard_similarity: wSim,
            matched_sections: matched,
            max_similarity: Math.max(wSim, ...matched.map((m) => m.similarity)),
            exact_duplicate: identical,
            near_duplicate: near && !identical,
            contributes_to_hard_gate:
              identical || near || (!isCrossExperimentTemplateOverlap && !(isParentChild || isSibling)),
            ...(isCrossExperimentTemplateOverlap ? { template_overlap: true } : {}),
          });
          if (pairs.length > 100) {
            let min = 100;
            for (let k = 99; k >= 0; k--) if (pairs[k].max_similarity < pairs[min].max_similarity) min = k;
            pairs.splice(min, 1);
          }
        }
      }
    }
  }

  const boilerplateScenarios = boilerplateScenarioIds.size;
  const boilerplateRatePct = totalScenarios > 0 ? ROUND1((boilerplateScenarios / totalScenarios) * 100) : 0;

  const methods: readonly GenerationMethod[] = [
    "speculative",
    "evidence_based",
    "genetic",
    "multi_asi",
    "controlled",
  ];
  const byMethod = {} as Record<GenerationMethod, BoilerplateMethodBreakdown>;
  for (const method of methods) {
    const subset =
      method === "controlled"
        ? controlledScenarios
        : scenarios.filter((s) => s.generation_method === method);
    const total = subset.length;
    const bp = subset.filter((s) => boilerplateScenarioIds.has(s.id)).length;
    const padded = subset.filter((s) => templatePaddedScenarioIds.has(s.id)).length;
    const prose = subset.filter((s) => proseCollisionScenarioIds.has(s.id)).length;
    const wildcard = subset.filter((s) => wildcardCollisionScenarioIds.has(s.id)).length;
    const valFlagged = subset.filter((s) => validationFlaggedScenarioIds.has(s.id)).length;
    byMethod[method] = {
      total_scenarios: total,
      boilerplate_scenarios: bp,
      boilerplate_rate_pct: total > 0 ? ROUND1((bp / total) * 100) : 0,
      template_padded_scenarios: padded,
      prose_collision_scenarios: prose,
      wildcard_collision_scenarios: wildcard,
      validation_flagged_scenarios: valFlagged,
    };
  }
  const boilerplateBreakdown: BoilerplateBreakdown = {
    by_method: byMethod,
    pairs: pairBreakdown,
    template_padded_scenarios: templatePaddedScenarioIds.size,
    template_padded_in_boilerplate: [...templatePaddedScenarioIds].filter((id) =>
      boilerplateScenarioIds.has(id),
    ).length,
    unrelated_boilerplate_scenarios: unrelatedBoilerplateScenarioIds.size,
    template_overlap_scenarios: templateOverlapScenarioIds.size,
  };

  // Evaluate blocking and advisory gate rules
  const blockingReasons: DiagnosticGateReason[] = [];
  const flagReasons: DiagnosticGateReason[] = [];

  // 1. Evidence-cohort / batch effective sample size minimum
  if (evidenceScenarios >= 3 && evidenceNEff !== null && evidenceNEff < cfg.evidence_min_n_eff) {
    blockingReasons.push({
      code: "EVIDENCE_COHORT_LOW_N_EFF",
      metric: "evidence_n_eff",
      severity: "blocking",
      observed: evidenceNEff,
      threshold: cfg.evidence_min_n_eff,
      operator: "<",
      message: `Evidence cohort effective sample size n_eff=${evidenceNEff.toFixed(1)} is below the publication minimum of ${cfg.evidence_min_n_eff.toFixed(1)} (near-replicate clustering).`,
    });
  } else if (input.scope === "batch" && totalScenarios >= 3 && batchNEff < cfg.evidence_min_n_eff) {
    blockingReasons.push({
      code: "BATCH_COHORT_LOW_N_EFF",
      metric: "cohort_n_eff",
      severity: "blocking",
      observed: batchNEff,
      threshold: cfg.evidence_min_n_eff,
      operator: "<",
      message: `Batch effective sample size n_eff=${batchNEff.toFixed(1)} across ${totalScenarios} scenarios is below the minimum ${cfg.evidence_min_n_eff.toFixed(1)} (near-replicate collapse).`,
    });
  } else if (
    evidenceScenarios > 0 &&
    evidenceScenarios < 3 &&
    evidenceNEff !== null &&
    evidenceNEff < cfg.evidence_min_n_eff
  ) {
    flagReasons.push({
      code: "EVIDENCE_LOW_SAMPLE_COUNT",
      metric: "batch_sample_size",
      severity: "advisory",
      reason_class: "sample_size_only",
      observed: evidenceScenarios,
      threshold: 3,
      operator: "<",
      message: `Batch has ${evidenceScenarios} evidence scenario${evidenceScenarios === 1 ? "" : "s"}, below the 3-scenario minimum; n_eff (${evidenceNEff.toFixed(1)}) cannot reach ${cfg.evidence_min_n_eff.toFixed(1)} regardless of scenario quality. Run a larger batch (at least ${cfg.min_resample_batch_count} scenarios).`,
    });
  }

  if (
    input.scope === "report" &&
    evidenceNEff !== null &&
    evidenceNEff >= cfg.evidence_min_n_eff &&
    evidenceNEff < cfg.advisory_min_n_eff
  ) {
    flagReasons.push({
      code: "EVIDENCE_COHORT_ADVISORY_N_EFF",
      metric: "evidence_n_eff",
      severity: "advisory",
      reason_class: "quality",
      observed: evidenceNEff,
      threshold: cfg.advisory_min_n_eff,
      operator: "<",
      message: `Evidence cohort n_eff=${evidenceNEff.toFixed(1)} passes the ${cfg.evidence_min_n_eff.toFixed(1)} publication floor but remains below the ${cfg.advisory_min_n_eff.toFixed(1)} statistical stability target.`,
    });
  }

  // 2. Top-1 provenance capture maximum
  // Note: when batch has <3 evidence scenarios and top1Count === 1 (zero reuse), 1/2=50% is pure small-N arithmetic rather than signal capture.
  if (
    top1Count > 0 &&
    (cohortSizeForProvenance >= 3 || top1Count >= 2) &&
    top1CapturePct > cfg.top1_provenance_capture_max_pct
  ) {
    blockingReasons.push({
      code: "TOP1_PROVENANCE_CAPTURE_EXCEEDED",
      metric: "top1_provenance_capture_pct",
      severity: "blocking",
      observed: top1CapturePct,
      threshold: cfg.top1_provenance_capture_max_pct,
      operator: ">",
      message: `Top-1 provenance capture is ${top1CapturePct.toFixed(1)}% (signal "${top1Title ?? top1SignalId}" linked in ${top1Count}/${captureDenom} grounded evidence scenarios), exceeding the ${cfg.top1_provenance_capture_max_pct}% cap.`,
    });
  }

  // 3. Non-entity semantic warning rate on validated scenarios (batch & corpus):
  //    INVENTED_ENTITY_NAME warnings remain visible in semantic_warning_details and
  //    metrics.entity_warnings_on_validated, but never count toward blocking or advisory rate.
  const semanticWarningsPerScenario =
    validatedScenarios > 0 ? ROUND3(semanticWarningsOnValidated / validatedScenarios) : 0;
  const entityNote =
    entityWarningsOnValidated > 0
      ? ` (${entityWarningsOnValidated} entity-name warning(s) shown separately and excluded from blocking.)`
      : "";
  if (semanticWarningsPerScenario > cfg.semantic_warnings_per_scenario_block_threshold) {
    blockingReasons.push({
      code: "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED",
      metric: "semantic_warnings_per_scenario",
      severity: "blocking",
      observed: semanticWarningsPerScenario,
      threshold: cfg.semantic_warnings_per_scenario_block_threshold,
      operator: ">",
      message: `Validated scenarios carry ${semanticWarningsOnValidated} non-entity semantic warning(s) across ${validatedScenarios} validated scenario(s) (${semanticWarningsPerScenario.toFixed(2)}/scenario), exceeding the blocking rate threshold of ${cfg.semantic_warnings_per_scenario_block_threshold.toFixed(2)}/scenario.${entityNote}`,
    });
  } else if (semanticWarningsPerScenario > cfg.semantic_warnings_per_scenario_advisory_threshold) {
    flagReasons.push({
      code: "SEMANTIC_WARNINGS_ON_VALIDATED_ADVISORY",
      metric: "semantic_warnings_per_scenario",
      severity: "advisory",
      reason_class: "quality",
      observed: semanticWarningsPerScenario,
      threshold: cfg.semantic_warnings_per_scenario_advisory_threshold,
      operator: ">",
      message: `Validated scenarios carry ${semanticWarningsOnValidated} non-entity semantic warning(s) across ${validatedScenarios} validated scenario(s) (${semanticWarningsPerScenario.toFixed(2)}/scenario; advisory above ${cfg.semantic_warnings_per_scenario_advisory_threshold.toFixed(2)}/scenario, blocks above ${cfg.semantic_warnings_per_scenario_block_threshold.toFixed(2)}/scenario).${entityNote}`,
    });
  }

  const unrelatedRate = (100 * unrelatedBoilerplateScenarioIds.size) / (totalScenarios || 1);
  const lineageRate = (100 * lineage.size) / (totalScenarios || 1);
  const templateOverlapRate = (100 * templateOverlapScenarioIds.size) / (totalScenarios || 1);
  if (unrelatedRate > cfg.max_boilerplate_rate_pct) {
    blockingReasons.push({
      code: "BOILERPLATE_RATE_EXCEEDED",
      metric: "unrelated_boilerplate_rate_pct",
      severity: "blocking",
      observed: unrelatedRate,
      threshold: cfg.max_boilerplate_rate_pct,
      operator: ">",
      message: `Unrelated boilerplate affects ${unrelatedBoilerplateScenarioIds.size}/${totalScenarios} scenarios (${unrelatedRate.toFixed(2)}%, maximum ${cfg.max_boilerplate_rate_pct}%).`,
    });
  }
  if (duplicates)
    blockingReasons.push({
      code: "DUPLICATE_NARRATIVE",
      metric: "duplicate_pairs",
      severity: "blocking",
      observed: duplicates,
      threshold: 0,
      operator: ">",
      message: `${duplicates} complete or near-identical narrative pairs across all relationships.`,
    });

  if (rejectedScenarios > 0) {
    flagReasons.push({
      code: "BATCH_HAS_REJECTED_SCENARIOS",
      metric: "rejected_scenarios",
      severity: "advisory",
      reason_class: "quality",
      observed: rejectedScenarios,
      threshold: 0,
      operator: ">",
      message: `${rejectedScenarios} scenario(s) failed validation and were marked rejected.`,
    });
  }

  if (nonSemanticWarningsOnValidated > 0) {
    flagReasons.push({
      code: "NON_SEMANTIC_WARNINGS_PRESENT",
      metric: "semantic_warnings_validated",
      severity: "advisory",
      reason_class: "quality",
      observed: nonSemanticWarningsOnValidated,
      threshold: 0,
      operator: ">",
      message: `${nonSemanticWarningsOnValidated} non-semantic validator warning(s) recorded on validated scenarios.`,
    });
  }

  // 5. Per-source unverified feed cap (report scope with >= 10 signals)
  const gateSignals = input.signals ?? [];
  const UNVERIFIED_STATUSES = UNVERIFIED_SOURCE_REVIEW_STATUSES;
  let unverifiedCount = 0;
  const unverifiedBySource = new Map<string, number>();
  for (const sig of gateSignals) {
    const gov = getSourceGovernance(sig.source_name);
    if (UNVERIFIED_STATUSES.has(gov.review_status)) {
      unverifiedCount += 1;
      const key = sig.source_name || "unknown";
      unverifiedBySource.set(key, (unverifiedBySource.get(key) ?? 0) + 1);
    }
  }
  let top1UnverifiedSource: string | null = null;
  let top1UnverifiedCount = 0;
  for (const [src, cnt] of unverifiedBySource.entries()) {
    if (cnt > top1UnverifiedCount) {
      top1UnverifiedCount = cnt;
      top1UnverifiedSource = src;
    }
  }
  const unverifiedSourceSharePct =
    gateSignals.length > 0 ? ROUND1((unverifiedCount / gateSignals.length) * 100) : 0;
  const top1UnverifiedSourceSharePct =
    gateSignals.length > 0 ? ROUND1((top1UnverifiedCount / gateSignals.length) * 100) : 0;

  if (input.scope === "report" && gateSignals.length >= 10) {
    if (unverifiedSourceSharePct > cfg.max_unverified_source_share_pct) {
      flagReasons.push({
        code: "UNVERIFIED_SOURCE_SHARE_EXCEEDED",
        metric: "unverified_source_share_pct",
        severity: "advisory",
        reason_class: "governance",
        observed: unverifiedSourceSharePct,
        threshold: cfg.max_unverified_source_share_pct,
        operator: ">",
        message: `Unverified/crowd/code-artifact signals represent ${unverifiedSourceSharePct.toFixed(1)}% (${unverifiedCount}/${gateSignals.length}) of the corpus, exceeding the ${cfg.max_unverified_source_share_pct}% cap (top unverified source: ${top1UnverifiedSource ?? "n/a"} at ${top1UnverifiedSourceSharePct.toFixed(1)}%).`,
      });
    } else if (top1UnverifiedSource && top1UnverifiedSourceSharePct > cfg.max_single_source_share_pct) {
      flagReasons.push({
        code: "SINGLE_UNVERIFIED_SOURCE_CAP_EXCEEDED",
        metric: "unverified_source_share_pct",
        severity: "advisory",
        reason_class: "governance",
        observed: top1UnverifiedSourceSharePct,
        threshold: cfg.max_single_source_share_pct,
        operator: ">",
        message: `Unverified source "${top1UnverifiedSource}" represents ${top1UnverifiedSourceSharePct.toFixed(1)}% (${top1UnverifiedCount}/${gateSignals.length}) of signals, exceeding the ${cfg.max_single_source_share_pct}% per-source cap.`,
      });
    }
  }

  const publicationState: PublicationState =
    blockingReasons.length > 0 ? "blocked" : flagReasons.length > 0 ? "flagged" : "cleared";

  const hasEvidence = evidenceScenarios > 0;
  const hasEvidenceBlockingReason = blockingReasons.some(
    (r) =>
      r.code === "EVIDENCE_COHORT_LOW_N_EFF" ||
      r.code === "BATCH_COHORT_LOW_N_EFF" ||
      r.code === "TOP1_PROVENANCE_CAPTURE_EXCEEDED",
  );
  const resampleRecommended = hasEvidence && hasEvidenceBlockingReason;
  const canResample = hasEvidence && (publicationState === "blocked" || publicationState === "flagged");

  const recoveryParts: string[] = [];
  if (hasEvidenceBlockingReason) {
    recoveryParts.push(
      'Use "Re-sample" on blocked evidence experiments in the Experiments tab (preserves blocked batches for audit while generating a stratified batch).',
    );
  }
  if (blockingReasons.some((r) => r.code === "DUPLICATE_NARRATIVE")) {
    recoveryParts.push(
      "Review and remove or archive exact/near-duplicate scenario pairs listed in Gate & Collisions.",
    );
  }
  if (blockingReasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED")) {
    recoveryParts.push(
      "Evaluate boilerplate per experiment, deduplicate repeated structural inputs, or optionally regenerate prose with Ollama for finalist scenarios.",
    );
  }
  if (blockingReasons.some((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED")) {
    recoveryParts.push(
      "Inspect and resolve semantic warnings on validated scenarios before clearing the report.",
    );
  }
  const recoveryHint = recoveryParts.length > 0 ? recoveryParts.join(" ") : undefined;

  const totalObservedPairs =
    pairBreakdown.total_colliding_pairs + (pairBreakdown.template_overlap_pairs ?? 0);

  return {
    scope: input.scope,
    publication_state: publicationState,
    evaluated_at: new Date().toISOString(),
    thresholds: {
      evidence_min_n_eff: cfg.evidence_min_n_eff,
      top1_provenance_capture_max_pct: cfg.top1_provenance_capture_max_pct,
      max_semantic_warnings_validated: cfg.max_semantic_warnings_validated,
      semantic_warnings_block_threshold: cfg.semantic_warnings_block_threshold,
      semantic_warnings_per_scenario_advisory_threshold:
        cfg.semantic_warnings_per_scenario_advisory_threshold,
      semantic_warnings_per_scenario_block_threshold:
        cfg.semantic_warnings_per_scenario_block_threshold,
      max_boilerplate_rate_pct: cfg.max_boilerplate_rate_pct,
      max_unverified_source_share_pct: cfg.max_unverified_source_share_pct,
      max_single_source_share_pct: cfg.max_single_source_share_pct,
      advisory_min_n_eff: cfg.advisory_min_n_eff,
    },
    colliding_pairs: pairs.sort((a, b) => b.max_similarity - a.max_similarity),
    colliding_pairs_total: totalObservedPairs,
    colliding_pairs_truncated: totalObservedPairs > pairs.length,
    semantic_warning_details: semanticWarningDetails,
    similarity_algorithm_version: "quantity-jaccard-v2",
    rule_version: GATE_RULE_VERSION,
    ...(lineage.size
      ? {
          lineage_warning: `Shared sections affect ${lineage.size} related scenarios. Review inherited prose.`,
        }
      : {}),
    ...(recoveryHint ? { recovery_hint: recoveryHint } : {}),
    metrics: {
      unrelated_boilerplate_rate_pct: ROUND1(unrelatedRate),
      lineage_boilerplate_rate_pct: ROUND1(lineageRate),
      template_overlap_rate_pct: ROUND1(templateOverlapRate),
      template_overlap_scenarios: templateOverlapScenarioIds.size,
      total_scenarios: totalScenarios,
      validated_scenarios: validatedScenarios,
      rejected_scenarios: rejectedScenarios,
      evidence_scenarios: evidenceScenarios,
      evidence_n_eff: evidenceNEff,
      batch_n_eff: batchNEff,
      top1_provenance_capture_pct: top1CapturePct,
      top1_signal_id: top1SignalId,
      top1_signal_title: top1Title,
      semantic_warnings_on_validated: semanticWarningsOnValidated,
      entity_warnings_on_validated: entityWarningsOnValidated,
      semantic_warnings_per_scenario: semanticWarningsPerScenario,
      boilerplate_scenarios: boilerplateScenarios,
      boilerplate_rate_pct: boilerplateRatePct,
      boilerplate_breakdown: boilerplateBreakdown,
      unverified_source_share_pct: unverifiedSourceSharePct,
      top1_unverified_source: top1UnverifiedSource,
      top1_unverified_source_share_pct: top1UnverifiedSourceSharePct,
      ...(controlledScenarios.length > 0
        ? { controlled_scenarios_excluded: controlledScenarios.length }
        : {}),
      ...(isPureControlledBatch
        ? { empirical_coverage_label: "researcher-controlled / non-empirical" }
        : {}),
      ...(() => {
        const v2Scenarios = input.scenarios.filter(
          (sc) => sc.ontology_version === "2.0" || Boolean(sc.emergence_ontology_v2)
        );
        if (v2Scenarios.length === 0) return {};
        const v2Ids = new Set(v2Scenarios.map((sc) => sc.id));
        const v2Valid = v2Scenarios.filter((sc) => sc.status === "validated").length;
        const v2Issues = (input.validationResults ?? []).reduce((sum, vr) => {
          if (!v2Ids.has(vr.scenario_id)) return sum;
          if (vr.validator_name !== "EmergenceOntologyV2Validator") return sum;
          return sum + vr.errors.length + vr.warnings.length;
        }, 0);
        return {
          ontology_v2_gate: {
            v2_scenarios_count: v2Scenarios.length,
            v2_valid_count: v2Valid,
            v2_pass_rate: Math.round((v2Valid / v2Scenarios.length) * 1000) / 1000,
            v2_consistency_issues: v2Issues,
            v1_scenarios_count: input.scenarios.length - v2Scenarios.length,
          },
        };
      })(),
    },
    blocking_reasons: blockingReasons,
    flag_reasons: flagReasons,
    can_resample: canResample,
    resample_recommended: resampleRecommended,
    persisted_for_audit: input.persistedForAudit ?? true,
    resample_provenance: input.resampleProvenance ?? null,
  };
}
