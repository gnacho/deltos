import type { Density } from './theme-context';

export const STORAGE_KEY = 'deltos-theme';
export const DENSITY_KEY = 'deltos-density';
export const REDUCE_MOTION_KEY = 'deltos-reduce-motion';
export const CALM_KEY = 'deltos-calm';
export const LEGIBLE_FONT_KEY = 'deltos-legible-font';

export function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* sin localStorage */
  }
}

/** Calm mode implies no motion, without touching the Animations preference. */
export function applyMotion(reduceMotion: boolean, calm: boolean) {
  document.documentElement.classList.toggle('reduce-motion', reduceMotion || calm);
}

export function applyLegibleFont(on: boolean) {
  document.documentElement.classList.toggle('legible-font', on);
}

export function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function applyDensity(d: Density) {
  const root = document.documentElement;
  root.style.fontSize = d === 'compact' ? '13.5px' : '';
  // Palanca para reglas CSS puntuales (ver index.css, [data-density='compact'])
  if (d === 'compact') root.dataset.density = 'compact';
  else delete root.dataset.density;
}

/**
 * Anti-FOUC: aplicar preferencias antes del primer render (main.tsx).
 *
 * Vive aquí y no en ThemeProvider.tsx porque corre fuera de React, antes de que
 * el provider monte; tenerla en el mismo módulo que el componente rompía el fast
 * refresh del provider entero (react-refresh/only-export-components).
 */
export function applyBootPreferences() {
  try {
    applyDensity(readDensity());
    applyMotion(readFlag(REDUCE_MOTION_KEY), readFlag(CALM_KEY));
    applyLegibleFont(readFlag(LEGIBLE_FONT_KEY));
  } catch {
    /* sin localStorage */
  }
}
