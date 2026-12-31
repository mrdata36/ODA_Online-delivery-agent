import { useCallback, useEffect, useSyncExternalStore } from 'react';

const SOUND_PREF_KEY = 'oda-mgmt-sound-pref';
type SoundPref = 'enabled' | 'muted';

let sharedCtx: AudioContext | null = null;
let unlocked = false;
let currentPref: SoundPref = readStoredPref();
const listeners = new Set<() => void>();

function readStoredPref(): SoundPref {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) === 'enabled' ? 'enabled' : 'muted';
  } catch {
    return 'muted';
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function getAudioContextCtor(): typeof AudioContext | undefined {
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function ensureAudioUnlocked(): boolean {
  try {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return false;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    unlocked = true;
    emit();
    return true;
  } catch {
    return false;
  }
}

function persistPref(next: SoundPref) {
  currentPref = next;
  try {
    localStorage.setItem(SOUND_PREF_KEY, next);
  } catch {
    /* ignore storage errors */
  }
  emit();
}

/** Must be invoked inside a user gesture handler (click/keydown). */
export function enableSoundFromGesture(): boolean {
  persistPref('enabled');
  return ensureAudioUnlocked();
}

export function muteSound(): void {
  persistPref('muted');
}

export function toggleSoundFromGesture(): boolean {
  if (currentPref === 'enabled' && unlocked) {
    muteSound();
    return false;
  }
  return enableSoundFromGesture();
}

/**
 * Plays a gentle two-tone Web Audio API oscillator beep (E5 → A5).
 * No-op if muted or if AudioContext has not yet been unlocked by a user gesture.
 */
export function playNotificationChime(): void {
  if (currentPref !== 'enabled' || !unlocked || !sharedCtx || sharedCtx.state === 'closed') return;
  try {
    const ctx = sharedCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const note = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };
    note(659.25, now, 0.22); // E5
    note(880, now + 0.16, 0.34); // A5
  } catch {
    /* audio may be blocked by browser policy */
  }
}

type SoundSnapshot = { enabled: boolean; unlocked: boolean };
let cachedSnapshot: SoundSnapshot = { enabled: currentPref === 'enabled', unlocked };

function getSnapshot(): SoundSnapshot {
  const nextEnabled = currentPref === 'enabled';
  if (cachedSnapshot.enabled !== nextEnabled || cachedSnapshot.unlocked !== unlocked) {
    cachedSnapshot = { enabled: nextEnabled, unlocked };
  }
  return cachedSnapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSoundAlert() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (!snap.enabled || snap.unlocked) return;
    const onFirstGesture = () => {
      ensureAudioUnlocked();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, [snap.enabled, snap.unlocked]);

  const enableSound = useCallback(() => {
    const ok = enableSoundFromGesture();
    if (ok) playNotificationChime();
  }, []);

  const toggleSound = useCallback(() => {
    const nextEnabled = toggleSoundFromGesture();
    if (nextEnabled) playNotificationChime();
  }, []);

  return {
    enabled: snap.enabled,
    unlocked: snap.unlocked,
    active: snap.enabled && snap.unlocked,
    needsGesture: snap.enabled && !snap.unlocked,
    enableSound,
    toggleSound,
  };
}
