import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { ParameterConfig, ScenarioPayload, ValidatorResult } from "../types.ts";
import {
  loadValidationSettings,
  runConsistencyValidation,
  runSemanticValidation,
  runStructuralValidation,
} from "../validationEngine.ts";

interface NegativeControlFixture {
  id: string;
  category: string;
  defect_description: string;
  expected_validator: "StructuralValidator" | "SemanticValidator" | "ConsistencyValidator";
  expected_code: string;
  payload: Record<string, unknown>;
  parameters: ParameterConfig;
  peer_payloads?: Array<ScenarioPayload | Record<string, unknown>>;
  attached_signal_metadata?: Array<{
    signal_id: string;
    dimension: string;
    direction_polarity: string;
    parameter_value?: number;
  }>;
}

interface NegativeControlsSummary {
  controls_total: number;
  controls_rejected: number;
  controls_detected_including_warnings: number;
  detection_rate: number;
  detection_rate_pct: number;
  detection_gaps: string[];
  controls: Array<{
    id: string;
    category: string;
    expected_validator: string;
    expected_code: string;
    detected: boolean;
    rejected: boolean;
    observed_error_codes: string[];
    observed_warning_codes: string[];
  }>;
}

const FIXTURES_DIR = path.resolve("server/__tests__/fixtures/negative-controls");
const SUMMARY_PATH = path.resolve("config/benchmarks/negative_controls_summary.json");

const KNOWN_DETECTION_GAPS = new Set<string>();

function evaluateControl(fixture: NegativeControlFixture): {
  results: ValidatorResult[];
  rejected: boolean;
  detected: boolean;
  expectedHit: boolean;
  errorCodes: string[];
  warningCodes: string[];
} {
  const settings = loadValidationSettings();
  const r1 = runStructuralValidation(fixture.payload);
  const r2 = runSemanticValidation(
    fixture.payload,
    settings.semantic.min_section_words,
    settings.semantic.min_summary_words,
    settings.semantic.duplicate_similarity_threshold,
    {
      peerPayloads: fixture.peer_payloads ?? [],
      batchDuplicateThreshold: settings.semantic.batch_duplicate_threshold,
    }
  );
  const r3 = runConsistencyValidation(
    fixture.payload,
    fixture.parameters,
    settings.consistency.strategic_decisiveness_tolerance,
    fixture.attached_signal_metadata
  );
  const results = [r1, r2, r3];
  const errorCodes = results.flatMap((r) => r.errors.map((e) => e.code));
  const warningCodes = results.flatMap((r) => r.warnings.map((w) => w.code));
  const rejected = results.some((r) => !r.passed);
  const detected = rejected || warningCodes.length > 0;
  const targetResult = results.find(
    (r) => r.validator_name === fixture.expected_validator
  );
  const expectedHit = Boolean(
    targetResult &&
      [...targetResult.errors, ...targetResult.warnings].some(
        (issue) => issue.code === fixture.expected_code
      )
  );
  return { results, rejected, detected, expectedHit, errorCodes, warningCodes };
}

const fixtureFiles = fs
  .readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();

const fixtures: NegativeControlFixture[] = fixtureFiles.map((file) =>
  JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), "utf8"))
);

for (const fixture of fixtures) {
  const isKnownGap = KNOWN_DETECTION_GAPS.has(fixture.id);
  test(
    `negative control ${fixture.id} (${fixture.expected_validator}:${fixture.expected_code})`,
    isKnownGap
      ? {
          todo: `Detection gap: current validators do not flag ${fixture.category} (${fixture.expected_validator}:${fixture.expected_code}).`,
        }
      : undefined,
    () => {
      const outcome = evaluateControl(fixture);
      assert.equal(
        outcome.detected,
        true,
        `Expected ${fixture.id} to be rejected or warned by ${fixture.expected_validator}:${fixture.expected_code}, but validators accepted it.`
      );
      assert.equal(
        outcome.expectedHit,
        true,
        `Expected ${fixture.expected_validator}:${fixture.expected_code} on ${fixture.id}, got errors=[${outcome.errorCodes.join(", ")}] warnings=[${outcome.warningCodes.join(", ")}].`
      );
    }
  );
}

test("negative-control summary artifact matches live validator detection rate and lists gaps", () => {
  assert.ok(fixtures.length >= 15 && fixtures.length <= 20);
  const summary = JSON.parse(
    fs.readFileSync(SUMMARY_PATH, "utf8")
  ) as NegativeControlsSummary;

  const evaluated = fixtures.map((fixture) => {
    const out = evaluateControl(fixture);
    return {
      id: fixture.id,
      rejected: out.rejected,
      detected: out.detected,
      expectedHit: out.expectedHit,
    };
  });

  const rejectedCount = evaluated.filter((e) => e.rejected).length;
  const detectedCount = evaluated.filter((e) => e.detected).length;
  const actualGaps = evaluated.filter((e) => !e.detected).map((e) => e.id);

  assert.equal(summary.controls_total, fixtures.length);
  assert.equal(summary.controls_rejected, rejectedCount);
  assert.equal(summary.controls_detected_including_warnings, detectedCount);
  assert.deepEqual(summary.detection_gaps, actualGaps);
  assert.equal(
    summary.detection_rate_pct,
    Number(((rejectedCount / fixtures.length) * 100).toFixed(1))
  );

  // Print concise detection report for auditability during test runs
  console.log(
    `[negative-controls] validator detection rate: ${rejectedCount}/${fixtures.length} (${summary.detection_rate_pct}%) rejected; detection gaps (${actualGaps.length}): ${actualGaps.join(", ") || "none"}`
  );
});
