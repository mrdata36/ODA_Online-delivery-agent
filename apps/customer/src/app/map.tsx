import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Point } from '../lib/geo';
type MapRestaurant = { id: string; name: string; lat: number; lng: number };

const osmUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const osmAttribution = '&copy; OpenStreetMap';

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function originIcon(isGps: boolean) {
  return L.divIcon({
    className: '',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `<span class="block size-5 rounded-full border-[3px] border-surface ${isGps ? 'bg-brand-primary' : 'bg-brand-secondary'} shadow-md"></span>`,
  });
}

function restaurantIcon(name: string) {
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [0, 26],
    html: `<span class="inline-flex -translate-x-1/2 items-center whitespace-nowrap rounded-full border border-surface bg-brand-secondary px-2 py-0.5 text-[11px] font-bold text-surface shadow-md">${escapeHtml(name)}</span>`,
  });
}

function endpointIcon(kind: 'start' | 'end') {
  const color = kind === 'start' ? 'bg-brand-secondary' : 'bg-brand-primary';
  return L.divIcon({
    className: '',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    html: `<span class="block size-4 rounded-full border-2 border-surface ${color} shadow-md"></span>`,
  });
}

export function MapBackdrop({
  center,
  userPoint,
  restaurants,
  onSelect,
}: {
  center: Point;
  userPoint?: Point | null;
  restaurants: MapRestaurant[];
  onSelect?: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, {
      center: [center.lat, center.lng],
      zoom: 13,
      zoomControl: false,
      attributionControl: true,
    });
    L.tileLayer(osmUrl, { maxZoom: 19, attribution: osmAttribution }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([center.lat, center.lng], map.getZoom(), { animate: true });
  }, [center.lat, center.lng]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();
    const activeOrigin = userPoint ?? center;
    L.marker([activeOrigin.lat, activeOrigin.lng], {
      icon: originIcon(Boolean(userPoint)),
      interactive: false,
      zIndexOffset: 100,
    }).addTo(group);
    for (const restaurant of restaurants) {
      const marker = L.marker([restaurant.lat, restaurant.lng], {
        icon: restaurantIcon(restaurant.name),
      }).addTo(group);
      marker.on('click', () => onSelectRef.current?.(restaurant.id));
    }
  }, [center, userPoint, restaurants]);

  return (
    <div className="absolute inset-0 isolate z-0 bg-brand-secondary/[.06]">
      <div ref={containerRef} className="h-full w-full" aria-label="Ramani ya Arusha" />
    </div>
  );
}

export function RouteMini({ from, to }: { from: Point; to: Point }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const map = L.map(el, {
      center: [from.lat, from.lng],
      zoom: 13,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: false,
      boxZoom: false,
      keyboard: false,
      zoomControl: false,
      attributionControl: false,
    });
    L.tileLayer(osmUrl, { maxZoom: 19 }).addTo(map);
    L.polyline(
      [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      { weight: 3, dashArray: '6 6', className: 'stroke-brand-primary' },
    ).addTo(map);
    L.marker([from.lat, from.lng], { icon: endpointIcon('start'), interactive: false }).addTo(map);
    L.marker([to.lat, to.lng], { icon: endpointIcon('end'), interactive: false }).addTo(map);
    map.fitBounds(
      L.latLngBounds([
        [from.lat, from.lng],
        [to.lat, to.lng],
      ]),
      { padding: [24, 24], maxZoom: 15 },
    );
    return () => {
      map.remove();
    };
  }, [from.lat, from.lng, to.lat, to.lng]);

  return (
    <div
      className="relative isolate z-0 h-28 overflow-hidden rounded-xl bg-brand-secondary/[.06]"
      aria-label="Njia ya msafirishaji"
      role="img"
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
