# Final report (task 9.9)

State on 2026-12-20. **Release 1 is not complete yet**: PRD 04 section 4 allows the announcement
only when nothing is failed, and section 1 below lists what is still failed or open. The deployment
steps are in `docs/delivery/deployment-guide.md`.

## 1. Summary

| Result                 | Requirement rows | Non-functional areas |
| ---------------------- | ---------------- | -------------------- |
| Passed live            | 96               | 8                    |
| Passed with mocks only | 59               | 3                    |
| Needs deployment       | 1                | 4                    |
| Failed                 | 2                | 1                    |

**Failed:**

- **ACC-1**: the optional passkey is not built (sign-in itself passes with the simulated GitHub).
  Either a run builds passkeys, or the owner defers them to a later release.
- **AGT-2**: the reply context has profile, preferences, memories, a conversation summary, open
  project names and the permitted tools, but not project decisions. Fix task 9.9b.
- **Web performance**: first-load JavaScript is above the 170 KB per-route target (heaviest route
  207.3 KB). Owner decision, see Blockers in `PROGRESS.md`.

**Design gaps found while settling the open Phase 1 tasks** (no requirement ID of their own, but
design 02 to 04 specify them; fix tasks 9.9c to 9.9f in `PROGRESS.md`):

- App shell (design 03): pinned and recent conversations in the sidebar, count badges, quota ring
  with popover, activity line, right panel, avatar menu, breadcrumb.
- Shared components (design 02): combobox, tooltip, popover, shared table, code block copy button
  and language label.
- Chat (design 04 section 5): project chip, pin, list row menu (Move to project, Export as
  Markdown), four suggestion chips drawn from projects and tasks.

**Owner decisions open:** the 170 KB target, calendar approvals (ADR-123), passkeys, and real
provider keys.

**Not deployable yet:** production refuses to start while any provider would run on its simulator,
and the real adapters for models, embeddings, GitHub, Google, search, email, push, files and the
sandbox are not built (deployment guide section 1). They need real keys to be written and checked.

## 2. Every requirement

Result values (PRD 04 section 4):

- **live**: passed in the running app, driven through a browser or against real Postgres, where a
  simulated provider does not affect what is being checked.
- **mocks**: passed, but only against a simulated provider (GitHub, Google, model, embeddings, search,
  sandbox, browser). No real keys exist yet.
- **deploy**: can only be checked after deployment.
- **failed**: not met; the reason is given.

Test files: end-to-end specs in `tests/e2e/`, integration tests in `tests/integration/`, unit tests
beside the code in `src/`.

Every requirement ID in PRD 01, 02 and 03 (128 numbered IDs) appears below, and so does every part of
the requirements written as prose (INT, GML, CAL, MCP, ENG).

### ACC: Access

| ID    | Result | Evidence                                                                                                                                                                                                                                                                 |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ACC-1 | failed | GitHub sign-in and sign-out pass against the simulated provider (`auth.spec.ts`); real GitHub OAuth is a deploy check. The second part, "optionally add a passkey", is not built: there is no passkey sign-in and no "Add passkey" in Settings (design 04), see Blockers |
| ACC-2 | live   | `auth.spec.ts`: an identity not on the allowlist is refused without detail; no sign-up route                                                                                                                                                                             |
| ACC-3 | live   | Fixed in 9.1b (ADR-096): sessions list, Revoke (the revoked device gets 401 on its next request), Sign out other sessions (`settings-sessions.spec.ts`, `sessions-list.test.ts`)                                                                                         |
| ACC-4 | live   | Fixed in 9.1a (ADR-095): Profile section (name, role, time zone, working hours, answer style) and Notifications section with per-field saves (`settings-profile.spec.ts`, `profile-settings.test.ts`); autonomy in `settings.spec.ts`                                    |
| ACC-5 | live   | Fixed in 9.1c, verified again in 9.7 (ADR-097, ADR-154): ZIP export with manifest and every owner table (`settings-data.spec.ts`, `data-export.test.ts`)                                                                                                                 |
| ACC-6 | live   | Fixed in 9.1c, verified again in 9.7 (ADR-098, ADR-155): record, eight category deletes and account deletion with recent sign-in and typed phrase (`settings-data.spec.ts`, `reauth.spec.ts`, `data-delete.test.ts`)                                                     |

### ONB: Onboarding

| ID    | Result | Evidence                                                                                 |
| ----- | ------ | ---------------------------------------------------------------------------------------- |
| ONB-1 | live   | `onboarding.spec.ts`: interview saves profile, preference and project records            |
| ONB-2 | live   | `onboarding.spec.ts`: Markdown and text import; PDF through knowledge ingestion          |
| ONB-3 | live   | `onboarding.spec.ts`: each proposed memory is listed for confirmation before it is saved |

### CHAT: Chat

| ID      | Result | Evidence                                                                                                                                                                                         |
| ------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CHAT-1  | mocks  | `chat.spec.ts`: streamed reply (simulated model)                                                                                                                                                 |
| CHAT-2  | live   | `chat.spec.ts`, `chat-list.spec.ts`: search, rename, archive, delete, Load more; another owner's chat is not found                                                                               |
| CHAT-3  | live   | `chat.spec.ts`: Stop keeps the partial reply                                                                                                                                                     |
| CHAT-4  | mocks  | Reload shows saved history without duplicates; a stream that closes without an ending is treated as dropped and reconnects (9.8 F8, `chat.spec.ts`); `chat-background.spec.ts` (simulated model) |
| CHAT-5  | live   | `chat-tasks.spec.ts`: tool block with status and result                                                                                                                                          |
| CHAT-6  | live   | Fixed in 9.1f (ADR-101): approval card inline in the chat, Approve continues the reply, Reject says not done (`chat-approvals.spec.ts`, `chat-approvals.test.ts`)                                |
| CHAT-7  | live   | `chat-background.spec.ts`: background move with visible state; plan card "Run in background" now built (9.1g, ADR-104; `chat-plan.spec.ts`, `chat-plan-handoff.test.ts`)                         |
| CHAT-8  | mocks  | Fixed in 9.1d (ADR-099): rolling summary in the context (`chat-summary.spec.ts`, `conversation-summaries.test.ts`; simulated model)                                                              |
| CHAT-9  | live   | `capture.spec.ts`, `shell.spec.ts`: quick capture from the top bar, phone bottom bar and share target                                                                                            |
| CHAT-10 | mocks  | Fixed in 9.1e (ADR-100): model, tokens and share of today's quota under each reply (`chat.spec.ts`, `chat-background.spec.ts`; simulated model)                                                  |

### AGT: Agent

| ID    | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AGT-1 | live   | Fixed in 9.1g (ADR-102): rule-based classifier for the eight intents, no model call; intent stored on the run and shown in run detail (`src/server/agent/intent.test.ts`, `activity.spec.ts`)                                                                                                                                                                                                                                                              |
| AGT-2 | failed | Context now holds profile, preferences and other memories, the conversation summary within a 1,500-token budget for summary and recent turns (9.1d), project names and permitted tools. Still missing: project decisions. No reply or background run reads `project_decisions`, and the context has only the open project names (`openProjectNames`, `projectsData` in `src/server/modules/chat/tools.ts`), not the details of the project being discussed |
| AGT-3 | mocks  | Fixed in 9.1g (ADR-103, ADR-104): simple requests answered directly; complex ones get a plan card with steps, dependencies and completion criteria (`chat-plan.spec.ts`, `src/server/agent/plan.test.ts`). The plan text comes from the simulated model                                                                                                                                                                                                    |
| AGT-4 | mocks  | Executor unit tests: unknown, unregistered, switched-off and not-offered tools refused                                                                                                                                                                                                                                                                                                                                                                     |
| AGT-5 | mocks  | `loop.test.ts`, `loop-guards.test.ts`: iteration, tool-call, time, revision and repeated-call limits                                                                                                                                                                                                                                                                                                                                                       |
| AGT-6 | mocks  | Loop reports verified results, failures and unfinished work from recorded facts (`loop.test.ts`, ADR-090)                                                                                                                                                                                                                                                                                                                                                  |
| AGT-7 | mocks  | Failed tool reported from facts, never as success (`loop.test.ts`, eval cases at 100 %)                                                                                                                                                                                                                                                                                                                                                                    |
| AGT-8 | live   | `activity.spec.ts`, `activity-sub-runs.spec.ts`, `activity-run-steps.spec.ts`: every reply and run listed with its steps                                                                                                                                                                                                                                                                                                                                   |

### MEM: Memory

| ID    | Result | Evidence                                                                                                                                                                                                                                     |
| ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MEM-1 | live   | `memory.spec.ts`: five types in schema and add form; type tabs                                                                                                                                                                               |
| MEM-2 | mocks  | Fixed in 9.1h (ADR-107): after chats and, now, after mail and calendar items through the daily briefing, as untrusted candidates "From your mail or calendar" (`briefings.test.ts`, `memory-extraction.test.ts`; simulated model and Google) |
| MEM-3 | mocks  | `memory-extraction.test.ts`, `memory-lifecycle.test.ts` (simulated model)                                                                                                                                                                    |
| MEM-4 | mocks  | `memory-lifecycle.test.ts`, `memory-retrieval.test.ts`; trust labels in `memory.spec.ts`                                                                                                                                                     |
| MEM-5 | live   | Fixed in 9.1h (ADR-105): Add memory goes through the duplicate check, "You already have this memory" (`memory.spec.ts`, `memory-add.test.ts`)                                                                                                |
| MEM-6 | live   | Fixed in 9.1h (ADR-105): "Use from" and "Use until" in the form and API; the daily run expires due memories (`memory.spec.ts`, `memory-add.test.ts`). The hosted daily schedule itself is a deploy check (see WF-1)                          |
| MEM-7 | live   | `memory-review.spec.ts`: accept, edit, reject, skip, with keys                                                                                                                                                                               |
| MEM-8 | live   | `memory.spec.ts`: filters, sources, history, correction, expire, delete; project filter added in 9.2                                                                                                                                         |
| MEM-9 | mocks  | `memory-retrieval.test.ts` (simulated embeddings)                                                                                                                                                                                            |

### KB: Knowledge

| ID   | Result | Evidence                                                                                                                                                                                                                             |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| KB-1 | live   | `knowledge.spec.ts`: Markdown, text, a real PDF and a URL                                                                                                                                                                            |
| KB-2 | mocks  | `knowledge.spec.ts`, `knowledge-search.spec.ts`, `knowledge.test.ts`                                                                                                                                                                 |
| KB-3 | mocks  | `knowledge.spec.ts`; failure and Retry in `knowledge.test.ts` (forced embedding failure)                                                                                                                                             |
| KB-4 | live   | `knowledge-search.spec.ts`, `projects.spec.ts`                                                                                                                                                                                       |
| KB-5 | live   | `knowledge-search.spec.ts`: hybrid search with filter                                                                                                                                                                                |
| KB-6 | live   | `knowledge-search.spec.ts`: cited answer, chip opens the passage after reload                                                                                                                                                        |
| KB-7 | live   | `knowledge-search.spec.ts`, `knowledge-maintenance.test.ts`                                                                                                                                                                          |
| KB-8 | mocks  | Fixed in 9.1i (ADR-108): the daily run queues a re-index for documents whose vectors come from an older model (`queueStaleReindexForOwners` in `src/workflows/dispatcher.ts`; `knowledge-maintenance.test.ts`; simulated embeddings) |
| KB-9 | live   | `knowledge-search.spec.ts`: says the documents contain nothing about it                                                                                                                                                              |

### PRJ: Projects

| ID    | Result | Evidence                                                                                                                                                                                                                                                                                                                     |
| ----- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRJ-1 | live   | Fixed in 9.1j: Description in New project and Edit details, kept after reload (`projects.spec.ts`)                                                                                                                                                                                                                           |
| PRJ-2 | live   | `projects.spec.ts`, `tasks.spec.ts`, `onboarding.spec.ts`                                                                                                                                                                                                                                                                    |
| PRJ-3 | live   | `projects.spec.ts`: Activity tab                                                                                                                                                                                                                                                                                             |
| PRJ-4 | live   | `projects.spec.ts`: status report with sources and next action                                                                                                                                                                                                                                                               |
| PRJ-5 | live   | Fixed in 9.1j (ADR-106): stale projects, blocked tasks and a priority conflict (a high-priority task waiting for a low-priority one) as health reasons (`project-overview.test.ts`, `src/server/modules/projects/health.test.ts`). Only this one kind of conflict is detected; several urgent items due the same day are not |

### TSK: Tasks

| ID    | Result | Evidence                                                                     |
| ----- | ------ | ---------------------------------------------------------------------------- |
| TSK-1 | live   | `tasks.spec.ts`, `task-bulk.spec.ts`                                         |
| TSK-2 | live   | `tasks.spec.ts`, `task-board.spec.ts`, `task-bulk.spec.ts`: all seven states |
| TSK-3 | live   | `tasks.spec.ts`, `task-links.test.ts`: loops refused                         |
| TSK-4 | live   | `tasks.spec.ts`: comments and history                                        |
| TSK-5 | live   | `tasks.spec.ts`, `tasks.test.ts`: all five views                             |
| TSK-6 | mocks  | `chat-tasks.spec.ts`, `task-from-chat.test.ts` (simulated model)             |
| TSK-7 | mocks  | `chat-tasks.spec.ts`: no invented date (simulated model)                     |
| TSK-8 | live   | `tasks.test.ts`, `home.spec.ts`, `home-suggestions.spec.ts`                  |

### WF: Workflows

| ID   | Result | Evidence                                                                                                                                    |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| WF-1 | deploy | Queued work runs from Postgres through the dispatcher and the daily cron; continuing with the browser closed depends on the host            |
| WF-2 | live   | Fixed in 9.1k (ADR-110): "Elapsed" ticking on running runs and research progress, "Duration" after (`activity.spec.ts`, `research.spec.ts`) |
| WF-3 | live   | `activity-approvals.spec.ts`, `activity-quota-wait.spec.ts`, `activity-dead-letters.spec.ts`                                                |
| WF-4 | live   | `chat-approvals.spec.ts`, `activity-quota-wait.spec.ts`, `chat-background.spec.ts`                                                          |
| WF-5 | mocks  | `agent-run-interruption.test.ts`, `workflows.test.ts`, `dead-letter-retry.test.ts`; a hosted redeploy mid-run is a deploy check             |
| WF-6 | live   | History in Sage's own tables (ADR-040); `activity.spec.ts`, `activity-dead-letters.spec.ts`                                                 |

### AUT: Automations

| ID    | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUT-1 | mocks  | Fixed in 9.1l (ADR-113 to ADR-117): time, events (GitHub, important mail, upcoming meeting, deadline) and conditions (inactive project, overdue task, repeated failure) (`automation-triggers.spec.ts`, `automation-conditions.test.ts`, `automation-deadlines.test.ts`, `automation-meetings.test.ts`, `automation-mail.test.ts`, `automation-arrivals.test.ts`). Mail, calendar and GitHub events come from simulated providers |
| AUT-2 | live   | Fixed in 9.1l (ADR-118, ADR-119): "If" conditions and "Permissions required" in the editor; activate, pause, duplicate, delete (`automation-triggers.spec.ts`, `automation-permissions.spec.ts`, `automations.spec.ts`, `automation-if-conditions.test.ts`, `automation-permissions.test.ts`)                                                                                                                                     |
| AUT-3 | live   | `automations.spec.ts`: Test run on a draft                                                                                                                                                                                                                                                                                                                                                                                        |
| AUT-4 | live   | `automations.spec.ts`, `automations.test.ts`                                                                                                                                                                                                                                                                                                                                                                                      |
| AUT-5 | mocks  | `automations.test.ts`: paused after three failures with a notice (injected failure)                                                                                                                                                                                                                                                                                                                                               |
| AUT-6 | live   | Fixed in 9.1l (ADR-111, ADR-112): activation from the editor or the list asks "Turn on this automation?" with the estimate of the saved version (`automations.spec.ts`, `automation-triggers.spec.ts`)                                                                                                                                                                                                                            |

### NTF: Notifications

| ID    | Result | Evidence                                                                                                                       |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| NTF-1 | mocks  | `notifications.spec.ts` in-app; push and email with simulated providers (`notification-delivery.test.ts`); real push is deploy |
| NTF-2 | mocks  | `notifications.test.ts`, `quiet-hours.test.ts`                                                                                 |
| NTF-3 | live   | `notifications.spec.ts`: per-type channel rules                                                                                |
| NTF-4 | live   | `notifications.spec.ts`: reason, Open, Dismiss, Undo; mute in `notifications.test.ts`                                          |
| NTF-5 | mocks  | `notification-delivery.test.ts`, `service-worker.test.ts`: title only                                                          |

### BRF: Briefings

| ID    | Result | Evidence                                                                                                                                                                          |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BRF-1 | mocks  | `home-briefing.spec.ts`; events and mail with simulated readers (`briefings.test.ts`, `daily.test.ts`)                                                                            |
| BRF-2 | live   | `home-briefing.spec.ts`, `weekly.test.ts`                                                                                                                                         |
| BRF-3 | mocks  | Fixed in 9.1m (ADR-109): calendar items link to the event itself, only https Google Calendar pages, else the day (`src/server/modules/briefings/daily.test.ts`; simulated Google) |
| BRF-4 | live   | `home-briefing.spec.ts`, `briefings.test.ts`                                                                                                                                      |

### PRO: Proactive

| ID    | Result | Evidence                                                    |
| ----- | ------ | ----------------------------------------------------------- |
| PRO-1 | mocks  | `suggestions.test.ts`, `detectors.test.ts` (simulated mail) |
| PRO-2 | live   | `home-suggestions.spec.ts`, `suggestions-api.spec.ts`       |
| PRO-3 | live   | `home-suggestions.spec.ts`: Do it, Dismiss, Mute            |
| PRO-4 | mocks  | `suggestion-decisions.test.ts`                              |
| PRO-5 | mocks  | `suggestions.test.ts` (simulated mail)                      |

### HOME: Home and observability

| ID     | Result | Evidence                                                                                     |
| ------ | ------ | -------------------------------------------------------------------------------------------- |
| HOME-1 | live   | `home.spec.ts`, `home-briefing.spec.ts`, `home-suggestions.spec.ts`, `notifications.spec.ts` |
| HOME-2 | live   | `activity.spec.ts`, `activity-approvals.spec.ts`, `activity-dead-letters.spec.ts`            |
| HOME-3 | live   | `monitoring.spec.ts`; median reply start added in 9.2                                        |

### TOOL: Tools

| ID     | Result | Evidence                                                                                                                                                                                                           |
| ------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TOOL-1 | live   | Fixed in 9.1n (ADR-120): permission, retry, idempotency and audit declared per tool (`declarations.test.ts`, `outside-writes.test.ts`)                                                                             |
| TOOL-2 | live   | `service.test.ts` (invalid input and output), `chat-tasks.spec.ts`                                                                                                                                                 |
| TOOL-3 | live   | `service.test.ts`, `integrations.spec.ts`, `settings-chat-tools.spec.ts` (9.2)                                                                                                                                     |
| TOOL-4 | live   | Fixed in 9.1n (ADR-121): plain-words action, target, exact input, risk, expiry, "Requested by"; untrusted sources read named on the card (9.3, ADR-141) (`approvals.spec.ts`, `home.spec.ts`, `approvals.test.ts`) |
| TOOL-5 | live   | `service.test.ts`, `approvals.test.ts`, `chat-approvals.test.ts`                                                                                                                                                   |
| TOOL-6 | live   | `service.test.ts`, `activity-approvals.spec.ts`                                                                                                                                                                    |

### ACT: Acting outside Sage

| ID    | Result | Evidence                                                                                                                                                     |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ACT-1 | live   | Acting tools refused unless the owner's own message asked, tainted runs included (`service.test.ts`); verbatim page addresses in tainted runs (9.8, ADR-171) |
| ACT-2 | live   | `service.test.ts`: no draft the owner did not ask for                                                                                                        |
| ACT-3 | live   | Acting tools can never run automatically (`service.test.ts`, `chat-approvals.spec.ts`, `approvals.spec.ts`)                                                  |
| ACT-4 | mocks  | `service.test.ts`, Gmail, Calendar and GitHub tool tests against simulated providers                                                                         |
| ACT-5 | live   | Application code with unit, integration and e2e tests; acting and injection eval categories at 100 %                                                         |

### INT: Integration framework

| Requirement part             | Result | Evidence                                                                                                          |
| ---------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| Connect                      | mocks  | `integrations.test.ts`, `integrations.spec.ts`; PKCE added in 9.3; real adapters need keys                        |
| Granted scopes and health    | live   | `integrations.spec.ts`, `integrations.test.ts`, `integration-manage-states.spec.ts`                               |
| Refresh tokens               | mocks  | `integrations.test.ts`                                                                                            |
| Handle rate limits           | mocks  | Fixed in 9.1o (ADR-122): `agent-run-rate-limit.test.ts`, `loop-rate-limit.test.ts`, `activity-quota-wait.spec.ts` |
| History                      | live   | `integrations.spec.ts`                                                                                            |
| Disconnect and revoke        | live   | `integrations.test.ts`, `integrations.spec.ts`                                                                    |
| Failed or revoked connection | live   | `integrations.test.ts`, `gmail-tools.test.ts`, `github.test.ts`                                                   |

### GH: GitHub

| ID   | Result | Evidence                                                                                          |
| ---- | ------ | ------------------------------------------------------------------------------------------------- |
| GH-1 | mocks  | `github.test.ts`, `integrations.spec.ts` (chosen repositories, read-only scopes)                  |
| GH-2 | mocks  | `github-tools.test.ts`, `engineering.spec.ts`; no separate repository browser screen in design 04 |
| GH-3 | live   | `github.test.ts`, `github-webhook-replay.test.ts`, `integrations.spec.ts` (signed events)         |
| GH-4 | mocks  | `github-tools.test.ts`, `github.test.ts`                                                          |
| GH-5 | mocks  | `github-tools.test.ts`; no push or deploy tool exists                                             |

### GML: Gmail

| Requirement part                | Result | Evidence                                                                                    |
| ------------------------------- | ------ | ------------------------------------------------------------------------------------------- |
| Search and read mail            | mocks  | `gmail-tools.test.ts`                                                                       |
| Messages that need a reply      | mocks  | `needs-reply.test.ts`, `gmail-tools.test.ts`                                                |
| Summarize threads               | mocks  | `gmail-tools.test.ts`                                                                       |
| Draft replies                   | mocks  | `gmail-tools.test.ts`                                                                       |
| Send only after exact approval  | mocks  | `gmail-tools.test.ts`, `approvals.spec.ts`                                                  |
| Mail is untrusted; hostile mail | mocks  | `hostile-mail-agent.test.ts`, `hostile-mail-egress.test.ts`, `hostile-agent-memory.test.ts` |
| Disconnect removes credentials  | live   | See INT "Disconnect and revoke"                                                             |

### CAL: Google Calendar

| Requirement part               | Result | Evidence                                                                                                                                               |
| ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read events                    | mocks  | `calendar-tools.test.ts`                                                                                                                               |
| Detect conflicts               | mocks  | `conflicts.test.ts`, `calendar-tools.test.ts`                                                                                                          |
| Warn before meetings           | live   | `calendar-tools.test.ts`, `automation-triggers.spec.ts`                                                                                                |
| Create or change with approval | mocks  | `calendar-tools.test.ts`                                                                                                                               |
| Approval "configurable"        | live   | Read as ACT-3 (ADR-123): always asks, Off or Ask only (`integrations.spec.ts`). Relaxing it for guest-free events is an open owner decision (Blockers) |
| Hostile invitation             | mocks  | `calendar-tools.test.ts`, `hostile-content.test.ts`                                                                                                    |

The PRD acceptance "each works against a test account" for GH, GML and CAL is a **deploy** check:
the real GitHub App and Google adapters need keys.

### MCP: Model Context Protocol

| Requirement part                          | Result | Evidence                                                                 |
| ----------------------------------------- | ------ | ------------------------------------------------------------------------ |
| Remote servers over HTTPS                 | live   | `mcp.test.ts`, `http-mcp.test.ts`, `mcp.spec.ts`                         |
| Same registry, disabled, approval         | live   | `mcp.test.ts`, `mcp-endpoints.test.ts`, `mcp.spec.ts`                    |
| Review again on description/schema change | live   | `review.test.ts`, `mcp-concurrency.test.ts`, `mcp-review-states.spec.ts` |
| No local process servers                  | live   | Only the HTTP transport exists                                           |

### RSH: Research agent

| ID    | Result | Evidence                                                                                                                  |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| RSH-1 | live   | `steps.test.ts`, `research.spec.ts`                                                                                       |
| RSH-2 | mocks  | `steps.test.ts`, `pipeline.test.ts`; real search provider needs keys                                                      |
| RSH-3 | mocks  | `steps.test.ts`                                                                                                           |
| RSH-4 | live   | `report-markdown.test.ts`, `research-runs.test.ts`, `research.spec.ts`                                                    |
| RSH-5 | live   | `research-runs.test.ts`, `research-monitor.test.ts`, `research.spec.ts`                                                   |
| RSH-6 | live   | `steps.test.ts`, `research-runs.test.ts`, `research.spec.ts`; the reviewed citation sample with a real provider is deploy |

### SHOP: Shopping research

| ID     | Result | Evidence                                                                                            |
| ------ | ------ | --------------------------------------------------------------------------------------------------- |
| SHOP-1 | live   | `criteria.test.ts`, `shopping-runs.test.ts`, `shopping.spec.ts`                                     |
| SHOP-2 | mocks  | `pipeline.test.ts`, `simulated-corpus.test.ts`                                                      |
| SHOP-3 | mocks  | `structured.test.ts`, `extraction.test.ts`, `compare.test.ts`                                       |
| SHOP-4 | mocks  | `compare.test.ts`, `report.test.ts`                                                                 |
| SHOP-5 | live   | `report-markdown.test.ts`, `shopping.spec.ts`                                                       |
| SHOP-6 | live   | `shopping-runs.test.ts`, `price-watch.test.ts`, `shopping.spec.ts`                                  |
| SHOP-7 | live   | No cart, sign-in, checkout or form tool; GET-only reads (`pipeline.test.ts`, `price-watch.test.ts`) |
| SHOP-8 | live   | `extraction.test.ts`, `report-markdown.test.ts`, `pipeline.test.ts`                                 |

### MSG: Messages from other apps

| ID    | Result | Evidence                                                                        |
| ----- | ------ | ------------------------------------------------------------------------------- |
| MSG-1 | live   | `capture.spec.ts`, `assist.test.ts`; a share from a real phone is deploy        |
| MSG-2 | live   | `knowledge.spec.ts`, `knowledge-sensitive.test.ts`; hostile export added in 9.3 |
| MSG-3 | live   | `capture.spec.ts`: "Copy reply", no send path                                   |
| MSG-4 | live   | No WhatsApp client or automation in the code base (ADR-014)                     |

### ENG: Engineering agent

| Requirement part                         | Result | Evidence                                                                                     |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------- |
| Repository analysis, architecture, debt  | mocks  | `engineering.test.ts`, `engineering.spec.ts`                                                 |
| Pull request summaries and reviews       | mocks  | `engineering.test.ts` (unit and integration), `engineering.spec.ts`                          |
| Change impact analysis                   | mocks  | `engineering.test.ts`                                                                        |
| Findings cite file and line; unread list | live   | `engineering.test.ts`, `engineering.spec.ts`; eval cases (ADR-072)                           |
| Issue prioritization                     | mocks  | Fixed in 9.1p (ADR-124): `issues-docs.test.ts`, `engineering.test.ts`, `engineering.spec.ts` |
| Documentation drafts                     | mocks  | Fixed in 9.1p (ADR-124): `issues-docs.test.ts`, `engineering.test.ts`, `engineering.spec.ts` |

### ADV: Advanced capabilities

| ID    | Result | Evidence                                                                                                                                   |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| ADV-1 | live   | `profiles.test.ts`, `agent-run-delegation.test.ts`                                                                                         |
| ADV-2 | live   | `profiles.test.ts`, `agent-run-delegation.test.ts`, `agent-run-delegation-permission.test.ts`, `activity-sub-runs.spec.ts`                 |
| ADV-3 | mocks  | `agent-run-browser.test.ts`, `settings-browser.spec.ts`; simulated browser; a real adapter must also pin resolved addresses (9.3)          |
| ADV-4 | mocks  | `agent-run-sandbox.test.ts`, `host-policy.test.ts`; simulated sandbox                                                                      |
| ADV-5 | live   | `revision.test.ts`, `loop.test.ts`                                                                                                         |
| ADV-6 | live   | `smoke-evaluation.test.ts`, `live-eval.test.ts`, `monitoring.spec.ts`                                                                      |
| ADV-7 | live   | `route-ranking.test.ts`, `route-measurements.test.ts` (ADR-091, ADR-092); each route is scored with one provider until real adapters exist |

### Non-functional requirements (PRD 04 section 1)

| Area                                | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API latency, warm, excluding models | live   | `pnpm load-test` at ten times expected peak: 0 failures, worst read p99 55 ms against 300 ms (`docs/delivery/load-and-failure.md`; local build and Postgres). The same run on the hosting plan is deploy                                                                                                                                                                                  |
| Cold start                          | deploy | Skeletons render at once; hosted cold starts can only be measured after deployment (9.4)                                                                                                                                                                                                                                                                                                  |
| First reply token, warm             | deploy | Time to first words is recorded per run and shown on Monitoring (9.2, `reply_start_ms`); the p95 needs real models                                                                                                                                                                                                                                                                        |
| Availability                        | deploy | Needs an uptime monitor on the deployment                                                                                                                                                                                                                                                                                                                                                 |
| Task durability                     | mocks  | `agent-run-interruption.test.ts`, `agent-run-abandoned.test.ts`, `workflows.test.ts`, `dead-letter-retry.test.ts`; a redeploy in the middle of a hosted workflow is deploy                                                                                                                                                                                                                |
| Data integrity                      | live   | `failure-injection.test.ts`: refused connections, a connection killed mid-transaction and a failing last step leave no partial write (9.4, ADR-144)                                                                                                                                                                                                                                       |
| Security                            | mocks  | Reviews in 9.3 and 9.8 with all findings fixed; hostile-content suite (`hostile-content.test.ts`, `hostile-content.spec.ts`, `content-security.spec.ts`); providers simulated. Deploy items: address pinning in a real browser adapter, per-route model scoring with real adapters                                                                                                        |
| Observability                       | live   | Every run and step traceable (AGT-8, HOME-2, HOME-3)                                                                                                                                                                                                                                                                                                                                      |
| Web performance                     | failed | Lab test met (`pnpm perf-mobile`, Pixel 7, 4x CPU: LCP 1.5 to 1.6 s, INP 64 to 120 ms, CLS at most 0.013 on every screen, 9.5). Not met: first-load JavaScript of 170 KB or less per app route. The heaviest route is 207.3 KB and 26 of 32 routes are above 170 KB; the framework and app shell alone are 185.6 KB. Awaiting an owner decision (PROGRESS Blockers). Field data is deploy |
| Accessibility                       | live   | Axe checks in the e2e specs in light and dark on desktop and Pixel 7; keyboard flows tested (memory review keys, focus after actions, composer Enter); no separate full manual keyboard pass is recorded                                                                                                                                                                                  |
| Browsers                            | deploy | The Playwright matrix runs Chromium only (Desktop Chrome and Pixel 7 profiles in `playwright.config.ts`). Safari, Firefox, iOS and a real Android phone are not tested and need the manual spot check                                                                                                                                                                                     |
| Mobile and desktop                  | live   | `screen-sweep.spec.ts`: all screens at the ten widths in light and dark, plus 200 % zoom; screenshot comparison of 504 images (`pnpm test:visual`, 9.2). Real devices are deploy                                                                                                                                                                                                          |
| Maintainability                     | live   | Module boundaries enforced by `no-restricted-imports` in the lint config; CI on main green                                                                                                                                                                                                                                                                                                |
| Extensibility                       | live   | Tools are declared in the registry and the loop reads the registry; MCP tools enter the same registry with no loop change (code check)                                                                                                                                                                                                                                                    |
| Recovery                            | live   | Backup and restore rehearsed (9.6, ADR-150, `backup-restore.test.ts`, `daily-backup.test.ts`, `docs/delivery/runbooks.md`)                                                                                                                                                                                                                                                                |
| Cost                                | mocks  | Quota ledger and route stop before any paid use (`quota-ledger.test.ts`, router tests); real free-plan limits need real keys (Blockers)                                                                                                                                                                                                                                                   |

### Counts

Requirement rows (128 numbered IDs plus 30 parts of INT, GML, CAL, MCP and ENG; 158 rows):

| Result | Rows |
| ------ | ---- |
| live   | 96   |
| mocks  | 59   |
| deploy | 1    |
| failed | 2    |

Failed: ACC-1 (passkey option not built), AGT-2 (project decisions not in the context).

Non-functional areas (16):

| Result | Areas |
| ------ | ----- |
| live   | 8     |
| mocks  | 3     |
| deploy | 4     |
| failed | 1     |

Failed: Web performance (170 KB per-route first-load JavaScript target).

## 3. Checks that need the deployment

Run these after the first deployment (deployment guide section 7) and record each result here:

1. Real GitHub sign-in and the allowlist with the real provider (ACC-1, ACC-2).
2. Each real adapter against a test account: GitHub, Gmail, Calendar (GH, GML, CAL), MCP over the
   network, search (RSH, SHOP), email and push delivery (NTF), files (KB uploads, backups).
3. Model routes: real free-plan limits and tool support (spikes 1 and 2), each route scored with its
   own provider (ADV-7), research citations sampled against real pages.
4. A real browser adapter resolves and pins addresses before fetching (ADV-3, security 4).
5. Hosted workflows: a run survives a redeploy (WF-1, task durability); the daily cron runs and
   `backup.taken` appears in the logs.
6. Cold start, first reply token p95, availability monitor, field web vitals.
7. Browsers: Safari, Firefox, iOS and a real Android phone spot check.
8. Production policy headers and the private file store on the hosting platform.
