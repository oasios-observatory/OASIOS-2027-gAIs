import type { DetectedDisagreement } from "./contradictionDetector.ts";
import type {
  InvestigationStatus,
  ModelComparisonSummary,
  RobustnessRating,
  SufficiencyStatus,
} from "./epistemicInvestigationStore.ts";
import type {
  ExceptionOption,
  ExceptionRequestCategory,
  ExceptionSeverity,
} from "./exceptionRequestStore.ts";

export interface SufficiencyInput {
  independent_sources: number;
  core_coverage_ratio: number;
  min_required_sources?: number;
  single_source_sensitive?: boolean;
}

export interface AlternativeModelInput {
  model_id: string;
  value: number;
}

export interface DisagreementAssessmentContext {
  independent_sources: number;
  core_coverage_ratio: number;
  single_source_sensitive?: boolean;
  alternative_models?: AlternativeModelInput[];
  consensus_spread_threshold?: number;
  min_required_sources?: number;
}

export interface EpistemicAssessmentResult {
  recommended_status: Exclude<InvestigationStatus, "open">;
  sufficiency_status: SufficiencyStatus;
  robustness_rating: RobustnessRating;
  model_comparison: ModelComparisonSummary | null;
  disposition_reason: string;
  exception_category: ExceptionRequestCategory | null;
  exception_severity: ExceptionSeverity | null;
  exception_options: ExceptionOption[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function assessEvidenceSufficiency(input: SufficiencyInput): SufficiencyStatus {
  const minRequired = input.min_required_sources ?? 3;
  if (input.independent_sources < Math.max(1, minRequired - 1) || input.core_coverage_ratio < 0.5) {
    return "insufficient";
  }
  if (
    input.independent_sources < minRequired ||
    input.core_coverage_ratio < 0.85 ||
    Boolean(input.single_source_sensitive)
  ) {
    return "marginal";
  }
  return "sufficient";
}

export function compareAlternativeModels(
  predictions: readonly AlternativeModelInput[],
  consensusThreshold = 0.2
): ModelComparisonSummary | null {
  if (predictions.length === 0) return null;
  const sorted = [...predictions].sort((a, b) => a.value - b.value);
  const minVal = sorted[0].value;
  const maxVal = sorted[sorted.length - 1].value;
  const spread = predictions.length >= 2 ? round4(Math.abs(maxVal - minVal)) : 0;
  const leader = sorted[sorted.length - 1].model_id;
  return {
    models_compared: predictions.map((p) => p.model_id),
    spread,
    leader_model: leader,
    consensus: spread <= consensusThreshold,
  };
}

export function assessRobustness(input: {
  sufficiency_status: SufficiencyStatus;
  single_source_sensitive?: boolean;
  model_consensus?: boolean | null;
}): RobustnessRating {
  if (input.sufficiency_status === "insufficient") {
    return "insufficient_data";
  }
  if (input.single_source_sensitive || input.model_consensus === false) {
    return "sensitive";
  }
  return "robust";
}

/**
 * Deterministic epistemic assessment & triage for Phase 4.
 * - Ordinary cases with sufficient evidence or clear majority -> resolved_autonomous
 * - Ordinary cases with marginal/insufficient evidence -> deferred
 * - Consequential unresolved cases -> escalated_exception with structured options
 */
export function assessDisagreement(
  disagreement: DetectedDisagreement,
  context: DisagreementAssessmentContext
): EpistemicAssessmentResult {
  const sufficiency = assessEvidenceSufficiency({
    independent_sources: context.independent_sources,
    core_coverage_ratio: context.core_coverage_ratio,
    min_required_sources: context.min_required_sources,
    single_source_sensitive: context.single_source_sensitive,
  });

  const modelComparison =
    context.alternative_models && context.alternative_models.length > 0
      ? compareAlternativeModels(
          context.alternative_models,
          context.consensus_spread_threshold ?? 0.2
        )
      : disagreement.model_comparison;

  const robustness = assessRobustness({
    sufficiency_status: sufficiency,
    single_source_sensitive: context.single_source_sensitive,
    model_consensus: modelComparison ? modelComparison.consensus : null,
  });

  // Consequential cases escalate with structured human decision options
  if (disagreement.consequentiality === "consequential") {
    const category: ExceptionRequestCategory =
      disagreement.disagreement_kind === "directional_conflict"
        ? "unresolved_contradiction"
        : disagreement.disagreement_kind === "model_disagreement"
          ? "material_model_divergence"
          : "insufficient_high_stakes_evidence";
    const severity: ExceptionSeverity =
      robustness === "insufficient_data" || disagreement.disagreement_kind === "directional_conflict"
        ? "high"
        : "medium";
    return {
      recommended_status: "escalated_exception",
      sufficiency_status: sufficiency,
      robustness_rating: robustness,
      model_comparison: modelComparison,
      disposition_reason: `Consequential ${disagreement.disagreement_kind} (sufficiency=${sufficiency}, robustness=${robustness}) requires structured human review.`,
      exception_category: category,
      exception_severity: severity,
      exception_options: [
        {
          option_id: "opt_defer_next_week",
          label: "Defer to next weekly snapshot",
          tradeoff: "Preserves scientific caution; delays resolution by one weekly cycle.",
        },
        {
          option_id: "opt_adjudicate_now",
          label: "Adjudicate manually with source review",
          tradeoff: "Resolves immediately using primary-source verification; requires researcher time.",
        },
      ],
    };
  }

  // Ordinary cases: defer if evidence is insufficient/marginal; resolve autonomously if sufficient
  if (sufficiency === "insufficient" || (sufficiency === "marginal" && disagreement.disagreement_kind === "evidence_insufficiency")) {
    return {
      recommended_status: "deferred",
      sufficiency_status: sufficiency,
      robustness_rating: robustness,
      model_comparison: modelComparison,
      disposition_reason: `Ordinary ${disagreement.disagreement_kind} deferred awaiting additional independent evidence (sufficiency=${sufficiency}).`,
      exception_category: null,
      exception_severity: null,
      exception_options: [],
    };
  }

  const topExp = disagreement.competing_explanations[0];
  return {
    recommended_status: "resolved_autonomous",
    sufficiency_status: sufficiency,
    robustness_rating: robustness,
    model_comparison: modelComparison,
    disposition_reason: `Ordinary ${disagreement.disagreement_kind} resolved autonomously (${topExp?.label ?? "leading explanation"}, robustness=${robustness}).`,
    exception_category: null,
    exception_severity: null,
    exception_options: [],
  };
}
