import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, clearAuth, getToken, type CustomerOrder, type OrderStatus, type User } from '../lib/api';
import { campuses, priceOf, type CampusId, type CartLine, type Item, type PaymentMethod } from '../lib/constants';
import { useCatalog } from './catalog';

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch { return fallback; }
}
function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch { return fallback; }
}
const cartStorageKey = 'oda-cart';
function normalizeCart(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const valid: CartLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const itemId = (entry as { itemId?: unknown }).itemId;
    const qty = (entry as { qty?: unknown }).qty;
    if (typeof itemId === 'string' && itemId.trim() && typeof qty === 'number' && Number.isFinite(qty)) {
      const clamped = Math.min(99, Math.max(1, Math.floor(qty)));
      const existing = valid.find(line => line.itemId === itemId);
      if (existing) existing.qty = Math.min(99, existing.qty + clamped);
      else valid.push({ itemId, qty: clamped });
    }
  }
  return valid;
}
function readCart(): CartLine[] {
  try {
    const localRaw = localStorage.getItem(cartStorageKey);
    if (localRaw !== null) return normalizeCart(JSON.parse(localRaw));
    const legacyRaw = sessionStorage.getItem(cartStorageKey);
    if (legacyRaw !== null) {
      const migrated = normalizeCart(JSON.parse(legacyRaw));
      localStorage.setItem(cartStorageKey, JSON.stringify(migrated));
      sessionStorage.removeItem(cartStorageKey);
      return migrated;
    }
  } catch { /* storage unavailable */ }
  return [];
}
export type GeoStatus = 'idle' | 'loading' | 'granted' | 'denied' | 'unsupported';
export type Permissions = { location: boolean; whatsapp: boolean };
export const mobileNetworks = ['M-Pesa', 'Airtel Money', 'Mixx by Yas'] as const;
export type MobileNetwork = (typeof mobileNetworks)[number];
export type PaymentDetails = { method: PaymentMethod; network: MobileNetwork; phone: string };
const pendingRefKey = 'oda-pending-ref';
function readPendingRef() {
  try { return sessionStorage.getItem(pendingRefKey) ?? ''; } catch { return ''; }
}

const money = new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 0 });
export const tzs = (amount: number) => `TZS ${money.format(Number.isFinite(amount) ? Math.round(amount) : 0)}`;

const terminalStatuses = new Set<OrderStatus>(['DELIVERED', 'CANCELLED', 'REJECTED']);
export const isOrderActive = (status: OrderStatus) => !terminalStatuses.has(status);
export const orderStatusLabel = (status: OrderStatus) => {
  switch (status) {
    case 'PENDING': return 'Inasubiri';
    case 'ACCEPTED': return 'Imekubaliwa';
    case 'PREPARING': return 'Inaandaliwa';
    case 'READY': return 'Iko tayari';
    case 'ASSIGNED': return 'Imechukuliwa na msafirishaji';
    case 'PICKED_UP': return 'Imechukuliwa';
    case 'OUT_FOR_DELIVERY': return 'Iko njiani';
    case 'DELIVERED': return 'Imewasili';
    case 'CANCELLED': return 'Imeghairiwa';
    case 'REJECTED': return 'Imekataliwa';
  }
};

type Draft = { landmark: string; notes: string; method: PaymentMethod };
function useCustomerState() {
  const { itemOf, restaurantOf, items, status: catalogStatus } = useCatalog();
  const [campusId, setCampusId] = useState<CampusId>(() => readSession('oda-campus', 'atc'));
  const [cart, setCart] = useState<CartLine[]>(readCart);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [paymentPref, setPaymentPrefState] = useState<PaymentMethod>(() => readLocal<PaymentMethod>('oda-payment-pref', 'mobile'));
  const [paymentDetails, setPaymentDetailsState] = useState<PaymentDetails>(() => readLocal<PaymentDetails>('oda-payment-details', {
    method: readLocal<PaymentMethod>('oda-payment-pref', 'mobile'),
    network: 'M-Pesa',
    phone: '',
  }));
  const [toast, setToast] = useState('');
  const [permissions, setPermissionsState] = useState<Permissions>(() => readLocal<Permissions>('oda-permissions', { location: false, whatsapp: true }));
  const [pendingRef, setPendingRefState] = useState<string>(readPendingRef);
  const [draft, setDraft] = useState<Draft>(() => ({ landmark: '', notes: '', method: readLocal<PaymentMethod>('oda-payment-pref', 'mobile') }));
  const [now, setNow] = useState(Date.now);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(getToken()));
  const [authError, setAuthError] = useState('');
  const [authVersion, setAuthVersion] = useState(0);
  const [cartFeedback, setCartFeedback] = useState('');
  const [reorderNotices, setReorderNotices] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>(() => readLocal('oda-favorites', []));
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geo, setGeo] = useState<GeoStatus>('idle');
  const campus = campuses.find(x => x.id === campusId) ?? campuses[0];
  const restaurant = restaurantOf(itemOf(cart[0]?.itemId ?? '')?.restaurant ?? '');
  const subtotal = cart.reduce((sum, line) => { const item = itemOf(line.itemId); return sum + (item ? priceOf(item) : 0) * line.qty; }, 0);
  const fee = restaurant ? restaurant.fee : 0;
  const count = cart.reduce((quantity, line) => quantity + line.qty, 0);
  const unavailableCartItems = cart
    .map(line => itemOf(line.itemId))
    .filter((item): item is Item => Boolean(item && item.unavailable));
  const isVendorClosed = Boolean(restaurant && !restaurant.isOpen);

  useEffect(() => { sessionStorage.setItem('oda-campus', JSON.stringify(campusId)); }, [campusId]);
  useEffect(() => { try { localStorage.setItem('oda-favorites', JSON.stringify(favorites)); } catch { /* storage unavailable */ } }, [favorites]);
  useEffect(() => { try { localStorage.setItem(cartStorageKey, JSON.stringify(cart)); } catch { /* storage unavailable */ } }, [cart]);
  useEffect(() => {
    if (catalogStatus !== 'ready') return;
    setCart(previous => {
      const hasMissing = previous.some(line => !items.some(item => item.id === line.itemId));
      if (!hasMissing) return previous;
      setReorderNotices(notices => {
        const msg = 'Baadhi ya bidhaa kwenye kikapu hazipatikani tena na zimeondolewa.';
        return notices.includes(msg) ? notices : [...notices, msg];
      });
      return previous.filter(line => items.some(item => item.id === line.itemId));
    });
  }, [catalogStatus, items]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!getToken()) return;
    let current = true;
    api.me().then(profile => { if (current) setUser(profile); }).catch((cause: unknown) => {
      if (!current) return;
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) clearAuth();
      setAuthError(cause instanceof Error ? cause.message : 'Wasifu haukupatikana.');
    }).finally(() => { if (current) setAuthLoading(false); });
    return () => { current = false; };
  }, [authVersion]);

  const refreshOrders = useCallback(async (silent = false) => {
    if (!getToken()) { setOrders([]); setOrdersError(''); setOrdersLoading(false); return; }
    if (!silent) setOrdersLoading(true);
    try {
      const list = await api.myOrders();
      setOrders(list);
      setOrdersError('');
    } catch (cause) {
      if (!silent) setOrdersError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia oda zako.');
    } finally {
      if (!silent) setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) { setOrders([]); setOrdersError(''); return; }
    void refreshOrders(false);
    const timer = window.setInterval(() => { void refreshOrders(true); }, 7_000);
    return () => window.clearInterval(timer);
  }, [user, refreshOrders]);

  function changeItem(itemId: string, delta: number, reset = false) {
    setCart(previous => {
      const lines = reset ? [] : previous;
      const existing = lines.find(x => x.itemId === itemId);
      const next = !existing
        ? (delta > 0 ? [...lines, { itemId, qty: delta }] : lines)
        : lines.map(x => x.itemId === itemId ? { ...x, qty: Math.min(99, x.qty + delta) } : x).filter(x => x.qty > 0);
      if (!next.length) setReorderNotices([]);
      return next;
    });
    setCartFeedback(`${itemOf(itemId)?.name ?? 'Kikapu'}: kikapu kimesasishwa.`);
  }

  function clearReorderNotices() {
    setReorderNotices([]);
  }

  function reorderFromOrder(order: CustomerOrder): { ok: boolean; notices: string[] } {
    const added: CartLine[] = [];
    const unavailableNames: string[] = [];
    const priceChanges: string[] = [];
    for (const orderItem of order.items) {
      const item = itemOf(orderItem.menuItemId);
      if (!item || item.unavailable) {
        unavailableNames.push(orderItem.nameSnapshot);
        continue;
      }
      const existing = added.find(line => line.itemId === item.id);
      if (existing) {
        existing.qty = Math.min(99, existing.qty + Math.max(1, orderItem.quantity));
      } else {
        added.push({ itemId: item.id, qty: Math.min(99, Math.max(1, orderItem.quantity)) });
      }
      const currentPrice = priceOf(item);
      if (Number.isFinite(orderItem.unitPriceTzs) && currentPrice !== orderItem.unitPriceTzs) {
        priceChanges.push(`${item.name}: sasa ni ${tzs(currentPrice)} (awali ${tzs(orderItem.unitPriceTzs)})`);
      }
    }
    const notices: string[] = [];
    const vendor = restaurantOf(order.vendor.id) ?? restaurantOf(order.vendor.slug);
    if (vendor && !vendor.isOpen) {
      notices.push(`${vendor.name} imefungwa kwa sasa.`);
    }
    if (unavailableNames.length) {
      notices.push(`Bidhaa zisizopatikana kwa sasa (hazijaongezwa): ${unavailableNames.join(', ')}.`);
    }
    if (priceChanges.length) {
      notices.push(`Bei zimebadilika: ${priceChanges.join('; ')}.`);
    }
    if (!added.length) {
      showToast('Bidhaa za oda hii hazipatikani tena kwa sasa.');
      return { ok: false, notices };
    }
    setCart(added);
    setReorderNotices(notices);
    showToast(notices.length ? 'Kikapu kimesasishwa — kagua ilani.' : 'Bidhaa zimeongezwa kwenye kikapu.');
    return { ok: true, notices };
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(current => current === message ? '' : current), 3200);
  }
  function setPaymentPref(method: PaymentMethod) {
    setPaymentPrefState(method);
    setPaymentDetailsState(previous => {
      const next = { ...previous, method };
      try { localStorage.setItem('oda-payment-details', JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
    setDraft(previous => ({ ...previous, method }));
    try { localStorage.setItem('oda-payment-pref', JSON.stringify(method)); } catch { /* storage unavailable */ }
  }
  function savePaymentDetails(next: PaymentDetails) {
    setPaymentDetailsState(next);
    setPaymentPrefState(next.method);
    setDraft(previous => ({ ...previous, method: next.method }));
    try {
      localStorage.setItem('oda-payment-details', JSON.stringify(next));
      localStorage.setItem('oda-payment-pref', JSON.stringify(next.method));
    } catch { /* storage unavailable */ }
  }
  function setPermissions(next: Permissions) {
    setPermissionsState(next);
    try { localStorage.setItem('oda-permissions', JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
  function setPendingRef(code: string) {
    const clean = code.trim().toUpperCase().slice(0, 40);
    setPendingRefState(clean);
    try {
      if (clean) sessionStorage.setItem(pendingRefKey, clean);
      else sessionStorage.removeItem(pendingRefKey);
    } catch { /* storage unavailable */ }
  }
  async function placeOrder(): Promise<CustomerOrder> {
    if (!restaurant || !cart.length || !draft.landmark.trim()) {
      throw new Error('Weka alama ya mahali pa kufikishia na hakikisha kikapu kina chakula.');
    }
    const lines = cart.map(line => {
      const item = itemOf(line.itemId);
      if (!item) throw new Error('Baadhi ya bidhaa kwenye kikapu hazipatikani tena. Tafadhali sasisha kikapu.');
      return {
        menuItemId: item.id,
        name: item.name,
        unitPriceTzs: priceOf(item),
        quantity: line.qty,
      };
    });
    const order = await api.createOrder({
      vendorId: restaurant.id,
      vendorSlug: restaurant.slug,
      zoneId: restaurant.zoneId || undefined,
      zoneName: restaurant.zoneName || undefined,
      deliveryLandmark: draft.landmark.trim(),
      customerNote: draft.notes.trim() || undefined,
      paymentMethod: draft.method === 'mobile' ? 'MOBILE_MONEY' : 'CASH_ON_DELIVERY',
      items: lines,
    });
    setOrders(previous => [order, ...previous.filter(o => o.id !== order.id)]);
    setCart([]);
    setReorderNotices([]);
    setDraft({ landmark: '', notes: '', method: paymentPref });
    return order;
  }

  function acceptUser(profile: User) { setAuthError(''); setAuthLoading(false); setUser(profile); }
  function logout() {
    clearAuth();
    setCart([]);
    setReorderNotices([]);
    setDraft({ landmark: '', notes: '', method: paymentPref });
    try { localStorage.removeItem(cartStorageKey); } catch { /* storage unavailable */ }
    try { sessionStorage.removeItem(cartStorageKey); } catch { /* storage unavailable */ }
    setAuthError('');
    setAuthLoading(false);
    setOrders([]);
    setUser(null);
    setAuthVersion(v => v + 1);
  }
  function retryAuth() { setAuthError(''); if (getToken()) { setAuthLoading(true); setAuthVersion(v => v + 1); } }
  async function cancelOrder(refOrId: string) {
    const updated = await api.cancelOrder(refOrId);
    setOrders(previous => previous.map(order => order.id === updated.id ? updated : order));
    return updated;
  }
  function toggleFavorite(id: string) { setFavorites(previous => previous.includes(id) ? previous.filter(x => x !== id) : [...previous, id]); }
  function locate() {
    if (!('geolocation' in navigator)) { setGeo('unsupported'); return; }
    setGeo('loading');
    navigator.geolocation.getCurrentPosition(
      position => { setCoords({ lat: position.coords.latitude, lng: position.coords.longitude }); setGeo('granted'); },
      () => setGeo('denied'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }
  return {
    paymentPref, setPaymentPref, paymentDetails, savePaymentDetails, toast, showToast, permissions, setPermissions, pendingRef, setPendingRef,
    favorites, toggleFavorite, coords, geo, locate,
    campus, setCampusId, cart, count, restaurant, subtotal, fee, changeItem, draft, setDraft, placeOrder,
    unavailableCartItems, isVendorClosed,
    reorderNotices, clearReorderNotices, reorderFromOrder,
    orders, ordersLoading, ordersError, refreshOrders, now, cancelOrder, active: orders.find(order => isOrderActive(order.status)),
    user, authError, authLoading, acceptUser, logout, retryAuth, cartFeedback,
  };
}

const CustomerContext = createContext<ReturnType<typeof useCustomerState> | null>(null);
export function CustomerProvider({ children }: { children: ReactNode }) {
  return <CustomerContext.Provider value={useCustomerState()}>{children}</CustomerContext.Provider>;
}
export function useCustomer() {
  const state = useContext(CustomerContext);
  if (!state) throw new Error('Customer context required');
  return state;
}
