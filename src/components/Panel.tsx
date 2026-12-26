import {
  Activity,
  Component,
  Suspense,
  useEffect,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";

export function PanelFallback() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 10000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center text-xs text-slate-500">
      <p>Loading module…</p>
      {slow && (
        <div className="mt-3 space-y-2 text-slate-600">
          <p>
            Still loading? If this tab stalled after an update, reload the page to fetch the latest
            module bundle.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Reload page
          </button>
        </div>
      )}
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

export class ModuleErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || "Failed to load module.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Module load boundary caught error:", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 px-5 py-8 text-center text-xs text-amber-950"
        >
          <p className="font-semibold">This module could not be loaded.</p>
          <p className="mt-1 text-amber-900">{this.state.message}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="rounded border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Panel({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, visit] = useState(active);
  if (active && !visited) visit(true);
  return visited ? (
    <Activity mode={active ? "visible" : "hidden"}>
      <ModuleErrorBoundary>
        <Suspense fallback={<PanelFallback />}>{children}</Suspense>
      </ModuleErrorBoundary>
    </Activity>
  ) : null;
}
