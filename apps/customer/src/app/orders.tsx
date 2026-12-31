import { AlertTriangle, ArrowRight, Check, ChevronDown, ChevronRight, Clock3, KeyRound, Loader2, Lock, MapPin, MessageSquareWarning, Minus, Plus, RotateCcw, ShieldCheck, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import { formatDate, translatePaymentStatus, type Lang, type TranslationKey } from '../i18n/translations';
import { api, type CustomerOrder, type OrderStatus, type PaymentStatus } from '../lib/api';
import { paymentOptions, priceOf } from '../lib/constants';
import { RouteMini } from './map';
import { QrMatrix } from './qr';
import { useCatalog } from './catalog';
import { isOrderActive, orderStatusLabel, tzs, useCustomer } from './state';
import { Back, Empty, ErrorMessage, field, FoodPhoto, panel, primary, RatingValue, secondary, Skeleton, StarRating, StatusPill, statusToneOf, Title, type StatusTone } from './ui';

function Totals({ subtotal, fee }: { subtotal: number; fee: number }) {
  const { t } = useI18n();
  return <dl className="space-y-2 text-sm">
    <div className="flex justify-between gap-3"><dt className="text-muted">{t('cart.food')}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{tzs(subtotal)}</dd></div>
    <div className="flex justify-between gap-3"><dt className="text-muted">{t('cart.delivery')}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{tzs(fee)}</dd></div>
    <div className="flex justify-between gap-3 border-t border-dashed border-border pt-3 text-lg font-extrabold"><dt>{t('cart.total')}</dt><dd className="whitespace-nowrap tabular-nums">{tzs(subtotal + fee)}</dd></div>
  </dl>;
}

function NoCartEmpty() {
  const { t } = useI18n();
  return <Empty title={t('cart.emptyTitle')} detail={t('cart.emptyDetail')}
    action={<Link to="/" className={primary}>{t('cart.browseVendors')} <ArrowRight size={17} /></Link>} />;
}

export function Cart() {
  const { t } = useI18n();
  const { cart, restaurant, subtotal, fee, changeItem, draft, setDraft, reorderNotices, clearReorderNotices, unavailableCartItems, isVendorClosed } = useCustomer();
  const { itemOf } = useCatalog();
  const blocked = isVendorClosed || unavailableCartItems.length > 0;
  return <div className="space-y-4">
    <Title title={t('cart.title')} description={restaurant?.name ?? t('cart.emptySubtitle')} />
    {!cart.length ? <NoCartEmpty /> : <>
      {isVendorClosed && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words font-semibold">{t('cart.closedWarning', { name: restaurant?.name ?? '' })}</p>
      </div>}
      {unavailableCartItems.length > 0 && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words font-semibold">{t('cart.unavailableWarning', { items: unavailableCartItems.map(i => i.name).join(', ') })}</p>
      </div>}
      {reorderNotices.length > 0 && <div role="status" className="rounded-2xl border border-brand-primary/30 bg-brand-primary/5 p-3.5 text-sm text-text">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-brand-primary" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="font-extrabold">{t('cart.reviewNotices')}</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-text">
                {reorderNotices.map((notice, index) => <li key={index} className="break-words">{notice}</li>)}
              </ul>
            </div>
          </div>
          <button type="button" onClick={clearReorderNotices} aria-label={t('cart.dismissNotice')} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-surface">
            <X size={16} />
          </button>
        </div>
      </div>}
      <section className={`${panel} divide-y divide-border`} aria-label={t('cart.itemsAria')}>
        {cart.map(line => {
          const item = itemOf(line.itemId);
          return item && <div key={line.itemId} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <h2 className={`break-words font-bold ${item.unavailable ? 'text-muted line-through' : ''}`}>{item.name}</h2>
                {item.unavailable && <span className="shrink-0 whitespace-nowrap rounded-md bg-error/10 px-1.5 py-0.5 text-[11px] font-bold text-error">{t('cart.itemUnavailable')}</span>}
                {!item.unavailable && item.discount > 0 && <span className="shrink-0 whitespace-nowrap rounded-md bg-brand-primary px-1.5 py-0.5 text-[11px] font-extrabold text-surface">-{item.discount}%</span>}
              </div>
              <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm">
                <span className={`whitespace-nowrap font-bold tabular-nums ${item.unavailable ? 'text-muted' : item.discount > 0 ? 'text-brand-primary' : 'text-muted'}`}>{tzs(priceOf(item) * line.qty)}</span>
                {!item.unavailable && item.discount > 0 && <s className="whitespace-nowrap text-xs font-medium tabular-nums text-muted">{tzs(item.price * line.qty)}</s>}
              </p>
            </div>
            {item.unavailable ? (
              <button type="button" onClick={() => changeItem(item.id, -line.qty)} className={`${secondary} shrink-0 border-error/40 text-error`}>
                {t('cart.remove')}
              </button>
            ) : (
              <div className="flex shrink-0 items-center rounded-full border border-border">
                <button onClick={() => changeItem(item.id, -1)} className="grid size-11 place-items-center rounded-full" aria-label={t('cart.decreaseAria', { name: item.name })}><Minus size={17} /></button>
                <span className="min-w-6 text-center text-sm font-bold tabular-nums">{line.qty}</span>
                <button onClick={() => changeItem(item.id, 1)} disabled={line.qty >= 99} className="grid size-11 place-items-center rounded-full disabled:cursor-not-allowed disabled:text-muted" aria-label={t('cart.increaseAria', { name: item.name })}><Plus size={17} /></button>
              </div>
            )}
          </div>;
        })}
      </section>
      <label className={`${panel} block space-y-2 text-sm font-bold`}>
        {t('cart.notesLabel')} <span className="font-normal text-muted">{t('shell.optional')}</span>
        <textarea className={field} rows={2} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} placeholder={t('cart.notesPlaceholder')} maxLength={200} />
      </label>
      <div className={`${panel} space-y-4`}>
        <Totals subtotal={subtotal} fee={fee} />
        {blocked ? (
          <>
            <p className="text-xs font-semibold text-error">
              {t(isVendorClosed ? 'cart.blockedClosed' : 'cart.blockedUnavailable')}
            </p>
            <button type="button" disabled className={`${primary} min-h-12 w-full text-base opacity-60`}>
              {t('cart.proceed')} <ArrowRight size={17} />
            </button>
          </>
        ) : (
          <Link to="/kikapu/malipo" className={`${primary} min-h-12 w-full text-base`}>{t('cart.proceed')} <ArrowRight size={17} /></Link>
        )}
      </div>
    </>}
  </div>;
}

export function Checkout() {
  const { t } = useI18n();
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
      setSubmitError(t('checkout.errClosed', { name: restaurant?.name ?? t('vendor.back') }));
      return;
    }
    if (unavailableCartItems.length > 0) {
      setSubmitError(t('checkout.errUnavailable', { items: unavailableCartItems.map(i => i.name).join(', ') }));
      return;
    }
    const landmark = draft.landmark.trim();
    if (!landmark) {
      setLandmarkError(t('checkout.errLandmarkRequired'));
      return;
    }
    if (landmark.length < 3) {
      setLandmarkError(t('checkout.errLandmarkShort'));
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
      setSubmitError(cause instanceof Error ? cause.message : t('checkout.errSubmit'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return <div className="space-y-4">
    <Back to="/kikapu" label={t('cart.title')} /><Title title={t('checkout.title')} description={t('checkout.subtitle')} />
    {!cart.length ? <NoCartEmpty /> : <form onSubmit={submit} noValidate className="space-y-3">
      {blocked && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-error/30 bg-error/5 p-3.5 text-sm text-text">
          <div className="flex items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words font-semibold">
              {isVendorClosed
                ? t('checkout.errClosed', { name: restaurant?.name ?? t('vendor.back') })
                : t('checkout.errUnavailable', { items: unavailableCartItems.map(i => i.name).join(', ') })}
            </p>
          </div>
          <Link to="/kikapu" className={`${secondary} w-full`}>{t('checkout.backToCart')}</Link>
        </div>
      )}
      <section className={`${panel} space-y-3`} aria-labelledby="checkout-address-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="checkout-address-heading" className="text-base font-extrabold">{t('checkout.address')}</h2>
          <span className="inline-flex min-w-0 items-center gap-1 text-xs font-semibold text-muted">
            <MapPin size={14} className="shrink-0 text-brand-primary" aria-hidden="true" />
            <span className="truncate">{restaurant?.zoneName || campus.name}</span>
          </span>
        </div>
        <label className="block text-sm font-bold">{t('checkout.landmarkLabel')}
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
            placeholder={t('checkout.landmarkPlaceholder')}
            maxLength={150}
          />
        </label>
        {landmarkError && <p id="landmark-error" role="alert" className="text-xs font-semibold text-error">{landmarkError}</p>}
        <label className="block text-sm font-bold">{t('cart.notesLabel')} <span className="font-normal text-muted">{t('shell.optional')}</span>
          <textarea rows={2} className={`${field} mt-1.5`} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} maxLength={200} placeholder={t('checkout.notesPlaceholder')} />
        </label>
      </section>

      <fieldset className={`${panel} space-y-2.5`}>
        <legend className="sr-only">{t('checkout.payment')}</legend>
        <p className="text-base font-extrabold" aria-hidden="true">{t('checkout.payment')}</p>
        <div className="space-y-2">
          {[...paymentOptions].reverse().map(option => {
            const active = draft.method === option.id;
            const detail = option.id === 'mobile' ? t('pay.mobileDetail') : t('pay.cashDetail');
            const name = option.id === 'mobile' ? t('pay.mobileName') : t('pay.cashName');
            return <label key={option.id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 focus-within:outline focus-within:outline-2 focus-within:outline-brand-secondary ${active ? 'border-brand-secondary bg-brand-secondary/5' : 'border-border bg-surface hover:bg-background'}`}>
              <input type="radio" name="payment" className="sr-only" checked={active} onChange={() => setDraft({ ...draft, method: option.id })} />
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${active ? 'border-brand-secondary bg-brand-secondary text-surface' : 'border-muted/50'}`}>
                {active && <Check size={12} strokeWidth={3} aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-text">{name}</span>
                <span className="block text-xs text-muted">{detail}</span>
              </span>
            </label>;
          })}
        </div>
      </fieldset>

      <section className={`${panel} space-y-3`} aria-labelledby="checkout-confirm-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="checkout-confirm-heading" className="text-base font-extrabold">{t('checkout.confirm')}</h2>
          <p className="truncate text-xs font-semibold text-muted">{restaurant ? `${restaurant.name} · ` : ''}{t('checkout.itemCount', { count })}</p>
        </div>
        <Totals subtotal={subtotal} fee={fee} />
        {submitError && <ErrorMessage text={submitError} />}
        <button type="submit" aria-busy={submitting} className={`${primary} min-h-12 w-full text-base disabled:opacity-60`} disabled={authLoading || submitting || blocked}>
          {submitting ? <><Loader2 size={18} className="animate-spin" aria-hidden="true" />{t('checkout.submitting')}</> : <><Lock size={17} aria-hidden="true" />{t('checkout.placeOrder')}</>}
        </button>
      </section>
    </form>}
  </div>;
}

function formatStepTime(iso: string | null | undefined, lang: Lang): string | null {
  if (!iso) return null;
  const formatted = formatDate(iso, lang, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  return formatted || null;
}

function delayNoticeKeyOf(order: CustomerOrder, nowMs: number): TranslationKey | null {
  if (!isOrderActive(order.status)) return null;
  const createdMs = new Date(order.createdAt).getTime();
  const updatedMs = new Date(order.updatedAt).getTime();
  if (!Number.isFinite(createdMs)) return null;
  if (order.status === 'PENDING' && nowMs - createdMs >= 10 * 60_000) return 'tracking.delayPending';
  if (order.status === 'READY' && Number.isFinite(updatedMs) && nowMs - updatedMs >= 15 * 60_000) return 'tracking.delayReady';
  if (nowMs - createdMs >= 45 * 60_000) return 'tracking.delayLate';
  return null;
}

function reportProblemHref(order: CustomerOrder, lang: Lang): string {
  const digits = (import.meta.env.VITE_SUPPORT_WHATSAPP?.trim() || '255618408568').replace(/\D/g, '') || '255618408568';
  const text = lang === 'en'
    ? `Hello ODA, I need help with order ${order.orderRef} (${order.vendor.name}) — status: ${orderStatusLabel(order.status, lang)}.`
    : `Habari ODA, nahitaji msaada kuhusu oda ${order.orderRef} (${order.vendor.name}) — hali: ${orderStatusLabel(order.status, lang)}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const progressStepKeys: readonly TranslationKey[] = [
  'orders.step.receiving',
  'orders.step.preparing',
  'orders.step.onTheWay',
  'orders.step.arrived',
];
const timelineKeys: readonly { title: TranslationKey; label: TranslationKey }[] = [
  { title: 'tracking.stage0Title', label: 'tracking.stage0Label' },
  { title: 'tracking.stage1Title', label: 'tracking.stage1Label' },
  { title: 'tracking.stage2Title', label: 'tracking.stage2Label' },
  { title: 'tracking.stage3Title', label: 'tracking.stage3Label' },
  { title: 'tracking.stage4Title', label: 'tracking.stage4Label' },
  { title: 'tracking.stage5Title', label: 'tracking.stage5Label' },
  { title: 'tracking.stage6Title', label: 'tracking.stage6Label' },
];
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

function paymentLabel(status: PaymentStatus, lang: Lang): { text: string; tone: StatusTone } {
  const text = translatePaymentStatus(status, lang);
  switch (status) {
    case 'PAID': return { text, tone: 'success' };
    case 'PENDING_CONFIRMATION': return { text, tone: 'warning' };
    case 'REFUNDED': return { text, tone: 'error' };
    default: return { text, tone: 'neutral' };
  }
}

function ActiveCard({ order }: { order: CustomerOrder }) {
  const { lang, t } = useI18n();
  const { campus } = useCustomer();
  const { restaurantOf } = useCatalog();
  const [details, setDetails] = useState(false);
  const localVendor = restaurantOf(order.vendor.slug) ?? restaurantOf(order.vendor.id);
  const cancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const stage = stageIndexOf(order.status);
  const completed = order.status === 'DELIVERED';
  const methodName = order.paymentMethod === 'MOBILE_MONEY' ? t('pay.mobileShort') : t('pay.cashName');

  return <section className={`${panel} space-y-4`} aria-label={t('orders.activeAria')}>
    <div className="flex items-center gap-3">
      {localVendor && <FoodPhoto src={localVendor.image} className="aspect-square size-12 shrink-0 rounded-full" alt="" />}
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg font-extrabold leading-tight">{order.vendor.name}</h2>
        {localVendor && <RatingValue value={localVendor.rating} count={localVendor.ratings} />}
      </div>
      <StatusPill tone={statusToneOf(order.status)}>{orderStatusLabel(order.status, lang)}</StatusPill>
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
              <KeyRound size={15} className="shrink-0 text-brand-primary" aria-hidden="true" /> {t('orders.deliveryCodeTitle')}
            </p>
            <p className="mt-0.5 text-xs text-muted">{t('orders.deliveryCodeHint')}</p>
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
        <p className="text-xs font-semibold text-muted">{t(completed ? 'orders.statusHeading' : 'orders.currentStepHeading')}</p>
        <p className="text-2xl font-black leading-tight">{orderStatusLabel(order.status, lang)}</p>
      </div>
    </div>}

    {!cancelled && <div className="space-y-1.5">
      <div className="flex gap-1.5" role="progressbar" aria-label={t('orders.progressAria')} aria-valuemin={1} aria-valuemax={4} aria-valuenow={progressOf(stage) + 1} aria-valuetext={t(progressStepKeys[progressOf(stage)]!)}>
        {progressStepKeys.map((key, index) => <span key={key} className={`h-1.5 flex-1 rounded-full ${index <= progressOf(stage) ? 'bg-success' : 'bg-border'}`} />)}
      </div>
      <ol className="grid grid-cols-4 gap-1">{progressStepKeys.map((key, index) => <li key={key} className={`break-words text-center text-[11px] leading-tight ${index === progressOf(stage) ? 'font-extrabold text-brand-leaf' : 'text-muted'}`}>{t(key)}</li>)}</ol>
    </div>}

    <p className="flex items-center gap-2 rounded-xl bg-background px-3 py-2 text-xs text-muted">
      <ShieldCheck size={16} className="shrink-0 text-brand-secondary" />
      {t('orders.privacyNotice')}
    </p>

    <div className="rounded-2xl border border-border">
      <button type="button" onClick={() => setDetails(!details)} aria-expanded={details} aria-controls={`delivery-${order.orderRef}`} className="flex min-h-14 w-full items-center justify-between gap-3 px-3 py-2 text-left">
        <span className="min-w-0"><span className="block text-xs text-muted">{t('orders.deliveryDetails')}</span><span className="block truncate text-sm font-bold">{order.deliveryLandmark}</span></span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-background"><ChevronDown size={18} className={details ? 'rotate-180' : ''} /></span>
      </button>
      {details && <dl id={`delivery-${order.orderRef}`} className="space-y-2 border-t border-border px-3 py-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{t('orders.zone')}</dt><dd className="min-w-0 break-words text-right font-semibold">{order.zone.name}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{t('orders.place')}</dt><dd className="min-w-0 break-words text-right font-semibold">{order.deliveryLandmark}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{t('orders.instructions')}</dt><dd className="min-w-0 break-words text-right font-semibold">{order.customerNote || t('shell.none')}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{t('orders.payment')}</dt><dd className="min-w-0 break-words text-right font-semibold">{methodName}</dd></div>
      </dl>}
    </div>
  </section>;
}

export function Orders() {
  const { lang, t } = useI18n();
  const { orders, ordersLoading, ordersError, refreshOrders, active, user, reorderFromOrder } = useCustomer();
  const { status: catalogStatus } = useCatalog();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'active' | 'past'>('all');
  const visible = orders.filter(order => {
    const isActive = isOrderActive(order.status);
    return filter === 'all' || (filter === 'active' ? isActive : !isActive);
  });
  return <div className="space-y-4">
    <Title title={t('orders.title')} description={t('orders.subtitle')} />
    {!user ? (
      <Empty title={t('orders.signInTitle')} detail={t('orders.signInDetail')} action={<Link to="/ingia" className={primary}>{t('auth.signIn')}</Link>} />
    ) : ordersLoading && !orders.length ? (
      <Skeleton label={t('shell.loadingOrders')} />
    ) : (
      <>
        {ordersError && <div className="space-y-2"><ErrorMessage text={ordersError} retry={() => void refreshOrders(false)} /></div>}
        {active && <><ActiveCard order={active} /><Link to={`/oda/${active.orderRef}`} className={`${secondary} w-full`}>{t('orders.viewAllSteps')} <ChevronRight size={17} /></Link></>}
        <h2 className="pt-2 text-lg font-extrabold">{t('orders.history')}</h2>
        <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label={t('orders.filterAria')}>
          {([['all', 'orders.filterAll'], ['active', 'orders.filterActive'], ['past', 'orders.filterPast']] as const).map(([value, key]) => <button key={value}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${filter === value ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface'}`} onClick={() => setFilter(value)} aria-pressed={filter === value}>{t(key)}</button>)}
        </div>
        {visible.length ? visible.map(order => {
          const canReorder = catalogStatus === 'ready' && order.items.length > 0;
          return <article key={order.id} className={`${panel} space-y-3`}>
            <Link to={`/oda/${order.orderRef}`} className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-brand-primary">{order.orderRef}</p>
                <h3 className="mt-1 truncate font-extrabold">{order.vendor.name}</h3>
                <p className="mt-1 text-sm text-muted">{formatDate(order.createdAt, lang)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="space-y-1.5 text-right">
                  <StatusPill tone={statusToneOf(order.status)}>{orderStatusLabel(order.status, lang)}</StatusPill>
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
                <RotateCcw size={16} aria-hidden="true" /> {t('home.reorder')}
              </button>
            </div>}
          </article>;
        }) : <Empty title={t('orders.emptyTitle')} detail={t('orders.emptyDetail')} action={<Link to="/" className={primary}>{t('cart.browseVendors')}</Link>} />}
      </>
    )}
  </div>;
}

export function Tracking() {
  const { lang, t } = useI18n();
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
        if (active && !silent) setError(cause instanceof Error ? cause.message : t('tracking.notFoundTitle'));
      } finally {
        if (active && !silent) setLoading(false);
      }
    };
    void fetchOne(Boolean(liveOrder));
    const timer = window.setInterval(() => { void fetchOne(true); }, 7_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ref, user, t]);

  const order = liveOrder ?? orders.find(entry => entry.orderRef === ref || entry.id === ref) ?? null;

  if (!user) {
    return <Empty title={t('tracking.signInTitle')} detail={t('tracking.signInDetail')} action={<Link className={primary} to="/ingia">{t('auth.signIn')}</Link>} />;
  }
  if (loading && !order) {
    return <div className="space-y-4"><Back to="/oda" label={t('orders.title')} /><Skeleton label={t('shell.loadingOrder')} /></div>;
  }
  if (!order) {
    return <div className="space-y-4">
      <Back to="/oda" label={t('orders.title')} />
      {error && <ErrorMessage text={error} />}
      <Empty title={t('tracking.notFoundTitle')} detail={t('tracking.notFoundDetail')} action={<Link className={primary} to="/oda">{t('tracking.myOrders')}</Link>} />
    </div>;
  }

  const cancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const stage = stageIndexOf(order.status);
  const completed = order.status === 'DELIVERED';
  const canShowCancel = order.status === 'PENDING' || order.status === 'ACCEPTED' || order.status === 'PREPARING' || order.status === 'READY';
  const showReviewPrompt = completed && !order.review && !sent;
  const payBadge = cancelled ? { text: t('tracking.paymentCancelled'), tone: 'error' as const } : paymentLabel(order.paymentStatus, lang);
  const methodName = order.paymentMethod === 'MOBILE_MONEY' ? t('pay.mobileShort') : t('pay.cashName');
  const delayKey = delayNoticeKeyOf(order, now);
  const stageTimes = new Map<number, string>();
  let terminalEntry: { note: string | null; at: string | null } | null = null;
  for (const entry of order.history ?? []) {
    if (entry.toStatus === 'CANCELLED' || entry.toStatus === 'REJECTED') {
      terminalEntry = { note: entry.note, at: formatStepTime(entry.createdAt, lang) };
      continue;
    }
    const idx = stageIndexOf(entry.toStatus);
    const formatted = formatStepTime(entry.createdAt, lang);
    if (formatted) stageTimes.set(idx, formatted);
  }
  if (!stageTimes.has(0)) {
    const createdFormatted = formatStepTime(order.createdAt, lang);
    if (createdFormatted) stageTimes.set(0, createdFormatted);
  }
  if (completed && !stageTimes.has(6)) {
    const deliveredFormatted = formatStepTime(order.deliveredAt ?? order.updatedAt, lang);
    if (deliveredFormatted) stageTimes.set(6, deliveredFormatted);
  }
  if (cancelled && !terminalEntry) {
    terminalEntry = { note: null, at: formatStepTime(order.updatedAt, lang) };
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
      setError(cause instanceof Error ? cause.message : t('tracking.cancelError'));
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
      setError(cause instanceof Error ? cause.message : t('tracking.reviewError'));
    } finally {
      setReviewing(false);
    }
  }

  return <div className="space-y-4">
    <Back to="/oda" label={t('orders.title')} /><Title title={t('tracking.orderRefTitle', { ref: order.orderRef })} description={order.vendor.name} />
    {error && <ErrorMessage text={error} />}
    <ActiveCard order={order} />
    {delayKey && (
      <div role="status" className="flex items-start gap-2.5 rounded-2xl border border-brand-secondary/20 bg-background px-4 py-3 text-sm text-text">
        <Clock3 size={18} className="mt-0.5 shrink-0 text-brand-secondary" aria-hidden="true" />
        <p className="min-w-0 flex-1 break-words leading-snug">{t(delayKey)}</p>
      </div>
    )}
    <section className={panel} aria-labelledby="timeline-heading">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="timeline-heading" className="font-extrabold">{t('tracking.timelineHeading')}</h2>
        <span className="text-[11px] font-medium text-muted">{t('tracking.eatLabel')}</span>
      </div>
      {cancelled && terminalEntry && (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-error/30 bg-error/5 p-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-error text-surface"><X size={15} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <p className="text-sm font-extrabold text-error">{orderStatusLabel(order.status, lang)}</p>
              {terminalEntry.at && <time className="text-[11px] font-medium text-muted">{terminalEntry.at}</time>}
            </div>
            <p className="break-words text-xs text-text">{terminalEntry.note || t(order.status === 'REJECTED' ? 'tracking.rejectedFallback' : 'tracking.cancelledFallback')}</p>
          </div>
        </div>
      )}
      <ol>
        {timelineKeys.map((step, index) => {
          const isCurrent = !cancelled && index === stage;
          const isDone = !cancelled && index < stage;
          const timeLabel = stageTimes.get(index);
          return <li key={step.title} aria-current={isCurrent ? 'step' : undefined} className="relative flex min-h-14 gap-3 pb-2 last:min-h-0 last:pb-0">
            {index < timelineKeys.length - 1 && <span className={`absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 ${isDone ? 'bg-success' : 'bg-border'}`} />}
            <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${isDone ? 'bg-success text-surface' : isCurrent ? 'bg-brand-primary text-surface' : 'bg-background text-muted ring-1 ring-inset ring-border'}`}>{isDone ? <Check size={15} /> : index + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-text">
                  <span>{t(step.title)}</span>
                  {isCurrent && <span className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-[10px] font-extrabold text-brand-primary">{t('shell.now')}</span>}
                </p>
                {timeLabel && <time className="whitespace-nowrap text-[11px] font-medium tabular-nums text-muted">{timeLabel}</time>}
              </div>
              <p className="text-sm text-muted">{t(step.label)}</p>
            </div>
          </li>;
        })}
      </ol>
    </section>
    <section className={`${panel} space-y-3`} aria-label={t('tracking.receiptAria')}>
      <h2 className="font-extrabold">{t('tracking.receiptHeading')}</h2>
      {order.items.map(line => <p key={line.id} className="flex items-start justify-between gap-3 text-sm"><span className="min-w-0 flex-1 break-words">{line.quantity} × {line.nameSnapshot}</span><strong className="shrink-0 whitespace-nowrap tabular-nums">{tzs(line.lineTotalTzs)}</strong></p>)}
      <div className="border-t border-dashed border-border pt-3"><Totals subtotal={order.foodSubtotalTzs} fee={order.deliveryFeeTzs} /></div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Wallet size={18} className="shrink-0 text-brand-secondary" />
        <span className="rounded-full bg-background px-2.5 py-0.5 font-bold">{methodName}</span>
        <StatusPill tone={payBadge.tone}>{payBadge.text}</StatusPill>
      </p>
      <p className="flex gap-2 text-sm"><MapPin size={18} className="shrink-0 text-brand-primary" />{order.deliveryLandmark} ({order.zone.name})</p>
      {order.customerNote && <p className="text-sm text-muted">{t('tracking.notePrefix')} {order.customerNote}</p>}
    </section>
    {(showReviewPrompt || sent || Boolean(order.review)) && completed && !cancelled && (
      <section className={`${panel} space-y-3 ${order.isFirstDeliveredOrder && showReviewPrompt ? 'border-brand-secondary ring-1 ring-brand-secondary/20' : ''}`} aria-label={t('tracking.reviewHeading')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-extrabold">{t('tracking.reviewHeading')}</h2>
          {order.isFirstDeliveredOrder && showReviewPrompt && (
            <span className="rounded-full bg-brand-secondary px-2.5 py-0.5 text-[11px] font-bold text-warning">{t('tracking.firstOrderBadge')}</span>
          )}
        </div>
        {sent || order.review ? (
          <p className="text-sm font-semibold text-brand-leaf" role="status">
            {t('tracking.reviewThanks', { rating: order.review?.rating ?? rating })}
          </p>
        ) : (
          <>
            <p className="text-xs text-muted">{t('tracking.reviewHint')}</p>
            <StarRating value={rating} onChange={setRating} />
            <textarea className={field} rows={2} value={review} onChange={event => setReview(event.target.value)} placeholder={t('tracking.reviewPlaceholder')} maxLength={300} aria-label={t('tracking.reviewPlaceholder')} />
            <button type="button" className={`${primary} w-full disabled:opacity-50`} disabled={!rating || reviewing} onClick={() => void doSubmitReview()}>
              {t(reviewing ? 'tracking.reviewSending' : 'tracking.reviewSubmit')}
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
        <RotateCcw size={17} aria-hidden="true" /> {t('home.reorder')}
      </button>
    )}
    <a
      href={reportProblemHref(order, lang)}
      target="_blank"
      rel="noopener noreferrer"
      className={`${secondary} w-full`}
    >
      <MessageSquareWarning size={17} aria-hidden="true" /> {t('tracking.reportProblem')}
    </a>
    {canShowCancel && (
      <>
        <button className={`${secondary} w-full`} onClick={() => setConfirm(!confirm)} aria-expanded={confirm}><X size={17} />{t('tracking.cancelOrder')}</button>
        {confirm && <div className={`${panel} space-y-3`} role="group" aria-label={t('tracking.cancelOrder')}>
          <p className="text-sm">{t('tracking.cancelConfirmTitle', { ref: order.orderRef })}</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={cancelling} className={`${secondary} border-error/40`} onClick={() => void doCancel()}>{t(cancelling ? 'tracking.cancelConfirmBusy' : 'tracking.cancelConfirmYes')}</button>
            <button className={secondary} onClick={() => setConfirm(false)}>{t('tracking.cancelConfirmNo')}</button>
          </div>
        </div>}
      </>
    )}
  </div>;
}
