import { ArrowLeft, CameraOff, Check, Copy, Flashlight, Image as ImageIcon, RefreshCw, Share2, Users } from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../i18n/LanguageContext';
import { api, type ReferralMeData } from '../lib/api';
import { extractReferralCode } from './ReferralQrScannerModal';
import { useCustomer } from './state';
import { Logo, Skeleton } from './ui';

/** Real ISO/IEC 18004 scannable SVG QR code generated client-side (zero external requests). */
export function QrMatrix({ value, className = 'size-48' }: { value: string; className?: string }) {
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

function decodeCanvasQr(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });
  return result?.data ?? null;
}

export function QrScreen() {
  const { t, lang } = useI18n();
  const { user, setPendingRef, showToast } = useCustomer();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const initialTab = search.get('tab') === 'scan' ? 'scan' : 'myqr';
  const [tab, setTab] = useState<'scan' | 'myqr'>(initialTab);
  const [copied, setCopied] = useState(false);

  // Real referral profile from backend API
  const [refData, setRefData] = useState<ReferralMeData | null>(null);
  const [refLoading, setRefLoading] = useState(false);
  const [refError, setRefError] = useState('');

  // Camera state
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState(false);
  const [camState, setCamState] = useState<'idle' | 'active' | 'denied' | 'unsupported'>('idle');
  const [showManual, setShowManual] = useState(false);
  const [manualValue, setManualValue] = useState('');

  useEffect(() => {
    if (!user || tab !== 'myqr') return;
    let cancelled = false;
    setRefLoading(true);
    setRefError('');
    api.referralsMe()
      .then(result => {
        if (cancelled) return;
        setRefData(result);
        try {
          localStorage.setItem('oda-referral-agent-state', JSON.stringify({
            applied: result.applied,
            isApproved: Boolean(result.profile?.isApproved),
            code: result.profile?.code ?? '',
          }));
        } catch { /* ignore storage failure */ }
      })
      .catch(cause => {
        if (!cancelled) {
          setRefError(cause instanceof Error ? cause.message : t('ref.loadError'));
        }
      })
      .finally(() => {
        if (!cancelled) setRefLoading(false);
      });
    return () => { cancelled = true; };
  }, [user, tab, t]);

  const profile = refData?.profile ?? null;
  const approvedCode = profile?.isApproved ? profile.code : '';
  const displayName = user?.fullName ?? 'ODA';
  const displayPhone = user?.phone && !user.phone.startsWith('google:') ? user.phone : '';
  const qrUrl = approvedCode ? `https://oda.app/r/${approvedCode}` : '';
  const shareText = approvedCode
    ? (lang === 'en'
      ? `Order food on ODA with my code ${approvedCode}: ${qrUrl}`
      : `Agiza chakula kupitia ODA kwa msimbo wangu ${approvedCode}: ${qrUrl}`)
    : '';
  const shareUrl = shareText ? `https://wa.me/?text=${encodeURIComponent(shareText)}` : '#';

  function switchTab(next: 'scan' | 'myqr') {
    setTab(next);
    setSearch({ tab: next }, { replace: true });
  }

  function applyCode(raw: string) {
    const cleaned = extractReferralCode(raw)
      ?? raw.trim().toUpperCase().replace(/^.*\/R\//i, '').split(/[?#]/)[0]
      ?? '';
    if (!cleaned) {
      showToast(t('qr.invalidCode'));
      return;
    }
    setPendingRef(cleaned);
    showToast(t('qr.codeApplied', { code: cleaned }));
    setShowManual(false);
    setManualValue('');
    navigate(`/jisajili?r=${encodeURIComponent(cleaned)}`);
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

  // Live QR decoding via jsQR (works across Android WebView, Safari, Firefox, Chrome)
  useEffect(() => {
    if (tab !== 'scan' || camState !== 'active') return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (cancelled || !video || !canvas || video.readyState < 2 || !video.videoWidth) return;
      const maxWidth = 640;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const raw = decodeCanvasQr(canvas);
      if (!raw) return;
      const parsed = extractReferralCode(raw);
      if (parsed) {
        cancelled = true;
        streamRef.current?.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        setPendingRef(parsed);
        showToast(t('qr.codeApplied', { code: parsed }));
        navigate(`/jisajili?r=${encodeURIComponent(parsed)}`);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tab, camState, navigate, setPendingRef, showToast, t]);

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
    if (!approvedCode) return;
    try {
      await navigator.clipboard.writeText(approvedCode);
    } catch { /* fallback */ }
    setCopied(true);
    showToast(t('ref.copiedToast', { code: approvedCode }));
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function handleGalleryPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('no-canvas');
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const raw = decodeCanvasQr(canvas);
        const parsed = raw ? extractReferralCode(raw) : null;
        if (parsed) {
          applyCode(parsed);
        } else {
          showToast(t('qr.noCodeInImage'));
        }
      } finally {
        bitmap.close();
      }
    } catch {
      showToast(t('qr.noCodeInImage'));
    }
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
            {!user ? (
              <div className="mx-auto w-full max-w-[320px] space-y-4 rounded-3xl border border-border bg-surface p-6 text-center shadow-lg shadow-text/5">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-secondary/10 text-brand-secondary">
                  <Users size={26} aria-hidden="true" />
                </span>
                <p className="text-sm font-bold text-text">
                  {lang === 'en' ? 'Sign in to view your Referral QR code.' : 'Ingia kwenye akaunti yako kuona QR Code yako ya rufaa.'}
                </p>
                <Link to="/ingia" className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-primary-dark">
                  {t('auth.signIn')}
                </Link>
              </div>
            ) : refLoading ? (
              <Skeleton label={lang === 'en' ? 'Loading…' : 'Inapakia…'} />
            ) : refError ? (
              <div className="mx-auto w-full max-w-[320px] space-y-3 rounded-3xl border border-error/25 bg-surface p-6 text-center shadow-sm">
                <p className="text-sm font-semibold text-error">{refError}</p>
                <button
                  type="button"
                  onClick={() => setTab('myqr')}
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-secondary px-5 text-sm font-bold text-surface"
                >
                  {t('shell.retry')}
                </button>
              </div>
            ) : !approvedCode ? (
              <div className="mx-auto w-full max-w-[320px] space-y-4 rounded-3xl border border-border bg-surface p-6 text-center shadow-lg shadow-text/5">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-secondary/10 text-brand-secondary">
                  <Users size={26} aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <p className="text-base font-extrabold text-text">
                    {refData?.applied
                      ? (lang === 'en' ? 'Agent approval pending' : 'Maombi ya uwakala yanasubiri')
                      : (lang === 'en' ? 'Not a Referral Agent yet' : 'Bado hujawa Wakala wa Rufaa')}
                  </p>
                  <p className="text-xs leading-relaxed text-muted">
                    {refData?.applied
                      ? (lang === 'en' ? 'Once Admin approves your account, your real referral code & scannable QR will appear here.' : 'Admin akishaidhinisha akaunti yako, msimbo wako halisi na QR vitaonekana hapa.')
                      : (lang === 'en' ? 'Apply to become an ODA agent to get your personal referral code and QR.' : 'Omba kuwa Wakala wa ODA upate msimbo wako binafsi na QR Code.')}
                  </p>
                </div>
                <Link to="/wakala" className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-primary-dark">
                  {lang === 'en' ? 'Open Agent Page' : 'Fungua Ukurasa wa Wakala'}
                </Link>
              </div>
            ) : (
              /* Pure white rounded QR card with REAL code from PostgreSQL */
              <div className="mx-auto w-full max-w-[310px] rounded-3xl border border-border bg-surface px-6 py-7 text-center text-text shadow-lg shadow-text/5">
                <div className="mb-4 flex justify-center">
                  <Logo className="h-9 w-auto" />
                </div>
                <div className="mx-auto inline-flex justify-center rounded-2xl border border-border bg-surface p-2">
                  <QrMatrix value={qrUrl} className="size-48" />
                </div>
                <p className="mt-4 text-base font-extrabold text-text">{displayName}</p>
                <span className="mt-1.5 inline-flex rounded-full bg-brand-secondary/10 px-3.5 py-1 text-sm font-extrabold tracking-wider text-brand-secondary">
                  {approvedCode}
                </span>
                {displayPhone && <p className="mt-2 text-xs font-medium text-muted">{displayPhone}</p>}
                <p className="mt-1.5 text-[11px] font-medium text-muted">oda.app/r/{approvedCode}</p>
              </div>
            )}
          </div>

          {approvedCode && (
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
          )}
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
                <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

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
                <input ref={galleryRef} type="file" accept="image/*" onChange={e => void handleGalleryPick(e)} className="sr-only" aria-hidden="true" />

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
          </div>
        </div>
      )}
    </div>
  );
}
