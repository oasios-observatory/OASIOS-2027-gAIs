import { jsPDF } from "jspdf";
import type { DailySignalBriefRecord } from "../components/DailySignalBriefPanel";
import {
  DVL_PANEL_VERSION,
  isDigestOrAggregatorFeed,
} from "./reportFeatureSummaries";

function pdfSafe(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, "--")
    .replace(/\u2013/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\u2194/g, "<->")
    .replace(/\u2265/g, ">=")
    .replace(/\u2264/g, "<=")
    .replace(/\u2026/g, "...")
    .replace(/\u2212/g, "-")
    .replace(/\u00D7/g, "x")
    .replace(/\u2022/g, "*")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ");
}

function windowLabel(brief: DailySignalBriefRecord): string {
  if (brief.scope === "newly_synced") return "Newly synced batch";
  if (brief.window_hours === 24) return "Last 24h";
  if (brief.window_hours === 72) return "Last 72h";
  if (brief.window_hours === 168) return "Last 7d";
  return `Last ${brief.window_hours}h`;
}

function modeLabel(brief: DailySignalBriefRecord): string {
  if (brief.mode === "llm_synthesized") {
    return `LLM-Synthesized (${brief.model_used ?? "Ollama"})`;
  }
  if (brief.mode === "sparse_skipped") {
    return "Sparse Window (LLM Skipped)";
  }
  return "Deterministic Summary";
}

export function buildDailyBriefFilename(brief: DailySignalBriefRecord): string {
  const datePart = brief.generated_at?.slice(0, 10) || "report";
  const scopePart = brief.scope === "newly_synced" ? "post-sync" : `${brief.window_hours}h`;
  return `oasios-daily-signal-brief-${datePart}-${scopePart}.pdf`;
}

export function buildDailyBriefPdfDoc(brief: DailySignalBriefRecord): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;
  const bottomLimit = pageH - 14;
  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSectionHeading = (label: string) => {
    ensureSpace(10);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 118, 110); // teal-700
    doc.text(pdfSafe(label.toUpperCase()), margin, y);
    y += 1.6;
    doc.setDrawColor(203, 213, 225); // slate-300
    doc.setLineWidth(0.3);
    doc.line(margin, y, margin + contentW, y);
    y += 4.2;
  };

  const drawBulletList = (items: string[], bulletColor: [number, number, number]) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59); // slate-800
    for (const item of items) {
      const wrapped = doc.splitTextToSize(pdfSafe(item), contentW - 5.5) as string[];
      const blockH = wrapped.length * 4.1 + 1.8;
      ensureSpace(blockH);
      doc.setFillColor(bulletColor[0], bulletColor[1], bulletColor[2]);
      doc.circle(margin + 1.5, y - 1.1, 0.75, "F");
      doc.text(wrapped, margin + 5, y);
      y += blockH;
    }
    y += 1.5;
  };

  // Header band
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageW, 29, "F");
  doc.setFillColor(15, 118, 110); // teal-700 accent strip
  doc.rect(0, 29, pageW, 1.4, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(94, 234, 212); // teal-300
  doc.text("OASIOS OBSERVATORY", margin, 10.5);

  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("Daily Signal Brief", margin, 18.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  const generatedLabel = Number.isFinite(Date.parse(brief.generated_at))
    ? new Date(brief.generated_at).toISOString().replace("T", " ").slice(0, 16) + " UTC"
    : brief.generated_at;
  doc.text(
    pdfSafe(`${windowLabel(brief)}  |  ${generatedLabel}  |  ${modeLabel(brief)}  |  Panel: ${DVL_PANEL_VERSION}`),
    margin,
    24.3
  );

  y = 37;

  // Compact KPI cards
  const kpis: Array<{ label: string; value: string; sub: string }> = [
    {
      label: "SIGNALS",
      value: String(brief.metrics.total_in_window),
      sub: `${brief.metrics.included_in_prompt} in brief context`,
    },
    {
      label: "SOURCES",
      value: String(brief.metrics.unique_sources),
      sub:
        brief.metrics.publication_fallback_count > 0
          ? `${brief.metrics.publication_fallback_count} pub-date fallback`
          : "collection/created dated",
    },
    {
      label: "HIGH RELEVANCE",
      value: String(brief.metrics.high_impact_count),
      sub: "relevance >= 0.70",
    },
    {
      label: "MEAN SCORE",
      value:
        brief.metrics.mean_relevance !== null
          ? `${brief.metrics.mean_relevance.toFixed(2)}`
          : "n/a",
      sub:
        brief.metrics.mean_confidence !== null
          ? `conf ${brief.metrics.mean_confidence.toFixed(2)}`
          : "no records",
    },
    {
      label: "CITATIONS",
      value: String(brief.citation_audit.valid_refs.length),
      sub:
        brief.citation_audit.invalid_refs_stripped.length > 0
          ? `${brief.citation_audit.invalid_refs_stripped.length} invalid stripped`
          : "all refs verified",
    },
  ];
  const gap = 2.6;
  const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
  const cardH = 15.5;
  kpis.forEach((k, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, cardW, cardH, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(k.label), x + 2.5, y + 4.4);
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafe(k.value), x + 2.5, y + 9.8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(k.sub), x + 2.5, y + 13.4);
  });
  y += cardH + 6;

  // Headline box
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  const headlineLines = doc.splitTextToSize(
    pdfSafe(brief.sections.headline),
    contentW - 8
  ) as string[];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  const disclaimerLines = doc.splitTextToSize(
    pdfSafe(brief.disclaimer),
    contentW - 8
  ) as string[];
  const boxH = 8 + headlineLines.length * 4.8 + disclaimerLines.length * 3.5 + 3.5;
  ensureSpace(boxH);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, boxH, 1.5, 1.5, "FD");
  doc.setFillColor(
    brief.mode === "llm_synthesized" ? 79 : 15,
    brief.mode === "llm_synthesized" ? 70 : 118,
    brief.mode === "llm_synthesized" ? 229 : 110
  );
  doc.rect(margin, y, 1.6, boxH, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text("HEADLINE", margin + 4.5, y + 5.2);

  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(headlineLines, margin + 4.5, y + 10.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  doc.text(disclaimerLines, margin + 4.5, y + 10.2 + headlineLines.length * 4.8 + 1);
  y += boxH + 5;

  if (brief.ollama_fallback_triggered && brief.ollama_error) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    const errLines = doc.splitTextToSize(
      pdfSafe(`Ollama fallback note: ${brief.ollama_error}`),
      contentW - 6
    ) as string[];
    const errH = errLines.length * 3.6 + 4;
    ensureSpace(errH + 2);
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(252, 211, 77);
    doc.roundedRect(margin, y, contentW, errH, 1, 1, "FD");
    doc.setTextColor(146, 64, 14);
    doc.text(errLines, margin + 3, y + 4.5);
    y += errH + 4;
  }

  // Narrative sections
  if (brief.sections.key_developments.length > 0) {
    drawSectionHeading("Key Developments");
    drawBulletList(brief.sections.key_developments, [15, 118, 110]);
  }
  if (brief.sections.cross_signal_threads.length > 0) {
    drawSectionHeading("Cross-Signal Threads");
    drawBulletList(brief.sections.cross_signal_threads, [79, 70, 229]);
  }
  if (brief.sections.watchlist.length > 0) {
    drawSectionHeading("Watchlist & Open Questions");
    drawBulletList(brief.sections.watchlist, [217, 119, 6]);
  }
  if (brief.sections.suggested_batch_focus) {
    drawSectionHeading("Suggested Batch Focus");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const focusLines = doc.splitTextToSize(
      pdfSafe(brief.sections.suggested_batch_focus),
      contentW - 6
    ) as string[];
    const focusH = focusLines.length * 4.2 + 5;
    ensureSpace(focusH + 2);
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(153, 246, 228);
    doc.roundedRect(margin, y, contentW, focusH, 1.2, 1.2, "FD");
    doc.setTextColor(17, 94, 89);
    doc.text(focusLines, margin + 3, y + 5);
    y += focusH + 5;
  }

  // Domain & source breakdown with vector share bars + DVL panel classification
  if (brief.metrics.by_classification.length > 0 || brief.metrics.top_sources.length > 0) {
    drawSectionHeading("Deterministic Distribution Breakdown");
    const colW = (contentW - 6) / 2;
    const rowsMax = Math.max(
      Math.min(6, brief.metrics.by_classification.length),
      Math.min(6, brief.metrics.top_sources.length)
    );
    ensureSpace(12 + rowsMax * 5.6);
    const startY = y;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    doc.text("By Classification (Share Bar)", margin, startY);
    doc.text("Top Sources (DVL Panel v1)", margin + colW + 6, startY);
    y = startY + 4;

    const maxClsPct = Math.max(
      1,
      ...brief.metrics.by_classification.slice(0, 6).map((r) => r.share_pct)
    );
    const maxSrcPct = Math.max(
      1,
      ...brief.metrics.top_sources.slice(0, 6).map((r) => r.share_pct)
    );

    brief.metrics.by_classification.slice(0, 6).forEach((row, idx) => {
      const ry = y + idx * 5.4;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      doc.text(pdfSafe(row.classification.slice(0, 28)), margin, ry);
      doc.setTextColor(100, 116, 139);
      doc.text(
        pdfSafe(`${row.count} (${row.share_pct.toFixed(1)}%)`),
        margin + colW,
        ry,
        { align: "right" }
      );
      doc.setFillColor(226, 232, 240);
      doc.rect(margin, ry + 1.1, colW, 1.4, "F");
      doc.setFillColor(15, 118, 110);
      doc.rect(
        margin,
        ry + 1.1,
        Math.max(1.2, (row.share_pct / maxClsPct) * colW),
        1.4,
        "F"
      );
    });

    brief.metrics.top_sources.slice(0, 6).forEach((row, idx) => {
      const ry = y + idx * 5.4;
      const sx = margin + colW + 6;
      const isAgg = isDigestOrAggregatorFeed(row.source);
      const display = isAgg ? `${row.source.slice(0, 22)} [agg]` : row.source.slice(0, 28);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(isAgg ? 180 : 30, isAgg ? 83 : 41, isAgg ? 9 : 59);
      doc.text(pdfSafe(display), sx, ry);
      doc.setTextColor(100, 116, 139);
      doc.text(
        pdfSafe(`${row.count} (${row.share_pct.toFixed(1)}%)`),
        sx + colW,
        ry,
        { align: "right" }
      );
      doc.setFillColor(226, 232, 240);
      doc.rect(sx, ry + 1.1, colW, 1.4, "F");
      doc.setFillColor(isAgg ? 217 : 49, isAgg ? 119 : 83, isAgg ? 6 : 114);
      doc.rect(
        sx,
        ry + 1.1,
        Math.max(1.2, (row.share_pct / maxSrcPct) * colW),
        1.4,
        "F"
      );
    });
    y += rowsMax * 5.4 + 4;

    // Directional Polarity stacked bar + DVL / Citation audit summary
    const pol = brief.metrics.polarity;
    const polTotal = pol.positive + pol.negative + pol.neutral + pol.unspecified;
    ensureSpace(19);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text("Directional Polarity", margin, y);
    y += 2;
    const barW = contentW;
    if (polTotal > 0) {
      const segs: Array<[number, [number, number, number]]> = [
        [pol.positive, [15, 118, 110]],
        [pol.negative, [217, 119, 6]],
        [pol.neutral, [100, 116, 139]],
        [pol.unspecified, [203, 213, 225]],
      ];
      let bx = margin;
      for (const [count, rgb] of segs) {
        if (count <= 0) continue;
        const w = (count / polTotal) * barW;
        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.rect(bx, y, w, 2.8, "F");
        bx += w;
      }
    } else {
      doc.setFillColor(226, 232, 240);
      doc.rect(margin, y, barW, 2.8, "F");
    }
    y += 5.4;
    doc.setFont("courier", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      pdfSafe(
        `Positive: ${pol.positive}  |  Negative: ${pol.negative}  |  Neutral: ${pol.neutral}  |  Unspecified: ${pol.unspecified}`
      ),
      margin,
      y
    );
    y += 4;

    const aggNames = brief.metrics.top_sources
      .filter((s) => isDigestOrAggregatorFeed(s.source))
      .map((s) => s.source);
    const auditLine =
      `Source panel ${DVL_PANEL_VERSION}: ` +
      (aggNames.length > 0
        ? `[agg] flags digest/aggregator feeds (${aggNames.join(", ")}) excluded from independent DVL counts. `
        : `no digest/aggregator feeds in top sources (import_ai, hn_ai_signals, huggingface_papers excluded in DVL snapshots). `) +
      `Audit: ${brief.citation_audit.valid_refs.length} cited | ${brief.citation_audit.uncited_signal_count} uncited | ${brief.metrics.undated_excluded} undated excluded | ${brief.metrics.publication_fallback_count} pub-date fallback. ` +
      `Frozen weekly DVL snapshots exclude illustrative_seed records.`;
    const auditLines = doc.splitTextToSize(pdfSafe(auditLine), contentW) as string[];
    ensureSpace(auditLines.length * 3.4 + 2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(auditLines, margin, y);
    y += auditLines.length * 3.4 + 3;
  }

  // Grounding Signals reference table
  if (brief.signal_refs.length > 0) {
    drawSectionHeading(
      `Grounding Signals (${brief.signal_refs.length}${
        brief.metrics.total_in_window > brief.signal_refs.length
          ? ` of ${brief.metrics.total_in_window}`
          : ""
      })`
    );
    const colRef = 13;
    const colDomain = 36;
    const colRel = 14;
    const colTitle = contentW - colRef - colDomain - colRel;

    const drawTableHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y - 3.6, contentW, 5.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.3);
      doc.setTextColor(71, 85, 105);
      doc.text("REF", margin + 1.5, y);
      doc.text("SIGNAL & SOURCE", margin + colRef + 1, y);
      doc.text("DOMAIN", margin + colRef + colTitle + 1, y);
      doc.text("REL.", margin + contentW - 1.5, y, { align: "right" });
      y += 4.5;
    };

    ensureSpace(12);
    drawTableHeader();

    for (const r of brief.signal_refs) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      const titleLines = doc.splitTextToSize(pdfSafe(r.title), colTitle - 2.5) as string[];
      const metaText = `${r.source_name} | ${r.date.slice(0, 10)}${
        r.date_source === "publication" ? " (pub. date fallback)" : ""
      }`;
      const rowH = titleLines.length * 3.5 + 4.4;
      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = 16;
        drawTableHeader();
      }
      doc.setFont("courier", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(15, 118, 110);
      doc.text(`[${r.ref}]`, margin + 1.5, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(titleLines, margin + colRef + 1, y);
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(pdfSafe(metaText), margin + colRef + 1, y + titleLines.length * 3.5 + 0.2);

      doc.setFont("courier", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(pdfSafe(r.classification.slice(0, 22)), margin + colRef + colTitle + 1, y);

      doc.text(r.relevance_score.toFixed(2), margin + contentW - 1.5, y, {
        align: "right",
      });

      y += rowH;
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(margin, y - 1.6, margin + contentW, y - 1.6);
    }
  }

  // Footers with page numbering
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(`OASIOS Daily Signal Brief | ID: ${brief.id}`), margin, pageH - 6.2);
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 6.2, {
      align: "right",
    });
  }

  return doc;
}

export function downloadDailyBriefPdf(brief: DailySignalBriefRecord): void {
  const doc = buildDailyBriefPdfDoc(brief);
  doc.save(buildDailyBriefFilename(brief));
}
