# Build progress

Status: IN PROGRESS
Lock: 2026-11-29 18:09Z
Last run: 2026-11-29 17:40Z

Status values: `IN PROGRESS`, `WAITING` (only blocked items remain), `DONE` (everything verified).
A change of Status to `DONE` or `WAITING` on `main` opens a notice issue for the owner.

## How to work this file

- Take the first unchecked task whose dependencies are done. Mark it `[~]` while working.
- A task is checked `[x]` only when its definition of done is met (docs/prd/04-quality-acceptance.md),
  with one line of evidence: tests run, live check performed, commit.
- Each finished feature is pushed to `main` right away. Unfinished work goes to the `build` branch.
- Evidence labels: **live** (run and checked in the app), **mocks** (simulated external service),
  **deploy** (can only be checked after deployment).
- Blockers go to the Blockers section; continue with independent tasks.

## Phase 0: Foundation

- [x] 0.1 Project skeleton: Next.js, TypeScript strict, pnpm, folder layout from architecture 01
  - Evidence (live): build and typecheck pass; production server answers /api/v1/health and renders the home route
- [x] 0.2 Tooling: ESLint at error (including vendored frontend-axiom rule), Prettier, size and complexity limits, module boundary rules
  - Evidence (live): lint passes clean; negative probes confirmed boundary, enum, params, any-cast and destructuring rules fire
- [x] 0.3 Test setup: Vitest, MSW, Playwright (desktop and mobile projects), axe checks, Postgres for tests
  - Evidence (live): unit (MSW), integration (real Postgres with pgvector), end to end on desktop and mobile with axe all pass; Docker cannot start containers in the cloud environment, so tests use the local Postgres service (see ADR)
- [x] 0.4 Local database: Postgres with pgvector in Docker; Drizzle config; first empty migration
  - Evidence (live): migration applies twice to a real Postgres with pgvector (integration test); compose file provided, not run in cloud (see ADR-011)
- [x] 0.5 Config module: validated environment, `.env.example` with names only, provider switches (real when key present, simulated otherwise)
  - Evidence (mocks): 9 unit tests cover simulated default, real switch, production secret checks, error messages never echo values
- [x] 0.6 CI: lint, types, tests, build, bundle budget, end to end, secret scan, dependency audit; actions pinned
  - Evidence (deploy): every CI step run locally and green (bundle 170 KB gzip of 350, audit clean); workflow itself runs only on GitHub, actions pinned to commit SHAs
- [x] 0.7 Design tokens and fonts from docs/design/01; contrast test for every pairing in both themes
  - Evidence (live): 87 contrast tests pass for every text, border, focus and status pairing in both themes; browser check shows system scheme and data-theme override work and Geist loads. Lightness-only adjustments: border-strong and text-subtle (design 01 values failed 3:1)
- [x] 0.8 Logo mark and app icons (original, modern, works at 16 px and in both themes)
  - Evidence (live): original leaf mark, adaptive favicon, 192/512/maskable PNGs; visually checked at 16, 24, 32 and 48 px on light and dark; Logo component tested; axe clean
- [x] 0.9 Spike results: workflows locally (sleep, hook, cancel, resume), library compatibility, cloud environment database and browser; written to docs/decisions
  - Evidence (live for 3, 4, 5): workflow sleep, hook, wake and cancel pass in-process (2 tests); results in docs/decisions/spike-results.md. Spikes 1 and 2 (real provider limits) and restart-resume are open, see Blockers
- [x] 0.10 Simulated providers: model (streaming, tool calls, rate limits), embeddings, search, email, GitHub, Google
  - Evidence (mocks): contracts plus deterministic simulators for model (streaming, tool calls, rate limit, timeout, error, truncation), embeddings, search and Google with hostile fixtures, email, GitHub; factory picks real or simulated from config; 26 unit tests. Real adapters follow with their feature tasks

## Phase 1: Core

- [x] 1.1 Schema: users, sessions, profile, settings, conversations, messages, agent runs and steps, tools, approvals, audit, idempotency, quota ledger; row-level security
  - Evidence (live, real Postgres): migrations 0001 schema and 0002 row-level security apply to a fresh database; 13 integration tests cover two-owner isolation, forged writes, no-owner-set, append-only audit, constraints, cascade. Note: the session lookup by token (before an owner is known) is designed in 1.2
- [x] 1.2 Authentication: GitHub sign-in, allowlist, sessions, revoke, passkeys; test-only sign-in for automated tests (disabled in production)
  - Evidence (live with simulated GitHub, real Postgres): sign-in page, start and callback routes with signed state cookie, httpOnly SameSite=Lax cookies (Secure and host prefix on https), origin check on writes, logout revokes server-side, test-only sign-in is 404 unless enabled; 5+1 integration tests (incl. concurrent first sign-in race, found and fixed), 3 unit groups, end to end on desktop and mobile in both themes with axe. Not done: passkeys (optional, deferred to hardening, see Blockers) and the real GitHub OAuth adapter (needs keys, label deploy)
- [~] 1.3 App shell: sidebar, top bar, mobile bottom bar, command palette, quick capture, theme, shortcuts (design 03)
  - Done (live, desktop and mobile, light and dark, axe clean, 17 new e2e): signed-in layout with server session check (visitors go to sign-in), collapsible sidebar, top bar, bottom bar with More sheet, command palette, quick capture (kept on this device until server storage exists), shortcut help, go-to keys, theme cycle, approvals and notifications sheets (empty), placeholder section pages. Remaining: pinned and recent lists, count badges, quota ring, activity line, right panel (need data from later tasks)
- [~] 1.4 Shared components from design 02 with all states
  - Done (live, desktop and mobile, light and dark, axe clean, 9 unit tests, gallery at /dev/components only when test mode is on): Button, Field/TextInput/Textarea, Badge, StatusPill, Card, EmptyState, Skeleton, Banner, Kbd, ProgressBar, QuotaMeter, Dialog, ConfirmDialog, Sheet, Toast, ApprovalCard. Also done: checkbox (indeterminate), switch, segmented control (radio group), tabs, all with arrow-key behaviour (unit + live gallery checks). Remaining: select, combobox, menu, tooltip, popover, command palette, table, timeline, code block, source chip (built with the shell and screens that need them)
- [x] 1.5 API foundations: error format, request IDs, idempotency keys, rate limits, cursor pagination, structured logs
  - Evidence (live, 21 unit + 8 integration tests): error format, request IDs, cursor pagination, redacting JSON logger, route wrapper used by the health route; idempotency keys (replay, conflict, in progress, expiry, per owner) and fixed-window rate limits (exact under 30 concurrent calls) on Postgres.
- [x] 1.6 Model router and quota ledger with data classes and fallbacks
  - Evidence (mocks + real Postgres): 10 router tests (data-class filtering never falls back to a disallowed provider, secret rejected, rate-limit circuit, interactive reserve, release on failure, day reset, context and tool capability) and 5 Postgres ledger tests (20 concurrent reservations grant exactly the limit). Real provider calls: open, see Blockers
- [x] 1.7 Tool registry and executor with permissions, risk levels, taint rules
  - Evidence (mocks): 20 unit tests: unknown tool, invalid input, off, sensitive always approval, external write relaxable, tainted egress approval, action-hash binding, single consumption call, timeout, invalid output, no error leakage, audit of every outcome. DB-backed permissions and audit come with 1.8 and 1.12
- [x] 1.8 Approvals: action hash, single use, expiry, approval card and sheet
  - Evidence (live, real Postgres): 10 integration tests for the service (single use under 10 concurrent callers, altered action, expiry, rejection, other owner); API routes list and decide with origin check and 401 without session; the sheet in the shell shows pending requests as approval cards and rejecting removes the card (end to end on desktop and mobile, axe clean). Also fixed lint, which crashed on a minimatch override
- [x] 1.9 Agent loop: limits, checkpoints, cancellation, handoff, verified-result reporting
  - Evidence (mocks): 13 unit tests using the real router, executor and simulated model: completion, tool round trip, checkpoint per step, untrusted data delimited and run tainted, approval pause and resume, failed tool reported from facts, cancel, iteration and tool-call limits, repeated-call block, wait for quota, handoff on time budget. Persistence of checkpoints to agent_runs comes with chat (1.10)
- [~] 1.10 Chat: streaming, reconnect, stop, history, search, rename, archive, delete, tool blocks, plan cards (design 04 sections 4–5)
  - Done (live, real Postgres, simulated model; desktop and mobile, light and dark, axe clean; 5 integration, 14 unit, 10 e2e): conversations API (list with cursor and search, create, read, rename, archive, delete, owner isolation), send-message endpoint streaming server-sent events, Stop keeps partial text, Retry answers again, quota notice, failure keeps the owner's message, chat list and conversation screens, new-chat from the shell. Safe Markdown for replies done (live, 3 unit, 1 e2e: html stays text, javascript links refused). Reconnect after a dropped stream done (mocks: 2 unit tests; shows Reconnecting, reloads saved history without duplicates, falls back to Retry). Copy reply done (live, e2e desktop and mobile, axe clean). Edit-and-resend done (live, e2e desktop and mobile, axe clean; integration test for removal from a message; server ids now kept for owner messages). Remaining: project chip and pin, row menu, tool blocks and plan cards (need tools and projects), empty-state suggestion chips, persisting run checkpoints (see ADR-012)
- [~] 1.11 Basic memory: create, list, use in context
  - Done (live, real Postgres; desktop and mobile, axe clean; 4 integration, 1 unit, 2 e2e): memories table with row-level security (migration 0006), add (marked as stated by the owner), list, delete (a deleted memory is gone for good), untrusted, sensitive and expired memories never listed or sent to the model, memories placed in the chat prompt as delimited data, Memory screen. Remaining for 2.x: types filter, sources, history, supersession, review inbox. Not yet checked live with a real model (simulated only)
- [~] 1.12 Traces and usage records; activity list
  - Backend done (real Postgres, 4 integration tests): step and usage record in one transaction, cursor-paged run steps, usage totals, owner isolation, duplicate-sequence guard. Activity list done (live, simulated model; desktop and mobile, axe clean, 1 integration, 2 e2e): every chat reply is recorded as a run with its model step and tokens, /activity lists runs by day with All and Errors tabs and paging. Remaining: run detail, other tabs (need workflows, tools, approvals), persisting loop checkpoints (with chat, 1.10)
- [x] 1.13 Evaluation runner with recorded responses; first cases
  - Evidence (mocks): `pnpm eval` runs 11 recorded cases (basic, permission, approval, injection) through the real router, executor and loop; 100% overall and per category (thresholds 85% overall, 100% permission, approval, injection); runs in unit tests and CI
- [x] 1.15 Acting rule ACT-1 to ACT-5 (docs/prd/03): enforced in code with tests, including hostile "reply to this" and "buy this" content
  - Evidence (mocks): executor refuses drafts and actions the owner did not explicitly ask for (before any approval exists), always requires approval for outside actions even when the tool is allowed, refuses reads from sources switched off; tool definitions must declare their effect; 6 unit tests and 6 new recorded eval cases (hostile "reply to this" and "buy this" produce no draft and no action), acting category at 100%
- [x] 1.14 Phase 1 audits (frontend-axiom, backend-axiom) and fixes
  - Evidence (live, real Postgres): independent audit done and every finding fixed or decided: untrusted-data wrappers escaped, security headers, rate limits on sign-in and chat sends, cursors validated (400) and exact to the millisecond (2 integration tests), error causes logged without messages (unit test), sign-out control with cleared device notes and 401 redirect (e2e, desktop and mobile), real GitHub authorise redirect when configured (integration test), audit failure no longer hides a tool result (unit test), one reply per conversation (ADR-016). Decided as designed: an approval is consumed right before the tool runs, single use by definition. Idempotency keys on endpoints come with the first endpoints that create non-repeatable effects (phase 3 onward).

## Phase 2: Memory and knowledge

- [x] 2.1 Memory types, trust tiers, sensitivity, validity, history, supersession
  - Evidence (live, real Postgres, 8 integration tests): migration 0007 adds the candidate status; owner words active at once, inferred, untrusted and sensitive-observed content only become candidates and are never listed or sent to the model; exact duplicates detected; a contradicting statement supersedes and keeps versioned history; a lower-trust source never replaces a higher one without review; accept (becomes owner-stated) or reject a candidate; expiry and not-yet-valid dates honoured. API routes and screens follow in 2.2 and 2.4
- [x] 2.2 Extraction pipeline and review inbox
  - Evidence (mocks for the model, real Postgres; desktop and mobile, axe clean; 7 integration, 2 e2e): after a chat reply is saved, extraction runs in the background (light tier, no tools, source delimited); output is schema-checked and capped; secrets dropped; sensitive, inferred, contradicting and outside-sourced items become candidates only (outside text can never auto-save, "remember X" in a mail stays a candidate); owner statements with no conflict save at once; failure leaves the chat untouched. Review inbox: API list and decide, /memory/review with Accept, Edit, Reject, Skip (A/E/R/S keys), current-versus-proposed view, banner on Memory. Not checked with a real model
- [x] 2.3 Hybrid retrieval (filters, keyword, vector, fusion, trust and recency)
  - Evidence (mocks for embeddings, real Postgres with pgvector; 4 unit, 8 integration): migration 0008 adds memory_embeddings (1024 dims, HNSW cosine index, row-level security); SQL filter first (active, in validity window, never untrusted, sensitive only on request, type and project filters), keyword search (tsvector) and vector search in parallel, reciprocal rank fusion, trust and recency weighting, duplicates removed, character budget with omitted count, other owners never reached, deleted and superseded memories never returned, keyword-only fallback when embeddings fail. Chat now uses retrieval for its memory context (newest facts pad a question with few matches). Similarity floor 0.25 is a placeholder to tune with the real embedding model
- [x] 2.4 Memory explorer and review screens (desktop and mobile)
  - Evidence (live, real Postgres, simulated model; desktop and mobile, axe clean; 4 integration, 3 e2e incl. review): explorer with type tabs, text search (percent and underscore literal), detail sheet with editable text, trust, sensitivity, validity, full version history; a correction makes a new owner-stated version and keeps the old one; mark expired; delete; sensitive memories visible to the owner; stale list answers ignored; review screen from 2.2. Dark theme of the sheet only checked through shared tokens
- [x] 2.5 Onboarding flow and import
  - Evidence (live, real Postgres, simulated model; desktop and mobile, dark checked, axe clean; 6 integration, 2 e2e): /onboarding five steps (about you, style, projects, notes, review); nothing saved until Finish; confirmed items saved as owner-stated, profile and time zone stored, setup marked done; Markdown, text and PDF notes read server-side (binary and wrong types refused) and only proposed via the model as outside content, secrets dropped. Projects stored as project memories (ADR-017). Simulated model finds no facts in notes, so extraction from notes is only tested with a scripted model. Not checked with a real model or a real PDF file
- [x] 2.6 Knowledge: upload, URL ingestion with SSRF guard, extraction, chunking, embeddings, versions, duplicates
  - Evidence (live, real Postgres with pgvector, simulated embeddings and simulated web behind the real SSRF guard; desktop and mobile, light and dark, axe clean; 15 integration, 50 unit, 8 e2e): migration 0009 (collections, documents, versions, chunks, embeddings, row-level security); PDF (page by page), Markdown, text and HTML checked by content; scanned and wrong-type files reported unsupported with a reason; SHA-256 duplicates skipped (5 concurrent uploads make one document); changed pages become version 2; index failure leaves Failed with working Retry; hard delete removes rows and the stored original; URL guard refuses http, credentials, odd ports, private, loopback, link-local, metadata, mapped IPv6 and redirects into them, caps size, time and redirects; Knowledge screen with upload, Add URL, status, Retry, Delete (ADR-018). Collections have API and tests; the collection list and picker come with the 2.7 screen. Not checked with real embeddings or the real web
- [~] 2.7 Knowledge search, citations, document view, summaries, re-index
  - Done (live, real Postgres with pgvector, simulated embeddings and model; desktop and mobile, light and dark, axe clean; 4 unit, 13 integration, 12 e2e): hybrid passage search (current version of ready documents, collection filter, keyword fallback when embeddings fail, punctuation never search syntax, other owners never reached) with highlighted results and a plain "nothing about X" answer (KB-9); document view with passage anchors, overlap removed, outline, details sheet; a search result opens the document at its passage and marks it (KB-6 for search); collections list with counts, New collection, filtering of list and search, new uploads filed into the chosen collection (KB-4); Re-index one document and rebuild documents indexed with an older model (KB-8); Download original (owner only, non-PDF sent as plain text); Summarize with delimited, escaped source (KB-7, hostile closing tag tested). See ADR-019. Remaining: chat answers citing passages with verified IDs and source chips (KB-6 acceptance), "Ask about this", Move to collection, actions into a menu when the Menu component exists. Not checked with a real model or real embeddings
- [ ] 2.8 Hostile-content tests (documents cannot instruct the agent or create memory)
- [ ] 2.9 Phase 2 audits and fixes

## Phase 3: Work

- [ ] 3.1 Projects: records, milestones, decisions, risks, activity, health
- [ ] 3.2 Project screens and status report with sources
- [ ] 3.3 Tasks: states, dependencies (cycle check), subtasks, comments, events, views, board
- [ ] 3.4 Task creation from conversation (no invented deadlines)
- [ ] 3.5 Home dashboard
- [ ] 3.6 Activity and run detail screens
- [ ] 3.7 Phase 3 audits and fixes

## Phase 4: Background work

- [ ] 4.1 Workflows: agent run, extraction, ingestion; outbox dispatcher; dead-letter list
- [ ] 4.2 Scheduling: daily reconciler, per-occurrence runs, time zones and daylight saving
- [ ] 4.3 Automations: editor, test run, activate, pause, history, auto-pause
- [ ] 4.4 Notifications: inbox, push, email, priorities, dedupe, cooldown, quiet hours, rules
- [ ] 4.5 Installable app: manifest, service worker (shell only), share target, offline capture
- [ ] 4.5a Shared messages and WhatsApp chat export import (MSG-1 to MSG-4); copy-only replies
- [ ] 4.6 Interruption and quota-waiting tests
- [ ] 4.7 Phase 4 audits and fixes

## Phase 5: Integrations

- [ ] 5.1 Integration framework: connect, encrypted credentials, refresh, health, revoke
- [ ] 5.2 GitHub: read repositories, issues, pull requests, checks; webhooks; approved writes
- [ ] 5.3 Gmail: search, read, threads, needs-reply, drafts, approved send
- [ ] 5.4 Calendar: read, conflicts, approved changes
- [ ] 5.5 MCP: remote servers, tool review, change detection
- [ ] 5.6 Integrations screens; hostile mail tests
- [ ] 5.7 Phase 5 audits and fixes

## Phase 6: Assistants

- [ ] 6.1 Research agent workflow with citations, monitoring, quota estimate
- [ ] 6.2 Engineering agent: repository analysis, reviews, PR summaries, impact
- [ ] 6.3 Daily briefing and weekly review
- [ ] 6.4 Shopping research (SHOP-1 to SHOP-8): criteria, search, extraction, review analysis, cited comparison, price watch; no checkout path
- [ ] 6.5 Phase 6 audits and fixes

## Phase 7: Proactive

- [ ] 7.1 Detectors: deadlines, inactivity, unanswered mail, topic changes
- [ ] 7.2 Suggestions: ranking, evidence, accept, dismiss, mute; autonomy levels
- [ ] 7.3 Phase 7 audits and fixes

## Phase 8: Advanced

- [ ] 8.1 Capability profiles and limited delegation
- [ ] 8.2 Sandboxed code execution and browser actions
- [ ] 8.3 Plan revision after failures
- [ ] 8.4 Model comparison and routing from evaluation data; monitoring screen
- [ ] 8.5 Phase 8 audits and fixes

## Phase 9: Hardening and final verification

- [ ] 9.1 Full retest of every requirement ID, live in the app
- [ ] 9.2 Every screen at every target width, both themes (design 06)
- [ ] 9.3 Security review of the whole code base; hostile-content suite
- [ ] 9.4 Load and failure-injection tests
- [ ] 9.5 Performance on throttled mobile profile; bundle budgets
- [ ] 9.6 Backup and restore rehearsal; runbooks
- [ ] 9.7 Data export and deletion verified
- [ ] 9.8 Final audits (both) over the whole code base, all findings fixed
- [ ] 9.9 Final report: each requirement marked live, mocks, deploy or failed; deployment guide; then Status DONE

## Change requests from the owner

- **CR-1 (2026-11-29):** added shopping research (SHOP, task 6.4), messages shared from other apps and
  WhatsApp chat export (MSG, task 4.5a), and the explicit acting rule (ACT, task 1.15) to
  docs/prd/03-agents-integrations.md, with screens in docs/design/04-screens.md sections 13a and 13b.
  A Mac helper and WhatsApp automation are out of scope for release 1 (ADR-014). The owner edited these
  documents without running the formatter: run `pnpm format` on them in the next run. **Handled** (2026-11-29: documents formatted, tasks 1.15, 4.5a and 6.4 added to the plan).

## Blockers

- **Real provider keys (non-blocking).** Spikes 1 and 2 (Groq limits and tool support, Cloudflare model
  IDs and embedding dimension) need real free-plan keys in the cloud environment's secret settings
  (`GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`). Everything is built against simulators
  meanwhile. Owner action: add the keys, then a live check run records the real numbers.

- **Passkeys and real GitHub OAuth adapter (non-blocking).** Passkeys are optional in the security doc and
  not built yet; the real GitHub code exchange needs `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`.
  Sign-in runs on the simulator until then; production refuses to start without the real provider.

## Decisions made during the build

- Phase 0 audit (independent review) fixed: production never falls back to simulated providers and requires https; lint plugin presets forced to error; test database guard; gitleaks image pinned; unused dependencies removed; minimatch advisory overridden. Deferred: security headers and nonce CSP (task 1.3/1.5, ADR-008), relative-import boundary patterns and coverage thresholds (phase 1 review).

## Run log

| Date (UTC) | Tasks                                                                                                 | Result                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-28 | 0.1-0.10 (phase 0 complete, audited), 1.1, 1.5, 1.6, 1.7, 1.9, 1.13 done; 1.2, 1.8, 1.12 backend done | IN PROGRESS: all checks green (lint, types, 185 unit, 50 integration, workflow, e2e desktop and mobile, eval 100%). Next: 1.4 components, 1.3 shell, sign-in routes, chat                                                                                                                                                                                                                                                                    |
| 2026-11-28 | 1.2 done (sign-in routes, page, cookies, origin check, race fix)                                      | IN PROGRESS: lint, types, unit, 56 integration, e2e desktop and mobile green. Next: 1.4 components, 1.3 shell, chat                                                                                                                                                                                                                                                                                                                          |
| 2026-11-29 | 1.4 checkbox, switch, segmented control, tabs                                                         | IN PROGRESS: 204 unit, 39 e2e green                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-11-29 | 1.3 mostly done (shell, palette, capture, shortcuts, theme)                                           | IN PROGRESS: lint, types, 202 unit, 56 integration, e2e desktop and mobile (37) green. Next: remaining 1.4 components, approvals UI, chat                                                                                                                                                                                                                                                                                                    |
| 2026-11-29 | 1.8 done (approvals API and sheet), lint fix                                                          | IN PROGRESS: lint, types, 204 unit, 56 integration, 43 e2e, eval 100% green. Next: remaining 1.4 components, chat (1.10)                                                                                                                                                                                                                                                                                                                     |
| 2026-11-29 | 1.4 partly done (16 shared components, live checked)                                                  | IN PROGRESS: lint, types, 202 unit, 56 integration, e2e desktop and mobile (22) green. Next: remaining 1.4 components, 1.3 shell, approval UI, chat                                                                                                                                                                                                                                                                                          |
| 2026-11-29 | 1.10 chat (API, streaming, screens), 1.11 basic memory                                                | IN PROGRESS: lint, types, 219 unit, 65 integration, 57 e2e (desktop and mobile), eval 100% green. Next: finish 1.10 leftovers, 1.12 activity list, 1.3 and 1.4 leftovers, 1.14 phase audit                                                                                                                                                                                                                                                   |
| 2026-11-29 | 1.12 activity list, 1.10 safe Markdown                                                                | IN PROGRESS: lint, types, 222 unit, 66 integration, 63 e2e, eval 100% green. Note: new containers need gitleaks, pgvector and the sage_test role set up first. Next: 1.10 reconnect and leftovers, 1.3 and 1.4 leftovers, 1.14 phase audit                                                                                                                                                                                                   |
| 2026-11-29 | 1.10 reconnect after dropped stream, copy reply                                                       | IN PROGRESS: lint, types, 224 unit, 66 integration, 63 e2e green. Setup note: gitleaks binary, postgresql-16-pgvector, non-superuser sage role with password via TEST_DATABASE_URL. Next: 1.10 edit-and-resend, 1.3 and 1.4 leftovers, 1.14 phase audit                                                                                                                                                                                      |
| 2026-11-29 | 1.10 edit and resend                                                                                  | IN PROGRESS: lint, types, 225 unit, 67 integration, 65 e2e, eval 100% green. Setup note: gitleaks binary, postgresql-16-pgvector, role sage with TEST_DATABASE_URL. Next: 1.3 and 1.4 leftovers, 1.10 chips/tool blocks when data exists, 1.14 phase audit                                                                                                                                                                                   |
| 2026-11-29 | 1.15 acting rule, owner format change request, 1.14 audit (part fixed)                                | IN PROGRESS: lint, types, 231 unit, 67 integration, 65 e2e, eval 100% green. Setup note: pgvector built from source (apt lacks it; needs apt-get update then postgresql-server-dev-16), role sage with password, export TEST_DATABASE_URL before e2e. Next: fix remaining 1.14 audit items, then phase 2                                                                                                                                     |
| 2026-11-29 | 1.14 phase 1 audit fixes (cursors, rate limits, sign-out, audit failure, reply lock, GitHub redirect) | IN PROGRESS: lint, types, 235 unit, 70 integration, 69 e2e, eval 100% green. Setup note: run apt-get update first; build pgvector v0.8.0 from source; role sage with password and createdb, database sage_test with the extension created by postgres; export TEST_DATABASE_URL, then pnpm build before e2e. Next: finish 1.3/1.4/1.10 leftovers where data exists, then phase 2                                                             |
| 2026-11-29 | 2.1 memory lifecycle                                                                                  | IN PROGRESS: lint, types, 235 unit, 77 integration green (e2e unchanged). Next: 2.2 extraction pipeline and review inbox                                                                                                                                                                                                                                                                                                                     |
| 2026-11-29 | 2.2 extraction and review inbox, 2.3 hybrid retrieval, 2.4 memory explorer                            | IN PROGRESS: lint, types, 239 unit, 96 integration, 74 e2e green. Setup note: apt-get update, build pgvector v0.8.0, role sage with password, TEST_DATABASE_URL, pnpm build before e2e. Known occasional e2e flakes (palette dialog fill, chat Stop) unrelated to this work. Next: 2.5 onboarding and import                                                                                                                                 |
| 2026-11-29 | 2.5 onboarding and import                                                                             | IN PROGRESS: lint, types, 239 unit, 102 integration, 78 e2e, eval 100% green. Setup note: after apt-get update, apt install postgresql-server-dev-16 and build pgvector v0.8.0; create role sage (password sage, createdb), db sage_test owner sage with vector extension; export TEST_DATABASE_URL in every command; pnpm build before e2e. Next: 2.6 knowledge ingestion                                                                   |
| 2026-11-29 | 2.6 knowledge ingestion (backend, SSRF-guarded URL fetch, Knowledge screen)                           | IN PROGRESS: lint, types, 289 unit, 117 integration, 86 e2e (desktop and mobile), eval 100% green. Setup note: apt-get update, install postgresql-server-dev-16, build pgvector v0.8.0; role sage (password sage, createdb), db sage_test with vector extension; export TEST_DATABASE_URL; pnpm build before e2e. Known flaky e2e: chat Stop on mobile (failed once, passed on rerun). Next: 2.7 knowledge search, citations, document view  |
| 2026-11-29 | 2.7 knowledge search, document view, collections, re-index, download, summaries                       | IN PROGRESS: lint, types, 295 unit, 131 integration, 98 e2e (desktop and mobile), eval 100% green. Setup note: same as before (apt-get update, postgresql-server-dev-16, pgvector v0.8.0 from source, role sage with password, TEST_DATABASE_URL, pnpm build before e2e); integration tests truncate users, so screenshots need fresh uploads. Next: 2.7 chat citations with verified passage IDs and source chips, Ask about this, then 2.8 |
