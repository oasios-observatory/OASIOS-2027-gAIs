#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function readVersionInfo() {
  const versionPath = path.join(ROOT_DIR, "src", "constants", "version.ts");
  try {
    const raw = fs.readFileSync(versionPath, "utf-8");
    const rev = raw.match(/export const APP_REVISION\s*=\s*"([^"]+)"/)?.[1];
    const eng = raw.match(/export const ENGINE_COMPAT_VERSION\s*=\s*"([^"]+)"/)?.[1];
    return {
      revision: rev || "1.0.0-rc.1",
      engine: eng || "0.9.0",
    };
  } catch {
    return { revision: "1.0.0-rc.1", engine: "0.9.0" };
  }
}

const VERSION = readVersionInfo();

function parseArgs(argv) {
  const opts = {
    mode: "prod",
    port: null,
    host: null,
    noBuild: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--dev") opts.mode = "dev";
    else if (a === "--prod") opts.mode = "prod";
    else if (a === "--no-build") opts.noBuild = true;
    else if (a === "--port" && argv[i + 1]) {
      opts.port = argv[i + 1];
      i += 1;
    } else if (a === "--host" && argv[i + 1]) {
      opts.host = argv[i + 1];
      i += 1;
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    }
  }
  return opts;
}

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf-8");
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function printHelp() {
  console.log(`OASIOS Observatory v${VERSION.revision} (engine ${VERSION.engine}) — Cross-Platform Local Runner

Usage:
  node scripts/start-local.mjs [OPTIONS]
  npm run start:local -- [OPTIONS]

Options:
  --prod            Run production server with static dist/ (default)
  --dev             Run Vite middleware + Express API in development mode
  --port <port>     Override HTTP port (default: PORT from .env or 3000)
  --host <host>     Override bind address (default: HOST from .env or 127.0.0.1)
  --no-build        Skip automatic vite build when dist/ is missing
  -h, --help        Show this help message

Troubleshooting:
  - Missing dependencies or build errors? Run: npm run setup
  - Check local system health & port status:  npm run doctor
  - Port already in use? Try:                 npm run start:local -- --port 3001
`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  process.chdir(ROOT_DIR);
  loadDotEnv(path.join(ROOT_DIR, ".env"));

  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 24 || (major === 24 && minor < 12)) {
    console.error(
      `[OASIOS] Node.js v${process.versions.node} detected; Node.js >= 24.12 is required.\n` +
        `Please install Node.js 24 LTS from https://nodejs.org/ or via nvm, then run: npm run setup`
    );
    process.exit(1);
  }

  const tsxCli = path.join(ROOT_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  if (!fs.existsSync(tsxCli)) {
    console.error(
      `[OASIOS] Dependencies are not installed (missing ${tsxCli}).\n` +
        `Run the installer first:\n  npm run setup\n(or: npm install && npm run build)`
    );
    process.exit(1);
  }

  fs.mkdirSync(path.join(ROOT_DIR, "data", "processed"), { recursive: true });
  fs.mkdirSync(path.join(ROOT_DIR, "reports"), { recursive: true });

  const distIndex = path.join(ROOT_DIR, "dist", "index.html");
  if (opts.mode === "prod" && !opts.noBuild && !fs.existsSync(distIndex)) {
    console.log("[OASIOS] Production dist/ bundle missing — running npm run build...");
    const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
    const buildRes = spawnSync(npmBin, ["run", "build"], {
      cwd: ROOT_DIR,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (buildRes.status !== 0) {
      console.error("[OASIOS] Frontend build failed. Fix errors above or run 'npm run start:local -- --dev'.");
      process.exit(buildRes.status ?? 1);
    }
  }

  const env = { ...process.env };
  env.NODE_ENV = opts.mode === "dev" ? "development" : "production";
  if (opts.port) {
    env.PORT = String(opts.port);
  } else if (!env.PORT) {
    env.PORT = "3000";
  }
  if (opts.host) {
    env.HOST = String(opts.host);
  } else if (!env.HOST) {
    env.HOST = "127.0.0.1";
  }

  const serverArgs = [tsxCli, "server.ts"];
  if (opts.port) {
    serverArgs.push("--port", String(opts.port));
  }
  if (env.HOST) {
    serverArgs.push("--host", String(env.HOST));
  }

  const child = spawn(process.execPath, serverArgs, {
    cwd: ROOT_DIR,
    env,
    stdio: "inherit",
  });

  const forwardSignal = (sig) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code, signal) => {
    if (signal) process.exit(0);
    process.exit(code ?? 0);
  });
}

main();
