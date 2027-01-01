# OASIOS Observatory
[Session Handover](SESSION_HANDOVER.md) · [Phase 0–7 Roadmap](docs/oasios-2-roadmap.md) · [Execution & Intervention Metrics (P0-10)](docs/p0-10.md) · [Backup & Recovery Drill (P0-09)](docs/p0-09.md)

[Release Candidate 1.0.0-rc.1 · Feature freeze & acceptance audit report](docs/release-candidate-1.0.0-rc.1.md)

[Milestone 0.9.7 · Reproducibility, reporting, methods & documentation index](docs/README.md) · [Methods & Limitations](docs/methods-and-limitations.md) · [Changelog](CHANGELOG.md)

[Milestone 0.9.6 · Visual system, density modes and accessibility](docs/visual-system.md)

[Milestone 0.9.5 · Research workflow, unified search and guided paths](docs/workflow-guide.md)

[Milestone 0.9.4 · Prospective registry, forecast evaluation and multilingual audit](docs/evaluation-0.9.4.md)

[Milestone 0.9.3 · Research methods and parameter audit](docs/methodology-0.9.3.md)

[Version 0.9 · Historical backtests, reviewer adjudication and benchmark releases](docs/independent-evaluation.md)

[Version 0.8 · Portable research packages, SQLite archive and offline replay](docs/research-packages.md)

[Version 0.7 · Navigation, dashboard and trajectory comparison](docs/workflow-guide.md)

[Version 0.6 · Model robustness and reproducible sensitivity studies](docs/model-robustness.md)

[Version 0.5 · Evidence review and multilingual benchmarking](docs/empirical-foundations.md)

[Version 0.4 · Research integrity and manifest verification](docs/research-integrity.md)

[Global Signal Intelligence guide](docs/global-intelligence.md)

## Open Artificial Superintelligence Ontologies and Scenarios Observatory

**A modular, experiment-driven framework for exploring possible futures of Artificial Superintelligence (ASI).**
[Research workflow, reporting and collision diagnostics](docs/workflow-guide.md)


---

# 1. Overview

OASIOS is an experimental platform designed to explore, generate, evolve, and analyze alternative future scenarios involving Artificial Superintelligence (ASI).

The project investigates how different approaches to parameter generation and evolutionary computation influence the development of possible ASI futures.

OASIOS uses deterministic scenario templates (`oasios-deterministic-template-v2`) with optional locally hosted Large Language Models (Ollama) to generate structured scenario narratives based on predefined parameter sets. Generated scenarios are validated, enriched with temporal trajectories and uncertainty quantification, persisted in the authoritative local SQLite database (`data/processed/oasios_store.sqlite`, with optional cloud sync and explicit migration from legacy JSON), and made available for subsequent analysis and visualization.

The system implements four complementary scenario-generation approaches:

1. **Speculative Generation**  
   Generates parameter sets through seeded randomized sampling with cross-field coherence invariants to explore a broad space of possible futures.

2. **Evidence-Based Generation**  
   Generates parameter sets conditioned on weak signals using a bounded **heuristic log-odds** pathway (legacy ID `bounded_bayesian_log_odds_v1`) with polarity-aware extraction and a strict 35% per-signal reuse cap.

3. **Genetic Generation**  
   Uses a seeded NSGA-II genetic algorithm with categorical-aware operators to evolve parameter sets through tournament selection, domain crossover, mutation, and repair.

4. **Multi-ASI Interaction Synthesis**  
   Models 2–12 coexisting superintelligences spanning distinct origins, corporate/state/open sponsors, hardware substrates, architectures, capability shares, and autonomy levels, computing pairwise interaction topologies, capability concentration (HHI), and ecosystem stability.

The resulting scenarios can be compared across generation methods, experiments, evolutionary lineages, and counterfactual wildcard branches.

OASIOS is intended as a research and exploration platform rather than a predictive system. Its purpose is to investigate alternative futures, quantify epistemic vs. speculative uncertainty, identify emerging patterns, and explore relationships between technological, economic, political, and societal developments.

---

# 2. Research Objectives

## Primary Objectives

- Explore alternative trajectories of Artificial Superintelligence development.
- Investigate the influence of different initial conditions on possible futures.
- Compare speculative and evidence-informed scenario generation.
- Apply evolutionary computation to the exploration of future scenarios.
- Identify recurring patterns, emerging trends, and critical uncertainties.
- Analyze relationships between weak signals and generated scenarios.
- Investigate diversity, novelty, and convergence within scenario populations.
- Provide a reproducible framework for conducting scenario-generation experiments.

## Core Research Questions

OASIOS aims to support investigations into questions such as:

- How do randomized and evidence-informed parameters influence generated ASI scenarios?
- Do evidence-based scenarios differ systematically from speculative scenarios?
- Can genetic algorithms discover interesting combinations of future-development parameters?
- How does evolutionary selection influence scenario diversity?
- Which technological, economic, and geopolitical factors appear most frequently across generated futures?
- Which combinations of parameters produce substantially different outcomes?
- How do emerging weak signals influence the exploration of possible futures?

---

# 3. Generation Methodology

OASIOS uses a frozen `0.9.0` 10-dimension, 30-parameter core ontology (`config/schemas/parameter_schema.json`) wrapped by the additive **Extended Emergence Ontology 2.0** (`config/schemas/emergence_ontology_v2.schema.json`), which is now the **UI and HTTP API default** (adding timeline stance, visibility, observer beliefs, and stated-assumption evidence labels). Ontology `1.0` remains explicitly selectable and is preserved as the low-level engine default for byte-identical historical replay.

## 3.1 Speculative Generation

Speculative generation explores possible futures through deterministic Mulberry32 PRNG parameter sampling across all 10 dimensions of ASI development:

- AI capability progression
- Technological development
- AI architecture
- Economic transformation
- Governance structures
- Alignment and control
- Geopolitical competition
- Human-AI relationships
- Technological concentration
- ASI emergence

Parameter values are generated using predefined distributions and enforced cross-field invariants (`server/parameterRules.ts`), exploring a broad possibility space without requiring every scenario to be directly supported by current evidence.

## 3.2 Evidence-Based Generation

Evidence-based generation conditions baseline priors using external weak signals processed by Signal Intelligence via the bounded **heuristic log-odds** pathway (legacy ID `bounded_bayesian_log_odds_v1`; see [`docs/EVIDENCE_PATHWAY_DESIGN.md`](docs/EVIDENCE_PATHWAY_DESIGN.md)):

1. Live feed collection (SSRF-safe RSS/Atom) or manual signal ingestion
2. Signal normalization & SHA-256 duplicate detection
3. Cross-feed syndicated event clustering & source-independence grouping
4. Domain classification & bounded relevance/confidence scoring
5. Polarity-aware directional extraction (`direction-rules-v1`)
6. Domain-stratified signal selection with a strict 35% per-signal batch reuse cap
7. Independent per-dimension bounded $\tanh$ log-odds parameter synthesis
8. Provenance attribution (`anchor_signals` with influence weights and directional rationales)

Evidence-based batches are checked against Diagnostic Publication Gates (`n_eff >= 3.0`, top-1 capture `<= 35%`, boilerplate `<= 10%`) with programmatic recovery re-sampling when blocked.

## 3.3 Genetic Generation

Genetic generation applies rank-normalized NSGA-II multi-objective evolutionary computation (`server/evolutionEngine.ts`) in TypeScript directly over structured 30-parameter chromosomes:

1. Parent selection (`k = 3` tournament selection with epsilon clone filtering)
2. Categorical-aware uniform/blend crossover
3. Bounded domain mutation and cross-field repair
4. Multi-objective fitness evaluation (novelty, 30D diversity, internal consistency, strategic significance)
5. Scenario synthesis, validation, and parent/offspring lineage persistence

Operating directly on typed parameter configurations preserves categorical semantics and enables reproducible evolutionary experiments via deterministic seeds.

## 3.4 Multi-ASI Interaction Synthesis

Multi-ASI synthesis (`server/multiAsiEngine.ts`) models ecosystems of **2–12 coexisting ASI actors**, either from curated roster archetypes, custom/randomized actor rosters, or by promoting existing scenarios into distinct ASI agents:

- Individual actor attributes: origin type, sponsor type, hardware substrate, cognitive architecture, lineage, alignment posture, strategic objective, emergence year, `capability_share` (2-decimal normalized to sum to 1.00), and `autonomy_level`.
- Ecosystem synthesis: computes pairwise interaction graphs (cooperative, deterrent, competitive, asymmetric, conflictual), Herfindahl-Hirschman Index (HHI), regime classification (`cooperative_federation`, `competitive_deterrence`, `asymmetric_hegemony`, `cognitive_ecology`, `recursive_conflict`), and continuous ecosystem parameter mapping.

---

# 4. Scenario Generation Pipeline

All four generation approaches share a unified downstream validation, temporal modeling, and persistence pipeline:

```text
EXPERIMENT CONFIGURATION
          |
   PARAMETER GENERATION (Speculative | Evidence | Genetic | Multi-ASI)
          |
   PARAMETER VALIDATION & REPAIR
          |
     PARAMETER MAPPING + UNCERTAINTY QUANTIFICATION + TEMPORAL TRAJECTORY
          |
   NARRATIVE GENERATION (Deterministic Template v2 or Optional Ollama LLM)
          |
    SCENARIO ASSEMBLY + STRUCTURED WILDCARDS
          |
   3-STAGE VALIDATION & TARGETED REPAIR (Structural -> Semantic -> Consistency)
          |
   CROSS-SCENARIO BATCH & DIAGNOSTIC GATE CHECKS
          |
      DATA STORAGE & PROVENANCE
          |
    EXPERIMENT ANALYSIS & COUNTERFACTUAL WILDCARD BRANCHING
```

## Pipeline Components

| Component | Responsibility |
|------------|---------------|
| Parameter Generation | Creates typed 30-parameter configurations across 4 methodologies |
| Parameter Validation | Enforces Draft-07 schema bounds and cross-field invariants |
| Parameter Mapping | Derives `target_horizon_years`, `emergence_profile`, and `regime_tags` |
| Uncertainty & Trajectory | Quantifies epistemic vs. speculative bounds (`uncertainty_quantification`) and time-stepped causal dynamics (`trajectory`) |
| Narrative Generation | Produces scenario narratives deterministically or via local Ollama |
| Structured Wildcards | Attaches reusable shock definitions enabling one-click counterfactual branching |
| 3-Stage Validation | Checks Draft-07 schema, semantic minimums (`>=40`w summary, `>=25`w sections), and parameter/text consistency |
| Targeted Repair | Repairs parameter-derived fields and conflicting prose segments (`max_correction_attempts: 2`) |
| Diagnostic Gates | Evaluates evidence `n_eff`, provenance concentration, and batch boilerplate before publication |
| Data Storage | Persists scenarios, trajectories, provenance, and validation histories |
| Experiment Analysis | Computes comparative metrics, 30D phase space, and foresight calibration |

Scenarios that fail terminal validation checks are flagged as `rejected`; full validation histories and repair attempts are recorded for auditability.

---

# 5. Signal Intelligence

Signal Intelligence operates as an independent subsystem (`server/signalEngine.ts`, `server/feedConnectors.ts`) that collects, clusters, and analyzes external weak signals for evidence-based parameter synthesis.

## Signal Processing Pipeline

```text
SSRF-SAFE LIVE FEEDS (arXiv, HN, RSS/Atom) / MANUAL INGEST
       |
 SIGNAL NORMALIZATION & SHA-256 DEDUPLICATION
       |
 CROSS-FEED SYNDICATED EVENT CLUSTERING
       |
 DOMAIN CLASSIFICATION & DIRECTIONAL POLARITY EXTRACTION
       |
 RELEVANCE & CREDIBILITY SCORING
       |
 THEMATIC TREND DETECTION & BENCHMARK EVALUATION
       |
 HEURISTIC LOG-ODDS PARAMETER MAPPING (bounded_bayesian_log_odds_v1)
```

## Analytical Concepts

OASIOS distinguishes between four analytical concepts:

- **Signal**: An individual observation or development with per-dimension directional polarity (`direction_profile`).
- **Event Cluster**: Related or syndicated items grouped across feeds so duplicate news coverage does not inflate trends or parameter shifts.
- **Trend**: A recurring multi-label theme identified across distinct signal clusters.
- **Uncertainty**: Parameter-level separation between empirical signal evidence, structural assumptions, and speculative priors.

Collected signals are stored independently of generated scenarios, allowing them to be reused across experiments and transferred across machines.

---

# 6. Analysis and Visualization

The Analysis Engine (`server/analysisEngine.ts`) and frontend analytics workspace (`Overview`, `Calibration & Analysis`, `Scenarios & Validation`, `PDF Reports`) provide tools for investigating generated scenarios, temporal trajectories, and experimental results.

## Analytical Components

- **Comparative Analysis**: Compares horizons, productivity multipliers, strategic decisiveness, and alignment maturity across `speculative`, `evidence_based`, `genetic`, and `multi_asi` methodologies, while keeping researcher-defined `controlled` runs (manual probes, 6 extreme presets, and A → B linear interpolation sweeps) statistically isolated at **0% empirical coverage** (`researcher-controlled / non-empirical`).
- **30D Phase Space & Diversity**: Computes interactive custom axes (`continuous_2d`, `mixed`, `categorical_grid`), 30-dimension Gower effective sample size (`n_eff`), bootstrap percentile confidence intervals, and toggleable teal diamond landmarks (plus dashed A → B interpolation sweep polylines) for `controlled` scenarios.
- **Simulation Lab (`server/simulationSweepEngine.ts`)**: Runs multi-seed replication envelopes (mean, median, IQR, 95% bootstrap CIs), reproducible `SweepManifest` hashing, Morris elementary-effect sensitivity, 2D parameter interaction tipping-point slices, method-normalized deterministic comparisons, and size-bounded saved sweep summaries (max 20) with JSON/CSV export.
- **Time-Series Research (`server/timeSeriesEngine.ts`)**: Event-cluster deduplicated daily/weekly/monthly aggregation, rolling windows (7d/14d/30d), linear velocity, independence-group diversity adjustment, z-score/CUSUM changepoint detection, feed-coverage bias flags, and lagged Spearman/Pearson cross-correlation strictly separating `verified_external` from `illustrative_seed` observations.
- **Signal Phase Space & Diagnostics (`src/utils/signalPhaseSpaceCatalog.ts`)**: Interactive 8-dimension Signal Phase Space with domain/tier/group coloring, filters, inline detail cards, SVG/PNG export, Source-Independence vs. Volume matrix, Directional Polarity diverging bars, Event Cluster syndication viewer, and Residual (`general_weak_signal`) triage near the AI-context gate.
- **Temporal Trajectory & Causal Graphs**: Visualizes time-stepped regime progression, alignment lag, capability/governance curves, and inflection events per scenario (`ScenarioTrajectoryPanel`).
- **Multi-ASI Interaction Topology**: Renders circular SVG actor-interaction networks for 2–12 interacting ASIs (`MultiAsiTopology`).
- **Evolutionary Lineage & Selection**: Tracks parent/offspring phylogenies, fitness distributions, and NSGA-II trade-offs.
- **Empirical Baselines & Foresight Scorecards**: Records quantitative real-world indicator time series (`data_origin`: `verified_external` requires `http://`/`https://` `source_url`; `illustrative_seed` isolated from verified adequacy metrics) and Brier-scored foresight calibration questions.
- **PDF & Report Exports**: Generates downloadable scientific PDF dossiers (`jsPDF`) including **Table 1S** (3-tier cohorts with controlled reference), **Table 2A** (`controlled*` at 0% empirical coverage), **Figure 1D** (Signal Phase Space), **Figures 3A/3D** (controlled landmarks & sweep polylines), **Section 09** (controlled guardrails), **Section 11** (Simulation Lab Findings or `no_sweep_saved`), **Section 12** (Time-Series & Signal Dynamics), and provenance manifest hashes, plus HTML/JSON calibration summaries.

## Adding Quantitative Observations (Empirical Layer)

Empirical adequacy is evaluated per indicator using **verified external observations only** (`illustrative_seed` entries are excluded):

- **`partial`**: `>= 3` verified external observations.
- **`adequate`**: `>= 6` verified external observations spanning `>= 2` distinct dates.

Import dated observations in bulk via `POST /api/empirical/observations/import` with either a JSON `{ observations: [...] }` array or a `{ csv: "..." }` string:

- **Required columns**: `indicator_id`, `observed_date` (`YYYY-MM-DD`), `value` (finite number), `source_name`, and `source_url` (`http://` or `https://`, required whenever `data_origin` is `verified_external`).
- **Optional columns**: `unit`, `note`, `data_origin` (`verified_external` default, or `illustrative_seed`).
- **Valid `indicator_id` values**:
  - `ind_compute_elasticity`
  - `ind_alignment_eval_pass`
  - `ind_cognitive_labor_displacement`
  - `ind_compute_metering_verification`

Example CSV import:

```bash
curl -X POST http://127.0.0.1:3000/api/empirical/observations/import \
  -H "Content-Type: application/json" \
  -d '{
    "csv": "indicator_id,observed_date,value,unit,source_name,source_url,note\nind_alignment_eval_pass,2026-01-15,12.4,%,METR Eval Ledger,https://example.org/evals/2026-01,Q1 snapshot"
  }'
```

---

# 7. Technical Stack

OASIOS runs as a full-stack TypeScript web platform optimized for deterministic local/offline execution with optional local LLM inference and optional cloud sync.

| Component | Technology |
|---|---|
| Language & Runtime | TypeScript, Node.js >= 22.18.0 (`24.12.0+` LTS recommended & pinned in `.nvmrc` to match `@firebase/*` peer declarations; `npm start` uses native TS stripping), `tsx` |
| Backend HTTP Server | Express 5 (`server.ts`, `server/routes.ts`) |
| Frontend & Bundler | React 19, Vite 8, Tailwind CSS v4, Lucide icons |
| PDF & Visual Analytics | jsPDF (`src/utils/generateOasiosPdf.ts`), SVG phase-space & chart components |
| Local LLM Runtime (Optional) | Ollama (`config/ollama.json`, `/api/generate`) with deterministic template fallback |
| Primary Persistence | **Local-First** browser IndexedDB (`src/services/localWorkspaceStore.ts`, `localStorage` fallback) when signed in; SQLite store (`data/processed/oasios_store.sqlite`) for signed-out / local server mode |
| Cloud Sync (Optional) | Opt-in Firebase Auth + Cloud Firestore (`src/services/firestoreOasios.ts`, `firestore.rules`) with manual idempotent Push/Pull and automatic Local-First quota fallback |
| Schema & Rule Validation | Ajv Draft-07 (`config/schemas/*.json`) + cross-field & semantic validators |
| Evolution & Simulation | Custom seeded NSGA-II genetic engine (`server/evolutionEngine.ts`) & Multi-ASI topology engine (`server/multiAsiEngine.ts`) |
| Live Feed Connectors | Built-in SSRF-safe RSS/Atom/arXiv/HN/API connectors (`server/feedConnectors.ts`) |
| Testing | Node built-in test runner via `npm test` (`tsx --test server/__tests__/*.test.ts src/__tests__/*.test.ts`) and Firestore emulator rules via `npm run test:rules` (`firestore.rules.test.ts`) |

## Hardware Requirements

- **Deterministic / Offline Mode**: Any modern Linux, macOS, or Windows machine with Node.js >= 22.18.0 (`24.12.0+` LTS recommended) and ~512 MB RAM.
- **With Local Ollama LLM (`Gemma3:4b` default)**: 8–16 GB RAM recommended (GPU optional).

## Performance Considerations

- Core scenario synthesis, evolution, signal classification, cross-feed event clustering, and statistical reporting run deterministically in Node.js with Mulberry32 PRNG (`server/prng.ts`).
- When Ollama inference is enabled per run, requests execute sequentially with configurable timeout, digest tracking, temperature control, and automatic fallback to `oasios-deterministic-template-v2`.
- Diagnostic publication gates enforce evidence effective sample size (`n_eff`), source-concentration ceilings, and boilerplate/semantic validation thresholds before clearing batches.

---

# 8. Project Architecture

```text
oasios-observatory/
│
├── server.ts                        # Express 5 + Vite dev / static prod entrypoint
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── eslint.config.mjs
├── .env.example
├── README.md
│
├── config/
│   ├── experiments.json             # Canonical evolution/generation defaults
│   ├── ollama.json                  # Local Ollama host, model, temperature & timeout
│   ├── settings.json                # Validation thresholds & diagnostic gates
│   ├── benchmarks/                  # External signal classifier evaluation fixtures
│   ├── schemas/                     # Draft-07 JSON Schemas (parameter_schema.json, scenario_schema.json, emergence_ontology_v2.schema.json, DVL v1/v2 schemas)
│   └── dvl/                         # DVL source panel, connector pins, and trend mapping rules
│
├── docs/
│   ├── EVIDENCE_PATHWAY_DESIGN.md   # Heuristic log-odds evidence pathway spec (legacy ID bounded_bayesian_log_odds_v1)
│   ├── oasios-2-roadmap.md          # Phase 0–7 roadmap
│   ├── dvl-d0-rules.md              # D0–D5 DVL specs (dvl-d0-rules through dvl-d5-trend-scenarios)
│   ├── p0-07.md … p0-10.md          # Phase 0 verification, eligibility, backup/recovery & execution metrics
│   └── storage-authority.md         # SQLite authority & sqlite-migration-recovery.md
│
├── prompts/
│   └── speculative_narrative.txt    # Prompt template used when Ollama inference is enabled
│
├── server/
│   ├── analysisEngine.ts            # Statistical analysis, 30D Gower n_eff, bootstrap CIs, provenance manifest
│   ├── backupRecovery.ts            # Fail-closed end-to-end SQLite + DVL backup, verify & isolated restore (P0-09)
│   ├── diagnosticGate.ts            # Publication gate rules & remediation checks
│   ├── directionBenchmarkArtifact.ts # Server-side frozen dual-annotated benchmark artifact verifier (P0-07)
│   ├── dvlEvidenceEligibility.ts    # Shared cross-path evidence eligibility filter (P0-08)
│   ├── emergenceOntologyV2Engine.ts # Ontology 2.0 generation, validation & stated-assumption wrapper
│   ├── evolutionEngine.ts           # Rank-normalized NSGA-II evolution & lineage tracking
│   ├── executionMetrics.ts          # Append-only hash-chained execution & intervention ledger (P0-10)
│   ├── feedConnectors.ts            # SSRF-guarded live feed ingestion (arXiv, HN, RSS/Atom)
│   ├── multiAsiEngine.ts            # Multi-ASI ecosystem synthesis (2–12 actors, HHI, interaction graph)
│   ├── ollamaClient.ts              # Ollama model discovery, config, digest lookup & temperature clamping
│   ├── ontologySwitchover.ts        # Paired multi-seed v1-vs-v2 switchover comparison
│   ├── parameterEngine.ts           # Speculative & heuristic log-odds evidence parameter synthesis
│   ├── parameterRules.ts            # Cross-field structural/domain invariants
│   ├── pipelineShared.ts            # Shared validation & provenance record builder
│   ├── pipelineStateless.ts         # Stateless execution & report payload assembly (for Firestore mode)
│   ├── prng.ts                      # Seeded Mulberry32 PRNG
│   ├── routes.ts                    # Top-level Express /api router registrar
│   ├── routes/                      # Modular API route handlers (experiments, signals/analysis, pipeline/transfer, researchTools, dvl)
│   ├── scenarioEngine.ts            # Narrative synthesis, Ollama integration & deterministic templates
│   ├── signalEngine.ts              # Signal scoring, directionality, cross-feed event clustering & trends
│   ├── simulationSweepEngine.ts     # Multi-seed Simulation Lab sweeps, Morris sensitivity, 2D heatmaps & manifests
│   ├── store.ts                     # Stateful store & SQLite persistence (oasios_store.sqlite)
│   ├── timeSeriesEngine.ts          # Deduplicated time-series, diversity volume, CUSUM bursts & lag correlation
│   ├── trajectoryEngine.ts          # Frozen v1 temporal trajectories, causal links & uncertainty quantification
│   ├── trajectoryEngineV2.ts        # Ontology 2.0 timeline wrapper (past/present/future) around frozen v1 engine
│   ├── transferEngine.ts            # Export/import bundle validation & duplicate-checked merge planner
│   ├── types.ts                     # Canonical backend TypeScript interfaces
│   ├── validationEngine.ts          # 3-stage validation, semantic/conflict repair & batch checks (18/18 neg. controls)
│   ├── wildcardEngine.ts            # Structured wildcard normalization & counterfactual branching
│   ├── wildcardShockBuilder.ts      # Parameter shock synthesis for branched scenarios
│   └── __tests__/                   # Automated backend, modeling, DVL, and security tests (65 files)
│
├── src/
│   ├── App.tsx                      # Six research workspaces with backward-compatible routes
│   ├── firebase.ts                  # Optional Firebase Auth + Firestore initialization
│   ├── types.ts
│   ├── components/                  # Workspace tabs (incl. ControlledScenarioTab), SimulationLabPanel, TimeSeriesResearchPanel, MultiAsiTopology
│   ├── services/localWorkspaceStore.ts # Default Local-First browser storage (IndexedDB + localStorage fallback)
│   ├── services/firestoreOasios.ts  # Local-first workspace facade + opt-in Cloud Sync & idempotent Push/Pull
│   ├── utils/                       # Report analytics, scenario & signal phase-space catalogs, PDF generator & pdfSections/
│   └── __tests__/                   # Client utility & phase-space unit tests (34 files)
│
├── scripts/
│   ├── backup-research.ts           # End-to-end SQLite + DVL backup, verify & restore CLI (P0-09)
│   ├── check-schemas.ts             # Draft-07 schema <-> TypeScript enum parity check
│   ├── compare-ontology-v1-v2.ts    # Paired multi-seed Ontology 1.0 vs 2.0 switchover CLI
│   ├── dvl-execution-metrics.ts     # Research execution & intervention summary/verify CLI (P0-10)
│   ├── install.mjs                  # Cross-platform setup & health check (`npm run setup`)
│   ├── start-local.mjs              # Local runner (`npm run start:local`)
│   ├── install-linux.sh             # Linux installer with optional Ollama & systemd setup
│   └── uninstall-linux.sh
│
├── data/
│   └── processed/                   # Runtime SQLite store (oasios_store.sqlite)
├── reports/                         # Calibration reports & exported artifacts
├── firestore.rules                  # Firestore security rules & schema guards
├── firestore.rules.test.ts          # Adversarial security rule test cases
└── security_spec.md                 # Security design & threat-model specification
```

---

# 9. Data Management, Transfer & Reproducibility

OASIOS uses a **Local-First** storage policy by default: signed-in workspaces persist in browser IndexedDB (`src/services/localWorkspaceStore.ts`, `localStorage` fallback) with zero automatic Firestore calls, while signed-out preview state persists in `data/processed/oasios_store.sqlite`. Users can explicitly opt into write-through **Cloud Sync** or run idempotent manual **Push / Pull** backups to Firebase Firestore (`src/services/firestoreOasios.ts`) with automatic Local-First fallback if daily quota limits are reached.

The store records:

- Experiment configurations, diagnostic gates, and execution history
- Generated parameter sets with anchor-signal evidence attribution
- Scenario narratives, structured payloads, uncertainty profiles, trajectories, and structured wildcards
- Collected weak signals, directional polarity annotations, & cross-feed event clusters
- Evolutionary populations, lineage graphs, and NSGA-II / cohort metrics
- Quantitative baseline observations and foresight scorecards (Brier calibration)
- Validation results, targeted repair histories, and analytical summaries

## Cross-Machine Export / Import & Duplicate-Checked Merge

Using `DatabaseTransferPanel` (accessible in **Scenarios & Validation** and **Signal Intelligence**) or the REST API (`GET /api/database/export`, `POST /api/database/import`, `POST /api/pipeline/prepare-database-merge`), researchers can transfer scenarios and signals between machines:

- Scopes: `all`, `scenarios`, or `signals`.
- Automatic duplicate & conflict checks: validates IDs, SHA-256 signal content hashes, and scenario provenance signatures, previewing a dry-run merge summary before writing.
- Referential integrity: automatically carries required parent experiments, parameter sets, and validation records alongside imported scenarios.

## Scenario Provenance

Each generated scenario retains references to:

- Experiment ID and Corpus SHA-256 Snapshot
- Parameter Set ID & Originating Parameter Configuration
- Generation Method & Random Seed (where applicable)
- Model Name, Prompt Version, & Schema Version
- Parent Scenario IDs & Wildcard Branch Lineage (where applicable)
- Uncertainty Quantification Profile & Validation/Repair History

This enables full traceability, reproducibility, and cross-experiment comparison.

---

# 10. Running Locally & Cross-Platform Installer

OASIOS runs as a full-stack **Node.js + Express 5 + React/Vite** application (`http://localhost:3000`). It works immediately offline/locally using deterministic scenario templates and local SQLite persistence (`data/processed/oasios_store.sqlite`), with optional **Ollama** local LLM synthesis and optional Firebase cloud persistence.

## Option A: Cross-Platform Interactive Setup (Linux, macOS, Windows)

Requires **Node.js >= 22.18.0** (`24.12.0+` LTS recommended & pinned in `.nvmrc` to match `@firebase/*` peer declarations; **npm** with `package-lock.json` is the authoritative package manager). From the downloaded or cloned workspace directory:

```bash
npm run setup
```

What `npm run setup` does automatically:
1. Verifies Node.js version and checks if port `3000` is available (prompts/suggests an alternate port if busy).
2. Creates `.env` from `.env.example` and initializes `data/processed/` (seeded from `data/seed/oasios_store.json` on first run) and `reports/`.
3. Installs dependencies (`npm ci` with automatic fallback to `npm install`).
4. Validates JSON schemas and builds the production Vite bundle (`dist/`).
5. **Smoke-tests** the Express 5 production server on an ephemeral port (`/api/health` + SPA route) and prints OS-specific launch commands.

Useful flags:
```bash
npm run doctor                  # Run environment diagnostics & live startup smoke test
npm run setup -- --with-ollama  # Also verify/pull Ollama model (default: Gemma3:4b)
npm run setup -- --port 3001 -y # Non-interactive install configured for port 3001
```

Then start the application locally (`HOST` defaults to `127.0.0.1`; external binds such as `HOST=0.0.0.0` or `--host 0.0.0.0` require `OASIOS_API_TOKEN` for `/api/*`):
```bash
npm run start:local             # Cross-platform production server (http://localhost:3000)
npm run dev                     # Development server (Vite middleware + Express API)
npm test                        # Run backend and frontend unit/integration tests
npm run test:rules              # Run Firestore security rules tests against the local emulator (CI uses Java 21 and firebase-tools@15.40.0)
```

## Option B: Linux One-Command Installer (with CLI & systemd support)

```bash
bash scripts/install-linux.sh
```

Common installer options:

```bash
# Install in-place inside the cloned/downloaded repository:
bash scripts/install-linux.sh --in-place

# Install Node.js 24 LTS automatically (via nvm) + Ollama + Gemma3:4b + systemd user service:
bash scripts/install-linux.sh --install-node --with-ollama --model Gemma3:4b --systemd
```

After installation, manage the local server with the `oasios` CLI (installed to `~/.local/bin/oasios`):

```bash
oasios start      # Start server in background on http://localhost:3000 & verify /api/health
oasios open       # Open dashboard in your default browser
oasios status     # Check PID and /api/health
oasios doctor     # Inspect Node, dist/, ports, and Express startup
oasios logs       # Tail server logs
oasios stop       # Stop server
oasios uninstall  # Remove launcher & services (add --purge to remove data)
```

## Option C: Manual Step-by-Step Setup

1. **Install Node.js >= 22.18.0** (`24.12.0+` LTS recommended & pinned in `.nvmrc`) from https://nodejs.org/
2. **Install & configure** (`npm` with `package-lock.json` is authoritative):
   ```bash
   npm ci
   cp .env.example .env    # Windows PowerShell: Copy-Item .env.example .env
   npm run build
   ```
3. **Run**:
   ```bash
   npm run start:local     # Production mode (automatically uses local tsx across all Node versions)
   # or
   npm run dev             # Development mode (Vite middleware + Express API on port 3000)
   ```
4. Open **http://localhost:3000**.

## Troubleshooting Local Startup

- **Server fails on `node server.ts` (older Node versions)**: Use `npm run start:local` or `npm run dev` (they invoke `tsx server.ts` directly without requiring Node's native TypeScript type-stripping flag).
- **`EADDRINUSE` / Port 3000 already in use**: Start on another port with `npm run start:local -- --port 3001` or set `PORT=3001` in `.env`.
- **Blank page or `Frontend Build Missing` in production mode**: Run `npm run build` (or let `npm run start:local` build `dist/` automatically).
- **Run full health audit anytime**: Execute `npm run doctor`.

## Optional Local LLM Setup (Ollama)

To use a real local LLM instead of offline deterministic templates (`oasios-deterministic-template-v2`), install Ollama and pull the configured pipeline model (`Gemma3:4b` in `config/ollama.json`):

```bash
curl -fsSL https://ollama.com/install.sh | sh   # Linux (see https://ollama.com for macOS/Windows)
ollama serve
ollama pull Gemma3:4b
ollama list
```

Then check **"Use local Ollama LLM..."** (or **"Attempt local Ollama inference"**) and pick your model in the **Experiments**, **Evolution**, or **Multi-ASI** tab.

---

# 11. Development Roadmap & Implemented Milestones

| Phase | Milestone | Status |
|---------|---------------------|--------|
| 1 | Project infrastructure, configuration, atomic JSON store, and Ollama integration | Implemented |
| 2 | 10-dimension / 30-parameter Draft-07 schemas and speculative generation | Implemented |
| 3 | Scenario generation, narrative synthesis, and deterministic template v2 | Implemented |
| 4 | Structured scenario assembly and cross-field parameter invariant checks | Implemented |
| 5 | 3-stage structural, semantic, and consistency validation with targeted repair | Implemented |
| 6 | Experiment management, diagnostic publication gates, and provenance snapshots | Implemented |
| 7 | Signal Intelligence, live SSRF-safe feeds, clustering, and heuristic log-odds priors (`bounded_bayesian_log_odds_v1`) | Implemented |
| 8 | NSGA-II genetic evolution with categorical-aware operators and lineage tracking | Implemented |
| 9 | Multi-ASI interaction synthesis (2–12 actors) and topology visualization | Implemented |
| 10 | Temporal trajectory modeling, uncertainty quantification, and wildcard branching | Implemented |
| 11 | Comparative analytics, custom 30D phase space, PDF reports, and DB transfer/merge | Implemented |

Ongoing work focuses on historical benchmark expansion, deeper external validity backtesting across Brier foresight scorecards, and optional multi-model LLM narrative benchmarking.

---

# 12. Design Principles

## Modularity

Each subsystem has a clearly defined responsibility and communicates through standardized interfaces.

## Reproducibility

Experiments, parameter sets, prompts, models, and generated scenarios retain sufficient metadata to support repeatable investigations.

## Traceability

Generated scenarios can be traced to their originating parameters, evidence, experiments, and evolutionary history.

## Resource Efficiency

The system prioritizes local execution, lightweight models, deterministic computation, and controlled LLM usage.

## Extensibility

New generation methods, analytical techniques, models, and data sources can be incorporated without redesigning the entire system.

## Separation of Generation and Analysis

Scenario generation and scenario evaluation are treated as distinct processes, allowing generated outputs to be investigated independently.

---

# 13. Project Status

**Development Stage:** Active full-stack TypeScript implementation — revision **v1.0.0-rc.1** (frozen engine/schema **`0.9.0`**), **Phase 0 (`P0-01`–`P0-10`) complete** and ready for Phase 0 exit review before Phase 1.

All five pipelines (`speculative`, `evidence_based` via heuristic log-odds / legacy ID `bounded_bayesian_log_odds_v1`, NSGA-II `genetic` evolution, 2–12 actor `multi_asi` synthesis, and statistically isolated `controlled` exploration with locked parameters, 11 versioned canonical presets, One-Factor Ladder, Paired A/B Diff, and A → B linear interpolation) run with **Extended Emergence Ontology 2.0 as the UI and HTTP API default** (wrapping the frozen `0.9.0` core with `1.0` explicitly selectable and low-level engine replay preserved). The DVL pipeline (**D0–D5**: weekly snapshots with committed `source_attempts`, numerical forecasts, weak-signal topic pool, pre-window hypotheses, constrained trends, and gated `trend_based` scenarios), **P0-07** server-side direction benchmark artifact verification, **P0-08** shared cross-path evidence eligibility, **P0-09** end-to-end SQLite + DVL backup/verify/restore drills, and **P0-10** hash-chained execution & human-intervention metrics (with the read-only **Open Gates** card in **DVL Workbench**) are implemented and verified alongside Draft-07 schema parity checks, 3-stage semantic/consistency validation with targeted repair, diagnostic publication gates, temporal trajectories, uncertainty quantification, structured wildcard branching, cross-feed event clustering, interactive 30D scenario & 8D signal phase-space visualizations, Simulation Lab & Time-Series Research panels, lazy-loaded tab bundles, PDF/HTML reporting (including Daily Signal Brief PDF export), duplicate-checked database export/import merge, versioned Discovery JSON backup/import, **Local-First** IndexedDB v2 per-record & Discovery persistence (with automatic legacy migration), optional Ollama LLM synthesis, opt-in Firestore Cloud Sync, socket-verified loopback/Host checks with external-bind bearer auth (`OASIOS_API_TOKEN`), `TRUST_PROXY`-gated forwarded-host origin checks, GitHub Actions CI workflow, scheduled collection digest runner, review queue triage, evidence snapshot diffs, robust-findings survival checks, a streamlined Signals → Scenarios → Report guided path, and epistemic claim ledgers. Verified by **521/521 automated tests** (24 suites, 0 failed, 0 skipped, 0 `todo`) via `npm test` across **65 backend test files** (`server/__tests__/`) and **34 frontend test files** (`src/__tests__/`), plus Firestore emulator security-rule tests (`npm run test:rules`).

---

# 14. License & Attribution

**Author:** OASIOS team  
**License:** MIT (`Copyright (c) 2026 Mikhail Bukhtoyarov`, see [LICENSE](LICENSE))

---

**OASIOS — Exploring the possibility space of Artificial Superintelligence.**
## Storage recovery

The server defaults to SQLite. Stop all writers before recovery and keep the original database, sidecars and any legacy JSON together. First startup can initialize from seed. Existing legacy JSON requires explicit migration. See [research data authority](docs/storage-authority.md) for read-only access and scheduler constraints. See [offline migration and recovery](docs/sqlite-migration-recovery.md) for preview, verified import, replacement and rollback. The commands below apply to JSON snapshots only.

### Inspect or copy a server snapshot

Run the first command for a read-only inventory and relationship check. The second creates a new private copy and verifies its bytes. Supply a fresh filename each time.

```bash
npm run snapshot -- data/processed/oasios_store.json
npm run snapshot -- data/processed/oasios_store.json data/backups/before-upgrade.json
```

Stop writers first for a consistent recovery point. The copy requires hard-link support in the destination directory. Keep independent off-machine backups. See the [0.9.2 technical audit](docs/technical-0.9.2.md) for scope and limitations.

### End-to-end SQLite & DVL backup, verification, and restore (P0-09)

For the authoritative SQLite store (preserving `source_attempts` history) and `data/dvl/` artifacts, stop all writers and confirm no `.writer.lock`, `.migration.lock`, `-wal`, `-shm`, or `-journal` files exist, then run:

```bash
node --import tsx scripts/backup-research.ts backup --store data/processed/oasios_store.sqlite --dvl data/dvl --out /path/to/backup-YYYYMMDD
node --import tsx scripts/backup-research.ts verify --backup /path/to/backup-YYYYMMDD
node --import tsx scripts/backup-research.ts restore --backup /path/to/backup-YYYYMMDD --store /path/to/rehearsal/oasios_store.sqlite --dvl /path/to/rehearsal/dvl
```

See [docs/p0-09.md](docs/p0-09.md) for the full fail-closed recovery runbook and [docs/p0-10.md](docs/p0-10.md) for execution and human-intervention ledger checks.
