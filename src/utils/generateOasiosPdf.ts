import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version.ts";
import { RESEARCH_LEGEND } from "./researchClasses";
import { EPISTEMIC_LEGEND_TEXT } from "./epistemicInterpretation";
import {drawAudience,type ResearchData} from "./pdfSections/audience.ts";
import {getParameterLabel,parameterMeta,formatParameterValue} from "./parameterLabels.ts";
import {resolveEffectiveSections,titles} from "./reportPresets.ts";
import {
  FICTIONAL_REPORT_NAMES_LABEL,
  applyFictionalNamesToScenarios,
} from "./reportFictionalNames.ts";
import { jsPDF } from "jspdf";
import type {
  CustomPhaseSpaceConfig,
  DiagnosticGateAssessment,
  NumericScenarioParameterKey,
} from "../types";
import {
  buildPhaseSpaceSizeScale,
  computePhaseSpaceLayout,
  describeCustomPhaseSpace,
  formatNumericValue,
  formatShortCategoryLabel,
} from "./phaseSpaceCatalog";
import {
  buildCrossMethodInsight,
  buildLimitationsGuide,
  buildObservatoryHealth,
  buildPhasedScenarioBriefings,
  computeTrajectoryUncertaintySummary,
  FIGURE_3A_X_AXIS,
  FIGURE_3A_Y_AXIS,
  formatOptimizerFormula,
  summarizeScenarioGeneratorModels,
  type CrossMethodInsight,
  type EnrichedScenarioItem,
  type ExemplarScenarioItem,
  type LimitationsGuide,
  type ObservatoryHealthAssessment,
  type PhasedScenarioBriefing,
  type ReportConfig,
  type ReportDataPayload,
  type ReportExplanations,
} from "./reportAnalytics";
import { drawTrajectoryAndUncertaintySection } from "./pdfSections/trajectoryUncertaintyPdf";
import { drawScenarioFingerprintPdf } from "./pdfSections/fingerprintPdf";


function pdfSafe(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, "--")
    .replace(/\u2013/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\u2194/g, "<->")
    .replace(/\u2208/g, "in")
    .replace(/\u2265/g, ">=")
    .replace(/\u2264/g, "<=")
    .replace(/\u0394/g, "Delta")
    .replace(/\u03C1/g, "rho")
    .replace(/\u2212/g, "-")
    .replace(/\u00D7/g, "x")
    .replace(/\u2022/g, "*")
    .replace(/\u00B7/g, "|")
    // jsPDF built-in Helvetica/Courier only support ISO-8859-1; non-Latin scripts require browser Print -> Save as PDF.
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ");
}

function mixRgb(
  base: [number, number, number],
  target: [number, number, number],
  t: number
): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  return [
    Math.round(base[0] + (target[0] - base[0]) * c),
    Math.round(base[1] + (target[1] - base[1]) * c),
    Math.round(base[2] + (target[2] - base[2]) * c),
  ];
}

interface PdfCursor {
  doc: jsPDF;
  y: number;
  pageWidth: number;
  pageHeight: number;
  margin: number;
  contentWidth: number;
  bottomLimit: number;
}

function createCursor(): PdfCursor {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  return {
    doc,
    y: 18,
    pageWidth,
    pageHeight,
    margin,
    contentWidth: pageWidth - margin * 2,
    bottomLimit: pageHeight - 18,
  };
}

function ensureSpace(c: PdfCursor, neededMm: number): void {
  if (c.y + neededMm > c.bottomLimit) {
    c.doc.addPage();
    c.y = 20;
  }
}

function formatReadableToken(value: string): string {
  return value.replace(/_/g, " ");
}

function splitCellWithUnderscores(
  doc: jsPDF,
  text: string,
  maxWidth: number
): string[] {
  const safe = pdfSafe(text);
  // Insert zero-width-like break spaces after underscores only for long snake_case identifiers
  const prepped = safe.replace(/([a-z0-9])_([a-z0-9])/gi, "$1_ $2");
  const lines = doc.splitTextToSize(prepped, maxWidth) as string[];
  return lines.map((line) => line.replace(/_ /g, "_").trimEnd());
}

function drawSectionHeading(
  c: PdfCursor,
  indexLabel: string,
  title: string,
  minFollowerMm = 36
): void {
  c.doc.setFont("helvetica", "bold");
  c.doc.setFontSize(12);
  const titleLines = c.doc.splitTextToSize(
    pdfSafe(title),
    c.contentWidth
  ) as string[];
  const headingHeight = 7 + titleLines.length * 5.0 + 5.5;
  ensureSpace(c, headingHeight + minFollowerMm);

  c.y += 2;
  c.doc.setFont("helvetica", "bold");
  c.doc.setFontSize(8.5);
  c.doc.setTextColor(79, 70, 229);
  c.doc.text(pdfSafe(indexLabel.toUpperCase()), c.margin, c.y);
  c.y += 5;

  c.doc.setFont("helvetica", "bold");
  c.doc.setFontSize(12);
  c.doc.setTextColor(15, 23, 42);
  c.doc.text(titleLines, c.margin, c.y);
  c.y += titleLines.length * 5.0 - 1.5;

  c.doc.setDrawColor(203, 213, 225);
  c.doc.setLineWidth(0.35);
  c.doc.line(c.margin, c.y, c.margin + c.contentWidth, c.y);
  c.y += 5;
}

function drawKpiRow(c: PdfCursor, items: Array<[string, string, string]>): void {
  const { doc, margin, contentWidth } = c;
  const gap = 3;
  const cardW = (contentWidth - gap * 3) / 4;
  ensureSpace(c, 22);

  items.forEach(([label, val, sub], idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, c.y, cardW, 19, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(label.toUpperCase()), x + 2.8, c.y + 5.0);

    doc.setFont("courier", "bold");
    doc.setFontSize(10.8);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(val), x + 2.8, c.y + 11.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    const subLines = doc.splitTextToSize(pdfSafe(sub), cardW - 5.2) as string[];
    doc.text(subLines[0] ?? "", x + 2.8, c.y + 16.5);
  });
  c.y += 23;
}

function drawExplanationBox(c: PdfCursor, label: string, body: string): void {
  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  const paragraphs = pdfSafe(body)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paragraphLines = paragraphs.map((p) =>
    doc.splitTextToSize(p, contentWidth - 10) as string[]
  );
  const totalLines = paragraphLines.reduce((acc, l) => acc + l.length, 0);
  const paraGap = 1.9;
  const boxHeight =
    9.5 +
    totalLines * 3.85 +
    Math.max(0, paragraphLines.length - 1) * paraGap;
  ensureSpace(c, boxHeight + 4);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, c.y, contentWidth, boxHeight, 1.5, 1.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.9);
  doc.setTextColor(51, 65, 85);
  doc.text(pdfSafe(label), margin + 4, c.y + 5.0);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  let textY = c.y + 9.4;
  paragraphLines.forEach((lines, idx) => {
    doc.text(lines, margin + 4, textY);
    textY += lines.length * 3.85 + (idx < paragraphLines.length - 1 ? paraGap : 0);
  });

  c.y += boxHeight + 5;
}

interface TableColumn {
  header: string;
  width: number;
  align?: "left" | "right";
  mono?: boolean;
}

interface DrawTableOptions {
  compact?: boolean;
  badgeColumn?: number;
  noUnderscoreBreak?: boolean;
}

function getBadgePalette(label: string): {
  bg: [number, number, number];
  fg: [number, number, number];
} {
  const lower = label.toLowerCase();
  if (lower.includes("insufficient") || lower.includes("empty")) {
    return { bg: [254, 243, 199], fg: [146, 64, 14] };
  }
  if (lower.includes("adequate") || lower.includes("triggered") || lower.includes("balanced")) {
    return { bg: [209, 250, 229], fg: [6, 95, 70] };
  }
  return { bg: [224, 231, 255], fg: [55, 48, 163] };
}

function drawTable(
  c: PdfCursor,
  caption: string,
  columns: TableColumn[],
  rows: string[][],
  options?: DrawTableOptions
): void {
  const { doc, margin, contentWidth } = c;
  const compact = Boolean(options?.compact);
  const badgeCol = options?.badgeColumn;
  const fontSize = compact ? 6.7 : 7.2;
  const lineStep = compact ? 2.95 : 3.5;
  const rowPadY = compact ? 1.5 : 2.4;
  const minRowH = compact ? 4.6 : 6.0;
  const headerH = compact ? 5.8 : 7.0;
  const textBaseline = compact ? 3.25 : 4.0;

  const wrappedRows = rows.map((row) => {
    const wrappedCells: string[][] = columns.map((col, idx) => {
      const isBadge = badgeCol === idx;
      doc.setFont(
        isBadge ? "helvetica" : col.mono ? "courier" : "helvetica",
        isBadge ? "bold" : "normal"
      );
      doc.setFontSize(isBadge ? Math.min(fontSize, 6.2) : fontSize);
      const cellStr = row[idx] ?? "";
      const availW = Math.max(8, col.width - (isBadge ? 5.0 : 3.6));
      return options?.noUnderscoreBreak
        ? (doc.splitTextToSize(pdfSafe(cellStr), availW) as string[])
        : splitCellWithUnderscores(doc, cellStr, availW);
    });
    const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
    const rowHeight = Math.max(minRowH, maxLines * lineStep + rowPadY);
    return { wrappedCells, rowHeight };
  });

  const firstRowH = wrappedRows[0]?.rowHeight ?? headerH;
  // Keep caption + header + at least the first data row together to prevent orphaned headers
  ensureSpace(c, (compact ? 10 : 12) + firstRowH);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(compact ? 8.8 : 9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(pdfSafe(caption), margin, c.y);
  c.y += compact ? 3.0 : 3.5;

  const drawHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(margin, c.y, contentWidth, headerH, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(compact ? 6.9 : 7.3);
    doc.setTextColor(51, 65, 85);

    let x = margin;
    for (const col of columns) {
      const textX = col.align === "right" ? x + col.width - 1.8 : x + 1.8;
      doc.text(pdfSafe(col.header), textX, c.y + (compact ? 4.0 : 4.7), {
        align: col.align ?? "left",
      });
      x += col.width;
    }
    c.y += headerH;
  };

  drawHeader();

  for (let rIdx = 0; rIdx < wrappedRows.length; rIdx += 1) {
    const { wrappedCells, rowHeight } = wrappedRows[rIdx];

    if (c.y + rowHeight > c.bottomLimit) {
      doc.addPage();
      c.y = 20;
      drawHeader();
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, c.y, contentWidth, rowHeight, "F");
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, c.y + rowHeight, margin + contentWidth, c.y + rowHeight);

    let x = margin;
    for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
      const col = columns[colIdx];
      const lines = wrappedCells[colIdx];
      if (badgeCol === colIdx && lines.length > 0) {
        const badgeText = lines[0];
        const rawLabel = rows[rIdx][colIdx] ?? badgeText;
        const pal = getBadgePalette(rawLabel);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(Math.min(fontSize, 6.2));
        const pillH = Math.max(3.8, lines.length * (lineStep - 0.35) + 1.4);
        const maxLineW = Math.max(...lines.map((ln) => doc.getTextWidth(ln)));
        const pillW = Math.min(col.width - 2.4, maxLineW + 3.6);
        const pillX =
          col.align === "right" ? x + col.width - pillW - 1.2 : x + 1.2;
        const pillY = c.y + (rowHeight - pillH) / 2;
        doc.setFillColor(pal.bg[0], pal.bg[1], pal.bg[2]);
        doc.roundedRect(pillX, pillY, pillW, pillH, 1.0, 1.0, "F");
        doc.setTextColor(pal.fg[0], pal.fg[1], pal.fg[2]);
        doc.text(lines, pillX + pillW / 2, pillY + 2.65, { align: "center" });
      } else {
        doc.setFont(col.mono ? "courier" : "helvetica", "normal");
        doc.setFontSize(fontSize);
        doc.setTextColor(15, 23, 42);
        const textX = col.align === "right" ? x + col.width - 1.8 : x + 1.8;
        doc.text(lines, textX, c.y + textBaseline, { align: col.align ?? "left" });
      }
      x += col.width;
    }

    c.y += rowHeight;
  }

  c.y += compact ? 2.4 : 4;
}

const SIGNAL_CLASS_RGB: Record<string, [number, number, number]> = {
  ai_capability: [79, 70, 229],
  alignment_and_safety: [5, 150, 105],
  compute_and_hardware: [2, 132, 199],
  governance_and_policy: [217, 119, 6],
  geopolitics_and_security: [220, 38, 38],
  economic_and_labor: [124, 58, 237],
  general_weak_signal: [100, 116, 139],
};

function drawFigure1ASignalChart(c: PdfCursor, data: ReportDataPayload): void {
  const items = data.signal_analysis.classifications;
  const chartHeight = Math.max(36, 18 + items.length * 10.2);
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Figure 1A: Signal Classification Distribution & Quality (n=${data.signal_analysis.summary.total_signals})`,
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  doc.setFillColor(79, 70, 229);
  doc.rect(margin + 5, c.y + 4.5, 3.5, 2.5, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text("Mean Relevance Score (0.00 - 1.00)", margin + 10, c.y + 6.7);

  doc.setFillColor(14, 165, 233);
  doc.rect(margin + 72, c.y + 4.5, 3.5, 2.5, "F");
  doc.text("Mean Confidence Score (0.00 - 1.00)", margin + 77, c.y + 6.7);

  const labelColWidth = 58;
  const barAreaX = margin + labelColWidth;
  const barAreaWidth = contentWidth - labelColWidth - 26;
  const startY = c.y + 13;

  doc.setDrawColor(241, 245, 249);
  doc.setLineWidth(0.25);
  for (const tick of [0, 0.25, 0.5, 0.75, 1.0]) {
    const gx = barAreaX + tick * barAreaWidth;
    doc.line(gx, startY - 2, gx, startY + items.length * 9.8 - 2);
  }

  items.forEach((item, idx) => {
    const rowY = startY + idx * 9.8;
    doc.setFont("courier", "bold");
    doc.setFontSize(7.0);
    doc.setTextColor(30, 41, 59);
    const clsLabel =
      item.is_residual || item.classification === "general_weak_signal"
        ? `${item.classification} (res.)`
        : item.classification;
    doc.text(pdfSafe(clsLabel), margin + 4, rowY + 3.0);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(`n=${item.count} (${item.share}%)`, margin + 4, rowY + 6.4);

    doc.setFillColor(241, 245, 249);
    doc.rect(barAreaX, rowY + 0.5, barAreaWidth, 2.8, "F");
    doc.rect(barAreaX, rowY + 4.0, barAreaWidth, 2.2, "F");

    doc.setFillColor(79, 70, 229);
    doc.rect(barAreaX, rowY + 0.5, Math.max(1, item.mean_relevance * barAreaWidth), 2.8, "F");

    doc.setFillColor(14, 165, 233);
    doc.rect(barAreaX, rowY + 4.0, Math.max(1, item.mean_confidence * barAreaWidth), 2.2, "F");

    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${item.mean_relevance.toFixed(2)} / ${item.mean_confidence.toFixed(2)}`,
      barAreaX + barAreaWidth + 3,
      rowY + 4.4
    );
  });

  c.y += chartHeight + 4;
}

function drawFigure1BQuadrantScatter(c: PdfCursor, data: ReportDataPayload): void {
  const points = data.signal_analysis.scatter_points;
  const exemplarIds = new Set(data.signal_analysis.exemplar_signals.map((e) => e.id));
  const chartHeight = 68;
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    "Figure 1B: Signal Relevance vs. Confidence Quadrant Scatter (Exemplars Ringed)",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  // Header strip legend above the plot grid so labels never collide with scatter points
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.rect(margin + 16, c.y + 3.8, 4.0, 2.8, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(67, 56, 202);
  doc.text("High-Impact Evidence Quadrant (Rel >= 0.50 & Conf >= 0.55)", margin + 21.5, c.y + 6.1);

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.circle(margin + contentWidth - 36, c.y + 5.2, 1.8, "S");
  doc.setFont("helvetica", "normal");
  doc.setTextColor(51, 65, 85);
  doc.text("Curated Exemplar", margin + contentWidth - 32.5, c.y + 6.1);

  const padL = 19;
  const padR = 8;
  const padT = 11;
  const padB = 12;
  const plotX = margin + padL;
  const plotY = c.y + padT;
  const plotW = contentWidth - padL - padR;
  const plotH = chartHeight - padT - padB;

  const xPos = (conf: number) => plotX + Math.max(0, Math.min(1, conf)) * plotW;
  const yPos = (rel: number) => plotY + (1 - Math.max(0, Math.min(1, rel))) * plotH;

  // High-impact quadrant tint
  doc.setFillColor(238, 242, 255);
  doc.rect(xPos(0.55), yPos(1.0), xPos(1.0) - xPos(0.55), yPos(0.5) - yPos(1.0), "F");

  // Grid & ticks
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.setFont("courier", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
    doc.line(plotX, yPos(t), plotX + plotW, yPos(t));
    doc.line(xPos(t), plotY, xPos(t), plotY + plotH);
    doc.text(t.toFixed(2), plotX - 2, yPos(t) + 1.2, { align: "right" });
    doc.text(t.toFixed(2), xPos(t), plotY + plotH + 4, { align: "center" });
  }

  // Threshold lines
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(xPos(0.55), plotY, xPos(0.55), plotY + plotH);
  doc.line(plotX, yPos(0.5), plotX + plotW, yPos(0.5));

  // Scatter points
  for (const pt of points) {
    const rgb = SIGNAL_CLASS_RGB[pt.classification] ?? [100, 116, 139];
    const px = xPos(pt.confidence_score);
    const py = yPos(pt.relevance_score);
    const isEx = exemplarIds.has(pt.id);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.circle(px, py, isEx ? 1.5 : 1.0, "F");
    if (isEx) {
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.circle(px, py, 2.3, "S");
    }
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.0);
  doc.setTextColor(71, 85, 105);
  doc.text("Relevance [0.00 - 1.00]", margin + 4.8, plotY + plotH / 2, {
    angle: 90,
    align: "center",
  });
  doc.text("Classifier Confidence [0.00 - 1.00]", plotX + plotW / 2, c.y + chartHeight - 2, {
    align: "center",
  });

  c.y += chartHeight + 4;
}

function drawFigure1CSourceTimelineChart(c: PdfCursor, data: ReportDataPayload): void {
  const sources = data.signal_analysis.source_breakdown.slice(0, 6);
  const timeline = data.signal_analysis.timeline;
  const chartHeight = 52;
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    "Figure 1C: Top Signal Sources & Temporal Publication Velocity",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  const halfW = (contentWidth - 8) / 2;
  const leftX = margin + 4;
  const rightX = margin + halfW + 6;

  // Left: Top Sources
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  doc.text("Top Contributing Sources", leftX, c.y + 6);

  const maxSrcCount = Math.max(1, ...sources.map((s) => s.count));
  sources.forEach((src, idx) => {
    const sy = c.y + 11 + idx * 6.5;
    const barX = leftX + 34;
    const barW = halfW - 50;
    doc.setFont("courier", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(src.source_name.slice(0, 20)), leftX, sy + 2.8);

    doc.setFillColor(241, 245, 249);
    doc.rect(barX, sy, barW, 3.2, "F");
    doc.setFillColor(79, 70, 229);
    doc.rect(barX, sy, Math.max(1.5, (src.count / maxSrcCount) * barW), 3.2, "F");

    doc.setFont("courier", "normal");
    doc.setFontSize(6.5);
    doc.text(`${src.count} (${src.mean_relevance.toFixed(2)})`, barX + barW + 2, sy + 2.7);
  });

  // Right: Temporal Velocity Bars
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  doc.text("Recent Signal Velocity (by Date)", rightX, c.y + 6);

  if (timeline.length > 0) {
    const plotW = halfW - 8;
    const plotH = 31;
    const baseY = c.y + 42;
    const maxDay = Math.max(1, ...timeline.map((t) => t.count));
    const step = plotW / timeline.length;
    const bw = Math.max(2, Math.min(7, step * 0.65));

    doc.setDrawColor(226, 232, 240);
    doc.line(rightX, baseY, rightX + plotW, baseY);

    timeline.forEach((pt, idx) => {
      const bx = rightX + idx * step + (step - bw) / 2;
      const bh = Math.max(1.5, (pt.count / maxDay) * plotH);
      doc.setFillColor(14, 165, 233);
      doc.rect(bx, baseY - bh, bw, bh, "F");
    });

    doc.setFont("courier", "normal");
    doc.setFontSize(6.3);
    doc.setTextColor(100, 116, 139);
    doc.text(timeline[0].date, rightX, c.y + 47);
    doc.text(
      timeline[timeline.length - 1].date,
      rightX + plotW,
      c.y + 47,
      { align: "right" }
    );
  }

  c.y += chartHeight + 4;
}

function drawFigure2ARadarChart(c: PdfCursor, data: ReportDataPayload): void {
  const dims = data.scenario_analysis.parameter_comparison.filter((r) => r.normalized);
  if (dims.length < 3) return;
  const chartHeight = 76;
  ensureSpace(c, chartHeight + 10);

  const multiAsiCount = data.scenario_analysis.multi_asi_count ?? 0;
  const hasMultiAsi = multiAsiCount > 0;
  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    hasMultiAsi
      ? "Figure 2A: 8-Dimension Ontology Radar Profile (Spec | Evid | Gen | Multi-ASI)"
      : "Figure 2A: 8-Dimension Ontology Radar Profile (Speculative | Evidence-Based | Genetic)",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  const cx = margin + 44;
  const cy = c.y + 40;
  const radius = 24;

  const pointAt = (idx: number, val: number) => {
    const angle = (Math.PI * 2 * idx) / dims.length - Math.PI / 2;
    const r = Math.max(0, Math.min(1, val)) * radius;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  };

  // Concentric rings
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  for (const lv of [0.25, 0.5, 0.75, 1.0]) {
    for (let i = 0; i < dims.length; i += 1) {
      const a = pointAt(i, lv);
      const b = pointAt((i + 1) % dims.length, lv);
      doc.line(a.x, a.y, b.x, b.y);
    }
  }

  // Spokes & Axis Labels
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.3);
  doc.setTextColor(71, 85, 105);
  dims.forEach((d, i) => {
    const outer = pointAt(i, 1.0);
    doc.setDrawColor(203, 213, 225);
    doc.line(cx, cy, outer.x, outer.y);
    const lp = pointAt(i, 1.24);
    const align =
      Math.abs(lp.x - cx) < 2 ? "center" : lp.x > cx ? "left" : "right";
    doc.text(pdfSafe(d.short_label ?? d.label), lp.x, lp.y + 1, { align });
  });

  const drawPoly = (
    active: boolean,
    rgb: [number, number, number],
    extractor: (d: (typeof dims)[number]) => number
  ) => {
    if (!active) return;
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
    doc.setLineWidth(0.65);
    const pts = dims.map((d, i) => pointAt(i, extractor(d)));
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      doc.line(a.x, a.y, b.x, b.y);
    }
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    for (const pt of pts) {
      doc.circle(pt.x, pt.y, 0.9, "F");
    }
  };

  drawPoly(
    data.scenario_analysis.speculative_count > 0,
    [71, 85, 105],
    (d) => d.speculative.mean
  );
  drawPoly(
    data.scenario_analysis.evidence_count > 0,
    [79, 70, 229],
    (d) => d.evidence_based.mean
  );
  drawPoly(
    data.scenario_analysis.genetic_count > 0,
    [217, 119, 6],
    (d) => d.genetic?.mean ?? 0
  );
  drawPoly(
    hasMultiAsi,
    [124, 58, 237],
    (d) => d.multi_asi?.mean ?? 0
  );

  // Right-side summary table + legend
  const tableX = margin + 90;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    hasMultiAsi
      ? `Spec(${data.scenario_analysis.speculative_count}) | Evid(${data.scenario_analysis.evidence_count}) | Gen(${data.scenario_analysis.genetic_count}) | Mul(${multiAsiCount})`
      : `Legend: Spec(n=${data.scenario_analysis.speculative_count}) | Evid(n=${data.scenario_analysis.evidence_count}) | Gen(n=${data.scenario_analysis.genetic_count})`,
    tableX,
    c.y + 7
  );

  const hasGen = data.scenario_analysis.genetic_count > 0;
  dims.forEach((d, idx) => {
    const ry = c.y + 14 + idx * 7.2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.7);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(d.short_label ?? d.label), tableX, ry);

    doc.setFont("courier", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `S=${d.speculative.mean.toFixed(2)} E=${d.evidence_based.mean.toFixed(2)} G=${
        hasGen ? (d.genetic?.mean ?? 0).toFixed(2) : "--"
      }${hasMultiAsi ? ` M=${(d.multi_asi?.mean ?? 0).toFixed(2)}` : ""}`,
      tableX + 29,
      ry
    );
  });

  c.y += chartHeight + 4;
}

function drawFigure2BComparativeChart(c: PdfCursor, data: ReportDataPayload): void {
  const rows = data.scenario_analysis.parameter_comparison.filter((r) => r.normalized);
  const geneticCount = data.scenario_analysis.genetic_count ?? 0;
  const multiAsiCount = data.scenario_analysis.multi_asi_count ?? 0;
  const hasMultiAsi = multiAsiCount > 0;
  const rowStep = hasMultiAsi ? 13.0 : 11.4;
  const chartHeight = 18 + rows.length * rowStep;
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    hasMultiAsi
      ? "Figure 2B: Speculative vs. Evidence vs. Genetic vs. Multi-ASI Means [0.00 - 1.00]"
      : "Figure 2B: Speculative vs. Evidence-Based vs. Genetic Normalized Means [0.00 - 1.00]",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  doc.setFillColor(99, 102, 241);
  doc.rect(margin + 5, c.y + 4.5, 3.5, 2.5, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.0);
  doc.setTextColor(71, 85, 105);
  doc.text(`Speculative (n=${data.scenario_analysis.speculative_count})`, margin + 10, c.y + 6.7);

  doc.setFillColor(16, 185, 129);
  doc.rect(margin + 46, c.y + 4.5, 3.5, 2.5, "F");
  doc.text(`Evidence (n=${data.scenario_analysis.evidence_count})`, margin + 51, c.y + 6.7);

  doc.setFillColor(217, 119, 6);
  doc.rect(margin + 88, c.y + 4.5, 3.5, 2.5, "F");
  doc.text(`Genetic (n=${geneticCount})`, margin + 93, c.y + 6.7);

  if (hasMultiAsi) {
    doc.setFillColor(124, 58, 237);
    doc.rect(margin + 126, c.y + 4.5, 3.5, 2.5, "F");
    doc.text(`Multi-ASI (n=${multiAsiCount})`, margin + 131, c.y + 6.7);
  }

  const labelColWidth = 50;
  const barAreaX = margin + labelColWidth;
  const barAreaWidth = contentWidth - labelColWidth - (hasMultiAsi ? 40 : 34);
  const startY = c.y + 13;

  doc.setDrawColor(241, 245, 249);
  doc.setLineWidth(0.25);
  for (const tick of [0, 0.25, 0.5, 0.75, 1.0]) {
    const gx = barAreaX + tick * barAreaWidth;
    doc.line(gx, startY - 2, gx, startY + rows.length * (rowStep - 0.4) - 2);
  }

  rows.forEach((row, idx) => {
    const rowY = startY + idx * (rowStep - 0.4);
    const genMean = row.genetic?.mean ?? 0;
    const multiMean = row.multi_asi?.mean ?? 0;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.1);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(row.label), margin + 4, rowY + (hasMultiAsi ? 6.0 : 5.2));

    const barH = hasMultiAsi ? 2.0 : 2.3;
    doc.setFillColor(241, 245, 249);
    doc.rect(barAreaX, rowY + 0.4, barAreaWidth, barH, "F");
    doc.rect(barAreaX, rowY + 3.0, barAreaWidth, barH, "F");
    doc.rect(barAreaX, rowY + 5.6, barAreaWidth, barH, "F");
    if (hasMultiAsi) {
      doc.rect(barAreaX, rowY + 8.2, barAreaWidth, barH, "F");
    }

    doc.setFillColor(99, 102, 241);
    doc.rect(barAreaX, rowY + 0.4, Math.max(0.8, row.speculative.mean * barAreaWidth), barH, "F");

    doc.setFillColor(16, 185, 129);
    doc.rect(barAreaX, rowY + 3.0, Math.max(0.8, row.evidence_based.mean * barAreaWidth), barH, "F");

    if (geneticCount > 0) {
      doc.setFillColor(217, 119, 6);
      doc.rect(barAreaX, rowY + 5.6, Math.max(0.8, genMean * barAreaWidth), barH, "F");
    }

    if (hasMultiAsi) {
      doc.setFillColor(124, 58, 237);
      doc.rect(barAreaX, rowY + 8.2, Math.max(0.8, multiMean * barAreaWidth), barH, "F");
    }

    doc.setFont("courier", "normal");
    doc.setFontSize(6.3);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${row.speculative.mean.toFixed(2)}|${row.evidence_based.mean.toFixed(2)}|${
        geneticCount > 0 ? genMean.toFixed(2) : "--"
      }${hasMultiAsi ? `|${multiMean.toFixed(2)}` : ""}`,
      barAreaX + barAreaWidth + 2,
      rowY + (hasMultiAsi ? 6.0 : 5.2)
    );
  });

  c.y += chartHeight + 4;
}

function drawFigure3APhaseSpaceScatter(
  c: PdfCursor,
  data: ReportDataPayload,
  exemplarScenarios: ExemplarScenarioItem[]
): void {
  const points = data.scenario_analysis.phase_space_points;
  const exemplarIds = new Set(exemplarScenarios.map((e) => e.id));
  const chartHeight = 64;
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Figure 3A: 2D Scenario Phase Space (${FIGURE_3A_X_AXIS} vs. ${FIGURE_3A_Y_AXIS}, n=${points.length})`,
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  // Legend
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.9);
  doc.setFillColor(71, 85, 105);
  doc.circle(margin + 18, c.y + 5.2, 1.2, "F");
  doc.setTextColor(71, 85, 105);
  doc.text("Speculative", margin + 21, c.y + 6);

  doc.setFillColor(79, 70, 229);
  doc.circle(margin + 46, c.y + 5.2, 1.2, "F");
  doc.text("Evidence-Based", margin + 49, c.y + 6);

  doc.setFillColor(217, 119, 6);
  doc.circle(margin + 80, c.y + 5.2, 1.2, "F");
  doc.text("Genetic", margin + 83, c.y + 6);

  doc.setFillColor(124, 58, 237);
  doc.circle(margin + 102, c.y + 5.2, 1.2, "F");
  doc.text("Multi-ASI", margin + 105, c.y + 6);

  doc.setDrawColor(15, 23, 42);
  doc.circle(margin + 128, c.y + 5.2, 1.8, "S");
  doc.text("Exemplar Scenario", margin + 132, c.y + 6);

  const hasControlled = points.some((p) => p.generation_method === "controlled");
  if (hasControlled) {
    doc.setFillColor(13, 148, 136);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    const lx = margin + 157;
    const ly = c.y + 5.2;
    doc.lines([[1.4, 1.4], [-1.4, 1.4], [-1.4, -1.4]], lx, ly - 1.4, [1, 1], "FD", true);
    doc.text("Controlled", lx + 3, c.y + 6);
  }

  const padL = 19;
  const padR = 8;
  const padT = 10;
  const padB = 12;
  const plotX = margin + padL;
  const plotY = c.y + padT;
  const plotW = contentWidth - padL - padR;
  const plotH = chartHeight - padT - padB;

  const xPos = (v: number) => plotX + Math.max(0, Math.min(1, v)) * plotW;
  const yPos = (v: number) => plotY + (1 - Math.max(0, Math.min(1, v))) * plotH;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.setFont("courier", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
    doc.line(plotX, yPos(t), plotX + plotW, yPos(t));
    doc.line(xPos(t), plotY, xPos(t), plotY + plotH);
    doc.text(t.toFixed(2), plotX - 2, yPos(t) + 1.2, { align: "right" });
    doc.text(t.toFixed(2), xPos(t), plotY + plotH + 4, { align: "center" });
  }

  // Draw dashed interpolation sweep polylines beneath markers
  if (hasControlled) {
    const groups = new Map<string, Array<{ x: number; y: number; step: number }>>();
    for (const pt of points) {
      if (pt.generation_method !== "controlled") continue;
      const meta = pt.controlled_metadata;
      if (!meta || meta.configuration_mode !== "interpolation_sweep" || !meta.interpolation) {
        continue;
      }
      const key = `${pt.experiment_name}::${meta.interpolation.anchor_a_id}::${meta.interpolation.anchor_b_id}`;
      const list = groups.get(key) ?? [];
      list.push({
        x: xPos(pt.alignment_maturity),
        y: yPos(pt.deception_risk),
        step: meta.interpolation.step_index,
      });
      groups.set(key, list);
    }
    doc.setDrawColor(15, 118, 110);
    doc.setLineWidth(0.45);
    doc.setLineDashPattern([1.5, 1.0], 0);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const ordered = list.sort((a, b) => a.step - b.step);
      for (let i = 1; i < ordered.length; i += 1) {
        doc.line(ordered[i - 1].x, ordered[i - 1].y, ordered[i].x, ordered[i].y);
      }
    }
    doc.setLineDashPattern([], 0);
  }

  for (const pt of points) {
    const px = xPos(pt.alignment_maturity);
    const py = yPos(pt.deception_risk);
    const isEx = exemplarIds.has(pt.id);
    if (pt.generation_method === "controlled") {
      doc.setFillColor(13, 148, 136);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.3);
      const d = isEx ? 2.1 : 1.65;
      doc.lines([[d, d], [-d, d], [-d, -d]], px, py - d, [1, 1], "FD", true);
      continue;
    }
    if (pt.generation_method === "evidence_based") {
      doc.setFillColor(79, 70, 229);
    } else if (pt.generation_method === "genetic") {
      doc.setFillColor(217, 119, 6);
    } else if (pt.generation_method === "multi_asi") {
      doc.setFillColor(124, 58, 237);
    } else {
      doc.setFillColor(71, 85, 105);
    }
    doc.circle(px, py, isEx ? 1.6 : 1.0, "F");
    if (isEx) {
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.circle(px, py, 2.4, "S");
    }
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.9);
  doc.setTextColor(71, 85, 105);
  doc.text(`${FIGURE_3A_Y_AXIS} [0.00 - 1.00]`, margin + 4.8, plotY + plotH / 2, {
    angle: 90,
    align: "center",
  });
  doc.text(`${FIGURE_3A_X_AXIS} [0.00 - 1.00]`, plotX + plotW / 2, c.y + chartHeight - 2, {
    align: "center",
  });

  c.y += chartHeight + 4;
}

function drawFigure3DCustomPhaseSpace(
  c: PdfCursor,
  data: ReportDataPayload,
  config: ReportConfig,
  customConfig: CustomPhaseSpaceConfig,
  exemplarScenarios: ExemplarScenarioItem[]
): void {
  const allPoints = data.scenario_analysis.phase_space_points;
  const points =
    config.methodFilter === "all"
      ? allPoints
      : allPoints.filter((p) => p.generation_method === config.methodFilter);
  if (points.length === 0) return;

  const layout = computePhaseSpaceLayout(points, customConfig.xKey, customConfig.yKey);
  const sizeScale = buildPhaseSpaceSizeScale(points, customConfig.sizeKey);
  const summary = describeCustomPhaseSpace(customConfig, points);
  const exemplarIds = new Set(exemplarScenarios.map((e) => e.id));

  const chartHeight = layout.mode === "categorical_grid" ? 78 : 68;
  ensureSpace(c, chartHeight + 24);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    pdfSafe(`Figure 3D: Custom Scenario Phase Space (${summary.headline}, n=${points.length})`),
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  // Method Legend row
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setFillColor(71, 85, 105);
  doc.circle(margin + 6, c.y + 5.0, 1.1, "F");
  doc.setTextColor(71, 85, 105);
  doc.text("Spec.", margin + 8.5, c.y + 5.8);

  doc.setFillColor(79, 70, 229);
  doc.circle(margin + 21, c.y + 5.0, 1.1, "F");
  doc.text("Evid.", margin + 23.5, c.y + 5.8);

  doc.setFillColor(217, 119, 6);
  doc.circle(margin + 36, c.y + 5.0, 1.1, "F");
  doc.text("Gen.", margin + 38.5, c.y + 5.8);

  doc.setFillColor(124, 58, 237);
  doc.circle(margin + 50, c.y + 5.0, 1.1, "F");
  doc.text("Multi", margin + 52.5, c.y + 5.8);

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);
  doc.circle(margin + 65, c.y + 5.0, 1.5, "S");
  doc.text("Exemplar", margin + 67.8, c.y + 5.8);

  const hasControlled3D = points.some((p) => p.generation_method === "controlled");
  if (hasControlled3D) {
    doc.setFillColor(13, 148, 136);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    doc.lines([[1.3, 1.3], [-1.3, 1.3], [-1.3, -1.3]], margin + 84, c.y + 3.7, [1, 1], "FD", true);
    doc.text("Ctrl", margin + 86.5, c.y + 5.8);
  }

  if (sizeScale.enabled && sizeScale.meta) {
    const k = sizeScale.key as NumericScenarioParameterKey;
    const sizeNote = pdfSafe(
      `Size=${sizeScale.meta.shortLabel}: ${formatNumericValue(k, sizeScale.min)} .. ${formatNumericValue(k, sizeScale.max)}`
    );
    doc.setFont("courier", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(71, 85, 105);
    doc.text(sizeNote, margin + contentWidth - 4, c.y + 5.8, { align: "right" });
  }

  const isXCat = layout.xMeta.kind === "categorical";
  const isYCat = layout.yMeta.kind === "categorical";
  const padL = isYCat ? 31 : 16;
  const padR = 7;
  const padT = 10;
  const padB = isXCat ? 15 : 11.5;
  const plotX = margin + padL;
  const plotY = c.y + padT;
  const plotW = contentWidth - padL - padR;
  const plotH = chartHeight - padT - padB;

  const toPdfX = (xNorm: number) =>
    plotX + Math.max(0, Math.min(1, xNorm)) * plotW;
  const toPdfY = (yNorm: number) =>
    plotY + (1 - Math.max(0, Math.min(1, yNorm))) * plotH;

  const nx = Math.max(1, layout.xCategories.length);
  const ny = Math.max(1, layout.yCategories.length);

  // Grid or Category Cells
  if (layout.mode === "categorical_grid") {
    for (let yi = 0; yi < ny; yi += 1) {
      for (let xi = 0; xi < nx; xi += 1) {
        const cellX = plotX + (xi / nx) * plotW;
        const cellY = plotY + (1 - (yi + 1) / ny) * plotH;
        const cellW = plotW / nx;
        const cellH = plotH / ny;
        const count = layout.cellCounts.get(`${xi}:${yi}`) ?? 0;
        if ((xi + yi) % 2 === 0) {
          doc.setFillColor(248, 250, 252);
        } else {
          doc.setFillColor(255, 255, 255);
        }
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.rect(cellX, cellY, cellW, cellH, "FD");
        doc.setFont("courier", "normal");
        doc.setFontSize(5.8);
        doc.setTextColor(count > 0 ? 100 : 180, count > 0 ? 116 : 192, count > 0 ? 139 : 204);
        doc.text(`n=${count}`, cellX + cellW - 1.2, cellY + 3.1, { align: "right" });
      }
    }
  } else if (layout.mode === "mixed_x_cat") {
    for (let xi = 0; xi < nx; xi += 1) {
      const bandX = plotX + (xi / nx) * plotW;
      const bandW = plotW / nx;
      doc.setFillColor(xi % 2 === 0 ? 248 : 255, xi % 2 === 0 ? 250 : 255, xi % 2 === 0 ? 252 : 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.rect(bandX, plotY, bandW, plotH, "FD");
    }
  } else if (layout.mode === "mixed_y_cat") {
    for (let yi = 0; yi < ny; yi += 1) {
      const bandY = plotY + (1 - (yi + 1) / ny) * plotH;
      const bandH = plotH / ny;
      doc.setFillColor(yi % 2 === 0 ? 248 : 255, yi % 2 === 0 ? 250 : 255, yi % 2 === 0 ? 252 : 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.rect(plotX, bandY, plotW, bandH, "FD");
    }
  }

  // Numeric grid lines & labels
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.setFont("courier", "normal");
  doc.setFontSize(6.2);
  doc.setTextColor(100, 116, 139);

  if (!isYCat) {
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const val = layout.yDomain[0] + f * (layout.yDomain[1] - layout.yDomain[0]);
      const py = toPdfY(f);
      doc.line(plotX, py, plotX + plotW, py);
      const lbl =
        customConfig.yKey === "horizon_years" ||
        customConfig.yKey === "frontier_actor_count"
          ? String(Math.round(val))
          : customConfig.yKey === "productivity_multiplier"
            ? `${val.toFixed(1)}x`
            : val.toFixed(2);
      doc.text(lbl, plotX - 1.5, py + 1.0, { align: "right" });
    }
  } else {
    layout.yCategories.forEach((yCat, yi) => {
      const py = toPdfY((yi + 0.5) / ny);
      doc.text(pdfSafe(formatShortCategoryLabel(yCat)), plotX - 1.5, py + 1.0, {
        align: "right",
      });
    });
  }

  if (!isXCat) {
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const val = layout.xDomain[0] + f * (layout.xDomain[1] - layout.xDomain[0]);
      const px = toPdfX(f);
      doc.line(px, plotY, px, plotY + plotH);
      const lbl =
        customConfig.xKey === "horizon_years" ||
        customConfig.xKey === "frontier_actor_count"
          ? String(Math.round(val))
          : customConfig.xKey === "productivity_multiplier"
            ? `${val.toFixed(1)}x`
            : val.toFixed(2);
      doc.text(lbl, px, plotY + plotH + 3.6, { align: "center" });
    }
  } else {
    layout.xCategories.forEach((xCat, xi) => {
      const px = toPdfX((xi + 0.5) / nx);
      const lbl = pdfSafe(formatShortCategoryLabel(xCat));
      const parts = doc.splitTextToSize(lbl, plotW / nx - 2) as string[];
      parts.slice(0, 2).forEach((ln, li) => {
        doc.text(ln, px, plotY + plotH + 3.4 + li * 2.8, { align: "center" });
      });
    });
  }

  // Draw dots largest-first so small bubbles remain visible
  const sortedPositioned = [...layout.positioned].sort((a, b) => {
    const rA = sizeScale.enabled ? sizeScale.radiusFor(a.point, 0.85, 2.55) : 1.15;
    const rB = sizeScale.enabled ? sizeScale.radiusFor(b.point, 0.85, 2.55) : 1.15;
    return rB - rA;
  });

  // Draw dashed interpolation sweep polylines beneath markers
  if (hasControlled3D) {
    const groups = new Map<string, Array<{ x: number; y: number; step: number }>>();
    for (const { point: pt, xNorm, yNorm } of layout.positioned) {
      if (pt.generation_method !== "controlled") continue;
      const meta = pt.controlled_metadata;
      if (!meta || meta.configuration_mode !== "interpolation_sweep" || !meta.interpolation) {
        continue;
      }
      const key = `${pt.experiment_name}::${meta.interpolation.anchor_a_id}::${meta.interpolation.anchor_b_id}`;
      const list = groups.get(key) ?? [];
      list.push({ x: toPdfX(xNorm), y: toPdfY(yNorm), step: meta.interpolation.step_index });
      groups.set(key, list);
    }
    doc.setDrawColor(15, 118, 110);
    doc.setLineWidth(0.45);
    doc.setLineDashPattern([1.5, 1.0], 0);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const ordered = list.sort((a, b) => a.step - b.step);
      for (let i = 1; i < ordered.length; i += 1) {
        doc.line(ordered[i - 1].x, ordered[i - 1].y, ordered[i].x, ordered[i].y);
      }
    }
    doc.setLineDashPattern([], 0);
  }

  for (const { point: pt, xNorm, yNorm } of sortedPositioned) {
    const px = toPdfX(xNorm);
    const py = toPdfY(yNorm);
    const isEx = exemplarIds.has(pt.id);
    const radius = sizeScale.enabled
      ? sizeScale.radiusFor(pt, 0.85, 2.55)
      : isEx
        ? 1.55
        : 1.05;
    if (pt.generation_method === "controlled") {
      doc.setFillColor(13, 148, 136);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.3);
      const d = radius + 0.55;
      doc.lines([[d, d], [-d, d], [-d, -d]], px, py - d, [1, 1], "FD", true);
      continue;
    }
    if (pt.generation_method === "evidence_based") {
      doc.setFillColor(79, 70, 229);
    } else if (pt.generation_method === "genetic") {
      doc.setFillColor(217, 119, 6);
    } else if (pt.generation_method === "multi_asi") {
      doc.setFillColor(124, 58, 237);
    } else {
      doc.setFillColor(71, 85, 105);
    }
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.2);
    doc.circle(px, py, radius, "FD");
    if (isEx) {
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.32);
      doc.circle(px, py, radius + 0.55, "S");
    }
  }

  // Axis Title footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    pdfSafe(
      `X: ${layout.xMeta.label}  |  Y: ${layout.yMeta.label}`
    ),
    plotX + plotW / 2,
    c.y + chartHeight - 2.0,
    { align: "center" }
  );

  c.y += chartHeight + 3.5;
  drawExplanationBox(c, "Custom Projection Notes (Figure 3D)", summary.caption);
}

function drawFigure3BAndCRegimes(c: PdfCursor, data: ReportDataPayload): void {
  const tags = data.scenario_analysis.regime_tags.slice(0, 10);
  const modes = data.scenario_analysis.emergence_modes.slice(0, 5);
  const speeds = data.scenario_analysis.takeoff_speeds.slice(0, 5);
  // Stack Emergence Modes and Takeoff Speeds vertically so long category names never truncate
  const blockH = 22 + modes.length * 7.2 + speeds.length * 7.2;
  ensureSpace(c, blockH + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text("Figure 3B: Emergence Mode & Takeoff Speed Distributions", margin, c.y);
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, blockH, 1.5, 1.5, "FD");

  const labelColW = 66;
  const barX = margin + labelColW;
  const barW = contentWidth - labelColW - 26;

  const drawStackedGroup = (
    title: string,
    items: typeof modes,
    startY: number
  ): number => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(title, margin + 4, startY);

    const maxT = Math.max(1, ...items.map((m) => m.total));
    items.forEach((m, idx) => {
      const y = startY + 3.2 + idx * 7.0;
      doc.setFont("courier", "normal");
      doc.setFontSize(7.0);
      doc.setTextColor(30, 41, 59);
      doc.text(pdfSafe(m.category), margin + 4, y + 2.9);

      doc.setFillColor(241, 245, 249);
      doc.rect(barX, y, barW, 3.6, "F");

      const sw = (m.speculative / maxT) * barW;
      const ew = (m.evidence_based / maxT) * barW;
      const gw = (m.genetic / maxT) * barW;
      const mw = ((m.multi_asi ?? 0) / maxT) * barW;
      if (sw > 0) {
        doc.setFillColor(99, 102, 241);
        doc.rect(barX, y, sw, 3.6, "F");
      }
      if (ew > 0) {
        doc.setFillColor(16, 185, 129);
        doc.rect(barX + sw, y, ew, 3.6, "F");
      }
      if (gw > 0) {
        doc.setFillColor(217, 119, 6);
        doc.rect(barX + sw + ew, y, gw, 3.6, "F");
      }
      if (mw > 0) {
        doc.setFillColor(124, 58, 237);
        doc.rect(barX + sw + ew + gw, y, mw, 3.6, "F");
      }
      doc.setFont("courier", "normal");
      doc.setFontSize(6.9);
      doc.setTextColor(15, 23, 42);
      doc.text(`${m.total} (${m.share}%)`, barX + barW + 3, y + 2.9);
    });
    return startY + 6.5 + items.length * 7.0;
  };

  const nextY = drawStackedGroup("Emergence Modes", modes, c.y + 6.5);
  drawStackedGroup("Takeoff Speeds", speeds, nextY + 2.5);

  c.y += blockH + 4;

  // Figure 3C Regime Tags
  const chartHeight = Math.max(34, 18 + tags.length * 8.0);
  ensureSpace(c, chartHeight + 10);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text("Figure 3C: Analytical Regime Tag Prevalence by Generation Method", margin, c.y);
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  doc.setFillColor(99, 102, 241);
  doc.rect(margin + 5, c.y + 4.5, 3.5, 2.5, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text("Speculative", margin + 10, c.y + 6.7);

  doc.setFillColor(16, 185, 129);
  doc.rect(margin + 42, c.y + 4.5, 3.5, 2.5, "F");
  doc.text("Evidence-Based", margin + 47, c.y + 6.7);

  doc.setFillColor(217, 119, 6);
  doc.rect(margin + 86, c.y + 4.5, 3.5, 2.5, "F");
  doc.text("Genetic", margin + 91, c.y + 6.7);

  doc.setFillColor(124, 58, 237);
  doc.rect(margin + 114, c.y + 4.5, 3.5, 2.5, "F");
  doc.text("Multi-ASI", margin + 119, c.y + 6.7);

  const labelColWidth = 66;
  const barAreaX = margin + labelColWidth;
  const barAreaWidth = contentWidth - labelColWidth - 26;
  const maxCount = Math.max(1, ...tags.map((t) => t.count));
  const startY = c.y + 12.5;

  tags.forEach((tag, idx) => {
    const rowY = startY + idx * 7.8;
    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(tag.tag), margin + 4, rowY + 3.6);

    doc.setFillColor(241, 245, 249);
    doc.rect(barAreaX, rowY + 0.8, barAreaWidth, 3.8, "F");

    const specW = (tag.speculative_count / maxCount) * barAreaWidth;
    const evW = (tag.evidence_count / maxCount) * barAreaWidth;
    const genW = ((tag.genetic_count ?? 0) / maxCount) * barAreaWidth;
    const maW = ((tag.multi_asi_count ?? 0) / maxCount) * barAreaWidth;

    if (specW > 0) {
      doc.setFillColor(99, 102, 241);
      doc.rect(barAreaX, rowY + 0.8, specW, 3.8, "F");
    }
    if (evW > 0) {
      doc.setFillColor(16, 185, 129);
      doc.rect(barAreaX + specW, rowY + 0.8, evW, 3.8, "F");
    }
    if (genW > 0) {
      doc.setFillColor(217, 119, 6);
      doc.rect(barAreaX + specW + evW, rowY + 0.8, genW, 3.8, "F");
    }
    if (maW > 0) {
      doc.setFillColor(124, 58, 237);
      doc.rect(barAreaX + specW + evW + genW, rowY + 0.8, maW, 3.8, "F");
    }

    doc.setFont("courier", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(15, 23, 42);
    doc.text(`${tag.count} (${tag.share}%)`, barAreaX + barAreaWidth + 3, rowY + 3.6);
  });

  c.y += chartHeight + 4;
}

const MATRIX_SHORT_LABELS: Record<string, string> = {
  "Horizon (yrs)": "Horizon",
  Decisiveness: "Decisiv.",
  "RSI Rate": "RSI Rate",
  Alignment: "Align.",
  Deception: "Decept.",
  "Race Intensity": "Race",
  Enforcement: "Enforce.",
  Productivity: "Product.",
};

function matrixAxisLabel(shortLabel: string): string {
  return MATRIX_SHORT_LABELS[shortLabel] ?? shortLabel;
}

function compactDimensionName(label: string): string {
  return label
    .replace("Strategic Decisiveness", "Strategic Decisiveness")
    .replace("Recursive Self-Improvement", "Recursive Self-Impr.")
    .replace("Geopolitical Race Intensity", "Race Intensity")
    .replace("Governance Enforcement", "Gov. Enforcement")
    .replace("Productivity Multiplier", "Productivity Mult.")
    .replace("Human Agency Preservation", "Human Agency");
}

function drawFigure4ACorrelationHeatmap(c: PdfCursor, data: ReportDataPayload): void {
  const { dimensions, values, top_pairs } = data.scenario_analysis.correlation_matrix;
  if (dimensions.length === 0) return;

  const mats = data.scenario_analysis.correlation_matrices;
  const withinSummaryParts = [
    mats?.speculative?.top_pairs?.[0]
      ? `Spec top: ${compactDimensionName(mats.speculative.top_pairs[0].dim_a)} x ${compactDimensionName(mats.speculative.top_pairs[0].dim_b)} (r=${mats.speculative.top_pairs[0].r.toFixed(2)})`
      : null,
    mats?.evidence_based?.top_pairs?.[0]
      ? `Evid top: ${compactDimensionName(mats.evidence_based.top_pairs[0].dim_a)} x ${compactDimensionName(mats.evidence_based.top_pairs[0].dim_b)} (r=${mats.evidence_based.top_pairs[0].r.toFixed(2)})`
      : null,
    mats?.genetic?.top_pairs?.[0]
      ? `Gen top: ${compactDimensionName(mats.genetic.top_pairs[0].dim_a)} x ${compactDimensionName(mats.genetic.top_pairs[0].dim_b)} (r=${mats.genetic.top_pairs[0].r.toFixed(2)})`
      : null,
    mats?.multi_asi?.top_pairs?.[0]
      ? `Multi-ASI top: ${compactDimensionName(mats.multi_asi.top_pairs[0].dim_a)} x ${compactDimensionName(mats.multi_asi.top_pairs[0].dim_b)} (r=${mats.multi_asi.top_pairs[0].r.toFixed(2)})`
      : null,
  ].filter(Boolean);

  const labelW = 20;
  const cellW = 11.4;
  const cellH = 7.2;

  const { doc, margin, contentWidth } = c;
  const gridXOffset = 4 + labelW;
  const pairsXOffset = gridXOffset + dimensions.length * cellW + 4.5;
  const pairsW = contentWidth - pairsXOffset - 3.5;

  const preppedPairs = top_pairs.slice(0, 5).map((p) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    const pairLabel = `${compactDimensionName(p.dim_a)} x ${compactDimensionName(p.dim_b)}`;
    const wrappedLabel = (doc.splitTextToSize(pdfSafe(pairLabel), pairsW) as string[]).slice(0, 2);
    doc.setFont("courier", "bold");
    doc.setFontSize(6.5);
    const rhoPart =
      typeof p.rho === "number"
        ? ` rho=${p.rho >= 0 ? "+" : ""}${p.rho.toFixed(2)}`
        : "";
    const statWrapped = doc.splitTextToSize(
      pdfSafe(`r=${p.r >= 0 ? "+" : ""}${p.r.toFixed(2)}${rhoPart}`),
      pairsW
    ) as string[];
    return { p, wrappedLabel, statWrapped };
  });

  const pairsContentHeight = preppedPairs.reduce(
    (sum, item) => sum + item.wrappedLabel.length * 3.0 + item.statWrapped.length * 2.9 + 1.4,
    13.5
  );
  const gridContentHeight = 13 + dimensions.length * cellH;
  const bodyBottomOffset = Math.max(gridContentHeight + 2.5, pairsContentHeight + 2.0);

  let wrappedWithin: string[] = [];
  if (withinSummaryParts.length > 0) {
    const withinLine = `Within-Method Peak Correlations: ${withinSummaryParts.join(" | ")}`;
    doc.setFont("courier", "normal");
    doc.setFontSize(6.3);
    wrappedWithin = doc.splitTextToSize(pdfSafe(withinLine), contentWidth - 8) as string[];
  }
  const withinHeight = wrappedWithin.length > 0 ? wrappedWithin.length * 3.1 + 3.5 : 0;
  const chartHeight = Math.max(84, bodyBottomOffset + withinHeight + 2.0);
  ensureSpace(c, chartHeight + 10);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    "Figure 4A: 8x8 Generated Parameter Correlation Matrix (Generator Constraints)",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  const gridX = margin + gridXOffset;
  const gridY = c.y + 13;

  // Column headers
  doc.setFont("courier", "bold");
  doc.setFontSize(5.6);
  doc.setTextColor(51, 65, 85);
  dimensions.forEach((d, j) => {
    doc.text(
      pdfSafe(matrixAxisLabel(d.short_label)),
      gridX + j * cellW + cellW / 2,
      gridY - 2.2,
      {
        align: "center",
      }
    );
  });

  // Matrix rows
  dimensions.forEach((rowDim, i) => {
    const ry = gridY + i * cellH;
    doc.setFont("courier", "bold");
    doc.setFontSize(5.8);
    doc.setTextColor(51, 65, 85);
    doc.text(
      pdfSafe(matrixAxisLabel(rowDim.short_label)),
      margin + 4,
      ry + 4.7
    );

    dimensions.forEach((_colDim, j) => {
      const r = values[i]?.[j] ?? 0;
      const isDiag = i === j;
      const cx = gridX + j * cellW;

      if (isDiag) {
        doc.setFillColor(241, 245, 249);
      } else if (r >= 0) {
        const rgb = mixRgb([255, 255, 255], [79, 70, 229], Math.min(0.8, Math.abs(r) * 0.8));
        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      } else {
        const rgb = mixRgb([255, 255, 255], [225, 29, 72], Math.min(0.8, Math.abs(r) * 0.8));
        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      }

      doc.setDrawColor(255, 255, 255);
      doc.rect(cx, ry, cellW, cellH, "FD");

      doc.setFont("courier", "normal");
      doc.setFontSize(5.8);
      if (isDiag || Math.abs(r) < 0.45) {
        doc.setTextColor(15, 23, 42);
      } else {
        doc.setTextColor(255, 255, 255);
      }
      doc.text(r.toFixed(2), cx + cellW / 2, ry + 4.7, { align: "center" });
    });
  });

  // Top Generated Pairs column on right
  const pairsX = margin + pairsXOffset;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.setTextColor(15, 23, 42);
  doc.text("Top Generated Pairs (Pooled)", pairsX, c.y + 8);

  let py = c.y + 13.5;
  for (const { p, wrappedLabel, statWrapped } of preppedPairs) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    doc.setTextColor(51, 65, 85);
    doc.text(wrappedLabel, pairsX, py);
    const offset = wrappedLabel.length * 3.0;
    doc.setFont("courier", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(p.r >= 0 ? 67 : 190, p.r >= 0 ? 56 : 18, p.r >= 0 ? 202 : 60);
    doc.text(statWrapped, pairsX, py + offset);
    py += offset + statWrapped.length * 2.9 + 1.4;
  }

  if (wrappedWithin.length > 0) {
    doc.setFont("courier", "normal");
    doc.setFontSize(6.3);
    doc.setTextColor(71, 85, 105);
    doc.text(wrappedWithin, margin + 4, c.y + bodyBottomOffset + 2.5);
  }

  c.y += chartHeight + 4;
}

function drawFigure4BProvenanceImpact(c: PdfCursor, data: ReportDataPayload): void {
  const items = data.scenario_analysis.provenance_impact;
  const conc = data.scenario_analysis.provenance_concentration;
  // Set monospace font metrics before splitTextToSize so text wraps strictly inside the callout box
  c.doc.setFont("courier", "normal");
  c.doc.setFontSize(6.3);
  const concLines = conc
    ? (c.doc.splitTextToSize(
        pdfSafe(
          `Concentration Audit: ${conc.unique_signals_linked} unique signals linked | Top-1 capture=${conc.top1_evidence_capture_pct}% | HHI=${conc.herfindahl_hhi.toFixed(4)} | ${conc.diagnostic_note}`
        ),
        c.contentWidth - 10
      ) as string[])
    : [];
  const concH = concLines.length > 0 ? 5.2 + concLines.length * 3.1 : 0;
  const chartHeight =
    items.length === 0 ? 20 + concH : Math.max(28, 16 + concH + items.length * 8.5);
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    "Figure 4B: Signal-to-Scenario Provenance Coverage, Concentration & Parameter Spread",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  if (concLines.length > 0) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(252, 211, 77);
    doc.setLineWidth(0.2);
    doc.roundedRect(margin + 2, c.y + 2, contentWidth - 4, concH - 1.2, 0.8, 0.8, "FD");
    doc.setFont("courier", "normal");
    doc.setFontSize(6.3);
    doc.setTextColor(120, 53, 15);
    doc.text(concLines, margin + 4.2, c.y + 5.1);
  }

  if (items.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "No explicit signal-to-scenario provenance links recorded yet.",
      margin + 4,
      c.y + 10 + concH
    );
    c.y += chartHeight + 4;
    return;
  }

  const maxLinks = Math.max(1, ...items.map((i) => i.links_count));
  const barX = margin + 52;
  const barW = contentWidth - 118;

  items.forEach((item, idx) => {
    const ry = c.y + 8 + concH + idx * 8.2;
    doc.setFont("courier", "bold");
    doc.setFontSize(7.0);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(item.classification), margin + 4, ry + 3.2);

    doc.setFillColor(241, 245, 249);
    doc.rect(barX, ry + 0.5, barW, 3.6, "F");
    doc.setFillColor(79, 70, 229);
    doc.rect(barX, ry + 0.5, Math.max(2, (item.links_count / maxLinks) * barW), 3.6, "F");

    doc.setFont("courier", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `${item.links_count} links (${item.unique_scenarios} sc) | align=${item.mean_scenario_alignment.toFixed(
        2
      )} dec=${item.mean_scenario_decisiveness.toFixed(2)}`,
      barX + barW + 3,
      ry + 3.2
    );
  });

  c.y += chartHeight + 4;
}

function drawFigure5CalibrationChart(c: PdfCursor, data: ReportDataPayload): void {
  const nonMock = data.scenario_analysis.calibration_reports.filter((r) => !r.mock);
  const reports = nonMock.length > 0 ? nonMock : data.scenario_analysis.calibration_reports;
  if (reports.length === 0) return;

  const calSummary = data.scenario_analysis.calibration_summary;
  const calDateTag = calSummary?.date_range ? ` (${calSummary.date_range})` : "";
  const summaryLines = calSummary
    ? (c.doc.splitTextToSize(
        pdfSafe(
          `Weighted Non-Mock Mean${calDateTag}: ${calSummary.weighted_first_pass_pct}% valid | ${calSummary.weighted_latency_sec}s (${calSummary.non_mock_scenarios} scenarios, ${calSummary.mock_runs_excluded} mock excluded) | Models: ${calSummary.by_model
            .map((m) => `${m.model}=${m.weighted_first_pass_pct}%/${m.weighted_latency_sec}s (n=${m.total_scenarios})`)
            .join("; ")}`
        ),
        c.contentWidth - 8
      ) as string[])
    : [];
  const headerExtra = summaryLines.length > 0 ? 4 + summaryLines.length * 3.1 : 0;

  const chartHeight = 18 + headerExtra + reports.length * 8.5;
  ensureSpace(c, chartHeight + 10);

  const { doc, margin, contentWidth } = c;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    "Figure 5: Non-Mock Calibration First-Pass Validity (%) & Weighted Mean Latency",
    margin,
    c.y
  );
  c.y += 3;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, c.y, contentWidth, chartHeight, 1.5, 1.5, "FD");

  doc.setFillColor(20, 184, 166);
  doc.rect(margin + 5, c.y + 4.5, 3.5, 2.5, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text("First-Pass Valid Rate (%) -- Real-Model Runs Only", margin + 10, c.y + 6.7);

  if (summaryLines.length > 0) {
    doc.setFont("courier", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(30, 41, 59);
    doc.text(summaryLines, margin + 4, c.y + 11.2);
  }

  const labelColWidth = 68;
  const barAreaX = margin + labelColWidth;
  const barAreaWidth = contentWidth - labelColWidth - 32;
  const startY = c.y + 12.5 + headerExtra;

  reports.forEach((rep, idx) => {
    const rowY = startY + idx * 8.2;
    const rate = rep.summary?.rates?.first_pass_valid ?? 0;
    const pct = Math.round(rate * 100);
    const lat = rep.summary?.latency_seconds?.all?.mean;
    const shortName = rep.filename
      .replace("validation_calibration_", "")
      .replace(".json", "");

    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfSafe(`${shortName} (${rep.model})`), margin + 4, rowY + 3.8);

    doc.setFillColor(241, 245, 249);
    doc.rect(barAreaX, rowY + 0.8, barAreaWidth, 4.0, "F");

    doc.setFillColor(20, 184, 166);
    doc.rect(barAreaX, rowY + 0.8, Math.max(1, rate * barAreaWidth), 4.0, "F");

    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(15, 23, 42);
    const latText = typeof lat === "number" ? ` | ${lat.toFixed(1)}s` : "";
    doc.text(`${pct}%${latText}`, barAreaX + barAreaWidth + 3, rowY + 3.8);
  });

  c.y += chartHeight + 4;
}

function drawCrossMethodTradeOffBox(
  c: PdfCursor,
  insight: CrossMethodInsight
): void {
  const { doc, margin, contentWidth } = c;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.0);
  const headlineLines = doc.splitTextToSize(
    pdfSafe(insight.headline),
    contentWidth - 7
  ) as string[];
  const badgeText = pdfSafe(`${insight.primaryLabel} vs. ${insight.baselineLabel}`);
  const headerH = 4.6 + headlineLines.length * 3.5 + 3.8;

  const gap = 2.0;
  const colW = (contentWidth - 7 - gap * 3) / 4;
  const wrappedNotes = insight.metrics.map((m) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    return doc.splitTextToSize(
      pdfSafe(`${m.ciText} | Base ${m.baselineValue} | ${m.directionNote}`),
      colW - 3.6
    ) as string[];
  });
  const maxNoteLines = Math.max(1, ...wrappedNotes.map((l) => l.length));
  const subCardH = 11.2 + maxNoteLines * 2.8;
  const activeConfounders = insight.confounders.per_method.filter((m) => m.n > 0);
  const confounderText = [
    insight.confounders.model_confounded ? "CONFOUNDERS [MODEL CONFOUNDED]:" : "CONFOUNDERS:",
    insight.confounders.note,
    ...activeConfounders.map(
      (m) =>
        `${m.method} (n=${m.n}): model=${m.models.join(", ") || "unspecified"}, T=${m.temperatures.length ? m.temperatures.join("/") : "n/a"}, seed=${m.seeds.length ? m.seeds.join("/") : "n/a"}`
    ),
  ].join(" | ");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  const caveatLines = doc.splitTextToSize(
    pdfSafe(`${insight.sampleCaveat}  ${insight.optimizerEffectNote}`),
    contentWidth - 8
  ) as string[];
  // Measure monospace confounder block using the exact font/size used when drawing
  doc.setFont("courier", "normal");
  doc.setFontSize(5.9);
  const confounderLines = doc.splitTextToSize(
    pdfSafe(confounderText),
    contentWidth - 11
  ) as string[];
  const confBoxH = 3.2 + confounderLines.length * 2.75;
  const boxH =
    headerH +
    subCardH +
    2.4 +
    caveatLines.length * 3.0 +
    1.8 +
    confBoxH +
    2.4;
  ensureSpace(c, boxH + 4);

  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, c.y, contentWidth, boxH, 1.5, 1.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.0);
  doc.setTextColor(30, 27, 75);
  doc.text(headlineLines, margin + 3.5, c.y + 4.6);

  doc.setFont("courier", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(67, 56, 202);
  doc.text(badgeText, margin + 3.5, c.y + 4.6 + headlineLines.length * 3.5);

  const cardsY = c.y + headerH;
  insight.metrics.forEach((m, idx) => {
    const x = margin + 3.5 + idx * (colW + gap);
    const y = cardsY;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, colW, subCardH, 1, 1, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(m.label), x + 1.8, y + 3.5);

    doc.setFont("courier", "bold");
    doc.setFontSize(8.4);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(m.primaryValue), x + 1.8, y + 7.8);

    doc.setFont("courier", "bold");
    doc.setFontSize(7.1);
    doc.setTextColor(67, 56, 202);
    doc.text(pdfSafe(m.deltaText), x + colW - 1.8, y + 7.8, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(71, 85, 105);
    doc.text(wrappedNotes[idx], x + 1.8, y + 11.2);
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(51, 65, 85);
  const caveatY = cardsY + subCardH + 2.4;
  doc.text(caveatLines, margin + 3.5, caveatY);
  const confBoxY = caveatY + caveatLines.length * 3.0 + 0.6;
  doc.setFillColor(
    insight.confounders.model_confounded ? 254 : 241,
    insight.confounders.model_confounded ? 243 : 245,
    insight.confounders.model_confounded ? 199 : 249
  );
  doc.setDrawColor(
    insight.confounders.model_confounded ? 252 : 203,
    insight.confounders.model_confounded ? 211 : 213,
    insight.confounders.model_confounded ? 77 : 225
  );
  doc.setLineWidth(0.2);
  doc.roundedRect(margin + 3.0, confBoxY, contentWidth - 6.0, confBoxH, 0.8, 0.8, "FD");
  doc.setFont("courier", "normal");
  doc.setFontSize(5.9);
  doc.setTextColor(
    insight.confounders.model_confounded ? 146 : 71,
    insight.confounders.model_confounded ? 64 : 85,
    insight.confounders.model_confounded ? 14 : 105
  );
  doc.text(confounderLines, margin + 4.8, confBoxY + 3.0);

  c.y += boxH + 4;
}

function drawDiagnosticGateBanner(
  c: PdfCursor,
  gate: DiagnosticGateAssessment
): void {
  const { doc, margin, contentWidth } = c;
  const state = gate.publication_state;
  const sampleOnly =
    state === "flagged" &&
    gate.blocking_reasons.length === 0 &&
    gate.flag_reasons.length > 0 &&
    gate.flag_reasons.every(
      (r) => r.reason_class === "sample_size_only" || r.code === "EVIDENCE_LOW_SAMPLE_COUNT"
    );
  const palette =
    state === "blocked"
      ? {
          headerBg: [185, 28, 28] as [number, number, number],
          bodyBg: [254, 242, 242] as [number, number, number],
          border: [225, 29, 72] as [number, number, number],
          titleText: "PUBLICATION GATE: BLOCKED -- DO NOT PUBLISH WITHOUT REMEDIATION",
        }
      : state === "flagged"
      ? {
          headerBg: [180, 83, 9] as [number, number, number],
          bodyBg: [255, 251, 235] as [number, number, number],
          border: [217, 119, 6] as [number, number, number],
          titleText: sampleOnly
            ? "PUBLICATION GATE: TOO SMALL TO ASSESS -- SAMPLE SIZE BELOW 3"
            : "PUBLICATION GATE: FLAGGED -- ADVISORY CAVEATS ACTIVE",
        }
      : {
          headerBg: [4, 120, 87] as [number, number, number],
          bodyBg: [236, 253, 245] as [number, number, number],
          border: [16, 185, 129] as [number, number, number],
          titleText: "PUBLICATION GATE: CLEARED -- ALL DIAGNOSTIC FLOORS MET",
        };

  const detailLines: string[] = [];
  if (gate.blocking_reasons.length > 0) {
    for (const r of gate.blocking_reasons) {
      detailLines.push(`[BLOCK: ${r.code}] ${r.message}`);
    }
    if (gate.recovery_hint) {
      detailLines.push(`Recovery path: ${gate.recovery_hint}`);
    } else if (gate.resample_recommended) {
      detailLines.push(
        "Recovery path: Re-sample evidence cohort with domain stratification and reuse cap (blocked batch kept for audit)."
      );
    }
  } else if (gate.flag_reasons.length > 0) {
    for (const r of gate.flag_reasons) {
      detailLines.push(`[FLAG: ${r.code}] ${r.message}`);
    }
  } else {
    detailLines.push(
      `Cleared: ev_n_eff=${gate.metrics.evidence_n_eff ?? "n/a"} (min ${gate.thresholds.evidence_min_n_eff.toFixed(1)}), Top-1 capture=${gate.metrics.top1_provenance_capture_pct.toFixed(1)}% (max ${gate.thresholds.top1_provenance_capture_max_pct}%), Semantic warnings=${gate.metrics.semantic_warnings_on_validated} (max ${gate.thresholds.max_semantic_warnings_validated}), ${gate.metrics.unrelated_boilerplate_rate_pct==null?"Legacy":"Unrelated"} boilerplate=${(gate.metrics.unrelated_boilerplate_rate_pct??gate.metrics.boilerplate_rate_pct).toFixed(1)}% (max ${gate.thresholds.max_boilerplate_rate_pct}%).`
    );
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  const wrapped = detailLines.flatMap(
    (line) => doc.splitTextToSize(pdfSafe(line), contentWidth - 8) as string[]
  );
  const boxH = 12 + wrapped.length * 3.7;
  ensureSpace(c, boxH + 5);

  doc.setFillColor(...palette.bodyBg);
  doc.setDrawColor(...palette.border);
  doc.setLineWidth(state === "blocked" ? 0.6 : 0.35);
  doc.roundedRect(margin, c.y, contentWidth, boxH, 1.5, 1.5, "FD");

  doc.setFillColor(...palette.headerBg);
  doc.rect(margin, c.y, contentWidth, 7.2, "F");
  doc.setFont("courier", "bold");
  doc.setFontSize(8.0);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafe(palette.titleText), margin + 3.5, c.y + 4.9);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  doc.text(wrapped, margin + 4, c.y + 11.4);

  c.y += boxH + 4.5;
}

function drawObservatoryHealthSection(
  c: PdfCursor,
  health: ObservatoryHealthAssessment,
  data: ReportDataPayload
): void {
  const gateBadge = data.diagnostic_gate
    ? ` | Gate: ${data.diagnostic_gate.publication_state.toUpperCase()}`
    : "";
  drawSectionHeading(
    c,
    "Section 02",
    `Data Quality & Observatory Health (Status: ${health.overallStatus}${gateBadge})`
  );
  if (data.diagnostic_gate) {
    drawDiagnosticGateBanner(c, data.diagnostic_gate);
    const g = data.diagnostic_gate;
    drawTable(
      c,
      `Table 0G: Automated Publication Gate Thresholds (${g.publication_state.toUpperCase()})`,
      [
        { header: "Gate Rule", width: 58 },
        { header: "Observed", width: 32, align: "right", mono: true },
        { header: "Threshold", width: 32, align: "right", mono: true },
        { header: "Result", width: 22, align: "right", mono: true },
        { header: "Scope", width: 34, align: "right", mono: true },
      ],
      [
        [
          "Evidence Cohort n_eff",
          g.metrics.evidence_n_eff !== null ? g.metrics.evidence_n_eff.toFixed(1) : "n/a",
          `>= ${g.thresholds.evidence_min_n_eff.toFixed(1)}`,
          g.blocking_reasons.some((r) => r.metric === "evidence_n_eff" || r.metric === "cohort_n_eff")
            ? "BLOCKED"
            : "PASS",
          g.scope,
        ],
        [
          "Top-1 Provenance Capture",
          `${g.metrics.top1_provenance_capture_pct.toFixed(1)}%`,
          `<= ${g.thresholds.top1_provenance_capture_max_pct}%`,
          g.blocking_reasons.some((r) => r.metric === "top1_provenance_capture_pct")
            ? "BLOCKED"
            : "PASS",
          g.scope,
        ],
        [
          "Semantic Warnings (Validated)",
          String(g.metrics.semantic_warnings_on_validated),
          `<= ${g.thresholds.max_semantic_warnings_validated}`,
          g.blocking_reasons.some((r) => r.metric === "semantic_warnings_validated")
            ? "BLOCKED"
            : "PASS",
          g.scope,
        ],
        [
          g.metrics.unrelated_boilerplate_rate_pct==null?"Legacy boilerplate":"Unrelated boilerplate",
          `${(g.metrics.unrelated_boilerplate_rate_pct??g.metrics.boilerplate_rate_pct).toFixed(1)}%`,
          `<= ${g.thresholds.max_boilerplate_rate_pct}%`,
          g.blocking_reasons.some((r) => r.metric === "boilerplate_rate_pct"||r.metric==="unrelated_boilerplate_rate_pct")
            ? "BLOCKED"
            : "PASS",
          g.scope,
        ],
      ]
    );
    if (g.metrics.boilerplate_breakdown) {
      const bb = g.metrics.boilerplate_breakdown;
      const methodLines = (
        ["speculative", "evidence_based", "genetic", "multi_asi"] as const
      )
        .filter((m) => bb.by_method[m].total_scenarios > 0)
        .map((m) => {
          const r = bb.by_method[m];
          return `${m}: ${r.boilerplate_scenarios}/${r.total_scenarios} (${r.boilerplate_rate_pct.toFixed(1)}%) | prose=${r.prose_collision_scenarios}, wildcard=${r.wildcard_collision_scenarios}, padded=${r.template_padded_scenarios}`;
        });
      drawExplanationBox(
        c,
        "Boilerplate Diagnostic Breakdown (by method & lineage — thresholds unchanged)",
        [
          ...methodLines,
          `Pairs (${bb.pairs.total_colliding_pairs} total): parent-child=${bb.pairs.parent_child_pairs}, sibling=${bb.pairs.sibling_pairs}, unrelated=${bb.pairs.unrelated_pairs} | intra-exp=${bb.pairs.same_experiment_pairs}, cross-exp=${bb.pairs.cross_experiment_pairs}`,
          `Collision mix: prose-only=${bb.pairs.prose_only_pairs}, wildcard-only=${bb.pairs.wildcard_only_pairs}, both=${bb.pairs.both_prose_and_wildcard_pairs}${(bb.pairs.template_overlap_pairs ?? 0) > 0 ? `, template-overlap-info=${bb.pairs.template_overlap_pairs}` : ""} | Template-padded: ${bb.template_padded_scenarios} (${bb.template_padded_in_boilerplate} colliding)`,
        ].join("\n")
      );
    }
  }
  drawExplanationBox(c, "Observatory Integrity Summary", health.summaryText);

  drawTable(
    c,
    "Table 0A: Pipeline & Generator Diagnostics (Tool Integrity)",
    [
      { header: "Tool Diagnostic", width: 42 },
      { header: "Observed", width: 35, align: "right", mono: true },
      { header: "Benchmark", width: 27, align: "right", mono: true },
      { header: "Status", width: 18, align: "right", mono: true },
      { header: "Diagnostic Detail", width: 56 },
    ],
    health.toolDiagnostics.map((m) => [
      m.label,
      m.value,
      m.benchmark,
      m.status,
      m.note,
    ])
  );

  drawTable(
    c,
    "Table 0B: External Corpus & World-Signal Coverage",
    [
      { header: "Coverage Metric", width: 42 },
      { header: "Observed", width: 35, align: "right", mono: true },
      { header: "Benchmark", width: 27, align: "right", mono: true },
      { header: "Status", width: 18, align: "right", mono: true },
      { header: "Diagnostic Detail", width: 56 },
    ],
    health.worldSignalCoverage.map((m) => [
      m.label,
      m.value,
      m.benchmark,
      m.status,
      m.note,
    ])
  );

  if (data.scenario_analysis.validation_disclosure) {
    const disc = data.scenario_analysis.validation_disclosure;
    const rows: string[][] = [];
    const maxLen = Math.max(disc.checks_enforced.length, disc.blind_spots.length);
    for (let i = 0; i < maxLen; i += 1) {
      rows.push([
        disc.checks_enforced[i] ?? "",
        disc.blind_spots[i] ?? "",
      ]);
    }
    const rawPct = disc.raw_first_pass_rate_pct ?? disc.well_formed_rate_pct;
    const postPct = disc.post_repair_pass_rate_pct ?? disc.well_formed_rate_pct;
    const metaRep = disc.metadata_repairs_applied ?? 0;
    const substRep = disc.substantive_repairs_applied ?? 0;
    const rejColl = disc.rejected_colliding_repairs ?? 0;
    const repLabel =
      metaRep > 0 || substRep > 0 || rejColl > 0
        ? ` | ${metaRep} meta / ${substRep} subst${rejColl > 0 ? ` / ${rejColl} rej` : ""}`
        : "";
    drawTable(
      c,
      `Table 0C: Validator Capabilities (Raw 1st-Pass ${rawPct}%, Post-Repair ${postPct}%, Unresolved ${disc.rejection_rate_pct}%${repLabel})`,
      [
        { header: "What Validators Can Catch", width: 89 },
        { header: "What Validators Cannot Catch (Blind Spots)", width: 89 },
      ],
      rows
    );
  }

  const rqb = data.research_question_balance;
  if (rqb && rqb.rows.length > 0) {
    drawTable(
      c,
      `Table 0D: Seven-Question Ontology Balance (Balance ${rqb.balance_score_pct.toFixed(0)}% | Signals ${rqb.mapped_signals}/${rqb.total_signals}, ${rqb.quarantined_signals} q. | Scenarios ${rqb.mapped_scenarios}/${rqb.total_scenarios}, ${rqb.quarantined_scenarios} q.)`,
      [
        { header: "RQ", width: 12, mono: true },
        { header: "Research Focus", width: 46 },
        { header: "Core Question", width: 68 },
        { header: "Sig.", width: 17, mono: true },
        { header: "Scen.", width: 17, mono: true },
        { header: "Status", width: 18, mono: true },
      ],
      rqb.rows.map((r) => [
        r.code,
        r.label,
        r.question,
        `${r.signals_count} (${r.signals_share_pct.toFixed(0)}%)`,
        `${r.scenarios_count} (${r.scenarios_share_pct.toFixed(0)}%)`,
        r.coverage_status.toUpperCase(),
      ])
    );
    const { doc, margin, contentWidth } = c;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    const rqRuleLines = doc.splitTextToSize(
      pdfSafe(
        "Status threshold rule: EMPTY = 0 signals and 0 scenarios; THIN = <3 signals, <2 scenarios, or <15% scenario share (when total scenarios >= 10); BALANCED = meets all minimums."
      ),
      contentWidth
    ) as string[];
    ensureSpace(c, rqRuleLines.length * 3.0 + 3.0);
    doc.text(rqRuleLines, margin, c.y - 0.8);
    c.y += rqRuleLines.length * 3.0 + 2.0;
  }

  drawTable(
    c,
    "Prioritized Observatory Actions & Explicit Trade-Offs",
    [
      { header: "Pri.", width: 10, mono: true },
      { header: "Area", width: 28, mono: true },
      { header: "Recommended Action", width: 48 },
      { header: "Diagnostic Rationale", width: 48 },
      { header: "Trade-Off", width: 44 },
    ],
    health.actions.map((a) => [a.priority, a.area, a.action, a.rationale, a.tradeOff])
  );
}

function drawScenarioBriefingCard(
  c: PdfCursor,
  briefing: PhasedScenarioBriefing,
  index: number,
  includeParameters: boolean
): void {
  const sc = briefing.scenario;
  const { doc, margin, contentWidth } = c;
  ensureSpace(c, 62);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);

  const glyphSize = 18;
  const textMaxW = contentWidth - glyphSize - 12;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.0);
  const titleLines = doc.splitTextToSize(
    pdfSafe(`Briefing ${index + 1} (${sc.exemplar_role}): ${sc.assembled_data.scenario.title}`),
    textMaxW
  ) as string[];
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.2);
  const rationaleLines = doc.splitTextToSize(
    pdfSafe(`Selection rationale: ${sc.exemplar_rationale}`),
    textMaxW
  ) as string[];
  const headerH = Math.max(25, 12 + titleLines.length * 4.4 + rationaleLines.length * 3.7);
  doc.roundedRect(margin, c.y, contentWidth, headerH, 1.5, 1.5, "FD");

  drawScenarioFingerprintPdf(
    doc,
    sc,
    margin + contentWidth - glyphSize - 3.5,
    c.y + Math.max(2, (headerH - glyphSize * 1.15) / 2),
    glyphSize,
    pdfSafe
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.0);
  doc.setTextColor(15, 23, 42);
  doc.text(titleLines, margin + 4, c.y + 5.5);

  const metaY = c.y + 5.5 + titleLines.length * 4.4;
  const tempVal = sc.assembled_data.provenance?.llm_temperature;
  const isDet = /deterministic|template|mock|synthesizer/i.test(sc.model_name);
  const genLabel =
    sc.model_name === "oasios-deterministic-template-v2"
      ? "deterministic-template-v2"
      : typeof tempVal === "number" && !isDet
      ? `${sc.model_name} (T=${Number.isInteger(tempVal * 10) ? tempVal.toFixed(1) : tempVal.toFixed(2)})`
      : sc.model_name;
  const wfStatus = sc.status === "validated" ? "well-formed" : sc.status;
  doc.setFont("courier", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(71, 85, 105);
  const metaText = doc.splitTextToSize(
    pdfSafe(
      `method=${sc.generation_method} | exp=${sc.experiment_name} | horizon=${sc.assembled_data.scenario.target_horizon_years}y | ${wfStatus} | ${genLabel}`
    ),
    textMaxW
  ) as string[];
  doc.text(metaText[0] ?? "", margin + 4, metaY);

  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.2);
  doc.setTextColor(67, 56, 202);
  doc.text(rationaleLines, margin + 4, metaY + 4.0);
  c.y += headerH + 3.0;

  const tagLine = pdfSafe(
    `Regime Tags: ${sc.assembled_data.scenario.regime_tags.join(" | ")}`
  );
  doc.setFont("courier", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(71, 85, 105);
  const tagWrapped = doc.splitTextToSize(tagLine, contentWidth) as string[];
  ensureSpace(c, tagWrapped.length * 3.6 + 3);
  doc.text(tagWrapped, margin, c.y);
  c.y += tagWrapped.length * 3.6 + 2.5;

  const multiAsiComp = sc.assembled_data.provenance?.multi_asi;
  if (multiAsiComp) {
    const actorsList = multiAsiComp.asi_instances
      .map((a) => `${a.codename} [${a.origin_type}/${a.substrate}]`)
      .join(", ");
    const multiLine = pdfSafe(
      `Multi-ASI Topology: regime=${multiAsiComp.ecosystem_regime} | ${multiAsiComp.ecosystem_metrics.asi_count} ASIs (${actorsList}) | HHI=${multiAsiComp.ecosystem_metrics.power_asymmetry_hhi.toFixed(2)} | flashpoint=${multiAsiComp.ecosystem_metrics.escalatory_flashpoint_risk.toFixed(2)}`
    );
    doc.setFont("courier", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(109, 40, 217);
    const multiWrapped = doc.splitTextToSize(multiLine, contentWidth) as string[];
    ensureSpace(c, multiWrapped.length * 3.5 + 3);
    doc.text(multiWrapped, margin, c.y);
    c.y += multiWrapped.length * 3.5 + 2.2;
  }

  // 5-Phase Template: Foundations -> Scaling -> Pivot -> Emergence -> Equilibrium
  briefing.phases.forEach((ph, pIdx) => {
    doc.setFont("courier", "normal");
    doc.setFontSize(6.8);
    const anchorWrapped = doc.splitTextToSize(
      pdfSafe(ph.anchors),
      contentWidth - 6
    ) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.0);
    const narWrapped = doc.splitTextToSize(
      pdfSafe(ph.narrative),
      contentWidth - 6
    ) as string[];
    const rowH = 6.2 + anchorWrapped.length * 3.3 + narWrapped.length * 3.6;
    ensureSpace(c, rowH + 1.5);

    doc.setFillColor(pIdx % 2 === 0 ? 248 : 255, pIdx % 2 === 0 ? 250 : 255, pIdx % 2 === 0 ? 252 : 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.22);
    doc.rect(margin, c.y, contentWidth, rowH, "FD");

    doc.setFont("courier", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(67, 56, 202);
    doc.text(pdfSafe(`0${pIdx + 1}. ${ph.phase}`), margin + 3, c.y + 4.0);

    doc.setFont("courier", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(anchorWrapped, margin + 3, c.y + 7.4);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.0);
    doc.setTextColor(30, 41, 59);
    doc.text(narWrapped, margin + 3, c.y + 7.4 + anchorWrapped.length * 3.3 + 0.6);

    c.y += rowH + 1.0;
  });

  c.y += 2.0;

  // Pre-compute 10-Dimension Trajectory Snapshot geometry so it always stays
  // attached to the trailing briefing block and never orphans onto the next page.
  let snapshotLines: string[] = [];
  let snapshotBoxH = 0;
  if (includeParameters) {
    const sd = sc.structured_data;
    const paramSummary=Object.entries(sd).map(([group,values])=>Object.entries(values).map(([k,v])=>{
      const path=group+"."+k;
      return getParameterLabel(path)+" = "+formatParameterValue(path,v);
    }).join(" | "));
    doc.setFont("courier", "normal");
    doc.setFontSize(6.7);
    snapshotLines = doc.splitTextToSize(
      pdfSafe(paramSummary.join("\n")),
      contentWidth - 6
    ) as string[];
    snapshotBoxH = 7 + snapshotLines.length * 3.3;
  }
  const hasWildcards = briefing.wildcards.length > 0;
  const hasLinkedSignals = sc.linked_signals.length > 0;
  const snapshotReservedMm = includeParameters ? snapshotBoxH + 8.5 : 0;

  briefing.implicationsSummary.forEach((imp, impIdx) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.9);
    const wrapped = doc.splitTextToSize(pdfSafe(imp.text), contentWidth - 4) as string[];
    const isTrailingBlock =
      impIdx === briefing.implicationsSummary.length - 1 &&
      !hasWildcards &&
      !hasLinkedSignals;
    ensureSpace(
      c,
      4.5 + wrapped.length * 3.6 + (isTrailingBlock ? snapshotReservedMm : 0)
    );
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(`${imp.label} Implications`), margin, c.y);
    c.y += 3.6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.9);
    doc.setTextColor(51, 65, 85);
    doc.text(wrapped, margin + 2, c.y);
    c.y += wrapped.length * 3.6 + 1.8;
  });

  if (hasWildcards) {
    const wcText = briefing.wildcards.map((w) => `- ${w}`).join("\n");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    const wcLines = doc.splitTextToSize(pdfSafe(wcText), contentWidth - 4) as string[];
    const isTrailingBlock = !hasLinkedSignals;
    ensureSpace(
      c,
      5 + wcLines.length * 3.6 + (isTrailingBlock ? snapshotReservedMm : 0)
    );
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    doc.text("Wildcards", margin, c.y);
    c.y += 3.6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(wcLines, margin + 2, c.y);
    c.y += wcLines.length * 3.6 + 2.0;
  }

  if (hasLinkedSignals) {
    const sigLines = sc.linked_signals.slice(0, 5).map(
      (ls) =>
        `* ${ls.title} [${formatReadableToken(ls.classification)}, rel=${Number(
          ls.relevance_score ?? 0
        ).toFixed(2)}${
          typeof ls.influence_weight === "number"
            ? `, w=${ls.influence_weight.toFixed(2)}`
            : ""
        }]`
    );
    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    const wrappedSig = doc.splitTextToSize(
      pdfSafe(sigLines.join("\n")),
      contentWidth - 4
    ) as string[];
    ensureSpace(c, 6 + wrappedSig.length * 3.5 + snapshotReservedMm);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    doc.text("Linked Evidence Provenance", margin, c.y);
    c.y += 3.6;
    doc.setFont("courier", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(51, 65, 85);
    doc.text(wrappedSig, margin + 2, c.y);
    c.y += wrappedSig.length * 3.5 + 2.2;
  }

  if (includeParameters) {
    ensureSpace(c, snapshotBoxH + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, c.y, contentWidth, snapshotBoxH, 1, 1, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text("10-Dimension Trajectory Snapshot", margin + 3, c.y + 4.2);
    doc.setFont("courier", "normal");
    doc.setFontSize(6.7);
    doc.setTextColor(30, 41, 59);
    doc.text(snapshotLines, margin + 3, c.y + 7.8);
    c.y += snapshotBoxH + 3.5;
  }

  ensureSpace(c, 5);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(margin, c.y, margin + contentWidth, c.y);
  c.y += 6;
}

function drawLimitationsSection(c: PdfCursor, guide: LimitationsGuide): void {
  drawSectionHeading(
    c,
    "Section 09",
    "Limitations & Interpretation Guide"
  );
  const { doc, margin, contentWidth } = c;

  doc.setFont("courier", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const scopeWrapped = doc.splitTextToSize(pdfSafe(guide.scopeNote), contentWidth) as string[];
  ensureSpace(c, scopeWrapped.length * 3.6 + 4);
  doc.text(scopeWrapped, margin, c.y);
  c.y += scopeWrapped.length * 3.6 + 3.5;

  for (const item of guide.items) {
    const limLines = doc.splitTextToSize(
      pdfSafe(item.limitation),
      contentWidth - 8
    ) as string[];
    const ruleLines = doc.splitTextToSize(
      pdfSafe(`Interpretation rule: ${item.interpretationRule}`),
      contentWidth - 8
    ) as string[];
    const cardH = 8.5 + limLines.length * 3.7 + ruleLines.length * 3.6;
    ensureSpace(c, cardH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, c.y, contentWidth, cardH, 1.2, 1.2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.4);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(item.category), margin + 4, c.y + 5.0);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.0);
    doc.setTextColor(51, 65, 85);
    doc.text(limLines, margin + 4, c.y + 9.2);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(67, 56, 202);
    doc.text(ruleLines, margin + 4, c.y + 9.2 + limLines.length * 3.7 + 1.2);

    c.y += cardH + 3.0;
  }
}

function drawEmpiricalAndProvenanceSection(
  c: PdfCursor,
  data: ReportDataPayload
): void {
  drawSectionHeading(
    c,
    "Section 10",
    "Empirical Layer Adequacy & Report Provenance Manifest"
  );

  if (data.empirical_layer) {
    const emp = data.empirical_layer;
    drawExplanationBox(
      c,
      `Empirical Panel Adequacy Summary (${emp.summary_status} | ${emp.verified_observations_count ?? 0} verified${(emp.illustrative_seed_count ?? 0) > 0 ? `, ${emp.illustrative_seed_count} illustrative seed` : ""})`,
      emp.note
    );

    const formatEmpiricalBadge = (raw: string): string => {
      if (raw === "insufficient_data") return "insufficient data";
      if (raw === "text_abstract_cooccurrence_plus_panel") return "co-occurrence + panel";
      if (raw === "text_abstract_cooccurrence_only") return "co-occurrence only";
      return formatReadableToken(raw);
    };

    const empRows: string[][] = [
      ...emp.indicators.map((ind) => [
        "indicator",
        `${ind.name} (n=${ind.observation_count ?? 0}${ind.date_range ? `, ${ind.date_range}` : ", no dates"})`,
        formatEmpiricalBadge(ind.adequacy),
        ind.missing_to_adequacy
          ? `${ind.missing_to_adequacy}. ${ind.reason}`
          : ind.reason,
      ]),
      ...emp.claims.map((cl) => [
        "claim",
        cl.statement,
        formatEmpiricalBadge(cl.adequacy),
        cl.verdict,
      ]),
      ...emp.signposts.map((sp) => [
        "signpost",
        sp.signpost,
        formatEmpiricalBadge(sp.status),
        `${sp.threshold} | weak-signal mentions=${sp.observed_signals} (unverified text); verified logged obs=${sp.observation_support ?? 0}`,
      ]),
      [
        "trends",
        `${emp.trends.validated_theme_count} text co-occurrence themes`,
        formatEmpiricalBadge(emp.trends.adequacy),
        emp.trends.status_label,
      ],
    ];

    drawTable(
      c,
      "Table 10A: Empirical Grounding Matrix (Indicators, Claims, Signposts & Trends)",
      [
        { header: "Artifact", width: 20, mono: true },
        { header: "Indicator / Claim / Signpost", width: 54 },
        { header: "State", width: 36, align: "right" },
        { header: "Adequacy Detail", width: 68 },
      ],
      empRows,
      { badgeColumn: 2, noUnderscoreBreak: true }
    );
  }

  if (data.external_validity) {
    const ev = data.external_validity;
    const prospCount = ev.prospective_resolved_count ?? ev.resolved_count;
    const retroCount = ev.retrospective_imported_resolved_count ?? ev.backfill_resolved_count ?? 0;
    const retroBrier = ev.retrospective_imported_brier_score ?? ev.backfill_brier_score ?? null;
    const prospBrierLabel =
      ev.mean_brier_score !== null
        ? `Prosp Brier=${ev.mean_brier_score.toFixed(4)}${ev.brier_skill_score !== null && ev.brier_skill_score !== undefined ? ` | BSS=${ev.brier_skill_score >= 0 ? "+" : ""}${ev.brier_skill_score.toFixed(3)}` : ""}`
        : `Prosp=${ev.calibration_status}`;
    const retroLabel = `Retro/Imp n=${retroCount}${retroBrier !== null ? ` Brier=${retroBrier.toFixed(4)}` : ""}`;
    const rawClaimNote = ev.calibration_claim_note || "No calibration claim can be made.";
    const claimNote =
      prospCount < 10 && !ev.note.includes(rawClaimNote)
        ? `\n${rawClaimNote}`
        : "";
    drawExplanationBox(
      c,
      `External Validity & Foresight Calibration (Prosp n=${prospCount} | Retro/Imp n=${retroCount} | ${ev.open_count} open)`,
      `${prospBrierLabel} | ${retroLabel}\n${ev.note}${claimNote}`
    );
    if (ev.calibration_bins && prospCount > 0) {
      drawTable(
        c,
        "Table 10B-i: Prospective Reliability Bins (Forecast Prob vs. Empirical YES Rate)",
        [
          { header: "Probability Bin", width: 42, mono: true },
          { header: "n", width: 24, align: "right", mono: true },
          { header: "Mean Forecast", width: 54, align: "right", mono: true },
          { header: "Empirical YES Rate", width: 58, align: "right", mono: true },
        ],
        ev.calibration_bins.map((b) => [
          b.label,
          String(b.count),
          b.mean_forecast_prob !== null ? `${Math.round(b.mean_forecast_prob * 100)}%` : "--",
          b.empirical_yes_rate !== null ? `${Math.round(b.empirical_yes_rate * 100)}%` : "--",
        ]),
        { compact: true }
      );
    }
    if (ev.scorecards.length > 0) {
      drawTable(
        c,
        "Table 10B: Foresight Scorecards & Out-of-Sample Brier Calibration",
        [
          { header: "Falsifiable Question", width: 60 },
          { header: "Origin", width: 24, mono: true },
          { header: "Target", width: 22, mono: true },
          { header: "Prob.", width: 16, align: "right", mono: true },
          { header: "Status", width: 32, mono: true },
          { header: "Brier", width: 24, align: "right", mono: true },
        ],
        ev.scorecards.slice(0, 20).map((card) => [
          card.question,
          card.forecast_origin ?? "imported",
          card.target_date,
          card.forecast_prob.toFixed(2),
          card.status,
          typeof card.brier_score === "number" ? card.brier_score.toFixed(4) : "--",
        ]),
        { compact: true }
      );
    }
  }

  if (data.provenance) {
    const prov = data.provenance;
    const licenseText =
      prov.attribution.license === "MIT"
        ? "MIT License"
        : prov.attribution.license || "MIT License";
    const cfgSource = prov.config_model.config_source ?? "config/ollama.json";
    const scList = data.scenarios ?? [];
    const hashCount = scList.filter((s) =>
      Boolean((s.assembled_data?.provenance as Record<string, unknown> | undefined)?.prompt_sha256)
    ).length;
    const gitStateNote = prov.git_tracked
      ? prov.git_dirty
        ? " [DIRTY TREE: run cleared reports from clean git commit]"
        : " [clean git tree]"
      : " [untracked snapshot: run cleared reports from clean git tree when available]";
    const simProvLine = data.simulation_lab_summary
      ? `Simulation Lab Manifest: id=${data.simulation_lab_summary.manifest.manifest_id} | config_hash=${data.simulation_lab_summary.manifest.config_hash.slice(0, 12)} | seed=${data.simulation_lab_summary.manifest.seed} | r=${data.simulation_lab_summary.manifest.replicates} | engine=${data.simulation_lab_summary.manifest.engine_version}`
      : "Simulation Lab Manifest: no_sweep_saved";
    const tsProvLine = data.time_series_dynamics
      ? `Time-Series Parameters: bucket=${data.time_series_dynamics.parameters.bucket} | window=${data.time_series_dynamics.parameters.window_days}d (${data.time_series_dynamics.parameters.rolling_window_bins} bins) | residual=${data.time_series_dynamics.parameters.include_residual} | excl_unverified=${data.time_series_dynamics.parameters.exclude_unverified} | origin=${data.time_series_dynamics.parameters.data_origin_scope} | range=${data.time_series_dynamics.date_range.start ?? "--"}..${data.time_series_dynamics.date_range.end ?? "--"}`
      : "Time-Series Parameters: not computed";
    const provText = [
      `Attribution: Author=${prov.attribution.author} | Software License=${licenseText}`,
      `Commit & Snapshot: git=${prov.git_commit}${gitStateNote}${prov.git_warning ? ` (${prov.git_warning})` : ""} | snapshot=${prov.snapshot_id} | corpus_sha256=${prov.corpus_sha256}`,
      `Per-Scenario Reproducibility: ${hashCount}/${scList.length} scenario(s) carry prompt_sha256, variation_persona, variation_lens, and seed_hash.`,
      `Scenario Generator / LLM: ${cfgSource}=${prov.config_model.provider}:${prov.config_model.default_model} (T=${prov.config_model.temperature}, top_p=${prov.config_model.top_p}) | ${prov.llm_runtime?.observed_summary ?? prov.observed_models.map((m) => `${m.model} (${m.scenarios_count})`).join(", ")}`,
      `Date Ranges: signals=${prov.signal_date_range.min ?? "--"} to ${prov.signal_date_range.max ?? "--"} | scenarios=${prov.scenario_date_range.min?.slice(0, 10) ?? "--"} to ${prov.scenario_date_range.max?.slice(0, 10) ?? "--"}`,
      simProvLine,
      tsProvLine,
      `Reproducibility: ${prov.reproduction_steps.join(" -> ")}`,
      `OASIOS Revision: ${APP_REVISION} (engine/schema ${ENGINE_COMPAT_VERSION}) | Methods: docs/methods-and-limitations.md | Packages: docs/research-packages.md`,
    ].join("\n");
    drawExplanationBox(c, "Report Provenance & Reproducibility Manifest", provText);
  }
}

export function generateOasiosPdfReport(input: {
  data: ReportDataPayload;
  config: ReportConfig;
  filteredScenarios: EnrichedScenarioItem[];
  exemplarScenarios: ExemplarScenarioItem[];
  explanations: ReportExplanations;
  research?:ResearchData;
  logoDataUrl?: string | null;
}): { filename: string; pageCount: number } {
  const config={...resolveEffectiveSections(input.config.reportMode),...input.config};
  const { data, filteredScenarios, explanations, logoDataUrl } = input;
  const exemplarScenarios = applyFictionalNamesToScenarios(
    input.exemplarScenarios,
    Boolean(config.useFictionalReportNames)
  );
  const c = createCursor();
  const { doc, margin, contentWidth } = c;

  const logoSize = logoDataUrl ? 23 : 0;
  const logoX = margin + contentWidth - logoSize;
  const logoY = 8.5;
  const headerTextWidth = logoDataUrl ? contentWidth - logoSize - 6 : contentWidth;

  // Cover Masthead (dynamically sized & cleanly wrapped within headerTextWidth)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17.0);
  const titleLines = (
    doc.splitTextToSize(
      pdfSafe(config.title || "OASIOS Observatory Analytical Report"),
      headerTextWidth
    ) as string[]
  ).slice(0, 2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  const subtitleLines = (
    doc.splitTextToSize(
      pdfSafe(config.subtitle || ""),
      headerTextWidth
    ) as string[]
  ).slice(0, 2);

  const scopeLabel =
    config.methodFilter === "all" ? "All Methods" : config.methodFilter;
  const generatedLabel = new Date(data.generated_at).toLocaleDateString();
  const genModelSummary = summarizeScenarioGeneratorModels(data, filteredScenarios);
  const rawLicense = data.provenance?.attribution.license ?? "MIT License";
  const licenseLabel = rawLicense === "MIT" ? "MIT License" : rawLicense;
  doc.setFont("courier", "normal");
  doc.setFontSize(7.3);
  const metaLines = (
    doc.splitTextToSize(
      pdfSafe(
        `Author: ${config.author}  |  License: ${licenseLabel}  |  Generator/LLM: ${genModelSummary.shortLabel}  |  Generated: ${generatedLabel}  |  Scope: ${scopeLabel}`
      ),
      contentWidth
    ) as string[]
  ).slice(0, 2);

  const titleStartY = 20.5;
  const subtitleStartY = titleStartY + titleLines.length * 6.4 + 0.5;
  const dividerY = Math.max(
    subtitleStartY + subtitleLines.length * 4.0 + 1.2,
    logoDataUrl ? logoY + logoSize + 2.5 : 0
  );
  const metaY = dividerY + 4.8;
  const mastheadHeight = metaY + metaLines.length * 3.8 + 2.0;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, c.pageWidth, mastheadHeight, "F");

  if (logoDataUrl) {
    try {
      doc.setDrawColor(51, 65, 85);
      doc.setLineWidth(0.3);
      doc.rect(logoX - 0.3, logoY - 0.3, logoSize + 0.6, logoSize + 0.6);
      doc.addImage(logoDataUrl, "PNG", logoX, logoY, logoSize, logoSize);
    } catch {
      // Ignore image decode errors so PDF generation always succeeds
    }
  }

  doc.setFont("courier", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(129, 140, 248);
  doc.text(
    config.reportMode === "executive_brief"
      ? "OASIOS OBSERVATORY | EXECUTIVE BRIEF (1-2 PAGE SYNTHESIS)"
      : "OASIOS OBSERVATORY | "+titles[config.reportMode].toUpperCase(),
    margin,
    12.5
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17.0);
  doc.setTextColor(255, 255, 255);
  doc.text(titleLines, margin, titleStartY);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor(203, 213, 225);
  if (subtitleLines.length > 0 && subtitleLines[0] !== "") {
    doc.text(subtitleLines, margin, subtitleStartY);
  }

  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.25);
  doc.line(margin, dividerY, margin + contentWidth, dividerY);

  doc.setFont("courier", "normal");
  doc.setFontSize(7.3);
  doc.setTextColor(148, 163, 184);
  doc.text(metaLines, margin, metaY);

  c.y = mastheadHeight + 7;

  const crossMethod = buildCrossMethodInsight(data);
  const observatoryHealth = buildObservatoryHealth(data);
  const phasedBriefings = buildPhasedScenarioBriefings(exemplarScenarios);
  const limitationsGuide = buildLimitationsGuide(data);
  const trajUncertaintySummary = computeTrajectoryUncertaintySummary(
    filteredScenarios,
    data.trajectory_uncertainty_summary
  );

  const wellFormedCount =
    data.summary.well_formed_scenarios ?? data.summary.validated_scenarios;
  const wellFormedRate =
    data.summary.well_formed_rate ?? data.summary.validation_pass_rate;
  const rejectionRate =
    data.summary.rejection_rate ??
    (data.summary.scenarios > 0
      ? Math.round((data.summary.rejected_scenarios / data.summary.scenarios) * 1000) / 10
      : 0);

  const rawFirstPassCount =
    data.summary.raw_first_pass_scenarios ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_scenarios ??
    wellFormedCount;
  const rawFirstPassRate =
    data.summary.raw_first_pass_rate ??
    data.scenario_analysis.validation_disclosure?.raw_first_pass_rate_pct ??
    (data.summary.scenarios > 0
      ? Math.round((rawFirstPassCount / data.summary.scenarios) * 1000) / 10
      : 0);
  const metadataRepairs =
    data.summary.metadata_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.metadata_repairs_applied ??
    0;
  const substantiveRepairs =
    data.summary.substantive_repairs_applied ??
    data.scenario_analysis.validation_disclosure?.substantive_repairs_applied ??
    0;

  const phase7Helpers = {
    pdfSafe,
    ensureSpace,
    formatReadableToken,
    drawSectionHeading,
    drawKpiRow,
    drawExplanationBox,
    drawTable,
  };

  // Executive Brief 1-2 Page Decision Mode
  if (config.reportMode === "executive_brief") {
    drawSectionHeading(c, "Executive Brief", "Key Findings, Frontier Separation & Actions");
    const nEffTotal = data.summary.n_eff_total ?? data.summary.scenarios;
    const divTotal = nEffTotal / Math.max(1, data.summary.scenarios);
    drawKpiRow(c, [
      [
        "Corpus & Effective n",
        `${data.summary.scenarios} (n_eff=${nEffTotal.toFixed(1)})`,
        `div=${divTotal.toFixed(2)} | S=${data.scenario_analysis.speculative_count} E=${data.scenario_analysis.evidence_count} G=${data.scenario_analysis.genetic_count} M=${data.scenario_analysis.multi_asi_count ?? 0}`,
      ],
      [
        "Raw / Post-Repair",
        `${rawFirstPassRate}% / ${wellFormedRate}%`,
        `${data.summary.rejected_scenarios} fail | ${metadataRepairs}m/${substantiveRepairs}s rep`,
      ],
      [
        "Empirical Panel",
        data.empirical_layer?.summary_status ?? "insufficient_data",
        `${data.empirical_layer?.verified_observations_count ?? 0} verified${(data.empirical_layer?.illustrative_seed_count ?? 0) > 0 ? ` | ${data.empirical_layer?.illustrative_seed_count} seed` : ""}`,
      ],
      [
        "External Validity",
        `${data.external_validity?.prospective_resolved_count ?? data.external_validity?.resolved_count ?? 0} prosp | ${data.external_validity?.retrospective_imported_resolved_count ?? data.external_validity?.backfill_resolved_count ?? 0} retro/imp`,
        (data.external_validity?.prospective_resolved_count ?? data.external_validity?.resolved_count ?? 0) < 10
          ? "No calibration claim can be made."
          : data.external_validity?.mean_brier_score !== null &&
            data.external_validity?.mean_brier_score !== undefined
          ? `Brier=${data.external_validity.mean_brier_score.toFixed(4)}${data.external_validity.brier_skill_score !== null && data.external_validity.brier_skill_score !== undefined ? ` | BSS=${data.external_validity.brier_skill_score >= 0 ? "+" : ""}${data.external_validity.brier_skill_score.toFixed(3)}` : ""}`
          : `${data.external_validity?.calibration_status ?? "insufficient_data"}`,
      ],
    ]);

    drawExplanationBox(c,"Readiness gate",data.diagnostic_gate?.publication_state.toUpperCase()??"Assessment unavailable");
    if (config.useFictionalReportNames) {
      drawExplanationBox(c, "Fictional Names Disclosure", FICTIONAL_REPORT_NAMES_LABEL);
    }
    drawExplanationBox(c, "Executive Synthesis", explanations.executiveSynthesis);
    drawExplanationBox(c, "Epistemic legend", RESEARCH_LEGEND + "\n\n" + EPISTEMIC_LEGEND_TEXT);
    drawExplanationBox(
      c,
      "Scenario Generator & LLM Provenance",
      `Observed: ${genModelSummary.observedBreakdown}\nConfigured Ollama Target: ${genModelSummary.configuredTarget}`
    );

    if (data.scenario_analysis.cohort_tiers) {
      const ct = data.scenario_analysis.cohort_tiers;
      drawTable(
        c,
        "Table E1: Central Tendency vs. Optimizer Stress-Test Frontier",
        [
          { header: "Cohort Tier", width: 58 },
          { header: "n (n_eff | div)", width: 42, align: "right", mono: true },
          { header: "Horiz.", width: 18, align: "right", mono: true },
          { header: "Align.", width: 20, align: "right", mono: true },
          { header: "Decep.", width: 20, align: "right", mono: true },
          { header: "Decis.", width: 20, align: "right", mono: true },
        ],
        [ct.central_tendency, ct.stress_test_frontier].map((tier) => [
          tier.label,
          `${tier.count} (${tier.n_eff.toFixed(1)} | d=${tier.diversity_ratio.toFixed(2)})`,
          `${tier.avg_horizon.toFixed(1)}y`,
          tier.avg_alignment_maturity.toFixed(2),
          tier.avg_deception_risk.toFixed(2),
          tier.avg_decisiveness.toFixed(2),
        ])
      );
      drawExplanationBox(c, "Selection Bias Disclosure", ct.selection_disclosure);
    }

    drawTable(
      c,
      "Table E2: Priority Governance & Methodological Actions (P1 / P2)",
      [
        { header: "Pri.", width: 12, mono: true },
        { header: "Area", width: 38, mono: true },
        { header: "Recommended Action", width: 64 },
        { header: "Diagnostic Rationale", width: 64 },
      ],
      observatoryHealth.actions.filter(a=>["P1","P2"].includes(a.priority)).slice(0,5).map((a) => [a.priority, a.area, a.action, a.rationale])
    );

    if (config.customPhaseSpace?.includeInReport) {
      drawFigure3DCustomPhaseSpace(
        c,
        data,
        config,
        config.customPhaseSpace,
        exemplarScenarios
      );
    }

    drawAudience(c,phase7Helpers,data,config,input.research);
    const totalBriefPages = doc.getNumberOfPages();
    const stampDateBrief = new Date(data.generated_at).toISOString().slice(0, 10);
    for (let p = 1; p <= totalBriefPages; p += 1) {
      doc.setPage(p);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(margin, c.pageHeight - 13, margin + contentWidth, c.pageHeight - 13);
      doc.setFont("courier", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(
        pdfSafe(`OASIOS Executive Brief | Author: ${config.author} | License: ${licenseLabel} | ${stampDateBrief}`),
        margin,
        c.pageHeight - 8.5
      );
      doc.text(`Page ${p} of ${totalBriefPages}`, margin + contentWidth, c.pageHeight - 8.5, {
        align: "right",
      });
    }
    const briefFilename = `oasios-executive-brief-${stampDateBrief}.pdf`;
    doc.save(briefFilename);
    return { filename: briefFilename, pageCount: totalBriefPages };
  }

  drawExplanationBox(c, "Epistemic legend", RESEARCH_LEGEND + "\n\n" + EPISTEMIC_LEGEND_TEXT);
  if (config.useFictionalReportNames) {
    drawExplanationBox(c, "Fictional Names Disclosure", FICTIONAL_REPORT_NAMES_LABEL);
  }

  // 01. Executive Summary & Cross-Method Trade-Off Callout
  if (config.includeExecutiveSummary) {
    drawSectionHeading(c, "Section 01", "Executive Overview & Method Comparison");
    drawKpiRow(c, [
      [
        "Experiments / Sets",
        `${data.summary.experiments} / ${data.summary.parameter_sets}`,
        `S=${data.scenario_analysis.speculative_count} E=${data.scenario_analysis.evidence_count} G=${data.scenario_analysis.genetic_count} M=${data.scenario_analysis.multi_asi_count ?? 0}${(data.scenario_analysis.controlled_count ?? 0) > 0 ? ` C=${data.scenario_analysis.controlled_count}*` : ""} (n_eff=${(data.summary.n_eff_total ?? data.summary.scenarios).toFixed(1)})`,
      ],
      [
        "Raw / Post-Repair",
        `${rawFirstPassCount} / ${wellFormedCount} of ${data.summary.scenarios}`,
        `raw ${rawFirstPassRate}% | post ${wellFormedRate}% | ${rejectionRate}% fail`,
      ],
      [
        "Weak Signal Corpus",
        `${data.summary.signals}`,
        `${data.summary.active_sources} feeds (${data.summary.independence_groups ?? "?"} grp) | ${data.summary.high_impact_signals} high`,
      ],
      [
        "Regimes & Trends",
        `${data.summary.distinct_regimes} / ${data.summary.validated_trends}`,
        `${data.summary.provenance_links} links | ${data.summary.total_repairs_applied} repairs`,
      ],
    ]);
    drawExplanationBox(c,"Readiness gate",data.diagnostic_gate?.publication_state.toUpperCase()??"Assessment unavailable");
    drawExplanationBox(c, "Executive Synthesis", explanations.executiveSynthesis);
    drawExplanationBox(
      c,
      "Scenario Generator & LLM Provenance",
      `Observed: ${genModelSummary.observedBreakdown}\nConfigured Ollama Target: ${genModelSummary.configuredTarget}\nHistorical Calibration LLMs: ${genModelSummary.calibrationModels}`
    );
    drawCrossMethodTradeOffBox(c, crossMethod);
    if (data.scenario_analysis.cohort_tiers) {
      const ct = data.scenario_analysis.cohort_tiers;
      const tiers = [
        ct.central_tendency,
        ct.stress_test_frontier,
        ...(ct.controlled_reference && ct.controlled_reference.count > 0
          ? [ct.controlled_reference]
          : []),
      ];
      drawTable(
        c,
        "Table 1S: Central Tendency vs. Optimizer Frontier vs. Controlled Reference",
        [
          { header: "Cohort Tier", width: 58 },
          { header: "n (n_eff | div)", width: 42, align: "right", mono: true },
          { header: "Horiz.", width: 18, align: "right", mono: true },
          { header: "Align.", width: 20, align: "right", mono: true },
          { header: "Decep.", width: 20, align: "right", mono: true },
          { header: "Decis.", width: 20, align: "right", mono: true },
        ],
        tiers.map((tier) => [
          tier.empirical_coverage_ratio === 0
            ? `${tier.label} (0% emp.)`
            : tier.label,
          `${tier.count} (${tier.n_eff.toFixed(1)} | d=${tier.diversity_ratio.toFixed(2)})`,
          `${tier.avg_horizon.toFixed(1)}y`,
          tier.avg_alignment_maturity.toFixed(2),
          tier.avg_deception_risk.toFixed(2),
          tier.avg_decisiveness.toFixed(2),
        ])
      );
    }
  }

  // 02. Data Quality & Observatory Health
  if (config.includeObservatoryHealth) {
    drawObservatoryHealthSection(c, observatoryHealth, data);
  }

  // 03. Signal Intelligence
  if (config.includeSignalAnalysis) {
    drawSectionHeading(
      c,
      "Section 03",
      "Signal Intelligence, Quality Quadrants & Curated Exemplars"
    );
    drawKpiRow(c, [
      [
        "Events / Sources",
        `${data.signal_analysis.summary.unique_event_count ?? data.signal_analysis.summary.total_signals} / ${data.signal_analysis.summary.active_sources}`,
        `${data.signal_analysis.summary.total_signals} raw (${(data.signal_analysis.summary.mean_source_multiplicity ?? 1).toFixed(2)}x mult)`,
      ],
      [
        "High-Impact Quad.",
        `${data.signal_analysis.summary.high_impact_count}`,
        "Rel>=0.50 & Conf>=0.55",
      ],
      [
        "Mean Rel / Conf",
        `${data.signal_analysis.summary.mean_relevance.toFixed(2)} / ${data.signal_analysis.summary.mean_confidence.toFixed(2)}`,
        `${data.signal_analysis.summary.evidence_linked_count} linked signals`,
      ],
      [
        "Trend Validator",
        `${data.signal_analysis.trend_validation.validated_count} passed`,
        `${data.signal_analysis.trend_validation.filtered_noise_terms_count} noise filtered`,
      ],
    ]);

    drawFigure1ASignalChart(c, data);
    drawFigure1BQuadrantScatter(c, data);
    drawExplanationBox(c, "Interpretation of Figures 1A & 1B", explanations.signalGraph);

    drawFigure1CSourceTimelineChart(c, data);
    drawExplanationBox(
      c,
      "Interpretation of Figure 1C",
      explanations.signalSourcesAndTimeline
    );

    drawTable(
      c,
      `Table 1A: Curated Exemplar Weak Signals (n=${data.signal_analysis.exemplar_signals.length} of ${data.signal_analysis.summary.total_signals} Collected)`,
      [
        { header: "Exemplar Role", width: 30, mono: true },
        { header: "Signal Title & Selection Rationale", width: 68 },
        { header: "Domain / Source", width: 42, mono: true },
        { header: "Rel.", width: 13, align: "right", mono: true },
        { header: "Conf.", width: 13, align: "right", mono: true },
        { header: "Links", width: 12, align: "right", mono: true },
      ],
      data.signal_analysis.exemplar_signals.map((s) => [
        s.exemplar_role,
        `${s.title}\n(${s.exemplar_rationale})`,
        `${formatReadableToken(s.classification)}\n${formatReadableToken(s.source_name)}`,
        s.relevance_score.toFixed(3),
        s.confidence_score.toFixed(2),
        String(s.linked_scenarios),
      ])
    );

    if (data.signal_analysis.trends.length > 0) {
      const tv = data.signal_analysis.trend_validation;
      drawTable(
        c,
        `Table 1B: AI/AGI/ASI Thematic Trends (${tv.validator_name}${
          tv.is_overlapping && tv.total_mention_share_pct
            ? ` -- Overlapping mentions sum to ${tv.total_mention_share_pct}%`
            : ""
        })`,
        [
          { header: "Thematic Term", width: 35, mono: true },
          { header: "Dimension", width: 37, mono: true },
          { header: "Signals", width: 14, align: "right", mono: true },
          { header: "Mention %", width: 16, align: "right", mono: true },
          { header: "Mean Rel.", width: 17, align: "right", mono: true },
          { header: "Val.", width: 12, align: "right", mono: true },
          { header: "Classifications", width: 47, mono: true },
        ],
        data.signal_analysis.trends.map((t) => [
          t.topic,
          formatReadableToken(t.domain_dimension ?? "General"),
          String(t.signal_count),
          `${Math.round(t.share * 100)}%`,
          t.mean_relevance.toFixed(3),
          (t.validation_score ?? 0).toFixed(2),
          t.classifications.map(formatReadableToken).join(", "),
        ])
      );
    }

    if (data.signal_analysis.classifier_benchmark) {
      const cb = data.signal_analysis.classifier_benchmark;
      const gate = cb.ai_context_gate;
      const gatePart = gate
        ? ` | AI-Context Gate FNR: ${gate.false_negative_rate_pct}% (${gate.false_negatives}/${gate.ai_positive_count} missed), FPR: ${gate.false_positive_rate_pct}% (${gate.false_positives}/${gate.non_ai_count})`
        : "";
      const substPart =
        cb.macro_f1_substantive_pct !== undefined
          ? ` | Substantive Macro F1 (excl. general_weak_signal): ${cb.macro_f1_substantive_pct}%`
          : "";
      const ciPart = cb.bootstrap_ci95
        ? ` | 95% Boot CI Macro F1: [${cb.bootstrap_ci95.macro_f1_pct[0]}%, ${cb.bootstrap_ci95.macro_f1_pct[1]}%] (B=${cb.bootstrap_ci95.iterations})`
        : "";
      const verPart = cb.classifier_version
        ? ` | Classifier: ${cb.classifier_version} (sha256:${cb.classifier_sha256?.slice(0, 10) ?? "n/a"}, leakage=${cb.leakage_audit?.status ?? "n/a"})`
        : "";
      drawExplanationBox(
        c,
        `External Multi-Label Classifier Evaluation (${cb.benchmark_name}, n=${cb.total_cases})`,
        `Macro F1: ${cb.macro_f1_pct}%${substPart}${ciPart} | Micro F1: ${cb.micro_f1_pct ?? cb.macro_f1_pct}% | Primary Acc: ${cb.primary_accuracy_pct ?? cb.overall_accuracy_pct}% | Multi-Label Jaccard: ${cb.multi_label_jaccard_pct ?? "n/a"}%${gatePart}${verPart}. Sampled across all 6 feed connectors; frozen legacy 24-item self-authored fixture excluded.`
      );

      if (cb.per_class && cb.per_class.length > 0) {
        drawTable(
          c,
          `Table 1B-Eval: External Classifier Per-Class Multi-Label Precision, Recall & F1 (${cb.benchmark_name})`,
          [
            { header: "Outcome Class", width: 52, mono: true },
            { header: "Support", width: 22, align: "right", mono: true },
            { header: "Pred.", width: 20, align: "right", mono: true },
            { header: "Prec %", width: 22, align: "right", mono: true },
            { header: "Recall %", width: 24, align: "right", mono: true },
            { header: "F1 %", width: 20, align: "right", mono: true },
            { header: "Floor", width: 18, align: "right", mono: true },
          ],
          cb.per_class.map((row) => [
            formatReadableToken(row.classification),
            String(row.support),
            String(row.predicted_count ?? "-"),
            `${row.precision_pct}%`,
            `${row.recall_pct}%`,
            `${row.f1_pct}%`,
            row.f1_floor_pct != null ? `${row.f1_floor_pct}%` : "-",
          ])
        );
      }

      if (cb.confusion_matrix && cb.confusion_matrix.labels.length > 0) {
        const shortTag = (l: string) => {
          switch (l) {
            case "ai_capability":
              return "Cap";
            case "alignment_and_safety":
              return "Align";
            case "compute_and_hardware":
              return "Comp";
            case "governance_and_policy":
              return "Gov";
            case "geopolitics_and_security":
              return "Geo";
            case "economic_and_labor":
              return "Econ";
            default:
              return "Resid";
          }
        };
        const labels = cb.confusion_matrix.labels;
        drawTable(
          c,
          `Table 1B-CM: Primary-Class Confusion Matrix (Rows=Expected, Cols=Predicted, n=${cb.total_cases})`,
          [
            { header: "Expected \\ Pred", width: 42, mono: true },
            ...labels.map((l) => ({
              header: shortTag(l),
              width: 19,
              align: "right" as const,
              mono: true,
            })),
          ],
          cb.confusion_matrix.matrix.map((row, rIdx) => [
            shortTag(labels[rIdx] ?? String(rIdx)),
            ...row.map((v) => String(v)),
          ])
        );
      }
    }

    if (
      data.signal_analysis.source_governance &&
      data.signal_analysis.source_governance.sources.length > 0
    ) {
      const sg = data.signal_analysis.source_governance;
      drawTable(
        c,
        `Table 1C: Source Governance, Licenses & Independence Groups (${sg.independence_group_count} Groups)`,
        [
          { header: "Source Feed", width: 36, mono: true },
          { header: "Indep. Group", width: 34, mono: true },
          { header: "Review Status", width: 34, mono: true },
          { header: "License / Terms", width: 52 },
          { header: "Signals", width: 22, align: "right", mono: true },
        ],
        sg.sources.slice(0, 14).map((s) => [
          s.source_name,
          s.independence_group,
          s.review_status,
          s.license_terms,
          `${s.count} (${s.share_pct}%)`,
        ])
      );
    }

    drawExplanationBox(c, "Commentary on Tables 1A, 1B & 1C", explanations.signalTable);
  }

  // 04. Comparative Trajectory Analysis
  if (config.includeComparativeAnalysis) {
    drawSectionHeading(
      c,
      "Section 04",
      "Comparative Trajectory Analysis (Radar, Method Summary & 10-Dim Stats)"
    );
    drawFigure2ARadarChart(c, data);
    drawFigure2BComparativeChart(c, data);
    drawExplanationBox(
      c,
      "Interpretation of Figures 2A & 2B",
      explanations.comparativeGraph
    );

    const ms = data.scenario_analysis.method_summary;
    const ctrlRef = data.scenario_analysis.controlled_reference;
    drawTable(
      c,
      ctrlRef && ctrlRef.count > 0
        ? "Table 2A: Comparative Method Summary (controlled = 0% emp. coverage, excl. pooled)"
        : "Table 2A: Comparative Method Summary (Raw n, Effective n_eff & Well-Formedness)",
      [
        { header: "Method", width: 25.5, mono: true },
        { header: "n (n_eff)", width: 32.0, align: "right", mono: true },
        { header: "Well-F.", width: 14.5, align: "right", mono: true },
        { header: "Reg.", width: 10.5, align: "right", mono: true },
        { header: "8D Disp.", width: 16.0, align: "right", mono: true },
        { header: "Horiz.", width: 15.0, align: "right", mono: true },
        { header: "Decis.", width: 15.5, align: "right", mono: true },
        { header: "Prod.", width: 17.0, align: "right", mono: true },
        { header: "Align.", width: 16.0, align: "right", mono: true },
        { header: "Decep.", width: 16.0, align: "right", mono: true },
      ],
      (
        [
          ["speculative", ms.speculative],
          ["evidence_based", ms.evidence_based],
          ["genetic", ms.genetic],
          ...(ms.multi_asi ? ([["multi_asi", ms.multi_asi]] as const) : []),
          ...(ctrlRef && ctrlRef.count > 0
            ? ([["controlled*", ctrlRef.summary]] as const)
            : []),
        ] as const
      ).map(([method, st]) => {
        const empty = st.count === 0;
        const nEff = st.n_eff ?? st.count;
        const div = st.diversity_ratio ?? nEff / Math.max(1, st.count);
        const warn = !empty && nEff < 10 ? "*" : "";
        return [
          method,
          empty ? "0" : `${st.count} (${nEff.toFixed(1)}|d=${div.toFixed(2)}${warn})`,
          `${st.validated_count}/${st.count}`,
          String(st.distinct_regimes),
          empty ? "--" : st.within_group_dispersion.toFixed(3),
          empty ? "--" : `${st.avg_horizon.toFixed(1)}y`,
          empty ? "--" : st.avg_decisiveness.toFixed(3),
          empty ? "--" : `${st.avg_productivity.toFixed(2)}x`,
          empty ? "--" : st.avg_alignment_maturity.toFixed(3),
          empty ? "--" : st.avg_deception_risk.toFixed(3),
        ];
      })
    );

    const hasGen = (data.scenario_analysis.genetic_count ?? 0) > 0;
    const hasMulti = (data.scenario_analysis.multi_asi_count ?? 0) > 0;
    const formatBootAll = (stat: ReportDataPayload["scenario_analysis"]["parameter_comparison"][number]["all"]) =>
      typeof stat.ci95_lower === "number" && typeof stat.ci95_upper === "number"
        ? `${stat.mean.toFixed(2)} [${stat.ci95_lower.toFixed(2)}-${stat.ci95_upper.toFixed(2)}]`
        : `${stat.mean.toFixed(2)} (${stat.std_dev.toFixed(2)}|±${(stat.ci95_halfwidth ?? 0).toFixed(2)})`;
    drawTable(
      c,
      "Table 2B: 10-Dimension Ontology Distribution Statistics (Mean | Bootstrap 95% CI | Range)",
      hasMulti
        ? [
            { header: "Parameter Metric", width: 34 },
            { header: "All Mean [Boot 95% CI]", width: 34, align: "right", mono: true },
            { header: "Speculative (Min-Max)", width: 27.5, align: "right", mono: true },
            { header: "Evidence (Min-Max)", width: 27.5, align: "right", mono: true },
            { header: "Genetic (Min-Max)", width: 27.5, align: "right", mono: true },
            { header: "Multi-ASI (Min-Max)", width: 27.5, align: "right", mono: true },
          ]
        : [
            { header: "Parameter Metric", width: 38 },
            { header: "All Mean [Boot 95% CI]", width: 38, align: "right", mono: true },
            { header: "Speculative (Min-Max)", width: 34, align: "right", mono: true },
            { header: "Evidence (Min-Max)", width: 34, align: "right", mono: true },
            { header: "Genetic (Min-Max)", width: 34, align: "right", mono: true },
          ],
      data.scenario_analysis.parameter_comparison.map((row) =>
        hasMulti
          ? [
              parameterMeta(row.key)?getParameterLabel(row.key):`${row.label} (${row.unit})`,
              formatBootAll(row.all),
              `${row.speculative.mean.toFixed(2)} (${row.speculative.min.toFixed(2)}-${row.speculative.max.toFixed(2)})`,
              `${row.evidence_based.mean.toFixed(2)} (${row.evidence_based.min.toFixed(2)}-${row.evidence_based.max.toFixed(2)})`,
              hasGen && row.genetic
                ? `${row.genetic.mean.toFixed(2)} (${row.genetic.min.toFixed(2)}-${row.genetic.max.toFixed(2)})`
                : "--",
              row.multi_asi
                ? `${row.multi_asi.mean.toFixed(2)} (${row.multi_asi.min.toFixed(2)}-${row.multi_asi.max.toFixed(2)})`
                : "--",
            ]
          : [
              parameterMeta(row.key)?getParameterLabel(row.key):`${row.label} (${row.unit})`,
              formatBootAll(row.all),
              `${row.speculative.mean.toFixed(2)} (${row.speculative.min.toFixed(2)}-${row.speculative.max.toFixed(2)})`,
              `${row.evidence_based.mean.toFixed(2)} (${row.evidence_based.min.toFixed(2)}-${row.evidence_based.max.toFixed(2)})`,
              hasGen && row.genetic
                ? `${row.genetic.mean.toFixed(2)} (${row.genetic.min.toFixed(2)}-${row.genetic.max.toFixed(2)})`
                : "--",
            ]
      )
    );

    drawExplanationBox(c, "Commentary on Tables 2A & 2B", explanations.comparativeTable);
    const activeConf = crossMethod.confounders.per_method.filter((m) => m.n > 0);
    drawExplanationBox(
      c,
      crossMethod.confounders.model_confounded
        ? "Confounders (Table 2B) — MODEL CONFOUNDED"
        : "Confounders (Table 2B)",
      `${crossMethod.confounders.note}\n${activeConf.map((m) => `${m.method} (n=${m.n}): model=${m.models.join(", ") || "unspecified"} | T=${m.temperatures.length ? m.temperatures.join("/") : "n/a"} | seed=${m.seeds.length ? m.seeds.join("/") : "n/a"}`).join("\n")}`
    );
  }

  // 05. Phase Space, Regimes & Curated Exemplar Index
  if (config.includeRegimeAndMatrix) {
    drawSectionHeading(
      c,
      "Section 05",
      "Scenario Phase Space, Regime Topology & Curated Exemplar Index"
    );
    drawFigure3APhaseSpaceScatter(c, data, exemplarScenarios);
    drawFigure3BAndCRegimes(c, data);
    drawExplanationBox(
      c,
      "Interpretation of Figures 3A, 3B & 3C",
      explanations.phaseSpaceAndRegimeGraph
    );

    if (config.customPhaseSpace?.includeInReport) {
      drawFigure3DCustomPhaseSpace(
        c,
        data,
        config,
        config.customPhaseSpace,
        exemplarScenarios
      );
    }

    drawTable(
      c,
      `Table 3: Curated Exemplar Scenario Index (n=${exemplarScenarios.length} of ${filteredScenarios.length} Scoped Scenarios)`,
      [
        { header: "Exemplar Role", width: 29, mono: true },
        { header: "Scenario Title", width: 41 },
        { header: "Method", width: 27, mono: true },
        { header: "Hor.", width: 10, align: "right", mono: true },
        { header: "Takeoff", width: 27, mono: true },
        { header: "Decis.", width: 11, align: "right", mono: true },
        { header: "Align.", width: 11, align: "right", mono: true },
        { header: "Decep.", width: 11, align: "right", mono: true },
        { header: "Prod.", width: 11, align: "right", mono: true },
      ],
      exemplarScenarios.map((sc) => [
        sc.exemplar_role,
        sc.title,
        formatReadableToken(sc.generation_method),
        `${sc.assembled_data.scenario.target_horizon_years}y`,
        formatReadableToken(sc.assembled_data.scenario.emergence_profile.takeoff_speed),
        Number(sc.structured_data.asi_emergence.strategic_decisiveness).toFixed(2),
        Number(sc.structured_data.alignment_and_control.alignment_maturity).toFixed(2),
        Number(sc.structured_data.alignment_and_control.deception_risk).toFixed(2),
        `${Number(
          sc.structured_data.economic_transformation.productivity_multiplier
        ).toFixed(1)}x`,
      ])
    );

    drawExplanationBox(c, "Commentary on Table 3", explanations.scenarioMatrixTable);
  } else if (config.customPhaseSpace?.includeInReport) {
    drawSectionHeading(
      c,
      "Custom Figure",
      "Custom Multi-Parameter Scenario Phase Space"
    );
    drawFigure3DCustomPhaseSpace(
      c,
      data,
      config,
      config.customPhaseSpace,
      exemplarScenarios
    );
  }

  // 06. Correlations & Provenance Impact
  if (config.includeCorrelationsAndProvenance) {
    drawSectionHeading(
      c,
      "Section 06",
      "Generated Parameter Correlations & Signal Provenance Audit"
    );
    drawFigure4ACorrelationHeatmap(c, data);
    drawFigure4BProvenanceImpact(c, data);
    drawExplanationBox(
      c,
      "Interpretation of Figures 4A & 4B",
      explanations.correlationAndProvenanceGraph
    );
  }

  // 07. Validation & Calibration
  if (config.includeValidationAndCalibration) {
    drawSectionHeading(
      c,
      "Section 07",
      "Schema Well-Formedness Audit & Non-Mock Calibration Benchmarks"
    );
    drawFigure5CalibrationChart(c, data);
    drawExplanationBox(c, "Interpretation of Figure 5", explanations.calibrationGraph);

    drawTable(
      c,
      "Table 5A: Schema & Coherence Well-Formedness Audit",
      [
        { header: "Validation Stage", width: 48, mono: true },
        { header: "Checks", width: 24, align: "right", mono: true },
        { header: "Well-Formed", width: 24, align: "right", mono: true },
        { header: "Well-Formed %", width: 26, align: "right", mono: true },
        { header: "Errors", width: 28, align: "right", mono: true },
        { header: "Warnings", width: 28, align: "right", mono: true },
      ],
      data.scenario_analysis.validation_stages.map((st) => [
        st.stage,
        String(st.checks),
        String(st.passed),
        `${st.pass_rate}%`,
        String(st.errors),
        String(st.warnings),
      ])
    );

    if (data.scenario_analysis.calibration_reports.length > 0) {
      drawTable(
        c,
        "Table 5B: Historical Calibration Runs (reports/*.json -- Mock Excluded from Aggregates)",
        [
          { header: "Calibration File", width: 52, mono: true },
          { header: "Model", width: 30, mono: true },
          { header: "Mode", width: 26, mono: true },
          { header: "Total", width: 16, align: "right", mono: true },
          { header: "First-Pass", width: 22, align: "right", mono: true },
          { header: "Latency", width: 15, align: "right", mono: true },
          { header: "Repair Calls", width: 17, align: "right", mono: true },
        ],
        data.scenario_analysis.calibration_reports.map((rep) => {
          const rate = rep.summary?.rates?.first_pass_valid;
          const lat = rep.summary?.latency_seconds?.all?.mean;
          return [
            rep.filename,
            rep.model,
            rep.mock ? "mock (excluded)" : "real-ollama",
            String(rep.summary?.total ?? "--"),
            typeof rate === "number" ? `${Math.round(rate * 100)}%` : "--",
            typeof lat === "number" ? `${lat.toFixed(1)}s` : "--",
            String(rep.summary?.llm_attempts_total ?? 0),
          ];
        })
      );
    }

    if (
      data.scenario_analysis.optimizer_specs &&
      data.scenario_analysis.optimizer_specs.length > 0
    ) {
      drawTable(
        c,
        "Table 5C: Evolutionary Optimizer Fitness Objectives & Selection Pressure",
        [
          { header: "Objective", width: 28, mono: true },
          { header: "Scen.", width: 14, align: "right", mono: true },
          { header: "Weights (N/D/C/S)", width: 38, mono: true },
          { header: "Significance Formula & Bias", width: 98 },
        ],
        data.scenario_analysis.optimizer_specs.map((opt) => [
          opt.objective,
          String(opt.observed_scenarios),
          `${opt.weights.novelty}/${opt.weights.diversity}/${opt.weights.consistency}/${opt.weights.significance}`,
          formatOptimizerFormula(opt),
        ])
      );
    }

    drawExplanationBox(c, "Commentary on Table 5", explanations.calibrationTable);
  }

  // 07B. Temporal Trajectories & Epistemic Uncertainty
  if (config.includeTrajectoryAndUncertainty) {
    drawTrajectoryAndUncertaintySection(c, trajUncertaintySummary, exemplarScenarios, {
      pdfSafe,
      ensureSpace,
      formatReadableToken,
      drawSectionHeading,
      drawKpiRow,
      drawExplanationBox,
      drawTable,
    });
  }

  // 08. Phased Exemplar Scenario Briefings
  if (config.includeRecentScenarios && phasedBriefings.length > 0) {
    if (c.y > 140) {
      doc.addPage();
      c.y = 20;
    }
    drawSectionHeading(
      c,
      "Section 08",
      `Structured Scenario Briefings (${phasedBriefings.length} Curated Exemplars: Foundations -> Scaling -> Pivot -> Emergence -> Equilibrium)`,
      62
    );
    if (config.useFictionalReportNames) {
      drawExplanationBox(c, "Fictional Names Disclosure", FICTIONAL_REPORT_NAMES_LABEL);
    }

    phasedBriefings.forEach((briefing, idx) => {
      drawScenarioBriefingCard(c, briefing, idx, config.includeScenarioParameters);
    });
  }

  // 09. Limitations & Interpretation Guide
  if (config.includeLimitationsGuide) {
    drawLimitationsSection(c, limitationsGuide);
  }

  // 10. Empirical Layer & Report Provenance Manifest
  if(config.reportMode==="deep_dive")drawEmpiricalAndProvenanceSection(c, data);

  drawAudience(c,phase7Helpers,data,config,input.research);
  // Stamp running header & footer across pages
  const totalPages = doc.getNumberOfPages();
  const stampDate = new Date(data.generated_at).toISOString().slice(0, 10);
  const rawFooterLicense = data.provenance?.attribution.license ?? "MIT License";
  const licenseShort =
    rawFooterLicense === "MIT" ? "MIT License" : rawFooterLicense;
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(pdfSafe(`OASIOS Observatory | ${config.title}`), margin, 11);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(margin, 13, margin + contentWidth, 13);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, c.pageHeight - 13, margin + contentWidth, c.pageHeight - 13);

    doc.setFont("courier", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(
        `OASIOS Analytical Report | Author: ${config.author} | License: ${licenseShort} | ${stampDate}`
      ),
      margin,
      c.pageHeight - 8.5
    );
    doc.text(`Page ${p} of ${totalPages}`, margin + contentWidth, c.pageHeight - 8.5, {
      align: "right",
    });
  }

  const filename = `oasios-${config.reportMode.replaceAll("_","-")}-${stampDate}.pdf`;
  doc.save(filename);
  return { filename, pageCount: totalPages };
}
