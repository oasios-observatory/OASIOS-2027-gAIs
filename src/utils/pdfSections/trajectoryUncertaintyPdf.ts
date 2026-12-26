import type { jsPDF } from "jspdf";
import type { TrajectoryUncertaintyReportSummary } from "../../types";
import type { ExemplarScenarioItem } from "../reportAnalytics";

export interface PdfSectionCursor {
  doc: jsPDF;
  y: number;
  pageWidth: number;
  pageHeight: number;
  margin: number;
  contentWidth: number;
  bottomLimit: number;
}

export interface PdfSectionHelpers {
  pdfSafe: (input: string | number | null | undefined) => string;
  ensureSpace: (c: PdfSectionCursor, neededMm: number) => void;
  formatReadableToken: (value: string) => string;
  drawSectionHeading: (
    c: PdfSectionCursor,
    indexLabel: string,
    title: string,
    minFollowerMm?: number
  ) => void;
  drawKpiRow: (
    c: PdfSectionCursor,
    items: Array<[string, string, string]>
  ) => void;
  drawExplanationBox: (
    c: PdfSectionCursor,
    label: string,
    body: string
  ) => void;
  drawTable: (
    c: PdfSectionCursor,
    caption: string,
    columns: Array<{
      header: string;
      width: number;
      align?: "left" | "right";
      mono?: boolean;
    }>,
    rows: string[][],
    options?: {
      compact?: boolean;
      badgeColumn?: number;
      noUnderscoreBreak?: boolean;
    }
  ) => void;
}

export function drawTrajectoryAndUncertaintySection(
  c: PdfSectionCursor,
  summary: TrajectoryUncertaintyReportSummary | null,
  exemplarScenarios: ExemplarScenarioItem[],
  helpers: PdfSectionHelpers
): void {
  const {
    pdfSafe,
    ensureSpace,
    formatReadableToken,
    drawSectionHeading,
    drawKpiRow,
    drawExplanationBox,
    drawTable,
  } = helpers;

  drawSectionHeading(
    c,
    "Section 07B",
    "Temporal Trajectory Dynamics & Epistemic Uncertainty Quantification"
  );

  if (!summary || summary.scenarios_covered === 0) {
    drawExplanationBox(
      c,
      "Trajectory & Uncertainty Scope",
      "No temporal trajectory or uncertainty quantification records were present for the active report filter."
    );
    return;
  }

  drawKpiRow(c, [
    [
      "Mean Heuristic Confidence",
      `${(summary.mean_overall_confidence * 100).toFixed(1)}%`,
      `Mean width = ${summary.mean_interval_width.toFixed(3)}`,
    ],
    [
      "Empirical Coverage",
      `${(summary.empirical_coverage_ratio * 100).toFixed(1)}%`,
      "Signal share + 0.7 x ecosystem share",
    ],
    [
      "Peak Flashpoint",
      summary.mean_peak_flashpoint_risk.toFixed(3),
      "Mean trajectory peak (0-1)",
    ],
    [
      "Max Align. Lag",
      summary.mean_max_alignment_lag.toFixed(3),
      `${summary.scenarios_covered} scenarios profiled`,
    ],
  ]);

  // Figure 6: Vector Bar Chart comparing Mean Confidence, Empirical Coverage & Peak Flashpoint Risk by Method
  if (summary.by_method.length > 0) {
    const chartH = 22 + summary.by_method.length * 16;
    ensureSpace(c, chartH + 8);
    const { doc, margin, contentWidth } = c;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      "Figure 6: Epistemic Confidence, Empirical Coverage & Peak Flashpoint Risk by Method",
      margin,
      c.y
    );
    c.y += 4;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, c.y, contentWidth, chartH, 1.5, 1.5, "FD");

    // Legend row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setFillColor(79, 70, 229);
    doc.rect(margin + 4, c.y + 3.5, 3, 2.5, "F");
    doc.setTextColor(51, 65, 85);
    doc.text("Confidence", margin + 8.5, c.y + 5.7);

    doc.setFillColor(5, 150, 105);
    doc.rect(margin + 31, c.y + 3.5, 3, 2.5, "F");
    doc.text("Empirical Coverage", margin + 35.5, c.y + 5.7);

    doc.setFillColor(225, 29, 72);
    doc.rect(margin + 68, c.y + 3.5, 3, 2.5, "F");
    doc.text("Peak Flashpoint Risk", margin + 72.5, c.y + 5.7);

    const barStartX = margin + 38;
    const maxBarW = contentWidth - 78;

    summary.by_method.forEach((m, idx) => {
      const rowY = c.y + 10 + idx * 15.5;
      doc.setFont("courier", "bold");
      doc.setFontSize(7.4);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafe(m.method), margin + 4, rowY + 4.5);

      // Confidence bar
      doc.setFillColor(226, 232, 240);
      doc.rect(barStartX, rowY, maxBarW, 2.8, "F");
      doc.setFillColor(79, 70, 229);
      doc.rect(barStartX, rowY, Math.max(2, maxBarW * m.mean_confidence), 2.8, "F");

      // Empirical coverage bar
      doc.setFillColor(226, 232, 240);
      doc.rect(barStartX, rowY + 3.6, maxBarW, 2.8, "F");
      doc.setFillColor(5, 150, 105);
      doc.rect(
        barStartX,
        rowY + 3.6,
        Math.max(1.5, maxBarW * m.empirical_coverage_ratio),
        2.8,
        "F"
      );

      // Flashpoint bar
      doc.setFillColor(226, 232, 240);
      doc.rect(barStartX, rowY + 7.2, maxBarW, 2.8, "F");
      doc.setFillColor(225, 29, 72);
      doc.rect(
        barStartX,
        rowY + 7.2,
        Math.max(2, maxBarW * m.mean_peak_flashpoint_risk),
        2.8,
        "F"
      );

      doc.setFont("courier", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(51, 65, 85);
      doc.text(
        pdfSafe(
          `C=${Math.round(m.mean_confidence * 100)}% E=${Math.round(
            m.empirical_coverage_ratio * 100
          )}% F=${m.mean_peak_flashpoint_risk.toFixed(2)}`
        ),
        margin + contentWidth - 4,
        rowY + 6.2,
        { align: "right" }
      );
    });

    c.y += chartH + 5;
  }

  // Figure 6B: Overlaid Phase-Aligned Trajectory Curves with Uncertainty Bands (Exemplars)
  const curveScenarios = exemplarScenarios
    .filter((sc) => (sc.assembled_data.trajectory?.phases?.length ?? 0) >= 2)
    .slice(0, 4);
  if (curveScenarios.length > 0) {
    const plotH = 58;
    ensureSpace(c, plotH + 14);
    const { doc, margin, contentWidth } = c;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.0);
    doc.setTextColor(15, 23, 42);
    doc.text(
      pdfSafe(
        `Figure 6B: Overlaid Phase-Aligned Flashpoint Risk Curves with Uncertainty Bands (n=${curveScenarios.length} exemplars)`,
      ),
      margin,
      c.y,
    );
    c.y += 3.5;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, c.y, contentWidth, plotH, 1.5, 1.5, "FD");

    const padL = 14;
    const padR = 6;
    const padT = 8;
    const padB = 13;
    const plotX = margin + padL;
    const plotY = c.y + padT;
    const plotW = contentWidth - padL - padR;
    const innerH = plotH - padT - padB;

    const toX = (phaseIdx: number, count: number) =>
      count <= 1 ? plotX + plotW / 2 : plotX + (phaseIdx / (count - 1)) * plotW;
    const toY = (val: number) =>
      plotY + innerH * (1 - Math.max(0, Math.min(1, val)));

    // Gridlines (0.00 to 1.00)
    doc.setFont("courier", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
      const gy = toY(tick);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.text(tick.toFixed(2), plotX - 2, gy + 1.0, { align: "right" });
    }

    const phaseLabels = ["Baseline", "Catalyst", "Accel.", "Inflection", "Stabiliz."];
    phaseLabels.forEach((lbl, i) => {
      const gx = toX(i, phaseLabels.length);
      doc.setTextColor(71, 85, 105);
      doc.text(lbl, gx, plotY + innerH + 4.0, { align: "center" });
    });

    const palette: Array<{
      rgb: [number, number, number];
      dash: number[];
    }> = [
      { rgb: [7, 109, 112], dash: [] },
      { rgb: [79, 70, 229], dash: [2.0, 1.0] },
      { rgb: [180, 83, 9], dash: [3.2, 1.0] },
      { rgb: [190, 18, 60], dash: [1.0, 1.0] },
    ];

    // Draw uncertainty bands (dashed outer envelopes + vertical error whiskers) first, then curves
    curveScenarios.forEach((sc, sIdx) => {
      const phases = sc.assembled_data.trajectory!.phases;
      const style = palette[sIdx % palette.length];
      doc.setDrawColor(...style.rgb);
      doc.setFillColor(...style.rgb);

      // Uncertainty whiskers at each phase point
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([0.5, 0.6], 0);
      phases.forEach((ph, i) => {
        const px = toX(i, phases.length);
        const yLow = toY(ph.flashpoint_risk.low);
        const yHigh = toY(ph.flashpoint_risk.high);
        if (Math.abs(yLow - yHigh) > 0.3) {
          doc.line(px, yLow, px, yHigh);
        }
      });

      // Central trajectory curve
      doc.setLineWidth(0.55);
      doc.setLineDashPattern(style.dash, 0);
      for (let i = 0; i < phases.length - 1; i += 1) {
        doc.line(
          toX(i, phases.length),
          toY(phases[i].flashpoint_risk.value),
          toX(i + 1, phases.length),
          toY(phases[i + 1].flashpoint_risk.value),
        );
      }
      doc.setLineDashPattern([], 0);
      phases.forEach((ph, i) => {
        doc.circle(toX(i, phases.length), toY(ph.flashpoint_risk.value), 0.75, "F");
      });
    });

    // Legend along bottom edge
    const legY = c.y + plotH - 3.0;
    let lx = margin + 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.7);
    const maxItemW = (contentWidth - 8) / curveScenarios.length;
    curveScenarios.forEach((sc, sIdx) => {
      const style = palette[sIdx % palette.length];
      doc.setDrawColor(...style.rgb);
      doc.setLineWidth(0.55);
      doc.setLineDashPattern(style.dash, 0);
      doc.line(lx, legY - 0.8, lx + 5.5, legY - 0.8);
      doc.setLineDashPattern([], 0);
      doc.setTextColor(51, 65, 85);
      const shortRole = pdfSafe(sc.exemplar_role.replaceAll("_", " ").slice(0, 18));
      doc.text(shortRole, lx + 6.8, legY);
      lx += maxItemW;
    });

    c.y += plotH + 5;
  }

  // Table 6A: Method Trajectory & Epistemic Breakdown
  if (summary.by_method.length > 0) {
    drawTable(
      c,
      "Table 6A: Epistemic Coverage & Temporal Dynamics by Generation Methodology",
      [
        { header: "Method", width: 28, mono: true },
        { header: "n", width: 12, align: "right", mono: true },
        { header: "Conf.", width: 20, align: "right", mono: true },
        { header: "Emp. Cov.", width: 22, align: "right", mono: true },
        { header: "Peak Risk", width: 22, align: "right", mono: true },
        { header: "Align Lag", width: 22, align: "right", mono: true },
        { header: "Dominant Regime", width: 52, mono: true },
      ],
      summary.by_method.map((m) => [
        m.method,
        String(m.count),
        `${(m.mean_confidence * 100).toFixed(1)}%`,
        `${(m.empirical_coverage_ratio * 100).toFixed(1)}%`,
        m.mean_peak_flashpoint_risk.toFixed(3),
        m.mean_alignment_lag.toFixed(3),
        formatReadableToken(m.dominant_regime),
      ])
    );
  }

  // Table 6B: Exemplar Scenario Trajectory Index
  const profiledExemplars = exemplarScenarios.filter(
    (sc) =>
      sc.assembled_data.trajectory &&
      sc.assembled_data.uncertainty_quantification
  );
  if (profiledExemplars.length > 0) {
    drawTable(
      c,
      "Table 6B: Curated Exemplar Scenario Trajectories & Uncertainty Scores",
      [
        { header: "Role", width: 28, mono: true },
        { header: "Scenario Title", width: 60 },
        { header: "Transition Regime", width: 34, mono: true },
        { header: "Peak Risk (Yr)", width: 22, align: "right", mono: true },
        { header: "Lag", width: 15, align: "right", mono: true },
        { header: "Conf.", width: 19, align: "right", mono: true },
      ],
      profiledExemplars.map((sc) => {
        const uq = sc.assembled_data.uncertainty_quantification!;
        const tr = sc.assembled_data.trajectory!;
        return [
          sc.exemplar_role,
          sc.title,
          formatReadableToken(tr.transition_regime),
          `${tr.peak_flashpoint_risk.toFixed(2)} (${tr.peak_flashpoint_year})`,
          tr.max_alignment_lag.toFixed(2),
          `${(uq.overall_confidence * 100).toFixed(1)}%`,
        ];
      })
    );
  }

  const regimeSummary = summary.transition_regimes
    .map(
      (r) =>
        `${formatReadableToken(r.regime)} (${r.count}/${summary.scenarios_covered})`
    )
    .join(", ");
  drawExplanationBox(
    c,
    "Epistemic & Temporal Methodological Note",
    `Empirical coverage weights signal-anchored inputs at 1.0 and simulated ecosystem-derived inputs at 0.7. Controlled scenarios have zero empirical coverage by design. Transition regimes in scope: ${regimeSummary}.`
  );
}
