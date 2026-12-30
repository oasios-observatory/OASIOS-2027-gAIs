# DVL Milestone D5 — Gated `trend_based` Scenario Engine

Mapping rules schema: `dvl-trend-mapping-rules-v1`
Mapping rules version: `dvl-trend-map-v1`

Sprint 7 implemented the gated D5 engine that translates a verified D4 trend report (`dvl-trend-report-v1`) into deterministic scenario-family parameter variants while keeping live empirical runs strictly blocked until human direction-benchmark validation passes.

## Files Added
- `config/dvl/trend_mapping_rules_v1.json` — versioned mapping rules, variant multipliers, and protected capability parameter list.
- `server/dvlD5Gate.ts` — pre-flight gate validating direction benchmark metrics, split leakage, D4 trend status, and `trend_sha256` integrity.
- `server/trendScenarioRules.ts` — rule loader, bounded delta application, and protected-parameter enforcement.
- `server/trendScenarioEngine.ts` — deterministic scenario-family generator emitting `continuation`, `acceleration`, `saturation`, and `reversal` variants.
- `scripts/dvl-trend-scenarios.ts` — CLI entry point for gated D5 runs and explicit unvalidated what-if runs.
- `server/__tests__/dvlD5TrendScenarios.test.ts` — TDD suite (5 test cases) covering gating, hash verification, bounded deltas, protected capability overrides, and deterministic seeding.

## Mapping Rules (`dvl-trend-map-v1`)
Default horizon: `default_horizon_steps: 1`

### Variant Multipliers
- `continuation`: `1.0`
- `acceleration`: `1.5`
- `saturation`: `0.5`
- `reversal`: `-0.75`

### Active Signal-to-Parameter Rules
| Rule ID | D4 Metric | Target Parameter | `slope_scale` | `max_abs_delta` |
|---|---|---|---|---|
| `map-activity-race-intensity` | `eligible_event_count` | `geopolitical_competition.race_intensity` | `0.04` | `0.2` |
| `map-safety-enforcement-attention` | `category:safety` | `governance_regime.enforcement_capacity` | `0.03` | `0.15` |

## Protected Capability Parameters
Signal frequency alone cannot modify these 6 capability fields:
1. `ai_capability_progression.recursive_self_improvement_rate`
2. `ai_capability_progression.horizon_years`
3. `technological_development.algorithmic_efficiency_gain`
4. `ai_architecture.agentic_autonomy`
5. `ai_architecture.interpretability_level`
6. `asi_emergence.strategic_decisiveness`

Any explicit override targeting a protected capability field must be explicitly tagged as:
- `change_kind: "what_if_assumption"`
- `basis: "stated_what_if_assumption"`
- `signal_support: "publication_frequency_cannot_establish_capability"`

## Pre-Flight Gate (`server/dvlD5Gate.ts`)
Live empirical D5 execution requires **all** of the following:
- `D5_REQUIRED_MIN_PAIRED_REVIEWERS = 2`
- `D5_REQUIRED_MIN_KAPPA = 0.7`
- `D5_REQUIRED_MIN_ACCURACY = 0.8`
- Zero train/eval split leakage
- Valid D4 `trend_sha256` match
- D4 report `status === "ok"` (`>= 12` comparable complete weeks)

### Blocker Codes
- `DIRECTION_BENCHMARK_UNVALIDATED`
- `TREND_REPORT_INSUFFICIENT_DATA`
- `TREND_REPORT_HASH_MISMATCH`

Passing `--allow-unvalidated-what-if` bypasses the empirical benchmark block solely for exploratory runs and stamps:
- `validation_gate_status: "unvalidated_what_if"`
- `empirical_coverage_ratio: 0`

## Intentional Deferral
The global `GenerationMethod` union in `server/types.ts` and `src/types.ts` is **not** widened to include `trend_based` yet. Widening it before human direction-benchmark validation passes would touch exhaustive `Record<GenerationMethod, ...>` maps across 24 files prematurely.

## CLI Usage
```bash
npx tsx scripts/dvl-trend-scenarios.ts \
  --trend-report <d4.json> \
  --baseline <params.json> \
  --out <family.json> \
  [--benchmark <summary.json>] \
  [--rules <rules.json>] \
  [--seed 42] \
  [--allow-unvalidated-what-if]
```

## Verification Status
Verified post-sync on Node `v22.24.0`: `config/schemas/dvl_trend_mapping_rules_v1.schema.json` and `config/dvl/trend_mapping_rules_v1.json` are validated in `scripts/check-schemas.ts` (including duplicate `rule_id`, `min <= max`, and protected-parameter checks), `dvlD5TrendScenarios.test.ts` (`5/5`) passes within the full **`435/435`** test suite (`20` suites, `89` test files, `0` fail, `0` skipped), and `npm run lint` + `npm run build` pass. `empirical_coverage_ratio: 0` remains intentionally fixed until human direction-benchmark validation and empirical capability coverage semantics are approved.
