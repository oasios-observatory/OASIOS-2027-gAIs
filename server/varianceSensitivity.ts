import { SeededRandom } from "./prng.ts";

// Jansen estimators. Each hybrid replaces column i of A with column i of B.
// A complete base row (including B and every hybrid) is the resampling unit.
export interface DesignRow {
  a: number;
  b: number;
  hybrids: number[];
}
export function jansen(rows: DesignRow[], seed: number, replicates = 100) {
  const n = rows.length;
  const k = rows[0]?.hybrids.length;
  if (
    n < 2 ||
    !k ||
    rows.some(
      (r) =>
        r.hybrids.length !== k ||
        ![r.a, r.b, ...r.hybrids].every(Number.isFinite),
    )
  )
    throw Error("Invalid sensitivity design");
  function estimate(indices: number[]) {
    const first = new Float64Array(k),
      total = new Float64Array(k);
    let mean = 0,
      m2 = 0,
      count = 0;
    for (const index of indices) {
      const { a, b, hybrids } = rows[index];
      for (const value of [a, b]) {
        const d = value - mean;
        mean += d / ++count;
        m2 += d * (value - mean);
      }
      for (let j = 0; j < k; j++) {
        first[j] += (b - hybrids[j]) ** 2;
        total[j] += (a - hybrids[j]) ** 2;
      }
    }
    const variance = m2 / (count - 1);
    const scale = 2 * n * variance;
    return {
      mean,
      variance,
      effects: Array.from(first, (v, i) => ({
        first: scale ? 1 - v / scale : null,
        total: scale ? total[i] / scale : null,
      })),
    };
  }
  const ids = Array.from({ length: n }, (_, i) => i);
  const point = estimate(ids);
  const rng = new SeededRandom(seed);
  const draws = Array.from({ length: replicates }, () =>
    estimate(ids.map(() => rng.randint(0, n - 1))),
  );
  function interval(values: (number | null)[]) {
    const v = values
      .filter((x): x is number => x !== null)
      .sort((a, b) => a - b);
    if (v.length < 2) return null;
    const quantile = (p: number) => {
      const j = (v.length - 1) * p;
      return (
        v[Math.floor(j)] +
        (v[Math.ceil(j)] - v[Math.floor(j)]) * (j - Math.floor(j))
      );
    };
    return [quantile(0.025), quantile(0.975)];
  }
  return {
    ...point,
    effects: point.effects.map((e, i) => ({
      ...e,
      first_interval: interval(draws.map((d) => d.effects[i].first)),
      total_interval: interval(draws.map((d) => d.effects[i].total)),
    })),
  };
}
