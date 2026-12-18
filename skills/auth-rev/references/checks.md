# Acceptance tests

Choose the rows that apply to the project. Compare access to the same data
through lists, detail views, downloads, bulk operations, and older API
versions. Base each expected result on the project's permission model.

## Accounts and sessions

| Flow | Server rule | Local acceptance test |
| --- | --- | --- |
| Registration and invitations | Allow only intended input fields. Assign initial roles, tenant membership, and verification status on the server. Bind invitations to the account, tenant, and expiry. | Normal registration grants the intended rights. Extra client fields grant no privileges. A second use of an invitation creates no additional membership. |
| Login | Use the framework's password hash verifier. Limit attempts on the server and avoid disclosing account existence in failures. | Valid credentials open a session for the right user. A failed login creates none. Test limits with a seeded counter and a fake clock. |
| MFA and sensitive account changes | Bind each additional check to the user, session, and purpose. Preserve the required assurance during factor changes and recovery. | A partial session can reach only the permitted steps. Completing verification allows the intended action. |
| Email verification and password reset | Bind the code to its account and purpose. Enforce expiry on the server. Consume a single-use code atomically with the change. | Complete one valid transition using a test mailbox. Expired, unrelated, or consumed codes leave the account unchanged. |
| Sessions and refresh | Rotate session IDs at login. Trace the lifetime of sessions, refresh tokens, and permission caches separately after logout, account closure, password changes, and role changes. | Use a fake clock to check expiry and revocation. A revoked session cannot renew. Report how long any access token remains valid after logout. |
| Browser sessions | Check cookie scope, Secure, HttpOnly, and a SameSite policy appropriate to the flow. Verify CSRF protection on cookie-authenticated writes. | Inspect cookie attributes in the test client. Compare persisted state after requests with valid and invalid CSRF context. |
| JWT, OAuth, and OIDC | Check signature verification, allowed algorithms, issuer, audience, expiry, and token purpose. Check redirect URI, PKCE, state, and nonce bindings where applicable. | Use a local provider fixture. A valid flow identifies the expected user. A token for another audience or a callback for another transaction cannot create a session. |

## Services and data

| Path | Server rule | Local acceptance test |
| --- | --- | --- |
| REST, GraphQL, RPC, and server actions | Apply action, object, field, and tenant permissions in the query or data policy. Restrict which fields can update an account. | An authorized update succeeds. Unshared records and restricted fields stay inaccessible for both reads and writes. |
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

## Further reading

OWASP covers [authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html),
[authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html),
[password recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html),
[sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
[REST](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html),
[OAuth](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html),
and [WebSockets](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
