import type { PdfSectionCursor, PdfSectionHelpers } from "./trajectoryUncertaintyPdf";
import type { ReportDataPayload, ReportConfig, ReportSimulationLabSummary } from "../reportAnalytics";
import type {
  FeedSourceItem,
  ForesightScorecard,
  MultiAsiComposition,
  ControlledGenerationMetadata,
  ScenarioItem,
} from "../../types";
import type { OneFactorLadderResponse } from "../../components/ControlledResearchAddOns";
import type { Artifact } from "../artifacts";
import { getParameterLabel, formatParameterValue } from "../parameterLabels.ts";
import {
  drawSignalPhaseSpaceFigure,
  drawSimulationLabSection,
  drawTimeSeriesDynamicsSection,
} from "./phase7SectionsPdf.ts";
import { drawMultiAsiTopologyDiagram } from "./multiAsiTopologyPdf.ts";
import { drawPossibilityMapPdf } from "./possibilityMapPdf.ts";
import {
  buildPeriodicBrief,
  formatDeltaBadge,
  isPeriodicBriefMode,
  type PeriodicBriefSummary,
} from "../periodicBrief.ts";
import {
  DVL_PANEL_VERSION,
  isDigestOrAggregatorFeed,
  summarizeForesightScorecards,
  summarizeOntologyAndRepairs,
  summarizeSignalOrigins,
} from "../reportFeatureSummaries.ts";
import type { SignalItem } from "../../types";
type Params = ScenarioItem["structured_data"];
type Pair = {
  a: string;
  b: string;
  paramsA: Params;
  paramsB: Params;
  metrics: { label: string; a: string; b: string; delta: string }[];
};
export interface ResearchData {
  discovery?:{date:string;query:string;top:string[][];pairs:string[][];watch:string[][];log:string[]};
  experiments?: import("../../types").ExperimentSummary[];
  feeds?: FeedSourceItem[];
  signals?: SignalItem[];
  foresightScorecards?: ForesightScorecard[];
  brief?: PeriodicBriefSummary;
  canonical?: {
    engine: string;
    manifest: {
      id: string;
      version: string;
      content_hash: string;
      label: string;
      coverage_group: string;
      intent: string;
    }[];
    snapshot: null | {
      generated_at: string;
      engine_version: string;
      compatible: boolean;
      results: {
        preset_id: string;
        preset_version: string;
        preset_content_hash: string;
        target_horizon_years: number;
        scenario_status: string;
        validator_valid: boolean;
      }[];
    };
  };
  ladder?: Artifact<OneFactorLadderResponse> | null;
  signalImpact?: Artifact<Pair> | null;
  paired?: Artifact<Pair> | null;
  composition?: Artifact<MultiAsiComposition> | null;
  simulation?: Artifact<{ report_summary?: ReportSimulationLabSummary }> | null;
  controlled?: Artifact<{ generation_metadata: ControlledGenerationMetadata }> | null;
  interpolation?: Artifact<{ points: { generation_metadata: ControlledGenerationMetadata }[] }> | null;
  scenarios?: ScenarioItem[];
}
export function drawAudience(
  c: PdfSectionCursor,
  h: PdfSectionHelpers,
  data: ReportDataPayload,
  config: ReportConfig,
  research: ResearchData = {},
) {
  const { drawTable, drawSectionHeading: heading, drawExplanationBox: box } = h;
  const table = (title: string, headers: string[], rows: unknown[][], widths?: number[]) => {
    if (!rows.length) {
      box(c, title, "No records available for this selection.");
      return;
    }
    drawTable(
      c,
      title,
      headers.map((header, i) => ({ header, width: widths?.[i] ?? c.contentWidth / headers.length })),
      rows.map((r) => r.map((v) => (v == null ? "Unavailable" : String(v).replaceAll("_", " ")))),
      { compact: true, noUnderscoreBreak: true },
    );
  };
  const gate = data.diagnostic_gate,
    m = gate?.metrics;
  const sc = research.scenarios ?? data.scenarios;
  const sig = data.signal_analysis;
  const audit = config.reportMode === "validation_sensitivity_report";
  const digest = config.reportMode === "signal_intelligence_digest";
  const periodic = isPeriodicBriefMode(config.reportMode);
  if (periodic && isPeriodicBriefMode(config.reportMode)) {
    const brief =
      research.brief ??
      buildPeriodicBrief({
        mode: config.reportMode,
        endDate: config.periodEndDate,
        data,
        signals: research.signals,
        experiments: research.experiments,
        scenarios: sc,
        feeds: research.feeds,
        hasDiscoverySnapshot: Boolean(research.discovery),
      });
    const isMonthly = brief.window.mode === "monthly_brief";
    heading(
      c,
      isMonthly ? "Monthly Brief" : "Weekly Brief",
      `${brief.window.startDate} to ${brief.window.endDate} (vs. ${brief.window.prevStartDate} to ${brief.window.prevEndDate})`,
    );
    box(
      c,
      `Data sufficiency: ${brief.sufficiency.toUpperCase()}`,
      brief.sufficiencyNote +
        (brief.undatedSignalsExcluded > 0
          ? ` ${brief.undatedSignalsExcluded} undated signals excluded.`
          : "") +
        (brief.publicationFallbackSignals > 0
          ? ` ${brief.publicationFallbackSignals} signals used publication date fallback.`
          : ""),
    );
    h.drawKpiRow(c, [
      [
        "Collected Signals",
        String(brief.signals.current),
        formatDeltaBadge(brief.signals),
      ],
      [
        "High-Impact (>=0.65)",
        String(brief.highImpactSignals.current),
        formatDeltaBadge(brief.highImpactSignals),
      ],
      [
        "Active Sources",
        String(brief.activeSources.current),
        `Top share: ${brief.topSourceSharePct}%`,
      ],
      [
        "Experiments / Scenarios",
        `${brief.newExperiments.current} / ${brief.newScenarios.current}`,
        `${brief.blockedExperimentsInWindow} blocked | ${brief.controlledScenariosInWindow} ctrl`,
      ],
    ]);
    table(
      "Window data origin, DVL source panel & ontology summary",
      ["Dimension", "Summary"],
      [
        [
          "Signal data origin",
          `${brief.dataOrigins.verifiedExternal} verified external | ${brief.dataOrigins.illustrativeSeed} illustrative_seed | ${brief.dataOrigins.unspecified} unspecified`,
        ],
        [
          `Source panel (${brief.sourcePanel.panelVersion})`,
          `${brief.sourcePanel.primarySourcesInWindow} primary | ${brief.sourcePanel.digestSourcesInWindow} digest/agg${brief.sourcePanel.digestSourceNames.length ? ` (${brief.sourcePanel.digestSourceNames.join(", ")})` : ""}`,
        ],
        [
          "Ontology & repairs (window)",
          `v1.0: ${brief.ontologyBreakdown.v1Count} | v2.0: ${brief.ontologyBreakdown.v2Count} (emerged=${brief.ontologyBreakdown.emerged}, unresolved=${brief.ontologyBreakdown.unresolved}, not_emerged=${brief.ontologyBreakdown.notEmerged}) | entity-name repaired: ${brief.ontologyBreakdown.entityNameRepairedCount}`,
        ],
      ],
      [62, 116],
    );
    if (brief.domainShifts.length) {
      table(
        "Domain classification shifts vs. prior period",
        ["Domain", "Current", "Previous", "Delta", "Share (%)"],
        brief.domainShifts.map((d) => [
          h.formatReadableToken(d.classification),
          d.current,
          d.previous,
          d.delta > 0 ? `+${d.delta}` : d.delta,
          d.sharePct,
        ]),
        [78, 25, 25, 24, 26],
      );
    }
    if (brief.topSignals.length) {
      table(
        `Top signals in ${brief.window.days}-day window`,
        ["Title", "Source", "Date", "Rel.", "Conf.", "Pol."],
        brief.topSignals.map((s) => [
          s.title.length > 68 ? s.title.slice(0, 65) + "..." : s.title,
          s.source,
          s.date,
          s.relevance.toFixed(2),
          s.confidence.toFixed(2),
          s.polarity ?? "-",
        ]),
        [74, 34, 22, 16, 16, 16],
      );
    }
    if (isMonthly && brief.subBuckets.length) {
      table(
        "Weekly activity breakdown within 30-day window",
        ["Sub-window", "Signals", "High-impact", "New scenarios"],
        brief.subBuckets.map((b) => [b.label, b.signals, b.highImpact, b.scenarios]),
        [68, 36, 36, 38],
      );
    }
    if (brief.topSources.length) {
      table(
        `Source activity and concentration (${brief.sourcePanel.panelVersion})`,
        ["Source", "Role", "Signals", "Share (%)"],
        brief.topSources.map((s) => [
          s.source,
          s.isDigestOrAggregator ? "digest/agg" : "primary",
          s.count,
          s.sharePct,
        ]),
        [88, 28, 30, 32],
      );
    }
    if (brief.experiments.length) {
      table(
        "Experiments created in window",
        ["Experiment", "Method", "Date", "Scenarios", "Gate"],
        brief.experiments.map((e) => [
          e.name,
          e.method,
          e.createdDate,
          e.scenarioCount,
          e.blockingCount > 0 ? `${e.gateState} (${e.blockingCount})` : e.gateState,
        ]),
        [68, 30, 24, 22, 34],
      );
    }
    if (isMonthly && brief.regimeTags.length) {
      table(
        "Regime tag distribution (new non-controlled scenarios)",
        ["Regime tag", "Count", "Share (%)"],
        brief.regimeTags.map((r) => [h.formatReadableToken(r.tag), r.count, r.sharePct]),
        [108, 35, 35],
      );
    }
    if (brief.changepointsInWindow.length) {
      table(
        "Time-series changepoints overlapping window",
        ["Bucket", "Dir.", "Kind", "Count", "z-score"],
        brief.changepointsInWindow.map((cp) => [
          cp.bucket,
          cp.direction,
          cp.kind,
          cp.count,
          cp.zScore,
        ]),
      );
    }
    if (research.discovery) {
      const snapshot = research.discovery;
      box(
        c,
        "Discovery analyst snapshot",
        `${snapshot.date} | ${snapshot.query || "All signals"} | Heuristic priority scores outside pooled evidence.`,
      );
      if (snapshot.top.length) {
        table(
          "Priority discovery candidates",
          ["Title", "Language", "Priority", "Confidence", "Stage"],
          snapshot.top.slice(0, isMonthly ? 8 : 5),
          [85, 20, 20, 24, 29],
        );
      }
    }
    box(
      c,
      "Feed health & recommended watch actions",
      `Feeds: ${brief.feedSummary.enabled}/${brief.feedSummary.total} enabled (${brief.feedSummary.errors} error${brief.feedSummary.errors === 1 ? "" : "s"}). ` +
        brief.actions.map((a, idx) => `${idx + 1}) ${a}`).join(" "),
    );
  }
  if (digest || config.reportMode === "deep_dive") {
    if(research.discovery){
      const snapshot=research.discovery;
      heading(c,"Discovery","Global horizon scan");
      box(c,"Analyst snapshot",snapshot.date+" | "+(snapshot.query||"All signals")+". Language and discovery scores are heuristic. Candidates remain outside pooled evidence.");
      table("Priority candidates",["Title","Language","Priority","Confidence","Stage"],snapshot.top,[85,20,20,24,29]);
      if(snapshot.pairs.length)table("Concept convergence",["Pair","Events"],snapshot.pairs,[150,28]);
      if(snapshot.watch.length)table("Watchlists",["Provider","Query","Hours"],snapshot.watch);
    }
    heading(c, "Monitoring", "Feed health and source governance");
    const gov = sig.source_governance;
    if (gov)
      box(
        c,
        "Governance",
        `${gov.total_sources} sources across ${gov.independence_group_count} independence groups. ${gov.unverified_or_crowd_signals} signals are unverified or crowd sourced.`,
      );
    table(
      `Feed health & DVL panel role (${DVL_PANEL_VERSION})`,
      ["Feed", "Panel", "Enabled", "Last sync", "Status", "Ingested"],
      (research.feeds ?? []).map((f) => [
        f.name,
        isDigestOrAggregatorFeed(f.id) || isDigestOrAggregatorFeed(f.name)
          ? "digest/agg"
          : "primary",
        f.enabled ? "Yes" : "No",
        f.last_synced_at,
        f.last_status,
        f.last_ingested_count,
      ]),
      [48, 22, 16, 42, 28, 22],
    );
    if (research.signals?.length) {
      const origin = summarizeSignalOrigins(research.signals);
      table(
        "Signal data origin & ontology review status",
        ["Category", "Breakdown"],
        [
          [
            "Data origin",
            `Verified external: ${origin.verifiedExternal} | Illustrative seed: ${origin.illustrativeSeed} | Unspecified: ${origin.unspecified}`,
          ],
          [
            "Review status",
            `Mapped: ${origin.mapped} | Quarantined: ${origin.quarantined} | Rejected: ${origin.rejected} | Unreviewed: ${origin.unreviewed}`,
          ],
        ],
        [48, 130],
      );
    }
    table(
      "Leading sources",
      ["Source", "Review", "Group", "Signals"],
      (gov?.sources ?? [])
        .slice(0, 10)
        .map((s) => [s.display_name, s.review_status, s.independence_group, s.count]),
    );
    table(
      "Top ontology trends",
      ["Topic", "Count", "Relevance", "Validation"],
      [...sig.trends]
        .sort((a, b) => b.signal_count - a.signal_count)
        .slice(0, 10)
        .map((t) => [t.topic, t.signal_count, t.mean_relevance, t.validation_status]),
    );
  }
  if (config.includeSignalPhaseSpace) {
    if (sig.scatter_points.length) drawSignalPhaseSpaceFigure(c, data, h);
    else box(c, "Figure 1D | Signal Phase Space", "Insufficient signal observations.");
  }
  if (audit || config.includeCollisionDiagnostics) {
    heading(c, "Audit", "Validation and publication gate");
    box(
      c,
      "Readiness",
      gate
        ? `${gate.publication_state.toUpperCase()} | Overall ${m?.boilerplate_rate_pct}% | Unrelated ${m?.unrelated_boilerplate_rate_pct == null ? "unavailable" : m.unrelated_boilerplate_rate_pct + "%"} | Lineage ${m?.lineage_boilerplate_rate_pct == null ? "unavailable" : m.lineage_boilerplate_rate_pct + "%"} (percent of scenarios, overlapping). Unrelated limit ${gate.thresholds.max_boilerplate_rate_pct}%. ${gate.lineage_warning ?? ""}`
        : "Assessment unavailable.",
    );
    table(
      "Validator and repair counts",
      ["Validated", "Rejected", "Metadata", "Substantive", "Total repairs"],
      [
        [
          data.summary.validated_scenarios,
          data.summary.rejected_scenarios,
          data.summary.metadata_repairs_applied,
          data.summary.substantive_repairs_applied,
          data.summary.total_repairs_applied,
        ],
      ],
    );
    if (audit) {
      table(
        "Validation ledger by stage",
        ["Stage", "Checks", "Passed", "Errors", "Warnings", "Pass rate (%)"],
        data.scenario_analysis.validation_stages.map((v) => [
          v.stage,
          v.checks,
          v.passed,
          v.errors,
          v.warnings,
          v.pass_rate,
        ]),
      );
      const d = data.scenario_analysis.validation_disclosure;
      if (d) {
        table(
          "Repair reconciliation",
          ["First pass", "Repaired to pass", "Well formed", "Unresolved", "Colliding repairs"],
          [
            [
              d.raw_first_pass_scenarios,
              d.repaired_to_pass_scenarios,
              d.well_formed_scenarios,
              d.unresolved_failures,
              d.rejected_colliding_repairs,
            ],
          ],
        );
        if (d.blind_spots.length)
          table(
            "Scope limits",
            ["Validation blind spots"],
            d.blind_spots.map((t) => [t]),
          );
      }
      if (m && gate)
        table(
          "Gate inputs",
          ["Measure", "Observed", "Requirement"],
          [
            [
              "Evidence effective sample size",
              m.evidence_n_eff ?? "No evidence cohort",
              ">= " + gate.thresholds.evidence_min_n_eff,
            ],
            [
              "Top signal capture (%)",
              m.top1_provenance_capture_pct,
              "<= " + gate.thresholds.top1_provenance_capture_max_pct,
            ],
            [
              "Semantic warnings",
              m.semantic_warnings_on_validated,
              "<= " + gate.thresholds.max_semantic_warnings_validated,
            ],
            [
              "Unrelated reuse (%)",
              m.unrelated_boilerplate_rate_pct,
              "<= " + gate.thresholds.max_boilerplate_rate_pct,
            ],
          ],
        );
    }
    if (gate?.blocking_reasons.length)
      table(
        "Publication blocks",
        ["Metric", "Reason"],
        gate.blocking_reasons.map((r) => [r.metric, r.message]),
        [48, 130],
      );
  }
  if (config.includeSimulationLab) {
    const local = research.simulation?.data.report_summary;
    const saved = data.simulation_lab_summary;
    const sweep = local && (!saved || local.saved_at > saved.saved_at) ? local : saved;
    if (audit && sweep && c.y > 100) {
      c.doc.addPage();
      c.y = 20;
    }
    drawSimulationLabSection(c, sweep, h);
    if (audit && sweep) {
      h.ensureSpace(c, 170);
      heading(c, "Replication", "Run provenance and transition boundaries");
      const manifest = sweep.manifest;
      table(
        "Replication manifest",
        ["Field", "Value"],
        [
          ["Generated", manifest.timestamp],
          ["Engine", manifest.engine_version],
          ["Corpus SHA-256", manifest.corpus_sha256],
          ["Configuration", manifest.config_hash],
          ["Source", manifest.source_mode],
          ["Target", manifest.target_metric],
          ["Corpus / synthetic", manifest.corpus_count_used + " / " + manifest.synthetic_count_used],
        ],
        [45, 133],
      );
      table(
        "Attractor diagnostics",
        ["Cluster", "Label", "Share (%)", "Mean horizon (years)"],
        sweep.attractors_summary.basins.map((b) => [
          b.cluster_id,
          b.label,
          b.share_pct,
          b.mean_horizon_years,
        ]),
      );
      const map = sweep.heatmap_summary;
      box(c, "Interaction slice", [
        "X = " + getParameterLabel(manifest.heatmap_x_param),
        "Y = " + getParameterLabel(manifest.heatmap_y_param),
        "Outcome = " + h.formatReadableToken(map.metric),
        map.resolution + " x " + map.resolution + " cells",
        map.repair_cell_count + " repaired cells"
      ].join(" | "));
      if (map.top_tipping_edges.length) {
        table("Largest adjacent changes in the slice", ["From (X, Y)", "To (X, Y)", "Change", "Regime shift"],
          map.top_tipping_edges.map(e=>[
            [e.from_x,e.from_y].join(", "), [e.to_x,e.to_y].join(", "), e.delta.toFixed(4),
            e.regime_changed ? (e.from_regime && e.to_regime ? e.from_regime+" to "+e.to_regime : "Yes") : "No"
          ]), [38,38,26,76]);
      } else box(c,"Transition boundaries","No adjacent changes were recorded in this summary.");
      box(c,"Replication check","Compare the engine version, corpus fingerprint, configuration and seed before interpreting differences between sweeps. Repaired inputs can move more than one coordinate. Repeat the slice at a finer resolution before treating a jump as stable.");
      if (!sweep.method_comparison?.length)
        box(c, "Table 11C | Method normalization", "Comparison unavailable for this run.");
    }
  }
  if (config.includeTimeSeriesResearch) drawTimeSeriesDynamicsSection(c, data.time_series_dynamics, h);
  if (config.includeControlledStressTests) {
    heading(c, "Section 13", "Controlled Lab and canonical regression");
    box(
      c,
      "Scope",
      "Non-empirical counterfactuals, excluded from pooled stats. Results describe the model under selected inputs.",
    );
    const tiers = data.scenario_analysis.cohort_tiers;
    if (tiers)
      table(
        "Central vs. stress-test frontier",
        ["Cohort", "Count", "Effective n", "Mean horizon (years)"],
        [tiers.central_tendency, tiers.stress_test_frontier].map((t) => [
          t.label,
          t.count,
          t.n_eff,
          t.avg_horizon,
        ]),
      );
    const canonical = research.canonical,
      snap = canonical?.snapshot;
    if (canonical)
      table(
        "Active preset manifest",
        ["Preset", "Version", "Content hash (SHA-256)"],
        canonical.manifest.map((p) => [p.label, p.version, p.content_hash]),
        [54, 20, 104],
      );
    box(
      c,
      "Canonical regression snapshot",
      snap
        ? `${snap.generated_at} | ${snap.results.length} presets | Engine ${snap.engine_version} | ${snap.compatible ? "Compatible with current engine and presets" : "Historical snapshot - incompatible with current engine or manifest"}`
        : "No validated canonical snapshot available.",
    );
    if (snap)
      table(
        "Canonical results",
        ["Preset", "Version", "Hash prefix", "Validation", "Status", "Years"],
        snap.results.map((r) => [
          r.preset_id,
          r.preset_version,
          r.preset_content_hash.slice(0, 16),
          r.validator_valid ? "Valid" : "Invalid",
          r.scenario_status,
          r.target_horizon_years,
        ]),
        [53, 19, 35, 25, 28, 18],
      );
    if (config.reportMode === "counterfactual_stress_test" && canonical) {
      table(
        "Preset design and experimental intent",
        ["Reference", "Coverage", "Research question"],
        canonical.manifest.map((p) => [p.label, p.coverage_group, p.intent]),
        [49, 33, 96],
      );
    }
    const meta = sc
      .filter((s) => s.generation_method === "controlled")
      .map(
        (s) => (s.assembled_data.provenance as { controlled?: ControlledGenerationMetadata })?.controlled,
      );
    if (research.controlled) meta.push(research.controlled.data.generation_metadata);
    for (const p of research.interpolation?.data.points ?? []) meta.push(p.generation_metadata);
    const repairs = meta.flatMap(
      (r) =>
        r?.repair_diff?.map((d) => [
          r.preset_id ?? "Manual",
          getParameterLabel(d.path),
          formatParameterValue(d.path, d.before),
          formatParameterValue(d.path, d.after),
        ]) ?? [],
    );
    if (repairs.length)
      table(
        "Requested vs. applied repairs",
        ["Preset", "Parameter", "Requested", "Applied"],
        Array.from(new Map(repairs.map((r) => [JSON.stringify(r), r])).values()),
      );
    else
      box(
        c,
        "Requested vs. applied repairs",
        meta.some((r) => r?.repair_diff) ? "No parameter changes recorded." : "Repair history unavailable.",
      );
    const ladder = research.ladder;
    if (ladder?.data.points.length) {
      const pts = ladder.data.points;
      box(
        c,
        "One-Factor Ladder",
        getParameterLabel(ladder.data.parameter_path) +
          " | " +
          ladder.createdAt +
          " | Bars show peak flashpoint risk on a 0-1 scale.",
      );
      const { doc, margin, contentWidth } = c;
      h.ensureSpace(c, 39);
      doc.setFillColor(79, 70, 189);
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(7);
      pts.forEach((p, i) => {
        const w = contentWidth / pts.length,
          x = margin + i * w,
          y = 28 * Math.min(1, Math.max(0, p.peak_flashpoint_risk));
        if (p.valid && Number.isFinite(y)) doc.rect(x, c.y + 28 - y, w * 0.78, y, "F");
        doc.text(String(p.step_index), x, c.y + 32);
      });
      c.y += 39;
      table(
        "Ladder response by step",
        ["Step", "Value", "Years", "Max lag", "Peak risk", "Regime"],
        pts.map((p) => [
          p.step_index,
          p.value,
          p.target_horizon_years,
          p.max_alignment_lag,
          p.peak_flashpoint_risk,
          p.valid ? p.transition_regime : "Invalid",
        ]),
        [13, 40, 16, 22, 23, 64],
      );
    } else box(c, "One-Factor Ladder", "No saved run. Run a ladder in Controlled Lab.");
    const impact=research.signalImpact?.data;
    if(impact)table("Signal impact | "+impact.a,["Outcome","A","B","Change"],impact.metrics.map(m=>[m.label,m.a,m.b,m.delta]));
    const pair = research.paired?.data;
    if (pair) {
      box(c, "Paired Diff", `A = ${pair.a} | B = ${pair.b} | ${research.paired?.createdAt}`);
      const rows = Object.entries(pair.paramsA).flatMap(([group, obj]) =>
        Object.entries(obj).flatMap(([key, a]) => {
          const b = pair.paramsB[group]?.[key],
            path = group + "." + key;
          return a === b
            ? []
            : [
                [
                  getParameterLabel(path),
                  formatParameterValue(path, a),
                  formatParameterValue(path, b),
                  typeof a === "number" && typeof b === "number" ? (b - a).toFixed(4) : "Changed",
                ],
              ];
        }),
      );
      table(
        "Paired outcomes and changed inputs",
        ["Measure", "A", "B", "B minus A"],
        [...pair.metrics.map((r) => [r.label, r.a, r.b, r.delta]), ...rows],
        [62, 44, 44, 28],
      );
    } else box(c, "Paired Diff", "No comparison saved. Choose two scenarios in Controlled Lab.");
  }
  if (config.includeMultiAsiTopology) {
    heading(c, "Section 14", "Multi-ASI topology and interaction matrix");
    const t =
      research.composition?.data ??
      sc.find((s) => s.assembled_data.provenance?.multi_asi)?.assembled_data.provenance?.multi_asi;
    if (t) {
      box(
        c,
        "Ecosystem",
        h.formatReadableToken(t.ecosystem_regime) +
          ` | ${t.asi_instances.length} actors | ${t.interaction_edges.length} directed edges`,
      );
      drawMultiAsiTopologyDiagram(c, t, h);
      table(
        "Actor roster",
        ["Actor", "Sponsor", "Origin", "Substrate"],
        t.asi_instances.map((a) => [a.codename, a.sponsor_name, a.origin_type, a.substrate]),
      );
      const names = new Map(t.asi_instances.map((a) => [a.id, a.codename]));
      table(
        "Directed interactions",
        ["Source", "Target", "Relationship", "Coupling", "Trust"],
        t.interaction_edges.map((e) => [
          names.get(e.source_asi_id) ?? e.source_asi_id,
          names.get(e.target_asi_id) ?? e.target_asi_id,
          e.relation_type,
          e.coupling_strength,
          e.trust_level,
        ]),
      );
    } else box(c, "Topology unavailable", "Run a Multi-ASI experiment to inspect directed interactions.");
  }
  if (config.includePossibilityMap) {
    drawPossibilityMapPdf(c, sc, h);
  }
  if (config.includeCollisionDiagnostics) {
    if (audit && c.y > 70) {
      c.doc.addPage();
      c.y = 20;
    }
    heading(c, "Section 15", "Collision diagnostics");
    if (audit)
      box(
        c,
        "How to read the scan",
        "Overall and lineage rates are descriptive. Unrelated reuse is evaluated against the unrounded limit. A single complete duplicate can block a batch. The provisional near-duplicate rule requires at least four narrative sections and at least 98% similarity in every section. Review the evidence in Evidence > Gate & Collisions.",
      );
    const breakdown = m?.boilerplate_breakdown;
    if (breakdown) {
      const counts = breakdown.pairs;
      table(
        "Pair classes",
        ["Parent-child", "Siblings", "Unrelated", "Prose only", "Wildcard only", "Both"],
        [
          [
            counts.parent_child_pairs,
            counts.sibling_pairs,
            counts.unrelated_pairs,
            counts.prose_only_pairs,
            counts.wildcard_only_pairs,
            counts.both_prose_and_wildcard_pairs,
          ],
        ],
      );
      table(
        "Scenario coverage by method",
        ["Method", "Total", "Affected", "Prose", "Wildcards", "Padded"],
        Object.entries(breakdown.by_method).map(([method, b]) => [
          method,
          b.total_scenarios,
          b.boilerplate_scenarios,
          b.prose_collision_scenarios,
          b.wildcard_collision_scenarios,
          b.template_padded_scenarios,
        ]),
      );
    }
    if (audit) {
      const rows = scenariosByExperiment(research);
      if (rows.length)
        table(
          "Batch outcomes at assessment time",
          ["Experiment", "State", "Overall (%)", "Unrelated (%)", "Lineage (%)", "Pairs"],
          rows,
          [58, 26, 24, 25, 25, 20],
        );
    }
    const pairs = gate?.colliding_pairs;
    if (!pairs?.length)
      box(
        c,
        "Pair evidence",
        pairs ? "No colliding pairs detected." : "Pair-level data unavailable for this assessment.",
      );
    else {
      box(
        c,
        "Coverage",
        `Showing ${pairs.length} of ${gate?.colliding_pairs_total} pairs. Scores are percentages. ${gate?.similarity_algorithm_version ?? ""}`,
      );
      h.drawTable(
        c,
        "Colliding scenario pairs",
        [
          { header: "Scenario A", width: 39 },
          { header: "Scenario B", width: 39 },
          { header: "Relationship", width: 30 },
          { header: "Matched sections and similarity (%)", width: 70 },
        ],
        pairs.map((p) => [
          p.scenario_a_id,
          p.scenario_b_id,
          h.formatReadableToken(p.relationship) +
            (p.exact_duplicate ? " (exact)" : p.near_duplicate ? " (near)" : ""),
          [
            ...p.matched_sections,
            ...(p.wildcard_collided ? [{ path: "wildcards", similarity: p.wildcard_similarity }] : []),
          ]
            .map((s) => h.formatReadableToken(s.path) + " " + (s.similarity * 100).toFixed(2) + "%")
            .join(", "),
        ]),
        { compact: true },
      );
    }
  }
  const records = [
    ...(config.includeControlledStressTests
      ? ([
          ["Controlled", research.controlled],
          ["Interpolation", research.interpolation],
          ["Ladder", research.ladder],
          ["Paired Diff", research.paired],
        ] as const)
      : []),
    ...(config.includeMultiAsiTopology ? ([["Topology", research.composition]] as const) : []),
  ].flatMap(([name, r]) =>
    r ? [[name, r.createdAt, r.engineVersion, r.inputHash.slice(0, 16), r.randomSeed ?? "n/a"]] : [],
  );
  if (records.length)
    table(
      "Browser research artifacts",
      ["Analysis", "Recorded (UTC)", "Engine", "Input hash prefix", "Seed"],
      records,
      [34, 52, 22, 46, 24],
    );
  if (
    config.reportMode === "deep_dive" ||
    config.reportMode === "executive_brief" ||
    config.reportMode === "validation_sensitivity_report" ||
    config.reportMode === "signal_intelligence_digest"
  ) {
    const ont = summarizeOntologyAndRepairs(
      sc as Array<Partial<ScenarioItem> & Record<string, unknown>>,
    );
    const scSummary = summarizeForesightScorecards(research.foresightScorecards ?? []);
    heading(
      c,
      "Updates",
      "Ontology 2.0 adoption, entity-name repairs & foresight scorecards",
    );
    table(
      "Ontology version, emergence status, repairs & scorecard status",
      ["Dimension", "Value"],
      [
        [
          "Ontology versions (no v1 inference)",
          `v1.0: ${ont.v1Count} | v2.0: ${ont.v2Count}${ont.invalidV2Count > 0 ? ` (${ont.invalidV2Count} invalid)` : ""}`,
        ],
        [
          "Ontology v2 emergence status",
          ont.v2Count > 0
            ? `emerged: ${ont.emergenceStatus.emerged} | unresolved: ${ont.emergenceStatus.unresolved} | not_emerged: ${ont.emergenceStatus.not_emerged} | disputed beliefs: ${ont.disputedCount}`
            : "No Ontology 2.0 scenarios in scope (v1 records are not inferred).",
        ],
        [
          "Ontology v2 visibility & timeline",
          ont.v2Count > 0
            ? `covert=${ont.visibility.covert}, hidden=${ont.visibility.hidden_by_humans}, announced=${ont.visibility.announced} | past=${ont.temporalStance.past}, present=${ont.temporalStance.present}, future=${ont.temporalStance.future}, undet=${ont.temporalStance.undetermined} | stated assumptions=${ont.statedAssumptionCount}`
            : "n/a (v1 default active)",
        ],
        [
          "Entity-name repairs (Stage 3)",
          `${ont.entityNameRepairedCount} of ${ont.total} scenarios repaired`,
        ],
        [
          "Foresight scorecards",
          scSummary.total > 0
            ? `total=${scSummary.total} | open=${scSummary.open} | yes=${scSummary.resolvedYes} | no=${scSummary.resolvedNo} | ambiguous=${scSummary.ambiguous} | needs re-adjudication=${scSummary.needsReAdjudication}`
            : "No foresight scorecards loaded in this report scope.",
        ],
      ],
      [62, 116],
    );
    if (ont.v2Records.length > 0 && config.reportMode === "deep_dive") {
      table(
        "Ontology 2.0 scenario breakdown (first 12)",
        ["Scenario", "Status", "Visibility", "Timeline", "Disputed"],
        ont.v2Records.slice(0, 12).map((rec) => [
          rec.title.length > 44 ? rec.title.slice(0, 41) + "..." : rec.title,
          rec.ontology.emergence_status,
          rec.ontology.visibility,
          `${rec.ontology.timeline.temporal_stance}${rec.ontology.timeline.offset_years !== null ? ` (${rec.ontology.timeline.offset_years >= 0 ? "+" : ""}${rec.ontology.timeline.offset_years}y)` : ""}`,
          rec.disputed ? "Yes" : "No",
        ]),
        [68, 28, 30, 32, 20],
      );
    }
  }
  if (config.reportMode !== "deep_dive" && config.reportMode !== "executive_brief")
    box(
      c,
      "Interpretation",
      "Model sensitivity and narrative validation do not establish forecast accuracy. Signal correlations do not imply causation. Missing analyses are unavailable, not zero.",
    );
}

function scenariosByExperiment(research: ResearchData) {
  return (research.experiments ?? [])
    .filter((e) => e.generation_method !== "controlled")
    .map((e) => {
      const gate = e.diagnostic_gate;
      return [
        e.name,
        gate?.publication_state,
        gate?.metrics.boilerplate_rate_pct,
        gate?.metrics.unrelated_boilerplate_rate_pct,
        gate?.metrics.lineage_boilerplate_rate_pct,
        gate?.colliding_pairs_total,
      ];
    });
}
