import { ArrowLeft, Bell, Eye, EyeOff, Headphones } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import { api } from '../lib/api';
import { resolveMediaUrl } from '../lib/image';
import { PayoutPinModal } from './PayoutPinModal';
import { tzs } from './Widgets';

export type WalletQuickAction = {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
};

export function AgentWalletHeader({
  userName,
  avatarUrl,
  balanceLabel,
  availableTzs,
  pendingTzs,
  codeBadge,
  unreadCount = 0,
  actions,
  onBack,
  onSupport,
  onBell,
}: {
  userName: string;
  avatarUrl?: string | null;
  balanceLabel?: string;
  availableTzs: number;
  pendingTzs: number;
  codeBadge?: string;
  unreadCount?: number;
  actions: WalletQuickAction[];
  onBack?: () => void;
  onSupport?: () => void;
  onBell?: () => void;
}) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(true);
  const [unlockOpen, setUnlockOpen] = useState(false);

  // Auto-re-hide balance after 60 seconds or when leaving the tab.
  useEffect(() => {
    if (hidden) return;
    const timer = window.setTimeout(() => setHidden(true), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') setHidden(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hidden]);
  const firstName = userName.split(/\s+/)[0] ?? userName;
  const initials = userName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase() ?? '')
    .join('') || 'O';

  return (
    <section
      style={{ backgroundImage: "url('/oda-bg1.png')" }}
      className="relative overflow-hidden rounded-3xl bg-brand-primary bg-cover bg-center p-5 text-surface shadow-card"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand-primary/85 via-brand-primary/80 to-brand-primary/95"
        aria-hidden="true"
      />
      <div className="relative z-10 space-y-5">
        {/* Top Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label={t('common.back')}
                className="grid size-11 shrink-0 place-items-center rounded-full bg-surface/15 text-surface backdrop-blur-sm"
              >
                <ArrowLeft size={17} aria-hidden="true" />
              </button>
            )}
            {avatarUrl ? (
              <img src={resolveMediaUrl(avatarUrl, api.apiUrl) ?? ''} alt={userName} loading="lazy" decoding="async" className="aspect-square size-10 shrink-0 rounded-full border-2 border-brand-gold object-cover" />
            ) : (
              <span className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-brand-gold bg-surface/15 text-xs font-extrabold text-surface">
                {initials}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-surface/80">{t('common.welcomeBack')}</p>
              <p className="truncate font-display text-sm font-extrabold text-surface">{firstName}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <LanguageSwitcher variant="dark" className="md:hidden" />
            {onSupport && (
              <button
                type="button"
                onClick={onSupport}
                aria-label={t('common.support')}
                className="grid size-11 place-items-center rounded-full bg-surface text-brand-primary shadow-card"
              >
                <Headphones size={16} aria-hidden="true" />
              </button>
            )}
            {onBell && (
              <button
                type="button"
                onClick={onBell}
                aria-label={t('common.notifications')}
                className="relative grid size-11 place-items-center rounded-full bg-surface text-brand-primary shadow-card"
              >
                <Bell size={16} aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-brand-accent px-1 text-[9px] font-bold leading-4 text-surface">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Balance Block */}
        <div className="space-y-2 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-surface/80">{balanceLabel ?? t('wallet.balanceLabel')}</p>
          <div className="flex items-center justify-center gap-2.5">
            <p className="font-display text-3xl font-extrabold tracking-tight text-surface">
              {hidden ? 'TZS ••••••' : tzs(availableTzs)}
            </p>
            <button
              type="button"
              onClick={() => (hidden ? setUnlockOpen(true) : setHidden(true))}
              aria-label={t(hidden ? 'wallet.showBalance' : 'wallet.hideBalance')}
              className="grid size-11 place-items-center rounded-full bg-surface/15 text-surface hover:bg-surface/25"
            >
              {hidden ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full bg-surface/15 px-3 py-1 text-[11px] font-semibold text-surface backdrop-blur-sm">
              PENDING: {hidden ? '••••' : tzs(pendingTzs)}
            </span>
            {codeBadge && (
              <span className="rounded-full border border-brand-gold/60 bg-brand-gold/20 px-3 py-1 text-[11px] font-extrabold tracking-wider text-surface">
                {codeBadge}
              </span>
            )}
          </div>
        </div>

        {/* 4 Circular Quick Actions */}
        <div className="grid grid-cols-4 gap-2 pt-1">
          {actions.map(action => (
            <button
              key={action.id}
              type="button"
              disabled={action.disabled}
              onClick={action.onClick}
              className="flex flex-col items-center gap-1.5 text-center disabled:opacity-45"
            >
              <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-primary shadow-card transition-transform hover:scale-105">
                {action.icon}
              </span>
              <span className="line-clamp-2 text-[11px] font-bold leading-tight text-surface">{action.label}</span>
            </button>
          ))}
        </div>
      </div>

      {unlockOpen && (
        <PayoutPinModal
          userName={userName}
          avatarUrl={avatarUrl}
          onVerified={() => setHidden(false)}
          onGoSettings={onSupport}
          onClose={() => setUnlockOpen(false)}
        />
      )}
    </section>
  );
}
