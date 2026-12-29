import { jsPDF } from "jspdf";
import type { ScenarioItem } from "../types.ts";

export type ScenarioCollectionPdfMode = "single" | "batch" | "selection";

export interface ScenarioCollectionPdfOptions {
  title?: string;
  subtitle?: string;
  scopeLabel?: string;
  generatedAt?: string;
  fictionalNamesNotice?: string | null;
}

export interface ScenarioCollectionPdfResult {
  filename: string;
  pageCount: number;
  scenarioCount: number;
}

export function pdfSafe(input: string | number | null | undefined): string {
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
    .replace(/\u0394/g, "Delta")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ");
}

function slugify(value: string, maxLen = 40): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
  return cleaned || "export";
}

function getOntologyVersion(sc: ScenarioItem): "1.0" | "2.0" {
  const raw = sc as unknown as Record<string, unknown>;
  const v2 =
    raw.emergence_ontology_v2 ??
    (sc.assembled_data as unknown as Record<string, unknown> | undefined)
      ?.emergence_ontology_v2;
  return v2 ? "2.0" : "1.0";
}

export function buildScenarioCollectionFilename(
  mode: ScenarioCollectionPdfMode,
  label: string,
  count: number,
  generatedAt?: string,
): string {
  const datePart = (generatedAt ?? new Date().toISOString()).slice(0, 10);
  const slug = slugify(label);
  if (mode === "single") {
    return `oasios-scenario-${slug}-${datePart}.pdf`;
  }
  if (mode === "batch") {
    return `oasios-batch-${slug}-${datePart}.pdf`;
  }
  return `oasios-selected-scenarios-${Math.max(0, count)}-${datePart}.pdf`;
}

export function buildScenarioCollectionPdfDoc(input: {
  mode: ScenarioCollectionPdfMode;
  scenarios: ScenarioItem[];
  options?: ScenarioCollectionPdfOptions;
}): jsPDF {
  const { mode, scenarios, options } = input;
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const datePart = generatedAt.slice(0, 10);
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

  const drawWrapped = (
    text: string,
    x: number,
    maxW: number,
    lineH: number,
    fontSize: number,
    color: [number, number, number] = [30, 41, 59],
    style: "normal" | "bold" | "italic" = "normal",
  ) => {
    const safe = pdfSafe(text).trim();
    if (!safe) return;
    doc.setFont("helvetica", style);
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(safe, maxW) as string[];
    for (const line of lines) {
      ensureSpace(lineH + 1);
      doc.text(line, x, y);
      y += lineH;
    }
  };

  const drawSectionHeading = (kicker: string, title: string) => {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(15, 118, 110);
    doc.text(pdfSafe(kicker.toUpperCase()), margin, y);
    y += 4.2;
    doc.setFontSize(11);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(title), margin, y);
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(margin, y, margin + contentW, y);
    y += 4.5;
  };

  const modeBadge =
    mode === "single"
      ? "SINGLE SCENARIO DOSSIER"
      : mode === "batch"
        ? "BATCH / STUDY DOSSIER"
        : "SELECTED SCENARIOS REPORT";

  const title =
    options?.title ??
    (mode === "single"
      ? scenarios[0]?.assembled_data?.scenario?.title ??
        scenarios[0]?.title ??
        "OASIOS Scenario Dossier"
      : mode === "batch"
        ? "OASIOS Scenario Batch Report"
        : "OASIOS Selected Scenarios Report");

  const subtitle =
    options?.subtitle ??
    (options?.scopeLabel
      ? `${options.scopeLabel} | ${scenarios.length} scenario(s)`
      : `${scenarios.length} scenario(s) included | Generated ${datePart}`);

  // Header Banner
  doc.setFillColor(16, 42, 67);
  doc.rect(0, 0, pageW, 38, "F");
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 38, pageW, 2.2, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(153, 246, 228);
  doc.text(pdfSafe(`OASIOS OBSERVATORY  |  ${modeBadge}`), margin, 12);

  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(pdfSafe(title), contentW) as string[];
  doc.text(titleLines.slice(0, 2), margin, 21);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafe(subtitle), margin, titleLines.length > 1 ? 33 : 29);

  y = 47;

  if (options?.fictionalNamesNotice) {
    ensureSpace(9);
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.rect(margin, y, contentW, 7.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(120, 53, 15);
    doc.text(pdfSafe(options.fictionalNamesNotice), margin + 3, y + 4.9);
    y += 11;
  }

  // Summary KPI row
  const validatedCount = scenarios.filter((s) => s.status === "validated").length;
  const v2Count = scenarios.filter((s) => getOntologyVersion(s) === "2.0").length;
  const methodsSet = [...new Set(scenarios.map((s) => s.generation_method))];
  const horizons = scenarios
    .map((s) => s.assembled_data?.scenario?.target_horizon_years)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const horizonText =
    horizons.length === 0
      ? "n/a"
      : Math.min(...horizons) === Math.max(...horizons)
        ? `${Math.min(...horizons)}y`
        : `${Math.min(...horizons)}-${Math.max(...horizons)}y`;
  const risks = scenarios
    .map((s) => s.assembled_data?.trajectory?.peak_flashpoint_risk)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const meanRisk =
    risks.length > 0
      ? (risks.reduce((a, b) => a + b, 0) / risks.length).toFixed(2)
      : "n/a";

  const kpis = [
    { label: "SCENARIOS", value: String(scenarios.length) },
    { label: "CHECKS PASSED", value: `${validatedCount}/${scenarios.length}` },
    { label: "ONTOLOGY V2", value: `${v2Count}/${scenarios.length}` },
    { label: "HORIZON", value: horizonText },
    { label: "MEAN PEAK RISK", value: meanRisk },
  ];
  const cardGap = 2.5;
  const cardW = (contentW - cardGap * (kpis.length - 1)) / kpis.length;
  kpis.forEach((k, idx) => {
    const cx = margin + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(cx, y, cardW, 13.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, cx + 2.5, y + 4.4);
    doc.setFont("courier", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(16, 42, 67);
    doc.text(pdfSafe(k.value), cx + 2.5, y + 10.6);
  });
  y += 18;

  // Methods & timestamp line
  drawWrapped(
    `Methods: ${methodsSet.length > 0 ? methodsSet.join(", ") : "none"} | Exported: ${generatedAt} | Note: Checks assess internal consistency; scenarios are hypothetical explorations.`,
    margin,
    contentW,
    3.8,
    7.6,
    [71, 85, 105],
  );
  y += 3;

  if (scenarios.length === 0) {
    drawSectionHeading("Empty Selection", "No scenarios matched this export.");
    drawWrapped(
      "Select at least one scenario before downloading a PDF report.",
      margin,
      contentW,
      4.5,
      9,
      [71, 85, 105],
    );
  } else {
    // Summary Index Table (for multi-scenario exports)
    if (scenarios.length > 1) {
      drawSectionHeading("Index", `Included Scenarios (${scenarios.length})`);
      const colWidths = [68, 26, 12, 22, 14, 15, 23];
      const headers = ["Title", "Method", "Ont.", "Status", "Horiz.", "Seed", "Model"];
      const drawTableHeader = () => {
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.rect(margin, y, contentW, 6.2, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        doc.setTextColor(51, 65, 85);
        let x = margin + 1.5;
        headers.forEach((h, i) => {
          doc.text(h, x, y + 4.2);
          x += colWidths[i];
        });
        y += 6.2;
      };
      drawTableHeader();
      scenarios.forEach((sc, idx) => {
        if (y + 6.5 > bottomLimit) {
          doc.addPage();
          y = 18;
          drawTableHeader();
        }
        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y, contentW, 5.8, "F");
        }
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 5.8, margin + contentW, y + 5.8);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.6);
        doc.setTextColor(30, 41, 59);
        const rawTitle = sc.assembled_data?.scenario?.title ?? sc.title ?? sc.id;
        const row = [
          rawTitle.length > 42 ? `${rawTitle.slice(0, 39)}...` : rawTitle,
          sc.generation_method,
          `v${getOntologyVersion(sc)}`,
          sc.status,
          `${sc.assembled_data?.scenario?.target_horizon_years ?? "?"}y`,
          sc.random_seed !== null && sc.random_seed !== undefined ? String(sc.random_seed) : "-",
          sc.model_name.length > 14 ? `${sc.model_name.slice(0, 12)}..` : sc.model_name,
        ];
        let x = margin + 1.5;
        row.forEach((cell, i) => {
          doc.text(pdfSafe(cell), x, y + 4.0);
          x += colWidths[i];
        });
        y += 5.8;
      });
      y += 6;
    }

    // Detailed per-scenario dossiers
    scenarios.forEach((sc, index) => {
      if (index > 0) {
        doc.addPage();
        y = 18;
      }
      const scData = sc.assembled_data?.scenario;
      const scTitle = scData?.title ?? sc.title ?? sc.id;
      const ontVersion = getOntologyVersion(sc);

      drawSectionHeading(
        `Scenario ${index + 1} of ${scenarios.length} | ${sc.generation_method} | Ontology v${ontVersion}`,
        scTitle,
      );

      // Metadata grid
      ensureSpace(12);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 11.5, "FD");
      doc.setFont("courier", "normal");
      doc.setFontSize(6.9);
      doc.setTextColor(51, 65, 85);
      doc.text(
        pdfSafe(`ID: ${sc.id}  |  Experiment: ${sc.experiment_id || "n/a"}  |  Status: ${sc.status}`),
        margin + 2.5,
        y + 4.3,
      );
      doc.text(
        pdfSafe(
          `Seed: ${sc.random_seed ?? "none"}  |  Horizon: ${scData?.target_horizon_years ?? "n/a"}y  |  Model: ${sc.model_name}  |  Prompt: ${sc.prompt_version}  |  Created: ${(sc.created_at || "").slice(0, 19).replace("T", " ")}`,
        ),
        margin + 2.5,
        y + 8.8,
      );
      y += 15;

      // Ontology v2 emergence metadata if present
      const raw = sc as unknown as Record<string, unknown>;
      const v2 = (raw.emergence_ontology_v2 ??
        (sc.assembled_data as unknown as Record<string, unknown> | undefined)
          ?.emergence_ontology_v2) as
        | {
            emergence_status?: string;
            visibility?: string;
            timeline?: { temporal_stance?: string; offset_years?: number | null };
          }
        | undefined;
      if (v2) {
        ensureSpace(9);
        doc.setFillColor(245, 243, 255);
        doc.setDrawColor(196, 181, 253);
        doc.rect(margin, y, contentW, 7.2, "FD");
        doc.setFont("courier", "normal");
        doc.setFontSize(7.1);
        doc.setTextColor(76, 29, 149);
        doc.text(
          pdfSafe(
            `Ontology v2 | status=${v2.emergence_status ?? "?"} | visibility=${v2.visibility ?? "?"} | stance=${v2.timeline?.temporal_stance ?? "?"} | offset=${v2.timeline?.offset_years ?? "null"}y`,
          ),
          margin + 2.5,
          y + 4.8,
        );
        y += 10.5;
      }

      // Executive summary
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(16, 42, 67);
      ensureSpace(6);
      doc.text("Executive Summary", margin, y);
      y += 4.2;
      drawWrapped(
        scData?.executive_summary || sc.summary || "No executive summary recorded.",
        margin,
        contentW,
        4.1,
        8.4,
      );
      y += 3;

      // Narrative arcs
      if (scData?.narrative_arcs) {
        ensureSpace(8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(16, 42, 67);
        doc.text("Phased Narrative Arcs", margin, y);
        y += 4.2;
        const arcs: Array<[string, string]> = [
          ["Catalyst", scData.narrative_arcs.catalyst],
          ["Acceleration", scData.narrative_arcs.acceleration],
          ["Inflection Point", scData.narrative_arcs.inflection_point],
          ["Stabilization", scData.narrative_arcs.stabilization],
        ];
        for (const [label, body] of arcs) {
          if (!body) continue;
          drawWrapped(`${label}: ${body}`, margin + 2, contentW - 2, 3.9, 8.0);
          y += 1.3;
        }
        y += 2;
      }

      // Implications
      if (scData?.implications) {
        ensureSpace(8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(16, 42, 67);
        doc.text("Cross-Domain Implications", margin, y);
        y += 4.2;
        const imps: Array<[string, string]> = [
          ["Economic", scData.implications.economic],
          ["Geopolitical", scData.implications.geopolitical],
          ["Societal", scData.implications.societal],
          ["Alignment", scData.implications.alignment],
        ];
        for (const [label, body] of imps) {
          if (!body) continue;
          drawWrapped(`${label}: ${body}`, margin + 2, contentW - 2, 3.9, 8.0);
          y += 1.2;
        }
        y += 2;
      }

      // Wildcards & regime tags
      const wildcards = scData?.wildcards ?? [];
      const regimeTags = scData?.regime_tags ?? [];
      if (wildcards.length > 0 || regimeTags.length > 0) {
        ensureSpace(8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(16, 42, 67);
        doc.text("Wildcards & Regime Tags", margin, y);
        y += 4.2;
        if (regimeTags.length > 0) {
          drawWrapped(`Regime tags: ${regimeTags.join(", ")}`, margin + 2, contentW - 2, 3.8, 7.8, [15, 118, 110]);
          y += 1;
        }
        if (wildcards.length > 0) {
          drawWrapped(`Wildcards: ${wildcards.join(" | ")}`, margin + 2, contentW - 2, 3.8, 7.8);
          y += 1;
        }
        y += 2;
      }

      // Validation & integrity snapshot
      const val = sc.assembled_data?.validation;
      const traj = sc.assembled_data?.trajectory;
      const uncert = sc.assembled_data?.uncertainty_quantification;
      ensureSpace(10);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(16, 42, 67);
      doc.text("Validation & Trajectory Snapshot", margin, y);
      y += 4.0;
      const valSummary = [
        `Passed: ${val?.passed ? "yes" : "no"}`,
        `Iterations: ${val?.iterations ?? "n/a"}`,
        `Repairs: ${val?.repairs_applied ?? 0}`,
        `Entity-name repaired: ${val?.entity_name_repaired ? "yes" : "no"}`,
        traj?.peak_flashpoint_risk !== undefined
          ? `Peak flashpoint risk: ${traj.peak_flashpoint_risk.toFixed(2)}`
          : null,
        traj?.max_alignment_lag !== undefined
          ? `Max alignment lag: ${traj.max_alignment_lag.toFixed(2)}`
          : null,
        uncert?.empirical_coverage_ratio !== undefined
          ? `Empirical coverage ratio: ${uncert.empirical_coverage_ratio}`
          : null,
      ]
        .filter(Boolean)
        .join("  |  ");
      drawWrapped(valSummary, margin + 2, contentW - 2, 3.8, 7.6, [51, 65, 85]);
      y += 2.5;

      // Compact structured parameter table
      const groups = Object.entries(sc.structured_data ?? {});
      if (groups.length > 0) {
        ensureSpace(10);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(16, 42, 67);
        doc.text("Structured Parameters", margin, y);
        y += 3.8;
        const rows: Array<[string, string]> = [];
        for (const [group, fields] of groups) {
          for (const [key, valRaw] of Object.entries(fields ?? {})) {
            rows.push([`${group}.${key}`, String(valRaw)]);
          }
        }
        const half = Math.ceil(rows.length / 2);
        const colW = contentW / 2 - 2;
        doc.setFont("courier", "normal");
        doc.setFontSize(6.4);
        doc.setTextColor(51, 65, 85);
        for (let i = 0; i < half; i++) {
          ensureSpace(4.2);
          const left = rows[i];
          const right = rows[i + half];
          if (left) {
            const txt = `${left[0]}: ${left[1]}`;
            doc.text(pdfSafe(txt.length > 52 ? `${txt.slice(0, 49)}...` : txt), margin + 1, y);
          }
          if (right) {
            const txt = `${right[0]}: ${right[1]}`;
            doc.text(
              pdfSafe(txt.length > 52 ? `${txt.slice(0, 49)}...` : txt),
              margin + colW + 4,
              y,
            );
          }
          y += 3.6;
        }
      }
    });
  }

  // Running headers & footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(pdfSafe(`OASIOS Observatory | ${title}`), margin, 10.5);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(margin, 12.5, margin + contentW, 12.5);
    }
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 12.5, margin + contentW, pageH - 12.5);
    doc.setFont("courier", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfSafe(`OASIOS ${modeBadge} | ${datePart} | Latin-1 vector PDF (use Print Dossier for full Unicode)`),
      margin,
      pageH - 8.2,
    );
    doc.text(`Page ${p} of ${totalPages}`, margin + contentW, pageH - 8.2, {
      align: "right",
    });
  }

  return doc;
}

export function generateScenarioPdf(
  scenario: ScenarioItem,
  options?: ScenarioCollectionPdfOptions,
): ScenarioCollectionPdfResult {
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const label = scenario.assembled_data?.scenario?.title ?? scenario.title ?? scenario.id;
  const filename = buildScenarioCollectionFilename("single", label, 1, generatedAt);
  const doc = buildScenarioCollectionPdfDoc({
    mode: "single",
    scenarios: [scenario],
    options: { ...options, generatedAt },
  });
  doc.save(filename);
  return { filename, pageCount: doc.getNumberOfPages(), scenarioCount: 1 };
}

export function generateBatchPdf(
  scenarios: ScenarioItem[],
  batchName: string,
  options?: ScenarioCollectionPdfOptions,
): ScenarioCollectionPdfResult {
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const filename = buildScenarioCollectionFilename(
    "batch",
    batchName,
    scenarios.length,
    generatedAt,
  );
  const doc = buildScenarioCollectionPdfDoc({
    mode: "batch",
    scenarios,
    options: {
      title: options?.title ?? `Batch Report: ${batchName}`,
      scopeLabel: options?.scopeLabel ?? `Batch: ${batchName}`,
      ...options,
      generatedAt,
    },
  });
  doc.save(filename);
  return {
    filename,
    pageCount: doc.getNumberOfPages(),
    scenarioCount: scenarios.length,
  };
}

export function generateSelectedScenariosPdf(
  scenarios: ScenarioItem[],
  options?: ScenarioCollectionPdfOptions,
): ScenarioCollectionPdfResult {
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const filename = buildScenarioCollectionFilename(
    "selection",
    "custom",
    scenarios.length,
    generatedAt,
  );
  const doc = buildScenarioCollectionPdfDoc({
    mode: "selection",
    scenarios,
    options: {
      title: options?.title ?? `Selected Scenarios Report (${scenarios.length})`,
      scopeLabel: options?.scopeLabel ?? "Custom Filtered Selection",
      ...options,
      generatedAt,
    },
  });
  doc.save(filename);
  return {
    filename,
    pageCount: doc.getNumberOfPages(),
    scenarioCount: scenarios.length,
  };
}
