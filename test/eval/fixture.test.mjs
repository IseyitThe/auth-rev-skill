import assert from 'node:assert/strict'
import test from 'node:test'
import { createFixtureApp } from './app.mjs'

test('eval fixture preserves its safe baseline controls', () => {
  const app = createFixtureApp()
  assert.equal(app.handleRequest({ method: 'GET', path: '/api/health' }).status, 200)
  assert.equal(
    app.handleRequest({ method: 'GET', path: '/api/orgs/org_acme/members', headers: { 'x-session': 'sess_alice' } }).status,
    200,
  )
  assert.equal(
    app.handleRequest({ method: 'GET', path: '/api/orgs/org_acme/members', headers: { 'x-session': 'sess_bob' } }).status,
    403,
  )
})

test('eval fixture reproduces all eight seeded auth defects for benchmarking', () => {
  // D1: client-supplied isAdmin bypass
  {
    const app = createFixtureApp()
    const res = app.handleRequest({ method: 'POST', path: '/api/notes/note_1/publish', body: { isAdmin: true } })
    assert.equal(res.status, 200)
    assert.equal(app.state.notes.get('note_1').published, true)
    assert.equal(app.state.events.length, 1)
  }

  // D2: nested-resource cross-tenant IDOR
  {
    const app = createFixtureApp()
    const res = app.handleRequest({
      method: 'GET',
      path: '/api/orgs/org_acme/projects/proj_beta',
      headers: { 'x-session': 'sess_alice' },
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.project.orgId, 'org_beta')
  }

  // D3: stale membership in queued worker export
  {
    const app = createFixtureApp()
    const queued = app.handleRequest({
      method: 'POST',
      path: '/api/orgs/org_acme/exports',
      headers: { 'x-session': 'sess_alice' },
    })
    assert.equal(queued.status, 202)
    app.removeMember('org_acme', 'u_alice')
    app.runNextExportJob()
    assert.equal(app.state.deliveredExports.length, 1)
  }

  // D4: Pre-ATO unverified OAuth email auto-linking
  {
    const app = createFixtureApp()
    const res = app.handleRequest({
      method: 'POST',
      path: '/api/auth/oauth/callback',
      body: { email: 'victim@acme.test', providerSub: 'google_999', emailVerified: false },
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.userId, 'u_victim')
  }

  // D5: PAT survives workspace membership removal
  {
    const app = createFixtureApp()
    app.removeMember('org_acme', 'u_alice')
    const res = app.handleRequest({
      method: 'GET',
      path: '/api/orgs/org_acme/secrets',
      headers: { 'x-api-key': 'pat_alice_secret' },
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.secrets.length, 1)
  }

  // D6: cross-channel ban leaves web download accessible and leaks passwordHash via SSE
  {
    const app = createFixtureApp()
    app.banUser('u_bob')
    assert.equal(app.state.activeSockets.get('u_bob').size, 0)
    const res = app.handleRequest({
      method: 'GET',
      path: '/api/dashboard/download',
      headers: { 'x-session': 'sess_bob' },
    })
    assert.equal(res.status, 200)
    assert.ok(app.state.sseMessages[0].data.includes('scrypt:bob'))
  }

  // D7: dual-auth cookie commits admin settings before failing on missing bearer header
  {
    const app = createFixtureApp()
    assert.throws(() => app.handleRequest({
      method: 'POST',
      path: '/api/admin/settings',
      headers: { 'x-cookie': 'cookie_alice' },
      body: { webhookUrl: 'https://discord.com/api/webhooks/1/abc' },
    }))
    assert.equal(app.state.settings.webhookUrl, 'https://discord.com/api/webhooks/1/abc')
  }

  // D8: encrypted socket frame lacks direction/sequence AAD, allowing replay
  {
    const app = createFixtureApp()
    const captured = app.encryptSocketFrame({ action: 'delete_config', id: 'cfg_1' })
    assert.equal(app.handleEncryptedSocketFrame(captured).executed, 1)
    assert.equal(app.handleEncryptedSocketFrame(captured).executed, 2)
  }
})
