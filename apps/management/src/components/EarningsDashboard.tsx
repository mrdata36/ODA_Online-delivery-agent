import { ArrowUp, Banknote, ChevronDown, Utensils } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { EmptyStatePanel, tzs } from './Widgets';

export type EarningsActivity = {
  id: string;
  title: string;
  subtitle: string;
  amountTzs: number;
  statusLabel: string;
  tone?: 'green' | 'gold' | 'muted';
};

export type EarningsDashboardProps = {
  title?: string;
  totalIncomeTzs: number;
  deltaText: string;
  totalCountLabel: string;
  totalCount: number;
  rateLabel: string;
  ratePercent: number;
  series: { label: string; value: number; sublabel?: string }[];
  activities: EarningsActivity[];
  onShowMore?: () => void;
  rightAction?: ReactNode;
};

function Ring({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 10;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <svg viewBox="0 0 28 28" className="size-7 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="14" cy="14" r={r} fill="none" strokeWidth="4" className="stroke-border" />
      <circle
        cx="14"
        cy="14"
        r={r}
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        className="stroke-success"
      />
    </svg>
  );
}

export function EarningsDashboard({
  title,
  totalIncomeTzs,
  deltaText,
  totalCountLabel,
  totalCount,
  rateLabel,
  ratePercent,
  series,
  activities,
  onShowMore,
  rightAction,
}: EarningsDashboardProps) {
  const { t } = useI18n();
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const maxVal = Math.max(1000, ...series.map(s => s.value));
  const peakIdx = series.reduce((best, item, idx) => (item.value > (series[best]?.value ?? -1) ? idx : best), 0);

  const yTicks = [1, 0.75, 0.5, 0.25, 0].map(f => {
    const raw = Math.round(maxVal * f);
    if (raw >= 1000) return `${Math.round(raw / 1000)}k`;
    return String(raw);
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-extrabold text-text">{title ?? t('earnings.title')}</h2>
        {rightAction}
      </div>

      {/* Top Asymmetric Grid */}
      <div className="grid grid-cols-2 gap-3">
        <div className="row-span-2 flex flex-col justify-between rounded-2xl border border-border bg-gradient-to-br from-surface via-surface to-tint p-4 shadow-card">
          <p className="text-xs font-semibold text-text-muted">{t('earnings.totalIncome')}</p>
          <div className="mt-4 space-y-1.5">
            <p className="font-display text-xl font-extrabold tracking-tight text-text sm:text-2xl">
              {tzs(totalIncomeTzs)}
            </p>
            <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-green">
              <ArrowUp size={12} aria-hidden="true" />
              <span>{deltaText}</span>
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-xs font-semibold text-text-muted">{totalCountLabel}</p>
          <p className="mt-1 font-display text-xl font-extrabold text-text">{totalCount}</p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-xs font-semibold text-text-muted">{rateLabel}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <Ring percent={ratePercent} />
            <p className="font-display text-xl font-extrabold text-text">{Math.round(ratePercent)}%</p>
          </div>
        </div>
      </div>

      {/* Middle Card: Trend Bar Chart */}
      <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-extrabold text-text">{t('earnings.trendTitle')}</h3>
          <div className="relative">
            <select
              aria-label={t('earnings.periodAria')}
              value={period}
              onChange={e => setPeriod(e.target.value as 'week' | 'month')}
              className="min-h-8 appearance-none rounded-xl border border-border bg-surface py-1 pl-3 pr-7 text-xs font-semibold text-text-secondary"
            >
              <option value="week">{t('common.thisWeek')}</option>
              <option value="month">{t('common.thisMonth')}</option>
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          </div>
        </div>

        {!series.length || series.every(bar => bar.value <= 0) ? (
          <EmptyStatePanel
            title={t('common.noDataYet')}
            description={t('earnings.emptyChart')}
            className="min-h-44"
          />
        ) : (
        <div className="flex gap-3">
          <div className="flex flex-col justify-between pb-8 pt-1 text-right text-[10px] font-semibold text-text-muted">
            {yTicks.map((tick, i) => <span key={i}>{tick}</span>)}
          </div>

          <div className="grid flex-1 grid-cols-7 items-end gap-2">
            {series.map((bar, idx) => {
              const pct = Math.max(8, Math.round((bar.value / maxVal) * 100));
              const isPeak = idx === peakIdx && bar.value > 0;
              return (
                <div key={`${bar.label}-${idx}`} className="flex flex-col items-center gap-2">
                  <div className="flex h-36 w-full flex-col justify-end rounded-t-xl bg-app-bg/60">
                    {isPeak && (
                      <div className="h-3 w-full rounded-t-xl bg-success/20" aria-hidden="true" />
                    )}
                    <div
                      title={`${bar.label}: ${tzs(bar.value)}`}
                      style={{ height: `${pct}%` }}
                      className={`w-full transition-all ${isPeak ? 'bg-brand-green' : 'rounded-t-lg bg-success'}`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    {bar.sublabel && <span className="block text-[10px] font-bold text-text-secondary">{bar.sublabel}</span>}
                    <span className="block text-[10px] font-semibold text-text-muted">{bar.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        )}
      </section>

      {/* Bottom List: Recent Activity */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-extrabold text-text">{t('earnings.recentActivity')}</h3>
          {onShowMore && (
            <button type="button" onClick={onShowMore} className="text-xs font-bold text-brand-accent hover:underline">
              {t('common.viewAll')}
            </button>
          )}
        </div>

        {activities.length === 0 ? (
          <EmptyStatePanel
            compact
            title={t('common.noDataYet')}
            description={t('earnings.emptyActivity')}
            actionLabel={onShowMore ? t('common.viewAll') : undefined}
            onAction={onShowMore}
          />
        ) : (
          <div className="space-y-2.5">
            {activities.map((act, idx) => {
              const toneClass = act.tone === 'gold'
                ? 'text-brand-accent'
                : act.tone === 'muted'
                  ? 'text-text-muted'
                  : 'text-brand-green';
              return (
                <div key={act.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-card">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success/15 text-brand-green">
                      {idx % 2 === 0 ? <Utensils size={18} aria-hidden="true" /> : <Banknote size={18} aria-hidden="true" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-text">{act.title}</p>
                      <p className="truncate text-[11px] text-text-muted">{act.subtitle}</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-extrabold text-text">{tzs(act.amountTzs)}</p>
                    <p className={`text-[11px] font-bold ${toneClass}`}>{act.statusLabel}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
