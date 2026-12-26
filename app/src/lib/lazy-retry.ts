import { lazy } from 'react';
import type { ComponentType } from 'react';

const RELOAD_FLAG = 'deltos-chunk-reload';

// sessionStorage throws SecurityError on mere property access in a browser with
// storage blocked. Unguarded, the read on line 13 ran AFTER a successful
// import, inside the React.lazy factory, so a chunk that downloaded perfectly
// was reported as a load failure (#400).
function flagRead(): string | null {
  try {
    return sessionStorage.getItem(RELOAD_FLAG);
  } catch {
    // No storage means no way to remember a reload, so report the flag as
    // already set: reloading without being able to record it would loop.
    return '1';
  }
}

function flagWrite(value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(RELOAD_FLAG);
    else sessionStorage.setItem(RELOAD_FLAG, value);
  } catch {
    /* sin storage */
  }
}

/** React.lazy tolerante a despliegues: si un chunk viejo da 404, recarga 1 vez/sesión. */
export function lazyRetry<T extends ComponentType<Record<string, never>>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      const m = await factory();
      flagWrite(null);
      return m;
    } catch (err) {
      if (!flagRead()) {
        flagWrite('1');
        location.reload();
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
