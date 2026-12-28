import {
  getSourceGovernance,
  UNVERIFIED_SOURCE_REVIEW_STATUSES,
} from "./feedConnectors.ts";
import type { SignalRecord } from "./types.ts";

export type ReviewReasonCode =
  | "low_confidence"
  | "conflicting_direction"
  | "unverified_source"
  | "unverified_direction"
  | "quarantined_or_rejected";

export interface ReviewQueueItem {
  signal_id: string;
  title: string;
  source_name: string;
  classification: string;
  confidence_score: number;
  relevance_score: number;
  overall_polarity: string;
  reasons: ReviewReasonCode[];
  details: string[];
}

export interface ReviewQueueOptions {
  minConfidence?: number;
  requireApprovedDirection?: boolean;
  requireVerifiedSource?: boolean;
}

export interface ReviewQueueSummary {
  total_evaluated: number;
  eligible_count: number;
  queued_count: number;
  by_reason: Record<ReviewReasonCode, number>;
}

const DEFAULT_MIN_CONFIDENCE = 0.55;
const BLOCKED_SOURCE_STATUSES = new Set(["rejected", "quarantined"]);

function resolveSourceReviewStatus(signal: SignalRecord): string {
  const fromMeta =
    typeof signal.metadata?.source_review_status === "string"
      ? signal.metadata.source_review_status
      : typeof signal.metadata?.review_status === "string"
        ? signal.metadata.review_status
        : null;
  if (fromMeta) return fromMeta;
  return getSourceGovernance(signal.source_name).review_status;
}

function detectConflictingDirection(signal: SignalRecord): boolean {
  const dims = Object.values(signal.direction_profile?.dimensions ?? {});
  if (dims.length < 2) return false;
  const posDims = dims.filter((d) => d.direction === "positive");
  const negDims = dims.filter((d) => d.direction === "negative");
  if (posDims.length === 0 || negDims.length === 0) return false;

  // Same ontology section carrying opposing directions signals genuine tension needing human review
  const posSections = new Set(posDims.map((d) => d.section));
  const hasSameSectionConflict = negDims.some((d) => posSections.has(d.section));
  if (hasSameSectionConflict) return true;

  // Balanced positive & negative signals across dimensions with non-trivial strength
  const strongPos = posDims.some((d) => d.strength >= 0.45);
  const strongNeg = negDims.some((d) => d.strength >= 0.45);
  return strongPos && strongNeg && posDims.length === negDims.length;
}

/**
 * Evaluates whether a signal should be routed to the human review queue before
 * it can influence evidence-based parameter updates.
 */
export function classifySignalForReview(
  signal: SignalRecord,
  options: ReviewQueueOptions = {}
): ReviewQueueItem | null {
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const requireApprovedDirection = options.requireApprovedDirection ?? false;
  const requireVerifiedSource = options.requireVerifiedSource ?? false;

  const reasons: ReviewReasonCode[] = [];
  const details: string[] = [];
  const sourceStatus = resolveSourceReviewStatus(signal);

  if (
    signal.ontology_status === "quarantined" ||
    BLOCKED_SOURCE_STATUSES.has(sourceStatus)
  ) {
    reasons.push("quarantined_or_rejected");
    details.push(
      signal.ontology_status === "quarantined"
        ? "ontology_status is 'quarantined'"
        : `source review status is '${sourceStatus}'`
    );
  }

  if (signal.confidence_score < minConfidence) {
    reasons.push("low_confidence");
    details.push(
      `confidence_score ${signal.confidence_score.toFixed(2)} < threshold ${minConfidence.toFixed(2)}`
    );
  }

  if (detectConflictingDirection(signal)) {
    reasons.push("conflicting_direction");
    details.push("opposing directional cues detected across dimensions or within same section");
  }

  if (
    requireVerifiedSource &&
    UNVERIFIED_SOURCE_REVIEW_STATUSES.has(sourceStatus)
  ) {
    reasons.push("unverified_source");
    details.push(`source review status '${sourceStatus}' awaits reviewer approval`);
  }

  if (
    requireApprovedDirection &&
    signal.direction_status === "auto_unverified"
  ) {
    reasons.push("unverified_direction");
    details.push("direction_status 'auto_unverified' awaits human confirmation");
  }

  if (reasons.length === 0) return null;

  return {
    signal_id: signal.id,
    title: signal.title,
    source_name: signal.source_name,
    classification: signal.classification,
    confidence_score: signal.confidence_score,
    relevance_score: signal.relevance_score,
    overall_polarity: signal.direction_profile?.overall_polarity ?? "neutral",
    reasons,
    details,
  };
}

export function partitionSignalsForParameters(
  signals: SignalRecord[],
  options: ReviewQueueOptions = {}
): {
  eligible: SignalRecord[];
  queued_for_review: ReviewQueueItem[];
  summary: ReviewQueueSummary;
} {
  const eligible: SignalRecord[] = [];
  const queued: ReviewQueueItem[] = [];
  const byReason: Record<ReviewReasonCode, number> = {
    low_confidence: 0,
    conflicting_direction: 0,
    unverified_source: 0,
    unverified_direction: 0,
    quarantined_or_rejected: 0,
  };

  for (const sig of signals) {
    const item = classifySignalForReview(sig, options);
    if (item) {
      queued.push(item);
      for (const r of item.reasons) byReason[r] += 1;
    } else {
      eligible.push(sig);
    }
  }

  return {
    eligible,
    queued_for_review: queued,
    summary: {
      total_evaluated: signals.length,
      eligible_count: eligible.length,
      queued_count: queued.length,
      by_reason: byReason,
    },
  };
}
