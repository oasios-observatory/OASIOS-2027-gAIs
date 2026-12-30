import { operationalStore, readResearchInput, persistResearchCollection } from "../server/researchDataAccess.ts";
import path from "node:path";
import {
  runScheduledCollection,
} from "../server/scheduledCollector.ts";
import { loadSourcePanel } from "../server/sourcePanel.ts";
import { withSourceGovernanceOverrides } from "../server/feedConnectors.ts";


function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return undefined;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("run-scheduled-sync [--store path] [--write-store same-sqlite-path] [--out directory] [--limit n] [--stale-hours n] [--strict]");
    return;
  }
  for (const flag of ["--store", "--write-store"]) {
    if (args.includes(flag) && (!parseFlag(args, flag) || parseFlag(args, flag)?.startsWith("--"))) throw Error("Missing store path");
  }
  const storePath = path.resolve(parseFlag(args, "--store") ?? operationalStore);
  const writeStoreFlag = parseFlag(args, "--write-store");
  if (writeStoreFlag && path.resolve(writeStoreFlag) !== storePath) throw Error("Write target must match input");
  const outputDir = path.resolve(parseFlag(args, "--out") ?? "reports/digests");
  const limitPerFeed = Number(parseFlag(args, "--limit") ?? "6");
  const staleAfterHours = Number(parseFlag(args, "--stale-hours") ?? "48");
  const strict = args.includes("--strict");

  const loadedPanel = loadSourcePanel();
  const { feeds, signals, governance, descriptor } = readResearchInput(storePath);
  const existingHashes = new Set(signals.map(s => s.content_hash));
  if (writeStoreFlag && descriptor.mode !== "sqlite") throw Error("JSON inputs are read-only");

  const { digest, new_signals, updated_feeds, digest_path } = await withSourceGovernanceOverrides(governance, () => runScheduledCollection({
    researchInput: descriptor,
    feeds,
    existingContentHashes: existingHashes,
    limitPerFeed: Number.isFinite(limitPerFeed) ? limitPerFeed : 6,
    staleAfterHours: Number.isFinite(staleAfterHours) ? staleAfterHours : 48,
    outputDir,
    panel: loadedPanel.panel,
    panelSha256: loadedPanel.panel_sha256,
  }));

  let persistence: ReturnType<typeof persistResearchCollection> | null = null;
  if (writeStoreFlag) {
    const targetPath = path.resolve(writeStoreFlag);
    persistence = persistResearchCollection(targetPath, descriptor.revision, new_signals, updated_feeds, digest);
  }

  console.log(
    JSON.stringify(
      {
        mode: writeStoreFlag ? "write_store" : "dry_run",
        research_input: descriptor,
        digest_path,
        run_id: digest.run_id,
        panel_version: digest.panel_version,
        panel_sha256: digest.panel_sha256,
        digest_sha256: digest.digest_sha256,
        totals: digest.totals,
        persistence,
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
