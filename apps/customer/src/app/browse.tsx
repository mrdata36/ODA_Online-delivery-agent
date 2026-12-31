import { AlertTriangle, ArrowRight, Bike, ChevronDown, ChevronRight, Clock3, LocateFixed, MapPin, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { haversineKm, etaRange, type Point } from '../lib/geo';
import { campuses, homeCategories, matchesHomeCategory, prepMinutes, priceOf, type CampusId, type HomeCategory, type Item } from '../lib/constants';
import { useCatalog } from './catalog';
import { MapBackdrop } from './map';
import { orderStatusLabel, tzs, useCustomer } from './state';
import { Back, Empty, ErrorMessage, FoodPhoto, HeartButton, Logo, panel, primary, RatingValue, RestaurantCard, RestaurantPageSkeleton, secondary, VendorCardSkeleton } from './ui';

type Zone = 'near' | 'vyuo' | 'mtaani';
const zones: { id: Zone; label: string }[] = [{ id: 'near', label: 'Karibu nami' }, { id: 'vyuo', label: 'Vyuo' }, { id: 'mtaani', label: 'Mtaani' }];

export function Home() {
  const { campus, setCampusId, active, orders, user, reorderFromOrder, coords, geo, locate } = useCustomer();
  const { restaurants, items, status, error, reload } = useCatalog();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<HomeCategory | null>(null);
  const [zone, setZone] = useState<Zone>('near');
  const list = useRef<HTMLElement>(null);
  const reorderTarget = user && status === 'ready'
    ? (orders.find(o => o.status === 'DELIVERED' && o.items.length > 0) ?? orders.find(o => o.items.length > 0) ?? null)
    : null;
  const query = search.trim().toLocaleLowerCase('sw');
  const inArusha = coords ? restaurants.some(restaurant => restaurant.point && haversineKm(coords, restaurant.point) < 60) : false;
  const usingGps = Boolean(coords) && inArusha;
  const origin: Point = usingGps && coords ? coords : campus;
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
  return <div>
    <section className="relative h-[340px] overflow-hidden">
      <MapBackdrop
        center={origin}
        userPoint={usingGps ? coords : null}
        restaurants={mapPoints}
        onSelect={id => navigate(`/mgahawa/${id}`)}
      />
      <div className="pointer-events-none absolute inset-x-4 top-4 z-10 space-y-3">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-border/60 bg-surface px-4 py-2.5 shadow-md shadow-text/10">
          <Logo className="size-9" />
          <span className="h-6 w-px shrink-0 bg-border" aria-hidden="true" />
          <div className="relative flex min-w-0 flex-1 items-center gap-2">
            <div className="min-w-0 flex-1">
              <span id="zone-caption" className="block text-xs font-semibold leading-tight text-muted">Uko wapi?</span>
              <span className="block truncate text-sm font-extrabold leading-tight text-text" aria-hidden="true">{campus.name}</span>
            </div>
            <ChevronDown size={18} className="ml-auto shrink-0 text-muted" aria-hidden="true" />
            <select aria-labelledby="zone-caption" value={campus.id} onChange={event => setCampusId(event.target.value as CampusId)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
              {campuses.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        </div>
        <div className="no-scrollbar pointer-events-auto flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Makundi">
          {homeCategories.map(name => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(category === name ? null : name)}
            className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-bold shadow-md shadow-text/10 ${category === name ? 'bg-brand-secondary text-surface' : 'bg-surface text-text'}`}>{name}</button>)}
        </div>
      </div>
    </section>

    <section className="relative z-10 -mt-8 space-y-4 rounded-t-3xl bg-surface px-4 pb-6 pt-3 shadow-[0_-10px_30px_-10px] shadow-text/25">
      <div className="mx-auto h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
      {active && <Link to={`/oda/${active.orderRef}`} className="flex min-h-14 items-center gap-3 rounded-2xl bg-success/10 px-3 py-2">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success text-surface"><Bike size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold text-brand-leaf">Oda inaendelea</span><span className="block truncate text-sm">{active.orderRef} · {orderStatusLabel(active.status)}</span></span>
        <ChevronRight size={19} className="shrink-0 text-brand-leaf" />
      </Link>}
      {reorderTarget && <section aria-label="Agiza tena" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-wide text-brand-primary">Agiza tena</p>
          <p className="truncate text-sm font-extrabold text-text">{reorderTarget.vendor.name}</p>
          <p className="truncate text-xs text-muted">{reorderTarget.items.map(i => `${i.quantity}× ${i.nameSnapshot}`).join(', ')}</p>
        </div>
        <button
          type="button"
          className={`${secondary} shrink-0`}
          onClick={() => { if (reorderFromOrder(reorderTarget).ok) navigate('/kikapu'); }}
        >
          <RotateCcw size={16} aria-hidden="true" /> Agiza tena
        </button>
      </section>}
      <div className="relative">
        <Search size={20} className="pointer-events-none absolute left-4 top-3.5 text-muted" />
        <input type="search" aria-label="Tafuta chakula au mgahawa" placeholder="Tafuta chakula au mgahawa" value={search} onChange={event => setSearch(event.target.value)}
          className="min-h-12 w-full appearance-none rounded-full bg-background py-2 pl-12 pr-12 text-base placeholder:text-muted [&::-webkit-search-cancel-button]:hidden" />
        {search && <button type="button" onClick={() => setSearch('')} aria-label="Futa utafutaji" className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-full"><X size={17} /></button>}
      </div>
      <button type="button" onClick={order} className={`${primary} min-h-12 w-full text-base`}>Agiza sasa <ArrowRight size={18} /></button>

      <section ref={list} id="migahawa" tabIndex={-1} aria-labelledby="restaurant-title" className="scroll-mt-4 space-y-3 rounded-lg">
        <div>
          <h2 id="restaurant-title" className="text-lg font-extrabold">Vyuo &amp; Mtaani</h2>
          <p className="text-sm text-muted">Chakula kutoka vyuoni na mitaa ya Arusha, kilicho karibu nawe.</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-full bg-background p-1" role="group" aria-label="Chuja kwa eneo">
          {zones.map(({ id, label }) => <button key={id} type="button" aria-pressed={zone === id} onClick={() => pickZone(id)}
            className={`min-h-11 rounded-full px-2 text-sm font-bold ${zone === id ? 'bg-brand-secondary text-surface' : 'text-text'}`}>{label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={locate} disabled={geo === 'loading'} className={secondary}><LocateFixed size={17} aria-hidden="true" />{geo === 'loading' ? 'Tunatafuta eneo…' : geo === 'granted' ? 'Sasisha eneo' : 'Tumia eneo langu'}</button>
          <span
            title={usingGps ? 'Eneo lako la GPS' : campus.name}
            aria-live="polite"
            className="inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-background px-3 text-xs font-bold text-text"
          >
            <MapPin size={13} className="shrink-0 text-brand-primary" aria-hidden="true" />
            {usingGps ? 'Eneo lako (GPS)' : `Karibu na ${campus.id.toUpperCase()}`}
          </span>
        </div>
        {(geo === 'denied' || geo === 'unsupported') && <p role="status" className="flex gap-2 rounded-xl border border-border bg-background p-3 text-sm text-text"><AlertTriangle size={18} className="shrink-0 text-brand-primary" aria-hidden="true" />
          {geo === 'denied' ? 'Hatukuweza kupata eneo lako. Ruhusu eneo kwenye kivinjari chako ili kuona migahawa ya karibu. Kwa sasa tunaonyesha umbali kutoka ' : 'Kifaa hiki hakiungi mkono eneo. Tunaonyesha umbali kutoka '}{campus.name}.</p>}
        {geo === 'granted' && !inArusha && <p role="status" className="rounded-xl border border-border bg-background p-3 text-sm text-text">Inaonekana uko nje ya Arusha. Tunaonyesha umbali kutoka {campus.name}.</p>}
        {usingGps && <p role="status" className="rounded-xl bg-success/10 p-3 text-sm font-semibold text-brand-leaf">Eneo lako limepatikana. Migahawa imepangwa kutoka iliyo karibu hadi ya mbali.</p>}
        {status === 'loading' ? <div className="space-y-2.5"><VendorCardSkeleton /><VendorCardSkeleton /><VendorCardSkeleton /></div>
          : status === 'error' ? <ErrorMessage text={error || 'Imeshindikana kupakia migahawa. Kagua mtandao wako kisha ujaribu tena.'} retry={reload} />
          : !restaurants.length ? <Empty title="Hakuna migahawa bado" detail="Migahawa itaonekana hapa mara tu itakapopatikana. Jaribu tena baadaye." action={<button className={secondary} onClick={reload}>Pakia upya</button>} />
          : visible.length ? <div className="space-y-2.5">{visible.map(({ restaurant, km, eta }) => <RestaurantCard key={restaurant.id} restaurant={restaurant} fee={restaurant.fee} km={km} eta={eta} />)}</div>
          : <Empty title="Hakuna matokeo" detail="Jaribu jina lingine la chakula au mgahawa, au chagua kundi tofauti."
            action={<button className={secondary} onClick={() => { setSearch(''); setCategory(null); setZone('near'); }}>Ondoa vichujio</button>} />}
      </section>
    </section>
  </div>;
}

const photoPositions = ['object-left', 'object-center', 'object-right', 'object-top'];

export function RestaurantPage() {
  const { id = '' } = useParams();
  const { restaurant: cartRestaurant, cart, changeItem, count, subtotal } = useCustomer();
  const { restaurantOf, menuOf, status, error, reload } = useCatalog();
  const [group, setGroup] = useState('Vyote');
  const [replacement, setReplacement] = useState<Item | null>(null);
  const restaurant = restaurantOf(id);

  if (!restaurant && status === 'loading') return <RestaurantPageSkeleton />;
  if (!restaurant && status === 'error') return <div className="space-y-4"><Back to="/" label="Migahawa" /><ErrorMessage text={error || 'Imeshindikana kupakia mgahawa. Kagua mtandao wako kisha ujaribu tena.'} retry={reload} /></div>;
  if (!restaurant) return <Empty title="Mgahawa haupatikani" detail="Chagua mgahawa mwingine karibu na chuo chako." action={<Link className={primary} to="/">Rudi Nyumbani</Link>} />;
  const menu = menuOf(restaurant.id);
  const groups = Array.from(new Set(menu.map(item => item.group)));
  const filtered = menu.filter(item => group === 'Vyote' || item.group === group);
  const add = (item: Item) => {
    if (cartRestaurant && cartRestaurant.id !== restaurant.id) setReplacement(item);
    else changeItem(item.id, 1);
  };
  return <div className="space-y-4">
    <Back to="/" label="Migahawa" />
    <section className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-md shadow-text/5">
      <div className="relative">
        <FoodPhoto key={restaurant.id} src={restaurant.image} alt="" className="aspect-[16/9] max-h-48 w-full" eager />
        <HeartButton id={restaurant.id} name={restaurant.name} className="absolute right-2 top-2 bg-surface shadow-md" />
      </div>
      <div className="space-y-2 p-4">
        <h1 className="text-2xl font-black tracking-tight">{restaurant.name}</h1><p className="text-sm text-muted">{restaurant.description}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
          <RatingValue value={restaurant.rating} count={restaurant.ratings} />
          <span className="inline-flex items-center gap-1.5"><Clock3 size={16} />{restaurant.isOpen ? 'Wazi' : 'Imefungwa'}</span>
          <span className="inline-flex items-center gap-1.5"><Bike size={16} />{tzs(restaurant.fee)}</span>
        </div>
        {!restaurant.isOpen && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-error/30 bg-error/5 px-3 py-2 text-xs font-semibold text-text">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
            <span>Mgahawa huu umefungwa kwa sasa. Unaweza kutazama menyu lakini oda zitawekwa ukifunguliwa.</span>
          </p>
        )}
      </div>
    </section>
    <section className="space-y-3" aria-label="Menyu">
      <h2 className="text-lg font-extrabold">Menyu</h2>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">{['Vyote', ...groups].map(value => <button key={value} aria-pressed={group === value} onClick={() => setGroup(value)}
        className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${group === value ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface'}`}>{value}</button>)}</div>
      {replacement && <div role="alert" className={`${panel} space-y-2 border-brand-primary`}>
        <p className="text-sm">Kikapu kina chakula kutoka {cartRestaurant?.name}. Ungependa kuanza kikapu kipya?</p>
        <div className="flex flex-wrap gap-2"><button className={primary} onClick={() => { changeItem(replacement.id, 1, true); setReplacement(null); }}>Anza kikapu kipya</button><button className={secondary} onClick={() => setReplacement(null)}>Hapana</button></div>
      </div>}
      {!filtered.length ? (
        <Empty
          title={menu.length === 0 ? 'Hakuna vyakula bado' : 'Hakuna vyakula kwenye kundi hili'}
          detail={menu.length === 0 ? 'Mgahawa huu haujaweka menyu bado. Jaribu tena baadaye.' : 'Chagua kundi lingine kuona vyakula vinavyopatikana.'}
          action={menu.length === 0
            ? <Link className={secondary} to="/">Angalia migahawa mingine</Link>
            : <button type="button" className={secondary} onClick={() => setGroup('Vyote')}>Onyesha menyu yote</button>}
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
              {isUnavailable ? <span className="absolute inset-0 grid place-items-center bg-surface/70"><span className="rounded-full bg-text px-3 py-1 text-xs font-bold text-surface">Kimeisha</span></span>
                : <button type="button" aria-label={`Ongeza ${item.name}`} onClick={() => add(item)} className="absolute bottom-2 right-2 grid size-11 place-items-center rounded-full bg-surface shadow-lg shadow-text/25">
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
    {count > 0 && <Link className="sticky bottom-20 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-secondary px-4 py-2 text-sm font-bold text-surface shadow-lg shadow-text/30" to="/kikapu">Angalia kikapu ({count}) · {tzs(subtotal)}<ArrowRight size={17} /></Link>}
  </div>;
}
