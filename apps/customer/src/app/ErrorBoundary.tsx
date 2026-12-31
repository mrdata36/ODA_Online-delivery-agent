import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { primary, secondary } from './ui';

function ErrorFallback({ onReset }: { onReset?: () => void }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[430px] flex-col items-center justify-center bg-background px-6 py-12 text-center shadow-xl">
      <div className="w-full space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-md shadow-text/5">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-error/5 text-error">
          <AlertTriangle size={28} aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-text">Hitilafu imetokea</h1>
          <p className="text-sm text-muted">
            Samahani, kuna tatizo lisilotarajiwa limejitokeza. Jaribu kupakia upya ukurasa au rudi Nyumbani.
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onReset?.();
              window.location.reload();
            }}
            className={`${primary} w-full`}
          >
            <RotateCcw size={17} aria-hidden="true" /> Pakia upya
          </button>
          <a href="/" className={`${secondary} w-full`}>Rudi Nyumbani</a>
        </div>
      </div>
    </div>
  );
}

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
    if (this.state.hasError) {
      return <ErrorFallback onReset={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}

export function RouteError() {
  const err = useRouteError();
  const is404 = isRouteErrorResponse(err) && err.status === 404;
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[430px] flex-col items-center justify-center bg-background px-6 py-12 text-center shadow-xl">
      <div className="w-full space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-md shadow-text/5">
        <span className={`mx-auto inline-flex rounded-full px-3 py-1 text-xs font-extrabold ${is404 ? 'bg-brand-secondary text-warning' : 'bg-error/5 text-error'}`}>
          {is404 ? '404' : 'Hitilafu'}
        </span>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-text">{is404 ? 'Ukurasa haupatikani' : 'Hitilafu imetokea'}</h1>
          <p className="text-sm text-muted">
            {is404 ? 'Kiungo hiki hakipo au kimebadilika.' : 'Samahani, imeshindikana kufungua ukurasa huu. Jaribu tena.'}
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <button type="button" onClick={() => window.location.reload()} className={`${primary} w-full`}>
            <RotateCcw size={17} aria-hidden="true" /> Pakia upya
          </button>
          <Link to="/" className={`${secondary} w-full`}>Rudi Nyumbani</Link>
        </div>
      </div>
    </div>
  );
}
