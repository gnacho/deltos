/* Deltos landing - i18n. El español vive en el HTML y se captura del DOM; los
   demás idiomas son i18n/<código>.json y se cargan solo al elegirlos. Expone
   window.LandingLang. Añadir un idioma: su JSON, su entrada en LANGS (boot.ts)
   y su hreflang en index.html (npm run check:i18n lo comprueba). */
(function (): void {
  'use strict';

  const LANG_KEY = 'deltos-landing-lang';
  const VERSION = '1'; // subir al cambiar un JSON

  /* ES se captura del propio DOM (la página se escribe en ES) */
  const esDict: Record<string, string> = {};
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(function (el) { esDict[el.dataset.i18n as string] = el.innerHTML; });
  const esAlt: Record<string, string> = {};
  document.querySelectorAll<HTMLElement>('[data-i18n-alt]').forEach(function (el) { esAlt[el.dataset.i18nAlt as string] = el.getAttribute('alt') || ''; });
  const esAria: Record<string, string> = {};
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach(function (el) { esAria[el.dataset.i18nAria as string] = el.getAttribute('aria-label') || ''; });

  /* Capturas: el DOM solo lleva la del tablero (la inicial), así que el resto
     del ES del carrusel vive aquí. Sin esto, el caption en ES quedaba vacío
     para todas menos la primera. */
  Object.assign(esDict, {
    'inst.copied': '¡Copiado!',
    'shot.board.cap': 'El tablero, con las tres etapas y los filtros',
    'shot.today.cap': 'Hoy: una tarea propuesta y el resto del día en grupos',
    'shot.casa.cap': 'El proyecto Casa, con etiquetas y prioridades',
    'shot.viaje.cap': 'El viaje a Lisboa, con fechas y responsables',
    'shot.trabajo.cap': 'El tablero de Trabajo, para equipos pequeños',
    'shot.expenses.cap': 'Gastos compartidos, con su reparto',
    'shot.rewards.cap': 'Puntos y recompensas: karma semanal, rachas y premios que canjear',
    'shot.invite.cap': 'Invitar sin cuenta: enlace, tu parte y pago',
    'shot.settings.cap': 'Ajustes: tema, acento, densidad y etiquetas'
  });
  Object.assign(esAlt, {
    'shot.board.alt': 'Tablero de Deltos en modo demo con las etapas Nuevo, En curso y Hecho, y tarjetas de casa, trabajo y viaje',
    'shot.today.alt': 'Vista Hoy de Deltos con la tarjeta Solo una cosa, sus botones para hacerla, ponerle 15 minutos o dejarla, y las tareas del día en columnas',
    'shot.casa.alt': 'Tablero del proyecto Casa con tarjetas como pedir cita para la ITV o revisar el presupuesto de la reforma',
    'shot.viaje.alt': 'Tablero del viaje a Lisboa con la reserva del hotel, los trenes y una lista de restaurantes',
    'shot.trabajo.alt': 'Tablero de Trabajo con la presentación del trimestre, una factura y un bug de login',
    'shot.expenses.alt': 'Tablero de gastos con la compra del súper, una cena y la factura de la luz, con el reparto de pagos',
    'shot.rewards.alt': 'Panel de puntos y recompensas de Deltos: karma semanal de cada uno con su racha, catálogo de recompensas reales para canjear e historial de actividad',
    'shot.invite.alt': 'Página pública de invitación de Deltos: saludo a la persona invitada, su parte del gasto y el botón de marcar como pagado',
    'shot.settings.alt': 'Ajustes de Deltos: tema claro, oscuro o auto, color de acento, densidad y editor de etiquetas'
  });

  interface Dict {
    title: string;
    text: Record<string, string>;
    alt: Record<string, string>;
    aria: Record<string, string>;
  }
  const loaded: Record<string, Dict> = {
    es: { title: document.title, text: esDict, alt: esAlt, aria: esAria }
  };
  let current = loaded.es;
  let wanted = 'es';

  const select = document.getElementById('langSelect') as HTMLSelectElement | null;
  const root = document.documentElement;

  function load(lang: string): Promise<Dict> {
    if (loaded[lang]) return Promise.resolve(loaded[lang]);
    return fetch('i18n/' + lang + '.json?v=' + VERSION)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json() as Promise<Dict>; })
      .then(function (d) { loaded[lang] = d; return d; });
  }

  function apply(lang: string, dict: Dict): void {
    current = dict;
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(function (el) {
      const v = dict.text[el.dataset.i18n as string];
      if (v !== undefined) el.innerHTML = v;
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-alt]').forEach(function (el) {
      const v = dict.alt[el.dataset.i18nAlt as string];
      if (v !== undefined) el.setAttribute('alt', v);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach(function (el) {
      const v = dict.aria[el.dataset.i18nAria as string];
      if (v !== undefined) el.setAttribute('aria-label', v);
    });
    root.lang = lang;
    document.title = dict.title;
    document.dispatchEvent(new CustomEvent('deltos:lang', { detail: lang }));
  }

  /* Si el fichero no llega, la página se queda en el idioma que ya tenía. */
  function setLang(lang: string, save: boolean): void {
    wanted = lang;
    if (select) select.value = lang;
    load(lang).then(function (dict) {
      if (wanted !== lang) return; // se eligió otro mientras cargaba
      apply(lang, dict);
      if (save) { try { localStorage.setItem(LANG_KEY, lang); } catch { /* noop */ } }
    }).catch(function () {
      if (wanted === lang && select) select.value = root.lang;
    }).then(function () { root.classList.remove('lang-wait'); });
  }

  if (select) select.addEventListener('change', function () { setLang(select.value, true); });

  window.LandingLang = {
    set: function (lang: string) { setLang(lang, true); },
    lang: function () { return root.lang || 'es'; },
    altFor: function (key: string) { return current.alt[key] || ''; },
    textFor: function (key: string) { return current.text[key] || ''; },
    ariaFor: function (key: string) { return current.aria[key] || ''; }
  };

  const first = window.LandingFirstLang || 'es';
  if (first !== 'es') setLang(first, false);
  else if (select) select.value = 'es';
})();
