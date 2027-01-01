import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Shuffle, Timer } from 'lucide-react';
import type { Task } from '@/data/types';
import { useTaskModal } from '@/components/modal-context';
import { SnoozeMenu } from '@/components/SnoozeMenu';
import { pickOneThing } from '@/lib/one-thing';
import { startFocus, useFocusTimer } from '@/lib/focus-timer';

const secondaryBtn =
  'inline-flex h-10 items-center gap-2 rounded-xl border border-app bg-surface px-4 text-[14px] font-medium text-muted hover:bg-surface2 hover:text-text';

/** "Just one thing": a single suggestion, why it was picked, and a way out. */
export function OneThing({
  tasks,
  today,
  busy,
  onComplete,
}: {
  tasks: Task[];
  today: string;
  busy: Set<string>;
  onComplete: (task: Task) => void;
}) {
  const { t } = useTranslation();
  const { openTask } = useTaskModal();
  const timer = useFocusTimer();
  const [skipped, setSkipped] = useState<string[]>([]);

  const pick = useMemo(() => {
    const fresh = tasks.filter((tk) => !skipped.includes(tk.id));
    // Everything skipped: start over rather than leaving the user with nothing.
    return pickOneThing(fresh.length > 0 ? fresh : tasks, today);
  }, [tasks, skipped, today]);

  if (!pick) return null;
  const { task, reason } = pick;

  const another = () =>
    setSkipped((prev) => {
      const next = [...prev.filter((id) => id !== task.id), task.id];
      return tasks.every((tk) => next.includes(tk.id)) ? [task.id] : next;
    });

  return (
    <section
      aria-labelledby="one-thing-title"
      className="mb-8 rounded-2xl border border-app bg-surface p-5 shadow-soft"
    >
      <h2 id="one-thing-title" className="text-[13px] font-semibold text-brand">
        {t('today.oneThing.title')}
      </h2>
      <button
        type="button"
        onClick={() => openTask(task.id, 'tarea')}
        aria-label={t('today.openAria', { title: task.title })}
        className="mt-1.5 block w-full text-left font-display text-[20px] font-bold leading-snug [overflow-wrap:anywhere] hover:text-brand"
      >
        {task.title}
      </button>
      <p className="mt-1 text-[14px] text-muted">{t(`today.oneThing.reason.${reason}`)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy.has(task.id)}
          onClick={() => onComplete(task)}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brandfg hover:brightness-110 disabled:opacity-60"
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          {t('today.oneThing.done')}
        </button>
        {timer?.taskId !== task.id && (
          <button
            type="button"
            onClick={() => startFocus(task.id, task.title, 15)}
            className={secondaryBtn}
          >
            <Timer className="w-4 h-4" aria-hidden="true" />
            {t('focus.start', { count: 15 })}
          </button>
        )}
        <SnoozeMenu task={task} />
        {tasks.length > 1 && (
          <button type="button" onClick={another} className={secondaryBtn}>
            <Shuffle className="w-4 h-4" aria-hidden="true" />
            {t('today.oneThing.another')}
          </button>
        )}
      </div>
    </section>
  );
}
