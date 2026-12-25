/**
 * Cliente HTTP centralizado (base común). UN solo punto de salida HTTP.
 * Nada de fetch() disperso por componentes.
 *
 * Contrato del backend (CONVENTIONS.md):
 * - TODO 4xx/5xx llega como envelope {error:{code,message,details?}}.
 *   `code` es estable y machine-readable: la UI traduce por código
 *   (ver lib/errors.ts y el namespace `errors` de los locales); `message`
 *   (español) es solo fallback.
 * - Validación zod → 422 VALIDATION_FAILED con details.issues crudos.
 * - DELETE → 204 SIN cuerpo (no se intenta parsear JSON).
 * - POST que crea → 201.
 * - Auth por cookie HttpOnly (credentials: 'same-origin').
 * - 401 → despacha `deltos-unauthorized` UNA vez (anti-cascada). AuthGate
 *   reacciona y muestra Login. NUNCA location.assign('/login').
 * - Login/check inicial/logout pasan `noAuthEvent` para no auto-disparar.
 */
import type {
  DecisionAttachment,
  DecisionDetail,
  DecisionInput,
  DecisionListItem,
  DecisionPatch,
  DecisionSolution,
  GamificationSummary,
  Redemption,
  Reward,
  RewardInput,
} from './types';

const APP_SLUG = 'deltos';

/** Envelope de error del backend (todo 4xx/5xx). */
export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

/** Issue crudo de zod tal y como llega en details.issues de un 422. */
export interface ValidationIssue {
  path?: (string | number)[];
  code?: string;
  message?: string;
}

export class ApiError extends Error {
  readonly status: number;
  /** Código estable del catálogo (p. ej. 'TASK_NOT_FOUND'); null si no vino. */
  readonly code: string | null;
  /** details del envelope (en 422: {issues: ValidationIssue[]}). */
  readonly details?: unknown;
  readonly body?: unknown;

  constructor(
    message: string,
    status: number,
    opts?: { code?: string | null; details?: unknown; body?: unknown },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = opts?.code ?? null;
    this.details = opts?.details;
    this.body = opts?.body;
  }

  /** Issues de zod si el error es un 422 VALIDATION_FAILED. */
  validationIssues(): ValidationIssue[] {
    if (this.code !== 'VALIDATION_FAILED') return [];
    const issues = (this.details as { issues?: unknown } | undefined)?.issues;
    return Array.isArray(issues) ? (issues as ValidationIssue[]) : [];
  }
}

/** Token CSRF de la sesión actual; se obtiene del login o de /api/auth/me. */
let csrfToken: string | null = null;

/** Guarda el token CSRF (llamar tras login exitoso o al recibir /api/auth/me). */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

/** Obtiene el token CSRF actual. */
export function getCsrfToken(): string | null {
  return csrfToken;
}

/** Evita cascadas cuando N peticiones reciben 401 a la vez. */
let handling401 = false;

/** Resetea el flag tras un login exitoso (llamar desde el flujo de login). */
export function resetAuthGuard(): void {
  handling401 = false;
}

/** Despacha el evento de sesión "no autorizado" (contrato base común). */
export function dispatchUnauthorized(): void {
  if (!handling401) {
    handling401 = true;
    window.dispatchEvent(new Event(`${APP_SLUG}-unauthorized`));
  }
}

/** Despacha el evento de sesión "autenticado". */
export function dispatchAuthed(): void {
  resetAuthGuard();
  window.dispatchEvent(new Event(`${APP_SLUG}-authed`));
}

function handleUnauthorized(): never {
  dispatchUnauthorized();
  throw new ApiError('Sesión expirada', 401, { code: 'AUTH_REQUIRED' });
}

/** Desenvuelve el envelope {error:{code,message,details}} → ApiError. */
function toApiError(body: unknown, status: number): ApiError {
  const env = (body as ApiErrorEnvelope | null)?.error;
  return new ApiError(env?.message ?? `Error HTTP ${status}`, status, {
    code: env?.code ?? null,
    details: env?.details,
    body,
  });
}

export interface ApiOptions extends RequestInit {
  /** No despachar `deltos-unauthorized` ante un 401 (login, me inicial, logout). */
  noAuthEvent?: boolean;
}

export async function apiFetch<T>(path: string, init?: ApiOptions): Promise<T> {
  const { noAuthEvent, ...rest } = init ?? {};
  const method = (rest.method ?? 'GET').toUpperCase();
  const needsCsrf = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (needsCsrf && csrfToken) headers['x-csrf-token'] = csrfToken;
  if (rest.headers) {
    const h =
      rest.headers instanceof Headers
        ? Object.fromEntries(rest.headers.entries())
        : (rest.headers as Record<string, string>);
    Object.assign(headers, h);
  }
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers,
  });

  // 204 No Content (DELETE y cía.): jamás intentar parsear cuerpo.
  if (res.status === 204) return undefined as T;

  if (res.status === 401) {
    if (noAuthEvent) {
      const body = (await res.json().catch(() => null)) as unknown;
      throw toApiError(body, 401);
    }
    handleUnauthorized();
  }

  // CSRF_INVALID: la sesión sigue siendo válida pero el token de seguridad no
  // coincide (sesión rotada en otra pestaña, token stale, etc.). Volvemos a
  // login en lugar de dejar al usuario atascado con el mensaje de recargar.
  if (res.status === 403) {
    const body = (await res.json().catch(() => null)) as unknown;
    const code = (body as ApiErrorEnvelope | null)?.error?.code;
    if (code === 'CSRF_INVALID' && !noAuthEvent) {
      dispatchUnauthorized();
    }
    throw toApiError(body, 403);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) throw new ApiError(`Error HTTP ${res.status}`, res.status);
    // P. ej. un proxy devolviendo HTML: no parsear a ciegas.
    throw new ApiError(`Respuesta no JSON (${res.status})`, res.status);
  }

  const body = (await res.json()) as unknown;

  if (!res.ok) throw toApiError(body, res.status);

  return body as T;
}

/** Conveniencia para POST JSON. */
export function apiPost<T>(path: string, data?: unknown, init?: ApiOptions): Promise<T> {
  return apiFetch<T>(path, {
    method: 'POST',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

/** Conveniencia para PUT JSON. */
export function apiPut<T>(path: string, data: unknown, init?: ApiOptions): Promise<T> {
  return apiFetch<T>(path, {
    method: 'PUT',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    body: JSON.stringify(data),
  });
}

/** Conveniencia para PATCH JSON. */
export function apiPatch<T>(path: string, data: unknown, init?: ApiOptions): Promise<T> {
  return apiFetch<T>(path, {
    method: 'PATCH',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    body: JSON.stringify(data),
  });
}

/** Conveniencia para DELETE. */
export function apiDelete<T>(path: string, init?: ApiOptions): Promise<T> {
  return apiFetch<T>(path, { method: 'DELETE', ...init });
}

/** Conveniencia para subida multipart (adjuntos). */
export function apiUpload<T>(path: string, form: FormData, init?: ApiOptions): Promise<T> {
  return apiFetch<T>(path, { method: 'POST', ...init, body: form });
}

/* --- Gamificación (rutas de server-go/internal/api/gamification.go) --- */

/** GET /api/gamification/summary: saldos, karma semanal, rachas e historial. */
export function getGamificationSummary(init?: ApiOptions): Promise<GamificationSummary> {
  return apiFetch<GamificationSummary>('/api/gamification/summary', init);
}

/** GET /api/rewards: recompensas activas. */
export function getRewards(init?: ApiOptions): Promise<{ rewards: Reward[] }> {
  return apiFetch<{ rewards: Reward[] }>('/api/rewards', init);
}

/** POST /api/rewards (201): crea una recompensa canjeable. */
export function createReward(input: RewardInput, init?: ApiOptions): Promise<{ reward: Reward }> {
  return apiPost<{ reward: Reward }>('/api/rewards', input, init);
}

/** DELETE /api/rewards/:id (204, borrado lógico). */
export function deleteReward(id: string, init?: ApiOptions): Promise<void> {
  return apiDelete<void>(`/api/rewards/${encodeURIComponent(id)}`, init);
}

/**
 * POST /api/rewards/:id/redeem (201): canjea con el saldo del usuario actual.
 * 400 INSUFFICIENT_POINTS si no llega el saldo; 404 REWARD_NOT_FOUND.
 */
export function redeemReward(
  id: string,
  init?: ApiOptions,
): Promise<{ redemption: Redemption; balance: number }> {
  return apiPost<{ redemption: Redemption; balance: number }>(
    `/api/rewards/${encodeURIComponent(id)}/redeem`,
    {},
    init,
  );
}

/* --- Decisiones (server-go/internal/api/decisions.go) --- */

/** GET /api/decisions: lista filtrable por proyecto y estado. */
export function getDecisions(
  params?: { project_id?: string; status?: 'open' | 'decided' },
  init?: ApiOptions,
): Promise<{ decisions: DecisionListItem[] }> {
  const qs = new URLSearchParams();
  if (params?.project_id) qs.set('project_id', params.project_id);
  if (params?.status) qs.set('status', params.status);
  const q = qs.toString();
  return apiFetch<{ decisions: DecisionListItem[] }>(`/api/decisions${q ? `?${q}` : ''}`, init);
}

/** POST /api/decisions (201). */
export function createDecision(
  input: DecisionInput,
  init?: ApiOptions,
): Promise<{ decision: DecisionListItem }> {
  return apiPost<{ decision: DecisionListItem }>('/api/decisions', input, init);
}

/** GET /api/decisions/:id: detalle completo. */
export function getDecisionDetail(id: string, init?: ApiOptions): Promise<DecisionDetail> {
  return apiFetch<DecisionDetail>(`/api/decisions/${encodeURIComponent(id)}`, init);
}

/** PATCH /api/decisions/:id. */
export function patchDecision(
  id: string,
  patch: DecisionPatch,
  init?: ApiOptions,
): Promise<{ decision: DecisionDetail['decision'] }> {
  return apiPatch<{ decision: DecisionDetail['decision'] }>(
    `/api/decisions/${encodeURIComponent(id)}`,
    patch,
    init,
  );
}

/** DELETE /api/decisions/:id (204). */
export function deleteDecision(id: string, init?: ApiOptions): Promise<void> {
  return apiDelete<void>(`/api/decisions/${encodeURIComponent(id)}`, init);
}

/** POST /api/decisions/:id/solutions (201). */
export function addSolution(
  id: string,
  input: { title: string; description?: string },
  init?: ApiOptions,
): Promise<{ solution: DecisionSolution }> {
  return apiPost<{ solution: DecisionSolution }>(
    `/api/decisions/${encodeURIComponent(id)}/solutions`,
    input,
    init,
  );
}

/** PATCH /api/decisions/:id/solutions/:solutionId. */
export function patchSolution(
  id: string,
  solutionId: string,
  patch: { title?: string; description?: string },
  init?: ApiOptions,
): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(
    `/api/decisions/${encodeURIComponent(id)}/solutions/${encodeURIComponent(solutionId)}`,
    patch,
    init,
  );
}

/** DELETE /api/decisions/:id/solutions/:solutionId (204). */
export function deleteSolution(id: string, solutionId: string, init?: ApiOptions): Promise<void> {
  return apiDelete<void>(
    `/api/decisions/${encodeURIComponent(id)}/solutions/${encodeURIComponent(solutionId)}`,
    init,
  );
}

/** PUT /api/decisions/:id/vote. */
export function voteDecision(
  id: string,
  solutionId: string,
  init?: ApiOptions,
): Promise<{ ok: boolean }> {
  return apiPut<{ ok: boolean }>(
    `/api/decisions/${encodeURIComponent(id)}/vote`,
    { solution_id: solutionId },
    init,
  );
}

/** DELETE /api/decisions/:id/vote (204). */
export function unvoteDecision(id: string, init?: ApiOptions): Promise<void> {
  return apiDelete<void>(`/api/decisions/${encodeURIComponent(id)}/vote`, init);
}

/** POST /api/decisions/:id/choose. */
export function chooseDecision(
  id: string,
  solutionId: string | null,
  init?: ApiOptions,
): Promise<{ decision: DecisionDetail['decision'] }> {
  return apiPost<{ decision: DecisionDetail['decision'] }>(
    `/api/decisions/${encodeURIComponent(id)}/choose`,
    { solution_id: solutionId },
    init,
  );
}

/** POST /api/decisions/:id/reopen. */
export function reopenDecision(
  id: string,
  init?: ApiOptions,
): Promise<{ decision: DecisionDetail['decision'] }> {
  return apiPost<{ decision: DecisionDetail['decision'] }>(
    `/api/decisions/${encodeURIComponent(id)}/reopen`,
    {},
    init,
  );
}

/** GET /api/decisions/:id/comments. */
export function getDecisionComments(
  id: string,
  init?: ApiOptions,
): Promise<{ comments: DecisionDetail['comments'] }> {
  return apiFetch<{ comments: DecisionDetail['comments'] }>(
    `/api/decisions/${encodeURIComponent(id)}/comments`,
    init,
  );
}

/** POST /api/decisions/:id/comments (201). */
export function addDecisionComment(
  id: string,
  body: string,
  init?: ApiOptions,
): Promise<{ ok: boolean; id: string }> {
  return apiPost<{ ok: boolean; id: string }>(
    `/api/decisions/${encodeURIComponent(id)}/comments`,
    { body },
    init,
  );
}

/** POST /api/decisions/:id/attachments multipart (201). solutionId = adjunto de solución. */
export function uploadDecisionAttachment(
  id: string,
  file: File,
  solutionId?: string,
  init?: ApiOptions,
): Promise<{ attachment: DecisionAttachment }> {
  const form = new FormData();
  form.append('file', file);
  if (solutionId) form.append('solution_id', solutionId);
  return apiUpload<{ attachment: DecisionAttachment }>(
    `/api/decisions/${encodeURIComponent(id)}/attachments`,
    form,
    init,
  );
}

/** DELETE /api/decisions/attachments/:aid (204, quien subió o admin). */
export function deleteDecisionAttachment(
  attachmentId: string,
  init?: ApiOptions,
): Promise<void> {
  return apiDelete<void>(
    `/api/decisions/attachments/${encodeURIComponent(attachmentId)}`,
    init,
  );
}
