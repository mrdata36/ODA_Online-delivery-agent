import { CameraOff, Flashlight, Image as ImageIcon, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useI18n } from '../i18n/LanguageContext';

type DetectedBarcode = { rawValue?: string };
type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
};
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

export function extractReferralCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const queryMatch = /[?&](?:r|ref|code)=([A-Za-z0-9_-]{2,40})/i.exec(trimmed);
  if (queryMatch?.[1]) return queryMatch[1].toUpperCase();
  const pathMatch = /\/r\/([A-Za-z0-9_-]{2,40})/i.exec(trimmed);
  if (pathMatch?.[1]) return pathMatch[1].toUpperCase();
  const plain = trimmed.split(/[?#]/)[0]?.trim() ?? '';
  if (/^[A-Za-z0-9_-]{2,40}$/.test(plain)) return plain.toUpperCase();
  return null;
}

export function ReferralQrScannerModal({
  open,
  onClose,
  onDetected,
}: {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState(false);
  const [camState, setCamState] = useState<'idle' | 'active' | 'denied' | 'unsupported'>('idle');
  const [hasDetector, setHasDetector] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setManualValue('');
    setTorch(false);
    setHasDetector(Boolean(getBarcodeDetectorCtor()));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    function stopStream() {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (!open) {
      stopStream();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamState('unsupported');
      return;
    }
    let cancelled = false;
    setCamState('idle');
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing }, audio: false })
      .then(stream => {
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => { /* autoplay guard */ });
        }
        setCamState('active');
      })
      .catch(() => {
        if (!cancelled) setCamState('denied');
      });
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facing]);

  useEffect(() => {
    if (!open || camState !== 'active') return;
    const Detector = getBarcodeDetectorCtor();
    if (!Detector) return;
    let detector: BarcodeDetectorLike;
    try {
      detector = new Detector({ formats: ['qr_code'] });
    } catch {
      return;
    }
    let cancelled = false;
    let busy = false;
    const timer = window.setInterval(() => {
      if (cancelled || busy || !videoRef.current || videoRef.current.readyState < 2) return;
      busy = true;
      detector.detect(videoRef.current)
        .then(codes => {
          if (cancelled) return;
          for (const item of codes) {
            const parsed = extractReferralCode(item.rawValue ?? '');
            if (parsed) {
              streamRef.current?.getTracks().forEach(track => track.stop());
              streamRef.current = null;
              onDetected(parsed);
              onClose();
              break;
            }
          }
        })
        .catch(() => { /* ignore transient frame read errors */ })
        .finally(() => { busy = false; });
    }, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, camState, onClose, onDetected]);

  if (!open) return null;

  async function toggleTorch() {
    const next = !torch;
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch {
      setError(t('qr.torchUnsupported'));
    }
  }

  async function handleGalleryPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    const Detector = getBarcodeDetectorCtor();
    if (!Detector) {
      setError(t('qr.detectorUnsupported'));
      return;
    }
    try {
      const detector = new Detector({ formats: ['qr_code'] });
      const bitmap = await createImageBitmap(file);
      try {
        const codes = await detector.detect(bitmap);
        for (const item of codes) {
          const parsed = extractReferralCode(item.rawValue ?? '');
          if (parsed) {
            onDetected(parsed);
            onClose();
            return;
          }
        }
        setError(t('qr.noCodeInImage'));
      } finally {
        bitmap.close();
      }
    } catch {
      setError(t('qr.noCodeInImage'));
    }
  }

  function submitManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const parsed = extractReferralCode(manualValue);
    if (!parsed) {
      setError(t('qr.invalidCode'));
      return;
    }
    onDetected(parsed);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('qr.scanRefTitle')}
        onClick={event => event.stopPropagation()}
        className="flex h-full w-full flex-col justify-between overflow-y-auto bg-background px-5 pb-7 pt-3 text-text sm:h-auto sm:max-h-[92vh] sm:max-w-[400px] sm:rounded-3xl sm:border sm:border-border sm:shadow-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold tracking-tight text-text">{t('qr.scanRefTitle')}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('shell.close')}
              className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-text shadow-sm hover:bg-background"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-3xl border border-border bg-surface p-4 shadow-sm">
            <p className="mb-3 text-center text-xs leading-relaxed text-muted">{t('qr.scanRefHint')}</p>

            {/* Viewfinder */}
            <div className="relative mx-auto aspect-square w-full max-w-[260px] overflow-hidden rounded-3xl border border-border bg-text">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-cover ${camState === 'active' ? 'opacity-100' : 'opacity-0'}`}
              />
              <div className="pointer-events-none absolute inset-5">
                <span className={`absolute left-0 top-0 size-7 rounded-tl-xl border-l-4 border-t-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} />
                <span className={`absolute right-0 top-0 size-7 rounded-tr-xl border-r-4 border-t-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} />
                <span className={`absolute bottom-0 left-0 size-7 rounded-bl-xl border-b-4 border-l-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} />
                <span className={`absolute bottom-0 right-0 size-7 rounded-br-xl border-b-4 border-r-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} />
                {camState === 'active' && (
                  <span className="animate-oda-scan absolute inset-x-1 top-1 h-0.5 rounded-full bg-surface shadow-[0_0_8px_2px] shadow-surface/70" />
                )}
              </div>
              {camState !== 'active' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-background px-5 text-center text-muted">
                  <span className="grid size-11 place-items-center rounded-2xl border border-border bg-surface text-brand-secondary shadow-sm">
                    <CameraOff size={22} aria-hidden="true" />
                  </span>
                  <p className="text-xs font-semibold text-text">
                    {t(camState === 'denied' ? 'qr.camDenied' : camState === 'unsupported' ? 'qr.camUnsupported' : 'qr.camStarting')}
                  </p>
                </div>
              )}
            </div>

            {/* Camera controls */}
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void toggleTorch()}
                disabled={camState !== 'active'}
                aria-label={t('qr.torch')}
                className={`grid size-11 place-items-center rounded-full border transition-colors disabled:opacity-40 ${torch ? 'border-brand-secondary bg-brand-secondary text-surface' : 'border-border bg-background text-text hover:bg-surface'}`}
              >
                <Flashlight size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                aria-label={t('qr.gallery')}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-bold text-text hover:bg-surface"
              >
                <ImageIcon size={17} aria-hidden="true" />
                {t('qr.gallery')}
              </button>
              <button
                type="button"
                onClick={() => setFacing(prev => (prev === 'environment' ? 'user' : 'environment'))}
                disabled={camState === 'unsupported'}
                aria-label="Flip camera"
                className="grid size-11 place-items-center rounded-full border border-border bg-background text-text hover:bg-surface disabled:opacity-40"
              >
                <RefreshCw size={18} aria-hidden="true" />
              </button>
              <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                onChange={e => void handleGalleryPick(e)}
                className="hidden"
              />
            </div>
          </div>

          {!hasDetector && (
            <p role="status" className="rounded-xl border border-border bg-surface px-3 py-2 text-center text-xs text-muted">
              {t('qr.detectorUnsupported')}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl border border-error/25 bg-error/10 px-3 py-2 text-center text-xs font-bold text-error">
              {error}
            </p>
          )}
        </div>

        {/* Manual / paste link fallback */}
        <form onSubmit={submitManual} className="mt-5 space-y-2.5 border-t border-border pt-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-text">{t('qr.pasteOrType')}</span>
            <input
              type="text"
              value={manualValue}
              onChange={e => { setManualValue(e.target.value); if (error) setError(''); }}
              placeholder={t('qr.pastePlaceholder')}
              className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-sm font-semibold text-text placeholder:text-muted focus:border-brand-secondary focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={!manualValue.trim()}
            className="min-h-12 w-full rounded-full bg-brand-primary text-sm font-bold text-surface shadow-sm hover:bg-brand-primary-dark disabled:opacity-50"
          >
            {t('qr.applyCode')}
          </button>
        </form>
      </div>
    </div>
  );
}
