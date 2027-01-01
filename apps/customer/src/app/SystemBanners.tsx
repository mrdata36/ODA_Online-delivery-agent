import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';

export function OfflineBanner() {
  const { t } = useI18n();
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [justRestored, setJustRestored] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const onOffline = () => {
      if (timer) window.clearTimeout(timer);
      setJustRestored(false);
      setOnline(false);
    };
    const onOnline = () => {
      setOnline(true);
      setJustRestored(true);
      timer = window.setTimeout(() => setJustRestored(false), 3000);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (online && !justRestored) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`sticky top-0 z-50 flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold ${
        online
          ? 'bg-success text-surface'
          : 'bg-brand-secondary text-surface'
      }`}
    >
      {online ? (
        <>
          <Wifi size={15} className="shrink-0" aria-hidden="true" />
          <span>{t('banner.onlineRestored')}</span>
        </>
      ) : (
        <>
          <WifiOff size={15} className="shrink-0 text-warning" aria-hidden="true" />
          <span>{t('banner.offline')}</span>
        </>
      )}
    </div>
  );
}

const SW_CHECK_INTERVAL_MS = 30 * 60_000;
const SW_VISIBILITY_THROTTLE_MS = 5 * 60_000;

export function PwaUpdatePrompt() {
  const { t } = useI18n();
  const [needRefresh, setNeedRefresh] = useState(false);
  const waitingRef = useRef<ServiceWorker | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let active = true;
    let regRef: ServiceWorkerRegistration | undefined;
    let lastChecked = Date.now();
    let reloading = false;

    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const watchInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (active && worker.state === 'installed' && navigator.serviceWorker.controller) {
          waitingRef.current = worker;
          setNeedRefresh(true);
        }
      });
    };

    const onUpdateFound = () => watchInstalling(regRef?.installing ?? null);

    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(registration => {
        if (!active) return;
        regRef = registration;
        if (registration.waiting && navigator.serviceWorker.controller) {
          waitingRef.current = registration.waiting;
          setNeedRefresh(true);
        }
        registration.addEventListener('updatefound', onUpdateFound);
      })
      .catch(() => { /* ignore registration failures in unsupported contexts */ });

    const checkForUpdate = () => {
      if (!regRef || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastChecked < SW_VISIBILITY_THROTTLE_MS) return;
      lastChecked = now;
      void regRef.update().catch(() => {});
    };

    const timer = window.setInterval(() => {
      if (regRef && navigator.onLine) {
        lastChecked = Date.now();
        void regRef.update().catch(() => {});
      }
    }, SW_CHECK_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      regRef?.removeEventListener('updatefound', onUpdateFound);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  function applyUpdate() {
    const waiting = waitingRef.current;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-24 z-50 mx-auto rounded-2xl border border-brand-secondary/30 bg-surface p-4 shadow-lg shadow-text/15 md:bottom-6 md:max-w-[406px]"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-brand-secondary/10 text-brand-secondary">
          <RefreshCw size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <p className="text-sm font-extrabold text-text">{t('pwa.title')}</p>
            <p className="text-xs text-muted">{t('pwa.body')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={applyUpdate}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-primary px-4 text-xs font-bold text-surface hover:bg-brand-primary-dark"
            >
              {t('pwa.updateNow')}
            </button>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 text-xs font-bold text-text hover:bg-background"
            >
              {t('pwa.later')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
