// These describe the claim being made. Input provenance has a separate vocabulary.
export const RESEARCH_CLASSES = {
  Observed: "A recorded observation. Check its source, date and verification status.",
  Derived: "A calculation or classification using recorded inputs.",
  Assumed: "A prior, coefficient or premise selected for the study.",
  Simulated: "An outcome computed under a model and its assumptions.",
  Generated: "A constructed scenario narrative or hypothetical event.",
  Forecast: "A dated prediction with an outcome and resolution rule.",
  Evaluated: "A comparison with eligible observed outcomes.",
};

export const RESEARCH_LEGEND =
  "Observed records support derived measures. Assumed inputs shape simulated trajectories and generated narratives. A forecast requires an explicit prediction. Only eligible resolved forecasts enter evaluated scores.";
