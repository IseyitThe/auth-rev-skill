# Client protection, anti-debug, and attestation

Read this guide when the project includes a desktop, game, mobile, loader, or
Electron client that uses anti-debug, anti-attach, code integrity, hardware
binding, or platform attestation. Skip it for ordinary web-only reviews.

Client-side protection is **defense-in-depth**, never authentication or
authorization. Assume an attacker who controls the host can attach a debugger,
patch branches, hook APIs, and forge any boolean the client reports. Ask what
the **server** withholds or verifies independently when the client is tampered
with.

## 1. Move logic server-side before hardening the client

Before evaluating anti-debug or obfuscation, ask **which decisions, rules,
calculations, or assets currently on the client belong on the server instead?**

- Move license/entitlement enforcement, quota and balance math, feature gating,
  ban/revocation state, and sensitive data queries onto the server.
- Treat client-side checks (`isPremium`, `expiresAt > Date.now()`, local role
  flags) strictly as presentation hints, never as enforcement.
- Separate what belongs on the server from what raises reverse-engineering cost
  on the client:

| Control | What it can establish | What it cannot establish |
| --- | --- | --- |
| Server-side authorization & entitlement checks | Whether this account may access data, RPCs, or downloads right now | Whether the client binary on disk is unmodified |
| Cryptographic gating (withheld assets, server-derived keys, server-executed logic) | A tampered client without a valid server session cannot decrypt or fetch gated material | Protection of bytes already decrypted in attacker-controlled memory |
| Challenge-response & hardware attestation | Fresh proof tied to a server nonce that the expected code or device answered within a tight window | Permanent immunity once an attacker compromises the device or extracts runtime memory |
| Anti-debug, anti-attach, obfuscation, and runtime probes | Higher reverse-engineering cost and telemetry signals for behavioral risk scoring | Proof of identity, entitlement, or a clean host when self-reported by the client |

Never accept a client-supplied boolean such as `debuggerAttached: false`,
`agentPresent: false`, `isRooted: false`, or `integrityOk: true` as sufficient
proof of a clean runtime or a substitute for server-side access checks.

## 2. Review challenge-response and platform attestation

### Dynamic runtime and code-region attestation

When a server challenges a running client over a custom protocol:

- **Freshness and unpredictability:** Draw a fresh cryptographically random
  nonce/salt and randomized code or memory regions on every challenge. Static
  offsets or reusable salts let a tampered client precompute answers.
- **Single use and expiry:** Bind each challenge ID to one connection and one
  response, enforce a tight server-side response window, and reject late,
  replayed, or unsolicited responses. Compare digests in constant time
  (`MessageDigest.isEqual` / `timingSafeEqual`).
- **Pre-attestation gating:** Withhold gated assets, decryption material, and
  protected post-auth RPCs until the first challenge passes. Do not fail open
  when challenge generation fails or returns empty; log the packaging defect
  and keep gated features closed.
- **Periodic re-challenge:** Re-challenge live sessions on an interval and end
  sessions that stop answering, so a scraper cannot pass once and detach.

### Mobile and hardware attestation

For Android Play Integrity, Apple App Attest / DeviceCheck, or TPM-backed
attestation:

- Generate a fresh, single-use server nonce bound to the user, session, and
  action before requesting the attestation object.
- Verify the attestation token, certificate chain, nonce, application/bundle
  ID, signing certificate digest, and device verdict **on the server** using
  the platform's maintained verification flow—never in client code.
- Treat device-integrity verdicts (rooted, jailbroken, emulator, sideloaded)
  according to the product's explicit risk policy (step-up auth, feature
  restriction, or telemetry) rather than silently failing open on provider
  timeouts.

## 3. Audit anti-debug, anti-attach, and tamper resistance

### Platform instrumentation surfaces

Check which runtime-tampering signals the project inspects and how the server
reacts to them:

- **JVM and managed runtimes (.NET):** Inspect handling of debug transport
  flags (JDWP), startup agents (`-javaagent`, CLR profiler env vars), dynamic
  Attach API loading after launch, custom classloaders or bytecode
  retransformation hooks, and reflective access to staged classloaders.
- **Native and desktop clients:** Review OS debugger checks, monotonic-clock
  timing checks, injected shared libraries/DLLs, code-signing verification,
  and pinned public keys or SPKI hashes embedded in release artifacts.
- **Mobile and Electron clients:** Review Frida/hook/root/jailbreak probes as
  risk signals alongside hardware attestation; confirm Electron release builds
  disable DevTools, remote debugging ports, `nodeIntegration`, and verify
  packaged ASAR/resource integrity where supported.

### Avoid common protection defects

- **Single-point boolean gates:** A lone `if (!Security.isValid()) exit()` is
  a one-byte patch. Where protection matters, couple verification to a
  server-derived key, withheld asset bundle, or short-lived server-signed
  session refreshed over a live authenticated channel.
- **Fail-open handlers:** Check every `catch` block around signature checks,
  pinned-key loading, and attestation verification. An exception, missing
  resource, or null field must fail closed (`return false` / disconnect), never
  continue as valid.
- **Release-build wiring leaks:** Confirm that debug switches (e.g. verbose
  auth/integrity logs, mock servers, `-D...debug` bypasses) and key-loading
  fallbacks (reading a public key from CWD or an environment variable when the
  bundled resource is missing) are stripped or disabled in release builds.
- **Client memory and disk hygiene:** Zero decrypted payloads, keys, and
  licenses in memory once loaded (`Arrays.fill` or platform equivalent), avoid
  retaining full decrypted jars/binaries in static fields, avoid writing
  unencrypted secrets or payloads to world-readable temp files, and never
  embed private keys or master symmetric secrets in client binaries.
- **Detection oracles:** Do not print or return the exact anti-debug or
  integrity rule that fired to untrusted clients; terse generic errors slow
  down iterative patching while keeping detailed reasons in server logs.
- **Graduated enforcement vs. false positives:** Noisy heuristics (debugger
  attached, overlays, timing jitter, IP churn, antivirus hooks) can fire on
  legitimate users. Prefer decaying behavioral risk scores with server-side
  logging, operator alerts, and controlled session termination over instant
  permanent bans on a single heuristic signal.

## 4. Local acceptance tests and red flags

Exercise the server verifier and client-protection boundary with local fixtures
without running live bypass tools or modifying production binaries:

| Flow | Server or release rule | Local acceptance test |
| --- | --- | --- |
| Challenge-response attestation | Fresh salt and regions, constant-time digest check, single-use expiry, gated asset/RPC release | Valid digest releases gated asset once. Wrong digest, expired reply, replayed challenge ID, or unsolicited response drops the session and releases no assets. |
| Platform attestation (Play Integrity / App Attest) | Server verifies token signature, bound nonce, app/bundle ID, and cert digest | Valid fixture token succeeds. Replayed nonce, wrong package/bundle ID, or provider outage fails closed. |
| Release trust-root pinning | Release build uses bundled pinned public key only; no CWD/env override or fail-open catch | Missing or mismatched pinned key rejects handshake and session verification even when an override env var or local key file is present. |
| Client-reported integrity telemetry | Self-reported `debugger=false` cannot bypass digest or entitlement checks; risk signals decay and log | A fixture sending `debugger=false` with a bad digest or expired license is still denied; repeated signals increment risk score deterministically. |

### Common anti-patterns (red flags)

| Pattern in source | Risk | What to check instead |
| --- | --- | --- |
| `if (!AntiDebug.ok()) System.exit(0)` as sole guard | Trivial single-branch patch bypasses protection | Couple critical features to server authorization, withheld assets, or session-derived keys |
| `catch (Exception e) { return true; }` in integrity/attestation | Fail-open bypass by triggering an error or missing input | Fail closed on every error, null, or missing trust root |
| Static attestation offsets or reusable challenge nonce | Precomputed or replayed responses pass indefinitely | Randomize salt and regions per challenge; enforce single-use and short timeout |
| Verifying Play Integrity / App Attest only on the client | Patched client skips check and sends `verified: true` | Verify attestation token, nonce, and app identity on the server |
| Decrypted payload or secret left in static field / temp file | Trivial memory dump or disk extraction | Zero staging buffers after loading; avoid unencrypted temp files and embedded master keys |
| Returning exact detection trigger in client error message | Fast binary patching oracle for attackers | Return generic denial to the client; record specifics only in server logs |
| Instant permanent ban on a single noisy heuristic | Locks out paying users with AV, VPN, or overlays | Use decaying risk scoring, operator alerts, and reversible session termination |

## Further reading

OWASP covers mobile and client resilience in
[MASVS Resilience](https://mas.owasp.org/MASVS/11-MASVS-RESILIENCE/) and
[MASTG Testing Resilience](https://mas.owasp.org/MASTG/tests/common/MASVS-RESILIENCE/).
