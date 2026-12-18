# Permissions across services

Start with the application's access rules. Once the server identifies
the caller, check how it decides which actions, resources, tenants, and
fields that caller can access in the current state.

## Construct a permission matrix

For each high-impact operation, choose only the actors and conditions that
exist in the product. Record expected outcomes before running tests.

| Dimension | Representative fixtures |
| --- | --- |
| Identity | Anonymous, partial session, active, expired, disabled, service principal |
| Relationship | Owner, shared reader, editor, unrelated member, another tenant |
| Authority | Ordinary user, scoped administrator, delegated support, background worker |
| Action | List, search, read, create, update, delete, share, export, administer |
| State | Draft, published, locked, archived, transferred, deleted |
| Time | Before approval, after approval, after revocation, during a delayed job |

Choose one legitimate baseline for each operation. Change one dimension at
a time, then combine dimensions only where policies interact. For example,
a workspace administrator may manage its members but have no authority over
another workspace. Neither ownership nor a broad role is a universal rule.

### Keep identity, selection, and authority separate

- A tenant selector chooses context. Verify membership and the requested
  action against that same tenant. Check the tenant on both sides of a
  relationship when linking records, moving objects, or granting membership.
  For nested routes such as `/orgs/{orgId}/projects/{projectId}`, verify that
  the child resource actually belongs to `{orgId}` rather than authorizing the
  parent and loading the child by bare ID.
- Treat a resource identifier as a selector. Apply the correct scope before
  returning rows, aggregates, counts, or derived metadata. A list endpoint
  can reveal information even when individual record reads are restricted.
  Check whether `403` vs `404` status codes or distinct error bodies act as an
  existence oracle for inaccessible resources under the product's policy.
- Derive writable and readable fields independently to prevent mass assignment
  (over-posting). Include nested objects, profile updates, import tools, and
  generated serializers. Check who may assign a `role`, `tenantId`, `ownerId`,
  `plan`, or verification/approval flag.
- For multi-object operations, specify whether the whole operation fails or
  only authorized rows are processed. Assert the contract for every row and
  for any resulting notification or export.
- Pass the single verified principal object from authentication into policy
  checks, business logic, and audit logging. Never authenticate via dual auth
  (`Cookie || Bearer`) and then re-parse only one transport header inside the
  handler, which can fail after a write or attribute actions inaccurately.
- When acting on behalf of another user, preserve the initiating actor,
  effective subject, reason, tenant, authorized scope, and expiry. Ensure
  the change is attributable without recording credentials.

## Find where each service checks access

| Boundary | What to read | What to verify in isolation |
| --- | --- | --- |
| Browser and gateway | Cookie rules, CSRF protection, dual-auth (`Cookie` + `Bearer`) consistency, permitted origins, proxy identity/proto contract, path/method normalization, service middleware | A legitimate browser flow works. A missing required session or CSRF proof leaves state unchanged. Untrusted clients cannot spoof `X-Forwarded-User`, `X-Forwarded-For`, `X-Forwarded-Host`, or `X-Forwarded-Proto`. CORS configuration alone cannot authorize an operation. |
| HTTP routes and server actions | Mounted route groups, policy order, body size bounds, body binding, method overrides (`HEAD`, `X-HTTP-Method-Override`), redirects, and response serialization | The intended server middleware and handler/data-layer checks run before rendering private content or committing an action, including error handlers, alternate path encodings, and direct server action calls. |
| GraphQL and RPC | Resolver context, nested fields, batching loaders, interceptors, streams | Field-level rules survive nested reads and the cache stays scoped to the caller. Streaming messages retain the correct actor. |
| Database and object storage | Query scopes, row policies, connection roles, storage rules, and signed grants | Test with the ordinary app role and separate users. Scope storage access to the intended object, operation, and lifetime. |
| Real-time apps, SSE, and custom sockets | Connection identity, room/role membership, SSE stream lifecycle and DTO serialization, custom handshake crypto, pre-auth packet allowlist/timeouts, frame direction/sequence AAD, server event handlers, reconnect, and fan-out | The server authorizes individual actions and rechecks role/ban/token version on long-lived SSE or socket streams. Broadcasts never serialize raw domain objects containing password hashes or secrets. Custom encrypted channels separate C2S/S2C keys or sequence AAD to prevent replay/reflection and validate handshake key sizes in constant time. |
| Internal services | Service credentials, forwarded user context, destination selection, and retry behavior | The service authenticates the caller and grants only the allowed action on behalf of the intended subject. |
| External APIs and webhooks | Provider verification, configured destination, target account, event lifecycle, and deduplication | Synthetic valid events apply once. Invalid or unrelated events cause no protected effect. A timeout never becomes implicit approval. |
| Local IPC and extensions | Calling principal, process privileges, message schema, and permitted operations | A test caller can request only the explicitly permitted operations and resources. |
| Jobs, exports, and notifications | Queue producer, stored actor, worker role, file contents, delivery recipient, and download policy | The job obeys its grant at execution time and the recipient is authorized at delivery under the product's policy. |

## Delegation and lifetime

When a request leaves the original server, record whether the next service
uses its own grant, a user delegation, or a fixed authorization snapshot.
Determine which component must reevaluate access. Do not assume that the
worker should inherit all privileges of its service account.

Consider a user who requests an export and leaves the workspace before the
worker runs. Some products honor the original approval. Others require
membership at delivery. Check the documented rule. In a local test, pause
the worker, remove the member, and resume the job. Inspect the exported
file, recipient, link lifetime, and audit event. If the policy is unclear,
report the ambiguity separately.

For sensitive approvals, bind the approval to the final subject, action,
resource, and material parameters. Review whether a change in those facts
requires fresh approval. Check the last server decision before commit. For
a balance, inventory item, or entitlement, calculate the authoritative result
from server state and verified provider records.

## Caches, storage, and failure handling

1. List what may survive a request, including permission caches, CDN entries,
   process-local objects, session stores, device caches, connection state,
   background tasks, and download links. Record the cache key and the event
   that expires or invalidates it.
2. Use two synthetic users and a tenant switch to test isolation. Compare
   response body, counts, previews, filenames, and derived records. Check
   that user A's data cannot appear in user B's next view.
3. Model a policy timeout, missing account, unavailable provider, canceled
   action, and failed transaction as relevant. Only an affirmative decision
   can authorize a protected effect. Preserve public functionality and the
   difference between denial and a temporary outage in observability.
4. For one-time effects, quotas, seat limits, refresh rotation, and concurrent
   role changes, verify the transaction boundary, retry contract, locking or
   atomic preconditions, and duplicate suppression. Use deterministic local
   coordination or parallel local requests instead of load tests. Check the
   durable state and queued work after rollback.
5. Review authentication logs, crash reports, tracing attributes, redirect
   targets, analytics, and error responses for accidental disclosure. Use
   synthetic markers. Retain enough nonsecret context to explain who made a
   decision and why, subject to the project's privacy rules.

## Distinguish UI state from server permissions

UI visibility, opaque identifiers, TLS, an application signature, or a
device integrity signal may each serve a purpose. Locate the explicit server
policy for the requested action. A trusted boolean result can represent
that decision. A caller-provided boolean cannot establish it.

Further reading includes OWASP guidance on
[access control](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html),
[transaction authorization](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html),
[logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html),
and [WebSockets](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
