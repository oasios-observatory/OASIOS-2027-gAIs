// Baseline values are structural assumptions inherited from the original trajectory
// equation. Ranges are experimental perturbations, not calibrated intervals.
export const coefficients = Object.freeze({
  intercept: 0.16,
  gap: 0.38,
  race: 0.22,
  deception: 0.18,
  protection: 0.14,
});
export type Weights = Record<keyof typeof coefficients, number>;
export const assumptions = {
  intercept: "Background stress before drivers or mitigation",
  gap: "Stress from capability exceeding safeguards",
  race: "Competition pressure across the transition",
  deception: "Stress from deceptive behavior over time",
  protection: "Mitigation from accumulated alignment maturity",
} satisfies Record<keyof Weights, string>;

export const formulations = {
  baseline: "Weighted safeguards and additive pressures",
  weakest:
    "The weaker of alignment and governance limits protection against the capability gap",
  overlap:
    "Race and deception pressures overlap, reducing their joint contribution",
};
export type Formulation = keyof typeof formulations;
export interface FlashpointPhase {
  t: number;
  capability: number;
  alignment: number;
  governance: number;
  race: number;
  deception: number;
  multiBonus: number;
}

export function flashpointIndex(
  phase: FlashpointPhase,
  weights: Weights = coefficients,
  model: Formulation = "baseline",
) {
  const { t, capability, alignment, governance, race, deception, multiBonus } =
    phase;
  const safeguards =
    model === "weakest"
      ? Math.min(alignment, governance)
      : alignment * 0.55 + governance * 0.45;
  const gap = Math.max(0, capability - safeguards);
  const competition =
    weights.race *
    race *
    (0.4 + 0.6 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85));
  const deceptionPressure = weights.deception * deception * Math.pow(t, 0.8);
  const stress =
    weights.intercept +
    weights.gap * gap +
    competition +
    deceptionPressure +
    multiBonus -
    weights.protection * alignment * t;
  const adjusted =
    model === "overlap" ? stress - competition * deceptionPressure : stress;
  return Math.max(0.05, Math.min(0.97, adjusted));
}
