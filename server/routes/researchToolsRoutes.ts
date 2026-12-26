import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type express from "express";
import { auditBenchmark } from "../benchmarkAudit.ts";
import { generateControlledScenarioStateless } from "../controlledEngine.ts";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import {
  appendForecastEvent,
  readForecastEvaluationInput,
  verifyForecastRegistry,
} from "../forecastRegistry.ts";
import { auditParameterContribution } from "../parameterContributionAudit.ts";
import { validateParametersDetailed } from "../parameterRules.ts";
import { fingerprint, outputChecks, outputFingerprint } from "../researchIntegrity.ts";
import {
  replay as replayResearchPackage,
  summarizeReplay,
  verifyWithMetadata,
  type ResearchPackage,
} from "../researchPackage.ts";
import { runRobustness } from "../robustness.ts";
import { inspectSnapshot } from "../snapshotAudit.ts";
import { store } from "../store.ts";
import type { ScenarioRecord } from "../types.ts";
import { evaluateBenchmark } from "../../src/utils/discoveryBenchmark.ts";
import { evaluateForecasts } from "../../src/utils/forecastEvaluation.ts";

const REGISTRY_PATH = path.resolve(process.cwd(), "data/processed/forecast_registry.jsonl");
const STORE_PATH = path.resolve(process.cwd(), "data/processed/oasios_store.json");
const DISCOVERY_BENCHMARK_PATH = path.resolve(
  process.cwd(),
  "config/benchmarks/discovery-challenge-v1.json"
);

interface RegistrySummaryItem {
  id: string;
  question: string;
  domain: string;
  target_date: string;
  resolution_criteria: string;
  registered_at: string;
  updated_at: string;
  revision_count: number;
  forecast_prob: number;
  status: "open" | "resolved_yes" | "resolved_no" | "ambiguous";
  evidence_ref: string | null;
  resolution_note: string | null;
  reviewer: string | null;
  is_due: boolean;
  days_until_target: number;
}

function sha256Hex(raw: string | Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")
    ) as { version?: string };
    return pkg.version ?? "0.9.0";
  } catch {
    return "0.9.0";
  }
}

function readRegistryForecasts(todayUtc: string): {
  exists: boolean;
  head: string | null;
  entries: number;
  forecasts: RegistrySummaryItem[];
  error: string | null;
} {
  if (!fs.existsSync(REGISTRY_PATH)) {
    return { exists: false, head: null, entries: 0, forecasts: [], error: null };
  }
  try {
    const verified = verifyForecastRegistry(REGISTRY_PATH);
    const text = fs.readFileSync(REGISTRY_PATH, "utf8");
    const map = new Map<string, RegistrySummaryItem>();
    const todayMs = Date.parse(`${todayUtc}T00:00:00.000Z`);

    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line) as {
        action: "register" | "amend" | "resolve";
        recorded_at: string;
        payload: Record<string, unknown>;
      };
      const id = String(entry.payload.id ?? "");
      if (!id) continue;

      if (entry.action === "register") {
        const targetDate = String(entry.payload.target_date ?? "");
        const targetMs = Date.parse(`${targetDate}T00:00:00.000Z`);
        const daysUntil = Number.isFinite(targetMs)
          ? Math.round((targetMs - todayMs) / 86_400_000)
          : 0;
        map.set(id, {
          id,
          question: String(entry.payload.question ?? ""),
          domain: String(entry.payload.domain ?? ""),
          target_date: targetDate,
          resolution_criteria: String(entry.payload.resolution_criteria ?? ""),
          registered_at: entry.recorded_at,
          updated_at: entry.recorded_at,
          revision_count: 1,
          forecast_prob: Number(entry.payload.forecast_prob ?? 0.5),
          status: "open",
          evidence_ref: null,
          resolution_note: null,
          reviewer: null,
          is_due: targetDate <= todayUtc,
          days_until_target: daysUntil,
        });
      } else if (entry.action === "amend") {
        const existing = map.get(id);
        if (!existing) continue;
        existing.forecast_prob = Number(entry.payload.forecast_prob ?? existing.forecast_prob);
        existing.revision_count += 1;
        existing.updated_at = entry.recorded_at;
      } else if (entry.action === "resolve") {
        const existing = map.get(id);
        if (!existing) continue;
        existing.status = String(entry.payload.status) as RegistrySummaryItem["status"];
        existing.evidence_ref = String(entry.payload.evidence_ref ?? "");
        existing.resolution_note = String(entry.payload.resolution_note ?? "");
        existing.reviewer = entry.payload.reviewer ? String(entry.payload.reviewer) : null;
        existing.updated_at = entry.recorded_at;
        existing.is_due = false;
      }
    }

    const list = [...map.values()].sort(
      (a, b) =>
        Number(b.is_due) - Number(a.is_due) ||
        a.target_date.localeCompare(b.target_date) ||
        a.id.localeCompare(b.id)
    );
    return {
      exists: true,
      head: verified.head,
      entries: verified.entries,
      forecasts: list,
      error: null,
    };
  } catch (err) {
    return {
      exists: true,
      head: null,
      entries: 0,
      forecasts: [],
      error: err instanceof Error ? err.message : "Failed to read forecast registry.",
    };
  }
}

function getRegistryDefaults() {
  let snapshotSha256 = sha256Hex("empty-snapshot");
  if (fs.existsSync(STORE_PATH)) {
    snapshotSha256 = sha256Hex(fs.readFileSync(STORE_PATH));
  }
  const version = readPackageVersion();
  const configSha256 = sha256Hex(
    JSON.stringify({ engine_version: version, ontology_version: "0.9.0" })
  );
  return {
    cutoff_at: new Date().toISOString(),
    snapshot_sha256: snapshotSha256,
    configuration_sha256: configSha256,
    model_name: "oasios-observatory",
    model_version: version,
    ontology_version: "0.9.0",
    source_coverage: `${store.signals.size} signals (${store.feeds.size} feeds configured)`,
  };
}

function verifyExperimentManifestBundle(bundle: unknown) {
  const obj = bundle as {
    schema_version?: string;
    experiment?: { id?: string; name?: string };
    scenarios?: ScenarioRecord[];
    parameter_sets?: Array<{ id: string; experiment_id: string; parameters: unknown }>;
    inventory?: { expected_scenarios?: number | null };
  };
  if (
    obj?.schema_version !== "experiment-manifest-v1" ||
    !obj.experiment?.id ||
    !Array.isArray(obj.scenarios) ||
    !Array.isArray(obj.parameter_sets)
  ) {
    throw new Error("Expected an OASIOS experiment manifest v1 file.");
  }

  const sets = new Map<string, unknown>();
  for (const ps of obj.parameter_sets) {
    if (ps.experiment_id !== obj.experiment.id || sets.has(ps.id)) {
      throw new Error(`Invalid parameter set membership: ${String(ps.id)}`);
    }
    sets.set(ps.id, ps.parameters);
  }

  const ids = new Set<string>();
  let verified = 0;
  const scenarioResults: Array<{
    scenario_id: string;
    title: string;
    ok: boolean;
    issues: string[];
  }> = [];

  for (const row of obj.scenarios) {
    if (row.experiment_id !== obj.experiment.id || ids.has(row.id)) {
      throw new Error(`Invalid scenario membership: ${String(row.id)}`);
    }
    ids.add(row.id);
    const manifest = row.assembled_data?.provenance?.generation_manifest as
      | Record<string, unknown>
      | undefined;
    const issues: string[] = [];
    if (!sets.has(row.parameter_set_id)) {
      issues.push("missing parameter set");
    } else if (fingerprint(sets.get(row.parameter_set_id)) !== fingerprint(row.structured_data)) {
      issues.push("parameter set mismatch");
    }
    if (manifest?.schema_version !== "generation-manifest-v1") {
      issues.push("generation fingerprint unavailable");
    } else {
      if (
        manifest.evidence_trace_sha256 &&
        (!row.assembled_data.provenance.parameter_trace ||
          manifest.evidence_trace_sha256 !==
            fingerprint(row.assembled_data.provenance.parameter_trace))
      ) {
        issues.push("evidence trace mismatch");
      }
      if (manifest.parameter_sha256 !== fingerprint(row.structured_data)) {
        issues.push("parameter fingerprint mismatch");
      }
      if (manifest.output_sha256 !== outputFingerprint(row.assembled_data)) {
        issues.push("output fingerprint mismatch");
      }
    }
    if (issues.length === 0) verified += 1;
    scenarioResults.push({
      scenario_id: row.id,
      title: row.title ?? row.id,
      ok: issues.length === 0,
      issues,
    });
  }

  const expectedCount = obj.inventory?.expected_scenarios ?? null;
  const inventoryMatches = expectedCount == null || expectedCount === ids.size;
  const ok = ids.size > 0 && verified === ids.size && inventoryMatches;

  return {
    ok,
    experiment_id: obj.experiment.id,
    experiment_name: obj.experiment.name ?? obj.experiment.id,
    verified_count: verified,
    total_scenarios: ids.size,
    expected_scenarios: expectedCount,
    inventory_matches: inventoryMatches,
    scenarios: scenarioResults,
  };
}

export function registerResearchToolsRoutes(router: express.Router): void {
  // 1. Forecast Registry & Due Resolutions
  router.get("/research-tools/registry", (_req, res) => {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const registry = readRegistryForecasts(todayUtc);
    const dueRegistry = registry.forecasts.filter((f) => f.status === "open" && f.is_due);
    const dueScorecards = [...store.foresightScorecards.values()]
      .filter((c) => c.status === "open" && c.target_date.slice(0, 10) <= todayUtc)
      .sort((a, b) => a.target_date.localeCompare(b.target_date));

    res.json({
      today_utc: todayUtc,
      registry_exists: registry.exists,
      head: registry.head,
      entries: registry.entries,
      error: registry.error,
      forecasts: registry.forecasts,
      due_registry: dueRegistry,
      due_scorecards: dueScorecards,
      due_total: dueRegistry.length + dueScorecards.length,
      defaults: getRegistryDefaults(),
    });
  });

  router.post("/research-tools/registry/register", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const defaults = getRegistryDefaults();
      fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
      const prob = Number(body.forecast_prob);
      const id =
        typeof body.id === "string" && body.id.trim()
          ? body.id.trim()
          : `fc_${crypto.randomUUID().slice(0, 8)}`;

      const entry = appendForecastEvent(REGISTRY_PATH, "register", {
        id,
        question: String(body.question ?? "").trim(),
        domain: String(body.domain ?? "alignment_and_control").trim(),
        target_date: String(body.target_date ?? "").trim(),
        resolution_criteria: String(body.resolution_criteria ?? "").trim(),
        forecast_prob: prob,
        evidence: {
          cutoff_at:
            typeof body.cutoff_at === "string" && body.cutoff_at.trim()
              ? body.cutoff_at.trim()
              : defaults.cutoff_at,
          snapshot_sha256:
            typeof body.snapshot_sha256 === "string" && body.snapshot_sha256.trim()
              ? body.snapshot_sha256.trim()
              : defaults.snapshot_sha256,
          source_coverage:
            typeof body.source_coverage === "string" && body.source_coverage.trim()
              ? body.source_coverage.trim()
              : defaults.source_coverage,
        },
        model: {
          name: defaults.model_name,
          version: defaults.model_version,
          configuration_sha256: defaults.configuration_sha256,
          ontology_version: defaults.ontology_version,
        },
      });
      res.status(201).json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Registration failed." });
    }
  });

  router.post("/research-tools/registry/amend", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const defaults = getRegistryDefaults();
      const entry = appendForecastEvent(REGISTRY_PATH, "amend", {
        id: String(body.id ?? "").trim(),
        forecast_prob: Number(body.forecast_prob),
        evidence: {
          cutoff_at:
            typeof body.cutoff_at === "string" && body.cutoff_at.trim()
              ? body.cutoff_at.trim()
              : defaults.cutoff_at,
          snapshot_sha256:
            typeof body.snapshot_sha256 === "string" && body.snapshot_sha256.trim()
              ? body.snapshot_sha256.trim()
              : defaults.snapshot_sha256,
          source_coverage:
            typeof body.source_coverage === "string" && body.source_coverage.trim()
              ? body.source_coverage.trim()
              : defaults.source_coverage,
        },
        model: {
          name: defaults.model_name,
          version: defaults.model_version,
          configuration_sha256: defaults.configuration_sha256,
          ontology_version: defaults.ontology_version,
        },
      });
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Amendment failed." });
    }
  });

  router.post("/research-tools/registry/resolve", (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const payload: Record<string, unknown> = {
        id: String(body.id ?? "").trim(),
        status: String(body.status ?? "").trim(),
        evidence_ref: String(body.evidence_ref ?? "").trim(),
        resolution_note: String(body.resolution_note ?? "").trim(),
      };
      if (typeof body.reviewer === "string" && body.reviewer.trim()) {
        payload.reviewer = body.reviewer.trim();
      }
      const entry = appendForecastEvent(REGISTRY_PATH, "resolve", payload);
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Resolution failed." });
    }
  });

  router.post("/research-tools/registry/verify", (req, res) => {
    try {
      if (!fs.existsSync(REGISTRY_PATH)) {
        res.status(404).json({ error: "No forecast registry ledger exists yet." });
        return;
      }
      const expected =
        typeof req.body?.expected_head === "string" && req.body.expected_head.trim()
          ? req.body.expected_head.trim()
          : undefined;
      const result = verifyForecastRegistry(REGISTRY_PATH, expected);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Verification failed." });
    }
  });

  router.post("/research-tools/registry/evaluate", (req, res) => {
    try {
      if (!fs.existsSync(REGISTRY_PATH)) {
        res.status(404).json({ error: "No forecast registry ledger exists yet." });
        return;
      }
      const cutoff = String(req.body?.cutoff ?? "").trim();
      const asOf = String(req.body?.as_of ?? new Date().toISOString().slice(0, 10)).trim();
      const { cards, head } = readForecastEvaluationInput(REGISTRY_PATH, cutoff, asOf);
      const evaluation = evaluateForecasts(cards, cutoff, asOf);
      res.json({ registry_head: head, card_count: cards.length, evaluation });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Evaluation failed." });
    }
  });

  router.get("/research-tools/registry/export", (_req, res) => {
    if (!fs.existsSync(REGISTRY_PATH)) {
      res.status(404).json({ error: "No forecast registry ledger exists yet." });
      return;
    }
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="forecast_registry.jsonl"');
    res.send(fs.readFileSync(REGISTRY_PATH, "utf8"));
  });

  // 2. Verify Experiment Manifest
  router.post("/research-tools/verify-manifest", (req, res) => {
    try {
      let bundle: unknown = req.body?.manifest;
      if (!bundle && typeof req.body?.experiment_id === "string" && req.body.experiment_id.trim()) {
        const expId = req.body.experiment_id.trim();
        const experiment = store.experiments.get(expId);
        if (!experiment) {
          res.status(404).json({ error: "Experiment not found." });
          return;
        }
        const parameter_sets = [...store.parameterSets.values()].filter(
          (p) => p.experiment_id === expId
        );
        const scenarios = [...store.scenarios.values()].filter((s) => s.experiment_id === expId);
        const scenarioIds = new Set(scenarios.map((s) => s.id));
        const validation_records = store.validationResults.filter((v) =>
          scenarioIds.has(v.scenario_id)
        );
        bundle = {
          schema_version: "experiment-manifest-v1",
          experiment,
          parameter_sets,
          scenarios,
          validation_records,
          inventory: { expected_scenarios: scenarios.length },
        };
      }
      res.json(verifyExperimentManifestBundle(bundle));
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Manifest verification failed.",
      });
    }
  });

  // 3. Verify Robustness Report
  router.post("/research-tools/verify-robustness", (req, res) => {
    try {
      const report = req.body?.report as
        | { manifest?: Record<string, unknown>; report_sha256?: string }
        | undefined;
      if (report?.manifest?.schema_version !== "oasios-robustness-v1") {
        res.status(400).json({ ok: false, error: "Expected an oasios-robustness-v1 report JSON." });
        return;
      }
      const replayed = runRobustness(report.manifest);
      const matches = fingerprint(replayed) === fingerprint(report);
      res.json({
        ok: matches,
        expected_sha256: report.report_sha256 ?? null,
        replayed_sha256: replayed.report_sha256,
        message: matches
          ? `Reproduced report ${replayed.report_sha256}`
          : "Replay differs. Check report content, engine version, and study source.",
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Robustness verification failed.",
      });
    }
  });

  // 4. Audit Snapshot JSON
  router.post("/research-tools/audit-snapshot", (req, res) => {
    try {
      let bytes: Buffer;
      if (req.body?.source === "active_store") {
        if (!fs.existsSync(STORE_PATH)) {
          res.status(404).json({ error: "Active server store file not found." });
          return;
        }
        bytes = fs.readFileSync(STORE_PATH);
      } else if (req.body?.snapshot && typeof req.body.snapshot === "object") {
        bytes = Buffer.from(JSON.stringify(req.body.snapshot), "utf8");
      } else {
        res.status(400).json({ error: "Provide { source: 'active_store' } or { snapshot }." });
        return;
      }
      const result = inspectSnapshot(bytes);
      res.json({ ok: result.issues.length === 0, ...result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Snapshot audit failed.",
      });
    }
  });

  // 5. Parameter Contribution Audit
  router.post("/research-tools/audit-parameters", (_req, res) => {
    try {
      res.json(auditParameterContribution());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Parameter contribution audit failed.",
      });
    }
  });

  // 6. Run Canonical Controlled Stress-Test Presets
  router.post("/research-tools/canonical-presets/run", async (_req, res) => {
    try {
      const engineVersion = readPackageVersion();
      const generatedAt = new Date().toISOString();
      const safeTs = generatedAt.replace(/[:.]/g, "-");
      const results = [];

      for (let i = 0; i < CONTROLLED_PRESETS.length; i += 1) {
        const preset = CONTROLLED_PRESETS[i];
        const check = validateParametersDetailed(preset.parameters);
        const out = await generateControlledScenarioStateless({
          configuration_mode: "extreme_preset",
          preset_id: preset.id,
          experimental_role: preset.experimental_role,
          parameters: preset.parameters,
          parameters_locked: true,
          apply_auto_repair: false,
          use_ollama: false,
          random_seed: 10000 + i,
        });
        const tr = out.scenario.assembled_data.trajectory;
        const uq = out.scenario.assembled_data.uncertainty_quantification;
        results.push({
          preset_id: preset.id,
          preset_version: preset.version,
          preset_class: preset.preset_class,
          coverage_group: preset.coverage_group,
          preset_content_hash: preset.content_hash,
          intent: preset.intent,
          validator_valid: check.valid,
          validator_errors: check.errors,
          rule_warnings: check.softIssues.length,
          auto_repaired: out.generation_metadata.auto_repaired,
          repaired_rules: out.generation_metadata.repaired_rules,
          scenario_status: out.scenario.status,
          random_seed: 10000 + i,
          generation_manifest: out.scenario.assembled_data.provenance.generation_manifest,
          checks: outputChecks(out.scenario.assembled_data),
          empirical_coverage_ratio: uq?.empirical_coverage_ratio ?? null,
          target_horizon_years: out.scenario.structured_data.ai_capability_progression.horizon_years,
          max_alignment_lag: tr?.max_alignment_lag ?? null,
          peak_flashpoint_risk: tr?.peak_flashpoint_risk ?? null,
          transition_regime: tr?.transition_regime ?? "unknown",
          regime_tags: [...out.scenario.assembled_data.scenario.regime_tags],
        });
      }

      const snapshot = {
        schema_version: "canonical-presets-snapshot-v1",
        label: "counterfactual / stress test under chosen inputs",
        excluded_from_pooled_stats: true,
        engine_version: engineVersion,
        trajectory_schema_version: "traj-v1.0",
        uq_schema_version: "uq-v1.0",
        narrative_mode: "deterministic_template (use_ollama: false)",
        generated_at: generatedAt,
        preset_count: results.length,
        all_valid: results.every((r) => r.validator_valid),
        all_scenarios_validated: results.every((r) => r.scenario_status === "validated"),
        outputs_complete: results.every((r) => Object.values(r.checks).every(Boolean)),
        coverage_counts: {
          coherent_extreme: results.filter((r) => r.coverage_group === "coherent_extreme").length,
          tail_risk: results.filter((r) => r.coverage_group === "tail_risk").length,
          boundary_corner: results.filter((r) => r.coverage_group === "boundary_corner").length,
        },
        results,
      };

      const reportsDir = path.resolve(process.cwd(), "reports");
      fs.mkdirSync(reportsDir, { recursive: true });
      const filename = `canonical-presets-${safeTs}.json`;
      fs.writeFileSync(path.join(reportsDir, filename), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

      res.json({ filename, ...snapshot });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Canonical presets run failed.",
      });
    }
  });

  // 7. Classifier Benchmark Audit
  router.post("/research-tools/audit-benchmark", (req, res) => {
    try {
      const includeHeldout = req.body?.include_heldout === true;
      const dataset = req.body?.dataset;
      if (!dataset) {
        res.status(400).json({ error: "Provide a benchmark dataset JSON object." });
        return;
      }
      res.json(auditBenchmark(dataset, { includeHeldout }));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Benchmark audit failed.",
      });
    }
  });

  // 8. Discovery Benchmark Scoring
  router.post("/research-tools/discovery-benchmark", (req, res) => {
    try {
      const split = req.body?.split === "heldout" ? "heldout" : "development";
      let raw: Buffer;
      let datasetName: string;
      if (req.body?.dataset && typeof req.body.dataset === "object") {
        raw = Buffer.from(JSON.stringify(req.body.dataset), "utf8");
        datasetName = "uploaded-dataset.json";
      } else {
        if (!fs.existsSync(DISCOVERY_BENCHMARK_PATH)) {
          res.status(404).json({ error: "Bundled discovery benchmark file not found." });
          return;
        }
        raw = fs.readFileSync(DISCOVERY_BENCHMARK_PATH);
        datasetName = "config/benchmarks/discovery-challenge-v1.json";
      }
      const parsed = JSON.parse(raw.toString("utf8"));
      const result = evaluateBenchmark(parsed, split);
      res.json({
        schema_version: "discovery-benchmark-v1",
        dataset: datasetName,
        dataset_sha256: sha256Hex(raw),
        split,
        result,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Discovery benchmark failed.",
      });
    }
  });

  // 9. Verify & Replay Research Package
  router.post("/research-tools/verify-package", (req, res) => {
    try {
      const pkg = req.body?.package as ResearchPackage | undefined;
      if (!pkg || typeof pkg !== "object") {
        res.status(400).json({ error: "Provide a research package JSON object." });
        return;
      }
      const verified = verifyWithMetadata(pkg);
      const rows = replayResearchPackage(pkg);
      res.json({
        ok: true,
        sha256: verified.sha256,
        experiment_id: verified.manifest.experiment.id,
        metadata: verified.metadata,
        summary: summarizeReplay(rows),
        scenarios: rows,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Research package verification failed.",
      });
    }
  });
}
