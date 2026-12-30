import { evidenceTime } from "./evidenceTime.ts";
import type { WeeklySnapshotV1 } from "./weeklySnapshot.ts";

export const DVL_MODELS_VERSION = "dvl-models-v1";
export const MIN_HISTORY_WEEKS = 4;
export const DEFAULT_WINDOW_SIZE = 8;
export const DEFAULT_CONFIDENCE_LEVEL = 0.8;
export const OVERDISPERSION_RATIO_THRESHOLD = 1.25;

export type DvlModelId =
  | "last_value"
  | "historical_mean"
  | "beta_binomial"
  | "count_model";

export type TargetMetric =
  | "eligible_event_count"
  | "category_share"
  | "category_pair_share";

export interface ModelForecastResult {
  model_id: DvlModelId;
  model_version: string;
  status: "ok" | "insufficient_data";
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  confidence_level: number | null;
  training_weeks: string[];
  snapshot_sha256s: string[];
  metadata: Record<string, unknown>;
}

export interface SnapshotFilterInput {
  snapshots: WeeklySnapshotV1[];
  cutoffAt: string;
  targetWeekStart?: string;
  matchVersions?: {
    panel_version?: string;
    classifier_version?: string;
    dedup_version?: string;
  };
}

/**
 * Selects only complete weekly snapshots whose cutoff_at <= cutoffAt
 * and (when targetWeekStart is provided) week_end < targetWeekStart,
 * deduplicated by iso_week and sorted ascending.
 */
export function filterTrainingSnapshots(input: SnapshotFilterInput): WeeklySnapshotV1[] {
  const cutoffMs = evidenceTime(input.cutoffAt);
  if (!Number.isFinite(cutoffMs)) {
    throw new Error(`Invalid cutoffAt timestamp: "${input.cutoffAt}"`);
  }
  const targetStartMs =
    input.targetWeekStart !== undefined ? evidenceTime(input.targetWeekStart) : null;
  if (targetStartMs !== null && !Number.isFinite(targetStartMs)) {
    throw new Error(`Invalid targetWeekStart timestamp: "${input.targetWeekStart}"`);
  }

  const byWeek = new Map<string, WeeklySnapshotV1>();
  for (const snap of input.snapshots) {
    if (snap.completeness !== "complete") continue;
    if (input.matchVersions?.panel_version && snap.panel_version !== input.matchVersions.panel_version) {
      continue;
    }
    if (
      input.matchVersions?.classifier_version &&
      snap.classifier_version !== input.matchVersions.classifier_version
    ) {
      continue;
    }
    if (input.matchVersions?.dedup_version && snap.dedup_version !== input.matchVersions.dedup_version) {
      continue;
    }
    const snapCutoffMs = evidenceTime(snap.cutoff_at);
    const frozenMs = evidenceTime(snap.frozen_at);
    if (!Number.isFinite(frozenMs) || frozenMs < snapCutoffMs || frozenMs > cutoffMs) continue;
    const snapEndMs = evidenceTime(snap.week_end);
    if (!Number.isFinite(snapCutoffMs) || !Number.isFinite(snapEndMs)) continue;
    if (snapCutoffMs > cutoffMs) continue;
    if (targetStartMs !== null && snapEndMs >= targetStartMs) continue;

    const existing = byWeek.get(snap.iso_week);
    if (!existing || evidenceTime(snap.frozen_at) >= evidenceTime(existing.frozen_at)) {
      byWeek.set(snap.iso_week, snap);
    }
  }

  const eligible = [...byWeek.values()].sort((a, b) => a.iso_week.localeCompare(b.iso_week));
  const referenceRules = eligible.at(-1)?.rules_version;
  if (typeof referenceRules !== "string" || !referenceRules.trim()) return [];
  return eligible.filter((snapshot) => snapshot.rules_version === referenceRules);
}

function insufficient(
  model_id: DvlModelId,
  used: WeeklySnapshotV1[],
  minRequired: number,
  extraMeta: Record<string, unknown> = {}
): ModelForecastResult {
  return {
    model_id,
    model_version: DVL_MODELS_VERSION,
    status: "insufficient_data",
    point_estimate: null,
    lower: null,
    upper: null,
    confidence_level: null,
    training_weeks: used.map((s) => s.iso_week),
    snapshot_sha256s: used.map((s) => s.snapshot_sha256),
    metadata: {
      reason: "below_minimum_history",
      available_complete_weeks: used.length,
      min_required_weeks: minRequired,
      ...extraMeta,
    },
  };
}

export function extractCategoryCount(
  snapshot: WeeklySnapshotV1,
  category?: string,
  categoryPair?: [string, string]
): number {
  if (categoryPair) {
    const [a, b] = categoryPair;
    const pairKey = `${a}+${b}`;
    const reverseKey = `${b}+${a}`;
    if (Number.isFinite(snapshot.by_category[pairKey])) {
      return snapshot.by_category[pairKey];
    }
    if (Number.isFinite(snapshot.by_category[reverseKey])) {
      return snapshot.by_category[reverseKey];
    }
    // Check optional cluster metadata if present
    let count = 0;
    for (const cluster of snapshot.clusters) {
      const cats = (cluster as unknown as { categories?: string[] }).categories;
      if (Array.isArray(cats) && cats.includes(a) && cats.includes(b)) {
        count += 1;
      }
    }
    return count;
  }
  if (!category) return 0;
  const val = snapshot.by_category[category];
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function extractMetricObservation(
  snapshot: WeeklySnapshotV1,
  targetMetric: TargetMetric,
  category?: string,
  categoryPair?: [string, string]
): { value: number | null; k?: number; n?: number } {
  if (targetMetric === "eligible_event_count") {
    return { value: snapshot.eligible_event_count };
  }
  const n = snapshot.eligible_event_count;
  if (!Number.isFinite(n) || n <= 0) {
    return { value: null, k: 0, n: 0 };
  }
  const k = Math.min(n, Math.max(0, extractCategoryCount(snapshot, category, categoryPair)));
  return { value: k / n, k, n };
}

function logGamma(z: number): number {
  // Lanczos approximation (g = 7, n = 9) accurate to ~15 digits for z > 0.
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  let x = p[0];
  const t = z - 1;
  for (let i = 1; i < p.length; i += 1) {
    x += p[i] / (t + i);
  }
  const g = 7;
  const w = t + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (t + 0.5) * Math.log(w) - w + Math.log(x);
}

function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

function discreteQuantileFromPmf(
  pmfFn: (k: number) => number,
  targetProb: number,
  maxK: number
): number {
  let cdf = 0;
  for (let k = 0; k <= maxK; k += 1) {
    cdf += pmfFn(k);
    if (cdf >= targetProb - 1e-12) return k;
  }
  return maxK;
}

/**
 * Naive persistence baseline: uses the most recent complete snapshot before cutoff.
 * Requires >= 1 complete snapshot.
 */
export function runLastValueModel(input: {
  snapshots: WeeklySnapshotV1[];
  cutoffAt: string;
  targetMetric: TargetMetric;
  targetWeekStart?: string;
  category?: string;
  categoryPair?: [string, string];
}): ModelForecastResult {
  const eligible = filterTrainingSnapshots(input);
  if (eligible.length < 1) {
    return insufficient("last_value", eligible, 1, { target_metric: input.targetMetric });
  }
  const latest = eligible[eligible.length - 1];
  const obs = extractMetricObservation(
    latest,
    input.targetMetric,
    input.category,
    input.categoryPair
  );
  if (obs.value === null) {
    return insufficient("last_value", [latest], 1, {
      target_metric: input.targetMetric,
      reason: "zero_denominator_in_latest_week",
    });
  }
  return {
    model_id: "last_value",
    model_version: DVL_MODELS_VERSION,
    status: "ok",
    point_estimate: obs.value,
    lower: null,
    upper: null,
    confidence_level: null,
    training_weeks: [latest.iso_week],
    snapshot_sha256s: [latest.snapshot_sha256],
    metadata: {
      target_metric: input.targetMetric,
      category: input.category ?? null,
      category_pair: input.categoryPair ?? null,
      source_iso_week: latest.iso_week,
    },
  };
}

/**
 * Trailing arithmetic mean baseline over the last K complete snapshots (default K = 8).
 * Requires >= 4 complete snapshots with valid metric values.
 */
export function runHistoricalMeanModel(input: {
  snapshots: WeeklySnapshotV1[];
  cutoffAt: string;
  targetMetric: TargetMetric;
  targetWeekStart?: string;
  category?: string;
  categoryPair?: [string, string];
  windowSize?: number;
}): ModelForecastResult {
  const windowSize = Math.max(MIN_HISTORY_WEEKS, Math.trunc(input.windowSize ?? DEFAULT_WINDOW_SIZE));
  const eligible = filterTrainingSnapshots(input).slice(-windowSize);
  const used: WeeklySnapshotV1[] = [];
  const values: number[] = [];

  for (const snap of eligible) {
    const obs = extractMetricObservation(
      snap,
      input.targetMetric,
      input.category,
      input.categoryPair
    );
    if (obs.value !== null && Number.isFinite(obs.value)) {
      used.push(snap);
      values.push(obs.value);
    }
  }

  if (values.length < MIN_HISTORY_WEEKS) {
    return insufficient("historical_mean", used, MIN_HISTORY_WEEKS, {
      target_metric: input.targetMetric,
      window_size: windowSize,
    });
  }

  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  return {
    model_id: "historical_mean",
    model_version: DVL_MODELS_VERSION,
    status: "ok",
    point_estimate: mean,
    lower: null,
    upper: null,
    confidence_level: null,
    training_weeks: used.map((s) => s.iso_week),
    snapshot_sha256s: used.map((s) => s.snapshot_sha256),
    metadata: {
      target_metric: input.targetMetric,
      category: input.category ?? null,
      category_pair: input.categoryPair ?? null,
      window_size: windowSize,
      sample_count: values.length,
    },
  };
}

/**
 * Conjugate Beta-Binomial model for weekly category or category-pair shares.
 * Uses uniform Beta(1, 1) prior and discrete Beta-Binomial predictive quantiles
 * at expected weekly volume n_pred = max(1, round(mean(n))).
 */
export function runBetaBinomialModel(input: {
  snapshots: WeeklySnapshotV1[];
  cutoffAt: string;
  targetWeekStart?: string;
  category?: string;
  categoryPair?: [string, string];
  windowSize?: number;
  confidenceLevel?: number;
}): ModelForecastResult {
  const windowSize = Math.max(MIN_HISTORY_WEEKS, Math.trunc(input.windowSize ?? DEFAULT_WINDOW_SIZE));
  const confidenceLevel = input.confidenceLevel ?? DEFAULT_CONFIDENCE_LEVEL;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) {
    throw new Error(`Invalid confidenceLevel: ${confidenceLevel}`);
  }

  const eligible = filterTrainingSnapshots(input).slice(-windowSize);
  const used: WeeklySnapshotV1[] = [];
  let sumK = 0;
  let sumN = 0;

  for (const snap of eligible) {
    const n = snap.eligible_event_count;
    if (!Number.isFinite(n) || n <= 0) continue;
    const k = Math.min(n, Math.max(0, extractCategoryCount(snap, input.category, input.categoryPair)));
    used.push(snap);
    sumK += k;
    sumN += n;
  }

  if (used.length < MIN_HISTORY_WEEKS || sumN === 0) {
    return insufficient("beta_binomial", used, MIN_HISTORY_WEEKS, {
      category: input.category ?? null,
      category_pair: input.categoryPair ?? null,
      window_size: windowSize,
    });
  }

  const priorAlpha = 1;
  const priorBeta = 1;
  const postAlpha = priorAlpha + sumK;
  const postBeta = priorBeta + (sumN - sumK);
  const pointEstimate = postAlpha / (postAlpha + postBeta);

  const nPred = Math.max(1, Math.round(sumN / used.length));
  const denomLogBeta = logBeta(postAlpha, postBeta);
  const bbPmf = (k: number) =>
    Math.exp(logChoose(nPred, k) + logBeta(k + postAlpha, nPred - k + postBeta) - denomLogBeta);

  const alphaTail = (1 - confidenceLevel) / 2;
  const rawLower = discreteQuantileFromPmf(bbPmf, alphaTail, nPred) / nPred;
  const rawUpper = discreteQuantileFromPmf(bbPmf, 1 - alphaTail, nPred) / nPred;
  const lower = Math.max(0, Math.min(rawLower, pointEstimate));
  const upper = Math.min(1, Math.max(rawUpper, pointEstimate));

  return {
    model_id: "beta_binomial",
    model_version: DVL_MODELS_VERSION,
    status: "ok",
    point_estimate: pointEstimate,
    lower,
    upper,
    confidence_level: confidenceLevel,
    training_weeks: used.map((s) => s.iso_week),
    snapshot_sha256s: used.map((s) => s.snapshot_sha256),
    metadata: {
      prior_alpha: priorAlpha,
      prior_beta: priorBeta,
      posterior_alpha: postAlpha,
      posterior_beta: postBeta,
      total_k: sumK,
      total_n: sumN,
      predictive_n: nPred,
      category: input.category ?? null,
      category_pair: input.categoryPair ?? null,
      window_size: windowSize,
    },
  };
}

/**
 * Weekly eligible event count model with automatic overdispersion switching:
 * - If sample variance s^2 <= 1.25 * mean mu (or mu == 0): Poisson(mu)
 * - Otherwise: Negative Binomial(r = mu^2 / (s^2 - mu), p = r / (r + mu))
 */
export function runCountModel(input: {
  snapshots: WeeklySnapshotV1[];
  cutoffAt: string;
  targetWeekStart?: string;
  windowSize?: number;
  confidenceLevel?: number;
}): ModelForecastResult {
  const windowSize = Math.max(MIN_HISTORY_WEEKS, Math.trunc(input.windowSize ?? DEFAULT_WINDOW_SIZE));
  const confidenceLevel = input.confidenceLevel ?? DEFAULT_CONFIDENCE_LEVEL;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) {
    throw new Error(`Invalid confidenceLevel: ${confidenceLevel}`);
  }

  const used = filterTrainingSnapshots(input).slice(-windowSize);
  if (used.length < MIN_HISTORY_WEEKS) {
    return insufficient("count_model", used, MIN_HISTORY_WEEKS, { window_size: windowSize });
  }

  const counts = used.map((s) => Math.max(0, s.eligible_event_count));
  const k = counts.length;
  const mu = counts.reduce((acc, c) => acc + c, 0) / k;
  const s2 = counts.reduce((acc, c) => acc + (c - mu) ** 2, 0) / (k - 1);
  const alphaTail = (1 - confidenceLevel) / 2;

  if (mu === 0) {
    return {
      model_id: "count_model",
      model_version: DVL_MODELS_VERSION,
      status: "ok",
      point_estimate: 0,
      lower: 0,
      upper: 0,
      confidence_level: confidenceLevel,
      training_weeks: used.map((s) => s.iso_week),
      snapshot_sha256s: used.map((s) => s.snapshot_sha256),
      metadata: {
        distribution_selected: "poisson",
        sample_mean: 0,
        sample_variance: 0,
        overdispersion_ratio: null,
        window_size: windowSize,
      },
    };
  }

  const dispersionRatio = s2 / mu;
  const useNegBin = s2 > OVERDISPERSION_RATIO_THRESHOLD * mu;
  let rawLower: number;
  let rawUpper: number;
  let distributionSelected: "poisson" | "negative_binomial";
  let extraParams: Record<string, number>;

  if (!useNegBin) {
    distributionSelected = "poisson";
    const maxK = Math.max(50, Math.ceil(mu + 12 * Math.sqrt(mu + 1)));
    const poissonPmf = (x: number) => Math.exp(x * Math.log(mu) - mu - logGamma(x + 1));
    rawLower = discreteQuantileFromPmf(poissonPmf, alphaTail, maxK);
    rawUpper = discreteQuantileFromPmf(poissonPmf, 1 - alphaTail, maxK);
    extraParams = { lambda: mu };
  } else {
    distributionSelected = "negative_binomial";
    const r = (mu * mu) / (s2 - mu);
    const p = r / (r + mu);
    const maxK = Math.max(80, Math.ceil(mu + 15 * Math.sqrt(s2 + 1)));
    const logP = Math.log(p);
    const logOneMinusP = Math.log(1 - p);
    const nbPmf = (x: number) =>
      Math.exp(logGamma(x + r) - logGamma(r) - logGamma(x + 1) + r * logP + x * logOneMinusP);
    rawLower = discreteQuantileFromPmf(nbPmf, alphaTail, maxK);
    rawUpper = discreteQuantileFromPmf(nbPmf, 1 - alphaTail, maxK);
    extraParams = { r, p };
  }

  const lower = Math.max(0, Math.min(rawLower, mu));
  const upper = Math.max(rawUpper, mu);

  return {
    model_id: "count_model",
    model_version: DVL_MODELS_VERSION,
    status: "ok",
    point_estimate: mu,
    lower,
    upper,
    confidence_level: confidenceLevel,
    training_weeks: used.map((s) => s.iso_week),
    snapshot_sha256s: used.map((s) => s.snapshot_sha256),
    metadata: {
      distribution_selected: distributionSelected,
      sample_mean: mu,
      sample_variance: s2,
      overdispersion_ratio: dispersionRatio,
      overdispersion_threshold: OVERDISPERSION_RATIO_THRESHOLD,
      window_size: windowSize,
      ...extraParams,
    },
  };
}
