import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  CANONICAL_V2_ARCHETYPES,
  compareEmergenceScenarios,
  isDisputedEmergence,
  readScenarioOntologyV2,
  validateEmergenceOntologyV2,
  type EmergenceOntologyV2,
} from "../utils/emergenceOntologyV2.ts";

test("covert, disputed, and future emergence archetypes validate and compare cleanly", () => {
  for (const preset of CANONICAL_V2_ARCHETYPES) {
    const res = validateEmergenceOntologyV2(preset.ontology);
    assert.equal(res.ok, true, `${preset.id} failed validation: ${res.errors.join("; ")}`);
  }

  const covert = CANONICAL_V2_ARCHETYPES.find((a) => a.id === "archetype-covert-past")!;
  const disputed = CANONICAL_V2_ARCHETYPES.find((a) => a.id === "archetype-disputed-present")!;
  const future = CANONICAL_V2_ARCHETYPES.find((a) => a.id === "archetype-future-announced")!;

  assert.equal(covert.ontology.timeline.temporal_stance, "past");
  assert.ok((covert.ontology.timeline.offset_years ?? 0) < 0);
  assert.equal(covert.ontology.visibility, "covert");

  assert.equal(disputed.ontology.emergence_status, "unresolved");
  assert.equal(disputed.ontology.timeline.offset_years, 0);
  assert.equal(isDisputedEmergence(disputed.ontology), true);

  assert.equal(future.ontology.timeline.temporal_stance, "future");
  assert.ok((future.ontology.timeline.offset_years ?? 0) > 0);
  assert.equal(isDisputedEmergence(future.ontology), false);

  const rows = compareEmergenceScenarios([
    { id: "v1-legacy", title: "Legacy v1 scenario" },
    { id: "covert", title: "Covert", emergence_ontology_v2: covert.ontology },
    { id: "disputed", title: "Disputed", emergence_ontology_v2: disputed.ontology },
    { id: "future", title: "Future", emergence_ontology_v2: future.ontology },
  ]);

  assert.equal(rows.length, 4);
  assert.equal(rows[0].ontology_version, "1.0");
  assert.equal(rows[0].emergence_status, "not_recorded_v1");
  assert.equal(rows[0].visibility, "not_recorded_v1");
  assert.equal(rows[0].temporal_stance, "not_recorded_v1");
  assert.equal(rows[0].disputed, null);
  assert.equal(rows[1].visibility, "covert");
  assert.equal(rows[2].disputed, true);
  assert.equal(rows[3].temporal_stance, "future");
});

test("version 1 scenarios load completely unchanged with zero inferred v2 fields", () => {
  const legacyScenario = {
    id: "sc-v1-001",
    title: "Frozen v1 scenario",
    target_horizon_years: 8,
    summary: "Original v1 record.",
  };
  const before = JSON.stringify(legacyScenario);
  const envelope = readScenarioOntologyV2(legacyScenario);

  assert.equal(envelope.version, "1.0");
  assert.equal(envelope.inferred, false);
  assert.equal(envelope.data, null);
  assert.equal(JSON.stringify(envelope.original), before);
  assert.equal(Object.hasOwn(envelope.original, "emergence_ontology_v2"), false);
});

test("v2 validator rejects inconsistent status, visibility, confidence, and timeline combinations", () => {
  const badNotEmerged: EmergenceOntologyV2 = {
    ontology_version: "2.0",
    emergence_status: "not_emerged",
    visibility: "announced",
    observer_beliefs: [],
    timeline: {
      temporal_stance: "future",
      reference_year: 2026,
      offset_years: 3,
      uncertainty_window_years: 1,
      note: "",
    },
  };
  assert.equal(validateEmergenceOntologyV2(badNotEmerged).ok, false);

  const badEmergedNa: EmergenceOntologyV2 = {
    ...badNotEmerged,
    emergence_status: "emerged",
    visibility: "not_applicable",
  };
  assert.equal(validateEmergenceOntologyV2(badEmergedNa).ok, false);

  const badPastOffset: EmergenceOntologyV2 = {
    ontology_version: "2.0",
    emergence_status: "emerged",
    visibility: "covert",
    observer_beliefs: [
      {
        actor_group: "Lab",
        belief_status: "believes_not_emerged",
        confidence: 1.5,
        evidence_basis: "",
        source_refs: [],
      },
    ],
    timeline: {
      temporal_stance: "past",
      reference_year: 2026,
      offset_years: 2,
      uncertainty_window_years: -1,
      note: "",
    },
  };
  const badCheck = validateEmergenceOntologyV2(badPastOffset);
  assert.equal(badCheck.ok, false);
  assert.ok(badCheck.errors.some((e) => e.includes("offset_years")));
  assert.ok(badCheck.errors.some((e) => e.includes("confidence")));
  assert.ok(badCheck.errors.some((e) => e.includes("evidence_basis")));
  assert.ok(badCheck.errors.some((e) => e.includes("uncertainty_window_years")));
});

test("Draft-07 JSON schema for emergence ontology 2.0 defines all required enums and fields", () => {
  const schemaPath = path.resolve("config/schemas/emergence_ontology_v2.schema.json");
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as {
    $schema: string;
    properties: Record<string, { enum?: string[] }>;
  };
  assert.equal(schema.$schema, "http://json-schema.org/draft-07/schema#");
  assert.deepEqual(schema.properties.emergence_status.enum, [
    "emerged",
    "not_emerged",
    "unresolved",
  ]);
  assert.deepEqual(schema.properties.visibility.enum, [
    "covert",
    "hidden_by_humans",
    "announced",
    "not_applicable",
  ]);
});
