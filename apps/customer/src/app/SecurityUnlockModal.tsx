import { ArrowLeft, Delete, Eye, EyeOff, Lock } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { api } from '../lib/api';
import { resolveMediaUrl } from '../lib/image';

function maskPhone(phone?: string): string {
  if (!phone || phone.startsWith('google:')) return '+255 ••• ••• •••';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 9) return `+255 ••• ••• ${digits.slice(-3)}`;
  return phone;
}

const SESSION_WINDOW_MS = 5 * 60_000;
const keyFor = (userId?: string) => `oda-wallet-unlock:${userId ?? 'anon'}`;

export function isWalletUnlocked(userId?: string): boolean {
  if (!userId) return false;
  try {
    const raw = sessionStorage.getItem(keyFor(userId));
    if (!raw) return false;
    return Date.now() - Number(raw) < SESSION_WINDOW_MS;
  } catch {
    return false;
  }
}

export function markWalletUnlocked(userId?: string): void {
  if (!userId) return;
  try {
    sessionStorage.setItem(keyFor(userId), String(Date.now()));
  } catch {
    /* ignore storage errors */
  }
}

type Mode = 'unlock' | 'setup' | 'setup-confirm' | 'reset-otp' | 'reset-pin' | 'reset-confirm';

export function SecurityUnlockModal({
  onVerified,
  onClose,
}: {
  title?: string;
  subtitle?: string;
  onVerified: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [userName, setUserName] = useState('ODA');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [maskedPhone, setMaskedPhone] = useState('+255 ••• ••• •••');
  const [hasPin, setHasPin] = useState(true);
  const [mode, setMode] = useState<Mode>('unlock');
  const [digits, setDigits] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [firstPin, setFirstPin] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.getProfile()
      .then(profile => {
        if (!active) return;
        setUserName(profile.fullName);
        if (profile.avatarUrl) setAvatarUrl(resolveMediaUrl(profile.avatarUrl, api.apiUrl));
        setMaskedPhone(maskPhone(profile.phone));
        const exists = Boolean(profile.hasPin ?? profile.hasPayoutPin);
        setHasPin(exists);
        if (!exists) setMode('setup');
      })
      .catch(() => { /* keep default unlock mode */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const initials = userName.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || 'O';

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-text/50 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={e => e.stopPropagation()}
        className="flex h-full w-full flex-col justify-between bg-surface px-6 pb-8 pt-4 text-text sm:h-auto sm:max-h-[92vh] sm:max-w-[400px] sm:overflow-y-auto sm:rounded-3xl sm:border sm:border-border sm:shadow-2xl"
      >
        <div className="space-y-4">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('shell.back')}
            className="grid size-11 -ml-2 place-items-center rounded-full text-brand-secondary hover:bg-background"
          >
            <ArrowLeft size={22} aria-hidden="true" />
          </button>

          <div className="space-y-1.5">
            {/* High-contrast brand-primary (Burnt Orange) on white surface */}
            <h2 className="text-2xl font-extrabold tracking-tight text-brand-secondary">
              {headingPrefix}
              <span className="text-brand-primary">PIN</span>
              {t('pin.yourPin')}
            </h2>
            <p className="text-sm text-muted">
              {mode === 'reset-otp'
                ? t('pin.subtitleOtp', { phone: maskedPhone })
                : t(isSetup ? 'pin.subtitleSetup' : 'pin.subtitleUnlock', { phone: maskedPhone })}
            </p>
          </div>

          <div className="flex justify-center pt-1">
            {avatarUrl ? (
              <img src={avatarUrl} alt={userName} loading="lazy" decoding="async" className="aspect-square size-20 rounded-full object-cover ring-2 ring-warning shadow-md" />
            ) : (
              <span className="grid size-20 place-items-center rounded-full bg-brand-secondary text-2xl font-extrabold text-surface ring-2 ring-warning shadow-md">
                {initials}
              </span>
            )}
          </div>

          {info && (
            <p role="status" className="rounded-xl border border-brand-secondary/20 bg-brand-secondary/5 px-3 py-2 text-center text-xs font-semibold text-brand-secondary">
              {info}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-center text-xs font-semibold text-error">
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
              className="min-h-14 w-full rounded-2xl border-2 border-brand-secondary bg-background text-center font-mono text-2xl font-black tracking-[0.45em] text-text placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-brand-secondary/25"
            />
            <button
              type="submit"
              disabled={otp.length !== 6}
              className="min-h-12 w-full rounded-full bg-brand-secondary text-sm font-bold text-surface disabled:opacity-45"
            >
              {t('pin.continueNewPin')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void startForgotPin()}
              className="block w-full text-center text-xs font-bold text-brand-secondary hover:underline"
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
                        ? 'border-warning bg-brand-secondary/5 ring-2 ring-brand-secondary/20 shadow-sm'
                        : filled
                          ? 'border-brand-secondary bg-surface'
                          : 'border-border bg-surface'
                    }`}
                  >
                    {filled ? (
                      showPin ? (
                        <span className="text-2xl font-extrabold text-brand-secondary">{digits[idx]}</span>
                      ) : (
                        <span className="size-3.5 rounded-full bg-brand-secondary" />
                      )
                    ) : active ? (
                      <span className="h-6 w-0.5 animate-pulse rounded-full bg-brand-secondary" aria-hidden="true" />
                    ) : null}
                  </div>
                );
              })}
            </div>

            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted">
              <Lock size={13} className="shrink-0 text-brand-secondary" aria-hidden="true" />
              <span>{t('pin.neverShare')}</span>
            </p>

            <div className="grid grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(n => (
                <button
                  key={n}
                  type="button"
                  disabled={busy}
                  onClick={() => pressDigit(n)}
                  className="grid min-h-14 place-items-center rounded-2xl bg-background text-2xl font-bold text-brand-secondary transition-colors hover:bg-border/60 active:scale-95"
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowPin(v => !v)}
                aria-pressed={showPin}
                aria-label={t(showPin ? 'shell.hideSecret' : 'shell.showSecret')}
                className="grid min-h-14 place-items-center rounded-2xl text-brand-secondary hover:bg-background disabled:opacity-40"
              >
                {showPin ? <EyeOff size={22} aria-hidden="true" /> : <Eye size={22} aria-hidden="true" />}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => pressDigit('0')}
                className="grid min-h-14 place-items-center rounded-2xl bg-background text-2xl font-bold text-brand-secondary transition-colors hover:bg-border/60 active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                disabled={busy || !digits.length}
                onClick={backspace}
                aria-label={t('pin.deleteDigit')}
                className="grid min-h-14 place-items-center rounded-2xl text-brand-secondary hover:bg-background disabled:opacity-40"
              >
                <Delete size={24} aria-hidden="true" />
              </button>
            </div>

            {mode === 'unlock' && hasPin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void startForgotPin()}
                className="block w-full pt-1 text-center text-sm font-bold text-brand-secondary hover:underline"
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
