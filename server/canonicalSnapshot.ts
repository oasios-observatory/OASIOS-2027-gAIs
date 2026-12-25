import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONTROLLED_PRESETS } from "./controlledPresets.ts";

const PACKAGE_JSON_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "package.json",
);

async function readEngineVersion(): Promise<string> {
  try {
    const pkg = JSON.parse(await fs.readFile(PACKAGE_JSON_PATH, "utf8")) as {
      version?: unknown;
    };
    return typeof pkg.version === "string" && pkg.version ? pkg.version : "unknown";
  } catch {
    return "unknown";
  }
}

export async function latestCanonical(dir = path.resolve("reports")) {
  const manifest = CONTROLLED_PRESETS.map(
    ({ id, version, content_hash, label, coverage_group, intent }) => ({
      id,
      version,
      content_hash,
      label,
      coverage_group,
      intent,
    }),
  );
  const files = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const engine = await readEngineVersion();
  let latest = -Infinity;
  let snapshot = null;
  for (const entry of files) {
    if (!entry.isFile() || !/^canonical-presets-[\w.-]+\.json$/.test(entry.name)) continue;
    try {
      const v = JSON.parse(await fs.readFile(path.join(dir, entry.name), "utf8"));
      const stamp = Date.parse(v.generated_at);
      if (
        !Number.isFinite(stamp) ||
        stamp <= latest ||
        v.schema_version !== "canonical-presets-snapshot-v1" ||
        v.excluded_from_pooled_stats !== true ||
        typeof v.engine_version !== "string" ||
        !Array.isArray(v.results) ||
        !v.results.length ||
        v.results.length !== v.preset_count
      )
        continue;
      const ids = new Set<string>();
      const results = v.results.map((r: Record<string, unknown>) => {
        const {
          preset_id,
          preset_content_hash,
          preset_version,
          validator_valid,
          scenario_status,
          target_horizon_years,
          rule_warnings,
          max_alignment_lag,
          peak_flashpoint_risk,
          transition_regime,
        } = r;
        if (
          typeof preset_id !== "string" ||
          !preset_id ||
          ids.has(preset_id) ||
          typeof preset_content_hash !== "string" ||
          !/^[a-f0-9]{64}$/.test(preset_content_hash) ||
          typeof preset_version !== "string" ||
          typeof validator_valid !== "boolean" ||
          typeof scenario_status !== "string" ||
          !Number.isFinite(target_horizon_years)
        )
          throw Error("Invalid result");
        ids.add(preset_id);
        return {
          preset_id,
          preset_content_hash,
          preset_version,
          validator_valid,
          scenario_status,
          target_horizon_years,
          empirical_coverage_ratio:
            typeof r.empirical_coverage_ratio === "number" && r.empirical_coverage_ratio >= 0 &&
              r.empirical_coverage_ratio <= 1 ? r.empirical_coverage_ratio : null,
          ...(typeof rule_warnings === "number" && Number.isFinite(rule_warnings)
            ? { rule_warnings }
            : {}),
          ...(typeof max_alignment_lag === "number" && Number.isFinite(max_alignment_lag)
            ? { max_alignment_lag }
            : {}),
          ...(typeof peak_flashpoint_risk === "number" && Number.isFinite(peak_flashpoint_risk)
            ? { peak_flashpoint_risk }
            : {}),
          ...(typeof transition_regime === "string" && transition_regime
            ? { transition_regime }
            : {}),
        };
      });
      latest = stamp;
      snapshot = {
        generated_at: v.generated_at,
        engine_version: v.engine_version,
        all_valid: results.every((r: { validator_valid: boolean }) => r.validator_valid),
        all_scenarios_validated: results.every((r: { scenario_status: string }) => r.scenario_status === "validated"),
        outputs_complete: typeof v.outputs_complete === "boolean" ? v.outputs_complete : null,
        results,
        compatible:
          v.engine_version === engine &&
          v.outputs_complete !== false &&
          results.every((r: { scenario_status: string }) => r.scenario_status === "validated") &&
          results.every((r: { validator_valid: boolean }) => r.validator_valid) &&
          manifest.length === ids.size &&
          manifest.every((p) =>
            results.some(
              (r: Record<string, unknown>) =>
                r.preset_id === p.id &&
                r.preset_version === p.version &&
                r.preset_content_hash === p.content_hash,
            ),
          ),
      };
    } catch {
      continue;
    }
  }
  return { manifest, snapshot, engine };
}
