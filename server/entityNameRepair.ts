import type {
  ParameterConfig,
  ScenarioPayload,
  ValidationIssue,
} from "./types.ts";
import {
  detectTextParameterConflicts,
  loadValidationSettings,
  runSemanticValidation,
} from "./validationEngine.ts";

export interface EntityRepairChangeEntry {
  old_name: string;
  new_role: string;
  fields_changed: string[];
}

export interface EntityNameRepairLog {
  repaired_at: string;
  source_scenario_id?: string | null;
  version_number?: number;
  method: "llm_reprompt" | "deterministic_role_map" | "hybrid";
  replacements: EntityRepairChangeEntry[];
  changed_fields: string[];
  rejected_reasons: string[];
  accepted: boolean;
}

export interface RepromptFieldArgs {
  fieldPath: string;
  text: string;
  oldName: string;
  newRole: string;
  allMappings: Array<{ oldName: string; newRole: string }>;
}

export interface RepairInventedEntityNamesOptions {
  payload: ScenarioPayload;
  parameters: ParameterConfig;
  allowedProperNouns?: string[];
  targetNames?: string[];
  roleOverrides?: Record<string, string>;
  repromptField?: (args: RepromptFieldArgs) => Promise<string | null>;
  allowDeterministicFallback?: boolean;
  sourceScenarioId?: string | null;
  versionNumber?: number;
}

export interface RepairInventedEntityNamesResult {
  payload: ScenarioPayload;
  accepted: boolean;
  changed: boolean;
  log: EntityNameRepairLog;
  remainingWarnings: ValidationIssue[];
}

const ENTITY_MSG_RE = /Capitalized entity name '([^']+)'/;

const ROLE_PATTERNS: Array<{ re: RegExp; role: string }> = [
  { re: /\b(grid|power|electricity|substation|utility|transmission|energy|kilowatt|gigawatt)\b/i, role: "the grid operator" },
  { re: /\b(chip|silicon|wafer|foundry|semiconductor|lithography|hardware|gpu)\b/i, role: "the chip manufacturer" },
  { re: /\b(bank|clearing|settlement|finance|financial|treasury|credit|exchange|market)\b/i, role: "the financial institution" },
  { re: /\b(hospital|health|healthcare|clinic|patient|medical|biotech|pharma)\b/i, role: "the healthcare provider" },
  { re: /\b(regulator|regulatory|ministry|agency|tribunal|commission|oversight|board|inspector|audit)\b/i, role: "the regulatory authority" },
  { re: /\b(defense|military|command|pentagon|missile|naval|airspace|intelligence)\b/i, role: "the defense agency" },
  { re: /\b(shipping|port|logistics|freight|rail|airline|transit|corridor|cargo)\b/i, role: "the logistics operator" },
  { re: /\b(telecom|network|fiber|subsea|cable|satellite|orbital|cloud|datacenter)\b/i, role: "the infrastructure operator" },
  { re: /\b(lab|laboratory|model|training|research|compute|cluster|weights|frontier)\b/i, role: "the frontier lab" },
  { re: /\b(consortium|alliance|coalition|treaty|accord|compact)\b/i, role: "the multilateral consortium" },
  { re: /\b(university|institute|academy|campus|faculty)\b/i, role: "the research institute" },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildWholeWordRegex(name: string): RegExp {
  return new RegExp(`\\b${escapeRegExp(name)}\\b`, "g");
}

function extractEntityNameFromWarning(warning: ValidationIssue): string | null {
  if (warning.code !== "INVENTED_ENTITY_NAME") return null;
  const match = ENTITY_MSG_RE.exec(warning.message);
  return match ? match[1] : null;
}

function listAllTextFields(payload: ScenarioPayload): Array<[string, string]> {
  const fields: Array<[string, string]> = [
    ["title", payload.title],
    ["executive_summary", payload.executive_summary],
    ["narrative_arcs.catalyst", payload.narrative_arcs.catalyst],
    ["narrative_arcs.acceleration", payload.narrative_arcs.acceleration],
    ["narrative_arcs.inflection_point", payload.narrative_arcs.inflection_point],
    ["narrative_arcs.stabilization", payload.narrative_arcs.stabilization],
    ["implications.economic", payload.implications.economic],
    ["implications.geopolitical", payload.implications.geopolitical],
    ["implications.societal", payload.implications.societal],
    ["implications.alignment", payload.implications.alignment],
  ];
  payload.wildcards.forEach((wc, idx) => {
    fields.push([`wildcards[${idx}]`, wc]);
  });
  return fields;
}

function setTextField(payload: ScenarioPayload, fieldPath: string, value: string): void {
  if (fieldPath === "title") {
    payload.title = value;
    return;
  }
  if (fieldPath === "executive_summary") {
    payload.executive_summary = value;
    return;
  }
  const wcMatch = /^wildcards\[(\d+)\]$/.exec(fieldPath);
  if (wcMatch) {
    const idx = Number(wcMatch[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < payload.wildcards.length) {
      payload.wildcards[idx] = value;
    }
    return;
  }
  const [group, key] = fieldPath.split(".") as ["narrative_arcs" | "implications", string];
  if ((group === "narrative_arcs" || group === "implications") && payload[group]) {
    (payload[group] as Record<string, string>)[key] = value;
  }
}

export function inferDescriptiveRole(contextText: string): string {
  for (const entry of ROLE_PATTERNS) {
    if (entry.re.test(contextText)) {
      return entry.role;
    }
  }
  return "the unnamed organization";
}

export function findUndeclaredEntityNames(
  payload: ScenarioPayload,
  parameters: ParameterConfig,
  allowedProperNouns?: string[],
): {
  names: string[];
  fieldsByName: Record<string, string[]>;
  warnings: ValidationIssue[];
} {
  const settings = loadValidationSettings();
  const report = runSemanticValidation(
    payload as unknown as Record<string, unknown>,
    settings.semantic.min_section_words,
    settings.semantic.min_summary_words,
    settings.semantic.duplicate_similarity_threshold,
    { parameters, allowedProperNouns },
  );
  const warnings = report.warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME");
  const uniqueNames: string[] = [];
  const seen = new Set<string>();
  for (const w of warnings) {
    const name = extractEntityNameFromWarning(w);
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      uniqueNames.push(name);
    }
  }

  const allFields = listAllTextFields(payload);
  const fieldsByName: Record<string, string[]> = {};
  for (const name of uniqueNames) {
    const re = buildWholeWordRegex(name);
    fieldsByName[name] = allFields
      .filter(([, text]) => {
        re.lastIndex = 0;
        return re.test(text);
      })
      .map(([fp]) => fp);
  }

  return { names: uniqueNames, fieldsByName, warnings };
}

export function replaceEntityNameEverywhere(
  payload: ScenarioPayload,
  oldName: string,
  newRole: string,
): { payload: ScenarioPayload; changedFields: string[] } {
  const next: ScenarioPayload = structuredClone(payload);
  const re = buildWholeWordRegex(oldName);
  const changedFields: string[] = [];
  for (const [fp, text] of listAllTextFields(next)) {
    re.lastIndex = 0;
    if (re.test(text)) {
      re.lastIndex = 0;
      const updated = text.replace(re, newRole);
      if (updated !== text) {
        setTextField(next, fp, updated);
        changedFields.push(fp);
      }
    }
  }
  return { payload: next, changedFields };
}

function collectEntityWarningNames(
  payload: ScenarioPayload,
  parameters: ParameterConfig,
  allowedProperNouns?: string[],
): { names: Set<string>; warnings: ValidationIssue[]; lowWordErrors: Set<string> } {
  const settings = loadValidationSettings();
  const report = runSemanticValidation(
    payload as unknown as Record<string, unknown>,
    settings.semantic.min_section_words,
    settings.semantic.min_summary_words,
    settings.semantic.duplicate_similarity_threshold,
    { parameters, allowedProperNouns },
  );
  const warnings = report.warnings.filter((w) => w.code === "INVENTED_ENTITY_NAME");
  const names = new Set<string>();
  for (const w of warnings) {
    const n = extractEntityNameFromWarning(w);
    if (n) names.add(n.toLowerCase());
  }
  const lowWordErrors = new Set(
    report.errors
      .filter((e) => e.code === "LOW_WORD_COUNT")
      .map((e) => `${e.path ?? ""}`),
  );
  return { names, warnings, lowWordErrors };
}

function collectConflictKeys(
  payload: ScenarioPayload,
  parameters: ParameterConfig,
): Set<string> {
  const conflicts = detectTextParameterConflicts(
    payload as unknown as Record<string, unknown>,
    parameters,
  );
  return new Set(conflicts.map((c) => `${c.code}::${c.path ?? ""}::${c.message}`));
}

export function buildEntityRepairPrompt(args: RepromptFieldArgs): string {
  return [
    `Replace ONLY occurrences of "${args.oldName}" in the field "${args.fieldPath}" with the descriptive role "${args.newRole}".`,
    "Change nothing else: keep every other word, sentence, number, and punctuation identical.",
    "Do not introduce any new proper nouns or organization names.",
    "",
    `Current text: ${JSON.stringify(args.text)}`,
    "",
    `Return ONLY a JSON object: {"${args.fieldPath}": "<updated text>"}`,
  ].join("\n");
}

function validateRepairCandidate(input: {
  original: ScenarioPayload;
  candidate: ScenarioPayload;
  parameters: ParameterConfig;
  oldName: string;
  originalNames: Set<string>;
  originalLowWords: Set<string>;
  originalConflicts: Set<string>;
  allowedProperNouns?: string[];
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const oldRe = buildWholeWordRegex(input.oldName);
  const remainingFields = listAllTextFields(input.candidate)
    .filter(([, text]) => {
      oldRe.lastIndex = 0;
      return oldRe.test(text);
    })
    .map(([fp]) => fp);
  if (remainingFields.length > 0) {
    reasons.push(
      `Name "${input.oldName}" still appears in ${remainingFields.join(", ")}.`,
    );
  }

  const afterSem = collectEntityWarningNames(
    input.candidate,
    input.parameters,
    input.allowedProperNouns,
  );
  if (afterSem.names.has(input.oldName.toLowerCase())) {
    reasons.push(`INVENTED_ENTITY_NAME warning for "${input.oldName}" still present.`);
  }
  const newNames = [...afterSem.names].filter((n) => !input.originalNames.has(n));
  if (newNames.length > 0) {
    reasons.push(`Introduced new entity name(s): ${newNames.join(", ")}.`);
  }

  const newLowWords = [...afterSem.lowWordErrors].filter(
    (fp) => !input.originalLowWords.has(fp),
  );
  if (newLowWords.length > 0) {
    reasons.push(`Length minimum no longer met in: ${newLowWords.join(", ")}.`);
  }

  const afterConflicts = collectConflictKeys(input.candidate, input.parameters);
  const newConflicts = [...afterConflicts].filter((c) => !input.originalConflicts.has(c));
  if (newConflicts.length > 0) {
    reasons.push(`Introduced ${newConflicts.length} new parameter conflict(s).`);
  }

  return { ok: reasons.length === 0, reasons };
}

export async function repairInventedEntityNames(
  options: RepairInventedEntityNamesOptions,
): Promise<RepairInventedEntityNamesResult> {
  const {
    parameters,
    allowedProperNouns,
    roleOverrides = {},
    repromptField,
    allowDeterministicFallback = true,
    sourceScenarioId = null,
    versionNumber,
  } = options;
  const originalPayload: ScenarioPayload = structuredClone(options.payload);
  const detected = findUndeclaredEntityNames(
    originalPayload,
    parameters,
    allowedProperNouns,
  );

  // Build ordered unique target names (detected + any explicitly requested targetNames that exist in text)
  const targetNames: string[] = [...detected.names];
  const targetLower = new Set(targetNames.map((n) => n.toLowerCase()));
  for (const extra of options.targetNames ?? []) {
    const clean = extra.trim();
    if (!clean || targetLower.has(clean.toLowerCase())) continue;
    const re = buildWholeWordRegex(clean);
    if (listAllTextFields(originalPayload).some(([, t]) => { re.lastIndex = 0; return re.test(t); })) {
      targetNames.push(clean);
      targetLower.add(clean.toLowerCase());
    }
  }

  if (targetNames.length === 0) {
    return {
      payload: originalPayload,
      accepted: false,
      changed: false,
      log: {
        repaired_at: new Date().toISOString(),
        source_scenario_id: sourceScenarioId,
        version_number: versionNumber,
        method: repromptField ? "hybrid" : "deterministic_role_map",
        replacements: [],
        changed_fields: [],
        rejected_reasons: [],
        accepted: false,
      },
      remainingWarnings: detected.warnings,
    };
  }

  const allTextFields = listAllTextFields(originalPayload);
  const originalSem = collectEntityWarningNames(
    originalPayload,
    parameters,
    allowedProperNouns,
  );
  const originalNamesSet = new Set([
    ...originalSem.names,
    ...targetNames.map((n) => n.toLowerCase()),
  ]);
  const originalConflicts = collectConflictKeys(originalPayload, parameters);

  const mappings: Array<{ oldName: string; newRole: string }> = targetNames.map((oldName) => {
    const overrideKey = Object.keys(roleOverrides).find(
      (k) => k.toLowerCase() === oldName.toLowerCase(),
    );
    const override = overrideKey ? roleOverrides[overrideKey].trim() : "";
    if (override) {
      return { oldName, newRole: override };
    }
    const re = buildWholeWordRegex(oldName);
    const context = allTextFields
      .filter(([, text]) => { re.lastIndex = 0; return re.test(text); })
      .map(([, text]) => text)
      .join(" ");
    return { oldName, newRole: inferDescriptiveRole(context) };
  });

  let workingPayload: ScenarioPayload = structuredClone(originalPayload);
  const replacements: EntityRepairChangeEntry[] = [];
  const allChangedFields = new Set<string>();
  const rejectedReasons: string[] = [];
  let usedReprompt = false;
  let usedDeterministic = false;

  for (const { oldName, newRole } of mappings) {
    const candidate: ScenarioPayload = structuredClone(workingPayload);
    const re = buildWholeWordRegex(oldName);
    const fieldsContainingName = listAllTextFields(candidate).filter(([, text]) => {
      re.lastIndex = 0;
      return re.test(text);
    });
    if (fieldsContainingName.length === 0) continue;

    let candidateChangedFields: string[] = [];
    if (repromptField) {
      let repromptRejected = false;
      for (const [fp, text] of fieldsContainingName) {
        const reprompted = await repromptField({
          fieldPath: fp,
          text,
          oldName,
          newRole,
          allMappings: mappings,
        });
        if (typeof reprompted === "string" && reprompted.trim().length > 0) {
          usedReprompt = true;
          const nextText = reprompted.trim();
          if (nextText !== text) {
            setTextField(candidate, fp, nextText);
            candidateChangedFields.push(fp);
          }
        } else if (allowDeterministicFallback) {
          usedDeterministic = true;
          re.lastIndex = 0;
          const replaced = text.replace(re, newRole);
          if (replaced !== text) {
            setTextField(candidate, fp, replaced);
            candidateChangedFields.push(fp);
          }
        } else {
          repromptRejected = true;
          rejectedReasons.push(`Reprompt returned no update for "${fp}".`);
        }
      }
      if (repromptRejected && !allowDeterministicFallback) {
        continue;
      }
    } else {
      usedDeterministic = true;
      const replaced = replaceEntityNameEverywhere(candidate, oldName, newRole);
      candidate.title = replaced.payload.title;
      candidate.executive_summary = replaced.payload.executive_summary;
      candidate.narrative_arcs = replaced.payload.narrative_arcs;
      candidate.implications = replaced.payload.implications;
      candidate.wildcards = replaced.payload.wildcards;
      candidateChangedFields = replaced.changedFields;
    }

    if (candidateChangedFields.length === 0) {
      rejectedReasons.push(`No fields changed when repairing "${oldName}".`);
      continue;
    }

    const check = validateRepairCandidate({
      original: workingPayload,
      candidate,
      parameters,
      oldName,
      originalNames: originalNamesSet,
      originalLowWords: originalSem.lowWordErrors,
      originalConflicts,
      allowedProperNouns,
    });

    if (check.ok) {
      workingPayload = candidate;
      replacements.push({
        old_name: oldName,
        new_role: newRole,
        fields_changed: candidateChangedFields,
      });
      for (const fp of candidateChangedFields) allChangedFields.add(fp);
    } else {
      rejectedReasons.push(...check.reasons);
    }
  }

  const finalSem = collectEntityWarningNames(
    workingPayload,
    parameters,
    allowedProperNouns,
  );
  const changed = replacements.length > 0;
  const method: EntityNameRepairLog["method"] =
    usedReprompt && usedDeterministic
      ? "hybrid"
      : usedReprompt
        ? "llm_reprompt"
        : "deterministic_role_map";

  return {
    payload: workingPayload,
    accepted: changed,
    changed,
    log: {
      repaired_at: new Date().toISOString(),
      source_scenario_id: sourceScenarioId,
      version_number: versionNumber,
      method,
      replacements,
      changed_fields: [...allChangedFields],
      rejected_reasons: rejectedReasons,
      accepted: changed,
    },
    remainingWarnings: finalSem.warnings,
  };
}
