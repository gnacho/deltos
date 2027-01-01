/* Deltos landing - boot ANTES del CSS: fija el tema y decide el idioma. Si no es
   español (el del HTML), oculta la página hasta que llegue su JSON. */
(function () {
  var d = document.documentElement;
  d.classList.add('js');
  try {
    var t = localStorage.getItem('deltos-landing-theme');
    if (t !== 'light' && t !== 'dark') {
      t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    d.setAttribute('data-theme', t);
  } catch (e) {
    d.setAttribute('data-theme', 'dark');
  }

  var LANGS = ['es', 'en', 'de', 'fr', 'it', 'pt', 'tr', 'ru', 'id', 'vi', 'zh', 'ja', 'ko', 'hi', 'bn'];
  var saved = null;
  try { saved = localStorage.getItem('deltos-landing-lang'); } catch (e) { /* noop */ }
  var wanted = [new URLSearchParams(location.search).get('hl'), saved]
    .concat((navigator.languages || [navigator.language]) as string[]);
  var lang = 'en';
  for (var i = 0; i < wanted.length; i++) {
    var code = (wanted[i] || '').toLowerCase().split('-')[0];
    if (LANGS.indexOf(code) !== -1) { lang = code; break; }
  }
  window.LandingFirstLang = lang;
  if (lang !== 'es') {
    d.classList.add('lang-wait');
    setTimeout(function () { d.classList.remove('lang-wait'); }, 1500);
  }
})();
