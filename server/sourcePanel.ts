import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/utils/packageEncoding.ts";

export interface SourcePanelEntry {
  feed_id: string;
  tier: "core" | "supplemental";
  root_domain: string;
  is_digest_or_aggregator: boolean;
}

export interface SourcePanelV1 {
  schema_version: "dvl-source-panel-v1";
  panel_version: string;
  description: string;
  sources: SourcePanelEntry[];
}

export interface LoadedSourcePanel {
  panel: SourcePanelV1;
  panel_sha256: string;
  source_path: string;
}

export const DEFAULT_SOURCE_PANEL_PATH = "config/dvl/source_panel_v1.json";

export function computeSourcePanelSha256(panel: SourcePanelV1): string {
  return crypto.createHash("sha256").update(canonicalJson(panel)).digest("hex");
}

export function validateSourcePanel(
  panel: SourcePanelV1,
  knownFeedIds?: Set<string>
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!panel || typeof panel !== "object") {
    return { ok: false, errors: ["Source panel must be a JSON object."] };
  }
  if (panel.schema_version !== "dvl-source-panel-v1") {
    errors.push(`Invalid schema_version "${String(panel.schema_version)}" (expected "dvl-source-panel-v1").`);
  }
  if (typeof panel.panel_version !== "string" || !panel.panel_version.trim()) {
    errors.push("panel_version must be a non-empty string.");
  }
  if (!Array.isArray(panel.sources) || panel.sources.length === 0) {
    errors.push("sources must be a non-empty array.");
    return { ok: false, errors };
  }

  const seen = new Set<string>();
  for (let i = 0; i < panel.sources.length; i += 1) {
    const entry = panel.sources[i];
    if (!entry || typeof entry.feed_id !== "string" || !entry.feed_id.trim()) {
      errors.push(`sources[${i}]: feed_id must be a non-empty string.`);
      continue;
    }
    if (seen.has(entry.feed_id)) {
      errors.push(`sources[${i}]: duplicate feed_id "${entry.feed_id}".`);
    }
    seen.add(entry.feed_id);

    if (knownFeedIds && !knownFeedIds.has(entry.feed_id)) {
      errors.push(`sources[${i}]: unknown feed_id "${entry.feed_id}" not found in seed feeds.`);
    }
    if (entry.tier !== "core" && entry.tier !== "supplemental") {
      errors.push(`sources[${i}]: invalid tier "${String(entry.tier)}".`);
    }
    if (typeof entry.root_domain !== "string" || !entry.root_domain.trim()) {
      errors.push(`sources[${i}]: missing root_domain for "${entry.feed_id}".`);
    }
    if (typeof entry.is_digest_or_aggregator !== "boolean") {
      errors.push(`sources[${i}]: is_digest_or_aggregator must be a boolean for "${entry.feed_id}".`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function loadSourcePanel(panelPath = DEFAULT_SOURCE_PANEL_PATH): LoadedSourcePanel {
  const resolved = path.resolve(process.cwd(), panelPath);
  const raw = JSON.parse(fs.readFileSync(resolved, "utf8")) as SourcePanelV1;
  return {
    panel: raw,
    panel_sha256: computeSourcePanelSha256(raw),
    source_path: resolved,
  };
}

export function getPanelEntryByFeedId(panel: SourcePanelV1): Map<string, SourcePanelEntry> {
  return new Map(panel.sources.map((s) => [s.feed_id, s]));
}
