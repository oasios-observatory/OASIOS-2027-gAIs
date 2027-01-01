import type {
  CompetingExplanation,
  Consequentiality,
  DisagreementKind,
  EpistemicEvidenceRef,
  ModelComparisonSummary,
} from "./epistemicInvestigationStore.ts";

export interface DirectionalConflictInput {
  subject_key: string;
  positive_count: number;
  negative_count: number;
  independent_sources: number;
  high_stakes?: boolean;
  evidence_refs: EpistemicEvidenceRef[];
}

export interface ModelPredictionInput {
  model_id: string;
  value: number;
}

export interface ModelDisagreementInput {
  subject_key: string;
  predictions: ModelPredictionInput[];
  spread_threshold?: number;
  high_stakes?: boolean;
  evidence_refs: EpistemicEvidenceRef[];
}

export interface EvidenceInsufficiencyInput {
  subject_key: string;
  independent_sources: number;
  min_required_sources?: number;
  single_source_sensitive?: boolean;
  high_stakes?: boolean;
  evidence_refs: EpistemicEvidenceRef[];
}

export interface DetectedDisagreement {
  disagreement_kind: DisagreementKind;
  subject_key: string;
  consequentiality: Consequentiality;
  evidence_refs: EpistemicEvidenceRef[];
  competing_explanations: CompetingExplanation[];
  model_comparison: ModelComparisonSummary | null;
  summary: string;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function detectDirectionalConflict(
  input: DirectionalConflictInput
): DetectedDisagreement | null {
  if (input.positive_count <= 0 || input.negative_count <= 0) return null;
  const total = input.positive_count + input.negative_count;
  const posShare = round4(input.positive_count / total);
  const negShare = round4(input.negative_count / total);
  const balance = Math.min(posShare, negShare); // 0.5 = exact tie
  const consequential =
    Boolean(input.high_stakes) || (balance >= 0.35 && input.independent_sources >= 3);

  const explanations: CompetingExplanation[] = [
    {
      explanation_id: "exp_positive_trend",
      label: "Upward / accelerating evidence dominates",
      support_score: posShare,
      evidence_summary: `${input.positive_count}/${total} eligible signals indicate positive direction.`,
    },
    {
      explanation_id: "exp_negative_counter",
      label: "Downward / countervailing evidence dominates",
      support_score: negShare,
      evidence_summary: `${input.negative_count}/${total} eligible signals indicate negative direction.`,
    },
  ];
  explanations.sort((a, b) => b.support_score - a.support_score);

  return {
    disagreement_kind: "directional_conflict",
    subject_key: input.subject_key,
    consequentiality: consequential ? "consequential" : "ordinary",
    evidence_refs: input.evidence_refs,
    competing_explanations: explanations,
    model_comparison: null,
    summary: `Directional split on "${input.subject_key}": ${input.positive_count} positive vs ${input.negative_count} negative across ${input.independent_sources} independent source(s).`,
  };
}

export function detectModelDisagreement(
  input: ModelDisagreementInput
): DetectedDisagreement | null {
  if (input.predictions.length < 2) return null;
  const threshold = input.spread_threshold ?? 0.25;
  const sorted = [...input.predictions].sort((a, b) => a.value - b.value);
  const minVal = sorted[0].value;
  const maxVal = sorted[sorted.length - 1].value;
  const spread = round4(Math.abs(maxVal - minVal));
  if (spread < threshold) return null;

  const leader = sorted[sorted.length - 1];
  const consequential = Boolean(input.high_stakes) || spread >= threshold * 2;

  const explanations: CompetingExplanation[] = [
    {
      explanation_id: `exp_model_${leader.model_id}`,
      label: `Higher projection (${leader.model_id})`,
      support_score: 0.5,
      evidence_summary: `${leader.model_id} projects ${leader.value.toFixed(3)} (top of range).`,
    },
    {
      explanation_id: `exp_model_${sorted[0].model_id}`,
      label: `Lower projection (${sorted[0].model_id})`,
      support_score: 0.5,
      evidence_summary: `${sorted[0].model_id} projects ${sorted[0].value.toFixed(3)} (bottom of range).`,
    },
  ];

  return {
    disagreement_kind: "model_disagreement",
    subject_key: input.subject_key,
    consequentiality: consequential ? "consequential" : "ordinary",
    evidence_refs: input.evidence_refs,
    competing_explanations: explanations,
    model_comparison: {
      models_compared: input.predictions.map((p) => p.model_id),
      spread,
      leader_model: leader.model_id,
      consensus: false,
    },
    summary: `Model divergence on "${input.subject_key}": spread ${spread.toFixed(3)} across ${input.predictions.length} models (threshold ${threshold.toFixed(3)}).`,
  };
}

export function detectEvidenceInsufficiency(
  input: EvidenceInsufficiencyInput
): DetectedDisagreement | null {
  const minRequired = input.min_required_sources ?? 3;
  const insufficient =
    input.independent_sources < minRequired || Boolean(input.single_source_sensitive);
  if (!insufficient) return null;

  const consequential = Boolean(input.high_stakes);
  const support = round4(Math.min(1, Math.max(0, input.independent_sources / Math.max(1, minRequired))));

  return {
    disagreement_kind: "evidence_insufficiency",
    subject_key: input.subject_key,
    consequentiality: consequential ? "consequential" : "ordinary",
    evidence_refs: input.evidence_refs,
    competing_explanations: [
      {
        explanation_id: "exp_insufficient_signal",
        label: "True signal masked by sparse or concentrated coverage",
        support_score: support,
        evidence_summary: `${input.independent_sources} independent source(s) (minimum ${minRequired}); single_source_sensitive=${Boolean(input.single_source_sensitive)}.`,
      },
      {
        explanation_id: "exp_transient_noise",
        label: "Apparent change driven by sampling noise",
        support_score: round4(1 - support),
        evidence_summary: "Insufficient independent corroboration to rule out noise.",
      },
    ],
    model_comparison: null,
    summary: `Evidence insufficiency on "${input.subject_key}": ${input.independent_sources}/${minRequired} independent sources.`,
  };
}
