import { ArrowRight, Bike, CheckCircle2, ChefHat, Clock3, MapPin, ShieldCheck, Star, Store, TrendingUp, Users, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type LandingStats } from '../lib/api';
import { resolveMediaUrl } from '../lib/image';

const partnerWaDigits = (import.meta.env.VITE_PARTNER_WHATSAPP ?? '').replace(/\D/g, '');
const partnerHref = partnerWaDigits
  ? `https://wa.me/${partnerWaDigits}?text=${encodeURIComponent('Habari ODA, ningependa kujiunga kama mshirika.')}`
  : 'https://wa.me/';

const EMPTY_STATS: LandingStats = {
  restaurantsCount: 0,
  weeklyOrdersCount: 0,
  zonesCount: 0,
  topPerformers: [],
};

export default function LandingPage({ onGoLogin }: { onGoLogin: () => void }) {
  const [stats, setStats] = useState<LandingStats>(EMPTY_STATS);

  useEffect(() => {
    let active = true;
    api.publicLandingStats()
      .then(data => { if (active) setStats(data); })
      .catch(() => { /* fallback gracefully to 0 when offline */ });
    return () => { active = false; };
  }, []);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const statCounters = [
    { id: 'restaurants', label: 'Migahawa', value: stats.restaurantsCount.toLocaleString('en-TZ') },
    { id: 'weekly-orders', label: 'Oda kwa Wiki', value: stats.weeklyOrdersCount.toLocaleString('en-TZ') },
    { id: 'monitoring', label: 'Ufuatiliaji', value: '24/7' },
    { id: 'zones', label: 'Maeneo', value: stats.zonesCount.toLocaleString('en-TZ') },
  ];

  return (
    <div id="nyumbani" className="min-h-screen bg-app-bg text-text">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <button type="button" onClick={() => scrollTo('nyumbani')} className="inline-flex min-h-11 items-center rounded-xl">
            <img src="/logo.png" alt="ODA" decoding="async" className="aspect-square h-10 w-10 object-contain" />
          </button>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-text-secondary md:flex" aria-label="Menyu ya ukurasa">
            <button type="button" onClick={() => scrollTo('nyumbani')} className="min-h-10 rounded-lg px-2 hover:text-brand-primary">Nyumbani</button>
            <button type="button" onClick={() => scrollTo('vipengele')} className="min-h-10 rounded-lg px-2 hover:text-brand-primary">Vipengele</button>
            <button type="button" onClick={() => scrollTo('wafanyabiashara')} className="min-h-10 rounded-lg px-2 hover:text-brand-primary">Kwa Wafanyabiashara</button>
            <button type="button" onClick={() => scrollTo('mawakala')} className="min-h-10 rounded-lg px-2 hover:text-brand-primary">Mawakala</button>
          </nav>

          <button
            type="button"
            onClick={onGoLogin}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-primary px-5 text-sm font-bold text-surface transition-colors hover:bg-brand-green"
          >
            Ingia
          </button>
        </div>
      </header>

      {/* Hero (2 columns) */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-12 lg:grid-cols-12 lg:pt-20">
        <div className="space-y-6 lg:col-span-7">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-tint px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-primary">
            <span className="size-2 rounded-full bg-brand-accent" aria-hidden="true" />
            MTANDAO WA CHAKULA • ARUSHA
          </span>

          <h1 className="font-display text-4xl font-extrabold leading-[1.1] tracking-tight text-text sm:text-5xl">
            Jenga na Dhibiti Mtandao wa Chakula wa ODA
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-text-muted sm:text-lg">
            Jukwaa moja la kusimamia migahawa, wasafirishaji, oda za moja kwa moja, na mawakala wa rufaa vyuoni na mtaani Arusha.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onGoLogin}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-primary px-6 text-sm font-bold text-surface shadow-card transition-colors hover:bg-brand-green"
            >
              Ingia kwenye Dashboard <ArrowRight size={17} aria-hidden="true" />
            </button>
            <a
              href={partnerHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-brand-primary bg-surface px-6 text-sm font-bold text-brand-primary transition-colors hover:bg-tint"
            >
              Jiunge kama Mshirika
            </a>
          </div>

          {/* 4 Live Stat Counters */}
          <dl className="grid grid-cols-2 gap-4 border-t border-border pt-6 sm:grid-cols-4">
            {statCounters.map(stat => (
              <div key={stat.id}>
                <dt className="text-xs font-semibold text-text-muted">{stat.label}</dt>
                <dd className="mt-1 font-display text-2xl font-extrabold text-brand-primary">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Right: Pure HTML/CSS Live Order Flow Mockup */}
        <div className="lg:col-span-5">
          <div className="relative mx-auto max-w-md space-y-4">
            <div className="ml-auto flex w-fit items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 shadow-card">
              <span className="grid size-7 place-items-center rounded-full bg-tint text-brand-primary">
                <Store size={15} aria-hidden="true" />
              </span>
              <span className="text-xs font-bold text-text">Mgahawa • Wazi</span>
              <span className="size-2 rounded-full bg-success" aria-hidden="true" />
            </div>

            <div className="rounded-3xl border border-border bg-surface p-5 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-brand-accent">ODA-1042</span>
                  <h2 className="font-display text-lg font-bold text-text">Wali na Kuku + Chips</h2>
                  <p className="text-xs text-text-muted">Arusha Technical College • Lango kuu</p>
                </div>
                <span className="rounded-full bg-brand-gold/25 px-2.5 py-1 text-[11px] font-bold text-text">Njiani</span>
              </div>

              <div className="mt-5 space-y-3 border-t border-border pt-4">
                {[
                  { label: 'Oda imekubaliwa', icon: CheckCircle2, done: true },
                  { label: 'Chakula kinaandaliwa', icon: ChefHat, done: true },
                  { label: 'Pickup Code imethibitishwa', icon: Bike, done: true },
                  { label: 'Inaelekea kwa mteja', icon: Clock3, done: false },
                ].map(({ label, icon: Icon, done }) => (
                  <div key={label} className="flex items-center gap-3 text-xs font-semibold">
                    <span className={`grid size-6 shrink-0 place-items-center rounded-full ${done ? 'bg-brand-primary text-surface' : 'bg-tint text-brand-primary'}`}>
                      <Icon size={13} aria-hidden="true" />
                    </span>
                    <span className={done ? 'text-text' : 'text-text-muted'}>{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex w-60 items-center justify-between gap-3 rounded-2xl border border-border bg-brand-primary p-4 text-surface shadow-card">
              <div>
                <p className="text-[11px] font-medium text-surface/80">Kamisheni ya Rufaa</p>
                <p className="mt-0.5 font-display text-lg font-extrabold">5% • Siku 7</p>
              </div>
              <span className="grid size-10 place-items-center rounded-xl bg-surface text-brand-primary">
                <TrendingUp size={18} aria-hidden="true" />
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Wanaofanya Vizuri Wiki Hii (Live Top Performers) */}
      <section className="border-t border-border bg-app-bg py-14">
        <div className="mx-auto max-w-6xl space-y-6 px-5">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-extrabold text-text sm:text-3xl">Wanaofanya Vizuri Wiki Hii</h2>
            <p className="mt-1.5 text-sm text-text-muted">Migahawa, wasafirishaji, na mawakala wanaoongoza kwenye mtandao wa ODA.</p>
          </div>

          {stats.topPerformers.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-text-muted shadow-card">
              Takwimu za wiki hii zitaonekana hapa kadri oda zinavyokamilika.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {stats.topPerformers.map(item => {
                const avatarText = item.name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('');
                return (
                  <article key={item.id} className="flex h-full flex-col items-center rounded-2xl border border-border bg-surface p-6 text-center shadow-card">
                    {item.avatarUrl ? (
                      <img src={resolveMediaUrl(item.avatarUrl, api.apiUrl) ?? ''} alt={item.name} loading="lazy" decoding="async" className="aspect-square size-20 rounded-full border-2 border-brand-gold object-cover shadow-card" />
                    ) : (
                      <span className="grid size-20 place-items-center rounded-full border-2 border-brand-gold bg-brand-primary font-display text-xl font-extrabold text-surface shadow-card">
                        {avatarText}
                      </span>
                    )}
                    <h3 className="mt-3.5 max-w-full truncate text-base font-extrabold text-text">{item.name}</h3>
                    <span className="mt-1 inline-block rounded-full bg-tint px-3 py-0.5 text-[11px] font-bold text-brand-primary">
                      {item.roleLabel}
                    </span>
                    <p className="mt-2.5 inline-flex items-center gap-1 text-xs text-text-muted">
                      <MapPin size={13} className="shrink-0 text-brand-accent" aria-hidden="true" />
                      <span className="truncate">{item.zoneName}</span>
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-text">
                      <Star size={13} className="fill-brand-gold text-brand-gold" aria-hidden="true" />
                      {item.rating.toFixed(1)}
                    </p>
                    <p className="mt-auto pt-3">
                      <span className="inline-flex rounded-full bg-success/15 px-3.5 py-1 text-xs font-bold text-brand-green">
                        {item.metricLabel}
                      </span>
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Vipengele */}
      <section id="vipengele" className="border-t border-border bg-surface py-16">
        <div className="mx-auto max-w-6xl space-y-8 px-5">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-extrabold text-text sm:text-3xl">Vipengele Muhimu</h2>
            <p className="mt-2 text-sm text-text-muted">Uendeshaji rahisi, salama na wa uwazi kwa kila mshirika wa ODA.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {[
              { icon: ShieldCheck, title: 'Ulinzi wa Namba za Simu', body: 'Mfumo unatumia Pickup & Delivery Codes za tarakimu 4 na kuzuia uvujishaji wa namba za simu.' },
              { icon: Clock3, title: 'Ufuatiliaji wa Moja kwa Moja', body: 'Admin na wahusika wanaona oda zilizochelewa (>5 dk) na hali halisi ya kila safari.' },
              { icon: Wallet, title: 'Uhasibu wa Uwazi', body: 'Mgawanyo wa mapato, kamisheni za PENDING/AVAILABLE, na historia ya malipo vinahifadhiwa kiotomatiki.' },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="flex h-full flex-col rounded-2xl border border-border bg-app-bg p-6 shadow-card">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-tint text-brand-primary">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-bold text-text">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Kwa Wafanyabiashara */}
      <section id="wafanyabiashara" className="py-16">
        <div className="mx-auto max-w-6xl space-y-8 px-5">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-extrabold text-text sm:text-3xl">Kwa Wafanyabiashara</h2>
            <p className="mt-2 text-sm text-text-muted">Mama Lishe na migahawa wanasimamia oda na menyu kutoka simu au kompyuta.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {[
              { icon: Store, title: 'Dhibiti Hali ya Duka', body: 'Washa au funga mgahawa wako kwa mguso mmoja na sasisha upatikanaji wa kila chakula.' },
              { icon: ChefHat, title: 'Kengele ya Oda Mpya', body: 'Pokea arifa ya haraka kwa oda mpya, weka muda wa maandalizi, na thibitisha Pickup Code.' },
              { icon: TrendingUp, title: 'Ripoti za Mauzo', body: 'Angalia vyakula vinavyouzika zaidi, wateja wa kurudia, na hamisha ripoti kama CSV.' },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="flex h-full flex-col rounded-2xl border border-border bg-surface p-6 shadow-card">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-accent/10 text-brand-accent">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-bold text-text">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Mawakala */}
      <section id="mawakala" className="border-t border-border bg-surface py-16">
        <div className="mx-auto max-w-6xl space-y-8 px-5">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-extrabold text-text sm:text-3xl">Mawakala wa Rufaa &amp; Usafirishaji</h2>
            <p className="mt-2 text-sm text-text-muted">Zana za kisasa kwa wasafirishaji na mawakala wanaokuza mtandao wa ODA.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {[
              { icon: Users, title: '5% Oda ya Kwanza', body: 'Alika wateja kwa kiungo chako au QR Code na upate kamisheni oda ya kwanza ikifika DELIVERED.' },
              { icon: Bike, title: 'Safari za Uhakika', body: 'Washa upatikanaji wako, kubali oda za karibu, na kamilisha kwa Delivery Code.' },
              { icon: CheckCircle2, title: 'Payout Salama', body: 'Fuatilia salio la PENDING (siku 7) na AVAILABLE na uombe malipo moja kwa moja.' },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="flex h-full flex-col rounded-2xl border border-border bg-app-bg p-6 shadow-card">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-success/15 text-brand-green">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-bold text-text">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer (3-column clean layout) */}
      <footer className="border-t border-border bg-surface pt-12 pb-8">
        <div className="mx-auto max-w-6xl px-5">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-3">
              <img src="/logo.png" alt="ODA" loading="lazy" decoding="async" className="aspect-square h-9 w-9 object-contain" />
              <p className="max-w-xs text-xs leading-relaxed text-text-muted">
                Jukwaa la chakula linalounganisha migahawa, wasafirishaji, na mawakala wa rufaa vyuoni na mtaani Arusha, Tanzania.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-text">Viungo vya Haraka</h3>
              <ul className="space-y-2 text-xs font-semibold text-text-muted">
                <li><button type="button" onClick={() => scrollTo('nyumbani')} className="hover:text-brand-primary">Nyumbani</button></li>
                <li><button type="button" onClick={() => scrollTo('vipengele')} className="hover:text-brand-primary">Vipengele Muhimu</button></li>
                <li><button type="button" onClick={() => scrollTo('wafanyabiashara')} className="hover:text-brand-primary">Kwa Wafanyabiashara</button></li>
                <li><button type="button" onClick={() => scrollTo('mawakala')} className="hover:text-brand-primary">Mawakala</button></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-text">Wasiliana Nasi</h3>
              <p className="text-xs text-text-muted">Arusha, Tanzania · Huduma 24/7</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href={partnerHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center rounded-full border border-brand-primary px-4 text-xs font-bold text-brand-primary hover:bg-tint"
                >
                  Jiunge kupitia WhatsApp
                </a>
                <button
                  type="button"
                  onClick={onGoLogin}
                  className="inline-flex min-h-9 items-center rounded-full bg-brand-primary px-4 text-xs font-bold text-surface hover:bg-brand-green"
                >
                  Ingia
                </button>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-text-muted">
            <p>© {new Date().getFullYear()} ODA. Haki zote zimehifadhiwa.</p>
            <p>Ulinzi wa namba za simu · Pickup &amp; Delivery Codes</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
