import { executeExperimentStateless } from "./pipelineStateless.ts";
import { validateOntologyV2Combination } from "./emergenceOntologyV2Engine.ts";
import type {
  GenerationMethod,
  ScenarioRecord,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export interface SwitchoverMethodReport {
  method: Exclude<GenerationMethod, "controlled">;
  seeds: number[];
  v1: {
    total: number;
    validated: number;
    pass_rate: number;
    has_v2_fields: boolean;
    semantic_warnings_per_scenario: number;
    publication_state: string;
    blocking_codes: string[];
  };
  v2: {
    total: number;
    validated: number;
    pass_rate: number;
    schema_valid_count: number;
    ontology_consistency_issues: number;
    stated_assumption_count: number;
    temporal_stances: Record<string, number>;
    visibilities: Record<string, number>;
    semantic_warnings_per_scenario: number;
    publication_state: string;
    blocking_codes: string[];
  };
  meets_agreed_threshold: boolean;
}

export interface OntologySwitchoverReport {
  evaluated_at: string;
  agreed_min_gate_pass_rate: number;
  default_version_recommended: "1.0" | "2.0";
  ready_to_switch_default: boolean;
  v1_replay_preserved: true;
  methods: SwitchoverMethodReport[];
  overall: {
    v1_total: number;
    v1_validated: number;
    v1_pass_rate: number;
    v2_total: number;
    v2_validated: number;
    v2_pass_rate: number;
    v2_schema_valid: number;
    v2_consistency_issues: number;
  };
}

function countBy(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const val of values) {
    out[val] = (out[val] ?? 0) + 1;
  }
  return out;
}

function countV2Issues(
  scenarios: ScenarioRecord[],
  validationRecords: ValidationRecord[]
): number {
  const ids = new Set(scenarios.map((s) => s.id));
  return validationRecords.reduce((sum, vr) => {
    if (!ids.has(vr.scenario_id)) return sum;
    if (vr.validator_name !== "EmergenceOntologyV2Validator") return sum;
    return sum + vr.errors.length + vr.warnings.length;
  }, 0);
}

/**
 * Runs both Ontology v1.0 and v2.0 on the exact same seeds across all four
 * generation methods (speculative, evidence_based, genetic, multi_asi) and
 * evaluates v2 against the pre-agreed minimum gate pass rate.
 */
export async function runOntologySwitchoverComparison(input: {
  signals: SignalRecord[];
  seeds?: number[];
  agreedMinGatePassRate?: number;
  countPerMethod?: number;
}): Promise<OntologySwitchoverReport> {
  const baseSeeds = input.seeds?.length ? input.seeds : [510, 520];
  const agreedMin =
    typeof input.agreedMinGatePassRate === "number" &&
    Number.isFinite(input.agreedMinGatePassRate)
      ? Math.max(0, Math.min(1, input.agreedMinGatePassRate))
      : 1.0;
  const count = Math.max(1, Math.min(4, Math.trunc(input.countPerMethod ?? 2)));
  const methods: Array<Exclude<GenerationMethod, "controlled">> = [
    "speculative",
    "evidence_based",
    "genetic",
    "multi_asi",
  ];

  // Deterministic parent pools built separately for v1 and v2 on the same seed
  const v1ParentsRun = await executeExperimentStateless({
    name: "Switchover v1 Parent Pool",
    generation_method: "speculative",
    count: 2,
    random_seed: baseSeeds[0] - 10,
    signals: input.signals,
    use_ollama: false,
    ontology_version: "1.0",
  });
  const v2ParentsRun = await executeExperimentStateless({
    name: "Switchover v2 Parent Pool",
    generation_method: "speculative",
    count: 2,
    random_seed: baseSeeds[0] - 10,
    signals: input.signals,
    use_ollama: false,
    ontology_version: "2.0",
  });

  const methodReports: SwitchoverMethodReport[] = [];

  for (const method of methods) {
    const methodSeeds = baseSeeds.slice(0, 1).map((s) => s);
    const v1Run = await executeExperimentStateless({
      name: `Switchover v1 ${method}`,
      generation_method: method,
      count,
      offspring_count: count,
      generations: 2,
      population_size: 6,
      random_seed: methodSeeds[0],
      signals: input.signals,
      use_ollama: false,
      ontology_version: "1.0",
      parent_scenarios: method === "genetic" ? v1ParentsRun.scenarios : undefined,
      archive_scenarios: method === "genetic" ? v1ParentsRun.scenarios : undefined,
    });
    const v2Run = await executeExperimentStateless({
      name: `Switchover v2 ${method}`,
      generation_method: method,
      count,
      offspring_count: count,
      generations: 2,
      population_size: 6,
      random_seed: methodSeeds[0],
      signals: input.signals,
      use_ollama: false,
      ontology_version: "2.0",
      parent_scenarios: method === "genetic" ? v2ParentsRun.scenarios : undefined,
      archive_scenarios: method === "genetic" ? v2ParentsRun.scenarios : undefined,
    });

    const v1PassRate =
      v1Run.scenarios.length > 0 ? v1Run.validated / v1Run.scenarios.length : 0;
    const v2PassRate =
      v2Run.scenarios.length > 0 ? v2Run.validated / v2Run.scenarios.length : 0;

    const schemaValidCount = v2Run.scenarios.filter((sc) => {
      const onto = sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2;
      return Boolean(onto && validateOntologyV2Combination(onto).ok);
    }).length;

    const statedAssumptionCount = v2Run.scenarios.filter((sc) => {
      const a =
        sc.emergence_evidence_assumption ??
        sc.assembled_data?.emergence_evidence_assumption;
      return Boolean(
        a &&
          a.basis === "stated_assumption" &&
          a.signal_support === "cannot_establish_covert_emergence"
      );
    }).length;

    const v2Issues = countV2Issues(v2Run.scenarios, v2Run.validationRecords);

    const temporalStances = countBy(
      v2Run.scenarios.map(
        (sc) =>
          (sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2)
            ?.timeline.temporal_stance ?? "missing"
      )
    );
    const visibilities = countBy(
      v2Run.scenarios.map(
        (sc) =>
          (sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2)
            ?.visibility ?? "missing"
      )
    );

    const v1SemRate =
      v1Run.diagnostic_gate.metrics.semantic_warnings_per_scenario ?? 0;
    const v2SemRate =
      v2Run.diagnostic_gate.metrics.semantic_warnings_per_scenario ?? 0;
    const v1BlockCodes = (v1Run.diagnostic_gate.blocking_reasons ?? []).map(
      (r) => r.code
    );
    const v2BlockCodes = (v2Run.diagnostic_gate.blocking_reasons ?? []).map(
      (r) => r.code
    );

    const meetsThreshold =
      v2PassRate >= agreedMin &&
      schemaValidCount === v2Run.scenarios.length &&
      statedAssumptionCount === v2Run.scenarios.length &&
      v2Issues === 0 &&
      v2SemRate <= 0.1;

    methodReports.push({
      method,
      seeds: methodSeeds,
      v1: {
        total: v1Run.scenarios.length,
        validated: v1Run.validated,
        pass_rate: Math.round(v1PassRate * 1000) / 1000,
        has_v2_fields: v1Run.scenarios.some(
          (sc) => Boolean(sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2)
        ),
        semantic_warnings_per_scenario: v1SemRate,
        publication_state: v1Run.diagnostic_gate.publication_state,
        blocking_codes: v1BlockCodes,
      },
      v2: {
        total: v2Run.scenarios.length,
        validated: v2Run.validated,
        pass_rate: Math.round(v2PassRate * 1000) / 1000,
        schema_valid_count: schemaValidCount,
        ontology_consistency_issues: v2Issues,
        stated_assumption_count: statedAssumptionCount,
        temporal_stances: temporalStances,
        visibilities: visibilities,
        semantic_warnings_per_scenario: v2SemRate,
        publication_state: v2Run.diagnostic_gate.publication_state,
        blocking_codes: v2BlockCodes,
      },
      meets_agreed_threshold: meetsThreshold,
    });
  }

  const v1Total = methodReports.reduce((s, m) => s + m.v1.total, 0);
  const v1Validated = methodReports.reduce((s, m) => s + m.v1.validated, 0);
  const v2Total = methodReports.reduce((s, m) => s + m.v2.total, 0);
  const v2Validated = methodReports.reduce((s, m) => s + m.v2.validated, 0);
  const v2SchemaValid = methodReports.reduce((s, m) => s + m.v2.schema_valid_count, 0);
  const v2IssuesTotal = methodReports.reduce(
    (s, m) => s + m.v2.ontology_consistency_issues,
    0
  );
  const readyToSwitch = methodReports.every((m) => m.meets_agreed_threshold);

  return {
    evaluated_at: new Date().toISOString(),
    agreed_min_gate_pass_rate: agreedMin,
    default_version_recommended: readyToSwitch ? "2.0" : "1.0",
    ready_to_switch_default: readyToSwitch,
    v1_replay_preserved: true,
    methods: methodReports,
    overall: {
      v1_total: v1Total,
      v1_validated: v1Validated,
      v1_pass_rate: v1Total > 0 ? Math.round((v1Validated / v1Total) * 1000) / 1000 : 0,
      v2_total: v2Total,
      v2_validated: v2Validated,
      v2_pass_rate: v2Total > 0 ? Math.round((v2Validated / v2Total) * 1000) / 1000 : 0,
      v2_schema_valid: v2SchemaValid,
      v2_consistency_issues: v2IssuesTotal,
    },
  };
}
