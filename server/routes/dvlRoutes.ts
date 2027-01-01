import type { SourceAttempt } from "../sourceAttempts.ts";
import { publishCopy } from "../writeSnapshot.mjs";
import { withSourceGovernanceOverrides } from "../feedConnectors.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { CONTROLLED_PRESETS } from "../controlledPresets.ts";
import { resolveDiscoveryOllamaBaseUrl } from "../discovery.ts";
import {
  validateDirectionBenchmarkDataset,
  verifyDirectionBenchmarkArtifact,
  type DirectionBenchmarkVerificationResult,
  type VerifiedDirectionBenchmarkSummary,
} from "../directionBenchmarkArtifact.ts";
import {
  D5_REQUIRED_MIN_ACCURACY,
  D5_REQUIRED_MIN_KAPPA,
  D5_REQUIRED_MIN_PAIRED_REVIEWERS,
  D5GateError,
  evaluateD5Gate,
} from "../dvlD5Gate.ts";
import {
  CALIBRATION_MIN_RESOLVED,
  registerWeeklyForecasts,
  resolveWeeklyForecasts,
  scoreWeeklyForecasts,
} from "../dvlForecastRunner.ts";
import {
  analyzeDvlTrends,
  MIN_ADVANCED_WEEKS,
  MIN_COMPARABLE_WEEKS,
  recomputeTrendReportSha256,
  type DvlTrendReportV1,
} from "../dvlTrends.ts";
import { resolveFeedId } from "../eventDeduplicator.ts";
import type { FeedSourceRecord } from "../feedConnectors.ts";
import {
  readMixedForecastRegistry,
  type ProjectedForecast,
} from "../forecastRegistry.ts";
import {
  recordExecutionEventSafe,
  summarizeResearchExecution,
} from "../executionMetrics.ts";
import {
  readDecisionEvents,
  summarizeDecisionLedger,
} from "../researchDecisionStore.ts";
import { buildResearchAgenda } from "../researchAgenda.ts";
import {
  getActiveOpportunitiesFromEntries,
  getLatestOpportunitiesFromEntries,
  readOpportunityLedger,
} from "../researchOpportunityStore.ts";
import {
  getActiveStudiesFromEntries,
  getLatestStudiesFromEntries,
  readStudyLedger,
} from "../researchStudyStore.ts";
import {
  getLatestInvestigationsFromEntries,
  readInvestigationLedger,
} from "../epistemicInvestigationStore.ts";
import {
  getLatestExceptionsFromEntries,
  readExceptionLedger,
} from "../exceptionRequestStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  inspectMandateStatus,
} from "../researchMandate.ts";
import { generateWeeklyHypotheses } from "../hypothesisGenerator.ts";
import {
  readHypothesisLedger,
  verifyHypothesisLedger,
  type HypothesisComparator,
  type HypothesisEvidenceSource,
  type HypothesisResolutionOutcome,
  type HypothesisSourceKind,
} from "../hypothesisStore.ts";
import { generateEightWeekTrialReport } from "../hypothesisTrialReport.ts";
import {
  approveHypothesis,
  disputeHypothesis,
  editHypothesis,
  expireOverdueHypotheses,
  rejectHypothesis,
  resolveHypothesis,
} from "../hypothesisWorkflow.ts";
import { runScheduledCollection } from "../scheduledCollector.ts";
import { loadSourcePanel, type SourcePanelV1 } from "../sourcePanel.ts";
import { store } from "../store.ts";
import {
  cosineSimilarity,
  createOllamaEmbedder,
  l2Normalize,
  PROVISIONAL_CLUSTER_COSINE_THRESHOLD,
} from "../topicClustering.ts";
import type { TopicCandidateInput } from "../topicNoiseFilter.ts";
import { readTopicPoolLedger } from "../topicPoolStore.ts";
import {
  generateEightWeekReviewReport,
  proposeWeeklyTopics,
  reviewTopic,
  type TopicReviewDecision,
} from "../topicReview.ts";
import {
  generateTrendScenarioFamily,
  type TrendScenarioOutput,
} from "../trendScenarioEngine.ts";
import { loadTrendMappingRules } from "../trendScenarioRules.ts";
import type { ParameterConfig, SignalRecord } from "../types.ts";
import {
  FREEZE_GRACE_HOURS,
  freezeWeeklySnapshot,
  getIsoUtcWeekBounds,
  recomputeWeeklySnapshotSha256,
  type WeeklySnapshotV1,
} from "../weeklySnapshot.ts";

const DEFAULT_DVL_DIR = path.resolve(process.cwd(), "data/dvl");
const DEFAULT_V1_REGISTRY_PATH = path.resolve(
  process.cwd(),
  "data/processed/forecast_registry.jsonl",
);
const EMBEDDING_SMOKE_FIXTURE_PATH = path.resolve(
  process.cwd(),
  "config/benchmarks/embedding_smoke_v1.json",
);
const ISO_WEEK_RE = /^\d{4}-W\d{2}$/;
const MODEL_NAME_RE = /^[-\w.:]{1,80}$/;
const ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;

class ClientInputError extends Error {
  readonly status = 400;
}

class ServiceUnavailableError extends Error {
  readonly status = 503;
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface DvlRoutesOptions {
  dvlDir?: string;
  mandatePath?: string;
  researchStore?: Pick<typeof store, "researchInput">;
  v1RegistryPath?: string;
  getSignals?: () => SignalRecord[];
  getFeeds?: () => FeedSourceRecord[];
  getSourceAttempts?: () => SourceAttempt[];
  getPanel?: () => { panel: SourcePanelV1; panel_sha256: string };
}

interface StoredDirectionBenchmarkSummary extends Partial<VerifiedDirectionBenchmarkSummary> {
  schema_version: "dvl-direction-benchmark-summary-v1";
  paired_reviewers: number;
  inter_annotator_kappa: number | null;
  overall_accuracy: number | null;
  split_leakage?: boolean;
  recorded_at: string;
  recorded_by: string;
  notes: string | null;
}

interface StoredEmbeddingSmokeReport {
  schema_version: "dvl-embedding-smoke-result-v1";
  model: string;
  host: string;
  checked_at: string;
  pass: boolean;
  vector_dim: number | null;
  positive_mean: number;
  negative_mean: number;
  margin: number;
  min_margin: number;
  pair_count: number;
}

interface StoredTrendScenarioFamily {
  schema_version: "dvl-trend-scenario-family-v1";
  generated_at: string;
  baseline_preset_id: string;
  random_seed: number;
  ontology_version: "1.0" | "2.0";
  validation_gate_status: "validated" | "unvalidated_what_if";
  source_trend_sha256: string;
  source_benchmark_sha256?: string | null;
  scenarios: TrendScenarioOutput[];
}

function getIsoWeekForDate(date: Date): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function assertIsoWeek(value: unknown, field = "iso_week"): string {
  if (typeof value !== "string" || !ISO_WEEK_RE.test(value.trim())) {
    throw new ClientInputError(`Invalid ${field} (expected YYYY-Www).`);
  }
  const normalized = getIsoUtcWeekBounds(value.trim()).iso_week;
  return normalized;
}

function assertNonEmptyString(value: unknown, field: string, maxLen = 500): string {
  if (typeof value !== "string") {
    throw new ClientInputError(`${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    throw new ClientInputError(`${field} must be 1–${maxLen} characters.`);
  }
  return trimmed;
}

function assertOptionalString(value: unknown, field: string, maxLen = 1000): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return assertNonEmptyString(value, field, maxLen);
}

function assertId(value: unknown, field: string): string {
  const s = assertNonEmptyString(value, field, 120);
  if (!ID_RE.test(s)) {
    throw new ClientInputError(`Invalid ${field} format.`);
  }
  return s;
}

function assertModelName(value: unknown): string {
  const s = assertOptionalString(value, "model", 80) ?? "bge-m3";
  if (!MODEL_NAME_RE.test(s)) {
    throw new ClientInputError("Invalid embedding model name.");
  }
  return s;
}

function assertFiniteNumber(value: unknown, field: string, min?: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ClientInputError(`${field} must be a finite number.`);
  }
  if (min !== undefined && value < min) {
    throw new ClientInputError(`${field} must be >= ${min}.`);
  }
  if (max !== undefined && value > max) {
    throw new ClientInputError(`${field} must be <= ${max}.`);
  }
  return value;
}

function resolveConfinedPath(rootDir: string, ...segments: string[]): string {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, ...segments);
  if (!resolved.startsWith(root + path.sep)) {
    throw new ClientInputError("Invalid target path.");
  }
  return resolved;
}

function readJsonIfExists<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const fd = fs.openSync(tmpPath, "w", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n", "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

function readMixedRegistrySafe(filePath: string): {
  head: string | null;
  entries: number;
  v1Entries: number;
  v2Entries: number;
  forecasts: ProjectedForecast[];
} {
  try {
    return readMixedForecastRegistry(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { head: null, entries: 0, v1Entries: 0, v2Entries: 0, forecasts: [] };
    }
    throw err;
  }
}

function listSnapshots(snapshotsDir: string): WeeklySnapshotV1[] {
  let names: string[];
  try {
    names = fs.readdirSync(snapshotsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const out: WeeklySnapshotV1[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const week = name.slice(0, -".json".length);
    if (!ISO_WEEK_RE.test(week)) continue;
    const filePath = resolveConfinedPath(snapshotsDir, name);
    const snap = readJsonIfExists<WeeklySnapshotV1>(filePath);
    if (snap && snap.schema_version === "dvl-weekly-snapshot-v1") {
      out.push(snap);
    }
  }
  return out.sort((a, b) => a.iso_week.localeCompare(b.iso_week));
}

function loadSnapshot(snapshotsDir: string, isoWeek: string): WeeklySnapshotV1 {
  const validWeek = assertIsoWeek(isoWeek);
  const filePath = resolveConfinedPath(snapshotsDir, `${validWeek}.json`);
  const snap = readJsonIfExists<WeeklySnapshotV1>(filePath);
  if (!snap) {
    throw new ClientInputError(`Snapshot ${validWeek} not found. Freeze it in D0 first.`);
  }
  if (snap.iso_week !== validWeek) {
    throw new ClientInputError(`Snapshot file for ${validWeek} contains a different ISO week.`);
  }
  return snap;
}

function summarizeSnapshot(snap: WeeklySnapshotV1) {
  return {
    iso_week: snap.iso_week,
    week_start: snap.week_start,
    week_end: snap.week_end,
    cutoff_at: snap.cutoff_at,
    frozen_at: snap.frozen_at,
    panel_version: snap.panel_version,
    classifier_version: snap.classifier_version,
    dedup_version: snap.dedup_version,
    rules_version: snap.rules_version,
    source_attempt_hashes: snap.source_attempt_hashes,
    eligibility: snap.eligibility,
    completeness: snap.completeness,
    core_sources_total: snap.core_sources_total,
    core_sources_succeeded: snap.core_sources_succeeded,
    core_success_ratio: snap.core_success_ratio,
    missing_sources: snap.missing_sources,
    raw_eligible_signal_count: snap.raw_eligible_signal_count,
    eligible_event_count: snap.eligible_event_count,
    dedup_ratio: snap.dedup_ratio,
    excluded_seed_or_generated_count: snap.excluded_seed_or_generated_count,
    late_arrivals_count: snap.late_arrivals_count,
    by_category: snap.by_category,
    snapshot_sha256: snap.snapshot_sha256,
    hash_valid: recomputeWeeklySnapshotSha256(snap) === snap.snapshot_sha256,
  };
}



function snapshotEventsToTopicInputs(
  snapshot: WeeklySnapshotV1,
  allSignals: SignalRecord[],
): TopicCandidateInput[] {
  const byId = new Map(allSignals.map((s) => [s.id, s]));
  const includedIds = new Set(snapshot.included_signal_ids);
  return snapshot.clusters
    .filter((cluster) => includedIds.has(cluster.representative_signal_id))
    .map((cluster) => {
      const rep = byId.get(cluster.representative_signal_id);
      const repMeta = (rep?.metadata as Record<string, unknown> | undefined) ?? {};
      const categories = rep?.classification ? [rep.classification] : [];
      const memberFeedIds = [
        ...new Set(
          cluster.member_signal_ids
            .map((id) => {
              const sig = byId.get(id);
              return sig ? resolveFeedId(sig) : null;
            })
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      return {
        event_cluster_id: cluster.event_cluster_id,
        title: rep?.title ?? cluster.event_cluster_id,
        description: rep?.description ?? "",
        canonical_url: cluster.canonical_url,
        independent_root_domains: cluster.independent_root_domains,
        independent_source_count: cluster.independent_source_count,
        member_feed_ids: memberFeedIds,
        categories,
        data_origin: rep?.data_origin,
        oasios_generated: repMeta.oasios_generated === true,
        origin: typeof repMeta.origin === "string" ? repMeta.origin : undefined,
        source_name: rep?.source_name,
        ontology_status:
          typeof rep?.ontology_status === "string"
            ? rep.ontology_status
            : typeof repMeta.ontology_status === "string"
              ? repMeta.ontology_status
              : undefined,
        review_status:
          typeof repMeta.review_status === "string" ? repMeta.review_status : undefined,
        source_review_status:
          typeof repMeta.source_review_status === "string"
            ? repMeta.source_review_status
            : undefined,
        collection_method:
          typeof repMeta.collection_method === "string"
            ? repMeta.collection_method
            : undefined,
      };
    });
}

async function probeOllamaTags(timeoutMs = 2500): Promise<{
  reachable: boolean;
  host: string | null;
  models: string[];
  error: string | null;
}> {
  let host: string;
  try {
    host = resolveDiscoveryOllamaBaseUrl();
  } catch (err) {
    return {
      reachable: false,
      host: null,
      models: [],
      error: err instanceof Error ? err.message : "Invalid OLLAMA_HOST configuration.",
    };
  }
  try {
    const res = await fetch(`${host}/api/tags`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        reachable: false,
        host,
        models: [],
        error: `Ollama responded with HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = Array.isArray(json.models)
      ? json.models.map((m) => String(m.name ?? "")).filter(Boolean)
      : [];
    return { reachable: true, host, models, error: null };
  } catch {
    return {
      reachable: false,
      host,
      models: [],
      error: `Local Ollama server not reachable at ${host}.`,
    };
  }
}

function isOllamaModelInstalled(models: string[], requested: string): boolean {
  const norm = requested.trim().toLowerCase();
  if (!norm) return false;
  return models.some((raw) => {
    const candidate = raw.trim().toLowerCase();
    return candidate === norm || candidate === `${norm}:latest` || candidate.split(":")[0] === norm && !norm.includes(":");
  });
}

function formatOllamaEmbedError(err: unknown, model: string, installedModels: string[]): string {
  const base = err instanceof Error ? err.message : String(err);
  if (/HTTP 404/i.test(base)) {
    const list = installedModels.length > 0 ? installedModels.join(", ") : "none detected";
    return `Ollama returned HTTP 404 on /api/embed for "${model}". Installed models: ${list}. Run "ollama pull ${model}" (or update Ollama to >=0.3.0 if /api/embed is unsupported).`;
  }
  if (/timed out|aborted due to timeout|TimeoutError/i.test(base)) {
    return `${base} Try running "npx tsx scripts/verify-embeddings.ts --model ${model}" once to warm "${model}" in Ollama memory, then retry.`;
  }
  return base;
}

function d3WriteBody(input: unknown): Record<string, unknown> {
  const body = (input ?? {}) as Record<string, unknown>;
  const clockFields = [
    "at", "now", "recorded_at", "approved_at", "reviewed_at", "rejected_at",
    "edited_at", "resolved_at", "disputed_at",
  ];
  if (clockFields.some((field) => Object.hasOwn(body, field))) {
    throw new ClientInputError("Hypothesis writes use the write clock. Remove the supplied timestamp.");
  }
  return body;
}

function sendError(res: express.Response, err: unknown) {
  if (err instanceof ClientInputError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ServiceUnavailableError) {
    res.status(err.status).json({ error_code: err.code, error: err.message });
    return;
  }
  if (err instanceof D5GateError) {
    res.status(409).json({
      error_code: err.code,
      blockers: err.blockers,
      error: err.message,
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Unexpected DVL server error.";
  res.status(400).json({ error: message });
}

export function createDvlRouter(options: DvlRoutesOptions = {}): express.Router {
  const router = express.Router();
  const dvlDir = path.resolve(options.dvlDir ?? DEFAULT_DVL_DIR);
  const v1RegistryPath = path.resolve(options.v1RegistryPath ?? DEFAULT_V1_REGISTRY_PATH);
  const getInput = () => options.getSignals || options.getFeeds
    ? { signals: options.getSignals?.() ?? [], feeds: options.getFeeds?.() ?? [], sourceAttempts: options.getSourceAttempts?.() ?? [], governance: [], descriptor: undefined }
    : (options.researchStore ?? store).researchInput();
  const getSignals = () => getInput().signals;
  const getPanel = options.getPanel ?? (() => {
    const loaded = loadSourcePanel();
    return { panel: loaded.panel, panel_sha256: loaded.panel_sha256 };
  });

  const snapshotsDir = () => resolveConfinedPath(dvlDir, "snapshots");
  const d1LedgerPath = () => resolveConfinedPath(dvlDir, "dvl_forecast_registry.jsonl");
  const topicPoolPath = () => resolveConfinedPath(dvlDir, "topic_pool.jsonl");
  const hypothesisLedgerPath = () => resolveConfinedPath(dvlDir, "hypotheses.jsonl");
  const executionLedgerPath = () => resolveConfinedPath(dvlDir, "execution_events.jsonl");
  const decisionLedgerPath = () => resolveConfinedPath(dvlDir, "decisions.jsonl");
  const opportunityLedgerPath = () => resolveConfinedPath(dvlDir, "opportunities.jsonl");
  const studyLedgerPath = () => resolveConfinedPath(dvlDir, "studies.jsonl");
  const investigationLedgerPath = () => resolveConfinedPath(dvlDir, "investigations.jsonl");
  const exceptionLedgerPath = () => resolveConfinedPath(dvlDir, "exception_requests.jsonl");
  const mandatePath = options.mandatePath ?? DEFAULT_RESEARCH_MANDATE_PATH;
  const trendReportPath = () => resolveConfinedPath(dvlDir, "trends-latest.json");
  const trendScenariosPath = () => resolveConfinedPath(dvlDir, "trend-scenarios-latest.json");
  const benchmarkSummaryPath = () => resolveConfinedPath(dvlDir, "direction_benchmark_summary.json");
  const benchmarkDatasetPath = () => resolveConfinedPath(dvlDir, "direction_benchmark_dataset.json");
  const embeddingSmokePath = () => resolveConfinedPath(dvlDir, "embedding_smoke_latest.json");

  function loadVerifiedBenchmarkState(): {
    summary: StoredDirectionBenchmarkSummary | null;
    verification: DirectionBenchmarkVerificationResult;
    datasetPresent: boolean;
  } {
    const summary = readJsonIfExists<StoredDirectionBenchmarkSummary>(benchmarkSummaryPath());
    const datasetRaw = readJsonIfExists<unknown>(benchmarkDatasetPath());
    const verification = verifyDirectionBenchmarkArtifact({
      dataset: datasetRaw,
      storedSummary: summary ?? undefined,
      split: "heldout",
    });
    return {
      summary,
      verification,
      datasetPresent: datasetRaw !== null,
    };
  }

  function buildStatusPayload(ollamaProbe?: {
    reachable: boolean;
    host: string | null;
    models: string[];
    error: string | null;
  }) {
    const { panel } = getPanel();
    const coreCount = panel.sources.filter((s) => s.tier === "core").length;
    const digestCount = panel.sources.filter((s) => s.is_digest_or_aggregator).length;
    const primaryCount = panel.sources.length - digestCount;
    const snaps = listSnapshots(snapshotsDir());
    const completeSnaps = snaps.filter((s) => s.completeness === "complete");

    const v1Reg = readMixedRegistrySafe(v1RegistryPath);
    const v1Due = v1Reg.forecasts.filter(
      (f) => f.resolution === null && Date.parse(f.identity.target_date) <= Date.now(),
    ).length;
    const v1Open = v1Reg.forecasts.filter((f) => f.resolution === null).length;

    const d1Reg = readMixedRegistrySafe(d1LedgerPath());
    const d1V2 = d1Reg.forecasts.filter((f) => f.schema_version === "oasios-forecast-registry-v2");
    const d1Open = d1V2.filter((f) => f.resolution === null).length;
    const d1Resolved = d1V2.filter((f) => f.resolution !== null).length;

    const topicLedger = readTopicPoolLedger(topicPoolPath());
    const topicApproved = topicLedger.topics.filter((t) => t.status === "approved").length;
    const topicPending = topicLedger.topics.filter((t) => t.status === "proposed").length;
    const topicRejected = topicLedger.topics.filter((t) => t.status === "rejected").length;
    const smokeLatest = readJsonIfExists<StoredEmbeddingSmokeReport>(embeddingSmokePath());

    const hypLedger = readHypothesisLedger(hypothesisLedgerPath());
    const hypPending = hypLedger.hypotheses.filter(
      (h) => h.status === "candidate" || h.status === "edited",
    ).length;
    const hypApproved = hypLedger.hypotheses.filter((h) => h.status === "approved").length;
    const hypResolved = hypLedger.hypotheses.filter((h) => h.status === "resolved").length;
    const hypExpired = hypLedger.hypotheses.filter((h) => h.status === "expired").length;

    const trendReport = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
    const trendScenarios = readJsonIfExists<StoredTrendScenarioFamily>(trendScenariosPath());
    const { summary: benchmarkSummary, verification: benchCheck } = loadVerifiedBenchmarkState();

    const openGates = [
      {
        id: "d0_scheduler",
        milestone: "D0",
        title: "Weekly scheduler & complete snapshots",
        status: completeSnaps.length >= MIN_COMPARABLE_WEEKS ? "ready" : "pending",
        detail:
          completeSnaps.length > 0
            ? `${completeSnaps.length} complete snapshot(s) frozen locally (${MIN_COMPARABLE_WEEKS} needed for D4).`
            : "No complete weekly snapshots frozen yet. Use D0 Freeze Week or configure the weekly scheduler.",
      },
      {
        id: "d1_calibration",
        milestone: "D1",
        title: "Forecast calibration threshold",
        status: d1Resolved >= CALIBRATION_MIN_RESOLVED ? "ready" : "pending",
        detail: `${d1Resolved}/${CALIBRATION_MIN_RESOLVED} resolved v2 forecasts needed before calibration check.`,
      },
      {
        id: "d2_embedding_smoke",
        milestone: "D2",
        title: "Local embedding prerequisite (bge-m3)",
        status: smokeLatest?.pass ? "ready" : "gated",
        detail: smokeLatest?.pass
          ? `Passed with ${smokeLatest.model} (margin ${smokeLatest.margin.toFixed(3)} >= ${smokeLatest.min_margin}).`
          : ollamaProbe?.reachable
            ? `Ollama reachable at ${ollamaProbe.host}, smoke benchmark not passed yet.`
            : (ollamaProbe?.error ?? "Ollama server unreachable — run locally with bge-m3 before proposing topics."),
      },
      {
        id: "d4_comparable_weeks",
        milestone: "D4",
        title: "Minimum comparable weekly history",
        status:
          trendReport?.status === "ok"
            ? "ready"
            : completeSnaps.length >= MIN_COMPARABLE_WEEKS
              ? "pending"
              : "gated",
        detail: trendReport
          ? `${trendReport.comparable_weeks}/${MIN_COMPARABLE_WEEKS} comparable weeks in latest report (${trendReport.status}).`
          : `${completeSnaps.length}/${MIN_COMPARABLE_WEEKS} complete snapshots available (${MIN_ADVANCED_WEEKS}+ for advanced acceleration/changepoints).`,
      },
      {
        id: "d5_direction_benchmark",
        milestone: "D5",
        title: "Human direction benchmark",
        status: benchCheck.valid ? "ready" : "gated",
        detail: benchCheck.valid && benchCheck.summary
          ? `Verified artifact (${benchCheck.summary.paired_reviewers} reviewers, kappa ${benchCheck.summary.inter_annotator_kappa}, accuracy ${benchCheck.summary.overall_accuracy}, sha ${benchCheck.summary.dataset_sha256.slice(0, 12)}).`
          : (benchCheck.reason ??
            `Requires a verified frozen dual-annotated dataset (>=${D5_REQUIRED_MIN_PAIRED_REVIEWERS} paired reviewers, kappa >= ${D5_REQUIRED_MIN_KAPPA}, accuracy >= ${D5_REQUIRED_MIN_ACCURACY}, all challenge-tag gates, and zero leakage).`),
      },
    ];

    return {
      current_iso_week: getIsoWeekForDate(new Date()),
      panel: {
        panel_version: panel.panel_version,
        total_sources: panel.sources.length,
        core_sources: coreCount,
        primary_sources: primaryCount,
        digest_sources: digestCount,
        grace_hours: FREEZE_GRACE_HOURS,
      },
      d0: {
        snapshots_total: snaps.length,
        complete_snapshots: completeSnaps.length,
        latest_week: snaps.length > 0 ? snaps[snaps.length - 1].iso_week : null,
        latest_completeness: snaps.length > 0 ? snaps[snaps.length - 1].completeness : null,
      },
      d1: {
        v1_manual_total: v1Reg.forecasts.length,
        v1_manual_open: v1Open,
        v1_manual_due: v1Due,
        v2_total: d1V2.length,
        v2_open: d1Open,
        v2_resolved: d1Resolved,
        calibration_min_resolved: CALIBRATION_MIN_RESOLVED,
        ledger_head: d1Reg.head,
      },
      d2: {
        total_topics: topicLedger.topics.length,
        approved_topics: topicApproved,
        pending_topics: topicPending,
        rejected_topics: topicRejected,
        smoke_latest: smokeLatest,
        ollama: ollamaProbe ?? null,
      },
      d3: {
        total_hypotheses: hypLedger.hypotheses.length,
        pending_review: hypPending,
        approved: hypApproved,
        resolved: hypResolved,
        expired: hypExpired,
        ledger_head: hypLedger.head,
      },
      d4: {
        min_comparable_weeks: MIN_COMPARABLE_WEEKS,
        min_advanced_weeks: MIN_ADVANCED_WEEKS,
        latest_status: trendReport?.status ?? null,
        latest_metric: trendReport?.metric ?? null,
        comparable_weeks: trendReport?.comparable_weeks ?? 0,
        latest_sha256: trendReport?.trend_sha256 ?? null,
      },
      d5: {
        benchmark_valid: benchCheck.valid,
        benchmark_reason: benchCheck.reason,
        benchmark_summary: benchmarkSummary,
        benchmark_verification: {
          valid: benchCheck.valid,
          code: benchCheck.code,
          reason: benchCheck.reason,
          dataset_sha256: benchCheck.dataset_sha256,
          report_sha256: benchCheck.report_sha256,
          predictor_version: benchCheck.predictor_version,
        },
        latest_family_generated_at: trendScenarios?.generated_at ?? null,
        latest_family_gate_status: trendScenarios?.validation_gate_status ?? null,
        latest_family_count: trendScenarios?.scenarios.length ?? 0,
        baseline_presets: CONTROLLED_PRESETS.map((p) => ({
          id: p.id,
          label: p.label,
          coverage_group: p.coverage_group,
        })),
      },
      open_gates: openGates,
    };
  }

  router.get("/status", async (_req, res) => {
    try {
      const ollama = await probeOllamaTags(2500);
      res.json(buildStatusPayload(ollama));
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D0: Weekly Snapshots & Dry-Run Collector ---
  router.get("/d0/snapshots", (_req, res) => {
    try {
      const snaps = listSnapshots(snapshotsDir()).map(summarizeSnapshot);
      const { panel } = getPanel();
      res.json({
        current_iso_week: getIsoWeekForDate(new Date()),
        panel_version: panel.panel_version,
        grace_hours: FREEZE_GRACE_HOURS,
        snapshots: snaps,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/execution-metrics", (_req, res) => {
    try {
      const snaps = listSnapshots(snapshotsDir());
      let sourceAttempts: SourceAttempt[] | null = null;
      try {
        sourceAttempts = getInput().sourceAttempts ?? [];
      } catch {
        sourceAttempts = null;
      }
      res.json(
        summarizeResearchExecution({
          executionLedgerPath: executionLedgerPath(),
          snapshots: snaps,
          forecastRegistryPath: d1LedgerPath(),
          topicPoolPath: topicPoolPath(),
          hypothesisLedgerPath: hypothesisLedgerPath(),
          sourceAttempts,
        }),
      );
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/mandate", (_req, res) => {
    try {
      const panelInfo = (() => {
        try {
          const p = getPanel();
          return { panel: p.panel, panel_sha256: p.panel_sha256, source_path: "configured" };
        } catch {
          return undefined;
        }
      })();
      const status = inspectMandateStatus({
        mandatePath,
        panel: panelInfo,
      });
      const decisionsSummary = summarizeDecisionLedger(decisionLedgerPath());
      res.json({
        ...status,
        decisions_summary: decisionsSummary,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/decisions", (req, res) => {
    try {
      const read = readDecisionEvents(decisionLedgerPath());
      const outcomeFilter =
        typeof req.query.outcome === "string" && req.query.outcome.trim()
          ? req.query.outcome.trim()
          : null;
      const categoryFilter =
        typeof req.query.exception_category === "string" && req.query.exception_category.trim()
          ? req.query.exception_category.trim()
          : null;
      const limitRaw = req.query.limit !== undefined ? Number(req.query.limit) : 50;
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(200, Math.floor(limitRaw)) : 50;

      const filtered = read.decisions.filter((d) => {
        if (outcomeFilter && d.outcome !== outcomeFilter) return false;
        if (categoryFilter && d.exception_category !== categoryFilter) return false;
        return true;
      });
      res.json({
        valid: true,
        head: read.head,
        total: read.entries,
        returned: Math.min(limit, filtered.length),
        decisions: filtered.slice(-limit).reverse(),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/opportunities", (req, res) => {
    try {
      const oppState = readOpportunityLedger(opportunityLedgerPath());
      const studyState = readStudyLedger(studyLedgerPath());
      const statusFilter =
        typeof req.query.status === "string" && req.query.status.trim()
          ? req.query.status.trim()
          : null;
      const latest = getLatestOpportunitiesFromEntries(oppState.opportunities);
      const filtered = statusFilter ? latest.filter((o) => o.status === statusFilter) : latest;
      const panelInfo = (() => {
        try {
          const p = getPanel();
          return { panel: p.panel, panel_sha256: p.panel_sha256, source_path: "configured" };
        } catch {
          return undefined;
        }
      })();
      const mandateStatus = inspectMandateStatus({ mandatePath, panel: panelInfo });
      const agenda =
        mandateStatus.mandate && mandateStatus.mandate_sha256
          ? buildResearchAgenda({
              mandate: mandateStatus.mandate,
              mandate_sha256: mandateStatus.mandate_sha256,
              opportunities: oppState.opportunities,
              studies: studyState.studies,
            })
          : null;
      res.json({
        valid: true,
        head: oppState.head,
        entries: oppState.entries,
        active_count: getActiveOpportunitiesFromEntries(oppState.opportunities).length,
        total_opportunities: latest.length,
        opportunities: filtered.slice().reverse(),
        agenda,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/studies", (req, res) => {
    try {
      const studyState = readStudyLedger(studyLedgerPath());
      const statusFilter =
        typeof req.query.status === "string" && req.query.status.trim()
          ? req.query.status.trim()
          : null;
      const latest = getLatestStudiesFromEntries(studyState.studies);
      const filtered = statusFilter ? latest.filter((s) => s.status === statusFilter) : latest;
      res.json({
        valid: true,
        head: studyState.head,
        entries: studyState.entries,
        active_count: getActiveStudiesFromEntries(studyState.studies).length,
        total_studies: latest.length,
        studies: filtered.slice().reverse(),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/investigations", (req, res) => {
    try {
      const invState = readInvestigationLedger(investigationLedgerPath());
      const statusFilter =
        typeof req.query.status === "string" && req.query.status.trim()
          ? req.query.status.trim()
          : null;
      const latest = getLatestInvestigationsFromEntries(invState.investigations);
      const filtered = statusFilter ? latest.filter((i) => i.status === statusFilter) : latest;
      const counts = {
        open: latest.filter((i) => i.status === "open").length,
        resolved_autonomous: latest.filter((i) => i.status === "resolved_autonomous").length,
        deferred: latest.filter((i) => i.status === "deferred").length,
        escalated_exception: latest.filter((i) => i.status === "escalated_exception").length,
      };
      res.json({
        valid: true,
        head: invState.head,
        entries: invState.entries,
        total_investigations: latest.length,
        counts,
        investigations: filtered.slice().reverse(),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/exceptions", (req, res) => {
    try {
      const excState = readExceptionLedger(exceptionLedgerPath());
      const statusFilter =
        typeof req.query.status === "string" && req.query.status.trim()
          ? req.query.status.trim()
          : null;
      const latest = getLatestExceptionsFromEntries(excState.requests);
      const filtered = statusFilter ? latest.filter((e) => e.status === statusFilter) : latest;
      const openCount = latest.filter((e) => e.status === "open").length;
      res.json({
        valid: true,
        head: excState.head,
        entries: excState.entries,
        open_count: openCount,
        total_exceptions: latest.length,
        exceptions: filtered.slice().reverse(),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d0/freeze-week", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const isoWeek = assertIsoWeek(body.iso_week);
      const { panel, panel_sha256 } = getPanel();
      const { signals, sourceAttempts, descriptor, governance } = getInput();
      const snapshot = withSourceGovernanceOverrides(governance, () => freezeWeeklySnapshot({
        governanceSha256: descriptor?.governance_sha256,
        isoWeek,
        signals,
        sourceAttempts,
        panel,
        panelSha256: panel_sha256,
        frozenAt: new Date().toISOString(),
      }));

      const filePath = resolveConfinedPath(snapshotsDir(), `${snapshot.iso_week}.json`);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      publishCopy(filePath, Buffer.from(JSON.stringify(snapshot, null, 2) + "\n"));

      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d0",
        operation: "freeze_week",
        actor_kind: "human_operator",
        outcome: "completed",
        intervention_kind: "manual_trigger",
        duration_ms: Date.now() - startedAt,
        target_id: snapshot.iso_week,
        artifact_sha256: snapshot.snapshot_sha256,
      });

      res.json({
        research_input: descriptor,
        snapshot: summarizeSnapshot(snapshot),
        saved_to: `data/dvl/snapshots/${snapshot.iso_week}.json`,
      });
    } catch (err) {
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d0",
        operation: "freeze_week",
        actor_kind: "human_operator",
        outcome: err instanceof ClientInputError ? "blocked" : "failed",
        intervention_kind: err instanceof ClientInputError ? "gate_blocked" : "manual_trigger",
        duration_ms: Date.now() - startedAt,
        reason_code: err instanceof ClientInputError ? "INVALID_INPUT" : "FREEZE_FAILED",
      });
      sendError(res, err);
    }
  });

  router.post("/d0/dry-run-sync", async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const limitPerFeed = Math.max(
        1,
        Math.min(10, Math.round(assertFiniteNumber(body.limit_per_feed ?? 3, "limit_per_feed", 1, 10))),
      );
      const { signals, feeds, governance, descriptor } = getInput();
      const { panel, panel_sha256 } = getPanel();
      const existingHashes = new Set(signals.map((s) => s.content_hash));
      const result = await withSourceGovernanceOverrides(governance, () => runScheduledCollection({
        researchInput: descriptor,
        feeds,
        existingContentHashes: existingHashes,
        limitPerFeed,
        panel,
        panelSha256: panel_sha256,
        // Dry-run never writes digest files or mutates the store.
        outputDir: undefined,
      }));
      res.json({
        dry_run: true,
        digest: result.digest,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D1: Numerical Forecasts (v2 ledger) ---
  router.get("/d1/forecasts", (_req, res) => {
    try {
      const mixed = readMixedRegistrySafe(d1LedgerPath());
      const v1 = readMixedRegistrySafe(v1RegistryPath);
      const v2Forecasts = mixed.forecasts.filter(
        (f) => f.schema_version === "oasios-forecast-registry-v2",
      );
      const score = v2Forecasts.length > 0 ? scoreWeeklyForecasts({ ledgerPath: d1LedgerPath() }) : null;
      res.json({
        ledger_head: mixed.head,
        v2_entries: mixed.v2Entries,
        v1_manual_count: v1.forecasts.length,
        forecasts: v2Forecasts.map((f) => ({
          id: f.identity.id,
          domain: f.identity.domain,
          question: f.identity.question,
          target_date: f.identity.target_date,
          metric_type: f.latest.metric_type,
          model_name: f.latest.model.name,
          model_version: f.latest.model.version,
          point_estimate: f.latest.point_estimate,
          lower: f.latest.lower,
          upper: f.latest.upper,
          confidence_level: f.latest.confidence_level,
          registered_at: f.registered_at,
          resolution: f.resolution
            ? {
                at: f.resolution.at,
                status: f.resolution.value.status,
                observed_value: f.resolution.value.observed_value,
                evidence_ref: f.resolution.value.evidence_ref,
                resolution_note: f.resolution.value.resolution_note,
              }
            : null,
        })),
        score,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d1/register", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetWeek = assertIsoWeek(body.target_week, "target_week");
      if (Object.hasOwn(body, "recorded_at")) {
        throw new ClientInputError("Registration uses the write clock. Remove recorded_at.");
      }
      const cutoffAt = assertOptionalString(body.cutoff_at, "cutoff_at", 40);

      const categories = Array.isArray(body.categories)
        ? body.categories.map((c) => assertNonEmptyString(c, "category", 60)).slice(0, 6)
        : ["agents", "safety"];
      const snaps = listSnapshots(snapshotsDir());
      const result = registerWeeklyForecasts({
        ledgerPath: d1LedgerPath(),
        snapshots: snaps,
        targetWeek,
        cutoffAt,
        categories,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d1",
        operation: "register_forecasts",
        actor_kind: "human_operator",
        outcome: "completed",
        intervention_kind: "manual_trigger",
        duration_ms: Date.now() - startedAt,
        target_id: targetWeek,
      });
      res.json(result);
    } catch (err) {
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d1",
        operation: "register_forecasts",
        actor_kind: "human_operator",
        outcome: err instanceof ClientInputError ? "blocked" : "failed",
        intervention_kind: err instanceof ClientInputError ? "gate_blocked" : "manual_trigger",
        duration_ms: Date.now() - startedAt,
        reason_code: err instanceof ClientInputError ? "GATE_REJECTED" : "REGISTER_FAILED",
      });
      sendError(res, err);
    }
  });

  router.post("/d1/resolve", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetWeek = assertIsoWeek(body.target_week, "target_week");
      if (Object.hasOwn(body, "resolved_at")) {
        throw new ClientInputError("Resolution uses the write clock. Remove resolved_at.");
      }
      if (Date.now() < Date.parse(getIsoUtcWeekBounds(targetWeek).cutoff_at)) {
        throw new ClientInputError("Target date and freeze cutoff must pass before resolution.");
      }
      const targetSnapshot = loadSnapshot(snapshotsDir(), targetWeek);
      const result = resolveWeeklyForecasts({
        ledgerPath: d1LedgerPath(),
        targetSnapshot,
        targetWeek,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d1",
        operation: "resolve_forecasts",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_resolution",
        duration_ms: Date.now() - startedAt,
        target_id: targetWeek,
        artifact_sha256: targetSnapshot.snapshot_sha256,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d1/score", (_req, res) => {
    try {
      const report = scoreWeeklyForecasts({ ledgerPath: d1LedgerPath() });
      res.json(report);
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D2: Topic Pool (Weak Signals) ---
  router.get("/d2/topics", async (_req, res) => {
    try {
      const ledger = readTopicPoolLedger(topicPoolPath());
      const ollama = await probeOllamaTags(2500);
      const smokeLatest = readJsonIfExists<StoredEmbeddingSmokeReport>(embeddingSmokePath());
      const report = generateEightWeekReviewReport(topicPoolPath());
      res.json({
        ledger_head: ledger.head,
        entries: ledger.entries,
        ollama,
        smoke_latest: smokeLatest,
        report,
        topics: ledger.topics.map((t) => ({
          topic_id: t.topic_id,
          iso_week: t.iso_week,
          status: t.status,
          name: t.name,
          description: t.description,
          rationale: t.rationale,
          origin: t.origin,
          naming_method: t.naming_method,
          cited_event_ids: t.cited_event_ids,
          member_event_ids: t.member_event_ids,
          distinct_independent_root_domains: t.distinct_independent_root_domains,
          independent_root_domains: t.independent_root_domains,
          unclassified_member_share: t.unclassified_member_share,
          gate_status: t.gate_status,
          embedding_model_id: t.embedding_model_id,
          vector_dim: t.vector_dim,
          decision_reason: t.decision_reason,
          reviewed_by: t.reviewed_by,
          reviewed_at: t.reviewed_at,
          merged_into_topic_id: t.merged_into_topic_id,
          near_rejected_topic_id: t.near_rejected_topic_id,
          near_rejected_similarity: t.near_rejected_similarity,
          membership_rule_version: t.membership_rule?.rule_version ?? null,
          match_count: t.match_records.reduce((acc, m) => acc + m.matched_event_ids.length, 0),
        })),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d2/check-embeddings", async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const model = assertModelName(body.model);
      const probe = await probeOllamaTags(2500);
      if (!probe.reachable || !probe.host) {
        throw new ServiceUnavailableError(
          "embedding_unavailable",
          `Local Ollama server unavailable (${probe.error ?? "no response"}). Run Ollama with "${model}" locally to pass the D2 embedding gate.`,
        );
      }
      if (probe.models.length > 0 && !isOllamaModelInstalled(probe.models, model)) {
        throw new ServiceUnavailableError(
          "embedding_model_missing",
          `Model "${model}" is not installed in Ollama. Installed models: ${probe.models.join(", ")}. Run: ollama pull ${model}`,
        );
      }
      const fixture = JSON.parse(fs.readFileSync(EMBEDDING_SMOKE_FIXTURE_PATH, "utf8")) as {
        min_margin: number;
        pairs: Array<{ id: string; label: "positive" | "negative"; text_a: string; text_b: string }>;
      };
      const texts: string[] = [];
      for (const pair of fixture.pairs) {
        texts.push(pair.text_a, pair.text_b);
      }
      const embedder = createOllamaEmbedder(model, probe.host, 120_000, { batchSize: 8 });
      let vecs: number[][];
      try {
        vecs = await embedder.embed(texts);
      } catch (embedErr) {
        throw new ServiceUnavailableError(
          "embedding_unavailable",
          formatOllamaEmbedError(embedErr, model, probe.models),
        );
      }
      let vectorDim: number | null = null;
      const posSims: number[] = [];
      const negSims: number[] = [];
      for (let i = 0; i < fixture.pairs.length; i += 1) {
        const a = l2Normalize(vecs[i * 2]);
        const b = l2Normalize(vecs[i * 2 + 1]);
        if (vectorDim === null) vectorDim = a.length;
        const sim = cosineSimilarity(a, b);
        if (fixture.pairs[i].label === "positive") posSims.push(sim);
        else negSims.push(sim);
      }
      const posMean = posSims.reduce((acc, v) => acc + v, 0) / Math.max(1, posSims.length);
      const negMean = negSims.reduce((acc, v) => acc + v, 0) / Math.max(1, negSims.length);
      const margin = Number((posMean - negMean).toFixed(4));
      const report: StoredEmbeddingSmokeReport = {
        schema_version: "dvl-embedding-smoke-result-v1",
        model,
        host: probe.host,
        checked_at: new Date().toISOString(),
        pass: margin >= fixture.min_margin,
        vector_dim: vectorDim,
        positive_mean: Number(posMean.toFixed(4)),
        negative_mean: Number(negMean.toFixed(4)),
        margin,
        min_margin: fixture.min_margin,
        pair_count: fixture.pairs.length,
      };
      writeJsonAtomic(embeddingSmokePath(), report);
      res.json(report);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d2/propose", async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const isoWeek = assertIsoWeek(body.iso_week);
      const model = assertModelName(body.model);
      const probe = await probeOllamaTags(2500);
      if (!probe.reachable || !probe.host) {
        throw new ServiceUnavailableError(
          "embedding_unavailable",
          `Cannot propose topics without local Ollama embeddings (${probe.error ?? "unreachable"}). Run Ollama with "${model}" locally; no placeholder vectors are generated.`,
        );
      }
      if (probe.models.length > 0 && !isOllamaModelInstalled(probe.models, model)) {
        throw new ServiceUnavailableError(
          "embedding_model_missing",
          `Model "${model}" is not installed in Ollama. Installed models: ${probe.models.join(", ")}. Run: ollama pull ${model}`,
        );
      }
      const snapshot = loadSnapshot(snapshotsDir(), isoWeek);
      const { panel } = getPanel();
      const events = snapshotEventsToTopicInputs(snapshot, getSignals());
      const embedder = createOllamaEmbedder(model, probe.host, 180_000, { batchSize: 16 });
      try {
        const result = await proposeWeeklyTopics({
          poolPath: topicPoolPath(),
          snapshot,
          events,
          panel,
          embedder,
          cosineThreshold:
            body.cosine_threshold !== undefined
              ? assertFiniteNumber(body.cosine_threshold, "cosine_threshold", 0.1, 0.99)
              : PROVISIONAL_CLUSTER_COSINE_THRESHOLD,
        });
        res.json(result);
      } catch (embedErr) {
        if (
          embedErr instanceof Error &&
          /Ollama \/api\/embed (failed with HTTP 404|timed out)/i.test(embedErr.message)
        ) {
          throw new ServiceUnavailableError(
            "embedding_unavailable",
            formatOllamaEmbedError(embedErr, model, probe.models),
          );
        }
        throw embedErr;
      }
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d2/review", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const topicId = assertId(body.topic_id, "topic_id");
      const decision = assertNonEmptyString(body.decision, "decision", 20) as TopicReviewDecision;
      if (decision !== "approve" && decision !== "merge" && decision !== "reject") {
        throw new ClientInputError('decision must be "approve", "merge", or "reject".');
      }
      const reason = assertNonEmptyString(body.reason, "reason", 500);
      const reviewedBy = assertNonEmptyString(body.reviewed_by, "reviewed_by", 120);
      const mergedIntoTopicId =
        decision === "merge" ? assertId(body.merged_into_topic_id, "merged_into_topic_id") : undefined;

      const updated = reviewTopic({
        poolPath: topicPoolPath(),
        topicId,
        decision,
        reason,
        reviewedBy,
        mergedIntoTopicId,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d2",
        operation: `review_topic_${decision}`,
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind:
          decision === "approve"
            ? "human_approval"
            : decision === "reject"
              ? "human_rejection"
              : "human_edit",
        duration_ms: Date.now() - startedAt,
        target_id: updated.topic_id,
      });
      res.json({
        topic_id: updated.topic_id,
        status: updated.status,
        reviewed_by: updated.reviewed_by,
        reviewed_at: updated.reviewed_at,
        decision_reason: updated.decision_reason,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/d2/report", (_req, res) => {
    try {
      res.json(generateEightWeekReviewReport(topicPoolPath()));
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D3: Weekly Hypotheses ---
  router.get("/d3/hypotheses", (_req, res) => {
    try {
      const ledger = readHypothesisLedger(hypothesisLedgerPath());
      const report = generateEightWeekTrialReport({ ledgerPath: hypothesisLedgerPath() });
      const integrity =
        ledger.entries > 0 ? verifyHypothesisLedger(hypothesisLedgerPath()) : { valid: true, head: null, entries: 0, hypotheses: 0 };
      res.json({
        ledger_head: ledger.head,
        integrity,
        hypotheses: ledger.hypotheses,
        trial_report: report,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/generate", (req, res) => {
    try {
      const body = d3WriteBody(req.body);
      const triggerWeek = assertIsoWeek(body.trigger_week, "trigger_week");
      const targetWeek = assertIsoWeek(body.target_week, "target_week");
      const snapshot = loadSnapshot(snapshotsDir(), triggerWeek);
      const priorSnapshots = listSnapshots(snapshotsDir()).filter(
        (s) => s.iso_week < triggerWeek,
      );
      const approvedTopics = readTopicPoolLedger(topicPoolPath()).topics.filter(
        (t) => t.status === "approved",
      );
      const signals = getSignals();
      const snapshotIds = new Set(snapshot.included_signal_ids);
      const knownSignalMeta = new Map(
        signals.map((s) => {
          const meta = (s.metadata as Record<string, unknown> | undefined) ?? {};
          return [
            s.id,
            {
              data_origin: s.data_origin,
              oasios_generated: meta.oasios_generated === true,
              origin: typeof meta.origin === "string" ? meta.origin : undefined,
              source_url: s.source_url,
              source_name: s.source_name,
              ontology_status:
                typeof s.ontology_status === "string"
                  ? s.ontology_status
                  : typeof meta.ontology_status === "string"
                    ? meta.ontology_status
                    : undefined,
              review_status:
                typeof meta.review_status === "string" ? meta.review_status : undefined,
              source_review_status:
                typeof meta.source_review_status === "string"
                  ? meta.source_review_status
                  : undefined,
              collection_method:
                typeof meta.collection_method === "string"
                  ? meta.collection_method
                  : undefined,
              feed_id: resolveFeedId(s) ?? undefined,
              in_snapshot: snapshotIds.has(s.id),
            },
          ];
        }),
      );
      const result = generateWeeklyHypotheses({
        ledgerPath: hypothesisLedgerPath(),
        snapshot,
        priorSnapshots,
        targetWeek,
        approvedTopics,
        knownSignalMeta,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/edit", (req, res) => {
    try {
      const body = d3WriteBody(req.body);
      const parentId = assertId(body.parent_hypothesis_id, "parent_hypothesis_id");
      const editReason = assertNonEmptyString(body.edit_reason, "edit_reason", 500);
      const editedBy = assertNonEmptyString(body.edited_by, "edited_by", 120);
      const rawPatch = (body.patch ?? {}) as Record<string, unknown>;
      const patch: Parameters<typeof editHypothesis>[0]["patch"] = {};
      if (rawPatch.statement !== undefined) {
        patch.statement = assertNonEmptyString(rawPatch.statement, "patch.statement", 500);
      }
      if (rawPatch.metric !== undefined) {
        patch.metric = assertNonEmptyString(rawPatch.metric, "patch.metric", 120);
      }
      if (rawPatch.comparator !== undefined) {
        const comp = assertNonEmptyString(rawPatch.comparator, "patch.comparator", 16) as HypothesisComparator;
        if (![">", ">=", "<", "<=", "between"].includes(comp)) {
          throw new ClientInputError("Invalid comparator.");
        }
        patch.comparator = comp;
      }
      if (rawPatch.threshold !== undefined) {
        if (typeof rawPatch.threshold === "number" && Number.isFinite(rawPatch.threshold)) {
          patch.threshold = rawPatch.threshold;
        } else if (
          Array.isArray(rawPatch.threshold) &&
          rawPatch.threshold.length === 2 &&
          typeof rawPatch.threshold[0] === "number" &&
          typeof rawPatch.threshold[1] === "number"
        ) {
          patch.threshold = [rawPatch.threshold[0], rawPatch.threshold[1]];
        } else {
          throw new ClientInputError("patch.threshold must be a finite number or [min, max].");
        }
      }
      if (rawPatch.evidence_source !== undefined) {
        const es = assertNonEmptyString(rawPatch.evidence_source, "patch.evidence_source", 40) as HypothesisEvidenceSource;
        if (es !== "internal_snapshot" && es !== "external_primary_source") {
          throw new ClientInputError("Invalid evidence_source.");
        }
        patch.evidence_source = es;
      }
      if (rawPatch.source_kind !== undefined) {
        const sk = assertNonEmptyString(rawPatch.source_kind, "patch.source_kind", 40) as HypothesisSourceKind;
        if (sk !== "category" && sk !== "approved_topic" && sk !== "unusual_change") {
          throw new ClientInputError("Invalid source_kind.");
        }
        patch.source_kind = sk;
      }
      if (rawPatch.resolution_rule !== undefined) {
        patch.resolution_rule = assertNonEmptyString(rawPatch.resolution_rule, "patch.resolution_rule", 500);
      }

      const child = editHypothesis({
        ledgerPath: hypothesisLedgerPath(),
        parentHypothesisId: parentId,
        patch,
        editReason,
        editedBy,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "edit_hypothesis",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_edit",
        target_id: child.hypothesis_id,
      });
      res.json(child);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/approve", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = d3WriteBody(req.body);
      const hypothesisId = assertId(body.hypothesis_id, "hypothesis_id");
      const approvedBy = assertNonEmptyString(body.approved_by, "approved_by", 120);
      const reason = assertOptionalString(body.reason, "reason", 500);
      const approved = approveHypothesis({
        ledgerPath: hypothesisLedgerPath(),
        hypothesisId,
        approvedBy,
        reason,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "approve_hypothesis",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_approval",
        duration_ms: Date.now() - startedAt,
        target_id: hypothesisId,
      });
      res.json(approved);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/reject", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = d3WriteBody(req.body);
      const hypothesisId = assertId(body.hypothesis_id, "hypothesis_id");
      const rejectedBy = assertNonEmptyString(body.rejected_by, "rejected_by", 120);
      const reason = assertNonEmptyString(body.reason, "reason", 500);
      const rejected = rejectHypothesis({
        ledgerPath: hypothesisLedgerPath(),
        hypothesisId,
        rejectedBy,
        reason,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "reject_hypothesis",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_rejection",
        duration_ms: Date.now() - startedAt,
        target_id: hypothesisId,
      });
      res.json(rejected);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/expire", (req, res) => {
    const startedAt = Date.now();
    try {
      d3WriteBody(req.body);
      const expired = expireOverdueHypotheses({ ledgerPath: hypothesisLedgerPath() });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "expire_overdue_hypotheses",
        actor_kind: "automated",
        outcome: "completed",
        intervention_kind: "none_routine",
        duration_ms: Date.now() - startedAt,
      });
      res.json(expired);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/resolve", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = d3WriteBody(req.body);
      const hypothesisId = assertId(body.hypothesis_id, "hypothesis_id");
      const ledger = readHypothesisLedger(hypothesisLedgerPath());
      const rec = ledger.hypotheses.find((h) => h.hypothesis_id === hypothesisId);
      if (!rec) throw new ClientInputError(`Hypothesis "${hypothesisId}" not found.`);

      if (body.target_week !== undefined && assertIsoWeek(body.target_week, "target_week") !== rec.target_window.iso_week) {
        throw new ClientInputError("Outcome week must match the registered hypothesis target week.");
      }
      if (rec.evidence_source === "internal_snapshot") {
        const targetSnapshot = loadSnapshot(snapshotsDir(), rec.target_window.iso_week);
        const resolved = resolveHypothesis({
          ledgerPath: hypothesisLedgerPath(),
          hypothesisId,
          targetSnapshot,
        });
        recordExecutionEventSafe(executionLedgerPath(), {
          stage: "d3",
          operation: "resolve_hypothesis_internal",
          actor_kind: "automated",
          outcome: "completed",
          intervention_kind: "none_routine",
          duration_ms: Date.now() - startedAt,
          target_id: hypothesisId,
          artifact_sha256: targetSnapshot.snapshot_sha256,
        });
        res.json(resolved);
        return;
      }

      const outcome = assertNonEmptyString(body.outcome, "outcome", 30) as HypothesisResolutionOutcome;
      const evidenceRef = assertNonEmptyString(body.evidence_ref, "evidence_ref", 500);
      const resolvedBy = assertNonEmptyString(body.resolved_by, "resolved_by", 120);
      const resolutionNote = assertOptionalString(body.resolution_note, "resolution_note", 500);
      const observedValue =
        body.observed_value === undefined || body.observed_value === null || body.observed_value === ""
          ? null
          : assertFiniteNumber(body.observed_value, "observed_value");
      const resolved = resolveHypothesis({
        ledgerPath: hypothesisLedgerPath(),
        hypothesisId,
        observedExternal: outcome,
        observedValue,
        evidenceRef,
        resolvedBy,
        resolutionNote,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "resolve_hypothesis_external",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_resolution",
        duration_ms: Date.now() - startedAt,
        target_id: hypothesisId,
      });
      res.json(resolved);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d3/dispute", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = d3WriteBody(req.body);
      const hypothesisId = assertId(body.hypothesis_id, "hypothesis_id");
      const disputedBy = assertNonEmptyString(body.disputed_by, "disputed_by", 120);
      const disputeReason = assertNonEmptyString(body.dispute_reason, "dispute_reason", 500);
      const disputed = disputeHypothesis({
        ledgerPath: hypothesisLedgerPath(),
        hypothesisId,
        disputedBy,
        disputeReason,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d3",
        operation: "dispute_hypothesis",
        actor_kind: "human_reviewer",
        outcome: "completed",
        intervention_kind: "human_dispute",
        duration_ms: Date.now() - startedAt,
        target_id: hypothesisId,
      });
      res.json(disputed);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/d3/trial-report", (_req, res) => {
    try {
      res.json(generateEightWeekTrialReport({ ledgerPath: hypothesisLedgerPath() }));
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D4: Constrained Trend Analysis ---
  router.get("/d4/latest", (_req, res) => {
    try {
      const report = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
      const snaps = listSnapshots(snapshotsDir());
      res.json({
        report,
        hash_valid: report ? recomputeTrendReportSha256(report) === report.trend_sha256 : null,
        available_snapshots: snaps.length,
        complete_snapshots: snaps.filter((s) => s.completeness === "complete").length,
        min_comparable_weeks: MIN_COMPARABLE_WEEKS,
        min_advanced_weeks: MIN_ADVANCED_WEEKS,
        series: snaps.map((s) => ({
          iso_week: s.iso_week,
          completeness: s.completeness,
          eligible_event_count: s.eligible_event_count,
          raw_eligible_signal_count: s.raw_eligible_signal_count,
          core_sources_succeeded: s.core_sources_succeeded,
          core_sources_total: s.core_sources_total,
          by_category: s.by_category,
          panel_version: s.panel_version,
          classifier_version: s.classifier_version,
          dedup_version: s.dedup_version,
        })),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d4/analyze", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const metric = assertOptionalString(body.metric, "metric", 80) ?? "eligible_event_count";
      const includeAdvanced = body.include_advanced === true;
      const snaps = listSnapshots(snapshotsDir());
      const { panel } = getPanel();
      const signals = getSignals();
      const report = analyzeDvlTrends({
        snapshots: snaps,
        signals,
        panel,
        metric,
        includeAdvanced,
      });
      writeJsonAtomic(trendReportPath(), report);
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d4",
        operation: "analyze_trends",
        actor_kind: "human_operator",
        outcome: "completed",
        intervention_kind: "manual_trigger",
        duration_ms: Date.now() - startedAt,
        target_id: metric,
        artifact_sha256: report.trend_sha256,
      });
      res.json({
        report,
        hash_valid: true,
        saved_to: "data/dvl/trends-latest.json",
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d4/verify", (_req, res) => {
    try {
      const report = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
      if (!report) {
        res.status(404).json({ error: "No saved D4 trend report found. Run Analyze first." });
        return;
      }
      const recomputed = recomputeTrendReportSha256(report);
      res.json({
        valid: recomputed === report.trend_sha256,
        stored_sha256: report.trend_sha256,
        recomputed_sha256: recomputed,
        status: report.status,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- D5: trend_based Scenarios & Open Gates ---
  router.get("/d5/latest", (_req, res) => {
    try {
      const trendReport = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
      const { summary: benchmarkSummary, verification: benchmarkVerification } =
        loadVerifiedBenchmarkState();
      const family = readJsonIfExists<StoredTrendScenarioFamily>(trendScenariosPath());
      const { rules, rules_sha256 } = loadTrendMappingRules();
      res.json({
        family,
        rules_version: rules.mapping_rules_version,
        rules_sha256,
        protected_parameters: rules.protected_capability_parameters,
        rule_count: rules.rules.length,
        variant_multipliers: rules.variant_multipliers,
        rules: rules.rules,
        gate: trendReport
          ? evaluateD5Gate({
              trendReport,
              benchmarkSummary,
              benchmarkVerification,
              allowUnvalidatedWhatIf: false,
            })
          : {
              allowed: false,
              validation_gate_status: "blocked" as const,
              blockers: ["TREND_REPORT_INSUFFICIENT_DATA"],
              reasons: ["Run D4 Trend Analysis first to produce trends-latest.json."],
              benchmark_verification: benchmarkVerification,
            },
        benchmark_summary: benchmarkSummary,
        benchmark_verification: {
          valid: benchmarkVerification.valid,
          code: benchmarkVerification.code,
          reason: benchmarkVerification.reason,
          dataset_sha256: benchmarkVerification.dataset_sha256,
          report_sha256: benchmarkVerification.report_sha256,
          predictor_version: benchmarkVerification.predictor_version,
        },
        baseline_presets: CONTROLLED_PRESETS.map((p) => ({
          id: p.id,
          label: p.label,
          tagline: p.tagline,
          coverage_group: p.coverage_group,
        })),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d5/evaluate-gate", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const allowWhatIf = body.allow_unvalidated_what_if === true;
      const trendReport = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
      const { summary: benchmarkSummary, verification: benchmarkVerification } =
        loadVerifiedBenchmarkState();
      if (!trendReport) {
        recordExecutionEventSafe(executionLedgerPath(), {
          stage: "d5",
          operation: "evaluate_gate",
          actor_kind: "system_gate",
          outcome: "blocked",
          intervention_kind: "gate_blocked",
          duration_ms: Date.now() - startedAt,
          reason_code: "TREND_REPORT_INSUFFICIENT_DATA",
        });
        res.json({
          allowed: false,
          validation_gate_status: "blocked",
          blockers: ["TREND_REPORT_INSUFFICIENT_DATA"],
          reasons: ["Run D4 Trend Analysis first to produce trends-latest.json."],
          benchmark_verification: benchmarkVerification,
        });
        return;
      }
      const result = evaluateD5Gate({
        trendReport,
        benchmarkSummary,
        benchmarkVerification,
        allowUnvalidatedWhatIf: allowWhatIf,
      });
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d5",
        operation: "evaluate_gate",
        actor_kind: "system_gate",
        outcome: result.allowed ? "completed" : "blocked",
        intervention_kind: result.allowed ? "none_routine" : "gate_blocked",
        duration_ms: Date.now() - startedAt,
        reason_code: result.allowed ? null : (result.blockers[0] ?? "D5_GATE_BLOCKED"),
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/d5/generate", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const trendReport = readJsonIfExists<DvlTrendReportV1>(trendReportPath());
      if (!trendReport) {
        throw new ClientInputError("Run D4 Trend Analysis first to generate trends-latest.json.");
      }
      const presetId = assertOptionalString(body.baseline_preset_id, "baseline_preset_id", 80) ?? CONTROLLED_PRESETS[0].id;
      const preset = CONTROLLED_PRESETS.find((p) => p.id === presetId);
      if (!preset) {
        throw new ClientInputError(`Unknown baseline preset "${presetId}".`);
      }
      const randomSeed = Math.round(
        assertFiniteNumber(body.random_seed ?? 42, "random_seed", 0, 2_147_483_647),
      );
      const rawOntologyVersion = body.ontology_version;
      let ontologyVersion: "1.0" | "2.0";
      if (rawOntologyVersion === undefined || rawOntologyVersion === null || rawOntologyVersion === "") {
        ontologyVersion = "2.0";
      } else if (rawOntologyVersion === "1.0" || rawOntologyVersion === "2.0") {
        ontologyVersion = rawOntologyVersion;
      } else {
        throw new ClientInputError('Invalid ontology_version. Expected "1.0" or "2.0".');
      }
      const allowUnvalidatedWhatIf = body.allow_unvalidated_what_if === true;
      const horizonSteps =
        body.horizon_steps !== undefined
          ? Math.round(assertFiniteNumber(body.horizon_steps, "horizon_steps", 1, 52))
          : undefined;

      const { rules, rules_sha256 } = loadTrendMappingRules();
      const { summary: benchmarkSummary, verification: benchmarkVerification } =
        loadVerifiedBenchmarkState();
      const scenarios = generateTrendScenarioFamily({
        baselineParameters: JSON.parse(JSON.stringify(preset.parameters)) as ParameterConfig,
        randomSeed,
        trendReport,
        rules,
        rulesSha256: rules_sha256,
        ontologyVersion,
        benchmarkSummary,
        benchmarkVerification,
        allowUnvalidatedWhatIf,
        horizonSteps,
      });

      const stored: StoredTrendScenarioFamily = {
        schema_version: "dvl-trend-scenario-family-v1",
        generated_at: new Date().toISOString(),
        baseline_preset_id: preset.id,
        random_seed: randomSeed,
        ontology_version: ontologyVersion,
        validation_gate_status: scenarios[0]?.validation_gate_status ?? "unvalidated_what_if",
        source_trend_sha256: trendReport.trend_sha256,
        source_benchmark_sha256:
          scenarios[0]?.validation_gate_status === "validated"
            ? benchmarkVerification.dataset_sha256
            : null,
        scenarios,
      };
      writeJsonAtomic(trendScenariosPath(), stored);
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "d5",
        operation: "generate_scenarios",
        actor_kind: "human_operator",
        outcome: "completed",
        intervention_kind: "manual_trigger",
        duration_ms: Date.now() - startedAt,
        target_id: preset.id,
        artifact_sha256: trendReport.trend_sha256,
      });
      res.json({
        family: stored,
        saved_to: "data/dvl/trend-scenarios-latest.json",
      });
    } catch (err) {
      if (err instanceof D5GateError) {
        recordExecutionEventSafe(executionLedgerPath(), {
          stage: "d5",
          operation: "generate_scenarios",
          actor_kind: "system_gate",
          outcome: "blocked",
          intervention_kind: "gate_blocked",
          duration_ms: Date.now() - startedAt,
          reason_code: err.blockers[0] ?? err.code,
        });
      }
      sendError(res, err);
    }
  });

  router.post("/gates/direction-benchmark", (req, res) => {
    const startedAt = Date.now();
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!("dataset" in body) || body.dataset === null || body.dataset === undefined) {
        throw new ClientInputError(
          "Direction benchmark validation requires an oasios-direction-benchmark-v1 dataset artifact in `dataset`. Self-declared summary numbers are rejected.",
        );
      }
      const recordedBy = assertNonEmptyString(body.recorded_by, "recorded_by", 120);
      const notes = assertOptionalString(body.notes, "notes", 1000) ?? null;

      // Validate and normalize before scoring so only strict schema fields are written to disk.
      const parsed = validateDirectionBenchmarkDataset(body.dataset);
      if (!parsed.valid) {
        throw new ClientInputError(parsed.reason);
      }
      const verification = verifyDirectionBenchmarkArtifact({
        dataset: parsed.dataset,
        split: "heldout",
      });
      if (!verification.summary) {
        throw new ClientInputError(
          verification.reason ?? "Invalid oasios-direction-benchmark-v1 dataset artifact.",
        );
      }

      const summary: StoredDirectionBenchmarkSummary = {
        ...verification.summary,
        recorded_at: new Date().toISOString(),
        recorded_by: recordedBy,
        notes,
      };
      writeJsonAtomic(benchmarkDatasetPath(), parsed.dataset);
      writeJsonAtomic(benchmarkSummaryPath(), summary);
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "gate",
        operation: "upload_direction_benchmark",
        actor_kind: "human_reviewer",
        outcome: verification.valid ? "completed" : "blocked",
        intervention_kind: verification.valid ? "human_resolution" : "gate_blocked",
        duration_ms: Date.now() - startedAt,
        artifact_sha256: verification.dataset_sha256,
        reason_code: verification.valid ? null : verification.code,
      });
      res.json({
        summary,
        validation: {
          valid: verification.valid,
          code: verification.code,
          reason: verification.reason,
        },
        verification: {
          valid: verification.valid,
          code: verification.code,
          reason: verification.reason,
          dataset_sha256: verification.dataset_sha256,
          report_sha256: verification.report_sha256,
          predictor_version: verification.predictor_version,
        },
      });
    } catch (err) {
      recordExecutionEventSafe(executionLedgerPath(), {
        stage: "gate",
        operation: "upload_direction_benchmark",
        actor_kind: "system_gate",
        outcome: "blocked",
        intervention_kind: "gate_blocked",
        duration_ms: Date.now() - startedAt,
        reason_code: "DIRECTION_BENCHMARK_REJECTED",
      });
      sendError(res, err);
    }
  });

  router.delete("/gates/direction-benchmark", (_req, res) => {
    try {
      const summaryPath = benchmarkSummaryPath();
      const datasetPath = benchmarkDatasetPath();
      if (fs.existsSync(summaryPath)) fs.unlinkSync(summaryPath);
      if (fs.existsSync(datasetPath)) fs.unlinkSync(datasetPath);
      res.json({ cleared: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}

export function registerDvlRoutes(apiRouter: express.Router): void {
  apiRouter.use("/dvl", createDvlRouter());
}
