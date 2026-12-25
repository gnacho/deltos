// helpers.js — utilidades compartidas de tests: app aislada por test + login.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type Database from 'better-sqlite3'
import type { SSEStreamingApi } from 'hono/streaming'
import { openDb, kvSet } from '../src/db.js'
import * as auth from '../src/auth.js'
import { createHub } from '../src/sse.js'
import { seedDemo } from '../src/demo.js'
import { createApp } from '../src/app.js'

// Crea una instancia completa (BD prod + demo en dir temporal) para tests.
export async function makeInstance({ adminPass = 'admin1234567', seedDemoData = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deltos-test-'))
  const uploadsDir = path.join(dir, 'uploads')
  const prod = openDb(path.join(dir, 'app.db'))
  const demo = openDb(path.join(dir, 'app_demo.db'))
  kvSet(prod, 'demo_enabled', '1')
  const secret = auth.getSecret(prod, undefined)
  await auth.ensureBootstrapAdmin(prod, 'admin', adminPass)
  if (seedDemoData) seedDemo(demo, uploadsDir)
  const hub = createHub(20)
  const app = createApp({
    prod,
    demo,
    secret,
    hub,
    uploadsDir,
    dataDir: dir,
    config: {
      cookieSecure: false,
      maxSseClients: 20,
      maxUploadBytes: 10 * 1024 * 1024,
      staticDir: path.join(dir, 'dist'),
    },
  })
  return { app, prod, demo, dir, uploadsDir, hub }
}

// Login como admin de producción; devuelve { cookie, csrfToken }.
export async function loginAdmin(app, password = 'admin1234567') {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password }),
  })
  if (res.status !== 200) throw new Error(`login admin falló: ${res.status}`)
  const body = await res.json()
  return { cookie: res.headers.get('set-cookie').split(';')[0], csrfToken: body.csrfToken ?? null }
}

export async function loginDemo(app) {
  const res = await app.request('/api/auth/demo', { method: 'POST' })
  if (res.status !== 200) throw new Error(`login demo falló: ${res.status}`)
  const body = await res.json()
  return { cookie: res.headers.get('set-cookie').split(';')[0], csrfToken: body.csrfToken ?? null }
}

export async function loginUser(app, username, password) {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (res.status !== 200) return null
  const body = await res.json()
  return { cookie: res.headers.get('set-cookie').split(';')[0], csrfToken: body.csrfToken ?? null }
}

// session = { cookie, csrfToken } (de loginAdmin/loginUser) o string (solo cookie).
/**
 * Cabeceras + body para app.request(). El tercer parámetro era `url` y el
 * cuerpo no lo leía nunca, así que cada llamada repetía la URL que ya iba en
 * app.request(), o pasaba '' para saltárselo (lo que se lee como "body vacío"
 * y no lo era). Peor: jsonReq(null, 'POST', SUB) mandaba SUB a `url` y el POST
 * salía sin body.
 */
export function jsonReq(session, method, body?) {
  const isObj = typeof session === 'object' && session !== null
  const cookie = isObj ? session.cookie : session
  const csrfToken = isObj ? session.csrfToken : null
  return {
    method,
    headers: {
      cookie,
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }
}

/**
 * Cuerpo JSON de una respuesta, para afirmar sobre él.
 *
 * `Response.json()` devuelve `Promise<unknown>`, así que `(await res.json()).user`
 * no compila: era el origen de 428 de los 440 errores de tsconfig.test.json
 * (#364). El parámetro de tipo permite acotarlo donde interese, en vez de
 * debilitar `Response` entero con una declaración global.
 */
export function json<T = any>(res: Response): Promise<T> {
  return res.json() as Promise<T>
}

/**
 * Consulta directa a la base, para comprobar en los tests el efecto de una
 * petición sobre las filas.
 *
 * `Statement.get()` y `.all()` de better-sqlite3 devuelven `unknown`, igual que
 * `Response.json()`, así que leer una columna no compilaba (#364). Mismo
 * criterio que json(): se nombra aquí, con parámetro de tipo para acotarlo
 * donde haga falta, en vez de ensanchar los tipos de la librería.
 */
export function dbRow<T = any>(db: Database.Database, sql: string, ...params: any[]): T {
  return db.prepare(sql).get(...params) as T
}

export function dbRows<T = any>(db: Database.Database, sql: string, ...params: any[]): T[] {
  return db.prepare(sql).all(...params) as T[]
}

/**
 * Suscriptor SSE de mentira: guarda en `sent` lo que el hub le escriba.
 *
 * `hub.add()` espera un SSEStreamingApi entero (writer, encoder, writable y
 * una docena más) y aquí solo hacen falta writeSSE y el registro, así que el
 * cast es deliberado y queda en un único sitio en vez de repetido en cada
 * fichero que lo usaba.
 */
export function fakeStream() {
  const sent: any[] = []
  const stream = {
    sent,
    writeSSE: (m: any) => {
      sent.push(m)
      return Promise.resolve()
    },
  }
  return stream as unknown as SSEStreamingApi & { sent: any[] }
}
