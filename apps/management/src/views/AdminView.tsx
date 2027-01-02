import {
  AlertTriangle, Archive, Bike, CheckCircle2, ClipboardList, Clock3, CreditCard,
  Download, MapPin, Megaphone, Pencil, Search, ShieldAlert, Trash2, TrendingUp, UserPlus, Users, Wallet, XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ConfirmReasonDialog } from '../components/ConfirmReasonDialog';
import { OrderAgeBadge } from '../components/OrderAgeBadge';
import { PasswordInput } from '../components/PasswordInput';
import { AreaChartCard, EmptyStatePanel, exportCsv, fmtDate, KpiCard, PaginationControls, StatusPill, tzs } from '../components/Widgets';
import { useI18n } from '../i18n/LanguageContext';
import {
  api, type AdminAgentsResponse, type AdminAlerts, type AdminAnnouncement, type AdminCommissionRow,
  type AdminOrder, type AdminOverview, type AdminPaymentRow, type AdminPayout, type AdminUserRow,
  type AuditLogRow, type CampusZone, type OrderStatus, type SupportTicket, type SystemSettings, type UserRole,
} from '../lib/api';

const terminalStatuses = new Set<OrderStatus>(['DELIVERED', 'CANCELLED', 'REJECTED']);
const PAGE_SIZE = 10;

function paginate<T>(list: T[], page: number, pageSize = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const start = (safePage - 1) * pageSize;
  return { items: list.slice(start, start + pageSize), page: safePage, totalPages };
}

export function AdminView({
  section,
  role,
  notify,
  onNavigate,
}: {
  section: string;
  role: UserRole;
  notify: (msg: string) => void;
  onNavigate?: (tab: string) => void;
}) {
  const { t, lang } = useI18n();
  const isSuper = role === 'SUPER_ADMIN';
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [zoneFilter, setZoneFilter] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'unassigned' | 'delayed' | 'active'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderPage, setOrderPage] = useState(1);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [userPage, setUserPage] = useState(1);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'UNPAID' | 'PENDING_CONFIRMATION' | 'PAID' | 'REFUNDED'>('ALL');
  const [paymentPage, setPaymentPage] = useState(1);
  const [agentSearch, setAgentSearch] = useState('');
  const [agentFilter, setAgentFilter] = useState<'ALL' | 'APPROVED' | 'PENDING'>('ALL');
  const [agentPage, setAgentPage] = useState(1);
  const [commSearch, setCommSearch] = useState('');
  const [commFilter, setCommFilter] = useState<'ALL' | 'PENDING' | 'AVAILABLE' | 'PAID' | 'VOIDED'>('ALL');
  const [commPage, setCommPage] = useState(1);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [deliveryAgents, setDeliveryAgents] = useState<AdminUserRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [admins, setAdmins] = useState<AdminUserRow[]>([]);
  const [userRoleTab, setUserRoleTab] = useState<UserRole>('VENDOR');
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [agentsData, setAgentsData] = useState<AdminAgentsResponse | null>(null);
  const [commissions, setCommissions] = useState<AdminCommissionRow[]>([]);
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [alerts, setAlerts] = useState<AdminAlerts | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [zones, setZones] = useState<CampusZone[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [error, setError] = useState('');

  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserRole, setNewUserRole] = useState<UserRole>('VENDOR');
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [editingAnnouncement, setEditingAnnouncement] = useState<AdminAnnouncement | null>(null);
  const [assignPick, setAssignPick] = useState<Record<string, string>>({});
  const [payRef, setPayRef] = useState<Record<string, string>>({});
  const [paidNote, setPaidNote] = useState<Record<string, string>>({});
  const [ticketNote, setTicketNote] = useState<Record<string, string>>({});
  const [zoneFeeEdit, setZoneFeeEdit] = useState<Record<string, string>>({});
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'cancel-order'; id: string; label: string }
    | { kind: 'reject-payout'; id: string; label: string }
    | { kind: 'void-commission'; id: string; label: string }
    | { kind: 'remove-admin'; id: string; label: string }
    | { kind: 'delete-user'; id: string; label: string }
    | { kind: 'delete-zone'; id: string; label: string }
    | { kind: 'delete-announcement'; id: string; label: string }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [ov, o, da, u, pay, ag, cm, py, al, tk, zn] = await Promise.all([
        api.overview({ range, ...(zoneFilter ? { zoneId: zoneFilter } : {}) }),
        api.orders(),
        api.users('DELIVERY_AGENT'),
        api.users(userRoleTab),
        api.payments(),
        api.agents(),
        api.commissions(),
        api.payouts(),
        api.alerts(),
        api.tickets(),
        api.zones(),
      ]);
      setOverview(ov); setOrders(o); setDeliveryAgents(da); setUsers(u);
      setPayments(pay); setAgentsData(ag); setCommissions(cm); setPayouts(py);
      setAlerts(al); setTickets(tk); setZones(zn);
      const [annRes, cfgRes, lgRes] = await Promise.allSettled([
        api.announcements(),
        api.settings(),
        api.auditLogs(),
      ]);
      if (annRes.status === 'fulfilled') setAnnouncements(annRes.value);
      if (cfgRes.status === 'fulfilled') setSettings(cfgRes.value);
      if (lgRes.status === 'fulfilled') setLogs(lgRes.value);
      if (isSuper) {
        const [admRes, supRes] = await Promise.allSettled([api.users('ADMIN'), api.users('SUPER_ADMIN')]);
        if (admRes.status === 'fulfilled' && supRes.status === 'fulfilled') {
          setAdmins([...supRes.value, ...admRes.value]);
        }
      }
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia data ya Admin.');
    }
  }, [isSuper, range, userRoleTab, zoneFilter]);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadAll();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  async function act(fn: () => Promise<unknown>, msg: string) {
    setError('');
    try { await fn(); notify(msg); await loadAll(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Hatua imeshindikana.'); }
  }

  async function addZone(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    await act(() => api.createZone({ name: String(form.get('name') ?? ''), deliveryFeeTzs: Number(form.get('fee') ?? 0) }), 'Eneo jipya limeongezwa.');
    el.reset();
  }

  async function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await act(() => api.updateSettings({
      firstOrderCommissionPct: Number(form.get('firstOrderCommissionPct')),
      repeatOrderCommissionPct: Number(form.get('repeatOrderCommissionPct')),
      commissionMaturityDays: Number(form.get('commissionMaturityDays')),
      repeatWindowDays: Number(form.get('repeatWindowDays')),
      orderAcceptTimeoutSec: Number(form.get('orderAcceptTimeoutSec')),
    }), 'Mipangilio ya mfumo imehifadhiwa.');
  }

  async function addAdmin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    await act(() => api.createAdmin({
      fullName: String(form.get('fullName')), phone: String(form.get('phone')),
      email: String(form.get('email')), password: String(form.get('password')),
      role: (String(form.get('role')) as 'ADMIN' | 'SUPER_ADMIN'),
    }), 'Admin mpya ameongezwa.');
    el.reset();
  }

  async function addUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    const email = String(form.get('email') ?? '').trim();
    const restaurantName = String(form.get('restaurantName') ?? '').trim();
    const zoneId = String(form.get('zoneId') ?? '').trim();
    const vehicleType = String(form.get('vehicleType') ?? 'BODA_BODA') as 'BODA_BODA' | 'BICYCLE' | 'ON_FOOT';
    await act(() => api.createUser({
      fullName: String(form.get('fullName') ?? '').trim(),
      phone: String(form.get('phone') ?? '').trim(),
      email: email || null,
      password: String(form.get('password') ?? ''),
      role: newUserRole,
      isActive: form.get('isActive') === 'on',
      ...(newUserRole === 'VENDOR' ? { restaurantName: restaurantName || undefined, zoneId: zoneId || undefined } : {}),
      ...(newUserRole === 'DELIVERY_AGENT' ? { vehicleType } : {}),
    }), 'Mtumiaji mpya ameongezwa.');
    el.reset();
    setShowAddUser(false);
    setUserRoleTab(newUserRole);
  }

  async function saveEditUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingUser) return;
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const roleVal = String(form.get('role') ?? editingUser.role) as UserRole;
    await act(() => api.updateUser(editingUser.id, {
      fullName: String(form.get('fullName') ?? '').trim(),
      phone: String(form.get('phone') ?? '').trim(),
      email: email || null,
      role: roleVal,
      isActive: form.get('isActive') === 'on',
      ...(password ? { password } : {}),
    }), 'Taarifa za mtumiaji zimesasishwa.');
    setEditingUser(null);
  }

  async function addAnnouncement(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    const title = String(form.get('title') ?? '').trim();
    const message = String(form.get('message') ?? '').trim();
    const targetRole = String(form.get('targetRole') ?? 'ALL') as 'ALL' | UserRole;
    await act(() => api.createAnnouncement({ title, message, targetRole }), 'Tangazo limechapishwa.');
    el.reset();
  }

  async function saveEditAnnouncement(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingAnnouncement) return;
    const form = new FormData(e.currentTarget);
    await act(() => api.updateAnnouncement(editingAnnouncement.id, {
      title: String(form.get('title') ?? '').trim(),
      message: String(form.get('message') ?? '').trim(),
    }), 'Tangazo limesasishwa.');
    setEditingAnnouncement(null);
  }

  const k = overview?.kpis;
  const activeDeliveryAgents = deliveryAgents.filter(a => a.isActive);
  const delayedIds = new Set([
    ...(alerts?.delayedPending ?? []),
    ...(alerts?.delayedReady ?? []),
    ...(alerts?.delayedTransit ?? []),
  ].map(o => o.id));

  const visibleOrders = orders.filter(order => {
    const matchFilter =
      orderFilter === 'unassigned' ? (!order.deliveryAgentId && !terminalStatuses.has(order.status))
        : orderFilter === 'delayed' ? delayedIds.has(order.id)
          : orderFilter === 'active' ? !terminalStatuses.has(order.status)
            : true;
    if (!matchFilter) return false;
    const q = orderSearch.trim().toLowerCase();
    return !q || `${order.orderRef} ${order.customer.fullName} ${order.customer.phone} ${order.vendor.name} ${order.zone.name}`.toLowerCase().includes(q);
  });
  const pagedOrders = paginate(visibleOrders, orderPage);

  const filteredUsers = users.filter(u => {
    const matchStatus = userStatusFilter === 'ALL' || (userStatusFilter === 'ACTIVE' ? u.isActive : !u.isActive);
    if (!matchStatus) return false;
    const q = userSearch.trim().toLowerCase();
    const vendorName = u.vendors?.[0]?.name ?? '';
    const code = u.referralProfile?.code ?? '';
    return !q || `${u.fullName} ${u.phone} ${u.email ?? ''} ${vendorName} ${code}`.toLowerCase().includes(q);
  });
  const pagedUsers = paginate(filteredUsers, userPage);

  const filteredPayments = payments.filter(p => {
    const matchStatus = paymentFilter === 'ALL' || p.paymentStatus === paymentFilter;
    if (!matchStatus) return false;
    const q = paymentSearch.trim().toLowerCase();
    return !q || `${p.orderRef} ${p.customer.fullName} ${p.vendor.name} ${p.paymentRef ?? ''}`.toLowerCase().includes(q);
  });
  const pagedPayments = paginate(filteredPayments, paymentPage);

  const filteredAgents = (agentsData?.agents ?? []).filter(a => {
    const matchStatus = agentFilter === 'ALL' || (agentFilter === 'APPROVED' ? a.isApproved : !a.isApproved);
    if (!matchStatus) return false;
    const q = agentSearch.trim().toLowerCase();
    return !q || `${a.user.fullName} ${a.user.phone} ${a.code}`.toLowerCase().includes(q);
  });
  const pagedAgents = paginate(filteredAgents, agentPage);

  const filteredCommissions = commissions.filter(c => {
    const matchStatus = commFilter === 'ALL' || c.status === commFilter;
    if (!matchStatus) return false;
    const q = commSearch.trim().toLowerCase();
    return !q || `${c.orderRef} ${c.agentName} ${c.agentCode}`.toLowerCase().includes(q);
  });
  const pagedCommissions = paginate(filteredCommissions, commPage);

  const exportPlatformCsv = () => exportCsv(
    'oda-platform-report.csv',
    ['Siku', 'Oda', 'Mapato (TZS)'],
    (overview?.series ?? []).map(s => [s.label, s.orders, s.revenue]),
  );
  const exportCommissionsCsv = () => exportCsv(
    'oda-commissions-report.csv',
    ['Oda', 'Wakala', 'Code', 'Msingi (TZS)', 'Kiwango (%)', 'Kamisheni (TZS)', 'Hali'],
    commissions.map(c => [c.orderRef, c.agentName, c.agentCode, c.baseAmountTzs, c.ratePercent, c.amountTzs, c.status]),
  );
  const exportVendorsCsv = () => exportCsv(
    'oda-top-vendors.csv',
    ['Mgahawa', 'Hali', 'Oda', 'Mapato (TZS)'],
    (overview?.topVendors ?? []).map(v => [v.name, v.isOpen ? 'WAZI' : 'IMEFUNGWA', v.orders, v.revenueTzs]),
  );

  return (
    <div className="space-y-5">
      {error && <div role="alert" className="rounded-xl border border-error/40 bg-error/10 px-4 py-2.5 text-sm font-semibold text-error">{error}</div>}

      {/* 1. MUHTASARI WA JUKWAA */}
      {(section === 'overview' || !section) && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div>
              <h2 className="font-display text-base font-extrabold text-text">{t('nav.overview')}</h2>
              <p className="text-xs text-text-muted">{t('admin.filterDate')} &amp; {t('admin.filterZone')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-full border border-border bg-app-bg p-0.5">
                {([['today', t('common.today')], ['7d', lang === 'en' ? '7 days' : 'Siku 7'], ['30d', lang === 'en' ? '30 days' : 'Siku 30'], ['all', t('common.all')]] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRange(val)}
                    className={`min-h-11 rounded-full px-3 text-xs font-bold ${range === val ? 'bg-brand-primary text-surface' : 'text-text-secondary hover:text-brand-primary'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                aria-label={t('admin.filterZone')}
                value={zoneFilter}
                onChange={e => setZoneFilter(e.target.value)}
                className="min-h-11 rounded-full border border-border bg-surface px-3 text-xs font-bold text-text"
              >
                <option value="">{t('admin.allZones')}</option>
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label={t('ov.admin.kpi1')} value={k?.totalOrders ?? 0} trend={t('ov.admin.d1', { n: k?.deliveredOrders ?? 0 })} icon={<ClipboardList size={22} />} accent="teal" />
            <KpiCard label={t('ov.admin.kpi2')} value={tzs(k?.revenueTzs ?? 0)} icon={<TrendingUp size={22} />} accent="green" />
            <KpiCard label={t('ov.admin.kpi3')} value={`${k?.activeCustomers ?? 0} / ${k?.activeVendors ?? 0}`} trend={lang === 'en' ? 'Customers / Vendors' : 'Wateja / Migahawa'} icon={<Users size={22} />} accent="gold" />
            <KpiCard label={t('ov.admin.kpi4')} value={`${k?.activeDeliveryAgents ?? 0} / ${k?.activeReferralAgents ?? 0}`} trend="Delivery / Referral" icon={<Bike size={22} />} accent="teal" />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard label={t('ov.admin.p2')} value={`${k?.cancelRatePct ?? 0}%`} icon={<XCircle size={20} />} accent="orange" />
            <KpiCard label={lang === 'en' ? 'Avg Delivery Time' : 'Wastani wa Delivery'} value={`${k?.avgDeliveryMin ?? 0} ${t('common.minUnit')}`} icon={<Clock3 size={20} />} accent="gold" />
            <KpiCard label={t('nav.commissions')} value={tzs(k?.totalCommissionsTzs ?? 0)} icon={<Wallet size={20} />} accent="green" />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <AreaChartCard
                title={t('ov.admin.chartTitle')}
                subtitle={t('common.thisWeek')}
                data={overview?.series ?? []}
                mode="revenue"
                emptyDescription={t('chart.defaultEmpty')}
                emptyActionLabel={onNavigate ? t('ov.viewOrders') : undefined}
                onEmptyAction={onNavigate ? () => onNavigate('orders') : undefined}
                right={
                  <button type="button" onClick={exportPlatformCsv} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary">
                    <Download size={14} /> CSV
                  </button>
                }
              />
            </div>

            <div className="flex flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
              <h3 className="mb-3 text-base font-bold text-text">{t('ov.recentActivities')}</h3>
              {!(overview?.recentActivities ?? []).length ? (
                <EmptyStatePanel
                  compact
                  title={t('common.noDataYet')}
                  description={t('ov.noActivities')}
                  actionLabel={onNavigate ? t('ov.viewOrders') : undefined}
                  onAction={onNavigate ? () => onNavigate('orders') : undefined}
                  className="flex-1"
                />
              ) : (
              <div className="space-y-3">
                {(overview?.recentActivities ?? []).slice(0, 6).map(a => (
                  <div key={a.id} className="flex items-start gap-2.5">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-primary" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-text">{a.title}</p>
                      <p className="truncate text-[11px] text-text-muted">{a.subtitle}</p>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-text">Migahawa Bora (Top Vendors)</h3>
              <button type="button" onClick={exportVendorsCsv} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary">
                <Download size={13} /> CSV
              </button>
            </div>
            {!(overview?.topVendors ?? []).length ? (
              <EmptyStatePanel
                compact
                title="Hakuna data bado"
                description="Orodha ya migahawa bora itajaa baada ya oda kukamilika."
                actionLabel={onNavigate ? 'Simamia Watumiaji' : undefined}
                onAction={onNavigate ? () => onNavigate('users') : undefined}
              />
            ) : (
            <div className="divide-y divide-border">
              {(overview?.topVendors ?? []).map((v, idx) => (
                <div key={v.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="flex items-center gap-3">
                    <span className="grid size-7 place-items-center rounded-full bg-brand-primary text-xs font-black text-surface">{idx + 1}</span>
                    <div><p className="font-bold text-text">{v.name}</p><p className="text-xs text-text-muted">{v.orders} oda</p></div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusPill status={v.isOpen ? 'WAZI' : 'IMEFUNGWA'} />
                    <span className="font-bold text-brand-green">{tzs(v.revenueTzs)}</span>
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
        </>
      )}

      {/* 2. BODI YA ODA YA MOJA KWA MOJA */}
      {section === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {([['all', 'Zote'], ['unassigned', 'Zisizo na Agent'], ['delayed', 'Zilizochelewa'], ['active', 'Zinazoendelea']] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => { setOrderFilter(val); setOrderPage(1); }}
                  className={`min-h-11 rounded-full px-4 text-xs font-bold ${orderFilter === val ? 'bg-brand-primary text-surface' : 'border border-border bg-surface text-text-secondary hover:bg-tint'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-3">
                <Search size={14} className="text-text-muted" aria-hidden="true" />
                <input
                  type="search"
                  value={orderSearch}
                  onChange={e => { setOrderSearch(e.target.value); setOrderPage(1); }}
                  placeholder="Tafuta oda, mteja, vendor…"
                  aria-label="Tafuta oda"
                  className="min-h-11 w-48 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
                />
              </div>
              <span className="text-xs font-semibold text-text-muted">{visibleOrders.length} oda · {activeDeliveryAgents.length} Delivery Agents</span>
            </div>
          </div>

          {!visibleOrders.length ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-text-muted shadow-card">Hakuna oda kwenye kichujio hiki.</div>
          ) : pagedOrders.items.map(order => {
            const isTerminal = terminalStatuses.has(order.status);
            const selectedAgent = assignPick[order.id] ?? order.deliveryAgentId ?? '';
            return (
              <div key={order.id} className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-bold text-brand-primary">{order.orderRef}</span>
                      <StatusPill status={order.status} />
                      {order.status === 'PENDING' && <OrderAgeBadge createdAt={order.createdAt} />}
                      {delayedIds.has(order.id) && <span className="rounded-full border border-warning/50 bg-warning/15 px-2.5 py-0.5 text-[11px] font-bold text-text">Imechelewa</span>}
                      {order.commission && <StatusPill status={`+${tzs(order.commission.amountTzs)}`} />}
                    </div>
                    <p className="text-sm font-bold text-text">{order.customer.fullName} ({order.customer.phone}) → {order.vendor.name}</p>
                    <p className="text-xs text-text-muted">{order.zone.name} · {order.deliveryLandmark} · {fmtDate(order.createdAt)}</p>
                    <p className="text-xs text-text-muted">
                      Chakula: {tzs(order.foodSubtotalTzs)} · Usafiri: {tzs(order.deliveryFeeTzs)} · Jumla: <strong className="text-text">{tzs(order.totalTzs)}</strong>
                      {order.deliveryAgent ? ` · Agent: ${order.deliveryAgent.fullName}` : ' · Hakuna agent'}
                    </p>
                  </div>

                  {!isTerminal && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Mpe agent oda ${order.orderRef}`}
                        value={selectedAgent}
                        onChange={e => setAssignPick(prev => ({ ...prev, [order.id]: e.target.value }))}
                        className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs font-semibold text-text"
                      >
                        <option value="">Mpe agent oda…</option>
                        {activeDeliveryAgents.map(a => {
                          const busy = Boolean(a.hasActiveDelivery && a.id !== order.deliveryAgentId);
                          return (
                            <option key={a.id} value={a.id} disabled={busy}>
                              {a.fullName}{busy ? ' (Kwenye Safari)' : a.deliveryAgentProfile?.isAvailable ? ' (Tayari)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedAgent}
                        onClick={() => void act(() => api.assignOrder(order.id, selectedAgent), `${order.orderRef} imepangiwa agent.`)}
                        className="min-h-11 rounded-full bg-brand-primary px-3.5 text-xs font-bold text-surface disabled:opacity-40"
                      >
                        Panga
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                  {order.allowedNextStatuses.filter(s => s !== 'CANCELLED' && s !== 'REJECTED').map(next => (
                    <button
                      key={next}
                      type="button"
                      onClick={() => void act(() => api.updateOrderStatus(order.id, next as OrderStatus), `${order.orderRef} → ${next}`)}
                      className={`min-h-11 rounded-full px-3 text-xs font-bold ${next === 'DELIVERED' ? 'bg-brand-green text-surface' : 'bg-brand-accent text-surface'}`}
                    >
                      Tatua → {next}
                    </button>
                  ))}
                  {order.allowedNextStatuses.includes('CANCELLED') && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ kind: 'cancel-order', id: order.id, label: order.orderRef })}
                      className="min-h-11 rounded-full border border-error/40 px-3 text-xs font-bold text-error hover:bg-error/10"
                    >
                      Ghairi
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <PaginationControls
            page={pagedOrders.page}
            totalPages={pagedOrders.totalPages}
            totalItems={visibleOrders.length}
            pageSize={PAGE_SIZE}
            onPageChange={setOrderPage}
          />
        </div>
      )}

      {/* 3. WATUMIAJI */}
      {section === 'users' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {([
                ['CUSTOMER', 'Wateja'],
                ['VENDOR', 'Vendors'],
                ['DELIVERY_AGENT', 'Delivery'],
                ['REFERRAL_AGENT', 'Referral'],
                ['ADMIN', 'Admins'],
                ['SUPER_ADMIN', 'Super Admins'],
              ] as [UserRole, string][]).map(([r, label]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => { setUserRoleTab(r); setUserPage(1); }}
                  className={`min-h-11 rounded-full px-3.5 text-xs font-bold ${userRoleTab === r ? 'bg-brand-primary text-surface' : 'border border-border bg-surface text-text-secondary hover:bg-tint'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { setShowAddUser(v => !v); setEditingUser(null); }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-primary px-4 text-xs font-bold text-surface hover:bg-brand-green"
              >
                <UserPlus size={14} /> {showAddUser ? 'Funga Fomu' : 'Ongeza Mtumiaji'}
              </button>
              <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-3">
                <Search size={14} className="text-text-muted" aria-hidden="true" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={e => { setUserSearch(e.target.value); setUserPage(1); }}
                  placeholder="Tafuta jina, simu, code…"
                  aria-label="Tafuta watumiaji"
                  className="min-h-11 w-40 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
                />
              </div>
              <select
                aria-label="Chuja hali ya mtumiaji"
                value={userStatusFilter}
                onChange={e => { setUserStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'SUSPENDED'); setUserPage(1); }}
                className="min-h-11 rounded-full border border-border bg-surface px-3 text-xs font-bold text-text"
              >
                <option value="ALL">Hali zote</option>
                <option value="ACTIVE">Hai (Active)</option>
                <option value="SUSPENDED">Inasubiri / Imesimamishwa</option>
              </select>
            </div>
          </div>

          {showAddUser && (
            <form onSubmit={addUser} className="space-y-3 rounded-2xl border border-brand-primary/30 bg-surface p-4 shadow-card">
              <h3 className="font-display text-sm font-extrabold text-text">Ongeza Mtumiaji Mpya</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <input name="fullName" required minLength={2} placeholder="Jina kamili" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="phone" required placeholder="+2557XXXXXXXX" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="email" type="email" placeholder="Barua pepe (hiari)" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <PasswordInput name="password" required minLength={8} placeholder="Nenosiri (angalau herufi 8)" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <select
                  aria-label="Chagua role"
                  value={newUserRole}
                  onChange={e => setNewUserRole(e.target.value as UserRole)}
                  className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm font-semibold text-text"
                >
                  <option value="CUSTOMER">CUSTOMER (Mteja)</option>
                  <option value="VENDOR">VENDOR (Mgahawa)</option>
                  <option value="DELIVERY_AGENT">DELIVERY_AGENT (Msafirishaji)</option>
                  <option value="REFERRAL_AGENT">REFERRAL_AGENT (Wakala wa Rufaa)</option>
                  <option value="ADMIN">ADMIN</option>
                  {isSuper && <option value="SUPER_ADMIN">SUPER_ADMIN</option>}
                </select>
                {newUserRole === 'VENDOR' && (
                  <>
                    <input name="restaurantName" placeholder="Jina la mgahawa" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                    <select name="zoneId" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text">
                      <option value="">Chagua eneo (hiari)</option>
                      {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                  </>
                )}
                {newUserRole === 'DELIVERY_AGENT' && (
                  <select name="vehicleType" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text">
                    <option value="BODA_BODA">Boda Boda</option>
                    <option value="BICYCLE">Baiskeli</option>
                    <option value="ON_FOOT">Kwa miguu</option>
                  </select>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-text-secondary">
                  <input type="checkbox" name="isActive" defaultChecked className="size-4 accent-brand-primary" />
                  <span>Washa akaunti mara moja (Active)</span>
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowAddUser(false)} className="min-h-11 rounded-full border border-border px-4 text-xs font-bold text-text-secondary">Ghairi</button>
                  <button type="submit" className="min-h-11 rounded-full bg-brand-green px-5 text-xs font-bold text-surface">Hifadhi Mtumiaji</button>
                </div>
              </div>
            </form>
          )}

          {editingUser && (
            <form onSubmit={saveEditUser} className="space-y-3 rounded-2xl border border-brand-accent/40 bg-surface p-4 shadow-card">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold text-text">Hariri Mtumiaji: {editingUser.fullName}</h3>
                <button type="button" onClick={() => setEditingUser(null)} className="text-xs font-bold text-text-muted underline">Funga</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <input name="fullName" required minLength={2} defaultValue={editingUser.fullName} placeholder="Jina kamili" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="phone" required defaultValue={editingUser.phone} placeholder="+2557XXXXXXXX" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="email" type="email" defaultValue={editingUser.email ?? ''} placeholder="Barua pepe (hiari)" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <select name="role" defaultValue={editingUser.role} className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm font-semibold text-text">
                  <option value="CUSTOMER">CUSTOMER</option>
                  <option value="VENDOR">VENDOR</option>
                  <option value="DELIVERY_AGENT">DELIVERY_AGENT</option>
                  <option value="REFERRAL_AGENT">REFERRAL_AGENT</option>
                  <option value="ADMIN">ADMIN</option>
                  {isSuper && <option value="SUPER_ADMIN">SUPER_ADMIN</option>}
                </select>
                <PasswordInput name="password" minLength={8} placeholder="Nenosiri jipya (hiari)" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <label className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-text-secondary">
                  <input type="checkbox" name="isActive" defaultChecked={editingUser.isActive} className="size-4 accent-brand-primary" />
                  <span>Akaunti Hai (Active)</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingUser(null)} className="min-h-11 rounded-full border border-border px-4 text-xs font-bold text-text-secondary">Ghairi</button>
                <button type="submit" className="min-h-11 rounded-full bg-brand-primary px-5 text-xs font-bold text-surface">Sasisha</button>
              </div>
            </form>
          )}

          {/* Mobile cards (< 768px) */}
          <div className="space-y-3 md:hidden">
            {!filteredUsers.length ? (
              <div className="rounded-2xl border border-border bg-surface p-6 text-center text-xs text-text-muted shadow-card">
                Hakuna watumiaji kwenye kichujio hiki.
              </div>
            ) : pagedUsers.items.map(u => {
              const vendor = u.vendors?.[0];
              const deliveryProf = u.deliveryAgentProfile;
              const refProf = u.referralProfile;
              return (
                <article key={u.id} className="space-y-2.5 rounded-2xl border border-border bg-surface p-4 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-text">{u.fullName}</p>
                      {vendor && <p className="truncate text-xs text-text-muted">{vendor.name}</p>}
                      <p className="mt-0.5 text-xs text-text-muted">{u.phone}{u.email ? ` · ${u.email}` : ''}</p>
                    </div>
                    <StatusPill status={u.isActive ? 'AVAILABLE' : 'SUSPENDED'} />
                  </div>
                  <div className="text-xs text-text-secondary">
                    {u.role === 'VENDOR' && vendor ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Eneo la ${vendor.name}`}
                          value={vendor.zoneId}
                          onChange={e => void act(() => api.updateVendor(vendor.id, { zoneId: e.target.value }), `${vendor.name} imehamishiwa eneo jipya.`)}
                          className="min-h-11 rounded-lg border border-border bg-app-bg px-2 text-xs text-text"
                        >
                          {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => void act(() => api.updateVendor(vendor.id, { isOpen: !vendor.isOpen }), `${vendor.name}: ${vendor.isOpen ? 'Imefungwa' : 'Wazi'}`)}
                          className="min-h-11 rounded-full border border-border bg-tint px-2.5 text-[11px] font-bold text-brand-primary"
                        >
                          {vendor.isOpen ? 'WAZI' : 'IMEFUNGWA'}
                        </button>
                      </div>
                    ) : u.role === 'DELIVERY_AGENT' && deliveryProf ? (
                      <span>{deliveryProf.vehicleType} · {deliveryProf.isAvailable ? 'Tayari' : 'Hayupo'} · {u._count.deliveries} safari</span>
                    ) : u.role === 'REFERRAL_AGENT' && refProf ? (
                      <span className="font-bold text-brand-primary">Code: {refProf.code} · {refProf.isApproved ? 'Imeidhinishwa' : 'Inasubiri'}</span>
                    ) : (
                      <span>{u._count.customerOrders} oda</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-border pt-2.5">
                    {refProf && (
                      <button
                        type="button"
                        onClick={() => void act(() => api.setAgentApproval(refProf.id, !refProf.isApproved), `${refProf.code} imesasishwa.`)}
                        className={`min-h-11 flex-1 rounded-full px-3 text-xs font-bold ${refProf.isApproved ? 'border border-border text-text-secondary' : 'bg-brand-green text-surface'}`}
                      >
                        {refProf.isApproved ? 'Sitisha Code' : 'Idhinisha'}
                      </button>
                    )}
                    {(isSuper || u.role !== 'SUPER_ADMIN') && (
                      <button
                        type="button"
                        onClick={() => { setEditingUser(u); setShowAddUser(false); }}
                        className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-brand-primary"
                      >
                        <Pencil size={13} /> Hariri
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isSuper && u.role === 'SUPER_ADMIN'}
                      onClick={() => void act(() => api.setUserStatus(u.id, !u.isActive), `${u.fullName} imesasishwa.`)}
                      className={`min-h-11 flex-1 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${u.isActive ? 'border border-error/40 text-error' : 'bg-brand-green text-surface'}`}
                    >
                      {u.isActive ? 'Suspend' : 'Kubali'}
                    </button>
                    {(isSuper || u.role !== 'SUPER_ADMIN') && (
                      <button
                        type="button"
                        aria-label={`Futa ${u.fullName}`}
                        onClick={() => setConfirmAction({ kind: 'delete-user', id: u.id, label: u.fullName })}
                        className="grid size-11 shrink-0 place-items-center rounded-full border border-error/40 text-error hover:bg-error/10"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop table (>= 768px) */}
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-surface shadow-card md:block">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-border bg-app-bg text-xs uppercase text-text-muted">
                <tr>
                  <th className="px-4 py-3">Jina</th>
                  <th className="px-4 py-3">Simu / Email</th>
                  <th className="px-4 py-3">Maelezo</th>
                  <th className="px-4 py-3">Hali</th>
                  <th className="px-4 py-3 text-right">Hatua</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {!filteredUsers.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-text-muted">Hakuna watumiaji kwenye kichujio hiki.</td></tr>}
                {pagedUsers.items.map(u => {
                  const vendor = u.vendors?.[0];
                  const deliveryProf = u.deliveryAgentProfile;
                  const refProf = u.referralProfile;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-bold text-text">{u.fullName}{vendor ? <span className="block text-xs font-normal text-text-muted">{vendor.name}</span> : null}</td>
                      <td className="px-4 py-3 text-xs text-text-muted">{u.phone}<br />{u.email ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-text-secondary">
                        {u.role === 'VENDOR' && vendor ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Eneo la ${vendor.name}`}
                              value={vendor.zoneId}
                              onChange={e => void act(() => api.updateVendor(vendor.id, { zoneId: e.target.value }), `${vendor.name} imehamishiwa eneo jipya.`)}
                              className="min-h-11 rounded-lg border border-border bg-app-bg px-2 text-xs text-text"
                            >
                              {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                            </select>
                            <button
                              type="button"
                              onClick={() => void act(() => api.updateVendor(vendor.id, { isOpen: !vendor.isOpen }), `${vendor.name}: ${vendor.isOpen ? 'Imefungwa' : 'Wazi'}`)}
                              className="min-h-11 rounded-full border border-border bg-tint px-2.5 text-[11px] font-bold text-brand-primary"
                            >
                              {vendor.isOpen ? 'WAZI' : 'IMEFUNGWA'}
                            </button>
                          </div>
                        ) : u.role === 'DELIVERY_AGENT' && deliveryProf ? (
                          <span>{deliveryProf.vehicleType} · {deliveryProf.isAvailable ? 'Tayari' : 'Hayupo'} · {u._count.deliveries} safari</span>
                        ) : u.role === 'REFERRAL_AGENT' && refProf ? (
                          <span className="font-bold text-brand-primary">Code: {refProf.code} · {refProf.isApproved ? 'Imeidhinishwa' : 'Inasubiri'}</span>
                        ) : (
                          <span>{u._count.customerOrders} oda</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><StatusPill status={u.isActive ? 'AVAILABLE' : 'SUSPENDED'} /></td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {refProf && (
                            <button
                              type="button"
                              onClick={() => void act(() => api.setAgentApproval(refProf.id, !refProf.isApproved), `${refProf.code} imesasishwa.`)}
                              className={`min-h-11 rounded-full px-3 text-xs font-bold ${refProf.isApproved ? 'border border-border text-text-secondary' : 'bg-brand-green text-surface'}`}
                            >
                              {refProf.isApproved ? 'Sitisha Code' : 'Idhinisha'}
                            </button>
                          )}
                          {(isSuper || u.role !== 'SUPER_ADMIN') && (
                            <button
                              type="button"
                              onClick={() => { setEditingUser(u); setShowAddUser(false); }}
                              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-brand-primary hover:bg-tint"
                            >
                              <Pencil size={13} /> Hariri
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!isSuper && u.role === 'SUPER_ADMIN'}
                            onClick={() => void act(() => api.setUserStatus(u.id, !u.isActive), `${u.fullName} imesasishwa.`)}
                            className={`min-h-11 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${u.isActive ? 'border border-error/40 text-error' : 'bg-brand-green text-surface'}`}
                          >
                            {u.isActive ? 'Suspend' : 'Kubali'}
                          </button>
                          {(isSuper || u.role !== 'SUPER_ADMIN') && (
                            <button
                              type="button"
                              aria-label={`Futa ${u.fullName}`}
                              onClick={() => setConfirmAction({ kind: 'delete-user', id: u.id, label: u.fullName })}
                              className="grid size-11 place-items-center rounded-full border border-error/40 text-error hover:bg-error/10"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={pagedUsers.page}
            totalPages={pagedUsers.totalPages}
            totalItems={filteredUsers.length}
            pageSize={PAGE_SIZE}
            onPageChange={setUserPage}
          />
        </div>
      )}

      {/* 4. MALIPO */}
      {section === 'payments' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="flex items-center gap-2">
              <CreditCard size={18} className="text-brand-primary" />
              <div>
                <h2 className="font-display text-sm font-extrabold text-text">Malipo (Mobile Money &amp; COD)</h2>
                <p className="text-xs text-text-muted">Thibitisha, linganisha rejeleo la malipo, au rudisha (refund).</p>
              </div>
            </div>
            <span className="text-xs font-bold text-brand-green">
              Jumla ya PAID: {tzs(payments.filter(p => p.paymentStatus === 'PAID').reduce((s, p) => s + p.totalTzs, 0))}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-3">
              <Search size={14} className="text-text-muted" aria-hidden="true" />
              <input
                type="search"
                value={paymentSearch}
                onChange={e => { setPaymentSearch(e.target.value); setPaymentPage(1); }}
                placeholder="Tafuta oda, mteja, rejeleo…"
                aria-label="Tafuta malipo"
                className="min-h-11 w-48 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
              />
            </div>
            <select
              aria-label="Chuja hali ya malipo"
              value={paymentFilter}
              onChange={e => { setPaymentFilter(e.target.value as 'ALL' | 'UNPAID' | 'PENDING_CONFIRMATION' | 'PAID' | 'REFUNDED'); setPaymentPage(1); }}
              className="min-h-11 rounded-full border border-border bg-surface px-3 text-xs font-bold text-text"
            >
              <option value="ALL">Hali zote</option>
              <option value="UNPAID">UNPAID</option>
              <option value="PENDING_CONFIRMATION">PENDING_CONFIRMATION</option>
              <option value="PAID">PAID</option>
              <option value="REFUNDED">REFUNDED</option>
            </select>
          </div>

          {!filteredPayments.length ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-text-muted shadow-card">Hakuna malipo yanayolingana.</div>
          ) : pagedPayments.items.map(p => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-brand-primary">{p.orderRef}</span>
                  <StatusPill status={p.paymentStatus} />
                  <span className="rounded-full bg-tint px-2.5 py-0.5 text-[11px] font-bold text-brand-primary">{p.paymentMethod}</span>
                </div>
                <p className="text-sm font-bold text-text">{tzs(p.totalTzs)} — {p.customer.fullName} ({p.vendor.name})</p>
                <p className="text-xs text-text-muted">Rejeleo: {p.paymentRef ?? 'Hakuna'} · COD: {p.codConfirmed ? 'Imethibitishwa' : 'Hapana'} · {fmtDate(p.createdAt)}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={payRef[p.id] ?? p.paymentRef ?? ''}
                  onChange={e => setPayRef(prev => ({ ...prev, [p.id]: e.target.value }))}
                  placeholder="Rejeleo / M-Pesa ref"
                  className="min-h-11 w-40 rounded-full border border-border bg-app-bg px-3 text-xs text-text"
                />
                {p.paymentStatus !== 'PAID' && (
                  <button
                    type="button"
                    onClick={() => void act(() => api.updatePayment(p.id, { paymentStatus: 'PAID', paymentRef: payRef[p.id] || p.paymentRef || undefined, codConfirmed: p.paymentMethod === 'CASH_ON_DELIVERY' ? true : p.codConfirmed }), `${p.orderRef}: Malipo yamethibitishwa.`)}
                    className="min-h-11 rounded-full bg-brand-green px-3 text-xs font-bold text-surface"
                  >
                    Thibitisha
                  </button>
                )}
                {p.paymentStatus === 'UNPAID' && (
                  <button
                    type="button"
                    onClick={() => void act(() => api.updatePayment(p.id, { paymentStatus: 'PENDING_CONFIRMATION', paymentRef: payRef[p.id] || undefined }), `${p.orderRef}: Inasubiri ulinganisho.`)}
                    className="min-h-11 rounded-full bg-brand-gold px-3 text-xs font-bold text-text"
                  >
                    Linganisha
                  </button>
                )}
                {p.paymentStatus === 'PAID' && (
                  <button
                    type="button"
                    onClick={() => void act(() => api.updatePayment(p.id, { paymentStatus: 'REFUNDED', paymentRef: payRef[p.id] || p.paymentRef || undefined }), `${p.orderRef}: Imerudishwa (Refund).`)}
                    className="min-h-11 rounded-full border border-error/40 px-3 text-xs font-bold text-error"
                  >
                    Refund
                  </button>
                )}
              </div>
            </div>
          ))}
          <PaginationControls
            page={pagedPayments.page}
            totalPages={pagedPayments.totalPages}
            totalItems={filteredPayments.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPaymentPage}
          />
        </div>
      )}

      {/* 5. COMMISSIONS & PAYOUTS */}
      {section === 'referrals' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <KpiCard label="PENDING (siku 7)" value={tzs(agentsData?.summary.totalPendingTzs ?? 0)} icon={<Clock3 size={20} />} accent="gold" />
            <KpiCard label="AVAILABLE" value={tzs(agentsData?.summary.totalAvailableTzs ?? 0)} icon={<Wallet size={20} />} accent="green" />
            <KpiCard label="PAID" value={tzs(agentsData?.summary.totalPaidTzs ?? 0)} icon={<CheckCircle2 size={20} />} accent="teal" />
            <div className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-4 shadow-card">
              <p className="text-xs text-text-muted">Mawakala: <strong className="text-text">{agentsData?.summary.approvedAgents ?? 0}</strong> Hai / {agentsData?.summary.pendingAgents ?? 0} Pending</p>
              <button type="button" onClick={() => void act(() => api.matureCommissions(), 'Kamisheni zilizofika siku 7 zimehamia AVAILABLE.')} className="mt-2 min-h-11 rounded-full bg-brand-primary text-xs font-bold text-surface">Kamilisha Siku 7</button>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-text">Mawakala ({filteredAgents.length})</h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-full border border-border bg-app-bg px-3">
                  <Search size={14} className="text-text-muted" aria-hidden="true" />
                  <input
                    type="search"
                    value={agentSearch}
                    onChange={e => { setAgentSearch(e.target.value); setAgentPage(1); }}
                    placeholder="Tafuta wakala au code…"
                    aria-label="Tafuta mawakala"
                    className="min-h-11 w-40 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Chuja hali ya wakala"
                  value={agentFilter}
                  onChange={e => { setAgentFilter(e.target.value as 'ALL' | 'APPROVED' | 'PENDING'); setAgentPage(1); }}
                  className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-text"
                >
                  <option value="ALL">Wote</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="PENDING">PENDING</option>
                </select>
              </div>
            </div>

            {/* Mobile cards (< 768px) */}
            <div className="space-y-2.5 md:hidden">
              {!filteredAgents.length ? (
                <p className="py-4 text-center text-xs text-text-muted">Hakuna mawakala wanaolingana.</p>
              ) : pagedAgents.items.map(a => (
                <article key={a.id} className="space-y-2 rounded-xl border border-border bg-app-bg/60 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-text">{a.user.fullName}</p>
                      <p className="font-black text-brand-primary">{a.code}</p>
                    </div>
                    <StatusPill status={a.isApproved ? 'APPROVED' : 'PENDING'} />
                  </div>
                  <div className="flex items-center justify-between text-text-secondary">
                    <span>Rufaa: <strong className="text-text">{a.referredCount}</strong></span>
                    <span className="font-bold text-brand-green">{tzs(a.availableTzs)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void act(() => api.setAgentApproval(a.id, !a.isApproved), `${a.code} imesasishwa.`)}
                    className={`min-h-11 w-full rounded-full px-3 text-xs font-bold ${a.isApproved ? 'border border-error/40 bg-surface text-error' : 'bg-brand-green text-surface'}`}
                  >
                    {a.isApproved ? 'Sitisha' : 'Idhinisha'}
                  </button>
                </article>
              ))}
            </div>

            {/* Desktop table (>= 768px) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-text-muted"><tr><th className="py-2">Wakala</th><th className="py-2">Code</th><th className="py-2">Rufaa</th><th className="py-2">AVAILABLE</th><th className="py-2">Hali</th><th className="py-2 text-right">Hatua</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {!filteredAgents.length && <tr><td colSpan={6} className="py-5 text-center text-xs text-text-muted">Hakuna mawakala wanaolingana.</td></tr>}
                  {pagedAgents.items.map(a => (
                    <tr key={a.id}>
                      <td className="py-2.5 font-bold text-text">{a.user.fullName}</td>
                      <td className="py-2.5 font-black text-brand-primary">{a.code}</td>
                      <td className="py-2.5">{a.referredCount}</td>
                      <td className="py-2.5 font-bold text-brand-green">{tzs(a.availableTzs)}</td>
                      <td className="py-2.5"><StatusPill status={a.isApproved ? 'APPROVED' : 'PENDING'} /></td>
                      <td className="py-2.5 text-right">
                        <button type="button" onClick={() => void act(() => api.setAgentApproval(a.id, !a.isApproved), `${a.code} imesasishwa.`)} className={`min-h-11 rounded-full px-3 text-xs font-bold ${a.isApproved ? 'border border-error/40 text-error' : 'bg-brand-green text-surface'}`}>
                          {a.isApproved ? 'Sitisha' : 'Idhinisha'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={pagedAgents.page}
              totalPages={pagedAgents.totalPages}
              totalItems={filteredAgents.length}
              pageSize={PAGE_SIZE}
              onPageChange={setAgentPage}
            />
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <h3 className="text-sm font-bold text-text">Maombi ya Malipo (Payouts)</h3>
            {!payouts.length && <p className="text-xs text-text-muted">Hakuna maombi ya payout bado.</p>}
            {payouts.map(p => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2.5 last:border-0">
                <div><p className="text-sm font-bold text-text">{tzs(p.amountTzs)} — {p.agent.fullName} ({p.agentCode})</p><p className="text-xs text-text-muted">{p.paymentNetwork} · {p.paymentPhone}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={p.status} />
                  {p.status === 'REQUESTED' && <button type="button" onClick={() => void act(() => api.updatePayout(p.id, 'APPROVED'), 'Payout imeidhinishwa.')} className="min-h-11 rounded-full bg-brand-primary px-3 text-xs font-bold text-surface">Kubali</button>}
                  {p.status === 'APPROVED' && (
                    <>
                      <input value={paidNote[p.id] ?? ''} onChange={e => setPaidNote(n => ({ ...n, [p.id]: e.target.value }))} placeholder="Rejeleo" className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs text-text" />
                      <button type="button" onClick={() => void act(() => api.updatePayout(p.id, 'PAID', paidNote[p.id]), 'Imewekwa PAID.')} className="min-h-11 rounded-full bg-brand-green px-3 text-xs font-bold text-surface">Weka PAID</button>
                    </>
                  )}
                  {(p.status === 'REQUESTED' || p.status === 'APPROVED') && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ kind: 'reject-payout', id: p.id, label: `${tzs(p.amountTzs)} (${p.agent.fullName})` })}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-error/40 px-3 text-xs font-bold text-error hover:bg-error/10"
                    >
                      <XCircle size={13} /> Kataa
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-text">Commission Ledger ({filteredCommissions.length})</h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-full border border-border bg-app-bg px-3">
                  <Search size={14} className="text-text-muted" aria-hidden="true" />
                  <input
                    type="search"
                    value={commSearch}
                    onChange={e => { setCommSearch(e.target.value); setCommPage(1); }}
                    placeholder="Tafuta oda au code…"
                    aria-label="Tafuta kamisheni"
                    className="min-h-11 w-36 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Chuja hali ya kamisheni"
                  value={commFilter}
                  onChange={e => { setCommFilter(e.target.value as 'ALL' | 'PENDING' | 'AVAILABLE' | 'PAID' | 'VOIDED'); setCommPage(1); }}
                  className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-text"
                >
                  <option value="ALL">Hali zote</option>
                  <option value="PENDING">PENDING</option>
                  <option value="AVAILABLE">AVAILABLE</option>
                  <option value="PAID">PAID</option>
                  <option value="VOIDED">VOIDED</option>
                </select>
                <button type="button" onClick={exportCommissionsCsv} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary"><Download size={13} /> CSV</button>
              </div>
            </div>
            {!filteredCommissions.length && <p className="py-3 text-xs text-text-muted">Hakuna kamisheni zinazolingana.</p>}
            {pagedCommissions.items.map(c => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-xs last:border-0">
                <div><p className="font-bold text-text">{c.orderRef} · {c.agentCode} · {tzs(c.amountTzs)}</p><p className="text-text-muted">{c.ratePercent}% ya {tzs(c.baseAmountTzs)}{c.voidReason ? ` · Sababu: ${c.voidReason}` : ''}</p></div>
                <div className="flex items-center gap-2">
                  <StatusPill status={c.status} />
                  {c.status !== 'VOIDED' && c.status !== 'PAID' && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ kind: 'void-commission', id: c.id, label: `${c.orderRef} (${tzs(c.amountTzs)})` })}
                      className="min-h-11 rounded-full border border-error/40 px-2.5 font-bold text-error hover:bg-error/10"
                    >
                      Futa (VOIDED)
                    </button>
                  )}
                </div>
              </div>
            ))}
            <PaginationControls
              page={pagedCommissions.page}
              totalPages={pagedCommissions.totalPages}
              totalItems={filteredCommissions.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCommPage}
            />
          </div>
        </div>
      )}

      {/* 6. MATANGAZO, MSAADA & UFUATILIAJI WA UVUJAJI */}
      {section === 'alerts' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card md:col-span-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-text">
              <Megaphone size={16} className="text-brand-primary" /> Matangazo (Announcements)
            </h3>
            <form onSubmit={addAnnouncement} className="grid gap-2.5 sm:grid-cols-3">
              <input name="title" required minLength={2} placeholder="Kichwa cha tangazo" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm text-text sm:col-span-2" />
              <select name="targetRole" className="min-h-11 rounded-xl border border-border bg-app-bg px-3 text-sm font-semibold text-text">
                <option value="ALL">Wote (ALL)</option>
                <option value="CUSTOMER">Wateja (CUSTOMER)</option>
                <option value="VENDOR">Vendors</option>
                <option value="DELIVERY_AGENT">Delivery Agents</option>
                <option value="REFERRAL_AGENT">Referral Agents</option>
                <option value="ADMIN">Admins</option>
                {isSuper && <option value="SUPER_ADMIN">Super Admins</option>}
              </select>
              <textarea name="message" required minLength={2} rows={2} placeholder="Ujumbe wa tangazo…" className="rounded-xl border border-border bg-app-bg p-3 text-sm text-text sm:col-span-2" />
              <button type="submit" className="min-h-11 self-end rounded-full bg-brand-primary px-5 text-xs font-bold text-surface hover:bg-brand-green">
                Chapisha Tangazo
              </button>
            </form>

            {editingAnnouncement && (
              <form onSubmit={saveEditAnnouncement} className="space-y-2 rounded-xl border border-brand-accent/40 bg-app-bg p-3">
                <div className="flex items-center justify-between text-xs font-bold text-text">
                  <span>Hariri Tangazo</span>
                  <button type="button" onClick={() => setEditingAnnouncement(null)} className="text-text-muted underline">Funga</button>
                </div>
                <input name="title" required minLength={2} defaultValue={editingAnnouncement.title} className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
                <textarea name="message" required minLength={2} rows={2} defaultValue={editingAnnouncement.message} className="w-full rounded-xl border border-border bg-surface p-3 text-sm text-text" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingAnnouncement(null)} className="min-h-11 rounded-full border border-border px-4 text-xs font-bold text-text-secondary">Ghairi</button>
                  <button type="submit" className="min-h-11 rounded-full bg-brand-green px-4 text-xs font-bold text-surface">Hifadhi</button>
                </div>
              </form>
            )}

            <div className="divide-y divide-border">
              {!announcements.length ? (
                <p className="py-2 text-xs text-text-muted">Hakuna matangazo yaliyochapishwa bado.</p>
              ) : announcements.map(an => (
                <div key={an.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-text">{an.title}</span>
                      <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand-primary">{an.targetRole}</span>
                      <StatusPill status={an.status === 'ACTIVE' ? 'AVAILABLE' : 'SUSPENDED'} />
                    </div>
                    <p className="text-text-secondary">{an.message}</p>
                    <p className="text-[11px] text-text-muted">{fmtDate(an.createdAt)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingAnnouncement(an)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 font-bold text-brand-primary hover:bg-tint"
                    >
                      <Pencil size={13} /> Hariri
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextStatus: 'ACTIVE' | 'ARCHIVED' = an.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
                        setAnnouncements(prev => prev.map(x => (x.id === an.id ? { ...x, status: nextStatus } : x)));
                        void act(() => api.updateAnnouncement(an.id, { status: nextStatus }), 'Hali ya tangazo imesasishwa.');
                      }}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 font-bold text-text-secondary"
                    >
                      <Archive size={13} /> {an.status === 'ACTIVE' ? 'Hifadhi' : 'Washa'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Futa tangazo ${an.title}`}
                      onClick={() => setConfirmAction({ kind: 'delete-announcement', id: an.id, label: an.title })}
                      className="grid size-11 place-items-center rounded-full border border-error/40 text-error hover:bg-error/10"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <h3 className="flex items-center gap-2 text-sm font-bold text-text"><AlertTriangle size={16} className="text-brand-gold" /> Oda Zilizochelewa</h3>
            {[...(alerts?.delayedPending ?? []), ...(alerts?.delayedReady ?? []), ...(alerts?.delayedTransit ?? [])].length === 0
              ? <p className="text-xs text-text-muted">Hakuna oda zilizochelewa.</p>
              : [...(alerts?.delayedPending ?? []), ...(alerts?.delayedReady ?? []), ...(alerts?.delayedTransit ?? [])].map(o => (
                <p key={o.id} className="rounded-xl bg-brand-gold/25 px-3 py-2 text-xs font-bold text-text">{o.orderRef} · {o.vendor.name} · {o.status} ({o.minutesOld} dk)</p>
              ))}
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <h3 className="flex items-center gap-2 text-sm font-bold text-text"><ShieldAlert size={16} className="text-error" /> Tahadhari za Uvujaji (Leakage)</h3>
            {!alerts?.leakageAlerts.length ? <p className="text-xs text-text-muted">Hakuna jaribio la kuvujisha namba.</p> : alerts.leakageAlerts.map(a => (
              <div key={a.id} className="space-y-2 rounded-xl border border-error/30 bg-error/10 p-3 text-xs">
                <div><p className="font-bold text-error">{a.source} · {a.matchedPattern}</p><p className="text-text-secondary">{a.snippet}</p></div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => void act(() => api.leakageAction(a.id, 'WARN'), 'Onyo limerekodiwa.')} className="min-h-11 rounded-full bg-brand-gold px-2.5 text-[11px] font-bold text-text">Onyo</button>
                  <button type="button" onClick={() => void act(() => api.leakageAction(a.id, 'DOWNRANK'), 'Imepunguzwa kwenye orodha.')} className="min-h-11 rounded-full bg-brand-accent px-2.5 text-[11px] font-bold text-surface">Punguza</button>
                  <button type="button" onClick={() => void act(() => api.leakageAction(a.id, 'SUSPEND'), 'Akaunti imesimamishwa.')} className="min-h-11 rounded-full bg-error px-2.5 text-[11px] font-bold text-surface">Simamisha</button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card md:col-span-2">
            <h3 className="text-sm font-bold text-text">Tiketi za Msaada &amp; Ripoti za Delivery</h3>
            {!tickets.length ? <p className="text-xs text-text-muted">Hakuna tiketi kwa sasa.</p> : tickets.map(t => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2.5 text-xs last:border-0">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-bold text-text">
                    <span>{t.category} ({t.reporterRole})</span>
                    {t.category === 'ROLE_REQUEST' && (
                      <span className="rounded-full bg-brand-gold/30 px-2 py-0.5 text-[10px] font-bold text-text">Ombi la Akaunti</span>
                    )}
                  </p>
                  <p className="text-text-muted">{t.message} · {fmtDate(t.createdAt)}{t.resolutionNote ? ` · Jibu: ${t.resolutionNote}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {t.category === 'ROLE_REQUEST' && onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('users')}
                      className="min-h-11 rounded-full bg-brand-primary px-3 font-bold text-surface"
                    >
                      Fungua Watumiaji
                    </button>
                  )}
                  <StatusPill status={t.status} />
                  {t.status !== 'RESOLVED' ? (
                    <>
                      <input
                        value={ticketNote[t.id] ?? ''}
                        onChange={e => setTicketNote(p => ({ ...p, [t.id]: e.target.value }))}
                        placeholder="Jibu / hatua"
                        className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs text-text"
                      />
                      <button type="button" onClick={() => void act(() => api.resolveTicket(t.id, 'RESOLVED', ticketNote[t.id] || 'Imetatuliwa'), 'Tiketi imetatuliwa.')} className="min-h-11 rounded-full bg-brand-green px-3 font-bold text-surface">Tatua</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => void act(() => api.resolveTicket(t.id, 'OPEN'), 'Tiketi imefunguliwa tena.')} className="min-h-11 rounded-full border border-border px-3 font-bold text-text-secondary">Fungua</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. RIPOTI & KAMPASI/MAENEO */}
      {section === 'zones' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <span className="mr-2 text-xs font-bold text-text">Pakua Ripoti (CSV):</span>
            <button type="button" onClick={exportPlatformCsv} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary"><Download size={14} /> Mauzo &amp; Oda</button>
            <button type="button" onClick={exportCommissionsCsv} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary"><Download size={14} /> Kamisheni</button>
            <button type="button" onClick={exportVendorsCsv} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary"><Download size={14} /> Vendors</button>
          </div>

          <form onSubmit={addZone} className="flex flex-wrap gap-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
            <input name="name" required placeholder="Jina la kampasi/eneo" className="min-h-11 flex-1 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
            <input name="fee" type="number" min={0} required placeholder="Ada (TZS)" className="min-h-11 w-36 rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
            <button type="submit" className="min-h-11 rounded-xl bg-brand-primary px-4 text-sm font-bold text-surface">Ongeza Eneo</button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {zones.map(z => (
              <div key={z.id} className="space-y-2.5 rounded-2xl border border-border bg-surface p-4 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-text"><MapPin size={15} className="text-brand-accent" />{z.name}</p>
                  <StatusPill status={z.isActive ? 'AVAILABLE' : 'SUSPENDED'} />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    aria-label={`Ada ya ${z.name}`}
                    value={zoneFeeEdit[z.id] ?? String(z.deliveryFeeTzs)}
                    onChange={e => setZoneFeeEdit(p => ({ ...p, [z.id]: e.target.value }))}
                    className="min-h-11 w-28 rounded-lg border border-border bg-app-bg px-2 text-xs font-bold text-text"
                  />
                  <button
                    type="button"
                    onClick={() => void act(() => api.updateZone(z.id, { deliveryFeeTzs: Number(zoneFeeEdit[z.id] ?? z.deliveryFeeTzs) }), `Ada ya ${z.name} imesasishwa.`)}
                    className="min-h-11 rounded-full bg-brand-primary px-3 text-[11px] font-bold text-surface"
                  >
                    Hifadhi
                  </button>
                  <button
                    type="button"
                    onClick={() => void act(() => api.updateZone(z.id, { isActive: !z.isActive }), `${z.name} imesasishwa.`)}
                    className="min-h-11 rounded-full border border-border px-2.5 text-[11px] font-bold text-text-secondary"
                  >
                    {z.isActive ? 'Zima' : 'Washa'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Futa ${z.name}`}
                    onClick={() => setConfirmAction({ kind: 'delete-zone', id: z.id, label: z.name })}
                    className="grid size-11 shrink-0 place-items-center rounded-full border border-error/40 text-error hover:bg-error/10"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 8. MIPANGILIO & AUDIT LOGS (ADMIN & SUPER_ADMIN) */}
      {section === 'settings' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={saveSettings} className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h3 className="text-base font-bold text-text">Mipangilio ya Mfumo</h3>
            {settings && [
              ['firstOrderCommissionPct', 'Kamisheni Oda ya Kwanza (%)', settings.firstOrderCommissionPct],
              ['repeatOrderCommissionPct', 'Kamisheni Marudio (%)', settings.repeatOrderCommissionPct],
              ['commissionMaturityDays', 'Siku za Kusubiri (Maturity)', settings.commissionMaturityDays],
              ['repeatWindowDays', 'Dirisha la Marudio (Siku)', settings.repeatWindowDays],
              ['orderAcceptTimeoutSec', 'Muda wa Kukubali Oda (Sekunde)', settings.orderAcceptTimeoutSec],
            ].map(([name, label, def]) => (
              <label key={String(name)} className="flex items-center justify-between gap-3 text-xs font-semibold text-text-muted">
                <span>{String(label)}</span>
                <input name={String(name)} type="number" defaultValue={Number(def)} className="min-h-11 w-24 rounded-lg border border-border bg-app-bg px-2 text-right font-bold text-text" />
              </label>
            ))}
            <button type="submit" className="min-h-11 w-full rounded-full bg-brand-primary text-sm font-bold text-surface">Hifadhi Mipangilio</button>
          </form>

          {isSuper && (
            <>
              <form onSubmit={addAdmin} className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
                <h3 className="flex items-center gap-2 text-base font-bold text-text"><UserPlus size={18} className="text-brand-primary" /> Ongeza Admin Mpya</h3>
                <input name="fullName" required placeholder="Jina kamili" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="phone" required placeholder="+255XXXXXXXXX" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <input name="email" type="email" required placeholder="admin2@oda.example" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <PasswordInput name="password" required minLength={8} placeholder="Nenosiri" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
                <select name="role" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text"><option value="ADMIN">ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></select>
                <button type="submit" className="min-h-11 w-full rounded-full bg-brand-green text-sm font-bold text-surface">Unda Admin</button>
              </form>

              <div className="space-y-2 rounded-2xl border border-border bg-surface p-5 shadow-card lg:col-span-2">
                <h3 className="text-base font-bold text-text">Usimamizi wa Admins</h3>
                <div className="divide-y divide-border text-sm">
                  {!admins.length && <p className="py-2 text-xs text-text-muted">Hakuna admins waliopatikana.</p>}
                  {admins.map(a => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-bold text-text">{a.fullName} <span className="text-xs font-normal text-text-muted">({a.email ?? a.phone})</span></p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Role ya ${a.fullName}`}
                          value={a.role}
                          onChange={e => void act(() => api.changeRole(a.id, e.target.value as UserRole), `Role ya ${a.fullName} imebadilishwa.`)}
                          className="min-h-11 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-text"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ kind: 'remove-admin', id: a.id, label: a.fullName })}
                          className="inline-flex min-h-11 items-center gap-1 rounded-full border border-error/40 px-3 text-xs font-bold text-error hover:bg-error/10"
                        >
                          <Trash2 size={13} /> Ondoa
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-5 shadow-card lg:col-span-2">
            <h3 className="text-base font-bold text-text">Audit Logs</h3>
            <div className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
              {!logs.length ? <p className="text-text-muted">Hakuna matukio bado.</p> : logs.map(l => (
                <div key={l.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-1.5">
                  <span className="font-bold text-text">{l.action} · {l.targetType} <span className="font-normal text-text-muted">({l.details ?? '—'})</span></span>
                  <span className="text-text-muted">{l.actorRole} · {fmtDate(l.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmAction && (
        <ConfirmReasonDialog
          title={
            confirmAction.kind === 'cancel-order' ? `Ghairi Oda ${confirmAction.label}`
              : confirmAction.kind === 'reject-payout' ? `Kataa Payout ${confirmAction.label}`
                : confirmAction.kind === 'void-commission' ? `Futa Kamisheni ${confirmAction.label}`
                  : confirmAction.kind === 'delete-user' ? `Futa Mtumiaji ${confirmAction.label}`
                    : confirmAction.kind === 'delete-zone' ? `Futa Eneo ${confirmAction.label}`
                      : confirmAction.kind === 'delete-announcement' ? `Futa Tangazo ${confirmAction.label}`
                        : `Ondoa Admin ${confirmAction.label}`
          }
          description={
            confirmAction.kind === 'cancel-order' ? 'Oda hii itaghairiwa na mteja/vendor wataarifiwa.'
              : confirmAction.kind === 'reject-payout' ? 'Fedha zitarudishwa kwenye salio la AVAILABLE la wakala.'
                : confirmAction.kind === 'void-commission' ? 'Kamisheni hii itawekwa VOIDED na haitalipwa.'
                  : confirmAction.kind === 'delete-user' ? 'Ikiwa mtumiaji ana historia ya oda/kamisheni, akaunti yake itazimwa badala ya kufutwa.'
                    : confirmAction.kind === 'delete-zone' ? 'Eneo litaondolewa kabisa iwapo halina migahawa au oda zinazolitumia.'
                      : confirmAction.kind === 'delete-announcement' ? 'Tangazo hili litaondolewa kabisa.'
                        : 'Admin huyu atapoteza ufikiaji wa Management Portal.'
          }
          confirmLabel={
            confirmAction.kind === 'cancel-order' ? 'Thibitisha Ghairi'
              : confirmAction.kind === 'reject-payout' ? 'Thibitisha Kataa'
                : confirmAction.kind === 'void-commission' ? 'Weka VOIDED'
                  : confirmAction.kind === 'delete-user' || confirmAction.kind === 'delete-zone' || confirmAction.kind === 'delete-announcement'
                    ? 'Thibitisha Futa'
                    : 'Thibitisha Ondoa'
          }
          reasonRequired={confirmAction.kind === 'cancel-order' || confirmAction.kind === 'reject-payout' || confirmAction.kind === 'void-commission'}
          busy={confirmBusy}
          onClose={() => setConfirmAction(null)}
          onConfirm={async reason => {
            setConfirmBusy(true);
            try {
              if (confirmAction.kind === 'cancel-order') {
                await act(() => api.updateOrderStatus(confirmAction.id, 'CANCELLED', reason), `${confirmAction.label} imeghairiwa.`);
              } else if (confirmAction.kind === 'reject-payout') {
                await act(() => api.updatePayout(confirmAction.id, 'REJECTED', reason), 'Payout imekataliwa.');
              } else if (confirmAction.kind === 'void-commission') {
                await act(() => api.voidCommission(confirmAction.id, reason), 'Kamisheni imewekwa VOIDED.');
              } else if (confirmAction.kind === 'delete-user') {
                await act(() => api.deleteUser(confirmAction.id), `${confirmAction.label} ameshughulikiwa.`);
              } else if (confirmAction.kind === 'delete-zone') {
                await act(() => api.deleteZone(confirmAction.id), `${confirmAction.label} limefutwa.`);
              } else if (confirmAction.kind === 'delete-announcement') {
                await act(() => api.deleteAnnouncement(confirmAction.id), 'Tangazo limefutwa.');
              } else {
                await act(() => api.removeAdmin(confirmAction.id), `${confirmAction.label} ameondolewa.`);
              }
              setConfirmAction(null);
            } finally {
              setConfirmBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}
