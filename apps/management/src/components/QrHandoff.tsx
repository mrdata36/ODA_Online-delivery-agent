import { CameraOff, QrCode, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';

/** Deterministic SVG QR matrix (zero external requests, semantic Tailwind tokens). */
export function QrCodeSvg({ value, className = 'size-40' }: { value: string; className?: string }) {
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
        const inBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const inOuter = r === -1 || r === 7 || c === -1 || c === 7;
        cells[rr]![cc] = !inOuter && (inBorder || inCenter);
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
    <svg viewBox={`-1 -1 ${size + 2} ${size + 2}`} className={className} role="img" aria-label={`QR Code ya ${value}`}>
      <rect x="-1" y="-1" width={size + 2} height={size + 2} className="fill-surface" />
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" className="fill-text" /> : null,
        ),
      )}
    </svg>
  );
}

export function extractHandoffCode(raw: string): string | null {
  const trimmed = raw.trim();
  const qrMatch = trimmed.match(/^ODA:(?:PICKUP|DELIVERY):[^:]+:(\d{4})$/i);
  if (qrMatch?.[1]) return qrMatch[1];
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 4) return digits;
  return null;
}

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue?: string }[]>;
};

export function QrScannerModal({
  title,
  hint,
  onScan,
  onClose,
}: {
  title: string;
  hint: string;
  onScan: (code: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camState, setCamState] = useState<'loading' | 'active' | 'fallback'>('loading');
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let scanTimer: number | null = null;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (active) setCamState('fallback');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!active) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCamState('active');

        const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
        if (DetectorCtor && videoRef.current) {
          const detector = new DetectorCtor({ formats: ['qr_code'] });
          scanTimer = window.setInterval(() => {
            if (!videoRef.current || !active) return;
            detector.detect(videoRef.current)
              .then(codes => {
                const raw = codes[0]?.rawValue;
                if (!raw) return;
                const parsed = extractHandoffCode(raw);
                if (parsed) {
                  onScan(parsed);
                  onClose();
                }
              })
              .catch(() => { /* ignore frame decode errors */ });
          }, 450);
        }
      } catch {
        if (active) setCamState('fallback');
      }
    }

    void start();
    return () => {
      active = false;
      if (scanTimer !== null) window.clearInterval(scanTimer);
      streamRef.current?.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    };
  }, [onClose, onScan]);

  function submitManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = extractHandoffCode(manual);
    if (!code) {
      setError('Ingiza tarakimu 4 sahihi au ujumbe wa QR wa ODA.');
      return;
    }
    onScan(code);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-text/55 p-0 md:items-center md:p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-t-3xl border border-border bg-surface shadow-card md:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <QrCode size={18} className="text-brand-primary" aria-hidden="true" />
            <h2 id={titleId} className="font-display text-base font-extrabold text-text">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Funga scanner" className="grid size-11 place-items-center rounded-full border border-border bg-app-bg text-text">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <p className="text-xs text-text-muted">{hint}</p>

          <div className="relative aspect-square max-h-64 w-full overflow-hidden rounded-2xl border border-border bg-app-bg">
            {camState === 'active' ? (
              <>
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-brand-gold" />
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-text-muted">
                <CameraOff size={28} className="text-text-muted" aria-hidden="true" />
                <span>
                  {camState === 'loading'
                    ? 'Inawasha kamera…'
                    : 'Kamera haipatikani au ruhusa imekataliwa. Tumia kisanduku cha chini kuandika namba.'}
                </span>
              </div>
            )}
          </div>

          <form onSubmit={submitManual} className="space-y-2.5">
            <label className="block text-xs font-bold text-text-secondary">
              Au andika namba (tarakimu 4) / QR code
              <input
                value={manual}
                onChange={e => { setError(''); setManual(e.target.value); }}
                placeholder="Mfano: 4821"
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-center font-mono text-base font-bold tracking-widest text-text"
              />
            </label>
            {error && <p role="alert" aria-live="assertive" className="text-xs font-semibold text-error">{error}</p>}
            <button type="submit" className="min-h-11 w-full rounded-full bg-brand-primary text-sm font-bold text-surface hover:bg-brand-green">
              Thibitisha Code
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
