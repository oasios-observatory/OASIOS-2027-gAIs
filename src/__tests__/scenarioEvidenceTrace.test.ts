import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ParameterTrace } from "../../server/evidenceTrace";
import { TracePanel } from "../components/EvidenceReview";
import type { ScenarioUncertaintyQuantification } from "../types";

test("scenario evidence distinguishes recorded trace rows from reconstructed uncertainty and zero directional mass", () => {
  const path = "alignment_and_control.alignment_maturity";
  const trace: ParameterTrace[] = [{
    path,
    prior: 0,
    applied: 0,
    positive_mass: 0,
    negative_mass: 0,
    disagreement: null,
    contributions: [],
  }];
  const uncertainty: ScenarioUncertaintyQuantification = {
    schema_version: "uq-v1.0",
    epistemic_regime: "evidence_anchored",
    overall_confidence: 0.9,
    mean_interval_width: 0.1,
    empirical_coverage_ratio: 0,
    epistemic_breakdown: {
      empirical_signal: 0,
      structural_prior: 1,
      evolved_hybrid: 0,
      ecosystem_derived: 0,
      speculative: 0,
    },
    entries: [{
      section: "alignment_and_control",
      field: "alignment_maturity",
      label: "Alignment maturity",
      point_estimate: 0,
      lower_bound: 0,
      upper_bound: 0.1,
      normalized_width: 0.1,
      unit: "",
      epistemic_source: "structural_prior",
      support_count: 0,
      disagreement: 0,
      confidence_score: 0.9,
    }],
  };

  const html = renderToStaticMarkup(createElement(TracePanel, {
    trace, uncertainty, uncertaintySource: "Reconstructed", signals: [],
  }));
  assert.match(html, /Show inputs/);
  assert.match(html, /Support count 0/);
  assert.match(html, /Declared model role/);
  assert.match(html, /Structural prior/);
  assert.match(html, /Reconstructed uncertainty/);
  assert.match(html, /Disagreement (?:<!-- -->)?Unavailable/);
  assert.match(html, /No direct signal annotation/);
});

test("scenario evidence retains an explicit unavailable state for legacy records", () => {
  const html = renderToStaticMarkup(createElement(TracePanel, {
    uncertaintySource: "Unavailable", signals: [],
  }));
  assert.match(html, /Parameter evidence trace unavailable/);
  assert.doesNotMatch(html, /Show inputs/);
});
