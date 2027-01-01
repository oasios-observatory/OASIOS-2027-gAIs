import path from "node:path";
import {
  DEFAULT_INVESTIGATION_LEDGER_PATH,
  getLatestInvestigationsFromEntries,
  readInvestigationLedger,
  verifyInvestigationLedger,
} from "../server/epistemicInvestigationStore.ts";
import {
  DEFAULT_EXCEPTION_LEDGER_PATH,
  getLatestExceptionsFromEntries,
  readExceptionLedger,
  verifyExceptionLedger,
} from "../server/exceptionRequestStore.ts";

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
    "Usage: tsx scripts/dvl-epistemic.ts <list|exceptions|verify> [options]",
    "",
    "Commands (read-only):",
    "  list        [--investigations path] [--status open|resolved_autonomous|deferred|escalated_exception] [--limit n]",
    "  exceptions  [--exceptions path] [--status open|approved_override|confirmed_defer|rejected|resolved] [--limit n]",
    "  verify      [--investigations path] [--exceptions path]",
  ].join("\n");
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    console.log(usage());
    return;
  }
  const flags = parseFlags(rest);
  const invPath = path.resolve(flags.investigations ?? DEFAULT_INVESTIGATION_LEDGER_PATH);
  const excPath = path.resolve(flags.exceptions ?? DEFAULT_EXCEPTION_LEDGER_PATH);
  const limitRaw = flags.limit !== undefined ? Number(flags.limit) : 50;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(200, Math.floor(limitRaw)) : 50;

  if (command === "verify") {
    const investigations = verifyInvestigationLedger(invPath);
    const exceptions = verifyExceptionLedger(excPath);
    console.log(
      JSON.stringify(
        {
          valid: investigations.valid && exceptions.valid,
          investigations,
          exceptions,
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "list") {
    const state = readInvestigationLedger(invPath);
    const latest = getLatestInvestigationsFromEntries(state.investigations);
    const statusFilter = flags.status?.trim() || null;
    const filtered = statusFilter ? latest.filter((e) => e.status === statusFilter) : latest;
    console.log(
      JSON.stringify(
        {
          valid: true,
          head: state.head,
          entries: state.entries,
          total_investigations: latest.length,
          investigations: filtered.slice(-limit).reverse(),
        },
        null,
        2
      )
    );
    return;
  }

  if (command === "exceptions") {
    const state = readExceptionLedger(excPath);
    const latest = getLatestExceptionsFromEntries(state.requests);
    const statusFilter = flags.status?.trim() || null;
    const filtered = statusFilter ? latest.filter((e) => e.status === statusFilter) : latest;
    console.log(
      JSON.stringify(
        {
          valid: true,
          head: state.head,
          entries: state.entries,
          open_count: latest.filter((e) => e.status === "open").length,
          total_exceptions: latest.length,
          exceptions: filtered.slice(-limit).reverse(),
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
