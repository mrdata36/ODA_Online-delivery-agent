import { ArrowLeft, ArrowUpRight, BadgeCheck, Bell, Check, Clock3, Copy, Eye, EyeOff, FileText, Gift, Headphones, History, QrCode, Share2, UserRound, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import { formatDate, translatePayoutStatus } from '../i18n/translations';
import { api, type ReferralMeData, type ReferralPayoutStatus } from '../lib/api';
import { AgentPinGate, isAgentPinUnlocked } from './agentPin';
import { markWalletUnlocked, SecurityUnlockModal } from './SecurityUnlockModal';
import { mobileNetworks, tzs, useCustomer, type MobileNetwork } from './state';
import { Empty, ErrorMessage, field, panel, primary, Skeleton, StatusPill, type StatusTone } from './ui';

const avatarKey = 'oda-avatar';

function readAvatar() {
  try { return localStorage.getItem(avatarKey) ?? ''; } catch { return ''; }
}

function toTzPhone(raw: string) {
  const digits = raw.replace(/\D/g, '').replace(/^255/, '').replace(/^0/, '');
  return /^[1-9][0-9]{8}$/.test(digits) ? `+255${digits}` : null;
}

const payoutTone: Record<ReferralPayoutStatus, StatusTone> = {
  REQUESTED: 'warning',
  APPROVED: 'info',
  PAID: 'success',
  REJECTED: 'error',
};

export function ReferralAgentPage() {
  const { lang, t } = useI18n();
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
      setError(cause instanceof Error ? cause.message : t('ref.loadError'));
    } finally {
      setLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    if (user) void loadData();
  }, [user, loadData]);

  const firstName = (user?.fullName ?? t('ref.agentFallback')).split(' ')[0] ?? t('ref.agentFallback');
  const profile = data?.profile ?? null;
  const stats = data?.stats ?? { referredCount: 0, pendingTzs: 0, availableTzs: 0, paidTzs: 0 };
  const refLink = profile?.link ?? (profile ? `oda.app/r/${profile.code}` : '');
  const shareUrl = profile
    ? `https://wa.me/?text=${encodeURIComponent(lang === 'en' ? `Order food on ODA using my code ${profile.code}: https://${refLink}` : `Agiza chakula kupitia ODA kwa kutumia msimbo wangu ${profile.code}: https://${refLink}`)}`
    : '#';

  async function apply() {
    setError('');
    setApplying(true);
    try {
      await api.referralsApply();
      showToast(t('ref.appliedToast'));
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('ref.applyError'));
    } finally {
      setApplying(false);
    }
  }

  async function copyCode() {
    if (!profile?.code) return;
    try { await navigator.clipboard.writeText(profile.code); } catch { /* fallback */ }
    showToast(t('ref.copiedToast', { code: profile.code }));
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
      setPayoutError(t('ref.payoutAmountErr'));
      return;
    }
    if (amountTzs > stats.availableTzs) {
      setPayoutError(t('ref.payoutExceeds'));
      return;
    }
    const normalized = toTzPhone(payoutPhone);
    if (!normalized) {
      setPayoutError(t('auth.payPhoneInvalid'));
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
      const msg = t('ref.payoutSent', { amount: tzs(amountTzs) });
      setPayoutNotice(msg);
      showToast(msg);
      await loadData();
    } catch (cause) {
      setPayoutError(cause instanceof Error ? cause.message : t('ref.payoutErr'));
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
              <Link to="/wasifu" aria-label={t('ref.backToProfile')} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface/15 text-surface hover:bg-surface/25">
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
                <p className="text-xs font-medium text-surface/80">{t('ref.welcomeBack')}</p>
                <p className="truncate text-sm font-extrabold text-surface">{user ? firstName : t('ref.agentFallback')}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => showToast(t('ref.supportToast'))}
                aria-label={t('ref.support')}
                className="grid size-11 place-items-center rounded-full bg-surface text-brand-secondary shadow-sm"
              >
                <Headphones size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => showToast(t('ref.noNewNotifs'))}
                aria-label={t('ref.notifications')}
                className="relative grid size-11 place-items-center rounded-full bg-surface text-brand-secondary shadow-sm"
              >
                <Bell size={17} aria-hidden="true" />
                <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-brand-primary" aria-hidden="true" />
              </button>
            </div>
          </div>

          {profile?.isApproved ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-surface/80">{t('ref.balanceLabel')}</p>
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
                    aria-label={t(hideBalance ? 'ref.showBalance' : 'ref.hideBalance')}
                    className="grid size-11 place-items-center rounded-full bg-surface/15 text-surface hover:bg-surface/25"
                  >
                    {hideBalance ? <Eye size={18} aria-hidden="true" /> : <EyeOff size={18} aria-hidden="true" />}
                  </button>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/15 px-3 py-1 text-xs font-semibold text-surface/95">
                  <Clock3 size={13} className="text-warning" aria-hidden="true" />
                  {t('ref.pendingPill', { amount: hideBalance ? '••••' : tzs(stats.pendingTzs) })}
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
                  <span className="text-[11px] font-bold leading-tight text-surface">{t('ref.actionPayout')}</span>
                </button>

                <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <Share2 size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">{t('ref.actionShare')}</span>
                </a>

                <button type="button" onClick={() => void copyCode()} className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <Copy size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">{t('ref.actionCopy')}</span>
                </button>

                <button type="button" onClick={() => navigate('/qr?tab=myqr')} className="flex flex-col items-center gap-1.5 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface text-brand-secondary shadow-md">
                    <QrCode size={20} strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight text-surface">{t('ref.actionQr')}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-1 pb-2">
              <h1 className="text-2xl font-black tracking-tight text-surface">{t('ref.heroTitle')}</h1>
              <p className="text-sm text-surface/85">{t('ref.heroSub')}</p>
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
            <p className="text-xs font-extrabold text-text">{t('ref.promoTitle')}</p>
            <p className="text-xs leading-snug text-muted">
              {t('ref.promoBody')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRules(!showRules)}
            className="min-h-11 shrink-0 rounded-full bg-success px-3.5 text-xs font-bold text-surface"
          >
            {t(showRules ? 'shell.close' : 'ref.details')}
          </button>
        </div>

        {showRules && (
          <div className={`${panel} space-y-1.5 text-xs leading-relaxed text-muted`}>
            <p className="font-bold text-text">{t('ref.rulesTitle')}</p>
            <p>• {t('ref.rule1')}</p>
            <p>• {t('ref.rule2')}</p>
            <p>• {t('ref.rule3')}</p>
          </div>
        )}

        {authLoading || loading ? (
          <Skeleton label={t('shell.loadingReferral')} />
        ) : !user ? (
          <Empty
            title={t('ref.signInFirst')}
            detail={t('ref.signInDetail')}
            action={<Link to="/ingia" className={`${primary} rounded-full`}>{t('ref.signInWa')}</Link>}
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
                <h2 className="text-base font-extrabold text-text">{t('ref.applyTitle')}</h2>
                <p className="text-xs text-muted">{t('ref.applySub')}</p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-muted">
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />{t('ref.benefit1')}</li>
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />{t('ref.benefit2')}</li>
              <li className="flex items-center gap-2"><Check size={16} className="shrink-0 text-success" />{t('ref.benefit3')}</li>
            </ul>
            <button type="button" disabled={applying} onClick={() => void apply()} className={`${primary} min-h-12 w-full rounded-full text-sm`}>
              {t(applying ? 'ref.applying' : 'ref.applyBtn')}
            </button>
          </section>
        ) : !profile.isApproved ? (
          <section className={`${panel} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold">{t('ref.statusTitle')}</h2>
              <StatusPill tone="warning">{t('ref.awaitingAdmin')}</StatusPill>
            </div>
            <p className="flex items-start gap-2 text-sm text-muted">
              <Clock3 size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <span>{t('ref.awaitingBody')}</span>
            </p>
            <div className="rounded-xl bg-background p-3 text-sm">
              <p className="text-xs text-muted">{t('ref.pendingCodeLabel')}</p>
              <p className="font-black tracking-wider text-muted">{profile.code} {t('ref.inactiveCode')}</p>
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
                  <h2 className="text-sm font-extrabold text-text">{t('ref.payoutTitle')}</h2>
                  <button type="button" onClick={() => setShowPayoutForm(false)} aria-label={t('shell.close')} className="grid size-11 place-items-center rounded-full hover:bg-background">
                    <X size={17} />
                  </button>
                </div>
                <label className="block space-y-1 text-xs font-bold text-muted">
                  <span>{t('ref.payoutAmountLabel', { max: tzs(stats.availableTzs) })}</span>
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
                  <span className="block text-xs font-bold text-muted">{t('auth.networkLabel')}</span>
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
                  <span>{t('auth.payPhoneLabel')}</span>
                  <span className="flex items-center gap-2">
                    <span className="flex h-11 shrink-0 items-center rounded-xl border border-border bg-background px-2.5 text-sm font-bold text-text">+255</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={payoutPhone}
                      onChange={e => setPayoutPhone(e.target.value)}
                      placeholder={t('auth.phonePlaceholder')}
                      className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-sm font-semibold focus:border-brand-secondary focus:outline-none"
                    />
                  </span>
                </label>
                {payoutError && <ErrorMessage text={payoutError} />}
                <button type="submit" disabled={payoutBusy} className={`${primary} min-h-11 w-full rounded-full text-sm`}>
                  {t(payoutBusy ? 'ref.applying' : 'ref.payoutSubmit')}
                </button>
              </form>
            )}

            {/* Quick Stats Grid (2x2) */}
            <section className="space-y-2" aria-labelledby="quick-stats-heading">
              <h2 id="quick-stats-heading" className="px-1 text-sm font-extrabold text-text">{t('ref.quickSummary')}</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-brand-secondary/10 text-brand-secondary">
                    <Users size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{stats.referredCount}</p>
                  <p className="text-xs font-medium text-muted">{t('ref.statJoined')}</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-warning/20 text-brand-primary">
                    <Clock3 size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{tzs(stats.pendingTzs)}</p>
                  <p className="text-xs font-medium text-muted">{t('ref.statPending')}</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-surface p-3.5 shadow-sm shadow-text/5">
                  <span className="grid size-9 place-items-center rounded-xl bg-success/10 text-success">
                    <History size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-xl font-black text-text">{data.payouts.length}</p>
                  <p className="text-xs font-medium text-muted">{t('ref.statPastPayouts')}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowRules(true)}
                  className="rounded-2xl border border-border/60 bg-surface p-3.5 text-left shadow-sm shadow-text/5 hover:border-brand-secondary"
                >
                  <span className="grid size-9 place-items-center rounded-xl bg-brand-primary/10 text-brand-primary">
                    <FileText size={18} aria-hidden="true" />
                  </span>
                  <p className="mt-2.5 text-sm font-extrabold text-text">{t('ref.statTerms')}</p>
                  <p className="text-xs font-medium text-muted">{t('ref.statTermsSub')}</p>
                </button>
              </div>
            </section>

            {/* Referral link chip */}
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/60 bg-surface px-4 py-3 shadow-sm shadow-text/5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{t('ref.linkTitle')}</p>
                <p className="truncate text-sm font-extrabold text-brand-secondary">{refLink}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/qr?tab=myqr')}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-brand-secondary px-3 text-xs font-bold text-surface"
              >
                <QrCode size={14} aria-hidden="true" />QR
              </button>
            </div>

            {/* Payout History */}
            <section className={`${panel} space-y-3`} aria-labelledby="payouts-heading">
              <h2 id="payouts-heading" className="text-sm font-extrabold text-text">{t('ref.payoutHistory')}</h2>
              {data.payouts.length ? (
                <div className="divide-y divide-border/70">
                  {data.payouts.map(payout => (
                    <div key={payout.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                      <div>
                        <p className="text-sm font-bold text-text">{tzs(payout.amountTzs)}</p>
                        <p className="text-xs text-muted">
                          {payout.paymentNetwork ?? '—'} · {formatDate(payout.createdAt, lang, { dateStyle: 'medium' })}
                        </p>
                        {payout.referenceNote && <p className="text-xs font-semibold text-brand-leaf">{t('ref.referenceLabel')} {payout.referenceNote}</p>}
                      </div>
                      <StatusPill tone={payoutTone[payout.status]}>{translatePayoutStatus(payout.status, lang)}</StatusPill>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted">{t('ref.noPayouts')}</p>
              )}
              <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                {(['REQUESTED', 'APPROVED', 'PAID', 'REJECTED'] as ReferralPayoutStatus[]).map(badge => (
                  <StatusPill key={badge} tone={payoutTone[badge]}>{translatePayoutStatus(badge, lang)}</StatusPill>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      {balanceUnlockOpen && (
        <SecurityUnlockModal
          title={t('ref.unlockBalanceTitle')}
          subtitle={t('ref.unlockBalanceSub')}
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
