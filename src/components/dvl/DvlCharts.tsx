import {
  fmtNum,
  fmtPct,
  type D1ForecastItem,
  type D1Response,
  type D2Response,
  type D3TrialReport,
  type D4Response,
  type D4SeriesPoint,
  type D5Response,
  type DvlMilestoneTab,
  type DvlStatusResponse,
  type SnapshotSummary,
} from "./dvlTypes";

/* -------------------------------------------------------------------------- */
/* Shared Pipeline Readiness Rail                                             */
/* -------------------------------------------------------------------------- */

export function PipelineReadinessRail({
  status,
  activeTab,
  onSelectTab,
}: {
  status: DvlStatusResponse | null;
  activeTab: DvlMilestoneTab;
  onSelectTab: (tab: DvlMilestoneTab) => void;
}) {
  if (!status) return null;

  const minWeeks = status.d4.min_comparable_weeks || 12;
  const minCal = status.d1.calibration_min_resolved || 30;
  const nodes: Array<{
    id: DvlMilestoneTab;
    code: string;
    label: string;
    metric: string;
    progress: number;
    state: "ready" | "active" | "gated";
  }> = [
    {
      id: "D0",
      code: "D0",
      label: "Snapshots",
      metric: `${status.d0.complete_snapshots}/${minWeeks} wks`,
      progress: Math.min(1, status.d0.complete_snapshots / minWeeks),
      state: status.d0.complete_snapshots >= minWeeks ? "ready" : status.d0.complete_snapshots > 0 ? "active" : "gated",
    },
    {
      id: "D1",
      code: "D1",
      label: "Forecasts",
      metric: `${status.d1.v2_resolved}/${minCal} scored`,
      progress: Math.min(1, status.d1.v2_resolved / minCal),
      state: status.d1.v2_resolved >= minCal ? "ready" : status.d1.v2_total > 0 ? "active" : "gated",
    },
    {
      id: "D2",
      code: "D2",
      label: "Topics",
      metric: `${status.d2.approved_topics} approved`,
      progress: status.d2.smoke_latest?.pass ? (status.d2.approved_topics > 0 ? 1 : 0.6) : status.d2.ollama?.reachable ? 0.25 : 0,
      state: status.d2.smoke_latest?.pass ? (status.d2.approved_topics > 0 ? "ready" : "active") : "gated",
    },
    {
      id: "D3",
      code: "D3",
      label: "Hypotheses",
      metric: `${status.d3.resolved} resolved`,
      progress: status.d3.total_hypotheses > 0 ? Math.min(1, (status.d3.approved + status.d3.resolved) / Math.max(1, status.d3.total_hypotheses)) : 0,
      state: status.d3.resolved > 0 ? "ready" : status.d3.total_hypotheses > 0 ? "active" : "gated",
    },
    {
      id: "D4",
      code: "D4",
      label: "Trends",
      metric: `${status.d4.comparable_weeks}/${minWeeks} wks`,
      progress: Math.min(1, status.d4.comparable_weeks / minWeeks),
      state: status.d4.latest_status === "ok" ? "ready" : status.d4.comparable_weeks > 0 ? "active" : "gated",
    },
    {
      id: "D5",
      code: "D5",
      label: "Scenarios",
      metric: status.d5.benchmark_valid ? "Bench OK" : "Bench gated",
      progress: (status.d4.latest_status === "ok" ? 0.5 : 0) + (status.d5.benchmark_valid ? 0.5 : 0),
      state: status.d4.latest_status === "ok" && status.d5.benchmark_valid ? "ready" : status.d5.latest_family_count > 0 ? "active" : "gated",
    },
  ];

  return (
    <nav aria-label="DVL pipeline progress" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {nodes.map((node, idx) => {
        const selected = activeTab === node.id;
        const barColor =
          node.state === "ready"
            ? "bg-emerald-600"
            : node.state === "active"
              ? "bg-teal-700"
              : "bg-slate-300";
        const stateText =
          node.state === "ready" ? "Ready" : node.state === "active" ? "In progress" : "Gated";
        return (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelectTab(node.id)}
            className={
              "group flex flex-col rounded-lg border px-3 py-2.5 text-left transition-colors " +
              (selected
                ? "border-[#102a43] bg-slate-50"
                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70")
            }
          >
            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="font-mono font-semibold text-[#102a43]">
                {idx + 1}. {node.code}
              </span>
              <span className="text-[10.5px] text-slate-500">{stateText}</span>
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-800">{node.label}</div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-600">{node.metric}</div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${barColor}`}
                style={{ width: `${Math.round(node.progress * 100)}%` }}
              />
            </div>
          </button>
        );
      })}
    </nav>
  );
}

/* -------------------------------------------------------------------------- */
/* D0 Charts: Weekly Snapshot Volume & Category Mix                           */
/* -------------------------------------------------------------------------- */

export function SnapshotVolumeChart({ snapshots }: { snapshots: SnapshotSummary[] }) {
  if (snapshots.length === 0) return null;

  const recent = snapshots.slice(-16);
  const maxVal = Math.max(
    1,
    ...recent.map((s) => Math.max(s.raw_eligible_signal_count, s.eligible_event_count)),
  );
  const width = 680;
  const height = 210;
  const padL = 42;
  const padR = 16;
  const padT = 20;
  const padB = 38;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const slotW = chartW / recent.length;
  const barW = Math.min(28, Math.max(8, slotW * 0.34));

  const latestWithCats = [...snapshots].reverse().find((s) => s.by_category && Object.keys(s.by_category).length > 0);
  const categories = latestWithCats?.by_category
    ? Object.entries(latestWithCats.by_category).sort((a, b) => b[1] - a[1]).slice(0, 8)
    : [];
  const maxCat = Math.max(1, ...categories.map(([, v]) => v));

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">Weekly signal &amp; deduplicated event volume</h4>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
              Raw eligible signals
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#087f83]" />
              Complete events
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              Incomplete events
            </span>
          </div>
        </div>

        <svg
          role="img"
          aria-label="Weekly raw signal and deduplicated event counts across frozen snapshots"
          viewBox={`0 0 ${width} ${height}`}
          className="mt-2 h-auto w-full"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + chartH * (1 - frac);
            const label = Math.round(maxVal * frac);
            return (
              <g key={frac}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeWidth={1} />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                  {label}
                </text>
              </g>
            );
          })}

          {recent.map((s, idx) => {
            const cx = padL + idx * slotW + slotW / 2;
            const rawH = (s.raw_eligible_signal_count / maxVal) * chartH;
            const evH = (s.eligible_event_count / maxVal) * chartH;
            const evColor = s.completeness === "complete" ? "#087f83" : "#d97706";
            const shortWeek = s.iso_week.slice(5);
            return (
              <g key={s.iso_week}>
                <title>
                  {s.iso_week} ({s.completeness}): {s.raw_eligible_signal_count} raw, {s.eligible_event_count} events, core {s.core_sources_succeeded}/{s.core_sources_total}
                </title>
                <rect
                  x={cx - barW - 1}
                  y={padT + chartH - rawH}
                  width={barW}
                  height={Math.max(1, rawH)}
                  rx={2}
                  fill="#cbd5e1"
                />
                <rect
                  x={cx + 1}
                  y={padT + chartH - evH}
                  width={barW}
                  height={Math.max(1, evH)}
                  rx={2}
                  fill={evColor}
                />
                <text x={cx} y={height - 18} textAnchor="middle" fontSize="9.5" fill="#475569">
                  {shortWeek}
                </text>
                <text x={cx} y={height - 7} textAnchor="middle" fontSize="8.5" fill="#64748b">
                  {s.core_sources_succeeded}/{s.core_sources_total}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h4 className="text-xs font-semibold text-[#102a43]">
          Latest category mix
        </h4>
        <p className="mt-0.5 text-[11px] text-slate-500">
          {latestWithCats ? `${latestWithCats.iso_week} · ${latestWithCats.eligible_event_count} events` : "No category data"}
        </p>
        {categories.length === 0 ? (
          <p className="mt-6 text-xs text-slate-500">No classified events in frozen snapshots yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {categories.map(([cat, count]) => (
              <div key={cat} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="truncate font-mono text-slate-700">{cat}</span>
                  <span className="font-mono tabular-nums text-slate-900">{count}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100">
                  <div
                    className="h-full rounded-sm bg-[#102a43]"
                    style={{ width: `${Math.round((count / maxCat) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* D1 Charts: Forecast Intervals vs Observed & Model Skill Comparison         */
/* -------------------------------------------------------------------------- */

export function ForecastAccuracyChart({
  forecasts,
  score,
}: {
  forecasts: D1ForecastItem[];
  score: D1Response["score"];
}) {
  if (forecasts.length === 0 && !score) return null;

  const shareItems = forecasts.filter(
    (f) => f.metric_type === "share" && f.point_estimate !== null,
  ).slice(0, 12);
  const countItems = forecasts.filter(
    (f) => f.metric_type !== "share" && f.point_estimate !== null,
  ).slice(0, 12);

  const models = score?.models ?? [];
  const maxMae = Math.max(
    0.001,
    ...models.map((m) => m.summary.mean_mae ?? 0),
  );

  const renderRangePlot = (title: string, items: D1ForecastItem[], maxDomain?: number) => {
    const allVals = items.flatMap((i) => [
      i.point_estimate ?? 0,
      i.lower ?? i.point_estimate ?? 0,
      i.upper ?? i.point_estimate ?? 0,
      i.resolution?.observed_value ?? 0,
    ]);
    const upperBound = maxDomain ?? Math.max(1, ...allVals) * 1.1;
    const width = 640;
    const rowH = 26;
    const padL = 178;
    const padR = 24;
    const padT = 22;
    const height = padT + items.length * rowH + 22;
    const plotW = width - padL - padR;
    const xOf = (v: number) => padL + Math.max(0, Math.min(1, v / upperBound)) * plotW;

    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">{title}</h4>
          <div className="flex items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-3 bg-slate-400" />
              Interval [low, high]
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#102a43]" />
              Point est.
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rotate-45 bg-[#087f83]" />
              Observed
            </span>
          </div>
        </div>
        <svg role="img" aria-label={title} viewBox={`0 0 ${width} ${height}`} className="mt-2 h-auto w-full">
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const x = padL + frac * plotW;
            const val = frac * upperBound;
            return (
              <g key={frac}>
                <line x1={x} y1={padT - 6} x2={x} y2={height - 18} stroke="#e2e8f0" strokeWidth={1} />
                <text x={x} y={height - 4} textAnchor="middle" fontSize="9.5" fill="#64748b">
                  {upperBound <= 1 ? `${Math.round(val * 100)}%` : fmtNum(val, 1)}
                </text>
              </g>
            );
          })}
          {items.map((item, idx) => {
            const y = padT + idx * rowH + rowH / 2;
            const pt = item.point_estimate ?? 0;
            const lo = item.lower ?? pt;
            const hi = item.upper ?? pt;
            const obs = item.resolution?.observed_value;
            const label = `${item.model_name} · ${item.domain}`.slice(0, 28);
            return (
              <g key={item.id}>
                <title>
                  {item.id}: est {fmtNum(pt)} [{fmtNum(lo)}, {fmtNum(hi)}]{obs !== null && obs !== undefined ? `, obs ${fmtNum(obs)}` : " (open)"}
                </title>
                <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#334e68">
                  {label}
                </text>
                <line x1={xOf(lo)} y1={y} x2={xOf(hi)} y2={y} stroke="#94a3b8" strokeWidth={3} strokeLinecap="round" />
                <circle cx={xOf(pt)} cy={y} r={4} fill="#102a43" />
                {obs !== null && obs !== undefined && (
                  <rect
                    x={xOf(obs) - 3.5}
                    y={y - 3.5}
                    width={7}
                    height={7}
                    fill="#087f83"
                    transform={`rotate(45 ${xOf(obs)} ${y})`}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {score && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold text-[#102a43]">Calibration sample readiness</h4>
              <span className="font-mono text-xs tabular-nums text-slate-700">
                {score.total_scored} / {score.calibration_min_resolved} resolved
              </span>
            </div>
            <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${score.total_scored >= score.calibration_min_resolved ? "bg-emerald-600" : "bg-teal-700"}`}
                style={{
                  width: `${Math.min(100, Math.round((score.total_scored / Math.max(1, score.calibration_min_resolved)) * 100))}%`,
                }}
              />
            </div>
            <p className="mt-2 text-[11.5px] text-slate-600">
              Status: <span className="font-mono font-medium text-slate-900">{score.calibration_status}</span>
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <h4 className="text-xs font-semibold text-[#102a43]">Model MAE comparison (lower is better)</h4>
            {models.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">No scored models yet.</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {models.map((m) => (
                  <div key={m.model_id} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="font-mono text-slate-800">{m.model_id}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        n={m.summary.total_scored} · MAE={fmtNum(m.summary.mean_mae)} · cov={fmtPct(m.summary.mean_coverage)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100">
                      <div
                        className="h-full rounded-sm bg-[#087f83]"
                        style={{
                          width: `${m.summary.mean_mae !== null ? Math.max(2, Math.round((m.summary.mean_mae / maxMae) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {countItems.length > 0 && renderRangePlot("Count forecast intervals vs observed", countItems)}
      {shareItems.length > 0 && renderRangePlot("Category share forecast intervals vs observed", shareItems, 1)}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* D2 Charts: Embedding Separation Margin & Topic Pool Breakdown              */
/* -------------------------------------------------------------------------- */

export function EmbeddingMarginChart({
  smoke,
  d2,
}: {
  smoke: D2Response["smoke_latest"];
  d2: D2Response | null;
}) {
  const topics = d2?.topics ?? [];
  const counts = {
    proposed: topics.filter((t) => t.status === "proposed").length,
    approved: topics.filter((t) => t.status === "approved").length,
    merged: topics.filter((t) => t.status === "merged").length,
    rejected: topics.filter((t) => t.status === "rejected").length,
  };
  const total = Math.max(1, topics.length);

  const width = 460;
  const height = 104;
  const padL = 24;
  const padR = 24;
  const axisY = 54;
  const plotW = width - padL - padR;
  const xOf = (v: number) => padL + Math.max(0, Math.min(1, v)) * plotW;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">Cosine similarity separation (smoke check)</h4>
          {smoke && (
            <span className="font-mono text-[11px] font-semibold text-slate-700">
              {smoke.pass ? "PASS" : "FAIL"} · margin {fmtNum(smoke.margin)} / min {fmtNum(smoke.min_margin)}
            </span>
          )}
        </div>
        {!smoke ? (
          <p className="mt-4 text-xs text-slate-500">
            Run Check Embeddings with local Ollama (<span className="font-mono">bge-m3</span>) to visualize positive vs negative cosine pair separation across EN/SR/JA/ZH.
          </p>
        ) : (
          <svg
            role="img"
            aria-label={`Positive mean ${smoke.positive_mean}, negative mean ${smoke.negative_mean}, margin ${smoke.margin}`}
            viewBox={`0 0 ${width} ${height}`}
            className="mt-2 h-auto w-full"
          >
            <line x1={padL} y1={axisY} x2={width - padR} y2={axisY} stroke="#cbd5e1" strokeWidth={2} />
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={xOf(t)} y1={axisY - 5} x2={xOf(t)} y2={axisY + 5} stroke="#94a3b8" strokeWidth={1} />
                <text x={xOf(t)} y={axisY + 20} textAnchor="middle" fontSize="10" fill="#64748b">
                  {t.toFixed(2)}
                </text>
              </g>
            ))}
            <line
              x1={xOf(smoke.negative_mean)}
              y1={axisY}
              x2={xOf(smoke.positive_mean)}
              y2={axisY}
              stroke={smoke.pass ? "#087f83" : "#be123c"}
              strokeWidth={6}
              strokeLinecap="round"
            />
            <circle cx={xOf(smoke.negative_mean)} cy={axisY} r={6} fill="#64748b" />
            <text x={xOf(smoke.negative_mean)} y={axisY - 14} textAnchor="middle" fontSize="10" fill="#475569">
              Neg {fmtNum(smoke.negative_mean, 2)}
            </text>
            <circle cx={xOf(smoke.positive_mean)} cy={axisY} r={6} fill="#087f83" />
            <text x={xOf(smoke.positive_mean)} y={axisY - 14} textAnchor="middle" fontSize="10" fill="#087f83" fontWeight="600">
              Pos {fmtNum(smoke.positive_mean, 2)}
            </text>
            <text x={(xOf(smoke.negative_mean) + xOf(smoke.positive_mean)) / 2} y={height - 8} textAnchor="middle" fontSize="10" fill="#102a43" fontWeight="600">
              Gap (margin) = {fmtNum(smoke.margin, 3)} · min required {fmtNum(smoke.min_margin, 2)}
            </text>
          </svg>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">Topic pool lifecycle</h4>
          <span className="font-mono text-[11px] tabular-nums text-slate-600">{topics.length} total</span>
        </div>
        {topics.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500">
            No topics proposed yet. Once the smoke check passes and a D0 snapshot exists, proposed clusters appear here.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex h-4 w-full overflow-hidden rounded-md bg-slate-100">
              {counts.approved > 0 && (
                <div className="bg-emerald-600" style={{ width: `${(counts.approved / total) * 100}%` }} title={`Approved: ${counts.approved}`} />
              )}
              {counts.proposed > 0 && (
                <div className="bg-amber-500" style={{ width: `${(counts.proposed / total) * 100}%` }} title={`Proposed: ${counts.proposed}`} />
              )}
              {counts.merged > 0 && (
                <div className="bg-sky-600" style={{ width: `${(counts.merged / total) * 100}%` }} title={`Merged: ${counts.merged}`} />
              )}
              {counts.rejected > 0 && (
                <div className="bg-slate-400" style={{ width: `${(counts.rejected / total) * 100}%` }} title={`Rejected: ${counts.rejected}`} />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
              <div><span className="text-slate-500">Approved:</span> <strong className="font-mono text-emerald-800">{counts.approved}</strong></div>
              <div><span className="text-slate-500">Proposed:</span> <strong className="font-mono text-amber-900">{counts.proposed}</strong></div>
              <div><span className="text-slate-500">Merged:</span> <strong className="font-mono text-sky-900">{counts.merged}</strong></div>
              <div><span className="text-slate-500">Rejected:</span> <strong className="font-mono text-slate-700">{counts.rejected}</strong></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* D3 Charts: Hypothesis Lifecycle Funnel & Accuracy vs Baselines             */
/* -------------------------------------------------------------------------- */

export function HypothesisFunnelChart({ report }: { report: D3TrialReport }) {
  const gen = report.candidates_generated;
  const maxFunnel = Math.max(1, gen);
  const autoRej = report.auto_rejected_count ?? 0;
  const reviewed = report.reviewed_eligible_count ?? report.approved_count + report.rejected_count;
  const outcomes = report.resolution_breakdown ?? {};
  const maxOutcome = Math.max(1, ...Object.values(outcomes));

  const funnelRows = [
    { label: "Generated", value: gen, color: "bg-[#102a43]" },
    { label: "Auto-rejected", value: autoRej, color: "bg-rose-600" },
    { label: "Reviewed eligible", value: reviewed, color: "bg-slate-500" },
    { label: "Approved", value: report.approved_count, color: "bg-emerald-600" },
    { label: "Rejected", value: report.rejected_count, color: "bg-amber-600" },
    { label: "Expired unreviewed", value: report.expired_unreviewed_count, color: "bg-slate-400" },
  ];

  const accuracyBars = [
    { label: "Hypotheses", value: report.accuracy_vs_baselines.hit_rate, color: "bg-[#087f83]" },
    { label: "last_value baseline", value: report.accuracy_vs_baselines.last_value_hit_rate ?? null, color: "bg-slate-500" },
    { label: "historical_mean baseline", value: report.accuracy_vs_baselines.historical_mean_hit_rate ?? null, color: "bg-[#102a43]" },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h4 className="text-xs font-semibold text-[#102a43]">Review lifecycle funnel</h4>
        <div className="mt-3 space-y-2">
          {funnelRows.map((row) => (
            <div key={row.label} className="space-y-0.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-700">{row.label}</span>
                <span className="font-mono tabular-nums text-slate-900">{row.value}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100">
                <div className={`h-full rounded-sm ${row.color}`} style={{ width: `${(row.value / maxFunnel) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h4 className="text-xs font-semibold text-[#102a43]">Resolution outcomes</h4>
        <div className="mt-3 space-y-2">
          {["true", "false", "ambiguous", "insufficient_data"].map((key) => {
            const val = outcomes[key] ?? 0;
            const color =
              key === "true"
                ? "bg-emerald-600"
                : key === "false"
                  ? "bg-rose-600"
                  : key === "ambiguous"
                    ? "bg-amber-500"
                    : "bg-slate-400";
            return (
              <div key={key} className="space-y-0.5">
                <div className="flex justify-between text-[11.5px]">
                  <span className="font-mono text-slate-700">{key}</span>
                  <span className="font-mono tabular-nums text-slate-900">{val}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100">
                  <div className={`h-full rounded-sm ${color}`} style={{ width: `${(val / maxOutcome) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] text-slate-500 tabular-nums">
          Approval rate: {fmtPct(report.approval_rate)} · Edit rate: {fmtPct(report.edit_rate)} · Disputed: {report.disputed_count ?? 0}
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h4 className="text-xs font-semibold text-[#102a43]">Hit rate vs baselines</h4>
        <div className="mt-3 space-y-2.5">
          {accuracyBars.map((b) => (
            <div key={b.label} className="space-y-0.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-slate-700">{b.label}</span>
                <span className="font-mono tabular-nums text-slate-900">{fmtPct(b.value)}</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-100">
                <div
                  className={`h-full rounded-sm ${b.color}`}
                  style={{ width: `${b.value !== null ? Math.round(b.value * 100) : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 font-mono text-[11px] tabular-nums text-slate-600">
          n={report.accuracy_vs_baselines.evaluated_count} evaluated · Brier={fmtNum(report.accuracy_vs_baselines.brier_score)}
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* D4 Chart: Weekly Activity Trend & History Gate Bar                         */
/* -------------------------------------------------------------------------- */

function metricValueForSeries(point: D4SeriesPoint, metric: string): number {
  if (metric === "eligible_event_count") return point.eligible_event_count;
  if (metric.startsWith("category:")) {
    const cat = metric.slice("category:".length);
    return point.by_category[cat] ?? 0;
  }
  return point.eligible_event_count;
}

export function TrendSeriesChart({
  d4,
  metric,
}: {
  d4: D4Response;
  metric: string;
}) {
  const series = d4.series ?? [];
  const activeMetric = metric || d4.report?.metric || "eligible_event_count";
  const comparableSet = new Set(d4.report?.comparable_iso_weeks ?? []);
  const cpSet = new Set((d4.report?.changepoints?.changepoints ?? []).map((c) => c.bucket));
  const minComp = d4.min_comparable_weeks || 12;
  const minAdv = d4.min_advanced_weeks || 16;

  const vals = series.map((s) => metricValueForSeries(s, activeMetric));
  const maxVal = Math.max(1, ...vals);
  const width = 720;
  const height = 220;
  const padL = 44;
  const padR = 20;
  const padT = 22;
  const padB = 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const xOf = (idx: number) =>
    series.length <= 1 ? padL + plotW / 2 : padL + (idx / (series.length - 1)) * plotW;
  const yOf = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const linePoints = series.map((s, i) => `${xOf(i)},${yOf(metricValueForSeries(s, activeMetric))}`).join(" ");

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">Comparable history gate progress</h4>
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {d4.complete_snapshots} complete · {minComp}w fit gate · {minAdv}w advanced gate
          </span>
        </div>
        <div className="relative mt-2.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${d4.complete_snapshots >= minAdv ? "bg-emerald-600" : d4.complete_snapshots >= minComp ? "bg-teal-700" : "bg-amber-500"}`}
            style={{ width: `${Math.min(100, Math.round((d4.complete_snapshots / minAdv) * 100))}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[#102a43]"
            style={{ left: `${(minComp / minAdv) * 100}%` }}
            title={`12-week fit gate (${minComp}/${minAdv})`}
          />
        </div>
        <div className="mt-1 flex justify-between font-mono text-[10.5px] text-slate-500">
          <span>0 wks</span>
          <span>12 wks (trend fit)</span>
          <span>16 wks (acceleration + changepoints)</span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#102a43]">
            Weekly activity series: <span className="font-mono font-medium">{activeMetric}</span>
          </h4>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#087f83]" />
              Complete / comparable
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              Incomplete / excluded
            </span>
          </div>
        </div>

        {series.length === 0 ? (
          <p className="mt-6 text-center text-xs text-slate-500">
            Freeze weekly snapshots in D0 to plot weekly signal activity here.
          </p>
        ) : (
          <svg
            role="img"
            aria-label={`Weekly activity series for ${activeMetric}`}
            viewBox={`0 0 ${width} ${height}`}
            className="mt-2 h-auto w-full"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + plotH * (1 - frac);
              return (
                <g key={frac}>
                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeWidth={1} />
                  <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                    {fmtNum(maxVal * frac, 1)}
                  </text>
                </g>
              );
            })}

            {d4.report?.level && (
              <line
                x1={padL}
                y1={yOf(d4.report.level.mean)}
                x2={width - padR}
                y2={yOf(d4.report.level.mean)}
                stroke="#64748b"
                strokeDasharray="4 4"
                strokeWidth={1.2}
              />
            )}

            {series.length > 1 && (
              <polyline fill="none" stroke="#102a43" strokeWidth={2} points={linePoints} />
            )}

            {series.map((s, idx) => {
              const v = metricValueForSeries(s, activeMetric);
              const x = xOf(idx);
              const y = yOf(v);
              const isComparable = comparableSet.size > 0 ? comparableSet.has(s.iso_week) : s.completeness === "complete";
              const isCp = cpSet.has(s.iso_week);
              return (
                <g key={s.iso_week}>
                  <title>
                    {s.iso_week} ({s.completeness}): {v}
                    {isCp ? " · Changepoint candidate" : ""}
                  </title>
                  {isCp && (
                    <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke="#be123c" strokeDasharray="3 3" strokeWidth={1} />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={isCp ? 5.5 : 4}
                    fill={isComparable ? "#087f83" : "#d97706"}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  {(series.length <= 16 || idx % 2 === 0) && (
                    <text x={x} y={height - 14} textAnchor="middle" fontSize="9.5" fill="#475569">
                      {s.iso_week.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* D5 Chart: Scenario Variant Parameter Delta Comparison                      */
/* -------------------------------------------------------------------------- */

export function ScenarioDeltaChart({ d5 }: { d5: D5Response }) {
  const scenarios = d5.family?.scenarios ?? [];
  if (scenarios.length === 0) return null;

  const params = [
    ...new Set(
      scenarios.flatMap((s) => s.parameter_change_trace.map((t) => t.parameter)),
    ),
  ];

  const maxAbs = Math.max(
    0.05,
    ...scenarios.flatMap((s) => s.parameter_change_trace.map((t) => Math.abs(t.delta))),
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold text-[#102a43]">
          Parameter deltas vs baseline preset ({d5.family?.baseline_preset_id})
        </h4>
        <span className="font-mono text-[11px] text-slate-500">
          Centered at 0 · protected capability parameters stay locked
        </span>
      </div>

      {params.length === 0 ? (
        <p className="text-xs text-slate-500">No parameter deltas recorded in this scenario family.</p>
      ) : (
        <div className="space-y-4">
          {params.map((param) => (
            <div key={param} className="space-y-1.5">
              <div className="font-mono text-[11px] font-medium text-slate-800">{param}</div>
              <div className="space-y-1">
                {scenarios.map((sc) => {
                  const trace = sc.parameter_change_trace.find((t) => t.parameter === param);
                  const delta = trace?.delta ?? 0;
                  const pct = Math.min(50, (Math.abs(delta) / maxAbs) * 50);
                  const positive = delta >= 0;
                  return (
                    <div key={`${param}-${sc.variant}`} className="grid grid-cols-[100px_1fr_76px] items-center gap-2 text-[11px]">
                      <span className="capitalize text-slate-600">{sc.variant}</span>
                      <div className="relative h-3 w-full rounded-sm bg-slate-100">
                        <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400" />
                        <div
                          className={`absolute top-0 bottom-0 rounded-sm ${positive ? "bg-[#087f83]" : "bg-amber-600"}`}
                          style={{
                            left: positive ? "50%" : `${50 - pct}%`,
                            width: `${pct}%`,
                          }}
                        />
                      </div>
                      <span className="text-right font-mono tabular-nums text-slate-800">
                        {delta > 0 ? "+" : ""}
                        {fmtNum(delta, 3)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
