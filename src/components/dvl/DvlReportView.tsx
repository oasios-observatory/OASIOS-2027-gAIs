import { Download, Printer } from "lucide-react";
import { HypothesisFunnelChart } from "./DvlCharts";
import {
  fmtNum,
  fmtPct,
  type D1Response,
  type D2Response,
  type D3Response,
  type D4Response,
  type D5Response,
  type DvlStatusResponse,
  type SnapshotSummary,
} from "./dvlTypes";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildMarkdownReport(input: {
  status: DvlStatusResponse | null;
  snapshots: SnapshotSummary[];
  d1: D1Response | null;
  d2: D2Response | null;
  d3: D3Response | null;
  d4: D4Response | null;
  d5: D5Response | null;
}): string {
  const lines: string[] = [];
  const stamp = new Date().toISOString();
  lines.push(`# OASIOS DVL Pipeline Report`);
  lines.push(``);
  lines.push(`Generated: ${stamp}`);
  if (input.status) {
    lines.push(
      `Current ISO week: ${input.status.current_iso_week} | Panel: ${input.status.panel.panel_version} (${input.status.panel.core_sources} core / ${input.status.panel.total_sources} total)`,
    );
  }
  lines.push(``);

  lines.push(`## Open Validation Gates`);
  for (const g of input.status?.open_gates ?? []) {
    lines.push(`- **${g.milestone} — ${g.title}** (\`${g.status}\`): ${g.detail}`);
  }
  lines.push(``);

  lines.push(`## D0 · Weekly Snapshots`);
  lines.push(
    `Total: ${input.snapshots.length} | Complete: ${input.snapshots.filter((s) => s.completeness === "complete").length}`,
  );
  if (input.snapshots.length > 0) {
    lines.push(``);
    lines.push(`| Week | Status | Core Feeds | Events | Raw | Late | SHA |`);
    lines.push(`| --- | --- | --- | --- | --- | --- | --- |`);
    for (const s of input.snapshots) {
      lines.push(
        `| ${s.iso_week} | ${s.completeness} | ${s.core_sources_succeeded}/${s.core_sources_total} | ${s.eligible_event_count} | ${s.raw_eligible_signal_count} | ${s.late_arrivals_count} | ${s.hash_valid ? "valid" : "mismatch"} |`,
      );
    }
  }
  lines.push(``);

  lines.push(`## D1 · Weekly Forecast Score Report`);
  if (input.d1?.score) {
    lines.push(
      `Calibration: \`${input.d1.score.calibration_status}\` (${input.d1.score.total_scored}/${input.d1.score.calibration_min_resolved} resolved) | Manual v1 entries: ${input.d1.v1_manual_count}`,
    );
    lines.push(``);
    lines.push(`| Model | Scored | Mean MAE | Mean Coverage |`);
    lines.push(`| --- | --- | --- | --- |`);
    for (const m of input.d1.score.models) {
      lines.push(
        `| ${m.model_id} | ${m.summary.total_scored} | ${fmtNum(m.summary.mean_mae)} | ${fmtPct(m.summary.mean_coverage)} |`,
      );
    }
  } else {
    lines.push(`No v2 forecast scores recorded yet.`);
  }
  lines.push(``);

  lines.push(`## D2 · 8-Week Topic Pool Review Report`);
  if (input.d2?.report) {
    const r = input.d2.report;
    lines.push(
      `Proposed: ${r.total_proposed} | Approved: ${r.approved_count} | Merged: ${r.merged_count} | Rejected: ${r.rejected_count} | Pending: ${r.pending_count} | Mean weeks survived: ${fmtNum(r.mean_weeks_survived, 2)} | Unclassified match share: ${fmtPct(r.unclassified_match_share)}`,
    );
  } else {
    lines.push(`No topic pool review records yet.`);
  }
  lines.push(``);

  lines.push(`## D3 · 8-Week Hypothesis Trial Report`);
  if (input.d3?.trial_report) {
    const t = input.d3.trial_report;
    lines.push(
      `Generated: ${t.candidates_generated} | Auto-rejected: ${t.auto_rejected_count ?? 0} | Approved: ${t.approved_count} | Rejected: ${t.rejected_count} | Expired: ${t.expired_unreviewed_count}`,
    );
    lines.push(
      `Approval rate: ${fmtPct(t.approval_rate)} | Edit rate: ${fmtPct(t.edit_rate)} | Disputed: ${t.disputed_count ?? 0}`,
    );
    lines.push(
      `Hit rate: ${fmtPct(t.accuracy_vs_baselines.hit_rate)} | last_value: ${fmtPct(t.accuracy_vs_baselines.last_value_hit_rate)} | historical_mean: ${fmtPct(t.accuracy_vs_baselines.historical_mean_hit_rate)} | Brier: ${fmtNum(t.accuracy_vs_baselines.brier_score)}`,
    );
  } else {
    lines.push(`No hypotheses recorded yet.`);
  }
  lines.push(``);

  lines.push(`## D4 · Constrained Trend Analysis`);
  if (input.d4?.report) {
    const r = input.d4.report;
    lines.push(
      `Status: \`${r.status}\` | Metric: \`${r.metric}\` | Comparable weeks: ${r.comparable_weeks}/${r.required_weeks} | Hash valid: ${input.d4.hash_valid}`,
    );
    if (r.velocity) {
      lines.push(`Velocity: ${fmtNum(r.velocity.slope_per_bucket, 4)} / week (${r.velocity.direction})`);
    }
    if (r.sensitivity) {
      lines.push(
        `Leave-one-source-out sensitive: ${r.sensitivity.single_source_sensitive ? r.sensitivity.sensitive_sources.join(", ") : "no"}`,
      );
    }
    lines.push(`Warning: ${r.interpretation_warning}`);
  } else {
    lines.push(`No saved D4 trend report yet.`);
  }
  lines.push(``);

  lines.push(`## D5 · trend_based Scenario Gate & Family`);
  if (input.d5) {
    lines.push(
      `Gate: \`${input.d5.gate.validation_gate_status}\` | Rules: \`${input.d5.rules_version}\` (${input.d5.rules_sha256.slice(0, 12)}…)`,
    );
    if (input.d5.family) {
      lines.push(
        `Latest family: preset \`${input.d5.family.baseline_preset_id}\`, seed ${input.d5.family.random_seed}, ontology ${input.d5.family.ontology_version}, ${input.d5.family.scenarios.length} variants.`,
      );
    }
  }
  lines.push(``);
  return lines.join("\n");
}

export function DvlReportView({
  status,
  snapshots,
  d1,
  d2,
  d3,
  d4,
  d5,
}: {
  status: DvlStatusResponse | null;
  snapshots: SnapshotSummary[];
  d1: D1Response | null;
  d2: D2Response | null;
  d3: D3Response | null;
  d4: D4Response | null;
  d5: D5Response | null;
}) {
  const dateTag = new Date().toISOString().slice(0, 10);

  const exportMarkdown = () => {
    const md = buildMarkdownReport({ status, snapshots, d1, d2, d3, d4, d5 });
    triggerDownload(`oasios-dvl-report-${dateTag}.md`, md, "text/markdown;charset=utf-8");
  };

  const exportJson = () => {
    const payload = {
      generated_at: new Date().toISOString(),
      status,
      d0_snapshots: snapshots,
      d1_score: d1?.score ?? null,
      d2_report: d2?.report ?? null,
      d3_trial_report: d3?.trial_report ?? null,
      d4_report: d4?.report ?? null,
      d5_gate: d5?.gate ?? null,
      d5_family: d5?.family ?? null,
    };
    triggerDownload(
      `oasios-dvl-report-${dateTag}.json`,
      JSON.stringify(payload, null, 2) + "\n",
      "application/json;charset=utf-8",
    );
  };

  const autoRejectEntries = Object.entries(d3?.trial_report.auto_rejected_by_reason ?? {}).sort(
    (a, b) => b[1] - a[1],
  );

  return (
    <div className="space-y-5 print-only-full">
      {/* Header & Exports */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#102a43]">
              Unified DVL Pipeline Reports
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Live audit report combining D0 snapshot integrity, D1 forecast scores, D2 8-week topic pool review, D3 8-week hypothesis trial, D4 trend sensitivity, and D5 scenario gates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={exportMarkdown}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#102a43] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a3c5e]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Markdown
            </button>
            <button
              type="button"
              onClick={exportJson}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3 lg:grid-cols-6 tabular-nums">
          <div>
            <div className="text-[11px] text-slate-500">Complete snapshots</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#102a43]">
              {snapshots.filter((s) => s.completeness === "complete").length}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Scored forecasts</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#102a43]">
              {d1?.score?.total_scored ?? 0}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Approved topics</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#102a43]">
              {d2?.report?.approved_count ?? status?.d2.approved_topics ?? 0}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Hypotheses generated</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#102a43]">
              {d3?.trial_report.candidates_generated ?? 0}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Comparable weeks (D4)</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#102a43]">
              {d4?.report?.comparable_weeks ?? 0}/{d4?.min_comparable_weeks ?? 12}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">D5 gate status</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#102a43]">
              {d5?.gate.validation_gate_status ?? "blocked"}
            </div>
          </div>
        </div>
      </section>

      {/* D1 Forecast Score Report */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 print-break-inside-avoid">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">D1 · Forecast Scoring Report</h4>
          <span className="font-mono text-[11px] text-slate-500">
            {d1?.score ? `${d1.score.calibration_status} · ${d1.score.total_scored}/${d1.score.calibration_min_resolved}` : "no v2 forecasts"}
          </span>
        </div>
        {!d1?.score || d1.score.models.length === 0 ? (
          <p className="text-xs text-slate-500">No v2 forecast scores recorded yet. Register and resolve forecasts in D1.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Model</th>
                  <th className="py-2 pr-3 font-medium text-right">Scored</th>
                  <th className="py-2 pr-3 font-medium text-right">Mean MAE</th>
                  <th className="py-2 pr-3 font-medium text-right">Coverage</th>
                  <th className="py-2 pr-3 font-medium text-right">Pinball</th>
                  <th className="py-2 font-medium text-right">Interval Width</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {d1.score.models.map((m) => (
                  <tr key={m.model_id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">{m.model_id}</td>
                    <td className="py-2 pr-3 text-right">{m.summary.total_scored}</td>
                    <td className="py-2 pr-3 text-right">{fmtNum(m.summary.mean_mae)}</td>
                    <td className="py-2 pr-3 text-right">{fmtPct(m.summary.mean_coverage)}</td>
                    <td className="py-2 pr-3 text-right">{fmtNum(m.summary.mean_pinball_loss)}</td>
                    <td className="py-2 text-right">{fmtNum(m.summary.mean_interval_width)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* D2 8-Week Topic Pool Review Report */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 print-break-inside-avoid">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">D2 · 8-Week Topic Pool Review Report</h4>
          {d2?.report && (
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {d2.report.total_proposed} proposed · mean survival {fmtNum(d2.report.mean_weeks_survived, 2)} wks · unclassified {fmtPct(d2.report.unclassified_match_share)}
            </span>
          )}
        </div>
        {!d2?.report || d2.report.topics.length === 0 ? (
          <p className="text-xs text-slate-500">No topics proposed yet. Pass the local Ollama embedding check and run Propose Topics in D2.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Topic</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium text-right">Weeks Active</th>
                  <th className="py-2 pr-3 font-medium text-right">Matched Events</th>
                  <th className="py-2 font-medium text-right">Unclassified Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d2.report.topics.map((t) => (
                  <tr key={t.topic_id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">{t.name}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">{t.status}</td>
                    <td className="py-2 pr-3 text-right font-mono">{t.active_weeks_survived}</td>
                    <td className="py-2 pr-3 text-right font-mono">{t.total_matched_events}</td>
                    <td className="py-2 text-right font-mono">{fmtPct(t.unclassified_match_share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* D3 8-Week Hypothesis Trial Report */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 print-break-inside-avoid">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">D3 · 8-Week Hypothesis Trial Report</h4>
          <span className="font-mono text-[11px] text-slate-500">
            Ledger {d3?.integrity.valid ? "valid" : "check needed"} · calibration: {d3?.trial_report.accuracy_vs_baselines.calibration_status ?? "—"}
          </span>
        </div>
        {d3 ? (
          <>
            <HypothesisFunnelChart report={d3.trial_report} />
            {autoRejectEntries.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <div className="text-[11.5px] font-medium text-slate-700">Auto-rejection reasons</div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600">
                  {autoRejectEntries.map(([reason, count]) => (
                    <span key={reason}>
                      {reason}: <strong className="text-slate-900">{count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-500">No hypothesis ledger data loaded yet.</p>
        )}
      </section>

      {/* D4 + D5 Audit Summary */}
      <div className="grid gap-4 lg:grid-cols-2 print-break-inside-avoid">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
          <h4 className="font-semibold text-[#102a43]">D4 · Trend &amp; Sensitivity Audit</h4>
          {d4?.report ? (
            <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 tabular-nums">
              <dt className="text-slate-500">Status</dt>
              <dd className="font-mono font-medium text-slate-900">{d4.report.status}</dd>
              <dt className="text-slate-500">Metric</dt>
              <dd className="font-mono text-slate-800">{d4.report.metric}</dd>
              <dt className="text-slate-500">Comparable weeks</dt>
              <dd className="font-mono text-slate-800">{d4.report.comparable_weeks}/{d4.report.required_weeks}</dd>
              <dt className="text-slate-500">Velocity</dt>
              <dd className="font-mono text-slate-800">
                {d4.report.velocity ? `${fmtNum(d4.report.velocity.slope_per_bucket, 4)} / wk (${d4.report.velocity.direction})` : "—"}
              </dd>
              <dt className="text-slate-500">SHA-256</dt>
              <dd className="font-mono text-slate-800">
                {d4.hash_valid ? "valid" : "mismatch"} · {d4.report.trend_sha256.slice(0, 14)}…
              </dd>
              <dt className="text-slate-500">Sensitivity</dt>
              <dd className="text-slate-800">
                {d4.report.sensitivity
                  ? d4.report.sensitivity.single_source_sensitive
                    ? `Triggered (${d4.report.sensitivity.sensitive_sources.join(", ")})`
                    : "Stable across leave-one-source-out"
                  : "Pending 12+ weeks"}
              </dd>
            </dl>
          ) : (
            <p className="text-slate-500">No saved trend report yet.</p>
          )}
          {d4?.report?.interpretation_warning && (
            <p className="pt-2 text-[11px] text-slate-500 border-t border-slate-100">{d4.report.interpretation_warning}</p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
          <h4 className="font-semibold text-[#102a43]">D5 · Scenario Gate Audit</h4>
          {d5 ? (
            <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 tabular-nums">
              <dt className="text-slate-500">Gate status</dt>
              <dd className="font-mono font-medium text-slate-900">{d5.gate.validation_gate_status}</dd>
              <dt className="text-slate-500">Mapping rules</dt>
              <dd className="font-mono text-slate-800">{d5.rules_version} ({d5.rule_count} rules)</dd>
              <dt className="text-slate-500">Rules SHA-256</dt>
              <dd className="font-mono text-slate-800">{d5.rules_sha256.slice(0, 14)}…</dd>
              <dt className="text-slate-500">Protected params</dt>
              <dd className="font-mono text-slate-800">{d5.protected_parameters.length} locked</dd>
              <dt className="text-slate-500">Benchmark</dt>
              <dd className="text-slate-800">
                {d5.benchmark_summary
                  ? `${d5.benchmark_verification?.valid ? "verified" : "gated"} · ${d5.benchmark_summary.paired_reviewers} reviewers · κ=${fmtNum(d5.benchmark_summary.inter_annotator_kappa, 2)} · acc=${fmtNum(d5.benchmark_summary.overall_accuracy, 2)}${d5.benchmark_summary.dataset_sha256 ? ` · ${d5.benchmark_summary.dataset_sha256.slice(0, 10)}…` : ""}`
                  : "Not recorded"}
              </dd>
              <dt className="text-slate-500">Latest family</dt>
              <dd className="font-mono text-slate-800">
                {d5.family ? `${d5.family.scenarios.length} variants (${d5.family.validation_gate_status})` : "None generated"}
              </dd>
            </dl>
          ) : (
            <p className="text-slate-500">No D5 scenario metadata loaded yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
