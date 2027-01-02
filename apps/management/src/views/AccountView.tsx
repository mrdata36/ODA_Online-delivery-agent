import { Camera, Globe, KeyRound, Lock, MessageSquarePlus, Save, UserCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { PasswordInput } from '../components/PasswordInput';
import { LanguageSwitcher, useI18n } from '../i18n/LanguageContext';
import { api, type User } from '../lib/api';
import { MAX_RAW_PICK_BYTES, MAX_UPLOAD_BYTES, resizeAvatarToBlob, resolveMediaUrl } from '../lib/image';

export function AccountView({
  user,
  onUserUpdated,
  notify,
}: {
  user: User;
  onUserUpdated: (next: User) => void;
  notify: (msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const needsPasswordSetup = user.authMethod === 'google' || user.authMethod === 'otp';
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl ?? null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [hasPin, setHasPin] = useState(Boolean(user.hasPin ?? user.hasPayoutPin));
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Hydrate avatarUrl, fullName, email, and hasPin whenever refreshed from /api/auth/me.
  useEffect(() => {
    setFullName(user.fullName);
    setEmail(user.email ?? '');
    setAvatarUrl(user.avatarUrl ?? null);
    setHasPin(Boolean(user.hasPin ?? user.hasPayoutPin));
  }, [user.fullName, user.email, user.avatarUrl, user.hasPin, user.hasPayoutPin]);

  const [fbCategory, setFbCategory] = useState('Pendekezo la Maboresho');
  const [fbMessage, setFbMessage] = useState('');
  const [sendingFb, setSendingFb] = useState(false);

  const initials = user.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || 'O';

  async function onPickAvatar(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) {
      setError('Aina ya faili hairuhusiwi. Tumia picha ya PNG, JPG au WebP.');
      return;
    }
    if (file.size > MAX_RAW_PICK_BYTES) {
      setError('Ukubwa wa faili la awali usizidi 15 MB.');
      return;
    }
    setError('');
    setSavingProfile(true);
    try {
      const resized = await resizeAvatarToBlob(file, 256);
      if (resized.size > MAX_UPLOAD_BYTES) {
        setError(t('account.avatarSizeErr'));
        return;
      }
      const { avatarUrl: uploadedUrl } = await api.uploadAvatar(resized);
      setAvatarUrl(uploadedUrl);
      onUserUpdated({ ...user, avatarUrl: uploadedUrl });
      notify(t('account.avatarUploaded'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('account.avatarUploadErr'));
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingProfile(true);
    setError('');
    try {
      const updated = await api.updateProfile({
        fullName: fullName.trim(),
        email: email.trim() || null,
      });
      onUserUpdated(updated);
      notify(t('account.profileSaved'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('account.profileSaveErr'));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingPwd(true);
    setError('');
    try {
      await api.changePassword({
        ...(needsPasswordSetup ? {} : { currentPassword }),
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      onUserUpdated({ ...user, authMethod: 'password' });
      notify(needsPasswordSetup
        ? (lang === 'en' ? 'Password set! You can now sign in with your password.' : 'Nenosiri limewekwa! Sasa unaweza kuingia kwa nenosiri.')
        : t('account.passwordUpdated'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('account.passwordErr'));
    } finally {
      setSavingPwd(false);
    }
  }

  async function savePayoutPin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin)) {
      setError(t('account.pinInvalid'));
      return;
    }
    if (newPin !== confirmPin) {
      setError(t('account.pinMismatch'));
      return;
    }
    setSavingPin(true);
    setError('');
    try {
      await api.setPayoutPin({
        pin: newPin,
        ...(hasPin && currentPin ? { currentPin } : {}),
      });
      setHasPin(true);
      onUserUpdated({ ...user, hasPin: true, hasPayoutPin: true });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      notify(t('account.pinSaved'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('account.pinSaveErr'));
    } finally {
      setSavingPin(false);
    }
  }

  async function sendFeedback(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!fbMessage.trim()) return;
    setSendingFb(true);
    setError('');
    try {
      await api.submitFeedback({ category: fbCategory, message: fbMessage.trim() });
      setFbMessage('');
      notify(t('account.feedbackSent'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('account.feedbackErr'));
    } finally {
      setSendingFb(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {error && <div role="alert" aria-live="assertive" className="rounded-xl border border-error/40 bg-error/10 px-4 py-2.5 text-sm font-semibold text-error">{error}</div>}

      {/* Language Switcher Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-brand-primary">
            <Globe size={18} aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-extrabold text-text">{t('lang.label')}</p>
            <p className="text-xs text-text-muted">{t('account.langDesc')}</p>
          </div>
        </div>
        <LanguageSwitcher variant="light" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Wasifu & Mipangilio */}
        <form onSubmit={saveProfile} className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-card">
          <div className="flex items-center gap-2">
            <UserCircle size={20} className="text-brand-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-extrabold text-text">{t('account.title')}</h2>
          </div>

          <div className="flex items-center gap-4">
            <div className="relative">
              {avatarUrl ? (
                <img src={resolveMediaUrl(avatarUrl, api.apiUrl) ?? ''} alt={user.fullName} loading="lazy" decoding="async" className="aspect-square size-20 rounded-full border-2 border-brand-gold object-cover" />
              ) : (
                <span className="grid size-20 place-items-center rounded-full border-2 border-brand-gold bg-brand-primary font-display text-2xl font-extrabold text-surface">
                  {initials}
                </span>
              )}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label={t('account.changeAvatarAria')}
                className="absolute -bottom-1 -right-1 grid size-11 place-items-center rounded-full border border-border bg-surface text-brand-primary shadow-card hover:bg-tint"
              >
                <Camera size={14} aria-hidden="true" />
              </button>
              <input ref={fileRef} type="file" accept="image/*" onChange={onPickAvatar} className="sr-only" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-text">{user.fullName}</p>
              <p className="text-xs text-text-muted">{user.phone}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="inline-block rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold uppercase text-brand-primary">
                  {user.role.replace(/_/g, ' ')}
                </span>
                {savingProfile && (
                  <span role="status" aria-live="polite" className="text-[11px] font-semibold text-brand-primary">
                    {t('common.loading')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-text-secondary">
            <span>{t('account.fullName')}</span>
            <input required value={fullName} onChange={e => setFullName(e.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
          </label>

          <label className="block space-y-1 text-xs font-semibold text-text-secondary">
            <span>{t('account.email')}</span>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="jina@oda.app" className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
          </label>

          <button type="submit" disabled={savingProfile} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-brand-primary text-sm font-bold text-surface hover:bg-brand-green disabled:opacity-50">
            <Save size={16} aria-hidden="true" /> {t(savingProfile ? 'common.saving' : 'account.saveProfile')}
          </button>
        </form>

        <div className="space-y-5">
          {/* Weka / Badili Nenosiri */}
          <form onSubmit={savePassword} className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound size={18} className="text-brand-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-extrabold text-text">
                  {needsPasswordSetup
                    ? (lang === 'en' ? 'Set Password' : 'Weka Nenosiri')
                    : t('account.changePasswordTitle')}
                </h2>
              </div>
              {needsPasswordSetup && (
                <span className="rounded-full bg-brand-gold/25 px-2.5 py-0.5 text-[10px] font-bold text-text">
                  {lang === 'en' ? 'Recommended' : 'Inashauriwa'}
                </span>
              )}
            </div>
            {needsPasswordSetup && (
              <p className="text-xs text-text-muted">
                {lang === 'en'
                  ? 'You signed in with Google/WhatsApp OTP. Set a password so you can also sign in with email or phone + password later.'
                  : 'Umeingia kwa Google/WhatsApp OTP. Weka nenosiri ili uweze pia kuingia kwa barua pepe au simu + nenosiri baadaye.'}
              </p>
            )}
            {!needsPasswordSetup && (
              <PasswordInput required value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder={t('account.currentPassword')} className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
            )}
            <PasswordInput required minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder={t('account.newPassword')} className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-sm text-text" />
            <button type="submit" disabled={savingPwd} className="min-h-11 w-full rounded-full border border-brand-primary bg-surface text-xs font-bold text-brand-primary hover:bg-tint disabled:opacity-50">
              {savingPwd
                ? t('account.updatingPassword')
                : needsPasswordSetup
                  ? (lang === 'en' ? 'Save Password' : 'Hifadhi Nenosiri')
                  : t('account.updatePassword')}
            </button>
          </form>

          {/* PIN ya Usalama (Omba Malipo) */}
          <form onSubmit={savePayoutPin} className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock size={18} className="text-brand-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-extrabold text-text">{t('account.pinTitle')}</h2>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${hasPin ? 'bg-success/15 text-brand-green' : 'bg-brand-gold/25 text-text'}`}>
                {t(hasPin ? 'account.pinSetBadge' : 'account.pinNotSetBadge')}
              </span>
            </div>
            <p className="text-xs text-text-muted">{t('account.pinDesc')}</p>
            {hasPin && (
              <PasswordInput
                inputMode="numeric"
                maxLength={4}
                required
                value={currentPin}
                onChange={e => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={t('account.pinCurrent')}
                className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 font-mono text-base font-bold tracking-[0.3em] text-text placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal"
              />
            )}
            <div className="grid grid-cols-2 gap-2">
              <PasswordInput
                inputMode="numeric"
                maxLength={4}
                required
                value={newPin}
                onChange={e => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={t('account.pinNew')}
                className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 font-mono text-base font-bold tracking-[0.3em] text-text placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal"
              />
              <PasswordInput
                inputMode="numeric"
                maxLength={4}
                required
                value={confirmPin}
                onChange={e => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={t('account.pinConfirm')}
                className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 font-mono text-base font-bold tracking-[0.3em] text-text placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal"
              />
            </div>
            <button type="submit" disabled={savingPin} className="min-h-11 w-full rounded-full bg-brand-primary text-xs font-bold text-surface hover:bg-brand-green disabled:opacity-50">
              {t(savingPin ? 'common.saving' : 'account.pinSave')}
            </button>
          </form>

          {/* Tuma Changamoto / Maboresho */}
          <form onSubmit={sendFeedback} className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
            <div className="flex items-center gap-2">
              <MessageSquarePlus size={18} className="text-brand-accent" aria-hidden="true" />
              <h2 className="font-display text-base font-extrabold text-text">{t('account.feedbackTitle')}</h2>
            </div>
            <select value={fbCategory} onChange={e => setFbCategory(e.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-app-bg px-3 text-xs font-semibold text-text">
              <option value="Pendekezo la Maboresho">{t('account.feedbackDefaultCat')}</option>
              <option value="Hitilafu ya Mfumo">System Bug</option>
              <option value="Tatizo la Oda">Order Issue</option>
              <option value="Mengineyo">Other</option>
            </select>
            <textarea required rows={3} maxLength={800} value={fbMessage} onChange={e => setFbMessage(e.target.value)} placeholder={t('account.feedbackPlaceholder')} className="w-full rounded-xl border border-border bg-app-bg p-3 text-sm text-text" />
            <button type="submit" disabled={sendingFb} className="min-h-11 w-full rounded-full bg-brand-accent text-xs font-bold text-surface hover:bg-brand-orange-dark disabled:opacity-50">
              {t(sendingFb ? 'account.feedbackSending' : 'account.feedbackSend')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
