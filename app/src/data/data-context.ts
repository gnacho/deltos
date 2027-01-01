import { createContext, useContext } from 'react';
import type {
  BoardUser,
  Label,
  Project,
  Task,
  TaskDetail,
  TaskPatch,
  TaskRecurrence,
  TaskSize,
  Expense,
  ExpenseInput,
  ExpensePatch,
  ExpenseDetail,
  GamificationSummary,
  DecisionDetail,
  DecisionInput,
  DecisionListItem,
  DecisionPatch,
} from './types';

export type ConnectionStatus = 'connected' | 'reconnecting';

export interface CreateTaskInput {
  project_id: string;
  title: string;
  description?: string;
  column?: string;
  priority?: string | null;
  due_date?: string | null;
  assignee_id?: string | null;
  labels?: string[];
  recurrence?: TaskRecurrence | null;
  size?: TaskSize | null;
  /** Subtareas raíz creadas junto con la tarea. */
  subtasks?: string[];
}

export interface CreateProjectInput {
  name: string;
  emoji: string;
  color: string;
  member_ids?: string[];
}

export interface UpdateProjectInput {
  name?: string;
  emoji?: string;
  color?: string;
}

/** Contrato síncrono: los componentes no conocen HTTP. */
export interface DataApi {
  connectionStatus: ConnectionStatus;
  /** true cuando el bootstrap inicial ha llegado. */
  ready: boolean;
  bootstrapError: string | null;
  /** Refetch explícito del bootstrap. */
  refresh: () => void;

  getUsers: () => BoardUser[];
  getProjects: () => Project[];
  getLabels: () => Label[];
  getTasks: () => Task[];
  getProject: (id: string) => Project | undefined;
  getTask: (id: string) => Task | undefined;
  /** Busca por id corto legible (`CASA-1`), sin distinguir mayúsculas. */
  getTaskByShortId: (shortId: string) => Task | undefined;
  getUsername: (id: string | null | undefined) => string;

  /** Detalle perezoso: devuelve el último conocido y dispara fetch si falta. */
  getTaskDetail: (id: string) => TaskDetail | null;
  /** Invalida y re-pide el detalle (p. ej. al abrir el modal). */
  refreshTaskDetail: (id: string) => void;
  /** Olvida el detalle al cerrar el modal. */
  releaseTaskDetail: (id: string) => void;

  createTask: (input: CreateTaskInput) => Promise<Task>;
  patchTask: (id: string, patch: TaskPatch) => Promise<void>;
  /** Cambia la fecha de varias tareas a la vez, todas o ninguna. */
  rescheduleTasks: (items: { id: string; due_date: string }[]) => Promise<void>;
  moveTask: (id: string, column: string, position: number) => Promise<void>;
  /** Completes a task and archives it at once. */
  completeAndArchive: (id: string) => Promise<void>;
  archiveTask: (id: string) => Promise<void>;
  unarchiveTask: (id: string) => Promise<void>;
  doTodayTask: (id: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  restoreTask: (id: string) => Promise<void>;
  parseTaskText: (
    text: string,
    lang: 'es' | 'en',
  ) => Promise<{
    parsed: boolean;
    due_date?: string | null;
    recurrence?: TaskRecurrence | null;
    cleanedTitle?: string;
  }>;
  parseExpenseText: (
    text: string,
    lang: 'es' | 'en',
  ) => Promise<{
    parsed: boolean;
    spent_at?: string | null;
    amount_cents?: number | null;
    cleanedTitle?: string;
  }>;
  addSubtask: (taskId: string, title: string, parentId?: string | null) => Promise<void>;
  updateSubtask: (
    taskId: string,
    subtaskId: string,
    patch: { title?: string; done?: boolean },
  ) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  addComment: (id: string, body: string) => Promise<void>;
  uploadAttachment: (id: string, file: File) => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<Project>;
  updateProject: (id: string, patch: UpdateProjectInput) => Promise<void>;
  setProjectMembers: (id: string, memberIds: string[]) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  createLabel: (input: { name: string; color: string }) => Promise<Label>;
  updateLabel: (id: string, patch: { name?: string; color?: string }) => Promise<void>;
  deleteLabel: (id: string) => Promise<void>;

  getExpenses: () => Expense[];
  getExpense: (id: string) => Expense | undefined;
  createExpense: (input: ExpenseInput) => Promise<Expense>;
  updateExpense: (id: string, patch: ExpensePatch) => Promise<void>;
  moveExpense: (id: string, step: string, position: number) => Promise<void>;
  archiveExpense: (id: string) => Promise<void>;
  unarchiveExpense: (id: string) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  restoreExpense: (id: string) => Promise<void>;
  getExpenseDetail: (id: string) => ExpenseDetail | null;
  refreshExpenseDetail: (id: string) => void;
  releaseExpenseDetail: (id: string) => void;
  addExpenseComment: (id: string, body: string) => Promise<void>;
  settleExpenses: (otherUserId: string) => Promise<number>;
  setMyShare: (id: string, paid: boolean) => Promise<void>;
  uploadExpenseAttachment: (id: string, file: File) => Promise<void>;
  deleteExpenseAttachment: (expenseId: string, attId: string) => Promise<void>;

  /** Resumen de gamificación en caché (null hasta la primera carga). */
  getGamificationSummary: () => GamificationSummary | null;
  /** Refetch explícito del resumen de gamificación. */
  refreshGamification: () => void;

  getDecisions: () => DecisionListItem[];
  getDecision: (id: string) => DecisionListItem | undefined;
  refreshDecisions: () => void;
  getDecisionDetail: (id: string) => DecisionDetail | null;
  refreshDecisionDetail: (id: string) => void;
  releaseDecisionDetail: (id: string) => void;
  createDecision: (input: DecisionInput) => Promise<DecisionListItem>;
  patchDecision: (id: string, patch: DecisionPatch) => Promise<void>;
  deleteDecision: (id: string) => Promise<void>;
  addSolution: (id: string, title: string, description?: string) => Promise<void>;
  patchSolution: (
    id: string,
    solutionId: string,
    patch: { title?: string; description?: string },
  ) => Promise<void>;
  deleteSolution: (id: string, solutionId: string) => Promise<void>;
  voteDecision: (id: string, solutionId: string) => Promise<void>;
  unvoteDecision: (id: string) => Promise<void>;
  chooseDecision: (id: string, solutionId: string | null) => Promise<void>;
  reopenDecision: (id: string) => Promise<void>;
  addDecisionComment: (id: string, body: string) => Promise<void>;
  uploadDecisionAttachment: (id: string, file: File, solutionId?: string) => Promise<void>;
  deleteDecisionAttachment: (id: string, attachmentId: string) => Promise<void>;
}

export const DataContext = createContext<DataApi | null>(null);

export function useData(): DataApi {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData debe usarse dentro de <DataProvider>');
  return ctx;
}
