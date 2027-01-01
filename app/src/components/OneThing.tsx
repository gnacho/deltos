import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BatteryLow, Check, ListTree, Shuffle, Timer, X } from 'lucide-react';
import type { Task } from '@/data/types';
import { useData } from '@/data/data-context';
import { useTaskModal } from '@/components/modal-context';
import { Popover } from '@/components/Popover';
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
  const [onlySmall, setOnlySmall] = useState(false);

  const pick = useMemo(() => {
    const small = onlySmall ? tasks.filter((tk) => tk.size === 's') : [];
    const pool = small.length > 0 ? small : tasks;
    const fresh = pool.filter((tk) => !skipped.includes(tk.id));
    // Everything skipped: start over rather than leaving the user with nothing.
    return pickOneThing(fresh.length > 0 ? fresh : pool, today);
  }, [tasks, skipped, onlySmall, today]);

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

  const hasSmall = tasks.some((tk) => tk.size === 's' && tk.id !== task.id);
  const another = (small: boolean) => {
    setOnlySmall(small);
    setSkipped((prev) => {
      const next = [...prev.filter((id) => id !== task.id), task.id];
      return tasks.every((tk) => next.includes(tk.id)) ? [task.id] : next;
    });
  };

  const choice = (icon: ReactNode, label: string, onClick: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] hover:bg-surface2"
    >
      {icon}
      <span>{label}</span>
    </button>
  );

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
          <Popover
            title={t('today.oneThing.another')}
            className=""
            buttonClassName={`${secondaryBtn} px-2.5`}
            content={(close) => {
              const then = (action: () => void) => () => {
                close();
                action();
              };
              return (
                <div className="max-w-[calc(100vw-5.5rem)]">
                  {choice(
                    <Shuffle className="w-4 h-4 shrink-0 text-muted" aria-hidden="true" />,
                    t('today.oneThing.any'),
                    then(() => another(false)),
                  )}
                  {hasSmall &&
                    choice(
                      <BatteryLow className="w-4 h-4 shrink-0 text-muted" aria-hidden="true" />,
                      t('today.oneThing.smaller'),
                      then(() => another(true)),
                    )}
                  {choice(
                    <ListTree className="w-4 h-4 shrink-0 text-muted" aria-hidden="true" />,
                    t('today.oneThing.tooBig'),
                    then(() => openTask(task.id, 'tarea', true)),
                  )}
                </div>
              );
            }}
          >
            <Shuffle className="w-4 h-4" aria-hidden="true" />
            <span className="max-[400px]:sr-only">{t('today.oneThing.another')}</span>
          </Popover>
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
