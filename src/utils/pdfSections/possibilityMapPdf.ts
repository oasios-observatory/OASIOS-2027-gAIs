import type { GenerationMethod, ScenarioItem } from "../../types";
import {
  buildMapProjector,
  computePossibilityMapLayout,
  POSSIBILITY_MAP_DISCLAIMER,
  POSSIBILITY_METHOD_META,
} from "../possibilityMap";
import type { PdfSectionCursor, PdfSectionHelpers } from "./trajectoryUncertaintyPdf";

const HEX_RGB: Record<GenerationMethod, [number, number, number]> = {
  evidence_based: [7, 109, 112],
  speculative: [71, 85, 105],
  genetic: [180, 83, 9],
  multi_asi: [16, 42, 67],
  controlled: [3, 105, 161],
};

function drawMarker(
  doc: PdfSectionCursor["doc"],
  method: GenerationMethod,
  cx: number,
  cy: number,
  r: number,
): void {
  const rgb = HEX_RGB[method];
  const shape = POSSIBILITY_METHOD_META[method].shape;
  doc.setFillColor(...rgb);
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.25);

  if (shape === "square") {
    doc.rect(cx - r, cy - r, r * 2, r * 2, "FD");
  } else if (shape === "triangle") {
    doc.triangle(cx, cy - r * 1.15, cx + r * 1.15, cy + r * 0.9, cx - r * 1.15, cy + r * 0.9, "FD");
  } else if (shape === "diamond") {
    doc.setLineWidth(0.2);
    doc.lines(
      [
        [r * 1.2, r * 1.2],
        [-r * 1.2, r * 1.2],
        [-r * 1.2, -r * 1.2],
      ],
      cx,
      cy - r * 1.2,
      [1, 1],
      "FD",
      true,
    );
  } else if (shape === "cross") {
    doc.setFillColor(...rgb);
    const w = r * 0.72;
    doc.rect(cx - w / 2, cy - r * 1.1, w, r * 2.2, "F");
    doc.rect(cx - r * 1.1, cy - w / 2, r * 2.2, w, "F");
  } else {
    doc.circle(cx, cy, r, "FD");
  }
}

/**
 * Draws the optional deterministic 2D Gower-MDS Possibility Map in vector PDF,
 * reusing the exact coordinates and disclaimer from the interactive workspace.
 */
export function drawPossibilityMapPdf(
  c: PdfSectionCursor,
  scenarios: ScenarioItem[],
  helpers: PdfSectionHelpers,
): void {
  const layout = computePossibilityMapLayout(scenarios);
  const { drawSectionHeading, drawExplanationBox, ensureSpace, pdfSafe } = helpers;

  drawSectionHeading(c, "Figure 3E", "Possibility Map (Deterministic 2D Gower-MDS)");

  if (layout.baseCount < 3) {
    drawExplanationBox(
      c,
      "Possibility Map Unavailable",
      `At least 3 non-controlled scenarios are needed to compute a 2D similarity layout. Currently ${layout.baseCount} non-controlled (${layout.controlledCount} controlled excluded from base layout).`,
    );
    return;
  }

  const boxH = 88;
  ensureSpace(c, boxH + 18);
  const { doc, margin, contentWidth } = c;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, c.y, contentWidth, boxH, 1.5, 1.5, "FD");

  const projector = buildMapProjector(layout.basePoints, contentWidth, boxH - 12, 10);
  const r = layout.baseCount > 250 ? 1.05 : 1.5;

  for (const pt of layout.basePoints) {
    const { cx, cy } = projector(pt.x, pt.y);
    drawMarker(doc, pt.generation_method, margin + cx, c.y + cy + 1, r);
  }

  // Stress readout & shape legend along bottom strip
  const legY = c.y + boxH - 4.2;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.2);
  let lx = margin + 4;
  const baseMethods: GenerationMethod[] = ["evidence_based", "speculative", "genetic", "multi_asi"];
  for (const m of baseMethods) {
    drawMarker(doc, m, lx + 1.4, legY - 0.9, 1.25);
    doc.setTextColor(51, 65, 85);
    const label = POSSIBILITY_METHOD_META[m].label;
    doc.text(pdfSafe(label), lx + 3.8, legY);
    lx += doc.getTextWidth(label) + 9;
  }

  doc.setFont("courier", "normal");
  doc.setFontSize(6.2);
  doc.setTextColor(71, 85, 105);
  const stressText =
    layout.stress === null ? "unavailable" : layout.stress.toFixed(4);
  doc.text(
    pdfSafe(
      `n=${layout.baseCount} base (${layout.controlledCount} controlled hidden) | Stress-1=${stressText}`,
    ),
    margin + contentWidth - 4,
    legY,
    { align: "right" },
  );

  c.y += boxH + 3.5;
  drawExplanationBox(c, "Similarity Map Note", POSSIBILITY_MAP_DISCLAIMER);
}
