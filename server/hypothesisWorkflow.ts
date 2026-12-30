import crypto from "node:crypto";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  appendHypothesisEvent,
  readHypothesisLedger,
  type HypothesisComparator,
  type HypothesisRecord,
  type HypothesisResolutionOutcome,
} from "./hypothesisStore.ts";
import {
  validateHypothesisCandidate,
  type HypothesisCandidateDraft,
  type SignalCitationMeta,
} from "./hypothesisValidator.ts";
import { assertHypothesisOutcomeAvailable } from "./hypothesisTiming.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

function shortHash(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 8);
}

function evaluateThreshold(
  observed: number,
  comparator: HypothesisComparator,
  threshold: number | [number, number]
): boolean {
  if (comparator === "between" && Array.isArray(threshold)) {
    return observed >= threshold[0] && observed <= threshold[1];
  }
  const t = typeof threshold === "number" ? threshold : threshold[0];
  if (comparator === ">") return observed > t;
  if (comparator === ">=") return observed >= t;
  if (comparator === "<") return observed < t;
  if (comparator === "<=") return observed <= t;
  return false;
}

function readSnapshotMetric(
  metric: string,
  snapshot: WeeklySnapshotV1,
  topicMatchCounts?: Record<string, number>,
  knownCategories?: ReadonlySet<string>
): number | null {
  if (metric === "eligible_event_count") return snapshot.eligible_event_count;
  if (metric.startsWith("category_count:")) {
    const cat = metric.slice("category_count:".length);
    if (knownCategories && !knownCategories.has(cat) && !(cat in snapshot.by_category)) {
      return null;
    }
    const val = snapshot.by_category[cat];
    return Number.isFinite(val) ? val : 0;
  }
  if (metric.startsWith("category_share:")) {
    const cat = metric.slice("category_share:".length);
    if (knownCategories && !knownCategories.has(cat) && !(cat in snapshot.by_category)) {
      return null;
    }
    if (snapshot.eligible_event_count <= 0) return null;
    const val = snapshot.by_category[cat];
    return (Number.isFinite(val) ? val : 0) / snapshot.eligible_event_count;
  }
  if (metric.startsWith("topic_match_count:")) {
    const topicId = metric.slice("topic_match_count:".length);
    if (!topicMatchCounts || !Number.isFinite(topicMatchCounts[topicId])) return null;
    return topicMatchCounts[topicId];
  }
  return null;
}

function getHypothesisOrThrow(ledgerPath: string, hypothesisId: string): HypothesisRecord {
  const ledger = readHypothesisLedger(ledgerPath);
  const found = ledger.hypotheses.find((h) => h.hypothesis_id === hypothesisId);
  if (!found) throw new Error(`Hypothesis "${hypothesisId}" not found in ledger.`);
  return found;
}

export function approveHypothesis(input: {
  ledgerPath: string;
  hypothesisId: string;
  approvedBy: string;
  approvedAt?: Date;
  reason?: string;
}): HypothesisRecord {
  const rec = getHypothesisOrThrow(input.ledgerPath, input.hypothesisId);
  appendHypothesisEvent(
    input.ledgerPath,
    "approve",
    {
      hypothesis_id: rec.hypothesis_id,
      status: "approved",
      reviewed_by: input.approvedBy.trim(),
      ...(input.reason?.trim() ? { review_reason: input.reason.trim() } : {}),
    },
    input.approvedAt
  );
  return getHypothesisOrThrow(input.ledgerPath, rec.hypothesis_id);
}

export function rejectHypothesis(input: {
  ledgerPath: string;
  hypothesisId: string;
  rejectedBy: string;
  reason: string;
  rejectedAt?: Date;
}): HypothesisRecord {
  if (!input.reason.trim()) {
    throw new Error("Rejecting a hypothesis requires a non-empty reason.");
  }
  const at = input.rejectedAt ?? new Date();
  appendHypothesisEvent(
    input.ledgerPath,
    "reject",
    {
      hypothesis_id: input.hypothesisId,
      status: "rejected",
      reviewed_by: input.rejectedBy.trim(),
      reviewed_at: at.toISOString(),
      review_reason: input.reason.trim(),
    },
    at
  );
  return getHypothesisOrThrow(input.ledgerPath, input.hypothesisId);
}

export function editHypothesis(input: {
  ledgerPath: string;
  parentHypothesisId: string;
  patch: Partial<Omit<HypothesisCandidateDraft, "data_origin">>;
  editReason: string;
  editedBy: string;
  editedAt?: Date;
  knownSignalMeta?: Map<string, SignalCitationMeta>;
}): HypothesisRecord {
  if (!input.editReason.trim()) throw new Error("editReason must be non-empty.");
  if (!input.editedBy.trim()) throw new Error("editedBy must be non-empty.");

  const ledger = readHypothesisLedger(input.ledgerPath);
  const parent = ledger.hypotheses.find((h) => h.hypothesis_id === input.parentHypothesisId);
  if (!parent) throw new Error(`Parent hypothesis "${input.parentHypothesisId}" not found.`);

  const merged: HypothesisCandidateDraft = {
    statement: input.patch.statement ?? parent.statement,
    source_kind: input.patch.source_kind ?? parent.source_kind,
    metric: input.patch.metric ?? parent.metric,
    comparator: input.patch.comparator ?? parent.comparator,
    threshold: input.patch.threshold ?? parent.threshold,
    target_window: input.patch.target_window ?? parent.target_window,
    evidence_source: input.patch.evidence_source ?? parent.evidence_source,
    resolution_rule: input.patch.resolution_rule ?? parent.resolution_rule,
    cited_signal_ids: input.patch.cited_signal_ids ?? parent.cited_signal_ids,
    historical_base_rate:
      input.patch.historical_base_rate !== undefined
        ? input.patch.historical_base_rate
        : parent.historical_base_rate,
    data_origin: "inference_hypothesis",
  };

  const changedFields: string[] = [];
  for (const key of Object.keys(input.patch) as Array<keyof typeof input.patch>) {
    if (JSON.stringify(parent[key]) !== JSON.stringify(merged[key])) {
      changedFields.push(key);
    }
  }

  const at = input.editedAt ?? new Date();
  const validation = validateHypothesisCandidate(merged, {
    existingHypotheses: ledger.hypotheses,
    excludeHypothesisId: parent.hypothesis_id,
    knownSignalMeta: input.knownSignalMeta,
    recordedAt: at.toISOString(),
  });

  const childId = `${parent.hypothesis_id}-edit-${shortHash(
    `${parent.hypothesis_id}:${at.toISOString()}:${changedFields.join(",")}:${canonicalJson(merged)}`
  )}`;

  appendHypothesisEvent(
    input.ledgerPath,
    "edit",
    {
      hypothesis_id: childId,
      parent_hypothesis_id: parent.hypothesis_id,
      edit_reason: input.editReason.trim(),
      edited_by: input.editedBy.trim(),
      changed_fields: changedFields.sort(),
      status: validation.valid ? "edited" : "auto_rejected",
      ...merged,
      baseline_forecast_ref: parent.baseline_forecast_ref,
      auto_reject_reasons: validation.valid ? [] : validation.reason_codes,
    },
    input.editedAt
  );

  return getHypothesisOrThrow(input.ledgerPath, childId);
}

export function expireOverdueHypotheses(input: {
  ledgerPath: string;
  now?: Date;
}): { expired_ids: string[] } {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const ledger = readHypothesisLedger(input.ledgerPath);
  const expiredIds: string[] = [];

  for (const rec of ledger.hypotheses) {
    if (rec.status !== "candidate" && rec.status !== "edited") continue;
    if (nowMs >= Date.parse(rec.target_window.window_start)) {
      appendHypothesisEvent(
        input.ledgerPath,
        "expire",
        {
          hypothesis_id: rec.hypothesis_id,
          status: "expired",
          review_reason: `Expired automatically at ${now.toISOString()} after window_start ${rec.target_window.window_start}.`,
        },
        now
      );
      expiredIds.push(rec.hypothesis_id);
    }
  }

  return { expired_ids: expiredIds };
}

export function resolveHypothesis(input: {
  ledgerPath: string;
  hypothesisId: string;
  targetSnapshot?: WeeklySnapshotV1;
  topicMatchCounts?: Record<string, number>;
  knownCategories?: ReadonlySet<string>;
  observedExternal?: HypothesisResolutionOutcome;
  observedValue?: number | null;
  evidenceRef?: string;
  resolvedBy?: string;
  resolutionNote?: string;
  resolvedAt?: Date;
}): HypothesisRecord {
  const rec = getHypothesisOrThrow(input.ledgerPath, input.hypothesisId);
  const at = input.resolvedAt ?? new Date();

  if (rec.evidence_source === "internal_snapshot") {
    const snapshot = input.targetSnapshot;
    if (!snapshot) {
      throw new Error(
        `Internal hypothesis "${rec.hypothesis_id}" requires targetSnapshot for automated resolution.`
      );
    }
    assertHypothesisOutcomeAvailable(rec.target_window, snapshot, at);
    const observed = snapshot.completeness === "incomplete" ? null : readSnapshotMetric(
      rec.metric,
      snapshot,
      input.topicMatchCounts,
      input.knownCategories
    );
    const hasValue = observed !== null && Number.isFinite(observed);
    appendHypothesisEvent(
      input.ledgerPath,
      "resolve",
      {
        hypothesis_id: rec.hypothesis_id,
        status: "resolved",
        outcome: hasValue ? (evaluateThreshold(observed, rec.comparator, rec.threshold) ? "true" : "false") : "insufficient_data",
        observed_value: hasValue ? observed : null,
        evidence_ref: snapshot.snapshot_sha256,
        resolved_by: "dvl_auto_resolver",
        resolution_note: hasValue
          ? `Observed ${observed} vs. ${rec.comparator} ${JSON.stringify(rec.threshold)} in ${snapshot.iso_week}.`
          : snapshot.completeness === "incomplete"
            ? `Target snapshot ${snapshot.iso_week} is incomplete.`
            : `Metric "${rec.metric}" unavailable in snapshot ${snapshot.iso_week}.`,
      },
      input.resolvedAt,
      snapshot.frozen_at
    );
    return getHypothesisOrThrow(input.ledgerPath, rec.hypothesis_id);
  }

  // External primary-source hypothesis requires non-empty citation and human resolver
  const evidenceRef = (input.evidenceRef ?? "").trim();
  const resolvedBy = (input.resolvedBy ?? "").trim();
  if (!evidenceRef) {
    throw new Error(
      `External hypothesis "${rec.hypothesis_id}" requires a non-empty evidenceRef URL or document ID.`
    );
  }
  if (!resolvedBy) {
    throw new Error(`External hypothesis "${rec.hypothesis_id}" requires non-empty resolvedBy.`);
  }
  const outcome = input.observedExternal;
  if (
    outcome !== "true" &&
    outcome !== "false" &&
    outcome !== "ambiguous" &&
    outcome !== "insufficient_data"
  ) {
    throw new Error(`Invalid external resolution outcome "${String(outcome)}".`);
  }

  appendHypothesisEvent(
    input.ledgerPath,
    "resolve",
    {
      hypothesis_id: rec.hypothesis_id,
      status: "resolved",
      outcome,
      observed_value: outcome === "insufficient_data" ? null : (input.observedValue ?? null),
      evidence_ref: evidenceRef,
      resolved_by: resolvedBy,
      resolution_note:
        input.resolutionNote?.trim() || `Manual primary-source resolution: ${outcome}.`,
    },
    input.resolvedAt
  );
  return getHypothesisOrThrow(input.ledgerPath, rec.hypothesis_id);
}

export function disputeHypothesis(input: {
  ledgerPath: string;
  hypothesisId: string;
  disputedBy: string;
  disputeReason: string;
  disputedAt?: Date;
}): HypothesisRecord {
  if (!input.disputeReason.trim()) {
    throw new Error("Dispute requires a non-empty disputeReason.");
  }
  const at = input.disputedAt ?? new Date();
  appendHypothesisEvent(
    input.ledgerPath,
    "dispute",
    {
      hypothesis_id: input.hypothesisId,
      disputed: true,
      disputed_by: input.disputedBy.trim(),
      dispute_reason: input.disputeReason.trim(),
      disputed_at: at.toISOString(),
    },
    at
  );
  return getHypothesisOrThrow(input.ledgerPath, input.hypothesisId);
}
