import path from "node:path";
import {
  inspectOfflineStore,
  migrateJsonFileToSqlite,
  previewJsonMigration,
} from "../server/sqliteStore.ts";

function main(args: string[]) {
  let from = path.resolve("data/processed/oasios_store.json");
  let to = path.resolve("data/processed/oasios_store.sqlite");
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (flags.has(arg)) throw Error("Duplicate migration argument");
    flags.add(arg);
    if (arg === "--from" || arg === "--to") {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw Error(`Missing path for ${arg}`);
      if (arg === "--from") from = path.resolve(value);
      else to = path.resolve(value);
    } else if (!["--verify", "--dry-run", "--force"].includes(arg)) {
      throw Error("Expected --from PATH --to PATH [--dry-run | --verify | --force]");
    }
  }
  const force = flags.has("--force");
  const preview = flags.has("--dry-run");
  const verify = flags.has("--verify");
  if (Number(force) + Number(preview) + Number(verify) > 1) {
    throw Error("Use only one of --force, --dry-run and --verify");
  }
  if (verify) return { stats: inspectOfflineStore(to) };
  if (preview) return { dry_run: true, ...previewJsonMigration(from, to) };
  const started = Date.now();
  const result = migrateJsonFileToSqlite(from, to, { force });
  return { elapsed_ms: Date.now() - started, ...result };
}

try {
  console.log(JSON.stringify({ ok: true, ...main(process.argv.slice(2)) }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "Migration failed" }));
  process.exitCode = 1;
}
