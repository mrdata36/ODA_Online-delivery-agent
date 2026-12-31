import { Bell, Camera, ChevronRight, FileText, Gift, Globe, Headphones, Heart, LogIn, LogOut, Mail, MapPin, Phone, QrCode, ShieldCheck, UserRound, Users, Wallet } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { resizeAvatarToBlob, resolveMediaUrl } from '../lib/image';
import { paymentOptions } from '../lib/constants';
import { useCatalog } from './catalog';
import { isWalletUnlocked, markWalletUnlocked, SecurityUnlockModal } from './SecurityUnlockModal';
import { useCustomer } from './state';
import { Empty, ErrorMessage, primary, RestaurantCard, Skeleton, StatusPill } from './ui';

const avatarKey = 'oda-avatar';

function readAvatar() {
  try {
    return localStorage.getItem(avatarKey) ?? '';
  } catch { return ''; }
}

function formatMaskedPhone(phone?: string) {
  if (!phone || phone.startsWith('google:')) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 9) {
    return `+255 ••• ••• ${digits.slice(-3)}`;
  }
  return phone;
}

export function Profile() {
  const { user, authLoading, authError, retryAuth, logout, campus, favorites, paymentDetails, showToast } = useCustomer();
  const navigate = useNavigate();
  const [avatar, setAvatar] = useState<string>(() => (user?.avatarUrl ? resolveMediaUrl(user.avatarUrl, api.apiUrl) ?? '' : readAvatar()));
  const [avatarError, setAvatarError] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function openWakala() {
    if (!user || isWalletUnlocked(user.id)) {
      navigate('/wakala');
      return;
    }
    setUnlockModalOpen(true);
  }

  const { restaurants } = useCatalog();
  const liked = restaurants.filter(restaurant => favorites.includes(restaurant.id));
  const paymentLabel = paymentDetails.method === 'mobile'
    ? (paymentDetails.phone ? `${paymentDetails.network} · ${paymentDetails.phone}` : `${paymentDetails.network} / Airtel Money / Mixx by Yas`)
    : (paymentOptions.find(option => option.id === 'cash')?.name ?? 'Cash on Delivery');

  const displayPhone = user?.phone && !user.phone.startsWith('google:') ? user.phone : 'Hakuna namba ya simu';
  const heroSub = user ? (formatMaskedPhone(user.phone) || user.email || campus.name) : 'Ingia ili kuhifadhi taarifa na oda zako';

  let agentApproved: boolean | null = null;
  try {
    const raw = localStorage.getItem('oda-referral-agent-state');
    if (raw) {
      const parsed = JSON.parse(raw) as { applied?: boolean; isApproved?: boolean };
      if (parsed.applied) agentApproved = Boolean(parsed.isApproved);
    }
  } catch { /* ignore */ }
  if (user?.role === 'REFERRAL_AGENT') agentApproved = true;

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError('');
    if (!file.type.startsWith('image/')) {
      setAvatarError('Tafadhali chagua faili la picha.');
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      setAvatarError('Ukubwa wa picha usizidi 2.5 MB.');
      return;
    }
    try {
      const resized = await resizeAvatarToBlob(file, 256);
      if (user) {
        const { avatarUrl } = await api.uploadAvatar(resized);
        const fullUrl = resolveMediaUrl(avatarUrl, api.apiUrl) ?? avatarUrl;
        setAvatar(fullUrl);
        showToast('Picha ya wasifu imepakiwa (256px)!');
      } else {
        setAvatar(URL.createObjectURL(resized));
        showToast('Picha imeonyeshwa. Ingia ili kuhifadhi kwenye akaunti yako.');
      }
    } catch (cause) {
      setAvatarError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia picha.');
    }
  }

  return (
    <div className="min-h-screen bg-background pb-6">
      {/* Top Hero Header with /oda-bg1.png + dark teal overlay */}
      <section
        className="relative overflow-hidden rounded-b-[28px] bg-brand-secondary bg-cover bg-center px-5 pb-12 pt-6 text-center text-surface"
        style={{ backgroundImage: "url('/oda-bg1.png')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-brand-secondary/90 to-brand-secondary/70" aria-hidden="true" />

        <div className="relative z-10 flex flex-col items-center">
          <h1 className="text-lg font-extrabold tracking-tight text-surface">Wasifu</h1>

          <div className="relative mt-5">
            <div className="grid size-24 place-items-center overflow-hidden rounded-full bg-surface/15 ring-[3px] ring-warning">
              {avatar ? (
                <img src={avatar} alt="Picha ya wasifu" loading="lazy" decoding="async" className="aspect-square h-full w-full object-cover" />
              ) : (
                <UserRound size={42} className="text-surface" aria-hidden="true" />
              )}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Badili picha ya wasifu"
              title="Badili picha ya wasifu"
              className="absolute -bottom-1 -right-1 grid size-9 place-items-center rounded-full border-2 border-brand-secondary bg-surface text-brand-secondary shadow-md transition-transform active:scale-95"
            >
              <Camera size={17} strokeWidth={2.25} aria-hidden="true" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="sr-only"
              aria-hidden="true"
            />
          </div>

          <h2 className="mt-3.5 text-xl font-extrabold tracking-tight text-surface">
            {user ? user.fullName : 'Karibu ODA'}
          </h2>
          <p className="mt-0.5 text-sm font-medium text-surface/85">{heroSub}</p>

          {!user && !authLoading && (
            <div className="mt-4 flex items-center justify-center gap-2.5">
              <Link to="/ingia" className="inline-flex min-h-10 items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface hover:bg-brand-primary-dark">
                Ingia
              </Link>
              <Link to="/jisajili" className="inline-flex min-h-10 items-center justify-center rounded-full border border-surface/40 px-5 text-sm font-bold text-surface hover:bg-surface/10">
                Jisajili
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Overlapping feature card */}
      <div className="relative z-10 -mt-7 px-4">
        <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-surface p-4 shadow-lg shadow-text/10">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-warning/20 text-brand-secondary">
            <Users size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-extrabold text-text">Kuwa Wakala</p>
              {agentApproved === true && <StatusPill tone="success">Active</StatusPill>}
              {agentApproved === false && <StatusPill tone="warning">Inasubiri</StatusPill>}
            </div>
            <p className="text-xs text-muted">Pata 5% ya oda ya kwanza</p>
          </div>
          <button
            type="button"
            onClick={openWakala}
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-brand-primary px-4 text-xs font-bold text-surface hover:bg-brand-primary-dark"
          >
            {agentApproved === true ? 'Fungua' : agentApproved === false ? 'Angalia' : 'Anza'}
          </button>
        </div>
      </div>

      <div className="space-y-4 px-4 pt-5">
        {avatarError && <ErrorMessage text={avatarError} />}
        {authLoading && <Skeleton label="Inapakia wasifu…" />}
        {authError && <ErrorMessage text={authError} retry={retryAuth} />}

        {/* Akaunti */}
        <section aria-labelledby="account-group-heading" className="space-y-1.5">
          <h3 id="account-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">Akaunti</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <div>
              <button
                type="button"
                onClick={() => setShowInfo(!showInfo)}
                aria-expanded={showInfo}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
              >
                <UserRound size={18} className="shrink-0 text-success" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Taarifa Binafsi</span>
                <ChevronRight size={17} className={`shrink-0 text-muted transition-transform ${showInfo ? 'rotate-90' : ''}`} aria-hidden="true" />
              </button>
              {showInfo && (
                <div className="space-y-2 border-t border-border/60 bg-background/60 px-4 py-3 text-sm">
                  <p className="flex items-center gap-2.5"><UserRound size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user?.fullName ?? 'Hujaingia'}</span></p>
                  <p className="flex items-center gap-2.5"><Phone size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user ? displayPhone : '—'}</span></p>
                  <p className="flex items-center gap-2.5 break-all"><Mail size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{user?.email ?? 'Hakuna barua pepe'}</span></p>
                  <p className="flex items-center gap-2.5"><MapPin size={15} className="shrink-0 text-brand-secondary" aria-hidden="true" /><span>{campus.name}</span></p>
                </div>
              )}
            </div>

            <Link to="/malipo-kwanza" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Wallet size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-text">Njia ya Malipo</span>
                <span className="block truncate text-xs text-muted">{paymentLabel}</span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>

            <div>
              <button
                type="button"
                onClick={() => setShowFavorites(!showFavorites)}
                aria-expanded={showFavorites}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
              >
                <Heart size={18} className={`shrink-0 text-brand-primary ${liked.length ? 'fill-brand-primary' : ''}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-text">Migahawa Pendwa (Vipendwa)</span>
                </span>
                {liked.length > 0 && <span className="text-xs font-bold text-muted">{liked.length}</span>}
                <ChevronRight size={17} className={`shrink-0 text-muted transition-transform ${showFavorites ? 'rotate-90' : ''}`} aria-hidden="true" />
              </button>
              {showFavorites && (
                <div className="space-y-2.5 border-t border-border/60 bg-background/60 p-3">
                  {liked.length ? (
                    liked.map(restaurant => (
                      <RestaurantCard key={restaurant.id} restaurant={restaurant} fee={restaurant.fee} />
                    ))
                  ) : (
                    <Empty
                      title="Hakuna vipendwa bado"
                      detail="Gusa moyo kwenye mgahawa ili uuhifadhi hapa na uagize tena kwa haraka."
                      action={<Link to="/" className={`${primary} rounded-full`}>Angalia migahawa</Link>}
                    />
                  )}
                </div>
              )}
            </div>

            <Link to="/qr?tab=myqr" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <QrCode size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">QR Yangu &amp; Scan</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>

            <Link to="/wakala" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Gift size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Alika Marafiki</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Usalama */}
        <section aria-labelledby="security-group-heading" className="space-y-1.5">
          <h3 id="security-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">Usalama</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <ShieldCheck size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Ruhusa &amp; Faragha</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Mapendeleo */}
        <section aria-labelledby="prefs-group-heading" className="space-y-1.5">
          <h3 id="prefs-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">Mapendeleo</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <button
              type="button"
              onClick={() => showToast('Lugha ya sasa: Kiswahili')}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
            >
              <Globe size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Lugha</span>
              <span className="text-xs font-semibold text-muted">Kiswahili</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </button>

            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <Bell size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Taarifa (Notifications)</span>
              <span className="text-xs font-semibold text-muted">WhatsApp</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Msaada */}
        <section aria-labelledby="support-group-heading" className="space-y-1.5">
          <h3 id="support-group-heading" className="px-1 text-xs font-extrabold uppercase tracking-wide text-muted">Msaada</h3>
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm shadow-text/5">
            <button
              type="button"
              onClick={() => showToast('Kituo cha Msaada: +255618408568')}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
            >
              <Headphones size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Kituo cha Msaada</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => showToast('Masharti ya Matumizi ya ODA')}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-background"
            >
              <FileText size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Masharti ya Matumizi</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </button>

            <Link to="/ruhusa" className="flex min-h-12 items-center gap-3 px-4 py-3 hover:bg-background">
              <ShieldCheck size={18} className="shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-[14px] font-medium text-text">Sera ya Faragha</span>
              <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Full-width Ondoka / Ingia button */}
        {user ? (
          <button
            type="button"
            onClick={logout}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-error/40 bg-surface text-sm font-bold text-error hover:bg-error/5"
          >
            <LogOut size={17} aria-hidden="true" /> Ondoka
          </button>
        ) : (
          <Link
            to="/ingia"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-brand-primary/40 bg-surface text-sm font-bold text-brand-primary hover:bg-brand-primary/5"
          >
            <LogIn size={17} aria-hidden="true" /> Ingia kwenye akaunti
          </Link>
        )}

        <p className="pt-1 text-center text-xs font-medium text-muted">ODA v1.0.0</p>
      </div>

      {unlockModalOpen && (
        <SecurityUnlockModal
          title="Fungua Kuwa Wakala"
          subtitle="Weka PIN au Nenosiri la akaunti yako kabla ya kuingia kwenye dashibodi ya wakala."
          onVerified={() => {
            markWalletUnlocked(user?.id);
            navigate('/wakala');
          }}
          onClose={() => setUnlockModalOpen(false)}
        />
      )}
    </div>
  );
}
