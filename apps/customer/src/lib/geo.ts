export type Point = { lat: number; lng: number };

/** Great-circle distance in kilometres (Haversine formula). */
export function haversineKm(a: Point, b: Point) {
  const radius = 6371;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

/** Dynamic ETA window in minutes: preparation time plus boda-boda travel (~15 km/h in town). */
export function etaRange(prepMinutes: number, km: number): [number, number] {
  const low = Math.max(5, Math.round(prepMinutes * 0.6 + km * 4));
  return [low, low + 5];
}
