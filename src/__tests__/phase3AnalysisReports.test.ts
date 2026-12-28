import assert from "node:assert/strict";
import test from "node:test";
import type { SignalItem } from "../types.ts";
import {
  buildEpistemicClaimsLedger,
  renderEpistemicClaimsMarkdown,
} from "../utils/epistemicReportClaims.ts";
import {
  buildEvidenceSnapshot,
  diffEvidenceSnapshots,
  loadSavedEvidenceSnapshots,
  saveEvidenceSnapshot,
} from "../utils/evidenceSnapshotDiff.ts";
import type { ReportDataPayload } from "../utils/reportAnalytics.ts";
import {
  assessRobustFindings,
  classifyFindingTier,
} from "../utils/robustFindings.ts";

function makeSignal(overrides: Partial<SignalItem> = {}): SignalItem {
  return {
    id: overrides.id ?? "sig-1",
    title: overrides.title ?? "Verified compute governance paper",
    description: overrides.description ?? null,
    source_name: overrides.source_name ?? "NIST",
    source_url: overrides.source_url ?? "https://example.org/nist-report",
    publication_date: overrides.publication_date ?? "2026-12-01",
    signal_type: overrides.signal_type ?? "report",
    classification: overrides.classification ?? "governance_and_policy",
    relevance_score: overrides.relevance_score ?? 0.85,
    confidence_score: overrides.confidence_score ?? 0.9,
    content: overrides.content ?? "Enforcement capacity expanded.",
    data_origin: overrides.data_origin ?? "verified_external",
    direction_status: overrides.direction_status ?? "human_confirmed",
    metadata: overrides.metadata ?? {},
    ...overrides,
  };
}

function makeMinimalReportData(): ReportDataPayload {
  const stat = (mean: number) => ({
    count: 10,
    mean,
    sd: 0.08,
    min: mean - 0.1,
    q1: mean - 0.04,
    median: mean,
    q3: mean + 0.04,
    max: mean + 0.1,
  });

  return {
    generated_at: "2026-12-28T00:00:00.000Z",
    provenance: {
      corpus_sha256: "b".repeat(64),
    } as ReportDataPayload["provenance"],
    summary: {
      experiments: 2,
      parameter_sets: 20,
      scenarios: 20,
      n_eff_total: 14.2,
      validated_scenarios: 19,
      rejected_scenarios: 1,
      validation_pass_rate: 95,
      post_repair_pass_rate: 95,
      signals: 12,
      active_sources: 4,
      high_impact_signals: 5,
      provenance_links: 24,
      distinct_regimes: 4,
      validated_trends: 2,
      total_repairs_applied: 3,
      calibration_runs: 0,
    },
    signal_analysis: {
      summary: {
        total_signals: 12,
        high_impact_count: 5,
        active_sources: 4,
        mean_relevance: 0.72,
        mean_confidence: 0.78,
        evidence_linked_count: 8,
      },
      classifier_benchmark: {
        benchmark_name: "eval-v1",
        total_cases: 188,
        macro_f1_pct: 71.5,
      } as NonNullable<ReportDataPayload["signal_analysis"]["classifier_benchmark"]>,
    } as ReportDataPayload["signal_analysis"],
    scenario_analysis: {
      speculative_count: 10,
      evidence_count: 10,
      genetic_count: 0,
      multi_asi_count: 0,
      parameter_comparison: [
        {
          key: "alignment_maturity",
          label: "Alignment maturity",
          unit: "0-1",
          normalized: true,
          all: stat(0.62),
          speculative: stat(0.6),
          evidence_based: stat(0.64),
        },
        {
          key: "deception_risk",
          label: "Deception risk",
          unit: "0-1",
          normalized: true,
          all: stat(0.48),
          speculative: stat(0.35),
          evidence_based: stat(0.61),
        },
        {
          key: "horizon_years",
          label: "Horizon",
          unit: "yrs",
          normalized: false,
          all: stat(10),
          speculative: stat(12),
          evidence_based: stat(8),
        },
      ],
      correlation_matrix: {
        dimensions: ["alignment_maturity", "deception_risk"],
        matrix: [
          [1, -0.52],
          [-0.52, 1],
        ],
        top_pairs: [
          { dim_a: "alignment_maturity", dim_b: "deception_risk", r: -0.52 },
        ],
      },
    } as unknown as ReportDataPayload["scenario_analysis"],
    exemplar_scenarios: [
      {
        id: "sc-1",
        title: "Regional Compute Accord",
        summary: "Exploratory treaty equilibrium under moderate autonomy.",
        generation_method: "evidence_based",
        linked_signals: [
          {
            signal_id: "sig-ext-1",
            title: "New compute verification memo",
            classification: "governance_and_policy",
            relevance_score: 0.9,
            relationship_description: "Supports enforcement assumption",
          },
        ],
      } as unknown as ReportDataPayload["exemplar_scenarios"][number],
    ],
    external_validity: {
      prospective_resolved_count: 0,
    } as ReportDataPayload["external_validity"],
  } as ReportDataPayload;
}

test("evidence snapshot diff attributes parameter shifts to added, removed, and modified signals", () => {
  const s1 = makeSignal({
    id: "sig-base",
    title: "Baseline licensing rule",
    direction_profile: {
      overall_polarity: "positive",
      rationale: "Strengthens oversight",
      extracted_at_version: "rule-multilabel-v2.1",
      dimensions: {
        "governance_regime.enforcement_capacity": {
          dimension: "enforcement_capacity",
          section: "governance_regime",
          direction: "positive",
          strength: 0.6,
          rationale: "Creates licensing enforcement unit",
          matched_cues: ["licensing"],
        },
      },
    },
  });

  const s2Added = makeSignal({
    id: "sig-new",
    title: "Audit breakdown notice",
    source_name: "Independent Review",
    source_url: "https://example.org/audit-breakdown",
    direction_profile: {
      overall_polarity: "negative",
      rationale: "Weakens enforcement capacity",
      extracted_at_version: "rule-multilabel-v2.1",
      dimensions: {
        "governance_regime.enforcement_capacity": {
          dimension: "enforcement_capacity",
          section: "governance_regime",
          direction: "negative",
          strength: 0.8,
          rationale: "Regulator funding halted",
          matched_cues: ["halted"],
        },
      },
    },
  });

  const baseline = buildEvidenceSnapshot({
    id: "snap-1",
    label: "Baseline",
    signals: [s1],
    recordedAt: "2026-12-01T00:00:00.000Z",
  });
  const current = buildEvidenceSnapshot({
    id: "snap-2",
    label: "After update",
    signals: [s1, s2Added],
    recordedAt: "2026-12-15T00:00:00.000Z",
  });

  const diff = diffEvidenceSnapshots(baseline, current);
  assert.equal(diff.summary.added_count, 1);
  assert.equal(diff.summary.removed_count, 0);
  assert.equal(diff.summary.changed_parameter_count, 1);
  assert.equal(diff.summary.attributed_parameter_count, 1);
  assert.equal(diff.unattributed_shift_count, 0);

  const shift = diff.parameter_shifts[0];
  assert.equal(shift.path, "governance_regime.enforcement_capacity");
  assert.equal(shift.shift_direction, "decreased");
  assert.equal(shift.attributions[0].signal_id, "sig-new");
  assert.equal(shift.attributions[0].alignment_with_shift, "supports_shift");

  // Unattributed shift check when parameterValues changed directly with identical signals
  const manualCurrent = buildEvidenceSnapshot({
    id: "snap-3",
    label: "Manual override",
    signals: [s1],
    parameterValues: { "ai_capability_progression.horizon_years": 9 },
    recordedAt: "2026-12-20T00:00:00.000Z",
  });
  const manualDiff = diffEvidenceSnapshots(baseline, manualCurrent);
  assert.ok(manualDiff.unattributed_shift_count >= 1);

  // Storage round-trip using isolated in-memory store
  const store = new Map<string, string>();
  const memStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  saveEvidenceSnapshot(baseline, memStorage);
  saveEvidenceSnapshot(current, memStorage);
  const loaded = loadSavedEvidenceSnapshots(memStorage);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].id, "snap-2");
});

test("robust findings classifier distinguishes robust, conditionally robust, sensitive, and untested conclusions", () => {
  assert.equal(
    classifyFindingTier([
      { axis: "seed", label: "Seed", status: "holds", evidence: "ok" },
      { axis: "gain", label: "Gain", status: "holds", evidence: "ok" },
      { axis: "generation_method", label: "Method", status: "holds", evidence: "ok" },
    ]).tier,
    "robust",
  );
  assert.equal(
    classifyFindingTier([
      { axis: "seed", label: "Seed", status: "holds", evidence: "ok" },
      { axis: "gain", label: "Gain", status: "untested", evidence: "missing" },
      { axis: "generation_method", label: "Method", status: "holds", evidence: "ok" },
    ]).tier,
    "conditionally_robust",
  );
  assert.equal(
    classifyFindingTier([
      { axis: "seed", label: "Seed", status: "holds", evidence: "ok" },
      { axis: "gain", label: "Gain", status: "flips", evidence: "changed sign" },
      { axis: "generation_method", label: "Method", status: "holds", evidence: "ok" },
    ]).tier,
    "sensitive",
  );

  const report = makeMinimalReportData();
  const findings = assessRobustFindings({
    report,
    seedStabilityOverride: { holds: true, evidence: "Stable across 10 seeds." },
    gainStabilityByMetric: {
      alignment_maturity: { holds: true, evidence: "Held under ±50% gain sweep." },
    },
  });

  const align = findings.find((f) => f.id === "alignment_midpoint")!;
  assert.equal(align.tier, "robust");

  // Deception diverges across speculative (0.35) vs evidence_based (0.61) -> sensitive
  const decep = findings.find((f) => f.id === "deception_level")!;
  assert.equal(decep.tier, "sensitive");
});

test("epistemic report claim ledger separates all four tiers and links 100% of facts to sources in brief and dossier", () => {
  const data = makeMinimalReportData();
  const signals = [
    makeSignal({
      id: "sig-ext-1",
      title: "New compute verification memo",
      source_name: "OECD",
      source_url: "https://example.org/oecd-memo",
      data_origin: "verified_external",
    }),
    makeSignal({
      id: "sig-seed-1",
      title: "Illustrative example signal",
      source_name: "Seed",
      source_url: "https://example.org/seed",
      data_origin: "illustrative_seed",
    }),
  ];

  for (const mode of ["brief", "dossier"] as const) {
    const ledger = buildEpistemicClaimsLedger({ data, signals, mode });
    assert.ok(ledger.by_tier.fact.length >= 2);
    assert.ok(ledger.by_tier.interpretation.length >= 1);
    assert.ok(ledger.by_tier.hypothesis.length >= 1);
    assert.ok(ledger.by_tier.speculation.length >= 1);
    assert.equal(ledger.traceability.fact_trace_coverage_pct, 100);
    assert.deepEqual(ledger.traceability.untraced_fact_ids, []);

    // Illustrative seed records should not be promoted as external signal facts
    assert.ok(!ledger.by_tier.fact.some((c) => c.id === "fact-sig-sig-seed-1"));
    assert.ok(ledger.by_tier.fact.some((c) => c.id === "fact-sig-sig-ext-1"));

    const md = renderEpistemicClaimsMarkdown(ledger);
    assert.ok(md.includes("### Fact"));
    assert.ok(md.includes("### Interpretation"));
    assert.ok(md.includes("### Hypothesis"));
    assert.ok(md.includes("### Speculation"));
    assert.ok(md.includes("https://example.org/oecd-memo"));
  }
});
