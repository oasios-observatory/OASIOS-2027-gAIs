# OASIOS 0.6 · Model robustness

Open **Explore → Simulation Lab → Model robustness**. Select a seed, base row count, coefficient range and decision threshold. Run the study, choose an equation to see its ranking, then select a canonical preset to inspect the coefficient audit. Download **Study JSON** for replay or **Sensitivity CSV** for the three rankings. The study runs in an isolated worker without using the research store. Export before leaving the page to keep a result.

The existing 30-input Morris screening, independent baselines and saved sweeps remain available. This additional study targets the maximum flashpoint index over the five original phases. Every calculation uses unrounded scores. Interpret the index as a model output with no calibrated event probability.

## Reproduce the reference study

Use the matching Linux x64 runtime and RC.1 reference for exact verification. CI runs the main suite on the pinned Node 24.12.0 and replays the original RC.1 report on Node 22.22.2. The historical v0.9.0 files retain their earlier source fingerprints. The input and design manifests match. Across these runtimes, 118 numerical fields differ by at most 4.45 × 10⁻¹⁶. The report hashes differ. Keep the runtime version with exported studies. The verifier requires an exact match.

```bash
# Node 22.22.2
npm run robustness -- --verify reports/robustness-v1.0.0-rc.1.json
# Node 24.12.0
npm run robustness -- --verify server/__tests__/fixtures/robustness-v1.0.0-rc.1-node24.12.0.json
```

To interrupt a study, select **Cancel study**. The last completed result remains available.

The positional arguments are seed, base rows, coefficient range in percent and threshold. The interactive default is 512 rows. The [current reference study](../reports/robustness-v1.0.0-rc.1.json) uses 2,048.

```bash
npm run --silent robustness -- 606 2048 25 0.65 > study.json
npm run robustness -- --verify study.json
```

The API accepts POST `/api/analysis/robustness` with JSON `{"seed":606,"samples":2048,"spread":25,"threshold":0.65}`. Allowed base sizes are 128, 256, 512, 1024 and 2048. Choose 10%, 25% or 50% variation. Thresholds lie strictly between zero and one.

The [original 0.6 study](../reports/robustness-v0.6.0.json) remains available for comparison with its original release. Replay recomputes the complete report and compares fingerprints. Preserve the original source and runtime for exact replay. Engine upgrades, changed preset hashes, source formatting and floating-point differences can affect verification. A matching report verifies computational reproducibility only.

## Equation and assumption register

For each phase with progress t in {0, 0.25, 0.5, 0.75, 1}, let C, A and G denote capability, alignment and governance at that phase. R and D denote the input race intensity and deception risk. Define

```text
S = 0.55 A + 0.45 G
P = race × R × (0.4 + 0.6 sin(min(1, 1.15 t) × π × 0.85))
Q = deception × D × t^0.8
I = intercept + gap × max(0, C − S) + P + Q + multiBonus − protection × A × t
```

Clamp I to [0.05, 0.97] before selecting the maximum. The study has no multi-ASI overlay. Normal trajectories retain their original ecosystem adjustment. The five nominal coefficients are inherited heuristics. The ranges below describe the ±25% stress test. No empirical confidence is assigned to them.

| Coefficient | Nominal | Range | Mechanism |
|---|---:|---:|---|
| Intercept | 0.16 | 0.12–0.20 | Background pressure |
| Gap | 0.38 | 0.285–0.475 | Capability exceeding combined safeguards |
| Race | 0.22 | 0.165–0.275 | Time-varying competitive pressure |
| Deception | 0.18 | 0.135–0.225 | Growing impact of deception |
| Protection | 0.14 | 0.105–0.175 | Subtracted alignment contribution |

**Weakest safeguard** substitutes min(A, G) for S. **Overlapping pressures** subtracts P × Q from I before clamping. The former can only increase or preserve the index. The latter can only decrease or preserve it. Both are structural stress tests sharing the same trajectory inputs. Their agreement cannot establish external validity. See [the implementation](../server/flashpoint.ts).

## Variance study

The design varies recursive self-improvement, algorithmic efficiency, alignment maturity, enforcement capacity and race intensity uniformly from 0.1 to 0.9. Deception risk varies from 0.1 to 0.6 to avoid a conflict with high alignment maturity. The remaining 24 ontology fields use the recorded base configuration. All five coefficients vary independently over the chosen range. Parameter vectors must validate without repairs. A failure stops the study to preserve the sampling design.

Mulberry32 generates independent uniform draws for paired matrices A and B with N rows. Each hybrid Hᵢ replaces column i of A with its counterpart from B. All equations use the same design. Each equation receives 13N evaluations. The mean, variance, absolute shifts and threshold crossings use the 2N base vectors only.

For pooled sample variance V of the A and B outputs, the Jansen estimates are

```text
First order = 1 − mean((f(B) − f(Hᵢ))²) / (2 V)
Total effect = mean((f(A) − f(Hᵢ))²) / (2 V)
```

Total effects include interactions and need not sum to one. Zero variance produces unavailable estimates. Finite-sample estimates remain unclipped in the report. Approximate 95% percentile intervals use 100 bootstrap draws of complete paired rows. These describe sampling variation under the chosen design. Repeat with additional seeds and larger samples before interpreting small ranking differences.

## Canonical audit and reference findings

The canonical audit is separate from the global draws. Each preset retains its original parameters. Compare three equations at nominal weights and ten baseline runs with one coefficient moved to one bound. A sensitive preset has at least one peak below the threshold and one at or above it. Stable classifications apply only to the 13 tested settings. Joint coefficient extremes and alternative input distributions could change them.

With seed 606, 2,048 base rows, ±25% coefficients and threshold 0.65, alignment maturity ranked first by estimated total effect under all three equations. The weakest-safeguard calculation changed 76 of 4,096 classifications. Overlapping pressures changed four. These counts describe the synthetic design.

| Sensitive preset | Tested peak range | Coefficients whose endpoints cross 0.65 |
|---|---:|---|
| Maximum Acceleration | 0.615–0.766 | Gap |
| Governance Breakdown | 0.611–0.754 | Intercept, gap, race |

The other nine presets retained their threshold classification across this audit. None of these runs enters pooled research statistics.
