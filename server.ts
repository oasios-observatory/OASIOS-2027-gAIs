import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApiRouter } from "./server/routes.ts";
import { APP_REVISION, ENGINE_COMPAT_VERSION } from "./src/constants/version.ts";

export function loadDotEnvFile(envPath = path.resolve(process.cwd(), ".env")): void {
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, "utf-8");
    for (const rawLine of raw.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const line = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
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
  } catch (err) {
    console.warn(`Warning: failed to read ${envPath}:`, err);
  }
}

export function resolvePort(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
  warn: (message: string) => void = console.warn
): number {
  const portArgIdx = argv.indexOf("--port");
  if (portArgIdx !== -1 && argv[portArgIdx + 1]) {
    const parsed = Number(argv[portArgIdx + 1]);
    if (parsed === 8080) {
      warn(
        "[OASIOS] Warning: requested --port 8080 is reserved to avoid preview/proxy conflicts; falling back to port 3000."
      );
      return 3000;
    }
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const envPort = Number(env.PORT);
  if (envPort === 8080) {
    warn(
      "[OASIOS] Warning: PORT=8080 is reserved to avoid preview/proxy conflicts; falling back to port 3000."
    );
    return 3000;
  }
  if (Number.isInteger(envPort) && envPort > 0) {
    return envPort;
  }
  return 3000;
}

export function resolveHost(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env
): string {
  const hostArgIdx = argv.indexOf("--host");
  if (hostArgIdx !== -1 && argv[hostArgIdx + 1]?.trim()) {
    return argv[hostArgIdx + 1].trim();
  }
  const envHost = env.HOST?.trim();
  if (envHost) {
    return envHost;
  }
  return "127.0.0.1";
}

const VITE_CLIENT_NOOP_SHIM = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  return queryToInject ? pathname + "?" + queryToInject : pathname;
}
export class ErrorOverlay extends HTMLElement {}
`;

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function enforceSameOriginForMutations(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }
  const originHeader = req.get("origin");
  if (!originHeader) {
    next();
    return;
  }
  let originHost: string;
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      res.status(403).json({ error: "Cross-origin state-changing request rejected." });
      return;
    }
    originHost = parsed.host.toLowerCase();
  } catch {
    res.status(403).json({ error: "Cross-origin state-changing request rejected." });
    return;
  }
  const trustProxy =
    process.env.TRUST_PROXY === "true" ||
    (process.env.TRUST_PROXY !== "false" && Boolean(process.env.K_SERVICE));
  const allowedHosts = new Set<string>();
  const rawHost = req.get("host")?.trim().toLowerCase();
  if (rawHost) allowedHosts.add(rawHost);
  if (process.env.APP_URL) {
    try {
      allowedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
    } catch {
      // Ignore malformed APP_URL
    }
  }
  if (trustProxy) {
    const forwardedHost = req
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedHost) allowedHosts.add(forwardedHost);
  }
  if (allowedHosts.size === 0 || !allowedHosts.has(originHost)) {
    res.status(403).json({
      error: "Cross-origin state-changing request rejected.",
    });
    return;
  }
  next();
}

function parseHostnameAndHost(raw: string): { host: string; hostname: string } | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  try {
    const parsed = cleaned.includes("://") ? new URL(cleaned) : new URL(`http://${cleaned}`);
    return {
      host: parsed.host.toLowerCase(),
      hostname: parsed.hostname.toLowerCase(),
    };
  } catch {
    return null;
  }
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function getAllowedApiHosts(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>();
  const addEntry = (value: string | undefined) => {
    if (!value) return;
    const parsed = parseHostnameAndHost(value);
    if (!parsed) return;
    allowed.add(parsed.host);
    allowed.add(parsed.hostname);
  };
  addEntry(env.APP_URL);
  addEntry(env.SHARED_APP_URL);
  if (env.OASIOS_ALLOWED_HOSTS) {
    for (const part of env.OASIOS_ALLOWED_HOSTS.split(",")) {
      addEntry(part);
    }
  }
  return allowed;
}

function isAllowedApiHost(rawHost: string | undefined, env: NodeJS.ProcessEnv): boolean {
  if (!rawHost) return false;
  const parsed = parseHostnameAndHost(rawHost);
  if (!parsed) return false;
  if (LOOPBACK_HOSTNAMES.has(parsed.hostname)) return true;
  const allowed = getAllowedApiHosts(env);
  return allowed.has(parsed.host) || allowed.has(parsed.hostname);
}

export function enforceAllowedHost(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const rawHost = req.get("host");
  if (!isAllowedApiHost(rawHost, process.env)) {
    res.status(403).json({ error: "Untrusted Host header rejected." });
    return;
  }
  next();
}

const LARGE_JSON_BODY_PATHS = new Set([
  "/api/database/export",
  "/api/database/import",
  "/api/pipeline/prepare-database-merge",
  "/api/pipeline/report-data",
  "/api/pipeline/analysis-suite",
  "/api/pipeline/execute-experiment",
  "/api/pipeline/resample-experiment",
  "/api/pipeline/evolve",
  "/api/pipeline/multi-asi",
  "/api/research-tools/verify-manifest",
  "/api/research-tools/verify-robustness",
  "/api/research-tools/audit-snapshot",
  "/api/research-tools/verify-package",
  "/api/research-tools/audit-benchmark",
  "/api/research-tools/discovery-benchmark",
]);

export function createOasiosApp(options?: {
  isProd?: boolean;
  distDir?: string;
}): express.Express {
  const app = express();
  const defaultJsonParser = express.json({ limit: "2mb" });
  const largeJsonParser = express.json({ limit: "32mb" });
  app.use((req, res, next) => {
    if (LARGE_JSON_BODY_PATHS.has(req.path)) {
      return largeJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });
  app.use("/api", enforceAllowedHost);
  app.use(enforceSameOriginForMutations);

  app.use("/api", createApiRouter());
  app.use(
    "/api",
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!err) return next();
      const anyErr = err as { status?: number; type?: string; message?: string };
      const status = typeof anyErr.status === "number" ? anyErr.status : 500;
      if (anyErr.type === "entity.too.large" || status === 413) {
        const limitLabel = LARGE_JSON_BODY_PATHS.has(req.originalUrl.split("?")[0])
          ? "32MB"
          : "2MB";
        return res.status(413).json({
          error: `Request payload exceeds the ${limitLabel} limit.`,
        });
      }
      if (err instanceof SyntaxError && status === 400) {
        return res.status(400).json({ error: "Invalid JSON payload." });
      }
      return res
        .status(status >= 400 ? status : 500)
        .json({ error: anyErr.message || "Internal server error." });
    }
  );
  app.get("/favicon.ico", (_req, res) => {
    res.status(204).end();
  });

  const distDir = options?.distDir ?? path.resolve(process.cwd(), "dist");
  const isProd = options?.isProd ?? process.env.NODE_ENV === "production";

  if (!isProd) {
    // HMR is disabled in this environment; serve a WebSocket-free Vite client shim
    // so CSS injection and React Refresh imports work without triggering WS errors.
    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(VITE_CLIENT_NOOP_SHIM);
    });

    const vitePromise = import("vite").then(({ createServer }) =>
      createServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: "spa",
      })
    );
    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite dev middleware:", err);
    });
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const indexPath = path.join(distDir, "index.html");
    if (fs.existsSync(indexPath)) {
      app.use(express.static(distDir));
      // Express 5 requires named wildcard parameters (/{*splat}); bare "*" throws TypeError
      app.get("/{*splat}", (req, res, next) => {
        if (req.path === "/api" || req.path.startsWith("/api/")) {
          return next();
        }
        res.sendFile(indexPath);
      });
    } else {
      console.error(
        `[OASIOS] Production build missing (${indexPath}). Run 'npm run build' or 'npm run setup' first.`
      );
      app.get("/{*splat}", (req, res, next) => {
        if (req.path === "/api" || req.path.startsWith("/api/")) {
          return next();
        }
        res.status(503).type("html").send(`<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>OASIOS — Build Required</title></head>
  <body style="font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;line-height:1.5;color:#0f172a">
    <h1>OASIOS Observatory — Frontend Build Missing</h1>
    <p>The server is running in <code>NODE_ENV=production</code>, but <code>dist/index.html</code> has not been built yet.</p>
    <pre style="background:#f1f5f9;padding:12px;border-radius:6px">npm run build && npm run start:local</pre>
    <p>Or run the interactive installer &amp; health check: <code>npm run setup</code></p>
    <p>API health endpoint is live at <a href="/api/health">/api/health</a>.</p>
  </body>
</html>`);
      });
    }
  }

  return app;
}

export function startServer(): void {
  loadDotEnvFile();
  const port = resolvePort();
  const host = resolveHost();
  const isProd = process.env.NODE_ENV === "production";
  const app = createOasiosApp({ isProd });

  const server = app.listen(port, host, () => {
    console.log(
      `OASIOS Observatory v${APP_REVISION} (engine ${ENGINE_COMPAT_VERSION}) listening on http://${host === "0.0.0.0" ? "localhost" : host}:${port} (http://${host}:${port}, mode=${isProd ? "prod" : "dev"})`
    );
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `\n[OASIOS] Port ${port} is already in use.\n` +
          `Fix options:\n` +
          `  1. Start on another port: PORT=3001 npm run start:local\n` +
          `  2. Stop the process using port ${port}, then retry.\n`
      );
    } else if (err.code === "EACCES") {
      console.error(
        `\n[OASIOS] Permission denied binding to port ${port}. Choose a port >= 1024 (e.g., PORT=3000).\n`
      );
    } else {
      console.error("\n[OASIOS] Failed to start HTTP server:", err);
    }
    process.exit(1);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

const isDirectEntry = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectEntry) {
  startServer();
}

