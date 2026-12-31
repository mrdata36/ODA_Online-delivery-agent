import { AlertTriangle, ArrowRight, Check, ChevronDown, ChevronRight, Clock3, KeyRound, Loader2, Lock, MapPin, MessageSquareWarning, Minus, Plus, RotateCcw, ShieldCheck, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, type CustomerOrder, type OrderStatus, type PaymentStatus } from '../lib/api';
import { paymentOptions, priceOf, timeline } from '../lib/constants';
import { RouteMini } from './map';
import { QrMatrix } from './qr';
import { useCatalog } from './catalog';
import { isOrderActive, orderStatusLabel, tzs, useCustomer } from './state';
import { Back, Empty, ErrorMessage, field, FoodPhoto, panel, primary, RatingValue, secondary, Skeleton, StarRating, StatusPill, Title } from './ui';

function Totals({ subtotal, fee }: { subtotal: number; fee: number }) {
  return <dl className="space-y-2 text-sm">
    <div className="flex justify-between gap-3"><dt className="text-muted">Chakula</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{tzs(subtotal)}</dd></div>
    <div className="flex justify-between gap-3"><dt className="text-muted">Usafiri</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{tzs(fee)}</dd></div>
    <div className="flex justify-between gap-3 border-t border-dashed border-border pt-3 text-lg font-extrabold"><dt>Jumla</dt><dd className="whitespace-nowrap tabular-nums">{tzs(subtotal + fee)}</dd></div>
  </dl>;
}

const noCart = <Empty title="Kikapu chako kiko wazi" detail="Chagua chakula kwenye menyu ya mgahawa ili kukiongeza hapa."
  action={<Link to="/" className={primary}>Angalia migahawa <ArrowRight size={17} /></Link>} />;

export function Cart() {
  const { cart, restaurant, subtotal, fee, changeItem, draft, setDraft, reorderNotices, clearReorderNotices, unavailableCartItems, isVendorClosed } = useCustomer();
  const { itemOf } = useCatalog();
  const blocked = isVendorClosed || unavailableCartItems.length > 0;
  return <div className="space-y-4">
    <Title title="Kikapu" description={restaurant?.name ?? 'Bidhaa ulizochagua zitaonekana hapa.'} />
    {!cart.length ? noCart : <>
      {isVendorClosed && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words font-semibold">{restaurant?.name} imefungwa kwa sasa. Chagua mgahawa ulio wazi au jaribu tena baadaye.</p>
      </div>}
      {unavailableCartItems.length > 0 && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words font-semibold">Baadhi ya bidhaa kwenye kikapu hazipatikani kwa sasa ({unavailableCartItems.map(i => i.name).join(', ')}). Ziondoe ili kuendelea.</p>
      </div>}
      {reorderNotices.length > 0 && <div role="status" className="rounded-2xl border border-brand-primary/30 bg-brand-primary/5 p-3.5 text-sm text-text">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-brand-primary" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="font-extrabold">Kagua kikapu chako</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-text">
                {reorderNotices.map((notice, index) => <li key={index} className="break-words">{notice}</li>)}
              </ul>
            </div>
          </div>
          <button type="button" onClick={clearReorderNotices} aria-label="Funga ilani" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-surface">
            <X size={16} />
          </button>
        </div>
      </div>}
      <section className={`${panel} divide-y divide-border`} aria-label="Bidhaa kwenye kikapu">
        {cart.map(line => {
          const item = itemOf(line.itemId);
          return item && <div key={line.itemId} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <h2 className={`break-words font-bold ${item.unavailable ? 'text-muted line-through' : ''}`}>{item.name}</h2>
                {item.unavailable && <span className="shrink-0 whitespace-nowrap rounded-md bg-error/10 px-1.5 py-0.5 text-[11px] font-bold text-error">Haipatikani</span>}
                {!item.unavailable && item.discount > 0 && <span className="shrink-0 whitespace-nowrap rounded-md bg-brand-primary px-1.5 py-0.5 text-[11px] font-extrabold text-surface">-{item.discount}%</span>}
              </div>
              <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm">
                <span className={`whitespace-nowrap font-bold tabular-nums ${item.unavailable ? 'text-muted' : item.discount > 0 ? 'text-brand-primary' : 'text-muted'}`}>{tzs(priceOf(item) * line.qty)}</span>
                {!item.unavailable && item.discount > 0 && <s className="whitespace-nowrap text-xs font-medium tabular-nums text-muted">{tzs(item.price * line.qty)}</s>}
              </p>
            </div>
            {item.unavailable ? (
              <button type="button" onClick={() => changeItem(item.id, -line.qty)} className={`${secondary} shrink-0 border-error/40 text-error`}>
                Ondoa
              </button>
            ) : (
              <div className="flex shrink-0 items-center rounded-full border border-border">
                <button onClick={() => changeItem(item.id, -1)} className="grid size-11 place-items-center rounded-full" aria-label={`Punguza ${item.name}`}><Minus size={17} /></button>
                <span className="min-w-6 text-center text-sm font-bold tabular-nums">{line.qty}</span>
                <button onClick={() => changeItem(item.id, 1)} disabled={line.qty >= 99} className="grid size-11 place-items-center rounded-full disabled:cursor-not-allowed disabled:text-muted" aria-label={`Ongeza ${item.name}`}><Plus size={17} /></button>
              </div>
            )}
          </div>;
        })}
      </section>
      <label className={`${panel} block space-y-2 text-sm font-bold`}>
        Maelekezo maalum <span className="font-normal text-muted">(si lazima)</span>
        <textarea className={field} rows={2} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} placeholder="Mfano: usiweke pilipili" maxLength={200} />
      </label>
      <div className={`${panel} space-y-4`}>
        <Totals subtotal={subtotal} fee={fee} />
        {blocked ? (
          <>
            <p className="text-xs font-semibold text-error">
              {isVendorClosed ? 'Huwezi kuendelea kwa sababu mgahawa umefungwa kwa sasa.' : 'Ondoa bidhaa zisizopatikana ili kuendelea na oda.'}
            </p>
            <button type="button" disabled className={`${primary} min-h-12 w-full text-base opacity-60`}>
              Endelea na oda <ArrowRight size={17} />
            </button>
          </>
        ) : (
          <Link to="/kikapu/malipo" className={`${primary} min-h-12 w-full text-base`}>Endelea na oda <ArrowRight size={17} /></Link>
        )}
      </div>
    </>}
  </div>;
}

export function Checkout() {
  const { cart, count, restaurant, campus, subtotal, fee, draft, setDraft, placeOrder, user, authLoading, unavailableCartItems, isVendorClosed } = useCustomer();
  const navigate = useNavigate();
  const [landmarkError, setLandmarkError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const blocked = isVendorClosed || unavailableCartItems.length > 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (isVendorClosed) {
      setSubmitError(`${restaurant?.name ?? 'Mgahawa'} imefungwa kwa sasa. Chagua mgahawa ulio wazi.`);
      return;
    }
    if (unavailableCartItems.length > 0) {
      setSubmitError(`Baadhi ya bidhaa hazipatikani tena (${unavailableCartItems.map(i => i.name).join(', ')}). Rudi kwenye kikapu uziondoe.`);
      return;
    }
    const landmark = draft.landmark.trim();
    if (!landmark) {
      setLandmarkError('Weka alama ya mahali pa kufikishia.');
      return;
    }
    if (landmark.length < 3) {
      setLandmarkError('Alama ya mahali iwe angalau herufi 3.');
      return;
    }
    if (!user) {
      navigate('/ingia?next=checkout');
      return;
    }
    setLandmarkError('');
    setSubmitError('');
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const order = await placeOrder();
      navigate(`/oda/${order.orderRef}`);
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma oda. Tafadhali jaribu tena.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return <div className="space-y-4">
    <Back to="/kikapu" label="Kikapu" /><Title title="Malipo" description="Kamilisha oda yako kwa hatua tatu fupi." />
    {!cart.length ? noCart : <form onSubmit={submit} noValidate className="space-y-3">
      {blocked && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
          <div className="flex items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words font-semibold">
              {isVendorClosed
                ? `${restaurant?.name ?? 'Mgahawa'} imefungwa kwa sasa. Chagua mgahawa ulio wazi ili kuweka oda.`
                : `Baadhi ya bidhaa hazipatikani kwa sasa (${unavailableCartItems.map(i => i.name).join(', ')}).`}
            </p>
          </div>
          <Link to="/kikapu" className={`${secondary} w-full`}>Rudi kwenye kikapu</Link>
        </div>
      )}
      <section className={`${panel} space-y-3`} aria-labelledby="checkout-address-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="checkout-address-heading" className="text-base font-extrabold">Anwani</h2>
          <span className="inline-flex min-w-0 items-center gap-1 text-xs font-semibold text-muted">
            <MapPin size={14} className="shrink-0 text-brand-primary" aria-hidden="true" />
            <span className="truncate">{restaurant?.zoneName || campus.name}</span>
          </span>
        </div>
        <label className="block text-sm font-bold">Alama ya mahali
          <input
            required
            aria-invalid={Boolean(landmarkError)}
            aria-describedby={landmarkError ? 'landmark-error' : undefined}
            className={`${field} mt-1.5 ${landmarkError ? 'border-error focus:border-error' : ''}`}
            value={draft.landmark}
            onChange={event => {
              if (landmarkError) setLandmarkError('');
              if (submitError) setSubmitError('');
              setDraft({ ...draft, landmark: event.target.value });
            }}
            placeholder="Mfano: Lango kuu, Hosteli A"
            maxLength={150}
          />
        </label>
        {landmarkError && <p id="landmark-error" role="alert" className="text-xs font-semibold text-error">{landmarkError}</p>}
        <label className="block text-sm font-bold">Maelekezo maalum <span className="font-normal text-muted">(si lazima)</span>
          <textarea rows={2} className={`${field} mt-1.5`} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} maxLength={200} placeholder="Mfano: Nipigie ukifika" />
        </label>
      </section>

      <fieldset className={`${panel} space-y-2.5`}>
        <legend className="sr-only">Malipo</legend>
        <p className="text-base font-extrabold" aria-hidden="true">Malipo</p>
        <div className="space-y-2">
          {[...paymentOptions].reverse().map(option => {
            const active = draft.method === option.id;
            const detail = option.id === 'mobile' ? 'M-Pesa / Airtel Money / Mixx by Yas' : option.detail;
            return <label key={option.id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 focus-within:outline focus-within:outline-2 focus-within:outline-brand-secondary ${active ? 'border-brand-secondary bg-brand-secondary/5' : 'border-border bg-surface hover:bg-background'}`}>
              <input type="radio" name="payment" className="sr-only" checked={active} onChange={() => setDraft({ ...draft, method: option.id })} />
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${active ? 'border-brand-secondary bg-brand-secondary text-surface' : 'border-muted/50'}`}>
                {active && <Check size={12} strokeWidth={3} aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-text">{option.name}</span>
                <span className="block text-xs text-muted">{detail}</span>
              </span>
            </label>;
          })}
        </div>
      </fieldset>

      <section className={`${panel} space-y-3`} aria-labelledby="checkout-confirm-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="checkout-confirm-heading" className="text-base font-extrabold">Thibitisha</h2>
          <p className="truncate text-xs font-semibold text-muted">{restaurant ? `${restaurant.name} · ` : ''}{count} bidhaa</p>
        </div>
        <Totals subtotal={subtotal} fee={fee} />
        {submitError && <ErrorMessage text={submitError} />}
        <button type="submit" aria-busy={submitting} className={`${primary} min-h-12 w-full text-base disabled:opacity-60`} disabled={authLoading || submitting || blocked}>
          {submitting ? <><Loader2 size={18} className="animate-spin" aria-hidden="true" />Inatuma oda…</> : <><Lock size={17} aria-hidden="true" />Weka Oda</>}
        </button>
      </section>
    </form>}
  </div>;
}

const dateFmt = new Intl.DateTimeFormat('sw-TZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Dar_es_Salaam' });
const stepTimeFmt = new Intl.DateTimeFormat('sw-TZ', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short', timeZone: 'Africa/Dar_es_Salaam' });
function formatStepTime(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? stepTimeFmt.format(date) : null;
}

function delayNoticeOf(order: CustomerOrder, nowMs: number): string | null {
  if (!isOrderActive(order.status)) return null;
  const createdMs = new Date(order.createdAt).getTime();
  const updatedMs = new Date(order.updatedAt).getTime();
  if (!Number.isFinite(createdMs)) return null;
  if (order.status === 'PENDING' && nowMs - createdMs >= 10 * 60_000) {
    return 'Oda yako inachukua muda kidogo kuthibitishwa na mgahawa. Tunaifuatilia — asante kwa subira yako.';
  }
  if (order.status === 'READY' && Number.isFinite(updatedMs) && nowMs - updatedMs >= 15 * 60_000) {
    return 'Samahani kwa kuchelewa kidogo. Oda yako iko tayari na tunatafuta msafirishaji aliye karibu.';
  }
  if (nowMs - createdMs >= 45 * 60_000) {
    return 'Samahani kwa kuchelewa kidogo. Oda yako bado inashughulikiwa na timu yetu inafuatilia ili ikufikie salama.';
  }
  return null;
}

function reportProblemHref(order: CustomerOrder): string {
  const digits = (import.meta.env.VITE_SUPPORT_WHATSAPP?.trim() || '255618408568').replace(/\D/g, '') || '255618408568';
  const text = `Habari ODA, nahitaji msaada kuhusu oda ${order.orderRef} (${order.vendor.name}) — hali: ${orderStatusLabel(order.status)}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const progressSteps = ['Inapokelewa', 'Inaandaliwa', 'Njiani', 'Imefika'] as const;
function stageIndexOf(status: OrderStatus): number {
  switch (status) {
    case 'PENDING': return 0;
    case 'ACCEPTED': return 1;
    case 'PREPARING': return 2;
    case 'READY': return 3;
    case 'ASSIGNED':
    case 'PICKED_UP': return 4;
    case 'OUT_FOR_DELIVERY': return 5;
    case 'DELIVERED': return 6;
    default: return 0;
  }
}
const progressOf = (stage: number) => stage <= 1 ? 0 : stage <= 3 ? 1 : stage <= 5 ? 2 : 3;

function paymentLabel(status: PaymentStatus): { text: string; tone: 'success' | 'error' | 'neutral' } {
  switch (status) {
    case 'PAID': return { text: 'Imelipwa', tone: 'success' };
    case 'PENDING_CONFIRMATION': return { text: 'Inasubiri uthibitisho', tone: 'neutral' };
    case 'REFUNDED': return { text: 'Imerudishwa', tone: 'error' };
    default: return { text: 'Haijalipwa', tone: 'neutral' };
  }
}

function ActiveCard({ order }: { order: CustomerOrder }) {
  const { campus } = useCustomer();
  const { restaurantOf } = useCatalog();
  const [details, setDetails] = useState(false);
  const localVendor = restaurantOf(order.vendor.slug) ?? restaurantOf(order.vendor.id);
  const cancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const stage = stageIndexOf(order.status);
  const completed = order.status === 'DELIVERED';
  const methodName = order.paymentMethod === 'MOBILE_MONEY' ? 'Mobile Money' : 'Cash on Delivery';

  return <section className={`${panel} space-y-4`} aria-label="Oda inayoendelea">
    <div className="flex items-center gap-3">
      {localVendor && <FoodPhoto src={localVendor.image} className="aspect-square size-12 shrink-0 rounded-full" alt="" />}
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg font-extrabold leading-tight">{order.vendor.name}</h2>
        {localVendor && <RatingValue value={localVendor.rating} count={localVendor.ratings} />}
      </div>
      {cancelled ? <StatusPill tone="error">{orderStatusLabel(order.status)}</StatusPill>
        : order.status === 'PENDING' ? <StatusPill tone="neutral">Inasubiri</StatusPill>
        : <StatusPill>{orderStatusLabel(order.status)}</StatusPill>}
    </div>
    <p className="inline-flex rounded-full bg-background px-3 py-1 text-sm font-bold">{order.orderRef}</p>

    {!cancelled && order.systemNotice && order.status === 'READY' && (
      <div role="status" className="rounded-2xl border border-brand-primary/30 bg-brand-primary/5 px-4 py-3 text-xs font-semibold text-text">
        {order.systemNotice}
      </div>
    )}

    {!cancelled && order.deliveryCode && (
      <div className="space-y-3 rounded-2xl border border-brand-secondary/20 bg-background px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-bold text-text">
              <KeyRound size={15} className="shrink-0 text-brand-primary" aria-hidden="true" /> Namba ya Makabidhiano (Delivery Code)
            </p>
            <p className="mt-0.5 text-xs text-muted">Onyesha QR au namba hii kwa Delivery Agent akifikisha chakula chako.</p>
          </div>
          <span className="shrink-0 rounded-xl bg-brand-secondary px-3 py-1.5 font-mono text-xl font-black tracking-widest text-surface">
            {order.deliveryCode}
          </span>
        </div>
        <div className="flex justify-center">
          <div className="rounded-xl border border-border bg-surface p-2 shadow-sm">
            <QrMatrix value={`ODA:DELIVERY:${order.orderRef}:${order.deliveryCode}`} className="size-28" />
          </div>
        </div>
      </div>
    )}

    <RouteMini from={localVendor?.point ?? campus} to={campus} />

    {!cancelled && <div className="flex items-center gap-3" aria-live="polite">
      <span className="grid size-11 place-items-center rounded-full bg-brand-secondary text-surface">{completed ? <Check size={22} /> : <Clock3 size={22} />}</span>
      <div>
        <p className="text-xs font-semibold text-muted">{completed ? 'Hali' : 'Hatua ya sasa'}</p>
        <p className="text-2xl font-black leading-tight">{orderStatusLabel(order.status)}</p>
      </div>
    </div>}

    {!cancelled && <div className="space-y-1.5">
      <div className="flex gap-1.5" role="progressbar" aria-label="Maendeleo ya oda" aria-valuemin={1} aria-valuemax={4} aria-valuenow={progressOf(stage) + 1} aria-valuetext={progressSteps[progressOf(stage)]}>
        {progressSteps.map((label, index) => <span key={label} className={`h-1.5 flex-1 rounded-full ${index <= progressOf(stage) ? 'bg-success' : 'bg-border'}`} />)}
      </div>
      <ol className="grid grid-cols-4 gap-1">{progressSteps.map((label, index) => <li key={label} className={`break-words text-center text-[11px] leading-tight ${index === progressOf(stage) ? 'font-extrabold text-brand-leaf' : 'text-muted'}`}>{label}</li>)}</ol>
    </div>}

    <p className="flex items-center gap-2 rounded-xl bg-background px-3 py-2 text-xs text-muted">
      <ShieldCheck size={16} className="shrink-0 text-brand-secondary" />
      Kwa usalama wa namba yako, mawasiliano ya moja kwa moja yamefichwa. Tumia Delivery Code wakati wa makabidhiano.
    </p>

    <div className="rounded-2xl border border-border">
      <button type="button" onClick={() => setDetails(!details)} aria-expanded={details} aria-controls={`delivery-${order.orderRef}`} className="flex min-h-14 w-full items-center justify-between gap-3 px-3 py-2 text-left">
        <span className="min-w-0"><span className="block text-xs text-muted">Maelezo ya ufikishaji</span><span className="block truncate text-sm font-bold">{order.deliveryLandmark}</span></span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-background"><ChevronDown size={18} className={details ? 'rotate-180' : ''} /></span>
      </button>
      {details && <dl id={`delivery-${order.orderRef}`} className="space-y-2 border-t border-border px-3 py-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">Eneo</dt><dd className="min-w-0 break-words text-right font-semibold">{order.zone.name}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">Mahali</dt><dd className="min-w-0 break-words text-right font-semibold">{order.deliveryLandmark}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">Maelekezo</dt><dd className="min-w-0 break-words text-right font-semibold">{order.customerNote || 'Hakuna'}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">Malipo</dt><dd className="min-w-0 break-words text-right font-semibold">{methodName}</dd></div>
      </dl>}
    </div>
  </section>;
}

export function Orders() {
  const { orders, ordersLoading, ordersError, refreshOrders, active, user, reorderFromOrder } = useCustomer();
  const { status: catalogStatus } = useCatalog();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'active' | 'past'>('all');
  const visible = orders.filter(order => {
    const isActive = isOrderActive(order.status);
    return filter === 'all' || (filter === 'active' ? isActive : !isActive);
  });
  return <div className="space-y-4">
    <Title title="Oda" description="Fuatilia oda inayoendelea au angalia historia yako." />
    {!user ? (
      <Empty title="Ingia kuona oda zako" detail="Ingia kwenye akaunti yako ili kufuatilia oda na historia." action={<Link to="/ingia" className={primary}>Ingia</Link>} />
    ) : ordersLoading && !orders.length ? (
      <Skeleton label="Inapakia oda zako" />
    ) : (
      <>
        {ordersError && <div className="space-y-2"><ErrorMessage text={ordersError} /><button type="button" onClick={() => void refreshOrders(false)} className={secondary}>Jaribu tena</button></div>}
        {active && <><ActiveCard order={active} /><Link to={`/oda/${active.orderRef}`} className={`${secondary} w-full`}>Angalia hatua zote <ChevronRight size={17} /></Link></>}
        <h2 className="pt-2 text-lg font-extrabold">Historia</h2>
        <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label="Chuja oda">
          {([['all', 'Zote'], ['active', 'Zinazoendelea'], ['past', 'Zilizokamilika']] as const).map(([value, label]) => <button key={value}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${filter === value ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface'}`} onClick={() => setFilter(value)} aria-pressed={filter === value}>{label}</button>)}
        </div>
        {visible.length ? visible.map(order => {
          const cancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
          const canReorder = catalogStatus === 'ready' && order.items.length > 0;
          return <article key={order.id} className={`${panel} space-y-3`}>
            <Link to={`/oda/${order.orderRef}`} className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-brand-primary">{order.orderRef}</p>
                <h3 className="mt-1 truncate font-extrabold">{order.vendor.name}</h3>
                <p className="mt-1 text-sm text-muted">{dateFmt.format(new Date(order.createdAt))}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="space-y-1.5 text-right">
                  <StatusPill tone={cancelled ? 'error' : 'success'}>{orderStatusLabel(order.status)}</StatusPill>
                  <p className="whitespace-nowrap text-sm font-bold tabular-nums">{tzs(order.totalTzs)}</p>
                </div>
                <ChevronRight size={18} aria-hidden="true" />
              </div>
            </Link>
            {canReorder && <div className="border-t border-border pt-2.5">
              <button
                type="button"
                className={`${secondary} w-full`}
                onClick={() => { if (reorderFromOrder(order).ok) navigate('/kikapu'); }}
              >
                <RotateCcw size={16} aria-hidden="true" /> Agiza tena
              </button>
            </div>}
          </article>;
        }) : <Empty title="Hakuna oda hapa" detail="Oda zako zitaonekana hapa baada ya kuweka oda." action={<Link to="/" className={primary}>Angalia migahawa</Link>} />}
      </>
    )}
  </div>;
}

export function Tracking() {
  const { ref } = useParams();
  const navigate = useNavigate();
  const { orders, cancelOrder, user, reorderFromOrder, now } = useCustomer();
  const { status: catalogStatus } = useCatalog();
  const [liveOrder, setLiveOrder] = useState<CustomerOrder | null>(() => orders.find(entry => entry.orderRef === ref || entry.id === ref) ?? null);
  const [loading, setLoading] = useState(() => !liveOrder);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!ref || !user) return;
    let active = true;
    const fetchOne = async (silent: boolean) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.getOrder(ref);
        if (active) { setLiveOrder(data); setError(''); }
      } catch (cause) {
        if (active && !silent) setError(cause instanceof Error ? cause.message : 'Oda haikupatikana.');
      } finally {
        if (active && !silent) setLoading(false);
      }
    };
    void fetchOne(Boolean(liveOrder));
    const timer = window.setInterval(() => { void fetchOne(true); }, 7_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ref, user]);

  const order = liveOrder ?? orders.find(entry => entry.orderRef === ref || entry.id === ref) ?? null;

  if (!user) {
    return <Empty title="Ingia kufuatilia oda" detail="Tafadhali ingia kwenye akaunti yako kuona oda hii." action={<Link className={primary} to="/ingia">Ingia</Link>} />;
  }
  if (loading && !order) {
    return <div className="space-y-4"><Back to="/oda" label="Oda" /><Skeleton label="Inapakia oda" /></div>;
  }
  if (!order) {
    return <div className="space-y-4">
      <Back to="/oda" label="Oda" />
      {error && <ErrorMessage text={error} />}
      <Empty title="Oda haipatikani" detail="Angalia namba ya oda au rudi kwenye oda zako." action={<Link className={primary} to="/oda">Oda zangu</Link>} />
    </div>;
  }

  const cancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const stage = stageIndexOf(order.status);
  const completed = order.status === 'DELIVERED';
  const canShowCancel = order.status === 'PENDING' || order.status === 'ACCEPTED' || order.status === 'PREPARING' || order.status === 'READY';
  const showReviewPrompt = completed && !order.review && !sent;
  const payBadge = cancelled ? { text: 'Malipo yameghairiwa', tone: 'error' as const } : paymentLabel(order.paymentStatus);
  const methodName = order.paymentMethod === 'MOBILE_MONEY' ? 'Mobile Money' : 'Cash on Delivery';
  const delayNotice = delayNoticeOf(order, now);
  const stageTimes = new Map<number, string>();
  let terminalEntry: { note: string | null; at: string | null } | null = null;
  for (const entry of order.history ?? []) {
    if (entry.toStatus === 'CANCELLED' || entry.toStatus === 'REJECTED') {
      terminalEntry = { note: entry.note, at: formatStepTime(entry.createdAt) };
      continue;
    }
    const idx = stageIndexOf(entry.toStatus);
    const formatted = formatStepTime(entry.createdAt);
    if (formatted) stageTimes.set(idx, formatted);
  }
  if (!stageTimes.has(0)) {
    const createdFormatted = formatStepTime(order.createdAt);
    if (createdFormatted) stageTimes.set(0, createdFormatted);
  }
  if (completed && !stageTimes.has(6)) {
    const deliveredFormatted = formatStepTime(order.deliveredAt ?? order.updatedAt);
    if (deliveredFormatted) stageTimes.set(6, deliveredFormatted);
  }
  if (cancelled && !terminalEntry) {
    terminalEntry = { note: null, at: formatStepTime(order.updatedAt) };
  }

  async function doCancel() {
    if (!order) return;
    setCancelling(true);
    setError('');
    try {
      const updated = await cancelOrder(order.orderRef);
      setLiveOrder(updated);
      setConfirm(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kughairi oda.');
    } finally {
      setCancelling(false);
    }
  }

  async function doSubmitReview() {
    if (!order || !rating) return;
    setReviewing(true);
    setError('');
    try {
      const res = await api.submitReview(order.orderRef, {
        rating,
        ...(review.trim() ? { comment: review.trim() } : {}),
      });
      setLiveOrder({ ...order, review: res.review });
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma tathmini.');
    } finally {
      setReviewing(false);
    }
  }

  return <div className="space-y-4">
    <Back to="/oda" label="Oda" /><Title title={`Oda ${order.orderRef}`} description={order.vendor.name} />
    {error && <ErrorMessage text={error} />}
    <ActiveCard order={order} />
    {delayNotice && (
      <div role="status" className="flex items-start gap-2.5 rounded-2xl border border-brand-secondary/20 bg-background px-4 py-3 text-sm text-text">
        <Clock3 size={18} className="mt-0.5 shrink-0 text-brand-secondary" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words leading-snug">{delayNotice}</p>
      </div>
    )}
    <section className={panel} aria-labelledby="timeline-heading">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="timeline-heading" className="font-extrabold">Hatua za oda</h2>
        <span className="text-[11px] font-medium text-muted">Saa za Afrika Mashariki (EAT)</span>
      </div>
      {cancelled && terminalEntry && (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-error/30 bg-error/5 p-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-error text-surface"><X size={15} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <p className="text-sm font-extrabold text-error">{orderStatusLabel(order.status)}</p>
              {terminalEntry.at && <time className="text-[11px] font-medium text-muted">{terminalEntry.at}</time>}
            </div>
            <p className="break-words text-xs text-text">{terminalEntry.note || (order.status === 'REJECTED' ? 'Mgahawa haukuweza kupokea oda hii.' : 'Oda hii imeghairiwa.')}</p>
          </div>
        </div>
      )}
      <ol>
        {timeline.map((step, index) => {
          const isCurrent = !cancelled && index === stage;
          const isDone = !cancelled && index < stage;
          const timeLabel = stageTimes.get(index);
          return <li key={step.title} aria-current={isCurrent ? 'step' : undefined} className="relative flex min-h-14 gap-3 pb-2 last:min-h-0 last:pb-0">
            {index < timeline.length - 1 && <span className={`absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 ${isDone ? 'bg-success' : 'bg-border'}`} />}
            <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${isDone ? 'bg-success text-surface' : isCurrent ? 'bg-brand-primary text-surface' : 'bg-background text-muted ring-1 ring-inset ring-border'}`}>{isDone ? <Check size={15} /> : index + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-text">
                  <span>{step.title}</span>
                  {isCurrent && <span className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-[10px] font-extrabold text-brand-primary">Sasa</span>}
                </p>
                {timeLabel && <time className="whitespace-nowrap text-[11px] font-medium tabular-nums text-muted">{timeLabel}</time>}
              </div>
              <p className="text-sm text-muted">{step.label}</p>
            </div>
          </li>;
        })}
      </ol>
    </section>
    <section className={`${panel} space-y-3`} aria-label="Risiti ya oda">
      <h2 className="font-extrabold">Risiti</h2>
      {order.items.map(line => <p key={line.id} className="flex items-start justify-between gap-3 text-sm"><span className="min-w-0 flex-1 break-words">{line.quantity} × {line.nameSnapshot}</span><strong className="shrink-0 whitespace-nowrap tabular-nums">{tzs(line.lineTotalTzs)}</strong></p>)}
      <div className="border-t border-dashed border-border pt-3"><Totals subtotal={order.foodSubtotalTzs} fee={order.deliveryFeeTzs} /></div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Wallet size={18} className="shrink-0 text-brand-secondary" />
        <span className="rounded-full bg-background px-2.5 py-0.5 font-bold">{methodName}</span>
        <StatusPill tone={payBadge.tone}>{payBadge.text}</StatusPill>
      </p>
      <p className="flex gap-2 text-sm"><MapPin size={18} className="shrink-0 text-brand-primary" />{order.deliveryLandmark} ({order.zone.name})</p>
      {order.customerNote && <p className="text-sm text-muted">Maelekezo: {order.customerNote}</p>}
    </section>
    {(showReviewPrompt || sent || Boolean(order.review)) && completed && !cancelled && (
      <section className={`${panel} space-y-3 ${order.isFirstDeliveredOrder && showReviewPrompt ? 'border-brand-secondary ring-1 ring-brand-secondary/20' : ''}`} aria-label="Tathmini">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-extrabold">Tathmini oda</h2>
          {order.isFirstDeliveredOrder && showReviewPrompt && (
            <span className="rounded-full bg-brand-secondary px-2.5 py-0.5 text-[11px] font-bold text-warning">Oda yako ya kwanza!</span>
          )}
        </div>
        {sent || order.review ? (
          <p className="text-sm font-semibold text-brand-leaf" role="status">
            Asante kwa tathmini yako ({order.review?.rating ?? rating} ★)!
          </p>
        ) : (
          <>
            <p className="text-xs text-muted">Tathmini yako inasaidia kuinua ubora wa migahawa na wasafirishaji bora.</p>
            <StarRating value={rating} onChange={setRating} />
            <textarea className={field} rows={2} value={review} onChange={event => setReview(event.target.value)} placeholder="Andika maoni yako (hiari)" maxLength={300} aria-label="Maoni yako" />
            <button type="button" className={`${primary} w-full disabled:opacity-50`} disabled={!rating || reviewing} onClick={() => void doSubmitReview()}>
              {reviewing ? 'Inatuma...' : 'Tuma tathmini'}
            </button>
          </>
        )}
      </section>
    )}
    {!isOrderActive(order.status) && catalogStatus === 'ready' && order.items.length > 0 && (
      <button
        type="button"
        className={`${secondary} w-full`}
        onClick={() => { if (reorderFromOrder(order).ok) navigate('/kikapu'); }}
      >
        <RotateCcw size={17} aria-hidden="true" /> Agiza tena
      </button>
    )}
    <a
      href={reportProblemHref(order)}
      target="_blank"
      rel="noopener noreferrer"
      className={`${secondary} w-full`}
    >
      <MessageSquareWarning size={17} aria-hidden="true" /> Ripoti tatizo
    </a>
    {canShowCancel && (
      <>
        <button className={`${secondary} w-full`} onClick={() => setConfirm(!confirm)} aria-expanded={confirm}><X size={17} />Ghairi Oda</button>
        {confirm && <div className={`${panel} space-y-3`} role="group" aria-label="Thibitisha kughairi oda">
          <p className="text-sm">Una uhakika ungependa kughairi {order.orderRef}?</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={cancelling} className={`${secondary} border-error/40`} onClick={() => void doCancel()}>{cancelling ? 'Inaghairi...' : 'Ndiyo, ghairi oda'}</button>
            <button className={secondary} onClick={() => setConfirm(false)}>Endelea na oda</button>
          </div>
        </div>}
      </>
    )}
  </div>;
}
