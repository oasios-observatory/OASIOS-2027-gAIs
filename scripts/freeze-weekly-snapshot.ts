import { verifyDigest } from "../server/sourceAttempts.ts";
import { publishCopy } from "../server/writeSnapshot.mjs";
import { withSourceGovernanceOverrides } from "../server/feedConnectors.ts";
import fs from "node:fs";
import path from "node:path";
import { readResearchInput } from "../server/researchDataAccess.ts";
import { loadSourcePanel } from "../server/sourcePanel.ts";
import {
  freezeWeeklySnapshot,
  recomputeWeeklySnapshotSha256,
} from "../server/weeklySnapshot.ts";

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

  const storePath = parseFlag(args, "--store");
  if (args.includes("--store") && (!storePath || storePath.startsWith("--"))) {
    throw new Error("--store requires a SQLite or JSON file path.");
  }
  const outDir = path.resolve(parseFlag(args, "--out") ?? "reports/weekly");
  const digestPath = parseFlag(args, "--digest");
  const frozenAt = parseFlag(args, "--frozen-at") ?? new Date().toISOString();

  if (Date.parse(frozenAt) > Date.now()) throw Error("Cannot freeze with a future timestamp");
  const input = readResearchInput(storePath);
  const loadedPanel = loadSourcePanel();

  const { sourceAttempts } = input;
  const snapshot = withSourceGovernanceOverrides(input.governance, () => freezeWeeklySnapshot({
    governanceSha256: input.descriptor.governance_sha256,
    isoWeek,
    signals: input.signals,
    sourceAttempts,
    panel: loadedPanel.panel,
    panelSha256: loadedPanel.panel_sha256,
    frozenAt,
  }));

  // An optional digest checks provenance. Only the committed ledger supplies coverage.
  if (args.includes("--digest")) {
    if (!digestPath || digestPath.startsWith("--")) throw Error("--digest requires a file path");
    const digest = JSON.parse(fs.readFileSync(path.resolve(digestPath), "utf8"));
    verifyDigest(digest, loadedPanel.panel_sha256);
    if (!sourceAttempts.some(attempt => attempt.digest_sha256 === digest.digest_sha256 &&
        snapshot.source_attempt_hashes?.includes(attempt.attempt_sha256))) {
      throw Error("No committed source attempts for this digest in the requested week");
    }
  }

  const verifiedSha = recomputeWeeklySnapshotSha256(snapshot);
  if (verifiedSha !== snapshot.snapshot_sha256) {
    throw new Error("Snapshot SHA-256 self-verification failed.");
  }

  fs.mkdirSync(outDir, { recursive: true });
  const targetPath = path.join(outDir, `weekly-${snapshot.iso_week}.json`);
  if (fs.existsSync(targetPath)) {
    throw new Error(`Frozen snapshot already exists at ${targetPath}; refusing to overwrite.`);
  }
  publishCopy(targetPath, Buffer.from(JSON.stringify(snapshot, null, 2) + "\n"));

  console.log(
    JSON.stringify(
      {
        snapshot_path: targetPath,
        research_input: input.descriptor,
        iso_week: snapshot.iso_week,
        completeness: snapshot.completeness,
        eligibility: snapshot.eligibility,
        source_attempt_hashes: snapshot.source_attempt_hashes,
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
