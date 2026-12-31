import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStoredLang, STORAGE_KEY, translate, type Lang, type TranslationKey } from './translations';

type I18nValue = {
  lang: Lang;
  setLang: (next: Lang) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
};

const LanguageContext = createContext<I18nValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setLangState(event.newValue === 'en' ? 'en' : 'sw');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch { /* storage unavailable */ }
    document.documentElement.lang = next;
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) => translate(lang, key, params),
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      lang: 'sw',
      setLang: () => undefined,
      t: (key, params) => translate('sw', key, params),
    };
  }
  return ctx;
}

export function LanguageSwitcher({
  variant = 'light',
  className = '',
}: {
  variant?: 'light' | 'dark';
  className?: string;
}) {
  const { lang, setLang, t } = useI18n();

  const shellClass = variant === 'dark'
    ? 'border-surface/35 bg-surface/15 text-surface backdrop-blur-sm'
    : 'border-border bg-surface text-text shadow-sm shadow-text/5';

  const activeClass = variant === 'dark'
    ? 'bg-surface text-brand-secondary shadow-sm'
    : 'bg-brand-secondary text-surface shadow-sm';

  const inactiveClass = variant === 'dark'
    ? 'text-surface/90 hover:bg-surface/10'
    : 'text-muted hover:bg-background hover:text-text';

  return (
    <div
      role="group"
      aria-label={t('lang.switchAria')}
      className={`inline-flex shrink-0 items-center rounded-full border p-0.5 ${shellClass} ${className}`}
    >
      {(['sw', 'en'] as const).map(code => {
        const active = lang === code;
        return (
          <button
            key={code}
            type="button"
            aria-pressed={active}
            aria-label={code === 'sw' ? t('lang.sw') : t('lang.en')}
            onClick={() => setLang(code)}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2.5 text-xs font-extrabold uppercase tracking-wide transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary ${
              active ? activeClass : inactiveClass
            }`}
          >
            {code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
