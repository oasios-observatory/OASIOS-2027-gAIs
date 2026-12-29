import fs from "node:fs";
import path from "node:path";

export type ReportTier =
  | "immutable_baseline"
  | "pinned_test_fixture"
  | "prunable_keep_latest"
  | "prunable_candidate"
  | "protected_unknown";

export interface ClassifiedReport {
  filename: string;
  tier: ReportTier;
  bytes: number;
  reason: string;
}

export const IMMUTABLE_BASELINES = new Set([
  "robustness-v0.6.0.json",
  "robustness-v0.9.0.json",
  "robustness-v1.0.0-rc.1.json",
  "synthetic-development-v0.9.0.json",
  "seed-backtest-v0.9.0.json",
  "discovery-challenge-v1.json",
  "discovery-smoke.json",
  "gate-comparison.json",
]);

export const PINNED_TEST_FIXTURES = new Set([
  "canonical-presets-2026-12-22T12-12-00-998Z.json",
]);

const CANONICAL_RE = /^canonical-presets-[\w.-]+\.json$/;
const CALIBRATION_RE = /^validation_calibration_[\w.-]+\.json$/i;

export function classifyReports(
  reportsDir: string,
  keepLatest = 1
): ClassifiedReport[] {
  const safeKeep = Math.max(1, Math.trunc(keepLatest));
  const entries = fs
    .readdirSync(reportsDir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort();

  const canonicals = entries
    .filter((f) => CANONICAL_RE.test(f) && !PINNED_TEST_FIXTURES.has(f))
    .sort();
  const calibrations = entries.filter((f) => CALIBRATION_RE.test(f)).sort();

  const keepCanonical = new Set(canonicals.slice(-safeKeep));
  const keepCalibration = new Set(calibrations.slice(-safeKeep));

  return entries.map((filename) => {
    const bytes = fs.statSync(path.join(reportsDir, filename)).size;
    if (IMMUTABLE_BASELINES.has(filename)) {
      return {
        filename,
        tier: "immutable_baseline",
        bytes,
        reason: "Immutable baseline referenced by CI, docs, or handover.",
      };
    }
    if (PINNED_TEST_FIXTURES.has(filename)) {
      return {
        filename,
        tier: "pinned_test_fixture",
        bytes,
        reason: "Directly loaded by automated test suite (canonicalSnapshot.test.ts).",
      };
    }
    if (CANONICAL_RE.test(filename)) {
      return keepCanonical.has(filename)
        ? {
            filename,
            tier: "prunable_keep_latest",
            bytes,
            reason: `Newest canonical snapshot retained (keep-latest=${safeKeep}).`,
          }
        : {
            filename,
            tier: "prunable_candidate",
            bytes,
            reason: "Older timestamped canonical snapshot (regenerable via npm run run:canonical).",
          };
    }
    if (CALIBRATION_RE.test(filename)) {
      return keepCalibration.has(filename)
        ? {
            filename,
            tier: "prunable_keep_latest",
            bytes,
            reason: `Newest calibration report retained (keep-latest=${safeKeep}).`,
          }
        : {
            filename,
            tier: "prunable_candidate",
            bytes,
            reason: "Older timestamped validation calibration report.",
          };
    }
    return {
      filename,
      tier: "protected_unknown",
      bytes,
      reason: "Unrecognized report file; never pruned automatically.",
    };
  });
}

function main() {
  const args = process.argv.slice(2);
  const doDelete = args.includes("--delete");
  const keepIdx = args.indexOf("--keep-latest");
  const keepLatest =
    keepIdx >= 0 && args[keepIdx + 1] ? Number(args[keepIdx + 1]) : 1;

  const reportsDir = path.resolve(process.cwd(), "reports");
  const classified = classifyReports(reportsDir, Number.isFinite(keepLatest) ? keepLatest : 1);
  const candidates = classified.filter((c) => c.tier === "prunable_candidate");
  const reclaimBytes = candidates.reduce((s, c) => s + c.bytes, 0);

  if (doDelete) {
    for (const c of candidates) {
      fs.unlinkSync(path.join(reportsDir, c.filename));
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: doDelete ? "delete" : "dry_run",
        keep_latest: Math.max(1, Math.trunc(Number.isFinite(keepLatest) ? keepLatest : 1)),
        total_files: classified.length,
        immutable_count: classified.filter((c) => c.tier === "immutable_baseline").length,
        pinned_fixture_count: classified.filter((c) => c.tier === "pinned_test_fixture").length,
        keep_latest_count: classified.filter((c) => c.tier === "prunable_keep_latest").length,
        prunable_count: candidates.length,
        reclaimable_bytes: reclaimBytes,
        protected_unknown_count: classified.filter((c) => c.tier === "protected_unknown").length,
        files: classified,
      },
      null,
      2
    )
  );
}

main();
