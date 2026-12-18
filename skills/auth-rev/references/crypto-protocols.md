# Cryptography, keys, and custom socket flows

Read this guide when the project uses public/private keys, application-layer
encryption, signed session blobs, or custom TCP/binary socket protocols. Skip
it for standard HTTPS web apps that rely solely on framework sessions or
managed OAuth/OIDC.

Always prefer standard **TLS 1.3** (with certificate/SPKI pinning or mTLS where
needed) and maintained libraries over custom cryptography. When a project does
implement its own handshake, framing, or key architecture, verify every step
against the rules below.

## 1. Keep authority and secrets on the server

Before auditing ciphers or handshakes, check what the protocol trusts the
client to hold or decide:

- **Never ship private or master secrets to clients:** Clients may hold only
  **public** keys (pinned signing keys or SPKI hashes), ephemeral per-session
  keys, and short-lived credentials bound to an authenticated server session.
- **Keep state machines server-authoritative:** Authentication step,
  entitlements, quotas, feature access, and attestation state live in server
  memory/storage—never in client-supplied flags, client wall clocks, or
  unsigned tickets.
- **Avoid long-lived offline authority:** Signed session blobs should carry
  short TTLs and be refreshed by the server over a live authenticated channel
  so bans, revocations, and license expiries take effect promptly.

## 2. Public/private key architecture and lifecycle

| Area | Rule to verify | Common failure mode |
| --- | --- | --- |
| Key placement | Signing/decryption private keys live only on the server (KMS/HSM/env or `0600` file outside git and webroot) | Private key committed to repo, bundled in client jar/binary, or stored in a public static directory |
| Key pinning & rotation | Client pins public key(s) at build time; support multi-key `kid` allowlists for rotation without accepting server-supplied trust roots | Accepting a server-sent public key (`jwk`/`jku`/`x5u` or raw key packet) as trusted, or falling back to CWD/env files in release |
| Purpose separation | Never reuse the same key pair for both signing and encryption; derive subkeys via a domain-separated KDF (**HKDF-SHA256** with distinct `info` labels) | Reusing one RSA key for sign + encrypt, or using one raw master secret across JWTs, cookies, and socket framing |
| Algorithm & key strength | Prefer **Ed25519** (signing) + **X25519** (ECDH). If RSA is used: ≥2048-bit keys, **RSA-PSS** (or strict `SHA256withRSA`), and **OAEP-SHA256**—never PKCS#1 v1.5 encryption | Accepting <2048-bit RSA keys, `RSA/ECB/PKCS1Padding` (Bleichenbacher oracle), or unvalidated curve points / all-zero X25519 shared secrets |
| Fail-closed loading | Missing, unreadable, or malformed production keys halt startup or reject verification | Silently regenerating and overwriting an existing key file on config typo, or skipping signature verification on error |

## 3. Custom socket handshake and key exchange

Trace the handshake from TCP accept to the first protected application frame:

1. **Pre-auth hardening:** Enforce a short handshake timeout, an overall
   pre-auth deadline, per-IP connection limits, and a strict pre-auth packet
   allowlist (only handshake, auth, and keepalive). Validate frame length
   against a tight maximum **before** allocating any buffer (`0x7FFFFFFF`
   length-prefix OOM).
2. **Forward secrecy (PFS):** Use **ephemeral** key exchange per connection
   (X25519/ECDHE, or ephemeral per-connection key pairs). Static RSA key
   transport (encrypting the session key under the server's long-term RSA key)
   provides no forward secrecy if the long-term private key is ever exposed.
3. **Full transcript signature:** Have the server sign a length-prefixed
   canonical transcript covering protocol version, cipher suite, **both**
   ephemeral public keys, and fresh client + server random nonces. Without
   length prefixes and version binding, an attacker can re-split fields or
   downgrade the handshake.
4. **Peer public key validation:** Before encrypting to or deriving a shared
   secret with a client-sent public key, verify key type, minimum size
   (e.g. `RSAPublicKey` ≥ 2048 bits), and non-degenerate curve output.
5. **Mutual key confirmation:** Confirm both sides derived the same keys with
   an HMAC over the handshake transcript (not a bare hash), and compare with a
   constant-time function (`MessageDigest.isEqual` / `timingSafeEqual`).

## 4. Authenticated encryption (AEAD) and frame security

Every encrypted channel must protect confidentiality, integrity, ordering, and
direction:

- **AEAD only:** Use `AES-256-GCM` or `ChaCha20-Poly1305`. Reject
  unauthenticated `AES/CBC/PKCS5Padding`, `AES/ECB`, or `AES/CTR` without
  Encrypt-then-MAC (padding oracle and ciphertext malleability risks).
- **Direction separation:** Derive distinct `c2sKey` and `s2cKey` via HKDF from
  the handshake secret. Using one shared key for both directions allows a MITM
  to reflect an encrypted server frame straight back to the server.
- **Replay and reordering protection:** Maintain strict monotonic sequence
  numbers per direction (`c2sSeq`, `s2cSeq`), bind `(direction, seq, frameKind,
  protocolVersion)` into the AEAD **AAD**, and immediately close the connection
  on duplicate, replayed, or out-of-order frames.
- **Nonce / IV uniqueness:** Never reuse a nonce/IV under the same AEAD key
  (GCM nonce reuse breaks confidentiality and allows tag forgery). Prefer
  deterministic counter-based nonces (e.g. HKDF-derived base IV XOR sequence
  counter) over random 96-bit nonces on long-lived sockets, and rekey well
  before nonce limits.
- **Uniform failure handling:** On any decryption, tag, or framing failure,
  tear down the connection immediately without returning distinct error codes
  that act as cryptographic oracles.

## 5. Signed session blobs and payload delivery flows

When a server signs JSON or binary tickets (`AuthSession`, licenses, download
grants) or seals binary payloads:

- **Validate client-echoed fields before signing:** Enforce strict length and
  character-set rules on client-supplied values (`clientNonce`, `clientVersion`)
  before embedding them in a server-signed blob so the server cannot be abused
  as a signing oracle.
- **Bind the full security context:** Include actor ID, `tokenVersion` or
  session ID, `issuedAt`, short `validUntil`, protocol/client version, and
  SHA-256 hash of any bound payload or asset bundle.
- **Parse signed payloads properly:** Always verify the signature over the
  exact raw received bytes first, then parse with a real structured parser
  (never ad-hoc `indexOf` or regex lookups that break under escaping or
  obfuscator field reordering).
- **Per-session payload sealing:** Derive payload/asset decryption keys with a
  domain-separated KDF from fresh session material rather than encrypting
  shared payloads with a static key reused across users or releases.

## 6. Local acceptance tests and red flags

Test the handshake, framing, and key logic locally with synthetic key pairs and
an in-memory or loopback transport:

| Flow | Protocol rule | Local acceptance test |
| --- | --- | --- |
| Handshake & pinning | Server signs canonical transcript; client rejects unpinned key or mismatched transcript; server rejects weak client public keys | Valid handshake succeeds. Swapped ephemeral key, altered transcript, unpinned server key, or 1024-bit client RSA key fails closed. |
| Frame replay & reflection | Separate C2S/S2C keys and monotonic sequence AAD | Replaying a captured valid C2S frame or reflecting an S2C frame back to the server closes the connection with no side effect. |
| AEAD integrity & bounds | AEAD rejects tampered ciphertext/AAD; max frame size checked before allocation | Flipping 1 bit in ciphertext or AAD disconnects immediately; oversized length prefix is rejected without allocating the requested size. |
| Signed session blobs | Signature verified over raw bytes; client fields validated before signing; short TTL enforced | Tampered claim, expired `validUntil`, mismatched nonce/hash, or oversized/malformed `clientNonce` is rejected. |

### Common anti-patterns (red flags)

| Pattern in source | Risk | What to check instead |
| --- | --- | --- |
| `AES/CBC/PKCS5Padding` or `AES/ECB` on network/session data | Padding oracle or malleable ciphertext | Use `AES-256-GCM` or `ChaCha20-Poly1305` (AEAD) |
| `RSA/ECB/PKCS1Padding` for encryption | Bleichenbacher padding-oracle decryption | Use `RSA/ECB/OAEPWithSHA-256AndMGF1Padding` or X25519 ECDHE |
| Static server RSA encryption of session key | No forward secrecy (past traffic decryptable if key leaks) | Use ephemeral X25519/ECDHE signed by server identity key |
| Same AEAD key for C2S and S2C, or no sequence AAD | Frame reflection and in-session replay attacks | Derive separate `c2sKey`/`s2cKey` via HKDF; bind `(direction, seq, kind)` in AAD |
| Reused or low-entropy GCM nonce | Catastrophic confidentiality and authenticity break | Use counter-based nonces (base IV XOR seq) and rekey before limits |
| `new byte[length]` from untrusted socket length prefix | Pre-auth OOM DoS from a single 4-byte header | Validate `0 < length <= MAX_FRAME_BYTES` before allocating |
| Private key or symmetric master key shipped in client | Full forgery/decryption by anyone extracting the binary | Keep private/master keys server-only; ship only pinned public keys |
| Reusing one key pair for both signing and encryption | Cross-protocol oracle attacks | Separate keys per purpose and derive subkeys with HKDF |

## Further reading

Relevant references include
[OWASP Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html),
[Transport Layer Security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html),
[RFC 5869 (HKDF)](https://www.rfc-editor.org/rfc/rfc5869.html), and
[RFC 8446 (TLS 1.3)](https://www.rfc-editor.org/rfc/rfc8446.html).
