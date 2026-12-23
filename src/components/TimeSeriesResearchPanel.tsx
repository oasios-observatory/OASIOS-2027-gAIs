import {saveArtifact,readArtifact} from "../utils/artifacts";
import { useCallback, useEffect, useMemo, useState } from "react";

type TimeSeriesBucket = "day" | "week" | "month";
type RollingWindowDays = 7 | 14 | 30;
type ObservationDataOrigin = "verified_external" | "illustrative_seed";

interface TimeSeriesPoint {
  bucket: string;
  start_date: string;
  end_date: string;
  count: number;
  raw_count: number;
  duplicate_count: number;
  independence_group_count: number;
  diversity_adjusted_count: number;
  mean_relevance: number;
  mean_confidence: number;
  domain_counts: Record<string, number>;
  unverified_count: number;
  unverified_share_pct: number;
  code_or_crowd_share_pct: number;
  top_source: string | null;
  top_source_share_pct: number;
  new_feeds: string[];
  rolling_count: number;
  rolling_diversity_adjusted_count: number;
  rolling_relevance: number;
  bias_flags: string[];
}

interface TrendVelocity {
  slope_per_bucket: number;
  slope_per_day: number;
  r_squared: number;
  direction: "rising" | "falling" | "flat";
}

interface FeedCoverageBiasItem {
  bucket: string;
  flags: string[];
  count: number;
  diversity_adjusted_count: number;
  top_source: string | null;
  top_source_share_pct: number;
  code_or_crowd_share_pct: number;
  unverified_share_pct: number;
  new_feeds: string[];
  note: string;
}

interface SignalTimeSeriesResponse {
  bucket: TimeSeriesBucket;
  window_days: RollingWindowDays;
  rolling_window_bins: number;
  domain: string | null;
  include_residual: boolean;
  exclude_unverified: boolean;
  truncated_start: boolean;
  date_range: { start: string | null; end: string | null };
  summary: {
    total_raw_signals: number;
    total_deduplicated_signals: number;
    total_duplicates_excluded: number;
    total_buckets: number;
    non_empty_buckets: number;
    mean_count_per_bucket: number;
    mean_diversity_adjusted_per_bucket: number;
    mean_relevance: number;
    mean_confidence: number;
    distinct_sources: number;
    distinct_independence_groups: number;
    unverified_share_pct: number;
    velocity_count: TrendVelocity;
    velocity_diversity_adjusted: TrendVelocity;
  };
  available_domains: string[];
  series: TimeSeriesPoint[];
  feed_coverage_bias: FeedCoverageBiasItem[];
  methodology_note: string;
}

interface ChangepointCandidate {
  bucket: string;
  start_date: string;
  direction: "up" | "down";
  kind: "burst" | "drop" | "regime_shift";
  count: number;
  diversity_adjusted_count: number;
  z_score: number;
  raw_z_score: number;
  cusum_score: number;
  top_domains: Array<{ domain: string; count: number; share_pct: number }>;
  top_signals: Array<{
    id: string;
    title: string;
    source_name: string;
    classification: string;
    relevance_score: number;
    review_status: string;
  }>;
  bias_flags: string[];
}

interface SignalChangepointsResponse {
  total_buckets: number;
  changepoints: ChangepointCandidate[];
  methodology_note: string;
}

interface CrossCorrelationLagPoint {
  lag_days: number;
  overlap_n: number;
  pearson_r: number | null;
  spearman_rho: number | null;
  diversity_pearson_r: number | null;
  diversity_spearman_rho: number | null;
}

interface CrossCorrelationResponse {
  status: "ok" | "insufficient_data";
  reason: string | null;
  indicator_id: string | null;
  indicator_unit: string | null;
  domain: string | null;
  data_origin: ObservationDataOrigin;
  bucket: "day" | "week";
  max_lag_days: number;
  lag_step_days: number;
  min_overlap: number;
  signal_buckets_total: number;
  observation_points_in_origin: number;
  observation_buckets_total: number;
  max_overlap_n: number;
  best_lag_days: number | null;
  best_pearson_r: number | null;
  best_spearman_rho: number | null;
  best_diversity_spearman_rho: number | null;
  lag_series: CrossCorrelationLagPoint[];
  available_indicators: Array<{
    indicator_id: string;
    unit: string;
    verified_external_count: number;
    illustrative_seed_count: number;
  }>;
  available_domains: string[];
  methodology_note: string;
}

function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function triggerCsvDownload(filename: string, rows: Array<Array<unknown>>): void {
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function TimeSeriesResearchPanel() {
  const [bucket, setBucket] = useState<TimeSeriesBucket>("week");
  const [windowDays, setWindowDays] = useState<RollingWindowDays>(14);
  const [domain, setDomain] = useState<string>("all");
  const [includeResidual, setIncludeResidual] = useState<boolean>(true);
  const [excludeUnverified, setExcludeUnverified] = useState<boolean>(false);

  const [tsData, setTsData] = useState<SignalTimeSeriesResponse | null>(()=>readArtifact<SignalTimeSeriesResponse>("series")?.data??null);
  const [cpData, setCpData] = useState<SignalChangepointsResponse | null>(()=>readArtifact<SignalChangepointsResponse>("changes")?.data??null);
  const [loadingTs, setLoadingTs] = useState<boolean>(false);
  const [tsError, setTsError] = useState<string | null>(null);
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);

  // Empirical Cross-Correlation state
  const [dataOrigin, setDataOrigin] =
    useState<ObservationDataOrigin>("verified_external");
  const [indicatorId, setIndicatorId] = useState<string>("");
  const [maxLagDays, setMaxLagDays] = useState<number>(60);
  const [minOverlap, setMinOverlap] = useState<number>(6);
  const [ccData, setCcData] = useState<CrossCorrelationResponse | null>(()=>readArtifact<CrossCorrelationResponse>("lags")?.data??null);
  const [loadingCc, setLoadingCc] = useState<boolean>(false);
  const [ccError, setCcError] = useState<string | null>(null);
  const [hoveredLagIdx, setHoveredLagIdx] = useState<number | null>(null);

  const fetchTimeSeries = useCallback(async () => {
    setLoadingTs(true);
    setTsError(null);
    try {
      const params = new URLSearchParams({
        bucket,
        window: String(windowDays),
        includeResidual: String(includeResidual),
        excludeUnverified: String(excludeUnverified),
      });
      if (domain && domain !== "all") {
        params.set("domain", domain);
      }
      const [tsRes, cpRes] = await Promise.all([
        fetch(`/api/signals/time-series?${params.toString()}`),
        fetch(`/api/signals/changepoints?${params.toString()}`),
      ]);
      if (!tsRes.ok) {
        throw new Error(`Time-series request failed (${tsRes.status})`);
      }
      if (!cpRes.ok) {
        throw new Error(`Changepoints request failed (${cpRes.status})`);
      }
      const [tsJson, cpJson] = (await Promise.all([
        tsRes.json(),
        cpRes.json(),
      ])) as [SignalTimeSeriesResponse, SignalChangepointsResponse];
      const inputs={bucket,windowDays,domain,includeResidual,excludeUnverified};
      await Promise.all([saveArtifact("series",tsJson,inputs),saveArtifact("changes",cpJson,inputs)]);
      setTsData(tsJson);
      setCpData(cpJson);
    } catch (err) {
      setTsError(
        err instanceof Error ? err.message : "Failed to load time-series analysis."
      );
    } finally {
      setLoadingTs(false);
    }
  }, [bucket, windowDays, domain, includeResidual, excludeUnverified]);

  const fetchCrossCorrelation = useCallback(async () => {
    setLoadingCc(true);
    setCcError(null);
    try {
      const params = new URLSearchParams({
        data_origin: dataOrigin,
        bucket: bucket === "day" ? "day" : "week",
        max_lag_days: String(maxLagDays),
        lag_step_days: bucket === "day" ? "7" : "7",
        min_overlap: String(minOverlap),
        excludeUnverified: String(excludeUnverified),
      });
      if (domain && domain !== "all") {
        params.set("domain", domain);
      }
      if (indicatorId) {
        params.set("indicator_id", indicatorId);
      }
      const res = await fetch(
        `/api/empirical/cross-correlation?${params.toString()}`
      );
      if (!res.ok) {
        throw new Error(`Cross-correlation request failed (${res.status})`);
      }
      const json = (await res.json()) as CrossCorrelationResponse;
      await saveArtifact("lags",json,{indicatorId,maxLagDays,minOverlap,dataOrigin,domain});
      setCcData(json);
    } catch (err) {
      setCcError(
        err instanceof Error ? err.message : "Failed to load cross-correlation."
      );
    } finally {
      setLoadingCc(false);
    }
  }, [dataOrigin, bucket, maxLagDays, minOverlap, excludeUnverified, domain, indicatorId]);

  useEffect(() => {
    void fetchTimeSeries();
  }, [fetchTimeSeries]);

  useEffect(() => {
    void fetchCrossCorrelation();
  }, [fetchCrossCorrelation]);

  const changepointMap = useMemo(() => {
    const map = new Map<string, ChangepointCandidate>();
    for (const cp of cpData?.changepoints ?? []) {
      map.set(cp.bucket, cp);
    }
    return map;
  }, [cpData]);

  const handleExportTimeSeriesCsv = () => {
    if (!tsData) return;
    const rows: Array<Array<unknown>> = [
      [
        "bucket",
        "start_date",
        "end_date",
        "count_deduplicated",
        "raw_count",
        "duplicates_excluded",
        "independence_groups",
        "diversity_adjusted_count",
        "rolling_count",
        "rolling_diversity_adjusted_count",
        "mean_relevance",
        "mean_confidence",
        "unverified_share_pct",
        "top_source",
        "top_source_share_pct",
        "bias_flags",
      ],
      ...tsData.series.map((p) => [
        p.bucket,
        p.start_date,
        p.end_date,
        p.count,
        p.raw_count,
        p.duplicate_count,
        p.independence_group_count,
        p.diversity_adjusted_count,
        p.rolling_count,
        p.rolling_diversity_adjusted_count,
        p.mean_relevance,
        p.mean_confidence,
        p.unverified_share_pct,
        p.top_source ?? "",
        p.top_source_share_pct,
        p.bias_flags.join(";"),
      ]),
    ];
    triggerCsvDownload(`oasios-signal-timeseries-${bucket}.csv`, rows);
  };

  const handleExportCrossCorrCsv = () => {
    if (!ccData) return;
    const rows: Array<Array<unknown>> = [
      [
        "indicator_id",
        "data_origin",
        "domain",
        "lag_days",
        "overlap_n",
        "pearson_r",
        "spearman_rho",
        "diversity_pearson_r",
        "diversity_spearman_rho",
      ],
      ...ccData.lag_series.map((l) => [
        ccData.indicator_id ?? "",
        ccData.data_origin,
        ccData.domain ?? "all",
        l.lag_days,
        l.overlap_n,
        l.pearson_r ?? "",
        l.spearman_rho ?? "",
        l.diversity_pearson_r ?? "",
        l.diversity_spearman_rho ?? "",
      ]),
    ];
    triggerCsvDownload(
      `oasios-cross-corr-${ccData.indicator_id ?? "none"}-${ccData.data_origin}.csv`,
      rows
    );
  };

  // SVG chart geometry
  const chartW = 760;
  const chartH = 230;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const series = tsData?.series ?? [];
  const maxY = Math.max(
    1,
    ...series.map((p) =>
      Math.max(p.count, p.diversity_adjusted_count, p.rolling_count)
    )
  );
  const yScale = (val: number) => padT + plotH - (val / maxY) * plotH;
  const barStep = series.length > 0 ? plotW / series.length : plotW;
  const barW = Math.max(2, Math.min(24, barStep * 0.65));
  const xCenter = (idx: number) => padL + idx * barStep + barStep / 2;

  const divLinePath = series
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${xCenter(i).toFixed(1)},${yScale(
          p.diversity_adjusted_count
        ).toFixed(1)}`
    )
    .join(" ");

  const rollingLinePath = series
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${xCenter(i).toFixed(1)},${yScale(
          p.rolling_count
        ).toFixed(1)}`
    )
    .join(" ");

  const hoveredPoint =
    hoveredBucketIdx !== null ? series[hoveredBucketIdx] ?? null : null;
  const hoveredCp = hoveredPoint ? changepointMap.get(hoveredPoint.bucket) : undefined;

  const availableDomains = tsData?.available_domains ?? [];
  const lagSeries = ccData?.lag_series ?? [];
  const lagChartW = 680;
  const lagChartH = 165;
  const lagPadL = 42;
  const lagPadR = 16;
  const lagPadT = 14;
  const lagPadB = 28;
  const lagPlotW = lagChartW - lagPadL - lagPadR;
  const lagPlotH = lagChartH - lagPadT - lagPadB;
  const lagZeroY = lagPadT + lagPlotH / 2;
  const lagStepW = lagSeries.length > 0 ? lagPlotW / lagSeries.length : lagPlotW;
  const lagBarW = Math.max(4, Math.min(26, lagStepW * 0.65));
  const hoveredLag = hoveredLagIdx !== null ? lagSeries[hoveredLagIdx] ?? null : null;

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Bucket</span>
            <select
              value={bucket}
              onChange={(e) => setBucket(e.target.value as TimeSeriesBucket)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Rolling Window</span>
            <select
              value={windowDays}
              onChange={(e) =>
                setWindowDays(Number(e.target.value) as RollingWindowDays)
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value={7}>7d</option>
              <option value={14}>14d</option>
              <option value={30}>30d</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Domain</span>
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value="all">All domains</option>
              {availableDomains.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 pb-1 text-slate-700">
            <input
              type="checkbox"
              checked={includeResidual}
              onChange={(e) => setIncludeResidual(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Include residual</span>
          </label>
          <label className="flex items-center gap-1.5 pb-1 text-slate-700">
            <input
              type="checkbox"
              checked={excludeUnverified}
              onChange={(e) => setExcludeUnverified(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Exclude unverified</span>
          </label>
        </div>
        <button
          type="button"
          onClick={handleExportTimeSeriesCsv}
          disabled={!tsData || series.length === 0}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Export Series CSV
        </button>
      </div>

      {tsError && (
        <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {tsError}
        </div>
      )}

      {/* Summary KPI strip */}
      {tsData && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Deduped Volume
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {tsData.summary.total_deduplicated_signals}
            </div>
            <div className="text-[10px] text-slate-500">
              {tsData.summary.total_duplicates_excluded} cluster dupes dropped
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Diversity-Adj / Bin
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-indigo-700">
              {tsData.summary.mean_diversity_adjusted_per_bucket}
            </div>
            <div className="text-[10px] text-slate-500">
              {tsData.summary.distinct_independence_groups} indep. groups
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Trend Velocity
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {tsData.summary.velocity_count.slope_per_bucket >= 0 ? "+" : ""}
              {tsData.summary.velocity_count.slope_per_bucket}/bin
            </div>
            <div className="text-[10px] text-slate-500">
              {tsData.summary.velocity_count.direction} (R²=
              {tsData.summary.velocity_count.r_squared})
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Changepoints
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-rose-700">
              {cpData?.changepoints.length ?? 0}
            </div>
            <div className="text-[10px] text-slate-500">
              {tsData.feed_coverage_bias.length} bias-flagged bins
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Unverified Share
            </div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {tsData.summary.unverified_share_pct}%
            </div>
            <div className="text-[10px] text-slate-500">
              {tsData.summary.distinct_sources} distinct feeds
            </div>
          </div>
        </div>
      )}

      {/* Main SVG Time-Series Chart */}
      <div className="rounded-md border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-slate-800">
            Signal Volume, Diversity-Adjusted Activity &amp; Burst Markers
            {loadingTs && (
              <span className="ml-2 font-normal text-slate-400">Updating...</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-300" />
              Deduped count
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-amber-400" />
              Bias-flagged bin
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3.5 bg-indigo-600" />
              Diversity-adj.
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-emerald-600" />
              Rolling ({windowDays}d)
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-rose-600" />
              Changepoint
            </span>
          </div>
        </div>

        {series.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No dated signals match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="h-auto w-full min-w-[540px]"
              role="img"
              aria-label="Signal time series chart"
            >
              {/* Horizontal gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + plotH - frac * plotH;
                const label = Math.round(maxY * frac * 10) / 10;
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth={1}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[9px]"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {series.map((p, i) => {
                const h = (p.count / maxY) * plotH;
                const hasBias = p.bias_flags.length > 0;
                const isHover = hoveredBucketIdx === i;
                return (
                  <g
                    key={p.bucket}
                    onMouseEnter={() => setHoveredBucketIdx(i)}
                    onMouseLeave={() => setHoveredBucketIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padL + i * barStep}
                      y={padT}
                      width={barStep}
                      height={plotH}
                      fill={isHover ? "#f1f5f9" : "transparent"}
                    />
                    <rect
                      x={xCenter(i) - barW / 2}
                      y={yScale(p.count)}
                      width={barW}
                      height={Math.max(0, h)}
                      fill={hasBias ? "#fbbf24" : "#cbd5e1"}
                      rx={1.5}
                    />
                  </g>
                );
              })}

              {/* Rolling average line */}
              {series.length > 1 && (
                <path
                  d={rollingLinePath}
                  fill="none"
                  stroke="#059669"
                  strokeWidth={1.75}
                  strokeDasharray="4 3"
                />
              )}

              {/* Diversity-adjusted volume line */}
              {series.length > 1 && (
                <path
                  d={divLinePath}
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth={2}
                />
              )}

              {/* Changepoint markers */}
              {series.map((p, i) => {
                const cp = changepointMap.get(p.bucket);
                if (!cp) return null;
                const cy = yScale(Math.max(p.count, p.diversity_adjusted_count)) - 5;
                return (
                  <circle
                    key={`cp-${p.bucket}`}
                    cx={xCenter(i)}
                    cy={Math.max(padT + 4, cy)}
                    r={4}
                    fill={cp.direction === "up" ? "#e11d48" : "#0284c7"}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                );
              })}

              {/* X-axis tick labels */}
              {series.map((p, i) => {
                const step = Math.max(1, Math.ceil(series.length / 8));
                if (i % step !== 0 && i !== series.length - 1) return null;
                return (
                  <text
                    key={`xl-${p.bucket}`}
                    x={xCenter(i)}
                    y={chartH - 12}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[9px]"
                  >
                    {p.bucket}
                  </text>
                );
              })}
            </svg>
          </div>
        )}

        {/* Hover readout */}
        <div className="mt-2 min-h-[28px] rounded bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
          {hoveredPoint ? (
            <span>
              <strong>{hoveredPoint.bucket}</strong> · deduped=
              {hoveredPoint.count} (raw={hoveredPoint.raw_count}) · div-adj=
              {hoveredPoint.diversity_adjusted_count} · rolling=
              {hoveredPoint.rolling_count} · rel={hoveredPoint.mean_relevance} ·
              top={hoveredPoint.top_source ?? "none"} (
              {hoveredPoint.top_source_share_pct}%)
              {hoveredPoint.bias_flags.length > 0 && (
                <span className="ml-2 font-sans font-semibold text-amber-700">
                  [{hoveredPoint.bias_flags.join(", ")}]
                </span>
              )}
              {hoveredCp && (
                <span className="ml-2 font-sans font-semibold text-rose-700">
                  CP: {hoveredCp.kind} (z={hoveredCp.z_score})
                </span>
              )}
            </span>
          ) : (
            <span className="font-sans text-slate-500">
              Hover any bucket to inspect deduplicated volume, source diversity, rolling average, and bias flags.
              {tsData?.truncated_start && " (Older buckets truncated at 400-bin cap.)"}
            </span>
          )}
        </div>
      </div>

      {/* Changepoints & Feed-Coverage Bias Diagnostics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-md border border-slate-200 bg-white p-3">
          <h4 className="mb-2 text-xs font-semibold text-slate-900">
            Dated Changepoints &amp; Bursts (z-score / CUSUM)
          </h4>
          {!cpData || cpData.changepoints.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">
              No statistically notable bursts, drops, or CUSUM shifts detected.
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2 py-1">Bucket</th>
                    <th className="px-2 py-1">Type</th>
                    <th className="px-2 py-1 text-right">n / div</th>
                    <th className="px-2 py-1 text-right">z / CUSUM</th>
                    <th className="px-2 py-1">Top Signal / Domain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cpData.changepoints.map((cp) => (
                    <tr key={cp.bucket} className="align-top">
                      <td className="px-2 py-1.5 font-mono whitespace-nowrap">
                        {cp.bucket}
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={`font-medium ${
                            cp.direction === "up"
                              ? "text-rose-700"
                              : "text-sky-700"
                          }`}
                        >
                          {cp.kind}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {cp.count} / {cp.diversity_adjusted_count}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {cp.z_score} / {cp.cusum_score}
                      </td>
                      <td className="px-2 py-1.5 text-slate-700">
                        <div className="line-clamp-1 font-medium">
                          {cp.top_signals[0]?.title ?? "—"}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {cp.top_domains.map((d) => `${d.domain} (${d.count})`).join(", ")}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-md border border-slate-200 bg-white p-3">
          <h4 className="mb-2 text-xs font-semibold text-slate-900">
            Feed-Coverage Bias Diagnostics
          </h4>
          {!tsData || tsData.feed_coverage_bias.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">
              No single-source spikes, new-feed onsets, or unverified-source concentration flags detected.
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2 py-1">Bucket</th>
                    <th className="px-2 py-1">Flags</th>
                    <th className="px-2 py-1">Diagnostic Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tsData.feed_coverage_bias.map((b) => (
                    <tr key={b.bucket} className="align-top">
                      <td className="px-2 py-1.5 font-mono whitespace-nowrap">
                        {b.bucket}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[10px] text-amber-800">
                        {b.flags.join(", ")}
                      </td>
                      <td className="px-2 py-1.5 text-slate-700">{b.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Empirical Indicator Cross-Correlation */}
      <div className="rounded-md border border-slate-200 bg-white p-3">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-xs font-semibold text-slate-900">
              Empirical Indicator Lag Cross-Correlation
            </h4>
            <p className="text-[11px] text-slate-500">
              Strictly separates <span className="font-mono">verified_external</span> from{" "}
              <span className="font-mono">illustrative_seed</span> observations. Positive lag means signal volume leads the indicator.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCrossCorrCsv}
            disabled={!ccData || ccData.lag_series.length === 0}
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Export Lag CSV
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-3 rounded bg-slate-50 p-2.5 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Data Origin</span>
            <select
              value={dataOrigin}
              onChange={(e) =>
                setDataOrigin(e.target.value as ObservationDataOrigin)
              }
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value="verified_external">verified_external (default)</option>
              <option value="illustrative_seed">illustrative_seed (sandbox only)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Indicator</span>
            <select
              value={indicatorId || ccData?.indicator_id || ""}
              onChange={(e) => setIndicatorId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              {(ccData?.available_indicators ?? []).length === 0 ? (
                <option value="">No indicators logged</option>
              ) : (
                (ccData?.available_indicators ?? []).map((ind) => (
                  <option key={ind.indicator_id} value={ind.indicator_id}>
                    {ind.indicator_id} (ver={ind.verified_external_count}, seed=
                    {ind.illustrative_seed_count})
                  </option>
                ))
              )}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Max Lag</span>
            <select
              value={maxLagDays}
              onChange={(e) => setMaxLagDays(Number(e.target.value))}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value={28}>±28d</option>
              <option value={60}>±60d</option>
              <option value={90}>±90d</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600">Min Overlap</span>
            <select
              value={minOverlap}
              onChange={(e) => setMinOverlap(Number(e.target.value))}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value={4}>4 bins</option>
              <option value={6}>6 bins</option>
              <option value={10}>10 bins</option>
            </select>
          </label>
          {loadingCc && <span className="pb-1 text-[11px] text-slate-400">Computing...</span>}
        </div>

        {ccError && (
          <div className="mb-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {ccError}
          </div>
        )}

        {ccData && ccData.status === "insufficient_data" ? (
          <div className="rounded border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-900">
            <span className="font-mono font-semibold">insufficient_data</span>:{" "}
            {ccData.reason}
          </div>
        ) : ccData ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-4 rounded bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-700 tabular-nums">
              <span>
                Origin: <strong>{ccData.data_origin}</strong>
              </span>
              <span>
                Best lag: <strong>{ccData.best_lag_days}d</strong>
              </span>
              <span>
                Spearman ρ: <strong>{ccData.best_spearman_rho}</strong>
              </span>
              <span>
                Pearson r: <strong>{ccData.best_pearson_r}</strong>
              </span>
              <span>
                Max overlap: <strong>{ccData.max_overlap_n}</strong> bins
              </span>
            </div>

            <div className="overflow-x-auto">
              <svg
                viewBox={`0 0 ${lagChartW} ${lagChartH}`}
                className="h-auto w-full min-w-[480px]"
                role="img"
                aria-label="Lag cross-correlation chart"
              >
                {[-1, -0.5, 0, 0.5, 1].map((v) => {
                  const y = lagZeroY - v * (lagPlotH / 2);
                  return (
                    <g key={v}>
                      <line
                        x1={lagPadL}
                        y1={y}
                        x2={lagChartW - lagPadR}
                        y2={y}
                        stroke={v === 0 ? "#475569" : "#e2e8f0"}
                        strokeWidth={v === 0 ? 1.2 : 1}
                      />
                      <text
                        x={lagPadL - 6}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-500 font-mono text-[9px]"
                      >
                        {v.toFixed(1)}
                      </text>
                    </g>
                  );
                })}
                {lagSeries.map((l, idx) => {
                  const cx = lagPadL + idx * lagStepW + lagStepW / 2;
                  const val = l.spearman_rho ?? 0;
                  const hasVal = l.spearman_rho !== null;
                  const barH = Math.abs(val) * (lagPlotH / 2);
                  const y = val >= 0 ? lagZeroY - barH : lagZeroY;
                  const isBest = l.lag_days === ccData.best_lag_days;
                  return (
                    <g
                      key={l.lag_days}
                      onMouseEnter={() => setHoveredLagIdx(idx)}
                      onMouseLeave={() => setHoveredLagIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={lagPadL + idx * lagStepW}
                        y={lagPadT}
                        width={lagStepW}
                        height={lagPlotH}
                        fill={hoveredLagIdx === idx ? "#f1f5f9" : "transparent"}
                      />
                      {hasVal ? (
                        <rect
                          x={cx - lagBarW / 2}
                          y={y}
                          width={lagBarW}
                          height={Math.max(2, barH)}
                          fill={
                            isBest
                              ? "#4f46e5"
                              : val >= 0
                                ? "#10b981"
                                : "#f43f5e"
                          }
                          rx={1}
                        />
                      ) : (
                        <circle cx={cx} cy={lagZeroY} r={2} fill="#cbd5e1" />
                      )}
                      {(idx % Math.max(1, Math.ceil(lagSeries.length / 9)) === 0 ||
                        l.lag_days === 0) && (
                        <text
                          x={cx}
                          y={lagChartH - 8}
                          textAnchor="middle"
                          className="fill-slate-500 font-mono text-[9px]"
                        >
                          {l.lag_days > 0 ? `+${l.lag_days}d` : `${l.lag_days}d`}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="font-mono text-[11px] text-slate-600">
              {hoveredLag ? (
                <span>
                  lag={hoveredLag.lag_days > 0 ? `+${hoveredLag.lag_days}` : hoveredLag.lag_days}d ·
                  overlap_n={hoveredLag.overlap_n} · Spearman ρ=
                  {hoveredLag.spearman_rho ?? "insufficient"} · Pearson r=
                  {hoveredLag.pearson_r ?? "insufficient"} · div-adj ρ=
                  {hoveredLag.diversity_spearman_rho ?? "insufficient"}
                </span>
              ) : (
                <span className="font-sans text-slate-500">
                  Hover a lag bar to inspect overlap count, Spearman ρ, Pearson r, and diversity-adjusted correlation.
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
