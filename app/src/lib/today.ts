import { useSyncExternalStore } from 'react';
import type { Task } from '@/data/types';

/** Scope of the Today view, shared with the counter in the sidebar. */
export type TodayScope = 'mine' | 'all';

const KEY = 'deltos-today-scope';
const listeners = new Set<() => void>();
let scope: TodayScope = (() => {
  try {
    return localStorage.getItem(KEY) === 'all' ? 'all' : 'mine';
  } catch {
    return 'mine';
  }
})();

export function setTodayScope(next: TodayScope) {
  scope = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* sin localStorage */
  }
  for (const l of listeners) l();
}

export function useTodayScope(): TodayScope {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => scope,
  );
}

const ONE_THING_KEY = 'deltos-one-thing-closed';

/** Whether "Just one thing" was closed on this device. */
export function oneThingClosed(): boolean {
  try {
    return localStorage.getItem(ONE_THING_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveOneThingClosed(closed: boolean) {
  try {
    if (closed) localStorage.setItem(ONE_THING_KEY, '1');
    else localStorage.removeItem(ONE_THING_KEY);
  } catch {
    /* sin localStorage */
  }
}

/** Unassigned tasks count as mine: otherwise nobody would see them. */
export function inScope(task: Task, s: TodayScope, userId: string): boolean {
  return s === 'all' || task.assignee_id === null || task.assignee_id === userId;
}

export function isOpen(task: Task): boolean {
  return task.archived_at === null && task.column !== 'hecho';
}
