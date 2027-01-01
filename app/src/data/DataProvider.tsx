import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  apiDelete,
  apiFetch,
  apiPatch,
  apiPost,
  apiPut,
  apiUpload,
  getGamificationSummary,
  getDecisions as apiGetDecisions,
  createDecision as apiCreateDecision,
  getDecisionDetail as apiGetDecisionDetail,
  patchDecision as apiPatchDecision,
  deleteDecision as apiDeleteDecision,
  addSolution as apiAddSolution,
  patchSolution as apiPatchSolution,
  deleteSolution as apiDeleteSolution,
  voteDecision as apiVoteDecision,
  unvoteDecision as apiUnvoteDecision,
  chooseDecision as apiChooseDecision,
  reopenDecision as apiReopenDecision,
  addDecisionComment as apiAddDecisionComment,
  uploadDecisionAttachment as apiUploadDecisionAttachment,
  deleteDecisionAttachment as apiDeleteDecisionAttachment,
} from './api-client';
import {
  DataContext,
  type ConnectionStatus,
  type CreateProjectInput,
  type CreateTaskInput,
  type DataApi,
  type UpdateProjectInput,
} from './data-context';
import type {
  Bootstrap,
  Expense,
  ExpenseDetail,
  ExpenseInput,
  ExpensePatch,
  GamificationSummary,
  Label,
  Project,
  ProjectMember,
  Task,
  TaskDetail,
  TaskPatch,
  TaskRecurrence,
  DecisionDetail,
  DecisionInput,
  DecisionListItem,
  DecisionPatch,
} from './types';
import i18n from '@/i18n';
import { showToast } from '@/lib/toast-store';
import { fireConfetti } from '@/lib/confetti';

/**
 * Capa de datos desacoplada (contrato síncrono):
 * - bootstrapRef: UNA llamada /api/bootstrap con todo el tablero.
 * - SSE /api/events: eventos NOMBRADOS `<dominio>.changed` (task.changed,
 *   project.changed, …) con id monótono → refetch (debounce) del bootstrap y
 *   de los detalles cacheados. `sync.resync` (reconexión con eventos
 *   perdidos) → refetch total inmediato. El heartbeat es un comentario
 *   `: ping` (no es evento: no se escucha; el estado conectado/reconectando
 *   se deriva de onopen/onerror de EventSource).
 * - Detalles de tarea: caché en ref + pending anti-duplicados; el getter es
 *   síncrono (devuelve el último conocido) y bump() re-renderiza al completar.
 * - value = useMemo([version, connectionStatus]) con closures NUEVAS: los
 *   useMemo de los consumidores recomputan al cambiar los datos.
 */

/** Eventos de dominio del hub SSE (server-go/internal/api/server.go). */
const SSE_CHANGED_EVENTS = [
  'task.changed',
  'project.changed',
  'label.changed',
  'comment.changed',
  'attachment.changed',
  'user.changed',
  'settings.changed',
  'expenses.changed',
  'decision.changed',
] as const;

/**
 * Evento window que avisa de cambios de gamificación (puntos, recompensas,
 * canjes). Lo escucha el RewardsPanel para refrescar su lista en vivo; el
 * saldo del PointsBadge viaja por el propio contexto (getGamificationSummary).
 */
export const GAMIFICATION_EVENT = 'deltos-gamification.changed';
export function DataProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('reconnecting');
  const [ready, setReady] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const bootstrapRef = useRef<Bootstrap | null>(null);
  const detailCache = useRef(new Map<string, TaskDetail>());
  const detailPending = useRef(new Set<string>());
  const bootstrapInFlight = useRef<Promise<void> | null>(null);
  const expensesRef = useRef<Expense[]>([]);
  const expensesInFlight = useRef<Promise<void> | null>(null);
  const expenseDetailCache = useRef(new Map<string, ExpenseDetail>());
  const expenseDetailPending = useRef(new Set<string>());
  const gamRef = useRef<GamificationSummary | null>(null);
  const gamInFlight = useRef<Promise<void> | null>(null);
  const decisionsRef = useRef<DecisionListItem[]>([]);
  const decisionsInFlight = useRef<Promise<void> | null>(null);
  const decisionDetailCache = useRef(new Map<string, DecisionDetail>());
  const decisionDetailPending = useRef(new Set<string>());
  const mounted = useRef(true);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const fetchBootstrap = useCallback(async (): Promise<void> => {
    if (bootstrapInFlight.current) return bootstrapInFlight.current;
    const p = (async () => {
      try {
        const data = await apiFetch<Bootstrap>('/api/bootstrap');
        if (!mounted.current) return;
        bootstrapRef.current = data;
        setReady(true);
        setBootstrapError(null);
        bump();
      } catch (err) {
        if (!mounted.current) return;
        setBootstrapError(err instanceof Error ? err.message : String(err));
        bump();
      } finally {
        bootstrapInFlight.current = null;
      }
    })();
    bootstrapInFlight.current = p;
    return p;
  }, [bump]);

  const fetchExpenses = useCallback(async (): Promise<void> => {
    if (expensesInFlight.current) return expensesInFlight.current;
    const p = (async () => {
      try {
        const data = await apiFetch<{ expenses: Expense[] }>('/api/expenses');
        if (!mounted.current) return;
        expensesRef.current = data.expenses;
        bump();
      } catch {
        /* plugin off → 404, expenses stay as [] */
        if (!mounted.current) return;
        expensesRef.current = [];
        bump();
      } finally {
        expensesInFlight.current = null;
      }
    })();
    expensesInFlight.current = p;
    return p;
  }, [bump]);

  /* Resumen de gamificación: mismo patrón que los gastos (caché en ref +
     anti-duplicados). Un fallo deja el último valor conocido. */
  const fetchGamification = useCallback(async (): Promise<void> => {
    if (gamInFlight.current) return gamInFlight.current;
    const p = (async () => {
      try {
        const data = await getGamificationSummary();
        if (!mounted.current) return;
        gamRef.current = data;
        bump();
      } catch {
        /* se reintenta con el próximo evento SSE o al abrir el panel */
      } finally {
        gamInFlight.current = null;
      }
    })();
    gamInFlight.current = p;
    return p;
  }, [bump]);

  const fetchDecisions = useCallback(async (): Promise<void> => {
    if (decisionsInFlight.current) return decisionsInFlight.current;
    const p = (async () => {
      try {
        const data = await apiGetDecisions();
        if (!mounted.current) return;
        decisionsRef.current = data.decisions;
        bump();
      } catch {
        /* se reintenta con el próximo evento SSE */
      } finally {
        decisionsInFlight.current = null;
      }
    })();
    decisionsInFlight.current = p;
    return p;
  }, [bump]);

  const fetchDetail = useCallback(
    async (id: string): Promise<void> => {
      if (detailPending.current.has(id)) return;
      detailPending.current.add(id);
      try {
        const detail = await apiFetch<TaskDetail>(`/api/tasks/${encodeURIComponent(id)}`);
        if (!mounted.current) return;
        detailCache.current.set(id, detail);
        bump();
      } catch {
        /* el detalle se reintentará al reabrir o con el próximo cambio SSE */
      } finally {
        detailPending.current.delete(id);
      }
    },
    [bump],
  );

  const fetchDecisionDetail = useCallback(
    async (id: string): Promise<void> => {
      if (decisionDetailPending.current.has(id)) return;
      decisionDetailPending.current.add(id);
      try {
        const detail = await apiGetDecisionDetail(id);
        if (!mounted.current) return;
        decisionDetailCache.current.set(id, detail);
        bump();
      } catch {
        /* se reintenta al reabrir */
      } finally {
        decisionDetailPending.current.delete(id);
      }
    },
    [bump],
  );

  const fetchExpenseDetail = useCallback(
    async (id: string): Promise<void> => {
      if (expenseDetailPending.current.has(id)) return;
      expenseDetailPending.current.add(id);
      try {
        const detail = await apiFetch<ExpenseDetail>(
          `/api/expenses/${encodeURIComponent(id)}/detail`,
        );
        if (!mounted.current) return;
        expenseDetailCache.current.set(id, detail);
        bump();
      } catch {
        /* se reintenta al reabrir */
      } finally {
        expenseDetailPending.current.delete(id);
      }
    },
    [bump],
  );

  /* Refetch tras mutaciones propias y eventos SSE (debounce para ráfagas). */
  const sseTimer = useRef<number | null>(null);
  const refreshAll = useCallback(() => {
    void fetchBootstrap();
    void fetchExpenses();
    void fetchDecisions();
    for (const id of detailCache.current.keys()) void fetchDetail(id);
    for (const id of expenseDetailCache.current.keys()) void fetchExpenseDetail(id);
    for (const id of decisionDetailCache.current.keys()) void fetchDecisionDetail(id);
  }, [
    fetchBootstrap,
    fetchExpenses,
    fetchDecisions,
    fetchDetail,
    fetchExpenseDetail,
    fetchDecisionDetail,
  ]);

  const scheduleRefresh = useCallback(() => {
    if (sseTimer.current !== null) window.clearTimeout(sseTimer.current);
    sseTimer.current = window.setTimeout(() => {
      sseTimer.current = null;
      refreshAll();
    }, 250);
  }, [refreshAll]);

  /* Cambios de gamificación: refetch del resumen + aviso al RewardsPanel. */
  const onGamificationChanged = useCallback(() => {
    void fetchGamification();
    window.dispatchEvent(new Event(GAMIFICATION_EVENT));
  }, [fetchGamification]);

  /* Bootstrap inicial + SSE */
  useEffect(() => {
    mounted.current = true;
    void fetchBootstrap();
    void fetchExpenses();
    void fetchGamification();
    void fetchDecisions();

    let es: EventSource | null = null;
    let failures = 0;
    let retryTimer: number | null = null;

    const connect = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        failures = 0;
        setConnectionStatus('connected');
      };
      /* Cambios de dominio: refetch con debounce (ráfagas de una mutación). */
      for (const ev of SSE_CHANGED_EVENTS) es.addEventListener(ev, scheduleRefresh);
      /* Gamificación: no toca el bootstrap; solo su resumen. */
      es.addEventListener('gamification.changed', onGamificationChanged);
      /* Reconexión con eventos perdidos: refetch total (bootstrap + detalle
         abierto), inmediato — los eventos no llevan datos, solo avisan. */
      es.addEventListener('sync.resync', refreshAll);
      es.onerror = () => {
        setConnectionStatus('reconnecting');
        failures += 1;
        /* EventSource reintenta solo; tras 3 fallos, backoff manual */
        if (failures >= 3 && es) {
          es.close();
          retryTimer = window.setTimeout(connect, 5000);
          failures = 0;
        }
      };
    };
    connect();

    return () => {
      mounted.current = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (sseTimer.current !== null) window.clearTimeout(sseTimer.current);
      es?.close();
    };
    /* Todas estas identidades son estables: cada fetch* es un useCallback con
       deps [bump], y bump es useCallback(..., []). Añadir fetchExpenses no
       cambia cuántas veces corre este efecto, que monta el EventSource y pone
       mounted.current a false al limpiar. */
  }, [
    fetchBootstrap,
    fetchExpenses,
    fetchGamification,
    fetchDecisions,
    scheduleRefresh,
    refreshAll,
    onGamificationChanged,
  ]);

  /* --- Mutaciones: API + refresco de cachés --- */

  const createTask = useCallback(
    async (input: CreateTaskInput): Promise<Task> => {
      const res = await apiPost<{ task: Task }>('/api/tasks', input);
      await fetchBootstrap();
      return res.task;
    },
    [fetchBootstrap],
  );

  const patchTask = useCallback(
    async (id: string, patch: TaskPatch): Promise<void> => {
      await apiPatch<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, patch);
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [fetchBootstrap, fetchDetail],
  );

  const rescheduleTasks = useCallback(
    async (items: { id: string; due_date: string }[]): Promise<void> => {
      await apiPost('/api/tasks/reschedule', { items });
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const doTodayTask = useCallback(
    async (id: string): Promise<void> => {
      await apiPost<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}/do-today`, {});
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [fetchBootstrap, fetchDetail],
  );

  const parseTaskText = useCallback(async (text: string, lang: 'es' | 'en') => {
    return apiPost<{
      parsed: boolean;
      due_date?: string | null;
      recurrence?: TaskRecurrence | null;
      cleanedTitle?: string;
    }>('/api/tasks/parse', { text, lang });
  }, []);

  const parseExpenseText = useCallback(async (text: string, lang: 'es' | 'en') => {
    return apiPost<{
      parsed: boolean;
      spent_at?: string | null;
      amount_cents?: number | null;
      cleanedTitle?: string;
    }>('/api/expenses/parse', { text, lang });
  }, []);

  /** Runs a request that completes a task, then celebrates and offers undo. */
  const completing = useCallback(
    async (id: string, request: () => Promise<{ next_id?: string | null }>): Promise<void> => {
      const before = bootstrapRef.current?.tasks.find((tk) => tk.id === id);
      const res = await request();
      // Los puntos los concede el server.
      if (before?.column !== 'hecho') {
        fireConfetti();
        void fetchGamification();
      }
      if (before && before.column !== 'hecho') {
        showToast({
          message: i18n.t('task.completed'),
          action: {
            label: i18n.t('common.undo'),
            onAction: async () => {
              try {
                await apiPost(`/api/tasks/${encodeURIComponent(id)}/move`, {
                  column: before.column,
                  position: before.position,
                  ...(res.next_id ? { undo_next: res.next_id } : {}),
                });
                void fetchGamification();
                await fetchBootstrap();
                if (detailCache.current.has(id)) await fetchDetail(id);
              } catch {
                showToast({ message: i18n.t('task.undoError') });
              }
            },
          },
        });
      }
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [fetchBootstrap, fetchDetail, fetchGamification],
  );

  const moveTask = useCallback(
    async (id: string, column: string, position: number): Promise<void> => {
      const request = () =>
        apiPost<{ task: Task; next_id?: string | null }>(
          `/api/tasks/${encodeURIComponent(id)}/move`,
          { column, position },
        );
      if (column === 'hecho') return completing(id, request);
      await request();
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [completing, fetchBootstrap, fetchDetail],
  );

  const completeAndArchive = useCallback(
    (id: string): Promise<void> =>
      completing(id, () => apiPost(`/api/tasks/${encodeURIComponent(id)}/done-and-archive`, {})),
    [completing],
  );

  const archiveTask = useCallback(
    async (id: string): Promise<void> => {
      await apiPost<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}/archive`, {});
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [fetchBootstrap, fetchDetail],
  );

  const unarchiveTask = useCallback(
    async (id: string): Promise<void> => {
      await apiPost<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}/unarchive`, {});
      await fetchBootstrap();
      if (detailCache.current.has(id)) await fetchDetail(id);
    },
    [fetchBootstrap, fetchDetail],
  );

  const restoreTask = useCallback(
    async (id: string): Promise<void> => {
      await apiPost(`/api/trash/${encodeURIComponent(id)}/restore`, {});
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const deleteTask = useCallback(
    async (id: string): Promise<void> => {
      await apiDelete(`/api/tasks/${encodeURIComponent(id)}`);
      detailCache.current.delete(id);
      await fetchBootstrap();
      showToast({
        message: i18n.t('trash.taskDeleted'),
        action: { label: i18n.t('trash.undo'), onAction: () => restoreTask(id) },
      });
    },
    [fetchBootstrap, restoreTask],
  );

  const addSubtask = useCallback(
    async (taskId: string, title: string, parentId?: string | null): Promise<void> => {
      await apiPost(`/api/tasks/${encodeURIComponent(taskId)}/subtasks`, {
        title,
        ...(parentId ? { parent_id: parentId } : {}),
      });
      await fetchDetail(taskId);
    },
    [fetchDetail],
  );

  const updateSubtask = useCallback(
    async (
      taskId: string,
      subtaskId: string,
      patch: { title?: string; done?: boolean },
    ): Promise<void> => {
      await apiPatch(`/api/subtasks/${encodeURIComponent(subtaskId)}`, patch);
      await Promise.all([fetchBootstrap(), fetchDetail(taskId)]);
    },
    [fetchBootstrap, fetchDetail],
  );

  const deleteSubtask = useCallback(
    async (taskId: string, subtaskId: string): Promise<void> => {
      await apiDelete(`/api/subtasks/${encodeURIComponent(subtaskId)}`);
      await Promise.all([fetchBootstrap(), fetchDetail(taskId)]);
    },
    [fetchBootstrap, fetchDetail],
  );

  const addComment = useCallback(
    async (id: string, body: string): Promise<void> => {
      await apiPost(`/api/tasks/${encodeURIComponent(id)}/comments`, { body });
      await Promise.all([fetchBootstrap(), fetchDetail(id)]);
    },
    [fetchBootstrap, fetchDetail],
  );

  const uploadAttachment = useCallback(
    async (id: string, file: File): Promise<void> => {
      const form = new FormData();
      form.append('file', file);
      await apiUpload(`/api/tasks/${encodeURIComponent(id)}/attachments`, form);
      await Promise.all([fetchBootstrap(), fetchDetail(id)]);
    },
    [fetchBootstrap, fetchDetail],
  );

  const createProject = useCallback(
    async (input: CreateProjectInput): Promise<Project> => {
      const res = await apiPost<{ project: Project }>('/api/projects', input);
      await fetchBootstrap();
      return res.project;
    },
    [fetchBootstrap],
  );

  const updateProject = useCallback(
    async (id: string, patch: UpdateProjectInput): Promise<void> => {
      await apiPatch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, patch);
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const setProjectMembers = useCallback(
    async (id: string, memberIds: string[]): Promise<void> => {
      await apiPut<{ members: ProjectMember[] }>(
        `/api/projects/${encodeURIComponent(id)}/members`,
        {
          member_ids: memberIds,
        },
      );
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const deleteProject = useCallback(
    async (id: string): Promise<void> => {
      await apiDelete(`/api/projects/${encodeURIComponent(id)}`);
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const createLabel = useCallback(
    async (input: { name: string; color: string }): Promise<Label> => {
      const res = await apiPost<{ label: Label }>('/api/labels', input);
      await fetchBootstrap();
      return res.label;
    },
    [fetchBootstrap],
  );

  const updateLabel = useCallback(
    async (id: string, patch: { name?: string; color?: string }): Promise<void> => {
      await apiPatch<{ label: Label }>(`/api/labels/${encodeURIComponent(id)}`, patch);
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  const deleteLabel = useCallback(
    async (id: string): Promise<void> => {
      await apiDelete(`/api/labels/${encodeURIComponent(id)}`);
      await fetchBootstrap();
    },
    [fetchBootstrap],
  );

  /* --- Mutaciones de gastos --- */

  const createExpense = useCallback(
    async (input: ExpenseInput): Promise<Expense> => {
      const res = await apiPost<{ expense: Expense }>('/api/expenses', input);
      await fetchExpenses();
      return res.expense;
    },
    [fetchExpenses],
  );

  const updateExpense = useCallback(
    async (id: string, patch: ExpensePatch): Promise<void> => {
      await apiPut<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(id)}`, patch);
      await fetchExpenses();
    },
    [fetchExpenses],
  );

  const moveExpense = useCallback(
    async (id: string, step: string, position: number): Promise<void> => {
      await apiPut<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(id)}/move`, {
        step,
        position,
      });
      await fetchExpenses();
    },
    [fetchExpenses],
  );

  const restoreExpense = useCallback(
    async (id: string): Promise<void> => {
      await apiPost(`/api/trash/expense/${encodeURIComponent(id)}/restore`, {});
      await fetchExpenses();
    },
    [fetchExpenses],
  );

  const deleteExpense = useCallback(
    async (id: string): Promise<void> => {
      await apiDelete(`/api/expenses/${encodeURIComponent(id)}`);
      expenseDetailCache.current.delete(id);
      await fetchExpenses();
      showToast({
        message: i18n.t('trash.expenseDeleted'),
        action: { label: i18n.t('trash.undo'), onAction: () => restoreExpense(id) },
      });
    },
    [fetchExpenses, restoreExpense],
  );

  const setMyShare = useCallback(
    async (id: string, paid: boolean): Promise<void> => {
      await apiPut(`/api/expenses/${id}/my-share`, { paid });
      await fetchExpenses();
    },
    [fetchExpenses],
  );

  const settleExpenses = useCallback(
    async (otherUserId: string): Promise<number> => {
      const res = await apiPost<{ settled: number }>('/api/expenses/settle', {
        other_user_id: otherUserId,
      });
      await fetchExpenses();
      return res.settled;
    },
    [fetchExpenses],
  );

  const addExpenseComment = useCallback(
    async (id: string, body: string): Promise<void> => {
      await apiPost(`/api/expenses/${encodeURIComponent(id)}/comments`, { body });
      await Promise.all([fetchExpenses(), fetchExpenseDetail(id)]);
    },
    [fetchExpenses, fetchExpenseDetail],
  );

  const uploadExpenseAttachment = useCallback(
    async (id: string, file: File): Promise<void> => {
      const form = new FormData();
      form.append('file', file);
      await apiUpload(`/api/expenses/${encodeURIComponent(id)}/attachments`, form);
      await Promise.all([fetchExpenses(), fetchExpenseDetail(id)]);
    },
    [fetchExpenses, fetchExpenseDetail],
  );

  const deleteExpenseAttachment = useCallback(
    async (expenseId: string, attId: string): Promise<void> => {
      await apiDelete(
        `/api/expenses/${encodeURIComponent(expenseId)}/attachments/${encodeURIComponent(attId)}`,
      );
      await Promise.all([fetchExpenses(), fetchExpenseDetail(expenseId)]);
    },
    [fetchExpenses, fetchExpenseDetail],
  );

  const archiveExpense = useCallback(
    async (id: string): Promise<void> => {
      await apiPost<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(id)}/archive`, {});
      await fetchExpenses();
      if (expenseDetailCache.current.has(id)) await fetchExpenseDetail(id);
    },
    [fetchExpenses, fetchExpenseDetail],
  );

  const unarchiveExpense = useCallback(
    async (id: string): Promise<void> => {
      await apiPost<{ expense: Expense }>(`/api/expenses/${encodeURIComponent(id)}/unarchive`, {});
      await fetchExpenses();
      if (expenseDetailCache.current.has(id)) await fetchExpenseDetail(id);
    },
    [fetchExpenses, fetchExpenseDetail],
  );

  const refreshExpenseDetail = useCallback(
    (id: string) => {
      expenseDetailCache.current.delete(id);
      void fetchExpenseDetail(id);
    },
    [fetchExpenseDetail],
  );

  const releaseExpenseDetail = useCallback((id: string) => {
    expenseDetailCache.current.delete(id);
  }, []);

  const refreshTaskDetail = useCallback(
    (id: string) => {
      detailCache.current.delete(id);
      void fetchDetail(id);
    },
    [fetchDetail],
  );

  const releaseTaskDetail = useCallback((id: string) => {
    detailCache.current.delete(id);
  }, []);

  /* --- Mutaciones de decisiones --- */

  const createDecision = useCallback(
    async (input: DecisionInput): Promise<DecisionListItem> => {
      const res = await apiCreateDecision(input);
      await fetchDecisions();
      return res.decision;
    },
    [fetchDecisions],
  );

  const patchDecision = useCallback(
    async (id: string, patch: DecisionPatch): Promise<void> => {
      await apiPatchDecision(id, patch);
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  const deleteDecision = useCallback(
    async (id: string): Promise<void> => {
      await apiDeleteDecision(id);
      decisionDetailCache.current.delete(id);
      await fetchDecisions();
    },
    [fetchDecisions],
  );

  const addSolution = useCallback(
    async (id: string, title: string, description?: string): Promise<void> => {
      await apiAddSolution(id, { title, ...(description ? { description } : {}) });
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  const patchSolution = useCallback(
    async (
      id: string,
      solutionId: string,
      patch: { title?: string; description?: string },
    ): Promise<void> => {
      await apiPatchSolution(id, solutionId, patch);
      await fetchDecisionDetail(id);
    },
    [fetchDecisionDetail],
  );

  const deleteSolution = useCallback(
    async (id: string, solutionId: string): Promise<void> => {
      await apiDeleteSolution(id, solutionId);
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  /**
   * Toggle optimista del voto en el detalle cacheado: marca my_vote en la
   * solución objetivo (y lo quita de la anterior, pues el voto se MUEVE),
   * ajusta contadores y reordena como el server (votes DESC, created_at ASC)
   * para que la fila suba/baje con animación layout en el modal.
   * solutionId null = retirar voto.
   */
  const applyOptimisticVote = useCallback(
    (id: string, solutionId: string | null) => {
      const detail = decisionDetailCache.current.get(id);
      if (!detail) return;
      decisionDetailCache.current.set(id, {
        ...detail,
        solutions: detail.solutions
          .map((s) => {
            if (solutionId !== null && s.id === solutionId) {
              return s.my_vote ? s : { ...s, my_vote: true, votes: s.votes + 1 };
            }
            return s.my_vote ? { ...s, my_vote: false, votes: Math.max(0, s.votes - 1) } : s;
          })
          .sort((a, b) => b.votes - a.votes || a.created_at - b.created_at),
      });
      bump();
    },
    [bump],
  );

  const voteDecision = useCallback(
    async (id: string, solutionId: string): Promise<void> => {
      applyOptimisticVote(id, solutionId);
      try {
        await apiVoteDecision(id, solutionId);
      } catch (err) {
        decisionDetailCache.current.delete(id);
        bump();
        throw err;
      }
      await fetchDecisionDetail(id);
    },
    [applyOptimisticVote, bump, fetchDecisionDetail],
  );

  const unvoteDecision = useCallback(
    async (id: string): Promise<void> => {
      applyOptimisticVote(id, null);
      try {
        await apiUnvoteDecision(id);
      } catch (err) {
        decisionDetailCache.current.delete(id);
        bump();
        throw err;
      }
      await fetchDecisionDetail(id);
    },
    [applyOptimisticVote, bump, fetchDecisionDetail],
  );

  const chooseDecision = useCallback(
    async (id: string, solutionId: string | null): Promise<void> => {
      await apiChooseDecision(id, solutionId);
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  const reopenDecision = useCallback(
    async (id: string): Promise<void> => {
      await apiReopenDecision(id);
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  const addDecisionComment = useCallback(
    async (id: string, body: string): Promise<void> => {
      await apiAddDecisionComment(id, body);
      await Promise.all([fetchDecisions(), fetchDecisionDetail(id)]);
    },
    [fetchDecisions, fetchDecisionDetail],
  );

  // Adjuntos de decisión: el broadcast 'decision.changed' ya refresca el cache
  // en los demás clientes; aquí basta con re-pedir el detalle local.
  const uploadDecisionAttachment = useCallback(
    async (id: string, file: File, solutionId?: string): Promise<void> => {
      await apiUploadDecisionAttachment(id, file, solutionId);
      await fetchDecisionDetail(id);
    },
    [fetchDecisionDetail],
  );

  const deleteDecisionAttachment = useCallback(
    async (id: string, attachmentId: string): Promise<void> => {
      await apiDeleteDecisionAttachment(attachmentId);
      await fetchDecisionDetail(id);
    },
    [fetchDecisionDetail],
  );

  /* value = useMemo([version, ...]) con closures nuevas (regla a fuego). */
  const value = useMemo<DataApi>(() => {
    const getBootstrapData = () => bootstrapRef.current;
    return {
      connectionStatus,
      ready,
      bootstrapError,
      refresh: () => void fetchBootstrap(),
      getUsers: () => getBootstrapData()?.users ?? [],
      getProjects: () => getBootstrapData()?.projects ?? [],
      getLabels: () => getBootstrapData()?.labels ?? [],
      getTasks: () => getBootstrapData()?.tasks ?? [],
      getProject: (id) => getBootstrapData()?.projects.find((p) => p.id === id),
      getTask: (id) => getBootstrapData()?.tasks.find((t) => t.id === id),
      getTaskByShortId: (shortId) => {
        const needle = shortId.trim().toUpperCase();
        return getBootstrapData()?.tasks.find((t) => t.short_id?.toUpperCase() === needle);
      },
      getUsername: (id) => getBootstrapData()?.users.find((u) => u.id === id)?.username ?? '?',
      getTaskDetail: (id) => {
        const cached = detailCache.current.get(id);
        if (!cached) void fetchDetail(id);
        return cached ?? null;
      },
      refreshTaskDetail,
      releaseTaskDetail,
      createTask,
      patchTask,
      rescheduleTasks,
      moveTask,
      completeAndArchive,
      archiveTask,
      unarchiveTask,
      doTodayTask,
      deleteTask,
      restoreTask,
      parseTaskText,
      parseExpenseText,
      addSubtask,
      updateSubtask,
      deleteSubtask,
      addComment,
      uploadAttachment,
      createProject,
      updateProject,
      setProjectMembers,
      deleteProject,
      createLabel,
      updateLabel,
      deleteLabel,
      getExpenses: () => expensesRef.current,
      getExpense: (id) => expensesRef.current.find((e) => e.id === id),
      createExpense,
      updateExpense,
      moveExpense,
      archiveExpense,
      unarchiveExpense,
      deleteExpense,
      restoreExpense,
      getExpenseDetail: (id) => {
        const cached = expenseDetailCache.current.get(id);
        if (!cached) void fetchExpenseDetail(id);
        return cached ?? null;
      },
      refreshExpenseDetail,
      releaseExpenseDetail,
      addExpenseComment,
      settleExpenses,
      setMyShare,
      uploadExpenseAttachment,
      deleteExpenseAttachment,
      getGamificationSummary: () => gamRef.current,
      refreshGamification: () => void fetchGamification(),
      getDecisions: () => decisionsRef.current,
      getDecision: (id) => decisionsRef.current.find((d) => d.id === id),
      refreshDecisions: () => void fetchDecisions(),
      getDecisionDetail: (id) => {
        const cached = decisionDetailCache.current.get(id);
        if (!cached) void fetchDecisionDetail(id);
        return cached ?? null;
      },
      refreshDecisionDetail: (id) => {
        decisionDetailCache.current.delete(id);
        void fetchDecisionDetail(id);
      },
      releaseDecisionDetail: (id) => {
        decisionDetailCache.current.delete(id);
      },
      createDecision,
      patchDecision,
      deleteDecision,
      addSolution,
      patchSolution,
      deleteSolution,
      voteDecision,
      unvoteDecision,
      chooseDecision,
      reopenDecision,
      addDecisionComment,
      uploadDecisionAttachment,
      deleteDecisionAttachment,
    };
    // version es el disparador de recomputo (cachés en refs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, connectionStatus, ready, bootstrapError]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
