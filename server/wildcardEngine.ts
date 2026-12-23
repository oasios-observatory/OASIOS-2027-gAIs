import crypto from "node:crypto";
import { buildScenarioRecordWithValidation } from "./pipelineShared.ts";
import { generateNarrativeWithOptionalOllama } from "./scenarioEngine.ts";
import type {
  GeneMutation,
  ParameterSetRecord,
  ScenarioPayload,
  ScenarioRecord,
  StructuredWildcardShock,
  ValidationRecord,
  WildcardBranchProvenance,
} from "./types.ts";
import {
  applyWildcardDeltasToParameters,
  buildCounterfactualWildcardBaseline,
  buildStructuredWildcards,
} from "./wildcardShockBuilder.ts";

export {
  applyWildcardDeltasToParameters,
  buildCounterfactualWildcardBaseline,
  buildStructuredWildcards,
};

export async function branchScenarioFromWildcard(input: {
  parentScenario: ScenarioRecord;
  wildcardId?: string;
  wildcardIndex?: number;
  experimentId: string;
  peerPayloads?: ScenarioPayload[];
  useOllama?: boolean;
  model?: string | null;
  temperature?: number | null;
}): Promise<{
  shock: StructuredWildcardShock;
  parameterSet: ParameterSetRecord;
  scenario: ScenarioRecord;
  validationRecords: ValidationRecord[];
  mutationDiffs: GeneMutation[];
  parameterRepairs: string[];
}> {
  const { parentScenario } = input;
  const availableShocks =
    parentScenario.assembled_data.structured_wildcards &&
    parentScenario.assembled_data.structured_wildcards.length > 0
      ? parentScenario.assembled_data.structured_wildcards
      : buildStructuredWildcards(
          parentScenario.structured_data,
          parentScenario.assembled_data.scenario.wildcards,
          parentScenario.random_seed
        );

  if (availableShocks.length === 0) {
    throw new Error("Parent scenario has no structured wildcards available to branch.");
  }

  let shock: StructuredWildcardShock | undefined;
  if (input.wildcardId) {
    shock = availableShocks.find((s) => s.id === input.wildcardId);
  }
  if (
    !shock &&
    typeof input.wildcardIndex === "number" &&
    Number.isFinite(input.wildcardIndex)
  ) {
    shock = availableShocks[Math.trunc(input.wildcardIndex)];
  }
  if (!shock) {
    shock = availableShocks[0];
  }

  const { mutatedParameters, mutationDiffs, parameterRepairs } =
    applyWildcardDeltasToParameters(parentScenario.structured_data, shock);

  const seed =
    ((parentScenario.random_seed ?? 42) + (shock.index + 1) * 7919) %
    1_000_000_000;
  const parameterSetId = crypto.randomUUID();
  const now = new Date().toISOString();

  const branchProvenance: WildcardBranchProvenance = {
    parent_scenario_id: parentScenario.id,
    parent_title: parentScenario.title,
    wildcard_id: shock.id,
    shock_title: shock.title,
    shock_category: shock.category,
    shock_plausibility: shock.plausibility,
    trigger_condition: shock.trigger_condition,
    timeline_window: shock.timeline_window,
    mutations_applied: mutationDiffs,
    parameter_repairs: parameterRepairs,
  };

  const parameterSet: ParameterSetRecord = {
    id: parameterSetId,
    experiment_id: input.experimentId,
    generation_method: parentScenario.generation_method,
    parameters: mutatedParameters,
    generation_metadata: {
      generator_class: "WildcardCounterfactualBrancher",
      generator_version: "1.0.0",
      random_seed: seed,
      parent_scenario_id: parentScenario.id,
      wildcard_id: shock.id,
      shock_title: shock.title,
      deltas_applied: shock.deltas,
      parameter_repairs: parameterRepairs,
    },
    random_seed: seed,
    created_at: now,
  };

  const baselinePayload = buildCounterfactualWildcardBaseline({
    parentScenario,
    shock,
    mutatedParameters,
    parameterSetId,
    seed,
  });

  const narrativeOut = await generateNarrativeWithOptionalOllama(
    mutatedParameters,
    parameterSetId,
    parentScenario.generation_method,
    seed,
    Boolean(input.useOllama),
    input.model ?? undefined,
    {
      baselineOverride: baselinePayload,
      temperature: input.temperature ?? undefined,
      promptContextOverride: [
        `COUNTERFACTUAL WILDCARD BRANCH INSTRUCTION:`,
        `Parent Scenario: ${parentScenario.title}`,
        `Active Wildcard Shock: ${shock.description}`,
        `Trigger Window: ${shock.timeline_window} (plausibility=${shock.plausibility})`,
        `Parameter Shifts Applied: ${shock.deltas.map((d) => d.summary).join("; ")}`,
        `Synthesize a rigorous counterfactual trajectory reflecting how this shock alters emergence, governance, and alignment.`,
      ].join("\n"),
    }
  );

  const built = buildScenarioRecordWithValidation({
    experimentId: input.experimentId,
    parameterSetId,
    method: parentScenario.generation_method,
    parameters: mutatedParameters,
    payload: narrativeOut.payload,
    modelUsed: narrativeOut.modelUsed,
    modelVersion: narrativeOut.modelVersion,
    generatorClass: "WildcardCounterfactualBrancher",
    generatorVersion: "1.0.0",
    ollamaRequested: Boolean(input.useOllama),
    ollamaTargetModel: narrativeOut.ollamaTargetModel,
    ollamaTemperature: narrativeOut.temperatureUsed,
    ollamaFallbackTriggered: narrativeOut.ollamaFallbackTriggered,
    ollamaError: narrativeOut.ollamaError,
    seed,
    parentScenarioIds: [parentScenario.id],
    extraProvenance: {
      counterfactual_branch: branchProvenance,
    },
    peerPayloads: input.peerPayloads ?? [parentScenario.assembled_data.scenario],
    timestamp: now,
    preRepromptPayload: narrativeOut.preRepromptPayload ?? null,
    llmRepromptAttempts: narrativeOut.llmRepromptAttempts,
    llmRepromptFields: narrativeOut.llmRepromptFields,
    llmRepromptRejectedFields: narrativeOut.llmRepromptRejectedFields,
  });

  return {
    shock,
    parameterSet,
    scenario: built.scenario,
    validationRecords: built.validationRecords,
    mutationDiffs,
    parameterRepairs,
  };
}
