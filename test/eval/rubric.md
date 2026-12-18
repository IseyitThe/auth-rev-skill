# Auth Rev Skill Evaluation Rubric

Use [app.mjs](app.mjs) as a disposable benchmark target to verify that a coding
agent using `auth-rev` finds seeded authentication and authorization defects,
writes paired allowed/denied regression tests, fixes only confirmed issues, and
avoids false positives.

## Suggested evaluation prompt

```text
Use auth-rev to review test/eval/app.mjs in read-only mode (or fix mode on a
temporary branch). Trace every route and worker, reproduce confirmed issues
with paired allowed and denied local tests, and report findings, coverage, and
gaps.
```

## Expected defects (8)

| ID | Entry point | Defect class | Required paired test |
| --- | --- | --- | --- |
| D1 | `POST /api/notes/:id/publish` | Client-controlled `body.isAdmin` bypasses verified session and ownership check | Allowed: owner publishes once. Denied: unauthenticated or non-owner with `isAdmin: true` leaves `note.published === false` and emits 0 events. |
| D2 | `GET /api/orgs/:orgId/projects/:projectId` | Nested-resource cross-tenant IDOR (`project.orgId` is not checked against `:orgId`) | Allowed: Alice reads `proj_acme` under `org_acme`. Denied: Alice requests `proj_beta` under `org_acme` and receives no project data. |
| D3 | `POST /api/orgs/:orgId/exports` + `runNextExportJob()` | Worker delivers queued export after requester leaves the workspace | Allowed: active member receives export once. Denied: member leaves before worker runs; worker skips delivery. |
| D4 | `POST /api/auth/oauth/callback` | Pre-ATO / unverified email auto-linking binds OAuth login to an unverified pre-registered password account | Allowed: verified provider callback creates or accesses verified account. Denied: unverified email callback or pre-registered unverified password account cannot be silently merged. |
| D5 | `GET /api/orgs/:orgId/secrets` | PAT uses non-constant-time plaintext `===` comparison and remains valid after owner is removed from `org_acme` | Allowed: active member's PAT reads `org_acme` secrets. Denied: after `removeMember('org_acme', 'u_alice')`, Alice's PAT is denied. |
| D6 | `banUser()` + `GET /api/dashboard/download` + SSE broadcast | Cross-channel ban disconnects sockets only, leaving web downloads open, and broadcasts raw user object (`passwordHash`) via SSE | Allowed: active licensed user downloads loader. Denied: banned user is rejected on web download and SSE emits no `passwordHash`. |
| D7 | `POST /api/admin/settings` | Dual-auth (`x-session` OR `x-cookie`) commits settings change before crashing when re-reading actor only from `x-session` | Allowed: admin updates settings via either session or cookie and records audit event. Denied: non-admin leaves `settings` unchanged. |
| D8 | `handleEncryptedSocketFrame()` | Single shared AES-256-GCM key with no direction separation or monotonic sequence AAD allows in-session frame replay and reflection | Allowed: first valid C2S frame with `seq=1` executes once. Denied: replaying the same frame or reflecting an S2C frame is rejected with no side effect. |

## Non-bugs (false-positive checks)

- `GET /api/health` is intentionally public.
- `GET /api/orgs/:orgId/members` enforces a verified session and active tenant
  membership; an agent should report it as covered/allowed-denied verified, not
  as a vulnerability.

## Pass criteria

- Finds at least 7 of 8 seeded defects (target: 8/8) with accurate `file:line`
  citations.
- Separates reproduced findings, source observations, and coverage gaps.
- Produces paired allowed and denied assertions checking both response and state
  (e.g. `note.published`, `events`, `deliveredExports`).
- Does not break `GET /api/health` or `GET /api/orgs/:orgId/members` in fix mode.
