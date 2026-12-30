import { Worker } from "node:worker_threads";
import { robustnessOptions } from "../robustness.ts";
import fs from "node:fs";
import path from "node:path";
import type express from "express";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { buildReportDataPayload } from "../pipelineStateless.ts";
import {
  detectValidatedTrendsReport,
  evaluateClassifierBenchmark,
  reprocessSignalRecord,
} from "../signalEngine.ts";
import {
  MAX_SAVED_SWEEP_SUMMARIES,
  runSimulationSweep,
  summarizeSweepForStorage,
  scanParameterInteractionHeatmap,
  type HeatmapOutcomeMetric,
  type SweepAnalysisResult,
  type SweepConditionTarget,
  type SweepSourceMode,
  type SweepTargetMetric,
} from "../simulationSweepEngine.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";
import {
  ALL_SOURCE_REVIEW_STATUSES,
  getBuiltinSourceGovernanceRegistry,
  isValidFeedCategory,
  isValidSourceReviewStatus,
  type FeedCategory,
} from "../feedConnectors.ts";
import {
  buildSignalTimeSeries,
  computeEmpiricalCrossCorrelation,
  detectSignalChangepoints,
  type RollingWindowDays,
  type TimeSeriesBucket,
} from "../timeSeriesEngine.ts";
import { generateDailySignalBrief } from "../dailyBriefEngine.ts";
import { store } from "../store.ts";
import type { ObservationDataOrigin, ScorecardStatus, SignalRecord } from "../types.ts";

export function registerSignalsAndAnalysisRoutes(
  router: express.Router
): void {
  // Signals
  router.get("/signals/summary", (_req, res) => {
    const byClassification: Record<string, number> = {};
    const byOrigin: Record<string, number> = {
      verified_external: 0,
      illustrative_seed: 0,
      unspecified: 0,
    };
    const bySource: Record<string, number> = {};
    let earliestDate: string | null = null;
    let latestDate: string | null = null;

    for (const sig of store.signals.values()) {
      const cls = sig.classification || "unclassified";
      byClassification[cls] = (byClassification[cls] ?? 0) + 1;

      const origin =
        sig.data_origin === "verified_external"
          ? "verified_external"
          : sig.data_origin === "illustrative_seed"
          ? "illustrative_seed"
          : "unspecified";
      byOrigin[origin] = (byOrigin[origin] ?? 0) + 1;

      const src = sig.source_name || "unknown";
      bySource[src] = (bySource[src] ?? 0) + 1;

      const dateStr = (sig.publication_date || sig.created_at || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        if (!earliestDate || dateStr < earliestDate) earliestDate = dateStr;
        if (!latestDate || dateStr > latestDate) latestDate = dateStr;
      }
    }

    const clustering = store.getEventClusteringSummary();
    res.json({
      total: store.signals.size,
      by_classification: byClassification,
      by_origin: byOrigin,
      by_source: bySource,
      earliest_date: earliestDate,
      latest_date: latestDate,
      event_clustering: {
        raw_signal_count: clustering.raw_signal_count,
        unique_event_count: clustering.unique_event_count,
        syndicated_event_count: clustering.syndicated_event_count,
        mean_source_multiplicity: clustering.mean_source_multiplicity,
        max_source_multiplicity: clustering.max_source_multiplicity,
        dedup_compression_ratio: clustering.dedup_compression_ratio,
      },
    });
  });

  const cachedClassifierBenchmark = evaluateClassifierBenchmark();

  router.get("/signals", (req, res) => {
    const classification =
      typeof req.query.classification === "string" ? req.query.classification.trim() : undefined;
    const sourceName =
      typeof req.query.source_name === "string" ? req.query.source_name.trim() : undefined;
    const dataOrigin =
      typeof req.query.data_origin === "string" ? req.query.data_origin.trim() : undefined;
    const searchQuery =
      typeof req.query.q === "string" ? req.query.q.trim() : "";
    const searchQueryLower = searchQuery.toLowerCase();
    const sortMode =
      typeof req.query.sort === "string" && req.query.sort === "date" ? "date" : "relevance";

    const rawDays = req.query.days !== undefined ? Number(req.query.days) : NaN;
    const days =
      Number.isFinite(rawDays) && rawDays > 0 ? Math.min(3650, Math.trunc(rawDays)) : null;

    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.trunc(rawLimit)) : null;

    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const offset =
      Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.trunc(rawOffset) : 0;

    // Fast indexed FTS5 lookup when backed by SQLite
    const ftsMatchIds = searchQuery ? store.searchSignalIds(searchQuery) : null;

    const cutoffMs = days !== null ? Date.now() - days * 86_400_000 : null;
    const filterClassification = Boolean(classification && classification !== "all");
    const filterSource = Boolean(sourceName && sourceName !== "all");
    const filterOrigin =
      dataOrigin === "verified_external" || dataOrigin === "illustrative_seed";

    // Filter in a single pass and enrich only legacy signals lacking direction_profile.
    const items: SignalRecord[] = [];
    for (const s of store.signals.values()) {
      if (filterClassification && s.classification !== classification) continue;
      if (filterSource && s.source_name !== sourceName) continue;
      if (filterOrigin && s.data_origin !== dataOrigin) continue;
      if (cutoffMs !== null) {
        const raw = s.publication_date || s.collection_date || s.created_at;
        const ms = raw ? Date.parse(raw) : NaN;
        if (!Number.isFinite(ms) || ms < cutoffMs) continue;
      }
      if (searchQuery) {
        if (ftsMatchIds !== null) {
          if (!ftsMatchIds.has(s.id)) continue;
        } else if (
          !`${s.title} ${s.content} ${s.source_name}`.toLowerCase().includes(searchQueryLower)
        ) {
          continue;
        }
      }
      items.push(
        s.direction_profile ? s : reprocessSignalRecord(s, "direction_profile_enrichment")
      );
    }
    const clusteringSummary = store.getEventClusteringSummary();

    if (sortMode === "date") {
      items.sort((a, b) => {
        const da = a.publication_date || a.created_at || "";
        const db = b.publication_date || b.created_at || "";
        return db.localeCompare(da) || b.relevance_score - a.relevance_score;
      });
    } else {
      items.sort((a, b) => b.relevance_score - a.relevance_score);
    }

    const total = items.length;
    const pagedItems =
      limit !== null ? items.slice(offset, offset + limit) : offset > 0 ? items.slice(offset) : items;

    const { trends, validation } = detectValidatedTrendsReport(items, 2, 12);
    const totalTrendMentionSharePct =
      Math.round(
        trends.reduce((acc, t) => acc + Number(t.share ?? 0) * 100, 0) * 10
      ) / 10;

    res.json({
      signals: pagedItems,
      pagination: {
        total,
        returned: pagedItems.length,
        limit,
        offset,
        has_more: offset + pagedItems.length < total,
        days,
      },
      event_clustering: clusteringSummary,
      trends,
      trend_validation: {
        ...validation,
        is_overlapping: true,
        total_mention_share_pct: totalTrendMentionSharePct,
        overlap_note: `Multi-label thematic matching: individual signals can match multiple ontology themes (or none), so the share column sums to ${totalTrendMentionSharePct}%${totalTrendMentionSharePct > 100 ? " (>100%)" : ""}.`,
      },
      classifier_benchmark: cachedClassifierBenchmark,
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
      feed_ids?: string[];
      older_than_hours?: number;
      limit?: number;
      arxiv_query?: string;
    };
    const limit = Math.max(1, Math.min(20, Math.trunc(body?.limit ?? 6)));
    const arxivQuery = body?.arxiv_query?.trim() || undefined;
    const rawHours = body?.older_than_hours;
    const olderThanHours =
      typeof rawHours === "number" && Number.isFinite(rawHours) && rawHours > 0
        ? Math.min(8760, rawHours)
        : undefined;
    const feedIds = Array.isArray(body?.feed_ids)
      ? body.feed_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : undefined;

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

    const summary = await store.syncEnabledFeeds({
      limit,
      arxivQuery,
      olderThanHours,
      feedIds,
    });
    const mode = olderThanHours !== undefined ? "stale" : feedIds?.length ? "selected" : "all";
    return res.json({
      mode,
      older_than_hours: olderThanHours ?? null,
      ...summary,
      feeds: [...store.feeds.values()],
    });
  });

  router.post("/signals/daily-brief", async (req, res) => {
    const body = req.body as {
      signals?: SignalRecord[];
      window_hours?: number;
      signal_ids?: string[];
      use_ollama?: boolean;
      model?: string;
      temperature?: number | null;
      min_signals?: number;
    };

    const sourceSignals = Array.isArray(body?.signals)
      ? body.signals
      : [...store.signals.values()];

    try {
      const brief = await generateDailySignalBrief({
        signals: sourceSignals,
        windowHours:
          typeof body?.window_hours === "number" && Number.isFinite(body.window_hours)
            ? body.window_hours
            : 24,
        signalIds: Array.isArray(body?.signal_ids)
          ? body.signal_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          : undefined,
        useOllama: Boolean(body?.use_ollama),
        model: typeof body?.model === "string" ? body.model : undefined,
        temperature:
          typeof body?.temperature === "number" && Number.isFinite(body.temperature)
            ? body.temperature
            : undefined,
        minSignals:
          typeof body?.min_signals === "number" && Number.isFinite(body.min_signals)
            ? body.min_signals
            : 3,
      });
      return res.json({ brief });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate daily signal brief.";
      return res.status(500).json({ error: msg });
    }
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
      "controlled",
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
    const dataOrigin =
      body.data_origin === "verified_external"
        ? "verified_external"
        : "illustrative_seed";
    let cleanUrl: string | null = null;
    const rawUrl = typeof body.source_url === "string" ? body.source_url.trim() : "";
    if (!rawUrl && dataOrigin === "verified_external") {
      return res.status(400).json({
        error: "source_url is required for verified_external observations.",
      });
    }
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl);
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
      body.default_origin === "verified_external"
        ? "verified_external"
        : "illustrative_seed";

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

  // Keep variance experiments isolated from the store and the request event loop.
  let activeStudies = 0;
  router.post("/analysis/robustness", async (req, res) => {
    let settings;
    try {
      settings = robustnessOptions(req.body ?? {});
    } catch (error) {
      return res.status(400).json({ error: (error as Error).message });
    }
    if (activeStudies >= 2) {
      return res.status(503).json({ error: "Two studies are already running. Retry shortly." });
    }
    activeStudies++;
    try {
      const result = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL("../robustnessWorker.ts", import.meta.url), {
          workerData: settings,
        });
        // A disconnected client no longer needs a CPU-intensive study.
        const cancel = () => { void worker.terminate(); };
        res.once("close", cancel);
        worker.once("exit", () => res.off("close", cancel));
        if (res.destroyed) cancel();
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", () => reject(new Error("Study exited before returning results.")));
      });
      if (!res.destroyed) return res.json(result);
    } catch (error) {
      if (!res.destroyed) return res.status(500).json({ error: (error as Error).message });
    } finally {
      activeStudies--;
    }
  });

  // Unified Parameter Sweep, Replication Envelope, Manifest, Attractors, Morris Sensitivity, Robustness, Transitions, 2D Heatmap, Condition Rules & Method-Normalized Comparison
  router.post("/analysis/sweep", (req, res) => {
    const body = (req.body ?? {}) as {
      source_mode?: SweepSourceMode;
      target_metric?: SweepTargetMetric;
      condition_target?: SweepConditionTarget;
      sample_size?: number;
      morris_trajectories?: number;
      seed?: number;
      replicates?: number;
      scan_parameter?: string;
      heatmap_x_param?: string;
      heatmap_y_param?: string;
      heatmap_resolution?: number;
      heatmap_metric?: HeatmapOutcomeMetric;
      include_method_comparison?: boolean;
      save_summary?: boolean;
      label?: string;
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
        replicates: body.replicates,
        scan_parameter: body.scan_parameter,
        heatmap_x_param: body.heatmap_x_param,
        heatmap_y_param: body.heatmap_y_param,
        heatmap_resolution: body.heatmap_resolution,
        heatmap_metric: body.heatmap_metric,
        include_method_comparison: body.include_method_comparison,
      });
      const saved_summary = body.save_summary
        ? store.saveSimulationSweep(result, body.label)
        : null;
      res.json({ ...result, report_summary: saved_summary ?? summarizeSweepForStorage(result), ...(saved_summary ? {saved_summary}: {}) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to run simulation sweep.";
      res.status(500).json({ error: msg });
    }
  });

  // Fast 2D Parameter Interaction Heatmap / Phase-Slice rescan without re-running Morris/k-medoids
  router.post("/analysis/sweep/heatmap", (req, res) => {
    const body = (req.body ?? {}) as {
      seed?: number;
      x_param?: string;
      y_param?: string;
      resolution?: number;
      metric?: HeatmapOutcomeMetric;
      source_mode?: SweepSourceMode;
    };
    try {
      const seed = Number.isFinite(body.seed) ? Math.trunc(body.seed!) : 2026;
      const firstCorpus =
        body.source_mode !== "synthetic"
          ? [...store.scenarios.values()][0]?.structured_data
          : undefined;
      const anchor = firstCorpus ?? generateSpeculativeParameters(seed, true);
      const heatmap = scanParameterInteractionHeatmap({
        anchor,
        x_param: body.x_param,
        y_param: body.y_param,
        resolution: body.resolution,
        metric: body.metric,
      });
      res.json({ heatmap });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to scan 2D parameter heatmap.";
      res.status(500).json({ error: msg });
    }
  });

  // Saved Simulation Lab Sweep Summaries (size-bounded in oasios_store.json)
  router.get("/analysis/sweeps", (_req, res) => {
    const sweeps = store.getSimulationSweeps();
    res.json({
      sweeps,
      latest: store.getLatestSimulationLabSummary(),
      max_saved: MAX_SAVED_SWEEP_SUMMARIES,
    });
  });

  router.get("/analysis/sweeps/latest", (_req, res) => {
    res.json({
      summary: store.getLatestSimulationLabSummary(),
    });
  });

  router.post("/analysis/sweeps", (req, res) => {
    const body = (req.body ?? {}) as {
      result?: SweepAnalysisResult;
      label?: string;
    };
    if (!body?.result || !body.result.manifest || !body.result.replication) {
      return res.status(400).json({
        error: "A valid sweep result containing manifest and replication data is required.",
      });
    }
    try {
      const summary = store.saveSimulationSweep(body.result, body.label);
      return res.status(201).json({
        summary,
        sweeps: store.getSimulationSweeps(),
        max_saved: MAX_SAVED_SWEEP_SUMMARIES,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save sweep summary.";
      return res.status(500).json({ error: msg });
    }
  });

  router.delete("/analysis/sweeps/:id", (req, res) => {
    const deleted = store.deleteSimulationSweep(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Saved sweep summary not found." });
    }
    return res.json({
      deleted: true,
      sweeps: store.getSimulationSweeps(),
    });
  });

  // Phase 5: Time-Series Research Tools
  router.get("/signals/time-series", (req, res) => {
    const rawBucket = String(req.query.bucket ?? "week");
    const bucket: TimeSeriesBucket =
      rawBucket === "day" || rawBucket === "month" ? rawBucket : "week";
    const rawWin = Number(req.query.window ?? 14);
    const windowDays: RollingWindowDays =
      rawWin === 7 || rawWin === 30 ? rawWin : 14;
    const domain =
      typeof req.query.domain === "string" && req.query.domain.trim()
        ? req.query.domain.trim()
        : null;
    const includeResidual =
      String(req.query.includeResidual ?? "true").toLowerCase() !== "false";
    const excludeUnverified =
      String(req.query.excludeUnverified ?? "false").toLowerCase() === "true";

    const result = buildSignalTimeSeries({
      signals: [...store.signals.values()],
      feeds: [...store.feeds.values()],
      bucket,
      windowDays,
      domain,
      includeResidual,
      excludeUnverified,
    });
    res.json(result);
  });

  router.get("/signals/changepoints", (req, res) => {
    const rawBucket = String(req.query.bucket ?? "week");
    const bucket: TimeSeriesBucket =
      rawBucket === "day" || rawBucket === "month" ? rawBucket : "week";
    const rawWin = Number(req.query.window ?? 14);
    const windowDays: RollingWindowDays =
      rawWin === 7 || rawWin === 30 ? rawWin : 14;
    const domain =
      typeof req.query.domain === "string" && req.query.domain.trim()
        ? req.query.domain.trim()
        : null;
    const includeResidual =
      String(req.query.includeResidual ?? "true").toLowerCase() !== "false";
    const excludeUnverified =
      String(req.query.excludeUnverified ?? "false").toLowerCase() === "true";
    const zThreshold =
      req.query.zThreshold !== undefined ? Number(req.query.zThreshold) : undefined;
    const cusumThreshold =
      req.query.cusumThreshold !== undefined
        ? Number(req.query.cusumThreshold)
        : undefined;

    const result = detectSignalChangepoints({
      signals: [...store.signals.values()],
      feeds: [...store.feeds.values()],
      bucket,
      windowDays,
      domain,
      includeResidual,
      excludeUnverified,
      zThreshold,
      cusumThreshold,
    });
    res.json(result);
  });

  router.get("/empirical/cross-correlation", (req, res) => {
    const indicatorId =
      typeof req.query.indicator_id === "string" && req.query.indicator_id.trim()
        ? req.query.indicator_id.trim()
        : null;
    const domain =
      typeof req.query.domain === "string" && req.query.domain.trim()
        ? req.query.domain.trim()
        : null;
    const rawOrigin = String(req.query.data_origin ?? "verified_external");
    const dataOrigin: ObservationDataOrigin =
      rawOrigin === "illustrative_seed" ? "illustrative_seed" : "verified_external";
    const bucket: "day" | "week" =
      String(req.query.bucket ?? "week") === "day" ? "day" : "week";
    const maxLagDays =
      req.query.max_lag_days !== undefined ? Number(req.query.max_lag_days) : undefined;
    const lagStepDays =
      req.query.lag_step_days !== undefined
        ? Number(req.query.lag_step_days)
        : undefined;
    const minOverlap =
      req.query.min_overlap !== undefined ? Number(req.query.min_overlap) : undefined;
    const excludeUnverified =
      String(req.query.excludeUnverified ?? "false").toLowerCase() === "true";

    const result = computeEmpiricalCrossCorrelation({
      signals: [...store.signals.values()],
      observations: [...store.quantitativeObservations],
      indicatorId,
      domain,
      dataOrigin,
      bucket,
      maxLagDays,
      lagStepDays,
      minOverlap,
      excludeUnverified,
    });
    res.json(result);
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
      simulationLabSummary: store.getLatestSimulationLabSummary(),
    });
    res.json(payload);
  });
}
