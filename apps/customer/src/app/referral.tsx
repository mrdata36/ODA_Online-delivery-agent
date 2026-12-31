import { ArrowLeft, ArrowUpRight, BadgeCheck, Bell, Check, Clock3, Copy, Eye, EyeOff, FileText, Gift, Headphones, History, QrCode, Share2, UserRound, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, type ReferralMeData, type ReferralPayoutStatus } from '../lib/api';
import { AgentPinGate, isAgentPinUnlocked } from './agentPin';
import { markWalletUnlocked, SecurityUnlockModal } from './SecurityUnlockModal';
import { mobileNetworks, tzs, useCustomer, type MobileNetwork } from './state';
import { Empty, ErrorMessage, field, panel, primary, Skeleton, StatusPill } from './ui';

const avatarKey = 'oda-avatar';
const fmtDate = (iso: string) => new Intl.DateTimeFormat('sw-TZ', { dateStyle: 'medium', timeZone: 'Africa/Dar_es_Salaam' }).format(new Date(iso));

function readAvatar() {
  try { return localStorage.getItem(avatarKey) ?? ''; } catch { return ''; }
}

function toTzPhone(raw: string) {
  const digits = raw.replace(/\D/g, '').replace(/^255/, '').replace(/^0/, '');
  return /^[1-9][0-9]{8}$/.test(digits) ? `+255${digits}` : null;
}

const payoutTone: Record<ReferralPayoutStatus, 'neutral' | 'success' | 'error'> = {
  REQUESTED: 'neutral',
  APPROVED: 'success',
  PAID: 'success',
  REJECTED: 'error',
};

export function ReferralAgentPage() {
  const { user, authLoading, paymentDetails, showToast } = useCustomer();
  const navigate = useNavigate();
  const [data, setData] = useState<ReferralMeData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  const [unlocked, setUnlocked] = useState<boolean>(() => isAgentPinUnlocked(user?.id));
  const [hideBalance, setHideBalance] = useState(true);
  const [balanceUnlockOpen, setBalanceUnlockOpen] = useState(false);
  const [showRules, setShowRules] = useState(false);

  // Auto-re-hide balance after 60 seconds or when switching tabs.
  useEffect(() => {
    if (hideBalance) return;
    const timer = window.setTimeout(() => setHideBalance(true), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') setHideBalance(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hideBalance]);

  // Payout form state
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutNetwork, setPayoutNetwork] = useState<MobileNetwork>(paymentDetails.network);
  const [payoutPhone, setPayoutPhone] = useState(() => {
    const initial = paymentDetails.phone || (user?.phone?.startsWith('+255') ? user.phone : '');
    return initial.replace(/^\+?255/, '').replace(/^0/, '');
  });
  const [payoutError, setPayoutError] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutNotice, setPayoutNotice] = useState('');

  const avatar = readAvatar();

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const result = await api.referralsMe();
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia taarifa za uwakala.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) void loadData();
  }, [user, loadData]);

  const firstName = (user?.fullName ?? 'Wakala').split(' ')[0] ?? 'Wakala';
  const profile = data?.profile ?? null;
  const stats = data?.stats ?? { referredCount: 0, pendingTzs: 0, availableTzs: 0, paidTzs: 0 };
  const refLink = profile?.link ?? (profile ? `oda.app/r/${profile.code}` : '');
  const shareUrl = profile
    ? `https://wa.me/?text=${encodeURIComponent(`Agiza chakula kupitia ODA kwa kutumia msimbo wangu ${profile.code}: https://${refLink}`)}`
    : '#';

  async function apply() {
    setError('');
    setApplying(true);
    try {
      await api.referralsApply();
      showToast('Ombi lako la uwakala limetumwa!');
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma ombi.');
    } finally {
      setApplying(false);
    }
  }

  async function copyCode() {
    if (!profile?.code) return;
    try { await navigator.clipboard.writeText(profile.code); } catch { /* fallback */ }
    showToast(`Msimbo ${profile.code} umenakiliwa!`);
  }

  function openPayoutForm() {
    setPayoutError('');
    setPayoutAmount(String(stats.availableTzs));
    setShowPayoutForm(true);
  }

  async function submitPayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPayoutError('');
    const amountTzs = Math.floor(Number(payoutAmount));
    if (!Number.isFinite(amountTzs) || amountTzs <= 0) {
      setPayoutError('Weka kiasi sahihi cha malipo.');
      return;
    }
    if (amountTzs > stats.availableTzs) {
      setPayoutError('Kiasi kinazidi salio lako la AVAILABLE.');
      return;
    }
    const normalized = toTzPhone(payoutPhone);
    if (!normalized) {
      setPayoutError('Weka namba sahihi ya malipo, mfano 707 085 680.');
      return;
    }
    setPayoutBusy(true);
    try {
      await api.referralsRequestPayout({
        amountTzs,
        paymentNetwork: payoutNetwork,
        paymentPhone: normalized,
      });
      setShowPayoutForm(false);
      const msg = `Ombi la malipo (${tzs(amountTzs)}) limetumwa.`;
      setPayoutNotice(msg);
      showToast(msg);
      await loadData();
    } catch (cause) {
      setPayoutError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma ombi la malipo.');
    } finally {
      setPayoutBusy(false);
    }
  }

  if (profile?.isApproved && !unlocked) {
    return <AgentPinGate onUnlock={() => setUnlocked(true)} />;
  }

  return (
    <div className="min-h-screen bg-background pb-6">
      {/* Top Hero Header with /oda-bg1.png + dark teal overlay */}
      <section
        className="relative overflow-hidden rounded-b-[28px] bg-brand-secondary bg-cover bg-center px-5 pb-7 pt-5 text-surface"
        style={{ backgroundImage: "url('/oda-bg1.png')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-brand-secondary/90 to-brand-secondary/75" aria-hidden="true" />

        <div className="relative z-10 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link to="/wasifu" aria-label="Rudi kwenye Wasifu" className="grid size-9 shrink-0 place-items-center rounded-full bg-surface/15 text-surface hover:bg-surface/25">
                <ArrowLeft size={18} />
              </Link>
              <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-surface/20 ring-2 ring-warning">
                {avatar ? (
                  <img src={avatar} alt="" loading="lazy" decoding="async" className="aspect-square h-full w-full object-cover" />
                ) : (
                  <UserRound size={20} className="text-surface" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-surface/80">Karibu tena,</p>
                <p className="truncate text-sm font-extrabold text-surface">{user ? firstName : 'Wakala'}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => showToast('Msaada: WhatsApp +255618408568')}
                aria-label="Msaada"
                className="grid size-9 place-items-center rounded-full bg-surface text-brand-secondary shadow-sm"
              >
                <Headphones size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => showToast('Hakuna arifa mpya kwa sasa.')}
                aria-label="Arifa"
                className="relative grid size-9 place-items-center rounded-full bg-surface text-brand-secondary shadow-sm"
              >
                <Bell size={17} aria-hidden="true" />
                <span className="absolute right-2 top-2 size-2 rounded-full bg-brand-primary" aria-hidden="true" />
              </button>
            </div>
          </div>

          {profile?.isApproved ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-surface/80">Salio Lako (AVAILABLE)</p>
                  <span className="rounded-full bg-surface/15 px-2.5 py-0.5 text-xs font-bold text-surface">
                    {profile.code}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <p className="text-3xl font-black tracking-tight text-surface">
                    {hideBalance ? 'TZS ••••••' : tzs(stats.availableTzs)}
                  </p>
                  <button
                    type="button"
                    onClick={() => (hideBalance ? setBalanceUnlockOpen(true) : setHideBalance(true))}
                    aria-label={hideBalance ? 'Onyesha salio' : 'Ficha salio'}
                    className="grid size-9 place-items-center rounded-full bg-surface/15 text-surface hover:bg-surface/25"
                  >
                    {hideBalance ? <Eye size={18} aria-hidden="true" /> : <EyeOff size={18} aria-hidden="true" />}
                  </button>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/15 px-3 py-1 text-xs font-semibold text-surface/95">
                  <Clock3 size={13} className="text-warning" aria-hidden="true" />
                  PENDING: {hideBalance ? '••••' : tzs(stats.pendingTzs)} • siku 7
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1">
                <button
                  type="button"
                  disabled={stats.availableTzs <= 0}
                  onClick={openPayoutForm}
                  className="flex flex-col items-center gap-1.5 text-center disabled:opacity-50"
                >
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <ArrowUpRight size={22} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">Omba Malipo</span>
                </button>

                <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <Share2 size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">Share Link</span>
                </a>

                <button type="button" onClick={() => void copyCode()} className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <Copy size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">Copy Code</span>
                </button>

                <button type="button" onClick={() => navigate('/qr?tab=myqr')} className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <QrCode size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">QR Code</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-1 pb-2">
              <h1 className="text-2xl font-black tracking-tight text-surface">Wakala wa Rufaa</h1>
              <p className="text-sm text-surface/85">Alika wateja wapya vyuoni na mtaani, upate 5% ya oda ya kwanza.</p>
            </div>
          )}
        </div>
      </section>

      <div className="space-y-4 px-4 pt-4">
        {/* Promo / Rule Banner */}
        <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/20 text-brand-primary">
            <Gift size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-text">Kamisheni ya 5%</p>
            <p className="text-xs leading-snug text-muted">
              Pata 5% ya food subtotal kwenye oda ya kwanza inayofika DELIVERED
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRules(!showRules)}
            className="min-h-9 shrink-0 rounded-full bg-success px-3.5 text-xs font-bold text-surface"
          >
            {showRules ? 'Funga' : 'Maelezo'}
          </button>
        </div>

        {showRules && (
          <div className={`${panel} space-y-1.5 text-xs leading-relaxed text-muted`}>
            <p className="font-bold text-text">Sheria za Uwakala</p>
            <p>• Kamisheni ni 5% ya food subtotal (bila delivery fee) kwenye oda ya kwanza inayofika <strong>DELIVERED</strong>.</p>
            <p>• Salio hukaa <strong>PENDING</strong> kwa dirisha la siku 7 la refund/dispute kabla ya kuhamia <strong>AVAILABLE</strong>.</p>
            <p>• Ombi la malipo (Payout Request) linatumika kwa salio la <strong>AVAILABLE</strong> pekee.</p>
          </div>
        )}

        {authLoading || loading ? (
          <Skeleton label="Inapakia taarifa za uwakala…" />
        ) : !user ? (
          <Empty
            title="Ingia kwanza"
            detail="Ingia kwenye akaunti yako ya ODA ili kuomba kuwa Wakala wa Rufaa au kuona kamisheni zako."
            action={<Link to="/ingia" className={`${primary} rounded-full`}>Ingia kwa WhatsApp</Link>}
          />
        ) : error ? (
          <ErrorMessage text={error} retry={() => void loadData()} />
        ) : !data?.applied || !profile ? (
          <section className={`${panel} space-y-4`}>
            <div className="flex items-center gap-3">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-primary/10 text-brand-primary">
                <Users size={24} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-text">Kuwa Wakala (REFERRAL_AGENT)</h2>
                <p className="text-xs text-muted">Omba sasa na upate msimbo wako baada ya idhini ya Admin.</p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-muted">
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />Msimbo na kiungo chako cha kipekee (`oda.app/r/...`)</li>
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />QR Code rahisi kushiriki na wanafunzi na majirani</li>
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />Malipo ya haraka kwa salio la AVAILABLE</li>
            </ul>
            <button type="button" disabled={applying} onClick={() => void apply()} className={`${primary} min-h-12 w-full rounded-full text-sm`}>
              {applying ? 'Inatuma ombi…' : 'Omba Kuwa Wakala'}
            </button>
          </section>
        ) : !profile.isApproved ? (
          <section className={`${panel} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold">Hali ya Ombi</h2>
              <StatusPill tone="neutral">Inasubiri idhini ya Admin</StatusPill>
            </div>
            <p className="flex items-start gap-2 text-sm text-muted">
              <Clock3 size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <span>Ombi lako limepokelewa. Msimbo wako utabaki hautumiki hadi Admin atakapokuidhinisha kupitia ODA Management.</span>
            </p>
            <div className="rounded-xl bg-background p-3 text-sm">
              <p className="text-xs text-muted">Msimbo unaosubiri</p>
              <p className="font-black tracking-wider text-muted">{profile.code} (Haujaamilishwa)</p>
            </div>
          </section>
        ) : (
          <>
            {payoutNotice && (
              <p role="status" className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-sm font-semibold text-brand-leaf">
                <BadgeCheck size={18} aria-hidden="true" />{payoutNotice}
              </p>
            )}

            {showPayoutForm && (
              <form onSubmit={submitPayout} className={`${panel} space-y-3 border-brand-primary/40`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-text">Omba Malipo (Payout Request)</h2>
                  <button type="button" onClick={() => setShowPayoutForm(false)} aria-label="Funga" className="grid size-8 place-items-center rounded-full hover:bg-background">
                    <X size={17} />
                  </button>
                </div>
                <label className="block space-y-1 text-xs font-bold text-muted">
                  <span>Kiasi (TZS — hadi {tzs(stats.availableTzs)})</span>
                  <input
                    type="number"
                    min={1}
                    max={stats.availableTzs}
                    required
                    value={payoutAmount}
                    onChange={e => setPayoutAmount(e.target.value)}
                    className={`${field} min-h-11 rounded-xl text-sm font-bold`}
                  />
                </label>
                <div className="space-y-1">
                  <span className="block text-xs font-bold text-muted">Mtandao</span>
                  <div className="flex flex-wrap gap-1.5">
                    {mobileNetworks.map(net => (
                      <button
                        key={net}
                        type="button"
                        onClick={() => setPayoutNetwork(net)}
                        className={`min-h-9 rounded-full px-3 text-xs font-bold ${payoutNetwork === net ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface text-text'}`}
                      >
                        {net}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block space-y-1 text-xs font-bold text-muted">
                  <span>Namba ya malipo</span>
                  <span className="flex items-center gap-2">
                    <span className="flex h-11 shrink-0 items-center rounded-xl border border-border bg-background px-2.5 text-sm font-bold text-text">+255</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={payoutPhone}
                      onChange={e => setPayoutPhone(e.target.value)}
                      placeholder="707 085 680"
                      className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-sm font-semibold focus:border-brand-secondary focus:outline-none"
                    />
                  </span>
                </label>
                {payoutError && <ErrorMessage text={payoutError} />}
                <button type="submit" disabled={payoutBusy} className={`${primary} min-h-11 w-full rounded-full text-sm`}>
                  {payoutBusy ? 'Inatuma ombi…' : 'Tuma Ombi la Malipo'}
                </button>
              </form>
            )}

            {/* Quick Stats Grid (2x2) */}
            <section className="space-y-2" aria-labelledby="quick-stats-heading">
              <h2 id="quick-stats-heading" className="px-1 text-sm font-extrabold text-text">Muhtasari wa Haraka</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-brand-secondary/10 text-brand-secondary">
                    <Users size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{stats.referredCount}</p>
                  <p className="text-xs font-medium text-muted">Waliojiunga</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-warning/20 text-brand-primary">
                    <Clock3 size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{tzs(stats.pendingTzs)}</p>
                  <p className="text-xs font-medium text-muted">Oda Zinazosubiri</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-success/10 text-success">
                    <History size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{data.payouts.length}</p>
                  <p className="text-xs font-medium text-muted">Malipo Yaliyopita</p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowRules(true)}
                  className="rounded-2xl border border-border/60 bg-surface p-3.5 text-left shadow-sm shadow-text/5 hover:border-brand-secondary"
                >
                  <span className="grid size-9 place-items-center rounded-xl bg-brand-primary/10 text-brand-primary">
                    <FileText size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-sm font-extrabold text-text">Masharti</p>
                  <p className="text-xs font-medium text-muted">Masharti ya Uwakala</p>
                </button>
              </div>
            </section>

            {/* Referral link chip */}
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/60 bg-surface px-4 py-3 shadow-sm shadow-text/5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Kiungo chako cha Rufaa</p>
                <p className="truncate text-sm font-extrabold text-brand-secondary">{refLink}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/qr?tab=myqr')}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-brand-secondary px-3 text-xs font-bold text-surface"
              >
                <QrCode size={14} aria-hidden="true" />QR
              </button>
            </div>

            {/* Payout History */}
            <section className={`${panel} space-y-3`} aria-labelledby="payouts-heading">
              <h2 id="payouts-heading" className="text-sm font-extrabold text-text">Historia ya Malipo</h2>
              {data.payouts.length ? (
                <div className="divide-y divide-border/70">
                  {data.payouts.map(payout => (
                    <div key={payout.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                      <div>
                        <p className="text-sm font-bold text-text">{tzs(payout.amountTzs)}</p>
                        <p className="text-xs text-muted">
                          {payout.paymentNetwork ?? '—'} · {fmtDate(payout.createdAt)}
                        </p>
                        {payout.referenceNote && <p className="text-xs font-semibold text-brand-leaf">Rejeleo: {payout.referenceNote}</p>}
                      </div>
                      <StatusPill tone={payoutTone[payout.status]}>{payout.status}</StatusPill>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted">Hakuna maombi ya malipo bado.</p>
              )}
              <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                {(['REQUESTED', 'APPROVED', 'PAID', 'REJECTED'] as ReferralPayoutStatus[]).map(badge => (
                  <StatusPill key={badge} tone={payoutTone[badge]}>{badge}</StatusPill>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      {balanceUnlockOpen && (
        <SecurityUnlockModal
          title="Weka PIN au Nenosiri kufungua salio"
          subtitle="Salio litajificha tena baada ya sekunde 60."
          onVerified={() => {
            markWalletUnlocked(user?.id);
            setHideBalance(false);
          }}
          onClose={() => setBalanceUnlockOpen(false)}
        />
      )}
    </div>
  );
}
