import { readFileSync } from "node:fs";
import { fingerprint, outputFingerprint } from "../server/researchIntegrity.ts";
import type { ScenarioRecord } from "../server/types.ts";

function verify(file: string) {
  if (!file) throw Error("Usage: npm run verify:manifest -- manifest.json");
  const bundle = JSON.parse(readFileSync(file, "utf8"));
  if (bundle?.schema_version !== "experiment-manifest-v1" || !bundle.experiment?.id ||
      !Array.isArray(bundle.scenarios) || !Array.isArray(bundle.parameter_sets)) {
    throw Error("Expected an OASIOS experiment manifest v1 file.");
  }
  const sets = new Map<string, unknown>();
  for (const ps of bundle.parameter_sets) {
    if (ps.experiment_id !== bundle.experiment.id || sets.has(ps.id)) throw Error("Invalid parameter set membership");
    sets.set(ps.id, ps.parameters);
  }
  const ids = new Set<string>();
  let verified = 0;
  for (const row of bundle.scenarios as ScenarioRecord[]) {
    if (row.experiment_id !== bundle.experiment.id || ids.has(row.id)) throw Error("Invalid scenario membership");
    ids.add(row.id);
    const manifest = row.assembled_data.provenance?.generation_manifest as Record<string, unknown> | undefined;
    const issues = [];
    if (!sets.has(row.parameter_set_id)) issues.push("missing parameter set");
    else if (fingerprint(sets.get(row.parameter_set_id)) !== fingerprint(row.structured_data)) issues.push("parameter set mismatch");
    if (manifest?.schema_version !== "generation-manifest-v1") issues.push("generation fingerprint unavailable");
    else {
      if (manifest.evidence_trace_sha256 && (!row.assembled_data.provenance.parameter_trace ||
          manifest.evidence_trace_sha256 !== fingerprint(row.assembled_data.provenance.parameter_trace))) issues.push("evidence trace mismatch");
      if (manifest.parameter_sha256 !== fingerprint(row.structured_data)) issues.push("parameter fingerprint mismatch");
      if (manifest.output_sha256 !== outputFingerprint(row.assembled_data)) issues.push("output fingerprint mismatch");
    }
    if (issues.length) console.error(row.id, issues.join(", "));
    else verified++;
  }
  console.log(`Verified parameter and output fingerprints for ${verified} of ${ids.size} scenarios.`);
  if (!ids.size || verified !== ids.size ||
      (bundle.inventory?.expected_scenarios != null && bundle.inventory.expected_scenarios !== ids.size)) {
    throw Error("Verification incomplete. Check the export inventory and any legacy records.");
  }
}

try {
  verify(process.argv[2]);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
