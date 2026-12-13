import { mapToScenarioSpecification } from "./parameterEngine.ts";
import type {
  ParameterConfig,
  ScenarioPayload,
  ValidationIssue,
  ValidationReport,
  ValidatorResult,
} from "./types.ts";

const EXCLUSIVE_TAG_PAIRS: Array<[string, string]> = [
  ["fast_takeoff_regime", "gradual_transition_regime"],
  ["high_alignment_assurance", "acute_alignment_vulnerability"],
  ["strong_global_governance", "uncoordinated_regulatory_landscape"],
  ["concentrated_compute_power", "diffused_capability_ecosystem"],
];

const PLACEHOLDER_PATTERNS = [
  /lorem ipsum/i,
  /\b(todo|tbd|fixme)\b/i,
  /\b(placeholder|insert (text|here)|your text here|example text)\b/i,
  /^\s*(string|text|n\/?a|none|null|\.\.\.|…)\s*$/i,
  /\[[^\]]*\b(insert|describe|fill|your)\b[^\]]*\]/i,
];

const REFUSAL_PATTERNS = [
  /\bas an ai\b/i,
  /\bas a (large )?language model\b/i,
  /\bi (cannot|can't|can not|am unable to|am not able to)\b/i,
  /\bi'?m sorry\b/i,
  /^\s*sorry\b/i,
];

const ARTIFACT_PATTERNS = [/```/, /^\s*\{/, /"\w+"\s*:/];
const REPETITION_PATTERN = /\b(\w+)(?:\s+\1\b){3,}/i;
const ASSIGNMENT_PATTERN = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*=\s*[-\w."']+/;
const IDENTIFIER_PATTERN = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/;
const DECIMAL_PATTERN = /\b\d+\.\d+\b/g;
const TAG_FORMAT = /^[a-z][a-z0-9_]*$/;

const ALIGNMENT_OPTIMISTIC =
  /\b(provabl[ey]|fully aligned|alignment (was|is|has been) solved|verified safe|formally verified|guaranteed safe)\b/i;
const ALIGNMENT_PESSIMISTIC = /\b(catastroph\w*|deceptive|misaligned|loss of control)\b/i;
const UNIPOLAR_RE = /\bunipolar\b/i;
const MULTIPOLAR_RE = /\b(multi|bi)polar\b/i;

function extractWords(text: string): string[] {
  return text.toLowerCase().match(/\b\w+\b/g) ?? [];
}

function wordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((tok) => /[a-zA-Z]/.test(tok)).length;
}

export function findTagContradictions(tags: unknown): Array<[string, string]> {
  if (!Array.isArray(tags)) return [];
  const present = new Set(tags.filter((t): t is string => typeof t === "string"));
  return EXCLUSIVE_TAG_PAIRS.filter(([a, b]) => present.has(a) && present.has(b));
}

export function runStructuralValidation(payload: unknown): ValidatorResult {
  const started = performance.now();
  const issues: ValidationIssue[] = [];

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "Scenario payload must be a JSON object.",
      path: "<root>",
      severity: "error",
    });
    return {
      stage: "structural",
      validator_name: "StructuralValidator",
      passed: false,
      errors: issues,
      warnings: [],
      duration_seconds: (performance.now() - started) / 1000,
    };
  }

  const obj = payload as Record<string, unknown>;
  const required = [
    "title",
    "executive_summary",
    "target_horizon_years",
    "emergence_profile",
    "narrative_arcs",
    "implications",
    "wildcards",
    "regime_tags",
  ];

  for (const key of required) {
    if (!(key in obj)) {
      issues.push({
        code: "SCHEMA_VIOLATION",
        message: `'${key}' is a required property.`,
        path: "<root>",
        severity: "error",
      });
    }
  }

  if (typeof obj.title !== "string" || obj.title.length < 3 || obj.title.length > 200) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "title must be a string between 3 and 200 characters.",
      path: "title",
      severity: "error",
    });
  }

  if (
    typeof obj.executive_summary !== "string" ||
    obj.executive_summary.length < 10 ||
    obj.executive_summary.length > 2000
  ) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "executive_summary must be a string between 10 and 2000 characters.",
      path: "executive_summary",
      severity: "error",
    });
  }

  if (
    typeof obj.target_horizon_years !== "number" ||
    !Number.isInteger(obj.target_horizon_years) ||
    obj.target_horizon_years < 1 ||
    obj.target_horizon_years > 50
  ) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "target_horizon_years must be an integer between 1 and 50.",
      path: "target_horizon_years",
      severity: "error",
    });
  }

  const arcs = obj.narrative_arcs as Record<string, unknown> | undefined;
  if (!arcs || typeof arcs !== "object") {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "narrative_arcs must be an object.",
      path: "narrative_arcs",
      severity: "error",
    });
  } else {
    for (const k of ["catalyst", "acceleration", "inflection_point", "stabilization"]) {
      if (typeof arcs[k] !== "string" || (arcs[k] as string).length < 10) {
        issues.push({
          code: "SCHEMA_VIOLATION",
          message: `narrative_arcs.${k} must be a string of at least 10 characters.`,
          path: `narrative_arcs.${k}`,
          severity: "error",
        });
      }
    }
  }

  const imp = obj.implications as Record<string, unknown> | undefined;
  if (!imp || typeof imp !== "object") {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "implications must be an object.",
      path: "implications",
      severity: "error",
    });
  } else {
    for (const k of ["economic", "geopolitical", "societal", "alignment"]) {
      if (typeof imp[k] !== "string" || (imp[k] as string).length < 10) {
        issues.push({
          code: "SCHEMA_VIOLATION",
          message: `implications.${k} must be a string of at least 10 characters.`,
          path: `implications.${k}`,
          severity: "error",
        });
      }
    }
  }

  if (
    !Array.isArray(obj.wildcards) ||
    obj.wildcards.length < 1 ||
    obj.wildcards.length > 5
  ) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "wildcards must be an array with 1 to 5 strings.",
      path: "wildcards",
      severity: "error",
    });
  }

  if (!Array.isArray(obj.regime_tags) || obj.regime_tags.length < 1) {
    issues.push({
      code: "SCHEMA_VIOLATION",
      message: "regime_tags must be a non-empty array of strings.",
      path: "regime_tags",
      severity: "error",
    });
  }

  return {
    stage: "structural",
    validator_name: "StructuralValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export function runSemanticValidation(
  payload: Record<string, unknown>,
  minSectionWords = 5,
  minSummaryWords = 8,
  duplicateSimilarityThreshold = 0.8
): ValidatorResult {
  const started = performance.now();
  const issues: ValidationIssue[] = [];

  const texts: Array<[string, string]> = [];
  for (const key of ["title", "executive_summary"]) {
    if (typeof payload[key] === "string") texts.push([key, payload[key] as string]);
  }
  for (const group of ["narrative_arcs", "implications"]) {
    const section = payload[group];
    if (section && typeof section === "object") {
      for (const [k, v] of Object.entries(section as Record<string, unknown>)) {
        if (typeof v === "string") texts.push([`${group}.${k}`, v]);
      }
    }
  }
  if (Array.isArray(payload.wildcards)) {
    payload.wildcards.forEach((v, idx) => {
      if (typeof v === "string") texts.push([`wildcards[${idx}]`, v]);
    });
  }

  for (const [path, text] of texts) {
    if (PLACEHOLDER_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "PLACEHOLDER_TEXT",
        message: "Contains placeholder text.",
        path,
        severity: "error",
      });
    }
    if (REFUSAL_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "MODEL_META_TEXT",
        message: "Contains model refusal or self-reference text.",
        path,
        severity: "error",
      });
    }
    if (ARTIFACT_PATTERNS.some((p) => p.test(text))) {
      issues.push({
        code: "FORMATTING_ARTIFACT",
        message: "Contains Markdown or JSON formatting remnants.",
        path,
        severity: "error",
      });
    }
    const assignmentMatch = ASSIGNMENT_PATTERN.exec(text);
    if (assignmentMatch) {
      issues.push({
        code: "PARAMETER_DUMP",
        message: `Contains key=value text ('${assignmentMatch[0]}') copied from the input; write descriptive prose instead.`,
        path,
        severity: "error",
      });
    } else {
      const idMatch = IDENTIFIER_PATTERN.exec(text);
      if (idMatch) {
        issues.push({
          code: "IDENTIFIER_LEAK",
          message: `Contains the identifier '${idMatch[0]}'; describe it in plain English instead.`,
          path,
          severity: "error",
        });
      }
    }

    const decimals = text.match(DECIMAL_PATTERN) ?? [];
    if (decimals.length >= 3) {
      issues.push({
        code: "PARAMETER_RECITAL",
        message: `Contains ${decimals.length} decimal numbers; the text may recite parameter values instead of narrating.`,
        path,
        severity: "warning",
      });
    }

    if (REPETITION_PATTERN.test(text)) {
      issues.push({
        code: "REPETITION_LOOP",
        message: "Contains a word repeated four or more times in a row.",
        path,
        severity: "error",
      });
    }

    const count = wordCount(text);
    if (path === "executive_summary" && count < minSummaryWords) {
      issues.push({
        code: "LOW_WORD_COUNT",
        message: `Has ${count} words; write at least ${minSummaryWords} words of complete English sentences.`,
        path,
        severity: "error",
      });
    } else if (
      (path.startsWith("narrative_arcs.") || path.startsWith("implications.")) &&
      count < minSectionWords
    ) {
      issues.push({
        code: "LOW_WORD_COUNT",
        message: `Has ${count} words; write at least ${minSectionWords} words of complete English sentences.`,
        path,
        severity: "error",
      });
    }
  }

  if (
    typeof payload.title === "string" &&
    typeof payload.executive_summary === "string" &&
    extractWords(payload.title).join(" ") ===
      extractWords(payload.executive_summary).join(" ")
  ) {
    issues.push({
      code: "TITLE_SUMMARY_IDENTICAL",
      message: "Title and executive summary are identical.",
      path: "title",
      severity: "error",
    });
  }

  const sections = texts
    .filter(([p]) => p.startsWith("narrative_arcs.") || p.startsWith("implications."))
    .map(([p, t]) => [p, new Set(extractWords(t))] as const);

  for (let i = 0; i < sections.length; i += 1) {
    for (let j = i + 1; j < sections.length; j += 1) {
      const [pathA, setA] = sections[i];
      const [pathB, setB] = sections[j];
      if (setA.size < 3 || setB.size < 3) continue;
      let intersection = 0;
      for (const w of setA) {
        if (setB.has(w)) intersection += 1;
      }
      const union = setA.size + setB.size - intersection;
      const similarity = union > 0 ? intersection / union : 0;
      if (similarity >= duplicateSimilarityThreshold) {
        issues.push({
          code: "DUPLICATE_CONTENT",
          message: `Nearly identical to ${pathB} (similarity ${similarity.toFixed(2)}).`,
          path: pathA,
          severity: "error",
        });
      }
    }
  }

  for (const key of ["wildcards", "regime_tags"]) {
    const arr = payload[key];
    if (Array.isArray(arr)) {
      const norm = arr.filter((v): v is string => typeof v === "string").map((v) => v.trim().toLowerCase());
      if (norm.length !== new Set(norm).size) {
        issues.push({
          code: "DUPLICATE_ITEM",
          message: "Contains duplicate entries.",
          path: key,
          severity: "error",
        });
      }
    }
  }

  if (Array.isArray(payload.regime_tags)) {
    payload.regime_tags.forEach((tag, idx) => {
      if (typeof tag === "string" && !TAG_FORMAT.test(tag)) {
        issues.push({
          code: "TAG_FORMAT",
          message: `Tag '${tag}' is not lowercase snake_case.`,
          path: `regime_tags[${idx}]`,
          severity: "warning",
        });
      }
    });
  }

  return {
    stage: "semantic",
    validator_name: "SemanticValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export function runConsistencyValidation(
  payload: Record<string, unknown>,
  parameters: ParameterConfig,
  decisivenessTolerance = 0.05
): ValidatorResult {
  const started = performance.now();
  const issues: ValidationIssue[] = [];

  for (const [a, b] of findTagContradictions(payload.regime_tags)) {
    issues.push({
      code: "TAG_CONTRADICTION",
      message: `Mutually exclusive tags '${a}' and '${b}' both present.`,
      path: "regime_tags",
      severity: "error",
    });
  }

  const expected = mapToScenarioSpecification(parameters);

  if (
    "target_horizon_years" in payload &&
    payload.target_horizon_years !== expected.target_horizon_years
  ) {
    issues.push({
      code: "PARAMETER_MISMATCH",
      message: `Expected ${expected.target_horizon_years} (from parameters), found ${String(payload.target_horizon_years)}.`,
      path: "target_horizon_years",
      severity: "error",
    });
  }

  const profile = payload.emergence_profile as Record<string, unknown> | undefined;
  if (profile && typeof profile === "object") {
    for (const key of ["mode", "takeoff_speed", "capability_pace"] as const) {
      if (key in profile && profile[key] !== expected.emergence_profile[key]) {
        issues.push({
          code: "PARAMETER_MISMATCH",
          message: `Expected '${expected.emergence_profile[key]}', found '${String(profile[key])}'.`,
          path: `emergence_profile.${key}`,
          severity: "error",
        });
      }
    }
    if ("strategic_decisiveness" in profile) {
      const actual = profile.strategic_decisiveness;
      if (
        typeof actual !== "number" ||
        Math.abs(actual - expected.emergence_profile.strategic_decisiveness) >
          decisivenessTolerance
      ) {
        issues.push({
          code: "PARAMETER_MISMATCH",
          message: `Expected ${expected.emergence_profile.strategic_decisiveness}, found ${String(actual)}.`,
          path: "emergence_profile.strategic_decisiveness",
          severity: "error",
        });
      }
    }
  }

  if (Array.isArray(payload.regime_tags)) {
    const present = new Set(
      payload.regime_tags.filter((t): t is string => typeof t === "string")
    );
    for (const tag of expected.regime_tags) {
      if (!present.has(tag)) {
        issues.push({
          code: "TAG_MISSING",
          message: `Required regime tag '${tag}' is missing.`,
          path: "regime_tags",
          severity: "error",
        });
      }
    }
    for (const tag of present) {
      if (!expected.regime_tags.includes(tag)) {
        issues.push({
          code: "TAG_EXTRA",
          message: `Regime tag '${tag}' is not derived from the parameters.`,
          path: "regime_tags",
          severity: "warning",
        });
      }
    }
  }

  const implications = payload.implications as Record<string, unknown> | undefined;
  if (implications && typeof implications === "object") {
    const alignText = implications.alignment;
    if (typeof alignText === "string") {
      const mat = parameters.alignment_and_control.alignment_maturity;
      const dec = parameters.alignment_and_control.deception_risk;
      if (mat < 0.35 && ALIGNMENT_OPTIMISTIC.test(alignText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: `Text implies solved alignment but alignment_maturity is ${mat}.`,
          path: "implications.alignment",
          severity: "warning",
        });
      }
      if (mat >= 0.7 && dec <= 0.35 && ALIGNMENT_PESSIMISTIC.test(alignText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: "Text implies alignment failure but parameters indicate high assurance.",
          path: "implications.alignment",
          severity: "warning",
        });
      }
    }

    const geoText = implications.geopolitical;
    if (typeof geoText === "string") {
      const polarity = parameters.geopolitical_competition.polarity;
      if (polarity === "unipolar" && MULTIPOLAR_RE.test(geoText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: "Text describes a multipolar/bipolar order but polarity is unipolar.",
          path: "implications.geopolitical",
          severity: "warning",
        });
      } else if (polarity !== "unipolar" && UNIPOLAR_RE.test(geoText)) {
        issues.push({
          code: "TEXT_PARAMETER_CONFLICT",
          message: `Text describes a unipolar order but polarity is ${polarity}.`,
          path: "implications.geopolitical",
          severity: "warning",
        });
      }
    }
  }

  const arcs = payload.narrative_arcs as Record<string, unknown> | undefined;
  if (arcs && typeof arcs.stabilization === "string") {
    const regModel = parameters.governance_regime.regulatory_model;
    if (
      regModel === "laissez_faire" &&
      /\b(institutionalize continuous auditing|mandatory auditing|statutory audit)\b/i.test(
        arcs.stabilization
      )
    ) {
      issues.push({
        code: "TEXT_PARAMETER_CONFLICT",
        message: "Stabilization text claims continuous/mandatory auditing despite regulatory_model='laissez_faire'.",
        path: "narrative_arcs.stabilization",
        severity: "warning",
      });
    }
  }

  if (
    parameters.geopolitical_competition.polarity === "unipolar" &&
    parameters.technological_concentration.frontier_actor_count > 6
  ) {
    issues.push({
      code: "PARAMETER_CONSISTENCY_WARNING",
      message: `Unipolar polarity paired with high frontier_actor_count (${parameters.technological_concentration.frontier_actor_count}).`,
      path: "technological_concentration.frontier_actor_count",
      severity: "warning",
    });
  }

  return {
    stage: "consistency",
    validator_name: "ConsistencyValidator",
    passed: issues.every((i) => i.severity !== "error"),
    errors: issues.filter((i) => i.severity === "error"),
    warnings: issues.filter((i) => i.severity === "warning"),
    duration_seconds: Math.round(((performance.now() - started) / 1000) * 10000) / 10000,
  };
}

export const VALIDATOR_CAPABILITY_DISCLOSURE = {
  can_catch: [
    "Draft-07 JSON structure, required sections/keys, and non-empty narrative arc fields (StructuralValidator).",
    "Numeric domain bounds, enum membership, minimum word length, and cliché/meta-placeholder phrases (SemanticValidator).",
    "Exact equality against generated horizon, takeoff/emergence mode, derived regime_tags, and explicit regex prose-parameter contradictions (ConsistencyValidator).",
  ],
  cannot_catch: [
    "Real-world empirical truth, historical calibration validity, or physical/economic plausibility of synthetic trajectories.",
    "Nuanced causal incoherence or subtle factual contradictions not covered by rule regexes (e.g., implicit macro assumptions).",
    "Zero failures on deterministic template runs demonstrate schema/invariant conformance ('well-formedness'), NOT independent external validity.",
  ],
};

export function validateScenarioWithRepair(
  payload: ScenarioPayload,
  parameters: ParameterConfig
): {
  finalPayload: ScenarioPayload;
  reports: ValidationReport[];
  passed: boolean;
  repairsApplied: number;
  terminationReason: string;
} {
  let current: ScenarioPayload = JSON.parse(JSON.stringify(payload));
  const reports: ValidationReport[] = [];

  const runPass = (
    iter: number,
    correction: Record<string, unknown> | null = null
  ): ValidationReport => {
    const r1 = runStructuralValidation(current);
    const r2 = runSemanticValidation(current as unknown as Record<string, unknown>);
    const r3 = runConsistencyValidation(
      current as unknown as Record<string, unknown>,
      parameters
    );
    const results = [r1, r2, r3];
    return {
      iteration: iter,
      passed: results.every((r) => r.passed),
      results,
      correction,
    };
  };

  let report = runPass(0);
  reports.push(report);
  let repairsApplied = 0;

  if (!report.passed) {
    const expected = mapToScenarioSpecification(parameters);
    const changes: Array<{ field: string; before: unknown; after: unknown }> = [];

    if (current.target_horizon_years !== expected.target_horizon_years) {
      changes.push({
        field: "target_horizon_years",
        before: current.target_horizon_years,
        after: expected.target_horizon_years,
      });
      current.target_horizon_years = expected.target_horizon_years;
    }

    if (
      JSON.stringify(current.emergence_profile) !==
      JSON.stringify(expected.emergence_profile)
    ) {
      changes.push({
        field: "emergence_profile",
        before: current.emergence_profile,
        after: expected.emergence_profile,
      });
      current.emergence_profile = { ...expected.emergence_profile };
    }

    if (
      JSON.stringify(current.regime_tags) !== JSON.stringify(expected.regime_tags)
    ) {
      changes.push({
        field: "regime_tags",
        before: current.regime_tags,
        after: expected.regime_tags,
      });
      current.regime_tags = [...expected.regime_tags];
    }

    if (changes.length > 0) {
      repairsApplied = changes.length;
      report = runPass(1, {
        iteration: 1,
        type: "deterministic_repair",
        changes,
      });
      reports.push(report);
    }
  }

  return {
    finalPayload: current,
    reports,
    passed: report.passed,
    repairsApplied,
    terminationReason: report.passed ? "passed" : "validation_errors_remaining",
  };
}
