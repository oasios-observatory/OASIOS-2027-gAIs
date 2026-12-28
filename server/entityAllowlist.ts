/**
 * Categorized allowlists for Stage 1 INVENTED_ENTITY_NAME detection.
 *
 * Uses phrase-level masking for multi-word policy/parameter terms and known
 * multi-word organizations/countries so ordinary nouns (e.g., "World", "Post",
 * "Public", "Agents") are not broadly exempted outside their legitimate phrases.
 */

export const BASE_ALLOWED_PROPER_NOUNS: readonly string[] = [
  // Existing statistical / calendar / directional / institutional base words
  "fortune", "gaussian", "bayesian", "pareto", "nash", "markov", "monte", "carlo",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "north", "south", "east", "west", "northern", "southern", "eastern", "western",
  "european", "asian", "african", "american", "chinese", "indian", "pacific",
  "atlantic", "arctic", "global", "silicon", "valley", "united", "nations", "states",
  "union", "geneva", "brussels", "washington", "beijing", "tokyo", "london", "paris",
  "berlin", "new", "york", "treaty", "accord", "council", "commission", "board",
  "authority", "agency", "institute", "center", "lab", "laboratory", "fund", "bank",
  "tribunal", "charter", "act", "protocol", "standard", "index", "multi", "asi",
  "parliamentary", "federal", "national", "sovereign", "economic", "geopolitical",
  "societal", "alignment", "europe", "asia", "africa", "america", "britain", "japan",
  "china", "india", "taiwan", "korea", "singapore", "canada", "australia",
  "the", "and", "for", "with", "from", "into", "strategic", "initiative", "project",
  "operation", "program", "system", "systems", "network", "networks", "foundation",
  "alliance", "coalition", "compact", "office", "department", "ministry", "bureau",
  "sino", "indo", "euro", "pan", "trans",
];

export const COUNTRY_AND_REGION_ALLOWLIST: readonly string[] = [
  // Countries, territories & major demonyms
  "afghanistan", "albania", "algeria", "argentina", "armenia", "austria", "azerbaijan",
  "bahrain", "bangladesh", "belarus", "belgium", "bolivia", "bosnia", "brazil",
  "bulgaria", "cambodia", "cameroon", "chile", "colombia", "croatia", "cuba",
  "cyprus", "czech", "czechia", "denmark", "ecuador", "egypt", "england", "estonia",
  "ethiopia", "finland", "france", "french", "georgia", "germany", "german", "ghana",
  "greece", "hungary", "iceland", "indonesia", "indonesian", "iran", "iraq", "ireland",
  "irish", "israel", "israeli", "italy", "italian", "japanese", "jordan", "kazakhstan",
  "kenya", "korean", "kuwait", "latvia", "lebanon", "libya", "lithuania", "luxembourg",
  "malaysia", "mexico", "mexican", "morocco", "myanmar", "nepal", "netherlands", "dutch",
  "nigeria", "nigerian", "norway", "norwegian", "oman", "pakistan", "panama", "peru",
  "philippines", "poland", "polish", "portugal", "portuguese", "qatar", "romania",
  "russia", "russian", "scotland", "serbia", "slovakia", "slovenia", "spain", "spanish",
  "sudan", "sweden", "swedish", "switzerland", "swiss", "syria", "taiwanese", "thailand",
  "tunisia", "turkey", "turkiye", "turkish", "ukraine", "ukrainian", "uruguay",
  "uzbekistan", "venezuela", "vietnam", "wales", "yemen", "zimbabwe",
  // Regions, groupings & hubs
  "americas", "asean", "baltic", "brics", "nordic", "eurasia", "eurasian", "scandinavia",
  "seoul", "zurich", "amsterdam", "stockholm", "oslo", "helsinki", "dublin", "ottawa",
  "canberra", "brasilia", "kyiv", "taipei", "munich", "shanghai", "shenzhen", "bengaluru",
  "singaporean", "australian", "canadian", "brazilian", "british", "swiss", "danish",
  "finnish", "polish", "spanish", "italian", "dutch",
];

export const KNOWN_ORGANIZATION_ALLOWLIST: readonly string[] = [
  // Intergovernmental, regulatory, standards & scientific bodies
  "unesco", "unicef", "oecd", "nato", "iaea", "ipcc", "nist", "darpa", "caisi", "aisi",
  "cern", "ieee", "ietf", "pentagon", "kremlin", "congress", "senate", "parliament",
  "bundestag", "treasury", "eurostat", "interpol", "metr",
  // Think tanks, universities & publishers
  "brookings", "rand", "carnegie", "sipri", "stanford", "oxford", "cambridge",
  "harvard", "berkeley", "tsinghua", "peking", "reuters", "bloomberg", "arxiv",
  "nature", "linux", "apache", "mozilla", "wikimedia",
  // Major AI labs, semiconductor & cloud/tech organizations (including known CamelCase names)
  "openai", "anthropic", "deepmind", "google", "microsoft", "meta", "amazon", "apple",
  "nvidia", "intel", "tsmc", "asml", "samsung", "huawei", "alibaba", "tencent", "baidu",
  "bytedance", "mistral", "cohere", "oracle", "qualcomm", "broadcom", "micron",
  "foxconn", "spacex", "palantir", "snowflake", "databricks", "coreweave", "cerebras",
  "mediatek", "huggingface", "eleutherai", "github", "gitlab", "youtube", "linkedin",
  "tensorflow", "pytorch", "softbank", "biontech", "mckinsey", "fedex", "mastercard",
  "wordpress", "cloudflare", "salesforce",
];

/**
 * Known multi-word country names, real-world organizations, and OASIOS ontology
 * policy/parameter terms. Matched case-insensitively and masked before checking
 * single capitalized tokens so individual words inside them are not falsely flagged.
 */
export const ALLOWED_PHRASES: readonly string[] = [
  // Multi-word countries & regions
  "United States", "United Kingdom", "South Korea", "North Korea", "Saudi Arabia",
  "New Zealand", "South Africa", "Czech Republic", "United Arab Emirates",
  "Costa Rica", "Sri Lanka", "Dominican Republic", "Hong Kong", "Tel Aviv",
  // Multi-word real organizations
  "United Nations", "Security Council", "World Bank", "Federal Reserve",
  "European Union", "European Commission", "European Parliament",
  "European Central Bank", "Bank of England", "Bank of Japan",
  "People's Bank of China", "World Health Organization", "World Trade Organization",
  "International Monetary Fund", "Bank for International Settlements",
  "White House", "AI Safety Institute", "Hugging Face", "Chatham House",
  "Associated Press", "Financial Times", "Linux Foundation", "Red Hat",
  "Sino-American Strategic Initiative",
  // Policy, governance & OASIOS parameter/ontology terms
  "Universal Basic Income", "Public Compute Dividends", "Post Scarcity Commons",
  "Post-Scarcity Commons", "Market Concentrated", "Compute Cap Regime",
  "National Licensing", "International Treaty", "Industry Self-Regulation",
  "Industry Self Regulation", "Laissez Faire", "Laissez-Faire",
  "Open Weights Diffusion", "Open-Weights Diffusion", "World Model Agents",
  "World-Model Agents", "Neuro Symbolic", "Neuro-Symbolic",
  "Scaled Transformers", "Hybrid Collective", "Novel Non-Transformer",
  "Human Agency Preservation", "Alignment Maturity", "Deception Risk",
  "Interpretability Level", "Automation Displacement", "Productivity Multiplier",
  "Enforcement Capacity", "Regulatory Model", "Algorithmic Efficiency",
  "Semiconductor Supply", "Memory Bandwidth", "Recursive Self-Improvement",
  "Recursive Self Improvement", "Single System Breakout",
  "Distributed Collective Intelligence", "Institutional Cyborg Network",
  "Constrained Oracle Architecture", "Strategic Decisiveness",
  "Societal Trust", "Open Source Viability", "Open-Source Viability",
  "Market Structure", "Distribution Model", "International Coordination",
  "Hardware Bottleneck", "Compute Scaling", "Takeoff Speed", "Emergence Mode",
  "Agentic Autonomy", "Race Intensity", "Integration Mode",
  "Gross Domestic Product", "Artificial Superintelligence",
  "Artificial General Intelligence", "Artificial Intelligence",
  "Machine Learning", "Large Language Model", "Foundation Model",
  "Frontier Safety Framework", "Sovereign Wealth Fund",
  "Central Bank Digital Currency", "General Data Protection Regulation",
  "AI Act", "Compute Governance", "Tool Assistance", "Cognitive Augmentation",
  "Delegated Governance", "Symbiotic Coevolution", "Verified Corrigible",
  "Conditionally Stable", "Global Consensus", "Multilateral Partial",
];

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PHRASE_MASK_RE = new RegExp(
  `\\b(?:${[...ALLOWED_PHRASES]
    .sort((a, b) => b.length - a.length)
    .map((p) => escapeRegExp(p))
    .join("|")})\\b`,
  "gi",
);

export function maskAllowedPhrases(text: string): string {
  return text.replace(PHRASE_MASK_RE, (match) => " ".repeat(match.length));
}

export function buildBaseAllowedEntitySet(): Set<string> {
  const out = new Set<string>();
  for (const list of [
    BASE_ALLOWED_PROPER_NOUNS,
    COUNTRY_AND_REGION_ALLOWLIST,
    KNOWN_ORGANIZATION_ALLOWLIST,
  ]) {
    for (const token of list) out.add(token.toLowerCase());
  }
  return out;
}
