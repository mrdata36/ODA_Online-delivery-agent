import { useEffect, useState } from 'react';

type ShellMode = { isStandalone: boolean; isDesktop: boolean };

function readStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

function readDesktop(): boolean {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(min-width: 768px)').matches;
}

export function useShellMode(): ShellMode {
  const [mode, setMode] = useState<ShellMode>(() => ({
    isStandalone: readStandalone(),
    isDesktop: readDesktop(),
  }));

  useEffect(() => {
    const mqStandalone = window.matchMedia('(display-mode: standalone)');
    const mqDesktop = window.matchMedia('(min-width: 768px)');
    const sync = () => {
      setMode({ isStandalone: readStandalone(), isDesktop: readDesktop() });
    };
    mqStandalone.addEventListener('change', sync);
    mqDesktop.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      mqStandalone.removeEventListener('change', sync);
      mqDesktop.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  return mode;
}
