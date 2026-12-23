import {getParameterLabel} from "../parameterLabels.ts";
import type { SignalItem } from "../../types";
import type {
  ReportDataPayload,
  ReportSimulationLabSummary,
  ReportTimeSeriesDynamics,
} from "../reportAnalytics";
import {
  computeSignalPhaseSpaceLayout,
  enrichSignalsForPhaseSpace,
  SIGNAL_DIMENSION_META_BY_KEY,
  type SignalDimensionKey,
} from "../signalPhaseSpaceCatalog";
import type { PdfSectionCursor, PdfSectionHelpers } from "./trajectoryUncertaintyPdf";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [100, 116, 139];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function drawSignalPhaseSpaceFigure(
  c: PdfSectionCursor,
  data: ReportDataPayload,
  helpers: PdfSectionHelpers
): void {
  const { doc, margin, contentWidth } = c;
  const { pdfSafe, ensureSpace, drawExplanationBox } = helpers;

  const scatter = data.signal_analysis.scatter_points ?? [];
  if (scatter.length === 0) return;

  const xKey: SignalDimensionKey = "confidence_score";
  const yKey: SignalDimensionKey = "relevance_score";
  const sizeKey: SignalDimensionKey = "event_cluster_multiplicity";
  const xMeta = SIGNAL_DIMENSION_META_BY_KEY[xKey];
  const yMeta = SIGNAL_DIMENSION_META_BY_KEY[yKey];
  const sizeMeta = SIGNAL_DIMENSION_META_BY_KEY[sizeKey];

  const syntheticSignals: SignalItem[] = scatter.map((pt) => ({
    id: pt.id,
    title: pt.title,
    description: null,
    source_name: pt.source_name,
    source_url: null,
    publication_date: pt.publication_date,
    signal_type: "article",
    classification: pt.classification,
    relevance_score: pt.relevance_score,
    confidence_score: pt.confidence_score,
    content: "",
    metadata: {},
  }));

  const enriched = enrichSignalsForPhaseSpace({
    signals: syntheticSignals,
    signalAnalysis: {
      ...data.signal_analysis,
      classifications: data.signal_analysis.classifications.map((cl) => ({ ...cl })),
    } as unknown as import("../../types").AnalysisSuiteData["signal_analysis"],
  });

  const figH = 68;
  ensureSpace(c, figH + 26);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.4);
  doc.setTextColor(15, 23, 42);
  doc.text(
    pdfSafe(
      `Figure 1D: Signal Phase Space (${yMeta.shortLabel} vs. ${xMeta.shortLabel}, Size=${sizeMeta.shortLabel}, Color=Review Tier)`
    ),
    margin,
    c.y
  );
  c.y += 3.5;

  const boxY = c.y;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, boxY, contentWidth, figH, 1.2, 1.2, "FD");

  const padL = 16;
  const padR = 6;
  const padT = 8;
  const padB = 13;
  const plotW = contentWidth - padL - padR;
  const plotH = figH - padT - padB;
  const originX = margin + padL;
  const originY = boxY + padT;

  const layout = computeSignalPhaseSpaceLayout(enriched, {
    xKey,
    yKey,
    sizeKey,
    colorBy: "review_tier",
    width: plotW,
    height: plotH,
    padL: 0,
    padR: 0,
    padT: 0,
    padB: 0,
  });

  // Gridlines & ticks
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.18);
  doc.setFont("courier", "normal");
  doc.setFontSize(6.2);
  doc.setTextColor(100, 116, 139);

  for (const t of layout.yTicks) {
    const py = originY + t.pos;
    doc.line(originX, py, originX + plotW, py);
    doc.text(pdfSafe(t.label), originX - 2, py + 1.0, { align: "right" });
  }
  for (const t of layout.xTicks) {
    const px = originX + t.pos;
    doc.line(px, originY, px, originY + plotH);
    doc.text(pdfSafe(t.label), px, originY + plotH + 3.4, { align: "center" });
  }

  // Axis frame
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(originX, originY, plotW, plotH, "S");

  // Axis labels (dynamically derived from signalPhaseSpaceCatalog)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.0);
  doc.setTextColor(51, 65, 85);
  doc.text(
    pdfSafe(`${xMeta.label} ${xMeta.unit}`),
    originX + plotW / 2,
    originY + plotH + 8.5,
    { align: "center" }
  );
  doc.text(
    pdfSafe(`${yMeta.label} ${yMeta.unit}`),
    margin + 5.0,
    originY + plotH / 2,
    { align: "center", angle: 90 }
  );

  // Legend top-right
  let lx = margin + contentWidth - padR;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  for (const item of [...layout.colorLegend].reverse()) {
    const labelText = pdfSafe(`${item.label.split(" (")[0]} (${item.count})`);
    const textW = doc.getTextWidth(labelText);
    lx -= textW;
    doc.setTextColor(71, 85, 105);
    doc.text(labelText, lx, boxY + 5.0);
    lx -= 3.2;
    const [r, g, b] = hexToRgb(item.color);
    doc.setFillColor(r, g, b);
    doc.circle(lx + 1, boxY + 4.1, 1.1, "F");
    lx -= 4.2;
  }

  // Plot bubbles (scale px radius down to mm)
  for (const pt of layout.points) {
    const cx = originX + pt.cx;
    const cy = originY + pt.cy;
    const rMm = Math.max(0.85, Math.min(2.6, pt.r * 0.16));
    const [r, g, b] = hexToRgb(pt.color);
    doc.setFillColor(r, g, b);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.15);
    doc.circle(cx, cy, rMm, "FD");
  }

  c.y += figH + 3.5;

  const verifiedCount = enriched.filter((d) => !d.is_unverified).length;
  const unverifiedCount = enriched.length - verifiedCount;
  const clusteredCount = enriched.filter(
    (d) => d.event_cluster_multiplicity > 1
  ).length;
  const highPriorityCount = enriched.filter(
    (d) => d.relevance_score >= 0.5 && d.confidence_score >= 0.55
  ).length;

  drawExplanationBox(
    c,
    "Interpretation of Figure 1D (Signal Phase Space)",
    `Plots ${enriched.length} signal(s) on ${xMeta.label} ${xMeta.unit} (X) versus ${yMeta.label} ${yMeta.unit} (Y), sized by ${sizeMeta.label} and colored by governance review tier (${verifiedCount} verified-tier, ${unverifiedCount} unverified/crowd-tier). ${highPriorityCount} signal(s) fall in the high-priority quadrant (rel >= 0.50, conf >= 0.55), and ${clusteredCount} belong to multi-source event clusters.`
  );
}

export function drawSimulationLabSection(
  c: PdfSectionCursor,
  summary: ReportSimulationLabSummary | null | undefined,
  helpers: PdfSectionHelpers
): void {
  const {
    ensureSpace,
    formatReadableToken,
    drawSectionHeading,
    drawKpiRow,
    drawExplanationBox,
    drawTable,
  } = helpers;

  drawSectionHeading(
    c,
    "Section 11",
    "Simulation Lab Findings: Sensitivity, Robustness & Tipping-Point Slice"
  );

  if (!summary) {
    drawExplanationBox(
      c,
      "Simulation Lab Status: no_sweep_saved",
      "no_sweep_saved: No persisted Simulation Lab sweep summary is currently stored for this workspace. Open the Simulation Lab panel under Analysis, run a multi-seed sweep (with 2D interaction heatmap and optional method-normalized comparison), and click Save Summary to embed Morris drivers, robustness envelopes, and tipping-point slices in future reports."
    );
    return;
  }

  const m = summary.manifest;
  const h = summary.replication_headline;
  const targetMean = h.target_mean;

  drawKpiRow(c, [
    [
      "Replicates / Seed",
      `r=${h.replicates} | s=${m.seed}`,
      `${m.source_mode} (n=${m.sample_size})`,
    ],
    [
      `Target (${formatReadableToken(h.target_metric)})`,
      targetMean.mean.toFixed(3),
      `95% CI [${targetMean.ci95_low.toFixed(3)}, ${targetMean.ci95_high.toFixed(3)}]`,
    ],
    [
      "Attractors (k / Sil.)",
      `k=${summary.attractors_summary.selected_k} / ${summary.attractors_summary.silhouette_score.toFixed(2)}`,
      `Gower=${summary.attractors_summary.mean_pairwise_gower.toFixed(2)}`,
    ],
    [
      "Repair Rate",
      `${h.repair_rate_pct.mean.toFixed(1)}%`,
      `95% CI [${h.repair_rate_pct.ci95_low.toFixed(1)}%, ${h.repair_rate_pct.ci95_high.toFixed(1)}%]`,
    ],
  ]);

  if (summary.top_sensitivity.length > 0) {
    drawTable(
      c,
      `Table 11A: Top Morris Elementary-Effect Sensitivity Drivers (n=${summary.top_sensitivity.length})`,
      [
        { header: "Parameter", width: 64 },
        { header: "Type", width: 24, mono: true },
        { header: "mu*", width: 26, align: "right", mono: true },
        { header: "sigma", width: 26, align: "right", mono: true },
        { header: "Norm. Imp.", width: 38, align: "right", mono: true },
      ],
      summary.top_sensitivity.map((r) => [
        getParameterLabel(r.key),
        r.param_type,
        r.mu_star.toFixed(4),
        r.sigma.toFixed(4),
        `${r.normalized_importance.toFixed(1)}%`,
      ])
    );
  }

  // Robustness envelope & basins
  drawTable(
    c,
    "Table 11B: Multi-Seed Noise Robustness Envelope (Mean, Median & 95% Bootstrap CI)",
    [
      { header: "Metric", width: 62 },
      { header: "Mean", width: 28, align: "right", mono: true },
      { header: "Median", width: 28, align: "right", mono: true },
      { header: "95% CI Low", width: 30, align: "right", mono: true },
      { header: "95% CI High", width: 30, align: "right", mono: true },
    ],
    [
      [
        "Max Alignment Lag",
        h.max_alignment_lag.mean.toFixed(3),
        h.max_alignment_lag.median.toFixed(3),
        h.max_alignment_lag.ci95_low.toFixed(3),
        h.max_alignment_lag.ci95_high.toFixed(3),
      ],
      [
        "Peak Flashpoint Risk",
        h.peak_flashpoint_risk.mean.toFixed(3),
        h.peak_flashpoint_risk.median.toFixed(3),
        h.peak_flashpoint_risk.ci95_low.toFixed(3),
        h.peak_flashpoint_risk.ci95_high.toFixed(3),
      ],
      [
        "Target Horizon (Years)",
        h.horizon_years.mean.toFixed(2),
        h.horizon_years.median.toFixed(2),
        h.horizon_years.ci95_low.toFixed(2),
        h.horizon_years.ci95_high.toFixed(2),
      ],
      [
        "Deception Risk",
        h.deception_risk.mean.toFixed(3),
        h.deception_risk.median.toFixed(3),
        h.deception_risk.ci95_low.toFixed(3),
        h.deception_risk.ci95_high.toFixed(3),
      ],
      [
        "Repair Rate (%)",
        h.repair_rate_pct.mean.toFixed(1),
        h.repair_rate_pct.median.toFixed(1),
        h.repair_rate_pct.ci95_low.toFixed(1),
        h.repair_rate_pct.ci95_high.toFixed(1),
      ],
    ]
  );

  // Method comparison (acts as method ablation summary when available)
  if (summary.method_comparison && summary.method_comparison.length > 0) {
    drawTable(
      c,
      "Table 11C: Method-Normalized Comparison (Deterministic Local Engine, Zero LLM Calls)",
      [
        { header: "Method", width: 34, mono: true },
        { header: "n", width: 14, align: "right", mono: true },
        { header: "Horizon (y)", width: 26, align: "right", mono: true },
        { header: "Align. Mat.", width: 26, align: "right", mono: true },
        { header: "Deception", width: 26, align: "right", mono: true },
        { header: "Flashpoint", width: 26, align: "right", mono: true },
        { header: "Repair %", width: 26, align: "right", mono: true },
      ],
      summary.method_comparison.map((mc) => [
        mc.method,
        String(mc.n ?? 0),
        Number(mc.mean_horizon_years ?? 0).toFixed(1),
        Number(mc.mean_alignment_maturity ?? 0).toFixed(2),
        Number(mc.mean_deception_risk ?? 0).toFixed(2),
        Number(mc.mean_peak_flashpoint_risk ?? 0).toFixed(2),
        `${Number(mc.repair_rate_pct ?? 0).toFixed(1)}%`,
      ])
    );
  }

  // 2D Tipping-Point Slice Summary
  const hm = summary.heatmap_summary;
  ensureSpace(c, 34);
  const edgeText =
    hm.top_tipping_edges.length > 0
      ? hm.top_tipping_edges
          .map(
            (e) =>
              `(${e.from_x.toFixed(2)},${e.from_y.toFixed(2)})->(${e.to_x.toFixed(2)},${e.to_y.toFixed(2)}) delta=${e.delta >= 0 ? "+" : ""}${e.delta.toFixed(3)}${e.regime_changed ? " [regime switch]" : ""}`
          )
          .join(" | ")
      : "No steep tipping edges flagged.";
  const basinMix = hm.basin_counts
    .map((b) => `${b.label}: ${b.count} cells (${b.share_pct}%)`)
    .join(", ");
  drawExplanationBox(
    c,
    `2D Tipping-Point Slice: ${hm.x_label} x ${hm.y_label} (${hm.resolution}x${hm.resolution}, metric=${hm.metric})`,
    `Range: ${hm.min_value.toFixed(3)} to ${hm.max_value.toFixed(3)} | Repaired cells: ${hm.repair_cell_count} | ${hm.ridge_summary}\nTop tipping edges: ${edgeText}\nBasin distribution: ${basinMix || "n/a"}\nDisclosure: ${summary.disclosure}`
  );
}

export function drawTimeSeriesDynamicsSection(
  c: PdfSectionCursor,
  ts: ReportTimeSeriesDynamics | null | undefined,
  helpers: PdfSectionHelpers
): void {
  const { doc, margin, contentWidth } = c;
  const {
    pdfSafe,
    ensureSpace,
    drawSectionHeading,
    drawKpiRow,
    drawExplanationBox,
    drawTable,
  } = helpers;

  drawSectionHeading(
    c,
    "Section 12",
    "Time-Series & Signal Dynamics (Deduplicated Velocity, Bursts & Lag Alignment)"
  );

  if (!ts || ts.summary.total_deduplicated_signals === 0) {
    drawExplanationBox(
      c,
      "Time-Series Dynamics Scope",
      "No dated signals were available to compute weekly velocity, changepoints, or empirical lag cross-correlations."
    );
    return;
  }

  const s = ts.summary;
  drawKpiRow(c, [
    [
      "Deduped Signals",
      String(s.total_deduplicated_signals),
      `${s.total_duplicates_excluded} cluster dupes excluded`,
    ],
    [
      "Diversity-Adj / Bin",
      s.mean_diversity_adjusted_per_bucket.toFixed(2),
      `${s.distinct_independence_groups} indep. groups`,
    ],
    [
      "Trend Velocity",
      `${s.velocity_count.slope_per_bucket >= 0 ? "+" : ""}${s.velocity_count.slope_per_bucket.toFixed(2)}/bin`,
      `${s.velocity_count.direction} (R^2=${s.velocity_count.r_squared.toFixed(2)})`,
    ],
    [
      "Changepoints / Bias",
      `${ts.changepoints.length} / ${ts.feed_coverage_bias.length}`,
      `${s.unverified_share_pct}% unverified share`,
    ],
  ]);

  // Figure 12A: Vector bar + diversity-adjusted line + rolling mean + changepoints
  if (ts.series.length > 0) {
    const figH = 58;
    ensureSpace(c, figH + 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.4);
    doc.setTextColor(15, 23, 42);
    doc.text(
      pdfSafe(
        `Figure 12A: ${ts.parameters.bucket}-Bucketed Signal Volume, Diversity-Adjusted Activity & ${ts.parameters.window_days}d Rolling Mean`
      ),
      margin,
      c.y
    );
    c.y += 3.5;

    const boxY = c.y;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, boxY, contentWidth, figH, 1.2, 1.2, "FD");

    const padL = 14;
    const padR = 6;
    const padT = 8;
    const padB = 11;
    const plotW = contentWidth - padL - padR;
    const plotH = figH - padT - padB;
    const ox = margin + padL;
    const oy = boxY + padT;
    const maxY = Math.max(
      1,
      ...ts.series.map((p) => Math.max(p.count, p.diversity_adjusted_count, p.rolling_count))
    );
    const yPos = (v: number) => oy + plotH - (v / maxY) * plotH;
    const step = plotW / ts.series.length;
    const barW = Math.max(1.2, Math.min(6.0, step * 0.62));
    const cpSet = new Map(ts.changepoints.map((cp) => [cp.bucket, cp]));

    // Gridlines
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.18);
    doc.setFont("courier", "normal");
    doc.setFontSize(6.0);
    doc.setTextColor(100, 116, 139);
    for (const frac of [0, 0.5, 1]) {
      const py = oy + plotH - frac * plotH;
      doc.line(ox, py, ox + plotW, py);
      doc.text(String(Math.round(maxY * frac * 10) / 10), ox - 1.8, py + 0.9, {
        align: "right",
      });
    }

    // Bars
    ts.series.forEach((p, idx) => {
      const cx = ox + idx * step + step / 2;
      const h = (p.count / maxY) * plotH;
      if (p.bias_flags.length > 0) {
        doc.setFillColor(251, 191, 36);
      } else {
        doc.setFillColor(203, 213, 225);
      }
      doc.rect(cx - barW / 2, yPos(p.count), barW, Math.max(0, h), "F");
    });

    // Diversity-adjusted line (indigo)
    doc.setDrawColor(79, 70, 229);
    doc.setLineWidth(0.5);
    for (let i = 1; i < ts.series.length; i += 1) {
      const x1 = ox + (i - 1) * step + step / 2;
      const y1 = yPos(ts.series[i - 1].diversity_adjusted_count);
      const x2 = ox + i * step + step / 2;
      const y2 = yPos(ts.series[i].diversity_adjusted_count);
      doc.line(x1, y1, x2, y2);
    }

    // Rolling mean line (emerald)
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.45);
    for (let i = 1; i < ts.series.length; i += 1) {
      const x1 = ox + (i - 1) * step + step / 2;
      const y1 = yPos(ts.series[i - 1].rolling_count);
      const x2 = ox + i * step + step / 2;
      const y2 = yPos(ts.series[i].rolling_count);
      doc.line(x1, y1, x2, y2);
    }

    // Changepoint dots
    ts.series.forEach((p, idx) => {
      const cp = cpSet.get(p.bucket);
      if (!cp) return;
      const cx = ox + idx * step + step / 2;
      const cy = Math.max(oy + 1.5, yPos(Math.max(p.count, p.diversity_adjusted_count)) - 1.5);
      if (cp.direction === "up") doc.setFillColor(225, 29, 72);
      else doc.setFillColor(2, 132, 199);
      doc.circle(cx, cy, 1.2, "F");
    });

    // X ticks
    const tickStride = Math.max(1, Math.ceil(ts.series.length / 6));
    doc.setFont("courier", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    ts.series.forEach((p, idx) => {
      if (idx % tickStride !== 0 && idx !== ts.series.length - 1) return;
      const cx = ox + idx * step + step / 2;
      doc.text(pdfSafe(p.bucket), cx, oy + plotH + 3.8, { align: "center" });
    });

    // Y axis title
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(51, 65, 85);
    doc.text("Signals / Bin", margin + 4.5, oy + plotH / 2, {
      align: "center",
      angle: 90,
    });

    // Compact legend
    doc.setFontSize(5.8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      "Bars: Deduped (amber = bias-flagged) | Indigo: Diversity-Adj | Emerald: Rolling Mean | Dots: Changepoints",
      ox,
      boxY + 4.8
    );

    c.y += figH + 4;
  }

  if (ts.changepoints.length > 0) {
    drawTable(
      c,
      `Table 12A: Detected Bursts / Changepoints (|z|>=${ts.parameters.z_threshold}, CUSUM>=${ts.parameters.cusum_threshold})`,
      [
        { header: "Bucket", width: 24, mono: true },
        { header: "Type", width: 22, mono: true },
        { header: "n / div", width: 20, align: "right", mono: true },
        { header: "z / CUSUM", width: 26, align: "right", mono: true },
        { header: "Top Contributing Signal & Domain", width: 86 },
      ],
      ts.changepoints.slice(0, 10).map((cp) => [
        cp.bucket,
        cp.kind,
        `${cp.count}/${cp.diversity_adjusted_count.toFixed(1)}`,
        `${cp.z_score.toFixed(1)}/${cp.cusum_score.toFixed(1)}`,
        `${cp.top_signals[0]?.title ?? "--"} (${cp.top_signals[0]?.classification ?? cp.top_domains[0]?.domain ?? "general"})`,
      ]),
      { compact: true }
    );
  }

  if (ts.cross_correlations.length > 0) {
    drawTable(
      c,
      `Table 12B: Empirical Indicator Lag Cross-Correlation (verified_external only; ${ts.illustrative_seed_excluded_count} seed rows excluded)`,
      [
        { header: "Indicator", width: 46, mono: true },
        { header: "Status", width: 34, align: "right" },
        { header: "Overlap", width: 18, align: "right", mono: true },
        { header: "Best Lag", width: 20, align: "right", mono: true },
        { header: "Spearman rho", width: 28, align: "right", mono: true },
        { header: "Pearson r", width: 32, align: "right", mono: true },
      ],
      ts.cross_correlations.map((cc) => [
        cc.indicator_id ?? "--",
        cc.status === "insufficient_data" ? "insufficient data" : cc.status,
        `${cc.max_overlap_n}/${cc.min_overlap}`,
        cc.best_lag_days !== null ? `${cc.best_lag_days}d` : "--",
        cc.best_spearman_rho !== null ? cc.best_spearman_rho.toFixed(3) : "--",
        cc.best_pearson_r !== null ? cc.best_pearson_r.toFixed(3) : "--",
      ]),
      { compact: true, badgeColumn: 1, noUnderscoreBreak: true }
    );
  } else {
    drawExplanationBox(
      c,
      "Empirical Lag Cross-Correlation: insufficient data",
      `No verified_external quantitative observations were available to align against the signal time series (${ts.illustrative_seed_excluded_count} illustrative_seed rows strictly excluded).`
    );
  }

  drawExplanationBox(c, "Time-Series Methodology Note", ts.methodology_note);
}
