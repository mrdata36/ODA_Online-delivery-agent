import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, ExternalLink, LocateFixed, MapPin, Navigation, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import type { OrderStatus } from '../lib/api';

type LatLng = [number, number];

const ARUSHA_CBD: LatLng = [-3.3667, 36.6831];
const CAMPUS_COORDS: { match: string; coords: LatLng }[] = [
  { match: 'nm-aist', coords: [-3.3727, 36.7972] },
  { match: 'nelson', coords: [-3.3727, 36.7972] },
  { match: 'iaa', coords: [-3.3925, 36.7287] },
  { match: 'accountancy', coords: [-3.3925, 36.7287] },
  { match: 'mmu', coords: [-3.3720, 36.7167] },
  { match: 'meru', coords: [-3.3720, 36.7167] },
  { match: 'atc', coords: [-3.3818, 36.7237] },
  { match: 'technical', coords: [-3.3818, 36.7237] },
  { match: 'sakina', coords: [-3.3598, 36.7116] },
  { match: 'njiro', coords: [-3.4025, 36.7186] },
];

function isValidCoord(v?: number | null): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function resolveDropoffCoords(zoneName: string, lat?: number | null, lng?: number | null): LatLng {
  if (isValidCoord(lat) && isValidCoord(lng)) return [lat, lng];
  const lower = zoneName.toLowerCase();
  const matched = CAMPUS_COORDS.find(entry => lower.includes(entry.match));
  return matched ? matched.coords : [-3.3818, 36.7237];
}

function resolvePickupCoords(vendorName: string, dropoff: LatLng, lat?: number | null, lng?: number | null): LatLng {
  if (isValidCoord(lat) && isValidCoord(lng)) return [lat, lng];
  const lower = vendorName.toLowerCase();
  if (lower.includes('sakina')) return [-3.3598, 36.7116];
  if (lower.includes('grill')) return [-3.3902, 36.7301];
  if (lower.includes('hostel')) return [-3.3735, 36.7190];
  if (lower.includes('mama')) return [-3.3697, 36.6874];
  // Avoid overlapping directly on top of the drop-off pin.
  const sameSpot = Math.abs(dropoff[0] - ARUSHA_CBD[0]) < 0.002 && Math.abs(dropoff[1] - ARUSHA_CBD[1]) < 0.002;
  return sameSpot ? [dropoff[0] - 0.008, dropoff[1] - 0.009] : ARUSHA_CBD;
}

function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthKm = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return earthKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function readToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'currentColor';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch));
}

export type MapModalProps = {
  orderRef: string;
  status: OrderStatus;
  vendorName: string;
  zoneName: string;
  deliveryLandmark: string;
  lat?: number | null;
  lng?: number | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  onClose: () => void;
};

const STEPS = ['1. Mgahawani', '2. Kuchukua', '3. Kwa Mteja'] as const;

export function MapModal({
  orderRef,
  status,
  vendorName,
  zoneName,
  deliveryLandmark,
  lat,
  lng,
  pickupLat,
  pickupLng,
  onClose,
}: MapModalProps) {
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const agentMarkerRef = useRef<L.Marker | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);

  const [agentCoords, setAgentCoords] = useState<LatLng>(ARUSHA_CBD);
  const [gpsLive, setGpsLive] = useState(false);

  const dropoffCoords = useMemo(() => resolveDropoffCoords(zoneName, lat, lng), [zoneName, lat, lng]);
  const pickupCoords = useMemo(
    () => resolvePickupCoords(vendorName, dropoffCoords, pickupLat, pickupLng),
    [vendorName, dropoffCoords, pickupLat, pickupLng],
  );

  const isToPickup = status === 'ASSIGNED';
  const currentStepIdx = status === 'ASSIGNED' ? 0 : status === 'PICKED_UP' ? 1 : 2;
  const activeTarget = isToPickup ? pickupCoords : dropoffCoords;
  const distanceKm = haversineKm(isToPickup ? agentCoords : (gpsLive ? agentCoords : pickupCoords), activeTarget);
  const etaMin = Math.max(3, Math.round((distanceKm / 25) * 60));

  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${activeTarget[0]},${activeTarget[1]}`;

  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        setAgentCoords([pos.coords.latitude, pos.coords.longitude]);
        setGpsLive(true);
      },
      () => {
        setGpsLive(false);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Initialize Leaflet map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const pickupIcon = L.divIcon({
      className: '',
      html: '<div class="grid size-8 place-items-center rounded-full border-2 border-surface bg-brand-primary text-xs font-extrabold text-surface shadow-md">P</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    const dropoffIcon = L.divIcon({
      className: '',
      html: '<div class="grid size-8 place-items-center rounded-full border-2 border-surface bg-brand-accent text-xs font-extrabold text-surface shadow-md">D</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    const agentIcon = L.divIcon({
      className: '',
      html: '<div class="relative flex size-6 items-center justify-center"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-gps opacity-60"></span><span class="relative inline-flex size-3.5 rounded-full border-2 border-surface bg-gps shadow-md"></span></div>',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    L.marker(pickupCoords, { icon: pickupIcon })
      .addTo(map)
      .bindTooltip(`Pickup: ${escapeHtml(vendorName)}`, { permanent: true, direction: 'top', offset: [0, -16] });

    L.marker(dropoffCoords, { icon: dropoffIcon })
      .addTo(map)
      .bindTooltip(`Drop-off: ${escapeHtml(zoneName)} • ${escapeHtml(deliveryLandmark)}`, { direction: 'top', offset: [0, -16] });

    agentMarkerRef.current = L.marker(agentCoords, { icon: agentIcon, zIndexOffset: 500 })
      .addTo(map)
      .bindTooltip('Wewe (Delivery Agent)', { direction: 'bottom', offset: [0, 12] });

    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = window.setTimeout(() => {
      map.invalidateSize();
      if (!fittedRef.current) {
        map.fitBounds(L.latLngBounds([agentCoords, pickupCoords, dropoffCoords]), { padding: [44, 44], maxZoom: 16 });
        fittedRef.current = true;
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      agentMarkerRef.current = null;
      routeLayerRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  // Keep agent pin, route polylines, and bounds updated.
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;

    agentMarkerRef.current?.setLatLng(agentCoords);
    layer.clearLayers();

    const primaryColor = readToken('--oda-primary');
    const accentColor = readToken('--oda-accent');
    const mutedColor = readToken('--oda-muted');

    if (isToPickup) {
      L.polyline([agentCoords, pickupCoords], {
        color: primaryColor,
        weight: 4,
        dashArray: '8 8',
      }).addTo(layer);
      L.polyline([pickupCoords, dropoffCoords], {
        color: mutedColor,
        weight: 2.5,
        opacity: 0.55,
        dashArray: '5 8',
      }).addTo(layer);
    } else {
      L.polyline([pickupCoords, dropoffCoords], {
        color: accentColor,
        weight: 4,
        dashArray: '8 8',
      }).addTo(layer);
      if (gpsLive) {
        L.polyline([agentCoords, dropoffCoords], {
          color: primaryColor,
          weight: 3,
          opacity: 0.75,
          dashArray: '6 6',
        }).addTo(layer);
      }
    }

    if (!fittedRef.current) {
      map.fitBounds(L.latLngBounds([agentCoords, pickupCoords, dropoffCoords]), { padding: [44, 44], maxZoom: 16 });
      fittedRef.current = true;
    }
  }, [agentCoords, pickupCoords, dropoffCoords, isToPickup, gpsLive]);

  function centerOnAgent() {
    mapRef.current?.setView(agentCoords, 16, { animate: true });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-text/50 p-0 md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-modal-title"
        onClick={event => event.stopPropagation()}
        className="flex h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border border-border bg-surface shadow-card md:h-auto md:max-h-[88vh] md:max-w-2xl md:rounded-2xl"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-border bg-surface px-4 pb-3 pt-2.5 md:px-5 md:pt-4">
          <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-border md:hidden" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span id="map-modal-title" className="font-display text-base font-extrabold text-brand-primary">
                  {orderRef}
                </span>
                <span className="truncate text-sm font-bold text-text">{vendorName}</span>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-text-muted">
                <MapPin size={13} className="shrink-0 text-brand-accent" aria-hidden="true" />
                <span className="truncate">{zoneName} &bull; {deliveryLandmark}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Funga ramani"
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full border border-border bg-app-bg text-text hover:bg-tint"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {/* Top Summary Strip */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-app-bg px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold text-surface ${isToPickup ? 'bg-brand-primary' : 'bg-brand-accent'}`}>
                <Navigation size={11} aria-hidden="true" />
                {isToPickup ? 'Nenda Mgahawani' : 'Mpelekee Mteja'}
              </span>
              <span className="font-bold text-text">{distanceKm.toFixed(1)} km</span>
              <span className="text-text-muted">&bull;</span>
              <span className="font-bold text-brand-green">~{etaMin} dk</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted">
              <LocateFixed size={12} className={gpsLive ? 'text-gps' : 'text-text-muted'} aria-hidden="true" />
              {gpsLive ? 'GPS Hai' : 'Arusha CBD'}
            </span>
          </div>
        </div>

        {/* Leaflet Map Container */}
        <div className="relative min-h-[280px] flex-1 bg-app-bg">
          <div ref={containerRef} className="h-full min-h-[280px] w-full md:h-[360px]" />
        </div>

        {/* Footer: 3-Step Indicator + Actions */}
        <div className="shrink-0 space-y-3 border-t border-border bg-surface px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:px-5">
          <ol className="grid grid-cols-3 gap-1.5" aria-label="Hatua za ufikishaji">
            {STEPS.map((label, idx) => {
              const done = idx < currentStepIdx;
              const current = idx === currentStepIdx;
              return (
                <li key={label} className="space-y-1">
                  <span className={`block h-1.5 rounded-full ${done ? 'bg-brand-green' : current ? 'bg-brand-primary' : 'bg-border'}`} />
                  <span className={`block truncate text-center text-[11px] ${current ? 'font-bold text-brand-primary' : done ? 'font-semibold text-brand-green' : 'text-text-muted'}`}>
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={centerOnAgent}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-tint px-3.5 text-xs font-bold text-brand-primary hover:bg-border/50"
              >
                <Crosshair size={14} aria-hidden="true" />
                Sogeza Kwenye GPS Yangu
              </button>
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-xs font-bold text-text-secondary hover:bg-tint"
              >
                <ExternalLink size={14} aria-hidden="true" />
                Fungua Google Maps
              </a>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-full bg-brand-primary px-6 text-xs font-bold text-surface hover:bg-brand-green"
            >
              Funga
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
