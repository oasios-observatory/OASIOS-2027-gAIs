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

OASIOS is designed to operate locally on consumer-grade hardware.

| Component | Technology |
|------------|------------|
| Programming Language | Python |
| Local LLM Runtime | Ollama |
| Language Models | Lightweight quantized local models |
| Database | SQLite |
| Data Interchange | JSON |
| Data Validation | Pydantic / JSON Schema |
| Genetic Algorithms | DEAP / Custom Python |
| Web Scraping | Requests / BeautifulSoup |
| Data Processing | Pandas / NumPy |
| Visualization | Plotly |
| User Interface | Streamlit |
| Testing | Pytest |

## Hardware Requirements

Target development environment:

- CPU: Intel Core i7 or equivalent
- RAM: 16 GB
- GPU: Not required
- Operating System: Windows or Linux
- Python: 3.10 or newer
- Local LLM Runtime: Ollama

## Performance Considerations

To accommodate CPU-only execution and limited memory:

- Use lightweight quantized language models.
- Execute LLM requests sequentially.
- Avoid loading multiple large models simultaneously.
- Limit unnecessary narrative generation.
- Use deterministic Python operations whenever possible.
- Cache intermediate results.
- Implement experiment resumption.
- Monitor inference latency and memory consumption.

Actual performance depends on CPU generation, model size, quantization, and context length.

---

# 8. Project Architecture

```text
OASIOS/
│
├── main.py
├── requirements.txt
├── pyproject.toml
├── README.md
├── .env
├── .env.example
├── .gitignore
│
├── config/
│   ├── settings.json
│   ├── models.json
│   ├── ollama.json
│   ├── database.json
│   ├── experiments.json
│   ├── logging.json
│   └── schemas/
│
├── core/
│   ├── experiment_manager.py
│   ├── execution_manager.py
│   ├── ollama_client.py
│   ├── logging_manager.py
│   └── resource_manager.py
│
├── parameter_engine/
│   ├── parameter_generator.py
│   ├── speculative_generator.py
│   ├── evidence_generator.py
│   ├── genetic_generator.py
│   ├── parameter_mapper.py
│   └── parameter_validator.py
│
├── genetic_algorithm/
│   ├── population.py
│   ├── selection.py
│   ├── crossover.py
│   ├── mutation.py
│   ├── fitness.py
│   └── evolution_manager.py
│
├── scenario_engine/
│   ├── scenario_generator.py
│   ├── narrative_generator.py
│   ├── information_extractor.py
│   ├── scenario_assembler.py
│   ├── scenario_corrector.py
│   ├── scenario_manager.py
│   └── provenance_manager.py
│
├── validation/
│   ├── structural_validator.py
│   ├── semantic_validator.py
│   ├── consistency_validator.py
│   └── validation_manager.py
│
├── signal_intelligence/
│   ├── scraper.py
│   ├── signal_extractor.py
│   ├── signal_normalizer.py
│   ├── duplicate_detector.py
│   ├── signal_classifier.py
│   ├── relevance_scorer.py
│   ├── signal_analyzer.py
│   ├── trend_detector.py
│   └── signal_manager.py
│
├── analysis/
│   ├── comparative_analysis.py
│   ├── evolutionary_analysis.py
│   ├── evidence_analysis.py
│   ├── diversity_analysis.py
│   ├── novelty_analysis.py
│   ├── parameter_analysis.py
│   └── analysis_manager.py
│
├── database/
│   ├── database.py
│   ├── schema.sql
│   ├── repositories/
│   └── migrations/
│
├── interface/
│   ├── dashboard.py
│   ├── experiment_view.py
│   ├── scenario_view.py
│   ├── signal_view.py
│   ├── evolution_view.py
│   └── analysis_view.py
│
├── prompts/
│   ├── parameter_generation.txt
│   ├── evidence_interpretation.txt
│   ├── scenario_generation.txt
│   ├── narrative_generation.txt
│   ├── information_extraction.txt
│   ├── semantic_validation.txt
│   └── targeted_correction.txt
│
├── data/
│   ├── raw/
│   ├── processed/
│   ├── exports/
│   └── backups/
│
├── logs/
│
├── tests/
│   ├── conftest.py
│   ├── test_parameters.py
│   ├── test_genetic_algorithm.py
│   ├── test_scenarios.py
│   ├── test_validation.py
│   ├── test_signals.py
│   ├── test_database.py
│   └── test_experiments.py
│
└── docs/
    ├── architecture.md
    ├── methodology.md
    ├── data_model.md
    ├── experiments.md
    ├── installation.md
    └── development.md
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

**Development Stage:** Initial architecture and project infrastructure.

OASIOS is currently under development. The project structure, generation methodology, and technical architecture are being established before implementation of the complete experimental pipeline.

Features and capabilities described in this document represent the intended system design and should not be interpreted as already implemented functionality.

---

# 14. License & Attribution

**Author:** Mikhail Bukhtoyarov  
**License:** MIT (`Copyright (c) 2026 Mikhail Bukhtoyarov`, see [LICENSE](LICENSE))

---

**OASIOS — Exploring the possibility space of Artificial Superintelligence.**