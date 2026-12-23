import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AnalysisSuiteData, SignalItem } from "../types";
import {
  buildClusterSyndicationView,
  buildSignalSizeScale,
  computeDirectionalPolaritySummary,
  computeSignalPhaseSpaceLayout,
  computeSourceIndependenceMatrix,
  DEFAULT_SIGNAL_PHASE_SPACE_FILTER,
  enrichSignalsForPhaseSpace,
  extractResidualTriageItems,
  extractSignalDimensionValue,
  filterSignalPhaseSpaceData,
  SIGNAL_DIMENSION_CATALOG,
} from "../utils/signalPhaseSpaceCatalog.ts";

function makeSignal(overrides: Partial<SignalItem> & { id: string }): SignalItem {
  return {
    id: overrides.id,
    title: overrides.title ?? `Signal ${overrides.id}`,
    description: overrides.description ?? null,
    source_name: overrides.source_name ?? "nature",
    source_url: overrides.source_url ?? "https://example.org/signal",
    publication_date: overrides.publication_date ?? "2026-12-10",
    collection_date: overrides.collection_date ?? "2026-12-11",
    signal_type: overrides.signal_type ?? "article",
    classification: overrides.classification ?? "ai_capability",
    classifications: overrides.classifications,
    domain_scores: overrides.domain_scores,
    relevance_score: overrides.relevance_score ?? 0.75,
    confidence_score: overrides.confidence_score ?? 0.8,
    content: overrides.content ?? "Synthetic foresight signal.",
    direction_profile: overrides.direction_profile,
    event_cluster_id: overrides.event_cluster_id,
    source_multiplicity: overrides.source_multiplicity,
    metadata: overrides.metadata ?? {},
  };
}

describe("signalPhaseSpaceCatalog", () => {
  it("enumerates all 8 required continuous and derived signal dimensions", () => {
    const keys = SIGNAL_DIMENSION_CATALOG.map((d) => d.key);
    assert.deepEqual(keys, [
      "relevance_score",
      "confidence_score",
      "signal_age_days",
      "source_review_weight",
      "directional_polarity_magnitude",
      "dimension_impact_spread",
      "linked_scenario_count",
      "event_cluster_multiplicity",
    ]);
  });

  it("enriches signals deterministically with age, governance weights, direction stats, links, and cluster multiplicity", () => {
    const signals: SignalItem[] = [
      makeSignal({
        id: "sig_1",
        source_name: "nature",
        publication_date: "2026-12-11",
        relevance_score: 0.9,
        confidence_score: 0.85,
        event_cluster_id: "cl_1",
        direction_profile: {
          overall_polarity: "positive",
          rationale: "Strong capability progress.",
          extracted_at_version: "v1",
          dimensions: {
            alignment_maturity: {
              dimension: "alignment_maturity",
              section: "alignment_and_control",
              direction: "positive",
              strength: 0.8,
              rationale: "New formal check.",
              matched_cues: ["verification"],
            },
            deception_risk: {
              dimension: "deception_risk",
              section: "alignment_and_control",
              direction: "negative",
              strength: 0.4,
              rationale: "Lower deception signal.",
              matched_cues: ["honesty"],
            },
            neutral_dim: {
              dimension: "horizon_years",
              section: "ai_capability_progression",
              direction: "neutral",
              strength: 0.2,
              rationale: "No shift.",
              matched_cues: [],
            },
          },
        },
      }),
      makeSignal({
        id: "sig_2",
        source_name: "github",
        publication_date: "2026-12-01",
        event_cluster_id: "cl_1",
        classification: "general_weak_signal",
      }),
    ];

    const analysisStub = {
      source_governance: {
        total_sources: 2,
        independence_group_count: 2,
        reviewed_or_editorial_signals: 1,
        preprint_or_community_signals: 0,
        vendor_disclosure_signals: 0,
        unverified_or_crowd_signals: 1,
        sources: [
          {
            source_name: "nature",
            display_name: "Nature",
            count: 1,
            share_pct: 50,
            mean_relevance: 0.9,
            license_terms: "CC",
            review_status: "peer_reviewed_journal",
            independence_group: "nature_group",
            editorial_note: "",
          },
          {
            source_name: "github",
            display_name: "GitHub",
            count: 1,
            share_pct: 50,
            mean_relevance: 0.75,
            license_terms: "MIT",
            review_status: "unreviewed_code_artifact",
            independence_group: "github_group",
            editorial_note: "",
          },
        ],
      },
      scatter_points: [
        {
          id: "sig_1",
          title: "Signal sig_1",
          source_name: "nature",
          classification: "ai_capability",
          relevance_score: 0.9,
          confidence_score: 0.85,
          publication_date: "2026-12-11",
          linked_scenarios: 3,
          linked_scenario_ids: ["sc_a", "sc_b", "sc_c"],
        },
      ],
    } as unknown as AnalysisSuiteData["signal_analysis"];

    const enriched = enrichSignalsForPhaseSpace({
      signals,
      signalAnalysis: analysisStub,
      referenceDateIso: "2026-12-21",
    });

    const d1 = enriched.find((d) => d.id === "sig_1")!;
    const d2 = enriched.find((d) => d.id === "sig_2")!;

    assert.equal(extractSignalDimensionValue(d1, "signal_age_days"), 10);
    assert.equal(extractSignalDimensionValue(d1, "source_review_weight"), 1.05);
    assert.equal(extractSignalDimensionValue(d1, "directional_polarity_magnitude"), 0.6); // mean(0.8, 0.4)
    assert.equal(extractSignalDimensionValue(d1, "dimension_impact_spread"), 2);
    assert.equal(extractSignalDimensionValue(d1, "linked_scenario_count"), 3);
    assert.equal(extractSignalDimensionValue(d1, "event_cluster_multiplicity"), 2);
    assert.deepEqual(d1.linked_scenario_ids, ["sc_a", "sc_b", "sc_c"]);

    assert.equal(extractSignalDimensionValue(d2, "signal_age_days"), 20);
    assert.equal(extractSignalDimensionValue(d2, "source_review_weight"), 0.45);
    assert.equal(d2.is_unverified, true);
  });

  it("maps coordinates, bubble sizes, and color legends deterministically within plot bounds", () => {
    const signals = [
      makeSignal({ id: "a", relevance_score: 0, confidence_score: 0, source_multiplicity: 1 }),
      makeSignal({ id: "b", relevance_score: 1, confidence_score: 1, source_multiplicity: 5 }),
      makeSignal({ id: "c", relevance_score: 0.5, confidence_score: 0.5, source_multiplicity: 3, classification: "alignment_and_safety" }),
    ];
    const data = enrichSignalsForPhaseSpace({
      signals,
      referenceDateIso: "2026-12-21",
    });

    const scale = buildSignalSizeScale(data, "event_cluster_multiplicity");
    assert.equal(scale.minVal, 1);
    assert.equal(scale.maxVal, 5);
    assert.ok(scale.radiusFor(data[1]) > scale.radiusFor(data[0]));

    const layout = computeSignalPhaseSpaceLayout(data, {
      xKey: "confidence_score",
      yKey: "relevance_score",
      sizeKey: "event_cluster_multiplicity",
      colorBy: "classification",
      width: 600,
      height: 300,
      padL: 50,
      padR: 20,
      padT: 20,
      padB: 40,
    });

    const ptA = layout.points.find((p) => p.datum.id === "a")!;
    const ptB = layout.points.find((p) => p.datum.id === "b")!;
    assert.equal(ptA.cx, 50); // min X
    assert.equal(ptA.cy, 260); // min Y (bottom of plot)
    assert.equal(ptB.cx, 580); // max X
    assert.equal(ptB.cy, 20); // max Y (top of plot)
    assert.equal(layout.colorLegend.length, 2);
    assert.equal(layout.xTicks.length, 5);
    assert.equal(layout.yTicks.length, 5);
  });

  it("filters by residual, unverified, linked-only, min relevance/confidence, and date range", () => {
    const signals = [
      makeSignal({ id: "keep", source_name: "nature", publication_date: "2026-12-15", relevance_score: 0.85, confidence_score: 0.8 }),
      makeSignal({ id: "res", source_name: "nature", publication_date: "2026-12-15", classification: "general_weak_signal", relevance_score: 0.85, confidence_score: 0.8 }),
      makeSignal({ id: "unv", source_name: "github", publication_date: "2026-12-15", relevance_score: 0.85, confidence_score: 0.8 }),
      makeSignal({ id: "old", source_name: "nature", publication_date: "2026-10-01", relevance_score: 0.85, confidence_score: 0.8 }),
      makeSignal({ id: "low", source_name: "nature", publication_date: "2026-12-15", relevance_score: 0.3, confidence_score: 0.8 }),
    ];
    const analysisStub = {
      scatter_points: [{ id: "keep", linked_scenarios: 2 }],
    } as unknown as AnalysisSuiteData["signal_analysis"];
    const data = enrichSignalsForPhaseSpace({
      signals,
      signalAnalysis: analysisStub,
      referenceDateIso: "2026-12-21",
    });

    const filtered = filterSignalPhaseSpaceData(data, {
      ...DEFAULT_SIGNAL_PHASE_SPACE_FILTER,
      excludeResidual: true,
      excludeUnverified: true,
      linkedOnly: true,
      minRelevance: 0.6,
      minConfidence: 0.6,
      dateFrom: "2026-12-01",
      dateTo: "2026-12-21",
    });
    assert.deepEqual(
      filtered.map((d) => d.id),
      ["keep"]
    );
  });

  it("computes source-independence matrix, directional polarity summary, clusters, and residual triage", () => {
    const signals = [
      ...Array.from({ length: 5 }, (_, i) =>
        makeSignal({
          id: `gh_${i}`,
          source_name: "github",
          classification: "ai_capability",
          event_cluster_id: i < 2 ? "shared_cluster" : undefined,
          direction_profile: {
            overall_polarity: "positive",
            rationale: "Upward push.",
            extracted_at_version: "v1",
            dimensions: {
              alignment_maturity: {
                dimension: "alignment_maturity",
                section: "alignment_and_control",
                direction: "positive",
                strength: 0.8,
                rationale: "",
                matched_cues: [],
              },
            },
          },
        })
      ),
      makeSignal({
        id: "res_near",
        source_name: "nature",
        classification: "general_weak_signal",
        relevance_score: 0.46,
        domain_scores: { ai_capability: 0.31 },
        metadata: { relevance_breakdown: { keyword_score: 0.3, domain_score: 0.2, completeness_score: 0.5, matched_keywords: ["agent", "model"] } },
      }),
      makeSignal({
        id: "res_low",
        source_name: "nature",
        classification: "general_weak_signal",
        relevance_score: 0.12,
      }),
    ];

    const data = enrichSignalsForPhaseSpace({
      signals,
      referenceDateIso: "2026-12-21",
    });

    const matrix = computeSourceIndependenceMatrix(data);
    const ghRow = matrix.find((r) => r.source_name === "github")!;
    assert.equal(ghRow.count, 5);
    assert.equal(ghRow.over_represented_unverified, true);

    const polarity = computeDirectionalPolaritySummary(data);
    assert.equal(polarity[0].dimension, "alignment_maturity");
    assert.equal(polarity[0].positive_count, 5);
    assert.equal(polarity[0].mean_signed_strength, 0.8);

    const clusters = buildClusterSyndicationView(data);
    assert.equal(clusters.multi_source_clusters.length, 1);
    assert.equal(clusters.singleton_count, 5);

    const triage = extractResidualTriageItems(data);
    assert.equal(triage.length, 2);
    assert.equal(triage[0].datum.id, "res_near");
    assert.equal(triage[0].gate_proximity_band, "near_gate");
    assert.equal(triage[0].top_domain_candidate?.domain, "ai_capability");
    assert.equal(triage[1].gate_proximity_band, "low");
  });
});
