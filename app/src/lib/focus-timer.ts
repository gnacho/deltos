import { useSyncExternalStore } from 'react';

/** Optional focus timer: one at a time, survives reloads and modal changes. */
export interface FocusTimer {
  taskId: string;
  title: string;
  endsAt: number;
}

const KEY = 'deltos-focus-timer';
const listeners = new Set<() => void>();
let current: FocusTimer | null = read();

function read(): FocusTimer | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as FocusTimer | null;
    // One that ran out while the app was closed is not news any more.
    return v && typeof v.endsAt === 'number' && v.endsAt > Date.now() ? v : null;
  } catch {
    return null;
  }
}

function set(next: FocusTimer | null) {
  current = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* sin localStorage */
  }
  for (const l of listeners) l();
}

export function startFocus(taskId: string, title: string, minutes: number) {
  set({ taskId, title, endsAt: Date.now() + minutes * 60_000 });
}

export function stopFocus() {
  set(null);
}

export function useFocusTimer(): FocusTimer | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
