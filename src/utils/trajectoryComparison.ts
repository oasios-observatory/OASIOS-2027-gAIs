import type { ScenarioItem, TrajectoryBandMetric } from "../types";
export const metricNames = {
  flashpoint_risk: "Flashpoint risk index",
  ai_capability_index: "AI capability",
  alignment_maturity: "Alignment maturity",
  governance_enforcement: "Governance enforcement",
  human_agency: "Human agency",
};
export type Metric = keyof typeof metricNames;
export const phaseNames = {
  baseline: "Baseline",
  catalyst: "Catalyst",
  acceleration: "Acceleration",
  inflection_point: "Inflection",
  stabilization: "Stabilization",
};
export const methods = {
  evidence_based: "Evidence-based",
  speculative: "Speculative",
  genetic: "Genetic",
  multi_asi: "Multi-ASI",
  controlled: "Controlled",
};
export function isIndex(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}
export function phaseSeries(s: ScenarioItem | undefined, metric: Metric) {
  const phases = s?.assembled_data.trajectory?.phases;
  return Object.entries(phaseNames).map(([id, label]) => {
    const matches = Array.isArray(phases)
      ? phases.filter((p) => p?.phase_id === id)
      : [];
    const p = matches.length === 1 ? matches[0] : undefined;
    const v: TrajectoryBandMetric | undefined = p?.[metric];
    const value = isIndex(v?.value) ? v.value : null;
    const band =
      value !== null &&
      v &&
      isIndex(v.low) &&
      isIndex(v.high) &&
      v.low <= value &&
      value <= v.high;
    return {
      id,
      label,
      year: Number.isInteger(p?.year) ? p!.year : null,
      value,
      low: band ? v.low : null,
      high: band ? v.high : null,
    };
  });
}
export function pairedPhases(a: ScenarioItem, b: ScenarioItem, metric: Metric) {
  const other = phaseSeries(b, metric);
  return phaseSeries(a, metric).map((p, i) => {
    const q = other[i];
    return {
      a: p,
      b: q,
      delta:
        p.value === null || q.value === null
          ? null
          : Number((q.value - p.value).toFixed(9)),
    };
  });
}
export function pairFor(
  rows: ScenarioItem[],
  left: string | null,
  right: string | null,
) {
  const eligible = rows.filter(
    (r) => r.assembled_data.trajectory?.phases?.length,
  );
  const a = left
    ? rows.find((r) => r.id === left)
    : (eligible.find((r) => r.id !== right) ??
      rows.find((r) => r.id !== right));
  const b = right
    ? rows.find((r) => r.id === right)
    : (eligible.find((r) => r.id !== a?.id) ??
      rows.find((r) => r.id !== a?.id));
  return { a, b };
}
export function comparisonCsv(
  a: ScenarioItem,
  b: ScenarioItem,
  metric: Metric,
) {
  const cell = (v: unknown) => {
    if (v == null) return "";
    if (typeof v === "number") return String(v);
    const s = String(v);
    return (
      '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
    );
  };
  const header =
    "scenario_a,scenario_b,method_a,method_b,status_a,status_b,reconstructed_a,reconstructed_b,metric,phase,year_a,year_b,value_a,low_a,high_a,value_b,low_b,high_b,b_minus_a";
  return [
    header,
    ...pairedPhases(a, b, metric).map((r) =>
      [
        a.id,
        b.id,
        a.generation_method,
        b.generation_method,
        a.status,
        b.status,
        a.assembled_data.provenance?.trajectory_reconstructed ?? null,
        b.assembled_data.provenance?.trajectory_reconstructed ?? null,
        metric,
        r.a.id,
        r.a.year,
        r.b.year,
        r.a.value,
        r.a.low,
        r.a.high,
        r.b.value,
        r.b.low,
        r.b.high,
        r.delta,
      ]
        .map(cell)
        .join(","),
    ),
  ].join("\r\n");
}
