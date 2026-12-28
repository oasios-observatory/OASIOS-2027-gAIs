import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileText,
  Layers,
  Radio,
} from "lucide-react";
import { GUIDED_PATHS, type GuidedPathId } from "../utils/guidedPaths";
import { routeHref } from "../utils/workflow";

interface AnalystGuidedWorkbenchProps {
  signalCount: number;
  scenarioCount: number;
  experimentCount: number;
  hasAnalysisSuite: boolean;
  onStartGuidedPath?: (pathId: GuidedPathId) => void;
}

/**
 * Single streamlined 3-stage analyst flow (Signals -> Scenarios -> Report)
 * keeping specialist/advanced guided paths tucked behind progressive disclosure.
 */
export function AnalystGuidedWorkbench({
  signalCount,
  scenarioCount,
  experimentCount,
  hasAnalysisSuite,
  onStartGuidedPath,
}: AnalystGuidedWorkbenchProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const stages = [
    {
      step: 1,
      id: "signals",
      title: "Review signals",
      summary: "Check collected sources, remove weak or unverified noise, and confirm pooled counts.",
      status: signalCount > 0 ? `${signalCount} pooled signal(s) ready` : "No signals loaded yet",
      ready: signalCount > 0,
      href: routeHref("signals"),
      cta: "Open Signal Feeds",
      icon: Radio,
    },
    {
      step: 2,
      id: "scenarios",
      title: "Generate & inspect scenarios",
      summary: "Run a batch from the evidence pool and verify validation, repairs, and robust findings.",
      status:
        scenarioCount > 0
          ? `${scenarioCount} scenario(s) across ${experimentCount} batch(es)`
          : "No scenarios saved yet",
      ready: scenarioCount > 0,
      href: scenarioCount > 0 ? routeHref("scenarios") : routeHref("experiments"),
      cta: scenarioCount > 0 ? "Inspect Scenarios" : "Run First Batch",
      icon: Layers,
    },
    {
      step: 3,
      id: "report",
      title: "Export source-linked report",
      summary: "Choose Short Brief or Full Dossier with facts, interpretations, hypotheses, and speculation separated.",
      status: hasAnalysisSuite ? "Ready for brief or dossier export" : "Open Reports to build summary",
      ready: scenarioCount > 0 && hasAnalysisSuite,
      href: routeHref("pdf-reports", "mode=executive_brief"),
      cta: "Open Short Brief",
      icon: FileText,
    },
  ];

  const completedStages = stages.filter((s) => s.ready).length;

  return (
    <section
      aria-label="Guided analyst path"
      className="obs-card obs-card-pad space-y-4 border-teal-200/80"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
            <Compass size={17} aria-hidden="true" className="text-teal-700" />
            Start here: Signals → Scenarios → Report
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            One guided path for new analysts. Specialist controls stay hidden until you expand them below.
          </p>
        </div>
        <span className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-teal-900">
          {completedStages} / 3 stages ready
        </span>
      </div>

      <ol className="grid gap-3 md:grid-cols-3">
        {stages.map((stage) => {
          const Icon = stage.icon;
          return (
            <li
              key={stage.id}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#102a43]">
                    <Icon size={14} aria-hidden="true" className="text-teal-700" />
                    {stage.step}. {stage.title}
                  </span>
                  {stage.ready && (
                    <CheckCircle2
                      size={14}
                      aria-label="Stage ready"
                      className="shrink-0 text-emerald-600"
                    />
                  )}
                </div>
                <p className="text-[11.5px] leading-snug text-slate-600">{stage.summary}</p>
                <p className="font-mono text-[10.5px] tabular-nums text-slate-500">
                  {stage.status}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-200/80">
                <a
                  href={stage.href}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-950 hover:underline"
                >
                  {stage.cta}
                  <ArrowRight size={12} aria-hidden="true" />
                </a>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <a
            href={routeHref("pdf-reports", "mode=deep_dive")}
            className="font-medium text-slate-700 underline hover:text-teal-800"
          >
            Jump to Full Dossier
          </a>
          <span>·</span>
          <span>Live user testing with new analysts remains recommended before release sign-off.</span>
        </div>
        {onStartGuidedPath && (
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {showAdvanced ? (
              <>
                Hide advanced paths
                <ChevronUp size={13} aria-hidden="true" />
              </>
            ) : (
              <>
                Show advanced paths &amp; controls ({GUIDED_PATHS.length})
                <ChevronDown size={13} aria-hidden="true" />
              </>
            )}
          </button>
        )}
      </div>

      {showAdvanced && onStartGuidedPath && (
        <div className="grid gap-2.5 pt-2 sm:grid-cols-2 lg:grid-cols-3">
          {GUIDED_PATHS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onStartGuidedPath(p.id)}
              className="rounded-lg border border-slate-200 bg-white p-3 text-left transition hover:border-teal-500 hover:bg-teal-50/40 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#102a43]">{p.title}</span>
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  {p.badge} · {p.steps.length} steps
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-600">{p.shortDesc}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
