import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createApiRouter } from "./server/routes.ts";

function resolvePort(): number {
  const portArgIdx = process.argv.indexOf("--port");
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = Number(process.argv[portArgIdx + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed !== 8080) {
      return parsed;
    }
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort !== 8080) {
    return envPort;
  }
  return 3000;
}

const PORT = resolvePort();
const HOST = "0.0.0.0";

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

function startServer(): void {
  const app = express();
  app.use(express.json({ limit: "32mb" }));
  app.use(express.urlencoded({ limit: "32mb", extended: true }));

  app.use("/api", createApiRouter());
  app.use(
    "/api",
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!err) return next();
      const anyErr = err as { status?: number; type?: string; message?: string };
      const status = typeof anyErr.status === "number" ? anyErr.status : 500;
      if (anyErr.type === "entity.too.large" || status === 413) {
        return res.status(413).json({
          error: "Request payload exceeds the 32MB limit.",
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

  const distDir = path.resolve(process.cwd(), "dist");
  const isProd = process.env.NODE_ENV === "production";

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
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(
      `OASIOS Observatory listening on http://localhost:${PORT} (http://${HOST}:${PORT}, mode=${isProd ? "prod" : "dev"})`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer();
