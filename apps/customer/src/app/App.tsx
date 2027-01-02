import { AlertTriangle, ArrowUpRight, Bell, ClipboardList, House, ShoppingBag, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider, useLocation, useNavigate, useSearchParams } from 'react-router';
import { LanguageProvider, LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { api, clearAuth, getToken, registerCustomerAuthHandlers } from '../lib/api';
import { CatalogProvider } from './catalog';
import { ErrorBoundary, RouteError } from './ErrorBoundary';
import { CustomerProvider, useCustomer } from './state';
import { OfflineBanner, PwaUpdatePrompt } from './SystemBanners';
import { Empty, Logo, primary, Skeleton } from './ui';
import { Home, RestaurantPage } from './browse';
import { Cart, Checkout, Orders, Tracking } from './orders';
import { OtpStep, PasswordAuth, PaymentPrefStep, PermissionsStep, PhoneStep, ReferralCapture } from './onboarding';
import { Profile } from './profile';
import { QrScreen } from './qr';
import { ReferralAgentPage } from './referral';

const navigation: { to: string; key: TranslationKey; isCart?: boolean; icon: typeof House }[] = [
  { to: '/', key: 'nav.home', icon: House },
  { to: '/oda', key: 'nav.orders', icon: ClipboardList },
  { to: '/kikapu', key: 'nav.cart', isCart: true, icon: ShoppingBag },
  { to: '/wasifu', key: 'nav.profile', icon: UserRound },
];

const fullScreenRoutes = ['/ingia', '/jisajili', '/otp', '/malipo-kwanza', '/ruhusa', '/qr'];

function Shell() {
  const { count, cartFeedback, setPendingRef, toast } = useCustomer();
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const home = pathname === '/';
  const profile = pathname === '/wasifu' || pathname === '/wakala';
  const fullScreen = fullScreenRoutes.includes(pathname) || pathname.startsWith('/r/');
  const refParam = search.get('r');

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    if (refParam) setPendingRef(refParam);
  }, [refParam, setPendingRef]);

  return <div className="relative min-h-screen w-full overflow-x-clip bg-background md:mx-auto md:max-w-[430px] md:shadow-xl">
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3">{t('shell.skipToContent')}</a>
    <OfflineBanner />
    {!home && !profile && !fullScreen && <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-border/60 bg-surface px-4 py-2">
      <Link to="/" aria-label={t('shell.homeAria')} className="inline-flex min-h-11 items-center"><Logo className="h-7 w-auto" /></Link>
      <LanguageSwitcher variant="light" />
    </header>}
    <main id="main" className={fullScreen ? '' : home ? 'min-h-screen bg-surface pb-24' : profile ? 'pb-24' : 'px-4 pb-28 pt-4'}><Outlet /></main>
    <span className="sr-only" role="status">{cartFeedback}</span>
    {toast && <div role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto w-fit max-w-[calc(100vw-2rem)] rounded-full bg-brand-secondary px-4 py-2.5 text-sm font-bold text-surface shadow-lg shadow-text/30 md:max-w-[390px]">{toast}</div>}
    {!fullScreen && <nav aria-label={t('nav.mainAria')} className="fixed bottom-0 inset-x-0 z-30 w-full border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-8px] shadow-text/20 md:left-1/2 md:right-auto md:max-w-[430px] md:-translate-x-1/2">
      <div className="grid grid-cols-4 gap-1 px-2 py-1.5">
        {navigation.map(({ to, key, isCart, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold ${isActive ? 'text-brand-secondary' : 'text-muted hover:bg-background'}`}>
          {({ isActive }) => <>
            <span className={`relative grid h-7 w-12 place-items-center rounded-full ${isActive ? 'bg-brand-secondary text-surface' : ''}`}>
              <Icon size={19} strokeWidth={2} />
              {isCart && count > 0 && <span className="absolute -right-1 -top-1.5 min-w-5 rounded-full bg-brand-primary px-1 text-center text-xs font-bold text-surface">{count}</span>}
            </span>
            <span>{t(key)}</span>
          </>}
        </NavLink>)}
      </div>
    </nav>}
  </div>;
}

function Splash() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'show' | 'fade' | 'done'>(() => sessionStorage.getItem('oda-splash') ? 'done' : 'show');
  useEffect(() => {
    if (phase === 'done') return;
    sessionStorage.setItem('oda-splash', '1');
    const fade = window.setTimeout(() => setPhase('fade'), 850);
    const done = window.setTimeout(() => setPhase('done'), 1150);
    return () => { window.clearTimeout(fade); window.clearTimeout(done); };
  }, []);
  if (phase === 'done') return null;
  return <div role="status" aria-label={t('shell.splashAria')} className={`fixed inset-0 z-[60] grid place-items-center bg-surface transition-opacity duration-300 motion-reduce:transition-none ${phase === 'fade' ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
    <img src="/logo.svg" alt="ODA" className="h-auto w-40 object-contain" />
  </div>;
}

function CustomerRealtimeLayer() {
  const { user, logout, refreshOrders } = useCustomer();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const [banner, setBanner] = useState<{ title: string; message: string; orderRef?: string } | null>(null);
  const [suspendedMsg, setSuspendedMsg] = useState('');
  const seenNotifIds = useRef<Set<string>>(new Set());
  const seededRef = useRef(false);

  useEffect(() => {
    registerCustomerAuthHandlers({
      onAccountSuspended: msg => {
        setSuspendedMsg(msg || (lang === 'en'
          ? 'Your account has been suspended by Admin. Please contact support.'
          : 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada.'));
      },
    });
    return () => registerCustomerAuthHandlers({});
  }, [lang]);

  useEffect(() => {
    if (!user) {
      seededRef.current = false;
      seenNotifIds.current.clear();
      return;
    }
    const token = getToken();
    if (!token) return;

    const checkNotifs = async () => {
      try {
        const list = await api.accountNotifications();
        if (!seededRef.current) {
          seededRef.current = true;
          for (const n of list) seenNotifIds.current.add(n.id);
          return;
        }
        const fresh = list.find(n => !seenNotifIds.current.has(n.id));
        for (const n of list) seenNotifIds.current.add(n.id);
        if (fresh) {
          setBanner({ title: fresh.title, message: fresh.message });
        }
      } catch {
        /* ACCOUNT_INACTIVE is handled globally by registerCustomerAuthHandlers */
      }
    };

    void checkNotifs();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkNotifs();
        void api.me().catch(() => undefined);
      }
    }, 10_000);

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`${api.apiUrl}/api/events/stream?token=${encodeURIComponent(token)}`);
        es.addEventListener('update', evt => {
          try {
            const payload = JSON.parse(String((evt as MessageEvent).data ?? '{}')) as {
              type?: string;
              title?: string;
              message?: string;
              customerId?: string;
              orderRef?: string;
              status?: string;
            };
            if (payload.type === 'account.suspended') {
              clearAuth();
              setSuspendedMsg(payload.message || (lang === 'en'
                ? 'Your account has been suspended by Admin. Please contact support.'
                : 'Akaunti yako imesitishwa na Admin. Tafadhali wasiliana na timu ya msaada.'));
              return;
            }
            if (payload.type === 'announcement.created' && payload.title) {
              setBanner({ title: payload.title, message: payload.message ?? '' });
              void checkNotifs();
              return;
            }
            if (payload.type === 'order.updated' && payload.customerId === user.id) {
              void refreshOrders(true);
              setBanner({
                title: payload.orderRef ? `${lang === 'en' ? 'Order Update' : 'Taarifa ya Oda'}: ${payload.orderRef}` : (lang === 'en' ? 'Order Updated' : 'Oda Imesasishwa'),
                message: payload.status ? `${lang === 'en' ? 'Status' : 'Hali'}: ${payload.status}` : (payload.message ?? ''),
                orderRef: payload.orderRef,
              });
            }
          } catch {
            /* ignore malformed SSE payload */
          }
        });
      } catch {
        /* fallback to polling */
      }
    }

    return () => {
      window.clearInterval(poll);
      es?.close();
    };
  }, [lang, refreshOrders, user]);

  useEffect(() => {
    if (!banner) return;
    const tmr = window.setTimeout(() => setBanner(null), 6500);
    return () => window.clearTimeout(tmr);
  }, [banner]);

  return <>
    {banner && (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-3 top-3 z-[70] mx-auto flex max-w-[406px] items-start gap-3 rounded-2xl border border-brand-secondary/30 bg-surface p-3.5 shadow-xl shadow-text/15"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-secondary/10 text-brand-secondary">
          <Bell size={18} aria-hidden="true" />
        </span>
        <button
          type="button"
          onClick={() => {
            const ref = banner.orderRef;
            setBanner(null);
            if (ref) navigate(`/oda/${encodeURIComponent(ref)}`);
          }}
          className="min-w-0 flex-1 text-left"
        >
          <p className="truncate text-xs font-extrabold text-text">{banner.title}</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted">{banner.message}</p>
        </button>
        <button
          type="button"
          onClick={() => setBanner(null)}
          aria-label={lang === 'en' ? 'Close' : 'Funga'}
          className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-background"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    )}

    {suspendedMsg && (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cust-suspended-title"
        className="fixed inset-0 z-[100] grid place-items-center bg-text/60 px-4 backdrop-blur-sm"
      >
        <div className="w-full max-w-sm space-y-4 rounded-3xl border border-error/30 bg-surface p-6 text-center shadow-2xl">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-error/10 text-error">
            <AlertTriangle size={28} aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 id="cust-suspended-title" className="text-lg font-extrabold text-text">
              {lang === 'en' ? 'Account Suspended' : 'Akaunti Imesitishwa'}
            </h2>
            <p className="text-sm text-muted">{suspendedMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSuspendedMsg('');
              logout();
              navigate('/ingia', { replace: true });
            }}
            className="min-h-12 w-full rounded-full bg-error px-5 text-sm font-bold text-surface"
          >
            {lang === 'en' ? 'Back to Sign in' : 'Rudi Kuingia'}
          </button>
        </div>
      </div>
    )}
  </>;
}

function Root() { return <CatalogProvider><CustomerProvider><Splash /><PwaUpdatePrompt /><CustomerRealtimeLayer /><Shell /></CustomerProvider></CatalogProvider>; }
function NotFound() {
  const { t } = useI18n();
  return <div className="space-y-3 py-6">
    <p className="mx-auto w-fit rounded-full bg-brand-secondary px-3 py-1 text-xs font-extrabold text-warning">404</p>
    <Empty title={t('error.notFoundTitle')} detail={t('error.notFoundDetail')} action={<Link to="/" className={primary}>{t('error.goHome')} <ArrowUpRight size={16} /></Link>} />
  </div>;
}
const router = createBrowserRouter([
  { path: '/', Component: Root, errorElement: <RouteError />, HydrateFallback: Skeleton, children: [
    { index: true, Component: Home },
    { path: 'mgahawa/:id', Component: RestaurantPage },
    { path: 'kikapu', Component: Cart },
    { path: 'kikapu/malipo', Component: Checkout },
    { path: 'oda', Component: Orders },
    { path: 'oda/:ref', Component: Tracking },
    { path: 'wasifu', Component: Profile },
    { path: 'wakala', Component: ReferralAgentPage },
    { path: 'qr', Component: QrScreen },
    { path: 'ingia', Component: PhoneStep },
    { path: 'otp', Component: OtpStep },
    { path: 'malipo-kwanza', Component: PaymentPrefStep },
    { path: 'ruhusa', Component: PermissionsStep },
    { path: 'jisajili', Component: PasswordAuth },
    { path: 'r/:code', Component: ReferralCapture },
    { path: '*', Component: NotFound },
  ] },
]);

export default function App() { return <LanguageProvider><ErrorBoundary><RouterProvider router={router} /></ErrorBoundary></LanguageProvider>; }
