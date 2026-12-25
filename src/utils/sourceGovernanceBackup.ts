import { STATUS_META_BY_VALUE } from "../constants/sourceGovernance.ts";
import type { SourceGovernanceOverride, SourceReviewStatus } from "../types";

export const SOURCE_GOVERNANCE_BACKUP_SCHEMA = "oasios-source-governance-backup-v1";
export const MAX_GOVERNANCE_BACKUP_BYTES = 5 * 1024 * 1024;

export interface SourceGovernanceBackupFile {
  schema_version: typeof SOURCE_GOVERNANCE_BACKUP_SCHEMA;
  exported_at: string;
  override_count: number;
  overrides: SourceGovernanceOverride[];
}

export interface ParsedGovernanceBackup {
  schemaVersion: string;
  overrides: SourceGovernanceOverride[];
  skipped: Array<{ index: number; reason: string }>;
}

export function normalizeGovernanceSlug(raw: string): string {
  const s = (raw || "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (s.includes("mit_technology_review") || s.includes("mit_tech_review")) {
    return "mit_tech_review";
  }
  if (s.includes("ars_technica")) return "ars_technica";
  if (s.includes("import_ai")) return "import_ai";
  if (s.includes("huggingface_community") || s === "huggingface_blog") {
    return "huggingface_blog";
  }
  if (s.includes("huggingface")) return "huggingface";
  if (s.includes("alignment_forum")) return "alignment_forum";
  if (s.includes("hackernews") || s === "hn") return "hackernews";
  if (s.includes("arxiv")) return "arxiv";
  if (s.includes("github")) return "github";
  if (s.includes("openai")) return "openai";
  if (s.includes("deepmind")) return "deepmind";
  if (s.includes("google_research")) return "google_research";
  if (s.includes("microsoft_research")) return "microsoft_research";
  if (s.includes("nvidia")) return "nvidia";
  if (s.includes("meta_engineering")) return "meta_engineering";
  if (s.includes("aws_ml") || s.includes("aws_machine_learning")) return "aws_ml";
  if (s.includes("bair") || s.includes("berkeley_ai")) return "bair";
  if (s.includes("lesswrong") || s.includes("less_wrong")) return "lesswrong";
  if (s.includes("simon_willison")) return "simon_willison_s_weblog";
  if (s.includes("electronic_frontier_foundation") || s === "eff") {
    return "electronic_frontier_foundation";
  }
  if (s.includes("singularity_hub")) return "singularity_hub";
  if (s.includes("ai_impacts")) return "ai_impacts";
  return s || "unknown";
}

function cleanOptionalString(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, maxLen) : undefined;
}

export function buildSourceGovernanceBackup(
  overrides: SourceGovernanceOverride[],
  exportedAt = new Date().toISOString(),
): SourceGovernanceBackupFile {
  const bySlug = new Map<string, SourceGovernanceOverride>();
  for (const ov of overrides) {
    const slug = normalizeGovernanceSlug(ov.slug);
    if (!slug || slug === "unknown") continue;
    if (!STATUS_META_BY_VALUE.has(ov.review_status)) continue;
    bySlug.set(slug, {
      slug,
      review_status: ov.review_status,
      ...(cleanOptionalString(ov.display_name, 160)
        ? { display_name: cleanOptionalString(ov.display_name, 160) }
        : {}),
      ...(cleanOptionalString(ov.license_terms, 400)
        ? { license_terms: cleanOptionalString(ov.license_terms, 400) }
        : {}),
      ...(cleanOptionalString(ov.independence_group, 120)
        ? { independence_group: cleanOptionalString(ov.independence_group, 120) }
        : {}),
      ...(cleanOptionalString(ov.editorial_note, 1000)
        ? { editorial_note: cleanOptionalString(ov.editorial_note, 1000) }
        : {}),
      ...(cleanOptionalString(ov.verified_at, 64)
        ? { verified_at: cleanOptionalString(ov.verified_at, 64) }
        : {}),
    });
  }
  const sorted = [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  return {
    schema_version: SOURCE_GOVERNANCE_BACKUP_SCHEMA,
    exported_at: exportedAt,
    override_count: sorted.length,
    overrides: sorted,
  };
}

export function parseSourceGovernanceBackup(rawJson: string): ParsedGovernanceBackup {
  if (typeof rawJson !== "string" || !rawJson.trim()) {
    throw new Error("Selected file is empty.");
  }
  if (rawJson.length > MAX_GOVERNANCE_BACKUP_BYTES) {
    throw new Error("Backup file exceeds the 5 MB limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON file. Choose an exported source verification JSON backup.");
  }

  let schemaVersion = "raw-array";
  let entries: unknown[];

  if (Array.isArray(parsed)) {
    entries = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (obj.schema_version !== undefined) {
      if (obj.schema_version !== SOURCE_GOVERNANCE_BACKUP_SCHEMA) {
        throw new Error(
          `Unsupported backup schema version "${String(obj.schema_version)}". Expected "${SOURCE_GOVERNANCE_BACKUP_SCHEMA}".`,
        );
      }
      schemaVersion = String(obj.schema_version);
    }
    if (!Array.isArray(obj.overrides)) {
      throw new Error("Backup JSON is missing an 'overrides' array.");
    }
    entries = obj.overrides;
  } else {
    throw new Error("Backup JSON must be an object with an 'overrides' array or an array of overrides.");
  }

  const bySlug = new Map<string, SourceGovernanceOverride>();
  const skipped: Array<{ index: number; reason: string }> = [];

  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i];
    if (!item || typeof item !== "object") {
      skipped.push({ index: i, reason: "Entry is not an object." });
      continue;
    }
    const rec = item as Record<string, unknown>;
    const rawSlug = typeof rec.slug === "string" ? rec.slug : "";
    const slug = normalizeGovernanceSlug(rawSlug);
    if (!rawSlug.trim() || !slug || slug === "unknown") {
      skipped.push({ index: i, reason: "Missing or invalid source slug." });
      continue;
    }
    const status = typeof rec.review_status === "string" ? rec.review_status.trim() : "";
    if (!STATUS_META_BY_VALUE.has(status)) {
      skipped.push({
        index: i,
        reason: `Unknown review_status "${status || "(empty)"}" for "${slug}".`,
      });
      continue;
    }
    const verifiedAt = cleanOptionalString(rec.verified_at, 64);
    const displayName = cleanOptionalString(rec.display_name, 160);
    const licenseTerms = cleanOptionalString(rec.license_terms, 400);
    const independenceGroup = cleanOptionalString(rec.independence_group, 120);
    const editorialNote = cleanOptionalString(rec.editorial_note, 1000);

    const normalized: SourceGovernanceOverride = {
      slug,
      review_status: status as SourceReviewStatus,
      ...(displayName ? { display_name: displayName } : {}),
      ...(licenseTerms ? { license_terms: licenseTerms } : {}),
      ...(independenceGroup ? { independence_group: independenceGroup } : {}),
      ...(editorialNote ? { editorial_note: editorialNote } : {}),
      ...(verifiedAt ? { verified_at: verifiedAt } : {}),
    };

    const existing = bySlug.get(slug);
    if (
      !existing ||
      !existing.verified_at ||
      (verifiedAt && verifiedAt >= existing.verified_at) ||
      !verifiedAt
    ) {
      bySlug.set(slug, normalized);
    }
  }

  return {
    schemaVersion,
    overrides: [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
    skipped,
  };
}
