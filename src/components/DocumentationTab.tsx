import { MethodologyPanel } from "./MethodologyPanel";
import {IntelligenceGuide,guideKeywords} from "./IntelligenceGuide";
import {getParameterLabel,parameterMeta} from "../utils/parameterLabels";
import { guides, routeHref, workspaceMenus as workflows, subGuides } from "../utils/workflow";
import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  FileJson,
  FlaskConical,
  GitMerge,
  Globe2,
  Layers,
  Radio,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  SOURCE_GOVERNANCE_GROUPS,
  SOURCE_REVIEW_STATUS_CATALOG,
} from "../constants/sourceGovernance";

interface SchemasPayload {
  parameter_schema: Record<string, unknown> | null;
  scenario_schema: Record<string, unknown> | null;
}

export type DocSectionId =
  | "intelligence"
  | "workflow"
  | "overview"
  | "methodology"
  | "ontology"
  | "scenario-schema"
  | "validation"
  | "signals"
  | "simulation-lab"
  | "research-cli"
  | "api";

interface DocSectionMeta {
  id: DocSectionId;
  title: string;
  summary: string;
  icon: typeof BookOpen;
  keywords: string[];
}

const SECTIONS: DocSectionMeta[] = [
  {
    id: "workflow",
    title: "Workflow Guide & Pipelines",
    summary: "6-workspace directory, direct links, and end-to-end Scenario & Discovery pipelines.",
    icon: Compass,
    keywords: [
      ...Object.values(guides),
      "workflow",
      "workspace",
      "navigation",
      "pipeline",
      "0.9.4",
      "start",
      "guide",
      "atlas",
      "gate",
      "collision",
    ],
  },
  {
    id: "intelligence",
    title: "Global Signal Intelligence",
    summary: "12-chapter research manual covering multilingual search, Radar, Global Atlas, and exports.",
    icon: Globe2,
    keywords: [...guideKeywords, "atlas", "world-atlas", "diffusion", "concept graph", "5-step"],
  },
  {
    id: "overview",
    title: "1. Overview & Principles",
    summary: "Research objectives, core questions, and architectural principles of OASIOS.",
    icon: BookOpen,
    keywords: [
      "oasios",
      "observatory",
      "superintelligence",
      "asi",
      "research",
      "reproducibility",
      "traceability",
      "provenance",
      "modularity",
    ],
  },
  {
    id: "methodology",
    title: "2. Generation Methodology & Pipeline",
    summary: "Speculative, Evidence-Based, Genetic, and Multi-ASI workflows plus end-to-end execution stages.",
    icon: GitMerge,
    keywords: [
      "epistemic", "parameter audit", "uncertainty", "methodology", "speculative",
      "evidence_based",
      "genetic",
      "multi_asi",
      "controlled",
      "multi-asi",
      "seed",
      "prng",
      "mulberry32",
      "coherence",
      "pipeline",
      "ollama",
      "synthesizer",
    ],
  },
  {
    id: "ontology",
    title: "3. 10-Dimension Parameter Ontology",
    summary: "All 30 parameters across 10 ASI trajectory subsystems and cross-parameter invariants.",
    icon: Layers,
    keywords: [
      "parameters",
      "schema",
      "ai_capability_progression",
      "technological_development",
      "ai_architecture",
      "economic_transformation",
      "governance_regime",
      "alignment_and_control",
      "geopolitical_competition",
      "human_ai_relationship",
      "technological_concentration",
      "asi_emergence",
    ],
  },
  {
    id: "scenario-schema",
    title: "4. Scenario Schema, Trajectories & Wildcards",
    summary: "Scenario contract, temporal trajectories, uncertainty bounds, structured wildcards, and regime tags.",
    icon: Cpu,
    keywords: [
      "scenario_schema",
      "regime_tags",
      "emergence_profile",
      "narrative_arcs",
      "catalyst",
      "acceleration",
      "inflection_point",
      "stabilization",
      "wildcards",
      "trajectory",
      "uncertainty",
      "branching",
    ],
  },
  {
    id: "validation",
    title: "5. Validation, Repair & Gates",
    summary: "3-stage checks, Diagnostic Publication Gates, template_overlap, and fixing blocked batches.",
    icon: ShieldCheck,
    keywords: [
      "validation",
      "structural",
      "semantic",
      "consistency",
      "repair",
      "parameter_dump",
      "identifier_leak",
      "parameter_mismatch",
      "tag_contradiction",
      "text_parameter_conflict",
      "evidence_polarity_conflict",
      "batch_duplicate_wildcards",
      "batch_boilerplate_duplicate",
      "duplicate_narrative",
      "template_overlap",
      "unrelated_boilerplate",
      "gate",
      "collision",
      "blocked",
      "culprit",
      "semantic_warning_details",
    ],
  },
  {
    id: "signals",
    title: "6. Signal Intelligence & Atlas",
    summary: "5-step pipeline, offline Global Atlas map, source governance tiers, and JSON export/import.",
    icon: Radio,
    keywords: [
      "signal",
      "classification",
      "relevance",
      "trend",
      "deduplication",
      "arxiv",
      "github",
      "provenance",
      "verification",
      "governance",
      "source status",
      "peer review",
      "prediction market",
      "unverified",
      "weight",
      "atlas",
      "world-atlas",
      "language hubs",
      "export",
      "import",
      "backup",
      "merge",
      "replace",
      "oasios-source-governance-backup-v1",
    ],
  },
  {
    id: "simulation-lab",
    title: "7. Simulation Lab & Independent Baselines",
    summary: "30D Gower k-medoids attractors, Morris sensitivity, robustness sweeps, tipping points, CART rules, and Models A/B/C.",
    icon: FlaskConical,
    keywords: [
      "simulation",
      "sweep",
      "attractors",
      "k-medoids",
      "silhouette",
      "gower",
      "morris",
      "sensitivity",
      "robustness",
      "jitter",
      "ablation",
      "tvd",
      "tipping",
      "nonlinear",
      "cart",
      "gini",
      "independent",
      "compute-economics",
      "game-theoretic",
      "spearman",
      "divergence",
    ],
  },
  {
    id: "research-cli",
    title: "8. Research CLI & 0.9.4 Tools",
    summary: "Forecast registry, external benchmark audit, robustness replay, and parameter audit scripts.",
    icon: FileJson,
    keywords: [
      "0.9.4",
      "registry",
      "forecast",
      "benchmark",
      "audit",
      "robustness",
      "verify",
      "manifest",
      "snapshot",
      "canonical",
      "brier",
      "hoeffding",
      "evaluation",
      "cli",
      "scripts",
    ],
  },
  {
    id: "api",
    title: "9. API, Transfer & Configuration",
    summary: "REST endpoints, database export/import merge, local startup, and environment variables.",
    icon: Terminal,
    keywords: [
      "api",
      "endpoints",
      "rest",
      "ollama_host",
      "openalex_api_key",
      "trust_proxy",
      "port",
      "reports",
      "database",
      "export",
      "import",
      "merge",
      "health",
      "sweep",
    ],
  },
];

const PARAMETER_DIMENSIONS: Array<{
  dimension: string;
  fields: Array<{ name: string; type: string; domain: string }>;
}> = [
  {
    dimension: "ai_capability_progression",
    fields: [
      { name: "pace", type: "enum", domain: "gradual | steady | rapid | discontinuous" },
      { name: "recursive_self_improvement_rate", type: "float", domain: "[0.0, 1.0]" },
      { name: "horizon_years", type: "integer", domain: "[1, 50]" },
    ],
  },
  {
    dimension: "technological_development",
    fields: [
      { name: "compute_scaling", type: "enum", domain: "plateauing | linear | exponential | paradigm_shift" },
      { name: "algorithmic_efficiency_gain", type: "float", domain: "[0.0, 1.0]" },
      { name: "hardware_bottleneck", type: "enum", domain: "none | energy | semiconductor_supply | memory_bandwidth" },
    ],
  },
  {
    dimension: "ai_architecture",
    fields: [
      { name: "paradigm", type: "enum", domain: "scaled_transformers | neuro_symbolic | world_model_agents | hybrid_collective | novel_non_transformer" },
      { name: "agentic_autonomy", type: "float", domain: "[0.0, 1.0]" },
      { name: "interpretability_level", type: "float", domain: "[0.0, 1.0]" },
    ],
  },
  {
    dimension: "economic_transformation",
    fields: [
      { name: "automation_displacement", type: "float", domain: "[0.0, 1.0]" },
      { name: "productivity_multiplier", type: "float", domain: "[1.0, 20.0]" },
      { name: "distribution_model", type: "enum", domain: "market_concentrated | universal_basic_income | public_compute_dividends | post_scarcity_commons" },
    ],
  },
  {
    dimension: "governance_regime",
    fields: [
      { name: "regulatory_model", type: "enum", domain: "laissez_faire | industry_self_regulation | national_licensing | international_treaty | compute_cap_regime" },
      { name: "enforcement_capacity", type: "float", domain: "[0.0, 1.0]" },
      { name: "international_coordination", type: "enum", domain: "fragmented | bilateral | multilateral_partial | global_consensus" },
    ],
  },
  {
    dimension: "alignment_and_control",
    fields: [
      { name: "alignment_maturity", type: "float", domain: "[0.0, 1.0]" },
      { name: "corrigibility", type: "enum", domain: "verified_corrigible | conditionally_stable | fragile | unaligned" },
      { name: "deception_risk", type: "float", domain: "[0.0, 1.0]" },
    ],
  },
  {
    dimension: "geopolitical_competition",
    fields: [
      { name: "race_intensity", type: "float", domain: "[0.0, 1.0]" },
      { name: "polarity", type: "enum", domain: "unipolar | bipolar | multipolar | non_state_dominated" },
      { name: "espionage_and_proliferation", type: "enum", domain: "contained | moderate_leakage | open_weights_diffusion | uncontrolled" },
    ],
  },
  {
    dimension: "human_ai_relationship",
    fields: [
      { name: "integration_mode", type: "enum", domain: "tool_assistance | cognitive_augmentation | delegated_governance | marginalization | symbiotic_coevolution" },
      { name: "human_agency_preservation", type: "float", domain: "[0.0, 1.0]" },
      { name: "societal_trust", type: "float", domain: "[0.0, 1.0]" },
    ],
  },
  {
    dimension: "technological_concentration",
    fields: [
      { name: "market_structure", type: "enum", domain: "monopoly | oligopoly | competitive_ecosystem | decentralized_mesh" },
      { name: "open_source_viability", type: "float", domain: "[0.0, 1.0]" },
      { name: "frontier_actor_count", type: "integer", domain: "[1, 100]" },
    ],
  },
  {
    dimension: "asi_emergence",
    fields: [
      { name: "emergence_mode", type: "enum", domain: "single_system_breakout | distributed_collective_intelligence | institutional_cyborg_network | constrained_oracle_architecture" },
      { name: "takeoff_speed", type: "enum", domain: "soft_multi_decade | moderate_years | hard_months | acute_days" },
      { name: "strategic_decisiveness", type: "float", domain: "[0.0, 1.0]" },
    ],
  },
];

export function DocumentationTab({
  schemas,
  initialSection = null,
  initialAnchor = null,
  onSectionFocused,
}: {
  schemas: SchemasPayload | null;
  initialSection?: DocSectionId | null;
  initialAnchor?: string | null;
  onSectionFocused?: () => void;
}) {
  const [activeSection, setActiveSection] = useState<DocSectionId>(
    initialSection ?? "overview"
  );
  const [query, setQuery] = useState("");
  const [showRawParamSchema, setShowRawParamSchema] = useState(false);
  const [showRawScenarioSchema, setShowRawScenarioSchema] = useState(false);

  useEffect(() => {
    if (!initialSection) return;
    setActiveSection(initialSection);
    setQuery("");
    if (initialAnchor) {
      const timer = window.setTimeout(() => {
        const el = document.getElementById(initialAnchor);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        onSectionFocused?.();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    onSectionFocused?.();
  }, [initialSection, initialAnchor, onSectionFocused]);

  const matchingSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.keywords.some((k) => k.includes(q))
    );
  }, [query]);

  return (
    <div className="space-y-6">
      <header className="rounded-xl bg-[#102a43] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-widest text-teal-300">
              OASIOS Observatory · Revision {APP_REVISION} (Engine {ENGINE_COMPAT_VERSION})
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">
              Documentation &amp; Pipeline Guides
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-200 sm:text-sm">
              Updated instructions for all six workspaces (22 views, 7 PDF modes), the visual
              system &amp; density controls, guided paths &amp; unified search, culprit-first
              Gate &amp; Collisions, the offline Global Atlas, Source Governance JSON backup,
              Study Plan matched cohorts, and reproducibility tools.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <a
              href={routeHref("discovery")}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-300 px-3 py-1.5 text-slate-950 transition hover:bg-teal-200"
            >
              Global Atlas
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <a
              href={routeHref("gate-collisions")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-white transition hover:bg-white/20"
            >
              Gate &amp; Collisions
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <a
              href={routeHref("governance")}
              className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-white transition hover:bg-white/20"
            >
              Source Governance
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          <div className="obs-card rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BookOpen className="h-4 w-4 text-teal-700" />
              Documentation Index
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter (e.g., atlas, gate, backup, 0.9.4)..."
                className="w-full rounded border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <nav className="space-y-1">
              {matchingSections.length === 0 ? (
                <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                  No documentation sections match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                matchingSections.map((sec) => {
                  const Icon = sec.icon;
                  const active = activeSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(sec.id);
                        if (sec.id === "intelligence") {
                          setTimeout(
                            () => document.getElementById("signal-manual")?.scrollIntoView(),
                            50
                          );
                        }
                      }}
                      className={`w-full rounded-md border p-2.5 text-left transition ${
                        active
                          ? "border-teal-300 bg-teal-50/70 text-teal-900"
                          : "border-transparent hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                        <span>{sec.title}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-600">
                        {sec.summary}
                      </p>
                    </button>
                  );
                })
              )}
            </nav>
          </div>

          <div className="obs-card rounded-lg border border-slate-200 bg-white p-4 text-xs">
            <div className="font-semibold text-slate-900">Quick Version Metadata</div>
            <dl className="mt-2 space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Revision</dt>
                <dd className="text-slate-900 font-semibold">{APP_REVISION}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Engine / Package</dt>
                <dd className="text-slate-900">{ENGINE_COMPAT_VERSION} (compat)</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Schema Version</dt>
                <dd className="text-slate-900">0.1.0 (Draft-07)</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Workspaces</dt>
                <dd className="text-slate-900">6 (18 views)</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Discovery Packs</dt>
                <dd className="text-slate-900">20 langs / 8 concepts</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Canonical Presets</dt>
                <dd className="text-slate-900">11 versioned</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Evidence Pathway</dt>
                <dd className="text-slate-900">bounded_bayesian_v1</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Default Seeds</dt>
                <dd className="text-slate-900">200 / 450 (Multi-ASI)</dd>
              </div>
            </dl>
            <p className="mt-2.5 border-t border-slate-100 pt-2 text-[10.5px] leading-relaxed text-slate-500">
              <code>package.json</code> intentionally remains at <code>0.9.0</code> to preserve
              fingerprint compatibility with the 0.9.0 robustness and backtest reference reports.
            </p>
          </div>
        </aside>

        <section className="space-y-6 lg:col-span-8">
          {activeSection === "intelligence" && <IntelligenceGuide />}
          {activeSection === "workflow" && (
            <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Workflow Guide &amp; Current End-to-End Pipelines
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  OASIOS is organized into <strong>six workspaces</strong>. Stable URL prefixes are
                  preserved across upgrades so bookmarked links and deep links into scenarios,
                  gates, and guides keep working.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-900">
                      Signal Intelligence Pipeline (5 steps)
                    </h3>
                    <a
                      href={routeHref("discovery")}
                      className="text-[11px] font-semibold text-teal-800 hover:underline"
                    >
                      Open →
                    </a>
                  </div>
                  <ol className="mt-2.5 space-y-1.5 text-[11px] text-slate-700">
                    <li>
                      <strong>1. Collect &amp; Search</strong> — Multilingual inbox, Boolean
                      filters, watchlists (Crossref, OpenAlex, GitHub), and event grouping.
                    </li>
                    <li>
                      <strong>2. Radar &amp; Trends</strong> — Priority scoring (novelty ×
                      emergence × acceleration × reach × impact × persistence) and 30-day velocity.
                    </li>
                    <li>
                      <strong>3. Global Atlas</strong> — Offline <code>world-atlas</code> map
                      (dashed amber language hubs vs. solid teal verified countries), Language ↔
                      Concept graph, blind spots, and ungrouped cross-language diffusion.
                    </li>
                    <li>
                      <strong>4. Review &amp; Hypotheses</strong> — Assign event keys, independence
                      groups, stages, and falsifiable claims; back up overrides in Source Governance.
                    </li>
                    <li>
                      <strong>5. Stress-test &amp; Digest</strong> — Push signals into Controlled
                      Lab (locked A/B diff) or save a digest snapshot for PDF export.
                    </li>
                  </ol>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-900">
                      Scenario &amp; Diagnostic Gate Pipeline
                    </h3>
                    <a
                      href={routeHref("experiments")}
                      className="text-[11px] font-semibold text-teal-800 hover:underline"
                    >
                      Open →
                    </a>
                  </div>
                  <ol className="mt-2.5 space-y-1.5 text-[11px] text-slate-700">
                    <li>
                      <strong>1. Design &amp; Seed</strong> — Choose Speculative, Evidence-Based,
                      Genetic, Multi-ASI, or Controlled (11 canonical presets).
                    </li>
                    <li>
                      <strong>2. Generate &amp; Repair</strong> — Sample 30D parameters, map
                      trajectories &amp; uncertainty, synthesize narrative (deterministic template v2
                      or optional Ollama).
                    </li>
                    <li>
                      <strong>3. 3-Stage Validate</strong> — Structural, Semantic, and Consistency
                      checks plus targeted deterministic repair.
                    </li>
                    <li>
                      <strong>4. Gate &amp; Collisions</strong> — If blocked, Experiments shows
                      culprit titles inline; open <strong>See blockers &amp; pairs →</strong> for
                      plain-English fixes and side-by-side diffs.
                    </li>
                    <li>
                      <strong>5. Explore &amp; Publish</strong> — Inspect trajectories, Simulation
                      Lab sweeps, and generate audience-preset PDF reports.
                    </li>
                  </ol>
                </div>
              </div>

              <div className="space-y-5">
                {Object.entries(workflows).map(([group, items]) => (
                  <div key={group} className="space-y-2.5">
                    <h3 className="border-b border-slate-200 pb-1.5 text-sm font-semibold uppercase tracking-wider text-[#102a43]">
                      {group}
                    </h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {Object.entries(items).map(([key, label]) => (
                        <article
                          className="scroll-mt-52 rounded-lg border border-slate-200 bg-white p-3.5 text-xs transition hover:border-teal-300"
                          id={"guide-" + key}
                          key={key}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-semibold text-slate-900">{label}</h4>
                            <a
                              href={routeHref(key)}
                              className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-teal-800 hover:underline"
                            >
                              Open
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          </div>
                          <p className="mt-1.5 leading-relaxed text-slate-600">
                            {guides[key] ?? "Search this guide or open a technical chapter."}
                          </p>
                          {Object.entries(subGuides[key] ?? {}).length > 0 && (
                            <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                              {Object.entries(subGuides[key] ?? {}).map(([id, text]) => (
                                <p
                                  key={id}
                                  id={"guide-" + id}
                                  className="scroll-mt-48 text-[11px] leading-snug text-slate-500"
                                >
                                  {text}
                                </p>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        {activeSection === "overview" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Open Artificial Superintelligence Ontologies and Scenarios Observatory
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                OASIOS is a modular, experiment-driven research framework for exploring,
                generating, validating, and comparing alternative trajectories of Artificial
                Superintelligence (ASI). Rather than acting as a single-point predictive oracle,
                OASIOS investigates how different parameter generation regimes and weak-signal
                evidence shift structural and narrative outcomes.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Primary Research Objectives
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-slate-600">
                  <li>Explore alternative capability, governance, and alignment trajectories.</li>
                  <li>Compare speculative dispersion against evidence-informed attractor stability.</li>
                  <li>Enforce deterministic structural, semantic, and parameter-consistency contracts.</li>
                  <li>Maintain full provenance from ingested signals to parameter sets and scenarios.</li>
                </ul>
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Core Research Questions
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-slate-600">
                  <li>Do evidence-based scenarios diverge systematically from speculative sampling?</li>
                  <li>Which parameter combinations yield distinct emergence and alignment regimes?</li>
                  <li>How do weak signals from arXiv, GitHub, and policy briefs weight future assumptions?</li>
                  <li>How reproducible are seeded generation runs across model configurations?</li>
                </ul>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                Design Principles
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  [
                    "Reproducibility",
                    "Every scenario records its base seed, index, generator class, prompt version, and schema version.",
                  ],
                  [
                    "Traceability",
                    "Evidence-based runs propagate signal weights from parameter_set_signals into scenario_signals.",
                  ],
                  [
                    "Separation of Concerns",
                    "Parameter sampling, narrative generation, multi-stage validation, and comparative analysis are decoupled.",
                  ],
                ].map(([title, desc]) => (
                  <div key={title} className="rounded border border-slate-200 p-3 text-xs">
                    <div className="font-semibold text-slate-900">{title}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{desc}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 text-xs">
              <div className="font-semibold text-teal-950">
                What&apos;s Current in This Release
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-teal-900">
                <li>
                  <strong>Culprit-first Gate &amp; Collisions</strong>: Blocked batches surface
                  culprit scenarios inline in Experiments and expand directly to plain-English fix
                  guidance, semantic warning tables, and side-by-side pair diffs.
                </li>
                <li>
                  <strong>Interactive Global Atlas &amp; 5-Step Discovery Pipeline</strong>: Offline{" "}
                  <code>world-atlas</code> map separating dashed amber language hubs from solid
                  teal analyst-verified countries, plus a Language ↔ Concept network graph and
                  ungrouped cross-language diffusion.
                </li>
                <li>
                  <strong>Source Governance JSON Export/Import</strong>: Portable{" "}
                  <code>oasios-source-governance-backup-v1</code> backups with Merge/Replace
                  previews and validation.
                </li>
                <li>
                  <strong>Prospective Evaluation CLI</strong>: Append-only SHA-256 forecast
                  registry (<code>npm run registry</code>) and 20×80 multilingual benchmark readiness
                  audit (<code>npm run audit:benchmark</code>).
                </li>
              </ul>
            </div>
          </div>
        )}

        {activeSection === "methodology" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Scenario Generation Methodology & Execution Pipeline
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                All generation methods share a common parameter ontology and downstream validation
                pipeline. Compare results only after checking inputs, sampling, engine version and evidence coverage.
              </p>
            </div>
            <MethodologyPanel />

            <div className="rounded border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              <div>EXPERIMENT CONFIGURATION (method, base_seed, count, filters)</div>
              <div className="text-teal-400">  └─► PARAMETER GENERATION (Speculative | Evidence-Based | Genetic | Multi-ASI)</div>
              <div className="text-teal-400">  └─► PARAMETER VALIDATION & REPAIR (10-dimension bounds + cross-field invariants)</div>
              <div className="text-teal-400">  └─► MAPPING, UNCERTAINTY & TRAJECTORY (regime_tags, UQ bounds, causal phases)</div>
              <div className="text-emerald-400">  └─► NARRATIVE & WILDCARDS (Deterministic Template v2 or Optional Ollama LLM)</div>
              <div className="text-amber-300">  └─► 3-STAGE VALIDATION & BATCH AUDIT (Structural → Semantic → Consistency + Repair)</div>
              <div className="text-slate-300">  └─► DIAGNOSTIC GATE, PERSISTENCE & LINEAGE (provenance + validation history)</div>
            </div>

            <div className="space-y-3">
              <div className="rounded border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">1. Speculative Generation</span>
                  <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[11px] text-teal-800">
                    speculative
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600">
                  Uses a deterministic Mulberry32 PRNG seeded with{" "}
                  <code className="rounded bg-slate-100 px-1">base_seed + index</code> to sample across
                  all 10 ASI trajectory dimensions. Cross-field invariants prevent impossible
                  combinations—such as pairing a{" "}
                  <code className="rounded bg-slate-100 px-1">monopoly</code> market structure with
                  many frontier actors, or <code className="rounded bg-slate-100 px-1">discontinuous</code>{" "}
                  capability pace with low recursive self-improvement rates.
                </p>
              </div>

              <div className="rounded border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">2. Evidence-Based Generation</span>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700">
                    evidence_based
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600">
                  Uses a bounded <strong>heuristic log-odds</strong> update (legacy scheme ID{" "}
                  <code className="rounded bg-slate-100 px-1">bounded_bayesian_log_odds_v1</code>)
                  from documented baseline priors (<code className="rounded bg-slate-100 px-1">createBaseParameters</code>),
                  filtering weak signals by classification, <code className="rounded bg-slate-100 px-1">min_relevance</code>,
                  verified-source rules, and a strict 35% per-signal batch reuse cap. Polarity-aware{" "}
                  <code className="rounded bg-slate-100 px-1">direction-rules-v1</code> profiles accumulate
                  bounded <code className="rounded bg-slate-100 px-1">tanh</code> log-odds shifts per dimension,
                  recording anchor attribution and empirical vs. speculative uncertainty intervals.
                </p>
              </div>

              <div className="rounded border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">3. Genetic Evolution Generation</span>
                  <span className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800">
                    genetic
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600">
                  Evolves 30-parameter chromosomes with rank-normalized NSGA-II scoring, epsilon clone
                  filtering, k=3 tournament selection, categorical-aware domain crossover, bounded
                  mutation, and deterministic repair via{" "}
                  <code className="rounded bg-slate-100 px-1">POST /api/evolution/run</code> or{" "}
                  <code className="rounded bg-slate-100 px-1">POST /api/pipeline/evolve</code>.
                </p>
              </div>

              <div className="rounded border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">4. Multi-ASI Interaction Synthesis</span>
                  <span className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[11px] text-teal-800">
                    multi_asi
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600">
                  Models <strong>2–12 concurrent superintelligences</strong> across origins, corporate/state/open
                  sponsors, substrates, architectures, lineages, alignment postures, and objectives.
                  Assigns valid randomized defaults on actor creation (plus 2-decimal share normalization
                  to 100%), computes pairwise interaction edges, capability concentration (HHI), and
                  ecosystem regimes, and promotes or combines existing scenarios into unified rosters.
                </p>
              </div>

              <div className="rounded border border-teal-200 bg-teal-50/40 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">5. Controlled Scenario Exploration</span>
                  <span className="rounded bg-teal-100 px-2 py-0.5 font-mono text-[11px] text-teal-800">
                    controlled
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600">
                  Explore five tools for controlled boundary testing. <strong>Manual</strong> (all 30
                  schema parameters), <strong>11 canonical presets</strong> (boundary stress tests), and{" "}
                  <strong>A → B Linear Interpolation</strong> sweeps (step-indexed <code>t = 0 → 1</code>).
                  Use One-Factor Ladder for a single input and Paired Diff for two scenarios. When <code>parameters_locked: true</code>, downstream validators flag cross-field
                  conflicts explicitly instead of silently mutating values. Controlled runs carry{" "}
                  <strong>0% empirical coverage</strong> (<code>researcher-controlled / non-empirical</code>),
                  are excluded from pooled means, <code>n_eff</code>, correlations, and empirical diagnostic
                  gates, and render as teal diamond landmarks (dashed polylines for sweeps) in the Phase
                  Space Explorer, Figures 3A/3D, and Tables 1S/2A.
                </p>
              </div>
            </div>
          </div>
        )}

        {activeSection === "ontology" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  10-Dimension Trajectory Parameter Ontology
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Every OASIOS parameter set consists of 30 typed variables grouped into 10 subsystems.
                </p>
              </div>
              {schemas?.parameter_schema && (
                <button
                  type="button"
                  onClick={() => setShowRawParamSchema((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showRawParamSchema ? "Hide Raw JSON Schema" : "View parameter_schema.json"}
                </button>
              )}
            </div>

            {showRawParamSchema && schemas?.parameter_schema && (
              <pre className="max-h-80 overflow-auto rounded border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] text-slate-100">
                {JSON.stringify(schemas.parameter_schema, null, 2)}
              </pre>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {PARAMETER_DIMENSIONS.map((dim) => (
                <div
                  key={dim.dimension}
                  className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs"
                >
                  <div className="font-mono font-semibold text-teal-800">{parameterMeta(dim.fields[0].name)?.group}</div>
                  <div className="mt-2 space-y-2">
                    {dim.fields.map((f) => (
                      <div key={f.name} className="border-t border-slate-200/70 pt-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-medium text-slate-900" title={parameterMeta(f.name)?.description}>{getParameterLabel(f.name)}</span>
                          <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                            {f.type}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                          {f.domain}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="font-semibold">Cross-Parameter Validation Invariants</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
                <li>
                  <code>Market Structure = &quot;monopoly&quot;</code> requires{" "}
                  <code>Frontier Actor Count &lt;= 2</code>.
                </li>
                <li>
                  <code>Market Structure = &quot;decentralized_mesh&quot;</code> requires{" "}
                  <code>Frontier Actor Count &gt;= 3</code>.
                </li>
                <li>
                  <code>Corrigibility Regime = &quot;verified_corrigible&quot;</code> forbids{" "}
                  <code>Deception Risk &gt; 0.5</code>.
                </li>
                <li>
                  <code>Takeoff Speed = &quot;soft_multi_decade&quot;</code> with{" "}
                  <code>AI Emergence Horizon &lt; 10</code> raises a consistency warning.
                </li>
              </ul>
            </div>
          </div>
        )}

        {activeSection === "scenario-schema" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Scenario Schema & Regime Tag Derivation
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Generated scenarios conform strictly to Draft-07{" "}
                  <code className="rounded bg-slate-100 px-1">scenario_schema.json</code> with{" "}
                  <code className="rounded bg-slate-100 px-1">additionalProperties: false</code>.
                </p>
              </div>
              {schemas?.scenario_schema && (
                <button
                  type="button"
                  onClick={() => setShowRawScenarioSchema((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showRawScenarioSchema ? "Hide Raw JSON Schema" : "View scenario_schema.json"}
                </button>
              )}
            </div>

            {showRawScenarioSchema && schemas?.scenario_schema && (
              <pre className="max-h-80 overflow-auto rounded border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] text-slate-100">
                {JSON.stringify(schemas.scenario_schema, null, 2)}
              </pre>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Field</th>
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Contract</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["title", "Narrator", "String, 3–200 chars, distinct from summary"],
                    ["executive_summary", "Narrator", "String, 10–2000 chars, min 40 words, no raw parameter dumps"],
                    ["target_horizon_years", "ParameterMapper", "Exact match to AI Emergence Horizon"],
                    ["emergence_profile", "ParameterMapper", "Exact mode, takeoff_speed, capability_pace, strategic_decisiveness (±0.05)"],
                    ["narrative_arcs", "Narrator", "4 chronological stages (min 25 words each): catalyst, acceleration, inflection_point, stabilization"],
                    ["implications", "Narrator", "4 dimensions (min 25 words each): economic, geopolitical, societal, alignment"],
                    ["wildcards", "Narrator", "1–5 unique low-probability high-impact events"],
                    ["regime_tags", "ParameterMapper", "Derived lowercase snake_case analytical regime identifiers"],
                  ].map(([field, src, desc]) => (
                    <tr key={field}>
                      <td className="px-3 py-2 font-mono font-semibold text-teal-800">{field}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{src}</td>
                      <td className="px-3 py-2 text-slate-700">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                Temporal, Uncertainty & Wildcard Extensions
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-mono font-semibold text-teal-800">uncertainty_quantification</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Decomposes parameters into epistemic (signal-backed), assumption-driven, and
                    speculative classes with plausible interval bounds.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-mono font-semibold text-teal-800">trajectory</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Time-stepped capability/governance curves, alignment lag dynamics, causal graph
                    edges, and transition/inflection events.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-mono font-semibold text-teal-800">structured_wildcards</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Typed shock objects enabling computational counterfactual scenario branching via{" "}
                    <code>/api/scenarios/:id/branch-wildcard</code>.
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                Deterministic Regime Tag Derivation Rules
              </h3>
              <div className="space-y-2 text-xs">
                {[
                  [
                    "fast_takeoff_regime vs. gradual_transition_regime",
                    "fast_takeoff_regime when pace ∈ {rapid, discontinuous} or takeoff_speed ∈ {hard_months, acute_days}; otherwise gradual_transition_regime.",
                  ],
                  [
                    "high_alignment_assurance vs. acute_alignment_vulnerability",
                    "high_alignment_assurance when alignment_maturity ≥ 0.70 and deception_risk ≤ 0.35; acute_alignment_vulnerability when maturity < 0.35 or deception_risk ≥ 0.65.",
                  ],
                  [
                    "strong_global_governance vs. uncoordinated_regulatory_landscape",
                    "strong_global_governance when enforcement_capacity ≥ 0.65 and coordination ∈ {multilateral_partial, global_consensus}; uncoordinated when laissez_faire or fragmented.",
                  ],
                  [
                    "intense_geopolitical_race",
                    "Assigned whenever Geopolitical Race Intensity ≥ 0.70.",
                  ],
                  [
                    "concentrated_compute_power vs. diffused_capability_ecosystem",
                    "concentrated_compute_power for monopoly/oligopoly; diffused_capability_ecosystem for competitive_ecosystem/decentralized_mesh.",
                  ],
                ].map(([pair, rule]) => (
                  <div key={pair} className="rounded border border-slate-200 bg-slate-50 p-3">
                    <div className="font-mono font-semibold text-slate-900">{pair}</div>
                    <p className="mt-1 text-[11px] text-slate-600">{rule}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeSection === "validation" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  3-Stage Validation, Repair &amp; Diagnostic Gates
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Every generated scenario undergoes fail-closed validation. If parameter-derived
                  fields drift during inference, OASIOS repairs them deterministically in code before
                  re-validating. Completed batches then pass through Diagnostic Publication Gates.
                </p>
              </div>
              <a
                href={routeHref("gate-collisions")}
                className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100"
              >
                Open Gate &amp; Collisions
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="space-y-4">
              <div className="rounded border border-slate-200 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Stage 1 — StructuralValidator
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Verifies presence, types, array bounds, and string lengths of all 8 required
                  scenario fields. Emits <code className="rounded bg-slate-100 px-1">SCHEMA_VIOLATION</code>{" "}
                  errors on mismatch.
                </p>
              </div>

              <div className="rounded border border-slate-200 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Stage 2 — SemanticValidator &amp; Cross-Scenario Batch Integrity
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Enforces narrative quality thresholds from{" "}
                  <code className="rounded bg-slate-100 px-1">config/settings.json</code> plus
                  cross-scenario boilerplate and duplicate wildcard detection:
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    ["PARAMETER_DUMP", "snake_case key=value pasted into prose (error)"],
                    ["IDENTIFIER_LEAK", "Raw snake_case parameter identifiers in prose (error)"],
                    ["PLACEHOLDER_TEXT", "Lorem ipsum, TODO, TBD, or bracketed fill prompts (error)"],
                    ["MODEL_META_TEXT", "AI refusal or self-reference phrases (error)"],
                    ["FORMATTING_ARTIFACT", "Unescaped Markdown fences or JSON fragments (error)"],
                    ["LOW_WORD_COUNT", "Sections < 25 words or executive_summary < 40 words (error)"],
                    ["DUPLICATE_CONTENT", "Jaccard similarity >= 0.80 within or > 0.60 across batch peers (error)"],
                    ["BATCH_BOILERPLATE_DUPLICATE", "Repeated boilerplate prose across peer scenarios in a batch (flag/error)"],
                    ["BATCH_DUPLICATE_WILDCARDS", "Identical wildcard sets across peer scenarios in a batch (flag/error)"],
                    ["EVIDENCE_POLARITY_CONFLICT", "Narrative contradicts linked evidence direction profile (warning/error)"],
                    ["TEXT_PARAMETER_CONFLICT", "Prose contradicts parameter polarity or regime rules (error)"],
                    ["DUPLICATE_NARRATIVE", "Complete duplicate or near-identical narrative >= 0.98 similarity (blocks gate)"],
                  ].map(([code, desc]) => (
                    <div key={code} className="rounded bg-slate-50 px-2.5 py-2 text-[11px]">
                      <span className="font-mono font-semibold text-teal-800">{code}</span>
                      <div className="mt-0.5 text-slate-600">{desc}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded border border-slate-200 p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Stage 3 — ConsistencyValidator &amp; Diagnostic Publication Gates
                </div>
                <p className="text-xs text-slate-600">
                  Cross-checks <code className="rounded bg-slate-100 px-1">target_horizon_years</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">emergence_profile</code>, and{" "}
                  <code className="rounded bg-slate-100 px-1">regime_tags</code> against{" "}
                  <code className="rounded bg-slate-100 px-1">ParameterMapper</code> output. Targeted
                  repair (<code className="rounded bg-slate-100 px-1">max_correction_attempts: 2</code>)
                  fixes drifted parameter fields and conflicting prose fields before gate scoring.
                </p>

                <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                  {[
                    ["Min Effective N", "n_eff >= 3.0 (advisory >= 10)"],
                    ["Top-1 Capture Cap", "<= 35% provenance share"],
                    ["Semantic Warnings", "0 max in validated set"],
                    ["Unrelated Boilerplate", "<= 10% batch rate"],
                    ["Unverified Sources", "<= 25% corpus share"],
                    ["Single Source Cap", "<= 30% corpus share"],
                    ["Near-Duplicate Block", "similarity >= 0.98"],
                    ["Resample Policy", "max 2 attempts (n >= 5)"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded border border-slate-200 bg-slate-50 p-2">
                      <div className="font-semibold text-slate-900">{k}</div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-slate-600">{v}</div>
                    </div>
                  ))}
                </div>

                <div className="rounded border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950">
                  <strong>Informational <code>template_overlap</code> vs. Blocking{" "}
                  <code>unrelated_boilerplate</code>:</strong> Cross-experiment pairs where both
                  scenarios come from the deterministic offline template (
                  <code>oasios-deterministic-template-v2</code>) with distinct 30D parameters and
                  similarity below <code>0.98</code> are tracked separately as informational{" "}
                  <code>template_overlap</code>. Intra-experiment collisions, identical-parameter
                  duplicates, cross-experiment LLM collisions, and near-duplicates (
                  <code>&gt;= 0.98</code>) always count as blocking.
                </div>
              </div>

              <div className="rounded border border-teal-200 bg-teal-50/40 p-4 text-xs space-y-2">
                <div className="font-semibold text-teal-950">
                  How to Diagnose &amp; Fix a Blocked Experiment
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-slate-700">
                  <li>
                    <strong>Spot the culprit in Experiments</strong> — Blocked rows in{" "}
                    <em>Design → Experiments</em> list the exact blocking/flagged scenario titles
                    inline. Click <strong>See blockers &amp; pairs →</strong> to jump straight to
                    that batch in <em>Evidence → Gate &amp; Collisions</em>.
                  </li>
                  <li>
                    <strong>Review the blocking reasons &amp; checklist</strong> — Expand the
                    collapsible 3-step instructions if needed, check the KPI cards, and read the
                    plain-English fix checklist attached to each blocking reason code.
                  </li>
                  <li>
                    <strong>Inspect culprit-first scenarios &amp; warnings</strong> — Blocking
                    scenarios sort to the top and auto-expand their{" "}
                    <code>semantic_warning_details</code> (field path, warning code, exact message,
                    and recommended fix). Use the flat <strong>All semantic warnings</strong> table
                    to triage across the whole batch.
                  </li>
                  <li>
                    <strong>Compare colliding pairs side by side</strong> — Filter the{" "}
                    <strong>Colliding &amp; overlapping pairs</strong> table (blocking vs.
                    informational <code>template_overlap</code>) and open any pair modal to compare
                    shared prose, wildcards, and parameter differences, with deep links directly to
                    each scenario.
                  </li>
                  <li>
                    <strong>Re-assess historical runs &amp; rerun</strong> — Saved older
                    assessments show a live reassessment prompt when stored details predate newer
                    fields. After adjusting parameters, wildcards, or signal diversity (or using{" "}
                    <code>POST /api/experiments/:id/resample</code>), re-run validation to clear
                    the gate.
                  </li>
                </ol>
              </div>
            </div>
          </div>
        )}

        {activeSection === "signals" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Signal Intelligence, Global Atlas &amp; Source Governance
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Collects, normalizes, deduplicates, classifies, maps, and verifies external weak
                  signals for downstream evidence-based scenario generation.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <a
                  href={routeHref("discovery")}
                  className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2.5 py-1 font-semibold text-teal-900 hover:bg-teal-100"
                >
                  Open Discovery
                  <ArrowUpRight className="h-3 w-3" />
                </a>
                <a
                  href={routeHref("governance")}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Source Governance
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-4 text-xs space-y-2">
              <div className="font-semibold text-teal-950">
                5-Step Global Signal Intelligence Pipeline
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 text-[11px]">
                {[
                  ["1. Collect & Search", "Multilingual inbox, watchlists, Boolean filters"],
                  ["2. Radar & Trends", "Priority scoring and 30-day velocity windows"],
                  ["3. Global Atlas", "Offline map, concept graph & diffusion"],
                  ["4. Review & Claims", "Event keys, independence groups & stages"],
                  ["5. Test & Digest", "Controlled Lab diff & PDF snapshot export"],
                ].map(([step, desc]) => (
                  <div key={step} className="rounded border border-teal-200/80 bg-white p-2">
                    <div className="font-semibold text-slate-900">{step}</div>
                    <div className="mt-0.5 text-slate-600">{desc}</div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-600">
                The live pipeline banner in <em>Discover → Global Signal Intelligence</em> displays
                counts for each stage—click any step to jump straight to that view. For full
                formulas and examples, open the 12-chapter{" "}
                <button
                  type="button"
                  onClick={() => setActiveSection("intelligence")}
                  className="font-semibold text-teal-800 hover:underline"
                >
                  Global Signal Intelligence manual
                </button>
                .
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Globe2 className="h-4 w-4 text-teal-700" />
                Interactive Global Atlas (Offline Vector Map &amp; Concept Graph)
              </div>
              <p className="leading-relaxed text-slate-600">
                The Global Atlas runs completely offline using bundled{" "}
                <code className="rounded bg-slate-100 px-1">world-atlas</code> topology and{" "}
                <code className="rounded bg-slate-100 px-1">topojson-client</code>. It strictly
                separates <strong>language hubs</strong> (publication language only) from{" "}
                <strong>analyst-verified countries</strong> (entered in review notes):
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                <li>
                  <strong>Layer toggles</strong>: Switch between <strong>Both</strong>,{" "}
                  <strong>Language hubs</strong> (dashed amber hub markers across 20 configured
                  languages), and <strong>Verified countries</strong> (solid teal choropleth fills
                  with alias normalization and explicit unmatched-country reporting).
                </li>
                <li>
                  <strong>Language ↔ Concept network graph</strong>: Bipartite graph linking active
                  languages to the 8 mapped ontology concepts so regional topic concentration is
                  visible at a glance.
                </li>
                <li>
                  <strong>Coverage &amp; blind-spots table</strong>: Explicitly lists configured
                  languages with zero collected documents so coverage gaps are never hidden.
                </li>
                <li>
                  <strong>Cross-language event diffusion</strong>: Computed from{" "}
                  <em>ungrouped</em> filtered rows so enabling <em>Group events</em> in the inbox
                  does not collapse multi-language links. Earliest collection timestamp is day zero
                  (measuring monitoring lag, not origin).
                </li>
              </ul>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="font-semibold text-slate-900">6 Domain Classifications</div>
                <ul className="mt-2 space-y-1 font-mono text-[11px] text-slate-700">
                  <li>• ai_capability</li>
                  <li>• compute_and_hardware</li>
                  <li>• alignment_and_safety</li>
                  <li>• governance_and_policy</li>
                  <li>• geopolitics_and_security</li>
                  <li>• economic_and_labor</li>
                  <li className="text-slate-500">• general_weak_signal (fallback)</li>
                </ul>
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="font-semibold text-slate-900">Relevance Scoring Formula</div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                  Bounded deterministically in <code className="rounded bg-white px-1">[0.0, 1.0]</code>{" "}
                  as the sum of:
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                  <li>
                    <strong>Keyword Score</strong> (up to <code>0.65</code>): weighted matches on
                    high-priority terms (<code>superintelligence</code>, <code>asi</code>,{" "}
                    <code>Corrigibility Regime</code>, <code>export_control</code>, etc.).
                  </li>
                  <li>
                    <strong>Domain Score</strong> (<code>0.04–0.20</code>): bonus by classified
                    subsystem relevance.
                  </li>
                  <li>
                    <strong>Completeness Score</strong> (up to <code>0.15</code>): title, content
                    richness, and attributed source presence.
                  </li>
                </ul>
              </div>
            </div>

            <div className="rounded border border-slate-200 p-4 text-xs space-y-2">
              <div className="font-semibold text-slate-900">
                Deduplication, Cross-Feed Clustering & Directional Profiles
              </div>
              <p className="leading-relaxed text-slate-600">
                Incoming signals compute a normalized SHA-256 content hash over title and content to
                prevent duplicate ingestion. Live SSRF-safe RSS/Atom, arXiv, and Hacker News feeds run
                through <code className="rounded bg-slate-100 px-1">clusterSignalEvents</code> so
                syndicated multi-feed stories are grouped before trend detection or parameter synthesis,
                while <code className="rounded bg-slate-100 px-1">direction-rules-v1</code> annotates
                per-dimension polarity for the bounded Bayesian evidence pathway.
              </p>
            </div>

            <div className="space-y-4 rounded border border-slate-200 p-4 text-xs">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  Source Verification Statuses &amp; Governance Tiers (
                  {SOURCE_REVIEW_STATUS_CATALOG.length} Types)
                </h3>
                <p className="mt-1 leading-relaxed text-slate-600">
                  Every signal source resolves to a <code className="rounded bg-slate-100 px-1">review_status</code>{" "}
                  that controls two downstream behaviors: (1) its{" "}
                  <strong>evidence weight multiplier</strong> during Bayesian parameter synthesis
                  (<code className="rounded bg-slate-100 px-1">1.05x</code> verified,{" "}
                  <code className="rounded bg-slate-100 px-1">0.65x</code> unverified/crowd/market,{" "}
                  <code className="rounded bg-slate-100 px-1">0.45x</code> unreviewed code or social
                  posts), and (2) whether its signals count toward the{" "}
                  <strong>25% unverified corpus share cap</strong> in report-scope diagnostic gates.
                  You can override any source&apos;s status from{" "}
                  <strong>Signal Intelligence &rarr; Verify sources</strong>.
                </p>
              </div>

              <div className="space-y-4">
                {SOURCE_GOVERNANCE_GROUPS.map((group) => {
                  const entries = SOURCE_REVIEW_STATUS_CATALOG.filter(
                    (s) => s.group === group.key
                  );
                  const isUnverifiedGroup = group.key === "unverified_and_crowd";
                  return (
                    <div
                      key={group.key}
                      className={`rounded-md border p-3 ${
                        isUnverifiedGroup
                          ? "border-amber-200 bg-amber-50/40"
                          : "border-slate-200 bg-slate-50/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="font-semibold text-slate-900">{group.shortLabel}</div>
                        <div
                          className={`font-mono text-[10px] font-semibold ${
                            isUnverifiedGroup ? "text-amber-800" : "text-emerald-700"
                          }`}
                        >
                          {isUnverifiedGroup
                            ? "Counts toward 25% unverified cap"
                            : "Verified · exempt from 25% cap"}
                        </div>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                        {group.summary}
                      </p>

                      <div className="mt-2.5 overflow-x-auto rounded border border-slate-200 bg-white">
                        <table className="w-full min-w-[600px] divide-y divide-slate-200 text-left text-[11px]">
                          <thead className="bg-slate-50 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                            <tr>
                              <th className="px-2.5 py-1.5">Status ID / Label</th>
                              <th className="px-2.5 py-1.5 text-right">Weight</th>
                              <th className="px-2.5 py-1.5">Meaning &amp; Typical Examples</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {entries.map((entry) => (
                              <tr key={entry.value} className="align-top">
                                <td className="px-2.5 py-2 whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {entry.label}
                                  </div>
                                  <code className="text-[10px] text-slate-500">
                                    {entry.value}
                                  </code>
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                  <span
                                    className={
                                      entry.unverified
                                        ? "text-amber-700"
                                        : "text-emerald-700"
                                    }
                                  >
                                    {entry.weight}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 leading-relaxed text-slate-600">
                                  <div>{entry.description}</div>
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    Examples: {entry.examples}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-md border border-teal-200 bg-teal-50/40 p-3 text-[11px] leading-relaxed text-slate-700">
                <div className="font-semibold text-teal-950">
                  Source Verification Export / Import (JSON Backup)
                </div>
                <p className="mt-1">
                  In <strong>Evidence → Source Governance</strong>, use <strong>Export JSON</strong>{" "}
                  to download all saved source verification overrides as{" "}
                  <code className="rounded bg-white px-1">oasios-source-governance-backup-v1</code>.
                  Use <strong>Import JSON</strong> (accepts the versioned envelope or a raw array,
                  5 MB limit) to validate entries against the status catalog, deduplicate by source
                  slug, inspect skipped invalid rows, and preview exact{" "}
                  <strong>new / updated / unchanged / removed</strong> counts before applying in{" "}
                  <strong>Merge</strong> (keep unmentioned overrides) or <strong>Replace</strong>{" "}
                  (mirror the file) mode.
                </p>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                Note: Overriding a source&apos;s verification status persists locally (via{" "}
                <code className="rounded bg-slate-100 px-1">PUT /api/signals/governance/:slug</code>)
                or in your signed-in Firestore workspace under{" "}
                <code className="rounded bg-slate-100 px-1">sourceGovernance</code>, and never
                alters the 25% diagnostic gate threshold itself. Vendor sources retain their
                corporate <code className="rounded bg-slate-100 px-1">independence_group</code> so
                shared parent organizations are still disclosed separately.
              </p>
            </div>
          </div>
        )}

        {activeSection === "simulation-lab" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Simulation Lab &amp; Independent Baselines
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Open Model robustness to compare three flashpoint formulations on identical
                inputs. The Jansen study varies six numeric inputs and five heuristic coefficients
                independently. Inspect first-order effects, total effects and paired bootstrap
                intervals. The preset audit varies one coefficient at a time and tests a chosen
                decision threshold. Download the JSON report to replay the study using
                <code> npm run robustness -- --verify report.json</code>.
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Unified deterministic sweep engine (<code>POST /api/analysis/sweep</code>) for
                exploring how the 30-parameter OASIOS schema, cross-field repair rules, trajectory
                dynamics, and two structurally independent analytical baselines behave under
                systematic variation.
              </p>
            </div>

            <div className="rounded border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
              <div className="font-semibold">Methodological Scope Disclosure</div>
              <p className="mt-1 leading-relaxed text-[11px] text-amber-900">
                Simulation Lab diagnostics characterize internal properties of the OASIOS
                parameter schema, cross-field repair rules, and stylized analytical models. They{" "}
                <strong>do not</strong> represent confirmed real-world event probabilities or
                empirical forecast frequencies. Real-world calibration requires verified external
                observations and prospective resolution of pre-registered foresight scorecards.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-[11px]">
              <div className="rounded border border-slate-200 bg-white p-3 space-y-1">
                <div className="font-semibold text-slate-900">Phase 4: Simulation Lab Upgrades</div>
                <p className="text-slate-600 leading-relaxed">
                  Multi-seed replication envelopes (1–15 replicates, mean/median/IQR &amp; 95% bootstrap CIs), reproducible <code>SweepManifest</code> hashes (<code>seed</code>, <code>engine_version</code>, <code>corpus_sha256</code>, <code>config_hash</code>), 2D parameter interaction heatmaps, method-normalized deterministic comparisons, size-bounded persistence (max 20), and JSON/CSV export.
                </p>
              </div>
              <div className="rounded border border-slate-200 bg-white p-3 space-y-1">
                <div className="font-semibold text-slate-900">Phase 5: Time-Series Research</div>
                <p className="text-slate-600 leading-relaxed">
                  Event-cluster deduplicated daily/weekly/monthly aggregation, rolling windows (7d/14d/30d), linear velocity, independence-group diversity adjustment, z-score/CUSUM changepoint detection, feed-coverage bias flags, and lagged Spearman/Pearson cross-correlation strictly isolating <code>verified_external</code> from <code>illustrative_seed</code> observations with an explicit <code>insufficient_data</code> gate.
                </p>
              </div>
              <div className="rounded border border-slate-200 bg-white p-3 space-y-1">
                <div className="font-semibold text-slate-900">Phase 6 &amp; Validation Hardening</div>
                <p className="text-slate-600 leading-relaxed">
                  Interactive <strong>Signal Phase Space</strong> (8 axes: <code>relevance_score</code>, <code>confidence_score</code>, <code>signal_age_days</code>, <code>source_review_weight</code>, <code>directional_polarity_magnitude</code>, <code>dimension_impact_spread</code>, <code>linked_scenario_count</code>, <code>event_cluster_multiplicity</code>; color by domain/tier/group; SVG/PNG export), Source Matrix, Directional Polarity, Event Clusters, Residual Triage, and <strong>18/18 negative controls</strong> caught by the 3-stage validator.
                </p>
              </div>
            </div>

            <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
              <div className="font-semibold text-slate-900">Sweep Controls &amp; Reproducibility</div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                Every run uses a seeded deterministic Mulberry32 PRNG so identical settings
                reproduce identical basins, elementary effects, perturbations, scans, and tree
                splits.
              </p>
              <div className="grid grid-cols-1 gap-2 pt-1 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Ensemble Source</div>
                  <div className="mt-0.5 text-slate-600">
                    <code>hybrid</code> (corpus + synthetic backfill), <code>synthetic</code>{" "}
                    (pure schema sample), or <code>corpus</code> (saved scenarios only).
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Target Metric</div>
                  <div className="mt-0.5 text-slate-600">
                    Continuous output tracked by Morris, jitter, ablation, and tipping-point scans:
                    <code>max_alignment_lag</code>, <code>peak_flashpoint_risk</code>,{" "}
                    <code>AI Emergence Horizon</code>, or <code>Deception Risk</code>.
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Condition Target</div>
                  <div className="mt-0.5 text-slate-600">
                    Discrete label explained by the CART tree: <code>transition_regime</code>,{" "}
                    <code>Emergence Mode</code>, <code>Takeoff Speed</code>, or{" "}
                    <code>high_flashpoint_risk</code>.
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Focus Scan Driver</div>
                  <div className="mt-0.5 text-slate-600">
                    Forces a chosen numeric parameter to be included in the 1D tipping-point grid
                    scans alongside the top sensitivity drivers.
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Sample Size &amp; Seed</div>
                  <div className="mt-0.5 text-slate-600">
                    Controls ensemble size (default <code>n=80</code>) and PRNG seed (default{" "}
                    <code>2026</code>) for exact replication across experiments.
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="font-semibold text-slate-900">Quick Jump</div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10.5px]">
                    {[
                      ["sim-attractors", "1. Attractors"],
                      ["sim-sensitivity", "2. Morris"],
                      ["sim-robustness", "3. Robustness"],
                      ["sim-transitions", "4. Tipping Points"],
                      ["sim-conditions", "5. Rules"],
                      ["sim-independent", "6. Models A/B/C"],
                    ].map(([id, label]) => (
                      <a
                        key={id}
                        href={`#${id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                        className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 font-medium text-teal-800 hover:bg-teal-100"
                      >
                        {label}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div id="sim-attractors" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                1. Scenario Attractors (30D Gower k-medoids Basins)
              </h3>
              <p className="leading-relaxed text-slate-600">
                Computes pairwise mixed-type <strong>30D Gower distances</strong> across numeric,
                integer, and categorical parameters (using the shared distance metric from{" "}
                <code>Analysis</code>), then runs deterministic <strong>k-medoids</strong>{" "}
                clustering over candidate cluster counts <code>k = 2..maxK</code> (up to 6). The
                partition maximizing the average <strong>silhouette score</strong> is returned as
                the scenario attractor basins.
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                <li>
                  <strong>Silhouette score</strong>: Ranges from <code>-1</code> to <code>+1</code>;
                  higher values indicate tighter, better-separated scenario basins.
                </li>
                <li>
                  <strong>Basin share &amp; posture</strong>: Shows relative ensemble mass and
                  dominant emergence mode, takeoff speed, transition regime, and corrigibility.
                </li>
                <li>
                  <strong>Medoid exemplar</strong>: Actual nearest-center scenario from the run
                  (clickable straight into the Scenarios inspector when drawn from the corpus).
                </li>
              </ul>
            </div>

            <div id="sim-sensitivity" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                2. Global Parameter Sensitivity (30D Morris Elementary Effects)
              </h3>
              <p className="leading-relaxed text-slate-600">
                Runs full 30-dimensional Morris One-At-a-Time (OAT) screening across all{" "}
                <strong>16 numeric parameters</strong> (normalized step{" "}
                <code>Δ = 0.20</code>) and all <strong>14 categorical enums</strong> (single-category
                flips to alternate valid domain options), with default <code>12</code> trajectories.
                Use the panel&apos;s <code>All / Numeric / Categorical</code> filter to inspect each
                group independently.
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                <li>
                  <strong>μ* (mean absolute elementary effect)</strong>: Overall magnitude of a
                  parameter&apos;s influence on the selected target metric, avoiding sign
                  cancellation.
                </li>
                <li>
                  <strong>σ (standard deviation of elementary effects)</strong>: Dispersion across
                  trajectories — high <code>σ</code> relative to <code>μ*</code> indicates strong
                  nonlinearity, thresholds, or cross-parameter interaction effects.
                </li>
                <li>
                  <strong>Normalized importance</strong>: Scales the top-ranked parameter to{" "}
                  <code>100%</code> for rapid visual triage.
                </li>
              </ul>
            </div>

            <div id="sim-robustness" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                3. Robustness &amp; Ablation Suite (3a–3d)
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[11px]">
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">3a. Numeric Jitter Perturbation</div>
                  <p className="mt-1 text-slate-600">
                    Applies uniform random jitter at <code>±5%</code>, <code>±10%</code>, and{" "}
                    <code>±20%</code> of each numeric parameter&apos;s domain span. Reports
                    cross-field repair trigger rate, transition-regime flip rate, mean Gower drift,
                    and mean / p95 absolute output delta (<code>|Δy|</code>).
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">3b. Domain Midpoint-Lock Ablation</div>
                  <p className="mt-1 text-slate-600">
                    Holds each of the 10 ontology subsystems constant at its midpoint values while
                    letting the remaining 9 vary. Higher <strong>variance reduction %</strong>{" "}
                    indicates a subsystem drives a larger share of outcome spread.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">3c. Rule-Threshold Sensitivity</div>
                  <p className="mt-1 text-slate-600">
                    Re-evaluates the ensemble under three alignment/deception/corrigibility rule
                    thresholds: <code>strict (-0.10)</code> (align ≥ 0.60, decep cap 0.50, corr cap
                    0.40), <code>baseline</code> (0.70 / 0.60 / 0.50), and{" "}
                    <code>relaxed (+0.10)</code> (0.80 / 0.70 / 0.60) to quantify how strongly
                    hard-coded invariants shape scenario outcomes.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">3d. Signal-Corpus Robustness</div>
                  <p className="mt-1 text-slate-600">
                    Measures weak-signal pipeline sensitivity via{" "}
                    <strong>Total Variation Distance (TVD)</strong> when dropping the single largest
                    signal source (leave-top-source-out drift) and under a simulated{" "}
                    <code>15%</code> classifier label-flip noise test.
                  </p>
                </div>
              </div>
            </div>

            <div id="sim-transitions" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                4. Nonlinear Transition &amp; Tipping-Point Scans
              </h3>
              <p className="leading-relaxed text-slate-600">
                Sweeps the selected focus driver and top Morris drivers across a dense{" "}
                <strong>21-point 1D grid</strong> spanning each parameter&apos;s full valid domain
                while anchoring other inputs at the ensemble reference profile. Each spark chart
                highlights:
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                <li>
                  <strong>Max step jump (<code>max Δ</code>)</strong>: Largest adjacent change in
                  the target metric across the grid, locating steep gradients or threshold cliffs.
                </li>
                <li>
                  <strong>Dashed amber vertical lines</strong>: Points where the trajectory{" "}
                  <code>transition_regime</code> flips between discrete states.
                </li>
                <li>
                  <strong>Red dots</strong>: Grid values where deterministic cross-field repair
                  rules fired to enforce ontology consistency.
                </li>
              </ul>
            </div>

            <div id="sim-conditions" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                5. Interpretable Condition Rules (Depth-2 CART Tree)
              </h3>
              <p className="leading-relaxed text-slate-600">
                Fits a shallow, human-readable <strong>depth-2 CART decision tree</strong> using{" "}
                <strong>Gini impurity reduction</strong> over the sweep ensemble to extract compact{" "}
                <code>IF … AND … THEN …</code> rules describing when a chosen regime, emergence
                mode, takeoff speed, or high flashpoint risk emerges.
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                <li>
                  <strong>Support</strong>: Count and percentage of ensemble scenarios matching the
                  rule path.
                </li>
                <li>
                  <strong>Purity %</strong>: Share of matching scenarios belonging to the predicted
                  outcome class.
                </li>
                <li>
                  <strong>Lift vs Base</strong>: Ratio of rule purity to the outcome&apos;s base
                  rate in the full sweep (<code>&gt; 1.0×</code> means enrichment).
                </li>
                <li>
                  <strong>In-sample caveat</strong>: Tree fit accuracy is measured in-sample on the
                  current sweep — treat rules as hypothesis-generating summaries, not out-of-sample
                  forecasts.
                </li>
              </ul>
            </div>

            <div id="sim-independent" className="scroll-mt-20 rounded border border-slate-200 p-4 text-xs space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                6. Independent Modelling Assumptions Comparison (Models A / B / C)
              </h3>
              <p className="leading-relaxed text-slate-600">
                Evaluates every scenario in the sweep across three structurally distinct models to
                surface structural uncertainty and cross-model divergence:
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-[11px]">
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">Model A · OASIOS Structural</div>
                  <div className="mt-0.5 font-mono text-[10px] text-teal-800">
                    Rule-constrained trajectory
                  </div>
                  <p className="mt-1 text-slate-600">
                    Uses <code>buildScenarioTrajectory()</code> over repaired 30D parameters to
                    produce horizon, alignment lag, flashpoint risk, and transition regime.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">
                    Model B · Compute-Economics Takeoff
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-teal-800">
                    Logarithmic OOM crossing-time
                  </div>
                  <p className="mt-1 text-slate-600">
                    Estimates effective log-OOMs/year progress from compute scaling, algorithmic
                    efficiency, R&amp;D capital multiplier, actor parallelism, and hardware/energy
                    drag toward a stylized 6-OOM threshold (reduced by recursive self-improvement).
                    Classifies <code>compressive_takeoff</code> (≤6y),{" "}
                    <code>sustained_scaling</code> (≤16y), or <code>slow_capital_drag</code>.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">
                    Model C · Game-Theoretic Racing
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-teal-800">
                    Logistic deterrence equilibrium
                  </div>
                  <p className="mt-1 text-slate-600">
                    Balances defection payoff (race intensity, strategic decisiveness, polarity
                    fragmentation, proliferation leakage) against verifiable deterrence (enforcement
                    capacity, international coordination, interpretability, market concentration) via
                    a logistic escalation curve.
                  </p>
                </div>
              </div>
              <p className="pt-1 text-[11px] leading-relaxed text-slate-600">
                Comparison metrics include <strong>Spearman rank correlation (ρ)</strong>,{" "}
                <strong>MAE</strong>, <strong>risk-bucket agreement %</strong>, regime
                distributions across all three models, and the{" "}
                <strong>top divergent scenarios</strong> ranked by composite divergence score so
                analysts can inspect exactly where assumptions disagree.
              </p>
            </div>
          </div>
        )}

        {activeSection === "research-cli" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Research CLI &amp; 0.9.4 Reproducibility Tools
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Local command-line tools for prospective forecast tracking, external multilingual
                benchmark readiness auditing, robustness replay, and parameter contribution audits.
                See <code>docs/evaluation-0.9.4.md</code> for the full protocol.
              </p>
            </div>

            <div className="rounded border border-amber-200 bg-amber-50/70 p-3.5 text-[11px] leading-relaxed text-amber-950">
              <strong>Version &amp; Trust Note:</strong> Milestone <strong>0.9.4</strong> keeps{" "}
              <code>package.json</code> at <strong>0.9.0</strong> for fingerprint compatibility with
              historical robustness and backtest reports. All CLI tools run locally on files
              without external telemetry. Hash chains and readiness flags verify internal structure
              and chronology relative to a separately retained checkpoint—not real-world truth or
              reviewer independence.
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <div className="font-semibold text-slate-900">
                  1. Prospective Forecast Registry (Append-Only JSONL Ledger)
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Pre-register falsifiable binary forecasts with UTC cutoff dates, evidence snapshot
                  SHA-256 digests, and ontology/configuration versions. Uses an exclusive{" "}
                  <code>.lock</code> file during writes and SHA-256 previous-entry chaining.
                </p>
                <pre className="mt-2 overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">{`npm run registry -- register forecasts.jsonl register-input.json
npm run registry -- amend forecasts.jsonl amendment-input.json
npm run registry -- resolve forecasts.jsonl resolution-input.json
npm run registry -- verify forecasts.jsonl [EXPECTED_HEAD_SHA256]
npm run registry -- evaluate forecasts.jsonl CUTOFF AS_OF evaluation.json`}</pre>
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <div className="font-semibold text-slate-900">
                  2. External Multilingual Benchmark Audit (20 languages × 80 distinct documents)
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Checks language-stratified document counts (1,600 total target), paired blind
                  reviews (exactly two distinct reviewer IDs per row), cross-split event/text/source
                  overlap, and event-cluster bootstrap intervals. Held-out scores stay hidden unless{" "}
                  <code>--heldout</code> is explicitly passed for a frozen final check.
                </p>
                <pre className="mt-2 overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">{`npm run --silent audit:benchmark -- dataset.json
npm run --silent audit:benchmark -- dataset.json --heldout`}</pre>
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 p-4">
                <div className="font-semibold text-slate-900">
                  3. Forecast Evaluation, Robustness Replay &amp; Verification Suite
                </div>
                <pre className="mt-2 overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">{`npm run evaluate -- forecast cards.json CUTOFF AS_OF forecast-eval.json
npm run evaluate -- backtest input.json CUTOFF AS_OF backtest-eval.json
npm run robustness -- --verify reports/robustness-v0.9.0.json
npm run --silent audit:parameters
npm run verify:manifest -- manifest.json
npm run check:schemas && npm test && npm run lint && npm run build`}</pre>
              </div>
            </div>
          </div>
        )}

        {activeSection === "api" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                REST API &amp; Runtime Configuration
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Backend API routes exposed by the Express server on port 3000.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Method & Path</th>
                    <th className="px-3 py-2 font-medium">Responsibility</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["GET /api/health", "Service health and store entity counts"],
                    ["GET /api/overview", "Dashboard metrics, regime tag frequency, and recent items"],
                    ["GET /api/experiments", "List experiments with diagnostic gates and validated/rejected counts"],
                    ["POST /api/experiments", "Create a speculative, evidence_based, genetic, or multi_asi experiment"],
                    ["POST /api/experiments/:id/run", "Execute seeded parameter & scenario generation cycles (plus stateless /api/pipeline/execute-experiment)"],
                    ["POST /api/experiments/:id/resample", "Recover blocked evidence_based batches via stratified re-sampling (/api/pipeline/resample-experiment)"],
                    ["DELETE /api/experiments/:id", "Cascade delete an experiment and its parameter sets/scenarios"],
                    ["GET /api/scenarios", "Filter scenarios by experiment_id, method, or status"],
                    ["GET /api/scenarios/:id", "Full scenario detail, trajectory, uncertainty profile, wildcards, and signals"],
                    ["POST /api/scenarios/:id/audit", "Re-run 3-stage validation, targeted repair, and batch peer checks"],
                    ["POST /api/scenarios/:id/branch-wildcard", "Branch a counterfactual child scenario from a structured wildcard (/api/pipeline/branch-wildcard)"],
                    ["POST /api/scenarios/validate", "Validate a custom scenario payload against reference parameters"],
                    ["GET /api/signals", "List classified, event-clustered signals, trends, and classifier benchmarks"],
                    ["POST /api/signals/ingest", "Extract, deduplicate, classify, score, and direction-annotate a signal"],
                    ["PUT/DELETE /api/signals/governance/:slug", "Persist or remove local source verification status overrides (used by Import JSON)"],
                    ["GET/POST /api/signals/feeds", "List or register SSRF-safe live RSS/Atom feeds (plus /api/signals/feeds/sync)"],
                    ["GET /api/database/export", "Export portable JSON bundles (?scope=all|scenarios|signals&download=1)"],
                    ["POST /api/database/import", "Duplicate-checked dry-run inspection or merge into local store (/api/pipeline/prepare-database-merge)"],
                    ["GET /api/signals/time-series", "Deduplicated daily/weekly/monthly signal series, rolling stats, velocity, diversity adjustment, and feed-bias diagnostics"],
                    ["GET /api/signals/changepoints", "Deterministic z-score and two-sided CUSUM burst/drop/regime-shift candidates with top signals and domains"],
                    ["GET /api/empirical/cross-correlation", "Lagged Spearman/Pearson alignment strictly separating verified_external vs illustrative_seed with insufficient_data gate"],
                    ["GET/POST /api/empirical/observations", "Manage quantitative empirical baseline indicator series (source_url http/https required when data_origin=verified_external)"],
                    ["POST /api/empirical/observations/import", "Bulk CSV/JSON import with deduplication and strict data_origin parity validation"],
                    ["GET/POST/PATCH /api/validity/scorecards", "Manage pre-registered external validity foresight questions, lock resolutions, and compute prospective vs backfill Brier/BSS"],
                    ["GET /api/analysis/suite & /api/report-data", "Statistical suite (30D Gower n_eff, CIs, scorecards, calibration bins) and PDF/HTML report payloads including Sections 11 & 12"],
                    ["POST /api/analysis/sweep", "Run deterministic 30D Simulation Lab sweep (multi-seed replication envelopes, manifest, Morris sensitivity, 2D heatmap, method comparison)"],
                    ["POST /api/analysis/sweep/heatmap", "Fast 2D parameter interaction heatmap / phase-slice rescan for tipping edges"],
                    ["GET/POST/DELETE /api/analysis/sweeps", "List, persist (max 20), inspect latest (/latest), or delete saved Simulation Lab sweep summaries"],
                    ["GET /api/schemas & /api/reports", "Draft-07 JSON schemas and historical calibration reports"],
                    ["POST /api/evolution/run & /api/pipeline/evolve", "Execute NSGA-II genetic cross-breeding & mutation pipeline"],
                    ["GET /api/multi-asi/presets", "List curated Multi-ASI roster templates and domain option catalogs"],
                    ["POST /api/multi-asi/run & /api/pipeline/multi-asi", "Synthesize 2–12 actor Multi-ASI ecosystems from rosters or combined scenarios"],
                    ["GET /api/controlled/presets", "List the 11 versioned canonical boundary stress-test presets"],
                    ["POST /api/controlled/validate", "Validate researcher-defined parameters (never mutates locked params) with optional auto-repair diff"],
                    ["POST /api/controlled/generate & /interpolate", "Generate single locked controlled scenarios or A → B linear interpolation sweeps"],
                    ["GET /api/ollama/models", "Check local Ollama runtime availability and list installed models"],
                  ].map(([endpoint, desc]) => (
                    <tr key={endpoint}>
                      <td className="px-3 py-2 font-mono font-medium text-teal-800">{endpoint}</td>
                      <td className="px-3 py-2 text-slate-700">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs space-y-3">
              <div className="font-semibold text-slate-900">
                Running Locally, Persistence &amp; Installers
              </div>
              <div className="space-y-1.5 text-slate-600">
                <p>
                  Run locally on Linux, macOS, or Windows with <strong>Node.js &gt;= 22.18.0</strong>{" "}
                  (<strong>24.12+ LTS</strong> recommended). Signed-in workspaces default to a{" "}
                  <strong>Local-First</strong> browser policy (IndexedDB with{" "}
                  <code>localStorage</code> fallback) for zero automatic Firestore quota usage, with
                  an optional <strong>Cloud Sync</strong> toggle and explicit idempotent{" "}
                  <strong>Push / Pull</strong> actions in <em>Overview → Database &amp; Storage</em>.
                  Signed-out preview state persists in{" "}
                  <code>data/processed/oasios_store.json</code> (seeded from{" "}
                  <code>data/seed/oasios_store.json</code>), with cross-machine JSON export/import
                  merge. Without Ollama running, OASIOS executes deterministically via{" "}
                  <code>oasios-deterministic-template-v2</code>.
                </p>
                <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">{`# Cross-platform guided setup & health check (Linux / macOS / Windows):
npm run setup
npm run start:local     # Production server (http://localhost:3000)
npm run dev             # Development mode (Express + Vite middleware)
npm run doctor          # Environment diagnostics & smoke test

# Linux turnkey installer (with optional Ollama + systemd service):
bash scripts/install-linux.sh --with-ollama --model Gemma3:4b --systemd`}</pre>
              </div>
              <div className="border-t border-slate-200 pt-2.5">
                <div className="font-semibold text-slate-900">Environment Variables (.env.example)</div>
                <div className="mt-1.5 grid grid-cols-1 gap-2 font-mono text-[11px] sm:grid-cols-2">
                  <div>
                    <span className="text-teal-800">HOST</span>=127.0.0.1 (bind address)
                  </div>
                  <div>
                    <span className="text-teal-800">PORT</span>=3000 (Express + Vite port)
                  </div>
                  <div>
                    <span className="text-teal-800">OLLAMA_HOST</span>=http://localhost:11434 (optional LLM)
                  </div>
                  <div>
                    <span className="text-teal-800">OPENALEX_API_KEY</span> (optional higher rate limit)
                  </div>
                  <div>
                    <span className="text-teal-800">TRUST_PROXY</span>=false (trusted reverse proxy only)
                  </div>
                  <div>
                    <span className="text-teal-800">OASIOS_AUTO_SYNC_ON_START</span>=false
                  </div>
                  <div>
                    <span className="text-teal-800">LOG_LEVEL</span>=INFO
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        </section>
      </div>
    </div>
  );
}
