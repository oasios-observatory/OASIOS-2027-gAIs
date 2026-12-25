export interface Contribution {
  signal_id: string;
  title: string;
  source: string;
  independence_group: string;
  direction: "positive" | "negative" | "neutral";
  weight: number;
  rationale: string;
}
export interface ParameterTrace {
  path: string;
  prior: number;
  applied: number;
  positive_mass: number;
  negative_mass: number;
  disagreement: number | null;
  contributions: Contribution[];
}

export function summarizeDirections(contributions: Contribution[]) {
  let positive = 0, negative = 0;
  for (const c of contributions) {
    if (c.direction === "positive") positive += c.weight;
    if (c.direction === "negative") negative += c.weight;
  }
  const total = positive + negative;
  return {
    positive_mass: positive, negative_mass: negative,
    disagreement: total ? 2 * Math.min(positive, negative) / total : null,
  };
}
