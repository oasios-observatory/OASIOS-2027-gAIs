import type { ReportDataPayload } from "./reportAnalytics.ts";

export type AxisStatus = "holds" | "flips" | "untested";

export type RobustnessFindingTier =
  | "robust"
  | "conditionally_robust"
  | "sensitive"
  | "untested";

export interface AxisAssessment {
  axis: "seed" | "gain" | "generation_method";
  label: string;
  status: AxisStatus;
  evidence: string;
}

export interface RobustFindingItem {
  id: string;
  title: string;
  claim: string;
  tier: RobustnessFindingTier;
  tier_label: string;
  axes: [AxisAssessment, AxisAssessment, AxisAssessment];
  note: string;
}

export interface RobustFindingsInput {
  report: ReportDataPayload;
  /** Optional external sensitivity findings (e.g., from heuristic log-odds ±25%/±50% gain sweep). */
  gainStabilityByMetric?: Record<
    string,
    { holds: boolean; evidence: string }
  >;
  /** Optional explicit seed replication check. */
  seedStabilityOverride?: { holds: boolean; evidence: string };
}

export function classifyFindingTier(
  axes: [AxisAssessment, AxisAssessment, AxisAssessment],
): { tier: RobustnessFindingTier; tier_label: string } {
  const statuses = axes.map((a) => a.status);
  if (statuses.includes("flips")) {
    return { tier: "sensitive", tier_label: "Sensitive (changes under perturbation)" };
  }
  const holdsCount = statuses.filter((s) => s === "holds").length;
  if (holdsCount === 3) {
    return { tier: "robust", tier_label: "Robust (holds across seed, gain & method)" };
  }
  if (holdsCount >= 2) {
    return { tier: "conditionally_robust", tier_label: "Conditionally robust (untested axis remains)" };
  }
  return { tier: "untested", tier_label: "Untested / insufficient checks" };
}

function checkMethodConsistency(
  values: Array<number | undefined | null>,
  predicate: (v: number) => boolean,
  label: string,
): AxisAssessment {
  const present = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (present.length < 2) {
    return {
      axis: "generation_method",
      label: "Generation method",
      status: "untested",
      evidence: `Only ${present.length} generation method cohort(s) available for ${label}.`,
    };
  }
  const passedCount = present.filter(predicate).length;
  if (passedCount === present.length) {
    return {
      axis: "generation_method",
      label: "Generation method",
      status: "holds",
      evidence: `Direction holds across all ${present.length} populated generation methods.`,
    };
  }
  return {
    axis: "generation_method",
    label: "Generation method",
    status: "flips",
    evidence: `Holds in ${passedCount} of ${present.length} generation methods (method-dependent).`,
  };
}

/**
 * Evaluates key workspace conclusions against seed variation, gain/coefficient
 * perturbation, and generation-method variation without fabricating untested checks.
 */
export function assessRobustFindings(input: RobustFindingsInput): RobustFindingItem[] {
  const { report, gainStabilityByMetric, seedStabilityOverride } = input;
  const sc = report.scenario_analysis;
  const sim = report.simulation_lab_summary;

  const seedAxisDefault = (metricDesc: string): AxisAssessment => {
    if (seedStabilityOverride) {
      return {
        axis: "seed",
        label: "Seed variation",
        status: seedStabilityOverride.holds ? "holds" : "flips",
        evidence: seedStabilityOverride.evidence,
      };
    }
    if (sim && sim.manifest.replicates >= 5) {
      const ci = sim.replication_headline.target_mean;
      const width = ci.ci95_high - ci.ci95_low;
      const stable = Number.isFinite(width) && width <= 0.25;
      return {
        axis: "seed",
        label: "Seed variation",
        status: stable ? "holds" : "flips",
        evidence: `Simulation Lab (${sim.manifest.replicates} replicates, seed ${sim.manifest.seed}) 95% CI width is ${width.toFixed(3)} on ${sim.replication_headline.target_metric}.`,
      };
    }
    return {
      axis: "seed",
      label: "Seed variation",
      status: "untested",
      evidence: `No multi-seed replication summary loaded yet for ${metricDesc}. Run Simulation Lab or Robustness study.`,
    };
  };

  const gainAxisFor = (key: string, defaultEvidence: string): AxisAssessment => {
    const override = gainStabilityByMetric?.[key];
    if (override) {
      return {
        axis: "gain",
        label: "Gain / weight perturbation",
        status: override.holds ? "holds" : "flips",
        evidence: override.evidence,
      };
    }
    return {
      axis: "gain",
      label: "Gain / weight perturbation",
      status: "untested",
      evidence: defaultEvidence,
    };
  };

  const findings: RobustFindingItem[] = [];

  // 1. Alignment maturity vs. midpoint (0.50)
  const alignRow = sc.parameter_comparison.find((p) => p.key === "alignment_maturity");
  if (alignRow) {
    const overallAboveHalf = alignRow.all.mean >= 0.5;
    const methodVals = [
      sc.speculative_count > 0 ? alignRow.speculative.mean : null,
      sc.evidence_count > 0 ? alignRow.evidence_based.mean : null,
      sc.genetic_count > 0 ? alignRow.genetic?.mean : null,
      (sc.multi_asi_count ?? 0) > 0 ? alignRow.multi_asi?.mean : null,
    ];
    const axes: [AxisAssessment, AxisAssessment, AxisAssessment] = [
      seedAxisDefault("alignment maturity"),
      gainAxisFor(
        "alignment_maturity",
        "Run ±25%/±50% evidence sensitivity audit (scripts/audit-evidence-sensitivity.ts) to test gain invariance.",
      ),
      checkMethodConsistency(
        methodVals,
        (v) => (overallAboveHalf ? v >= 0.5 : v < 0.5),
        "alignment maturity",
      ),
    ];
    const { tier, tier_label } = classifyFindingTier(axes);
    findings.push({
      id: "alignment_midpoint",
      title: overallAboveHalf
        ? "Mean alignment maturity sits at or above 0.50"
        : "Mean alignment maturity sits below 0.50",
      claim: `Across ${report.summary.scenarios} non-controlled scenarios, average alignment maturity is ${alignRow.all.mean.toFixed(2)}.`,
      tier,
      tier_label,
      axes,
      note: "Reflects modeled scenario inputs, not real-world alignment readiness.",
    });
  }

  // 2. Deception risk elevated (>= 0.50) vs. restrained (< 0.50)
  const decepRow = sc.parameter_comparison.find((p) => p.key === "deception_risk");
  if (decepRow) {
    const elevated = decepRow.all.mean >= 0.5;
    const methodVals = [
      sc.speculative_count > 0 ? decepRow.speculative.mean : null,
      sc.evidence_count > 0 ? decepRow.evidence_based.mean : null,
      sc.genetic_count > 0 ? decepRow.genetic?.mean : null,
      (sc.multi_asi_count ?? 0) > 0 ? decepRow.multi_asi?.mean : null,
    ];
    const axes: [AxisAssessment, AxisAssessment, AxisAssessment] = [
      seedAxisDefault("deception risk"),
      gainAxisFor(
        "deception_risk",
        "Evidence-based gain sensitivity can be checked via scripts/audit-evidence-sensitivity.ts; speculative/genetic priors are unaffected by evidence gain.",
      ),
      checkMethodConsistency(
        methodVals,
        (v) => (elevated ? v >= 0.5 : v < 0.5),
        "deception risk",
      ),
    ];
    const { tier, tier_label } = classifyFindingTier(axes);
    findings.push({
      id: "deception_level",
      title: elevated
        ? "Mean deception risk sits at or above 0.50"
        : "Mean deception risk sits below 0.50",
      claim: `Average deception risk across non-controlled scenarios is ${decepRow.all.mean.toFixed(2)}.`,
      tier,
      tier_label,
      axes,
      note: "High values in genetic stress-test runs can diverge from central-tendency speculative priors.",
    });
  }

  // 3. Evidence-based vs speculative horizon gap direction
  const horizonRow = sc.parameter_comparison.find((p) => p.key === "horizon_years");
  if (horizonRow && sc.speculative_count > 0 && sc.evidence_count > 0) {
    const diff = horizonRow.evidence_based.mean - horizonRow.speculative.mean;
    const axes: [AxisAssessment, AxisAssessment, AxisAssessment] = [
      seedAxisDefault("horizon gap"),
      gainAxisFor(
        "horizon_years",
        "HORIZON_GAIN (11.5) and HORIZON_DELTA_CAP (20.0) directly scale this gap; ±25%/±50% audit recommended.",
      ),
      {
        axis: "generation_method",
        label: "Generation method",
        status: Math.abs(diff) >= 1.5 ? "holds" : "flips",
        evidence: `Evidence-based mean ${horizonRow.evidence_based.mean.toFixed(1)}y vs speculative ${horizonRow.speculative.mean.toFixed(1)}y (gap ${diff >= 0 ? "+" : ""}${diff.toFixed(1)}y).`,
      },
    ];
    const { tier, tier_label } = classifyFindingTier(axes);
    findings.push({
      id: "horizon_shift",
      title:
        Math.abs(diff) < 1.5
          ? "Evidence-based and speculative horizons overlap closely"
          : diff < 0
            ? "Evidence-based horizon is shorter than speculative baseline"
            : "Evidence-based horizon is longer than speculative baseline",
      claim: `Evidence-based scenarios average ${horizonRow.evidence_based.mean.toFixed(1)} years vs ${horizonRow.speculative.mean.toFixed(1)} years for speculative scenarios.`,
      tier,
      tier_label,
      axes,
      note: "Driven by the heuristic log-odds updater when evidence signals are linked.",
    });
  }

  // 4. Post-repair validation pass rate >= 90%
  const postRepair =
    report.summary.post_repair_pass_rate ?? report.summary.validation_pass_rate;
  const methodPassAxes: AxisAssessment = {
    axis: "generation_method",
    label: "Generation method",
    status:
      report.summary.scenarios >= 5
        ? postRepair >= 90
          ? "holds"
          : "flips"
        : "untested",
    evidence: `${report.summary.validated_scenarios}/${report.summary.scenarios} scenarios passed post-repair validation (${postRepair.toFixed(1)}%).`,
  };
  const repairAxes: [AxisAssessment, AxisAssessment, AxisAssessment] = [
    seedAxisDefault("validation pass rate"),
    gainAxisFor(
      "validation_pass_rate",
      "Validation rules operate post-generation and do not depend directly on heuristic evidence gain.",
    ),
    methodPassAxes,
  ];
  const repairTier = classifyFindingTier(repairAxes);
  findings.push({
    id: "validation_pass",
    title:
      postRepair >= 90
        ? "Most scenarios pass automated consistency checks after repair"
        : "Automated validation pass rate falls below 90%",
    claim: `Post-repair pass rate is ${postRepair.toFixed(1)}% with ${report.summary.rejected_scenarios} rejected scenario(s).`,
    tier: repairTier.tier,
    tier_label: repairTier.tier_label,
    axes: repairAxes,
    note: "Automated rule compliance checks internal consistency, not real-world truth.",
  });

  return findings;
}
