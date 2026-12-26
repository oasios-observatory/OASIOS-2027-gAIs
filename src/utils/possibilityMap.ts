import type { GenerationMethod } from "../types";
import {
  extractNullableFullSpaceProfile,
  gowerMixedDistanceSkipMissing,
  type NullableFullSpaceParameterProfile,
  type ScenarioWithParametersLike,
} from "./gowerDistance";

export const POSSIBILITY_MAP_DISCLAIMER =
  "Positions approximate overall similarity. Axes have no direct meaning. Density and gaps do not indicate likelihood or unexplored possibilities.";

export const POSSIBILITY_MAP_PREVIEW_NOTE =
  "Similarity view; distance and density do not indicate likelihood.";

export type MethodMarkerShape = "circle" | "square" | "triangle" | "cross" | "diamond";

export interface MethodVisualMeta {
  label: string;
  color: string;
  shape: MethodMarkerShape;
}

export const POSSIBILITY_METHOD_META: Record<GenerationMethod, MethodVisualMeta> = {
  evidence_based: { label: "Evidence-based", color: "#076d70", shape: "circle" },
  speculative: { label: "Speculative", color: "#475569", shape: "square" },
  genetic: { label: "Genetic", color: "#b45309", shape: "triangle" },
  multi_asi: { label: "Multi-ASI", color: "#102a43", shape: "cross" },
  controlled: { label: "Controlled", color: "#0369a1", shape: "diamond" },
};

export interface PossibilityMapInputScenario extends ScenarioWithParametersLike {
  id: string;
  title?: string;
  generation_method: GenerationMethod;
  status?: string;
  random_seed?: number | null;
}

export interface PossibilityMapPoint {
  id: string;
  title: string;
  generation_method: GenerationMethod;
  isControlled: boolean;
  x: number;
  y: number;
  missingDimensionCount: number;
  horizonYears: number | null;
  alignmentMaturity: number | null;
  enforcementCapacity: number | null;
  frontierActorCount: number | null;
  strategicDecisiveness: number | null;
  takeoffSpeed: string | null;
  regulatoryModel: string | null;
  status: string | null;
  randomSeed: number | null;
}

export interface PossibilityMapLayout {
  basePoints: PossibilityMapPoint[];
  controlledPoints: PossibilityMapPoint[];
  /** Kruskal normalized Stress-1 over non-controlled scenarios (0 for identical/degenerate <= 2 points, null if empty). */
  stress: number | null;
  baseCount: number;
  controlledCount: number;
  totalCount: number;
  baseBounds: { minX: number; maxX: number; minY: number; maxY: number };
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function countMissing(profile: NullableFullSpaceParameterProfile): number {
  let missing = 0;
  for (const v of profile.numeric) if (v === null) missing += 1;
  for (const v of profile.categorical) if (v === null) missing += 1;
  return missing;
}

function makePoint(
  s: PossibilityMapInputScenario,
  profile: NullableFullSpaceParameterProfile,
  x: number,
  y: number,
  isControlled: boolean,
): PossibilityMapPoint {
  const p = s.structured_data;
  return {
    id: s.id,
    title: s.title ?? s.id,
    generation_method: s.generation_method,
    isControlled,
    x,
    y,
    missingDimensionCount: countMissing(profile),
    horizonYears: finiteOrNull(p?.ai_capability_progression?.horizon_years),
    alignmentMaturity: finiteOrNull(p?.alignment_and_control?.alignment_maturity),
    enforcementCapacity: finiteOrNull(p?.governance_regime?.enforcement_capacity),
    frontierActorCount: finiteOrNull(p?.technological_concentration?.frontier_actor_count),
    strategicDecisiveness: finiteOrNull(p?.asi_emergence?.strategic_decisiveness),
    takeoffSpeed: stringOrNull(p?.asi_emergence?.takeoff_speed),
    regulatoryModel: stringOrNull(p?.governance_regime?.regulatory_model),
    status: s.status ?? null,
    randomSeed: typeof s.random_seed === "number" ? s.random_seed : null,
  };
}

function computeBounds(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return { minX: -1, maxX: 1, minY: -1, maxY: 1 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Projects a single eigenvector of a symmetric matrix B using deterministic power iteration.
 * Identical rows in B always receive identical eigenvector components regardless of start vector.
 */
function leadingEigenpair(
  B: Float64Array,
  n: number,
  deflateVecs: Float64Array[],
  deflateVals: number[],
  phase: number,
  maxIter = 80,
): { value: number; vector: Float64Array } {
  const v = new Float64Array(n);
  const w = new Float64Array(n);

  // Deterministic, non-constant seed vector orthogonalized against deflated vectors.
  for (let i = 0; i < n; i += 1) {
    v[i] = Math.sin((i + 1) * (1.61803398875 + phase * 0.73205080757)) + 0.1 * Math.cos((i + 2) * (phase + 1));
  }

  const projectOut = (vec: Float64Array) => {
    // Also keep orthogonal to the constant vector (centered MDS invariant).
    let mean = 0;
    for (let i = 0; i < n; i += 1) mean += vec[i];
    mean /= n;
    for (let i = 0; i < n; i += 1) vec[i] -= mean;

    for (let k = 0; k < deflateVecs.length; k += 1) {
      const u = deflateVecs[k];
      let dot = 0;
      for (let i = 0; i < n; i += 1) dot += vec[i] * u[i];
      for (let i = 0; i < n; i += 1) vec[i] -= dot * u[i];
    }
  };

  const normalize = (vec: Float64Array): number => {
    let normSq = 0;
    for (let i = 0; i < n; i += 1) normSq += vec[i] * vec[i];
    const norm = Math.sqrt(normSq);
    if (norm <= 1e-14) return 0;
    const inv = 1 / norm;
    for (let i = 0; i < n; i += 1) vec[i] *= inv;
    return norm;
  };

  projectOut(v);
  if (normalize(v) === 0) {
    return { value: 0, vector: new Float64Array(n) };
  }

  let eigenvalue = 0;
  for (let iter = 0; iter < maxIter; iter += 1) {
    for (let i = 0; i < n; i += 1) {
      const rowOffset = i * n;
      let sum = 0;
      for (let j = 0; j < n; j += 1) {
        sum += B[rowOffset + j] * v[j];
      }
      // Subtract deflated eigenpairs implicitly so we never mutate B.
      for (let k = 0; k < deflateVecs.length; k += 1) {
        const u = deflateVecs[k];
        let uDotV = 0;
        for (let j = 0; j < n; j += 1) uDotV += u[j] * v[j];
        sum -= deflateVals[k] * uDotV * u[i];
      }
      w[i] = sum;
    }

    let rayleigh = 0;
    for (let i = 0; i < n; i += 1) rayleigh += v[i] * w[i];

    projectOut(w);
    const norm = normalize(w);
    if (norm <= 1e-14 || rayleigh <= 1e-12) {
      eigenvalue = Math.max(0, rayleigh);
      break;
    }

    let diffSq = 0;
    for (let i = 0; i < n; i += 1) {
      const d = w[i] - v[i];
      diffSq += d * d;
      v[i] = w[i];
    }
    eigenvalue = rayleigh;
    if (diffSq < 1e-11) break;
  }

  // Canonical sign: entry with largest magnitude (first tie) is positive.
  let maxAbs = -1;
  let pivot = 0;
  for (let i = 0; i < n; i += 1) {
    const a = Math.abs(v[i]);
    if (a > maxAbs + 1e-12) {
      maxAbs = a;
      pivot = i;
    }
  }
  if (v[pivot] < 0) {
    for (let i = 0; i < n; i += 1) v[i] = -v[i];
  }

  return { value: eigenvalue > 1e-12 ? eigenvalue : 0, vector: v };
}

function computeStress1(dSqMatrix: Float64Array, xs: Float64Array, ys: Float64Array, n: number): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const rowOffset = i * n;
    for (let j = i + 1; j < n; j += 1) {
      const dSq = dSqMatrix[rowOffset + j];
      if (dSq <= 0 && xs[i] === xs[j] && ys[i] === ys[j]) continue;
      const d = Math.sqrt(Math.max(0, dSq));
      const dx = xs[i] - xs[j];
      const dy = ys[i] - ys[j];
      const dHat = Math.sqrt(dx * dx + dy * dy);
      const err = d - dHat;
      num += err * err;
      den += dSq;
    }
  }
  if (den <= 1e-16) return 0;
  return Math.sqrt(num / den);
}

/**
 * Deterministic 2D Classical MDS over 30-dimensional Gower parameter distance.
 *
 * - Excludes all derived fields (uses only structured_data parameters).
 * - Sorts scenarios by id so input order never changes coordinates.
 * - Identical scenarios always coincide at identical coordinates.
 * - Controlled scenarios are placed strictly via out-of-sample (Torgerson/Gower)
 *   projection and never alter any non-controlled coordinate or stress value.
 */
export function computePossibilityMapLayout(
  scenarios: PossibilityMapInputScenario[],
): PossibilityMapLayout {
  const baseScenarios = scenarios
    .filter((s) => s.generation_method !== "controlled")
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  const controlledScenarios = scenarios
    .filter((s) => s.generation_method === "controlled")
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));

  const n = baseScenarios.length;
  const baseProfiles = baseScenarios.map(extractNullableFullSpaceProfile);
  const controlledProfiles = controlledScenarios.map(extractNullableFullSpaceProfile);

  if (n === 0) {
    return {
      basePoints: [],
      controlledPoints: controlledScenarios.map((s, i) =>
        makePoint(s, controlledProfiles[i], 0, 0, true),
      ),
      stress: null,
      baseCount: 0,
      controlledCount: controlledScenarios.length,
      totalCount: controlledScenarios.length,
      baseBounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
    };
  }

  if (n === 1) {
    const basePoints = [makePoint(baseScenarios[0], baseProfiles[0], 0, 0, false)];
    const controlledPoints = controlledScenarios.map((s, i) => {
      const d = gowerMixedDistanceSkipMissing(controlledProfiles[i], baseProfiles[0]);
      return makePoint(s, controlledProfiles[i], d, 0, true);
    });
    return {
      basePoints,
      controlledPoints,
      stress: 0,
      baseCount: 1,
      controlledCount: controlledScenarios.length,
      totalCount: 1 + controlledScenarios.length,
      baseBounds: computeBounds(basePoints),
    };
  }

  if (n === 2) {
    const d01 = gowerMixedDistanceSkipMissing(baseProfiles[0], baseProfiles[1]);
    const half = d01 / 2;
    const basePoints = [
      makePoint(baseScenarios[0], baseProfiles[0], -half, 0, false),
      makePoint(baseScenarios[1], baseProfiles[1], half, 0, false),
    ];
    const controlledPoints = controlledScenarios.map((s, i) => {
      if (d01 <= 1e-12) {
        const dc = gowerMixedDistanceSkipMissing(controlledProfiles[i], baseProfiles[0]);
        return makePoint(s, controlledProfiles[i], dc, 0, true);
      }
      const d0 = gowerMixedDistanceSkipMissing(controlledProfiles[i], baseProfiles[0]);
      const d1 = gowerMixedDistanceSkipMissing(controlledProfiles[i], baseProfiles[1]);
      // Exact 1D projection onto the segment axis, perpendicular residual on y.
      const x = (d0 * d0 - d1 * d1) / (2 * d01);
      const ySq = Math.max(0, d0 * d0 - (x + half) * (x + half));
      return makePoint(s, controlledProfiles[i], x, Math.sqrt(ySq), true);
    });
    return {
      basePoints,
      controlledPoints,
      stress: 0,
      baseCount: 2,
      controlledCount: controlledScenarios.length,
      totalCount: 2 + controlledScenarios.length,
      baseBounds: computeBounds(basePoints),
    };
  }

  // Pairwise squared Gower distance matrix (symmetric, n x n).
  const dSq = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    const profI = baseProfiles[i];
    const rowOffset = i * n;
    for (let j = i + 1; j < n; j += 1) {
      const d = gowerMixedDistanceSkipMissing(profI, baseProfiles[j]);
      const sq = d * d;
      dSq[rowOffset + j] = sq;
      dSq[j * n + i] = sq;
    }
  }

  // Row means and grand mean for Torgerson double centering.
  const rowMean = new Float64Array(n);
  let grandMean = 0;
  for (let i = 0; i < n; i += 1) {
    const rowOffset = i * n;
    let sum = 0;
    for (let j = 0; j < n; j += 1) sum += dSq[rowOffset + j];
    const rm = sum / n;
    rowMean[i] = rm;
    grandMean += rm;
  }
  grandMean /= n;

  // All base scenarios identical → exact zero coordinates and stress = 0.
  if (grandMean <= 1e-16) {
    const basePoints = baseScenarios.map((s, i) => makePoint(s, baseProfiles[i], 0, 0, false));
    const controlledPoints = controlledScenarios.map((s, i) => {
      const d = gowerMixedDistanceSkipMissing(controlledProfiles[i], baseProfiles[0]);
      return makePoint(s, controlledProfiles[i], d, 0, true);
    });
    return {
      basePoints,
      controlledPoints,
      stress: 0,
      baseCount: n,
      controlledCount: controlledScenarios.length,
      totalCount: n + controlledScenarios.length,
      baseBounds: computeBounds(basePoints),
    };
  }

  // Double-centered inner-product matrix B = -0.5 * (D² - rowMean_i - rowMean_j + grandMean).
  const B = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    const rowOffset = i * n;
    const rmI = rowMean[i];
    for (let j = i; j < n; j += 1) {
      const val = -0.5 * (dSq[rowOffset + j] - rmI - rowMean[j] + grandMean);
      B[rowOffset + j] = val;
      B[j * n + i] = val;
    }
  }

  const eig1 = leadingEigenpair(B, n, [], [], 0);
  const eig2 = leadingEigenpair(B, n, [eig1.vector], [eig1.value], 1);

  const scale1 = eig1.value > 1e-12 ? Math.sqrt(eig1.value) : 0;
  const scale2 = eig2.value > 1e-12 ? Math.sqrt(eig2.value) : 0;

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    xs[i] = eig1.vector[i] * scale1;
    ys[i] = eig2.vector[i] * scale2;
  }

  const basePoints = baseScenarios.map((s, i) =>
    makePoint(s, baseProfiles[i], xs[i], ys[i], false),
  );
  const stress = computeStress1(dSq, xs, ys, n);

  // Out-of-sample (Gower/Torgerson) projection for controlled scenarios.
  // Never modifies basePoints, eigenvalues, eigenvectors, or stress.
  const invScale1 = scale1 > 1e-12 ? 1 / scale1 : 0;
  const invScale2 = scale2 > 1e-12 ? 1 / scale2 : 0;
  const deltaSq = new Float64Array(n);

  const controlledPoints = controlledScenarios.map((s, cIdx) => {
    const cProf = controlledProfiles[cIdx];
    let meanDeltaSq = 0;
    for (let i = 0; i < n; i += 1) {
      const d = gowerMixedDistanceSkipMissing(cProf, baseProfiles[i]);
      const sq = d * d;
      deltaSq[i] = sq;
      meanDeltaSq += sq;
    }
    meanDeltaSq /= n;

    let dot1 = 0;
    let dot2 = 0;
    for (let i = 0; i < n; i += 1) {
      const bi = -0.5 * (deltaSq[i] - rowMean[i] - meanDeltaSq + grandMean);
      dot1 += bi * eig1.vector[i];
      dot2 += bi * eig2.vector[i];
    }
    return makePoint(s, cProf, dot1 * invScale1, dot2 * invScale2, true);
  });

  return {
    basePoints,
    controlledPoints,
    stress,
    baseCount: n,
    controlledCount: controlledScenarios.length,
    totalCount: n + controlledScenarios.length,
    baseBounds: computeBounds(basePoints),
  };
}

/**
 * Shared aspect-preserving projection from raw MDS coordinates into SVG pixel space.
 * Using baseBounds keeps coordinates identical between Overview preview and Full view.
 */
export function buildMapProjector(
  points: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  padding = 24,
): (x: number, y: number) => { cx: number; cy: number } {
  const bounds = computeBounds(points);
  const rawSpanX = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const rawSpanY = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const usableW = Math.max(10, width - padding * 2);
  const usableH = Math.max(10, height - padding * 2);
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;

  const degenerateX = bounds.maxX - bounds.minX <= 1e-6;
  const degenerateY = bounds.maxY - bounds.minY <= 1e-6;
  const scale = degenerateX && degenerateY
    ? 0
    : degenerateY
      ? usableW / rawSpanX
      : degenerateX
        ? usableH / rawSpanY
        : Math.min(usableW / rawSpanX, usableH / rawSpanY);

  return (x: number, y: number) => ({
    cx: Number((width / 2 + (x - midX) * scale).toFixed(2)),
    cy: Number((height / 2 - (y - midY) * scale).toFixed(2)),
  });
}
