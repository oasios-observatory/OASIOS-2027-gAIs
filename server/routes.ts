import {discovery} from "./discovery.ts";
import { latestCanonical } from "./canonicalSnapshot.ts";
import express from "express";
import { registerDvlRoutes } from "./routes/dvlRoutes.ts";
import { registerExperimentsAndScenariosRoutes } from "./routes/experimentsRoutes.ts";
import { registerPipelineAndTransferRoutes } from "./routes/pipelineRoutes.ts";
import { registerResearchToolsRoutes } from "./routes/researchToolsRoutes.ts";
import { registerSignalsAndAnalysisRoutes } from "./routes/signalsAndAnalysisRoutes.ts";
import { store } from "./store.ts";

export function createApiRouter(): express.Router {
  store.ensureSeeded();
  const router = express.Router();

  store.enableBackgroundWrites();
  router.use(async (req, res, next) => {
    const send = res.json.bind(res);
    const unavailable = () => {
      if (res.headersSent) return res;
      res.status(503);
      return send({ error: "Storage unavailable. Changes may be unsaved. Check disk and restart." });
    };
    try {
      await store.flush();
    } catch {
      unavailable();
      return;
    }
    const isReadOnly =
      req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
    if (!isReadOnly) {
      res.json = (body) => {
        void store.flush().then(() => {
          if (!res.headersSent) send(body);
        }, unavailable);
        return res;
      };
    }
    next();
  });

  router.get("/reports/canonical-presets/latest", async (_req, res) => {
    res.json(await latestCanonical());
  });
  discovery(router);
  registerExperimentsAndScenariosRoutes(router);
  registerSignalsAndAnalysisRoutes(router);
  registerPipelineAndTransferRoutes(router);
  registerResearchToolsRoutes(router);
  registerDvlRoutes(router);

  return router;
}
