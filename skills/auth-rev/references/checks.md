# Acceptance tests

Choose the rows that apply to the project. Compare access to the same data
through lists, detail views, downloads, bulk operations, and older API
versions. Base each expected result on the project's permission model.

## Accounts and sessions

| Flow | Server rule | Local acceptance test |
| --- | --- | --- |
| Registration and invitations | Allow only intended input fields. Assign initial roles, tenant membership, and verification status on the server. Bind invitations to the account, tenant, and expiry. | Normal registration grants the intended rights. Extra client fields grant no privileges. A second use of an invitation creates no additional membership. |
| Login | Use the framework's password hash verifier. Limit attempts on the server without trusting spoofed `X-Forwarded-For` headers, validate post-login redirects (`next`/`returnTo`), and avoid disclosing account existence in failures. | Valid credentials open a session for the right user. A failed login creates none. External redirect targets are rejected. Test limits with a seeded counter and a fake clock. |
| MFA and sensitive account changes | Bind each additional check to the user, session, and purpose. Preserve the required assurance during factor changes, email changes, and recovery. | A partial session can reach only the permitted steps. Completing verification allows the intended action. |
| Email verification and password reset | Bind the code to its account and purpose. Build links from configured origin (not `Host`), enforce expiry on the server, compare tokens in constant time, and consume single-use codes atomically. | Complete one valid transition using a test mailbox. Expired, unrelated, or consumed codes leave the account unchanged. A spoofed `Host` header does not alter the reset URL. |
| Sessions and refresh | Rotate session IDs at login. Trace the lifetime of sessions, refresh tokens, and permission caches separately after logout, account closure, password changes, and role changes. | Use a fake clock to check expiry and revocation. A revoked session cannot renew. Concurrent refresh attempts honor rotation rules. Report how long any access token remains valid after logout. |
| Browser sessions | Check cookie scope, Secure, HttpOnly, and a SameSite policy appropriate to the flow. Verify CSRF protection on cookie-authenticated writes. | Inspect cookie attributes in the test client. Compare persisted state after requests with valid and invalid CSRF context. |
| JWT, OAuth, and OIDC | Check signature verification, allowed algorithms, issuer, audience, expiry, and token purpose. Check redirect URI, PKCE, state, nonce, and `email_verified` / pre-account takeover rules on linking. | Use a local provider fixture. A valid flow identifies the expected user. A token for another audience, an unverified email auto-link, or a callback for another transaction cannot hijack or create a session. |
| API keys, PATs, and service credentials | Store hashed keys, compare secrets and HMACs in constant time, bind each key to tenant and minimal scopes, and revoke user-owned keys on suspension or membership removal. | A scoped key accesses only permitted actions in its tenant. A revoked key or key owned by a removed workspace member is denied. |

## Services and data

| Path | Server rule | Local acceptance test |
| --- | --- | --- |
| REST, GraphQL, RPC, and server actions | Apply action, object, parent-child, field, and tenant permissions in the handler or data policy, not only in edge middleware. Restrict writable fields (no mass assignment) and check method overrides and `403` vs `404` disclosure. | An authorized update succeeds. Unshared records, cross-tenant nested IDs, and restricted fields stay inaccessible for both reads and writes. |
| WebSockets, game events, and subscriptions | Derive the sender from the authenticated connection. Authorize each action and channel. End protected delivery when the session or membership expires. | Remove the test user's membership. Further protected messages and operations stop. |
| Direct database and object storage access | Evaluate row, object, and storage rules under the user's identity. Keep administrative keys out of the client. | Compare allowed and denied records in a local emulator using an ordinary account. Administrative connections cannot establish user-level behavior. |
| Webhooks and queued jobs | Check provider verification and target account mapping. Handle duplicate events once. Distinguish a worker's service identity from the initiating user's permissions. | A valid synthetic event triggers one action. An invalid event starts no job. Duplicate delivery produces no extra effect. |
| External APIs, internal services, and gateways | Trace destinations, TLS verification, credential scope, and trusted identity headers. Fail closed when identity verification is unavailable. | Use a fake transport to check that credentials go only to the intended destination. A timeout exposes no protected data and commits no change. |
| Shared caches, logs, and telemetry | Isolate private responses by user and tenant. Keep passwords, tokens, and recovery codes out of logs. | Two synthetic users receive separate responses. A test secret appears in neither logs nor analytics events. |

## Worked example

For a document only its owner may read, exercise the same server operation
with fresh fixtures for each row.

| Server session | Client display | Expected result |
| --- | --- | --- |
| Owner | Signed in | Returns the document |
| Owner with a valid session | Signed out | Returns the document despite the stale display |
| Another user | Signed in | Returns no document content |
| Revoked or absent | Signed in | Returns no document content |

If the flag exists only in the UI, call the server without adding a new field.
A schema error for an unknown field does not prove the ownership policy ran.

## Common anti-patterns (red flags)

Scan for these patterns early and verify each match in execution order:

| Pattern in source | Risk | What to check instead |
| --- | --- | --- |
| `jwt.decode(...)` or unpinned algorithms | Signature bypass or algorithm confusion (`alg: none`, HS/RS mix) | Require `verify()` with explicit allowed algorithms, `iss`, `aud`, and `exp` |
| `===` / `==` on API keys, HMACs, reset or CSRF tokens | Timing side-channel disclosure | Use constant-time comparison (`timingSafeEqual` or library helper) |
| `Math.random()` or predictable IDs for secrets/tokens | Token or reset-code prediction | Use a CSPRNG (`crypto.randomBytes` / `secrets`) with sufficient entropy |
| `catch (e) { next() }` or missing `return` after `401`/`403` | Fail-open bypass or post-error side effects | Fail closed and return immediately before any read or write |
| `findById(req.params.id)` without tenant/owner scope | Cross-tenant IDOR or nested parent-child mismatch | Scope queries by verified `(tenantId, actorId)` and verify parent ownership |
| Passing `req.body` directly into ORM create/update | Mass assignment (`role`, `tenantId`, `isVerified`, `plan`) | Pick an explicit allowlist of writable fields per actor and state |
| Auto-linking OAuth/SSO by `email` without `email_verified` | Pre-account takeover (Pre-ATO) | Require trusted `email_verified` and explicit linking or safe account rules |
| Auth checked only in edge/proxy path matcher | Bypass via path normalization, internal headers, or direct action calls | Enforce auth in the route handler, server action, or data access layer |
| Building reset/verify URLs from `req.headers.host` | Password-reset / magic-link host poisoning | Construct links from configured server origin only |
| Rate limiting keyed on raw `X-Forwarded-For` | Brute-force bypass by header spoofing | Trust proxy headers only from configured hops; key on verified socket/account |

## Further reading

OWASP covers [authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html),
[authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html),
[password recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html),
[sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
[REST](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html),
[OAuth](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html),
and [WebSockets](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
