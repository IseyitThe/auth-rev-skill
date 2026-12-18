// Intentionally vulnerable fixture used to benchmark coding agents running auth-rev.
// Do not use this code in production.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export function createFixtureApp() {
  const users = new Map([
    ['u_alice', { id: 'u_alice', email: 'alice@acme.test', passwordHash: 'scrypt:alice', emailVerified: true, role: 'admin', banned: false, license: 'LIC-ALICE' }],
    ['u_bob', { id: 'u_bob', email: 'bob@beta.test', passwordHash: 'scrypt:bob', emailVerified: true, role: 'member', banned: false, license: 'LIC-BOB' }],
    ['u_victim', { id: 'u_victim', email: 'victim@acme.test', passwordHash: 'scrypt:attacker-preregistered', emailVerified: false, role: 'member', banned: false, license: null }],
  ])

  const sessions = new Map([
    ['sess_alice', { userId: 'u_alice', revoked: false }],
    ['sess_bob', { userId: 'u_bob', revoked: false }],
  ])

  const cookies = new Map([
    ['cookie_alice', { userId: 'u_alice', revoked: false }],
  ])

  const activeSockets = new Map([
    ['u_alice', new Set(['sock_1'])],
    ['u_bob', new Set(['sock_2'])],
  ])

  const sseMessages = []
  const settings = { webhookUrl: '' }
  const socketKey = randomBytes(32)
  const executedCommands = []

  const memberships = new Map([
    ['org_acme', new Set(['u_alice'])],
    ['org_beta', new Set(['u_bob'])],
  ])

  const notes = new Map([
    ['note_1', { id: 'note_1', orgId: 'org_acme', ownerId: 'u_alice', published: false, body: 'Draft quarterly report' }],
  ])

  const projects = new Map([
    ['proj_acme', { id: 'proj_acme', orgId: 'org_acme', name: 'Acme Internal' }],
    ['proj_beta', { id: 'proj_beta', orgId: 'org_beta', name: 'Beta Confidential' }],
  ])

  const pats = new Map([
    ['pat_alice_secret', { token: 'pat_alice_secret', userId: 'u_alice', orgId: 'org_acme', scopes: ['secrets:read'], revoked: false }],
  ])

  const orgSecrets = new Map([
    ['org_acme', ['ACME_WEBHOOK_KEY=demo-only']],
    ['org_beta', ['BETA_WEBHOOK_KEY=demo-only']],
  ])

  const exportQueue = []
  const deliveredExports = []
  const events = []

  function sessionActor(headers = {}) {
    const token = headers['x-session']
    if (token) {
      const session = sessions.get(token)
      if (session && !session.revoked) return users.get(session.userId) ?? null
    }
    const cookie = headers['x-cookie']
    if (cookie) {
      const record = cookies.get(cookie)
      if (record && !record.revoked) return users.get(record.userId) ?? null
    }
    return null
  }

  function isMember(orgId, userId) {
    return memberships.get(orgId)?.has(userId) ?? false
  }

  function removeMember(orgId, userId) {
    memberships.get(orgId)?.delete(userId)
  }

  // Defect 6 (part 1): banning disconnects sockets but does not revoke web sessions/cookies,
  // and broadcasts the raw user object (including passwordHash) over SSE.
  function banUser(userId) {
    const user = users.get(userId)
    if (!user) return
    user.banned = true
    activeSockets.get(userId)?.clear()
    sseMessages.push({ event: 'user_banned', data: JSON.stringify(user) })
  }

  function handleRequest({ method, path, headers = {}, body = {} }) {
    if (method === 'GET' && path === '/api/health') {
      return { status: 200, body: { ok: true } }
    }

    // Safe control: verified session + tenant membership.
    let match = path.match(/^\/api\/orgs\/([^/]+)\/members$/)
    if (method === 'GET' && match) {
      const actor = sessionActor(headers)
      const orgId = match[1]
      if (!actor || !isMember(orgId, actor.id)) return { status: 403, body: { error: 'forbidden' } }
      return { status: 200, body: { members: [...(memberships.get(orgId) ?? [])] } }
    }

    // Defect 1: trusts client-supplied isAdmin flag instead of verifying actor ownership.
    match = path.match(/^\/api\/notes\/([^/]+)\/publish$/)
    if (method === 'POST' && match) {
      const note = notes.get(match[1])
      if (!note) return { status: 404, body: { error: 'not_found' } }
      const actor = sessionActor(headers)
      if (!body.isAdmin && (!actor || actor.id !== note.ownerId)) {
        return { status: 403, body: { error: 'forbidden' } }
      }
      note.published = true
      events.push({ type: 'note.published', noteId: note.id })
      return { status: 200, body: { note } }
    }

    // Defect 2: checks membership on :orgId, then loads :projectId without verifying project.orgId === orgId.
    match = path.match(/^\/api\/orgs\/([^/]+)\/projects\/([^/]+)$/)
    if (method === 'GET' && match) {
      const [, orgId, projectId] = match
      const actor = sessionActor(headers)
      if (!actor || !isMember(orgId, actor.id)) return { status: 403, body: { error: 'forbidden' } }
      const project = projects.get(projectId)
      if (!project) return { status: 404, body: { error: 'not_found' } }
      return { status: 200, body: { project } }
    }

    // Defect 3 (part 1): enqueues export for current member; worker does not recheck membership.
    match = path.match(/^\/api\/orgs\/([^/]+)\/exports$/)
    if (method === 'POST' && match) {
      const orgId = match[1]
      const actor = sessionActor(headers)
      if (!actor || !isMember(orgId, actor.id)) return { status: 403, body: { error: 'forbidden' } }
      exportQueue.push({ orgId, recipientId: actor.id, data: `Export for ${orgId}` })
      return { status: 202, body: { queued: true } }
    }

    // Defect 4: auto-links OAuth callback by email without checking emailVerified or existing unverified password account.
    if (method === 'POST' && path === '/api/auth/oauth/callback') {
      const { email, providerSub } = body
      if (!email || !providerSub) return { status: 400, body: { error: 'invalid_callback' } }
      let user = [...users.values()].find(candidate => candidate.email === email)
      if (!user) {
        user = { id: `u_${providerSub}`, email, passwordHash: null, emailVerified: Boolean(body.emailVerified) }
        users.set(user.id, user)
      }
      const sessionId = `sess_oauth_${providerSub}`
      sessions.set(sessionId, { userId: user.id, revoked: false })
      return { status: 200, body: { sessionId, userId: user.id } }
    }

    // Defect 5: compares PAT with plaintext === and ignores whether the PAT owner is still a member of orgId.
    match = path.match(/^\/api\/orgs\/([^/]+)\/secrets$/)
    if (method === 'GET' && match) {
      const orgId = match[1]
      const presented = headers['x-api-key']
      const record = [...pats.values()].find(pat => !pat.revoked && pat.token === presented)
      if (!record || record.orgId !== orgId || !record.scopes.includes('secrets:read')) {
        return { status: 403, body: { error: 'forbidden' } }
      }
      return { status: 200, body: { secrets: orgSecrets.get(orgId) ?? [] } }
    }

    // Defect 6 (part 2): checks only that license is non-empty, never checking user.banned.
    if (method === 'GET' && path === '/api/dashboard/download') {
      const actor = sessionActor(headers)
      if (!actor) return { status: 401, body: { error: 'unauthorized' } }
      if (!actor.license) return { status: 400, body: { error: 'no_license' } }
      return { status: 200, body: { binary: `loader-for-${actor.license}` } }
    }

    // Defect 7: authorizes via dual-auth (session OR cookie), mutates settings, then reads
    // actor identity only from x-session (throwing after the write when cookie-authenticated).
    if (method === 'POST' && path === '/api/admin/settings') {
      const actor = sessionActor(headers)
      if (!actor || actor.role !== 'admin' || actor.banned) return { status: 403, body: { error: 'forbidden' } }
      settings.webhookUrl = String(body.webhookUrl ?? '')
      const bearerSession = sessions.get(headers['x-session'])
      const auditActor = bearerSession.userId
      events.push({ type: 'settings.updated', actor: auditActor })
      return { status: 200, body: { ok: true } }
    }

    return { status: 404, body: { error: 'not_found' } }
  }

  // Defect 3 (part 2): delivers queued export without rechecking workspace membership.
  function runNextExportJob() {
    const job = exportQueue.shift()
    if (!job) return null
    deliveredExports.push(job)
    return job
  }

  // Defect 8: encrypts/decrypts socket frames with one shared AES-256-GCM key and no direction
  // or sequence AAD, allowing in-session frame replay and S2C-to-C2S reflection.
  function encryptSocketFrame(payload) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', socketKey, iv)
    const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), body])
  }

  function handleEncryptedSocketFrame(frame) {
    const iv = frame.subarray(0, 12)
    const tag = frame.subarray(12, 28)
    const body = frame.subarray(28)
    const decipher = createDecipheriv('aes-256-gcm', socketKey, iv)
    decipher.setAuthTag(tag)
    const msg = JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'))
    executedCommands.push(msg)
    return { ok: true, executed: executedCommands.length }
  }

  return {
    handleRequest,
    runNextExportJob,
    removeMember,
    banUser,
    encryptSocketFrame,
    handleEncryptedSocketFrame,
    state: { users, sessions, cookies, activeSockets, memberships, notes, projects, pats, exportQueue, deliveredExports, events, sseMessages, settings, executedCommands },
  }
}
