import fs from "node:fs";
import path from "node:path";
import { buildResearchAgenda } from "../server/researchAgenda.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  loadActiveMandate,
} from "../server/researchMandate.ts";
import { detectResearchOpportunities } from "../server/researchOpportunityDetector.ts";
import {
  DEFAULT_OPPORTUNITY_LEDGER_PATH,
  getActiveOpportunitiesFromEntries,
  getLatestOpportunitiesFromEntries,
  readOpportunityLedger,
  verifyOpportunityLedger,
} from "../server/researchOpportunityStore.ts";
import {
  DEFAULT_STUDY_LEDGER_PATH,
  getActiveStudiesFromEntries,
  getLatestStudiesFromEntries,
  readStudyLedger,
  verifyStudyLedger,
} from "../server/researchStudyStore.ts";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    const key = arg.slice(2, eq === -1 ? undefined : eq);
    if (eq !== -1) {
      flags[key] = arg.slice(eq + 1);
      continue;
    }
    const next = args[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = "true";
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return flags;
}

function usage(): string {
  return [
    "Usage: tsx scripts/dvl-research.ts <scan|agenda|studies|verify> [options]",
    "",
    "Commands (read-only):",
    "  scan     [--mandate path] [--opportunities path] [--snapshots-dir dir] [--skip-panel-check]",
    "  agenda   [--mandate path] [--opportunities path] [--studies path] [--skip-panel-check]",
    "  studies  [--studies path] [--status planned|running|continuing|closed_conclusive|closed_inconclusive|halted] [--limit n]",
    "  verify   [--opportunities path] [--studies path]",
  ].join("\n");
}

function loadRecentSnapshots(snapshotsDir: string): WeeklySnapshotV1[] {
  if (!fs.existsSync(snapshotsDir)) return [];
  const files = fs
    .readdirSync(snapshotsDir)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort();
  const snapshots: WeeklySnapshotV1[] = [];
  for (const file of files.slice(-8)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(snapshotsDir, file), "utf8")) as WeeklySnapshotV1;
      if (parsed && parsed.schema_version === "dvl-weekly-snapshot-v1") {
        snapshots.push(parsed);
      }
    } catch {
      // Skip unreadable snapshot files in read-only scan
    }
  }
  return snapshots;
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    console.log(usage());
    return;
  }
  const flags = parseFlags(rest);
  const mandatePath = flags.mandate ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const opportunitiesPath = path.resolve(flags.opportunities ?? DEFAULT_OPPORTUNITY_LEDGER_PATH);
  const studiesPath = path.resolve(flags.studies ?? DEFAULT_STUDY_LEDGER_PATH);
  const snapshotsDir = path.resolve(flags["snapshots-dir"] ?? "data/dvl/snapshots");

  if (command === "verify") {
    const opportunities = verifyOpportunityLedger(opportunitiesPath);
    const studies = verifyStudyLedger(studiesPath);
    console.log(
      JSON.stringify(
        {
          valid: opportunities.valid && studies.valid,
          opportunities,
          studies,
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "studies") {
    const state = readStudyLedger(studiesPath);
    const latest = getLatestStudiesFromEntries(state.studies);
    const statusFilter = flags.status?.trim() || null;
    const limitRaw = flags.limit !== undefined ? Number(flags.limit) : 50;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(200, Math.floor(limitRaw)) : 50;
    const filtered = statusFilter ? latest.filter((s) => s.status === statusFilter) : latest;
    console.log(
      JSON.stringify(
        {
          valid: true,
          head: state.head,
          entries: state.entries,
          active_count: getActiveStudiesFromEntries(state.studies).length,
          total_studies: latest.length,
          studies: filtered.slice(-limit).reverse(),
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "agenda") {
    const loaded = loadActiveMandate({
      mandatePath,
      skipPanelCheck: flags["skip-panel-check"] === "true",
    });
    const oppState = readOpportunityLedger(opportunitiesPath);
    const studyState = readStudyLedger(studiesPath);
    const plan = buildResearchAgenda({
      mandate: loaded.mandate,
      mandate_sha256: loaded.mandate_sha256,
      opportunities: oppState.opportunities,
      studies: studyState.studies,
    });
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  if (command === "scan") {
    const loaded = loadActiveMandate({
      mandatePath,
      skipPanelCheck: flags["skip-panel-check"] === "true",
    });
    const oppState = readOpportunityLedger(opportunitiesPath);
    const snapshots = loadRecentSnapshots(snapshotsDir);
    const result = detectResearchOpportunities({
      detected_at: new Date().toISOString(),
      mandate: {
        mandate_id: loaded.mandate.mandate_id,
        mandate_version: loaded.mandate.mandate_version,
        mandate_sha256: loaded.mandate_sha256,
      },
      snapshots,
      existing_opportunities: oppState.opportunities,
    });
    console.log(
      JSON.stringify(
        {
          read_only: true,
          snapshots_scanned: snapshots.length,
          active_opportunities: getActiveOpportunitiesFromEntries(oppState.opportunities).length,
          latest_opportunities: getLatestOpportunitiesFromEntries(oppState.opportunities).length,
          ...result,
        },
        null,
        2
      )
    );
    return;
  }

  throw new Error(`Unknown command "${command}".\n\n${usage()}`);
}

main();
