import fs from "node:fs";
import path from "node:path";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import type { ParameterConfig } from "./types.ts";

export interface SchemaValidationIssue {
  code: "SCHEMA_VIOLATION" | "PARAMETER_SCHEMA_VIOLATION";
  message: string;
  path: string;
  keyword: string;
}

export type RuleSeverity = "hard" | "soft" | "hypothesis";

export interface RuleRationale {
  status: "undocumented" | "documented";
  text?: string;
  source?: string;
}

export interface CrossFieldRuleViolation {
  code: string;
  message: string;
  path: string;
  severity: RuleSeverity;
}

export interface CrossFieldRule {
  code: string;
  path: string;
  severity: RuleSeverity;
  rationale: RuleRationale;
  check: (params: ParameterConfig) => string | null;
  repair: (params: ParameterConfig) => string | null;
}

const PARAMETER_SCHEMA_PATH = path.resolve(
  process.cwd(),
  "config",
  "schemas",
  "parameter_schema.json"
);
const SCENARIO_SCHEMA_PATH = path.resolve(
  process.cwd(),
  "config",
  "schemas",
  "scenario_schema.json"
);

const parameterSchemaJson = JSON.parse(
  fs.readFileSync(PARAMETER_SCHEMA_PATH, "utf-8")
) as Record<string, unknown>;
const scenarioSchemaJson = JSON.parse(
  fs.readFileSync(SCENARIO_SCHEMA_PATH, "utf-8")
) as Record<string, unknown>;

const ajv = new Ajv({ allErrors: true, strict: false });
const validateParamFn: ValidateFunction = ajv.compile(parameterSchemaJson);
const validateScenarioFn: ValidateFunction = ajv.compile(scenarioSchemaJson);

function normalizeAjvPath(instancePath: string): string {
  if (!instancePath) return "<root>";
  return instancePath
    .replace(/^\//, "")
    .replace(/\//g, ".");
}

function getValueAtPointer(root: unknown, instancePath: string): unknown {
  if (!instancePath) return root;
  const parts = instancePath.split("/").slice(1);
  let cur: unknown = root;
  for (const part of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function formatAjvErrors(
  errors: ErrorObject[] | null | undefined,
  rootValue: unknown,
  code: SchemaValidationIssue["code"]
): SchemaValidationIssue[] {
  if (!errors || errors.length === 0) return [];

  return errors.map((err) => {
    const basePath = normalizeAjvPath(err.instancePath);
    if (err.keyword === "additionalProperties") {
      const extra = String((err.params as { additionalProperty?: string }).additionalProperty ?? "unknown");
      const fullPath = basePath === "<root>" ? extra : `${basePath}.${extra}`;
      return {
        code,
        path: fullPath,
        keyword: err.keyword,
        message: `Unexpected extra property '${extra}' at '${fullPath}' (additionalProperties: false).`,
      };
    }

    if (err.keyword === "enum") {
      const allowed = (err.params as { allowedValues?: unknown[] }).allowedValues ?? [];
      const actual = getValueAtPointer(rootValue, err.instancePath);
      return {
        code,
        path: basePath,
        keyword: err.keyword,
        message: `Invalid enum value '${String(actual)}' at '${basePath}'; allowed values: [${allowed.join(", ")}].`,
      };
    }

    if (err.keyword === "required") {
      const missing = String((err.params as { missingProperty?: string }).missingProperty ?? "unknown");
      const fullPath = basePath === "<root>" ? missing : `${basePath}.${missing}`;
      return {
        code,
        path: fullPath,
        keyword: err.keyword,
        message: `Missing required property '${missing}' at '${basePath}'.`,
      };
    }

    return {
      code,
      path: basePath,
      keyword: err.keyword,
      message: `${basePath}: ${err.message ?? "violates Draft-07 schema constraint."}`,
    };
  });
}

export function validateParameterSchema(parameters: unknown): {
  valid: boolean;
  issues: SchemaValidationIssue[];
} {
  const valid = Boolean(validateParamFn(parameters));
  return {
    valid,
    issues: valid
      ? []
      : formatAjvErrors(validateParamFn.errors, parameters, "PARAMETER_SCHEMA_VIOLATION"),
  };
}

export function validateScenarioSchema(payload: unknown): {
  valid: boolean;
  issues: SchemaValidationIssue[];
} {
  const valid = Boolean(validateScenarioFn(payload));
  return {
    valid,
    issues: valid
      ? []
      : formatAjvErrors(validateScenarioFn.errors, payload, "SCHEMA_VIOLATION"),
  };
}

/**
 * Single shared cross-field coherence rules consumed by:
 * - validateParameters() (server/parameterEngine.ts)
 * - generateSpeculativeParameters() enforceCoherence (server/parameterEngine.ts)
 * - generateEvidenceParameters() (server/parameterEngine.ts)
 * - repairEvolvedParameters() & evaluateChromosomeFitness() (server/evolutionEngine.ts)
 * - synthesizeMultiAsiParameters() (server/multiAsiEngine.ts)
 * - runConsistencyValidation() (server/validationEngine.ts)
 * - store.ingestScenario() / store.ingestParameterSet() (server/store.ts)
 */
export const CROSS_FIELD_RULES: readonly CrossFieldRule[] = [
  {
    code: "MONOPOLY_ACTOR_CAP",
    path: "technological_concentration.frontier_actor_count",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.technological_concentration.market_structure === "monopoly" &&
      p.technological_concentration.frontier_actor_count > 2
        ? `Inconsistent market_structure='monopoly' with frontier_actor_count=${p.technological_concentration.frontier_actor_count} (> 2).`
        : null,
    repair: (p) => {
      if (
        p.technological_concentration.market_structure === "monopoly" &&
        p.technological_concentration.frontier_actor_count > 2
      ) {
        p.technological_concentration.frontier_actor_count = 2;
        return "Clamped frontier_actor_count <= 2 for monopoly market_structure";
      }
      return null;
    },
  },
  {
    code: "DECENTRALIZED_MESH_ACTOR_FLOOR",
    path: "technological_concentration.frontier_actor_count",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.technological_concentration.market_structure === "decentralized_mesh" &&
      p.technological_concentration.frontier_actor_count < 3
        ? `Inconsistent market_structure='decentralized_mesh' with frontier_actor_count=${p.technological_concentration.frontier_actor_count} (< 3).`
        : null,
    repair: (p) => {
      if (
        p.technological_concentration.market_structure === "decentralized_mesh" &&
        p.technological_concentration.frontier_actor_count < 3
      ) {
        p.technological_concentration.frontier_actor_count = 3;
        return "Raised frontier_actor_count >= 3 for decentralized_mesh";
      }
      return null;
    },
  },
  {
    code: "UNIPOLAR_ACTOR_CAP",
    path: "technological_concentration.frontier_actor_count",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.geopolitical_competition.polarity === "unipolar" &&
      p.technological_concentration.frontier_actor_count > 6
        ? `Inconsistent polarity='unipolar' with frontier_actor_count=${p.technological_concentration.frontier_actor_count} (> 6).`
        : null,
    repair: (p) => {
      if (
        p.geopolitical_competition.polarity === "unipolar" &&
        p.technological_concentration.frontier_actor_count > 6
      ) {
        p.technological_concentration.frontier_actor_count =
          p.technological_concentration.market_structure === "monopoly" ? 2 : 4;
        return "Bounded frontier_actor_count <= 6 for unipolar polarity";
      }
      return null;
    },
  },
  {
    code: "VERIFIED_CORRIGIBLE_DECEPTION_CAP",
    path: "alignment_and_control.deception_risk",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.alignment_and_control.corrigibility === "verified_corrigible" &&
      p.alignment_and_control.deception_risk > 0.5
        ? `Inconsistent alignment_and_control: 'verified_corrigible' cannot coexist with deception_risk=${p.alignment_and_control.deception_risk} (> 0.5).`
        : null,
    repair: (p) => {
      if (
        p.alignment_and_control.corrigibility === "verified_corrigible" &&
        p.alignment_and_control.deception_risk > 0.5
      ) {
        p.alignment_and_control.deception_risk = 0.42;
        return "Bounded deception_risk <= 0.42 for verified_corrigible";
      }
      return null;
    },
  },
  {
    code: "HIGH_ALIGNMENT_HIGH_DECEPTION",
    path: "alignment_and_control.deception_risk",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.alignment_and_control.alignment_maturity >= 0.7 &&
      p.alignment_and_control.deception_risk > 0.6
        ? `Inconsistent alignment_and_control: high alignment_maturity (${p.alignment_and_control.alignment_maturity} >= 0.7) cannot coexist with high deception_risk (${p.alignment_and_control.deception_risk} > 0.6).`
        : null,
    repair: (p) => {
      if (
        p.alignment_and_control.alignment_maturity >= 0.7 &&
        p.alignment_and_control.deception_risk > 0.6
      ) {
        p.alignment_and_control.deception_risk = 0.48;
        return "Bounded deception_risk <= 0.48 when alignment_maturity >= 0.7";
      }
      return null;
    },
  },
  {
    code: "SOFT_MULTI_DECADE_HORIZON_FLOOR",
    path: "ai_capability_progression.horizon_years",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.asi_emergence.takeoff_speed === "soft_multi_decade" &&
      p.ai_capability_progression.horizon_years < 10
        ? `Inconsistent asi_emergence.takeoff_speed='soft_multi_decade' with horizon_years=${p.ai_capability_progression.horizon_years} (< 10).`
        : null,
    repair: (p) => {
      if (
        p.asi_emergence.takeoff_speed === "soft_multi_decade" &&
        p.ai_capability_progression.horizon_years < 10
      ) {
        p.ai_capability_progression.horizon_years = 10;
        return "Extended horizon_years >= 10 for soft_multi_decade takeoff";
      }
      return null;
    },
  },
  {
    code: "LAISSEZ_FAIRE_ENFORCEMENT_CAP",
    path: "governance_regime.enforcement_capacity",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.governance_regime.regulatory_model === "laissez_faire" &&
      p.governance_regime.enforcement_capacity > 0.55
        ? `Inconsistent governance_regime.regulatory_model='laissez_faire' with enforcement_capacity=${p.governance_regime.enforcement_capacity} (> 0.55).`
        : null,
    repair: (p) => {
      if (
        p.governance_regime.regulatory_model === "laissez_faire" &&
        p.governance_regime.enforcement_capacity > 0.55
      ) {
        p.governance_regime.enforcement_capacity = 0.45;
        return "Bounded enforcement_capacity <= 0.45 under laissez_faire";
      }
      return null;
    },
  },
  {
    code: "DISCONTINUOUS_PACE_HORIZON_CAP",
    path: "ai_capability_progression.horizon_years",
    severity: "soft",
    rationale: { status: "undocumented" },
    check: (p) =>
      p.ai_capability_progression.pace === "discontinuous" &&
      p.ai_capability_progression.horizon_years > 20
        ? `Inconsistent ai_capability_progression.pace='discontinuous' with horizon_years=${p.ai_capability_progression.horizon_years} (> 20).`
        : null,
    repair: (p) => {
      if (
        p.ai_capability_progression.pace === "discontinuous" &&
        p.ai_capability_progression.horizon_years > 20
      ) {
        p.ai_capability_progression.horizon_years = 14;
        return "Aligned horizon_years <= 14 with discontinuous pace";
      }
      return null;
    },
  },
];

export function validateCrossFieldRules(
  parameters: ParameterConfig,
  rules: readonly CrossFieldRule[] = CROSS_FIELD_RULES
): CrossFieldRuleViolation[] {
  const violations: CrossFieldRuleViolation[] = [];
  for (const rule of rules) {
    const msg = rule.check(parameters);
    if (msg) {
      violations.push({
        code: rule.code,
        message: msg,
        path: rule.path,
        severity: rule.severity,
      });
    }
  }
  return violations;
}

export function repairCrossFieldRules(
  parameters: ParameterConfig,
  severities: readonly RuleSeverity[] = ["hard", "soft", "hypothesis"]
): string[] {
  const allowed = new Set<RuleSeverity>(severities);
  const repairs: string[] = [];
  for (const rule of CROSS_FIELD_RULES) {
    if (!allowed.has(rule.severity)) continue;
    const applied = rule.repair(parameters);
    if (applied) {
      repairs.push(applied);
    }
  }
  return repairs;
}

export function validateParametersDetailed(
  parameters: unknown,
  rules: readonly CrossFieldRule[] = CROSS_FIELD_RULES
): {
  valid: boolean;
  schemaIssues: SchemaValidationIssue[];
  crossFieldIssues: CrossFieldRuleViolation[];
  hardIssues: CrossFieldRuleViolation[];
  softIssues: CrossFieldRuleViolation[];
  hypothesisFlags: CrossFieldRuleViolation[];
  errors: string[];
  warnings: string[];
} {
  const schemaCheck = validateParameterSchema(parameters);
  const crossFieldIssues =
    parameters && typeof parameters === "object" && !Array.isArray(parameters) && schemaCheck.valid
      ? validateCrossFieldRules(parameters as ParameterConfig, rules)
      : schemaCheck.issues.length === 0
      ? validateCrossFieldRules(parameters as ParameterConfig, rules)
      : (() => {
          // Even if an enum/extra property failed schema validation, still check cross-field rules when sub-objects are shaped safely
          try {
            const p = parameters as Partial<ParameterConfig>;
            if (
              p.technological_concentration &&
              p.alignment_and_control &&
              p.geopolitical_competition &&
              p.asi_emergence &&
              p.ai_capability_progression &&
              p.governance_regime
            ) {
              return validateCrossFieldRules(p as ParameterConfig, rules);
            }
          } catch {
            // Ignore malformed sub-objects already reported by schemaCheck
          }
          return [] as CrossFieldRuleViolation[];
        })();

  const hardIssues = crossFieldIssues.filter((i) => i.severity === "hard");
  const softIssues = crossFieldIssues.filter((i) => i.severity === "soft");
  const hypothesisFlags = crossFieldIssues.filter((i) => i.severity === "hypothesis");

  const errors = [
    ...schemaCheck.issues.map((i) => i.message),
    ...hardIssues.map((i) => i.message),
  ];
  const warnings = softIssues.map((i) => i.message);

  return {
    valid: errors.length === 0,
    schemaIssues: schemaCheck.issues,
    crossFieldIssues,
    hardIssues,
    softIssues,
    hypothesisFlags,
    errors,
    warnings,
  };
}

export function validateParameters(parameters: ParameterConfig): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const detailed = validateParametersDetailed(parameters);
  return {
    valid: detailed.valid,
    errors: detailed.errors,
    warnings: detailed.warnings,
  };
}

export function validateScenarioForIngestion(record: {
  structured_data: unknown;
  assembled_data?: { scenario?: unknown } | null;
}): {
  valid: boolean;
  errors: string[];
} {
  const paramResult = validateParametersDetailed(record.structured_data);
  const scenarioResult = validateScenarioSchema(record.assembled_data?.scenario);
  const errors = [
    ...paramResult.errors.map((m) => `parameter_schema/coherence: ${m}`),
    ...scenarioResult.issues.map((i) => `scenario_schema: ${i.message}`),
  ];
  return {
    valid: errors.length === 0,
    errors,
  };
}
