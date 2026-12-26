import { isFirestoreQuotaError } from "./firestoreQuota";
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
import firebaseConfig from "../../firebase-applet-config.json";
import { db, handleFirestoreError, OperationType } from "../firebase";
import {
  emitStorageNotice,
  isLocalFirstMode,
  mutateLocalWorkspace,
  readLocalWorkspace,
  setStorageMode,
  writeLocalWorkspace,
} from "./localWorkspaceStore";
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
    obs.data_origin === "verified_external"
      ? "verified_external"
      : "illustrative_seed";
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

function buildQuotaUpgradeUrl(): string {
  return `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
}

function handleQuotaFallback(err: unknown, contextLabel: string): void {
  const msg = err instanceof Error ? err.message : String(err);
  const isFreeTierMetric = /free daily .* \(free tier database\)/i.test(msg);
  setStorageMode("local");
  emitStorageNotice({
    level: "warning",
    message: `Firestore daily quota appears reached during ${contextLabel}. Switched to Local-First mode—your data is safely saved in this browser. Firestore free-tier quota resets daily at midnight Pacific.`,
    ...(isFreeTierMetric ? { upgradeUrl: buildQuotaUpgradeUrl() } : {}),
  });
}

function normalizeSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  const scenarios = [...(snapshot.scenarios ?? [])].sort((a, b) =>
    (b.created_at ?? "").localeCompare(a.created_at ?? "")
  );
  const signals = [...(snapshot.signals ?? [])].sort(
    (a, b) => (b.relevance_score ?? 0) - (a.relevance_score ?? 0)
  );
  const parameterSets = [...(snapshot.parameterSets ?? [])];
  const experiments = computeExperimentCounts(
    snapshot.experiments ?? [],
    parameterSets,
    scenarios
  );
  const quantitativeObservations = [
    ...(snapshot.quantitativeObservations ?? []),
  ].sort((a, b) => (b.observed_date ?? "").localeCompare(a.observed_date ?? ""));
  const foresightScorecards = [...(snapshot.foresightScorecards ?? [])].sort(
    (a, b) => (b.issued_date ?? "").localeCompare(a.issued_date ?? "")
  );
  return {
    experiments,
    parameterSets,
    scenarios,
    validationRecords: [...(snapshot.validationRecords ?? [])],
    signals,
    feeds: [...(snapshot.feeds ?? [])],
    quantitativeObservations,
    foresightScorecards,
    calibrationReports: [...(snapshot.calibrationReports ?? [])],
    sourceGovernanceOverrides: [...(snapshot.sourceGovernanceOverrides ?? [])],
  };
}

function normalizeSourceGovernanceSlug(raw: string): string {
  return sanitizeId(
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
  );
}

async function fetchBootstrapDefaults(): Promise<WorkspaceSnapshot> {
  const defaultsRes = await fetch("/api/pipeline/bootstrap-defaults");
  if (!defaultsRes.ok) {
    return {
      experiments: [],
      parameterSets: [],
      scenarios: [],
      validationRecords: [],
      signals: [],
      feeds: [],
      calibrationReports: [],
      quantitativeObservations: [],
      foresightScorecards: [],
      sourceGovernanceOverrides: [],
    };
  }
  const raw = (await defaultsRes.json()) as Partial<WorkspaceSnapshot>;
  return normalizeSnapshot({
    experiments: raw.experiments ?? [],
    parameterSets: raw.parameterSets ?? [],
    scenarios: raw.scenarios ?? [],
    validationRecords: raw.validationRecords ?? [],
    signals: raw.signals ?? [],
    feeds: raw.feeds ?? [],
    calibrationReports: raw.calibrationReports ?? [],
    quantitativeObservations: raw.quantitativeObservations ?? [],
    foresightScorecards: raw.foresightScorecards ?? [],
    sourceGovernanceOverrides: raw.sourceGovernanceOverrides ?? [],
  });
}

async function loadFromFirestoreInternal(
  uid: string,
  options?: { includeSignals?: boolean; maxSignals?: number }
): Promise<WorkspaceSnapshot> {
  const includeSignals = options?.includeSignals === true;
  const maxSignals = Math.max(1, Math.min(500, Math.trunc(options?.maxSignals ?? 500)));
  const bootstrapPath = `users/${uid}/meta/bootstrap`;
  const bootstrapRef = doc(db, "users", uid, "meta", "bootstrap");

  let bootstrapSnap;
  try {
    bootstrapSnap = await getDoc(bootstrapRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, bootstrapPath);
  }

  const defaults = await fetchBootstrapDefaults();

  if (!bootstrapSnap.exists()) {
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
      ...(includeSignals
        ? defaults.signals.map((sig) => ({
            ref: doc(db, "users", uid, "signals", sanitizeId(sig.id)),
            data: buildSignalDoc(uid, sig),
          }))
        : []),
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

    if (defaults.quantitativeObservations.length > 0) {
      await commitSetOpsChunked(
        defaults.quantitativeObservations.slice(0, 20).map((obs) => ({
          ref: doc(db, "users", uid, "empiricalObservations", sanitizeId(obs.id)),
          data: buildObservationDoc(uid, obs),
        })),
        `users/${uid}/empiricalObservations`
      );
    }

    if (defaults.foresightScorecards.length > 0) {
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
    includeSignals
      ? fetchCollectionBounded<SignalItem>(uid, "signals", maxSignals)
      : Promise.resolve<SignalItem[]>([]),
    fetchCollectionBounded<FeedSourceItem>(uid, "feeds", 100),
    fetchCollectionBounded<QuantitativeObservation>(uid, "empiricalObservations", 400),
    fetchCollectionBounded<ForesightScorecard>(uid, "scorecards", 300),
    fetchCollectionBounded<SourceGovernanceOverride>(uid, "sourceGovernance", 200),
  ]);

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

  return normalizeSnapshot({
    experiments: experimentsRaw,
    parameterSets,
    scenarios: scenariosRaw,
    validationRecords,
    signals: signalsRaw,
    feeds,
    quantitativeObservations: observationsRaw,
    foresightScorecards: scorecardsRaw,
    calibrationReports: defaults.calibrationReports ?? [],
    sourceGovernanceOverrides,
  });
}

async function fetchExistingDocIds(
  uid: string,
  colName: string,
  maxDocs = 2000
): Promise<Set<string>> {
  const path = `users/${uid}/${colName}`;
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", uid, colName),
        where("ownerId", "==", uid),
        limit(maxDocs)
      )
    );
    return new Set(snap.docs.map((d) => d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadOrBootstrapWorkspace(
  uid: string,
  options?: { forceCloud?: boolean }
): Promise<WorkspaceSnapshot> {
  const local = await readLocalWorkspace(uid);

  // Local-First policy: serve from browser storage without hitting Firestore.
  if (local && !options?.forceCloud) {
    return normalizeSnapshot(local.snapshot);
  }

  if (isLocalFirstMode() && !options?.forceCloud) {
    const defaults = await fetchBootstrapDefaults();
    await writeLocalWorkspace(uid, defaults, {
      pendingCloudSync: false,
      lastCloudSyncAt: null,
    });
    return defaults;
  }

  try {
    const cloudSnapshot = await loadFromFirestoreInternal(uid);
    const mergedSnapshot =
      cloudSnapshot.signals.length === 0 && local?.snapshot?.signals?.length
        ? normalizeSnapshot({ ...cloudSnapshot, signals: local.snapshot.signals })
        : cloudSnapshot;
    await writeLocalWorkspace(uid, mergedSnapshot, {
      pendingCloudSync: false,
      lastCloudSyncAt: new Date().toISOString(),
    });
    return mergedSnapshot;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "workspace load");
    }
    if (local) {
      return normalizeSnapshot(local.snapshot);
    }
    const defaults = await fetchBootstrapDefaults();
    await writeLocalWorkspace(uid, defaults, {
      pendingCloudSync: false,
      lastCloudSyncAt: null,
    });
    if (!isFirestoreQuotaError(err)) {
      emitStorageNotice({
        level: "warning",
        message:
          "Could not reach Firestore; opened a local workspace from baseline defaults. You can pull from Cloud once connectivity or quota is available.",
      });
    }
    return defaults;
  }
}

export async function syncPullCloudToLocal(
  uid: string,
  options?: { includeSignals?: boolean; maxSignals?: number }
): Promise<WorkspaceSnapshot> {
  try {
    const existingLocal = await readLocalWorkspace(uid);
    const cloudSnapshot = await loadFromFirestoreInternal(uid, options);
    const mergedSnapshot =
      !options?.includeSignals && existingLocal?.snapshot?.signals?.length
        ? normalizeSnapshot({
            ...cloudSnapshot,
            signals: existingLocal.snapshot.signals,
          })
        : cloudSnapshot;
    await writeLocalWorkspace(uid, mergedSnapshot, {
      pendingCloudSync: false,
      lastCloudSyncAt: new Date().toISOString(),
    });
    emitStorageNotice({
      level: "info",
      message: options?.includeSignals
        ? `Pulled cloud workspace into local storage (${mergedSnapshot.experiments.length} experiments, ${mergedSnapshot.scenarios.length} scenarios, ${mergedSnapshot.signals.length} signals).`
        : `Pulled cloud workspace (${mergedSnapshot.experiments.length} experiments, ${mergedSnapshot.scenarios.length} scenarios). Local signal archive (${mergedSnapshot.signals.length}) was kept intact to preserve quota.`,
    });
    return mergedSnapshot;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "Pull from Cloud");
    }
    throw err;
  }
}

export async function syncPushLocalToCloud(
  uid: string,
  options?: { includeSignals?: boolean }
): Promise<{ uploaded: number; skippedExisting: number }> {
  const includeSignals = options?.includeSignals === true;
  const local = await readLocalWorkspace(uid);
  if (!local) {
    return { uploaded: 0, skippedExisting: 0 };
  }
  const snap = local.snapshot;

  try {
    const bootstrapRef = doc(db, "users", uid, "meta", "bootstrap");
    const bootstrapSnap = await getDoc(bootstrapRef);
    const [
      expIds,
      psIds,
      scIds,
      valIds,
      sigIds,
      feedIds,
      obsIds,
      cardIds,
      govIds,
    ] = await Promise.all([
      fetchExistingDocIds(uid, "experiments", 500),
      fetchExistingDocIds(uid, "parameterSets", 1000),
      fetchExistingDocIds(uid, "scenarios", 1000),
      fetchExistingDocIds(uid, "validationRecords", 2000),
      includeSignals
        ? fetchExistingDocIds(uid, "signals", 1000)
        : Promise.resolve(new Set<string>()),
      fetchExistingDocIds(uid, "feeds", 200),
      fetchExistingDocIds(uid, "empiricalObservations", 500),
      fetchExistingDocIds(uid, "scorecards", 500),
      fetchExistingDocIds(uid, "sourceGovernance", 300),
    ]);

    let uploaded = 0;
    let skippedExisting = 0;

    const phase1Ops: Array<{ ref: DocumentReference; data: Record<string, unknown> }> = [];
    if (!bootstrapSnap.exists()) {
      phase1Ops.push({
        ref: bootstrapRef,
        data: { ownerId: uid, initialized: true, createdAt: serverTimestamp() },
      });
    }

    for (const exp of snap.experiments) {
      const id = sanitizeId(exp.id);
      if (expIds.has(id)) {
        skippedExisting += 1;
      } else {
        phase1Ops.push({
          ref: doc(db, "users", uid, "experiments", id),
          data: buildExperimentDoc(uid, exp),
        });
      }
    }
    if (includeSignals) {
      for (const sig of snap.signals) {
        const id = sanitizeId(sig.id);
        if (sigIds.has(id)) {
          skippedExisting += 1;
        } else {
          phase1Ops.push({
            ref: doc(db, "users", uid, "signals", id),
            data: buildSignalDoc(uid, sig),
          });
        }
      }
    }
    for (const feed of snap.feeds) {
      const id = sanitizeId(feed.id);
      if (feedIds.has(id)) {
        skippedExisting += 1;
      } else {
        phase1Ops.push({
          ref: doc(db, "users", uid, "feeds", id),
          data: buildFeedDoc(uid, feed),
        });
      }
    }
    for (const obs of snap.quantitativeObservations ?? []) {
      const id = sanitizeId(obs.id);
      if (obsIds.has(id)) {
        skippedExisting += 1;
      } else {
        phase1Ops.push({
          ref: doc(db, "users", uid, "empiricalObservations", id),
          data: buildObservationDoc(uid, obs),
        });
      }
    }
    for (const card of snap.foresightScorecards ?? []) {
      const id = sanitizeId(card.id);
      if (cardIds.has(id)) {
        skippedExisting += 1;
      } else {
        phase1Ops.push({
          ref: doc(db, "users", uid, "scorecards", id),
          data: buildScorecardDoc(uid, card),
        });
      }
    }
    for (const ov of snap.sourceGovernanceOverrides ?? []) {
      const safeSlug = normalizeSourceGovernanceSlug(ov.slug);
      if (govIds.has(safeSlug)) {
        skippedExisting += 1;
      } else {
        phase1Ops.push({
          ref: doc(db, "users", uid, "sourceGovernance", safeSlug),
          data: buildGovernanceOverridePayload(uid, ov, safeSlug),
        });
      }
    }

    if (phase1Ops.length > 0) {
      await commitSetOpsChunked(phase1Ops, `users/${uid}/sync-phase1`);
      uploaded += phase1Ops.length;
    }

    const psOps = snap.parameterSets
      .filter((ps) => {
        const id = sanitizeId(ps.id);
        if (psIds.has(id)) {
          skippedExisting += 1;
          return false;
        }
        return true;
      })
      .map((ps) => ({
        ref: doc(db, "users", uid, "parameterSets", sanitizeId(ps.id)),
        data: buildParameterSetDoc(uid, ps),
      }));
    if (psOps.length > 0) {
      await commitSetOpsChunked(psOps, `users/${uid}/parameterSets`);
      uploaded += psOps.length;
    }

    const scenarioExpMap = new Map(snap.scenarios.map((s) => [s.id, s.experiment_id]));
    const scOps = snap.scenarios
      .filter((sc) => {
        const id = sanitizeId(sc.id);
        if (scIds.has(id)) {
          skippedExisting += 1;
          return false;
        }
        return true;
      })
      .map((sc) => ({
        ref: doc(db, "users", uid, "scenarios", sanitizeId(sc.id)),
        data: buildScenarioDoc(uid, sc),
      }));
    if (scOps.length > 0) {
      await commitSetOpsChunked(scOps, `users/${uid}/scenarios`);
      uploaded += scOps.length;
    }

    const vrOps = snap.validationRecords
      .filter((vr) => {
        const id = sanitizeId(vr.id);
        if (valIds.has(id)) {
          skippedExisting += 1;
          return false;
        }
        return true;
      })
      .map((vr) => {
        const expId =
          vr.experiment_id ||
          scenarioExpMap.get(vr.scenario_id) ||
          snap.experiments[0]?.id ||
          "exp";
        return {
          ref: doc(db, "users", uid, "validationRecords", sanitizeId(vr.id)),
          data: buildValidationDoc(uid, vr, expId),
        };
      });
    if (vrOps.length > 0) {
      await commitSetOpsChunked(vrOps, `users/${uid}/validationRecords`);
      uploaded += vrOps.length;
    }

    await writeLocalWorkspace(uid, snap, {
      pendingCloudSync: false,
      lastCloudSyncAt: new Date().toISOString(),
    });
    emitStorageNotice({
      level: "info",
      message: `Cloud backup complete: ${uploaded} new document${uploaded === 1 ? "" : "s"} uploaded, ${skippedExisting} existing skipped.`,
    });
    return { uploaded, skippedExisting };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "Push to Cloud");
    }
    throw err;
  }
}

export async function resetLocalWorkspaceToDefaults(
  uid: string
): Promise<WorkspaceSnapshot> {
  const defaults = await fetchBootstrapDefaults();
  await writeLocalWorkspace(uid, defaults, {
    pendingCloudSync: false,
    lastCloudSyncAt: null,
  });
  return defaults;
}

function buildGovernanceOverridePayload(
  uid: string,
  override: SourceGovernanceOverride,
  safeSlug: string
): Record<string, unknown> {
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
  if (
    typeof override.independence_group === "string" &&
    override.independence_group.trim()
  ) {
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
  return payload;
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
  const localOnly = isLocalFirstMode();

  // Always write locally first so work is never lost.
  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const expExists = curr.experiments.some((e) => e.id === experiment.id);
      const nextExperiments = expExists
        ? curr.experiments.map((e) => (e.id === experiment.id ? experiment : e))
        : [experiment, ...curr.experiments];

      const psMap = new Map(curr.parameterSets.map((p) => [p.id, p]));
      for (const ps of parameterSets) psMap.set(ps.id, ps);

      const scMap = new Map(curr.scenarios.map((s) => [s.id, s]));
      for (const sc of scenarios) scMap.set(sc.id, sc);

      const vrMap = new Map(curr.validationRecords.map((v) => [v.id, v]));
      for (const vr of validationRecords) vrMap.set(vr.id, vr);

      return normalizeSnapshot({
        ...curr,
        experiments: nextExperiments,
        parameterSets: [...psMap.values()],
        scenarios: [...scMap.values()],
        validationRecords: [...vrMap.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (localOnly) return;

  try {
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
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "saving experiment");
      return;
    }
    throw err;
  }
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
  const localOnly = isLocalFirstMode();

  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const psDrop = new Set(ids.parameterSetIds);
      const scDrop = new Set(ids.scenarioIds);
      const vrDrop = new Set(ids.validationIds);
      return normalizeSnapshot({
        ...curr,
        experiments: curr.experiments.filter((e) => e.id !== experimentId),
        parameterSets: curr.parameterSets.filter(
          (p) => p.experiment_id !== experimentId && !psDrop.has(p.id)
        ),
        scenarios: curr.scenarios.filter(
          (s) => s.experiment_id !== experimentId && !scDrop.has(s.id)
        ),
        validationRecords: curr.validationRecords.filter(
          (v) =>
            v.experiment_id !== experimentId &&
            !scDrop.has(v.scenario_id) &&
            !vrDrop.has(v.id)
        ),
      });
    },
    { pendingCloudSync: true }
  );

  if (localOnly) return;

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
      if (isFirestoreQuotaError(err)) {
        handleQuotaFallback(err, "deleting experiment");
        return;
      }
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/experiments/${experimentId}`);
    }
  }
}

export async function saveNewSignals(
  uid: string,
  candidateSignals: SignalItem[],
  existingSignals: SignalItem[],
  options?: { mirrorToCloud?: boolean }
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
    await mutateLocalWorkspace(
      uid,
      (curr) => {
        const sigMap = new Map(curr.signals.map((s) => [s.id, s]));
        for (const sig of unique) sigMap.set(sig.id, sig);
        return normalizeSnapshot({
          ...curr,
          signals: [...sigMap.values()],
        });
      },
      { pendingCloudSync: options?.mirrorToCloud === true }
    );

    // Raw feed signals stay local by default to prevent exhausting Firestore daily write quotas.
    if (options?.mirrorToCloud === true && !isLocalFirstMode()) {
      try {
        await commitSetOpsChunked(
          unique.map((sig) => ({
            ref: doc(db, "users", uid, "signals", sanitizeId(sig.id)),
            data: buildSignalDoc(uid, sig),
          })),
          `users/${uid}/signals`
        );
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          handleQuotaFallback(err, "saving signals");
          return { ingested: unique, duplicates };
        }
        throw err;
      }
    }
  }

  return { ingested: unique, duplicates };
}

export async function upsertSyncedFeeds(
  uid: string,
  updatedFeeds: FeedSourceItem[],
  existingFeedIds: Set<string>
): Promise<void> {
  if (updatedFeeds.length === 0) return;

  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const feedMap = new Map(curr.feeds.map((f) => [f.id, f]));
      for (const f of updatedFeeds) {
        feedMap.set(f.id, f);
      }
      return normalizeSnapshot({
        ...curr,
        feeds: [...feedMap.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const toCreate: FeedSourceItem[] = [];
  const toUpdate: FeedSourceItem[] = [];

  for (const feed of updatedFeeds) {
    if (existingFeedIds.has(feed.id)) {
      toUpdate.push(feed);
    } else {
      toCreate.push(feed);
    }
  }

  try {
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
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "updating feeds");
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds`);
  }
}

export async function updateFeedEnabledDoc(
  uid: string,
  feedId: string,
  enabled: boolean
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => ({
      ...curr,
      feeds: curr.feeds.map((f) => (f.id === feedId ? { ...f, enabled } : f)),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(feedId);
  const ref = doc(db, "users", uid, "feeds", safeId);
  try {
    await updateDoc(ref, {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "updating feed status");
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function updateFeedCategoryDoc(
  uid: string,
  feedId: string,
  category: FeedSourceItem["category"]
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => ({
      ...curr,
      feeds: curr.feeds.map((f) => (f.id === feedId ? { ...f, category } : f)),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(feedId);
  const ref = doc(db, "users", uid, "feeds", safeId);
  try {
    await updateDoc(ref, {
      category,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "updating feed category");
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function deleteCustomFeedDoc(
  uid: string,
  feedId: string
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => ({
      ...curr,
      feeds: curr.feeds.filter((f) => f.id !== feedId),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(feedId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "feeds", safeId));
  try {
    await batch.commit();
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "deleting feed");
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/feeds/${safeId}`);
  }
}

export async function saveQuantitativeObservationDoc(
  uid: string,
  obs: QuantitativeObservation
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const obsMap = new Map(
        (curr.quantitativeObservations ?? []).map((o) => [o.id, o])
      );
      obsMap.set(obs.id, obs);
      return normalizeSnapshot({
        ...curr,
        quantitativeObservations: [...obsMap.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(obs.id);
  try {
    await commitSetOpsChunked(
      [
        {
          ref: doc(db, "users", uid, "empiricalObservations", safeId),
          data: buildObservationDoc(uid, obs),
        },
      ],
      `users/${uid}/empiricalObservations/${safeId}`
    );
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "saving observation");
      return;
    }
    throw err;
  }
}

export async function deleteQuantitativeObservationDoc(
  uid: string,
  observationId: string
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => normalizeSnapshot({
      ...curr,
      quantitativeObservations: (curr.quantitativeObservations ?? []).filter(
        (o) => o.id !== observationId
      ),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(observationId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "empiricalObservations", safeId));
  try {
    await batch.commit();
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "deleting observation");
      return;
    }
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
  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const cardMap = new Map(
        (curr.foresightScorecards ?? []).map((c) => [c.id, c])
      );
      cardMap.set(card.id, card);
      return normalizeSnapshot({
        ...curr,
        foresightScorecards: [...cardMap.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(card.id);
  try {
    await commitSetOpsChunked(
      [
        {
          ref: doc(db, "users", uid, "scorecards", safeId),
          data: buildScorecardDoc(uid, card),
        },
      ],
      `users/${uid}/scorecards/${safeId}`
    );
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "saving scorecard");
      return;
    }
    throw err;
  }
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
  await mutateLocalWorkspace(
    uid,
    (curr) => normalizeSnapshot({
      ...curr,
      foresightScorecards: (curr.foresightScorecards ?? []).map((c) =>
        c.id === scorecardId ? { ...c, ...patch } : c
      ),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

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
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "updating scorecard");
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/scorecards/${safeId}`);
  }
}

export async function deleteForesightScorecardDoc(
  uid: string,
  scorecardId: string
): Promise<void> {
  await mutateLocalWorkspace(
    uid,
    (curr) => normalizeSnapshot({
      ...curr,
      foresightScorecards: (curr.foresightScorecards ?? []).filter(
        (c) => c.id !== scorecardId
      ),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const safeId = sanitizeId(scorecardId);
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "scorecards", safeId));
  try {
    await batch.commit();
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "deleting scorecard");
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/scorecards/${safeId}`);
  }
}

export async function saveSourceGovernanceOverrideDoc(
  uid: string,
  override: SourceGovernanceOverride
): Promise<void> {
  const safeSlug = normalizeSourceGovernanceSlug(override.slug);
  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const normalizedOverride: SourceGovernanceOverride = {
        ...override,
        slug: safeSlug,
        verified_at: override.verified_at ?? new Date().toISOString(),
      };
      const map = new Map(
        (curr.sourceGovernanceOverrides ?? []).map((o) => [
          normalizeSourceGovernanceSlug(o.slug),
          o,
        ])
      );
      map.set(safeSlug, normalizedOverride);
      return normalizeSnapshot({
        ...curr,
        sourceGovernanceOverrides: [...map.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const payload = buildGovernanceOverridePayload(uid, override, safeSlug);
  try {
    await commitSetOpsChunked(
      [{ ref: doc(db, "users", uid, "sourceGovernance", safeSlug), data: payload }],
      `users/${uid}/sourceGovernance/${safeSlug}`
    );
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "saving source governance override");
      return;
    }
    throw err;
  }
}

export async function deleteSourceGovernanceOverrideDoc(
  uid: string,
  slug: string
): Promise<void> {
  const safeSlug = normalizeSourceGovernanceSlug(slug);
  await mutateLocalWorkspace(
    uid,
    (curr) => normalizeSnapshot({
      ...curr,
      sourceGovernanceOverrides: (curr.sourceGovernanceOverrides ?? []).filter(
        (o) => normalizeSourceGovernanceSlug(o.slug) !== safeSlug
      ),
    }),
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "sourceGovernance", safeSlug));
  try {
    await batch.commit();
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "deleting source governance override");
      return;
    }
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
  await mutateLocalWorkspace(
    uid,
    (curr) => {
      const expMap = new Map(curr.experiments.map((e) => [e.id, e]));
      for (const e of additions.experiments) expMap.set(e.id, e);

      const psMap = new Map(curr.parameterSets.map((p) => [p.id, p]));
      for (const p of additions.parameterSets) psMap.set(p.id, p);

      const scMap = new Map(curr.scenarios.map((s) => [s.id, s]));
      for (const s of additions.scenarios) scMap.set(s.id, s);

      const vrMap = new Map(curr.validationRecords.map((v) => [v.id, v]));
      for (const v of additions.validationRecords) vrMap.set(v.id, v);

      const sigMap = new Map(curr.signals.map((s) => [s.id, s]));
      for (const s of additions.signals) sigMap.set(s.id, s);

      return normalizeSnapshot({
        ...curr,
        experiments: [...expMap.values()],
        parameterSets: [...psMap.values()],
        scenarios: [...scMap.values()],
        validationRecords: [...vrMap.values()],
        signals: [...sigMap.values()],
      });
    },
    { pendingCloudSync: true }
  );

  if (isLocalFirstMode()) return;

  try {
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

    if (additions.parameterSets.length > 0) {
      await commitSetOpsChunked(
        additions.parameterSets.map((ps) => ({
          ref: doc(db, "users", uid, "parameterSets", sanitizeId(ps.id)),
          data: buildParameterSetDoc(uid, ps),
        })),
        `users/${uid}/parameterSets`
      );
    }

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

    if (additions.validationRecords.length > 0) {
      await commitSetOpsChunked(
        additions.validationRecords.map((vr) => {
          const expId =
            vr.experiment_id ||
            scenarioExpMap.get(vr.scenario_id) ||
            "exp_imported";
          return {
            ref: doc(db, "users", uid, "validationRecords", sanitizeId(vr.id)),
            data: buildValidationDoc(uid, vr, expId),
          };
        }),
        `users/${uid}/validationRecords`
      );
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      handleQuotaFallback(err, "merging imported data");
      return;
    }
    throw err;
  }
}



