import fs from "node:fs";
import path from "node:path";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

export interface WeeklyCoverageRow {
  iso_week: string;
  completeness: "complete" | "incomplete";
  eligible_events: number | null;
  dedup_ratio: number | null;
  by_source_status: Record<string, number>;
  by_category: Record<string, number> | null;
  missing_sources_count: number;
  late_arrivals_count: number;
  snapshot_sha256: string;
}

/**
 * Surfaces null (never coerces to 0) for event counts, dedup ratio, and
 * category breakdowns when a week is incomplete or missing core sources.
 */
export function buildWeeklyCoverageReport(
  snapshots: WeeklySnapshotV1[]
): WeeklyCoverageRow[] {
  return [...snapshots]
    .sort((a, b) => a.iso_week.localeCompare(b.iso_week))
    .map((snap) => {
      const isIncomplete = snap.completeness !== "complete" || snap.missing_sources.length > 0;
      return {
        iso_week: snap.iso_week,
        completeness: snap.completeness,
        eligible_events: isIncomplete ? null : snap.eligible_event_count,
        dedup_ratio: isIncomplete ? null : snap.dedup_ratio,
        by_source_status: { ...snap.by_source_status },
        by_category: isIncomplete ? null : { ...snap.by_category },
        missing_sources_count: snap.missing_sources.length,
        late_arrivals_count: snap.late_arrivals_count,
        snapshot_sha256: snap.snapshot_sha256,
      };
    });
}

function main() {
  const dirArg = process.argv[2] ?? "data/dvl/snapshots";
  const resolved = path.resolve(dirArg);
  if (!fs.existsSync(resolved)) {
    console.log(JSON.stringify({ directory: resolved, weeks: [] }, null, 2));
    return;
  }
  const files = fs
    .readdirSync(resolved)
    .filter((f) => /^(?:weekly-)?\d{4}-W\d{2}\.json$/.test(f))
    .sort();
  const snapshots = files.map(
    (f) => JSON.parse(fs.readFileSync(path.join(resolved, f), "utf8")) as WeeklySnapshotV1
  );
  console.log(JSON.stringify({ directory: resolved, weeks: buildWeeklyCoverageReport(snapshots) }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
