import { jsPDF } from "jspdf";
import {
  CANONICAL_V2_ARCHETYPES,
  EMERGENCE_STATUS_VALUES,
  EMERGENCE_VISIBILITY_VALUES,
  OBSERVER_BELIEF_VALUES,
  TEMPORAL_STANCE_VALUES,
  compareEmergenceScenarios,
} from "./emergenceOntologyV2.ts";
import type { OntologyGraph, OntologySelection } from "./ontologyGraph.ts";
import { summarizeOntologyAndRepairs } from "./reportFeatureSummaries.ts";
import type { ScenarioItem } from "../types";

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

export interface OntologyPdfInput {
  graph: OntologyGraph;
  scenarios: ScenarioItem[];
  generatedAt?: string;
  selection?: OntologySelection | null;
}

export function buildOntologyPdfFilename(
  graph: OntologyGraph,
  generatedAt?: string,
): string {
  const datePart = (generatedAt ?? new Date().toISOString()).slice(0, 10);
  const versionSlug =
    graph.version.match(/^\d+\.\d+\.\d+/)?.[0] ??
    graph.version.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "");
  return `oasios-ontology-${versionSlug}-v2-report-${datePart}.pdf`;
}

export function buildOntologyPdfDoc(input: OntologyPdfInput): jsPDF {
  const { graph, scenarios, selection } = input;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;
  const bottomLimit = pageH - 16;
  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = 18;
    }
  };

  const drawSectionHeading = (kicker: string, title: string) => {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(15, 118, 110);
    doc.text(pdfSafe(kicker.toUpperCase()), margin, y);
    y += 4.5;
    doc.setFontSize(11);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(title), margin, y);
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(margin, y, margin + contentW, y);
    y += 4.5;
  };

  const drawCalloutBox = (label: string, body: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    const lines = doc.splitTextToSize(pdfSafe(body), contentW - 7) as string[];
    const h = 7 + lines.length * 3.5;
    ensureSpace(h + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, contentW, h, 1.2, 1.2, "FD");
    doc.setFillColor(15, 118, 110);
    doc.rect(margin, y, 1.4, h, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(15, 118, 110);
    doc.text(pdfSafe(label.toUpperCase()), margin + 4, y + 4.3);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    doc.text(lines, margin + 4, y + 8.2);
    y += h + 4;
  };

  const drawStackedBar = (
    title: string,
    segments: Array<{ label: string; count: number; color: [number, number, number] }>,
    width = contentW,
    x = margin,
    startY = y,
  ): number => {
    const total = segments.reduce((sum, s) => sum + s.count, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(title), x, startY);
    doc.setFont("courier", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`${total} total`, x + width, startY, { align: "right" });

    const barY = startY + 2;
    if (total > 0) {
      let cx = x;
      for (const seg of segments) {
        if (seg.count <= 0) continue;
        const w = (seg.count / total) * width;
        doc.setFillColor(seg.color[0], seg.color[1], seg.color[2]);
        doc.rect(cx, barY, w, 3.2, "F");
        cx += w;
      }
    } else {
      doc.setFillColor(226, 232, 240);
      doc.rect(x, barY, width, 3.2, "F");
    }

    const legendY = barY + 6.4;
    const legendText = segments.map((s) => `${s.label}: ${s.count}`).join("   |   ");
    doc.setFont("courier", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    doc.text(pdfSafe(legendText), x, legendY);
    return legendY + 4;
  };

  const drawSimpleTable = (
    title: string,
    columns: Array<{ header: string; width: number; align?: "left" | "right"; mono?: boolean }>,
    rows: string[][],
  ) => {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(title), margin, y);
    y += 3.2;

    const drawHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y - 3.3, contentW, 5.2, "F");
      let cx = margin;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.9);
      doc.setTextColor(71, 85, 105);
      for (const col of columns) {
        if (col.align === "right") {
          doc.text(pdfSafe(col.header), cx + col.width - 1.5, y, { align: "right" });
        } else {
          doc.text(pdfSafe(col.header), cx + 1.2, y);
        }
        cx += col.width;
      }
      y += 4.3;
    };

    drawHeader();

    for (const row of rows) {
      doc.setFontSize(6.9);
      const cellLines = columns.map((col, idx) => {
        doc.setFont(col.mono ? "courier" : "helvetica", "normal");
        return doc.splitTextToSize(pdfSafe(row[idx] ?? ""), col.width - 2.4) as string[];
      });
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines * 3.1 + 2.2;
      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = 18;
        drawHeader();
      }
      let cx = margin;
      columns.forEach((col, idx) => {
        doc.setFont(col.mono ? "courier" : "helvetica", "normal");
        doc.setFontSize(6.8);
        doc.setTextColor(idx === 0 ? 16 : 51, idx === 0 ? 42 : 65, idx === 0 ? 67 : 85);
        if (col.align === "right") {
          doc.text(cellLines[idx][0] ?? "", cx + col.width - 1.5, y, { align: "right" });
        } else {
          doc.text(cellLines[idx], cx + 1.2, y);
        }
        cx += col.width;
      });
      y += rowH;
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(margin, y - 1.3, margin + contentW, y - 1.3);
    }
    y += 3.5;
  };

  // Corpus Ontology v1/v2 & repairs summary
  const corpus = summarizeOntologyAndRepairs(
    scenarios as Array<Partial<ScenarioItem> & Record<string, unknown>>,
  );

  // Header Banner
  doc.setFillColor(16, 42, 67);
  doc.rect(0, 0, pageW, 31, "F");
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 31, pageW, 1.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(94, 234, 212);
  doc.text("OASIOS OBSERVATORY  |  ONTOLOGY LAB", margin, 10.5);

  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("Ontology & Emergence Schema Report", margin, 18.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  const stamp = generatedAt.replace("T", " ").slice(0, 16) + " UTC";
  doc.text(
    pdfSafe(
      `Frozen Ontology ${graph.version}  |  Schema ${graph.schemaVersion}  |  Opt-in Emergence v2.0  |  ${stamp}`,
    ),
    margin,
    25.2,
  );

  y = 39;

  // KPI Strip
  const kpis: Array<[string, string, string]> = [
    [
      "SUBSYSTEMS / PARAMS",
      `${graph.summary.dimensionCount} / ${graph.summary.parameterCount}`,
      `${graph.summary.trajectoryCount} traj | ${graph.summary.regimeNarrativeCount} reg | ${graph.summary.inertCount} inert`,
    ],
    [
      "RULES & OUTPUTS",
      `${graph.summary.invariantCount} / ${graph.summary.regimeCount} / ${graph.summary.outputCount}`,
      "invariants / regimes / outputs",
    ],
    [
      "DISCOVERY COVERAGE",
      `${graph.summary.discoveryPackCount} x ${graph.summary.languageCount}`,
      "concept packs x languages",
    ],
    [
      "CORPUS V1 / V2",
      `${corpus.v1Count} / ${corpus.v2Count}`,
      `${corpus.entityNameRepairedCount} entity-name repaired`,
    ],
  ];
  const gap = 2.6;
  const kpiW = (contentW - gap * 3) / 4;
  kpis.forEach(([label, val, sub], idx) => {
    const x = margin + idx * (kpiW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, kpiW, 16, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.3);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(label), x + 2.5, y + 4.5);
    doc.setFontSize(11);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(val), x + 2.5, y + 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(sub), x + 2.5, y + 13.7);
  });
  y += 21.5;

  if (selection) {
    drawCalloutBox(
      "Active Lab Selection",
      `Focused node at export time: ${selection.kind} = ${selection.id}`,
    );
  }

  // Visual Overview: Impact Classes, v1/v2 Split, and Subsystem Bar Chart
  drawSectionHeading("Overview", "Structural Distributions & Dependency Coverage");
  const colW = (contentW - 8) / 2;
  const leftEndY = drawStackedBar(
    "Parameter Impact Classes (0.9.0)",
    [
      { label: "Trajectory", count: graph.summary.trajectoryCount, color: [15, 118, 110] },
      { label: "Regime/Narr.", count: graph.summary.regimeNarrativeCount, color: [49, 83, 114] },
      { label: "Inert", count: graph.summary.inertCount, color: [148, 163, 184] },
    ],
    colW,
    margin,
    y,
  );
  const rightEndY = drawStackedBar(
    "Live Corpus Ontology Versions (No v1 Inference)",
    [
      { label: "v1.0 frozen", count: corpus.v1Count, color: [49, 83, 114] },
      { label: "v2.0 opt-in", count: corpus.v2Count, color: [15, 118, 110] },
    ],
    colW,
    margin + colW + 8,
    y,
  );
  y = Math.max(leftEndY, rightEndY) + 3;

  // Subsystem parameter count horizontal bars
  const maxDimParams = Math.max(1, ...graph.dimensions.map((d) => d.parameterIds.length));
  ensureSpace(graph.dimensions.length * 4.4 + 8);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(16, 42, 67);
  doc.text("Parameters per Subsystem (10 Dimensions)", margin, y);
  y += 3.6;
  const labelW = 54;
  const barTrackW = contentW - labelW - 14;
  for (const dim of graph.dimensions) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.1);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafe(dim.label), margin, y);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin + labelW, y - 2.3, barTrackW, 2.6, "F");
    doc.setFillColor(15, 118, 110);
    doc.rect(
      margin + labelW,
      y - 2.3,
      (dim.parameterIds.length / maxDimParams) * barTrackW,
      2.6,
      "F",
    );
    doc.setFont("courier", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(String(dim.parameterIds.length), margin + contentW, y, { align: "right" });
    y += 4.2;
  }
  y += 3;

  // Section 01: Parameters
  drawSectionHeading("Section 01", `Frozen ${graph.version} Parameter Registry (${graph.parameters.length} Parameters)`);
  drawSimpleTable(
    "Parameter definitions, domains, and declared vs. observed impact audit",
    [
      { header: "Subsystem", width: 34 },
      { header: "Parameter", width: 48 },
      { header: "Domain", width: 38, mono: true },
      { header: "Declared", width: 22, mono: true },
      { header: "Observed", width: 22, mono: true },
      { header: "Match", width: 16, align: "right", mono: true },
    ],
    graph.parameters.map((p) => [
      p.sectionLabel,
      `${p.label}\n(${p.id})`,
      p.domainLabel,
      p.impact,
      p.audit.observed_impact,
      p.audit.matches_declaration ? "YES" : "DIFF",
    ]),
  );

  // Section 02: Invariants
  drawSectionHeading("Section 02", `Cross-Field Invariants & Repair Rules (${graph.invariants.length})`);
  drawSimpleTable(
    "Constraint rules and deterministic repair actions",
    [
      { header: "Code", width: 34, mono: true },
      { header: "Sev.", width: 16, mono: true },
      { header: "Link (Source -> Target)", width: 44, mono: true },
      { header: "Condition", width: 44 },
      { header: "Repair Action", width: 42 },
    ],
    graph.invariants.map((inv) => [
      inv.code,
      inv.severity,
      `${inv.sourceParam} -> ${inv.targetParam}`,
      inv.condition,
      inv.repairAction,
    ]),
  );

  // Section 03: Regimes & Outputs
  drawSectionHeading("Section 03", `Regime Tag Rules (${graph.regimes.length}) & Outputs (${graph.outputs.length})`);
  drawSimpleTable(
    "Regime tag derivations",
    [
      { header: "Regime Tag", width: 44, mono: true },
      { header: "Group", width: 26 },
      { header: "Inputs", width: 46, mono: true },
      { header: "Rule", width: 64 },
    ],
    graph.regimes.map((r) => [r.tag, r.group, r.inputs.join(", "), r.ruleText]),
  );
  drawSimpleTable(
    "Downstream model outputs",
    [
      { header: "Output", width: 42 },
      { header: "Category", width: 20, mono: true },
      { header: "Description", width: 68 },
      { header: "Input Dependencies", width: 50, mono: true },
    ],
    graph.outputs.map((o) => [o.label, o.category, o.description, o.inputs.join(", ")]),
  );

  // Section 04: Extended Emergence Ontology 2.0
  drawSectionHeading("Section 04", "Extended Emergence Ontology 2.0 (Additive Opt-In)");
  drawCalloutBox(
    "Ontology 2.0 Schema Axes & Backward Compatibility",
    `v1.0 remains the default schema and legacy scenarios load unchanged with zero fields inferred.\n` +
      `Emergence Status: ${EMERGENCE_STATUS_VALUES.join(" | ")}\n` +
      `Visibility: ${EMERGENCE_VISIBILITY_VALUES.join(" | ")}\n` +
      `Temporal Stance: ${TEMPORAL_STANCE_VALUES.join(" | ")}\n` +
      `Observer Beliefs: ${OBSERVER_BELIEF_VALUES.join(" | ")}\n` +
      `Live corpus summary: v1.0=${corpus.v1Count} | v2.0=${corpus.v2Count} | emerged=${corpus.emergenceStatus.emerged} | unresolved=${corpus.emergenceStatus.unresolved} | not_emerged=${corpus.emergenceStatus.not_emerged} | disputed=${corpus.disputedCount} | stated_assumptions=${corpus.statedAssumptionCount} | entity-name repaired=${corpus.entityNameRepairedCount}`,
  );

  const archetypeRows = compareEmergenceScenarios(
    CANONICAL_V2_ARCHETYPES.map((a) => ({
      id: a.id,
      title: a.title,
      emergence_ontology_v2: a.ontology,
    })),
  );
  drawSimpleTable(
    "Canonical Ontology 2.0 Archetypes",
    [
      { header: "Archetype", width: 44 },
      { header: "Status", width: 24, mono: true },
      { header: "Visibility", width: 28, mono: true },
      { header: "Timeline", width: 26, mono: true },
      { header: "Disp.", width: 14, mono: true },
      { header: "Observer Beliefs", width: 44 },
    ],
    archetypeRows.map((row) => [
      row.title,
      row.emergence_status,
      row.visibility,
      `${row.temporal_stance}${row.offset_years !== null ? ` (${row.offset_years >= 0 ? "+" : ""}${row.offset_years}y)` : ""}`,
      row.disputed ? "Yes" : "No",
      row.belief_summary,
    ]),
  );

  if (corpus.v2Records.length > 0) {
    drawSimpleTable(
      `Live Corpus Ontology 2.0 Scenarios (${Math.min(12, corpus.v2Records.length)} of ${corpus.v2Records.length})`,
      [
        { header: "Scenario", width: 58 },
        { header: "Status", width: 26, mono: true },
        { header: "Visibility", width: 30, mono: true },
        { header: "Timeline", width: 30, mono: true },
        { header: "Disputed", width: 18, mono: true },
        { header: "Basis", width: 18, mono: true },
      ],
      corpus.v2Records.slice(0, 12).map((rec) => [
        rec.title.length > 48 ? rec.title.slice(0, 45) + "..." : rec.title,
        rec.ontology.emergence_status,
        rec.ontology.visibility,
        `${rec.ontology.timeline.temporal_stance}${rec.ontology.timeline.offset_years !== null ? ` (${rec.ontology.timeline.offset_years >= 0 ? "+" : ""}${rec.ontology.timeline.offset_years}y)` : ""}`,
        rec.disputed ? "Yes" : "No",
        rec.statedAssumption ? "assump." : "—",
      ]),
    );
  } else {
    drawCalloutBox(
      "Live Corpus v2.0 Status",
      "No Ontology 2.0 scenarios are currently present in the loaded workspace. Existing v1.0 scenarios remain frozen with zero inferred emergence fields.",
    );
  }

  // Running headers & footers
  const totalPages = doc.getNumberOfPages();
  const stampDate = generatedAt.slice(0, 10);
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(
        pdfSafe(`OASIOS Ontology Lab Report | Ontology ${graph.version} + Emergence v2.0`),
        margin,
        10.5,
      );
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(margin, 12.5, margin + contentW, 12.5);
    }
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont("courier", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`OASIOS Ontology Lab | Frozen ${graph.version} | Opt-in v2.0 | ${stampDate}`),
      margin,
      pageH - 7.5,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 7.5, {
      align: "right",
    });
  }

  return doc;
}

export function downloadOntologyPdf(input: OntologyPdfInput): {
  filename: string;
  pageCount: number;
} {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const doc = buildOntologyPdfDoc({ ...input, generatedAt });
  const filename = buildOntologyPdfFilename(input.graph, generatedAt);
  doc.save(filename);
  return { filename, pageCount: doc.getNumberOfPages() };
}
