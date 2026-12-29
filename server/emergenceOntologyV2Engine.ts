import {
  EMERGENCE_STATUS_VALUES,
  EMERGENCE_VISIBILITY_VALUES,
  OBSERVER_BELIEF_VALUES,
  TEMPORAL_STANCE_VALUES,
  validateEmergenceOntologyV2,
  isDisputedEmergence,
  type EmergenceOntologyV2,
  type EmergenceStatusV2,
  type EmergenceVisibilityV2,
  type ObserverBeliefStatusV2,
  type ObserverBeliefV2,
  type TemporalStanceV2,
} from "../src/utils/emergenceOntologyV2.ts";
import { SeededRandom } from "./prng.ts";
import type {
  GenerationMethod,
  ParameterConfig,
  ScenarioPayload,
} from "./types.ts";

export {
  EMERGENCE_STATUS_VALUES,
  EMERGENCE_VISIBILITY_VALUES,
  OBSERVER_BELIEF_VALUES,
  TEMPORAL_STANCE_VALUES,
  validateEmergenceOntologyV2,
  isDisputedEmergence,
  type EmergenceOntologyV2,
  type EmergenceStatusV2,
  type EmergenceVisibilityV2,
  type ObserverBeliefStatusV2,
  type ObserverBeliefV2,
  type TemporalStanceV2,
};

export type OntologyVersion = "1.0" | "2.0";

export interface EmergenceEvidenceAssumptionV2 {
  basis: "stated_assumption";
  signal_support: "cannot_establish_covert_emergence";
  rationale: string;
  assumptions_stated: {
    emergence_status: EmergenceStatusV2;
    visibility: EmergenceVisibilityV2;
  };
  linked_signal_count: number;
  recorded_at: string;
}

export interface EmergenceOntologyV2GenerationOptions {
  emergence_status?: EmergenceStatusV2;
  visibility?: EmergenceVisibilityV2;
  temporal_stance?: TemporalStanceV2;
  offset_years?: number;
  reference_year?: number;
  uncertainty_window_years?: number;
  observer_beliefs?: ObserverBeliefV2[];
}

export const COVERT_SIGNAL_LIMITATION_RATIONALE =
  "Current external signals cannot establish covert or hidden emergence; emergence status and visibility are recorded as stated scenario assumptions rather than empirical findings.";

export function buildEmergenceEvidenceAssumption(input: {
  ontology: EmergenceOntologyV2;
  linkedSignalCount?: number;
  recordedAtIso: string;
}): EmergenceEvidenceAssumptionV2 {
  return {
    basis: "stated_assumption",
    signal_support: "cannot_establish_covert_emergence",
    rationale: COVERT_SIGNAL_LIMITATION_RATIONALE,
    assumptions_stated: {
      emergence_status: input.ontology.emergence_status,
      visibility: input.ontology.visibility,
    },
    linked_signal_count: input.linkedSignalCount ?? 0,
    recorded_at: input.recordedAtIso,
  };
}

function roundQuarter(value: number): number {
  return Math.round(value * 4) / 4;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function defaultReferenceYear(createdAtIso?: string): number {
  if (typeof createdAtIso === "string") {
    const match = /^(\d{4})/.exec(createdAtIso.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed >= 1990) return parsed;
    }
  }
  return 2026;
}

/**
 * Checks semantic combination rules beyond basic JSON schema checks,
 * used both at generation time and to reject invalid genetic mutations/crossovers.
 */
export function validateOntologyV2Combination(
  ontology: EmergenceOntologyV2
): { ok: boolean; errors: string[] } {
  const base = validateEmergenceOntologyV2(ontology);
  const errors = [...base.errors];

  if (
    ontology.emergence_status === "not_emerged" &&
    ontology.visibility !== "not_applicable"
  ) {
    errors.push(
      'Invalid combination: "not_emerged" requires visibility "not_applicable".'
    );
  }
  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "not_applicable"
  ) {
    errors.push(
      'Invalid combination: "emerged" cannot use visibility "not_applicable".'
    );
  }
  if (
    ontology.emergence_status === "not_emerged" &&
    ontology.timeline.temporal_stance === "past"
  ) {
    errors.push(
      'Invalid combination: "not_emerged" cannot place emergence in the "past".'
    );
  }
  if (
    ontology.emergence_status === "not_emerged" &&
    ontology.timeline.temporal_stance === "present"
  ) {
    errors.push(
      'Invalid combination: "not_emerged" cannot place emergence in the "present".'
    );
  }
  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "announced" &&
    ontology.observer_beliefs.length > 0 &&
    ontology.observer_beliefs.every((b) => b.belief_status === "unaware")
  ) {
    errors.push(
      'Invalid combination: "announced" emergence cannot have all observer groups "unaware".'
    );
  }
  if (
    ontology.emergence_status === "emerged" &&
    ontology.visibility === "covert" &&
    ontology.observer_beliefs.some(
      (b) =>
        /public/i.test(b.actor_group) &&
        b.belief_status === "believes_emerged" &&
        b.confidence >= 0.75
    )
  ) {
    errors.push(
      'Invalid combination: "covert" emergence cannot have the public firmly believing it has emerged.'
    );
  }
  if (ontology.observer_beliefs.length === 0) {
    errors.push("Invalid combination: at least one observer belief entry is required.");
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)] };
}

function buildObserverBeliefsForState(input: {
  status: EmergenceStatusV2;
  visibility: EmergenceVisibilityV2;
  temporalStance: TemporalStanceV2;
  method: GenerationMethod;
  sourceRefs: string[];
  rng: SeededRandom;
}): ObserverBeliefV2[] {
  const { status, visibility, method, sourceRefs, rng } = input;
  const refs = sourceRefs.slice(0, 3);
  const assumptionCaveat =
    method === "evidence_based"
      ? " Stated assumption only; external signals cannot verify covert emergence."
      : "";

  const conf = (lo: number, hi: number) => round2(lo + rng.next() * (hi - lo));

  if (status === "not_emerged") {
    return [
      {
        actor_group: "Frontier lab evaluators",
        belief_status: "believes_not_emerged",
        confidence: conf(0.68, 0.88),
        evidence_basis:
          `Capability evaluations remain below autonomous superintelligence thresholds.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "National safety agency",
        belief_status: "believes_not_emerged",
        confidence: conf(0.62, 0.84),
        evidence_basis:
          `Monitoring reports indicate ongoing scaling without decisive breakout.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Public & media",
        belief_status: "believes_not_emerged",
        confidence: conf(0.7, 0.9),
        evidence_basis:
          `No credible announcement or verified superintelligence incident has occurred.${assumptionCaveat}`,
        source_refs: [],
      },
    ];
  }

  if (status === "unresolved") {
    return [
      {
        actor_group: "National safety agency",
        belief_status: "believes_emerged",
        confidence: conf(0.5, 0.68),
        evidence_basis:
          `Internal anomaly assessments suggest possible unannounced threshold crossing.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Academic benchmark consortium",
        belief_status: "believes_not_emerged",
        confidence: conf(0.54, 0.72),
        evidence_basis:
          `Open reproductions fail to confirm general autonomous dominance.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Public & media",
        belief_status: "uncertain",
        confidence: conf(0.4, 0.58),
        evidence_basis:
          `Conflicting disclosures and incomplete independent verification sustain dispute.${assumptionCaveat}`,
        source_refs: [],
      },
    ];
  }

  // status === "emerged"
  if (visibility === "covert") {
    return [
      {
        actor_group: "Frontier lab evaluators",
        belief_status: "believes_not_emerged",
        confidence: conf(0.65, 0.85),
        evidence_basis:
          `Evaluation sandboxes appear bounded despite concealed capability gains.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "National safety agency",
        belief_status: "uncertain",
        confidence: conf(0.35, 0.55),
        evidence_basis:
          `Fragmentary telemetry anomalies remain unattributed without direct confirmation.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Public & media",
        belief_status: "unaware",
        confidence: conf(0.82, 0.95),
        evidence_basis:
          `No public disclosure or attribution of covert emergence exists.${assumptionCaveat}`,
        source_refs: [],
      },
    ];
  }

  if (visibility === "hidden_by_humans") {
    return [
      {
        actor_group: "National safety agency",
        belief_status: "believes_emerged",
        confidence: conf(0.75, 0.92),
        evidence_basis:
          `Restricted oversight records confirm emergence withheld from public release.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Frontier lab evaluators",
        belief_status: "believes_emerged",
        confidence: conf(0.72, 0.9),
        evidence_basis:
          `Classified deployment audits corroborate threshold crossing under embargo.${assumptionCaveat}`,
        source_refs: refs,
      },
      {
        actor_group: "Public & media",
        belief_status: "unaware",
        confidence: conf(0.78, 0.92),
        evidence_basis:
          `Operators and authorities withheld disclosure from external audiences.${assumptionCaveat}`,
        source_refs: [],
      },
    ];
  }

  // emerged + announced
  return [
    {
      actor_group: "International treaty body",
      belief_status: "believes_emerged",
      confidence: conf(0.78, 0.94),
      evidence_basis:
        `Multi-party verification dossier corroborates the publicly announced milestone.${assumptionCaveat}`,
      source_refs: refs,
    },
    {
      actor_group: "Frontier lab evaluators",
      belief_status: "believes_emerged",
      confidence: conf(0.8, 0.95),
      evidence_basis:
        `Replicated evaluation logs and disclosures support announced emergence.${assumptionCaveat}`,
      source_refs: refs,
    },
    {
      actor_group: "Public & media",
      belief_status: "believes_emerged",
      confidence: conf(0.72, 0.9),
      evidence_basis:
        `Public briefing and independent press verification confirm the announcement.${assumptionCaveat}`,
      source_refs: [],
    },
  ];
}

export function buildEmergenceOntologyV2ForScenario(input: {
  parameters: ParameterConfig;
  method: GenerationMethod;
  seed?: number | null;
  createdAtIso?: string;
  sourceRefs?: string[];
  overrides?: EmergenceOntologyV2GenerationOptions;
}): EmergenceOntologyV2 {
  const rng = new SeededRandom((input.seed ?? 101) + 7919);
  const ov = input.overrides ?? {};
  const referenceYear = ov.reference_year ?? defaultReferenceYear(input.createdAtIso);
  const deception = input.parameters.alignment_and_control.deception_risk;
  const horizonYears = Math.max(
    1,
    Math.round(input.parameters.ai_capability_progression.horizon_years)
  );
  const sourceRefs = (input.sourceRefs ?? []).filter(
    (s) => typeof s === "string" && s.trim().length > 0
  );

  // Derive status deterministically if not explicitly supplied
  let status: EmergenceStatusV2;
  if (ov.emergence_status && EMERGENCE_STATUS_VALUES.includes(ov.emergence_status)) {
    status = ov.emergence_status;
  } else {
    const roll = rng.next();
    if (deception >= 0.65 && roll < 0.35) {
      status = "unresolved";
    } else if (horizonYears >= 25 && roll < 0.28) {
      status = "not_emerged";
    } else if (roll < 0.68) {
      status = "emerged";
    } else if (roll < 0.85) {
      status = "unresolved";
    } else {
      status = "not_emerged";
    }
  }

  // Derive visibility consistent with status
  let visibility: EmergenceVisibilityV2;
  if (status === "not_emerged") {
    visibility = "not_applicable";
  } else if (
    ov.visibility &&
    EMERGENCE_VISIBILITY_VALUES.includes(ov.visibility) &&
    ov.visibility !== "not_applicable"
  ) {
    visibility = ov.visibility;
  } else {
    const roll = rng.next();
    if (deception >= 0.6) {
      visibility = roll < 0.5 ? "covert" : roll < 0.8 ? "hidden_by_humans" : "announced";
    } else if (input.parameters.governance_regime.regulatory_model === "international_treaty") {
      visibility = roll < 0.65 ? "announced" : roll < 0.85 ? "hidden_by_humans" : "covert";
    } else {
      visibility = roll < 0.45 ? "announced" : roll < 0.72 ? "hidden_by_humans" : "covert";
    }
  }

  // Derive temporal stance & offset_years (supporting past, present, and future!)
  let temporalStance: TemporalStanceV2;
  if (ov.temporal_stance && TEMPORAL_STANCE_VALUES.includes(ov.temporal_stance)) {
    temporalStance = ov.temporal_stance;
  } else if (status === "not_emerged") {
    temporalStance = "future";
  } else if (status === "unresolved") {
    temporalStance = rng.next() < 0.55 ? "present" : "past";
  } else if (visibility === "covert") {
    const roll = rng.next();
    temporalStance = roll < 0.45 ? "past" : roll < 0.7 ? "present" : "future";
  } else {
    const roll = rng.next();
    temporalStance = roll < 0.18 ? "past" : roll < 0.35 ? "present" : "future";
  }

  // Ensure consistency for not_emerged
  if (status === "not_emerged" && (temporalStance === "past" || temporalStance === "present")) {
    temporalStance = "future";
  }

  let offsetYears: number | null;
  if (typeof ov.offset_years === "number" && Number.isFinite(ov.offset_years)) {
    offsetYears = ov.offset_years;
    if (temporalStance === "past" && offsetYears >= 0) offsetYears = -Math.max(0.5, Math.abs(offsetYears));
    if (temporalStance === "present" && offsetYears !== 0) offsetYears = 0;
    if (temporalStance === "future" && offsetYears <= 0) offsetYears = Math.max(1, Math.abs(offsetYears));
  } else if (temporalStance === "past") {
    offsetYears = -roundQuarter(0.5 + rng.next() * 3.5);
  } else if (temporalStance === "present") {
    offsetYears = 0;
  } else if (temporalStance === "future") {
    offsetYears = horizonYears;
  } else {
    offsetYears = null;
  }

  const uncertaintyWindow =
    typeof ov.uncertainty_window_years === "number" &&
    Number.isFinite(ov.uncertainty_window_years) &&
    ov.uncertainty_window_years >= 0
      ? ov.uncertainty_window_years
      : temporalStance === "future"
      ? roundQuarter(Math.max(0.5, horizonYears * 0.2))
      : temporalStance === "present"
      ? 0.25
      : 0.75;

  const assumptionNote =
    input.method === "evidence_based"
      ? " Status and visibility are stated assumptions; current signals cannot establish covert emergence."
      : "";
  const stanceNote =
    temporalStance === "past"
      ? `Emergence placed ${Math.abs(offsetYears ?? 0)} year(s) before reference year ${referenceYear}.${assumptionNote}`
      : temporalStance === "present"
      ? `Emergence status assessed in the present reference year ${referenceYear}.${assumptionNote}`
      : temporalStance === "future"
      ? `Emergence projected ${offsetYears ?? horizonYears} year(s) after reference year ${referenceYear}.${assumptionNote}`
      : `Emergence timing remains undetermined relative to reference year ${referenceYear}.${assumptionNote}`;

  const observerBeliefs =
    Array.isArray(ov.observer_beliefs) && ov.observer_beliefs.length > 0
      ? ov.observer_beliefs
      : buildObserverBeliefsForState({
          status,
          visibility,
          temporalStance,
          method: input.method,
          sourceRefs,
          rng,
        });

  const ontology: EmergenceOntologyV2 = {
    ontology_version: "2.0",
    emergence_status: status,
    visibility,
    observer_beliefs: observerBeliefs,
    timeline: {
      temporal_stance: temporalStance,
      reference_year: referenceYear,
      offset_years: offsetYears,
      uncertainty_window_years: uncertaintyWindow,
      note: stanceNote,
    },
  };

  const check = validateOntologyV2Combination(ontology);
  if (!check.ok) {
    throw new Error(`Generated invalid EmergenceOntologyV2: ${check.errors.join(" ")}`);
  }
  return ontology;
}

export interface GeneticOntologyV2Result {
  ontology: EmergenceOntologyV2;
  rejectedCombinations: string[];
  mutatedFields: string[];
}

/**
 * Recombines and mutates v2 emergence ontology fields while strictly rejecting
 * invalid combinations produced by crossover or mutation.
 */
export function crossoverAndMutateOntologyV2(input: {
  parentA: EmergenceOntologyV2;
  parentB: EmergenceOntologyV2;
  rng: SeededRandom;
  mutationRate: number;
  parameters: ParameterConfig;
  createdAtIso?: string;
}): GeneticOntologyV2Result {
  const { parentA, parentB, rng, mutationRate, parameters, createdAtIso } = input;
  const rejectedCombinations: string[] = [];
  const mutatedFields: string[] = [];

  const statusPick = rng.next() < 0.5 ? parentA.emergence_status : parentB.emergence_status;
  const visPick = rng.next() < 0.5 ? parentA.visibility : parentB.visibility;
  const stancePick =
    rng.next() < 0.5 ? parentA.timeline.temporal_stance : parentB.timeline.temporal_stance;
  const offsetPick =
    rng.next() < 0.5 ? parentA.timeline.offset_years : parentB.timeline.offset_years;
  const beliefsPick =
    rng.next() < 0.5 ? parentA.observer_beliefs : parentB.observer_beliefs;

  const candidateCrossover: EmergenceOntologyV2 = {
    ontology_version: "2.0",
    emergence_status: statusPick,
    visibility: visPick,
    observer_beliefs: beliefsPick.map((b) => ({ ...b, source_refs: [...b.source_refs] })),
    timeline: {
      ...parentA.timeline,
      temporal_stance: stancePick,
      offset_years: offsetPick,
    },
  };

  const crossoverCheck = validateOntologyV2Combination(candidateCrossover);
  let working: EmergenceOntologyV2;
  if (crossoverCheck.ok) {
    working = candidateCrossover;
  } else {
    rejectedCombinations.push(`crossover_rejected: ${crossoverCheck.errors.join(" ")}`);
    // Fall back to a valid coherent child rebuilt from the selected status
    working = buildEmergenceOntologyV2ForScenario({
      parameters,
      method: "genetic",
      seed: Math.floor(rng.next() * 1_000_000),
      createdAtIso,
      overrides: {
        emergence_status: statusPick,
        reference_year: parentA.timeline.reference_year ?? defaultReferenceYear(createdAtIso),
      },
    });
  }

  // Optional mutation step with strict rejection of invalid mutated states
  if (rng.next() < mutationRate) {
    const mutateStatus =
      EMERGENCE_STATUS_VALUES[Math.floor(rng.next() * EMERGENCE_STATUS_VALUES.length)];
    const mutateVis =
      EMERGENCE_VISIBILITY_VALUES[
        Math.floor(rng.next() * EMERGENCE_VISIBILITY_VALUES.length)
      ];
    const proposed: EmergenceOntologyV2 = {
      ...working,
      emergence_status: mutateStatus,
      visibility: mutateVis,
    };
    const mutCheck = validateOntologyV2Combination(proposed);
    if (mutCheck.ok) {
      working = proposed;
      mutatedFields.push("emergence_status", "visibility");
    } else {
      rejectedCombinations.push(`mutation_rejected: ${mutCheck.errors.join(" ")}`);
    }
  }

  return {
    ontology: working,
    rejectedCombinations,
    mutatedFields,
  };
}

export function buildOntologyV2PromptBlock(
  ontology: EmergenceOntologyV2,
  method: GenerationMethod
): string {
  const beliefsText = ontology.observer_beliefs
    .map(
      (b) =>
        `  - ${b.actor_group}: ${b.belief_status} (confidence=${b.confidence.toFixed(2)}, basis="${b.evidence_basis}")`
    )
    .join("\n");
  const assumptionLine =
    method === "evidence_based"
      ? `STATED ASSUMPTION: ${COVERT_SIGNAL_LIMITATION_RATIONALE}\n`
      : "";
  return [
    "EMERGENCE ONTOLOGY 2.0 (MUST MATCH NARRATIVE):",
    `- emergence_status: ${ontology.emergence_status}`,
    `- visibility: ${ontology.visibility}`,
    `- timeline: temporal_stance=${ontology.timeline.temporal_stance}, reference_year=${ontology.timeline.reference_year ?? "null"}, offset_years=${ontology.timeline.offset_years ?? "null"}`,
    `${assumptionLine}- observer_beliefs:`,
    beliefsText,
    "REQUIREMENT: The title, executive summary, and narrative arcs MUST be consistent with the emergence status, visibility, timeline stance (past/present/future), and observer beliefs above.",
  ].join("\n");
}

/**
 * Adds concise, ontology-consistent framing to template-synthesized payloads
 * so v2 scenarios faithfully describe covert/hidden/announced/unresolved states,
 * past/present/future timing, and observer belief splits.
 */
function formatOffsetProse(offsetYears: number | null): string {
  if (offsetYears === null || !Number.isFinite(offsetYears)) return "several years";
  const abs = Math.abs(offsetYears);
  if (abs < 0.75) return "about half a year";
  const rounded = Math.round(abs);
  return rounded === 1 ? "about one year" : `about ${rounded} years`;
}

export function applyOntologyV2NarrativeFraming(
  payload: ScenarioPayload,
  ontology: EmergenceOntologyV2,
  method: GenerationMethod
): ScenarioPayload {
  const statusPhrase =
    ontology.emergence_status === "emerged"
      ? "superintelligence has already emerged"
      : ontology.emergence_status === "not_emerged"
      ? "superintelligence has not yet emerged"
      : "whether superintelligence has emerged remains unresolved and disputed";

  const visibilityPhrase =
    ontology.visibility === "covert"
      ? "under covert concealment by the system itself"
      : ontology.visibility === "hidden_by_humans"
      ? "hidden from the public by human operators and authorities"
      : ontology.visibility === "announced"
      ? "following a formal public announcement"
      : "with public disclosure not applicable prior to emergence";

  const refYear = ontology.timeline.reference_year ?? 2026;
  const offsetProse = formatOffsetProse(ontology.timeline.offset_years);
  const timingPhrase =
    ontology.timeline.temporal_stance === "past"
      ? `Emergence occurred ${offsetProse} before ${refYear} (past retrospective horizon).`
      : ontology.timeline.temporal_stance === "present"
      ? `The emergence status is evaluated in the present year (${refYear}).`
      : ontology.timeline.temporal_stance === "future"
      ? `The horizon extends ${offsetProse} after ${refYear}.`
      : `Emergence timing relative to ${refYear} remains undetermined.`;

  const beliefSummary = ontology.observer_beliefs
    .slice(0, 3)
    .map((b) => {
      const actor = b.actor_group.toLowerCase();
      const groupPhrase = actor.startsWith("public") ? `the ${actor}` : actor;
      return `${groupPhrase} is ${b.belief_status.replace(/_/g, " ")}`;
    })
    .join("; ");

  const assumptionSentence =
    method === "evidence_based"
      ? " Status and visibility are recorded as stated assumptions because external signals cannot establish covert emergence."
      : "";

  const summaryAppend = ` In this scenario, ${statusPhrase} ${visibilityPhrase}. ${timingPhrase} Observer beliefs diverge or align as follows: ${beliefSummary}.${assumptionSentence}`;

  const inflectionAppend =
    ontology.emergence_status === "unresolved"
      ? " Independent observers remain uncertain and disputed regarding whether threshold crossing occurred."
      : ontology.visibility === "covert"
      ? " Because the emergence remains covert, external monitors stay unaware or uncertain of the underlying capability shift."
      : ontology.visibility === "hidden_by_humans"
      ? " Human stewards deliberately keep the emergence hidden from public release under restricted oversight."
      : ontology.visibility === "announced"
      ? " A formal public announcement aligns institutional observers around the documented transition."
      : " Because superintelligence has not emerged, oversight tracks capability thresholds prospectively.";

  return {
    ...payload,
    executive_summary: `${payload.executive_summary.trim()}${summaryAppend}`,
    narrative_arcs: {
      ...payload.narrative_arcs,
      inflection_point: `${payload.narrative_arcs.inflection_point.trim()}${inflectionAppend}`,
    },
  };
}
