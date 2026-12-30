import crypto from "node:crypto";
import { evidenceTime } from "./evidenceTime.ts";
import { assertHypothesisSnapshotAvailable } from "./hypothesisTiming.ts";
import {
  appendHypothesisProposals,
  readHypothesisLedger,
  type BaselineForecastRef,
  type HypothesisComparator,
  type HypothesisRecord,
  type HypothesisSourceKind,
} from "./hypothesisStore.ts";
import {
  validateHypothesisCandidate,
  type HypothesisCandidateDraft,
  type SignalCitationMeta,
} from "./hypothesisValidator.ts";
import type { ProjectedTopicRecord } from "./topicPoolStore.ts";
import { getIsoUtcWeekBounds, type WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export const MIN_BASE_RATE_WEEKS = 4;
export const UNUSUAL_CHANGE_RATIO = 0.25;

function shortHash(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 10);
}

function getCompletePriorSnapshots(
  priorSnapshots: WeeklySnapshotV1[],
  cutoffAt: string
): WeeklySnapshotV1[] {
  const cutoffMs = Date.parse(cutoffAt);
  const byWeek = new Map<string, WeeklySnapshotV1>();
  for (const snap of priorSnapshots) {
    if (snap.completeness !== "complete") continue;
    const snapCutoff = Date.parse(snap.cutoff_at);
    if (!Number.isFinite(snapCutoff) || snapCutoff > cutoffMs) continue;
    byWeek.set(snap.iso_week, snap);
  }
  return [...byWeek.values()].sort((a, b) => a.iso_week.localeCompare(b.iso_week));
}

function computeHistoricalBaseRate(
  completeHistory: WeeklySnapshotV1[],
  readMetric: (s: WeeklySnapshotV1) => number,
  comparator: HypothesisComparator,
  threshold: number
): number | null {
  if (completeHistory.length < MIN_BASE_RATE_WEEKS) return null;
  let hits = 0;
  for (const snap of completeHistory) {
    const val = readMetric(snap);
    if (comparator === ">=" && val >= threshold) hits += 1;
    else if (comparator === ">" && val > threshold) hits += 1;
    else if (comparator === "<=" && val <= threshold) hits += 1;
    else if (comparator === "<" && val < threshold) hits += 1;
  }
  return hits / completeHistory.length;
}

export interface GenerateWeeklyHypothesesResult {
  target_week: string;
  trigger_iso_week: string;
  candidates: HypothesisRecord[];
  auto_rejected: HypothesisRecord[];
}

export function generateWeeklyHypotheses(input: {
  ledgerPath: string;
  snapshot: WeeklySnapshotV1;
  priorSnapshots: WeeklySnapshotV1[];
  targetWeek: string;
  approvedTopics?: ProjectedTopicRecord[];
  baselineRefs?: Record<string, BaselineForecastRef>;
  knownSignalMeta?: Map<string, SignalCitationMeta>;
  unusualChangeRatio?: number;
  recordedAt?: Date;
}): GenerateWeeklyHypothesesResult {
  const targetBounds = getIsoUtcWeekBounds(input.targetWeek);
  const recordedAtDate = input.recordedAt ?? new Date();
  const recordedAtIso = recordedAtDate.toISOString();
  if (recordedAtIso >= targetBounds.week_start) {
    throw new Error(`Cannot generate hypotheses at or after window_start (${targetBounds.week_start}).`);
  }
  assertHypothesisSnapshotAvailable(input.snapshot, recordedAtDate);
  const priorSnapshots = input.priorSnapshots.filter((snapshot) => snapshot.iso_week < input.snapshot.iso_week);
  for (const snapshot of priorSnapshots) {
    assertHypothesisSnapshotAvailable(snapshot, recordedAtDate);
  }
  const targetWindow = {
    iso_week: targetBounds.iso_week,
    window_start: targetBounds.week_start,
    window_end: targetBounds.week_end,
    deadline: targetBounds.cutoff_at,
  };

  const validCitations = input.snapshot.included_signal_ids.filter((id) => {
    if (!input.knownSignalMeta) return true;
    const meta = input.knownSignalMeta.get(id);
    return meta !== undefined && meta.data_origin !== "illustrative_seed" && meta.oasios_generated !== true;
  });
  const defaultCite = validCitations.slice(0, Math.min(2, validCitations.length));

  const completePriors = getCompletePriorSnapshots(priorSnapshots, input.snapshot.cutoff_at);
  const unusualRatio = input.unusualChangeRatio ?? UNUSUAL_CHANGE_RATIO;

  const drafts: Array<{ draft: HypothesisCandidateDraft; baseline: BaselineForecastRef | null }> = [];

  // Track 1: Overall eligible event count
  const countThresh = Math.max(1, Math.round(input.snapshot.eligible_event_count));
  drafts.push({
    draft: {
      statement: `In ${targetBounds.iso_week}, eligible_event_count will be >= ${countThresh} across complete core sources.`,
      source_kind: "category",
      metric: "eligible_event_count",
      comparator: ">=",
      threshold: countThresh,
      target_window: targetWindow,
      evidence_source: "internal_snapshot",
      resolution_rule: `Read eligible_event_count from frozen snapshot ${targetBounds.iso_week} and evaluate >= ${countThresh}.`,
      cited_signal_ids: defaultCite,
      historical_base_rate: computeHistoricalBaseRate(
        completePriors,
        (s) => s.eligible_event_count,
        ">=",
        countThresh
      ),
      data_origin: "inference_hypothesis",
    },
    baseline: input.baselineRefs?.eligible_event_count ?? {
      model_id: "last_value",
      predicted_value: input.snapshot.eligible_event_count,
      hit_prediction: input.snapshot.eligible_event_count >= countThresh,
    },
  });

  // Track 1b: Top categories (up to 2)
  const topCategories = Object.entries(input.snapshot.by_category)
    .filter(([cat, count]) => cat !== "unclassified" && Number.isFinite(count) && count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2);

  for (const [cat, count] of topCategories) {
    const thresh = Math.max(1, Math.round(count));
    const metric = `category_count:${cat}`;
    drafts.push({
      draft: {
        statement: `In ${targetBounds.iso_week}, category "${cat}" will record >= ${thresh} deduplicated events.`,
        source_kind: "category",
        metric,
        comparator: ">=",
        threshold: thresh,
        target_window: targetWindow,
        evidence_source: "internal_snapshot",
        resolution_rule: `Read by_category["${cat}"] from frozen snapshot ${targetBounds.iso_week} and evaluate >= ${thresh}.`,
        cited_signal_ids: defaultCite,
        historical_base_rate: computeHistoricalBaseRate(
          completePriors,
          (s) => s.by_category[cat] ?? 0,
          ">=",
          thresh
        ),
        data_origin: "inference_hypothesis",
      },
      baseline: input.baselineRefs?.[metric] ?? {
        model_id: "last_value",
        predicted_value: count,
        hit_prediction: count >= thresh,
      },
    });
  }

  // Track 2: Approved D2 topics only (strictly ignore proposed / rejected / merged)
  const approvedOnly = (input.approvedTopics ?? [])
    .filter((t) => t.status === "approved" && evidenceTime(t.reviewed_at) <= recordedAtDate.getTime())
    .sort((a, b) => a.topic_id.localeCompare(b.topic_id))
    .slice(0, 1);

  for (const topic of approvedOnly) {
    const metric = `topic_match_count:${topic.topic_id}`;
    drafts.push({
      draft: {
        statement: `In ${targetBounds.iso_week}, approved topic "${topic.topic_id}" will match >= 1 frozen event.`,
        source_kind: "approved_topic",
        metric,
        comparator: ">=",
        threshold: 1,
        target_window: targetWindow,
        evidence_source: "internal_snapshot",
        resolution_rule: `Count matched events for frozen topic rule ${topic.topic_id} in ${targetBounds.iso_week} and evaluate >= 1.`,
        cited_signal_ids: defaultCite,
        historical_base_rate: null,
        data_origin: "inference_hypothesis",
      },
      baseline: input.baselineRefs?.[metric] ?? null,
    });
  }

  // Track 3: Unusual week-over-week change (descriptive only, never causal)
  const priorLatest = completePriors.length > 0 ? completePriors[completePriors.length - 1] : null;
  if (priorLatest && priorLatest.eligible_event_count > 0) {
    const deltaRatio =
      (input.snapshot.eligible_event_count - priorLatest.eligible_event_count) /
      priorLatest.eligible_event_count;
    if (Math.abs(deltaRatio) >= unusualRatio) {
      const pct = Math.round(deltaRatio * 100);
      const isJump = deltaRatio > 0;
      const reboundThresh = Math.round(
        (input.snapshot.eligible_event_count + priorLatest.eligible_event_count) / 2
      );
      drafts.push({
        draft: {
          statement: `Following a ${pct > 0 ? "+" : ""}${pct}% unusual change in ${input.snapshot.iso_week}, ${targetBounds.iso_week} total events will remain ${isJump ? ">=" : "<="} ${reboundThresh}.`,
          source_kind: "unusual_change" as HypothesisSourceKind,
          metric: "eligible_event_count",
          comparator: isJump ? ">=" : "<=",
          threshold: reboundThresh,
          target_window: targetWindow,
          evidence_source: "internal_snapshot",
          resolution_rule: `Read eligible_event_count from frozen snapshot ${targetBounds.iso_week} and evaluate ${isJump ? ">=" : "<="} ${reboundThresh}.`,
          cited_signal_ids: defaultCite,
          historical_base_rate: computeHistoricalBaseRate(
            completePriors,
            (s) => s.eligible_event_count,
            isJump ? ">=" : "<=",
            reboundThresh
          ),
          data_origin: "inference_hypothesis",
        },
        baseline: {
          model_id: "historical_mean",
          predicted_value:
            completePriors.reduce((acc, s) => acc + s.eligible_event_count, 0) /
            completePriors.length,
        },
      });
    }
  }

  // Cap at 5 candidates per week
  const capped = drafts.slice(0, 5);
  const candidates: HypothesisRecord[] = [];
  const autoRejected: HypothesisRecord[] = [];

  const entries = appendHypothesisProposals(
    input.ledgerPath,
    capped.map(({ draft, baseline }, index) => (existingHypotheses, recordedAt) => {
      if (recordedAt < recordedAtIso) {
        throw new Error("Hypothesis generation clock moved backwards before append.");
      }
      const validation = validateHypothesisCandidate(draft, {
        existingHypotheses,
        knownSignalMeta: input.knownSignalMeta,
        recordedAt,
      });
      const hypId = `hyp-${targetBounds.iso_week}-${shortHash(
        `${targetBounds.iso_week}:${draft.source_kind}:${draft.metric}:${draft.comparator}:${String(draft.threshold)}:${index}`
      )}`;
      return {
        action: validation.valid ? "propose" : "auto_reject",
        payload: {
          hypothesis_id: hypId,
          parent_hypothesis_id: null,
          edit_reason: null,
          edited_by: null,
          changed_fields: [],
          ...draft,
          baseline_forecast_ref: baseline,
          auto_reject_reasons: validation.valid ? [] : validation.reason_codes,
        },
      };
    }),
    input.recordedAt
  );
  const savedById = new Map(
    readHypothesisLedger(input.ledgerPath).hypotheses.map((record) => [record.hypothesis_id, record])
  );
  for (const entry of entries) {
    const saved = savedById.get(entry.payload.hypothesis_id)!;
    if (entry.action === "propose") candidates.push(saved);
    else autoRejected.push(saved);
  }

  return {
    target_week: targetBounds.iso_week,
    trigger_iso_week: input.snapshot.iso_week,
    candidates,
    auto_rejected: autoRejected,
  };
}
