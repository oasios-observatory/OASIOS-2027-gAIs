import type { ScenarioItem } from "../types.ts";
import { getParameterLabel } from "./parameterLabels.ts";

export interface ParameterDiffEntry {
  path: string;
  label: string;
  section: string;
  aValue: string | number | null;
  bValue: string | number | null;
}

export interface ComparisonExplanation {
  seedMatch: "matched" | "different" | "unavailable";
  seedA: number | null;
  seedB: number | null;
  horizonA: number | null;
  horizonB: number | null;
  evidenceCountA: number;
  evidenceCountB: number;
  repairCountA: number;
  repairCountB: number;
  entityNameRepairedA: boolean;
  entityNameRepairedB: boolean;
  entityNameRepairedCount: number;
  reconstructedA: boolean;
  reconstructedB: boolean;
  changedInputs: ParameterDiffEntry[];
  unchangedCount: number;
  compatibilityWarnings: string[];
  mixedControlledEmpirical: boolean;
}

export function isEntityNameRepaired(sc: ScenarioItem): boolean {
  return Boolean(
    sc.assembled_data?.validation?.entity_name_repaired ||
      sc.assembled_data?.provenance?.entity_name_repair?.accepted,
  );
}

export function countEntityNameRepairedScenarios(scenarios: ScenarioItem[]): {
  total: number;
  repaired: number;
  unrepaired: number;
} {
  let repaired = 0;
  for (const sc of scenarios) {
    if (isEntityNameRepaired(sc)) repaired += 1;
  }
  return {
    total: scenarios.length,
    repaired,
    unrepaired: scenarios.length - repaired,
  };
}

function repairCountOf(sc: ScenarioItem): number {
  const paramRepairs = sc.assembled_data?.provenance?.parameter_repairs;
  if (Array.isArray(paramRepairs) && paramRepairs.length > 0) return paramRepairs.length;
  const valRepairs = sc.assembled_data?.validation?.repairs_applied;
  return typeof valRepairs === "number" && Number.isFinite(valRepairs) ? valRepairs : 0;
}

export function explainScenarioPair(a: ScenarioItem, b: ScenarioItem): ComparisonExplanation {
  const seedA = typeof a.random_seed === "number" ? a.random_seed : null;
  const seedB = typeof b.random_seed === "number" ? b.random_seed : null;
  const seedMatch: ComparisonExplanation["seedMatch"] =
    seedA === null || seedB === null
      ? "unavailable"
      : seedA === seedB
        ? "matched"
        : "different";

  const horizonA = a.assembled_data?.trajectory?.horizon_years ?? a.assembled_data?.scenario?.target_horizon_years ?? null;
  const horizonB = b.assembled_data?.trajectory?.horizon_years ?? b.assembled_data?.scenario?.target_horizon_years ?? null;

  const evidenceCountA = a.linked_signals?.length ?? 0;
  const evidenceCountB = b.linked_signals?.length ?? 0;

  const repairCountA = repairCountOf(a);
  const repairCountB = repairCountOf(b);

  const entityNameRepairedA = isEntityNameRepaired(a);
  const entityNameRepairedB = isEntityNameRepaired(b);
  const entityNameRepairedCount = (entityNameRepairedA ? 1 : 0) + (entityNameRepairedB ? 1 : 0);

  const reconstructedA = Boolean(a.assembled_data?.provenance?.trajectory_reconstructed);
  const reconstructedB = Boolean(b.assembled_data?.provenance?.trajectory_reconstructed);

  const sections = new Set([
    ...Object.keys(a.structured_data ?? {}),
    ...Object.keys(b.structured_data ?? {}),
  ]);

  const changedInputs: ParameterDiffEntry[] = [];
  let unchangedCount = 0;

  for (const section of [...sections].sort()) {
    const fields = new Set([
      ...Object.keys(a.structured_data?.[section] ?? {}),
      ...Object.keys(b.structured_data?.[section] ?? {}),
    ]);
    for (const field of [...fields].sort()) {
      const aVal = a.structured_data?.[section]?.[field] ?? null;
      const bVal = b.structured_data?.[section]?.[field] ?? null;
      if (aVal === bVal) {
        unchangedCount += 1;
      } else {
        const path = `${section}.${field}`;
        changedInputs.push({
          path,
          label: getParameterLabel(path),
          section,
          aValue: aVal,
          bValue: bVal,
        });
      }
    }
  }

  const compatibilityWarnings: string[] = [];
  const mixedControlledEmpirical =
    (a.generation_method === "controlled") !== (b.generation_method === "controlled");

  if (mixedControlledEmpirical) {
    compatibilityWarnings.push(
      "Compares a controlled counterfactual against an empirical/non-controlled run. Controlled scenarios remain excluded from pooled statistics.",
    );
  }
  if (a.generation_method !== b.generation_method && !mixedControlledEmpirical) {
    compatibilityWarnings.push(
      `Generation methods differ (${a.generation_method.replaceAll("_", " ")} vs. ${b.generation_method.replaceAll("_", " ")}).`,
    );
  }
  if (seedMatch === "different") {
    compatibilityWarnings.push(
      `Random seeds differ (${seedA} vs. ${seedB}); differences reflect both parameter changes and stochastic sampling.`,
    );
  } else if (seedMatch === "unavailable") {
    compatibilityWarnings.push("One or both scenarios lack a recorded random seed.");
  }
  if (horizonA !== null && horizonB !== null && horizonA !== horizonB) {
    compatibilityWarnings.push(
      `Horizons differ (${horizonA} yrs vs. ${horizonB} yrs). Phases align by development stage, not calendar year.`,
    );
  }
  if (repairCountA > 0 || repairCountB > 0) {
    compatibilityWarnings.push(
      `Automatic invariant repairs applied (A: ${repairCountA}, B: ${repairCountB}). Check actual post-repair inputs below before attributing deltas.`,
    );
  }
  if (entityNameRepairedCount > 0) {
    const which =
      entityNameRepairedA && entityNameRepairedB
        ? "both A and B"
        : entityNameRepairedA
          ? "A"
          : "B";
    compatibilityWarnings.push(
      `Entity-name repair version involved (${which}). Counted apart from unmodified originals.`,
    );
  }
  if (reconstructedA || reconstructedB) {
    compatibilityWarnings.push(
      "One or both trajectories were reconstructed rather than stored directly at generation time.",
    );
  }
  if (!a.assembled_data?.trajectory?.phases?.length || !b.assembled_data?.trajectory?.phases?.length) {
    compatibilityWarnings.push("Trajectory phase data is missing on one or both scenarios; gaps are not interpolated.");
  }

  return {
    seedMatch,
    seedA,
    seedB,
    horizonA,
    horizonB,
    evidenceCountA,
    evidenceCountB,
    repairCountA,
    repairCountB,
    entityNameRepairedA,
    entityNameRepairedB,
    entityNameRepairedCount,
    reconstructedA,
    reconstructedB,
    changedInputs,
    unchangedCount,
    compatibilityWarnings,
    mixedControlledEmpirical,
  };
}
