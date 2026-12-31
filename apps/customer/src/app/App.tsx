import { ArrowUpRight, ClipboardList, House, ShoppingBag, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider, useLocation, useSearchParams } from 'react-router';
import { LanguageProvider, LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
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

  return <div className="relative mx-auto min-h-screen w-full max-w-[430px] overflow-x-clip bg-background shadow-xl">
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3">{t('shell.skipToContent')}</a>
    <OfflineBanner />
    {!home && !profile && !fullScreen && <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-border/60 bg-surface px-4 py-2">
      <Link to="/" aria-label={t('shell.homeAria')} className="inline-flex min-h-11 items-center"><Logo className="h-7 w-auto" /></Link>
      <LanguageSwitcher variant="light" />
    </header>}
    <main id="main" className={fullScreen ? '' : home || profile ? 'pb-24' : 'px-4 pb-28 pt-4'}><Outlet /></main>
    <span className="sr-only" role="status">{cartFeedback}</span>
    {toast && <div role="status" className="fixed inset-x-0 bottom-24 z-50 mx-auto w-fit max-w-[390px] rounded-full bg-brand-secondary px-4 py-2.5 text-sm font-bold text-surface shadow-lg shadow-text/30">{toast}</div>}
    {!fullScreen && <nav aria-label={t('nav.mainAria')} className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-8px] shadow-text/20">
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
    const fade = window.setTimeout(() => setPhase('fade'), 1500);
    const done = window.setTimeout(() => setPhase('done'), 1900);
    return () => { window.clearTimeout(fade); window.clearTimeout(done); };
  }, []);
  if (phase === 'done') return null;
  return <div role="status" aria-label={t('shell.splashAria')} className={`fixed inset-0 z-[60] grid place-items-center bg-surface transition-opacity duration-300 motion-reduce:transition-none ${phase === 'fade' ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
    <img
      src="/logo-wordmark@2x.png"
      srcSet="/logo-wordmark@2x.png 1x, /logo-wordmark@3x.png 2x"
      width={360}
      height={186}
      alt="ODA"
      className="h-auto w-44 object-contain"
    />
  </div>;
}

function Root() { return <CatalogProvider><CustomerProvider><Splash /><PwaUpdatePrompt /><Shell /></CustomerProvider></CatalogProvider>; }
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
