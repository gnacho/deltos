import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CornerDownLeft, Loader, RotateCw, X } from 'lucide-react';
import { useData } from '@/data/data-context';
import { useSession } from '@/auth/session-context';
import { inboxProject } from '@/lib/projects';

interface Captured {
  key: number;
  title: string;
  status: 'saving' | 'saved' | 'error';
}

/**
 * Quick capture: one line, Enter, straight to the inbox, and the field is ready
 * for the next one. It never waits for the network, and a line that could not
 * be saved stays visible with a retry instead of being lost.
 */
export function QuickCapture({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const data = useData();
  const { user } = useSession();
  const [text, setText] = useState('');
  const [items, setItems] = useState<Captured[]>([]);
  const nextKey = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const projects = data.getProjects();
  const target = inboxProject(projects) ?? projects[0];

  useEffect(() => {
    const before = document.activeElement;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [onClose]);

  const save = async (key: number, title: string) => {
    const mark = (status: Captured['status']) =>
      setItems((prev) => prev.map((i) => (i.key === key ? { ...i, status } : i)));
    mark('saving');
    try {
      await data.createTask({ project_id: target.id, title, column: 'nuevo', assignee_id: user.id });
      mark('saved');
    } catch {
      mark('error');
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const title = text.trim();
    if (!title || !target) return;
    const key = nextKey.current++;
    setItems((prev) => [{ key, title, status: 'saving' }, ...prev]);
    setText('');
    inputRef.current?.focus();
    void save(key, title);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-capture-title"
    >
      <div className="absolute inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-lg rounded-2xl border border-app bg-surface p-4 shadow-2xl">
        <div className="mb-3 flex items-center gap-3">
          <h2 id="quick-capture-title" className="flex-1 font-display text-[16px] font-bold">
            {t('capture.title')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface2"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={submit} className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={text}
            maxLength={200}
            enterKeyHint="done"
            autoComplete="off"
            aria-label={t('capture.title')}
            placeholder={t('capture.placeholder')}
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-app bg-surface2 px-3.5 py-2.5 text-[16px] outline-none focus:border-brand"
          />
          <button
            type="submit"
            disabled={!text.trim() || !target}
            aria-label={t('capture.add')}
            title={t('capture.add')}
            className="flex w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-brandfg hover:brightness-110 disabled:opacity-60"
          >
            <CornerDownLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
        <p className="mt-2 text-[13px] text-faint">{t('capture.hint')}</p>
        {items.length > 0 && (
          <ul aria-live="polite" className="mt-3 max-h-[35vh] space-y-1 overflow-y-auto nice-scroll">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-2 py-1 text-[14px]">
                {i.status === 'saving' && <Loader className="w-4 h-4 shrink-0 text-faint" aria-hidden="true" />}
                {i.status === 'saved' && <Check className="w-4 h-4 shrink-0 text-ok" aria-hidden="true" />}
                {i.status === 'error' && <X className="w-4 h-4 shrink-0 text-danger" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                {i.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => void save(i.key, i.title)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-brand hover:bg-brand/10"
                  >
                    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('common.retry')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
