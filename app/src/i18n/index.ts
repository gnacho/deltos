import i18n, { type BackendModule, type TFunction } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en/translation.json';
import { isLanguageCode, type Language, type LanguageCode } from './languages';

const LANG_MODE_KEY = 'deltos-lang-mode'; // 'auto' | 'manual' (clave propia, distinta de i18nextLng)
const LANG_KEY = 'deltos-lang'; // idioma elegido manualmente (caché local)

/** Lenguas cooficiales sin traducción propia: castellano antes que inglés. */
const SPANISH_FALLBACK = ['ca', 'gl', 'eu'];

/** Primer idioma del navegador/OS que esté soportado; si no hay, inglés. */
export function resolveAuto(): LanguageCode {
  const wanted = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of wanted) {
    const code = tag.toLowerCase().split('-')[0];
    if (isLanguageCode(code)) return code;
    if (SPANISH_FALLBACK.includes(code)) return 'es';
  }
  return 'en';
}

export function langMode(): 'auto' | 'manual' {
  try {
    return localStorage.getItem(LANG_MODE_KEY) === 'manual' ? 'manual' : 'auto';
  } catch {
    return 'auto';
  }
}

function storedManualLang(): LanguageCode {
  try {
    const code = localStorage.getItem(LANG_KEY) ?? '';
    return isLanguageCode(code) ? code : resolveAuto();
  } catch {
    return resolveAuto();
  }
}

/* Un chunk por idioma, bajo demanda. El inglés va en el bundle: es el fallback
   y lo que se ve si el chunk del idioma elegido no llega a cargar. */
const loaders = import.meta.glob<{ default: Record<string, unknown> }>([
  './locales/*/translation.json',
  '!./locales/en/translation.json',
]);

const lazyLocales: BackendModule = {
  type: 'backend',
  init: () => {},
  read: (lng, _ns, callback) => {
    const load = loaders[`./locales/${lng}/translation.json`];
    if (!load) {
      callback(new Error(`no locale: ${lng}`), false);
      return;
    }
    load().then(
      (m) => callback(null, m.default),
      (err: Error) => callback(err, false),
    );
  },
};

// Antes de init: con el inglés ya en el bundle el primer aviso es inmediato.
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});

/** Se resuelve con el idioma inicial cargado; main.tsx la espera para pintar. */
export const i18nReady = i18n
  .use(lazyLocales)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    lng: langMode() === 'manual' ? storedManualLang() : resolveAuto(),
    fallbackLng: 'en',
    interpolation: { escapeValue: false }, // React ya escapa; permite <strong> vía Trans
    returnEmptyString: false,
    react: { useSuspense: false },
  });

/**
 * Aplica el idioma del perfil de usuario (fuente de verdad: users.language).
 * 'auto' → navegador; un código → fuerza el idioma da igual el dispositivo.
 */
export function applyUserLanguage(language: Language): void {
  if (language === 'auto') {
    try {
      localStorage.setItem(LANG_MODE_KEY, 'auto');
      localStorage.removeItem(LANG_KEY);
    } catch {
      /* sin localStorage */
    }
    void i18n.changeLanguage(resolveAuto());
  } else {
    try {
      localStorage.setItem(LANG_MODE_KEY, 'manual');
      localStorage.setItem(LANG_KEY, language);
    } catch {
      /* sin localStorage */
    }
    void i18n.changeLanguage(language);
  }
}

/** Etiqueta BCP 47 para Intl: cifras latinas siempre, como el resto de la UI. */
export function intlLocale(): string {
  return `${i18n.language || 'en'}-u-nu-latn`;
}

/** "3 ago" / "Aug 3" - formato corto por idioma. */
export function fmtDayMonth(d: Date): string {
  return new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short' }).format(d);
}

/** "3 ago 2026" / "Aug 3, 2026". */
export function fmtFullDate(d: Date): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** "lun, 3 ago" / "Mon, Aug 3". */
export function fmtWeekday(d: Date): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

/**
 * Idioma del parser de lenguaje natural del servidor, o null si no lo cubre:
 * en ese caso no hay sugerencia y queda el selector de fecha.
 */
export function nlpLanguage(): 'es' | 'en' | null {
  return i18n.language === 'es' || i18n.language === 'en' ? i18n.language : null;
}

/** Fecha ISO YYYY-MM-DD → Date local (sin desfase de zona horaria). */
export function parseISODate(iso: string): Date {
  return new Date(iso + 'T00:00:00');
}

/** Tiempo relativo traducido ("ahora", "hace 5 min", "ayer", fecha corta). */
export function relTime(
  ts: number,
  t: TFunction,
): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return t('time.now');
  const m = Math.round(s / 60);
  if (m < 60) return t('time.minutesAgo', { count: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('time.hoursAgo', { count: h });
  const days = Math.round(h / 24);
  if (days === 1) return t('time.yesterday');
  if (days < 7) return t('time.daysAgo', { count: days });
  return fmtDayMonth(new Date(ts));
}

export default i18n;

/** "15 min", short form in each language. */
export const fmtMinutes = (n: number): string =>
  new Intl.NumberFormat(intlLocale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(n);
