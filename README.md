# OASIOS Observatory

## Open Artificial Superintelligence Ontologies and Scenarios Observatory

**A modular, experiment-driven framework for exploring possible futures of Artificial Superintelligence (ASI).**

---

# 1. Overview

OASIOS is an experimental platform designed to explore, generate, evolve, and analyze alternative future scenarios involving Artificial Superintelligence (ASI).

The project investigates how different approaches to parameter generation and evolutionary computation influence the development of possible ASI futures.

OASIOS uses locally hosted Large Language Models (LLMs) to generate structured scenario narratives based on predefined parameter sets. Generated scenarios are validated, stored in a database, and made available for subsequent analysis and visualization.

The system implements three complementary scenario-generation approaches:

1. **Speculative Generation**  
   Generates parameter sets through randomized sampling to explore a broad space of possible futures.

2. **Evidence-Based Generation**  
   Generates parameter sets influenced by weak signals, emerging trends, and relevant information collected from external sources.

3. **Genetic Generation**  
   Uses genetic algorithms to evolve parameter sets through selection, crossover, and mutation.

The resulting scenarios can be compared across generation methods, experiments, and evolutionary generations.

OASIOS is intended as a research and exploration platform rather than a predictive system. Its purpose is to investigate alternative futures, identify emerging patterns, and explore relationships between technological, economic, political, and societal developments.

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

OASIOS uses a common parameter schema and scenario-generation pipeline across its three generation approaches.

## 3.1 Speculative Generation

Speculative generation explores possible futures through randomized parameter sampling.

Parameters describe relevant dimensions of ASI development, including:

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

Parameter values are generated using predefined distributions and constraints.

The objective is to explore a broad possibility space without requiring every scenario to be directly supported by current evidence.

## 3.2 Evidence-Based Generation

Evidence-based generation incorporates information collected from external sources.

The Signal Intelligence module collects and processes weak signals related to technological, economic, political, and societal developments.

The process involves:

1. Web data collection
2. Signal extraction
3. Signal normalization
4. Duplicate detection
5. Signal classification
6. Relevance assessment
7. Trend identification
8. Parameter generation

Evidence-based parameter sets retain references to the signals and interpretations that influenced their generation.

This enables investigation of the relationship between observed developments and generated futures.

## 3.3 Genetic Generation

Genetic generation applies evolutionary computation to structured parameter sets.

The evolutionary process consists of:

1. Initial population generation
2. Fitness evaluation
3. Parent selection
4. Crossover
5. Mutation
6. Parameter validation
7. Formation of the next generation

The genetic algorithm operates primarily on parameter sets rather than narrative text.

This reduces computational overhead and enables evolutionary operations to be implemented using conventional Python code.

### Potential Fitness Dimensions

- Novelty
- Diversity
- Internal consistency
- Plausibility
- Strategic significance
- Exploration of previously underrepresented parameter combinations

The objective is to investigate how evolutionary processes transform populations of possible futures.

---

# 4. Scenario Generation Pipeline

All three generation approaches share a common downstream scenario-generation pipeline.

```text
EXPERIMENT CONFIGURATION
          |
   PARAMETER GENERATION
          |
   PARAMETER VALIDATION
          |
     PARAMETER MAPPING
          |
   SCENARIO GENERATION
          |
   NARRATIVE GENERATION
          |
 INFORMATION EXTRACTION
          |
    SCENARIO ASSEMBLY
          |
   SCENARIO VALIDATION
          |
   TARGETED CORRECTION
          |
    FINAL VALIDATION
          |
      DATA STORAGE
          |
   EXPERIMENT ANALYSIS
```

## Pipeline Components

| Component | Responsibility |
|------------|---------------|
| Parameter Generation | Creates structured parameter sets |
| Parameter Validation | Checks parameter structure and constraints |
| Parameter Mapping | Converts parameters into scenario specifications |
| Scenario Generation | Coordinates the scenario-generation process |
| Narrative Generation | Produces scenario narratives using local LLMs |
| Information Extraction | Extracts structured information from narratives |
| Scenario Assembly | Combines narrative and structured information |
| Scenario Validation | Checks structural, semantic, and logical consistency |
| Targeted Correction | Corrects specific validation failures |
| Final Validation | Performs the final acceptance check |
| Data Storage | Persists validated scenarios and associated metadata |
| Experiment Analysis | Analyzes generated scenario populations |

Invalid scenarios are not accepted into the validated scenario collection.

Validation failures and correction attempts are recorded for subsequent analysis.

---

# 5. Signal Intelligence

Signal Intelligence operates as an independent subsystem.

Its purpose is to collect, process, and analyze external information that may influence evidence-based parameter generation.

## Signal Processing Pipeline

```text
EXTERNAL SOURCES
       |
  WEB SCRAPING
       |
 SIGNAL EXTRACTION
       |
 SIGNAL NORMALIZATION
       |
 DUPLICATE DETECTION
       |
 SIGNAL CLASSIFICATION
       |
 RELEVANCE SCORING
       |
 SIGNAL ANALYSIS
       |
 SIGNAL STORAGE
       |
 TREND IDENTIFICATION
       |
 PARAMETER MAPPING
```

## Analytical Concepts

OASIOS distinguishes between four analytical concepts:

- **Signal**: An individual observation or development.
- **Trend**: A recurring pattern identified across multiple signals.
- **Driver**: A broader force influencing future developments.
- **Uncertainty**: An unresolved variable that may significantly influence future outcomes.

Collected signals are stored independently of generated scenarios, allowing them to be reused across experiments.

---

# 6. Analysis and Visualization

The Analysis Engine provides tools for investigating generated scenarios and experimental results.

## Analytical Components

### Comparative Analysis

Compares scenarios generated through different approaches, parameter combinations, and experimental configurations.

### Evolutionary Analysis

Tracks changes in parameter populations across successive genetic generations.

### Evidence Analysis

Investigates relationships between collected signals, identified trends, and generated scenarios.

### Diversity Analysis

Examines population diversity, parameter distributions, and scenario similarity.

### Novelty Analysis

Evaluates how generated scenarios differ from previously stored scenarios.

### Parameter Analysis

Investigates parameter distributions, correlations, and combinations.

## Visualization Goals

The visualization interface is intended to support:

- Scenario exploration
- Parameter distribution charts
- Scenario comparison
- Population diversity visualization
- Evolutionary progress tracking
- Signal and trend exploration
- Experiment performance monitoring

---

# 7. Technical Stack

OASIOS runs as a full-stack TypeScript web platform optimized for deterministic local/offline execution with optional local LLM inference and optional cloud sync.

| Component | Technology |
|---|---|
| Language & Runtime | TypeScript, Node.js >= 20 (`v22 LTS` recommended), `tsx` |
| Backend HTTP Server | Express 5 (`server.ts`, `server/routes.ts`) |
| Frontend & Bundler | React 19, Vite 8, Tailwind CSS v4, Lucide icons |
| PDF & Visual Analytics | jsPDF (`src/utils/generateOasiosPdf.ts`), SVG phase-space & chart components |
| Local LLM Runtime (Optional) | Ollama (`config/ollama.json`, `/api/generate`) with deterministic template fallback |
| Primary Persistence | Atomic JSON store (`data/processed/oasios_store.json`) |
| Cloud Sync (Optional) | Firebase Auth + Cloud Firestore (`src/services/firestoreOasios.ts`, `firestore.rules`) |
| Schema & Rule Validation | Ajv Draft-07 (`config/schemas/*.json`) + cross-field & semantic validators |
| Evolution & Simulation | Custom seeded NSGA-II genetic engine (`server/evolutionEngine.ts`) & Multi-ASI topology engine (`server/multiAsiEngine.ts`) |
| Live Feed Connectors | Built-in SSRF-safe RSS/Atom/arXiv/HN/API connectors (`server/feedConnectors.ts`) |
| Testing | Node built-in test runner via `tsx --test server/__tests__/*.test.ts` |

## Hardware Requirements

- **Deterministic / Offline Mode**: Any modern Linux, macOS, or Windows machine with Node.js >= 20 and ~512 MB RAM.
- **With Local Ollama LLM (`qwen2.5:3b` default)**: 8–16 GB RAM recommended (GPU optional).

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
│   └── schemas/                     # Draft-07 JSON Schemas (parameter_schema.json, scenario_schema.json)
│
├── prompts/
│   └── speculative_narrative.txt    # Prompt template used when Ollama inference is enabled
│
├── server/
│   ├── analysisEngine.ts            # Statistical analysis, 30D Gower n_eff, bootstrap CIs, provenance manifest
│   ├── diagnosticGate.ts            # Publication gate rules & remediation checks
│   ├── evolutionEngine.ts           # Rank-normalized NSGA-II evolution & lineage tracking
│   ├── feedConnectors.ts            # SSRF-guarded live feed ingestion (arXiv, HN, RSS/Atom)
│   ├── multiAsiEngine.ts            # Continuous Multi-ASI ecosystem topology synthesis
│   ├── ollamaClient.ts              # Ollama model discovery, config, digest lookup & temperature clamping
│   ├── parameterEngine.ts           # Speculative & evidence-conditioned 30-parameter synthesis
│   ├── parameterRules.ts            # Cross-field structural/domain invariants
│   ├── pipelineShared.ts            # Shared validation & provenance record builder
│   ├── pipelineStateless.ts         # Stateless execution & report payload assembly (for Firestore mode)
│   ├── prng.ts                      # Seeded Mulberry32 PRNG
│   ├── routes.ts                    # Express API router (/api/*)
│   ├── scenarioEngine.ts            # Narrative synthesis, Ollama integration & deterministic templates
│   ├── signalEngine.ts              # Signal scoring, directionality, cross-feed event clustering & trends
│   ├── store.ts                     # Stateful store & atomic JSON persistence (oasios_store.json)
│   ├── types.ts                     # Canonical backend TypeScript interfaces
│   ├── validationEngine.ts          # Structural, semantic & consistency validation with repair
│   └── __tests__/                   # Automated backend & schema parity tests
│
├── src/
│   ├── App.tsx
│   ├── firebase.ts                  # Optional Firebase Auth + Firestore initialization
│   ├── types.ts
│   ├── components/                  # Tabs (Overview, Experiments, Signals, Evolution, Multi-ASI, Scenarios, Analysis, Reports, Docs)
│   ├── services/firestoreOasios.ts  # Client Firestore read/write layer
│   └── utils/                       # Report analytics, phase-space catalog, PDF generator
│
├── scripts/
│   ├── check-schemas.ts             # Draft-07 schema <-> TypeScript enum parity check
│   ├── install.mjs                  # Cross-platform setup & health check (`npm run setup`)
│   ├── start-local.mjs              # Local runner (`npm run start:local`)
│   ├── install-linux.sh             # Linux installer with optional Ollama & systemd setup
│   └── uninstall-linux.sh
│
├── data/
│   └── processed/                   # Runtime JSON store (oasios_store.json)
├── reports/                         # Calibration reports & exported artifacts
├── firestore.rules                  # Firestore security rules & schema guards
├── firestore.rules.test.ts          # Adversarial security rule test cases
└── security_spec.md                 # Security design & threat-model specification
```

---

# 9. Data Management and Reproducibility

OASIOS persists local state in `data/processed/oasios_store.json` (zero-config file store) and optionally synchronizes authenticated user workspaces to Firebase Firestore (`src/services/firestoreOasios.ts`).

The store records:

- Experiment configurations, diagnostic gates, and execution history
- Generated parameter sets with anchor-signal evidence attribution
- Scenario narratives and structured information
- Collected weak signals & cross-feed event clusters
- Evolutionary populations, lineage graphs, and NSGA-II / cohort metrics
- Quantitative baseline observations and foresight scorecards (Brier calibration)
- Validation results and analytical summaries

## Scenario Provenance

Each generated scenario should retain references to:

- Experiment ID and Corpus SHA-256 Snapshot
- Parameter Set ID
- Generation Method
- Model Name and Version
- Prompt Version
- Schema Version
- Random Seed (where applicable)
- Parent Scenario IDs (where applicable)
- Validation Results
- Correction History

This enables reproducibility and comparison across experiments.

---

# 10. Running Locally & Cross-Platform Installer

OASIOS runs as a full-stack **Node.js + Express 5 + React/Vite** application (`http://localhost:3000`). It works immediately offline/locally using deterministic scenario templates and local JSON persistence (`data/processed/oasios_store.json`), with optional **Ollama** local LLM synthesis and optional Firebase cloud persistence.

## Option A: Cross-Platform Interactive Setup (Linux, macOS, Windows)

Requires **Node.js >= 20** (`v22 LTS` recommended). From the downloaded or cloned workspace directory:

```bash
npm run setup
```

What `npm run setup` does automatically:
1. Verifies Node.js >= 20 and checks if port `3000` is available (prompts/suggests an alternate port if busy).
2. Creates `.env` from `.env.example` and initializes `data/processed/` and `reports/`.
3. Installs dependencies (`npm ci` with automatic fallback to `npm install`).
4. Validates JSON schemas and builds the production Vite bundle (`dist/`).
5. **Smoke-tests** the Express 5 production server on an ephemeral port (`/api/health` + SPA route) and prints OS-specific launch commands.

Useful flags:
```bash
npm run doctor                  # Run environment diagnostics & live startup smoke test
npm run setup -- --with-ollama  # Also verify/pull Ollama model (default: qwen2.5:3b)
npm run setup -- --port 3001 -y # Non-interactive install configured for port 3001
```

Then start the application locally:
```bash
npm run start:local             # Cross-platform production server (http://localhost:3000)
npm run dev                     # Development server (Vite middleware + Express API)
```

## Option B: Linux One-Command Installer (with CLI & systemd support)

```bash
bash scripts/install-linux.sh
```

Common installer options:

```bash
# Install in-place inside the cloned/downloaded repository:
bash scripts/install-linux.sh --in-place

# Install Node.js 22 LTS automatically (via nvm) + Ollama + qwen2.5:3b + systemd user service:
bash scripts/install-linux.sh --install-node --with-ollama --model qwen2.5:3b --systemd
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

1. **Install Node.js 20+** (`v22 LTS` recommended) from https://nodejs.org/
2. **Install & configure**:
   ```bash
   npm install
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

- **Server fails on `node server.ts` (Node 20 / early Node 22)**: Use `npm run start:local` or `npm run dev` (they invoke `tsx server.ts` directly without requiring Node's native TypeScript type-stripping flag).
- **`EADDRINUSE` / Port 3000 already in use**: Start on another port with `npm run start:local -- --port 3001` or set `PORT=3001` in `.env`.
- **Blank page or `Frontend Build Missing` in production mode**: Run `npm run build` (or let `npm run start:local` build `dist/` automatically).
- **Run full health audit anytime**: Execute `npm run doctor`.

## Optional Local LLM Setup (Ollama)

To use a real local LLM instead of offline deterministic templates (`oasios-deterministic-template-v2`), install Ollama and pull the configured pipeline model (`qwen2.5:3b` in `config/ollama.json`):

```bash
curl -fsSL https://ollama.com/install.sh | sh   # Linux (see https://ollama.com for macOS/Windows)
ollama serve
ollama pull qwen2.5:3b
ollama list
```

Then check **"Attempt local Ollama inference"** and pick your model in the **Experiments** or **Evolution** tab.

---

# 11. Development Roadmap

| Phase | Development Objective |
|---------|---------------------|
| 1 | Project infrastructure, configuration, database and Ollama integration |
| 2 | Parameter schemas and speculative generation |
| 3 | Scenario generation and narrative construction |
| 4 | Structured information extraction and scenario assembly |
| 5 | Structural, semantic and consistency validation |
| 6 | Experiment management and reproducibility |
| 7 | Signal Intelligence and evidence-based generation |
| 8 | Genetic algorithm and evolutionary generation |
| 9 | Comparative, evolutionary and diversity analysis |
| 10 | Visualization dashboard and interface |

The initial development priority is to establish a complete speculative scenario-generation pipeline.

Evidence-based and evolutionary generation will subsequently be integrated using the same parameter and scenario interfaces.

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

**Development Stage:** Active full-stack TypeScript implementation.

Core pipelines—speculative, evidence-based, NSGA-II genetic evolution, and Multi-ASI synthesis—along with Draft-07 schema parity checks, semantic/consistency validation, diagnostic publication gates, cross-feed event clustering, interactive phase-space visualization, PDF/HTML scientific reporting, local JSON storage, optional Ollama LLM synthesis, and optional Firestore synchronization are implemented and covered by automated backend tests (`npm test`).

---

# 14. License & Attribution

**Author:** Mikhail Bukhtoyarov  
**License:** MIT (`Copyright (c) 2026 Mikhail Bukhtoyarov`, see [LICENSE](LICENSE))

---

**OASIOS — Exploring the possibility space of Artificial Superintelligence.**