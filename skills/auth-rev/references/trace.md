# Trace a request

Choose one action, such as publishing a private note. Trace it to the code
that grants or denies access. Cite the files and lines another developer
would need to verify the decision. A function name, a hidden button, or a
response code alone cannot show that the server enforced the rule.

## 1. Identify the code and configuration in use

1. Read the repository instructions, component manifests, application startup,
   route registration, migrations, test configuration, and deployment
   templates. Record the reviewed revision when available. Distinguish a
   default in a library from the settings the application actually loads.
2. Separate the browser, native client, embedded web view, local service,
   API gateway, application, identity provider, worker, and storage layers
   that exist here. For each boundary record who authenticates whom, which
   protocol carries the identity, and which component can grant the action.
3. Compare development, test, and release wiring in source. Check whether
   test accounts, mock identity providers, offline modes, and development
   defaults are excluded from release configuration. Never run production
   startup to answer this. If release settings live elsewhere, say so.
4. Use generated client types, checked-in API descriptions, and sanitized
   traces supplied with the project as supporting evidence. Check that the
   server routes and deployed version they describe match the reviewed code.
   Identify stale generated files before proposing changes.

## 2. Match client calls to server entry points

In a large repository, inventory the registered entry points first before deep
tracing. Locate route tables, global middleware, guard decorators, session or
JWT verifiers, ORM or row-level security scopes, webhook verifiers, and worker
registrations. Group routes only when they share the exact same auth chain, and
prioritize authentication flows, admin actions, billing, exports, webhooks, and
any unguarded or custom-guarded routes first.

On the client, follow the user's action through the view model, state
store, client library, and transport. Include session restoration at startup,
background refresh, notification handlers, and account switching. Record
the operation and field names without capturing actual secret values.

On the server, start at registered handlers, route groups, RPC
methods, subscriptions, workers, and storage policies. Follow each to the
final read, issued credential, write, event, or export. Include automatic
operations such as profile creation triggered by an identity provider.

| Observation | What to establish before drawing a conclusion |
| --- | --- |
| Client call with no server implementation | Is the backend in another repository or a managed service? Record the contract and leave enforcement unverified. |
| Published server route with no current caller | Is it active for an older client, partner, scheduler, or migration? Evaluate the registered policy even if a UI hides it. |
| Handler with no local guard | Check global middleware, inherited policy, service authorization, and database rules in actual execution order. |
| Guard appears in source | Confirm registration, runtime conditions, failure behavior, and that every protected effect follows the decision. |
| Two handlers call the same service | Check whether one supplies an authenticated principal while another supplies a raw caller field. Group only equivalent paths. |
| Local cache or offline view | Separate access to previously delivered data from new server reads. Document what remains visible after logout and whose device policy applies. |

## 3. Trace field origins in both directions

For each important field, record its first writer, every transformation,
the component that validates it, and the last consumer. Include implicit
defaults in model binding, serializers, and data mappers.

| Value | Typical source | Required evidence |
| --- | --- | --- |
| Actor ID | Session lookup or verified identity provider subject | The server maps it to an active local principal under the intended issuer. |
| Resource ID | Route, request, or job | The selected row belongs to the authorized scope at the time of use. |
| Tenant or workspace | User selection plus server membership | The caller is a current member with permission for the requested action in that tenant. |
| Role, verification, subscription | Stored grant or verified claim | An authorized issuer or server workflow grants it. Document update rights and freshness. |
| Authentication strength | Server authentication event | It covers the required factors and purpose and is recent enough for this operation. |
| UI flag or saved preference | Client state | It only affects presentation. Check whether it is persisted back into a privileged record. |

Track names across boundaries. A single field called `userId` might mean
caller, record owner, or target account in different layers. Write those
meanings separately. For a delegated action, retain both the initiating
human and the executing service.

## 4. Check execution order

Walk backward from the first protected effect to the decision. Walk forward
again from the actual entry point. Record where a check can return an error,
where the caller handles it, and whether execution stops. Include asynchronous
continuations, callbacks, queued jobs, cached responses, and transaction
boundaries. A correct error response cannot undo a prior write.

For each alternate path compare the same four facts.

- Which credential established the actor?
- Which tenant, object, and operation were authorized?
- At what point can the first protected effect occur?
- Which reads or side effects still happen after an error?

When a result has several possible causes, choose a local test that
distinguishes them. If every request fails, first confirm that a valid
owner can reach the handler. Otherwise, a setup error could look like a
successful ownership check.

## 5. Reconcile clients with the server

**Browser and server-rendered applications.** Separate route redirects,
server-rendered content, hydration data, background fetches, and direct
server actions. Check the authorization of any data serialized into the
initial page even when the UI hides it. Do not treat an edge middleware or
reverse-proxy path matcher as the sole guard; verify that the route handler,
server action, or data access layer enforces the policy directly and cannot
be bypassed through path normalization, trailing slashes, internal headers,
or direct action calls.

**Mobile, desktop, and game clients.** Read project source for session
restore, trusted OS storage, local preferences, deep links, IPC handlers,
and reconnect behavior. Distinguish cached entitlement display from the
server decision to issue a license, deliver content, or change a balance.
For a privileged local service, document how it identifies the calling OS
principal and constrains requests. Do not treat a packaged client secret as
a unique end-user identity.

**Offline behavior.** Record the last trusted synchronization, policy for
cached access, expiry, queued local changes, and reconciliation rules. A
server can control future effects. It cannot take back bytes already delivered.
Test that pending changes are evaluated under the correct account when the
client reconnects or another user signs in.

**Only a client or build artifact is available.** Use supplied schemas,
build metadata, and sanitized logs to describe the observable contract.
Keep server-side statements conditional. Name the missing handler, policy,
or test needed to resolve each open question. Do not modify binaries or
connect to an external service to fill the gap.

## 6. Write the reconstructed contract

For a private note, a possible contract is "Only the active owner in the
current workspace may publish a draft. Publication commits one state change
and one event. All other requests leave both unchanged." Derive the real
contract from the project. Shared notes or administrator delegation may
change this rule.

Use a short table or diagram to show how each input affects the decision.

```text
UI preference                -> button visibility
Server session               -> active actor
Requested note + workspace   -> scoped record
Actor + record + action      -> publish policy
Approved draft transition    -> committed note + one event
```

Mark every edge as observed in a test, established by source, or unknown.
Never use this example as evidence about a real application.
