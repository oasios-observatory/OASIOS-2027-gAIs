import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  FICTIONAL_REPORT_NAMES_LABEL,
  FICTIONAL_YEAR_OFFSET,
  DEFAULT_FICTIONAL_ROLE_NAMES,
  buildFictionalRoleNameMap,
  resolveScenarioStartYear,
  applyFictionalNamesToText,
  applyFictionalNamesToScenario,
  applyFictionalNamesToScenarios,
} from "../utils/reportFictionalNames.ts";
import { resolveReportPreset } from "../utils/reportPresets.ts";
import {
  countEntityNameRepairedScenarios,
  explainScenarioPair,
} from "../utils/comparisonExplainer.ts";
import type { ScenarioItem } from "../types.ts";

function makeSampleScenario(options?: {
  trajectoryStartYear?: number;
  createdAt?: string;
}): ScenarioItem {
  const base: Record<string, unknown> = {
    id: "scen-stage4-1",
    experiment_id: "exp-1",
    parameter_set_id: "pset-1",
    title: "The grid operator and the regulatory authority coordinate",
    summary: "Summary referencing the chip manufacturer.",
    narrative: "Narrative referencing the defense agency.",
    generation_method: "evidence_based",
    status: "validated",
    model_name: "oasios-deterministic-template-v2",
    created_at: options?.createdAt ?? "2026-12-20T00:00:00Z",
    structured_data: {
      technological_development: {
        compute_scaling: "sustained",
        algorithmic_efficiency_gain: 0.5,
        hardware_bottleneck: "packaging",
      },
      ai_capability_progression: {
        pace: "steady",
        recursive_self_improvement_rate: 0.2,
      },
      ai_architecture: {
        paradigm: "hybrid",
        agentic_autonomy: 0.4,
      },
      alignment_and_control: {
        alignment_maturity: 0.6,
        deception_risk: 0.2,
        corrigibility: "high",
      },
      governance_regime: {
        regulatory_model: "multilateral",
        enforcement_capacity: 0.6,
      },
      geopolitical_competition: {
        polarity: "multipolar",
        race_intensity: 0.5,
      },
      economic_transformation: {
        productivity_multiplier: 2.2,
        distribution_model: "targeted_transfers",
      },
      technological_concentration: {
        market_structure: "oligopoly",
      },
      human_ai_relationship: {
        human_agency_preservation: 0.7,
      },
    },
    assembled_data: {
      scenario: {
        title: "The grid operator and the regulatory authority coordinate",
        target_horizon_years: 6,
        executive_summary:
          "After consultations, the grid operator partnered with the chip manufacturer and the frontier lab.",
        emergence_profile: {
          mode: "distributed_consortium",
          takeoff_speed: "moderate",
          strategic_decisiveness: 0.45,
        },
        regime_tags: ["coordinated_transition"],
        narrative_arcs: {
          catalyst:
            "The grid operator flagged regional capacity shortfalls to the regulatory authority.",
          acceleration:
            "Joint procurement between the chip manufacturer and the infrastructure operator accelerated deployment.",
          inflection_point:
            "An audit requested by the financial institution and the healthcare provider reshaped oversight.",
          stabilization:
            "Standards published by the multilateral consortium and the research institute endured.",
        },
        implications: {
          economic:
            "The logistics operator lowered routing delays while the financial institution stabilized liquidity.",
          geopolitical:
            "The defense agency remained constrained by treaty verification from the regulatory authority.",
          societal:
            "Public trust rose after the unnamed organization published open incident logs.",
          alignment:
            "Independent review by the frontier lab and the research institute reduced surprise risks.",
        },
        wildcards: [
          "The grid operator experiences a prolonged substation outage.",
          "The chip manufacturer loses access to lithography consumables.",
        ],
      },
      ...(typeof options?.trajectoryStartYear === "number"
        ? { trajectory: { start_year: options.trajectoryStartYear } }
        : {}),
      provenance: {
        entity_name_repair: {
          repaired_at: "2026-12-21T00:00:00Z",
          source_scenario_id: "scen-stage4-0",
          version_number: 2,
          method: "deterministic_role_map",
          replacements: [
            {
              old_name: "Verity",
              new_role: "the grid operator",
              fields_changed: ["title", "executive_summary"],
            },
          ],
          changed_fields: ["title", "executive_summary"],
          rejected_reasons: [],
          accepted: true,
        },
      },
    },
    validation: {
      valid: true,
      entity_name_repaired: true,
    },
  };
  return base as unknown as ScenarioItem;
}

describe("Stage 4: report-only fictional organization names", () => {
  it("keeps the fictional report names setting off by default", () => {
    const deepDive = resolveReportPreset("deep_dive");
    const brief = resolveReportPreset("executive_brief");

    assert.equal(deepDive.useFictionalReportNames, false);
    assert.equal(brief.useFictionalReportNames, false);

    const original = makeSampleScenario();
    const unchanged = applyFictionalNamesToScenarios([original]);
    assert.equal(
      unchanged[0].assembled_data.scenario.title,
      original.assembled_data.scenario.title
    );
    assert.equal(
      unchanged[0].assembled_data.scenario.executive_summary,
      original.assembled_data.scenario.executive_summary
    );
  });

  it("uses the exact required fictional organizations disclosure label", () => {
    assert.equal(
      FICTIONAL_REPORT_NAMES_LABEL,
      "Organizations named in this scenario are fictional."
    );
  });

  it("constructs names with the formula <ABBR> <scenarioStartYear - 12> <ORG_TYPE>", () => {
    assert.equal(FICTIONAL_YEAR_OFFSET, 12);

    assert.equal(
      buildFictionalRoleNameMap(2023)["the grid operator"],
      "GO 2011 Grid Cooperative"
    );
    assert.equal(
      buildFictionalRoleNameMap(2030)["the chip manufacturer"],
      "CM 2018 Chip Works"
    );
    assert.equal(
      buildFictionalRoleNameMap(2030)["the financial institution"],
      "FI 2018 Clearing House"
    );
    assert.equal(
      buildFictionalRoleNameMap(2025)["the healthcare provider"],
      "HCP 2013 Health Trust"
    );
    assert.equal(
      buildFictionalRoleNameMap(2026)["the regulatory authority"],
      "RA 2014 Oversight Commission"
    );
    assert.equal(
      buildFictionalRoleNameMap(2023)["the defense agency"],
      "DA 2011 Strategic Directorate"
    );

    const expectedRoles = [
      "the grid operator",
      "the chip manufacturer",
      "the financial institution",
      "the healthcare provider",
      "the regulatory authority",
      "the defense agency",
      "the logistics operator",
      "the infrastructure operator",
      "the frontier lab",
      "the multilateral consortium",
      "the research institute",
      "the unnamed organization",
    ];
    for (const role of expectedRoles) {
      assert.ok(
        DEFAULT_FICTIONAL_ROLE_NAMES[role],
        `Missing fictional mapping for role: ${role}`
      );
      assert.equal(
        applyFictionalNamesToText(`Briefing with ${role}.`),
        `Briefing with ${DEFAULT_FICTIONAL_ROLE_NAMES[role]}.`
      );
    }
  });

  it("resolves scenario start year from trajectory.start_year, falling back to created_at year", () => {
    const withTrajectory = makeSampleScenario({
      trajectoryStartYear: 2023,
      createdAt: "2026-12-20T00:00:00Z",
    });
    assert.equal(resolveScenarioStartYear(withTrajectory), 2023);

    const mappedTraj = applyFictionalNamesToScenario(withTrajectory);
    assert.equal(
      mappedTraj.title,
      "GO 2011 Grid Cooperative and RA 2011 Oversight Commission coordinate"
    );
    assert.equal(
      mappedTraj.summary,
      "Summary referencing CM 2011 Chip Works."
    );
    assert.equal(
      mappedTraj.narrative,
      "Narrative referencing DA 2011 Strategic Directorate."
    );
    assert.ok(mappedTraj.assembled_data.scenario.wildcards[0].includes("GO 2011 Grid Cooperative"));

    const withoutTrajectory = makeSampleScenario({
      createdAt: "2030-05-01T00:00:00Z",
    });
    assert.equal(resolveScenarioStartYear(withoutTrajectory), 2030);
    const mappedCreated = applyFictionalNamesToScenario(withoutTrajectory);
    assert.ok(
      mappedCreated.assembled_data.scenario.executive_summary.includes(
        "CM 2018 Chip Works"
      )
    );
    assert.ok(
      mappedCreated.assembled_data.scenario.narrative_arcs.inflection_point.includes(
        "FI 2018 Clearing House"
      )
    );
  });

  it("maps every descriptive role consistently across title, prose, implications, and wildcards", () => {
    const original = makeSampleScenario({ trajectoryStartYear: 2026 });
    const roleMap = buildFictionalRoleNameMap(2026);
    const mapped = applyFictionalNamesToScenario(original);
    const s = mapped.assembled_data.scenario;

    assert.equal(
      mapped.title,
      `${roleMap["the grid operator"]} and ${roleMap["the regulatory authority"]} coordinate`
    );
    assert.equal(s.title, mapped.title);
    assert.ok(s.executive_summary.includes(roleMap["the grid operator"]));
    assert.ok(s.executive_summary.includes(roleMap["the chip manufacturer"]));
    assert.ok(s.executive_summary.includes(roleMap["the frontier lab"]));
    assert.ok(s.narrative_arcs.catalyst.includes(roleMap["the grid operator"]));
    assert.ok(s.narrative_arcs.acceleration.includes(roleMap["the infrastructure operator"]));
    assert.ok(s.narrative_arcs.inflection_point.includes(roleMap["the financial institution"]));
    assert.ok(s.narrative_arcs.inflection_point.includes(roleMap["the healthcare provider"]));
    assert.ok(s.narrative_arcs.stabilization.includes(roleMap["the multilateral consortium"]));
    assert.ok(s.implications.economic.includes(roleMap["the logistics operator"]));
    assert.ok(s.implications.geopolitical.includes(roleMap["the defense agency"]));
    assert.ok(s.implications.societal.includes(roleMap["the unnamed organization"]));
    assert.ok(s.implications.alignment.includes(roleMap["the research institute"]));
    assert.ok(s.wildcards[0].includes(roleMap["the grid operator"]));
    assert.ok(s.wildcards[1].includes(roleMap["the chip manufacturer"]));
  });

  it("never mutates stored scenario objects, validation metadata, or comparison helpers", () => {
    const original = makeSampleScenario({ trajectoryStartYear: 2026 });
    const snapshotBefore = JSON.stringify(original);

    const mappedList = applyFictionalNamesToScenarios([original], true);
    assert.notEqual(mappedList[0], original);
    assert.notEqual(mappedList[0].assembled_data, original.assembled_data);
    assert.notEqual(
      mappedList[0].assembled_data.scenario,
      original.assembled_data.scenario
    );
    assert.notEqual(
      mappedList[0].assembled_data.scenario.wildcards,
      original.assembled_data.scenario.wildcards
    );

    // Original stored object is untouched
    assert.equal(JSON.stringify(original), snapshotBefore);
    assert.ok(original.title.includes("The grid operator"));
    assert.ok(original.assembled_data.scenario.wildcards[0].includes("The grid operator"));

    // Validation & comparison helpers remain unchanged
    assert.deepEqual(countEntityNameRepairedScenarios([original]), {
      total: 1,
      repaired: 1,
      unrepaired: 0,
    });
    const other = makeSampleScenario({ trajectoryStartYear: 2026 });
    other.id = "scen-stage4-2";
    (other as unknown as { validation?: Record<string, unknown> }).validation = {
      valid: true,
    };
    delete (other.assembled_data.provenance as Record<string, unknown>).entity_name_repair;

    const comparisonBefore = explainScenarioPair(original, other);
    assert.equal(comparisonBefore.entityNameRepairedCount, 1);
    assert.equal(comparisonBefore.entityNameRepairedA, true);
    assert.equal(comparisonBefore.entityNameRepairedB, false);
    assert.equal(JSON.stringify(original), snapshotBefore);
  });
});
