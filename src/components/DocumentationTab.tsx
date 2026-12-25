import { MethodologyPanel } from "./MethodologyPanel";
import {IntelligenceGuide,guideKeywords} from "./IntelligenceGuide";
import {getParameterLabel,parameterMeta} from "../utils/parameterLabels";
import {guides,workspaceMenus as workflows,subGuides} from "../utils/workflow";
import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Code2,
  Cpu,
  FlaskConical,
  GitMerge,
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
  | "api";

interface DocSectionMeta {
  id: DocSectionId;
  title: string;
  summary: string;
  icon: typeof BookOpen;
  keywords: string[];
}

const SECTIONS: DocSectionMeta[] = [
 {id:"intelligence",title:"Global Signal Intelligence",summary:"Extended research manual with 12 chapters, examples and scoring formulas",keywords:guideKeywords,icon:BookOpen},
 {id:"workflow",title:"Workflow guide",summary:"Navigation, research and reports",keywords:Object.values(guides),icon:BookOpen},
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
    title: "5. 3-Stage Validation & Repair",
    summary: "Structural, Semantic, and Consistency checks plus deterministic parameter repair.",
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
    ],
  },
  {
    id: "signals",
    title: "6. Signal Intelligence",
    summary: "Weak signal ingestion, SHA-256 deduplication, domain classification, scoring, and trends.",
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
    id: "api",
    title: "8. API, Transfer & Configuration",
    summary: "REST endpoints, database export/import merge, local startup, and environment variables.",
    icon: Terminal,
    keywords: [
      "api",
      "endpoints",
      "rest",
      "ollama_host",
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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <aside className="space-y-4 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BookOpen className="h-4 w-4 text-indigo-600" />
            OASIOS Documentation
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter topics (e.g., validation, signal, seed)..."
              className="w-full rounded border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <nav className="space-y-1">
            {matchingSections.length === 0 ? (
              <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                No documentation sections match "{query}".
              </div>
            ) : (
              matchingSections.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {setActiveSection(sec.id);if(sec.id==="intelligence")setTimeout(()=>document.getElementById("signal-manual")?.scrollIntoView(),50)}}
                    className={`w-full rounded-md border p-2.5 text-left transition ${
                      active
                        ? "border-indigo-300 bg-indigo-50/70 text-indigo-900"
                        : "border-transparent hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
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

        <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <div className="font-semibold text-slate-900">Quick Version Metadata</div>
          <dl className="mt-2 space-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between">
              <dt className="text-slate-500">Framework</dt>
              <dd className="text-slate-900">OASIOS v0.9.0</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Schema Version</dt>
              <dd className="text-slate-900">0.1.0 (Draft-07)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Evidence Pathway</dt>
              <dd className="text-slate-900">bounded_bayesian_v1</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Default Seeds</dt>
              <dd className="text-slate-900">200 / 450 (Multi-ASI)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Multi-ASI Actors</dt>
              <dd className="text-slate-900">2–12</dd>
            </div>
          </dl>
        </div>
      </aside>

      <section className="space-y-6 lg:col-span-8">
        {activeSection==="intelligence"&&<IntelligenceGuide/>}
        {activeSection==="workflow"&&<section>{Object.entries(workflows).map(([group,items])=><div key={group} className="mb-8"><h2 className="text-xl font-bold">{group}</h2>{Object.entries(items).map(([key,label])=><article className="mt-4 scroll-mt-52 rounded-lg border border-slate-200 bg-white p-4" id={"guide-"+key} key={key}><h3 className="font-semibold text-indigo-700">{label}</h3><p>{guides[key]??"Search this guide or open a technical chapter."}</p>{Object.entries(subGuides[key]??{}).map(([id,text])=><p key={id} id={"guide-"+id} className="mt-3 scroll-mt-48 text-sm">{text}</p>)}</article>)}</div>)}</section>}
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
              <div className="text-indigo-400">  └─► PARAMETER GENERATION (Speculative | Evidence-Based | Genetic | Multi-ASI)</div>
              <div className="text-indigo-400">  └─► PARAMETER VALIDATION & REPAIR (10-dimension bounds + cross-field invariants)</div>
              <div className="text-indigo-400">  └─► MAPPING, UNCERTAINTY & TRAJECTORY (regime_tags, UQ bounds, causal phases)</div>
              <div className="text-emerald-400">  └─► NARRATIVE & WILDCARDS (Deterministic Template v2 or Optional Ollama LLM)</div>
              <div className="text-amber-300">  └─► 3-STAGE VALIDATION & BATCH AUDIT (Structural → Semantic → Consistency + Repair)</div>
              <div className="text-slate-300">  └─► DIAGNOSTIC GATE, PERSISTENCE & LINEAGE (provenance + validation history)</div>
            </div>

            <div className="space-y-3">
              <div className="rounded border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">1. Speculative Generation</span>
                  <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700">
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
                  Uses <code className="rounded bg-slate-100 px-1">bounded_bayesian_log_odds_v1</code>{" "}
                  from calibrated baseline priors (<code className="rounded bg-slate-100 px-1">createBaseParameters</code>),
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
                  <span className="rounded bg-violet-50 px-2 py-0.5 font-mono text-[11px] text-violet-700">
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
                  <div className="font-mono font-semibold text-indigo-700">{parameterMeta(dim.fields[0].name)?.group}</div>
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
                      <td className="px-3 py-2 font-mono font-semibold text-indigo-700">{field}</td>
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
                  <div className="font-mono font-semibold text-indigo-700">uncertainty_quantification</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Decomposes parameters into epistemic (signal-backed), assumption-driven, and
                    speculative classes with plausible interval bounds.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-mono font-semibold text-indigo-700">trajectory</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Time-stepped capability/governance curves, alignment lag dynamics, causal graph
                    edges, and transition/inflection events.
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <div className="font-mono font-semibold text-indigo-700">structured_wildcards</div>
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
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                3-Stage Validation Pipeline & Deterministic Repair
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Every generated scenario undergoes fail-closed validation. If parameter-derived
                fields drift during inference, OASIOS repairs them deterministically in code before
                re-validating.
              </p>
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
                  Stage 2 — SemanticValidator & Cross-Scenario Batch Integrity
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Enforces narrative quality thresholds from <code className="rounded bg-slate-100 px-1">config/settings.json</code>{" "}
                  plus cross-scenario boilerplate and duplicate wildcard detection:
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
                    ["IDENTICAL_WILDCARDS", "Identical wildcard sets across peer scenarios in a batch (error)"],
                  ].map(([code, desc]) => (
                    <div key={code} className="rounded bg-slate-50 px-2.5 py-2 text-[11px]">
                      <span className="font-mono font-semibold text-indigo-700">{code}</span>
                      <div className="mt-0.5 text-slate-600">{desc}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded border border-slate-200 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  Stage 3 — ConsistencyValidator, Targeted Repair & Diagnostic Gates
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Cross-checks <code className="rounded bg-slate-100 px-1">target_horizon_years</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">emergence_profile</code>, and{" "}
                  <code className="rounded bg-slate-100 px-1">regime_tags</code> against{" "}
                  <code className="rounded bg-slate-100 px-1">ParameterMapper</code> output and enforces
                  semantic/parameter polarity consistency as errors (
                  <code className="rounded bg-slate-100 px-1">TEXT_PARAMETER_CONFLICT</code>). Targeted
                  repair (<code className="rounded bg-slate-100 px-1">max_correction_attempts: 2</code>)
                  fixes both drifted parameter fields and conflicting prose fields. Completed batches
                  then pass through Diagnostic Publication Gates (<code className="rounded bg-slate-100 px-1">n_eff &gt;= 3.0</code>,
                  top-1 signal capture <code className="rounded bg-slate-100 px-1">&lt;= 35%</code>, unrelated boilerplate{" "}
                  <code className="rounded bg-slate-100 px-1">&lt;= 10%</code>). Complete duplicate narratives block publication regardless of ancestry.
                </p>
              </div>
            </div>
          </div>
        )}

        {activeSection === "signals" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Signal Intelligence Subsystem
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Collects, normalizes, deduplicates, classifies, and scores external weak signals for
                downstream evidence-based scenario generation.
              </p>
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
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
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
                        className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700 hover:bg-indigo-100"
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
                  <div className="mt-0.5 font-mono text-[10px] text-indigo-700">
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
                  <div className="mt-0.5 font-mono text-[10px] text-indigo-700">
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
                  <div className="mt-0.5 font-mono text-[10px] text-indigo-700">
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

        {activeSection === "api" && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                REST API & Runtime Configuration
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
                    ["GET /api/controlled/presets", "List the 6 curated extreme boundary stress-test presets"],
                    ["POST /api/controlled/validate", "Validate researcher-defined parameters (never mutates locked params) with optional auto-repair diff"],
                    ["POST /api/controlled/generate & /interpolate", "Generate single locked controlled scenarios or A → B linear interpolation sweeps"],
                    ["GET /api/ollama/models", "Check local Ollama runtime availability and list installed models"],
                  ].map(([endpoint, desc]) => (
                    <tr key={endpoint}>
                      <td className="px-3 py-2 font-mono font-medium text-indigo-700">{endpoint}</td>
                      <td className="px-3 py-2 text-slate-700">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs space-y-3">
              <div className="font-semibold text-slate-900">
                Running Locally, Persistence & Installers
              </div>
              <div className="space-y-1.5 text-slate-600">
                <p>
                  Run locally on Linux, macOS, or Windows with <strong>Node.js 24.12+</strong>. Signed-in workspaces default to a <strong>Local-First</strong> browser policy (IndexedDB with <code>localStorage</code> fallback) for zero automatic Firestore quota usage, with an optional <strong>Cloud Sync</strong> toggle and explicit idempotent <strong>Push / Pull</strong> actions in the header. Signed-out preview state persists in <code>data/processed/oasios_store.json</code> (seeded from <code>data/seed/oasios_store.json</code>), with cross-machine JSON export/import merge in <strong>Overview → Database &amp; Storage</strong>. Without Ollama running, OASIOS executes deterministically via <code>oasios-deterministic-template-v2</code>.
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
                    <span className="text-indigo-700">HOST</span>=127.0.0.1 (bind address)
                  </div>
                  <div>
                    <span className="text-indigo-700">PORT</span>=3000 (Express + Vite port)
                  </div>
                  <div>
                    <span className="text-indigo-700">OLLAMA_HOST</span>=http://localhost:11434 (optional LLM)
                  </div>
                  <div>
                    <span className="text-indigo-700">LOG_LEVEL</span>=INFO
                  </div>
                  <div>
                    <span className="text-indigo-700">OASIOS_AUTO_SYNC_ON_START</span>=false
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
