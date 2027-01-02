import {
  AlertTriangle, ArrowUpRight, BarChart3, BellRing, Check, ChefHat, Clock3, Download, ImagePlus, KeyRound,
  Loader2, Plus, Power, QrCode, Star, StickyNote, Trash2, Utensils, Volume2, VolumeX, Wallet, X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AgentWalletHeader } from '../components/AgentWalletHeader';
import { ConfirmReasonDialog } from '../components/ConfirmReasonDialog';
import { EarningsDashboard } from '../components/EarningsDashboard';
import { OrderAgeBadge } from '../components/OrderAgeBadge';
import { PayoutPinModal } from '../components/PayoutPinModal';
import { QrScannerModal } from '../components/QrHandoff';
import { AreaChartCard, exportCsv, fmtDate, KpiCard, StatusPill, tzs } from '../components/Widgets';
import { useI18n } from '../i18n/LanguageContext';
import { api, type User, type VendorMenuItem, type VendorOrder, type VendorSummary } from '../lib/api';
import { MAX_RAW_PICK_BYTES, MAX_UPLOAD_BYTES, resizeAvatarToBlob, resolveMediaUrl } from '../lib/image';
import { playNotificationChime, useSoundAlert } from '../lib/sound';

function validateMenuImage(file: File): string | null {
  if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) {
    return 'Aina ya faili hairuhusiwi. Tumia picha ya PNG, JPG au WebP pekee.';
  }
  if (file.size > MAX_RAW_PICK_BYTES) {
    return 'Ukubwa wa faili la awali usizidi 15 MB. Chagua picha ndogo zaidi.';
  }
  return null;
}

function discountedPrice(price: number, discountPercent: number): number {
  if (!discountPercent || discountPercent <= 0) return price;
  return Math.round((price * (100 - discountPercent)) / 100);
}

export function VendorView({
  tab,
  notify,
  user,
  unreadCount = 0,
  onOpenNotifs,
  onNavigate,
}: {
  tab: string;
  notify: (msg: string) => void;
  user?: User;
  unreadCount?: number;
  onOpenNotifs?: () => void;
  onNavigate?: (tab: string) => void;
}) {
  const { t } = useI18n();
  const [summary, setSummary] = useState<VendorSummary | null>(null);
  const [orders, setOrders] = useState<VendorOrder[]>([]);
  const [menu, setMenu] = useState<VendorMenuItem[]>([]);
  const [error, setError] = useState('');
  const [prepTimes, setPrepTimes] = useState<Record<string, number>>({});
  const [pickupCodes, setPickupCodes] = useState<Record<string, string>>({});
  const [scanOrderId, setScanOrderId] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'reject-order'; id: string; label: string }
    | { kind: 'delete-item'; id: string; label: string }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Add form state
  const [newPrice, setNewPrice] = useState('');
  const [newDiscount, setNewDiscount] = useState('0');
  const [newImage, setNewImage] = useState<string | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  const [uploadingNewImage, setUploadingNewImage] = useState(false);
  const [newImageError, setNewImageError] = useState('');
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [itemImageErrors, setItemImageErrors] = useState<Record<string, string>>({});
  const addFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (newImagePreview) URL.revokeObjectURL(newImagePreview);
  }, [newImagePreview]);

  // Inline edits
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({});
  const [discountEdits, setDiscountEdits] = useState<Record<string, string>>({});

  const [newAlert, setNewAlert] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const seenPending = useRef<Set<string>>(new Set());
  const sound = useSoundAlert();
  const pendingCount = orders.filter(x => x.status === 'PENDING').length;

  const loadAll = useCallback(async () => {
    try {
      const [o, s, m] = await Promise.all([api.vendorOrders(), api.vendorSummary(), api.vendorMenu()]);
      setOrders(o.orders);
      setSummary(s);
      setMenu(m);
      const pendingIds = o.orders.filter(x => x.status === 'PENDING').map(x => x.id);
      if (pendingIds.some(id => !seenPending.current.has(id)) && seenPending.current.size > 0) {
        setNewAlert(true);
        playNotificationChime();
      }
      pendingIds.forEach(id => seenPending.current.add(id));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia data ya mgahawa.');
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadAll();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  async function toggleOpen() {
    if (!summary || togglingOpen) return;
    setTogglingOpen(true);
    try {
      await api.vendorProfile({ isOpen: !summary.vendor.isOpen });
      notify(!summary.vendor.isOpen ? 'Duka sasa liko WAZI!' : 'Duka limefungwa.');
      await loadAll();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kubadili hali ya duka.');
    } finally {
      setTogglingOpen(false);
    }
  }

  async function act(fn: () => Promise<unknown>, msg: string) {
    setError('');
    try { await fn(); notify(msg); setNewAlert(false); await loadAll(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Hatua imeshindikana.'); }
  }

  async function onPickNewImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const invalid = validateMenuImage(file);
    if (invalid) {
      setNewImageError(invalid);
      e.target.value = '';
      return;
    }
    const localPreview = URL.createObjectURL(file);
    setNewImagePreview(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return localPreview;
    });
    setNewImageError('');
    setUploadingNewImage(true);
    try {
      const resized = await resizeAvatarToBlob(file, 1024);
      if (resized.size > MAX_UPLOAD_BYTES) {
        setNewImageError('Ukubwa wa picha usizidi 2.5 MB. Chagua picha ndogo zaidi.');
        setNewImagePreview(prev => {
          if (prev === localPreview) URL.revokeObjectURL(prev);
          return null;
        });
        setNewImage(null);
        e.target.value = '';
        return;
      }
      const { imageUrl } = await api.vendorUploadMenuImage(resized);
      setNewImage(imageUrl);
      setNewImageError('');
    } catch (cause) {
      setNewImageError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia picha. Jaribu tena.');
      setNewImagePreview(prev => {
        if (prev === localPreview) URL.revokeObjectURL(prev);
        return null;
      });
      setNewImage(null);
      e.target.value = '';
    } finally {
      setUploadingNewImage(false);
    }
  }

  async function onPickItemImage(itemId: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const invalid = validateMenuImage(file);
    if (invalid) {
      setItemImageErrors(prev => ({ ...prev, [itemId]: invalid }));
      e.target.value = '';
      return;
    }
    setItemImageErrors(prev => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    setUploadingItemId(itemId);
    try {
      const resized = await resizeAvatarToBlob(file, 1024);
      if (resized.size > MAX_UPLOAD_BYTES) {
        setItemImageErrors(prev => ({
          ...prev,
          [itemId]: 'Ukubwa wa picha usizidi 2.5 MB. Chagua picha ndogo zaidi.',
        }));
        e.target.value = '';
        return;
      }
      const { imageUrl } = await api.vendorUploadMenuImage(resized);
      await api.vendorUpdateMenuItem(itemId, { imageUrl });
      notify('Picha ya chakula imesasishwa.');
      await loadAll();
    } catch (cause) {
      setItemImageErrors(prev => ({
        ...prev,
        [itemId]: cause instanceof Error ? cause.message : 'Imeshindikana kupakia picha. Jaribu tena.',
      }));
      e.target.value = '';
    } finally {
      setUploadingItemId(prev => (prev === itemId ? null : prev));
    }
  }

  async function addDish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (uploadingNewImage) return;
    const form = new FormData(e.currentTarget);
    const el = e.currentTarget;
    setError('');
    try {
      await api.vendorCreateMenu({
        name: String(form.get('name') ?? ''),
        description: String(form.get('description') ?? '') || undefined,
        category: String(form.get('category') ?? 'Milo mikuu'),
        priceTzs: Number(newPrice || form.get('priceTzs') || 0),
        discountPercent: Math.min(90, Math.max(0, Number(newDiscount || 0))),
        imageUrl: newImage,
      });
      el.reset();
      setNewPrice('');
      setNewDiscount('0');
      setNewImage(null);
      setNewImagePreview(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setNewImageError('');
      if (addFileRef.current) addFileRef.current.value = '';
      notify('Chakula kipya kimeongezwa!');
      await loadAll();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kuongeza chakula.');
    }
  }

  const kpis = summary?.kpis;
  const isOpen = summary?.vendor.isOpen ?? true;
  const previewBase = Number(newPrice) || 0;
  const previewDisc = Math.min(90, Math.max(0, Number(newDiscount) || 0));
  const previewFinal = discountedPrice(previewBase, previewDisc);

  const isOverview = tab === 'vendor-overview' || !tab;

  return (
    <div className="space-y-5">
      {/* Single prominent store open/close switch across all vendor tabs */}
      <section
        aria-label="Hali ya duka"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-card ${
          isOpen ? 'border-brand-green/40 bg-success/10' : 'border-brand-accent/40 bg-brand-accent/10'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`grid size-11 shrink-0 place-items-center rounded-2xl ${
              isOpen ? 'bg-brand-green text-surface' : 'bg-brand-accent text-surface'
            }`}
          >
            <Power size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-base font-extrabold text-text">
              {t(isOpen ? 'vendor.open' : 'vendor.closed')}
            </h2>
            <p className="truncate text-xs text-text-secondary">
              {summary?.vendor.name ?? 'ODA'} · {t(isOpen ? 'vendor.available' : 'vendor.closed')}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isOpen}
          disabled={!summary || togglingOpen}
          onClick={() => void toggleOpen()}
          className={`inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-full border px-3.5 text-xs font-extrabold transition-colors disabled:opacity-60 ${
            isOpen
              ? 'border-brand-green bg-surface text-brand-green hover:bg-tint'
              : 'border-brand-accent bg-surface text-brand-accent hover:bg-tint'
          }`}
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              isOpen ? 'bg-brand-green' : 'bg-text-muted/40'
            }`}
          >
            <span
              className={`size-4 rounded-full bg-surface shadow-card transition-transform ${
                isOpen ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
          <span>{togglingOpen ? t('common.processing') : t(isOpen ? 'vendor.open' : 'vendor.closed')}</span>
        </button>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {newAlert && (
          <button type="button" onClick={() => setNewAlert(false)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-accent px-3 text-xs font-black text-surface">
            <BellRing size={14} aria-hidden="true" /> {t('vendor.newOrders')}!
          </button>
        )}
        <button
          type="button"
          onClick={sound.active ? sound.toggleSound : sound.enableSound}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-bold ${
            sound.active
              ? 'border-border bg-surface text-brand-primary hover:bg-tint'
              : 'border-brand-primary/30 bg-tint text-brand-primary hover:bg-brand-primary hover:text-surface'
          }`}
        >
          {sound.active ? <><Volume2 size={14} aria-hidden="true" /> {t('notif.soundMute')}</> : <><VolumeX size={14} aria-hidden="true" /> {t('notif.soundEnable')}</>}
        </button>
        {pendingCount > 0 && (
          <span role="status" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-accent/10 px-3 text-xs font-bold text-brand-accent">
            <BellRing size={14} aria-hidden="true" /> Oda {pendingCount} zinasubiri
          </span>
        )}
      </div>

      {error && <div role="alert" className="rounded-xl border border-error/40 bg-error/5 px-4 py-2.5 text-sm text-error">{error}</div>}

      {isOverview && (
        <>
          <AgentWalletHeader
            userName={user?.fullName ?? summary?.vendor.name ?? 'Mgahawa'}
            avatarUrl={user?.avatarUrl}
            balanceLabel="Mapato ya Jumla"
            availableTzs={kpis?.totalRevenueTzs ?? 0}
            pendingTzs={kpis?.todayRevenueTzs ?? 0}
            codeBadge={isOpen ? 'WAZI' : 'IMEFUNGWA'}
            unreadCount={unreadCount}
            onSupport={() => onNavigate?.('account')}
            onBell={onOpenNotifs}
            actions={[
              { id: 'payout', label: 'Omba Malipo', icon: <ArrowUpRight size={20} />, onClick: () => setPinModalOpen(true) },
              { id: 'orders', label: 'Oda', icon: <ChefHat size={20} />, onClick: () => onNavigate?.('vendor-orders') },
              { id: 'menu', label: 'Ongeza Menyu', icon: <Plus size={20} />, onClick: () => onNavigate?.('vendor-menu') },
              { id: 'reports', label: 'Ripoti', icon: <BarChart3 size={20} />, onClick: () => onNavigate?.('vendor-reports') },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard label="Oda Mpya Leo" value={kpis?.pendingToday ?? 0} icon={<BellRing size={22} />} accent="gold" />
            <KpiCard label="Zinazoendelea" value={kpis?.activeToday ?? 0} icon={<ChefHat size={22} />} accent="teal" />
            <KpiCard label="Zilizokamilika Leo" value={kpis?.deliveredToday ?? 0} icon={<Check size={22} />} accent="green" />
            <KpiCard label="Mapato ya Leo" value={tzs(kpis?.todayRevenueTzs ?? 0)} icon={<Wallet size={22} />} accent="orange" />
            <KpiCard label="Wastani wa Maandalizi" value={`${kpis?.avgPrepMin ?? 20} dk`} icon={<Clock3 size={22} />} accent="teal" />
            <KpiCard label="Ukadiriaji & Wateja Kurudia" value={kpis?.rating ? `${kpis.rating} ★` : 'Mpya'} trend={`${kpis?.returningPct ?? 0}% wateja kurudia (${kpis?.returningCustomers ?? 0})`} icon={<Star size={22} />} accent="gold" />
          </div>
          <AreaChartCard title="Mauzo ya Wiki (TZS)" subtitle="Oda zilizokamilika siku 7 zilizopita" data={summary?.series ?? []} mode="revenue" />
        </>
      )}

      {tab === 'vendor-orders' && (
        orders.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center text-sm text-muted shadow-card">
            <ChefHat className="mx-auto mb-2 text-brand-gold" size={32} /> Hakuna oda zinazoendelea kwa sasa.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {orders.map(order => (
              <article key={order.id} className={`space-y-3 rounded-2xl border bg-surface p-4 shadow-card ${order.status === 'PENDING' ? 'border-brand-accent/50 ring-1 ring-brand-accent/20' : 'border-border'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold text-brand-primary">{order.orderRef}</span>
                      {order.status === 'PENDING' && <OrderAgeBadge createdAt={order.createdAt} />}
                    </div>
                    <p className="text-sm font-semibold text-ink">{order.customerFirstName} · {order.zoneName}</p>
                    <p className="text-xs text-muted">{order.deliveryLandmark}</p>
                  </div>
                  <StatusPill status={order.status} />
                </div>
                <ul className="space-y-1 rounded-xl border border-border bg-app-bg p-3 text-xs">
                  {order.items.map(i => (
                    <li key={i.id} className="flex justify-between"><span className="font-semibold text-ink">{i.quantity} × {i.nameSnapshot}</span><span className="text-muted">{tzs(i.lineTotalTzs)}</span></li>
                  ))}
                </ul>

                {order.customerNote && (
                  <p className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/15 px-3 py-2 text-xs font-medium text-text">
                    <StickyNote size={15} className="mt-0.5 shrink-0 text-brand-accent" aria-hidden="true" />
                    <span><strong className="font-bold">Maelekezo:</strong> {order.customerNote}</span>
                  </p>
                )}

                {order.status === 'PENDING' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>Muda wa kuandaa</span>
                      <select value={prepTimes[order.id] ?? 20} onChange={e => setPrepTimes(p => ({ ...p, [order.id]: Number(e.target.value) }))} className="min-h-11 rounded-lg border border-border bg-app-bg px-2 font-bold text-ink">
                        {[10, 15, 20, 30, 45].map(m => <option key={m} value={m}>{m} dk</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => void act(() => api.vendorAccept(order.id, prepTimes[order.id] ?? 20), `${order.orderRef} imekubaliwa.`)} className="min-h-11 rounded-xl bg-brand-green text-sm font-bold text-surface">Kubali</button>
                      <button type="button" onClick={() => setConfirmAction({ kind: 'reject-order', id: order.id, label: order.orderRef })} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-error/40 text-sm font-bold text-error"><X size={16} /> Kataa</button>
                    </div>
                  </div>
                )}

                {(order.status === 'PREPARING' || order.status === 'ACCEPTED') && (
                  <button type="button" onClick={() => void act(() => api.vendorReady(order.id), `${order.orderRef} iko TAYARI!`)} className="min-h-11 w-full rounded-xl bg-brand-orange text-sm font-bold text-surface">
                    Tayari (READY)
                  </button>
                )}

                {order.status === 'ASSIGNED' && (
                  <div className="space-y-2 rounded-xl border border-border bg-app-bg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-brand-primary"><KeyRound size={14} /> Makabidhiano — Pickup Code</p>
                      <button
                        type="button"
                        onClick={() => setScanOrderId(order.id)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tint px-3 text-[11px] font-bold text-brand-primary hover:bg-border/60"
                      >
                        <QrCode size={13} aria-hidden="true" /> Scan QR
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input maxLength={4} inputMode="numeric" value={pickupCodes[order.id] ?? ''} onChange={e => setPickupCodes(p => ({ ...p, [order.id]: e.target.value.replace(/\D/g, '') }))} placeholder="0000" className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface text-center text-lg font-black tracking-widest text-ink" />
                      <button type="button" disabled={(pickupCodes[order.id] ?? '').length !== 4} onClick={() => void act(() => api.vendorHandoff(order.id, pickupCodes[order.id] ?? ''), `${order.orderRef} imekabidhiwa!`)} className="min-h-11 rounded-xl bg-brand-green px-4 text-sm font-bold text-surface disabled:opacity-40">Kabidhi</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )
      )}

      {tab === 'vendor-menu' && (
        <div className="space-y-4">
          <form onSubmit={addDish} className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-extrabold text-text">Ongeza Chakula Kipya</h3>
              {previewBase > 0 && previewDisc > 0 && (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-error/10 px-3 py-1 text-xs font-bold text-error">
                  -{previewDisc}% · {tzs(previewFinal)} <s className="font-normal text-text-muted">{tzs(previewBase)}</s>
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                <span>Jina la chakula</span>
                <input name="name" required placeholder="Mfano: Wali na Kuku" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                <span>Kategoria</span>
                <input name="category" defaultValue="Milo mikuu" required placeholder="Milo mikuu" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                <span>Bei (TZS)</span>
                <input name="priceTzs" type="number" min={100} required value={newPrice} onChange={e => setNewPrice(e.target.value)} placeholder="6500" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-text-secondary">
                <span>Punguzo (%)</span>
                <input name="discountPercent" type="number" min={0} max={90} value={newDiscount} onChange={e => setNewDiscount(e.target.value)} placeholder="0" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-text-secondary sm:col-span-2">
                <span>Maelezo (bila namba ya simu)</span>
                <input name="description" placeholder="Mfano: Wali mweupe, kuku wa kuchoma na kachumbari." className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-ink" />
              </label>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-text-secondary">Picha ya chakula</span>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  disabled={uploadingNewImage}
                  onClick={() => addFileRef.current?.click()}
                  className="relative grid aspect-square size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 border-dashed border-brand-primary/35 bg-tint text-brand-primary hover:bg-border/40 disabled:cursor-wait"
                  aria-label="Pakia picha ya chakula"
                >
                  {newImagePreview || newImage ? (
                    <img
                      src={newImagePreview ?? (resolveMediaUrl(newImage, api.apiUrl) ?? '')}
                      alt="Hakiki picha"
                      decoding="async"
                      className="aspect-square h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex flex-col items-center gap-1 px-2 text-center text-[11px] font-bold">
                      <ImagePlus size={22} aria-hidden="true" />
                      Pakia Picha
                    </span>
                  )}
                  {uploadingNewImage && (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-text/65 text-[11px] font-bold text-surface">
                      <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                      Inapakia…
                    </span>
                  )}
                </button>
                <div className="min-w-0 flex-1 space-y-2 text-xs text-text-muted">
                  <p>PNG, JPG au WebP · Ukubwa usizidi <strong className="text-text">2.5 MB</strong>.</p>
                  <p aria-live="polite" className="min-h-4 text-[11px] font-semibold text-brand-primary">
                    {uploadingNewImage ? 'Inapakia picha kwenye seva…' : newImage ? 'Picha imepakiwa tayari.' : ''}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploadingNewImage}
                      onClick={() => addFileRef.current?.click()}
                      className="min-h-11 rounded-full border border-border bg-surface px-3.5 text-xs font-bold text-brand-primary hover:bg-tint disabled:opacity-50"
                    >
                      {uploadingNewImage ? 'Inapakia…' : newImage ? 'Badili picha' : 'Chagua faili'}
                    </button>
                    {(newImage || newImagePreview) && !uploadingNewImage && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewImage(null);
                          setNewImagePreview(prev => {
                            if (prev) URL.revokeObjectURL(prev);
                            return null;
                          });
                          setNewImageError('');
                          if (addFileRef.current) addFileRef.current.value = '';
                        }}
                        className="min-h-11 rounded-full border border-error/40 bg-surface px-3.5 text-xs font-bold text-error hover:bg-error/10"
                      >
                        Ondoa picha
                      </button>
                    )}
                  </div>
                </div>
                <input ref={addFileRef} type="file" accept="image/*" onChange={onPickNewImage} className="sr-only" />
              </div>
              {newImageError && (
                <p role="alert" aria-live="assertive" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs font-semibold text-error">
                  {newImageError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={uploadingNewImage}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-accent px-5 text-sm font-bold text-surface hover:bg-brand-orange-dark disabled:opacity-50"
            >
              {uploadingNewImage ? <><Loader2 size={17} className="animate-spin" aria-hidden="true" /> Inapakia picha…</> : <><Plus size={17} /> Ongeza Chakula</>}
            </button>
          </form>

          <div className="grid gap-3 md:grid-cols-2">
            {menu.map(item => {
              const disc = item.discountPercent ?? 0;
              const finalP = discountedPrice(item.priceTzs, disc);
              return (
                <div key={item.id} className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
                  <div className="flex items-start gap-3">
                    <label className="relative grid aspect-square size-16 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl border border-border bg-app-bg">
                      {item.imageUrl ? (
                        <img src={resolveMediaUrl(item.imageUrl, api.apiUrl) ?? ''} alt={item.name} loading="lazy" decoding="async" className="aspect-square h-full w-full object-cover" />
                      ) : (
                        <Utensils size={20} className="text-text-muted" aria-hidden="true" />
                      )}
                      {disc > 0 && (
                        <span className="absolute left-1 top-1 rounded bg-error px-1 text-[10px] font-bold text-surface">-{disc}%</span>
                      )}
                      {uploadingItemId === item.id && (
                        <span className="absolute inset-0 grid place-items-center bg-text/65 text-surface">
                          <Loader2 size={18} className="animate-spin" aria-label="Inapakia picha" />
                        </span>
                      )}
                      <input type="file" disabled={uploadingItemId === item.id} accept="image/*" onChange={e => void onPickItemImage(item.id, e)} className="sr-only" aria-label={`Badili picha ya ${item.name}`} />
                    </label>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">{item.name}</p>
                      <p className="truncate text-xs text-muted">{item.category} · {item.description ?? '—'}</p>
                      <p className="mt-1 flex flex-wrap items-baseline gap-2 text-xs">
                        <strong className={disc > 0 ? 'text-brand-accent' : 'text-brand-primary'}>{tzs(finalP)}</strong>
                        {disc > 0 && <s className="text-text-muted">{tzs(item.priceTzs)}</s>}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button type="button" onClick={() => void act(() => api.vendorUpdateMenuItem(item.id, { isAvailable: !item.isAvailable }), `${item.name} imesasishwa.`)} className={`min-h-11 rounded-full px-3 text-xs font-bold ${item.isAvailable ? 'bg-brand-green text-surface' : 'border border-border text-muted'}`}>
                        {item.isAvailable ? 'Wazi' : 'Imeisha'}
                      </button>
                      <button type="button" aria-label={`Futa ${item.name}`} onClick={() => setConfirmAction({ kind: 'delete-item', id: item.id, label: item.name })} className="grid size-11 place-items-center rounded-full border border-error/30 text-error">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {itemImageErrors[item.id] && (
                    <p role="alert" aria-live="assertive" className="rounded-xl border border-error/30 bg-error/10 px-3 py-1.5 text-xs font-semibold text-error">
                      {itemImageErrors[item.id]}
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={100}
                      aria-label={`Bei ya ${item.name}`}
                      value={priceEdits[item.id] ?? String(item.priceTzs)}
                      onChange={e => setPriceEdits(p => ({ ...p, [item.id]: e.target.value }))}
                      className="min-h-11 min-w-0 rounded-xl border border-border bg-app-bg px-2.5 text-xs font-bold text-ink"
                    />
                    <input
                      type="number"
                      min={0}
                      max={90}
                      aria-label={`Punguzo (%) la ${item.name}`}
                      placeholder="%"
                      value={discountEdits[item.id] ?? String(disc)}
                      onChange={e => setDiscountEdits(p => ({ ...p, [item.id]: e.target.value }))}
                      className="min-h-11 min-w-0 rounded-xl border border-border bg-app-bg px-2.5 text-xs font-bold text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => void act(() => api.vendorUpdateMenuItem(item.id, {
                        priceTzs: Number(priceEdits[item.id] ?? item.priceTzs),
                        discountPercent: Math.min(90, Math.max(0, Number(discountEdits[item.id] ?? disc))),
                      }), `${item.name} imesasishwa.`)}
                      className="min-h-11 rounded-xl bg-brand-primary px-3 text-xs font-bold text-surface"
                    >
                      Hifadhi
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'vendor-reports' && (
        <div className="space-y-5">
          <EarningsDashboard
            title="Mapato ya Mgahawa"
            totalIncomeTzs={kpis?.totalRevenueTzs ?? 0}
            deltaText={`Leo: ${tzs(kpis?.todayRevenueTzs ?? 0)}`}
            totalCountLabel="Jumla ya Oda"
            totalCount={(kpis?.deliveredToday ?? 0) + (kpis?.activeToday ?? 0) + (kpis?.pendingToday ?? 0)}
            rateLabel="Wateja Kurudia"
            ratePercent={kpis?.returningPct ?? 0}
            series={(summary?.series ?? []).map(s => ({ label: s.label, value: s.revenue }))}
            activities={(summary?.topItems ?? []).map(it => ({
              id: it.name,
              title: it.name,
              subtitle: `Zimeuzwa: ${it.qty}`,
              amountTzs: it.revenueTzs,
              statusLabel: 'Imepokelewa',
              tone: 'green' as const,
            }))}
            rightAction={
              <button
                type="button"
                onClick={() => exportCsv('oda-vendor-report.csv', ['Siku', 'Oda', 'Mapato_TZS'], (summary?.series ?? []).map(s => [s.label, s.orders, s.revenue]))}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-tint px-3 text-xs font-bold text-brand-primary"
              >
                <Download size={14} /> Hamisha CSV
              </button>
            }
          />
          {Boolean(summary?.policyWarnings.length) && (
            <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink"><AlertTriangle size={16} className="text-brand-gold" /> Arifa za Mfumo</h3>
              {summary?.policyWarnings.map(w => (
                <div key={w.id} className="mb-2 rounded-xl border border-error/30 bg-error/10 p-2.5 text-xs last:mb-0">
                  <p className="font-bold text-error">{w.source} ({w.matchedPattern})</p>
                  <p className="text-muted">{w.snippet} · {fmtDate(w.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {scanOrderId && (
        <QrScannerModal
          title="Scan QR ya Pickup"
          hint="Elekeza kamera kwenye QR code ya Pickup anayokuonyesha Delivery Agent."
          onScan={code => {
            setPickupCodes(p => ({ ...p, [scanOrderId]: code }));
            void act(() => api.vendorHandoff(scanOrderId, code), 'Pickup Code imethibitishwa!');
          }}
          onClose={() => setScanOrderId(null)}
        />
      )}

      {confirmAction && (
        <ConfirmReasonDialog
          title={confirmAction.kind === 'reject-order' ? `Kataa Oda ${confirmAction.label}` : `Futa "${confirmAction.label}"`}
          description={
            confirmAction.kind === 'reject-order'
              ? 'Eleza sababu ya kukataa oda hii ili mteja na Admin wapate taarifa sahihi.'
              : 'Bidhaa hii itaondolewa kwenye menyu yako. Weka sababu ya kuifuta.'
          }
          confirmLabel={confirmAction.kind === 'reject-order' ? 'Thibitisha Kataa' : 'Thibitisha Futa'}
          reasonRequired={confirmAction.kind === 'reject-order'}
          busy={confirmBusy}
          onClose={() => setConfirmAction(null)}
          onConfirm={async reason => {
            setConfirmBusy(true);
            try {
              if (confirmAction.kind === 'reject-order') {
                await act(() => api.vendorReject(confirmAction.id, reason), `${confirmAction.label} imekataliwa.`);
              } else {
                await act(() => api.vendorDeleteMenuItem(confirmAction.id), `${confirmAction.label} imefutwa.`);
              }
              setConfirmAction(null);
            } finally {
              setConfirmBusy(false);
            }
          }}
        />
      )}

      {pinModalOpen && (
        <PayoutPinModal
          userName={user?.fullName ?? summary?.vendor.name}
          avatarUrl={user?.avatarUrl}
          phone={user?.phone}
          hasPin={user?.hasPin ?? user?.hasPayoutPin}
          onVerified={() => notify('PIN imethibitishwa! Ombi la malipo ya mgahawa limepokelewa.')}
          onGoSettings={() => onNavigate?.('account')}
          onClose={() => setPinModalOpen(false)}
        />
      )}
    </div>
  );
}
