import type { Task } from '@/data/types';
import { daysBetween } from '@/lib/dates';

export type OneThingReason = 'started' | 'dueToday' | 'waiting' | 'priority' | 'soon' | 'small' | 'oldest';

const PRIORITY_RANK = { alta: 0, media: 1, baja: 2 } as const;
const rank = (t: Task) => (t.priority ? PRIORITY_RANK[t.priority] : 1.5);

/**
 * Suggests a single task with plain, explainable rules (no AI, no score): the
 * first rule that matches anything wins and is also the reason shown. Within a
 * rule: priority, then due date, then age.
 */
export function pickOneThing(
  tasks: Task[],
  today: string,
): { task: Task; reason: OneThingReason } | null {
  const due = (t: Task) => t.due_date !== null && t.due_date <= today;
  const rules: [OneThingReason, (t: Task) => boolean][] = [
    ['started', (t) => t.column === 'encurso' && due(t)],
    ['dueToday', (t) => t.due_date === today],
    ['waiting', due],
    ['started', (t) => t.column === 'encurso'],
    ['priority', (t) => t.priority === 'alta'],
    ['soon', (t) => t.due_date !== null && daysBetween(today, t.due_date) <= 3],
    ['small', (t) => t.size === 's'],
    ['oldest', () => true],
  ];
  for (const [reason, match] of rules) {
    const [task] = tasks
      .filter(match)
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
          a.created_at - b.created_at,
      );
    if (task) return { task, reason };
  }
  return null;
}
