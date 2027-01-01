import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarArrowDown } from 'lucide-react';
import type { Task } from '@/data/types';
import { useData } from '@/data/data-context';
import { snoozeOptions, type SnoozeOption } from '@/lib/dates';
import { showToast } from '@/lib/toast-store';
import { fmtWeekday, parseISODate } from '@/i18n';

/** "Not today": moves the due date in two taps and can always be undone. */
export function SnoozeMenu({ task, compact }: { task: Task; compact?: boolean }) {
  const { t } = useTranslation();
  const data = useData();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const snooze = async (option: SnoozeOption) => {
    setOpen(false);
    const before = task.due_date;
    const failed = () => showToast({ message: t('today.snoozeError', { title: task.title }) });
    try {
      await data.patchTask(task.id, { due_date: option.date });
      showToast({
        message: t('today.snoozed', { date: fmtWeekday(parseISODate(option.date)) }),
        action: {
          label: t('common.undo'),
          onAction: async () => {
            await data.patchTask(task.id, { due_date: before }).catch(failed);
          },
        },
      });
    } catch {
      failed();
    }
  };

  return (
    <div className={`relative ${compact ? 'shrink-0' : 'flex-1 lg:flex-none'}`} ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('today.notTodayAria', { title: task.title })}
        title={t('today.notToday')}
        onClick={() => setOpen((v) => !v)}
        className={
          compact
            ? 'p-1.5 rounded-lg text-faint hover:text-text hover:bg-surface2 transition-colors'
            : 'inline-flex h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-app bg-surface px-3 max-[400px]:px-2 lg:px-4 text-[14px] font-medium text-muted hover:bg-surface2 hover:text-text'
        }
      >
        <CalendarArrowDown
          className={`w-4 h-4 ${compact ? '' : 'max-[400px]:hidden'}`}
          aria-hidden="true"
        />
        {!compact && t('today.notToday')}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1.5 w-max min-w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-app bg-surface py-1 shadow-2xl"
        >
          {snoozeOptions().map((o) => (
            <button
              key={o.key}
              type="button"
              role="menuitem"
              onClick={() => void snooze(o)}
              className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[14px] hover:bg-surface2"
            >
              <span>{t(`today.snooze.${o.key}`)}</span>
              <span className="whitespace-nowrap text-[12px] text-faint">
                {fmtWeekday(parseISODate(o.date))}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
