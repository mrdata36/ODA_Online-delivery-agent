import { Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export function OfflineBanner() {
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
          ? 'bg-brand-green text-surface'
          : 'bg-brand-primary text-surface'
      }`}
    >
      {online ? (
        <>
          <Wifi size={15} className="shrink-0" aria-hidden="true" />
          <span>Mtandao umerudi</span>
        </>
      ) : (
        <>
          <WifiOff size={15} className="shrink-0 text-brand-gold" aria-hidden="true" />
          <span>Hakuna mtandao — kagua muunganisho wako.</span>
        </>
      )}
    </div>
  );
}
