export function coverageLabel(value: unknown) {
  if (typeof value !== "number" || !(value >= 0 && value <= 1)) return "Unavailable";
  return new Intl.NumberFormat("en", {style: "percent", maximumFractionDigits: 3}).format(value);
}

export function experimentManifest<
  E extends { id: string; counts?: { scenarios_total: number } },
  S extends { id: string; experiment_id: string; parameter_set_id: string;
    assembled_data: { provenance?: object } },
  P extends { id: string; experiment_id: string },
  V extends { scenario_id: string }
>(
  experiment: E, scenarios: S[], parameters: P[], validations: V[]
) {
  const rows = scenarios.filter(s => s.experiment_id === experiment.id);
  const sets = parameters.filter(p => p.experiment_id === experiment.id);
  const ids = new Set(rows.map(s => s.id));
  const parameterIds = new Set(sets.map(p => p.id));
  return {
    schema_version: "experiment-manifest-v1",
    exported_at: new Date().toISOString(),
    experiment,
    inventory: {
      expected_scenarios: experiment.counts?.scenarios_total ?? null,
      included_scenarios: rows.length,
      missing_generation_manifest: rows.filter(s => !Object.hasOwn(s.assembled_data.provenance ?? {}, "generation_manifest")).map(s => s.id),
      missing_parameter_sets: rows.filter(s => !parameterIds.has(s.parameter_set_id)).map(s => s.parameter_set_id),
    },
    parameter_sets: sets,
    scenarios: rows,
    validation_records: validations.filter(v => ids.has(v.scenario_id)),
  };
}
