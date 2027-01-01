const systemMQ = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * True when motion must be avoided: the OS asks for it, or the user turned
 * animations off in Settings (html.reduce-motion, which calm mode also sets).
 * Every JS-driven animation has to ask here: looking only at the media query
 * ignored the in-app switch (#414).
 */
export function prefersReducedMotion(): boolean {
  return systemMQ.matches || document.documentElement.classList.contains('reduce-motion');
}
