import fs from "node:fs";
import path from "node:path";
import { loadSourcePanel } from "../server/sourcePanel.ts";
import {
  freezeWeeklySnapshot,
  recomputeWeeklySnapshotSha256,
  type SourceAttemptSummary,
} from "../server/weeklySnapshot.ts";
import type { FeedSourceRecord } from "../server/feedConnectors.ts";
import type { SignalRecord } from "../server/types.ts";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

function main() {
  const args = process.argv.slice(2);
  const isoWeek = parseFlag(args, "--week");
  if (!isoWeek) {
    console.error("Usage: tsx scripts/freeze-weekly-snapshot.ts --week YYYY-Www [--store path] [--out dir] [--digest path]");
    process.exit(1);
  }

  const storePath = path.resolve(
    parseFlag(args, "--store") ??
      (fs.existsSync("data/processed/oasios_store.json")
        ? "data/processed/oasios_store.json"
        : "data/seed/oasios_store.json")
  );
  const outDir = path.resolve(parseFlag(args, "--out") ?? "reports/weekly");
  const digestPath = parseFlag(args, "--digest");
  const frozenAt = parseFlag(args, "--frozen-at") ?? new Date().toISOString();

  const raw = JSON.parse(fs.readFileSync(storePath, "utf8")) as {
    feeds?: FeedSourceRecord[];
    signals?: SignalRecord[];
  };
  const loadedPanel = loadSourcePanel();

  let sourceAttempts: SourceAttemptSummary[];
  if (digestPath && fs.existsSync(path.resolve(digestPath))) {
    const digest = JSON.parse(fs.readFileSync(path.resolve(digestPath), "utf8")) as {
      source_statuses?: Array<{
        feed_id: string;
        status: "ok" | "error" | "skipped";
        error: string | null;
        recorded_at: string;
      }>;
    };
    sourceAttempts = (digest.source_statuses ?? []).map((s) => ({
      feed_id: s.feed_id,
      status: s.status,
      attempts: 1,
      error: s.error,
      recorded_at: s.recorded_at,
    }));
  } else {
    sourceAttempts = (raw.feeds ?? []).map((f) => ({
      feed_id: f.id,
      status: f.last_status === "ok" ? "ok" : f.last_status === "error" ? "error" : "skipped",
      attempts: f.last_synced_at ? 1 : 0,
      error: f.last_error,
      recorded_at: f.last_synced_at ?? frozenAt,
    }));
  }

  const snapshot = freezeWeeklySnapshot({
    isoWeek,
    signals: raw.signals ?? [],
    sourceAttempts,
    panel: loadedPanel.panel,
    panelSha256: loadedPanel.panel_sha256,
    frozenAt,
  });

  const verifiedSha = recomputeWeeklySnapshotSha256(snapshot);
  if (verifiedSha !== snapshot.snapshot_sha256) {
    throw new Error("Snapshot SHA-256 self-verification failed.");
  }

  fs.mkdirSync(outDir, { recursive: true });
  const targetPath = path.join(outDir, `weekly-${snapshot.iso_week}.json`);
  if (fs.existsSync(targetPath)) {
    throw new Error(`Frozen snapshot already exists at ${targetPath}; refusing to overwrite.`);
  }
  fs.writeFileSync(targetPath, JSON.stringify(snapshot, null, 2) + "\n", "utf8");

  console.log(
    JSON.stringify(
      {
        snapshot_path: targetPath,
        iso_week: snapshot.iso_week,
        completeness: snapshot.completeness,
        eligible_event_count: snapshot.eligible_event_count,
        excluded_seed_or_generated_count: snapshot.excluded_seed_or_generated_count,
        late_arrivals_count: snapshot.late_arrivals_count,
        missing_sources: snapshot.missing_sources,
        snapshot_sha256: snapshot.snapshot_sha256,
      },
      null,
      2
    )
  );
}

main();
