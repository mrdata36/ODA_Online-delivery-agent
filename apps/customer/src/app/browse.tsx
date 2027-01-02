import { AlertTriangle, ArrowRight, Bike, Check, ChevronDown, ChevronRight, Clock3, LocateFixed, MapPin, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { haversineKm, etaRange, type Point } from '../lib/geo';
import { campuses, homeCategories, matchesHomeCategory, prepMinutes, priceOf, type CampusId, type HomeCategory, type Item } from '../lib/constants';
import { useCatalog } from './catalog';
import { MapBackdrop } from './map';
import { orderStatusLabel, tzs, useCustomer } from './state';
import { Back, Empty, ErrorMessage, FoodPhoto, HeartButton, Logo, panel, primary, RatingValue, RestaurantCard, RestaurantPageSkeleton, secondary, VendorCardSkeleton } from './ui';

type Zone = 'near' | 'vyuo' | 'mtaani';
const zones: { id: Zone; key: TranslationKey }[] = [{ id: 'near', key: 'home.zone.near' }, { id: 'vyuo', key: 'home.zone.vyuo' }, { id: 'mtaani', key: 'home.zone.mtaani' }];
const homeCategoryKeys: Record<HomeCategory, TranslationKey> = {
  Chakula: 'home.cat.chakula',
  'Chips & Kuku': 'home.cat.chipsKuku',
  Vinywaji: 'home.cat.vinywaji',
  Viungo: 'home.cat.viungo',
};

export function Home() {
  const { lang, t } = useI18n();
  const { campus, setCampusId, active, orders, user, reorderFromOrder, coords, geo, locate } = useCustomer();
  const { restaurants, items, status, error, errorCode, errorStatus, reload } = useCatalog();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<HomeCategory | null>(null);
  const [zone, setZone] = useState<Zone>('near');
  const [campusOpen, setCampusOpen] = useState(false);
  const [locationMode, setLocationMode] = useState<'campus' | 'local'>(() => {
    try { return localStorage.getItem('oda-location-mode') === 'local' ? 'local' : 'campus'; } catch { return 'campus'; }
  });
  const [localLabel, setLocalLabel] = useState<string>(() => {
    try { return localStorage.getItem('oda-local-label') ?? ''; } catch { return ''; }
  });
  const [customAreaInput, setCustomAreaInput] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const campusPickerRef = useRef<HTMLDivElement>(null);
  const campusBtnRef = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!campusOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (campusPickerRef.current && !campusPickerRef.current.contains(event.target as Node)) {
        setCampusOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCampusOpen(false);
        campusBtnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [campusOpen]);
  const reorderTarget = user && status === 'ready'
    ? (orders.find(o => o.status === 'DELIVERED' && o.items.length > 0) ?? orders.find(o => o.items.length > 0) ?? null)
    : null;
  const query = search.trim().toLocaleLowerCase('sw');
  const inArusha = coords ? restaurants.some(restaurant => restaurant.point && haversineKm(coords, restaurant.point) < 60) : false;
  const usingGps = Boolean(coords) && inArusha;
  const origin: Point = usingGps && coords ? coords : campus;
  const defaultLocalLabel = usingGps
    ? (lang === 'en' ? 'My location (GPS)' : 'Eneo langu (GPS)')
    : (lang === 'en' ? 'Local (Current area)' : 'Local (Mahali nilipo)');
  const activeLocationLabel = locationMode === 'local'
    ? (localLabel.trim() || defaultLocalLabel)
    : campus.name;
  const selectLocalGps = () => {
    setLocationMode('local');
    setLocalLabel('');
    setZone('near');
    try {
      localStorage.setItem('oda-location-mode', 'local');
      localStorage.removeItem('oda-local-label');
    } catch { /* storage unavailable */ }
    setCampusOpen(false);
    locate();
  };
  const selectLocalCustom = (raw: string) => {
    const cleaned = raw.trim().slice(0, 60);
    if (!cleaned) return;
    setLocationMode('local');
    setLocalLabel(cleaned);
    setCustomAreaInput('');
    setZone('near');
    try {
      localStorage.setItem('oda-location-mode', 'local');
      localStorage.setItem('oda-local-label', cleaned);
    } catch { /* storage unavailable */ }
    setCampusOpen(false);
  };
  const selectCampus = (id: CampusId) => {
    setLocationMode('campus');
    setCampusId(id);
    try { localStorage.setItem('oda-location-mode', 'campus'); } catch { /* storage unavailable */ }
    setCampusOpen(false);
  };
  const visible = restaurants
    .filter(restaurant => zone === 'near' || restaurant.area === (zone === 'vyuo' ? 'Vyuo' : 'Mtaani'))
    .filter(restaurant => {
      const matching = items.filter(item => item.restaurant === restaurant.id && matchesHomeCategory(item, category));
      if (!category && !query) return true;
      if (category && !matching.length) return false;
      return !query || `${restaurant.name} ${restaurant.cuisine}`.toLocaleLowerCase('sw').includes(query)
        || matching.some(item => item.name.toLocaleLowerCase('sw').includes(query));
    })
    .map(restaurant => {
      const hasCoords = restaurant.point
        && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)
        && Number.isFinite(restaurant.point.lat) && Number.isFinite(restaurant.point.lng);
      const rawKm = hasCoords && restaurant.point ? haversineKm(origin, restaurant.point) : undefined;
      const km = typeof rawKm === 'number' && Number.isFinite(rawKm) ? rawKm : undefined;
      const rawEta = km !== undefined ? etaRange(prepMinutes, km) : undefined;
      const eta = rawEta && Number.isFinite(rawEta[0]) && Number.isFinite(rawEta[1]) ? rawEta : undefined;
      return { restaurant, km, eta };
    })
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
  const mapPoints = visible.flatMap(({ restaurant }) => restaurant.point ? [{ id: restaurant.id, name: restaurant.name, ...restaurant.point }] : []);
  const pickZone = (next: Zone) => { setZone(next); if (next === 'near' && geo === 'idle') locate(); };
  const order = () => {
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const isNetwork = errorCode === 'NETWORK_ERROR';
  const isServer = errorCode === 'INTERNAL_ERROR' || errorStatus >= 500 || !error;
  return <div className="flex min-h-[calc(100dvh-5rem)] flex-col">
    <div
      className={`fixed inset-x-0 top-0 z-40 w-full px-4 pt-[max(0.75rem,env(safe-area-inset-top))] transition-colors duration-200 md:left-1/2 md:right-auto md:max-w-[430px] md:-translate-x-1/2 ${
        scrolled
          ? 'border-b border-border/60 bg-surface/95 pb-2.5 shadow-sm shadow-text/5 backdrop-blur-md'
          : 'pointer-events-none pb-2'
      }`}
    >
      <div ref={campusPickerRef} className="pointer-events-auto relative flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-border/60 bg-surface px-3 py-1.5 shadow-md shadow-text/10">
          <Logo className="h-6 w-auto" />
          <span className="h-6 w-px shrink-0 bg-border" aria-hidden="true" />
          <button
            ref={campusBtnRef}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={campusOpen}
            aria-labelledby="zone-caption"
            onClick={() => setCampusOpen(open => !open)}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl text-left"
          >
            <div className="min-w-0 flex-1">
              <span id="zone-caption" className="block text-[11px] font-semibold leading-tight text-muted">{t('home.whereAreYou')}</span>
              <span className="block truncate text-sm font-extrabold leading-tight text-text">{activeLocationLabel}</span>
            </div>
            <ChevronDown size={17} className={`ml-auto shrink-0 text-muted transition-transform duration-200 ${campusOpen ? 'rotate-180 text-brand-secondary' : ''}`} aria-hidden="true" />
          </button>
        </div>
        <LanguageSwitcher variant="light" className="shadow-md shadow-text/10" />
        {campusOpen && (
          <div className="absolute inset-x-0 top-[calc(100%+8px)] z-50 max-h-[70vh] overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-xl shadow-text/15">
            <div className="space-y-1.5">
              <p className="px-2 pt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted">
                {lang === 'en' ? 'Local / Current location' : 'Local / Mahali ulipo'}
              </p>
              <button
                type="button"
                onClick={selectLocalGps}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors ${locationMode === 'local' && !localLabel.trim() ? 'bg-brand-secondary/10 font-extrabold text-brand-secondary' : 'font-semibold text-text hover:bg-background'}`}
              >
                <LocateFixed size={16} className={`shrink-0 ${locationMode === 'local' && !localLabel.trim() ? 'text-brand-primary' : 'text-brand-secondary'}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{defaultLocalLabel}</span>
                {locationMode === 'local' && !localLabel.trim() && <Check size={16} className="shrink-0 text-brand-secondary" aria-hidden="true" />}
              </button>
              <form
                onSubmit={e => { e.preventDefault(); selectLocalCustom(customAreaInput); }}
                className="flex items-center gap-1.5 px-1"
              >
                <input
                  type="text"
                  value={customAreaInput}
                  onChange={e => setCustomAreaInput(e.target.value)}
                  placeholder={lang === 'en' ? 'Or type your area (e.g. Njiro, Sakina)' : 'Au andika mtaa wako (mf. Njiro, Sakina)'}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-xs font-medium text-text placeholder:text-muted focus:border-brand-secondary focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!customAreaInput.trim()}
                  className="min-h-10 shrink-0 rounded-xl bg-brand-secondary px-3 text-xs font-bold text-surface disabled:opacity-40"
                >
                  {lang === 'en' ? 'Use' : 'Tumia'}
                </button>
              </form>
              {locationMode === 'local' && localLabel.trim() && (
                <div className="flex items-center gap-2 rounded-xl bg-brand-secondary/10 px-3 py-2 text-xs font-bold text-brand-secondary">
                  <MapPin size={14} className="shrink-0 text-brand-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{localLabel}</span>
                  <Check size={14} className="shrink-0" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="my-2 h-px bg-border" aria-hidden="true" />
            <p className="px-2 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-muted">
              {lang === 'en' ? 'Campuses' : 'Vyuo'}
            </p>
            <ul role="listbox" aria-labelledby="zone-caption" className="space-y-1">
              {campuses.map(x => {
                const selected = locationMode === 'campus' && x.id === campus.id;
                return (
                  <li key={x.id} role="option" aria-selected={selected}>
                    <button
                      type="button"
                      onClick={() => selectCampus(x.id as CampusId)}
                      className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors ${selected ? 'bg-brand-secondary/10 font-extrabold text-brand-secondary' : 'font-semibold text-text hover:bg-background'}`}
                    >
                      <MapPin size={16} className={`shrink-0 ${selected ? 'text-brand-primary' : 'text-muted'}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{x.name}</span>
                      {selected && <Check size={16} className="shrink-0 text-brand-secondary" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>

    <section className="relative h-[340px] shrink-0">
      <div className="absolute inset-0 overflow-hidden">
        <MapBackdrop
          center={origin}
          userPoint={usingGps ? coords : null}
          restaurants={mapPoints}
          onSelect={id => navigate(`/mgahawa/${id}`)}
        />
      </div>
      <div className="pointer-events-none absolute inset-x-4 top-[82px] z-20">
        <div className="no-scrollbar pointer-events-auto flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t('home.categoriesAria')}>
          {homeCategories.map(name => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(category === name ? null : name)}
            className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-bold shadow-md shadow-text/10 ${category === name ? 'bg-brand-secondary text-surface' : 'bg-surface text-text'}`}>{t(homeCategoryKeys[name])}</button>)}
        </div>
      </div>
    </section>

    <section className="relative z-10 -mt-8 flex-1 space-y-4 rounded-t-3xl bg-surface px-4 pb-8 pt-3 shadow-[0_-10px_30px_-10px] shadow-text/25">
      <div className="mx-auto h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
      {active && <Link to={`/oda/${active.orderRef}`} className="flex min-h-14 items-center gap-3 rounded-2xl bg-success/10 px-3 py-2">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success text-surface"><Bike size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold text-brand-leaf">{t('home.activeOrder')}</span><span className="block truncate text-sm">{active.orderRef} · {orderStatusLabel(active.status, lang)}</span></span>
        <ChevronRight size={19} className="shrink-0 text-brand-leaf" />
      </Link>}
      {reorderTarget && <section aria-label={t('home.reorder')} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-wide text-brand-primary">{t('home.reorder')}</p>
          <p className="truncate text-sm font-extrabold text-text">{reorderTarget.vendor.name}</p>
          <p className="truncate text-xs text-muted">{reorderTarget.items.map(i => `${i.quantity}× ${i.nameSnapshot}`).join(', ')}</p>
        </div>
        <button
          type="button"
          className={`${secondary} shrink-0`}
          onClick={() => { if (reorderFromOrder(reorderTarget).ok) navigate('/kikapu'); }}
        >
          <RotateCcw size={16} aria-hidden="true" /> {t('home.reorder')}
        </button>
      </section>}
      <div className="relative">
        <Search size={20} className="pointer-events-none absolute left-4 top-3.5 text-muted" />
        <input type="search" aria-label={t('home.searchPlaceholder')} placeholder={t('home.searchPlaceholder')} value={search} onChange={event => setSearch(event.target.value)}
          className="min-h-12 w-full appearance-none rounded-full bg-background py-2 pl-12 pr-12 text-base placeholder:text-muted [&::-webkit-search-cancel-button]:hidden" />
        {search && <button type="button" onClick={() => setSearch('')} aria-label={t('home.clearSearch')} className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-full"><X size={17} /></button>}
      </div>
      <button type="button" onClick={order} className={`${primary} min-h-12 w-full text-base`}>{t('home.orderNow')} <ArrowRight size={18} /></button>

      <section ref={list} id="migahawa" tabIndex={-1} aria-labelledby="restaurant-title" className="scroll-mt-24 space-y-3 rounded-lg">
        <div>
          <h2 id="restaurant-title" className="text-lg font-extrabold">{t('home.sectionTitle')}</h2>
          <p className="text-sm text-muted">{t('home.sectionSubtitle')}</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-full bg-background p-1" role="group" aria-label={t('home.zoneFilterAria')}>
          {zones.map(({ id, key }) => <button key={id} type="button" aria-pressed={zone === id} onClick={() => pickZone(id)}
            className={`min-h-11 truncate rounded-full px-1.5 text-xs font-bold sm:px-2 sm:text-sm ${zone === id ? 'bg-brand-secondary text-surface' : 'text-text'}`}>{t(key)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={locate} disabled={geo === 'loading'} className={secondary}><LocateFixed size={17} aria-hidden="true" />{geo === 'loading' ? t('home.gpsLoading') : geo === 'granted' ? t('home.gpsRefresh') : t('home.gpsUseMine')}</button>
          <span
            title={locationMode === 'local' ? activeLocationLabel : usingGps ? t('home.gpsActiveTitle') : campus.name}
            aria-live="polite"
            className="inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-background px-3 text-xs font-bold text-text"
          >
            <MapPin size={13} className="shrink-0 text-brand-primary" aria-hidden="true" />
            {usingGps ? t('home.gpsActiveLabel') : locationMode === 'local' ? activeLocationLabel : t('home.nearCampus', { campus: campus.id.toUpperCase() })}
          </span>
        </div>
        {(geo === 'denied' || geo === 'unsupported') && <p role="status" className="flex gap-2 rounded-xl border border-border bg-background p-3 text-sm text-text"><AlertTriangle size={18} className="shrink-0 text-brand-primary" aria-hidden="true" />
          {t(geo === 'denied' ? 'home.gpsDenied' : 'home.gpsUnsupported', { campus: campus.name })}</p>}
        {geo === 'granted' && !inArusha && <p role="status" className="rounded-xl border border-border bg-background p-3 text-sm text-text">{t('home.gpsOutsideArusha', { campus: campus.name })}</p>}
        {usingGps && <p role="status" className="rounded-xl bg-success/10 p-3 text-sm font-semibold text-brand-leaf">{t('home.gpsFound')}</p>}
        {status === 'loading' ? <div className="space-y-2.5"><VendorCardSkeleton /><VendorCardSkeleton /><VendorCardSkeleton /></div>
          : status === 'error' ? <ErrorMessage
            variant={isNetwork ? 'network' : 'default'}
            title={t(isNetwork ? 'error.networkTitle' : 'home.vendorsErrorTitle')}
            text={isNetwork ? t('home.networkError') : isServer ? t('error.serverUnavailable') : error}
            retry={reload}
          />
          : !restaurants.length ? <Empty title={t('home.noVendorsTitle')} detail={t('home.noVendorsDetail')} action={<button className={secondary} onClick={reload}>{t('shell.reload')}</button>} />
          : visible.length ? <div className="space-y-2.5">{visible.map(({ restaurant, km, eta }) => <RestaurantCard key={restaurant.id} restaurant={restaurant} fee={restaurant.fee} km={km} eta={eta} />)}</div>
          : <Empty title={t('home.noResultsTitle')} detail={t('home.noResultsDetail')}
            action={<button className={secondary} onClick={() => { setSearch(''); setCategory(null); setZone('near'); }}>{t('home.clearFilters')}</button>} />}
      </section>
    </section>
  </div>;
}

const photoPositions = ['object-left', 'object-center', 'object-right', 'object-top'];

export function RestaurantPage() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const { restaurant: cartRestaurant, cart, changeItem, count, subtotal } = useCustomer();
  const { restaurantOf, menuOf, status, error, errorCode, errorStatus, reload } = useCatalog();
  const [group, setGroup] = useState('Vyote');
  const [replacement, setReplacement] = useState<Item | null>(null);
  const restaurant = restaurantOf(id);

  if (!restaurant && status === 'loading') return <RestaurantPageSkeleton />;
  if (!restaurant && status === 'error') {
    const isNetwork = errorCode === 'NETWORK_ERROR';
    const isServer = errorCode === 'INTERNAL_ERROR' || errorStatus >= 500 || !error;
    return <div className="space-y-4"><Back to="/" label={t('vendor.back')} /><ErrorMessage
      variant={isNetwork ? 'network' : 'default'}
      title={t(isNetwork ? 'error.networkTitle' : 'vendor.errorTitle')}
      text={isNetwork ? t('home.networkError') : isServer ? t('error.serverUnavailable') : error}
      retry={reload}
    /></div>;
  }
  if (!restaurant) return <Empty title={t('vendor.notFoundTitle')} detail={t('vendor.notFoundDetail')} action={<Link className={primary} to="/">{t('error.goHome')}</Link>} />;
  const menu = menuOf(restaurant.id);
  const groups = Array.from(new Set(menu.map(item => item.group)));
  const filtered = menu.filter(item => group === 'Vyote' || item.group === group);
  const add = (item: Item) => {
    if (cartRestaurant && cartRestaurant.id !== restaurant.id) setReplacement(item);
    else changeItem(item.id, 1);
  };
  return <div className="space-y-4">
    <Back to="/" label={t('vendor.back')} />
    <section className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-md shadow-text/5">
      <div className="relative">
        <FoodPhoto key={restaurant.id} src={restaurant.image} alt="" className="aspect-[16/9] max-h-48 w-full" eager />
        <HeartButton id={restaurant.id} name={restaurant.name} className="absolute right-2 top-2 bg-surface shadow-md" />
      </div>
      <div className="space-y-2 p-4">
        <h1 className="text-2xl font-black tracking-tight">{restaurant.name}</h1><p className="text-sm text-muted">{restaurant.description}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
          <RatingValue value={restaurant.rating} count={restaurant.ratings} />
          <span className="inline-flex items-center gap-1.5"><Clock3 size={16} />{t(restaurant.isOpen ? 'vendor.open' : 'vendor.closed')}</span>
          <span className="inline-flex items-center gap-1.5"><Bike size={16} />{tzs(restaurant.fee)}</span>
        </div>
        {!restaurant.isOpen && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-error/30 bg-error/5 px-3 py-2 text-xs font-semibold text-text">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
            <span>{t('vendor.closedBanner')}</span>
          </p>
        )}
      </div>
    </section>
    <section className="space-y-3" aria-label={t('vendor.menu')}>
      <h2 className="text-lg font-extrabold">{t('vendor.menu')}</h2>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">{['Vyote', ...groups].map(value => <button key={value} aria-pressed={group === value} onClick={() => setGroup(value)}
        className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${group === value ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface'}`}>{value === 'Vyote' ? t('vendor.all') : value}</button>)}</div>
      {replacement && <div role="alert" className={`${panel} space-y-2 border-brand-primary`}>
        <p className="text-sm">{t('vendor.replaceCartPrompt', { name: cartRestaurant?.name ?? '' })}</p>
        <div className="flex flex-wrap gap-2"><button className={primary} onClick={() => { changeItem(replacement.id, 1, true); setReplacement(null); }}>{t('vendor.startNewCart')}</button><button className={secondary} onClick={() => setReplacement(null)}>{t('vendor.no')}</button></div>
      </div>}
      {!filtered.length ? (
        <Empty
          title={t(menu.length === 0 ? 'vendor.emptyMenuTitle' : 'vendor.emptyGroupTitle')}
          detail={t(menu.length === 0 ? 'vendor.emptyMenuDetail' : 'vendor.emptyGroupDetail')}
          action={menu.length === 0
            ? <Link className={secondary} to="/">{t('vendor.otherVendors')}</Link>
            : <button type="button" className={secondary} onClick={() => setGroup('Vyote')}>{t('vendor.showAllMenu')}</button>}
        />
      ) : (
      <div className="grid grid-cols-2 gap-3">
        {filtered.map((item, index) => {
          const quantity = cart.find(line => line.itemId === item.id)?.qty;
          const basePrice = item.price;
          const discount = item.discount;
          const price = priceOf(item);
          const photoSrc = item.image || restaurant.image;
          const isUnavailable = item.unavailable;
          return <article key={item.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-md shadow-text/5">
            <div className="relative">
              <FoodPhoto src={photoSrc} className={`aspect-[4/3] w-full ${photoPositions[index % photoPositions.length]} ${isUnavailable ? 'grayscale' : ''}`} alt="" />
              {discount > 0 && <span className="absolute left-2 top-2 z-10 whitespace-nowrap rounded-lg bg-brand-primary px-2 py-0.5 text-[11px] font-extrabold text-surface shadow-sm">-{discount}%</span>}
              {isUnavailable ? <span className="absolute inset-0 grid place-items-center bg-surface/70"><span className="rounded-full bg-text px-3 py-1 text-xs font-bold text-surface">{t('vendor.soldOut')}</span></span>
                : <button type="button" aria-label={t('vendor.addItemAria', { name: item.name })} onClick={() => add(item)} className="absolute bottom-2 right-2 grid size-11 place-items-center rounded-full bg-surface shadow-lg shadow-text/25">
                  {quantity ? <span className="text-sm font-black text-brand-primary">{quantity}</span> : <Plus size={22} />}
                </button>}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 p-2.5">
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className={`whitespace-nowrap text-sm font-extrabold tabular-nums ${discount > 0 ? 'text-brand-primary' : 'text-text'}`}>{tzs(price)}</span>
                {discount > 0 && <s className="whitespace-nowrap text-xs font-medium tabular-nums text-muted">{tzs(basePrice)}</s>}
              </p>
              <h3 className="break-words text-sm font-bold leading-snug">{item.name}</h3>
              {item.description && <p className="line-clamp-2 break-words text-xs text-muted">{item.description}</p>}
            </div>
          </article>;
        })}
      </div>
      )}
    </section>
    {count > 0 && <Link className="sticky bottom-20 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-secondary px-4 py-2 text-sm font-bold text-surface shadow-lg shadow-text/30" to="/kikapu">{t('vendor.viewCart', { count })} · {tzs(subtotal)}<ArrowRight size={17} /></Link>}
  </div>;
}
