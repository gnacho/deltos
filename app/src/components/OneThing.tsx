import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Shuffle, Timer, X } from 'lucide-react';
import type { Task } from '@/data/types';
import { useData } from '@/data/data-context';
import { useTaskModal } from '@/components/modal-context';
import { SnoozeMenu } from '@/components/SnoozeMenu';
import { pickOneThing } from '@/lib/one-thing';
import { fmtMinutes } from '@/i18n';
import { showToast } from '@/lib/toast-store';
import { startFocus, useFocusTimer } from '@/lib/focus-timer';

const FOCUS_MINUTES = 15;

const secondaryBtn =
  'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl text-[14px] font-medium text-muted hover:bg-surface2 hover:text-text';

/** "Just one thing": a single suggestion, why it was picked, and a way out. */
export function OneThing({
  tasks,
  today,
  busy,
  onComplete,
  onClose,
}: {
  tasks: Task[];
  today: string;
  busy: Set<string>;
  onComplete: (task: Task) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { openTask } = useTaskModal();
  const timer = useFocusTimer();
  const data = useData();
  const [ticking, setTicking] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);

  const pick = useMemo(() => {
    const fresh = tasks.filter((tk) => !skipped.includes(tk.id));
    // Everything skipped: start over rather than leaving the user with nothing.
    return pickOneThing(fresh.length > 0 ? fresh : tasks, today);
  }, [tasks, skipped, today]);

  if (!pick) return null;
  const { task, reason } = pick;

  const step = task.next_step;
  const tickStep = async (id: string) => {
    setTicking(id);
    try {
      await data.updateSubtask(task.id, id, { done: true });
    } catch {
      showToast({ message: t('task.subtaskUpdateError') });
    } finally {
      setTicking(null);
    }
  };

  const another = () =>
    setSkipped((prev) => {
      const next = [...prev.filter((id) => id !== task.id), task.id];
      return tasks.every((tk) => next.includes(tk.id)) ? [task.id] : next;
    });

  return (
    <section
      aria-labelledby="one-thing-title"
      className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 rounded-2xl border border-app bg-surface p-4 shadow-soft lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center lg:px-5"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <h2 id="one-thing-title" className="font-semibold text-brand">
            {t('today.oneThing.title')}
          </h2>
          <p className="text-muted">{t(`today.oneThing.reason.${reason}`)}</p>
        </div>
        <button
          type="button"
          onClick={() => openTask(task.id, 'tarea')}
          aria-label={t('today.openAria', { title: task.title })}
          className="mt-0.5 block w-full text-left font-display text-[20px] font-bold leading-snug [overflow-wrap:anywhere] hover:text-brand"
        >
          {task.title}
        </button>
        {step && (
          <div className="mt-2 flex items-start gap-2.5 text-[14px]">
            <button
              type="button"
              role="checkbox"
              aria-checked={ticking === step.id}
              aria-label={t('task.subtaskToggle', { title: step.title })}
              disabled={ticking !== null}
              onClick={() => void tickStep(step.id)}
              className={`group/step -m-1.5 shrink-0 p-1.5 ${ticking === step.id ? 'text-brand' : 'text-transparent'}`}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-md border border-brand group-hover/step:bg-brand/10">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>
            <p className="min-w-0 [overflow-wrap:anywhere]">
              <span className="text-muted">{t('today.oneThing.nextStep')}</span> {step.title}
            </p>
          </div>
        )}
      </div>
      <div className="col-span-2 row-start-2 flex flex-wrap gap-2 max-[400px]:gap-1.5 lg:col-span-1 lg:row-start-auto lg:flex-nowrap">
        <button
          type="button"
          disabled={busy.has(task.id)}
          onClick={() => onComplete(task)}
          className="inline-flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-brand px-3 max-[400px]:px-2 text-[14px] font-semibold text-brandfg hover:brightness-110 disabled:opacity-60 lg:flex-none lg:px-4"
        >
          <Check className="w-4 h-4 max-[400px]:hidden" aria-hidden="true" />
          {t('today.oneThing.done')}
        </button>
        {timer?.taskId !== task.id && (
          <button
            type="button"
            onClick={() => startFocus(task.id, task.title, FOCUS_MINUTES)}
            aria-label={t('focus.start', { count: FOCUS_MINUTES })}
            title={t('focus.start', { count: FOCUS_MINUTES })}
            className={`${secondaryBtn} flex-1 border border-app px-3 max-[400px]:gap-1.5 max-[400px]:px-2 lg:flex-none lg:px-4`}
          >
            <Timer className="w-4 h-4" aria-hidden="true" />
            {fmtMinutes(FOCUS_MINUTES)}
          </button>
        )}
        <SnoozeMenu task={task} />
      </div>
      <div className="col-start-2 row-start-1 -mr-2 -mt-1.5 flex items-center lg:col-start-auto lg:row-start-auto lg:mt-0">
        {tasks.length > 1 && (
          <button
            type="button"
            onClick={another}
            title={t('today.oneThing.another')}
            className={`${secondaryBtn} px-2.5`}
          >
            <Shuffle className="w-4 h-4" aria-hidden="true" />
            <span className="max-[400px]:sr-only">{t('today.oneThing.another')}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={`${t('common.close')}: ${t('today.oneThing.title')}`}
          title={t('common.close')}
          className={`${secondaryBtn} w-10 shrink-0`}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
