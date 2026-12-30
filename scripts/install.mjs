#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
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

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  blue: "\x1b[34m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  dim: "\x1b[2m",
};

const info = (msg) => console.log(`${c.blue}[OASIOS]${c.reset} ${msg}`);
const ok = (msg) => console.log(`${c.green}[OK]${c.reset} ${msg}`);
const warn = (msg) => console.log(`${c.yellow}[WARN]${c.reset} ${msg}`);
const fail = (msg) => console.error(`${c.red}[ERROR]${c.reset} ${msg}`);

function parseArgs(argv) {
  const opts = {
    checkOnly: false,
    withOllama: false,
    noBuild: false,
    yes: false,
    port: null,
    model: "Gemma3:4b",
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check" || a === "--doctor") opts.checkOnly = true;
    else if (a === "--with-ollama") opts.withOllama = true;
    else if (a === "--no-build") opts.noBuild = true;
    else if (a === "-y" || a === "--yes") opts.yes = true;
    else if (a === "--port" && argv[i + 1]) {
      opts.port = Number(argv[i + 1]);
      i += 1;
    } else if (a === "--model" && argv[i + 1]) {
      opts.model = argv[i + 1];
      i += 1;
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    } else {
      warn(`Unknown argument ignored: ${a}`);
    }
  }
  return opts;
}

function readOllamaDefaultModel() {
  const cfgPath = path.join(ROOT_DIR, "config", "ollama.json");
  if (!fs.existsSync(cfgPath)) return "Gemma3:4b";
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
    return parsed?.model || parsed?.default_model || parsed?.models?.pipeline_default || "Gemma3:4b";
  } catch {
    return "Gemma3:4b";
  }
}

function printEmbeddedGuide(port, model) {
  const platform = os.platform();
  const osLabel =
    platform === "win32"
      ? "Windows"
      : platform === "darwin"
      ? "macOS"
      : "Linux";

  console.log(`
${c.bold}====================================================================${c.reset}
${c.bold}  OASIOS Observatory v${VERSION.revision} (engine ${VERSION.engine}) — Local Setup & Run Guide${c.reset}
${c.bold}====================================================================${c.reset}
  App Revision  : v${VERSION.revision} (package.json stays ${VERSION.engine} for reference fingerprints)
  Detected OS   : ${osLabel} (${os.arch()})
  Workspace     : ${ROOT_DIR}
  Configured URL: http://localhost:${port}
  Data Store    : ${path.join(ROOT_DIR, "data", "processed", "oasios_store.sqlite")}
  Ollama Config : ${path.join(ROOT_DIR, "config", "ollama.json")} (default: ${model})

${c.cyan}1. Start the Application Locally${c.reset}
  Recommended (cross-platform production server + SPA UI):
    npm run start:local

  Development mode (Vite dev middleware + hot reload API):
    npm run dev

  Custom port (if ${port} is busy):
    npm run start:local -- --port 3001

${c.cyan}2. Health Check & Diagnostics${c.reset}
  Run anytime to verify Node, dependencies, dist/, .env, and server boot:
    npm run doctor

  Verify API live response after starting:
    curl http://localhost:${port}/api/health

${c.cyan}3. Optional Local LLM (Ollama — offline deterministic fallback works without it)${c.reset}`);
  if (platform === "win32") {
    console.log(`  Install Ollama for Windows: https://ollama.com/download/windows
  Then in PowerShell:
    ollama pull ${model}`);
  } else if (platform === "darwin") {
    console.log(`  Install Ollama for macOS:   https://ollama.com/download/mac  (or: brew install ollama)
  Then run:
    ollama pull ${model}`);
  } else {
    console.log(`  Install Ollama for Linux:   curl -fsSL https://ollama.com/install.sh | sh
  Then run:
    ollama serve &
    ollama pull ${model}`);
  }
  console.log(`
${c.cyan}4. Why Previous Local Startups May Have Failed (Fixed in this Setup)${c.reset}
  - Express 5 production route compatibility: fixed wildcard route crash in server.ts.
  - Node 24 TypeScript execution: 'npm run start:local' & 'npm run dev'
    invoke local tsx explicitly instead of relying on unflagged node TS stripping.
  - Missing .env or dist/: 'npm run setup' creates .env and verifies dist/index.html.
${c.bold}====================================================================${c.reset}
`);
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, "0.0.0.0");
  });
}

function findEphemeralPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 3999;
      srv.close(() => resolve(port));
    });
  });
}

function readEnvPort() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return 3000;
  const raw = fs.readFileSync(envPath, "utf-8");
  const m = raw.match(/^PORT\s*=\s*(\d+)/m);
  return m ? Number(m[1]) : 3000;
}

function ensureEnvFile(port) {
  const envPath = path.join(ROOT_DIR, ".env");
  const examplePath = path.join(ROOT_DIR, ".env.example");
  if (fs.existsSync(envPath)) {
    let content = fs.readFileSync(envPath, "utf-8");
    if (port && !/^PORT=/m.test(content)) {
      content += `\nPORT=${port}\n`;
      fs.writeFileSync(envPath, content, "utf-8");
    } else if (port) {
      content = content.replace(/^PORT=.*/m, `PORT=${port}`);
      fs.writeFileSync(envPath, content, "utf-8");
    }
    ok(`Environment file ready: ${envPath}`);
    return;
  }

  let content = fs.existsSync(examplePath)
    ? fs.readFileSync(examplePath, "utf-8")
    : "PORT=3000\nLOG_LEVEL=INFO\nOLLAMA_HOST=http://localhost:11434\n";
  if (port) {
    if (/^PORT=/m.test(content)) {
      content = content.replace(/^PORT=.*/m, `PORT=${port}`);
    } else {
      content = `PORT=${port}\n` + content;
    }
  }
  fs.writeFileSync(envPath, content, "utf-8");
  ok(`Created ${envPath} from template (PORT=${port || 3000})`);
}

function runNpm(args) {
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  return spawnSync(npmBin, args, {
    cwd: ROOT_DIR,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}

async function checkOllama(model) {
  const host = (process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");
  try {
    const res = await fetch(`${host}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return { reachable: false, hasModel: false };
    const json = await res.json();
    const models = Array.isArray(json.models) ? json.models.map((m) => m.name) : [];
    const hasModel = models.some(
      (n) => n === model || n.startsWith(`${model}:`) || n.startsWith(model.split(":")[0])
    );
    return { reachable: true, hasModel, models };
  } catch {
    return { reachable: false, hasModel: false };
  }
}

async function smokeTestProductionServer() {
  const tsxCli = path.join(ROOT_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  if (!fs.existsSync(tsxCli)) {
    return { passed: false, reason: "tsx CLI missing in node_modules" };
  }

  const probePort = await findEphemeralPort();
  const child = spawn(
    process.execPath,
    [tsxCli, "server.ts", "--port", String(probePort)],
    {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(probePort),
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let logs = "";
  child.stdout?.on("data", (d) => {
    logs += d.toString();
  });
  child.stderr?.on("data", (d) => {
    logs += d.toString();
  });

  try {
    const deadline = Date.now() + 12000;
    let healthOk = false;
    let lastErr = "";

    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        return {
          passed: false,
          reason: `Server exited early with code ${child.exitCode}`,
          logs,
        };
      }
      try {
        const res = await fetch(`http://127.0.0.1:${probePort}/api/health`, {
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          const body = await res.json();
          if (body?.status === "ok") {
            healthOk = true;
            break;
          }
        }
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    if (!healthOk) {
      return {
        passed: false,
        reason: `Timed out waiting for /api/health (${lastErr || "no response"})`,
        logs,
      };
    }

    // Verify Express 5 SPA route does not crash and serves index.html (or 503 build notice if --no-build)
    const rootRes = await fetch(`http://127.0.0.1:${probePort}/nonexistent-spa-route`, {
      signal: AbortSignal.timeout(2000),
    });
    const distBuilt = fs.existsSync(path.join(ROOT_DIR, "dist", "index.html"));
    if (distBuilt && rootRes.status !== 200) {
      return {
        passed: false,
        reason: `SPA fallback returned HTTP ${rootRes.status} instead of 200`,
        logs,
      };
    }

    return { passed: true, probePort, distBuilt };
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 250));
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  }
}

async function runDoctor() {
  info("Running OASIOS local environment diagnostics...");
  let hasIssues = false;

  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major > 22 || (major === 22 && minor >= 18)) {
    ok(`Node.js v${process.versions.node}`);
    if (major < 24 || (major === 24 && minor < 12)) {
      info("Node.js 24.12+ LTS is recommended to avoid @firebase/ai engine warnings.");
    }
  } else {
    fail(`Node.js v${process.versions.node} is below v22.18. Upgrade to Node.js 22 LTS or 24 LTS.`);
    hasIssues = true;
  }

  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  const npmRes = spawnSync(npmBin, ["--version"], {
    cwd: ROOT_DIR,
    stdio: "pipe",
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (npmRes.status === 0) {
    const npmVer = (npmRes.stdout || "").trim();
    ok(npmVer ? `npm CLI v${npmVer} available` : "npm CLI available");
  } else {
    fail("npm CLI not found.");
    hasIssues = true;
  }

  const tsxCli = path.join(ROOT_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  if (fs.existsSync(tsxCli)) {
    ok("Dependencies installed (tsx & runtime packages present)");
  } else {
    warn("node_modules incomplete or missing. Run: npm run setup");
    hasIssues = true;
  }

  const distIndex = path.join(ROOT_DIR, "dist", "index.html");
  if (fs.existsSync(distIndex)) {
    ok("Production frontend bundle built (dist/index.html)");
  } else {
    warn("dist/index.html missing. Run: npm run build (or npm run setup)");
    hasIssues = true;
  }

  if (fs.existsSync(path.join(ROOT_DIR, ".env"))) {
    ok(".env present");
  } else {
    warn(".env missing (will default to PORT=3000). Run: npm run setup");
  }

  const port = readEnvPort();
  const portFree = await isPortAvailable(port);
  if (portFree) {
    ok(`Port ${port} is free`);
  } else {
    warn(`Port ${port} is already occupied (use PORT=3001 or check if OASIOS is already running)`);
  }

  const model = readOllamaDefaultModel();
  const ol = await checkOllama(model);
  if (ol.reachable) {
    ok(`Ollama reachable (${ol.models.length} model(s) installed; target '${model}' ${ol.hasModel ? "ready" : "not pulled yet"})`);
  } else {
    info(`Ollama not running (optional — offline deterministic templates work out of the box)`);
  }

  if (fs.existsSync(tsxCli)) {
    info("Smoke-testing Express 5 production server startup...");
    const boot = await smokeTestProductionServer();
    if (boot.passed) {
      ok("Express 5 production boot + /api/health + SPA route verified!");
    } else {
      fail(`Server boot smoke test failed: ${boot.reason}`);
      if (boot.logs) console.error(boot.logs.slice(-1200));
      hasIssues = true;
    }
  }

  printEmbeddedGuide(port, model);
  process.exit(hasIssues ? 1 : 0);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const defaultModel = readOllamaDefaultModel();
  const targetModel = opts.model || defaultModel;

  if (opts.help) {
    console.log(`OASIOS Observatory v${VERSION.revision} (engine ${VERSION.engine}) — Cross-Platform Installer & Doctor

Usage:
  node scripts/install.mjs [OPTIONS]
  npm run setup [-- OPTIONS]

Options:
  --check, --doctor   Inspect Node, dependencies, dist/, ports, and test server startup
  --port <port>       Set PORT in .env (default: 3000)
  --with-ollama       Pull Ollama model (${defaultModel}) if Ollama is installed
  --model <name>      Ollama model name (default: ${defaultModel})
  --no-build          Skip 'npm run build'
  -y, --yes           Non-interactive mode (accept defaults)
  -h, --help          Show help & embedded setup instructions
`);
    printEmbeddedGuide(opts.port || readEnvPort(), targetModel);
    process.exit(0);
  }

  process.chdir(ROOT_DIR);

  if (opts.checkOnly) {
    await runDoctor();
    return;
  }

  info(`Starting OASIOS Observatory v${VERSION.revision} (engine ${VERSION.engine}) cross-platform local setup...`);

  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18)) {
    fail(
      `Found Node.js v${process.versions.node}, but Node.js >= 22.18 (v24 LTS recommended) is required.`
    );
    console.error("Download Node.js LTS at: https://nodejs.org/");
    process.exit(1);
  }
  ok(`Node.js v${process.versions.node} detected`);
  if (major < 24 || (major === 24 && minor < 12)) {
    info("Node.js 24.12+ LTS is recommended to avoid @firebase/ai engine warnings.");
  }

  let port = opts.port || readEnvPort();
  if (!(await isPortAvailable(port))) {
    warn(`Port ${port} appears to be in use.`);
    if (!opts.yes && process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const ans = await rl.question(`Enter alternate port for .env [3001]: `);
      rl.close();
      const chosen = Number(ans.trim() || "3001");
      if (Number.isInteger(chosen) && chosen > 0 && chosen <= 65535) {
        port = chosen;
      }
    } else {
      info(`Keeping PORT=${port} in .env (you can override anytime with: npm run start:local -- --port 3001)`);
    }
  }

  ensureEnvFile(port);
  fs.mkdirSync(path.join(ROOT_DIR, "data", "processed"), { recursive: true });
  fs.mkdirSync(path.join(ROOT_DIR, "reports"), { recursive: true });

  info("Installing npm dependencies...");
  const lockExists = fs.existsSync(path.join(ROOT_DIR, "package-lock.json"));
  let depRes = lockExists ? runNpm(["ci", "--no-audit", "--no-fund"]) : { status: 1 };
  if (depRes.status !== 0) {
    depRes = runNpm(["install", "--no-audit", "--no-fund"]);
  }
  if (depRes.status !== 0) {
    fail("npm dependency installation failed. Check internet connection or npm permissions.");
    process.exit(depRes.status ?? 1);
  }
  ok("npm dependencies installed");

  if (!opts.noBuild) {
    info("Validating schemas and building frontend bundle (npm run build)...");
    const buildRes = runNpm(["run", "build"]);
    if (buildRes.status !== 0) {
      fail("Production build failed.");
      process.exit(buildRes.status ?? 1);
    }
    ok("Production frontend build succeeded");
  }

  if (opts.withOllama) {
    const ol = await checkOllama(targetModel);
    if (!ol.reachable) {
      warn("Ollama server is not listening on http://localhost:11434.");
      warn("Start Ollama (`ollama serve`) and pull the model manually:");
      console.log(`  ollama pull ${targetModel}`);
    } else if (!ol.hasModel) {
      info(`Pulling Ollama model '${targetModel}'...`);
      const pullRes = spawnSync("ollama", ["pull", targetModel], { stdio: "inherit" });
      if (pullRes.status === 0) ok(`Pulled Ollama model '${targetModel}'`);
      else warn(`Failed to pull '${targetModel}'. Run manually: ollama pull ${targetModel}`);
    } else {
      ok(`Ollama model '${targetModel}' already available`);
    }
  }

  info("Running live server startup verification...");
  const boot = await smokeTestProductionServer();
  if (!boot.passed) {
    fail(`Startup verification failed: ${boot.reason}`);
    if (boot.logs) {
      console.error("--- Server Logs ---");
      console.error(boot.logs.slice(-1500));
    }
    process.exit(1);
  }
  ok("Verified Express 5 production boot, /api/health, and SPA routing!");

  printEmbeddedGuide(port, targetModel);
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
