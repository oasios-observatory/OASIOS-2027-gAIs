import type {
  EmergenceOntologyV2,
  TemporalStanceV2,
} from "./emergenceOntologyV2Engine.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "./trajectoryEngine.ts";
import type {
  ParameterConfig,
  ScenarioTrajectory,
  ScenarioUncertaintyQuantification,
} from "./types.ts";

export interface ScenarioTrajectoryV2 extends ScenarioTrajectory {
  ontology_version: "2.0";
  temporal_stance: TemporalStanceV2;
  reference_year: number;
  emergence_year: number | null;
  offset_years: number | null;
  emergence_lies_ahead: boolean;
}

/**
 * Builds an Ontology 2.0 trajectory WITHOUT modifying frozen server/trajectoryEngine.ts
 * and WITHOUT assuming emergence always lies at least 1 year in the future.
 */
export function buildScenarioTrajectoryV2(input: {
  parameters: ParameterConfig;
  ontology: EmergenceOntologyV2;
  uncertainty?: ScenarioUncertaintyQuantification | null;
  createdAtIso?: string;
  provenance?: Record<string, unknown>;
}): ScenarioTrajectoryV2 {
  const { parameters, ontology, createdAtIso, provenance } = input;
  const referenceYear = ontology.timeline.reference_year ?? 2026;
  const offsetYears = ontology.timeline.offset_years;
  const stance = ontology.timeline.temporal_stance;
  const emergenceYear =
    typeof offsetYears === "number" && Number.isFinite(offsetYears)
      ? Math.round((referenceYear + offsetYears) * 100) / 100
      : null;

  const resolvedUncertainty =
    input.uncertainty ??
    buildUncertaintyQuantification({
      parameters,
      method: "speculative",
      provenance: provenance ?? {},
    });

  const base = buildScenarioTrajectory({
    parameters,
    uncertainty: resolvedUncertainty,
    createdAtIso,
    provenance,
  });

  if (stance === "past" && emergenceYear !== null) {
    // Shift trajectory window so emergence precedes the present reference year
    const leadInYears = 2;
    const pastStartYear = Math.floor(emergenceYear) - leadInYears;
    const postWindowYears = Math.max(4, Math.ceil(referenceYear - pastStartYear) + 2);
    const shift = pastStartYear - base.start_year;

    const shiftedPhases = base.phases.map((phase) => ({
      ...phase,
      year: Math.round((phase.year + shift) * 10) / 10,
    }));
    const shiftedInflections = base.inflection_events.map((ev) => ({
      ...ev,
      year: Math.round((ev.year + shift) * 10) / 10,
    }));

    return {
      ...base,
      schema_version: "trajectory-v2.0",
      start_year: pastStartYear,
      horizon_years: postWindowYears,
      end_year: pastStartYear + postWindowYears,
      peak_flashpoint_year: Math.round((base.peak_flashpoint_year + shift) * 10) / 10,
      phases: shiftedPhases,
      inflection_events: shiftedInflections,
      ontology_version: "2.0",
      temporal_stance: stance,
      reference_year: referenceYear,
      emergence_year: emergenceYear,
      offset_years: offsetYears,
      emergence_lies_ahead: false,
    };
  }

  if (stance === "present") {
    // Center trajectory around the current reference year
    const leadInYears = 2;
    const startYear = referenceYear - leadInYears;
    const spanYears = Math.max(6, Math.min(12, base.horizon_years));
    const shift = startYear - base.start_year;

    return {
      ...base,
      schema_version: "trajectory-v2.0",
      start_year: startYear,
      horizon_years: spanYears,
      end_year: startYear + spanYears,
      peak_flashpoint_year: Math.round((base.peak_flashpoint_year + shift) * 10) / 10,
      phases: base.phases.map((phase) => ({
        ...phase,
        year: Math.round((phase.year + shift) * 10) / 10,
      })),
      inflection_events: base.inflection_events.map((ev) => ({
        ...ev,
        year: Math.round((ev.year + shift) * 10) / 10,
      })),
      ontology_version: "2.0",
      temporal_stance: stance,
      reference_year: referenceYear,
      emergence_year: referenceYear,
      offset_years: 0,
      emergence_lies_ahead: false,
    };
  }

  return {
    ...base,
    schema_version: "trajectory-v2.0",
    ontology_version: "2.0",
    temporal_stance: stance,
    reference_year: referenceYear,
    emergence_year: emergenceYear,
    offset_years: offsetYears,
    emergence_lies_ahead: stance === "future" && (offsetYears ?? 1) > 0,
  };
}
