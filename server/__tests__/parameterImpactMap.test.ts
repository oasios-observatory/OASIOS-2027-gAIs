import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createBaseParameters, deriveRegimeTags } from "../parameterEngine.ts";
import {
  buildScenarioTrajectory,
  buildUncertaintyQuantification,
} from "../trajectoryEngine.ts";
import { PARAMETER_IMPACT_LIST } from "../parameterImpactMap.ts";
import type { ParameterConfig } from "../types.ts";

interface SchemaProperty {
  enum?: unknown[];
  type?: string;
  minimum?: number;
  maximum?: number;
}

interface ParameterSchemaJson {
  properties: Record<
    string,
    {
      properties: Record<string, SchemaProperty>;
    }
  >;
}

function extractNumericOutputs(
  traj: ReturnType<typeof buildScenarioTrajectory>,
  horizonYears: number,
) {
  return {
    transition_regime: traj.transition_regime,
    target_horizon_years: horizonYears,
    max_alignment_lag: traj.max_alignment_lag,
    peak_flashpoint_risk: traj.peak_flashpoint_risk,
    phases: traj.phases.map((ph) => ({
      year: ph.year,
      ai_capability_index: ph.ai_capability_index?.value,
      governance_enforcement: ph.governance_enforcement?.value,
      alignment_maturity: ph.alignment_maturity?.value,
      human_agency: ph.human_agency?.value,
      flashpoint_risk: ph.flashpoint_risk,
    })),
  };
}

function extractTextAndTagOutputs(
  traj: ReturnType<typeof buildScenarioTrajectory>,
  tags: string[],
) {
  return {
    tags,
    drivers: traj.phases.map((ph) => ph.dominant_driver),
    events: traj.inflection_events,
    links: traj.causal_links,
  };
}

describe("parameterImpactMap direct-dependency guard", () => {
  it("matches every one of the 30 parameters against unrepaired direct trajectory and tag dependencies", () => {
    const schemaPath = path.resolve(
      process.cwd(),
      "config",
      "schemas",
      "parameter_schema.json",
    );
    const schema = JSON.parse(
      fs.readFileSync(schemaPath, "utf8"),
    ) as ParameterSchemaJson;

    assert.equal(PARAMETER_IMPACT_LIST.length, 30);

    const base = createBaseParameters();
    const baseUncertainty = buildUncertaintyQuantification({
      parameters: base,
      method: "controlled",
    });
    const baseTrajectory = buildScenarioTrajectory({
      parameters: base,
      uncertainty: baseUncertainty,
    });
    const baseTags = deriveRegimeTags(base);
    const baseNumeric = JSON.stringify(
      extractNumericOutputs(
        baseTrajectory,
        base.ai_capability_progression.horizon_years,
      ),
    );
    const baseTextAndTags = JSON.stringify(
      extractTextAndTagOutputs(baseTrajectory, baseTags),
    );

    const mismatches: string[] = [];

    for (const entry of PARAMETER_IMPACT_LIST) {
      const prop = schema.properties[entry.section]?.properties?.[entry.field];
      assert.ok(prop, `Missing schema property for ${entry.path}`);

      const domain: unknown[] = prop.enum
        ? prop.enum
        : prop.type === "integer"
          ? [
              prop.minimum!,
              Math.round((prop.minimum! + prop.maximum!) / 2),
              prop.maximum!,
            ]
          : [prop.minimum!, (prop.minimum! + prop.maximum!) / 2, prop.maximum!];

      let numericChanged = false;
      let textOrTagChanged = false;

      for (const value of domain) {
        // Test unrepaired parameter vectors so cross-field repair side effects
        // do not masquerade as direct model dependencies.
        const candidate = structuredClone(base) as unknown as Record<
          string,
          Record<string, unknown>
        >;
        candidate[entry.section][entry.field] = value;

        const p = candidate as unknown as ParameterConfig;
        const uncertainty = buildUncertaintyQuantification({
          parameters: p,
          method: "controlled",
        });
        const trajectory = buildScenarioTrajectory({
          parameters: p,
          uncertainty,
        });
        const tags = deriveRegimeTags(p);

        if (
          JSON.stringify(
            extractNumericOutputs(
              trajectory,
              p.ai_capability_progression.horizon_years,
            ),
          ) !== baseNumeric
        ) {
          numericChanged = true;
        }
        if (
          JSON.stringify(extractTextAndTagOutputs(trajectory, tags)) !==
          baseTextAndTags
        ) {
          textOrTagChanged = true;
        }
      }

      const observed = numericChanged
        ? "trajectory"
        : textOrTagChanged
          ? "regime_narrative"
          : "inert";

      if (observed !== entry.impact) {
        mismatches.push(
          `${entry.path}: classified=${entry.impact}, observed=${observed} (numeric=${numericChanged}, textOrTag=${textOrTagChanged})`,
        );
      }
    }

    assert.equal(
      mismatches.length,
      0,
      `Parameter impact classification mismatches:\n${mismatches.join("\n")}`,
    );
  });
});
