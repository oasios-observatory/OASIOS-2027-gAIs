export const FINGERPRINT_HORIZON_MIN = 1;
export const FINGERPRINT_HORIZON_MAX = 50;
export const FINGERPRINT_ACTOR_CIRCLE_CAP = 8;

export interface ScenarioFingerprintInput {
  structured_data?: {
    ai_capability_progression?: { horizon_years?: unknown } | null;
    governance_regime?: { enforcement_capacity?: unknown } | null;
    alignment_and_control?: { alignment_maturity?: unknown } | null;
    technological_concentration?: { frontier_actor_count?: unknown } | null;
    asi_emergence?: { strategic_decisiveness?: unknown } | null;
  } | null;
}

export interface ScenarioFingerprintMetrics {
  frontierActorCount: number | null;
  drawnActorCircles: number | null;
  actorCountCapped: boolean;
  strategicDecisiveness: number | null;
  enforcementCapacity: number | null;
  alignmentMaturity: number | null;
  /** Input-derived inverse proxy (1 - alignment_maturity); never a simulation output. */
  alignmentRiskProxy: number | null;
  horizonYears: number | null;
  horizonFraction: number | null;
  unavailableFields: string[];
  textAlternative: string;
}

export interface FingerprintCircleLayout {
  cx: number;
  cy: number;
  r: number;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function finiteUnit(value: unknown): number | null {
  const n = finiteNumber(value);
  if (n === null) return null;
  return Math.max(0, Math.min(1, n));
}

function finitePositiveInt(value: unknown): number | null {
  const n = finiteNumber(value);
  if (n === null || n < 1) return null;
  return Math.round(n);
}

export function formatFingerprintValue(
  value: number | null,
  formatter: (n: number) => string,
): string {
  return value === null ? "unavailable" : formatter(value);
}

export function extractScenarioFingerprint(
  scenario: ScenarioFingerprintInput | null | undefined,
): ScenarioFingerprintMetrics {
  const p = scenario?.structured_data ?? null;

  const frontierActorCount = finitePositiveInt(
    p?.technological_concentration?.frontier_actor_count,
  );
  const drawnActorCircles =
    frontierActorCount === null
      ? null
      : Math.min(frontierActorCount, FINGERPRINT_ACTOR_CIRCLE_CAP);
  const actorCountCapped =
    frontierActorCount !== null && frontierActorCount > FINGERPRINT_ACTOR_CIRCLE_CAP;

  const strategicDecisiveness = finiteUnit(p?.asi_emergence?.strategic_decisiveness);
  const enforcementCapacity = finiteUnit(p?.governance_regime?.enforcement_capacity);
  const alignmentMaturity = finiteUnit(p?.alignment_and_control?.alignment_maturity);
  const alignmentRiskProxy =
    alignmentMaturity === null ? null : Math.max(0, Math.min(1, 1 - alignmentMaturity));

  const rawHorizon = finiteNumber(p?.ai_capability_progression?.horizon_years);
  const horizonYears = rawHorizon !== null && rawHorizon >= 1 ? rawHorizon : null;
  const horizonFraction =
    horizonYears === null
      ? null
      : Math.max(
          0,
          Math.min(
            1,
            (horizonYears - FINGERPRINT_HORIZON_MIN) /
              (FINGERPRINT_HORIZON_MAX - FINGERPRINT_HORIZON_MIN),
          ),
        );

  const unavailableFields: string[] = [];
  if (frontierActorCount === null) unavailableFields.push("frontier actor count");
  if (strategicDecisiveness === null) unavailableFields.push("strategic decisiveness");
  if (enforcementCapacity === null) unavailableFields.push("governance enforcement capacity");
  if (alignmentMaturity === null) unavailableFields.push("alignment maturity");
  if (horizonYears === null) unavailableFields.push("horizon");

  const textAlternative = [
    `Frontier actors: ${formatFingerprintValue(frontierActorCount, (n) => String(n))}`,
    `Strategic decisiveness: ${formatFingerprintValue(strategicDecisiveness, (n) => n.toFixed(2))}`,
    `Governance enforcement capacity: ${formatFingerprintValue(enforcementCapacity, (n) => n.toFixed(2))}`,
    `Alignment risk proxy (1 - alignment maturity): ${formatFingerprintValue(alignmentRiskProxy, (n) => n.toFixed(2))}`,
    `Horizon: ${formatFingerprintValue(horizonYears, (n) => `${Number.isInteger(n) ? n : n.toFixed(1)} yrs (scale ${FINGERPRINT_HORIZON_MIN}-${FINGERPRINT_HORIZON_MAX})`)}`,
  ].join("; ");

  return {
    frontierActorCount,
    drawnActorCircles,
    actorCountCapped,
    strategicDecisiveness,
    enforcementCapacity,
    alignmentMaturity,
    alignmentRiskProxy,
    horizonYears,
    horizonFraction,
    unavailableFields,
    textAlternative,
  };
}

/**
 * Computes deterministic SVG geometry inside a 64x64 ring coordinate box (centered at 32, 30).
 */
export function computeFingerprintGeometry(metrics: ScenarioFingerprintMetrics): {
  centerX: number;
  centerY: number;
  ringRadius: number;
  ringStrokeWidth: number;
  ringBreakCount: number;
  ringDashArray: string | undefined;
  circles: FingerprintCircleLayout[];
  horizonBarWidthFraction: number | null;
} {
  const centerX = 32;
  const centerY = 30;
  const ringRadius = 22;

  const ringStrokeWidth =
    metrics.enforcementCapacity === null
      ? 1.5
      : 1.5 + metrics.enforcementCapacity * 4.5;

  // 0 breaks when alignment risk is 0; up to 6 distinct breaks as risk approaches 1.
  const ringBreakCount =
    metrics.alignmentRiskProxy === null
      ? 0
      : metrics.alignmentRiskProxy <= 0.001
        ? 0
        : Math.max(1, Math.min(6, Math.round(metrics.alignmentRiskProxy * 6)));

  let ringDashArray: string | undefined;
  if (metrics.alignmentRiskProxy !== null && ringBreakCount > 0) {
    const circumference = 2 * Math.PI * ringRadius;
    const period = circumference / ringBreakCount;
    const gapFraction = 0.14 + metrics.alignmentRiskProxy * 0.28;
    const gapLen = Math.max(2.5, Math.min(period * 0.52, period * gapFraction));
    const dashLen = Math.max(1.5, period - gapLen);
    ringDashArray = `${dashLen.toFixed(2)} ${gapLen.toFixed(2)}`;
  }

  const count = metrics.drawnActorCircles;
  const circles: FingerprintCircleLayout[] = [];
  if (count !== null && count > 0) {
    // When decisiveness is unavailable, keep a uniform neutral marker radius.
    const baseMaxR = count <= 1 ? 8.5 : count <= 3 ? 6.2 : count <= 5 ? 4.8 : 3.9;
    const baseMinR = count <= 1 ? 3.2 : count <= 3 ? 2.6 : count <= 5 ? 2.2 : 1.9;
    const r =
      metrics.strategicDecisiveness === null
        ? (baseMinR + baseMaxR) / 2
        : baseMinR + metrics.strategicDecisiveness * (baseMaxR - baseMinR);

    if (count === 1) {
      circles.push({ cx: centerX, cy: centerY, r });
    } else {
      // Orbit radius stays comfortably inside the inner edge of the thickest possible ring.
      const orbitR = count === 2 ? Math.max(5.5, r + 1.8) : Math.max(7.2, 13.5 - r * 0.55);
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
        circles.push({
          cx: Number((centerX + Math.cos(angle) * orbitR).toFixed(2)),
          cy: Number((centerY + Math.sin(angle) * orbitR).toFixed(2)),
          r: Number(r.toFixed(2)),
        });
      }
    }
  }

  // Keep a tiny visible tick (6%) for horizon = 1 yr so it is clearly distinct from unavailable.
  const horizonBarWidthFraction =
    metrics.horizonFraction === null ? null : 0.06 + metrics.horizonFraction * 0.94;

  return {
    centerX,
    centerY,
    ringRadius,
    ringStrokeWidth: Number(ringStrokeWidth.toFixed(2)),
    ringBreakCount,
    ringDashArray,
    circles,
    horizonBarWidthFraction,
  };
}
