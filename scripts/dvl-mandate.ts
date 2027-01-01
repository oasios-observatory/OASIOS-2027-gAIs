import path from "node:path";
import { DVL_ONTOLOGY_VERSION } from "../server/dvlForecastRunner.ts";
import {
  DEFAULT_DECISION_LEDGER_PATH,
  readDecisionEvents,
  summarizeDecisionLedger,
  verifyDecisionLedger,
} from "../server/researchDecisionStore.ts";
import {
  ALL_ACTION_KINDS,
  DEFAULT_RESEARCH_MANDATE_PATH,
  authorizeAction,
  inspectMandateStatus,
  loadActiveMandate,
  type ActionKind,
  type DvlMilestone,
} from "../server/researchMandate.ts";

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
    "Usage: tsx scripts/dvl-mandate.ts <verify|check-action|decisions|summary> [options]",
    "",
    "Commands (read-only):",
    "  verify        [--mandate path] [--expected-sha256 sha] [--skip-panel-check]",
    "  check-action  --action <ActionKind> [--mandate path] [--milestone D0..D5] [--ontology 1.0|2.0] [--store path]",
    "  decisions     [--ledger path] [--limit n] [--outcome auto_approved|blocked|escalated|halted]",
    "  summary       [--mandate path] [--ledger path]",
  ].join("\n");
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    console.log(usage());
    return;
  }
  const flags = parseFlags(rest);
  const mandatePath = flags.mandate ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const ledgerPath = path.resolve(flags.ledger ?? DEFAULT_DECISION_LEDGER_PATH);

  if (command === "verify") {
    const result = inspectMandateStatus({
      mandatePath,
      expectedMandateSha256: flags["expected-sha256"] ?? null,
      skipPanelCheck: flags["skip-panel-check"] === "true",
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.valid) process.exitCode = 1;
    return;
  }

  if (command === "check-action") {
    const action = flags.action as ActionKind | undefined;
    if (!action || !(ALL_ACTION_KINDS as readonly string[]).includes(action)) {
      throw new Error(
        `Missing or invalid --action. Expected one of: ${ALL_ACTION_KINDS.join(", ")}`
      );
    }
    const loaded = loadActiveMandate({
      mandatePath,
      skipPanelCheck: flags["skip-panel-check"] === "true",
    });
    const result = authorizeAction(loaded, action, {
      ontologyVersion: (flags.ontology ?? DVL_ONTOLOGY_VERSION) as "1.0" | "2.0",
      milestone: flags.milestone as DvlMilestone | undefined,
      storePath: flags.store,
      panelVersion: loaded.panel_match.actual_version ?? undefined,
      panelSha256: loaded.panel_match.actual_sha256 ?? undefined,
    });
    console.log(
      JSON.stringify(
        {
          mandate_id: loaded.mandate.mandate_id,
          mandate_version: loaded.mandate.mandate_version,
          mandate_sha256: loaded.mandate_sha256,
          action,
          ...result,
        },
        null,
        2
      )
    );
    if (!result.allowed) process.exitCode = 1;
    return;
  }

  if (command === "decisions") {
    const verified = verifyDecisionLedger(ledgerPath);
    const read = readDecisionEvents(ledgerPath);
    const outcomeFilter = flags.outcome;
    const limit = flags.limit ? Math.max(1, Number(flags.limit)) : 50;
    const filtered = outcomeFilter
      ? read.decisions.filter((d) => d.outcome === outcomeFilter)
      : read.decisions;
    console.log(
      JSON.stringify(
        {
          ledger_path: ledgerPath,
          valid: verified.valid,
          head: verified.head,
          total: verified.entries,
          returned: Math.min(limit, filtered.length),
          decisions: filtered.slice(-limit).reverse(),
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "summary") {
    const mandate = inspectMandateStatus({ mandatePath });
    const decisions = summarizeDecisionLedger(ledgerPath);
    console.log(
      JSON.stringify(
        {
          mandate_valid: mandate.valid,
          mandate_id: mandate.mandate?.mandate_id ?? null,
          mandate_version: mandate.mandate?.mandate_version ?? null,
          mandate_sha256: mandate.mandate_sha256,
          status: mandate.mandate?.status ?? null,
          exception_category: mandate.exception_category,
          panel_match: mandate.panel_match,
          errors: mandate.errors,
          decisions,
        },
        null,
        2
      )
    );
    if (!mandate.valid) process.exitCode = 1;
    return;
  }

  throw new Error(`Unknown command "${command}".\n${usage()}`);
}

try {
  main();
} catch (err) {
  console.error("DVL mandate CLI failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
