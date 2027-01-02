import { ArrowLeft, Banknote, Check, ChevronRight, Lock, MapPin, MessageCircle, QrCode, ShieldCheck, Smartphone, Tag, X } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { useI18n } from '../i18n/LanguageContext';
import { api } from '../lib/api';
import { googleClientId, loadGoogleGsi } from '../lib/google';
import type { PaymentMethod } from '../lib/constants';
import { mobileNetworks, useCustomer, type MobileNetwork } from './state';
import { ErrorMessage, field, Logo, PasswordInput, primary, secondary, teal } from './ui';
import { ReferralQrScannerModal } from './ReferralQrScannerModal';

const otpFlowKey = 'oda-otp-flow';
type OtpFlow = { phone: string; referralCode?: string; next?: string; resendInSeconds: number; requestedAt: number };

function readOtpFlow(): OtpFlow | null {
  try {
    const raw = sessionStorage.getItem(otpFlowKey);
    return raw ? JSON.parse(raw) as OtpFlow : null;
  } catch { return null; }
}
function saveOtpFlow(flow: OtpFlow | null) {
  try {
    if (flow) sessionStorage.setItem(otpFlowKey, JSON.stringify(flow));
    else sessionStorage.removeItem(otpFlowKey);
  } catch { /* storage unavailable */ }
}

function toTzPhone(raw: string) {
  const digits = raw.replace(/\D/g, '').replace(/^255/, '').replace(/^0/, '');
  return /^[1-9][0-9]{8}$/.test(digits) ? `+255${digits}` : null;
}

function TopBack({ to, label = 'Rudi' }: { to: string; label?: string }) {
  return <div className="flex items-center justify-between pt-2">
    <Link to={to} aria-label={label} className="grid size-11 -ml-2 place-items-center rounded-full text-text hover:bg-surface">
      <ArrowLeft size={22} />
    </Link>
  </div>;
}

export function ReferralCapture() {
  const { code = '' } = useParams();
  const { setPendingRef } = useCustomer();
  const clean = code.trim().toUpperCase();
  useEffect(() => {
    if (clean) setPendingRef(clean);
  }, [clean, setPendingRef]);
  return <Navigate to={clean ? `/ingia?r=${encodeURIComponent(clean)}` : '/ingia'} replace />;
}

function SocialAuthSection({
  referralCode,
  next,
  onError,
}: {
  referralCode?: string;
  next?: string | null;
  onError: (msg: string) => void;
}) {
  const { t } = useI18n();
  const { acceptUser, setPendingRef } = useCustomer();
  const navigate = useNavigate();
  const [googleLoading, setGoogleLoading] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const refCodeLatest = useRef(referralCode ?? '');
  refCodeLatest.current = referralCode ?? '';

  useEffect(() => {
    if (Capacitor.getPlatform() === 'android' || !googleClientId || !googleBtnRef.current) return;
    let active = true;
    loadGoogleGsi().then(gsi => {
      if (!active || !googleBtnRef.current) return;
      gsi.initialize({
        client_id: googleClientId,
        callback: async response => {
          if (!response.credential) {
            onError(t('auth.googleError'));
            return;
          }
          onError('');
          setGoogleLoading(true);
          try {
            const cleanRef = refCodeLatest.current.trim().toUpperCase();
            const result = await api.googleAuth({
              idToken: response.credential,
              referralCode: cleanRef || undefined,
            });
            acceptUser(result.user);
            setPendingRef('');
            if (result.isNewUser) {
              navigate('/malipo-kwanza', { replace: true, state: { onboarding: true, next: next ?? undefined } });
            } else {
              navigate(next === 'checkout' ? '/kikapu/malipo' : '/wasifu', { replace: true });
            }
          } catch (cause) {
            onError(cause instanceof Error ? cause.message : t('auth.googleFailed'));
          } finally {
            setGoogleLoading(false);
          }
        },
        cancel_on_tap_outside: true,
      });
      googleBtnRef.current.innerHTML = '';
      gsi.renderButton(googleBtnRef.current, { type: 'icon', shape: 'circle', size: 'large', theme: 'outline' });
    }).catch(() => {
      onError(t('auth.googleLoadError'));
    });
    return () => { active = false; };
  }, [acceptUser, navigate, next, onError, setPendingRef, t]);

  async function handleGoogleFallback() {
    onError('');
    if (!googleClientId) {
      onError(t('auth.googleNotConfigured'));
      return;
    }
    setGoogleLoading(true);
    try {
      if (Capacitor.getPlatform() === 'android') {
        if (!Capacitor.isPluginAvailable('SocialLogin')) {
          throw new Error('Tafadhali sasisha (install toleo jipya la) APK ya ODA ili kutumia kuingia kwa Google.');
        }
        const { SocialLogin } = await import('@capgo/capacitor-social-login');
        await SocialLogin.initialize({ google: { webClientId: googleClientId } });
        const { result } = await SocialLogin.login({ provider: 'google', options: {} });
        if (result.responseType !== 'online' || !result.idToken) {
          throw new Error(t('auth.googleError'));
        }
        const cleanRef = refCodeLatest.current.trim().toUpperCase();
        const auth = await api.googleAuth({
          idToken: result.idToken,
          referralCode: cleanRef || undefined,
        });
        acceptUser(auth.user);
        setPendingRef('');
        if (auth.isNewUser) {
          navigate('/malipo-kwanza', { replace: true, state: { onboarding: true, next: next ?? undefined } });
        } else {
          navigate(next === 'checkout' ? '/kikapu/malipo' : '/wasifu', { replace: true });
        }
        return;
      }
      const gsi = await loadGoogleGsi();
      gsi.prompt();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : t('auth.googleFailed'));
    } finally {
      setGoogleLoading(false);
    }
  }

  return <>
    <div className="flex items-center gap-3 py-1 text-xs font-semibold text-muted" role="separator">
      <span className="h-px flex-1 bg-border" />
      <span>{t('shell.or')}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
    <div className="flex items-center justify-center gap-4">
      <div className="relative size-14 shrink-0">
        {googleClientId && Capacitor.getPlatform() !== 'android' ? (
          <div
            ref={googleBtnRef}
            className="grid size-14 place-items-center overflow-hidden rounded-full"
          />
        ) : (
          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void handleGoogleFallback()}
            aria-label={t('auth.googleSignIn')}
            title={t('auth.googleSignIn')}
            className="grid size-14 place-items-center rounded-full border border-border bg-surface shadow-sm transition-colors hover:bg-background disabled:cursor-wait disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
            </svg>
          </button>
        )}
      </div>
      <button
        type="button"
        disabled
        aria-disabled="true"
        aria-label={t('auth.fbComingSoon')}
        title={t('auth.comingSoon')}
        className="grid size-14 shrink-0 cursor-not-allowed place-items-center rounded-full border border-border bg-surface shadow-sm opacity-85"
      >
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
          <path fill="#1877F2" d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      </button>
    </div>
  </>;
}

export function PhoneStep() {
  const { t } = useI18n();
  const { pendingRef, setPendingRef } = useCustomer();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryRef = (search.get('r') ?? '').trim().toUpperCase();
  const initialRef = queryRef || pendingRef;
  const next = search.get('next') ?? undefined;
  const [phoneInput, setPhoneInput] = useState('');
  const [showRef, setShowRef] = useState(Boolean(initialRef));
  const [refCode, setRefCode] = useState(initialRef);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (queryRef) {
      setPendingRef(queryRef);
      setRefCode(queryRef);
      setShowRef(true);
    }
  }, [queryRef, setPendingRef]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const phone = toTzPhone(phoneInput);
    if (!phone) {
      setError(t('auth.phoneInvalid'));
      return;
    }
    const cleanRef = showRef ? refCode.trim().toUpperCase() : '';
    if (cleanRef) setPendingRef(cleanRef);
    setLoading(true);
    try {
      const result = await api.requestOtp(phone);
      saveOtpFlow({
        phone,
        referralCode: cleanRef || undefined,
        next,
        resendInSeconds: result.resendInSeconds || 30,
        requestedAt: Date.now(),
      });
      navigate('/otp', { replace: false });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('auth.sendCodeFailed'));
    } finally {
      setLoading(false);
    }
  }

  return <div className="flex min-h-screen flex-col bg-surface px-5 pb-8 pt-2">
    <TopBack to="/" label={t('error.goHome')} />
    <div className="flex flex-1 flex-col pt-4">
      <div className="mb-6 flex justify-center">
        <Logo className="h-10 w-auto" />
      </div>
      <h1 className="text-3xl font-extrabold tracking-tight text-text">{t('auth.enterPhoneTitle')}</h1>
      <p className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-muted">
        <MessageCircle size={18} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
        <span>{t('auth.enterPhoneSubtitle')}</span>
      </p>

      <form id="phone-step-form" onSubmit={submit} className="mt-7 space-y-4" aria-busy={loading}>
        <label className="block space-y-1.5">
          <span className="sr-only">{t('auth.phoneAria')}</span>
          <span className="flex min-h-14 items-center gap-2">
            <span className="flex h-14 shrink-0 items-center gap-1.5 rounded-2xl bg-background px-3.5 text-base font-extrabold text-text">
              <span aria-hidden="true">🇹🇿</span>+255
            </span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              autoFocus
              required
              placeholder={t('auth.phonePlaceholder')}
              maxLength={16}
              value={phoneInput}
              onChange={event => { setPhoneInput(event.target.value); if (error) setError(''); }}
              className="h-14 min-w-0 flex-1 rounded-2xl bg-background px-4 text-lg font-semibold text-text placeholder:text-muted focus:outline focus:outline-2 focus:outline-brand-secondary"
            />
          </span>
        </label>

        {!showRef ? (
          <button
            type="button"
            onClick={() => setShowRef(true)}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand-secondary"
          >
            <Tag size={16} aria-hidden="true" />
            {t('auth.haveRefCode')}
          </button>
        ) : (
          <label className="block space-y-1.5">
            <span className="flex items-center justify-between text-sm font-bold text-text">
              <span>{t('auth.refCodeLabel')}</span>
              <button
                type="button"
                onClick={() => { setShowRef(false); setRefCode(''); setPendingRef(''); }}
                className="text-xs font-semibold text-muted underline"
              >
                {t('cart.remove')}
              </button>
            </span>
            <input
              type="text"
              name="referralCode"
              value={refCode}
              onChange={event => setRefCode(event.target.value.toUpperCase())}
              placeholder={t('auth.refCodePlaceholder')}
              maxLength={40}
              className={`${field} min-h-12 rounded-2xl bg-background font-bold uppercase tracking-wide`}
            />
          </label>
        )}

        {error && <ErrorMessage text={error} />}
      </form>

      <div className="mt-4">
        <Link
          to={`/jisajili?mode=login${next ? `&next=${encodeURIComponent(next)}` : ''}`}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-secondary underline underline-offset-2"
        >
          <Lock size={15} aria-hidden="true" />
          {t('auth.loginWithPassword')}
        </Link>
      </div>
    </div>

    <div className="space-y-3 pt-6">
      <button
        type="submit"
        form="phone-step-form"
        disabled={loading}
        className={`${primary} min-h-14 w-full rounded-full text-base`}
      >
        {t(loading ? 'auth.sendingCode' : 'auth.continue')}
      </button>
      <SocialAuthSection referralCode={showRef ? refCode : undefined} next={next} onError={setError} />
      <p className="text-center text-xs text-muted">
        {t('auth.terms')}
      </p>
    </div>
  </div>;
}

export function OtpStep() {
  const { t } = useI18n();
  const { acceptUser, setPendingRef } = useCustomer();
  const navigate = useNavigate();
  const [flow, setFlow] = useState<OtpFlow | null>(() => readOtpFlow());
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState('');
  const [remaining, setRemaining] = useState(() => {
    const current = readOtpFlow();
    if (!current) return 30;
    const elapsed = Math.floor((Date.now() - current.requestedAt) / 1000);
    return Math.max(0, current.resendInSeconds - elapsed);
  });
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!flow) navigate('/ingia', { replace: true });
  }, [flow, navigate]);

  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [remaining]);

  useEffect(() => {
    inputs.current[0]?.focus();
  }, []);

  if (!flow) return null;

  async function submitCode(code: string) {
    if (!flow || code.length !== 6 || loading) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const result = await api.verifyOtp({
        phone: flow.phone,
        code,
        referralCode: flow.referralCode,
      });
      acceptUser(result.user);
      setPendingRef('');
      saveOtpFlow(null);
      navigate('/malipo-kwanza', { replace: true, state: { onboarding: true, next: flow.next } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('auth.otpInvalid'));
      setDigits(['', '', '', '', '', '']);
      inputs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  }

  function handleChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }
    const next = [...digits];
    let cursor = index;
    for (const ch of cleaned) {
      if (cursor > 5) break;
      next[cursor] = ch;
      cursor += 1;
    }
    setDigits(next);
    setError('');
    if (cursor < 6) {
      inputs.current[cursor]?.focus();
    } else {
      inputs.current[5]?.blur();
      void submitCode(next.join(''));
    }
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    const next = Array.from({ length: 6 }, (_, index) => pasted[index] ?? '');
    setDigits(next);
    setError('');
    if (pasted.length === 6) {
      inputs.current[5]?.blur();
      void submitCode(pasted);
    } else {
      inputs.current[pasted.length]?.focus();
    }
  }

  async function resend() {
    if (!flow || remaining > 0 || resending) return;
    setError('');
    setNotice('');
    setResending(true);
    try {
      const result = await api.requestOtp(flow.phone);
      const updated: OtpFlow = { ...flow, resendInSeconds: result.resendInSeconds || 30, requestedAt: Date.now() };
      saveOtpFlow(updated);
      setFlow(updated);
      setRemaining(updated.resendInSeconds);
      setNotice(t('auth.otpResent'));
      setDigits(['', '', '', '', '', '']);
      inputs.current[0]?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('auth.otpResendFailed'));
    } finally {
      setResending(false);
    }
  }

  return <div className="flex min-h-screen flex-col bg-surface px-5 pb-8 pt-2">
    <TopBack to="/ingia" label={t('auth.changeNumber')} />
    <div className="flex flex-1 flex-col pt-4">
      <h1 className="text-3xl font-extrabold tracking-tight text-text">{t('auth.otpTitle')}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        {t('auth.otpSentTo')} <strong className="text-text">WhatsApp</strong>{' '}
        <span className="block font-bold text-text">{flow.phone}</span>
      </p>

      <div className="mt-7 grid grid-cols-6 gap-2" role="group" aria-label={t('auth.otpGroupAria')}>
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={el => { inputs.current[index] = el; }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            value={digit}
            disabled={loading}
            aria-label={t('auth.otpDigitAria', { n: index + 1 })}
            onChange={event => handleChange(index, event.target.value)}
            onKeyDown={event => handleKeyDown(index, event)}
            onPaste={handlePaste}
            className={`h-16 w-full rounded-2xl border-2 text-center text-2xl font-black text-text transition-colors focus:border-brand-secondary focus:bg-surface focus:outline-none ${digit ? 'border-brand-secondary bg-surface' : 'border-transparent bg-background'}`}
          />
        ))}
      </div>

      <div className="mt-6 space-y-3">
        {error && <ErrorMessage text={error} />}
        {notice && <p role="status" className="rounded-xl bg-success/10 px-3 py-2 text-sm font-semibold text-brand-leaf">{notice}</p>}
        <div className="text-sm text-muted">
          {remaining > 0 ? (
            <p>{t('auth.otpResendIn')} <strong className="text-text">{remaining}s</strong></p>
          ) : (
            <button
              type="button"
              onClick={resend}
              disabled={resending}
              className="min-h-11 font-bold text-brand-secondary underline underline-offset-2 disabled:text-muted"
            >
              {t(resending ? 'auth.otpResending' : 'auth.otpResend')}
            </button>
          )}
        </div>
        <div>
          <Link
            to={`/jisajili?mode=login${flow.next ? `&next=${encodeURIComponent(flow.next)}` : ''}`}
            className="inline-flex min-h-11 items-center text-sm font-bold text-brand-secondary"
          >
            {t('auth.otpTryOther')}
          </Link>
        </div>
      </div>
    </div>

    <div className="pt-6">
      <button
        type="button"
        disabled={loading || digits.join('').length !== 6}
        onClick={() => void submitCode(digits.join(''))}
        className={`${primary} min-h-14 w-full rounded-full text-base`}
      >
        {t(loading ? 'auth.otpVerifying' : 'auth.otpVerify')}
      </button>
    </div>
  </div>;
}

export function PaymentPrefStep() {
  const { t } = useI18n();
  const { user, paymentPref, setPaymentPref, paymentDetails, savePaymentDetails, showToast } = useCustomer();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = location.state as { onboarding?: boolean } | null;
  const isEditing = Boolean(user) && !navState?.onboarding;
  const [selected, setSelected] = useState<PaymentMethod>(isEditing ? paymentDetails.method : paymentPref);
  const [network, setNetwork] = useState<MobileNetwork>(paymentDetails.network);
  const [phoneInput, setPhoneInput] = useState(() => {
    const initial = paymentDetails.phone || (user?.phone?.startsWith('+255') ? user.phone : '');
    return initial.replace(/^\+?255/, '').replace(/^0/, '');
  });
  const [error, setError] = useState('');

  const options: { id: PaymentMethod; title: string; subtitle: string; icon: typeof Smartphone }[] = [
    { id: 'mobile', title: t('auth.payMobileTitle'), subtitle: t('auth.payMobileSub'), icon: Smartphone },
    { id: 'cash', title: t('auth.payCashTitle'), subtitle: t('auth.payCashSub'), icon: Banknote },
  ];

  function proceed(save: boolean) {
    if (save) setPaymentPref(selected);
    navigate('/ruhusa', { replace: false });
  }

  function handleSave() {
    setError('');
    if (selected === 'mobile') {
      const normalized = toTzPhone(phoneInput);
      if (!normalized) {
        setError(t('auth.payPhoneInvalid'));
        return;
      }
      savePaymentDetails({ method: 'mobile', network, phone: normalized });
    } else {
      savePaymentDetails({ method: 'cash', network, phone: paymentDetails.phone });
    }
    showToast(t('auth.paySaved'));
    navigate('/wasifu', { replace: true });
  }

  return <div className="flex min-h-screen flex-col bg-surface px-5 pb-8 pt-2">
    <TopBack to={isEditing ? '/wasifu' : '/otp'} label={t(isEditing ? 'ref.backToProfile' : 'shell.back')} />
    <div className="flex flex-1 flex-col pt-4">
      <h1 className="text-3xl font-extrabold tracking-tight text-text">{t(isEditing ? 'auth.payMethodEditTitle' : 'auth.payMethodTitle')}</h1>
      <p className="mt-2 text-sm text-muted">
        {t(isEditing ? 'auth.payMethodEditSub' : 'auth.payMethodSub')}
      </p>

      <div className="mt-6 divide-y divide-border" role="radiogroup" aria-label={t('auth.payMethodSub')}>
        {options.map(({ id, title, subtitle, icon: Icon }) => {
          const active = selected === id;
          return <div key={id} className="py-2">
            <button
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => { setSelected(id); setError(''); }}
              className="flex min-h-[72px] w-full items-center gap-3.5 py-2 text-left"
            >
              <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${active ? 'bg-brand-secondary text-surface' : 'bg-background text-brand-secondary'}`}>
                <Icon size={21} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-text">{title}</span>
                <span className="block text-sm text-muted">{subtitle}</span>
              </span>
              <span className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${active ? 'border-brand-secondary bg-brand-secondary text-surface' : 'border-border'}`}>
                {active && <Check size={14} strokeWidth={3} aria-hidden="true" />}
              </span>
            </button>
            {isEditing && id === 'mobile' && active && (
              <div className="mb-3 ml-14 space-y-3 rounded-2xl bg-background p-3.5">
                <div className="space-y-1.5">
                  <span className="block text-xs font-bold uppercase tracking-wide text-muted">{t('auth.networkLabel')}</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t('auth.networkLabel')}>
                    {mobileNetworks.map(item => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={network === item}
                        onClick={() => setNetwork(item)}
                        className={`min-h-10 rounded-full px-3 text-xs font-bold transition-colors ${network === item ? 'bg-brand-secondary text-surface' : 'border border-border bg-surface text-text'}`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-bold uppercase tracking-wide text-muted">{t('auth.payPhoneLabel')}</span>
                  <span className="flex min-h-12 items-center gap-2">
                    <span className="flex h-12 shrink-0 items-center gap-1 rounded-xl border border-border bg-surface px-2.5 text-sm font-extrabold text-text">
                      <span aria-hidden="true">🇹🇿</span>+255
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phoneInput}
                      onChange={event => { setPhoneInput(event.target.value); if (error) setError(''); }}
                      placeholder={t('auth.phonePlaceholder')}
                      maxLength={16}
                      className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-base font-semibold text-text placeholder:text-muted focus:border-brand-secondary focus:outline-none"
                    />
                  </span>
                </label>
                {error && <ErrorMessage text={error} />}
              </div>
            )}
          </div>;
        })}
      </div>
    </div>

    <div className="space-y-2.5 pt-6">
      {isEditing ? (
        <button type="button" onClick={handleSave} className={`${primary} min-h-14 w-full rounded-full text-base`}>
          {t('auth.save')}
        </button>
      ) : (
        <>
          <button type="button" onClick={() => proceed(true)} className={`${primary} min-h-14 w-full rounded-full text-base`}>
            {t('auth.continue')}
          </button>
          <button type="button" onClick={() => proceed(false)} className="min-h-12 w-full rounded-full bg-background text-sm font-bold text-text hover:bg-border/60">
            {t('auth.setLater')}
          </button>
        </>
      )}
    </div>
  </div>;
}

export function PermissionsStep() {
  const { t } = useI18n();
  const { permissions, setPermissions, locate } = useCustomer();
  const navigate = useNavigate();
  const [managing, setManaging] = useState(false);
  const [loc, setLoc] = useState(permissions.location);
  const [wa, setWa] = useState(permissions.whatsapp);

  function finish(next: { location: boolean; whatsapp: boolean }) {
    setPermissions(next);
    if (next.location) locate();
    navigate('/', { replace: true });
  }

  return <div className="flex min-h-screen flex-col bg-surface px-5 pb-8 pt-2">
    <div className="flex justify-end pt-2">
      <button type="button" onClick={() => navigate('/', { replace: true })} aria-label={t('shell.close')} className="grid size-11 place-items-center rounded-full text-text hover:bg-background">
        <X size={22} />
      </button>
    </div>

    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <div className="mb-6 grid size-20 place-items-center rounded-3xl bg-success/10 text-brand-leaf">
        <ShieldCheck size={44} strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h1 className="text-3xl font-extrabold tracking-tight text-text">{t('auth.permsTitle')}</h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
        {t('auth.permsBody')}
      </p>

      <div className="mt-6 w-full space-y-2.5 text-left">
        <div className="flex items-start gap-3 rounded-2xl bg-background p-3.5">
          <MapPin size={20} className="mt-0.5 shrink-0 text-brand-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-text">{t('auth.permLocTitle')}</p>
            <p className="text-xs text-muted">{t('auth.permLocSub')}</p>
          </div>
          {managing && (
            <button
              type="button"
              role="switch"
              aria-checked={loc}
              aria-label={t('auth.permLocAria')}
              onClick={() => setLoc(!loc)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${loc ? 'bg-brand-secondary' : 'bg-border'}`}
            >
              <span className={`absolute top-1 size-5 rounded-full bg-surface transition-transform ${loc ? 'left-6' : 'left-1'}`} />
            </button>
          )}
        </div>
        <div className="flex items-start gap-3 rounded-2xl bg-background p-3.5">
          <MessageCircle size={20} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-text">{t('auth.permWaTitle')}</p>
            <p className="text-xs text-muted">{t('auth.permWaSub')}</p>
          </div>
          {managing && (
            <button
              type="button"
              role="switch"
              aria-checked={wa}
              aria-label={t('auth.permWaAria')}
              onClick={() => setWa(!wa)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${wa ? 'bg-brand-secondary' : 'bg-border'}`}
            >
              <span className={`absolute top-1 size-5 rounded-full bg-surface transition-transform ${wa ? 'left-6' : 'left-1'}`} />
            </button>
          )}
        </div>
      </div>

      <p className="mt-5 max-w-sm text-xs leading-relaxed text-muted">
        {t('auth.permsNote')}
      </p>
    </div>

    <div className="space-y-2.5 pt-6">
      {managing ? (
        <button type="button" onClick={() => finish({ location: loc, whatsapp: wa })} className={`${teal} min-h-14 w-full rounded-full text-base`}>
          {t('auth.savePerms')}
        </button>
      ) : (
        <>
          <button type="button" onClick={() => finish({ location: true, whatsapp: true })} className={`${teal} min-h-14 w-full rounded-full text-base`}>
            {t('auth.allowAll')}
          </button>
          <button type="button" onClick={() => finish({ location: false, whatsapp: false })} className="min-h-12 w-full rounded-full text-sm font-bold text-brand-secondary hover:bg-background">
            {t('auth.essentialOnly')}
          </button>
          <button type="button" onClick={() => setManaging(true)} className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-full text-sm font-bold text-brand-secondary hover:bg-background">
            {t('auth.managePerms')} <ChevronRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  </div>;
}

export function PasswordAuth() {
  const { t } = useI18n();
  const { acceptUser, pendingRef, setPendingRef, showToast } = useCustomer();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const isLogin = search.get('mode') === 'login';
  const queryRef = (search.get('r') ?? '').trim().toUpperCase();
  const next = search.get('next');
  const [refCode, setRefCode] = useState(queryRef || pendingRef);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (queryRef) {
      setPendingRef(queryRef);
      setRefCode(queryRef);
    }
  }, [queryRef, setPendingRef]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? '').trim();
    const password = String(data.get('password') ?? '');
    setLoading(true);
    try {
      if (isLogin) {
        const identifierRaw = value('identifier');
        const identifier = identifierRaw.includes('@') ? identifierRaw : (toTzPhone(identifierRaw) ?? identifierRaw);
        const profile = await api.login({ identifier, password });
        acceptUser(profile);
        navigate(next === 'checkout' ? '/kikapu/malipo' : '/wasifu', { replace: true });
      } else {
        const phone = toTzPhone(value('phone'));
        if (!phone) {
          setError(t('auth.phoneInvalid'));
          setLoading(false);
          return;
        }
        const profile = await api.register({
          fullName: value('fullName'),
          phone,
          email: value('email') || undefined,
          password,
          referralCode: refCode.trim().toUpperCase() || undefined,
        });
        acceptUser(profile);
        setPendingRef('');
        navigate('/malipo-kwanza', { replace: true, state: { onboarding: true } });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }

  return <div className="flex min-h-screen flex-col bg-surface px-5 pb-8 pt-2">
    <TopBack to="/ingia" label={t('auth.backToOtp')} />
    <div className="flex flex-1 flex-col pt-3">
      <div className="mb-4 flex justify-center"><Logo className="h-10 w-auto" /></div>
      <h1 className="text-center text-2xl font-extrabold tracking-tight text-text">
        {t(isLogin ? 'auth.loginWithPassword' : 'auth.createAccountTitle')}
      </h1>
      <p className="mt-1 text-center text-sm text-muted">
        {t(isLogin ? 'auth.loginPassSub' : 'auth.registerSub')}
      </p>

      <form onSubmit={submit} className="mt-6 space-y-3" aria-busy={loading}>
        {isLogin ? (
          <label className="block space-y-1.5 text-sm font-bold">
            <span>{t('auth.identifierLabel')}</span>
            <input name="identifier" autoComplete="username" required placeholder="+255707085680" maxLength={254} className={`${field} min-h-14 rounded-2xl bg-background`} />
          </label>
        ) : (
          <>
            <label className="block space-y-1.5 text-sm font-bold">
              <span>{t('auth.fullNameLabel')}</span>
              <input name="fullName" autoComplete="name" required minLength={2} maxLength={120} className={`${field} min-h-14 rounded-2xl bg-background`} />
            </label>
            <label className="block space-y-1.5 text-sm font-bold">
              <span>{t('auth.phoneLabel')}</span>
              <span className="flex min-h-14 items-center gap-2">
                <span className="flex h-14 shrink-0 items-center gap-1.5 rounded-2xl bg-background px-3 text-base font-extrabold">
                  <span aria-hidden="true">🇹🇿</span>+255
                </span>
                <input name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={t('auth.phonePlaceholder')} maxLength={16} className="h-14 min-w-0 flex-1 rounded-2xl bg-background px-3 text-lg font-semibold placeholder:text-muted focus:outline focus:outline-2 focus:outline-brand-secondary" />
              </span>
            </label>
            <label className="block space-y-1.5 text-sm font-bold">
              <span>{t('auth.emailOptionalLabel')}</span>
              <input name="email" type="email" autoComplete="email" maxLength={254} className={`${field} min-h-14 rounded-2xl bg-background`} />
            </label>
          </>
        )}

        <label className="block space-y-1.5 text-sm font-bold">
          <span>{t('auth.passwordLabel')}</span>
          <PasswordInput name="password" autoComplete={isLogin ? 'current-password' : 'new-password'} required minLength={isLogin ? 1 : 8} maxLength={72} className={`${field} min-h-14 rounded-2xl bg-background`} />
        </label>

        {!isLogin && (
          <>
            <p className="text-xs text-muted">{t('auth.passwordHint')}</p>
            <div className="space-y-1.5">
              <label htmlFor="register-referral-code" className="block text-sm font-bold text-text">
                {t('auth.refOptionalLabel')}
              </label>
              <div className="flex min-h-14 items-center gap-2">
                <input
                  id="register-referral-code"
                  name="referralCode"
                  value={refCode}
                  onChange={event => setRefCode(event.target.value.toUpperCase())}
                  placeholder={t('auth.refCodePlaceholder')}
                  maxLength={40}
                  className={`${field} min-h-14 min-w-0 flex-1 rounded-2xl bg-background uppercase`}
                />
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  aria-label={t('auth.scanRefQr')}
                  className="inline-flex h-14 shrink-0 items-center gap-1.5 rounded-2xl border border-border bg-background px-3.5 text-sm font-bold text-brand-secondary transition-colors hover:bg-border/50"
                >
                  <QrCode size={18} aria-hidden="true" />
                  <span>{t('auth.scanQrShort')}</span>
                </button>
              </div>
            </div>
          </>
        )}

        {error && <ErrorMessage text={error} />}

        <button type="submit" disabled={loading} className={`${primary} mt-2 min-h-14 w-full rounded-full text-base`}>
          {loading ? t('auth.pleaseWait') : t(isLogin ? 'auth.signIn' : 'auth.signUp')}
        </button>
      </form>
      {!isLogin && (
        <ReferralQrScannerModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          onDetected={code => {
            setRefCode(code);
            setPendingRef(code);
            showToast(t('qr.codeApplied', { code }));
          }}
        />
      )}

      <div className="mt-4 space-y-3">
        <SocialAuthSection referralCode={!isLogin ? refCode : undefined} next={next} onError={setError} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted">
        <span>{t(isLogin ? 'auth.noAccount' : 'auth.haveAccount')}</span>
        <Link to={isLogin ? '/jisajili' : '/jisajili?mode=login'} className="inline-flex min-h-11 items-center font-bold text-brand-secondary underline underline-offset-2">
          {t(isLogin ? 'auth.signUp' : 'auth.signIn')}
        </Link>
      </div>
      <div className="mt-1 text-center">
        <Link to="/ingia" className={`${secondary} w-full rounded-full`}>
          <MessageCircle size={17} className="text-success" aria-hidden="true" />
          {t('auth.useWhatsAppOtp')}
        </Link>
      </div>
    </div>
  </div>;
}
