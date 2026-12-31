/**
 * Lightweight server-clock offset synced from HTTP `Date` response headers when
 * readable on cross-origin requests. Falls back silently to the device clock.
 */
let serverOffsetMs = 0;

export function syncServerClockFromResponse(response: Response): void {
  try {
    const header = response.headers.get('Date');
    if (!header) return;
    const serverMs = Date.parse(header);
    if (!Number.isFinite(serverMs)) return;
    serverOffsetMs = serverMs - Date.now();
  } catch {
    /* ignore unreadable CORS headers and keep device clock */
  }
}

export function getSyncedNow(): number {
  return Date.now() + serverOffsetMs;
}
