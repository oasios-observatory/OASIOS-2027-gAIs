import {
  createResearchBackup,
  restoreResearchBackup,
  verifyResearchBackup,
} from "../server/backupRecovery.ts";

function usage(): string {
  return [
    "Usage:",
    "  node --import tsx scripts/backup-research.ts backup --store <sqlite> [--dvl <dir>] --out <backupDir>",
    "  node --import tsx scripts/backup-research.ts verify --backup <backupDir>",
    "  node --import tsx scripts/backup-research.ts restore --backup <backupDir> --store <targetSqlite> [--dvl <targetDvlDir>]",
  ].join("\n");
}

function parseFlags(args: string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (!key.startsWith("--")) {
      throw new Error(`Unexpected argument: ${key}`);
    }
    const value = args[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for flag ${key}`);
    }
    if (flags.has(key)) {
      throw new Error(`Duplicate flag ${key}`);
    }
    flags.set(key, value);
    i += 1;
  }
  return flags;
}

function requireFlag(flags: Map<string, string>, name: string): string {
  const value = flags.get(name);
  if (!value) {
    throw new Error(`Missing required flag ${name}\n${usage()}`);
  }
  return value;
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command) {
    throw new Error(usage());
  }
  const flags = parseFlags(rest);

  if (command === "backup") {
    const report = createResearchBackup({
      storePath: requireFlag(flags, "--store"),
      dvlDir: flags.get("--dvl"),
      backupDir: requireFlag(flags, "--out"),
    });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (command === "verify") {
    const report = verifyResearchBackup(requireFlag(flags, "--backup"));
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (command === "restore") {
    const report = restoreResearchBackup({
      backupDir: requireFlag(flags, "--backup"),
      targetStorePath: requireFlag(flags, "--store"),
      targetDvlDir: flags.get("--dvl"),
    });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${command}\n${usage()}`);
}

try {
  main();
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
}
