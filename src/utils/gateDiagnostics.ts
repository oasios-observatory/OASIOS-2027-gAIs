import type {
  CollisionPair,
  DiagnosticGateAssessment,
  DiagnosticGateReason,
  ScenarioItem,
  SemanticWarningDetail,
  ValidationRecord,
} from "../types";
import { routeHref } from "./workflow";

export interface IssueGuidance {
  label: string;
  whatItMeans: string;
  howToFix: string;
}

export interface GateReasonGuide {
  title: string;
  whyItMatters: string;
  steps: string[];
}

export interface ScenarioIssueEntry {
  stage: string;
  severity: "error" | "warning";
  code: string;
  path: string;
  message: string;
  correctionIteration: number;
  guidance: IssueGuidance;
}

export type ScenarioGateRole = "blocking" | "flagged" | "info" | "clear";

export interface ScenarioDiagnosticRow {
  scenarioId: string;
  title: string;
  experimentId: string;
  modelName: string;
  generationMethod: string;
  status: string;
  role: ScenarioGateRole;
  badges: string[];
  semanticWarnings: ScenarioIssueEntry[];
  otherWarnings: ScenarioIssueEntry[];
  errors: ScenarioIssueEntry[];
  hardGatePairs: CollisionPair[];
  duplicatePairs: CollisionPair[];
  inheritedPairs: CollisionPair[];
  templateOverlapPairs: CollisionPair[];
  usesTop1Signal: boolean;
  isTemplatePadded: boolean;
  href: string;
}

const VALIDATION_GUIDANCE: Record<string, IssueGuidance> = {
  TEXT_PARAMETER_CONFLICT: {
    label: "Narrative contradicts parameters",
    whatItMeans: "The prose describes dynamics that clash with the scenario's numeric or categorical settings (e.g., claiming slow takeoff for a fast takeoff parameter).",
    howToFix: "Open the scenario to see the conflicting field. If using Ollama, regenerate with a lower temperature or rerun the experiment so the text aligns with the parameter vector.",
  },
  EVIDENCE_POLARITY_CONFLICT: {
    label: "Narrative contradicts linked evidence",
    whatItMeans: "The scenario claims the opposite direction of a linked real-world signal.",
    howToFix: "Inspect the linked signals in the scenario detail view and rerun the batch (or use Re-sample on evidence-based experiments) so the narrative matches the signal polarity.",
  },
  PARAMETER_MISMATCH: {
    label: "Output mismatches input settings",
    whatItMeans: "Key scenario attributes or tags do not match the structured parameter values recorded for this run.",
    howToFix: "Open the scenario and run the audit check to inspect exact field differences; regenerate the experiment if mismatch persists.",
  },
  OFF_DOMAIN_NARRATIVE: {
    label: "Off-topic narrative",
    whatItMeans: "The generated text drifts away from AI/ASI transition dynamics into unrelated material.",
    howToFix: "Rerun with a stronger/more specific model or deterministic fallback, and inspect the prompt context if using Ollama.",
  },
  INVENTED_ENTITY_NAME: {
    label: "Invented entity or institution (non-blocking)",
    whatItMeans: "The narrative mentions a possible fabricated proper noun instead of a descriptive institutional role. Shown for review only—does not count toward gate blocking.",
    howToFix: "Replace the name with a descriptive role (e.g., 'the grid operator') or regenerate if you want strictly generic institutional wording.",
  },
  BATCH_BOILERPLATE_DUPLICATE: {
    label: "Repeated prose inside batch",
    whatItMeans: "One or more narrative sections share high word overlap (> threshold) with another scenario in the same experiment.",
    howToFix: "Use a different random seed, generate fewer near-identical parameter sets, or enable Ollama with moderate temperature (~0.7–0.9) for distinct prose.",
  },
  BATCH_DUPLICATE_WILDCARDS: {
    label: "Repeated wildcards inside batch",
    whatItMeans: "The scenario's wildcard events closely match wildcards generated for a peer scenario in the same experiment.",
    howToFix: "Rerun with a new seed, spread the batch across distinct parameter regimes, or regenerate prose with Ollama.",
  },
  DUPLICATE_CONTENT: {
    label: "Duplicated text within scenario",
    whatItMeans: "Two sections inside the same scenario repeat nearly identical text.",
    howToFix: "Regenerate the scenario or inspect the repair log in Scenarios to see which section was copied.",
  },
  TITLE_SUMMARY_IDENTICAL: {
    label: "Title duplicates summary",
    whatItMeans: "The scenario title and summary contain essentially the same text.",
    howToFix: "Regenerate the scenario so the summary expands on the title.",
  },
  DUPLICATE_ITEM: {
    label: "Duplicate list entry",
    whatItMeans: "A list field (such as tags, drivers, or wildcards) repeats the same item.",
    howToFix: "Regenerate the scenario or delete the duplicate run.",
  },
  LOW_WORD_COUNT: {
    label: "Section too short",
    whatItMeans: "A required narrative section is too brief to be analytically useful.",
    howToFix: "Use a model that reliably produces full-length JSON responses (or deterministic-v2) and rerun the experiment.",
  },
  PLACEHOLDER_TEXT: {
    label: "Placeholder text left in output",
    whatItMeans: "The narrative still contains stub/placeholder wording (like 'TBD' or 'insert text').",
    howToFix: "Rerun the scenario with a different model or deterministic template.",
  },
  MODEL_META_TEXT: {
    label: "Model self-reference leaked",
    whatItMeans: "The output includes assistant meta-commentary (e.g., 'As an AI language model…' or JSON instructions).",
    howToFix: "Lower temperature or switch Ollama model, then rerun the batch.",
  },
  FORMATTING_ARTIFACT: {
    label: "Formatting artifact",
    whatItMeans: "Raw markdown fences, stray JSON tokens, or broken formatting appeared in the narrative text.",
    howToFix: "Use a model with better structured-output compliance or rerun with deterministic-v2.",
  },
  PARAMETER_DUMP: {
    label: "Raw parameter dump",
    whatItMeans: "The narrative pastes raw key=value settings instead of readable analysis.",
    howToFix: "Regenerate with a higher-quality model or deterministic fallback so prose reads naturally.",
  },
  PARAMETER_RECITAL: {
    label: "Mechanical parameter listing",
    whatItMeans: "The text reads like a checklist of parameter names and numbers rather than a scenario narrative.",
    howToFix: "Increase narrative variety (Ollama with temperature 0.75–0.9) or choose a stronger model.",
  },
  IDENTIFIER_LEAK: {
    label: "Internal ID leaked into prose",
    whatItMeans: "An internal code, UUID, or schema identifier appeared inside user-facing prose.",
    howToFix: "Rerun the scenario with a different seed or model.",
  },
  REPETITION_LOOP: {
    label: "Repetition loop detected",
    whatItMeans: "The model repeated phrases or sentences in a loop.",
    howToFix: "Lower Ollama temperature slightly (or switch model) and rerun the experiment.",
  },
  DOUBLED_WORD: {
    label: "Repeated consecutive word",
    whatItMeans: "Minor prose glitch where a word appeared twice in a row (e.g., 'the the').",
    howToFix: "Usually harmless individually, but it still counts against the strict semantic warning limit (0). Regenerate the scenario to clear the gate.",
  },
  ARTICLE_MISMATCH: {
    label: "Grammar article mismatch",
    whatItMeans: "Minor grammar issue ('a' vs 'an' before a vowel/consonant sound).",
    howToFix: "Regenerate the scenario to remove the warning and clear the strict 0-warning semantic gate.",
  },
  TAG_FORMAT: {
    label: "Invalid tag format",
    whatItMeans: "One or more regime tags do not follow the expected format.",
    howToFix: "Inspect the tags in Scenarios and rerun with a compliant model.",
  },
  TAG_CONTRADICTION: {
    label: "Contradictory regime tags",
    whatItMeans: "Two assigned regime tags contradict each other (e.g., incompatible takeoff or alignment tags).",
    howToFix: "Open the scenario to check the tag pair and rerun the experiment.",
  },
  TAG_MISSING: {
    label: "Expected tag missing",
    whatItMeans: "A regime tag implied by the structured parameters is missing.",
    howToFix: "Rerun the scenario or inspect the repair history in Scenarios.",
  },
  TAG_EXTRA: {
    label: "Unexpected extra tag",
    whatItMeans: "A regime tag appears that is not supported by the scenario's parameters.",
    howToFix: "Rerun the scenario so tags match the parameter settings.",
  },
  SUBSTANTIVE_REPAIR_COLLISION_REJECTED: {
    label: "Auto-repair collided with peer",
    whatItMeans: "Automatic repair attempted to fix this scenario, but the repaired prose matched another scenario too closely and was rejected.",
    howToFix: "Run a fresh experiment with a new seed (and/or Ollama) instead of relying on repair fallback.",
  },
};

export function getValidationIssueGuidance(code: string): IssueGuidance {
  return (
    VALIDATION_GUIDANCE[code] ?? {
      label: code.replaceAll("_", " ").toLowerCase(),
      whatItMeans: "The automated validator flagged this field for manual review.",
      howToFix: "Open the scenario in Scenarios, inspect the flagged field and validation log, and rerun with a new seed or model if needed.",
    }
  );
}

const GATE_REASON_GUIDES: Record<string, GateReasonGuide> = {
  SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED: {
    title: "Non-entity semantic warning rate exceeded",
    whyItMatters: "The publication gate caps non-entity semantic warnings per validated scenario so contradictory or glitched prose is caught proportionally across small batches and large corpora. Entity-name warnings stay visible but never block.",
    steps: [
      "Check the culprit list below for scenarios tagged with non-entity semantic warnings (marked BLOCKING).",
      "Expand each culprit to see the exact warning code, field path, raw message, and fix tip.",
      "Open the scenario in Scenarios to inspect its full text and repair history.",
      "To clear the batch: delete/archive the offending run or rerun a new experiment with a different seed (or adjust Ollama model/temperature).",
    ],
  },
  DUPLICATE_NARRATIVE: {
    title: "Exact or near-identical scenario pair(s) detected",
    whyItMatters: "Two scenarios share >= 98% identical prose across sections. Duplicates artificially inflate batch counts and always block publication across all methods.",
    steps: [
      "Open the Colliding & Overlapping Pairs table below and filter by 'Duplicates'.",
      "Click any pair row to compare both scenarios side by side with shared words highlighted.",
      "Remove or archive the duplicate run (often caused by re-running the same preset/seed), then re-run 'Reassess current batch'.",
    ],
  },
  BOILERPLATE_RATE_EXCEEDED: {
    title: "Too many scenarios share boilerplate phrasing",
    whyItMatters: "Unrelated scenarios sharing high text or wildcard overlap reduce the diversity of scenarios available for analysis.",
    steps: [
      "Filter the pairs table below by 'Hard-gate' to see which scenarios actually count toward the limit (informational template overlap does not block).",
      "Click a colliding pair to compare the exact matching sections side by side.",
      "For experiments using deterministic templates, try generating finalist scenarios with Ollama (moderate temperature) or spreading parameters with a new seed.",
      "When viewing the pooled report, inspect each experiment individually before deleting runs.",
    ],
  },
  TOP1_PROVENANCE_CAPTURE_EXCEEDED: {
    title: "One signal dominates too many evidence scenarios",
    whyItMatters: "If a single signal drives more than the maximum share of evidence-based scenarios, results reflect one news item instead of balanced evidence.",
    steps: [
      "Look for scenarios tagged 'Uses top-1 signal' in the list below.",
      "In the Experiments tab, click 'Re-sample' to generate a fresh stratified batch while keeping this batch for audit.",
      "Adding more diverse signals (or lowering relevance skew) also reduces concentration.",
    ],
  },
  EVIDENCE_COHORT_LOW_N_EFF: {
    title: "Evidence scenarios cluster too closely (low n_eff)",
    whyItMatters: "Effective sample size (n_eff) drops when scenarios have nearly identical 30-dimension parameter vectors.",
    steps: [
      "Click 'Re-sample' in the Experiments tab to generate a better-spread evidence batch (original batch is kept for audit).",
      "Run at least 5 scenarios per batch so diversity metrics stabilize.",
    ],
  },
  BATCH_COHORT_LOW_N_EFF: {
    title: "Batch scenarios are too similar (low n_eff)",
    whyItMatters: "Even when several scenarios exist, near-identical parameters collapse effective diversity below the minimum threshold.",
    steps: [
      "Run a new experiment with a different random seed or wider parameter variation.",
      "For evidence-based batches, use 'Re-sample' in the Experiments tab.",
    ],
  },
  EVIDENCE_LOW_SAMPLE_COUNT: {
    title: "Small evidence batch (< 3 scenarios)",
    whyItMatters: "With fewer than 3 evidence scenarios, n_eff mathematically cannot reach 3.0 regardless of scenario quality.",
    steps: [
      "Click 'Run larger batch' in the Experiments tab (recommended: 5+ scenarios).",
      "This is a sample-size flag, not necessarily a text-quality flaw.",
    ],
  },
  EVIDENCE_COHORT_ADVISORY_N_EFF: {
    title: "Diversity passes floor but below stability target",
    whyItMatters: "The evidence cohort passes the blocking floor, but a larger pool improves statistical stability.",
    steps: [
      "Optional: run additional stratified evidence-based experiments when ready.",
    ],
  },
  BATCH_HAS_REJECTED_SCENARIOS: {
    title: "One or more scenarios failed validation",
    whyItMatters: "Rejected scenarios are excluded from validated counts, signaling generation instability that is worth reviewing.",
    steps: [
      "Check scenarios tagged 'Rejected' in the list below and expand them to view exact validation errors.",
      "Switch to a more reliable model (or deterministic-v2) if repeated runs fail structural or consistency checks.",
    ],
  },
  NON_SEMANTIC_WARNINGS_PRESENT: {
    title: "Non-semantic validator warnings recorded",
    whyItMatters: "Structural or consistency checks attached soft warnings to validated scenarios. These flag rather than block publication.",
    steps: [
      "Expand scenarios marked FLAGGED below to review the warning messages.",
      "Most are informational; rerun if you want a completely clean validation log.",
    ],
  },
  UNVERIFIED_SOURCE_SHARE_EXCEEDED: {
    title: "High share of unverified sources",
    whyItMatters: "Too large a fraction of pooled signals come from unverified, crowd, or code-artifact feeds.",
    steps: [
      "Open Discover → Source Governance to review or exclude noisy feeds.",
      "Ingest additional peer-reviewed or editorial feeds before publishing the pooled report.",
    ],
  },
  SINGLE_UNVERIFIED_SOURCE_CAP_EXCEEDED: {
    title: "One unverified source has too large a share",
    whyItMatters: "A single unverified feed dominates the corpus above the per-source cap.",
    steps: [
      "Open Discover → Source Governance to inspect or throttle that feed.",
    ],
  },
};

export function getGateReasonGuide(reason: DiagnosticGateReason): GateReasonGuide {
  return (
    GATE_REASON_GUIDES[reason.code] ?? {
      title: reason.code.replaceAll("_", " "),
      whyItMatters: reason.message,
      steps: [
        "Inspect the scenarios and colliding pairs listed below to pinpoint the affected items.",
        "Open the relevant scenario in Scenarios, adjust settings or rerun the experiment, then reassess.",
      ],
    }
  );
}

export function scenarioDeepLink(experimentId: string, scenarioId: string): string {
  return routeHref(
    "scenarios",
    new URLSearchParams({ experiment: experimentId, scenario: scenarioId }).toString(),
  );
}

function hasTemplatePadding(meta: unknown): boolean {
  if (!meta || typeof meta !== "object") return false;
  const sources = (meta as Record<string, unknown>).repair_sources;
  if (!sources || typeof sources !== "object") return false;
  return Object.values(sources as Record<string, unknown>).some((v) => v === "template_padding");
}

function latestValidationRecordsByStage(
  validationRecords: ValidationRecord[],
  scenarioIds: Set<string>,
): ValidationRecord[] {
  const map = new Map<string, ValidationRecord>();
  for (const vr of validationRecords) {
    if (!scenarioIds.has(vr.scenario_id)) continue;
    const key = `${vr.scenario_id}::${vr.validation_stage}`;
    const prev = map.get(key);
    if (!prev || vr.correction_iteration >= prev.correction_iteration) {
      map.set(key, vr);
    }
  }
  return [...map.values()];
}

export function buildScenarioDiagnostics(input: {
  scenarios: ScenarioItem[];
  validationRecords: ValidationRecord[];
  gate?: DiagnosticGateAssessment | null;
  includeControlled?: boolean;
}): ScenarioDiagnosticRow[] {
  const { validationRecords, gate, includeControlled = false } = input;
  const scoped = includeControlled
    ? input.scenarios
    : input.scenarios.filter((s) => s.generation_method !== "controlled");

  const scenarioIds = new Set(scoped.map((s) => s.id));
  const latestVrs = latestValidationRecordsByStage(validationRecords, scenarioIds);

  const semBySc = new Map<string, ScenarioIssueEntry[]>();
  const otherWarnBySc = new Map<string, ScenarioIssueEntry[]>();
  const errBySc = new Map<string, ScenarioIssueEntry[]>();
  const paddedSet = new Set<string>();

  for (const sc of scoped) {
    if (hasTemplatePadding(sc.assembled_data?.validation)) {
      paddedSet.add(sc.id);
    }
  }

  for (const vr of latestVrs) {
    if (hasTemplatePadding(vr.execution_metadata)) {
      paddedSet.add(vr.scenario_id);
    }
    for (const w of vr.warnings ?? []) {
      const entry: ScenarioIssueEntry = {
        stage: vr.validation_stage,
        severity: "warning",
        code: w.code,
        path: w.path ?? "",
        message: w.message,
        correctionIteration: vr.correction_iteration,
        guidance: getValidationIssueGuidance(w.code),
      };
      if (vr.validation_stage === "semantic") {
        const list = semBySc.get(vr.scenario_id) ?? [];
        list.push(entry);
        semBySc.set(vr.scenario_id, list);
      } else {
        const list = otherWarnBySc.get(vr.scenario_id) ?? [];
        list.push(entry);
        otherWarnBySc.set(vr.scenario_id, list);
      }
    }
    for (const err of vr.errors ?? []) {
      const entry: ScenarioIssueEntry = {
        stage: vr.validation_stage,
        severity: "error",
        code: err.code,
        path: err.path ?? "",
        message: err.message,
        correctionIteration: vr.correction_iteration,
        guidance: getValidationIssueGuidance(err.code),
      };
      const list = errBySc.get(vr.scenario_id) ?? [];
      list.push(entry);
      errBySc.set(vr.scenario_id, list);
    }
  }

  // Fallback: if gate carries semantic_warning_details and validationRecords didn't have them
  const detailsFromGate: SemanticWarningDetail[] = gate?.semantic_warning_details ?? [];
  for (const d of detailsFromGate) {
    if (!scenarioIds.has(d.scenario_id)) continue;
    const existing = semBySc.get(d.scenario_id) ?? [];
    const dup = existing.some(
      (x) =>
        x.code === d.code &&
        x.path === (d.field_path ?? "") &&
        x.message === d.message,
    );
    if (!dup) {
      existing.push({
        stage: "semantic",
        severity: d.severity === "error" ? "error" : "warning",
        code: d.code,
        path: d.field_path ?? "",
        message: d.message,
        correctionIteration: d.correction_iteration,
        guidance: getValidationIssueGuidance(d.code),
      });
      semBySc.set(d.scenario_id, existing);
    }
  }

  const pairs = gate?.colliding_pairs ?? [];
  const top1SignalId = gate?.metrics.top1_signal_id ?? null;
  const top1Exceeded =
    gate?.blocking_reasons.some((r) => r.code === "TOP1_PROVENANCE_CAPTURE_EXCEEDED") ?? false;
  const boilerplateExceeded =
    gate?.blocking_reasons.some((r) => r.code === "BOILERPLATE_RATE_EXCEEDED") ?? false;
  const semBlockRate = gate?.thresholds.semantic_warnings_per_scenario_block_threshold;
  const semRate = gate?.metrics.semantic_warnings_per_scenario;
  const semBlockLimit = gate?.thresholds.semantic_warnings_block_threshold ?? 12;
  const totalSemWarnings = gate?.metrics.semantic_warnings_on_validated ?? 0;
  const semExceeded =
    gate?.blocking_reasons.some((r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED") ??
    (semBlockRate != null && semRate != null
      ? semRate > semBlockRate
      : totalSemWarnings > semBlockLimit);

  const rows: ScenarioDiagnosticRow[] = scoped.map((sc) => {
    const scPairs = pairs.filter((p) => p.scenario_a_id === sc.id || p.scenario_b_id === sc.id);
    const duplicatePairs = scPairs.filter((p) => p.exact_duplicate || p.near_duplicate);
    const hardGatePairs = scPairs.filter(
      (p) => !p.exact_duplicate && !p.near_duplicate && p.contributes_to_hard_gate && !p.template_overlap,
    );
    const templateOverlapPairs = scPairs.filter((p) => Boolean(p.template_overlap));
    const inheritedPairs = scPairs.filter(
      (p) => !p.exact_duplicate && !p.near_duplicate && !p.contributes_to_hard_gate && !p.template_overlap,
    );

    const semanticWarnings = sc.status === "validated" ? (semBySc.get(sc.id) ?? []) : [];
    const entityWarnings = semanticWarnings.filter((w) => w.code === "INVENTED_ENTITY_NAME");
    const nonEntitySemanticWarnings = semanticWarnings.filter((w) => w.code !== "INVENTED_ENTITY_NAME");
    const rejectedSemWarnings = sc.status !== "validated" ? (semBySc.get(sc.id) ?? []) : [];
    const otherWarnings = otherWarnBySc.get(sc.id) ?? [];
    const errors = [...(errBySc.get(sc.id) ?? []), ...rejectedSemWarnings];

    const usesTop1Signal = Boolean(
      top1SignalId && (sc.linked_signals ?? []).some((l) => l.signal_id === top1SignalId),
    );
    const isTemplatePadded = paddedSet.has(sc.id);

    const badges: string[] = [];
    let role: ScenarioGateRole = "clear";

    if (duplicatePairs.length > 0) {
      role = "blocking";
      const hasExact = duplicatePairs.some((p) => p.exact_duplicate);
      badges.push(
        hasExact
          ? `Exact duplicate (${duplicatePairs.length})`
          : `Near duplicate (${duplicatePairs.length})`,
      );
    }
    if (nonEntitySemanticWarnings.length > 0) {
      role = semExceeded ? "blocking" : role === "blocking" ? "blocking" : "flagged";
      badges.push(
        `${nonEntitySemanticWarnings.length} semantic warning${nonEntitySemanticWarnings.length === 1 ? "" : "s"}`,
      );
    }
    if (entityWarnings.length > 0) {
      if (role === "clear") role = "info";
      badges.push(
        `${entityWarnings.length} entity warning${entityWarnings.length === 1 ? "" : "s"} (non-blocking)`,
      );
    }
    if (hardGatePairs.length > 0) {
      if (boilerplateExceeded) role = "blocking";
      else if (role === "clear") role = "flagged";
      badges.push(
        `${hardGatePairs.length} boilerplate match${hardGatePairs.length === 1 ? "" : "es"}`,
      );
    }
    if (usesTop1Signal && top1Exceeded) {
      role = "blocking";
      badges.push("Uses top-1 signal");
    } else if (usesTop1Signal && gate?.metrics.top1_provenance_capture_pct) {
      badges.push("Uses top-1 signal");
    }
    if (sc.status === "rejected") {
      if (role === "clear") role = "flagged";
      badges.push("Rejected");
    } else if (otherWarnings.length > 0) {
      if (role === "clear") role = "flagged";
      badges.push(
        `${otherWarnings.length} other warning${otherWarnings.length === 1 ? "" : "s"}`,
      );
    }
    if (inheritedPairs.length > 0) {
      if (role === "clear") role = "info";
      badges.push(`Inherited overlap (${inheritedPairs.length})`);
    }
    if (templateOverlapPairs.length > 0) {
      if (role === "clear") role = "info";
      badges.push(`Template overlap (${templateOverlapPairs.length} info)`);
    }
    if (isTemplatePadded) {
      if (role === "clear") role = "info";
      badges.push("Template-padded");
    }

    return {
      scenarioId: sc.id,
      title: sc.title || sc.id,
      experimentId: sc.experiment_id,
      modelName: sc.model_name || "unknown",
      generationMethod: sc.generation_method,
      status: sc.status,
      role,
      badges,
      semanticWarnings,
      otherWarnings,
      errors,
      hardGatePairs,
      duplicatePairs,
      inheritedPairs,
      templateOverlapPairs,
      usesTop1Signal,
      isTemplatePadded,
      href: scenarioDeepLink(sc.experiment_id, sc.id),
    };
  });

  const roleRank: Record<ScenarioGateRole, number> = {
    blocking: 0,
    flagged: 1,
    info: 2,
    clear: 3,
  };

  return rows.sort((a, b) => {
    if (roleRank[a.role] !== roleRank[b.role]) return roleRank[a.role] - roleRank[b.role];
    const scoreA = a.duplicatePairs.length * 10 + a.semanticWarnings.length * 5 + a.hardGatePairs.length * 3 + a.errors.length * 2;
    const scoreB = b.duplicatePairs.length * 10 + b.semanticWarnings.length * 5 + b.hardGatePairs.length * 3 + b.errors.length * 2;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return a.title.localeCompare(b.title);
  });
}

export function formatPairPolicy(p: CollisionPair): {
  label: string;
  tone: "blocking" | "warn" | "info";
  explanation: string;
} {
  if (p.exact_duplicate) {
    return {
      label: "Exact duplicate",
      tone: "blocking",
      explanation: "Sections match word-for-word. Always blocks publication regardless of method or relationship.",
    };
  }
  if (p.near_duplicate) {
    return {
      label: "Near duplicate (>=98%)",
      tone: "blocking",
      explanation: "At least 4 sections are >= 98% identical. Always blocks publication regardless of method or relationship.",
    };
  }
  if (p.template_overlap) {
    return {
      label: "Template overlap (info)",
      tone: "info",
      explanation: "Both scenarios use the deterministic template across different experiments with distinct parameters. Shown for transparency only—does not block the gate.",
    };
  }
  if (p.contributes_to_hard_gate) {
    return {
      label: "Hard-gate boilerplate",
      tone: "blocking",
      explanation: "Shared phrasing between unrelated scenarios counts against the unrelated boilerplate limit (max 10%).",
    };
  }
  return {
    label: "Inherited lineage",
    tone: "warn",
    explanation: "Parent/child or sibling scenarios share phrasing from a common ancestor. Reported for review; does not count against the unrelated boilerplate limit.",
  };
}
