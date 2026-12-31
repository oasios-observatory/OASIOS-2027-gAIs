import { DIRECTION_BENCHMARK_THRESHOLDS } from "./directionBenchmark.ts";
import {
  verifyDirectionBenchmarkArtifact,
  type DirectionBenchmarkPredictor,
  type DirectionBenchmarkVerificationResult,
} from "./directionBenchmarkArtifact.ts";
import {
  recomputeTrendReportSha256,
  type DvlTrendReportV1,
} from "./dvlTrends.ts";

export const D5_REQUIRED_MIN_PAIRED_REVIEWERS = DIRECTION_BENCHMARK_THRESHOLDS.min_paired_reviewers;
export const D5_REQUIRED_MIN_KAPPA = DIRECTION_BENCHMARK_THRESHOLDS.min_inter_annotator_kappa;
export const D5_REQUIRED_MIN_ACCURACY = DIRECTION_BENCHMARK_THRESHOLDS.min_overall_accuracy;

export type D5GateBlockerCode =
  | "DIRECTION_BENCHMARK_UNVALIDATED"
  | "DIRECTION_BENCHMARK_ARTIFACT_INVALID"
  | "DIRECTION_BENCHMARK_HASH_MISMATCH"
  | "TREND_REPORT_INSUFFICIENT_DATA"
  | "TREND_REPORT_HASH_MISMATCH";

export interface DirectionBenchmarkGateSummary {
  paired_reviewers: number;
  inter_annotator_kappa: number | null;
  overall_accuracy: number | null;
  split_leakage?: boolean;
  dataset_sha256?: string;
  report_sha256?: string;
  predictor_version?: string;
}

export interface D5GateInput {
  trendReport: DvlTrendReportV1;
  benchmarkSummary?: DirectionBenchmarkGateSummary | null;
  benchmarkDataset?: unknown;
  benchmarkVerification?: DirectionBenchmarkVerificationResult | null;
  benchmarkPredictor?: DirectionBenchmarkPredictor;
  benchmarkPredictorVersion?: string;
  allowUnvalidatedWhatIf?: boolean;
}

export interface D5GateResult {
  allowed: boolean;
  validation_gate_status: "validated" | "unvalidated_what_if" | "blocked";
  blockers: D5GateBlockerCode[];
  reasons: string[];
  benchmark_verification: DirectionBenchmarkVerificationResult | null;
}

export class D5GateError extends Error {
  readonly code: D5GateBlockerCode;
  readonly blockers: D5GateBlockerCode[];

  constructor(code: D5GateBlockerCode, message: string, blockers: D5GateBlockerCode[]) {
    super(message);
    this.name = "D5GateError";
    this.code = code;
    this.blockers = blockers;
  }
}

/**
 * Checks whether a direction benchmark is backed by a verified artifact evaluation.
 * Bare caller-supplied summary numbers without a verified dataset artifact always fail closed.
 */
export function isDirectionBenchmarkValidated(
  summary: DirectionBenchmarkGateSummary | null | undefined,
  verification?: DirectionBenchmarkVerificationResult | null,
): { valid: boolean; code: D5GateBlockerCode | null; reason: string | null } {
  if (verification) {
    if (verification.valid) {
      return { valid: true, code: null, reason: null };
    }
    return {
      valid: false,
      code: verification.code ?? "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: verification.reason ?? "Direction benchmark artifact failed verification.",
    };
  }
  if (!summary) {
    return {
      valid: false,
      code: "DIRECTION_BENCHMARK_UNVALIDATED",
      reason: "Direction benchmark dataset artifact is missing (human validation required).",
    };
  }
  return {
    valid: false,
    code: "DIRECTION_BENCHMARK_UNVALIDATED",
    reason:
      "Self-declared direction benchmark summary has no verified oasios-direction-benchmark-v1 dataset artifact (cannot unlock validated D5 generation).",
  };
}

/**
 * Enforces DVL Milestone D5 prerequisites:
 * 1. Trend report hash must match canonical recomputation.
 * 2. Trend report must satisfy D4's >= 12 comparable complete weeks gate.
 * 3. Human direction benchmark must be verified against a frozen, dual-annotated
 *    oasios-direction-benchmark-v1 dataset artifact (all overall + challenge-tag
 *    thresholds, kappa, and zero split leakage recomputed server-side) unless
 *    allowUnvalidatedWhatIf=true.
 */
export function evaluateD5Gate(input: D5GateInput): D5GateResult {
  const blockers: D5GateBlockerCode[] = [];
  const reasons: string[] = [];

  const expectedSha = recomputeTrendReportSha256(input.trendReport);
  if (expectedSha !== input.trendReport.trend_sha256) {
    blockers.push("TREND_REPORT_HASH_MISMATCH");
    reasons.push(
      `Trend report SHA-256 mismatch (stored=${input.trendReport.trend_sha256}, recomputed=${expectedSha}).`
    );
  }

  if (input.trendReport.status !== "ok" || input.trendReport.velocity === null) {
    blockers.push("TREND_REPORT_INSUFFICIENT_DATA");
    reasons.push(
      `Trend report status is "${input.trendReport.status}" (${input.trendReport.comparable_weeks}/${input.trendReport.required_weeks} comparable weeks).`
    );
  }

  let benchmarkVerification: DirectionBenchmarkVerificationResult | null =
    input.benchmarkVerification ?? null;

  if (input.benchmarkDataset !== undefined) {
    benchmarkVerification = verifyDirectionBenchmarkArtifact({
      dataset: input.benchmarkDataset,
      storedSummary: input.benchmarkSummary ?? undefined,
      predict: input.benchmarkPredictor,
      predictorVersion: input.benchmarkPredictorVersion,
      split: "heldout",
    });
  }

  const bench = isDirectionBenchmarkValidated(input.benchmarkSummary, benchmarkVerification);
  if (!bench.valid) {
    if (input.allowUnvalidatedWhatIf === true) {
      if (blockers.length > 0) {
        return {
          allowed: false,
          validation_gate_status: "blocked",
          blockers,
          reasons,
          benchmark_verification: benchmarkVerification,
        };
      }
      return {
        allowed: true,
        validation_gate_status: "unvalidated_what_if",
        blockers: [],
        reasons: [
          `Running in explicit what-if mode: ${bench.reason ?? "classifier unvalidated"}`,
        ],
        benchmark_verification: benchmarkVerification,
      };
    }
    blockers.push(bench.code ?? "DIRECTION_BENCHMARK_UNVALIDATED");
    reasons.push(bench.reason ?? "Direction benchmark is unvalidated.");
  }

  if (blockers.length > 0) {
    return {
      allowed: false,
      validation_gate_status: "blocked",
      blockers,
      reasons,
      benchmark_verification: benchmarkVerification,
    };
  }

  return {
    allowed: true,
    validation_gate_status: "validated",
    blockers: [],
    reasons: [],
    benchmark_verification: benchmarkVerification,
  };
}

export function assertD5GateAllowed(
  input: D5GateInput,
): {
  validation_gate_status: "validated" | "unvalidated_what_if";
  benchmark_verification: DirectionBenchmarkVerificationResult | null;
} {
  const res = evaluateD5Gate(input);
  if (!res.allowed) {
    throw new D5GateError(res.blockers[0], res.reasons.join(" "), res.blockers);
  }
  return {
    validation_gate_status: res.validation_gate_status as "validated" | "unvalidated_what_if",
    benchmark_verification: res.benchmark_verification,
  };
}
