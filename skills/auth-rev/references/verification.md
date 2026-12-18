# Verification and reporting

## Plan an isolated check

Before running project code, read the test command, setup hooks, environment
selection, migrations, and cleanup. Confirm that fixtures use temporary
storage and local providers. Use the existing test stack where possible.
If a required dependency is unavailable, select a narrower safe test and
explain the boundary it actually covers.

| Level | Useful evidence | Remaining uncertainty |
| --- | --- | --- |
| Source trace | Data origins, registered handlers, policy calls, transaction order | Runtime overrides, deployment settings, and untested paths |
| Policy unit test | The rule's behavior for a particular context | Whether callers supply the correct context or invoke the rule |
| In-process route test | Real route registration, authentication middleware, response, and local effects | External gateway, provider, and production infrastructure |
| Local multi-component test | Interaction between application, disposable store, and local worker | Differences between test services and deployed infrastructure |

Use the lowest level that actually exercises the decision. A policy unit test
cannot establish that an HTTP route is protected. When the risk is missing
middleware, include the actual router. When the risk is a row policy, use a
local data store that enforces that policy under the right role.

## Compare an allowed request with a denied request

1. Choose a caller with the minimum permissions needed for the operation.
   Specify the target resource and expected outcome. For the denied case,
   change one relevant fact. Reset state between cases.
2. Exercise the entry point without relying on a button or redirect. Keep
   the component under review real. Replace external transport, provider
   responses, wall time, delivery queues, and persistent infrastructure only
   where they are outside the claim.
3. Assert the response and the durable outcome. Include emitted credentials,
   membership changes, notifications, queued jobs, and file delivery when
   applicable. Allow expected security bookkeeping such as audit events.
4. Check that both cases reach the relevant decision. A missing fixture, a
   schema error, a failing CSRF setup, or a disconnected database can mask
   the actual behavior. Verify the positive case first.
5. Run the failing regression check before the fix where possible. Keep the
   same assertion afterward. A changed expected result needs independent
   evidence that the original contract was incorrect.

### Example using a local note service

Assume the documented rule is that only a note's current owner may publish
it. The repository provides an in-memory session store and event collector.
Each row starts with an unpublished note and an empty event list.

| Session | Local display | Server outcome | Note state | Publication events |
| --- | --- | --- | --- | --- |
| Owner | Signed in | Allow | Published | 1 |
| Owner with a valid session | Signed out | Allow | Published | 1 |
| Other user | Signed in | Deny | Unchanged | 0 |
| Revoked | Signed in | Deny | Unchanged | 0 |
| Missing | No UI | Deny | Unchanged | 0 |

If the UI flag never crosses the boundary, the two owner rows share one
server test. Use a separate UI test only if presentation is in scope.
Where the product allows collaborators, add an authorized collaborator
case to prevent an overly restrictive owner-only fix.

### Deterministic lifecycle tests

- **Expiry.** Set the clock relative to the configured lifetime and tolerance.
  Compare just before, at, and after the documented boundary. Reset the
  clock in teardown. Never change the operating system clock.
- **Revocation.** Keep the request and local display fixed. Revoke the
  fixture's grant through the local domain operation. Observe the next read,
  mutation, refresh, and delivery where relevant.
- **Cross-channel parity.** For accounts that hold multiple parallel channels
  (cookie, Bearer JWT, SSE/WebSocket stream, custom TCP socket, PAT/API key),
  trigger `ban`, `demote`, `delete`, `password change`, and `expiry`, and
  assert that every affected channel denies subsequent operations and drops
  active streams.
- **Single use.** Use two local consumers with a controlled scheduler or
  transaction fixture. Assert the permitted number of committed transitions
  and downstream events. A retry may return an earlier successful result
  without duplicating the effect.
- **Partial failure.** Use a failing test dependency at the relevant point.
  Verify rollback, safe retry behavior, and the absence of unintended
  credentials or events. Restore the dependency and confirm recovery.
- **Concurrency and TOCTOU.** Fire two parallel local requests against a
  single-use code, refresh token rotation, seat or quota limit, or a write
  racing with role revocation. Verify that locking or atomic conditional writes
  allow at most one authorized commit.
- **Identity change.** Sign out and switch accounts in an isolated fixture.
  Check pending callbacks, offline updates, cache entries, live connections,
  and in-flight operations against the original and new account identities.

## Fix the code that makes the decision

| Observation | Proposed fix | Regression test |
| --- | --- | --- |
| The server consults a client flag for authority | Resolve the verified actor and use the existing action policy before the effect | Allowed, unrelated, and unauthenticated callers with identical UI state |
| A route lacks its peers' shared control | Restore the intended binding or use the shared service policy | Exercise every equivalent entry point, including one public exception if present |
| A permission decision survives membership changes | Correct the scope, invalidation event, or reevaluation point | Check a warm cache before and after the change |
| Enrollment or recovery grants access too early | Enforce the required server transition and bind proof to purpose | Check permitted partial actions and protected actions before and after completion |
| A failed request still emits a protected event | Move enforcement before the effect and preserve transaction semantics | Assert response, committed state, and emitted events together |

Read all callers before changing shared behavior. Retain public routes,
service accounts, delegated workflows, and legitimate error handling. Avoid
adding a new authentication stack when the existing framework provides
the needed control. Call out changes that would require a migration, session
cutover, provider configuration, or a separate rollout. Do not perform live
administrative actions during the review.

## Report what changed

Use one row per distinct decision or a named group with the same handler,
identity source, policy, and effect. State how many registered paths were
in scope and how many were exercised. Never extrapolate from a sample to
an unexamined group.

| Path or group | Actor and action | Rule and evidence | Outcome | Gap |
| --- | --- | --- | --- | --- |
| Example note service | Owner publishes draft | Local handler and event test | Allowed once | Gateway configuration unavailable |
| Example note service | Former owner publishes draft | Same test after transfer | Denied without mutation | None within the fixture |

Separate the evidence from the repair status.

- **Reproduced** means an isolated check demonstrated a contract violation.
- **Source evidence** identifies the relevant code and its consequence,
  with no claim of a successful runtime reproduction.
- **Unresolved** names missing policy, source, configuration, or environment.
- **Verified fix** requires a relevant passing regression check and a working
  legitimate control. If only the patched version ran, say so explicitly.

For each finding, name the affected users and resources. Compare the expected
rule with the observed behavior and cite the relevant files and lines.
Describe the fix, test commands, results, and any remaining uncertainty.
Rank findings by exposure, sensitivity, scope, and duration. Explain any
assumptions behind a severity rating.

Finish with changes made, coverage gaps, and any decisions the owner must
make. In review-only mode, label repairs as recommendations. Redact raw
credentials and personal data. If no problem was demonstrated, say what
was checked and what remains unknown.

### Suggested report template

Use this structure (in the user's language, defaulting to English) so findings,
evidence, and coverage stay consistent across reviews:

```markdown
## Summary
- Scope reviewed (paths/flows in scope, mode: fix or read-only)
- Counts by severity and verification status

## Coverage
| Path or group | Actor & action | Evidence level | Outcome | Remaining gap |
| --- | --- | --- | --- | --- |

## Findings (highest impact first)
### [Severity] Short title — Status (Reproduced / Source evidence / Verified fix)
- **Operation & location:** `METHOD /path` (`file:line`)
- **Affected users/resources:** ...
- **Expected rule:** ...
- **Observed behavior:** ...
- **Fix (or recommendation):** ...
- **Verification:** `<test command>` — before: ..., after: ...

## Coverage gaps & owner decisions
- Unverified external policies, deployment settings, or ambiguous product rules
```
