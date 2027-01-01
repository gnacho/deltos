import { useTranslation } from 'react-i18next';
import { CalendarArrowDown } from 'lucide-react';
import type { Task } from '@/data/types';
import { useData } from '@/data/data-context';
import { DateMenu, type DateOption } from '@/components/SnoozeMenu';
import { snoozeOptions, todayKey } from '@/lib/dates';
import { showToast } from '@/lib/toast-store';
import { fmtWeekday, parseISODate } from '@/i18n';

/**
 * Moves every task from earlier days at once, with undo. Recurring tasks stay:
 * a new date would shift the whole series.
 */
export function MoveAllMenu({ tasks }: { tasks: Task[] }) {
  const { t } = useTranslation();
  const data = useData();
  const movable = tasks.filter((tk) => tk.due_date !== null && tk.recurrence === null);
  if (movable.length < 2) return null;

  const move = async (option: DateOption) => {
    const before = movable.map((tk) => ({ id: tk.id, due_date: tk.due_date! }));
    const failed = () => showToast({ message: t('today.moveAll.error') });
    try {
      await data.rescheduleTasks(before.map(({ id }) => ({ id, due_date: option.date })));
      showToast({
        message: t('today.moveAll.done', {
          count: before.length,
          date: fmtWeekday(parseISODate(option.date)),
        }),
        duration: 10000,
        action: {
          label: t('common.undo'),
          onAction: async () => {
            await data.rescheduleTasks(before).catch(failed);
          },
        },
      });
    } catch {
      failed();
    }
  };

  return (
    <DateMenu
      options={[{ key: 'today', date: todayKey() }, ...snoozeOptions()]}
      onPick={(o) => void move(o)}
      className="shrink-0"
      buttonClassName="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[13px] font-medium text-muted hover:bg-surface2 hover:text-text"
      note={movable.length < tasks.length ? t('today.moveAll.recurring') : undefined}
    >
      <CalendarArrowDown className="w-4 h-4" aria-hidden="true" />
      {t('today.moveAll.action')}
    </DateMenu>
  );
}
