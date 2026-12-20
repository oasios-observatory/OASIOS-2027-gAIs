import fs from "node:fs";
import path from "node:path";
import type express from "express";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { buildReportDataPayload } from "../pipelineStateless.ts";
import {
  clusterSignalEvents,
  detectValidatedTrendsReport,
  evaluateClassifierBenchmark,
  reprocessSignalRecord,
} from "../signalEngine.ts";
import {
  runSimulationSweep,
  type SweepConditionTarget,
  type SweepSourceMode,
  type SweepTargetMetric,
} from "../simulationSweepEngine.ts";
import {
  ALL_SOURCE_REVIEW_STATUSES,
  getBuiltinSourceGovernanceRegistry,
  isValidFeedCategory,
  isValidSourceReviewStatus,
  type FeedCategory,
} from "../feedConnectors.ts";
import { store } from "../store.ts";
import type { ScorecardStatus } from "../types.ts";

export function registerSignalsAndAnalysisRoutes(
  router: express.Router
): void {
  // Signals
  router.get("/signals", (req, res) => {
    const classification = req.query.classification as string | undefined;
    const clusteredAll = clusterSignalEvents(
      [...store.signals.values()].map((s) =>
        s.direction_profile
          ? s
          : reprocessSignalRecord(s, "direction_profile_enrichment")
      )
    );
    let items = clusteredAll.annotatedSignals;
    if (classification && classification !== "all") {
      items = items.filter((s) => s.classification === classification);
    }
    items.sort((a, b) => b.relevance_score - a.relevance_score);
    const { trends, validation } = detectValidatedTrendsReport(items, 2, 12);
    const totalTrendMentionSharePct =
      Math.round(
        trends.reduce((acc, t) => acc + Number(t.share ?? 0) * 100, 0) * 10
      ) / 10;
    res.json({
      signals: items,
      event_clustering: clusteredAll.summary,
      trends,
      trend_validation: {
        ...validation,
        is_overlapping: true,
        total_mention_share_pct: totalTrendMentionSharePct,
        overlap_note: `Multi-label thematic matching: individual signals can match multiple ontology themes (or none), so the share column sums to ${totalTrendMentionSharePct}%${totalTrendMentionSharePct > 100 ? " (>100%)" : ""}.`,
      },
      classifier_benchmark: evaluateClassifierBenchmark(),
    });
  });

  router.post("/signals/ingest", (req, res) => {
    const body = req.body as {
      title?: string;
      content?: string;
      source_name?: string;
      source_url?: string;
      signal_type?: string;
    };
    if (!body?.title?.trim() || !body?.content?.trim()) {
      return res.status(400).json({ error: "title and content are required." });
    }
    let cleanUrl: string | null = null;
    if (body.source_url && body.source_url.trim()) {
      try {
        const parsed = new URL(body.source_url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return res
            .status(400)
            .json({ error: "source_url must use http:// or https://." });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: "Invalid source_url." });
      }
    }

    const result = store.ingestSignal({
      title: body.title,
      content: body.content,
      source_name: body.source_name,
      source_url: cleanUrl,
      signal_type: body.signal_type,
    });
    return res.status(result.duplicate ? 200 : 201).json(result);
  });

  // Live Signal Feeds
  router.get("/signals/feeds", (_req, res) => {
    res.json({ feeds: [...store.feeds.values()] });
  });

  router.post("/signals/feeds", async (req, res) => {
    const body = req.body as {
      name?: string;
      url?: string;
      description?: string;
      category?: string;
      sync_now?: boolean;
    };
    if (!body?.name?.trim() || !body?.url?.trim()) {
      return res.status(400).json({ error: "Feed name and URL are required." });
    }
    let category: FeedCategory | undefined;
    if (body.category !== undefined) {
      if (!isValidFeedCategory(body.category)) {
        return res.status(400).json({ error: "Invalid feed category." });
      }
      category = body.category;
    }
    try {
      const feed = await store.addCustomFeed({
        name: body.name,
        url: body.url,
        description: body.description,
        category,
      });
      if (body.sync_now !== false) {
        const sync = await store.syncFeed(feed.id, { limit: 6 });
        return res.status(201).json({ feed: sync.feed, sync });
      }
      return res.status(201).json({ feed });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to register feed.";
      return res.status(400).json({ error: msg });
    }
  });

  router.patch("/signals/feeds/:id", (req, res) => {
    const feed = store.feeds.get(req.params.id);
    if (!feed) {
      return res.status(404).json({ error: "Feed not found." });
    }
    const body = req.body as { enabled?: boolean; category?: string };
    if (body?.category !== undefined) {
      if (!isValidFeedCategory(body.category)) {
        return res.status(400).json({ error: "Invalid feed category." });
      }
      store.setFeedCategory(feed.id, body.category);
    }
    if (typeof body?.enabled === "boolean") {
      store.setFeedEnabled(feed.id, body.enabled);
    }
    return res.json({ feed });
  });

  router.delete("/signals/feeds/:id", (req, res) => {
    const feed = store.feeds.get(req.params.id);
    if (!feed) {
      return res.status(404).json({ error: "Feed not found." });
    }
    store.deleteFeed(feed.id);
    return res.json({ deleted: true, id: feed.id });
  });

  router.get("/signals/governance", (_req, res) => {
    return res.json({
      entries: store.listSourceGovernanceEntries(),
      builtin_entries: getBuiltinSourceGovernanceRegistry(),
      overrides: [...store.sourceGovernanceOverrides.values()],
      available_statuses: [...ALL_SOURCE_REVIEW_STATUSES],
    });
  });

  router.put("/signals/governance/:slug", (req, res) => {
    const slug = String(req.params.slug ?? "").trim();
    const body = req.body as {
      review_status?: string;
      display_name?: string;
      license_terms?: string;
      independence_group?: string;
      editorial_note?: string;
    };
    if (!slug) {
      return res.status(400).json({ error: "Source slug is required." });
    }
    if (!isValidSourceReviewStatus(body?.review_status)) {
      return res.status(400).json({
        error: `Invalid review_status. Expected one of: ${ALL_SOURCE_REVIEW_STATUSES.join(", ")}`,
      });
    }
    const saved = store.upsertSourceGovernanceOverride({
      slug,
      review_status: body.review_status,
      display_name: body.display_name,
      license_terms: body.license_terms,
      independence_group: body.independence_group,
      editorial_note: body.editorial_note,
    });
    if (!saved) {
      return res.status(400).json({ error: "Unable to save source governance override." });
    }
    return res.json({
      override: saved,
      entries: store.listSourceGovernanceEntries(),
      overrides: [...store.sourceGovernanceOverrides.values()],
    });
  });

  router.delete("/signals/governance/:slug", (req, res) => {
    const slug = String(req.params.slug ?? "").trim();
    const deleted = store.deleteSourceGovernanceOverride(slug);
    if (!deleted) {
      return res.status(404).json({ error: "No governance override found for source." });
    }
    return res.json({
      deleted: true,
      slug,
      entries: store.listSourceGovernanceEntries(),
      overrides: [...store.sourceGovernanceOverrides.values()],
    });
  });

  router.post("/signals/feeds/sync", async (req, res) => {
    const body = req.body as {
      feed_id?: string;
      limit?: number;
      arxiv_query?: string;
    };
    const limit = Math.max(1, Math.min(20, Math.trunc(body?.limit ?? 6)));
    const arxivQuery = body?.arxiv_query?.trim() || undefined;

    if (body?.feed_id) {
      const feed = store.feeds.get(body.feed_id);
      if (!feed) {
        return res.status(404).json({ error: "Feed not found." });
      }
      try {
        const out = await store.syncFeed(feed.id, { limit, arxivQuery });
        return res.json({
          mode: "single",
          total_ingested: out.ingested,
          total_duplicates: out.duplicates,
          results: [
            {
              feed_id: out.feed.id,
              name: out.feed.name,
              status: "ok",
              fetched: out.fetched,
              ingested: out.ingested,
              duplicates: out.duplicates,
              error: null,
            },
          ],
          feeds: [...store.feeds.values()],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Feed sync failed.";
        return res.status(502).json({
          error: msg,
          feeds: [...store.feeds.values()],
        });
      }
    }

    const summary = await store.syncEnabledFeeds({ limit, arxivQuery });
    return res.json({
      mode: "all",
      ...summary,
      feeds: [...store.feeds.values()],
    });
  });

  // Reports & Schemas
  router.get("/reports", (_req, res) => {
    res.json({ reports: store.getCalibrationReports() });
  });

  router.get("/schemas", (_req, res) => {
    const readSchema = (name: string) => {
      const p = path.resolve(process.cwd(), "config", "schemas", name);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, unknown>;
    };
    res.json({
      parameter_schema: readSchema("parameter_schema.json"),
      scenario_schema: readSchema("scenario_schema.json"),
    });
  });

  // Comparative summary (real aggregation across experiments)
  router.get("/analysis/comparative", (_req, res) => {
    const scenarios = [...store.scenarios.values()];
    const byMethod: Record<
      string,
      {
        count: number;
        avg_horizon: number;
        avg_decisiveness: number;
        avg_productivity: number;
        avg_alignment_maturity: number;
        distinct_regimes: number;
      }
    > = {};

    for (const method of [
      "speculative",
      "evidence_based",
      "genetic",
      "multi_asi",
    ] as const) {
      const group = scenarios.filter((s) => s.generation_method === method);
      const count = group.length;
      if (count === 0) {
        byMethod[method] = {
          count: 0,
          avg_horizon: 0,
          avg_decisiveness: 0,
          avg_productivity: 0,
          avg_alignment_maturity: 0,
          distinct_regimes: 0,
        };
        continue;
      }
      const regimes = new Set(
        group.map((s) => s.assembled_data.scenario.regime_tags.join("|"))
      );
      byMethod[method] = {
        count,
        avg_horizon:
          Math.round(
            (group.reduce(
              (acc, s) =>
                acc + s.structured_data.ai_capability_progression.horizon_years,
              0
            ) /
              count) *
              10
          ) / 10,
        avg_decisiveness:
          Math.round(
            (group.reduce(
              (acc, s) =>
                acc + s.structured_data.asi_emergence.strategic_decisiveness,
              0
            ) /
              count) *
              1000
          ) / 1000,
        avg_productivity:
          Math.round(
            (group.reduce(
              (acc, s) =>
                acc +
                s.structured_data.economic_transformation.productivity_multiplier,
              0
            ) /
              count) *
              100
          ) / 100,
        avg_alignment_maturity:
          Math.round(
            (group.reduce(
              (acc, s) =>
                acc + s.structured_data.alignment_and_control.alignment_maturity,
              0
            ) /
              count) *
              1000
          ) / 1000,
        distinct_regimes: regimes.size,
      };
    }

    res.json({ by_method: byMethod });
  });

  // Quantitative Empirical Panel Observations
  router.get("/empirical/observations", (_req, res) => {
    const items = [...store.quantitativeObservations].sort((a, b) =>
      b.observed_date.localeCompare(a.observed_date)
    );
    res.json({ observations: items });
  });

  router.post("/empirical/observations", (req, res) => {
    const body = req.body as {
      indicator_id?: string;
      observed_date?: string;
      value?: number;
      unit?: string;
      source_name?: string;
      source_url?: string | null;
      note?: string | null;
      data_origin?: "verified_external" | "illustrative_seed";
    };
    const allowedIndicators = new Set([
      "ind_compute_elasticity",
      "ind_alignment_eval_pass",
      "ind_cognitive_labor_displacement",
      "ind_compute_metering_verification",
    ]);
    if (!body?.indicator_id || !allowedIndicators.has(body.indicator_id)) {
      return res.status(400).json({ error: "Invalid or missing indicator_id." });
    }
    if (
      !body.observed_date ||
      !/^\d{4}-\d{2}-\d{2}/.test(body.observed_date.trim())
    ) {
      return res.status(400).json({ error: "observed_date must be YYYY-MM-DD." });
    }
    if (typeof body.value !== "number" || !Number.isFinite(body.value)) {
      return res.status(400).json({ error: "value must be a finite number." });
    }
    if (!body.source_name?.trim()) {
      return res.status(400).json({ error: "source_name is required." });
    }
    let cleanUrl: string | null = null;
    if (body.source_url && body.source_url.trim()) {
      try {
        const parsed = new URL(body.source_url.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return res
            .status(400)
            .json({ error: "source_url must use http:// or https://." });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: "Invalid source_url." });
      }
    }
    const dataOrigin =
      body.data_origin === "illustrative_seed"
        ? "illustrative_seed"
        : "verified_external";
    const created = store.addQuantitativeObservation({
      indicator_id: body.indicator_id,
      observed_date: body.observed_date,
      value: body.value,
      unit: body.unit?.trim() || "units",
      source_name: body.source_name,
      source_url: cleanUrl,
      note: body.note ?? null,
      data_origin: dataOrigin,
    });
    return res.status(201).json({ observation: created });
  });

  router.post("/empirical/observations/import", (req, res) => {
    const allowedIndicators = new Set([
      "ind_compute_elasticity",
      "ind_alignment_eval_pass",
      "ind_cognitive_labor_displacement",
      "ind_compute_metering_verification",
    ]);
    const body = req.body as {
      observations?: Array<Record<string, unknown>>;
      csv?: string;
      default_origin?: "verified_external" | "illustrative_seed";
    };

    const parseCsvLine = (line: string): string[] => {
      const cells: string[] = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i += 1;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === "," && !inQuotes) {
          cells.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };

    let rawRows: Array<Record<string, unknown>>;
    if (Array.isArray(body?.observations)) {
      rawRows = body.observations;
    } else if (typeof body?.csv === "string" && body.csv.trim()) {
      const lines = body.csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        return res
          .status(400)
          .json({ error: "CSV must include a header row and at least one data row." });
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
      rawRows = lines.slice(1).map((line) => {
        const vals = parseCsvLine(line);
        const rec: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          rec[h] = vals[idx] ?? "";
        });
        return rec;
      });
    } else {
      return res
        .status(400)
        .json({ error: "Provide either an 'observations' array or a 'csv' string." });
    }

    const validRows: Array<{
      indicator_id: string;
      observed_date: string;
      value: number;
      unit: string;
      source_name: string;
      source_url: string | null;
      note: string | null;
      data_origin: "verified_external" | "illustrative_seed";
    }> = [];
    const rejected: Array<{ row: number; reason: string }> = [];
    const defaultOrigin =
      body.default_origin === "illustrative_seed"
        ? "illustrative_seed"
        : "verified_external";

    rawRows.forEach((row, idx) => {
      const rowNum = idx + 1;
      const indicatorId = String(row.indicator_id ?? "").trim();
      const observedDate = String(row.observed_date ?? "").trim();
      const valueNum = Number(row.value);
      const sourceName = String(row.source_name ?? "").trim();
      const unit = String(row.unit ?? "").trim() || "units";
      const note = row.note ? String(row.note).trim() || null : null;
      const originRaw = String(row.data_origin ?? "").trim();
      const dataOrigin: "verified_external" | "illustrative_seed" =
        originRaw === "illustrative_seed"
          ? "illustrative_seed"
          : originRaw === "verified_external"
          ? "verified_external"
          : defaultOrigin;

      if (!allowedIndicators.has(indicatorId)) {
        rejected.push({ row: rowNum, reason: `Unknown indicator_id '${indicatorId}'` });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}/.test(observedDate)) {
        rejected.push({ row: rowNum, reason: `Invalid observed_date '${observedDate}'` });
        return;
      }
      if (!Number.isFinite(valueNum)) {
        rejected.push({ row: rowNum, reason: `Non-numeric value '${String(row.value ?? "")}'` });
        return;
      }
      if (!sourceName) {
        rejected.push({ row: rowNum, reason: "Missing source_name" });
        return;
      }

      let cleanUrl: string | null = null;
      const rawUrl = String(row.source_url ?? "").trim();
      if (!rawUrl && dataOrigin === "verified_external") {
        rejected.push({
          row: rowNum,
          reason: "Missing source_url (required for verified_external observations)",
        });
        return;
      }
      if (rawUrl) {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            rejected.push({ row: rowNum, reason: "source_url must use http:// or https://" });
            return;
          }
          cleanUrl = parsed.toString();
        } catch {
          rejected.push({ row: rowNum, reason: `Invalid source_url '${rawUrl}'` });
          return;
        }
      }

      validRows.push({
        indicator_id: indicatorId,
        observed_date: observedDate.slice(0, 10),
        value: valueNum,
        unit,
        source_name: sourceName,
        source_url: cleanUrl,
        note,
        data_origin: dataOrigin,
      });
    });

    const result = store.bulkAddQuantitativeObservations(validRows);
    return res.status(201).json({
      imported_count: result.added.length,
      duplicate_count: result.duplicates,
      rejected_count: rejected.length,
      rejected,
      observations: result.added,
    });
  });

  router.delete("/empirical/observations/:id", (req, res) => {
    const deleted = store.deleteQuantitativeObservation(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Observation not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  // External Validity Foresight Scorecards
  router.get("/validity/scorecards", (_req, res) => {
    const items = [...store.foresightScorecards.values()].sort((a, b) =>
      b.issued_date.localeCompare(a.issued_date)
    );
    res.json({ scorecards: items });
  });

  router.post("/validity/scorecards", (req, res) => {
    const body = req.body as {
      question?: string;
      domain?: string;
      issued_date?: string;
      target_date?: string;
      forecast_prob?: number;
      resolution_criteria?: string | null;
      is_backfill?: boolean;
      forecast_origin?: string;
      evidence_ref?: string | null;
    };
    if (!body?.question?.trim() || body.question.trim().length < 10) {
      return res
        .status(400)
        .json({ error: "question must be at least 10 characters." });
    }
    if (
      !body.target_date ||
      !/^\d{4}-\d{2}-\d{2}/.test(body.target_date.trim())
    ) {
      return res.status(400).json({ error: "target_date must be YYYY-MM-DD." });
    }
    if (
      typeof body.forecast_prob !== "number" ||
      !Number.isFinite(body.forecast_prob) ||
      body.forecast_prob < 0.01 ||
      body.forecast_prob > 0.99
    ) {
      return res
        .status(400)
        .json({ error: "forecast_prob must be between 0.01 and 0.99." });
    }
    const allowedOrigins = new Set(["prospective", "retrospective", "imported"]);
    if (
      body.forecast_origin !== undefined &&
      (typeof body.forecast_origin !== "string" || !allowedOrigins.has(body.forecast_origin))
    ) {
      return res.status(400).json({
        error: "forecast_origin must be 'prospective', 'retrospective', or 'imported'.",
      });
    }
    try {
      const created = store.addForesightScorecard({
        question: body.question,
        domain: body.domain || "alignment",
        issued_date: body.issued_date,
        target_date: body.target_date,
        forecast_prob: body.forecast_prob,
        resolution_criteria: body.resolution_criteria ?? null,
        is_backfill: body.is_backfill,
        forecast_origin: body.forecast_origin as
          | "prospective"
          | "retrospective"
          | "imported"
          | undefined,
        evidence_ref: body.evidence_ref ?? null,
      });
      return res.status(201).json({ scorecard: created });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Invalid scorecard provenance.";
      return res.status(400).json({ error: msg });
    }
  });

  router.patch("/validity/scorecards/:id", (req, res) => {
    const body = req.body as {
      status?: ScorecardStatus;
      resolution_note?: string | null;
    };
    const allowed: ScorecardStatus[] = [
      "open",
      "resolved_yes",
      "resolved_no",
      "ambiguous",
    ];
    if (!body?.status || !allowed.includes(body.status)) {
      return res.status(400).json({ error: "Invalid scorecard status." });
    }
    try {
      const updated = store.updateForesightScorecard(req.params.id, {
        status: body.status,
        resolution_note: body.resolution_note,
      });
      if (!updated) {
        return res.status(404).json({ error: "Scorecard not found." });
      }
      return res.json({ scorecard: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Scorecard is locked.";
      return res.status(409).json({ error: msg });
    }
  });

  router.delete("/validity/scorecards/:id", (req, res) => {
    const deleted = store.deleteForesightScorecard(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Scorecard not found." });
    }
    return res.json({ deleted: true, id: req.params.id });
  });

  // Full multi-type analytics & visualization suite
  router.get("/analysis/suite", (_req, res) => {
    const suite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()].sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      ),
      signals: [...store.signals.values()].sort(
        (a, b) => b.relevance_score - a.relevance_score
      ),
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    res.json(suite);
  });

  // Unified Parameter Sweep, Attractors, Morris Sensitivity, Robustness, Transitions & Condition Rules
  router.post("/analysis/sweep", (req, res) => {
    const body = (req.body ?? {}) as {
      source_mode?: SweepSourceMode;
      target_metric?: SweepTargetMetric;
      condition_target?: SweepConditionTarget;
      sample_size?: number;
      morris_trajectories?: number;
      seed?: number;
      scan_parameter?: string;
    };
    try {
      const result = runSimulationSweep({
        corpusScenarios: [...store.scenarios.values()],
        corpusSignals: [...store.signals.values()],
        source_mode: body.source_mode,
        target_metric: body.target_metric,
        condition_target: body.condition_target,
        sample_size: body.sample_size,
        morris_trajectories: body.morris_trajectories,
        seed: body.seed,
        scan_parameter: body.scan_parameter,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to run simulation sweep.";
      res.status(500).json({ error: msg });
    }
  });

  // Comprehensive Report Data Aggregation for PDF Report Generator
  router.get("/report-data", (_req, res) => {
    const payload = buildReportDataPayload({
      experiments: [...store.experiments.values()],
      parameterSetsCount: store.parameterSets.size,
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      validationResults: [...store.validationResults],
      scenarioSignals: [...store.scenarioSignals],
      parameterSetSignals: [...store.parameterSetSignals],
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    res.json(payload);
  });
}
