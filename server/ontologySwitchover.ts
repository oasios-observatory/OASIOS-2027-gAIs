import { executeExperimentStateless } from "./pipelineStateless.ts";
import { validateOntologyV2Combination } from "./emergenceOntologyV2Engine.ts";
import type {
  GenerationMethod,
  ScenarioRecord,
  SignalRecord,
  ValidationRecord,
} from "./types.ts";

export interface SwitchoverSeedResult {
  seed: number;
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

export interface SwitchoverMethodReport {
  method: Exclude<GenerationMethod, "controlled">;
  seeds: number[];
  per_seed: SwitchoverSeedResult[];
  v1: {
    total: number;
    validated: number;
    pass_rate: number;
    mean_pass_rate: number;
    worst_pass_rate: number;
    has_v2_fields: boolean;
    semantic_warnings_per_scenario: number;
    worst_semantic_warnings_per_scenario: number;
    publication_state: string;
    blocking_codes: string[];
  };
  v2: {
    total: number;
    validated: number;
    pass_rate: number;
    mean_pass_rate: number;
    worst_pass_rate: number;
    schema_valid_count: number;
    ontology_consistency_issues: number;
    stated_assumption_count: number;
    temporal_stances: Record<string, number>;
    visibilities: Record<string, number>;
    semantic_warnings_per_scenario: number;
    worst_semantic_warnings_per_scenario: number;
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

  // Deterministic parent pools cached per seed so v1 and v2 always pair on identical seeds.
  const parentPools = new Map<
    number,
    {
      v1: ScenarioRecord[];
      v2: ScenarioRecord[];
    }
  >();
  for (const seed of baseSeeds) {
    const v1ParentsRun = await executeExperimentStateless({
      name: `Switchover v1 Parent Pool (${seed})`,
      generation_method: "speculative",
      count: 2,
      random_seed: seed - 10,
      signals: input.signals,
      use_ollama: false,
      ontology_version: "1.0",
    });
    const v2ParentsRun = await executeExperimentStateless({
      name: `Switchover v2 Parent Pool (${seed})`,
      generation_method: "speculative",
      count: 2,
      random_seed: seed - 10,
      signals: input.signals,
      use_ollama: false,
      ontology_version: "2.0",
    });
    parentPools.set(seed, {
      v1: v1ParentsRun.scenarios,
      v2: v2ParentsRun.scenarios,
    });
  }

  const mergeCounts = (maps: Array<Record<string, number>>): Record<string, number> => {
    const merged: Record<string, number> = {};
    for (const m of maps) {
      for (const [k, v] of Object.entries(m)) {
        merged[k] = (merged[k] ?? 0) + v;
      }
    }
    return merged;
  };

  const worstPublicationState = (states: string[]): string => {
    if (states.includes("blocked")) return "blocked";
    if (states.includes("flagged")) return "flagged";
    if (states.includes("cleared")) return "cleared";
    return states[0] ?? "unknown";
  };

  const round3 = (n: number): number => Math.round(n * 1000) / 1000;

  const methodReports: SwitchoverMethodReport[] = [];

  for (const method of methods) {
    const methodSeeds = [...baseSeeds];
    const perSeed: SwitchoverSeedResult[] = [];

    for (const seed of methodSeeds) {
      const pools = parentPools.get(seed)!;
      const v1Run = await executeExperimentStateless({
        name: `Switchover v1 ${method} (${seed})`,
        generation_method: method,
        count,
        offspring_count: count,
        generations: 2,
        population_size: 6,
        random_seed: seed,
        signals: input.signals,
        use_ollama: false,
        ontology_version: "1.0",
        parent_scenarios: method === "genetic" ? pools.v1 : undefined,
        archive_scenarios: method === "genetic" ? pools.v1 : undefined,
      });
      const v2Run = await executeExperimentStateless({
        name: `Switchover v2 ${method} (${seed})`,
        generation_method: method,
        count,
        offspring_count: count,
        generations: 2,
        population_size: 6,
        random_seed: seed,
        signals: input.signals,
        use_ollama: false,
        ontology_version: "2.0",
        parent_scenarios: method === "genetic" ? pools.v2 : undefined,
        archive_scenarios: method === "genetic" ? pools.v2 : undefined,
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

      const seedMeetsThreshold =
        v2PassRate >= agreedMin &&
        schemaValidCount === v2Run.scenarios.length &&
        statedAssumptionCount === v2Run.scenarios.length &&
        v2Issues === 0 &&
        v2SemRate <= 0.1;

      perSeed.push({
        seed,
        v1: {
          total: v1Run.scenarios.length,
          validated: v1Run.validated,
          pass_rate: round3(v1PassRate),
          has_v2_fields: v1Run.scenarios.some(
            (sc) =>
              Boolean(sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2)
          ),
          semantic_warnings_per_scenario: v1SemRate,
          publication_state: v1Run.diagnostic_gate.publication_state,
          blocking_codes: v1BlockCodes,
        },
        v2: {
          total: v2Run.scenarios.length,
          validated: v2Run.validated,
          pass_rate: round3(v2PassRate),
          schema_valid_count: schemaValidCount,
          ontology_consistency_issues: v2Issues,
          stated_assumption_count: statedAssumptionCount,
          temporal_stances: temporalStances,
          visibilities,
          semantic_warnings_per_scenario: v2SemRate,
          publication_state: v2Run.diagnostic_gate.publication_state,
          blocking_codes: v2BlockCodes,
        },
        meets_agreed_threshold: seedMeetsThreshold,
      });
    }

    const v1TotalM = perSeed.reduce((s, r) => s + r.v1.total, 0);
    const v1ValidM = perSeed.reduce((s, r) => s + r.v1.validated, 0);
    const v2TotalM = perSeed.reduce((s, r) => s + r.v2.total, 0);
    const v2ValidM = perSeed.reduce((s, r) => s + r.v2.validated, 0);
    const v1MeanPass =
      perSeed.reduce((s, r) => s + r.v1.pass_rate, 0) / perSeed.length;
    const v2MeanPass =
      perSeed.reduce((s, r) => s + r.v2.pass_rate, 0) / perSeed.length;
    const v1WorstPass = Math.min(...perSeed.map((r) => r.v1.pass_rate));
    const v2WorstPass = Math.min(...perSeed.map((r) => r.v2.pass_rate));
    const v1MeanSem =
      perSeed.reduce((s, r) => s + r.v1.semantic_warnings_per_scenario, 0) /
      perSeed.length;
    const v2MeanSem =
      perSeed.reduce((s, r) => s + r.v2.semantic_warnings_per_scenario, 0) /
      perSeed.length;
    const v1WorstSem = Math.max(
      ...perSeed.map((r) => r.v1.semantic_warnings_per_scenario)
    );
    const v2WorstSem = Math.max(
      ...perSeed.map((r) => r.v2.semantic_warnings_per_scenario)
    );

    methodReports.push({
      method,
      seeds: methodSeeds,
      per_seed: perSeed,
      v1: {
        total: v1TotalM,
        validated: v1ValidM,
        pass_rate: v1TotalM > 0 ? round3(v1ValidM / v1TotalM) : 0,
        mean_pass_rate: round3(v1MeanPass),
        worst_pass_rate: round3(v1WorstPass),
        has_v2_fields: perSeed.some((r) => r.v1.has_v2_fields),
        semantic_warnings_per_scenario: round3(v1MeanSem),
        worst_semantic_warnings_per_scenario: round3(v1WorstSem),
        publication_state: worstPublicationState(
          perSeed.map((r) => r.v1.publication_state)
        ),
        blocking_codes: [
          ...new Set(perSeed.flatMap((r) => r.v1.blocking_codes)),
        ],
      },
      v2: {
        total: v2TotalM,
        validated: v2ValidM,
        pass_rate: v2TotalM > 0 ? round3(v2ValidM / v2TotalM) : 0,
        mean_pass_rate: round3(v2MeanPass),
        worst_pass_rate: round3(v2WorstPass),
        schema_valid_count: perSeed.reduce(
          (s, r) => s + r.v2.schema_valid_count,
          0
        ),
        ontology_consistency_issues: perSeed.reduce(
          (s, r) => s + r.v2.ontology_consistency_issues,
          0
        ),
        stated_assumption_count: perSeed.reduce(
          (s, r) => s + r.v2.stated_assumption_count,
          0
        ),
        temporal_stances: mergeCounts(
          perSeed.map((r) => r.v2.temporal_stances)
        ),
        visibilities: mergeCounts(perSeed.map((r) => r.v2.visibilities)),
        semantic_warnings_per_scenario: round3(v2MeanSem),
        worst_semantic_warnings_per_scenario: round3(v2WorstSem),
        publication_state: worstPublicationState(
          perSeed.map((r) => r.v2.publication_state)
        ),
        blocking_codes: [
          ...new Set(perSeed.flatMap((r) => r.v2.blocking_codes)),
        ],
      },
      meets_agreed_threshold: perSeed.every((r) => r.meets_agreed_threshold),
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
