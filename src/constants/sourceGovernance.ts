import type { SourceReviewStatus } from "../types";

export type SourceGovernanceGroupKey =
  | "reviewed_and_institutional"
  | "preprint_technical_and_community"
  | "vendor_and_market"
  | "unverified_and_crowd";

export interface SourceReviewStatusMeta {
  value: SourceReviewStatus;
  label: string;
  group: SourceGovernanceGroupKey;
  weight: "1.05x" | "0.65x" | "0.45x";
  unverified: boolean;
  description: string;
  examples: string;
}

export const SOURCE_GOVERNANCE_GROUPS: Array<{
  key: SourceGovernanceGroupKey;
  label: string;
  shortLabel: string;
  summary: string;
}> = [
  {
    key: "reviewed_and_institutional",
    label: "Reviewed, Institutional & Editorial (1.05x weight, verified)",
    shortLabel: "Reviewed & Institutional",
    summary:
      "Sources with formal peer review, statutory authority, independent evaluation protocols, or editorial oversight. Exempt from the 25% unverified corpus cap.",
  },
  {
    key: "preprint_technical_and_community",
    label: "Preprint, Technical & Community (1.05x weight, verified)",
    shortLabel: "Preprint, Technical & Community",
    summary:
      "Structured scientific preprints, curated technical communities, official documentation, and maintainer releases. Exempt from the 25% unverified cap.",
  },
  {
    key: "vendor_and_market",
    label: "Vendor & Market Disclosures (1.05x weight, verified)",
    shortLabel: "Vendor & Market Disclosures",
    summary:
      "First-party corporate disclosures, technical blogs, and audited filings. Verified provenance, though corporate framing and conflict-of-interest bias still apply.",
  },
  {
    key: "unverified_and_crowd",
    label: "Unverified / Crowd / Speculative (capped at 25% corpus share)",
    shortLabel: "Unverified & Crowd",
    summary:
      "Open submission queues, raw code artifacts, prediction markets, social feeds, and unknown external sources. Downweighted during evidence synthesis and subject to the 25% report-scope diagnostic gate cap.",
  },
];

export const SOURCE_REVIEW_STATUS_CATALOG: SourceReviewStatusMeta[] = [
  // Reviewed, Institutional & Editorial
  {
    value: "peer_reviewed_journal",
    label: "Peer-Reviewed Journal / Conference",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Formally peer-reviewed scientific publications and top-tier conference proceedings with methodological scrutiny.",
    examples: "Nature, Science, NeurIPS, ICML, ICLR",
  },
  {
    value: "government_regulatory_agency",
    label: "Government / Regulatory Agency",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Official government bodies, AI safety institutes, legislatures, export-control agencies, and binding policy publications.",
    examples: "NIST, US/UK AISI, EU AI Office, BIS",
  },
  {
    value: "standards_body_publication",
    label: "Standards Body Publication",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Consensus technical standards, governance frameworks, and measurement specifications issued by recognized consortia.",
    examples: "ISO/IEC, IEEE, MLCommons, OECD AI Policy",
  },
  {
    value: "independent_think_tank",
    label: "Independent Think Tank / Policy Institute",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Nonprofit or independent research institutes publishing edited policy analyses, compute tracking, and strategic reports.",
    examples: "RAND, CSET, Epoch AI, Brookings",
  },
  {
    value: "benchmark_evaluation_org",
    label: "Third-Party Benchmark / Eval Org",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Independent model evaluation, capability auditing, and red-teaming organizations conducting external safety tests.",
    examples: "METR, Apollo Research, ARC Evals",
  },
  {
    value: "verified_dataset_registry",
    label: "Verified Dataset / Statistical Registry",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Curated, versioned, and audited empirical datasets or public statistical repositories with clear provenance.",
    examples: "Our World in Data, OECD.Stat, Epoch Compute DB",
  },
  {
    value: "editorial_journalism",
    label: "Editorial Journalism",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Professionally edited technology, science, or policy reporting subject to fact-checking and editorial standards.",
    examples: "MIT Technology Review, Ars Technica, EFF",
  },
  {
    value: "expert_moderated_forum",
    label: "Expert-Moderated Forum",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Technical research forums with domain-expert curation, moderation gates, or peer critique norms.",
    examples: "AI Alignment Forum",
  },
  {
    value: "analyst_curated_newsletter",
    label: "Analyst-Curated Newsletter",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "Independent practitioner or analyst publications synthesizing primary literature with transparent commentary.",
    examples: "Import AI, Simon Willison's Weblog, SemiAnalysis",
  },
  {
    value: "academic_lab_blog",
    label: "Academic Lab Blog",
    group: "reviewed_and_institutional",
    weight: "1.05x",
    unverified: false,
    description:
      "University or nonprofit research group publications summarizing lab findings, tools, and open research notes.",
    examples: "BAIR Blog, AI Impacts, Stanford HAI",
  },

  // Preprint, Technical & Community
  {
    value: "preprint_unreviewed",
    label: "Preprint (Unreviewed)",
    group: "preprint_technical_and_community",
    weight: "1.05x",
    unverified: false,
    description:
      "Author-submitted scientific manuscripts posted prior to formal peer review. High signal density, but claims remain preliminary.",
    examples: "arXiv, bioRxiv, SSRN",
  },
  {
    value: "community_curated",
    label: "Community Curated",
    group: "preprint_technical_and_community",
    weight: "1.05x",
    unverified: false,
    description:
      "Open-weights or research community platforms using structured moderation, upvoting, or editorial selection.",
    examples: "Hugging Face Daily Papers, LessWrong",
  },
  {
    value: "open_source_maintainer_release",
    label: "Open-Source Maintainer Release",
    group: "preprint_technical_and_community",
    weight: "1.05x",
    unverified: false,
    description:
      "Official versioned releases, changelogs, model weight drops, or security advisories from established open-source maintainers.",
    examples: "PyTorch releases, vLLM advisories, Llama weight notes",
  },
  {
    value: "technical_documentation",
    label: "Technical Documentation / System Card",
    group: "preprint_technical_and_community",
    weight: "1.05x",
    unverified: false,
    description:
      "Primary API specifications, architecture docs, evaluation methodology appendices, and published model system cards.",
    examples: "Model system cards, official API/SDK docs",
  },

  // Vendor & Market Disclosures
  {
    value: "vendor_primary_disclosure",
    label: "Vendor Primary Disclosure",
    group: "vendor_and_market",
    weight: "1.05x",
    unverified: false,
    description:
      "Official frontier lab or hardware vendor announcements regarding major model launches, safety commitments, or policies.",
    examples: "OpenAI News, Anthropic Announcements",
  },
  {
    value: "vendor_research_blog",
    label: "Vendor Research Blog",
    group: "vendor_and_market",
    weight: "1.05x",
    unverified: false,
    description:
      "Corporate R&D and engineering blog posts. High technical relevance, but interpret alongside parent corporate independence groups.",
    examples: "DeepMind, Google Research, Microsoft, NVIDIA, Meta, AWS",
  },
  {
    value: "regulatory_filing_or_earnings",
    label: "Regulatory Filing / Earnings Disclosure",
    group: "vendor_and_market",
    weight: "1.05x",
    unverified: false,
    description:
      "Legally attested corporate filings, CapEx disclosures, investor reports, and audited financial statements.",
    examples: "SEC 10-K / 8-K, quarterly earnings transcripts",
  },

  // Unverified / Crowd / Speculative
  {
    value: "crowd_submitted_unverified",
    label: "Crowd-Submitted (Unverified)",
    group: "unverified_and_crowd",
    weight: "0.65x",
    unverified: true,
    description:
      "Link aggregators and public submission queues without systematic fact-checking; elevated noise and hype risk.",
    examples: "Hacker News (Algolia)",
  },
  {
    value: "prediction_market_signal",
    label: "Prediction Market Signal",
    group: "unverified_and_crowd",
    weight: "0.65x",
    unverified: true,
    description:
      "Aggregated crowd-priced probabilities or forecasting platform questions. Useful as weak priors, not factual verification.",
    examples: "Metaculus, Polymarket, Manifold",
  },
  {
    value: "unverified_external",
    label: "Unverified External",
    group: "unverified_and_crowd",
    weight: "0.65x",
    unverified: true,
    description:
      "Default fallback for custom feeds, manual entries, or unrecognized external sources pending operator review.",
    examples: "Custom RSS feeds, manual_feed",
  },
  {
    value: "unreviewed_code_artifact",
    label: "Unreviewed Code Artifact",
    group: "unverified_and_crowd",
    weight: "0.45x",
    unverified: true,
    description:
      "Raw public repository metadata, trending searches, or unvetted code dumps with high keyword-noise rates.",
    examples: "GitHub REST repository search",
  },
  {
    value: "social_media_unverified",
    label: "Social Media (Unverified)",
    group: "unverified_and_crowd",
    weight: "0.45x",
    unverified: true,
    description:
      "Unverified individual posts, threads, leaks, or rumors on social networks without corroborating primary references.",
    examples: "X/Twitter threads, Reddit posts, Bluesky",
  },
];

export const UNVERIFIED_STATUS_SET = new Set<string>(
  SOURCE_REVIEW_STATUS_CATALOG.filter((s) => s.unverified).map((s) => s.value)
);

export const STATUS_META_BY_VALUE = new Map<string, SourceReviewStatusMeta>(
  SOURCE_REVIEW_STATUS_CATALOG.map((s) => [s.value, s])
);

export function getStatusWeightLabel(status: string): "1.05x" | "0.65x" | "0.45x" {
  return STATUS_META_BY_VALUE.get(status)?.weight ?? "0.65x";
}
