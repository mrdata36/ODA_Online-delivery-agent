import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, type PublicVendor } from '../lib/api';
import { campuses, type Item, type Restaurant } from '../lib/constants';
import { resolveMediaUrl } from '../lib/image';

export type CatalogStatus = 'loading' | 'ready' | 'error';

function campusFor(zoneName: string) {
  const zone = zoneName.trim().toLocaleLowerCase('sw');
  if (!zone) return undefined;
  return campuses.find(campus => {
    const name = campus.name.toLocaleLowerCase('sw');
    return zone === campus.id || zone === name || zone.includes(name) || name.includes(zone) || zone.split(/[^a-z0-9]+/).includes(campus.id);
  });
}

function toCatalog(vendors: PublicVendor[]) {
  const restaurants: Restaurant[] = [];
  const items: Item[] = [];
  for (const vendor of vendors) {
    const menu = vendor.menuItems ?? [];
    const campus = campusFor(vendor.zone?.name ?? '');
    const point = campus && Number.isFinite(campus.lat) && Number.isFinite(campus.lng)
      ? { lat: campus.lat, lng: campus.lng }
      : null;
    const cuisine = Array.from(new Set(menu.filter(m => m.isAvailable).map(m => m.category).filter(Boolean))).slice(0, 3).join(', ');
    restaurants.push({
      id: vendor.id, slug: vendor.slug, name: vendor.name, cuisine,
      rating: vendor.ratingCount > 0 && Number.isFinite(vendor.ratingAvg) ? vendor.ratingAvg.toFixed(1) : 'Mpya', ratings: vendor.ratingCount,
      fee: Number.isFinite(vendor.zone?.deliveryFeeTzs) ? vendor.zone.deliveryFeeTzs : 0,
      image: resolveMediaUrl(vendor.avatarUrl, api.apiUrl) ?? '',
      description: vendor.description ?? '',
      zoneId: vendor.zone?.id ?? '', zoneName: vendor.zone?.name ?? '',
      point,
      area: point ? 'Vyuo' : 'Mtaani', isOpen: vendor.isOpen,
    });
    for (const m of menu) {
      items.push({
        id: m.id, restaurant: vendor.id, name: m.name, description: m.description ?? '',
        price: Number.isFinite(m.priceTzs) ? m.priceTzs : 0,
        group: m.category || 'Menyu',
        image: resolveMediaUrl(m.imageUrl, api.apiUrl) ?? '',
        unavailable: !m.isAvailable,
        discount: Number.isFinite(m.discountPercent) ? m.discountPercent : 0,
      });
    }
  }
  return { restaurants, items };
}

function useCatalogState() {
  const [data, setData] = useState<{ restaurants: Restaurant[]; items: Item[] }>({ restaurants: [], items: [] });
  const [status, setStatus] = useState<CatalogStatus>('loading');
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number>(0);

  const load = useCallback(async (silent: boolean) => {
    if (!silent) { setStatus('loading'); setError(''); setErrorCode(null); setErrorStatus(0); }
    try {
      setData(toCatalog(await api.publicVendors()));
      setStatus('ready');
      setError('');
      setErrorCode(null);
      setErrorStatus(0);
    } catch (cause) {
      if (silent) return;
      setErrorCode(cause instanceof ApiError ? (cause.code ?? null) : null);
      setErrorStatus(cause instanceof ApiError ? cause.status : 0);
      setError(cause instanceof Error && cause.message.trim() ? cause.message : '');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => { void load(true); }, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const { restaurants, items } = data;
  return useMemo(() => ({
    restaurants, items, status, error, errorCode, errorStatus, reload: () => load(false),
    itemOf: (id: string) => items.find(item => item.id === id),
    restaurantOf: (id: string) => restaurants.find(restaurant => restaurant.id === id || restaurant.slug === id),
    menuOf: (restaurantId: string) => items.filter(item => item.restaurant === restaurantId),
  }), [restaurants, items, status, error, errorCode, errorStatus, load]);
}

const CatalogContext = createContext<ReturnType<typeof useCatalogState> | null>(null);
export function CatalogProvider({ children }: { children: ReactNode }) {
  return <CatalogContext.Provider value={useCatalogState()}>{children}</CatalogContext.Provider>;
}
export function useCatalog() {
  const state = useContext(CatalogContext);
  if (!state) throw new Error('Catalog context required');
  return state;
}
