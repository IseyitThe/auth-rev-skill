# Accounts and credentials

Follow each credential from issuance through renewal, expiration, or
revocation. A signature can remain valid after a user loses permission.
Check how the application handles that interval.

## Account state transitions

Map the transitions in request handlers and database updates. Separate
account status, email ownership, factor completion, tenant membership, and
session validity. They can change independently. Record the actor, proof,
allowed transition, side effects, and resulting permissions for each edge.

| Transition | Required evidence | Useful local assertion |
| --- | --- | --- |
| Visitor to registered account | Accepted fields, canonical identifier, uniqueness constraint, initial role assignment | A fresh account receives exactly the documented initial access. A duplicate registration cannot modify the existing account. |
| Pending to verified | Server-issued proof bound to the current address and account | Replacing an unverified address invalidates proof for the old address. |
| Invited to member | Intended recipient, tenant, role, expiry, and invitation state | Acceptance creates one intended membership. A revoked or consumed invitation creates none. |
| Password accepted to MFA pending | Server records partial authentication and allowed next steps | The partial session can complete its challenge but cannot reach operations that require full assurance. |
| Authenticated to elevated | Fresh proof for the intended subject and purpose | Elevated access ends at the server-defined deadline without extending unrelated privileges. |
| Active to suspended or deleted | Authoritative account status and downstream invalidation policy | Existing sessions, refresh credentials, queued tasks, and cached grants follow the stated policy. |
| Restored or recreated account | Stable identity, ownership, and membership policy | A recycled address cannot silently inherit historical access belonging to another identity. |

Do not assume every project requires email verification, MFA, or immediate
token revocation. Identify the intended policy and describe any remaining
exposure separately from a demonstrated violation.

## Registration, passwords, and recovery

- Trace input binding to stored fields. Check canonicalization at registration,
  sign-in, invitation, linking, and reset. Preserve provider-specific identity
  semantics. Do not invent email equivalence rules.
- Check that password verification uses the project's maintained password
  hashing library and supported parameters. Review legacy hash upgrades,
  failed verification, and transaction rollback without logging hashes or
  raw secrets. Never introduce a homegrown password algorithm.
- Compare the public response, status, and follow-up behavior for seeded
  synthetic accounts. Respect intentional product disclosures. Test server
  rate limits with a preloaded counter and controlled clock. Verify both
  per-account and per-IP limits, confirm that rate-limit keys neither trust
  spoofable `X-Forwarded-For` headers nor collapse every user behind a reverse
  proxy onto `127.0.0.1`, and check that public auth endpoints enforce bounded
  request body sizes. Avoid generating repeated real requests or locking actual
  users.
- Identify the lifecycle of verification links, password reset codes, recovery
  codes, and magic links. Check purpose, account, destination, expiry, delivery,
  storage, consumption, and invalidation on account changes. Build links from
  the configured application origin rather than request `Host` or
  `X-Forwarded-Host` headers. Compare secrets, reset codes, and CSRF tokens
  using constant-time equality. Keep codes out of analytics and logs.
- Check email or primary-identifier changes as sensitive transitions: require
  reauthentication (or fresh assurance) and verification of the new address
  before switching login or recovery destinations. Validate post-login and
  post-logout `next` or `returnTo` targets against relative paths or an
  explicit allowlist to prevent open redirects.
- Verify that the change and consumption of a single-use proof succeed or
  fail together. Check the product's behavior for a second delivery, a new
  issuance, a canceled request, and an interrupted transaction.
- Determine what happens to existing sessions, remembered devices, API
  credentials, and pending address changes after recovery. Identify any
  required user notification without sending real mail or SMS.

## MFA, passkeys, and trusted devices

1. Trace enrollment, completion, reauthentication, device trust, replacement,
   recovery, and removal as separate operations. Identify the independent
   proof required for sensitive factor changes. A previously remembered
   browser may have narrower rights than a freshly verified user.
2. For OTP or push approval, check the transaction binding, intended subject,
   expiry, retry budget, terminal state, and single successful consumption.
   Use provider fixtures for approved, denied, pending, canceled, expired,
   and unavailable results. A late callback must respect the terminal state.
3. For WebAuthn, review the relying party's registration and authentication
   verification settings. Confirm the expected challenge, ceremony type,
   origin, relying party ID, credential ownership, signature, and presence
   or verification flags required by policy. Keep verification in a maintained
   library. Use local virtual authenticators or existing library fixtures.
4. For trusted devices, record who can issue trust, how it expires, which
   operations it covers, and how to remove a device. Test factor replacement
   and account suspension with synthetic remembered sessions.

## Sessions, renewal, and revocation

Create a row for every cookie, server session, refresh token family, access token,
temporary challenge, cached permission, and persistent connection in scope.
Record the issuer, subject, audience, verifier, storage location, lifetime,
renewal condition, and revocation signal. Use symbolic names for values.

- On login and elevation, check rotation of relevant session identifiers,
  transfer of safe state, and invalidation of the previous authorization
  level. Compare two independent sessions so single-device logout and
  account-wide termination are tested separately.
- Verify idle and absolute timeouts on the server with a controlled clock.
  Include the documented boundary and clock tolerance. Check whether
  refresh, background polling, or reconnect changes the intended timeout.
- Distinguish clearing a local cookie, invalidating server state, ending an
  upstream identity provider session, and terminating outstanding bearer
  tokens. Build a **cross-channel revocation matrix** across every transport
  the product uses (HTTP cookies, JWTs, WebSockets, SSE streams, custom TCP
  sockets, and PATs/API keys): verify that `ban`, `suspend`, `demote`,
  `delete`, `password change`, `entitlement expiry`, and `logout` revoke every
  applicable channel and block new logins or downloads. Record the longest
  observed residual access window and its source.
- Watch for **dual-auth (Cookie + Bearer JWT)** pitfalls. Returning a long-lived
  JWT in JSON and storing it in `localStorage` defeats `HttpOnly` cookie
  protection whenever XSS or missing CSP exists. Accepting cookie auth on
  mutating endpoints without CSRF protection while assuming Bearer-only callers
  leaves writes exposed, and re-parsing only the `Authorization` header inside
  handlers after cookie authentication causes crashes or partial writes.
- When refresh tokens rotate, check whether a successful exchange retires
  the old credential and how the implementation handles legitimate retries,
  family revocation, and transaction failures. For OAuth public clients,
  review rotation or sender constraints against the applicable profile.
- Review browser cookie host, domain, path, transport, script access, and
  cross-site behavior. Do not derive the `Secure` flag from untrusted
  `X-Forwarded-Proto` or `Forwarded` headers. Check logout and deletion using
  the actual cookie scope. Test CSRF defenses on cookie-authenticated state
  changes, including account linking and settings updates.

## Token validation and federation

### JWT and opaque tokens

Identify the expected token type at each consumer. Trace verification before
claim use. Check configured keys, permitted algorithms, issuer, audience,
expiration, any activation time, subject mapping, and required scopes against
the token profile. An ID token and an API access token serve different roles.
For opaque credentials, review the trusted lookup or introspection response,
active state, audience, scope, cache policy, and outage handling.

Use local library fixtures with distinct purposes. Confirm the expected token
works and that an unrelated purpose, expired credential, or absent verification
result cannot create a principal. For key rotation, test accepted and retired
test keys at the configured dates. Distinguish valid cached keys from an
unverified response when a provider is unavailable.

### OAuth and OpenID Connect

Trace the start and completion of the same transaction. Record the configured
provider, redirect URI, requesting client, initiating browser session, state
or other applicable request binding, PKCE requirements, nonce where used,
and expected identity claims. For native apps include the platform callback
handler and how the original local transaction is recovered.

Use a local test provider to complete a normal sign-in. Compare that result
with a canceled sign-in, an expired transaction, an unknown issuer, and a
callback for another transaction. Verify the local account mapping before session
issuance. Never auto-link a social or SSO sign-in to an existing password
account by email alone unless `email_verified` is trusted from that issuer and
the existing account cannot be pre-registered by an unverified attacker
(pre-account takeover). For linking, identify how the current user proves
control of the new identity and whether the provider subject already belongs
elsewhere. Track issuer and subject together across providers.

### API keys, personal access tokens, and service credentials

Treat long-lived API keys, personal access tokens (PATs), webhook signing
secrets, and machine-to-machine credentials as first-class credentials with
explicit lifecycles.

- Store keys hashed (never plaintext) and expose only a non-secret prefix or
  metadata after issuance. Compare presented secrets and HMAC signatures with
  a constant-time function (`timingSafeEqual` or equivalent).
- Bind every key to its owner, tenant, and minimal scopes. Check that a key
  cannot reach actions or tenants outside its grant, and verify whether key
  creation itself requires elevated assurance.
- Trace expiration, rotation overlap windows, and revocation. When a user is
  suspended, deleted, or removed from a workspace, verify that their PATs and
  user-scoped API keys stop working for that workspace under the product's
  policy. Keep service-account credentials separate from human sessions.

### Key management, fail-closed config, and signed session blobs

- Fail closed when configured production signing keys, encryption secrets, or
  pinned public keys are missing or malformed. Never silently fall back to
  working-directory files in release builds, and never silently regenerate and
  overwrite an existing secret file on malformed configuration.
- Separate signing, encryption, and per-purpose keys with a proper domain-separated
  KDF (such as HKDF) rather than reusing one raw secret across subsystems.
- Validate the length and character set of client-supplied fields (such as
  nonces or client versions) before embedding them in server-signed session
  blobs to avoid signing oracles. Parse signed payloads with a real structured
  parser rather than `indexOf` or regex lookups that break under field
  reordering or obfuscation.

### License keys, hardware binding (HWID), and client attestation

- Treat HWID fields and client-reported runtime flags (`debuggerAttached`,
  `agentPresent`, `loaderVersion`) as spoofable signals, never as sole account
  identity.
- When fuzzy HWID matching tolerates missing optional fields (such as disk or
  BIOS serials), never let an incoming record with blank fields overwrite a
  stronger stored binding and permanently weaken future checks.
- Synchronize first-time device binding, concurrent-session admission, and
  session registration under one atomic lock per account so parallel logins
  cannot both pass the cap or bind competing devices.
- Gate binary/payload downloads and post-auth RPCs on active entitlement
  (`!banned && !expired`) and completed attestation where required, not merely
  on whether a license string is non-empty.

### SAML and enterprise provisioning

Use the project's SAML library and fixture set. Trace trusted issuer and
metadata, signature validation of the exact assertion consumed, destination,
recipient, audience, time bounds, and request correlation when applicable.
Distinguish service-provider-initiated and identity-provider-initiated flows.
Confirm that group mapping is constrained to the correct organization.

For provisioning, deprovisioning, or directory sync, identify the source of
truth for roles, disabled accounts, and group membership. Check delayed and
duplicate notifications with local events. Verify that administrative and
support actions preserve the initiating actor in audit records.

## Protocol references

Consult the version used by the project. Relevant guidance includes
[OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html),
[MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html),
[WebAuthn verification](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion),
[JWT BCP](https://www.rfc-editor.org/rfc/rfc8725.html),
[OAuth security BCP](https://www.rfc-editor.org/rfc/rfc9700.html), and
[SAML security](https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html).
