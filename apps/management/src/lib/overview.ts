import { useEffect, useState } from 'react';
import { translate, type Lang } from '../i18n/translations';
import { api, type SeriesPoint, type UserRole } from './api';

export type Accent = 'teal' | 'green' | 'orange' | 'gold';
export type OverviewKpi = { id: 'kpi-1' | 'kpi-2' | 'kpi-3' | 'kpi-4'; title: string; value: string; delta: string; accent: Accent };
export type OverviewSeriesPoint = { label: string; value: number };
export type OverviewActivity = { id: string; text: string; time: string; tone: Accent };
export type OverviewLeader = { rank: number; name: string; metric: string };
export type OverviewOrder = { id: string; day: string; month: string; title: string; meta: string; status: string; time: string };
export type OverviewProgress = { id: string; label: string; percent: number };
export type OverviewQuickAction = { id: string; label: string; targetTab: string };

export type OverviewData = {
  kpis: [OverviewKpi, OverviewKpi, OverviewKpi, OverviewKpi];
  chartTitle: string;
  chartUnit: string;
  chartSeries: OverviewSeriesPoint[];
  activities: OverviewActivity[];
  leaderboardTitle: string;
  leaders: OverviewLeader[];
  ordersTitle: string;
  ordersLinkLabel: string;
  ordersTargetTab: string;
  orders: OverviewOrder[];
  progressTitle: string;
  progress: OverviewProgress[];
  featuredTitle: string;
  featuredBody: string;
  featuredCta: string;
  featuredTargetTab: string;
  ringPercent: number;
  ringLabel: string;
  quickActions: [OverviewQuickAction, OverviewQuickAction, OverviewQuickAction, OverviewQuickAction];
};

const MONTHS = ['JAN', 'FEB', 'MAC', 'APR', 'MEI', 'JUN', 'JUL', 'AGO', 'SEP', 'OKT', 'NOV', 'DES'];
const nf = (n: number) => Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-TZ');
const money = (n: number) => `TZS ${nf(n)}`;
const pct = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(100, Math.round((n / d) * 100))) : 0);
const ago = (iso: string, lang: Lang) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return lang === 'en' ? `${m}m` : `Dk ${m}`;
  if (m < 1440) return lang === 'en' ? `${Math.floor(m / 60)}h` : `Saa ${Math.floor(m / 60)}`;
  return lang === 'en' ? `${Math.floor(m / 1440)}d` : `Siku ${Math.floor(m / 1440)}`;
};
const dayMonthPartsFmt = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
const dayMonth = (iso: string) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return { day: '—', month: '' };
  const parts = dayMonthPartsFmt.formatToParts(d);
  const day = parts.find(p => p.type === 'day')?.value ?? '—';
  const monthIdx = Number(parts.find(p => p.type === 'month')?.value ?? '1') - 1;
  return { day, month: MONTHS[monthIdx] ?? '' };
};
const toSeries = (s: SeriesPoint[] | undefined, key: 'orders' | 'revenue'): OverviewSeriesPoint[] =>
  (s ?? []).map(p => ({ label: p.label, value: p[key] }));
const kpis = (a: [string, string, string, string], v: [string, string, string, string], d: [string, string, string, string]): OverviewData['kpis'] => [
  { id: 'kpi-1', title: a[0], value: v[0], delta: d[0], accent: 'teal' },
  { id: 'kpi-2', title: a[1], value: v[1], delta: d[1], accent: 'green' },
  { id: 'kpi-3', title: a[2], value: v[2], delta: d[2], accent: 'gold' },
  { id: 'kpi-4', title: a[3], value: v[3], delta: d[3], accent: 'orange' },
];
const qa = (items: [string, string][]): OverviewData['quickActions'] =>
  items.map(([label, targetTab], i) => ({ id: `q${i + 1}`, label, targetTab })) as OverviewData['quickActions'];

async function loadAdmin(role: UserRole, lang: Lang): Promise<OverviewData> {
  const t = (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate(lang, k, p);
  const o = await api.overview();
  const k = o.kpis;
  return {
    kpis: kpis(
      [t('ov.admin.kpi1'), t('ov.admin.kpi2'), t('ov.admin.kpi3'), t('ov.admin.kpi4')],
      [nf(k.totalOrders), money(k.revenueTzs), nf(k.activeCustomers), nf(k.activeDeliveryAgents + k.activeReferralAgents)],
      [t('ov.admin.d1', { n: nf(k.deliveredOrders) }), t('ov.admin.d2', { amount: money(k.totalCommissionsTzs) }), t('ov.admin.d3', { n: nf(k.activeVendors) }), t('ov.admin.d4', { d: nf(k.activeDeliveryAgents), r: nf(k.activeReferralAgents) })],
    ),
    chartTitle: t('ov.admin.chartTitle'),
    chartUnit: t('ov.admin.chartUnit'),
    chartSeries: toSeries(o.series, 'orders'),
    activities: o.recentActivities.map(a => ({ id: a.id, text: a.subtitle ? `${a.title} • ${a.subtitle}` : a.title, time: ago(a.createdAt, lang), tone: 'teal' as const })),
    leaderboardTitle: t('ov.admin.leaderboardTitle'),
    leaders: o.topVendors.slice(0, 5).map((v, i) => ({ rank: i + 1, name: v.name, metric: `${nf(v.orders)} ${t('ov.admin.chartUnit')}` })),
    ordersTitle: t('ov.admin.ordersTitle'),
    ordersLinkLabel: t('ov.admin.ordersLink'),
    ordersTargetTab: 'orders',
    orders: [],
    progressTitle: t('ov.admin.progressTitle'),
    progress: [
      { id: 'p1', label: t('ov.admin.p1'), percent: pct(k.deliveredOrders, k.totalOrders) },
      { id: 'p2', label: t('ov.admin.p2'), percent: Math.round(k.cancelRatePct || 0) },
    ],
    featuredTitle: role === 'SUPER_ADMIN' ? t('ov.admin.featTitleSuper') : t('ov.admin.featTitle'),
    featuredBody: role === 'SUPER_ADMIN' ? t('ov.admin.featBodySuper') : t('ov.admin.featBody'),
    featuredCta: role === 'SUPER_ADMIN' ? t('ov.admin.featCtaSuper') : t('ov.admin.featCta'),
    featuredTargetTab: role === 'SUPER_ADMIN' ? 'settings' : 'users',
    ringPercent: pct(k.deliveredOrders, k.totalOrders),
    ringLabel: t('ov.admin.ringLabel'),
    quickActions: qa([[t('nav.orders'), 'orders'], [t('nav.users'), 'users'], [t('nav.commissions'), 'referrals'], [t('nav.alerts'), 'alerts']]),
  };
}

async function loadVendor(lang: Lang): Promise<OverviewData> {
  const t = (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate(lang, k, p);
  const [s, o] = await Promise.all([api.vendorSummary(), api.vendorOrders()]);
  const k = s.kpis;
  const active = o.orders.filter(x => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(x.status));
  const totalQty = s.topItems.reduce((a, b) => a + b.qty, 0);
  return {
    kpis: kpis(
      [t('ov.vendor.kpi1'), t('ov.vendor.kpi2'), t('ov.vendor.kpi3'), t('ov.vendor.kpi4')],
      [nf(k.pendingToday), money(k.todayRevenueTzs), money(k.totalRevenueTzs), nf(k.deliveredToday)],
      [t('ov.vendor.d1', { n: nf(k.activeToday) }), t('ov.vendor.d2', { r: (k.rating || 0).toFixed(1) }), t('ov.vendor.d3', { n: nf(k.cancelledCount) }), t('ov.vendor.d4', { n: nf(k.returningCustomers) })],
    ),
    chartTitle: t('ov.vendor.chartTitle'),
    chartUnit: 'TZS',
    chartSeries: toSeries(s.series, 'revenue'),
    activities: active.slice(0, 5).map(x => ({ id: x.id, text: `${x.orderRef} • ${x.customerFirstName}`, time: ago(x.createdAt, lang), tone: 'teal' as const })),
    leaderboardTitle: t('ov.vendor.leaderboardTitle'),
    leaders: s.topItems.slice(0, 5).map((it, i) => ({ rank: i + 1, name: it.name, metric: t('ov.vendor.soldMetric', { n: nf(it.qty) }) })),
    ordersTitle: t('ov.vendor.ordersTitle'),
    ordersLinkLabel: t('ov.vendor.ordersLink'),
    ordersTargetTab: 'vendor-orders',
    orders: active.slice(0, 3).map(x => ({ id: x.id, ...dayMonth(x.createdAt), title: `${x.orderRef} • ${x.customerFirstName}`, meta: `${x.zoneName} • ${x.deliveryLandmark}`, status: x.status, time: ago(x.createdAt, lang) })),
    progressTitle: t('ov.vendor.progressTitle'),
    progress: s.topItems.slice(0, 4).map((it, i) => ({ id: `p${i}`, label: it.name, percent: pct(it.qty, totalQty) })),
    featuredTitle: t('ov.vendor.featTitle'),
    featuredBody: t('ov.vendor.featBody'),
    featuredCta: t('ov.vendor.featCta'),
    featuredTargetTab: 'vendor-menu',
    ringPercent: Math.round(k.returningPct || 0),
    ringLabel: t('ov.vendor.ringLabel'),
    quickActions: qa([[t('nav.orders'), 'vendor-orders'], [t('nav.menu'), 'vendor-menu'], [t('nav.reports'), 'vendor-reports'], [t('nav.overview'), 'vendor-overview']]),
  };
}

async function loadDelivery(lang: Lang): Promise<OverviewData> {
  const t = (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate(lang, k, p);
  const [s, o] = await Promise.all([api.deliverySummary(), api.deliveryOrders()]);
  const onTime = s.totalDeliveries > 0 ? Math.max(0, 100 - Math.round(s.lateRatePct || 0)) : 0;
  return {
    kpis: kpis(
      [t('ov.delivery.kpi1'), t('ov.delivery.kpi2'), t('ov.delivery.kpi3'), t('ov.delivery.kpi4')],
      [nf(s.todayDeliveries), money(s.todayEarningsTzs), nf(s.totalDeliveries), (s.rating || 0).toFixed(1)],
      [t('common.today'), t('ov.delivery.d2', { amount: money(s.totalEarningsTzs) }), t('ov.delivery.d3'), s.ratingCount ? t('ov.delivery.d4Reviews', { n: nf(s.ratingCount) }) : t('ov.delivery.d4None')],
    ),
    chartTitle: t('ov.delivery.chartTitle'),
    chartUnit: 'delivery',
    chartSeries: toSeries(s.series, 'orders'),
    activities: o.active.slice(0, 5).map(x => ({ id: x.id, text: `${x.orderRef} • ${x.vendorName}`, time: ago(x.createdAt, lang), tone: 'teal' as const })),
    leaderboardTitle: t('ov.delivery.leaderboardTitle'),
    leaders: o.available.slice(0, 5).map((x, i) => ({ rank: i + 1, name: `${x.orderRef} • ${x.vendorName}`, metric: `TZS ${nf(x.deliveryFeeTzs)}` })),
    ordersTitle: t('ov.delivery.ordersTitle'),
    ordersLinkLabel: t('ov.delivery.ordersLink'),
    ordersTargetTab: 'delivery',
    orders: o.active.slice(0, 3).map(x => ({ id: x.id, ...dayMonth(x.createdAt), title: `${x.orderRef} • ${x.vendorName}`, meta: `${x.zoneName} • ${x.deliveryLandmark}`, status: x.status, time: ago(x.createdAt, lang) })),
    progressTitle: t('ov.delivery.progressTitle'),
    progress: [
      { id: 'p1', label: t('ov.delivery.p1'), percent: onTime },
      { id: 'p2', label: t('ov.delivery.p2'), percent: Math.round(((s.rating || 0) / 5) * 100) },
    ],
    featuredTitle: t('ov.delivery.featTitle'),
    featuredBody: t('ov.delivery.featBody'),
    featuredCta: t('ov.delivery.featCta'),
    featuredTargetTab: 'delivery',
    ringPercent: onTime,
    ringLabel: t('ov.delivery.ringLabel'),
    quickActions: qa([[t('nav.trips'), 'delivery'], [t('nav.earnings'), 'delivery-earnings'], [t('nav.overview'), 'delivery'], [t('common.support'), 'delivery']]),
  };
}

async function loadReferral(lang: Lang): Promise<OverviewData> {
  const t = (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate(lang, k, p);
  const r = await api.referralMe();
  const st = r.stats;
  const active = st.activeCustomers ?? 0;
  const refs = r.referrals ?? [];
  return {
    kpis: kpis(
      [t('ov.ref.kpi1'), t('ov.ref.kpi2'), t('ov.ref.kpi3'), t('ov.ref.kpi4')],
      [nf(st.referredCount), money(st.pendingTzs + st.availableTzs + st.paidTzs), money(st.pendingTzs), money(st.paidTzs)],
      [t('ov.ref.d1', { n: nf(active) }), t('ov.ref.d2', { amount: money(st.availableTzs) }), t('ov.ref.d3'), t('ov.ref.d4')],
    ),
    chartTitle: t('ov.ref.chartTitle'),
    chartUnit: 'referrals',
    chartSeries: [],
    activities: refs.slice(0, 5).map(x => ({ id: x.id, text: `${x.customerFirstName} • ${x.orderCount}`, time: ago(x.signupDate, lang), tone: 'teal' as const })),
    leaderboardTitle: t('ov.ref.leaderboardTitle'),
    leaders: refs.slice(0, 5).map((x, i) => ({ rank: i + 1, name: x.customerFirstName, metric: `TZS ${nf(x.commissionEarnedTzs)}` })),
    ordersTitle: t('ov.ref.ordersTitle'),
    ordersLinkLabel: t('ov.ref.ordersLink'),
    ordersTargetTab: 'ref-wallet',
    orders: r.commissions.slice(0, 3).map(c => ({
      id: c.id, ...dayMonth(c.createdAt),
      title: c.orderRef, meta: `${c.ratePercent}% • TZS ${nf(c.amountTzs)}`,
      status: c.status, time: '',
    })),
    progressTitle: t('ov.ref.progressTitle'),
    progress: [
      { id: 'p1', label: t('ov.ref.p1'), percent: pct(active, st.referredCount) },
      { id: 'p2', label: t('ov.ref.p2'), percent: pct(st.completedOrders ?? 0, st.referredCount) },
    ],
    featuredTitle: t('ov.ref.featTitle'),
    featuredBody: t('ov.ref.featBody'),
    featuredCta: t('ov.ref.featCta'),
    featuredTargetTab: 'ref-wallet',
    ringPercent: pct(active, st.referredCount),
    ringLabel: t('ov.ref.ringLabel'),
    quickActions: qa([[t('nav.linkQr'), 'ref-link'], [t('nav.referrals'), 'ref-list'], [t('nav.wallet'), 'ref-wallet'], [t('nav.overview'), 'ref-overview']]),
  };
}

export type OverviewState = { data: OverviewData | null; loading: boolean; error: string | null };

export function useOverview(role: UserRole, lang: Lang = 'sw'): OverviewState {
  const [state, setState] = useState<OverviewState>({ data: null, loading: true, error: null });
  useEffect(() => {
    let cancelled = false;
    setState({ data: null, loading: true, error: null });
    const run = role === 'VENDOR' ? loadVendor(lang)
      : role === 'DELIVERY_AGENT' ? loadDelivery(lang)
        : role === 'REFERRAL_AGENT' ? loadReferral(lang)
          : loadAdmin(role, lang);
    run.then(
      data => { if (!cancelled) setState({ data, loading: false, error: null }); },
      (e: unknown) => { if (!cancelled) setState({ data: null, loading: false, error: e instanceof Error ? e.message : translate(lang, 'common.loadError') }); },
    );
    return () => { cancelled = true; };
  }, [role, lang]);
  return state;
}
