import {
  recomputeTrendReportSha256,
  type DvlTrendReportV1,
} from "./dvlTrends.ts";

export const D5_REQUIRED_MIN_PAIRED_REVIEWERS = 2;
export const D5_REQUIRED_MIN_KAPPA = 0.7;
export const D5_REQUIRED_MIN_ACCURACY = 0.8;

export type D5GateBlockerCode =
  | "DIRECTION_BENCHMARK_UNVALIDATED"
  | "TREND_REPORT_INSUFFICIENT_DATA"
  | "TREND_REPORT_HASH_MISMATCH";

export interface DirectionBenchmarkGateSummary {
  paired_reviewers: number;
  inter_annotator_kappa: number | null;
  overall_accuracy: number | null;
  split_leakage?: boolean;
}

export interface D5GateResult {
  allowed: boolean;
  validation_gate_status: "validated" | "unvalidated_what_if" | "blocked";
  blockers: D5GateBlockerCode[];
  reasons: string[];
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

export function isDirectionBenchmarkValidated(
  summary: DirectionBenchmarkGateSummary | null | undefined
): { valid: boolean; reason: string | null } {
  if (!summary) {
    return {
      valid: false,
      reason: "Direction benchmark summary is missing (human validation required).",
    };
  }
  if (summary.split_leakage === true) {
    return {
      valid: false,
      reason: "Direction benchmark reports train/heldout split leakage.",
    };
  }
  if (!Number.isFinite(summary.paired_reviewers) || summary.paired_reviewers < D5_REQUIRED_MIN_PAIRED_REVIEWERS) {
    return {
      valid: false,
      reason: `Direction benchmark has ${summary.paired_reviewers ?? 0} paired reviewers (requires >= ${D5_REQUIRED_MIN_PAIRED_REVIEWERS}).`,
    };
  }
  if (summary.inter_annotator_kappa === null || !Number.isFinite(summary.inter_annotator_kappa) || summary.inter_annotator_kappa < D5_REQUIRED_MIN_KAPPA) {
    return {
      valid: false,
      reason: `Inter-annotator kappa ${summary.inter_annotator_kappa} is below threshold ${D5_REQUIRED_MIN_KAPPA}.`,
    };
  }
  if (summary.overall_accuracy === null || !Number.isFinite(summary.overall_accuracy) || summary.overall_accuracy < D5_REQUIRED_MIN_ACCURACY) {
    return {
      valid: false,
      reason: `Direction accuracy ${summary.overall_accuracy} is below threshold ${D5_REQUIRED_MIN_ACCURACY}.`,
    };
  }
  return { valid: true, reason: null };
}

/**
 * Enforces DVL Milestone D5 prerequisites:
 * 1. Trend report hash must match canonical recomputation.
 * 2. Trend report must satisfy D4's >= 12 comparable complete weeks gate.
 * 3. Human direction benchmark must pass thresholds unless allowUnvalidatedWhatIf=true.
 */
export function evaluateD5Gate(input: {
  trendReport: DvlTrendReportV1;
  benchmarkSummary?: DirectionBenchmarkGateSummary | null;
  allowUnvalidatedWhatIf?: boolean;
}): D5GateResult {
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

  const bench = isDirectionBenchmarkValidated(input.benchmarkSummary);
  if (!bench.valid) {
    if (input.allowUnvalidatedWhatIf === true) {
      if (blockers.length > 0) {
        return {
          allowed: false,
          validation_gate_status: "blocked",
          blockers,
          reasons,
        };
      }
      return {
        allowed: true,
        validation_gate_status: "unvalidated_what_if",
        blockers: [],
        reasons: [
          `Running in explicit what-if mode: ${bench.reason ?? "classifier unvalidated"}`,
        ],
      };
    }
    blockers.push("DIRECTION_BENCHMARK_UNVALIDATED");
    reasons.push(bench.reason ?? "Direction benchmark is unvalidated.");
  }

  if (blockers.length > 0) {
    return {
      allowed: false,
      validation_gate_status: "blocked",
      blockers,
      reasons,
    };
  }

  return {
    allowed: true,
    validation_gate_status: "validated",
    blockers: [],
    reasons: [],
  };
}

export function assertD5GateAllowed(input: {
  trendReport: DvlTrendReportV1;
  benchmarkSummary?: DirectionBenchmarkGateSummary | null;
  allowUnvalidatedWhatIf?: boolean;
}): "validated" | "unvalidated_what_if" {
  const res = evaluateD5Gate(input);
  if (!res.allowed) {
    throw new D5GateError(res.blockers[0], res.reasons.join(" "), res.blockers);
  }
  return res.validation_gate_status as "validated" | "unvalidated_what_if";
}
