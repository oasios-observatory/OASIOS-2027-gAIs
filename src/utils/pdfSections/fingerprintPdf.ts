import type { jsPDF } from "jspdf";
import {
  computeFingerprintGeometry,
  extractScenarioFingerprint,
  type ScenarioFingerprintInput,
} from "../scenarioFingerprint";

/**
 * Draws the parameter-only Scenario Fingerprint vector glyph inside jsPDF,
 * matching ScenarioFingerprintGlyph.tsx geometry and missing-value rules.
 */
export function drawScenarioFingerprintPdf(
  doc: jsPDF,
  scenario: ScenarioFingerprintInput | null | undefined,
  x: number,
  y: number,
  sizeMm = 18,
  pdfSafe: (input: string | number | null | undefined) => string = (v) => String(v ?? ""),
): void {
  const metrics = extractScenarioFingerprint(scenario);
  const geom = computeFingerprintGeometry(metrics);
  const scale = sizeMm / 64;
  const cx = x + geom.centerX * scale;
  const cy = y + geom.centerY * scale;
  const rRing = geom.ringRadius * scale;

  // Surrounding ring: thickness = enforcement capacity, breaks = alignment risk proxy
  const strokeW = Math.max(0.22, geom.ringStrokeWidth * scale * 1.1);
  doc.setLineWidth(strokeW);

  if (metrics.alignmentRiskProxy === null && metrics.enforcementCapacity === null) {
    doc.setDrawColor(148, 163, 184);
    doc.setLineDashPattern([0.9, 1.1], 0);
    doc.circle(cx, cy, rRing, "S");
    doc.setLineDashPattern([], 0);
  } else if (metrics.alignmentRiskProxy === null) {
    doc.setDrawColor(100, 116, 139);
    doc.setLineDashPattern([0.9, 1.1], 0);
    doc.circle(cx, cy, rRing, "S");
    doc.setLineDashPattern([], 0);
  } else if (geom.ringBreakCount === 0) {
    doc.setDrawColor(7, 109, 112);
    doc.circle(cx, cy, rRing, "S");
  } else {
    // Draw discrete arc segments leaving visible gaps proportional to alignment risk proxy
    doc.setDrawColor(7, 109, 112);
    const nBreaks = geom.ringBreakCount;
    const gapFraction = 0.14 + metrics.alignmentRiskProxy * 0.28;
    const period = (2 * Math.PI) / nBreaks;
    const arcAngle = period * (1 - Math.min(0.52, gapFraction));
    const stepsPerArc = 10;
    for (let k = 0; k < nBreaks; k += 1) {
      const start = -Math.PI / 2 + k * period;
      for (let s = 0; s < stepsPerArc; s += 1) {
        const a0 = start + (arcAngle * s) / stepsPerArc;
        const a1 = start + (arcAngle * (s + 1)) / stepsPerArc;
        doc.line(
          cx + Math.cos(a0) * rRing,
          cy + Math.sin(a0) * rRing,
          cx + Math.cos(a1) * rRing,
          cy + Math.sin(a1) * rRing,
        );
      }
    }
  }

  // Inner actor circles: count capped at 8, radius = strategic decisiveness
  if (metrics.drawnActorCircles === null) {
    doc.setFont("courier", "normal");
    doc.setFontSize(Math.max(4.5, 8.5 * scale * 2.1));
    doc.setTextColor(71, 85, 105);
    doc.text("n/a", cx, cy + 1, { align: "center" });
  } else {
    doc.setDrawColor(16, 42, 67);
    doc.setFillColor(16, 42, 67);
    doc.setLineWidth(Math.max(0.18, 0.7 * scale));
    if (metrics.strategicDecisiveness === null) {
      doc.setLineDashPattern([0.5, 0.5], 0);
    }
    for (const c of geom.circles) {
      const style = metrics.strategicDecisiveness === null ? "S" : "FD";
      doc.circle(x + c.cx * scale, y + c.cy * scale, c.r * scale, style);
    }
    doc.setLineDashPattern([], 0);
  }

  // Actor count label (top-right, exact printed count, * if capped)
  const actorText =
    metrics.frontierActorCount === null
      ? "-"
      : metrics.actorCountCapped
        ? `${metrics.frontierActorCount}*`
        : String(metrics.frontierActorCount);
  doc.setFont("courier", "bold");
  doc.setFontSize(Math.max(4.5, 7.2 * scale * 2.0));
  doc.setTextColor(16, 42, 67);
  doc.text(pdfSafe(actorText), x + 58 * scale, y + 10 * scale, { align: "right" });

  // Horizon bar below on fixed 1-50 yr scale
  const barX = x + 8 * scale;
  const barY = y + 59 * scale;
  const barMaxW = 48 * scale;
  const barH = Math.max(1.2, 5 * scale);
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.2);
  doc.rect(barX, barY, barMaxW, barH, "S");
  if (geom.horizonBarWidthFraction !== null) {
    doc.setFillColor(16, 42, 67);
    doc.rect(barX, barY, barMaxW * geom.horizonBarWidthFraction, barH, "F");
  } else {
    doc.setLineDashPattern([0.5, 0.6], 0);
    doc.line(barX + 0.6, barY + barH / 2, barX + barMaxW - 0.6, barY + barH / 2);
    doc.setLineDashPattern([], 0);
  }

  const horizonText =
    metrics.horizonYears === null
      ? "unavail."
      : `${Number.isInteger(metrics.horizonYears) ? metrics.horizonYears : metrics.horizonYears.toFixed(1)}y`;
  doc.setFont("courier", "normal");
  doc.setFontSize(Math.max(4.2, 6.6 * scale * 2.0));
  doc.setTextColor(51, 65, 85);
  doc.text(pdfSafe(horizonText), barX + barMaxW / 2, barY + barH + 2.4, { align: "center" });
}
