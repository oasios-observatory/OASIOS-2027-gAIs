import { evidenceTime } from "./evidenceTime.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { APP_REVISION } from "../src/constants/version.ts";

export type FeedConnectorKind =
  | "arxiv"
  | "huggingface"
  | "github"
  | "alignment_forum"
  | "hackernews"
  | "rss_atom";

export const ALL_FEED_CATEGORIES = [
  "Tech Company Blogs",
  "Research Labs",
  "Tech & AI News",
  "Academic & Preprints",
  "All Rights Reserved",
  "Custom Feeds",
] as const;

export type FeedCategory = (typeof ALL_FEED_CATEGORIES)[number];

export function isValidFeedCategory(value: unknown): value is FeedCategory {
  return (
    typeof value === "string" &&
    (ALL_FEED_CATEGORIES as readonly string[]).includes(value)
  );
}

export interface FeedSourceRecord {
  id: string;
  name: string;
  category: FeedCategory;
  kind: FeedConnectorKind;
  source_slug?: string;
  url: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
  last_synced_at: string | null;
  last_status: "idle" | "ok" | "error";
  last_error: string | null;
  last_fetched_count: number;
  last_ingested_count: number;
  last_duplicate_count: number;
}

export interface RawFeedItem {
  title: string;
  content: string;
  source_name: string;
  source_url: string | null;
  signal_type: string;
  publication_date: string | null;
}

export const ALL_SOURCE_REVIEW_STATUSES = [
  "peer_reviewed_journal",
  "government_regulatory_agency",
  "standards_body_publication",
  "independent_think_tank",
  "benchmark_evaluation_org",
  "verified_dataset_registry",
  "editorial_journalism",
  "expert_moderated_forum",
  "analyst_curated_newsletter",
  "academic_lab_blog",
  "preprint_unreviewed",
  "community_curated",
  "open_source_maintainer_release",
  "technical_documentation",
  "vendor_primary_disclosure",
  "vendor_research_blog",
  "regulatory_filing_or_earnings",
  "crowd_submitted_unverified",
  "prediction_market_signal",
  "unreviewed_code_artifact",
  "social_media_unverified",
  "unverified_external",
] as const;

export type SourceReviewStatus = (typeof ALL_SOURCE_REVIEW_STATUSES)[number];

export const UNVERIFIED_SOURCE_REVIEW_STATUSES = new Set<string>([
  "crowd_submitted_unverified",
  "prediction_market_signal",
  "unreviewed_code_artifact",
  "social_media_unverified",
  "unverified_external",
]);

export function getSourceReviewWeightMultiplier(reviewStatus: string): number {
  if (
    reviewStatus === "unreviewed_code_artifact" ||
    reviewStatus === "social_media_unverified"
  ) {
    return 0.45;
  }
  if (UNVERIFIED_SOURCE_REVIEW_STATUSES.has(reviewStatus)) {
    return 0.65;
  }
  return 1.05;
}

export function isValidSourceReviewStatus(value: unknown): value is SourceReviewStatus {
  return (
    typeof value === "string" &&
    (ALL_SOURCE_REVIEW_STATUSES as readonly string[]).includes(value)
  );
}

export interface SourceGovernanceOverride {
  slug: string;
  review_status: SourceReviewStatus;
  display_name?: string;
  license_terms?: string;
  independence_group?: string;
  editorial_note?: string;
  verified_at?: string;
}

export interface SourceGovernanceEntry {
  source_name: string;
  display_name: string;
  license_terms: string;
  review_status: SourceReviewStatus;
  independence_group: string;
  editorial_note: string;
  is_override?: boolean;
  verified_at?: string;
}

const SOURCE_GOVERNANCE_REGISTRY: Record<string, SourceGovernanceEntry> = {
  arxiv: {
    source_name: "arxiv",
    display_name: "arXiv Preprints",
    license_terms: "arXiv Non-Exclusive / CC BY Preprint Abstract",
    review_status: "preprint_unreviewed",
    independence_group: "academic_preprints",
    editorial_note: "Author-submitted preprints prior to formal peer review.",
  },
  huggingface: {
    source_name: "huggingface",
    display_name: "Hugging Face Daily Papers",
    license_terms: "Apache-2.0 / Community Metadata API",
    review_status: "community_curated",
    independence_group: "huggingface_ecosystem",
    editorial_note: "Curated daily AI papers linking back to arXiv preprints.",
  },
  huggingface_blog: {
    source_name: "huggingface_blog",
    display_name: "Hugging Face Community Blog",
    license_terms: "Public RSS Abstract / Hugging Face Terms",
    review_status: "community_curated",
    independence_group: "huggingface_ecosystem",
    editorial_note: "Open-weights ecosystem technical posts and model cards.",
  },
  alignment_forum: {
    source_name: "alignment_forum",
    display_name: "AI Alignment Forum",
    license_terms: "Author-Retained Web Feed (Abstract Only)",
    review_status: "expert_moderated_forum",
    independence_group: "alignment_research_community",
    editorial_note: "Moderated technical alignment and safety research forum.",
  },
  github: {
    source_name: "github",
    display_name: "GitHub Public Repositories",
    license_terms: "GitHub REST Metadata (Per-Repo OSS Licenses)",
    review_status: "unreviewed_code_artifact",
    independence_group: "open_source_repositories",
    editorial_note: "Unreviewed repository metadata filtered by search query.",
  },
  hackernews: {
    source_name: "hackernews",
    display_name: "Hacker News (Algolia)",
    license_terms: "HN / Algolia API (Third-Party Links, Unverified)",
    review_status: "crowd_submitted_unverified",
    independence_group: "community_aggregators",
    editorial_note: "Crowd-submitted links; high non-AI/Show-HN noise risk.",
  },
  mit_tech_review: {
    source_name: "mit_tech_review",
    display_name: "MIT Technology Review AI",
    license_terms: "All Rights Reserved (RSS Headline/Abstract Only)",
    review_status: "editorial_journalism",
    independence_group: "mit_tech_review_media",
    editorial_note: "Edited technology journalism; commercial copyright applies.",
  },
  ars_technica: {
    source_name: "ars_technica",
    display_name: "Ars Technica Tech Lab",
    license_terms: "Conde Nast / All Rights Reserved (RSS Abstract Only)",
    review_status: "editorial_journalism",
    independence_group: "conde_nast_media",
    editorial_note: "Edited technology reporting; commercial copyright applies.",
  },
  import_ai: {
    source_name: "import_ai",
    display_name: "Import AI Newsletter",
    license_terms: "Author Newsletter / Substack RSS (Abstract Only)",
    review_status: "analyst_curated_newsletter",
    independence_group: "import_ai_newsletter",
    editorial_note: "Independent weekly curation often referencing arXiv/labs.",
  },
  openai: {
    source_name: "openai",
    display_name: "OpenAI News & Research",
    license_terms: "OpenAI Terms (RSS Abstract Only)",
    review_status: "vendor_primary_disclosure",
    independence_group: "openai_corporate",
    editorial_note: "Primary frontier lab announcements (corporate bias).",
  },
  deepmind: {
    source_name: "deepmind",
    display_name: "Google DeepMind Blog",
    license_terms: "Google Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "alphabet_google",
    editorial_note: "Shares parent corporate independence group with Google Research.",
  },
  google_research: {
    source_name: "google_research",
    display_name: "Google Research Blog",
    license_terms: "Google Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "alphabet_google",
    editorial_note: "Shares parent corporate independence group with DeepMind.",
  },
  microsoft_research: {
    source_name: "microsoft_research",
    display_name: "Microsoft Research Blog",
    license_terms: "Microsoft Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "microsoft_corporate",
    editorial_note: "Corporate AI research communications.",
  },
  nvidia: {
    source_name: "nvidia",
    display_name: "NVIDIA Technical & AI Blog",
    license_terms: "NVIDIA Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "nvidia_corporate",
    editorial_note: "Hardware vendor announcements and engineering notes.",
  },
  meta_engineering: {
    source_name: "meta_engineering",
    display_name: "Meta Engineering & AI",
    license_terms: "Meta Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "meta_corporate",
    editorial_note: "Corporate AI infrastructure and open-weights blog.",
  },
  aws_ml: {
    source_name: "aws_ml",
    display_name: "AWS Machine Learning Blog",
    license_terms: "Amazon Web Services Terms (RSS Abstract Only)",
    review_status: "vendor_research_blog",
    independence_group: "amazon_aws",
    editorial_note: "Cloud compute vendor blog.",
  },
  bair: {
    source_name: "bair",
    display_name: "Berkeley AI Research (BAIR)",
    license_terms: "UC Berkeley Academic Blog (Abstract Only)",
    review_status: "academic_lab_blog",
    independence_group: "uc_berkeley_bair",
    editorial_note: "University research group blog.",
  },
  lesswrong: {
    source_name: "lesswrong",
    display_name: "LessWrong",
    license_terms: "Author-Retained / CC BY-NC-SA RSS Abstract",
    review_status: "community_curated",
    independence_group: "lesswrong_community",
    editorial_note: "Community-curated rationality and AI strategy forum; distinct from Alignment Forum.",
  },
  simon_willison_s_weblog: {
    source_name: "simon_willison_s_weblog",
    display_name: "Simon Willison's Weblog",
    license_terms: "Author Weblog / RSS Abstract Only",
    review_status: "analyst_curated_newsletter",
    independence_group: "simon_willison_blog",
    editorial_note: "Independent practitioner commentary on LLM engineering and open-weights tools.",
  },
  electronic_frontier_foundation: {
    source_name: "electronic_frontier_foundation",
    display_name: "Electronic Frontier Foundation (EFF)",
    license_terms: "CC BY 3.0 US / EFF RSS Abstract",
    review_status: "editorial_journalism",
    independence_group: "eff_digital_rights",
    editorial_note: "Nonprofit digital rights policy analysis and legal commentary.",
  },
  singularity_hub: {
    source_name: "singularity_hub",
    display_name: "Singularity Hub",
    license_terms: "All Rights Reserved (RSS Abstract Only)",
    review_status: "editorial_journalism",
    independence_group: "singularity_university_media",
    editorial_note: "Edited science and technology media; commercial copyright applies.",
  },
  ai_impacts: {
    source_name: "ai_impacts",
    display_name: "AI Impacts",
    license_terms: "Research Nonprofit Publication (RSS Abstract Only)",
    review_status: "academic_lab_blog",
    independence_group: "ai_impacts_research",
    editorial_note: "Independent research organization studying AI timelines and historical analogies.",
  },
  manual_feed: {
    source_name: "manual_feed",
    display_name: "Manual Observatory Entry",
    license_terms: "Operator-Supplied Citation",
    review_status: "unverified_external",
    independence_group: "operator_curation",
    editorial_note: "Manually ingested analyst artifact.",
  },
};

export function normalizeSourceSlug(rawSourceName: string): string {
  const s = (rawSourceName || "unknown")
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

const runtimeGovernanceOverrides = new Map<string, SourceGovernanceOverride>();
const requestGovernanceOverrides = new AsyncLocalStorage<
  Map<string, SourceGovernanceOverride> | null
>();

export function normalizeGovernanceOverrides(
  raw: unknown
): SourceGovernanceOverride[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.values(raw as Record<string, unknown>)
      : [];
  const normalized: SourceGovernanceOverride[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawSlug = typeof obj.slug === "string" ? obj.slug : "";
    const slug = normalizeSourceSlug(rawSlug);
    if (!slug || slug === "unknown") continue;
    if (!isValidSourceReviewStatus(obj.review_status)) continue;
    const ov: SourceGovernanceOverride = {
      slug,
      review_status: obj.review_status,
    };
    if (typeof obj.display_name === "string" && obj.display_name.trim()) {
      ov.display_name = obj.display_name.trim().slice(0, 160);
    }
    if (typeof obj.license_terms === "string" && obj.license_terms.trim()) {
      ov.license_terms = obj.license_terms.trim().slice(0, 240);
    }
    if (typeof obj.independence_group === "string" && obj.independence_group.trim()) {
      ov.independence_group = obj.independence_group
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 120);
    }
    if (typeof obj.editorial_note === "string") {
      const note = obj.editorial_note.trim().slice(0, 500);
      if (note) ov.editorial_note = note;
    }
    if (typeof obj.verified_at === "string" && obj.verified_at.trim()) {
      ov.verified_at = obj.verified_at.trim().slice(0, 64);
    }
    normalized.push(ov);
  }
  return normalized;
}

export function setSourceGovernanceOverrides(
  overrides: SourceGovernanceOverride[]
): void {
  runtimeGovernanceOverrides.clear();
  for (const ov of normalizeGovernanceOverrides(overrides)) {
    runtimeGovernanceOverrides.set(ov.slug, ov);
  }
}

export function getSourceGovernanceOverrides(): SourceGovernanceOverride[] {
  return [...runtimeGovernanceOverrides.values()].map((o) => ({ ...o }));
}

export function getBuiltinSourceGovernanceRegistry(): SourceGovernanceEntry[] {
  return Object.values(SOURCE_GOVERNANCE_REGISTRY).map((entry) => ({ ...entry }));
}

export function withSourceGovernanceOverrides<T>(
  overrides: SourceGovernanceOverride[] | Record<string, SourceGovernanceOverride> | null | undefined,
  fn: () => T
): T {
  const list = normalizeGovernanceOverrides(overrides);
  if (overrides === undefined) {
    return fn();
  }
  const map = new Map<string, SourceGovernanceOverride>();
  for (const ov of list) {
    map.set(ov.slug, ov);
  }
  return requestGovernanceOverrides.run(map, fn);
}

export function getSourceGovernance(sourceName: string): SourceGovernanceEntry {
  const slug = normalizeSourceSlug(sourceName);
  const baseFound = SOURCE_GOVERNANCE_REGISTRY[slug];
  const base: SourceGovernanceEntry = baseFound
    ? { ...baseFound, source_name: sourceName || baseFound.source_name }
    : {
        source_name: sourceName || "unknown",
        display_name: sourceName || "External Source",
        license_terms: "Unverified External Feed (Verify License/ToS Before Sync)",
        review_status: "unverified_external",
        independence_group: `external_${slug}`,
        editorial_note: "Custom or unrecognized source; license and independence unverified.",
      };

  const scoped = requestGovernanceOverrides.getStore();
  const override = scoped ? scoped.get(slug) : runtimeGovernanceOverrides.get(slug);
  if (!override) {
    return base;
  }

  return {
    ...base,
    display_name: override.display_name || base.display_name,
    license_terms: override.license_terms || base.license_terms,
    review_status: override.review_status,
    independence_group: override.independence_group || base.independence_group,
    editorial_note:
      override.editorial_note !== undefined ? override.editorial_note : base.editorial_note,
    is_override: true,
    verified_at: override.verified_at,
  };
}

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const ROBOTS_MAX_BYTES = 64 * 1024;
const ROBOTS_TIMEOUT_MS = 4000;
const ROBOTS_CACHE_TTL_MS = 60 * 60 * 1000;
const MIN_HOST_INTERVAL_MS = 1000;
const FETCH_TIMEOUT_MS = 15000;
const FETCH_MAX_RETRIES = 1;
const FETCH_RETRY_DELAY_MS = 350;
const MAX_REDIRECTS = 5;
export const DEFAULT_FEED_SYNC_CONCURRENCY = 3;
export const MAX_EXCERPT_LENGTH = 480;
export const FEED_USER_AGENT =
  `OASIOS-Observatory/${APP_REVISION} (RSS/Atom Metadata Reader; excerpt-only; respects robots.txt)`;

interface CachedRobots {
  fetchedAt: number;
  rules: RobotsRules;
}

export interface RobotsRules {
  specific: Array<{ allow: boolean; path: string }>;
  wildcard: Array<{ allow: boolean; path: string }>;
}

const robotsCache = new Map<string, CachedRobots>();
const lastHostRequestAt = new Map<string, number>();

export function clearRobotsCache(): void {
  robotsCache.clear();
}

export function parseRobotsTxt(raw: string): RobotsRules {
  const specific: Array<{ allow: boolean; path: string }> = [];
  const wildcard: Array<{ allow: boolean; path: string }> = [];
  let activeGroups: Array<"specific" | "wildcard"> = [];
  let sawRuleInGroup = false;

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const directive = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (directive === "user-agent") {
      if (sawRuleInGroup) {
        activeGroups = [];
        sawRuleInGroup = false;
      }
      const ua = value.toLowerCase();
      if (ua === "oasios-observatory" || ua.startsWith("oasios-observatory/")) {
        activeGroups.push("specific");
      } else if (ua === "*") {
        activeGroups.push("wildcard");
      }
      continue;
    }

    if ((directive === "disallow" || directive === "allow") && activeGroups.length > 0) {
      sawRuleInGroup = true;
      if (!value) continue; // empty Disallow means allow all
      const rule = { allow: directive === "allow", path: value };
      for (const group of activeGroups) {
        if (group === "specific") specific.push(rule);
        else wildcard.push(rule);
      }
    }
  }

  return { specific, wildcard };
}

function robotsPatternMatches(pattern: string, targetPath: string): boolean {
  const anchoredEnd = pattern.endsWith("$");
  const core = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = core
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  const re = new RegExp(`^${escaped}${anchoredEnd ? "$" : ""}`);
  return re.test(targetPath);
}

export function isPathAllowedByRobots(rules: RobotsRules, pathAndSearch: string): boolean {
  const active = rules.specific.length > 0 ? rules.specific : rules.wildcard;
  if (active.length === 0) return true;

  let bestLength = -1;
  let allowed = true;
  for (const rule of active) {
    if (!robotsPatternMatches(rule.path, pathAndSearch)) continue;
    const score = rule.path.length;
    if (score > bestLength || (score === bestLength && rule.allow)) {
      bestLength = score;
      allowed = rule.allow;
    }
  }
  return allowed;
}

export async function isFeedUrlAllowedByRobots(
  feedUrl: string,
  options?: FetchTextOptions
): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(feedUrl);
  } catch {
    return true;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return true;
  }

  const origin = parsed.origin;
  const pathAndSearch = `${parsed.pathname || "/"}${parsed.search}`;
  const now = Date.now();
  let cached = robotsCache.get(origin);

  if (!cached || now - cached.fetchedAt >= ROBOTS_CACHE_TTL_MS) {
    try {
      const robotsBody = await fetchTextWithLimit(`${origin}/robots.txt`, "text/plain", {
        ...options,
        timeoutMs: ROBOTS_TIMEOUT_MS,
        maxBytes: ROBOTS_MAX_BYTES,
        retries: 0,
        skipHostSpacing: true,
      });
      cached = { fetchedAt: now, rules: parseRobotsTxt(robotsBody) };
    } catch {
      // RFC 9309: treat missing (404) or unreachable robots.txt as no disallow rules.
      cached = { fetchedAt: now, rules: { specific: [], wildcard: [] } };
    }
    robotsCache.set(origin, cached);
  }

  return isPathAllowedByRobots(cached.rules, pathAndSearch);
}

async function waitForHostSlot(origin: string): Promise<void> {
  const now = Date.now();
  const prev = lastHostRequestAt.get(origin) ?? 0;
  const nextAllowed = Math.max(now, prev + MIN_HOST_INTERVAL_MS);
  lastHostRequestAt.set(origin, nextAllowed);
  const waitMs = nextAllowed - now;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(items.length, Math.trunc(concurrency) || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

function isRetryableFeedError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as NodeJS.ErrnoException).code;
  if (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "EAI_AGAIN" ||
    code === "ENETUNREACH" ||
    code === "EHOSTUNREACH" ||
    code === "ECONNABORTED"
  ) {
    return true;
  }
  const msg = err.message.toLowerCase();
  if (
    msg.includes("socket hang up") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("eai_again") ||
    msg.includes("epipe") ||
    msg.includes("network socket disconnected")
  ) {
    return true;
  }
  return /\bhttp (429|502|503|504)\b/.test(msg);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type DnsRecord = { address: string; family: number };
export type DnsLookupFn = (hostname: string) => Promise<DnsRecord[]>;

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeResolvedUrl {
  url: URL;
  pinned?: PinnedAddress;
}

export interface SafeFetchRequest {
  url: URL;
  pinned?: PinnedAddress;
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  lookup: (
    hostname: string,
    options: unknown,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | DnsRecord[],
      family?: number
    ) => void
  ) => void;
}

export interface SafeFetchResponse {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface FetchTextOptions {
  lookup?: DnsLookupFn;
  maxRedirects?: number;
  timeoutMs?: number;
  maxBytes?: number;
  retries?: number;
  retryDelayMs?: number;
  skipHostSpacing?: boolean;
  requestFn?: (req: SafeFetchRequest) => Promise<SafeFetchResponse>;
}

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const records = await dns.lookup(hostname, { all: true });
  return records.map((r) => ({ address: r.address, family: r.family }));
};

function expandIpv6(rawIp: string): number[] | null {
  const withoutZone = rawIp.split("%")[0].toLowerCase();
  let working = withoutZone;

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:192.0.2.1) into two 16-bit hextets
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const ipv4Part = working.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Part)) return null;
    const octets = ipv4Part.split(".").map(Number);
    const h6 = ((octets[0] << 8) | octets[1]).toString(16);
    const h7 = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${h6}:${h7}`;
  }

  const dblParts = working.split("::");
  if (dblParts.length > 2) return null;

  const left = dblParts[0] ? dblParts[0].split(":").filter(Boolean) : [];
  const right =
    dblParts.length === 2 && dblParts[1]
      ? dblParts[1].split(":").filter(Boolean)
      : [];

  let hexParts: string[];
  if (dblParts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    hexParts = [...left, ...Array(missing).fill("0"), ...right];
  } else {
    if (left.length !== 8) return null;
    hexParts = left;
  }

  if (hexParts.length !== 8) return null;
  const values: number[] = [];
  for (const part of hexParts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    values.push(parseInt(part, 16));
  }
  return values;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").split("%")[0].trim();
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // "This" network, RFC1918, loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // Link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1 192.0.2.0/24
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18.0.0/15
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2 198.51.100.0/24
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3 203.0.113.0/24
    if (a >= 224) return true; // Multicast + reserved 224.0.0.0-255.255.255.255 (incl. 240.0.0.0/4)
    return false;
  }

  if (net.isIPv6(clean)) {
    const hextets = expandIpv6(clean);
    if (!hextets) return true;
    const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
    // Unspecified (::), loopback (::1), and deprecated IPv4-compatible IPv6 (::x.y.z.w / ::/96)
    if (
      h0 === 0 &&
      h1 === 0 &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0
    ) {
      return true;
    }
    // IPv4-mapped IPv6 (::ffff:0:0/96), including hex-normalized forms like ::ffff:7f00:1
    if (
      h0 === 0 &&
      h1 === 0 &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0xffff
    ) {
      const mappedIpv4 = `${(h6 >> 8) & 0xff}.${h6 & 0xff}.${(h7 >> 8) & 0xff}.${h7 & 0xff}`;
      return isPrivateOrReservedIp(mappedIpv4);
    }
    // NAT64 well-known prefix 64:ff9b::/96
    if (
      h0 === 0x0064 &&
      h1 === 0xff9b &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0
    ) {
      return true;
    }
    // Teredo 2001:0000::/32
    if (h0 === 0x2001 && h1 === 0x0000) return true;
    // 6to4 2002::/16
    if (h0 === 0x2002) return true;
    // Unique local fc00::/7
    if ((h0 & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((h0 & 0xffc0) === 0xfe80) return true;
    // Documentation 2001:db8::/32
    if (h0 === 0x2001 && h1 === 0x0db8) return true;
    return false;
  }

  return true;
}

export async function resolveAndValidatePublicUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup
): Promise<SafeResolvedUrl> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid feed URL.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// feed URLs are allowed.");
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !bareHost ||
    bareHost === "localhost" ||
    bareHost.endsWith(".localhost") ||
    bareHost.endsWith(".local") ||
    bareHost.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are not permitted.");
  }

  const ipFamily = net.isIP(bareHost);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error("Private or loopback IP addresses are not permitted.");
    }
    return { url: parsed, pinned: { address: bareHost, family: ipFamily } };
  }

  try {
    const records = await lookupFn(bareHost);
    if (records.length === 0) {
      throw new Error("Feed host could not be resolved.");
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error("Feed host resolves to a restricted network address.");
      }
    }
    const first = records[0];
    const resolvedFamily =
      first.family === 6 || net.isIPv6(first.address) ? 6 : 4;
    return {
      url: parsed,
      pinned: { address: first.address, family: resolvedFamily },
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes("restricted") ||
        err.message.includes("could not be resolved"))
    ) {
      throw err;
    }
    throw new Error(`Unable to resolve feed host '${bareHost}'.`, { cause: err });
  }
}

export async function assertSafePublicUrl(
  rawUrl: string,
  lookupFn?: DnsLookupFn
): Promise<URL> {
  const { url } = await resolveAndValidatePublicUrl(rawUrl, lookupFn);
  return url;
}

function makePinnedLookup(pinned?: PinnedAddress): SafeFetchRequest["lookup"] {
  return (_hostname, options, callback) => {
    if (!pinned) {
      callback(new Error("Missing vetted IP address for pinned lookup."), "");
      return;
    }
    const wantAll =
      Boolean(options) &&
      typeof options === "object" &&
      Boolean((options as { all?: boolean }).all);
    if (wantAll) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

function executePinnedHttpRequest(reqCfg: SafeFetchRequest): Promise<SafeFetchResponse> {
  const { url, pinned, headers, timeoutMs, maxBytes, lookup } = reqCfg;
  const isHttps = url.protocol === "https:";
  const transport = isHttps ? https : http;
  const bareHost = url.hostname.replace(/^\[|\]$/g, "");
  const isLiteralIp = net.isIP(bareHost) !== 0;

  return new Promise<SafeFetchResponse>((resolve, reject) => {
    let settled = false;
    const finishResolve = (val: SafeFetchResponse) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const port = url.port
      ? Number(url.port)
      : isHttps
      ? 443
      : 80;

    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: pinned?.address ?? bareHost,
      port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers,
      // Disable global keep-alive pooling so pinned-IP requests never reuse
      // a stale socket closed by remote CDNs/feeds ("socket hang up").
      agent: false,
      family: pinned?.family,
      lookup: lookup as https.RequestOptions["lookup"],
      ...(isHttps && !isLiteralIp ? { servername: bareHost } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const statusCode = res.statusCode ?? 0;
      const acceptVal = String(headers.Accept ?? "").toLowerCase();
      const isXmlFeedRequest =
        acceptVal.includes("rss+xml") ||
        acceptVal.includes("atom+xml") ||
        acceptVal.includes("application/xml") ||
        acceptVal.includes("text/xml");
      const contentLength = Number(res.headers["content-length"] ?? "0");
      if (
        !isXmlFeedRequest &&
        Number.isFinite(contentLength) &&
        contentLength > maxBytes
      ) {
        req.destroy();
        finishReject(new Error("Feed response exceeds maximum 4 MB size limit."));
        return;
      }

      // Redirect responses do not need body buffering
      if (statusCode >= 300 && statusCode < 400) {
        res.resume();
        finishResolve({ statusCode, headers: res.headers, body: "" });
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer | string) => {
        const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        total += buf.byteLength;
        if (total > maxBytes) {
          const remain = maxBytes - (total - buf.byteLength);
          if (remain > 0) chunks.push(buf.subarray(0, remain));
          res.destroy();
          finishResolve({
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf-8"),
          });
          return;
        }
        chunks.push(buf);
      });
      res.on("end", () => {
        finishResolve({
          statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf-8"),
        });
      });
      res.on("error", (err) => finishReject(err));
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Feed request timed out after ${timeoutMs}ms.`));
    });
    req.on("error", (err) => finishReject(err));
    req.end();
  });
}

export async function fetchTextWithLimit(
  url: string,
  acceptHeader: string,
  options?: FetchTextOptions
): Promise<string> {
  const lookupFn = options?.lookup ?? defaultDnsLookup;
  const maxRedirects = options?.maxRedirects ?? MAX_REDIRECTS;
  const timeoutMs = options?.timeoutMs ?? FETCH_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? MAX_RESPONSE_BYTES;
  const retries = Math.max(0, Math.min(3, Math.trunc(options?.retries ?? FETCH_MAX_RETRIES)));
  const retryDelayMs = Math.max(0, options?.retryDelayMs ?? FETCH_RETRY_DELAY_MS);
  const requestFn = options?.requestFn ?? executePinnedHttpRequest;

  let currentUrl = url;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const resolved = await resolveAndValidatePublicUrl(currentUrl, lookupFn);
    if (!options?.skipHostSpacing) {
      await waitForHostSlot(resolved.url.origin);
    }
    const headers: Record<string, string> = {
      Host: resolved.url.host,
      "User-Agent": FEED_USER_AGENT,
      Accept: acceptHeader,
      Connection: "close",
    };

    let res: SafeFetchResponse | null = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const candidate = await requestFn({
          url: resolved.url,
          pinned: resolved.pinned,
          headers,
          timeoutMs,
          maxBytes,
          lookup: makePinnedLookup(resolved.pinned),
        });
        if (
          attempt < retries &&
          (candidate.statusCode === 429 ||
            candidate.statusCode === 502 ||
            candidate.statusCode === 503 ||
            candidate.statusCode === 504)
        ) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        res = candidate;
        break;
      } catch (err) {
        if (attempt < retries && isRetryableFeedError(err)) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        throw err;
      }
    }

    if (!res) {
      throw new Error("Feed request failed after retries.");
    }

    if (res.statusCode >= 300 && res.statusCode < 400) {
      if (hop === maxRedirects) {
        throw new Error(`Exceeded maximum redirect limit (${maxRedirects}).`);
      }
      const rawLocation = res.headers.location;
      const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
      if (!location) {
        throw new Error(`HTTP ${res.statusCode} redirect without location`);
      }
      currentUrl = new URL(location, resolved.url).toString();
      continue;
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(
        hop > 0
          ? `HTTP ${res.statusCode} from redirected feed`
          : `HTTP ${res.statusCode} from feed endpoint`
      );
    }

    return res.body;
  }

  throw new Error(`Exceeded maximum redirect limit (${maxRedirects}).`);
}

function decodeEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    });
}

function stripHtmlAndCollapse(raw: string, maxLen = 700): string {
  const decoded = decodeEntities(raw)
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  const noTags = decoded.replace(/<[^>]+>/g, " ");
  const collapsed = noTags.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 3).trim()}...`;
}

function extractTagText(block: string, tagName: string): string {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    "i"
  );
  const match = block.match(re);
  return match ? match[1] : "";
}

function extractAtomLink(block: string): string | null {
  const altMatch = block.match(
    /<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i
  );
  if (altMatch?.[1]) return decodeEntities(altMatch[1].trim());

  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch?.[1]) return decodeEntities(hrefMatch[1].trim());

  const plain = extractTagText(block, "link");
  return plain ? decodeEntities(plain.trim()) : null;
}

function normalizeDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const iso = evidenceTime(trimmed, true);
  if (Number.isFinite(iso)) return trimmed.length === 10 ? trimmed : new Date(iso).toISOString();

  // RSS also uses RFC 822 dates. Validate the calendar before JS can roll it forward.
  const rss = /^(?:[a-z]{3},\s+)?(\d{1,2}) ([a-z]{3}) (\d{4}) ([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)? (?:GMT|UTC|UT|[+-](?:[01]\d|2[0-3])[0-5]\d)$/i.exec(trimmed);
  if (!rss) return null;
  const month = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(rss[2].toLowerCase());
  const day = new Date(Date.UTC(Number(rss[3]), month, Number(rss[1])));
  if (month < 0 || day.getUTCMonth() !== month) return null;
  const instant = Date.parse(trimmed);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}

export function parseXmlFeed(
  xml: string,
  sourceName: string,
  signalType: string,
  limit: number
): RawFeedItem[] {
  const items: RawFeedItem[] = [];

  // RSS 2.0 <item> (bounded exec loop to avoid scanning huge XML archives).
  // Prefer short publisher summaries (<description>/<summary>) before <content:encoded>
  // and cap excerpts strictly at MAX_EXCERPT_LENGTH with attribution preserved.
  const rssRe = /<item\b[\s\S]*?<\/item>/gi;
  let rssMatch: RegExpExecArray | null;
  while (items.length < limit && (rssMatch = rssRe.exec(xml)) !== null) {
    const block = rssMatch[0];
    const title = stripHtmlAndCollapse(extractTagText(block, "title"), 220);
    const rawDesc =
      extractTagText(block, "description") ||
      extractTagText(block, "summary") ||
      extractTagText(block, "encoded");
    const content = stripHtmlAndCollapse(rawDesc, MAX_EXCERPT_LENGTH);
    const link = stripHtmlAndCollapse(extractTagText(block, "link"), 400);
    const pubDate = normalizeDate(
      extractTagText(block, "pubDate") || extractTagText(block, "date")
    );
    if (title && (content || title.length > 10)) {
      items.push({
        title,
        content: content || title,
        source_name: sourceName,
        source_url: link && /^https?:\/\//i.test(link) ? link : null,
        signal_type: signalType,
        publication_date: pubDate,
      });
    }
  }
  if (items.length > 0) {
    return items;
  }

  // Atom <entry>
  const atomRe = /<entry\b[\s\S]*?<\/entry>/gi;
  let atomMatch: RegExpExecArray | null;
  while (items.length < limit && (atomMatch = atomRe.exec(xml)) !== null) {
    const block = atomMatch[0];
    const title = stripHtmlAndCollapse(extractTagText(block, "title"), 220);
    const rawBody =
      extractTagText(block, "summary") ||
      extractTagText(block, "subtitle") ||
      extractTagText(block, "content");
    const content = stripHtmlAndCollapse(rawBody, MAX_EXCERPT_LENGTH);
    const link = extractAtomLink(block);
    const pubDate = normalizeDate(
      extractTagText(block, "published") || extractTagText(block, "updated")
    );
    if (title && (content || title.length > 10)) {
      items.push({
        title,
        content: content || title,
        source_name: sourceName,
        source_url: link && /^https?:\/\//i.test(link) ? link : null,
        signal_type: signalType,
        publication_date: pubDate,
      });
    }
  }

  return items;
}

function makeBuiltinFeed(input: {
  id: string;
  name: string;
  category: FeedCategory;
  kind: FeedConnectorKind;
  source_slug?: string;
  url: string;
  description: string;
}): FeedSourceRecord {
  return {
    ...input,
    enabled: true,
    builtin: true,
    last_synced_at: null,
    last_status: "idle",
    last_error: null,
    last_fetched_count: 0,
    last_ingested_count: 0,
    last_duplicate_count: 0,
  };
}

/**
 * Default built-in feed catalog restricted to official public API / open-metadata
 * endpoints that explicitly permit automated programmatic access.
 *
 * All prior entries remain in SOURCE_GOVERNANCE_REGISTRY so historical signals
 * and user-added feeds preserve their review status, license terms, and
 * independence groups.
 */
export function createBuiltinFeedCatalog(): FeedSourceRecord[] {
  return [
    makeBuiltinFeed({
      id: "arxiv_cs_ai",
      name: "arXiv AI & Society Preprints",
      category: "Academic & Preprints",
      kind: "arxiv",
      source_slug: "arxiv",
      url: "https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CY+OR+cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=8",
      description: "Official arXiv Atom API feed of newest cs.AI, cs.LG, and cs.CY preprints.",
    }),
    makeBuiltinFeed({
      id: "huggingface_papers",
      name: "Hugging Face Daily Papers",
      category: "Academic & Preprints",
      kind: "huggingface",
      source_slug: "huggingface",
      url: "https://huggingface.co/api/daily_papers?limit=10",
      description: "Official Hugging Face public JSON API for curated daily AI research papers.",
    }),
    makeBuiltinFeed({
      id: "github_frontier",
      name: "GitHub Frontier AI & Safety Repos",
      category: "Academic & Preprints",
      kind: "github",
      source_slug: "github",
      url: "https://api.github.com/search/repositories?q=AI+alignment+OR+autonomous+agents+OR+interpretability&sort=updated&order=desc&per_page=8",
      description: "Official GitHub REST API search for recently updated AI alignment and agent repositories.",
    }),
    makeBuiltinFeed({
      id: "hn_ai_signals",
      name: "Hacker News AI & Safety",
      category: "Tech & AI News",
      kind: "hackernews",
      source_slug: "hackernews",
      url: "https://hn.algolia.com/api/v1/search?query=AI%20safety%20alignment&tags=story&hitsPerPage=10",
      description: "Official Hacker News Algolia Search API for AI safety and alignment discussions.",
    }),
  ];
}

export async function fetchFeedItems(
  feed: FeedSourceRecord,
  options?: { limit?: number; arxivQuery?: string } & FetchTextOptions
): Promise<RawFeedItem[]> {
  const limit = Math.max(1, Math.min(20, options?.limit ?? 6));

  if (feed.kind === "arxiv") {
    let targetUrl: string;
    if (options?.arxivQuery?.trim()) {
      const q = encodeURIComponent(options.arxivQuery.trim());
      targetUrl = `https://export.arxiv.org/api/query?search_query=all:${q}&sortBy=submittedDate&sortOrder=descending&max_results=${limit}`;
    } else {
      targetUrl = `https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CY+OR+cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=${limit}`;
    }
    const xml = await fetchTextWithLimit(
      targetUrl,
      "application/atom+xml, application/xml, text/xml"
    );
    return parseXmlFeed(xml, "arxiv", "research_paper", limit);
  }

  if (feed.kind === "huggingface") {
    const raw = await fetchTextWithLimit(
      `https://huggingface.co/api/daily_papers?limit=${limit}`,
      "application/json"
    );
    const parsed = JSON.parse(raw) as Array<{
      paper?: {
        id?: string;
        title?: string;
        summary?: string;
        publishedAt?: string;
        upvotes?: number;
      };
      title?: string;
      summary?: string;
      publishedAt?: string;
    }>;

    const results: RawFeedItem[] = [];
    for (const entry of parsed.slice(0, limit)) {
      const paper = entry.paper ?? entry;
      const title = stripHtmlAndCollapse(paper.title ?? "", 220);
      const summary = stripHtmlAndCollapse(paper.summary ?? "", 680);
      const id = entry.paper?.id;
      if (!title) continue;
      results.push({
        title,
        content: summary || title,
        source_name: "huggingface",
        source_url: id ? `https://huggingface.co/papers/${encodeURIComponent(id)}` : null,
        signal_type: "research_paper",
        publication_date: normalizeDate(paper.publishedAt ?? ""),
      });
    }
    return results;
  }

  if (feed.kind === "github") {
    const raw = await fetchTextWithLimit(
      `https://api.github.com/search/repositories?q=AI+alignment+OR+autonomous+agents+OR+interpretability&sort=updated&order=desc&per_page=${limit}`,
      "application/vnd.github+json"
    );
    const parsed = JSON.parse(raw) as {
      items?: Array<{
        full_name?: string;
        description?: string | null;
        html_url?: string;
        stargazers_count?: number;
        language?: string | null;
        topics?: string[];
        pushed_at?: string;
      }>;
    };
    const results: RawFeedItem[] = [];
    for (const repo of (parsed.items ?? []).slice(0, limit)) {
      const name = (repo.full_name ?? "").trim();
      if (!name) continue;
      const desc = stripHtmlAndCollapse(repo.description ?? "", 500);
      const topics = Array.isArray(repo.topics) ? repo.topics.slice(0, 6).join(", ") : "";
      const content = [
        desc || "Open-source software repository.",
        repo.language ? `Language: ${repo.language}.` : "",
        typeof repo.stargazers_count === "number"
          ? `Stars: ${repo.stargazers_count}.`
          : "",
        topics ? `Topics: ${topics}.` : "",
      ]
        .filter(Boolean)
        .join(" ");

      results.push({
        title: `GitHub Repository: ${name}`,
        content,
        source_name: "github",
        source_url: repo.html_url ?? null,
        signal_type: "code_repository",
        publication_date: normalizeDate(repo.pushed_at ?? ""),
      });
    }
    return results;
  }

  if (feed.kind === "hackernews") {
    const raw = await fetchTextWithLimit(
      `https://hn.algolia.com/api/v1/search?query=AI%20safety%20alignment&tags=story&hitsPerPage=${limit}`,
      "application/json"
    );
    const parsed = JSON.parse(raw) as {
      hits?: Array<{
        objectID?: string;
        title?: string;
        url?: string;
        story_text?: string | null;
        created_at?: string;
        points?: number;
        num_comments?: number;
      }>;
    };
    const results: RawFeedItem[] = [];
    for (const hit of (parsed.hits ?? []).slice(0, limit)) {
      const title = stripHtmlAndCollapse(hit.title ?? "", 220);
      if (!title) continue;
      const body = stripHtmlAndCollapse(hit.story_text ?? "", 520);
      const engagement = `${hit.points ?? 0} points, ${hit.num_comments ?? 0} comments`;
      const metaSummary = body ? `${body} (${engagement})` : `Hacker News story (${engagement})`;
      const url =
        hit.url && /^https?:\/\//i.test(hit.url)
          ? hit.url
          : hit.objectID
          ? `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`
          : null;
      results.push({
        title,
        content: metaSummary,
        source_name: "hackernews",
        source_url: url,
        signal_type: "community_signal",
        publication_date: normalizeDate(hit.created_at ?? ""),
      });
    }
    return results;
  }

  // alignment_forum or custom/builtin rss_atom
  const allowedByRobots = await isFeedUrlAllowedByRobots(feed.url, options);
  if (!allowedByRobots) {
    throw new Error("Blocked by site robots.txt policy for automated readers.");
  }
  const xml = await fetchTextWithLimit(
    feed.url,
    "application/rss+xml, application/atom+xml, application/xml, text/xml",
    options
  );
  const sourceSlug =
    feed.source_slug ||
    (feed.kind === "alignment_forum"
      ? "alignment_forum"
      : feed.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "") || "rss_feed");
  return parseXmlFeed(xml, sourceSlug, "feed_article", limit);
}
