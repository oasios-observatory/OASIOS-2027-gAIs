import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Printer,
  RefreshCw,
} from "lucide-react";
import {
  PLAIN_REPORT_FOCUS_OPTIONS,
  buildPlainLanguageReport,
  downloadPlainLanguagePdf,
  renderPlainLanguageMarkdown,
  type EvidenceTier,
  type PlainReportFocus,
} from "../utils/plainLanguageReport";
import type { ReportDataPayload } from "../utils/reportAnalytics";

const TIER_STYLES: Record<EvidenceTier, { badge: string; label: string }> = {
  strong: {
    badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
    label: "Strong finding",
  },
  emerging: {
    badge: "border-indigo-200 bg-indigo-50 text-indigo-800",
    label: "Emerging signal",
  },
  speculative: {
    badge: "border-slate-200 bg-slate-100 text-slate-700",
    label: "Speculative",
  },
  weak: {
    badge: "border-amber-200 bg-amber-50 text-amber-800",
    label: "Weak signal",
  },
  caution: {
    badge: "border-rose-200 bg-rose-50 text-rose-800",
    label: "Caution",
  },
};

const TONE_TEXT: Record<"good" | "warn" | "bad" | "neutral", string> = {
  good: "text-emerald-800 font-semibold",
  warn: "text-amber-800 font-semibold",
  bad: "text-rose-800 font-semibold",
  neutral: "text-slate-900 font-semibold",
};

export function PlainLanguageReportTab({
  data,
  loadError,
  onRefreshWorkspace,
}: {
  data: ReportDataPayload | null;
  loadError?: string | null;
  onRefreshWorkspace?: () => Promise<void>;
}) {
  const [focus, setFocus] = useState<PlainReportFocus>("full");
  const [showTechnical, setShowTechnical] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const report = useMemo(
    () => (data ? buildPlainLanguageReport(data, { focus }) : null),
    [data, focus],
  );

  async function handleRefresh() {
    if (!onRefreshWorkspace) return;
    setRefreshing(true);
    try {
      await onRefreshWorkspace();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCopyMarkdown() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(renderPlainLanguageMarkdown(report));
      setCopied(true);
      setExportNote("Copied plain-language report as Markdown.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setExportNote("Could not access clipboard. Use Download Markdown instead.");
    }
  }

  function handleDownloadMarkdown() {
    if (!report) return;
    const md = renderPlainLanguageMarkdown(report);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oasios-plain-report-${report.focus}-${report.generatedAt.slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNote("Downloaded plain-language Markdown report.");
  }

  function handleDownloadPdf() {
    if (!report) return;
    const res = downloadPlainLanguagePdf(report);
    setExportNote(`Saved ${res.filename} (${res.pageCount} pages).`);
  }

  if (!data || !report) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600">
        {loadError ? (
          <p className="text-rose-700">Unable to load report data: {loadError}</p>
        ) : (
          <p>Loading plain-language report data...</p>
        )}
      </div>
    );
  }

  const gateBadge =
    report.publicationState === "cleared"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : report.publicationState === "flagged"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : report.publicationState === "blocked"
          ? "border-rose-200 bg-rose-50 text-rose-800"
          : "border-slate-200 bg-slate-100 text-slate-700";

  return (
    <div className="space-y-5">
      {/* Controls & Export Toolbar */}
      <div className="no-print rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Plain-Language Reports</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Same verified data as the technical dossier, rewritten in everyday English with plain explanations for every metric.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRefreshWorkspace && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy Text"}
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Markdown
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-700"
            >
              <FileText className="h-3.5 w-3.5" />
              Download Plain PDF
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
          {PLAIN_REPORT_FOCUS_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              aria-pressed={focus === opt.key}
              title={opt.description}
              onClick={() => setFocus(opt.key)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                focus === opt.key
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                  : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {exportNote && (
          <p className="mt-2 text-xs text-slate-600" role="status">
            {exportNote}
          </p>
        )}
      </div>

      {/* Report Document */}
      <article className="mx-auto max-w-4xl space-y-6 rounded-lg border border-slate-200 bg-white p-6 text-slate-800 sm:p-8">
        <header className="border-b border-slate-200 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
              Plain-Language Brief
            </span>
            <span className={`rounded-md border px-2.5 py-0.5 text-xs font-medium ${gateBadge}`}>
              Gate: {report.publicationState}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">{report.title}</h1>
          <p className="mt-1 text-sm text-slate-600">{report.subtitle}</p>
          <p className="mt-2 text-xs text-slate-500">
            Generated {report.generatedAt.slice(0, 10)} · Original technical dossier remains available under Output → Reports.
          </p>
        </header>

        {/* 1. Overview */}
        <section className="space-y-2.5">
          <h2 className="text-lg font-semibold text-slate-900">1. Overview</h2>
          {report.overview.map((p, idx) => (
            <p key={idx} className="text-sm leading-relaxed text-slate-700">
              {p}
            </p>
          ))}
        </section>

        {/* 2. Key Findings */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">2. Key Findings</h2>
          <ul className="space-y-2.5">
            {report.keyFindings.map((f, idx) => {
              const style = TIER_STYLES[f.tier];
              return (
                <li
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${style.badge}`}>
                      {style.label}
                    </span>
                    <span className="font-semibold text-slate-900">{f.title}</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700">{f.text}</p>
                </li>
              );
            })}
          </ul>

          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              How to read evidence strength
            </h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {report.evidenceGuide.map((g) => (
                <div key={g.tier} className="text-xs text-slate-600">
                  <span
                    className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${TIER_STYLES[g.tier].badge}`}
                  >
                    {g.label}
                  </span>
                  <p className="mt-1 leading-snug">{g.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. Detailed Analysis */}
        <section className="space-y-5">
          <h2 className="text-lg font-semibold text-slate-900">3. Detailed Analysis</h2>
          {report.detailedSections.map((sec) => (
            <div key={sec.id} className="space-y-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
              <h3 className="text-base font-semibold text-slate-900">{sec.title}</h3>
              {sec.paragraphs.map((p, idx) => (
                <p key={idx} className="text-sm leading-relaxed text-slate-700">
                  {p}
                </p>
              ))}
              {sec.table && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="px-3.5 py-2 font-semibold">{sec.table.columns[0]}</th>
                        <th className="px-3.5 py-2 font-semibold">{sec.table.columns[1]}</th>
                        <th className="px-3.5 py-2 font-semibold">{sec.table.columns[2]}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sec.table.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="align-top">
                          <td className="px-3.5 py-2.5 font-medium text-slate-900">{row.metric}</td>
                          <td className={`px-3.5 py-2.5 whitespace-nowrap ${TONE_TEXT[row.tone ?? "neutral"]}`}>
                            {row.result}
                          </td>
                          <td className="px-3.5 py-2.5 leading-relaxed text-slate-600">{row.meaning}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {sec.callout && (
                <div className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${TIER_STYLES[sec.callout.tier].badge}`}>
                  <strong className="font-semibold">{TIER_STYLES[sec.callout.tier].label}: </strong>
                  {sec.callout.text}
                </div>
              )}
            </div>
          ))}
        </section>

        {/* 4. What the Results Mean */}
        <section className="space-y-2.5 border-t border-slate-100 pt-5">
          <h2 className="text-lg font-semibold text-slate-900">4. What the Results Mean</h2>
          {report.whatItMeans.map((p, idx) => (
            <p key={idx} className="text-sm leading-relaxed text-slate-700">
              {p}
            </p>
          ))}
        </section>

        {/* 5. Limitations and Cautions */}
        <section className="space-y-2.5 border-t border-slate-100 pt-5">
          <h2 className="text-lg font-semibold text-slate-900">5. Limitations and Cautions</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
            {report.limitations.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>

        {/* 6. Overall Conclusion */}
        <section className="space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-4">
          <h2 className="text-lg font-semibold text-indigo-950">6. Overall Conclusion</h2>
          {report.conclusion.map((p, idx) => (
            <p key={idx} className="text-sm leading-relaxed text-slate-800">
              {p}
            </p>
          ))}
        </section>

        {/* Technical Notes & Traceability */}
        <section className="border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setShowTechnical((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            {showTechnical ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            Technical Notes &amp; Traceability ({report.technicalNotes.length} items)
          </button>
          {showTechnical && (
            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[420px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <th className="px-3.5 py-2 font-semibold">Item</th>
                    <th className="px-3.5 py-2 font-semibold">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.technicalNotes.map((n, idx) => (
                    <tr key={idx}>
                      <td className="px-3.5 py-2 font-medium text-slate-700 whitespace-nowrap">{n.label}</td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-slate-600 break-all">{n.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </article>
    </div>
  );
}
