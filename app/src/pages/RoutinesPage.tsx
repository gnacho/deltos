import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Pause, Play, Repeat, Settings2 } from 'lucide-react';
import { apiFetch, apiPost } from '@/data/api-client';
import { useData } from '@/data/data-context';
import { apiErrorText } from '@/lib/errors';
import { useTaskModal } from '@/components/modal-context';
import { colorOf } from '@/lib/colors';
import { projectDisplayName } from '@/lib/projects';
import { intlLocale } from '@/i18n';
import { dayKey, daysBetween, todayKey } from '@/lib/dates';
import type { TaskRecurrence } from '@/data/types';

type RoutineStatus = 'open' | 'paused' | 'waiting';

interface RecurringSeries {
  group_id: string;
  title: string;
  project: { id: string; name: string; color: string };
  recurrence: TaskRecurrence;
  active_task_id: string | null;
  next_due: string | null;
  status: RoutineStatus;
  effective_interval_days: number;
  last_completed_at: number | null;
}

interface RecurringResponse {
  series: RecurringSeries[];
}

type Group = 'due' | 'later' | 'paused';
const GROUPS: Group[] = ['due', 'later', 'paused'];

interface Row {
  series: RecurringSeries;
  /** Days until the next one; null without a date. */
  due: number | null;
  /** Days since it was last done; null if never. */
  ago: number | null;
  /** 1 when just done, 0 once it is due. */
  level: number;
}

function toRow(series: RecurringSeries, today: string): Row {
  const due = series.next_due ? daysBetween(today, series.next_due) : null;
  const ago =
    series.last_completed_at === null
      ? null
      : Math.max(0, daysBetween(dayKey(new Date(series.last_completed_at)), today));
  const span = ago === null ? series.effective_interval_days : ago + (due ?? 0);
  return {
    series,
    due,
    ago,
    level: due === null || due <= 0 ? 0 : Math.min(1, due / Math.max(1, span)),
  };
}

function groupOf({ series, due }: Row): Group {
  if (series.status === 'paused') return 'paused';
  return due !== null && due <= 0 ? 'due' : 'later';
}

/** Full when the task has just been done, and runs down until it is due. */
function FreshBar({ level }: { level: number }) {
  const color = level > 0.5 ? 'bg-brand' : level > 0.2 ? 'bg-amber-400' : 'bg-amber-500';
  return (
    <span className="mt-2 block h-2 overflow-hidden rounded-full bg-surface2" aria-hidden="true">
      <span
        className={`block h-full rounded-full ${color}`}
        style={{ width: `${Math.max(4, level * 100)}%` }}
      />
    </span>
  );
}

export default function RoutinesPage() {
  const { t } = useTranslation();
  const { openTask } = useTaskModal();
  const data = useData();
  const [series, setSeries] = useState<RecurringSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<RecurringResponse>('/api/tasks/recurring');
      setSeries(res.series);
    } catch (err) {
      setError(apiErrorText(err, t('routines.loadError')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    // Also when tasks change, e.g. after undoing a completion.
  }, [load, data]);

  const grouped = useMemo(() => {
    const today = todayKey();
    const rows = series
      .map((s) => toRow(s, today))
      .sort(
        (a, b) =>
          Number(a.due === null) - Number(b.due === null) ||
          a.level - b.level ||
          (a.due ?? 0) - (b.due ?? 0),
      );
    return GROUPS.map((key) => ({ key, rows: rows.filter((r) => groupOf(r) === key) })).filter(
      (g) => g.rows.length > 0,
    );
  }, [series]);

  const when = (days: number) =>
    new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' }).format(days, 'day');
  const describe = ({ due, ago }: Row) =>
    [
      ago === null ? t('routines.neverDone') : t('routines.lastDone', { when: when(-ago) }),
      due === null
        ? t('routines.noDue')
        : due <= 0
          ? t('routines.dueNow')
          : t('routines.dueIn', { when: when(due) }),
    ].join(' · ');

  const withBusy = (id: string, fn: () => Promise<void>) => {
    setBusy((prev) => new Set(prev).add(id));
    return fn().finally(() => {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    });
  };

  const complete = (s: RecurringSeries) => {
    if (!s.active_task_id) return;
    void withBusy(`complete-${s.group_id}`, async () => {
      await data.moveTask(s.active_task_id!, 'hecho', 0);
      await load();
    });
  };

  const pause = (s: RecurringSeries) => {
    void withBusy(`pause-${s.group_id}`, async () => {
      await apiPost(`/api/tasks/recurring/${s.group_id}/pause`, {});
      await load();
    });
  };

  const resume = (s: RecurringSeries) => {
    void withBusy(`resume-${s.group_id}`, async () => {
      await apiPost(`/api/tasks/recurring/${s.group_id}/resume`, {});
      await load();
    });
  };

  const edit = (s: RecurringSeries) => {
    if (!s.active_task_id) return;
    openTask(s.active_task_id, 'tarea');
  };

  const projectDot = (p: { color: string }) => (
    <span
      className={`w-1.5 h-10 rounded-full shrink-0 ${colorOf(p.color).dot}`}
      aria-hidden="true"
    />
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 lg:pt-7">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display font-bold text-2xl lg:text-[28px] tracking-tight">
            {t('routines.title')}
          </h1>
          <p className="text-sm text-muted mt-0.5">{t('routines.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Repeat className="w-5 h-5 text-faint" aria-hidden="true" />
          <span className="text-[13px] text-muted">{series.length}</span>
        </div>
      </div>

      {loading && (
        <p className="text-sm text-muted animate-pulse" role="status">
          {t('common.loading')}
        </p>
      )}

      {!loading && error && (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}

      {!loading && series.length === 0 && !error && (
        <p className="rounded-2xl border border-dashed border-app px-4 py-6 text-center text-[14px] text-muted">
          {t('routines.empty')}
        </p>
      )}

      <div className="space-y-8">
        {grouped.map(({ key, rows }) => (
          <section key={key} aria-labelledby={`routines-group-${key}`}>
            <h2 id={`routines-group-${key}`} className="flex items-center gap-3 mb-3">
              <span className="text-[12px] font-semibold tracking-wide uppercase text-faint">
                {t(`routines.groups.${key}`)}
              </span>
              <span
                className="flex-1 h-px"
                style={{ backgroundColor: 'var(--border)' }}
                aria-hidden="true"
              />
            </h2>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {rows.map((row) => {
                const s = row.series;
                return (
                  <div
                    key={s.group_id}
                    className="rounded-2xl bg-surface border border-app shadow-soft px-4 py-3 flex items-center gap-3"
                  >
                    {projectDot(s.project)}
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-medium leading-snug truncate">
                        {s.title}
                      </span>
                      <span className="sr-only">{projectDisplayName(s.project, t)}</span>
                      {key !== 'paused' && row.due !== null && <FreshBar level={row.level} />}
                      <span className="mt-1.5 block text-[12px] text-muted">{describe(row)}</span>
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {s.status === 'open' && s.active_task_id && (
                        <button
                          type="button"
                          title={t('routines.complete')}
                          aria-label={t('routines.completeAria', { title: s.title })}
                          disabled={busy.has(`complete-${s.group_id}`)}
                          onClick={() => complete(s)}
                          className="p-1.5 rounded-lg text-faint hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-50 transition-colors"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}

                      {s.status !== 'paused' ? (
                        <button
                          type="button"
                          title={t('routines.pause')}
                          aria-label={t('routines.pauseAria', { title: s.title })}
                          disabled={busy.has(`pause-${s.group_id}`)}
                          onClick={() => pause(s)}
                          className="p-1.5 rounded-lg text-faint hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10 disabled:opacity-50 transition-colors"
                        >
                          <Pause className="w-4 h-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          title={t('routines.resume')}
                          aria-label={t('routines.resumeAria', { title: s.title })}
                          disabled={busy.has(`resume-${s.group_id}`)}
                          onClick={() => resume(s)}
                          className="p-1.5 rounded-lg text-faint hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-50 transition-colors"
                        >
                          <Play className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}

                      {s.active_task_id && (
                        <button
                          type="button"
                          title={t('routines.edit')}
                          aria-label={t('routines.editAria', { title: s.title })}
                          onClick={() => edit(s)}
                          className="p-1.5 rounded-lg text-faint hover:text-brand hover:bg-brand/10 transition-colors"
                        >
                          <Settings2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
