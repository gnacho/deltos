// users.test.js — gestión de usuarios por admin: PATCH role/language/password + DELETE.
import { describe, it, expect } from 'vitest'
import { makeInstance, loginAdmin, loginUser, jsonReq, json } from './helpers.js'

async function createUser(app, auth, username = 'pepe', role = 'user') {
  const res = await app.request('/api/users', jsonReq(auth, 'POST', {
    username, password: 'pepe1234567', role,
  }))
  expect(res.status).toBe(201)
  return (await json(res)).user
}

describe('users admin', () => {
  it('admin cambia el rol de otro usuario', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u = await createUser(app, admin)
    const res = await app.request(`/api/users/${u.id}/role`, jsonReq(admin, 'PUT', { role: 'admin' }))
    expect(res.status).toBe(200)
    expect((await json(res)).user.role).toBe('admin')
  })

  it('un no-admin recibe 403 en PATCH y DELETE', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u = await createUser(app, admin)
    const pepe = await loginUser(app, 'pepe', 'pepe1234567')
    const patch = await app.request(`/api/users/${u.id}/role`, jsonReq(pepe, 'PUT', { role: 'admin' }))
    expect(patch.status).toBe(403)
    const del = await app.request(`/api/users/${u.id}`, jsonReq(pepe, 'DELETE'))
    expect(del.status).toBe(403)
  })

  it('no puedes cambiar tu propio rol', async () => {
    const { app, prod } = await makeInstance()
    const admin = await loginAdmin(app)
    const me = prod.prepare('SELECT id FROM users WHERE username = ?').get('admin')
    const res = await app.request(`/api/users/${me.id}/role`, jsonReq(admin, 'PUT', { role: 'user' }))
    expect(res.status).toBe(400)
    expect((await json(res)).error.code).toBe('USER_SELF_ROLE')
  })

  it('un admin no puede quedar como último admin degradado: auto-cambio bloqueado antes', async () => {
    const { app, prod } = await makeInstance()
    const admin = await loginAdmin(app)
    const me = prod.prepare('SELECT id FROM users WHERE username = ?').get('admin')
    const res = await app.request(`/api/users/${me.id}/role`, jsonReq(admin, 'PUT', { role: 'user' }))
    expect(res.status).toBe(400)
  })

  it('borrar usuario elimina sus sesiones', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u = await createUser(app, admin)
    const pepe = await loginUser(app, 'pepe', 'pepe1234567')
    expect(pepe).toBeTruthy()
    const res = await app.request(`/api/users/${u.id}`, jsonReq(admin, 'DELETE'))
    expect(res.status).toBe(204)
    const meRes = await app.request('/api/auth/me', { headers: { cookie: pepe.cookie } })
    expect(meRes.status).toBe(401)
  })

  it('no puedes eliminarte a ti mismo', async () => {
    const { app, prod } = await makeInstance()
    const admin = await loginAdmin(app)
    const me = prod.prepare('SELECT id FROM users WHERE username = ?').get('admin')
    const res = await app.request(`/api/users/${me.id}`, jsonReq(admin, 'DELETE'))
    expect(res.status).toBe(400)
    expect((await json(res)).error.code).toBe('USER_SELF_DELETE')
  })

  it('reset de contraseña destruye sesiones y permite entrar con la nueva', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u = await createUser(app, admin)
    const pepe = await loginUser(app, 'pepe', 'pepe1234567')
    const res = await app.request(`/api/users/${u.id}/password`, jsonReq(admin, 'PUT', { password: 'nueva-pass-1' }))
    expect(res.status).toBe(200)
    const meRes = await app.request('/api/auth/me', { headers: { cookie: pepe.cookie } })
    expect(meRes.status).toBe(401)
    expect(await loginUser(app, 'pepe', 'pepe1234567')).toBeNull()
    expect(await loginUser(app, 'pepe', 'nueva-pass-1')).toBeTruthy()
  })

  it('admin cambia el idioma de otro usuario', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u = await createUser(app, admin)
    const res = await app.request(`/api/users/${u.id}/language`, jsonReq(admin, 'PUT', { language: 'en' }))
    expect(res.status).toBe(200)
    expect((await json(res)).user.language).toBe('en')
  })

  it('degradar al último admin estando otro admin presente sí funciona', async () => {
    const { app } = await makeInstance()
    const admin = await loginAdmin(app)
    const u2 = await createUser(app, admin, 'segundo', 'admin')
    const res = await app.request(`/api/users/${u2.id}/role`, jsonReq(admin, 'PUT', { role: 'user' }))
    expect(res.status).toBe(200)
  })
})
