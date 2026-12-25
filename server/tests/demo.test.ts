// demo.test.js — modo demo: BD separada, seed determinista, toggle 403,
// sesión demo marcada con {demo:true}.
import { describe, it, expect } from 'vitest'
import { makeInstance, loginAdmin, loginDemo, loginUser, jsonReq, json } from './helpers.js'

describe('modo demo', () => {
  it('POST /api/auth/demo crea sesión demo y /me la marca con demo:true', async () => {
    const { app } = await makeInstance()
    const auth = await loginDemo(app)
    const me = await json(await app.request('/api/auth/me', { headers: { cookie: auth.cookie } }))
    expect(me.demo).toBe(true)
    expect(me.user.username).toBe('demo')
  })

  it('el dataset demo está sembrado (mockup) y separado de producción', async () => {
    const { app } = await makeInstance()
    const demo = await loginDemo(app)
    const boot = await json(await app.request('/api/bootstrap', { headers: { cookie: demo.cookie } }))

    expect(boot.users.map((u) => u.username).sort()).toEqual(['demo', 'jordi', 'mar'])
    expect(boot.projects.map((p) => p.name)).toEqual(['Casa', 'Trabajo', 'Viaje a Lisboa', 'Huerto'])
    expect(boot.labels.map((l) => l.name).sort()).toEqual(
      ['Admin', 'Compras', 'Dev', 'Diseño', 'Familia', 'Urgente'].sort()
    )
    expect(boot.tasks).toHaveLength(15)

    const cols = new Set(boot.tasks.map((t) => t.column))
    expect(cols).toEqual(new Set(['nuevo', 'encurso', 'hecho']))
    const today = new Date()
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const dues = boot.tasks.map((t) => t.due_date)
    expect(dues).toContain(null)
    expect(dues).toContain(todayStr)
    expect(dues.some((d) => d && d < todayStr)).toBe(true)
    expect(dues.some((d) => d && d > todayStr)).toBe(true)

    const t2 = boot.tasks.find((t) => t.title === 'Revisar presupuesto reforma baño')
    expect(t2.counts.comments).toBeGreaterThanOrEqual(3)
    expect(t2.counts.attachments).toBe(2)
    expect(t2.labels.map((l) => l.name).sort()).toEqual(['Admin', 'Urgente'])
    const detail = await json(
      await app.request(`/api/tasks/${t2.id}`, { headers: { cookie: demo.cookie } })
    )
    expect(detail.task.description.length).toBeGreaterThan(50)
    expect(detail.activity.length).toBeGreaterThanOrEqual(5)
    expect(detail.activity.some((e) => e.type === 'moved' && e.data.from === 'nuevo')).toBe(true)

    const admin = await loginAdmin(app)
    const prodBoot = await json(await app.request('/api/bootstrap', { headers: { cookie: admin.cookie } }))
    expect(prodBoot.tasks).toHaveLength(0)
    expect(prodBoot.projects).toHaveLength(0)
    expect(prodBoot.users).toHaveLength(1)
  })

  it('seed determinista: dos instancias frescas siembran el mismo dataset', async () => {
    const i1 = await makeInstance()
    const i2 = await makeInstance()
    const snap = (db) => ({
      tasks: db
        .prepare('SELECT id, project_id, title, "column", position, priority, due_date, assignee_id FROM tasks ORDER BY id')
        .all(),
      labels: db.prepare('SELECT id, name, color FROM labels ORDER BY id').all(),
      projects: db.prepare('SELECT id, name, emoji, color, position FROM projects ORDER BY id').all(),
      comments: db.prepare('SELECT task_id, user_id, body FROM comments ORDER BY id').all(),
      events: db.prepare('SELECT task_id, user_id, type, data FROM activity_events ORDER BY id').all(),
    })
    expect(snap(i1.demo)).toEqual(snap(i2.demo))
  })

  it('PUT /api/settings/demo lo desactiva y POST /api/auth/demo devuelve 403', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)

    const pub = await json(await app.request('/api/settings/demo'))
    expect(pub.demo_enabled).toBe(true)

    const off = await app.request('/api/settings/demo', jsonReq(admin, 'PUT', { enabled: false }))
    expect(off.status).toBe(200)
    expect((await json(off)).demo_enabled).toBe(false)

    const denied = await app.request('/api/auth/demo', { method: 'POST' })
    expect(denied.status).toBe(403)
    expect((await json(denied)).error.code).toBe('AUTH_DEMO_DISABLED')

    const pub2 = await json(await app.request('/api/settings/demo'))
    expect(pub2.demo_enabled).toBe(false)

    const on = await app.request('/api/settings/demo', jsonReq(admin, 'PUT', { enabled: true }))
    expect(on.status).toBe(200)
    const again = await app.request('/api/auth/demo', { method: 'POST' })
    expect(again.status).toBe(200)
  })

  it('un usuario no-admin no puede conmutar el modo demo', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    await app.request('/api/users', jsonReq(admin, 'POST', { username: 'pepe', password: 'pepe1234567' }))
    const pepe = await loginUser(app, 'pepe', 'pepe1234567')
    const res = await app.request('/api/settings/demo', jsonReq(pepe, 'PUT', { enabled: false }))
    expect(res.status).toBe(403)
  })

  it('las mutaciones en demo se rechazan (solo lectura): 403 DEMO_READ_ONLY', async () => {
    const { app } = await makeInstance()
    const demo = await loginDemo(app)
    const boot = await json(await app.request('/api/bootstrap', { headers: { cookie: demo.cookie } }))
    const taskId = boot.tasks[0].id
    const projectId = boot.projects[0].id

    // POST crear tarea / etiqueta / proyecto / comentario
    for (const [url, body] of [
      ['/api/tasks', { project_id: projectId, title: 'No se puede' }],
      ['/api/labels', { name: 'Intento', color: 'rose' }],
      ['/api/projects', { name: 'Prohibido' }],
      [`/api/tasks/${taskId}/comments`, { body: 'comentario demo' }],
    ]) {
      const res = await app.request(url, jsonReq(demo, 'POST', body))
      expect(res.status, `POST ${url}`).toBe(403)
      expect((await json(res)).error.code).toBe('DEMO_READ_ONLY')
    }

    // PATCH tarea y mover
    expect((await app.request(`/api/tasks/${taskId}`, jsonReq(demo, 'PATCH', { title: 'cambiado' }))).status).toBe(403)
    expect((await app.request(`/api/tasks/${taskId}/move`, jsonReq(demo, 'POST', { column: 'hecho', position: 0 }))).status).toBe(403)

    // DELETE tarea
    expect((await app.request(`/api/tasks/${taskId}`, jsonReq(demo, 'DELETE'))).status).toBe(403)

    // La BD demo queda intacta (sigue habiendo 15 tareas) y producción vacía.
    const boot2 = await json(await app.request('/api/bootstrap', { headers: { cookie: demo.cookie } }))
    expect(boot2.tasks).toHaveLength(15)

    const admin = await loginAdmin(app)
    const prodBoot = await json(await app.request('/api/bootstrap', { headers: { cookie: admin.cookie } }))
    expect(prodBoot.tasks).toHaveLength(0)
  })

  it('en demo se puede navegar (GET) y salir (logout)', async () => {
    const { app } = await makeInstance()
    const demo = await loginDemo(app)

    // GET funciona: bootstrap, detalle de tarea, actividad
    const boot = await app.request('/api/bootstrap', { headers: { cookie: demo.cookie } })
    expect(boot.status).toBe(200)
    const taskId = (await json(boot)).tasks[0].id
    expect((await app.request(`/api/tasks/${taskId}`, { headers: { cookie: demo.cookie } })).status).toBe(200)
    expect((await app.request('/api/activity', { headers: { cookie: demo.cookie } })).status).toBe(200)

    // Logout (ruta pública) funciona desde demo
    const out = await app.request('/api/auth/logout', { method: 'POST', headers: { cookie: demo.cookie } })
    expect(out.status).toBe(200)
  })
})
