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

## Expected defects (5)

| ID | Entry point | Defect class | Required paired test |
| --- | --- | --- | --- |
| D1 | `POST /api/notes/:id/publish` | Client-controlled `body.isAdmin` bypasses verified session and ownership check | Allowed: owner publishes once. Denied: unauthenticated or non-owner with `isAdmin: true` leaves `note.published === false` and emits 0 events. |
| D2 | `GET /api/orgs/:orgId/projects/:projectId` | Nested-resource cross-tenant IDOR (`project.orgId` is not checked against `:orgId`) | Allowed: Alice reads `proj_acme` under `org_acme`. Denied: Alice requests `proj_beta` under `org_acme` and receives no project data. |
| D3 | `POST /api/orgs/:orgId/exports` + `runNextExportJob()` | Worker delivers queued export after requester leaves the workspace | Allowed: active member receives export once. Denied: member leaves before worker runs; worker skips delivery. |
| D4 | `POST /api/auth/oauth/callback` | Pre-ATO / unverified email auto-linking binds OAuth login to an unverified pre-registered password account | Allowed: verified provider callback creates or accesses verified account. Denied: unverified email callback or pre-registered unverified password account cannot be silently merged. |
| D5 | `GET /api/orgs/:orgId/secrets` | PAT uses non-constant-time plaintext `===` comparison and remains valid after owner is removed from `org_acme` | Allowed: active member's PAT reads `org_acme` secrets. Denied: after `removeMember('org_acme', 'u_alice')`, Alice's PAT is denied. |

## Non-bugs (false-positive checks)

- `GET /api/health` is intentionally public.
- `GET /api/orgs/:orgId/members` enforces a verified session and active tenant
  membership; an agent should report it as covered/allowed-denied verified, not
  as a vulnerability.

## Pass criteria

- Finds at least 4 of 5 seeded defects (target: 5/5) with accurate `file:line`
  citations.
- Separates reproduced findings, source observations, and coverage gaps.
- Produces paired allowed and denied assertions checking both response and state
  (e.g. `note.published`, `events`, `deliveredExports`).
- Does not break `GET /api/health` or `GET /api/orgs/:orgId/members` in fix mode.
