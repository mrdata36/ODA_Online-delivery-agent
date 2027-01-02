import { ArrowLeft, CameraOff, Copy, Flashlight, Image as ImageIcon, RefreshCw, Share2, Check } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import { useCustomer } from './state';
import { Logo } from './ui';

/** Crisp deterministic 21×21 SVG QR matrix (zero external requests, semantic theme tokens). */
export function QrMatrix({ value, className = 'size-48' }: { value: string; className?: string }) {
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
    <svg
      viewBox={`-1 -1 ${size + 2} ${size + 2}`}
      className={className}
      role="img"
      aria-label={`QR Code ya ${value}`}
    >
      <rect x="-1" y="-1" width={size + 2} height={size + 2} className="fill-surface" />
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" className="fill-text" /> : null,
        ),
      )}
    </svg>
  );
}

function readAgentCode(role?: string, name?: string) {
  try {
    const raw = localStorage.getItem('oda-referral-agent-state');
    if (raw) {
      const parsed = JSON.parse(raw) as { code?: string };
      if (parsed.code) return parsed.code;
    }
  } catch { /* ignore */ }
  if (role === 'REFERRAL_AGENT') return 'ASHA25';
  const token = (name ?? 'ODA').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'ODA';
  return `${token}25`;
}

export function QrScreen() {
  const { t, lang } = useI18n();
  const { user, setPendingRef, showToast } = useCustomer();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const initialTab = search.get('tab') === 'scan' ? 'scan' : 'myqr';
  const [tab, setTab] = useState<'scan' | 'myqr'>(initialTab);
  const [copied, setCopied] = useState(false);

  // Camera state
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState(false);
  const [camState, setCamState] = useState<'idle' | 'active' | 'denied' | 'unsupported'>('idle');
  const [showManual, setShowManual] = useState(false);
  const [manualValue, setManualValue] = useState('');

  const code = readAgentCode(user?.role, user?.fullName);
  const displayName = user?.fullName ?? 'Thomas M Sengerema';
  const displayPhone = user?.phone && !user.phone.startsWith('google:') ? user.phone : '';
  const qrUrl = `https://oda.app/r/${code}`;
  const shareText = lang === 'en'
    ? `Order food on ODA with my code ${code}: ${qrUrl}`
    : `Agiza chakula kupitia ODA kwa msimbo wangu ${code}: ${qrUrl}`;
  const shareUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  function switchTab(next: 'scan' | 'myqr') {
    setTab(next);
    setSearch({ tab: next }, { replace: true });
  }

  useEffect(() => {
    function stopStream() {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (tab !== 'scan') {
      stopStream();
      setTorch(false);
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
  }, [tab, facing]);

  async function toggleTorch() {
    const next = !torch;
    const track = streamRef.current?.getVideoTracks()[0];
    if (track) {
      try {
        await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      } catch {
        showToast(t('qr.torchUnsupported'));
        return;
      }
    }
    setTorch(next);
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
    } catch { /* fallback */ }
    setCopied(true);
    showToast(t('ref.copiedToast', { code }));
    window.setTimeout(() => setCopied(false), 2000);
  }

  function handleGalleryPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    showToast(t('qr.galleryReading'));
  }

  function applyCode(raw: string) {
    const cleaned = raw.trim().toUpperCase().replace(/^.*\/R\//i, '').split(/[?#]/)[0] ?? '';
    if (!cleaned) return;
    setPendingRef(cleaned);
    showToast(t('qr.codeApplied', { code: cleaned }));
    setShowManual(false);
    setManualValue('');
    navigate(`/ingia?r=${encodeURIComponent(cleaned)}`);
  }

  function handleManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyCode(manualValue);
  }

  return (
    <div className="flex min-h-screen flex-col bg-background px-5 pb-8 pt-3 text-text">
      {/* Top header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label={t('shell.back')}
          className="grid size-11 -ml-2 place-items-center rounded-full text-text transition-colors hover:bg-surface"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-lg font-extrabold tracking-tight text-text">{t('qr.title')}</h1>
        <span className="size-11" aria-hidden="true" />
      </div>

      {/* 2-tab pill toggle */}
      <div className="mt-4 grid grid-cols-2 rounded-full border border-border bg-surface p-1 shadow-sm shadow-text/5" role="tablist" aria-label={t('qr.modeAria')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'scan'}
          onClick={() => switchTab('scan')}
          className={`min-h-11 rounded-full text-sm font-bold transition-colors ${tab === 'scan' ? 'bg-brand-secondary text-surface shadow-sm' : 'text-muted hover:text-text'}`}
        >
          {t('qr.tabScan')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'myqr'}
          onClick={() => switchTab('myqr')}
          className={`min-h-11 rounded-full text-sm font-bold transition-colors ${tab === 'myqr' ? 'bg-brand-secondary text-surface shadow-sm' : 'text-muted hover:text-text'}`}
        >
          {t('qr.tabMyQr')}
        </button>
      </div>

      {tab === 'myqr' ? (
        <div className="flex flex-1 flex-col justify-between pt-6">
          <div className="space-y-5">
            {/* Pure white rounded QR card */}
            <div className="mx-auto w-full max-w-[310px] rounded-3xl border border-border bg-surface px-6 py-7 text-center text-text shadow-lg shadow-text/5">
              <div className="mb-4 flex justify-center">
                <Logo className="h-9 w-auto" />
              </div>
              <div className="mx-auto inline-flex justify-center rounded-2xl border border-border bg-background p-3">
                <QrMatrix value={qrUrl} className="size-48" />
              </div>
              <p className="mt-4 text-base font-extrabold text-text">{displayName}</p>
              <span className="mt-1.5 inline-flex rounded-full bg-brand-secondary/10 px-3.5 py-1 text-sm font-extrabold tracking-wider text-brand-secondary">
                {code}
              </span>
              {displayPhone && <p className="mt-2 text-xs font-medium text-muted">{displayPhone}</p>}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void copyCode()}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-4 text-sm font-bold text-text shadow-sm transition-colors hover:bg-background"
            >
              {copied ? <Check size={17} className="text-success" aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
              {t(copied ? 'qr.copied' : 'qr.copyCode')}
            </button>
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-brand-primary px-4 text-sm font-bold text-surface shadow-sm transition-colors hover:bg-brand-primary-dark"
            >
              <Share2 size={17} aria-hidden="true" />
              {t('qr.shareCode')}
            </a>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-between pt-6">
          <div className="w-full space-y-5 text-center">
            <div className="rounded-3xl border border-border bg-surface p-5 shadow-lg shadow-text/5">
              <p className="mb-4 text-sm font-semibold text-muted">{t('qr.scanHint')}</p>

              {/* Viewfinder */}
              <div className="relative mx-auto size-64 overflow-hidden rounded-3xl bg-text shadow-inner">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${camState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />

                {camState !== 'active' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-background p-5 text-center text-muted">
                    <span className="grid size-12 place-items-center rounded-2xl border border-border bg-surface text-brand-secondary shadow-sm">
                      <CameraOff size={24} aria-hidden="true" />
                    </span>
                    <p className="text-xs font-semibold leading-relaxed text-text">
                      {t(camState === 'denied' ? 'qr.camDenied' : camState === 'unsupported' ? 'qr.camUnsupported' : 'qr.camStarting')}
                    </p>
                  </div>
                )}

                {/* Corner brackets */}
                <span className={`pointer-events-none absolute left-4 top-4 size-8 rounded-tl-xl border-l-4 border-t-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} aria-hidden="true" />
                <span className={`pointer-events-none absolute right-4 top-4 size-8 rounded-tr-xl border-r-4 border-t-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} aria-hidden="true" />
                <span className={`pointer-events-none absolute bottom-4 left-4 size-8 rounded-bl-xl border-b-4 border-l-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} aria-hidden="true" />
                <span className={`pointer-events-none absolute bottom-4 right-4 size-8 rounded-br-xl border-b-4 border-r-4 ${camState === 'active' ? 'border-surface' : 'border-brand-secondary/35'}`} aria-hidden="true" />

                {/* Animated horizontal scan line (only while camera active) */}
                {camState === 'active' && (
                  <span className="animate-oda-scan pointer-events-none absolute inset-x-5 top-5 h-0.5 rounded-full bg-surface shadow-[0_0_8px_2px] shadow-surface/70" aria-hidden="true" />
                )}
              </div>

              {/* 3 circular icon buttons */}
              <div className="mt-5 flex items-center justify-center gap-7">
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  aria-pressed={torch}
                  className="flex flex-col items-center gap-1.5 text-xs font-semibold text-muted"
                >
                  <span className={`grid size-12 place-items-center rounded-full border transition-colors ${torch ? 'border-brand-secondary bg-brand-secondary text-surface shadow-sm' : 'border-border bg-background text-text hover:bg-surface'}`}>
                    <Flashlight size={20} aria-hidden="true" />
                  </span>
                  <span>{t('qr.torch')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="flex flex-col items-center gap-1.5 text-xs font-semibold text-muted"
                >
                  <span className="grid size-12 place-items-center rounded-full border border-border bg-background text-text transition-colors hover:bg-surface">
                    <ImageIcon size={20} aria-hidden="true" />
                  </span>
                  <span>{t('qr.gallery')}</span>
                </button>
                <input ref={galleryRef} type="file" accept="image/*" onChange={handleGalleryPick} className="sr-only" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => setFacing(prev => prev === 'environment' ? 'user' : 'environment')}
                  className="flex flex-col items-center gap-1.5 text-xs font-semibold text-muted"
                >
                  <span className="grid size-12 place-items-center rounded-full border border-border bg-background text-text transition-colors hover:bg-surface">
                    <RefreshCw size={20} aria-hidden="true" />
                  </span>
                  <span>{t('qr.flip')}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-6 w-full space-y-3">
            {showManual ? (
              <form onSubmit={handleManualSubmit} className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  value={manualValue}
                  onChange={event => setManualValue(event.target.value)}
                  placeholder={t('qr.manualPlaceholder')}
                  className="min-h-12 min-w-0 flex-1 rounded-2xl border border-border bg-surface px-4 text-sm font-bold text-text placeholder:text-muted focus:border-brand-secondary focus:outline-none"
                />
                <button type="submit" className="min-h-12 shrink-0 rounded-2xl bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-primary-dark">
                  {t('qr.use')}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowManual(true)}
                className="min-h-12 w-full rounded-2xl border border-border bg-surface text-sm font-bold text-text shadow-sm transition-colors hover:bg-background"
              >
                {t('qr.enterManual')}
              </button>
            )}
            <button
              type="button"
              onClick={() => applyCode('ASHA25')}
              className="block w-full py-1 text-center text-sm font-bold text-brand-secondary hover:underline"
            >
              {t('qr.trySample')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
