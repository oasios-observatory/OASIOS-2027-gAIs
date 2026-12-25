import { jsPDF } from "jspdf";
import negativeControlsSummary from "../../config/benchmarks/negative_controls_summary.json";
import type { ReportDataPayload } from "./reportAnalytics";

export type PlainReportFocus = "full" | "signals" | "scenarios" | "reliability";

export type EvidenceTier = "strong" | "emerging" | "speculative" | "weak" | "caution";

export interface PlainMetricRow {
  metric: string;
  result: string;
  meaning: string;
  tone?: "good" | "warn" | "bad" | "neutral";
}

export interface PlainTable {
  id: string;
  title: string;
  intro?: string;
  columns: [string, string, string];
  rows: PlainMetricRow[];
}

export interface PlainFinding {
  title: string;
  text: string;
  tier: EvidenceTier;
}

export interface PlainSubsection {
  id: string;
  title: string;
  paragraphs: string[];
  table?: PlainTable;
  callout?: {
    tier: EvidenceTier;
    text: string;
  };
}

export interface TechnicalNoteItem {
  label: string;
  value: string;
}

export interface PlainLanguageReport {
  title: string;
  subtitle: string;
  focus: PlainReportFocus;
  generatedAt: string;
  publicationState: "cleared" | "flagged" | "blocked" | "unknown";
  headlineSummary: string;
  overview: string[];
  keyFindings: PlainFinding[];
  evidenceGuide: Array<{ tier: EvidenceTier; label: string; description: string }>;
  detailedSections: PlainSubsection[];
  whatItMeans: string[];
  limitations: string[];
  conclusion: string[];
  technicalNotes: TechnicalNoteItem[];
}

export const PLAIN_REPORT_FOCUS_OPTIONS: Array<{
  key: PlainReportFocus;
  label: string;
  description: string;
}> = [
  {
    key: "full",
    label: "Full Report",
    description: "Everything in plain English: signals, scenarios, quality checks, and external evidence.",
  },
  {
    key: "signals",
    label: "Signals & Classification",
    description: "Focus on collected signals, how accurately the sorter worked, and source diversity.",
  },
  {
    key: "scenarios",
    label: "Scenarios & Methods",
    description: "Focus on how speculative, evidence-based, genetic, and multi-ASI scenarios compare.",
  },
  {
    key: "reliability",
    label: "Validation & Reliability",
    description: "Focus on quality checks, publication gates, uncertainty, and real-world track record.",
  },
];

function fmtPct(value: number | null | undefined, digits = 1): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  return `${value.toFixed(digits)}%`;
}

function fmtNum(value: number | null | undefined, digits = 2): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  return value.toFixed(digits);
}

function approxOutOfTen(pct: number): string {
  const rounded = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return `roughly ${rounded} out of 10`;
}

function describeScoreBand(scorePct: number): { label: string; tone: "good" | "warn" | "bad" } {
  if (scorePct >= 80) return { label: "strong", tone: "good" };
  if (scorePct >= 65) return { label: "reasonably good", tone: "good" };
  if (scorePct >= 50) return { label: "moderate, with noticeable room to improve", tone: "warn" };
  return { label: "weak and unreliable for automated decisions", tone: "bad" };
}

function describeMethodName(method: string): string {
  switch (method) {
    case "speculative":
      return "Speculative (broad randomized exploration)";
    case "evidence_based":
      return "Evidence-based (shaped by collected signals)";
    case "genetic":
      return "Genetic (evolved to test diverse extremes)";
    case "multi_asi":
      return "Multi-ASI (multiple interacting superintelligences)";
    case "controlled":
      return "Controlled (hand-picked reference test, kept separate)";
    default:
      return method.replaceAll("_", " ");
  }
}

function describeGateWord(state: PlainLanguageReport["publicationState"]): string {
  if (state === "cleared") return "cleared for sharing";
  if (state === "flagged") return "flagged with cautions to review";
  if (state === "blocked") return "blocked from publication until issues are fixed";
  return "not yet reviewed by an automated quality gate";
}

function describeCorrelationWord(value: number): string {
  const abs = Math.abs(value);
  const direction = value >= 0 ? "rise together" : "move in opposite directions";
  if (abs >= 0.7) return `strongly ${direction}`;
  if (abs >= 0.45) return `moderately ${direction}`;
  if (abs >= 0.25) return `weakly ${direction}`;
  return "show very little connection";
}

function formatReadableDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toISOString().slice(0, 10);
}

export function buildPlainLanguageReport(
  data: ReportDataPayload,
  options?: {
    focus?: PlainReportFocus;
    title?: string;
    subtitle?: string;
  },
): PlainLanguageReport {
  const focus: PlainReportFocus = options?.focus ?? "full";
  const includeSignals = focus === "full" || focus === "signals";
  const includeScenarios = focus === "full" || focus === "scenarios";
  const includeReliability = focus === "full" || focus === "reliability";

  const { summary, signal_analysis: sig, scenario_analysis: sc } = data;
  const gate = data.diagnostic_gate;
  const publicationState: PlainLanguageReport["publicationState"] = gate?.publication_state ?? "unknown";
  const benchmark = sig.classifier_benchmark;
  const gov = sig.source_governance;
  const clustering = sig.event_clustering;
  const provConc = sc.provenance_concentration;
  const controlledCount = sc.controlled_count ?? sc.controlled_reference?.count ?? 0;
  const residualCount = sig.summary.residual_unclassified_count ?? 0;
  const residualShare =
    sig.summary.residual_unclassified_share_pct ??
    (sig.summary.total_signals > 0 ? (residualCount / sig.summary.total_signals) * 100 : 0);

  const rawFirstPassRate =
    summary.raw_first_pass_rate ??
    (summary.scenarios > 0 && typeof summary.raw_first_pass_scenarios === "number"
      ? (summary.raw_first_pass_scenarios / summary.scenarios) * 100
      : null);
  const postRepairRate =
    summary.post_repair_pass_rate ??
    summary.well_formed_rate ??
    summary.validation_pass_rate;
  const rejectionRate =
    summary.rejection_rate ??
    (summary.scenarios > 0 ? (summary.rejected_scenarios / summary.scenarios) * 100 : 0);

  const nEffTotal = summary.n_eff_total ?? gate?.metrics.batch_n_eff ?? null;
  const evidenceNEff = gate?.metrics.evidence_n_eff ?? sc.method_summary.evidence_based?.n_eff ?? null;
  const top1Capture =
    gate?.metrics.top1_provenance_capture_pct ?? provConc?.top1_evidence_capture_pct ?? null;

  const focusLabel = PLAIN_REPORT_FOCUS_OPTIONS.find((o) => o.key === focus)?.label ?? "Full Report";
  const title =
    options?.title ??
    (focus === "full"
      ? "OASIOS Plain-Language Research Report"
      : `OASIOS Plain-Language Report — ${focusLabel}`);
  const subtitle =
    options?.subtitle ??
    "A clear, everyday-English summary of what was analyzed, what stood out, and how reliable the results are.";

  // 1. Overview
  const overview: string[] = [
    `This report summarizes ${summary.scenarios} AI future scenarios created across ${summary.experiments} experiment(s), alongside ${sig.summary.total_signals} collected real-world signals from ${sig.summary.active_sources} source(s).`,
    `Its purpose is to explore possible paths for advanced AI—not to predict a single future—and to check how diverse, consistent, and well-supported the generated scenarios are.`,
  ];
  if (controlledCount > 0) {
    overview.push(
      `An additional ${controlledCount} researcher-controlled reference scenario(s) were analyzed separately so they do not skew the main statistics.`,
    );
  }
  overview.push(
    `Overall publication check: this workspace is currently ${describeGateWord(publicationState)}.`,
  );

  // 2. Key Findings
  const keyFindings: PlainFinding[] = [];

  if (includeSignals && benchmark) {
    const macroBand = describeScoreBand(benchmark.macro_f1_pct);
    const primaryAcc = benchmark.primary_accuracy_pct ?? benchmark.overall_accuracy_pct;
    keyFindings.push({
      tier: benchmark.macro_f1_pct >= 65 ? "strong" : "emerging",
      title: `Signal sorting accuracy is ${macroBand.label}`,
      text: `On an independent test set of ${benchmark.total_cases} items, the sorter reached a Macro F1 score of ${fmtPct(benchmark.macro_f1_pct)} (${approxOutOfTen(primaryAcc)} items placed in the right main category). That means it is useful for organizing topics, though humans should still review borderline items.`,
    });
  }

  if (includeSignals && sig.summary.high_impact_count > 0) {
    keyFindings.push({
      tier: "strong",
      title: `${sig.summary.high_impact_count} stronger anchor signal(s) stood out`,
      text: `${sig.summary.high_impact_count} out of ${sig.summary.total_signals} collected signals scored high on both relevance and confidence. These are the strongest starting points for closer reading.`,
    });
  }

  if (includeSignals && residualCount > 0) {
    keyFindings.push({
      tier: "weak",
      title: `${residualCount} item(s) remain weakly classified (${fmtPct(residualShare)})`,
      text: `Roughly ${approxOutOfTen(residualShare)} collected items landed in the broad catch-all group ("general weak signal"). They may still contain useful hints, but they should not be treated as clear findings.`,
    });
  }

  if (includeScenarios) {
    const specMean = sc.parameter_comparison.find((p) => p.key === "horizon_years")?.speculative.mean;
    const evMean = sc.parameter_comparison.find((p) => p.key === "horizon_years")?.evidence_based.mean;
    if (
      typeof specMean === "number" &&
      typeof evMean === "number" &&
      sc.speculative_count > 0 &&
      sc.evidence_count > 0
    ) {
      const diff = evMean - specMean;
      const smallSample = sc.speculative_count < 10 || sc.evidence_count < 10;
      keyFindings.push({
        tier: smallSample ? "speculative" : "emerging",
        title: `Evidence-based and speculative timelines ${Math.abs(diff) < 1 ? "are close together" : diff < 0 ? "differ moderately (evidence-based is earlier)" : "differ moderately (evidence-based is later)"}`,
        text: `On average, speculative scenarios placed advanced AI about ${fmtNum(specMean, 1)} years out, compared with ${fmtNum(evMean, 1)} years for evidence-based scenarios.${smallSample ? " Because at least one group has fewer than 10 scenarios, treat this gap as tentative rather than settled." : " These averages reflect the current signal mix and modeling assumptions, not a real-world forecast."}`,
      });
    }
  }

  if (includeReliability) {
    keyFindings.push({
      tier: postRepairRate >= 90 && rejectionRate <= 5 ? "strong" : "caution",
      title: `${fmtPct(postRepairRate)} of scenarios passed automated quality checks after repair`,
      text:
        rawFirstPassRate !== null
          ? `${fmtPct(rawFirstPassRate)} passed on the very first try, and ${fmtPct(postRepairRate)} passed after automated fixes cleaned up formatting or internal mismatches. ${summary.rejected_scenarios} scenario(s) (${fmtPct(rejectionRate)}) could not be rescued and were marked rejected.`
          : `${summary.validated_scenarios} of ${summary.scenarios} scenarios passed validation, and ${summary.rejected_scenarios} (${fmtPct(rejectionRate)}) were rejected.`,
    });

    if (publicationState === "blocked" && gate?.blocking_reasons.length) {
      keyFindings.push({
        tier: "caution",
        title: `${gate.blocking_reasons.length} issue(s) currently block publication`,
        text: gate.blocking_reasons
          .slice(0, 2)
          .map((r) => r.message)
          .join(" "),
      });
    } else if (typeof top1Capture === "number" && top1Capture > 35) {
      keyFindings.push({
        tier: "caution",
        title: `One signal heavily influenced evidence-based scenarios (${fmtPct(top1Capture)})`,
        text: `A single signal appears in ${fmtPct(top1Capture)} of grounded evidence-based scenarios, above the 35% diversity limit. Relying too heavily on one item reduces how varied the scenario set really is.`,
      });
    }
  }

  if (data.external_validity && includeReliability) {
    const prosp = data.external_validity.prospective_resolved_count ?? 0;
    keyFindings.push({
      tier: prosp >= 10 ? "strong" : "speculative",
      title:
        prosp >= 10
          ? `Live forecast tracking has ${prosp} resolved predictions`
          : `Real-world forecast accuracy cannot be proven yet (${prosp} live predictions resolved)`,
      text:
        prosp >= 10 && data.external_validity.mean_brier_score !== null
          ? `The live prediction error (Brier score) is ${fmtNum(data.external_validity.mean_brier_score, 3)}. On this scale, 0 is perfect and 0.25 is no better than flipping a coin.`
          : `Fewer than 10 live forward-looking predictions have resolved so far. Historical or imported questions are kept separate so they do not make the track record look stronger than it is.`,
    });
  }

  const evidenceGuide: PlainLanguageReport["evidenceGuide"] = [
    {
      tier: "strong",
      label: "Strong findings",
      description: "Supported by higher relevance and confidence, or backed by solid test checks.",
    },
    {
      tier: "emerging",
      label: "Emerging signals",
      description: "Potentially meaningful patterns worth watching, but not yet conclusive.",
    },
    {
      tier: "speculative",
      label: "Speculative findings",
      description: "Plausible possibilities explored by scenarios or small samples without firm proof.",
    },
    {
      tier: "weak",
      label: "Weak signals",
      description: "Low-relevance, unclear, or catch-all items that need human review before use.",
    },
    {
      tier: "caution",
      label: "Caution / gate issue",
      description: "A quality, diversity, or data-gap issue that limits how strongly results should be read.",
    },
  ];

  // 3. Detailed Analysis
  const detailedSections: PlainSubsection[] = [];

  if (includeSignals) {
    const signalRows: PlainMetricRow[] = [];
    if (benchmark) {
      const macroBand = describeScoreBand(benchmark.macro_f1_pct);
      const microF1 = benchmark.micro_f1_pct ?? benchmark.macro_f1_pct;
      const primaryAcc = benchmark.primary_accuracy_pct ?? benchmark.overall_accuracy_pct;
      const ciText = benchmark.bootstrap_ci95
        ? ` (likely range ${fmtPct(benchmark.bootstrap_ci95.macro_f1_pct[0])}–${fmtPct(benchmark.bootstrap_ci95.macro_f1_pct[1])})`
        : "";
      signalRows.push({
        metric: "Macro F1 (average balance across topics)",
        result: `${fmtPct(benchmark.macro_f1_pct)}${ciText}`,
        meaning: `Balances right and wrong guesses equally across every topic, even rare ones. Overall performance is ${macroBand.label}.`,
        tone: macroBand.tone,
      });
      if (typeof benchmark.macro_f1_substantive_pct === "number") {
        signalRows.push({
          metric: "Macro F1 without the catch-all group",
          result: fmtPct(benchmark.macro_f1_substantive_pct),
          meaning:
            "Shows how well the sorter separates the real subject categories when the broad 'general weak signal' bucket is left out.",
          tone: describeScoreBand(benchmark.macro_f1_substantive_pct).tone,
        });
      }
      signalRows.push({
        metric: "Micro F1 (overall item-by-item score)",
        result: fmtPct(microF1),
        meaning:
          "Measures how accurately labels were assigned across all individual items combined, giving more weight to common topics.",
        tone: describeScoreBand(microF1).tone,
      });
      signalRows.push({
        metric: "Primary-category accuracy",
        result: fmtPct(primaryAcc),
        meaning: `The single main category matched the reviewer's label in ${approxOutOfTen(primaryAcc)} cases.`,
        tone: primaryAcc >= 60 ? "good" : "warn",
      });
      if (benchmark.ai_context_gate) {
        const fnr = benchmark.ai_context_gate.false_negative_rate_pct;
        signalRows.push({
          metric: "Missed AI-related items (false-negative rate)",
          result: `${fmtPct(fnr)} (${benchmark.ai_context_gate.false_negatives} of ${benchmark.ai_context_gate.ai_positive_count})`,
          meaning:
            fnr <= 7
              ? "Only a small share of relevant AI items were mistakenly filtered out as unrelated."
              : "A noticeable share of relevant AI items were missed by the filter and deserve review.",
          tone: fnr <= 7 ? "good" : "warn",
        });
      }
    }

    signalRows.push(
      {
        metric: "Strong anchor signals",
        result: `${sig.summary.high_impact_count} of ${sig.summary.total_signals}`,
        meaning:
          "Items that scored highly on both relevance (how closely they matter) and confidence (how reliable the reading looks).",
        tone: sig.summary.high_impact_count > 0 ? "good" : "warn",
      },
      {
        metric: "Average relevance & confidence",
        result: `${fmtNum(sig.summary.mean_relevance, 2)} / ${fmtNum(sig.summary.mean_confidence, 2)}`,
        meaning:
          "Measured on a 0 to 1 scale. Higher relevance means closer to core AI topics; higher confidence means clearer, better-grounded evidence.",
        tone: "neutral",
      },
      {
        metric: "Weak or catch-all signals",
        result: `${residualCount} (${fmtPct(residualShare)})`,
        meaning:
          "Items that did not fit cleanly into a specific topic. They are kept for awareness rather than treated as strong evidence.",
        tone: residualShare > 35 ? "warn" : "neutral",
      },
      {
        metric: "Source independence",
        result: `${sig.summary.active_sources} sources / ${sig.summary.independence_groups ?? sig.summary.active_sources} independent groups`,
        meaning:
          "Groups linked outlets together so a single story echoed across several sites does not count as independent confirmation.",
        tone: "neutral",
      },
    );
    if (clustering && clustering.unique_event_count > 0) {
      signalRows.push({
        metric: "Unique underlying events",
        result: `${clustering.unique_event_count} (${clustering.syndicated_event_count} covered by multiple outlets)`,
        meaning:
          "Separates repeated coverage of the same news event from genuinely new developments.",
        tone: "neutral",
      });
    }

    const govTotal = gov
      ? gov.reviewed_or_editorial_signals +
        gov.preprint_or_community_signals +
        gov.vendor_disclosure_signals +
        gov.unverified_or_crowd_signals
      : 0;
    const sigParagraphs = [
      benchmark
        ? `The automated sorter was tested on ${benchmark.total_cases} real examples collected across different feeds. Because a single test score always comes with some luck, a likely performance range is shown alongside Macro F1 using repeated statistical resampling.`
        : `Collected signals were grouped by topic, scored on relevance and confidence, and checked for duplicate coverage across feeds. No external sorting benchmark summary was attached to this snapshot.`,
    ];
    if (gov && govTotal > 0) {
      sigParagraphs.push(
        `Out of ${govTotal} signals, ${gov.reviewed_or_editorial_signals} came from reviewed or editorial sources, ${gov.preprint_or_community_signals} from preprints or community discussions, ${gov.vendor_disclosure_signals} from vendor disclosures, and ${gov.unverified_or_crowd_signals} from unverified or crowd-submitted sources.`,
      );
    }

    detailedSections.push({
      id: "plain-signals",
      title: "Signals and Classification Quality",
      paragraphs: sigParagraphs,
      table: {
        id: "tbl-plain-signals",
        title: "Signal Sorting and Evidence Snapshot",
        columns: ["Metric", "Result", "What it means"],
        rows: signalRows,
      },
    });
  }

  if (includeScenarios) {
    const horizonRow = sc.parameter_comparison.find((p) => p.key === "horizon_years");
    const alignRow = sc.parameter_comparison.find((p) => p.key === "alignment_maturity");
    const decepRow = sc.parameter_comparison.find((p) => p.key === "deception_risk");
    const agencyRow = sc.parameter_comparison.find((p) => p.key === "human_agency_preservation");

    const methodRows: PlainMetricRow[] = [
      {
        metric: "Speculative scenarios",
        result: `${sc.speculative_count} scenarios (distinct equivalent: ${fmtNum(sc.method_summary.speculative?.n_eff, 1)})`,
        meaning: describeMethodName("speculative"),
      },
      {
        metric: "Evidence-based scenarios",
        result: `${sc.evidence_count} scenarios (distinct equivalent: ${fmtNum(sc.method_summary.evidence_based?.n_eff, 1)})`,
        meaning: describeMethodName("evidence_based"),
      },
      {
        metric: "Genetic scenarios",
        result: `${sc.genetic_count} scenarios (distinct equivalent: ${fmtNum(sc.method_summary.genetic?.n_eff, 1)})`,
        meaning: describeMethodName("genetic"),
      },
    ];
    if ((sc.multi_asi_count ?? 0) > 0) {
      methodRows.push({
        metric: "Multi-ASI scenarios",
        result: `${sc.multi_asi_count} scenarios (distinct equivalent: ${fmtNum(sc.method_summary.multi_asi?.n_eff, 1)})`,
        meaning: describeMethodName("multi_asi"),
      });
    }
    if (controlledCount > 0) {
      methodRows.push({
        metric: "Controlled reference runs",
        result: `${controlledCount} scenarios (kept outside main totals)`,
        meaning: describeMethodName("controlled"),
      });
    }
    if (horizonRow) {
      methodRows.push({
        metric: "Average AI emergence horizon",
        result: `${fmtNum(horizonRow.all.mean, 1)} years (range ${horizonRow.all.min}–${horizonRow.all.max} years)`,
        meaning: "The typical time horizon across all main scenarios, excluding researcher-controlled tests.",
      });
    }
    if (alignRow) {
      methodRows.push({
        metric: "Average alignment maturity (0–1)",
        result: fmtNum(alignRow.all.mean, 2),
        meaning: "Higher values mean stronger safety and control practices in the scenario.",
      });
    }
    if (decepRow) {
      methodRows.push({
        metric: "Average deception risk (0–1)",
        result: fmtNum(decepRow.all.mean, 2),
        meaning: "Higher values mean a greater chance of AI systems appearing cooperative while acting otherwise.",
        tone: decepRow.all.mean >= 0.55 ? "warn" : "neutral",
      });
    }
    if (agencyRow) {
      methodRows.push({
        metric: "Average human agency (0–1)",
        result: fmtNum(agencyRow.all.mean, 2),
        meaning: "Higher values mean humans retain more meaningful decision-making power.",
      });
    }

    const corrTop = sc.correlation_matrix.top_pairs.slice(0, 2);
    const scenarioParagraphs = [
      `Because scenarios can look very similar to one another, this report also tracks the "distinct equivalent" count (effective sample size). For example, ${summary.scenarios} total scenarios behave like about ${nEffTotal !== null ? fmtNum(nEffTotal, 1) : "n/a"} genuinely distinct futures once near-duplicates are discounted.`,
    ];
    if (corrTop.length > 0) {
      const top = corrTop[0];
      scenarioParagraphs.push(
        `The strongest pattern between scenario settings is between ${top.dim_a.replaceAll("_", " ")} and ${top.dim_b.replaceAll("_", " ")}: they ${describeCorrelationWord(top.r)} (r = ${fmtNum(top.r, 2)}). Important: this describes how the scenario generator couples settings together—it does not prove real-world cause and effect.`,
      );
    }

    detailedSections.push({
      id: "plain-scenarios",
      title: "Scenario Methods and Patterns",
      paragraphs: scenarioParagraphs,
      table: {
        id: "tbl-plain-scenarios",
        title: "Comparison of Scenario Groups",
        columns: ["Metric", "Result", "What it means"],
        rows: methodRows,
      },
      callout:
        controlledCount > 0
          ? {
              tier: "speculative",
              text: `${controlledCount} controlled scenario(s) are deliberately excluded from averages, diversity counts, and correlations so hand-picked stress tests do not distort the main pool.`,
            }
          : undefined,
    });
  }

  if (includeReliability) {
    const relRows: PlainMetricRow[] = [
      {
        metric: "Passed on the first try",
        result: rawFirstPassRate !== null ? fmtPct(rawFirstPassRate) : "n/a",
        meaning: "Scenarios that met every structural and consistency rule before any automated fix ran.",
        tone: rawFirstPassRate !== null && rawFirstPassRate >= 85 ? "good" : "warn",
      },
      {
        metric: "Passed after automated repair",
        result: fmtPct(postRepairRate),
        meaning: "Final share of scenarios that passed all required checks once repair steps finished.",
        tone: postRepairRate >= 90 ? "good" : "warn",
      },
      {
        metric: "Rejected scenarios",
        result: `${summary.rejected_scenarios} (${fmtPct(rejectionRate)})`,
        meaning: "Scenarios that still failed required checks and should not be treated as valid outputs.",
        tone: summary.rejected_scenarios === 0 ? "good" : "bad",
      },
      {
        metric: "Distinct equivalent (evidence cohort)",
        result: evidenceNEff !== null ? fmtNum(evidenceNEff, 1) : "n/a",
        meaning: "Effective count of non-repetitive evidence-based scenarios. Values below 3.0 block publication.",
        tone: evidenceNEff === null ? "neutral" : evidenceNEff >= 3 ? "good" : "bad",
      },
      {
        metric: "Top single-signal share",
        result: top1Capture !== null ? fmtPct(top1Capture) : "n/a",
        meaning: "Share of grounded evidence-based scenarios linked to the single most-used signal. Cap is 35%.",
        tone: top1Capture === null ? "neutral" : top1Capture <= 35 ? "good" : "bad",
      },
      {
        metric: "Validator self-test (negative controls)",
        result: `${negativeControlsSummary.controls_rejected}/${negativeControlsSummary.controls_total} caught`,
        meaning: "Checks that the safety/consistency checker catches deliberately broken scenarios. This tests the checker itself, not real-world accuracy.",
        tone: "good",
      },
    ];

    if (data.empirical_layer) {
      relRows.push({
        metric: "External real-world indicator data",
        result: data.empirical_layer.summary_status.replaceAll("_", " "),
        meaning: `${data.empirical_layer.verified_observations_count ?? 0} verified external observation(s) logged (${data.empirical_layer.illustrative_seed_count ?? 0} illustrative example rows excluded from adequacy scoring).`,
        tone:
          data.empirical_layer.summary_status === "adequate"
            ? "good"
            : data.empirical_layer.summary_status === "partial"
              ? "warn"
              : "neutral",
      });
    }

    if (data.external_validity) {
      const ev = data.external_validity;
      const prosp = ev.prospective_resolved_count ?? 0;
      relRows.push({
        metric: "Live forecast track record (Brier score)",
        result:
          prosp > 0 && ev.mean_brier_score !== null
            ? `${fmtNum(ev.mean_brier_score, 3)} (${prosp} resolved)`
            : `Not enough data (${prosp} resolved)`,
        meaning:
          prosp >= 10
            ? "Measures how close probability predictions were to reality. Lower is better: 0 is perfect and 0.25 equals random coin-flipping."
            : "Needs at least 10 resolved live forward-looking predictions before making any calibration claim.",
        tone: prosp >= 10 ? "good" : "neutral",
      });
    }

    const relParagraphs = [
      `Automated checks look at three things: whether each scenario follows the required format, whether its sections contradict each other, and whether the overall batch is diverse enough to publish.`,
    ];
    if (gate?.metrics.template_overlap_scenarios && gate.metrics.template_overlap_scenarios > 0) {
      relParagraphs.push(
        `${gate.metrics.template_overlap_scenarios} scenario(s) shared phrasing from the offline deterministic writing template across different experiments while still using distinct settings. That template overlap is reported for transparency rather than treated as copying.`,
      );
    }

    detailedSections.push({
      id: "plain-reliability",
      title: "Quality Checks, Diversity, and Real-World Track Record",
      paragraphs: relParagraphs,
      table: {
        id: "tbl-plain-reliability",
        title: "Reliability and Gate Checks",
        columns: ["Metric", "Result", "What it means"],
        rows: relRows,
      },
      callout:
        publicationState === "blocked"
          ? {
              tier: "caution",
              text: gate?.recovery_hint ?? "Review the blocking issues in Gate & Collisions before sharing this batch.",
            }
          : undefined,
    });
  }

  // Optional Time-Series & Simulation Lab plain-language subsections
  if (focus === "full" || focus === "signals") {
    const ts = data.time_series_dynamics;
    if (ts && ts.summary.total_buckets > 0) {
      const tsRows: PlainMetricRow[] = [
        {
          metric: "Time span covered",
          result: `${ts.date_range.start ?? "n/a"} to ${ts.date_range.end ?? "n/a"} (${ts.summary.total_buckets} ${ts.parameters.bucket}s)`,
          meaning: "Number of time periods analyzed after removing duplicate coverage of the same event.",
        },
        {
          metric: "Recent direction (raw count)",
          result: ts.summary.velocity_count.direction,
          meaning: "Shows whether the overall number of distinct signal events is trending up, down, or staying roughly flat.",
        },
        {
          metric: "Detected spikes or shifts",
          result: `${ts.changepoints.length}`,
          meaning: "Periods where activity jumped or dropped noticeably compared with the surrounding baseline.",
          tone: ts.changepoints.length > 0 ? "warn" : "neutral",
        },
      ];
      detailedSections.push({
        id: "plain-timeseries",
        title: "How Signals Changed Over Time",
        paragraphs: [
          `Time-series tracking checks whether signal activity is speeding up, slowing down, or spiking. Because a single busy news outlet can distort raw counts, OASIOS separates raw event volume from source diversity.`,
        ],
        table: {
          id: "tbl-plain-ts",
          title: "Signal Trend Summary",
          columns: ["Metric", "Result", "What it means"],
          rows: tsRows,
        },
      });
    }
  }

  if (focus === "full" || focus === "scenarios" || focus === "reliability") {
    const sim = data.simulation_lab_summary;
    if (sim) {
      const topDriver = sim.top_sensitivity[0];
      detailedSections.push({
        id: "plain-simlab",
        title: "What-If Stress Testing (Simulation Lab)",
        paragraphs: [
          `A saved stress test ran ${sim.manifest.replicates} repeated batches (seed ${sim.manifest.seed}) to see how steady the results stay when random starting points change.`,
          topDriver
            ? `The single input that moved outcomes the most was ${topDriver.label} (relative importance ${fmtNum(topDriver.normalized_importance, 0)} out of 100).`
            : `No top sensitivity driver was ranked in this saved run.`,
        ],
        table: {
          id: "tbl-plain-simlab",
          title: "Saved Simulation Lab Highlights",
          columns: ["Metric", "Result", "What it means"],
          rows: [
            {
              metric: "Typical outcome range",
              result: `${fmtNum(sim.replication_headline.target_mean.ci95_low, 2)}–${fmtNum(sim.replication_headline.target_mean.ci95_high, 2)}`,
              meaning: `Estimated 95% range around the average ${sim.replication_headline.target_metric.replaceAll("_", " ")} across repeated runs.`,
            },
            {
              metric: "Distinct scenario clusters",
              result: `${sim.attractors_summary.selected_k} clusters (fit ${fmtNum(sim.attractors_summary.silhouette_score, 2)})`,
              meaning: "Shows whether outcomes naturally group into a few recurring patterns or blur together.",
            },
            {
              metric: "Average repair rate",
              result: fmtPct(sim.replication_headline.repair_rate_pct.mean),
              meaning: "How often simulated scenarios needed an automatic adjustment to stay internally consistent.",
            },
          ],
        },
      });
    }
  }

  // 4. What the Results Mean
  const whatItMeans: string[] = [
    `The workspace is best understood as a structured map of possibilities rather than a forecast machine. It helps surface blind spots, test extreme combinations, and check whether conclusions depend on just one or two inputs.`,
  ];
  if (includeSignals && benchmark) {
    whatItMeans.push(
      `With a Macro F1 of ${fmtPct(benchmark.macro_f1_pct)}, the signal sorter is strong enough to triage incoming reading material, but human judgment is still essential for nuanced or multi-topic items.`,
    );
  }
  if (includeReliability && publicationState === "cleared") {
    whatItMeans.push(
      `Because the automated publication gate is cleared, this scenario set meets the observatory's current baseline checks for diversity, consistency, and traceability.`,
    );
  } else if (includeReliability && publicationState === "flagged") {
    whatItMeans.push(
      `Because the batch is flagged, the main patterns are still informative, but the cautions noted below should travel alongside any summary shared with others.`,
    );
  } else if (includeReliability && publicationState === "blocked") {
    whatItMeans.push(
      `Because the batch is blocked, treat these outputs as diagnostic drafts rather than finished findings until the diversity or duplication issues are resolved.`,
    );
  }

  // 5. Limitations and Cautions
  const limitations: string[] = [
    "Scenarios are exploratory research tools, not predictions of what will actually happen.",
    "Relationships between scenario settings come from the generator's rules and assumptions. They must not be read as proof of real-world cause and effect.",
  ];
  if (benchmark) {
    limitations.push(
      `The external sorting benchmark (${benchmark.total_cases} items) was labeled by a single curator, so agreement between independent human reviewers has not yet been measured.`,
    );
  }
  if (summary.scenarios < 20 || (nEffTotal !== null && nEffTotal < 10)) {
    limitations.push(
      `The distinct equivalent scenario count is modest (${nEffTotal !== null ? fmtNum(nEffTotal, 1) : summary.scenarios}). Small pools can swing noticeably when a few new scenarios are added.`,
    );
  }
  if (residualShare > 25) {
    limitations.push(
      `${fmtPct(residualShare)} of collected signals sit in the catch-all weak-signal group, which limits how sharply topic trends can be interpreted.`,
    );
  }
  if ((data.external_validity?.prospective_resolved_count ?? 0) < 10) {
    limitations.push(
      "Too few live, forward-looking predictions have resolved to judge whether scenario probabilities are well calibrated against reality.",
    );
  }
  if (
    data.time_series_dynamics &&
    data.time_series_dynamics.cross_correlations.some(
      (c) => c.post_selection_warning ?? (c.status === "ok" && c.best_lag_days !== null),
    )
  ) {
    limitations.push(
      "When scanning many time lags between signals and real-world indicators, the strongest-looking match can easily happen by chance. Treat time-lag links as leads to investigate, not proof.",
    );
  }
  const govUnverifiedSharePct =
    gov && sig.summary.total_signals > 0
      ? (gov.unverified_or_crowd_signals / sig.summary.total_signals) * 100
      : 0;
  if (gov && govUnverifiedSharePct > 25) {
    limitations.push(
      `${fmtPct(govUnverifiedSharePct)} of signals come from unverified, community, or code-artifact sources, which carry higher noise risk than peer-reviewed or editorial sources.`,
    );
  }

  // 6. Overall Conclusion
  const conclusion: string[] = [
    `In short, this snapshot covers ${summary.scenarios} scenarios (about ${nEffTotal !== null ? fmtNum(nEffTotal, 1) : summary.scenarios} distinct equivalents) and ${sig.summary.total_signals} signals, with a current quality gate status of "${publicationState}".`,
    benchmark
      ? `The signal sorter works reliably enough to organize reading lists (Macro F1 ${fmtPct(benchmark.macro_f1_pct)}), and ${fmtPct(postRepairRate)} of scenarios pass automated consistency checks after repair.`
      : `${fmtPct(postRepairRate)} of scenarios pass automated consistency checks after repair.`,
    `Treat strong, well-reviewed signals as starting points for deeper research, keep weak or speculative items clearly labeled, and pair these scenarios with ongoing real-world evidence before drawing strong conclusions.`,
  ];

  // Technical Notes & Traceability (keeps exact identifiers, versions, hashes, and thresholds out of main prose)
  const technicalNotes: TechnicalNoteItem[] = [
    { label: "Report generated at", value: data.generated_at },
    { label: "Publication gate state", value: publicationState },
    {
      label: "Gate thresholds",
      value: gate
        ? `evidence_min_n_eff=${gate.thresholds.evidence_min_n_eff}, top1_max=${gate.thresholds.top1_provenance_capture_max_pct}%, max_boilerplate=${gate.thresholds.max_boilerplate_rate_pct}%, max_semantic_warnings=${gate.thresholds.max_semantic_warnings_validated}`
        : "Not evaluated",
    },
    { label: "Raw scenarios / experiments / signals", value: `${summary.scenarios} / ${summary.experiments} / ${summary.signals}` },
    { label: "Controlled scenarios excluded", value: `${controlledCount} (empirical_coverage_ratio = 0)` },
    { label: "Provenance links", value: String(summary.provenance_links) },
    { label: "Total automated repairs applied", value: String(summary.total_repairs_applied) },
  ];

  if (benchmark) {
    technicalNotes.push(
      { label: "Benchmark dataset", value: `${benchmark.benchmark_name} (n=${benchmark.total_cases}${benchmark.benchmark_version ? `, v${benchmark.benchmark_version}` : ""})` },
      { label: "Classifier version", value: benchmark.classifier_version ?? "n/a" },
      { label: "Classifier SHA-256", value: benchmark.classifier_sha256 ?? "n/a" },
      { label: "Leakage audit", value: benchmark.leakage_audit ? `${benchmark.leakage_audit.status} (dup_titles=${benchmark.leakage_audit.duplicate_titles_count}, exact_dups=${benchmark.leakage_audit.exact_content_duplicates_count}, legacy_excluded=${benchmark.leakage_audit.self_authored_fixture_excluded})` : "n/a" },
    );
    if (benchmark.bootstrap_ci95) {
      technicalNotes.push({
        label: "Bootstrap CI settings",
        value: `B=${benchmark.bootstrap_ci95.iterations}, seed=${benchmark.bootstrap_ci95.seed}, Macro F1 95% CI=[${benchmark.bootstrap_ci95.macro_f1_pct[0]}%, ${benchmark.bootstrap_ci95.macro_f1_pct[1]}%]`,
      });
    }
  }
  if (gate?.similarity_algorithm_version) {
    technicalNotes.push({ label: "Similarity algorithm", value: gate.similarity_algorithm_version });
  }
  if (data.provenance?.corpus_sha256) {
    technicalNotes.push({ label: "Corpus SHA-256", value: data.provenance.corpus_sha256 });
  }
  if (data.simulation_lab_summary?.manifest) {
    technicalNotes.push({
      label: "Simulation Lab manifest",
      value: `${data.simulation_lab_summary.manifest.manifest_id} (config_hash=${data.simulation_lab_summary.manifest.config_hash})`,
    });
  }

  return {
    title,
    subtitle,
    focus,
    generatedAt: data.generated_at,
    publicationState,
    headlineSummary: conclusion[0],
    overview,
    keyFindings,
    evidenceGuide,
    detailedSections,
    whatItMeans,
    limitations,
    conclusion,
    technicalNotes,
  };
}

export function renderPlainLanguageMarkdown(report: PlainLanguageReport): string {
  const lines: string[] = [
    `# ${report.title}`,
    `_${report.subtitle}_`,
    "",
    `Date: ${formatReadableDate(report.generatedAt)} | Gate status: **${report.publicationState}**`,
    "",
    "## 1. Overview",
    ...report.overview.map((p) => `${p}\n`),
    "## 2. Key Findings",
    ...report.keyFindings.map((f) => `- **[${f.tier.toUpperCase()}] ${f.title}.** ${f.text}`),
    "",
    "### Evidence Strength Guide",
    ...report.evidenceGuide.map((g) => `- **${g.label}:** ${g.description}`),
    "",
    "## 3. Detailed Analysis",
  ];

  for (const sec of report.detailedSections) {
    lines.push("", `### ${sec.title}`);
    for (const p of sec.paragraphs) lines.push("", p);
    if (sec.table) {
      lines.push("", `**${sec.table.title}**`, "");
      lines.push(`| ${sec.table.columns[0]} | ${sec.table.columns[1]} | ${sec.table.columns[2]} |`);
      lines.push("| --- | --- | --- |");
      for (const row of sec.table.rows) {
        lines.push(`| ${row.metric} | ${row.result} | ${row.meaning} |`);
      }
    }
    if (sec.callout) {
      lines.push("", `> **Note (${sec.callout.tier}):** ${sec.callout.text}`);
    }
  }

  lines.push(
    "",
    "## 4. What the Results Mean",
    ...report.whatItMeans.map((p) => `${p}\n`),
    "## 5. Limitations and Cautions",
    ...report.limitations.map((l) => `- ${l}`),
    "",
    "## 6. Overall Conclusion",
    ...report.conclusion.map((p) => `${p}\n`),
    "---",
    "",
    "## Technical Notes & Traceability",
    "| Item | Value |",
    "| --- | --- |",
    ...report.technicalNotes.map((n) => `| ${n.label} | ${n.value} |`),
    "",
  );
  return lines.join("\n");
}

export function renderPlainLanguageText(report: PlainLanguageReport): string {
  return renderPlainLanguageMarkdown(report)
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\| --- \| --- \| --- \|/g, "")
    .replace(/\| --- \| --- \|/g, "");
}

export function downloadPlainLanguagePdf(report: PlainLanguageReport): { filename: string; pageCount: number } {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 46;
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const addParagraph = (text: string, fontSize = 10, color: [number, number, number] = [51, 65, 85], gap = 6) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const wrapped = doc.splitTextToSize(text, maxWidth) as string[];
    for (const line of wrapped) {
      ensureSpace(fontSize + 5);
      doc.text(line, margin, y);
      y += fontSize + 4;
    }
    y += gap;
  };

  const addHeading = (text: string, size = 13, gapBefore = 8) => {
    y += gapBefore;
    ensureSpace(size + 14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    doc.setTextColor(15, 23, 42);
    doc.text(text, margin, y);
    y += size + 6;
  };

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, y, maxWidth, 74, 6, 6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(165, 180, 252);
  doc.text("OASIOS · PLAIN-LANGUAGE REPORT", margin + 16, y + 20);
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text(report.title, margin + 16, y + 42);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Date: ${formatReadableDate(report.generatedAt)}   |   Status: ${report.publicationState.toUpperCase()}`,
    margin + 16,
    y + 60,
  );
  y += 92;

  addHeading("1. Overview", 13, 2);
  for (const p of report.overview) addParagraph(p);

  addHeading("2. Key Findings");
  for (const f of report.keyFindings) {
    addParagraph(`[${f.tier.toUpperCase()}] ${f.title}: ${f.text}`, 10, [30, 41, 59], 5);
  }

  addHeading("3. Detailed Analysis");
  for (const sec of report.detailedSections) {
    addHeading(sec.title, 11, 6);
    for (const p of sec.paragraphs) addParagraph(p, 9.5);
    if (sec.table) {
      for (const row of sec.table.rows) {
        ensureSpace(34);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text(`${row.metric}: ${row.result}`, margin + 8, y);
        y += 12;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.8);
        doc.setTextColor(71, 85, 105);
        const mLines = doc.splitTextToSize(row.meaning, maxWidth - 16) as string[];
        for (const ml of mLines) {
          ensureSpace(12);
          doc.text(ml, margin + 8, y);
          y += 11;
        }
        y += 4;
      }
    }
    if (sec.callout) {
      addParagraph(`Note (${sec.callout.tier}): ${sec.callout.text}`, 9, [71, 85, 105], 6);
    }
  }

  addHeading("4. What the Results Mean");
  for (const p of report.whatItMeans) addParagraph(p);

  addHeading("5. Limitations and Cautions");
  for (const l of report.limitations) addParagraph(`• ${l}`, 9.5, [51, 65, 85], 3);

  addHeading("6. Overall Conclusion");
  for (const p of report.conclusion) addParagraph(p);

  addHeading("Technical Notes & Traceability", 11, 10);
  for (const n of report.technicalNotes) {
    addParagraph(`${n.label}: ${n.value}`, 8.5, [71, 85, 105], 2);
  }

  const filename = `oasios-plain-report-${report.focus}-${formatReadableDate(report.generatedAt)}.pdf`;
  doc.save(filename);
  return { filename, pageCount: doc.getNumberOfPages() };
}
