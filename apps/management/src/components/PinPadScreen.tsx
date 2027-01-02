import { ArrowLeft, Delete, Eye, EyeOff, Lock } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useI18n } from '../i18n/LanguageContext';
import { api } from '../lib/api';
import { resolveMediaUrl } from '../lib/image';

function maskPhone(phone?: string): string {
  if (!phone || phone.startsWith('google:')) return '+255 ••• ••• •••';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 9) return `+255 ••• ••• ${digits.slice(-3)}`;
  return phone;
}

export type PinPadScreenProps = {
  userName?: string;
  avatarUrl?: string | null;
  phone?: string;
  hasPin?: boolean;
  onVerified: () => void;
  onPinSet?: () => void;
  onClose: () => void;
};

type Mode = 'unlock' | 'setup' | 'setup-confirm' | 'reset-otp' | 'reset-pin' | 'reset-confirm';

export function PinPadScreen({
  userName = 'ODA',
  avatarUrl,
  phone,
  hasPin: initialHasPin,
  onVerified,
  onPinSet,
  onClose,
}: PinPadScreenProps) {
  const { t } = useI18n();
  const [hasPin, setHasPin] = useState<boolean>(initialHasPin ?? true);
  const [mode, setMode] = useState<Mode>(() => (initialHasPin === false ? 'setup' : 'unlock'));
  const [digits, setDigits] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [firstPin, setFirstPin] = useState('');
  const [otp, setOtp] = useState('');
  const [maskedPhone, setMaskedPhone] = useState(() => maskPhone(phone));
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Check real hasPin status from API on mount if not explicitly supplied.
  useEffect(() => {
    if (initialHasPin !== undefined) return;
    let active = true;
    api.getProfile()
      .then(profile => {
        if (!active) return;
        const exists = Boolean(profile.hasPin ?? profile.hasPayoutPin);
        setHasPin(exists);
        setMaskedPhone(maskPhone(profile.phone));
        if (!exists) setMode('setup');
      })
      .catch(() => { /* keep default unlock mode */ });
    return () => { active = false; };
  }, [initialHasPin]);

  const titleId = useId();
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose, !busy);

  const initials = userName.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || 'O';
  const resolvedAvatar = resolveMediaUrl(avatarUrl, api.apiUrl);

  async function completeFourDigits(pin: string) {
    setError('');
    setInfo('');

    if (mode === 'unlock') {
      setBusy(true);
      try {
        await api.verifyPayoutPin(pin);
        onVerified();
        onClose();
      } catch (cause) {
        setDigits('');
        const msg = cause instanceof Error ? cause.message : t('pin.invalid');
        if (msg.toLowerCase().includes('hujaweka')) {
          setHasPin(false);
          setMode('setup');
          setInfo(t('pin.setupPrompt'));
        } else {
          setError(msg);
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'setup') {
      setFirstPin(pin);
      setDigits('');
      setShowPin(false);
      setMode('setup-confirm');
      return;
    }

    if (mode === 'setup-confirm') {
      if (pin !== firstPin) {
        setDigits('');
        setError(t('pin.mismatch'));
        return;
      }
      setBusy(true);
      try {
        await api.setPayoutPin({ pin });
        setHasPin(true);
        onPinSet?.();
        onVerified();
        onClose();
      } catch (cause) {
        setDigits('');
        setError(cause instanceof Error ? cause.message : t('pin.saveError'));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'reset-pin') {
      setFirstPin(pin);
      setDigits('');
      setShowPin(false);
      setMode('reset-confirm');
      return;
    }

    if (mode === 'reset-confirm') {
      if (pin !== firstPin) {
        setDigits('');
        setError(t('pin.mismatch'));
        return;
      }
      setBusy(true);
      try {
        await api.confirmPinReset({ otp, newPin: pin });
        setHasPin(true);
        onPinSet?.();
        onVerified();
        onClose();
      } catch (cause) {
        setDigits('');
        setError(cause instanceof Error ? cause.message : t('pin.otpOrPinInvalid'));
      } finally {
        setBusy(false);
      }
    }
  }

  function pressDigit(d: string) {
    if (busy || digits.length >= 4) return;
    setError('');
    const next = `${digits}${d}`;
    setDigits(next);
    if (next.length === 4) {
      void completeFourDigits(next);
    }
  }

  function backspace() {
    if (busy || !digits.length) return;
    setDigits(prev => prev.slice(0, -1));
  }

  async function startForgotPin() {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api.requestPinReset();
      setMaskedPhone(res.maskedPhone);
      setOtp('');
      setDigits('');
      setShowPin(false);
      setMode('reset-otp');
      setInfo(t('pin.otpSent', { phone: res.maskedPhone }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('pin.otpSendError'));
    } finally {
      setBusy(false);
    }
  }

  function submitOtpStep(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      setError(t('pin.otpInvalid'));
      return;
    }
    setError('');
    setDigits('');
    setShowPin(false);
    setMode('reset-pin');
  }

  const isSetup = mode === 'setup' || mode === 'setup-confirm';
  const headingPrefix = mode === 'setup' || mode === 'reset-pin'
    ? t('pin.setPrefix')
    : mode === 'setup-confirm' || mode === 'reset-confirm'
      ? t('pin.repeatPrefix')
      : t('pin.enterPrefix');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-text/50 p-0 md:p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={e => e.stopPropagation()}
        className="flex h-full w-full flex-col justify-between bg-surface px-6 pb-8 pt-4 text-text md:h-auto md:max-h-[92vh] md:max-w-md md:overflow-y-auto md:rounded-3xl md:border md:border-border md:shadow-card"
      >
        {/* Top bar */}
        <div className="space-y-4">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.back')}
            className="grid size-11 -ml-2 place-items-center rounded-full text-brand-primary hover:bg-tint"
          >
            <ArrowLeft size={22} aria-hidden="true" />
          </button>

          <div className="space-y-1.5">
            {/* High-contrast brand-accent on white surface (AA compliant) */}
            <h2 id={titleId} className="font-display text-2xl font-extrabold tracking-tight text-brand-primary">
              {headingPrefix}
              <span className="text-brand-accent">PIN</span>
              {t('pin.yourPin')}
            </h2>
            <p className="text-sm text-text-muted">
              {mode === 'reset-otp'
                ? t('pin.subtitleOtp', { phone: maskedPhone })
                : t(isSetup ? 'pin.subtitleSetup' : 'pin.subtitleUnlock', { phone: maskedPhone })}
            </p>
          </div>

          {/* Centered avatar */}
          <div className="flex justify-center pt-1">
            {resolvedAvatar ? (
              <img src={resolvedAvatar} alt={userName} loading="lazy" decoding="async" className="aspect-square size-20 rounded-full border-2 border-brand-gold object-cover shadow-card" />
            ) : (
              <span className="grid size-20 place-items-center rounded-full border-2 border-brand-gold bg-brand-primary font-display text-2xl font-extrabold text-surface shadow-card">
                {initials}
              </span>
            )}
          </div>

          {info && (
            <p role="status" aria-live="polite" className="rounded-xl border border-brand-primary/20 bg-tint px-3 py-2 text-center text-xs font-semibold text-brand-primary">
              {info}
            </p>
          )}
          {error && (
            <p role="alert" aria-live="assertive" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-center text-xs font-semibold text-error">
              {error}
            </p>
          )}
        </div>

        {mode === 'reset-otp' ? (
          <form onSubmit={submitOtpStep} className="my-6 space-y-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              value={otp}
              onChange={e => {
                setError('');
                setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
              }}
              placeholder="000000"
              aria-label={t('pin.otpAria')}
              className="min-h-14 w-full rounded-2xl border-2 border-brand-primary bg-app-bg text-center font-mono text-2xl font-black tracking-[0.45em] text-text placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
            <button
              type="submit"
              disabled={otp.length !== 6}
              className="min-h-12 w-full rounded-full bg-brand-primary text-sm font-bold text-surface hover:bg-brand-green disabled:opacity-45"
            >
              {t('pin.continueNewPin')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void startForgotPin()}
              className="block w-full text-center text-xs font-bold text-brand-primary hover:underline"
            >
              {t('pin.resendOtp')}
            </button>
          </form>
        ) : (
          <div className="mt-5 space-y-5">
            {/* 4 square digit boxes with dual active cue (gold border + tint fill/ring + pulsing cursor) */}
            <div className="flex items-center justify-center gap-3" aria-label={t('pin.digitsAria')}>
              {[0, 1, 2, 3].map(idx => {
                const filled = idx < digits.length;
                const active = idx === digits.length;
                return (
                  <div
                    key={idx}
                    aria-current={active ? 'step' : undefined}
                    className={`grid size-14 place-items-center rounded-2xl border-2 transition-colors ${
                      active
                        ? 'border-brand-gold bg-tint ring-2 ring-brand-primary/20 shadow-card'
                        : filled
                          ? 'border-brand-primary bg-surface'
                          : 'border-border bg-surface'
                    }`}
                  >
                    {filled ? (
                      showPin ? (
                        <span className="font-display text-2xl font-extrabold text-brand-primary">{digits[idx]}</span>
                      ) : (
                        <span className="size-3.5 rounded-full bg-brand-primary" />
                      )
                    ) : active ? (
                      <span className="h-6 w-0.5 animate-pulse rounded-full bg-brand-primary" aria-hidden="true" />
                    ) : null}
                  </div>
                );
              })}
            </div>

            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-text-muted">
              <Lock size={13} className="shrink-0 text-brand-primary" aria-hidden="true" />
              <span>{t('pin.neverShare')}</span>
            </p>

            {/* 3x4 Numeric Keypad (no unwired biometric icon) */}
            <div className="grid grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => (
                <button
                  key={n}
                  type="button"
                  disabled={busy}
                  onClick={() => pressDigit(n)}
                  className="grid min-h-14 place-items-center rounded-2xl bg-app-bg font-display text-2xl font-bold text-brand-primary transition-colors hover:bg-tint active:scale-95"
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowPin(v => !v)}
                aria-pressed={showPin}
                aria-label={t(showPin ? 'common.hideSecret' : 'common.showSecret')}
                className="grid min-h-14 place-items-center rounded-2xl text-brand-primary hover:bg-tint disabled:opacity-40"
              >
                {showPin ? <EyeOff size={22} aria-hidden="true" /> : <Eye size={22} aria-hidden="true" />}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => pressDigit('0')}
                className="grid min-h-14 place-items-center rounded-2xl bg-app-bg font-display text-2xl font-bold text-brand-primary transition-colors hover:bg-tint active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                disabled={busy || !digits.length}
                onClick={backspace}
                aria-label={t('pin.deleteDigit')}
                className="grid min-h-14 place-items-center rounded-2xl text-brand-primary hover:bg-tint disabled:opacity-40"
              >
                <Delete size={24} aria-hidden="true" />
              </button>
            </div>

            {mode === 'unlock' && hasPin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void startForgotPin()}
                className="block w-full pt-1 text-center text-sm font-bold text-brand-primary hover:underline"
              >
                {t('pin.forgot')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
