import { evidenceTime } from "./evidenceTime.ts";
import type { HypothesisTargetWindow } from "./hypothesisStore.ts";
import { assertSnapshotBinding, getIsoUtcWeekBounds, type WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export function assertHypothesisSnapshotAvailable(snapshot: WeeklySnapshotV1, at: Date): void {
  const bounds = assertSnapshotBinding(snapshot);
  const cutoff = Date.parse(bounds.cutoff_at);
  const frozen = evidenceTime(snapshot.frozen_at);
  if (at.getTime() < cutoff || !(frozen >= cutoff && frozen <= at.getTime())) {
    throw new Error(`Snapshot ${bounds.iso_week} is unavailable at the hypothesis decision time.`);
  }
}

export function matchesHypothesisTargetWeek(target: HypothesisTargetWindow): boolean {
  try {
    const bounds = getIsoUtcWeekBounds(target.iso_week);
    return target.iso_week === bounds.iso_week &&
      evidenceTime(target.window_start) === Date.parse(bounds.week_start) &&
      evidenceTime(target.window_end) === Date.parse(bounds.week_end) &&
      evidenceTime(target.deadline) === Date.parse(bounds.cutoff_at);
  } catch {
    return false;
  }
}

export function assertHypothesisOutcomeAvailable(
  target: HypothesisTargetWindow,
  snapshot: WeeklySnapshotV1,
  at: Date
): void {
  if (
    snapshot.iso_week !== target.iso_week ||
    snapshot.week_start !== target.window_start ||
    snapshot.week_end !== target.window_end ||
    snapshot.cutoff_at !== target.deadline
  ) {
    throw new Error("Outcome snapshot does not match the registered target window.");
  }
  assertHypothesisSnapshotAvailable(snapshot, at);
}
