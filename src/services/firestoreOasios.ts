import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import type {
  CalibrationReport,
  ExperimentSummary,
  FeedSourceItem,
  ForesightScorecard,
  QuantitativeObservation,
  ScenarioItem,
  ScorecardStatus,
  SignalItem,
  SourceGovernanceOverride,
  ValidationRecord,
} from "../types";

export interface ParameterSetDoc {
  id: string;
  experiment_id: string;
  generation_method: string;
  random_seed: number | null;
  parameters: Record<string, unknown>;
  generation_metadata: Record<string, unknown>;
  created_at: string;
}

export interface WorkspaceSnapshot {
  experiments: ExperimentSummary[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  validationRecords: ValidationRecord[];
  signals: SignalItem[];
  feeds: FeedSourceItem[];
  quantitativeObservations: QuantitativeObservation[];
  foresightScorecards: ForesightScorecard[];
  calibrationReports: CalibrationReport[];
  sourceGovernanceOverrides: SourceGovernanceOverride[];
}

const MAX_BATCH_OPS = 380;

function trimStr(value: unknown, maxLen: number, fallback = ""): string {
  const s = typeof value === "string" ? value : fallback;
  return s.length <= maxLen ? s : s.slice(0, maxLen);
}

function clamp01(value: unknown, fallback = 0): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(1, n));
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return clean || `doc_${Date.now()}`;
}

function cleanJson<T>(val: T, fallback: T): T {
  try {
    return JSON.parse(JSON.stringify(val ?? fallback)) as T;
  } catch {
    return fallback;
  }
}

function sanitizeContentHash(sig: SignalItem): string {
  if (typeof sig.content_hash === "string" && sig.content_hash.length >= 8) {
    return sig.content_hash.slice(0, 64);
  }
  const base = `${sig.id}_${sig.title}`.replace(/[^a-zA-Z0-9_-]/g, "");
  return base.padEnd(16, "0").slice(0, 64);
}

function buildExperimentDoc(uid: string, exp: ExperimentSummary) {
  const createdAtIso = trimStr(exp.created_at, 64, new Date().toISOString());
  return {
    id: sanitizeId(exp.id),
    ownerId: uid,
    name: trimStr(exp.name, 200, "Experiment") || "Experiment",
    description: trimStr(exp.description ?? "", 2000),
    generation_method: exp.generation_method,
    status: exp.status === "failed" || exp.status === "pending" || exp.status === "running"
      ? exp.status
      : "completed",
    random_seed: typeof exp.random_seed === "number" ? Math.trunc(exp.random_seed) : 200,
    created_at: createdAtIso,
    completed_at: trimStr(exp.completed_at ?? "", 64),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildParameterSetDoc(uid: string, ps: ParameterSetDoc) {
  return {
    id: sanitizeId(ps.id),
    ownerId: uid,
    experiment_id: sanitizeId(ps.experiment_id),
    generation_method: ps.generation_method,
    random_seed: typeof ps.random_seed === "number" ? Math.trunc(ps.random_seed) : 200,
    parameters: cleanJson(ps.parameters, {}),
    generation_metadata: cleanJson(ps.generation_metadata, {}),
    created_at: trimStr(ps.created_at, 64, new Date().toISOString()),
    createdAt: serverTimestamp(),
  };
}

function buildScenarioDoc(uid: string, sc: ScenarioItem) {
  const linked = Array.isArray(sc.linked_signals)
    ? cleanJson(sc.linked_signals.slice(0, 20), [])
    : [];
  return {
    id: sanitizeId(sc.id),
    ownerId: uid,
    experiment_id: sanitizeId(sc.experiment_id),
    parameter_set_id: sanitizeId(sc.parameter_set_id),
    title: trimStr(sc.title, 300, "Untitled Scenario") || "Untitled Scenario",
    summary: trimStr(sc.summary ?? "", 4000),
    narrative: trimStr(sc.narrative ?? "", 20000),
    generation_method: sc.generation_method,
    model_name: trimStr(sc.model_name ?? "deterministic", 128),
    prompt_version: trimStr(sc.prompt_version ?? "v1.1", 32),
    random_seed: typeof sc.random_seed === "number" ? Math.trunc(sc.random_seed) : 200,
    status: sc.status === "rejected" ? "rejected" : "validated",
    structured_data: cleanJson(sc.structured_data, {}),
    assembled_data: cleanJson(sc.assembled_data, {} as ScenarioItem["assembled_data"]),
    linked_signals: linked,
    created_at: trimStr(sc.created_at, 64, new Date().toISOString()),
    createdAt: serverTimestamp(),
  };
}

function buildValidationDoc(
  uid: string,
  vr: ValidationRecord,
  fallbackExperimentId: string
) {
  const stage =
    vr.validation_stage === "structural" ||
    vr.validation_stage === "semantic" ||
    vr.validation_stage === "consistency"
      ? vr.validation_stage
      : "structural";
  return {
    id: sanitizeId(vr.id),
    ownerId: uid,
    experiment_id: sanitizeId(vr.experiment_id || fallbackExperimentId),
    scenario_id: sanitizeId(vr.scenario_id),
    validation_stage: stage,
    validator_name: trimStr(vr.validator_name, 128, "Validator"),
    passed: Boolean(vr.passed),
    errors: Array.isArray(vr.errors) ? cleanJson(vr.errors.slice(0, 20), []) : [],
    warnings: Array.isArray(vr.warnings) ? cleanJson(vr.warnings.slice(0, 20), []) : [],
    correction_iteration:
      typeof vr.correction_iteration === "number"
        ? Math.trunc(vr.correction_iteration)
        : 0,
    ...(vr.execution_metadata && typeof vr.execution_metadata === "object"
      ? { execution_metadata: cleanJson(vr.execution_metadata, {}) }
      : {}),
    created_at: trimStr(vr.created_at ?? new Date().toISOString(), 64),
    createdAt: serverTimestamp(),
  };
}

function buildSignalDoc(uid: string, sig: SignalItem) {
  return {
    id: sanitizeId(sig.id),
    ownerId: uid,
    title: trimStr(sig.title, 400, "Untitled Signal") || "Untitled Signal",
    description: trimStr(sig.description ?? sig.content.slice(0, 240), 600),
    source_name: trimStr(sig.source_name, 128, "manual_feed") || "manual_feed",
    source_url: trimStr(sig.source_url ?? "", 1000),
    publication_date: trimStr(sig.publication_date ?? "", 32),
    signal_type: trimStr(sig.signal_type ?? "feed_article", 64),
    classification: trimStr(sig.classification ?? "general_weak_signal", 64),
    relevance_score: clamp01(sig.relevance_score, 0.3),
    confidence_score: clamp01(sig.confidence_score, 0.5),
    content: trimStr(sig.content ?? sig.title, 8000),
    content_hash: sanitizeContentHash(sig),
    metadata: cleanJson(sig.metadata ?? {}, {}),
    createdAt: serverTimestamp(),
  };
}

function buildFeedDoc(uid: string, feed: FeedSourceItem) {
  const url = trimStr(feed.url, 1000, "https://example.org/feed.xml");
  return {
    id: sanitizeId(feed.id),
    ownerId: uid,
    name: trimStr(feed.name, 200, "Feed") || "Feed",
    category: feed.category,
    kind: feed.kind,
    url: url.length >= 8 ? url : "https://example.org/feed.xml",
    description: trimStr(feed.description ?? "", 600),
    enabled: Boolean(feed.enabled),
    builtin: Boolean(feed.builtin),
    last_synced_at: trimStr(feed.last_synced_at ?? "", 64),
    last_status: feed.last_status ?? "idle",
    last_error: trimStr(feed.last_error ?? "", 500),
    last_fetched_count: Math.max(0, Math.trunc(feed.last_fetched_count ?? 0)),
    last_ingested_count: Math.max(0, Math.trunc(feed.last_ingested_count ?? 0)),
    last_duplicate_count: Math.max(0, Math.trunc(feed.last_duplicate_count ?? 0)),
    updatedAt: serverTimestamp(),
  };
}

function buildObservationDoc(uid: string, obs: QuantitativeObservation) {
  const dataOrigin =
    obs.data_origin === "illustrative_seed"
      ? "illustrative_seed"
      : "verified_external";
  return {
    id: sanitizeId(obs.id),
    ownerId: uid,
    indicator_id: obs.indicator_id,
    observed_date: trimStr(obs.observed_date, 32, new Date().toISOString().slice(0, 10)),
    value: typeof obs.value === "number" && Number.isFinite(obs.value) ? obs.value : 0,
    unit: trimStr(obs.unit, 64, "units") || "units",
    source_name: trimStr(obs.source_name, 200, "Manual Entry") || "Manual Entry",
    source_url: trimStr(obs.source_url ?? "", 1000),
    note: trimStr(obs.note ?? "", 600),
    data_origin: dataOrigin,
    created_at: trimStr(obs.created_at, 64, new Date().toISOString()),
    createdAt: serverTimestamp(),
  };
}

function buildScorecardDoc(uid: string, sc: ForesightScorecard) {
  const prob = Math.max(0.01, Math.min(0.99, Number(sc.forecast_prob) || 0.5));
  const nowIso = new Date().toISOString();
  const enteredAt = trimStr(sc.entered_at ?? nowIso, 64, nowIso);
  const targetDate = trimStr(sc.target_date, 32, nowIso.slice(0, 10));
  const eligibleProspective = enteredAt.slice(0, 10) < targetDate.slice(0, 10);
  const origin =
    sc.forecast_origin === "imported"
      ? "imported"
      : sc.forecast_origin === "retrospective" || Boolean(sc.is_backfill) || !eligibleProspective
      ? "retrospective"
      : "prospective";
  return {
    id: sanitizeId(sc.id),
    ownerId: uid,
    question: trimStr(sc.question, 600, "Untitled foresight question"),
    domain: trimStr(sc.domain, 64, "alignment") || "alignment",
    issued_date: trimStr(sc.issued_date, 32, nowIso.slice(0, 10)),
    target_date: targetDate,
    forecast_prob: prob,
    status: sc.status,
    resolution_note: trimStr(sc.resolution_note ?? "", 600),
    entered_at: enteredAt,
    forecast_origin: origin,
    evidence_ref: sc.evidence_ref ? trimStr(sc.evidence_ref, 500) : null,
    brier_score: typeof sc.brier_score === "number" ? sc.brier_score : null,
    created_at: trimStr(sc.created_at, 64, nowIso),
    updated_at: trimStr(sc.updated_at, 64, nowIso),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function commitSetOpsChunked(
  ops: Array<{ ref: DocumentReference; data: Record<string, unknown> }>,
  operationPath: string
): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const slice = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(item.ref, item.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, operationPath);
    }
  }
}

function computeExperimentCounts(
  experiments: ExperimentSummary[],
  parameterSets: ParameterSetDoc[],
  scenarios: ScenarioItem[]
): ExperimentSummary[] {
  return [...experiments]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((exp) => {
      const expScenarios = scenarios.filter((s) => s.experiment_id === exp.id);
      const expParamCount = parameterSets.filter(
        (p) => p.experiment_id === exp.id
      ).length;
      return {
        ...exp,
        counts: {
          parameter_sets: expParamCount,
          scenarios_total: expScenarios.length,
          scenarios_validated: expScenarios.filter((s) => s.status === "validated")
            .length,
          scenarios_rejected: expScenarios.filter((s) => s.status === "rejected")
            .length,
        },
      };
    });
}

async function fetchCollectionBounded<T>(
  uid: string,
  colName: string,
  maxDocs = 400
): Promise<T[]> {
  const path = `users/${uid}/${colName}`;
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", uid, colName),
        where("ownerId", "==", uid),
        limit(maxDocs)
      )
    );
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadOrBootstrapWorkspace(
  uid: string
): Promise<WorkspaceSnapshot> {
  const bootstrapPath = `users/${uid}/meta/bootstrap`;
  const bootstrapRef = doc(db, "users", uid, "meta", "bootstrap");

  let bootstrapSnap;
  try {
    bootstrapSnap = await getDoc(bootstrapRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, bootstrapPath);
  }

  const defaultsRes = await fetch("/api/pipeline/bootstrap-defaults");
  const defaults = (defaultsRes.ok
    ? await defaultsRes.json()
      : {
          experiments: [],
          parameterSets: [],
          scenarios: [],
          validationRecords: [],
          signals: [],
          feeds: [],
          calibrationReports: [],
          quantitativeObservations: [],
          foresightScorecards: [],
        }) as WorkspaceSnapshot;

  if (!bootstrapSnap.exists()) {
    // Seed strictly in dependency order so existsAfter rules always pass
    const scExpMap = new Map(
      defaults.scenarios.map((s) => [s.id, s.experiment_id])
    );

    const phase1Ops: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [
      {
        ref: bootstrapRef,
        data: {
          ownerId: uid,
          initialized: true,
          createdAt: serverTimestamp(),
        },
      },
      ...defaults.experiments.map((exp) => ({
        ref: doc(db, "users", uid, "experiments", sanitizeId(exp.id)),
        data: buildExperimentDoc(uid, exp),
      })),
      ...defaults.signals.map((sig) => ({
        ref: doc(db, "users", uid, "signals", sanitizeId(sig.id)),
        data: buildSignalDoc(uid, sig),
      })),
      ...defaults.feeds.map((feed) => ({
        ref: doc(db, "users", uid, "feeds", sanitizeId(feed.id)),
        data: buildFeedDoc(uid, feed),
      })),
    ];
    await commitSetOpsChunked(phase1Ops, `users/${uid}/bootstrap-phase1`);

    await commitSetOpsChunked(
      defaults.parameterSets.map((ps) => ({
        ref: doc(db, "users", uid, "parameterSets", sanitizeId(ps.id)),
        data: buildParameterSetDoc(uid, ps),
      })),
      `users/${uid}/parameterSets`
    );

    await commitSetOpsChunked(
      defaults.scenarios.map((sc) => ({
        ref: doc(db, "users", uid, "scenarios", sanitizeId(sc.id)),
        data: buildScenarioDoc(uid, sc),
      })),
      `users/${uid}/scenarios`
    );

    await commitSetOpsChunked(
      defaults.validationRecords.map((vr) => ({
        ref: doc(db, "users", uid, "validationRecords", sanitizeId(vr.id)),
        data: buildValidationDoc(
          uid,
          vr,
          scExpMap.get(vr.scenario_id) ?? defaults.experiments[0]?.id ?? "exp"
        ),
      })),
      `users/${uid}/validationRecords`
    );

    if (Array.isArray(defaults.quantitativeObservations) && defaults.quantitativeObservations.length > 0) {
      await commitSetOpsChunked(
        defaults.quantitativeObservations.slice(0, 20).map((obs) => ({
          ref: doc(db, "users", uid, "empiricalObservations", sanitizeId(obs.id)),
          data: buildObservationDoc(uid, obs),
        })),
        `users/${uid}/empiricalObservations`
      );
    }

    if (Array.isArray(defaults.foresightScorecards) && defaults.foresightScorecards.length > 0) {
      await commitSetOpsChunked(
        defaults.foresightScorecards.slice(0, 20).map((sc) => ({
          ref: doc(db, "users", uid, "scorecards", sanitizeId(sc.id)),
          data: buildScorecardDoc(uid, sc),
        })),
        `users/${uid}/scorecards`
      );
    }
  }

  const [
    experimentsRaw,
    parameterSets,
    scenariosRaw,
    validationRecords,
    signalsRaw,
    feeds,
    observationsRaw,
    scorecardsRaw,
    sourceGovernanceOverrides,
  ] = await Promise.all([
    fetchCollectionBounded<ExperimentSummary>(uid, "experiments"),
    fetchCollectionBounded<ParameterSetDoc>(uid, "parameterSets"),
    fetchCollectionBounded<ScenarioItem>(uid, "scenarios"),
    fetchCollectionBounded<ValidationRecord>(uid, "validationRecords", 2000),
    fetchCollectionBounded<SignalItem>(uid, "signals", 500),
    fetchCollectionBounded<FeedSourceItem>(uid, "feeds", 100),
    fetchCollectionBounded<QuantitativeObservation>(uid, "empiricalObservations", 400),
    fetchCollectionBounded<ForesightScorecard>(uid, "scorecards", 300),
    fetchCollectionBounded<SourceGovernanceOverride>(uid, "sourceGovernance", 200),
  ]);

  // Only seed missing built-in feeds if the workspace has no feed documents yet
  // (avoids resurrecting preset feeds that the user explicitly deleted).
  if (feeds.length === 0 && defaults.feeds.length > 0) {
    await commitSetOpsChunked(
      defaults.feeds.map((f) => ({
        ref: doc(db, "users", uid, "feeds", sanitizeId(f.id)),
        data: buildFeedDoc(uid, f),
      })),
      `users/${uid}/feeds`
    );
    feeds.push(...defaults.feeds);
  }

  const scenarios = [...scenariosRaw].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
  const signals = [...signalsRaw].sort(
    (a, b) => b.relevance_score - a.relevance_score
  );
  const experiments = computeExperimentCounts(
    experimentsRaw,
    parameterSets,
    scenarios
  );
  const quantitativeObservations = [...observationsRaw].sort((a, b) =>
    b.observed_date.localeCompare(a.observed_date)
  );
  const foresightScorecards = [...scorecardsRaw].sort((a, b) =>
    b.issued_date.localeCompare(a.issued_date)
  );

  return {
    experiments,
    parameterSets,
    scenarios,
    validationRecords,
    signals,
    feeds,
    quantitativeObservations,
    foresightScorecards,
    calibrationReports: defaults.calibrationReports ?? [],
    sourceGovernanceOverrides,
  };
}

export async function saveExperimentExecution(
  uid: string,
  payload: {
    experiment: ExperimentSummary;
    parameterSets: ParameterSetDoc[];
    scenarios: ScenarioItem[];
    validationRecords: ValidationRecord[];
    isNewExperiment: boolean;
  }
): Promise<void> {
  const { experiment, parameterSets, scenarios, validationRecords, isNewExperiment } =
    payload;
  const expId = sanitizeId(experiment.id);

  // Use dependency-safe writes: create experiment (only when new!), parameterSets, scenarios, validationRecords
  if (isNewExperiment) {
    await commitSetOpsChunked(
      [
        {
          ref: doc(db, "users", uid, "experiments", expId),
          data: buildExperimentDoc(uid, experiment),
        },
      ],
      `users/${uid}/experiments/${expId}`
    );
  }

  await commitSetOpsChunked(
    parameterSets.map((ps) => ({
      ref: doc(db, "users", uid, "parameterSets", sanitizeId(ps.id)),
      data: buildParameterSetDoc(uid, ps),
    })),
    `users/${uid}/parameterSets`
  );

  await commitSetOpsChunked(
    scenarios.map((sc) => ({
      ref: doc(db, "users", uid, "scenarios", sanitizeId(sc.id)),
      data: buildScenarioDoc(uid, sc),
    })),
    `users/${uid}/scenarios`
  );

  await commitSetOpsChunked(
    validationRecords.map((vr) => ({
      ref: doc(db, "users", uid, "validationRecords", sanitizeId(vr.id)),
      data: buildValidationDoc(uid, vr, expId),
    })),
    `users/${uid}/validationRecords`
  );
}

export async function deleteExperimentCascade(
  uid: string,
  experimentId: string,
  ids: {
    parameterSetIds: string[];
    scenarioIds: string[];
    validationIds: string[];
  }
): Promise<void> {
  const refs: DocumentReference[] = [
    ...ids.validationIds.map((id) =>
      doc(db, "users", uid, "validationRecords", sanitizeId(id))
    ),
    ...ids.scenarioIds.map((id) =>
      doc(db, "users", uid, "scenarios", sanitizeId(id))
    ),
    ...ids.parameterSetIds.map((id) =>
      doc(db, "users", uid, "parameterSets", sanitizeId(id))
    ),
    doc(db, "users", uid, "experiments", sanitizeId(experimentId)),
  ];

  for (let i = 0; i < refs.length; i += MAX_BATCH_OPS) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + MAX_BATCH_OPS)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/experiments/${experimentId}`);
    }
  }
}

export async function saveNewSignals(
  uid: string,
  candidateSignals: SignalItem[],
  existingSignals: SignalItem[]
): Promise<{
  ingested: SignalItem[];
  duplicates: number;
}> {
  const seenHashes = new Set(
    existingSignals.map((s) => sanitizeContentHash(s))
  );
  const unique: SignalItem[] = [];
  let duplicates = 0;

  for (const sig of candidateSignals) {
    const hash = sanitizeContentHash(sig);
    if (seenHashes.has(hash)) {
      duplicates += 1;
      continue;
    }
    seenHashes.add(hash);
    unique.push(sig);
  }

  if (unique.length > 0) {
    await commitSetOpsChunked(
      unique.map((sig) => ({
        ref: doc(db, "users", uid, "signals", sanitizeId(sig.id)),
        data: buildSignalDoc(uid, sig),
      })),
      `users/${uid}/signals`
    );
  }

  return { ingested: unique, duplicates };
}

export async function upsertSyncedFeeds(
  uid: string,
  updatedFeeds: FeedSourceItem[],
  existingFeedIds: Set<string>
): Promise<void> {
  const toCreate: FeedSourceItem[] = [];
  const toUpdate: FeedSourceItem[] = [];

  for (const feed of updatedFeeds) {
    if (existingFeedIds.has(feed.id)) {
      toUpdate.push(feed);
    } else {
      toCreate.push(feed);
    }
  }

  if (toCreate.length > 0) {
    await commitSetOpsChunked(
      toCreate.map((f) => ({
        ref: doc(db, "users", uid, "feeds", sanitizeId(f.id)),
        data: buildFeedDoc(uid, f),
      })),
      `users/${uid}/feeds`
    );
  }

  for (const feed of toUpdate) {
    const feedId = sanitizeId(feed.id);
    const ref = doc(db, "users", uid, "feeds", feedId);
    try {
      await updateDoc(ref, {
        enabled: Boolean(feed.enabled),
        last_synced_at: trimStr(feed.last_synced_at ?? "", 64),
        last_status: feed.last_status ?? "idle",
        last_error: trimStr(feed.last_error ?? "", 500),
        last_fetched_count: Math.max(0, Math.trunc(feed.last_fetched_count ?? 0)),
        last_ingested_count: Math.max(0, Math.trunc(feed.last_ingested_count ?? 0)),
        last_duplicate_count: Math.max(0, Math.trunc(feed.last_duplicate_count ?? 0)),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds/${feedId}`);
    }
  }
}

export async function updateFeedEnabledDoc(
  uid: string,
  feedId: string,
  enabled: boolean
): Promise<void> {
  const safeId = sanitizeId(feedId);
  const ref = doc(db, "users", uid, "feeds", safeId);
  try {
    await updateDoc(ref, {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function updateFeedCategoryDoc(
  uid: string,
  feedId: string,
  category: FeedSourceItem["category"]
): Promise<void> {
  const safeId = sanitizeId(feedId);
  const ref = doc(db, "users", uid, "feeds", safeId);
  try {
    await updateDoc(ref, {
      category,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function deleteCustomFeedDoc(
  uid: string,
  feedId: string
): Promise<void> {
  const safeId = sanitizeId(feedId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "feeds", safeId));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function saveQuantitativeObservationDoc(
  uid: string,
  obs: QuantitativeObservation
): Promise<void> {
  const safeId = sanitizeId(obs.id);
  await commitSetOpsChunked(
    [
      {
        ref: doc(db, "users", uid, "empiricalObservations", safeId),
        data: buildObservationDoc(uid, obs),
      },
    ],
    `users/${uid}/empiricalObservations/${safeId}`
  );
}

export async function deleteQuantitativeObservationDoc(
  uid: string,
  observationId: string
): Promise<void> {
  const safeId = sanitizeId(observationId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "empiricalObservations", safeId));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `users/${uid}/empiricalObservations/${safeId}`
    );
  }
}

export async function saveForesightScorecardDoc(
  uid: string,
  card: ForesightScorecard
): Promise<void> {
  const safeId = sanitizeId(card.id);
  await commitSetOpsChunked(
    [
      {
        ref: doc(db, "users", uid, "scorecards", safeId),
        data: buildScorecardDoc(uid, card),
      },
    ],
    `users/${uid}/scorecards/${safeId}`
  );
}

export async function updateForesightScorecardDoc(
  uid: string,
  scorecardId: string,
  patch: {
    status: ScorecardStatus;
    resolution_note: string | null;
    brier_score: number | null;
    updated_at: string;
  }
): Promise<void> {
  const safeId = sanitizeId(scorecardId);
  const ref = doc(db, "users", uid, "scorecards", safeId);
  try {
    await updateDoc(ref, {
      status: patch.status,
      resolution_note: trimStr(patch.resolution_note ?? "", 600),
      brier_score: patch.brier_score,
      updated_at: trimStr(patch.updated_at, 64, new Date().toISOString()),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/scorecards/${safeId}`);
  }
}

export async function deleteForesightScorecardDoc(
  uid: string,
  scorecardId: string
): Promise<void> {
  const safeId = sanitizeId(scorecardId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "scorecards", safeId));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/scorecards/${safeId}`);
  }
}

export async function saveSourceGovernanceOverrideDoc(
  uid: string,
  override: SourceGovernanceOverride
): Promise<void> {
  const safeSlug = sanitizeId(
    override.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
  );
  const payload: Record<string, unknown> = {
    slug: safeSlug,
    ownerId: uid,
    review_status: override.review_status,
    verified_at: trimStr(override.verified_at ?? new Date().toISOString(), 64),
    updatedAt: serverTimestamp(),
  };
  if (typeof override.display_name === "string" && override.display_name.trim()) {
    payload.display_name = trimStr(override.display_name.trim(), 160);
  }
  if (typeof override.license_terms === "string" && override.license_terms.trim()) {
    payload.license_terms = trimStr(override.license_terms.trim(), 240);
  }
  if (typeof override.independence_group === "string" && override.independence_group.trim()) {
    payload.independence_group = trimStr(
      override.independence_group
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, ""),
      120
    );
  }
  if (typeof override.editorial_note === "string" && override.editorial_note.trim()) {
    payload.editorial_note = trimStr(override.editorial_note.trim(), 500);
  }
  await commitSetOpsChunked(
    [{ ref: doc(db, "users", uid, "sourceGovernance", safeSlug), data: payload }],
    `users/${uid}/sourceGovernance/${safeSlug}`
  );
}

export async function deleteSourceGovernanceOverrideDoc(
  uid: string,
  slug: string
): Promise<void> {
  const safeSlug = sanitizeId(
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
  );
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "sourceGovernance", safeSlug));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/sourceGovernance/${safeSlug}`);
  }
}

export async function mergeDatabaseAdditionsToFirestore(
  uid: string,
  additions: {
    experiments: ExperimentSummary[];
    parameterSets: ParameterSetDoc[];
    scenarios: ScenarioItem[];
    validationRecords: ValidationRecord[];
    signals: SignalItem[];
  }
): Promise<void> {
  // Phase 1: root documents (signals & experiments)
  if (additions.signals.length > 0) {
    await commitSetOpsChunked(
      additions.signals.map((sig) => ({
        ref: doc(db, "users", uid, "signals", sanitizeId(sig.id)),
        data: buildSignalDoc(uid, sig),
      })),
      `users/${uid}/signals`
    );
  }

  if (additions.experiments.length > 0) {
    await commitSetOpsChunked(
      additions.experiments.map((exp) => ({
        ref: doc(db, "users", uid, "experiments", sanitizeId(exp.id)),
        data: buildExperimentDoc(uid, exp),
      })),
      `users/${uid}/experiments`
    );
  }

  // Phase 2: parameterSets (require experiment_id via existsAfter)
  if (additions.parameterSets.length > 0) {
    await commitSetOpsChunked(
      additions.parameterSets.map((ps) => ({
        ref: doc(db, "users", uid, "parameterSets", sanitizeId(ps.id)),
        data: buildParameterSetDoc(uid, ps),
      })),
      `users/${uid}/parameterSets`
    );
  }

  // Phase 3: scenarios (require experiment_id & parameter_set_id)
  const scenarioExpMap = new Map<string, string>();
  for (const sc of additions.scenarios) {
    scenarioExpMap.set(sc.id, sc.experiment_id);
  }

  if (additions.scenarios.length > 0) {
    await commitSetOpsChunked(
      additions.scenarios.map((sc) => ({
        ref: doc(db, "users", uid, "scenarios", sanitizeId(sc.id)),
        data: buildScenarioDoc(uid, sc),
      })),
      `users/${uid}/scenarios`
    );
  }

  // Phase 4: validationRecords (require scenario_id)
  if (additions.validationRecords.length > 0) {
    await commitSetOpsChunked(
      additions.validationRecords.map((vr) => {
        const expId = vr.experiment_id || scenarioExpMap.get(vr.scenario_id) || "exp_imported";
        return {
          ref: doc(db, "users", uid, "validationRecords", sanitizeId(vr.id)),
          data: buildValidationDoc(uid, vr, expId),
        };
      }),
      `users/${uid}/validationRecords`
    );
  }
}


