import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ThemeContext, type Density, type ThemeApi, type ThemeMode } from './theme-context';
import { ACCENT_KEY, applyAccent, readAccent, type AccentId } from './accents';
import {
  CALM_KEY,
  DENSITY_KEY,
  LEGIBLE_FONT_KEY,
  REDUCE_MOTION_KEY,
  STORAGE_KEY,
  applyDensity,
  applyLegibleFont,
  applyMotion,
  readDensity,
  readFlag,
  writeFlag,
} from './preferences';

const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');

function readMode(): ThemeMode {
  try {
    const m = localStorage.getItem(STORAGE_KEY);
    return m === 'light' || m === 'dark' ? m : 'auto';
  } catch {
    return 'auto';
  }
}

function effectiveDark(mode: ThemeMode): boolean {
  return mode === 'dark' ? true : mode === 'light' ? false : darkMQ.matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [dark, setDark] = useState<boolean>(() => effectiveDark(readMode()));
  const [density, setDensityState] = useState<Density>(readDensity);
  const [accent, setAccentState] = useState<AccentId>(readAccent);
  const [reduceMotion, setReduceMotionState] = useState(() => readFlag(REDUCE_MOTION_KEY));
  const [calm, setCalmState] = useState(() => readFlag(CALM_KEY));
  const [legibleFont, setLegibleFontState] = useState(() => readFlag(LEGIBLE_FONT_KEY));

  const apply = useCallback((m: ThemeMode) => {
    const d = effectiveDark(m);
    setDark(d);
    document.documentElement.classList.toggle('dark', d);
  }, []);

  useEffect(() => {
    apply(mode);
  }, [mode, apply]);

  /* Acento: re-aplicar al cambiar de acento O de tema efectivo */
  useEffect(() => {
    applyAccent(accent, dark);
  }, [accent, dark]);

  const setAccent = useCallback((a: AccentId) => {
    try {
      localStorage.setItem(ACCENT_KEY, a);
    } catch {
      /* sin localStorage */
    }
    setAccentState(a);
  }, []);

  /* En modo auto, seguir al sistema en vivo */
  useEffect(() => {
    const onChange = () => {
      if (readMode() === 'auto') apply('auto');
    };
    darkMQ.addEventListener('change', onChange);
    return () => darkMQ.removeEventListener('change', onChange);
  }, [apply]);

  const setMode = useCallback((m: ThemeMode) => {
    try {
      localStorage.setItem(STORAGE_KEY, m);
    } catch {
      /* sin localStorage */
    }
    setModeState(m);
  }, []);

  const toggle = useCallback(() => {
    setModeState((prev) => {
      const next = effectiveDark(prev) ? 'light' : 'dark';
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* sin localStorage */
      }
      return next;
    });
  }, []);

  const setDensity = useCallback((d: Density) => {
    setDensityState(d);
    try {
      localStorage.setItem(DENSITY_KEY, d);
    } catch {
      /* sin localStorage */
    }
    applyDensity(d);
  }, []);

  useEffect(() => {
    applyMotion(reduceMotion, calm);
  }, [reduceMotion, calm]);

  useEffect(() => {
    applyLegibleFont(legibleFont);
  }, [legibleFont]);

  const setReduceMotion = useCallback((v: boolean) => {
    writeFlag(REDUCE_MOTION_KEY, v);
    setReduceMotionState(v);
  }, []);

  const setCalm = useCallback((v: boolean) => {
    writeFlag(CALM_KEY, v);
    setCalmState(v);
  }, []);

  const setLegibleFont = useCallback((v: boolean) => {
    writeFlag(LEGIBLE_FONT_KEY, v);
    setLegibleFontState(v);
  }, []);

  const value = useMemo<ThemeApi>(
    () => ({
      mode,
      dark,
      setMode,
      toggle,
      accent,
      setAccent,
      density,
      setDensity,
      reduceMotion,
      setReduceMotion,
      calm,
      setCalm,
      legibleFont,
      setLegibleFont,
    }),
    [
      mode,
      dark,
      setMode,
      toggle,
      accent,
      setAccent,
      density,
      setDensity,
      reduceMotion,
      setReduceMotion,
      calm,
      setCalm,
      legibleFont,
      setLegibleFont,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
