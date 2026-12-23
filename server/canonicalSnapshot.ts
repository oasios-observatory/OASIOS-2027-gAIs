import fs from "node:fs/promises";
import path from "node:path";
import { CONTROLLED_PRESETS } from "./controlledPresets.ts";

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
  const engine = JSON.parse(await fs.readFile("package.json", "utf8")).version;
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
        };
      });
      latest = stamp;
      snapshot = {
        generated_at: v.generated_at,
        engine_version: v.engine_version,
        results,
        compatible:
          v.engine_version === engine &&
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
