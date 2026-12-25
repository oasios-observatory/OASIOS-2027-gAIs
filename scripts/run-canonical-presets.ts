import { outputChecks } from "../server/researchIntegrity.ts";
import fs from "node:fs";
import path from "node:path";
import { generateControlledScenarioStateless } from "../server/controlledEngine.ts";
import { CONTROLLED_PRESETS } from "../server/controlledPresets.ts";
import { validateParametersDetailed } from "../server/parameterRules.ts";

interface CanonicalPresetRunResult {
  preset_id: string;
  preset_version: string;
  preset_class: "coherent_extreme" | "boundary_corner";
  coverage_group: "coherent_extreme" | "boundary_corner" | "tail_risk";
  preset_content_hash: string;
  intent: string;
  validator_valid: boolean;
  validator_errors: string[];
  rule_warnings: number;
  auto_repaired: boolean;
  repaired_rules: string[];
  scenario_status: string;
  checks: ReturnType<typeof outputChecks>;
  random_seed: number;
  generation_manifest: unknown;
  empirical_coverage_ratio: number | null;
  target_horizon_years: number;
  max_alignment_lag: number | null;
  peak_flashpoint_risk: number | null;
  transition_regime: string;
  regime_tags: string[];
}

async function main() {
  const pkgPath = path.resolve(process.cwd(), "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
  const engineVersion = pkg.version ?? "0.1.0";
  const generatedAt = new Date().toISOString();
  const safeTs = generatedAt.replace(/[:.]/g, "-");

  const results: CanonicalPresetRunResult[] = [];
  for (let i = 0; i < CONTROLLED_PRESETS.length; i += 1) {
    const preset = CONTROLLED_PRESETS[i];
    const check = validateParametersDetailed(preset.parameters);
    const out = await generateControlledScenarioStateless({
      configuration_mode: "extreme_preset",
      preset_id: preset.id,
      experimental_role: preset.experimental_role,
      parameters: preset.parameters,
      parameters_locked: true,
      apply_auto_repair: false,
      use_ollama: false,
      random_seed: 10000 + i,
    });

    const tr = out.scenario.assembled_data.trajectory;
    const uq = out.scenario.assembled_data.uncertainty_quantification;
    results.push({
      preset_id: preset.id,
      preset_version: preset.version,
      preset_class: preset.preset_class,
      coverage_group: preset.coverage_group,
      preset_content_hash: preset.content_hash,
      intent: preset.intent,
      validator_valid: check.valid,
      validator_errors: check.errors,
      rule_warnings: check.softIssues.length,
      auto_repaired: out.generation_metadata.auto_repaired,
      repaired_rules: out.generation_metadata.repaired_rules,
      scenario_status: out.scenario.status,
      random_seed: 10000 + i,
      generation_manifest: out.scenario.assembled_data.provenance.generation_manifest,
      checks: outputChecks(out.scenario.assembled_data),
      empirical_coverage_ratio: uq?.empirical_coverage_ratio ?? null,
      target_horizon_years: out.scenario.structured_data.ai_capability_progression.horizon_years,
      max_alignment_lag: tr?.max_alignment_lag ?? null,
      peak_flashpoint_risk: tr?.peak_flashpoint_risk ?? null,
      transition_regime: tr?.transition_regime ?? "unknown",
      regime_tags: [...out.scenario.assembled_data.scenario.regime_tags],
    });
  }

  const snapshot = {
    schema_version: "canonical-presets-snapshot-v1",
    label: "counterfactual / stress test under chosen inputs",
    excluded_from_pooled_stats: true,
    engine_version: engineVersion,
    trajectory_schema_version: "traj-v1.0",
    uq_schema_version: "uq-v1.0",
    narrative_mode: "deterministic_template (use_ollama: false)",
    generated_at: generatedAt,
    preset_count: results.length,
    all_valid: results.every((r) => r.validator_valid),
    all_scenarios_validated: results.every(r => r.scenario_status === "validated"),
    outputs_complete: results.every(r => Object.values(r.checks).every(Boolean)),
    coverage_counts: {
      coherent_extreme: results.filter((r) => r.coverage_group === "coherent_extreme").length,
      tail_risk: results.filter((r) => r.coverage_group === "tail_risk").length,
      boundary_corner: results.filter((r) => r.coverage_group === "boundary_corner").length,
    },
    results,
  };

  const reportsDir = path.resolve(process.cwd(), "reports");
  fs.mkdirSync(reportsDir, { recursive: true });
  const outPath = path.join(reportsDir, `canonical-presets-${safeTs}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

  console.log(
    `[canonical-presets] Wrote ${results.length} deterministic preset runs (all_valid=${snapshot.all_valid}) -> ${path.relative(process.cwd(), outPath)}`
  );
  if (!snapshot.all_valid || !snapshot.outputs_complete || !snapshot.all_scenarios_validated) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[canonical-presets] Failed:", err);
  process.exitCode = 1;
});
