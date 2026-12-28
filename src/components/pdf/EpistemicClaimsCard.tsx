import { useState } from "react";
import { Check, Copy, ExternalLink, ShieldCheck } from "lucide-react";
import {
  EPISTEMIC_TIER_META,
  renderEpistemicClaimsMarkdown,
  type EpistemicClaimsLedger,
} from "../../utils/epistemicReportClaims";

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

export function EpistemicClaimsCard({ ledger }: { ledger: EpistemicClaimsLedger }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(renderEpistemicClaimsMarkdown(ledger));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts.
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#102a43]">
            <ShieldCheck size={14} aria-hidden="true" className="text-teal-700" />
            Separated Claim Ledger ({ledger.mode === "brief" ? "Short Brief" : "Full Dossier"})
          </h4>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Facts, interpretations, hypotheses, and speculation are separated below, with factual claims linked to source records.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${
              ledger.traceability.untraced_fact_ids.length === 0
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {ledger.traceability.fact_with_source}/{ledger.traceability.fact_total} facts sourced (
            {ledger.traceability.fact_trace_coverage_pct}%)
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer print:hidden"
          >
            {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            {copied ? "Copied" : "Copy MD"}
          </button>
        </div>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2">
        {(["fact", "interpretation", "hypothesis", "speculation"] as const).map((tier) => {
          const meta = EPISTEMIC_TIER_META[tier];
          const items = ledger.by_tier[tier];
          return (
            <div key={tier} className="rounded border border-slate-200 bg-slate-50/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                  {meta.label} ({items.length})
                </span>
              </div>
              <p className="text-[10.5px] text-slate-500">{meta.description}</p>
              <ul className="space-y-1.5 text-[11px] text-slate-800">
                {items.map((claim) => (
                  <li key={claim.id} className="rounded border border-slate-200/70 bg-white px-2.5 py-1.5 space-y-1">
                    <p className="leading-snug">{claim.statement}</p>
                    {claim.sources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                        <span>Sources:</span>
                        {claim.sources.map((src) => {
                          const url = safeHttpUrl(src.url);
                          return url ? (
                            <a
                              key={`${claim.id}-${src.id}`}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-teal-800 hover:underline"
                            >
                              {src.source_name}
                              <ExternalLink size={9} aria-hidden="true" />
                            </a>
                          ) : (
                            <span key={`${claim.id}-${src.id}`}>{src.source_name}</span>
                          );
                        })}
                      </div>
                    )}
                    {claim.falsification_or_caveat && (
                      <p className="text-[10px] italic text-slate-500">
                        {claim.falsification_or_caveat}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
