import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { loadSourcePanel, validateSourcePanel } from "../server/sourcePanel.ts";
import { loadTrendMappingRules } from "../server/trendScenarioRules.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  DEFAULT_RESEARCH_MANDATE_SCHEMA_PATH,
  validateResearchMandateStructure,
  type ResearchMandateV1,
} from "../server/researchMandate.ts";
import {
  DEFAULT_OPPORTUNITY_SCHEMA_PATH,
  RESEARCH_OPPORTUNITY_SCHEMA_VERSION,
  validateOpportunityStructure,
} from "../server/researchOpportunityStore.ts";
import {
  DEFAULT_STUDY_SCHEMA_PATH,
  RESEARCH_STUDY_SCHEMA_VERSION,
  validateStudyStructure,
} from "../server/researchStudyStore.ts";
import {
  DEFAULT_INVESTIGATION_SCHEMA_PATH,
  EPISTEMIC_INVESTIGATION_SCHEMA_VERSION,
  validateInvestigationStructure,
} from "../server/epistemicInvestigationStore.ts";
import {
  DEFAULT_EXCEPTION_SCHEMA_PATH,
  EXCEPTION_REQUEST_SCHEMA_VERSION,
  validateExceptionRequestStructure,
} from "../server/exceptionRequestStore.ts";

interface JsonSchemaNode {
  $schema?: string;
  type?: string;
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, JsonSchemaNode>;
  enum?: unknown[];
  items?: JsonSchemaNode;
}

type TsFieldSpec =
  | { kind: "string" }
  | { kind: "number" }
  | { kind: "string_array" }
  | { kind: "enum"; values: string[] }
  | { kind: "object"; fields: Record<string, TsFieldSpec> };

const ROOT = process.cwd();
const TYPES_FILE = path.resolve(ROOT, "server", "types.ts");
const PARAM_SCHEMA_FILE = path.resolve(ROOT, "config", "schemas", "parameter_schema.json");
const SCENARIO_SCHEMA_FILE = path.resolve(ROOT, "config", "schemas", "scenario_schema.json");

function extractInterfaceBody(source: string, interfaceName: string): string {
  const marker = `export interface ${interfaceName}`;
  const idx = source.indexOf(marker);
  if (idx < 0) {
    throw new Error(`Could not find interface '${interfaceName}' in ${TYPES_FILE}`);
  }
  const openIdx = source.indexOf("{", idx);
  if (openIdx < 0) {
    throw new Error(`Malformed interface '${interfaceName}'`);
  }
  let depth = 0;
  for (let i = openIdx; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIdx + 1, i);
      }
    }
  }
  throw new Error(`Unclosed interface '${interfaceName}'`);
}

function splitTopLevelFields(body: string): Array<{ name: string; typeText: string }> {
  const fields: Array<{ name: string; typeText: string }> = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i += 1;
    if (i >= body.length) break;

    const nameMatch = /^([a-zA-Z0-9_]+)\s*:/.exec(body.slice(i));
    if (!nameMatch) {
      throw new Error(`Unexpected token near: ${body.slice(i, i + 40)}`);
    }
    const name = nameMatch[1];
    i += nameMatch[0].length;

    let braceDepth = 0;
    const start = i;
    while (i < body.length) {
      const ch = body[i];
      if (ch === "{") braceDepth += 1;
      else if (ch === "}") braceDepth -= 1;
      else if (ch === ";" && braceDepth === 0) {
        fields.push({ name, typeText: body.slice(start, i).trim() });
        i += 1;
        break;
      }
      i += 1;
    }
  }
  return fields;
}

function parseFieldSpec(
  typeText: string,
  resolvedInterfaces: Map<string, Record<string, TsFieldSpec>>
): TsFieldSpec {
  const clean = typeText.replace(/\/\/[^\n]*/g, "").trim();

  if (clean.startsWith("{") && clean.endsWith("}")) {
    return {
      kind: "object",
      fields: parseInterfaceFields(clean.slice(1, -1), resolvedInterfaces),
    };
  }

  // Indexed access lookup e.g. ParameterConfig["asi_emergence"]["emergence_mode"]
  const idxMatch = /^([A-Za-z0-9_]+)((?:\["[A-Za-z0-9_]+"])+)(\s*)$/.exec(clean);
  if (idxMatch) {
    const rootName = idxMatch[1];
    const rootFields = resolvedInterfaces.get(rootName);
    if (!rootFields) {
      throw new Error(`Cannot resolve indexed access root '${rootName}' in ${clean}`);
    }
    const keys = [...idxMatch[2].matchAll(/\["([A-Za-z0-9_]+)"\]/g)].map((m) => m[1]);
    let current: TsFieldSpec = { kind: "object", fields: rootFields };
    for (const key of keys) {
      if (current.kind !== "object" || !current.fields[key]) {
        throw new Error(`Cannot resolve indexed access path '${clean}' at key '${key}'`);
      }
      current = current.fields[key];
    }
    return current;
  }

  if (clean === "string") return { kind: "string" };
  if (clean === "number") return { kind: "number" };
  if (clean === "string[]") return { kind: "string_array" };

  // String literal union: "a" | "b" | ...
  const normalized = clean.replace(/^\|\s*/, "");
  const parts = normalized.split("|").map((p) => p.trim()).filter(Boolean);
  if (parts.length > 0 && parts.every((p) => /^"[^"]+"$/.test(p))) {
    return {
      kind: "enum",
      values: parts.map((p) => p.slice(1, -1)),
    };
  }

  throw new Error(`Unsupported TypeScript field type expression in schema parity check: ${clean}`);
}

function parseInterfaceFields(
  body: string,
  resolvedInterfaces: Map<string, Record<string, TsFieldSpec>>
): Record<string, TsFieldSpec> {
  const out: Record<string, TsFieldSpec> = {};
  for (const { name, typeText } of splitTopLevelFields(body)) {
    out[name] = parseFieldSpec(typeText, resolvedInterfaces);
  }
  return out;
}

function checkSpecAgainstSchema(
  spec: TsFieldSpec,
  schema: JsonSchemaNode,
  nodePath: string,
  errors: string[],
  stats: { enumsChecked: number; objectsChecked: number }
): void {
  if (spec.kind === "enum") {
    stats.enumsChecked += 1;
    if (schema.type !== "string") {
      errors.push(`${nodePath}: TS string-literal union requires JSON schema type="string", found "${String(schema.type)}"`);
      return;
    }
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
      errors.push(`${nodePath}: JSON schema missing "enum" constraint matching [${spec.values.join(", ")}]`);
      return;
    }
    const tsSet = new Set(spec.values);
    const schemaSet = new Set(schema.enum.map(String));
    for (const val of tsSet) {
      if (!schemaSet.has(val)) {
        errors.push(`${nodePath}: TS enum member "${val}" missing from JSON schema enum`);
      }
    }
    for (const val of schemaSet) {
      if (!tsSet.has(val)) {
        errors.push(`${nodePath}: JSON schema enum member "${val}" missing from TypeScript type`);
      }
    }
    return;
  }

  if (spec.kind === "string") {
    if (schema.type !== "string") {
      errors.push(`${nodePath}: TS string does not match JSON schema type="${String(schema.type)}"`);
    }
    return;
  }

  if (spec.kind === "number") {
    if (schema.type !== "number" && schema.type !== "integer") {
      errors.push(`${nodePath}: TS number does not match JSON schema type="${String(schema.type)}"`);
    }
    return;
  }

  if (spec.kind === "string_array") {
    if (schema.type !== "array" || schema.items?.type !== "string") {
      errors.push(`${nodePath}: TS string[] does not match JSON schema string array`);
    }
    return;
  }

  // Object
  stats.objectsChecked += 1;
  if (schema.type !== "object") {
    errors.push(`${nodePath}: TS object does not match JSON schema type="${String(schema.type)}"`);
    return;
  }
  if (schema.additionalProperties !== false) {
    errors.push(`${nodePath}: JSON schema object must declare "additionalProperties": false`);
  }

  const schemaProps = schema.properties ?? {};
  const schemaRequired = new Set(schema.required ?? []);
  const tsPropNames = new Set(Object.keys(spec.fields));
  const schemaPropNames = new Set(Object.keys(schemaProps));

  for (const name of tsPropNames) {
    if (!schemaPropNames.has(name)) {
      errors.push(`${nodePath}: TS property "${name}" missing from JSON schema properties`);
    }
    if (!schemaRequired.has(name)) {
      errors.push(`${nodePath}: TS property "${name}" missing from JSON schema required[]`);
    }
  }
  for (const name of schemaPropNames) {
    if (!tsPropNames.has(name)) {
      errors.push(`${nodePath}: JSON schema property "${name}" missing from TypeScript interface`);
    }
  }

  for (const [name, childSpec] of Object.entries(spec.fields)) {
    const childSchema = schemaProps[name];
    if (!childSchema) continue;
    checkSpecAgainstSchema(childSpec, childSchema, `${nodePath}.${name}`, errors, stats);
  }
}

export function verifySchemaTypeParity(): {
  ok: boolean;
  errors: string[];
  parameterEnums: number;
  scenarioEnums: number;
} {
  const source = fs.readFileSync(TYPES_FILE, "utf-8");
  const resolved = new Map<string, Record<string, TsFieldSpec>>();

  const paramFields = parseInterfaceFields(extractInterfaceBody(source, "ParameterConfig"), resolved);
  resolved.set("ParameterConfig", paramFields);
  const scenarioFields = parseInterfaceFields(extractInterfaceBody(source, "ScenarioPayload"), resolved);
  resolved.set("ScenarioPayload", scenarioFields);

  const paramSchema = JSON.parse(fs.readFileSync(PARAM_SCHEMA_FILE, "utf-8")) as JsonSchemaNode;
  const scenarioSchema = JSON.parse(fs.readFileSync(SCENARIO_SCHEMA_FILE, "utf-8")) as JsonSchemaNode;

  const errors: string[] = [];
  if (paramSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    errors.push("parameter_schema.json must declare Draft-07 $schema");
  }
  if (scenarioSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    errors.push("scenario_schema.json must declare Draft-07 $schema");
  }

  const paramStats = { enumsChecked: 0, objectsChecked: 0 };
  const scenarioStats = { enumsChecked: 0, objectsChecked: 0 };

  checkSpecAgainstSchema(
    { kind: "object", fields: paramFields },
    paramSchema,
    "ParameterConfig",
    errors,
    paramStats
  );
  if (paramStats.enumsChecked !== 14) {
    errors.push(`Expected 14 categorical enum fields in ParameterConfig, checked ${paramStats.enumsChecked}`);
  }

  checkSpecAgainstSchema(
    { kind: "object", fields: scenarioFields },
    scenarioSchema,
    "ScenarioPayload",
    errors,
    scenarioStats
  );
  if (scenarioStats.enumsChecked !== 3) {
    errors.push(`Expected 3 categorical enum fields in ScenarioPayload.emergence_profile, checked ${scenarioStats.enumsChecked}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    parameterEnums: paramStats.enumsChecked,
    scenarioEnums: scenarioStats.enumsChecked,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = verifySchemaTypeParity();
  if (!result.ok) {
    console.error("Schema <-> TypeScript parity check FAILED:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  // Validate DVL source panel v1 schema & seed feed parity
  const panelSchemaPath = path.resolve(ROOT, "config", "schemas", "source_panel_v1.schema.json");
  const seedStorePath = path.resolve(ROOT, "data", "seed", "oasios_store.json");
  const panelSchema = JSON.parse(fs.readFileSync(panelSchemaPath, "utf-8")) as JsonSchemaNode;
  if (panelSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("source_panel_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const seedStore = JSON.parse(fs.readFileSync(seedStorePath, "utf-8")) as {
    feeds?: Array<{ id: string }>;
  };
  const knownFeedIds = new Set((seedStore.feeds ?? []).map((f) => f.id));
  const loadedPanel = loadSourcePanel();
  const panelCheck = validateSourcePanel(loadedPanel.panel, knownFeedIds);
  if (!panelCheck.ok) {
    console.error("DVL source_panel_v1 validation FAILED:");
    for (const err of panelCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  // Validate DVL forecast registry v2 schema
  const regV2SchemaPath = path.resolve(ROOT, "config", "schemas", "forecast_registry_v2.schema.json");
  const regV2Schema = JSON.parse(fs.readFileSync(regV2SchemaPath, "utf-8")) as JsonSchemaNode;
  if (regV2Schema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("forecast_registry_v2.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const v2Actions = regV2Schema.properties?.action?.enum ?? [];
  if (
    !v2Actions.includes("register") ||
    !v2Actions.includes("supersede") ||
    !v2Actions.includes("resolve") ||
    v2Actions.includes("amend")
  ) {
    console.error("forecast_registry_v2.schema.json action enum must be [register, supersede, resolve] (no amend)");
    process.exit(1);
  }

  // Validate DVL topic pool v1 schema
  const topicSchemaPath = path.resolve(ROOT, "config", "schemas", "dvl_topic_pool_v1.schema.json");
  const topicSchema = JSON.parse(fs.readFileSync(topicSchemaPath, "utf-8")) as JsonSchemaNode;
  if (topicSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("dvl_topic_pool_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const topicActions = topicSchema.properties?.action?.enum ?? [];
  for (const requiredAction of ["propose", "approve", "merge", "reject", "record_match"]) {
    if (!topicActions.includes(requiredAction)) {
      console.error(`dvl_topic_pool_v1.schema.json missing action "${requiredAction}"`);
      process.exit(1);
    }
  }
  const topicStatuses = topicSchema.properties?.payload?.properties?.status?.enum ?? [];
  for (const requiredStatus of ["proposed", "approved", "merged", "rejected"]) {
    if (!topicStatuses.includes(requiredStatus)) {
      console.error(`dvl_topic_pool_v1.schema.json missing topic status "${requiredStatus}"`);
      process.exit(1);
    }
  }

  // Validate DVL hypothesis v1 schema
  const hypSchemaPath = path.resolve(ROOT, "config", "schemas", "dvl_hypothesis_v1.schema.json");
  const hypSchema = JSON.parse(fs.readFileSync(hypSchemaPath, "utf-8")) as JsonSchemaNode;
  if (hypSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("dvl_hypothesis_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const hypActions = hypSchema.properties?.action?.enum ?? [];
  for (const requiredAction of ["propose", "auto_reject", "edit", "approve", "reject", "expire", "resolve", "dispute"]) {
    if (!hypActions.includes(requiredAction)) {
      console.error(`dvl_hypothesis_v1.schema.json missing action "${requiredAction}"`);
      process.exit(1);
    }
  }
  const hypStatuses = hypSchema.properties?.payload?.properties?.status?.enum ?? [];
  for (const requiredStatus of ["candidate", "auto_rejected", "edited", "approved", "rejected", "expired", "resolved"]) {
    if (!hypStatuses.includes(requiredStatus)) {
      console.error(`dvl_hypothesis_v1.schema.json missing status "${requiredStatus}"`);
      process.exit(1);
    }
  }

  // Validate DVL trend report v1 schema (D4)
  const trendReportSchemaPath = path.resolve(ROOT, "config", "schemas", "dvl_trend_report_v1.schema.json");
  const trendReportSchema = JSON.parse(fs.readFileSync(trendReportSchemaPath, "utf-8")) as JsonSchemaNode;
  if (trendReportSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("dvl_trend_report_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const trendStatuses = trendReportSchema.properties?.status?.enum ?? [];
  if (!trendStatuses.includes("ok") || !trendStatuses.includes("insufficient_data")) {
    console.error("dvl_trend_report_v1.schema.json status enum must include [ok, insufficient_data]");
    process.exit(1);
  }

  // Validate DVL trend mapping rules v1 schema & active config (D5)
  const trendRulesSchemaPath = path.resolve(ROOT, "config", "schemas", "dvl_trend_mapping_rules_v1.schema.json");
  const trendRulesSchema = JSON.parse(fs.readFileSync(trendRulesSchemaPath, "utf-8")) as JsonSchemaNode;
  if (trendRulesSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("dvl_trend_mapping_rules_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const loadedTrendRules = loadTrendMappingRules();
  const ajv = new Ajv({ allErrors: true });
  const validateTrendRules = ajv.compile(trendRulesSchema);
  if (!validateTrendRules(loadedTrendRules.rules)) {
    console.error("DVL trend_mapping_rules_v1 validation FAILED:");
    for (const err of validateTrendRules.errors ?? []) {
      console.error(`  - ${err.instancePath || "/"} ${err.message ?? "invalid"}`);
    }
    process.exit(1);
  }
  const protectedSet = new Set(loadedTrendRules.rules.protected_capability_parameters);
  const seenRuleIds = new Set<string>();
  for (const rule of loadedTrendRules.rules.rules) {
    if (seenRuleIds.has(rule.rule_id)) {
      console.error(`DVL trend_mapping_rules_v1 duplicate rule_id: "${rule.rule_id}"`);
      process.exit(1);
    }
    seenRuleIds.add(rule.rule_id);
    if (protectedSet.has(rule.target_parameter)) {
      console.error(
        `DVL trend_mapping_rules_v1 rule "${rule.rule_id}" targets protected parameter "${rule.target_parameter}"`
      );
      process.exit(1);
    }
    if (rule.min > rule.max) {
      console.error(`DVL trend_mapping_rules_v1 rule "${rule.rule_id}" has min > max`);
      process.exit(1);
    }
  }

  // Validate OASIOS research mandate v1 schema & starter active mandate
  const mandateSchemaPath = path.resolve(ROOT, DEFAULT_RESEARCH_MANDATE_SCHEMA_PATH);
  const mandateSchema = JSON.parse(fs.readFileSync(mandateSchemaPath, "utf-8")) as JsonSchemaNode;
  if (mandateSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("research_mandate_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const activeMandatePath = path.resolve(ROOT, DEFAULT_RESEARCH_MANDATE_PATH);
  const activeMandateRaw = JSON.parse(fs.readFileSync(activeMandatePath, "utf-8")) as ResearchMandateV1;
  const mandateCheck = validateResearchMandateStructure(activeMandateRaw, mandateSchemaPath);
  if (!mandateCheck.ok) {
    console.error("DVL research_mandate_v1 validation FAILED:");
    for (const err of mandateCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  if (
    activeMandateRaw.scope.panel_version !== loadedPanel.panel.panel_version ||
    activeMandateRaw.scope.panel_sha256 !== loadedPanel.panel_sha256
  ) {
    console.error(
      `DVL research_mandate_v1 panel binding mismatch: expected ${loadedPanel.panel.panel_version} (${loadedPanel.panel_sha256}), got ${activeMandateRaw.scope.panel_version} (${activeMandateRaw.scope.panel_sha256})`
    );
    process.exit(1);
  }

  // Validate OASIOS research opportunity v1 & research study v1 schemas (Phase 3)
  const opportunitySchemaPath = path.resolve(ROOT, DEFAULT_OPPORTUNITY_SCHEMA_PATH);
  const opportunitySchema = JSON.parse(fs.readFileSync(opportunitySchemaPath, "utf-8")) as JsonSchemaNode;
  if (opportunitySchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("research_opportunity_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const sampleDigest = "0".repeat(64);
  const sampleOpportunity = {
    schema_version: RESEARCH_OPPORTUNITY_SCHEMA_VERSION,
    opportunity_id: "opp:forecast-error-audit:sample0001",
    trigger_key: "forecast_error_audit:sample:last_value:count",
    family: "forecast_error_audit",
    detected_at: "2027-01-01T00:00:00.000Z",
    source_refs: [
      {
        kind: "score_report",
        ref: "briefings/sample-score.json",
        sha256: sampleDigest,
      },
    ],
    gap_summary: "Schema smoke-check sample opportunity.",
    priority: {
      score: 0.25,
      severity: 0.5,
      persistence_weeks: 2,
      evidence_completeness: 1,
    },
    status: "open",
    reason: null,
    linked_study_id: null,
    mandate_id: activeMandateRaw.mandate_id,
    mandate_version: activeMandateRaw.mandate_version,
    mandate_sha256: sampleDigest,
    previous_sha256: null,
    sha256: sampleDigest,
  };
  const opportunityCheck = validateOpportunityStructure(sampleOpportunity, opportunitySchemaPath);
  if (!opportunityCheck.ok) {
    console.error("DVL research_opportunity_v1 validation FAILED:");
    for (const err of opportunityCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const studySchemaPath = path.resolve(ROOT, DEFAULT_STUDY_SCHEMA_PATH);
  const studySchema = JSON.parse(fs.readFileSync(studySchemaPath, "utf-8")) as JsonSchemaNode;
  if (studySchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("research_study_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const sampleStudy = {
    schema_version: RESEARCH_STUDY_SCHEMA_VERSION,
    study_id: "study:forecast-error-audit:sample0001",
    opportunity_id: sampleOpportunity.opportunity_id,
    family: "forecast_error_audit",
    protocol_id: "protocol-forecast-audit-v1",
    selected_method: "baseline_error_decomposition",
    ontology_version: "2.0",
    status: "planned",
    started_at: "2027-01-01T00:00:00.000Z",
    closed_at: null,
    cycle_budget: 4,
    cycles_used: 0,
    artifact_refs: [],
    closure_reason: null,
    mandate_id: activeMandateRaw.mandate_id,
    mandate_version: activeMandateRaw.mandate_version,
    mandate_sha256: sampleDigest,
    previous_sha256: null,
    sha256: sampleDigest,
  };
  const studyCheck = validateStudyStructure(sampleStudy, studySchemaPath);
  if (!studyCheck.ok) {
    console.error("DVL research_study_v1 validation FAILED:");
    for (const err of studyCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  // Validate OASIOS epistemic investigation v1 & exception request v1 schemas (Phase 4)
  const invSchemaPath = path.resolve(ROOT, DEFAULT_INVESTIGATION_SCHEMA_PATH);
  const invSchema = JSON.parse(fs.readFileSync(invSchemaPath, "utf-8")) as JsonSchemaNode;
  if (invSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("epistemic_investigation_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const sampleInvestigation = {
    schema_version: EPISTEMIC_INVESTIGATION_SCHEMA_VERSION,
    investigation_id: "inv:directional-conflict:sample0001",
    disagreement_kind: "directional_conflict",
    subject_key: "safety:2027-W01",
    consequentiality: "ordinary",
    status: "open",
    opened_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
    evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: sampleDigest }],
    competing_explanations: [
      {
        explanation_id: "exp_a",
        label: "Sample explanation",
        support_score: 0.6,
        evidence_summary: "Schema smoke check.",
      },
    ],
    model_comparison: null,
    robustness_rating: "not_applicable",
    sufficiency_status: "sufficient",
    disposition_reason: null,
    linked_exception_id: null,
    mandate_id: activeMandateRaw.mandate_id,
    mandate_version: activeMandateRaw.mandate_version,
    mandate_sha256: sampleDigest,
    previous_sha256: null,
    sha256: sampleDigest,
  };
  const invCheck = validateInvestigationStructure(sampleInvestigation, invSchemaPath);
  if (!invCheck.ok) {
    console.error("DVL epistemic_investigation_v1 validation FAILED:");
    for (const err of invCheck.errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const excSchemaPath = path.resolve(ROOT, DEFAULT_EXCEPTION_SCHEMA_PATH);
  const excSchema = JSON.parse(fs.readFileSync(excSchemaPath, "utf-8")) as JsonSchemaNode;
  if (excSchema.$schema !== "http://json-schema.org/draft-07/schema#") {
    console.error("exception_request_v1.schema.json must declare Draft-07 $schema");
    process.exit(1);
  }
  const sampleException = {
    schema_version: EXCEPTION_REQUEST_SCHEMA_VERSION,
    exception_id: "exc:sample0001",
    investigation_id: sampleInvestigation.investigation_id,
    category: "unresolved_contradiction",
    severity: "medium",
    summary: "Schema smoke-check sample exception request.",
    evidence_refs: [{ kind: "weekly_snapshot", ref: "snapshots/2027-W01.json", sha256: sampleDigest }],
    options: [
      { option_id: "opt_defer", label: "Defer", tradeoff: "Wait for next weekly snapshot." },
      { option_id: "opt_review", label: "Review", tradeoff: "Manual adjudication now." },
    ],
    status: "open",
    created_at: "2027-01-01T00:00:00.000Z",
    resolved_at: null,
    resolution_note: null,
    mandate_id: activeMandateRaw.mandate_id,
    mandate_version: activeMandateRaw.mandate_version,
    mandate_sha256: sampleDigest,
    previous_sha256: null,
    sha256: sampleDigest,
  };
  const excCheck = validateExceptionRequestStructure(sampleException, excSchemaPath);
  if (!excCheck.ok) {
    console.error("DVL exception_request_v1 validation FAILED:");
    for (const err of excCheck.errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `Schema <-> TypeScript parity OK (${result.parameterEnums} ParameterConfig enums, ${result.scenarioEnums} ScenarioPayload enums verified; DVL panel ${loadedPanel.panel.panel_version} ${loadedPanel.panel.sources.length} feeds verified; forecast_registry_v2, dvl_topic_pool_v1, dvl_hypothesis_v1, dvl_trend_report_v1, dvl_trend_mapping_rules_v1, research_mandate_v1, research_opportunity_v1, research_study_v1, epistemic_investigation_v1 & exception_request_v1 schemas verified).`
  );
}
