import express from "express";
import { registerExperimentsAndScenariosRoutes } from "./routes/experimentsRoutes.ts";
import { registerPipelineAndTransferRoutes } from "./routes/pipelineRoutes.ts";
import { registerSignalsAndAnalysisRoutes } from "./routes/signalsAndAnalysisRoutes.ts";
import { store } from "./store.ts";

export function createApiRouter(): express.Router {
  store.ensureSeeded();
  const router = express.Router();

  registerExperimentsAndScenariosRoutes(router);
  registerSignalsAndAnalysisRoutes(router);
  registerPipelineAndTransferRoutes(router);

  return router;
}
