import { Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatOrderElapsed,
  getPendingAgeSeverity,
  ORDER_AGE_REFRESH_MS,
} from '../config/orderThresholds';
import { useI18n } from '../i18n/LanguageContext';
import { getSyncedNow } from '../lib/clock';

/**
 * Displays elapsed time since `createdAt`, updating every 30 seconds.
 * Does NOT count down or auto-cancel orders.
 */
export function OrderAgeBadge({ createdAt }: { createdAt: string }) {
  const { lang, t } = useI18n();
  const [now, setNow] = useState(getSyncedNow);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(getSyncedNow()), ORDER_AGE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const createdMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return null;

  const elapsedMinutes = Math.max(0, Math.floor((now - createdMs) / 60_000));
  const severity = getPendingAgeSeverity(elapsedMinutes);
  const label = formatOrderElapsed(elapsedMinutes, lang);

  const style = severity === 'critical'
    ? 'border-error/40 bg-error/15 text-error'
    : severity === 'warning'
      ? 'border-warning/50 bg-warning/15 text-text'
      : 'border-border bg-tint text-brand-primary';

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style}`}
      aria-label={t('age.aria', { label })}
    >
      <Clock3 size={12} className="shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
