import type { MultiAsiComposition } from "../../types";
import type { PdfSectionCursor, PdfSectionHelpers } from "./trajectoryUncertaintyPdf";

function edgeStyle(relationType: string): {
  rgb: [number, number, number];
  dash: number[];
} {
  const key = relationType.toLowerCase();
  if (/(coop|alliance|merge|coord|synerg|share|federat)/.test(key)) {
    return { rgb: [7, 109, 112], dash: [] }; // solid teal
  }
  if (/(comp|conflict|advers|race|rival|decept|deter|hostil)/.test(key)) {
    return { rgb: [190, 18, 60], dash: [1.8, 1.2] }; // dashed rose
  }
  if (/(govern|oversight|regulat|contain|control|supervis)/.test(key)) {
    return { rgb: [16, 42, 67], dash: [3.2, 1.0] }; // long-dash navy
  }
  return { rgb: [71, 85, 105], dash: [] }; // slate
}

/**
 * Draws a deterministic vector directed graph for Section 14 (Multi-ASI Topology).
 */
export function drawMultiAsiTopologyDiagram(
  c: PdfSectionCursor,
  topology: MultiAsiComposition,
  helpers: PdfSectionHelpers,
): void {
  const actors = topology.asi_instances ?? [];
  if (actors.length === 0) return;

  const boxH = 74;
  helpers.ensureSpace(c, boxH + 12);
  const { doc, margin, contentWidth } = c;
  const { pdfSafe } = helpers;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.0);
  doc.setTextColor(15, 23, 42);
  doc.text(
    pdfSafe(
      `Figure 14A: Multi-ASI Directed Interaction Topology (${actors.length} actors, ${topology.interaction_edges.length} edges)`,
    ),
    margin,
    c.y,
  );
  c.y += 3.5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, c.y, contentWidth, boxH, 1.5, 1.5, "FD");

  const centerX = margin + contentWidth / 2;
  const centerY = c.y + 34;
  const rx = Math.min(contentWidth * 0.34, 58);
  const ry = 22;
  const nodeR = actors.length > 8 ? 4.2 : 5.5;

  const positions = new Map<string, { x: number; y: number }>();
  actors.forEach((actor, idx) => {
    const angle =
      actors.length === 1 ? -Math.PI / 2 : -Math.PI / 2 + (2 * Math.PI * idx) / actors.length;
    const x = actors.length === 1 ? centerX : centerX + Math.cos(angle) * rx;
    const y = actors.length === 1 ? centerY : centerY + Math.sin(angle) * ry;
    positions.set(actor.id, { x, y });
  });

  // Directed edges with arrowheads
  for (const edge of topology.interaction_edges) {
    const src = positions.get(edge.source_asi_id);
    const tgt = positions.get(edge.target_asi_id);
    if (!src || !tgt || edge.source_asi_id === edge.target_asi_id) continue;

    const dx = tgt.x - src.x;
    const dy = tgt.y - src.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) continue;
    const ux = dx / len;
    const uy = dy / len;

    const x1 = src.x + ux * (nodeR + 0.8);
    const y1 = src.y + uy * (nodeR + 0.8);
    const x2 = tgt.x - ux * (nodeR + 1.4);
    const y2 = tgt.y - uy * (nodeR + 1.4);

    const style = edgeStyle(edge.relation_type);
    const width = 0.25 + Math.max(0, Math.min(1, edge.coupling_strength ?? 0.5)) * 0.55;
    doc.setDrawColor(...style.rgb);
    doc.setFillColor(...style.rgb);
    doc.setLineWidth(width);
    doc.setLineDashPattern(style.dash, 0);
    doc.line(x1, y1, x2, y2);
    doc.setLineDashPattern([], 0);

    // Arrowhead
    const arrowLen = 2.0;
    const arrowW = 1.1;
    const ax1 = x2 - ux * arrowLen - uy * arrowW;
    const ay1 = y2 - uy * arrowLen + ux * arrowW;
    const ax2 = x2 - ux * arrowLen + uy * arrowW;
    const ay2 = y2 - uy * arrowLen - ux * arrowW;
    doc.triangle(x2, y2, ax1, ay1, ax2, ay2, "F");
  }

  // Actor nodes and codename labels
  actors.forEach((actor) => {
    const pos = positions.get(actor.id);
    if (!pos) return;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(16, 42, 67);
    doc.setLineWidth(0.5);
    doc.circle(pos.x, pos.y, nodeR, "FD");

    const label = pdfSafe(actor.codename.slice(0, 14));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(16, 42, 67);
    doc.text(label, pos.x, pos.y + 1.2, { align: "center" });

    if (actor.sponsor_name) {
      const sponsorY = pos.y >= centerY ? pos.y + nodeR + 3.2 : pos.y - nodeR - 1.6;
      doc.setFont("courier", "normal");
      doc.setFontSize(5.4);
      doc.setTextColor(71, 85, 105);
      doc.text(pdfSafe(actor.sponsor_name.slice(0, 16)), pos.x, sponsorY, { align: "center" });
    }
  });

  // Compact edge legend at bottom of diagram frame
  const legY = c.y + boxH - 4.0;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.0);

  doc.setDrawColor(7, 109, 112);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([], 0);
  doc.line(margin + 5, legY - 0.8, margin + 12, legY - 0.8);
  doc.setTextColor(51, 65, 85);
  doc.text("Cooperative", margin + 13.5, legY);

  doc.setDrawColor(190, 18, 60);
  doc.setLineDashPattern([1.6, 1.0], 0);
  doc.line(margin + 36, legY - 0.8, margin + 43, legY - 0.8);
  doc.setLineDashPattern([], 0);
  doc.text("Competitive / adversarial", margin + 44.5, legY);

  doc.setDrawColor(16, 42, 67);
  doc.setLineDashPattern([3.0, 0.9], 0);
  doc.line(margin + 80, legY - 0.8, margin + 87, legY - 0.8);
  doc.setLineDashPattern([], 0);
  doc.text("Governance / oversight", margin + 88.5, legY);

  doc.setTextColor(71, 85, 105);
  doc.text("Line width = coupling strength", margin + contentWidth - 4, legY, { align: "right" });

  c.y += boxH + 5;
}
