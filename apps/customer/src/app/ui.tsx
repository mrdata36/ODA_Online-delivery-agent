import { AlertCircle, ArrowLeft, BadgeCheck, ChefHat, Eye, EyeOff, Heart, RotateCw, ShoppingBag, Star, WifiOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import type { Restaurant } from '../lib/constants';
import { tzs, useCustomer } from './state';

export const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 py-2 text-sm font-bold text-surface hover:bg-brand-primary-dark disabled:cursor-not-allowed disabled:bg-muted';
export const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-bold text-text hover:bg-background';
export const teal = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-secondary px-4 py-2 text-sm font-bold text-surface hover:bg-brand-secondary/90';
export const field = 'w-full min-h-11 rounded-xl border border-border bg-surface px-3 py-2.5 text-base text-text placeholder:text-muted focus:border-brand-secondary';
export const panel = 'rounded-2xl border border-border/60 bg-surface p-4 shadow-md shadow-text/5';

export function PasswordInput({
  className = '',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative w-full">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`w-full ${className} pr-12`}
      />
      <button
        type="button"
        onClick={() => setVisible(v => !v)}
        aria-label={t(visible ? 'shell.hideSecret' : 'shell.showSecret')}
        aria-pressed={visible}
        className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted transition-colors hover:bg-surface hover:text-brand-secondary"
      >
        {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
      </button>
    </div>
  );
}

export function Logo({ className = 'h-7 w-auto' }: { className?: string }) {
  return <img src="/logo.svg" alt="ODA" decoding="async" className={`${className} shrink-0 object-contain`} />;
}

export type StatusTone = 'success' | 'warning' | 'info' | 'error' | 'neutral';

export function statusToneOf(status: string): StatusTone {
  const key = status.trim().toUpperCase();
  if (['DELIVERED', 'PAID', 'APPROVED', 'AVAILABLE', 'CONVERTED', 'RESOLVED', 'WAZI', 'ONLINE', 'ACTIVE', 'IMEKAMILIKA'].includes(key)) {
    return 'success';
  }
  if (['CANCELLED', 'REJECTED', 'VOIDED', 'SUSPENDED', 'IMEISHA', 'IMEFUNGWA', 'IMEGHAIRIWA', 'REFUNDED'].includes(key)) {
    return 'error';
  }
  if (['PENDING', 'REQUESTED', 'PENDING_CONFIRMATION', 'INASUBIRI', 'INAPIKWA', 'DELAYED', 'IMECHELEWA'].includes(key)) {
    return 'warning';
  }
  if (['ACCEPTED', 'PREPARING', 'READY', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'KWENYE SAFARI'].includes(key)) {
    return 'info';
  }
  return 'neutral';
}

const statusToneStyles: Record<StatusTone, string> = {
  success: 'border-success/30 bg-success/10 text-brand-leaf',
  warning: 'border-warning/60 bg-warning/15 text-text',
  info: 'border-brand-secondary/25 bg-brand-secondary/10 text-brand-secondary',
  error: 'border-error/30 bg-error/5 text-error',
  neutral: 'border-border bg-background text-text',
};

export function StatusPill({ children, tone = 'success' }: { children: ReactNode; tone?: StatusTone }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide ${statusToneStyles[tone]}`}>
      {tone === 'success' && <BadgeCheck size={14} aria-hidden="true" />}
      {children}
    </span>
  );
}

export const StatusBadge = StatusPill;

export function RatingValue({ value, count }: { value: string; count?: number }) {
  return <span className="inline-flex items-center gap-1 text-sm font-bold"><Star size={15} className="fill-warning text-warning" aria-hidden="true" />{value}{count ? <span className="font-normal text-muted">({count})</span> : null}</span>;
}

export function StarRating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { t } = useI18n();
  return <div className="flex gap-1" role="radiogroup" aria-label={t('tracking.reviewAria')}>
    {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={t('tracking.starAria', { n })} onClick={() => onChange(n)} className="grid size-11 place-items-center rounded-xl">
      <Star size={30} className={n <= value ? 'fill-warning text-warning' : 'text-border'} />
    </button>)}
  </div>;
}

export function FoodPhoto({ src, className = '', alt = '', eager = false }: { src?: string | null; className?: string; alt?: string; eager?: boolean }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return failed || !src ? <div className={`grid place-items-center bg-brand-primary/10 text-text ${className}`} aria-label={t('shell.imageUnavailable')}><ChefHat size={28} aria-hidden="true" /></div>
    : <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(true)} className={`block object-cover ${className}`} />;
}

export function Back({ to, label }: { to: string; label: string }) {
  return <Link to={to} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg pr-3 text-sm font-semibold text-brand-secondary"><ArrowLeft size={17} />{label}</Link>;
}

export function Title({ title, description }: { title: string; description?: string }) {
  return <div className="space-y-1"><h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>{description && <p className="text-sm text-muted">{description}</p>}</div>;
}

export function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className={`${panel} flex flex-col items-center gap-3 py-10 text-center`}>
    <div className="grid size-12 place-items-center rounded-full bg-brand-secondary/10"><ShoppingBag size={22} /></div>
    <h2 className="text-lg font-extrabold">{title}</h2><p className="max-w-sm text-sm text-muted">{detail}</p>{action}
  </div>;
}

export function ErrorMessage({
  text,
  title,
  retry,
  variant = 'default',
}: {
  text: string;
  title?: string;
  retry?: () => void;
  variant?: 'default' | 'network';
}) {
  const { t } = useI18n();
  if (retry) {
    const heading = title ?? t(variant === 'network' ? 'error.networkTitle' : 'error.loadFailedTitle');
    const Icon = variant === 'network' ? WifiOff : AlertCircle;
    return (
      <div
        role="alert"
        className="rounded-2xl border border-border/80 bg-surface px-5 py-7 text-center shadow-sm shadow-text/5"
      >
        <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-brand-primary/10 text-brand-primary ring-4 ring-brand-primary/5">
          <Icon size={24} aria-hidden="true" />
        </div>
        <h3 className="text-base font-extrabold tracking-tight text-text">{heading}</h3>
        <p className="mx-auto mt-1.5 max-w-[280px] break-words text-sm leading-relaxed text-muted">{text}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-secondary px-6 text-sm font-bold text-surface shadow-sm transition-colors hover:bg-brand-secondary/90 active:scale-[0.99]"
        >
          <RotateCw size={15} aria-hidden="true" />
          {t('shell.retry')}
        </button>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-2xl border border-error/20 bg-error/5 px-3.5 py-3 text-sm leading-snug text-text"
    >
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-error/15 text-error">
        <AlertCircle size={14} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 break-words font-medium">{text}</span>
    </div>
  );
}

export function Skeleton({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div role="status" className={`${panel} space-y-3 motion-safe:animate-pulse`}>
    <span className="sr-only">{label ?? t('shell.loading')}</span><div className="h-5 w-1/3 rounded bg-border" /><div className="h-4 w-2/3 rounded bg-border" /><div className="h-10 rounded-xl bg-background" />
  </div>;
}

export function VendorCardSkeleton({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div role="status" className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 shadow-sm shadow-text/5 motion-safe:animate-pulse">
    <span className="sr-only">{label ?? t('shell.loadingVendor')}</span>
    <div className="size-16 shrink-0 rounded-xl bg-border" />
    <div className="min-w-0 flex-1 space-y-2 py-0.5">
      <div className="h-4 w-2/3 rounded bg-border" />
      <div className="h-3.5 w-1/2 rounded bg-background" />
      <div className="h-3.5 w-1/3 rounded bg-border" />
    </div>
  </div>;
}

export function RestaurantPageSkeleton({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div role="status" className="space-y-4 motion-safe:animate-pulse">
    <span className="sr-only">{label ?? t('shell.loadingVendor')}</span>
    <div className="h-6 w-24 rounded-lg bg-border" />
    <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm shadow-text/5">
      <div className="h-40 w-full bg-border" />
      <div className="space-y-2.5 p-4">
        <div className="h-6 w-2/3 rounded bg-border" />
        <div className="h-4 w-full rounded bg-background" />
        <div className="h-4 w-1/2 rounded bg-border" />
      </div>
    </div>
    <div className="grid grid-cols-2 gap-3">
      {[0, 1, 2, 3].map(idx => <div key={idx} className="overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="aspect-[4/3] w-full bg-border" />
        <div className="space-y-2 p-2.5">
          <div className="h-4 w-1/2 rounded bg-border" />
          <div className="h-3.5 w-3/4 rounded bg-background" />
        </div>
      </div>)}
    </div>
  </div>;
}

export function HeartButton({ id, name, className = '' }: { id: string; name: string; className?: string }) {
  const { favorites, toggleFavorite } = useCustomer();
  const { t } = useI18n();
  const on = favorites.includes(id);
  return <button type="button" aria-pressed={on} aria-label={t(on ? 'home.favRemove' : 'home.favAdd', { name })}
    onClick={event => { event.preventDefault(); event.stopPropagation(); toggleFavorite(id); }}
    className={`grid size-11 place-items-center rounded-full ${className}`}>
    <Heart size={21} className={on ? 'fill-brand-primary text-brand-primary' : 'text-muted'} />
  </button>;
}

export function RestaurantCard({ restaurant, fee, km, eta }: { restaurant: Restaurant; fee: number; km?: number; eta?: [number, number] }) {
  const { t } = useI18n();
  const hasDistance = typeof km === 'number' && Number.isFinite(km)
    && Array.isArray(eta) && Number.isFinite(eta[0]) && Number.isFinite(eta[1]);
  const zoneLabel = restaurant.zoneName.trim();
  const areaLabel = restaurant.area === 'Vyuo' ? t('home.zone.vyuo') : t('home.zone.mtaani');
  return <div className="relative">
    <Link to={`/mgahawa/${restaurant.id}`} className="flex items-center gap-3 rounded-2xl border border-border/60 bg-surface p-2.5 pr-12 shadow-sm shadow-text/5 active:bg-background">
      <FoodPhoto src={restaurant.image} className={`aspect-square size-16 shrink-0 rounded-xl ${restaurant.isOpen ? '' : 'grayscale'}`} alt="" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <h3 className="truncate text-base font-extrabold">{restaurant.name}</h3>
          {!restaurant.isOpen && <span className="shrink-0 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-bold text-muted">{t('vendor.closed')}</span>}
        </div>
        <p className="truncate text-sm text-muted">{restaurant.cuisine ? `${restaurant.cuisine} · ` : ''}{areaLabel}</p>
        {hasDistance ? <p className="truncate text-sm font-bold text-brand-secondary">{`${km.toFixed(1)} km • ${eta[0]}–${eta[1]} ${t('shell.minUnit')}`}</p>
          : zoneLabel ? <p className="truncate text-sm font-bold text-brand-secondary">{zoneLabel}</p> : null}
        <p className="flex flex-wrap items-center gap-x-3 text-sm font-semibold"><RatingValue value={restaurant.rating} /><span className="whitespace-nowrap tabular-nums">{tzs(fee)}</span></p>
      </div>
    </Link>
    <HeartButton id={restaurant.id} name={restaurant.name} className="absolute right-0.5 top-0.5" />
  </div>;
}
