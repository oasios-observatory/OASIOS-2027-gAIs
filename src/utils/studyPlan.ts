import type {
  ExperimentSummary,
  GenerationMethod,
  PublicationState,
  ScenarioItem,
} from "../types";

export const STUDY_CORE_METHODS: GenerationMethod[] = [
  "speculative",
  "evidence_based",
  "multi_asi",
  "genetic",
];

export const STUDY_METHOD_LABELS: Record<GenerationMethod, string> = {
  speculative: "Speculative",
  evidence_based: "Evidence-Based",
  multi_asi: "Multi-ASI",
  genetic: "Genetic",
  controlled: "Controlled",
};

const STUDY_TAG_RE = /\[study:([a-z0-9][a-z0-9-]{0,47})\]/i;
const STUDY_NAME_RE = /^Study:\s*([^[\n—|]+?)(?:\s*\[study:[a-z0-9-]+\])?(?:\s*(?:—|\|)\s*(.*))?$/i;

export interface ParsedStudyTag {
  studyId: string;
  studyName: string;
  note: string | null;
}

export function normalizeStudyId(input: string): string {
  const slug = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "study";
}

export function formatStudyDescription(
  studyName: string,
  studyId: string,
  note?: string | null,
): string {
  const cleanName = studyName.replace(/[[\]\n—|]/g, " ").replace(/\s+/g, " ").trim();
  const cleanId = normalizeStudyId(studyId);
  const cleanNote = (note ?? "").trim();
  const header = `Study: ${cleanName || cleanId} [study:${cleanId}]`;
  return cleanNote ? `${header} — ${cleanNote}` : header;
}

export function parseStudyFromExperiment(exp: ExperimentSummary): ParsedStudyTag | null {
  const cfg = exp.configuration;
  const cfgId =
    cfg && typeof cfg.study_id === "string" && cfg.study_id.trim()
      ? normalizeStudyId(cfg.study_id)
      : null;
  const cfgName =
    cfg && typeof cfg.study_name === "string" && cfg.study_name.trim()
      ? cfg.study_name.trim()
      : null;

  const desc = (exp.description ?? "").trim();
  if (desc) {
    const tagMatch = STUDY_TAG_RE.exec(desc);
    const nameMatch = STUDY_NAME_RE.exec(desc);
    if (tagMatch) {
      const studyId = normalizeStudyId(tagMatch[1]);
      const studyName =
        nameMatch?.[1]?.trim() || cfgName || studyId.replace(/-/g, " ");
      const note = nameMatch?.[2]?.trim() || null;
      return { studyId, studyName, note };
    }
  }

  if (cfgId) {
    return {
      studyId: cfgId,
      studyName: cfgName || cfgId.replace(/-/g, " "),
      note: desc || null,
    };
  }

  return null;
}

export interface PlannedMethodRun {
  method: GenerationMethod;
  seed: number;
  count: number;
}

export function computeStudySeedPlan(
  baseSeed: number,
  methods: GenerationMethod[],
  countPerMethod: number,
): PlannedMethodRun[] {
  const safeBase = Number.isFinite(baseSeed) ? Math.trunc(baseSeed) : 1000;
  const safeCount = Math.max(1, Math.min(20, Math.trunc(countPerMethod) || 5));
  const stride = Math.max(100, safeCount * 10);
  return methods.map((method, idx) => ({
    method,
    seed: safeBase + idx * stride,
    count: safeCount,
  }));
}

export type StudyReadiness = "ready" | "attention" | "incomplete";

export interface StudyMethodSummary {
  method: GenerationMethod;
  experimentIds: string[];
  batchCount: number;
  scenarioCount: number;
  validatedCount: number;
  rejectedCount: number;
  blockedBatchCount: number;
  flaggedBatchCount: number;
  lowSampleBatchCount: number;
  gateState: PublicationState | "missing";
}

export interface StudyCohortSummary {
  studyId: string;
  studyName: string;
  experimentIds: string[];
  createdAt: string;
  updatedAt: string;
  totalScenarios: number;
  controlledCount: number;
  coreMethodsPresent: GenerationMethod[];
  missingCoreMethods: GenerationMethod[];
  byMethod: Record<GenerationMethod, StudyMethodSummary>;
  blockedBatchCount: number;
  flaggedBatchCount: number;
  lowSampleBatchCount: number;
  readiness: StudyReadiness;
}

function emptyMethodSummary(method: GenerationMethod): StudyMethodSummary {
  return {
    method,
    experimentIds: [],
    batchCount: 0,
    scenarioCount: 0,
    validatedCount: 0,
    rejectedCount: 0,
    blockedBatchCount: 0,
    flaggedBatchCount: 0,
    lowSampleBatchCount: 0,
    gateState: "missing",
  };
}

function worstGate(
  current: PublicationState | "missing",
  next: PublicationState,
): PublicationState {
  if (current === "blocked" || next === "blocked") return "blocked";
  if (current === "flagged" || next === "flagged") return "flagged";
  return "cleared";
}

export function buildStudySummaries(
  experiments: ExperimentSummary[],
  scenarios: ScenarioItem[],
): StudyCohortSummary[] {
  const scenariosByExp = new Map<string, ScenarioItem[]>();
  for (const sc of scenarios) {
    const list = scenariosByExp.get(sc.experiment_id) ?? [];
    list.push(sc);
    scenariosByExp.set(sc.experiment_id, list);
  }

  const buckets = new Map<
    string,
    {
      studyName: string;
      exps: ExperimentSummary[];
    }
  >();

  for (const exp of experiments) {
    const parsed = parseStudyFromExperiment(exp);
    if (!parsed) continue;
    const existing = buckets.get(parsed.studyId);
    if (existing) {
      existing.exps.push(exp);
      if (parsed.studyName && existing.studyName === parsed.studyId) {
        existing.studyName = parsed.studyName;
      }
    } else {
      buckets.set(parsed.studyId, {
        studyName: parsed.studyName,
        exps: [exp],
      });
    }
  }

  const summaries: StudyCohortSummary[] = [];

  for (const [studyId, bucket] of buckets.entries()) {
    const byMethod: Record<GenerationMethod, StudyMethodSummary> = {
      speculative: emptyMethodSummary("speculative"),
      evidence_based: emptyMethodSummary("evidence_based"),
      multi_asi: emptyMethodSummary("multi_asi"),
      genetic: emptyMethodSummary("genetic"),
      controlled: emptyMethodSummary("controlled"),
    };

    let createdAt = "";
    let updatedAt = "";
    let totalScenarios = 0;
    let controlledCount = 0;
    let blockedBatchCount = 0;
    let flaggedBatchCount = 0;
    let lowSampleBatchCount = 0;

    for (const exp of bucket.exps) {
      const stamp = exp.created_at || "";
      const doneStamp = exp.completed_at || stamp;
      if (!createdAt || (stamp && stamp < createdAt)) createdAt = stamp;
      if (!updatedAt || (doneStamp && doneStamp > updatedAt)) updatedAt = doneStamp;

      const expScenarios = scenariosByExp.get(exp.id) ?? [];
      const count = expScenarios.length || exp.counts?.scenarios_total || 0;
      const validated =
        expScenarios.length > 0
          ? expScenarios.filter((s) => s.status === "validated").length
          : exp.counts?.scenarios_validated ?? 0;
      const rejected =
        expScenarios.length > 0
          ? expScenarios.filter((s) => s.status === "rejected").length
          : exp.counts?.scenarios_rejected ?? 0;

      const slot = byMethod[exp.generation_method] ?? emptyMethodSummary(exp.generation_method);
      slot.experimentIds.push(exp.id);
      slot.batchCount += 1;
      slot.scenarioCount += count;
      slot.validatedCount += validated;
      slot.rejectedCount += rejected;

      const gateState: PublicationState =
        exp.diagnostic_gate?.publication_state ?? (rejected > 0 ? "flagged" : "cleared");
      slot.gateState = worstGate(slot.gateState, gateState);

      if (exp.generation_method === "controlled") {
        controlledCount += count;
      } else {
        totalScenarios += count;
        if (gateState === "blocked") {
          slot.blockedBatchCount += 1;
          blockedBatchCount += 1;
        } else if (gateState === "flagged") {
          slot.flaggedBatchCount += 1;
          flaggedBatchCount += 1;
        }
        if (count > 0 && count < 3) {
          slot.lowSampleBatchCount += 1;
          lowSampleBatchCount += 1;
        }
      }
      byMethod[exp.generation_method] = slot;
    }

    const coreMethodsPresent = STUDY_CORE_METHODS.filter(
      (m) => byMethod[m].batchCount > 0,
    );
    const missingCoreMethods = STUDY_CORE_METHODS.filter(
      (m) => byMethod[m].batchCount === 0,
    );

    let readiness: StudyReadiness;
    if (blockedBatchCount > 0 || lowSampleBatchCount > 0) {
      readiness = "attention";
    } else if (coreMethodsPresent.length >= 2) {
      readiness = "ready";
    } else {
      readiness = "incomplete";
    }

    summaries.push({
      studyId,
      studyName: bucket.studyName,
      experimentIds: bucket.exps.map((e) => e.id),
      createdAt,
      updatedAt,
      totalScenarios,
      controlledCount,
      coreMethodsPresent,
      missingCoreMethods,
      byMethod,
      blockedBatchCount,
      flaggedBatchCount,
      lowSampleBatchCount,
      readiness,
    });
  }

  return summaries.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export function buildStudyScenarioIdSet(
  studyId: string,
  experiments: ExperimentSummary[],
): Set<string> {
  const ids = new Set<string>();
  const target = normalizeStudyId(studyId);
  for (const exp of experiments) {
    const parsed = parseStudyFromExperiment(exp);
    if (parsed?.studyId === target) ids.add(exp.id);
  }
  return ids;
}
