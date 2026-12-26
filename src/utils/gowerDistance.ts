export interface FullSpaceParameterProfile {
  numeric: number[];
  categorical: string[];
}

export interface NullableFullSpaceParameterProfile {
  numeric: Array<number | null>;
  categorical: Array<string | null>;
}

export interface ParameterConfigLike {
  ai_capability_progression?: {
    pace?: unknown;
    recursive_self_improvement_rate?: unknown;
    horizon_years?: unknown;
  } | null;
  technological_development?: {
    compute_scaling?: unknown;
    algorithmic_efficiency_gain?: unknown;
    hardware_bottleneck?: unknown;
  } | null;
  ai_architecture?: {
    paradigm?: unknown;
    agentic_autonomy?: unknown;
    interpretability_level?: unknown;
  } | null;
  economic_transformation?: {
    automation_displacement?: unknown;
    distribution_model?: unknown;
    productivity_multiplier?: unknown;
  } | null;
  governance_regime?: {
    regulatory_model?: unknown;
    enforcement_capacity?: unknown;
    international_coordination?: unknown;
  } | null;
  alignment_and_control?: {
    alignment_maturity?: unknown;
    corrigibility?: unknown;
    deception_risk?: unknown;
  } | null;
  geopolitical_competition?: {
    polarity?: unknown;
    race_intensity?: unknown;
    espionage_and_proliferation?: unknown;
  } | null;
  human_ai_relationship?: {
    integration_mode?: unknown;
    human_agency_preservation?: unknown;
    societal_trust?: unknown;
  } | null;
  technological_concentration?: {
    market_structure?: unknown;
    open_source_viability?: unknown;
    frontier_actor_count?: unknown;
  } | null;
  asi_emergence?: {
    emergence_mode?: unknown;
    takeoff_speed?: unknown;
    strategic_decisiveness?: unknown;
  } | null;
}

export interface ScenarioWithParametersLike {
  structured_data?: ParameterConfigLike | null;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

const clamp01OrNull = (v: unknown): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(1, v));
};

const scaledOrNull = (v: unknown, offset: number, range: number): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(1, (v - offset) / range));
};

const catOrNull = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * Extracts all 30 dimensions of ParameterConfig (16 numeric + 14 categorical).
 * Matches server/diagnosticGate.ts byte-for-byte for backwards compatibility.
 */
export function extractFullSpaceProfile(
  s: { structured_data: Required<ParameterConfigLike> } | ScenarioWithParametersLike,
): FullSpaceParameterProfile {
  const p = s.structured_data ?? {};
  const numeric = [
    clamp01(Number(p.ai_capability_progression?.recursive_self_improvement_rate)),
    clamp01((Number(p.ai_capability_progression?.horizon_years) - 1) / 49),
    clamp01(Number(p.technological_development?.algorithmic_efficiency_gain)),
    clamp01(Number(p.ai_architecture?.agentic_autonomy)),
    clamp01(Number(p.ai_architecture?.interpretability_level)),
    clamp01(Number(p.economic_transformation?.automation_displacement)),
    clamp01((Number(p.economic_transformation?.productivity_multiplier) - 1) / 19),
    clamp01(Number(p.governance_regime?.enforcement_capacity)),
    clamp01(Number(p.alignment_and_control?.alignment_maturity)),
    clamp01(Number(p.alignment_and_control?.deception_risk)),
    clamp01(Number(p.geopolitical_competition?.race_intensity)),
    clamp01(Number(p.human_ai_relationship?.human_agency_preservation)),
    clamp01(Number(p.human_ai_relationship?.societal_trust)),
    clamp01(Number(p.technological_concentration?.open_source_viability)),
    clamp01((Number(p.technological_concentration?.frontier_actor_count) - 1) / 59),
    clamp01(Number(p.asi_emergence?.strategic_decisiveness)),
  ];
  const categorical = [
    String(p.ai_capability_progression?.pace),
    String(p.technological_development?.compute_scaling),
    String(p.technological_development?.hardware_bottleneck),
    String(p.ai_architecture?.paradigm),
    String(p.economic_transformation?.distribution_model),
    String(p.governance_regime?.regulatory_model),
    String(p.governance_regime?.international_coordination),
    String(p.alignment_and_control?.corrigibility),
    String(p.geopolitical_competition?.polarity),
    String(p.geopolitical_competition?.espionage_and_proliferation),
    String(p.human_ai_relationship?.integration_mode),
    String(p.technological_concentration?.market_structure),
    String(p.asi_emergence?.emergence_mode),
    String(p.asi_emergence?.takeoff_speed),
  ];
  return { numeric, categorical };
}

/**
 * Full-space Gower mixed distance across all M = 30 parameter dimensions (16 numeric + 14 categorical).
 * Returns value in [0, 1].
 */
export function gowerMixedDistance(
  a: FullSpaceParameterProfile,
  b: FullSpaceParameterProfile,
): number {
  const numCount = a.numeric.length;
  const catCount = a.categorical.length;
  const totalDims = numCount + catCount;
  if (totalDims === 0) return 0;
  let sum = 0;
  for (let i = 0; i < numCount; i += 1) {
    sum += Math.abs(a.numeric[i] - b.numeric[i]);
  }
  for (let i = 0; i < catCount; i += 1) {
    if (a.categorical[i] !== b.categorical[i]) sum += 1;
  }
  return sum / totalDims;
}

/**
 * Extracts all 30 ParameterConfig dimensions while preserving missing/invalid entries as null
 * so exploratory visualizations never coerce missing data to zero.
 */
export function extractNullableFullSpaceProfile(
  s: ScenarioWithParametersLike,
): NullableFullSpaceParameterProfile {
  const p = s.structured_data ?? {};
  const numeric: Array<number | null> = [
    clamp01OrNull(p.ai_capability_progression?.recursive_self_improvement_rate),
    scaledOrNull(p.ai_capability_progression?.horizon_years, 1, 49),
    clamp01OrNull(p.technological_development?.algorithmic_efficiency_gain),
    clamp01OrNull(p.ai_architecture?.agentic_autonomy),
    clamp01OrNull(p.ai_architecture?.interpretability_level),
    clamp01OrNull(p.economic_transformation?.automation_displacement),
    scaledOrNull(p.economic_transformation?.productivity_multiplier, 1, 19),
    clamp01OrNull(p.governance_regime?.enforcement_capacity),
    clamp01OrNull(p.alignment_and_control?.alignment_maturity),
    clamp01OrNull(p.alignment_and_control?.deception_risk),
    clamp01OrNull(p.geopolitical_competition?.race_intensity),
    clamp01OrNull(p.human_ai_relationship?.human_agency_preservation),
    clamp01OrNull(p.human_ai_relationship?.societal_trust),
    clamp01OrNull(p.technological_concentration?.open_source_viability),
    scaledOrNull(p.technological_concentration?.frontier_actor_count, 1, 59),
    clamp01OrNull(p.asi_emergence?.strategic_decisiveness),
  ];
  const categorical: Array<string | null> = [
    catOrNull(p.ai_capability_progression?.pace),
    catOrNull(p.technological_development?.compute_scaling),
    catOrNull(p.technological_development?.hardware_bottleneck),
    catOrNull(p.ai_architecture?.paradigm),
    catOrNull(p.economic_transformation?.distribution_model),
    catOrNull(p.governance_regime?.regulatory_model),
    catOrNull(p.governance_regime?.international_coordination),
    catOrNull(p.alignment_and_control?.corrigibility),
    catOrNull(p.geopolitical_competition?.polarity),
    catOrNull(p.geopolitical_competition?.espionage_and_proliferation),
    catOrNull(p.human_ai_relationship?.integration_mode),
    catOrNull(p.technological_concentration?.market_structure),
    catOrNull(p.asi_emergence?.emergence_mode),
    catOrNull(p.asi_emergence?.takeoff_speed),
  ];
  return { numeric, categorical };
}

/**
 * Gower mixed distance skipping dimensions missing in either profile (standard Gower 1971).
 * Matches gowerMixedDistance exactly when all 30 dimensions are present.
 */
export function gowerMixedDistanceSkipMissing(
  a: NullableFullSpaceParameterProfile,
  b: NullableFullSpaceParameterProfile,
): number {
  let sum = 0;
  let compared = 0;
  const numCount = a.numeric.length;
  for (let i = 0; i < numCount; i += 1) {
    const va = a.numeric[i];
    const vb = b.numeric[i];
    if (va === null || vb === null) continue;
    sum += Math.abs(va - vb);
    compared += 1;
  }
  const catCount = a.categorical.length;
  for (let i = 0; i < catCount; i += 1) {
    const va = a.categorical[i];
    const vb = b.categorical[i];
    if (va === null || vb === null) continue;
    if (va !== vb) sum += 1;
    compared += 1;
  }
  return compared === 0 ? 0 : sum / compared;
}
