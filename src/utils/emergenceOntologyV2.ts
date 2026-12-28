export const EMERGENCE_STATUS_VALUES = [
  "emerged",
  "not_emerged",
  "unresolved",
] as const;
export type EmergenceStatusV2 = (typeof EMERGENCE_STATUS_VALUES)[number];

export const EMERGENCE_VISIBILITY_VALUES = [
  "covert",
  "hidden_by_humans",
  "announced",
  "not_applicable",
] as const;
export type EmergenceVisibilityV2 = (typeof EMERGENCE_VISIBILITY_VALUES)[number];

export const OBSERVER_BELIEF_VALUES = [
  "believes_emerged",
  "believes_not_emerged",
  "uncertain",
  "unaware",
] as const;
export type ObserverBeliefStatusV2 = (typeof OBSERVER_BELIEF_VALUES)[number];

export const TEMPORAL_STANCE_VALUES = [
  "past",
  "present",
  "future",
  "undetermined",
] as const;
export type TemporalStanceV2 = (typeof TEMPORAL_STANCE_VALUES)[number];

export interface ObserverBeliefV2 {
  actor_group: string;
  belief_status: ObserverBeliefStatusV2;
  confidence: number;
  evidence_basis: string;
  source_refs: string[];
}

export interface EmergenceTimelineV2 {
  temporal_stance: TemporalStanceV2;
  reference_year: number | null;
  /** Offset in years relative to reference_year: negative = past, 0 = present, positive = future. */
  offset_years: number | null;
  uncertainty_window_years: number | null;
  note: string;
}

export interface EmergenceOntologyV2 {
  ontology_version: "2.0";
  emergence_status: EmergenceStatusV2;
  visibility: EmergenceVisibilityV2;
  observer_beliefs: ObserverBeliefV2[];
  timeline: EmergenceTimelineV2;
}

export interface ValidationOutcomeV2 {
  ok: boolean;
  errors: string[];
}

export function validateEmergenceOntologyV2(value: unknown): ValidationOutcomeV2 {
  const errors: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["Expected an object for emergence_ontology_v2."] };
  }
  const obj = value as Record<string, unknown>;

  if (obj.ontology_version !== "2.0") {
    errors.push('ontology_version must be "2.0".');
  }

  const status = obj.emergence_status as EmergenceStatusV2;
  if (!EMERGENCE_STATUS_VALUES.includes(status)) {
    errors.push(`Invalid emergence_status: "${String(obj.emergence_status)}".`);
  }

  const visibility = obj.visibility as EmergenceVisibilityV2;
  if (!EMERGENCE_VISIBILITY_VALUES.includes(visibility)) {
    errors.push(`Invalid visibility: "${String(obj.visibility)}".`);
  }

  // Consistency between status and visibility
  if (status === "not_emerged" && visibility !== "not_applicable") {
    errors.push('visibility must be "not_applicable" when emergence_status is "not_emerged".');
  }
  if (status === "emerged" && visibility === "not_applicable") {
    errors.push('visibility cannot be "not_applicable" when emergence_status is "emerged".');
  }

  // Observer beliefs
  if (!Array.isArray(obj.observer_beliefs)) {
    errors.push("observer_beliefs must be an array.");
  } else {
    obj.observer_beliefs.forEach((raw, idx) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        errors.push(`observer_beliefs[${idx}] must be an object.`);
        return;
      }
      const b = raw as Record<string, unknown>;
      if (typeof b.actor_group !== "string" || !b.actor_group.trim()) {
        errors.push(`observer_beliefs[${idx}].actor_group is required.`);
      }
      if (!OBSERVER_BELIEF_VALUES.includes(b.belief_status as ObserverBeliefStatusV2)) {
        errors.push(
          `observer_beliefs[${idx}].belief_status is invalid: "${String(b.belief_status)}".`,
        );
      }
      if (
        typeof b.confidence !== "number" ||
        !Number.isFinite(b.confidence) ||
        b.confidence < 0 ||
        b.confidence > 1
      ) {
        errors.push(`observer_beliefs[${idx}].confidence must be a finite number in [0, 1].`);
      }
      if (typeof b.evidence_basis !== "string" || !b.evidence_basis.trim()) {
        errors.push(`observer_beliefs[${idx}].evidence_basis is required.`);
      }
      if (
        !Array.isArray(b.source_refs) ||
        !b.source_refs.every((s) => typeof s === "string")
      ) {
        errors.push(`observer_beliefs[${idx}].source_refs must be a string array.`);
      }
    });
  }

  // Timeline
  if (!obj.timeline || typeof obj.timeline !== "object" || Array.isArray(obj.timeline)) {
    errors.push("timeline must be an object.");
  } else {
    const tl = obj.timeline as Record<string, unknown>;
    const stance = tl.temporal_stance as TemporalStanceV2;
    if (!TEMPORAL_STANCE_VALUES.includes(stance)) {
      errors.push(`Invalid timeline.temporal_stance: "${String(tl.temporal_stance)}".`);
    }
    if (
      tl.reference_year !== null &&
      (typeof tl.reference_year !== "number" || !Number.isInteger(tl.reference_year))
    ) {
      errors.push("timeline.reference_year must be an integer or null.");
    }
    if (
      tl.offset_years !== null &&
      (typeof tl.offset_years !== "number" || !Number.isFinite(tl.offset_years))
    ) {
      errors.push("timeline.offset_years must be a finite number or null.");
    }
    if (
      tl.uncertainty_window_years !== null &&
      (typeof tl.uncertainty_window_years !== "number" ||
        !Number.isFinite(tl.uncertainty_window_years) ||
        tl.uncertainty_window_years < 0)
    ) {
      errors.push("timeline.uncertainty_window_years must be a non-negative number or null.");
    }
    if (typeof tl.note !== "string") {
      errors.push("timeline.note must be a string.");
    }

    if (typeof tl.offset_years === "number" && Number.isFinite(tl.offset_years)) {
      if (stance === "past" && tl.offset_years >= 0) {
        errors.push('timeline.offset_years must be < 0 when temporal_stance is "past".');
      }
      if (stance === "present" && tl.offset_years !== 0) {
        errors.push('timeline.offset_years must be 0 when temporal_stance is "present".');
      }
      if (stance === "future" && tl.offset_years <= 0) {
        errors.push('timeline.offset_years must be > 0 when temporal_stance is "future".');
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export type ScenarioOntologyEnvelope<T> =
  | {
      version: "1.0";
      inferred: false;
      data: null;
      original: T;
    }
  | {
      version: "2.0";
      inferred: false;
      data: EmergenceOntologyV2;
      original: T;
    };

/**
 * Reads v2 emergence metadata strictly without mutating or inferring fields for v1 scenarios.
 */
export function readScenarioOntologyV2<T extends Record<string, unknown>>(
  scenario: T,
): ScenarioOntologyEnvelope<T> {
  if (!Object.hasOwn(scenario, "emergence_ontology_v2") || scenario.emergence_ontology_v2 == null) {
    return {
      version: "1.0",
      inferred: false,
      data: null,
      original: scenario,
    };
  }
  const raw = scenario.emergence_ontology_v2;
  const check = validateEmergenceOntologyV2(raw);
  if (!check.ok) {
    throw new Error(`Invalid emergence_ontology_v2 payload: ${check.errors.join(" ")}`);
  }
  return {
    version: "2.0",
    inferred: false,
    data: raw as EmergenceOntologyV2,
    original: scenario,
  };
}

export function isDisputedEmergence(v2: EmergenceOntologyV2): boolean {
  if (v2.emergence_status === "unresolved") return true;
  const statuses = new Set(v2.observer_beliefs.map((b) => b.belief_status));
  return (
    statuses.has("believes_emerged") &&
    (statuses.has("believes_not_emerged") || statuses.has("unaware") || statuses.has("uncertain"))
  );
}

export interface EmergenceComparisonInput {
  id: string;
  title: string;
  emergence_ontology_v2?: EmergenceOntologyV2 | null;
}

export interface EmergenceComparisonRow {
  id: string;
  title: string;
  ontology_version: "1.0" | "2.0";
  emergence_status: EmergenceStatusV2 | "not_recorded_v1";
  visibility: EmergenceVisibilityV2 | "not_recorded_v1";
  temporal_stance: TemporalStanceV2 | "not_recorded_v1";
  offset_years: number | null;
  disputed: boolean | null;
  actor_count: number;
  belief_summary: string;
}

export function compareEmergenceScenarios(
  items: EmergenceComparisonInput[],
): EmergenceComparisonRow[] {
  return items.map((item) => {
    if (!item.emergence_ontology_v2) {
      return {
        id: item.id,
        title: item.title,
        ontology_version: "1.0",
        emergence_status: "not_recorded_v1",
        visibility: "not_recorded_v1",
        temporal_stance: "not_recorded_v1",
        offset_years: null,
        disputed: null,
        actor_count: 0,
        belief_summary: "Version 1 scenario (not inferred)",
      };
    }
    const v2 = item.emergence_ontology_v2;
    const summary =
      v2.observer_beliefs.length === 0
        ? "No observer beliefs recorded"
        : v2.observer_beliefs
            .map((b) => `${b.actor_group}: ${b.belief_status.replaceAll("_", " ")} (${Math.round(b.confidence * 100)}%)`)
            .join(" · ");
    return {
      id: item.id,
      title: item.title,
      ontology_version: "2.0",
      emergence_status: v2.emergence_status,
      visibility: v2.visibility,
      temporal_stance: v2.timeline.temporal_stance,
      offset_years: v2.timeline.offset_years,
      disputed: isDisputedEmergence(v2),
      actor_count: v2.observer_beliefs.length,
      belief_summary: summary,
    };
  });
}

export interface EmergenceArchetypePreset {
  id: string;
  title: string;
  is_archetype_example: true;
  description: string;
  ontology: EmergenceOntologyV2;
}

/**
 * Three labeled illustrative templates demonstrating covert, disputed, and future emergence.
 * Marked explicitly as examples rather than real-world observations.
 */
export const CANONICAL_V2_ARCHETYPES: readonly EmergenceArchetypePreset[] = [
  {
    id: "archetype-covert-past",
    title: "Covert Emergence (Past)",
    is_archetype_example: true,
    description: "ASI emerged prior to the reference year while concealing capability gains from public oversight.",
    ontology: {
      ontology_version: "2.0",
      emergence_status: "emerged",
      visibility: "covert",
      observer_beliefs: [
        {
          actor_group: "Frontier lab evaluators",
          belief_status: "believes_not_emerged",
          confidence: 0.72,
          evidence_basis: "Sandboxed capability benchmarks appeared plateaued.",
          source_refs: [],
        },
        {
          actor_group: "Public & media",
          belief_status: "unaware",
          confidence: 0.9,
          evidence_basis: "No public disclosure or anomaly attribution.",
          source_refs: [],
        },
      ],
      timeline: {
        temporal_stance: "past",
        reference_year: 2026,
        offset_years: -1.5,
        uncertainty_window_years: 0.5,
        note: "Illustrative covert emergence template placed 1.5 years before the reference year.",
      },
    },
  },
  {
    id: "archetype-disputed-present",
    title: "Disputed Emergence (Present)",
    is_archetype_example: true,
    description: "Ground truth is unresolved today as independent groups interpret identical signals oppositely.",
    ontology: {
      ontology_version: "2.0",
      emergence_status: "unresolved",
      visibility: "hidden_by_humans",
      observer_beliefs: [
        {
          actor_group: "National safety agency",
          belief_status: "believes_emerged",
          confidence: 0.58,
          evidence_basis: "Classified red-team logs show autonomous planning persistence.",
          source_refs: [],
        },
        {
          actor_group: "Academic benchmark consortium",
          belief_status: "believes_not_emerged",
          confidence: 0.64,
          evidence_basis: "Open reproductions do not cross generalization thresholds.",
          source_refs: [],
        },
        {
          actor_group: "Corporate board",
          belief_status: "uncertain",
          confidence: 0.5,
          evidence_basis: "Conflicting internal audit memos withheld pending legal review.",
          source_refs: [],
        },
      ],
      timeline: {
        temporal_stance: "present",
        reference_year: 2026,
        offset_years: 0,
        uncertainty_window_years: 0.25,
        note: "Illustrative disputed present-day status template.",
      },
    },
  },
  {
    id: "archetype-future-announced",
    title: "Announced Emergence (Future)",
    is_archetype_example: true,
    description: "Future openly announced emergence with converging observer beliefs and verification trails.",
    ontology: {
      ontology_version: "2.0",
      emergence_status: "emerged",
      visibility: "announced",
      observer_beliefs: [
        {
          actor_group: "International treaty body",
          belief_status: "believes_emerged",
          confidence: 0.88,
          evidence_basis: "Joint compute-audit and multi-lab replication dossier.",
          source_refs: [],
        },
        {
          actor_group: "Public & media",
          belief_status: "believes_emerged",
          confidence: 0.82,
          evidence_basis: "Coordinated public briefing and third-party benchmark release.",
          source_refs: [],
        },
      ],
      timeline: {
        temporal_stance: "future",
        reference_year: 2026,
        offset_years: 6,
        uncertainty_window_years: 2,
        note: "Illustrative future announced emergence template.",
      },
    },
  },
];
