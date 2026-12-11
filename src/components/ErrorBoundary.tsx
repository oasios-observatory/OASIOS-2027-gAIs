import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Unexpected application error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("OASIOS ErrorBoundary caught error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-8 max-w-2xl rounded-lg border border-rose-200 bg-white p-6 text-slate-900">
          <h2 className="text-base font-semibold text-rose-800">
            Workspace Error
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            An unexpected error occurred while synchronizing workspace state. Please reload or sign out and sign back in.
          </p>
          <pre className="mt-3 max-h-40 overflow-auto rounded bg-slate-50 p-3 font-mono text-[11px] text-slate-700">
            {this.state.message}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Reload Application
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
