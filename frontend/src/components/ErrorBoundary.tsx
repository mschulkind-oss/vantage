import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Catches uncaught render errors in its subtree and renders a recovery UI
 * instead of unmounting the whole application.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught render error:", error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <div
          role="alert"
          className="min-h-screen bg-surface-backdrop text-primary flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-surface-chrome border border-default rounded-xl p-6 shadow-sm space-y-4">
            <h1 className="text-lg font-semibold text-primary">
              Something went wrong
            </h1>
            {this.state.error?.message && (
              <p className="text-sm text-muted break-words">
                {this.state.error.message}
              </p>
            )}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={this.handleReset}
                className="px-3 py-1.5 rounded-lg bg-accent-solid text-on-accent text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3 py-1.5 rounded-lg border border-default bg-surface-subtle text-primary text-sm font-medium hover:bg-surface-hover transition-colors"
              >
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
