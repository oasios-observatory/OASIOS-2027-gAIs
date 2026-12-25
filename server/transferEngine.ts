import crypto from "node:crypto";
import { repairCrossFieldRules, validateParametersDetailed, validateScenarioForIngestion } from "./parameterRules.ts";
import { processRawSignal, reprocessSignalRecord } from "./signalEngine.ts";
import type {
  ExperimentRecord,
  GenerationMethod,
  ParameterConfig,
  ParameterSetRecord,
  ParameterSetSignalLink,
  ScenarioRecord,
  ScenarioSignalLink,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export type TransferScope = "all" | "scenarios" | "signals";
export type TransferSourceMode = "local" | "firestore";

export interface BundleLinkedSignalPreview {
  signal_id: string;
  title: string;
  classification: string;
  relevance_score: number;
  relationship_description: string;
  influence_weight: number;
}

export type BundleScenarioRecord = ScenarioRecord & {
  linked_signals?: BundleLinkedSignalPreview[];
};

export interface OasiosDatabaseBundle {
  format: "oasios-db-bundle";
  version: "1.0.0";
  exported_at: string;
  source_mode: TransferSourceMode;
  scope: TransferScope;
  counts: {
    experiments: number;
    parameter_sets: number;
    scenarios: number;
    validation_records: number;
    signals: number;
    parameter_set_signals: number;
    scenario_signals: number;
  };
  experiments: ExperimentRecord[];
  parameterSets: ParameterSetRecord[];
  scenarios: BundleScenarioRecord[];
  validationRecords: ValidationRecord[];
  signals: SignalRecord[];
  parameterSetSignals: ParameterSetSignalLink[];
  scenarioSignals: ScenarioSignalLink[];
}

export interface DuplicateMatchEntry {
  incoming_id: string;
  matched_id: string;
  title: string;
  reason: string;
}

export interface InvalidImportEntry {
  entity: "signal" | "scenario" | "parameter_set" | "experiment";
  id: string;
  title: string;
  reasons: string[];
}

export interface MergeBucketSummary {
  incoming: number;
  to_import: number;
  duplicates_skipped: number;
  reused?: number;
  invalid_skipped: number;
}

export interface DatabaseMergePlan {
  dry_run: boolean;
  bundle_meta: {
    format: string;
    version: string;
    exported_at: string | null;
    source_mode: string | null;
    scope: TransferScope;
  };
  summary: {
    signals: MergeBucketSummary;
    scenarios: MergeBucketSummary;
    experiments: MergeBucketSummary;
    parameter_sets: MergeBucketSummary;
    validation_records: MergeBucketSummary;
    total_new_records: number;
    total_duplicates_skipped: number;
    total_invalid_skipped: number;
  };
  duplicates: {
    signals: DuplicateMatchEntry[];
    scenarios: DuplicateMatchEntry[];
    experiments: DuplicateMatchEntry[];
    parameter_sets: DuplicateMatchEntry[];
  };
  invalid: InvalidImportEntry[];
  id_remaps: {
    signals: Record<string, string>;
    scenarios: Record<string, string>;
    experiments: Record<string, string>;
    parameter_sets: Record<string, string>;
  };
  additions: {
    experiments: ExperimentRecord[];
    parameterSets: ParameterSetRecord[];
    scenarios: BundleScenarioRecord[];
    validationRecords: ValidationRecord[];
    signals: SignalRecord[];
    parameterSetSignals: ParameterSetSignalLink[];
    scenarioSignals: ScenarioSignalLink[];
  };
}

const VALID_METHODS = new Set<GenerationMethod>([
  "speculative",
  "evidence_based",
  "genetic",
  "multi_asi",
  "controlled",
]);

const MAX_BUNDLE_SIGNALS = 10000;
const MAX_BUNDLE_SCENARIOS = 5000;
const MAX_BUNDLE_EXPERIMENTS = 2000;
const MAX_BUNDLE_PARAMETER_SETS = 10000;
const MAX_BUNDLE_VALIDATIONS = 20000;
const MAX_DETAIL_ENTRIES = 250;

export function sanitizeTransferId(raw: unknown, prefix = "doc"): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  const cleaned = s.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  if (cleaned.length >= 1) return cleaned;
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function normalizeTextKey(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function canonicalizeUrlForDedup(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    u.hash = "";
    const trackingParams = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "fbclid",
      "gclid",
      "mc_cid",
      "mc_eid",
    ];
    for (const p of trackingParams) {
      u.searchParams.delete(p);
    }
    const cleanPath = u.pathname.replace(/\/+$/, "") || "/";
    const search = u.searchParams.toString();
    return `${u.protocol.toLowerCase()}//${u.hostname.toLowerCase()}${cleanPath}${
      search ? `?${search}` : ""
    }`;
  } catch {
    return trimmed.toLowerCase();
  }
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      out[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export function computeSignalCompositeKey(sig: {
  title?: unknown;
  source_name?: unknown;
  publication_date?: unknown;
}): string {
  const title = normalizeTextKey(sig.title);
  const source = normalizeTextKey(sig.source_name);
  const pubDate =
    typeof sig.publication_date === "string"
      ? sig.publication_date.trim().slice(0, 10)
      : "";
  if (!title) return "";
  return `${title}|${source}|${pubDate}`;
}

export function computeScenarioFingerprint(sc: {
  generation_method?: unknown;
  random_seed?: unknown;
  title?: unknown;
  summary?: unknown;
  narrative?: unknown;
  structured_data?: unknown;
  assembled_data?: {
    scenario?: {
      title?: unknown;
      executive_summary?: unknown;
      narrative_arcs?: unknown;
    };
  };
}): string {
  const canonicalPayload = canonicalizeValue({
    generation_method: sc.generation_method ?? "",
    random_seed: typeof sc.random_seed === "number" ? sc.random_seed : null,
    title: normalizeTextKey(sc.assembled_data?.scenario?.title ?? sc.title),
    executive_summary: normalizeTextKey(
      sc.assembled_data?.scenario?.executive_summary ?? sc.summary
    ),
    narrative: normalizeTextKey(sc.narrative),
    narrative_arcs: sc.assembled_data?.scenario?.narrative_arcs ?? null,
    structured_data: sc.structured_data ?? {},
  });
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalPayload))
    .digest("hex");
}

function ensureUniqueSafeId(
  preferredRawId: unknown,
  usedIds: Set<string>,
  prefix: string
): string {
  let candidate = sanitizeTransferId(preferredRawId, prefix);
  while (usedIds.has(candidate)) {
    candidate = `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function normalizeExperimentRecord(raw: unknown): ExperimentRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : null;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : null;
  const method = r.generation_method as GenerationMethod;
  if (!id || !name || !VALID_METHODS.has(method)) return null;
  const nowIso = new Date().toISOString();
  const status =
    r.status === "pending" ||
    r.status === "running" ||
    r.status === "completed" ||
    r.status === "failed" ||
    r.status === "cancelled"
      ? r.status
      : "completed";
  return {
    id,
    name: name.slice(0, 200),
    description: typeof r.description === "string" ? r.description.slice(0, 2000) : null,
    generation_method: method,
    status,
    configuration:
      r.configuration && typeof r.configuration === "object"
        ? (JSON.parse(JSON.stringify(r.configuration)) as Record<string, unknown>)
        : {},
    diagnostic_gate:
      r.diagnostic_gate && typeof r.diagnostic_gate === "object"
        ? (JSON.parse(JSON.stringify(r.diagnostic_gate)) as ExperimentRecord["diagnostic_gate"])
        : null,
    random_seed:
      typeof r.random_seed === "number" && Number.isFinite(r.random_seed)
        ? Math.trunc(r.random_seed)
        : null,
    created_at: typeof r.created_at === "string" && r.created_at ? r.created_at : nowIso,
    updated_at: typeof r.updated_at === "string" && r.updated_at ? r.updated_at : nowIso,
    started_at: typeof r.started_at === "string" ? r.started_at : null,
    completed_at: typeof r.completed_at === "string" ? r.completed_at : null,
  };
}

function normalizeSignalRecord(raw: unknown): {
  signal: SignalRecord | null;
  errors: string[];
} {
  if (!raw || typeof raw !== "object") {
    return { signal: null, errors: ["Signal entry must be an object."] };
  }
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.trim() : "";
  const content =
    typeof r.content === "string" && r.content.trim()
      ? r.content.trim()
      : typeof r.description === "string" && r.description.trim()
        ? r.description.trim()
        : title;
  if (!title) {
    return { signal: null, errors: ["Missing non-empty signal title."] };
  }
  if (!content) {
    return { signal: null, errors: ["Missing signal content/description."] };
  }

  const nowIso = new Date().toISOString();
  const baseProcessed = processRawSignal({
    title,
    content,
    source_name:
      typeof r.source_name === "string" && r.source_name.trim()
        ? r.source_name.trim()
        : "manual_feed",
    source_url: typeof r.source_url === "string" ? r.source_url : null,
    signal_type:
      typeof r.signal_type === "string" && r.signal_type.trim()
        ? r.signal_type.trim()
        : "feed_article",
    publication_date:
      typeof r.publication_date === "string" && r.publication_date.trim()
        ? r.publication_date.trim()
        : null,
  });

  const merged: SignalRecord = {
    ...baseProcessed,
    id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : baseProcessed.id,
    description:
      typeof r.description === "string" && r.description.trim()
        ? r.description.trim()
        : baseProcessed.description,
    collection_date:
      typeof r.collection_date === "string" && r.collection_date.trim()
        ? r.collection_date.trim()
        : baseProcessed.collection_date,
    classification:
      typeof r.classification === "string" && r.classification.trim()
        ? r.classification.trim()
        : baseProcessed.classification,
    classifications: Array.isArray(r.classifications)
      ? r.classifications.filter((c): c is string => typeof c === "string")
      : baseProcessed.classifications,
    domain_scores:
      r.domain_scores && typeof r.domain_scores === "object"
        ? (JSON.parse(JSON.stringify(r.domain_scores)) as Record<string, number>)
        : baseProcessed.domain_scores,
    relevance_score:
      typeof r.relevance_score === "number" && Number.isFinite(r.relevance_score)
        ? Math.max(0, Math.min(1, r.relevance_score))
        : baseProcessed.relevance_score,
    confidence_score:
      typeof r.confidence_score === "number" && Number.isFinite(r.confidence_score)
        ? Math.max(0, Math.min(1, r.confidence_score))
        : baseProcessed.confidence_score,
    direction_profile:
      r.direction_profile && typeof r.direction_profile === "object"
        ? (JSON.parse(JSON.stringify(r.direction_profile)) as SignalRecord["direction_profile"])
        : baseProcessed.direction_profile,
    metadata:
      r.metadata && typeof r.metadata === "object"
        ? (JSON.parse(JSON.stringify(r.metadata)) as Record<string, unknown>)
        : baseProcessed.metadata,
    content_hash:
      typeof r.content_hash === "string" && r.content_hash.trim().length >= 8
        ? r.content_hash.trim()
        : baseProcessed.content_hash,
    created_at:
      typeof r.created_at === "string" && r.created_at.trim()
        ? r.created_at.trim()
        : nowIso,
  };

  if (!merged.direction_profile) {
    return { signal: reprocessSignalRecord(merged, "transfer_import_enrichment"), errors: [] };
  }
  return { signal: merged, errors: [] };
}

function normalizeScenarioRecord(raw: unknown): {
  scenario: BundleScenarioRecord | null;
  errors: string[];
} {
  if (!raw || typeof raw !== "object") {
    return { scenario: null, errors: ["Scenario entry must be an object."] };
  }
  const r = raw as Record<string, unknown>;
  const method = r.generation_method as GenerationMethod;
  if (!VALID_METHODS.has(method)) {
    return {
      scenario: null,
      errors: [`Invalid generation_method '${String(r.generation_method)}'.`],
    };
  }
  if (!r.structured_data || typeof r.structured_data !== "object") {
    return { scenario: null, errors: ["Missing structured_data ParameterConfig."] };
  }
  if (
    !r.assembled_data ||
    typeof r.assembled_data !== "object" ||
    !(r.assembled_data as Record<string, unknown>).scenario ||
    typeof (r.assembled_data as Record<string, unknown>).scenario !== "object"
  ) {
    return {
      scenario: null,
      errors: ["Missing assembled_data.scenario payload."],
    };
  }

  const nowIso = new Date().toISOString();
  const structuredData = JSON.parse(
    JSON.stringify(r.structured_data)
  ) as ParameterConfig;
  const assembledRaw = JSON.parse(
    JSON.stringify(r.assembled_data)
  ) as BundleScenarioRecord["assembled_data"];

  const status =
    r.status === "draft" ||
    r.status === "validated" ||
    r.status === "rejected" ||
    r.status === "archived"
      ? r.status
      : "validated";

  const candidate: BundleScenarioRecord = {
    id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : crypto.randomUUID(),
    experiment_id:
      typeof r.experiment_id === "string" && r.experiment_id.trim()
        ? r.experiment_id.trim()
        : "",
    parameter_set_id:
      typeof r.parameter_set_id === "string" && r.parameter_set_id.trim()
        ? r.parameter_set_id.trim()
        : "",
    title:
      typeof r.title === "string" && r.title.trim()
        ? r.title.trim()
        : assembledRaw.scenario.title || "Untitled Scenario",
    summary:
      typeof r.summary === "string"
        ? r.summary
        : assembledRaw.scenario.executive_summary || "",
    narrative: typeof r.narrative === "string" ? r.narrative : "",
    structured_data: structuredData,
    assembled_data: {
      scenario: assembledRaw.scenario,
      provenance:
        assembledRaw.provenance && typeof assembledRaw.provenance === "object"
          ? assembledRaw.provenance
          : {},
      correction_attempts:
        typeof assembledRaw.correction_attempts === "number"
          ? assembledRaw.correction_attempts
          : 0,
      validation:
        assembledRaw.validation && typeof assembledRaw.validation === "object"
          ? assembledRaw.validation
          : {},
    },
    generation_method: method,
    model_name:
      typeof r.model_name === "string" && r.model_name.trim()
        ? r.model_name.trim()
        : "deterministic",
    model_version:
      typeof r.model_version === "string" && r.model_version.trim()
        ? r.model_version.trim()
        : "transfer-v1",
    prompt_version:
      typeof r.prompt_version === "string" && r.prompt_version.trim()
        ? r.prompt_version.trim()
        : "v1.1",
    schema_version:
      typeof r.schema_version === "string" && r.schema_version.trim()
        ? r.schema_version.trim()
        : "1.0.0",
    random_seed:
      typeof r.random_seed === "number" && Number.isFinite(r.random_seed)
        ? Math.trunc(r.random_seed)
        : null,
    parent_scenario_ids: Array.isArray(r.parent_scenario_ids)
      ? r.parent_scenario_ids.filter((id): id is string => typeof id === "string")
      : Array.isArray(
            (assembledRaw.provenance as Record<string, unknown> | undefined)
              ?.parent_scenario_ids
          )
        ? (
            (assembledRaw.provenance as Record<string, unknown>)
              .parent_scenario_ids as unknown[]
          ).filter((id): id is string => typeof id === "string")
        : [],
    status,
    created_at:
      typeof r.created_at === "string" && r.created_at.trim()
        ? r.created_at.trim()
        : nowIso,
    updated_at:
      typeof r.updated_at === "string" && r.updated_at.trim()
        ? r.updated_at.trim()
        : nowIso,
    validated_at:
      typeof r.validated_at === "string"
        ? r.validated_at
        : status === "validated"
          ? nowIso
          : null,
    linked_signals: Array.isArray(r.linked_signals)
      ? (JSON.parse(JSON.stringify(r.linked_signals)) as BundleLinkedSignalPreview[])
      : undefined,
  };

  const validation = validateScenarioForIngestion(candidate);
  if (!validation.valid) {
    return { scenario: null, errors: validation.errors };
  }
  return { scenario: candidate, errors: [] };
}

export function buildDatabaseExportBundle(
  source: {
    experiments: ExperimentRecord[];
    parameterSets: ParameterSetRecord[];
    scenarios: BundleScenarioRecord[];
    validationRecords: ValidationRecord[];
    signals: SignalRecord[];
    parameterSetSignals?: ParameterSetSignalLink[];
    scenarioSignals?: ScenarioSignalLink[];
  },
  options?: {
    scope?: TransferScope;
    sourceMode?: TransferSourceMode;
  }
): OasiosDatabaseBundle {
  const scope: TransferScope = options?.scope ?? "all";
  const sourceMode: TransferSourceMode = options?.sourceMode ?? "local";
  const includeScenarios = scope === "all" || scope === "scenarios";
  const includeSignals = scope === "all" || scope === "signals";

  const signalMap = new Map(source.signals.map((s) => [s.id, s]));
  const paramSetSignalList = source.parameterSetSignals ?? [];
  const scenarioSignalList = source.scenarioSignals ?? [];

  const paramWeights = new Map<string, number>();
  for (const psl of paramSetSignalList) {
    paramWeights.set(`${psl.parameter_set_id}:${psl.signal_id}`, psl.influence_weight);
  }

  let exportedScenarios: BundleScenarioRecord[] = [];
  let exportedExperiments: ExperimentRecord[] = [];
  let exportedParameterSets: ParameterSetRecord[] = [];
  let exportedValidationRecords: ValidationRecord[] = [];
  let exportedScenarioSignals: ScenarioSignalLink[] = [];
  let exportedParameterSetSignals: ParameterSetSignalLink[] = [];

  if (includeScenarios) {
    exportedScenarios = source.scenarios.map((sc) => {
      const cloned = JSON.parse(JSON.stringify(sc)) as BundleScenarioRecord;
      if (!cloned.linked_signals || cloned.linked_signals.length === 0) {
        const directLinks = scenarioSignalList.filter((l) => l.scenario_id === sc.id);
        if (directLinks.length > 0) {
          cloned.linked_signals = directLinks.slice(0, 20).map((l) => {
            const sig = signalMap.get(l.signal_id);
            return {
              signal_id: l.signal_id,
              title: sig?.title ?? l.signal_id,
              classification: sig?.classification ?? "general_weak_signal",
              relevance_score: sig?.relevance_score ?? 0,
              relationship_description: l.relationship_description,
              influence_weight:
                paramWeights.get(`${sc.parameter_set_id}:${l.signal_id}`) ?? 0.5,
            };
          });
        }
      }
      return cloned;
    });

    const referencedExpIds = new Set(exportedScenarios.map((s) => s.experiment_id));
    const referencedPsIds = new Set(exportedScenarios.map((s) => s.parameter_set_id));
    const referencedScIds = new Set(exportedScenarios.map((s) => s.id));

    exportedExperiments = JSON.parse(
      JSON.stringify(
        source.experiments.filter(
          (e) => referencedExpIds.has(e.id) || scope === "all"
        )
      )
    ) as ExperimentRecord[];

    exportedParameterSets = JSON.parse(
      JSON.stringify(
        source.parameterSets.filter(
          (ps) => referencedPsIds.has(ps.id) || scope === "all"
        )
      )
    ) as ParameterSetRecord[];

    exportedValidationRecords = JSON.parse(
      JSON.stringify(
        source.validationRecords.filter((vr) => referencedScIds.has(vr.scenario_id))
      )
    ) as ValidationRecord[];

    if (includeSignals) {
      exportedScenarioSignals = JSON.parse(
        JSON.stringify(
          scenarioSignalList.filter((l) => referencedScIds.has(l.scenario_id))
        )
      ) as ScenarioSignalLink[];
      exportedParameterSetSignals = JSON.parse(
        JSON.stringify(
          paramSetSignalList.filter((l) => referencedPsIds.has(l.parameter_set_id))
        )
      ) as ParameterSetSignalLink[];
    }
  }

  const exportedSignals = includeSignals
    ? (JSON.parse(JSON.stringify(source.signals)) as SignalRecord[])
    : [];

  return {
    format: "oasios-db-bundle",
    version: "1.0.0",
    exported_at: new Date().toISOString(),
    source_mode: sourceMode,
    scope,
    counts: {
      experiments: exportedExperiments.length,
      parameter_sets: exportedParameterSets.length,
      scenarios: exportedScenarios.length,
      validation_records: exportedValidationRecords.length,
      signals: exportedSignals.length,
      parameter_set_signals: exportedParameterSetSignals.length,
      scenario_signals: exportedScenarioSignals.length,
    },
    experiments: exportedExperiments,
    parameterSets: exportedParameterSets,
    scenarios: exportedScenarios,
    validationRecords: exportedValidationRecords,
    signals: exportedSignals,
    parameterSetSignals: exportedParameterSetSignals,
    scenarioSignals: exportedScenarioSignals,
  };
}

function parseRawBundleInput(
  rawBundle: unknown,
  requestedScope?: TransferScope
): {
  meta: DatabaseMergePlan["bundle_meta"];
  experiments: unknown[];
  parameterSets: unknown[];
  scenarios: unknown[];
  validationRecords: unknown[];
  signals: unknown[];
  parameterSetSignals: unknown[];
  scenarioSignals: unknown[];
} {
  if (!rawBundle || typeof rawBundle !== "object" || Array.isArray(rawBundle)) {
    throw new Error("Import payload must be a JSON object.");
  }
  const obj = rawBundle as Record<string, unknown>;
  const hasBundleFormat = obj.format === "oasios-db-bundle";
  const hasRecognizedArrays =
    Array.isArray(obj.scenarios) ||
    Array.isArray(obj.signals) ||
    Array.isArray(obj.experiments);
  if (!hasBundleFormat && !hasRecognizedArrays) {
    throw new Error(
      "Unrecognized file format. Expected an OASIOS database export bundle (oasios-db-bundle)."
    );
  }

  const rawScope =
    obj.scope === "scenarios" || obj.scope === "signals" || obj.scope === "all"
      ? obj.scope
      : "all";
  const effectiveScope: TransferScope = requestedScope ?? rawScope;

  const experiments = Array.isArray(obj.experiments) ? obj.experiments : [];
  const parameterSets = Array.isArray(obj.parameterSets) ? obj.parameterSets : [];
  const scenarios = Array.isArray(obj.scenarios) ? obj.scenarios : [];
  const validationRecords = Array.isArray(obj.validationRecords)
    ? obj.validationRecords
    : [];
  const signals = Array.isArray(obj.signals) ? obj.signals : [];
  const parameterSetSignals = Array.isArray(obj.parameterSetSignals)
    ? obj.parameterSetSignals
    : [];
  const scenarioSignals = Array.isArray(obj.scenarioSignals)
    ? obj.scenarioSignals
    : [];

  if (signals.length > MAX_BUNDLE_SIGNALS) {
    throw new Error(`Bundle exceeds max signal limit (${MAX_BUNDLE_SIGNALS}).`);
  }
  if (scenarios.length > MAX_BUNDLE_SCENARIOS) {
    throw new Error(`Bundle exceeds max scenario limit (${MAX_BUNDLE_SCENARIOS}).`);
  }
  if (experiments.length > MAX_BUNDLE_EXPERIMENTS) {
    throw new Error(
      `Bundle exceeds max experiment limit (${MAX_BUNDLE_EXPERIMENTS}).`
    );
  }
  if (parameterSets.length > MAX_BUNDLE_PARAMETER_SETS) {
    throw new Error(
      `Bundle exceeds max parameter set limit (${MAX_BUNDLE_PARAMETER_SETS}).`
    );
  }
  if (validationRecords.length > MAX_BUNDLE_VALIDATIONS) {
    throw new Error(
      `Bundle exceeds max validation record limit (${MAX_BUNDLE_VALIDATIONS}).`
    );
  }

  return {
    meta: {
      format: typeof obj.format === "string" ? obj.format : "oasios-store-snapshot",
      version: typeof obj.version === "string" || typeof obj.version === "number"
        ? String(obj.version)
        : "1.0.0",
      exported_at: typeof obj.exported_at === "string" ? obj.exported_at : null,
      source_mode: typeof obj.source_mode === "string" ? obj.source_mode : null,
      scope: effectiveScope,
    },
    experiments,
    parameterSets,
    scenarios: effectiveScope === "signals" ? [] : scenarios,
    validationRecords: effectiveScope === "signals" ? [] : validationRecords,
    signals: effectiveScope === "scenarios" ? [] : signals,
    parameterSetSignals: effectiveScope === "signals" ? [] : parameterSetSignals,
    scenarioSignals: effectiveScope === "signals" ? [] : scenarioSignals,
  };
}

export function planAndValidateDatabaseMerge(input: {
  existing: {
    experiments: ExperimentRecord[];
    parameterSets: ParameterSetRecord[];
    scenarios: BundleScenarioRecord[];
    signals: SignalRecord[];
    parameterSetSignals?: ParameterSetSignalLink[];
    scenarioSignals?: ScenarioSignalLink[];
    validationRecords?: ValidationRecord[];
  };
  bundle: unknown;
  scope?: TransferScope;
  dryRun?: boolean;
}): DatabaseMergePlan {
  const parsed = parseRawBundleInput(input.bundle, input.scope);
  const dryRun = input.dryRun ?? true;

  const invalid: InvalidImportEntry[] = [];
  const dupSignals: DuplicateMatchEntry[] = [];
  const dupScenarios: DuplicateMatchEntry[] = [];
  const dupExperiments: DuplicateMatchEntry[] = [];
  const dupParamSets: DuplicateMatchEntry[] = [];

  // 1) Index existing Signals
  const usedSignalIds = new Set<string>(input.existing.signals.map((s) => s.id));
  const existingSignalById = new Map<string, SignalRecord>(
    input.existing.signals.map((s) => [s.id, s])
  );
  const signalByHash = new Map<string, SignalRecord>();
  const signalByUrl = new Map<string, SignalRecord>();
  const signalByComposite = new Map<string, SignalRecord>();

  const registerSignalIndexes = (sig: SignalRecord) => {
    if (sig.content_hash) {
      signalByHash.set(sig.content_hash, sig);
    }
    const urlKey = canonicalizeUrlForDedup(sig.source_url);
    if (urlKey) {
      signalByUrl.set(urlKey, sig);
    }
    const compKey = computeSignalCompositeKey(sig);
    if (compKey) {
      signalByComposite.set(compKey, sig);
    }
    existingSignalById.set(sig.id, sig);
  };

  for (const sig of input.existing.signals) {
    registerSignalIndexes(sig);
  }

  const signalIdMap: Record<string, string> = {};
  const additionsSignals: SignalRecord[] = [];
  let dupSignalsCount = 0;
  let invalidSignalsCount = 0;

  for (let idx = 0; idx < parsed.signals.length; idx += 1) {
    const rawSig = parsed.signals[idx];
    const normalized = normalizeSignalRecord(rawSig);
    if (!normalized.signal) {
      invalidSignalsCount += 1;
      if (invalid.length < MAX_DETAIL_ENTRIES) {
        const rawObj = (rawSig && typeof rawSig === "object" ? rawSig : {}) as Record<string, unknown>;
        invalid.push({
          entity: "signal",
          id: typeof rawObj.id === "string" ? rawObj.id : `signal[${idx}]`,
          title: typeof rawObj.title === "string" ? rawObj.title : "Untitled Signal",
          reasons: normalized.errors,
        });
      }
      continue;
    }

    const sig = normalized.signal;
    const incomingId = sig.id;
    const urlKey = canonicalizeUrlForDedup(sig.source_url);
    const compKey = computeSignalCompositeKey(sig);
    const byIdMatch = existingSignalById.get(incomingId);

    let matched: SignalRecord | undefined;
    let reason = "";

    if (sig.content_hash && signalByHash.has(sig.content_hash)) {
      matched = signalByHash.get(sig.content_hash);
      reason = "matching content_hash";
    } else if (urlKey && signalByUrl.has(urlKey)) {
      matched = signalByUrl.get(urlKey);
      reason = "matching canonical source_url";
    } else if (compKey && signalByComposite.has(compKey)) {
      matched = signalByComposite.get(compKey);
      reason = "matching title + source + publication date";
    } else if (
      byIdMatch &&
      normalizeTextKey(byIdMatch.title) === normalizeTextKey(sig.title)
    ) {
      matched = byIdMatch;
      reason = "matching signal ID & title";
    }

    if (matched) {
      dupSignalsCount += 1;
      signalIdMap[incomingId] = matched.id;
      if (dupSignals.length < MAX_DETAIL_ENTRIES) {
        dupSignals.push({
          incoming_id: incomingId,
          matched_id: matched.id,
          title: sig.title,
          reason,
        });
      }
      continue;
    }

    const targetId = ensureUniqueSafeId(incomingId, usedSignalIds, "sig");
    const preparedSig: SignalRecord = {
      ...sig,
      id: targetId,
    };
    signalIdMap[incomingId] = targetId;
    additionsSignals.push(preparedSig);
    registerSignalIndexes(preparedSig);
  }

  // 2) Index existing Scenarios
  const usedScenarioIds = new Set<string>(input.existing.scenarios.map((s) => s.id));
  const existingScenarioById = new Map<string, BundleScenarioRecord>(
    input.existing.scenarios.map((s) => [s.id, s])
  );
  const scenarioByFingerprint = new Map<string, BundleScenarioRecord>();

  for (const sc of input.existing.scenarios) {
    scenarioByFingerprint.set(computeScenarioFingerprint(sc), sc);
  }

  // Index incoming experiments & parameterSets by raw ID for lookup
  const incomingExpRawMap = new Map<string, ExperimentRecord>();
  for (const rawExp of parsed.experiments) {
    const exp = normalizeExperimentRecord(rawExp);
    if (exp) {
      incomingExpRawMap.set(exp.id, exp);
    }
  }

  const incomingPsRawMap = new Map<string, ParameterSetRecord>();
  for (const rawPs of parsed.parameterSets) {
    if (!rawPs || typeof rawPs !== "object") continue;
    const r = rawPs as Record<string, unknown>;
    if (typeof r.id === "string" && r.parameters && typeof r.parameters === "object") {
      const clonedParams = JSON.parse(JSON.stringify(r.parameters)) as ParameterConfig;
      const check = validateParametersDetailed(clonedParams);
      if (!check.valid && check.schemaIssues.length === 0 && check.hardIssues.length > 0) {
        repairCrossFieldRules(clonedParams, ["hard"]);
      }
      const method = VALID_METHODS.has(r.generation_method as GenerationMethod)
        ? (r.generation_method as GenerationMethod)
        : "speculative";
      incomingPsRawMap.set(r.id, {
        id: r.id,
        experiment_id: typeof r.experiment_id === "string" ? r.experiment_id : "",
        generation_method: method,
        parameters: clonedParams,
        generation_metadata:
          r.generation_metadata && typeof r.generation_metadata === "object"
            ? (JSON.parse(JSON.stringify(r.generation_metadata)) as Record<string, unknown>)
            : {},
        random_seed:
          typeof r.random_seed === "number" && Number.isFinite(r.random_seed)
            ? Math.trunc(r.random_seed)
            : null,
        created_at:
          typeof r.created_at === "string" && r.created_at
            ? r.created_at
            : new Date().toISOString(),
      });
    }
  }

  // Index existing Experiments & ParameterSets
  const usedExpIds = new Set<string>(input.existing.experiments.map((e) => e.id));
  const existingExpById = new Map<string, ExperimentRecord>(
    input.existing.experiments.map((e) => [e.id, e])
  );
  const expBySemanticKey = new Map<string, ExperimentRecord>();
  const makeExpSemanticKey = (e: {
    name: string;
    generation_method: GenerationMethod;
    random_seed: number | null;
    created_at: string;
  }) =>
    `${normalizeTextKey(e.name)}|${e.generation_method}|${e.random_seed ?? "none"}|${e.created_at.slice(0, 19)}`;

  for (const exp of input.existing.experiments) {
    expBySemanticKey.set(makeExpSemanticKey(exp), exp);
  }

  const usedPsIds = new Set<string>(input.existing.parameterSets.map((p) => p.id));
  const existingPsById = new Map<string, ParameterSetRecord>(
    input.existing.parameterSets.map((p) => [p.id, p])
  );

  const experimentIdMap: Record<string, string> = {};
  const parameterSetIdMap: Record<string, string> = {};
  const scenarioIdMap: Record<string, string> = {};

  const additionsExperiments: ExperimentRecord[] = [];
  const additionsParameterSets: ParameterSetRecord[] = [];
  const additionsScenarios: BundleScenarioRecord[] = [];

  let dupScenariosCount = 0;
  let invalidScenariosCount = 0;
  let reusedExperimentsCount = 0;
  let reusedParamSetsCount = 0;

  const incomingParamSetSignalLinks = parsed.parameterSetSignals
    .filter((l): l is ParameterSetSignalLink => {
      if (!l || typeof l !== "object") return false;
      const r = l as Record<string, unknown>;
      return (
        typeof r.parameter_set_id === "string" &&
        typeof r.signal_id === "string" &&
        typeof r.influence_description === "string"
      );
    })
    .map((l) => ({
      parameter_set_id: l.parameter_set_id,
      signal_id: l.signal_id,
      influence_description: l.influence_description,
      influence_weight:
        typeof l.influence_weight === "number" && Number.isFinite(l.influence_weight)
          ? l.influence_weight
          : 0.5,
    }));

  const incomingScenarioSignalLinks = parsed.scenarioSignals
    .filter((l): l is ScenarioSignalLink => {
      if (!l || typeof l !== "object") return false;
      const r = l as Record<string, unknown>;
      return (
        typeof r.scenario_id === "string" &&
        typeof r.signal_id === "string" &&
        typeof r.relationship_description === "string"
      );
    })
    .map((l) => ({
      scenario_id: l.scenario_id,
      signal_id: l.signal_id,
      relationship_description: l.relationship_description,
    }));

  const resolveExperiment = (
    incomingExpId: string,
    fallbackScenario: BundleScenarioRecord
  ): string => {
    const rawLookupId = incomingExpId || `exp_imported_${fallbackScenario.generation_method}`;
    if (experimentIdMap[rawLookupId]) {
      return experimentIdMap[rawLookupId];
    }

    const incomingExp = incomingExpRawMap.get(rawLookupId);
    const candidateExp: ExperimentRecord = incomingExp
      ? { ...incomingExp }
      : {
          id: rawLookupId,
          name: `Imported ${fallbackScenario.generation_method} experiment`,
          description: "Auto-synthesized container for imported OASIOS scenario batch.",
          generation_method: fallbackScenario.generation_method,
          status: "completed",
          configuration: {},
          random_seed: fallbackScenario.random_seed,
          created_at: fallbackScenario.created_at,
          updated_at: fallbackScenario.updated_at,
          started_at: fallbackScenario.created_at,
          completed_at: fallbackScenario.created_at,
        };

    const existingSameId = existingExpById.get(candidateExp.id);
    if (
      existingSameId &&
      normalizeTextKey(existingSameId.name) === normalizeTextKey(candidateExp.name) &&
      existingSameId.generation_method === candidateExp.generation_method
    ) {
      experimentIdMap[rawLookupId] = existingSameId.id;
      reusedExperimentsCount += 1;
      if (dupExperiments.length < MAX_DETAIL_ENTRIES) {
        dupExperiments.push({
          incoming_id: rawLookupId,
          matched_id: existingSameId.id,
          title: candidateExp.name,
          reason: "reused matching experiment",
        });
      }
      return existingSameId.id;
    }

    const semKey = makeExpSemanticKey(candidateExp);
    const existingSem = expBySemanticKey.get(semKey);
    if (existingSem) {
      experimentIdMap[rawLookupId] = existingSem.id;
      reusedExperimentsCount += 1;
      if (dupExperiments.length < MAX_DETAIL_ENTRIES) {
        dupExperiments.push({
          incoming_id: rawLookupId,
          matched_id: existingSem.id,
          title: candidateExp.name,
          reason: "reused matching experiment metadata",
        });
      }
      return existingSem.id;
    }

    const targetExpId = ensureUniqueSafeId(candidateExp.id, usedExpIds, "exp");
    const newExp: ExperimentRecord = {
      ...candidateExp,
      id: targetExpId,
    };
    experimentIdMap[rawLookupId] = targetExpId;
    existingExpById.set(targetExpId, newExp);
    expBySemanticKey.set(semKey, newExp);
    additionsExperiments.push(newExp);
    return targetExpId;
  };

  const resolveParameterSet = (
    incomingPsId: string,
    resolvedExpId: string,
    fallbackScenario: BundleScenarioRecord
  ): string => {
    const rawLookupId = incomingPsId || `ps_imported_${fallbackScenario.id}`;
    if (parameterSetIdMap[rawLookupId]) {
      return parameterSetIdMap[rawLookupId];
    }

    const incomingPs = incomingPsRawMap.get(rawLookupId);
    const candidateParams: ParameterConfig = incomingPs
      ? (JSON.parse(JSON.stringify(incomingPs.parameters)) as ParameterConfig)
      : (JSON.parse(JSON.stringify(fallbackScenario.structured_data)) as ParameterConfig);

    const paramCheck = validateParametersDetailed(candidateParams);
    const safeParams = paramCheck.valid
      ? candidateParams
      : (JSON.parse(JSON.stringify(fallbackScenario.structured_data)) as ParameterConfig);

    const existingSameId = existingPsById.get(rawLookupId);
    if (
      existingSameId &&
      existingSameId.experiment_id === resolvedExpId &&
      JSON.stringify(canonicalizeValue(existingSameId.parameters)) ===
        JSON.stringify(canonicalizeValue(safeParams))
    ) {
      parameterSetIdMap[rawLookupId] = existingSameId.id;
      reusedParamSetsCount += 1;
      if (dupParamSets.length < MAX_DETAIL_ENTRIES) {
        dupParamSets.push({
          incoming_id: rawLookupId,
          matched_id: existingSameId.id,
          title: `ParameterSet (${fallbackScenario.generation_method})`,
          reason: "reused identical parameter set",
        });
      }
      return existingSameId.id;
    }

    const targetPsId = ensureUniqueSafeId(rawLookupId, usedPsIds, "ps");
    const newPs: ParameterSetRecord = {
      id: targetPsId,
      experiment_id: resolvedExpId,
      generation_method: incomingPs?.generation_method ?? fallbackScenario.generation_method,
      parameters: safeParams,
      generation_metadata: incomingPs?.generation_metadata ?? { imported: true },
      random_seed: incomingPs?.random_seed ?? fallbackScenario.random_seed,
      created_at: incomingPs?.created_at ?? fallbackScenario.created_at,
    };
    parameterSetIdMap[rawLookupId] = targetPsId;
    existingPsById.set(targetPsId, newPs);
    additionsParameterSets.push(newPs);
    return targetPsId;
  };

  for (let idx = 0; idx < parsed.scenarios.length; idx += 1) {
    const rawSc = parsed.scenarios[idx];
    const normalized = normalizeScenarioRecord(rawSc);
    if (!normalized.scenario) {
      invalidScenariosCount += 1;
      if (invalid.length < MAX_DETAIL_ENTRIES) {
        const rawObj = (rawSc && typeof rawSc === "object" ? rawSc : {}) as Record<string, unknown>;
        invalid.push({
          entity: "scenario",
          id: typeof rawObj.id === "string" ? rawObj.id : `scenario[${idx}]`,
          title: typeof rawObj.title === "string" ? rawObj.title : "Untitled Scenario",
          reasons: normalized.errors,
        });
      }
      continue;
    }

    const sc = normalized.scenario;
    const incomingId = sc.id;
    const fp = computeScenarioFingerprint(sc);
    const byIdMatch = existingScenarioById.get(incomingId);

    let matchedScenario: BundleScenarioRecord | undefined;
    let reason = "";

    if (scenarioByFingerprint.has(fp)) {
      matchedScenario = scenarioByFingerprint.get(fp);
      reason =
        byIdMatch && byIdMatch.id === matchedScenario?.id
          ? "matching scenario ID & trajectory content"
          : "matching scenario content fingerprint";
    } else if (
      byIdMatch &&
      normalizeTextKey(byIdMatch.title) === normalizeTextKey(sc.title)
    ) {
      matchedScenario = byIdMatch;
      reason = "matching scenario ID & title";
    }

    if (matchedScenario) {
      dupScenariosCount += 1;
      scenarioIdMap[incomingId] = matchedScenario.id;
      if (dupScenarios.length < MAX_DETAIL_ENTRIES) {
        dupScenarios.push({
          incoming_id: incomingId,
          matched_id: matchedScenario.id,
          title: sc.title,
          reason,
        });
      }
      continue;
    }

    const targetExpId = resolveExperiment(sc.experiment_id, sc);
    const targetPsId = resolveParameterSet(sc.parameter_set_id, targetExpId, sc);
    const targetScId = ensureUniqueSafeId(incomingId, usedScenarioIds, "sc");

    scenarioIdMap[incomingId] = targetScId;

    const preparedScenario: BundleScenarioRecord = {
      ...sc,
      id: targetScId,
      experiment_id: targetExpId,
      parameter_set_id: targetPsId,
    };

    // Remap embedded linked_signals IDs to canonical/target signal IDs
    if (Array.isArray(preparedScenario.linked_signals)) {
      preparedScenario.linked_signals = preparedScenario.linked_signals
        .slice(0, 20)
        .map((ls) => ({
          ...ls,
          signal_id: signalIdMap[ls.signal_id] ?? sanitizeTransferId(ls.signal_id, "sig"),
        }));
    }

    scenarioByFingerprint.set(fp, preparedScenario);
    existingScenarioById.set(targetScId, preparedScenario);
    additionsScenarios.push(preparedScenario);
  }

  // Second pass on accepted scenarios: remap parent_scenario_ids & anchor provenance signal IDs
  for (const sc of additionsScenarios) {
    sc.parent_scenario_ids = sc.parent_scenario_ids.map(
      (pid) => scenarioIdMap[pid] ?? pid
    );
    const prov = sc.assembled_data.provenance as Record<string, unknown>;
    if (Array.isArray(prov.parent_scenario_ids)) {
      prov.parent_scenario_ids = prov.parent_scenario_ids.map((pid) =>
        typeof pid === "string" ? scenarioIdMap[pid] ?? pid : pid
      );
    }
    if (Array.isArray(prov.root_ancestor_ids)) {
      prov.root_ancestor_ids = prov.root_ancestor_ids.map((pid) =>
        typeof pid === "string" ? scenarioIdMap[pid] ?? pid : pid
      );
    }
    if (Array.isArray(prov.anchor_signals)) {
      prov.anchor_signals = prov.anchor_signals.map((a) => {
        if (a && typeof a === "object" && typeof (a as Record<string, unknown>).signal_id === "string") {
          const rec = a as Record<string, unknown>;
          const sid = rec.signal_id as string;
          return { ...rec, signal_id: signalIdMap[sid] ?? sid };
        }
        return a;
      });
    }
  }

  // 3) Build remapped & deduplicated ParameterSetSignalLinks and ScenarioSignalLinks
  const existingPslKeys = new Set(
    (input.existing.parameterSetSignals ?? []).map(
      (l) => `${l.parameter_set_id}:${l.signal_id}`
    )
  );
  const additionsParameterSetSignals: ParameterSetSignalLink[] = [];
  for (const link of incomingParamSetSignalLinks) {
    const mappedPsId = parameterSetIdMap[link.parameter_set_id];
    const mappedSigId = signalIdMap[link.signal_id] ?? (existingSignalById.has(link.signal_id) ? link.signal_id : null);
    if (!mappedPsId || !mappedSigId) continue;
    const key = `${mappedPsId}:${mappedSigId}`;
    if (existingPslKeys.has(key)) continue;
    existingPslKeys.add(key);
    additionsParameterSetSignals.push({
      parameter_set_id: mappedPsId,
      signal_id: mappedSigId,
      influence_description: link.influence_description,
      influence_weight: link.influence_weight,
    });
  }

  const existingSslKeys = new Set(
    (input.existing.scenarioSignals ?? []).map(
      (l) => `${l.scenario_id}:${l.signal_id}`
    )
  );
  const additionsScenarioSignals: ScenarioSignalLink[] = [];
  const acceptedNewScenarioIds = new Set(additionsScenarios.map((s) => s.id));

  for (const link of incomingScenarioSignalLinks) {
    const mappedScId = scenarioIdMap[link.scenario_id];
    if (!mappedScId || !acceptedNewScenarioIds.has(mappedScId)) continue;
    const mappedSigId = signalIdMap[link.signal_id] ?? (existingSignalById.has(link.signal_id) ? link.signal_id : null);
    if (!mappedSigId) continue;
    const key = `${mappedScId}:${mappedSigId}`;
    if (existingSslKeys.has(key)) continue;
    existingSslKeys.add(key);
    additionsScenarioSignals.push({
      scenario_id: mappedScId,
      signal_id: mappedSigId,
      relationship_description: link.relationship_description,
    });
  }

  // Fallback: populate ScenarioSignalLinks from sc.linked_signals if bundle didn't include flat join array
  for (const sc of additionsScenarios) {
    if (!Array.isArray(sc.linked_signals)) continue;
    for (const ls of sc.linked_signals) {
      const targetSigId = ls.signal_id;
      if (!existingSignalById.has(targetSigId)) continue;
      const key = `${sc.id}:${targetSigId}`;
      if (!existingSslKeys.has(key)) {
        existingSslKeys.add(key);
        additionsScenarioSignals.push({
          scenario_id: sc.id,
          signal_id: targetSigId,
          relationship_description: ls.relationship_description,
        });
      }
    }
  }

  // 4) Remap & deduplicate ValidationRecords for accepted scenarios
  const usedVrIds = new Set<string>(
    (input.existing.validationRecords ?? []).map((v) => v.id)
  );
  const seenVrKeys = new Set<string>(
    (input.existing.validationRecords ?? []).map(
      (v) => `${v.scenario_id}:${v.validation_stage}:${v.validator_name}`
    )
  );
  const additionsValidations: ValidationRecord[] = [];
  let dupValidationsCount = 0;

  for (const rawVr of parsed.validationRecords) {
    if (!rawVr || typeof rawVr !== "object") continue;
    const r = rawVr as Record<string, unknown>;
    if (typeof r.scenario_id !== "string") continue;
    const mappedScId = scenarioIdMap[r.scenario_id];
    if (!mappedScId || !acceptedNewScenarioIds.has(mappedScId)) continue;

    const stage =
      r.validation_stage === "structural" ||
      r.validation_stage === "semantic" ||
      r.validation_stage === "consistency"
        ? r.validation_stage
        : "structural";
    const validatorName =
      typeof r.validator_name === "string" && r.validator_name.trim()
        ? r.validator_name.trim()
        : "Validator";
    const dedupKey = `${mappedScId}:${stage}:${validatorName}`;
    if (seenVrKeys.has(dedupKey)) {
      dupValidationsCount += 1;
      continue;
    }
    seenVrKeys.add(dedupKey);
    const vrId = ensureUniqueSafeId(r.id, usedVrIds, "vr");
    additionsValidations.push({
      id: vrId,
      scenario_id: mappedScId,
      validation_stage: stage,
      validator_name: validatorName,
      passed: Boolean(r.passed),
      errors: Array.isArray(r.errors) ? (JSON.parse(JSON.stringify(r.errors.slice(0, 20))) as ValidationRecord["errors"]) : [],
      warnings: Array.isArray(r.warnings) ? (JSON.parse(JSON.stringify(r.warnings.slice(0, 20))) as ValidationRecord["warnings"]) : [],
      correction_iteration:
        typeof r.correction_iteration === "number" && Number.isFinite(r.correction_iteration)
          ? Math.trunc(r.correction_iteration)
          : 0,
      execution_metadata:
        r.execution_metadata && typeof r.execution_metadata === "object"
          ? (JSON.parse(JSON.stringify(r.execution_metadata)) as Record<string, unknown>)
          : {},
      created_at:
        typeof r.created_at === "string" && r.created_at.trim()
          ? r.created_at.trim()
          : new Date().toISOString(),
    });
  }

  const totalNew =
    additionsSignals.length +
    additionsScenarios.length +
    additionsExperiments.length +
    additionsParameterSets.length +
    additionsValidations.length;
  const totalDuplicatesSkipped = dupSignalsCount + dupScenariosCount + dupValidationsCount;
  const totalInvalidSkipped = invalidSignalsCount + invalidScenariosCount;

  return {
    dry_run: dryRun,
    bundle_meta: parsed.meta,
    summary: {
      signals: {
        incoming: parsed.signals.length,
        to_import: additionsSignals.length,
        duplicates_skipped: dupSignalsCount,
        invalid_skipped: invalidSignalsCount,
      },
      scenarios: {
        incoming: parsed.scenarios.length,
        to_import: additionsScenarios.length,
        duplicates_skipped: dupScenariosCount,
        invalid_skipped: invalidScenariosCount,
      },
      experiments: {
        incoming: parsed.experiments.length,
        to_import: additionsExperiments.length,
        duplicates_skipped: reusedExperimentsCount,
        reused: reusedExperimentsCount,
        invalid_skipped: 0,
      },
      parameter_sets: {
        incoming: parsed.parameterSets.length,
        to_import: additionsParameterSets.length,
        duplicates_skipped: reusedParamSetsCount,
        reused: reusedParamSetsCount,
        invalid_skipped: 0,
      },
      validation_records: {
        incoming: parsed.validationRecords.length,
        to_import: additionsValidations.length,
        duplicates_skipped: dupValidationsCount,
        invalid_skipped: 0,
      },
      total_new_records: totalNew,
      total_duplicates_skipped: totalDuplicatesSkipped,
      total_invalid_skipped: totalInvalidSkipped,
    },
    duplicates: {
      signals: dupSignals,
      scenarios: dupScenarios,
      experiments: dupExperiments,
      parameter_sets: dupParamSets,
    },
    invalid,
    id_remaps: {
      signals: signalIdMap,
      scenarios: scenarioIdMap,
      experiments: experimentIdMap,
      parameter_sets: parameterSetIdMap,
    },
    additions: {
      experiments: additionsExperiments,
      parameterSets: additionsParameterSets,
      scenarios: additionsScenarios,
      validationRecords: additionsValidations,
      signals: additionsSignals,
      parameterSetSignals: additionsParameterSetSignals,
      scenarioSignals: additionsScenarioSignals,
    },
  };
}
