import crypto from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  DIRECTION_BENCHMARK_THRESHOLDS,
  evaluateDirectionBenchmark,
  type DirectionAcceptanceThresholds,
  type DirectionBenchmarkDataset,
  type DirectionBenchmarkItem,
  type DirectionChallengeTag,
  type DirectionEvaluationReport,
  type DirectionLabel,
} from "./directionBenchmark.ts";
import { extractSignalDirectionProfile } from "./signalEngine.ts";

export const DIRECTION_BENCHMARK_DATASET_SCHEMA = "oasios-direction-benchmark-v1";
export const DIRECTION_BENCHMARK_SUMMARY_SCHEMA = "dvl-direction-benchmark-summary-v1";
export const DIRECTION_PREDICTOR_VERSION = "signal-engine-direction-v1";
export const MAX_DIRECTION_BENCHMARK_ITEMS = 5_000;
export const MAX_DIRECTION_BENCHMARK_REVIEWS_PER_ITEM = 20;

const VALID_STATUSES = new Set<DirectionBenchmarkDataset["status"]>([
  "protocol_template_awaiting_human_annotation",
  "development",
  "frozen_heldout",
]);
const VALID_SPLITS = new Set<DirectionBenchmarkItem["split"]>(["dev", "heldout"]);
const VALID_LABELS = new Set<DirectionLabel>(["positive", "negative", "neutral"]);
const VALID_TAGS = new Set<DirectionChallengeTag>([
  "affirmation",
  "negation",
  "hedging",
  "failed_policy_proposal",
  "mixed",
]);

export type DirectionBenchmarkVerificationErrorCode =
  | "DIRECTION_BENCHMARK_ARTIFACT_INVALID"
  | "DIRECTION_BENCHMARK_HASH_MISMATCH"
  | "DIRECTION_BENCHMARK_UNVALIDATED";

export type DirectionBenchmarkPredictor = (item: DirectionBenchmarkItem) => DirectionLabel;

export interface VerifiedDirectionBenchmarkSummary {
  schema_version: typeof DIRECTION_BENCHMARK_SUMMARY_SCHEMA;
  paired_reviewers: number;
  inter_annotator_kappa: number | null;
  overall_accuracy: number | null;
  split_leakage: boolean;
  dataset_schema_version: typeof DIRECTION_BENCHMARK_DATASET_SCHEMA;
  dataset_status: DirectionBenchmarkDataset["status"];
  benchmark_name: string;
  split: "dev" | "heldout";
  dataset_sha256: string;
  report_sha256: string;
  predictor_version: string;
  total_items: number;
  correct_items: number;
  paired_items: number;
  by_challenge_tag: Record<
    string,
    { total: number; correct: number; accuracy: number | null }
  >;
  gates: DirectionEvaluationReport["gates"];
  thresholds: DirectionAcceptanceThresholds;
}

export interface DirectionBenchmarkVerificationResult {
  valid: boolean;
  code: DirectionBenchmarkVerificationErrorCode | null;
  reason: string | null;
  dataset_sha256: string | null;
  report_sha256: string | null;
  predictor_version: string;
  report: DirectionEvaluationReport | null;
  summary: VerifiedDirectionBenchmarkSummary | null;
}

export function defaultDirectionBenchmarkPredictor(item: DirectionBenchmarkItem): DirectionLabel {
  const profile = extractSignalDirectionProfile(
    item.title,
    item.content,
    "general_weak_signal",
    item.source_name,
  );
  const predicted = profile.dimensions[item.parameter_dimension]?.direction ?? "neutral";
  return VALID_LABELS.has(predicted) ? predicted : "neutral";
}

function sha256Canonical(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLen;
}

function effectiveThresholds(
  datasetThresholds: DirectionAcceptanceThresholds,
): DirectionAcceptanceThresholds {
  // Never allow a dataset artifact to lower the frozen acceptance bar.
  return {
    min_overall_accuracy: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_overall_accuracy,
      datasetThresholds.min_overall_accuracy,
    ),
    min_negation_accuracy: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_negation_accuracy,
      datasetThresholds.min_negation_accuracy,
    ),
    min_hedging_accuracy: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_hedging_accuracy,
      datasetThresholds.min_hedging_accuracy,
    ),
    min_failed_policy_accuracy: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_failed_policy_accuracy,
      datasetThresholds.min_failed_policy_accuracy,
    ),
    min_inter_annotator_kappa: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_inter_annotator_kappa,
      datasetThresholds.min_inter_annotator_kappa,
    ),
    min_paired_reviewers: Math.max(
      DIRECTION_BENCHMARK_THRESHOLDS.min_paired_reviewers,
      Math.trunc(datasetThresholds.min_paired_reviewers),
    ),
  };
}

function validateThresholds(
  raw: unknown,
): { valid: true; thresholds: DirectionAcceptanceThresholds } | { valid: false; reason: string } {
  if (raw === undefined) {
    return { valid: true, thresholds: { ...DIRECTION_BENCHMARK_THRESHOLDS } };
  }
  if (!isPlainRecord(raw)) {
    return { valid: false, reason: "Direction benchmark thresholds must be an object." };
  }
  const checkUnit = (key: keyof DirectionAcceptanceThresholds, min: number, max: number): number | null => {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return null;
    return v;
  };
  const minOverall = checkUnit("min_overall_accuracy", 0, 1);
  const minNegation = checkUnit("min_negation_accuracy", 0, 1);
  const minHedging = checkUnit("min_hedging_accuracy", 0, 1);
  const minFailedPolicy = checkUnit("min_failed_policy_accuracy", 0, 1);
  const minKappa = checkUnit("min_inter_annotator_kappa", -1, 1);
  const minReviewers = checkUnit("min_paired_reviewers", 1, 100);
  if (
    minOverall === null ||
    minNegation === null ||
    minHedging === null ||
    minFailedPolicy === null ||
    minKappa === null ||
    minReviewers === null
  ) {
    return { valid: false, reason: "Direction benchmark thresholds contain missing or out-of-range values." };
  }
  return {
    valid: true,
    thresholds: {
      min_overall_accuracy: minOverall,
      min_negation_accuracy: minNegation,
      min_hedging_accuracy: minHedging,
      min_failed_policy_accuracy: minFailedPolicy,
      min_inter_annotator_kappa: minKappa,
      min_paired_reviewers: Math.trunc(minReviewers),
    },
  };
}

export function validateDirectionBenchmarkDataset(
  raw: unknown,
): { valid: true; dataset: DirectionBenchmarkDataset } | { valid: false; reason: string } {
  if (!isPlainRecord(raw)) {
    return { valid: false, reason: "Direction benchmark dataset must be a JSON object." };
  }
  if (raw.schema_version !== DIRECTION_BENCHMARK_DATASET_SCHEMA) {
    return {
      valid: false,
      reason: `Expected schema_version "${DIRECTION_BENCHMARK_DATASET_SCHEMA}".`,
    };
  }
  if (!isNonEmptyString(raw.benchmark_name, 160)) {
    return { valid: false, reason: "Direction benchmark benchmark_name must be a non-empty string." };
  }
  if (typeof raw.description !== "string" || raw.description.length > 2_000) {
    return { valid: false, reason: "Direction benchmark description must be a string." };
  }
  if (typeof raw.status !== "string" || !VALID_STATUSES.has(raw.status as DirectionBenchmarkDataset["status"])) {
    return {
      valid: false,
      reason: "Direction benchmark status must be protocol_template_awaiting_human_annotation, development, or frozen_heldout.",
    };
  }
  const thresholdsRes = validateThresholds(raw.thresholds);
  if (!thresholdsRes.valid) return thresholdsRes;

  if (!Array.isArray(raw.items) || raw.items.length === 0) {
    return { valid: false, reason: "Direction benchmark items must be a non-empty array." };
  }
  if (raw.items.length > MAX_DIRECTION_BENCHMARK_ITEMS) {
    return {
      valid: false,
      reason: `Direction benchmark exceeds maximum item count (${MAX_DIRECTION_BENCHMARK_ITEMS}).`,
    };
  }

  const normalizedItems: DirectionBenchmarkItem[] = [];
  for (let i = 0; i < raw.items.length; i++) {
    const entry = raw.items[i];
    if (!isPlainRecord(entry)) {
      return { valid: false, reason: `Benchmark item [${i}] must be an object.` };
    }
    if (!isNonEmptyString(entry.id, 120)) {
      return { valid: false, reason: `Benchmark item [${i}] has invalid id.` };
    }
    if (!isNonEmptyString(entry.title, 500)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid title.` };
    }
    if (!isNonEmptyString(entry.content, 10_000)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid content.` };
    }
    if (!isNonEmptyString(entry.source_name, 200)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid source_name.` };
    }
    if (!isNonEmptyString(entry.parameter_dimension, 120)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid parameter_dimension.` };
    }
    if (typeof entry.split !== "string" || !VALID_SPLITS.has(entry.split as DirectionBenchmarkItem["split"])) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid split.` };
    }
    if (
      typeof entry.challenge_tag !== "string" ||
      !VALID_TAGS.has(entry.challenge_tag as DirectionChallengeTag)
    ) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid challenge_tag.` };
    }
    if (typeof entry.gold_direction !== "string" || !VALID_LABELS.has(entry.gold_direction as DirectionLabel)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid gold_direction.` };
    }
    if (!Array.isArray(entry.reviews)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" reviews must be an array.` };
    }
    if (entry.reviews.length > MAX_DIRECTION_BENCHMARK_REVIEWS_PER_ITEM) {
      return {
        valid: false,
        reason: `Benchmark item "${entry.id}" exceeds maximum reviews (${MAX_DIRECTION_BENCHMARK_REVIEWS_PER_ITEM}).`,
      };
    }

    const reviews = [];
    for (let rIdx = 0; rIdx < entry.reviews.length; rIdx++) {
      const r = entry.reviews[rIdx];
      if (!isPlainRecord(r)) {
        return { valid: false, reason: `Benchmark item "${entry.id}" review [${rIdx}] must be an object.` };
      }
      if (!isNonEmptyString(r.reviewer_id, 120)) {
        return { valid: false, reason: `Benchmark item "${entry.id}" review [${rIdx}] has invalid reviewer_id.` };
      }
      if (typeof r.direction !== "string" || !VALID_LABELS.has(r.direction as DirectionLabel)) {
        return { valid: false, reason: `Benchmark item "${entry.id}" review [${rIdx}] has invalid direction.` };
      }
      if (r.notes !== undefined && (typeof r.notes !== "string" || r.notes.length > 2_000)) {
        return { valid: false, reason: `Benchmark item "${entry.id}" review [${rIdx}] has invalid notes.` };
      }
      reviews.push({
        reviewer_id: r.reviewer_id.trim(),
        direction: r.direction as DirectionLabel,
        ...(r.notes !== undefined ? { notes: r.notes } : {}),
      });
    }

    if (entry.source_url !== undefined && (typeof entry.source_url !== "string" || entry.source_url.length > 1_000)) {
      return { valid: false, reason: `Benchmark item "${entry.id}" has invalid source_url.` };
    }

    normalizedItems.push({
      id: entry.id.trim(),
      title: entry.title,
      content: entry.content,
      source_name: entry.source_name,
      parameter_dimension: entry.parameter_dimension,
      split: entry.split as DirectionBenchmarkItem["split"],
      challenge_tag: entry.challenge_tag as DirectionChallengeTag,
      gold_direction: entry.gold_direction as DirectionLabel,
      reviews,
      ...(entry.source_url !== undefined ? { source_url: entry.source_url } : {}),
    });
  }

  return {
    valid: true,
    dataset: {
      schema_version: DIRECTION_BENCHMARK_DATASET_SCHEMA,
      benchmark_name: raw.benchmark_name.trim(),
      status: raw.status as DirectionBenchmarkDataset["status"],
      description: raw.description,
      thresholds: thresholdsRes.thresholds,
      items: normalizedItems,
    },
  };
}

export function computeDirectionDatasetSha256(dataset: DirectionBenchmarkDataset): string {
  return sha256Canonical(dataset);
}

export function computeDirectionReportSha256(input: {
  dataset_sha256: string;
  predictor_version: string;
  report: DirectionEvaluationReport;
}): string {
  return sha256Canonical({
    dataset_sha256: input.dataset_sha256,
    predictor_version: input.predictor_version,
    report: input.report,
  });
}

function numbersEqual(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  return Math.abs(a - b) <= 1e-6;
}

function buildSummaryFromReport(input: {
  dataset: DirectionBenchmarkDataset;
  datasetSha256: string;
  reportSha256: string;
  predictorVersion: string;
  report: DirectionEvaluationReport;
}): VerifiedDirectionBenchmarkSummary {
  return {
    schema_version: DIRECTION_BENCHMARK_SUMMARY_SCHEMA,
    paired_reviewers: input.report.inter_annotator.distinct_reviewers,
    inter_annotator_kappa: input.report.inter_annotator.kappa,
    overall_accuracy: input.report.overall_accuracy,
    split_leakage: !input.report.gates.leakage_free,
    dataset_schema_version: DIRECTION_BENCHMARK_DATASET_SCHEMA,
    dataset_status: input.dataset.status,
    benchmark_name: input.dataset.benchmark_name,
    split: input.report.split,
    dataset_sha256: input.datasetSha256,
    report_sha256: input.reportSha256,
    predictor_version: input.predictorVersion,
    total_items: input.report.total_items,
    correct_items: input.report.correct_items,
    paired_items: input.report.inter_annotator.paired_items,
    by_challenge_tag: input.report.by_challenge_tag,
    gates: input.report.gates,
    thresholds: input.report.thresholds,
  };
}

function checkSummaryMatchesRecomputed(
  stored: Record<string, unknown>,
  recomputed: VerifiedDirectionBenchmarkSummary,
): string | null {
  if (
    stored.dataset_sha256 !== undefined &&
    stored.dataset_sha256 !== recomputed.dataset_sha256
  ) {
    return `Stored benchmark dataset_sha256 does not match dataset artifact (stored=${String(stored.dataset_sha256)}, recomputed=${recomputed.dataset_sha256}).`;
  }
  if (
    stored.report_sha256 !== undefined &&
    stored.report_sha256 !== recomputed.report_sha256
  ) {
    return `Stored benchmark report_sha256 does not match recomputed evaluation (stored=${String(stored.report_sha256)}, recomputed=${recomputed.report_sha256}).`;
  }
  if (
    stored.predictor_version !== undefined &&
    stored.predictor_version !== recomputed.predictor_version
  ) {
    return `Stored benchmark predictor_version "${String(stored.predictor_version)}" does not match "${recomputed.predictor_version}".`;
  }
  if (
    stored.dataset_status !== undefined &&
    stored.dataset_status !== recomputed.dataset_status
  ) {
    return `Stored benchmark dataset_status "${String(stored.dataset_status)}" does not match "${recomputed.dataset_status}".`;
  }
  if (
    stored.paired_reviewers !== recomputed.paired_reviewers
  ) {
    return `Stored paired_reviewers (${String(stored.paired_reviewers)}) does not match recomputed value (${recomputed.paired_reviewers}).`;
  }
  if (
    !numbersEqual(
      stored.inter_annotator_kappa as number | null | undefined,
      recomputed.inter_annotator_kappa,
    )
  ) {
    return `Stored inter_annotator_kappa (${String(stored.inter_annotator_kappa)}) does not match recomputed value (${String(recomputed.inter_annotator_kappa)}).`;
  }
  if (
    !numbersEqual(
      stored.overall_accuracy as number | null | undefined,
      recomputed.overall_accuracy,
    )
  ) {
    return `Stored overall_accuracy (${String(stored.overall_accuracy)}) does not match recomputed value (${String(recomputed.overall_accuracy)}).`;
  }
  if (
    stored.split_leakage !== undefined &&
    Boolean(stored.split_leakage) !== recomputed.split_leakage
  ) {
    return `Stored split_leakage (${String(stored.split_leakage)}) does not match recomputed value (${String(recomputed.split_leakage)}).`;
  }
  if (stored.by_challenge_tag !== undefined) {
    if (!isPlainRecord(stored.by_challenge_tag)) {
      return "Stored by_challenge_tag does not match recomputed evaluation.";
    }
    if (canonicalJson(stored.by_challenge_tag) !== canonicalJson(recomputed.by_challenge_tag)) {
      return "Stored by_challenge_tag does not match recomputed evaluation.";
    }
  }
  if (stored.gates !== undefined) {
    if (!isPlainRecord(stored.gates)) {
      return "Stored gates do not match recomputed evaluation.";
    }
    if (canonicalJson(stored.gates) !== canonicalJson(recomputed.gates)) {
      return "Stored gates do not match recomputed evaluation.";
    }
  }
  if (
    stored.dataset_schema_version !== undefined &&
    stored.dataset_schema_version !== recomputed.dataset_schema_version
  ) {
    return `Stored dataset_schema_version "${String(stored.dataset_schema_version)}" does not match "${recomputed.dataset_schema_version}".`;
  }
  if (
    stored.benchmark_name !== undefined &&
    stored.benchmark_name !== recomputed.benchmark_name
  ) {
    return `Stored benchmark_name "${String(stored.benchmark_name)}" does not match "${recomputed.benchmark_name}".`;
  }
  if (stored.split !== undefined && stored.split !== recomputed.split) {
    return `Stored split "${String(stored.split)}" does not match "${recomputed.split}".`;
  }
  if (stored.total_items !== undefined && stored.total_items !== recomputed.total_items) {
    return `Stored total_items (${String(stored.total_items)}) does not match recomputed value (${recomputed.total_items}).`;
  }
  if (stored.correct_items !== undefined && stored.correct_items !== recomputed.correct_items) {
    return `Stored correct_items (${String(stored.correct_items)}) does not match recomputed value (${recomputed.correct_items}).`;
  }
  if (stored.paired_items !== undefined && stored.paired_items !== recomputed.paired_items) {
    return `Stored paired_items (${String(stored.paired_items)}) does not match recomputed value (${recomputed.paired_items}).`;
  }
  if (stored.thresholds !== undefined) {
    if (!isPlainRecord(stored.thresholds)) {
      return "Stored thresholds do not match recomputed evaluation.";
    }
    if (canonicalJson(stored.thresholds) !== canonicalJson(recomputed.thresholds)) {
      return "Stored thresholds do not match recomputed evaluation.";
    }
  }
  return null;
}

export function verifyDirectionBenchmarkArtifact(input: {
  dataset: unknown;
  storedSummary?: unknown;
  predict?: DirectionBenchmarkPredictor;
  predictorVersion?: string;
  split?: "dev" | "heldout";
}): DirectionBenchmarkVerificationResult {
  const predictorVersion = input.predictorVersion ?? DIRECTION_PREDICTOR_VERSION;
  const split = input.split ?? "heldout";

  if (input.dataset === null || input.dataset === undefined) {
    return {
      valid: false,
      code: input.storedSummary ? "DIRECTION_BENCHMARK_ARTIFACT_INVALID" : "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: input.storedSummary
        ? "Direction benchmark summary has no backing oasios-direction-benchmark-v1 dataset artifact (self-declared summaries cannot unlock validated D5 generation)."
        : "Direction benchmark dataset artifact is missing (human validation required).",
      dataset_sha256: null,
      report_sha256: null,
      predictor_version: predictorVersion,
      report: null,
      summary: null,
    };
  }

  const parsed = validateDirectionBenchmarkDataset(input.dataset);
  if (!parsed.valid) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_ARTIFACT_INVALID",
      reason: parsed.reason,
      dataset_sha256: null,
      report_sha256: null,
      predictor_version: predictorVersion,
      report: null,
      summary: null,
    };
  }

  const dataset = parsed.dataset;
  const datasetSha256 = computeDirectionDatasetSha256(dataset);
  const enforcedThresholds = effectiveThresholds(dataset.thresholds);
  const datasetForEval: DirectionBenchmarkDataset = {
    ...dataset,
    thresholds: enforcedThresholds,
  };
  const predict = input.predict ?? defaultDirectionBenchmarkPredictor;
  const report = evaluateDirectionBenchmark(datasetForEval, predict, split);
  const reportSha256 = computeDirectionReportSha256({
    dataset_sha256: datasetSha256,
    predictor_version: predictorVersion,
    report,
  });
  const summary = buildSummaryFromReport({
    dataset,
    datasetSha256,
    reportSha256,
    predictorVersion,
    report,
  });

  if (input.storedSummary !== undefined && input.storedSummary !== null) {
    if (!isPlainRecord(input.storedSummary)) {
      return {
        valid: false,
        code: "DIRECTION_BENCHMARK_HASH_MISMATCH",
        reason: "Stored direction benchmark summary must be an object matching the dataset artifact.",
        dataset_sha256: datasetSha256,
        report_sha256: reportSha256,
        predictor_version: predictorVersion,
        report,
        summary,
      };
    }
    const mismatch = checkSummaryMatchesRecomputed(input.storedSummary, summary);
    if (mismatch) {
      return {
        valid: false,
        code: "DIRECTION_BENCHMARK_HASH_MISMATCH",
        reason: mismatch,
        dataset_sha256: datasetSha256,
        report_sha256: reportSha256,
        predictor_version: predictorVersion,
        report,
        summary,
      };
    }
    // Also require stored summaries used for validation to explicitly carry both SHA-256 digests.
    if (
      typeof input.storedSummary.dataset_sha256 !== "string" ||
      typeof input.storedSummary.report_sha256 !== "string"
    ) {
      return {
        valid: false,
        code: "DIRECTION_BENCHMARK_HASH_MISMATCH",
        reason: "Stored direction benchmark summary is missing required dataset_sha256 or report_sha256 digest.",
        dataset_sha256: datasetSha256,
        report_sha256: reportSha256,
        predictor_version: predictorVersion,
        report,
        summary,
      };
    }
  }

  // Enforce every scientific gate for live D5 "validated" status.
  if (split !== "heldout") {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Direction benchmark split "${split}" cannot unlock validated D5 generation (requires heldout).`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (dataset.status !== "frozen_heldout") {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Direction benchmark status is "${dataset.status}" (requires "frozen_heldout").`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (!report.gates.leakage_free) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: "Direction benchmark reports duplicate IDs or dev/heldout split leakage.",
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (!report.gates.human_annotation_ready) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Direction benchmark is not fully dual-annotated (${report.inter_annotator.distinct_reviewers} distinct reviewer(s), ${report.inter_annotator.paired_items}/${report.total_items} paired heldout items; requires >= ${enforcedThresholds.min_paired_reviewers} reviewers and every item paired).`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (report.gates.kappa_pass !== true) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Inter-annotator kappa ${report.inter_annotator.kappa} is below threshold ${enforcedThresholds.min_inter_annotator_kappa}.`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (report.gates.overall_accuracy_pass !== true) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Direction accuracy ${report.overall_accuracy} is below threshold ${enforcedThresholds.min_overall_accuracy}.`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (report.gates.negation_accuracy_pass !== true) {
    const acc = report.by_challenge_tag.negation?.accuracy ?? null;
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Negation challenge accuracy ${acc} is missing or below threshold ${enforcedThresholds.min_negation_accuracy}.`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (report.gates.hedging_accuracy_pass !== true) {
    const acc = report.by_challenge_tag.hedging?.accuracy ?? null;
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Hedging challenge accuracy ${acc} is missing or below threshold ${enforcedThresholds.min_hedging_accuracy}.`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }
  if (report.gates.failed_policy_accuracy_pass !== true) {
    const acc = report.by_challenge_tag.failed_policy_proposal?.accuracy ?? null;
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: `Failed-policy challenge accuracy ${acc} is missing or below threshold ${enforcedThresholds.min_failed_policy_accuracy}.`,
      dataset_sha256: datasetSha256,
      report_sha256: reportSha256,
      predictor_version: predictorVersion,
      report,
      summary,
    };
  }

  return {
    valid: true,
    code: null,
    reason: null,
    dataset_sha256: datasetSha256,
    report_sha256: reportSha256,
    predictor_version: predictorVersion,
    report,
    summary,
  };
}
