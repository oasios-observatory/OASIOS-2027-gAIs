import fs from "node:fs";
import path from "node:path";
import { runScheduledCollection } from "../server/scheduledCollector.ts";
import type { FeedSourceRecord } from "../server/feedConnectors.ts";
import type { SignalRecord } from "../server/types.ts";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const storePath = path.resolve(
    parseFlag(args, "--store") ??
      (fs.existsSync("data/processed/oasios_store.json")
        ? "data/processed/oasios_store.json"
        : "data/seed/oasios_store.json")
  );
  const outputDir = path.resolve(parseFlag(args, "--out") ?? "reports/digests");
  const limitPerFeed = Number(parseFlag(args, "--limit") ?? "6");
  const staleAfterHours = Number(parseFlag(args, "--stale-hours") ?? "48");
  const strict = args.includes("--strict");

  const raw = JSON.parse(fs.readFileSync(storePath, "utf8")) as {
    feeds?: FeedSourceRecord[];
    signals?: SignalRecord[];
  };

  const feeds = raw.feeds ?? [];
  const existingHashes = new Set((raw.signals ?? []).map((s) => s.content_hash));

  const { digest, digest_path } = await runScheduledCollection({
    feeds,
    existingContentHashes: existingHashes,
    limitPerFeed: Number.isFinite(limitPerFeed) ? limitPerFeed : 6,
    staleAfterHours: Number.isFinite(staleAfterHours) ? staleAfterHours : 48,
    outputDir,
  });

  console.log(
    JSON.stringify(
      {
        digest_path,
        run_id: digest.run_id,
        digest_sha256: digest.digest_sha256,
        totals: digest.totals,
        failed_sources: digest.failed_sources,
        stale_feeds: digest.stale_feeds,
      },
      null,
      2
    )
  );

  if (strict && digest.totals.feeds_failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Scheduled collection failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
