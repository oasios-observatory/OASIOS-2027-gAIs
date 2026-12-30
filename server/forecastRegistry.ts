import {closeSync, fsyncSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync} from "node:fs";
import {basename, dirname, join} from "node:path";
import type {ForesightScorecard} from "../src/types.ts";
import {backtest} from "../src/utils/backtest.ts";
import {canonicalJson} from "../src/utils/packageEncoding.ts";
import {fingerprint} from "./researchIntegrity.ts";

type ActionV1 = "register" | "amend" | "resolve";
export type ActionV2 = "register" | "supersede" | "resolve";
export type MetricTypeV2 = "probability" | "count" | "share" | "interval";
export type ResolutionStatusV2 =
  | "resolved_yes"
  | "resolved_no"
  | "ambiguous"
  | "insufficient_data";

type Identity = {id: string; question: string; domain: string; target_date: string; resolution_criteria: string};
type EvidenceV1 = {cutoff_at: string; snapshot_sha256: string; source_coverage: string};
export type EvidenceV2 = {
  cutoff_at: string;
  snapshot_sha256: string;
  iso_week: string;
  panel_version: string;
  rules_version: string;
  source_coverage: string;
};
type ModelMeta = {name: string; version: string; configuration_sha256: string; ontology_version: string};

type RevisionV1 = {
  forecast_prob: number;
  evidence: EvidenceV1;
  model: ModelMeta;
};
export type RevisionV2 = {
  metric_type: MetricTypeV2;
  point_estimate: number | null;
  lower: number | null;
  upper: number | null;
  confidence_level: number | null;
  evidence: EvidenceV2;
  model: ModelMeta;
};
type ResolutionV1 = {
  status: "resolved_yes" | "resolved_no" | "ambiguous";
  evidence_ref: string;
  resolution_note: string;
  reviewer?: string;
};
export type ResolutionV2 = {
  status: ResolutionStatusV2;
  observed_value: number | null;
  evidence_ref: string;
  resolution_note: string;
  reviewer?: string;
};

interface EntryV1 {
  schema_version: "oasios-forecast-registry-v1";
  action: ActionV1;
  recorded_at: string;
  previous_sha256: string | null;
  payload: {id: string} & Record<string, unknown>;
  sha256: string;
}

export interface EntryV2 {
  schema_version: "oasios-forecast-registry-v2";
  action: ActionV2;
  recorded_at: string;
  previous_sha256: string | null;
  payload: {id: string} & Record<string, unknown>;
  sha256: string;
}

type AnyEntry = EntryV1 | EntryV2;

interface ForecastRecord {
  schema_version: "oasios-forecast-registry-v1" | "oasios-forecast-registry-v2";
  identity: Identity;
  supersedes_id?: string;
  supersede_reason?: string;
  revisionsV1: {at: string; value: RevisionV1}[];
  latestV2: {at: string; value: RevisionV2};
  resolution?: {at: string; value: ResolutionV2};
}

export interface ProjectedForecast {
  schema_version: "oasios-forecast-registry-v1" | "oasios-forecast-registry-v2";
  identity: Identity;
  supersedes_id: string | null;
  supersede_reason: string | null;
  registered_at: string;
  latest_at: string;
  latest: RevisionV2;
  resolution: {at: string; value: ResolutionV2} | null;
}

function object(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).length !== keys.length
      || keys.some(key => !Object.hasOwn(value, key))) {
    throw Error("Expected exactly these fields: " + keys.join(", "));
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw Error("Missing or invalid " + field);
  return value;
}

function day(value: unknown, field: string) {
  const text = string(value, field);
  if (!/^\d{4}-\d\d-\d\d$/.test(text) || !Number.isFinite(Date.parse(text))
      || new Date(text).toISOString().slice(0, 10) !== text) throw Error("Invalid UTC date: " + field);
  return text;
}

function instant(value: unknown, field: string) {
  const text = string(value, field);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(text)
      || !Number.isFinite(Date.parse(text)) || new Date(text).toISOString() !== text) {
    throw Error("Invalid UTC timestamp: " + field);
  }
  return text;
}

function isoWeekStr(value: unknown, field: string) {
  const text = string(value, field);
  if (!/^\d{4}-W\d{2}$/.test(text)) throw Error("Invalid ISO week: " + field);
  return text;
}

function hash(value: unknown, field: string) {
  const text = string(value, field);
  if (!/^[a-f0-9]{64}$/.test(text)) throw Error("Invalid SHA-256: " + field);
  return text;
}

function finiteNumberOrNull(value: unknown, field: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw Error(`Invalid numeric value for ${field} (expected finite number or null)`);
  }
  return value;
}

function validateModel(raw: unknown): ModelMeta {
  const model = object(raw, ["name", "version", "configuration_sha256", "ontology_version"]);
  return {
    name: string(model.name, "model.name"),
    version: string(model.version, "model.version"),
    configuration_sha256: hash(model.configuration_sha256, "model.configuration_sha256"),
    ontology_version: string(model.ontology_version, "model.ontology_version"),
  };
}

function projectV1Revision(rev: RevisionV1): RevisionV2 {
  return {
    metric_type: "probability",
    point_estimate: rev.forecast_prob,
    lower: null,
    upper: null,
    confidence_level: null,
    evidence: {
      cutoff_at: rev.evidence.cutoff_at,
      snapshot_sha256: rev.evidence.snapshot_sha256,
      iso_week: "legacy-v1",
      panel_version: "legacy-v1",
      rules_version: "legacy-v1",
      source_coverage: rev.evidence.source_coverage,
    },
    model: rev.model,
  };
}

function revisionV1(value: Record<string, unknown>, at: string): RevisionV1 {
  const {forecast_prob} = value;
  if (typeof forecast_prob !== "number" || !Number.isFinite(forecast_prob)
      || forecast_prob < 0 || forecast_prob > 1) throw Error("Invalid forecast_prob");
  const evidence = object(value.evidence, ["cutoff_at", "snapshot_sha256", "source_coverage"]);
  const cutoff = instant(evidence.cutoff_at, "evidence.cutoff_at");
  if (cutoff > at) throw Error("Evidence cutoff is after the forecast recording time");
  return {
    forecast_prob,
    evidence: {
      cutoff_at: cutoff,
      snapshot_sha256: hash(evidence.snapshot_sha256, "evidence.snapshot_sha256"),
      source_coverage: string(evidence.source_coverage, "evidence.source_coverage"),
    },
    model: validateModel(value.model),
  };
}

function revisionV2(value: Record<string, unknown>, at: string): RevisionV2 {
  const metricType = value.metric_type;
  if (
    metricType !== "probability" &&
    metricType !== "count" &&
    metricType !== "share" &&
    metricType !== "interval"
  ) {
    throw Error("Invalid metric_type");
  }
  const pointEstimate = finiteNumberOrNull(value.point_estimate, "point_estimate");
  const lower = finiteNumberOrNull(value.lower, "lower");
  const upper = finiteNumberOrNull(value.upper, "upper");
  const confidenceLevel = finiteNumberOrNull(value.confidence_level, "confidence_level");

  if (metricType === "probability" || metricType === "share") {
    if (pointEstimate === null) throw Error(`${metricType} requires non-null point_estimate`);
    if (pointEstimate < 0 || pointEstimate > 1) throw Error(`${metricType} point_estimate must be in [0, 1]`);
  }
  if (metricType === "count") {
    if (pointEstimate === null) throw Error("count requires non-null point_estimate");
    if (pointEstimate < 0) throw Error("count point_estimate must be >= 0");
  }
  if (metricType === "interval") {
    if (lower === null || upper === null) throw Error("interval requires non-null lower and upper");
    if (confidenceLevel === null) throw Error("interval requires non-null confidence_level");
  }
  if (lower !== null || upper !== null) {
    if (lower === null || upper === null) throw Error("lower and upper must both be provided or both be null");
    if (lower > upper) throw Error("lower must be <= upper");
    if (confidenceLevel === null || confidenceLevel <= 0 || confidenceLevel >= 1) {
      throw Error("confidence_level must be in (0, 1) whenever bounds are present");
    }
    if (pointEstimate !== null && (pointEstimate < lower || pointEstimate > upper)) {
      throw Error("point_estimate must lie within [lower, upper]");
    }
  } else if (confidenceLevel !== null) {
    throw Error("confidence_level must be null when bounds are absent");
  }

  const evidence = object(value.evidence, [
    "cutoff_at",
    "snapshot_sha256",
    "iso_week",
    "panel_version",
    "rules_version",
    "source_coverage",
  ]);
  const cutoff = instant(evidence.cutoff_at, "evidence.cutoff_at");
  if (cutoff > at) throw Error("Evidence cutoff is after the forecast recording time");

  return {
    metric_type: metricType,
    point_estimate: pointEstimate,
    lower,
    upper,
    confidence_level: confidenceLevel,
    evidence: {
      cutoff_at: cutoff,
      snapshot_sha256: hash(evidence.snapshot_sha256, "evidence.snapshot_sha256"),
      iso_week: isoWeekStr(evidence.iso_week, "evidence.iso_week"),
      panel_version: string(evidence.panel_version, "evidence.panel_version"),
      rules_version: string(evidence.rules_version, "evidence.rules_version"),
      source_coverage: string(evidence.source_coverage, "evidence.source_coverage"),
    },
    model: validateModel(value.model),
  };
}

function applyV1(forecasts: Map<string, ForecastRecord>, action: ActionV1, at: string, input: unknown): EntryV1["payload"] {
  const revisionKeys = ["forecast_prob", "evidence", "model"];
  const identityKeys = ["question", "domain", "target_date", "resolution_criteria"];
  const keys = action === "register" ? [...identityKeys, ...revisionKeys]
    : action === "amend" ? revisionKeys : ["status", "evidence_ref", "resolution_note"];
  if (action === "resolve" && input && typeof input === "object" && Object.hasOwn(input, "reviewer")) {
    keys.push("reviewer");
  }
  const value = object(input, ["id", ...keys]);
  const id = string(value.id, "id");
  const forecast = forecasts.get(id);
  const date = at.slice(0, 10);
  if (action === "register") {
    if (forecast) throw Error("Forecast ID already registered");
    const identity = {
      id,
      question: string(value.question, "question"),
      domain: string(value.domain, "domain"),
      target_date: day(value.target_date, "target_date"),
      resolution_criteria: string(value.resolution_criteria, "resolution_criteria"),
    };
    if (identity.target_date <= date) throw Error("Target date must follow the UTC registration date");
    const initial = revisionV1(value, at);
    forecasts.set(id, {
      schema_version: "oasios-forecast-registry-v1",
      identity,
      revisionsV1: [{at, value: initial}],
      latestV2: {at, value: projectV1Revision(initial)},
    });
    return {...identity, ...initial};
  }

  if (!forecast) throw Error("Forecast ID is not registered");
  if (forecast.schema_version !== "oasios-forecast-registry-v1") {
    throw Error("Cannot apply v1 action to a v2 forecast");
  }
  if (forecast.resolution) throw Error("Forecast already finalized");
  if (action === "amend") {
    if (date >= forecast.identity.target_date) throw Error("Amendments must precede the UTC target date");
    const amended = revisionV1(value, at);
    forecast.revisionsV1.push({at, value: amended});
    forecast.latestV2 = {at, value: projectV1Revision(amended)};
    return {id, ...amended};
  }

  if (date < forecast.identity.target_date) throw Error("Resolution must occur on or after the UTC target date");
  const {status} = value;
  if (status !== "resolved_yes" && status !== "resolved_no" && status !== "ambiguous") {
    throw Error("Invalid resolution status");
  }
  const evidence_ref = string(value.evidence_ref, "evidence_ref").trim();
  if (!/^(https?:\/\/[^\s/]+\S*|10\.\d{4,9}\/\S+)$/i.test(evidence_ref)) {
    throw Error("Resolution requires an evidence URL or DOI");
  }
  const resolved: ResolutionV1 = {
    status, evidence_ref, resolution_note: string(value.resolution_note, "resolution_note"),
    ...(Object.hasOwn(value, "reviewer") ? {reviewer: string(value.reviewer, "reviewer")} : {}),
  };
  forecast.resolution = {at, value: {...resolved, observed_value: null}};
  return {id, ...resolved};
}

function applyV2(forecasts: Map<string, ForecastRecord>, action: ActionV2, at: string, input: unknown): EntryV2["payload"] {
  const revisionKeys = ["metric_type", "point_estimate", "lower", "upper", "confidence_level", "evidence", "model"];
  const identityKeys = ["question", "domain", "target_date", "resolution_criteria"];
  const keys =
    action === "register"
      ? [...identityKeys, ...revisionKeys]
      : action === "supersede"
        ? ["supersedes_id", "supersede_reason", ...identityKeys, ...revisionKeys]
        : ["status", "observed_value", "evidence_ref", "resolution_note"];
  if (action === "resolve" && input && typeof input === "object" && Object.hasOwn(input, "reviewer")) {
    keys.push("reviewer");
  }
  const value = object(input, ["id", ...keys]);
  const id = string(value.id, "id");
  const existing = forecasts.get(id);
  const date = at.slice(0, 10);

  if (action === "register" || action === "supersede") {
    if (existing) throw Error("Forecast ID already registered");
    let supersedes_id: string | undefined;
    let supersede_reason: string | undefined;
    if (action === "supersede") {
      supersedes_id = string(value.supersedes_id, "supersedes_id");
      supersede_reason = string(value.supersede_reason, "supersede_reason");
      const prior = forecasts.get(supersedes_id);
      if (!prior) throw Error("supersedes_id does not reference a registered forecast");
      if (prior.resolution) throw Error("Cannot supersede a finalized forecast");
    }
    const identity = {
      id,
      question: string(value.question, "question"),
      domain: string(value.domain, "domain"),
      target_date: day(value.target_date, "target_date"),
      resolution_criteria: string(value.resolution_criteria, "resolution_criteria"),
    };
    if (identity.target_date <= date) throw Error("Target date must follow the UTC registration date");
    const rev = revisionV2(value, at);
    forecasts.set(id, {
      schema_version: "oasios-forecast-registry-v2",
      identity,
      ...(supersedes_id ? {supersedes_id, supersede_reason} : {}),
      revisionsV1: [],
      latestV2: {at, value: rev},
    });
    return {
      ...identity,
      ...(supersedes_id ? {supersedes_id, supersede_reason} : {}),
      ...rev,
    };
  }

  // resolve
  if (!existing) throw Error("Forecast ID is not registered");
  if (existing.resolution) throw Error("Forecast already finalized");
  if (date < existing.identity.target_date) throw Error("Resolution must occur on or after the UTC target date");
  const {status} = value;
  if (
    status !== "resolved_yes" &&
    status !== "resolved_no" &&
    status !== "ambiguous" &&
    status !== "insufficient_data"
  ) {
    throw Error("Invalid v2 resolution status");
  }
  const observedValue = finiteNumberOrNull(value.observed_value, "observed_value");
  if (status === "insufficient_data" && observedValue !== null) {
    throw Error("insufficient_data resolution must have observed_value: null");
  }
  const evidence_ref = string(value.evidence_ref, "evidence_ref").trim();
  if (!/^(https?:\/\/[^\s/]+\S*|10\.\d{4,9}\/\S+|[a-f0-9]{64})$/i.test(evidence_ref)) {
    throw Error("Resolution requires an evidence URL, DOI, or 64-hex snapshot_sha256");
  }
  const resolved: ResolutionV2 = {
    status,
    observed_value: observedValue,
    evidence_ref,
    resolution_note: string(value.resolution_note, "resolution_note"),
    ...(Object.hasOwn(value, "reviewer") ? {reviewer: string(value.reviewer, "reviewer")} : {}),
  };
  existing.resolution = {at, value: resolved};
  return {id, ...resolved};
}

function replay(text: string) {
  const forecasts = new Map<string, ForecastRecord>();
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  let v1Entries = 0;
  let v2Entries = 0;
  if (text && !text.endsWith("\n")) throw Error("Registry ends with an incomplete entry");
  for (const line of text.split("\n").slice(0, -1)) {
    entries++;
    try {
      const {sha256, ...body} = object(JSON.parse(line), [
        "schema_version", "action", "recorded_at", "previous_sha256", "payload", "sha256",
      ]);
      const at = instant(body.recorded_at, "recorded_at");
      if (latest && at < latest) throw Error("Registry timestamp moved backwards");
      const digest = hash(sha256, "sha256");
      if (body.previous_sha256 !== head || fingerprint(body) !== digest) {
        throw Error("Registry hash chain mismatch");
      }

      if (body.schema_version === "oasios-forecast-registry-v1") {
        const {action} = body;
        if (action !== "register" && action !== "amend" && action !== "resolve") {
          throw Error("Unknown v1 registry action");
        }
        const payload = applyV1(forecasts, action, at, body.payload);
        if (canonicalJson(payload) !== canonicalJson(body.payload)) throw Error("Noncanonical payload");
        v1Entries++;
      } else if (body.schema_version === "oasios-forecast-registry-v2") {
        const {action} = body;
        if (action !== "register" && action !== "supersede" && action !== "resolve") {
          throw Error("Invalid v2 registry action (amend is disallowed in v2)");
        }
        const payload = applyV2(forecasts, action, at, body.payload);
        if (canonicalJson(payload) !== canonicalJson(body.payload)) throw Error("Noncanonical payload");
        v2Entries++;
      } else {
        throw Error("Unknown registry schema version");
      }

      head = digest;
      latest = at;
    } catch (error) {
      throw Error(`Registry entry ${entries}: ${(error as Error).message}`, {cause: error});
    }
  }
  return {forecasts, head, latest, entries, v1Entries, v2Entries};
}

export function verifyForecastRegistry(path: string, expectedHead?: string) {
  const {head, entries, forecasts} = replay(readFileSync(path, "utf8"));
  if (expectedHead !== undefined && head !== hash(expectedHead, "expected head")) {
    throw Error("Registry head differs from expected checkpoint");
  }
  return {head, entries, forecasts: forecasts.size};
}

function withRegistryLock<T>(path: string, fn: (ctx: {target: string; exists: boolean; text: string}) => T): T {
  // Resolve directory aliases and reject file symlinks so concurrent writers use the same lock.
  const target = join(realpathSync(dirname(path)), basename(path));
  const lock = target + ".lock";
  const lockFd = openSync(lock, "wx", 0o600);
  try {
    let text = "";
    let exists = true;
    try {
      if (realpathSync(target) !== target) throw Error("Use the registry's real file path");
      const file = statSync(target);
      if (!file.isFile() || file.nlink !== 1) throw Error("Registry must be a regular file without hard links");
      text = readFileSync(target, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      exists = false;
    }
    return fn({target, exists, text});
  } finally {
    closeSync(lockFd);
    unlinkSync(lock);
  }
}

function appendEntryLines(target: string, exists: boolean, entries: AnyEntry[]) {
  const fd = openSync(target, exists ? "a" : "ax", 0o600);
  try {
    writeFileSync(fd, entries.map((entry) => canonicalJson(entry) + "\n").join(""));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function appendForecastEvent(path: string, action: ActionV1, input: unknown, now = new Date()): EntryV1 {
  if (action !== "register" && action !== "amend" && action !== "resolve") throw Error("Unknown registry action");
  return withRegistryLock(path, ({target, exists, text}) => {
    const registry = replay(text);
    const recorded_at = instant(now.toISOString(), "recorded_at");
    if (registry.latest && recorded_at < registry.latest) throw Error("Registry timestamp moved backwards");
    const body = {
      schema_version: "oasios-forecast-registry-v1" as const,
      action,
      recorded_at,
      previous_sha256: registry.head,
      payload: applyV1(registry.forecasts, action, recorded_at, input),
    };
    const entry: EntryV1 = {...body, sha256: fingerprint(body)};
    appendEntryLines(target, exists, [entry]);
    return entry;
  });
}

export function appendForecastEventV2(path: string, action: ActionV2, input: unknown, now = new Date()): EntryV2 {
  return appendForecastEventsV2(path, action, [input], () => now)[0];
}

export function appendForecastEventsV2(
  path: string,
  action: ActionV2,
  inputs: unknown[],
  writeClock: () => Date,
): EntryV2[] {
  if (action !== "register" && action !== "supersede" && action !== "resolve") {
    throw Error("Invalid v2 registry action (amend is disallowed in v2)");
  }
  if (inputs.length === 0) return [];
  return withRegistryLock(path, ({target, exists, text}) => {
    const registry = replay(text);
    const recorded_at = instant(writeClock().toISOString(), "recorded_at");
    if (registry.latest && recorded_at < registry.latest) throw Error("Registry timestamp moved backwards");
    let previous_sha256 = registry.head;
    const entries = inputs.map((input): EntryV2 => {
      const body = {
        schema_version: "oasios-forecast-registry-v2" as const,
        action,
        recorded_at,
        previous_sha256,
        payload: applyV2(registry.forecasts, action, recorded_at, input),
      };
      const entry = {...body, sha256: fingerprint(body)};
      previous_sha256 = entry.sha256;
      return entry;
    });
    appendEntryLines(target, exists, entries);
    return entries;
  });
}

export function readMixedForecastRegistry(path: string): {
  head: string | null;
  entries: number;
  v1Entries: number;
  v2Entries: number;
  forecasts: ProjectedForecast[];
} {
  const {forecasts, head, entries, v1Entries, v2Entries} = replay(readFileSync(path, "utf8"));
  const projected: ProjectedForecast[] = [...forecasts.values()].map((rec) => ({
    schema_version: rec.schema_version,
    identity: rec.identity,
    supersedes_id: rec.supersedes_id ?? null,
    supersede_reason: rec.supersede_reason ?? null,
    registered_at: rec.revisionsV1[0]?.at ?? rec.latestV2.at,
    latest_at: rec.latestV2.at,
    latest: rec.latestV2.value,
    resolution: rec.resolution ?? null,
  }));
  return {head, entries, v1Entries, v2Entries, forecasts: projected};
}

export function readForecastEvaluationInput(path: string, cutoff: string, asOf: string) {
  // Use the same calendar checks as the evaluator.
  backtest([], cutoff, asOf);
  const {forecasts, head} = replay(readFileSync(path, "utf8"));
  const cards: ForesightScorecard[] = [];
  for (const rec of forecasts.values()) {
    if (rec.schema_version !== "oasios-forecast-registry-v1") continue;
    const {identity, revisionsV1, resolution} = rec;
    if (identity.target_date <= cutoff || identity.target_date > asOf) continue;
    const rev = revisionsV1.filter(({at}) => at.slice(0, 10) <= cutoff).at(-1);
    if (!rev) continue;
    const outcome = resolution && resolution.at.slice(0, 10) <= asOf ? resolution : undefined;
    const status = outcome?.value.status === "insufficient_data" ? "ambiguous" : outcome?.value.status ?? "open";
    cards.push({
      ...identity,
      status,
      evidence_ref: outcome?.value.evidence_ref ?? null,
      resolution_note: outcome?.value.resolution_note ?? null,
      issued_date: rev.at.slice(0, 10),
      entered_at: rev.at,
      created_at: revisionsV1[0].at,
      updated_at: outcome?.at ?? rev.at,
      forecast_prob: rev.value.forecast_prob,
      pre_registered: true,
      is_backfill: false,
      forecast_origin: "prospective",
      brier_score: null,
    });
  }
  return {cards, head};
}

export function exportForecastScorecards(path: string, cutoff: string, asOf: string) {
  return readForecastEvaluationInput(path, cutoff, asOf).cards;
}

export interface DueForecastItem {
  id: string;
  question: string;
  domain: string;
  target_date: string;
  latest_prob: number | null;
  metric_type: MetricTypeV2;
  schema_version: "oasios-forecast-registry-v1" | "oasios-forecast-registry-v2";
  latest_recorded_at: string;
  status: "overdue" | "due_today" | "upcoming";
  days_from_as_of: number;
}

export interface DueForecastReport {
  registry_head: string | null;
  as_of: string;
  upcoming_window_days: number;
  total_open: number;
  total_resolved: number;
  overdue: DueForecastItem[];
  due_today: DueForecastItem[];
  upcoming: DueForecastItem[];
}

export function listDueForecasts(
  path: string,
  asOf: string,
  upcomingWindowDays = 30
): DueForecastReport {
  const asOfDay = day(asOf, "as_of");
  const windowDays = Math.max(0, Math.trunc(upcomingWindowDays));
  const { forecasts, head } = replay(readFileSync(path, "utf8"));
  const asOfMs = Date.parse(`${asOfDay}T00:00:00.000Z`);

  const overdue: DueForecastItem[] = [];
  const due_today: DueForecastItem[] = [];
  const upcoming: DueForecastItem[] = [];
  let totalOpen = 0;
  let totalResolved = 0;

  for (const rec of forecasts.values()) {
    if (rec.resolution) {
      totalResolved += 1;
      continue;
    }
    totalOpen += 1;
    const targetMs = Date.parse(`${rec.identity.target_date}T00:00:00.000Z`);
    const daysDiff = Math.round((targetMs - asOfMs) / (1000 * 60 * 60 * 24));
    const baseItem = {
      id: rec.identity.id,
      question: rec.identity.question,
      domain: rec.identity.domain,
      target_date: rec.identity.target_date,
      latest_prob:
        rec.latestV2.value.metric_type === "probability"
          ? rec.latestV2.value.point_estimate
          : null,
      metric_type: rec.latestV2.value.metric_type,
      schema_version: rec.schema_version,
      latest_recorded_at: rec.latestV2.at,
      days_from_as_of: daysDiff,
    };
    if (daysDiff < 0) {
      overdue.push({ ...baseItem, status: "overdue" });
    } else if (daysDiff === 0) {
      due_today.push({ ...baseItem, status: "due_today" });
    } else if (daysDiff <= windowDays) {
      upcoming.push({ ...baseItem, status: "upcoming" });
    }
  }

  return {
    registry_head: head,
    as_of: asOfDay,
    upcoming_window_days: windowDays,
    total_open: totalOpen,
    total_resolved: totalResolved,
    overdue: overdue.sort((a, b) => a.target_date.localeCompare(b.target_date)),
    due_today: due_today.sort((a, b) => a.id.localeCompare(b.id)),
    upcoming: upcoming.sort((a, b) => a.target_date.localeCompare(b.target_date)),
  };
}


