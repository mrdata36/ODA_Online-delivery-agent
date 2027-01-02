import { AlertTriangle, Bell, CheckCheck, ClipboardList, Megaphone, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useI18n } from '../i18n/LanguageContext';
import { formatDate, type Lang, type TranslationKey } from '../i18n/translations';
import { api, getToken, type User } from '../lib/api';
import { playNotificationChime, useSoundAlert } from '../lib/sound';

export type NotificationCategory = 'order' | 'alert' | 'announcement';

export type NotificationItem = {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  timestamp: string;
  targetTab?: string;
};

const READ_KEY = 'oda-mgmt-read-notifs';

function readStoredIds(): string[] {
  try {
    const raw = localStorage.getItem(READ_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveStoredIds(ids: string[]) {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(ids.slice(-200)));
  } catch {
    /* ignore storage failures */
  }
}

function formatTime(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return lang === 'en' ? 'Now' : 'Sasa';
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (diffMin < 1) return lang === 'en' ? 'Just now' : 'Sasa hivi';
  if (diffMin < 60) return lang === 'en' ? `${diffMin} min ago` : `Dakika ${diffMin} zilizopita`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'en' ? `${diffHr} hr ago` : `Saa ${diffHr} zilizopita`;
  return formatDate(date, lang);
}

const SYSTEM_ANNOUNCEMENT: NotificationItem = {
  id: 'sys-security-codes',
  title: 'Tangazo la Mfumo',
  message: 'Tumia Pickup & Delivery Codes za tarakimu 4 kwa usalama wa oda na ulinzi wa namba za simu.',
  category: 'announcement',
  timestamp: new Date().toISOString(),
};

export function useNotifications(user: User, onAccountSuspended?: (message: string) => void) {
  const [items, setItems] = useState<NotificationItem[]>([SYSTEM_ANNOUNCEMENT]);
  const [readIds, setReadIds] = useState<string[]>(() => readStoredIds());
  const [banner, setBanner] = useState<NotificationItem | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);
  const suspendedCbRef = useRef(onAccountSuspended);
  suspendedCbRef.current = onAccountSuspended;

  const load = useCallback(async () => {
    const collected: NotificationItem[] = [];
    try {
      const accountNotifs = await api.accountNotifications().catch(() => []);
      for (const n of accountNotifs.slice(0, 6)) {
        collected.push({
          id: `sec-${n.id}`,
          title: n.title,
          message: n.message,
          category: n.category === 'alert' ? 'alert' : 'announcement',
          timestamp: n.createdAt,
          targetTab: 'account',
        });
      }
      if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
        const [alertsRes, ordersRes] = await Promise.all([api.alerts(), api.orders()]);
        for (const o of [...alertsRes.delayedPending, ...alertsRes.delayedReady, ...alertsRes.delayedTransit].slice(0, 6)) {
          collected.push({
            id: `delay-${o.id}-${o.status}`,
            title: `Oda Imechelewa: ${o.orderRef}`,
            message: `${o.vendor.name} • ${o.status} (${o.minutesOld} dk)`,
            category: 'alert',
            timestamp: new Date(Date.now() - o.minutesOld * 60_000).toISOString(),
            targetTab: 'alerts',
          });
        }
        for (const l of alertsRes.leakageAlerts.slice(0, 4)) {
          collected.push({
            id: `leak-${l.id}`,
            title: 'Tahadhari ya Uvujaji wa Namba',
            message: `${l.source} • ${l.matchedPattern}`,
            category: 'alert',
            timestamp: l.createdAt,
            targetTab: 'alerts',
          });
        }
        for (const o of ordersRes.filter(x => x.status === 'PENDING').slice(0, 6)) {
          collected.push({
            id: `ord-${o.id}`,
            title: `Oda Mpya: ${o.orderRef}`,
            message: `${o.vendor.name} → ${o.zone.name} (${o.deliveryLandmark})`,
            category: 'order',
            timestamp: o.createdAt,
            targetTab: 'orders',
          });
        }
      } else if (user.role === 'VENDOR') {
        const res = await api.vendorOrders();
        for (const o of res.orders.filter(x => x.status === 'PENDING').slice(0, 8)) {
          collected.push({
            id: `vord-${o.id}`,
            title: `Oda Mpya: ${o.orderRef}`,
            message: `${o.customerFirstName} • ${o.zoneName} (${o.items.length} bidhaa)`,
            category: 'order',
            timestamp: o.createdAt,
            targetTab: 'vendor-orders',
          });
        }
      } else if (user.role === 'DELIVERY_AGENT') {
        const res = await api.deliveryOrders();
        for (const o of res.available.slice(0, 8)) {
          collected.push({
            id: `dord-${o.id}`,
            title: `Oda Tayari: ${o.orderRef}`,
            message: `${o.vendorName} → ${o.zoneName} (${o.deliveryLandmark})`,
            category: 'order',
            timestamp: o.createdAt,
            targetTab: 'delivery',
          });
        }
      } else if (user.role === 'REFERRAL_AGENT') {
        const res = await api.referralMe();
        for (const p of res.payouts.slice(0, 5)) {
          collected.push({
            id: `pay-${p.id}-${p.status}`,
            title: `Hali ya Malipo: ${p.status}`,
            message: `TZS ${p.amountTzs.toLocaleString('en-TZ')} (${p.paymentNetwork ?? 'Pochi'})`,
            category: 'announcement',
            timestamp: p.updatedAt,
            targetTab: 'ref-wallet',
          });
        }
      }
    } catch {
      /* gracefully keep existing items if API is offline */
    }

    collected.push(SYSTEM_ANNOUNCEMENT);
    collected.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    setItems(collected);

    const storedRead = new Set(readStoredIds());
    if (!initialLoadedRef.current) {
      initialLoadedRef.current = true;
      for (const item of collected) seenIdsRef.current.add(item.id);
      const firstUrgent = collected.find(i => !storedRead.has(i.id) && i.category !== 'announcement');
      if (firstUrgent) setBanner(firstUrgent);
    } else {
      const fresh = collected.find(i => !seenIdsRef.current.has(i.id) && !storedRead.has(i.id));
      for (const item of collected) seenIdsRef.current.add(item.id);
      if (fresh) {
        setBanner(fresh);
        if (fresh.category === 'order' || fresh.category === 'alert') {
          playNotificationChime();
        }
      }
    }
  }, [user.role]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 5_000);

    const token = getToken();
    let es: EventSource | null = null;
    if (token && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`${api.apiUrl}/api/events/stream?token=${encodeURIComponent(token)}`);
        es.addEventListener('update', evt => {
          try {
            const payload = JSON.parse(String((evt as MessageEvent).data ?? '{}')) as {
              type?: string;
              title?: string;
              message?: string;
              at?: string;
            };
            if (payload.type === 'account.suspended') {
              suspendedCbRef.current?.(payload.message || 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada.');
              return;
            }
            if (payload.type === 'announcement.created' && payload.title) {
              const liveItem: NotificationItem = {
                id: `live-ann-${payload.at ?? Date.now()}`,
                title: payload.title,
                message: payload.message ?? '',
                category: 'announcement',
                timestamp: payload.at ?? new Date().toISOString(),
              };
              setBanner(liveItem);
              playNotificationChime();
            }
          } catch {
            /* ignore malformed SSE payload */
          }
          void load();
        });
      } catch {
        /* fallback to 5s polling */
      }
    }
    return () => {
      window.clearInterval(timer);
      es?.close();
    };
  }, [load]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadCount = useMemo(
    () => items.filter(item => !readSet.has(item.id)).length,
    [items, readSet],
  );
  const unreadOrdersCount = useMemo(
    () => items.filter(item => !readSet.has(item.id) && (item.category === 'order' || item.category === 'alert')).length,
    [items, readSet],
  );

  // Unified document.title indicator (works even when audio is blocked).
  useEffect(() => {
    const baseTitle = 'ODA Management';
    document.title = unreadOrdersCount > 0 ? `(${unreadOrdersCount}) Oda/Tahadhari — ${baseTitle}` : baseTitle;
    return () => { document.title = baseTitle; };
  }, [unreadOrdersCount]);

  const markRead = useCallback((id: string) => {
    setReadIds(prev => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveStoredIds(next);
      return next;
    });
    setBanner(curr => (curr?.id === id ? null : curr));
  }, []);

  const markAllRead = useCallback(() => {
    const next = Array.from(new Set([...readIds, ...items.map(i => i.id)]));
    setReadIds(next);
    saveStoredIds(next);
    setBanner(null);
  }, [items, readIds]);

  const dismissBanner = useCallback(() => setBanner(null), []);

  return {
    items,
    readSet,
    unreadCount,
    banner,
    markRead,
    markAllRead,
    dismissBanner,
  };
}

function categoryMeta(category: NotificationCategory): { labelKey: TranslationKey; icon: typeof Bell; badge: string; iconWrap: string } {
  if (category === 'alert') {
    return {
      labelKey: 'notif.catAlert',
      icon: AlertTriangle,
      badge: 'bg-brand-gold/25 text-text',
      iconWrap: 'bg-error/10 text-error',
    };
  }
  if (category === 'order') {
    return {
      labelKey: 'notif.catOrder',
      icon: ClipboardList,
      badge: 'bg-tint text-brand-primary',
      iconWrap: 'bg-brand-primary/10 text-brand-primary',
    };
  }
  return {
    labelKey: 'notif.catAnnouncement',
    icon: Megaphone,
    badge: 'bg-success/15 text-brand-green',
    iconWrap: 'bg-success/15 text-brand-green',
  };
}

export function MobileNotificationBanner({
  item,
  onOpen,
  onDismiss,
}: {
  item: NotificationItem | null;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  if (!item) return null;
  const meta = categoryMeta(item.category);
  const Icon = meta.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 top-3 z-50 flex items-start gap-3 rounded-2xl border border-brand-primary/30 bg-surface p-3.5 shadow-card md:inset-x-auto md:right-6 md:top-20 md:w-96"
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${meta.iconWrap}`}>
        <Icon size={17} aria-hidden="true" />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <p className="truncate text-xs font-extrabold text-text">{item.title}</p>
        <p className="mt-0.5 line-clamp-2 text-[11px] text-text-muted">{item.message}</p>
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('common.close')}
        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-text-muted hover:bg-app-bg hover:text-text"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export function NotificationsDrawer({
  open,
  items,
  readSet,
  unreadCount,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onSelectTab,
}: {
  open: boolean;
  items: NotificationItem[];
  readSet: Set<string>;
  unreadCount: number;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectTab: (tab: string) => void;
}) {
  const { lang, t } = useI18n();
  const sound = useSoundAlert();
  const drawerRef = useDialogFocusTrap<HTMLElement>(open, onClose);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-end bg-text/45 md:items-stretch" onClick={onClose}>
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifs-heading"
        onClick={e => e.stopPropagation()}
        className="flex max-h-[85vh] w-full flex-col rounded-b-3xl border-b border-border bg-surface shadow-card md:h-full md:max-h-none md:max-w-md md:rounded-none md:border-b-0 md:border-l"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-tint text-brand-primary">
              <Bell size={18} aria-hidden="true" />
            </span>
            <div>
              <h2 id="notifs-heading" className="font-display text-base font-extrabold text-text">
                {t('notif.title')}
              </h2>
              <p className="text-[11px] font-semibold text-text-muted">
                {unreadCount > 0 ? `${unreadCount} ${lang === 'en' ? 'unread' : 'hazijasomwa'}` : (lang === 'en' ? 'All caught up' : 'Zote zimesomwa')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="grid min-h-11 min-w-11 place-items-center rounded-full border border-border bg-app-bg text-text hover:bg-tint"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-app-bg px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text-muted">{items.length}</span>
            <button
              type="button"
              onClick={sound.active ? sound.toggleSound : sound.enableSound}
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-surface px-3 text-xs font-bold text-brand-primary ring-1 ring-inset ring-border hover:bg-tint"
            >
              {sound.active ? <><Volume2 size={14} aria-hidden="true" /> {t('notif.soundMute')}</> : <><VolumeX size={14} aria-hidden="true" /> {t('notif.soundEnable')}</>}
            </button>
          </div>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-bold text-brand-primary ring-1 ring-inset ring-border hover:bg-tint disabled:opacity-40"
          >
            <CheckCheck size={14} aria-hidden="true" /> {t('notif.markAllRead')}
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="py-10 text-center text-sm text-text-muted">{t('notif.emptyTitle')}</p>
          ) : (
            items.map(item => {
              const unread = !readSet.has(item.id);
              const meta = categoryMeta(item.category);
              const Icon = meta.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onMarkRead(item.id);
                    if (item.targetTab) {
                      onSelectTab(item.targetTab);
                      onClose();
                    }
                  }}
                  className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                    unread ? 'border-brand-primary/30 bg-tint/60' : 'border-border bg-surface hover:bg-app-bg'
                  }`}
                >
                  <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${meta.iconWrap}`}>
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>{t(meta.labelKey)}</span>
                      <span className="text-[10px] font-semibold text-text-muted">{formatTime(item.timestamp, lang)}</span>
                    </div>
                    <p className="text-xs font-extrabold text-text">{item.title}</p>
                    <p className="text-xs leading-relaxed text-text-muted">{item.message}</p>
                  </div>
                  {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-accent" aria-label={lang === 'en' ? 'Unread' : 'Haijasomwa'} />}
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
