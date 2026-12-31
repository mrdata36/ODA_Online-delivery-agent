import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { formatDate, translateStatus, type Lang } from '../i18n/translations';

const tzsFormatter = new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 });
export const tzs = (n: number) => `TZS ${tzsFormatter.format(Number.isFinite(n) ? Math.round(n) : 0)}`;
export const fmtDate = (iso: string, lang: Lang = 'sw') => formatDate(iso, lang);

export function EmptyStatePanel({
  title,
  description,
  actionLabel,
  onAction,
  icon,
  compact = false,
  className = '',
}: {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border bg-app-bg/70 px-4 text-center ${compact ? 'min-h-32 py-5' : 'min-h-44 py-8'} ${className}`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-brand-primary">
        {icon ?? <Inbox size={19} aria-hidden="true" />}
      </span>
      <div className="max-w-xs space-y-1">
        <p className="text-sm font-bold text-text">{title ?? t('common.noDataYet')}</p>
        {description && <p className="text-xs leading-relaxed text-text-muted">{description}</p>}
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-primary px-4 text-xs font-bold text-surface transition-colors hover:bg-brand-green"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function exportCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const escape = (v: string | number | null | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map(r => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PaginationControls({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  const { t } = useI18n();
  if (totalItems <= pageSize) return null;
  const safePage = Math.max(1, Math.min(page, totalPages));
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <nav aria-label={t('common.paginationAria')} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
      <p className="font-medium text-text-muted">
        {t('common.showingRange', { start, end, total: totalItems })}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="min-h-11 rounded-full border border-border bg-surface px-4 font-bold text-text-secondary hover:bg-tint disabled:opacity-40"
        >
          {t('common.previous')}
        </button>
        <span className="px-1 font-bold text-text">
          {t('common.page')} {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="min-h-11 rounded-full border border-border bg-surface px-4 font-bold text-text-secondary hover:bg-tint disabled:opacity-40"
        >
          {t('common.next')}
        </button>
      </div>
    </nav>
  );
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
  success: 'border-success/30 bg-success/10 text-brand-green',
  warning: 'border-warning/60 bg-warning/15 text-text',
  info: 'border-brand-primary/25 bg-tint text-brand-primary',
  error: 'border-error/30 bg-error/5 text-error',
  neutral: 'border-border bg-app-bg text-text-secondary',
};

export function StatusPill({ status, tone }: { status: string; tone?: StatusTone }) {
  const { lang } = useI18n();
  const resolved = tone ?? statusToneOf(status);
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide ${statusToneStyles[resolved]}`}>
      {translateStatus(status, lang)}
    </span>
  );
}

export const StatusBadge = StatusPill;

export function KpiCard({
  label,
  value,
  trend,
  icon,
  accent = 'teal',
  testId,
}: {
  label: string;
  value: string | number;
  trend?: string;
  icon: ReactNode;
  accent?: 'teal' | 'green' | 'orange' | 'gold';
  testId?: string;
}) {
  const badge =
    accent === 'orange' ? 'bg-brand-accent/10 text-brand-accent border-brand-accent/20'
      : accent === 'gold' ? 'bg-warning/15 text-text border-warning/40'
        : accent === 'green' ? 'bg-success/15 text-brand-green border-success/25'
          : 'bg-tint text-brand-primary border-border';

  return (
    <div
      data-testid={testId}
      className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card"
    >
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-text-muted">{label}</p>
        <p className="mt-1 truncate font-display text-2xl font-bold text-text">{value}</p>
        {trend && <p className="mt-1 text-xs font-semibold text-brand-green">{trend}</p>}
      </div>
      <span className={`grid size-12 shrink-0 place-items-center rounded-2xl border ${badge}`}>
        {icon}
      </span>
    </div>
  );
}

export function AreaChartCard({
  title,
  subtitle,
  data,
  mode = 'revenue',
  right,
  testId,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
}: {
  title: string;
  subtitle?: string;
  data: { label: string; orders: number; revenue: number }[];
  mode?: 'revenue' | 'orders';
  right?: ReactNode;
  testId?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}) {
  const { t } = useI18n();
  const hasData = data.length > 0 && data.some(p => (mode === 'revenue' ? p.revenue : p.orders) > 0);
  if (!hasData) {
    return (
      <div data-testid={testId} className="rounded-2xl border border-border bg-surface p-5 shadow-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-text">{title}</h3>
            {subtitle && <p className="text-xs text-text-muted">{subtitle}</p>}
          </div>
          {right}
        </div>
        <EmptyStatePanel
          title={t('common.noDataYet')}
          description={emptyDescription ?? t('chart.defaultEmpty')}
          actionLabel={emptyActionLabel}
          onAction={onEmptyAction}
          className="min-h-52"
        />
      </div>
    );
  }
  const points = data;
  const values = points.map(p => (mode === 'revenue' ? p.revenue : p.orders));
  const max = Math.max(1, ...values);
  const w = 560;
  const h = 180;
  const padX = 28;
  const padY = 26;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const coords = points.map((p, i) => {
    const x = padX + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    const val = mode === 'revenue' ? p.revenue : p.orders;
    const y = padY + innerH - (val / max) * innerH;
    return { x, y, val, label: p.label };
  });

  const linePath = coords.map((c, i) => {
    if (i === 0) return `M ${c.x} ${c.y}`;
    const prev = coords[i - 1]!;
    const cx = (prev.x + c.x) / 2;
    return `C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
  }).join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1]!.x} ${h - padY} L ${coords[0]!.x} ${h - padY} Z`;
  const peak = coords.reduce((best, c) => (c.val >= best.val ? c : best), coords[0]!);
  const peakLabel = mode === 'revenue' ? tzs(peak.val) : `${peak.val}`;

  return (
    <div data-testid={testId} className="rounded-2xl border border-border bg-surface p-5 shadow-card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-text">{title}</h3>
          {subtitle && <p className="text-xs text-text-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
      <svg viewBox={`0 0 ${w} ${h + 22}`} className="h-52 w-full" role="img" aria-label={title}>
        <defs>
          <linearGradient id="odaAreaGradLight" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="text-brand-primary" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="100%" className="text-tint" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.33, 0.66, 1].map(ratio => {
          const y = padY + innerH * ratio;
          return <line key={ratio} x1={padX} y1={y} x2={w - padX} y2={y} className="stroke-border" strokeDasharray="4 4" />;
        })}
        <path d={areaPath} fill="url(#odaAreaGradLight)" />
        <path d={linePath} fill="none" className="stroke-brand-primary" strokeWidth="3" strokeLinecap="round" />
        <circle cx={peak.x} cy={peak.y} r="5.5" className="fill-brand-accent stroke-surface" strokeWidth="2.5" />
        <rect
          x={Math.max(4, Math.min(w - 102, peak.x - 49))}
          y={Math.max(2, peak.y - 30)}
          width="98"
          height="22"
          rx="11"
          className="fill-brand-primary"
        />
        <text
          x={Math.max(53, Math.min(w - 53, peak.x))}
          y={Math.max(17, peak.y - 15)}
          textAnchor="middle"
          className="fill-surface"
          fontSize="10"
          fontWeight="700"
        >
          {peakLabel}
        </text>
        {coords.map(c => (
          <text key={c.label + c.x} x={c.x} y={h + 12} textAnchor="middle" className="fill-text-muted" fontSize="11" fontWeight="600">
            {c.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function QrSvg({ value, className = 'size-40' }: { value: string; className?: string }) {
  const size = 21;
  const cells: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr]![cc] = true;
        cells[rr]![cc] = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);
  for (let i = 8; i < size - 8; i += 1) {
    reserved[6]![i] = true;
    reserved[i]![6] = true;
    cells[6]![i] = i % 2 === 0;
    cells[i]![6] = i % 2 === 0;
  }
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r]![c]) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      cells[r]![c] = (hash >>> 0) % 2 === 0;
    }
  }
  return (
    <svg viewBox={`-1 -1 ${size + 2} ${size + 2}`} className={`${className} rounded-2xl border border-border bg-surface p-2`} role="img" aria-label={`QR ${value}`}>
      <rect x="-1" y="-1" width={size + 2} height={size + 2} className="fill-surface" />
      {cells.map((row, r) => row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" className="fill-text" /> : null)))}
    </svg>
  );
}
