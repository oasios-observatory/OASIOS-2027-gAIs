import { useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Lock,
} from "lucide-react";
import type { MilestoneGuide, WizardStep } from "./dvlGuides";
import type { DvlMilestoneTab } from "./dvlTypes";

function stepMarker(status: WizardStep["status"]) {
  if (status === "done") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    );
  }
  if (status === "blocked") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-800 border border-amber-200">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    );
  }
  if (status === "current") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#102a43] text-white text-[11px] font-mono font-semibold">
        <Circle className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-mono">
      ·
    </span>
  );
}

function stepLabel(status: WizardStep["status"]): string {
  if (status === "done") return "Done";
  if (status === "blocked") return "Blocked";
  if (status === "current") return "Next";
  return "Pending";
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-slate-100">
      <code className="truncate">{command}</code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-600 px-2 py-0.5 text-[10.5px] font-medium text-slate-100 hover:bg-slate-800"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            Copied
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" aria-hidden="true" />
            Copy
          </>
        )}
      </button>
    </div>
  );
}

export function DvlGuideWizard({
  guide,
  onSelectTab,
  defaultExpanded = false,
  compact = true,
}: {
  guide: MilestoneGuide;
  onSelectTab: (tab: DvlMilestoneTab) => void;
  defaultExpanded?: boolean;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const doneCount = guide.steps.filter((s) => s.status === "done").length;

  return (
    <section
      aria-label={`${guide.title} instructions`}
      className="rounded-xl border border-slate-200 bg-slate-50/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h4 className="text-xs font-semibold text-[#102a43]">{guide.title}</h4>
          <p className="mt-0.5 text-[11.5px] text-slate-600 tabular-nums">
            {doneCount} of {guide.steps.length} steps complete · Output: <span className="font-mono">{guide.outputs}</span>
          </p>
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Hide guide
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                Step-by-step guide
              </>
            )}
          </button>
        )}
      </div>

      {(!compact || expanded) && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 rounded-b-xl space-y-4">
          <p className="text-xs leading-relaxed text-slate-700 max-w-3xl">{guide.purpose}</p>

          <ol className="divide-y divide-slate-100">
            {guide.steps.map((step) => (
              <li key={step.number} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                {stepMarker(step.status)}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      {step.number}. {step.title}
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">
                      {stepLabel(step.status)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{step.detail}</p>
                  {step.command && <CopyCommand command={step.command} />}
                  {step.actionLabel && step.actionTab && (
                    <button
                      type="button"
                      onClick={() => onSelectTab(step.actionTab!)}
                      className="mt-2 inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-teal-800 hover:text-teal-950 hover:underline"
                    >
                      {step.actionLabel}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
