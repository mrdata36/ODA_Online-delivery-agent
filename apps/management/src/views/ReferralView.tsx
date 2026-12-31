import { ArrowUpRight, Copy, QrCode, Search, Share2, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AgentWalletHeader } from '../components/AgentWalletHeader';
import { EarningsDashboard } from '../components/EarningsDashboard';
import { PayoutPinModal } from '../components/PayoutPinModal';
import { fmtDate, PaginationControls, QrSvg, StatusPill, tzs } from '../components/Widgets';
import { useI18n } from '../i18n/LanguageContext';
import { api, type ReferralMeResponse, type User } from '../lib/api';

export function ReferralView({
  tab,
  notify,
  user,
  unreadCount = 0,
  onOpenNotifs,
  onNavigate,
}: {
  tab: string;
  notify: (msg: string) => void;
  user?: User;
  unreadCount?: number;
  onOpenNotifs?: () => void;
  onNavigate?: (tab: string) => void;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<ReferralMeResponse | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'ACTIVE' | 'CONVERTED'>('ALL');
  const [refPage, setRefPage] = useState(1);
  const REF_PAGE_SIZE = 10;
  const [amount, setAmount] = useState('');
  const [network, setNetwork] = useState('M-Pesa');
  const [phone, setPhone] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pendingPayoutSubmit, setPendingPayoutSubmit] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.referralMe();
      setData(res);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia taarifa za uwakala.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const profile = data?.profile;
  const stats = data?.stats ?? { referredCount: 0, activeCustomers: 0, completedOrders: 0, pendingTzs: 0, availableTzs: 0, paidTzs: 0 };
  const refLink = profile?.link ?? (profile ? `oda.app/r/${profile.code}` : '');
  const shareUrl = profile ? `https://wa.me/?text=${encodeURIComponent(`Agiza chakula kupitia ODA kwa msimbo ${profile.code}: https://${refLink}`)}` : '#';

  async function executePayout() {
    setError('');
    try {
      await api.referralPayout({ amountTzs: Math.floor(Number(amount)), paymentNetwork: network, paymentPhone: phone });
      notify('Ombi la payout limetumwa!');
      setAmount('');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma ombi la payout.');
    }
  }

  function requestPayout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPendingPayoutSubmit(true);
    setPinModalOpen(true);
  }

  const referrals = (data?.referrals ?? []).filter(r => {
    const matchFilter = filter === 'ALL' || r.status === filter;
    const matchQuery = !search.trim() || r.customerFirstName.toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchQuery;
  });
  const refTotalPages = Math.max(1, Math.ceil(referrals.length / REF_PAGE_SIZE));
  const safeRefPage = Math.max(1, Math.min(refPage, refTotalPages));
  const pagedReferrals = referrals.slice((safeRefPage - 1) * REF_PAGE_SIZE, safeRefPage * REF_PAGE_SIZE);

  const trend = [
    { label: 'J2', orders: 1, revenue: Math.round(stats.pendingTzs * 0.2) },
    { label: 'J3', orders: 2, revenue: Math.round(stats.pendingTzs * 0.4) },
    { label: 'J4', orders: 1, revenue: Math.round(stats.availableTzs * 0.5) },
    { label: 'J5', orders: 3, revenue: stats.availableTzs },
    { label: 'Alh', orders: 2, revenue: Math.round(stats.paidTzs * 0.6) },
    { label: 'Ijm', orders: 4, revenue: stats.paidTzs + stats.availableTzs },
    { label: 'Jms', orders: stats.completedOrders ?? 0, revenue: stats.availableTzs + stats.pendingTzs },
  ];

  if (data && !data.applied) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6 text-center">
        <Users className="mx-auto mb-3 text-brand-gold" size={36} />
        <h2 className="text-xl font-bold text-ink">{t('referral.applyNow')}</h2>
        <p className="mt-1 text-sm text-muted">5% · 7 days</p>
        <button type="button" onClick={() => void api.referralApply().then(() => { notify('Ombi limetumwa!'); return load(); })} className="mt-4 min-h-11 rounded-full bg-brand-orange px-6 text-sm font-bold text-surface">
          {t('referral.applyNow')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <div role="alert" className="rounded-xl border border-error/40 bg-error/5 px-4 py-2.5 text-sm text-error">{error}</div>}
      {profile && !profile.isApproved && (
        <div className="rounded-2xl border border-brand-gold/40 bg-brand-gold/20 px-4 py-3 text-sm font-semibold text-text">
          Ombi lako linasubiri idhini ya Admin. Msimbo <strong>{profile.code}</strong> haujaamilishwa bado.
        </div>
      )}

      {(tab === 'ref-overview' || !tab) && (
        <div className="space-y-5">
          <AgentWalletHeader
            userName={user?.fullName ?? 'Wakala'}
            avatarUrl={user?.avatarUrl}
            balanceLabel={t('wallet.balanceLabel')}
            availableTzs={stats.availableTzs}
            pendingTzs={stats.pendingTzs}
            codeBadge={profile?.code}
            unreadCount={unreadCount}
            onSupport={() => onNavigate?.('account')}
            onBell={onOpenNotifs}
            actions={[
              { id: 'payout', label: t('referral.requestPayout'), icon: <ArrowUpRight size={20} />, disabled: stats.availableTzs <= 0, onClick: () => { setPendingPayoutSubmit(false); setPinModalOpen(true); } },
              { id: 'share', label: t('referral.shareLink'), icon: <Share2 size={20} />, onClick: () => { if (shareUrl !== '#') window.open(shareUrl, '_blank', 'noopener,noreferrer'); } },
              { id: 'copy', label: t('referral.copyCode'), icon: <Copy size={20} />, onClick: () => { if (profile?.code) void navigator.clipboard.writeText(profile.code).catch(() => {}); notify('Msimbo umenakiliwa!'); } },
              { id: 'qr', label: 'QR Code', icon: <QrCode size={20} />, onClick: () => onNavigate?.('ref-link') },
            ]}
          />
          <EarningsDashboard
            title={t('earnings.title')}
            totalIncomeTzs={stats.availableTzs + stats.paidTzs + stats.pendingTzs}
            deltaText={`${t('status.AVAILABLE')}: ${tzs(stats.availableTzs)}`}
            totalCountLabel={t('ov.ref.kpi1')}
            totalCount={stats.referredCount}
            rateLabel={t('ov.ref.progressTitle')}
            ratePercent={stats.referredCount > 0 ? Math.round(((stats.completedOrders ?? 0) / stats.referredCount) * 100) : 0}
            series={trend.map(t => ({ label: t.label, value: t.revenue }))}
            activities={(data?.commissions ?? []).slice(0, 6).map(c => ({
              id: c.id,
              title: `Kamisheni ${c.orderRef}`,
              subtitle: `${c.ratePercent}% ya ${tzs(c.foodSubtotalTzs)}`,
              amountTzs: c.amountTzs,
              statusLabel: c.status,
              tone: c.status === 'PENDING' ? 'gold' : c.status === 'PAID' || c.status === 'AVAILABLE' ? 'green' : 'muted',
            }))}
          />
        </div>
      )}

      {tab === 'ref-link' && profile && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-border bg-surface p-5">
            <h3 className="text-lg font-bold text-ink">Link &amp; Msimbo Wangu</h3>
            <div className="rounded-2xl border border-border bg-app-bg p-4 text-center">
              <p className="text-xs font-semibold text-muted">Msimbo wa Rufaa</p>
              <p className="mt-1 font-display text-3xl font-extrabold tracking-widest text-brand-primary">{profile.code}</p>
              <p className="mt-1 text-sm text-brand-green">{refLink}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { void navigator.clipboard.writeText(`https://${refLink}`).catch(() => {}); notify('Link imenakiliwa!'); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-tint text-sm font-bold text-ink">
                <Copy size={16} /> Nakili
              </button>
              <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-orange text-sm font-bold text-surface">
                <Share2 size={16} /> WhatsApp
              </a>
            </div>
            <div className="rounded-xl border border-border bg-app-bg p-3 text-xs leading-relaxed text-muted">
              <p className="font-bold text-ink">Kanuni za Kamisheni</p>
              <p>• 5% ya food subtotal kwenye oda ya kwanza inayofika DELIVERED.</p>
              <p>• 2% kwa oda za kurudia ndani ya siku 30.</p>
              <p>• Dirisha la siku 7 la kusubiri kabla ya kuhamia AVAILABLE.</p>
            </div>
          </div>
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-surface p-6 text-center">
            <QrCode size={22} className="text-brand-gold" />
            <QrSvg value={`https://${refLink}`} className="size-48" />
            <p className="text-xs text-muted">Mteja akichanganua QR hii atajiunga kupitia msimbo wako.</p>
          </div>
        </div>
      )}

      {tab === 'ref-list' && (
        <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-ink">Wateja Ulioalika ({referrals.length})</h3>
            <div className="flex flex-wrap gap-2">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-app-bg px-3">
                <Search size={15} className="text-muted" />
                <input value={search} onChange={e => { setSearch(e.target.value); setRefPage(1); }} placeholder="Tafuta jina..." className="min-h-11 bg-transparent text-xs text-ink focus:outline-none" />
              </div>
              {(['ALL', 'PENDING', 'ACTIVE', 'CONVERTED'] as const).map(f => (
                <button key={f} type="button" onClick={() => { setFilter(f); setRefPage(1); }} className={`min-h-11 rounded-full px-3 text-xs font-bold ${filter === f ? 'bg-brand-orange text-surface' : 'border border-border text-muted'}`}>
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile cards (< 768px) */}
          <div className="space-y-2.5 md:hidden">
            {!referrals.length ? (
              <p className="py-6 text-center text-xs text-muted">Hakuna rufaa zinazolingana.</p>
            ) : pagedReferrals.map(r => (
              <article key={r.id} className="space-y-1.5 rounded-xl border border-border bg-app-bg/60 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{r.customerFirstName}</p>
                    <p className="text-muted">{fmtDate(r.signupDate)}</p>
                  </div>
                  <StatusPill status={r.status} />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-text-secondary">Oda: <strong className="text-ink">{r.orderCount}</strong></span>
                  <span className="font-bold text-brand-green">{tzs(r.commissionEarnedTzs)}</span>
                </div>
              </article>
            ))}
          </div>

          {/* Desktop table (>= 768px) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted">
                <tr><th className="py-2">Mteja</th><th className="py-2">Tarehe</th><th className="py-2">Oda</th><th className="py-2">Hali</th><th className="py-2 text-right">Kamisheni</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {!referrals.length ? <tr><td colSpan={5} className="py-6 text-center text-muted">Hakuna rufaa zinazolingana.</td></tr> : pagedReferrals.map(r => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-semibold text-ink">{r.customerFirstName}</td>
                    <td className="py-2.5 text-xs text-muted">{fmtDate(r.signupDate)}</td>
                    <td className="py-2.5">{r.orderCount}</td>
                    <td className="py-2.5"><StatusPill status={r.status} /></td>
                    <td className="py-2.5 text-right font-bold text-brand-green">{tzs(r.commissionEarnedTzs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={safeRefPage}
            totalPages={refTotalPages}
            totalItems={referrals.length}
            pageSize={REF_PAGE_SIZE}
            onPageChange={setRefPage}
          />
        </div>
      )}

      {tab === 'ref-wallet' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <form onSubmit={requestPayout} className="space-y-3 rounded-2xl border border-border bg-surface p-5">
              <h3 className="text-base font-bold text-ink">Omba Payout</h3>
              <p className="text-xs text-muted">Salio la AVAILABLE: <strong className="text-brand-green">{tzs(stats.availableTzs)}</strong></p>
              <input type="number" min={1} max={stats.availableTzs || 1} required value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              <div className="flex flex-wrap gap-2">
                {['M-Pesa', 'Airtel Money', 'Mixx by Yas'].map(n => (
                  <button key={n} type="button" onClick={() => setNetwork(n)} className={`min-h-11 rounded-full px-3 text-xs font-bold ${network === n ? 'bg-brand-green text-surface' : 'border border-border text-muted'}`}>{n}</button>
                ))}
              </div>
              <input type="tel" required value={phone} onChange={e => setPhone(e.target.value)} placeholder="+255707085680" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              <button type="submit" disabled={stats.availableTzs <= 0} className="min-h-11 w-full rounded-full bg-brand-orange text-sm font-bold text-surface disabled:opacity-40">
                Omba Payout
              </button>
            </form>

            <div className="space-y-2 rounded-2xl border border-border bg-surface p-5">
              <h3 className="text-base font-bold text-ink">Historia ya Payouts</h3>
              {!data?.payouts.length ? <p className="text-xs text-muted">Hakuna maombi bado.</p> : data.payouts.map(p => (
                <div key={p.id} className="flex items-center justify-between border-b border-border py-2 last:border-0">
                  <div><p className="text-sm font-bold text-ink">{tzs(p.amountTzs)}</p><p className="text-xs text-muted">{p.paymentNetwork} · {fmtDate(p.createdAt)}</p></div>
                  <StatusPill status={p.status} />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-surface p-5">
            <h3 className="text-base font-bold text-ink">Commission Ledger</h3>
            {!data?.commissions.length ? <p className="text-xs text-muted">Hakuna kamisheni bado.</p> : data.commissions.map(c => (
              <div key={c.id} className="flex items-start justify-between gap-2 border-b border-border py-2.5 last:border-0">
                <div>
                  <p className="text-sm font-bold text-ink">{c.orderRef} — {tzs(c.amountTzs)}</p>
                  <p className="text-xs text-muted">{c.ratePercent}% ya {tzs(c.foodSubtotalTzs)} · Tayari: {fmtDate(c.maturesAt)}</p>
                  {c.voidReason && <p className="text-xs text-error">Sababu: {c.voidReason}</p>}
                </div>
                <StatusPill status={c.status} />
              </div>
            ))}
          </div>
        </div>
      )}

      {pinModalOpen && (
        <PayoutPinModal
          userName={user?.fullName}
          avatarUrl={user?.avatarUrl}
          phone={user?.phone}
          hasPin={user?.hasPin ?? user?.hasPayoutPin}
          onVerified={() => {
            if (pendingPayoutSubmit) {
              setPendingPayoutSubmit(false);
              void executePayout();
            } else {
              onNavigate?.('ref-wallet');
            }
          }}
          onGoSettings={() => onNavigate?.('account')}
          onClose={() => {
            setPinModalOpen(false);
            setPendingPayoutSubmit(false);
          }}
        />
      )}
    </div>
  );
}
