import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Timer, X } from 'lucide-react';
import { useTaskModal } from '@/components/modal-context';
import { startFocus, stopFocus, useFocusTimer } from '@/lib/focus-timer';
import { showToast } from '@/lib/toast-store';

/** Floating countdown while a focus timer runs. Minutes only until the last
 *  one: a seconds counter all along is one more thing moving on screen. */
export function FocusTimerPill() {
  const { t } = useTranslation();
  const { openTask } = useTaskModal();
  const timer = useFocusTimer();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!timer) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer]);

  const left = timer ? Math.max(0, Math.ceil((timer.endsAt - now) / 1000)) : 0;
  const finished = timer !== null && timer.endsAt <= now;

  useEffect(() => {
    if (!timer || !finished) return;
    stopFocus();
    showToast({
      message: t('focus.finished', { title: timer.title }),
      duration: 0,
      action: { label: t('focus.more'), onAction: () => startFocus(timer.taskId, timer.title, 5) },
    });
  }, [timer, finished, t]);

  if (!timer || finished) return null;
  const label =
    left > 60
      ? t('focus.minutes', { count: Math.ceil(left / 60) })
      : t('focus.seconds', { count: left });

  return (
    <div className="fixed z-40 left-4 md:left-auto md:right-6 bottom-[calc(84px+env(safe-area-inset-bottom))] md:bottom-6 flex max-w-[min(280px,calc(100vw-6rem))] items-center gap-1 rounded-full border border-app bg-surface pl-3 pr-1 py-1 shadow-lg">
      <button
        type="button"
        onClick={() => openTask(timer.taskId)}
        className="flex min-w-0 items-center gap-2 py-1.5 text-left text-[13px]"
      >
        <Timer className="w-4 h-4 shrink-0 text-brand" aria-hidden="true" />
        <span className="tnum shrink-0 font-semibold">{label}</span>
        <span className="truncate text-muted">{timer.title}</span>
      </button>
      <button
        type="button"
        onClick={stopFocus}
        aria-label={t('focus.stop')}
        title={t('focus.stop')}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-faint hover:bg-surface2 hover:text-text"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
