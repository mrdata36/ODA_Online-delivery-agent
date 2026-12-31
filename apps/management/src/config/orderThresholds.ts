/**
 * Single source of truth for pending-order elapsed age thresholds and refresh interval.
 * Note: UI shows elapsed time only (no countdown, no auto-reject / auto-cancel).
 */
export const ORDER_AGE_REFRESH_MS = 30_000;
export const ORDER_PENDING_WARNING_MINUTES = 3;
export const ORDER_PENDING_CRITICAL_MINUTES = 5;

export type PendingAgeSeverity = 'normal' | 'warning' | 'critical';

export function getPendingAgeSeverity(elapsedMinutes: number): PendingAgeSeverity {
  if (elapsedMinutes >= ORDER_PENDING_CRITICAL_MINUTES) return 'critical';
  if (elapsedMinutes >= ORDER_PENDING_WARNING_MINUTES) return 'warning';
  return 'normal';
}

export function formatOrderElapsed(elapsedMinutes: number, lang: 'sw' | 'en' = 'sw'): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(elapsedMinutes) ? elapsedMinutes : 0));
  if (lang === 'en') {
    if (safe < 1) return 'Less than 1 min ago';
    if (safe === 1) return '1 min ago';
    if (safe < 60) return `${safe} min ago`;
    const hours = Math.floor(safe / 60);
    const mins = safe % 60;
    return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
  }
  if (safe < 1) return 'Chini ya dakika 1 iliyopita';
  if (safe === 1) return 'Dakika 1 iliyopita';
  if (safe < 60) return `Dakika ${safe} zilizopita`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `Saa ${hours} dk ${mins} zilizopita` : `Saa ${hours} zilizopita`;
}
