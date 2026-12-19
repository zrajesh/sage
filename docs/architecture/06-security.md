# Architecture 06: Security

Sage holds personal data and can act on external accounts, is reachable from the internet, and its
source is public. Security assumes an attacker has read the code.

## 1. Assets and attackers

**Assets:** mail, calendar, repositories, memories, documents, OAuth tokens, API keys, free quota,
the ability to act.

**Attackers:** anonymous internet users; authors of hostile mail, pages, documents, repository files
or MCP tools; compromised dependencies; someone with a lost device.

## 2. Trust boundaries

Browser ↔ application; application ↔ model providers; application ↔ external APIs; retrieved content
→ agent; sandbox ↔ application; build pipeline ↔ repository.

## 3. Threats (STRIDE)

| Threat            | Example                                        | Control                                                                |
| ----------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| Spoofing          | Stranger signs in; forged webhook or cron call | Allowlist by stable provider ID, passkeys, signature and secret checks |
| Tampering         | Approved action changed before execution       | Action hash, single-use consumption                                    |
| Repudiation       | "I did not approve that"                       | Append-only audit with session and time                                |
| Disclosure        | Injection leaks mail through a URL             | Taint and egress rules below                                           |
| Denial of service | Request flood spends quotas                    | Firewall, rate limits, quota reserves, size limits                     |
| Elevation         | Model calls a forbidden tool                   | Application-side permission check                                      |

## 4. Prompt injection

The main risk: private data, untrusted content and a way to send data out, in one run. Controls do
not depend on the model behaving.

1. **Labels.** Every tool result is `trusted` or `untrusted`. A run that reads untrusted content
   becomes **tainted** and stays so, including its sub-runs.
2. **Egress in tainted runs.** Any tool that can send data out needs approval. Page fetch is limited
   to URLs that came verbatim from the owner or the search provider; model-built or modified URLs are
   blocked. Search queries in tainted runs are length-limited and checked for strings copied from
   private data.
3. **Isolated reading.** Untrusted documents are processed by calls with no tools, returning only
   schema-validated fields.
4. **Separation.** Untrusted text is passed as clearly delimited data, never in system instructions.
5. **Memory.** Untrusted content cannot create active memory.
6. **Rendering.** No remote images or raw HTML in model output.
7. **Screening.** A guard model flags likely injection. It is a signal, not a barrier.
8. **MCP.** Tool descriptions are untrusted; changes disable the tool until reviewed.

Remaining risk: a model can still be misled into a wrong answer or a misleading approval request. The
approval card shows exact inputs and the untrusted sources read.

## 5. Secrets and credentials

- Secrets only in environment settings. Names, never values, in `.env.example`.
- The server validates required variables at start and fails without printing them.
- OAuth tokens encrypted with AES-256-GCM, unique nonce, record ID as associated data, and a key
  version to allow rotation. The key is separate from the database credential.
- No secret reaches the browser, a model, a log, an error or a sandbox.
- Production, preview and test use different secrets and databases. Previews never use production data.
- Disconnect revokes at the provider, then deletes.
- A runbook covers rotation of every secret.

## 6. Authentication and sessions

- GitHub sign-in, allowlisted by numeric account ID; optional passkeys.
- `httpOnly`, `Secure`, `SameSite=Lax` cookies; short idle expiry; rotation; server-side revocation.
- Recent sign-in required for export, deletion, key and permission changes.
- Rate limits on authentication and all writes.
- State-changing requests check origin; webhooks use signatures instead.

## 7. Authorization

Every service call takes an actor and filters by owner; row-level security backs it up. Missing and
foreign records both return 404. Tools hold narrow permissions; connecting an account grants nothing
beyond what is switched on. Tests use two users to prove isolation.

## 8. Web protections

Nonce-based content security policy with dynamic rendering, introduced in report-only mode and then
enforced after a production-build check (enforced since ADR-143); HSTS; `frame-ancestors 'none'`; `nosniff`; strict referrer
policy; restrictive permissions policy.

## 9. Outbound requests and files

- Fetching a URL: HTTPS only, resolve and reject private, loopback, link-local and metadata
  addresses, connect to the checked address, re-check every redirect, cap size, time and redirects.
- Uploads: type allowlist verified by content, size limits, random storage names, private store,
  downloads as attachments through an authorized route.
- Parsers run with size, page and time limits.

## 10. Sandbox

No application secrets, network denied unless allowlisted, time and resource limits, destroyed after
use, output treated as untrusted.

## 11. Public repository

| Layer         | Control                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Before commit | `.gitignore`, secret scan hook                                                                                                   |
| Before push   | Scan of outgoing commits; a failed or missing scan blocks                                                                        |
| On GitHub     | Secret scanning with push protection, branch protection, code scanning, dependency alerts                                        |
| In CI         | Secret scan of full history; no secrets exposed to pull requests from forks; actions pinned by commit; minimum token permissions |
| Content       | Synthetic test data only; screenshots and traces never committed or uploaded as public artifacts                                 |
| Identity      | GitHub no-reply commit address                                                                                                   |

CI logs and artifacts of a public repository are visible to others, so nothing personal is ever
printed or uploaded there. Full rules: `CONTRIBUTING.md`.

## 12. Privacy

Provider data classes ([agent and models](04-agent-and-models.md)) are shown in settings, where each
class can be restricted further. Logs hold IDs and metadata, not content. Export and deletion are
built in. Releasing to others needs a privacy policy, consent screens and Google verification first.

## 13. Verification

Per phase: authorization, injection, SSRF, approval and upload tests; dependency and secret scans.
Before release: a dedicated security review of the whole code base and a hostile-content test set.
