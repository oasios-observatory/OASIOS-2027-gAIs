import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFingerprintGeometry,
  extractScenarioFingerprint,
  FINGERPRINT_ACTOR_CIRCLE_CAP,
  FINGERPRINT_HORIZON_MAX,
} from "../utils/scenarioFingerprint.ts";

test("fingerprint encodes all five stored parameters accurately without derived fields", () => {
  const metrics = extractScenarioFingerprint({
    structured_data: {
      technological_concentration: { frontier_actor_count: 5 },
      asi_emergence: { strategic_decisiveness: 0.8 },
      governance_regime: { enforcement_capacity: 0.6 },
      alignment_and_control: { alignment_maturity: 0.25 },
      ai_capability_progression: { horizon_years: 25.5 },
    },
  });

  assert.equal(metrics.frontierActorCount, 5);
  assert.equal(metrics.drawnActorCircles, 5);
  assert.equal(metrics.actorCountCapped, false);
  assert.equal(metrics.strategicDecisiveness, 0.8);
  assert.equal(metrics.enforcementCapacity, 0.6);
  assert.equal(metrics.alignmentMaturity, 0.25);
  assert.equal(metrics.alignmentRiskProxy, 0.75);
  assert.equal(metrics.horizonYears, 25.5);
  assert.equal(metrics.unavailableFields.length, 0);

  const geom = computeFingerprintGeometry(metrics);
  assert.equal(geom.circles.length, 5);
  assert.ok(geom.ringBreakCount >= 4);
  assert.ok(geom.ringDashArray);
  assert.ok(geom.ringStrokeWidth > 3);
  assert.ok(geom.horizonBarWidthFraction !== null && geom.horizonBarWidthFraction > 0.45 && geom.horizonBarWidthFraction < 0.6);
  assert.match(metrics.textAlternative, /Frontier actors: 5/);
  assert.match(metrics.textAlternative, /Alignment risk proxy.*0\.75/);
});

test("fingerprint caps drawn actor circles while preserving exact printed count", () => {
  const metrics = extractScenarioFingerprint({
    structured_data: {
      technological_concentration: { frontier_actor_count: 42 },
      asi_emergence: { strategic_decisiveness: 1 },
      governance_regime: { enforcement_capacity: 1 },
      alignment_and_control: { alignment_maturity: 1 },
      ai_capability_progression: { horizon_years: FINGERPRINT_HORIZON_MAX },
    },
  });

  assert.equal(metrics.frontierActorCount, 42);
  assert.equal(metrics.drawnActorCircles, FINGERPRINT_ACTOR_CIRCLE_CAP);
  assert.equal(metrics.actorCountCapped, true);
  assert.equal(metrics.alignmentRiskProxy, 0);
  assert.equal(metrics.horizonFraction, 1);

  const geom = computeFingerprintGeometry(metrics);
  assert.equal(geom.circles.length, FINGERPRINT_ACTOR_CIRCLE_CAP);
  assert.equal(geom.ringBreakCount, 0);
  assert.equal(geom.ringDashArray, undefined);
  assert.match(metrics.textAlternative, /Frontier actors: 42/);
});

test("missing or invalid values remain unavailable and are never coerced to zero", () => {
  const metrics = extractScenarioFingerprint({
    structured_data: {
      technological_concentration: { frontier_actor_count: 0 },
      asi_emergence: { strategic_decisiveness: Number.NaN },
      governance_regime: {},
      alignment_and_control: { alignment_maturity: null },
      ai_capability_progression: { horizon_years: undefined },
    },
  });

  assert.equal(metrics.frontierActorCount, null);
  assert.equal(metrics.drawnActorCircles, null);
  assert.equal(metrics.strategicDecisiveness, null);
  assert.equal(metrics.enforcementCapacity, null);
  assert.equal(metrics.alignmentMaturity, null);
  assert.equal(metrics.alignmentRiskProxy, null);
  assert.equal(metrics.horizonYears, null);
  assert.equal(metrics.horizonFraction, null);
  assert.equal(metrics.unavailableFields.length, 5);
  assert.match(metrics.textAlternative, /Frontier actors: unavailable/);
  assert.match(metrics.textAlternative, /Strategic decisiveness: unavailable/);
  assert.match(metrics.textAlternative, /Governance enforcement capacity: unavailable/);
  assert.match(metrics.textAlternative, /Alignment risk proxy.*unavailable/);
  assert.match(metrics.textAlternative, /Horizon: unavailable/);

  const geom = computeFingerprintGeometry(metrics);
  assert.equal(geom.circles.length, 0);
  assert.equal(geom.horizonBarWidthFraction, null);
});

test("larger decisiveness yields larger circles and larger enforcement yields thicker ring", () => {
  const low = extractScenarioFingerprint({
    structured_data: {
      technological_concentration: { frontier_actor_count: 3 },
      asi_emergence: { strategic_decisiveness: 0.1 },
      governance_regime: { enforcement_capacity: 0.1 },
      alignment_and_control: { alignment_maturity: 0.9 },
      ai_capability_progression: { horizon_years: 5 },
    },
  });
  const high = extractScenarioFingerprint({
    structured_data: {
      technological_concentration: { frontier_actor_count: 3 },
      asi_emergence: { strategic_decisiveness: 0.9 },
      governance_regime: { enforcement_capacity: 0.9 },
      alignment_and_control: { alignment_maturity: 0.1 },
      ai_capability_progression: { horizon_years: 45 },
    },
  });

  const gLow = computeFingerprintGeometry(low);
  const gHigh = computeFingerprintGeometry(high);
  assert.ok(gHigh.circles[0].r > gLow.circles[0].r);
  assert.ok(gHigh.ringStrokeWidth > gLow.ringStrokeWidth);
  assert.ok(gHigh.ringBreakCount > gLow.ringBreakCount);
  assert.ok(gHigh.horizonBarWidthFraction! > gLow.horizonBarWidthFraction!);
});
