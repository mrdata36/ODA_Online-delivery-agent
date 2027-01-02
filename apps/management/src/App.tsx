import {
  AlertTriangle, BarChart3, Bell, Bike, Calendar, ChefHat, ClipboardList,
  CreditCard, LayoutDashboard, Link2, LogOut, MapPin, Plus, Search, Settings,
  UserCircle, UserPlus, Users, Utensils, Wallet,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { MobileNotificationBanner, NotificationsDrawer, useNotifications } from './components/NotificationsCenter';
import { PasswordInput } from './components/PasswordInput';
import { OfflineBanner, PwaUpdatePrompt } from './components/SystemBanners';
import { LanguageSwitcher, useI18n } from './i18n/LanguageContext';
import {
  api, ApiError, clearToken, consumeReturnTo, consumeSessionExpiredNotice, getToken,
  registerApiAuthHandlers, type PublicZone, type User,
} from './lib/api';
import { googleClientId, loadGoogleGsi } from './lib/google';
import { resolveMediaUrl } from './lib/image';
import { AccountView } from './views/AccountView';
import { AdminView } from './views/AdminView';
import { DeliveryView } from './views/DeliveryView';
import { ReferralView } from './views/ReferralView';
import { VendorView } from './views/VendorView';

const LandingPage = lazy(() => import('./pages/LandingPage'));

type NavItem = { id: string; label: string; icon: typeof ClipboardList };
const allowedRoles = new Set(['SUPER_ADMIN', 'ADMIN', 'VENDOR', 'DELIVERY_AGENT', 'REFERRAL_AGENT']);

function readRoute() {
  return {
    pathname: window.location.pathname,
    forceLanding: new URLSearchParams(window.location.search).get('landing') === '1',
  };
}

function ManagementGoogleButton({
  onSuccess,
  onError,
}: {
  onSuccess: (user: User) => void;
  onError: (msg: string) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (Capacitor.getPlatform() === 'android' || !googleClientId || !googleBtnRef.current) return;
    let active = true;
    loadGoogleGsi().then(gsi => {
      if (!active || !googleBtnRef.current) return;
      gsi.initialize({
        client_id: googleClientId,
        callback: async response => {
          if (!response.credential) {
            onError(t('login.googleFailed'));
            return;
          }
          onError('');
          setLoading(true);
          try {
            const profile = await api.googleLogin(response.credential);
            onSuccess(profile);
          } catch (cause) {
            onError(cause instanceof Error ? cause.message : t('login.googleFailed'));
          } finally {
            setLoading(false);
          }
        },
        cancel_on_tap_outside: true,
      });
      googleBtnRef.current.innerHTML = '';
      gsi.renderButton(googleBtnRef.current, { type: 'standard', shape: 'pill', size: 'large', theme: 'outline' });
    }).catch(() => {
      onError(t('login.googleLoadError'));
    });
    return () => { active = false; };
  }, [onError, onSuccess, t]);

  async function handleFallback() {
    onError('');
    if (!googleClientId) {
      onError(t('login.googleNotConfigured'));
      return;
    }
    setLoading(true);
    try {
      if (Capacitor.getPlatform() === 'android') {
        if (!Capacitor.isPluginAvailable('SocialLogin')) {
          throw new Error('Tafadhali sasisha (install toleo jipya la) APK ya ODA Management ili kutumia kuingia kwa Google.');
        }
        const { SocialLogin } = await import('@capgo/capacitor-social-login');
        await SocialLogin.initialize({ google: { webClientId: googleClientId } });
        const { result } = await SocialLogin.login({ provider: 'google', options: {} });
        if (result.responseType !== 'online' || !result.idToken) {
          throw new Error(t('login.googleFailed'));
        }
        onSuccess(await api.googleLogin(result.idToken));
        return;
      }
      const gsi = await loadGoogleGsi();
      gsi.prompt();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : t('login.googleFailed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full">
      {googleClientId && Capacitor.getPlatform() !== 'android' ? (
        <div
          ref={googleBtnRef}
          className="flex min-h-12 w-full items-center justify-center overflow-hidden"
        />
      ) : (
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleFallback()}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-border bg-surface px-4 text-sm font-bold text-text shadow-card transition-colors hover:bg-app-bg disabled:cursor-wait disabled:opacity-60"
        >
          <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
            <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
            <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
          </svg>
          <span>{t('login.googleSignIn')}</span>
        </button>
      )}
    </div>
  );
}

function RequestAccessForm({ onBack }: { onBack: () => void }) {
  const { lang } = useI18n();
  const [requestedRole, setRequestedRole] = useState<'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT'>('VENDOR');
  const [zones, setZones] = useState<PublicZone[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [doneMsg, setDoneMsg] = useState('');

  useEffect(() => {
    api.publicZones().then(setZones).catch(() => setZones([]));
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr('');
    setDoneMsg('');
    const form = new FormData(e.currentTarget);
    const fullName = String(form.get('fullName') ?? '').trim();
    const phone = String(form.get('phone') ?? '').trim();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const restaurantName = String(form.get('restaurantName') ?? '').trim();
    const zoneId = String(form.get('zoneId') ?? '').trim();
    const vehicleType = String(form.get('vehicleType') ?? 'BODA_BODA') as 'BODA_BODA' | 'BICYCLE' | 'ON_FOOT';

    setBusy(true);
    try {
      await api.submitRoleRequest({
        fullName,
        phone,
        ...(email ? { email } : {}),
        password,
        requestedRole,
        ...(requestedRole === 'VENDOR' ? { restaurantName: restaurantName || undefined, zoneId: zoneId || undefined } : {}),
        ...(requestedRole === 'DELIVERY_AGENT' ? { vehicleType } : {}),
      });
      setDoneMsg(
        lang === 'en'
          ? 'Your request has been submitted. An Admin will review and approve your account soon.'
          : 'Ombi lako limetumwa. Admin atalikagua na kukuidhinisha hivi karibuni.',
      );
      (e.currentTarget as HTMLFormElement).reset();
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : (lang === 'en' ? 'Failed to submit request.' : 'Imeshindikana kutuma ombi.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1 text-center">
        <h2 className="font-display text-lg font-extrabold text-text">
          {lang === 'en' ? 'Request Management Account' : 'Omba Akaunti ya ODA Management'}
        </h2>
        <p className="text-xs text-text-muted">
          {lang === 'en'
            ? 'Choose your role. Your account will be activated after Admin approval.'
            : 'Chagua aina ya akaunti. Akaunti itawashwa baada ya idhinisho la Admin.'}
        </p>
      </div>

      <label className="block space-y-1 text-xs font-semibold text-text-secondary">
        <span>{lang === 'en' ? 'Requested role' : 'Aina ya akaunti (Role)'}</span>
        <select
          value={requestedRole}
          onChange={e => setRequestedRole(e.target.value as 'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT')}
          className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm font-semibold text-text"
        >
          <option value="VENDOR">{lang === 'en' ? 'Vendor (Restaurant)' : 'Vendor (Mgahawa)'}</option>
          <option value="DELIVERY_AGENT">{lang === 'en' ? 'Delivery Agent (Rider)' : 'Delivery Agent (Msafirishaji)'}</option>
          <option value="REFERRAL_AGENT">{lang === 'en' ? 'Referral Agent' : 'Wakala wa Rufaa (Referral)'}</option>
        </select>
      </label>

      <label className="block space-y-1 text-xs font-semibold text-text-secondary">
        <span>{lang === 'en' ? 'Full name' : 'Jina kamili'}</span>
        <input name="fullName" required minLength={2} placeholder="Asha Juma" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
      </label>

      <label className="block space-y-1 text-xs font-semibold text-text-secondary">
        <span>{lang === 'en' ? 'Phone number' : 'Namba ya simu'}</span>
        <input name="phone" required placeholder="+2557XXXXXXXX" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
      </label>

      <label className="block space-y-1 text-xs font-semibold text-text-secondary">
        <span>{lang === 'en' ? 'Email (optional)' : 'Barua pepe (hiari)'}</span>
        <input name="email" type="email" placeholder="jina@mfano.com" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
      </label>

      {requestedRole === 'VENDOR' && (
        <div className="space-y-3 rounded-2xl border border-border bg-app-bg p-3">
          <label className="block space-y-1 text-xs font-semibold text-text-secondary">
            <span>{lang === 'en' ? 'Restaurant name' : 'Jina la mgahawa'}</span>
            <input name="restaurantName" required minLength={2} placeholder="Mama Neema Kitchen" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
          </label>
          {zones.length > 0 && (
            <label className="block space-y-1 text-xs font-semibold text-text-secondary">
              <span>{lang === 'en' ? 'Campus / Zone' : 'Eneo / Kampasi'}</span>
              <select name="zoneId" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text">
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {requestedRole === 'DELIVERY_AGENT' && (
        <label className="block space-y-1 text-xs font-semibold text-text-secondary">
          <span>{lang === 'en' ? 'Vehicle type' : 'Chombo cha usafiri'}</span>
          <select name="vehicleType" className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text">
            <option value="BODA_BODA">Boda Boda</option>
            <option value="BICYCLE">{lang === 'en' ? 'Bicycle' : 'Baiskeli'}</option>
            <option value="ON_FOOT">{lang === 'en' ? 'On foot' : 'Kwa miguu'}</option>
          </select>
        </label>
      )}

      <label className="block space-y-1 text-xs font-semibold text-text-secondary">
        <span>{lang === 'en' ? 'Password (min 8 chars)' : 'Nenosiri (angalau herufi 8)'}</span>
        <PasswordInput name="password" required minLength={8} className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text" />
      </label>

      {err && <p role="alert" className="rounded-xl border border-error/25 bg-error/10 px-3 py-2 text-xs font-semibold text-error">{err}</p>}
      {doneMsg && <p role="status" className="rounded-xl border border-brand-green/30 bg-brand-green/10 px-3 py-2 text-xs font-semibold text-brand-green">{doneMsg}</p>}

      <button
        type="submit"
        disabled={busy}
        className="min-h-12 w-full rounded-full bg-brand-primary text-sm font-bold text-surface transition-colors hover:bg-brand-green disabled:opacity-60"
      >
        {busy ? (lang === 'en' ? 'Submitting…' : 'Inatuma…') : (lang === 'en' ? 'Submit Request' : 'Tuma Ombi la Akaunti')}
      </button>

      <button
        type="button"
        onClick={onBack}
        className="block min-h-11 w-full text-center text-xs font-bold text-brand-primary underline underline-offset-2"
      >
        {lang === 'en' ? 'Back to Sign in' : 'Rudi kwenye Ingia'}
      </button>
    </form>
  );
}

export default function App() {
  const { t, lang } = useI18n();
  const [route, setRoute] = useState(readRoute);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => !getToken());
  const [loginError, setLoginError] = useState('');
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState(() => consumeSessionExpiredNotice());
  const [forbiddenAlert, setForbiddenAlert] = useState('');
  const [suspendedNotice, setSuspendedNotice] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [toast, setToast] = useState('');

  const navigate = useCallback((path: string, replace = false) => {
    if (replace) window.history.replaceState({}, '', path);
    else window.history.pushState({}, '', path);
    setRoute(readRoute());
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(c => (c === msg ? '' : c)), 3500);
  }, []);

  const defaultTab = (role: string) =>
    role === 'VENDOR' ? 'vendor-overview'
      : role === 'DELIVERY_AGENT' ? 'delivery-overview'
        : role === 'REFERRAL_AGENT' ? 'ref-overview'
          : 'overview';

  const allowedTabsForRole = (role: string) =>
    role === 'VENDOR' ? ['vendor-overview', 'vendor-orders', 'vendor-menu', 'vendor-reports', 'account']
      : role === 'DELIVERY_AGENT' ? ['delivery-overview', 'delivery', 'delivery-earnings', 'account']
        : role === 'REFERRAL_AGENT' ? ['ref-overview', 'ref-link', 'ref-list', 'ref-wallet', 'account']
          : ['overview', 'orders', 'users', 'payments', 'referrals', 'alerts', 'zones', 'settings', 'account'];

  useEffect(() => {
    registerApiAuthHandlers({
      getCurrentTab: () => activeTabRef.current,
      onUnauthorized: () => {
        setUser(null);
        setForbiddenAlert('');
        const notice = consumeSessionExpiredNotice() || t('login.sessionExpired');
        setSessionExpiredMsg(notice);
        navigate('/login', true);
      },
      onForbidden: msg => {
        setForbiddenAlert(msg);
        window.setTimeout(() => setForbiddenAlert(current => (current === msg ? '' : current)), 5000);
      },
      onAccountSuspended: msg => {
        setSuspendedNotice(msg || 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada.');
      },
    });
    return () => registerApiAuthHandlers({});
  }, [navigate, t]);

  useEffect(() => {
    if (!getToken()) return;
    api.me()
      .then(profile => {
        if (!allowedRoles.has(profile.role)) { clearToken(); return; }
        setUser(profile);
        setActiveTab(defaultTab(profile.role));
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
          clearToken();
        }
      })
      .finally(() => setAuthReady(true));
  }, []);

  // Authenticated users visiting /login or ?landing=1 go straight to their dashboard.
  useEffect(() => {
    if (!authReady) return;
    if (user && (route.pathname === '/login' || route.forceLanding)) {
      navigate('/', true);
    }
  }, [authReady, navigate, route.forceLanding, route.pathname, user]);

  const finishLogin = useCallback((profile: User) => {
    if (!allowedRoles.has(profile.role)) {
      clearToken();
      setLoginError(t('login.noPermission'));
      return;
    }
    setSessionExpiredMsg('');
    setForbiddenAlert('');
    setUser(profile);
    const returnTo = consumeReturnTo();
    const validTabs = allowedTabsForRole(profile.role);
    const nextTab = returnTo?.tab && validTabs.includes(returnTo.tab) ? returnTo.tab : defaultTab(profile.role);
    setActiveTab(nextTab);
    navigate(returnTo?.pathname && returnTo.pathname !== '/login' ? returnTo.pathname : '/', true);
  }, [navigate, t]);

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoginError('');
    const form = new FormData(e.currentTarget);
    try {
      const profile = await api.login(String(form.get('identifier') ?? '').trim(), String(form.get('password') ?? ''));
      finishLogin(profile);
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : t('login.failed'));
    }
  }

  function logout() {
    clearToken();
    setUser(null);
    setActiveTab('overview');
    navigate('/login', true);
  }

  if (!authReady) {
    return <div className="grid min-h-screen place-items-center bg-app-bg text-sm font-semibold text-text-muted">{t('common.loading')}</div>;
  }

  // Unauthenticated routes
  const isKnownRoute = route.pathname === '/' || route.pathname === '/login';
  if (!isKnownRoute) {
    return (
      <>
        <OfflineBanner />
        <PwaUpdatePrompt />
        <div className="grid min-h-screen place-items-center bg-app-bg px-4 py-10">
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-border bg-surface p-7 text-center shadow-card">
            <span className="mx-auto inline-flex rounded-full bg-brand-primary px-3 py-1 text-xs font-extrabold text-brand-gold">404</span>
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-extrabold text-text">{t('error.notFoundTitle')}</h1>
              <p className="text-sm text-text-muted">{t('error.notFoundDetail')}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate(user ? '/' : '/login', true)}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-green"
            >
              {t(user ? 'common.goHome' : 'common.goLogin')}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!user) {
    const showLanding = route.pathname === '/' || route.forceLanding;
    if (showLanding) {
      return (
        <>
          <OfflineBanner />
          <PwaUpdatePrompt />
          <Suspense fallback={<div className="grid min-h-screen place-items-center bg-app-bg text-sm text-text-muted">{t('common.loading')}</div>}>
            <LandingPage onGoLogin={() => navigate('/login')} />
          </Suspense>
        </>
      );
    }

    return (
      <>
        <OfflineBanner />
        <PwaUpdatePrompt />
        <div className="grid min-h-screen place-items-center bg-app-bg px-4 py-8">
        <div className="w-full max-w-sm space-y-5 rounded-3xl border border-border bg-surface p-7 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={() => navigate('/')} className="inline-flex min-h-11 items-center rounded-xl" aria-label={t('common.goHome')}>
              <img src="/logo.svg" alt="ODA" decoding="async" className="h-11 w-auto shrink-0 object-contain" />
            </button>
            <LanguageSwitcher variant="light" />
          </div>
          {showRequestForm ? (
            <RequestAccessForm onBack={() => { setShowRequestForm(false); setLoginError(''); }} />
          ) : (
            <>
              <div className="space-y-1.5 text-center">
                <h1 className="font-display text-2xl font-extrabold text-text">{t('login.title')}</h1>
                <p className="text-xs text-text-muted">{t('login.subtitle')}</p>
              </div>
              <form onSubmit={handleLogin} className="space-y-3.5">
                <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                  <span>{t('login.identifierLabel')}</span>
                  <input
                    name="identifier"
                    required
                    placeholder="admin@oda.example"
                    className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text"
                  />
                </label>
                <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                  <span>{t('login.passwordLabel')}</span>
                  <PasswordInput
                    name="password"
                    required
                    className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text"
                  />
                </label>
                {sessionExpiredMsg && !loginError && (
                  <p role="alert" aria-live="polite" className="rounded-xl border border-warning/50 bg-warning/15 px-3 py-2 text-xs font-semibold text-text">
                    {sessionExpiredMsg}
                  </p>
                )}
                {loginError && (
                  <p role="alert" aria-live="assertive" className="rounded-xl border border-error/25 bg-error/10 px-3 py-2 text-xs font-semibold text-error">
                    {loginError}
                  </p>
                )}
                <button
                  type="submit"
                  className="min-h-12 w-full rounded-full bg-brand-primary text-sm font-bold text-surface transition-colors hover:bg-brand-green"
                >
                  {t('login.submit')}
                </button>
              </form>
              <div className="flex items-center gap-3 text-xs font-semibold text-text-muted" role="separator">
                <span className="h-px flex-1 bg-border" />
                <span>{t('login.or')}</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <ManagementGoogleButton onSuccess={finishLogin} onError={setLoginError} />
              <button
                type="button"
                onClick={() => { setShowRequestForm(true); setLoginError(''); }}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-brand-primary/30 bg-tint px-4 text-xs font-bold text-brand-primary transition-colors hover:bg-brand-primary hover:text-surface"
              >
                <UserPlus size={16} aria-hidden="true" />
                <span>{lang === 'en' ? 'Staff Request' : 'Ombi la Staff'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="block min-h-11 w-full text-center text-xs font-bold text-brand-primary underline underline-offset-2"
          >
            {t('login.viewLanding')}
          </button>
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      <OfflineBanner />
      <PwaUpdatePrompt />
      <AuthenticatedShell
        user={user}
        onUserUpdated={setUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        toast={toast}
        forbiddenAlert={forbiddenAlert}
        onAccountSuspended={msg => setSuspendedNotice(msg)}
        notify={notify}
        logout={logout}
      />
      {suspendedNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mgmt-suspended-title"
          className="fixed inset-0 z-[100] grid place-items-center bg-text/60 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-error/30 bg-surface p-6 text-center shadow-2xl">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-error/10 text-error">
              <AlertTriangle size={28} aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 id="mgmt-suspended-title" className="font-display text-lg font-extrabold text-text">
                {lang === 'en' ? 'Account Suspended' : 'Akaunti Imesitishwa'}
              </h2>
              <p className="text-sm text-text-secondary">{suspendedNotice}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSuspendedNotice('');
                logout();
              }}
              className="min-h-12 w-full rounded-full bg-error px-5 text-sm font-bold text-surface hover:opacity-90"
            >
              {lang === 'en' ? 'Back to Sign in' : 'Rudi Kuingia'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function AuthenticatedShell({
  user,
  onUserUpdated,
  activeTab,
  setActiveTab,
  toast,
  forbiddenAlert,
  onAccountSuspended,
  notify,
  logout,
}: {
  user: User;
  onUserUpdated: (next: User) => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  toast: string;
  forbiddenAlert: string;
  onAccountSuspended: (msg: string) => void;
  notify: (msg: string) => void;
  logout: () => void;
}) {
  const { t } = useI18n();
  const notifs = useNotifications(user, onAccountSuspended);
  const [notifsOpen, setNotifsOpen] = useState(false);

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || 'O';

  const digits = user.phone.replace(/\D/g, '');
  const maskedPhone = digits.length >= 9 && !user.phone.startsWith('google:')
    ? `+255 ••• ••• ${digits.slice(-3)}`
    : (user.email ?? user.phone);

  const navItems: NavItem[] =
    user.role === 'VENDOR'
      ? [
          { id: 'vendor-overview', label: t('nav.overview'), icon: LayoutDashboard },
          { id: 'vendor-orders', label: t('nav.orders'), icon: ChefHat },
          { id: 'vendor-menu', label: t('nav.menu'), icon: Utensils },
          { id: 'vendor-reports', label: t('nav.reports'), icon: BarChart3 },
          { id: 'account', label: t('nav.profile'), icon: UserCircle },
        ]
      : user.role === 'DELIVERY_AGENT'
        ? [
            { id: 'delivery-overview', label: t('nav.overview'), icon: LayoutDashboard },
            { id: 'delivery', label: t('nav.trips'), icon: Bike },
            { id: 'delivery-earnings', label: t('nav.earnings'), icon: Wallet },
            { id: 'account', label: t('nav.profile'), icon: UserCircle },
          ]
        : user.role === 'REFERRAL_AGENT'
          ? [
              { id: 'ref-overview', label: t('nav.overview'), icon: LayoutDashboard },
              { id: 'ref-link', label: t('nav.linkQr'), icon: Link2 },
              { id: 'ref-list', label: t('nav.referrals'), icon: Users },
              { id: 'ref-wallet', label: t('nav.wallet'), icon: Wallet },
              { id: 'account', label: t('nav.profile'), icon: UserCircle },
            ]
          : [
              { id: 'overview', label: t('nav.overview'), icon: LayoutDashboard },
              { id: 'orders', label: t('nav.orders'), icon: ClipboardList },
              { id: 'users', label: t('nav.users'), icon: Users },
              { id: 'payments', label: t('nav.payments'), icon: CreditCard },
              { id: 'referrals', label: t('nav.commissions'), icon: Wallet },
              { id: 'alerts', label: t('nav.alerts'), icon: AlertTriangle },
              { id: 'zones', label: t('nav.zones'), icon: MapPin },
              { id: 'settings', label: t('nav.settings'), icon: Settings },
              { id: 'account', label: t('nav.profile'), icon: UserCircle },
            ];

  const centerActionTab = user.role === 'VENDOR' ? 'vendor-menu' : user.role === 'DELIVERY_AGENT' ? 'delivery' : user.role === 'REFERRAL_AGENT' ? 'ref-link' : 'orders';
  const centerActionLabel = user.role === 'VENDOR' ? t('nav.addMenuAction') : user.role === 'DELIVERY_AGENT' ? t('nav.trips') : user.role === 'REFERRAL_AGENT' ? t('nav.shareLinkAction') : t('nav.orders');
  const headerSubtitle = user.role === 'VENDOR' ? t('sub.vendor') : user.role === 'DELIVERY_AGENT' ? t('sub.delivery') : user.role === 'REFERRAL_AGENT' ? t('sub.referral') : t('sub.admin');

  const currentTab = navItems.some(n => n.id === activeTab) ? activeTab : navItems[0]!.id;
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;
  const centerActive = currentTab === centerActionTab;
  const hasWalletHero =
    (user.role === 'VENDOR' && currentTab === 'vendor-overview') ||
    (user.role === 'DELIVERY_AGENT' && (currentTab === 'delivery-overview' || currentTab === 'delivery-earnings')) ||
    (user.role === 'REFERRAL_AGENT' && currentTab === 'ref-overview');
  const hideMobileBanner = hasWalletHero || currentTab === 'account' || (user.role === 'DELIVERY_AGENT' && currentTab === 'delivery');
  const mobileTitle = currentTab === 'account' ? t('nav.profile') : currentTab === 'delivery' ? t('nav.trips') : 'ODA';

  return (
    <div className="min-h-screen bg-app-bg md:flex">
      {/* Desktop Left Sidebar (White) */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-border bg-surface p-4 md:flex">
        <div className="space-y-6">
          <div className="flex flex-col items-start gap-2 px-1">
            <img src="/logo.svg" alt="ODA" decoding="async" className="h-8 w-auto shrink-0 object-contain" />
            <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-primary">
              {user.role}
            </span>
          </div>

          <nav className="space-y-1" aria-label={t('common.sidebarAria')}>
            {navItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
                  currentTab === id
                    ? 'bg-brand-primary text-surface shadow-card'
                    : 'text-text-secondary hover:bg-tint hover:text-brand-primary'
                }`}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-border bg-tint p-3.5">
            <p className="text-xs font-bold text-brand-primary">{t('common.securityTitle')}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-text-muted">{t('common.securityBody')}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface text-xs font-bold text-text-secondary hover:border-error/40 hover:text-error"
          >
            <LogOut size={15} aria-hidden="true" /> {t('common.logout')}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Desktop Header Bar */}
        <header className="sticky top-0 z-20 hidden items-center justify-between gap-4 border-b border-border bg-surface px-6 py-3 md:flex">
          <div className="min-w-0">
            <h1 className="truncate font-display text-lg font-extrabold text-text">{t('common.welcomeBack')} {firstName}!</h1>
            <p className="truncate text-xs text-text-muted">{headerSubtitle}</p>
          </div>

          <div className="flex items-center gap-3">
            <LanguageSwitcher variant="light" />
            <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border bg-app-bg px-3 text-xs font-bold text-text">
              <Calendar size={14} className="text-brand-primary" aria-hidden="true" /> {t('common.thisWeek')}
            </span>

            <div className="hidden items-center gap-2 rounded-full border border-border bg-app-bg px-3.5 lg:flex">
              <Search size={15} className="text-text-muted" aria-hidden="true" />
              <input
                type="search"
                aria-label={t('common.search')}
                placeholder={t('common.searchPlaceholder')}
                className="min-h-11 w-44 bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setNotifsOpen(true)}
              aria-label={t('common.notifications')}
              className="relative grid size-11 place-items-center rounded-full border border-border bg-surface text-text hover:bg-tint"
            >
              <Bell size={18} aria-hidden="true" />
              {notifs.unreadCount > 0 && (
                <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-brand-accent px-1 text-[9px] font-bold leading-4 text-surface">
                  {notifs.unreadCount > 9 ? '9+' : notifs.unreadCount}
                </span>
              )}
            </button>

            <button type="button" onClick={() => setActiveTab('account')} className="flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-3 hover:bg-tint">
              {user.avatarUrl ? (
                <img src={resolveMediaUrl(user.avatarUrl, api.apiUrl) ?? ''} alt={user.fullName} loading="lazy" decoding="async" className="aspect-square size-8 rounded-full border border-brand-gold object-cover" />
              ) : (
                <span className="grid size-11 place-items-center rounded-full border border-brand-gold bg-brand-primary text-xs font-bold text-surface">
                  {initials}
                </span>
              )}
              <span className="hidden text-xs font-bold text-text xl:inline">{user.fullName}</span>
            </button>
          </div>
        </header>

        {/* Mobile Top Bar (< 768px): compact on Wasifu & Delivery Safari, curved hero banner otherwise */}
        {hasWalletHero ? null : hideMobileBanner ? (
          <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2.5 md:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <img src="/logo.svg" alt="ODA" decoding="async" className="h-6 w-auto shrink-0 object-contain" />
              <span className="truncate font-display text-base font-extrabold text-text">{mobileTitle}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <LanguageSwitcher variant="light" />
              <button
                type="button"
                onClick={() => setNotifsOpen(true)}
                aria-label={t('common.notifications')}
                className="relative grid size-11 place-items-center rounded-full border border-border bg-app-bg text-text"
              >
                <Bell size={17} aria-hidden="true" />
                {notifs.unreadCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-brand-accent px-1 text-[9px] font-bold leading-4 text-surface">
                    {notifs.unreadCount > 9 ? '9+' : notifs.unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={logout}
                aria-label={t('common.logout')}
                className="grid size-11 place-items-center rounded-full border border-border bg-app-bg text-text"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
          </header>
        ) : (
          <header
            style={{ backgroundImage: "url('/oda-bg1.png')" }}
            className="relative overflow-hidden rounded-b-[28px] bg-brand-primary bg-cover bg-center px-5 pb-6 pt-4 text-surface md:hidden"
          >
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand-primary/90 via-brand-primary/85 to-brand-primary/95"
              aria-hidden="true"
            />
            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-xl bg-surface/95 px-2 py-1 shadow-card">
                  <img src="/logo.svg" alt="ODA" decoding="async" className="h-6 w-auto shrink-0 object-contain" />
                </span>
                <div className="flex items-center gap-1.5">
                  <LanguageSwitcher variant="dark" />
                  <button
                    type="button"
                    onClick={() => setNotifsOpen(true)}
                    aria-label={t('common.notifications')}
                    className="relative grid size-11 place-items-center rounded-full bg-surface/15 text-surface backdrop-blur-sm"
                  >
                    <Bell size={18} aria-hidden="true" />
                    {notifs.unreadCount > 0 && (
                      <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-brand-accent px-1 text-[9px] font-bold leading-4 text-surface">
                        {notifs.unreadCount > 9 ? '9+' : notifs.unreadCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    aria-label={t('common.logout')}
                    className="grid size-11 place-items-center rounded-full bg-surface/15 text-surface backdrop-blur-sm"
                  >
                    <LogOut size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex flex-col items-center text-center">
                <button type="button" onClick={() => setActiveTab('account')} aria-label={t('common.openProfile')} className="rounded-full">
                  {user.avatarUrl ? (
                    <img src={resolveMediaUrl(user.avatarUrl, api.apiUrl) ?? ''} alt={user.fullName} loading="lazy" decoding="async" className="aspect-square size-16 rounded-full border-2 border-brand-gold object-cover shadow-card" />
                  ) : (
                    <span className="grid size-16 place-items-center rounded-full border-2 border-brand-gold bg-surface/15 font-display text-xl font-extrabold text-surface shadow-card">
                      {initials}
                    </span>
                  )}
                </button>
                <h1 className="mt-2.5 font-display text-xl font-extrabold text-surface">{user.fullName}</h1>
                <p className="mt-0.5 text-xs text-surface/85">{maskedPhone}</p>
                <span className="mt-2 rounded-full border border-brand-gold/50 bg-surface/10 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-surface">
                  {user.role.replace(/_/g, ' ')}
                </span>
              </div>
            </div>
          </header>
        )}

        <MobileNotificationBanner
          item={notifs.banner}
          onOpen={() => {
            if (notifs.banner) notifs.markRead(notifs.banner.id);
            setNotifsOpen(true);
          }}
          onDismiss={notifs.dismissBanner}
        />

        <NotificationsDrawer
          open={notifsOpen}
          items={notifs.items}
          readSet={notifs.readSet}
          unreadCount={notifs.unreadCount}
          onClose={() => setNotifsOpen(false)}
          onMarkRead={notifs.markRead}
          onMarkAllRead={notifs.markAllRead}
          onSelectTab={setActiveTab}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 pb-28 pt-5 md:px-6 md:pb-8">
          {forbiddenAlert && (
            <div role="alert" aria-live="assertive" className="rounded-xl border border-error/35 bg-error/10 px-4 py-2.5 text-sm font-bold text-error">
              {forbiddenAlert}
            </div>
          )}
          {toast && (
            <div role="status" className="rounded-xl border border-success/30 bg-success/15 px-4 py-2.5 text-sm font-bold text-brand-green">
              {toast}
            </div>
          )}

          {currentTab === 'account' ? (
            <AccountView user={user} onUserUpdated={onUserUpdated} notify={notify} />
          ) : user.role === 'VENDOR' ? (
            <VendorView
              tab={currentTab}
              notify={notify}
              user={user}
              unreadCount={notifs.unreadCount}
              onOpenNotifs={() => setNotifsOpen(true)}
              onNavigate={setActiveTab}
            />
          ) : user.role === 'DELIVERY_AGENT' ? (
            <DeliveryView
              tab={currentTab}
              notify={notify}
              user={user}
              unreadCount={notifs.unreadCount}
              onOpenNotifs={() => setNotifsOpen(true)}
              onNavigate={setActiveTab}
            />
          ) : user.role === 'REFERRAL_AGENT' ? (
            <ReferralView
              tab={currentTab}
              notify={notify}
              user={user}
              unreadCount={notifs.unreadCount}
              onOpenNotifs={() => setNotifsOpen(true)}
              onNavigate={setActiveTab}
            />
          ) : (
            <AdminView section={currentTab} role={user.role} notify={notify} onNavigate={setActiveTab} />
          )}
        </main>

        {/* Mobile Fixed Bottom Nav with raised circular center button */}
        <nav
          aria-label={t('common.mainNavAria')}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-card md:hidden"
        >
          <div className="flex items-center justify-around px-2 py-1.5">
            {navItems.slice(0, 2).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold ${
                  currentTab === id ? 'text-brand-primary' : 'text-text-muted'
                }`}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}

            <button
              type="button"
              aria-label={centerActionLabel}
              title={centerActionLabel}
              onClick={() => setActiveTab(centerActionTab)}
              className={`-mt-6 grid size-14 shrink-0 place-items-center rounded-full border-4 border-app-bg text-surface shadow-card transition-colors ${
                centerActive ? 'bg-brand-accent' : 'bg-brand-primary'
              }`}
            >
              <Plus size={24} strokeWidth={2.5} aria-hidden="true" />
            </button>

            {navItems.slice(2, 4).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold ${
                  currentTab === id ? 'text-brand-primary' : 'text-text-muted'
                }`}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
