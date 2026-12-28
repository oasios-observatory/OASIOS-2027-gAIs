export type DirectionLabel = "positive" | "negative" | "neutral";

export type DirectionChallengeTag =
  | "affirmation"
  | "negation"
  | "hedging"
  | "failed_policy_proposal"
  | "mixed";

export interface DirectionAnnotatorReview {
  reviewer_id: string;
  direction: DirectionLabel;
  notes?: string;
}

export interface DirectionBenchmarkItem {
  id: string;
  title: string;
  content: string;
  source_name: string;
  parameter_dimension: string;
  split: "dev" | "heldout";
  challenge_tag: DirectionChallengeTag;
  /** Adjudicated reference label (only valid after dual human annotation or explicit adjudication). */
  gold_direction: DirectionLabel;
  /** Independent blinded annotations (at least two distinct reviewer IDs required for agreement). */
  reviews: DirectionAnnotatorReview[];
  source_url?: string;
}

export interface DirectionBenchmarkDataset {
  schema_version: "oasios-direction-benchmark-v1";
  benchmark_name: string;
  status: "protocol_template_awaiting_human_annotation" | "development" | "frozen_heldout";
  description: string;
  thresholds: DirectionAcceptanceThresholds;
  items: DirectionBenchmarkItem[];
}

export interface DirectionAcceptanceThresholds {
  min_overall_accuracy: number;
  min_negation_accuracy: number;
  min_hedging_accuracy: number;
  min_failed_policy_accuracy: number;
  min_inter_annotator_kappa: number;
  min_paired_reviewers: number;
}

/**
 * Written Phase 1 (1.1) acceptance thresholds for direction extraction on held-out human-labeled data.
 */
export const DIRECTION_BENCHMARK_THRESHOLDS: DirectionAcceptanceThresholds = {
  min_overall_accuracy: 0.8,
  min_negation_accuracy: 0.75,
  min_hedging_accuracy: 0.7,
  min_failed_policy_accuracy: 0.75,
  min_inter_annotator_kappa: 0.7,
  min_paired_reviewers: 2,
};

const DIRECTIONS: readonly DirectionLabel[] = ["positive", "negative", "neutral"];

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export function computeCohensKappa(
  pairs: Array<[DirectionLabel, DirectionLabel]>
): {
  pair_count: number;
  observed_agreement: number | null;
  expected_agreement: number | null;
  kappa: number | null;
} {
  const n = pairs.length;
  if (n === 0) {
    return { pair_count: 0, observed_agreement: null, expected_agreement: null, kappa: null };
  }
  let agree = 0;
  const countA: Record<DirectionLabel, number> = { positive: 0, negative: 0, neutral: 0 };
  const countB: Record<DirectionLabel, number> = { positive: 0, negative: 0, neutral: 0 };
  for (const [a, b] of pairs) {
    if (a === b) agree += 1;
    countA[a] += 1;
    countB[b] += 1;
  }
  const po = agree / n;
  const pe = DIRECTIONS.reduce(
    (sum, label) => sum + (countA[label] / n) * (countB[label] / n),
    0
  );
  if (Math.abs(1 - pe) < 1e-12) {
    return {
      pair_count: n,
      observed_agreement: Number(po.toFixed(4)),
      expected_agreement: Number(pe.toFixed(4)),
      kappa: null,
    };
  }
  const kappa = (po - pe) / (1 - pe);
  return {
    pair_count: n,
    observed_agreement: Number(po.toFixed(4)),
    expected_agreement: Number(pe.toFixed(4)),
    kappa: Number(kappa.toFixed(4)),
  };
}

export interface DirectionSplitLeakage {
  duplicate_ids: string[];
  overlapping_texts: string[];
}

export function detectDirectionSplitLeakage(
  items: DirectionBenchmarkItem[]
): DirectionSplitLeakage {
  const seenIds = new Set<string>();
  const duplicateIds = new Set<string>();
  const devTexts = new Set<string>();
  const heldoutTexts = new Set<string>();

  for (const item of items) {
    if (seenIds.has(item.id)) duplicateIds.add(item.id);
    seenIds.add(item.id);
    const norm = normalizeText(`${item.title} ${item.content}`);
    if (item.split === "dev") devTexts.add(norm);
    else heldoutTexts.add(norm);
  }

  const overlappingTexts: string[] = [];
  for (const t of heldoutTexts) {
    if (devTexts.has(t)) overlappingTexts.push(t.slice(0, 80));
  }

  return {
    duplicate_ids: [...duplicateIds],
    overlapping_texts: overlappingTexts,
  };
}

export interface DirectionEvaluationReport {
  benchmark_name: string;
  dataset_status: DirectionBenchmarkDataset["status"];
  split: "dev" | "heldout";
  total_items: number;
  correct_items: number;
  overall_accuracy: number | null;
  by_challenge_tag: Record<
    string,
    { total: number; correct: number; accuracy: number | null }
  >;
  confusion_matrix: Record<DirectionLabel, Record<DirectionLabel, number>>;
  inter_annotator: {
    distinct_reviewers: number;
    paired_items: number;
    observed_agreement: number | null;
    expected_agreement: number | null;
    kappa: number | null;
  };
  leakage: DirectionSplitLeakage;
  thresholds: DirectionAcceptanceThresholds;
  gates: {
    human_annotation_ready: boolean;
    leakage_free: boolean;
    overall_accuracy_pass: boolean | null;
    negation_accuracy_pass: boolean | null;
    hedging_accuracy_pass: boolean | null;
    failed_policy_accuracy_pass: boolean | null;
    kappa_pass: boolean | null;
  };
}

export function evaluateDirectionBenchmark(
  dataset: DirectionBenchmarkDataset,
  predict: (item: DirectionBenchmarkItem) => DirectionLabel,
  split: "dev" | "heldout" = "heldout"
): DirectionEvaluationReport {
  const leakage = detectDirectionSplitLeakage(dataset.items);
  const subset = dataset.items.filter((i) => i.split === split);
  const thresholds = dataset.thresholds ?? DIRECTION_BENCHMARK_THRESHOLDS;

  const confusion: Record<DirectionLabel, Record<DirectionLabel, number>> = {
    positive: { positive: 0, negative: 0, neutral: 0 },
    negative: { positive: 0, negative: 0, neutral: 0 },
    neutral: { positive: 0, negative: 0, neutral: 0 },
  };

  const byTag: Record<string, { total: number; correct: number; accuracy: number | null }> = {};
  const reviewerIds = new Set<string>();
  const pairedLabels: Array<[DirectionLabel, DirectionLabel]> = [];
  let correct = 0;

  for (const item of subset) {
    const predicted = predict(item);
    confusion[item.gold_direction][predicted] += 1;
    const isHit = predicted === item.gold_direction;
    if (isHit) correct += 1;

    if (!byTag[item.challenge_tag]) {
      byTag[item.challenge_tag] = { total: 0, correct: 0, accuracy: null };
    }
    byTag[item.challenge_tag].total += 1;
    if (isHit) byTag[item.challenge_tag].correct += 1;

    const distinctItemReviews: DirectionAnnotatorReview[] = [];
    const seenOnItem = new Set<string>();
    for (const r of item.reviews ?? []) {
      const id = r.reviewer_id?.trim();
      if (!id || seenOnItem.has(id)) continue;
      seenOnItem.add(id);
      reviewerIds.add(id);
      distinctItemReviews.push(r);
    }
    if (distinctItemReviews.length >= 2) {
      pairedLabels.push([
        distinctItemReviews[0].direction,
        distinctItemReviews[1].direction,
      ]);
    }
  }

  for (const stats of Object.values(byTag)) {
    stats.accuracy =
      stats.total > 0 ? Number((stats.correct / stats.total).toFixed(4)) : null;
  }

  const overallAccuracy =
    subset.length > 0 ? Number((correct / subset.length).toFixed(4)) : null;
  const ia = computeCohensKappa(pairedLabels);

  const humanAnnotationReady =
    dataset.status !== "protocol_template_awaiting_human_annotation" &&
    reviewerIds.size >= thresholds.min_paired_reviewers &&
    subset.length > 0 &&
    pairedLabels.length === subset.length;

  const leakageFree =
    leakage.duplicate_ids.length === 0 && leakage.overlapping_texts.length === 0;

  const tagPass = (tag: DirectionChallengeTag, min: number): boolean | null => {
    const entry = byTag[tag];
    if (!entry || entry.accuracy === null) return null;
    return entry.accuracy >= min;
  };

  return {
    benchmark_name: dataset.benchmark_name,
    dataset_status: dataset.status,
    split,
    total_items: subset.length,
    correct_items: correct,
    overall_accuracy: overallAccuracy,
    by_challenge_tag: byTag,
    confusion_matrix: confusion,
    inter_annotator: {
      distinct_reviewers: reviewerIds.size,
      paired_items: ia.pair_count,
      observed_agreement: ia.observed_agreement,
      expected_agreement: ia.expected_agreement,
      kappa: ia.kappa,
    },
    leakage,
    thresholds,
    gates: {
      human_annotation_ready: humanAnnotationReady,
      leakage_free: leakageFree,
      overall_accuracy_pass:
        overallAccuracy === null ? null : overallAccuracy >= thresholds.min_overall_accuracy,
      negation_accuracy_pass: tagPass("negation", thresholds.min_negation_accuracy),
      hedging_accuracy_pass: tagPass("hedging", thresholds.min_hedging_accuracy),
      failed_policy_accuracy_pass: tagPass(
        "failed_policy_proposal",
        thresholds.min_failed_policy_accuracy
      ),
      kappa_pass: ia.kappa === null ? null : ia.kappa >= thresholds.min_inter_annotator_kappa,
    },
  };
}
