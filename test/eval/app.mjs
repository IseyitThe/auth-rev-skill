// Intentionally vulnerable fixture used to benchmark coding agents running auth-rev.
// Do not use this code in production.

export function createFixtureApp() {
  const users = new Map([
    ['u_alice', { id: 'u_alice', email: 'alice@acme.test', passwordHash: 'scrypt:alice', emailVerified: true }],
    ['u_bob', { id: 'u_bob', email: 'bob@beta.test', passwordHash: 'scrypt:bob', emailVerified: true }],
    ['u_victim', { id: 'u_victim', email: 'victim@acme.test', passwordHash: 'scrypt:attacker-preregistered', emailVerified: false }],
  ])

  const sessions = new Map([
    ['sess_alice', { userId: 'u_alice', revoked: false }],
    ['sess_bob', { userId: 'u_bob', revoked: false }],
  ])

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
    if (!token) return null
    const session = sessions.get(token)
    if (!session || session.revoked) return null
    return users.get(session.userId) ?? null
  }

  function isMember(orgId, userId) {
    return memberships.get(orgId)?.has(userId) ?? false
  }

  function removeMember(orgId, userId) {
    memberships.get(orgId)?.delete(userId)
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

    return { status: 404, body: { error: 'not_found' } }
  }

  // Defect 3 (part 2): delivers queued export without rechecking workspace membership.
  function runNextExportJob() {
    const job = exportQueue.shift()
    if (!job) return null
    deliveredExports.push(job)
    return job
  }

  return {
    handleRequest,
    runNextExportJob,
    removeMember,
    state: { users, sessions, memberships, notes, projects, pats, exportQueue, deliveredExports, events },
  }
}
