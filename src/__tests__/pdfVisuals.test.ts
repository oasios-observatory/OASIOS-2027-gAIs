import assert from "node:assert/strict";
import test from "node:test";
import { jsPDF } from "jspdf";
import { drawScenarioFingerprintPdf } from "../utils/pdfSections/fingerprintPdf.ts";
import { drawMultiAsiTopologyDiagram } from "../utils/pdfSections/multiAsiTopologyPdf.ts";
import { drawPossibilityMapPdf } from "../utils/pdfSections/possibilityMapPdf.ts";
import {
  drawTrajectoryAndUncertaintySection,
  type PdfSectionCursor,
  type PdfSectionHelpers,
} from "../utils/pdfSections/trajectoryUncertaintyPdf.ts";
import { extras, resolveReportPreset } from "../utils/reportPresets.ts";
import type { MultiAsiComposition, ScenarioItem } from "../types.ts";

function makeHarness(): { c: PdfSectionCursor; h: PdfSectionHelpers } {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const c: PdfSectionCursor = {
    doc,
    y: 20,
    pageWidth: 210,
    pageHeight: 297,
    margin: 16,
    contentWidth: 178,
    bottomLimit: 280,
  };
  const h: PdfSectionHelpers = {
    pdfSafe: (v) => String(v ?? ""),
    ensureSpace: (cur, needed) => {
      if (cur.y + needed > cur.bottomLimit) {
        cur.doc.addPage();
        cur.y = 20;
      }
    },
    formatReadableToken: (v) => v.replaceAll("_", " "),
    drawSectionHeading: (cur, idx, title) => {
      cur.doc.text(`${idx} ${title}`, cur.margin, cur.y);
      cur.y += 8;
    },
    drawKpiRow: (cur) => {
      cur.y += 12;
    },
    drawExplanationBox: (cur, label, body) => {
      cur.doc.text(`${label}: ${body}`, cur.margin, cur.y);
      cur.y += 10;
    },
    drawTable: (cur, caption) => {
      cur.doc.text(caption, cur.margin, cur.y);
      cur.y += 14;
    },
  };
  return { c, h };
}

function makeScenario(id: string, method: ScenarioItem["generation_method"], horizon = 12): ScenarioItem {
  return {
    id,
    experiment_id: "exp_1",
    parameter_set_id: "ps_1",
    title: `Scenario ${id}`,
    generation_method: method,
    status: "validated",
    model_name: "oasios-deterministic-template-v2",
    prompt_version: "v2",
    random_seed: 1,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    structured_data: {
      ai_capability_progression: {
        pace: "steady",
        recursive_self_improvement_rate: 0.4,
        horizon_years: horizon,
      },
      technological_development: {
        compute_scaling: "linear",
        algorithmic_efficiency_gain: 0.5,
        hardware_bottleneck: "none",
      },
      ai_architecture: {
        paradigm: "hybrid_collective",
        agentic_autonomy: 0.5,
        interpretability_level: 0.5,
      },
      economic_transformation: {
        automation_displacement: 0.4,
        productivity_multiplier: 3,
        distribution_model: "public_compute_dividends",
      },
      governance_regime: {
        regulatory_model: "national_licensing",
        enforcement_capacity: 0.6,
        international_coordination: "bilateral",
      },
      alignment_and_control: {
        alignment_maturity: 0.4,
        corrigibility: "conditionally_stable",
        deception_risk: 0.3,
      },
      geopolitical_competition: {
        race_intensity: 0.5,
        polarity: "multipolar",
        espionage_and_proliferation: "moderate_leakage",
      },
      human_ai_relationship: {
        integration_mode: "cognitive_augmentation",
        human_agency_preservation: 0.6,
        societal_trust: 0.5,
      },
      technological_concentration: {
        market_structure: "oligopoly",
        open_source_viability: 0.4,
        frontier_actor_count: 5,
      },
      asi_emergence: {
        emergence_mode: "distributed_collective_intelligence",
        takeoff_speed: "moderate_years",
        strategic_decisiveness: 0.7,
      },
    },
    assembled_data: {
      scenario: {
        title: `Scenario ${id}`,
        target_horizon_years: horizon,
        executive_summary: "Summary",
        regime_tags: ["balanced"],
      },
      trajectory: {
        schema_version: "traj-v1.0",
        start_year: 2026,
        horizon_years: horizon,
        end_year: 2026 + horizon,
        transition_regime: "s_curve_diffusion",
        peak_flashpoint_risk: 0.62,
        peak_flashpoint_year: 2032,
        max_alignment_lag: 0.28,
        phases: [
          {
            phase_id: "baseline",
            label: "Baseline",
            year: 2026,
            years_from_start: 0,
            ai_capability_index: { value: 0.2, low: 0.15, high: 0.25 },
            alignment_maturity: { value: 0.4, low: 0.3, high: 0.5 },
            governance_enforcement: { value: 0.5, low: 0.4, high: 0.6 },
            flashpoint_risk: { value: 0.25, low: 0.18, high: 0.33 },
            human_agency: { value: 0.7, low: 0.6, high: 0.8 },
            dominant_driver: "baseline",
          },
          {
            phase_id: "catalyst",
            label: "Catalyst",
            year: 2029,
            years_from_start: 3,
            ai_capability_index: { value: 0.4, low: 0.3, high: 0.5 },
            alignment_maturity: { value: 0.4, low: 0.3, high: 0.5 },
            governance_enforcement: { value: 0.5, low: 0.4, high: 0.6 },
            flashpoint_risk: { value: 0.45, low: 0.34, high: 0.56 },
            human_agency: { value: 0.6, low: 0.5, high: 0.7 },
            dominant_driver: "catalyst",
          },
          {
            phase_id: "inflection_point",
            label: "Inflection",
            year: 2032,
            years_from_start: 6,
            ai_capability_index: { value: 0.7, low: 0.6, high: 0.8 },
            alignment_maturity: { value: 0.4, low: 0.3, high: 0.5 },
            governance_enforcement: { value: 0.5, low: 0.4, high: 0.6 },
            flashpoint_risk: { value: 0.62, low: 0.5, high: 0.74 },
            human_agency: { value: 0.5, low: 0.4, high: 0.6 },
            dominant_driver: "inflection",
          },
        ],
        inflection_events: [],
        causal_links: [],
      },
      uncertainty_quantification: {
        schema_version: "uq-v1.0",
        overall_confidence: 0.6,
        epistemic_uncertainty: 0.3,
        aleatoric_uncertainty: 0.1,
        mean_interval_width: 0.2,
        empirical_coverage_ratio: 0.5,
        dimensions: [],
      },
    },
  } as unknown as ScenarioItem;
}

test("PDF vector fingerprint renders populated and unavailable scenarios without error", () => {
  const { c } = makeHarness();
  drawScenarioFingerprintPdf(c.doc, makeScenario("fp1", "evidence_based", 20), 20, 20, 18);
  drawScenarioFingerprintPdf(c.doc, { structured_data: {} }, 50, 20, 18);
  const bytes = c.doc.output("arraybuffer");
  assert.ok(bytes.byteLength > 1000);
});

test("PDF Multi-ASI topology diagram draws nodes, directed edges, and legend cleanly", () => {
  const { c, h } = makeHarness();
  const topology = {
    ecosystem_regime: "multipolar_detente",
    asi_instances: [
      { id: "a1", codename: "Alpha", sponsor_name: "Lab A", origin_type: "engineered", substrate: "silicon" },
      { id: "a2", codename: "Beta", sponsor_name: "Lab B", origin_type: "emergent", substrate: "photonic" },
      { id: "a3", codename: "Gamma", sponsor_name: "Gov C", origin_type: "forked", substrate: "silicon" },
    ],
    interaction_edges: [
      { source_asi_id: "a1", target_asi_id: "a2", relation_type: "cooperation", coupling_strength: 0.7, trust_level: 0.6, mechanism: "protocol" },
      { source_asi_id: "a2", target_asi_id: "a3", relation_type: "competition", coupling_strength: 0.8, trust_level: 0.2, mechanism: "compute" },
      { source_asi_id: "a3", target_asi_id: "a1", relation_type: "governance", coupling_strength: 0.5, trust_level: 0.5, mechanism: "treaty" },
    ],
  } as unknown as MultiAsiComposition;
  const startY = c.y;
  drawMultiAsiTopologyDiagram(c, topology, h);
  assert.ok(c.y > startY + 60);
  assert.ok(c.doc.output("arraybuffer").byteLength > 1000);
});

test("PDF Possibility Map renders both empty state (<3) and full map (>=3) and respects preset switch", () => {
  assert.ok("includePossibilityMap" in extras);
  assert.equal(resolveReportPreset("executive_brief").includePossibilityMap, false);
  assert.equal(resolveReportPreset("deep_dive").includePossibilityMap, true);

  const emptyHarness = makeHarness();
  drawPossibilityMapPdf(emptyHarness.c, [makeScenario("only", "evidence_based")], emptyHarness.h);
  assert.ok(emptyHarness.c.y > 20);

  const fullHarness = makeHarness();
  drawPossibilityMapPdf(
    fullHarness.c,
    [
      makeScenario("s1", "evidence_based", 5),
      makeScenario("s2", "speculative", 20),
      makeScenario("s3", "genetic", 35),
      makeScenario("s4", "multi_asi", 48),
      makeScenario("c1", "controlled", 10),
    ],
    fullHarness.h,
  );
  assert.ok(fullHarness.c.y > 100);
  assert.ok(fullHarness.c.doc.output("arraybuffer").byteLength > 1000);
});

test("PDF Section 07B renders Figure 6B overlaid trajectory curves with uncertainty bands", () => {
  const { c, h } = makeHarness();
  const exemplars = [
    { ...makeScenario("e1", "evidence_based", 15), exemplar_role: "central_baseline" },
    { ...makeScenario("e2", "speculative", 30), exemplar_role: "tail_risk" },
  ];
  drawTrajectoryAndUncertaintySection(
    c,
    {
      scenarios_covered: 2,
      mean_overall_confidence: 0.6,
      mean_interval_width: 0.2,
      empirical_coverage_ratio: 0.5,
      mean_peak_flashpoint_risk: 0.62,
      mean_max_alignment_lag: 0.28,
      transition_regimes: [{ regime: "s_curve_diffusion", count: 2, share: 1 }],
      by_method: [
        {
          method: "evidence_based",
          count: 1,
          mean_confidence: 0.6,
          mean_interval_width: 0.2,
          empirical_coverage_ratio: 0.5,
          mean_peak_flashpoint_risk: 0.62,
          mean_alignment_lag: 0.28,
          dominant_regime: "s_curve_diffusion",
        },
      ],
    } as never,
    exemplars as never,
    h,
  );
  assert.ok(c.doc.output("arraybuffer").byteLength > 1500);
});
