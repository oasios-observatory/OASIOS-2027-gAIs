import fs from "node:fs";
import path from "node:path";
import {
  getCycleStatus,
  getMostRecentlyClosedIsoUtcWeek,
  recordDailySyncCheckpoint,
  recordWriterConflictSkip,
  runWeeklyCycle,
  withCycleLockAsync,
} from "../server/dvlCycleOrchestrator.ts";
import { DVL_ONTOLOGY_VERSION } from "../server/dvlForecastRunner.ts";
import type { DvlModelId } from "../server/dvlModels.ts";
import { withSourceGovernanceOverrides } from "../server/feedConnectors.ts";
import {
  operationalStore,
  persistResearchCollection,
  readResearchInput,
} from "../server/researchDataAccess.ts";
import { appendDecisionEventSafe } from "../server/researchDecisionStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  MandateValidationError,
  authorizeAction,
  loadActiveMandate,
} from "../server/researchMandate.ts";
import {
  DailyBudgetExceededError,
  createResourceTracker,
  evaluatePreFlightHttpBudget,
} from "../server/resourceAccounting.ts";
import { runScheduledCollection } from "../server/scheduledCollector.ts";
import { loadSourcePanel } from "../server/sourcePanel.ts";

const FORBIDDEN_CLOCK_FLAGS = ["recorded-at", "resolved-at", "frozen-at", "at", "now"];

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    const key = arg.slice(2, eq === -1 ? undefined : eq);
    if (FORBIDDEN_CLOCK_FLAGS.includes(key)) {
      throw new Error(
        `Unattended cycle commands use the live process clock. Remove --${key}.`
      );
    }
    if (Object.hasOwn(flags, key)) {
      throw new Error(`Duplicate option --${key}.`);
    }
    if (eq !== -1) {
      flags[key] = arg.slice(eq + 1);
      continue;
    }
    const val = args[i + 1];
    if (val === undefined || val.startsWith("--")) {
      flags[key] = "true";
    } else {
      flags[key] = val;
      i += 1;
    }
  }
  return flags;
}

function printUsage(): void {
  console.log(
    [
      "Usage: tsx scripts/dvl-cycle.ts <daily|weekly|status> [options]",
      "",
      "Commands:",
      "  daily   [--store path] [--dvl-dir dir] [--out digestDir] [--limit n] [--stale-hours n] [--dry-run] [--mandate path] [--expected-mandate-sha256 sha]",
      "          Runs scheduled feed sync. Persists to --store unless --dry-run is set.",
      "          Note: SQLite single-writer lock requires the web server to be stopped during live writes.",
      "  weekly  [--week YYYY-Www] [--store path] [--dvl-dir dir] [--categories a,b] [--models m1,m2] [--mandate path] [--expected-mandate-sha256 sha]",
      "          Executes freeze -> resolve -> score -> register -> brief idempotently with resume.",
      "  status  [--dvl-dir dir]",
      "          Read-only summary of cycle checkpoints, lock state, and open exceptions.",
    ].join("\n")
  );
}

async function runDaily(flags: Record<string, string>): Promise<void> {
  const storePath = path.resolve(flags.store ?? operationalStore);
  const dvlDir = path.resolve(flags["dvl-dir"] ?? "data/dvl");
  const outputDir = path.resolve(flags.out ?? "reports/digests");
  const limitPerFeed = Number(flags.limit ?? "6");
  const staleAfterHours = Number(flags["stale-hours"] ?? "48");
  const dryRun = flags["dry-run"] === "true";
  const mandatePath = flags.mandate ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const expectedMandateSha256 = flags["expected-mandate-sha256"] ?? null;
  const decisionFile = path.join(dvlDir, "decisions.jsonl");
  const execFile = path.join(dvlDir, "execution_events.jsonl");

  // Fail closed early if the web server or another writer holds SQLite's writer lock.
  // Writer conflicts are recorded separately from consecutive failed cycles.
  if (!dryRun && fs.existsSync(`${storePath}.writer.lock`)) {
    const reason = `SQLite writer lock active at ${storePath}.writer.lock. Stop the web server before unattended CLI sync or pass --dry-run.`;
    recordWriterConflictSkip({
      dvlDir,
      action: "d0_daily_sync",
      reason,
      mandatePath,
      decisionLedger: decisionFile,
      executionLedger: execFile,
    });
    throw new Error(reason);
  }

  let output: Record<string, unknown> | null = null;
  await withCycleLockAsync(dvlDir, "daily", async () => {
    const tracker = createResourceTracker({ trackedDir: dvlDir });
    const loadedPanel = loadSourcePanel();

    let activeMandate;
    try {
      activeMandate = loadActiveMandate({
        mandatePath,
        expectedMandateSha256,
        panel: loadedPanel,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const category =
        err instanceof MandateValidationError ? err.exception_category : "mandate_invalid";
      const meta = err instanceof MandateValidationError ? err : null;
      appendDecisionEventSafe(
        decisionFile,
        {
          mandate_id: meta?.mandate_id ?? null,
          mandate_version: meta?.mandate_version ?? null,
          mandate_sha256: meta?.mandate_sha256 ?? null,
          action: "d0_daily_sync",
          outcome: "halted",
          exception_category: category,
          reason: message,
          resource_snapshot: tracker.snapshot(),
        },
        { executionLedgerPath: execFile }
      );
      throw err;
    }

    const auth = authorizeAction(activeMandate, "d0_daily_sync", {
      ontologyVersion: DVL_ONTOLOGY_VERSION as "1.0" | "2.0",
      milestone: "D0",
      storePath: dryRun ? undefined : storePath,
      panelVersion: loadedPanel.panel.panel_version,
      panelSha256: loadedPanel.panel_sha256,
      resourceSnapshot: tracker.snapshot(),
    });
    appendDecisionEventSafe(
      decisionFile,
      {
        mandate_id: activeMandate.mandate.mandate_id,
        mandate_version: activeMandate.mandate.mandate_version,
        mandate_sha256: activeMandate.mandate_sha256,
        action: "d0_daily_sync",
        outcome: auth.outcome,
        exception_category: auth.exception_category,
        reason: auth.reason,
        resource_snapshot: tracker.snapshot(),
      },
      { executionLedgerPath: auth.allowed ? undefined : execFile }
    );
    if (!auth.allowed) {
      throw new Error(`[${auth.exception_category ?? "unauthorized_action"}] ${auth.reason}`);
    }

    const { feeds, signals, governance, descriptor } = readResearchInput(storePath);
    if (!dryRun && descriptor.mode !== "sqlite") {
      throw new Error("JSON inputs are read-only. Pass --dry-run or use a SQLite store.");
    }
    const existingHashes = new Set(signals.map((s) => s.content_hash));

    let attemptedRunId: string | null = null;
    let attemptedDigestSha256: string | null = null;
    let attemptedFeedsSucceeded: number | null = null;
    let attemptedFeedsFailed: number | null = null;

    try {
      const enabledFeedsCount = feeds.filter((f) => f.enabled).length;
      const preBudget = evaluatePreFlightHttpBudget(
        tracker.snapshot(),
        enabledFeedsCount,
        activeMandate.mandate.resource_budgets
      );
      if (!preBudget.ok) {
        const budgetErr = new DailyBudgetExceededError(
          "pre_flight",
          preBudget.exceeded,
          preBudget.snapshot
        );
        appendDecisionEventSafe(
          decisionFile,
          {
            mandate_id: activeMandate.mandate.mandate_id,
            mandate_version: activeMandate.mandate.mandate_version,
            mandate_sha256: activeMandate.mandate_sha256,
            action: "d0_daily_sync",
            outcome: "escalated",
            exception_category: "budget_exceeded",
            reason: budgetErr.message,
            resource_snapshot: preBudget.snapshot,
          },
          { executionLedgerPath: execFile }
        );
        throw budgetErr;
      }

      const { digest, new_signals, updated_feeds, digest_path } =
        await withSourceGovernanceOverrides(governance, () =>
          runScheduledCollection({
            researchInput: descriptor,
            feeds,
            existingContentHashes: existingHashes,
            limitPerFeed: Number.isFinite(limitPerFeed) ? limitPerFeed : 6,
            staleAfterHours: Number.isFinite(staleAfterHours) ? staleAfterHours : 48,
            outputDir,
            panel: loadedPanel.panel,
            panelSha256: loadedPanel.panel_sha256,
          })
        );

      attemptedRunId = digest.run_id;
      attemptedDigestSha256 = digest.digest_sha256;
      attemptedFeedsSucceeded = digest.totals.feeds_succeeded;
      attemptedFeedsFailed = digest.totals.feeds_failed;

      tracker.recordHttpRequests(digest.totals.feeds_succeeded + digest.totals.feeds_failed);
      const postBudget = tracker.checkBudgets(activeMandate.mandate.resource_budgets);
      if (!postBudget.ok) {
        const budgetErr = new DailyBudgetExceededError(
          "post_collection",
          postBudget.exceeded,
          postBudget.snapshot
        );
        appendDecisionEventSafe(
          decisionFile,
          {
            mandate_id: activeMandate.mandate.mandate_id,
            mandate_version: activeMandate.mandate.mandate_version,
            mandate_sha256: activeMandate.mandate_sha256,
            action: "d0_daily_sync",
            outcome: "escalated",
            exception_category: "budget_exceeded",
            reason: `${budgetErr.message} Persistence aborted (fail-closed).`,
            resource_snapshot: postBudget.snapshot,
          },
          { executionLedgerPath: execFile, sourceRunId: digest.run_id }
        );
        throw budgetErr;
      }

      const persistence = dryRun
        ? null
        : persistResearchCollection(
            storePath,
            descriptor.revision,
            new_signals,
            updated_feeds,
            digest
          );

      const attemptsAdded = persistence?.attempts_added ?? 0;
      recordDailySyncCheckpoint({
        dvlDir,
        mandate: {
          mandate_id: activeMandate.mandate.mandate_id,
          mandate_version: activeMandate.mandate.mandate_version,
          mandate_sha256: activeMandate.mandate_sha256,
        },
        checkpoint: {
          status: "completed",
          recorded_at: new Date().toISOString(),
          mode: dryRun ? "dry_run" : "write_store",
          run_id: digest.run_id,
          digest_sha256: digest.digest_sha256,
          attempts_added: attemptsAdded,
          feeds_succeeded: digest.totals.feeds_succeeded,
          feeds_failed: digest.totals.feeds_failed,
          error: null,
        },
      });

      output = {
        command: "daily",
        mode: dryRun ? "dry_run" : "write_store",
        mandate_id: activeMandate.mandate.mandate_id,
        mandate_sha256: activeMandate.mandate_sha256,
        run_id: digest.run_id,
        digest_path,
        digest_sha256: digest.digest_sha256,
        attempts_added: attemptsAdded,
        totals: digest.totals,
        resource_snapshot: postBudget.snapshot,
        persistence,
        failed_sources: digest.failed_sources,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDailySyncCheckpoint({
        dvlDir,
        mandate: {
          mandate_id: activeMandate.mandate.mandate_id,
          mandate_version: activeMandate.mandate.mandate_version,
          mandate_sha256: activeMandate.mandate_sha256,
        },
        checkpoint: {
          status: "failed",
          recorded_at: new Date().toISOString(),
          mode: dryRun ? "dry_run" : "write_store",
          run_id: attemptedRunId,
          digest_sha256: attemptedDigestSha256,
          attempts_added: 0,
          feeds_succeeded: attemptedFeedsSucceeded,
          feeds_failed: attemptedFeedsFailed,
          error: message,
        },
      });
      throw err;
    }
  });

  console.log(JSON.stringify(output, null, 2));
}

function runWeekly(flags: Record<string, string>): void {
  const storePath = flags.store ? path.resolve(flags.store) : undefined;
  const dvlDir = path.resolve(flags["dvl-dir"] ?? "data/dvl");
  const isoWeek = flags.week ?? getMostRecentlyClosedIsoUtcWeek(new Date());
  const mandatePath = flags.mandate ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const expectedMandateSha256 = flags["expected-mandate-sha256"] ?? null;
  const categories = flags.categories
    ? flags.categories
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const models = flags.models
    ? (flags.models
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as DvlModelId[])
    : undefined;

  const result = runWeeklyCycle({
    dvlDir,
    isoWeek,
    storePath,
    categories,
    models,
    mandatePath,
    expectedMandateSha256,
  });

  console.log(JSON.stringify(result, null, 2));
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    printUsage();
    return;
  }
  const flags = parseFlags(rest);
  if (flags.help === "true") {
    printUsage();
    return;
  }

  if (command === "daily") {
    await runDaily(flags);
  } else if (command === "weekly") {
    runWeekly(flags);
  } else if (command === "status") {
    const dvlDir = path.resolve(flags["dvl-dir"] ?? "data/dvl");
    console.log(JSON.stringify(getCycleStatus(dvlDir), null, 2));
  } else {
    throw new Error(`Unknown command "${command}". Expected daily, weekly, or status.`);
  }
}

main().catch((err) => {
  console.error("DVL cycle failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
