# OASIOS methodology reference — version 0.9.3

**Status:** implementation reference, 24 December 2026. This document describes the current exploratory method. It is not a claim of forecast accuracy, causal identification, or external validation. Engine and schema links below are the operational definitions; exported records should retain their engine, seed, ontology, and evidence metadata.

## Research questions and candidate hypotheses

The registered-in-code question set is an organizing ontology, not a preregistration. The following hypotheses are testable comparisons suggested by those questions; the software does not automatically register, test, or confirm them.

| ID | Question | Candidate hypothesis |
| --- | --- | --- |
| RQ1 | How do randomized and evidence-informed parameters influence generated ASI scenarios? | Changing influential parameter values changes one or more modeled trajectory or regime outcomes. |
| RQ2 | Do evidence-based scenarios differ systematically from speculative scenarios? | Under matched seeds and sampling conditions, the two methods produce different parameter and outcome distributions. |
| RQ3 | Can genetic algorithms discover interesting combinations of future-development parameters? | Evolutionary search finds valid, non-dominated combinations absent from a same-budget random sample. |
| RQ4 | How does evolutionary selection influence scenario diversity? | Selection pressure changes measured diversity relative to an unselected or differently selected comparison. |
| RQ5 | Which technological, economic, and geopolitical factors appear most frequently across generated futures? | Factor prevalence varies across generation method and sampling design. |
| RQ6 | Which parameter combinations produce substantially different outcomes? | Some parameter combinations separate outcomes more than matched perturbations of other inputs. |
| RQ7 | How do emerging weak signals influence exploration of possible futures? | Adding eligible weak-signal evidence shifts evidence-conditioned parameters or generated outcomes relative to an otherwise matched run. |

These are exploratory hypotheses. Repeated runs, multiple comparisons, post-hoc parameter selection, and synthetic inputs can inflate apparent support. Freeze cohorts, outcomes, cutoffs, and analysis choices before confirmatory interpretation.

## Ontology and assignment

The parameter ontology is the closed JSON Schema in [`parameter_schema.json`](../config/schemas/parameter_schema.json): 30 inputs in ten sections covering capability progression, technology, architecture, economic transformation, governance, alignment and control, geopolitical competition, human–AI relations, technological concentration, and ASI emergence. Numeric bounds, categorical values, and additional-property restrictions are part of the schema. Shared cross-field checks are implemented in [`parameterRules.ts`](../server/parameterRules.ts); rule severity is `hard`, `soft`, or `hypothesis` and should be retained when interpreting repairs or warnings.

Signals and scenarios map to seven research-question classes: parameter effects (RQ1), evidence-versus-speculative comparison (RQ2), genetic discovery (RQ3), selection and diversity (RQ4), drivers and competition (RQ5), transformation and divergence (RQ6), and weak-signal exploration (RQ7). [`researchQuestionOntology.ts`](../server/researchQuestionOntology.ts) uses explicit valid tags when supplied and otherwise applies domain, text-cue, method, and parameter heuristics. Unmapped items are quarantined from mapped coverage. Heuristic tags are classification aids, not expert adjudications. Coverage is `balanced` only with at least 3 mapped signals, 2 mapped scenarios, and—when there are at least 10 total scenarios—a 15% scenario share; otherwise nonempty coverage is `thin`.

## Priors, generation, and sampling

Speculative runs use seeded Mulberry32 draws with cross-field coherence rules. They are structured design samples, not draws from an empirically estimated population distribution. The generator's conditional ranges and categorical choices are in [`parameterEngine.ts`](../server/parameterEngine.ts); seeds are recorded for reproducibility ([`prng.ts`](../server/prng.ts)). Genetic and multi-ASI generators impose their own search and composition constraints. Controlled scenarios are researcher-defined counterfactuals and are excluded from empirical-coverage claims.

Evidence-conditioned runs start from the documented baseline prior in [`EVIDENCE_PATHWAY_DESIGN.md`](EVIDENCE_PATHWAY_DESIGN.md): RSI 0.45; horizon 12 years; algorithmic efficiency 0.45; autonomy 0.45; interpretability 0.50; automation displacement 0.45; productivity multiplier 3.50; enforcement 0.50; alignment maturity 0.50; deception risk 0.35; race intensity 0.55; human agency 0.55; societal trust 0.50; open-source viability 0.45; strategic decisiveness 0.50. The pathway adds a weak seeded prior tie-breaker; these are design priors, not observed population means.

Evidence candidates are event-clustered, filtered by relevance and source governance, and selected with domain/source-group stratification. Default selection is up to 8 signals, with a hard cap of 20; default signal reuse is limited to 35% of the batch, with a minimum reuse allowance of one. Strict mode does not fall back to saturated signals. Selection behavior and overrides are defined by [`selectEvidenceSignals`](../server/parameterEngine.ts). Source review status, event clustering, and independence groups are documented in [`feedConnectors.ts`](../server/feedConnectors.ts) and [`signalEngine.ts`](../server/signalEngine.ts). These controls reduce obvious duplication; they do not establish statistical independence or representativeness.

## Evidence update

For unit-interval parameter `d`, let prior be `p0,d`, signal direction `s(i,d) ∈ {-1, 0, 1}`, relevance `r(i)`, confidence `c(i)`, source-governance multiplier `g(i)`, annotation strength `a(i,d)`, bootstrap perturbation `b(i) ∈ [0.85, 1.15]`, and evidence weight `we ∈ [0, 1.5]`. The implementation uses

```text
w_i = clamp(r_i × (0.5 + 0.5 × max(0.15, c_i)) × g_i, 0.08, 1)
raw_d = Σ_i s_i,d × w_i × b_i × max(0.1, a_i,d) × w_e × 1.85
Δ_d = 2.6 × tanh(raw_d / 2.6)
p_d = logistic(logit(p0,d) + Δ_d + weak_prior_d + noise_d)
```

The posterior is clamped to [0,1]. Direction annotations are extracted with auditable cues and rationale; neutral directions contribute no signed mass. Arms-control safeguards prevent a positive race-intensity annotation from increasing race intensity. Dimensions accumulate independently, so evidence in one domain does not dilute another through a shared denominator. For horizon and productivity, the same bounded directional idea is applied in their native units (gain/cap 11.5/20 years and 4.4×/11.5× respectively). Content-derived noise, disagreement, and weak prior terms are implemented in [`parameterEngine.ts`](../server/parameterEngine.ts); direction extraction is in [`signalEngine.ts`](../server/signalEngine.ts). This is a bounded heuristic update called `bounded_bayesian_log_odds_v1`; it is not a fitted likelihood model and its outputs are not calibrated posterior probabilities.

## Outcome model, coefficients, and thresholds

The flashpoint index is a scenario stress index, not an event probability. At each of five trajectory phases `t ∈ {0, 0.25, 0.5, 0.75, 1}`, safeguards are `S = 0.55A + 0.45G`, the capability gap is `max(0, C − S)`, competitive pressure is `race_coefficient × race_intensity × [0.4 + 0.6 sin(min(1, 1.15t) × π × 0.85)]`, and deception pressure is `deception_coefficient × deception_risk × t^0.8`. The baseline score is

```text
I = 0.16 + 0.38 × gap + competition + deception_pressure
    + multi_ASI_bonus − 0.14 × alignment × t
```

The output is clamped to [0.05, 0.97]. Nominal coefficients are intercept 0.16, gap 0.38, race 0.22, deception 0.18, and protection 0.14. The model alternatives use the weaker of alignment/governance as safeguards or subtract the product of race and deception pressures. Coefficients are inherited heuristics. The robustness design perturbs them independently by ±10%, ±25%, or ±50%; the reference decision threshold is 0.65. Neither the ranges nor threshold are calibrated probabilities. See [`flashpoint.ts`](../server/flashpoint.ts), [`robustness.ts`](../server/robustness.ts), and [`model-robustness.md`](model-robustness.md).

Validation thresholds measure format, rule, or duplication compliance: JSON Schema and hard-rule failures block; documented semantic checks include 40 words minimum for summary and 25 per narrative section, 0.80 within-scenario section similarity, and 0.60 cross-scenario similarity / wildcard duplication. These thresholds do not validate factual truth or realism ([`validationEngine.ts`](../server/validationEngine.ts), [`config/settings.json`](../config/settings.json)).

## Uncertainty channels and epistemic provenance

The method separates six sources of uncertainty for interpretation:

1. **Evidence uncertainty:** signal coverage, source review status, directional disagreement, and finite/duplicated evidence.
2. **Prior uncertainty:** baseline and weak prior choices where evidence is absent or weak.
3. **Sampling uncertainty:** seeded random draws and bounded perturbations in generation and evidence updates.
4. **Structural uncertainty:** coherence rules, categorical mappings, and repairs that constrain possible inputs.
5. **Search/composition uncertainty:** genetic selection and multi-ASI ecosystem composition, which explore only their encoded spaces.
6. **Model-form uncertainty:** trajectory equation, coefficients, thresholds, and alternative formulations.

The first five can affect generated parameters, assignment, or reported parameter intervals; model-form uncertainty is examined separately through equation alternatives and coefficient sensitivity, not propagated as a calibrated interval. [`trajectoryEngine.ts`](../server/trajectoryEngine.ts) computes parameter-level ranges and classifies each of its 16 numeric dimensions with five implementation provenance labels: `empirical_signal`, `structural_prior`, `speculative`, `evolved_hybrid`, and `ecosystem_derived` ([`types.ts`](../server/types.ts)). It also reports five generation regimes: evidence-anchored, evolutionary-hybrid, multi-ASI-composed, researcher-controlled, and speculative-prior. These are provenance categories, not seven confidence grades. Intervals and confidence scores are rule-based summaries; they are not frequentist confidence intervals or calibrated credible intervals. Controlled inputs have zero empirical coverage by design. Ecosystem-derived inputs count at weight 0.7 in the empirical-coverage ratio.

## Seven types of research claim

Research questions identify topics. Input provenance identifies how a value entered the model. The [claim labels](../src/utils/researchClasses.ts) describe what a particular result asserts.

| Claim | Example and scope |
| --- | --- |
| Observed | A dated measurement with a recorded source. Verify the source separately. |
| Derived | A calculation or classification based on records, such as a trend count. |
| Assumed | A chosen premise, prior or coefficient. |
| Simulated | A model outcome conditional on inputs, such as peak stress. |
| Generated | A hypothetical event or narrative, including template prose. |
| Forecast | An explicit dated prediction with a resolution rule. |
| Evaluated | A result compared with eligible observed outcomes, such as a Brier score. |

## Parameter contribution audit

Run `npm run --silent audit:parameters` for the full trial JSON. In Publish → Documentation → Generation Methodology, filter the audit by observed effect and open an input to compare its declaration. The [auditor](../server/parameterContributionAudit.ts) holds other inputs fixed across 11 canonical presets, varies categories and numeric grid values, and records invalid contrasts without repair. It compares trajectory values, timing and regime first, then tags and annotations. Uncertainty changes count independently. These contrasts exclude evidence and generated prose and stay outside pooled statistics.

On Node 22.22.2, all 1,331 contrasts were evaluated. The strongest observed effects agreed with all 30 declarations. Twelve inputs changed trajectories, twelve affected tags or annotations only among those two groups, and six changed neither. Five of those six still changed uncertainty outputs. The finite grid cannot rule out effects in other settings.

## Validation and evidential status

Validation proceeds through schema, semantic, consistency, and batch-integrity checks. Negative-control fixtures test whether selected known defects are detected; passing such controls demonstrates detector behavior on those fixtures only. Research-question mapping and evidence traces preserve the path from signal to parameter, while manifests and hashes support integrity and replay ([`researchIntegrity.ts`](../server/researchIntegrity.ts), [`research-integrity.md`](research-integrity.md)). Integrity verification establishes byte/content consistency, not correctness.

Independent evaluation is separate from scenario validation. Historical Brier scoring accepts only explicitly prospective, eligible forecasts and does not score flashpoint indices. The current seed backtest has no eligible prospective records. The 40-row, 20-language benchmark is synthetic and has zero human review pairs; it is a development fixture, not independent performance evidence. See [`independent-evaluation.md`](independent-evaluation.md), [`independentEvaluation.ts`](../server/independentEvaluation.ts), and [`discovery-challenge-v1.json`](../config/benchmarks/discovery-challenge-v1.json). Independent held-out and prospective evaluation remains outstanding.

## Interpretation and limitations

Use results to compare explicitly specified parameterizations, generation methods, and modeled trajectories. Preserve cohort definitions, seeds, ontology version, engine/runtime, evidence snapshots, source groups, and repairs. Treat prevalence as prevalence in the generated or collected sample, not in the real world. Treat “support” from the evidence pathway as an input to a scenario, not a verified causal effect. Validation success means the encoded checks passed. A flashpoint score of 0.80 means an index of 0.80, not an 80% chance of catastrophe.

The current method has heuristic source and direction coding, incomplete corpus coverage, uncertain dependence among sources, subjective priors, constrained synthetic sampling, uncalibrated equations, rule-based intervals, and known historical replay differences. Narrative generation and automated checks cannot establish empirical truth, causal plausibility, or forecast skill. Use human review and independent data before making claims beyond computational and internal consistency.
