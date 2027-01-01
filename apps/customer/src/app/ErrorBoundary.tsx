import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import { primary, secondary } from './ui';

function ErrorFallback({ onReset }: { onReset?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-background px-6 py-12 text-center md:mx-auto md:max-w-[430px] md:shadow-xl">
      <div className="w-full space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-md shadow-text/5">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-error/5 text-error">
          <AlertTriangle size={28} aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-text">{t('error.title')}</h1>
          <p className="text-sm text-muted">
            {t('error.boundaryBody')}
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
            <RotateCcw size={17} aria-hidden="true" /> {t('shell.reload')}
          </button>
          <a href="/" className={`${secondary} w-full`}>{t('error.goHome')}</a>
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

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onReset={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}

export function RouteError() {
  const { t } = useI18n();
  const err = useRouteError();
  const is404 = isRouteErrorResponse(err) && err.status === 404;
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-background px-6 py-12 text-center md:mx-auto md:max-w-[430px] md:shadow-xl">
      <div className="w-full space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-md shadow-text/5">
        <span className={`mx-auto inline-flex rounded-full px-3 py-1 text-xs font-extrabold ${is404 ? 'bg-brand-secondary text-warning' : 'bg-error/5 text-error'}`}>
          {is404 ? '404' : t('error.badge')}
        </span>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-text">{t(is404 ? 'error.notFoundTitle' : 'error.title')}</h1>
          <p className="text-sm text-muted">
            {t(is404 ? 'error.notFoundDetail' : 'error.routeBody')}
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <button type="button" onClick={() => window.location.reload()} className={`${primary} w-full`}>
            <RotateCcw size={17} aria-hidden="true" /> {t('shell.reload')}
          </button>
          <Link to="/" className={`${secondary} w-full`}>{t('error.goHome')}</Link>
        </div>
      </div>
    </div>
  );
}
