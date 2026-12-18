import dns from "node:dns/promises";
import net from "node:net";

export type FeedConnectorKind =
  | "arxiv"
  | "huggingface"
  | "github"
  | "alignment_forum"
  | "hackernews"
  | "rss_atom";

export type FeedCategory =
  | "Tech Company Blogs"
  | "Research Labs"
  | "Tech & AI News"
  | "Academic & Preprints"
  | "Custom Feeds";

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

export type SourceReviewStatus =
  | "preprint_unreviewed"
  | "expert_moderated_forum"
  | "editorial_journalism"
  | "analyst_curated_newsletter"
  | "vendor_primary_disclosure"
  | "vendor_research_blog"
  | "academic_lab_blog"
  | "community_curated"
  | "crowd_submitted_unverified"
  | "unreviewed_code_artifact"
  | "unverified_external";

export interface SourceGovernanceEntry {
  source_name: string;
  display_name: string;
  license_terms: string;
  review_status: SourceReviewStatus;
  independence_group: string;
  editorial_note: string;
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

export function getSourceGovernance(sourceName: string): SourceGovernanceEntry {
  const slug = normalizeSourceSlug(sourceName);
  const found = SOURCE_GOVERNANCE_REGISTRY[slug];
  if (found) {
    return { ...found, source_name: sourceName || found.source_name };
  }
  return {
    source_name: sourceName || "unknown",
    display_name: sourceName || "External Source",
    license_terms: "Unverified External Feed (Verify License/ToS Before Sync)",
    review_status: "unverified_external",
    independence_group: `external_${slug}`,
    editorial_note: "Custom or unrecognized source; license and independence unverified.",
  };
}

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8500;

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "");
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
    return false;
  }

  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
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
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are not permitted.");
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Private or loopback IP addresses are not permitted.");
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error("Feed host could not be resolved.");
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error("Feed host resolves to a restricted network address.");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("restricted")) {
      throw err;
    }
    throw new Error(`Unable to resolve feed host '${host}'.`, { cause: err });
  }

  return parsed;
}

async function fetchTextWithLimit(url: string, acceptHeader: string): Promise<string> {
  const safeUrl = await assertSafePublicUrl(url);
  const res = await fetch(safeUrl.toString(), {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "manual",
    headers: {
      "User-Agent": "OASIOS-Observatory/0.1 (Signal Intelligence)",
      Accept: acceptHeader,
    },
  });

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location");
    if (!location) {
      throw new Error(`HTTP ${res.status} redirect without location`);
    }
    const nextUrl = new URL(location, safeUrl).toString();
    const verifiedNext = await assertSafePublicUrl(nextUrl);
    const redirected = await fetch(verifiedNext.toString(), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "manual",
      headers: {
        "User-Agent": "OASIOS-Observatory/0.1 (Signal Intelligence)",
        Accept: acceptHeader,
      },
    });
    if (!redirected.ok) {
      throw new Error(`HTTP ${redirected.status} from redirected feed`);
    }
    return readBoundedBody(redirected);
  }

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from feed endpoint`);
  }

  return readBoundedBody(res);
}

async function readBoundedBody(res: Response): Promise<string> {
  const contentLength = Number(res.headers.get("content-length") ?? "0");
  if (contentLength > MAX_RESPONSE_BYTES) {
    throw new Error("Feed response exceeds maximum 4 MB size limit.");
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const txt = await res.text();
    return txt.slice(0, MAX_RESPONSE_BYTES);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  const merged = Buffer.concat(chunks);
  return merged.toString("utf-8");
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
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function parseXmlFeed(
  xml: string,
  sourceName: string,
  signalType: string,
  limit: number
): RawFeedItem[] {
  const items: RawFeedItem[] = [];

  // RSS 2.0 <item> (bounded exec loop to avoid scanning huge XML archives)
  const rssRe = /<item\b[\s\S]*?<\/item>/gi;
  let rssMatch: RegExpExecArray | null;
  while (items.length < limit && (rssMatch = rssRe.exec(xml)) !== null) {
    const block = rssMatch[0];
    const title = stripHtmlAndCollapse(extractTagText(block, "title"), 220);
    const rawDesc =
      extractTagText(block, "encoded") ||
      extractTagText(block, "description") ||
      extractTagText(block, "summary");
    const content = stripHtmlAndCollapse(rawDesc, 680);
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
      extractTagText(block, "content") ||
      extractTagText(block, "subtitle");
    const content = stripHtmlAndCollapse(rawBody, 680);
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

export function createBuiltinFeedCatalog(): FeedSourceRecord[] {
  return [
    // Tech Company Blogs
    makeBuiltinFeed({
      id: "openai_news",
      name: "OpenAI News & Research",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "openai",
      url: "https://openai.com/news/rss.xml",
      description: "Official OpenAI model releases, safety frameworks, and policy updates.",
    }),
    makeBuiltinFeed({
      id: "deepmind_blog",
      name: "Google DeepMind Blog",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "deepmind",
      url: "https://deepmind.google/blog/rss.xml",
      description: "Frontier AI science, reasoning systems, and safety engineering from DeepMind.",
    }),
    makeBuiltinFeed({
      id: "nvidia_blog",
      name: "NVIDIA Technical & AI Blog",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "nvidia",
      url: "https://blogs.nvidia.com/feed/",
      description: "Compute clusters, GPU architectures, sovereign AI factories, and scaling systems.",
    }),
    makeBuiltinFeed({
      id: "meta_engineering",
      name: "Meta Engineering & AI",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "meta_engineering",
      url: "https://engineering.fb.com/feed/",
      description: "Large-scale distributed training, infrastructure, and open-weights engineering.",
    }),
    makeBuiltinFeed({
      id: "aws_ml_blog",
      name: "AWS Machine Learning Blog",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "aws_ml",
      url: "https://aws.amazon.com/blogs/machine-learning/feed/",
      description: "Enterprise AI infrastructure, agentic deployments, and cloud compute scaling.",
    }),
    makeBuiltinFeed({
      id: "huggingface_blog",
      name: "Hugging Face Community Blog",
      category: "Tech Company Blogs",
      kind: "rss_atom",
      source_slug: "huggingface_blog",
      url: "https://huggingface.co/blog/feed.xml",
      description: "Open-source model weights, training evaluations, and tooling releases.",
    }),

    // Research Labs
    makeBuiltinFeed({
      id: "google_research",
      name: "Google Research Blog",
      category: "Research Labs",
      kind: "rss_atom",
      source_slug: "google_research",
      url: "https://research.google/blog/rss/",
      description: "Foundational machine learning, algorithms, and scientific discovery notes.",
    }),
    makeBuiltinFeed({
      id: "microsoft_research",
      name: "Microsoft Research Blog",
      category: "Research Labs",
      kind: "rss_atom",
      source_slug: "microsoft_research",
      url: "https://www.microsoft.com/en-us/research/feed/",
      description: "AI systems research, reasoning agents, interpretability, and societal impact.",
    }),
    makeBuiltinFeed({
      id: "bair_blog",
      name: "Berkeley AI Research (BAIR)",
      category: "Research Labs",
      kind: "rss_atom",
      source_slug: "bair",
      url: "https://bair.berkeley.edu/blog/feed.xml",
      description: "UC Berkeley research blog on RL, robotics, foundation models, and alignment.",
    }),
    makeBuiltinFeed({
      id: "alignment_forum",
      name: "AI Alignment Forum RSS",
      category: "Research Labs",
      kind: "alignment_forum",
      source_slug: "alignment_forum",
      url: "https://www.alignmentforum.org/feed.xml",
      description: "Technical alignment, interpretability, corrigibility, and oversight essays.",
    }),

    // Tech & AI News
    makeBuiltinFeed({
      id: "mit_tech_review",
      name: "MIT Technology Review AI",
      category: "Tech & AI News",
      kind: "rss_atom",
      source_slug: "mit_tech_review",
      url: "https://www.technologyreview.com/topic/artificial-intelligence/feed",
      description: "Reporting on AI governance, geopolitics, energy bottlenecks, and deployment.",
    }),
    makeBuiltinFeed({
      id: "ars_technica",
      name: "Ars Technica Tech Lab",
      category: "Tech & AI News",
      kind: "rss_atom",
      source_slug: "ars_technica",
      url: "https://feeds.arstechnica.com/arstechnica/technology-lab",
      description: "Deep technical coverage of semiconductors, AI policy, and computing breakthroughs.",
    }),
    makeBuiltinFeed({
      id: "import_ai",
      name: "Import AI Newsletter",
      category: "Tech & AI News",
      kind: "rss_atom",
      source_slug: "import_ai",
      url: "https://importai.substack.com/feed",
      description: "Weekly synthesis of frontier AI capability papers, policy shifts, and compute trends.",
    }),
    makeBuiltinFeed({
      id: "hn_ai_signals",
      name: "Hacker News AI & Safety",
      category: "Tech & AI News",
      kind: "hackernews",
      source_slug: "hackernews",
      url: "https://hn.algolia.com/api/v1/search?query=AI%20safety%20alignment&tags=story&hitsPerPage=10",
      description: "Real-time developer and research community discussions via HN Algolia.",
    }),

    // Academic & Preprints
    makeBuiltinFeed({
      id: "arxiv_cs_ai",
      name: "arXiv AI & Society Preprints",
      category: "Academic & Preprints",
      kind: "arxiv",
      source_slug: "arxiv",
      url: "https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CY+OR+cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=8",
      description: "Live Atom feed of newest cs.AI, cs.LG, and cs.CY preprints from arXiv.",
    }),
    makeBuiltinFeed({
      id: "huggingface_papers",
      name: "Hugging Face Daily Papers",
      category: "Academic & Preprints",
      kind: "huggingface",
      source_slug: "huggingface",
      url: "https://huggingface.co/api/daily_papers?limit=10",
      description: "Curated daily AI research papers and capability breakthroughs.",
    }),
    makeBuiltinFeed({
      id: "github_frontier",
      name: "GitHub Frontier AI & Safety Repos",
      category: "Academic & Preprints",
      kind: "github",
      source_slug: "github",
      url: "https://api.github.com/search/repositories?q=AI+alignment+OR+autonomous+agents+OR+interpretability&sort=updated&order=desc&per_page=8",
      description: "Recently updated open-source repositories across alignment and agents.",
    }),
  ];
}

export async function fetchFeedItems(
  feed: FeedSourceRecord,
  options?: { limit?: number; arxivQuery?: string }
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
  const xml = await fetchTextWithLimit(
    feed.url,
    "application/rss+xml, application/atom+xml, application/xml, text/xml"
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
