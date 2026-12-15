import fs from "node:fs";
import path from "node:path";
import type {
  DiagnosticGateAssessment,
  DiagnosticGateReason,
  ParameterSetSignalLink,
  PublicationState,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";
import {
  computeSectionSimilarity,
  computeWildcardSimilarity,
  extractNarrativeSections,
  loadValidationSettings,
} from "./validationEngine.ts";

export interface DiagnosticGateConfig {
  evidence_min_n_eff: number;
  top1_provenance_capture_max_pct: number;
  max_semantic_warnings_validated: number;
  max_boilerplate_rate_pct: number;
  advisory_min_n_eff: number;
  max_resample_attempts: number;
  min_resample_batch_count: number;
}

const DEFAULT_GATE_CONFIG: DiagnosticGateConfig = {
  evidence_min_n_eff: 3.0,
  top1_provenance_capture_max_pct: 40,
  max_semantic_warnings_validated: 0,
  max_boilerplate_rate_pct: 10,
  advisory_min_n_eff: 10.0,
  max_resample_attempts: 2,
  min_resample_batch_count: 5,
};

const ROUND1 = (n: number) => Math.round(n * 10) / 10;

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
        1
      ),
      max_semantic_warnings_validated: Math.trunc(
        num(
          g.max_semantic_warnings_validated,
          DEFAULT_GATE_CONFIG.max_semantic_warnings_validated,
          0
        )
      ),
      max_boilerplate_rate_pct: num(
        g.max_boilerplate_rate_pct,
        DEFAULT_GATE_CONFIG.max_boilerplate_rate_pct,
        0
      ),
      advisory_min_n_eff: num(g.advisory_min_n_eff, DEFAULT_GATE_CONFIG.advisory_min_n_eff, 1),
      max_resample_attempts: Math.trunc(
        num(g.max_resample_attempts, DEFAULT_GATE_CONFIG.max_resample_attempts, 1)
      ),
      min_resample_batch_count: Math.trunc(
        num(g.min_resample_batch_count, DEFAULT_GATE_CONFIG.min_resample_batch_count, 3)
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

/**
 * Similarity-adjusted effective sample size (Hill / Leinster-Cobbold effective number)
 * across the 8D ontology trajectory space with Gaussian similarity kernel sigma = 0.12.
 * Near-replicate clusters (pairwise d ~= 0.049) collapse toward ~1.1-2.5 effective samples,
 * while well-dispersed scenarios (d >= 0.30) approach raw n.
 */
export function computeEffectiveSampleSize(group: ScenarioRecord[]): number {
  const n = group.length;
  if (n <= 1) return n;
  const vectors = group.map(scenarioCoreVector);
  const twoSigmaSq = 2 * 0.12 * 0.12;
  let totalKernelSum = n;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      let sq = 0;
      for (let d = 0; d < vectors[i].length; d += 1) {
        const diff = vectors[i][d] - vectors[j][d];
        sq += diff * diff;
      }
      const distSqMean = sq / vectors[i].length;
      const sim = Math.exp(-distSqMean / twoSigmaSq);
      totalKernelSum += 2 * sim;
    }
  }
  const nEff = (n * n) / Math.max(n, totalKernelSum);
  return ROUND1(Math.max(1, Math.min(n, nEff)));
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

  const scenarios = input.scenarios ?? [];
  const totalScenarios = scenarios.length;
  const validatedSet = new Set(
    scenarios.filter((s) => s.status === "validated").map((s) => s.id)
  );
  const validatedScenarios = validatedSet.size;
  const rejectedScenarios = scenarios.filter((s) => s.status === "rejected").length;
  const evScenarios = scenarios.filter((s) => s.generation_method === "evidence_based");
  const evidenceScenarios = evScenarios.length;

  const batchNEff = computeEffectiveSampleSize(scenarios);
  const evidenceNEff =
    evidenceScenarios > 0 ? computeEffectiveSampleSize(evScenarios) : null;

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
  for (const sc of targetProvenanceScenarios) {
    const embedded = sc.linked_signals ?? [];
    let ids: string[] = [];
    if (embedded.length > 0) {
      ids = embedded.map((l) => {
        if (l.title) signalTitleLookup.set(l.signal_id, l.title);
        return l.signal_id;
      });
    } else {
      const fromSc = scSignalsByScenario.get(sc.id) ?? [];
      ids = fromSc.length > 0 ? fromSc : paramSignalsByPs.get(sc.parameter_set_id) ?? [];
    }
    for (const sigId of new Set(ids)) {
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
    ? signalMap.get(top1SignalId)?.title ??
      signalTitleLookup.get(top1SignalId) ??
      top1SignalId
    : null;
  const captureDenom = evIdSet.size > 0 ? evIdSet.size : totalScenarios;
  const top1CapturePct =
    captureDenom > 0 && top1Count > 0
      ? ROUND1((Math.min(top1Count, captureDenom) / captureDenom) * 100)
      : 0;

  // Semantic warnings on validated scenarios (inspect final validation iteration per stage)
  const validationResults = (input.validationResults ?? []).filter((vr) =>
    scenarioIdSet.has(vr.scenario_id)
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
  let nonSemanticWarningsOnValidated = 0;
  const boilerplateScenarioIds = new Set<string>();

  for (const vr of latestValidationByScenarioStage.values()) {
    if (vr.validation_stage === "semantic" && validatedSet.has(vr.scenario_id)) {
      semanticWarningsOnValidated += vr.warnings.length;
    } else if (validatedSet.has(vr.scenario_id)) {
      nonSemanticWarningsOnValidated += vr.warnings.length;
    }
    const hasBoilerplateFlag = [...vr.errors, ...vr.warnings].some(
      (issue) =>
        issue.code === "BATCH_BOILERPLATE_DUPLICATE" ||
        issue.code === "BATCH_DUPLICATE_WILDCARDS"
    );
    if (hasBoilerplateFlag) {
      boilerplateScenarioIds.add(vr.scenario_id);
    }
  }

  // Pairwise cross-scenario boilerplate scan directly over scenario payloads:
  // - Intra-experiment (or batch scope): any single section or wildcard collision > batchDuplicateThreshold flags boilerplate.
  // - Cross-experiment (report scope): flag when >= 3 sections (or >= 2 sections + wildcards) collide, catching copied scenarios across experiments without falsely flagging independent template batches.
  if (totalScenarios >= 2) {
    const sectionMaps = scenarios.map(
      (sc) =>
        new Map(
          extractNarrativeSections(
            (sc.assembled_data?.scenario ?? {}) as unknown as Record<string, unknown>
          )
        )
    );
    for (let i = 0; i < totalScenarios; i += 1) {
      for (let j = i + 1; j < totalScenarios; j += 1) {
        const sameExperiment =
          input.scope === "batch" ||
          scenarios[i].experiment_id === scenarios[j].experiment_id;
        let collidedSections = 0;
        for (const [secPath, txtA] of sectionMaps[i].entries()) {
          const txtB = sectionMaps[j].get(secPath);
          if (!txtB) continue;
          if (computeSectionSimilarity(txtA, txtB) > batchDuplicateThreshold) {
            collidedSections += 1;
            if (sameExperiment) break;
          }
        }
        const wSim = computeWildcardSimilarity(
          scenarios[i].assembled_data?.scenario?.wildcards,
          scenarios[j].assembled_data?.scenario?.wildcards
        );
        const wildcardCollided = wSim > batchDuplicateThreshold;
        const isPairBoilerplate = sameExperiment
          ? collidedSections >= 1 || wildcardCollided
          : collidedSections >= 3 || (collidedSections >= 2 && wildcardCollided);
        if (isPairBoilerplate) {
          boilerplateScenarioIds.add(scenarios[i].id);
          boilerplateScenarioIds.add(scenarios[j].id);
        }
      }
    }
  }

  const boilerplateScenarios = boilerplateScenarioIds.size;
  const boilerplateRatePct =
    totalScenarios > 0 ? ROUND1((boilerplateScenarios / totalScenarios) * 100) : 0;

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
  } else if (
    input.scope === "batch" &&
    totalScenarios >= 3 &&
    batchNEff < cfg.evidence_min_n_eff
  ) {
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
      observed: evidenceScenarios,
      threshold: 3,
      operator: "<",
      message: `Evidence sample count (${evidenceScenarios}) is below 3, mathematically capping n_eff (${evidenceNEff.toFixed(1)}) below ${cfg.evidence_min_n_eff.toFixed(1)}.`,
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
    (captureDenom >= 3 || top1Count >= 2) &&
    top1CapturePct > cfg.top1_provenance_capture_max_pct
  ) {
    blockingReasons.push({
      code: "TOP1_PROVENANCE_CAPTURE_EXCEEDED",
      metric: "top1_provenance_capture_pct",
      severity: "blocking",
      observed: top1CapturePct,
      threshold: cfg.top1_provenance_capture_max_pct,
      operator: ">",
      message: `Top-1 provenance capture is ${top1CapturePct.toFixed(1)}% (signal "${top1Title ?? top1SignalId}" linked in ${top1Count}/${captureDenom} scenarios), exceeding the ${cfg.top1_provenance_capture_max_pct}% cap.`,
    });
  }

  // 3. Semantic warning count maximum on validated scenarios
  if (semanticWarningsOnValidated > cfg.max_semantic_warnings_validated) {
    blockingReasons.push({
      code: "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED",
      metric: "semantic_warnings_validated",
      severity: "blocking",
      observed: semanticWarningsOnValidated,
      threshold: cfg.max_semantic_warnings_validated,
      operator: ">",
      message: `Validated scenarios carry ${semanticWarningsOnValidated} semantic warning(s), exceeding the maximum of ${cfg.max_semantic_warnings_validated}.`,
    });
  }

  // 4. Cross-scenario boilerplate rate maximum
  if (boilerplateRatePct > cfg.max_boilerplate_rate_pct) {
    blockingReasons.push({
      code: "BOILERPLATE_RATE_EXCEEDED",
      metric: "boilerplate_rate_pct",
      severity: "blocking",
      observed: boilerplateRatePct,
      threshold: cfg.max_boilerplate_rate_pct,
      operator: ">",
      message: `Cross-scenario boilerplate collision rate is ${boilerplateRatePct.toFixed(1)}% (${boilerplateScenarios}/${totalScenarios} scenarios > ${(batchDuplicateThreshold * 100).toFixed(0)}% similar), exceeding the ${cfg.max_boilerplate_rate_pct}% maximum.`,
    });
  }

  if (rejectedScenarios > 0) {
    flagReasons.push({
      code: "BATCH_HAS_REJECTED_SCENARIOS",
      metric: "rejected_scenarios",
      severity: "advisory",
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
      observed: nonSemanticWarningsOnValidated,
      threshold: 0,
      operator: ">",
      message: `${nonSemanticWarningsOnValidated} non-semantic validator warning(s) recorded on validated scenarios.`,
    });
  }

  const publicationState: PublicationState =
    blockingReasons.length > 0
      ? "blocked"
      : flagReasons.length > 0
      ? "flagged"
      : "cleared";

  const hasEvidence = evidenceScenarios > 0;
  const canResample = hasEvidence && (publicationState === "blocked" || publicationState === "flagged");

  return {
    scope: input.scope,
    publication_state: publicationState,
    evaluated_at: new Date().toISOString(),
    thresholds: {
      evidence_min_n_eff: cfg.evidence_min_n_eff,
      top1_provenance_capture_max_pct: cfg.top1_provenance_capture_max_pct,
      max_semantic_warnings_validated: cfg.max_semantic_warnings_validated,
      max_boilerplate_rate_pct: cfg.max_boilerplate_rate_pct,
      advisory_min_n_eff: cfg.advisory_min_n_eff,
    },
    metrics: {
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
      boilerplate_scenarios: boilerplateScenarios,
      boilerplate_rate_pct: boilerplateRatePct,
    },
    blocking_reasons: blockingReasons,
    flag_reasons: flagReasons,
    can_resample: canResample,
    resample_recommended: hasEvidence && publicationState === "blocked",
    persisted_for_audit: input.persistedForAudit ?? true,
    resample_provenance: input.resampleProvenance ?? null,
  };
}
