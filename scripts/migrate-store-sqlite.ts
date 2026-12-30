import fs from "node:fs";
import path from "node:path";
import {
  OasiosSqliteDb,
  migrateJsonFileToSqlite,
} from "../server/sqliteStore.ts";

function parseArgs(argv: string[]): { from: string; to: string; force: boolean; verifyOnly: boolean } {
  let from = path.resolve(process.cwd(), "data/processed/oasios_store.json");
  let to = path.resolve(process.cwd(), "data/processed/oasios_store.sqlite");
  let force = false;
  let verifyOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--from" && argv[i + 1]) {
      from = path.resolve(argv[++i]);
    } else if (arg === "--to" && argv[i + 1]) {
      to = path.resolve(argv[++i]);
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "--verify") {
      verifyOnly = true;
    }
  }
  return { from, to, force, verifyOnly };
}

function main(): void {
  const { from, to, force, verifyOnly } = parseArgs(process.argv.slice(2));

  if (verifyOnly) {
    if (!fs.existsSync(to)) {
      console.error(`SQLite store not found: ${to}`);
      process.exitCode = 1;
      return;
    }
    const db = new OasiosSqliteDb(to);
    try {
      const stats = db.getStats();
      console.log(JSON.stringify({ ok: true, stats }, null, 2));
    } finally {
      db.close();
    }
    return;
  }

  if (!fs.existsSync(from)) {
    console.error(`Source JSON store not found: ${from}`);
    process.exitCode = 1;
    return;
  }
  if (fs.existsSync(to) && !force) {
    console.error(
      `Target SQLite store already exists: ${to}\nPass --force to rebuild it (original JSON is always preserved).`
    );
    process.exitCode = 1;
    return;
  }

  const startedAt = Date.now();
  const result = migrateJsonFileToSqlite(from, to);
  const elapsedMs = Date.now() - startedAt;

  console.log(
    JSON.stringify(
      {
        ok: true,
        elapsed_ms: elapsedMs,
        ...result,
      },
      null,
      2
    )
  );
}

main();
