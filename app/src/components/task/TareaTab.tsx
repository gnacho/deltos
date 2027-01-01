import { useState } from 'react';
import type { TaskDetail } from '@/data/types';
import { useData } from '@/data/data-context';
import { useSession } from '@/auth/session-context';
import { useTranslation } from 'react-i18next';
import { ListTree } from 'lucide-react';
import { SnoozeMenu } from '@/components/SnoozeMenu';
import { SubtaskList } from '@/components/task/SubtaskList';
import { TaskFields, type TaskFieldsValue } from '@/components/task/TaskFields';
import { TaskFooter } from '@/components/task/TaskFooter';
import { useTaskText } from '@/components/task/useTaskText';

/** Pestaña Tarea: lectura y escritura limpias con solo el título y la
 *  descripción, y el pie con Eliminar (izquierda, doble confirmación),
 *  Cancelar y Guardar destacado. Si la tarea se aplaza una y otra vez
 *  (issue #255), un aviso ofrece partirla ahí mismo o moverla (#412). */
export function TareaTab({
  detail,
  split = false,
  onClose,
}: {
  detail: TaskDetail;
  split?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const data = useData();
  const { user: me } = useSession();
  const task = detail.task;
  const text = useTaskText(task);
  const threshold = me.anti_slip_threshold ?? 3;
  const [splitting, setSplitting] = useState(split);
  const dragged = threshold > 0 && task.slips >= threshold;

  const value: TaskFieldsValue = {
    title: text.title,
    description: text.description,
    project_id: task.project_id,
    priority: task.priority,
    assignee_id: task.assignee_id,
    due_date: task.due_date,
    recurrence: task.recurrence,
    labelIds: task.labels.map((l) => l.id),
    size: task.size,
  };

  const onFieldsChange = (p: Partial<TaskFieldsValue>) => {
    if (p.title !== undefined) {
      text.setTitle(p.title);
      return;
    }
    if (p.description !== undefined) {
      text.setDescription(p.description);
    }
  };

  return (
    <>
      {(dragged || split) && (
        <div className="mb-4 rounded-xl border border-app bg-surface2 px-3.5 py-3">
          <p className="text-[14px] text-text">
            {split ? t('task.split') : t('task.draggedBanner', { count: task.slips })}
          </p>
          {splitting ? (
            <div className="mt-3">
              <SubtaskList taskId={task.id} subtasks={detail.subtasks ?? []} autoFocus />
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSplitting(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brandfg hover:brightness-110"
              >
                <ListTree className="w-4 h-4" aria-hidden="true" />
                {t('task.split')}
              </button>
              <button
                type="button"
                onClick={() => void data.doTodayTask(task.id)}
                className="inline-flex h-10 items-center rounded-xl border border-app bg-surface px-4 text-[14px] font-medium text-muted hover:text-text"
              >
                {t('task.doToday')}
              </button>
              <SnoozeMenu task={task} />
            </div>
          )}
        </div>
      )}
      <TaskFields
        value={value}
        onChange={onFieldsChange}
        onTextCommit={(field) => (field === 'title' ? text.commitTitle() : text.commitDescription())}
        titleError={text.titleError}
        idPrefix="tt"
        projects={data.getProjects()}
        labels={data.getLabels()}
        users={data.getProject(task.project_id)?.members ?? data.getUsers()}
        showFieldRows={false}
      >
        <TaskFooter
          taskId={task.id}
          onClose={onClose}
          saveState={text.saveState}
          prominentSave
        />
      </TaskFields>
    </>
  );
}
