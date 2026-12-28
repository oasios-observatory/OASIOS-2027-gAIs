export const titles = {
  executive_brief: "Executive Brief",
  weekly_brief: "Weekly Brief",
  monthly_brief: "Monthly Brief",
  counterfactual_stress_test: "Counterfactual Stress Test",
  signal_intelligence_digest: "Signal Intelligence Digest",
  validation_sensitivity_report: "Validation & Sensitivity Report",
  deep_dive: "Deep Dive Dossier",
};
export type ReportMode = keyof typeof titles;
export const presetDescriptions: Record<ReportMode, string> = {
  executive_brief:
    "Compact decision-maker view: KPIs, Central vs. Stress-Test Frontier, Empirical & Validity readiness, and Priority P1/P2 actions.",
  weekly_brief:
    "7-day operational intelligence brief comparing collected signals, domain shifts, feed health, and experiments against the prior 7 days.",
  monthly_brief:
    "30-day strategic synthesis with weekly sub-bucket activity, domain shifts, regime distribution, source concentration, and gate status vs. the prior 30 days.",
  counterfactual_stress_test:
    "Isolated boundary stress tests, canonical preset regression snapshot, One-Factor Ladder, and Paired Diff comparisons.",
  signal_intelligence_digest:
    "Global horizon scan snapshot, feed health, source governance, Signal Phase Space, and time-series dynamics.",
  validation_sensitivity_report:
    "3-stage validation ledger, Diagnostic Publication Gates, collision pair evidence, and Simulation Lab robustness.",
  deep_dive:
    "Full-corpus analytical archive including all visualizations, statistical matrices, exemplars, and optional sections.",
};
export const extras = {
  includeSignalPhaseSpace: "Figure 1D · Signal Phase Space",
  includeSimulationLab: "11 · Simulation Lab",
  includeTimeSeriesResearch: "12 · Time-Series Research",
  includeControlledStressTests: "13 · Controlled Lab & Canonical Snapshot",
  includeMultiAsiTopology: "14 · Multi-ASI Topology",
  includeCollisionDiagnostics: "15 · Collision Diagnostics",
  includePossibilityMap: "Figure 3E · Possibility Map",
};
export function resolveReportPreset(reportMode: ReportMode) {
  const all = reportMode === "deep_dive";
  const weekly = reportMode === "weekly_brief";
  const monthly = reportMode === "monthly_brief";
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
    includeSignalPhaseSpace: signals || monthly,
    includeSimulationLab: audit,
    includeTimeSeriesResearch: signals || weekly || monthly,
    includeControlledStressTests: all || reportMode === "counterfactual_stress_test",
    includeMultiAsiTopology: all,
    includeCollisionDiagnostics: audit || monthly,
    includePossibilityMap: all,
    useFictionalReportNames: false,
  };
}
export function resolveEffectiveSections(
  mode: ReportMode,
  overrides: Partial<Record<keyof typeof extras, boolean>> = {},
) {
  return { ...resolveReportPreset(mode), ...overrides, reportMode: mode };
}
