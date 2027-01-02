import { Bell, Camera, ChevronRight, FileText, Gift, Globe, Headphones, Heart, KeyRound, LogIn, LogOut, Mail, MapPin, Phone, QrCode, ShieldCheck, UserRound, Users, Wallet } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import { api } from '../lib/api';
import { MAX_RAW_PICK_BYTES, MAX_UPLOAD_BYTES, resizeAvatarToBlob, resolveMediaUrl } from '../lib/image';
import { paymentOptions } from '../lib/constants';
import { useCatalog } from './catalog';
import { isWalletUnlocked, markWalletUnlocked, SecurityUnlockModal } from './SecurityUnlockModal';
import { useCustomer } from './state';
import { Empty, ErrorMessage, PasswordInput, primary, RestaurantCard, Skeleton, StatusPill } from './ui';

const avatarKey = 'oda-avatar';

function readAvatar() {
  try {
    return localStorage.getItem(avatarKey) ?? '';
  } catch { return ''; }
}

function formatMaskedPhone(phone?: string) {
  if (!phone || phone.startsWith('google:')) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 9) {
    return `+255 ••• ••• ${digits.slice(-3)}`;
  }
  return phone;
}

export function Profile() {
  const { lang, t } = useI18n();
  const { user, acceptUser, authLoading, authError, retryAuth, logout, campus, favorites, paymentDetails, showToast } = useCustomer();
  const navigate = useNavigate();
  const [avatar, setAvatar] = useState<string>(() => (user?.avatarUrl ? resolveMediaUrl(user.avatarUrl, api.apiUrl) ?? '' : readAvatar()));
  useEffect(() => {
    if (user?.avatarUrl) {
      setAvatar(resolveMediaUrl(user.avatarUrl, api.apiUrl) ?? user.avatarUrl);
    }
  }, [user?.avatarUrl]);
  const [avatarError, setAvatarError] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const needsPasswordSetup = user?.authMethod === 'google' || user?.authMethod === 'otp';

  async function handleSavePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setPwdError('');
    if (newPassword.length < 8) {
      setPwdError(lang === 'en' ? 'Password must be at least 8 characters.' : 'Nenosiri lazima liwe na vibambo 8 au zaidi.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError(lang === 'en' ? 'Passwords do not match.' : 'Nenosiri hazifanani.');
      return;
    }
    setPwdSaving(true);
    try {
      await api.setPassword({
        ...(needsPasswordSetup ? {} : { currentPassword }),
        newPassword,
      });
      acceptUser({ ...user, authMethod: 'password' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      showToast(needsPasswordSetup
        ? (lang === 'en' ? 'Password set! You can now sign in with it.' : 'Nenosiri limewekwa! Sasa unaweza kuingia nalo.')
        : (lang === 'en' ? 'Password updated.' : 'Nenosiri limebadilishwa.'));
    } catch (cause) {
      setPwdError(cause instanceof Error ? cause.message : (lang === 'en' ? 'Could not save password.' : 'Imeshindikana kuhifadhi nenosiri.'));
    } finally {
      setPwdSaving(false);
    }
  }

  function openWakala() {
    if (!user || isWalletUnlocked(user.id)) {
      navigate('/wakala');
      return;
    }
    setUnlockModalOpen(true);
  }

  const { restaurants } = useCatalog();
  const liked = restaurants.filter(restaurant => favorites.includes(restaurant.id));
  const paymentLabel = paymentDetails.method === 'mobile'
    ? (paymentDetails.phone ? `${paymentDetails.network} · ${paymentDetails.phone}` : `${paymentDetails.network} / Airtel Money / Mixx by Yas`)
    : (paymentOptions.find(option => option.id === 'cash')?.name ?? 'Cash on Delivery');

  const displayPhone = user?.phone && !user.phone.startsWith('google:') ? user.phone : t('profile.noPhone');
  const heroSub = user ? (formatMaskedPhone(user.phone) || user.email || campus.name) : t('profile.guestSub');

  let agentApproved: boolean | null = null;
  try {
    const raw = localStorage.getItem('oda-referral-agent-state');
    if (raw) {
      const parsed = JSON.parse(raw) as { applied?: boolean; isApproved?: boolean };
      if (parsed.applied) agentApproved = Boolean(parsed.isApproved);
    }
  } catch { /* ignore */ }
  if (user?.role === 'REFERRAL_AGENT') agentApproved = true;

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError('');
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) {
      setAvatarError(t('profile.avatarTypeErr'));
      return;
    }
    if (file.size > MAX_RAW_PICK_BYTES) {
      setAvatarError(t('profile.avatarSizeErr'));
      return;
    }
    try {
      const resized = await resizeAvatarToBlob(file, 256);
      if (resized.size > MAX_UPLOAD_BYTES) {
        setAvatarError(t('profile.avatarSizeErr'));
        return;
      }
      if (user) {
        const { avatarUrl } = await api.uploadAvatar(resized);
        const fullUrl = resolveMediaUrl(avatarUrl, api.apiUrl) ?? avatarUrl;
        setAvatar(fullUrl);
        acceptUser({ ...user, avatarUrl });
        showToast(t('profile.avatarUploaded'));
      } else {
        setAvatar(URL.createObjectURL(resized));
        showToast(t('profile.avatarPreview'));
      }
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : t('profile.avatarUploadErr'));
    }
  }

  return (
    <div className="min-h-screen bg-background pb-6">
      {/* Top Hero Header with /oda-bg1.png + dark teal overlay */}
      <section
        className="relative overflow-hidden rounded-b-[28px] bg-brand-secondary bg-cover bg-center px-5 pb-12 pt-6 text-center text-surface"
        style={{ backgroundImage: "url('/oda-bg1.png')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-brand-secondary/90 to-brand-secondary/70" aria-hidden="true" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="flex w-full items-center justify-between gap-2">
            <span className="w-[92px]" aria-hidden="true" />
            <h1 className="text-lg font-extrabold tracking-tight text-surface">{t('profile.title')}</h1>
            <LanguageSwitcher variant="dark" />
          </div>

          <div className="relative mt-4">
            <div className="grid size-24 place-items-center overflow-hidden rounded-full bg-surface/15 ring-[3px] ring-warning">
              {avatar ? (
                <img src={avatar} alt={t('profile.avatarAlt')} loading="lazy" decoding="async" className="aspect-square h-full w-full object-cover" />
              ) : (
                <UserRound size={42} className="text-surface" aria-hidden="true" />
              )}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={t('profile.changeAvatarAria')}
              title={t('profile.changeAvatarAria')}
              className="absolute -bottom-1 -right-1 grid size-11 place-items-center rounded-full border-2 border-brand-secondary bg-surface text-brand-secondary shadow-md transition-transform active:scale-95"
            >
              <Camera size={17} strokeWidth={2.25} aria-hidden="true" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="sr-only"
              aria-hidden="true"
            />
          </div>

          <h2 className="mt-3.5 text-xl font-extrabold tracking-tight text-surface">
            {user ? user.fullName : t('profile.welcome')}
          </h2>
          <p className="mt-0.5 text-sm font-medium text-surface/85">{heroSub}</p>

          {!user && !authLoading && (
            <div className="mt-4 flex items-center justify-center gap-2.5">
              <Link to="/ingia" className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-primary-dark">
                {t('auth.signIn')}
              </Link>
              <Link to="/jisajili" className="inline-flex min-h-11 items-center justify-center rounded-full border border-surface/40 px-5 text-sm font-bold text-surface hover:bg-surface/10">
                {t('auth.signUp')}
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Overlapping feature card */}
      <div className="relative z-10 -mt-7 px-4">
        <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-surface p-4 shadow-lg shadow-text/10">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-warning/20 text-brand-secondary">
            <Users size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-extrabold text-text">{t('profile.agentCardTitle')}</p>
              {agentApproved === true && <StatusPill tone="success">{t('profile.agentActive')}</StatusPill>}
              {agentApproved === false && <StatusPill tone="warning">{t('profile.agentPending')}</StatusPill>}
            </div>
            <p className="text-xs text-muted">{t('profile.agentCardSub')}</p>
          </div>
          <button
            type="button"
            onClick={openWakala}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-brand-primary px-4 text-xs font-bold text-surface hover:bg-brand-primary-dark"
          >
            {t(agentApproved === true ? 'profile.open' : agentApproved === false ? 'profile.view' : 'profile.start')}
          </button>
        </div>
      </div>

      <div className="space-y-4 px-4 pt-5">
        {avatarError && <ErrorMessage text={avatarError} />}
        {authLoading && <Skeleton label={t('shell.loadingProfile')} />}
        {authError && <ErrorMessage text={authError} retry={retryAuth} />}

        {/* Akaunti */}
        <section aria-labelledby="account-group-heading" className="space-y-1.5">
          <h3 id="account-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">{t('profile.groupAccount')}</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <div>
              <button
                type="button"
                onClick={() => setShowInfo(!showInfo)}
                aria-expanded={showInfo}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
              >
                <UserRound size={18} className="shrink-0 text-success" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.personalInfo')}</span>
                <ChevronRight size={17} className={`shrink-0 text-muted transition-transform ${showInfo ? 'rotate-90' : ''}`} aria-hidden="true" />
              </button>
              {showInfo && (
                <div className="space-y-2 border-t border-border/60 bg-background/60 px-4 py-3 text-sm">
                  <p className="flex items-center gap-2.5"><UserRound size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user?.fullName ?? t('profile.notSignedIn')}</span></p>
                  <p className="flex items-center gap-2.5"><Phone size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user ? displayPhone : '—'}</span></p>
                  <p className="flex items-center gap-2.5 break-all"><Mail size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user?.email ?? t('profile.noEmail')}</span></p>
                  <p className="flex items-center gap-2.5"><MapPin size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{campus.name}</span></p>
                </div>
              )}
            </div>

            <Link to="/malipo-kwanza" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Wallet size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-text">{t('profile.paymentMethod')}</span>
                <span className="block truncate text-xs text-muted">{paymentLabel}</span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>

            <div>
              <button
                type="button"
                onClick={() => setShowFavorites(!showFavorites)}
                aria-expanded={showFavorites}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
              >
                <Heart size={18} className={`shrink-0 text-brand-primary ${liked.length ? 'fill-brand-primary' : ''}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-text">{t('profile.favorites')}</span>
                </span>
                {liked.length > 0 && <span className="text-xs font-bold text-muted">{liked.length}</span>}
                <ChevronRight size={17} className={`shrink-0 text-muted transition-transform ${showFavorites ? 'rotate-90' : ''}`} aria-hidden="true" />
              </button>
              {showFavorites && (
                <div className="space-y-2.5 border-t border-border/60 bg-background/60 p-3">
                  {liked.length ? (
                    liked.map(restaurant => (
                      <RestaurantCard key={restaurant.id} restaurant={restaurant} fee={restaurant.fee} />
                    ))
                  ) : (
                    <Empty
                      title={t('profile.noFavsTitle')}
                      detail={t('profile.noFavsDetail')}
                      action={<Link to="/" className={`${primary} rounded-full`}>{t('cart.browseVendors')}</Link>}
                    />
                  )}
                </div>
              )}
            </div>

            <Link to="/qr?tab=myqr" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <QrCode size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.qrAndScan')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>

            <Link to="/wakala" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Gift size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.inviteFriends')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Usalama */}
        <section aria-labelledby="security-group-heading" className="space-y-1.5">
          <h3 id="security-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">{t('profile.groupSecurity')}</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            {user && (
              <div>
                <button
                  type="button"
                  onClick={() => { setShowPassword(open => !open); setPwdError(''); }}
                  aria-expanded={showPassword}
                  className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
                >
                  <KeyRound size={18} className="shrink-0 text-success" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-text">
                      {needsPasswordSetup
                        ? (lang === 'en' ? 'Set Password' : 'Weka Nenosiri')
                        : (lang === 'en' ? 'Change Password' : 'Badili Nenosiri')}
                    </span>
                    <span className="block text-xs text-muted">
                      {needsPasswordSetup
                        ? (lang === 'en' ? 'Add a password for future logins' : 'Ongeza nenosiri kwa kuingia baadaye')
                        : (lang === 'en' ? 'Update your account password' : 'Sasisha nenosiri la akaunti yako')}
                    </span>
                  </span>
                  {needsPasswordSetup && (
                    <StatusPill tone="warning">{lang === 'en' ? 'Recommended' : 'Weka'}</StatusPill>
                  )}
                  <ChevronRight size={17} className={`shrink-0 text-muted transition-transform ${showPassword ? 'rotate-90' : ''}`} aria-hidden="true" />
                </button>
                {showPassword && (
                  <form onSubmit={e => void handleSavePassword(e)} className="space-y-3 border-t border-border/60 bg-background/60 px-4 py-4">
                    {needsPasswordSetup && (
                      <p className="text-xs leading-relaxed text-muted">
                        {lang === 'en'
                          ? 'You signed in with Google/WhatsApp OTP. Set a password so you can also sign in using email or phone + password.'
                          : 'Umeingia kwa Google/WhatsApp OTP. Weka nenosiri ili uweze pia kuingia kwa barua pepe au namba ya simu + nenosiri.'}
                      </p>
                    )}
                    {!needsPasswordSetup && (
                      <PasswordInput
                        required
                        value={currentPassword}
                        onChange={e => setCurrentPassword(e.target.value)}
                        placeholder={lang === 'en' ? 'Current password' : 'Nenosiri la sasa'}
                        className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text"
                      />
                    )}
                    <PasswordInput
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder={lang === 'en' ? 'New password (min 8 chars)' : 'Nenosiri jipya (angalau 8)'}
                      className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text"
                    />
                    <PasswordInput
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder={lang === 'en' ? 'Confirm new password' : 'Thibitisha nenosiri jipya'}
                      className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text"
                    />
                    {pwdError && <ErrorMessage text={pwdError} />}
                    <button
                      type="submit"
                      disabled={pwdSaving}
                      className={`${primary} min-h-11 w-full rounded-full text-sm disabled:opacity-50`}
                    >
                      {pwdSaving
                        ? (lang === 'en' ? 'Saving…' : 'Inahifadhi…')
                        : needsPasswordSetup
                          ? (lang === 'en' ? 'Save Password' : 'Hifadhi Nenosiri')
                          : (lang === 'en' ? 'Update Password' : 'Badili Nenosiri')}
                    </button>
                  </form>
                )}
              </div>
            )}
            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <ShieldCheck size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.permsAndPrivacy')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Mapendeleo */}
        <section aria-labelledby="prefs-group-heading" className="space-y-1.5">
          <h3 id="prefs-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">{t('profile.groupPrefs')}</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <div className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <Globe size={18} className="shrink-0 text-success" aria-hidden="true" />
                <span className="text-[14px] font-medium text-text">{t('lang.label')}</span>
              </div>
              <LanguageSwitcher variant="light" />
            </div>

            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Bell size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.notifications')}</span>
              <span className="text-xs font-semibold text-muted">WhatsApp</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Msaada */}
        <section aria-labelledby="support-group-heading" className="space-y-1.5">
          <h3 id="support-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">{t('profile.groupSupport')}</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <button
              type="button"
              onClick={() => showToast(t('profile.helpToast'))}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
            >
              <Headphones size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.helpCenter')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => showToast(t('profile.termsToast'))}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
            >
              <FileText size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.termsOfUse')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </button>

            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <ShieldCheck size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">{t('profile.privacyPolicy')}</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Full-width Ondoka / Ingia button */}
        {user ? (
          <button
            type="button"
            onClick={logout}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-error/40 bg-surface text-sm font-bold text-error hover:bg-error/5"
          >
            <LogOut size={17} aria-hidden="true" /> {t('profile.logout')}
          </button>
        ) : (
          <Link
            to="/ingia"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-brand-primary/40 bg-surface text-sm font-bold text-brand-primary hover:bg-brand-primary/5"
          >
            <LogIn size={17} aria-hidden="true" /> {t('profile.signInAccount')}
          </Link>
        )}

        <p className="pt-1 text-center text-xs font-medium text-muted">ODA v1.0.0</p>
      </div>

      {unlockModalOpen && (
        <SecurityUnlockModal
          title={t('profile.unlockAgentTitle')}
          subtitle={t('profile.unlockAgentSub')}
          onVerified={() => {
            markWalletUnlocked(user?.id);
            navigate('/wakala');
          }}
          onClose={() => setUnlockModalOpen(false)}
        />
      )}
    </div>
  );
}
