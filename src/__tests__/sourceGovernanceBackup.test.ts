import assert from "node:assert/strict";
import test from "node:test";
import {
  SOURCE_GOVERNANCE_BACKUP_SCHEMA,
  buildSourceGovernanceBackup,
  parseSourceGovernanceBackup,
} from "../utils/sourceGovernanceBackup.ts";

test("build and parse source governance backup round-trip", () => {
  const backup = buildSourceGovernanceBackup(
    [
      {
        slug: "MIT Technology Review",
        display_name: "MIT Tech Review",
        review_status: "editorial_journalism",
        license_terms: "Editorial RSS",
        independence_group: "mit_tech_review",
        editorial_note: "Verified by curator",
        verified_at: "2026-12-24T12:00:00.000Z",
      },
      {
        slug: "custom_lab",
        review_status: "academic_lab_blog",
        verified_at: "2026-12-24T13:00:00.000Z",
      },
    ],
    "2026-12-24T14:00:00.000Z",
  );

  assert.equal(backup.schema_version, SOURCE_GOVERNANCE_BACKUP_SCHEMA);
  assert.equal(backup.override_count, 2);
  assert.deepEqual(
    backup.overrides.map((o) => o.slug),
    ["custom_lab", "mit_tech_review"],
  );

  const parsed = parseSourceGovernanceBackup(JSON.stringify(backup));
  assert.equal(parsed.schemaVersion, SOURCE_GOVERNANCE_BACKUP_SCHEMA);
  assert.equal(parsed.overrides.length, 2);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.overrides[1].editorial_note, "Verified by curator");
});

test("parseSourceGovernanceBackup accepts raw arrays, skips invalid statuses, and deduplicates slugs", () => {
  const raw = JSON.stringify([
    { slug: "example_news", review_status: "editorial_journalism", verified_at: "2026-12-20T00:00:00.000Z" },
    { slug: "example_news", review_status: "independent_think_tank", verified_at: "2026-12-22T00:00:00.000Z" },
    { slug: "bad_source", review_status: "not_a_real_tier" },
    { slug: "   ", review_status: "community_curated" },
  ]);

  const parsed = parseSourceGovernanceBackup(raw);
  assert.equal(parsed.schemaVersion, "raw-array");
  assert.equal(parsed.overrides.length, 1);
  assert.equal(parsed.overrides[0].review_status, "independent_think_tank");
  assert.equal(parsed.skipped.length, 2);
});

test("parseSourceGovernanceBackup rejects invalid JSON and unsupported schema version", () => {
  assert.throws(() => parseSourceGovernanceBackup("{bad json"), /invalid json/i);
  assert.throws(
    () =>
      parseSourceGovernanceBackup(
        JSON.stringify({ schema_version: "wrong-v99", overrides: [] }),
      ),
    /unsupported backup schema/i,
  );
  assert.throws(
    () => parseSourceGovernanceBackup(JSON.stringify({ foo: "bar" })),
    /overrides/i,
  );
});
