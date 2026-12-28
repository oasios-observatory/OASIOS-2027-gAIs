import {closeSync, fsyncSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync} from "node:fs";
import {basename, dirname, join} from "node:path";
import type {ForesightScorecard} from "../src/types.ts";
import {backtest} from "../src/utils/backtest.ts";
import {canonicalJson} from "../src/utils/packageEncoding.ts";
import {fingerprint} from "./researchIntegrity.ts";

type Action = "register" | "amend" | "resolve";
type Identity = {id: string; question: string; domain: string; target_date: string; resolution_criteria: string};
type Revision = {
  forecast_prob: number;
  evidence: {cutoff_at: string; snapshot_sha256: string; source_coverage: string};
  model: {name: string; version: string; configuration_sha256: string; ontology_version: string};
};
type Resolution = {
  status: "resolved_yes" | "resolved_no" | "ambiguous";
  evidence_ref: string;
  resolution_note: string;
  reviewer?: string;
};

interface Entry {
  schema_version: "oasios-forecast-registry-v1";
  action: Action;
  recorded_at: string;
  previous_sha256: string | null;
  payload: {id: string} & Record<string, unknown>;
  sha256: string;
}

interface Forecast {
  identity: Identity;
  revisions: {at: string; value: Revision}[];
  resolution?: {at: string; value: Resolution};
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

function hash(value: unknown, field: string) {
  const text = string(value, field);
  if (!/^[a-f0-9]{64}$/.test(text)) throw Error("Invalid SHA-256: " + field);
  return text;
}

function revision(value: Record<string, unknown>, at: string): Revision {
  const {forecast_prob} = value;
  if (typeof forecast_prob !== "number" || !Number.isFinite(forecast_prob)
      || forecast_prob < 0 || forecast_prob > 1) throw Error("Invalid forecast_prob");
  const evidence = object(value.evidence, ["cutoff_at", "snapshot_sha256", "source_coverage"]);
  const cutoff = instant(evidence.cutoff_at, "evidence.cutoff_at");
  if (cutoff > at) throw Error("Evidence cutoff is after the forecast recording time");
  const model = object(value.model, ["name", "version", "configuration_sha256", "ontology_version"]);
  return {
    forecast_prob,
    evidence: {
      cutoff_at: cutoff,
      snapshot_sha256: hash(evidence.snapshot_sha256, "evidence.snapshot_sha256"),
      source_coverage: string(evidence.source_coverage, "evidence.source_coverage"),
    },
    model: {
      name: string(model.name, "model.name"),
      version: string(model.version, "model.version"),
      configuration_sha256: hash(model.configuration_sha256, "model.configuration_sha256"),
      ontology_version: string(model.ontology_version, "model.ontology_version"),
    },
  };
}

function apply(forecasts: Map<string, Forecast>, action: Action, at: string, input: unknown): Entry["payload"] {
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
    const initial = revision(value, at);
    forecasts.set(id, {identity, revisions: [{at, value: initial}]});
    return {...identity, ...initial};
  }

  if (!forecast) throw Error("Forecast ID is not registered");
  if (forecast.resolution) throw Error("Forecast already finalized");
  if (action === "amend") {
    if (date >= forecast.identity.target_date) throw Error("Amendments must precede the UTC target date");
    const amended = revision(value, at);
    forecast.revisions.push({at, value: amended});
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
  const resolved: Resolution = {
    status, evidence_ref, resolution_note: string(value.resolution_note, "resolution_note"),
    ...(Object.hasOwn(value, "reviewer") ? {reviewer: string(value.reviewer, "reviewer")} : {}),
  };
  forecast.resolution = {at, value: resolved};
  return {id, ...resolved};
}

function replay(text: string) {
  const forecasts = new Map<string, Forecast>();
  let head: string | null = null;
  let latest: string | null = null;
  let entries = 0;
  if (text && !text.endsWith("\n")) throw Error("Registry ends with an incomplete entry");
  for (const line of text.split("\n").slice(0, -1)) {
    entries++;
    try {
      const {sha256, ...body} = object(JSON.parse(line), [
        "schema_version", "action", "recorded_at", "previous_sha256", "payload", "sha256",
      ]);
      const {action} = body;
      if (body.schema_version !== "oasios-forecast-registry-v1"
          || (action !== "register" && action !== "amend" && action !== "resolve")) {
        throw Error("Unknown registry schema or action");
      }
      const at = instant(body.recorded_at, "recorded_at");
      if (latest && at < latest) throw Error("Registry timestamp moved backwards");
      const digest = hash(sha256, "sha256");
      if (body.previous_sha256 !== head || fingerprint(body) !== digest) throw Error("Registry hash chain mismatch");
      const payload = apply(forecasts, action, at, body.payload);
      if (canonicalJson(payload) !== canonicalJson(body.payload)) throw Error("Noncanonical payload");
      head = digest;
      latest = at;
    } catch (error) {
      throw Error(`Registry entry ${entries}: ${(error as Error).message}`, {cause: error});
    }
  }
  return {forecasts, head, latest, entries};
}

export function verifyForecastRegistry(path: string, expectedHead?: string) {
  const {head, entries, forecasts} = replay(readFileSync(path, "utf8"));
  if (expectedHead !== undefined && head !== hash(expectedHead, "expected head")) {
    throw Error("Registry head differs from expected checkpoint");
  }
  return {head, entries, forecasts: forecasts.size};
}

export function appendForecastEvent(path: string, action: Action, input: unknown, now = new Date()): Entry {
  if (action !== "register" && action !== "amend" && action !== "resolve") throw Error("Unknown registry action");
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
    const registry = replay(text);
    const recorded_at = instant(now.toISOString(), "recorded_at");
    if (registry.latest && recorded_at < registry.latest) throw Error("Registry timestamp moved backwards");
    const body = {
      schema_version: "oasios-forecast-registry-v1" as const,
      action,
      recorded_at,
      previous_sha256: registry.head,
      payload: apply(registry.forecasts, action, recorded_at, input),
    };
    const entry = {...body, sha256: fingerprint(body)};
    const fd = openSync(target, exists ? "a" : "ax", 0o600);
    try {
      writeFileSync(fd, canonicalJson(entry) + "\n");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return entry;
  } finally {
    closeSync(lockFd);
    unlinkSync(lock);
  }
}

export function readForecastEvaluationInput(path: string, cutoff: string, asOf: string) {
  // Use the same calendar checks as the evaluator.
  backtest([], cutoff, asOf);
  const {forecasts, head} = replay(readFileSync(path, "utf8"));
  const cards: ForesightScorecard[] = [];
  for (const {identity, revisions, resolution} of forecasts.values()) {
    if (identity.target_date <= cutoff || identity.target_date > asOf) continue;
    const revision = revisions.filter(({at}) => at.slice(0, 10) <= cutoff).at(-1);
    if (!revision) continue;
    const outcome = resolution && resolution.at.slice(0, 10) <= asOf ? resolution : undefined;
    cards.push({
      ...identity,
      status: outcome?.value.status ?? "open",
      evidence_ref: outcome?.value.evidence_ref ?? null,
      resolution_note: outcome?.value.resolution_note ?? null,
      issued_date: revision.at.slice(0, 10),
      entered_at: revision.at,
      created_at: revisions[0].at,
      updated_at: outcome?.at ?? revision.at,
      forecast_prob: revision.value.forecast_prob,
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
  latest_prob: number;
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

  for (const { identity, revisions, resolution } of forecasts.values()) {
    if (resolution) {
      totalResolved += 1;
      continue;
    }
    totalOpen += 1;
    const latestRev = revisions.at(-1);
    if (!latestRev) continue;
    const targetMs = Date.parse(`${identity.target_date}T00:00:00.000Z`);
    const daysDiff = Math.round((targetMs - asOfMs) / (1000 * 60 * 60 * 24));
    const baseItem = {
      id: identity.id,
      question: identity.question,
      domain: identity.domain,
      target_date: identity.target_date,
      latest_prob: latestRev.value.forecast_prob,
      latest_recorded_at: latestRev.at,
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

