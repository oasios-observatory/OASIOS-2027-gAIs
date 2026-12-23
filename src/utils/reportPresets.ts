export const titles = {
  executive_brief: "Executive Brief",
  counterfactual_stress_test: "Counterfactual Stress Test",
  signal_intelligence_digest: "Signal Intelligence Digest",
  validation_sensitivity_report: "Validation & Sensitivity Report",
  deep_dive: "Deep Dive Dossier",
};
export type ReportMode = keyof typeof titles;
export const extras = {
  includeSignalPhaseSpace: "Figure 1D · Signal Phase Space",
  includeSimulationLab: "11 · Simulation Lab",
  includeTimeSeriesResearch: "12 · Time-Series Research",
  includeControlledStressTests: "13 · Controlled Lab & Canonical Snapshot",
  includeMultiAsiTopology: "14 · Multi-ASI Topology",
  includeCollisionDiagnostics: "15 · Collision Diagnostics",
};
export function resolveReportPreset(reportMode: ReportMode) {
  const all = reportMode === "deep_dive";
  const signals = all || reportMode === "signal_intelligence_digest";
  const audit = all || reportMode === "validation_sensitivity_report";
  return {
    reportMode,
    includeExecutiveSummary: all,
    includeObservatoryHealth: all,
    includeSignalAnalysis: all,
    includeComparativeAnalysis: all,
    includeRegimeAndMatrix: all,
    includeCorrelationsAndProvenance: all,
    includeValidationAndCalibration: all,
    includeTrajectoryAndUncertainty: all,
    includeRecentScenarios: all,
    includeScenarioParameters: all,
    includeLimitationsGuide: all,
    includeSignalPhaseSpace: signals,
    includeSimulationLab: audit,
    includeTimeSeriesResearch: signals,
    includeControlledStressTests: all || reportMode === "counterfactual_stress_test",
    includeMultiAsiTopology: all,
    includeCollisionDiagnostics: audit,
  };
}
export function resolveEffectiveSections(
  mode: ReportMode,
  overrides: Partial<Record<keyof typeof extras, boolean>> = {},
) {
  return { ...resolveReportPreset(mode), ...overrides, reportMode: mode };
}
