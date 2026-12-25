// auth.ts — sesiones con cookie HMAC, bcrypt, rate-limit en SQLite, middleware.
// Cookie: session = "id.hmac" (HMAC-SHA256), httpOnly, SameSite=Lax, 30 días.
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { stringifySetCookie, parseCookie } from 'cookie'
import type Database from 'better-sqlite3'
import type { Context, MiddlewareHandler } from 'hono'
import type { AppEnv, SessionUser } from './types.js'
import { kvGet, kvSet } from './db.js'
import { logger } from './logger.js'
import { httpError } from './errors.js'
import { ERROR_CODES } from './error-codes.js'

const log = logger.child({ component: 'auth' })

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 días
// Renovación deslizante: con menos de la mitad del TTL por delante se
// extiende expires_at y se re-emite la cookie (issue #251).
export const SESSION_RENEW_THRESHOLD_MS = SESSION_TTL_MS / 2
export const COOKIE_NAME = 'deltos_session'
const LOCK_MS = 5 * 60 * 1000 // 5 min de bloqueo tras 5 intentos fallidos

/** Fila de users tal como está en la BD (con hash). */
interface UserRow extends SessionUser {
  password_hash: string
}

interface SessionRow {
  id: string
  user_id: string
  created_at: number
  expires_at: number
  ua: string | null
  csrf_token: string | null
}

/** BDs y secretos con los que se resuelven las sesiones. */
export interface AuthContext {
  prod: Database.Database
  demo: Database.Database | null | undefined
  secret: string
  cookieSecure?: boolean
}

export interface ResolvedSession {
  db: Database.Database
  demo: boolean
  user: SessionUser
  sessionId: string
  csrfToken: string | null
  renew: boolean
}

// Secret HMAC: env SESSION_SECRET o autogenerado persistido en kv (solo dev).
// En producción SESSION_SECRET es obligatorio (config.ts valida); el fallback
// a kv queda como comodidad de desarrollo (issue #168).
export function getSecret(prodDb: Database.Database, envSecret: string | undefined): string {
  if (envSecret) return envSecret
  let secret = kvGet(prodDb, 'session_secret')
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex')
    kvSet(prodDb, 'session_secret', secret)
    log.warn('session_secret_generated', { reason: 'no_env_secret', stored: 'kv_fallback' })
  } else {
    log.warn('session_secret_from_kv', { reason: 'no_env_secret', stored: 'kv_fallback' })
  }
  return secret
}

function hmac(secret: string, value: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex')
}

function validSignature(secret: string, id: string, sig: string): boolean {
  const expected = Buffer.from(hmac(secret, id), 'hex')
  const given = Buffer.from(String(sig), 'hex')
  return expected.length === given.length && crypto.timingSafeEqual(expected, given)
}

export function cookieFor(
  secret: string,
  sessionId: string,
  { secure, maxAgeMs = SESSION_TTL_MS }: { secure: boolean; maxAgeMs?: number }
): string {
  return stringifySetCookie({
    name: COOKIE_NAME,
    value: `${sessionId}.${hmac(secret, sessionId)}`,
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: Math.floor(maxAgeMs / 1000),
    path: '/',
  })
}

export function clearCookie({ secure }: { secure: boolean }): string {
  return stringifySetCookie({
    name: COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  })
}

export function createSession(db: Database.Database, userId: string, ua: string | undefined): { id: string; csrfToken: string } {
  const id = crypto.randomUUID()
  const csrfToken = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, ua, csrf_token) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, now, now + SESSION_TTL_MS, ua || null, csrfToken)
  return { id, csrfToken }
}

export function destroySession(db: Database.Database, sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId)
}

const USER_PUBLIC_COLS = 'id, username, display_name, email, phone, color, language, role, expenses_enabled, anti_slip_threshold, created_at'

// Resuelve la cookie de sesión contra la BD de producción y, si no está,
// contra la BD demo. Devuelve null si no hay sesión válida.
export function resolveSession(
  ctx: AuthContext,
  cookieHeader: string | undefined,
  ua: string | undefined
): ResolvedSession | null {
  const cookies = parseCookie(cookieHeader || '')
  const raw = cookies[COOKIE_NAME]
  if (!raw) return null
  const dot = raw.lastIndexOf('.')
  if (dot < 1) return null
  const id = raw.slice(0, dot)
  const sig = raw.slice(dot + 1)
  if (!validSignature(ctx.secret, id, sig)) return null

  const now = Date.now()
  const candidates: Array<[Database.Database | null | undefined, boolean]> = [
    [ctx.prod, false],
    [ctx.demo, true],
  ]
  for (const [db, isDemo] of candidates) {
    if (!db) continue
    const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined
    if (!s || s.expires_at <= now) continue
    // El User-Agent cambia con actualizaciones legítimas del navegador o del
    // WebView de la PWA; ya no se invalida la sesión, solo se actualiza el
    // fingerprint registrado (issue #251). El robo de cookie sigue mitigado
    // por httpOnly + SameSite=Lax + HMAC de la cookie.
    if (s.ua && ua && s.ua !== ua) {
      db.prepare('UPDATE sessions SET ua = ? WHERE id = ?').run(ua, id)
      log.info('session_ua_updated', { sessionId: id, reason: 'ua_changed' })
    }
    const user = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(s.user_id) as
      | SessionUser
      | undefined
    if (!user) continue
    const renew = s.expires_at - now < SESSION_RENEW_THRESHOLD_MS
    return { db, demo: isDemo, user, sessionId: id, csrfToken: s.csrf_token, renew }
  }
  return null
}

// Rutas públicas bajo /api (todo lo demás requiere sesión)
const PUBLIC_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/demo',
  '/api/auth/logout',
])

export function requireAuth(ctx: AuthContext): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const path = c.req.path
    // GET /api/settings/demo es público: la pantalla de login lo consulta
    // para saber si debe mostrar el botón "Entrar como demo".
    const isPublic =
      PUBLIC_PATHS.has(path) ||
      path.startsWith('/api/ha/tasks') ||
      (path.startsWith('/api/invite/') &&
        (c.req.method === 'GET' || c.req.method === 'PUT' || (c.req.method === 'POST' && path.endsWith('/comments')))) ||
      (path === '/api/settings/demo' && c.req.method === 'GET')
    if (isPublic) return next()

    const session = resolveSession(ctx, c.req.header('cookie'), c.req.header('user-agent'))
    if (!session) httpError(401, ERROR_CODES.AUTH_REQUIRED)
    // Renovación deslizante (issue #251): si la sesión queda por debajo del
    // umbral, extender su vida y re-emitir la cookie con maxAge fresco.
    if (session.renew) {
      const expiresAt = Date.now() + SESSION_TTL_MS
      session.db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expiresAt, session.sessionId)
      c.header('set-cookie', cookieFor(ctx.secret, session.sessionId, {
        secure: ctx.cookieSecure === true,
        maxAgeMs: SESSION_TTL_MS,
      }))
    }
    c.set('db', session.db)
    c.set('user', session.user)
    c.set('demo', session.demo)
    c.set('sessionId', session.sessionId)
    await next()
  }
}

// Usuario de la sesión actual. requireAuth ya garantizó que existe en /api/*,
// así que esto solo estrecha el tipo (null → SessionUser) sin ramas extra.
export function currentUser(c: Context<AppEnv>): SessionUser {
  const user = c.get('user')
  if (!user) httpError(401, ERROR_CODES.AUTH_REQUIRED)
  return user
}

// Lanza 403 AUTH_FORBIDDEN si el usuario de la sesión no es admin.
// (Antes devolvía una Response; ahora el envelope lo construye app.onError.)
export function requireAdmin(c: Context<AppEnv>): void {
  const user = c.get('user')
  if (!user || user.role !== 'admin') {
    httpError(403, ERROR_CODES.AUTH_FORBIDDEN)
  }
}

// --- Login / logout -------------------------------------------------------

const DUMMY_HASH = '$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ012'

export async function verifyLogin(db: Database.Database, username: string, password: string): Promise<SessionUser | null> {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH)
    return null
  }
  const valid = await bcrypt.compare(password, user.password_hash)
  if (!valid) return null
  const { password_hash: _passwordHash, ...pub } = user
  return pub
}

export async function registerUser(
  db: Database.Database,
  username: string,
  password: string,
  { color = 'slate', language = 'auto', role = 'user' }: { color?: string; language?: string; role?: string } = {}
): Promise<SessionUser | null> {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (existing) return null
  const hash = await bcrypt.hash(password, 10)
  const id = crypto.randomUUID()
  db.prepare(
    'INSERT INTO users (id, username, display_name, password_hash, color, language, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, username, username, hash, color, language, role, Date.now())
  return db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(id) as SessionUser
}

export function updateUser(
  db: Database.Database,
  id: string,
  updates: Partial<Record<string, unknown>>
): SessionUser | null {
  const fields: string[] = []
  const values: unknown[] = []
  for (const key of ['display_name', 'email', 'phone', 'language', 'color', 'expenses_enabled', 'anti_slip_threshold']) {
    if (updates[key] !== undefined) {
      fields.push(`${key} = ?`)
      // SQLite no acepta booleans: coerción explícita a 1/0 (bug #172).
      values.push(key === 'expenses_enabled' ? (updates[key] ? 1 : 0) : updates[key])
    }
  }
  if (fields.length === 0) return null
  values.push(id)
  db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  return db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(id) as SessionUser
}

export async function changePassword(
  db: Database.Database,
  userId: string,
  current: string,
  next: string
): Promise<'ok' | 'error' | 'wrong-current'> {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
    | { password_hash: string }
    | undefined
  if (!row) return 'error'
  const valid = await bcrypt.compare(current, row.password_hash)
  if (!valid) return 'wrong-current'
  const hash = await bcrypt.hash(next, 10)
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId)
  return 'ok'
}

export function destroyOtherSessions(db: Database.Database, userId: string, currentSessionId: string | null): void {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, currentSessionId)
}

// Bootstrap: crea el admin inicial en users desde .env (idempotente).
export async function ensureBootstrapAdmin(
  db: Database.Database,
  username: string,
  password: string | undefined
): Promise<boolean> {
  if (!password) {
    log.warn('bootstrap_admin_skipped', { reason: 'auth_pass_missing' })
    return false
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (existing) return false
  const hash = await bcrypt.hash(password, 10)
  db.prepare(
    "INSERT INTO users (id, username, display_name, password_hash, color, language, role, created_at) VALUES (?, ?, ?, ?, 'violet', 'auto', 'admin', ?)"
  ).run(crypto.randomUUID(), username, username, hash, Date.now())
  log.info('bootstrap_admin_created', { username })
  return true
}

// --- Rate-limit de login en SQLite (persiste tras reinicios) --------------

/** Socket del servidor Node, solo presente con @hono/node-server. */
interface NodeServerEnv {
  incoming?: { socket?: { remoteAddress?: string } }
}

// IP del cliente para rate-limit/decisiones por IP. Por defecto se usa la IP
// del socket (peer directo): X-Forwarded-For lo puede falsificar cualquiera, y
// confiarlo sin validar permite saltarse el bloqueo de login (issue #167).
// SOLO si TRUSTED_PROXY está configurado y el peer directo coincide con él se
// toma el primer valor de X-Forwarded-For (cliente real tras el proxy).
function clientIp(c: Context<AppEnv>): string {
  const peer = (c.env as NodeServerEnv | undefined)?.incoming?.socket?.remoteAddress || 'unknown'
  const trusted = process.env.TRUSTED_PROXY
  if (trusted && peer === trusted) {
    return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || peer
  }
  return peer
}

export function loginRateLimited(db: Database.Database, c: Context<AppEnv>): boolean {
  const row = db.prepare('SELECT locked_until FROM login_attempts WHERE ip = ?').get(clientIp(c)) as
    | { locked_until: number }
    | undefined
  return !!row && row.locked_until > Date.now()
}

export function registerLoginFail(db: Database.Database, c: Context<AppEnv>): void {
  const ip = clientIp(c)
  db.prepare(
    `INSERT INTO login_attempts (ip, attempts, locked_until) VALUES (?, 1, 0)
     ON CONFLICT(ip) DO UPDATE SET
       attempts = attempts + 1,
       locked_until = CASE WHEN attempts >= 4 THEN ? ELSE locked_until END`
  ).run(ip, Date.now() + LOCK_MS)
}

export function loginOk(db: Database.Database, c: Context<AppEnv>): void {
  db.prepare('DELETE FROM login_attempts WHERE ip = ?').run(clientIp(c))
}
