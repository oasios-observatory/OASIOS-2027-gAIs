import { useMemo, useState } from "react";
import {
  BookOpen,
  Code2,
  Cpu,
  GitMerge,
  Layers,
  Radio,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";

interface SchemasPayload {
  parameter_schema: Record<string, unknown> | null;
  scenario_schema: Record<string, unknown> | null;
}

type DocSectionId =
  | "overview"
  | "methodology"
  | "ontology"
  | "scenario-schema"
  | "validation"
  | "signals"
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
      "speculative",
      "evidence_based",
      "genetic",
      "multi_asi",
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
    title: "4. Scenario Schema & Regime Tags",
    summary: "Structured scenario contract, narrative arcs, implications, and tag derivation rules.",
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
    ],
  },
  {
    id: "api",
    title: "7. API & Configuration Reference",
    summary: "REST endpoints, calibration reports, environment variables, and Ollama fallback.",
    icon: Terminal,
    keywords: [
      "api",
      "endpoints",
      "rest",
      "ollama_host",
      "port",
      "reports",
      "501",
      "health",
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

export function DocumentationTab({ schemas }: { schemas: SchemasPayload | null }) {
  const [activeSection, setActiveSection] = useState<DocSectionId>("overview");
  const [query, setQuery] = useState("");
  const [showRawParamSchema, setShowRawParamSchema] = useState(false);
  const [showRawScenarioSchema, setShowRawScenarioSchema] = useState(false);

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
                    onClick={() => setActiveSection(sec.id)}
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
              <dd className="text-slate-900">OASIOS v0.1.0</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Schema Version</dt>
              <dd className="text-slate-900">0.1.0 (Draft-07)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Prompt Revision</dt>
              <dd className="text-slate-900">v1.1</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Default Seed</dt>
              <dd className="text-slate-900">200 / 42</dd>
            </div>
          </dl>
        </div>
      </aside>

      <section className="space-y-6 lg:col-span-8">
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
                pipeline so outputs remain directly comparable across experiments.
              </p>
            </div>

            <div className="rounded border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              <div>EXPERIMENT CONFIGURATION (method, base_seed, count, filters)</div>
              <div className="text-indigo-400">  └─► PARAMETER GENERATION (Speculative | Evidence-Based | Genetic | Multi-ASI)</div>
              <div className="text-indigo-400">  └─► PARAMETER VALIDATION (10-dimension bounds + cross-parameter invariants)</div>
              <div className="text-indigo-400">  └─► PARAMETER MAPPING (target_horizon_years, emergence_profile, regime_tags)</div>
              <div className="text-emerald-400">  └─► NARRATIVE SYNTHESIS (Optional Ollama OLLAMA_HOST or Deterministic Synthesizer)</div>
              <div className="text-amber-300">  └─► 3-STAGE VALIDATION (Structural → Semantic → Consistency + Deterministic Repair)</div>
              <div className="text-slate-300">  └─► PERSISTENCE & PROVENANCE (scenario_signals + validation_results history)</div>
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
                  all 10 ASI trajectory dimensions. When coherence enforcement is enabled, coupled
                  constraints prevent impossible combinations—such as pairing a{" "}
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
                  Starts from calibrated baseline priors, filters ingested weak signals by optional{" "}
                  <code className="rounded bg-slate-100 px-1">classification</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">min_relevance</code>, and{" "}
                  <code className="rounded bg-slate-100 px-1">max_signals</code>, and applies weighted
                  classification deltas scaled by <code className="rounded bg-slate-100 px-1">evidence_weight</code>{" "}
                  (default <code className="rounded bg-slate-100 px-1">0.65</code>). Each selected signal
                  retains an influence weight{" "}
                  <code className="rounded bg-slate-100 px-1">clamp(relevance × confidence, 0.05, 1.0)</code>{" "}
                  propagated from the parameter set to the generated scenario.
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
                  Evolves 10-dimension parameter chromosomes via k=3 tournament selection, domain
                  crossover, and bounded mutations optimizing composite novelty, diversity,
                  consistency, and significance fitness via{" "}
                  <code className="rounded bg-slate-100 px-1">POST /api/evolution/run</code>.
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
                  Models 2–6 concurrent superintelligences spanning heterogeneous origins (engineered,
                  emergent, hybrid, forked, recursive offspring), sponsors (sovereign states, frontier
                  labs, open collectives, autonomous DAOs), hardware substrates, and cognitive
                  architectures. Computes pairwise strategic interaction edges, capability concentration
                  (HHI), coordination stability, and flashpoint risk, and supports promoting and
                  combining existing OASIOS scenarios into unified multi-ASI ecosystems.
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
                  <div className="font-mono font-semibold text-indigo-700">{dim.dimension}</div>
                  <div className="mt-2 space-y-2">
                    {dim.fields.map((f) => (
                      <div key={f.name} className="border-t border-slate-200/70 pt-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-medium text-slate-900">{f.name}</span>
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
                  <code>market_structure = &quot;monopoly&quot;</code> requires{" "}
                  <code>frontier_actor_count &lt;= 2</code>.
                </li>
                <li>
                  <code>market_structure = &quot;decentralized_mesh&quot;</code> requires{" "}
                  <code>frontier_actor_count &gt;= 3</code>.
                </li>
                <li>
                  <code>corrigibility = &quot;verified_corrigible&quot;</code> forbids{" "}
                  <code>deception_risk &gt; 0.5</code>.
                </li>
                <li>
                  <code>takeoff_speed = &quot;soft_multi_decade&quot;</code> with{" "}
                  <code>horizon_years &lt; 10</code> raises a consistency warning.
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
                    ["executive_summary", "Narrator", "String, 10–2000 chars, min 8 words, no raw parameter dumps"],
                    ["target_horizon_years", "ParameterMapper", "Exact match to ai_capability_progression.horizon_years"],
                    ["emergence_profile", "ParameterMapper", "Exact mode, takeoff_speed, capability_pace, strategic_decisiveness (±0.05)"],
                    ["narrative_arcs", "Narrator", "4 chronological stages: catalyst, acceleration, inflection_point, stabilization"],
                    ["implications", "Narrator", "4 analytical dimensions: economic, geopolitical, societal, alignment"],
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
                    "Assigned whenever geopolitical_competition.race_intensity ≥ 0.70.",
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
                  Stage 2 — SemanticValidator
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Detects failure modes common in quantized local LLMs without making slow LLM
                  critic calls:
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    ["PARAMETER_DUMP", "snake_case key=value pasted into prose (error)"],
                    ["IDENTIFIER_LEAK", "Raw snake_case parameter identifiers in prose (error)"],
                    ["PLACEHOLDER_TEXT", "Lorem ipsum, TODO, TBD, or bracketed fill prompts (error)"],
                    ["MODEL_META_TEXT", "AI refusal or self-reference phrases (error)"],
                    ["FORMATTING_ARTIFACT", "Unescaped Markdown fences or JSON fragments (error)"],
                    ["LOW_WORD_COUNT", "Sections < 5 words or summary < 8 words (error)"],
                    ["DUPLICATE_CONTENT", "Jaccard similarity >= 0.80 across narrative sections (error)"],
                    ["PARAMETER_RECITAL", "3+ decimal numbers recited in one field (warning)"],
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
                  Stage 3 — ConsistencyValidator & Deterministic Repair
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Cross-checks <code className="rounded bg-slate-100 px-1">target_horizon_years</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">emergence_profile</code>, and{" "}
                  <code className="rounded bg-slate-100 px-1">regime_tags</code> against{" "}
                  <code className="rounded bg-slate-100 px-1">ParameterMapper</code> output (
                  <code className="rounded bg-slate-100 px-1">PARAMETER_MISMATCH</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">TAG_CONTRADICTION</code>,{" "}
                  <code className="rounded bg-slate-100 px-1">TAG_MISSING</code>) and flags semantic
                  polarity/alignment drift with{" "}
                  <code className="rounded bg-slate-100 px-1">TEXT_PARAMETER_CONFLICT</code> warnings.
                  Iteration 1 applies deterministic repair to parameter-derived fields without
                  modifying narrative prose.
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
                    <code>corrigibility</code>, <code>export_control</code>, etc.).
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

            <div className="rounded border border-slate-200 p-4 text-xs">
              <div className="font-semibold text-slate-900">
                Deduplication & Thematic Trend Detection
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-600">
                Incoming signals compute a normalized SHA-256 content hash over title and content to
                prevent duplicate persistence. Trend detection aggregates non-stopword terms
                appearing across at least 2 distinct signals, ranking emerging themes by occurrence
                count and mean relevance score.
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
                    ["GET /api/health", "Service health and in-memory entity counts"],
                    ["GET /api/overview", "Dashboard metrics, regime tag frequency, and recent items"],
                    ["GET /api/experiments", "List experiments with validated/total scenario counts"],
                    ["POST /api/experiments", "Create a speculative, evidence_based, or planned genetic experiment"],
                    ["POST /api/experiments/:id/run", "Execute N seeded parameter & scenario generation cycles"],
                    ["DELETE /api/experiments/:id", "Cascade delete an experiment and its parameter sets/scenarios"],
                    ["GET /api/scenarios", "Filter scenarios by experiment_id, method, or status"],
                    ["GET /api/scenarios/:id", "Full scenario detail, validation history, and linked signals"],
                    ["POST /api/scenarios/:id/audit", "Re-run 3-stage validation and deterministic repair audit"],
                    ["POST /api/scenarios/validate", "Validate a custom scenario payload against reference parameters"],
                    ["GET /api/signals", "List classified signals and detected thematic trends"],
                    ["POST /api/signals/ingest", "Extract, deduplicate, classify, and score a new weak signal"],
                    ["GET /api/reports", "Load historical validation calibration reports from reports/*.json"],
                    ["GET /api/schemas", "Return Draft-07 parameter_schema.json and scenario_schema.json"],
                    ["GET /api/analysis/comparative", "Aggregate comparative metrics across speculative, evidence_based, genetic, and multi_asi runs"],
                    ["POST /api/evolution/run", "Execute genetic cross-breeding & mutation pipeline"],
                    ["GET /api/multi-asi/presets", "List curated Multi-ASI roster templates and domain option catalogs"],
                    ["POST /api/multi-asi/run", "Synthesize and persist a Multi-ASI scenario from presets, custom rosters, or existing scenarios"],
                    ["POST /api/pipeline/multi-asi", "Stateless Multi-ASI synthesis for authenticated cloud-synced sessions"],
                    ["GET /api/ollama/models", "Check local Ollama runtime availability and list installed models (/api/tags)"],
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
                Running Locally & Linux Installer
              </div>
              <div className="space-y-1.5 text-slate-600">
                <p>
                  Run locally on Linux, macOS, or Windows with <strong>Node.js 20+</strong> (<code>v22.6+</code> recommended) and optional <strong>Ollama</strong> (<code>qwen2.5:3b</code> default in <code>config/ollama.json</code>). Without Ollama running, OASIOS executes deterministically via <code>oasios-deterministic-template-v2</code>.
                </p>
                <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">{`# Linux turnkey installer (with optional Ollama + systemd service):
bash scripts/install-linux.sh
bash scripts/install-linux.sh --with-ollama --model qwen2.5:3b --systemd

# Manual local startup (all platforms):
npm install && npm run build && NODE_ENV=production npm start`}</pre>
              </div>
              <div className="border-t border-slate-200 pt-2.5">
                <div className="font-semibold text-slate-900">Environment Variables (.env.example)</div>
                <div className="mt-1.5 grid grid-cols-1 gap-2 font-mono text-[11px] sm:grid-cols-2">
                  <div>
                    <span className="text-indigo-700">PORT</span>=3000 (Express + Vite server port)
                  </div>
                  <div>
                    <span className="text-indigo-700">OLLAMA_HOST</span>=http://localhost:11434 (optional local LLM)
                  </div>
                  <div>
                    <span className="text-indigo-700">LOG_LEVEL</span>=INFO
                  </div>
                  <div>
                    <span className="text-indigo-700">DATABASE_PATH</span>=data/oasios.db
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
