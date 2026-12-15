# Evidence-to-Parameter Pathway Design Note (`bounded_bayesian_log_odds_v1`)

## 1. Motivation & Replaced Behavior
Prior evidence-based parameter generation suffered from three structural defects:
1. **Cross-category dilution / cancellation**: Accumulated deltas across selected signals were divided by total batch weight (`weightedDelta / totalWeight`), causing domain signals from unrelated categories (e.g., compute + alignment) to dilute or cancel one another.
2. **Archetype & uniform jitter dominance**: Parameters were primarily driven by a random `archetypeShift` preset (`±0.28`) plus uniform `±0.32` jitter noise, masking actual signal content.
3. **Polarity blindness & provenance monoculture**: Any signal mentioning alignment or geopolitics pushed fixed signs regardless of finding direction (e.g., arms-control signals raised `race_intensity`, and deception failures could not push `alignment_maturity` down), while fallback logic inside `selectEvidenceSignals()` dropped unsaturated filtering and allowed `70%–100%` Top-1 signal capture.

## 2. Documented Baseline Prior ($\theta_0$)
Defined canonically in `createBaseParameters()` (`server/parameterEngine.ts`):

| Section | Parameter | Baseline Prior ($\theta_0$) |
| --- | --- | --- |
| `ai_capability_progression` | `recursive_self_improvement_rate` | `0.45` |
| `ai_capability_progression` | `horizon_years` | `12` years |
| `technological_development` | `algorithmic_efficiency_gain` | `0.45` |
| `ai_architecture` | `agentic_autonomy` | `0.45` |
| `ai_architecture` | `interpretability_level` | `0.50` |
| `economic_transformation` | `automation_displacement` | `0.45` |
| `economic_transformation` | `productivity_multiplier` | `3.50x` |
| `governance_regime` | `enforcement_capacity` | `0.50` |
| `alignment_and_control` | `alignment_maturity` | `0.50` |
| `alignment_and_control` | `deception_risk` | `0.35` |
| `geopolitical_competition` | `race_intensity` | `0.55` |
| `human_ai_relationship` | `human_agency_preservation` | `0.55` |
| `human_ai_relationship` | `societal_trust` | `0.50` |
| `technological_concentration` | `open_source_viability` | `0.45` |
| `asi_emergence` | `strategic_decisiveness` | `0.50` |

## 3. Polarity-Aware Directional Extraction (`direction-rules-v1`)
Implemented in `extractSignalDirectionProfile()` (`server/signalEngine.ts`) and persisted on `SignalRecord.direction_profile`:
- Every processed signal carries explicit per-dimension `DimensionDirectionAnnotation` objects (`positive`, `negative`, `neutral`), `strength` in `[0, 1]`, `matched_cues`, and human-auditable `rationale`.
- **Alignment vs. failure**: Alignment failures, scheming, reward hacking, or sandbagging (outside pure detection/mitigation clauses) annotate `alignment_maturity` as `"negative"` and `deception_risk` as `"positive"`. Oversight, interpretability, and verification advances annotate `alignment_maturity` as `"positive"`.
- **Arms control vs. escalation**: Treaty verification, compute-cap, moratorium, and non-proliferation signals annotate `race_intensity` as `"negative"` (or `"neutral"`), never `"positive"`, and raise `enforcement_capacity`.
- **Conservative neutral default**: Unverified non-AI context or ambiguous domain items record an explicit `"neutral"` dimension annotation with `strength = 0` and audit rationale.

## 4. Bounded Bayesian Log-Odds Accumulation
For each unit-interval parameter $d$ with prior $p_{0,d} \in (0, 1)$:
1. Signal credibility weight:
   $$w_i = \text{clamp}(\text{relevance}_i \cdot (0.5 + 0.5 \cdot \text{confidence}_i) \cdot g_i,\ 0.08,\ 1.0)$$
   where $g_i = 1.05$ for verified sources and $0.65$ for unreviewed/crowd sources.
2. Independent per-dimension accumulation (no cross-domain denominator):
   $$\text{rawDelta}_d = \sum_{i \in S} \text{sign}_{i,d} \cdot w_i \cdot b_i \cdot s_{i,d} \cdot \alpha_{\text{unit}} \cdot w_{\text{ev}}$$
   with $\alpha_{\text{unit}} = 1.45$, weak bootstrap sensitivity $b_i \in [0.85, 1.15]$, and caller `evidence_weight` $w_{\text{ev}}$.
3. Bounded hyperbolic tangent cap ($L_{\max} = 2.4$):
   $$\Delta \ell_d = L_{\max} \cdot \tanh\!\left(\frac{\text{rawDelta}_d}{L_{\max}}\right)$$
4. Content-derived dispersion:
   Using per-dimension directional disagreement $D_d = 1 - \frac{|M_d^+ - M_d^-|}{M_d^+ + M_d^-}$ (default $0.35$ when unobserved) and accumulated support $W_d = \sum w_i$:
   $$\sigma_d = \frac{0.06 + 0.18 \cdot D_d}{\sqrt{1 + 0.6 \cdot W_d}}$$
   Posterior value:
   $$\theta_d = \sigma\!\left(\text{logit}(p_{0,d}) + \Delta \ell_d + \delta_{\text{prior}} + \varepsilon_d\right)$$
   where $|\delta_{\text{prior}}| \le 0.05$ is a weak prior tie-breaker. Bounded $\tanh$ increments similarly update `horizon_years` ($\pm 20$y around $12$y) and `productivity_multiplier` ($\pm 11.5\times$ around $3.5\times$).

## 5. Strict 35% Per-Signal Reuse Cap & Stratified Selection
In `selectEvidenceSignals()` (`server/parameterEngine.ts`):
- Batch reuse limit: $\text{maxReuse} = \max(1, \lfloor 0.35 \times \text{batchSize} \rfloor)$.
- Tiered candidate pools strictly keep `nonSaturated` (`batchUsed < maxReuse`) without ever falling back to saturated signals when `strict_reuse_cap` is enabled.
- Remaining-batch budget pacing prevents early scenarios in a batch from exhausting all unsaturated slots (`effectiveCap = min(requestedCap, pacedBudget)`).
- Domain-stratified round-robin sampling (`roundRobinStratifiedPick`) cycles across rotated domain classifications and prioritizes unseen source `independence_group` entries.
- Selected anchors (`AnchorSignalMetadata[]`) with `influence_weight`, `overall_polarity`, `direction_rationale`, and per-dimension annotations are persisted in `ParameterSetRecord.generation_metadata.anchor_signals`.
