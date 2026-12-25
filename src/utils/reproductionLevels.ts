import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version.ts";

export type ReproductionLevelId =
  | "archived"
  | "integrity_verified"
  | "computationally_replayed"
  | "deterministically_regenerated"
  | "independently_reproduced";

export interface ReproductionLevelDefinition {
  id: ReproductionLevelId;
  rank: number;
  label: string;
  shortLabel: string;
  meaning: string;
  localAssignable: boolean;
}

export const REPRODUCTION_LEVELS: readonly ReproductionLevelDefinition[] = [
  {
    id: "archived",
    rank: 0,
    label: "Archived",
    shortLabel: "Archived",
    meaning: "Original research outputs are preserved without verified integrity digest.",
    localAssignable: true,
  },
  {
    id: "integrity_verified",
    rank: 1,
    label: "Integrity verified",
    shortLabel: "Integrity",
    meaning: "Stored package content matches its recorded SHA-256 fingerprint.",
    localAssignable: true,
  },
  {
    id: "computationally_replayed",
    rank: 2,
    label: "Computationally replayed",
    shortLabel: "Replayed",
    meaning:
      "Supported analytical outputs (uncertainty, trajectory, wildcards) matched recomputation from saved inputs.",
    localAssignable: true,
  },
  {
    id: "deterministically_regenerated",
    rank: 3,
    label: "Deterministically regenerated",
    shortLabel: "Regenerated",
    meaning:
      "Seeded generation and deterministic template narrative reproduced from original inputs with zero replay issues.",
    localAssignable: true,
  },
  {
    id: "independently_reproduced",
    rank: 4,
    label: "Independently reproduced",
    shortLabel: "Independent",
    meaning:
      "A separate environment or researcher attested reproduction of the documented result. Never auto-assigned locally.",
    localAssignable: false,
  },
] as const;

export const REPRODUCTION_LEVEL_MAP: Record<ReproductionLevelId, ReproductionLevelDefinition> =
  Object.fromEntries(REPRODUCTION_LEVELS.map((l) => [l.id, l])) as Record<
    ReproductionLevelId,
    ReproductionLevelDefinition
  >;

export interface ExternalReproductionAttestation {
  attested_by: string;
  attested_at: string;
  environment?: string;
  digest_matched: string;
  notes?: string;
}

export interface ScenarioComponentCoverage {
  parameters: "seeded" | "snapshot";
  narrative: "template" | "template with saved title" | "snapshot";
  analytical_outputs: "recomputed_match" | "mismatch_or_unavailable";
  generation_manifest: "present" | "missing";
}

export interface ScenarioReplayInput {
  id: string;
  issues: string[];
  parameters?: "seeded" | "snapshot";
  narrative?: "template" | "template with saved title" | "snapshot";
  integrityVerified?: boolean;
  externalAttestation?: ExternalReproductionAttestation | null;
}

export interface ClassifiedScenarioReproduction {
  id: string;
  level: ReproductionLevelId;
  label: string;
  localAssignable: boolean;
  components: ScenarioComponentCoverage;
  issues: string[];
}

export function isValidExternalAttestation(
  att: ExternalReproductionAttestation | null | undefined,
): boolean {
  return Boolean(
    att &&
      typeof att.attested_by === "string" &&
      att.attested_by.trim().length > 0 &&
      typeof att.attested_at === "string" &&
      att.attested_at.trim().length > 0 &&
      typeof att.digest_matched === "string" &&
      /^[0-9a-f]{64}$/i.test(att.digest_matched.trim()),
  );
}

/**
 * Classify a single scenario replay result into the 5-level OASIOS reproduction taxonomy.
 * Local replay never assigns `independently_reproduced` without a valid external attestation.
 */
export function classifyScenarioReproduction(
  input: ScenarioReplayInput,
): ClassifiedScenarioReproduction {
  const issues = Array.isArray(input.issues) ? input.issues : [];
  const integrityVerified = input.integrityVerified !== false;
  const parameters = input.parameters ?? "snapshot";
  const narrative = input.narrative ?? "snapshot";
  const hasMissingManifest = issues.some((i) => i.includes("generation fingerprint unavailable"));
  const hasMissingParamSet = issues.some((i) => i.includes("missing parameter set"));
  const hasAnalyticalIssue = issues.some(
    (i) =>
      i.includes("trajectory differs") ||
      i.includes("uncertainty_quantification differs") ||
      i.includes("structured_wildcards differs") ||
      i.includes("stored output mismatch"),
  );
  const components: ScenarioComponentCoverage = {
    parameters,
    narrative,
    analytical_outputs:
      hasAnalyticalIssue || hasMissingParamSet ? "mismatch_or_unavailable" : "recomputed_match",
    generation_manifest: hasMissingManifest ? "missing" : "present",
  };

  let level: ReproductionLevelId = "archived";
  if (integrityVerified) {
    level = "integrity_verified";
    if (issues.length === 0) {
      if (parameters === "seeded" && narrative.startsWith("template")) {
        level = "deterministically_regenerated";
      } else {
        level = "computationally_replayed";
      }
      if (isValidExternalAttestation(input.externalAttestation)) {
        level = "independently_reproduced";
      }
    }
  }

  return {
    id: input.id,
    level,
    label: REPRODUCTION_LEVEL_MAP[level].label,
    localAssignable: REPRODUCTION_LEVEL_MAP[level].localAssignable,
    components,
    issues,
  };
}

export interface ExperimentReproductionSummary {
  overall_level: ReproductionLevelId;
  overall_label: string;
  mixed_coverage: boolean;
  total_scenarios: number;
  by_level: Record<ReproductionLevelId, number>;
  parameters_seeded_count: number;
  parameters_snapshot_count: number;
  narrative_template_count: number;
  narrative_snapshot_count: number;
  analytical_match_count: number;
  issues_count: number;
  external_attestation_present: boolean;
}

/**
 * Summarize replay classifications conservatively: the overall level is the
 * lowest level across included scenarios so mixed snapshot/seeded experiments
 * never overstate reproduction coverage.
 */
export function summarizeExperimentReproduction(
  rows: ClassifiedScenarioReproduction[],
): ExperimentReproductionSummary {
  const by_level: Record<ReproductionLevelId, number> = {
    archived: 0,
    integrity_verified: 0,
    computationally_replayed: 0,
    deterministically_regenerated: 0,
    independently_reproduced: 0,
  };
  let parameters_seeded_count = 0;
  let parameters_snapshot_count = 0;
  let narrative_template_count = 0;
  let narrative_snapshot_count = 0;
  let analytical_match_count = 0;
  let issues_count = 0;
  let minRank = Infinity;
  let overall_level: ReproductionLevelId = "archived";

  for (const row of rows) {
    by_level[row.level] += 1;
    const rank = REPRODUCTION_LEVEL_MAP[row.level].rank;
    if (rank < minRank) {
      minRank = rank;
      overall_level = row.level;
    }
    if (row.components.parameters === "seeded") parameters_seeded_count += 1;
    else parameters_snapshot_count += 1;
    if (row.components.narrative.startsWith("template")) narrative_template_count += 1;
    else narrative_snapshot_count += 1;
    if (row.components.analytical_outputs === "recomputed_match") analytical_match_count += 1;
    issues_count += row.issues.length;
  }

  if (rows.length === 0) {
    overall_level = "archived";
  }
  const distinctLevels = Object.values(by_level).filter((c) => c > 0).length;

  return {
    overall_level,
    overall_label: REPRODUCTION_LEVEL_MAP[overall_level].label,
    mixed_coverage: distinctLevels > 1,
    total_scenarios: rows.length,
    by_level,
    parameters_seeded_count,
    parameters_snapshot_count,
    narrative_template_count,
    narrative_snapshot_count,
    analytical_match_count,
    issues_count,
    external_attestation_present: by_level.independently_reproduced > 0,
  };
}

/**
 * Lightweight pre-replay readiness indicator for UI tables based on stored metadata.
 * Never claims `computationally_replayed`, `deterministically_regenerated`, or
 * `independently_reproduced` without actual replay/attestation verification.
 */
export function assessStoredExperimentReproductionHint(input: {
  scenarioCount: number;
  missingManifestCount: number;
  deterministicTemplateCount: number;
  seededCount: number;
}): {
  level: ReproductionLevelId;
  label: string;
  detail: string;
} {
  if (input.scenarioCount === 0) {
    return {
      level: "archived",
      label: "Archived",
      detail: "No scenarios available to inspect.",
    };
  }
  if (input.missingManifestCount > 0) {
    return {
      level: "archived",
      label: "Archived (legacy)",
      detail: `${input.missingManifestCount} of ${input.scenarioCount} scenario(s) lack a generation fingerprint.`,
    };
  }
  if (input.seededCount === input.scenarioCount && input.deterministicTemplateCount === input.scenarioCount) {
    return {
      level: "integrity_verified",
      label: "Regenerable (unverified)",
      detail: "All scenarios carry fingerprints, seeds, and deterministic templates. Run offline replay to verify.",
    };
  }
  return {
    level: "integrity_verified",
    label: "Snapshot ready",
    detail: "Fingerprints present. Run offline replay to confirm analytical recomputation.",
  };
}

export interface PackageMetadataV1 {
  metadata_version: "1";
  app_revision: string;
  engine_version: string;
  source_revision: string;
  working_state: "clean" | "dirty" | "untracked_snapshot" | "browser_export";
  exported_at: string;
  runtime: string;
  config_fingerprint: string | null;
  random_seeds: number[];
  evidence_review_state: {
    generation_method: string;
    linked_evidence_scenarios: number;
    evidence_trace_present_count: number;
  };
  model_ids: string[];
  prompt_sha256_present_count: number;
  reproduction_coverage: {
    expected_scenarios: number | null;
    included_scenarios: number;
    missing_generation_manifest_count: number;
    missing_parameter_set_count: number;
    deterministic_template_count: number;
    snapshot_narrative_count: number;
    seeded_speculative_count: number;
  };
  known_missing_dependencies: string[];
  verification_results: {
    offline_replay_executed: boolean;
    external_attestation: ExternalReproductionAttestation | null;
    note: string;
  };
}

export interface ManifestLikeForMetadata {
  experiment: {
    generation_method?: string;
    random_seed?: number | null;
    model_names?: string[];
  };
  inventory?: {
    expected_scenarios?: number | null;
    missing_generation_manifest?: string[];
    missing_parameter_sets?: string[];
  };
  scenarios: Array<{
    random_seed?: number | null;
    generation_method?: string;
    model_name?: string;
    linked_signals?: unknown[];
    assembled_data?: {
      provenance?: Record<string, unknown>;
    };
  }>;
}

export function buildPackageMetadata(
  manifest: ManifestLikeForMetadata,
  options?: {
    sourceRevision?: string;
    workingState?: PackageMetadataV1["working_state"];
    runtime?: string;
    configFingerprint?: string | null;
    exportedAt?: string;
    externalAttestation?: ExternalReproductionAttestation | null;
    offlineReplayExecuted?: boolean;
  },
): PackageMetadataV1 {
  const scenarios = Array.isArray(manifest.scenarios) ? manifest.scenarios : [];
  const seeds = Array.from(
    new Set(
      [
        ...(typeof manifest.experiment.random_seed === "number" &&
        Number.isInteger(manifest.experiment.random_seed)
          ? [manifest.experiment.random_seed]
          : []),
        ...scenarios
          .map((s) => s.random_seed)
          .filter((v): v is number => typeof v === "number" && Number.isInteger(v)),
      ],
    ),
  ).sort((a, b) => a - b);

  const modelIds = Array.from(
    new Set(
      [
        ...(manifest.experiment.model_names ?? []),
        ...scenarios.map((s) => s.model_name).filter((m): m is string => Boolean(m)),
      ],
    ),
  ).sort();

  const missingManifestCount =
    manifest.inventory?.missing_generation_manifest?.length ??
    scenarios.filter(
      (s) => !Object.hasOwn(s.assembled_data?.provenance ?? {}, "generation_manifest"),
    ).length;

  const deterministicTemplateCount = scenarios.filter(
    (s) => s.model_name === "oasios-deterministic-template-v2",
  ).length;
  const seededSpeculativeCount = scenarios.filter(
    (s) =>
      s.generation_method === "speculative" &&
      typeof s.random_seed === "number" &&
      Number.isInteger(s.random_seed) &&
      !s.assembled_data?.provenance?.counterfactual_branch,
  ).length;
  const evidenceTraceCount = scenarios.filter((s) =>
    Boolean(s.assembled_data?.provenance?.parameter_trace),
  ).length;
  const linkedEvidenceCount = scenarios.filter(
    (s) => Array.isArray(s.linked_signals) && s.linked_signals.length > 0,
  ).length;
  const promptHashCount = scenarios.filter((s) =>
    Boolean(s.assembled_data?.provenance?.prompt_sha256),
  ).length;

  const knownMissing: string[] = [];
  if (missingManifestCount > 0) {
    knownMissing.push("generation_manifest_missing_for_some_scenarios");
  }
  if ((manifest.inventory?.missing_parameter_sets?.length ?? 0) > 0) {
    knownMissing.push("parameter_sets_missing");
  }
  if (deterministicTemplateCount < scenarios.length) {
    knownMissing.push("llm_or_non_template_narratives_preserved_as_snapshots");
  }
  if (linkedEvidenceCount > 0) {
    knownMissing.push("source_corpus_snapshot_not_refetched_during_offline_replay");
  }

  return {
    metadata_version: "1",
    app_revision: APP_REVISION,
    engine_version: ENGINE_COMPAT_VERSION,
    source_revision: options?.sourceRevision ?? "workspace-snapshot",
    working_state: options?.workingState ?? "browser_export",
    exported_at: options?.exportedAt ?? new Date().toISOString(),
    runtime: options?.runtime ?? (typeof navigator !== "undefined" ? "browser" : "node"),
    config_fingerprint: options?.configFingerprint ?? null,
    random_seeds: seeds,
    evidence_review_state: {
      generation_method: manifest.experiment.generation_method ?? "unknown",
      linked_evidence_scenarios: linkedEvidenceCount,
      evidence_trace_present_count: evidenceTraceCount,
    },
    model_ids: modelIds,
    prompt_sha256_present_count: promptHashCount,
    reproduction_coverage: {
      expected_scenarios: manifest.inventory?.expected_scenarios ?? null,
      included_scenarios: scenarios.length,
      missing_generation_manifest_count: missingManifestCount,
      missing_parameter_set_count: manifest.inventory?.missing_parameter_sets?.length ?? 0,
      deterministic_template_count: deterministicTemplateCount,
      snapshot_narrative_count: scenarios.length - deterministicTemplateCount,
      seeded_speculative_count: seededSpeculativeCount,
    },
    known_missing_dependencies: knownMissing,
    verification_results: {
      offline_replay_executed: options?.offlineReplayExecuted ?? false,
      external_attestation: isValidExternalAttestation(options?.externalAttestation)
        ? options!.externalAttestation!
        : null,
      note: "Exported metadata does not establish independent reproduction. Run `npm run research -- replay <file>` offline to verify computational outputs.",
    },
  };
}

export interface StandardReportMetadata {
  app_revision: string;
  engine_version: string;
  package_schema_version: "oasios-package-v1";
  manifest_schema_version: "experiment-manifest-v1";
  methods_reference: string;
  reproduction_guide: string;
  docs_index: string;
  epistemic_notice: string;
  reproduction_levels: ReproductionLevelId[];
}

export function buildStandardReportMetadata(): StandardReportMetadata {
  return {
    app_revision: APP_REVISION,
    engine_version: ENGINE_COMPAT_VERSION,
    package_schema_version: "oasios-package-v1",
    manifest_schema_version: "experiment-manifest-v1",
    methods_reference: "docs/methods-and-limitations.md",
    reproduction_guide: "docs/research-packages.md",
    docs_index: "docs/README.md",
    epistemic_notice:
      "Model-derived indices and simulated trajectories are exploratory scenario outputs, not empirically calibrated probabilities. Independent human review and prospective evaluation remain open.",
    reproduction_levels: REPRODUCTION_LEVELS.map((l) => l.id),
  };
}
