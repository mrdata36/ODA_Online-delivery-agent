import { useEffect, useState } from 'react';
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
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `Dk ${m}`;
  if (m < 1440) return `Saa ${Math.floor(m / 60)}`;
  return `Siku ${Math.floor(m / 1440)}`;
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

async function loadAdmin(role: UserRole): Promise<OverviewData> {
  const o = await api.overview();
  const k = o.kpis;
  return {
    kpis: kpis(
      ['Jumla ya Oda', 'Mapato', 'Wateja Hai', 'Mawakala Hai'],
      [nf(k.totalOrders), money(k.revenueTzs), nf(k.activeCustomers), nf(k.activeDeliveryAgents + k.activeReferralAgents)],
      [`${nf(k.deliveredOrders)} zimefikishwa`, `Kamisheni ${money(k.totalCommissionsTzs)}`, `Vendors hai ${nf(k.activeVendors)}`, `Delivery ${nf(k.activeDeliveryAgents)} • Referral ${nf(k.activeReferralAgents)}`],
    ),
    chartTitle: 'Oda kwa Siku',
    chartUnit: 'oda',
    chartSeries: toSeries(o.series, 'orders'),
    activities: o.recentActivities.map(a => ({ id: a.id, text: a.subtitle ? `${a.title} • ${a.subtitle}` : a.title, time: ago(a.createdAt), tone: 'teal' as const })),
    leaderboardTitle: 'Top Vendors',
    leaders: o.topVendors.slice(0, 5).map((v, i) => ({ rank: i + 1, name: v.name, metric: `${nf(v.orders)} oda` })),
    ordersTitle: 'Muhtasari wa Oda',
    ordersLinkLabel: 'Tazama oda zote →',
    ordersTargetTab: 'orders',
    orders: [],
    progressTitle: 'Viashiria vya Ubora',
    progress: [
      { id: 'p1', label: 'Oda Zilizofikishwa', percent: pct(k.deliveredOrders, k.totalOrders) },
      { id: 'p2', label: 'Oda Zilizoghairiwa', percent: Math.round(k.cancelRatePct || 0) },
    ],
    featuredTitle: role === 'SUPER_ADMIN' ? 'Usimamizi wa Mfumo' : 'Panua Mtandao Leo',
    featuredBody: role === 'SUPER_ADMIN' ? 'Simamia mipangilio na wasimamizi wa jukwaa.' : 'Simamia watumiaji na vendors wa ODA.',
    featuredCta: role === 'SUPER_ADMIN' ? 'Fungua Mipangilio' : 'Simamia Watumiaji',
    featuredTargetTab: role === 'SUPER_ADMIN' ? 'settings' : 'users',
    ringPercent: pct(k.deliveredOrders, k.totalOrders),
    ringLabel: 'Oda Zilizofikishwa',
    quickActions: qa([['Oda', 'orders'], ['Watumiaji', 'users'], ['Kamisheni', 'referrals'], ['Tahadhari', 'alerts']]),
  };
}

async function loadVendor(): Promise<OverviewData> {
  const [s, o] = await Promise.all([api.vendorSummary(), api.vendorOrders()]);
  const k = s.kpis;
  const active = o.orders.filter(x => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(x.status));
  const totalQty = s.topItems.reduce((a, b) => a + b.qty, 0);
  return {
    kpis: kpis(
      ['Oda Zinazosubiri', 'Mauzo ya Leo', 'Mauzo Yote', 'Zilizofikishwa Leo'],
      [nf(k.pendingToday), money(k.todayRevenueTzs), money(k.totalRevenueTzs), nf(k.deliveredToday)],
      [`Zinaendelea ${nf(k.activeToday)}`, `Ukadiriaji ${(k.rating || 0).toFixed(1)}`, `Zilizoghairiwa ${nf(k.cancelledCount)}`, `Waliorudia ${nf(k.returningCustomers)}`],
    ),
    chartTitle: 'Mauzo kwa Siku',
    chartUnit: 'TZS',
    chartSeries: toSeries(s.series, 'revenue'),
    activities: active.slice(0, 5).map(x => ({ id: x.id, text: `${x.orderRef} • ${x.customerFirstName}`, time: ago(x.createdAt), tone: 'teal' as const })),
    leaderboardTitle: 'Bidhaa Zinazouzika Zaidi',
    leaders: s.topItems.slice(0, 5).map((t, i) => ({ rank: i + 1, name: t.name, metric: `${nf(t.qty)} zimeuzwa` })),
    ordersTitle: 'Oda Zinazoendelea',
    ordersLinkLabel: 'Tazama oda zote →',
    ordersTargetTab: 'vendor-orders',
    orders: active.slice(0, 3).map(x => ({ id: x.id, ...dayMonth(x.createdAt), title: `${x.orderRef} • ${x.customerFirstName}`, meta: `${x.zoneName} • ${x.deliveryLandmark}`, status: x.status, time: ago(x.createdAt) })),
    progressTitle: 'Bidhaa Bora (Sehemu ya Mauzo)',
    progress: s.topItems.slice(0, 4).map((t, i) => ({ id: `p${i}`, label: t.name, percent: pct(t.qty, totalQty) })),
    featuredTitle: 'Sasisha Menyu Yako',
    featuredBody: 'Weka bei na upatikanaji wa bidhaa zako ziwe sahihi.',
    featuredCta: 'Fungua Menyu',
    featuredTargetTab: 'vendor-menu',
    ringPercent: Math.round(k.returningPct || 0),
    ringLabel: 'Wateja Waliorudia',
    quickActions: qa([['Oda', 'vendor-orders'], ['Menyu', 'vendor-menu'], ['Ripoti', 'vendor-reports'], ['Muhtasari', 'vendor-overview']]),
  };
}

async function loadDelivery(): Promise<OverviewData> {
  const [s, o] = await Promise.all([api.deliverySummary(), api.deliveryOrders()]);
  const onTime = s.totalDeliveries > 0 ? Math.max(0, 100 - Math.round(s.lateRatePct || 0)) : 0;
  return {
    kpis: kpis(
      ['Delivery za Leo', 'Mapato ya Leo', 'Delivery Zote', 'Ukadiriaji'],
      [nf(s.todayDeliveries), money(s.todayEarningsTzs), nf(s.totalDeliveries), (s.rating || 0).toFixed(1)],
      ['Leo', `Jumla ${money(s.totalEarningsTzs)}`, 'Tangu mwanzo', s.ratingCount ? `Maoni ${nf(s.ratingCount)}` : 'Hakuna maoni bado'],
    ),
    chartTitle: 'Delivery kwa Siku',
    chartUnit: 'delivery',
    chartSeries: toSeries(s.series, 'orders'),
    activities: o.active.slice(0, 5).map(x => ({ id: x.id, text: `${x.orderRef} • ${x.vendorName}`, time: ago(x.createdAt), tone: 'teal' as const })),
    leaderboardTitle: 'Oda Zinazopatikana',
    leaders: o.available.slice(0, 5).map((x, i) => ({ rank: i + 1, name: `${x.orderRef} • ${x.vendorName}`, metric: `TZS ${nf(x.deliveryFeeTzs)}` })),
    ordersTitle: 'Oda Zilizopangiwa',
    ordersLinkLabel: 'Tazama safari →',
    ordersTargetTab: 'delivery',
    orders: o.active.slice(0, 3).map(x => ({ id: x.id, ...dayMonth(x.createdAt), title: `${x.orderRef} • ${x.vendorName}`, meta: `${x.zoneName} • ${x.deliveryLandmark}`, status: x.status, time: ago(x.createdAt) })),
    progressTitle: 'Utendaji Wako',
    progress: [
      { id: 'p1', label: 'Ufikishaji kwa Wakati', percent: onTime },
      { id: 'p2', label: 'Ukadiriaji wa Wateja', percent: Math.round(((s.rating || 0) / 5) * 100) },
    ],
    featuredTitle: 'Uko Tayari kwa Safari?',
    featuredBody: 'Angalia oda zinazopatikana na uanze kupata mapato.',
    featuredCta: 'Fungua Safari',
    featuredTargetTab: 'delivery',
    ringPercent: onTime,
    ringLabel: 'Ufikishaji kwa Wakati',
    quickActions: qa([['Safari', 'delivery'], ['Mapato', 'delivery-earnings'], ['Muhtasari', 'delivery'], ['Tatizo', 'delivery']]),
  };
}

async function loadReferral(): Promise<OverviewData> {
  const r = await api.referralMe();
  const st = r.stats;
  const active = st.activeCustomers ?? 0;
  const refs = r.referrals ?? [];
  return {
    kpis: kpis(
      ['Wateja Waliorejeshwa', 'Kamisheni Zinazosubiri', 'Zinazopatikana', 'Zilizolipwa'],
      [nf(st.referredCount), money(st.pendingTzs), money(st.availableTzs), money(st.paidTzs)],
      [`Hai ${nf(active)}`, 'Zinakomaa', 'Tayari kutoa', 'Jumla iliyolipwa'],
    ),
    chartTitle: 'Referrals',
    chartUnit: 'referrals',
    chartSeries: [],
    activities: refs.slice(0, 5).map(x => ({ id: x.id, text: `${x.customerFirstName} • oda ${x.orderCount}`, time: ago(x.signupDate), tone: 'teal' as const })),
    leaderboardTitle: 'Referrals Zako',
    leaders: refs.slice(0, 5).map((x, i) => ({ rank: i + 1, name: x.customerFirstName, metric: `TZS ${nf(x.commissionEarnedTzs)}` })),
    ordersTitle: 'Commission Zinazokomaa',
    ordersLinkLabel: 'Tazama pochi →',
    ordersTargetTab: 'ref-wallet',
    orders: r.commissions.slice(0, 3).map(c => ({
      id: c.id, ...dayMonth(c.createdAt),
      title: c.orderRef, meta: `${c.ratePercent}% • TZS ${nf(c.amountTzs)}`,
      status: c.status, time: '',
    })),
    progressTitle: 'Maendeleo ya Referrals',
    progress: [
      { id: 'p1', label: 'Wateja Hai', percent: pct(active, st.referredCount) },
      { id: 'p2', label: 'Walioagiza Oda', percent: pct(st.completedOrders ?? 0, st.referredCount) },
    ],
    featuredTitle: 'Chukua Kamisheni Yako',
    featuredBody: 'Angalia kamisheni zako na uombe malipo.',
    featuredCta: 'Fungua Pochi',
    featuredTargetTab: 'ref-wallet',
    ringPercent: pct(active, st.referredCount),
    ringLabel: 'Wateja Hai',
    quickActions: qa([['Link & QR', 'ref-link'], ['Referrals', 'ref-list'], ['Pochi', 'ref-wallet'], ['Muhtasari', 'ref-overview']]),
  };
}

export type OverviewState = { data: OverviewData | null; loading: boolean; error: string | null };

export function useOverview(role: UserRole): OverviewState {
  const [state, setState] = useState<OverviewState>({ data: null, loading: true, error: null });
  useEffect(() => {
    let cancelled = false;
    setState({ data: null, loading: true, error: null });
    const run = role === 'VENDOR' ? loadVendor()
      : role === 'DELIVERY_AGENT' ? loadDelivery()
        : role === 'REFERRAL_AGENT' ? loadReferral()
          : loadAdmin(role);
    run.then(
      data => { if (!cancelled) setState({ data, loading: false, error: null }); },
      (e: unknown) => { if (!cancelled) setState({ data: null, loading: false, error: e instanceof Error ? e.message : 'Imeshindwa kupakia data' }); },
    );
    return () => { cancelled = true; };
  }, [role]);
  return state;
}
