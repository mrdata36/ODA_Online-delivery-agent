import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

type State = { hasError: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* keep UI resilient; runtime errors stay handled by host telemetry */
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center bg-app-bg px-4 py-10">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-border bg-surface p-7 text-center shadow-card">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-error/5 text-error">
            <AlertTriangle size={28} aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-extrabold text-text">Hitilafu imetokea</h1>
            <p className="text-sm text-text-muted">
              Samahani, dashibodi imekumbwa na hitilafu isiyotarajiwa. Jaribu kupakia upya au rudi Nyumbani.
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-brand-primary px-4 text-sm font-bold text-surface hover:bg-brand-green"
            >
              <RotateCcw size={16} aria-hidden="true" /> Pakia upya
            </button>
            <a
              href="/"
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-border bg-surface px-4 text-sm font-bold text-text hover:bg-tint"
            >
              Rudi Nyumbani
            </a>
          </div>
        </div>
      </div>
    );
  }
}
