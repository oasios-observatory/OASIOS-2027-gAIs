import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Play,
  X,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import {
  getGuidedPath,
  guidedStepHref,
  type ActiveGuidedState,
  type GuidedWorkspaceSnapshot,
} from "../utils/guidedPaths";
import { go } from "../utils/workflow";

interface GuidedPathBannerProps {
  state: ActiveGuidedState;
  snapshot: GuidedWorkspaceSnapshot;
  onChangeStep: (nextIndex: number) => void;
  onTogglePause: (paused: boolean) => void;
  onExit: () => void;
}

export function GuidedPathBanner({
  state,
  snapshot,
  onChangeStep,
  onTogglePause,
  onExit,
}: GuidedPathBannerProps) {
  const path = getGuidedPath(state.pathId);
  if (!path) return null;
  const step = path.steps[state.stepIndex] ?? path.steps[0];
  const missing = step.missingCheck ? step.missingCheck(snapshot) : null;
  const isFirst = state.stepIndex === 0;
  const isLast = state.stepIndex >= path.steps.length - 1;

  if (state.paused) {
    return (
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-2 text-xs text-teal-950">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-teal-700 shrink-0" />
          <span>
            <strong>Guided path paused:</strong> {path.title} (step {state.stepIndex + 1} of{" "}
            {path.steps.length} · {step.title})
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onTogglePause(false)}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            <Play className="h-3 w-3" />
            Resume
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-3 w-3" />
            Exit
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={`Guided path: ${path.title}`}
      className="no-print mb-4 rounded-xl border border-teal-200 bg-white shadow-xs overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#102a43] px-4 py-2 text-xs text-white">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-teal-500/20 border border-teal-400/30 px-2 py-0.5 text-[10.5px] font-semibold text-teal-200">
            <Compass className="h-3 w-3" />
            Optional guide · {path.title}
          </span>
          <span className="font-medium">
            Step {state.stepIndex + 1} of {path.steps.length}: {step.title}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onTogglePause(true)}
            className="rounded px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            Pause
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-3 w-3" />
            Exit guide
          </button>
        </div>
      </div>

      <div className="p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {path.steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  onChangeStep(idx);
                  go(s.view, s.query ?? "");
                }}
                className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition cursor-pointer ${
                  idx === state.stepIndex
                    ? "bg-teal-700 text-white border-teal-700"
                    : idx < state.stepIndex
                      ? "bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {idx + 1}. {s.title}
              </button>
            ))}
          </div>
          <p className="text-slate-600">
            <strong className="text-slate-800">Prerequisites:</strong> {step.prerequisites}
          </p>
          <p className="text-slate-600">
            <strong className="text-slate-800">Next action:</strong> {step.whatNextDoes}
          </p>
          {missing ? (
            <p className="inline-flex items-center gap-1.5 rounded bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] text-amber-900">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              {missing}
            </p>
          ) : (
            <p className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              Navigation only — moving between steps never alters, generates, or syncs records.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => {
              const prev = path.steps[state.stepIndex - 1];
              if (!prev) return;
              onChangeStep(state.stepIndex - 1);
              go(prev.view, prev.query ?? "");
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <a
            href={guidedStepHref(step)}
            className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-100"
          >
            Open step view
          </a>
          <button
            type="button"
            onClick={() => {
              if (isLast) {
                onExit();
                return;
              }
              const next = path.steps[state.stepIndex + 1];
              if (!next) return;
              onChangeStep(state.stepIndex + 1);
              go(next.view, next.query ?? "");
            }}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            {isLast ? "Finish guide" : "Next step"}
            {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </section>
  );
}
