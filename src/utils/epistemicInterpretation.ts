import type { EpistemicSource } from "../types";

export const EPISTEMIC_BASIS = {
  empirical_signal: { label: "Empirical signal", description: "Mapped signals meet the model's threshold for input support." },
  structural_prior: { label: "Structural prior", description: "A model rule constrains the input." },
  evolved_hybrid: { label: "Evolved hybrid", description: "The input comes from evolutionary search or mutation." },
  ecosystem_derived: { label: "Ecosystem derived", description: "The input draws on the simulated multi-actor ecosystem." },
  speculative: { label: "Speculative", description: "The input uses a sampled or assumed value without a qualifying signal or structural rule." },
} satisfies Record<EpistemicSource, { label: string; description: string }>;

export const UNCERTAINTY_INTERPRETATION =
  "Coverage summarizes model input grounding, including simulated ecosystem inputs. Parameter bands and confidence scores are model heuristics. Outcome probabilities are uncalibrated. The flashpoint index measures modeled stress on a 0–1 scale.";

export const EPISTEMIC_LEGEND_TEXT = [
  ...Object.values(EPISTEMIC_BASIS).map(({ label, description }) => `${label}. ${description}`),
  UNCERTAINTY_INTERPRETATION,
].join("\n");
