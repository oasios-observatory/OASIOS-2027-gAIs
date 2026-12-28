import { CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import type { RobustFindingItem, RobustnessFindingTier } from "../utils/robustFindings";

const TIER_STYLES: Record<RobustnessFindingTier, string> = {
  robust: "bg-emerald-50 text-emerald-900 border-emerald-200",
  conditionally_robust: "bg-sky-50 text-sky-900 border-sky-200",
  sensitive: "bg-amber-50 text-amber-900 border-amber-200",
  untested: "bg-slate-100 text-slate-700 border-slate-200",
};

function axisBadge(status: "holds" | "flips" | "untested") {
  if (status === "holds") {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-800">
        <CheckCircle2 size={12} aria-hidden="true" />
        Holds
      </span>
    );
  }
  if (status === "flips") {
    return (
      <span className="inline-flex items-center gap-1 text-amber-800">
        <ShieldAlert size={12} aria-hidden="true" />
        Sensitive
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-slate-500">
      <HelpCircle size={12} aria-hidden="true" />
      Untested
    </span>
  );
}

export function RobustFindingsCard({ findings }: { findings: RobustFindingItem[] }) {
  if (findings.length === 0) return null;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[#102a43]">
          Robust Findings: Seed, Gain &amp; Method Survival
        </h3>
        <p className="mt-0.5 text-xs text-slate-600">
          Flags which workspace conclusions survive variation across random seed, evidence gain/weights, and generation method. Untested axes are marked explicitly rather than assumed robust.
        </p>
      </div>

      <div className="space-y-2.5">
        {findings.map((f) => (
          <div key={f.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#102a43]">{f.title}</div>
                <p className="text-[11.5px] text-slate-600">{f.claim}</p>
              </div>
              <span
                className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold ${TIER_STYLES[f.tier]}`}
              >
                {f.tier_label}
              </span>
            </div>

            <div className="grid gap-2 sm:grid-cols-3 text-[11px]">
              {f.axes.map((ax) => (
                <div key={ax.axis} className="rounded border border-slate-200/80 bg-white px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2 font-medium text-slate-800">
                    <span>{ax.label}</span>
                    {axisBadge(ax.status)}
                  </div>
                  <p className="mt-0.5 text-[10.5px] leading-snug text-slate-500">{ax.evidence}</p>
                </div>
              ))}
            </div>
            <p className="text-[10.5px] text-slate-500">{f.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
