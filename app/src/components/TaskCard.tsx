import { useRef, useState } from 'react';
import { Overlay } from '@/components/Overlay';
import { useTranslation } from 'react-i18next';
import { MessageCircle, Paperclip, Repeat, Archive, ArchiveRestore, ListTree } from 'lucide-react';
import type { ColumnId, Priority, Project, Task } from '@/data/types';
import { colorOf } from '@/lib/colors';
import { Avatar } from '@/components/Avatar';
import { PriorityBadge, TagChip } from '@/components/badges';
import { COLUMNS } from '@/lib/constants';
import { useSession } from '@/auth/session-context';

/** Color de punto por prioridad (indicador sin texto). */
const PRIORITY_DOT: Record<Priority, string> = {
  alta: 'bg-rose-500',
  media: 'bg-amber-500',
  baja: 'bg-slate-400',
};

/** Punto de prioridad: solo color, el texto va en el tooltip/aria. */
function PriorityDot({ priority }: { priority: Priority }) {
  const { t } = useTranslation();
  const label = t(`priority.${priority}`);
  return (
    <span
      className={`w-2 h-2 rounded-full ${PRIORITY_DOT[priority]}`}
      title={label}
      aria-label={label}
      role="img"
    />
  );
}

interface CardProps {
  task: Task;
  project: Project | undefined;
  index: number;
  onOpen: (id: string) => void;
  onMove?: (id: string, toCol: ColumnId) => void;
  /** Tabindex roving del tablero (el foco de teclado salta entre tarjetas). */
  tabIndex?: number;
  /** Tarea archivada: sin drag, con acción de desarchivar. */
  archived?: boolean;
  /** Archivado manual (solo tarjetas en Hecho). */
  onArchive?: (id: string) => void;
  onUnarchive?: (id: string) => void;
}

/** Tarjeta desktop (compacta): prioridad encima del título, etiquetas,
 *  nombre del proyecto con acento (sin punto), adjuntos a la derecha debajo
 *  del título y contadores al pie. Es un div role=button (no un <button>)
 *  para poder anidar las acciones de archivar/desarchivar sin elementos
 *  interactivos anidados inválidos. */
export function TaskCard({ task, project, index, onOpen, tabIndex = 0, archived, onArchive, onUnarchive }: CardProps) {
  const { t } = useTranslation();
  const { user: me } = useSession();
  const done = task.column === 'hecho';
  const delay = Math.min(index, 10) * 40;
  const canArchive = !archived && done && onArchive !== undefined;
  const threshold = me.anti_slip_threshold ?? 3;
  const dragged = threshold > 0 && task.slips >= threshold;
  return (
    <div
      role="button"
      tabIndex={tabIndex}
      data-task={archived ? undefined : task.id}
      data-archived={archived ? task.id : undefined}
      draggable={!archived}
      onClick={() => onOpen(task.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(task.id);
        }
      }}
      style={{ animationDelay: `${delay}ms` }}
      className={`card w-full text-left rounded-2xl bg-surface border border-app shadow-soft p-3.5 transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        done ? 'opacity-60' : ''
      } ${archived ? 'opacity-50 bg-surface2/60' : ''}`}
    >
      {/* Fila superior: prioridad / aplazada / proyecto (izq) + asignado (dcha) */}
      {(task.priority || task.assignee || dragged || project) && (
        <div className="flex items-center gap-1.5 mb-1.5">
          {task.priority && <PriorityDot priority={task.priority} />}
          {dragged && (
            <ListTree
              className="w-3.5 h-3.5 shrink-0 text-faint"
              aria-label={t('task.dragged', { count: task.slips })}
              role="img"
            />
          )}
          {project ? (
            <span className={`min-w-0 truncate text-[11px] font-medium ${colorOf(project.color).text}`}>
              {project.name}
            </span>
          ) : (
            !task.priority && !dragged && <span className="w-2" aria-hidden="true" />
          )}
          {task.assignee && (
            <span className="ml-auto shrink-0">
              <Avatar name={task.assignee.username} color={task.assignee.color} />
            </span>
          )}
        </div>
      )}
      <h3 className={`text-[15px] font-medium leading-snug ${done ? 'line-through decoration-1' : ''}`}>
        {task.title}
      </h3>
      {task.labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {task.labels.map((l) => (
            <TagChip key={l.id} label={l} />
          ))}
        </div>
      )}
      {/* Línea inferior de iconos: adjuntos, comentarios, recurrencia (izq) y
          acciones de archivo (dcha) */}
      {(task.counts.attachments > 0 ||
        task.counts.comments > 0 ||
        task.recurrence ||
        canArchive ||
        (archived && onUnarchive)) && (
        <div className="flex items-center justify-between gap-2 mt-2.5">
          <span className="tnum flex items-center gap-2.5 text-xs text-faint">
            {task.counts.attachments > 0 && (
              <Paperclip
                className="w-3.5 h-3.5"
                aria-hidden="true"
                aria-label={t('task.tabs.adjuntos')}
              />
            )}
            {task.counts.comments > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                {task.counts.comments}
              </span>
            )}
            {task.recurrence && (
              <span className="inline-flex items-center" title={t('task.recurrence')}>
                <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            )}
          </span>
          <span className="flex items-center gap-2">
            {canArchive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive(task.id);
                }}
                className="w-7 h-7 -mr-1 rounded-lg text-faint hover:bg-surface2 hover:text-muted flex items-center justify-center"
                aria-label={t('task.archiveAria', { title: task.title })}
                title={t('task.archive')}
              >
                <Archive className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {archived && onUnarchive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUnarchive(task.id);
                }}
                className="w-7 h-7 -mr-1 rounded-lg text-faint hover:bg-surface2 hover:text-muted flex items-center justify-center"
                aria-label={t('task.unarchiveAria', { title: task.title })}
                title={t('task.unarchive')}
              >
                <ArchiveRestore className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

/** Tarjeta MÓVIL simplificada: título (17px/600, 2 líneas), proyecto (dot+nombre), prioridad. */
export function TaskCardMobile({ task, project, index, onOpen, onMove, archived, onArchive, onUnarchive }: CardProps) {
  const { t } = useTranslation();
  const done = task.column === 'hecho';
  const delay = Math.min(index, 10) * 40;
  const [showMove, setShowMove] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moved = useRef(false);

  const clearTimer = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  };

  const onTouchStart = () => {
    moved.current = false;
    timer.current = setTimeout(() => {
      setShowMove(true);
      timer.current = null;
    }, 500);
  };

  const onTouchMove = () => {
    moved.current = true;
    clearTimer();
  };

  const onTouchEnd = () => {
    clearTimer();
  };

  const handleMove = (toCol: ColumnId) => {
    setShowMove(false);
    if (onMove && toCol !== task.column) onMove(task.id, toCol);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          if (moved.current) { moved.current = false; return; }
          onOpen(task.id);
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{ animationDelay: `${delay}ms` }}
        className={`card w-full text-left rounded-2xl bg-surface border border-app shadow-soft px-4 py-3.5 min-h-[64px] flex flex-col justify-center gap-2 ${
          done ? 'opacity-60' : ''
        } ${archived ? 'opacity-50 bg-surface2/60' : ''}`}
      >
        <h3
          className={`text-[17px] font-semibold leading-snug line-clamp-2 ${done ? 'line-through decoration-1' : ''}`}
        >
          {task.title}
        </h3>
        <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
          {project && (
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${colorOf(project.color).dot}`}
                aria-hidden="true"
              />
              <span className="text-[13px] text-muted truncate">{project.name}</span>
            </span>
          )}
          {task.priority && (
            <span className="text-[12px]">
              <PriorityBadge priority={task.priority} big />
            </span>
          )}
          {task.recurrence && (
            <span className="text-[12px] text-muted" title={t('task.recurrence')}>
              <Repeat className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
        </div>
      </button>

      {/* Archivada (móvil): acción de desarchivar bajo la tarjeta */}
      {archived && onUnarchive && (
        <button
          type="button"
          onClick={() => onUnarchive(task.id)}
          className="mt-1 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-app bg-surface px-3 py-2 text-[13px] font-medium text-muted hover:text-text"
        >
          <ArchiveRestore className="w-4 h-4" aria-hidden="true" />
          {t('task.unarchive')}
        </button>
      )}

      {showMove && onMove && (
        <Overlay>
        <div className="fixed inset-0 z-50 flex items-end justify-center pb-6" onClick={() => setShowMove(false)}>
          <div className="absolute inset-0 bg-black/20" />
          <div
            className="relative z-10 mx-4 w-full max-w-sm rounded-2xl bg-surface border border-app shadow-xl p-4 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[13px] font-semibold text-muted mb-1">{t('board.moveTo')}</p>
            {COLUMNS.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => handleMove(col.id)}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium transition-colors ${
                  col.id === task.column
                    ? 'bg-surface2 text-muted cursor-default'
                    : 'hover:bg-surface2 active:bg-surface2'
                }`}
                disabled={col.id === task.column}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${colorOf(col.color).dot}`} aria-hidden="true" />
                {col.id === task.column ? `\u2713 ${t(`columns.${col.id}`)}` : t(`columns.${col.id}`)}
                {col.id === task.column && <span className="text-[12px] text-muted ml-auto">{t('board.current')}</span>}
              </button>
            ))}
            {task.column === 'hecho' && onArchive && (
              <button
                type="button"
                onClick={() => {
                  setShowMove(false);
                  onArchive(task.id);
                }}
                className="w-full mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium hover:bg-surface2 active:bg-surface2"
              >
                <Archive className="w-4 h-4 text-muted" aria-hidden="true" />
                {t('task.archive')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMove(false)}
              className="w-full mt-2 rounded-xl px-3 py-2.5 text-center text-[14px] font-medium text-muted hover:bg-surface2"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
        </Overlay>
      )}
    </div>
  );
}
