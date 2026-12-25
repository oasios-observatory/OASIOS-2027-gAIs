import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { APP_REVISION, APP_REVISION_LABEL, ENGINE_COMPAT_VERSION } from "../constants/version.ts";
import {
  assessStoredExperimentReproductionHint,
  buildPackageMetadata,
  buildStandardReportMetadata,
  classifyScenarioReproduction,
  isValidExternalAttestation,
  REPRODUCTION_LEVELS,
  summarizeExperimentReproduction,
} from "../utils/reproductionLevels.ts";
import { portablePackage } from "../utils/packageEncoding.ts";
import { pack, replay, summarizeReplay, verify, verifyWithMetadata } from "../../server/researchPackage.ts";
import { executeExperimentStateless } from "../../server/pipelineStateless.ts";
import { experimentManifest } from "../utils/researchIntegrity.ts";

test("0.9.7 revision metadata advances UI revision while preserving frozen 0.9.0 engine compatibility", () => {
  assert.match(APP_REVISION, /^(?:0\.9\.\d+|1\.0\.\d+(?:-rc\.\d+)?)$/);
  assert.equal(APP_REVISION_LABEL, `v${APP_REVISION}`);
  assert.equal(ENGINE_COMPAT_VERSION, "0.9.0");
});

test("0.9.7 5-level reproduction classifier never auto-assigns independently_reproduced", () => {
  assert.deepEqual(
    REPRODUCTION_LEVELS.map((l) => l.id),
    [
      "archived",
      "integrity_verified",
      "computationally_replayed",
      "deterministically_regenerated",
      "independently_reproduced",
    ],
  );

  assert.equal(
    classifyScenarioReproduction({ id: "s1", issues: [], integrityVerified: false }).level,
    "archived",
  );
  assert.equal(
    classifyScenarioReproduction({ id: "s2", issues: ["stored output mismatch"], integrityVerified: true }).level,
    "integrity_verified",
  );
  assert.equal(
    classifyScenarioReproduction({
      id: "s3",
      issues: [],
      parameters: "snapshot",
      narrative: "snapshot",
      integrityVerified: true,
    }).level,
    "computationally_replayed",
  );
  assert.equal(
    classifyScenarioReproduction({
      id: "s4",
      issues: [],
      parameters: "seeded",
      narrative: "template",
      integrityVerified: true,
    }).level,
    "deterministically_regenerated",
  );

  // Invalid attestation must NOT elevate to independently_reproduced
  assert.equal(
    isValidExternalAttestation({
      attested_by: "Reviewer",
      attested_at: "2026-12-25T00:00:00Z",
      digest_matched: "not-a-sha256",
    }),
    false,
  );
  assert.equal(
    classifyScenarioReproduction({
      id: "s5",
      issues: [],
      parameters: "seeded",
      narrative: "template",
      integrityVerified: true,
      externalAttestation: {
        attested_by: "Reviewer",
        attested_at: "2026-12-25T00:00:00Z",
        digest_matched: "short",
      },
    }).level,
    "deterministically_regenerated",
  );

  // Valid external attestation with 64-char hex digest elevates explicitly
  assert.equal(
    classifyScenarioReproduction({
      id: "s6",
      issues: [],
      parameters: "seeded",
      narrative: "template",
      integrityVerified: true,
      externalAttestation: {
        attested_by: "Independent Reviewer",
        attested_at: "2026-12-25T10:00:00Z",
        digest_matched: "a".repeat(64),
      },
    }).level,
    "independently_reproduced",
  );
});

test("0.9.7 experiment summary uses conservative lowest reproduction level across mixed scenarios", () => {
  const regen = classifyScenarioReproduction({
    id: "a",
    issues: [],
    parameters: "seeded",
    narrative: "template",
  });
  const snap = classifyScenarioReproduction({
    id: "b",
    issues: [],
    parameters: "snapshot",
    narrative: "snapshot",
  });
  const summary = summarizeExperimentReproduction([regen, snap]);
  assert.equal(summary.overall_level, "computationally_replayed");
  assert.equal(summary.mixed_coverage, true);
  assert.equal(summary.parameters_seeded_count, 1);
  assert.equal(summary.parameters_snapshot_count, 1);
  assert.equal(summary.external_attestation_present, false);

  const hint = assessStoredExperimentReproductionHint({
    scenarioCount: 2,
    missingManifestCount: 1,
    deterministicTemplateCount: 2,
    seededCount: 2,
  });
  assert.equal(hint.level, "archived");
});

test("0.9.7 optional oasios-package-v1 metadata remains backward compatible with legacy packages", async () => {
  const r = await executeExperimentStateless({
    name: "pkg-097",
    generation_method: "speculative",
    signals: [],
    random_seed: 224,
    count: 2,
    use_ollama: false,
  });
  const manifest = experimentManifest(r.experiment, r.scenarios, r.parameterSets, r.validationRecords);

  // Legacy package (no metadata) stays byte-for-byte identical between browser & server
  const legacyServer = pack(manifest);
  const legacyBrowser = await portablePackage(manifest);
  assert.deepEqual(legacyBrowser, legacyServer);
  assert.equal(verifyWithMetadata(legacyServer).metadata, null);

  // Enriched package (with optional metadata_version: "1") verifies identically and carries provenance
  const metadata = buildPackageMetadata(manifest, {
    exportedAt: "2026-12-25T12:00:00.000Z",
    runtime: "node-test",
    workingState: "untracked_snapshot",
  });
  assert.equal(metadata.metadata_version, "1");
  assert.equal(metadata.app_revision, APP_REVISION);
  assert.equal(metadata.engine_version, "0.9.0");
  assert.equal(metadata.verification_results.offline_replay_executed, false);
  assert.equal(metadata.verification_results.external_attestation, null);

  const enrichedServer = pack(manifest, { metadata });
  const enrichedBrowser = await portablePackage(manifest, { metadata });
  assert.deepEqual(enrichedBrowser, enrichedServer);
  assert.notEqual(enrichedServer.sha256, legacyServer.sha256);
  assert.equal(verify(enrichedServer).experiment.id, r.experiment.id);
  assert.equal(verifyWithMetadata(enrichedServer).metadata?.app_revision, APP_REVISION);

  const rows = replay(enrichedServer);
  assert.ok(rows.every((row) => row.issues.length === 0));
  assert.ok(rows.every((row) => row.reproduction_level !== "independently_reproduced"));
  const summary = summarizeReplay(rows);
  assert.equal(summary.total_scenarios, 2);
  assert.equal(summary.issues_count, 0);
  assert.equal(summary.external_attestation_present, false);
});

test("0.9.7 standardized report metadata and core documentation files exist and align", () => {
  const meta = buildStandardReportMetadata();
  assert.equal(meta.app_revision, APP_REVISION);
  assert.equal(meta.engine_version, "0.9.0");
  assert.equal(meta.package_schema_version, "oasios-package-v1");
  assert.equal(meta.manifest_schema_version, "experiment-manifest-v1");
  assert.ok(existsSync(meta.methods_reference));
  assert.ok(existsSync(meta.reproduction_guide));
  assert.ok(existsSync(meta.docs_index));
  assert.ok(existsSync("CHANGELOG.md"));

  const methodsDoc = readFileSync("docs/methods-and-limitations.md", "utf8");
  assert.ok(methodsDoc.includes("0.9.7"));
  assert.ok(methodsDoc.includes("Independently reproduced"));
  assert.ok(methodsDoc.includes("ISO-8859-1"));
});
