import { readFileSync } from "node:fs";
import { generateWeeklyHypotheses } from "../server/hypothesisGenerator.ts";
import { generateEightWeekTrialReport } from "../server/hypothesisTrialReport.ts";
import type { HypothesisResolutionOutcome } from "../server/hypothesisStore.ts";
import {
  approveHypothesis,
  disputeHypothesis,
  editHypothesis,
  expireOverdueHypotheses,
  rejectHypothesis,
  resolveHypothesis,
} from "../server/hypothesisWorkflow.ts";
import { readTopicPoolLedger } from "../server/topicPoolStore.ts";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function parseFlags(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const val = args[i + 1];
    if (val === undefined || val.startsWith("--")) out[key] = "true";
    else {
      out[key] = val;
      i += 1;
    }
  }
  return out;
}

try {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  if (command === "generate") {
    const ledgerPath = flags.ledger;
    const snapshotPath = flags.snapshot;
    const targetWeek = flags["target-week"];
    if (!ledgerPath || !snapshotPath || !targetWeek) {
      throw new Error(
        "Usage: dvl-hypotheses generate --ledger FILE --snapshot weekly.json --target-week YYYY-Www [--priors priors.json] [--topics pool.jsonl] [--recorded-at ISO]"
      );
    }
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as WeeklySnapshotV1;
    const priorSnapshots = flags.priors
      ? (JSON.parse(readFileSync(flags.priors, "utf8")) as WeeklySnapshotV1[])
      : [];
    const approvedTopics = flags.topics ? readTopicPoolLedger(flags.topics).topics : [];
    const recordedAt = flags["recorded-at"] ? new Date(flags["recorded-at"]) : new Date();
    console.log(
      JSON.stringify(
        generateWeeklyHypotheses({
          ledgerPath,
          snapshot,
          priorSnapshots,
          targetWeek,
          approvedTopics,
          recordedAt,
        }),
        null,
        2
      )
    );
  } else if (command === "review") {
    const ledgerPath = flags.ledger;
    const hypothesisId = flags.id;
    const decision = flags.decision;
    const reviewer = flags.reviewer ?? "human-reviewer";
    const at = flags.at ? new Date(flags.at) : new Date();
    if (!ledgerPath || !hypothesisId || !decision) {
      throw new Error(
        "Usage: dvl-hypotheses review --ledger FILE --id ID --decision approve|edit|reject [--reviewer ID] [--reason TEXT] [--patch JSON] [--at ISO]"
      );
    }
    if (decision === "approve") {
      console.log(
        JSON.stringify(
          approveHypothesis({ ledgerPath, hypothesisId, approvedBy: reviewer, approvedAt: at, reason: flags.reason }),
          null,
          2
        )
      );
    } else if (decision === "reject") {
      console.log(
        JSON.stringify(
          rejectHypothesis({ ledgerPath, hypothesisId, rejectedBy: reviewer, reason: flags.reason ?? "", rejectedAt: at }),
          null,
          2
        )
      );
    } else if (decision === "edit") {
      const patch = flags.patch ? JSON.parse(flags.patch) : {};
      console.log(
        JSON.stringify(
          editHypothesis({
            ledgerPath,
            parentHypothesisId: hypothesisId,
            patch,
            editReason: flags.reason ?? "",
            editedBy: reviewer,
            editedAt: at,
          }),
          null,
          2
        )
      );
    } else {
      throw new Error(`Invalid review decision "${decision}" (expected approve|edit|reject).`);
    }
  } else if (command === "expire") {
    const ledgerPath = flags.ledger;
    if (!ledgerPath) throw new Error("Usage: dvl-hypotheses expire --ledger FILE [--now ISO]");
    const now = flags.now ? new Date(flags.now) : new Date();
    console.log(JSON.stringify(expireOverdueHypotheses({ ledgerPath, now }), null, 2));
  } else if (command === "resolve") {
    const ledgerPath = flags.ledger;
    const hypothesisId = flags.id;
    if (!ledgerPath || !hypothesisId) {
      throw new Error(
        "Usage: dvl-hypotheses resolve --ledger FILE --id ID [--snapshot target.json | --outcome true|false|ambiguous|insufficient_data --evidence-ref REF --reviewer ID] [--at ISO]"
      );
    }
    const targetSnapshot = flags.snapshot
      ? (JSON.parse(readFileSync(flags.snapshot, "utf8")) as WeeklySnapshotV1)
      : undefined;
    const resolvedAt = flags.at ? new Date(flags.at) : new Date();
    console.log(
      JSON.stringify(
        resolveHypothesis({
          ledgerPath,
          hypothesisId,
          targetSnapshot,
          observedExternal: flags.outcome as HypothesisResolutionOutcome | undefined,
          evidenceRef: flags["evidence-ref"],
          resolvedBy: flags.reviewer,
          resolutionNote: flags.note,
          resolvedAt,
        }),
        null,
        2
      )
    );
  } else if (command === "dispute") {
    const ledgerPath = flags.ledger;
    const hypothesisId = flags.id;
    const disputeReason = flags.reason;
    const disputedBy = flags.reviewer ?? "reviewer";
    if (!ledgerPath || !hypothesisId || !disputeReason) {
      throw new Error("Usage: dvl-hypotheses dispute --ledger FILE --id ID --reason TEXT [--reviewer ID] [--at ISO]");
    }
    const disputedAt = flags.at ? new Date(flags.at) : new Date();
    console.log(
      JSON.stringify(
        disputeHypothesis({ ledgerPath, hypothesisId, disputedBy, disputeReason, disputedAt }),
        null,
        2
      )
    );
  } else if (command === "trial-8w") {
    const ledgerPath = flags.ledger;
    if (!ledgerPath) throw new Error("Usage: dvl-hypotheses trial-8w --ledger FILE [--weeks W1,W2,...]");
    const weeks = flags.weeks ? flags.weeks.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    console.log(JSON.stringify(generateEightWeekTrialReport({ ledgerPath, weeks }), null, 2));
  } else {
    throw new Error("Usage: dvl-hypotheses generate|review|expire|resolve|dispute|trial-8w [options]");
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
