import type { SignalItem } from "../types.ts";
import type { ReportDataPayload } from "./reportAnalytics.ts";

export type EpistemicClaimTier =
  | "fact"
  | "interpretation"
  | "hypothesis"
  | "speculation";

export interface ClaimSourceRef {
  id: string;
  label: string;
  source_name: string;
  url: string | null;
  data_origin: "verified_external" | "illustrative_seed" | "internal_record" | "benchmark";
}

export interface EpistemicClaim {
  id: string;
  tier: EpistemicClaimTier;
  statement: string;
  basis: string;
  sources: ClaimSourceRef[];
  falsification_or_caveat?: string;
}

export interface EpistemicClaimsLedger {
  mode: "brief" | "dossier";
  generated_at: string;
  claims: EpistemicClaim[];
  by_tier: Record<EpistemicClaimTier, EpistemicClaim[]>;
  traceability: {
    fact_total: number;
    fact_with_source: number;
    fact_trace_coverage_pct: number;
    untraced_fact_ids: string[];
  };
}

export const EPISTEMIC_TIER_META: Record<
  EpistemicClaimTier,
  { label: string; description: string; badgeClass: string }
> = {
  fact: {
    label: "Fact",
    description: "Directly counted or quoted from stored records or linked external sources.",
    badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
  },
  interpretation: {
    label: "Interpretation",
    description: "Analytical reading of facts and ratios (explicitly non-causal).",
    badgeClass: "bg-sky-50 text-sky-900 border-sky-200",
  },
  hypothesis: {
    label: "Hypothesis",
    description: "Testable expectation awaiting future data or prospective forecast resolution.",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
  },
  speculation: {
    label: "Speculation",
    description: "Exploratory scenario narrative, wildcard shock, or uncalibrated assumption.",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
  },
};

function signalToSourceRef(sig: SignalItem): ClaimSourceRef {
  return {
    id: sig.id,
    label: sig.title,
    source_name: sig.source_name,
    url: sig.source_url ?? null,
    data_origin:
      sig.data_origin === "illustrative_seed"
        ? "illustrative_seed"
        : "verified_external",
  };
}

/**
 * Separates report statements into facts, interpretations, hypotheses, and speculation,
 * linking every factual claim to verifiable source records for both Short Brief and Full Dossier.
 */
export function buildEpistemicClaimsLedger(options: {
  data: ReportDataPayload;
  signals?: SignalItem[];
  mode: "brief" | "dossier";
}): EpistemicClaimsLedger {
  const { data, mode } = options;
  const signals = options.signals ?? [];
  const sigById = new Map(signals.map((s) => [s.id, s]));
  const claims: EpistemicClaim[] = [];

  const summarySource: ClaimSourceRef = {
    id: `corpus_${data.provenance?.corpus_sha256?.slice(0, 8) ?? "snapshot"}`,
    label: `Workspace snapshot (${data.generated_at.slice(0, 10)})`,
    source_name: "OASIOS Observatory store",
    url: null,
    data_origin: "internal_record",
  };

  // --- FACTS ---
  claims.push({
    id: "fact-corpus-counts",
    tier: "fact",
    statement: `This snapshot contains ${data.summary.scenarios} non-controlled scenarios across ${data.summary.experiments} experiment(s) and ${data.summary.signals} pooled signals from ${data.summary.active_sources} source(s).`,
    basis: "Direct record count in the report snapshot.",
    sources: [summarySource],
  });

  claims.push({
    id: "fact-validation-ledger",
    tier: "fact",
    statement: `${data.summary.validated_scenarios} of ${data.summary.scenarios} scenarios passed automated checks after ${data.summary.total_repairs_applied} recorded repair(s); ${data.summary.rejected_scenarios} were rejected.`,
    basis: "Automated 3-stage structural/semantic/consistency validator log.",
    sources: [summarySource],
  });

  const externalSignals = signals
    .filter((s) => Boolean(s.source_url) && s.data_origin !== "illustrative_seed")
    .sort((a, b) => b.relevance_score * b.confidence_score - a.relevance_score * a.confidence_score);
  const topSignalLimit = mode === "brief" ? 3 : 8;
  for (const sig of externalSignals.slice(0, topSignalLimit)) {
    claims.push({
      id: `fact-sig-${sig.id}`,
      tier: "fact",
      statement: `Collected signal "${sig.title}" from ${sig.source_name} (classification: ${sig.classification.replaceAll("_", " ")}, relevance ${sig.relevance_score.toFixed(2)}, confidence ${sig.confidence_score.toFixed(2)}).`,
      basis: "Ingested external signal record with URL provenance.",
      sources: [signalToSourceRef(sig)],
    });
  }

  if (mode === "dossier" && data.signal_analysis.classifier_benchmark) {
    const bm = data.signal_analysis.classifier_benchmark;
    claims.push({
      id: "fact-classifier-benchmark",
      tier: "fact",
      statement: `On the ${bm.total_cases}-item classification benchmark (${bm.benchmark_name}), the rule classifier scored ${bm.macro_f1_pct.toFixed(1)}% Macro F1.`,
      basis: "Stored offline benchmark evaluation output.",
      sources: [
        {
          id: `benchmark_${bm.benchmark_name}`,
          label: `${bm.benchmark_name} (n=${bm.total_cases})`,
          source_name: "OASIOS benchmark ledger",
          url: null,
          data_origin: "benchmark",
        },
      ],
    });
  }

  // --- INTERPRETATIONS ---
  const gate = data.diagnostic_gate;
  const nEff = data.summary.n_eff_total ?? gate?.metrics.batch_n_eff ?? data.summary.scenarios;
  claims.push({
    id: "interp-diversity",
    tier: "interpretation",
    statement: `Once near-duplicate profiles are discounted, the ${data.summary.scenarios} scenarios behave like roughly ${nEff.toFixed(1)} distinct futures (effective sample size).`,
    basis: "Derived diversity ratio; describes internal spread, not likelihood of real-world outcomes.",
    sources: [summarySource],
    falsification_or_caveat: "Adding scenarios with distinct parameter settings raises n_eff; cloning existing ones lowers the ratio.",
  });

  const topCorr = data.scenario_analysis.correlation_matrix.top_pairs[0];
  if (topCorr) {
    claims.push({
      id: "interp-top-corr",
      tier: "interpretation",
      statement: `${topCorr.dim_a.replaceAll("_", " ")} and ${topCorr.dim_b.replaceAll("_", " ")} co-vary at r = ${topCorr.r.toFixed(2)} across saved scenarios.`,
      basis: "Sample Pearson correlation inside the scenario pool (non-causal).",
      sources: [summarySource],
      falsification_or_caveat: "Reflects generator coupling and sampling priors rather than real-world causation.",
    });
  }

  if (mode === "dossier" && gate?.metrics.top1_provenance_capture_pct !== undefined) {
    const top1Sig = gate.metrics.top1_signal_id ? sigById.get(gate.metrics.top1_signal_id) : undefined;
    claims.push({
      id: "interp-provenance-capture",
      tier: "interpretation",
      statement: `The single most-referenced signal accounts for ${gate.metrics.top1_provenance_capture_pct.toFixed(1)}% of evidence-based provenance links (threshold cap: ${gate.thresholds.top1_provenance_capture_max_pct}%).`,
      basis: "Provenance concentration reading across grounded scenarios.",
      sources: top1Sig ? [signalToSourceRef(top1Sig)] : [summarySource],
    });
  }

  // --- HYPOTHESES ---
  const horizonRow = data.scenario_analysis.parameter_comparison.find((p) => p.key === "horizon_years");
  if (horizonRow && data.scenario_analysis.evidence_count > 0 && data.scenario_analysis.speculative_count > 0) {
    const diff = horizonRow.evidence_based.mean - horizonRow.speculative.mean;
    claims.push({
      id: "hyp-horizon-shift",
      tier: "hypothesis",
      statement: `Current evidence cues suggest a ${diff < 0 ? "shorter" : diff > 0 ? "longer" : "similar"} AI emergence horizon (${horizonRow.evidence_based.mean.toFixed(1)}y vs ${horizonRow.speculative.mean.toFixed(1)}y speculative baseline).`,
      basis: "Heuristic log-odds shift relative to neutral priors.",
      sources: [summarySource],
      falsification_or_caveat: "Test by resolving pre-registered prospective forecasts and sweeping heuristic gains by ±25%/±50%.",
    });
  }

  const prospResolved = data.external_validity?.prospective_resolved_count ?? 0;
  claims.push({
    id: "hyp-calibration-readiness",
    tier: "hypothesis",
    statement:
      prospResolved >= 10
        ? `Prospective calibration tracking (${prospResolved} resolved forecasts) may reveal systematic over- or under-confidence.`
        : `Calibration accuracy cannot yet be evaluated (${prospResolved} of 10 minimum prospective forecasts resolved).`,
    basis: "External validity scorecard count.",
    sources: [summarySource],
    falsification_or_caveat: "Requires resolving pre-registered forecasts against primary external sources after target dates.",
  });

  // --- SPECULATION ---
  const exemplarCount = mode === "brief" ? 1 : 3;
  const exemplars = data.exemplar_scenarios.slice(0, exemplarCount);
  if (exemplars.length > 0) {
    for (const ex of exemplars) {
      claims.push({
        id: `spec-scenario-${ex.id}`,
        tier: "speculation",
        statement: `Exploratory scenario "${ex.title}" (${ex.generation_method.replaceAll("_", " ")}): ${ex.summary}`,
        basis: "Generated synthetic narrative exploring one region of the 30-parameter possibility space.",
        sources: ex.linked_signals.slice(0, 2).map((ls) => {
          const matched = sigById.get(ls.signal_id);
          return {
            id: ls.signal_id,
            label: ls.title,
            source_name: matched?.source_name ?? "Linked pool signal",
            url: matched?.source_url ?? null,
            data_origin: matched?.data_origin ?? "internal_record",
          };
        }),
        falsification_or_caveat: "Not a prediction or calibrated probability statement.",
      });
    }
  } else {
    claims.push({
      id: "spec-no-exemplars",
      tier: "speculation",
      statement: "Generated scenario narratives and wildcard shocks remain exploratory possibilities rather than predictions.",
      basis: "General modeling boundary.",
      sources: [summarySource],
    });
  }

  const byTier: Record<EpistemicClaimTier, EpistemicClaim[]> = {
    fact: [],
    interpretation: [],
    hypothesis: [],
    speculation: [],
  };
  for (const c of claims) byTier[c.tier].push(c);

  const factsWithSource = byTier.fact.filter((f) => f.sources.length > 0);
  const untracedIds = byTier.fact.filter((f) => f.sources.length === 0).map((f) => f.id);
  const coveragePct =
    byTier.fact.length === 0
      ? 100
      : Math.round((factsWithSource.length / byTier.fact.length) * 1000) / 10;

  return {
    mode,
    generated_at: data.generated_at,
    claims,
    by_tier: byTier,
    traceability: {
      fact_total: byTier.fact.length,
      fact_with_source: factsWithSource.length,
      fact_trace_coverage_pct: coveragePct,
      untraced_fact_ids: untracedIds,
    },
  };
}

export function renderEpistemicClaimsMarkdown(ledger: EpistemicClaimsLedger): string {
  const lines: string[] = [
    `## Epistemic Claim Ledger (${ledger.mode === "brief" ? "Short Brief" : "Full Dossier"})`,
    `Source traceability: **${ledger.traceability.fact_with_source}/${ledger.traceability.fact_total}** factual claims linked to a source (${ledger.traceability.fact_trace_coverage_pct}%).`,
    "",
  ];
  for (const tier of ["fact", "interpretation", "hypothesis", "speculation"] as const) {
    const meta = EPISTEMIC_TIER_META[tier];
    const list = ledger.by_tier[tier];
    lines.push(`### ${meta.label} (${list.length})`, `_${meta.description}_`, "");
    for (const c of list) {
      const refs = c.sources
        .map((s) => (s.url ? `[${s.source_name}: ${s.label}](${s.url})` : `${s.source_name}: ${s.label}`))
        .join("; ");
      lines.push(`- ${c.statement}${refs ? ` — _Sources:_ ${refs}` : ""}`);
      if (c.falsification_or_caveat) {
        lines.push(`  - _Caveat / test:_ ${c.falsification_or_caveat}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}
