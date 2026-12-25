import {canonicalJson} from "../src/utils/packageEncoding.ts";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ScenarioRecord } from "./types.ts";

const root = new URL("../", import.meta.url);
function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function fileHash(path: string) {
  try {
    return digest(readFileSync(new URL(path, root), "utf8"));
  } catch {
    return null;
  }
}

function revision() {
  const supplied = process.env.OASIOS_GIT_COMMIT;
  if (supplied && /^[a-f0-9]{40}$/i.test(supplied)) return supplied;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return null;
  }
}

const build = {
  engine_version: JSON.parse(readFileSync(new URL("package.json", root), "utf8")).version,
  git_commit: revision(),
  source_sha256: fingerprint(Object.fromEntries([
    "pipelineShared", "pipelineStateless", "store", "scenarioEngine", "validationEngine",
    "flashpoint", "evidenceTrace", "parameterEngine", "parameterRules", "multiAsiEngine", "signalEngine", "controlledEngine", "trajectoryEngine", "evolutionEngine", "prng"
  ].map(name => [name, fileHash("server/" + name + ".ts")]))),
  node_version: process.version,
  prng: "Mulberry32",
  ontology_sha256: fileHash("server/researchQuestionOntology.ts"),
  parameter_schema_sha256: fileHash("config/schemas/parameter_schema.json"),
  scenario_schema_sha256: fileHash("config/schemas/scenario_schema.json"),
  trajectory_engine_sha256: fileHash("server/trajectoryEngine.ts"),
};

export function outputChecks(data: Partial<ScenarioRecord["assembled_data"]>) {
  const tr = data.trajectory;
  const uq = data.uncertainty_quantification;
  const coverage = uq?.empirical_coverage_ratio;
  return {
    trajectory_complete: !!tr && Number.isFinite(tr.max_alignment_lag) &&
      Number.isFinite(tr.peak_flashpoint_risk) && Number.isFinite(tr.peak_flashpoint_year) &&
      !!tr.transition_regime && !!tr.phases?.length,
    uncertainty_available: !!uq && Number.isFinite(uq.overall_confidence) &&
      Number.isFinite(uq.mean_interval_width),
    coverage_available: typeof coverage === "number" && coverage >= 0 && coverage <= 1,
  };
}

// Sort object keys at every level so storage key order cannot change a fingerprint.
export function fingerprint(value: unknown) {
  return digest(canonicalJson(value));
}

export function outputFingerprint(data: ScenarioRecord["assembled_data"]) {
  return fingerprint([data.scenario, data.trajectory, data.uncertainty_quantification, data.structured_wildcards]);
}

export function generationManifest(record: ScenarioRecord, validationSettings: unknown) {
  const data = record.assembled_data;
  return {
    schema_version: "generation-manifest-v1",
    ...build,
    generated_at: record.created_at,
    method: record.generation_method,
    seed: record.random_seed,
    model: record.model_name,
    model_version: record.model_version,
    prompt_version: record.prompt_version,
    prompt_sha256: data.provenance.prompt_sha256 ?? null,
    corpus_sha256: data.provenance.corpus_sha256 ?? null,
    scenario_schema_version: record.schema_version,
    trajectory_schema_version: data.trajectory?.schema_version ?? null,
    uq_schema_version: data.uncertainty_quantification?.schema_version ?? null,
    validation_settings: validationSettings,
    ...(data.provenance.parameter_trace ? { evidence_trace_sha256: fingerprint(data.provenance.parameter_trace) } : {}),
    parameter_sha256: fingerprint(record.structured_data),
    output_sha256: outputFingerprint(data),
    checks: outputChecks(data),
  };
}
