import { ArrowRight, BarChart3, Bell, ClipboardList, ShoppingBag, TrendingUp, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { EmptyStatePanel, StatusPill } from '../components/Widgets';
import { useI18n } from '../i18n/LanguageContext';
import type { UserRole } from '../lib/api';
import { useOverview, type OverviewSeriesPoint } from '../lib/overview';

function MiniAreaChart({
  data,
  unit,
  actionLabel,
  onAction,
}: {
  data: OverviewSeriesPoint[];
  unit: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { t } = useI18n();
  if (data.length === 0 || data.every(d => d.value <= 0)) {
    return (
      <EmptyStatePanel
        title={t('common.noDataYet')}
        description={t('ov.emptyChartDesc', { unit })}
        actionLabel={actionLabel}
        onAction={onAction}
        icon={<BarChart3 size={20} aria-hidden="true" />}
        className="min-h-52"
      />
    );
  }
  const values = data.map(d => d.value);
  const max = Math.max(1, ...values);
  const w = 520;
  const h = 170;
  const padX = 24;
  const padY = 24;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const coords = data.map((p, i) => ({
    x: padX + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW),
    y: padY + innerH - (p.value / max) * innerH,
    label: p.label,
    value: p.value,
  }));
  const line = coords.map((c, i) => {
    if (i === 0) return `M ${c.x} ${c.y}`;
    const prev = coords[i - 1]!;
    const cx = (prev.x + c.x) / 2;
    return `C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
  }).join(' ');
  const area = `${line} L ${coords[coords.length - 1]!.x} ${h - padY} L ${coords[0]!.x} ${h - padY} Z`;
  const peak = coords.reduce((a, b) => (b.value >= a.value ? b : a), coords[0]!);

  return (
    <svg viewBox={`0 0 ${w} ${h + 24}`} className="h-52 w-full" role="img" aria-label={`Grafu ya ${unit}`}>
      <defs>
        <linearGradient id="ovGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" className="text-brand-primary" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" className="text-tint" stopColor="currentColor" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map(r => (
        <line key={r} x1={padX} y1={padY + innerH * r} x2={w - padX} y2={padY + innerH * r} className="stroke-border" strokeDasharray="4 4" />
      ))}
      <path d={area} fill="url(#ovGrad)" />
      <path d={line} fill="none" className="stroke-brand-primary" strokeWidth="3" strokeLinecap="round" />
      <circle cx={peak.x} cy={peak.y} r="5.5" className="fill-brand-accent stroke-surface" strokeWidth="2.5" />
      <rect x={Math.max(4, Math.min(w - 92, peak.x - 44))} y={Math.max(2, peak.y - 28)} width="88" height="20" rx="10" className="fill-brand-primary" />
      <text x={Math.max(48, Math.min(w - 48, peak.x))} y={Math.max(16, peak.y - 14)} textAnchor="middle" className="fill-surface" fontSize="10" fontWeight="700">
        {peak.value.toLocaleString('en-TZ')}
      </text>
      {coords.map(c => (
        <text key={c.label} x={c.x} y={h + 14} textAnchor="middle" className="fill-text-muted" fontSize="11" fontWeight="600">
          {c.label}
        </text>
      ))}
    </svg>
  );
}

function RadialRing({ percent }: { percent: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(100, Math.max(0, percent)) / 100) * c;
  return (
    <svg viewBox="0 0 100 100" className="size-24 shrink-0" role="img" aria-label={`${percent}%`}>
      <circle cx="50" cy="50" r={r} fill="none" className="stroke-tint" strokeWidth="10" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        className="stroke-brand-primary"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform="rotate(-90 50 50)"
      />
      <text x="50" y="55" textAnchor="middle" className="fill-text font-display text-lg font-extrabold">
        {percent}%
      </text>
    </svg>
  );
}

const kpiIcons = [ShoppingBag, TrendingUp, Users, Wallet];
const quickIcons = [ClipboardList, Users, BarChart3, Bell];

export function OverviewDashboard({
  role,
  onNavigate,
}: {
  role: UserRole;
  onNavigate: (tab: string) => void;
}) {
  const { lang, t } = useI18n();
  const { data, loading, error } = useOverview(role, lang);
  const [range, setRange] = useState('week');

  const accentBadge = (accent: 'teal' | 'green' | 'orange' | 'gold') =>
    accent === 'orange' ? 'bg-brand-accent/10 text-brand-accent'
      : accent === 'gold' ? 'bg-warning/15 text-text'
        : accent === 'green' ? 'bg-success/15 text-brand-green'
          : 'bg-tint text-brand-primary';

  const toneDot = (tone: 'teal' | 'green' | 'orange' | 'gold') =>
    tone === 'orange' ? 'bg-brand-accent/15 text-brand-accent'
      : tone === 'gold' ? 'bg-warning/15 text-text'
        : tone === 'green' ? 'bg-success/15 text-brand-green'
          : 'bg-tint text-brand-primary';

  if (loading) return <p className="py-10 text-center text-sm font-semibold text-text-muted">{t('common.loading')}</p>;
  if (error || !data) return <p role="alert" className="rounded-2xl border border-border bg-surface p-5 text-sm font-semibold text-brand-accent">{error ?? t('common.loadError')}</p>;

  return (
    <div className="space-y-5">
      {/* MOBILE SUMMARY (< 768px) */}
      <div className="space-y-4 md:hidden">
        <div className="flex items-center justify-between gap-4 rounded-3xl border border-border bg-surface p-5 shadow-card">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-text-muted">{data.ringLabel}</p>
            <p className="font-display text-2xl font-extrabold text-text">{data.kpis[0].value}</p>
            <p className="text-xs font-semibold text-brand-green">{data.kpis[0].title} • {data.kpis[0].delta}</p>
          </div>
          <RadialRing percent={data.ringPercent} />
        </div>

        {/* 4 Quick Actions in one row */}
        <div className="grid grid-cols-4 gap-2">
          {data.quickActions.map((qa, idx) => {
            const Icon = quickIcons[idx] ?? ClipboardList;
            return (
              <button
                key={qa.id}
                type="button"
                onClick={() => onNavigate(qa.targetTab)}
                className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-border bg-surface px-1 py-2 text-[11px] font-bold text-text shadow-card hover:bg-tint"
              >
                <span className="grid size-9 place-items-center rounded-xl bg-tint text-brand-primary">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <span className="truncate">{qa.label}</span>
              </button>
            );
          })}
        </div>

        {/* Recent orders / activities cards */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-text">{t('ov.recentActivities')}</h2>
            <button type="button" onClick={() => onNavigate(data.ordersTargetTab)} className="min-h-11 text-xs font-bold text-brand-primary">
              {t('common.viewAllArrow')}
            </button>
          </div>
          {data.activities.length === 0 && (
            <EmptyStatePanel
              compact
              title={t('common.noDataYet')}
              description={t('ov.noActivities')}
              actionLabel={data.featuredCta}
              onAction={() => onNavigate(data.featuredTargetTab)}
            />
          )}
          {data.activities.slice(0, 4).map(act => (
            <div key={act.id} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-card">
              <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${toneDot(act.tone)}`}>
                <Bell size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-text">{act.text}</p>
                <p className="text-[11px] text-text-muted">{act.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* DESKTOP LAYOUT (>= 768px, exact 3-row Coderoom Hub structure) */}
      <div className="hidden space-y-5 md:block">
        {/* ROW 1: 4 Equal KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.kpis.map((kpi, idx) => {
            const Icon = kpiIcons[idx] ?? ShoppingBag;
            return (
              <div
                key={kpi.id}
                data-testid={kpi.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-text-muted">{kpi.title}</p>
                  <p className="mt-1 truncate font-display text-2xl font-extrabold text-text">{kpi.value}</p>
                  <p className="mt-1 text-xs font-semibold text-brand-green">{kpi.delta}</p>
                </div>
                <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${accentBadge(kpi.accent)}`}>
                  <Icon size={22} aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </div>

        {/* ROW 2: 2 : 1 : 1 (Chart, Activity Feed, Leaderboard) */}
        <div className="grid gap-4 lg:grid-cols-4">
          <div data-testid="chart" className="rounded-2xl border border-border bg-surface p-5 shadow-card lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-text">{data.chartTitle}</h2>
              <select
                aria-label={t('ov.filterRangeAria')}
                value={range}
                onChange={e => setRange(e.target.value)}
                className="min-h-9 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-text"
              >
                <option value="week">{t('common.thisWeek')}</option>
                <option value="month">{t('common.thisMonth')}</option>
                <option value="today">{t('common.today')}</option>
              </select>
            </div>
            <MiniAreaChart
              data={data.chartSeries}
              unit={data.chartUnit}
              actionLabel={data.featuredCta}
              onAction={() => onNavigate(data.featuredTargetTab)}
            />
          </div>

          <div data-testid="activity-feed" className="flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 className="mb-3 text-base font-bold text-text">{t('ov.recentActivities')}</h2>
            {data.activities.length === 0 ? (
              <EmptyStatePanel
                compact
                title={t('common.noDataYet')}
                description={t('ov.noActivities')}
                actionLabel={t('ov.viewOrders')}
                onAction={() => onNavigate(data.ordersTargetTab)}
                className="flex-1"
              />
            ) : (
            <ul className="flex-1 space-y-3">
              {data.activities.slice(0, 5).map(act => (
                <li key={act.id} className="flex items-start gap-2.5">
                  <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg ${toneDot(act.tone)}`}>
                    <Bell size={13} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-snug text-text">{act.text}</p>
                    <p className="text-[11px] text-text-muted">{act.time}</p>
                  </div>
                </li>
              ))}
            </ul>
            )}
            <button
              type="button"
              onClick={() => onNavigate(data.ordersTargetTab)}
              className="mt-3 inline-flex min-h-9 w-fit items-center text-xs font-bold text-brand-primary hover:underline"
            >
              {t('common.viewAllArrow')}
            </button>
          </div>

          <div data-testid="leaderboard" className="flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 className="mb-3 text-base font-bold text-text">{data.leaderboardTitle}</h2>
            {data.leaders.length === 0 ? (
              <EmptyStatePanel
                compact
                title={t('common.noDataYet')}
                description={t('ov.noLeaders')}
                actionLabel={data.featuredCta}
                onAction={() => onNavigate(data.featuredTargetTab)}
                className="flex-1"
              />
            ) : (
            <ol className="flex-1 space-y-2.5">
              {data.leaders.map(row => (
                <li key={row.rank} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={`grid size-6 shrink-0 place-items-center rounded-full font-bold ${row.rank === 1 ? 'bg-brand-primary text-warning' : 'bg-tint text-brand-primary'}`}>
                      {row.rank}
                    </span>
                    <span className="truncate font-semibold text-text">{row.name}</span>
                  </div>
                  <span className="shrink-0 font-bold text-text-muted">{row.metric}</span>
                </li>
              ))}
            </ol>
            )}
            <button
              type="button"
              onClick={() => onNavigate(data.ordersTargetTab)}
              className="mt-3 min-h-10 w-full rounded-full border border-border bg-tint text-xs font-bold text-brand-primary hover:bg-brand-primary hover:text-surface"
            >
              {t('common.viewAllPeople')}
            </button>
          </div>
        </div>

        {/* ROW 3: 3 Equal Columns (Active Orders, Progress List, Featured Action Card) */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div data-testid="active-orders" className="flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 className="mb-3 text-base font-bold text-text">{data.ordersTitle}</h2>
            {data.orders.length === 0 ? (
              <EmptyStatePanel
                compact
                title={t('common.noDataYet')}
                description={t('ov.noActiveOrders')}
                actionLabel={data.ordersLinkLabel.replace(' →', '')}
                onAction={() => onNavigate(data.ordersTargetTab)}
                className="flex-1"
              />
            ) : (
            <ul className="flex-1 space-y-3">
              {data.orders.map(order => (
                <li key={order.id} className="flex items-center gap-3">
                  <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-tint text-center leading-none">
                    <span className="text-sm font-extrabold text-brand-primary">{order.day}</span>
                    <span className="text-[9px] font-bold uppercase text-text-muted">{order.month}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-text">{order.title}</p>
                    <p className="truncate text-[11px] text-text-muted">{order.meta}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusPill status={order.status} />
                    <p className="mt-0.5 text-[10px] font-semibold text-text-muted">{order.time}</p>
                  </div>
                </li>
              ))}
            </ul>
            )}
            <button
              type="button"
              onClick={() => onNavigate(data.ordersTargetTab)}
              className="mt-3 inline-flex min-h-9 w-fit items-center text-xs font-bold text-brand-primary hover:underline"
            >
              {data.ordersLinkLabel}
            </button>
          </div>

          <div data-testid="progress-list" className="flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 className="mb-4 text-base font-bold text-text">{data.progressTitle}</h2>
            {data.progress.length === 0 ? (
              <EmptyStatePanel
                compact
                title={t('common.noDataYet')}
                description={t('ov.noProgress')}
                actionLabel={data.featuredCta}
                onAction={() => onNavigate(data.featuredTargetTab)}
                className="flex-1"
              />
            ) : (
            <ul className="space-y-3.5">
              {data.progress.map(item => (
                <li key={item.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-text">{item.label}</span>
                    <span className="font-bold text-brand-primary">{item.percent}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-tint">
                    <div className="h-full rounded-full bg-brand-primary transition-all" style={{ width: `${item.percent}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            )}
          </div>

          <div data-testid="featured-action" className="flex flex-col justify-between rounded-2xl bg-brand-primary p-6 text-surface shadow-card">
            <div className="space-y-2">
              <span className="inline-flex rounded-full bg-surface/15 px-3 py-1 text-[11px] font-bold text-surface">
                ODA Hub
              </span>
              <h2 className="font-display text-2xl font-extrabold leading-tight text-surface">
                {data.featuredTitle}
              </h2>
              <p className="text-sm leading-relaxed text-surface/85">{data.featuredBody}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(data.featuredTargetTab)}
              className="mt-5 inline-flex min-h-12 w-fit items-center justify-center gap-2 rounded-full bg-surface px-6 text-sm font-bold text-brand-primary transition-colors hover:bg-tint"
            >
              {data.featuredCta} <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
