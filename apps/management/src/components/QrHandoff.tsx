import { CameraOff, QrCode, X } from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useI18n } from '../i18n/LanguageContext';

/** Real ISO/IEC 18004 scannable SVG QR code generated client-side (zero external requests). */
export function QrCodeSvg({ value, className = 'size-40' }: { value: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const qr = QRCode.create(value || 'https://oda.app', { errorCorrectionLevel: 'M' });
    const modules = qr.modules;
    const count = modules.size;
    let d = '';
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (modules.get(r, c)) {
          d += `M${c},${r}h1v1h-1z`;
        }
      }
    }
    return { size: count, path: d };
  }, [value]);

  const quiet = 4;
  return (
    <svg
      viewBox={`${-quiet} ${-quiet} ${size + quiet * 2} ${size + quiet * 2}`}
      shapeRendering="crispEdges"
      className={className}
      role="img"
      aria-label={`QR Code ya ${value}`}
    >
      <rect x={-quiet} y={-quiet} width={size + quiet * 2} height={size + quiet * 2} className="fill-surface" />
      <path d={path} className="fill-text" />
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
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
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

        scanTimer = window.setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!active || !video || !canvas || video.readyState < 2 || !video.videoWidth) return;
          const scale = Math.min(1, 640 / video.videoWidth);
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });
          if (!decoded?.data) return;
          const parsed = extractHandoffCode(decoded.data);
          if (parsed) {
            active = false;
            onScan(parsed);
            onClose();
          }
        }, 250);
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
      setError(t('qr.manualInvalid'));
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
          <button type="button" onClick={onClose} aria-label={t('qr.closeScanner')} className="grid size-11 place-items-center rounded-full border border-border bg-app-bg text-text">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <p className="text-xs text-text-muted">{hint}</p>

          <div className="relative aspect-square max-h-64 w-full overflow-hidden rounded-2xl border border-border bg-app-bg">
            {camState === 'active' ? (
              <>
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
                <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-surface" />
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-text-muted">
                <CameraOff size={28} className="text-text-muted" aria-hidden="true" />
                <span>
                  {t(camState === 'loading' ? 'qr.camStarting' : 'qr.camFallback')}
                </span>
              </div>
            )}
          </div>

          <form onSubmit={submitManual} className="space-y-2.5">
            <label className="block text-xs font-bold text-text-secondary">
              {t('qr.manualLabel')}
              <input
                value={manual}
                onChange={e => { setError(''); setManual(e.target.value); }}
                placeholder={t('qr.manualPlaceholder')}
                className="mt-1 min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-center font-mono text-base font-bold tracking-widest text-text"
              />
            </label>
            {error && <p role="alert" aria-live="assertive" className="text-xs font-semibold text-error">{error}</p>}
            <button type="submit" className="min-h-11 w-full rounded-full bg-brand-primary text-sm font-bold text-surface hover:bg-brand-green">
              {t('qr.verifyCode')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
