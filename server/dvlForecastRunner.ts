import { evidenceTime } from "./evidenceTime.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import { canonicalJson } from "../src/utils/packageEncoding.ts";
import {
  appendForecastEventsV2,
  readMixedForecastRegistry,
  type MetricTypeV2,
  type ProjectedForecast,
  type ResolutionStatusV2,
} from "./forecastRegistry.ts";
import {
  DEFAULT_CONFIDENCE_LEVEL,
  DEFAULT_WINDOW_SIZE,
  extractMetricObservation,
  filterTrainingSnapshots,
  runBetaBinomialModel,
  runCountModel,
  runHistoricalMeanModel,
  runLastValueModel,
  type DvlModelId,
  type ModelForecastResult,
  type TargetMetric,
} from "./dvlModels.ts";
import {
  scoreForecastBatch,
  skillScore,
  type ExcludedCounts,
  type ForecastBatchScoreSummary,
  type ScorableForecastItem,
} from "./dvlScoring.ts";
import {
  getIsoUtcWeekBounds,
  assertSnapshotBinding,
  type WeeklySnapshotV1,
} from "./weeklySnapshot.ts";

export const CALIBRATION_MIN_RESOLVED = 20;
export const DVL_ONTOLOGY_VERSION = "2.0";
export const BASELINE_MODEL_IDS: DvlModelId[] = ["last_value", "historical_mean"];

function sha256Hex(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function encodeDomain(
  targetMetric: TargetMetric,
  category?: string,
  categoryPair?: [string, string]
): string {
  if (targetMetric === "eligible_event_count") return "eligible_event_count";
  if (targetMetric === "category_share" && category) return `category_share:${category}`;
  if (targetMetric === "category_pair_share" && categoryPair) {
    return `category_pair_share:${categoryPair[0]}+${categoryPair[1]}`;
  }
  throw new Error(`Cannot encode target domain for metric "${targetMetric}"`);
}

function decodeDomain(domain: string): {
  targetMetric: TargetMetric;
  category?: string;
  categoryPair?: [string, string];
} | null {
  if (domain === "eligible_event_count") {
    return { targetMetric: "eligible_event_count" };
  }
  if (domain.startsWith("category_share:")) {
    const cat = domain.slice("category_share:".length).trim();
    if (!cat) return null;
    return { targetMetric: "category_share", category: cat };
  }
  if (domain.startsWith("category_pair_share:")) {
    const raw = domain.slice("category_pair_share:".length).trim();
    const parts = raw.split("+");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    return { targetMetric: "category_pair_share", categoryPair: [parts[0], parts[1]] };
  }
  return null;
}

function slugifyDomain(domain: string): string {
  return domain.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

export interface RegisteredForecastSummary {
  id: string;
  domain: string;
  metric_type: MetricTypeV2;
  model_id: DvlModelId;
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  sha256: string;
}

export interface RegisterWeeklyForecastsResult {
  target_week: string;
  target_date: string;
  cutoff_at: string;
  recorded_at: string;
  training_weeks: string[];
  registered_count: number;
  skipped: Array<{ domain: string; model_id: DvlModelId; reason: string }>;
  entries: RegisteredForecastSummary[];
}

export function registerWeeklyForecasts(input: {
  ledgerPath: string;
  snapshots: WeeklySnapshotV1[];
  targetWeek: string;
  cutoffAt?: string;
  /** Trusted programmatic clock seam for isolated fixtures. */
  recordedAt?: string;
  categories?: string[];
  categoryPairs?: Array<[string, string]>;
  models?: DvlModelId[];
  windowSize?: number;
  confidenceLevel?: number;
}): RegisterWeeklyForecastsResult {
  const targetBounds = getIsoUtcWeekBounds(input.targetWeek);
  for (const snapshot of input.snapshots) assertSnapshotBinding(snapshot);
  const recordedAt = input.recordedAt ?? new Date().toISOString();
  const cutoffAt = input.cutoffAt ?? recordedAt;
  const cutoffMs = evidenceTime(cutoffAt);
  const recordedMs = evidenceTime(recordedAt);
  const targetStartMs = evidenceTime(targetBounds.week_start);

  if (!Number.isFinite(cutoffMs)) {
    throw new Error(`Invalid cutoffAt timestamp: "${cutoffAt}"`);
  }
  if (!Number.isFinite(recordedMs)) {
    throw new Error(`Invalid recordedAt timestamp: "${recordedAt}"`);
  }
  if (recordedMs >= targetStartMs) {
    throw Error("Look-ahead violation: registration must precede target week_start");
  }
  if (cutoffMs >= targetStartMs) {
    throw new Error(
      `Look-ahead violation: cutoffAt (${cutoffAt}) must strictly precede target week_start (${targetBounds.week_start}) for ${targetBounds.iso_week}.`
    );
  }
  if (cutoffMs > recordedMs) {
    throw new Error(
      `Invalid registration time: cutoffAt (${cutoffAt}) must not follow recordedAt (${recordedAt}).`
    );
  }

  const windowSize = input.windowSize ?? DEFAULT_WINDOW_SIZE;
  const confidenceLevel = input.confidenceLevel ?? DEFAULT_CONFIDENCE_LEVEL;
  const allowedModels = input.models ? new Set<DvlModelId>(input.models) : null;

  const eligibleSnapshots = filterTrainingSnapshots({
    snapshots: input.snapshots,
    cutoffAt,
    targetWeekStart: targetBounds.week_start,
  });

  const targetDate = targetBounds.week_end.slice(0, 10);
  const trainingWeeks = eligibleSnapshots.map((s) => s.iso_week);
  const skipped: Array<{ domain: string; model_id: DvlModelId; reason: string }> = [];
  const registrations: Array<{ payload: unknown; summary: Omit<RegisteredForecastSummary, "sha256"> }> = [];

  if (eligibleSnapshots.length === 0) {
    return {
      target_week: targetBounds.iso_week,
      target_date: targetDate,
      cutoff_at: cutoffAt,
      recorded_at: recordedAt,
      training_weeks: [],
      registered_count: 0,
      skipped: [{ domain: "eligible_event_count", model_id: "last_value", reason: "no_complete_snapshots" }],
      entries: [],
    };
  }

  const latestSnap = eligibleSnapshots[eligibleSnapshots.length - 1];
  const evidence = {
    cutoff_at: cutoffAt,
    snapshot_sha256: latestSnap.snapshot_sha256,
    iso_week: latestSnap.iso_week,
    panel_version: latestSnap.panel_version,
    rules_version: latestSnap.rules_version,
    source_coverage: `${latestSnap.core_sources_succeeded}/${latestSnap.core_sources_total} core sources succeeded`,
  };

  interface TaskSpec {
    targetMetric: TargetMetric;
    metricType: MetricTypeV2;
    domain: string;
    question: string;
    criteria: string;
    category?: string;
    categoryPair?: [string, string];
    run: (modelId: DvlModelId) => ModelForecastResult;
    modelIds: DvlModelId[];
  }

  const tasks: TaskSpec[] = [
    {
      targetMetric: "eligible_event_count",
      metricType: "count",
      domain: encodeDomain("eligible_event_count"),
      question: `What will eligible_event_count be in frozen snapshot ${targetBounds.iso_week}?`,
      criteria: `Exact eligible_event_count from frozen complete weekly snapshot ${targetBounds.iso_week} (${latestSnap.panel_version}, ${latestSnap.rules_version}).`,
      modelIds: ["last_value", "historical_mean", "count_model"],
      run: (modelId) => {
        if (modelId === "last_value") {
          return runLastValueModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "eligible_event_count",
            targetWeekStart: targetBounds.week_start,
          });
        }
        if (modelId === "historical_mean") {
          return runHistoricalMeanModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "eligible_event_count",
            targetWeekStart: targetBounds.week_start,
            windowSize,
          });
        }
        return runCountModel({
          snapshots: eligibleSnapshots,
          cutoffAt,
          targetWeekStart: targetBounds.week_start,
          windowSize,
          confidenceLevel,
        });
      },
    },
  ];

  for (const category of input.categories ?? []) {
    const domain = encodeDomain("category_share", category);
    tasks.push({
      targetMetric: "category_share",
      metricType: "share",
      domain,
      question: `What share of eligible events will carry category "${category}" in ${targetBounds.iso_week}?`,
      criteria: `by_category["${category}"] / eligible_event_count from frozen complete weekly snapshot ${targetBounds.iso_week}.`,
      category,
      modelIds: ["last_value", "historical_mean", "beta_binomial"],
      run: (modelId) => {
        if (modelId === "last_value") {
          return runLastValueModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "category_share",
            targetWeekStart: targetBounds.week_start,
            category,
          });
        }
        if (modelId === "historical_mean") {
          return runHistoricalMeanModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "category_share",
            targetWeekStart: targetBounds.week_start,
            category,
            windowSize,
          });
        }
        return runBetaBinomialModel({
          snapshots: eligibleSnapshots,
          cutoffAt,
          targetWeekStart: targetBounds.week_start,
          category,
          windowSize,
          confidenceLevel,
        });
      },
    });
  }

  for (const pair of input.categoryPairs ?? []) {
    const domain = encodeDomain("category_pair_share", undefined, pair);
    tasks.push({
      targetMetric: "category_pair_share",
      metricType: "share",
      domain,
      question: `What share of eligible events will carry pair "${pair[0]}+${pair[1]}" in ${targetBounds.iso_week}?`,
      criteria: `Co-occurring count("${pair[0]}", "${pair[1]}") / eligible_event_count from frozen complete weekly snapshot ${targetBounds.iso_week}.`,
      categoryPair: pair,
      modelIds: ["last_value", "historical_mean", "beta_binomial"],
      run: (modelId) => {
        if (modelId === "last_value") {
          return runLastValueModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "category_pair_share",
            targetWeekStart: targetBounds.week_start,
            categoryPair: pair,
          });
        }
        if (modelId === "historical_mean") {
          return runHistoricalMeanModel({
            snapshots: eligibleSnapshots,
            cutoffAt,
            targetMetric: "category_pair_share",
            targetWeekStart: targetBounds.week_start,
            categoryPair: pair,
            windowSize,
          });
        }
        return runBetaBinomialModel({
          snapshots: eligibleSnapshots,
          cutoffAt,
          targetWeekStart: targetBounds.week_start,
          categoryPair: pair,
          windowSize,
          confidenceLevel,
        });
      },
    });
  }

  const existingIds = new Set<string>();
  const existingTuples = new Set<string>();
  if (fs.existsSync(input.ledgerPath)) {
    const existing = readMixedForecastRegistry(input.ledgerPath);
    for (const forecast of existing.forecasts) {
      existingIds.add(forecast.identity.id);
      existingTuples.add(
        `${forecast.identity.target_date}\0${forecast.identity.domain}\0${forecast.latest.model.name}`
      );
    }
  }

  for (const task of tasks) {
    for (const modelId of task.modelIds) {
      if (allowedModels && !allowedModels.has(modelId)) continue;
      const id = `dvl-${targetBounds.iso_week}-${slugifyDomain(task.domain)}-${modelId}`;
      const tupleKey = `${targetDate}\0${task.domain}\0${modelId}`;
      if (existingIds.has(id) || existingTuples.has(tupleKey)) {
        skipped.push({
          domain: task.domain,
          model_id: modelId,
          reason: "already_registered",
        });
        continue;
      }
      const result = task.run(modelId);
      if (result.status !== "ok" || result.point_estimate === null) {
        skipped.push({
          domain: task.domain,
          model_id: modelId,
          reason: String(result.metadata.reason ?? "insufficient_data"),
        });
        continue;
      }

      const configSha = sha256Hex({
        model_id: modelId,
        model_version: result.model_version,
        target_metric: task.targetMetric,
        category: task.category ?? null,
        category_pair: task.categoryPair ?? null,
        window_size: windowSize,
        confidence_level: result.confidence_level,
        ontology_version: DVL_ONTOLOGY_VERSION,
      });

      registrations.push({
        payload: {
          id,
          question: task.question,
          domain: task.domain,
          target_date: targetDate,
          resolution_criteria: task.criteria,
          metric_type: task.metricType,
          point_estimate: result.point_estimate,
          lower: result.lower,
          upper: result.upper,
          confidence_level: result.confidence_level,
          evidence,
          model: {
            name: modelId,
            version: result.model_version,
            configuration_sha256: configSha,
            ontology_version: DVL_ONTOLOGY_VERSION,
          },
        },
        summary: {
          id,
          domain: task.domain,
          metric_type: task.metricType,
          model_id: modelId,
          point_estimate: result.point_estimate,
          lower: result.lower,
          upper: result.upper,
        },
      });
    }
  }

  const written = appendForecastEventsV2(
    input.ledgerPath,
    "register",
    registrations.map(({ payload }) => payload),
    () => {
      const now = input.recordedAt === undefined ? new Date() : new Date(recordedMs);
      if (now.getTime() >= targetStartMs) {
        throw Error("Look-ahead violation: registration must precede target week_start");
      }
      if (now.getTime() < cutoffMs) throw Error("Write time precedes the evidence cutoff");
      return now;
    },
  );
  const entries = written.map((entry, index) => ({ ...registrations[index].summary, sha256: entry.sha256 }));
  return {
    target_week: targetBounds.iso_week,
    target_date: targetDate,
    cutoff_at: cutoffAt,
    recorded_at: written[0]?.recorded_at ?? recordedAt,
    training_weeks: trainingWeeks,
    registered_count: entries.length,
    skipped,
    entries,
  };
}

export interface ResolvedForecastSummary {
  id: string;
  domain: string;
  status: ResolutionStatusV2;
  observed_value: number | null;
  sha256: string;
}

export interface ResolveWeeklyForecastsResult {
  target_week: string;
  target_date: string;
  completeness: "complete" | "incomplete";
  resolved_count: number;
  entries: ResolvedForecastSummary[];
}

export function resolveWeeklyForecasts(input: {
  ledgerPath: string;
  targetSnapshot: WeeklySnapshotV1;
  targetWeek?: string;
  /** Trusted programmatic clock seam for isolated fixtures. */
  resolvedAt?: string;
}): ResolveWeeklyForecastsResult {
  const bounds = assertSnapshotBinding(input.targetSnapshot, input.targetWeek);
  const resolvedAt = input.resolvedAt ?? new Date().toISOString();
  const resolvedMs = evidenceTime(resolvedAt);
  if (!Number.isFinite(resolvedMs)) {
    throw new Error(`Invalid resolvedAt timestamp: "${resolvedAt}"`);
  }
  const frozenMs = evidenceTime(input.targetSnapshot.frozen_at);
  const targetCutoffMs = evidenceTime(bounds.cutoff_at);
  if (!Number.isFinite(frozenMs) || frozenMs < targetCutoffMs || resolvedMs < frozenMs) {
    throw Error("Resolution requires a target snapshot frozen at or after cutoff and available at resolution time");
  }
  const targetDate = bounds.week_end.slice(0, 10);
  const mixed = readMixedForecastRegistry(input.ledgerPath);
  const resolutions: Array<{ payload: unknown; summary: Omit<ResolvedForecastSummary, "sha256"> }> = [];

  for (const forecast of mixed.forecasts) {
    if (forecast.schema_version !== "oasios-forecast-registry-v2") continue;
    if (forecast.resolution !== null) continue;
    if (forecast.identity.target_date !== targetDate) continue;
    const spec = decodeDomain(forecast.identity.domain);
    if (!spec) continue;

    let status: ResolutionStatusV2;
    let observedValue: number | null;
    let note: string;

    if (input.targetSnapshot.rules_version !== forecast.latest.evidence.rules_version) {
      status = "insufficient_data";
      observedValue = null;
      note = `Target snapshot ${input.targetSnapshot.iso_week} uses different weekly rules from the forecast.`;
    } else if (input.targetSnapshot.panel_version !== forecast.latest.evidence.panel_version) {
      status = "insufficient_data";
      observedValue = null;
      note = `Target snapshot ${input.targetSnapshot.iso_week} uses a different source panel from the forecast.`;
    } else if (input.targetSnapshot.completeness === "incomplete") {
      status = "insufficient_data";
      observedValue = null;
      note = `Target snapshot ${input.targetSnapshot.iso_week} is incomplete (${input.targetSnapshot.missing_sources.join(", ") || "missing core sources"}).`;
    } else {
      const obs = extractMetricObservation(
        input.targetSnapshot,
        spec.targetMetric,
        spec.category,
        spec.categoryPair
      );
      if (obs.value === null || !Number.isFinite(obs.value)) {
        status = "insufficient_data";
        observedValue = null;
        note = `Target snapshot ${input.targetSnapshot.iso_week} has zero denominator for ${forecast.identity.domain}.`;
      } else {
        status = "resolved_yes";
        observedValue = obs.value;
        note = `Automated resolution from complete snapshot ${input.targetSnapshot.iso_week} (${input.targetSnapshot.snapshot_sha256.slice(0, 12)}).`;
      }
    }

    resolutions.push({
      payload: {
        id: forecast.identity.id,
        status,
        observed_value: observedValue,
        evidence_ref: input.targetSnapshot.snapshot_sha256,
        resolution_note: note,
      },
      summary: {
        id: forecast.identity.id,
        domain: forecast.identity.domain,
        status,
        observed_value: observedValue,
      },
    });
  }

  const written = appendForecastEventsV2(
    input.ledgerPath,
    "resolve",
    resolutions.map(({ payload }) => payload),
    () => {
      const now = input.resolvedAt === undefined ? new Date() : new Date(resolvedMs);
      if (now.getTime() < frozenMs) throw Error("Target snapshot is unavailable at the write time");
      return now;
    },
  );
  const entries = written.map((entry, index) => ({ ...resolutions[index].summary, sha256: entry.sha256 }));
  return {
    target_week: input.targetSnapshot.iso_week,
    target_date: targetDate,
    completeness: input.targetSnapshot.completeness,
    resolved_count: entries.length,
    entries,
  };
}

export interface ModelScoreEntry {
  model_id: string;
  summary: ForecastBatchScoreSummary;
  by_metric: Record<string, ForecastBatchScoreSummary>;
  skill_vs_last_value: Record<string, number | null>;
  skill_vs_historical_mean: Record<string, number | null>;
}

export interface WeeklyScoreReport {
  registry_head: string | null;
  calibration_status: "insufficient_resolved_forecasts" | "eligible_for_calibration_check";
  calibration_min_resolved: number;
  total_scored: number;
  excluded_counts: ExcludedCounts;
  baselines: DvlModelId[];
  models: ModelScoreEntry[];
}

function toScorableItem(forecast: ProjectedForecast): ScorableForecastItem {
  return {
    id: forecast.identity.id,
    model_id: forecast.latest.model.name,
    metric_type: forecast.latest.metric_type,
    point_estimate: forecast.latest.point_estimate,
    lower: forecast.latest.lower,
    upper: forecast.latest.upper,
    confidence_level: forecast.latest.confidence_level,
    status: forecast.resolution ? forecast.resolution.value.status : "open",
    observed_value: forecast.resolution ? forecast.resolution.value.observed_value : null,
  };
}

export function scoreWeeklyForecasts(input: { ledgerPath: string }): WeeklyScoreReport {
  const mixed = readMixedForecastRegistry(input.ledgerPath);
  const v2Forecasts = mixed.forecasts.filter(
    (f) => f.schema_version === "oasios-forecast-registry-v2"
  );

  const allItems = v2Forecasts.map(toScorableItem);
  const overall = scoreForecastBatch(allItems);

  const itemsByModel = new Map<string, Array<{ metric: string; item: ScorableForecastItem }>>();
  for (const forecast of v2Forecasts) {
    const modelId = forecast.latest.model.name;
    const item = toScorableItem(forecast);
    const list = itemsByModel.get(modelId) ?? [];
    list.push({ metric: forecast.latest.metric_type, item });
    itemsByModel.set(modelId, list);
  }

  const byModelMetricSummary = new Map<string, Record<string, ForecastBatchScoreSummary>>();
  for (const [modelId, entries] of itemsByModel.entries()) {
    const grouped = new Map<string, ScorableForecastItem[]>();
    for (const { metric, item } of entries) {
      const g = grouped.get(metric) ?? [];
      g.push(item);
      grouped.set(metric, g);
    }
    const metricSummaries: Record<string, ForecastBatchScoreSummary> = {};
    for (const metric of [...grouped.keys()].sort()) {
      metricSummaries[metric] = scoreForecastBatch(grouped.get(metric)!);
    }
    byModelMetricSummary.set(modelId, metricSummaries);
  }

  const lastValueMetrics = byModelMetricSummary.get("last_value") ?? {};
  const histMeanMetrics = byModelMetricSummary.get("historical_mean") ?? {};

  const models: ModelScoreEntry[] = [...itemsByModel.keys()]
    .sort()
    .map((modelId) => {
      const rawEntries = itemsByModel.get(modelId)!;
      const summary = scoreForecastBatch(rawEntries.map((e) => e.item));
      const byMetric = byModelMetricSummary.get(modelId) ?? {};
      const skillVsLast: Record<string, number | null> = {};
      const skillVsHist: Record<string, number | null> = {};

      for (const metric of Object.keys(byMetric).sort()) {
        const modelMae = byMetric[metric].mean_mae;
        skillVsLast[metric] = skillScore(modelMae, lastValueMetrics[metric]?.mean_mae ?? null);
        skillVsHist[metric] = skillScore(modelMae, histMeanMetrics[metric]?.mean_mae ?? null);
      }

      return {
        model_id: modelId,
        summary,
        by_metric: byMetric,
        skill_vs_last_value: skillVsLast,
        skill_vs_historical_mean: skillVsHist,
      };
    });

  return {
    registry_head: mixed.head,
    calibration_status:
      overall.total_scored >= CALIBRATION_MIN_RESOLVED
        ? "eligible_for_calibration_check"
        : "insufficient_resolved_forecasts",
    calibration_min_resolved: CALIBRATION_MIN_RESOLVED,
    total_scored: overall.total_scored,
    excluded_counts: overall.excluded_counts,
    baselines: [...BASELINE_MODEL_IDS],
    models,
  };
}
