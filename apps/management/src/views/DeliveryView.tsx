import { AlertTriangle, ArrowUpRight, Bike, CheckCircle2, KeyRound, MapPin, PackageCheck, Phone, Power, QrCode, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AgentWalletHeader } from '../components/AgentWalletHeader';
import { EarningsDashboard } from '../components/EarningsDashboard';
import { MapModal } from '../components/MapModal';
import { OrderAgeBadge } from '../components/OrderAgeBadge';
import { PayoutPinModal } from '../components/PayoutPinModal';
import { QrCodeSvg, QrScannerModal } from '../components/QrHandoff';
import { StatusPill, tzs } from '../components/Widgets';
import { api, type DeliveryOrder, type DeliverySummary, type User } from '../lib/api';

export function DeliveryView({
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
  const [isAvailable, setIsAvailable] = useState(false);
  const [available, setAvailable] = useState<DeliveryOrder[]>([]);
  const [active, setActive] = useState<DeliveryOrder[]>([]);
  const [summary, setSummary] = useState<DeliverySummary | null>(null);
  const [error, setError] = useState('');
  const [deliveryCodes, setDeliveryCodes] = useState<Record<string, string>>({});
  const [codChecks, setCodChecks] = useState<Record<string, boolean>>({});
  const [mapOrder, setMapOrder] = useState<DeliveryOrder | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);
  const [arrivedIds, setArrivedIds] = useState<string[]>([]);
  const [scanDeliveryId, setScanDeliveryId] = useState<string | null>(null);
  const [hasActiveOrder, setHasActiveOrder] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [o, s] = await Promise.all([api.deliveryOrders(), api.deliverySummary()]);
      setIsAvailable(o.isAvailable);
      setHasActiveOrder(Boolean(o.hasActiveOrder || o.active.length > 0));
      setAvailable(o.available);
      setActive(o.active);
      setSummary(s);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia oda.');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function toggleOnline() {
    try {
      const res = await api.deliveryAvailability(!isAvailable);
      setIsAvailable(res.isAvailable);
      notify(res.isAvailable ? 'Nipo tayari — mtandaoni!' : 'Sipo kazini.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kubadili hali.');
    }
  }

  async function reportIssue(orderId: string | undefined, category: string) {
    try {
      await api.deliveryIssue({ orderId, category, message: `${category} iliripotiwa na Delivery Agent.` });
      notify(`Tatizo "${category}" limetumwa kwa Admin.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kutuma ripoti.');
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <button
        type="button"
        disabled={hasActiveOrder}
        onClick={() => void toggleOnline()}
        className={`flex min-h-14 w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors disabled:opacity-90 ${hasActiveOrder ? 'border-brand-accent bg-brand-accent/10 text-ink' : isAvailable ? 'border-brand-green bg-brand-green/20 text-ink' : 'border-border bg-surface text-ink'}`}
      >
        <div className="flex items-center gap-3">
          <Power size={22} className={hasActiveOrder ? 'text-brand-accent' : isAvailable ? 'text-brand-green' : 'text-muted'} />
          <div>
            <p className="font-display text-base font-bold">{hasActiveOrder ? 'Uko kwenye Safari' : isAvailable ? 'Nipo tayari' : 'Sipo'}</p>
            <p className="text-xs text-muted">{hasActiveOrder ? 'Kamilisha au achia oda ya sasa kabla ya kuchukua nyingine' : isAvailable ? 'Unapokea mapendekezo ya oda' : 'Gusa ili uanze safari'}</p>
          </div>
        </div>
        <StatusPill status={hasActiveOrder ? 'KWENYE SAFARI' : isAvailable ? 'ONLINE' : 'OFFLINE'} />
      </button>

      {error && <div role="alert" className="rounded-xl border border-error/40 bg-error/15 px-4 py-2.5 text-sm text-error">{error}</div>}

      {tab === 'delivery-earnings' || tab === 'delivery-overview' ? (
        <div className="space-y-5">
          <AgentWalletHeader
            userName={user?.fullName ?? 'Delivery Agent'}
            avatarUrl={user?.avatarUrl}
            balanceLabel="Mapato ya Delivery"
            availableTzs={summary?.totalEarningsTzs ?? 0}
            pendingTzs={summary?.todayEarningsTzs ?? 0}
            codeBadge={hasActiveOrder ? 'KWENYE SAFARI' : isAvailable ? 'ONLINE' : 'OFFLINE'}
            unreadCount={unreadCount}
            onSupport={() => onNavigate?.('account')}
            onBell={onOpenNotifs}
            actions={[
              { id: 'payout', label: 'Omba Malipo', icon: <ArrowUpRight size={20} />, onClick: () => setPinModalOpen(true) },
              { id: 'online', label: isAvailable ? 'Nipo Tayari' : 'Sipo', icon: <Power size={20} />, disabled: hasActiveOrder, onClick: () => void toggleOnline() },
              { id: 'orders', label: 'Oda / Safari', icon: <Bike size={20} />, onClick: () => onNavigate?.('delivery') },
              { id: 'qr', label: 'QR Code', icon: <QrCode size={20} />, onClick: () => { if (active[0]) setScanDeliveryId(active[0].id); else onNavigate?.('delivery'); } },
            ]}
          />
          <EarningsDashboard
          title="Mapato ya Delivery"
          totalIncomeTzs={summary?.totalEarningsTzs ?? 0}
          deltaText={`Leo: ${tzs(summary?.todayEarningsTzs ?? 0)}`}
          totalCountLabel="Jumla ya Safari"
          totalCount={summary?.totalDeliveries ?? 0}
          rateLabel="Kwa Wakati"
          ratePercent={Math.max(0, 100 - (summary?.lateRatePct ?? 0))}
          series={(summary?.series ?? []).map(s => ({ label: s.label, value: s.revenue }))}
          activities={[
            ...active.map(o => ({
              id: `act-${o.id}`,
              title: `${o.orderRef} • ${o.vendorName}`,
              subtitle: `${o.zoneName} · ${o.deliveryLandmark}`,
              amountTzs: o.deliveryFeeTzs,
              statusLabel: o.status,
              tone: 'gold' as const,
            })),
            ...available.slice(0, 3).map(o => ({
              id: `avl-${o.id}`,
              title: `${o.orderRef} • ${o.vendorName}`,
              subtitle: o.zoneName,
              amountTzs: o.deliveryFeeTzs,
              statusLabel: 'TAYARI',
              tone: 'green' as const,
            })),
          ]}
        />
        </div>
      ) : (
        <>
          {active.map(order => {
            const code = deliveryCodes[order.id] ?? '';
            const isCod = order.paymentMethod === 'CASH_ON_DELIVERY';
            return (
              <article key={order.id} className="space-y-3 rounded-2xl border border-brand-green/60 bg-surface p-5 shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-lg font-extrabold text-brand-primary">{order.orderRef}</p>
                    <p className="text-sm font-bold text-ink">{order.vendorName} → {order.customerFirstName}</p>
                    <p className="flex items-center gap-1 text-xs text-muted"><MapPin size={13} />{order.zoneName} · {order.deliveryLandmark}</p>
                  </div>
                  <StatusPill status={order.status} />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => notify('Simu iliyofichwa: inapiga kupitia mfumo wa ODA.')} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-tint text-xs font-bold text-ink">
                    <Phone size={15} /> Piga (Masked)
                  </button>
                  <button type="button" onClick={() => setMapOrder(order)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-tint text-xs font-bold text-ink">
                    <MapPin size={15} /> Fungua Ramani
                  </button>
                </div>

                {order.status === 'ASSIGNED' && order.pickupCode && (
                  <div className="space-y-2.5">
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-3 text-center">
                      <p className="text-xs font-bold text-brand-primary">Pickup Code (Onyesha QR au namba kwa Mama Lishe)</p>
                      <div className="rounded-xl border border-border bg-surface p-2 shadow-card">
                        <QrCodeSvg value={`ODA:PICKUP:${order.orderRef}:${order.pickupCode}`} className="size-28" />
                      </div>
                      <p className="font-display text-3xl font-extrabold tracking-[0.25em] text-text">{order.pickupCode}</p>
                    </div>

                    {arrivedIds.includes(order.id) && (
                      <p role="status" className="rounded-xl border border-brand-green/30 bg-brand-green/10 px-3 py-2 text-xs font-semibold text-brand-green">
                        Onyesha Pickup Code ({order.pickupCode}) kwa Mama Lishe ili akukabidhi oda.
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setArrivedIds(prev => (prev.includes(order.id) ? prev : [...prev, order.id]));
                          notify(`Onyesha Pickup Code ${order.pickupCode} kwa Mama Lishe.`);
                        }}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-green px-3 text-xs font-bold text-surface"
                      >
                        <CheckCircle2 size={15} aria-hidden="true" /> Nimefika Mgahawani
                      </button>

                      {confirmRejectId === order.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRejectId(null);
                              void api.deliveryReject(order.id)
                                .then(() => { notify('Oda imeachiwa na kurudishwa READY.'); return load(); })
                                .catch(e => setError(e instanceof Error ? e.message : 'Hitilafu'));
                            }}
                            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-error px-2 text-xs font-bold text-surface"
                          >
                            Thibitisha
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRejectId(null)}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-2.5 text-xs font-bold text-text-secondary"
                          >
                            Hapana
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRejectId(order.id)}
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-error/40 bg-surface px-3 text-xs font-bold text-error hover:bg-error/10"
                        >
                          <XCircle size={15} aria-hidden="true" /> Kataa / Achia Oda
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {order.status === 'PICKED_UP' && (
                  <button type="button" onClick={() => void api.deliveryStart(order.id).then(() => { notify('Safari imeanza!'); return load(); })} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-primary text-sm font-bold text-surface">
                    <Bike size={18} /> Nenda (OUT_FOR_DELIVERY)
                  </button>
                )}

                {(order.status === 'PICKED_UP' || order.status === 'OUT_FOR_DELIVERY') && (
                  <div className="space-y-2.5 rounded-xl border border-border bg-app-bg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-brand-green"><KeyRound size={14} /> Delivery Code (kutoka kwa mteja)</p>
                      <button
                        type="button"
                        onClick={() => setScanDeliveryId(order.id)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-tint px-3 text-[11px] font-bold text-brand-primary hover:bg-border/60"
                      >
                        <QrCode size={13} aria-hidden="true" /> Scan QR
                      </button>
                    </div>
                    <input maxLength={4} inputMode="numeric" value={code} onChange={e => setDeliveryCodes(p => ({ ...p, [order.id]: e.target.value.replace(/\D/g, '') }))} placeholder="0000" className="min-h-12 w-full rounded-xl border border-border bg-surface text-center text-xl font-black tracking-widest text-ink" />
                    {isCod && (
                      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-ink">
                        <input type="checkbox" checked={Boolean(codChecks[order.id])} onChange={e => setCodChecks(p => ({ ...p, [order.id]: e.target.checked }))} className="size-4 accent-brand-green" />
                        <span>Nimethibitisha kupokea COD ({tzs(order.totalTzs)})</span>
                      </label>
                    )}
                    <button type="button" disabled={code.length !== 4 || (isCod && !codChecks[order.id])} onClick={() => void api.deliveryComplete(order.id, code, Boolean(codChecks[order.id])).then(r => { notify(r.commissionAwardedTzs ? `Imewasilishwa! Kamisheni ${tzs(r.commissionAwardedTzs)}` : 'Imewasilishwa!'); return load(); }).catch(e => setError(e instanceof Error ? e.message : 'Hitilafu'))} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-green text-sm font-bold text-surface disabled:opacity-40">
                      <CheckCircle2 size={18} /> Imefika (DELIVERED)
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 border-t border-border pt-2.5">
                  <p className="flex items-center gap-1 text-[11px] font-bold uppercase text-muted"><AlertTriangle size={12} /> Ripoti ya Tatizo</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['Mteja hapatikani', 'Anwani si sahihi', 'Kitu hakipo'].map(cat => (
                      <button key={cat} type="button" onClick={() => void reportIssue(order.id, cat)} className="min-h-8 rounded-full border border-border bg-tint px-3 text-[11px] font-semibold text-muted hover:text-ink">{cat}</button>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}

          <section className="space-y-3">
            {(() => {
              const visibleOffers = available.filter(o => !dismissedIds.includes(o.id));
              return (
                <>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-muted">Pendekezo la Oda ({visibleOffers.length})</h3>
                  {visibleOffers.length === 0 ? (
                    <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted"><PackageCheck className="mx-auto mb-2 text-brand-gold" size={30} />Hakuna oda mpya zilizo TAYARI.</div>
                  ) : visibleOffers.map(order => (
                    <article key={order.id} className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2"><p className="font-display text-lg font-bold text-brand-primary">{order.orderRef}</p><OrderAgeBadge createdAt={order.createdAt} /></div>
                          <p className="text-sm font-bold text-ink">{order.vendorName} → {order.zoneName}</p>
                          <p className="text-xs text-muted">{order.deliveryLandmark}</p>
                        </div>
                        <div className="text-right"><p className="text-sm font-black text-brand-green">{tzs(order.deliveryFeeTzs)}</p><p className="text-[11px] text-muted">{order.paymentMethod === 'CASH_ON_DELIVERY' ? 'COD' : 'Paid'}</p></div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={hasActiveOrder}
                          onClick={() => void api.deliveryClaim(order.id).then(r => { notify(`Imekubaliwa! Pickup Code: ${r.pickupCode}`); return load(); }).catch(e => setError(e instanceof Error ? e.message : 'Hitilafu'))}
                          className="min-h-11 rounded-xl bg-brand-primary text-sm font-bold text-surface hover:bg-brand-green disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {hasActiveOrder ? 'Kamilisha Safari' : 'Kubali Oda'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDismissedIds(prev => [...prev, order.id]);
                            notify('Pendekezo la oda limefichwa.');
                          }}
                          className="min-h-11 rounded-xl border border-brand-accent/40 bg-surface text-sm font-bold text-brand-accent hover:bg-brand-accent/10"
                        >
                          Kataa
                        </button>
                      </div>
                    </article>
                  ))}
                </>
              );
            })()}
          </section>
        </>
      )}

      {mapOrder && (
        <MapModal
          orderRef={mapOrder.orderRef}
          status={mapOrder.status}
          vendorName={mapOrder.vendorName}
          zoneName={mapOrder.zoneName}
          deliveryLandmark={mapOrder.deliveryLandmark}
          lat={mapOrder.lat}
          lng={mapOrder.lng}
          pickupLat={mapOrder.pickupLat}
          pickupLng={mapOrder.pickupLng}
          onClose={() => setMapOrder(null)}
        />
      )}

      {scanDeliveryId && (
        <QrScannerModal
          title="Scan QR ya Mteja"
          hint="Elekeza kamera kwenye QR code ya Delivery anayokuonyesha mteja."
          onScan={code => {
            setDeliveryCodes(p => ({ ...p, [scanDeliveryId]: code }));
            notify(`Delivery Code ${code} imesomwa! Thibitisha kufika.`);
          }}
          onClose={() => setScanDeliveryId(null)}
        />
      )}

      {pinModalOpen && (
        <PayoutPinModal
          userName={user?.fullName}
          avatarUrl={user?.avatarUrl}
          phone={user?.phone}
          hasPin={user?.hasPin ?? user?.hasPayoutPin}
          onVerified={() => notify('PIN imethibitishwa! Ombi la malipo ya delivery limepokelewa.')}
          onGoSettings={() => onNavigate?.('account')}
          onClose={() => setPinModalOpen(false)}
        />
      )}
    </div>
  );
}
